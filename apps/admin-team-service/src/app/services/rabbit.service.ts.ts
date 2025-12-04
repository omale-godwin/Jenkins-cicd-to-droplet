import { Injectable, Inject, Logger, OnModuleInit } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, timeout } from 'rxjs';

@Injectable()
export class RabbitService implements OnModuleInit {
  private readonly logger = new Logger(RabbitService.name);

  constructor(
    @Inject('RABBITMQ_SERVICE') private readonly rabbitClient: ClientProxy,
  ) {}

  async onModuleInit() {
    try {
      await this.rabbitClient.connect();
      this.logger.log('✅ Successfully connected to RabbitMQ');
    } catch (error) {
      this.logger.error('❌ Failed to connect to RabbitMQ', error);
    }
  }

  async sendMessage(pattern: string, data: any) {
    try {
      this.logger.log(`📤 Sending message to pattern: "${pattern}"`, data);
      
      const response = await firstValueFrom(
        this.rabbitClient.send(pattern, data)
          .pipe(timeout(5000)) // 5 second timeout
      );
      
      this.logger.log(`✅ Received response: ${JSON.stringify(response)}`);
      return response;
    } catch (error) {
      this.logger.error(`❌ Error sending message to pattern "${pattern}":`, error.message);
      throw new Error(`Failed to send message: ${error.message}`);
    }
  }

  async emitEvent(pattern: string, data: any) {
    try {
      this.logger.log(`⚡ Emitting event to pattern: "${pattern}"`, data);
      this.rabbitClient.emit(pattern, data);
      this.logger.log(`✅ Event emitted successfully to pattern: "${pattern}"`);
    } catch (error) {
      this.logger.error(`❌ Error emitting event: ${error.message}`);
      throw error;
    }
  }

  // Test method to check if service is working
  async testConnection() {
    try {
      const response = await this.sendMessage('health_check', { test: true });
      return { connected: true, response };
    } catch (error) {
      return { connected: false, error: error.message };
    }
  }
}