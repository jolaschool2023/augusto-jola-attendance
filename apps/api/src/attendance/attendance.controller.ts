import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { AttendanceService } from './attendance.service';
import {
  AttendanceQueryDto,
  CorrectionDto,
  IdentifyDto,
  ManualAttendanceDto,
  VerifyAttendanceDto,
} from './dto/attendance.dto';

@ApiTags('Attendance')
@ApiBearerAuth()
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ATTENDANCE_READ)
  list(@Query() query: AttendanceQueryDto, @CurrentUser() user: AuthUser) {
    return this.attendance.list(user, query);
  }

  @Post('manual')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_MANUAL)
  manual(@Body() dto: ManualAttendanceDto, @CurrentUser() user: AuthUser) {
    return this.attendance.manual(user, dto);
  }

  @Post('identify')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_CAMERA, PERMISSIONS.STATIONS_OPERATE)
  identify(@Body() dto: IdentifyDto, @CurrentUser() user: AuthUser) {
    return this.attendance.identify(user, dto);
  }

  @Post('verify')
  @RequirePermissions(
    PERMISSIONS.ATTENDANCE_VERIFY,
    PERMISSIONS.ATTENDANCE_CAMERA,
    PERMISSIONS.STATIONS_OPERATE,
  )
  verify(@Body() dto: VerifyAttendanceDto, @CurrentUser() user: AuthUser) {
    return this.attendance.verify(user, dto);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_READ)
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.attendance.get(id, user);
  }

  @Patch(':id/correction')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_CORRECT)
  correct(@Param('id') id: string, @Body() dto: CorrectionDto, @CurrentUser() user: AuthUser) {
    return this.attendance.correct(id, user, dto);
  }
}
