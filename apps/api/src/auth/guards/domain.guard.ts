import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { AuthUser } from '../auth.types';
import { REQUIRE_DOMAIN_KEY } from '../decorators/domain.decorator';
import { canUseDomain, type Domain } from '../domain-access';

@Injectable()
export class DomainGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Domain | undefined>(REQUIRE_DOMAIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required) return true;

    const user = context.switchToHttp().getRequest<Request & { user?: AuthUser }>().user;
    if (!user) throw new ForbiddenException('נדרשת הזדהות');
    if (!canUseDomain(user, required)) throw new ForbiddenException('אין לך גישה לחלק הזה');
    return true;
  }
}
