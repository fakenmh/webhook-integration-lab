import test from 'node:test';
import assert from 'node:assert/strict';
import { MockTicketAPI, createIntegration } from '../src/integration.js';

const event = () => ({
  eventId: 'evt-test-001', type: 'support.requested',
  data: { subject: 'Chamado fictício', priority: 'normal' }
});

test('mesmo evento repetido cria apenas um chamado', async () => {
  const api = new MockTicketAPI();
  const { handle } = createIntegration(api);
  const first = await handle(event());
  const second = await handle(event());
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(first.body.ticketId, second.body.ticketId);
  assert.equal(second.body.replayed, true);
  assert.equal(api.createCalls, 1);
});

test('payload inválido é rejeitado sem consultar ou criar', async () => {
  const api = new MockTicketAPI();
  const { handle } = createIntegration(api);
  assert.equal((await handle({ ...event(), data: { subject: '', priority: 'invalid' } })).status, 400);
  assert.equal(api.createCalls, 0);
});

test('reutilizar ID com conteúdo diferente retorna conflito', async () => {
  const api = new MockTicketAPI();
  const { handle } = createIntegration(api);
  await handle(event());
  const result = await handle({ ...event(), data: { subject: 'Outro assunto', priority: 'high' } });
  assert.equal(result.status, 409);
  assert.equal(api.createCalls, 1);
});

test('falha antes da gravação permite tentativa após consulta', async () => {
  const api = new MockTicketAPI();
  api.nextFailure = 'before';
  const { handle } = createIntegration(api);
  assert.equal((await handle(event())).status, 503);
  assert.equal(api.records.size, 0);
  assert.equal((await handle(event())).status, 201);
  assert.equal(api.records.size, 1);
});

test('resposta perdida após gravar é reconciliada sem duplicar', async () => {
  const api = new MockTicketAPI();
  api.nextFailure = 'after';
  const { handle } = createIntegration(api);
  const first = await handle(event());
  assert.equal(first.status, 503);
  assert.equal(first.body.state, 'unknown');
  const next = await handle(event());
  assert.equal(next.status, 200);
  assert.equal(next.body.reconciled, true);
  assert.equal(api.createCalls, 1);
});

test('consulta indisponível conserva estado desconhecido sem reenviar', async () => {
  const api = new MockTicketAPI();
  api.nextFailure = 'after';
  const { handle } = createIntegration(api);
  await handle(event());
  api.nextFailure = 'lookup';
  const result = await handle(event());
  assert.equal(result.status, 503);
  assert.equal(result.body.state, 'unknown');
  assert.equal(api.createCalls, 1);
  assert.equal((await handle(event())).body.reconciled, true);
});

test('reentregas concorrentes não repetem a ação', async () => {
  const api = new MockTicketAPI();
  const { handle } = createIntegration(api);
  const results = await Promise.all([handle(event()), handle(event()), handle(event())]);
  assert.deepEqual(results.map(r => r.status), [201, 200, 200]);
  assert.equal(api.createCalls, 1);
});

test('retorno sem ID válido jamais confirma ação', async () => {
  const api = new MockTicketAPI();
  api.create = async () => ({ id: '' });
  const { handle } = createIntegration(api);
  const result = await handle(event());
  assert.equal(result.status, 503);
  assert.equal(result.body.state, 'unknown');
  assert.equal(result.body.ticketId, undefined);
});

test('reconciliação sem ID válido não confirma nem reenvia', async () => {
  const api = new MockTicketAPI();
  api.nextFailure = 'after';
  const { handle } = createIntegration(api);
  await handle(event());
  api.find = async () => ({ id: '' });
  const result = await handle(event());
  assert.equal(result.status, 503);
  assert.equal(result.body.state, 'unknown');
  assert.equal(api.createCalls, 1);
});
