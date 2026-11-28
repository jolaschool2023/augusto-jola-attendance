import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreateStationDto, StationsQueryDto, UpdateStationDto } from './dto/stations.dto';
import { StationsService } from './stations.service';

@ApiTags('Attendance stations')
@ApiBearerAuth()
@Controller('attendance-stations')
export class StationsController {
  constructor(private readonly stations: StationsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.STATIONS_READ)
  list(@Query() query: StationsQueryDto) {
    return this.stations.list(query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.STATIONS_MANAGE)
  create(@Body() dto: CreateStationDto, @CurrentUser() user: AuthUser) {
    return this.stations.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.STATIONS_MANAGE)
  update(@Param('id') id: string, @Body() dto: UpdateStationDto, @CurrentUser() user: AuthUser) {
    return this.stations.update(id, dto, user);
  }
}
