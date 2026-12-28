-- Plano de aporte congelado (tela Investir). Rodar uma vez no SQL Editor do Supabase.
-- Pode ser rodado de novo sem apagar dados.

create table if not exists planos_aporte (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  encerrado_em timestamptz,                 -- null = plano ativo
  valor_inicial numeric not null,
  base_total numeric not null,              -- carteira usada nos %
  alocacao jsonb not null,                  -- foto: ativos e reserva no momento de gerar
  saldos_ids text[] not null default '{}'   -- saldos manuais "A investir" que o plano movimenta
);
create unique index if not exists um_plano_ativo on planos_aporte ((true)) where encerrado_em is null;

create table if not exists plano_itens (
  id bigint generated always as identity primary key,
  plano_id bigint not null references planos_aporte(id) on delete cascade,
  grupo text not null check (grupo in ('comprar','reserva','reduzir','aguardando')),
  ticker text not null,
  qtd numeric,
  preco numeric,
  valor numeric not null,
  preco_em timestamptz,
  status text not null default 'pendente' check (status in ('pendente','executado','pulado')),
  qtd_exec numeric,
  preco_exec numeric,
  valor_exec numeric,
  trade_id text,
  executado_em timestamptz,
  mov jsonb not null default '[]',          -- o que mudou em cada saldo, para poder reverter
  falta numeric not null default 0          -- quanto o "A investir" não cobriu
);
create index if not exists plano_itens_plano on plano_itens (plano_id);
create index if not exists plano_itens_trade on plano_itens (trade_id);

-- Só o servidor (service_role) acessa: RLS ligada e sem policy para anon/authenticated.
alter table planos_aporte enable row level security;
alter table plano_itens enable row level security;

create or replace function plano_mover_saldo(p_id text, p_delta numeric) returns void language sql as $$
  update manual_holdings set amount = amount + p_delta, updated_at = now() where id::text = p_id;
$$;

create or replace function plano_reverter_saldos(p_mov jsonb) returns void language plpgsql as $$
declare m record;
begin
  for m in select * from jsonb_to_recordset(p_mov) as x(id text, delta numeric) loop
    perform plano_mover_saldo(m.id, -m.delta);
  end loop;
end $$;

-- p_tipo: 'compra' (sai do A investir), 'venda' (entra), 'reserva' (sai do A investir e entra na reserva)
create or replace function plano_aplicar_saldos(p_tipo text, p_valor numeric, p_saldos text[],
  out mov jsonb, out falta numeric) language plpgsql as $$
declare v_id text; v_tem numeric; v_tira numeric; v_reserva text;
begin
  mov := '[]'; falta := 0;
  if p_tipo = 'venda' then
    select id::text into v_id from manual_holdings where id::text = any(p_saldos)
      order by array_position(p_saldos, id::text) limit 1;
    if v_id is null then raise exception 'Nenhum saldo "A investir" para receber a venda.'; end if;
    perform plano_mover_saldo(v_id, p_valor);
    mov := jsonb_build_array(jsonb_build_object('id', v_id, 'delta', p_valor));
    return;
  end if;

  falta := p_valor;
  foreach v_id in array p_saldos loop
    exit when falta <= 0;
    select amount into v_tem from manual_holdings where id::text = v_id for update;
    v_tira := least(greatest(coalesce(v_tem, 0), 0), falta);
    if v_tira > 0 then
      perform plano_mover_saldo(v_id, -v_tira);
      mov := mov || jsonb_build_object('id', v_id, 'delta', -v_tira);
      falta := falta - v_tira;
    end if;
  end loop;

  if p_tipo = 'reserva' then
    select h.id::text into v_reserva from manual_holdings h
      join asset_classes c on c.id = h.class_id
      where c.name = 'Reserva de Emergência' order by h.id limit 1;
    if v_reserva is null then raise exception 'Cadastre um saldo na classe Reserva de Emergência.'; end if;
    perform plano_mover_saldo(v_reserva, p_valor);
    mov := mov || jsonb_build_object('id', v_reserva, 'delta', p_valor);
  end if;
end $$;

-- descarta o plano ativo e grava o novo, numa transação só
create or replace function gerar_plano(p_plano jsonb, p_itens jsonb) returns bigint language plpgsql as $$
declare v_id bigint;
begin
  update planos_aporte set encerrado_em = now() where encerrado_em is null;
  insert into planos_aporte (valor_inicial, base_total, alocacao, saldos_ids)
  values ((p_plano->>'valor_inicial')::numeric, (p_plano->>'base_total')::numeric, p_plano->'alocacao',
          array(select jsonb_array_elements_text(p_plano->'saldos_ids')))
  returning id into v_id;
  insert into plano_itens (plano_id, grupo, ticker, qtd, preco, valor, preco_em)
  select v_id, i.grupo, i.ticker, i.qtd, i.preco, i.valor, i.preco_em
  from jsonb_to_recordset(p_itens)
    as i(grupo text, ticker text, qtd numeric, preco numeric, valor numeric, preco_em timestamptz);
  return v_id;
end $$;

-- registra a negociação, movimenta os saldos e marca o item (tudo ou nada).
-- Na reserva não há negociação: p_preco é o valor enviado.
create or replace function executar_item_plano(p_item bigint, p_data date, p_qtd numeric, p_preco numeric)
returns void language plpgsql as $$
declare
  it plano_itens%rowtype; pl planos_aporte%rowtype;
  v_asset assets.id%type; v_trade text; v_tipo text; v_valor numeric; r record;
begin
  select * into it from plano_itens where id = p_item for update;
  if not found or it.status <> 'pendente' then raise exception 'Este item não está mais pendente.'; end if;
  select * into pl from planos_aporte where id = it.plano_id;
  if pl.encerrado_em is not null then raise exception 'Este plano foi substituído. Recarregue a tela.'; end if;
  if coalesce(p_preco, 0) <= 0 then raise exception 'O valor precisa ser maior que zero.'; end if;

  if it.grupo = 'reserva' then
    v_tipo := 'reserva'; v_valor := round(p_preco, 2);
  else
    if coalesce(p_qtd, 0) <= 0 then raise exception 'A quantidade precisa ser maior que zero.'; end if;
    v_tipo := case when it.grupo = 'comprar' then 'compra' else 'venda' end;
    v_valor := round(p_qtd * p_preco, 2);
    select id into v_asset from assets where upper(ticker) = upper(it.ticker) limit 1;
    if v_asset is null then raise exception '% ainda não está cadastrado. Registre em Negociações.', it.ticker; end if;
    insert into trades (asset_id, traded_at, side, quantity, price)
    values (v_asset, p_data, v_tipo, p_qtd, p_preco) returning id::text into v_trade;
  end if;

  select * into r from plano_aplicar_saldos(v_tipo, v_valor, pl.saldos_ids);
  update plano_itens set status = 'executado', executado_em = now(), trade_id = v_trade,
    qtd_exec = case when v_tipo = 'reserva' then null else p_qtd end,
    preco_exec = case when v_tipo = 'reserva' then null else p_preco end,
    valor_exec = v_valor, mov = r.mov, falta = r.falta
  where id = p_item;
end $$;

create or replace function plano_voltar_pendente(p_item bigint) returns void language plpgsql as $$
declare it plano_itens%rowtype;
begin
  select * into it from plano_itens where id = p_item for update;
  if not found then return; end if;
  perform plano_reverter_saldos(it.mov);
  update plano_itens set status = 'pendente', qtd_exec = null, preco_exec = null, valor_exec = null,
    trade_id = null, executado_em = null, mov = '[]', falta = 0
  where id = p_item;
end $$;

create or replace function desfazer_item_plano(p_item bigint) returns void language plpgsql as $$
declare v_trade text;
begin
  select trade_id into v_trade from plano_itens where id = p_item;
  if v_trade is not null then
    delete from trades where id::text = v_trade;   -- o gatilho abaixo reverte
  end if;
  perform plano_voltar_pendente(p_item);
end $$;

-- apagar ou editar a negociação (em qualquer lugar) mantém o plano e os saldos coerentes
create or replace function plano_ao_mudar_trade() returns trigger language plpgsql as $$
declare it record; r record; v_tipo text; v_valor numeric;
begin
  for it in select i.id, i.mov, p.saldos_ids from plano_itens i join planos_aporte p on p.id = i.plano_id
            where i.trade_id = old.id::text loop
    if tg_op = 'DELETE' then
      perform plano_voltar_pendente(it.id);
    else
      perform plano_reverter_saldos(it.mov);
      v_tipo := new.side; v_valor := round(new.quantity * new.price, 2);
      select * into r from plano_aplicar_saldos(v_tipo, v_valor, it.saldos_ids);
      update plano_itens set qtd_exec = new.quantity, preco_exec = new.price, valor_exec = v_valor,
        mov = r.mov, falta = r.falta where id = it.id;
    end if;
  end loop;
  return null;
end $$;

drop trigger if exists plano_trade_apagada on trades;
create trigger plano_trade_apagada after delete on trades
  for each row execute function plano_ao_mudar_trade();
drop trigger if exists plano_trade_editada on trades;
create trigger plano_trade_editada after update of side, quantity, price on trades
  for each row when (old.side is distinct from new.side or old.quantity is distinct from new.quantity or old.price is distinct from new.price)
  execute function plano_ao_mudar_trade();

-- as funções não ficam disponíveis para a chave pública
revoke execute on function
  plano_mover_saldo(text, numeric), plano_reverter_saldos(jsonb), plano_aplicar_saldos(text, numeric, text[]),
  gerar_plano(jsonb, jsonb), executar_item_plano(bigint, date, numeric, numeric),
  plano_voltar_pendente(bigint), desfazer_item_plano(bigint)
from public, anon, authenticated;
grant execute on function
  plano_mover_saldo(text, numeric), plano_reverter_saldos(jsonb), plano_aplicar_saldos(text, numeric, text[]),
  gerar_plano(jsonb, jsonb), executar_item_plano(bigint, date, numeric, numeric),
  plano_voltar_pendente(bigint), desfazer_item_plano(bigint)
to service_role;
