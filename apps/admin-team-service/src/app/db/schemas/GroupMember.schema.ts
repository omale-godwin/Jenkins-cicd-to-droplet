import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type GroupMemberDocument = GroupMember & Document;

export enum GroupMemberRole {
  ORGANISATION_SITE_ADMIN = 'ORGANISATION_SITE_ADMIN',
  SITE_ADMIN = 'SITE_ADMIN',
  LEAD_ADMIN = 'LEAD_ADMIN',
  TRUSTED = 'TRUSTED',
  BASIC = 'BASIC',
}

export enum GroupMemberStatus {
  ACTIVE = 'ACTIVE',
  INVITATION_PENDING = 'INVITATION_PENDING',
  REVOKED = 'REVOKED',
  SUSPENDED = 'SUSPENDED',
}

@Schema({ timestamps: true })
export class GroupMember {
  @Prop({ type: Types.ObjectId, ref: 'Group', index: true, required: true })
  groupId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'Workspace', index: true, required: true })
  workspaceId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, ref: 'User', index: true, required: true })
  memberId: Types.ObjectId; // auth-service user id

  @Prop({ enum: Object.values(GroupMemberRole), required: true })
  role: GroupMemberRole;

  @Prop({ enum: Object.values(GroupMemberStatus), default: GroupMemberStatus.ACTIVE })
  status: GroupMemberStatus;

  @Prop({ default: false })
  isHeadOfOrganization: boolean;

  @Prop({ default: false })
  isProtected: boolean;

  @Prop({ type: Types.ObjectId, ref: 'User' })
  addedBy?: Types.ObjectId;
}

export const GroupMemberSchema = SchemaFactory.createForClass(GroupMember);

GroupMemberSchema.index({ groupId: 1, memberId: 1 }, { unique: true });

GroupMemberSchema.index({ workspaceId: 1, createdAt: -1 }, { name: 'workspace_createdAt_desc' });
GroupMemberSchema.index({ groupId: 1, createdAt: -1 }, { name: 'group_createdAt_desc' });

// Performance indexes for frequent queries
GroupMemberSchema.index({ workspaceId: 1, memberId: 1 });
GroupMemberSchema.index({ workspaceId: 1, status: 1 });

