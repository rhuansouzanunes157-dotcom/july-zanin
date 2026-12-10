// Planos de venda do sistema (Individual, Expansão, Plus). Cada módulo liga/desliga por plano,
// sem mudar o código: o plano do salão fica em settings/plan (só o fornecedor altera, pelo
// Console do Firebase). Sem esse documento vale o DEFAULT_PLAN do config.js.
// Este mesmo arquivo é usado pelo robô do WhatsApp.

export const MODULES = {
  agenda: { label: 'Agenda e agendamentos', group: 'Atendimento' },
  online: { label: 'Página de agendamento online', group: 'Atendimento' },
  clientes: { label: 'Cadastro de clientes e histórico', group: 'Atendimento' },
  ficha: { label: 'Ficha de anamnese e fotos antes/depois', group: 'Atendimento' },
  espera: { label: 'Lista de espera', group: 'Atendimento' },
  pacotes: { label: 'Pacotes de sessões', group: 'Atendimento' },
  whatsapp: { label: 'WhatsApp: confirmação e lembretes', group: 'WhatsApp' },
  waMenu: { label: 'WhatsApp: menu automático', group: 'WhatsApp' },
  campanhas: { label: 'WhatsApp: campanhas e aniversários', group: 'WhatsApp' },
  satisfacao: { label: 'Pesquisa de satisfação e avaliação no Google', group: 'WhatsApp' },
  ia: { label: 'Atendente com inteligência artificial (em breve)', group: 'WhatsApp', soon: true },
  financeiro: { label: 'Caixa: receitas, despesas e pagamentos', group: 'Gestão' },
  contas: { label: 'Contas fixas, parcelas e previsão de caixa', group: 'Gestão' },
  pix: { label: 'Sinal via Pix', group: 'Gestão' },
  mercadopago: { label: 'Pix com confirmação automática (Mercado Pago)', group: 'Gestão' },
  equipe: { label: 'Equipe com acessos e permissões', group: 'Gestão' },
  comissoes: { label: 'Comissões, vales e fechamento', group: 'Gestão' },
  estoque: { label: 'Estoque e venda de produtos', group: 'Gestão' },
  relatorios: { label: 'Relatórios completos e exportação', group: 'Gestão' },
  vitrine: { label: 'Vitrine de produtos na página de agendamento', group: 'Atendimento' },
  galeria: { label: 'Galeria de trabalhos na página de agendamento', group: 'Atendimento' },
  fidelidade: { label: 'Fidelidade com cashback', group: 'Atendimento' },
  vales: { label: 'Vale-presente digital', group: 'Atendimento' },
  metas: { label: 'Metas da equipe', group: 'Gestão' },
  push: { label: 'Notificações no celular', group: 'Gestão' },
  gcal: { label: 'Sincronizar com o Google Agenda', group: 'Gestão' },
  backup: { label: 'Backup diário automático', group: 'Gestão' },
  unidades: { label: 'Várias unidades (filiais)', group: 'Gestão' },
};

const BASE = ['agenda', 'online', 'clientes', 'ficha', 'whatsapp', 'waMenu', 'financeiro', 'push', 'backup'];
const EXP = [...BASE, 'espera', 'pix', 'equipe', 'comissoes', 'estoque', 'fidelidade', 'metas', 'galeria'];
const PLUS = [...EXP, 'pacotes', 'campanhas', 'satisfacao', 'contas', 'relatorios', 'vitrine', 'mercadopago', 'ia', 'vales', 'gcal', 'unidades'];
export const PLANS = {
  individual: { label: 'Individual', desc: 'Para a profissional que atende sozinha.', maxPros: 1, modules: BASE },
  expansao: { label: 'Expansão', desc: 'Para o salão com equipe crescendo.', maxPros: 5, modules: EXP },
  plus: { label: 'Plus', desc: 'Tudo liberado, sem limite de equipe.', maxPros: 999, modules: PLUS },
};
export const PLAN_ORDER = ['individual', 'expansao', 'plus'];

/** Junta o plano com ajustes avulsos ({ modules: { x: true/false }, maxPros }). */
export function resolvePlan(doc, fallback = 'plus') {
  const id = PLANS[doc?.plan] ? doc.plan : fallback;
  const p = PLANS[id];
  const set = new Set(p.modules);
  for (const [k, v] of Object.entries(doc?.modules || {})) { if (v) set.add(k); else set.delete(k); }
  set.delete('ia'); // ainda não lançado: fica desligado em todos os planos
  return { id, label: p.label, desc: p.desc, maxPros: Number(doc?.maxPros) || p.maxPros, modules: set, has: (m) => set.has(m) };
}
/** Menor plano que tem o módulo (para o convite "disponível no plano X"). */
export function planFor(mod) { return PLAN_ORDER.find((k) => PLANS[k].modules.includes(mod)) || 'plus'; }
