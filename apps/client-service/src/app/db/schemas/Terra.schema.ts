import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

export type SMSDetailsDocument = TerraController & Document;

@Schema() 
export class TerraController {

  
}

export const TerraDetailsSchema = SchemaFactory.createForClass(TerraController);
