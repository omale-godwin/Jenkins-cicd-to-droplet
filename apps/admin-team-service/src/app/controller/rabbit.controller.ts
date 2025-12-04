import { Controller, Logger } from '@nestjs/common';
import { MessagePattern, EventPattern, Payload, Ctx, RmqContext } from '@nestjs/microservices';
import { WorkspaceService } from '../services/workspace.service';

@Controller()
export class RabbitController {
  private readonly logger = new Logger(RabbitController.name);
  private processedMessages = new Set<string>();

  constructor(private readonly workspaceService: WorkspaceService) {}

 
  @MessagePattern('hello_message')
  async handleHelloMessage(@Payload() data: any, @Ctx() context: RmqContext) {
    this.logger.log(` [RabbitController] Received hello message: ${JSON.stringify(data)}`);
    
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    const messageId = data.id || JSON.stringify(data);
    
    if (this.processedMessages.has(messageId)) {
      this.logger.warn(` [RabbitController] Potential duplicate message detected: ${messageId}`);
    } else {
      this.processedMessages.add(messageId);
    }
    
    try {
      // Return a response
      const response = {
        status: 'success',
        receivedMessage: data.content,
        processedAt: new Date().toISOString(),
        response: `Hello back! I received: "${data.content}"`
      };
      
      channel.ack(originalMsg);
      return response;
    } catch (e: any) {
      this.logger.error(`hello_message handler error: ${e?.message || e}`);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { status: 'error', message: e?.message || 'Unknown error' };
    }
  }

  @MessagePattern('workspace.syncHeadForOrgUnit')
  async syncHeadForOrgUnit(@Payload() data: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    const messageId = data.id || JSON.stringify(data);
    
    if (this.processedMessages.has(messageId)) {
      this.logger.warn(` [RabbitController] Potential duplicate message detected: ${messageId}`);
    } else {
      this.processedMessages.add(messageId);
    }
    
    try {
      const unitId = data?.unitId;
      const headId = data?.headId;
      const assignedBy = data?.assignedBy || null;
      const workspaceMongoId = data?.workspaceMongoId;
      if (!unitId || !headId) {
        channel.ack(originalMsg);
        return { success: false, error: 'unitId and headId are required' };
      }
      await this.workspaceService.syncHeadForOrgUnit(unitId, headId, assignedBy, workspaceMongoId);
      channel.ack(originalMsg);
      return { success: true };
    } catch (e: any) {
      this.logger.error(`workspace.syncHeadForOrgUnit handler error: ${e?.message || e}`);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { success: false, error: e?.message || 'Unknown error' };
    }
  }

  @EventPattern('hello_event')
  async handleHelloEvent(@Payload() data: any, @Ctx() context: RmqContext) {
    this.logger.log(` [RabbitController] Received hello event: ${JSON.stringify(data)}`);
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    const messageId = data.id || JSON.stringify(data);
    
    if (this.processedMessages.has(messageId)) {
      this.logger.warn(` [RabbitController] Potential duplicate event detected: ${messageId}`);
    } else {
      this.processedMessages.add(messageId);
    }
    
    try {
      channel.ack(originalMsg);
      // No return for events
    } catch (e: any) {
      this.logger.error(`hello_event handler error: ${e?.message || e}`);
      channel.nack(originalMsg, false, true); // Requeue on error
    }
  }

  @EventPattern('unit.events')
  async handleUnitEvents(@Payload() payload: any, @Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    const messageId = payload.id || JSON.stringify(payload);
    
    if (this.processedMessages.has(messageId)) {
      this.logger.warn(` [RabbitController] Potential duplicate event detected: ${messageId}`);
    } else {
      this.processedMessages.add(messageId);
    }
    
    try {
      const type = payload?.type;
      if (type === 'unit.headAssigned') {
        const d = payload?.data || {};
        const unitId: string | undefined = d.unitId || payload?.unitId;
        const headId: string | undefined = d.headId || payload?.headId;
        const assignedBy: string | undefined = d.assignedBy || payload?.assignedBy;
        if (unitId && headId) {
          await this.workspaceService.syncHeadForOrgUnit(unitId, headId, assignedBy || null);
        }
      }
      channel.ack(originalMsg);
    } catch (e: any) {
      this.logger.error(`unit.events handler error: ${e?.message || e}`);
      channel.nack(originalMsg, false, true); // Requeue on error
    }
  }

  // Add a health check pattern
  @MessagePattern('health_check')
  async healthCheck(@Ctx() context: RmqContext) {
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    const messageId = 'health_check_' + Date.now();
    
    if (this.processedMessages.has(messageId)) {
      this.logger.warn(` [RabbitController] Potential duplicate health check detected: ${messageId}`);
    } else {
      this.processedMessages.add(messageId);
    }
    
    try {
      const response = {
        status: 'ok',
        service: 'rabbitmq_handler',
        timestamp: new Date().toISOString()
      };
      
      channel.ack(originalMsg);
      return response;
    } catch (e: any) {
      this.logger.error(`health_check handler error: ${e?.message || e}`);
      channel.nack(originalMsg, false, true); // Requeue on error
      return { status: 'error', message: e?.message || 'Unknown error' };
    }
  }
}