import { Field, ObjectType, Int } from '@nestjs/graphql';

@ObjectType()
export class UnitStatistics {
  @Field(() => Int)
  totalMembers: number;

  @Field(() => Int)
  activeMembers: number;

  @Field(() => Int)
  inactiveMembers: number;

  @Field(() => Int)
  headCount: number;

  @Field(() => Int)
  subUnitsCount: number;

  @Field(() => Int)
  connectedWorkspaces: number;

  @Field()
  createdAt: Date;

  @Field()
  lastActivity: Date;
}
