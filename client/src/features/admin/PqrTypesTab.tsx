import { EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { CreatePqrTypeInput, PqrTypeDto, UpdatePqrTypeInput } from '@pqr/shared';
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

interface PqrTypeFormValues {
  code: string;
  name: string;
  description?: string;
  active?: boolean;
}

interface PqrTypeFormModalProps {
  open: boolean;
  pqrType: PqrTypeDto | null;
  onClose(): void;
}

function PqrTypeFormModal({ open, pqrType, onClose }: PqrTypeFormModalProps) {
  const [form] = Form.useForm<PqrTypeFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (pqrType) {
      form.setFieldsValue({
        code: pqrType.code,
        name: pqrType.name,
        description: pqrType.description ?? '',
        active: pqrType.active,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ active: true });
    }
  }, [open, pqrType, form]);

  const mutation = useMutation({
    mutationFn: (values: PqrTypeFormValues) => {
      if (pqrType) {
        const input: UpdatePqrTypeInput = {
          code: values.code,
          name: values.name,
          description: values.description?.trim() ? values.description.trim() : null,
          active: values.active ?? pqrType.active,
        };
        return termsApi.updatePqrType(pqrType.id, input);
      }
      const input: CreatePqrTypeInput = {
        code: values.code,
        name: values.name,
        ...(values.description?.trim() ? { description: values.description.trim() } : {}),
      };
      return termsApi.createPqrType(input);
    },
    onSuccess: async () => {
      message.success(
        pqrType ? 'Tipo de PQR actualizado correctamente' : 'Tipo de PQR creado correctamente',
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['terms'] }),
        queryClient.invalidateQueries({ queryKey: ['pqr-types'] }),
      ]);
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar el tipo de PQR');
    },
  });

  return (
    <Modal
      title={pqrType ? 'Editar tipo de PQR' : 'Nuevo tipo de PQR'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={pqrType ? 'Guardar cambios' : 'Crear tipo'}
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={560}
    >
      <p style={{ marginTop: 0, color: '#94A3B8' }}>
        Clasifica las solicitudes ciudadanas y se usa para asignar plazos por cliente.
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

      <Form<PqrTypeFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: 16 }}>
          <Form.Item
            label="Código"
            name="code"
            extra="Se guarda en mayúsculas."
            rules={[
              { required: true, message: 'Ingresa el código' },
              { min: 2, message: 'Mínimo 2 caracteres' },
              { max: 32, message: 'Máximo 32 caracteres' },
            ]}
          >
            <Input placeholder="PET" autoComplete="off" />
          </Form.Item>

          <Form.Item
            label="Nombre"
            name="name"
            rules={[
              { required: true, message: 'Ingresa el nombre del tipo de PQR' },
              { min: 3, message: 'El nombre debe tener al menos 3 caracteres' },
              { max: 120, message: 'El nombre no puede superar 120 caracteres' },
            ]}
          >
            <Input placeholder="Por ejemplo Petición" autoComplete="off" />
          </Form.Item>
        </div>

        <Form.Item
          label="Descripción"
          name="description"
          rules={[{ max: 1000, message: 'La descripción no puede superar 1000 caracteres' }]}
        >
          <Input.TextArea
            rows={3}
            placeholder="Descripción opcional del tipo de solicitud"
            showCount
            maxLength={1000}
          />
        </Form.Item>

        {pqrType ? (
          <Form.Item
            label="Tipo activo"
            name="active"
            valuePropName="checked"
            extra="Un tipo inactivo no está disponible para nuevos casos, pero conserva su historial."
          >
            <Switch />
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  );
}

export function PqrTypesTab() {
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<PqrTypeDto | null>(null);

  const typesQuery = useQuery({
    queryKey: ['terms', 'pqr-types'],
    queryFn: () => termsApi.listPqrTypes(),
  });

  const types = useMemo(() => typesQuery.data?.data ?? [], [typesQuery.data]);

  const filteredTypes = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return types;
    return types.filter((type) =>
      [type.name, type.code, type.description ?? ''].some((value) =>
        value.toLowerCase().includes(term),
      ),
    );
  }, [types, search]);

  const columns: TableProps<PqrTypeDto>['columns'] = [
    {
      title: 'Tipo de PQR',
      dataIndex: 'name',
      key: 'name',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{record.name}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>
            {record.description ?? 'Sin descripción'}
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
        <Tooltip title="Editar tipo de PQR">
          <Button
            type="text"
            icon={<EditOutlined />}
            aria-label={`Editar ${record.name}`}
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
          placeholder="Buscar tipo por nombre o código"
          style={{ maxWidth: 360 }}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          Nuevo tipo de PQR
        </Button>
      </div>

      {typesQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar la lista de tipos de PQR"
          description={typesQuery.error instanceof Error ? typesQuery.error.message : undefined}
          action={
            <Button size="small" onClick={() => void typesQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Table<PqrTypeDto>
        rowKey="id"
        columns={columns}
        dataSource={filteredTypes}
        loading={typesQuery.isFetching}
        scroll={{ x: 720 }}
        pagination={{
          pageSize: 10,
          showSizeChanger: false,
          showTotal: (total) => `${total} ${total === 1 ? 'tipo' : 'tipos'}`,
        }}
      />

      <PqrTypeFormModal
        open={createOpen || editing !== null}
        pqrType={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}
