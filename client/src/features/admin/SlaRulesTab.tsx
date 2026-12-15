import { EditOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import type { CreateSlaRuleInput, SlaRuleDto, UpdateSlaRuleInput } from '@pqr/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  Tooltip,
  type TableProps,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../../shared/api/http';
import { termsApi } from '../../shared/api/terms.api';
import { formatCalendarDate, isCalendarDate } from './date-utils';

interface SlaRuleFormValues {
  clientId: string;
  pqrTypeId: string;
  businessDays: number;
  internalGoalDays: number;
  validFrom: string;
  validTo?: string;
  active?: boolean;
}

interface SlaRuleFormModalProps {
  open: boolean;
  rule: SlaRuleDto | null;
  onClose(): void;
}

function SlaRuleFormModal({ open, rule, onClose }: SlaRuleFormModalProps) {
  const [form] = Form.useForm<SlaRuleFormValues>();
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
    if (rule) {
      form.setFieldsValue({
        clientId: rule.clientId,
        pqrTypeId: rule.pqrTypeId,
        businessDays: rule.businessDays,
        internalGoalDays: rule.internalGoalDays,
        validFrom: rule.validFrom,
        validTo: rule.validTo ?? undefined,
        active: rule.active,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({ internalGoalDays: 2, active: true });
    }
  }, [open, rule, form]);

  const mutation = useMutation({
    mutationFn: (values: SlaRuleFormValues) => {
      if (rule) {
        const input: UpdateSlaRuleInput = {
          businessDays: values.businessDays,
          internalGoalDays: values.internalGoalDays,
          validFrom: values.validFrom,
          validTo: values.validTo ? values.validTo : null,
          active: values.active ?? rule.active,
        };
        return termsApi.updateSlaRule(rule.id, input);
      }
      const input: CreateSlaRuleInput = {
        clientId: values.clientId,
        pqrTypeId: values.pqrTypeId,
        businessDays: values.businessDays,
        internalGoalDays: values.internalGoalDays,
        validFrom: values.validFrom,
        validTo: values.validTo ? values.validTo : null,
        active: true,
      };
      return termsApi.createSlaRule(input);
    },
    onSuccess: async () => {
      message.success(
        rule ? 'Regla SLA actualizada correctamente' : 'Regla SLA creada correctamente',
      );
      await queryClient.invalidateQueries({ queryKey: ['terms'] });
      onClose();
    },
    onError: (caught) => {
      setError(caught instanceof ApiError ? caught.message : 'No se pudo guardar la regla SLA');
    },
  });

  const clientOptions = (clientsQuery.data?.data ?? []).map((client) => ({
    value: client.id,
    label: `${client.name} (${client.code})${client.active ? '' : ' — Inactivo'}`,
    disabled: !client.active,
  }));
  const typeOptions = (typesQuery.data?.data ?? []).map((type) => ({
    value: type.id,
    label: `${type.name} (${type.code})${type.active ? '' : ' — Inactivo'}`,
    disabled: !type.active,
  }));

  return (
    <Modal
      title={rule ? 'Editar regla SLA' : 'Nueva regla SLA'}
      open={open}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText={rule ? 'Guardar cambios' : 'Crear regla'}
      cancelText="Cancelar"
      confirmLoading={mutation.isPending}
      width={600}
    >
      {rule ? (
        <p style={{ marginTop: 0, color: '#94A3B8' }}>
          {rule.clientName} ({rule.clientCode}) · {rule.pqrTypeName} ({rule.pqrTypeCode})
          <br />
          Para reemplazar una regla vigente, ajusta su vigencia o desactívala antes de crear una
          nueva.
        </p>
      ) : (
        <p style={{ marginTop: 0, color: '#94A3B8' }}>
          Define el plazo legal y la meta interna para un cliente y tipo de PQR. Las reglas activas
          de la misma combinación no pueden superponerse en vigencia.
        </p>
      )}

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

      <Form<SlaRuleFormValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        onFinish={(values) => mutation.mutate(values)}
      >
        {!rule ? (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            <Form.Item
              label="Cliente"
              name="clientId"
              rules={[{ required: true, message: 'Selecciona el cliente' }]}
            >
              <Select
                placeholder="Selecciona el cliente"
                loading={clientsQuery.isFetching}
                options={clientOptions}
              />
            </Form.Item>

            <Form.Item
              label="Tipo de PQR"
              name="pqrTypeId"
              rules={[{ required: true, message: 'Selecciona el tipo de PQR' }]}
            >
              <Select
                placeholder="Selecciona el tipo"
                loading={typesQuery.isFetching}
                options={typeOptions}
              />
            </Form.Item>
          </div>
        ) : null}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Form.Item
            label="Plazo legal (días hábiles)"
            name="businessDays"
            rules={[
              { required: true, message: 'Ingresa el plazo legal' },
              {
                validator: (_, value) => {
                  if (value === undefined || value === null) return Promise.resolve();
                  if (value < 1 || value > 365) {
                    return Promise.reject(new Error('Debe estar entre 1 y 365 días'));
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <InputNumber min={1} max={365} precision={0} style={{ width: '100%' }} />
          </Form.Item>

          <Form.Item
            label="Meta interna (días hábiles antes del vencimiento)"
            name="internalGoalDays"
            dependencies={['businessDays']}
            rules={[
              { required: true, message: 'Ingresa la meta interna' },
              ({ getFieldValue }) => ({
                validator: (_, value) => {
                  if (value === undefined || value === null) return Promise.resolve();
                  if (value < 0 || value > 364) {
                    return Promise.reject(new Error('Debe estar entre 0 y 364 días'));
                  }
                  const businessDays = Number(getFieldValue('businessDays'));
                  if (Number.isFinite(businessDays) && value >= businessDays) {
                    return Promise.reject(
                      new Error('Debe ser menor que el plazo legal en días hábiles'),
                    );
                  }
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <InputNumber min={0} max={364} precision={0} style={{ width: '100%' }} />
          </Form.Item>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <Form.Item
            label="Vigente desde"
            name="validFrom"
            rules={[
              { required: true, message: 'Selecciona la fecha de inicio' },
              {
                validator: (_, value) => {
                  if (!value) return Promise.resolve();
                  return isCalendarDate(value)
                    ? Promise.resolve()
                    : Promise.reject(new Error('Ingresa una fecha válida (AAAA-MM-DD)'));
                },
              },
            ]}
          >
            <Input type="date" />
          </Form.Item>

          <Form.Item
            label="Vigente hasta"
            name="validTo"
            dependencies={['validFrom']}
            extra="Opcional. Déjalo vacío si la regla no tiene fecha de fin."
            rules={[
              ({ getFieldValue }) => ({
                validator: (_, value) => {
                  if (!value) return Promise.resolve();
                  if (!isCalendarDate(value)) {
                    return Promise.reject(new Error('Ingresa una fecha válida (AAAA-MM-DD)'));
                  }
                  const validFrom = getFieldValue('validFrom') as string | undefined;
                  if (validFrom && value < validFrom) {
                    return Promise.reject(
                      new Error('La vigencia no puede terminar antes de iniciar'),
                    );
                  }
                  return Promise.resolve();
                },
              }),
            ]}
          >
            <Input type="date" />
          </Form.Item>
        </div>

        {rule ? (
          <Form.Item
            label="Regla activa"
            name="active"
            valuePropName="checked"
            extra="Solo las reglas activas se usan para calcular plazos de casos nuevos."
          >
            <Switch />
          </Form.Item>
        ) : null}
      </Form>
    </Modal>
  );
}

export function SlaRulesTab() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<SlaRuleDto | null>(null);

  const rulesQuery = useQuery({
    queryKey: ['terms', 'sla-rules'],
    queryFn: () => termsApi.listSlaRules(),
  });

  const rules = useMemo(() => rulesQuery.data?.data ?? [], [rulesQuery.data]);

  const filteredRules = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rules.filter((rule) => {
      if (statusFilter === 'active' && !rule.active) return false;
      if (statusFilter === 'inactive' && rule.active) return false;
      if (!term) return true;
      return [rule.clientName, rule.clientCode, rule.pqrTypeName, rule.pqrTypeCode].some((value) =>
        value.toLowerCase().includes(term),
      );
    });
  }, [rules, search, statusFilter]);

  const columns: TableProps<SlaRuleDto>['columns'] = [
    {
      title: 'Cliente',
      dataIndex: 'clientName',
      key: 'clientName',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{record.clientName}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>{record.clientCode}</div>
        </div>
      ),
    },
    {
      title: 'Tipo de PQR',
      dataIndex: 'pqrTypeName',
      key: 'pqrTypeName',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{record.pqrTypeName}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>{record.pqrTypeCode}</div>
        </div>
      ),
    },
    {
      title: 'Plazo legal',
      dataIndex: 'businessDays',
      key: 'businessDays',
      width: 150,
      render: (days: number) => (
        <span>
          <strong style={{ color: '#F0FDF9' }}>{days}</strong> días hábiles
        </span>
      ),
    },
    {
      title: 'Meta interna',
      dataIndex: 'internalGoalDays',
      key: 'internalGoalDays',
      width: 170,
      render: (days: number) => (
        <div>
          <div>
            <strong style={{ color: '#F0FDF9' }}>{days}</strong>{' '}
            {days === 1 ? 'día hábil' : 'días hábiles'}
          </div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>antes del vencimiento</div>
        </div>
      ),
    },
    {
      title: 'Vigencia',
      key: 'validity',
      width: 220,
      render: (_, record) => (
        <div>
          <div>{formatCalendarDate(record.validFrom)}</div>
          <div style={{ fontSize: 13, color: '#8FB3AD' }}>
            {record.validTo ? `Hasta ${formatCalendarDate(record.validTo)}` : 'Sin fecha de fin'}
          </div>
        </div>
      ),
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
        <Tooltip title="Editar regla SLA">
          <Button
            type="text"
            icon={<EditOutlined />}
            aria-label={`Editar regla de ${record.clientName} y ${record.pqrTypeName}`}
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
        message="Cálculo provisional de plazos"
        description="El plazo legal se cuenta en días hábiles desde la recepción del caso, excluyendo sábados, domingos y festivos registrados. La meta interna se calcula como la fecha límite menos los días hábiles configurados (RN-02). Los cambios aplican a casos nuevos."
        style={{ marginBottom: 16 }}
      />

      <div className="admin-toolbar">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <Input.Search
            allowClear
            prefix={<SearchOutlined style={{ color: '#8FB3AD' }} />}
            placeholder="Buscar por cliente o tipo"
            style={{ width: 300 }}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select
            aria-label="Filtrar reglas por estado"
            value={statusFilter}
            onChange={setStatusFilter}
            style={{ width: 160 }}
            options={[
              { value: 'all', label: 'Todos los estados' },
              { value: 'active', label: 'Solo activas' },
              { value: 'inactive', label: 'Solo inactivas' },
            ]}
          />
        </div>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
          Nueva regla SLA
        </Button>
      </div>

      {rulesQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar la lista de reglas SLA"
          description={rulesQuery.error instanceof Error ? rulesQuery.error.message : undefined}
          action={
            <Button size="small" onClick={() => void rulesQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      <Table<SlaRuleDto>
        rowKey="id"
        columns={columns}
        dataSource={filteredRules}
        loading={rulesQuery.isFetching}
        scroll={{ x: 1080 }}
        pagination={{
          pageSize: 10,
          showSizeChanger: false,
          showTotal: (total) => `${total} ${total === 1 ? 'regla' : 'reglas'}`,
        }}
      />

      <SlaRuleFormModal
        open={createOpen || editing !== null}
        rule={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
      />
    </div>
  );
}
