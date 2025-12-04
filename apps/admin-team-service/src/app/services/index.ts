import { RabbitService } from "./rabbit.service.ts";
import { MembersService } from "./members.service";
import { WorkspaceService } from "./workspace.service";
import { ProductsService } from "./products.service";
import { GroupProductsService } from "./group-products.service";

export const services = [RabbitService, MembersService, WorkspaceService, ProductsService, GroupProductsService]
