import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../../models/User.js';
import { Facility } from '../../models/Facility.js';
import { Organization } from '../../models/Organization.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';
import { permissionsForRole } from '../../utils/permissions.js';
import { userDTO } from '../../utils/dto.js';

export const staffRouter = Router();

async function dto(u){ const org = u.organizationId? await Organization.findById(u.organizationId):null; const lots = await Facility.find({ _id:{ $in: u.assignedFacilityIds||[] } }); return userDTO(u, org, lots); }

staffRouter.get('/staff', authenticate, requirePermission(P.STAFF_VIEW), asyncHandler(async (_req,res)=>{
  const users = await User.find({ role: { $ne: 'SUPER_ADMIN' } }).sort({ createdAt:-1 });
  res.json({ items: await Promise.all(users.map(dto)), page:1, pageSize:users.length, total:users.length });
}));
staffRouter.post('/staff', authenticate, requirePermission(P.STAFF_MANAGE), asyncHandler(async (req,res)=>{
  const b=req.body||{};
  if(!b.name || !b.role) throw new ApiError(422,'VALIDATION_ERROR','Invalid',{fields:{name:!b.name?'Required':undefined,role:!b.role?'Required':undefined}});
  const passwordHash = await bcrypt.hash(b.password || 'Parkflow@123', 10);
  const u = await User.create({ name:b.name, email:b.email?.toLowerCase(), phone:b.phone, role:b.role, status:'ACTIVE', organizationId:req.user.organizationId||null, assignedFacilityIds:b.lotIds||[], permissions: permissionsForRole(b.role), passwordHash });
  res.status(201).json(await dto(u));
}));
staffRouter.get('/staff/:id', authenticate, requirePermission(P.STAFF_VIEW), asyncHandler(async (req,res)=>{
  const u = await User.findById(req.params.id); if(!u) throw new ApiError(404,'NOT_FOUND','Not found'); res.json(await dto(u));
}));
staffRouter.patch('/staff/:id', authenticate, requirePermission(P.STAFF_MANAGE), asyncHandler(async (req,res)=>{
  const u = await User.findById(req.params.id); if(!u) throw new ApiError(404,'NOT_FOUND','Not found');
  const b=req.body||{};
  if (b.name) u.name=b.name; if (b.role) { u.role=b.role; u.permissions = permissionsForRole(b.role); }
  if (b.status) u.status=b.status; if (b.lotIds) u.assignedFacilityIds=b.lotIds; if (b.phone) u.phone=b.phone; if (b.email) u.email=b.email.toLowerCase();
  await u.save(); res.json(await dto(u));
}));
staffRouter.post('/staff/:id/reset-password', authenticate, requirePermission(P.STAFF_MANAGE), asyncHandler(async (req,res)=>{
  const u = await User.findById(req.params.id).select('+passwordHash'); if(!u) throw new ApiError(404,'NOT_FOUND','Not found');
  u.passwordHash = await bcrypt.hash(req.body?.password || 'Parkflow@123', 10); await u.save();
  res.json({ ok:true });
}));
