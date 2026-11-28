import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import {
  AttendanceEventType,
  AttendanceMethod,
  AttendanceStatus,
  ParticipantStatus,
  ParticipantType,
} from '@prisma/client';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class AttendanceReportQueryDto {
  @IsOptional() @Matches(DATE_ONLY) from?: string;
  @IsOptional() @Matches(DATE_ONLY) to?: string;
  @IsOptional() @Matches(DATE_ONLY) date?: string;
  @IsOptional() @IsString() participantId?: string;
  @IsOptional() @IsString() classId?: string;
  @IsOptional() @IsEnum(AttendanceEventType) eventType?: AttendanceEventType;
  @IsOptional() @IsEnum(AttendanceStatus) status?: AttendanceStatus;
  @IsOptional() @IsEnum(AttendanceMethod) method?: AttendanceMethod;
  @IsOptional() @IsString() stationId?: string;
  @IsOptional() @IsBoolean() @Type(() => Boolean) includeVoided?: boolean;
  @IsOptional() @IsIn(['json', 'csv', 'pdf']) format: 'json' | 'csv' | 'pdf' = 'json';
}

export class ArrivalsReportQueryDto {
  @IsOptional() @Matches(DATE_ONLY) from?: string;
  @IsOptional() @Matches(DATE_ONLY) to?: string;
  @IsOptional() @Matches(DATE_ONLY) date?: string;
  @IsOptional() @IsString() participantId?: string;
  @IsOptional() @IsString() classId?: string;
  @IsOptional() @IsBoolean() @Type(() => Boolean) onlyLate?: boolean;
  @IsOptional() @IsIn(['json', 'csv']) format: 'json' | 'csv' = 'json';
}

export class ParticipantsReportQueryDto {
  @IsOptional() @IsString() search?: string;
  @IsOptional() @IsEnum(ParticipantType) type?: ParticipantType;
  @IsOptional() @IsEnum(ParticipantStatus) status?: ParticipantStatus;
  @IsOptional() @IsString() classId?: string;
}

export class ClassesReportQueryDto {
  @IsOptional() @IsString() academicYear?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2200) year?: number;
}
