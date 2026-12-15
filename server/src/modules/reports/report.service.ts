import {
  CASE_STATUSES,
  computeCaseRisk,
  type CaseRisk,
  type HolidaySet,
  type ReportAssigneeSliceDto,
  type ReportGroupSliceDto,
  type ReportPeriodDto,
  type ReportPeriodQuery,
  type ReportStatusSliceDto,
  type ReportSummaryDto,
} from '@pqr/shared';
import ExcelJS from 'exceljs';
import type { Clock } from '../../infra/clock.js';
import type { ReportCaseRow, ReportRepository, ReportSentRow } from './report.types.js';

export interface ReportServiceDeps {
  reports: ReportRepository;
  clock: Clock;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// America/Bogota es UTC-5 fijo (sin horario de verano).
const BOGOTA_OFFSET_MS = -5 * 60 * 60 * 1000;

function bogotaDateKey(date: Date): string {
  return new Date(date.getTime() + BOGOTA_OFFSET_MS).toISOString().slice(0, 10);
}

function bogotaStartOfDay(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day!, 5, 0, 0, 0));
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const start = bogotaStartOfDay(dateKey);
  return new Date(start.getTime() + days * DAY_MS + BOGOTA_OFFSET_MS).toISOString().slice(0, 10);
}

function resolvePeriod(query: ReportPeriodQuery, now: Date): ReportPeriodDto {
  const today = bogotaDateKey(now);
  const to = query.to ?? today;
  const from = query.from ?? addDaysToDateKey(to, -29);
  return { from, to };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

const HEADER_FILL = {
  type: 'pattern' as const,
  pattern: 'solid' as const,
  fgColor: { argb: 'FF0F766E' },
};
const HEADER_FONT = { name: 'Calibri', bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
const TITLE_FONT = { name: 'Calibri', bold: true, size: 15, color: { argb: 'FF04222B' } };
const SUBTITLE_FONT = { name: 'Calibri', size: 10, color: { argb: 'FF527A73' } };
const THIN_BORDER = {
  top: { style: 'thin' as const, color: { argb: 'FFD9E2E0' } },
  left: { style: 'thin' as const, color: { argb: 'FFD9E2E0' } },
  bottom: { style: 'thin' as const, color: { argb: 'FFD9E2E0' } },
  right: { style: 'thin' as const, color: { argb: 'FFD9E2E0' } },
};

function styleHeaderRow(row: ExcelJS.Row): void {
  row.font = HEADER_FONT;
  row.fill = HEADER_FILL;
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  row.height = 22;
  row.eachCell((cell) => {
    cell.border = THIN_BORDER;
  });
}

function addSheetTitle(
  sheet: ExcelJS.Worksheet,
  title: string,
  subtitle: string,
  columns: number,
): void {
  sheet.mergeCells(1, 1, 1, Math.max(2, columns));
  const titleCell = sheet.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = TITLE_FONT;

  sheet.mergeCells(2, 1, 2, Math.max(2, columns));
  const subtitleCell = sheet.getCell(2, 1);
  subtitleCell.value = subtitle;
  subtitleCell.font = SUBTITLE_FONT;
  sheet.getRow(2).height = 16;
}

interface GroupAccumulator {
  id: string | null;
  name: string;
  received: number;
  openNow: number;
  overdueNow: number;
  sentRows: ReportSentRow[];
}

function complianceOf(rows: ReportSentRow[]): {
  sentResponses: number;
  onTimeResponses: number;
  complianceRate: number | null;
  avgResponseDays: number | null;
} {
  const measurable = rows.filter((row) => row.deadlineAt !== null);
  const onTime = measurable.filter(
    (row) => row.deadlineAt !== null && row.sentAt.getTime() <= row.deadlineAt.getTime(),
  ).length;

  // Tiempo medio recepción → primer envío por caso (sin doble conteo/reenvíos).
  const firstByCase = new Map<string, ReportSentRow>();
  for (const row of rows) {
    const current = firstByCase.get(row.caseId);
    if (!current || row.sentAt.getTime() < current.sentAt.getTime()) {
      firstByCase.set(row.caseId, row);
    }
  }
  const days = [...firstByCase.values()].map(
    (row) => (row.sentAt.getTime() - row.receivedAt.getTime()) / DAY_MS,
  );
  const avgResponseDays =
    days.length > 0 ? round1(days.reduce((sum, value) => sum + value, 0) / days.length) : null;

  return {
    sentResponses: rows.length,
    onTimeResponses: onTime,
    complianceRate: measurable.length > 0 ? round1((onTime / measurable.length) * 100) : null,
    avgResponseDays,
  };
}

export class ReportService {
  private readonly reports: ReportRepository;
  private readonly clock: Clock;

  constructor(deps: ReportServiceDeps) {
    this.reports = deps.reports;
    this.clock = deps.clock;
  }

  /**
   * Informe mensual de cumplimiento en XLSX con formato corporativo
   * (ADR-027): resumen del período, cortes por cliente/tipo/estado y
   * serie diaria, con definiciones provisionales anotadas al pie.
   */
  async toMonthlyWorkbook(summary: ReportSummaryDto): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Discol S.A.S. — Plataforma PQR';
    workbook.created = new Date(summary.generatedAt);

    const periodLabel = `Período: ${summary.period.from} a ${summary.period.to} · Generado: ${summary.generatedAt.slice(0, 10)}`;

    // --- Resumen ---
    const resumen = workbook.addWorksheet('Resumen');
    resumen.columns = [{ width: 38 }, { width: 22 }, { width: 44 }];
    addSheetTitle(resumen, 'Discol S.A.S. — Informe de cumplimiento PQR', periodLabel, 3);
    const headerRow = resumen.addRow(['Concepto', 'Valor', 'Definición']);
    styleHeaderRow(headerRow);
    const t = summary.totals;
    const resumenRows: Array<[string, string | number | null, string]> = [
      ['Casos recibidos en el período', t.received, 'Por fecha de recepción (encabezado Date)'],
      ['Clasificados del período', t.classified, 'Con cliente/tipo y plazo calculado'],
      ['Por clasificar del período', t.pendingClassification, 'Recibidos aún sin cliente/tipo'],
      ['Respuestas enviadas', t.sentResponses, 'Envíos registrados en el período'],
      ['Envíos dentro del plazo legal', t.onTimeResponses, 'SentAt ≤ fecha límite del caso'],
      ['Cumplimiento (%)', t.complianceRate, 'En término / medibles (provisional)'],
      ['Tiempo medio de respuesta (días)', t.avgResponseDays, 'Recepción → primer envío por caso'],
      ['Abiertos ahora', t.openNow, 'Foto actual, sin filtro de período'],
      ['Vencidos ahora', t.overdueNow, 'Abiertos con fecha límite pasada'],
      ['Meta interna vencida ahora', t.goalBreachedNow, 'Abiertos que pasaron la meta interna'],
      ['En riesgo ahora (70 %)', t.atRiskNow, 'Abiertos al 70 % o más de la meta'],
      ['Pendientes de clasificar ahora', t.pendingNow, 'Foto actual'],
    ];
    for (const [concept, value, definition] of resumenRows) {
      const row = resumen.addRow([concept, value ?? '—', definition]);
      row.eachCell((cell) => {
        cell.border = THIN_BORDER;
        cell.font = { name: 'Calibri', size: 11 };
      });
    }
    resumen.getRow(4).getCell(2).numFmt = '0.0';
    resumen.getRow(9).getCell(2).numFmt = '0.0';
    resumen.getRow(10).getCell(2).numFmt = '0.0';
    resumen.views = [{ state: 'frozen', ySplit: 3 }];

    // --- Cortes por cliente y tipo ---
    const addGroupSheet = (name: string, label: string, groups: ReportGroupSliceDto[]) => {
      const sheet = workbook.addWorksheet(name);
      sheet.columns = [
        { width: 26 },
        { width: 14 },
        { width: 16 },
        { width: 16 },
        { width: 14 },
        { width: 16 },
        { width: 16 },
        { width: 20 },
      ];
      addSheetTitle(sheet, `Cumplimiento por ${label}`, periodLabel, 8);
      const header = sheet.addRow([
        label,
        'Recibidos',
        'Abiertos ahora',
        'Vencidos ahora',
        'Enviadas',
        'En término',
        'Cumplimiento %',
        'Tiempo medio (días)',
      ]);
      styleHeaderRow(header);
      for (const group of groups) {
        const row = sheet.addRow([
          group.name,
          group.received,
          group.openNow,
          group.overdueNow,
          group.sentResponses,
          group.onTimeResponses,
          group.complianceRate ?? null,
          group.avgResponseDays ?? null,
        ]);
        row.getCell(7).numFmt = '0.0';
        row.getCell(8).numFmt = '0.0';
        row.eachCell((cell) => {
          cell.border = THIN_BORDER;
          cell.font = { name: 'Calibri', size: 11 };
        });
      }
      sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: 8 } };
      sheet.views = [{ state: 'frozen', ySplit: 3 }];
      return sheet;
    };

    addGroupSheet('Por cliente', 'Cliente', summary.byClient);
    addGroupSheet('Por tipo', 'Tipo de PQR', summary.byType);

    // --- Por estado ---
    const estado = workbook.addWorksheet('Por estado');
    estado.columns = [{ width: 24 }, { width: 16 }, { width: 18 }];
    addSheetTitle(estado, 'Casos por estado', periodLabel, 3);
    styleHeaderRow(estado.addRow(['Estado', 'Recibidos', 'Abiertos ahora']));
    for (const slice of summary.byStatus) {
      const row = estado.addRow([slice.status, slice.received, slice.openNow]);
      row.eachCell((cell) => {
        cell.border = THIN_BORDER;
        cell.font = { name: 'Calibri', size: 11 };
      });
    }

    // --- Serie diaria ---
    const serie = workbook.addWorksheet('Serie diaria');
    serie.columns = [{ width: 16 }, { width: 14 }, { width: 14 }];
    addSheetTitle(serie, 'Recibidos y enviados por día', periodLabel, 3);
    styleHeaderRow(serie.addRow(['Fecha', 'Recibidos', 'Enviados']));
    for (const point of summary.series) {
      const row = serie.addRow([point.date, point.received, point.sent]);
      row.eachCell((cell) => {
        cell.border = THIN_BORDER;
        cell.font = { name: 'Calibri', size: 11 };
      });
    }
    serie.views = [{ state: 'frozen', ySplit: 3 }];

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer as ArrayBuffer);
  }

  async summary(query: ReportPeriodQuery): Promise<ReportSummaryDto> {
    const now = this.clock.now();
    const period = resolvePeriod(query, now);
    const from = bogotaStartOfDay(period.from);
    const toExclusive = bogotaStartOfDay(addDaysToDateKey(period.to, 1));

    const [periodCases, openCases, sentRowsAll, alertRows] = await Promise.all([
      this.reports.listCasesReceivedBetween(from, toExclusive),
      this.reports.listOpenCases(),
      this.reports.listSentResponsesBetween(from, toExclusive),
      this.reports.listAlertsBetween(from, toExclusive),
    ]);
    const sentRows = sentRowsAll.filter((row) => row.sentAt instanceof Date);

    const minYear = Math.min(
      ...[...periodCases, ...openCases].map((row) => row.receivedAt.getUTCFullYear()),
      now.getUTCFullYear(),
    );
    const holidays: HolidaySet = new Set(
      await this.reports.listHolidayKeys(minYear, now.getUTCFullYear() + 1),
    );

    const riskOf = (row: ReportCaseRow): CaseRisk | null =>
      computeCaseRisk({
        status: row.status,
        receivedAt: row.receivedAt,
        internalGoalAt: row.internalGoalAt,
        deadlineAt: row.deadlineAt,
        now,
        holidays,
      });

    // Totales del período + foto operativa actual.
    const totalsCompliance = complianceOf(sentRows);
    const classifiedInPeriod = periodCases.filter(
      (row) => row.classificationStatus === 'CLASSIFIED' || row.deadlineAt !== null,
    ).length;

    let atRiskNow = 0;
    let goalBreachedNow = 0;
    let overdueNow = 0;
    for (const row of openCases) {
      const risk = riskOf(row);
      if (risk === 'AT_RISK') atRiskNow += 1;
      else if (risk === 'GOAL_BREACHED') goalBreachedNow += 1;
      else if (risk === 'OVERDUE') overdueNow += 1;
    }

    const pendingNow = openCases.filter((row) => row.classificationStatus === 'PENDING').length;

    // Por estado.
    const byStatus: ReportStatusSliceDto[] = CASE_STATUSES.map((status) => ({
      status,
      received: periodCases.filter((row) => row.status === status).length,
      openNow: openCases.filter((row) => row.status === status).length,
    }));

    // Por cliente y por tipo (período + foto actual unidas por grupo).
    const buildGroups = (
      idOf: (row: ReportCaseRow) => string | null,
      nameOf: (row: ReportCaseRow) => string | null,
      sentIdOf: (row: ReportSentRow) => string | null,
      sentNameOf: (row: ReportSentRow) => string | null,
    ): ReportGroupSliceDto[] => {
      const groups = new Map<string, GroupAccumulator>();
      const ensure = (id: string | null, name: string | null): GroupAccumulator => {
        const key = id ?? '__sin_clasificar__';
        let group = groups.get(key);
        if (!group) {
          group = {
            id,
            name: name ?? 'Sin clasificar',
            received: 0,
            openNow: 0,
            overdueNow: 0,
            sentRows: [],
          };
          groups.set(key, group);
        } else if (group.name === 'Sin clasificar' && name) {
          group.name = name;
        }
        return group;
      };

      for (const row of periodCases) ensure(idOf(row), nameOf(row)).received += 1;
      for (const row of openCases) {
        const group = ensure(idOf(row), nameOf(row));
        group.openNow += 1;
        if (riskOf(row) === 'OVERDUE') group.overdueNow += 1;
      }
      for (const row of sentRows) ensure(sentIdOf(row), sentNameOf(row)).sentRows.push(row);

      return [...groups.values()]
        .map((group) => ({
          id: group.id,
          name: group.name,
          received: group.received,
          openNow: group.openNow,
          overdueNow: group.overdueNow,
          ...complianceOf(group.sentRows),
        }))
        .sort((a, b) => b.received - a.received || a.name.localeCompare(b.name));
    };

    const byClient = buildGroups(
      (row) => row.clientId,
      (row) => row.clientName,
      (row) => row.clientId,
      (row) => row.clientName,
    );
    const byType = buildGroups(
      (row) => row.pqrTypeId,
      (row) => row.pqrTypeName,
      (row) => row.pqrTypeId,
      (row) => row.pqrTypeName,
    );

    // Carga por auxiliar (foto actual).
    const assigneeMap = new Map<string, ReportAssigneeSliceDto>();
    for (const row of openCases) {
      const key = row.assigneeId ?? '__sin_responsable__';
      let slice = assigneeMap.get(key);
      if (!slice) {
        slice = {
          userId: row.assigneeId,
          name: row.assigneeName ?? 'Sin responsable',
          openAssigned: 0,
          overdueAssigned: 0,
        };
        assigneeMap.set(key, slice);
      }
      slice.openAssigned += 1;
      if (riskOf(row) === 'OVERDUE') slice.overdueAssigned += 1;
    }
    const byAssignee = [...assigneeMap.values()].sort(
      (a, b) => b.overdueAssigned - a.overdueAssigned || b.openAssigned - a.openAssigned,
    );

    // Alertas por umbral en el período.
    const alertCounts = new Map<string, number>();
    for (const row of alertRows) {
      alertCounts.set(row.threshold, (alertCounts.get(row.threshold) ?? 0) + 1);
    }
    const alertsByThreshold = [...alertCounts.entries()]
      .map(([threshold, count]) => ({ threshold, count }))
      .sort((a, b) => a.threshold.localeCompare(b.threshold));

    // Serie diaria del período.
    const receivedByDay = new Map<string, number>();
    for (const row of periodCases) {
      const key = bogotaDateKey(row.receivedAt);
      receivedByDay.set(key, (receivedByDay.get(key) ?? 0) + 1);
    }
    const sentByDay = new Map<string, number>();
    for (const row of sentRows) {
      const key = bogotaDateKey(row.sentAt);
      sentByDay.set(key, (sentByDay.get(key) ?? 0) + 1);
    }
    const series: ReportSummaryDto['series'] = [];
    for (let cursor = period.from; cursor <= period.to; cursor = addDaysToDateKey(cursor, 1)) {
      series.push({
        date: cursor,
        received: receivedByDay.get(cursor) ?? 0,
        sent: sentByDay.get(cursor) ?? 0,
      });
    }

    return {
      generatedAt: now.toISOString(),
      period,
      totals: {
        received: periodCases.length,
        classified: classifiedInPeriod,
        pendingClassification: periodCases.length - classifiedInPeriod,
        sentResponses: totalsCompliance.sentResponses,
        onTimeResponses: totalsCompliance.onTimeResponses,
        complianceRate: totalsCompliance.complianceRate,
        avgResponseDays: totalsCompliance.avgResponseDays,
        openNow: openCases.length,
        overdueNow,
        goalBreachedNow,
        atRiskNow,
        pendingNow,
      },
      byStatus,
      byClient,
      byType,
      byAssignee,
      alertsByThreshold,
      series,
    };
  }
}
