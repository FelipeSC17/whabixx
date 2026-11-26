// Mapa único das telas do Whabixx: menu lateral + rotas.
// `stage` = etapa do ROADMAP em que a tela fica pronta. Telas com `page` já existem.
export const menu = [
  {
    title: 'Principal',
    items: [
      { path: '/home', label: 'Painel', icon: 'dashboard', page: 'HomePage', stage: 1 },
      { path: '/atendimento', label: 'Atendimentos', icon: 'forum', page: 'TicketsPage', stage: 3 },
      { path: '/contatos', label: 'Contatos', icon: 'contacts', page: 'ContactsPage', stage: 3 },
      { path: '/painel-atendimentos', label: 'Painel de atendimentos', icon: 'view_quilt', page: 'LiveDashboardPage', stage: 3, role: 'SUPERVISOR' },
    ],
  },
  {
    title: 'CRM e agenda',
    items: [
      { path: '/kanban', label: 'Kanban', icon: 'view_kanban', page: 'KanbanPage', stage: 6 },
      { path: '/kanbanpro', label: 'Funis de vendas', icon: 'filter_alt', page: 'PipelinesPage', stage: 6 },
      { path: '/tarefas', label: 'Tarefas', icon: 'task_alt', page: 'TasksPage', stage: 6 },
      { path: '/agenda', label: 'Agenda', icon: 'event', page: 'AgendaPage', stage: 6 },
      { path: '/agenda/recepcao', label: 'Recepção', icon: 'how_to_reg', page: 'ReceptionPage', stage: 6 },
      { path: '/agenda/links', label: 'Links de agendamento', icon: 'add_link', page: 'BookingLinksPage', stage: 6, role: 'SUPERVISOR' },
      { path: '/agenda/relatorio-dia', label: 'Relatório do dia', icon: 'summarize', page: 'DayReportPage', stage: 6, role: 'SUPERVISOR' },
    ],
  },
  {
    title: 'Canais',
    items: [
      { path: '/sessoes', label: 'Conexões', icon: 'smartphone', page: 'ConnectionsPage', stage: 2, role: 'SUPERVISOR' },
      { path: '/sessoes/api', label: 'API de mensagens', icon: 'api', stage: 3, role: 'ADMIN' },
      { path: '/sms/creditos', label: 'Créditos de SMS', icon: 'sms', stage: 9, role: 'ADMIN' },
      { path: '/sms/historico', label: 'Histórico de SMS', icon: 'textsms', stage: 9, role: 'SUPERVISOR' },
    ],
  },
  {
    title: 'Automação',
    items: [
      { path: '/chatbot', label: 'Chatbots', icon: 'smart_toy', page: 'ChatbotsPage', stage: 4, role: 'ADMIN' },
      { path: '/automacao-regras', label: 'Regras de automação', icon: 'rule', page: 'AutomationRulesPage', stage: 4, role: 'ADMIN' },
      { path: '/automacao-historico', label: 'Histórico de automações', icon: 'history', page: 'AutomationHistoryPage', stage: 4, role: 'SUPERVISOR' },
      { path: '/horario-atendimento', label: 'Horário de atendimento', icon: 'schedule', page: 'BusinessHoursPage', stage: 4, role: 'ADMIN' },
      { path: '/distribuicao-automatica', label: 'Distribuição automática', icon: 'shuffle', page: 'AutoDistributionPage', stage: 4, role: 'ADMIN' },
      { path: '/baseconhecimento', label: 'Base de conhecimento', icon: 'menu_book', page: 'KnowledgePage', stage: 4, role: 'ADMIN' },
    ],
  },
  {
    title: 'Marketing',
    items: [
      { path: '/campanhas', label: 'Campanhas', icon: 'campaign', page: 'CampaignsPage', stage: 5, role: 'SUPERVISOR' },
      { path: '/agendamentos', label: 'Mensagens agendadas', icon: 'schedule_send', page: 'ScheduledPage', stage: 5 },
      { path: '/followup', label: 'Follow-up', icon: 'replay', page: 'FollowUpPage', stage: 5, role: 'SUPERVISOR' },
      { path: '/link', label: 'Links de WhatsApp', icon: 'add_link', page: 'WaLinksPage', stage: 8, role: 'SUPERVISOR' },
      { path: '/tracking-links', label: 'Links rastreáveis', icon: 'link', stage: 9, role: 'SUPERVISOR' },
    ],
  },
  {
    title: 'Cadastros',
    items: [
      { path: '/usuarios', label: 'Usuários', icon: 'group', page: 'UsersPage', stage: 1, role: 'ADMIN' },
      { path: '/filas', label: 'Filas', icon: 'alt_route', page: 'QueuesPage', stage: 3, role: 'ADMIN' },
      { path: '/equipes', label: 'Equipes', icon: 'groups', page: 'TeamsPage', stage: 3, role: 'ADMIN' },
      { path: '/etiquetas', label: 'Etiquetas', icon: 'sell', page: 'TagsPage', stage: 3, role: 'SUPERVISOR' },
      { path: '/mensagens-rapidas', label: 'Respostas rápidas', icon: 'bolt', page: 'QuickRepliesPage', stage: 3 },
      { path: '/motivoencerramento', label: 'Motivos de encerramento', icon: 'flag', page: 'ClosingReasonsPage', stage: 3, role: 'ADMIN' },
    ],
  },
  {
    title: 'Relatórios',
    items: [
      { path: '/relatorios', label: 'Relatórios', icon: 'insights', page: 'ReportsPage', stage: 7, role: 'SUPERVISOR' },
      { path: '/relatorio-distribuicao-automatica', label: 'Distribuição automática', icon: 'shuffle', page: 'ReportViewPage', props: { reportKey: 'distribuicao-automatica' }, stage: 7, role: 'SUPERVISOR' },
      { path: '/relatorio-chamadas', label: 'Ligações', icon: 'call', page: 'ReportViewPage', props: { reportKey: 'chamadas' }, stage: 7, role: 'SUPERVISOR' },
      { path: '/avaliacoes', label: 'Avaliações', icon: 'star_rate', page: 'RatingsPage', stage: 3, role: 'SUPERVISOR' },
      { path: '/logdelecao', label: 'Registro de exclusões', icon: 'delete_sweep', page: 'AuditLogPage', props: { action: 'DELETE' }, stage: 7, role: 'ADMIN' },
      { path: '/logupdate', label: 'Registro de alterações', icon: 'history_edu', page: 'AuditLogPage', props: { action: 'UPDATE' }, stage: 7, role: 'ADMIN' },
    ],
  },
  {
    title: 'Empresa',
    items: [
      { path: '/configuracoes', label: 'Configurações', icon: 'settings', page: 'SettingsHubPage', stage: 4, role: 'ADMIN' },
      { path: '/financeiro', label: 'Financeiro', icon: 'payments', page: 'FinancePage', stage: 8, role: 'ADMIN', hideForSuper: true },
      { path: '/afiliado', label: 'Indique e ganhe', icon: 'handshake', page: 'AffiliatePage', stage: 8, role: 'ADMIN', hideForSuper: true },
      { path: '/ajuda', label: 'Ajuda', icon: 'help_outline', page: 'HelpPage', stage: 8 },
    ],
  },
  {
    title: 'Painel SaaS',
    role: 'SUPER',
    items: [
      { path: '/saas/empresas', label: 'Empresas', icon: 'apartment', page: 'SaasTenantsPage', stage: 1, role: 'SUPER' },
      { path: '/saas/planos', label: 'Planos', icon: 'workspace_premium', page: 'SaasPlansPage', stage: 1, role: 'SUPER' },
      { path: '/saas/motores', label: 'Motores de WhatsApp', icon: 'settings_input_component', page: 'SaasProvidersPage', stage: 2, role: 'SUPER' },
      { path: '/saas/financeiro', label: 'Financeiro da plataforma', icon: 'account_balance', page: 'SaasFinancePage', stage: 8, role: 'SUPER' },
      { path: '/pixkey', label: 'Recebimentos', icon: 'pix', page: 'BillingSettingsPage', stage: 8, role: 'SUPER' },
      { path: '/saas/afiliados', label: 'Afiliados', icon: 'handshake', page: 'SaasAffiliatesPage', stage: 8, role: 'SUPER' },
      { path: '/saas/marca', label: 'Marca', icon: 'palette', page: 'BrandingPage', stage: 8, role: 'SUPER' },
      { path: '/saas/comunicados', label: 'Comunicados', icon: 'campaign', page: 'AnnouncementsAdminPage', stage: 8, role: 'SUPER' },
      { path: '/saas/ajuda', label: 'Artigos de ajuda', icon: 'menu_book', page: 'HelpAdminPage', stage: 8, role: 'SUPER' },
    ],
  },
];

export const allItems = menu.flatMap((s) => s.items.map((i) => ({ ...i, role: i.role || s.role })));
