import { Field, ObjectType } from '@nestjs/graphql';
import { MemberModel } from './member.model';
import { PageMeta } from './page-meta.model';

@ObjectType()
export class MemberEdge {
  @Field(() => MemberModel)
  node: MemberModel;

  @Field()
  cursor: string;
}

@ObjectType()
export class PageInfo {
  @Field()
  hasNextPage: boolean;

  @Field({ nullable: true })
  endCursor?: string;
}

@ObjectType()
export class MembersConnection {
  @Field(() => [MemberEdge])
  edges: MemberEdge[];

  @Field(() => PageInfo)
  pageInfo: PageInfo;

  @Field()
  totalCount: number;

  @Field(() => PageMeta, { nullable: true })
  meta?: PageMeta;
}

