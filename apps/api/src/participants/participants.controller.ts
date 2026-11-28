import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import {
  CreateParticipantDto,
  GuardianLinkDto,
  ParticipantsQueryDto,
  UpdateParticipantDto,
} from './dto/participants.dto';
import { ParticipantsService } from './participants.service';

@ApiTags('Participants')
@ApiBearerAuth()
@Controller('participants')
export class ParticipantsController {
  constructor(private readonly participants: ParticipantsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PARTICIPANTS_READ)
  list(@Query() query: ParticipantsQueryDto, @CurrentUser() user: AuthUser) {
    return this.participants.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.PARTICIPANTS_READ)
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.participants.get(id, user);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.PARTICIPANTS_MANAGE)
  create(@Body() dto: CreateParticipantDto, @CurrentUser() user: AuthUser) {
    return this.participants.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.PARTICIPANTS_MANAGE)
  update(
    @Param('id') id: string,
    @Body() dto: UpdateParticipantDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.participants.update(id, dto, user);
  }

  @Post(':id/guardians')
  @RequirePermissions(PERMISSIONS.PARTICIPANTS_MANAGE)
  addGuardian(
    @Param('id') id: string,
    @Body() dto: GuardianLinkDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.participants.addGuardian(id, dto, user);
  }

  @Delete(':id/guardians/:linkId')
  @RequirePermissions(PERMISSIONS.PARTICIPANTS_MANAGE)
  removeGuardian(
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.participants.removeGuardian(id, linkId, user);
  }
}
