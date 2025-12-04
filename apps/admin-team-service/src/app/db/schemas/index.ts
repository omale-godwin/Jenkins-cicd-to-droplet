import { TerraController, TerraDetailsSchema } from './Terra.schema';
import { Member, MemberSchema } from './Member.schema';
import { Workspace, WorkspaceSchema } from './Workspace.schema';
import { Group, GroupSchema } from './Group.schema';
import { GroupMember, GroupMemberSchema } from './GroupMember.schema';
import { Product, ProductSchema } from './Product.schema';
import { GroupProduct, GroupProductSchema } from './GroupProduct.schema';

export const schemas = [
  { name: TerraController.name, schema: TerraDetailsSchema },
  { name: Member.name, schema: MemberSchema },
  { name: Workspace.name, schema: WorkspaceSchema },
  { name: Group.name, schema: GroupSchema },
  { name: GroupMember.name, schema: GroupMemberSchema },
  { name: Product.name, schema: ProductSchema },
  { name: GroupProduct.name, schema: GroupProductSchema },
];
