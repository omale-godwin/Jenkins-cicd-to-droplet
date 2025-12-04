import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type WorkspaceDocument = Workspace & Document;

export enum WorkspaceType {
  ASSIGNED = 'ASSIGNED',
  UNASSIGNED = 'UNASSIGNED',
}

export enum WorkspaceStatus {
  PROVISIONING = 'PROVISIONING',
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  DELETED = 'DELETED',
  ERROR = 'ERROR',
}

export enum WorkspaceRestrictions {
  PRIVATE = 'PRIVATE',
  LIMITED = 'LIMITED',
  OPEN = 'OPEN',
}

@Schema({ timestamps: true })
export class Workspace {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, enum: Object.values(WorkspaceType) })
  type: WorkspaceType;

  @Prop({ required: true, enum: Object.values(WorkspaceStatus), default: WorkspaceStatus.PROVISIONING })
  status: WorkspaceStatus;

  @Prop({ required: true, unique: true, index: true })
  workspaceId: string; // e.g., WP123456

  @Prop({ required: true, trim: true })
  finalUrl: string;

  @Prop({ trim: true })
  description?: string;

  @Prop({ required: true, enum: Object.values(WorkspaceRestrictions), default: WorkspaceRestrictions.PRIVATE })
  restrictions: WorkspaceRestrictions;

  @Prop({ default: false })
  defaultAccessWorkspace: boolean;

  @Prop({ default: true })
  enterpriseFeatures: boolean;

  @Prop({ default: true })
  defaultIntegrationsEnabled: boolean;

  @Prop({ type: Types.ObjectId, ref: 'OrganizationUnit', default: null })
  assignedOrganizationUnitId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'User', index: true, default: null })
  headOfOrganizationMemberId?: Types.ObjectId | null; // references auth-service user

  @Prop({ default: false })
  productAccess: boolean;

  @Prop({ default: false })
  productAdministration: boolean;

  @Prop({ trim: true })
  currentPlan?: string;

  @Prop({ type: Types.ObjectId, ref: 'Group', index: true, default: null })
  defaultGroupId?: Types.ObjectId | null;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId; // admin userId from auth-service
}

export const WorkspaceSchema = SchemaFactory.createForClass(Workspace);

WorkspaceSchema.index({ name: 1, type: 1 }, { unique: true });

WorkspaceSchema.index(
  { assignedOrganizationUnitId: 1 },
  { unique: true, partialFilterExpression: { type: WorkspaceType.ASSIGNED, status: { $ne: WorkspaceStatus.DELETED } } }
);

