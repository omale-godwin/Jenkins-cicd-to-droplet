import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type MemberUnitRoleDocument = MemberUnitRole & Document & {
  createdAt: Date;
  updatedAt: Date;
};

@Schema({ timestamps: true })
export class MemberUnitRole {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  memberId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'OrganizationUnit', required: true, index: true })
  unitId: Types.ObjectId;

  @Prop({ 
    enum: ['MEMBER', 'SENIOR_MEMBER', 'LEAD', 'HEAD'],
    default: 'MEMBER',
    index: true
  })
  role: string;

  @Prop({ trim: true })
  jobTitle?: string;

  @Prop({ trim: true })
  jobRole?: string;

  @Prop({
    type: {
      canViewMembers: { type: Boolean, default: true },
      canInviteMembers: { type: Boolean, default: false },
      canManageTasks: { type: Boolean, default: false },
      canAccessReports: { type: Boolean, default: false },
      canEditUnit: { type: Boolean, default: false },
      canDeleteUnit: { type: Boolean, default: false }
    },
    default: {
      canViewMembers: true,
      canInviteMembers: false,
      canManageTasks: false,
      canAccessReports: false,
      canEditUnit: false,
      canDeleteUnit: false
    }
  })
  permissions: {
    canViewMembers: boolean;
    canInviteMembers: boolean;
    canManageTasks: boolean;
    canAccessReports: boolean;
    canEditUnit: boolean;
    canDeleteUnit: boolean;
  };

  @Prop({ required: true })
  assignedBy: string;

  @Prop()
  notes?: string;
}

export const MemberUnitRoleSchema = SchemaFactory.createForClass(MemberUnitRole);
