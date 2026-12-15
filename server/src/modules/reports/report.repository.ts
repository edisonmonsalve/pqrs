import { and, asc, eq, gte, inArray, lt, lte } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Database } from '../../infra/db/client.js';
import {
  alerts,
  caseResponses,
  cases,
  clients,
  holidays,
  pqrTypes,
  users,
} from '../../infra/db/schema.js';
import type {
  ReportAlertRow,
  ReportCaseRow,
  ReportRepository,
  ReportSentRow,
} from './report.types.js';

const assigneeUsers = alias(users, 'report_assignee');

const caseSelection = {
  id: cases.id,
  status: cases.status,
  classificationStatus: cases.classificationStatus,
  clientId: cases.clientId,
  clientName: clients.name,
  pqrTypeId: cases.pqrTypeId,
  pqrTypeName: pqrTypes.name,
  assigneeId: cases.assigneeId,
  assigneeName: assigneeUsers.fullName,
  receivedAt: cases.receivedAt,
  deadlineAt: cases.deadlineAt,
  internalGoalAt: cases.internalGoalAt,
};

const OPEN_STATUSES = ['RADICADA', 'ASIGNADA', 'EN_GESTION', 'REABIERTA'] as const;

export class DrizzleReportRepository implements ReportRepository {
  constructor(private readonly db: Database) {}

  private caseQuery() {
    return this.db
      .select(caseSelection)
      .from(cases)
      .leftJoin(clients, eq(cases.clientId, clients.id))
      .leftJoin(pqrTypes, eq(cases.pqrTypeId, pqrTypes.id))
      .leftJoin(assigneeUsers, eq(cases.assigneeId, assigneeUsers.id));
  }

  async listCasesReceivedBetween(from: Date, toExclusive: Date): Promise<ReportCaseRow[]> {
    return this.caseQuery()
      .where(and(gte(cases.receivedAt, from), lt(cases.receivedAt, toExclusive)))
      .orderBy(asc(cases.receivedAt));
  }

  async listOpenCases(): Promise<ReportCaseRow[]> {
    return this.caseQuery()
      .where(inArray(cases.status, [...OPEN_STATUSES]))
      .orderBy(asc(cases.receivedAt));
  }

  async listSentResponsesBetween(from: Date, toExclusive: Date): Promise<ReportSentRow[]> {
    const rows = await this.db
      .select({
        caseId: caseResponses.caseId,
        clientId: cases.clientId,
        clientName: clients.name,
        pqrTypeId: cases.pqrTypeId,
        pqrTypeName: pqrTypes.name,
        receivedAt: cases.receivedAt,
        deadlineAt: cases.deadlineAt,
        sentAt: caseResponses.sentAt,
      })
      .from(caseResponses)
      .innerJoin(cases, eq(caseResponses.caseId, cases.id))
      .leftJoin(clients, eq(cases.clientId, clients.id))
      .leftJoin(pqrTypes, eq(cases.pqrTypeId, pqrTypes.id))
      .where(
        and(
          eq(caseResponses.status, 'SENT'),
          gte(caseResponses.sentAt, from),
          lt(caseResponses.sentAt, toExclusive),
        ),
      )
      .orderBy(asc(caseResponses.sentAt));

    return rows.flatMap((row) => (row.sentAt ? [{ ...row, sentAt: row.sentAt }] : []));
  }

  async listAlertsBetween(from: Date, toExclusive: Date): Promise<ReportAlertRow[]> {
    return this.db
      .select({ threshold: alerts.threshold, createdAt: alerts.createdAt })
      .from(alerts)
      .where(and(gte(alerts.createdAt, from), lt(alerts.createdAt, toExclusive)))
      .orderBy(asc(alerts.createdAt));
  }

  async listHolidayKeys(fromYear: number, toYear: number): Promise<string[]> {
    const rows = await this.db
      .select({ date: holidays.date })
      .from(holidays)
      .where(and(gte(holidays.year, fromYear), lte(holidays.year, toYear)));
    return rows.map((row) => row.date);
  }
}
