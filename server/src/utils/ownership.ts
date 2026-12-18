/**
 * utils/ownership.ts — Reusable resource-level authorization helpers.
 *
 * Design decision: Role checks (RBAC) only answer "is this user a client?".
 * Ownership checks answer "does THIS client own THAT project/profile?".
 * Because ownership requires comparing IDs from a loaded database entity, these
 * helpers live here and are called from the service layer after fetching the
 * resource.
 */
import { Types } from 'mongoose';
import { JwtPayload } from '../types';
import { HttpError } from './HttpError';

export interface OwnershipOptions {
  /** Whether an admin may bypass the ownership check. Defaults to false. */
  allowAdmin?: boolean;
  /** Custom error message on 403 Forbidden. */
  message?: string;
}

/**
 * Ensures the authenticated actor owns the resource (or is an allowed admin).
 * Throws 403 Forbidden otherwise.
 */
export function assertOwnership(
  ownerId: string | Types.ObjectId,
  actor: JwtPayload,
  options: OwnershipOptions = {},
): void {
  const { allowAdmin = false, message = 'You do not have permission to access this resource' } =
    options;

  if (allowAdmin && actor.role === 'admin') {
    return;
  }

  if (ownerId.toString() !== actor.sub) {
    throw new HttpError(403, message);
  }
}

/**
 * Ensures the authenticated actor is one of the resource's participants
 * (for shared resources like contracts, milestones, or payments).
 */
export function assertParticipant(
  participantIds: ReadonlyArray<string | Types.ObjectId>,
  actor: JwtPayload,
  options: OwnershipOptions = {},
): void {
  const { allowAdmin = false, message = 'You are not a participant in this resource' } = options;

  if (allowAdmin && actor.role === 'admin') {
    return;
  }

  const isParticipant = participantIds.some((id) => id.toString() === actor.sub);
  if (!isParticipant) {
    throw new HttpError(403, message);
  }
}
