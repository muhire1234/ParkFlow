import { Router } from 'express';
import { Organization } from '../../models/Organization.js';
import { Facility } from '../../models/Facility.js';
import { User } from '../../models/User.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { P } from '../../utils/permissions.js';
export const organizationsRouter = Router();
organizationsRouter.get('/organizations', authenticate, requirePermission(P.PLATFORM_MANAGE), asyncHandler(async (_req,res)=>{
  const orgs = await Organization.find().sort({ createdAt:-1 });
  const items = [];
  for (const o of orgs) {
    const lots = await Facility.countDocuments({ organizationId:o._id });
    const users = await User.countDocuments({ organizationId:o._id });
    items.push({ id:String(o._id), name:o.name, status:o.status, lots, users, createdAt:o.createdAt });
  }
  res.json({ items, page:1, pageSize:items.length, total:items.length });
}));
organizationsRouter.post('/organizations', authenticate, requirePermission(P.PLATFORM_MANAGE), asyncHandler(async (req,res)=>{ const o = await Organization.create(req.body||{}); res.status(201).json(o); }));
organizationsRouter.patch('/organizations/:id', authenticate, requirePermission(P.PLATFORM_MANAGE), asyncHandler(async (req,res)=>{ const o = await Organization.findByIdAndUpdate(req.params.id, req.body||{}, {new:true}); res.json(o); }));
