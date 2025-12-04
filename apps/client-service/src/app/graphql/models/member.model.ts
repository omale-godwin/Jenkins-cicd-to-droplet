import { Field, ObjectType } from '@nestjs/graphql';
import { OrganizationUnitModel } from './organization-unit.model';

@ObjectType()
export class MemberModel {
  @Field()
  id: string;

  @Field({ nullable: true })
  authUserId?: string;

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
  address?: string;

  @Field({ nullable: true })
  organizationId?: string;

  @Field({ nullable: true })
  teamId?: string;

  // Organization role summary instead of full unit
  @Field({ nullable: true })
  organizationName?: string;

  @Field({ nullable: true })
  organizationRole?: string;

  @Field({ nullable: true })
  organizationJobTitle?: string;

  @Field({ nullable: true })
  organizationJobRole?: string;

  @Field(() => OrganizationUnitModel, { nullable: true })
  organizationPermissions?: any;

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

