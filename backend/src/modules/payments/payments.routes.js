import { Router } from 'express';
import { z } from 'zod';
import { Payment } from '../../models/Payment.js';
import { ParkingSession } from '../../models/ParkingSession.js';
import { Receipt } from '../../models/Receipt.js';
import { Setting } from '../../models/Setting.js';
import { IdempotencyRecord } from '../../models/IdempotencyRecord.js';
import { AuditLog } from '../../models/AuditLog.js';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { validate } from '../../middleware/validate.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';

export const paymentsRouter = Router();

function can(user, perm){ return (user.permissions||[]).includes(perm); }
async function getEnabledMethods() {
  const s = await Setting.findOne({ key: 'paymentMethods' });
  const list = s?.value || [{method:'CASH',enabled:true},{method:'MTN_MOMO',enabled:true},{method:'AIRTEL_MONEY',enabled:true}];
  return list.filter((m)=>m.enabled).map((m)=>m.method);
}
async function audit(req, action, entityType, entityId, metadata={}, facilityId=null){
  try { await AuditLog.create({ actorId:req.user?._id, actorName:req.user?.name||'', action, entityType, entityId:String(entityId||''), facilityId, metadata, ipAddress:req.ip||'', requestId:req.id||'' }); } catch(e){ console.error('audit failed', e.message); }
}
function makeRef(prefix='TX'){ return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,8).toUpperCase()}`; }
function maskPhone(phone){ const d=String(phone||'').replace(/\D/g,''); if(d.length<6) return '***'; return `${d.slice(0,3)}****${d.slice(-3)}`; }

async function paymentDTO(p, session){
  return {
    id:String(p._id), sessionId:String(p.sessionId), ticketNumber: session?.ticketNumber,
    amount:p.amount, currency:p.currency||'RWF', method:p.method, status:p.status,
    transactionReference:p.transactionReference, providerReference:p.providerReference||'', maskedPhone:p.maskedPhone||'',
    initiatedBy:p.initiatedBy?{id:String(p.initiatedBy)}:undefined, confirmedBy:p.confirmedBy?{id:String(p.confirmedBy)}:undefined,
    failureReason:p.failureReason||'', createdAt:p.createdAt, paidAt:p.paidAt||null, expiresAt:p.expiresAt||null,
  };
}

async function ensureReceipt(session, payment){
  let r = await Receipt.findOne({ sessionId: session._id });
  if (r) return r;
  const d = new Date();
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth()+1).padStart(2,'0')}${String(d.getUTCDate()).padStart(2,'0')}`;
  const receiptNumber = `RCT-${ymd}-${String(Math.floor(Math.random()*100000)).padStart(5,'0')}`;
  r = await Receipt.create({ receiptNumber, sessionId: session._id, paymentId: payment._id, facilityId: session.facilityId, issuedAt: payment.paidAt || new Date(), reprintCount:0 });
  session.receiptId = r._id;
  await session.save();
  return r;
}

/** Payment success is recorded, but the vehicle is not released until an attendant confirms physical exit. */
async function markPaymentPaid(req, session, payment){
  session.status = 'PAID';
  session.amountDue = payment.amount;
  await session.save();
  await ensureReceipt(session, payment);
  await audit(req,'PAYMENT_SUCCEEDED','payment',payment._id,{method:payment.method, amount:payment.amount}, session.facilityId);
}

async function resolvePendingIfDue(payment){
  if (payment.status !== 'PENDING' || !payment.expiresAt) return payment;
  // simulated: resolve when polled after a short delay using a deterministic-ish rule
  if (Date.now() < new Date(payment.createdAt).getTime() + 4000) return payment;
  const session = await ParkingSession.findById(payment.sessionId);
  if (!session) return payment;
  const fail = String(payment.maskedPhone||'').endsWith('000');
  if (fail) {
    payment.status = 'FAILED';
    payment.failureReason = 'Customer did not approve the request';
    await payment.save();
    session.status = 'PAYMENT_FAILED';
    await session.save();
    await AuditLog.create({ actorName:'Provider callback', action:'PAYMENT_FAILED', entityType:'payment', entityId:String(payment._id), facilityId:session.facilityId, metadata:{method:payment.method}, requestId:'' });
  } else {
    payment.status = 'SUCCESS';
    payment.paidAt = new Date();
    payment.providerReference = `PRV-${Math.floor(100000 + Math.random()*899999)}`;
    payment.confirmedBy = payment.initiatedBy;
    await payment.save();
    session.status = 'PAID';
    session.amountDue = payment.amount;
    await session.save();
    await ensureReceipt(session, payment);
    await AuditLog.create({ actorName:'Provider callback', action:'PAYMENT_SUCCEEDED', entityType:'payment', entityId:String(payment._id), facilityId:session.facilityId, metadata:{method:payment.method, amount:payment.amount, awaitingPhysicalExit:true}, requestId:'' });
  }
  return payment;
}

const createSchema = z.object({ body: z.object({ method: z.string().min(1), amount: z.number().int(), phone: z.string().optional(), amountReceived: z.number().int().optional() }) });

paymentsRouter.post('/parking-sessions/:id/payments', authenticate, validate(createSchema), asyncHandler(async (req,res)=>{
  const session = await ParkingSession.findById(req.params.id);
  if (!session) throw new ApiError(404,'SESSION_NOT_FOUND','Session not found');
  scopeFacility(req, session.facilityId);
  const idempKey = req.headers['idempotency-key'];
  if (idempKey) {
    const rec = await IdempotencyRecord.findOne({ scope:'pay', key:String(idempKey) });
    if (rec) return res.status(rec.statusCode).json(rec.response);
  }
  if (['COMPLETED','CANCELLED'].includes(session.status)) throw new ApiError(409,'SESSION_ALREADY_CLOSED','Session already closed');
  const existingPending = await Payment.findOne({ sessionId: session._id, status:'PENDING' });
  if (existingPending) throw new ApiError(409,'PAYMENT_ALREADY_PENDING','Payment already pending');
  const existingPaid = await Payment.findOne({ sessionId: session._id, status:'SUCCESS' });
  if (existingPaid) throw new ApiError(409,'PAYMENT_ALREADY_RECORDED','Payment already confirmed');
  if (!['EXIT_PENDING','PAYMENT_FAILED','DISPUTED','PAYMENT_PENDING'].includes(session.status)) throw new ApiError(409,'INVALID_STATE_TRANSITION','Session is not ready for payment');

  const enabled = await getEnabledMethods();
  if (!enabled.includes(req.body.method)) throw new ApiError(422,'VALIDATION_ERROR','Method unavailable',{fields:{method:'That payment method is not enabled'}});
  const total = session.checkout?.total ?? session.amountDue;
  if (total == null) throw new ApiError(409,'INVALID_STATE_TRANSITION','Session has no checkout total');
  if (req.body.amount !== total) throw new ApiError(409,'AMOUNT_MISMATCH','Amount mismatch');

  let payment;
  if (req.body.method === 'CASH') {
    if (!can(req.user, P.PAYMENTS_CONFIRM_CASH)) throw new ApiError(403,'FORBIDDEN','Forbidden');
    const amountReceived = req.body.amountReceived;
    if (!Number.isInteger(amountReceived) || amountReceived < total) throw new ApiError(422,'VALIDATION_ERROR','Amount received too low',{fields:{amountReceived:'Amount received must cover the amount due'}});
    payment = await Payment.create({ sessionId: session._id, facilityId: session.facilityId, amount: total, currency:'RWF', method:'CASH', status:'SUCCESS', transactionReference: makeRef('CASH'), initiatedBy:req.user._id, confirmedBy:req.user._id, paidAt:new Date(), amountReceived, idempotencyKey: idempKey?String(idempKey):undefined });
    await markPaymentPaid(req, session, payment);
  } else {
    if (!can(req.user, P.PAYMENTS_COLLECT)) throw new ApiError(403,'FORBIDDEN','Forbidden');
    const phone = String(req.body.phone || '').replace(/\D/g,'');
    if (phone.length < 9) throw new ApiError(422,'VALIDATION_ERROR','Invalid phone',{fields:{phone:'Enter the customer mobile money number'}});
    payment = await Payment.create({ sessionId: session._id, facilityId: session.facilityId, amount: total, currency:'RWF', method:req.body.method, status:'PENDING', transactionReference: makeRef('MM'), initiatedBy:req.user._id, maskedPhone: maskPhone(phone), expiresAt: new Date(Date.now()+120000), idempotencyKey: idempKey?String(idempKey):undefined });
    session.status = 'PAYMENT_PENDING';
    await session.save();
    await audit(req,'PAYMENT_REQUESTED','payment',payment._id,{method:req.body.method,amount:total}, session.facilityId);
  }

  const dto = await paymentDTO(payment, session);
  if (idempKey) await IdempotencyRecord.create({ scope:'pay', key:String(idempKey), statusCode:201, response:dto }).catch(()=>{});
  res.status(201).json(dto);
}));

paymentsRouter.get('/payments/queue', authenticate, requirePermission(P.PAYMENTS_VIEW), asyncHandler(async (req,res)=>{
  const { ParkingSession } = await import('../../models/ParkingSession.js');
  const { Vehicle } = await import('../../models/Vehicle.js');
  const { Facility } = await import('../../models/Facility.js');
  const { ParkingSlot } = await import('../../models/ParkingSlot.js');
  // minimal session dto inline to avoid circular dep
  let sessions = await ParkingSession.find({ status: { $in: ['EXIT_PENDING','PAYMENT_PENDING','PAYMENT_FAILED'] } }).sort({ exitTime: 1 }).limit(200);
  const items = [];
  for (const s of sessions) {
    try { scopeFacility(req, s.facilityId); } catch { continue; }
    if (req.query.lotId && String(s.facilityId) !== String(req.query.lotId)) continue;
    const [v, f, slot, payments] = await Promise.all([Vehicle.findById(s.vehicleId), Facility.findById(s.facilityId), ParkingSlot.findById(s.slotId), Payment.find({sessionId:s._id}).sort({createdAt:-1})]);
    items.push({
      id:String(s._id), ticketNumber:s.ticketNumber, status:s.status, lotId:String(s.facilityId), lotName:f?.name||'',
      vehicle: v?{id:String(v._id),plateNumber:v.plateNumber,displayPlate:v.displayPlate,vehicleType:v.vehicleType,ownerName:v.ownerName,ownerPhone:v.ownerPhone}:null,
      slot:{id:String(s.slotId),slotNumber:slot?.slotNumber||''}, entryTime:s.entryTime, exitTime:s.exitTime, durationMinutes:s.durationMinutes,
      amountDue:s.amountDue, currency:s.currency||'RWF', checkout: s.checkout ? { ...s.checkout, pricingRule:{id:String(s.checkout.pricingRuleId||''), name:s.checkout.pricingRuleName||'Standard', vehicleType:s.checkout.vehicleType||v?.vehicleType||'CAR'} } : null,
      payments: await Promise.all(payments.map((p)=>paymentDTO(p,s))),
      allowedActions: (s.status==='EXIT_PENDING'||s.status==='PAYMENT_FAILED') ? ( (req.user.permissions||[]).includes(P.PAYMENTS_COLLECT)||(req.user.permissions||[]).includes(P.PAYMENTS_CONFIRM_CASH) ? ['PAY'] : [] ) : [],
      serverTime: new Date().toISOString(),
    });
  }
  res.json({ items, page:1, pageSize:items.length, total:items.length });
}));

paymentsRouter.get('/payments/:id', authenticate, requirePermission(P.PAYMENTS_VIEW), asyncHandler(async (req,res)=>{
  let p = await Payment.findById(req.params.id);
  if (!p) throw new ApiError(404,'NOT_FOUND','Payment not found');
  const s = await ParkingSession.findById(p.sessionId);
  if (s) scopeFacility(req, s.facilityId);
  p = await resolvePendingIfDue(p);
  res.json(await paymentDTO(p, s));
}));

paymentsRouter.get('/payments', authenticate, requirePermission(P.PAYMENTS_VIEW), asyncHandler(async (req,res)=>{
  // simple scoped list
  const q = {};
  if (req.query.status) q.status = req.query.status;
  if (req.query.method) q.method = req.query.method;
  let list = await Payment.find(q).sort({ createdAt:-1 }).limit(200);
  const out = [];
  for (let p of list) {
    const s = await ParkingSession.findById(p.sessionId);
    if (!s) continue;
    try { scopeFacility(req, s.facilityId); } catch { continue; }
    if (req.query.lotId && String(s.facilityId) !== String(req.query.lotId)) continue;
    if (req.query.from && new Date(p.createdAt) < new Date(`${req.query.from}T00:00:00.000Z`)) continue;
    if (req.query.to && new Date(p.createdAt) > new Date(`${req.query.to}T23:59:59.999Z`)) continue;
    if (req.query.q) {
      const needle = String(req.query.q).toLowerCase();
      const hay = [p.transactionReference, s.ticketNumber].join(' ').toLowerCase();
      if (!hay.includes(needle)) continue;
    }
    p = await resolvePendingIfDue(p);
    out.push(await paymentDTO(p, s));
  }
  const page = Math.max(1, Number(req.query.page||1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize||20)));
  const slice = out.slice((page-1)*pageSize, (page-1)*pageSize + pageSize);
  res.json({ items: slice, page, pageSize, total: out.length });
}));

paymentsRouter.post('/payments/:id/void', authenticate, requirePermission(P.PAYMENTS_VOID), asyncHandler(async (req,res)=>{
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw new ApiError(422,'VALIDATION_ERROR','Reason required',{fields:{reason:'A reason is required'}});
  const p = await Payment.findById(req.params.id);
  if (!p) throw new ApiError(404,'NOT_FOUND','Payment not found');
  const s = await ParkingSession.findById(p.sessionId);
  if (s) scopeFacility(req, s.facilityId);
  if (p.status !== 'SUCCESS') throw new ApiError(409,'INVALID_STATE_TRANSITION','Only confirmed payments can be voided');
  if (s?.status === 'COMPLETED') throw new ApiError(409,'INVALID_STATE_TRANSITION','A completed session cannot be voided');
  p.status = 'REFUNDED';
  await p.save();
  await audit(req,'PAYMENT_VOIDED','payment',p._id,{reason, amount:p.amount}, s?.facilityId);
  res.json(await paymentDTO(p, s));
}));

