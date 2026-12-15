import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import {
  RESPONSE_TEMPLATE_VARIABLES,
  type CreateResponseTemplateInput,
  type ResponseTemplateDto,
  type UpdateResponseTemplateInput,
} from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Form,
  Input,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  type TableProps,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { templatesApi } from '../../shared/api/templates.api';
import { termsApi } from '../../shared/api/terms.api';

const ALL_VALUE = '__all__';

interface TemplateFormValues {
  name: string;
  clientId?: string;
  pqrTypeId?: string;
  subject: string;
  body: string;
  active?: boolean;
}

interface TemplateFormModalProps {
  open: boolean;
  template: ResponseTemplateDto | null;
  onClose(): void;
}

function scopeLabel(template: ResponseTemplateDto): string {
  const parts: string[] = [];
  if (template.clientName) parts.push(template.clientName);
  if (template.pqrTypeName) parts.push(template.pqrTypeName);
  return parts.length > 0 ? parts.join(' · ') : 'Todos los clientes y tipos';
}

function TemplateFormModal({ open, template, onClose }: TemplateFormModalProps) {
  const [form] = Form.useForm<TemplateFormValues>();
  const [error, setError] = useState<string | null>(null);
  const { message } = AntdApp.useApp();
  const queryClient = useQueryClient();

  const clientsQuery = useQuery({
    queryKey: ['terms', 'clients'],
    queryFn: () => termsApi.listClients(),
    enabled: open,
  });
  const typesQuery = useQuery({
    queryKey: ['terms', 'pqr-types'],
    queryFn: () => termsApi.listPqrTypes(),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (template) {
      form.setFieldsValue({
        name: template.name,
        clientId: template.clientId ?? ALL_VALUE,
        pqrTypeId: template.pqrTypeId ?? ALL_VALUE,
        subject: template.subject,
        body: template.body,
        active: template.active,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ clientId: ALL_VALUE, pqrTypeId: ALL_VALUE, active: true });
    }
  }, [open, template, form]);

  const mutation = useMutation({
    mutationFn: (values: TemplateFormValues) => {
      const clientId = !values.clientId || values.clientId === ALL_VALUE ? null : values.clientId;
      const pqrTypeId =
        !values.pqrTypeId || values.pqrTypeId === ALL_VALUE ? null : values.pqrTypeId;

      if (template) {
        const input: UpdateResponseTemplateInput = {
          name: values.name,
          clientId,
          pqrTypeId,
          subject: values.subject,
          body: values.body,
          active: values.active ?? template.active,
        };
        return templatesApi.update(template.id, input);
      }

      const input: CreateResponseTemplateInput = {
        name: values.name,
        clientId,
        pqrTypeId,
        subject: values.subject,
        body: values.body,
        active: true,
      };
      return templatesApi.create(input);
    },
    onSuccess: async () => {
      message.success(
        template ? 'Plantilla actualizada correctamente' : 'Plantilla creada correctamente',
      );
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar la plantilla');
    },
  });

  return (
    <Modal
      title={template ? 'Editar plantilla de respuesta' : 'Nueva plantilla de respuesta'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={template ? 'Guardar cambios' : 'Crear plantilla'}
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={640}
    >
      <Alert
        type="info"
        showIcon
        message="Variables disponibles"
        description={
          <span>
            {RESPONSE_TEMPLATE_VARIABLES.map((variable) => (
              <span key={variable.key} style={{ marginRight: 12 }}>
                <code>{variable.label}</code> {variable.description}
              </span>
            ))}
          </span>
        }
        style={{ marginBottom: 16 }}
      />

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

      <Form<TemplateFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        <Form.Item
          label="Nombre"
          name="name"
          rules={[
            { required: true, message: 'Ingresa el nombre de la plantilla' },
            { min: 3, message: 'El nombre debe tener al menos 3 caracteres' },
            { max: 160, message: 'El nombre no puede superar 160 caracteres' },
          ]}
        >
          <Input placeholder="Por ejemplo Respuesta a petición" autoComplete="off" />
        </Form.Item>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Form.Item label="Cliente" name="clientId" extra="«Todos» aplica a cualquier cliente.">
            <Select
              placeholder="Todos los clientes"
              loading={clientsQuery.isFetching}
              options={[
                { value: ALL_VALUE, label: 'Todos los clientes' },
                ...(clientsQuery.data?.data ?? []).map((client) => ({
                  value: client.id,
                  label: `${client.name} (${client.code})`,
                })),
              ]}
            />
          </Form.Item>

          <Form.Item label="Tipo de PQR" name="pqrTypeId" extra="«Todos» aplica a cualquier tipo.">
            <Select
              placeholder="Todos los tipos"
              loading={typesQuery.isFetching}
              options={[
                { value: ALL_VALUE, label: 'Todos los tipos' },
                ...(typesQuery.data?.data ?? []).map((type) => ({
                  value: type.id,
                  label: `${type.name} (${type.code})`,
                })),
              ]}
            />
          </Form.Item>
        </div>

        <Form.Item
          label="Asunto"
          name="subject"
          rules={[
            { required: true, message: 'Ingresa el asunto de la respuesta' },
            { min: 3, message: 'El asunto debe tener al menos 3 caracteres' },
            { max: 500, message: 'El asunto no puede superar 500 caracteres' },
          ]}
        >
          <Input placeholder="Asunto del correo de respuesta" autoComplete="off" />
        </Form.Item>

        <Form.Item
          label="Texto de la respuesta"
          name="body"
          rules={[
            { required: true, message: 'Ingresa el texto de la respuesta' },
            { max: 20000, message: 'El texto no puede superar 20000 caracteres' },
          ]}
        >
          <Input.TextArea
            rows={8}
            placeholder="Texto base de la respuesta"
            showCount
            maxLength={20000}
          />
        </Form.Item>

        {template ? (
          <Form.Item
            label="Plantilla activa"
            name="active"
            valuePropName="checked"
            extra="Una plantilla inactiva no se ofrece al redactar respuestas."
          >
            <Switch />
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  );
}

export function TemplatesTab() {
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ResponseTemplateDto | null>(null);

  const templatesQuery = useQuery({
    queryKey: ['templates'],
    queryFn: () => templatesApi.list(),
  });

  const templates = useMemo(() => templatesQuery.data?.data ?? [], [templatesQuery.data]);

  const columns: TableProps<ResponseTemplateDto>['columns'] = [
    {
      title: 'Plantilla',
      dataIndex: 'name',
      key: 'name',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{record.name}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>{scopeLabel(record)}</div>
        </div>
      ),
    },
    {
      title: 'Asunto',
      dataIndex: 'subject',
      key: 'subject',
      render: (value: string) => <span style={{ color: '#D7E6E2' }}>{value}</span>,
    },
    {
      title: 'Estado',
      dataIndex: 'active',
      key: 'active',
      width: 120,
      render: (active: boolean) =>
        active ? <Tag color="success">Activa</Tag> : <Tag color="default">Inactiva</Tag>,
    },
    {
      title: <span style={{ paddingLeft: 8 }}>Acciones</span>,
      key: 'actions',
      width: 110,
      align: 'right',
      render: (_, record) => (
        <Tooltip title="Editar plantilla">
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
      <Alert
        type="info"
        showIcon
        message="Textos oficiales pendientes de validación"
        description="Las plantillas se ofrecen al redactar respuestas de casos del cliente/tipo configurado y se rellenan con los datos del caso (radicado, nombre, fechas). Los textos oficiales los define Discol/Jurídico; esta pantalla solo los parametriza."
        style={{ marginBottom: 16 }}
      />

      <div className="admin-toolbar">
        <Typography.Text type="secondary">
          {templates.length} {templates.length === 1 ? 'plantilla' : 'plantillas'}
        </Typography.Text>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          Nueva plantilla
        </Button>
      </div>

      {templatesQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar la lista de plantillas"
          description={
            templatesQuery.error instanceof Error ? templatesQuery.error.message : undefined
          }
          action={
            <Button size="small" onClick={() => void templatesQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Table<ResponseTemplateDto>
        rowKey="id"
        columns={columns}
        dataSource={templates}
        loading={templatesQuery.isFetching}
        scroll={{ x: 820 }}
        locale={{ emptyText: 'No hay plantillas creadas todavía' }}
        pagination={{
          pageSize: 10,
          showSizeChanger: false,
          showTotal: (total) => `${total} ${total === 1 ? 'plantilla' : 'plantillas'}`,
        }}
      />

      <TemplateFormModal
        open={createOpen || editing !== null}
        template={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}
