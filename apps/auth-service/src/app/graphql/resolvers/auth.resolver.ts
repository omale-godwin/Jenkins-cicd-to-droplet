import { Resolver, Mutation, Query, Args, Int } from '@nestjs/graphql';
import { AuthService } from '../../services/auth.service';
import { NotificationService } from '../../services/notification.service';
import { SearchService } from '../../services/search.service';
import { WebhookService } from '../../services/webhook.service';
import {
  LoginInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  LoginResponse,
  AuthResponse,
  TokenValidationResponse,
  NotificationResponse,
  GlobalSearchResponse,
  User,
} from '../../graphql/models/auth.model';

@Resolver()
export class AuthResolver {
  constructor(
    private authService: AuthService,
    private notificationService: NotificationService,
    private searchService: SearchService,
    private webhookService: WebhookService,
  ) {}

  @Mutation(() => LoginResponse)
  async login(
    @Args('input') input: LoginInput,
    @Args('ipAddress', { nullable: true }) ipAddress?: string,
    @Args('userAgent', { nullable: true }) userAgent?: string,
  ): Promise<LoginResponse> {
    return this.authService.login(input, ipAddress, userAgent);
  }

  @Mutation(() => AuthResponse)
  async logout(@Args('token') token: string): Promise<AuthResponse> {
    return this.authService.logout(token);
  }

  @Mutation(() => AuthResponse)
  async forgotPassword(@Args('input') input: ForgotPasswordInput): Promise<AuthResponse> {
    const result = await this.authService.forgotPassword(input.email);
    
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
      } catch (error) {
        console.error('Webhook failed:', error);
      }
    }
    
    return result;
  }

  @Mutation(() => AuthResponse)
  async resetPassword(@Args('input') input: ResetPasswordInput): Promise<AuthResponse> {
    const result = await this.authService.resetPassword(input.token, input.newPassword);
    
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
      } catch (error) {
        console.error('Webhook failed:', error);
      }
    }
    
    return result;
  }

  @Query(() => TokenValidationResponse)
  async verifyToken(@Args('token') token: string): Promise<TokenValidationResponse> {
    const result = await this.authService.verifyToken(token);
    return {
      valid: result.valid,
      user: result.user,
      expiresAt: result.expiresAt,
    };
  }

  @Query(() => User, { nullable: true })
  async getAdminProfile(@Args('userId') userId: string): Promise<User | null> {
    const user = await this.authService.getAdminProfile(userId);
    return user;
  }

  @Query(() => NotificationResponse)
  async getNotifications(
    @Args('userId') userId: string,
    @Args('limit', { type: () => Int, defaultValue: 50 }) limit: number,
  ): Promise<NotificationResponse> {
    return this.notificationService.getNotifications(userId, limit);
  }

  @Query(() => GlobalSearchResponse)
  async globalSearch(
    @Args('query') query: string,
    @Args('limit', { type: () => Int, defaultValue: 10 }) limit: number,
  ): Promise<GlobalSearchResponse> {
    return this.searchService.globalSearch(query, limit);
  }
}
