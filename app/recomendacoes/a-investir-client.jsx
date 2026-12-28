'use client';
import { useState, useEffect } from 'react';
import { brl, numeroBR } from '../../lib/format';

// Atualiza o saldo "A investir" (saldos manuais das classes fora do rateio) sem sair da tela.
export default function AInvestir({ saldos, somar = 0, onTotal }) {
  const [valores, setValores] = useState(() => Object.fromEntries(saldos.map((s) => [s.id, String(s.amount).replace('.', ',')])));
  const [estado, setEstado] = useState(null);
  // o total do passo 1 (salário + o que já estava na corretora) vira o saldo do primeiro
  // "A investir"; se você digitar no campo, para de acompanhar
  const [manual, setManual] = useState(false);
  const primeiro = saldos[0];
  useEffect(() => {
    if (manual || !primeiro) return;
    if (!(Number(somar) > 0)) return;
    const v = Number(somar);
    setValores((ant) => ({ ...ant, [primeiro.id]: v.toFixed(2).replace('.', ',') }));
  }, [somar, manual, primeiro]);
  const total = saldos.reduce((t, s) => t + (numeroBR(valores[s.id]) || 0), 0);
  // avisa o total digitado (sem salvar) para o passo 3 refazer a divisão na hora
  const chave = saldos.map((s) => `${s.id}:${numeroBR(valores[s.id]) || 0}`).join('|');
  useEffect(() => {
    if (onTotal) onTotal(total, saldos.map((s) => ({ id: s.id, antes: Number(s.amount), agora: numeroBR(valores[s.id]) || 0 })));
  }, [chave, onTotal]); // eslint-disable-line react-hooks/exhaustive-deps
  const mudou = saldos.some((s) => Math.abs((numeroBR(valores[s.id]) || 0) - Number(s.amount)) > 0.004);

  async function salvar() {
    setEstado('salvando');
    for (const s of saldos) {
      const v = numeroBR(valores[s.id]) || 0;
      if (Math.abs(v - Number(s.amount)) < 0.005) continue;
      const r = await fetch('/api/manual-holdings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, amount: v }) });
      if (!r.ok) { setEstado('erro'); return; }
    }
    setEstado('ok');
    window.location.reload();
  }

  if (!saldos.length) {
    return <p className="inv-vazio">Nenhum saldo "A investir" cadastrado. Crie um em Carteira → Saldos manuais, numa classe marcada como fora do rateio.</p>;
  }
  return (
    <div className="inv-saldo">
      {saldos.map((s) => (
        <label key={s.id}>
          <span>{s.label}</span>
          <input className="campo" inputMode="decimal" value={valores[s.id]} onChange={(e) => { setManual(true); setValores((v) => ({ ...v, [s.id]: e.target.value })); }} />
        </label>
      ))}
      <button type="button" className="btn btn-primario" disabled={!mudou || estado === 'salvando'} onClick={salvar}>
        {estado === 'salvando' ? 'Salvando…' : `Salvar ${saldos.length > 1 ? `(${brl(total)})` : ''}`}
      </button>
      {estado === 'erro' && <span className="inv-erro">Não foi possível salvar.</span>}
      {somar > 0 && !manual && primeiro && (
        <span className="inv-soma">Preenchido com o total do passo 1 (era {brl(Number(primeiro.amount))}).</span>
      )}
    </div>
  );
}
