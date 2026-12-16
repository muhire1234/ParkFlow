import { Router } from 'express';
import { z } from 'zod';
import { ParkingSlot } from '../../models/ParkingSlot.js';
import { ParkingSession } from '../../models/ParkingSession.js';
import { Vehicle } from '../../models/Vehicle.js';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';

export const slotsRouter = Router();

async function slotDTO(slot) {
  let currentSession = null;
  if (slot.status === 'OCCUPIED' && slot.currentSessionId) {
    const s = await ParkingSession.findById(slot.currentSessionId);
    if (s) {
      const v = await Vehicle.findById(s.vehicleId);
      currentSession = { id: String(s._id), ticketNumber: s.ticketNumber, plateNumber: v?.displayPlate || v?.plateNumber || '' };
    }
  }
  return {
    id: String(slot._id),
    lotId: String(slot.facilityId),
    slotNumber: slot.slotNumber,
    zone: slot.zone || '',
    vehicleType: slot.vehicleType,
    status: slot.status,
    outOfServiceReason: slot.outOfServiceReason || '',
    version: slot.version || 0,
    currentSession,
  };
}

slotsRouter.get('/lots/:lotId/slots', authenticate, requirePermission(P.SLOTS_VIEW), asyncHandler(async (req, res) => {
  scopeFacility(req, req.params.lotId);
  const q = { facilityId: req.params.lotId };
  if (req.query.status) q.status = req.query.status;
  if (req.query.vehicleType) q.vehicleType = req.query.vehicleType;
  if (req.query.zone) q.zone = req.query.zone;
  if (req.query.q) q.slotNumber = { $regex: String(req.query.q), $options: 'i' };
  const slots = await ParkingSlot.find(q).sort({ slotNumber: 1 });
  res.json(await Promise.all(slots.map(slotDTO)));
}));

const bulkSchema = z.object({ body: z.object({ prefix: z.string().min(1), from: z.number().int(), to: z.number().int(), vehicleType: z.string().optional(), zone: z.string().optional() }) });
slotsRouter.post('/lots/:lotId/slots', authenticate, requirePermission(P.SLOTS_MANAGE), validate(bulkSchema), asyncHandler(async (req, res) => {
  scopeFacility(req, req.params.lotId);
  const { prefix, from, to, vehicleType, zone } = req.body;
  if (to < from || to - from > 500) throw new ApiError(422, 'VALIDATION_ERROR', 'Invalid range', { fields: { to: 'Invalid range' } });
  const created = [];
  for (let i = from; i <= to; i++) {
    const slotNumber = `${prefix}${String(i).padStart(2,'0')}`;
    try {
      const s = await ParkingSlot.create({ facilityId: req.params.lotId, slotNumber, zone: zone || '', vehicleType: vehicleType || 'ANY', status: 'AVAILABLE' });
      created.push(await slotDTO(s));
    } catch (e) {
      if (e?.code === 11000) continue; // skip duplicates
      throw e;
    }
  }
  res.status(201).json(created);
}));

slotsRouter.patch('/slots/:id', authenticate, requirePermission(P.SLOTS_MANAGE), asyncHandler(async (req, res) => {
  const slot = await ParkingSlot.findById(req.params.id);
  if (!slot) throw new ApiError(404, 'NOT_FOUND', 'Slot not found');
  scopeFacility(req, slot.facilityId);
  if (req.body.status === 'OUT_OF_SERVICE' && !req.body.reason) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Reason required', { fields: { reason: 'A reason is required for out of service' } });
  }
  if (req.body.status && slot.status === 'OCCUPIED' && req.body.status !== 'OCCUPIED') {
    throw new ApiError(409, 'INVALID_STATE_TRANSITION', 'Cannot change status of occupied slot');
  }
  if (req.body.status) slot.status = req.body.status;
  if (req.body.vehicleType) slot.vehicleType = req.body.vehicleType;
  if (req.body.zone !== undefined) slot.zone = req.body.zone;
  if (req.body.reason !== undefined) slot.outOfServiceReason = req.body.reason;
  if (req.body.status !== 'OUT_OF_SERVICE') slot.outOfServiceReason = req.body.status === 'AVAILABLE' ? '' : slot.outOfServiceReason;
  slot.version = (slot.version || 0) + 1;
  await slot.save();
  res.json(await slotDTO(slot));
}));
