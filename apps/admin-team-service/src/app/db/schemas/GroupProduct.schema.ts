import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type GroupProductDocument = GroupProduct & Document & {
  createdAt: Date;
  updatedAt: Date;
};

export enum GroupProductStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}

@Schema({ timestamps: true })
export class GroupProduct {
  @Prop({ type: Types.ObjectId, ref: 'Group', index: true, required: true })
  groupId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Workspace', index: true, required: true })
  workspaceId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Product', index: true, required: true })
  productId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', index: true, required: true })
  assignedBy: Types.ObjectId;

  @Prop({ enum: Object.values(GroupProductStatus), default: GroupProductStatus.ACTIVE })
  status: GroupProductStatus;
}

export const GroupProductSchema = SchemaFactory.createForClass(GroupProduct);

GroupProductSchema.index({ groupId: 1, productId: 1 }, { unique: true });
GroupProductSchema.index({ workspaceId: 1, productId: 1 });
