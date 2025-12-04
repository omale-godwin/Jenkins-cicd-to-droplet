# Workspace Operations Implementation

This document outlines the implementation of core workspace webhook operations for the Terra Backend system.

## Overview

The workspace operations have been implemented across multiple layers:
- **Database Schema**: MongoDB schema for workspace data
- **Service Layer**: Business logic for all workspace operations
- **Webhook Controller**: REST API endpoints for webhook operations
- **GraphQL Layer**: GraphQL resolvers, inputs, and models

## Core Operations (12)

### 1. createAssignedWorkspaceWithHead
- **Purpose**: Create a workspace with a designated head
- **Input**: Name, description, organization unit ID, head ID, optional members
- **Output**: Created workspace with head assigned
- **Webhook**: `POST /webhook/workspace-service` with `operation: "createAssignedWorkspaceWithHead"`

### 2. createUnassignedWorkspace
- **Purpose**: Create a workspace without a head (to be assigned later)
- **Input**: Name, description, organization unit ID
- **Output**: Created workspace in PROVISIONING status
- **Webhook**: `POST /webhook/workspace-service` with `operation: "createUnassignedWorkspace"`

### 3. getWorkspaceProvisioningStatus
- **Purpose**: Check the provisioning status of a workspace
- **Input**: Workspace ID
- **Output**: Status, error message (if any), provisioned date
- **Webhook**: `POST /webhook/workspace-service` with `operation: "getWorkspaceProvisioningStatus"`

### 4. completeWorkspaceProvisioning
- **Purpose**: Mark workspace as provisioned with dashboard URL
- **Input**: Workspace ID, dashboard URL
- **Output**: Updated workspace with ACTIVE status
- **Webhook**: `POST /webhook/workspace-service` with `operation: "completeWorkspaceProvisioning"`

### 5. workspaces (list with filters/pagination)
- **Purpose**: List workspaces with filtering and pagination
- **Input**: Optional filters (organization unit, status, head ID, search), pagination
- **Output**: List of workspaces with total count
- **Webhook**: `POST /webhook/workspace-service` with `operation: "workspaces"`

### 6. workspace (details by workspaceId)
- **Purpose**: Get detailed workspace information
- **Input**: Workspace ID
- **Output**: Complete workspace details including members and history
- **Webhook**: `POST /webhook/workspace-service` with `operation: "workspace"`

### 7. workspaceDashboardUrl
- **Purpose**: Get workspace dashboard URL
- **Input**: Workspace ID
- **Output**: Dashboard URL
- **Webhook**: `POST /webhook/workspace-service` with `operation: "workspaceDashboardUrl"`

### 8. addMembersToWorkspace
- **Purpose**: Add multiple members to a workspace
- **Input**: Workspace ID, array of members with roles and permissions
- **Output**: Success confirmation
- **Webhook**: `POST /webhook/workspace-service` with `operation: "addMembersToWorkspace"`

### 9. removeMemberFromWorkspace (with head protection)
- **Purpose**: Remove a member from workspace (cannot remove head)
- **Input**: Workspace ID, user ID
- **Output**: Success confirmation
- **Webhook**: `POST /webhook/workspace-service` with `operation: "removeMemberFromWorkspace"`

### 10. updateMemberRole (with head protection)
- **Purpose**: Update member role and permissions (cannot change head role)
- **Input**: Workspace ID, user ID, new role, permissions
- **Output**: Success confirmation
- **Webhook**: `POST /webhook/workspace-service` with `operation: "updateMemberRole"`

### 11. revokeMemberAccess (with head protection)
- **Purpose**: Revoke member access to workspace (cannot revoke head access)
- **Input**: Workspace ID, user ID
- **Output**: Success confirmation
- **Webhook**: `POST /webhook/workspace-service` with `operation: "revokeMemberAccess"`

### 12. cascadeWorkspaceHeadUpdate (triggered by org head replacement)
- **Purpose**: Update workspace head when organization head changes
- **Input**: Old head ID, new head ID, organization unit ID, reason
- **Output**: Success confirmation
- **Webhook**: `POST /webhook/workspace-service` with `operation: "cascadeWorkspaceHeadUpdate"`

## Optional Operations (7)

### 13. checkOrganizationWorkspaceLink
- **Purpose**: Check if organization unit has workspaces
- **Input**: Organization unit ID
- **Output**: Boolean flag and workspace count

### 14. workspaceHeadHistory
- **Purpose**: Get workspace head assignment history
- **Input**: Workspace ID
- **Output**: Array of head history records

### 15. updateWorkspaceRestrictions
- **Purpose**: Update workspace access restrictions
- **Input**: Workspace ID, restrictions object
- **Output**: Updated workspace

### 16. updateWorkspaceDescription
- **Purpose**: Update workspace description
- **Input**: Workspace ID, new description
- **Output**: Updated workspace

### 17. toggleDefaultAccessWorkspace
- **Purpose**: Enable/disable default access for workspace
- **Input**: Workspace ID, enabled flag
- **Output**: Updated workspace

### 18. deleteWorkspace
- **Purpose**: Delete a workspace
- **Input**: Workspace ID
- **Output**: Success confirmation

### 19. getWorkspacesByStatus
- **Purpose**: Get all workspaces by status
- **Input**: Status string
- **Output**: Array of workspaces

## Data Model

### Workspace Schema
```typescript
{
  name: string;
  description?: string;
  organizationUnitId: string;
  headId: string;
  status: 'PROVISIONING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  members: WorkspaceMember[];
  headHistory: WorkspaceHeadHistory[];
  restrictions: WorkspaceRestrictions;
  defaultAccessEnabled: boolean;
  dashboardUrl?: string;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy?: string;
  provisionedAt?: Date;
  provisioningError?: string;
}
```

### WorkspaceMember
```typescript
{
  userId: string;
  role: 'HEAD' | 'ADMIN' | 'MEMBER' | 'VIEWER';
  permissions: {
    canManageMembers: boolean;
    canManageSettings: boolean;
    canAccessReports: boolean;
    canManageTasks: boolean;
  };
  joinedAt: Date;
  addedBy: string;
}
```

### WorkspaceRestrictions
```typescript
{
  allowExternalAccess: boolean;
  requireApprovalForNewMembers: boolean;
  maxMembers: number;
  allowedDomains: string[];
}
```

## Authentication & Authorization

All webhook operations require:
- Valid JWT token in Authorization header
- User role must be 'ADMIN'
- User ID is extracted from token and used for audit trails

## Error Handling

- **400 Bad Request**: Invalid operation or missing required fields
- **401 Unauthorized**: Invalid or missing JWT token
- **403 Forbidden**: Attempting to modify head without proper authorization
- **404 Not Found**: Workspace or organization unit not found
- **500 Internal Server Error**: Unexpected server errors

## Usage Examples

### Create Assigned Workspace
```bash
curl -X POST http://localhost:3000/webhook/workspace-service \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "operation": "createAssignedWorkspaceWithHead",
    "variables": {
      "input": {
        "name": "Development Team",
        "description": "Main development workspace",
        "organizationUnitId": "64a1b2c3d4e5f6789abcdef0",
        "headId": "user123",
        "members": [
          {
            "userId": "user456",
            "role": "ADMIN",
            "canManageMembers": true,
            "canManageSettings": false
          }
        ]
      }
    }
  }'
```

### List Workspaces
```bash
curl -X POST http://localhost:3000/webhook/workspace-service \
  -H "Authorization: Bearer <jwt-token>" \
  -H "Content-Type: application/json" \
  -d '{
    "operation": "workspaces",
    "variables": {
      "input": {
        "organizationUnitId": "64a1b2c3d4e5f6789abcdef0",
        "status": "ACTIVE",
        "limit": 10,
        "offset": 0
      }
    }
  }'
```

## GraphQL Integration

All operations are also available via GraphQL:
- Endpoint: `/graphql`
- Playground: `/graphql` (in development)
- All mutations and queries follow standard GraphQL patterns

## Files Created/Modified

### New Files:
- `apps/client-service/src/app/db/schemas/workspace.schema.ts`
- `apps/client-service/src/app/services/workspace.service.ts`
- `apps/client-service/src/app/controller/workspace-webhook.controller.ts`
- `apps/client-service/src/app/graphql/inputs/create-workspace.input.ts`
- `apps/client-service/src/app/graphql/models/workspace.model.ts`
- `apps/client-service/src/app/graphql/resolvers/workspace.resolver.ts`

### Modified Files:
- `apps/client-service/src/app/db/schemas/index.ts`
- `apps/client-service/src/app/services/index.ts`
- `apps/client-service/src/app/controller/index.ts`
- `apps/client-service/src/app/graphql/resolvers/index.ts`

## Next Steps

1. **Testing**: Create unit tests for all service methods
2. **Integration Testing**: Test webhook endpoints with real data
3. **Documentation**: Add OpenAPI/Swagger documentation
4. **Monitoring**: Add logging and metrics for workspace operations
5. **Performance**: Optimize database queries and add caching if needed
