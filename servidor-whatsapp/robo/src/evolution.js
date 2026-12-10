// Cliente mínimo da Evolution API (v2) com tolerância a variações entre versões
export class Evolution {
  constructor({ url, apiKey, instance, log = console }) {
    this.url = url.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.instance = instance;
    this.log = log;
  }

  async req(method, path, body) {
    const res = await fetch(this.url + path, {
      method,
      headers: { apikey: this.apiKey, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    let json; try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
    if (!res.ok) {
      const msg = json?.response?.message || json?.error?.message || json?.message || text || res.statusText;
      const e = new Error(`Evolution ${method} ${path} → ${res.status}: ${Array.isArray(msg) ? msg.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ') : typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
      e.status = res.status; e.body = json;
      throw e;
    }
    return json;
  }

  async fetchInstance() {
    const list = await this.req('GET', `/instance/fetchInstances?instanceName=${encodeURIComponent(this.instance)}`).catch((e) => { if (e.status === 404) return []; throw e; });
    const arr = Array.isArray(list) ? list : [list];
    return arr.map((x) => x.instance || x).find((x) => (x.name || x.instanceName) === this.instance) || null;
  }

  async createInstance(webhookUrl, events) {
    const webhook = { url: webhookUrl, byEvents: false, base64: true, events, enabled: true };
    try {
      return await this.req('POST', '/instance/create', { instanceName: this.instance, integration: 'WHATSAPP-BAILEYS', qrcode: true, webhook });
    } catch (e) {
      if (e.status !== 400) throw e;
      // formato antigo (v1)
      return this.req('POST', '/instance/create', { instanceName: this.instance, qrcode: true, webhook: webhookUrl, webhook_by_events: false, events });
    }
  }

  async setWebhook(webhookUrl, events) {
    const w = { enabled: true, url: webhookUrl, byEvents: false, base64: true, events };
    try { return await this.req('POST', `/webhook/set/${this.instance}`, { webhook: w }); }
    catch (e) {
      if (e.status !== 400) throw e;
      return this.req('POST', `/webhook/set/${this.instance}`, { enabled: true, url: webhookUrl, webhook_by_events: false, webhookByEvents: false, webhook_base64: true, events });
    }
  }

  async setSettings() {
    // não rejeitar ligações automaticamente; não marcar como lido; ignorar grupos
    try { await this.req('POST', `/settings/set/${this.instance}`, { rejectCall: false, groupsIgnore: true, alwaysOnline: false, readMessages: false, readStatus: false, syncFullHistory: false }); }
    catch (e) { this.log.warn('settings/set ignorado:', e.message); }
  }

  connect() { return this.req('GET', `/instance/connect/${this.instance}`); }
  async state() {
    const r = await this.req('GET', `/instance/connectionState/${this.instance}`);
    return r?.instance?.state || r?.state || 'close';
  }
  logout() { return this.req('DELETE', `/instance/logout/${this.instance}`); }
  restart() { return this.req('POST', `/instance/restart/${this.instance}`).catch(() => this.req('PUT', `/instance/restart/${this.instance}`)); }

  // baixa a mídia de uma mensagem recebida (quando o webhook não trouxe o base64)
  async mediaBase64(m) {
    const r = await this.req('POST', `/chat/getBase64FromMediaMessage/${this.instance}`, { message: { key: m.key, message: m.message }, convertToMp4: false });
    return r?.base64 || r?.data?.base64 || null;
  }

  async sendText(number, text) {
    try {
      return await this.req('POST', `/message/sendText/${this.instance}`, { number, text, delay: 1200, linkPreview: false });
    } catch (e) {
      if (e.status !== 400 || /exists|não existe|not exist/i.test(e.message)) throw e;
      // formato antigo (v1)
      return this.req('POST', `/message/sendText/${this.instance}`, { number, options: { delay: 1200 }, textMessage: { text } });
    }
  }
}
