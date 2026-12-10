// Mercado Pago — Pix com confirmação automática (API v1/payments)
// O robô só faz chamadas de saída: não precisa abrir porta nem webhook.
const BASE = 'https://api.mercadopago.com';

function isoWithOffset(ms) {
  const d = new Date(ms);
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = (n, l = 2) => String(Math.abs(n)).padStart(l, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}${sign}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

export class MercadoPago {
  constructor({ token, payerEmail, log, base = BASE }) { this.token = token; this.payerEmail = payerEmail; this.log = log; this.base = base; }
  get enabled() { return !!this.token; }
  async req(method, path, body, headers = {}) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(this.base + path, {
        method, signal: ctl.signal,
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
      if (!r.ok) throw new Error(`Mercado Pago ${r.status}: ${j?.message || j?.error || txt.slice(0, 200)}`);
      return j;
    } finally { clearTimeout(t); }
  }
  // Cria a cobrança Pix. A chave de idempotência evita cobrança dupla se o robô reiniciar no meio.
  async createPix({ apptId, amount, description, expiresAt, payerName }) {
    if (!this.payerEmail) throw new Error('Configure MP_PAYER_EMAIL no .env do servidor');
    const [first, ...rest] = String(payerName || 'Cliente').trim().split(/\s+/);
    const exp = Math.max(expiresAt, Date.now() + 31 * 60000); // o Mercado Pago exige no mínimo 30 minutos
    const p = await this.req('POST', '/v1/payments', {
      transaction_amount: Math.round(Number(amount) * 100) / 100,
      description: String(description || 'Sinal de agendamento').slice(0, 120),
      payment_method_id: 'pix',
      external_reference: apptId,
      date_of_expiration: isoWithOffset(exp),
      payer: { email: this.payerEmail, first_name: first, last_name: rest.join(' ') || undefined },
    }, { 'X-Idempotency-Key': `sinal-${apptId}` });
    const td = p?.point_of_interaction?.transaction_data || {};
    return { id: String(p.id), status: p.status, qr: td.qr_code || null, qrBase64: td.qr_code_base64 || null, ticketUrl: td.ticket_url || null };
  }
  async get(id) { const p = await this.req('GET', `/v1/payments/${encodeURIComponent(id)}`); return { id: String(p.id), status: p.status, amount: p.transaction_amount, approvedAt: p.date_approved }; }
  async cancel(id) { return this.req('PUT', `/v1/payments/${encodeURIComponent(id)}`, { status: 'cancelled' }).catch((e) => this.log?.warn('mp cancel', e.message)); }
}
export { isoWithOffset };
