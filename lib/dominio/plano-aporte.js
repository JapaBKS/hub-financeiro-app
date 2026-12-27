// Plano de aporte congelado: transforma a prévia da tela Investir em itens fixos e
// calcula o caixa e a alocação do plano. Puro (roda no navegador e nos testes).

const c2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function montarItensDoPlano({ comprar, reduzir }, disponivel) {
  const itens = [];
  if (disponivel > 0) {
    for (const i of comprar) {
      const valor = c2(i.sugestaoRs);
      if (!(valor > 0)) continue;
      const preco = i.precoUnit > 0 ? c2(i.precoUnit) : null;
      itens.push({
        grupo: i.reserva ? 'reserva' : 'comprar', ticker: i.ticker, preco,
        qtd: i.reserva || !preco ? null : Number(Number(i.qtd).toFixed(8)),
        valor, preco_em: i.precoEm || null,
      });
    }
  }
  for (const i of reduzir) {
    const preco = i.precoUnit > 0 ? c2(i.precoUnit) : null;
    const qtd = preco ? Number(Number(i.qtd || 0).toFixed(8)) : null;
    // menos de 1 cota de excesso não é uma ordem
    const valor = preco ? c2(qtd * preco) : c2(Math.abs(i.sugestaoRs));
    if (!(valor > 0)) continue;
    itens.push({ grupo: i.atencao ? 'aguardando' : 'reduzir', ticker: i.ticker, qtd, preco, valor, preco_em: i.precoEm || null });
  }
  return itens;
}

// saldo = inicial − compras − reserva + vendas (só o que foi executado)
export function caixaDoPlano(valorInicial, itens) {
  const soma = (grupos) => c2(itens
    .filter((i) => i.status === 'executado' && grupos.includes(i.grupo))
    .reduce((t, i) => t + Number(i.valor_exec || 0), 0));
  const inicial = c2(valorInicial);
  const compras = soma(['comprar']);
  const reserva = soma(['reserva']);
  const vendas = soma(['reduzir', 'aguardando']);
  return { inicial, compras, reserva, vendas, saldo: c2(inicial - compras - reserva + vendas) };
}

// quanto o item move na projeção: executado = valor real; pendente = planejado.
// Pulado não conta, e "aguardando" só conta se você executar.
function valorProjetado(i) {
  if (i.status === 'executado') return Number(i.valor_exec || 0);
  if (i.status === 'pulado' || i.grupo === 'aguardando') return 0;
  return Number(i.valor || 0);
}

// foto = { ativos: [{ ticker, classe, valor, alvo }], reserva: { saldo, alvo } }
export function alocacaoDoPlano(foto, baseTotal, itens) {
  const base = Number(baseTotal) || 1;
  const delta = {};
  let paraReserva = 0;
  for (const i of itens) {
    const v = valorProjetado(i);
    if (i.grupo === 'reserva') paraReserva += v;
    else delta[i.ticker] = (delta[i.ticker] || 0) + (i.grupo === 'comprar' ? v : -v);
  }
  // o que vai para a reserva sai da base dos percentuais
  const baseDepois = base - paraReserva || 1;
  const classes = {};
  for (const a of foto.ativos) {
    const depois = Math.max(0, a.valor + (delta[a.ticker] || 0));
    const linha = { ticker: a.ticker, atual: a.valor / base, projetada: depois / baseDepois, alvo: a.alvo };
    const c = (classes[a.classe] ||= { classe: a.classe, atual: 0, projetada: 0, alvo: 0, ativos: [] });
    c.atual += linha.atual; c.projetada += linha.projetada; c.alvo += linha.alvo;
    c.ativos.push(linha);
  }
  // o resto da base é dinheiro parado (A investir): sem esta linha os % não fecham 100
  const soma = (k) => Object.values(classes).reduce((t, c) => t + c[k], 0);
  const resto = { atual: Math.max(0, 1 - soma('atual')), projetada: Math.max(0, 1 - soma('projetada')) };
  return {
    caixa: resto,
    classes: Object.values(classes).sort((a, b) => b.alvo - a.alvo),
    reserva: foto.reserva ? { ...foto.reserva, projetada: c2(foto.reserva.saldo + paraReserva) } : null,
  };
}
