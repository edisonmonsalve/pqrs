import {
  DashboardOutlined,
  FileTextOutlined,
  InboxOutlined,
  LogoutOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { ROLE_LABELS } from '@pqr/shared';
import { App as AntdApp, Avatar, Button, Dropdown, Layout, Menu, type MenuProps } from 'antd';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';

const { Header, Content } = Layout;

export function AppLayout() {
  const { user, logout, hasPermission } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();

  const items: MenuProps['items'] = [
    { key: '/casos', icon: <InboxOutlined />, label: <Link to="/casos">Bandeja</Link> },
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
      <Header className="app-header">
        <Link to="/casos" className="app-header__brand">
          Discol · PQR
        </Link>
        <Menu
          className="app-header__menu"
          mode="horizontal"
          items={items}
          selectedKeys={[selectedKey]}
        />
        <Dropdown menu={userMenu} trigger={['click']} placement="bottomRight">
          <Button
            type="text"
            style={{ display: 'flex', alignItems: 'center', gap: 8, paddingInline: 4 }}
          >
            <Avatar
              size={28}
              icon={<UserOutlined />}
              style={{ backgroundColor: '#E2E8F0', color: '#0B5CAD' }}
            />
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
  );
}
