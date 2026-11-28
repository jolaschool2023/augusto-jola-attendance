import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user';
import { PERMISSIONS } from '../common/auth/permissions';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { ClassesService } from './classes.service';
import { AssignTeacherDto, ClassesQueryDto, CreateClassDto, UpdateClassDto } from './dto/classes.dto';

@ApiTags('Classes')
@ApiBearerAuth()
@Controller('classes')
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CLASSES_READ)
  list(@Query() query: ClassesQueryDto, @CurrentUser() user: AuthUser) {
    return this.classes.list(user, query);
  }

  @Get(':id')
  @RequirePermissions(PERMISSIONS.CLASSES_READ)
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.classes.get(id, user);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CLASSES_MANAGE)
  create(@Body() dto: CreateClassDto, @CurrentUser() user: AuthUser) {
    return this.classes.create(dto, user);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.CLASSES_MANAGE)
  update(@Param('id') id: string, @Body() dto: UpdateClassDto, @CurrentUser() user: AuthUser) {
    return this.classes.update(id, dto, user);
  }

  @Post(':id/teachers')
  @RequirePermissions(PERMISSIONS.CLASSES_MANAGE)
  assignTeacher(
    @Param('id') id: string,
    @Body() dto: AssignTeacherDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.classes.assignTeacher(id, dto, user);
  }

  @Delete(':id/teachers/:participantId')
  @RequirePermissions(PERMISSIONS.CLASSES_MANAGE)
  removeTeacher(
    @Param('id') id: string,
    @Param('participantId') participantId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.classes.removeTeacher(id, participantId, user);
  }
}
