import {
  AuditOutlined,
  DashboardOutlined,
  DownOutlined,
  FileTextOutlined,
  InboxOutlined,
  LogoutOutlined,
  SettingOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { CATALOG_PERMISSIONS, ROLE_LABELS } from '@pqr/shared';
import { useQuery } from '@tanstack/react-query';
import { App as AntdApp, Avatar, Badge, Button, Dropdown, Layout, type MenuProps } from 'antd';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';
import { casesApi } from '../shared/api/cases.api';

const { Content } = Layout;

interface NavEntry {
  path: string;
  label: string;
  icon: React.ReactNode;
}

function initials(fullName: string | undefined): string {
  if (!fullName) return '?';
  return fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

export function AppLayout() {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();

  // Contador de pendientes para el enlace de la bandeja (misma clave que la
  // bandeja; se refresca cada minuto sin recargar la página).
  const pendingCountQuery = useQuery({
    queryKey: ['cases-pending-count'],
    queryFn: () => casesApi.list({ page: 1, pageSize: 1, classificationStatus: 'PENDING' }),
    enabled: user !== null,
    refetchInterval: 60_000,
  });
  const pendingCount = pendingCountQuery.data?.meta.total ?? 0;

  const entries: NavEntry[] = [
    { path: '/casos', label: 'Bandeja', icon: <InboxOutlined /> },
    ...(hasPermission('reports:read')
      ? [
          { path: '/tablero', label: 'Tablero', icon: <DashboardOutlined /> },
          { path: '/informes', label: 'Informes', icon: <FileTextOutlined /> },
        ]
      : []),
    ...(hasPermission('admin:users')
      ? [{ path: '/admin/usuarios', label: 'Usuarios', icon: <TeamOutlined /> }]
      : []),
    ...(CATALOG_PERMISSIONS.some((permission) => hasPermission(permission))
      ? [{ path: '/admin/catalogos', label: 'Catálogos', icon: <SettingOutlined /> }]
      : []),
    ...(hasPermission('audit:read')
      ? [{ path: '/admin/auditoria', label: 'Auditoría', icon: <AuditOutlined /> }]
      : []),
  ];

  const userMenu: MenuProps = {
    items: [
      {
        key: 'identity',
        disabled: true,
        label: (
          <div style={{ padding: '4px 0' }}>
            <div style={{ fontWeight: 600, color: '#F1F5F9' }}>{user?.fullName}</div>
            <div style={{ fontSize: 12, color: '#94A3B8' }}>
              {user ? ROLE_LABELS[user.role] : ''}
            </div>
          </div>
        ),
      },
      { type: 'divider' },
      {
        key: 'logout',
        icon: <LogoutOutlined />,
        label: 'Cerrar sesión',
        onClick: () => {
          void handleLogout();
        },
      },
    ],
  };

  async function handleLogout(): Promise<void> {
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      message.error('No se pudo cerrar la sesión');
    }
  }

  return (
    <Layout style={{ minHeight: '100vh', background: 'transparent' }}>
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <div className="float-nav-wrap">
        <header className="float-nav">
          <Link to="/casos" className="float-nav__brand" aria-label="Discol PQR — ir a la bandeja">
            <span className="float-nav__logo">D</span>
            <span className="float-nav__brand-text">
              <strong>Discol · PQR</strong>
              <span>Operación</span>
            </span>
          </Link>

          <nav className="float-nav__links" aria-label="Navegación principal">
            {entries.map((entry) => (
              <NavLink
                key={entry.path}
                to={entry.path}
                className={({ isActive }) =>
                  `float-nav__link${isActive ? ' float-nav__link--active' : ''}`
                }
              >
                {entry.icon}
                {entry.label}
                {entry.path === '/casos' && pendingCount > 0 ? (
                  <Badge
                    count={pendingCount}
                    size="small"
                    overflowCount={999}
                    aria-label={`${pendingCount} casos por clasificar`}
                    style={{ marginInlineStart: 6, boxShadow: 'none' }}
                  />
                ) : null}
              </NavLink>
            ))}
          </nav>

          <div className="float-nav__user">
            <Dropdown menu={userMenu} trigger={['click']} placement="bottomRight">
              <Button
                type="text"
                style={{ display: 'flex', alignItems: 'center', gap: 8, paddingInline: 4 }}
                aria-label="Abrir menú de usuario"
              >
                <Avatar
                  size={38}
                  style={{ backgroundColor: '#0F766E', color: '#FFFFFF', fontWeight: 700 }}
                >
                  {initials(user?.fullName)}
                </Avatar>
                <span style={{ fontWeight: 600 }}>{user?.fullName}</span>
                <DownOutlined style={{ fontSize: 12, color: '#64748B' }} />
              </Button>
            </Dropdown>
          </div>
        </header>
      </div>

      <Content id="contenido" tabIndex={-1}>
        <div className="app-content app-content--float">
          <Outlet />
        </div>
      </Content>
    </Layout>
  );
}
