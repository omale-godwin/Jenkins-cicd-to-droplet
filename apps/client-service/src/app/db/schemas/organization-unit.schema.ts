import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type OrganizationUnitDocument = OrganizationUnit & Document & {
  createdAt: Date;
  updatedAt: Date;
};

@Schema({ timestamps: true })
export class OrganizationUnit {
  @Prop({ required: true, trim: true, index: true })
  name: string;

  @Prop({ trim: true })
  description?: string;

  @Prop({ trim: true, index: true })
  headId?: string;

  @Prop({ type: Types.ObjectId, ref: 'OrganizationUnit', index: true })
  parentUnitId?: Types.ObjectId;

  @Prop({ type: [String], default: [] })
  memberIds: string[];

  @Prop({
    type: {
      canAddMembers: { type: Boolean, default: false },
      canRemoveMembers: { type: Boolean, default: false },
      canAssignHead: { type: Boolean, default: false },
      canManagePermissions: { type: Boolean, default: false },
      canViewMembers: { type: Boolean, default: true },
      canInviteMembers: { type: Boolean, default: false },
      canManageTasks: { type: Boolean, default: false },
      canAccessReports: { type: Boolean, default: false }
    },
    default: {
      canAddMembers: false,
      canRemoveMembers: false,
      canAssignHead: false,
      canManagePermissions: false,
      canViewMembers: true,
      canInviteMembers: false,
      canManageTasks: false,
      canAccessReports: false
    }
  })
  permissions: {
    canAddMembers: boolean;
    canRemoveMembers: boolean;
    canAssignHead: boolean;
    canManagePermissions: boolean;
    canViewMembers: boolean;
    canInviteMembers: boolean;
    canManageTasks: boolean;
    canAccessReports: boolean;
  };

  @Prop({ 
    enum: ['ACTIVE', 'PENDING', 'ARCHIVED'], 
    default: 'ACTIVE',
    index: true 
  })
  status: string;

  @Prop({ type: Types.ObjectId, ref: 'Workspace', index: true })
  workspaceId?: Types.ObjectId;

  @Prop({ required: true })
  createdBy: string;

  @Prop()
  updatedBy?: string;
}

export const OrganizationUnitSchema = SchemaFactory.createForClass(OrganizationUnit);
