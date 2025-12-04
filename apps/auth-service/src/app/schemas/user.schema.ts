import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type UserDocument = User & Document;

@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, unique: true })
  email: string;

  @Prop({ required: true })
  password: string;

  @Prop({ required: true })
  firstName: string;

  @Prop({ required: true })
  lastName: string;

  @Prop({ lowercase: true, trim: true })
  secondaryEmail?: string;

  @Prop({ trim: true })
  phone?: string;

  @Prop({ trim: true })
  organizationId?: string;

  @Prop({ trim: true })
  teamId?: string;

  @Prop({ trim: true })
  roleLabel?: string;

  @Prop({ trim: true })
  image?: string;

  @Prop({ trim: true })
  jobLabel?: string;

  @Prop({ trim: true })
  address?: string;

  @Prop({ 
    required: true, 
    enum: ['ADMIN', 'TERRA_MEMBER', 'TERRA_TEAM'],
    default: 'TERRA_MEMBER'
  })
  role: string;

  @Prop({ 
    required: true, 
    enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED'],
    default: 'ACTIVE'
  })
  status: string;

  @Prop()
  lastLoginAt: Date;

  @Prop()
  emailVerified: boolean;

  @Prop()
  twoFactorEnabled: boolean;

  @Prop()
  twoFactorSecret: string;

  @Prop({ default: false })
  mustChangePassword: boolean;

  @Prop()
  tempPasswordExpiresAt?: Date;

  @Prop()
  createdAt: Date;

  @Prop()
  updatedAt: Date;

  @Prop({ type: [String], default: [] })
  tags?: string[];

  @Prop()
  notes?: string;

  @Prop({ type: Types.ObjectId, ref: 'User', index: true })
  createdBy?: Types.ObjectId;
}

export const UserSchema = SchemaFactory.createForClass(User);
