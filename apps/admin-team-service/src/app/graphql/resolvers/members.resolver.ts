import { Args, Context, Mutation, Resolver } from '@nestjs/graphql';
import { MembersService } from '../../services/members.service';
import { MemberModel } from '../models/member.model';
import { CreateMemberInput } from '../inputs/create-member.input';
import { UseGuards } from '@nestjs/common';
import { GqlAuthGuard } from '../../shared/guards/gql-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/guards/roles.decorator';

@Resolver()
export class MembersResolver {
  constructor(private readonly membersService: MembersService) {}

  @Mutation(() => MemberModel)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async createMember(@Args('input') input: CreateMemberInput, @Context() ctx: any) {
    const adminUserId = ctx?.req?.user?.sub;
    const member = await this.membersService.createMember(input, adminUserId);
    return this.toModel(member);
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async sendMemberCredentials(@Args('memberId') memberId: string) {
    return await this.membersService.sendMemberCredentials(memberId);
  }

  private toModel(m: any): MemberModel {
    return {
      id: m._id.toString(),
      authUserId: m.authUserId,
      email: m.email,
      secondaryEmail: m.secondaryEmail,
      firstName: m.firstName,
      lastName: m.lastName,
      phone: m.phone,
      organizationId: m.organizationId,
      teamId: m.teamId,
      roleLabel: m.roleLabel,
      status: m.status,
      tags: m.tags,
      notes: m.notes,
      createdBy: m.createdBy,
      updatedBy: m.updatedBy,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
    };
  }
}

