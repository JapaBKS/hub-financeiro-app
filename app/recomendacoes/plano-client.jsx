'use client';
import { useState } from 'react';
import { brl, pct, numeroBR } from '../../lib/format';
import { hojeISO } from '../../lib/dominio/datas';
import { segmento } from '../../lib/dominio/segmentos';
import FormNegociacao from '../negociacoes/form-client';
import { caixaDoPlano, alocacaoDoPlano } from '../../lib/dominio/plano-aporte';

export const diaMes = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });
const qtdBR = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 8 });
const GRUPOS = [['comprar', 'Comprar'], ['reduzir', 'Reduzir'], ['aguardando', 'Aguardando voltar ao PM']];

export async function chamarPlano(corpo) {
  const r = await fetch('/api/plano', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({ ok: false }));
  return j.ok ? { ok: true } : { ok: false, erro: j.erro || 'Não foi possível salvar.' };
}

export default function PlanoAtivo({ plano, itens, onRecalcular }) {
  const [aberto, setAberto] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [valorReserva, setValorReserva] = useState('');
  const caixa = caixaDoPlano(plano.valor_inicial, itens);
  const aloc = alocacaoDoPlano(plano.alocacao, plano.base_total, itens);
  const falta = itens.reduce((t, i) => t + Number(i.falta || 0), 0);

  async function agir(corpo) {
    setOcupado(true); setErro('');
    const res = await chamarPlano(corpo);
    if (res.ok) window.location.reload();
    else { setErro(res.erro); setOcupado(false); }
    return res;
  }

  function abrir(i) {
    setAberto(aberto?.id === i.id ? null : { id: i.id, preset: { ticker: i.ticker, quantity: i.qtd ?? '', price: i.preco ?? '', _t: Date.now() } });
    if (i.grupo === 'reserva') setValorReserva(Number(i.valor).toFixed(2).replace('.', ','));
  }

  const linha = (i) => (
    <div key={i.id} className={`plano-item ${i.status}`}>
      <div className="plano-linha">
        <div style={{ minWidth: 0, flex: 1 }}>
          <b>{i.ticker}</b> {segmento(i.ticker) && <span className="seg">{segmento(i.ticker)}</span>}
          <div className="plano-sub">
            {i.grupo === 'reserva' ? 'envio para a reserva'
              : i.preco ? `${qtdBR(i.qtd)} × ${brl(i.preco)}${i.preco_em ? ` · cotação de ${diaMes(i.preco_em)}` : ' · preço sem cotação automática'}`
              : 'sem preço: informe ao executar'}
          </div>
          {i.status === 'executado' && (
            <div className="plano-sub feito">
              ✓ executado: {i.qtd_exec != null ? `${qtdBR(i.qtd_exec)} × ${brl(i.preco_exec)} = ` : ''}{brl(i.valor_exec)}
              {Number(i.falta) > 0 && ` · faltaram ${brl(i.falta)} no "A investir"`}
            </div>
          )}
          {i.status === 'pulado' && <div className="plano-sub">pulado</div>}
        </div>
        <div style={{ textAlign: 'right', flex: 'none' }}>
          <div className="plano-valor">{brl(i.valor)}</div>
          {i.status === 'pendente' ? (
            <div className="plano-acoes">
              <button type="button" onClick={() => abrir(i)}>{aberto?.id === i.id ? 'fechar' : 'executar'}</button>
              <button type="button" disabled={ocupado} onClick={() => agir({ acao: 'pular', item: i.id })}>pular</button>
            </div>
          ) : (
            <div className="plano-acoes">
              <button type="button" disabled={ocupado} onClick={() => {
                if (i.status === 'executado' && !confirm(i.trade_id ? 'Desfazer apaga a negociação e reverte os saldos. Continuar?' : 'Desfazer o envio para a reserva?')) return;
                agir({ acao: 'desfazer', item: i.id });
              }}>desfazer</button>
            </div>
          )}
        </div>
      </div>
      {aberto?.id === i.id && i.status === 'pendente' && (
        <div className="plano-form">
          {i.grupo === 'reserva' ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}>
              <label style={{ flex: 1, fontSize: 12 }}>Valor enviado (R$)
                <input className="campo" style={{ width: '100%' }} inputMode="decimal" value={valorReserva} onChange={(e) => setValorReserva(e.target.value)} />
              </label>
              <button type="button" className="btn btn-primario" disabled={ocupado}
                onClick={() => agir({ acao: 'executar', item: i.id, data: hojeISO(), preco: numeroBR(valorReserva) })}>Confirmar envio</button>
            </div>
          ) : (
            <FormNegociacao assets={[{ ticker: i.ticker }]} classes={[]} preset={{ ...aberto.preset, side: i.grupo === 'comprar' ? 'compra' : 'venda' }} fixo
              onSalvar={(d) => agir({ acao: 'executar', item: i.id, data: d.traded_at, qtd: d.quantity, preco: d.price })} />
          )}
        </div>
      )}
    </div>
  );

  const compras = itens.filter((i) => i.grupo === 'comprar' || i.grupo === 'reserva');

  return (
    <>
      <section className="card plano-caixa">
        <div className="plano-topo">
          <h2>Caixa do plano</h2>
          <span>gerado em {diaMes(plano.criado_em)}</span>
        </div>
        <div className="plano-saldo">{brl(caixa.saldo)}<small>saldo restante</small></div>
        <dl>
          <dt>Inicial</dt><dd>{brl(caixa.inicial)}</dd>
          <dt>− Compras</dt><dd>{brl(caixa.compras)}</dd>
          <dt>− Reserva</dt><dd>{brl(caixa.reserva)}</dd>
          <dt>+ Vendas</dt><dd>{brl(caixa.vendas)}</dd>
        </dl>
        <p className="plano-formula">{brl(caixa.inicial)} − {brl(caixa.compras)} − {brl(caixa.reserva)} + {brl(caixa.vendas)} = <b>{brl(caixa.saldo)}</b></p>
        {falta > 0 && <p className="plano-aviso">⚠ O "A investir" não cobriu {brl(falta)} das operações. Confira o saldo em Carteira.</p>}
      </section>

      <section className="card plano-aloc">
        <div className="card-h"><h2>Alocação</h2></div>
        <div className="plano-tab cab"><span /><span>atual</span><span>projetada</span><span>alvo</span></div>
        {aloc.classes.map((c) => (
          <details key={c.classe}>
            <summary className="plano-tab"><span>{c.classe}</span><span>{pct(c.atual)}</span><span><b>{pct(c.projetada)}</b></span><span>{pct(c.alvo)}</span></summary>
            {c.ativos.map((a) => (
              <div key={a.ticker} className="plano-tab ativo"><span>{a.ticker}</span><span>{pct(a.atual)}</span><span>{pct(a.projetada)}</span><span>{pct(a.alvo)}</span></div>
            ))}
          </details>
        ))}
        <div className="plano-tab"><span>Em caixa</span><span>{pct(aloc.caixa.atual)}</span><span><b>{pct(aloc.caixa.projetada)}</b></span><span>—</span></div>
        {aloc.reserva && aloc.reserva.alvo > 0 && (
          <p className="plano-formula">Reserva: {brl(aloc.reserva.saldo)} → <b>{brl(aloc.reserva.projetada)}</b> de {brl(aloc.reserva.alvo)}</p>
        )}
        <p className="plano-formula">Projetada = depois das ordens pendentes e executadas. Não conta puladas nem as que aguardam o PM.</p>
      </section>

      {erro && <p className="plano-aviso" role="alert">{erro}</p>}

      {GRUPOS.map(([grupo, titulo]) => {
        const doGrupo = grupo === 'comprar' ? compras : itens.filter((i) => i.grupo === grupo);
        if (!doGrupo.length) return null;
        const feitos = doGrupo.filter((i) => i.status === 'executado').length;
        const corpo = doGrupo.map(linha);
        return grupo === 'aguardando' ? (
          <details key={grupo} className="card rec-aguardando" style={{ marginBottom: 16 }}>
            <summary>{titulo} ({doGrupo.length})</summary>
            <div>{corpo}</div>
          </details>
        ) : (
          <section key={grupo} className="card" style={{ marginBottom: 16 }}>
            <div className="card-h"><h2>{titulo} ({feitos}/{doGrupo.length})</h2></div>
            <div style={{ marginTop: 6 }}>{corpo}</div>
          </section>
        );
      })}

      <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0 16px' }}>
        <button type="button" className="btn btn-secundario" onClick={onRecalcular}>Recalcular plano</button>
      </div>
    </>
  );
}
