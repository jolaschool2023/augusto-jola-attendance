import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import {
  ArrivalsReportQueryDto,
  AttendanceReportQueryDto,
  ClassesReportQueryDto,
  ParticipantsReportQueryDto,
} from './dto/reports.dto';
import { ReportsService, type ExportResult } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('attendance')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @ApiProduces('application/json', 'text/csv', 'application/pdf')
  async attendance(
    @Query() query: AttendanceReportQueryDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.reports.attendanceReport(user, query);
    if (!('contentType' in result)) return result;
    const exportResult = result as ExportResult;

    response.setHeader('Content-Type', exportResult.contentType);
    response.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
    return exportResult.body;
  }

  @Get('arrivals')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  @ApiProduces('application/json', 'text/csv')
  async arrivals(
    @Query() query: ArrivalsReportQueryDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.reports.arrivalsReport(user, query);
    if (!('contentType' in result)) return result;
    const exportResult = result as ExportResult;
    response.setHeader('Content-Type', exportResult.contentType);
    response.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
    return exportResult.body;
  }

  @Get('participants')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  participants(@Query() query: ParticipantsReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.participantsReport(user, query);
  }

  @Get('classes')
  @RequirePermissions(PERMISSIONS.REPORTS_READ)
  classes(@Query() query: ClassesReportQueryDto, @CurrentUser() user: AuthUser) {
    return this.reports.classesReport(user, query);
  }
}
