import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';

export type AuthedRequest = Request & { userId: number };

// The guard from Nest's authentication docs: read the bearer token and let
// @nestjs/jwt check it (HS256, signature and exp) on every request. Only the
// app_mix controller uses it.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    if (type !== 'Bearer' || !token) throw new UnauthorizedException();
    let payload: { sub?: string; exp?: number };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new UnauthorizedException();
    }
    const userId = Number(payload.sub);
    if (typeof payload.exp !== 'number' || !Number.isInteger(userId)) throw new UnauthorizedException();
    request.userId = userId;
    return true;
  }
}
