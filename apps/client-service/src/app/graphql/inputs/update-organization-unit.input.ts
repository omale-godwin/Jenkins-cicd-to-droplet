import { Field, InputType } from '@nestjs/graphql';
import { IsString, IsOptional, IsBoolean, MinLength, MaxLength, IsEnum } from 'class-validator';

@InputType()
export class OrganizationUnitPermissionsInput {
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canAddMembers?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canRemoveMembers?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canAssignHead?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canManagePermissions?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canViewMembers?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canInviteMembers?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canManageTasks?: boolean;

  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  canAccessReports?: boolean;
}

@InputType()
export class UpdateOrganizationUnitInput {
  @Field()
  @IsString()
  unitId: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  parentUnitId?: string;

  @Field(() => OrganizationUnitPermissionsInput, { nullable: true })
  @IsOptional()
  permissions?: OrganizationUnitPermissionsInput;

  @Field({ nullable: true })
  @IsOptional()
  @IsEnum(['ACTIVE', 'ARCHIVED'])
  status?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  workspaceId?: string;
}
