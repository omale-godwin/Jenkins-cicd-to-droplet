import { Body, Controller, Headers, HttpException, HttpStatus, Post } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { WorkspaceService } from '../services/workspace.service';

@Controller('webhook')
export class WorkspaceWebhookController {
  constructor(
    private readonly jwtService: JwtService,
    private readonly workspaceService: WorkspaceService,
  ) {}

  @Post('workspace-service')
  async handle(@Body() payload: any, @Headers('authorization') authorization?: string) {
    try {
      const { operation, variables = {} } = payload || {};
      if (!operation) {
        throw new HttpException('Operation is required', HttpStatus.BAD_REQUEST);
      }

      const userId = this.extractUserIdFromAuthHeader(authorization);
      const role = this.extractUserRoleFromAuthHeader(authorization);
      if (!userId || role !== 'ADMIN') {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      switch (operation) {
        case 'createAssignedWorkspaceWithHead': {
          const result = await this.workspaceService.createAssignedWorkspaceWithHead(
            variables.input,
            userId
          );
          return {
            success: true,
            data: {
              id: result._id.toString(),
              name: result.name,
              description: result.description,
              organizationUnitId: result.organizationUnitId,
              headId: result.headId,
              status: result.status,
              members: result.members,
              restrictions: result.restrictions,
              defaultAccessEnabled: result.defaultAccessEnabled,
              createdAt: result.createdAt,
              updatedAt: result.updatedAt,
              createdBy: result.createdBy,
              updatedBy: result.updatedBy
            }
          };
        }

        case 'createUnassignedWorkspace': {
          const result = await this.workspaceService.createUnassignedWorkspace(
            variables.input,
            userId
          );
          return {
            success: true,
            data: {
              id: result._id.toString(),
              name: result.name,
              description: result.description,
              organizationUnitId: result.organizationUnitId,
              headId: result.headId,
              status: result.status,
              members: result.members,
              restrictions: result.restrictions,
              defaultAccessEnabled: result.defaultAccessEnabled,
              createdAt: result.createdAt,
              updatedAt: result.updatedAt,
              createdBy: result.createdBy,
              updatedBy: result.updatedBy
            }
          };
        }

        case 'getWorkspaceProvisioningStatus': {
          const result = await this.workspaceService.getWorkspaceProvisioningStatus(
            variables.workspaceId
          );
          return { success: true, data: result };
        }

        case 'completeWorkspaceProvisioning': {
          const result = await this.workspaceService.completeWorkspaceProvisioning(
            variables.workspaceId,
            variables.dashboardUrl,
            userId
          );
          return {
            success: true,
            data: {
              id: result._id.toString(),
              name: result.name,
              status: result.status,
              dashboardUrl: result.dashboardUrl,
              provisionedAt: result.provisionedAt,
              updatedAt: result.updatedAt,
              updatedBy: result.updatedBy
            }
          };
        }

        case 'workspaces': {
          const result = await this.workspaceService.workspaces(variables.input || {});
          return {
            success: true,
            data: {
              workspaces: result.workspaces.map(workspace => ({
                id: workspace._id.toString(),
                name: workspace.name,
                description: workspace.description,
                organizationUnitId: workspace.organizationUnitId,
                headId: workspace.headId,
                status: workspace.status,
                members: workspace.members,
                restrictions: workspace.restrictions,
                defaultAccessEnabled: workspace.defaultAccessEnabled,
                dashboardUrl: workspace.dashboardUrl,
                createdAt: workspace.createdAt,
                updatedAt: workspace.updatedAt,
                createdBy: workspace.createdBy,
                updatedBy: workspace.updatedBy
              })),
              total: result.total
            }
          };
        }

        case 'workspace': {
          const result = await this.workspaceService.workspace(variables.workspaceId);
          return {
            success: true,
            data: {
              id: result._id.toString(),
              name: result.name,
              description: result.description,
              organizationUnitId: result.organizationUnitId,
              headId: result.headId,
              status: result.status,
              members: result.members,
              headHistory: result.headHistory,
              restrictions: result.restrictions,
              defaultAccessEnabled: result.defaultAccessEnabled,
              dashboardUrl: result.dashboardUrl,
              createdAt: result.createdAt,
              updatedAt: result.updatedAt,
              createdBy: result.createdBy,
              updatedBy: result.updatedBy,
              provisionedAt: result.provisionedAt,
              provisioningError: result.provisioningError
            }
          };
        }

        case 'workspaceDashboardUrl': {
          const result = await this.workspaceService.workspaceDashboardUrl(
            variables.workspaceId
          );
          return { success: true, data: result };
        }

        case 'addMembersToWorkspace': {
          await this.workspaceService.addMembersToWorkspace(variables.input, userId);
          return { success: true };
        }

        case 'removeMemberFromWorkspace': {
          await this.workspaceService.removeMemberFromWorkspace(
            variables.workspaceId,
            variables.userId,
            userId
          );
          return { success: true };
        }

        case 'updateMemberRole': {
          await this.workspaceService.updateMemberRole(variables.input, userId);
          return { success: true };
        }

        case 'revokeMemberAccess': {
          await this.workspaceService.revokeMemberAccess(
            variables.workspaceId,
            variables.userId,
            userId
          );
          return { success: true };
        }

        case 'cascadeWorkspaceHeadUpdate': {
          await this.workspaceService.cascadeWorkspaceHeadUpdate(
            variables.input,
            userId
          );
          return { success: true };
        }

        // Optional operations
        case 'checkOrganizationWorkspaceLink': {
          const result = await this.workspaceService.checkOrganizationWorkspaceLink(
            variables.organizationUnitId
          );
          return { success: true, data: result };
        }

        case 'workspaceHeadHistory': {
          const result = await this.workspaceService.workspaceHeadHistory(
            variables.workspaceId
          );
          return { success: true, data: result };
        }

        case 'updateWorkspaceRestrictions': {
          const result = await this.workspaceService.updateWorkspaceRestrictions(
            variables.workspaceId,
            variables.restrictions,
            userId
          );
          return {
            success: true,
            data: {
              id: result._id.toString(),
              restrictions: result.restrictions,
              updatedAt: result.updatedAt,
              updatedBy: result.updatedBy
            }
          };
        }

        case 'updateWorkspaceDescription': {
          const result = await this.workspaceService.updateWorkspaceDescription(
            variables.workspaceId,
            variables.description,
            userId
          );
          return {
            success: true,
            data: {
              id: result._id.toString(),
              description: result.description,
              updatedAt: result.updatedAt,
              updatedBy: result.updatedBy
            }
          };
        }

        case 'toggleDefaultAccessWorkspace': {
          const result = await this.workspaceService.toggleDefaultAccessWorkspace(
            variables.workspaceId,
            variables.enabled,
            userId
          );
          return {
            success: true,
            data: {
              id: result._id.toString(),
              defaultAccessEnabled: result.defaultAccessEnabled,
              updatedAt: result.updatedAt,
              updatedBy: result.updatedBy
            }
          };
        }

        case 'deleteWorkspace': {
          await this.workspaceService.deleteWorkspace(variables.workspaceId, userId);
          return { success: true };
        }

        case 'getWorkspacesByStatus': {
          const result = await this.workspaceService.getWorkspacesByStatus(
            variables.status
          );
          return {
            success: true,
            data: result.map(workspace => ({
              id: workspace._id.toString(),
              name: workspace.name,
              description: workspace.description,
              organizationUnitId: workspace.organizationUnitId,
              headId: workspace.headId,
              status: workspace.status,
              members: workspace.members,
              restrictions: workspace.restrictions,
              defaultAccessEnabled: workspace.defaultAccessEnabled,
              dashboardUrl: workspace.dashboardUrl,
              createdAt: workspace.createdAt,
              updatedAt: workspace.updatedAt,
              createdBy: workspace.createdBy,
              updatedBy: workspace.updatedBy
            }))
          };
        }

        default:
          throw new HttpException(`Invalid operation: ${operation}`, HttpStatus.BAD_REQUEST);
      }
    } catch (error) {
      const status = error?.status || HttpStatus.INTERNAL_SERVER_ERROR;
      const message = error?.message || 'Webhook failed';
      return { success: false, error: message, statusCode: status };
    }
  }

  private extractUserIdFromAuthHeader(authorization?: string): string | null {
    if (!authorization || !authorization.startsWith('Bearer ')) return null;
    const token = authorization.substring(7);
    try {
      const decoded: any = this.jwtService.verify(token);
      return decoded?.sub || null;
    } catch {
      return null;
    }
  }

  private extractUserRoleFromAuthHeader(authorization?: string): string | null {
    if (!authorization || !authorization.startsWith('Bearer ')) return null;
    const token = authorization.substring(7);
    try {
      const decoded: any = this.jwtService.verify(token);
      return decoded?.role || null;
    } catch {
      return null;
    }
  }
}
