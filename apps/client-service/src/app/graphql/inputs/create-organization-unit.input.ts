import { Field, InputType } from '@nestjs/graphql';
import { IsString, IsOptional, IsBoolean, IsArray, MinLength, MaxLength } from 'class-validator';

@InputType()
export class UnitPermissionsInput {
  @Field({ defaultValue: false })
  @IsBoolean()
  canAddMembers: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canRemoveMembers: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canAssignHead: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canManagePermissions: boolean;

  @Field({ defaultValue: true })
  @IsBoolean()
  canViewMembers: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canInviteMembers: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canManageTasks: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canAccessReports: boolean;
}

@InputType()
export class CreateOrganizationUnitInput {
  @Field()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  headId?: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  parentUnitId?: string;

  @Field({ nullable: true })
  @IsOptional()
  permissions?: UnitPermissionsInput;

  @Field(() => [String], { nullable: true })
  @IsOptional()
  @IsArray()
  memberIds?: string[];
}
