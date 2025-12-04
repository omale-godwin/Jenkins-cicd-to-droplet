import { Field, InputType } from '@nestjs/graphql';

@InputType()
export class ListMembersInput {
  @Field({ nullable: true })
  q?: string;

  @Field({ nullable: true })
  organizationId?: string;

  @Field({ nullable: true })
  teamId?: string;

  @Field({ nullable: true })
  status?: string;

  @Field({ nullable: true })
  role?: string;

  @Field({ nullable: true })
  roleLabel?: string;

  @Field(() => [String], { nullable: true })
  tagIn?: string[];

  @Field({ nullable: true })
  after?: string;

  @Field({ nullable: true })
  first?: number;

  @Field({ nullable: true })
  page?: number;

  @Field({ nullable: true })
  pageSize?: number;
}

