import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, Ctx, RmqContext } from '@nestjs/microservices';
import { WorkspaceService } from '../services/workspace.service';

@Controller()
export class AccessRpcController {
  constructor(private readonly workspaceService: WorkspaceService) {}

  @MessagePattern('access.canAccessProduct')
  async canAccessProduct(@Payload() data: { memberId: string; productId: string }, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    const { memberId, productId } = data || ({} as any);
    try {
      const res = await this.workspaceService.canAccessProduct({ memberId, productId });
      channel.ack(originalMsg);
      return res;
    } catch (error) {
      console.error('Error in access.canAccessProduct:', error);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: error.message };
    }
  }
}
