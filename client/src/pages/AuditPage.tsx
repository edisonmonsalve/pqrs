import { SearchOutlined } from '@ant-design/icons';
import { ROLE_LABELS, type AuditEventDto } from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  type TableProps,
} from 'antd';
import { useState } from 'react';
import { BrandedEmpty } from '../components/BrandedEmpty';
import { auditApi } from '../shared/api/audit.api';
import { formatDateTime } from '../shared/utils/format';

const ENTITY_TYPES = [
  { value: 'case', label: 'Casos' },
  { value: 'user', label: 'Usuarios' },
  { value: 'client', label: 'Clientes' },
  { value: 'pqr_type', label: 'Tipos de PQR' },
  { value: 'sla_rule', label: 'Reglas SLA' },
  { value: 'holiday', label: 'Festivos' },
  { value: 'response_template', label: 'Plantillas' },
  { value: 'classification_params', label: 'Parámetros de clasificación' },
  { value: 'mailbox', label: 'Buzón de correo' },
];

const PAGE_SIZE_OPTIONS = [20, 50, 100];

function JsonBlock({ title, value }: { title: string; value: unknown }) {
  if (value === null || value === undefined) return null;
  return (
    <div style={{ marginBottom: 8 }}>
      <Typography.Text strong style={{ color: '#F0FDF9' }}>
        {title}
      </Typography.Text>
      <pre className="audit-json">{JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

export function AuditPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [actionSearch, setActionSearch] = useState('');
  const [entityType, setEntityType] = useState<string | undefined>(undefined);
  const [includeAutomaticRuns, setIncludeAutomaticRuns] = useState(false);
  const [order, setOrder] = useState<'desc' | 'asc'>('desc');

  const auditQuery = useQuery({
    queryKey: [
      'audit-events',
      page,
      pageSize,
      actionSearch,
      entityType,
      includeAutomaticRuns,
      order,
    ],
    queryFn: () =>
      auditApi.list({
        page,
        pageSize,
        order,
        ...(actionSearch ? { action: actionSearch } : {}),
        ...(includeAutomaticRuns ? {} : { excludeActions: 'EMAIL_INGEST_RUN,ALERTS_GENERATED' }),
        ...(entityType ? { entityType } : {}),
      }),
    placeholderData: keepPreviousData,
  });

  const columns: TableProps<AuditEventDto>['columns'] = [
    {
      title: 'Fecha',
      dataIndex: 'occurredAt',
      key: 'occurredAt',
      width: 190,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: 'Actor',
      key: 'actor',
      width: 220,
      render: (_, record) => (
        <span>
          <span style={{ color: '#F0FDF9', fontWeight: 600 }}>{record.actorName ?? 'Sistema'}</span>{' '}
          {record.actorRole ? <Tag>{ROLE_LABELS[record.actorRole]}</Tag> : <Tag>Automático</Tag>}
        </span>
      ),
    },
    {
      title: 'Acción',
      dataIndex: 'action',
      key: 'action',
      width: 230,
      render: (value: string) => <Tag color="cyan">{value}</Tag>,
    },
    {
      title: 'Entidad',
      key: 'entity',
      render: (_, record) => (
        <span>
          <span style={{ color: '#F0FDF9' }}>{record.entityType}</span>{' '}
          {record.entityId ? (
            <Typography.Text code>{record.entityId.slice(0, 18)}</Typography.Text>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Administración</span>
        <Typography.Title level={2} className="page-title">
          Auditoría
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Registro inmutable de las acciones relevantes (usuarios, casos, catálogos, plazos,
          plantillas y correo). Expande una fila para ver el antes y el después.
        </Typography.Paragraph>
      </div>

      <Card>
        <div className="users-toolbar">
          <Space wrap>
            <Input.Search
              allowClear
              prefix={<SearchOutlined style={{ color: '#8FB3AD' }} />}
              placeholder="Buscar por acción (ej. CASE_CLASSIFIED)"
              style={{ width: 320 }}
              onChange={(event) => {
                if (event.target.value === '' && actionSearch !== '') {
                  setActionSearch('');
                  setPage(1);
                }
              }}
              onSearch={(value) => {
                setActionSearch(value.trim().toUpperCase());
                setPage(1);
              }}
            />
            <Select
              allowClear
              placeholder="Tipo de entidad"
              style={{ width: 220 }}
              value={entityType}
              onChange={(value) => {
                setEntityType(value);
                setPage(1);
              }}
              options={ENTITY_TYPES}
            />
            <Select<'desc' | 'asc'>
              aria-label="Orden cronológico"
              style={{ width: 190 }}
              value={order}
              onChange={(value) => {
                setOrder(value);
                setPage(1);
              }}
              options={[
                { value: 'desc', label: 'Más recientes primero' },
                { value: 'asc', label: 'Más antiguos primero' },
              ]}
            />
            <Checkbox
              checked={includeAutomaticRuns}
              onChange={(event) => {
                setIncludeAutomaticRuns(event.target.checked);
                setPage(1);
              }}
            >
              Incluir corridas automáticas (ingesta y alertas del sistema)
            </Checkbox>
          </Space>
        </div>

        {auditQuery.isError ? (
          <Alert
            type="error"
            showIcon
            message="No se pudo cargar el registro de auditoría"
            description={auditQuery.error instanceof Error ? auditQuery.error.message : undefined}
            action={
              <Button size="small" onClick={() => void auditQuery.refetch()}>
                Reintentar
              </Button>
            }
            style={{ marginBottom: 16 }}
          />
        ) : null}

        <Table<AuditEventDto>
          rowKey="id"
          columns={columns}
          dataSource={auditQuery.data?.data ?? []}
          loading={auditQuery.isFetching}
          scroll={{ x: 860 }}
          locale={{
            emptyText: (
              <BrandedEmpty
                compact
                title="Sin eventos"
                description="Ningún evento coincide con los filtros actuales."
              />
            ),
          }}
          expandable={{
            expandedRowRender: (record) => (
              <div>
                <JsonBlock title="Después" value={record.after} />
                <JsonBlock title="Antes" value={record.before} />
                <Typography.Text type="secondary">
                  Solicitud: {record.requestId ?? '—'} · IP: {record.ip ?? '—'} ·{' '}
                  {record.userAgent ?? ''}
                </Typography.Text>
              </div>
            ),
          }}
          pagination={{
            current: auditQuery.data?.meta.page ?? page,
            pageSize: auditQuery.data?.meta.pageSize ?? pageSize,
            total: auditQuery.data?.meta.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} eventos`,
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
    </div>
  );
}
