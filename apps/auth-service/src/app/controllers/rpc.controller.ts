import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, Ctx, RmqContext } from '@nestjs/microservices';
import { AuthService } from '../services/auth.service';

@Controller()
export class RpcController {
  constructor(private readonly authService: AuthService) {}

  @MessagePattern('auth.createUser')
  async createUser(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.createUser message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcCreateUser(data);
      channel.ack(originalMsg);
      console.log('Processed auth.createUser, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.createUser:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process createUser request' };
    }
  }

  @MessagePattern('auth.sendCredentials')
  async sendCredentials(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.sendCredentials message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcSendCredentials(data);
      channel.ack(originalMsg);
      console.log('Processed auth.sendCredentials, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.sendCredentials:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process sendCredentials request' };
    }
  }

  @MessagePattern('auth.listUsers')
  async listUsers(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.listUsers message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcListUsers(data);
      channel.ack(originalMsg);
      console.log('Processed auth.listUsers, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.listUsers:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process listUsers request' };
    }
  }

  @MessagePattern('auth.getUserById')
  async getUserById(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.getUserById message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcGetUserById(data);
      channel.ack(originalMsg);
      console.log('Processed auth.getUserById, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.getUserById:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process getUserById request' };
    }
  }

  @MessagePattern('auth.getUsersByIds')
  async getUsersByIds(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.getUsersByIds message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcGetUsersByIds(data);
      channel.ack(originalMsg);
      console.log('Processed auth.getUsersByIds, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.getUsersByIds:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process getUsersByIds request' };
    }
  }

  @MessagePattern('auth.updateUser')
  async updateUser(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.updateUser message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcUpdateUser(data);
      channel.ack(originalMsg);
      console.log('Processed auth.updateUser, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.updateUser:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process updateUser request' };
    }
  }

  @MessagePattern('auth.deleteUser')
  async deleteUser(@Payload() data: any, @Ctx() context: RmqContext) {
    console.log('Received auth.deleteUser message:', JSON.stringify(data, null, 2));
    const channel = context.getChannelRef();
    const originalMsg = context.getMessage();
    try {
      const result = await this.authService.rpcDeleteUser(data);
      channel.ack(originalMsg);
      console.log('Processed auth.deleteUser, result:', result);
      return result;
    } catch (error) {
      console.error('Error processing auth.deleteUser:', error.message || error);
      channel.ack(originalMsg);
      return { success: false, error: error.message || 'Failed to process deleteUser request' };
    }
  }
}
