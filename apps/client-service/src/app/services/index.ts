import { RabbitService } from "./rabbit.service.ts";
import { MembersService } from "./members.service";
import { OrganizationUnitService } from "./organization-unit.service";
import { WorkspaceService } from "./workspace.service";
import { AuthRpcService } from "./auth-rpc.service";

export const services = [RabbitService, AuthRpcService, MembersService, OrganizationUnitService, WorkspaceService];
