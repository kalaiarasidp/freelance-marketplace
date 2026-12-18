/**
 * Shared TypeScript types used across server modules.
 *
 * We keep domain types here (not in individual module files) so any module
 * can import them without creating circular dependencies.
 */

/** Roles that exist in the system. */
export type Role = 'client' | 'freelancer' | 'admin';

/**
 * The payload embedded in every JWT.
 * Keep it small — JWTs are sent on every request.
 */
export interface JwtPayload {
  sub: string;   // MongoDB user _id as string
  role: Role;
  iat?: number;
  exp?: number;
}

/** Standard API response envelope. */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
}

/** Paise helper — integer cents (Indian sub-unit). Never use floats for money. */
export type Paise = number;
