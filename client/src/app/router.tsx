import { CATALOG_PERMISSIONS } from '@pqr/shared';
import { lazy } from 'react';
import { Navigate, createBrowserRouter } from 'react-router-dom';
import { ProtectedRoute } from './ProtectedRoute';

const AuditPage = lazy(async () => ({
  default: (await import('../pages/AuditPage')).AuditPage,
}));
const AdminCatalogsPage = lazy(async () => ({
  default: (await import('../pages/AdminCatalogsPage')).AdminCatalogsPage,
}));
const AppLayout = lazy(async () => ({
  default: (await import('../layouts/AppLayout')).AppLayout,
}));
const CasesPage = lazy(async () => ({
  default: (await import('../pages/CasesPage')).CasesPage,
}));
const DashboardPage = lazy(async () => ({
  default: (await import('../pages/DashboardPage')).DashboardPage,
}));
const LoginPage = lazy(async () => ({
  default: (await import('../pages/LoginPage')).LoginPage,
}));
const NotFoundPage = lazy(async () => ({
  default: (await import('../pages/NotFoundPage')).NotFoundPage,
}));
const ReportsPage = lazy(async () => ({
  default: (await import('../pages/ReportsPage')).ReportsPage,
}));
const UsersPage = lazy(async () => ({
  default: (await import('../pages/UsersPage')).UsersPage,
}));

const RouteErrorPage = lazy(async () => ({
  default: (await import('../pages/RouteErrorPage')).RouteErrorPage,
}));

export const router = createBrowserRouter([
  {
    path: '/login',
    element: <LoginPage />,
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/',
    element: (
      <ProtectedRoute>
        <AppLayout />
      </ProtectedRoute>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <Navigate to="/casos" replace /> },
      { path: 'casos', element: <CasesPage /> },
      {
        path: 'tablero',
        element: (
          <ProtectedRoute permission="reports:read">
            <DashboardPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'informes',
        element: (
          <ProtectedRoute permission="reports:read">
            <ReportsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'admin/usuarios',
        element: (
          <ProtectedRoute permission="admin:users">
            <UsersPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'admin/catalogos',
        element: (
          <ProtectedRoute anyPermission={CATALOG_PERMISSIONS}>
            <AdminCatalogsPage />
          </ProtectedRoute>
        ),
      },
      {
        path: 'admin/auditoria',
        element: (
          <ProtectedRoute permission="audit:read">
            <AuditPage />
          </ProtectedRoute>
        ),
      },
      { path: 'admin', element: <Navigate to="/admin/usuarios" replace /> },
      // Redirecciones de rutas antiguas o adivinadas a su destino actual.
      { path: 'usuarios', element: <Navigate to="/admin/usuarios" replace /> },
      { path: 'catalogos', element: <Navigate to="/admin/catalogos" replace /> },
      { path: 'auditoria', element: <Navigate to="/admin/auditoria" replace /> },
      { path: 'dashboard', element: <Navigate to="/tablero" replace /> },
      { path: 'casos/:id', element: <CasesPage /> },
    ],
  },
  {
    path: '*',
    element: <NotFoundPage />,
    errorElement: <RouteErrorPage />,
  },
]);
