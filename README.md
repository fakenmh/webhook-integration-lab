# Webhook Integration Lab

**Node.js · REST APIs · Webhooks · Idempotência · Testes automatizados**

Laboratório de integração entre uma plataforma de atendimento e uma API fictícia de chamados. O objetivo é demonstrar como receber eventos JSON, validar os dados, criar um registro no sistema de destino e evitar duplicidade mesmo quando a resposta da API é perdida.

Código demonstrativo independente para estudo e portfólio. Todos os eventos e sistemas são fictícios; nenhuma API externa é acessada.

## Fluxo de integração

```mermaid
flowchart LR
    A[Evento de suporte] --> B[Webhook HTTP]
    B --> C{Payload válido?}
    C -- Não --> D[400]
    C -- Sim --> E{Estado do evento}
    E -- Completo --> F[200: resultado anterior]
    E -- Novo --> G[API simulada]
    E -- Desconhecido --> H[Consultar chave de idempotência]
    H -- Encontrado --> F
    H -- Ausência confirmada --> G
    H -- Falha na consulta --> I[503: estado desconhecido]
    G -- Sucesso com ID --> J[201 e registro completo]
    G -- Falha ou resposta inválida --> I
```

- **Validação:** evento, tipo, assunto e prioridade são conferidos antes de qualquer ação.
- **Idempotência:** o mesmo ID com o mesmo conteúdo recupera o resultado; ID reutilizado com conteúdo diferente gera conflito.
- **Concorrência:** reentregas simultâneas do mesmo evento aguardam a execução em andamento.
- **Reconciliação:** se a gravação pode ter ocorrido sem resposta, uma nova entrega consulta o registro no destino antes de reenviar a criação.
- **Segurança básica:** erros retornam mensagens genéricas; o servidor escuta somente em loopback e limita os bytes de corpo armazenados para análise.

## Como executar

Requisito: Node.js 22 ou superior. Não é preciso instalar dependências.

```bash
npm test
npm start
```

Em outro terminal, envie o evento fictício duas vezes:

```bash
curl -i -X POST http://127.0.0.1:3000/webhooks/support \
  -H 'Content-Type: application/json' \
  --data-binary @examples/event.json
```

Na primeira entrega, a resposta esperada é HTTP 201:

```json
{"state":"complete","ticketId":"sim-evt-demo-001"}
```

Na segunda, HTTP 200 com o mesmo chamado:

```json
{"state":"complete","ticketId":"sim-evt-demo-001","replayed":true}
```

O conteúdo de `examples/event.json`:

```json
{
  "eventId": "evt-demo-001",
  "type": "support.requested",
  "data": {
    "subject": "Pedido fictício de suporte",
    "priority": "normal"
  }
}
```

| HTTP | Significado |
| --- | --- |
| 201 | Registro criado com ID válido |
| 200 | Evento já processado ou reconciliado |
| 400 | JSON malformado ou dados inválidos |
| 409 | Mesmo ID com conteúdo diferente |
| 413 | Corpo maior que o limite |
| 415 | Tipo de conteúdo diferente de JSON |
| 503 | Resultado incerto; tentar novamente com o mesmo evento |

## Testes e estrutura

```text
src/integration.js       # validação, estado e API simulada
src/server.js            # entrada HTTP
test/integration.test.js # regras de integração e falhas simuladas
test/server.test.js      # testes HTTP em loopback
examples/event.json      # evento fictício
.github/workflows/test.yml # integração contínua proposta
```

Os testes incluem reentrega, payload inválido, conflito de ID, falha antes da gravação, resposta perdida depois da gravação, consulta de reconciliação indisponível, concorrência, ausência de ID válido na criação/reconciliação e chamadas HTTP reais em loopback.

**Resultado local:** 10 de 10 testes aprovados no Node.js 24.24.0. Execute `npm test` para reproduzir. A primeira execução do [GitHub Actions](https://github.com/fakenmh/webhook-integration-lab/actions/runs/51464279774) foi concluída com sucesso.

## O que faltaria para produção

O exemplo guarda registros e bloqueios em memória: reiniciar o processo perde o histórico e o controle não se estende a outras instâncias. Em produção, seriam necessários armazenamento persistente, chave única de idempotência e controle de concorrência transacional, autenticação/assinatura de webhook, limites de tráfego e tempo, políticas de retry com backoff, observabilidade sem informações sensíveis e critérios para revisão humana.

A API simulada possui consulta consistente por chave e aceita a mesma chave de idempotência em gravações. Uma API real pode ter consistência eventual ou não suportar essa chave. Nessa situação, não basta assumir que uma resposta vazia significa ausência: a recuperação deve respeitar a garantia do provedor e encaminhar resultados inconclusivos para reconciliação. Este laboratório não oferece garantia de execução exatamente uma vez em sistemas distribuídos.

## English summary

A small, dependency-free Node.js integration lab. A local HTTP webhook receives synthetic support events and calls a mock ticket API. It demonstrates validation, duplicate handling, concurrent deliveries, uncertain outcomes, and reconciliation. Run `npm test` to reproduce the test suite. This is an educational example, not a production integration.
