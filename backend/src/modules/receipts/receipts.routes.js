import { Router } from 'express';
import { Receipt } from '../../models/Receipt.js';
import { ParkingSession } from '../../models/ParkingSession.js';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';
import { receiptDTO } from './receipt.dto.js';
import { AuditLog } from '../../models/AuditLog.js';

export const receiptsRouter = Router();

receiptsRouter.get('/receipts', authenticate, requirePermission(P.RECEIPTS_VIEW), asyncHandler(async (req,res)=>{
  let list = await Receipt.find().sort({ issuedAt: -1 }).limit(200);
  const items = [];
  for (const r of list) {
    const s = await ParkingSession.findById(r.sessionId);
    if (!s) continue;
    try { scopeFacility(req, s.facilityId); } catch { continue; }
    if (req.query.lotId && String(s.facilityId) !== String(req.query.lotId)) continue;
    if (req.query.from && new Date(r.issuedAt) < new Date(`${req.query.from}T00:00:00.000Z`)) continue;
    if (req.query.to && new Date(r.issuedAt) > new Date(`${req.query.to}T23:59:59.999Z`)) continue;
    const dto = await receiptDTO(r);
    if (req.query.q) {
      const needle = String(req.query.q).toLowerCase();
      const hay = [dto.receiptNumber, dto.ticketNumber, dto.vehicle?.plateNumber].join(' ').toLowerCase();
      if (!hay.includes(needle)) continue;
    }
    items.push(dto);
  }
  const page = Math.max(1, Number(req.query.page||1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize||20)));
  res.json({ items: items.slice((page-1)*pageSize, (page-1)*pageSize+pageSize), page, pageSize, total: items.length });
}));

receiptsRouter.get('/receipts/:id', authenticate, requirePermission(P.RECEIPTS_VIEW), asyncHandler(async (req,res)=>{
  const r = await Receipt.findById(req.params.id);
  if (!r) throw new ApiError(404,'NOT_FOUND','Receipt not found');
  const s = await ParkingSession.findById(r.sessionId);
  if (s) scopeFacility(req, s.facilityId);
  res.json(await receiptDTO(r));
}));

receiptsRouter.post('/receipts/:id/reprint', authenticate, requirePermission(P.RECEIPTS_REPRINT), asyncHandler(async (req,res)=>{
  const r = await Receipt.findById(req.params.id);
  if (!r) throw new ApiError(404,'NOT_FOUND','Receipt not found');
  const s = await ParkingSession.findById(r.sessionId);
  if (s) scopeFacility(req, s.facilityId);
  r.reprintCount = (r.reprintCount||0) + 1;
  await r.save();
  await AuditLog.create({ actorId:req.user._id, actorName:req.user.name, action:'RECEIPT_REPRINTED', entityType:'receipt', entityId:String(r._id), facilityId:s?.facilityId, metadata:{count:r.reprintCount}, requestId:req.id||'' });
  res.json(await receiptDTO(r));
}));
