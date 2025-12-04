import { Injectable, BadRequestException, NotFoundException, Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';
import { OrganizationUnit, OrganizationUnitDocument } from '../db/schemas/organization-unit.schema';
import { MemberUnitRole, MemberUnitRoleDocument } from '../db/schemas/member-unit-role.schema';
import { CreateOrganizationUnitInput } from '../graphql/inputs/create-organization-unit.input';
import { UpdateOrganizationUnitInput } from '../graphql/inputs/update-organization-unit.input';
import { AddMembersToUnitInput, RemoveMembersFromUnitInput, UpdateMemberUnitRoleInput } from '../graphql/inputs/member-unit-role.input';
import { ListOrganizationUnitsInput } from '../graphql/inputs/list-organization-units.input';
import { AuthRpcService } from './auth-rpc.service';

@Injectable()
export class OrganizationUnitService {
  constructor(
    @InjectModel(OrganizationUnit.name) private organizationUnitModel: Model<OrganizationUnitDocument>,
    @InjectModel(MemberUnitRole.name) private memberUnitRoleModel: Model<MemberUnitRoleDocument>,
    private readonly authRpc: AuthRpcService,
    @Inject('ADMIN_RABBITMQ_SERVICE') private readonly eventsClient: ClientProxy,
  ) {}

  private readonly authRpcTimeoutMs = Number(process.env.AUTH_RPC_TIMEOUT_MS ?? 20000);
  private readonly authRpcRetryAttempts = Number(process.env.AUTH_RPC_RETRY_ATTEMPTS ?? 2);
  private readonly authRpcRetryDelayMs = Number(process.env.AUTH_RPC_RETRY_DELAY_MS ?? 300);

  async createOrganizationUnit(input: CreateOrganizationUnitInput, createdBy: string) {
    const session = await this.organizationUnitModel.db.startSession();
    
    try {
      return await session.withTransaction(async () => {
        const existingUnit = await this.organizationUnitModel.findOne({ 
          name: input.name, 
          status: 'ACTIVE' 
        });
        
        if (existingUnit) {
          throw new BadRequestException('Unit name already exists');
        }

        // Validate head assignment BEFORE creating the unit
        if (input.headId) {
          const headExists = await this.validateMemberExists(input.headId);
          if (!headExists) {
            throw new BadRequestException('Head member not found');
          }

          // Check if the head is already assigned as head of another unit
          const existingHeadAssignment = await this.memberUnitRoleModel.findOne({
            memberId: input.headId,
            role: 'HEAD'
          });
          
          if (existingHeadAssignment) {
            throw new BadRequestException('Member is already head of another unit');
          }
        }

        // Validate parent unit BEFORE creating the unit
        if (input.parentUnitId) {
          const parentExists = await this.organizationUnitModel.findById(input.parentUnitId);
          if (!parentExists || parentExists.status !== 'ACTIVE') {
            throw new BadRequestException('Parent unit not found or inactive');
          }
        }

        // Validate members BEFORE creating the unit
        if (input.memberIds && input.memberIds.length > 0) {
          // Filter out headId from memberIds to avoid conflicts
          const memberIdsToValidate = input.headId 
            ? input.memberIds.filter(id => id !== input.headId)
            : input.memberIds;
          
          if (memberIdsToValidate.length > 0) {
            const validMembers = await this.validateMembersExist(memberIdsToValidate);
            if (!validMembers) {
              throw new BadRequestException('One or more members not found');
            }
          }
        }

        // NOW create the unit after all validations pass
        const unit = await this.organizationUnitModel.create([{
          ...input,
          // If no headId is provided, start unit in PENDING status; otherwise ACTIVE
          status: input.headId ? 'ACTIVE' : 'PENDING',
          createdBy,
          permissions: input.permissions || {
            canAddMembers: false,
            canRemoveMembers: false,
            canAssignHead: false,
            canManagePermissions: false,
            canViewMembers: true,
            canInviteMembers: false,
            canManageTasks: false,
            canAccessReports: false
          }
        }], { session });

        const refreshedUnit = unit[0];

        // Assign head AFTER unit creation (validation already done)
        if (input.headId) {
          // Inline head assignment logic to work within transaction
          const headRole = {
            memberId: new Types.ObjectId(input.headId),
            unitId: refreshedUnit._id,
            role: 'HEAD',
            assignedBy: createdBy,
            permissions: {
              canViewMembers: true,
              canInviteMembers: true,
              canManageTasks: true,
              canAccessReports: true,
              canEditUnit: true,
              canDeleteUnit: false
            }
          };

          await this.memberUnitRoleModel.create([headRole], { session });

          // Update the unit with headId
          await this.organizationUnitModel.findByIdAndUpdate(
            refreshedUnit._id,
            { 
              headId: input.headId,
              // Promote to ACTIVE if it was created as PENDING
              status: 'ACTIVE',
              updatedBy: createdBy 
            },
            { session }
          );
        }

        if (input.memberIds && input.memberIds.length > 0) {
          // Filter out headId from memberIds to avoid conflicts
          const memberIdsToAdd = input.headId 
            ? input.memberIds.filter(id => id !== input.headId)
            : input.memberIds;
          
          if (memberIdsToAdd.length > 0) {
            // Inline member addition logic to work within transaction
            const memberRoles = memberIdsToAdd.map(memberId => ({
              memberId: new Types.ObjectId(memberId),
              unitId: refreshedUnit._id,
              role: 'MEMBER',
              assignedBy: createdBy,
              permissions: {
                canViewMembers: true,
                canInviteMembers: false,
                canManageTasks: false,
                canAccessReports: false,
                canEditUnit: false,
                canDeleteUnit: false
              }
            }));

            await this.memberUnitRoleModel.insertMany(memberRoles, { session });

            // Update the unit with memberIds
            await this.organizationUnitModel.findByIdAndUpdate(
              refreshedUnit._id,
              { 
                $addToSet: { memberIds: { $each: memberIdsToAdd } },
                updatedBy: createdBy 
              },
              { session }
            );
          }
        }

        await this.emitEvent('unit.created', {
          unitId: refreshedUnit._id.toString(),
          unitName: refreshedUnit.name,
          headId: refreshedUnit.headId,
          createdBy
        });

        return refreshedUnit;
      });
    } finally {
      await session.endSession();
    }
  }

  async updateOrganizationUnit(input: UpdateOrganizationUnitInput, updatedBy: string) {
    const unit = await this.organizationUnitModel.findById(input.unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    // Allow status updates even for archived units, but block other field updates
    if (unit.status === 'ARCHIVED' && !(input.status && input.status !== 'ARCHIVED')) {
      throw new BadRequestException('Cannot update archived unit');
    }

    if (input.name && input.name !== unit.name) {
      const existingUnit = await this.organizationUnitModel.findOne({ 
        name: input.name, 
        status: 'ACTIVE',
        _id: { $ne: input.unitId }
      });
      if (existingUnit) {
        throw new BadRequestException('Unit name already exists');
      }
    }

    if (input.parentUnitId && input.parentUnitId !== unit.parentUnitId?.toString()) {
      if (input.parentUnitId === input.unitId) {
        throw new BadRequestException('Unit cannot be its own parent');
      }
      
      const parentExists = await this.organizationUnitModel.findById(input.parentUnitId);
      if (!parentExists || parentExists.status !== 'ACTIVE') {
        throw new BadRequestException('Parent unit not found or inactive');
      }
    }

    if (input.status && input.status !== unit.status) {
      if (input.status === 'ARCHIVED') {
        // Check if unit has active sub-units before archiving
        const hasSubUnits = await this.organizationUnitModel.countDocuments({ 
          parentUnitId: input.unitId, 
          status: 'ACTIVE' 
        });
        if (hasSubUnits > 0) {
          throw new BadRequestException('Cannot archive unit with active sub-units');
        }
      }
    }

    const updateData: any = { updatedBy };
    
    // Only allow non-status updates if unit is not archived or if we're reactivating it
    const isReactivating = unit.status === 'ARCHIVED' && input.status === 'ACTIVE';
    
    if (input.name && (unit.status !== 'ARCHIVED' || isReactivating)) updateData.name = input.name;
    if (input.description !== undefined && (unit.status !== 'ARCHIVED' || isReactivating)) updateData.description = input.description;
    if (input.parentUnitId !== undefined && (unit.status !== 'ARCHIVED' || isReactivating)) updateData.parentUnitId = input.parentUnitId;
    if (input.permissions && (unit.status !== 'ARCHIVED' || isReactivating)) updateData.permissions = { ...unit.permissions, ...input.permissions };
    if (input.status !== undefined) updateData.status = input.status;
    if (input.workspaceId !== undefined && (unit.status !== 'ARCHIVED' || isReactivating)) updateData.workspaceId = new Types.ObjectId(input.workspaceId);

    const updatedUnit = await this.organizationUnitModel.findByIdAndUpdate(
      input.unitId,
      updateData,
      { new: true }
    );

    // If status is being changed to ARCHIVED, also archive member roles
    if (input.status === 'ARCHIVED' && unit.status !== 'ARCHIVED') {
      await this.memberUnitRoleModel.updateMany(
        { unitId: input.unitId },
        { $set: { status: 'ARCHIVED' } }
      );
    }

    await this.emitEvent('unit.updated', {
      unitId: updatedUnit._id.toString(),
      unitName: updatedUnit.name,
      updatedBy,
      statusChanged: input.status !== undefined && input.status !== unit.status,
      newStatus: input.status
    });

    return updatedUnit;
  }

  async deleteOrganizationUnit(unitId: string, deletedBy: string) {
    const unit = await this.organizationUnitModel.findById(unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    const hasSubUnits = await this.organizationUnitModel.countDocuments({ 
      parentUnitId: unitId, 
      status: 'ACTIVE' 
    });

    if (hasSubUnits > 0) {
      throw new BadRequestException('Cannot delete unit with active sub-units');
    }

    const updatedUnit = await this.organizationUnitModel.findByIdAndUpdate(
      unitId,
      { 
        status: 'ARCHIVED', 
        updatedBy: deletedBy 
      },
      { new: true }
    );

    await this.memberUnitRoleModel.updateMany(
      { unitId },
      { $set: { status: 'ARCHIVED' } }
    );

    await this.emitEvent('unit.archived', {
      unitId: updatedUnit._id.toString(),
      unitName: updatedUnit.name,
      deletedBy
    });

    return updatedUnit;
  }

  async getOrganizationUnits(input: ListOrganizationUnitsInput) {
    const filter: any = {};
    
    if (input.status) {
      filter.status = input.status;
    } else {
      // By default, return all non-archived units (ACTIVE and PENDING)
      filter.status = { $ne: 'ARCHIVED' };
    }

    if (input.headId) {
      filter.headId = input.headId;
    }

    if (input.parentUnitId) {
      filter.parentUnitId = input.parentUnitId;
    }

    if (input.search) {
      filter.$or = [
        { name: { $regex: input.search, $options: 'i' } },
        { description: { $regex: input.search, $options: 'i' } }
      ];
    }

    const sortField = input.sortBy || 'createdAt';
    const sortDirection = input.sortDirection === 'asc' ? 1 : -1;
    const pageSize = Math.min(Math.max((input.pageSize ?? input.first ?? 20), 1), 100);

    // Prioritize explicit page/pageSize; otherwise derive skip from cursor
    let skip = 0;
    const page = Number((input as any).page);
    if (page && page > 0) {
      skip = (page - 1) * pageSize;
    } else if (input.after && Types.ObjectId.isValid(String(input.after))) {
      skip = await this.organizationUnitModel.countDocuments({ ...filter, _id: { $gt: new Types.ObjectId(String(input.after)) } });
    }

    const totalCount = await this.organizationUnitModel.countDocuments(filter);
    const currentPage = Math.floor(skip / pageSize) + 1;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const hasNextPage = currentPage < totalPages;
    const hasPrevPage = currentPage > 1;

    const items = await this.organizationUnitModel
      .find(filter)
      .sort({ [sortField]: sortDirection, _id: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean();

    const endCursor = items.length ? items[items.length - 1]._id.toString() : null;

    const edges = await Promise.all(items.map(async (unit) => {
      const populatedUnit = await this.populateUnitData(unit);
      return {
        node: populatedUnit,
        cursor: unit._id.toString()
      };
    }));

    return {
      edges,
      pageInfo: { hasNextPage, endCursor },
      totalCount,
      meta: {
        currentPage,
        pageSize,
        totalItems: totalCount,
        totalPages,
        hasNextPage,
        hasPrevPage,
      }
    };
  }

  async getOrganizationUnit(unitId: string) {
    const unit = await this.organizationUnitModel.findById(unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    return this.populateUnitData(unit);
  }

  async assignUnitHead(unitId: string, headId: string, assignedBy: string) {
    const unit = await this.organizationUnitModel.findById(unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    if (unit.status === 'ARCHIVED') {
      throw new BadRequestException('Cannot assign head to archived unit');
    }

    const headExists = await this.validateMemberExists(headId);
    if (!headExists) {
      throw new BadRequestException('Head member not found');
    }

    // Check if the new head is already assigned as head of this unit
    const existingHeadRole = await this.memberUnitRoleModel.findOne({
      memberId: new Types.ObjectId(headId),
      unitId: new Types.ObjectId(unitId),
      role: 'HEAD'
    });

    if (existingHeadRole) {
      throw new BadRequestException('Member is already head of this unit');
    }

    // Check if the person already has any role in this unit (for logging/notification purposes)
    const existingRoleInUnit = await this.memberUnitRoleModel.findOne({
      memberId: new Types.ObjectId(headId),
      unitId: new Types.ObjectId(unitId)
    });

    // Allow role upgrades: MEMBER/LEAD can be promoted to HEAD
    // The existing role will be updated to HEAD below

    // Find and remove the current head's role from this unit
    const currentHeadRole = await this.memberUnitRoleModel.findOne({
      unitId: new Types.ObjectId(unitId),
      role: 'HEAD'
    });

    if (currentHeadRole) {
      // Update the current head's role to MEMBER
      await this.memberUnitRoleModel.findByIdAndUpdate(currentHeadRole._id, {
        role: 'MEMBER',
        assignedBy,
        permissions: {
          canViewMembers: true,
          canInviteMembers: false,
          canManageTasks: false,
          canAccessReports: false,
          canEditUnit: false,
          canDeleteUnit: false
        }
      });
    }

    // Update the unit's headId and promote status to ACTIVE
    await this.organizationUnitModel.findByIdAndUpdate(unitId, {
      headId,
      status: 'ACTIVE',
      updatedBy: assignedBy
    });

    // Assign the new head role
    await this.memberUnitRoleModel.findOneAndUpdate(
      { memberId: new Types.ObjectId(headId), unitId: new Types.ObjectId(unitId) },
      {
        role: 'HEAD',
        assignedBy,
        permissions: {
          canViewMembers: true,
          canInviteMembers: true,
          canManageTasks: true,
          canAccessReports: true,
          canEditUnit: true,
          canDeleteUnit: false
        }
      },
      { upsert: true, new: true }
    );

    await this.emitEvent('unit.headAssigned', {
      unitId,
      headId,
      assignedBy
    });

    // Trigger immediate workspace sync in admin-team-service (best-effort)
    try {
      const workspaceMongoId = unit.workspaceId?.toString?.();
      await firstValueFrom(
        this.eventsClient
          .send('workspace.syncHeadForOrgUnit', { unitId, headId, assignedBy, workspaceMongoId })
          .pipe(timeout(3000))
      );
    } catch {}

    return true;
  }

  

  async getUnitMembers(unitId: string, first: number = 10, after?: string) {
    const unit = await this.organizationUnitModel.findById(unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    // Build query with pagination
    const query: any = { unitId: new Types.ObjectId(unitId) };
    
    if (after) {
      // For cursor-based pagination, we'll use the createdAt timestamp
      // This is a simplified approach - in production you might want to use a proper cursor
      query.createdAt = { $lt: new Date(after) };
    }

    const memberRoles = await this.memberUnitRoleModel
      .find(query)
      .sort({ createdAt: -1 })
      .limit(first + 1) // Get one extra to check if there's a next page
      .lean();

    const hasNextPage = memberRoles.length > first;
    const rolesToReturn = hasNextPage ? memberRoles.slice(0, first) : memberRoles;

    const memberIds = rolesToReturn.map(mr => mr.memberId.toString());
    const members = await this.getMembersByIds(memberIds);

    // Fetch assignedBy user details for enrichment
    const assignedByIds = Array.from(new Set(rolesToReturn.map(mr => mr.assignedBy).filter(Boolean)));
    const assignedByUsers = await this.getMembersByIds(assignedByIds);

    const memberData = rolesToReturn.map(memberRole => {
      const member = members.find(m => m.id === memberRole.memberId.toString());
      const assignedByUser = assignedByUsers.find(u => u.id === memberRole.assignedBy);
      return {
        id: memberRole.memberId.toString(),
        firstName: member?.firstName || '',
        lastName: member?.lastName || '',
        email: member?.email || '',
        role: memberRole.role,
        image: member?.image,
        assignedAt: memberRole.createdAt,
        assignedBy: memberRole.assignedBy,
        assignedByUser: assignedByUser
      };
    });

    return {
      members: memberData,
      hasNextPage,
      hasPreviousPage: !!after,
      startCursor: memberData.length > 0 ? memberData[0].assignedAt.toISOString() : null,
      endCursor: memberData.length > 0 ? memberData[memberData.length - 1].assignedAt.toISOString() : null,
      totalCount: await this.memberUnitRoleModel.countDocuments({ unitId: new Types.ObjectId(unitId) })
    };
  }

  // Keep the old method for backward compatibility
  async getUnitMembersList(unitId: string) {
    const result = await this.getUnitMembers(unitId, 1000); // Get all members
    return result.members;
  }

  async addMembersToUnit(input: AddMembersToUnitInput & { jobTitle?: string; jobRole?: string }, addedBy: string) {
    const unit = await this.organizationUnitModel.findById(input.unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    if (unit.status === 'ARCHIVED') {
      throw new BadRequestException('Cannot add members to archived unit');
    }

    const existingMembers = await this.memberUnitRoleModel.find({
      unitId: new Types.ObjectId(input.unitId),
      memberId: { $in: input.memberIds.map(id => new Types.ObjectId(id)) }
    });

    const existingMemberIds = existingMembers.map(em => em.memberId.toString());
    const newMemberIds = input.memberIds.filter(id => !existingMemberIds.includes(id));

    if (newMemberIds.length === 0) {
      throw new BadRequestException('All members are already in this unit');
    }

    const validMembers = await this.validateMembersExist(newMemberIds);
    if (!validMembers) {
      throw new BadRequestException('One or more members not found');
    }

    const memberRoles = newMemberIds.map(memberId => ({
      memberId: new Types.ObjectId(memberId),
      unitId: new Types.ObjectId(input.unitId),
      role: input.role,
      jobTitle: input.jobTitle,
      jobRole: input.jobRole,
      assignedBy: addedBy,
      permissions: input.permissions || {
        canViewMembers: true,
        canInviteMembers: false,
        canManageTasks: false,
        canAccessReports: false,
        canEditUnit: false,
        canDeleteUnit: false
      },
      notes: input.notes
    }));

    await this.memberUnitRoleModel.insertMany(memberRoles);

    await this.organizationUnitModel.findByIdAndUpdate(input.unitId, {
      $addToSet: { memberIds: { $each: newMemberIds } },
      updatedBy: addedBy
    });

    await this.emitEvent('unit.membersAdded', {
      unitId: input.unitId,
      memberIds: newMemberIds,
      role: input.role,
      addedBy
    });

    return true;
  }

  async removeMembersFromUnit(input: RemoveMembersFromUnitInput, removedBy: string) {
    const unit = await this.organizationUnitModel.findById(input.unitId);
    if (!unit) {
      throw new NotFoundException('Organization unit not found');
    }

    const headMembers = await this.memberUnitRoleModel.find({
      unitId: new Types.ObjectId(input.unitId),
      memberId: { $in: input.memberIds.map(id => new Types.ObjectId(id)) },
      role: 'HEAD'
    });

    if (headMembers.length > 0) {
      throw new BadRequestException('Cannot remove head members. Assign new head first.');
    }

    await this.memberUnitRoleModel.deleteMany({
      unitId: new Types.ObjectId(input.unitId),
      memberId: { $in: input.memberIds.map(id => new Types.ObjectId(id)) }
    });

    // Only unset headId if the removed members include the current head
    await this.organizationUnitModel.findByIdAndUpdate(
      input.unitId,
      {
        $pull: { memberIds: { $in: input.memberIds } },
        ...(unit.headId && input.memberIds.includes(unit.headId.toString())
          ? { $unset: { headId: "" } }
          : {}),
        updatedBy: removedBy,
      }
    );

    await this.emitEvent('unit.membersRemoved', {
      unitId: input.unitId,
      memberIds: input.memberIds,
      removedBy
    });

    return true;
  }

  async updateMemberUnitRole(input: UpdateMemberUnitRoleInput, updatedBy: string) {
    const memberRole = await this.memberUnitRoleModel.findOne({
      memberId: new Types.ObjectId(input.memberId),
      unitId: new Types.ObjectId(input.unitId)
    });

    if (!memberRole) {
      throw new NotFoundException('Member not found in this unit');
    }

    const updateData: any = { assignedBy: updatedBy };
    if (input.role) updateData.role = input.role;
    if (input.permissions) updateData.permissions = { ...memberRole.permissions, ...input.permissions };
    if (input.notes !== undefined) updateData.notes = input.notes;

    await this.memberUnitRoleModel.findOneAndUpdate(
      { memberId: new Types.ObjectId(input.memberId), unitId: new Types.ObjectId(input.unitId) },
      updateData,
      { new: true }
    );

    if (input.role === 'HEAD') {
      await this.organizationUnitModel.findByIdAndUpdate(input.unitId, {
        headId: input.memberId,
        status: 'ACTIVE',
        updatedBy
      });
    } else if (memberRole.role === 'HEAD' && input.role !== 'HEAD') {
      await this.organizationUnitModel.findByIdAndUpdate(input.unitId, {
        $unset: { headId: 1 },
        updatedBy
      });
    }

    await this.emitEvent('unit.memberRoleUpdated', {
      unitId: input.unitId,
      memberId: input.memberId,
      newRole: input.role,
      updatedBy
    });

    return true;
  }

  private async populateUnitData(unit: any) {
    let head = null;
    if (unit.headId) {
      const headData = await this.getMemberById(unit.headId);
      if (headData) {
        head = {
          id: headData.id,
          firstName: headData.firstName,
          lastName: headData.lastName,
          email: headData.email,
          image: headData.image
        };
      }
    }

    // Only return memberCount, not full members list
    const memberCount = await this.memberUnitRoleModel.countDocuments({
      unitId: new Types.ObjectId(unit._id)
    });

    return {
      id: unit._id.toString(),
      name: unit.name,
      description: unit.description,
      head,
      parentUnitId: unit.parentUnitId?.toString(),
      members: [],
      permissions: unit.permissions,
      status: unit.status,
      workspaceId: unit.workspaceId?.toString?.(),
      memberCount,
      createdAt: unit.createdAt,
      updatedAt: unit.updatedAt,
      createdBy: unit.createdBy,
      updatedBy: unit.updatedBy
    };
  }

  private async validateMemberExists(memberId: string): Promise<boolean> {
    try {
      const response: any = await this.authRpc.send('auth.getUserById', { userId: memberId });
      return response?.success === true;
    } catch {
      return false;
    }
  }

  private async validateMembersExist(memberIds: string[]): Promise<boolean> {
    try {
      const promises = memberIds.map(id => this.validateMemberExists(id));
      const results = await Promise.all(promises);
      return results.every(result => result === true);
    } catch {
      return false;
    }
  }

  private async getMemberById(memberId: string) {
    try {
      const response: any = await this.authRpc.send('auth.getUserById', { userId: memberId });
      return response?.success ? response.user : null;
    } catch {
      return null;
    }
  }

  private async getMembersByIds(memberIds: string[]) {
    try {
      const uniqueIds = [...new Set(memberIds)].filter(Boolean);
      if (uniqueIds.length === 0) return [];

      try {
        const res: any = await this.authRpc.send('auth.getUsersByIds', { userIds: uniqueIds });
        if (res?.success && Array.isArray(res.users)) {
          return res.users;
        }
      } catch {}

      const batchSize = 15;
      const users: any[] = [];
      for (let i = 0; i < uniqueIds.length; i += batchSize) {
        const batch = uniqueIds.slice(i, i + batchSize);
        const batchPromises = batch.map((id) => this.authRpc.send('auth.getUserById', { userId: id }).catch(() => null));
        const batchResults = await Promise.all(batchPromises);
        for (const r of batchResults) {
          if (r?.success && r?.user) users.push(r.user);
        }
      }
      return users;
    } catch {
      return [];
    }
  }

  private async emitEvent(eventType: string, data: any) {
    try {
      await firstValueFrom(
        this.eventsClient.emit('unit.events', {
          type: eventType,
          data,
          timestamp: new Date().toISOString()
        }).pipe(timeout(2000))
      );
    } catch (error) {
      console.error('Failed to emit event:', error);
    }
  }
}
