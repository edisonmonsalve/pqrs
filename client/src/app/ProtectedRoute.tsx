import type { ReactNode } from 'react';
import type { Permission } from '@pqr/shared';
import { Result, Spin } from 'antd';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';

interface ProtectedRouteProps {
  permission?: Permission;
  children?: ReactNode;
}

export function ProtectedRoute({ permission, children }: ProtectedRouteProps) {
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

  if (permission && !hasPermission(permission)) {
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
