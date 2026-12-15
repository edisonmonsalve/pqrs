import type { ReactNode } from 'react';
import type { Permission } from '@pqr/shared';
import { Result, Spin } from 'antd';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';

interface ProtectedRouteProps {
  permission?: Permission;
  anyPermission?: readonly Permission[];
  children?: ReactNode;
}

export function ProtectedRoute({ permission, anyPermission, children }: ProtectedRouteProps) {
  const { status, hasPermission } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="route-loader">
        <Spin size="large" />
      </div>
    );
  }

  if (status === 'anonymous') {
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  }

  const lacksPermission =
    (permission !== undefined && !hasPermission(permission)) ||
    (anyPermission !== undefined && !anyPermission.some((item) => hasPermission(item)));

  if (lacksPermission) {
    return (
      <Result
        status="403"
        title="Acceso restringido"
        subTitle="Tu rol no tiene permiso para ver esta sección."
      />
    );
  }

  return children ?? <Outlet />;
}
