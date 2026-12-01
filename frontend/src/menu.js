// Mapa único das telas do Whabixx: menu lateral, telas-cartão (hubs) e rotas.
// `stage` = etapa do ROADMAP em que a tela fica pronta. Telas sem `page` mostram "Chega na Etapa N".
// `parent` = tela-cartão onde a tela aparece (fica destacada no menu enquanto ela estiver aberta).

/** Todas as telas internas. */
export const pages = [
  // ----- Menu principal -----
  { path: '/home', label: 'Dashboard', icon: 'space_dashboard', page: 'HomePage', stage: 1 },
  { path: '/atendimento', label: 'Atendimentos', icon: 'forum', page: 'TicketsPage', stage: 3 },
  { path: '/contatos', label: 'Contatos', icon: 'contacts', page: 'ContactsPage', stage: 3 },
  { path: '/kanban', label: 'Kanban', icon: 'view_kanban', page: 'KanbanPage', stage: 6 },
  { path: '/kanbanpro', label: 'Kanban Pro', icon: 'view_week', page: 'PipelinesPage', stage: 6, desc: 'Funis de vendas, etapas e valores' },
  { path: '/chat-interno', label: 'Chat Interno', icon: 'chat', page: 'InternalChatPage', stage: 8 },
  { path: '/tarefas', label: 'Tarefas', icon: 'task_alt', page: 'TasksPage', stage: 6 },
  { path: '/agenda', label: 'Agenda', icon: 'event', page: 'AgendaPage', stage: 6 },
  { path: '/painel-atendimentos', label: 'Painel Atendimentos', icon: 'view_quilt', page: 'LiveDashboardPage', stage: 3, role: 'SUPERVISOR' },
  { path: '/relatorios', label: 'Relatórios', icon: 'insights', page: 'ReportsPage', stage: 7, role: 'SUPERVISOR' },
  { path: '/financeiro', label: 'Financeiro', icon: 'payments', page: 'FinancePage', stage: 8, role: 'ADMIN', hideForSuper: true },
  { path: '/ajuda', label: 'Ajuda', icon: 'help_outline', page: 'HelpPage', stage: 8 },

  // ----- Agenda -----
  { path: '/agenda/recepcao', label: 'Recepção', icon: 'how_to_reg', page: 'ReceptionPage', stage: 6, parent: '/agenda' },
  { path: '/agenda/links', label: 'Links de agendamento', icon: 'add_link', page: 'BookingLinksPage', stage: 6, role: 'SUPERVISOR', parent: '/agenda' },
  { path: '/agenda/relatorio-dia', label: 'Relatório do dia', icon: 'summarize', page: 'DayReportPage', stage: 6, role: 'SUPERVISOR', parent: '/agenda' },

  // ----- Relatórios -----
  { path: '/avaliacoes', label: 'Avaliações', icon: 'star_rate', page: 'RatingsPage', stage: 3, role: 'SUPERVISOR', parent: '/relatorios', desc: 'Notas dos clientes e pedido de avaliação' },
  { path: '/relatorio-distribuicao-automatica', label: 'Distribuição automática', icon: 'shuffle', page: 'ReportViewPage', props: { reportKey: 'distribuicao-automatica' }, stage: 7, role: 'SUPERVISOR', parent: '/relatorios', desc: 'Quem recebeu cada atendimento distribuído' },
  { path: '/relatorio-chamadas', label: 'Ligações', icon: 'call', page: 'ReportViewPage', props: { reportKey: 'chamadas' }, stage: 7, role: 'SUPERVISOR', parent: '/relatorios', desc: 'Ligações recebidas e feitas' },
  { path: '/logdelecao', label: 'Registro de exclusões', icon: 'delete_sweep', page: 'AuditLogPage', props: { action: 'DELETE' }, stage: 7, role: 'ADMIN', parent: '/relatorios', desc: 'O que foi apagado, por quem e quando' },
  { path: '/logupdate', label: 'Registro de alterações', icon: 'history_edu', page: 'AuditLogPage', props: { action: 'UPDATE' }, stage: 7, role: 'ADMIN', parent: '/relatorios', desc: 'O que foi alterado, por quem e quando' },

  // ----- Cadastros -----
  { path: '/sessoes', label: 'Canais', icon: 'smartphone', page: 'ConnectionsPage', stage: 2, role: 'SUPERVISOR', parent: '/cadastros', desc: 'Conecte números de WhatsApp (WuzAPI ou Evolution) e veja o status' },
  { path: '/templates', label: 'Templates WhatsApp', icon: 'article', page: 'TemplatesPage', stage: 9, role: 'ADMIN', parent: '/cadastros', desc: 'Modelos aprovados da API oficial do WhatsApp' },
  { path: '/usuarios', label: 'Usuários', icon: 'group', page: 'UsersPage', stage: 1, role: 'ADMIN', parent: '/cadastros', desc: 'Quem acessa, perfil de acesso e situação' },
  { path: '/filas', label: 'Filas', icon: 'alt_route', page: 'QueuesPage', stage: 3, role: 'ADMIN', parent: '/cadastros', desc: 'Setores de atendimento e quem atende cada um' },
  { path: '/equipes', label: 'Equipes', icon: 'groups', page: 'TeamsPage', stage: 3, role: 'ADMIN', parent: '/cadastros', desc: 'Grupos de atendentes' },
  { path: '/etiquetas', label: 'Etiquetas', icon: 'sell', page: 'TagsPage', stage: 3, role: 'SUPERVISOR', parent: '/cadastros', desc: 'Classifique e filtre contatos' },
  { path: '/chaves-pix', label: 'Chaves Pix', icon: 'pix', page: 'PixKeysPage', stage: 8, role: 'ADMIN', parent: '/cadastros', desc: 'Chaves que o atendente envia ao cliente durante a conversa' },
  { path: '/agendamentos', label: 'Agendamentos', icon: 'schedule_send', page: 'ScheduledPage', stage: 5, parent: '/cadastros', desc: 'Mensagens marcadas para sair numa data e hora' },
  { path: '/mensagens-rapidas', label: 'Mensagens Rápidas', icon: 'bolt', page: 'QuickRepliesPage', stage: 3, parent: '/cadastros', desc: 'Respostas prontas, usadas com / no chat' },
  { path: '/despedidas', label: 'Mensagem de Despedida', icon: 'waving_hand', page: 'FarewellsPage', stage: 8, role: 'ADMIN', parent: '/cadastros', desc: 'Mensagens enviadas ao encerrar o atendimento' },
  { path: '/motivoencerramento', label: 'Motivos de encerramento', icon: 'flag', page: 'ClosingReasonsPage', stage: 3, role: 'ADMIN', parent: '/cadastros', desc: 'Por que o atendimento foi encerrado' },

  // ----- Configurações de Atendimento -----
  { path: '/horario-atendimento', label: 'Horário de atendimento', icon: 'schedule', page: 'BusinessHoursPage', stage: 4, role: 'ADMIN', parent: '/configuracoes-atendimento', desc: 'Dias, horários e aviso fora do expediente' },
  { path: '/distribuicao-automatica', label: 'Distribuição automática', icon: 'shuffle', page: 'AutoDistributionPage', stage: 4, role: 'ADMIN', parent: '/configuracoes-atendimento', desc: 'Entregar as conversas aos atendentes sozinho' },
  { path: '/configuracoes', label: 'Avaliação e encerramento', icon: 'star_rate', page: 'SettingsHubPage', stage: 4, role: 'ADMIN', parent: '/configuracoes-atendimento', desc: 'Pedido de nota, motivo obrigatório e sugestão com IA' },
  { path: '/followup', label: 'Follow-up', icon: 'replay', page: 'FollowUpPage', stage: 5, role: 'SUPERVISOR', parent: '/configuracoes-atendimento', desc: 'Lembrete automático quando o cliente para de responder' },
  { path: '/aparencia', label: 'Aparência', icon: 'palette', page: 'AppearancePage', stage: 8, parent: '/configuracoes-atendimento', desc: 'Tema claro ou escuro e cor do seu painel' },

  // ----- Automação e Integrações -----
  { path: '/chatbot', label: 'Chatbots', icon: 'smart_toy', page: 'ChatbotsPage', stage: 4, role: 'ADMIN', parent: '/automacao', desc: 'Menus e respostas automáticas, com editor visual' },
  { path: '/automacao-regras', label: 'Regras de automação', icon: 'rule', page: 'AutomationRulesPage', stage: 4, role: 'ADMIN', parent: '/automacao', desc: 'Ações automáticas por palavra-chave' },
  { path: '/automacao-historico', label: 'Histórico de automações', icon: 'history', page: 'AutomationHistoryPage', stage: 4, role: 'SUPERVISOR', parent: '/automacao', desc: 'O que as regras fizeram e quando' },
  { path: '/baseconhecimento', label: 'Base de conhecimento e IA', icon: 'auto_awesome', page: 'KnowledgePage', stage: 4, role: 'ADMIN', parent: '/automacao', desc: 'Respostas sugeridas por inteligência artificial' },
  { path: '/sessoes/api', label: 'API de mensagens', icon: 'api', page: 'ApiPage', stage: 9, role: 'ADMIN', parent: '/automacao', desc: 'Envie mensagens a partir de outros sistemas' },
  { path: '/sms/creditos', label: 'Créditos de SMS', icon: 'sms', page: 'SmsCreditsPage', stage: 9, role: 'ADMIN', parent: '/automacao', desc: 'Compra e saldo de SMS' },
  { path: '/sms/historico', label: 'SMS enviados', icon: 'textsms', page: 'SmsHistoryPage', stage: 9, role: 'SUPERVISOR', parent: '/automacao', desc: 'SMS enviados' },

  // ----- Campanhas -----
  { path: '/campanhas', label: 'Disparos', icon: 'campaign', page: 'CampaignsPage', stage: 5, role: 'SUPERVISOR', parent: '/marketing', desc: 'Mensagem para muitos contatos, com intervalo seguro' },
  { path: '/agendamentos-campanha', redirect: '/agendamentos', label: 'Mensagens agendadas', icon: 'schedule_send', stage: 5, parent: '/marketing', desc: 'Lembretes e avisos com data e hora' },
  { path: '/link', label: 'Links de WhatsApp', icon: 'add_link', page: 'WaLinksPage', stage: 8, role: 'SUPERVISOR', parent: '/marketing', desc: 'Link curto e QR code que abrem a conversa' },
  { path: '/tracking-links', label: 'Links rastreáveis', icon: 'link', page: 'TrackingLinksPage', stage: 9, role: 'SUPERVISOR', parent: '/marketing', desc: 'Cliques por origem e aparelho, com marcações de campanha' },
  { path: '/formularios', label: 'Formulários', icon: 'dynamic_form', page: 'LeadFormsPage', stage: 9, role: 'SUPERVISOR', parent: '/marketing', desc: 'Páginas de cadastro que viram leads e contatos' },
  { path: '/leads', label: 'Leads', icon: 'person_search', page: 'LeadsPage', stage: 9, role: 'SUPERVISOR', parent: '/marketing', desc: 'Quem preencheu seus formulários' },

  // ----- Painel SaaS (dono da plataforma): área própria, com menu de categorias -----
  { path: '/saas/empresas', label: 'Empresas', icon: 'apartment', page: 'SaasTenantsPage', stage: 1, role: 'SUPER', saas: true, parent: '/saas/c/empresas', desc: 'Empresas cadastradas, plano, situação e vencimento' },
  { path: '/saas/uso', label: 'Uso por empresa', icon: 'data_usage', page: 'SaasUsagePage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/empresas', desc: 'Usuários, conexões, contatos e mensagens de cada empresa' },
  { path: '/saas/planos', label: 'Planos', icon: 'workspace_premium', page: 'SaasPlansPage', stage: 1, role: 'SUPER', saas: true, parent: '/saas/c/comercial', desc: 'Preço, limites e período de teste' },
  { path: '/saas/financeiro', label: 'Financeiro da plataforma', icon: 'account_balance', page: 'SaasFinancePage', stage: 8, role: 'SUPER', saas: true, parent: '/saas/c/comercial', desc: 'Faturas, recebidos, em aberto e atrasos' },
  { path: '/pixkey', label: 'Recebimentos', icon: 'pix', page: 'BillingSettingsPage', stage: 8, role: 'SUPER', saas: true, parent: '/saas/c/comercial', desc: 'Pix, Asaas, geração de faturas e suspensão por atraso' },
  { path: '/saas/afiliados', label: 'Afiliados', icon: 'handshake', page: 'SaasAffiliatesPage', stage: 8, role: 'SUPER', saas: true, parent: '/saas/c/comercial', desc: 'Comissões de indicação a pagar' },
  { path: '/saas/ia', label: 'Chave de IA', icon: 'auto_awesome', page: 'SaasProvidersPage', props: { section: 'ai' }, stage: 4, role: 'SUPER', saas: true, parent: '/saas/c/ia', desc: 'Claude (Anthropic) para sugerir respostas' },
  { path: '/saas/motores', label: 'Motores de WhatsApp', icon: 'settings_input_component', page: 'SaasProvidersPage', props: { section: 'engines' }, stage: 2, role: 'SUPER', saas: true, parent: '/saas/c/integracoes', desc: 'WuzAPI e Evolution API' },
  { path: '/saas/meta', label: 'Meta (WhatsApp Oficial, Instagram, Messenger)', icon: 'hub', page: 'SaasMetaPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/integracoes', desc: 'Endereço de avisos e chave do aplicativo da Meta' },
  { path: '/saas/email', label: 'E-mail (SMTP)', icon: 'mail', page: 'SaasMailPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/integracoes', desc: 'Servidor de envio de e-mails' },
  { path: '/saas/sms', label: 'SMS', icon: 'sms', page: 'SaasSmsPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/integracoes', desc: 'Operadora de SMS e preço dos créditos' },
  { path: '/saas/monitor', label: 'Saúde do sistema', icon: 'monitor_heart', page: 'SaasMonitorPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/monitoramento', desc: 'Banco de dados, motores, agendador e números do momento' },
  { path: '/saas/comunicados', label: 'Comunicados', icon: 'campaign', page: 'AnnouncementsAdminPage', stage: 8, role: 'SUPER', saas: true, parent: '/saas/c/comunicacao', desc: 'Avisos no topo do sistema das empresas' },
  { path: '/saas/ajuda', label: 'Artigos de ajuda', icon: 'menu_book', page: 'HelpAdminPage', stage: 8, role: 'SUPER', saas: true, parent: '/saas/c/comunicacao', desc: 'Conteúdo da Central de ajuda' },
  { path: '/saas/marca', label: 'Marca', icon: 'palette', page: 'BrandingPage', stage: 8, role: 'SUPER', saas: true, parent: '/saas/c/sistema', desc: 'Nome, logo, cor, suporte, termos e privacidade' },
  { path: '/saas/sistema', label: 'Configurações gerais', icon: 'tune', page: 'SaasSettingsPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/sistema', desc: 'Cadastro de novas empresas e plano padrão' },
  { path: '/saas/admins', label: 'Administradores', icon: 'admin_panel_settings', page: 'SaasAdminsPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/seguranca', desc: 'Quem administra a plataforma' },
  { path: '/saas/acessos', label: 'Acessos', icon: 'login', page: 'SaasAccessPage', stage: 9, role: 'SUPER', saas: true, parent: '/saas/c/seguranca', desc: 'Entradas no sistema, falhas e encerrar sessões' },
  { path: '/afiliado', label: 'Indique e ganhe', icon: 'handshake', page: 'AffiliatePage', stage: 8, role: 'ADMIN', hideForSuper: true },
];

/** Telas-cartão: agrupam as telas que têm `parent` igual ao caminho. */
export const hubs = [
  { path: '/cadastros', label: 'Cadastros', icon: 'list_alt', desc: 'Cadastre recursos usados pela plataforma e compartilhados entre os atendimentos' },
  { path: '/configuracoes-atendimento', label: 'Configurações de Atendimento', icon: 'headset_mic', role: 'SUPERVISOR', desc: 'Como o atendimento funciona: horários, distribuição, avaliação e aparência' },
  { path: '/automacao', label: 'Automação e Integrações', icon: 'settings_suggest', role: 'SUPERVISOR', desc: 'Chatbots, regras automáticas, inteligência artificial e integrações' },
  { path: '/marketing', label: 'Campanhas', icon: 'campaign', desc: 'Disparos, mensagens agendadas e links para atrair clientes' },
  // Painel SaaS
  { path: '/saas', label: 'Categorias', icon: 'dashboard_customize', role: 'SUPER', saas: true, desc: 'Gerencie as configurações da plataforma a partir das categorias abaixo' },
  { path: '/saas/c/empresas', parent: '/saas', label: 'Empresas', icon: 'apartment', role: 'SUPER', saas: true, desc: 'Empresas cadastradas, situação e uso' },
  { path: '/saas/c/comercial', parent: '/saas', label: 'Comercial', icon: 'attach_money', role: 'SUPER', saas: true, desc: 'Planos, cobranças, recebimentos e afiliados' },
  { path: '/saas/c/ia', parent: '/saas', label: 'Inteligência Artificial', icon: 'smart_toy', role: 'SUPER', saas: true, desc: 'Chave e uso de IA na plataforma' },
  { path: '/saas/c/integracoes', parent: '/saas', label: 'Integrações', icon: 'cable', role: 'SUPER', saas: true, desc: 'Motores de WhatsApp, Meta, e-mail e SMS' },
  { path: '/saas/c/monitoramento', parent: '/saas', label: 'Monitoramento', icon: 'monitor_heart', role: 'SUPER', saas: true, desc: 'Saúde dos serviços e números do momento' },
  { path: '/saas/c/comunicacao', parent: '/saas', label: 'Comunicação', icon: 'campaign', role: 'SUPER', saas: true, desc: 'Comunicados e central de ajuda' },
  { path: '/saas/c/sistema', parent: '/saas', label: 'Sistema', icon: 'settings', role: 'SUPER', saas: true, desc: 'Marca, termos e configurações gerais' },
  { path: '/saas/c/seguranca', parent: '/saas', label: 'Segurança', icon: 'shield', role: 'SUPER', saas: true, desc: 'Administradores e registro de acessos' },
];

/** Ordem do menu lateral. */
const sidebar = [
  '/home', '/atendimento', '/contatos', '/kanban', '/kanbanpro', '/chat-interno', '/tarefas', '/agenda', '/painel-atendimentos',
  '/relatorios', '/cadastros', '/configuracoes-atendimento', '/automacao', '/marketing', '/financeiro', '/ajuda',
];
const byPath = (p) => pages.find((x) => x.path === p) ?? { ...hubs.find((h) => h.path === p), hub: true };

/** Menu da área normal (o dono da plataforma vê também o atalho para o Painel SaaS). */
export const menu = [
  { title: null, items: [{ ...byPath('/saas'), label: 'Painel SaaS', icon: 'admin_panel_settings', role: 'SUPER' }, ...sidebar.map(byPath)] },
];

/** Menu da área do Painel SaaS. */
export const saasMenu = [
  { title: 'Início', items: [byPath('/saas')] },
  { title: 'Categorias', items: hubs.filter((h) => h.parent === '/saas').map((h) => ({ ...h, hub: true })) },
];

export const allItems = pages;
/** Itens de uma tela-cartão: telas e, no Painel SaaS, as categorias. */
export const childrenOf = (hubPath) => [...pages.filter((p) => p.parent === hubPath), ...hubs.filter((h) => h.parent === hubPath).map((h) => ({ ...h, hub: true }))];
