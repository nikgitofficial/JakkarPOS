import { AppError } from './errors';
import type { Principal } from './types';

/** The sub-admin whose catalog / customers / tax settings this caller works with. A van user not yet linked to one gets a clear 409. */
export const ownerOf = (u: Principal): string => {
  if (!u.ownerId) throw new AppError(409, 'NO_OWNER', 'Your account is not linked to a sub-admin yet.');
  return u.ownerId;
};
