import { Field, ObjectType, Int } from '@nestjs/graphql';
import { PageMeta } from './page-meta.model';

@ObjectType()
export class UnitPermissions {
  @Field()
  canAddMembers: boolean;

  @Field()
  canRemoveMembers: boolean;

  @Field()
  canAssignHead: boolean;

  @Field()
  canManagePermissions: boolean;

  @Field()
  canViewMembers: boolean;

  @Field()
  canInviteMembers: boolean;

  @Field()
  canManageTasks: boolean;

  @Field()
  canAccessReports: boolean;
}

@ObjectType()
export class UnitHead {
  @Field()
  id: string;

  @Field()
  firstName: string;

  @Field()
  lastName: string;

  @Field()
  email: string;

  @Field({ nullable: true })
  image?: string;
}

@ObjectType()
export class UnitMember {
  @Field()
  id: string;

  @Field()
  firstName: string;

  @Field()
  lastName: string;

  @Field()
  email: string;

  @Field()
  role: string;

  @Field({ nullable: true })
  image?: string;

  @Field()
  assignedAt: Date;

  @Field()
  assignedBy: string;

  @Field(() => UnitHead, { nullable: true })
  assignedByUser?: UnitHead;
}

@ObjectType()
export class OrganizationUnitModel {
  @Field()
  id: string;

  @Field()
  name: string;

  @Field({ nullable: true })
  description?: string;

  @Field(() => UnitHead, { nullable: true })
  head?: UnitHead;

  @Field({ nullable: true })
  parentUnitId?: string;

  @Field(() => [UnitMember])
  members: UnitMember[];

  @Field(() => UnitPermissions)
  permissions: UnitPermissions;

  @Field()
  status: string;

  @Field({ nullable: true })
  workspaceId?: string;

  @Field()
  memberCount: number;

  @Field()
  createdAt: Date;

  @Field()
  updatedAt: Date;

  @Field()
  createdBy: string;

  @Field({ nullable: true })
  updatedBy?: string;
}

@ObjectType()
export class OrganizationUnitEdge {
  @Field(() => OrganizationUnitModel)
  node: OrganizationUnitModel;

  @Field()
  cursor: string;
}

@ObjectType()
export class OrganizationUnitPageInfo {
  @Field()
  hasNextPage: boolean;

  @Field({ nullable: true })
  endCursor?: string;
}

@ObjectType()
export class OrganizationUnitsConnection {
  @Field(() => [OrganizationUnitEdge])
  edges: OrganizationUnitEdge[];

  @Field(() => OrganizationUnitPageInfo)
  pageInfo: OrganizationUnitPageInfo;

  @Field(() => Int)
  totalCount: number;

  @Field(() => PageMeta, { nullable: true })
  meta?: PageMeta;
}
