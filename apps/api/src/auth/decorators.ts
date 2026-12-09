import { SetMetadata } from '@nestjs/common';
import type { Role } from '@sc/schemas';

export const PUBLIC = 'sc:public';
export const NO_TENANT = 'sc:no-tenant';
export const ROLES = 'sc:roles';
export const PLATFORM_OWNER = 'sc:platform-owner';

/** No sign-in needed. */
export const Public = () => SetMetadata(PUBLIC, true);
/** Signed in, but not acting inside one university (no X-University-Id header). */
export const NoTenant = () => SetMetadata(NO_TENANT, true);
/** Needs one of these roles in the university named by X-University-Id. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
/** Only Platform Owners. */
export const PlatformOwnerOnly = () => SetMetadata(PLATFORM_OWNER, true);

export const NOT_PERSONAL = 'sc:not-personal';
/** Routes that reach other people (members, sign-in settings): refused in a personal study space, which stays private. */
export const NotInPersonalSpace = () => SetMetadata(NOT_PERSONAL, true);
