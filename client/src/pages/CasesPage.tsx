import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  InboxOutlined,
  PlusOutlined,
  SearchOutlined,
  UserSwitchOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import {
  CASE_RISKS,
  CASE_RISK_LABELS,
  CASE_STATUS_LABELS,
  CASE_STATUSES,
  isOpenStatus,
  type CaseDto,
  type CaseRisk,
  type CaseStatus,
} from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Button, Input, Select, Skeleton, Space, Tag, Typography } from 'antd';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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

const RISK_COLORS: Record<CaseRisk, string> = {
  AT_RISK: 'gold',
  GOAL_BREACHED: 'orange',
  OVERDUE: 'error',
};

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

function deadlineProgress(record: CaseDto): number | null {
  if (!record.deadlineAt || !isOpenStatus(record.status)) return null;
  const received = new Date(record.receivedAt).getTime();
  const deadline = new Date(record.deadlineAt).getTime();
  if (deadline <= received) return 100;
  const elapsed = Date.now() - received;
  return Math.min(100, Math.max(0, Math.round((elapsed / (deadline - received)) * 100)));
}

function riskClass(record: CaseDto): string {
  if (record.risk === 'OVERDUE') return 'case-card--overdue';
  if (record.risk === 'GOAL_BREACHED') return 'case-card--goal';
  if (record.risk === 'AT_RISK') return 'case-card--risk';
  return 'case-card--ok';
}

function initials(name: string | null): string {
  if (!name) return '?';
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

interface CaseCardProps {
  record: CaseDto;
  onOpen(): void;
}

function CaseCard({ record, onOpen }: CaseCardProps) {
  const progress = deadlineProgress(record);

  return (
    <article className={`case-card ${riskClass(record)}`}>
      <span className="case-card__rail" aria-hidden="true" />
      <div className="case-card__main">
        <div className="case-card__top">
          <span className="case-card__radicado">{record.radicado ?? 'Sin radicar'}</span>
          {record.classificationStatus === 'PENDING' ? (
            <Tag color="warning">Por clasificar</Tag>
          ) : null}
          <Tag color={STATUS_COLORS[record.status]}>{CASE_STATUS_LABELS[record.status]}</Tag>
          {record.risk ? (
            <Tag color={RISK_COLORS[record.risk]}>{CASE_RISK_LABELS[record.risk]}</Tag>
          ) : null}
        </div>
        <Button
          type="link"
          className="case-card__subject-btn"
          title={record.subject}
          onClick={onOpen}
        >
          {record.subject}
        </Button>
        <div className="case-card__sender">
          {record.senderName ? `${record.senderName} · ` : ''}
          {record.senderEmail}
        </div>
        <div className="case-card__chips">
          <span className="case-card__chip">{record.clientName ?? 'Sin cliente'}</span>
          <span className="case-card__chip">{record.pqrTypeName ?? 'Sin tipo'}</span>
          <span className="case-card__chip">Recibido: {formatDateTime(record.receivedAt)}</span>
        </div>
      </div>

      <div className="case-card__side">
        {record.deadlineAt ? (
          <>
            <div className="case-card__meta">
              <ClockCircleOutlined style={{ marginRight: 6 }} />
              Vence {formatDateTime(record.deadlineAt)}
            </div>
            {progress !== null ? (
              <>
                <div
                  className="case-card__progress"
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Avance del plazo"
                >
                  <div className="case-card__progress-bar" style={{ width: `${progress}%` }} />
                </div>
                <div className="case-card__meta">
                  {progress}% del plazo · Meta interna {formatDateTime(record.internalGoalAt)}
                </div>
              </>
            ) : (
              <div className="case-card__meta">
                Meta interna {formatDateTime(record.internalGoalAt)}
              </div>
            )}
          </>
        ) : (
          <div className="case-card__meta">Sin plazo calculado</div>
        )}

        <div className="case-card__meta">
          {record.assigneeName ? (
            <>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 24,
                  height: 24,
                  borderRadius: 999,
                  background: '#0F766E',
                  color: '#FFFFFF',
                  fontSize: 11,
                  fontWeight: 700,
                  marginRight: 6,
                }}
              >
                {initials(record.assigneeName)}
              </span>
              {record.assigneeName}
            </>
          ) : (
            <span style={{ color: '#CBD5E1', fontWeight: 600 }}>Sin asignar</span>
          )}
        </div>

        <Button
          type="primary"
          onClick={onOpen}
          aria-label={`Ver caso ${record.radicado ?? record.id}`}
        >
          Ver detalle <ArrowRightOutlined />
        </Button>
      </div>
    </article>
  );
}

export function CasesPage() {
  const { hasPermission } = useAuth();
  // Enlaces profundos desde el tablero: ?risk=OVERDUE · ?classificationStatus=PENDING
  const [searchParams] = useSearchParams();
  const initialRisk = searchParams.get('risk');
  const validInitialRisk =
    initialRisk === 'AT_RISK' || initialRisk === 'GOAL_BREACHED' || initialRisk === 'OVERDUE'
      ? initialRisk
      : undefined;
  const initialPendingOnly = searchParams.get('classificationStatus') === 'PENDING';

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CaseStatus | undefined>(undefined);
  const [clientId, setClientId] = useState<string | undefined>(undefined);
  const [risk, setRisk] = useState<CaseRisk | undefined>(validInitialRisk);
  const [pendingOnly, setPendingOnly] = useState(initialPendingOnly);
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

  const total = casesQuery.data?.meta.total ?? 0;
  const totalPages = casesQuery.data?.meta.totalPages ?? 1;
  const currentPage = casesQuery.data?.meta.page ?? page;

  const clearFilters = () => {
    setSearch('');
    setStatus(undefined);
    setClientId(undefined);
    setRisk(undefined);
    setPendingOnly(false);
    setUnassignedOnly(false);
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search || status || clientId || risk || pendingOnly || unassignedOnly,
  );
  const selectedClientName = (clientsQuery.data?.data ?? []).find(
    (client) => client.id === clientId,
  )?.name;

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Operación · Bandeja</span>
        <Typography.Title level={2} className="page-title">
          Bandeja de casos
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Casos ordenados por vencimiento, con el avance del plazo visible en cada tarjeta.
        </Typography.Paragraph>
      </div>

      <div className="stat-strip">
        <button
          type="button"
          className="kpi-tile kpi-tile--aqua"
          onClick={clearFilters}
          aria-label="Ver todos los casos (limpiar filtros)"
        >
          <span className="kpi-tile__icon" aria-hidden="true">
            <InboxOutlined />
          </span>
          <span className="kpi-tile__body">
            <span className="kpi-tile__value">{total}</span>
            <span className="kpi-tile__label">Casos</span>
            <span className="kpi-tile__hint">filtro actual · clic para limpiar</span>
          </span>
        </button>

        <button
          type="button"
          className={`kpi-tile kpi-tile--cyan${pendingOnly ? ' is-active' : ''}`}
          aria-pressed={pendingOnly}
          onClick={() => {
            setPendingOnly((value) => !value);
            setPage(1);
          }}
        >
          <span className="kpi-tile__icon" aria-hidden="true">
            <ClockCircleOutlined />
          </span>
          <span className="kpi-tile__body">
            <span className="kpi-tile__value">{pendingCountQuery.data?.meta.total ?? 0}</span>
            <span className="kpi-tile__label">Por clasificar</span>
            <span className="kpi-tile__hint">requieren cliente y tipo</span>
          </span>
        </button>

        <button
          type="button"
          className={`kpi-tile kpi-tile--amber${unassignedOnly ? ' is-active' : ''}`}
          aria-pressed={unassignedOnly}
          onClick={() => {
            setUnassignedOnly((value) => !value);
            setPage(1);
          }}
        >
          <span className="kpi-tile__icon" aria-hidden="true">
            <UserSwitchOutlined />
          </span>
          <span className="kpi-tile__body">
            <span className="kpi-tile__value">{unassignedCountQuery.data?.meta.total ?? 0}</span>
            <span className="kpi-tile__label">Sin asignar</span>
            <span className="kpi-tile__hint">esperando responsable</span>
          </span>
        </button>

        <button
          type="button"
          className={`kpi-tile kpi-tile--red${risk === 'OVERDUE' ? ' is-active' : ''}`}
          aria-pressed={risk === 'OVERDUE'}
          onClick={() => {
            setRisk(risk === 'OVERDUE' ? undefined : 'OVERDUE');
            setPage(1);
          }}
        >
          <span className="kpi-tile__icon" aria-hidden="true">
            <WarningOutlined />
          </span>
          <span className="kpi-tile__body">
            <span className="kpi-tile__value">{overdueCountQuery.data?.meta.total ?? 0}</span>
            <span className="kpi-tile__label">Vencidos</span>
            <span className="kpi-tile__hint">fuera del plazo legal</span>
          </span>
        </button>
      </div>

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

      {hasActiveFilters ? (
        <div className="active-filters" aria-label="Filtros activos">
          <span style={{ color: '#8FB3AD', fontSize: 14 }}>Filtros:</span>
          {search ? (
            <Tag
              closable
              onClose={() => {
                setSearch('');
                setPage(1);
              }}
            >
              {`“${search}”`}
            </Tag>
          ) : null}
          {status ? (
            <Tag
              closable
              onClose={() => {
                setStatus(undefined);
                setPage(1);
              }}
            >
              {CASE_STATUS_LABELS[status]}
            </Tag>
          ) : null}
          {clientId ? (
            <Tag
              closable
              onClose={() => {
                setClientId(undefined);
                setPage(1);
              }}
            >
              {selectedClientName ?? 'Cliente'}
            </Tag>
          ) : null}
          {risk ? (
            <Tag
              closable
              onClose={() => {
                setRisk(undefined);
                setPage(1);
              }}
            >
              {CASE_RISK_LABELS[risk]}
            </Tag>
          ) : null}
          {pendingOnly ? (
            <Tag
              closable
              onClose={() => {
                setPendingOnly(false);
                setPage(1);
              }}
            >
              Por clasificar
            </Tag>
          ) : null}
          {unassignedOnly ? (
            <Tag
              closable
              onClose={() => {
                setUnassignedOnly(false);
                setPage(1);
              }}
            >
              Sin asignar
            </Tag>
          ) : null}
          <Button type="link" size="small" onClick={clearFilters}>
            Limpiar todo
          </Button>
        </div>
      ) : null}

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

      {casesQuery.isFetching && !casesQuery.data ? (
        <div aria-busy="true" aria-label="Cargando casos">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="case-skeleton">
              <Skeleton active paragraph={{ rows: 3 }} />
            </div>
          ))}
        </div>
      ) : (casesQuery.data?.data ?? []).length === 0 ? (
        <div className="empty-state">
          <InboxOutlined className="empty-state__icon" aria-hidden="true" />
          <Typography.Title level={4} style={{ margin: '12px 0 6px' }}>
            Sin casos por aquí
          </Typography.Title>
          <Typography.Text type="secondary">
            Ningún caso coincide con los filtros actuales.
          </Typography.Text>
          {hasActiveFilters ? (
            <div style={{ marginTop: 14 }}>
              <Button onClick={clearFilters}>Limpiar filtros</Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div style={{ opacity: casesQuery.isFetching ? 0.6 : 1 }}>
          {(casesQuery.data?.data ?? []).map((record) => (
            <CaseCard key={record.id} record={record} onOpen={() => setDetailId(record.id)} />
          ))}
        </div>
      )}

      <div className="cases-pager">
        <Space>
          <Button disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
            Anterior
          </Button>
          <Button disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}>
            Siguiente
          </Button>
          <span style={{ color: '#94A3B8' }} aria-live="polite">
            Página {currentPage} de {totalPages} · {total} {total === 1 ? 'caso' : 'casos'}
          </span>
        </Space>
        <Space>
          <span style={{ color: '#94A3B8' }}>Por página</span>
          <Select
            value={pageSize}
            onChange={(value) => {
              setPageSize(value);
              setPage(1);
            }}
            options={PAGE_SIZE_OPTIONS.map((value) => ({
              value,
              label: String(value),
            }))}
            style={{ width: 90 }}
          />
        </Space>
      </div>

      <CreateCaseModal open={createOpen} onClose={() => setCreateOpen(false)} />
      <CaseDetailDrawer caseId={detailId} onClose={() => setDetailId(null)} />
    </div>
  );
}
