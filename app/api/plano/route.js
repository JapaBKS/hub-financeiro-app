import { revalidatePath } from 'next/cache';
import { supabaseServer } from '../../../lib/supabase';
import { rota, ok, checar, ErroDeUso, id, numero, data, lista } from '../../../lib/api';

export const POST = rota(async (b) => {
  const sb = supabaseServer();
  if (b.acao === 'gerar') {
    const itens = lista(b.itens, 'O plano');
    const p = b.plano || {};
    const plano = {
      valor_inicial: numero(p.valor_inicial, 'O valor', { min: 0 }),
      base_total: numero(p.base_total, 'A base'),
      alocacao: p.alocacao,
      saldos_ids: (p.saldos_ids || []).map(String),
    };
    checar(await sb.rpc('gerar_plano', { p_plano: plano, p_itens: itens }));
  } else if (b.acao === 'executar') {
    checar(await sb.rpc('executar_item_plano', {
      p_item: id(b.item),
      p_data: data(b.data, 'A data'),
      p_qtd: b.qtd == null || b.qtd === '' ? null : numero(b.qtd, 'A quantidade'),
      p_preco: numero(b.preco, 'O preço'),
    }));
  } else if (b.acao === 'desfazer') {
    checar(await sb.rpc('desfazer_item_plano', { p_item: id(b.item) }));
  } else if (b.acao === 'pular') {
    checar(await sb.from('plano_itens').update({ status: 'pulado' }).eq('id', id(b.item)).eq('status', 'pendente'));
  } else {
    throw new ErroDeUso('Ação desconhecida.');
  }
  for (const rotaPagina of ['/recomendacoes', '/negociacoes', '/carteira', '/impostos', '/']) revalidatePath(rotaPagina);
  return ok();
});
