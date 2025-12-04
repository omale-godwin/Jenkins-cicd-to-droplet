import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { GqlExecutionContext } from '@nestjs/graphql';

@Injectable()
export class RolesGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const ctx = GqlExecutionContext.create(context);
    const req = ctx.getContext().req;
    const handler = ctx.getHandler() as any;
    const handlerClass = ctx.getClass() as any;
    const requiredRoles: string[] = handler?.roles || handlerClass?.roles || [];
    const user = req.user;
    if (!requiredRoles.length) return true;
    if (!user || !requiredRoles.includes(user.role)) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return true;
  }
}

