import { Field, InputType } from '@nestjs/graphql';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

@InputType()
export class CreateMemberInput {
  @Field()
  @IsEmail()
  email: string;

  @Field({ nullable: true })
  @IsEmail()
  @IsOptional()
  @ValidateIf((o) => !!o.secondaryEmail)
  secondaryEmail?: string;

  @Field()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  firstName: string;

  @Field()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  lastName: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  phone?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  organizationId?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  teamId?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  roleLabel?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  jobLabel?: string;

  @Field(() => [String], { nullable: true })
  @IsOptional()
  tags?: string[];

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  notes?: string;
}

