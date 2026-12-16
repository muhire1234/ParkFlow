import { Router } from 'express';
import { z } from 'zod';
import { Facility } from '../../models/Facility.js';
import { ParkingSlot } from '../../models/ParkingSlot.js';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';

export const facilitiesRouter = Router();

function lotDTO(lot, slots = []) {
  const total = slots.length;
  const available = slots.filter((s) => s.status === 'AVAILABLE').length;
  const occupied = slots.filter((s) => s.status === 'OCCUPIED').length;
  const outOfService = slots.filter((s) => s.status === 'OUT_OF_SERVICE').length;
  return {
    id: String(lot._id),
    name: lot.name,
    address: lot.address || '',
    description: lot.description || '',
    timezone: lot.timezone || 'Africa/Kigali',
    status: lot.status,
    organizationId: lot.organizationId ? String(lot.organizationId) : null,
    capacity: { total, available, occupied, outOfService },
  };
}

async function scopedFacilities(user) {
  if (user.role === 'SUPER_ADMIN') return Facility.find().sort({ name: 1 });
  if (user.role === 'PARKING_OWNER') return Facility.find({ organizationId: user.organizationId }).sort({ name: 1 });
  return Facility.find({ _id: { $in: user.assignedFacilityIds || [] } }).sort({ name: 1 });
}

facilitiesRouter.get('/lots', authenticate, requirePermission(P.LOTS_VIEW), asyncHandler(async (req, res) => {
  const lots = await scopedFacilities(req.user);
  const slots = await ParkingSlot.find({ facilityId: { $in: lots.map((l) => l._id) } });
  const byLot = new Map();
  for (const s of slots) { const k = String(s.facilityId); byLot.set(k, [...(byLot.get(k)||[]), s]); }
  res.json(lots.map((l) => lotDTO(l, byLot.get(String(l._id)) || [])));
}));

facilitiesRouter.get('/lots/:id', authenticate, requirePermission(P.LOTS_VIEW), asyncHandler(async (req, res) => {
  scopeFacility(req, req.params.id);
  const lot = await Facility.findById(req.params.id);
  if (!lot) throw new ApiError(404, 'NOT_FOUND', 'Lot not found');
  const slots = await ParkingSlot.find({ facilityId: lot._id });
  res.json(lotDTO(lot, slots));
}));

const createLotSchema = z.object({ body: z.object({ name: z.string().min(1), address: z.string().optional(), description: z.string().optional(), timezone: z.string().optional() }) });
facilitiesRouter.post('/lots', authenticate, requirePermission(P.LOTS_MANAGE), validate(createLotSchema), asyncHandler(async (req, res) => {
  const lot = await Facility.create({ ...req.body, organizationId: req.user.organizationId || null, ownerUserId: req.user._id, status: 'ACTIVE' });
  res.status(201).json(lotDTO(lot, []));
}));

facilitiesRouter.patch('/lots/:id', authenticate, requirePermission(P.LOTS_MANAGE), asyncHandler(async (req, res) => {
  scopeFacility(req, req.params.id);
  const lot = await Facility.findById(req.params.id);
  if (!lot) throw new ApiError(404, 'NOT_FOUND', 'Lot not found');
  for (const k of ['name','address','description','timezone','status']) if (req.body[k] !== undefined) lot[k] = req.body[k];
  await lot.save();
  const slots = await ParkingSlot.find({ facilityId: lot._id });
  res.json(lotDTO(lot, slots));
}));
