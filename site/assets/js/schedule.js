// Regras de horário, disponibilidade e "travas" anti-duplicidade (publicSlots)
import { toMin, toHHMM, dow, today } from './util.js';

export const UNIT = 15; // granularidade das travas em minutos

export function roundDuration(d) { return Math.max(UNIT, Math.ceil((Number(d) || UNIT) / UNIT) * UNIT); }

// Expediente da profissional num dia (considera exceções por data e dias fechados do salão)
export function hoursFor(pro, date, salon = {}) {
  if (!pro || pro.active === false) return { on: false };
  if ((salon.closedDates || []).includes(date)) return { on: false, reason: 'Salão fechado' };
  const ex = pro.dateHours?.[date];
  if (ex) {
    if (!ex.on) return { on: false, reason: ex.reason || 'Folga' };
    return { on: true, start: ex.start, end: ex.end, breaks: ex.breakStart && ex.breakEnd ? [[ex.breakStart, ex.breakEnd]] : [], custom: true };
  }
  const h = pro.hours?.[String(dow(date))];
  if (!h || !h.on) return { on: false, reason: 'Não trabalha' };
  return { on: true, start: h.start, end: h.end, breaks: h.breakStart && h.breakEnd ? [[h.breakStart, h.breakEnd]] : [] };
}

export function lockId(proId, date, hhmm) { return `${proId}_${date}_${hhmm.replace(':', '')}`; }
export function lockTimes(start, duration) {
  const s = toMin(start); const n = roundDuration(duration) / UNIT;
  const out = [];
  for (let i = 0; i < n; i++) out.push(toHHMM(s + i * UNIT));
  return out;
}
export function lockIdsFor(proId, date, start, duration) { return lockTimes(start, duration).map((t) => lockId(proId, date, t)); }

// Operações de lote para criar travas de um agendamento ou bloqueio
export function lockCreateOps(appt, { overwrite = false, kind = 'appt' } = {}) {
  return lockTimes(appt.start, appt.duration).map((t) => ({
    op: overwrite ? 'set' : 'create',
    path: 'publicSlots',
    id: lockId(appt.professionalId, appt.date, t),
    data: { professionalId: appt.professionalId, date: appt.date, time: t, apptId: appt.id, kind },
  }));
}
// Operações para remover as travas (só as que pertencem a este agendamento)
export function lockDeleteOps(appt, existingLocks) {
  const ids = new Set(lockIdsFor(appt.professionalId, appt.date, appt.start, appt.duration));
  return existingLocks.filter((l) => ids.has(l.id) && (!l.apptId || l.apptId === appt.id)).map((l) => ({ op: 'delete', path: 'publicSlots', id: l.id }));
}

// Calcula horários livres para começar um serviço
// busy: Set de 'HH:MM' travados (unidades de 15 min)
export function freeStarts({ pro, date, duration, busy, salon = {}, step = 30, minAdvanceMin = 0 }) {
  if (date < today()) return [];
  const h = hoursFor(pro, date, salon);
  if (!h.on) return [];
  const dur = roundDuration(duration);
  const start = toMin(h.start), end = toMin(h.end);
  const breaks = (h.breaks || []).map(([a, b]) => [toMin(a), toMin(b)]);
  // horário mínimo absoluto (agora + antecedência)
  const minAbs = Date.now() + (Number(minAdvanceMin) || 0) * 60000;
  const [Y, M, D] = date.split('-').map(Number);
  const dayBase = new Date(Y, M - 1, D).getTime();
  const out = [];
  for (let s = start; s + dur <= end; s += step) {
    if (dayBase + s * 60000 < minAbs) continue;
    if (breaks.some(([a, b]) => s < b && s + dur > a)) continue;
    let ok = true;
    for (let u = s; u < s + dur; u += UNIT) if (busy.has(toHHMM(u))) { ok = false; break; }
    if (ok) out.push(toHHMM(s));
  }
  return out;
}

// Conflito de agenda (painel): agendamentos que se sobrepõem
export function overlaps(appts, { professionalId, date, start, duration, ignoreId }) {
  const s = toMin(start), e = s + (Number(duration) || 0);
  return appts.filter((a) => a.id !== ignoreId && a.professionalId === professionalId && a.date === date
    && !['cancelado', 'faltou'].includes(a.status)
    && s < toMin(a.start) + (Number(a.duration) || 0) && e > toMin(a.start));
}

/** Um horário exato está livre? (expediente, intervalo, travas e antecedência) */
export function freeAt({ pro, date, start, duration, busy, salon = {}, minAdvanceMin = 0 }) {
  if (date < today()) return false;
  const h = hoursFor(pro, date, salon);
  if (!h.on) return false;
  const s = toMin(start), dur = roundDuration(duration);
  if (s < toMin(h.start) || s + dur > toMin(h.end)) return false;
  if ((h.breaks || []).some(([a, b]) => s < toMin(b) && s + dur > toMin(a))) return false;
  const [Y, M, D] = date.split('-').map(Number);
  if (new Date(Y, M - 1, D).getTime() + s * 60000 < Date.now() + (Number(minAdvanceMin) || 0) * 60000) return false;
  for (let u = s; u < s + dur; u += UNIT) if (busy.has(toHHMM(u))) return false;
  return true;
}
