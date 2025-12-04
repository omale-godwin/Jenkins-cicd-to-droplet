import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Workspace, WorkspaceDocument, WorkspaceMember, WorkspaceHeadHistory } from '../db/schemas/workspace.schema';
import { OrganizationUnit, OrganizationUnitDocument } from '../db/schemas/organization-unit.schema';

export interface CreateAssignedWorkspaceInput {
  name: string;
  description?: string;
  organizationUnitId: string;
  headId: string;
  members?: Array<{
    userId: string;
    role: 'ADMIN' | 'MEMBER' | 'VIEWER';
    permissions?: {
      canManageMembers: boolean;
      canManageSettings: boolean;
      canAccessReports: boolean;
      canManageTasks: boolean;
    };
  }>;
  restrictions?: {
    allowExternalAccess: boolean;
    requireApprovalForNewMembers: boolean;
    maxMembers: number;
    allowedDomains: string[];
  };
}

export interface CreateUnassignedWorkspaceInput {
  name: string;
  description?: string;
  organizationUnitId: string;
  restrictions?: {
    allowExternalAccess: boolean;
    requireApprovalForNewMembers: boolean;
    maxMembers: number;
    allowedDomains: string[];
  };
}

export interface WorkspaceListInput {
  organizationUnitId?: string;
  status?: string;
  headId?: string;
  limit?: number;
  offset?: number;
  search?: string;
}

export interface AddMembersInput {
  workspaceId: string;
  members: Array<{
    userId: string;
    role: 'ADMIN' | 'MEMBER' | 'VIEWER';
    permissions?: {
      canManageMembers: boolean;
      canManageSettings: boolean;
      canAccessReports: boolean;
      canManageTasks: boolean;
    };
  }>;
}

export interface UpdateMemberRoleInput {
  workspaceId: string;
  userId: string;
  role: 'HEAD' | 'ADMIN' | 'MEMBER' | 'VIEWER';
  permissions?: {
    canManageMembers: boolean;
    canManageSettings: boolean;
    canAccessReports: boolean;
    canManageTasks: boolean;
  };
}

export interface CascadeWorkspaceHeadUpdateInput {
  oldHeadId: string;
  newHeadId: string;
  organizationUnitId: string;
  reason?: string;
}

@Injectable()
export class WorkspaceService {
  constructor(
    @InjectModel(Workspace.name) private workspaceModel: Model<WorkspaceDocument>,
    @InjectModel(OrganizationUnit.name) private organizationUnitModel: Model<OrganizationUnitDocument>,
  ) {}

  async createAssignedWorkspaceWithHead(input: CreateAssignedWorkspaceInput, createdBy: string): Promise<WorkspaceDocument> {
    // Verify organization unit exists
    const organizationUnit = await this.organizationUnitModel.findById(input.organizationUnitId);
    if (!organizationUnit) {
      throw new NotFoundException('Organization unit not found');
    }

    // Create workspace members array starting with head
    const members: WorkspaceMember[] = [
      {
        userId: input.headId,
        role: 'HEAD',
        permissions: {
          canManageMembers: true,
          canManageSettings: true,
          canAccessReports: true,
          canManageTasks: true
        },
        joinedAt: new Date(),
        addedBy: createdBy
      }
    ];

    // Add other members if provided
    if (input.members) {
      for (const member of input.members) {
        if (member.userId !== input.headId) { // Don't add head twice
          members.push({
            userId: member.userId,
            role: member.role,
            permissions: member.permissions || {
              canManageMembers: false,
              canManageSettings: false,
              canAccessReports: false,
              canManageTasks: false
            },
            joinedAt: new Date(),
            addedBy: createdBy
          });
        }
      }
    }

    // Add head to history
    const headHistory: WorkspaceHeadHistory[] = [{
      userId: input.headId,
      assignedAt: new Date(),
      assignedBy: createdBy,
      reason: 'Initial assignment'
    }];

    const workspace = new this.workspaceModel({
      name: input.name,
      description: input.description,
      organizationUnitId: input.organizationUnitId,
      headId: input.headId,
      status: 'PROVISIONING',
      members,
      headHistory,
      restrictions: input.restrictions || {
        allowExternalAccess: false,
        requireApprovalForNewMembers: true,
        maxMembers: 50,
        allowedDomains: []
      },
      defaultAccessEnabled: true,
      createdBy,
      updatedBy: createdBy
    });

    const saved = await workspace.save();
    await this.organizationUnitModel.findByIdAndUpdate(
      input.organizationUnitId,
      { workspaceId: saved._id, updatedBy: createdBy }
    );
    return saved;
  }

  async createUnassignedWorkspace(input: CreateUnassignedWorkspaceInput, createdBy: string): Promise<WorkspaceDocument> {
    // Verify organization unit exists
    const organizationUnit = await this.organizationUnitModel.findById(input.organizationUnitId);
    if (!organizationUnit) {
      throw new NotFoundException('Organization unit not found');
    }

    const workspace = new this.workspaceModel({
      name: input.name,
      description: input.description,
      organizationUnitId: input.organizationUnitId,
      headId: '', // Will be assigned later
      status: 'PROVISIONING',
      members: [],
      headHistory: [],
      restrictions: input.restrictions || {
        allowExternalAccess: false,
        requireApprovalForNewMembers: true,
        maxMembers: 50,
        allowedDomains: []
      },
      defaultAccessEnabled: true,
      createdBy,
      updatedBy: createdBy
    });

    const saved = await workspace.save();
    await this.organizationUnitModel.findByIdAndUpdate(
      input.organizationUnitId,
      { workspaceId: saved._id, updatedBy: createdBy }
    );
    return saved;
  }

  async getWorkspaceProvisioningStatus(workspaceId: string): Promise<{ status: string; error?: string; provisionedAt?: Date }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return {
      status: workspace.status,
      error: workspace.provisioningError,
      provisionedAt: workspace.provisionedAt
    };
  }

  async completeWorkspaceProvisioning(workspaceId: string, dashboardUrl: string, updatedBy: string): Promise<WorkspaceDocument> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    workspace.status = 'ACTIVE';
    workspace.dashboardUrl = dashboardUrl;
    workspace.provisionedAt = new Date();
    workspace.provisioningError = undefined;
    workspace.updatedBy = updatedBy;

    return await workspace.save();
  }

  async workspaces(input: WorkspaceListInput): Promise<{ workspaces: WorkspaceDocument[]; total: number }> {
    const filter: any = {};

    if (input.organizationUnitId) {
      filter.organizationUnitId = input.organizationUnitId;
    }

    if (input.status) {
      filter.status = input.status;
    }

    if (input.headId) {
      filter.headId = input.headId;
    }

    if (input.search) {
      filter.$or = [
        { name: { $regex: input.search, $options: 'i' } },
        { description: { $regex: input.search, $options: 'i' } }
      ];
    }

    const limit = input.limit || 20;
    const offset = input.offset || 0;

    const [workspaces, total] = await Promise.all([
      this.workspaceModel
        .find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .skip(offset)
        .exec(),
      this.workspaceModel.countDocuments(filter)
    ]);

    return { workspaces, total };
  }

  async workspace(workspaceId: string): Promise<WorkspaceDocument> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return workspace;
  }

  async workspaceDashboardUrl(workspaceId: string): Promise<{ dashboardUrl: string }> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    if (!workspace.dashboardUrl) {
      throw new BadRequestException('Dashboard URL not available');
    }

    return { dashboardUrl: workspace.dashboardUrl };
  }

  async addMembersToWorkspace(input: AddMembersInput, updatedBy: string): Promise<void> {
    const workspace = await this.workspaceModel.findById(input.workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    // Check if adding members would exceed restrictions
    const currentMemberCount = workspace.members.length;
    const newMemberCount = currentMemberCount + input.members.length;
    
    if (newMemberCount > workspace.restrictions.maxMembers) {
      throw new BadRequestException(`Adding these members would exceed the maximum member limit of ${workspace.restrictions.maxMembers}`);
    }

    for (const member of input.members) {
      // Check if user is already a member
      const existingMember = workspace.members.find(m => m.userId === member.userId);
      if (existingMember) {
        continue; // Skip if already a member
      }

      workspace.members.push({
        userId: member.userId,
        role: member.role,
        permissions: member.permissions || {
          canManageMembers: false,
          canManageSettings: false,
          canAccessReports: false,
          canManageTasks: false
        },
        joinedAt: new Date(),
        addedBy: updatedBy
      });
    }

    workspace.updatedBy = updatedBy;
    await workspace.save();
  }

  async removeMemberFromWorkspace(workspaceId: string, userId: string, updatedBy: string): Promise<void> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    // Check if trying to remove the head
    if (workspace.headId === userId) {
      throw new ForbiddenException('Cannot remove workspace head. Assign a new head first.');
    }

    const memberIndex = workspace.members.findIndex(m => m.userId === userId);
    if (memberIndex === -1) {
      throw new NotFoundException('Member not found in workspace');
    }

    workspace.members.splice(memberIndex, 1);
    workspace.updatedBy = updatedBy;
    await workspace.save();
  }

  async updateMemberRole(input: UpdateMemberRoleInput, updatedBy: string): Promise<void> {
    const workspace = await this.workspaceModel.findById(input.workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    const member = workspace.members.find(m => m.userId === input.userId);
    if (!member) {
      throw new NotFoundException('Member not found in workspace');
    }

    // Check if trying to update head role
    if (workspace.headId === input.userId && input.role !== 'HEAD') {
      throw new ForbiddenException('Cannot change workspace head role. Assign a new head first.');
    }

    member.role = input.role;
    if (input.permissions) {
      member.permissions = input.permissions;
    }

    workspace.updatedBy = updatedBy;
    await workspace.save();
  }

  async revokeMemberAccess(workspaceId: string, userId: string, updatedBy: string): Promise<void> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    // Check if trying to revoke head access
    if (workspace.headId === userId) {
      throw new ForbiddenException('Cannot revoke workspace head access. Assign a new head first.');
    }

    const memberIndex = workspace.members.findIndex(m => m.userId === userId);
    if (memberIndex === -1) {
      throw new NotFoundException('Member not found in workspace');
    }

    workspace.members.splice(memberIndex, 1);
    workspace.updatedBy = updatedBy;
    await workspace.save();
  }

  async cascadeWorkspaceHeadUpdate(input: CascadeWorkspaceHeadUpdateInput, updatedBy: string): Promise<void> {
    // Find all workspaces in the organization unit that have the old head
    const workspaces = await this.workspaceModel.find({
      organizationUnitId: input.organizationUnitId,
      headId: input.oldHeadId
    });

    for (const workspace of workspaces) {
      // Update head ID
      workspace.headId = input.newHeadId;
      
      // Update head in members array
      const headMember = workspace.members.find(m => m.userId === input.oldHeadId);
      if (headMember) {
        headMember.userId = input.newHeadId;
        headMember.role = 'HEAD';
        headMember.permissions = {
          canManageMembers: true,
          canManageSettings: true,
          canAccessReports: true,
          canManageTasks: true
        };
      } else {
        // Add new head as member if not already present
        workspace.members.push({
          userId: input.newHeadId,
          role: 'HEAD',
          permissions: {
            canManageMembers: true,
            canManageSettings: true,
            canAccessReports: true,
            canManageTasks: true
          },
          joinedAt: new Date(),
          addedBy: updatedBy
        });
      }

      // Add to head history
      workspace.headHistory.push({
        userId: input.newHeadId,
        assignedAt: new Date(),
        assignedBy: updatedBy,
        reason: input.reason || 'Organization head replacement'
      });

      workspace.updatedBy = updatedBy;
      await workspace.save();
    }
  }

  // Optional operations (for later implementation)
  async checkOrganizationWorkspaceLink(organizationUnitId: string): Promise<{ hasWorkspaces: boolean; workspaceCount: number }> {
    const workspaceCount = await this.workspaceModel.countDocuments({ organizationUnitId });
    return {
      hasWorkspaces: workspaceCount > 0,
      workspaceCount
    };
  }

  async workspaceHeadHistory(workspaceId: string): Promise<WorkspaceHeadHistory[]> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    return workspace.headHistory;
  }

  async updateWorkspaceRestrictions(workspaceId: string, restrictions: any, updatedBy: string): Promise<WorkspaceDocument> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    workspace.restrictions = { ...workspace.restrictions, ...restrictions };
    workspace.updatedBy = updatedBy;
    return await workspace.save();
  }

  async updateWorkspaceDescription(workspaceId: string, description: string, updatedBy: string): Promise<WorkspaceDocument> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    workspace.description = description;
    workspace.updatedBy = updatedBy;
    return await workspace.save();
  }

  async toggleDefaultAccessWorkspace(workspaceId: string, enabled: boolean, updatedBy: string): Promise<WorkspaceDocument> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    workspace.defaultAccessEnabled = enabled;
    workspace.updatedBy = updatedBy;
    return await workspace.save();
  }

  async deleteWorkspace(workspaceId: string, deletedBy: string): Promise<void> {
    const workspace = await this.workspaceModel.findById(workspaceId);
    if (!workspace) {
      throw new NotFoundException('Workspace not found');
    }

    await this.workspaceModel.findByIdAndDelete(workspaceId);
  }

  async getWorkspacesByStatus(status: string): Promise<WorkspaceDocument[]> {
    return await this.workspaceModel.find({ status }).sort({ createdAt: -1 });
  }
}
