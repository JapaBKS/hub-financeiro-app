'use client';
import { useState, useMemo, useEffect } from 'react';
import { hojeISO } from '../../lib/dominio/datas';
import CalculadoraAporte from '../meta/calculadora-aporte';
import AInvestir from './a-investir-client';
import RecomendacoesLista from './lista-client';
import { montarCompras } from '../../lib/dominio/montar-compras';

// Os 3 passos ligados: o total do passo 1 preenche o saldo do passo 2, e o passo 3 refaz a
// divisão com o que está no passo 2, na hora (salvar só grava o saldo para a próxima visita).
export default function PassosInvestir({ faturasSal, saldos, itens, municao, reserva, manterN, tol, assets, classes }) {
  const [investir, setInvestir] = useState(0);
  const salvo = saldos.reduce((t, s) => t + Number(s.amount || 0), 0);
  const [digitado, setDigitado] = useState(salvo);
  // munição = outras classes fora do rateio (que não são editadas aqui) + o que está no passo 2
  const disponivel = Math.max(0, municao - salvo + digitado);
  // "pular este mês": tira um ativo (ou a reserva) da divisão até o mês acabar — ex.: já mandou a
  // parte do mês para a reserva, ou não quer comprar aquele ativo agora. O valor vai para os outros.
  // Fica guardado neste aparelho com o mês (AAAA-MM); no mês seguinte todos voltam.
  const mesAtual = hojeISO().slice(0, 7);
  const [pulados, setPulados] = useState([]);
  useEffect(() => {
    try {
      const g = JSON.parse(localStorage.getItem('investir-pulados') || 'null');
      setPulados(g && g.mes === mesAtual ? g.tickers : []);
    } catch { /* sem armazenamento: nada pulado */ }
  }, [mesAtual]);
  function salvarPulados(lista) {
    setPulados(lista);
    try { localStorage.setItem('investir-pulados', JSON.stringify({ mes: mesAtual, tickers: lista })); } catch { /* ok */ }
  }
  const pular = (t) => salvarPulados([...new Set([...pulados, t])]);
  const voltar = (t) => salvarPulados(pulados.filter((x) => x !== t));
  const reservaAtiva = reserva && !pulados.includes(reserva.nome) ? reserva : null;
  const itensAtivos = useMemo(() => itens.map((i) => (pulados.includes(i.ticker) && i.acao === 'comprar' ? { ...i, acao: 'pulado' } : i)), [itens, pulados]);
  const puladosVisiveis = pulados.filter((t) => (reserva && t === reserva.nome) || itens.some((i) => i.ticker === t && i.acao === 'comprar'));
  const { comprar, reduzir, reservaAporte, sobra, novasN } = useMemo(() => montarCompras(itensAtivos, disponivel, reservaAtiva), [itensAtivos, disponivel, reservaAtiva]);

  return (
    <>
      <div className="inv-passo"><span>1</span>Do salário</div>
      <CalculadoraAporte onInvestir={setInvestir} faturasDia15={faturasSal.faturasDia15} faturasDia30={faturasSal.faturasDia30} diaInicial={faturasSal.diaInicial} />

      <div className="inv-passo"><span>2</span>Quanto tenho para investir</div>
      <section className="card" style={{ padding: '14px 20px 16px', marginBottom: 16 }}>
        <AInvestir saldos={saldos} somar={investir} onTotal={setDigitado} />
        <p className="ir-nota" style={{ margin: '8px 0 0' }}>O total do passo 1 já preenche o saldo, e a divisão abaixo acompanha na hora. Salve para o app lembrar do saldo.</p>
      </section>

      <div className="inv-passo"><span>3</span>O que comprar</div>
      {puladosVisiveis.length > 0 && (
        <div className="inv-reserva pausada">
          <span>Fora da divisão neste mês: {puladosVisiveis.map((t, k) => (
            <span key={t}>{k > 0 ? ', ' : ''}<b>{t}</b> <button type="button" onClick={() => voltar(t)}>voltar</button></span>
          ))}</span>
        </div>
      )}
      <RecomendacoesLista
        comprar={comprar}
        reduzir={reduzir}
        manterN={manterN}
        novasN={novasN}
        municao={disponivel}
        reservaAporte={reservaAporte}
        sobra={sobra}
        tol={tol}
        assets={assets}
        classes={classes}
        onPular={pular}
      />
    </>
  );
}
