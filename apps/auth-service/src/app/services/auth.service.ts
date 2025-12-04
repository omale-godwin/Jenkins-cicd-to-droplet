import { Injectable, Logger, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { User, UserDocument } from '../schemas/user.schema';
import { AuthSession, AuthSessionDocument } from '../schemas/auth-session.schema';
import { PasswordReset, PasswordResetDocument } from '../schemas/password-reset.schema';
import { EmailService } from './email.service';
import { LoginInput, LoginResponse, AuthResponse, UserResponse } from '../shared/interfaces/auth.interfaces';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(AuthSession.name) private authSessionModel: Model<AuthSessionDocument>,
    @InjectModel(PasswordReset.name) private passwordResetModel: Model<PasswordResetDocument>,
    private jwtService: JwtService,
    private emailService: EmailService,
  ) {}

  async login(loginInput: LoginInput, ipAddress?: string, userAgent?: string): Promise<LoginResponse> {
    try {
      if (!loginInput.email || !loginInput.password) {
        throw new BadRequestException('Email and password are required');
      }

      const email = loginInput.email.toLowerCase().trim();
      if (!this.isValidEmail(email)) {
        throw new BadRequestException('Invalid email format');
      }

      console.log('email', loginInput.email);
      console.log('password', loginInput.password);

      const user = await this.userModel.findOne({ 
        email,
        status: 'ACTIVE'
      });

      if (!user) {
        await this.logFailedLoginAttempt(email, ipAddress);
        throw new UnauthorizedException('Invalid credentials');
      }

      const isPasswordValid = await bcrypt.compare(loginInput.password, user.password);
      if (!isPasswordValid) {
        await this.logFailedLoginAttempt(email, ipAddress);
        throw new UnauthorizedException('Invalid password credentials');
      }

      const token = this.jwtService.sign(
        { 
          sub: user._id.toString(),
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName
        },
        { expiresIn: '24h' }
      );

      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

      await this.authSessionModel.create({
        userId: user._id.toString(),
        token,
        expiresAt,
        ipAddress,
        userAgent,
      });

      await this.userModel.findByIdAndUpdate(user._id, {
        lastLoginAt: new Date(),
      });

      const userResponse: UserResponse = {
        id: user._id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        image: user.image,
        role: user.role,
        status: user.status,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      };

      return {
        success: true,
        token,
        user: userResponse,
        expiresAt,
      };
    } catch (error) {
      this.logger.error('Login failed', error);
      return {
        success: false,
        error: error.message,
      };
    }
  }

  async rpcCreateUser(data: { email: string; firstName: string; lastName: string; role: string; secondaryEmail?: string; phone?: string; organizationId?: string; teamId?: string; roleLabel?: string; jobLabel?: string; tags?: string[]; notes?: string; createdBy?: string; address?: string; }) {
    try {
      const email = data.email?.toLowerCase().trim();
      if (!email || !this.isValidEmail(email)) {
        throw new BadRequestException('Invalid email');
      }
      const existing = await this.userModel.findOne({ email });
      if (existing) {
        return { success: false, error: 'User already exists', code: 'USER_EXISTS' };
      }
      const placeholderPassword = await bcrypt.hash(randomBytes(16).toString('hex'), 10);
      const user = await this.userModel.create({
        email,
        password: placeholderPassword,
        firstName: data.firstName,
        lastName: data.lastName,
        role: data.role || 'TERRA_MEMBER',
        status: 'ACTIVE',
        mustChangePassword: true,
        secondaryEmail: data.secondaryEmail?.toLowerCase().trim(),
        phone: data.phone,
        organizationId: data.organizationId,
        teamId: data.teamId,
        roleLabel: data.roleLabel,
        jobLabel: data.jobLabel,
        tags: data.tags || [],
        notes: data.notes,
        createdBy: data.createdBy,
        address: data.address,
      });
      return { success: true, userId: user._id.toString() };
    } catch (error) {
      if ((error as any)?.code === 11000) {
        return { success: false, error: 'User already exists', code: 'USER_EXISTS' };
      }
      return { success: false, error: (error as any)?.message || 'Failed to create user' };
    }
  }

  async rpcSendCredentials(data: { userId: string; email?: string }) {
    try {
      const user = await this.userModel.findById(data.userId);
      if (!user) {
        return { success: false, error: 'User not found' };
      }
      const tempPassword = this.generateStrongPassword();
      const hashed = await bcrypt.hash(tempPassword, 12);
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
      await this.userModel.findByIdAndUpdate(user._id, {
        password: hashed,
        mustChangePassword: true,
        tempPasswordExpiresAt: expiresAt,
      });
      await this.emailService.sendCredentialsEmail(user.email, tempPassword, user.firstName, user._id.toString());
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  private generateStrongPassword(): string {
    const length = 16;
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const nums = '23456789';
    const syms = '@#$%&*?';
    const all = upper + lower + nums + syms;
    let pwd = '';
    pwd += upper[Math.floor(Math.random() * upper.length)];
    pwd += lower[Math.floor(Math.random() * lower.length)];
    pwd += nums[Math.floor(Math.random() * nums.length)];
    pwd += syms[Math.floor(Math.random() * syms.length)];
    for (let i = 4; i < length; i++) {
      pwd += all[Math.floor(Math.random() * all.length)];
    }
    return pwd
      .split('')
      .sort(() => 0.5 - Math.random())
      .join('');
  }

  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  private async logFailedLoginAttempt(email: string, ipAddress?: string): Promise<void> {
    this.logger.warn(`Failed login attempt for email: ${email} from IP: ${ipAddress || 'unknown'}`);
  }

  private isValidPassword(password: string): boolean {
    const minLength = 8;
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumbers = /\d/.test(password);
    const hasSpecialChar = /[@$!%*?&]/.test(password);
    
    return password.length >= minLength && 
           hasUpperCase && 
           hasLowerCase && 
           hasNumbers && 
           hasSpecialChar;
  }

  async rpcListUsers(data: { q?: string; exact?: boolean; organizationId?: string; teamId?: string; status?: string; role?: string; roleLabel?: string; tagIn?: string[]; after?: string; first?: number; page?: number; pageSize?: number; sort?: { field: string; direction: 'asc' | 'desc' } }) {
    try {
      const filter: any = {};
      if (data.organizationId) filter.organizationId = data.organizationId;
      if (data.teamId) filter.teamId = data.teamId;
      if (data.status) filter.status = data.status;
      filter.role = 'TERRA_MEMBER';
      if (data.roleLabel) filter.roleLabel = data.roleLabel;
      if (data.tagIn?.length) filter.tags = { $in: data.tagIn };
      if (data.q) {
        const q = data.q.trim();
        const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (data.exact) {
          const anchored = `^${escapeRegex(q)}$`;
          filter.$or = [
            { email: { $regex: anchored, $options: 'i' } },
            { firstName: { $regex: anchored, $options: 'i' } },
            { lastName: { $regex: anchored, $options: 'i' } },
          ];
        } else {
          filter.$or = [
            { email: { $regex: q, $options: 'i' } },
            { firstName: { $regex: q, $options: 'i' } },
            { lastName: { $regex: q, $options: 'i' } },
          ];
        }
      }

      const sortField = data.sort?.field || 'createdAt';
      const sortDir = data.sort?.direction === 'asc' ? 1 : -1;
      const pageSize = Math.min(Math.max((data.pageSize ?? data.first ?? 20), 1), 100);

      // Prefer page/pageSize direct paging when provided, else cursor mode
      let docs: any[] = [];
      if (data.page && data.page > 0) {
        const skip = (data.page - 1) * pageSize;
        docs = await this.userModel
          .find(filter)
          .populate({ path: 'createdBy', select: 'firstName lastName image' })
          .sort({ [sortField]: sortDir, _id: -1 })
          .skip(skip)
          .limit(pageSize + 1)
          .lean({ virtuals: false });
      } else {
        const cursorFilter = { ...filter } as any;
        if (data.after) {
          cursorFilter._id = { $lt: data.after };
        }
        docs = await this.userModel
          .find(cursorFilter)
          .populate({ path: 'createdBy', select: 'firstName lastName image' })
          .sort({ [sortField]: sortDir, _id: -1 })
          .limit(pageSize + 1)
          .lean({ virtuals: false });
      }

      const hasNextPage = docs.length > pageSize;
      const items = hasNextPage ? docs.slice(0, pageSize) : docs;
      const endCursor = items.length ? items[items.length - 1]._id.toString() : null;
      const totalCount = await this.userModel.countDocuments(filter);

      // Derive page-number meta from the provided cursor by counting preceding items (approximate by _id ordering)
      let skip = 0;
      if (data.page && data.page > 0) {
        skip = (data.page - 1) * pageSize;
      } else if (data.after && Types.ObjectId.isValid(String(data.after))) {
        skip = await this.userModel.countDocuments({ ...filter, _id: { $gt: new Types.ObjectId(String(data.after)) } });
      }
      const currentPage = Math.floor(skip / pageSize) + 1;
      const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
      const hasPrevPage = currentPage > 1;
      const hasNextByPage = currentPage < totalPages;

      return {
        success: true,
        edges: items.map((u: any) => {
          const cb: any = u.createdBy;
          const createdBy = cb && typeof cb === 'object' && (cb.firstName !== undefined || cb.lastName !== undefined || cb.image !== undefined)
            ? {
                id: cb._id?.toString?.() || cb.toString?.(),
                firstName: cb.firstName,
                lastName: cb.lastName,
                image: cb.image,
              }
            : null;
          return {
            node: {
            id: u._id.toString(),
            email: u.email,
            firstName: u.firstName,
            lastName: u.lastName,
            image: u.image,
            organizationId: u.organizationId,
            teamId: u.teamId,
            roleLabel: u.roleLabel,
            jobLabel: u.jobLabel,
            role: u.role,
            status: u.status,
            tags: u.tags,
            createdAt: u.createdAt,
              updatedAt: u.updatedAt,
              createdBy,
            },
            cursor: u._id.toString(),
          };
        }),
        pageInfo: { hasNextPage, endCursor },
        totalCount,
        meta: {
          currentPage,
          pageSize,
          totalItems: totalCount,
          totalPages,
          hasNextPage: hasNextByPage,
          hasPrevPage,
        },
      };
    } catch (error) {
      return { success: false, error: (error as any)?.message || 'Failed to list users' };
    }
  }

  async rpcGetUserById(data: { userId: string }) {
    try {
      if (!data?.userId) return { success: false, error: 'userId required' };
      const u: any = await this.userModel
        .findById(data.userId)
        .select({
          email: 1,
          secondaryEmail: 1,
          firstName: 1,
          lastName: 1,
          phone: 1,
          image: 1,
          address: 1,
          organizationId: 1,
          teamId: 1,
          roleLabel: 1,
          jobLabel: 1,
          role: 1,
          status: 1,
          tags: 1,
          notes: 1,
          createdBy: 1,
          lastLoginAt: 1,
          emailVerified: 1,
          twoFactorEnabled: 1,
          mustChangePassword: 1,
          createdAt: 1,
          updatedAt: 1,
        })
        .lean({ virtuals: false });
      if (!u) return { success: false, error: 'Not found' };
      return {
        success: true,
        user: {
          id: u._id.toString(),
          email: u.email,
          secondaryEmail: u.secondaryEmail,
          firstName: u.firstName,
          lastName: u.lastName,
          phone: u.phone,
          image: u.image,
          address: u.address,
          organizationId: u.organizationId,
          teamId: u.teamId,
          roleLabel: u.roleLabel,
          jobLabel: u.jobLabel,
          role: u.role,
          status: u.status,
          tags: u.tags,
          notes: u.notes,
          createdBy: ((): any => {
            const cb: any = u.createdBy;
            if (!cb) return null;
            if (typeof cb !== 'object') return null;
            return {
              id: cb._id?.toString?.() || cb.toString?.(),
              firstName: cb.firstName,
              lastName: cb.lastName,
              image: cb.image,
            };
          })(),
          lastLoginAt: u.lastLoginAt,
          emailVerified: u.emailVerified,
          twoFactorEnabled: u.twoFactorEnabled,
          mustChangePassword: u.mustChangePassword,
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
        }
      };
    } catch (error) {
      return { success: false, error: (error as any)?.message || 'Failed to get user' };
    }
  }

  async rpcGetUsersByIds(data: { userIds: string[] }) {
    try {
      const ids = Array.isArray(data?.userIds) ? data.userIds.filter((v) => typeof v === 'string') : [];
      if (ids.length === 0) return { success: true, users: [] };
      const objIds = ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
      if (objIds.length === 0) return { success: true, users: [] };
      const docs = await this.userModel
        .find({ _id: { $in: objIds } })
        .select({ firstName: 1, lastName: 1, email: 1, image: 1 })
        .lean({ virtuals: false });
      const users = docs.map((u: any) => ({
        id: u._id.toString(),
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        image: u.image,
      }));
      return { success: true, users };
    } catch (error) {
      return { success: false, error: (error as any)?.message || 'Failed to get users' };
    }
  }

  async rpcUpdateUser(data: { userId: string; updatedBy: string; email?: string; secondaryEmail?: string; firstName?: string; lastName?: string; phone?: string; organizationId?: string; teamId?: string; roleLabel?: string; jobLabel?: string; status?: string; tags?: string[]; notes?: string; image?: string; address?: string; }) {
    try {
      const { userId, updatedBy } = data;
      if (!userId || !updatedBy) return { success: false, error: 'userId and updatedBy required' };
      const user = await this.userModel.findById(userId);
      if (!user) return { success: false, error: 'Not found' };

      if (data.email) {
        const email = data.email.toLowerCase().trim();
        if (!this.isValidEmail(email)) return { success: false, error: 'Invalid email' };
        if (email !== user.email) {
          const exists = await this.userModel.findOne({ email });
          if (exists) return { success: false, error: 'Email already in use', code: 'EMAIL_TAKEN' };
          user.email = email;
        }
      }

      if (data.secondaryEmail) {
        const se = data.secondaryEmail.toLowerCase().trim();
        if (!this.isValidEmail(se)) return { success: false, error: 'Invalid secondaryEmail' };
        if (se === user.email) return { success: false, error: 'secondaryEmail cannot equal email' };
        user.secondaryEmail = se;
      }

      if (data.firstName) user.firstName = data.firstName;
      if (data.lastName) user.lastName = data.lastName;
      if (data.phone) user.phone = data.phone;
      if (data.organizationId !== undefined) user.organizationId = data.organizationId;
      if (data.teamId !== undefined) user.teamId = data.teamId;
      if (data.roleLabel !== undefined) user.roleLabel = data.roleLabel;
      if (data.jobLabel !== undefined) user.jobLabel = data.jobLabel;
      if (data.status) user.status = data.status;
      if (Array.isArray(data.tags)) user.tags = data.tags;
      if (data.notes !== undefined) user.notes = data.notes;
      if (data.image !== undefined) user.image = data.image;
      if (data.address !== undefined) user.address = data.address;

      await user.save();

      await this.authSessionModel.updateMany({ userId }, { revoked: true, revokedAt: new Date() });

      const populated = await this.userModel
        .findById(userId)
        .populate({ path: 'createdBy', select: 'firstName lastName image' })
        .lean({ virtuals: false }) as any;

      const createdBy = populated?.createdBy && typeof populated.createdBy === 'object'
        ? {
            id: populated.createdBy._id?.toString?.() || populated.createdBy.toString?.(),
            firstName: populated.createdBy.firstName,
            lastName: populated.createdBy.lastName,
            image: populated.createdBy.image,
          }
        : null;

      return {
        success: true,
        user: {
          id: populated._id.toString(),
          email: populated.email,
          secondaryEmail: populated.secondaryEmail,
          firstName: populated.firstName,
          lastName: populated.lastName,
          phone: populated.phone,
          image: populated.image,
          organizationId: populated.organizationId,
          teamId: populated.teamId,
          roleLabel: populated.roleLabel,
          jobLabel: populated.jobLabel,
          role: populated.role,
          status: populated.status,
          tags: populated.tags,
          notes: populated.notes,
          address: populated.address,
          createdBy,
          lastLoginAt: populated.lastLoginAt,
          emailVerified: populated.emailVerified,
          twoFactorEnabled: populated.twoFactorEnabled,
          mustChangePassword: populated.mustChangePassword,
          createdAt: populated.createdAt,
          updatedAt: populated.updatedAt,
        }
      };
    } catch (error) {
      if ((error as any)?.code === 11000) {
        return { success: false, error: 'Email already in use', code: 'EMAIL_TAKEN' };
      }
      return { success: false, error: (error as any)?.message || 'Failed to update user' };
    }
  }

  async rpcDeleteUser(data: { userId: string; requestedBy: string }) {
    try {
      const { userId, requestedBy } = data || ({} as any);
      if (!userId || !requestedBy) return { success: false, error: 'userId and requestedBy required' };

      const user = await this.userModel.findById(userId);
      if (!user) return { success: false, error: 'Not found' };

      await this.userModel.deleteOne({ _id: userId });
      await this.authSessionModel.deleteMany({ userId });

      return { success: true };
    } catch (error) {
      return { success: false, error: (error as any)?.message || 'Failed to delete user' };
    }
  }

  async logout(token: string): Promise<AuthResponse> {
    try {
      if (!token || typeof token !== 'string') {
        throw new BadRequestException('Token is required');
      }

      // Verify token signature and expiry; if invalid, treat as invalid session
      try {
        this.jwtService.verify(token);
      } catch (e) {
        return {
          success: false,
          message: 'Invalid token',
          error: 'Invalid token',
        };
      }

      const session = await this.authSessionModel.findOne({
        token,
        revoked: false,
        expiresAt: { $gt: new Date() },
      });

      if (!session) {
        return {
          success: false,
          message: 'Invalid or expired session',
          error: 'Invalid or expired session',
        };
      }

      await this.authSessionModel.updateOne(
        { _id: session._id },
        {
          revoked: true,
          revokedAt: new Date(),
        }
      );

      return {
        success: true,
        message: 'Successfully logged out',
      };
    } catch (error) {
      this.logger.error('Logout failed', error);
      return {
        success: false,
        message: 'Logout failed',
        error: error.message,
      };
    }
  }

  async forgotPassword(email: string): Promise<AuthResponse> {
    try {
      const normalizedEmail = email?.toLowerCase().trim();
      if (!normalizedEmail) {
        throw new BadRequestException('Email is required');
      }

      const user = await this.userModel.findOne({ 
        email: normalizedEmail,
        status: 'ACTIVE'
      });

      if (!user) {
        return {
          success: false,
          message: 'User not found',
          error: 'User not found',
        };
      }

      const token = randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 3600000);

      await this.passwordResetModel.findOneAndUpdate(
        { userId: user._id.toString(), used: false },
        {
          userId: user._id.toString(),
          token,
          expiresAt,
          used: false,
        },
        { upsert: true, new: true }
      );

      await this.emailService.sendPasswordResetEmail(
        user.email,
        token,
        user.firstName,
        user._id.toString()
      );

      return {
        success: true,
        message: 'Password reset email sent',
      };
    } catch (error) {
      this.logger.error('Forgot password failed', error);
      return {
        success: false,
        message: 'Failed to send password reset email',
        error: error.message,
      };
    }
  }

  async resetPassword(token: string, newPassword: string): Promise<AuthResponse> {
    try {
      if (!token || !newPassword) {
        throw new BadRequestException('Token and new password are required');
      }

      if (!this.isValidPassword(newPassword)) {
        throw new BadRequestException('Password does not meet security requirements');
      }

      const resetRecord = await this.passwordResetModel.findOne({
        token,
        used: false,
        expiresAt: { $gt: new Date() },
      });

      if (!resetRecord) {
        throw new BadRequestException('Invalid or expired reset token');
      }

      const hashedPassword = await bcrypt.hash(newPassword, 10);

      await this.userModel.findByIdAndUpdate(resetRecord.userId, {
        password: hashedPassword,
        updatedAt: new Date(),
      });

      await this.passwordResetModel.findByIdAndUpdate(resetRecord._id, {
        used: true,
        usedAt: new Date(),
      });

      await this.authSessionModel.updateMany(
        { userId: resetRecord.userId },
        { 
          revoked: true,
          revokedAt: new Date(),
        }
      );

      return {
        success: true,
        message: 'Password reset successfully',
      };
    } catch (error) {
      this.logger.error('Reset password failed', error);
      return {
        success: false,
        message: 'Failed to reset password',
        error: error.message,
      };
    }
  }

  async verifyToken(token: string): Promise<{ valid: boolean; user?: UserResponse; expiresAt?: Date }> {
    try {
      const decoded = this.jwtService.verify(token);
      const session = await this.authSessionModel.findOne({
        token,
        revoked: false,
        expiresAt: { $gt: new Date() },
      });

      if (!session) {
        return { valid: false };
      }

      const user = await this.userModel.findById(decoded.sub);
      if (!user || user.status !== 'ACTIVE') {
        return { valid: false };
      }

      const userResponse: UserResponse = {
        id: user._id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        status: user.status,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      };

      return {
        valid: true,
        user: userResponse,
        expiresAt: session.expiresAt,
      };
    } catch (error) {
      return { valid: false };
    }
  }

  async getAdminProfile(userId: string): Promise<UserResponse | null> {
    try {
      const user = await this.userModel.findById(userId);
      if (!user) {
        return null;
      }

      return {
        id: user._id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        status: user.status,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      };
    } catch (error) {
      this.logger.error('Get admin profile failed', error);
      return null;
    }
  }
}
