export enum AuthRole {
  ADMIN = 'ADMIN',
  TERRA_MEMBER = 'TERRA_MEMBER',
  TERRA_TEAM = 'TERRA_TEAM'
}

export enum AuthStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED'
}

export enum EmailType {
  PASSWORD_RESET = 'password-reset',
  CREDENTIALS = 'credentials',
  WELCOME = 'welcome',
  NOTIFICATION = 'notification'
}

export enum EmailStatus {
  PENDING = 'pending',
  SENT = 'sent',
  DELIVERED = 'delivered',
  FAILED = 'failed'
}

export enum NotificationType {
  MEMBER_CREATED = 'member.created',
  MEMBER_UPDATED = 'member.updated',
  ORG_CREATED = 'org.created',
  WORKSPACE_CREATED = 'workspace.created',
  SYSTEM_ALERT = 'system.alert'
}
