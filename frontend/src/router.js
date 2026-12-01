import { createRouter, createWebHashHistory } from 'vue-router';
import { allItems, hubs } from './menu';
import { useAuth } from './stores/auth';

const pages = import.meta.glob('./pages/*.vue');
const page = (name) => pages[`./pages/${name}.vue`];

const appRoutes = [
  ...allItems.map((item) =>
    item.redirect
      ? { path: item.path, redirect: item.redirect }
      : {
          path: item.path,
          component: item.page ? page(item.page) : page('ComingSoonPage'),
          props: item.props ?? false,
          meta: { role: item.role, label: item.label, stage: item.stage, parent: item.parent, saas: item.saas },
        },
  ),
  ...hubs.map((h) => ({ path: h.path, component: page('HubPage'), props: { hubPath: h.path }, meta: { role: h.role, label: h.label, parent: h.parent, saas: h.saas } })),
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', component: page('LoginPage'), meta: { public: true } },
    { path: '/signup', component: page('SignupPage'), meta: { public: true } },
    { path: '/esqueci-senha', component: page('ForgotPasswordPage'), meta: { public: true } },
    { path: '/redefinir-senha/:token', component: page('ForgotPasswordPage'), meta: { public: true } },
    { path: '/agendar/:slug', component: page('PublicBookingPage'), meta: { public: true } },
    { path: '/webchat/:key', component: page('PublicWebchatPage'), meta: { public: true } },
    { path: '/f/:slug', component: page('PublicFormPage'), meta: { public: true } },
    { path: '/indicacao/:code', component: page('ReferralPage'), meta: { public: true } },
    { path: '/termos', component: page('LegalPage'), props: { kind: 'terms' }, meta: { public: true } },
    { path: '/privacidade', component: page('LegalPage'), props: { kind: 'privacy' }, meta: { public: true } },
    {
      path: '/',
      component: () => import('./layouts/MainLayout.vue'),
      children: [
        { path: '', redirect: '/home' },
        ...appRoutes,
        { path: '/relatorios/:key', component: page('ReportViewPage'), meta: { role: 'SUPERVISOR', label: 'Relatório', parent: '/relatorios' } },
      ],
    },
    { path: '/:pathMatch(.*)*', component: page('NotFoundPage'), meta: { public: true } },
  ],
});

router.beforeEach((to) => {
  const auth = useAuth();
  if (to.meta.public) return auth.isLogged && /^\/(login|signup)$/.test(to.path) ? '/home' : true;
  if (!auth.isLogged) return { path: '/login', query: { next: to.fullPath } };
  if (to.meta.role && !auth.can(to.meta.role)) return '/home';
  return true;
});
