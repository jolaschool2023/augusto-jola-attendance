import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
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
import { UserStatus } from '@prisma/client';

const PASSWORD_RULES = [
  { value: /[a-z]/, message: 'password must contain a lowercase letter' },
  { value: /[A-Z]/, message: 'password must contain an uppercase letter' },
  { value: /\d/, message: 'password must contain a digit' },
];

export class CreateUserDto {
  @ApiProperty()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName!: string;

  @ApiProperty()
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  @Matches(PASSWORD_RULES[0].value, { message: PASSWORD_RULES[0].message })
  @Matches(PASSWORD_RULES[1].value, { message: PASSWORD_RULES[1].message })
  @Matches(PASSWORD_RULES[2].value, { message: PASSWORD_RULES[2].message })
  password!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  roleCodes!: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  participantId?: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName?: string;

  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  participantId?: string | null;
}

export class SetRolesDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  roleCodes!: string[];
}

export class AdminResetPasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(12)
  @MaxLength(128)
  @Matches(PASSWORD_RULES[0].value, { message: PASSWORD_RULES[0].message })
  @Matches(PASSWORD_RULES[1].value, { message: PASSWORD_RULES[1].message })
  @Matches(PASSWORD_RULES[2].value, { message: PASSWORD_RULES[2].message })
  newPassword!: string;
}

export class UsersQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25;
  @IsOptional() @IsString() @MaxLength(200) search?: string;
  @IsOptional() @IsEnum(UserStatus) status?: UserStatus;

  get skip(): number {
    return (this.page - 1) * this.pageSize;
  }
}
