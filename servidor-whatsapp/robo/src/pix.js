// Pix "copia e cola" (BR Code estático, padrão EMV do Banco Central) — sem dependências.
// Mesmo arquivo é usado pelo robô (servidor-whatsapp/robo/src/pix.js).

const strip = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .,\-@/+*:]/g, '').trim();
const field = (id, v) => { const s = String(v); return id + String(s.length).padStart(2, '0') + s; };

export function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// Normaliza a chave: telefone vira +55DDDNUMERO, CPF/CNPJ só dígitos, e-mail/aleatória como está.
export function normalizePixKey(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  if (k.includes('@')) return k.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(k)) return k.toLowerCase();
  const d = k.replace(/\D/g, '');
  if (k.startsWith('+')) return '+' + d;
  if (d.length === 11 && /^\d{2}9/.test(d) && !validCpf(d)) return '+55' + d; // celular com DDD
  if (d.length === 13 && d.startsWith('55')) return '+' + d;
  return d; // CPF (11) ou CNPJ (14)
}
function validCpf(c) {
  if (!/^\d{11}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(c[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(c[9]) && dv(10) === Number(c[10]);
}

/**
 * Monta o código Pix copia e cola.
 * @param {{key:string,name:string,city:string,amount?:number,txid?:string,description?:string}} o
 */
export function pixPayload({ key, name, city, amount, txid, description }) {
  const k = normalizePixKey(key);
  if (!k) throw new Error('Chave Pix não configurada');
  const desc = strip(description).slice(0, 40);
  const mai = field('00', 'br.gov.bcb.pix') + field('01', k) + (desc && k.length + desc.length < 70 ? field('02', desc) : '');
  const tx = (String(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25)) || '***';
  let p = field('00', '01') + field('26', mai) + field('52', '0000') + field('53', '986');
  if (amount && Number(amount) > 0) p += field('54', Number(amount).toFixed(2));
  p += field('58', 'BR') + field('59', (strip(name) || 'Recebedor').slice(0, 25).trim()) + field('60', (strip(city) || 'Brasil').slice(0, 15).trim());
  p += field('62', field('05', tx));
  p += '6304';
  return p + crc16(p);
}

// Valor do sinal para um serviço, conforme a configuração do salão (null = não cobra)
export function depositFor(salon, service) {
  const d = salon?.deposit || {};
  if (!d.mode || d.mode === 'off' || !service) return null;
  if (service.depositExempt) return null;
  const price = Number(service.price) || 0;
  if (price <= 0 || price < (Number(d.minPrice) || 0)) return null;
  const v = Number(d.value) || 0;
  const amount = d.type === 'fixed' ? Math.min(v, price) : Math.round(price * v) / 100;
  return amount > 0 ? Math.round(amount * 100) / 100 : null;
}
