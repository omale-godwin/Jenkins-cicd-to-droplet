import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Workspace, WorkspaceDocument, WorkspaceRestrictions, WorkspaceStatus, WorkspaceType } from '../db/schemas/Workspace.schema';
import { Group, GroupDocument } from '../db/schemas/Group.schema';
import { GroupMember, GroupMemberDocument, GroupMemberRole, GroupMemberStatus } from '../db/schemas/GroupMember.schema';
import { GroupProduct, GroupProductDocument } from '../db/schemas/GroupProduct.schema';
import { Product, ProductDocument } from '../db/schemas/Product.schema';
import { Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, retry, timeout } from 'rxjs';

@Injectable()
export class WorkspaceService {
  constructor(
    @InjectModel(Workspace.name) private readonly workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(Group.name) private readonly groupModel: Model<GroupDocument>,
    @InjectModel(GroupMember.name) private readonly groupMemberModel: Model<GroupMemberDocument>,
    @InjectModel(GroupProduct.name) private readonly groupProductModel: Model<GroupProductDocument>,
    @InjectModel(Product.name) private readonly productModel: Model<ProductDocument>,
    @Inject('RABBITMQ_SERVICE') private readonly rabbitClient: ClientProxy,
    @Inject('AUTH_RABBITMQ_SERVICE') private readonly authClient: ClientProxy,
  ) {}

  private generateWorkspaceId(): string {
    const rand = Math.floor(100000 + Math.random() * 900000);
    return `WP${rand}`;
  }

  async syncHeadForOrgUnit(unitId: string, headId: string, assignedBy?: string | null, workspaceMongoId?: string): Promise<void> {
    if (!Types.ObjectId.isValid(unitId)) return;
    if (!Types.ObjectId.isValid(headId)) return;
    const orgUnitObjId = new Types.ObjectId(unitId);
    const headObjId = new Types.ObjectId(headId);

    // Prefer direct workspace id if provided
    let workspaces: Array<{ _id: Types.ObjectId; createdBy?: Types.ObjectId | string } & any> = [];
    if (workspaceMongoId && Types.ObjectId.isValid(workspaceMongoId)) {
      const ws = await this.workspaceModel
        .findOne({ _id: new Types.ObjectId(workspaceMongoId), type: WorkspaceType.ASSIGNED, status: { $in: [WorkspaceStatus.ACTIVE, WorkspaceStatus.PROVISIONING] } })
        .select({ _id: 1, createdBy: 1 })
        .lean();
      if (ws) {
        workspaces = [ws as any];
      }
    }

    // Otherwise resolve via org.getOrganizationUnit (uses unit.workspaceId)
    try {
      const unitRes: any = await firstValueFrom(
        this.rabbitClient.send('org.getOrganizationUnit', { unitId }).pipe(timeout(5000))
      ).catch(() => null);
      const wIdStr: string | null = unitRes?.success ? (unitRes.unit?.workspaceId?.toString?.() || null) : null;
      if (wIdStr && Types.ObjectId.isValid(wIdStr)) {
        const ws = await this.workspaceModel
          .findOne({ _id: new Types.ObjectId(wIdStr), type: WorkspaceType.ASSIGNED, status: { $in: [WorkspaceStatus.ACTIVE, WorkspaceStatus.PROVISIONING] } })
          .select({ _id: 1, createdBy: 1 })
          .lean();
        if (ws) workspaces = [ws as any];
      }
    } catch {}

    // Fallback: infer by assignedOrganizationUnitId
    if (workspaces.length === 0) {
      workspaces = await this.workspaceModel
        .find({ assignedOrganizationUnitId: orgUnitObjId, type: WorkspaceType.ASSIGNED, status: { $in: [WorkspaceStatus.ACTIVE, WorkspaceStatus.PROVISIONING] } })
        .select({ _id: 1, createdBy: 1 })
        .lean() as any[];
    }
    if (!workspaces || workspaces.length === 0) return;

    for (const w of workspaces) {
      const wsId = w._id.toString();
      const actor = (assignedBy && Types.ObjectId.isValid(assignedBy)) ? assignedBy : (w.createdBy?.toString?.() || null);

      // Ensure the new head has a membership in the workspace (default group)
      let hasMembership = !!(await this.groupMemberModel.exists({ workspaceId: w._id, memberId: headObjId }));
      if (!hasMembership && actor && typeof actor === 'string') {
        try {
          await this.addMemberToWorkspace({ workspaceMongoId: wsId, memberId: headId, role: GroupMemberRole.BASIC, addedBy: actor });
        } catch {}
        hasMembership = !!(await this.groupMemberModel.exists({ workspaceId: w._id, memberId: headObjId }));
      }
      if (!hasMembership) continue;

      // First, proactively demote any existing head flags other than the new head (robust against stale workspace.headOfOrganizationMemberId)
      await this.groupMemberModel.updateMany(
        { workspaceId: w._id, isHeadOfOrganization: true, memberId: { $ne: headObjId } },
        { $set: { isHeadOfOrganization: false, role: GroupMemberRole.BASIC } }
      );

      // Promote new head and update workspace state
      await this.updateMemberRoleInScope({ workspaceMongoId: wsId, memberId: headId, makeHead: true, strictActive: false });
      await this.workspaceModel.updateOne({ _id: w._id }, { $set: { headOfOrganizationMemberId: headObjId } });
    }
  }

  async listWorkspaceMembers(params: {
    workspaceMongoId: string;
    search?: { q?: string; exact?: boolean; status?: GroupMemberStatus | string };
    first?: number;
    after?: string; // cursor (groupMember _id string)
    page?: number;
    pageSize?: number;
  }): Promise<{
    edges: Array<{
      node: {
        id: string;
        memberId: string;
        role: GroupMemberRole;
        status: GroupMemberStatus;
        isHeadOfOrganization: boolean;
        isProtected: boolean;
        addedBy: string | null;
        createdAt: Date;
        profile: {
          id: string;
          firstName?: string;
          lastName?: string;
          email?: string;
          image?: string | null;
        } | null;
      };
      cursor: string;
    }>;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    totalCount: number;
    meta: { currentPage: number; pageSize: number; totalItems: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
  }> {
    if (!Types.ObjectId.isValid(params.workspaceMongoId)) {
      return { edges: [], pageInfo: { hasNextPage: false, endCursor: null }, totalCount: 0, meta: { currentPage: 1, pageSize: params.first ?? 20, totalItems: 0, totalPages: 1, hasNextPage: false, hasPrevPage: false } };
    }
    const workspaceId = new Types.ObjectId(params.workspaceMongoId);
    const pageSize = Math.min(Math.max((params.pageSize ?? params.first ?? 20), 1), 100);

    const baseFilter: any = { workspaceId };
    const status = params.search?.status as string | undefined;
    if (status) baseFilter.status = status;

    const totalCount = await this.groupMemberModel.countDocuments(baseFilter);

    const qRaw = params.search?.q?.toString?.();
    const q = qRaw ? qRaw.trim() : '';
    const exact = !!params.search?.exact;

    const makeMatcher = (needle: string, exact: boolean) => {
      if (!needle) return () => true;
      const n = needle.toLowerCase();
      if (exact) {
        return (u: any) => {
          const email = (u?.email || '').toLowerCase();
          const fn = (u?.firstName || '').toLowerCase();
          const ln = (u?.lastName || '').toLowerCase();
          return email === n || fn === n || ln === n;
        };
      }
      return (u: any) => {
        const email = (u?.email || '').toLowerCase();
        const fn = (u?.firstName || '').toLowerCase();
        const ln = (u?.lastName || '').toLowerCase();
        return email.includes(n) || fn.includes(n) || ln.includes(n);
      };
    };
    const matches = makeMatcher(q, exact);

    // Compute skip based on page/pageSize or fallback to cursor position (approximate by _id ordering)
    let skip = 0;
    const page = Number(params.page);
    if (page && page > 0) {
      skip = (page - 1) * pageSize;
    } else if (params.after && Types.ObjectId.isValid(params.after)) {
      skip = await this.groupMemberModel.countDocuments({ ...baseFilter, _id: { $gt: new Types.ObjectId(params.after) } });
    }
    const currentPage = Math.floor(skip / pageSize) + 1;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const hasNext = currentPage < totalPages;
    const hasPrev = currentPage > 1;

    const docs = await this.groupMemberModel
      .find(baseFilter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean<any>();

    const memberIds = docs.map((d: any) => d.memberId?.toString?.()).filter(Boolean);
    const profiles = await this.getUsersByIds(memberIds);
    const byId = new Map<string, any>(profiles.map((u: any) => [u.id, u]));

    const edges: Array<{ node: any; cursor: string }> = [];
    const isSearchActive = !!q;
    for (const m of docs) {
      const uid = m.memberId?.toString?.();
      const u = uid ? byId.get(uid) : null;
      if (isSearchActive) {
        if (!u) continue;
        if (!matches(u)) continue;
      }
      edges.push({
        node: {
          id: m._id.toString(),
          memberId: uid!,
          role: m.role,
          status: m.status,
          isHeadOfOrganization: !!m.isHeadOfOrganization,
          isProtected: !!m.isProtected,
          addedBy: m.addedBy?.toString?.() || null,
          createdAt: m.createdAt as Date,
          profile: u
            ? {
                id: u.id,
                firstName: u.firstName,
                lastName: u.lastName,
                email: u.email,
                image: u.image || u.imageUrl || u.avatarUrl || null,
              }
            : null,
        },
        cursor: m._id.toString(),
      });
    }

    const endCursor = edges.length ? edges[edges.length - 1].cursor : null;

    return {
      edges,
      pageInfo: { hasNextPage: hasNext, endCursor },
      totalCount,
      meta: {
        currentPage,
        pageSize,
        totalItems: totalCount,
        totalPages,
        hasNextPage: hasNext,
        hasPrevPage: hasPrev,
      },
    };
  }

  async countWorkspaceMembers(workspaceMongoId: string): Promise<number> {
    if (!Types.ObjectId.isValid(workspaceMongoId)) return 0;
    const workspaceId = new Types.ObjectId(workspaceMongoId);
    return await this.groupMemberModel.countDocuments({ workspaceId });
  }

  private async reserveWorkspaceId(): Promise<string> {
    // Simple retry to avoid rare collision
    for (let i = 0; i < 5; i++) {
      const candidate = this.generateWorkspaceId();
      const exists = await this.workspaceModel.exists({ workspaceId: candidate });
      if (!exists) return candidate;
    }
    throw new BadRequestException('Failed to reserve workspaceId');
  }

  private normalizeName(name: string): string {
    return (name || '').trim();
  }

  private async assertNameUnique(name: string, type: WorkspaceType): Promise<void> {
    const exists = await this.workspaceModel.exists({ name, type });
    if (exists) throw new BadRequestException('Workspace name already exists for this type');
  }

  async createUnassignedWorkspace(params: { name: string; finalUrl: string; description?: string; adminId: string; enterpriseFeatures?: boolean; defaultIntegrations?: boolean; }): Promise<{ id: string; workspaceId: string; defaultGroupId: string; }> {
    const name = this.normalizeName(params.name);
    if (!name) throw new BadRequestException('name is required');
    const finalUrl = (params.finalUrl || '').trim();
    if (!finalUrl) throw new BadRequestException('finalUrl is required');
    const createdBy = new Types.ObjectId(params.adminId);
    await this.assertNameUnique(name, WorkspaceType.UNASSIGNED);
    const workspaceId = await this.reserveWorkspaceId();

    const workspace = await this.workspaceModel.create({
      name,
      type: WorkspaceType.UNASSIGNED,
      status: WorkspaceStatus.PROVISIONING,
      workspaceId,
      finalUrl,
      description: params.description,
      restrictions: WorkspaceRestrictions.PRIVATE,
      defaultAccessWorkspace: false,
      enterpriseFeatures: params.enterpriseFeatures !== undefined ? !!params.enterpriseFeatures : true,
      defaultIntegrationsEnabled: params.defaultIntegrations !== undefined ? !!params.defaultIntegrations : true,
      assignedOrganizationUnitId: null,
      headOfOrganizationMemberId: null,
      productAccess: false,
      productAdministration: false,
      currentPlan: null,
      createdBy,
    });

    // Default group - name same as workspace
    const group = await this.groupModel.create({
      workspaceId: workspace._id,
      name: name,
      description: 'Default workspace group',
      system: true,
      deletable: false,
      status: 'ACTIVE',
      createdBy,
    });

    // Persist defaultGroupId on workspace
    await this.workspaceModel.updateOne({ _id: workspace._id }, { $set: { defaultGroupId: group._id } });

    return { id: workspace._id.toString(), workspaceId, defaultGroupId: group._id.toString() };
  }

  async createAssignedWorkspaceWithHead(params: { name: string; finalUrl: string; description?: string; headMemberId: string; organizationUnitId: string; adminId: string; enterpriseFeatures?: boolean; defaultIntegrations?: boolean; }): Promise<{ id: string; workspaceId: string; defaultGroupId: string; }> {
    const name = this.normalizeName(params.name);
    if (!name) throw new BadRequestException('name is required');
    const finalUrl = (params.finalUrl || '').trim();
    if (!finalUrl) throw new BadRequestException('finalUrl is required');
    if (!params.headMemberId) throw new BadRequestException('headMemberId is required');
    if (!Types.ObjectId.isValid(params.headMemberId)) throw new BadRequestException('invalid headMemberId');
    if (!Types.ObjectId.isValid(params.organizationUnitId)) throw new BadRequestException('invalid organizationUnitId');
    const createdBy = new Types.ObjectId(params.adminId);
    const headId = new Types.ObjectId(params.headMemberId);
    const orgUnitId = new Types.ObjectId(params.organizationUnitId);

    const existingAssigned = await this.workspaceModel.exists({
      assignedOrganizationUnitId: orgUnitId,
      type: WorkspaceType.ASSIGNED,
      status: { $ne: WorkspaceStatus.DELETED }
    });
    if (existingAssigned) {
      throw new BadRequestException('An assigned workspace already exists for this organization unit');
    }

    await this.assertNameUnique(name, WorkspaceType.ASSIGNED);
    const workspaceId = await this.reserveWorkspaceId();

    // Note: validation that headId is current head of orgUnitId should be enforced by caller or via RPC; we assume it here
    const workspace = await this.workspaceModel.create({
      name,
      type: WorkspaceType.ASSIGNED,
      status: WorkspaceStatus.PROVISIONING,
      workspaceId,
      finalUrl,
      description: params.description,
      restrictions: WorkspaceRestrictions.PRIVATE,
      defaultAccessWorkspace: false,
      enterpriseFeatures: params.enterpriseFeatures !== undefined ? !!params.enterpriseFeatures : true,
      defaultIntegrationsEnabled: params.defaultIntegrations !== undefined ? !!params.defaultIntegrations : true,
      assignedOrganizationUnitId: orgUnitId,
      headOfOrganizationMemberId: headId,
      productAccess: false,
      productAdministration: false,
      currentPlan: null,
      createdBy,
    });

    // Default group with head as protected admin - name same as workspace
    const group = await this.groupModel.create({
      workspaceId: workspace._id,
      name: name,
      description: 'Default workspace group',
      system: true,
      deletable: false,
      status: 'ACTIVE',
      createdBy,
    });

    // Persist defaultGroupId on workspace
    await this.workspaceModel.updateOne({ _id: workspace._id }, { $set: { defaultGroupId: group._id } });

    await this.groupMemberModel.create({
      groupId: group._id,
      workspaceId: workspace._id,
      memberId: headId,
      role: GroupMemberRole.ORGANISATION_SITE_ADMIN,
      status: GroupMemberStatus.ACTIVE,
      isHeadOfOrganization: true,
      isProtected: true,
      addedBy: createdBy,
    });

    try {
      await firstValueFrom(
        this.rabbitClient
          .send('org.setWorkspaceId', { unitId: params.organizationUnitId, workspaceId: workspace._id.toString() })
          .pipe(timeout(5000))
      );
    } catch (error) {
      // Log but don't fail - workspace is already created
      console.warn('[WorkspaceService] Failed to set workspaceId on org unit (non-critical):', error?.message || error);
    }

    return { id: workspace._id.toString(), workspaceId, defaultGroupId: group._id.toString() };
  }

  async listWorkspaces(params: {
    status?: WorkspaceStatus;
    type?: WorkspaceType;
    search?: string;
    organizationUnitId?: string;
    first?: number;
    after?: string; // cursor (workspace _id string)
    page?: number;
    pageSize?: number;
  }): Promise<{
    nodes: Array<{
      id: string;
      name: string;
      type: WorkspaceType;
      status: WorkspaceStatus;
      workspaceId: string;
      finalUrl: string;
      description?: string;
      restrictions: WorkspaceRestrictions;
      defaultAccessWorkspace: boolean;
      assignedOrganizationUnitId?: string | null;
      headOfOrganizationMemberId?: string | null;
      productAccess: boolean;
      productAdministration: boolean;
      currentPlan?: string;
      defaultGroupId?: string | null;
      createdBy: string;
      createdAt: Date;
      updatedAt: Date;
      memberCount: number;
      hasHead: boolean;
      organizationAssigned: boolean;
    }>;
    totalCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    meta: { currentPage: number; pageSize: number; totalItems: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
  }> {
    const filter: any = {};
    if (params.status) filter.status = params.status;
    if (params.type) filter.type = params.type;
    if (params.organizationUnitId && Types.ObjectId.isValid(params.organizationUnitId)) {
      filter.assignedOrganizationUnitId = new Types.ObjectId(params.organizationUnitId);
    }
    if (params.search) {
      filter.name = { $regex: params.search, $options: 'i' };
    }

    const pageSize = Math.min(Math.max((params.pageSize ?? params.first ?? 20), 1), 100);
    let skip = 0;
    if (params.page && params.page > 0) {
      skip = (params.page - 1) * pageSize;
    } else if (params.after && Types.ObjectId.isValid(params.after)) {
      // Count how many items precede the cursor in the current sort (createdAt desc, _id desc approximated by _id)
      skip = await this.workspaceModel.countDocuments({ ...filter, _id: { $gt: new Types.ObjectId(params.after) } });
    }

    const totalCount = await this.workspaceModel.countDocuments(filter);
    const currentPage = Math.floor(skip / pageSize) + 1;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const hasNextPage = currentPage < totalPages;
    const hasPrevPage = currentPage > 1;

    const items = await this.workspaceModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .select({
        name: 1,
        type: 1,
        status: 1,
        workspaceId: 1,
        finalUrl: 1,
        description: 1,
        restrictions: 1,
        defaultAccessWorkspace: 1,
        assignedOrganizationUnitId: 1,
        headOfOrganizationMemberId: 1,
        productAccess: 1,
        productAdministration: 1,
        currentPlan: 1,
        defaultGroupId: 1,
        createdBy: 1,
        createdAt: 1,
        updatedAt: 1,
      })
      .lean() as any[];
    const endCursor = items.length ? items[items.length - 1]._id.toString() : null;

    // Aggregate member counts for returned workspaces
    const workspaceIds = items.map(w => w._id);
    const counts = await this.groupMemberModel.aggregate([
      { $match: { workspaceId: { $in: workspaceIds } } },
      { $group: { _id: '$workspaceId', c: { $sum: 1 } } },
    ]);
    const countById = new Map<string, number>(counts.map(r => [r._id.toString(), r.c]));

    const nodes = items.map((w: any) => ({
      id: w._id.toString(),
      name: w.name,
      type: w.type,
      status: w.status,
      workspaceId: w.workspaceId,
      finalUrl: w.finalUrl,
      description: w.description,
      restrictions: w.restrictions,
      defaultAccessWorkspace: w.defaultAccessWorkspace,
      assignedOrganizationUnitId: w.assignedOrganizationUnitId ? w.assignedOrganizationUnitId.toString() : null,
      headOfOrganizationMemberId: w.headOfOrganizationMemberId ? w.headOfOrganizationMemberId.toString() : null,
      productAccess: w.productAccess,
      productAdministration: w.productAdministration,
      currentPlan: w.currentPlan,
      defaultGroupId: w.defaultGroupId ? w.defaultGroupId.toString() : null,
      createdBy: w.createdBy.toString(),
      createdAt: w.createdAt as Date,
      updatedAt: w.updatedAt as Date,
      memberCount: countById.get(w._id.toString()) ?? 0,
      hasHead: !!w.headOfOrganizationMemberId,
      organizationAssigned: !!w.assignedOrganizationUnitId,
    }));

    return {
      nodes,
      totalCount,
      pageInfo: { hasNextPage, endCursor },
      meta: {
        currentPage,
        pageSize,
        totalItems: totalCount,
        totalPages,
        hasNextPage,
        hasPrevPage,
      },
    };
  }

  async getWorkspaceAndMembersById(workspaceMongoId: string, includeMembers: boolean = true): Promise<{
    workspace: any | null;
    members: any[];
  }> {
    if (!Types.ObjectId.isValid(workspaceMongoId)) return { workspace: null, members: [] };
    const _id = new Types.ObjectId(workspaceMongoId);
    const workspace = await this.workspaceModel
      .findById(_id)
      .select({
        name: 1,
        type: 1,
        status: 1,
        workspaceId: 1,
        finalUrl: 1,
        description: 1,
        restrictions: 1,
        defaultAccessWorkspace: 1,
        assignedOrganizationUnitId: 1,
        headOfOrganizationMemberId: 1,
        productAccess: 1,
        productAdministration: 1,
        currentPlan: 1,
        defaultGroupId: 1,
        createdBy: 1,
        createdAt: 1,
        updatedAt: 1,
      })
      .lean();

    if (!workspace) return { workspace: null, members: [] };

    let members: any[] = [];
    if (includeMembers) {
      members = await this.groupMemberModel
        .find({ workspaceId: workspace._id })
        .sort({ createdAt: -1 })
        .lean();
    }

    return { workspace, members };
  }

  async ensureDefaultGroup(workspace: any, createdBy: Types.ObjectId): Promise<Types.ObjectId> {
    if (workspace.defaultGroupId) return new Types.ObjectId(workspace.defaultGroupId);
    const group = await this.groupModel.create({
      workspaceId: workspace._id,
      name: workspace.name,
      description: 'Default workspace group',
      system: true,
      deletable: false,
      status: 'ACTIVE',
      createdBy,
    });
    await this.workspaceModel.updateOne({ _id: workspace._id }, { $set: { defaultGroupId: group._id } });
    return group._id as Types.ObjectId;
  }

  async addMemberToWorkspace(params: {
    workspaceMongoId?: string;
    groupMongoId?: string;
    memberId: string;
    role?: GroupMemberRole;
    addedBy: string;
  }): Promise<{ added: boolean; member: any | null }>{
    const { workspaceMongoId, groupMongoId, memberId, role, addedBy } = params;
    if (!Types.ObjectId.isValid(memberId)) {
      throw new BadRequestException('Invalid memberId');
    }
    if (!workspaceMongoId && !groupMongoId) {
      throw new BadRequestException('Either workspaceMongoId or groupMongoId is required');
    }
    if (workspaceMongoId && !Types.ObjectId.isValid(workspaceMongoId)) {
      throw new BadRequestException('Invalid workspaceMongoId');
    }
    if (groupMongoId && !Types.ObjectId.isValid(groupMongoId)) {
      throw new BadRequestException('Invalid groupMongoId');
    }

    const createdBy = new Types.ObjectId(addedBy);
    let targetGroupId: Types.ObjectId;
    let targetWorkspaceId: Types.ObjectId;

    if (groupMongoId) {
      const group = await this.groupModel.findById(groupMongoId).lean();
      if (!group) throw new NotFoundException('Group not found');
      // group._id and group.workspaceId are ObjectId values in lean() doc; cast them directly
      targetGroupId = (group._id as unknown) as Types.ObjectId;
      targetWorkspaceId = (group.workspaceId as unknown) as Types.ObjectId;

      // Check membership only within this group
      const existsInGroup = await this.groupMemberModel.findOne({ groupId: targetGroupId, memberId: new Types.ObjectId(memberId) }).lean();
      if (existsInGroup) {
        return { added: false, member: existsInGroup };
      }
    } else {
      // workspaceMongoId path: use default group
      const workspaceRes = await this.getWorkspaceAndMembersById(workspaceMongoId!);
      if (!workspaceRes.workspace) throw new BadRequestException('Workspace not found');
      const workspace = workspaceRes.workspace;
      targetWorkspaceId = new Types.ObjectId(workspace._id);
      targetGroupId = await this.ensureDefaultGroup(workspace, createdBy);

      // For backward compatibility, if member already exists anywhere in workspace, return conflict-like response
      const existsAnywhere = await this.groupMemberModel.findOne({ workspaceId: targetWorkspaceId, memberId: new Types.ObjectId(memberId) }).lean();
      if (existsAnywhere) {
        return { added: false, member: existsAnywhere };
      }
    }

    const doc = await this.groupMemberModel.create({
      groupId: targetGroupId,
      workspaceId: targetWorkspaceId,
      memberId: new Types.ObjectId(memberId),
      role: role || GroupMemberRole.BASIC,
      status: GroupMemberStatus.ACTIVE,
      isHeadOfOrganization: false,
      isProtected: false,
      addedBy: createdBy,
    });
    return { added: true, member: (await this.groupMemberModel.findById(doc._id).lean()) };
  }

  async removeMemberFromScope(params: { workspaceMongoId?: string; groupMongoId?: string; memberId: string }): Promise<{ removedCount: number; workspaceId: string }>{
    const { workspaceMongoId, groupMongoId, memberId } = params;
    if (!Types.ObjectId.isValid(memberId)) {
      throw new BadRequestException('Invalid memberId');
    }
    const memberObjId = new Types.ObjectId(memberId);
    const hasWorkspace = !!workspaceMongoId;
    const hasGroup = !!groupMongoId;
    if ((hasWorkspace && hasGroup) || (!hasWorkspace && !hasGroup)) {
      throw new BadRequestException('Provide exactly one of workspaceMongoId or groupMongoId');
    }
    let workspace: any | null = null;
    let workspaceId: Types.ObjectId;
    if (workspaceMongoId) {
      if (!Types.ObjectId.isValid(workspaceMongoId)) {
        throw new BadRequestException('Invalid workspaceMongoId');
      }
      workspace = await this.workspaceModel.findById(workspaceMongoId).lean();
      if (!workspace) throw new NotFoundException('Workspace not found');
      workspaceId = (workspace._id as unknown) as Types.ObjectId;
    } else {
      if (!Types.ObjectId.isValid(groupMongoId!)) {
        throw new BadRequestException('Invalid groupMongoId');
      }
      const group = await this.groupModel.findById(groupMongoId).lean();
      if (!group) throw new NotFoundException('Group not found');
      workspaceId = (group.workspaceId as unknown) as Types.ObjectId;
      workspace = await this.workspaceModel.findById(workspaceId).lean();
      if (!workspace) throw new NotFoundException('Associated workspace not found');
    }

    const headIdStr = workspace.headOfOrganizationMemberId ? workspace.headOfOrganizationMemberId.toString() : null;
    if (headIdStr && headIdStr === memberObjId.toString()) {
      throw new BadRequestException('Cannot remove workspace head. Assign a new head first.');
    }
    const headMembership = await this.groupMemberModel.findOne({
      workspaceId: workspaceId,
      memberId: memberObjId,
      isHeadOfOrganization: true,
    }).lean();
    if (headMembership) {
      throw new BadRequestException('Cannot remove workspace head. Assign a new head first.');
    }

    const delRes = await this.groupMemberModel.deleteMany({ workspaceId: workspaceId, memberId: memberObjId });
    const removedCount = (delRes && (delRes as any).deletedCount) ? (delRes as any).deletedCount as number : 0;
    return { removedCount, workspaceId: workspaceId.toString() };
  }

  async updateMemberRoleInScope(params: { workspaceMongoId?: string; groupMongoId?: string; memberId: string; role?: GroupMemberRole; makeHead?: boolean; strictActive?: boolean }): Promise<{ updated: boolean; changes: { roleChanged: boolean; headAssigned: boolean; previousHeadId?: string | null } }>{
    const { workspaceMongoId, groupMongoId, memberId } = params;
    const role = params.role;
    const makeHead = !!params.makeHead;
    const strictActive = params.strictActive !== undefined ? !!params.strictActive : true;
    if (!role && !makeHead) {
      throw new BadRequestException('Provide role and/or makeHead');
    }
    if (!Types.ObjectId.isValid(memberId)) {
      throw new BadRequestException('Invalid memberId');
    }
    const memberObjId = new Types.ObjectId(memberId);
    const hasWorkspace = !!workspaceMongoId;
    const hasGroup = !!groupMongoId;
    if ((hasWorkspace && hasGroup) || (!hasWorkspace && !hasGroup)) {
      throw new BadRequestException('Provide exactly one of workspaceMongoId or groupMongoId');
    }
    let workspace: any | null = null;
    let workspaceId: Types.ObjectId;
    if (workspaceMongoId) {
      if (!Types.ObjectId.isValid(workspaceMongoId)) {
        throw new BadRequestException('Invalid workspaceMongoId');
      }
      workspace = await this.workspaceModel.findById(workspaceMongoId).lean();
      if (!workspace) throw new NotFoundException('Workspace not found');
      workspaceId = (workspace._id as unknown) as Types.ObjectId;
    } else {
      if (!Types.ObjectId.isValid(groupMongoId!)) {
        throw new BadRequestException('Invalid groupMongoId');
      }
      const group = await this.groupModel.findById(groupMongoId).lean();
      if (!group) throw new NotFoundException('Group not found');
      workspaceId = (group.workspaceId as unknown) as Types.ObjectId;
      workspace = await this.workspaceModel.findById(workspaceId).lean();
      if (!workspace) throw new NotFoundException('Associated workspace not found');
    }

    const membership = await this.groupMemberModel.findOne({ workspaceId: workspaceId, memberId: memberObjId }).lean();
    if (!membership) {
      throw new NotFoundException('Member not found in this workspace');
    }

    const session = await this.workspaceModel.db.startSession();
    try {
      const changes = { roleChanged: false, headAssigned: false, previousHeadId: null as string | null };
      await session.withTransaction(async () => {
        if (role) {
          const upd = await this.groupMemberModel.updateMany({ workspaceId: workspaceId, memberId: memberObjId }, { $set: { role } }).session(session);
          const modified = (upd as any)?.modifiedCount || 0;
          changes.roleChanged = modified > 0;
        }

        if (makeHead) {
          if (strictActive) {
            const activeMembership = await this.groupMemberModel.findOne({ workspaceId: workspaceId, memberId: memberObjId, status: GroupMemberStatus.ACTIVE }).session(session).lean();
            if (!activeMembership) {
              throw new BadRequestException('Member must be ACTIVE to be assigned as head');
            }
          }
          const currentHeadIdStr = workspace.headOfOrganizationMemberId ? workspace.headOfOrganizationMemberId.toString() : null;
          if (currentHeadIdStr !== memberObjId.toString()) {
            changes.previousHeadId = currentHeadIdStr;
            await this.workspaceModel.updateOne({ _id: workspaceId }, { $set: { headOfOrganizationMemberId: memberObjId } }).session(session);
            if (currentHeadIdStr && Types.ObjectId.isValid(currentHeadIdStr)) {
              await this.groupMemberModel.updateMany(
                { workspaceId: workspaceId, memberId: new Types.ObjectId(currentHeadIdStr) },
                { $set: { isHeadOfOrganization: false, role: GroupMemberRole.BASIC } }
              ).session(session);
              changes.roleChanged = true;
            }
            await this.groupMemberModel.updateMany(
              { workspaceId: workspaceId, memberId: memberObjId },
              { $set: { isHeadOfOrganization: true, role: GroupMemberRole.ORGANISATION_SITE_ADMIN } }
            ).session(session);
            changes.roleChanged = true;
            changes.headAssigned = true;
          }
        }
      });
      return { updated: changes.roleChanged || changes.headAssigned, changes };
    } finally {
      await session.endSession();
    }
  }

  async getGroupById(groupMongoId: string): Promise<any> {
    if (!Types.ObjectId.isValid(groupMongoId)) {
      throw new BadRequestException('Invalid groupMongoId');
    }

    const group = await this.groupModel.findById(groupMongoId).lean() as any;
    if (!group) {
      throw new NotFoundException('Group not found');
    }

    // Fetch workspace details
    const workspace = await this.workspaceModel.findById(group.workspaceId).lean() as any;
    if (!workspace) {
      throw new NotFoundException('Associated workspace not found');
    }

    // Members stats via counts (avoid loading full list)
    const membersCount = await this.groupMemberModel.countDocuments({ groupId: group._id });
    const activeMembers = await this.groupMemberModel.countDocuments({ groupId: group._id, status: GroupMemberStatus.ACTIVE });
    const headMembers = await this.groupMemberModel.countDocuments({ groupId: group._id, isHeadOfOrganization: true });
    const protectedMembers = await this.groupMemberModel.countDocuments({ groupId: group._id, isProtected: true });

    // Enrich workspace details
    let workspaceDetails = null;
    if (workspace) {
      workspaceDetails = {
        id: workspace._id.toString(),
        name: workspace.name,
        type: workspace.type,
        status: workspace.status,
        workspaceId: workspace.workspaceId,
        finalUrl: workspace.finalUrl,
        description: workspace.description,
        restrictions: workspace.restrictions,
        defaultAccessWorkspace: workspace.defaultAccessWorkspace,
        assignedOrganizationUnitId: workspace.assignedOrganizationUnitId?.toString() || null,
        headOfOrganizationMemberId: workspace.headOfOrganizationMemberId?.toString() || null,
        productAccess: workspace.productAccess,
        productAdministration: workspace.productAdministration,
        currentPlan: workspace.currentPlan,
        defaultGroupId: workspace.defaultGroupId?.toString() || null,
        createdBy: workspace.createdBy?.toString() || null,
        createdAt: workspace.createdAt,
        updatedAt: workspace.updatedAt,
        enterpriseFeatures: workspace.enterpriseFeatures,
        defaultIntegrationsEnabled: workspace.defaultIntegrationsEnabled,
      };
    }

    const productsCount = await this.groupProductModel.countDocuments({ groupId: group._id, status: 'ACTIVE' });

    return {
      id: group._id.toString(),
      name: group.name,
      description: group.description,
      system: group.system,
      deletable: group.deletable,
      status: group.status,
      workspaceId: group.workspaceId.toString(),
      createdBy: group.createdBy?.toString() || null,
      createdAt: group.createdAt,
      updatedAt: group.updatedAt,
      memberCount: membersCount,
      membersCount: membersCount,
      productsCount,
      workspace: workspaceDetails,
      stats: {
        totalMembers: membersCount,
        activeMembers,
        headMembers,
        protectedMembers,
      },
    };
  }

  async listGroupMembers(params: {
    groupMongoId: string;
    search?: { q?: string; exact?: boolean; status?: GroupMemberStatus | string };
    first?: number;
    after?: string; // cursor (groupMember _id string)
    page?: number;
    pageSize?: number;
  }): Promise<{
    edges: Array<{
      node: {
        id: string;
        memberId: string;
        role: GroupMemberRole;
        status: GroupMemberStatus;
        isHeadOfOrganization: boolean;
        isProtected: boolean;
        addedBy: string | null;
        createdAt: Date;
        profile: {
          id: string;
          firstName?: string;
          lastName?: string;
          email?: string;
          image?: string | null;
        } | null;
      };
      cursor: string;
    }>;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    totalCount: number;
    meta: { currentPage: number; pageSize: number; totalItems: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
  }> {
    if (!Types.ObjectId.isValid(params.groupMongoId)) {
      return { edges: [], pageInfo: { hasNextPage: false, endCursor: null }, totalCount: 0, meta: { currentPage: 1, pageSize: params.first ?? 20, totalItems: 0, totalPages: 1, hasNextPage: false, hasPrevPage: false } };
    }
    const groupId = new Types.ObjectId(params.groupMongoId);
    const pageSize = Math.min(Math.max((params.pageSize ?? params.first ?? 20), 1), 100);

    const baseFilter: any = { groupId };
    const status = params.search?.status as string | undefined;
    if (status) baseFilter.status = status;
    const totalCount = await this.groupMemberModel.countDocuments(baseFilter);

    const qRaw = params.search?.q?.toString?.();
    const q = qRaw ? qRaw.trim() : '';
    const exact = !!params.search?.exact;

    const makeMatcher = (needle: string, exact: boolean) => {
      if (!needle) return () => true;
      const n = needle.toLowerCase();
      if (exact) {
        return (u: any) => {
          const email = (u?.email || '').toLowerCase();
          const fn = (u?.firstName || '').toLowerCase();
          const ln = (u?.lastName || '').toLowerCase();
          return email === n || fn === n || ln === n;
        };
      }
      return (u: any) => {
        const email = (u?.email || '').toLowerCase();
        const fn = (u?.firstName || '').toLowerCase();
        const ln = (u?.lastName || '').toLowerCase();
        return email.includes(n) || fn.includes(n) || ln.includes(n);
      };
    };
    const matches = makeMatcher(q, exact);

    let skip = 0;
    if (params.page && params.page > 0) {
      skip = (params.page - 1) * pageSize;
    } else if (params.after && Types.ObjectId.isValid(params.after)) {
      skip = await this.groupMemberModel.countDocuments({ ...baseFilter, _id: { $gt: new Types.ObjectId(params.after) } });
    }
    const currentPage = Math.floor(skip / pageSize) + 1;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const hasNext = currentPage < totalPages;
    const hasPrev = currentPage > 1;

    const docs = await this.groupMemberModel
      .find(baseFilter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean<any>();

    const memberIds = docs.map((d: any) => d.memberId?.toString?.()).filter(Boolean);
    const profiles = await this.getUsersByIds(memberIds);
    const byId = new Map<string, any>(profiles.map((u: any) => [u.id, u]));

    const edges: Array<{ node: any; cursor: string }> = [];
    const isSearchActive = !!q;
    for (const m of docs) {
      const uid = m.memberId?.toString?.();
      const u = uid ? byId.get(uid) : null;
      if (isSearchActive) {
        if (!u) continue;
        if (!matches(u)) continue;
      }
      edges.push({
        node: {
          id: m._id.toString(),
          memberId: uid!,
          role: m.role,
          status: m.status,
          isHeadOfOrganization: !!m.isHeadOfOrganization,
          isProtected: !!m.isProtected,
          addedBy: m.addedBy?.toString?.() || null,
          createdAt: m.createdAt as Date,
          profile: u
            ? {
                id: u.id,
                firstName: u.firstName,
                lastName: u.lastName,
                email: u.email,
                image: u.image || u.imageUrl || u.avatarUrl || null,
              }
            : null,
        },
        cursor: m._id.toString(),
      });
    }

    const endCursor = edges.length ? edges[edges.length - 1].cursor : null;

    return {
      edges,
      pageInfo: { hasNextPage: hasNext, endCursor },
      totalCount,
      meta: {
        currentPage,
        pageSize,
        totalItems: totalCount,
        totalPages,
        hasNextPage: hasNext,
        hasPrevPage: hasPrev,
      },
    };
  }

  async countGroupMembers(groupMongoId: string): Promise<number> {
    if (!Types.ObjectId.isValid(groupMongoId)) return 0;
    const groupId = new Types.ObjectId(groupMongoId);
    return await this.groupMemberModel.countDocuments({ groupId });
  }

  // Helper to fetch multiple users from auth-service
  // NOTE: This has N+1 problem - consider implementing batch endpoint in auth service
  private async getUsersByIds(userIds: string[]): Promise<any[]> {
    const uniqueUserIds = [...new Set(userIds)];
    if (uniqueUserIds.length === 0) return [];

    // Process in smaller batches to avoid overwhelming RabbitMQ
    const batchSize = 15; // Process 15 users at a time
    const results: any[] = [];
    
    for (let i = 0; i < uniqueUserIds.length; i += batchSize) {
      const batch = uniqueUserIds.slice(i, i + batchSize);
      const batchPromises = batch.map(id =>
        firstValueFrom(
          this.authClient
            .send('auth.getUserById', { userId: id })
            .pipe(
              timeout(8000), // Increased timeout
              retry({ count: 2, delay: 300 })
            )
        ).catch(() => null)
      );
      const batchResults = await Promise.all(batchPromises);
      results.push(...batchResults);
    }
    
    return results.filter(r => r?.success && r?.user).map(r => r.user);
  }

  async deleteWorkspace(params: { workspaceMongoId: string; force?: boolean; adminId: string }): Promise<{ deleted: boolean; mode: 'soft' | 'hard' }>{
    const { workspaceMongoId, force } = params;
    if (!Types.ObjectId.isValid(workspaceMongoId)) {
      throw new BadRequestException('Invalid workspaceMongoId');
    }

    const session = await this.workspaceModel.db.startSession();
    try {
      return await session.withTransaction(async () => {
        const _id = new Types.ObjectId(workspaceMongoId);
        const workspace = await this.workspaceModel.findById(_id).session(session);
        if (!workspace) throw new NotFoundException('Workspace not found');

        // Collect groups under this workspace
        const groups = await this.groupModel.find({ workspaceId: _id }).session(session).select({ _id: 1 }).lean();
        const groupIds = groups.map(g => g._id);

        if (force) {
          // Hard delete: remove mappings, members, groups, then workspace
          if (groupIds.length > 0) {
            await this.groupProductModel.deleteMany({ groupId: { $in: groupIds } }).session(session);
            await this.groupMemberModel.deleteMany({ workspaceId: _id }).session(session);
            await this.groupModel.deleteMany({ workspaceId: _id }).session(session);
          } else {
            // Even if no groups found, still clear members under workspace safety
            await this.groupMemberModel.deleteMany({ workspaceId: _id }).session(session);
          }
          await this.workspaceModel.deleteOne({ _id }).session(session);
          return { deleted: true, mode: 'hard' };
        }

        // Soft delete: mark statuses to revoke access
        // Workspace: no ARCHIVED enum available, use INACTIVE to represent archived state
        await this.workspaceModel.updateOne({ _id }, { $set: { status: WorkspaceStatus.INACTIVE, defaultGroupId: null } }).session(session);
        if (groupIds.length > 0) {
          await this.groupModel.updateMany({ _id: { $in: groupIds } }, { $set: { status: 'INACTIVE' } }).session(session);
          await this.groupProductModel.updateMany({ groupId: { $in: groupIds } }, { $set: { status: 'INACTIVE' } }).session(session);
        }
        await this.groupMemberModel.updateMany({ workspaceId: _id }, { $set: { status: GroupMemberStatus.SUSPENDED } }).session(session);

        return { deleted: true, mode: 'soft' };
      });
    } finally {
      await session.endSession();
    }
  }

  async canAccessProduct(params: { memberId: string; productId: string }): Promise<{ canAccess: boolean }>{
    const { memberId, productId } = params;
    if (!Types.ObjectId.isValid(memberId) || !Types.ObjectId.isValid(productId)) {
      return { canAccess: false };
    }

    // Step 1: Member's ACTIVE group memberships
    const memberships = await this.groupMemberModel
      .find({ memberId: new Types.ObjectId(memberId), status: GroupMemberStatus.ACTIVE })
      .select({ groupId: 1 })
      .lean();
    if (!memberships.length) return { canAccess: false };
    const groupIds = memberships.map((m: any) => m.groupId as Types.ObjectId);

    // Step 2: ACTIVE groups subset
    const activeGroups = await this.groupModel
      .find({ _id: { $in: groupIds }, status: 'ACTIVE' })
      .select({ _id: 1, workspaceId: 1 })
      .lean();
    if (!activeGroups.length) return { canAccess: false };

    // Step 3: Workspaces not INACTIVE
    const wsIds = Array.from(new Set(activeGroups.map((g: any) => g.workspaceId as Types.ObjectId)));
    const activeWs = await this.workspaceModel
      .find({ _id: { $in: wsIds }, status: { $ne: WorkspaceStatus.INACTIVE } })
      .select({ _id: 1 })
      .lean();
    if (!activeWs.length) return { canAccess: false };
    const activeWsIdSet = new Set(activeWs.map((w: any) => w._id.toString()));

    const activeGroupIds = activeGroups
      .filter((g: any) => activeWsIdSet.has((g.workspaceId as Types.ObjectId).toString()))
      .map((g: any) => g._id as Types.ObjectId);
    if (!activeGroupIds.length) return { canAccess: false };

    // Step 4: ACTIVE group-product mapping
    const mappingExists = await this.groupProductModel.exists({
      groupId: { $in: activeGroupIds },
      productId: new Types.ObjectId(productId),
      status: 'ACTIVE',
    });

    return { canAccess: !!mappingExists };
  }
}


