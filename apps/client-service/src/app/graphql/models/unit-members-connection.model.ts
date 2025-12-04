import { Field, ObjectType } from '@nestjs/graphql';
import { UnitMember } from './organization-unit.model';

@ObjectType()
export class UnitMemberEdge {
  @Field()
  cursor: string;

  @Field(() => UnitMember)
  node: UnitMember;
}

// Use a unique PageInfo type name to avoid collisions with other schema types
@ObjectType()
export class UnitMembersPageInfo {
  @Field()
  hasNextPage: boolean;

  @Field()
  hasPreviousPage: boolean;

  @Field({ nullable: true })
  startCursor?: string;

  @Field({ nullable: true })
  endCursor?: string;
}

@ObjectType()
export class UnitMembersConnection {
  @Field(() => [UnitMemberEdge])
  edges: UnitMemberEdge[];

  @Field(() => UnitMembersPageInfo)
  pageInfo: UnitMembersPageInfo;

  @Field()
  totalCount: number;
}
