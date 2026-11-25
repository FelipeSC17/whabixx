# Whabixx — Roteiro de construção

Sistema próprio de multiatendimento (SaaS, multiempresas), escrito do zero.
Mesmas **funções** que o sistema anterior oferecia; código, textos e visual próprios.

## Decisões técnicas

| Parte | Escolha | Por quê |
|---|---|---|
| Backend | Node.js 24 + TypeScript + Fastify | Rápido, tipado, fácil de manter |
| Banco | PostgreSQL + Prisma | Migrações versionadas, tipos gerados |
| Filas / cache | Redis + BullMQ | Envio de mensagens, campanhas, agendamentos |
| Tempo real | Socket.IO | Caixa de atendimento ao vivo |
| Frontend | Vue 3 + Quasar (Vite) | Muitos componentes prontos para 126 telas |
| WhatsApp | Camada `providers/` com **WuzAPI** e **Evolution API** | Cada conexão escolhe o motor |
| Execução | Docker Compose (local e no servidor ARM64) | Mesmo ambiente nos dois lugares |

Regra do servidor: nada do GhostTV é tocado; o Whabixx sobe em projeto Docker próprio.

## Etapas

Cada etapa termina **funcionando e testada** antes da próxima.

### Etapa 1 — Base (login, empresas, usuários, painel)
- Login, renovação de sessão, perfis (super admin, admin, supervisor, atendente)
- Multiempresas (tenant) e planos básicos
- Telas: `/login`, `/signup`, `/home` (esqueleto), `/usuarios`, `/empresas`, `/configuracoes` (esqueleto), layout com menu

### Etapa 2 — Conexões WhatsApp (WuzAPI + Evolution)
- Interface única de provedor: conectar (QR / código), status, enviar, receber (webhook), desconectar
- Telas: `/sessoes`, `/sessoes/api`, `/sessoes/api/testar`, `/conectarwaba` (preparo), `/templates/:whatsappId`

### Etapa 3 — Atendimento
- Contatos, tickets, mensagens (texto, mídia, áudio), tempo real, transferência, notas, encerramento
- Telas: `/atendimento`, `/atendimento/chats`, `/atendimento/:ticketId`, `/atendimento/contatos`, `/contatos`, `/filas`, `/etiquetas`, `/mensagens-rapidas`, `/motivoencerramento`, `/despedida`, `/protocolos`, `/painel-atendimentos`, `/chat-interno`, `/equipes`, `/arquivos`, `/anotacoes`, `/avaliacoes`

### Etapa 4 — Chatbot e automações
- Construtor de fluxos (visual), automação de entrada, regras, ausências, horário de atendimento, distribuição automática
- Telas: `/chatbot`, `/chatbot/automacao-entrada`, `/chat-flow` + builder, `/automacao-regras`, `/automacao-ausencias`, `/automacao-historico`, `/horario-atendimento`, `/horario-atendimento/feriados`, `/distribuicao-automatica`, `/filas/integracoes`, `/webhooks-integracoes`, `/baseconhecimento`, `/configuracoes/*` (atendimento, mensagens automáticas, encerramento por palavra-chave, bloqueio de áudio, avaliação, SLA, tarefas, kanban, copilot, serviços de IA, classificação automática, transcrição)

### Etapa 5 — Campanhas, agendamentos e follow-up
- Telas: `/campanhas`, `/campanhas/:id`, `/campanhas-disparo` (+ andamento, contatos), `/campanhas-oficial`, `/campanhas-email` (+ nova, editar, contatos, dashboard), `/campanhas-email-templates` (+ novo, editar), `/campanhas-sms` (+ contatos), `/agendamentos`, `/agendamento-status`, `/agendamento-instagram`, `/followup`, `/relatoriofollowup`, `/palavras-monitoradas`

### Etapa 6 — CRM, Kanban, tarefas e agenda
- Telas: `/kanban`, `/kanbanpro`, `/tarefas`, `/agenda`, `/agenda/links`, `/agenda/recepcao`, `/agenda/relatorio-dia`, `/agendar/:slug` (público)

### Etapa 7 — Relatórios e dashboard
- Telas: `/home` (completo), `/relatorios` e os ~35 relatórios (estatísticas por fila/usuário/contato, contatos por estado/etiqueta/carteira/CRM, tickets, SLA, agenda, kanban, custos WhatsApp, Meta Ads, tracking, webchat), `/relatorio-chamadas`, `/relatorio-distribuicao-automatica`, `/logdelecao`, `/logupdate`

### Etapa 8 — SaaS: planos, cobrança e marca
- Painel SaaS (empresas, planos, financeiro, comunicados, ajuda, marca própria), cobrança (Pix, Asaas/Stripe/Mercado Pago), afiliados
- Telas: `/empresas`, `/financeiro`, `/pixkey`, `/afiliado`, `/indicacao/:id`, `/ajuda`, `/link*` (links personalizados), `/sms/creditos`, `/sms/historico`

### Etapa 9 — Outros canais e rastreamento
- Telegram, Instagram, Facebook, e-mail (IMAP/SMTP), WebChat, SMS, ligações (SIP)
- Telas: `/ligacoes`, `/ligacoessip`, `/configuracoes/wacalls`, `/configuracoes/chamadas`, `/configuracoes/instagram-auto-comment`, `/configuracoes/tiktok-auto-comment`, `/rastreamento` (+ dashboard, visitante), `/tracking-links` (+ estatísticas, formulários, leads), `/f/:slug` (público), `/atendimento-externo/:codigo`, `/chamada/:codigo`

### Etapa 10 — Publicação no servidor
- Imagens ARM64, migração de dados, troca do domínio para o Whabixx, backup e monitoramento
