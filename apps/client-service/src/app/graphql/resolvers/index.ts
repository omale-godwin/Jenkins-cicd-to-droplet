import { AuthorsResolver } from "./authors.resolver";
import { MessageResolver } from "./rabbitmq.resolver";
import { MembersResolver } from "./members.resolver";
import { OrganizationUnitResolver } from "./organization-unit.resolver";
import { WorkspaceResolver } from "./workspace.resolver";

const resolvers = [AuthorsResolver, MessageResolver, MembersResolver, OrganizationUnitResolver, WorkspaceResolver]

export default resolvers;