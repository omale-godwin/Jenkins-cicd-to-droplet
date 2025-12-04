import * as nodemailer from 'nodemailer';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailData, EmailType } from '../shared/interfaces/auth.interfaces';
import { EmailLog, EmailLogDocument } from '../schemas/email-log.schema';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter: nodemailer.Transporter;
  private configured = false;

  constructor(
    private configService: ConfigService,
    @InjectModel(EmailLog.name) private emailLogModel: Model<EmailLogDocument>,
  ) {
    const host = this.configService.get<string>('SMTP_HOST', 'smtp.gmail.com');
    const portRaw = this.configService.get<string>('SMTP_PORT' as any, '587');
    const port = Number(portRaw) || 587;
    // If using port 465, enforce secure SMTP
    const secure = port === 465;
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASS');

    this.configured = !!(host && port && user && pass);

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    // Try verifying transporter on startup; log helpful guidance if it fails
    this.transporter.verify()
      .then(() => {
        this.logger.log(`SMTP connected: ${host}:${port} (secure=${secure})`);
      })
      .catch((err) => {
        this.logger.error('SMTP transporter verification failed. Check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and provider-specific requirements (e.g., app password, allow less secure apps).', err);
      });
  }

  async sendPasswordResetEmail(email: string, token: string, firstName: string, userId: string): Promise<void> {
    const frontend = this.configService.get<string>('FRONTEND_URL') || '';
    const resetLink = frontend
      ? `${frontend.replace(/\/$/, '')}/reset-password?token=${token}`
      : `https://example.com/reset-password?token=${token}`;
    
    const emailData: EmailData = {
      to: email,
      subject: 'Reset Your Terra Password',
      html: this.getPasswordResetHtml(firstName, resetLink),
      text: this.getPasswordResetText(firstName, resetLink),
    };

    await this.sendEmail(emailData, EmailType.PASSWORD_RESET, userId);
  }

  async sendCredentialsEmail(email: string, password: string, firstName: string, userId: string): Promise<void> {
    const frontend = this.configService.get<string>('FRONTEND_URL') || '';
    const loginUrl = frontend
      ? `${frontend.replace(/\/$/, '')}/login`
      : 'https://example.com/login';
    
    const emailData: EmailData = {
      to: email,
      subject: 'Your Terra Account Credentials',
      html: this.getCredentialsHtml(firstName, email, password, loginUrl),
      text: this.getCredentialsText(firstName, email, password, loginUrl),
    };

    await this.sendEmail(emailData, EmailType.CREDENTIALS, userId);
  }

  private async sendEmail(emailData: EmailData, type: EmailType, userId: string): Promise<void> {
    const correlationId = this.generateCorrelationId();
    
    try {
      if (!this.configured) {
        throw new Error('SMTP not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS.');
      }
      const emailLog = new this.emailLogModel({
        userId,
        type,
        status: 'pending',
        recipient: emailData.to,
        subject: emailData.subject,
        correlationId,
      });
      await emailLog.save();

      const mailOptions = {
        from: this.configService.get('EMAIL_FROM', 'noreply@terra.com'),
        to: emailData.to,
        subject: emailData.subject,
        html: emailData.html,
        text: emailData.text,
      };

      const result = await this.transporter.sendMail(mailOptions);
      
      await this.emailLogModel.findByIdAndUpdate(emailLog._id, {
        status: 'sent',
        sentAt: new Date(),
        metadata: { messageId: result.messageId },
      });

      this.logger.log(`Email sent successfully: ${type} to ${emailData.to}`);
    } catch (error) {
      await this.emailLogModel.findOneAndUpdate(
        { correlationId },
        {
          status: 'failed',
          error: error.message,
        }
      );
      
      this.logger.error(`Failed to send email: ${type} to ${emailData.to}`, error);
      throw error;
    }
  }

  private getPasswordResetHtml(firstName: string, resetLink: string): string {
    return `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Password Reset Request</h2>
        <p>Hello ${firstName},</p>
        <p>You requested to reset your password. Click the button below to reset it:</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${resetLink}" 
             style="background-color: #007bff; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
            Reset Password
          </a>
        </div>
        <p>Or copy and paste this link in your browser:</p>
        <p style="word-break: break-all; color: #666;">${resetLink}</p>
        <p><strong>This link expires in 1 hour.</strong></p>
        <p>If you didn't request this password reset, please ignore this email.</p>
        <hr style="margin: 30px 0; border: none; border-top: 1px solid #eee;">
        <p style="color: #666; font-size: 12px;">This email was sent from Terra Backend System</p>
      </div>
    `;
  }

  private getPasswordResetText(firstName: string, resetLink: string): string {
    return `
      Password Reset Request
      
      Hello ${firstName},
      
      You requested to reset your password. Click the link below to reset it:
      ${resetLink}
      
      This link expires in 1 hour.
      
      If you didn't request this password reset, please ignore this email.
    `;
  }

  private getCredentialsHtml(firstName: string, email: string, password: string, loginUrl: string): string {
    return `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #333;">Welcome to Terra!</h2>
        <p>Hello ${firstName},</p>
        <p>Your account has been created. Here are your login credentials:</p>
        <div style="background-color: #f8f9fa; padding: 20px; border-radius: 4px; margin: 20px 0;">
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Password:</strong> ${password}</p>
        </div>
        <p>Please log in and change your password for security.</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${loginUrl}" 
             style="background-color: #007bff; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; display: inline-block;">
            Login to Terra
          </a>
        </div>
        <p><strong>Security Note:</strong> Please change your password after first login.</p>
      </div>
    `;
  }

  private getCredentialsText(firstName: string, email: string, password: string, loginUrl: string): string {
    return `
      Welcome to Terra!
      
      Hello ${firstName},
      
      Your account has been created. Here are your login credentials:
      
      Email: ${email}
      Password: ${password}
      
      Please log in and change your password for security.
      Login URL: ${loginUrl}
      
      Security Note: Please change your password after first login.
    `;
  }

  private generateCorrelationId(): string {
    return `email_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
