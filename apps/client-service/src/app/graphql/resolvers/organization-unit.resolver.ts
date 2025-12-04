import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { GqlAuthGuard } from '../../shared/guards/gql-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/guards/roles.decorator';
import { OrganizationUnitService } from '../../services/organization-unit.service';
import { OrganizationUnitModel, OrganizationUnitsConnection } from '../models/organization-unit.model';
import { CreateOrganizationUnitInput } from '../inputs/create-organization-unit.input';
import { UpdateOrganizationUnitInput } from '../inputs/update-organization-unit.input';
import { AddMembersToUnitInput, RemoveMembersFromUnitInput, UpdateMemberUnitRoleInput } from '../inputs/member-unit-role.input';
import { ListOrganizationUnitsInput } from '../inputs/list-organization-units.input';
import { GetUnitMembersInput } from '../inputs/get-unit-members.input';
import { UnitMembersConnection } from '../models/unit-members-connection.model';

@Resolver()
export class OrganizationUnitResolver {
  constructor(private readonly organizationUnitService: OrganizationUnitService) {}

  @Mutation(() => OrganizationUnitModel)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async createOrganizationUnit(
    @Args('input') input: CreateOrganizationUnitInput,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    const unit = await this.organizationUnitService.createOrganizationUnit(input, adminUserId);
    return this.toModel(unit);
  }

  @Mutation(() => OrganizationUnitModel)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async updateOrganizationUnit(
    @Args('input') input: UpdateOrganizationUnitInput,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    const unit = await this.organizationUnitService.updateOrganizationUnit(input, adminUserId);
    return this.toModel(unit);
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async deleteOrganizationUnit(
    @Args('unitId') unitId: string,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    await this.organizationUnitService.deleteOrganizationUnit(unitId, adminUserId);
    return true;
  }

  @Query(() => OrganizationUnitsConnection)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async getOrganizationUnits(@Args('input') input: ListOrganizationUnitsInput) {
    return this.organizationUnitService.getOrganizationUnits(input);
  }

  @Query(() => OrganizationUnitModel)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async getOrganizationUnit(@Args('unitId') unitId: string) {
    return this.organizationUnitService.getOrganizationUnit(unitId);
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async assignUnitHead(
    @Args('unitId') unitId: string,
    @Args('headId') headId: string,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    return this.organizationUnitService.assignUnitHead(unitId, headId, adminUserId);
  }

  @Query(() => UnitMembersConnection)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async getUnitMembers(@Args('input') input: GetUnitMembersInput) {
    const result = await this.organizationUnitService.getUnitMembers(
      input.unitId, 
      input.first, 
      input.after
    );

    const edges = result.members.map(member => ({
      cursor: member.assignedAt.toISOString(),
      node: member
    }));

    return {
      edges,
      pageInfo: {
        hasNextPage: result.hasNextPage,
        hasPreviousPage: result.hasPreviousPage,
        startCursor: result.startCursor,
        endCursor: result.endCursor
      },
      totalCount: result.totalCount
    };
  }

  // Keep the old method for backward compatibility
  @Query(() => [OrganizationUnitModel])
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async getUnitMembersList(@Args('unitId') unitId: string) {
    const members = await this.organizationUnitService.getUnitMembersList(unitId);
    return members.map(member => ({
      id: member.id,
      name: `${member.firstName} ${member.lastName}`,
      description: member.email,
      head: null,
      parentUnitId: null,
      members: [],
      permissions: {
        canAddMembers: false,
        canRemoveMembers: false,
        canAssignHead: false,
        canManagePermissions: false,
        canViewMembers: true,
        canInviteMembers: false,
        canManageTasks: false,
        canAccessReports: false
      },
      status: 'ACTIVE',
      workspaceId: null,
      memberCount: 1,
      createdAt: member.assignedAt,
      updatedAt: member.assignedAt,
      createdBy: member.assignedBy,
      updatedBy: null
    }));
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async addMembersToUnit(
    @Args('input') input: AddMembersToUnitInput,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    return this.organizationUnitService.addMembersToUnit(input, adminUserId);
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async removeMembersFromUnit(
    @Args('input') input: RemoveMembersFromUnitInput,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    return this.organizationUnitService.removeMembersFromUnit(input, adminUserId);
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async updateMemberUnitRole(
    @Args('input') input: UpdateMemberUnitRoleInput,
    @Context() ctx: any
  ) {
    const adminUserId = ctx?.req?.user?.sub;
    return this.organizationUnitService.updateMemberUnitRole(input, adminUserId);
  }

  private toModel(unit: any): OrganizationUnitModel {
    return {
      id: unit._id?.toString() || unit.id,
      name: unit.name,
      description: unit.description,
      head: unit.head,
      parentUnitId: unit.parentUnitId?.toString(),
      members: unit.members || [],
      permissions: unit.permissions,
      status: unit.status,
      workspaceId: unit.workspaceId?.toString?.(),
      memberCount: unit.memberCount || 0,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
      createdBy: unit.createdBy,
      updatedBy: unit.updatedBy
    };
  }
}
