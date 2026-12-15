import { DownloadOutlined, FileExcelOutlined, PrinterOutlined } from '@ant-design/icons';
import { CASE_STATUS_LABELS, type ReportGroupSliceDto } from '@pqr/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Descriptions,
  Skeleton,
  Space,
  Table,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import {
  PeriodSelector,
  defaultPeriod,
  type ReportPeriod,
} from '../features/reports/PeriodSelector';
import { BrandedEmpty } from '../components/BrandedEmpty';
import { downloadCsv } from '../features/reports/csv';
import { ApiError } from '../shared/api/http';
import { reportsApi } from '../shared/api/reports.api';

const GROUP_HEADERS = [
  'Recibidos',
  'Abiertos ahora',
  'Vencidos ahora',
  'Enviadas',
  'En término',
  'Cumplimiento %',
  'Tiempo medio respuesta (días)',
];

function groupRows(groups: ReportGroupSliceDto[], nameHeader: string) {
  return {
    headers: [nameHeader, ...GROUP_HEADERS],
    rows: groups.map((group) => [
      group.name,
      group.received,
      group.openNow,
      group.overdueNow,
      group.sentResponses,
      group.onTimeResponses,
      group.complianceRate,
      group.avgResponseDays,
    ]),
  };
}

function formatRate(value: number | null): string {
  return value === null ? '—' : `${value}%`;
}

function formatDays(value: number | null): string {
  return value === null ? '—' : String(value);
}

export function ReportsPage() {
  const { message } = AntdApp.useApp();
  const [period, setPeriod] = useState<ReportPeriod>(defaultPeriod);
  const [xlsxPending, setXlsxPending] = useState(false);

  const summaryQuery = useQuery({
    queryKey: ['reports-summary', period.from, period.to],
    queryFn: () => reportsApi.summary({ from: period.from, to: period.to }),
    placeholderData: keepPreviousData,
  });

  const summary = summaryQuery.data?.data;

  const groupColumns = useMemo(
    () => [
      {
        title: 'Grupo',
        dataIndex: 'name',
        key: 'name',
        render: (name: string) => <span style={{ fontWeight: 600, color: '#F0FDF9' }}>{name}</span>,
      },
      {
        title: 'Recibidos',
        dataIndex: 'received',
        key: 'received',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) => a.received - b.received,
      },
      {
        title: 'Abiertos ahora',
        dataIndex: 'openNow',
        key: 'openNow',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) => a.openNow - b.openNow,
      },
      {
        title: 'Vencidos ahora',
        dataIndex: 'overdueNow',
        key: 'overdueNow',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) => a.overdueNow - b.overdueNow,
      },
      {
        title: 'Enviadas',
        dataIndex: 'sentResponses',
        key: 'sentResponses',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) =>
          a.sentResponses - b.sentResponses,
      },
      {
        title: 'En término',
        dataIndex: 'onTimeResponses',
        key: 'onTimeResponses',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) =>
          a.onTimeResponses - b.onTimeResponses,
      },
      {
        title: 'Cumplimiento',
        dataIndex: 'complianceRate',
        key: 'complianceRate',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) =>
          (a.complianceRate ?? -1) - (b.complianceRate ?? -1),
        render: formatRate,
      },
      {
        title: 'Tiempo medio (días)',
        dataIndex: 'avgResponseDays',
        key: 'avgResponseDays',
        align: 'right' as const,
        sorter: (a: ReportGroupSliceDto, b: ReportGroupSliceDto) =>
          (a.avgResponseDays ?? -1) - (b.avgResponseDays ?? -1),
        render: formatDays,
      },
    ],
    [],
  );

  const statusColumns = useMemo(
    () => [
      {
        title: 'Estado',
        dataIndex: 'status',
        key: 'status',
        render: (status: keyof typeof CASE_STATUS_LABELS) => CASE_STATUS_LABELS[status],
      },
      {
        title: 'Recibidos',
        dataIndex: 'received',
        key: 'received',
        align: 'right' as const,
        sorter: (a: { received: number }, b: { received: number }) => a.received - b.received,
      },
      {
        title: 'Abiertos ahora',
        dataIndex: 'openNow',
        key: 'openNow',
        align: 'right' as const,
        sorter: (a: { openNow: number }, b: { openNow: number }) => a.openNow - b.openNow,
      },
    ],
    [],
  );

  const suffix = summary ? `_${summary.period.from}_a_${summary.period.to}` : '';

  return (
    <div>
      <div className="page-head">
        <span className="page-eyebrow">Informes</span>
        <Typography.Title level={2} className="page-title">
          Informe de cumplimiento
        </Typography.Title>
        <Typography.Paragraph className="page-subtitle">
          Cumplimiento por cliente y por tipo de PQR en el período, con exportación compatible con
          Excel (CSV).
        </Typography.Paragraph>
      </div>

      <div className="dashboard-toolbar">
        <PeriodSelector value={period} onChange={setPeriod} />
      </div>

      <Alert
        type="info"
        showIcon
        message="Definiciones provisionales (RF-28 sin formato exigido)"
        description="Cumplimiento = envíos dentro de la fecha límite legal sobre envíos medibles del período. Tiempo medio = recepción al primer envío por caso. La foto «ahora» (abiertos/vencidos) no depende del período. Cuando Discol defina el formato oficial, estas definiciones se ajustan en un solo lugar."
        style={{ marginBottom: 16 }}
      />

      {summaryQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="No se pudo cargar el informe"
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
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : summary ? (
        <div className="report-print-area">
          <div className="print-only">
            <h1>Discol S.A.S. — Informe de cumplimiento PQR</h1>
            <p>
              Período: {summary.period.from} a {summary.period.to} · Generado:{' '}
              {new Date(summary.generatedAt).toLocaleString('es-CO')}
            </p>
          </div>
          <Card style={{ marginBottom: 16 }}>
            <Space
              className="no-print"
              style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }}
              wrap
            >
              <Typography.Title level={5} style={{ margin: 0 }}>
                Resumen del período
              </Typography.Title>
              <Space wrap>
                <Button
                  type="primary"
                  icon={<FileExcelOutlined />}
                  loading={xlsxPending}
                  onClick={() => {
                    setXlsxPending(true);
                    reportsApi
                      .downloadMonthly(summary.period.from, summary.period.to)
                      .then(() => message.success('Informe XLSX descargado'))
                      .catch((caught) => {
                        message.error(
                          caught instanceof ApiError
                            ? caught.message
                            : 'No se pudo descargar el informe',
                        );
                      })
                      .finally(() => setXlsxPending(false));
                  }}
                >
                  Descargar informe (XLSX)
                </Button>
                <Button icon={<PrinterOutlined />} onClick={() => window.print()}>
                  Imprimir / PDF
                </Button>
                <Button
                  icon={<DownloadOutlined />}
                  onClick={() => {
                    const { headers, rows } = groupRows(summary.byClient, 'Cliente');
                    downloadCsv(`informe-por-cliente${suffix}.csv`, headers, rows);
                  }}
                >
                  Exportar por cliente (CSV)
                </Button>
              </Space>
            </Space>
            <Descriptions bordered size="small" column={2}>
              <Descriptions.Item label="Recibidos">{summary.totals.received}</Descriptions.Item>
              <Descriptions.Item label="Clasificados del período">
                {summary.totals.classified}
              </Descriptions.Item>
              <Descriptions.Item label="Por clasificar del período">
                {summary.totals.pendingClassification}
              </Descriptions.Item>
              <Descriptions.Item label="Respuestas enviadas">
                {summary.totals.sentResponses} ({summary.totals.onTimeResponses} en término)
              </Descriptions.Item>
              <Descriptions.Item label="Cumplimiento">
                {formatRate(summary.totals.complianceRate)}
              </Descriptions.Item>
              <Descriptions.Item label="Tiempo medio de respuesta">
                {formatDays(summary.totals.avgResponseDays)} días
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Card style={{ marginBottom: 16 }}>
            <Space
              style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }}
              wrap
            >
              <Typography.Title level={5} style={{ margin: 0 }}>
                Cumplimiento por cliente
              </Typography.Title>
              <Button
                icon={<DownloadOutlined />}
                onClick={() => {
                  const { headers, rows } = groupRows(summary.byClient, 'Cliente');
                  downloadCsv(`informe-por-cliente${suffix}.csv`, headers, rows);
                }}
              >
                Exportar (CSV)
              </Button>
            </Space>
            <Table<ReportGroupSliceDto>
              rowKey={(row) => row.id ?? '__sin_clasificar__'}
              columns={groupColumns}
              dataSource={summary.byClient}
              pagination={false}
              scroll={{ x: 900 }}
              locale={{
                emptyText: (
                  <BrandedEmpty
                    compact
                    title="Sin casos"
                    description="Ningún caso en el período."
                  />
                ),
              }}
            />
          </Card>

          <div className="dashboard-grid">
            <Card>
              <Space
                style={{ width: '100%', justifyContent: 'space-between', marginBottom: 12 }}
                wrap
              >
                <Typography.Title level={5} style={{ margin: 0 }}>
                  Por tipo de PQR
                </Typography.Title>
                <Button
                  icon={<DownloadOutlined />}
                  onClick={() => {
                    const { headers, rows } = groupRows(summary.byType, 'Tipo de PQR');
                    downloadCsv(`informe-por-tipo${suffix}.csv`, headers, rows);
                  }}
                >
                  Exportar (CSV)
                </Button>
              </Space>
              <Table<ReportGroupSliceDto>
                rowKey={(row) => row.id ?? '__sin_clasificar__'}
                columns={groupColumns}
                dataSource={summary.byType}
                pagination={false}
                scroll={{ x: 820 }}
                locale={{
                  emptyText: (
                    <BrandedEmpty
                      compact
                      title="Sin casos"
                      description="Ningún caso en el período."
                    />
                  ),
                }}
              />
            </Card>

            <Card>
              <Typography.Title level={5} style={{ marginTop: 0, marginBottom: 12 }}>
                Por estado
              </Typography.Title>
              <Table
                rowKey="status"
                columns={statusColumns}
                dataSource={summary.byStatus}
                pagination={false}
                locale={{
                  emptyText: (
                    <BrandedEmpty
                      compact
                      title="Sin casos"
                      description="Ningún caso en el período."
                    />
                  ),
                }}
              />
              <Typography.Text type="secondary" style={{ display: 'block', marginTop: 12 }}>
                Alertas del período:{' '}
                {summary.alertsByThreshold.length > 0
                  ? summary.alertsByThreshold
                      .map((alert) => `${alert.threshold}: ${alert.count}`)
                      .join(' · ')
                  : 'sin alertas'}
                .
              </Typography.Text>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
