import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../../models/User.js';
import { Organization } from '../../models/Organization.js';
import { Facility } from '../../models/Facility.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.js';
import { authenticate } from '../../middleware/auth.js';
import { userDTO } from '../../utils/dto.js';
import { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken, refreshCookieOptions } from '../../utils/tokens.js';
import { env } from '../../config/env.js';

export const authRouter = Router();

const loginSchema = z.object({ body: z.object({ identifier: z.string().min(1), password: z.string().min(1) }) });

async function userLots(user) {
  if (user.role === 'SUPER_ADMIN') return [];
  if (user.role === 'PARKING_OWNER') {
    return Facility.find({ organizationId: user.organizationId }).sort({ name: 1 });
  }
  return Facility.find({ _id: { $in: user.assignedFacilityIds || [] } }).sort({ name: 1 });
}

async function buildUserDTO(user) {
  const [org, lots] = await Promise.all([
    user.organizationId ? Organization.findById(user.organizationId) : null,
    userLots(user),
  ]);
  return userDTO(user, org, lots);
}

function setRefreshCookie(res, token) {
  res.cookie('refreshToken', token, refreshCookieOptions());
}
function clearRefreshCookie(res) {
  res.clearCookie('refreshToken', { ...refreshCookieOptions(), maxAge: 0 });
}

authRouter.post('/auth/login', validate(loginSchema), asyncHandler(async (req, res) => {
  const { identifier, password } = req.body;
  const id = String(identifier).trim().toLowerCase();
  const user = await User.findOne({
    $or: [{ email: id }, { phone: identifier.trim() }],
  }).select('+passwordHash +refreshTokenHash +refreshTokenExpiresAt');
  if (!user) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
  if (user.status !== 'ACTIVE') throw new ApiError(403, 'ACCOUNT_DISABLED', 'Account disabled');

  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  user.refreshTokenHash = hashToken(refreshToken);
  user.refreshTokenExpiresAt = new Date(Date.now() + env.jwtRefreshExpiresInDays * 24 * 60 * 60 * 1000);
  user.lastLoginAt = new Date();
  await user.save();

  setRefreshCookie(res, refreshToken);
  res.json({ accessToken, expiresIn: 900, user: await buildUserDTO(user) });
}));

authRouter.post('/auth/refresh', asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (!token) throw new ApiError(401, 'UNAUTHENTICATED', 'No session');
  let payload;
  try {
    payload = verifyRefreshToken(token);
  } catch {
    clearRefreshCookie(res);
    throw new ApiError(401, 'SESSION_EXPIRED', 'Session expired');
  }
  const user = await User.findById(payload.sub).select('+refreshTokenHash +refreshTokenExpiresAt');
  if (!user || user.status !== 'ACTIVE') {
    clearRefreshCookie(res);
    throw new ApiError(401, 'UNAUTHENTICATED', 'No session');
  }
  if (!user.refreshTokenHash || user.refreshTokenHash !== hashToken(token)) {
    clearRefreshCookie(res);
    throw new ApiError(401, 'SESSION_EXPIRED', 'Session expired');
  }
  if (user.refreshTokenExpiresAt && user.refreshTokenExpiresAt < new Date()) {
    clearRefreshCookie(res);
    throw new ApiError(401, 'SESSION_EXPIRED', 'Session expired');
  }
  const accessToken = signAccessToken(user);
  // rotate refresh token
  const newRefresh = signRefreshToken(user);
  user.refreshTokenHash = hashToken(newRefresh);
  user.refreshTokenExpiresAt = new Date(Date.now() + env.jwtRefreshExpiresInDays * 24 * 60 * 60 * 1000);
  await user.save();
  setRefreshCookie(res, newRefresh);
  res.json({ accessToken, expiresIn: 900 });
}));

authRouter.post('/auth/logout', asyncHandler(async (req, res) => {
  const token = req.cookies?.refreshToken;
  if (token) {
    try {
      const payload = verifyRefreshToken(token);
      await User.findByIdAndUpdate(payload.sub, { $unset: { refreshTokenHash: 1, refreshTokenExpiresAt: 1 } });
    } catch { /* ignore */ }
  }
  clearRefreshCookie(res);
  res.status(204).send();
}));

authRouter.get('/me', authenticate, asyncHandler(async (req, res) => {
  res.json(await buildUserDTO(req.user));
}));

authRouter.get('/auth/providers', (_req, res) => {
  res.json({ social: [{ id: 'google', label: 'Google', enabled: false }, { id: 'apple', label: 'Apple', enabled: false }], passwordReset: false });
});

authRouter.post('/auth/forgot-password', (_req, res) => {
  res.status(202).json({ ok: true });
});
