import { Field, ObjectType, ID } from '@nestjs/graphql';

@ObjectType()
export class WorkspaceMember {
  @Field()
  userId: string;

  @Field()
  role: string;

  @Field()
  canManageMembers: boolean;

  @Field()
  canManageSettings: boolean;

  @Field()
  canAccessReports: boolean;

  @Field()
  canManageTasks: boolean;

  @Field()
  joinedAt: Date;

  @Field()
  addedBy: string;
}

@ObjectType()
export class WorkspaceHeadHistory {
  @Field()
  userId: string;

  @Field()
  assignedAt: Date;

  @Field()
  assignedBy: string;

  @Field({ nullable: true })
  reason?: string;
}

@ObjectType()
export class WorkspaceRestrictions {
  @Field()
  allowExternalAccess: boolean;

  @Field()
  requireApprovalForNewMembers: boolean;

  @Field()
  maxMembers: number;

  @Field(() => [String])
  allowedDomains: string[];
}

@ObjectType()
export class Workspace {
  @Field(() => ID)
  id: string;

  @Field()
  name: string;

  @Field({ nullable: true })
  description?: string;

  @Field()
  organizationUnitId: string;

  @Field()
  headId: string;

  @Field()
  status: string;

  @Field(() => [WorkspaceMember])
  members: WorkspaceMember[];

  @Field(() => [WorkspaceHeadHistory])
  headHistory: WorkspaceHeadHistory[];

  @Field(() => WorkspaceRestrictions)
  restrictions: WorkspaceRestrictions;

  @Field()
  defaultAccessEnabled: boolean;

  @Field({ nullable: true })
  dashboardUrl?: string;

  @Field()
  createdAt: Date;

  @Field()
  updatedAt: Date;

  @Field()
  createdBy: string;

  @Field({ nullable: true })
  updatedBy?: string;

  @Field({ nullable: true })
  provisionedAt?: Date;

  @Field({ nullable: true })
  provisioningError?: string;
}

@ObjectType()
export class WorkspaceProvisioningStatus {
  @Field()
  status: string;

  @Field({ nullable: true })
  error?: string;

  @Field({ nullable: true })
  provisionedAt?: Date;
}

@ObjectType()
export class WorkspaceDashboardUrl {
  @Field()
  dashboardUrl: string;
}

@ObjectType()
export class WorkspaceList {
  @Field(() => [Workspace])
  workspaces: Workspace[];

  @Field()
  total: number;
}

@ObjectType()
export class OrganizationWorkspaceLink {
  @Field()
  hasWorkspaces: boolean;

  @Field()
  workspaceCount: number;
}
