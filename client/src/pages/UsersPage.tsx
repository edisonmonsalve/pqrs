import { EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { ROLE_LABELS, type Role, type UserDto } from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  type TableProps,
} from 'antd';
import { useState } from 'react';
import { useAuth } from '../app/AuthProvider';
import { CreateUserModal } from '../features/users/CreateUserModal';
import { EditUserModal } from '../features/users/EditUserModal';
import { usersApi } from '../shared/api/users.api';
import { formatDateTime } from '../shared/utils/format';

const ROLE_COLORS: Record<Role, string> = {
  AUXILIAR: 'blue',
  COORDINADOR: 'purple',
  ADMINISTRADOR: 'gold',
  AUDITOR: 'cyan',
};

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const SORT_OPTIONS = [
  { value: 'created_desc', label: 'Más recientes', sortBy: 'createdAt', order: 'desc' },
  { value: 'created_asc', label: 'Más antiguos', sortBy: 'createdAt', order: 'asc' },
  { value: 'name_asc', label: 'Nombre A-Z', sortBy: 'name', order: 'asc' },
  { value: 'name_desc', label: 'Nombre Z-A', sortBy: 'name', order: 'desc' },
  { value: 'lastLogin_desc', label: 'Acceso más reciente', sortBy: 'lastLoginAt', order: 'desc' },
] as const;

type UserSortValue = (typeof SORT_OPTIONS)[number]['value'];

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<UserSortValue>('created_desc');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserDto | null>(null);

  const selectedSort = SORT_OPTIONS.find((option) => option.value === sort) ?? SORT_OPTIONS[0];

  const usersQuery = useQuery({
    queryKey: ['users', page, pageSize, search, sort],
    queryFn: () =>
      usersApi.list({
        page,
        pageSize,
        sortBy: selectedSort.sortBy,
        order: selectedSort.order,
        ...(search ? { search } : {}),
      }),
    placeholderData: keepPreviousData,
  });

  const columns: TableProps<UserDto>['columns'] = [
    {
      title: 'Usuario',
      dataIndex: 'fullName',
      key: 'fullName',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F1F5F9' }}>
            {record.fullName}
            {record.id === currentUser?.id ? (
              <Tag color="blue" style={{ marginLeft: 8 }}>
                Tú
              </Tag>
            ) : null}
          </div>
          <div style={{ fontSize: 13, color: '#94A3B8' }}>{record.email}</div>
        </div>
      ),
    },
    {
      title: 'Rol',
      dataIndex: 'role',
      key: 'role',
      width: 160,
      render: (role: Role) => <Tag color={ROLE_COLORS[role]}>{ROLE_LABELS[role]}</Tag>,
    },
    {
      title: 'Estado',
      dataIndex: 'active',
      key: 'active',
      width: 130,
      render: (active: boolean) =>
        active ? <Tag color="success">Activo</Tag> : <Tag color="default">Inactivo</Tag>,
    },
    {
      title: 'Último acceso',
      dataIndex: 'lastLoginAt',
      key: 'lastLoginAt',
      width: 200,
      render: (value: string | null) =>
        value ? formatDateTime(value) : <span style={{ color: '#64748B' }}>Nunca</span>,
    },
    {
      title: <span style={{ paddingLeft: 8 }}>Acciones</span>,
      key: 'actions',
      width: 110,
      align: 'right',
      render: (_, record) => (
        <Tooltip title="Editar usuario">
          <Button
            type="text"
            icon={<EditOutlined />}
            aria-label={`Editar a ${record.fullName}`}
            onClick={() => setEditing(record)}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Administración</span>
        <Typography.Title level={2} className="page-title">
          Usuarios
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Administra las cuentas del equipo y los roles que definen sus permisos.
        </Typography.Paragraph>
      </div>

      <Card>
        <div className="users-toolbar">
          <Input.Search
            allowClear
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Buscar por nombre o correo"
            style={{ maxWidth: 360 }}
            onChange={(event) => {
              if (event.target.value === '' && search !== '') {
                setSearch('');
                setPage(1);
              }
            }}
            onSearch={(value) => {
              setSearch(value.trim());
              setPage(1);
            }}
          />
          <Space>
            <Select<UserSortValue>
              aria-label="Ordenar usuarios"
              style={{ width: 190 }}
              value={sort}
              onChange={(value) => {
                setSort(value);
                setPage(1);
              }}
              options={SORT_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
            />
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              Nuevo usuario
            </Button>
          </Space>
        </div>

        {usersQuery.isError ? (
          <Alert
            type="error"
            showIcon
            message="No se pudo cargar la lista de usuarios"
            description={usersQuery.error instanceof Error ? usersQuery.error.message : undefined}
            action={
              <Button size="small" onClick={() => void usersQuery.refetch()}>
                Reintentar
              </Button>
            }
            style={{ marginBottom: 16 }}
          />
        ) : null}

        <Table<UserDto>
          rowKey="id"
          columns={columns}
          dataSource={usersQuery.data?.data ?? []}
          loading={usersQuery.isFetching}
          scroll={{ x: 760 }}
          pagination={{
            current: usersQuery.data?.meta.page ?? page,
            pageSize: usersQuery.data?.meta.pageSize ?? pageSize,
            total: usersQuery.data?.meta.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} ${total === 1 ? 'usuario' : 'usuarios'}`,
            onChange: (nextPage, nextPageSize) => {
              if (nextPageSize !== pageSize) {
                setPageSize(nextPageSize);
                setPage(1);
                return;
              }
              setPage(nextPage);
            },
          }}
        />
      </Card>

      <CreateUserModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <EditUserModal user={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
