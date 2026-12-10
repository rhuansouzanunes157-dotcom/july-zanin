// Estoque fracionado: o produto tem embalagem (frasco, tubo, pote) com conteúdo (ml, g, unidades).
// O saldo (stock) e o mínimo (minStock) ficam sempre na medida (ml, g...). Custo e preço de venda são por embalagem.
// Produtos antigos sem "size" contam como embalagem de 1 (mesmo comportamento de antes).
import { S } from './app.js';
import { round2, sum, today, addDays, esc } from './util.js';

export const MEASURES = { ml: 'ml', g: 'g', un: 'un', aplic: 'aplicação', dose: 'dose', cm: 'cm' };
export const PACKS = ['frasco', 'tubo', 'pote', 'bisnaga', 'caixa', 'pacote', 'galão', 'refil', 'unidade'];

export const psize = (p) => Math.max(0.0001, Number(p?.size) || 1);
export const pmeasure = (p) => p?.measure || p?.unit || 'un';
export const fractional = (p) => psize(p) > 1;
export const pack = (p) => p?.pack || (fractional(p) ? 'frasco' : 'un');
const plural = (w, n) => (n === 1 || w === 'un' ? w : w.endsWith('ão') ? `${w.slice(0, -2)}ões` : `${w}s`);
const num = (n) => (Math.round(n * 100) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });

/** custo de 1 ml/g/un */
export const unitCost = (p) => round2((Number(p?.cost) || 0) / psize(p) * 10000) / 10000;
/** "3 frascos + 8 ml" ou "12 un" */
export function fmtStock(p, q = Number(p?.stock) || 0) {
  const m = pmeasure(p);
  if (!fractional(p)) return `${num(q)} ${MEASURES[m] || m}`;
  const size = psize(p); const neg = q < 0; q = Math.abs(q);
  const full = Math.floor(q / size + 1e-9); const rest = round2(q - full * size);
  const parts = [];
  if (full) parts.push(`${full} ${plural(pack(p), full)}`);
  if (rest > 0.0001) parts.push(`${num(rest)} ${MEASURES[m] || m}`);
  return (neg ? '−' : '') + (parts.join(' + ') || `0 ${plural(pack(p), 0)}`);
}
export const fmtQty = (p, q) => `${num(q)} ${MEASURES[pmeasure(p)] || pmeasure(p)}`;
export const isLow = (p) => p && p.controls !== false && p.active !== false && Number(p.stock) <= Number(p.minStock || 0);
/** quanto falta da embalagem aberta (0..1) */
export function openFraction(p) {
  if (!fractional(p)) return null;
  const q = Math.max(0, Number(p.stock) || 0); const size = psize(p);
  const rest = q - Math.floor(q / size + 1e-9) * size;
  return rest > 0.0001 ? rest / size : q > 0 ? 1 : 0;
}

/** material usado por um serviço: [{productId, qty, product, cost}] */
export function serviceMaterials(svc) {
  return (svc?.products || []).map((x) => { const product = S.products.find((p) => p.id === x.productId); return { ...x, qty: Number(x.qty) || 0, product, cost: product ? round2((Number(x.qty) || 0) * unitCost(product)) : 0 }; }).filter((x) => x.product);
}
export const materialCost = (svc) => round2(sum(serviceMaterials(svc), (x) => x.cost));
export function margin(svc) { const price = Number(svc?.price) || 0; const c = materialCost(svc); return { cost: c, profit: round2(price - c), pct: price ? Math.round(((price - c) / price) * 100) : 0 }; }

/** Consumo nos últimos 30 dias, quanto rende e quantos dias dura. */
export function usage(p, days = 30) {
  const from = addDays(today(), -days);
  let used = 0;
  for (const a of S.appts || []) if (a.status === 'concluido' && a.date >= from && a.checkout?.stock?.[p.id]) used += Number(a.checkout.stock[p.id]) || 0;
  const perDay = used / days;
  const stock = Math.max(0, Number(p.stock) || 0);
  const svcs = (S.services || []).filter((s) => s.active !== false && (s.products || []).some((x) => x.productId === p.id && Number(x.qty) > 0));
  const per = svcs.map((s) => ({ service: s, qty: Number(s.products.find((x) => x.productId === p.id).qty) }));
  const avgPer = per.length ? sum(per, (x) => x.qty) / per.length : 0;
  return {
    used: round2(used), perMonth: round2(perDay * 30),
    daysLeft: perDay > 0 ? Math.floor(stock / perDay) : null,
    yields: avgPer > 0 ? Math.floor(stock / avgPer + 1e-9) : null,
    perService: per.map((x) => ({ ...x, n: Math.floor(stock / x.qty + 1e-9) })),
  };
}

/** Converte "N embalagens + resto" para a medida. */
export const toMeasure = (p, packs = 0, rest = 0) => round2((Number(packs) || 0) * psize(p) + (Number(rest) || 0));

/** Mapa de baixa {productId: qtd na medida} para materiais do serviço + produtos vendidos (por embalagem). */
export function stockMoves(materials = [], sold = []) {
  const out = {};
  for (const x of materials) { const p = S.products.find((y) => y.id === x.productId); if (p && p.controls !== false && Number(x.qty) > 0) out[p.id] = round2((out[p.id] || 0) + Number(x.qty)); }
  for (const l of sold) { const p = S.products.find((y) => y.id === l.productId); if (p && p.controls !== false && Number(l.qty) > 0) out[p.id] = round2((out[p.id] || 0) + Number(l.qty) * psize(p)); }
  return out;
}
export const stockBar = (p) => { const f = openFraction(p); return f == null ? '' : `<div class="st-bar" title="Embalagem aberta: ${Math.round(f * 100)}%"><div style="width:${Math.round(f * 100)}%"></div></div>`; };
export const productLabel = (p) => `${esc(p.name)}${fractional(p) ? ` <span class="tiny muted">${esc(pack(p))} ${num(psize(p))} ${esc(MEASURES[pmeasure(p)] || pmeasure(p))}</span>` : ''}`;

// ---------------------------------------------------------------------------
// Histórico de estoque: toda entrada/saída vira um registro (quem, quando, por quê)
// ---------------------------------------------------------------------------
export const LOG_KINDS = { entrada: 'Entrada (compra)', saida: 'Saída manual', atendimento: 'Usado em atendimento', venda: 'Vendido', estorno: 'Estorno (desfez finalização)', ajuste: 'Ajuste de contagem' };
/** moves: { productId: quantidade na medida do produto } ; sign: -1 saiu, +1 entrou */
export function stockLogOps(moves, sign, kind, { ref = null, reason = '', now = Date.now() } = {}) {
  return Object.entries(moves || {}).filter(([, q]) => Number(q)).map(([pid, q]) => {
    const p = S.products.find((x) => x.id === pid);
    return { op: 'set', path: 'stockLog', id: S.db.newId('stockLog'), data: { productId: pid, productName: p?.name || '', qty: round2(sign * Number(q)), after: p ? round2((Number(p.stock) || 0) + sign * Number(q)) : null, kind, reason: String(reason || '').slice(0, 160), ref, at: now, date: today(), by: S.user?.uid || null, byName: S.me?.name || '' } };
  });
}
/** Produtos que ficariam com estoque negativo depois de tirar "moves". */
export function goesNegative(moves) {
  return Object.entries(moves || {}).map(([pid, q]) => ({ p: S.products.find((x) => x.id === pid), q: Number(q) || 0 }))
    .filter(({ p, q }) => p && p.controls !== false && (Number(p.stock) || 0) - q < -0.0001);
}
