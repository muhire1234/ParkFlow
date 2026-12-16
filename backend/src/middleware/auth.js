import { ApiError } from '../utils/ApiError.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { User } from '../models/User.js';

export async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new ApiError(401, 'SESSION_EXPIRED', 'Session expired');
    }
    const user = await User.findById(payload.sub);
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
    if (user.status !== 'ACTIVE') throw new ApiError(403, 'ACCOUNT_DISABLED', 'Account disabled');
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(...perms) {
  return (req, _res, next) => {
    const user = req.user;
    if (!user) return next(new ApiError(401, 'UNAUTHENTICATED', 'Authentication required'));
    const ok = perms.every((p) => user.permissions.includes(p));
    if (!ok) return next(new ApiError(403, 'FORBIDDEN', 'Forbidden'));
    next();
  };
}

export function scopeFacility(req, facilityId) {
  const user = req.user;
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Authentication required');
  if (user.role === 'SUPER_ADMIN') return true;
  if (user.role === 'PARKING_OWNER') return true; // owner scoped by org in queries; refine later
  const allowed = (user.assignedFacilityIds || []).map(String);
  if (!allowed.includes(String(facilityId))) throw new ApiError(403, 'FORBIDDEN', 'Forbidden');
  return true;
}
