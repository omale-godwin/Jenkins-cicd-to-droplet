import { RabbitController } from "./rabbit.controller";
import { TerraController } from "./Terra.controller";
import { MemberWebhookController } from "./member-webhook.controller";
import { MemberUploadController } from "./member-upload.controller";
import { WorkspaceWebhookController } from "./workspace-webhook.controller";

export const controllers = [TerraController, RabbitController, MemberWebhookController, MemberUploadController, WorkspaceWebhookController];
    