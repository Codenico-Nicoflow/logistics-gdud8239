import { SetMetadata } from '@nestjs/common';
import type { Domain } from '../domain-access';

export const REQUIRE_DOMAIN_KEY = 'requireDomain';

/**
 * Refuses a route, or a whole controller, to a logistics user who was not given that world. Meant to sit next to
 * `@Roles`/`@RequirePermission`, which still decide the role; this only narrows a logistics user to their worlds.
 */
export const RequireDomain = (domain: Domain): MethodDecorator & ClassDecorator => SetMetadata(REQUIRE_DOMAIN_KEY, domain);
