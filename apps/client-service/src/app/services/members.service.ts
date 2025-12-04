import { Injectable, BadRequestException } from '@nestjs/common';
import { CreateMemberInput } from '../graphql/inputs/create-member.input';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { OrganizationUnit, OrganizationUnitDocument } from '../db/schemas/organization-unit.schema';
import { MemberUnitRole, MemberUnitRoleDocument } from '../db/schemas/member-unit-role.schema';
import { OrganizationUnitService } from './organization-unit.service';
import { AuthRpcService } from './auth-rpc.service';

@Injectable()
export class MembersService {
  constructor(
    @InjectModel(OrganizationUnit.name) private readonly organizationUnitModel: Model<OrganizationUnitDocument>,
    @InjectModel(MemberUnitRole.name) private readonly memberUnitRoleModel: Model<MemberUnitRoleDocument>,
    private readonly organizationUnitService: OrganizationUnitService,
    private readonly authRpc: AuthRpcService,
  ) {}

  private readonly authRpcTimeoutMs = Number(process.env.AUTH_RPC_TIMEOUT_MS ?? 20000);
  private readonly authRpcRetryAttempts = Number(process.env.AUTH_RPC_RETRY_ATTEMPTS ?? 2);
  private readonly authRpcRetryDelayMs = Number(process.env.AUTH_RPC_RETRY_DELAY_MS ?? 300);

  async createMember(input: CreateMemberInput, adminUserId: string) {
    const email = input.email.toLowerCase().trim();
    if (input.secondaryEmail && input.secondaryEmail.toLowerCase().trim() === email) {
      throw new BadRequestException('secondaryEmail cannot equal email');
    }

    // Validate organizationId/teamId are valid Mongo ObjectIds and refer to active units
    if (input.organizationId) {
      if (!Types.ObjectId.isValid(input.organizationId)) {
        throw new BadRequestException('Invalid organizationId');
      }
      const orgUnit = await this.organizationUnitModel.findById(input.organizationId).lean();
      if (!orgUnit || orgUnit.status !== 'ACTIVE') {
        throw new BadRequestException('Organization unit not found or inactive');
      }
    }

    if (input.teamId) {
      if (!Types.ObjectId.isValid(input.teamId)) {
        throw new BadRequestException('Invalid teamId');
      }
      const teamUnit = await this.organizationUnitModel.findById(input.teamId).lean();
      if (!teamUnit || teamUnit.status !== 'ACTIVE') {
        throw new BadRequestException('Team unit not found or inactive');
      }
    }
    // Idempotency pre-check: if a user with this email already exists, return it
    try {
      const preCheck: any = await this.authRpc.send('auth.listUsers', { q: email, role: 'TERRA_MEMBER', first: 1 });
      if (preCheck?.success && Array.isArray(preCheck?.edges) && preCheck.edges.length > 0) {
        const found = preCheck.edges[0]?.node;
        if (found?.email?.toLowerCase?.() === email) {
          throw new BadRequestException('User already exists');
        }
      }
    } catch {}

    // Create in auth-service
    let authCreateRes: any;
    try {
      authCreateRes = await this.authRpc.send('auth.createUser', {
        email,
        firstName: input.firstName,
        lastName: input.lastName,
        role: 'TERRA_MEMBER',
        secondaryEmail: input.secondaryEmail?.toLowerCase().trim(),
        phone: input.phone,
        tags: input.tags || [],
        notes: input.notes,
        createdBy: adminUserId,
      }, { timeoutMs: 30000, retryCount: 0 });
    } catch (err) {
      // On timeout or transient error, perform a post-check by email and respond with exists error if found
      try {
        const postCheck: any = await this.authRpc.send('auth.listUsers', { q: email, role: 'TERRA_MEMBER', first: 1 });
        if (postCheck?.success && Array.isArray(postCheck?.edges) && postCheck.edges.length > 0) {
          const found = postCheck.edges[0]?.node;
          if (found?.email?.toLowerCase?.() === email) {
            throw new BadRequestException('User already exists');
          }
        }
      } catch {}
      throw new BadRequestException('Failed to create auth user');
    }

    if (!authCreateRes?.success || !authCreateRes?.userId) {
      console.log('ERROR: Auth user creation failed with response:', JSON.stringify(authCreateRes, null, 2));
      console.error('Auth user creation failed:', authCreateRes);
      if (authCreateRes?.code === 'USER_EXISTS') {
        throw new BadRequestException('User already exists');
      }
      throw new BadRequestException(authCreateRes?.error || 'Failed to create auth user');
    }

    const newUserId = authCreateRes.userId as string;

    // If organizationId or teamId were provided, add the member to those units as MEMBER
    const unitIdsToAdd: string[] = [];
    if (input.organizationId) unitIdsToAdd.push(input.organizationId);
    if (input.teamId && !unitIdsToAdd.includes(input.teamId)) unitIdsToAdd.push(input.teamId);

    if (unitIdsToAdd.length > 0) {
      for (const unitId of unitIdsToAdd) {
        try {
          // Avoid duplicate assignment; add as MEMBER with role metadata
          await this.organizationUnitService.addMembersToUnit({
            unitId,
            memberIds: [newUserId],
            role: 'MEMBER',
            // Save role metadata into member unit role
            notes: undefined,
            jobTitle: (input as any).jobLabel,
            jobRole: (input as any).roleLabel
          } as any, adminUserId);
        } catch (e) {
          // Swallow duplicate or archived errors to not block member creation
        }
      }
    }

    return { id: newUserId };
  }

  async sendMemberCredentials(memberId: string) {
    const res: any = await this.authRpc.send('auth.sendCredentials', { userId: memberId });
    if (!res?.success) {
      throw new BadRequestException(res?.error || 'Failed to send credentials');
    }
    return true;
  }

  async listMembers(args: any) {
    const enforcedArgs = { ...(args || {}), role: 'TERRA_MEMBER' };
    const res: any = await this.authRpc.send('auth.listUsers', enforcedArgs);
    if (!res?.success) {
      throw new BadRequestException(res?.error || 'Failed to list members');
    }
    return res;
  }

  async getMemberProfile(userId: string) {
    const res: any = await this.authRpc.send('auth.getUserById', { userId });
    if (!res?.success) {
      throw new BadRequestException(res?.error || 'Failed to get member');
    }

    const user = res.user;

    // Populate organization role summary (name, role, jobTitle, permissions)
    let organizationName: string | undefined;
    let organizationRole: string | undefined;
    let organizationJobTitle: string | undefined;
    let organizationJobRole: string | undefined;
    let organizationPermissions: any | undefined;

    // Try from user.organizationId first, if available
    let orgUnitId: string | undefined = (user as any).organizationId;
    if (orgUnitId && !Types.ObjectId.isValid(orgUnitId)) orgUnitId = undefined;

    // If not available on user, derive from latest MemberUnitRole
    if (!orgUnitId) {
      const latestRole = await this.memberUnitRoleModel
        .findOne({ memberId: new Types.ObjectId(user.id) })
        .sort({ createdAt: -1 })
        .lean();
      if (latestRole) {
        orgUnitId = latestRole.unitId?.toString?.();
        organizationRole = latestRole.role;
        organizationJobTitle = latestRole.jobTitle;
        organizationJobRole = latestRole.jobRole;
        organizationPermissions = latestRole.permissions;
      }
    }

    if (orgUnitId) {
      const orgUnit = await this.organizationUnitModel.findById(orgUnitId).lean();
      if (orgUnit) {
        organizationName = orgUnit.name;
        if (!organizationRole || !organizationPermissions) {
          const roleDoc = await this.memberUnitRoleModel.findOne({
            memberId: new Types.ObjectId(user.id),
            unitId: new Types.ObjectId(orgUnitId)
          }).lean();
          if (roleDoc) {
            organizationRole = roleDoc.role;
            organizationJobTitle = roleDoc.jobTitle;
            organizationJobRole = roleDoc.jobRole;
            organizationPermissions = roleDoc.permissions;
          }
        }
      }
    }

    return { 
      ...user, 
      organizationName, 
      organizationRole, 
      organizationJobTitle,
      organizationJobRole,
      organizationPermissions 
    };
  }

  async updateMemberDetails(input: any, requester: any) {
    const isAdmin = requester?.role === 'ADMIN';
    const targetUserId = input.userId;
    if (!isAdmin && targetUserId !== requester?.sub) {
      throw new BadRequestException('Forbidden');
    }
    if (!isAdmin) {
      const allowed = { userId: input.userId, updatedBy: requester.sub } as any;
      if (input.firstName !== undefined) allowed.firstName = input.firstName;
      if (input.lastName !== undefined) allowed.lastName = input.lastName;
      if (input.phone !== undefined) allowed.phone = input.phone;
      if (input.address !== undefined) allowed.address = input.address;
      const res: any = await this.authRpc.send('auth.updateUser', allowed);
      if (!res?.success) throw new BadRequestException(res?.error || 'Failed to update');
      return res.user;
    }
    const payload = { ...input, updatedBy: requester.sub } as any;
    // Ensure only allowed fields flow through; include address if present
    if (input.address !== undefined) payload.address = input.address;
    const res: any = await this.authRpc.send('auth.updateUser', payload);
    if (!res?.success) {
      if (res?.code === 'EMAIL_TAKEN') throw new BadRequestException('Email already in use');
      throw new BadRequestException(res?.error || 'Failed to update');
    }
    return res.user;
  }

  async setMemberImage(input: { userId: string; imageUrl: string }, requester: { sub: string; role: string }) {
    const isAdmin = requester?.role === 'ADMIN';
    if (!isAdmin && input.userId !== requester?.sub) {
      throw new BadRequestException('Forbidden');
    }
    const payload = { userId: input.userId, updatedBy: requester.sub, image: input.imageUrl } as any;
    const res: any = await this.authRpc.send('auth.updateUser', payload);
    if (!res?.success) {
      throw new BadRequestException(res?.error || 'Failed to set image');
    }
    return res.user;
  }

  async deleteMember(userId: string, requester: { sub: string; role: string }) {
    const isAdmin = requester?.role === 'ADMIN';
    if (!isAdmin) {
      throw new BadRequestException('Unauthorized');
    }

    // Check active head assignment
    const isHead = await this.organizationUnitModel.findOne({ headId: userId }).lean();
    if (isHead) {
      throw new BadRequestException('Member is active as unit head');
    }

    // Check any active membership records
    const hasMembership = await this.memberUnitRoleModel.findOne({ memberId: new Types.ObjectId(userId) }).lean();
    if (hasMembership) {
      throw new BadRequestException('Member is active in organization');
    }

    // Hard delete via auth-service RPC
    const res: any = await this.authRpc.send('auth.deleteUser', { userId, requestedBy: requester.sub });
    if (!res?.success) {
      throw new BadRequestException(res?.error || 'Failed to delete member');
    }
    return true;
  }
}
