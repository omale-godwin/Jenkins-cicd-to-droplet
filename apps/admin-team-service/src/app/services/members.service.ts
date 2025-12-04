import { Injectable, BadRequestException, ForbiddenException, Inject } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Member, MemberDocument } from '../db/schemas/Member.schema';
import { CreateMemberInput } from '../graphql/inputs/create-member.input';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

@Injectable()
export class MembersService {
  constructor(
    @InjectModel(Member.name) private memberModel: Model<MemberDocument>,
    @Inject('AUTH_RABBITMQ_SERVICE') private readonly authClient: ClientProxy,
  ) {}

  async createMember(input: CreateMemberInput, adminUserId: string) {
    const email = input.email.toLowerCase().trim();
    if (input.secondaryEmail && input.secondaryEmail.toLowerCase().trim() === email) {
      throw new BadRequestException('secondaryEmail cannot equal email');
    }

    const existing = await this.memberModel.findOne({ email });
    if (existing) {
      throw new BadRequestException('Member already exists');
    }

    const authCreateReq = {
      email,
      firstName: input.firstName,
      lastName: input.lastName,
      role: 'TERRA_MEMBER',
    };

    const authCreateRes: any = await firstValueFrom(
      this.authClient.send('auth.createUser', authCreateReq).pipe(timeout(10000))
    );

    if (!authCreateRes?.success || !authCreateRes?.userId) {
      console.log('ERROR: Auth user creation failed with response:', JSON.stringify(authCreateRes, null, 2));
      console.error('Auth user creation failed:', authCreateRes);
      throw new BadRequestException(authCreateRes?.error || 'Failed to create auth user');
    }

    const member = await this.memberModel.create({
      authUserId: authCreateRes.userId,
      email,
      secondaryEmail: input.secondaryEmail?.toLowerCase().trim(),
      firstName: input.firstName,
      lastName: input.lastName,
      phone: input.phone,
      organizationId: input.organizationId,
      teamId: input.teamId,
      roleLabel: input.roleLabel,
      status: 'ACTIVE',
      tags: input.tags || [],
      notes: input.notes,
      createdBy: adminUserId,
    });

    return member;
  }

  async sendMemberCredentials(memberId: string) {
    const member = await this.memberModel.findById(memberId);
    if (!member) {
      throw new BadRequestException('Member not found');
    }
    const payload = {
      userId: member.authUserId,
      email: member.email,
    };
    const res: any = await firstValueFrom(
      this.authClient.send('auth.sendCredentials', payload).pipe(timeout(10000))
    );
    if (!res?.success) {
      throw new BadRequestException(res?.error || 'Failed to send credentials');
    }
    return true;
  }
}
