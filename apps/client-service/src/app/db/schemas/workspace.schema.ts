import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type WorkspaceDocument = Workspace & Document & {
  createdAt: Date;
  updatedAt: Date;
};

export interface WorkspaceMember {
  userId: string;
  role: 'HEAD' | 'ADMIN' | 'MEMBER' | 'VIEWER';
  permissions: {
    canManageMembers: boolean;
    canManageSettings: boolean;
    canAccessReports: boolean;
    canManageTasks: boolean;
  };
  joinedAt: Date;
  addedBy: string;
}

export interface WorkspaceHeadHistory {
  userId: string;
  assignedAt: Date;
  assignedBy: string;
  reason?: string;
}

@Schema({ timestamps: true })
export class Workspace {
  @Prop({ required: true, trim: true, index: true })
  name: string;

  @Prop({ trim: true })
  description?: string;

  @Prop({ required: true, trim: true, index: true })
  organizationUnitId: string;

  @Prop({ required: true, trim: true, index: true })
  headId: string;

  @Prop({ 
    enum: ['PROVISIONING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'], 
    default: 'PROVISIONING',
    index: true 
  })
  status: string;

  @Prop({
    type: [{
      userId: { type: String, required: true },
      role: { 
        type: String, 
        enum: ['HEAD', 'ADMIN', 'MEMBER', 'VIEWER'], 
        required: true 
      },
      permissions: {
        type: {
          canManageMembers: { type: Boolean, default: false },
          canManageSettings: { type: Boolean, default: false },
          canAccessReports: { type: Boolean, default: false },
          canManageTasks: { type: Boolean, default: false }
        },
        default: {
          canManageMembers: false,
          canManageSettings: false,
          canAccessReports: false,
          canManageTasks: false
        }
      },
      joinedAt: { type: Date, default: Date.now },
      addedBy: { type: String, required: true }
    }],
    default: []
  })
  members: WorkspaceMember[];

  @Prop({
    type: [{
      userId: { type: String, required: true },
      assignedAt: { type: Date, required: true },
      assignedBy: { type: String, required: true },
      reason: { type: String }
    }],
    default: []
  })
  headHistory: WorkspaceHeadHistory[];

  @Prop({ type: String })
  dashboardUrl?: string;

  @Prop({
    type: {
      allowExternalAccess: { type: Boolean, default: false },
      requireApprovalForNewMembers: { type: Boolean, default: true },
      maxMembers: { type: Number, default: 50 },
      allowedDomains: { type: [String], default: [] }
    },
    default: {
      allowExternalAccess: false,
      requireApprovalForNewMembers: true,
      maxMembers: 50,
      allowedDomains: []
    }
  })
  restrictions: {
    allowExternalAccess: boolean;
    requireApprovalForNewMembers: boolean;
    maxMembers: number;
    allowedDomains: string[];
  };

  @Prop({ type: Boolean, default: true })
  defaultAccessEnabled: boolean;

  @Prop({ required: true })
  createdBy: string;

  @Prop()
  updatedBy?: string;

  @Prop({ type: Date })
  provisionedAt?: Date;

  @Prop({ type: String })
  provisioningError?: string;
}

export const WorkspaceSchema = SchemaFactory.createForClass(Workspace);
