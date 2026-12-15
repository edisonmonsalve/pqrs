import type { CaseStatus } from '@pqr/shared';

export interface ReportCaseRow {
  id: string;
  status: CaseStatus;
  classificationStatus: 'PENDING' | 'CLASSIFIED';
  clientId: string | null;
  clientName: string | null;
  pqrTypeId: string | null;
  pqrTypeName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  receivedAt: Date;
  deadlineAt: Date | null;
  internalGoalAt: Date | null;
}

export interface ReportSentRow {
  caseId: string;
  clientId: string | null;
  clientName: string | null;
  pqrTypeId: string | null;
  pqrTypeName: string | null;
  receivedAt: Date;
  deadlineAt: Date | null;
  sentAt: Date;
}

export interface ReportAlertRow {
  threshold: string;
  createdAt: Date;
}

export interface ReportRepository {
  listCasesReceivedBetween(from: Date, toExclusive: Date): Promise<ReportCaseRow[]>;
  listOpenCases(): Promise<ReportCaseRow[]>;
  listSentResponsesBetween(from: Date, toExclusive: Date): Promise<ReportSentRow[]>;
  listAlertsBetween(from: Date, toExclusive: Date): Promise<ReportAlertRow[]>;
  listHolidayKeys(fromYear: number, toYear: number): Promise<string[]>;
}
