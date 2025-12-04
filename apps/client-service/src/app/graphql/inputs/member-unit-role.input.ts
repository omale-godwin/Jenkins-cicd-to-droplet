import { Field, InputType } from '@nestjs/graphql';
import { IsString, IsOptional, IsBoolean, IsArray } from 'class-validator';

@InputType()
export class MemberRolePermissionsInput {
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

  @Field({ defaultValue: false })
  @IsBoolean()
  canEditUnit: boolean;

  @Field({ defaultValue: false })
  @IsBoolean()
  canDeleteUnit: boolean;
}

@InputType()
export class AddMembersToUnitInput {
  @Field()
  @IsString()
  unitId: string;

  @Field(() => [String])
  @IsArray()
  memberIds: string[];

  @Field({ defaultValue: 'MEMBER' })
  @IsString()
  role: string;

  @Field({ nullable: true })
  @IsOptional()
  permissions?: MemberRolePermissionsInput;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  notes?: string;
}

@InputType()
export class RemoveMembersFromUnitInput {
  @Field()
  @IsString()
  unitId: string;

  @Field(() => [String])
  @IsArray()
  memberIds: string[];
}

@InputType()
export class UpdateMemberUnitRoleInput {
  @Field()
  @IsString()
  memberId: string;

  @Field()
  @IsString()
  unitId: string;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  role?: string;

  @Field({ nullable: true })
  @IsOptional()
  permissions?: MemberRolePermissionsInput;

  @Field({ nullable: true })
  @IsOptional()
  @IsString()
  notes?: string;
}
