import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type GroupDocument = Group & Document;

@Schema({ timestamps: true })
export class Group {
  @Prop({ type: Types.ObjectId, ref: 'Workspace', index: true, required: true })
  workspaceId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ trim: true })
  description?: string;

  @Prop({ default: false })
  system: boolean; // default group marker

  @Prop({ default: true })
  deletable: boolean;

  @Prop({ enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' })
  status: 'ACTIVE' | 'INACTIVE';

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId; // admin userId from auth-service
}

export const GroupSchema = SchemaFactory.createForClass(Group);

GroupSchema.index({ workspaceId: 1, name: 1 }, { unique: true });

