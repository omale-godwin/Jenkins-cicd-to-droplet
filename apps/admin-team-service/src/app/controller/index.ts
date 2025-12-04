import { RabbitController } from "./rabbit.controller";
import { TerraController } from "./Terra.controller";
import { MemberWebhookController } from "./member-webhook.controller";

export const controllers = [TerraController, RabbitController, MemberWebhookController];
    