import { Field, ObjectType } from '@nestjs/graphql';

@ObjectType()
export class MemberModel {
  @Field()
  id: string;

  @Field()
  authUserId: string;

  @Field()
  email: string;

  @Field({ nullable: true })
  secondaryEmail?: string;

  @Field()
  firstName: string;

  @Field()
  lastName: string;

  @Field({ nullable: true })
  phone?: string;

  @Field({ nullable: true })
  organizationId?: string;

  @Field({ nullable: true })
  teamId?: string;

  @Field({ nullable: true })
  roleLabel?: string;

  @Field()
  status: string;

  @Field(() => [String], { nullable: true })
  tags?: string[];

  @Field({ nullable: true })
  notes?: string;

  @Field()
  createdBy: string;

  @Field({ nullable: true })
  updatedBy?: string;

  @Field()
  createdAt: Date;

  @Field()
  updatedAt: Date;
}

