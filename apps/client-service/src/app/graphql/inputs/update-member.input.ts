import { Field, InputType } from '@nestjs/graphql';

@InputType()
export class UpdateMemberInput {
  @Field()
  userId: string;

  @Field({ nullable: true })
  email?: string;

  @Field({ nullable: true })
  secondaryEmail?: string;

  @Field({ nullable: true })
  firstName?: string;

  @Field({ nullable: true })
  lastName?: string;

  @Field({ nullable: true })
  phone?: string;

  @Field({ nullable: true })
  organizationId?: string;

  @Field({ nullable: true })
  teamId?: string;

  @Field({ nullable: true })
  roleLabel?: string;

  @Field({ nullable: true })
  jobLabel?: string;

  @Field({ nullable: true })
  status?: string;

  @Field(() => [String], { nullable: true })
  tags?: string[];

  @Field({ nullable: true })
  notes?: string;

  @Field({ nullable: true })
  address?: string;
}

