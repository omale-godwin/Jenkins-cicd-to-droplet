import { BadRequestException, Controller, Headers, Post, UploadedFile, UseInterceptors, Body } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { randomBytes } from 'crypto';
import { extname } from 'path';
import { MembersService } from '../services/members.service';

@Controller('upload')
export class MemberUploadController {
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly endpoint: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly membersService: MembersService,
  ) {
    const accessKeyId = process.env.DO_ACCESS_KEY || this.configService.get<string>('DO_ACCESS_KEY');
    const secretAccessKey = process.env.DO_SECRET_KEY || this.configService.get<string>('DO_SECRET_KEY');
    const endpoint = process.env.DO_SPACES_ENDPOINT || this.configService.get<string>('DO_SPACES_ENDPOINT');
    const region = process.env.DO_SPACES_REGION || this.configService.get<string>('DO_SPACES_REGION') || 'us-east-1';
    const bucket = process.env.DO_SPACES_BUCKET || this.configService.get<string>('DO_SPACES_BUCKET');

    if (!accessKeyId || !secretAccessKey || !endpoint || !bucket) {
      // Defer throwing until request time so app can boot
      this.s3 = null as any;
      this.bucket = '';
      this.endpoint = '';
    } else {
      this.s3 = new S3Client({
        region,
        endpoint,
        credentials: { accessKeyId, secretAccessKey },
        forcePathStyle: false,
      });
      this.bucket = bucket;
      this.endpoint = endpoint;
    }
  }

  @Post('member-image')
  @UseInterceptors(FileInterceptor('file'))
  async uploadMemberImage(
    @UploadedFile() file: any,
    @Body('userId') userId: string,
    @Headers('authorization') authorization?: string,
  ) {
    if (!file || !userId) throw new BadRequestException('file and userId are required');
    if (!this.s3 || !this.bucket || !this.endpoint) throw new BadRequestException('Storage not configured');

    // Basic auth extraction (ADMIN or self)
    const requester = this.extractUserFromAuthHeader(authorization);
    if (!requester) throw new BadRequestException('Unauthorized');
    if (requester.role !== 'ADMIN' && requester.sub !== userId) throw new BadRequestException('Forbidden');

    const ext = extname(file.originalname) || this.extensionFromMime(file.mimetype) || '.bin';
    const key = `users/${userId}/avatar_${Date.now()}_${randomBytes(6).toString('hex')}${ext}`;

    await this.s3.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: file.buffer,
      ContentType: file.mimetype,
      ACL: 'public-read',
    }));

    const publicBase = this.publicBaseFromEndpoint(this.endpoint, this.bucket);
    const imageUrl = `${publicBase}/${key}`;

    const updated = await this.membersService.setMemberImage({ userId, imageUrl }, requester);
    return { success: true, data: updated };
  }

  private publicBaseFromEndpoint(endpoint: string, bucket: string): string {
    // endpoint like https://fra1.digitaloceanspaces.com => https://{bucket}.fra1.digitaloceanspaces.com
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

  private extractUserFromAuthHeader(authorization?: string): { sub: string; role: string } | null {
    try {
      if (!authorization) return null;
      const [, token] = authorization.split(' ');
      const payloadBase64 = token?.split('.')[1];
      if (!payloadBase64) return null;
      const json = Buffer.from(payloadBase64, 'base64').toString('utf8');
      const payload = JSON.parse(json);
      return { sub: payload?.sub, role: payload?.role };
    } catch {
      return null;
    }
  }
}


