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
