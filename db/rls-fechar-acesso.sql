-- Fecha o acesso público ao schema public (alerta rls_disabled_in_public).
-- O app e os jobs usam só a chave service_role, no servidor, que ignora RLS. Por isso
-- nenhuma policy é criada: anon e authenticated não precisam de acesso a nada.
-- Rodar inteiro no SQL Editor. Pode rodar de novo.

begin;

-- 1) RLS em todas as tabelas
do $$
declare t record;
begin
  for t in select c.oid::regclass as nome from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and not c.relrowsecurity
  loop
    execute format('alter table %s enable row level security', t.nome);
    raise notice 'RLS ligada em %', t.nome;
  end loop;
end $$;

-- 2) views rodam com as permissões de quem consulta (sem isso elas passam por cima da RLS)
do $$
declare v record;
begin
  for v in select c.oid::regclass as nome from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
  loop
    execute format('alter view %s set (security_invoker = true)', v.nome);
  end loop;
end $$;

-- 3) segunda trava: a chave pública não tem permissão em nada do schema
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- 4) o que for criado depois já nasce fechado para a chave pública
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

notify pgrst, 'reload schema';
commit;
