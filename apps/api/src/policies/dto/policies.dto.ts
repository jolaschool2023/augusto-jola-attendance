import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { ParticipantType } from '@prisma/client';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class CreatePolicyDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  code!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name!: string;

  @ApiProperty({ enum: ParticipantType })
  @IsEnum(ParticipantType)
  participantType!: ParticipantType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireEntry?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireExit?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowMultipleEntries?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowExitWithoutEntry?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireReasonForManual?: boolean;

  @ApiPropertyOptional({ example: '08:15' })
  @IsOptional()
  @Matches(TIME, { message: 'lateAfterLocal must be HH:mm' })
  lateAfterLocal?: string;

  @ApiPropertyOptional({ example: '14:30' })
  @IsOptional()
  @Matches(TIME, { message: 'earlyExitBeforeLocal must be HH:mm' })
  earlyExitBeforeLocal?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'effectiveFrom must be YYYY-MM-DD' })
  effectiveFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'effectiveTo must be YYYY-MM-DD' })
  effectiveTo?: string;
}

export class UpdatePolicyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireEntry?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireExit?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowMultipleEntries?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowExitWithoutEntry?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireReasonForManual?: boolean;

  @ApiPropertyOptional({ example: '08:15' })
  @IsOptional()
  @Matches(TIME, { message: 'lateAfterLocal must be HH:mm' })
  lateAfterLocal?: string;

  @ApiPropertyOptional({ example: '14:30' })
  @IsOptional()
  @Matches(TIME, { message: 'earlyExitBeforeLocal must be HH:mm' })
  earlyExitBeforeLocal?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'effectiveFrom must be YYYY-MM-DD' })
  effectiveFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'effectiveTo must be YYYY-MM-DD' })
  effectiveTo?: string;
}
