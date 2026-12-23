import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createIntegration, MockTicketAPI } from './integration.js';

const MAX_BODY = 16_384;
export function createServer(api = new MockTicketAPI()) {
  const integration = createIntegration(api);
  return http.createServer(async (req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && req.url === '/health') return json(200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/webhooks/support') return json(404, { error: 'not_found' });
    if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      req.resume();
      return json(415, { error: 'unsupported_content_type' });
    }

    let bytes = 0;
    const chunks = [];
    try {
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes <= MAX_BODY) chunks.push(chunk);
      }
      if (bytes > MAX_BODY) return json(413, { error: 'payload_too_large' });

      let payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch { return json(400, { error: 'invalid_json' }); }

      const result = await integration.handle(payload);
      return json(result.status, result.body);
    } catch {
      return json(500, { error: 'internal_error' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, '127.0.0.1', () => console.log('Lab local: http://127.0.0.1:' + port));
}
