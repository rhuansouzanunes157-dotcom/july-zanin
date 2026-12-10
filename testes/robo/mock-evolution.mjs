// Evolution API falsa para testes
import http from 'node:http';
const sent = []; let state = 'close'; let created = false; let hook = null;
const robo = process.env.ROBO || 'http://127.0.0.1:3311';
const json = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
http.createServer((req, res) => {
  let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
    const body = raw ? JSON.parse(raw) : {};
    if (req.headers.apikey !== 'k') return json(res, 401, { message: 'unauthorized' });
    const u = req.url;
    if (u.startsWith('/instance/fetchInstances')) return json(res, 200, created ? [{ name: 'teste', connectionStatus: state, ownerJid: '5511987654321@s.whatsapp.net', profileName: 'Salão Teste' }] : []);
    if (u === '/instance/create') { created = true; hook = body.webhook?.url; return json(res, 201, { instance: { instanceName: 'teste' } }); }
    if (u.startsWith('/webhook/set/')) { hook = body.webhook?.url || body.url; return json(res, 200, { ok: true }); }
    if (u.startsWith('/settings/set/')) return json(res, 200, {});
    if (u.startsWith('/instance/connectionState/')) return json(res, 200, { instance: { instanceName: 'teste', state } });
    if (u.startsWith('/instance/connect/')) {
      state = 'connecting';
      setTimeout(async () => { state = 'open'; await fetch(hook, { method: 'POST', body: JSON.stringify({ event: 'connection.update', data: { state: 'open' } }) }); }, 2500);
      return json(res, 200, { base64: 'data:image/png;base64,QRFAKE', code: '2@x', pairingCode: 'ABCD1234', count: 1 });
    }
    if (u.startsWith('/instance/logout/')) { state = 'close'; return json(res, 200, {}); }
    if (u.startsWith('/message/sendText/')) {
      if (!body.text) return json(res, 400, { response: { message: ['text is required'] } });
      if (body.number === '5511000000000') return json(res, 400, { response: { message: [{ exists: false, number: body.number }] } });
      sent.push(body); return json(res, 201, { key: { id: 'x' }, status: 'PENDING' });
    }
    if (u === '/_sent') return json(res, 200, sent);
    if (u === '/_hook') return json(res, 200, { hook });
    json(res, 404, { message: 'not found ' + u });
  });
}).listen(8090, () => console.log('mock evolution on 8090'));
