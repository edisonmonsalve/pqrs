import {
  DashboardOutlined,
  FileTextOutlined,
  InboxOutlined,
  LogoutOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { ROLE_LABELS } from '@pqr/shared';
import { App as AntdApp, Avatar, Button, Dropdown, Layout, Menu, type MenuProps } from 'antd';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';

const { Header, Content, Sider } = Layout;

function initials(fullName: string | undefined): string {
  if (!fullName) return '?';
  return fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

const SECTION_TITLES: Record<string, string> = {
  '/casos': 'Bandeja de casos',
  '/tablero': 'Tablero de cumplimiento',
  '/informes': 'Informes',
  '/admin/usuarios': 'Administración de usuarios',
};

export function AppLayout() {
  const { user, logout, hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();

  const items: MenuProps['items'] = [
    {
      key: '/casos',
      icon: <InboxOutlined />,
      label: <Link to="/casos">Bandeja</Link>,
    },
    ...(hasPermission('reports:read')
      ? [
          {
            key: '/tablero',
            icon: <DashboardOutlined />,
            label: <Link to="/tablero">Tablero</Link>,
          },
          {
            key: '/informes',
            icon: <FileTextOutlined />,
            label: <Link to="/informes">Informes</Link>,
          },
        ]
      : []),
    ...(hasPermission('admin:users')
      ? [
          {
            key: '/admin/usuarios',
            icon: <TeamOutlined />,
            label: <Link to="/admin/usuarios">Administración</Link>,
          },
        ]
      : []),
  ];

  const selectedKey = location.pathname.startsWith('/admin')
    ? '/admin/usuarios'
    : location.pathname;
  const pageTitle = SECTION_TITLES[selectedKey] ?? 'Plataforma PQR';

  const userMenu: MenuProps = {
    items: [
      {
        key: 'identity',
        disabled: true,
        label: (
          <div style={{ padding: '4px 0' }}>
            <div style={{ fontWeight: 600, color: '#0F172A' }}>{user?.fullName}</div>
            <div style={{ fontSize: 12, color: '#475569' }}>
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
    <Layout style={{ minHeight: '100vh' }}>
      <Sider className="app-sider" width={248} breakpoint="lg" collapsedWidth={80} theme="dark">
        <Link to="/casos" className="app-sider__brand" aria-label="Discol PQR — ir a la bandeja">
          <span className="app-sider__logo">D</span>
          <span className="app-sider__brand-text">
            <strong>Discol · PQR</strong>
            <span>Operación</span>
          </span>
        </Link>

        <div className="app-sider__section">Principal</div>
        <Menu
          className="app-sider__menu"
          mode="inline"
          theme="dark"
          items={items}
          selectedKeys={[selectedKey]}
        />

        <div className="app-sider__user">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Avatar
              size={36}
              style={{ backgroundColor: '#0369A1', color: '#FFFFFF', flex: '0 0 auto' }}
            >
              {initials(user?.fullName)}
            </Avatar>
            <span className="app-sider__user-text" style={{ minWidth: 0 }}>
              <span className="app-sider__user-name">{user?.fullName}</span>
              <br />
              <span className="app-sider__user-role">{user ? ROLE_LABELS[user.role] : ''}</span>
            </span>
          </div>
        </div>
      </Sider>

      <Layout>
        <Header className="app-topbar">
          <span className="app-topbar__title">{pageTitle}</span>
          <Dropdown menu={userMenu} trigger={['click']} placement="bottomRight">
            <Button
              type="text"
              style={{ display: 'flex', alignItems: 'center', gap: 8, paddingInline: 4 }}
              aria-label="Abrir menú de usuario"
            >
              <Avatar size={36} style={{ backgroundColor: '#0369A1', color: '#FFFFFF' }}>
                {initials(user?.fullName)}
              </Avatar>
              <span style={{ fontWeight: 600 }}>{user?.fullName}</span>
            </Button>
          </Dropdown>
        </Header>
        <Content>
          <div className="app-content">
            <Outlet />
          </div>
        </Content>
      </Layout>
    </Layout>
  );
}
