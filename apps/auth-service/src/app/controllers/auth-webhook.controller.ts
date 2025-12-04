import { Controller, Post, Body, Headers, HttpException, HttpStatus, UsePipes, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../services/auth.service';
import { NotificationService } from '../services/notification.service';
import { SearchService } from '../services/search.service';
import { WebhookService } from '../services/webhook.service';
import { IsString, IsNotEmpty, IsOptional, validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  LoginDto,
  LogoutDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  VerifyTokenDto,
  GetAdminProfileDto,
  GetUserByIdDto,
  GetNotificationsDto,
  GlobalSearchDto,
} from './dto/webhook.dto';

export class WebhookRequest {
  @IsString()
  @IsNotEmpty()
  operation: string;
  
  @IsOptional()
  variables?: Record<string, any>;
}

@Controller('webhook')
export class AuthWebhookController {
  constructor(
    private authService: AuthService,
    private notificationService: NotificationService,
    private searchService: SearchService,
    private webhookService: WebhookService,
    private jwtService: JwtService,
  ) {}

  @Post('auth-service')
  @UsePipes(new ValidationPipe())
  async handleAuthWebhook(@Body() payload: WebhookRequest, @Headers('authorization') authorization?: string) {
    try {
      const { operation, variables = {} } = payload;

      if (!operation) {
        throw new HttpException('Operation is required', HttpStatus.BAD_REQUEST);
      }

      const allowedOperations = [
        'login', 'logout', 'forgotPassword', 'resetPassword',
        'verifyToken', 'getAdminProfile', 'getUserById',
        'getNotifications', 'globalSearch'
      ];

      if (!allowedOperations.includes(operation)) {
        throw new HttpException(`Invalid operation: ${operation}`, HttpStatus.BAD_REQUEST);
      }

      switch (operation) {
        case 'login':
          return await this.handleLogin(this.parseAndValidate(LoginDto, variables));
        
        case 'logout':
          return await this.handleLogout(this.parseAndValidate(LogoutDto, variables));
        
        case 'forgotPassword':
          return await this.handleForgotPassword(this.parseAndValidate(ForgotPasswordDto, variables));
        
        case 'resetPassword':
          return await this.handleResetPassword(this.parseAndValidate(ResetPasswordDto, variables));
        
        case 'verifyToken':
          return await this.handleVerifyToken(this.parseAndValidate(VerifyTokenDto, variables));
        
        case 'getAdminProfile':
          return await this.handleGetAdminProfile(this.parseAndValidate(GetAdminProfileDto, variables), authorization);
        
        case 'getUserById':
          return await this.handleGetUserById(this.parseAndValidate(GetUserByIdDto, variables), authorization);

        case 'getNotifications':
          return await this.handleGetNotifications(this.parseAndValidate(GetNotificationsDto, variables), authorization);
        
        case 'globalSearch':
          return await this.handleGlobalSearch(this.parseAndValidate(GlobalSearchDto, variables), authorization);
        
        default:
          throw new HttpException(`Unknown operation: ${operation}`, HttpStatus.BAD_REQUEST);
      }
    } catch (error) {
      throw new HttpException(
        error.message || 'Webhook processing failed',
        error.status || HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  private parseAndValidate<T>(cls: new () => T, data: any): T {
    const instance = plainToInstance(cls, data);
    const errors = validateSync(instance as any, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) {
      throw new HttpException(errors.map(e => Object.values(e.constraints || {})).flat().join(', '), HttpStatus.BAD_REQUEST);
    }
    return instance;
  }

  private async handleLogin(variables: LoginDto) {
    const result = await this.authService.login(
      { email: variables.email, password: variables.password },
      '127.0.0.1',
      'webhook-client'
    );
    
    if (!result.success) {
      throw new HttpException(result.error || 'Login failed', HttpStatus.UNAUTHORIZED);
    }

    return {
      success: true,
      data: {
        token: result.token,
        user: result.user,
        expiresAt: result.expiresAt,
      },
      message: 'Login successful',
    };
  }

  private async handleLogout(variables: LogoutDto) {
    const result = await this.authService.logout(variables.token);
    
    if (!result.success) {
      throw new HttpException(result.error || 'Logout failed', HttpStatus.BAD_REQUEST);
    }

    return {
      success: true,
      message: result.message,
    };
  }

  private async handleForgotPassword(variables: ForgotPasswordDto) {
    const result = await this.authService.forgotPassword(variables.email);
    
    if (result.success) {
      try {
        const user = await this.authService.getAdminProfile('current-user-id');
        if (user) {
          await this.webhookService.sendPasswordResetWebhook(
            user.id,
            user,
            { id: 'system', role: 'ADMIN' }
          );
        }
      } catch (webhookError) {
        console.error('Webhook failed:', webhookError);
      }
    }

    return {
      success: result.success,
      message: result.message,
      error: result.error,
    };
  }

  private async handleResetPassword(variables: ResetPasswordDto) {
    const result = await this.authService.resetPassword(
      variables.token,
      variables.newPassword
    );
    
    if (result.success) {
      try {
        const user = await this.authService.getAdminProfile('current-user-id');
        if (user) {
          await this.webhookService.sendPasswordResetWebhook(
            user.id,
            user,
            { id: 'system', role: 'ADMIN' }
          );
        }
      } catch (webhookError) {
        console.error('Webhook failed:', webhookError);
      }
    }

    return {
      success: result.success,
      message: result.message,
      error: result.error,
    };
  }

  private async handleVerifyToken(variables: VerifyTokenDto) {
    const result = await this.authService.verifyToken(variables.token);
    
    return {
      success: true,
      data: {
        valid: result.valid,
        user: result.user,
        expiresAt: result.expiresAt,
      },
    };
  }

  private async handleGetAdminProfile(variables: GetAdminProfileDto, authorization?: string) {
    const userIdFromToken = this.extractUserIdFromAuthHeader(authorization);
    if (!userIdFromToken) {
      throw new HttpException('Authorization required', HttpStatus.UNAUTHORIZED);
    }
    const user = await this.authService.getAdminProfile(userIdFromToken);
    
    if (!user) {
      throw new HttpException('User not found', HttpStatus.NOT_FOUND);
    }

    return {
      success: true,
      data: user,
    };
  }

  private async handleGetUserById(variables: GetUserByIdDto, authorization?: string) {
    const requesterId = this.extractUserIdFromAuthHeader(authorization);
    if (!requesterId) {
      throw new HttpException('Authorization required', HttpStatus.UNAUTHORIZED);
    }
    const result = await this.authService.rpcGetUserById({ userId: variables.userId });
    if (!result.success || !result.user) {
      throw new HttpException(result.error || 'User not found', HttpStatus.NOT_FOUND);
    }
    return {
      success: true,
      data: result.user,
    };
  }

  private async handleGetNotifications(variables: GetNotificationsDto, authorization?: string) {
    const userIdFromToken = this.extractUserIdFromAuthHeader(authorization);
    if (!userIdFromToken) {
      throw new HttpException('Authorization required', HttpStatus.UNAUTHORIZED);
    }
    const result = await this.notificationService.getNotifications(
      userIdFromToken,
      variables.limit || 50
    );
    
    return {
      success: true,
      data: result,
    };
  }

  private async handleGlobalSearch(variables: GlobalSearchDto, authorization?: string) {
    // Require a valid token even if the userId isn't directly needed
    const userIdFromToken = this.extractUserIdFromAuthHeader(authorization);
    if (!userIdFromToken) {
      throw new HttpException('Authorization required', HttpStatus.UNAUTHORIZED);
    }
    const result = await this.searchService.globalSearch(
      variables.query,
      variables.limit || 10
    );
    
    return {
      success: true,
      data: result,
    };
  }

  private extractUserIdFromAuthHeader(authorization?: string): string | null {
    if (!authorization || !authorization.startsWith('Bearer ')) return null;
    const token = authorization.substring(7);
    try {
      const decoded: any = this.jwtService.verify(token);
      return decoded?.sub || null;
    } catch {
      return null;
    }
  }
}
