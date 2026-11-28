import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { BiometricService } from './biometric.service';
import {
  BiometricQueryDto,
  ConfirmDeletionDto,
  DeletionRequestDto,
  EnrollBiometricDto,
  GrantAuthorizationDto,
  RevokeAuthorizationDto,
} from './dto/biometric.dto';

@ApiTags('Biometric administration')
@ApiBearerAuth()
@Controller('biometric')
export class BiometricController {
  constructor(private readonly biometric: BiometricService) {}

  @Get('authorizations')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_READ)
  list(@Query() query: BiometricQueryDto) {
    return this.biometric.listAuthorizations(query);
  }

  @Post('authorizations')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_MANAGE)
  grant(@Body() dto: GrantAuthorizationDto, @CurrentUser() user: AuthUser) {
    return this.biometric.grantAuthorization(dto, user);
  }

  @Post('authorizations/:id/revoke')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_MANAGE)
  revoke(
    @Param('id') id: string,
    @Body() dto: RevokeAuthorizationDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.biometric.revokeAuthorization(id, dto, user);
  }

  @Post('enrollments')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_ENROLL)
  enroll(@Body() dto: EnrollBiometricDto, @CurrentUser() user: AuthUser) {
    return this.biometric.enroll(dto, user);
  }

  @Get('templates/:id')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_READ)
  template(@Param('id') id: string) {
    return this.biometric.getTemplateMetadata(id);
  }

  @Post('templates/:id/deletion-request')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_DELETE)
  requestDeletion(
    @Param('id') id: string,
    @Body() dto: DeletionRequestDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.biometric.requestDeletion(id, dto, user);
  }

  @Delete('templates/:id')
  @RequirePermissions(PERMISSIONS.BIOMETRIC_DELETE)
  confirmDeletion(
    @Param('id') id: string,
    @Body() dto: ConfirmDeletionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.biometric.confirmDeletion(id, dto, user);
  }
}
