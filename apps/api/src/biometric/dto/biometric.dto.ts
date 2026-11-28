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
import { BiometricAuthorizationStatus } from '@prisma/client';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class GrantAuthorizationDto {
  @ApiProperty()
  @IsString()
  participantId!: string;

  @ApiProperty({ description: 'Documented lawful basis for the biometric processing' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  lawfulBasis!: string;

  @ApiProperty({ description: 'Reference to signed consent / institutional approval evidence' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  consentEvidenceRef!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  guardianConsentRequired?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  guardianConsentObtained?: boolean;

  @ApiProperty({ example: '2026-01-01' })
  @Matches(DATE_ONLY, { message: 'validFrom must be YYYY-MM-DD' })
  validFrom!: string;

  @ApiPropertyOptional({ example: '2027-01-01' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'validUntil must be YYYY-MM-DD' })
  validUntil?: string;
}

export class EnrollBiometricDto {
  @ApiProperty()
  @IsString()
  participantId!: string;

  @ApiProperty({ description: 'Base64 JPEG/PNG captured for enrollment (never stored raw)' })
  @IsString()
  @MinLength(100)
  @MaxLength(12_000_000)
  imageBase64!: string;
}

export class RevokeAuthorizationDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class DeletionRequestDto {
  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class ConfirmDeletionDto {
  @ApiProperty()
  @IsBoolean()
  confirm!: boolean;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  reason!: string;
}

export class BiometricQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
  @IsOptional() @IsEnum(BiometricAuthorizationStatus) status?: BiometricAuthorizationStatus;
  @IsOptional() @IsString() participantId?: string;
  @IsOptional() @IsString() @MaxLength(200) search?: string;

  get skip(): number {
    return (this.page - 1) * this.pageSize;
  }
}
