import { Router } from 'express';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { P } from '../../utils/permissions.js';
import { ParkingSlot } from '../../models/ParkingSlot.js';
import { ParkingSession } from '../../models/ParkingSession.js';
import { Payment } from '../../models/Payment.js';
import { Facility } from '../../models/Facility.js';
import { Vehicle } from '../../models/Vehicle.js';
import { Organization } from '../../models/Organization.js';
import { User } from '../../models/User.js';
import { AuditLog } from '../../models/AuditLog.js';

export const reportsRouter = Router();

function dayKey(d){ const dt=new Date(d); return dt.toISOString().slice(0,10); }
function inRange(date, from, to){ const k=dayKey(date); return (!from || k>=from) && (!to || k<=to); }

async function scopedLotIds(user, lotId){
  if (lotId) { scopeFacility({user}, lotId); return [String(lotId)]; }
  if (user.role === 'SUPER_ADMIN') return (await Facility.find()).map(f=>String(f._id));
  if (user.role === 'PARKING_OWNER') return (await Facility.find({ organizationId:user.organizationId })).map(f=>String(f._id));
  return (user.assignedFacilityIds||[]).map(String);
}

reportsRouter.get('/dashboard/summary', authenticate, requirePermission(P.DASHBOARD_VIEW), asyncHandler(async (req,res)=>{
  if (req.user.role === 'SUPER_ADMIN') {
    const from = req.query.from || new Date().toISOString().slice(0,10);
    const to = req.query.to || from;
    const [
      orgTotal, orgActive, orgSuspended,
      lotsTotal, lotsActive, lotsInactive,
      usersTotal, usersActive, usersDisabled,
      sessionsTotal, sessionsActive, sessionsCompleted,
      vehiclesTotal, staffGroups,
      slots, successPayments, pendingPayments, failedPayments,
      recentOrgs, auditLogs,
    ] = await Promise.all([
      Organization.countDocuments(),
      Organization.countDocuments({ status:'ACTIVE' }),
      Organization.countDocuments({ status:'SUSPENDED' }),
      Facility.countDocuments(),
      Facility.countDocuments({ status:'ACTIVE' }),
      Facility.countDocuments({ status:'INACTIVE' }),
      User.countDocuments(),
      User.countDocuments({ status:'ACTIVE' }),
      User.countDocuments({ status:'DISABLED' }),
      ParkingSession.countDocuments(),
      ParkingSession.countDocuments({ status:{ $in:['ACTIVE','PAID'] } }),
      ParkingSession.countDocuments({ status:'COMPLETED' }),
      Vehicle.countDocuments(),
      User.aggregate([{ $group: { _id:'$role', count:{ $sum:1 } } }]),
      ParkingSlot.find().lean(),
      Payment.find({ status:'SUCCESS' }).lean(),
      Payment.find({ status:'PENDING' }).lean(),
      Payment.find({ status:'FAILED' }).lean(),
      Organization.find().sort({ createdAt:-1 }).limit(8).lean(),
      AuditLog.find().sort({ createdAt:-1 }).limit(10).lean(),
    ]);

    const confirmed = successPayments.filter((p) => inRange(p.paidAt || p.createdAt, from, to));
    const failedToday = failedPayments.filter((p) => inRange(p.createdAt, from, to));
    const by = { CASH:0, MTN_MOMO:0, AIRTEL_MONEY:0, CARD:0, BANK:0 };
    for (const p of confirmed) by[p.method] = (by[p.method] || 0) + p.amount;
    const confirmedRevenue = confirmed.reduce((a,p)=>a+p.amount,0);
    const spaces = {
      total: slots.length,
      available: slots.filter((s) => s.status === 'AVAILABLE').length,
      occupied: slots.filter((s) => s.status === 'OCCUPIED').length,
      outOfService: slots.filter((s) => s.status === 'OUT_OF_SERVICE').length,
    };
    const staffByRole = {};
    for (const g of staffGroups) staffByRole[g._id] = g.count;
    const recent = await Promise.all(recentOrgs.map(async (o) => ({
      id:String(o._id), name:o.name, status:o.status, createdAt:o.createdAt,
      lots: await Facility.countDocuments({ organizationId:o._id }),
      users: await User.countDocuments({ organizationId:o._id }),
    })));
    const actionLabel = {
      SESSION_CREATED:'Vehicle entry recorded', CHECKOUT_STARTED:'Checkout requested', SESSION_COMPLETED:'Session completed',
      PAYMENT_SUCCEEDED:'Payment confirmed', PAYMENT_FAILED:'Payment failed', PAYMENT_REQUESTED:'Payment requested',
      PAYMENT_VOIDED:'Payment voided', SESSION_CANCELLED:'Session cancelled', MANUAL_COMPLETION:'Session completed by override',
    };
    const recentActivity = auditLogs.map((a) => ({
      id:String(a._id), type:a.entityType === 'payment' ? 'PAYMENT' : 'ENTRY',
      at:a.createdAt, message:`${actionLabel[a.action] || a.action}${a.actorName ? ` by ${a.actorName}` : ''}`,
    }));
    const alerts = [];
    if (orgSuspended) alerts.push({ id:'org-suspended', severity:'warning', title:`${orgSuspended} suspended organization${orgSuspended > 1 ? 's' : ''}`, body:'Their staff cannot operate until reactivated.' });
    if (failedToday.length) alerts.push({ id:'platform-failed', severity:'danger', title:`${failedToday.length} failed payment${failedToday.length > 1 ? 's' : ''}`, body:'Review failed attempts across locations.' });
    if (!orgTotal) alerts.push({ id:'no-orgs', severity:'info', title:'No organizations yet', body:'Create an organization to start using the platform.' });

    return res.json({
      kind:'PLATFORM', generatedAt:new Date().toISOString(), from, to, currency:'RWF', basis:'CONFIRMED',
      organizations:{ total:orgTotal, active:orgActive, suspended:orgSuspended },
      lots:lotsTotal, lotsActive, lotsInactive,
      users:usersTotal, usersActive, usersDisabled, staffByRole,
      sessions:{ total:sessionsTotal, active:sessionsActive, completed:sessionsCompleted },
      vehicles:vehiclesTotal, spaces,
      confirmedRevenue, cashRevenue:by.CASH, mobileMoneyRevenue:by.MTN_MOMO + by.AIRTEL_MONEY,
      averageTicket: confirmed.length ? Math.round(confirmedRevenue / confirmed.length) : 0,
      pendingPayments:{ count:pendingPayments.length, amount:pendingPayments.reduce((a,p)=>a+p.amount,0) },
      failedPayments:{ count:failedToday.length },
      revenueByMethod:[{method:'CASH',amount:by.CASH},{method:'MTN_MOMO',amount:by.MTN_MOMO},{method:'AIRTEL_MONEY',amount:by.AIRTEL_MONEY}],
      recent, recentActivity, alerts,
    });
  }
  const lotIds = await scopedLotIds(req.user, req.query.lotId);
  const from = req.query.from || new Date().toISOString().slice(0,10);
  const to = req.query.to || from;
  const slots = await ParkingSlot.find({ facilityId: { $in: lotIds } });
  const sessions = await ParkingSession.find({ facilityId: { $in: lotIds } }).sort({ entryTime:-1 }).limit(1000);
  const payments = await Payment.find({ facilityId: { $in: lotIds } }).sort({ createdAt:-1 }).limit(1000);

  const confirmed = payments.filter(p=>p.status==='SUCCESS' && inRange(p.paidAt || p.createdAt, from, to));
  const by = { CASH:0, MTN_MOMO:0, AIRTEL_MONEY:0, CARD:0, BANK:0 };
  for (const p of confirmed) by[p.method] = (by[p.method]||0) + p.amount;
  const total = confirmed.reduce((a,p)=>a+p.amount,0);
  const pending = payments.filter(p=>p.status==='PENDING');
  const failed = payments.filter(p=>p.status==='FAILED' && inRange(p.createdAt, from, to));
  const awaiting = sessions.filter(s=>['EXIT_PENDING','PAYMENT_FAILED'].includes(s.status));
  const parked = (s) => !['COMPLETED','CANCELLED'].includes(s.status);
  const longSessions = sessions.filter(s=>parked(s) && (Date.now() - new Date(s.entryTime).getTime()) > 240*60000).length;
  const awaitingExit = sessions.filter(s=>s.status==='PAID').length;
  const vehiclesToday = sessions.filter(s=>inRange(s.entryTime, from, to)).length;
  const recent = [];
  for (const s of sessions.slice(0,8)) {
    const v = await Vehicle.findById(s.vehicleId);
    const slot = slots.find(sl=>String(sl._id)===String(s.slotId));
    recent.push({ id:`${s._id}-in`, type:'ENTRY', at:s.entryTime, sessionId:String(s._id), message:`${v?.displayPlate||v?.plateNumber||'Vehicle'} entered ${slot?.slotNumber||''}` });
  }
  const alerts = [];
  if (failed.length) alerts.push({ id:'al1', severity:'danger', title:`${failed.length} failed payment${failed.length>1?'s':''}`, body:'Review failed attempts in Payments.' });
  if (longSessions) alerts.push({ id:'al2', severity:'warning', title:`${longSessions} long session${longSessions>1?'s':''}`, body:'Parked more than 4 hours.' });
  if (awaiting.length) alerts.push({ id:'al3', severity:'info', title:`${awaiting.length} awaiting settlement`, body:'Vehicles exited but payment is not confirmed yet.' });
  if (awaitingExit) alerts.push({ id:'al4', severity:'info', title:`${awaitingExit} paid, awaiting exit`, body:'Payment is confirmed; an attendant must confirm the vehicle has left.' });

  res.json({
    kind:'LOT', lotId: req.query.lotId || null, from, to, currency:'RWF', generatedAt:new Date().toISOString(), basis:'CONFIRMED',
    spaces: { total:slots.length, available:slots.filter(s=>s.status==='AVAILABLE').length, occupied:slots.filter(s=>s.status==='OCCUPIED').length, outOfService:slots.filter(s=>s.status==='OUT_OF_SERVICE').length },
    vehiclesToday, activeSessions: sessions.filter(parked).length, awaitingExit,
    confirmedRevenue: total, cashRevenue: by.CASH, mobileMoneyRevenue: by.MTN_MOMO + by.AIRTEL_MONEY, averageTicket: confirmed.length?Math.round(total/confirmed.length):0,
    pendingPayments: { count: pending.length + awaiting.length, amount: pending.reduce((a,p)=>a+p.amount,0) + awaiting.reduce((a,s)=>a+(s.amountDue||0),0) },
    failedPayments: { count: failed.length }, longSessions,
    revenueByMethod: [{method:'CASH',amount:by.CASH},{method:'MTN_MOMO',amount:by.MTN_MOMO},{method:'AIRTEL_MONEY',amount:by.AIRTEL_MONEY}],
    revenueByDay: [], occupancyTrend: [], recentActivity: recent, alerts,
    cashier: { queueCount: awaiting.length + pending.length, pendingCount: pending.length, cashConfirmedToday: by.CASH },
  });
}));

reportsRouter.get('/reports/daily', authenticate, requirePermission(P.REPORTS_VIEW), asyncHandler(async (req,res)=>{
  const lotIds = await scopedLotIds(req.user, req.query.lotId);
  const d = req.query.date || new Date().toISOString().slice(0,10);
  const sessions = await ParkingSession.find({ facilityId: { $in: lotIds } });
  const payments = await Payment.find({ facilityId: { $in: lotIds }, status:'SUCCESS' });
  const pays = payments.filter(p=>inRange(p.paidAt||p.createdAt,d,d));
  const by = { CASH:0, MTN_MOMO:0, AIRTEL_MONEY:0, CARD:0, BANK:0 };
  for (const p of pays) by[p.method]=(by[p.method]||0)+p.amount;
  res.json({ date:d, lotId:req.query.lotId||null, currency:'RWF', basis:'CONFIRMED', generatedAt:new Date().toISOString(), sessionsStarted:sessions.filter(s=>dayKey(s.entryTime)===d).length, sessionsCompleted:sessions.filter(s=>s.status==='COMPLETED' && s.exitTime && dayKey(s.exitTime)===d).length, confirmedRevenue:pays.reduce((a,p)=>a+p.amount,0), byMethod:by, paymentCount:pays.length });
}));

reportsRouter.get('/reports/revenue', authenticate, requirePermission(P.REPORTS_VIEW), asyncHandler(async (req,res)=>{
  const lotIds = await scopedLotIds(req.user, req.query.lotId);
  const from = req.query.from || new Date(Date.now()-6*86400000).toISOString().slice(0,10);
  const to = req.query.to || new Date().toISOString().slice(0,10);
  const payments = await Payment.find({ facilityId:{ $in: lotIds }, status:'SUCCESS' });
  const inr = payments.filter(p=>inRange(p.paidAt||p.createdAt, from, to));
  const by = { CASH:0, MTN_MOMO:0, AIRTEL_MONEY:0, CARD:0, BANK:0 };
  for (const p of inr) by[p.method]=(by[p.method]||0)+p.amount;
  res.json({ from,to, lotId:req.query.lotId||null, currency:'RWF', basis:'CONFIRMED', generatedAt:new Date().toISOString(), confirmedRevenue: inr.reduce((a,p)=>a+p.amount,0), byMethod:by, count:inr.length });
}));

reportsRouter.get('/reports/occupancy', authenticate, requirePermission(P.REPORTS_VIEW), asyncHandler(async (_req,res)=>{ res.json({ items:[], generatedAt:new Date().toISOString() }); }));
reportsRouter.get('/reports/attendants', authenticate, requirePermission(P.REPORTS_VIEW), asyncHandler(async (_req,res)=>{ res.json({ items:[], generatedAt:new Date().toISOString() }); }));
reportsRouter.get('/reports/sessions', authenticate, requirePermission(P.REPORTS_VIEW), asyncHandler(async (_req,res)=>{ res.json({ items:[], generatedAt:new Date().toISOString() }); }));
