import { ObjectType, Field, InputType, Int } from '@nestjs/graphql';
import { IsEmail, IsString, MinLength, MaxLength, Matches, IsOptional, IsNotEmpty } from 'class-validator';

@ObjectType()
export class User {
  @Field()
  id: string;

  @Field()
  email: string;

  @Field()
  firstName: string;

  @Field()
  lastName: string;

  @Field()
  role: string;

  @Field()
  status: string;

  @Field({ nullable: true })
  lastLoginAt?: Date;

  @Field()
  createdAt: Date;

  @Field()
  updatedAt: Date;
}

@ObjectType()
export class LoginResponse {
  @Field()
  success: boolean;

  @Field({ nullable: true })
  token?: string;

  @Field(() => User, { nullable: true })
  user?: User;

  @Field({ nullable: true })
  expiresAt?: Date;

  @Field({ nullable: true })
  error?: string;
}

@ObjectType()
export class AuthResponse {
  @Field()
  success: boolean;

  @Field()
  message: string;

  @Field({ nullable: true })
  error?: string;
}

@ObjectType()
export class TokenValidationResponse {
  @Field()
  valid: boolean;

  @Field(() => User, { nullable: true })
  user?: User;

  @Field({ nullable: true })
  expiresAt?: Date;

  @Field({ nullable: true })
  error?: string;
}

@ObjectType()
export class NotificationItem {
  @Field()
  id: string;

  @Field()
  title: string;

  @Field()
  message: string;

  @Field()
  type: string;

  @Field()
  read: boolean;

  @Field()
  createdAt: Date;
}

@ObjectType()
export class NotificationResponse {
  @Field(() => [NotificationItem])
  notifications: NotificationItem[];

  @Field(() => Int)
  unreadCount: number;
}

@ObjectType()
export class SearchMember {
  @Field()
  id: string;

  @Field()
  name: string;

  @Field()
  email: string;

  @Field()
  role: string;
}

@ObjectType()
export class SearchOrganization {
  @Field()
  id: string;

  @Field()
  name: string;

  @Field()
  headName: string;
}

@ObjectType()
export class GlobalSearchResponse {
  @Field(() => [SearchMember])
  members: SearchMember[];

  @Field(() => [SearchOrganization])
  organizations: SearchOrganization[];

  @Field(() => Int)
  totalCount: number;
}

@InputType()
export class LoginInput {
  @Field()
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @IsNotEmpty({ message: 'Email is required' })
  email: string;

  @Field()
  @IsString({ message: 'Password must be a string' })
  @IsNotEmpty({ message: 'Password is required' })
  @MinLength(6, { message: 'Password must be at least 6 characters long' })
  @MaxLength(128, { message: 'Password must not exceed 128 characters' })
  password: string;
}

@InputType()
export class ForgotPasswordInput {
  @Field()
  @IsEmail({}, { message: 'Please provide a valid email address' })
  @IsNotEmpty({ message: 'Email is required' })
  email: string;
}

@InputType()
export class ResetPasswordInput {
  @Field()
  @IsString({ message: 'Token must be a string' })
  @IsNotEmpty({ message: 'Reset token is required' })
  @Matches(/^[a-f0-9]{64}$/, { message: 'Invalid reset token format' })
  token: string;

  @Field()
  @IsString({ message: 'Password must be a string' })
  @IsNotEmpty({ message: 'New password is required' })
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  @MaxLength(128, { message: 'Password must not exceed 128 characters' })
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/, {
    message: 'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character'
  })
  newPassword: string;
}
