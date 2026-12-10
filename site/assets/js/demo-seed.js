// Dados de exemplo para o modo demonstração
import { DEFAULT_SALON, DEFAULT_HOURS, ROLES } from './defaults.js';
import { today, addDays, addMonths, toMin, toHHMM, dow, phoneKey, round2 } from './util.js';
import { hoursFor, lockCreateOps, roundDuration } from './schedule.js';

export const DEMO_ACCOUNTS = [
  { email: 'july@demo.com', pass: 'demo', uid: 'u_july', label: 'July (administradora)' },
  { email: 'recepcao@demo.com', pass: 'demo', uid: 'u_recep', label: 'Recepção' },
  { email: 'ana@demo.com', pass: 'demo', uid: 'u_ana', label: 'Ana (profissional)' },
];

function rng(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }

export function seedDemo(db, auth) {
  const r = rng(42);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const ops = [];
  const put = (path, id, data) => ops.push({ op: 'set', path, id, data });
  const t = today();

  put('settings', 'salon', {
    ...DEFAULT_SALON, phone: '554899350387', address: 'Rua das Flores, 123 — Centro', instagram: '@julyzanin', googleReviewUrl: 'https://g.page/r/july-zanin-demo/review', payFees: { pix: 0, debito: 1.39, credito: 3.19, creditoParc: 4.99, dinheiro: 0, outro: 0 }, commissionBase: 'bruto',
    deposit: { ...DEFAULT_SALON.deposit, mode: 'manual', type: 'percent', value: 30, minPrice: 150, holdMinutes: 30, pixKey: '11987654321', pixName: 'July Zanin Beauty', pixCity: 'Sao Paulo' },
    wa: { ...DEFAULT_SALON.wa, enabled: true, afterVisit: true, survey: true, returnReminder: true, birthday: true },
    loyalty: { on: true, pct: 5, days: 90, maxPct: 100, products: false },
    gift: { on: true, online: true, values: [50, 100, 150, 200, 300], custom: true, min: 30, max: 1000, days: 180 },
  });
  put('settings', 'owner', { uid: 'u_july' });
  put('settings', 'waStatus', { state: 'open', number: '5511987654321', profileName: 'July Zanin Beauty', updatedAt: Date.now(), workerSeen: Date.now(), demo: true });

  const pros = [
    { id: 'p_july', name: 'July Zanin', title: 'Cabeleireira e colorista', color: '#E07A9B', commission: 0, phone: '11987654321' },
    { id: 'p_ana', name: 'Ana Souza', title: 'Manicure e pedicure', color: '#9B7AE0', commission: 50, phone: '11981112222' },
    { id: 'p_bia', name: 'Bia Lima', title: 'Cabeleireira', color: '#5FA8D3', commission: 40, phone: '11983334444' },
    { id: 'p_carla', name: 'Carla Mendes', title: 'Sobrancelhas, cílios e make', color: '#4DB6AC', commission: 45, phone: '11985556666' },
  ];
  pros.forEach((p, i) => {
    put('professionals', p.id, { name: p.name, title: p.title, color: p.color, active: true, bookable: true, order: i, hours: DEFAULT_HOURS, dateHours: {}, userUid: p.id === 'p_july' ? 'u_july' : p.id === 'p_ana' ? 'u_ana' : null });
    put('staffPrivate', p.id, { phone: p.phone, commission: p.commission, productCommission: p.commission ? 10 : 0, serviceCommissions: {}, notes: '' });
  });

  put('users', 'u_july', { name: 'July Zanin', email: 'july@demo.com', role: 'admin', professionalId: 'p_july', active: true, perms: ROLES.admin.perms });
  put('users', 'u_recep', { name: 'Recepção', email: 'recepcao@demo.com', role: 'recepcao', professionalId: null, active: true, perms: ROLES.recepcao.perms });
  put('users', 'u_ana', { name: 'Ana Souza', email: 'ana@demo.com', role: 'profissional', professionalId: 'p_ana', active: true, perms: ROLES.profissional.perms });

  const services = [
    ['s1', 'Corte feminino', 'Cabelo', 120, 60, ['p_july', 'p_bia']],
    ['s2', 'Escova modeladora', 'Cabelo', 70, 45, ['p_july', 'p_bia']],
    ['s3', 'Coloração (raiz)', 'Coloração', 180, 90, ['p_july']],
    ['s4', 'Mechas / luzes', 'Coloração', 450, 180, ['p_july'], true],
    ['s5', 'Hidratação profunda', 'Tratamentos', 110, 45, ['p_july', 'p_bia']],
    ['s6', 'Progressiva', 'Tratamentos', 380, 150, ['p_bia'], true],
    ['s7', 'Manicure', 'Unhas', 40, 45, ['p_ana']],
    ['s8', 'Pedicure', 'Unhas', 50, 45, ['p_ana']],
    ['s9', 'Pé e mão', 'Unhas', 85, 90, ['p_ana']],
    ['s10', 'Alongamento em gel', 'Unhas', 180, 120, ['p_ana']],
    ['s11', 'Design de sobrancelha', 'Sobrancelhas e cílios', 55, 30, ['p_carla']],
    ['s12', 'Sobrancelha com henna', 'Sobrancelhas e cílios', 75, 45, ['p_carla']],
    ['s13', 'Lash lifting', 'Sobrancelhas e cílios', 150, 60, ['p_carla']],
    ['s14', 'Maquiagem social', 'Maquiagem', 200, 60, ['p_carla']],
    ['s15', 'Penteado', 'Cabelo', 180, 60, ['p_july', 'p_bia']],
  ];
  const RETURN = { s1: 45, s3: 30, s5: 30, s7: 15, s8: 20, s9: 20, s10: 21, s11: 20, s12: 25, s13: 45, s6: 120 };
  const INTAKE = { s3: ['alergia', 'gestante', 'quimica', 'couro'], s4: ['alergia', 'gestante', 'quimica', 'couro'], s6: ['alergia', 'gestante', 'quimica'], s13: ['alergia', 'cirurgia'] };
  const MATS = {
    s1: [{ productId: 'pr2', qty: 15 }], s3: [{ productId: 'pr1', qty: 60 }, { productId: 'pr2', qty: 20 }], s4: [{ productId: 'pr1', qty: 90 }, { productId: 'pr2', qty: 25 }],
    s5: [{ productId: 'pr3', qty: 30 }, { productId: 'pr2', qty: 15 }], s7: [{ productId: 'pr4', qty: 0.5 }, { productId: 'pr7', qty: 10 }], s8: [{ productId: 'pr4', qty: 0.5 }, { productId: 'pr7', qty: 10 }],
    s9: [{ productId: 'pr4', qty: 1 }, { productId: 'pr7', qty: 20 }], s12: [{ productId: 'pr6', qty: 0.5 }],
  };
  services.forEach(([id, name, category, price, duration, professionalIds, priceFrom], i) => {
    put('services', id, { name, category, price, duration, professionalIds, priceFrom: !!priceFrom, active: true, online: true, order: i, description: '', returnDays: RETURN[id] || 0, products: MATS[id] || [], ...(INTAKE[id] ? { intake: true, intakeFields: INTAKE[id] } : {}) });
  });

  [['VIP', '#C99A2E'], ['Noiva', '#7C5CC4'], ['Cacheada', '#D6336C'], ['Indicação', '#2F9E73'], ['Sensibilidade no couro cabeludo', '#E8590C']].forEach(([name, color], i) => put('lists', `tag_${name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, { kind: 'tag', name, color, order: i }));
  [['Distribuidora Bella Hair'], ['Imobiliária Centro'], ['Celesc'], ['Contabilidade Silva']].forEach(([name], i) => put('lists', `supplier_${i}`, { kind: 'supplier', name, order: i }));
  // estoque fracionado: [id, nome, marca, embalagem, conteúdo, medida, embalagens, mínimo (embalagens), custo, venda]
  const products = [
    ['pr1', 'Tintura 7.0 louro médio', 'Profissional', 'tubo', 60, 'g', 18.5, 6, 22, 0],
    ['pr2', 'Shampoo pós-química', 'Profissional', 'frasco', 1000, 'ml', 3.4, 2, 65, 0],
    ['pr3', 'Máscara de hidratação', 'Profissional', 'pote', 500, 'g', 4.2, 2, 89, 0],
    ['pr4', 'Esmalte (linha do salão)', 'Variados', 'frasco', 9, 'ml', 38.5, 12, 6, 0],
    ['pr5', 'Óleo reparador 60 ml', 'Revenda', 'frasco', 1, 'un', 3, 4, 38, 89],
    ['pr6', 'Henna para sobrancelha', 'Profissional', 'pote', 10, 'g', 1.6, 2, 45, 0],
    ['pr7', 'Removedor de esmalte', 'Variados', 'frasco', 500, 'ml', 2.3, 1, 18, 0],
    ['pr8', 'Leave-in termoprotetor', 'Revenda', 'frasco', 1, 'un', 7, 3, 42, 79],
  ];
  products.forEach(([id, name, brand, pack, size, measure, packs, minPk, cost, price]) => put('products', id, { name, brand, pack, size, measure, unit: measure, stock: Math.round(packs * size * 100) / 100, minStock: minPk * size, cost, price, controls: true, active: true, forSale: price > 0 }));

  const names = ['Mariana Alves', 'Fernanda Costa', 'Juliana Ribeiro', 'Camila Rocha', 'Patrícia Gomes', 'Larissa Martins', 'Beatriz Santos', 'Amanda Oliveira', 'Gabriela Pereira', 'Renata Carvalho', 'Letícia Araújo', 'Vanessa Dias', 'Aline Barbosa', 'Tatiane Moreira', 'Priscila Teixeira', 'Daniela Cardoso', 'Natália Freitas', 'Carolina Lopes', 'Isabela Nunes', 'Bruna Correia', 'Rafaela Mendes', 'Luana Castro', 'Sabrina Pinto', 'Débora Fernandes', 'Helena Duarte'];
  const clients = names.map((name, i) => {
    const phone = phoneKey(`119${String(70000000 + i * 137731).slice(0, 8)}`);
    const bm = String(1 + Math.floor(r() * 12)).padStart(2, '0');
    const bd = String(1 + Math.floor(r() * 28)).padStart(2, '0');
    const birthday = i === 3 ? `199${i % 10}-${t.slice(5, 10)}` : i === 7 ? `1988-${addDays(t, 3).slice(5, 10)}` : `19${80 + (i % 20)}-${bm}-${bd}`;
    const c = { id: 'c' + (i + 1), name, phone, birthday, email: '', notes: '', tags: [i % 6 === 0 && 'VIP', i % 7 === 3 && 'Cacheada', i % 9 === 4 && 'Noiva', i % 8 === 5 && 'Indicação'].filter(Boolean), createdAt: Date.now() - (90 - i) * 86400000, source: i % 3 ? 'online' : 'painel' };
    if (i % 3 !== 1) {
      const no = { v: 'nao' };
      c.anamnesis = { answers: { alergia: i === 2 ? { v: 'sim', d: 'Amônia — usar coloração sem amônia' } : no, gestante: i === 9 ? { v: 'sim', d: '5 meses' } : no, quimica: i % 4 === 0 ? { v: 'sim', d: 'Progressiva há 3 meses' } : no, couro: no, medic: no, unhas: no, cirurgia: no }, updatedAt: Date.now() - (40 - i) * 86400000, source: i % 2 ? 'online' : 'painel', signedName: name };
    }
    if (i < 6) c.prefs = [{ drink: 'Café sem açúcar', chat: 'Adora conversar', formula: '7.1 + 8.0 (1:1), ox 20 vol, 35 min' }, { drink: 'Água com gás', chat: 'Prefere silêncio, gosta de ler' }, { drink: 'Chá de camomila', hair: 'Cacheado 3B, comprimento médio', nails: 'Amendoada, nude' }, { chat: 'Tímida no começo', music: 'MPB baixinho' }, { drink: 'Cappuccino', nails: 'Quadrada curta, vermelho' }, { brows: 'Henna castanho médio' }][i];
    put('clients', c.id, { ...c, id: undefined });
    if (c.phone) { const w = c.name.split(' '); put('clientIndex', c.phone, { first: w[0], initial: w[w.length - 1][0], anamnesisAt: c.anamnesis?.updatedAt || 0 }); }
    return c;
  });

  // agendamentos: 60 dias para trás até 14 para frente
  const proMap = Object.fromEntries(pros.map((p) => [p.id, p]));
  const svcByPro = {};
  services.forEach(([id, name, , price, duration, pids]) => pids.forEach((p) => (svcByPro[p] ||= []).push({ id, name, price, duration })));
  const salonDoc = ops.find((o) => o.id === 'salon').data;
  let n = 0;
  const prevRev = {}; const lastCb = {};
  const finance = []; const reviews = [];
  for (let d = -60; d <= 14; d++) {
    const date = addDays(t, d);
    for (const p of pros) {
      const proDoc = { active: true, hours: DEFAULT_HOURS, dateHours: {} };
      const h = hoursFor(proDoc, date, salonDoc);
      if (!h.on) continue;
      let cur = toMin(h.start);
      const end = toMin(h.end);
      const density = d < 0 ? 0.62 : d < 3 ? 0.55 : 0.28;
      while (cur < end - 30) {
        const s = pick(svcByPro[p.id]);
        const dur = roundDuration(s.duration);
        if (h.breaks?.some(([a, b]) => cur < toMin(b) && cur + dur > toMin(a))) { cur = toMin(h.breaks[0][1]); continue; }
        if (cur + dur > end) break;
        if (r() < density) {
          const c = pick(clients);
          const id = 'a' + (++n);
          let status = 'agendado';
          if (d < 0) status = r() < 0.06 ? 'faltou' : r() < 0.05 ? 'cancelado' : 'concluido';
          else if (d === 0) status = cur + dur < nowMinSafe() ? 'concluido' : r() < 0.5 ? 'confirmado' : 'agendado';
          else status = r() < 0.4 ? 'confirmado' : 'agendado';
          const price = s.price;
          const commissionPct = p.commission;
          const a = {
            clientId: c.id, clientName: c.name, clientPhone: c.phone, professionalId: p.id, professionalName: p.name,
            serviceId: s.id, serviceName: s.name, date, start: toHHMM(cur), end: toHHMM(cur + dur), duration: dur, price,
            status, origin: r() < 0.45 ? 'online' : 'painel', notes: '', createdAt: Date.now() - (30 - d) * 86400000,
          };
          if (status === 'concluido') {
            const method = pick(['pix', 'pix', 'pix', 'credito', 'credito', 'debito', 'dinheiro', 'dinheiro']);
            const pending = r() < 0.05;
            // descontos com motivo, cortesias, crédito parcelado e pagamento dividido, como no Recebido de verdade
            const roll = r();
            const courtesy = !pending && roll < 0.02 ? pick(['Retoque (garantia)', 'Aniversário', 'Parceria / divulgação']) : null;
            const discount = courtesy ? price : !pending && roll < 0.12 ? round2(price * pick([0.05, 0.1, 0.1, 0.15])) : 0;
            const discountReason = discount && !courtesy ? pick(['Cliente fiel', 'Pacote / combo', 'Atraso do salão', 'Primeira visita', 'Aniversário']) : null;
            const total = round2(price - discount);
            const fees = { pix: 0, debito: 1.39, credito: 3.19, creditoParc: 4.99, dinheiro: 0, outro: 0 };
            let payments = [];
            if (!pending && total > 0) {
              if (r() < 0.07 && total > 60) { const half = round2(Math.round(total / 2)); payments = [{ method: 'dinheiro', amount: half, installments: 1, fee: 0 }, { method: 'pix', amount: round2(total - half), installments: 1, fee: 0 }]; }
              else { const inst = method === 'credito' && total >= 150 && r() < 0.5 ? pick([2, 3, 3, 4]) : 1; const pc = method === 'credito' && inst > 1 ? fees.creditoParc : fees[method] || 0; payments = [{ method, amount: total, installments: inst, fee: round2(total * pc / 100) }]; }
            }
            const fee = round2(payments.reduce((t, l) => t + l.fee, 0));
            a.checkout = { total, service: total, discount, discountReason, courtesy, tip: 0, products: [], materialCost: round2(price * 0.07), method: payments[0]?.method || method, payments, fee, paidStatus: pending ? 'pendente' : 'pago', commissionBase: total, at: Date.now() + d * 86400000 };
            a.commissionPct = commissionPct; a.commissionValue = round2(total * commissionPct / 100);
            if (d >= -80 && d < 0 && !courtesy && total > 0) lastCb[c.id] = { a, id, c, date, d, cb: round2(total * 0.05) }; // demo: só o cashback da última visita (as anteriores já foram usadas)
            if (pending) finance.push({ type: 'in', category: 'Atendimento', description: `${s.name} — ${c.name}`, amount: total, date, method, status: 'pendente', apptId: id, clientId: c.id, clientName: c.name, professionalId: p.id, createdAt: Date.now() });
            else payments.forEach((l) => finance.push({ ...(date === t ? { by: Number(id.slice(1)) % 2 ? 'u_recep' : 'u_july' } : {}), type: 'in', category: 'Atendimento', description: `${s.name} — ${c.name}`, amount: l.amount, date, method: l.method, ...(l.installments > 1 ? { installments: l.installments } : {}), status: 'pago', apptId: id, clientId: c.id, clientName: c.name, professionalId: p.id, createdAt: Date.now() }));
            if (fee > 0) finance.push({ ...(date === t ? { by: Number(id.slice(1)) % 2 ? 'u_recep' : 'u_july' } : {}), type: 'out', category: 'Taxas de cartão', description: `Taxa da maquininha — ${c.name}`, amount: fee, date, method: 'outro', status: 'pago', apptId: id, createdAt: Date.now() });
            a.completedAt = Date.now() + d * 86400000;
            if (d >= -50 && r() < 0.38) {
              const score = pick([5, 5, 5, 5, 5, 4, 4, 4, 3]);
              const comment = score === 5 && r() < 0.4 ? pick(['Amei o resultado! 😍', 'Atendimento impecável, como sempre.', 'Melhor salão da cidade 💕', 'Saí me sentindo outra pessoa!']) : score <= 3 && r() < 0.7 ? pick(['Atrasou um pouco para começar.', 'Gostei, mas achei o corte curto demais.']) : '';
              reviews.push({ id, score, apptId: id, clientId: c.id, clientName: c.name, clientPhone: c.phone, professionalId: p.id, professionalName: p.name, serviceId: s.id, serviceName: s.name, date, createdAt: Date.now() + (d + 0.2) * 86400000, handled: score <= 3 && d < -7, ...(comment ? { comment } : {}) });
              a.reminders = { after: Date.now() + d * 86400000, survey: Date.now() + d * 86400000 };
            }
          }
          if (a.status === 'concluido' && a.date.slice(0, 7) === addMonths(t, -1).slice(0, 7)) prevRev[p.id] = (prevRev[p.id] || 0) + (a.checkout?.total || 0);
          put('appointments', id, a);
          if (!['cancelado', 'faltou'].includes(status) && d >= 0) ops.push(...lockCreateOps({ ...a, id }, { overwrite: true }));
          if (d >= 0 && !['cancelado'].includes(status)) put(`clientIndex/${c.phone}/bookings`, id, { apptId: id, date, start: a.start, end: a.end, duration: dur, professionalId: p.id, serviceName: s.name, professionalName: p.name, status });
        }
        cur += dur + (r() < 0.3 ? 30 : 0);
      }
    }
  }
  reviews.forEach((x) => { const { id, ...rest } = x; put('reviews', id, rest); });
  // avaliação baixa recente (gera alerta no início)
  put('reviews', 'rv_low', { score: 2, apptId: null, clientId: 'c11', clientName: clients[10].name, clientPhone: clients[10].phone, professionalId: 'p_bia', professionalName: 'Bia Lima', serviceId: 's2', serviceName: 'Escova modeladora', date: addDays(t, -2), createdAt: Date.now() - 2 * 86400000, comment: 'Esperei 25 minutos para ser atendida.' });

  // reserva online aguardando o sinal via Pix
  const hd = (() => { for (let i = 1; i < 8; i++) { const x = addDays(t, i); if (hoursFor({ active: true, hours: DEFAULT_HOURS, dateHours: {} }, x, salonDoc).on) return x; } return addDays(t, 1); })();
  const hold = { clientId: 'c6', clientName: clients[5].name, clientPhone: clients[5].phone, professionalId: 'p_july', professionalName: 'July Zanin', serviceId: 's4', serviceName: 'Mechas / luzes', date: hd, start: '18:00', end: '21:00', duration: 180, price: 450, status: 'aguardando_sinal', origin: 'online', notes: '', createdAt: Date.now() - 5 * 60000, notify: true, reminders: { depReq: Date.now() - 4 * 60000 }, deposit: { amount: 135, status: 'pendente', mode: 'manual', expiresAt: Date.now() + 25 * 60000 } };
  put('appointments', 'a_hold', hold);
  ops.push(...lockCreateOps({ ...hold, id: 'a_hold' }, { overwrite: true }));
  // a cliente mandou o comprovante do Pix pelo WhatsApp: fica esperando a July conferir
  hold.deposit.proofId = 'pf_demo'; hold.deposit.proofAt = Date.now() - 2 * 60000;
  const rcpt = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="560" viewBox="0 0 360 560"><rect width="360" height="560" fill="#fff"/><rect width="360" height="90" fill="#7A2E8E"/><text x="24" y="54" font-family="Arial" font-size="24" font-weight="700" fill="#fff">Banco Exemplo</text><circle cx="180" cy="150" r="30" fill="#E7F6EC"/><path d="M166 150l10 10 20-20" stroke="#1E8E4E" stroke-width="5" fill="none"/><text x="180" y="215" text-anchor="middle" font-family="Arial" font-size="18" fill="#333">Pix enviado</text><text x="180" y="262" text-anchor="middle" font-family="Arial" font-size="34" font-weight="700" fill="#111">R$ 135,00</text><g font-family="Arial" font-size="14" fill="#555"><text x="24" y="320">Para</text><text x="336" y="320" text-anchor="end" fill="#111">July Zanin Beauty Studio</text><text x="24" y="352">Chave Pix</text><text x="336" y="352" text-anchor="end" fill="#111">salao@exemplo.com</text><text x="24" y="384">De</text><text x="336" y="384" text-anchor="end" fill="#111">${clients[5].name}</text><text x="24" y="416">Data</text><text x="336" y="416" text-anchor="end" fill="#111">${hd.split('-').reverse().join('/')} · agora</text><text x="24" y="448">ID</text><text x="336" y="448" text-anchor="end" fill="#111">E1234567820261210DEMO</text></g><text x="180" y="520" text-anchor="middle" font-family="Arial" font-size="12" fill="#999">Comprovante de demonstração</text></svg>`;
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(rcpt))) : '';
  put('proofs', 'pf_demo', { status: 'pendente', apptId: 'a_hold', apptIds: ['a_hold'], groupId: null, phone: hold.clientPhone, clientName: hold.clientName, clientId: 'c6', serviceName: hold.serviceName, professionalName: 'July Zanin', date: hd, start: '18:00', expected: 135, mime: 'image/svg+xml', caption: 'Segue o comprovante 😊', parts: 1, hasFile: !!b64, expiresAt: hold.deposit.expiresAt, createdAt: Date.now() - 2 * 60000 });
  if (b64) put('proofs/pf_demo/parts', '0', { i: 0, data: b64 });
  put(`clientIndex/${hold.clientPhone}/bookings`, 'a_hold', { apptId: 'a_hold', date: hd, start: '18:00', end: '21:00', duration: 180, professionalId: 'p_july', serviceName: hold.serviceName, professionalName: 'July Zanin', status: 'aguardando_sinal', depositAmount: 135, expiresAt: hold.deposit.expiresAt, depositMode: 'manual' });

  // lista de espera
  // cliente bloqueada para agendar online (com histórico)
  { const cb = clients[clients.length - 2]; const at = Date.now() - 12 * 86400000;
    put('clients', cb.id, { ...cb, id: undefined, blocked: { reason: 'Faltas repetidas sem avisar: 3 faltas em 2 meses', at, by: 'u_july', byName: 'July Zanin' }, blockLog: [{ action: 'bloqueio', reason: 'Faltas repetidas sem avisar: 3 faltas em 2 meses', at, by: 'u_july', byName: 'July Zanin', noShows: 3 }] });
    if (cb.phone) put('blockedPhones', cb.phone, { at }); }
  Object.values(lastCb).forEach(({ a, id, c, date, d, cb }) => { a.checkout.cashbackEarned = cb; put('loyalty', `cb_${id}_g`, { clientId: c.id, clientName: c.name, kind: 'ganho', amount: cb, apptId: id, date, exp: addDays(date, 90), at: Date.now() + d * 86400000, by: 'u_july' }); });
  { const pros = Object.fromEntries(Object.entries(prevRev).map(([k, v]) => [k, Math.round((v * 1.1) / 100) * 100]).filter(([, v]) => v > 0));
    put('goals', t.slice(0, 7), { month: t.slice(0, 7), salon: Math.round(Object.values(pros).reduce((x, y) => x + y, 0) / 500) * 500, pros, updatedAt: Date.now(), by: 'u_july' }); }
  // galeria de trabalhos (demonstração: arte abstrata gerada aqui, sem fotos de pessoas reais)
  if (typeof document !== 'undefined') {
    const art = (w, h, hue, k) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, `hsl(${hue},62%,86%)`); g.addColorStop(1, `hsl(${(hue + 40) % 360},55%,62%)`); x.fillStyle = g; x.fillRect(0, 0, w, h);
      x.lineCap = 'round'; for (let i = 0; i < 26; i++) { x.strokeStyle = `hsla(${(hue + i * 7) % 360},70%,${40 + (i % 5) * 9}%,.35)`; x.lineWidth = w * (0.01 + (i % 4) * 0.008); x.beginPath(); const sx = (i / 26) * w; x.moveTo(sx, -10); x.bezierCurveTo(sx + w * 0.3 * Math.sin(i + k), h * 0.35, sx - w * 0.25 * Math.cos(i * k), h * 0.7, sx + w * 0.1, h + 10); x.stroke(); }
      x.fillStyle = 'rgba(255,255,255,.85)'; x.font = `600 ${Math.round(w * 0.06)}px Inter, sans-serif`; x.fillText('demonstração', w * 0.06, h * 0.94);
      const d = c.toDataURL('image/webp', 0.72); return d.startsWith('data:image/webp') ? d : c.toDataURL('image/jpeg', 0.72); };
    [['p_july', 330, 'Mechas loiro perolado'], ['p_july', 20, 'Morena iluminada'], ['p_july', 350, 'Corte long bob'], ['p_bia', 200, 'Escova modelada'], ['p_bia', 280, 'Hidratação profunda'], ['p_ana', 0, 'Unhas em gel nude'], ['p_ana', 310, 'Francesinha'], ['p_carla', 30, 'Design de sobrancelha']].forEach(([pid, hue, cap], i) => {
      try { const id = `gal${i + 1}`; const at = Date.now() - i * 86400000;
        put('gallery', id, { professionalId: pid, thumb: art(320, 400, hue, i + 1), caption: cap, createdAt: at, order: at, by: 'u_july' });
        put('galleryFull', id, { professionalId: pid, data: art(800, 1000, hue, i + 1), createdAt: at }); } catch {}
    });
  }
  // backup automático (na demonstração, só a lista das cópias que o robô guardaria)
  { const list = Array.from({ length: 30 }, (_, i) => { const d = addDays(t, -i); return { date: d, bytes: 2400000 + i * 3100, at: Date.now() - i * 86400000 - 4 * 3600000 }; });
    put('settings', 'backup', { list, keepDays: 30, last: { date: list[0].date, at: list[0].at, docs: 18342, bytes: list[0].bytes, reason: 'diário' }, error: null, updatedAt: Date.now() }); }
  // vales-presente: um vendido no balcão (ativo) e um pedido pelo link aguardando o Pix
  { const sold = addDays(t, -12);
    put('giftCards', 'PRESENTE', { value: 150, balance: 150, status: 'ativo', origin: 'balcao', fromName: 'Marcos Andrade', fromPhone: '5548991230000', toName: 'Luciana Andrade', message: 'Feliz aniversário, meu amor!', createdAt: Date.now() - 12 * 86400000, paidAt: Date.now() - 12 * 86400000, method: 'pix', expiresAt: addDays(sold, 180), by: 'u_july' });
    put('finance', 'gc_PRESENTE', { type: 'in', category: 'Vale-presente', description: 'Vale-presente PRES-ENTE — Marcos Andrade', amount: 150, date: sold, method: 'pix', status: 'pago', giftId: 'PRESENTE', createdAt: Date.now() - 12 * 86400000, by: 'u_july' });
    put('giftCards', 'MAE2026X', { value: 100, balance: 100, status: 'aguardando', origin: 'online', fromName: 'Fernanda Rocha', fromPhone: '5548998887766', toName: 'Dona Célia', message: 'Para a melhor mãe do mundo', createdAt: Date.now() - 3 * 3600000, expiresAt: addDays(t, 180) }); }
  put('waitlist', 'w1', { name: 'Paula Vieira', phone: '5511974441234', serviceId: 's13', serviceName: 'Lash lifting', professionalId: 'p_carla', professionalName: 'Carla Mendes', dateFrom: t, dateTo: addDays(t, 10), period: 'tarde', notes: 'Só consigo depois das 14h', status: 'ativa', origin: 'online', createdAt: Date.now() - 2 * 86400000 });
  put('waitlist', 'w2', { name: 'Marina Prado', phone: '5511975552345', serviceId: 's4', serviceName: 'Mechas / luzes', professionalId: 'p_july', professionalName: 'July Zanin', dateFrom: t, dateTo: addDays(t, 5), period: 'manha', notes: '', status: 'ativa', origin: 'online', createdAt: Date.now() - 86400000 });
  put('waitlist', 'w3', { name: 'Clara Nogueira', phone: '5511976663456', serviceId: 's9', serviceName: 'Pé e mão', professionalId: 'any', professionalName: '', dateFrom: addDays(t, 1), dateTo: addDays(t, 7), period: 'qualquer', notes: 'Sábado de preferência', status: 'ativa', origin: 'painel', createdAt: Date.now() - 3 * 3600000 });

  // ficha de anamnese enviada online por uma cliente nova (o painel anexa sozinho)
  put('intake', 'in1', { name: 'Yasmin Ferraz', phone: '5511977774567', birthday: '1996-04-12', answers: { alergia: { v: 'sim', d: 'Esmalte com formol' }, gestante: { v: 'nao' }, quimica: { v: 'nao' }, couro: { v: 'nao' }, medic: { v: 'nao' }, unhas: { v: 'sim', d: 'Unha do pé encravada' }, cirurgia: { v: 'nao' } }, consent: true, applied: false, createdAt: Date.now() - 3600000 });

  // vale da Ana neste mês
  const vd = t.slice(0, 8) + '05' <= t ? t.slice(0, 8) + '05' : t;
  put('payouts', 'v1', { kind: 'vale', professionalId: 'p_ana', amount: 200, date: vd, note: 'Adiantamento quinzenal', method: 'pix', paidAt: Date.now() - 5 * 86400000, closingId: null });
  finance.push({ type: 'out', category: 'Comissões', description: 'Vale — Ana Souza (Adiantamento quinzenal)', amount: 200, date: vd, method: 'pix', status: 'pago', payoutId: 'v1', professionalId: 'p_ana', createdAt: Date.now() });

  // um bloqueio de exemplo
  // uma cliente que pediu para falar com a equipe pelo menu do WhatsApp
  put('waChats', '5511977776666', { phone: '5511977776666', name: 'Juliana Prado', human: true, humanSince: Date.now() - 18 * 60000, humanUntil: Date.now() + 11 * 3600000, humanReason: 'pediu atendimento', unread: 2, lastIn: Date.now() - 4 * 60000, updatedAt: Date.now() });
  put('blocks', 'b1', { professionalId: 'p_bia', date: addDays(t, 2), start: '14:00', end: '16:00', reason: 'Consulta médica' });
  ops.push(...lockCreateOps({ id: 'b1', professionalId: 'p_bia', date: addDays(t, 2), start: '14:00', duration: 120 }, { overwrite: true, kind: 'block' }));

  // despesas: contas fixas (lançadas todo mês) + avulsas + uma parcelada
  const bills = [
    { id: 'bl_aluguel', type: 'out', description: 'Aluguel do espaço', amount: 2800, day: 5, category: 'Aluguel', supplier: 'Imobiliária Central', method: 'pix' },
    { id: 'bl_luz', type: 'out', description: 'Energia elétrica', amount: 480, day: 15, category: 'Contas (água/luz/internet)', supplier: 'Companhia de energia', method: 'pix' },
    { id: 'bl_net', type: 'out', description: 'Internet + telefone', amount: 129.9, day: 20, category: 'Contas (água/luz/internet)', supplier: 'Operadora', method: 'credito' },
    { id: 'bl_contador', type: 'out', description: 'Contabilidade', amount: 350, day: 10, category: 'Impostos', supplier: 'Escritório contábil', method: 'pix' },
  ];
  const curM = t.slice(0, 7);
  bills.forEach((b) => {
    const { id, ...rest } = b;
    put('bills', id, { ...rest, startMonth: addMonths(t.slice(0, 8) + '01', -2).slice(0, 7), active: true, createdAt: Date.now() });
    [-2, -1, 0].forEach((k) => {
      const ms = addMonths(t.slice(0, 8) + '01', k); const due = ms.slice(0, 8) + String(b.day).padStart(2, '0');
      const paid = k < 0 || due < addDays(t, -1);
      put('finance', `bl_${id}_${ms.slice(0, 7).replace('-', '')}`, { type: 'out', description: b.description, amount: b.id === 'bl_luz' ? 480 + k * 35 : b.amount, date: due, category: b.category, supplier: b.supplier, method: b.method, status: paid ? 'pago' : 'pendente', billId: id, billMonth: ms.slice(0, 7), createdAt: Date.now(), by: 'auto', ...(paid ? { paidAt: Date.now() } : {}) });
    });
  });
  [-2, -1, 0].forEach((k, i) => {
    const m = addMonths(t.slice(0, 8) + '01', k).slice(0, 8);
    finance.push({ type: 'out', category: 'Produtos', description: 'Compra de produtos — distribuidora', supplier: 'Distribuidora Beleza', amount: 940 + i * 120, date: m + '08', method: 'credito', status: 'pago', createdAt: Date.now() });
  });
  finance.push({ type: 'out', category: 'Produtos', description: 'Boleto tintas e descolorantes', supplier: 'Distribuidora Beleza', amount: 612.4, date: addDays(t, -3), method: 'pix', status: 'pendente', createdAt: Date.now() });
  finance.push({ type: 'out', category: 'Manutenção', description: 'Manutenção do ar-condicionado', supplier: 'Clima Frio', amount: 260, date: addDays(t, 2), method: 'pix', status: 'pendente', createdAt: Date.now() });
  [1, 2, 3, 4, 5, 6].forEach((n) => {
    const d = addMonths(t.slice(0, 8) + '01', n - 3).slice(0, 8) + '12';
    put('finance', `demo_lav_${n}`, { type: 'out', category: 'Manutenção', description: `Cadeira de lavatório (${n}/6)`, supplier: 'Móveis Salão', amount: 315, date: d, method: 'credito', status: d < t ? 'pago' : 'pendente', part: n, parts: 6, group: 'demo_lav', createdAt: Date.now(), ...(d < t ? { paidAt: Date.now() } : {}) });
  });
  // vendas de produto no balcão (últimos 30 dias)
  const SALE_P = [['pr5', 'Óleo reparador 60 ml', 89, 38], ['pr8', 'Leave-in termoprotetor', 79, 42]];
  const SELLERS = [['p_bia', 'Bia Lima'], ['p_ana', 'Ana Souza'], [null, '']];
  for (let k = 0; k < 12; k++) {
    const [pid, name, price, cost] = SALE_P[k % 2]; const qty = k % 5 === 0 ? 2 : 1; const date = addDays(t, -((k * 7) % 29) - 1);
    const [sid, sname] = SELLERS[k % 3]; const total = price * qty; const method = ['pix', 'credito', 'dinheiro', 'debito'][k % 4];
    const fee = round2(total * ({ pix: 0, credito: 3.19, dinheiro: 0, debito: 1.39 })[method] / 100);
    const cl = clients[(k * 5) % clients.length];
    put('sales', `vd${k}`, { date, clientId: cl.id, clientName: cl.name, sellerId: sid, sellerName: sname, lines: [{ productId: pid, name, price, cost, qty }], discount: 0, total, cost: cost * qty, payments: [{ method, amount: total, installments: 1, fee }], fee, stock: { [pid]: qty }, createdAt: Date.now() - k * 86400000, by: 'u_july' });
    put('finance', `vd_vd${k}`, { type: 'in', category: 'Venda de produto', description: `${name} ×${qty} — ${cl.name}`, amount: total, date, method, status: 'pago', saleId: `vd${k}`, clientId: cl.id, clientName: cl.name, professionalId: sid, createdAt: Date.now(), by: 'u_july' });
    if (fee) put('finance', `vd_vd${k}_taxa`, { type: 'out', category: 'Taxas de cartão', description: 'Taxa da maquininha — venda de produto', amount: fee, date, method: 'outro', status: 'pago', saleId: `vd${k}`, createdAt: Date.now(), by: 'u_july' });
  }
  finance.forEach((f, i) => put('finance', 'f' + (i + 1), f));

  put('packages', 'pk1', { clientId: 'c2', clientName: 'Fernanda Costa', clientPhone: clients[1].phone, serviceId: 's5', serviceName: 'Hidratação profunda', sessions: 4, price: 380, paidStatus: 'pago', validUntil: addDays(t, 90), createdAt: Date.now() - 10 * 86400000, notes: '' });

  put('messages', 'm1', { to: clients[0].phone, name: clients[0].name, text: 'Olá, Mariana! 💕 Seu horário no July Zanin está agendado...', kind: 'confirm', status: 'enviado', createdAt: Date.now() - 3600000, sentAt: Date.now() - 3590000 });
  put('messages', 'm2', { to: clients[4].phone, name: clients[4].name, text: 'Oi, Patrícia! Passando para lembrar do seu horário amanhã...', kind: 'reminder24', status: 'enviado', createdAt: Date.now() - 7200000, sentAt: Date.now() - 7190000 });

  db.store.apply(ops);
  auth._seed(DEMO_ACCOUNTS);
}
function nowMinSafe() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
export { dow };
