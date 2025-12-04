import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type ProductDocument = Product & Document & {
  createdAt: Date;
  updatedAt: Date;
};

@Schema({ timestamps: true })
export class Product {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true, lowercase: true, index: true, unique: true })
  normalizedName: string; // name in lowercase used for uniqueness

  @Prop({ trim: true })
  description?: string;

  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  addedBy: Types.ObjectId; // admin userId from auth-service
}

export const ProductSchema = SchemaFactory.createForClass(Product);

// Before save, ensure normalizedName is set from name
ProductSchema.pre('validate', function(next) {
  // @ts-ignore
  if (this.name) {
    // @ts-ignore
    this.normalizedName = String(this.name).trim().toLowerCase();
  }
  next();
});
