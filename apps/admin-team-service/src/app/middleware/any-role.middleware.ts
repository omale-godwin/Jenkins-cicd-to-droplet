import { Injectable, NestMiddleware } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Request, Response, NextFunction } from 'express';

@Injectable()
export class AnyRoleMiddleware implements NestMiddleware {
  constructor(private readonly jwtService: JwtService) {}

  use(req: Request & { user?: any }, res: Response, next: NextFunction) {
    const auth = req.headers['authorization'] || req.headers['Authorization'] as string | undefined;
    if (!auth || !auth.toString().startsWith('Bearer ')) {
      return next();
    }
    const token = auth.toString().slice('Bearer '.length).trim();
    try {
      const payload: any = this.jwtService.verify(token);
      const role = payload?.role || payload?.user?.role;
      const id = payload?.sub || payload?.id || payload?.userId || payload?.user?.id;
      // Attach any valid JWT; role may be undefined in some tokens
      req.user = { id, role, payload };
    } catch {
      // silently ignore invalid token to avoid breaking other endpoints
    }
    next();
  }
}
