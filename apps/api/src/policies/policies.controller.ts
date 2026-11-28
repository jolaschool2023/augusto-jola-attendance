import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CreatePolicyDto, UpdatePolicyDto } from './dto/policies.dto';
import { PoliciesService } from './policies.service';

@ApiTags('Attendance policies')
@ApiBearerAuth()
@Controller('attendance-policies')
export class PoliciesController {
  constructor(private readonly policies: PoliciesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.POLICIES_READ)
  list() {
    return this.policies.list();
  }

  @Post()
  @RequirePermissions(PERMISSIONS.POLICIES_MANAGE)
  create(@Body() dto: CreatePolicyDto, @CurrentUser() user: AuthUser) {
    return this.policies.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.POLICIES_MANAGE)
  update(@Param('id') id: string, @Body() dto: UpdatePolicyDto, @CurrentUser() user: AuthUser) {
    return this.policies.update(id, dto, user);
  }
}
