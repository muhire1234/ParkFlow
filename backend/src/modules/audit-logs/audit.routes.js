import { Router } from 'express';
import { AuditLog } from '../../models/AuditLog.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { P } from '../../utils/permissions.js';

export const auditRouter = Router();

auditRouter.get('/audit-logs', authenticate, requirePermission(P.AUDIT_VIEW), asyncHandler(async (req,res)=>{
  const q = {};
  if (req.query.actorId) q.actorId = req.query.actorId;
  if (req.query.action) q.action = req.query.action;
  if (req.query.entityType) q.entityType = req.query.entityType;
  if (req.query.from || req.query.to) { q.createdAt={}; if(req.query.from) q.createdAt.$gte=new Date(`${req.query.from}T00:00:00.000Z`); if(req.query.to) q.createdAt.$lte=new Date(`${req.query.to}T23:59:59.999Z`); }
  const list = await AuditLog.find(q).sort({ createdAt:-1 }).limit(200);
  const items = list.map(a=>({ id:String(a._id), actor:{id:a.actorId?String(a.actorId):'', name:a.actorName||''}, action:a.action, entityType:a.entityType, entityId:a.entityId, metadata:a.metadata||{}, createdAt:a.createdAt, ipAddress:a.ipAddress||'' }));
  res.json({ items, page:1, pageSize:items.length, total:items.length });
}));
