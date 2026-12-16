import { Router } from 'express';
import { Setting } from '../../models/Setting.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { P } from '../../utils/permissions.js';

export const settingsRouter = Router();

const defaultPolicy = { requireCustomerPhone:false, requirePhotos:false, allowPhotoException:true, longSessionMinutes:240, currency:'RWF', timezone:'Africa/Kigali', capabilities:{ socialLogin:false, notifications:false } };
const defaultMethods = [
  { method:'CASH', enabled:true, status:'ACTIVE' },
  { method:'MTN_MOMO', enabled:true, status:'SIMULATED' },
  { method:'AIRTEL_MONEY', enabled:true, status:'SIMULATED' },
  { method:'CARD', enabled:false, status:'DISABLED' },
  { method:'BANK', enabled:false, status:'DISABLED' },
];

settingsRouter.get('/settings/policy', authenticate, asyncHandler(async (_req,res)=>{
  const s = await Setting.findOne({ key:'policy' });
  res.json(s?.value || defaultPolicy);
}));
settingsRouter.patch('/settings/policy', authenticate, requirePermission(P.SETTINGS_MANAGE), asyncHandler(async (req,res)=>{
  const s = await Setting.findOneAndUpdate({ key:'policy' }, { $set:{ value: { ...defaultPolicy, ...(req.body||{}) } } }, { upsert:true, new:true });
  res.json(s.value);
}));
settingsRouter.get('/settings/payment-methods', authenticate, asyncHandler(async (_req,res)=>{
  const s = await Setting.findOne({ key:'paymentMethods' });
  res.json(s?.value || defaultMethods);
}));
settingsRouter.get('/settings/organization', authenticate, asyncHandler(async (req,res)=>{
  res.json({ name: req.user?.organizationName || 'ParkFlow', currency:'RWF', timezone:'Africa/Kigali' });
}));
settingsRouter.patch('/settings/organization', authenticate, requirePermission(P.SETTINGS_MANAGE), asyncHandler(async (req,res)=>{
  res.json({ ok:true, ...(req.body||{}) });
}));
