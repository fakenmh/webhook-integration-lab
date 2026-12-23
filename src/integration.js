// API fictícia. Nenhuma operação externa ou financeira é realizada.
export class MockTicketAPI {
  records = new Map();
  createCalls = 0;
  nextFailure = null;

  async create(key, ticket) {
    this.createCalls++;
    const failure = this.nextFailure;
    this.nextFailure = null;
    if (failure === 'before') throw new Error('Falha antes da gravação simulada');
    // A API de destino também respeita a chave de idempotência.
    if (!this.records.has(key)) this.records.set(key, { id: 'sim-' + key, ...ticket });
    if (failure === 'after') throw new Error('Resposta perdida após gravação simulada');
    return this.records.get(key);
  }

  async find(key) {
    if (this.nextFailure === 'lookup') {
      this.nextFailure = null;
      throw new Error('Consulta simulada indisponível');
    }
    return this.records.get(key) ?? null;
  }
}

export function validate(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const { eventId, type, data } = payload;
  if (typeof eventId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(eventId)) return null;
  if (type !== 'support.requested' || !data || typeof data !== 'object') return null;
  const { subject, priority } = data;
  if (typeof subject !== 'string' || subject.trim().length < 1 || subject.length > 200) return null;
  if (!['low', 'normal', 'high'].includes(priority)) return null;
  return { eventId, type, data: { subject: subject.trim(), priority } };
}

export function createIntegration(api, store = new Map()) {
  const active = new Map();
  const reply = (status, body) => ({ status, body });

  async function process(event, fingerprint) {
    const old = store.get(event.eventId);
    if (old?.state === 'complete') {
      return reply(200, { state: 'complete', ticketId: old.ticketId, replayed: true });
    }

    // Uma falha de transporte não prova que o destino deixou de executar a ação.
    if (old?.state === 'unknown') {
      try {
        const found = await api.find(event.eventId);
        if (found) {
          if (typeof found.id !== 'string' || !found.id.trim()) {
            return reply(503, { state: 'unknown', retryable: true });
          }
          store.set(event.eventId, { state: 'complete', fingerprint, ticketId: found.id });
          return reply(200, { state: 'complete', ticketId: found.id, reconciled: true });
        }
        // Somente a consulta bem-sucedida confirmou a ausência no mock.
      } catch {
        return reply(503, { state: 'unknown', retryable: true });
      }
    }

    store.set(event.eventId, { state: 'unknown', fingerprint });
    try {
      const ticket = await api.create(event.eventId, event.data);
      if (!ticket || typeof ticket.id !== 'string' || !ticket.id.trim()) {
        return reply(503, { state: 'unknown', retryable: true });
      }
      store.set(event.eventId, { state: 'complete', fingerprint, ticketId: ticket.id });
      return reply(201, { state: 'complete', ticketId: ticket.id });
    } catch {
      // Não exponha stack, detalhes internos ou conteúdo de cliente.
      return reply(503, { state: 'unknown', retryable: true });
    }
  }

  async function handle(payload) {
    const event = validate(payload);
    if (!event) return reply(400, { error: 'invalid_payload' });
    const fingerprint = JSON.stringify(event);
    const old = store.get(event.eventId);
    const running = active.get(event.eventId);

    if ((old && old.fingerprint !== fingerprint) || (running && running.fingerprint !== fingerprint)) {
      return reply(409, { error: 'event_id_conflict' });
    }
    if (running) {
      await running.promise;
      return handle(event);
    }

    // Registra a operação em andamento antes de ceder controle assíncrono.
    const promise = process(event, fingerprint);
    active.set(event.eventId, { fingerprint, promise });
    try {
      return await promise;
    } finally {
      active.delete(event.eventId);
    }
  }
  return { handle };
}
