import { EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { ClientDto, CreateClientInput, UpdateClientInput } from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Form,
  Input,
  Modal,
  Switch,
  Table,
  Tag,
  Tooltip,
  type TableProps,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { termsApi } from '../../shared/api/terms.api';

const DEFAULT_RADICADO_FORMAT = '{prefix}-{year}-{seq:6}';

interface ClientFormValues {
  name: string;
  code: string;
  radicadoFormat: string;
  active?: boolean;
}

interface ClientFormModalProps {
  open: boolean;
  client: ClientDto | null;
  onClose(): void;
}

function ClientFormModal({ open, client, onClose }: ClientFormModalProps) {
  const [form] = Form.useForm<ClientFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (client) {
      form.setFieldsValue({
        name: client.name,
        code: client.code,
        radicadoFormat: client.radicadoFormat,
        active: client.active,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ radicadoFormat: DEFAULT_RADICADO_FORMAT, active: true });
    }
  }, [open, client, form]);

  const mutation = useMutation({
    mutationFn: (values: ClientFormValues) => {
      if (client) {
        const input: UpdateClientInput = {
          name: values.name,
          code: values.code,
          radicadoFormat: values.radicadoFormat,
          active: values.active ?? client.active,
        };
        return termsApi.updateClient(client.id, input);
      }
      const input: CreateClientInput = {
        name: values.name,
        code: values.code,
        ...(values.radicadoFormat ? { radicadoFormat: values.radicadoFormat } : {}),
      };
      return termsApi.createClient(input);
    },
    onSuccess: async () => {
      message.success(
        client ? 'Cliente actualizado correctamente' : 'Cliente creado correctamente',
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['terms'] }),
        queryClient.invalidateQueries({ queryKey: ['clients'] }),
      ]);
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar el cliente');
    },
  });

  return (
    <Modal
      title={client ? 'Editar cliente' : 'Nuevo cliente'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={client ? 'Guardar cambios' : 'Crear cliente'}
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={560}
    >
      <p style={{ marginTop: 0, color: '#94A3B8' }}>
        El código identifica al cliente en los radicados y referencias del sistema.
      </p>

      {error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          closable
          onClose={() => setError(null)}
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Form<ClientFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <Form.Item
          label="Nombre"
          name="name"
          rules={[
            { required: true, message: 'Ingresa el nombre del cliente' },
            { min: 3, message: 'El nombre debe tener al menos 3 caracteres' },
            { max: 120, message: 'El nombre no puede superar 120 caracteres' },
          ]}
        >
          <Input placeholder="Nombre del cliente" autoComplete="off" />
        </Form.Item>

        <Form.Item
          label="Código"
          name="code"
          extra="Máximo 12 caracteres; se guarda en mayúsculas."
          rules={[
            { required: true, message: 'Ingresa el código del cliente' },
            { min: 2, message: 'El código debe tener al menos 2 caracteres' },
            { max: 12, message: 'El código no puede superar 12 caracteres' },
          ]}
        >
          <Input placeholder="Por ejemplo ACU" autoComplete="off" />
        </Form.Item>

        <Form.Item
          label="Formato de radicado"
          name="radicadoFormat"
          extra="Variables: {prefix} (código), {year} (año) y {seq:6} (consecutivo con ceros). Ejemplo: ACU-2026-000042."
          rules={[
            { required: true, message: 'Ingresa el formato de radicado' },
            { max: 64, message: 'El formato no puede superar 64 caracteres' },
          ]}
        >
          <Input placeholder={DEFAULT_RADICADO_FORMAT} autoComplete="off" />
        </Form.Item>

        {client ? (
          <Form.Item
            label="Cliente activo"
            name="active"
            valuePropName="checked"
            extra="Un cliente inactivo no está disponible para nuevos casos, pero conserva su historial."
          >
            <Switch />
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  );
}

export function ClientsTab() {
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ClientDto | null>(null);

  const clientsQuery = useQuery({
    queryKey: ['terms', 'clients'],
    queryFn: () => termsApi.listClients(),
  });

  const clients = useMemo(() => clientsQuery.data?.data ?? [], [clientsQuery.data]);

  const filteredClients = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return clients;
    return clients.filter((client) =>
      [client.name, client.code, client.radicadoFormat].some((value) =>
        value.toLowerCase().includes(term),
      ),
    );
  }, [clients, search]);

  const columns: TableProps<ClientDto>['columns'] = [
    {
      title: 'Cliente',
      dataIndex: 'name',
      key: 'name',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{record.name}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>
            Formato: <code>{record.radicadoFormat}</code>
          </div>
        </div>
      ),
    },
    {
      title: 'Código',
      dataIndex: 'code',
      key: 'code',
      width: 140,
      render: (code: string) => <Tag color="cyan">{code}</Tag>,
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
      title: <span style={{ paddingLeft: 8 }}>Acciones</span>,
      key: 'actions',
      width: 110,
      align: 'right',
      render: (_, record) => (
        <Tooltip title="Editar cliente">
          <Button
            type="text"
            icon={<EditOutlined />}
            aria-label={`Editar a ${record.name}`}
            onClick={() => setEditing(record)}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <div>
      <div className="admin-toolbar">
        <Input.Search
          allowClear
          prefix={<SearchOutlined style={{ color: '#8FB3AD' }} />}
          placeholder="Buscar cliente por nombre o código"
          style={{ maxWidth: 360 }}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          Nuevo cliente
        </Button>
      </div>

      {clientsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar la lista de clientes"
          description={clientsQuery.error instanceof Error ? clientsQuery.error.message : undefined}
          action={
            <Button size="small" onClick={() => void clientsQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Table<ClientDto>
        rowKey="id"
        columns={columns}
        dataSource={filteredClients}
        loading={clientsQuery.isFetching}
        scroll={{ x: 720 }}
        pagination={{
          pageSize: 10,
          showSizeChanger: false,
          showTotal: (total) => `${total} ${total === 1 ? 'cliente' : 'clientes'}`,
        }}
      />

      <ClientFormModal
        open={createOpen || editing !== null}
        client={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}
