import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { RabbitService } from '../../services/rabbit.service.ts'; 

@Resolver()
export class MessageResolver {
  constructor(private readonly rabbitService: RabbitService) {}

  @Mutation(() => String)
  async sendHello(@Args('message') message: string): Promise<string> {
    try {
      const response = await this.rabbitService.sendMessage('hello_message', {
        content: message,
        from: 'graphql',
        timestamp: new Date().toISOString(),
      });
      
      return `✅ Message sent successfully! Response: ${JSON.stringify(response)}`;
    } catch (error) {
      return `❌ Failed to send message: ${error.message}`;
    }
  }

  @Mutation(() => String)
  async emitHello(@Args('message') message: string): Promise<string> {
    try {
      await this.rabbitService.emitEvent('hello_event', {
        content: message,
        from: 'graphql', 
        timestamp: new Date().toISOString(),
      });
      
      return `✅ Event emitted successfully: ${message}`;
    } catch (error) {
      return `❌ Failed to emit event: ${error.message}`;
    }
  }

  @Query(() => String)
  async rabbitHealth(): Promise<string> {
    try {
      const testResult = await this.rabbitService.testConnection();
      if (testResult.connected) {
        return `✅ RabbitMQ is connected and healthy: ${JSON.stringify(testResult.response)} (Note: Queue metrics monitoring for Ready/Unacked/Total not implemented yet)`;
      } else {
        return `❌ RabbitMQ connection failed: ${testResult.error}`;
      }
    } catch (error) {
      return `❌ RabbitMQ health check failed: ${error.message}`;
    }
  }
}