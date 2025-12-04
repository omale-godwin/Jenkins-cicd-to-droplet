import { Resolver, Query, Mutation, Args, Context } from '@nestjs/graphql';
import { UseGuards } from '@nestjs/common';
import { WorkspaceService } from '../../services/workspace.service';
import { Workspace, WorkspaceList, WorkspaceProvisioningStatus, WorkspaceDashboardUrl, OrganizationWorkspaceLink, WorkspaceHeadHistory } from '../models/workspace.model';
import { CreateAssignedWorkspaceInput, CreateUnassignedWorkspaceInput, WorkspaceListInput, AddMembersInput, UpdateMemberRoleInput, CascadeWorkspaceHeadUpdateInput, WorkspaceRestrictionsInput } from '../inputs/create-workspace.input';

@Resolver()
export class WorkspaceResolver {
  constructor(private readonly workspaceService: WorkspaceService) {}

  private normalizeMemberRole(role: string): 'ADMIN' | 'MEMBER' | 'VIEWER' {
    const r = (role || '').toUpperCase();
    if (r === 'ADMIN') return 'ADMIN';
    if (r === 'VIEWER' || r === 'BROWSER') return 'VIEWER';
    return 'MEMBER';
  }

  private normalizeUserRole(role: string): 'HEAD' | 'ADMIN' | 'MEMBER' | 'VIEWER' {
    const r = (role || '').toUpperCase();
    if (r === 'HEAD') return 'HEAD';
    if (r === 'ADMIN') return 'ADMIN';
    if (r === 'VIEWER' || r === 'BROWSER') return 'VIEWER';
    return 'MEMBER';
  }

  private withRestrictionDefaults(input?: any) {
    return {
      allowExternalAccess: !!input?.allowExternalAccess,
      requireApprovalForNewMembers: input?.requireApprovalForNewMembers !== undefined ? !!input.requireApprovalForNewMembers : true,
      maxMembers: typeof input?.maxMembers === 'number' ? input.maxMembers : 50,
      allowedDomains: Array.isArray(input?.allowedDomains) ? input.allowedDomains : [],
    };
  }

  @Mutation(() => Workspace)
  async createAssignedWorkspaceWithHead(
    @Args('input') input: CreateAssignedWorkspaceInput,
    @Context() context: any
  ): Promise<Workspace> {
    const userId = this.extractUserIdFromContext(context);
    const adapted = {
      name: input.name,
      description: input.description,
      organizationUnitId: input.organizationUnitId,
      headId: input.headId,
      members: Array.isArray(input.members)
        ? input.members.map(m => ({
            userId: m.userId,
            role: this.normalizeMemberRole(m.role),
            permissions: {
              canManageMembers: !!m.canManageMembers,
              canManageSettings: !!m.canManageSettings,
              canAccessReports: !!m.canAccessReports,
              canManageTasks: !!m.canManageTasks,
            },
          }))
        : undefined,
      restrictions: this.withRestrictionDefaults(input.restrictions),
    } as any;
    const result = await this.workspaceService.createAssignedWorkspaceWithHead(adapted, userId);
    
    return this.mapWorkspaceToGraphQL(result);
  }

  @Mutation(() => Workspace)
  async createUnassignedWorkspace(
    @Args('input') input: CreateUnassignedWorkspaceInput,
    @Context() context: any
  ): Promise<Workspace> {
    const userId = this.extractUserIdFromContext(context);
    const adapted = {
      name: input.name,
      description: input.description,
      organizationUnitId: input.organizationUnitId,
      restrictions: this.withRestrictionDefaults(input.restrictions),
    } as any;
    const result = await this.workspaceService.createUnassignedWorkspace(adapted, userId);
    
    return this.mapWorkspaceToGraphQL(result);
  }

  @Query(() => WorkspaceProvisioningStatus)
  async getWorkspaceProvisioningStatus(
    @Args('workspaceId') workspaceId: string
  ): Promise<WorkspaceProvisioningStatus> {
    return await this.workspaceService.getWorkspaceProvisioningStatus(workspaceId);
  }

  @Mutation(() => Workspace)
  async completeWorkspaceProvisioning(
    @Args('workspaceId') workspaceId: string,
    @Args('dashboardUrl') dashboardUrl: string,
    @Context() context: any
  ): Promise<Workspace> {
    const userId = this.extractUserIdFromContext(context);
    const result = await this.workspaceService.completeWorkspaceProvisioning(workspaceId, dashboardUrl, userId);
    
    return this.mapWorkspaceToGraphQL(result);
  }

  @Query(() => WorkspaceList)
  async workspaces(@Args('input', { nullable: true }) input?: WorkspaceListInput): Promise<WorkspaceList> {
    const result = await this.workspaceService.workspaces(input || {});
    
    return {
      workspaces: result.workspaces.map(workspace => this.mapWorkspaceToGraphQL(workspace)),
      total: result.total
    };
  }

  @Query(() => Workspace)
  async workspace(@Args('workspaceId') workspaceId: string): Promise<Workspace> {
    const result = await this.workspaceService.workspace(workspaceId);
    return this.mapWorkspaceToGraphQL(result);
  }

  @Query(() => WorkspaceDashboardUrl)
  async workspaceDashboardUrl(@Args('workspaceId') workspaceId: string): Promise<WorkspaceDashboardUrl> {
    return await this.workspaceService.workspaceDashboardUrl(workspaceId);
  }

  @Mutation(() => Boolean)
  async addMembersToWorkspace(
    @Args('input') input: AddMembersInput,
    @Context() context: any
  ): Promise<boolean> {
    const userId = this.extractUserIdFromContext(context);
    const adapted = {
      workspaceId: input.workspaceId,
      members: input.members.map(m => ({
        userId: m.userId,
        role: this.normalizeMemberRole(m.role),
        permissions: {
          canManageMembers: !!m.canManageMembers,
          canManageSettings: !!m.canManageSettings,
          canAccessReports: !!m.canAccessReports,
          canManageTasks: !!m.canManageTasks,
        },
      })),
    } as any;
    await this.workspaceService.addMembersToWorkspace(adapted, userId);
    return true;
  }

  @Mutation(() => Boolean)
  async removeMemberFromWorkspace(
    @Args('workspaceId') workspaceId: string,
    @Args('userId') userId: string,
    @Context() context: any
  ): Promise<boolean> {
    const currentUserId = this.extractUserIdFromContext(context);
    await this.workspaceService.removeMemberFromWorkspace(workspaceId, userId, currentUserId);
    return true;
  }

  @Mutation(() => Boolean)
  async updateMemberRole(
    @Args('input') input: UpdateMemberRoleInput,
    @Context() context: any
  ): Promise<boolean> {
    const userId = this.extractUserIdFromContext(context);
    
    const updateInput = {
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: this.normalizeUserRole(input.role),
      permissions: {
        canManageMembers: input.canManageMembers || false,
        canManageSettings: input.canManageSettings || false,
        canAccessReports: input.canAccessReports || false,
        canManageTasks: input.canManageTasks || false
      }
    };
    
    await this.workspaceService.updateMemberRole(updateInput, userId);
    return true;
  }

  @Mutation(() => Boolean)
  async revokeMemberAccess(
    @Args('workspaceId') workspaceId: string,
    @Args('userId') userId: string,
    @Context() context: any
  ): Promise<boolean> {
    const currentUserId = this.extractUserIdFromContext(context);
    await this.workspaceService.revokeMemberAccess(workspaceId, userId, currentUserId);
    return true;
  }

  @Mutation(() => Boolean)
  async cascadeWorkspaceHeadUpdate(
    @Args('input') input: CascadeWorkspaceHeadUpdateInput,
    @Context() context: any
  ): Promise<boolean> {
    const userId = this.extractUserIdFromContext(context);
    await this.workspaceService.cascadeWorkspaceHeadUpdate(input, userId);
    return true;
  }

  // Optional operations
  @Query(() => OrganizationWorkspaceLink)
  async checkOrganizationWorkspaceLink(
    @Args('organizationUnitId') organizationUnitId: string
  ): Promise<OrganizationWorkspaceLink> {
    return await this.workspaceService.checkOrganizationWorkspaceLink(organizationUnitId);
  }

  @Query(() => [WorkspaceHeadHistory])
  async workspaceHeadHistory(@Args('workspaceId') workspaceId: string): Promise<WorkspaceHeadHistory[]> {
    return await this.workspaceService.workspaceHeadHistory(workspaceId);
  }

  @Mutation(() => Workspace)
  async updateWorkspaceRestrictions(
    @Args('workspaceId') workspaceId: string,
    @Args('restrictions') restrictions: WorkspaceRestrictionsInput,
    @Context() context: any
  ): Promise<Workspace> {
    const userId = this.extractUserIdFromContext(context);
    const result = await this.workspaceService.updateWorkspaceRestrictions(workspaceId, restrictions, userId);
    
    return this.mapWorkspaceToGraphQL(result);
  }

  @Mutation(() => Workspace)
  async updateWorkspaceDescription(
    @Args('workspaceId') workspaceId: string,
    @Args('description') description: string,
    @Context() context: any
  ): Promise<Workspace> {
    const userId = this.extractUserIdFromContext(context);
    const result = await this.workspaceService.updateWorkspaceDescription(workspaceId, description, userId);
    
    return this.mapWorkspaceToGraphQL(result);
  }

  @Mutation(() => Workspace)
  async toggleDefaultAccessWorkspace(
    @Args('workspaceId') workspaceId: string,
    @Args('enabled') enabled: boolean,
    @Context() context: any
  ): Promise<Workspace> {
    const userId = this.extractUserIdFromContext(context);
    const result = await this.workspaceService.toggleDefaultAccessWorkspace(workspaceId, enabled, userId);
    
    return this.mapWorkspaceToGraphQL(result);
  }

  @Mutation(() => Boolean)
  async deleteWorkspace(
    @Args('workspaceId') workspaceId: string,
    @Context() context: any
  ): Promise<boolean> {
    const userId = this.extractUserIdFromContext(context);
    await this.workspaceService.deleteWorkspace(workspaceId, userId);
    return true;
  }

  @Query(() => [Workspace])
  async getWorkspacesByStatus(@Args('status') status: string): Promise<Workspace[]> {
    const result = await this.workspaceService.getWorkspacesByStatus(status);
    return result.map(workspace => this.mapWorkspaceToGraphQL(workspace));
  }

  private extractUserIdFromContext(context: any): string {
    // Extract user ID from JWT token in context
    // This would need to be implemented based on your authentication setup
    const req = context.req;
    const authHeader = req?.headers?.authorization;
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new Error('Unauthorized');
    }
    
    // You would need to verify the JWT token here and extract the user ID
    // For now, returning a placeholder
    return 'current-user-id';
  }

  private mapWorkspaceToGraphQL(workspace: any): Workspace {
    return {
      id: workspace._id.toString(),
      name: workspace.name,
      description: workspace.description,
      organizationUnitId: workspace.organizationUnitId,
      headId: workspace.headId,
      status: workspace.status,
      members: workspace.members || [],
      headHistory: workspace.headHistory || [],
      restrictions: workspace.restrictions,
      defaultAccessEnabled: workspace.defaultAccessEnabled,
      dashboardUrl: workspace.dashboardUrl,
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
      createdBy: workspace.createdBy,
      updatedBy: workspace.updatedBy,
      provisionedAt: workspace.provisionedAt,
      provisioningError: workspace.provisioningError
    };
  }
}
