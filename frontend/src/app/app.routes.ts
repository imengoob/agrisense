import { Routes } from '@angular/router';
import { requireRole } from './core/http';

/** Every page is a separate chunk, loaded when it is first opened. */
export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in | AgriSense',
    loadComponent: () => import('./pages/login').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [requireRole()],
    loadComponent: () => import('./pages/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Overview | AgriSense',
        loadComponent: () => import('./pages/overview').then((m) => m.OverviewPage),
      },
      // Blank stop used to reload the current page after another organization was chosen.
      { path: 'switching', loadComponent: () => import('./pages/switching').then((m) => m.SwitchingPage) },
      {
        path: 'live',
        title: 'Live readings | AgriSense',
        loadComponent: () => import('./pages/live').then((m) => m.LivePage),
      },
      {
        path: 'farms',
        title: 'Farms and zones | AgriSense',
        loadComponent: () => import('./pages/farms').then((m) => m.FarmsPage),
      },
      {
        path: 'zones/:id',
        title: 'Zone | AgriSense',
        loadComponent: () => import('./pages/zone').then((m) => m.ZonePage),
      },
      {
        path: 'devices',
        title: 'Devices | AgriSense',
        loadComponent: () => import('./pages/devices').then((m) => m.DevicesPage),
      },
      {
        path: 'rules',
        title: 'Rules | AgriSense',
        loadComponent: () => import('./pages/rules').then((m) => m.RulesPage),
      },
      {
        path: 'incidents',
        title: 'Incidents | AgriSense',
        loadComponent: () => import('./pages/incidents').then((m) => m.IncidentsPage),
      },
      {
        path: 'incidents/:id',
        title: 'Incident | AgriSense',
        loadComponent: () => import('./pages/incident').then((m) => m.IncidentPage),
      },
      {
        path: 'advice',
        title: 'Irrigation advice | AgriSense',
        loadComponent: () => import('./pages/advice').then((m) => m.AdvicePage),
      },
      {
        path: 'analytics',
        title: 'Water and trends | AgriSense',
        loadComponent: () => import('./pages/analytics').then((m) => m.AnalyticsPage),
      },
      {
        path: 'audit',
        title: 'Audit trail | AgriSense',
        canActivate: [requireRole('platform_admin', 'farm_manager')],
        loadComponent: () => import('./pages/audit').then((m) => m.AuditPage),
      },
      {
        path: 'users',
        title: 'Users | AgriSense',
        canActivate: [requireRole('platform_admin', 'farm_manager')],
        loadComponent: () => import('./pages/users').then((m) => m.UsersPage),
      },
      {
        path: 'organizations',
        title: 'Organizations | AgriSense',
        canActivate: [requireRole('platform_admin')],
        loadComponent: () => import('./pages/organizations').then((m) => m.OrganizationsPage),
      },
      {
        path: 'settings',
        title: 'Settings | AgriSense',
        loadComponent: () => import('./pages/settings').then((m) => m.SettingsPage),
      },
    ],
  },
  {
    path: '**',
    title: 'Page not found | AgriSense',
    loadComponent: () => import('./pages/not-found').then((m) => m.NotFoundPage),
  },
];
