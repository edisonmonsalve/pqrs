import { WarningOutlined } from '@ant-design/icons';
import { CASE_STATUS_LABELS, type ReportGroupSliceDto, type ReportSummaryDto } from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert,
  Avatar,
  Button,
  Card,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  PeriodSelector,
  defaultPeriod,
  type ReportPeriod,
} from '../features/reports/PeriodSelector';
import { ApiError } from '../shared/api/http';
import { reportsApi } from '../shared/api/reports.api';
import { formatCalendarDate } from '../features/admin/date-utils';
import { formatDateTime } from '../shared/utils/format';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');
}

function BreakdownRows({
  items,
  getLabel,
  getValue,
  getDetail,
}: {
  items: ReportGroupSliceDto[];
  getLabel(item: ReportGroupSliceDto): string;
  getValue(item: ReportGroupSliceDto): number;
  getDetail?: (item: ReportGroupSliceDto) => string;
}) {
  const max = Math.max(1, ...items.map(getValue));
  if (items.length === 0) {
    return <Typography.Text type="secondary">Sin datos en el período.</Typography.Text>;
  }
  return (
    <div className="breakdown-list">
      {items.map((item) => (
        <div className="breakdown-row" key={item.id ?? item.name}>
          <span className="breakdown-row__label">{getLabel(item)}</span>
          <span className="breakdown-row__track" aria-hidden="true">
            <span
              className="breakdown-row__fill"
              style={{ width: `${Math.max(2, (getValue(item) / max) * 100)}%` }}
            />
          </span>
          <span className="breakdown-row__value">
            {getValue(item)}
            {getDetail ? <span className="breakdown-row__detail"> · {getDetail(item)}</span> : null}
          </span>
        </div>
      ))}
    </div>
  );
}

function SeriesChart({ summary }: { summary: ReportSummaryDto }) {
  const max = Math.max(1, ...summary.series.map((point) => Math.max(point.received, point.sent)));
  const first = summary.series[0];
  const last = summary.series[summary.series.length - 1];

  return (
    <div>
      <div className="chart-legend" aria-hidden="true">
        <span>
          <span className="chart-legend__swatch chart-legend__swatch--received" /> Recibidos
        </span>
        <span>
          <span className="chart-legend__swatch chart-legend__swatch--sent" /> Enviados
        </span>
      </div>
      <div
        className="series-chart"
        role="img"
        aria-label={`Recibidos por día: ${summary.totals.received} en el período. Enviados: ${summary.totals.sentResponses}.`}
      >
        {summary.series.map((point) => (
          <div
            key={point.date}
            className="series-day"
            title={`${formatCalendarDate(point.date)}: ${point.received} recibidos · ${point.sent} enviados`}
          >
            <span
              className="series-bar series-bar--received"
              style={{
                height: `${Math.max(point.received > 0 ? 4 : 0, (point.received / max) * 100)}%`,
              }}
            />
            <span
              className="series-bar series-bar--sent"
              style={{ height: `${Math.max(point.sent > 0 ? 4 : 0, (point.sent / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      {first && last ? (
        <div className="chart-axis" aria-hidden="true">
          <span>{formatCalendarDate(first.date)}</span>
          <span>{formatCalendarDate(last.date)}</span>
        </div>
      ) : null}
    </div>
  );
}

export function DashboardPage() {
  const [period, setPeriod] = useState<ReportPeriod>(defaultPeriod);

  const summaryQuery = useQuery({
    queryKey: ['reports-summary', period.from, period.to],
    queryFn: () => reportsApi.summary({ from: period.from, to: period.to }),
    placeholderData: keepPreviousData,
  });

  const summary = summaryQuery.data?.data;
  const totals = summary?.totals;

  const assigneeColumns = useMemo(
    () => [
      {
        title: 'Responsable',
        dataIndex: 'name',
        key: 'name',
        render: (name: string) => (
          <Space>
            <Avatar size="small" style={{ backgroundColor: '#0F766E' }}>
              {initials(name)}
            </Avatar>
            <span style={{ color: '#F0FDF9', fontWeight: 600 }}>{name}</span>
          </Space>
        ),
      },
      {
        title: 'Abiertos',
        dataIndex: 'openAssigned',
        key: 'openAssigned',
        width: 110,
        align: 'right' as const,
        sorter: (a: { openAssigned: number }, b: { openAssigned: number }) =>
          a.openAssigned - b.openAssigned,
      },
      {
        title: 'Vencidos',
        dataIndex: 'overdueAssigned',
        key: 'overdueAssigned',
        width: 110,
        align: 'right' as const,
        sorter: (a: { overdueAssigned: number }, b: { overdueAssigned: number }) =>
          a.overdueAssigned - b.overdueAssigned,
        render: (value: number) =>
          value > 0 ? (
            <Tag color="error">{value}</Tag>
          ) : (
            <span style={{ color: '#8FB3AD' }}>0</span>
          ),
      },
    ],
    [],
  );

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Tablero</span>
        <Typography.Title level={2} className="page-title">
          Cumplimiento y operación
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Recibidos, cumplimiento de plazos, casos en riesgo y carga por responsable, calculados con
          los datos reales. {summary ? `Actualizado ${formatDateTime(summary.generatedAt)}.` : ''}
        </Typography.Paragraph>
      </div>

      <div className="dashboard-toolbar">
        <PeriodSelector value={period} onChange={setPeriod} />
      </div>

      {summaryQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar el tablero"
          description={
            summaryQuery.error instanceof ApiError
              ? summaryQuery.error.message
              : 'Inténtalo de nuevo en unos segundos.'
          }
          action={
            <Button size="small" onClick={() => void summaryQuery.refetch()}>
              Reintentar
            </Button>
          }
          style={{ marginBottom: 16 }}
        />
      ) : null}

      {!summary && summaryQuery.isFetching ? (
        <Skeleton active paragraph={{ rows: 6 }} />
      ) : totals && summary ? (
        <>
          <div className="stat-strip">
            <Card className="stat-card">
              <Statistic title="Recibidos" value={totals.received} />
              <Typography.Text type="secondary">en el período</Typography.Text>
            </Card>
            <Card className="stat-card">
              <Statistic
                title="Cumplimiento de envíos"
                value={totals.complianceRate ?? '—'}
                suffix={totals.complianceRate !== null ? '%' : ''}
              />
              <Typography.Text type="secondary">
                {totals.onTimeResponses} de {totals.sentResponses} envíos en término
              </Typography.Text>
            </Card>
            <Card className="stat-card">
              <Statistic
                title="Tiempo medio de respuesta"
                value={totals.avgResponseDays ?? '—'}
                suffix={totals.avgResponseDays !== null ? 'días' : ''}
              />
              <Typography.Text type="secondary">recepción → primer envío</Typography.Text>
            </Card>
            <Card className="stat-card stat-card--danger">
              <Statistic
                title="Vencidos ahora"
                value={totals.overdueNow}
                valueStyle={{ color: '#F87171' }}
                prefix={<WarningOutlined />}
              />
              <Link to="/casos?risk=OVERDUE">Ver en la bandeja</Link>
            </Card>
          </div>

          <div className="stat-strip">
            <Card className="stat-card">
              <Statistic title="Meta interna vencida" value={totals.goalBreachedNow} />
              <Link to="/casos?risk=GOAL_BREACHED">Ver en riesgo</Link>
            </Card>
            <Card className="stat-card">
              <Statistic title="En riesgo (70 %)" value={totals.atRiskNow} />
              <Link to="/casos?risk=AT_RISK">Ver en riesgo</Link>
            </Card>
            <Card className="stat-card">
              <Statistic title="Por clasificar" value={totals.pendingNow} />
              <Link to="/casos?classificationStatus=PENDING">Ir a la bandeja</Link>
            </Card>
            <Card className="stat-card">
              <Statistic title="Abiertos ahora" value={totals.openNow} />
              <Typography.Text type="secondary">
                {totals.classified} clasificados de {totals.received} recibidos en el período
              </Typography.Text>
            </Card>
          </div>

          <Card style={{ marginBottom: 16 }}>
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              Recibidos y enviados por día
            </Typography.Title>
            <SeriesChart summary={summary} />
          </Card>

          <div className="dashboard-grid">
            <Card>
              <Typography.Title level={5} style={{ marginTop: 0 }}>
                Por estado (recibidos en el período)
              </Typography.Title>
              <BreakdownRows
                items={summary.byStatus.map((slice) => ({
                  id: slice.status,
                  name: CASE_STATUS_LABELS[slice.status],
                  received: slice.received,
                  openNow: slice.openNow,
                  overdueNow: 0,
                  sentResponses: 0,
                  onTimeResponses: 0,
                  complianceRate: null,
                  avgResponseDays: null,
                }))}
                getLabel={(item) => item.name}
                getValue={(item) => item.received}
                getDetail={(item) => `${item.openNow} abiertos ahora`}
              />
            </Card>

            <Card>
              <Typography.Title level={5} style={{ marginTop: 0 }}>
                Por cliente (recibidos en el período)
              </Typography.Title>
              <BreakdownRows
                items={summary.byClient}
                getLabel={(item) => item.name}
                getValue={(item) => item.received}
                getDetail={(item) =>
                  item.complianceRate !== null
                    ? `${item.complianceRate}% cumplimiento`
                    : 'sin envíos medibles'
                }
              />
            </Card>
          </div>

          <Card style={{ marginTop: 16 }}>
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              Carga por responsable (ahora)
            </Typography.Title>
            <Table
              rowKey={(row) => row.userId ?? '__sin_responsable__'}
              columns={assigneeColumns}
              dataSource={summary.byAssignee}
              pagination={false}
              size="small"
              locale={{ emptyText: 'Sin casos abiertos' }}
            />
            {summary.alertsByThreshold.length > 0 ? (
              <Typography.Text type="secondary" style={{ display: 'block', marginTop: 12 }}>
                Alertas del período:{' '}
                {summary.alertsByThreshold
                  .map((alert) => `${alert.threshold}: ${alert.count}`)
                  .join(' · ')}
              </Typography.Text>
            ) : null}
          </Card>
        </>
      ) : null}
    </div>
  );
}
