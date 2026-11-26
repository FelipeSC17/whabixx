import { createRouter, createWebHashHistory } from 'vue-router';
import { allItems } from './menu';
import { useAuth } from './stores/auth';

const pages = import.meta.glob('./pages/*.vue');
const page = (name) => pages[`./pages/${name}.vue`];

const appRoutes = allItems.map((item) => ({
  path: item.path,
  component: item.page ? page(item.page) : page('ComingSoonPage'),
  props: item.props ?? false,
  meta: { role: item.role, label: item.label, stage: item.stage },
}));

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/login', component: page('LoginPage'), meta: { public: true } },
    { path: '/signup', component: page('SignupPage'), meta: { public: true } },
    { path: '/agendar/:slug', component: page('PublicBookingPage'), meta: { public: true } },
    { path: '/indicacao/:code', component: page('ReferralPage'), meta: { public: true } },
    { path: '/termos', component: page('LegalPage'), props: { kind: 'terms' }, meta: { public: true } },
    { path: '/privacidade', component: page('LegalPage'), props: { kind: 'privacy' }, meta: { public: true } },
    {
      path: '/',
      component: () => import('./layouts/MainLayout.vue'),
      children: [
        { path: '', redirect: '/home' },
        ...appRoutes,
        { path: '/relatorios/:key', component: page('ReportViewPage'), meta: { role: 'SUPERVISOR', label: 'Relatório' } },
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
