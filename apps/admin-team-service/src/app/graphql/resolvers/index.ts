import { AuthorsResolver } from "./authors.resolver";
import { MessageResolver } from "./rabbitmq.resolver";
import { MembersResolver } from "./members.resolver";


const resolvers = [AuthorsResolver, MessageResolver, MembersResolver]

export default resolvers;