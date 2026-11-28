import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, StationStatus } from '@prisma/client';
import type { AuthUser } from '../common/auth/auth-user';
import { AUDIT_ACTIONS } from '../common/audit/audit.actions';
import { AuditService } from '../common/audit/audit.service';
import { PrismaService } from '../common/prisma/prisma.service';
import { CreateStationDto, StationsQueryDto, UpdateStationDto } from './dto/stations.dto';

@Injectable()
export class StationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: StationsQueryDto) {
    const where: Prisma.AttendanceStationWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search } },
              { name: { contains: query.search } },
              { location: { contains: query.search } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.attendanceStation.findMany({
        where,
        orderBy: { name: 'asc' },
        skip: query.skip,
        take: query.pageSize,
      }),
      this.prisma.attendanceStation.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async create(dto: CreateStationDto, user: AuthUser) {
    const code = dto.code.trim();
    const existing = await this.prisma.attendanceStation.findUnique({ where: { code } });
    if (existing) throw new ConflictException('A station with this code already exists');
    const station = await this.prisma.$transaction(async (tx) => {
      const created = await tx.attendanceStation.create({
        data: {
          code,
          name: dto.name.trim(),
          location: dto.location ?? null,
          status: dto.status ?? 'ACTIVE',
          createdByUserId: user.userId,
        },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.STATION_CREATED,
          entityType: 'AttendanceStation',
          entityId: created.id,
          metadata: { code, name: created.name },
        },
        tx,
      );
      return created;
    });
    return station;
  }

  async update(id: string, dto: UpdateStationDto, user: AuthUser) {
    const existing = await this.prisma.attendanceStation.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Station not found');
    const station = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.attendanceStation.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.location !== undefined ? { location: dto.location } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
      });
      await this.audit.record(
        {
          actorUserId: user.userId,
          action: AUDIT_ACTIONS.STATION_UPDATED,
          entityType: 'AttendanceStation',
          entityId: id,
          metadata: { before: existing.status, after: updated.status, changed: Object.keys(dto) },
        },
        tx,
      );
      return updated;
    });
    return station;
  }

  async requireActive(id: string) {
    const station = await this.prisma.attendanceStation.findUnique({ where: { id } });
    if (!station) throw new NotFoundException('Attendance station not found');
    if (station.status !== StationStatus.ACTIVE) {
      throw new BadRequestException('Attendance station is not active');
    }
    return station;
  }

  async touch(id: string): Promise<void> {
    await this.prisma.attendanceStation.update({
      where: { id },
      data: { lastSeenAt: new Date() },
    });
  }
}
