import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Notification, NotificationDocument } from '../schemas/notification.schema';
import { NotificationResponse, NotificationItem } from '../shared/interfaces/auth.interfaces';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @InjectModel(Notification.name) private notificationModel: Model<NotificationDocument>,
  ) {}

  async getNotifications(userId: string, limit: number = 50): Promise<NotificationResponse> {
    try {
      const notifications = await this.notificationModel
        .find({ userId })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

      const unreadCount = await this.notificationModel.countDocuments({
        userId,
        read: false,
      });

      const notificationItems: NotificationItem[] = notifications.map(notification => ({
        id: notification._id.toString(),
        title: notification.title,
        message: notification.message,
        type: notification.type,
        read: notification.read,
        createdAt: notification.createdAt,
      }));

      return {
        notifications: notificationItems,
        unreadCount,
      };
    } catch (error) {
      this.logger.error('Get notifications failed', error);
      return {
        notifications: [],
        unreadCount: 0,
      };
    }
  }

  async markAsRead(notificationId: string, userId: string): Promise<boolean> {
    try {
      await this.notificationModel.findOneAndUpdate(
        { _id: notificationId, userId },
        { 
          read: true,
          readAt: new Date(),
        }
      );
      return true;
    } catch (error) {
      this.logger.error('Mark notification as read failed', error);
      return false;
    }
  }

  async createNotification(
    userId: string,
    title: string,
    message: string,
    type: string,
    metadata?: Record<string, any>
  ): Promise<void> {
    try {
      await this.notificationModel.create({
        userId,
        title,
        message,
        type,
        metadata,
      });
    } catch (error) {
      this.logger.error('Create notification failed', error);
    }
  }
}
