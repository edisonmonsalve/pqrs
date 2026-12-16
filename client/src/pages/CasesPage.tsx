import {
  AppstoreOutlined,
  ArrowRightOutlined,
  ClockCircleOutlined,
  InboxOutlined,
  MailOutlined,
  MessageOutlined,
  PlusOutlined,
  SearchOutlined,
  UnorderedListOutlined,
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
  type CaseThreadSummaryDto,
} from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Avatar,
  Button,
  DatePicker,
  Input,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
  type TableProps,
} from 'antd';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../app/AuthProvider';
import { CaseDetailDrawer } from '../features/cases/CaseDetailDrawer';
import { CreateCaseModal } from '../features/cases/CreateCaseModal';
import { BrandedEmpty } from '../components/BrandedEmpty';
import {
  CLIENT_LOGO_SOURCES,
  ClientBrand,
  ClientBrandIcon,
  clientBrandKeyFor,
} from '../features/cases/ClientBrand';
import { casesApi } from '../shared/api/cases.api';
import { deadlineCountdown, formatDateTime, formatRelativeTime } from '../shared/utils/format';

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

function newEmailLabel(count: number): string {
  return count === 1 ? '1 correo nuevo' : `${count} correos nuevos`;
}

function messageCountLabel(count: number): string {
  return count === 1 ? '1 mensaje' : `${count} mensajes`;
}

function lastActivityLabel(thread: CaseThreadSummaryDto): string | null {
  if (!thread.lastMessageAt) return null;
  const prefix =
    thread.lastMessageDirection === 'OUTBOUND' ? 'Respuesta enviada' : 'Correo recibido';
  return `${prefix} ${formatRelativeTime(thread.lastMessageAt)}`;
}

/** Badge contextual de correos nuevos en el hilo (ADR-038), distinto de «Nuevo». */
function NewEmailBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="case-card__new-email-badge"
      role="status"
      aria-atomic="true"
      title={`${newEmailLabel(count)} desde tu última lectura`}
    >
      <MailOutlined aria-hidden="true" />
      {newEmailLabel(count)}
    </span>
  );
}

/** Chip de conteo del hilo + última actividad, compartido por tarjeta y tabla. */
function ThreadMetaChips({ thread }: { thread?: CaseThreadSummaryDto }) {
  if (!thread || thread.messageCount <= 0) return null;
  const activity = lastActivityLabel(thread);
  return (
    <>
      <span
        className="case-card__chip case-card__chip--thread"
        title={`${thread.emailCount} entrante(s) · ${thread.sentResponseCount} respuesta(s) enviada(s)`}
      >
        <MessageOutlined aria-hidden="true" />
        {messageCountLabel(thread.messageCount)}
      </span>
      {activity ? (
        <span
          className="case-card__chip case-card__chip--activity"
          title={thread.lastMessageAt ? formatDateTime(thread.lastMessageAt) : undefined}
        >
          <ClockCircleOutlined aria-hidden="true" />
          {activity}
        </span>
      ) : null}
    </>
  );
}

interface CaseCardProps {
  record: CaseDto;
  onOpen(): void;
}

/** Anillo de avance del plazo (ADR-037): porcentaje legible sin leer la barra. */
function DeadlineRing({ progress, overdue }: { progress: number; overdue: boolean }) {
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      className="case-card__ring"
      width="56"
      height="56"
      viewBox="0 0 56 56"
      role="img"
      aria-label={`${progress}% del plazo`}
    >
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        strokeWidth="5"
        className="case-card__ring-track"
      />
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={
          circumference - (circumference * Math.min(100, Math.max(0, progress))) / 100
        }
        transform="rotate(-90 28 28)"
        className={`case-card__ring-bar${overdue ? ' case-card__ring-bar--overdue' : ''}`}
      />
      <text x="28" y="31.5" textAnchor="middle" className="case-card__ring-text">
        {progress}%
      </text>
    </svg>
  );
}

function CaseCard({ record, onOpen }: CaseCardProps) {
  const progress = deadlineProgress(record);
  const countdown = deadlineCountdown(record.deadlineAt);
  const originLabel =
    record.origin === 'EMAIL' ? 'Correo' : record.origin === 'MANUAL' ? 'Manual' : 'Migrado';
  const brandKey = clientBrandKeyFor(record.clientName);
  const newEmailCount = record.thread?.newEmailCount ?? 0;
  const [logoError, setLogoError] = useState(false);

  return (
    <article
      className={`case-card ${riskClass(record)}${record.isUnread ? ' case-card--unread' : ''}${newEmailCount > 0 ? ' case-card--has-new-mail' : ''}`}
    >
      <span className={`case-card__rail case-card__rail--${brandKey}`} aria-hidden="true" />
      {brandKey !== 'generic' ? (
        <span
          className={`case-card__watermark case-card__watermark--${brandKey}`}
          aria-hidden="true"
        >
          <img
            src={CLIENT_LOGO_SOURCES[brandKey]}
            alt=""
            className="case-card__watermark-img"
            onError={(event) => {
              event.currentTarget.style.display = 'none';
            }}
          />
        </span>
      ) : null}
      <div className="case-card__brand-col">
        {brandKey !== 'generic' && !logoError ? (
          <span className="case-card__brand-tile" aria-hidden="true">
            <img
              src={CLIENT_LOGO_SOURCES[brandKey]}
              alt=""
              className="case-card__brand-logo"
              onError={() => setLogoError(true)}
            />
          </span>
        ) : (
          <span
            className={`case-card__brand-tile case-card__brand-tile--${brandKey}`}
            aria-hidden="true"
          >
            <ClientBrandIcon brand={brandKey} size={26} />
          </span>
        )}
        <span
          className={`case-card__brand-name${record.clientName ? '' : ' case-card__brand-name--muted'}`}
        >
          {record.clientName ?? 'Por clasificar'}
        </span>
      </div>
      <div className="case-card__main">
        <div className="case-card__top">
          {record.isUnread ? (
            <span className="case-card__unread-dot" role="img" aria-label="No leído" />
          ) : null}
          <span className="case-card__radicado">{record.radicado ?? 'Sin radicar'}</span>
          {record.isUnread ? <Tag color="cyan">Nuevo</Tag> : null}
          <NewEmailBadge count={newEmailCount} />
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
          {record.senderName ? (
            <span className="case-card__sender-name">{record.senderName}</span>
          ) : null}{' '}
          <span>{record.senderEmail}</span>
          <span className="case-card__received"> · {formatRelativeTime(record.receivedAt)}</span>
        </div>
        <div className="case-card__chips">
          <span className="case-card__chip">{record.pqrTypeName ?? 'Sin tipo'}</span>
          <span className="case-card__chip">{originLabel}</span>
          <ThreadMetaChips thread={record.thread} />
        </div>
      </div>

      <div className="case-card__side">
        {record.deadlineAt ? (
          <>
            <div className="case-card__deadline-row">
              {progress !== null ? (
                <DeadlineRing progress={progress} overdue={Boolean(countdown?.overdue)} />
              ) : null}
              <div>
                {countdown ? (
                  <div
                    className={`case-card__countdown${countdown.overdue ? ' case-card__countdown--overdue' : ''}`}
                  >
                    {countdown.text}
                  </div>
                ) : null}
                <div className="case-card__meta">Vence {formatDateTime(record.deadlineAt)}</div>
                <div className="case-card__meta">
                  Meta interna {formatDateTime(record.internalGoalAt)}
                </div>
              </div>
            </div>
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

const ORIGIN_OPTIONS = [
  { value: 'EMAIL', label: 'Correo' },
  { value: 'MANUAL', label: 'Manual' },
  { value: 'MIGRATED', label: 'Migrado' },
] as const;

type CaseOrigin = (typeof ORIGIN_OPTIONS)[number]['value'];

const SORT_OPTIONS = [
  { value: 'recent', label: 'Más recientes' },
  { value: 'activity', label: 'Actividad reciente' },
  { value: 'deadline', label: 'Vencimiento' },
  { value: 'oldest', label: 'Más antiguos' },
] as const;

type CaseListSort = (typeof SORT_OPTIONS)[number]['value'];

export function CasesPage() {
  const { hasPermission } = useAuth();
  // Filtros en la URL (compartibles y resistentes a recargar):
  // ?risk=OVERDUE&classificationStatus=PENDING&status=&clientId=&pqrTypeId=
  // &assigneeId=&origin=&from=AAAA-MM-DD&to=AAAA-MM-DD&unassigned=true&search=
  const [searchParams, setSearchParams] = useSearchParams();
  const param = (name: string) => searchParams.get(name) || undefined;
  const initialRisk = param('risk');
  const validInitialRisk =
    initialRisk === 'AT_RISK' || initialRisk === 'GOAL_BREACHED' || initialRisk === 'OVERDUE'
      ? (initialRisk as CaseRisk)
      : undefined;
  const initialStatus = param('status');
  const validInitialStatus = (CASE_STATUSES as readonly string[]).includes(initialStatus ?? '')
    ? (initialStatus as CaseStatus)
    : undefined;
  const initialOrigin = param('origin');
  const validInitialOrigin = ORIGIN_OPTIONS.some((option) => option.value === initialOrigin)
    ? (initialOrigin as CaseOrigin)
    : undefined;
  const initialSort = param('sort');
  const validInitialSort = SORT_OPTIONS.some((option) => option.value === initialSort)
    ? (initialSort as CaseListSort)
    : 'recent';

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [search, setSearch] = useState(param('search') ?? '');
  const [status, setStatus] = useState<CaseStatus | undefined>(validInitialStatus);
  const [clientId, setClientId] = useState<string | undefined>(param('clientId'));
  const [pqrTypeId, setPqrTypeId] = useState<string | undefined>(param('pqrTypeId'));
  const [assigneeId, setAssigneeId] = useState<string | undefined>(param('assigneeId'));
  const [risk, setRisk] = useState<CaseRisk | undefined>(validInitialRisk);
  const [origin, setOrigin] = useState<CaseOrigin | undefined>(validInitialOrigin);
  const [pendingOnly, setPendingOnly] = useState(param('classificationStatus') === 'PENDING');
  const [unassignedOnly, setUnassignedOnly] = useState(param('unassigned') === 'true');
  const [unreadOnly, setUnreadOnly] = useState(param('unread') === 'true');
  const [newEmailsOnly, setNewEmailsOnly] = useState(param('newEmails') === 'true');
  const [fromDate, setFromDate] = useState<string | undefined>(param('from'));
  const [toDate, setToDate] = useState<string | undefined>(param('to'));
  const [sort, setSort] = useState<CaseListSort>(validInitialSort);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>(
    param('view') === 'table' ? 'table' : 'cards',
  );

  // Sincroniza los filtros a la URL sin crear entradas nuevas en el historial.
  useEffect(() => {
    const next = new URLSearchParams();
    if (search) next.set('search', search);
    if (status) next.set('status', status);
    if (clientId) next.set('clientId', clientId);
    if (pqrTypeId) next.set('pqrTypeId', pqrTypeId);
    if (assigneeId) next.set('assigneeId', assigneeId);
    if (risk) next.set('risk', risk);
    if (origin) next.set('origin', origin);
    if (pendingOnly) next.set('classificationStatus', 'PENDING');
    if (unassignedOnly) next.set('unassigned', 'true');
    if (unreadOnly) next.set('unread', 'true');
    if (newEmailsOnly) next.set('newEmails', 'true');
    if (fromDate) next.set('from', fromDate);
    if (toDate) next.set('to', toDate);
    if (sort !== 'recent') next.set('sort', sort);
    if (viewMode === 'table') next.set('view', 'table');
    setSearchParams(next, { replace: true });
  }, [
    search,
    status,
    clientId,
    pqrTypeId,
    assigneeId,
    risk,
    origin,
    pendingOnly,
    unassignedOnly,
    unreadOnly,
    newEmailsOnly,
    fromDate,
    toDate,
    sort,
    viewMode,
    setSearchParams,
  ]);
  const [createOpen, setCreateOpen] = useState(false);
  // Enlace directo al caso: /casos/<id> abre el detalle (compartible).
  const { id: caseIdParam } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [detailId, setDetailId] = useState<string | null>(caseIdParam ?? null);

  useEffect(() => {
    if (caseIdParam && caseIdParam !== detailId) {
      setDetailId(caseIdParam);
    }
    // Solo reacciona a cambios de la URL, no a los del estado local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseIdParam]);

  const openDetail = (id: string) => {
    setDetailId(id);
    navigate(`/casos/${id}${location.search}`);
  };

  const closeDetail = () => {
    setDetailId(null);
    navigate(`/casos${location.search}`, { replace: true });
  };

  const casesQuery = useQuery({
    queryKey: [
      'cases',
      page,
      pageSize,
      search,
      status,
      clientId,
      pqrTypeId,
      assigneeId,
      risk,
      origin,
      pendingOnly,
      unassignedOnly,
      unreadOnly,
      newEmailsOnly,
      fromDate,
      toDate,
      sort,
    ],
    queryFn: () =>
      casesApi.list({
        page,
        pageSize,
        sort,
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
        ...(clientId ? { clientId } : {}),
        ...(pqrTypeId ? { pqrTypeId } : {}),
        ...(assigneeId ? { assigneeId } : {}),
        ...(risk ? { risk } : {}),
        ...(origin ? { origin } : {}),
        ...(pendingOnly ? { classificationStatus: 'PENDING' as const } : {}),
        ...(unassignedOnly ? { unassigned: true } : {}),
        ...(unreadOnly ? { unread: true } : {}),
        ...(newEmailsOnly ? { newEmails: true } : {}),
        ...(fromDate ? { from: fromDate } : {}),
        ...(toDate ? { to: toDate } : {}),
      }),
    placeholderData: keepPreviousData,
  });

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: () => casesApi.clients(),
  });

  const typesQuery = useQuery({
    queryKey: ['pqr-types'],
    queryFn: () => casesApi.pqrTypes(),
  });

  const canAssign = hasPermission('cases:assign');
  const assignableQuery = useQuery({
    queryKey: ['assignable-users'],
    queryFn: () => casesApi.assignableUsers(),
    enabled: canAssign,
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
  const newEmailsCountQuery = useQuery({
    queryKey: ['cases-new-emails-count'],
    queryFn: () => casesApi.list({ page: 1, pageSize: 1, newEmails: true }),
  });

  const tableColumns: TableProps<CaseDto>['columns'] = [
    {
      title: 'Radicado',
      key: 'radicado',
      width: 190,
      render: (_, record) => (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {record.isUnread ? (
            <span className="case-card__unread-dot" role="img" aria-label="No leído" />
          ) : null}
          <span style={{ fontWeight: 700, color: '#F0FDF9' }}>
            {record.radicado ?? 'Sin radicar'}
          </span>
          {record.isUnread ? <Tag color="cyan">Nuevo</Tag> : null}
        </span>
      ),
    },
    {
      title: 'Cliente',
      key: 'client',
      width: 180,
      render: (_, record) =>
        record.clientName ? (
          <ClientBrand clientName={record.clientName} />
        ) : (
          <span style={{ color: '#8FB3AD' }}>Sin clasificar</span>
        ),
    },
    {
      title: 'Asunto / peticionario',
      key: 'subject',
      render: (_, record) => (
        <div>
          <div style={{ fontWeight: 600, color: '#F0FDF9' }}>{record.subject}</div>
          <div style={{ color: '#8FB3AD', fontSize: 12 }}>
            {record.senderName ? `${record.senderName} · ` : ''}
            {record.senderEmail}
          </div>
          {(record.thread?.newEmailCount ?? 0) > 0 || (record.thread?.messageCount ?? 0) > 0 ? (
            <div className="case-table__thread">
              <NewEmailBadge count={record.thread?.newEmailCount ?? 0} />
              <ThreadMetaChips thread={record.thread} />
            </div>
          ) : null}
        </div>
      ),
    },
    {
      title: 'Estado',
      key: 'status',
      width: 150,
      render: (_, record) => (
        <Space wrap>
          <Tag color={STATUS_COLORS[record.status]}>{CASE_STATUS_LABELS[record.status]}</Tag>
          {record.classificationStatus === 'PENDING' ? (
            <Tag color="warning">Por clasificar</Tag>
          ) : null}
        </Space>
      ),
    },
    {
      title: 'Riesgo',
      key: 'risk',
      width: 160,
      render: (_, record) =>
        record.risk ? (
          <Tag color={RISK_COLORS[record.risk]}>{CASE_RISK_LABELS[record.risk]}</Tag>
        ) : (
          <span style={{ color: '#8FB3AD' }}>—</span>
        ),
    },
    {
      title: 'Responsable',
      key: 'assignee',
      width: 180,
      render: (_, record) =>
        record.assigneeName ? (
          <Space>
            <Avatar size="small" style={{ backgroundColor: '#0F766E' }}>
              {initials(record.assigneeName)}
            </Avatar>
            <span>{record.assigneeName}</span>
          </Space>
        ) : (
          <span style={{ color: '#8FB3AD' }}>Sin asignar</span>
        ),
    },
    {
      title: 'Recibido',
      key: 'received',
      width: 160,
      render: (_, record) => (
        <div>
          <div>{formatRelativeTime(record.receivedAt)}</div>
          <div style={{ color: '#8FB3AD', fontSize: 12 }}>{formatDateTime(record.receivedAt)}</div>
        </div>
      ),
    },
    {
      title: 'Vencimiento',
      key: 'deadline',
      width: 190,
      render: (_, record) => {
        const countdown = deadlineCountdown(record.deadlineAt);
        if (!countdown) return <span style={{ color: '#8FB3AD' }}>Sin plazo</span>;
        return (
          <div>
            <div
              className={`case-card__countdown${countdown.overdue ? ' case-card__countdown--overdue' : ''}`}
              style={{ fontSize: 15 }}
            >
              {countdown.text}
            </div>
            <div style={{ color: '#8FB3AD', fontSize: 12 }}>
              {formatDateTime(record.deadlineAt)}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Acción',
      key: 'action',
      width: 110,
      render: (_, record) => (
        <Button type="primary" size="small" onClick={() => openDetail(record.id)}>
          Ver detalle
        </Button>
      ),
    },
  ];

  const total = casesQuery.data?.meta.total ?? 0;
  const totalPages = casesQuery.data?.meta.totalPages ?? 1;
  const currentPage = casesQuery.data?.meta.page ?? page;

  const clearFilters = () => {
    setSearch('');
    setStatus(undefined);
    setClientId(undefined);
    setPqrTypeId(undefined);
    setAssigneeId(undefined);
    setRisk(undefined);
    setOrigin(undefined);
    setPendingOnly(false);
    setUnassignedOnly(false);
    setUnreadOnly(false);
    setNewEmailsOnly(false);
    setFromDate(undefined);
    setToDate(undefined);
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    search ||
    status ||
    clientId ||
    pqrTypeId ||
    assigneeId ||
    risk ||
    origin ||
    pendingOnly ||
    unassignedOnly ||
    unreadOnly ||
    newEmailsOnly ||
    fromDate ||
    toDate,
  );
  const selectedClientName = (clientsQuery.data?.data ?? []).find(
    (client) => client.id === clientId,
  )?.name;
  const selectedTypeName = (typesQuery.data?.data ?? []).find(
    (type) => type.id === pqrTypeId,
  )?.name;
  const selectedAssigneeName = (assignableQuery.data?.data ?? []).find(
    (user) => user.id === assigneeId,
  )?.fullName;
  const selectedOriginLabel = ORIGIN_OPTIONS.find((option) => option.value === origin)?.label;

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Operación · Bandeja</span>
        <Typography.Title level={2} className="page-title">
          Bandeja de casos
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Ordena por más recientes, actividad del hilo, vencimiento o antigüedad; los correos nuevos
          y el avance del plazo se destacan en cada caso.
        </Typography.Paragraph>
      </div>

      <div className="stat-strip stat-strip--bandeja">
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
          className={`kpi-tile kpi-tile--mail${newEmailsOnly ? ' is-active' : ''}`}
          aria-pressed={newEmailsOnly}
          aria-label="Filtrar casos con correo nuevo en el hilo"
          onClick={() => {
            setNewEmailsOnly((value) => !value);
            setPage(1);
          }}
        >
          <span className="kpi-tile__icon" aria-hidden="true">
            <MailOutlined />
          </span>
          <span className="kpi-tile__body">
            <span className="kpi-tile__value">{newEmailsCountQuery.data?.meta.total ?? 0}</span>
            <span className="kpi-tile__label">Correo nuevo</span>
            <span className="kpi-tile__hint">correos sin revisar</span>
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
          <Select
            allowClear
            placeholder="Tipo de PQR"
            aria-label="Filtrar por tipo de PQR"
            style={{ width: 180 }}
            value={pqrTypeId}
            onChange={(value) => {
              setPqrTypeId(value);
              setPage(1);
            }}
            loading={typesQuery.isFetching}
            options={(typesQuery.data?.data ?? []).map((type) => ({
              value: type.id,
              label: type.name,
            }))}
          />
          {canAssign ? (
            <Select
              allowClear
              placeholder="Responsable"
              aria-label="Filtrar por responsable"
              style={{ width: 200 }}
              value={assigneeId}
              onChange={(value) => {
                setAssigneeId(value);
                setPage(1);
              }}
              loading={assignableQuery.isFetching}
              options={(assignableQuery.data?.data ?? []).map((user) => ({
                value: user.id,
                label: user.fullName,
              }))}
            />
          ) : null}
          <Select<CaseOrigin | undefined>
            allowClear
            placeholder="Origen"
            aria-label="Filtrar por origen"
            style={{ width: 150 }}
            value={origin}
            onChange={(value) => {
              setOrigin(value);
              setPage(1);
            }}
            options={[...ORIGIN_OPTIONS]}
          />
          <DatePicker.RangePicker
            aria-label="Rango de fechas de recepción"
            placeholder={['Recepción desde', 'hasta']}
            value={
              fromDate || toDate
                ? [fromDate ? dayjs(fromDate) : null, toDate ? dayjs(toDate) : null]
                : null
            }
            onChange={(values) => {
              setFromDate(values?.[0]?.format('YYYY-MM-DD'));
              setToDate(values?.[1]?.format('YYYY-MM-DD'));
              setPage(1);
            }}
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
          <Select
            placeholder="Lectura"
            aria-label="Filtrar por no leídos"
            style={{ width: 150 }}
            value={unreadOnly ? 'UNREAD' : undefined}
            onChange={(value) => {
              setUnreadOnly(value === 'UNREAD');
              setPage(1);
            }}
            options={[{ value: 'UNREAD', label: 'No leídos' }]}
            allowClear
          />
          <Select
            placeholder="Correo nuevo"
            aria-label="Filtrar por correo nuevo en el hilo"
            style={{ width: 170 }}
            value={newEmailsOnly ? 'NEW_EMAILS' : undefined}
            onChange={(value) => {
              setNewEmailsOnly(value === 'NEW_EMAILS');
              setPage(1);
            }}
            options={[{ value: 'NEW_EMAILS', label: 'Con correo nuevo' }]}
            allowClear
          />
          <Select<CaseListSort>
            aria-label="Ordenar casos"
            style={{ width: 170 }}
            value={sort}
            onChange={(value) => {
              setSort(value);
              setPage(1);
            }}
            options={[...SORT_OPTIONS]}
          />
          <Segmented<'cards' | 'table'>
            aria-label="Vista de la bandeja"
            value={viewMode}
            onChange={setViewMode}
            options={[
              {
                value: 'cards',
                label: (
                  <span>
                    <AppstoreOutlined /> Tarjetas
                  </span>
                ),
              },
              {
                value: 'table',
                label: (
                  <span>
                    <UnorderedListOutlined /> Tabla
                  </span>
                ),
              },
            ]}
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
          {pqrTypeId ? (
            <Tag
              closable
              onClose={() => {
                setPqrTypeId(undefined);
                setPage(1);
              }}
            >
              {selectedTypeName ?? 'Tipo'}
            </Tag>
          ) : null}
          {assigneeId ? (
            <Tag
              closable
              onClose={() => {
                setAssigneeId(undefined);
                setPage(1);
              }}
            >
              {selectedAssigneeName ?? 'Responsable'}
            </Tag>
          ) : null}
          {origin ? (
            <Tag
              closable
              onClose={() => {
                setOrigin(undefined);
                setPage(1);
              }}
            >
              {selectedOriginLabel ?? origin}
            </Tag>
          ) : null}
          {fromDate || toDate ? (
            <Tag
              closable
              onClose={() => {
                setFromDate(undefined);
                setToDate(undefined);
                setPage(1);
              }}
            >
              {`Recepción: ${fromDate ?? '…'} a ${toDate ?? '…'}`}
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
          {unreadOnly ? (
            <Tag
              closable
              onClose={() => {
                setUnreadOnly(false);
                setPage(1);
              }}
            >
              No leídos
            </Tag>
          ) : null}
          {newEmailsOnly ? (
            <Tag
              closable
              onClose={() => {
                setNewEmailsOnly(false);
                setPage(1);
              }}
            >
              Correo nuevo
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
          <BrandedEmpty
            title="Sin casos por aquí"
            description="Ningún caso coincide con los filtros actuales."
            action={
              hasActiveFilters ? <Button onClick={clearFilters}>Limpiar filtros</Button> : undefined
            }
          />
        </div>
      ) : viewMode === 'table' ? (
        <Table<CaseDto>
          rowKey="id"
          columns={tableColumns}
          dataSource={casesQuery.data?.data ?? []}
          loading={casesQuery.isFetching}
          pagination={false}
          scroll={{ x: 1180 }}
          onRow={(record) => ({
            onClick: () => openDetail(record.id),
            style: { cursor: 'pointer' },
          })}
          locale={{
            emptyText: (
              <BrandedEmpty
                compact
                title="Sin casos"
                description="Ningún caso coincide con los filtros actuales."
              />
            ),
          }}
        />
      ) : (
        <div style={{ opacity: casesQuery.isFetching ? 0.6 : 1 }}>
          {(casesQuery.data?.data ?? []).map((record) => (
            <CaseCard key={record.id} record={record} onOpen={() => openDetail(record.id)} />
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
      <CaseDetailDrawer caseId={detailId} onClose={closeDetail} />
    </div>
  );
}
