import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import { MembersService } from '../../services/members.service';
import { MemberModel } from '../models/member.model';
import { CreateMemberInput } from '../inputs/create-member.input';
import { UpdateMemberImageInput } from '../inputs/update-member-image.input';
import { UpdateMemberInput } from '../inputs/update-member.input';
import { UseGuards } from '@nestjs/common';
import { GqlAuthGuard } from '../../shared/guards/gql-auth.guard';
import { RolesGuard } from '../../shared/guards/roles.guard';
import { Roles } from '../../shared/guards/roles.decorator';
import { ListMembersInput } from '../inputs/list-members.input';
import { MembersConnection } from '../models/member-list.model';

@Resolver()
export class MembersResolver {
  constructor(private readonly membersService: MembersService) {}

  @Mutation(() => MemberModel)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async createMember(@Args('input') input: CreateMemberInput, @Context() ctx: any) {
    const adminUserId = ctx?.req?.user?.sub;
    const result = await this.membersService.createMember(input, adminUserId);
    return { id: result.id } as any;
  }

  @Mutation(() => Boolean)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async sendMemberCredentials(@Args('memberId') memberId: string) {
    return await this.membersService.sendMemberCredentials(memberId);
  }

  @Query(() => MembersConnection)
  @UseGuards(GqlAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async getMembers(@Args('input') input: ListMembersInput) {
    const res = await this.membersService.listMembers(input);
    return res;
  }

  @Query(() => MemberModel)
  @UseGuards(GqlAuthGuard)
  async getMemberProfile(@Args('userId', { nullable: true }) userId: string, @Context() ctx: any) {
    const requester = ctx?.req?.user;
    if (!requester) return null as any;
    const targetUserId = requester.role === 'ADMIN' ? userId || requester.sub : requester.sub;
    const user = await this.membersService.getMemberProfile(targetUserId);
    return user as any;
  }

  @Mutation(() => MemberModel)
  @UseGuards(GqlAuthGuard)
  async updateMemberDetails(@Args('input') input: UpdateMemberInput, @Context() ctx: any) {
    const requester = ctx?.req?.user;
    return await this.membersService.updateMemberDetails(input as any, requester) as any;
  }

  @Mutation(() => MemberModel)
  @UseGuards(GqlAuthGuard)
  async setMemberImage(@Args('input') input: UpdateMemberImageInput, @Context() ctx: any) {
    const requester = ctx?.req?.user;
    const result = await this.membersService.setMemberImage({ userId: input.userId, imageUrl: input.imageUrl }, requester);
    return result as any;
  }

  private toModel(m: any): MemberModel {
    return m as any;
  }
}

