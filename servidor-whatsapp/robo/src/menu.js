// Menu automático do WhatsApp (sem IA): textos e regras puras, testáveis sem WhatsApp.
// O robô (index.js) cuida do estado da conversa e do envio com intervalo.

export const MENU_TEMPLATES = {
  menuWelcome: 'Olá, {nome}! 💕 Que bom falar com você.\nAqui é o atendimento do *{salao}*. Como posso ajudar?\n\nResponda com o número:\n\n*1* · Serviços e preços\n*2* · Agendar um horário\n*3* · Meus horários (ver ou cancelar)\n*4* · Endereço e horário de funcionamento\n*5* · Falar com a equipe\n\n_Digite *menu* a qualquer momento para ver estas opções._',
  menuBook: '📅 *Agende em poucos cliques*\nEscolha o serviço, a profissional e o horário que preferir:\n{link}\n\nSe preferir, responda *5* que a equipe agenda pra você. 💕',
  menuHuman: 'Prontinho, {nome}! 🙋‍♀️ Já avisei a equipe e logo alguém continua a conversa por aqui.\n\nEnquanto isso, pode ir contando como podemos ajudar.',
  menuHumanClosed: 'Prontinho, {nome}! 🙋‍♀️ Já avisei a equipe. Agora estamos fora do horário de atendimento, então respondemos {abre}.\n\nPode deixar sua mensagem que vamos ler com carinho.',
  menuUnknown: 'Desculpe, {nome}, não entendi. 🙈 Responda só com o *número* da opção:\n\n*1* Serviços e preços · *2* Agendar · *3* Meus horários · *4* Endereço · *5* Falar com a equipe',
  menuAlertSalon: '🙋‍♀️ *{nome_completo}* pediu atendimento no WhatsApp.\nNúmero: {telefone_cliente}\nConversa: https://wa.me/{telefone_cliente}\n\nO robô fica em silêncio nessa conversa por {horas}h (ou até devolver no painel).',
};

const pad = (n) => String(n).padStart(2, '0');
const DOW = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DOW_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const money = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(v) || 0);
const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const hhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function fmtDuration(min) {
  min = Number(min) || 0; if (!min) return '';
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h}h${m ? pad(m) : ''}` : `${m} min`;
}

/** O que a cliente quis dizer. */
const GREET = /^(oi+e?|ola|ol[aá]+|bom dia|boa tarde|boa noite|hey|hello|eai|e ai|opa|alo|menu|inicio|comecar|voltar|0|ajuda|help|oi tudo bem.*|ola tudo bem.*|tudo bem\??)[\s!.?😊💕❤️🥰]*$/;
export function parseChoice(text) {
  const t = norm(text).replace(/[*_~]/g, '');
  if (!t) return { k: 'none' };
  const cancel = t.match(/^(?:cancelar|cancela|desmarcar|c)\s*#?\s*(\d{1,2})$/);
  if (cancel) return { k: 'cancel', n: Number(cancel[1]) };
  if (/^[1-5][\s.)!-]*$/.test(t)) return { k: 'opt', n: Number(t[0]) };
  if (/^(1|um|servicos?|precos?|valores?|tabela|quanto custa.*|servicos e precos)$/.test(t)) return { k: 'opt', n: 1 };
  if (/^(2|dois|agendar|marcar|agenda|horarios? disponiveis|quero agendar.*|quero marcar.*)$/.test(t)) return { k: 'opt', n: 2 };
  if (/^(3|tres|meus horarios|meu horario|minha reserva|meus agendamentos)$/.test(t)) return { k: 'opt', n: 3 };
  if (/^(4|quatro|endereco|onde fica.*|localizacao|horario de funcionamento|que horas abre.*)$/.test(t)) return { k: 'opt', n: 4 };
  if (/^(5|cinco|atendente|humano|pessoa|falar com (a )?(july|equipe|atendente|alguem|pessoa).*|quero falar com.*)$/.test(t)) return { k: 'opt', n: 5 };
  if (GREET.test(t)) return { k: 'menu' };
  return { k: 'text' };
}

/** Lista de serviços e preços (só os ativos e disponíveis online), agrupada por categoria. */
export function servicesText(services, salonName) {
  const list = services.filter((s) => s.active !== false && s.online !== false && s.name)
    .sort((a, b) => String(a.category || '').localeCompare(String(b.category || ''), 'pt-BR') || String(a.name).localeCompare(String(b.name), 'pt-BR'));
  if (!list.length) return null;
  const groups = new Map();
  list.forEach((s) => { const c = s.category || 'Serviços'; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(s); });
  const anyFrom = list.some((s) => s.priceFrom);
  const lines = [`✨ *Serviços e preços — ${salonName}*`];
  for (const [cat, arr] of groups) {
    lines.push('', `*${cat}*`);
    arr.forEach((s) => lines.push(`• ${s.name} — ${s.priceFrom ? 'a partir de ' : ''}${money(s.price)}${s.duration ? ` · ${fmtDuration(s.duration)}` : ''}`));
  }
  if (anyFrom) lines.push('', '_Valores "a partir de" variam conforme comprimento, volume e técnica. Confirmamos no atendimento._');
  lines.push('', 'Para agendar, responda *2*. Para voltar ao menu, *menu*.');
  return lines.join('\n');
}

/** Horário de funcionamento do salão = união dos horários da equipe, por dia da semana. */
export function weekHours(pros) {
  const out = [];
  for (let d = 0; d < 7; d++) {
    let o = null, c = null;
    for (const p of pros) {
      if (p.active === false) continue;
      const h = p.hours?.[String(d)];
      if (!h?.on) continue;
      o = o == null || toMin(h.start) < o ? toMin(h.start) : o;
      c = c == null || toMin(h.end) > c ? toMin(h.end) : c;
    }
    out.push(o == null ? null : { start: hhmm(o), end: hhmm(c) });
  }
  return out;
}
export function hoursText(pros) {
  const w = weekHours(pros);
  const order = [1, 2, 3, 4, 5, 6, 0];
  const lines = []; let i = 0;
  while (i < order.length) {
    const d = order[i]; const h = w[d]; let j = i;
    while (j + 1 < order.length && JSON.stringify(w[order[j + 1]]) === JSON.stringify(h)) j++;
    const label = i === j ? DOW[d] : `${DOW[d]} a ${DOW[order[j]]}`;
    lines.push(`• ${label[0].toUpperCase() + label.slice(1)}: ${h ? `${h.start} às ${h.end}` : 'fechado'}`);
    i = j + 1;
  }
  return lines.join('\n');
}
/** Está aberto agora? Se não, quando abre (texto). */
export function openNow(pros, closedDates = [], now = new Date()) {
  const w = weekHours(pros);
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const nm = now.getHours() * 60 + now.getMinutes();
  const t = w[now.getDay()];
  if (t && !closedDates.includes(ymd(now)) && nm >= toMin(t.start) && nm < toMin(t.end)) return { open: true };
  for (let i = 0; i < 8; i++) {
    const d = new Date(now); d.setDate(d.getDate() + i);
    const h = w[d.getDay()];
    if (!h || closedDates.includes(ymd(d))) continue;
    if (i === 0 && nm >= toMin(h.start)) continue;
    return { open: false, when: `${i === 0 ? 'hoje' : i === 1 ? 'amanhã' : `na ${DOW[d.getDay()]}`} a partir das ${h.start}` };
  }
  return { open: false, when: 'assim que possível' };
}
export function infoText(salon, pros) {
  const lines = [`📍 *${salon.name || 'Nosso salão'}*`];
  if (salon.address) lines.push(salon.address, `Como chegar: https://maps.google.com/?q=${encodeURIComponent(salon.address)}`);
  lines.push('', '🕘 *Horário de funcionamento*', hoursText(pros));
  if (salon.phone) lines.push('', `📞 ${salon.phone}`);
  if (salon.instagram) lines.push(`📸 Instagram: @${String(salon.instagram).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '')}`);
  lines.push('', 'Para agendar, responda *2*. Para voltar ao menu, *menu*.');
  return lines.join('\n');
}

const STATUS_TXT = { agendado: 'agendado', confirmado: 'confirmado ✅', aguardando_sinal: 'aguardando sinal ⏳' };
export function myApptsText(list, { link }) {
  if (!list.length) return `Não encontrei horários marcados para este número. 🤔\n\nPara agendar: ${link}\nSe você marcou com outro número, responda *5* que a equipe te ajuda.`;
  const lines = ['📅 *Seus próximos horários*', ''];
  list.forEach((a, i) => {
    const d = new Date(`${a.date}T12:00:00`);
    lines.push(`*${i + 1})* ${DOW_SHORT[d.getDay()]}, ${a.date.slice(8, 10)}/${a.date.slice(5, 7)} às ${a.start} — ${a.serviceName}${a.professionalName ? ` com ${String(a.professionalName).split(' ')[0]}` : ''} · _${STATUS_TXT[a.status] || a.status}_`);
  });
  lines.push('', `Para cancelar, responda *cancelar ${list.length > 1 ? 'e o número' : '1'}*${list.length > 1 ? ' (ex.: *cancelar 1*)' : ''}.`, `Para remarcar, cancele e escolha outro horário: ${link}`);
  return lines.join('\n');
}

const render = (tpl, v) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
const MIN = 60000;
/**
 * Um passo da conversa do menu. Não grava nada: devolve as respostas, o novo estado da conversa
 * e as ações que o robô (ou o simulador do painel) executa.
 * ctx: { text, chat, now, salon, services, pros, appts (próximos da cliente, em ordem), link, name, tpl(k), cancelMinHours }
 */
export function menuStep(ctx) {
  const { text, now, salon = {}, link = '', name = '' } = ctx;
  const chat = { ...(ctx.chat || {}) };
  const tpl = (k) => ctx.tpl?.(k) || MENU_TEMPLATES[k];
  const v = { nome: String(name || '').trim().split(/\s+/)[0] || '', nome_completo: name || '', salao: salon.name || '', link };
  const out = { replies: [], chat, actions: [] };
  const say = (t) => out.replies.push(t);
  const choice = parseChoice(text);
  const welcome = () => { say(render(tpl('menuWelcome'), v).replace(/, !/, '!')); chat.lastMenuAt = now; };
  chat.lastIn = now;
  if (choice.k === 'none') return out;
  if (choice.k === 'menu') { welcome(); return out; }
  if (choice.k === 'cancel') {
    const fresh = chat.list?.length && now - (chat.listAt || 0) < 30 * MIN;
    if (!fresh) return menuStep({ ...ctx, chat, text: '3' });
    const id = chat.list[choice.n - 1];
    const a = (ctx.appts || []).find((x) => x.id === id);
    if (!a) { say(`Não encontrei o horário número ${choice.n}. Responda *3* para ver a lista de novo.`); return out; }
    const at = new Date(`${a.date}T${a.start}:00`).getTime();
    const minH = Number(ctx.cancelMinHours ?? salon.cancelMinHours ?? 4) || 0;
    const held = ['pago', 'pago_apos_expirar'].includes(a.deposit?.status) && !['devolvido', 'transferido'].includes(a.deposit?.resolution);
    if (held) { say(`Esse horário tem *sinal pago*, ${v.nome}. Para cancelar ou remarcar sem perder nada, vou te passar para a equipe. 💕`); out.actions.push({ type: 'handoff', reason: 'cancelar com sinal' }); return out; }
    if (at - now < minH * 3600000) { say(`Faltam menos de ${minH} horas para esse horário, então o cancelamento precisa ser com a equipe. Já estou chamando alguém pra você. 💕`); out.actions.push({ type: 'handoff', reason: 'cancelar em cima da hora' }); return out; }
    out.actions.push({ type: 'cancel', apptId: a.id });
    chat.list = null;
    return out; // a resposta sai depois que o cancelamento for gravado (modelo "cliente cancelou")
  }
  if (choice.k === 'opt') {
    chat.lastMenuAt = now; chat.unknownAt = null;
    if (choice.n === 1) say(servicesText(ctx.services || [], salon.name || '') || `Nossa tabela está sendo atualizada. Responda *5* que a equipe te passa os valores. 💕`);
    else if (choice.n === 2) say(link ? render(tpl('menuBook'), v) : 'Responda *5* que a equipe agenda pra você. 💕');
    else if (choice.n === 3) {
      const list = (ctx.appts || []).slice(0, 5);
      chat.list = list.map((a) => a.id); chat.listAt = now;
      say(myApptsText(list, { link }));
    } else if (choice.n === 4) say(infoText(salon, ctx.pros || []));
    else if (choice.n === 5) {
      const st = openNow(ctx.pros || [], salon.closedDates || [], new Date(now));
      say(render(tpl(st.open ? 'menuHuman' : 'menuHumanClosed'), { ...v, abre: st.when }));
      out.actions.push({ type: 'handoff', reason: 'pediu atendimento' });
    }
    return out;
  }
  // texto livre
  if (!chat.lastMenuAt || now - chat.lastMenuAt > 6 * 60 * MIN) { welcome(); return out; }
  if (!chat.unknownAt || now - chat.unknownAt > 10 * MIN) { say(render(tpl('menuUnknown'), v).replace(/, !/, '!').replace(/, ,/, ',')); chat.unknownAt = now; return out; }
  return out; // já explicou há pouco: fica quieto para não virar spam
}
