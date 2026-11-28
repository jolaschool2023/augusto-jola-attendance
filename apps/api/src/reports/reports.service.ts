import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';import PDFDocument from 'pdfkit';
import { AccessControlService } from '../common/access/access-control.service';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { SettingsService } from '../common/settings/settings.service';
import {
  dateOnlyFromString,
  localMinutesFor,
  parseLocalTimeToMinutes,
} from '../common/time/school-time';
import { toCsv } from '../common/utils/csv';
import {
  ArrivalsReportQueryDto,
  AttendanceReportQueryDto,
  ClassesReportQueryDto,
  ParticipantsReportQueryDto,
} from './dto/reports.dto';

const MAX_REPORT_ROWS = 10_000;

const reportInclude = {
  participant: {
    select: {
      id: true,
      schoolId: true,
      firstName: true,
      lastName: true,
      type: true,
      studentProfile: {
        select: { classId: true, class: { select: { code: true, name: true } } },
      },
    },
  },
  station: { select: { code: true, name: true } },
  createdBy: { select: { firstName: true, lastName: true } },
  verifiedBy: { select: { firstName: true, lastName: true } },
  _count: { select: { corrections: true } },
} satisfies Prisma.AttendanceRecordInclude;

type ReportRow = Prisma.AttendanceRecordGetPayload<{ include: typeof reportInclude }>;

export interface ExportResult {
  contentType: string;
  filename: string;
  body: string | Buffer;
}

interface LateCutoffs {
  byPolicyId: Map<string, string | null>;
  byParticipantType: Map<string, string | null>;
}

interface LateInfo {
  expectedTime: string | null;
  lateMinutes: number | null;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessControlService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Late cut-offs are resolved from the policy attached to each record so that
   * historical reports keep using the rule in force when the entry happened.
   * Records without a policy fall back to the active policy for their type.
   */
  private async lateCutoffs(rows: ReportRow[]): Promise<LateCutoffs> {
    const policyIds = Array.from(
      new Set(rows.map((row) => row.policyId).filter((id): id is string => Boolean(id))),
    );
    const policies = await this.prisma.attendancePolicy.findMany({
      where: { OR: [{ id: { in: policyIds } }, { active: true }] },
      select: { id: true, participantType: true, lateAfterLocal: true, active: true },
    });
    const byPolicyId = new Map(policies.map((policy) => [policy.id, policy.lateAfterLocal]));
    const byParticipantType = new Map<string, string | null>();
    for (const policy of policies) {
      if (policy.active && !byParticipantType.has(policy.participantType)) {
        byParticipantType.set(policy.participantType, policy.lateAfterLocal);
      }
    }
    return { byPolicyId, byParticipantType };
  }

  private lateInfo(row: ReportRow, timezone: string, cutoffs: LateCutoffs): LateInfo {
    if (row.eventType !== 'ENTRY') return { expectedTime: null, lateMinutes: null };
    const expectedTime =
      row.policyId && cutoffs.byPolicyId.has(row.policyId)
        ? cutoffs.byPolicyId.get(row.policyId) ?? null
        : cutoffs.byParticipantType.get(row.participant.type) ?? null;
    const cutoff = parseLocalTimeToMinutes(expectedTime);
    if (cutoff === null) return { expectedTime, lateMinutes: null };
    return {
      expectedTime,
      lateMinutes: Math.max(0, localMinutesFor(row.occurredAt, timezone) - cutoff),
    };
  }

  async attendanceReport(user: AuthUser, query: AttendanceReportQueryDto) {
    if (query.format !== 'json' && !user.permissions.includes(PERMISSIONS.REPORTS_EXPORT)) {
      throw new ForbiddenException('You do not have permission to export reports');
    }

    const extra: Prisma.AttendanceRecordWhereInput = {
      ...(query.date ? { schoolDate: this.parseDate(query.date, 'date') } : {}),
      ...(query.from || query.to
        ? {
            schoolDate: {
              ...(query.from ? { gte: this.parseDate(query.from, 'from') } : {}),
              ...(query.to ? { lte: this.parseDate(query.to, 'to') } : {}),
            },
          }
        : {}),
      ...(query.participantId ? { participantId: query.participantId } : {}),
      ...(query.classId ? { participant: { studentProfile: { classId: query.classId } } } : {}),
      ...(query.eventType ? { eventType: query.eventType } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.method ? { method: query.method } : {}),
      ...(query.stationId ? { stationId: query.stationId } : {}),
      ...(query.includeVoided ? {} : { voidedAt: null }),
    };

    const where = await this.access.attendanceScope(user, extra);
    const rows = await this.prisma.attendanceRecord.findMany({
      where,
      include: reportInclude,
      orderBy: [{ schoolDate: 'asc' }, { occurredAt: 'asc' }],
      take: MAX_REPORT_ROWS + 1,
    });
    if (rows.length > MAX_REPORT_ROWS) {
      throw new BadRequestException(
        `The report exceeds ${MAX_REPORT_ROWS} rows. Narrow the date range or filters.`,
      );
    }

    const timezone = await this.settings.getSchoolTimezone();
    const schoolName = await this.settings.getString('school.name');
    const cutoffs = await this.lateCutoffs(rows);
    const summary = this.summarize(rows);

    if (query.format === 'json') {
      return {
        generatedAt: new Date().toISOString(),
        schoolName,
        timezone,
        filters: query,
        summary,
        rows: rows.map((row) => this.toRow(row, timezone, cutoffs)),
      };
    }

    await this.audit.record({
      actorUserId: user.userId,
      action: AUDIT_ACTIONS.REPORT_EXPORTED,
      entityType: 'AttendanceReport',
      metadata: {
        format: query.format,
        from: query.from ?? query.date ?? null,
        to: query.to ?? query.date ?? null,
        rows: rows.length,
      },
    });

    const filename = `jola-attendance-${query.from ?? query.date ?? 'all'}-${query.to ?? query.date ?? 'all'}`;
    if (query.format === 'csv') {
      const columns = [
        { key: 'date', label: 'Date' },
        { key: 'time', label: 'Time' },
        { key: 'schoolId', label: 'School ID' },
        { key: 'participant', label: 'Participant' },
        { key: 'type', label: 'Type' },
        { key: 'className', label: 'Class' },
        { key: 'eventType', label: 'Event' },
        { key: 'status', label: 'Status' },
        { key: 'expectedTime', label: 'Expected by' },
        { key: 'lateMinutes', label: 'Minutes late' },
        { key: 'method', label: 'Method' },
        { key: 'station', label: 'Station' },
        { key: 'recordedBy', label: 'Recorded by' },
        { key: 'verifiedBy', label: 'Verified by' },
        { key: 'corrected', label: 'Corrected' },
        { key: 'voided', label: 'Voided' },
      ];
      return {
        contentType: 'text/csv; charset=utf-8',
        filename: `${filename}.csv`,
        body: toCsv(columns, rows.map((row) => this.toRow(row, timezone, cutoffs))),
      } satisfies ExportResult;
    }

    return {
      contentType: 'application/pdf',
      filename: `${filename}.pdf`,
      body: await this.buildPdf(schoolName, timezone, summary, rows, cutoffs),
    } satisfies ExportResult;
  }

  /**
   * Per-student arrival report: actual server-recorded entry time, the cut-off
   * in force for that record, and the resulting minutes late. Absence is never
   * inferred here; only real ENTRY records are reported.
   */
  async arrivalsReport(user: AuthUser, query: ArrivalsReportQueryDto) {
    if (query.format === 'csv' && !user.permissions.includes(PERMISSIONS.REPORTS_EXPORT)) {
      throw new ForbiddenException('You do not have permission to export reports');
    }

    const extra: Prisma.AttendanceRecordWhereInput = {
      eventType: 'ENTRY',
      voidedAt: null,
      ...(query.date ? { schoolDate: this.parseDate(query.date, 'date') } : {}),
      ...(query.from || query.to
        ? {
            schoolDate: {
              ...(query.from ? { gte: this.parseDate(query.from, 'from') } : {}),
              ...(query.to ? { lte: this.parseDate(query.to, 'to') } : {}),
            },
          }
        : {}),
      ...(query.participantId ? { participantId: query.participantId } : {}),
      ...(query.classId ? { participant: { studentProfile: { classId: query.classId } } } : {}),
    };

    const where = await this.access.attendanceScope(user, extra);
    const rows = await this.prisma.attendanceRecord.findMany({
      where,
      include: reportInclude,
      orderBy: [{ schoolDate: 'asc' }, { occurredAt: 'asc' }],
      take: MAX_REPORT_ROWS + 1,
    });
    if (rows.length > MAX_REPORT_ROWS) {
      throw new BadRequestException(
        `The report exceeds ${MAX_REPORT_ROWS} rows. Narrow the date range or filters.`,
      );
    }

    const timezone = await this.settings.getSchoolTimezone();
    const schoolName = await this.settings.getString('school.name');
    const cutoffs = await this.lateCutoffs(rows);
    const entries = rows.map((row) => {
      const view = this.toRow(row, timezone, cutoffs);
      return {
        participantId: row.participantId,
        classId: row.participant.studentProfile?.classId ?? null,
        date: view.date,
        entryTime: view.time,
        schoolId: view.schoolId,
        participant: view.participant,
        className: view.className,
        expectedTime: view.expectedTime,
        lateMinutes: view.lateMinutes,
        status: view.status,
        method: view.method,
        station: view.station,
        recordedBy: view.recordedBy,
      };
    });

    const delayValues = entries
      .map((entry) => entry.lateMinutes)
      .filter((value): value is number => value !== null && value > 0);
    const delayTotal = delayValues.reduce((total, value) => total + value, 0);
    const summary = {
      totalEntries: entries.length,
      onTime: entries.filter((entry) => entry.lateMinutes === 0).length,
      late: delayValues.length,
      withoutPolicy: entries.filter((entry) => entry.lateMinutes === null).length,
      averageLateMinutes: delayValues.length
        ? Math.round((delayTotal / delayValues.length) * 10) / 10
        : 0,
      maxLateMinutes: delayValues.reduce((max, value) => Math.max(max, value), 0),
    };
    const visibleRows = query.onlyLate
      ? entries.filter((entry) => entry.lateMinutes !== null && entry.lateMinutes > 0)
      : entries;

    if (query.format === 'json') {
      return {
        generatedAt: new Date().toISOString(),
        schoolName,
        timezone,
        filters: query,
        summary,
        rows: visibleRows,
      };
    }

    await this.audit.record({
      actorUserId: user.userId,
      action: AUDIT_ACTIONS.REPORT_EXPORTED,
      entityType: 'ArrivalsReport',
      metadata: {
        format: query.format,
        from: query.from ?? query.date ?? null,
        to: query.to ?? query.date ?? null,
        rows: visibleRows.length,
      },
    });

    const columns = [
      { key: 'date', label: 'Date' },
      { key: 'schoolId', label: 'School ID' },
      { key: 'participant', label: 'Student' },
      { key: 'className', label: 'Class' },
      { key: 'entryTime', label: 'Entry time' },
      { key: 'expectedTime', label: 'Expected by' },
      { key: 'lateMinutes', label: 'Minutes late' },
      { key: 'status', label: 'Status' },
      { key: 'method', label: 'Method' },
      { key: 'station', label: 'Station' },
      { key: 'recordedBy', label: 'Recorded by' },
    ];
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `jola-arrivals-${query.from ?? query.date ?? 'all'}-${query.to ?? query.date ?? 'all'}.csv`,
      body: toCsv(columns, visibleRows),
    } satisfies ExportResult;
  }

  async participantsReport(user: AuthUser, query: ParticipantsReportQueryDto) {
    const scope = await this.access.participantScope(user);
    const where: Prisma.ParticipantWhereInput = {
      AND: [
        scope,
        {
          ...(query.type ? { type: query.type } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.classId ? { studentProfile: { classId: query.classId } } : {}),
          ...(query.search
            ? {
                OR: [
                  { schoolId: { contains: query.search } },
                  { firstName: { contains: query.search } },
                  { lastName: { contains: query.search } },
                ],
              }
            : {}),
        },
      ],
    };
    const participants = await this.prisma.participant.findMany({
      where,
      select: {
        id: true,
        schoolId: true,
        firstName: true,
        lastName: true,
        type: true,
        status: true,
        studentProfile: { select: { class: { select: { code: true, name: true } } } },
        _count: { select: { attendanceRecords: true } },
      },
      orderBy: [{ type: 'asc' }, { lastName: 'asc' }],
      take: MAX_REPORT_ROWS,
    });

    const byType: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    for (const participant of participants) {
      byType[participant.type] = (byType[participant.type] ?? 0) + 1;
      byStatus[participant.status] = (byStatus[participant.status] ?? 0) + 1;
    }
    return {
      generatedAt: new Date().toISOString(),
      total: participants.length,
      byType,
      byStatus,
      participants,
    };
  }

  async classesReport(user: AuthUser, query: ClassesReportQueryDto) {
    const where: Prisma.SchoolClassWhereInput = {
      ...(query.academicYear ? { academicYear: query.academicYear } : {}),
      ...(query.year ? { academicYear: { contains: String(query.year) } } : {}),
    };
    if (!this.access.isPrivileged(user)) {
      where.id = { in: await this.access.assignedClassIds(user) };
    }
    const classes = await this.prisma.schoolClass.findMany({
      where,
      select: {
        id: true,
        code: true,
        name: true,
        academicYear: true,
        level: true,
        active: true,
        _count: { select: { students: true, teacherAssignments: true } },
      },
      orderBy: [{ academicYear: 'desc' }, { name: 'asc' }],
    });
    return { generatedAt: new Date().toISOString(), total: classes.length, classes };
  }

  private toRow(row: ReportRow, timezone: string, cutoffs: LateCutoffs) {
    const className = row.participant.studentProfile?.class;
    const { expectedTime, lateMinutes } = this.lateInfo(row, timezone, cutoffs);
    const dateTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(row.occurredAt);
    const part = (type: string) => dateTime.find((entry) => entry.type === type)?.value ?? '';
    return {
      date: `${part('year')}-${part('month')}-${part('day')}`,
      time: `${part('hour')}:${part('minute')}:${part('second')}`,
      schoolId: row.participant.schoolId,
      participant: `${row.participant.firstName} ${row.participant.lastName}`,
      type: row.participant.type,
      className: className ? `${className.code} — ${className.name}` : '',
      eventType: row.eventType,
      status: row.status,
      expectedTime,
      lateMinutes,
      method: row.method,
      station: row.station ? `${row.station.code} — ${row.station.name}` : '',
      recordedBy: row.createdBy ? `${row.createdBy.firstName} ${row.createdBy.lastName}` : '',
      verifiedBy: row.verifiedBy ? `${row.verifiedBy.firstName} ${row.verifiedBy.lastName}` : '',
      corrected: row._count.corrections > 0 ? 'Yes' : 'No',
      voided: row.voidedAt ? 'Yes' : 'No',
    };
  }

  private summarize(rows: ReportRow[]) {
    const byStatus: Record<string, number> = {};
    const byMethod: Record<string, number> = {};
    const byEventType: Record<string, number> = {};
    let corrected = 0;
    for (const row of rows) {
      byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
      byMethod[row.method] = (byMethod[row.method] ?? 0) + 1;
      byEventType[row.eventType] = (byEventType[row.eventType] ?? 0) + 1;
      if (row._count.corrections > 0) corrected += 1;
    }
    return { total: rows.length, corrected, byStatus, byMethod, byEventType };
  }

  private async buildPdf(
    schoolName: string,
    timezone: string,
    summary: ReturnType<ReportsService['summarize']>,
    rows: ReportRow[],
    cutoffs: LateCutoffs,
  ): Promise<Buffer> {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    const finished = new Promise<void>((resolve) => doc.on('end', () => resolve()));

    const columns = [
      { label: 'Date', width: 62 },
      { label: 'Time', width: 56 },
      { label: 'School ID', width: 62 },
      { label: 'Participant', width: 100 },
      { label: 'Type', width: 48 },
      { label: 'Class', width: 80 },
      { label: 'Event', width: 42 },
      { label: 'Status', width: 72 },
      { label: 'Late min', width: 52 },
      { label: 'Method', width: 50 },
      { label: 'Station', width: 75 },
      { label: 'Corrected', width: 52 },
    ];
    const left = doc.page.margins.left;
    const rowHeight = 14;
    const tableWidth = columns.reduce((total, column) => total + column.width, 0);

    const drawHeader = () => {
      let x = left;
      const y = doc.y;
      doc.font('Helvetica-Bold').fontSize(7);
      for (const column of columns) {
        doc.text(column.label, x, y, { width: column.width, lineBreak: false, ellipsis: true });
        x += column.width;
      }
      doc
        .moveTo(left, y + 11)
        .lineTo(left + tableWidth, y + 11)
        .strokeColor('#999999')
        .stroke();
      doc.y = y + 15;
    };

    doc.font('Helvetica-Bold').fontSize(16).text(schoolName, { align: 'left' });
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(`Attendance report — generated ${new Date().toISOString()} (times in ${timezone})`);
    doc
      .fontSize(8)
      .text(
        `Records: ${summary.total} | Corrected: ${summary.corrected} | ` +
          Object.entries(summary.byEventType)
            .map(([key, value]) => `${key}: ${value}`)
            .join(' | '),
      );
    doc.moveDown(0.6);
    drawHeader();

    doc.font('Helvetica').fontSize(7);
    for (const row of rows) {
      if (doc.y > doc.page.height - doc.page.margins.bottom - rowHeight) {
        doc.addPage();
        drawHeader();
        doc.font('Helvetica').fontSize(7);
      }
      const view = this.toRow(row, timezone, cutoffs);
      const values = [
        view.date,
        view.time,
        view.schoolId,
        view.participant,
        view.type,
        view.className,
        view.eventType,
        view.status,
        view.lateMinutes === null ? '—' : String(view.lateMinutes),
        view.method,
        view.station,
        view.corrected,
      ];
      let x = left;
      const y = doc.y;
      values.forEach((value, index) => {
        doc.text(value, x, y, {
          width: columns[index].width,
          lineBreak: false,
          ellipsis: true,
        });
        x += columns[index].width;
      });
      doc.y = y + rowHeight;
    }

    if (rows.length === 0) {
      doc.font('Helvetica').fontSize(9).text('No attendance records matched the filters.');
    }

    doc.end();
    await finished;
    return Buffer.concat(chunks);
  }

  private parseDate(value: string, field: string): Date {
    try {
      return dateOnlyFromString(value);
    } catch {
      throw new BadRequestException(`${field} must be a valid YYYY-MM-DD date`);
    }
  }
}
