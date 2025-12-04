import { Field, InputType } from '@nestjs/graphql';
import { IsString, IsUrl } from 'class-validator';

@InputType()
export class UpdateMemberImageInput {
  @Field()
  @IsString()
  userId: string;

  @Field()
  @IsUrl()
  imageUrl: string;
}


