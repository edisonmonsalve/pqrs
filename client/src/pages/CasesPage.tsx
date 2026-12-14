import { EyeOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import {
  CASE_RISKS,
  CASE_RISK_LABELS,
  CASE_STATUS_LABELS,
  CASE_STATUSES,
  type CaseDto,
  type CaseRisk,
  type CaseStatus,
} from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Input,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Tooltip,
  Typography,
  type TableProps,
} from 'antd';
import { useState } from 'react';
import { useAuth } from '../app/AuthProvider';
import { CaseDetailDrawer } from '../features/cases/CaseDetailDrawer';
import { CreateCaseModal } from '../features/cases/CreateCaseModal';
import { casesApi } from '../shared/api/cases.api';
import { formatDateTime } from '../shared/utils/format';

const STATUS_COLORS: Record<CaseStatus, string> = {
  RADICADA: 'blue',
  ASIGNADA: 'purple',
  EN_GESTION: 'cyan',
  RESPONDIDA: 'success',
  CERRADA: 'default',
  REABIERTA: 'warning',
};

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const RISK_COLORS: Record<CaseRisk, string> = {
  AT_RISK: 'gold',
  GOAL_BREACHED: 'orange',
  OVERDUE: 'error',
};

function DeadlineCell({ record }: { record: CaseDto }) {
  if (!record.deadlineAt) {
    return <span style={{ color: '#64748B' }}>Sin plazo</span>;
  }

  return (
    <div>
      <div style={record.risk === 'OVERDUE' ? { color: '#DC2626', fontWeight: 600 } : undefined}>
        {formatDateTime(record.deadlineAt)}
        {record.risk ? (
          <Tag color={RISK_COLORS[record.risk]} style={{ marginLeft: 8 }}>
            {CASE_RISK_LABELS[record.risk]}
          </Tag>
        ) : null}
      </div>
      <div style={{ fontSize: 12, color: '#64748B' }}>
        Meta interna: {formatDateTime(record.internalGoalAt)}
      </div>
    </div>
  );
}

export function CasesPage() {
  const { hasPermission } = useAuth();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CaseStatus | undefined>(undefined);
  const [clientId, setClientId] = useState<string | undefined>(undefined);
  const [risk, setRisk] = useState<CaseRisk | undefined>(undefined);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const casesQuery = useQuery({
    queryKey: [
      'cases',
      page,
      pageSize,
      search,
      status,
      clientId,
      risk,
      pendingOnly,
      unassignedOnly,
    ],
    queryFn: () =>
      casesApi.list({
        page,
        pageSize,
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
        ...(clientId ? { clientId } : {}),
        ...(risk ? { risk } : {}),
        ...(pendingOnly ? { classificationStatus: 'PENDING' as const } : {}),
        ...(unassignedOnly ? { unassigned: true } : {}),
      }),
    placeholderData: keepPreviousData,
  });

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: () => casesApi.clients(),
  });

  const pendingCountQuery = useQuery({
    queryKey: ['cases-pending-count'],
    queryFn: () => casesApi.list({ page: 1, pageSize: 1, classificationStatus: 'PENDING' }),
  });
  const unassignedCountQuery = useQuery({
    queryKey: ['cases-unassigned-count'],
    queryFn: () => casesApi.list({ page: 1, pageSize: 1, unassigned: true }),
  });
  const overdueCountQuery = useQuery({
    queryKey: ['cases-overdue-count'],
    queryFn: () => casesApi.list({ page: 1, pageSize: 1, risk: 'OVERDUE' }),
  });

  const columns: TableProps<CaseDto>['columns'] = [
    {
      title: 'Radicado',
      dataIndex: 'radicado',
      key: 'radicado',
      width: 170,
      render: (radicado: string | null, record) => (
        <div>
          <span style={{ fontWeight: 600, color: '#0F172A' }}>{radicado ?? '—'}</span>
          {record.classificationStatus === 'PENDING' ? (
            <Tag color="warning" style={{ marginLeft: 8 }}>
              Por clasificar
            </Tag>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Asunto',
      dataIndex: 'subject',
      key: 'subject',
      render: (subject: string, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#0F172A' }}>{subject}</div>
          <div style={{ fontSize: 13, color: '#475569' }}>
            {record.senderName ? `${record.senderName} · ` : ''}
            {record.senderEmail}
          </div>
        </div>
      ),
    },
    {
      title: 'Cliente / Tipo',
      key: 'clientType',
      width: 190,
      render: (_, record) => (
        <div>
          <div>{record.clientName ?? '—'}</div>
          <div style={{ fontSize: 13, color: '#475569' }}>{record.pqrTypeName ?? '—'}</div>
        </div>
      ),
    },
    {
      title: 'Estado',
      dataIndex: 'status',
      key: 'status',
      width: 150,
      render: (value: CaseStatus) => (
        <Tag color={STATUS_COLORS[value]}>{CASE_STATUS_LABELS[value]}</Tag>
      ),
    },
    {
      title: 'Responsable',
      key: 'assignee',
      width: 190,
      render: (_, record) =>
        record.assigneeName ? (
          <span>{record.assigneeName}</span>
        ) : (
          <span style={{ color: '#B45309' }}>Sin asignar</span>
        ),
    },
    {
      title: 'Recibido',
      dataIndex: 'receivedAt',
      key: 'receivedAt',
      width: 180,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: 'Vencimiento',
      key: 'deadline',
      width: 220,
      render: (_, record) => <DeadlineCell record={record} />,
    },
    {
      title: <span style={{ paddingLeft: 8 }}>Acciones</span>,
      key: 'actions',
      width: 110,
      align: 'right',
      render: (_, record) => (
        <Tooltip title="Ver detalle">
          <Button
            type="text"
            icon={<EyeOutlined />}
            aria-label={`Ver caso ${record.radicado ?? record.id}`}
            onClick={() => setDetailId(record.id)}
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <div>
      <Typography.Title level={2} className="page-title">
        Bandeja de casos
      </Typography.Title>
      <Typography.Paragraph className="page-subtitle">
        Casos ordenados por vencimiento. Los plazos se calculan con las reglas parametrizadas
        vigentes.
      </Typography.Paragraph>

      <div className="stat-strip">
        <Card className="stat-card">
          <Statistic title="Casos (filtro actual)" value={casesQuery.data?.meta.total ?? 0} />
        </Card>
        <Card className="stat-card">
          <Statistic
            title="Por clasificar"
            value={pendingCountQuery.data?.meta.total ?? 0}
            valueStyle={{ color: '#0369A1' }}
          />
        </Card>
        <Card className="stat-card">
          <Statistic
            title="Sin asignar"
            value={unassignedCountQuery.data?.meta.total ?? 0}
            valueStyle={{ color: '#92400E' }}
          />
        </Card>
        <Card className="stat-card">
          <Statistic
            title="Vencidos"
            value={overdueCountQuery.data?.meta.total ?? 0}
            valueStyle={{ color: '#DC2626' }}
          />
        </Card>
      </div>

      <Card>
        <div className="cases-filters">
          <Space wrap>
            <Input.Search
              allowClear
              prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
              placeholder="Buscar por radicado, asunto o peticionario"
              style={{ width: 320 }}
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
            <Select<CaseStatus | undefined>
              allowClear
              placeholder="Estado"
              style={{ width: 170 }}
              value={status}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={CASE_STATUSES.map((value) => ({
                value,
                label: CASE_STATUS_LABELS[value],
              }))}
            />
            <Select
              allowClear
              placeholder="Cliente"
              style={{ width: 190 }}
              value={clientId}
              onChange={(value) => {
                setClientId(value);
                setPage(1);
              }}
              loading={clientsQuery.isFetching}
              options={(clientsQuery.data?.data ?? []).map((client) => ({
                value: client.id,
                label: client.name,
              }))}
            />
            <Select<CaseRisk | undefined>
              allowClear
              placeholder="Riesgo"
              style={{ width: 180 }}
              value={risk}
              onChange={(value) => {
                setRisk(value);
                setPage(1);
              }}
              options={CASE_RISKS.map((value) => ({
                value,
                label: CASE_RISK_LABELS[value],
              }))}
            />
            <Select
              placeholder="Clasificación"
              style={{ width: 170 }}
              value={pendingOnly ? 'PENDING' : undefined}
              onChange={(value) => {
                setPendingOnly(value === 'PENDING');
                setPage(1);
              }}
              options={[{ value: 'PENDING', label: 'Por clasificar' }]}
            />
            <Select
              placeholder="Asignación"
              style={{ width: 160 }}
              value={unassignedOnly ? 'UNASSIGNED' : undefined}
              onChange={(value) => {
                setUnassignedOnly(value === 'UNASSIGNED');
                setPage(1);
              }}
              options={[{ value: 'UNASSIGNED', label: 'Sin asignar' }]}
            />
          </Space>
          {hasPermission('cases:create') ? (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
              Radicar caso
            </Button>
          ) : null}
        </div>

        {casesQuery.isError ? (
          <Alert
            type="error"
            showIcon
            message="No se pudo cargar la bandeja de casos"
            description={casesQuery.error instanceof Error ? casesQuery.error.message : undefined}
            action={
              <Button size="small" onClick={() => void casesQuery.refetch()}>
                Reintentar
              </Button>
            }
            style={{ marginBottom: 16 }}
          />
        ) : null}

        <Table<CaseDto>
          rowKey="id"
          columns={columns}
          dataSource={casesQuery.data?.data ?? []}
          loading={casesQuery.isFetching}
          scroll={{ x: 1200 }}
          pagination={{
            current: casesQuery.data?.meta.page ?? page,
            pageSize: casesQuery.data?.meta.pageSize ?? pageSize,
            total: casesQuery.data?.meta.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (total) => `${total} ${total === 1 ? 'caso' : 'casos'}`,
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

      <CreateCaseModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <CaseDetailDrawer caseId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
