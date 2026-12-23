<h1 align="center">Whabixx</h1>
<p align="center">Plataforma SaaS multiempresa de atendimento omnichannel — WhatsApp, Instagram, Messenger, Telegram, e-mail, SMS e chat do site num só painel.</p>

<p align="center">
  <a href="https://github.com/FelipeSC17/whabixx/actions/workflows/ci.yml"><img src="https://github.com/FelipeSC17/whabixx/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white">
  <img src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img src="https://img.shields.io/badge/Fastify-5-000?logo=fastify">
  <img src="https://img.shields.io/badge/Vue-3-4FC08D?logo=vue.js&logoColor=white">
  <img src="https://img.shields.io/badge/Quasar-2-1976D2?logo=quasar">
  <img src="https://img.shields.io/badge/PostgreSQL-Prisma-4169E1?logo=postgresql&logoColor=white">
  <img src="https://img.shields.io/badge/Socket.IO-tempo%20real-010101?logo=socket.io">
  <img src="https://img.shields.io/badge/testes-145-brightgreen">
</p>

<p align="center">
  <img src="docs/telas/atendimento.webp" alt="Tela de atendimento com a lista de conversas e o chat com o cliente" width="100%">
</p>

<table>
<tr>
<td width="50%"><img src="docs/telas/painel.webp" alt="Dashboard com os indicadores do atendimento"><br><sub>Dashboard com indicadores por canal e fila</sub></td>
<td width="50%"><img src="docs/telas/chatbot.webp" alt="Editor visual de chatbot com caixas ligadas por setas"><br><sub>Editor visual de chatbot</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/telas/kanban.webp" alt="Quadro Kanban com oportunidades de venda por etapa"><br><sub>Kanban de vendas. Todas as telas usam dados de exemplo.</sub></td>
</tr>
</table>

---

## Em números

| | |
|---|---|
| Telas no front-end | **75** |
| Módulos de API | **24** |
| Testes automatizados (Vitest) | **145** |
| Etapas do roteiro concluídas | **9 de 10** (falta só a publicação) |

## O que já funciona

- **Multiempresas (tenant)** com planos, perfis (super admin, admin, supervisor, atendente) e sessão com refresh token.
- **Conexões de WhatsApp com dois motores** (WuzAPI e Evolution API) atrás de uma interface única de provedor — cada conexão escolhe o seu. Credenciais criptografadas com AES-GCM.
- **Atendimento em tempo real** (Socket.IO): tickets, filas, transferência, notas, etiquetas, respostas rápidas, motivos de encerramento, avaliação pós-atendimento, chat interno.
- **Chatbot e automações**: construtor de fluxos, regras, ausências, horário de atendimento, distribuição automática, base de conhecimento.
- **Campanhas, agendamentos e follow-up** enviados por um agendador próprio, com a fila guardada no PostgreSQL.
- **CRM**: Kanban, tarefas, agenda.
- **Relatórios e dashboard**.
- **SaaS completo**: planos, cobrança (Pix e Asaas), financeiro, marca própria (white-label), comunicados, afiliados.
- **Outros canais**: WhatsApp Oficial (Meta), Instagram, Messenger, Telegram, chat do site, e-mail e SMS, API de mensagens, links rastreáveis, formulários e captação de leads.

## Destaques técnicos

- **Canais plugáveis** — todo canal implementa a mesma interface (`connect`, `status`, `sendText`, `parseWebhook`…) em [`providers/types.ts`](backend/src/providers/types.ts). WuzAPI, Evolution, Meta, Telegram, e-mail e chat do site ficam em [`providers/`](backend/src/providers) e são escolhidos por conexão em [`registry.ts`](backend/src/providers/registry.ts).
- **Webhooks normalizados** — cada provedor converte o seu formato em eventos internos únicos, então o atendimento não sabe (nem precisa saber) de onde a mensagem veio.
- **Credenciais criptografadas** com AES-GCM antes de ir para o banco ([`crypto.ts`](backend/src/crypto.ts)).
- **Testes isolados** — cada teste trunca o banco de teste e roda contra PostgreSQL real; 145 casos cobrindo auth, multiempresa, tickets, campanhas e cobrança.

## Arquitetura

```
frontend/   Vue 3 + Quasar (Vite)                → painel com 75 telas
backend/    Fastify 5 + TypeScript + Prisma       → API REST + webhooks + Socket.IO
            providers/  WuzAPI | Evolution | Meta → camada de canais plugável
            services/scheduler.ts                 → envios, campanhas, agendamentos
docker-compose.dev.yml  Postgres, WuzAPI, Evolution (com Redis) para desenvolvimento
```

Roteiro completo, com decisões técnicas e telas de cada etapa: [`docs/ROADMAP.md`](docs/ROADMAP.md).

## Rodar localmente

```bash
docker compose -f docker-compose.dev.yml up -d   # Postgres e motores de WhatsApp

# Terminal 1: API
cd backend
cp .env.example .env
# No .env, preencha JWT_SECRET, APP_ENCRYPTION_KEY e SEED_SUPER_PASSWORD.
# Para gerar uma chave: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
npm install && npx prisma migrate dev && npm run db:seed && npm run dev

# Terminal 2, na raiz do projeto: painel em http://localhost:5173
cd frontend
npm install && npm run dev
```

Testes: `cd backend && npm test`

---

Desenvolvido por [Felipe Soares Cavalcante](https://github.com/FelipeSC17), em etapas testadas uma a uma.
