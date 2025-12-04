import { Injectable, Logger } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { WebhookPayload } from '../shared/interfaces/auth.interfaces';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);

  constructor(
    @Inject('RABBITMQ_SERVICE') private rabbitClient: ClientProxy,
  ) {}

  async sendPasswordResetWebhook(userId: string, user: any, triggeredBy: any): Promise<void> {
    try {
      const webhookPayload: WebhookPayload = {
        type: 'password.reset',
        id: this.generateEventId(),
        occurredAt: new Date().toISOString(),
        userId,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        },
        triggeredBy: {
          adminId: triggeredBy.id,
          role: triggeredBy.role,
        },
        source: 'auth-service',
        idempotencyKey: `password.reset:${userId}:${Date.now()}`,
        metadata: {
          eventType: 'password_reset',
          timestamp: new Date().toISOString(),
        },
      };

      await this.rabbitClient.emit('webhook.client-members', webhookPayload);
      this.logger.log(`Password reset webhook sent for user ${userId}`);
    } catch (error) {
      this.logger.error('Failed to send password reset webhook', error);
    }
  }

  async sendCredentialsWebhook(userId: string, user: any, triggeredBy: any): Promise<void> {
    try {
      const webhookPayload: WebhookPayload = {
        type: 'credentials.sent',
        id: this.generateEventId(),
        occurredAt: new Date().toISOString(),
        userId,
        user: {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        },
        triggeredBy: {
          adminId: triggeredBy.id,
          role: triggeredBy.role,
        },
        source: 'auth-service',
        idempotencyKey: `credentials.sent:${userId}:${Date.now()}`,
        metadata: {
          eventType: 'credentials_sent',
          timestamp: new Date().toISOString(),
        },
      };

      await this.rabbitClient.emit('webhook.client-members', webhookPayload);
      this.logger.log(`Credentials webhook sent for user ${userId}`);
    } catch (error) {
      this.logger.error('Failed to send credentials webhook', error);
    }
  }

  private generateEventId(): string {
    return `evt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
