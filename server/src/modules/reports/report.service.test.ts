import { describe, expect, it } from 'vitest';
import type { Clock } from '../../infra/clock.js';
import type {
  ReportAlertRow,
  ReportCaseRow,
  ReportRepository,
  ReportSentRow,
} from './report.types.js';
import { ReportService } from './report.service.js';

const fixedClock: Clock = { now: () => new Date('2026-01-15T12:00:00.000Z') };

const CLIENT_ACU = '11111111-1111-4111-8111-111111111111';
const CLIENT_SUR = '22222222-2222-4222-8222-222222222222';
const TYPE_PET = '33333333-3333-4333-8333-333333333333';
const TYPE_REC = '44444444-4444-4444-8444-444444444444';
const TYPE_QUE = '55555555-5555-4555-8555-555555555555';
const USER_ANA = '66666666-6666-4666-8666-666666666666';
const USER_LUIS = '77777777-7777-4777-8777-777777777777';

function makeCase(overrides: Partial<ReportCaseRow>): ReportCaseRow {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    status: 'EN_GESTION',
    classificationStatus: 'CLASSIFIED',
    clientId: CLIENT_ACU,
    clientName: 'Acuacar',
    pqrTypeId: TYPE_PET,
    pqrTypeName: 'Petición',
    assigneeId: USER_ANA,
    assigneeName: 'Ana',
    receivedAt: new Date('2026-01-05T15:00:00.000Z'),
    deadlineAt: new Date('2026-01-26T15:00:00.000Z'),
    internalGoalAt: new Date('2026-01-19T15:00:00.000Z'),
    ...overrides,
  };
}

class FakeReports implements ReportRepository {
  periodCases: ReportCaseRow[] = [];
  openCases: ReportCaseRow[] = [];
  sentRows: ReportSentRow[] = [];
  alertRows: ReportAlertRow[] = [];

  async listCasesReceivedBetween(): Promise<ReportCaseRow[]> {
    return this.periodCases;
  }

  async listOpenCases(): Promise<ReportCaseRow[]> {
    return this.openCases;
  }

  async listSentResponsesBetween(): Promise<ReportSentRow[]> {
    return this.sentRows;
  }

  async listAlertsBetween(): Promise<ReportAlertRow[]> {
    return this.alertRows;
  }

  async listHolidayKeys(): Promise<string[]> {
    return [];
  }
}

function makeService() {
  const repository = new FakeReports();
  const service = new ReportService({ reports: repository, clock: fixedClock });
  return { service, repository };
}

describe('ReportService (RF-27)', () => {
  it('summarizes period totals, compliance, groups and workload', async () => {
    const { service, repository } = makeService();

    const c1 = makeCase({ id: 'case-1' });
    const c2 = makeCase({
      id: 'case-2',
      status: 'RADICADA',
      classificationStatus: 'PENDING',
      clientId: null,
      clientName: null,
      pqrTypeId: TYPE_REC,
      pqrTypeName: 'Reclamo',
      assigneeId: null,
      assigneeName: null,
      receivedAt: new Date('2026-01-10T15:00:00.000Z'),
      deadlineAt: null,
      internalGoalAt: null,
    });
    // c2 es una fila del período sin clasificar; para el grupo por cliente
    // cuenta en «Sin clasificar», pero en este escenario lo dejamos en ACU
    // para verificar el bucket nulo explícitamente abajo.
    const c3 = makeCase({
      id: 'case-3',
      status: 'RESPONDIDA',
      clientId: CLIENT_SUR,
      clientName: 'Surtigas',
      pqrTypeId: TYPE_QUE,
      pqrTypeName: 'Queja',
      receivedAt: new Date('2026-01-02T15:00:00.000Z'),
      deadlineAt: new Date('2026-01-20T15:00:00.000Z'),
      internalGoalAt: new Date('2026-01-16T15:00:00.000Z'),
    });
    const c4 = makeCase({
      id: 'case-4',
      status: 'ASIGNADA',
      clientId: CLIENT_SUR,
      clientName: 'Surtigas',
      assigneeId: USER_LUIS,
      assigneeName: 'Luis',
      receivedAt: new Date('2025-12-20T15:00:00.000Z'),
      deadlineAt: new Date('2026-01-13T15:00:00.000Z'),
      internalGoalAt: new Date('2026-01-09T15:00:00.000Z'),
    });

    repository.periodCases = [c1, c2, c3];
    repository.openCases = [c1, c2, c4];
    repository.sentRows = [
      {
        caseId: 'case-3',
        clientId: CLIENT_SUR,
        clientName: 'Surtigas',
        pqrTypeId: TYPE_QUE,
        pqrTypeName: 'Queja',
        receivedAt: c3.receivedAt,
        deadlineAt: c3.deadlineAt,
        sentAt: new Date('2026-01-06T15:00:00.000Z'),
      },
      {
        caseId: 'case-1',
        clientId: CLIENT_ACU,
        clientName: 'Acuacar',
        pqrTypeId: TYPE_PET,
        pqrTypeName: 'Petición',
        receivedAt: c1.receivedAt,
        deadlineAt: c1.deadlineAt,
        sentAt: new Date('2026-01-14T15:00:00.000Z'),
      },
      {
        caseId: 'case-4',
        clientId: CLIENT_SUR,
        clientName: 'Surtigas',
        pqrTypeId: TYPE_PET,
        pqrTypeName: 'Petición',
        receivedAt: c4.receivedAt,
        deadlineAt: c4.deadlineAt,
        sentAt: new Date('2026-01-14T15:00:00.000Z'),
      },
    ];
    repository.alertRows = [
      { threshold: '70', createdAt: new Date('2026-01-10T10:00:00.000Z') },
      { threshold: 'OVERDUE', createdAt: new Date('2026-01-12T10:00:00.000Z') },
      { threshold: 'OVERDUE', createdAt: new Date('2026-01-13T10:00:00.000Z') },
    ];

    const summary = await service.summary({});

    expect(summary.period).toEqual({ from: '2025-12-17', to: '2026-01-15' });
    expect(summary.totals.received).toBe(3);
    expect(summary.totals.classified).toBe(2);
    expect(summary.totals.pendingClassification).toBe(1);
    expect(summary.totals.sentResponses).toBe(3);
    expect(summary.totals.onTimeResponses).toBe(2);
    expect(summary.totals.complianceRate).toBe(66.7);
    expect(summary.totals.avgResponseDays).toBe(12.7);
    expect(summary.totals.openNow).toBe(3);
    expect(summary.totals.overdueNow).toBe(1);
    expect(summary.totals.atRiskNow).toBe(1);
    expect(summary.totals.goalBreachedNow).toBe(0);
    expect(summary.totals.pendingNow).toBe(1);

    const acu = summary.byClient.find((group) => group.id === CLIENT_ACU);
    expect(acu).toMatchObject({
      name: 'Acuacar',
      received: 1,
      openNow: 1,
      sentResponses: 1,
      complianceRate: 100,
      avgResponseDays: 9,
    });
    const sinClasificar = summary.byClient.find((group) => group.id === null);
    expect(sinClasificar).toMatchObject({ name: 'Sin clasificar', received: 1 });
    const sur = summary.byClient.find((group) => group.id === CLIENT_SUR);
    expect(sur).toMatchObject({
      received: 1,
      openNow: 1,
      overdueNow: 1,
      sentResponses: 2,
      onTimeResponses: 1,
      complianceRate: 50,
      avgResponseDays: 14.5,
    });

    expect(summary.byAssignee[0]).toMatchObject({
      name: 'Luis',
      openAssigned: 1,
      overdueAssigned: 1,
    });
    expect(summary.byAssignee.map((slice) => slice.name)).toContain('Ana');
    expect(summary.byAssignee.map((slice) => slice.name)).toContain('Sin responsable');

    expect(summary.alertsByThreshold).toEqual([
      { threshold: '70', count: 1 },
      { threshold: 'OVERDUE', count: 2 },
    ]);

    expect(summary.series).toHaveLength(30);
    expect(summary.series.find((point) => point.date === '2026-01-05')).toMatchObject({
      received: 1,
    });
    expect(summary.series.find((point) => point.date === '2026-01-14')).toMatchObject({
      sent: 2,
    });
  });

  it('returns null compliance and averages when there is no data', async () => {
    const { service } = makeService();

    const summary = await service.summary({ from: '2026-01-01', to: '2026-01-03' });

    expect(summary.period).toEqual({ from: '2026-01-01', to: '2026-01-03' });
    expect(summary.totals.received).toBe(0);
    expect(summary.totals.complianceRate).toBeNull();
    expect(summary.totals.avgResponseDays).toBeNull();
    expect(summary.series).toEqual([
      { date: '2026-01-01', received: 0, sent: 0 },
      { date: '2026-01-02', received: 0, sent: 0 },
      { date: '2026-01-03', received: 0, sent: 0 },
    ]);
    expect(summary.byClient).toEqual([]);
    expect(summary.byAssignee).toEqual([]);
  });

  it('builds a corporate XLSX workbook from the summary', async () => {
    const { service } = makeService();
    const summary = await service.summary({ from: '2026-01-01', to: '2026-01-07' });
    const buffer = await service.toMonthlyWorkbook(summary);

    // Todo XLSX es un ZIP: debe empezar con la firma PK.
    expect(buffer.subarray(0, 2).toString('latin1')).toBe('PK');

    const ExcelJS = (await import('exceljs')).default;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      'Resumen',
      'Por cliente',
      'Por tipo',
      'Por estado',
      'Serie diaria',
    ]);
    const resumen = workbook.getWorksheet('Resumen')!;
    expect(String(resumen.getCell('A1').value)).toContain('Discol S.A.S.');
    expect(resumen.getCell('A4').value).toBe('Casos recibidos en el período');
  });

  it('respects an explicit period over the 30-day default', async () => {
    const { service } = makeService();

    const summary = await service.summary({ from: '2026-01-01', to: '2026-01-07' });

    expect(summary.period).toEqual({ from: '2026-01-01', to: '2026-01-07' });
    expect(summary.series).toHaveLength(7);
  });
});
