import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from '../src/server.js';
import { MockTicketAPI } from '../src/integration.js';

test('HTTP real em loopback: sucesso, replay e erros de entrada', async t => {
  const api = new MockTicketAPI();
  const server = createServer(api).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (body, contentType = 'application/json') =>
    fetch(base + '/webhooks/support', { method: 'POST', headers: { 'Content-Type': contentType }, body });
  const event = JSON.stringify({ eventId: 'http-demo', type: 'support.requested',
    data: { subject: 'Chamado HTTP fictício', priority: 'low' } });

  assert.equal((await fetch(base + '/health')).status, 200);
  assert.equal((await post(event)).status, 201);
  assert.equal((await post(event)).status, 200);
  assert.equal((await post('{')).status, 400);
  assert.equal((await post('{}')).status, 400);
  assert.equal((await post('{}', 'text/plain')).status, 415);
  assert.equal((await post('x'.repeat(16_385))).status, 413);
  assert.equal((await fetch(base + '/unavailable')).status, 404);
  assert.equal(api.createCalls, 1);
});
