export interface LoginInput {
  email: string;
  password: string;
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
}

export interface CreateUserInput {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  role: string;
}

export interface UpdateUserInput {
  firstName?: string;
  lastName?: string;
  role?: string;
  status?: string;
}

export interface LoginResponse {
  success: boolean;
  token?: string;
  user?: UserResponse;
  expiresAt?: Date;
  error?: string;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  error?: string;
}

export interface UserResponse {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  image?: string;
  role: string;
  status: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface TokenValidationResponse {
  valid: boolean;
  user?: UserResponse;
  expiresAt?: Date;
  error?: string;
}

export interface NotificationResponse {
  notifications: NotificationItem[];
  unreadCount: number;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  createdAt: Date;
}

export interface GlobalSearchResponse {
  members: SearchMember[];
  organizations: SearchOrganization[];
  totalCount: number;
}

export interface SearchMember {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface SearchOrganization {
  id: string;
  name: string;
  headName: string;
}

export interface EmailData {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export enum EmailType {
  PASSWORD_RESET = 'PASSWORD_RESET',
  CREDENTIALS = 'CREDENTIALS',
  WELCOME = 'WELCOME',
  NOTIFICATION = 'NOTIFICATION'
}

export interface WebhookPayload {
  type: string;
  id: string;
  occurredAt: string;
  userId: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
  };
  triggeredBy: {
    adminId: string;
    role: string;
  };
  source: string;
  idempotencyKey: string;
  metadata?: Record<string, any>;
}
