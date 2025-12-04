import { Field, InputType } from '@nestjs/graphql';

@InputType()
export class WorkspaceMemberInput {
  @Field()
  userId: string;

  @Field()
  role: string;

  @Field({ nullable: true })
  canManageMembers?: boolean;

  @Field({ nullable: true })
  canManageSettings?: boolean;

  @Field({ nullable: true })
  canAccessReports?: boolean;

  @Field({ nullable: true })
  canManageTasks?: boolean;
}

@InputType()
export class WorkspaceRestrictionsInput {
  @Field({ nullable: true })
  allowExternalAccess?: boolean;

  @Field({ nullable: true })
  requireApprovalForNewMembers?: boolean;

  @Field({ nullable: true })
  maxMembers?: number;

  @Field(() => [String], { nullable: true })
  allowedDomains?: string[];
}

@InputType()
export class CreateAssignedWorkspaceInput {
  @Field()
  name: string;

  @Field({ nullable: true })
  description?: string;

  @Field()
  organizationUnitId: string;

  @Field()
  headId: string;

  @Field(() => [WorkspaceMemberInput], { nullable: true })
  members?: WorkspaceMemberInput[];

  @Field(() => WorkspaceRestrictionsInput, { nullable: true })
  restrictions?: WorkspaceRestrictionsInput;
}

@InputType()
export class CreateUnassignedWorkspaceInput {
  @Field()
  name: string;

  @Field({ nullable: true })
  description?: string;

  @Field()
  organizationUnitId: string;

  @Field(() => WorkspaceRestrictionsInput, { nullable: true })
  restrictions?: WorkspaceRestrictionsInput;
}

@InputType()
export class WorkspaceListInput {
  @Field({ nullable: true })
  organizationUnitId?: string;

  @Field({ nullable: true })
  status?: string;

  @Field({ nullable: true })
  headId?: string;

  @Field({ nullable: true })
  limit?: number;

  @Field({ nullable: true })
  offset?: number;

  @Field({ nullable: true })
  search?: string;
}

@InputType()
export class AddMembersInput {
  @Field()
  workspaceId: string;

  @Field(() => [WorkspaceMemberInput])
  members: WorkspaceMemberInput[];
}

@InputType()
export class UpdateMemberRoleInput {
  @Field()
  workspaceId: string;

  @Field()
  userId: string;

  @Field()
  role: string;

  @Field({ nullable: true })
  canManageMembers?: boolean;

  @Field({ nullable: true })
  canManageSettings?: boolean;

  @Field({ nullable: true })
  canAccessReports?: boolean;

  @Field({ nullable: true })
  canManageTasks?: boolean;
}

@InputType()
export class CascadeWorkspaceHeadUpdateInput {
  @Field()
  oldHeadId: string;

  @Field()
  newHeadId: string;

  @Field()
  organizationUnitId: string;

  @Field({ nullable: true })
  reason?: string;
}
