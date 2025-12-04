import { Body, Controller, Headers, HttpException, HttpStatus, Logger, Post, Req } from '@nestjs/common';
import { Request } from 'express';
import { JwtService } from '@nestjs/jwt';
import { MembersService } from '../services/members.service';
import { WorkspaceService } from '../services/workspace.service';
import { ProductsService } from '../services/products.service';
import { GroupProductsService } from '../services/group-products.service';
import { Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { GroupMember, GroupMemberDocument } from '../db/schemas/GroupMember.schema';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, retry, timeout } from 'rxjs';

@Controller('webhook')
export class MemberWebhookController {
  private readonly logger = new Logger(MemberWebhookController.name);
  private readonly authRpcTimeoutMs = Number(process.env.AUTH_RPC_TIMEOUT_MS ?? 5000);
  private readonly authRpcRetryAttempts = Number(process.env.AUTH_RPC_RETRY_ATTEMPTS ?? 1);
  private readonly authRpcRetryDelayMs = Number(process.env.AUTH_RPC_RETRY_DELAY_MS ?? 150);
  private readonly clientRpcTimeoutMs = Number(process.env.CLIENT_RPC_TIMEOUT_MS ?? 5000);
  private readonly clientRpcRetryAttempts = Number(process.env.CLIENT_RPC_RETRY_ATTEMPTS ?? 1);
  private readonly clientRpcRetryDelayMs = Number(process.env.CLIENT_RPC_RETRY_DELAY_MS ?? 150);

  constructor(
    private readonly jwtService: JwtService,
    private readonly membersService: MembersService,
    private readonly workspaceService: WorkspaceService,
    private readonly productsService: ProductsService,
    private readonly groupProductsService: GroupProductsService,
    @Inject('RABBITMQ_SERVICE') private readonly rabbitClient: ClientProxy,
    @Inject('AUTH_RABBITMQ_SERVICE') private readonly authClient: ClientProxy,
    @InjectModel(GroupMember.name) private readonly groupMemberModel: Model<GroupMemberDocument>,
  ) {}

  @Post('admin-team-service')
  async handle(@Body() payload: any, @Headers('authorization') authorization?: string, @Req() req?: Request & { user?: any }) {
    try {
      const { operation, variables = {} } = payload || {};
      if (!operation) {
        throw new HttpException('Operation is required', HttpStatus.BAD_REQUEST);
      }
      const claim = (req as any)?.user || null;
      const userId = claim?.id ?? this.extractUserIdFromAuthHeader(authorization);
      const role = claim?.role ?? this.extractUserRoleFromAuthHeader(authorization);
      switch (operation) {
        case 'createAssignedWorkspaceWithHead': {
          const userId = this.extractUserIdFromAuthHeader(authorization);
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const { name, finalUrl, description, headMemberId, organizationUnitId, enterpriseFeatures, defaultIntegrations } = variables?.input || {};

          // Validate head member exists via auth-service
          await this.fetchAuthUserOrThrow(headMemberId, 'headMemberId not found', 'createAssignedWorkspaceWithHead.headMember');

          // Validate organization unit exists via RabbitMQ (client-service)
          const unit = await this.fetchOrganizationUnitOrThrow(
            organizationUnitId,
            'Organization unit not found',
            'createAssignedWorkspaceWithHead.organizationUnit',
          );

          // Validate member is HEAD of that organization
          const unitHeadId = unit?.headId || unit?.head?.id || unit?.head?._id;
          if (!unitHeadId) {
            throw new HttpException('Organization unit has no head assigned', HttpStatus.BAD_REQUEST);
          }
          if (unitHeadId !== headMemberId) {
            throw new HttpException('headMemberId is not HEAD of the specified organization unit', HttpStatus.BAD_REQUEST);
          }

          const result = await this.workspaceService.createAssignedWorkspaceWithHead({
            name,
            finalUrl,
            description,
            headMemberId,
            organizationUnitId,
            adminId: userId,
            enterpriseFeatures,
            defaultIntegrations,
          });
          return { success: true, data: result };
        }
        case 'createUnassignedWorkspace': {
          const userId = this.extractUserIdFromAuthHeader(authorization);
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const { name, finalUrl, description, enterpriseFeatures, defaultIntegrations } = variables?.input || {};
          const result = await this.workspaceService.createUnassignedWorkspace({
            name,
            finalUrl,
            description,
            adminId: userId,
            enterpriseFeatures,
            defaultIntegrations,
          });
          return { success: true, data: result };
        }
        case 'createMember': {
          const member = await this.membersService.createMember(variables.input, userId);
          return { success: true, data: { id: member._id.toString() } };
        }
        case 'sendMemberCredentials': {
          await this.membersService.sendMemberCredentials(variables.memberId);
          return { success: true };
        }
        case 'listHeads': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = (variables?.input || variables || {}) as any;
          const first = Math.min(Math.max((input.first ?? 20) as number, 1), 100);
          const after = input.after ?? null;

          // Retry org.listHeads to mitigate intermittent RMQ race conditions
          const headsRes: any = await (async () => {
            const attempts = 3; const delayMs = 200;
            let lastErr: any;
            for (let i = 0; i < attempts; i++) {
              try {
                return await firstValueFrom(
                  this.rabbitClient.send('org.listHeads', { status: 'ACTIVE', first, after }).pipe(timeout(8000))
                );
              } catch (e) {
                lastErr = e;
                await new Promise(r => setTimeout(r, delayMs));
              }
            }
            throw new HttpException(lastErr?.message || 'org.listHeads failed', HttpStatus.BAD_GATEWAY);
          })();

          const edges = Array.isArray(headsRes?.edges) ? headsRes.edges : [];
          const headIds: string[] = Array.from(new Set(
            edges.map((e: any) => e?.node?.headId).filter((v: any) => typeof v === 'string')
          ));
          const usersMap = await this.fetchAuthUsersBatchOptional(headIds, 'listHeads.enrich');
          const enrichedEdges = edges.map((e: any) => {
            const node = e?.node || {};
            const headId = node.headId;
            const u: any = headId ? usersMap.get(headId) : null;
            return {
              cursor: e.cursor,
              node: {
                headId,
                name: u ? ([u.firstName, u.lastName].filter(Boolean).join(' ') || u.email) : null,
                imageUrl: u ? (u.image || u.imageUrl || u.avatarUrl || null) : null,
                organizationUnitId: node.organizationUnitId,
                organizationUnitName: node.organizationUnitName,
              },
            };
          });

          return {
            success: true,
            data: {
              edges: enrichedEdges,
              pageInfo: headsRes?.pageInfo || { hasNextPage: false, endCursor: null },
            },
          };
        }
        case 'listUsersWithMembership': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = (variables?.input || variables || {}) as any;
          const workspaceId: string | undefined = input.workspaceId || input.workspaceMongoId || input.workspace || (input.scope?.type === 'workspace' ? input.scope?.id : undefined);
          if (!workspaceId) {
            throw new HttpException('workspaceId is required', HttpStatus.BAD_REQUEST);
          }
          if (!Types.ObjectId.isValid(workspaceId)) {
            throw new HttpException('Invalid workspaceId', HttpStatus.BAD_REQUEST);
          }

          const search = input.search || {};
          const pagination = input.pagination || {};
          const q: string | undefined = search.q?.toString?.();
          const exact: boolean = !!search.exact;
          const status: string | undefined = search.status?.toString?.();
          const first = Math.min(Math.max((pagination.first ?? pagination.limit ?? 20) as number, 1), 100);
          const after = pagination.after ?? pagination.cursor ?? null;

          const listReq: any = { q, exact, status, first, after, sort: { field: 'createdAt', direction: 'desc' } };
          const authRes: any = await firstValueFrom(
            this.authClient.send('auth.listUsers', listReq).pipe(timeout(10000))
          );
          if (!authRes?.success) {
            throw new HttpException(authRes?.error || 'auth.listUsers failed', HttpStatus.BAD_GATEWAY);
          }

          const edges: any[] = Array.isArray(authRes.edges) ? authRes.edges : [];
          const userIds: string[] = edges.map((e: any) => e?.node?.id).filter((v: any) => typeof v === 'string');

          let roleByUserId = new Map<string, string>();
          if (userIds.length > 0) {
            const objIds = userIds.filter(id => Types.ObjectId.isValid(id)).map(id => new Types.ObjectId(id));
            const match: any = { memberId: { $in: objIds }, workspaceId: new Types.ObjectId(workspaceId) };

            const rows = await this.groupMemberModel.aggregate([
              { $match: match },
              { $sort: { createdAt: -1 } },
              { $group: { _id: '$memberId', role: { $first: '$role' } } },
            ]).exec();
            roleByUserId = new Map<string, string>(rows.map((r: any) => [r._id.toString(), r.role]));
          }

          const mergedEdges = edges.map((e: any) => {
            const id = e?.node?.id;
            const roleVal = id ? roleByUserId.get(id) : undefined;
            return {
              node: e.node,
              isMember: !!roleVal,
              workspaceRole: roleVal || null,
              cursor: e.cursor,
            };
          });

          return {
            success: true,
            data: {
              edges: mergedEdges,
              pageInfo: authRes.pageInfo || { hasNextPage: false, endCursor: null },
              totalCount: authRes.totalCount ?? 0,
            },
          };
        }
        case 'listWorkspaces': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const page = await this.workspaceService.listWorkspaces({
            status: input.status,
            type: input.type,
            search: input.search,
            organizationUnitId: input.organizationUnitId,
            first: input.first,
            after: input.after,
            page: input.page,
            pageSize: input.pageSize,
          });
          return { success: true, data: page };
        }
        case 'createProduct': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { name, description } = input;
          const res = await this.productsService.createProduct({ name, description, addedBy: userId });
          return { success: true, data: res };
        }
        case 'deleteProduct': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { productId } = input;
          const res = await this.productsService.deleteProduct({ productId });
          return { success: true, data: res };
        }
        case 'listProducts': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { search, first, after } = input;
          const res = await this.productsService.listProducts({ search, first, after });
          return { success: true, data: res };
        }
        case 'getWorkspaceById': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { workspaceMongoId } = input;
          const { workspace } = await this.workspaceService.getWorkspaceAndMembersById(workspaceMongoId, false);
          if (!workspace) {
            throw new HttpException('Workspace not found', HttpStatus.NOT_FOUND);
          }

          // Enrich org unit and head via RMQ (best-effort)
          let orgUnit: any = null;
          if (workspace.assignedOrganizationUnitId) {
            orgUnit = await this.fetchOrganizationUnitOptional(
              workspace.assignedOrganizationUnitId.toString(),
              'getWorkspaceById.organizationUnit',
            );
          }
          let headUser: any = null;
          if (workspace.headOfOrganizationMemberId) {
            headUser = await this.fetchAuthUserOptional(
              workspace.headOfOrganizationMemberId.toString(),
              'getWorkspaceById.headUser',
            );
          }

          const node = {
            id: workspace._id.toString(),
            name: workspace.name,
            type: workspace.type,
            status: workspace.status,
            workspaceId: workspace.workspaceId,
            finalUrl: workspace.finalUrl,
            description: workspace.description,
            restrictions: workspace.restrictions,
            defaultAccessWorkspace: workspace.defaultAccessWorkspace,
            assignedOrganizationUnit: orgUnit ? { id: orgUnit._id?.toString() || orgUnit.id, name: orgUnit.name, abbreviation: orgUnit.abbreviation } : null,
            headOfOrganization: headUser ? {
              id: headUser.id || headUser._id,
              name: [headUser.firstName, headUser.lastName].filter(Boolean).join(' ') || headUser.email,
              email: headUser.email,
              avatar: headUser.image || headUser.imageUrl || headUser.avatarUrl || null,
              isProtected: true,
            } : null,
            productAccess: workspace.productAccess,
            productAdministration: workspace.productAdministration,
            currentPlan: workspace.currentPlan,
            defaultGroupId: workspace.defaultGroupId?.toString() || null,
            createdBy: workspace.createdBy.toString(),
            createdAt: workspace.createdAt,
            updatedAt: workspace.updatedAt,
            membersCount: await this.workspaceService.countWorkspaceMembers(workspace._id.toString()),
          };

          return { success: true, data: node };
        }
        case 'listWorkspaceMembers': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = (variables?.input || variables || {}) as any;
          const workspaceId: string | undefined = input.workspaceMongoId || input.workspaceId || input.workspace;
          if (!workspaceId) {
            throw new HttpException('workspaceMongoId is required', HttpStatus.BAD_REQUEST);
          }
          if (!Types.ObjectId.isValid(workspaceId)) {
            throw new HttpException('Invalid workspaceMongoId', HttpStatus.BAD_REQUEST);
          }

          const search = input.search || {};
          const pagination = input.pagination || {};
          const q: string | undefined = search.q?.toString?.();
          const exact: boolean = !!search.exact;
          const status: string | undefined = search.status?.toString?.();
          const first = Math.min(Math.max((pagination.first ?? pagination.limit ?? 20) as number, 1), 100);
          const after = pagination.after ?? pagination.cursor ?? null;
          const pageNum = Number(pagination.page ?? input.page);
          const pageSize = Number(pagination.pageSize ?? input.pageSize ?? pagination.limit);

          const page = await this.workspaceService.listWorkspaceMembers({
            workspaceMongoId: workspaceId,
            search: { q, exact, status },
            first,
            after,
            page: pageNum && pageNum > 0 ? pageNum : undefined,
            pageSize: pageSize && pageSize > 0 ? Math.min(Math.max(pageSize, 1), 100) : undefined,
          });
          return { success: true, data: page };
        }
        case 'assignProductToGroup': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { groupId } = input;
          const productId: string | undefined = input.productId;
          const productIdsRaw: any = input.productIds || input.products;
          const productIds: string[] | null = Array.isArray(productIdsRaw) ? productIdsRaw.map((x: any) => String(x)).filter(Boolean) : null;

          if (productIds && productIds.length > 0) {
            const res = await this.groupProductsService.assignProductsToGroup({ groupId, productIds, assignedBy: userId });
            return { success: true, data: res };
          }

          if (!productId) {
            throw new HttpException('productId or productIds is required', HttpStatus.BAD_REQUEST);
          }
          const res = await this.groupProductsService.assignProductToGroup({ groupId, productId, assignedBy: userId });
          return { success: true, data: res };
        }
        case 'removeProductFromGroup': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { groupId, productId } = input;
          const res = await this.groupProductsService.removeProductFromGroup({ groupId, productId });
          return { success: true, data: res };
        }
        case 'listGroupProducts': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { groupId, search, first, after, page, pageSize } = input;
          const res = await this.groupProductsService.listGroupProducts({ groupId, search, first, after, page, pageSize });
          return { success: true, data: res };
        }
        case 'deleteWorkspace': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { workspaceMongoId, force } = input;
          const res = await this.workspaceService.deleteWorkspace({ workspaceMongoId, force: !!force, adminId: userId });
          return { success: true, data: res };
        }
        case 'canAccessProduct': {
          const input = variables?.input || {};
          let { memberId, productId } = input as { memberId?: string; productId?: string };
          if (!productId) {
            throw new HttpException('memberId and productId are required', HttpStatus.BAD_REQUEST);
          }
          // Any-role auth: ADMIN can check any member; others can only check themselves.
          // For non-admin, default to JWT subject if memberId is not provided.
          if (!userId) {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          if (role !== 'ADMIN') {
            memberId = memberId || userId;
            if (memberId !== userId) {
              throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
            }
          }
          const res = await this.workspaceService.canAccessProduct({ memberId: memberId!, productId });
          return { success: true, data: res };
        }
        case 'getGroupById': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { groupMongoId } = input;
          const result = await this.workspaceService.getGroupById(groupMongoId);
          return { success: true, data: result };
        }
        case 'listGroupMembers': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = (variables?.input || variables || {}) as any;
          const groupId: string | undefined = input.groupMongoId || input.groupId || input.group;
          if (!groupId) {
            throw new HttpException('groupMongoId is required', HttpStatus.BAD_REQUEST);
          }
          if (!Types.ObjectId.isValid(groupId)) {
            throw new HttpException('Invalid groupMongoId', HttpStatus.BAD_REQUEST);
          }

          const search = input.search || {};
          const pagination = input.pagination || {};
          const q: string | undefined = search.q?.toString?.();
          const exact: boolean = !!search.exact;
          const status: string | undefined = search.status?.toString?.();
          const first = Math.min(Math.max((pagination.first ?? pagination.limit ?? 20) as number, 1), 100);
          const after = pagination.after ?? pagination.cursor ?? null;
          const pageNum = Number(pagination.page ?? input.page);
          const pageSize = Number(pagination.pageSize ?? input.pageSize ?? pagination.limit);

          const page = await this.workspaceService.listGroupMembers({
            groupMongoId: groupId,
            search: { q, exact, status },
            first,
            after,
            page: pageNum && pageNum > 0 ? pageNum : undefined,
            pageSize: pageSize && pageSize > 0 ? Math.min(Math.max(pageSize, 1), 100) : undefined,
          });
          return { success: true, data: page };
        }
        case 'addMemberToWorkspace': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { workspaceMongoId, groupMongoId, memberId, role: memberRole } = input;

          if (!workspaceMongoId && !groupMongoId) {
            throw new HttpException('Either workspaceMongoId or groupMongoId is required', HttpStatus.BAD_REQUEST);
          }

          // Validate member exists via auth-service with fallback
          await this.fetchAuthUserOrThrow(memberId, 'Member not found', 'addMemberToWorkspace.member');

          if (workspaceMongoId) {
            // Validate workspace exists and not already contains member
            const wsCheck = await this.workspaceService.getWorkspaceAndMembersById(workspaceMongoId);
            if (!wsCheck.workspace) {
              throw new HttpException('Workspace not found', HttpStatus.NOT_FOUND);
            }
            const existingMember = wsCheck.members.find(m => m.memberId.toString() === memberId);
            if (existingMember) {
              throw new HttpException(`Member is already in this workspace with role: ${existingMember.role}`, HttpStatus.CONFLICT);
            }
          }

          const res = await this.workspaceService.addMemberToWorkspace({
            workspaceMongoId,
            groupMongoId,
            memberId,
            role: memberRole,
            addedBy: userId,
          });
          return { success: true, data: res };
        }
        case 'removeMember': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { workspaceMongoId, groupMongoId, memberId } = input;
          const res = await this.workspaceService.removeMemberFromScope({ workspaceMongoId, groupMongoId, memberId });
          return { success: true, data: res };
        }
        case 'updateMemberRole': {
          if (!userId || role !== 'ADMIN') {
            throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          }
          const input = variables?.input || {};
          const { workspaceMongoId, groupMongoId, memberId, role: memberRole, makeHead, strictActive } = input;
          const res = await this.workspaceService.updateMemberRoleInScope({ workspaceMongoId, groupMongoId, memberId, role: memberRole, makeHead: !!makeHead, strictActive });
          return { success: true, data: res };
        }
        default:
          throw new HttpException(`Invalid operation: ${operation}`, HttpStatus.BAD_REQUEST);
      }
    } catch (error) {
      const status = error?.status || error?.response?.status || HttpStatus.INTERNAL_SERVER_ERROR;
      const isProd = process.env.NODE_ENV === 'production';
      const networkInfo = {
        code: error?.code,
        errno: error?.errno,
        syscall: error?.syscall,
        address: error?.address,
        port: error?.port,
      };
      const responseBody: any = {
        success: false,
        message: error?.message || 'Webhook failed',
        errorName: error?.name,
        upstream: error?.response?.data || error?.response?.statusText,
        network: networkInfo,
      };
      if (!isProd) {
        responseBody.stack = error?.stack;
      }
      throw new HttpException(responseBody, status);
    }
  }

  private async fetchAuthUserOrThrow(userId: string, notFoundMessage: string, context: string): Promise<any> {
    if (!userId) {
      throw new HttpException(notFoundMessage, HttpStatus.BAD_REQUEST);
    }
    try {
      const res: any = await firstValueFrom(
        this.authClient
          .send('auth.getUserById', { userId })
          .pipe(
            timeout(this.authRpcTimeoutMs),
            retry({ count: this.authRpcRetryAttempts, delay: this.authRpcRetryDelayMs })
          )
      );
      if (res?.success && res?.user) {
        return res.user;
      }
      const detail = res?.error || 'User not found';
      this.logger.warn(`[AuthRPC] ${context}: ${detail} (userId=${userId})`);
      throw new HttpException(notFoundMessage, HttpStatus.BAD_REQUEST);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error?.message || 'auth.getUserById failed';
      this.logger.error(`[AuthRPC] ${context}: ${message} (userId=${userId})`);
      throw new HttpException(message, HttpStatus.BAD_GATEWAY);
    }
  }

  private async fetchAuthUserOptional(userId: string, context: string): Promise<any | null> {
    if (!userId) return null;
    try {
      const res: any = await firstValueFrom(
        this.authClient
          .send('auth.getUserById', { userId })
          .pipe(
            timeout(this.authRpcTimeoutMs),
            retry({ count: this.authRpcRetryAttempts, delay: this.authRpcRetryDelayMs })
          )
      );
      if (res?.success && res?.user) {
        return res.user;
      }
      const detail = res?.error || 'User not found';
      this.logger.debug(`[AuthRPC] ${context}: ${detail} (userId=${userId})`);
      return null;
    } catch (error) {
      const message = error instanceof HttpException ? error.message : (error?.message || 'auth.getUserById failed');
      this.logger.debug(`[AuthRPC] ${context}: ${message} (userId=${userId})`);
      return null;
    }
  }

  private async fetchAuthUsersBatchOptional(userIds: string[], context: string): Promise<Map<string, any>> {
    const result = new Map<string, any>();
    const ids = Array.isArray(userIds) ? userIds.filter((v) => typeof v === 'string') : [];
    if (ids.length === 0) return result;
    try {
      const res: any = await firstValueFrom(
        this.authClient
          .send('auth.getUsersByIds', { userIds: ids })
          .pipe(
            timeout(this.authRpcTimeoutMs),
            retry({ count: this.authRpcRetryAttempts, delay: this.authRpcRetryDelayMs })
          )
      );
      if (res?.success && Array.isArray(res.users)) {
        for (const u of res.users) {
          if (u?.id) result.set(String(u.id), u);
        }
      } else {
        this.logger.debug(`[AuthRPC] ${context}: batch users not found or failed`);
      }
    } catch (error) {
      const message = error instanceof HttpException ? error.message : (error?.message || 'auth.getUsersByIds failed');
      this.logger.debug(`[AuthRPC] ${context}: ${message}`);
    }
    return result;
  }

  private async fetchOrganizationUnitOrThrow(unitId: string, notFoundMessage: string, context: string): Promise<any> {
    if (!unitId) {
      throw new HttpException(notFoundMessage, HttpStatus.BAD_REQUEST);
    }
    try {
      const res: any = await firstValueFrom(
        this.rabbitClient
          .send('org.getOrganizationUnit', { unitId })
          .pipe(
            timeout(this.clientRpcTimeoutMs),
            retry({ count: this.clientRpcRetryAttempts, delay: this.clientRpcRetryDelayMs })
          )
      );
      if (res?.success && res?.unit) {
        return res.unit;
      }
      const detail = res?.error || 'Organization unit not found';
      this.logger.warn(`[ClientRPC] ${context}: ${detail} (unitId=${unitId})`);
      throw new HttpException(notFoundMessage, HttpStatus.BAD_REQUEST);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      const message = error?.message || 'org.getOrganizationUnit failed';
      this.logger.error(`[ClientRPC] ${context}: ${message} (unitId=${unitId})`);
      throw new HttpException(message, HttpStatus.BAD_GATEWAY);
    }
  }

  private async fetchOrganizationUnitOptional(unitId: string, context: string): Promise<any | null> {
    if (!unitId) return null;
    try {
      const res: any = await firstValueFrom(
        this.rabbitClient
          .send('org.getOrganizationUnit', { unitId })
          .pipe(
            timeout(this.clientRpcTimeoutMs),
            retry({ count: this.clientRpcRetryAttempts, delay: this.clientRpcRetryDelayMs })
          )
      );
      if (res?.success && res?.unit) {
        return res.unit;
      }
      const detail = res?.error || 'Organization unit not found';
      this.logger.debug(`[ClientRPC] ${context}: ${detail} (unitId=${unitId})`);
      return null;
    } catch (error) {
      const message = error instanceof HttpException ? error.message : (error?.message || 'org.getOrganizationUnit failed');
      this.logger.debug(`[ClientRPC] ${context}: ${message} (unitId=${unitId})`);
      return null;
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

