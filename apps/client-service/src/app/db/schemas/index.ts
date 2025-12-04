import { TerraController, TerraDetailsSchema } from './Terra.schema';
import { OrganizationUnit, OrganizationUnitSchema } from './organization-unit.schema';
import { MemberUnitRole, MemberUnitRoleSchema } from './member-unit-role.schema';
import { Workspace, WorkspaceSchema } from './workspace.schema';

export const schemas = [
  { name: TerraController.name, schema: TerraDetailsSchema },
  { name: OrganizationUnit.name, schema: OrganizationUnitSchema },
  { name: MemberUnitRole.name, schema: MemberUnitRoleSchema },
  { name: Workspace.name, schema: WorkspaceSchema }
];
