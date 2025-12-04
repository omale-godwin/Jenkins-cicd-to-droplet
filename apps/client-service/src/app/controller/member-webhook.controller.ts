import { Body, Controller, Headers, HttpException, HttpStatus, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { randomBytes } from 'crypto';
import { extname } from 'path';
import { JwtService } from '@nestjs/jwt';
import { MembersService } from '../services/members.service';
import { OrganizationUnitService } from '../services/organization-unit.service';

@Controller('webhook')
export class MemberWebhookController {
  constructor(
    private readonly jwtService: JwtService,
    private readonly membersService: MembersService,
    private readonly organizationUnitService: OrganizationUnitService,
    private readonly configService: ConfigService,
  ) {}

  @Post('client-service')
  @UseInterceptors(FileInterceptor('file'))
  async handle(
    @Body() payload: any,
    @Headers('authorization') authorization?: string,
    @UploadedFile() file?: any,
  ) {
    try {
      // Normalize body for both JSON and multipart form-data
      let { operation, variables = {} } = payload || {};
      if (typeof variables === 'string') {
        try { variables = JSON.parse(variables); } catch {}
      }
      if (variables && typeof variables.input === 'string') {
        try { variables.input = JSON.parse(variables.input); } catch {}
      }
      if (!operation) {
        throw new HttpException('Operation is required', HttpStatus.BAD_REQUEST);
      }
      const userId = this.extractUserIdFromAuthHeader(authorization);
      const role = this.extractUserRoleFromAuthHeader(authorization);
      if (!userId || role !== 'ADMIN') {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      switch (operation) {
        case 'createMember': {
          const created = await this.membersService.createMember(variables.input, userId);
          const newUserId = created?.id;

          // If an image file is attached (multipart), upload and set image
          if (file && newUserId) {
            const accessKeyId = process.env.DO_ACCESS_KEY || this.configService.get<string>('DO_ACCESS_KEY');
            const secretAccessKey = process.env.DO_SECRET_KEY || this.configService.get<string>('DO_SECRET_KEY');
            const endpoint = process.env.DO_SPACES_ENDPOINT || this.configService.get<string>('DO_SPACES_ENDPOINT');
            const region = process.env.DO_SPACES_REGION || this.configService.get<string>('DO_SPACES_REGION') || 'us-east-1';
            const bucket = process.env.DO_SPACES_BUCKET || this.configService.get<string>('DO_SPACES_BUCKET');
            if (!accessKeyId || !secretAccessKey || !endpoint || !bucket) {
              throw new HttpException('Storage not configured', HttpStatus.BAD_REQUEST);
            }

            const s3 = new S3Client({ region, endpoint, credentials: { accessKeyId, secretAccessKey }, forcePathStyle: false });
            const ext = extname(file.originalname) || this.extensionFromMime(file.mimetype) || '.bin';
            const key = `users/${newUserId}/avatar_${Date.now()}_${randomBytes(6).toString('hex')}${ext}`;
            await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: file.buffer, ContentType: file.mimetype, ACL: 'public-read' }));

            const publicBase = this.publicBaseFromEndpoint(endpoint, bucket);
            const imageUrl = `${publicBase}/${key}`;
            const requester = { sub: userId, role };
            await this.membersService.setMemberImage({ userId: newUserId, imageUrl }, requester);
          }

          // Preserve previous response shape
          return { success: true, data: { id: newUserId } };
        }
        case 'sendMemberCredentials': {
          await this.membersService.sendMemberCredentials(variables.memberId);
          return { success: true };
        }
        case 'listMembers': {
          if (role !== 'ADMIN') throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
          const res = await this.membersService.listMembers(variables.input || {});
          return { success: true, data: res };
        }
        case 'getMemberProfile': {
          const targetUserId = role === 'ADMIN' ? (variables.userId || userId) : userId;
          const user = await this.membersService.getMemberProfile(targetUserId);
          return { success: true, data: user };
        }
        case 'updateMemberDetails': {
          const requester = { sub: userId, role };
          const updated = await this.membersService.updateMemberDetails(variables.input, requester);
          return { success: true, data: updated };
        }
        case 'setMemberImage': {
          const requester = { sub: userId, role };
          const updated = await this.membersService.setMemberImage({ userId: variables.userId, imageUrl: variables.imageUrl }, requester);
          return { success: true, data: updated };
        }
        case 'createOrganizationUnit': {
          const unit = await this.organizationUnitService.createOrganizationUnit(variables, userId);
          return { 
            success: true, 
            data: {
              id: unit._id.toString(),
              name: unit.name,
              description: unit.description,
              headId: unit.headId,
              parentUnitId: unit.parentUnitId?.toString(),
              memberIds: unit.memberIds || [],
              permissions: unit.permissions,
              status: unit.status,
              workspaceId: unit.workspaceId?.toString?.(),
              memberCount: unit.memberIds?.length || 0,
              createdAt: unit.createdAt,
              updatedAt: unit.updatedAt,
              createdBy: unit.createdBy,
              updatedBy: unit.updatedBy
            }
          };
        }
        case 'updateOrganizationUnit': {
          const unit = await this.organizationUnitService.updateOrganizationUnit(variables, userId);
          return { 
            success: true, 
            data: {
              id: unit._id.toString(),
              name: unit.name,
              description: unit.description,
              headId: unit.headId,
              parentUnitId: unit.parentUnitId?.toString(),
              memberIds: unit.memberIds || [],
              permissions: unit.permissions,
              status: unit.status,
              workspaceId: unit.workspaceId?.toString?.(),
              memberCount: unit.memberIds?.length || 0,
              createdAt: unit.createdAt,
              updatedAt: unit.updatedAt,
              createdBy: unit.createdBy,
              updatedBy: unit.updatedBy
            }
          };
        }
        case 'deleteOrganizationUnit': {
          await this.organizationUnitService.deleteOrganizationUnit(variables.unitId, userId);
          return { success: true };
        }
        case 'getOrganizationUnits': {
          const units = await this.organizationUnitService.getOrganizationUnits(variables || {});
          return { success: true, data: units };
        }
        case 'getOrganizationUnit': {
          const unit = await this.organizationUnitService.getOrganizationUnit(variables.unitId);
          return { success: true, data: unit };
        }
        case 'assignUnitHead': {
          await this.organizationUnitService.assignUnitHead(variables.unitId, variables.headId, userId);
          return { success: true };
        }
        case 'getUnitMembers': {
          const members = await this.organizationUnitService.getUnitMembersList(variables.unitId);
          return { success: true, data: members };
        }
        case 'addMembersToUnit': {
          await this.organizationUnitService.addMembersToUnit(variables, userId);
          return { success: true };
        }
        case 'removeMembersFromUnit': {
          await this.organizationUnitService.removeMembersFromUnit(variables, userId);
          return { success: true };
        }
        case 'updateMemberUnitRole': {
          await this.organizationUnitService.updateMemberUnitRole(variables, userId);
          return { success: true };
        }
        case 'deleteMember': {
          const requester = { sub: userId, role };
          const ok = await this.membersService.deleteMember(variables.userId, requester);
          return { success: ok };
        }
        case 'uploadMemberImage': {
          // JSON-based upload not supported; use multipart endpoint /webhook/client-service/upload
          throw new HttpException('Use multipart endpoint /webhook/client-service/upload', HttpStatus.BAD_REQUEST);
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

  @Post('client-service/upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadViaWebhook(
    @UploadedFile() file: any,
    @Body('userId') targetUserId: string,
    @Headers('authorization') authorization?: string,
  ) {
    const userId = this.extractUserIdFromAuthHeader(authorization);
    const role = this.extractUserRoleFromAuthHeader(authorization);
    if (!userId || role !== 'ADMIN') {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    if (!file || !targetUserId) {
      throw new HttpException('file and userId required', HttpStatus.BAD_REQUEST);
    }

    const accessKeyId = process.env.DO_ACCESS_KEY || this.configService.get<string>('DO_ACCESS_KEY');
    const secretAccessKey = process.env.DO_SECRET_KEY || this.configService.get<string>('DO_SECRET_KEY');
    const endpoint = process.env.DO_SPACES_ENDPOINT || this.configService.get<string>('DO_SPACES_ENDPOINT');
    const region = process.env.DO_SPACES_REGION || this.configService.get<string>('DO_SPACES_REGION') || 'us-east-1';
    const bucket = process.env.DO_SPACES_BUCKET || this.configService.get<string>('DO_SPACES_BUCKET');
    if (!accessKeyId || !secretAccessKey || !endpoint || !bucket) {
      throw new HttpException('Storage not configured', HttpStatus.BAD_REQUEST);
    }

    const s3 = new S3Client({ region, endpoint, credentials: { accessKeyId, secretAccessKey }, forcePathStyle: false });
    const ext = extname(file.originalname) || this.extensionFromMime(file.mimetype) || '.bin';
    const key = `users/${targetUserId}/avatar_${Date.now()}_${randomBytes(6).toString('hex')}${ext}`;
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: file.buffer, ContentType: file.mimetype, ACL: 'public-read' }));

    const publicBase = this.publicBaseFromEndpoint(endpoint, bucket);
    const imageUrl = `${publicBase}/${key}`;
    const requester = { sub: userId, role };
    const updated = await this.membersService.setMemberImage({ userId: targetUserId, imageUrl }, requester);
    return { success: true, data: updated };
  }


  private publicBaseFromEndpoint(endpoint: string, bucket: string): string {
    const url = new URL(endpoint);
    return `${url.protocol}//${bucket}.${url.host}`;
  }

  private extensionFromMime(mime?: string): string | null {
    if (!mime) return null;
    if (mime === 'image/png') return '.png';
    if (mime === 'image/jpeg') return '.jpg';
    if (mime === 'image/jpg') return '.jpg';
    if (mime === 'image/webp') return '.webp';
    return null;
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

