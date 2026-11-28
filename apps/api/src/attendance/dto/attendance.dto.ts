import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AttendanceEventType,
  AttendanceMethod,
  AttendanceStatus,
  ConfirmationStatus,
} from '@prisma/client';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class ManualAttendanceDto {
  @ApiProperty()
  @IsString()
  participantId!: string;

  @ApiProperty({ enum: AttendanceEventType })
  @IsEnum(AttendanceEventType)
  eventType!: AttendanceEventType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  stationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @ApiPropertyOptional({ enum: AttendanceStatus })
  @IsOptional()
  @IsEnum(AttendanceStatus)
  status?: AttendanceStatus;
}

export class IdentifyDto {
  @ApiProperty()
  @IsString()
  stationId!: string;

  @ApiProperty({ enum: AttendanceEventType, description: 'Entry or exit action being recorded' })
  @IsEnum(AttendanceEventType)
  eventType!: AttendanceEventType;

  @ApiProperty({ description: 'Base64 JPEG/PNG capture for the attendance workflow only' })
  @IsString()
  @MinLength(100)
  @MaxLength(12_000_000)
  imageBase64!: string;
}

export class VerifyAttendanceDto {
  @ApiProperty()
  @IsString()
  stationId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(20)
  @MaxLength(4000)
  verificationToken!: string;
}

export class CorrectionDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;

  @ApiPropertyOptional({ enum: AttendanceStatus })
  @IsOptional()
  @IsEnum(AttendanceStatus)
  status?: AttendanceStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  void?: boolean;
}

export class AttendanceQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
  @IsOptional() @Matches(DATE_ONLY, { message: 'date must be YYYY-MM-DD' }) date?: string;
  @IsOptional() @Matches(DATE_ONLY, { message: 'from must be YYYY-MM-DD' }) from?: string;
  @IsOptional() @Matches(DATE_ONLY, { message: 'to must be YYYY-MM-DD' }) to?: string;
  @IsOptional() @IsString() participantId?: string;
  @IsOptional() @IsString() classId?: string;
  @IsOptional() @IsEnum(AttendanceEventType) eventType?: AttendanceEventType;
  @IsOptional() @IsEnum(AttendanceStatus) status?: AttendanceStatus;
  @IsOptional() @IsEnum(AttendanceMethod) method?: AttendanceMethod;
  @IsOptional() @IsString() stationId?: string;
  @IsOptional() @IsEnum(ConfirmationStatus) confirmationStatus?: ConfirmationStatus;

  get skip(): number {
    return (this.page - 1) * this.pageSize;
  }
}
