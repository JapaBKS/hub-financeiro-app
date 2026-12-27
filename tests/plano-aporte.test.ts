import { describe, it, expect } from 'vitest';
import { montarItensDoPlano, caixaDoPlano, alocacaoDoPlano } from '../lib/dominio/plano-aporte';

const comprar: any = [
  { ticker: 'A', sugestaoRs: 700, precoUnit: 70, qtd: 10, atencao: false },
  { ticker: 'Reserva de Emergência', reserva: true, sugestaoRs: 30, precoUnit: 0, qtd: null },
];
const reduzir: any = [
  { ticker: 'B', sugestaoRs: -250, precoUnit: 100, qtd: 2, atencao: false },
  { ticker: 'C', sugestaoRs: -300, precoUnit: 50, qtd: 6, atencao: true },
  { ticker: 'D', sugestaoRs: -5, precoUnit: 100, qtd: 0, atencao: false },
];

describe('plano congelado', () => {
  it('transforma a prévia em itens, sem ordens de menos de 1 cota', () => {
    const itens = montarItensDoPlano({ comprar, reduzir }, 730);
    expect(itens.map((i) => `${i.grupo}:${i.ticker}:${i.valor}`)).toEqual([
      'comprar:A:700', 'reserva:Reserva de Emergência:30', 'reduzir:B:200', 'aguardando:C:300',
    ]);
  });
  it('sem saldo, o plano não cria compras', () => {
    expect(montarItensDoPlano({ comprar, reduzir }, 0).map((i) => i.grupo)).toEqual(['reduzir', 'aguardando']);
  });
  it('saldo = inicial − compras − reserva + vendas, só com o executado', () => {
    const itens = [
      { grupo: 'comprar', status: 'executado', valor_exec: 690 },
      { grupo: 'reserva', status: 'executado', valor_exec: 30 },
      { grupo: 'reduzir', status: 'executado', valor_exec: 200 },
      { grupo: 'comprar', status: 'pendente', valor: 999 },
    ];
    expect(caixaDoPlano(730, itens)).toEqual({ inicial: 730, compras: 690, reserva: 30, vendas: 200, saldo: 210 });
  });
  it('projeção ignora pulados e aguardando, e tira a reserva da base', () => {
    const foto = { ativos: [{ ticker: 'A', classe: 'FIIs', valor: 100, alvo: 0.5 }, { ticker: 'C', classe: 'FIIs', valor: 500, alvo: 0.5 }], reserva: { saldo: 1000, alvo: 2000 } };
    const r = alocacaoDoPlano(foto, 1000, [
      { grupo: 'comprar', ticker: 'A', status: 'pendente', valor: 200 },
      { grupo: 'aguardando', ticker: 'C', status: 'pendente', valor: 300 },
      { grupo: 'reserva', ticker: 'R', status: 'pendente', valor: 100 },
    ]);
    expect(r.classes[0].ativos[0].projetada).toBeCloseTo(300 / 900);
    expect(r.classes[0].ativos[1].projetada).toBeCloseTo(500 / 900);
    expect(r.reserva!.projetada).toBe(1100);
    expect(r.caixa.atual).toBeCloseTo(0.4);
    expect(r.caixa.projetada).toBeCloseTo(100 / 900);
  });
});
