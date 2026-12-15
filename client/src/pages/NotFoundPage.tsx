import { CATALOG_PERMISSIONS } from '@pqr/shared';
import { Button, Result, Space } from 'antd';
import { Link } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';

export function NotFoundPage() {
  const { status, hasPermission } = useAuth();

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'transparent',
        padding: 24,
      }}
    >
      <Result
        status="404"
        title="404"
        subTitle="La página que buscas no existe o fue movida."
        extra={
          <Space wrap>
            <Link to="/">
              <Button type="primary">Volver a la bandeja</Button>
            </Link>
            {status === 'anonymous' ? (
              <Link to="/login">
                <Button>Iniciar sesión</Button>
              </Link>
            ) : (
              <>
                {hasPermission('reports:read') ? (
                  <>
                    <Link to="/tablero">
                      <Button>Tablero</Button>
                    </Link>
                    <Link to="/informes">
                      <Button>Informes</Button>
                    </Link>
                  </>
                ) : null}
                {hasPermission('admin:users') ? (
                  <Link to="/admin/usuarios">
                    <Button>Usuarios</Button>
                  </Link>
                ) : null}
                {CATALOG_PERMISSIONS.some((permission) => hasPermission(permission)) ? (
                  <Link to="/admin/catalogos">
                    <Button>Catálogos</Button>
                  </Link>
                ) : null}
                {hasPermission('audit:read') ? (
                  <Link to="/admin/auditoria">
                    <Button>Auditoría</Button>
                  </Link>
                ) : null}
              </>
            )}
          </Space>
        }
      />
    </div>
  );
}
