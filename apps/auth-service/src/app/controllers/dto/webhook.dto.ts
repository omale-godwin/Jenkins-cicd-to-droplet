import { IsEmail, IsNotEmpty, IsOptional, IsString, Min, MinLength, MaxLength, Matches, IsInt } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  @MaxLength(128)
  password: string;
}

export class LogoutDto {
  @IsString()
  @IsNotEmpty()
  token: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;
}

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-f0-9]{64}$/)
  token: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&]).+$/)
  newPassword: string;
}

export class VerifyTokenDto {
  @IsString()
  @IsNotEmpty()
  token: string;
}

export class GetAdminProfileDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-f\d]{24}$/i, { message: 'Invalid userId' })
  userId?: string;
}

export class GetUserByIdDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-f\d]{24}$/i, { message: 'Invalid userId' })
  userId: string;
}

export class GetNotificationsDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-f\d]{24}$/i, { message: 'Invalid userId' })
  userId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  limit?: number;
}

export class GlobalSearchDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  query: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  limit?: number;
}


