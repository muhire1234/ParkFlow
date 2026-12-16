import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { ParkingSession } from '../../models/ParkingSession.js';
import { ParkingSlot } from '../../models/ParkingSlot.js';
import { Vehicle } from '../../models/Vehicle.js';
import { Facility } from '../../models/Facility.js';
import { PricingRule } from '../../models/PricingRule.js';
import { Payment } from '../../models/Payment.js';
import { Receipt } from '../../models/Receipt.js';
import { AuditLog } from '../../models/AuditLog.js';
import { IdempotencyRecord } from '../../models/IdempotencyRecord.js';
import { Setting } from '../../models/Setting.js';
import { User } from '../../models/User.js';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';
import { resolvePhotoRef } from '../uploads/photoRef.js';

export const sessionsRouter = Router();

// PAID stays open until the attendant confirms the vehicle physically left and the slot is released.
const OPEN_STATUSES = ['ACTIVE','EXIT_PENDING','PAYMENT_PENDING','PAYMENT_FAILED','PAID','DISPUTED'];
const normPlate = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function getPolicy() {
  const s = await Setting.findOne({ key: 'policy' });
  return s?.value || { requireCustomerPhone:false, requirePhotos:false, allowPhotoException:true, currency:'RWF' };
}
async function getEnabledMethods() {
  const s = await Setting.findOne({ key: 'paymentMethods' });
  const list = s?.value || [{method:'CASH',enabled:true},{method:'MTN_MOMO',enabled:true},{method:'AIRTEL_MONEY',enabled:true}];
  return list.filter((m)=>m.enabled).map((m)=>m.method);
}

function can(user, perm){ return (user.permissions||[]).includes(perm); }

async function vehicleDTO(v){
  return { id:String(v._id), plateNumber:v.plateNumber, displayPlate:v.displayPlate||v.plateNumber, vehicleType:v.vehicleType, ownerName:v.ownerName||'', ownerPhone:v.ownerPhone||'' };
}
async function paymentDTO(p, session){
  const initiator = p.initiatedBy ? await User.findById(p.initiatedBy) : null;
  const confirmer = p.confirmedBy ? await User.findById(p.confirmedBy) : null;
  return {
    id:String(p._id), sessionId:String(p.sessionId), ticketNumber: session?.ticketNumber,
    amount:p.amount, currency:p.currency||'RWF', method:p.method, status:p.status,
    transactionReference:p.transactionReference, providerReference:p.providerReference||'',
    maskedPhone:p.maskedPhone||'', initiatedBy: initiator?{id:String(initiator._id),name:initiator.name}:undefined,
    confirmedBy: confirmer?{id:String(confirmer._id),name:confirmer.name}:undefined,
    failureReason:p.failureReason||'', createdAt:p.createdAt, paidAt:p.paidAt||null, expiresAt:p.expiresAt||null,
  };
}

function allowedActions(session, user, checkoutTotal){
  const out = [];
  if (session.status === 'ACTIVE') {
    if (can(user, P.SESSIONS_CHECKOUT)) out.push('CHECKOUT');
    if (can(user, P.SESSIONS_OVERRIDE)) out.push('CANCEL');
  } else if (session.status === 'EXIT_PENDING' || session.status === 'PAYMENT_FAILED') {
    if (can(user, P.PAYMENTS_COLLECT) || can(user, P.PAYMENTS_CONFIRM_CASH)) out.push('PAY');
    if (checkoutTotal === 0 && can(user, P.SESSIONS_CHECKOUT)) out.push('COMPLETE');
    else if (can(user, P.SESSIONS_OVERRIDE)) out.push('COMPLETE');
  } else if (session.status === 'PAID') {
    // Payment is settled; this is the separate physical-exit confirmation.
    if (can(user, P.SESSIONS_CHECKOUT)) out.push('COMPLETE');
  } else if (session.status === 'PAYMENT_PENDING' || session.status === 'DISPUTED') {
    if (can(user, P.SESSIONS_OVERRIDE)) out.push('COMPLETE');
  }
  return out;
}

async function sessionDTO(session, user, {detail=false}={}){
  const [slot, facility, vehicle, creator, closer, receipt] = await Promise.all([
    ParkingSlot.findById(session.slotId),
    Facility.findById(session.facilityId),
    Vehicle.findById(session.vehicleId),
    session.createdBy ? User.findById(session.createdBy) : null,
    session.closedBy ? User.findById(session.closedBy) : null,
    Receipt.findOne({ sessionId: session._id }),
  ]);
  const payments = detail ? await Payment.find({ sessionId: session._id }).sort({ createdAt: -1 }) : [];
  const checkout = session.checkout?.total !== undefined ? {
    entryTime: session.entryTime,
    exitTime: session.exitTime,
    durationMinutes: session.durationMinutes,
    pricingRule: { id: session.checkout.pricingRuleId ? String(session.checkout.pricingRuleId) : '', name: session.checkout.pricingRuleName || 'Standard', vehicleType: session.checkout.vehicleType || vehicle?.vehicleType || 'CAR' },
    breakdown: session.checkout.breakdown || [],
    total: session.checkout.total,
    currency: session.currency || 'RWF',
    gracePeriodApplied: !!session.checkout.gracePeriodApplied,
    dailyMaxApplied: !!session.checkout.dailyMaxApplied,
    enabledPaymentMethods: session.checkout.enabledPaymentMethods || await getEnabledMethods(),
  } : undefined;
  const dto = {
    id:String(session._id),
    ticketNumber:session.ticketNumber,
    status:session.status,
    lotId:String(session.facilityId),
    lotName:facility?.name || '',
    vehicle: vehicle ? await vehicleDTO(vehicle) : null,
    slot: { id:String(session.slotId), slotNumber: slot?.slotNumber || '' },
    entryTime: session.entryTime,
    exitTime: session.exitTime || null,
    durationMinutes: session.durationMinutes ?? null,
    amountDue: session.amountDue ?? null,
    currency: session.currency || 'RWF',
    entryPhoto: session.entryPhoto || null,
    exitPhoto: session.exitPhoto || null,
    createdBy: creator ? { id:String(creator._id), name:creator.name } : null,
    closedBy: closer ? { id:String(closer._id), name:closer.name } : null,
    allowedActions: allowedActions(session, user, session.checkout?.total),
    receiptId: receipt ? String(receipt._id) : null,
    serverTime: new Date().toISOString(),
  };
  if (detail) {
    dto.payments = await Promise.all(payments.map((p)=>paymentDTO(p, session)));
    dto.checkout = checkout;
  }
  return dto;
}

async function audit(req, action, entityType, entityId, metadata={}, facilityId=null){
  try {
    await AuditLog.create({ actorId:req.user?._id, actorName:req.user?.name||'', action, entityType, entityId:String(entityId||''), facilityId: facilityId || null, metadata, ipAddress:req.ip || '', requestId:req.id || '' });
  } catch (e) { console.error('audit failed', e.message); }
}

function makeTicket() {
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth()+1).padStart(2,'0')}${String(d.getUTCDate()).padStart(2,'0')}`;
  const rand = String(Math.floor(Math.random()*1000000)).padStart(6,'0');
  return `PKG-${ymd}-${rand}`;
}

function slotFits(slotType, vehicleType){
  if (!slotType || slotType === 'ANY') return true;
  if (vehicleType === 'OTHER') return slotType === 'ANY';
  return slotType === vehicleType;
}

function computePrice(rule, durationMinutes) {
  const grace = rule.gracePeriodMinutes || 0;
  const effective = Math.max(0, durationMinutes - grace);
  let total = 0;
  const breakdown = [];
  let gracePeriodApplied = durationMinutes > 0 && grace > 0 && durationMinutes <= grace;
  let dailyMaxApplied = false;
  if (effective <= 0) {
    breakdown.push({ code:'GRACE', label:'Grace period', detail:`${grace} min free`, amount:0 });
    return { total:0, breakdown, gracePeriodApplied: true, dailyMaxApplied:false };
  }
  const first = rule.firstBlockPrice;
  total += first;
  breakdown.push({ code:'FIRST', label:`First ${rule.firstBlockMinutes} min`, detail:`${rule.firstBlockMinutes} min`, amount:first });
  let remaining = Math.max(0, effective - rule.firstBlockMinutes);
  let blocks = 0;
  while (remaining > 0) {
    blocks += 1;
    remaining -= rule.additionalBlockMinutes;
  }
  if (blocks > 0) {
    const add = blocks * rule.additionalBlockPrice;
    total += add;
    breakdown.push({ code:'ADDITIONAL', label:`Additional time`, detail:`${blocks} x ${rule.additionalBlockMinutes} min`, amount:add });
  }
  if (rule.dailyMaxPrice != null && total > rule.dailyMaxPrice) {
    total = rule.dailyMaxPrice;
    dailyMaxApplied = true;
    breakdown.push({ code:'DAILY_MAX', label:'Daily max applied', detail:'Cap reached', amount:0 });
  }
  if (grace > 0) gracePeriodApplied = true; // grace was considered
  return { total: Math.round(total), breakdown, gracePeriodApplied, dailyMaxApplied };
}

async function findActivePricingRule(facilityId, vehicleType) {
  const now = new Date();
  const types = [vehicleType];
  if (vehicleType === 'OTHER') types.push('CAR','ANY');
  return PricingRule.findOne({ facilityId, vehicleType: { $in: types }, status:'ACTIVE', effectiveFrom: { $lte: now }, $or:[{effectiveTo:null},{effectiveTo:{$gte:now}}] }).sort({ effectiveFrom: -1 });
}

const createSchema = z.object({ body: z.object({
  lotId: z.string().min(1),
  slotId: z.string().min(1),
  plateNumber: z.string().min(2),
  vehicleType: z.enum(['CAR','MOTORCYCLE','TRUCK','OTHER']),
  customerPhone: z.string().optional().nullable(),
  ownerName: z.string().optional().nullable(),
  entryPhotoUrl: z.string().optional().nullable(),
}) });

// CREATE SESSION (vehicle entry)
sessionsRouter.post('/parking-sessions', authenticate, requirePermission(P.SESSIONS_CREATE), validate(createSchema), asyncHandler(async (req, res) => {
  const { lotId, slotId, plateNumber, vehicleType, customerPhone, ownerName, entryPhotoUrl } = req.body;
  const idempKey = req.headers['idempotency-key'];
  if (idempKey) {
    const existing = await IdempotencyRecord.findOne({ scope:'entry', key:String(idempKey) });
    if (existing) return res.status(existing.statusCode).json(existing.response);
  }
  scopeFacility(req, lotId);
  const policy = await getPolicy();
  const fields = {};
  if (policy.requireCustomerPhone && !customerPhone) fields.customerPhone = 'Enter the customer phone';
  if (policy.requirePhotos && !entryPhotoUrl) fields.entryPhoto = 'An entry photo is required';
  if (Object.keys(fields).length) throw new ApiError(422,'VALIDATION_ERROR','Invalid request',{fields});

  const slot = await ParkingSlot.findById(slotId);
  if (!slot || String(slot.facilityId) !== String(lotId)) throw new ApiError(404,'NOT_FOUND','Slot not found');
  if (slot.status !== 'AVAILABLE') throw new ApiError(409,'SLOT_CONFLICT','Slot taken',{slotId:String(slot._id)});
  if (!slotFits(slot.vehicleType, vehicleType)) throw new ApiError(422,'VALIDATION_ERROR','Incompatible',{fields:{slotId:'This space does not fit that vehicle type'}});

  const plate = normPlate(plateNumber);
  const vehicleExisting = await Vehicle.findOne({ plateNumber: plate });
  if (vehicleExisting) {
    const dup = await ParkingSession.findOne({ vehicleId: vehicleExisting._id, status: { $in: OPEN_STATUSES } });
    if (dup) throw new ApiError(409,'DUPLICATE_ACTIVE_SESSION','Already parked',{sessionId:String(dup._id)});
  }

  // atomic slot allocation guard
  const slotClaim = await ParkingSlot.findOneAndUpdate({ _id: slotId, status:'AVAILABLE' }, { $set:{ status:'OCCUPIED' }, $inc:{ version:1 } }, { new:true });
  if (!slotClaim) throw new ApiError(409,'SLOT_CONFLICT','Slot taken',{slotId:String(slotId)});

  let vehicle = vehicleExisting;
  if (!vehicle) {
    vehicle = await Vehicle.create({ plateNumber: plate, displayPlate: String(plateNumber).toUpperCase().trim(), vehicleType, ownerName: ownerName||'', ownerPhone: customerPhone||'' });
  } else {
    if (ownerName) vehicle.ownerName = ownerName;
    if (customerPhone) vehicle.ownerPhone = customerPhone;
    if (vehicleType) vehicle.vehicleType = vehicleType;
    await vehicle.save();
  }

  const now = new Date();
  let session;
  for (let i=0;i<3;i++){
    try {
      session = await ParkingSession.create({
        ticketNumber: makeTicket(), facilityId: lotId, slotId, vehicleId: vehicle._id,
        entryTime: now, status:'ACTIVE', currency:'RWF', createdBy: req.user._id,
        entryPhoto: entryPhotoUrl ? await resolvePhotoRef(entryPhotoUrl, { facilityId: lotId }) : undefined,
      });
      break;
    } catch (e) {
      if (e?.code === 11000 && i < 2) continue; // ticket collision retry
      // rollback slot claim
      await ParkingSlot.findByIdAndUpdate(slotId, { $set:{ status:'AVAILABLE', currentSessionId:null }, $inc:{ version:1 } });
      throw e;
    }
  }
  slotClaim.currentSessionId = session._id;
  await slotClaim.save();
  await audit(req,'SESSION_CREATED','parking_session',session._id,{slot:slotClaim.slotNumber, plate:vehicle.displayPlate}, lotId);
  const dto = await sessionDTO(session, req.user, {detail:true});
  if (idempKey) await IdempotencyRecord.create({ scope:'entry', key:String(idempKey), statusCode:201, response:dto }).catch(()=>{});
  res.status(201).json(dto);
}));

function parsePagination(query){
  const page = Math.max(1, Number(query.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize || 20)));
  return { page, pageSize, skip:(page-1)*pageSize };
}

async function scopedFacilityIds(user, requestedLotId){
  if (requestedLotId) { scopeFacility({user}, requestedLotId); return [String(requestedLotId)]; }
  if (user.role === 'SUPER_ADMIN') return (await Facility.find()).map((f)=>String(f._id));
  if (user.role === 'PARKING_OWNER') return (await Facility.find({ organizationId: user.organizationId })).map((f)=>String(f._id));
  return (user.assignedFacilityIds||[]).map(String);
}

function matchQueryBuild(q, by){
  const rx = new RegExp(String(q).trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), 'i');
  if (by === 'ticket') return { ticketNumber: rx };
  if (by === 'slot') return { slotNumber: rx };
  if (by === 'plate') return { plate: rx };
  return { any: rx };
}

sessionsRouter.get('/parking-sessions/active', authenticate, requirePermission(P.SESSIONS_VIEW), asyncHandler(async (req,res)=>{
  const lotIds = await scopedFacilityIds(req.user, req.query.lotId);
  const q = { facilityId: { $in: lotIds }, status: { $in: OPEN_STATUSES } };
  if (req.query.status) q.status = req.query.status;
  if (req.query.attendantId) q.createdBy = req.query.attendantId;
  let sessions = await ParkingSession.find(q).sort({ entryTime: -1 }).limit(200);
  if (req.query.vehicleType || req.query.q) {
    const filtered = [];
    for (const s of sessions) {
      const v = await Vehicle.findById(s.vehicleId);
      const slot = await ParkingSlot.findById(s.slotId);
      if (req.query.vehicleType && v?.vehicleType !== req.query.vehicleType) continue;
      if (req.query.q) {
        const needle = String(req.query.q).toLowerCase();
        const hay = [s.ticketNumber, v?.plateNumber, v?.displayPlate, v?.ownerPhone, slot?.slotNumber].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(needle)) continue;
      }
      filtered.push(s);
    }
    sessions = filtered;
  }
  const items = await Promise.all(sessions.map((s)=>sessionDTO(s, req.user)));
  res.json({ items, page:1, pageSize: items.length, total: items.length });
}));

sessionsRouter.get('/parking-sessions/search', authenticate, requirePermission(P.SESSIONS_VIEW), asyncHandler(async (req,res)=>{
  const lotIds = await scopedFacilityIds(req.user, req.query.lotId);
  let q = String(req.query.q || '').trim();
  if (!q) return res.json({ items: [], page:1, pageSize:0, total:0 });
  if (req.query.by === 'qr' || /^https?:\/\//i.test(q)) q = q.split('/').filter(Boolean).pop();
  const sessions = await ParkingSession.find({ facilityId: { $in: lotIds }, status: { $in: OPEN_STATUSES } }).sort({ entryTime: -1 }).limit(200);
  const needle = q.toLowerCase();
  const items = [];
  for (const s of sessions) {
    const v = await Vehicle.findById(s.vehicleId);
    const slot = await ParkingSlot.findById(s.slotId);
    const ticket = s.ticketNumber.toLowerCase();
    const plate = (v?.plateNumber||'').toLowerCase();
    const display = (v?.displayPlate||'').toLowerCase();
    const phone = (v?.ownerPhone||'').toLowerCase();
    const slotNo = (slot?.slotNumber||'').toLowerCase();
    const by = req.query.by;
    const ok = by === 'ticket' ? ticket.includes(needle)
      : by === 'plate' ? (plate.includes(needle) || display.includes(needle))
      : by === 'phone' ? phone.includes(needle)
      : by === 'slot' ? slotNo.includes(needle)
      : [ticket,plate,display,phone,slotNo].some((x)=>x.includes(needle));
    if (ok) items.push(await sessionDTO(s, req.user));
  }
  res.json({ items, page:1, pageSize:items.length, total:items.length });
}));

sessionsRouter.get('/parking-sessions', authenticate, requirePermission(P.SESSIONS_VIEW), asyncHandler(async (req,res)=>{
  const lotIds = await scopedFacilityIds(req.user, req.query.lotId);
  const q = { facilityId: { $in: lotIds } };
  if (req.query.status) q.status = req.query.status;
  if (req.query.attendantId) q.createdBy = req.query.attendantId;
  if (req.query.from || req.query.to) {
    q.entryTime = {};
    if (req.query.from) q.entryTime.$gte = new Date(`${req.query.from}T00:00:00.000Z`);
    if (req.query.to) q.entryTime.$lte = new Date(`${req.query.to}T23:59:59.999Z`);
  }
  let sessions = await ParkingSession.find(q).sort({ entryTime: -1 }).limit(500);
  // simple filters
  const out = [];
  for (const s of sessions) {
    const v = await Vehicle.findById(s.vehicleId);
    const slot = await ParkingSlot.findById(s.slotId);
    if (req.query.vehicleType && v?.vehicleType !== req.query.vehicleType) continue;
    if (req.query.slot && !String(slot?.slotNumber||'').toLowerCase().includes(String(req.query.slot).toLowerCase())) continue;
    if (req.query.q) {
      const needle = String(req.query.q).toLowerCase();
      const hay = [s.ticketNumber, v?.plateNumber, v?.displayPlate, v?.ownerPhone, slot?.slotNumber].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(needle)) continue;
    }
    out.push(s);
  }
  const { page, pageSize, skip } = parsePagination(req.query);
  const paged = out.slice(skip, skip+pageSize);
  const items = await Promise.all(paged.map((s)=>sessionDTO(s, req.user)));
  res.json({ items, page, pageSize, total: out.length });
}));

sessionsRouter.get('/parking-sessions/:id', authenticate, requirePermission(P.SESSIONS_VIEW), asyncHandler(async (req,res)=>{
  const s = await ParkingSession.findById(req.params.id);
  if (!s) throw new ApiError(404,'SESSION_NOT_FOUND','Session not found');
  scopeFacility(req, s.facilityId);
  res.json(await sessionDTO(s, req.user, {detail:true}));
}));

sessionsRouter.post('/parking-sessions/:id/checkout', authenticate, requirePermission(P.SESSIONS_CHECKOUT), asyncHandler(async (req,res)=>{
  const s = await ParkingSession.findById(req.params.id);
  if (!s) throw new ApiError(404,'SESSION_NOT_FOUND','Session not found');
  scopeFacility(req, s.facilityId);
  if (['COMPLETED','CANCELLED'].includes(s.status)) throw new ApiError(409,'SESSION_ALREADY_CLOSED','Session already closed');
  const policy = await getPolicy();
  if (policy.requirePhotos && !req.body?.exitPhotoUrl && !s.exitPhoto?.url) {
    throw new ApiError(422,'VALIDATION_ERROR','Photo required',{fields:{exitPhoto:'An exit photo is required'}});
  }
  if (s.status !== 'ACTIVE') {
    const detail = await sessionDTO(s, req.user, {detail:true});
    return res.json({ ...(detail.checkout||{}), session: detail });
  }
  const vehicle = await Vehicle.findById(s.vehicleId);
  const rule = await findActivePricingRule(s.facilityId, vehicle?.vehicleType || 'CAR');
  if (!rule) throw new ApiError(422,'PRICING_UNAVAILABLE','No pricing rule for this vehicle type');
  const exitTime = new Date();
  const durationMinutes = Math.max(1, Math.ceil((exitTime - new Date(s.entryTime)) / 60000));
  const priced = computePrice(rule, durationMinutes);
  const enabledPaymentMethods = await getEnabledMethods();
  s.exitTime = exitTime;
  s.durationMinutes = durationMinutes;
  s.amountDue = priced.total;
  s.status = 'EXIT_PENDING';
  s.checkout = {
    pricingRuleId: rule._id,
    pricingRuleName: `${rule.vehicleType} standard`,
    vehicleType: rule.vehicleType,
    breakdown: priced.breakdown,
    total: priced.total,
    gracePeriodApplied: priced.gracePeriodApplied,
    dailyMaxApplied: priced.dailyMaxApplied,
    enabledPaymentMethods,
  };
  if (req.body?.exitPhotoUrl) {
    s.exitPhoto = await resolvePhotoRef(req.body.exitPhotoUrl, { facilityId: s.facilityId });
  }
  await s.save();
  await audit(req,'CHECKOUT_STARTED','parking_session',s._id,{amount:priced.total,durationMinutes,ruleId:String(rule._id)}, s.facilityId);
  const detail = await sessionDTO(s, req.user, {detail:true});
  res.json({ ...(detail.checkout||{}), session: detail });
}));

sessionsRouter.post('/parking-sessions/:id/complete', authenticate, asyncHandler(async (req,res)=>{
  const s = await ParkingSession.findById(req.params.id);
  if (!s) throw new ApiError(404,'SESSION_NOT_FOUND','Session not found');
  scopeFacility(req, s.facilityId);
  if (['COMPLETED','CANCELLED'].includes(s.status)) throw new ApiError(409,'SESSION_ALREADY_CLOSED','Session already closed');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new ApiError(422,'VALIDATION_ERROR','Reason required',{fields:{reason:'A reason is required'}});
  const free = s.status === 'EXIT_PENDING' && (s.checkout?.total === 0);
  const paidExit = s.status === 'PAID';
  if (paidExit) {
    // Payment success and physical exit are separate events. Only an entry/exit operator confirms departure.
    if (!can(req.user, P.SESSIONS_CHECKOUT)) throw new ApiError(403,'FORBIDDEN','Forbidden');
    const settled = await Payment.findOne({ sessionId: s._id, status: 'SUCCESS' });
    if (!settled) throw new ApiError(409,'PAYMENT_NOT_CONFIRMED','No confirmed payment for this session');
  } else if (free) {
    if (!can(req.user, P.SESSIONS_CHECKOUT)) throw new ApiError(403,'FORBIDDEN','Forbidden');
  } else if (!can(req.user, P.SESSIONS_OVERRIDE)) {
    throw new ApiError(403,'FORBIDDEN','Forbidden');
  }
  s.status = 'COMPLETED';
  s.closedBy = req.user._id;
  s.completionReason = paidExit ? `Vehicle departed after payment. ${reason}` : reason;
  await s.save();
  await ParkingSlot.findByIdAndUpdate(s.slotId, { $set:{ status:'AVAILABLE', currentSessionId:null }, $inc:{ version:1 } });
  await audit(req, free ? 'SESSION_COMPLETED_NO_FEE' : paidExit ? 'SESSION_COMPLETED' : 'MANUAL_COMPLETION','parking_session',s._id,{reason}, s.facilityId);
  res.json(await sessionDTO(s, req.user, {detail:true}));
}));

sessionsRouter.post('/parking-sessions/:id/cancel', authenticate, requirePermission(P.SESSIONS_OVERRIDE), asyncHandler(async (req,res)=>{
  const s = await ParkingSession.findById(req.params.id);
  if (!s) throw new ApiError(404,'SESSION_NOT_FOUND','Session not found');
  scopeFacility(req, s.facilityId);
  if (s.status !== 'ACTIVE') throw new ApiError(409,'INVALID_STATE_TRANSITION','Only active sessions can be cancelled');
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new ApiError(422,'VALIDATION_ERROR','Reason required',{fields:{reason:'A reason is required'}});
  s.status = 'CANCELLED';
  s.closedBy = req.user._id;
  s.cancelReason = reason;
  await s.save();
  await ParkingSlot.findByIdAndUpdate(s.slotId, { $set:{ status:'AVAILABLE', currentSessionId:null }, $inc:{ version:1 } });
  await audit(req,'SESSION_CANCELLED','parking_session',s._id,{reason}, s.facilityId);
  res.json(await sessionDTO(s, req.user, {detail:true}));
}));

sessionsRouter.get('/parking-sessions/:id/receipt', authenticate, requirePermission(P.RECEIPTS_VIEW), asyncHandler(async (req,res)=>{
  const s = await ParkingSession.findById(req.params.id);
  if (!s) throw new ApiError(404,'SESSION_NOT_FOUND','Session not found');
  scopeFacility(req, s.facilityId);
  const r = await Receipt.findOne({ sessionId: s._id });
  if (!r) throw new ApiError(404,'NOT_FOUND','No receipt yet');
  const { receiptDTO } = await import('../receipts/receipt.dto.js');
  res.json(await receiptDTO(r));
}));

