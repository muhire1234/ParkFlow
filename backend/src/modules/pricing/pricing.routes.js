import { Router } from 'express';
import { PricingRule } from '../../models/PricingRule.js';
import { authenticate, requirePermission, scopeFacility } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';

export const pricingRouter = Router();

function ruleDTO(r){
  return {
    id:String(r._id), lotId:String(r.facilityId), vehicleType:r.vehicleType,
    gracePeriodMinutes:r.gracePeriodMinutes, firstBlockMinutes:r.firstBlockMinutes, firstBlockPrice:r.firstBlockPrice,
    additionalBlockMinutes:r.additionalBlockMinutes, additionalBlockPrice:r.additionalBlockPrice,
    dailyMaxPrice:r.dailyMaxPrice ?? null, effectiveFrom:r.effectiveFrom, effectiveTo:r.effectiveTo ?? null,
    status:r.status, updatedAt:r.updatedAt,
  };
}
function computePrice(rule, durationMinutes) {
  const grace = rule.gracePeriodMinutes || 0;
  const effective = Math.max(0, durationMinutes - grace);
  let total = 0; const breakdown = [];
  let gracePeriodApplied = durationMinutes > 0 && grace > 0 && durationMinutes <= grace;
  let dailyMaxApplied = false;
  if (effective <= 0) return { total:0, breakdown:[{code:'GRACE',label:'Grace period',detail:`${grace} min free`,amount:0}], gracePeriodApplied:true, dailyMaxApplied:false };
  total += rule.firstBlockPrice;
  breakdown.push({ code:'FIRST', label:`First ${rule.firstBlockMinutes} min`, detail:`${rule.firstBlockMinutes} min`, amount: rule.firstBlockPrice });
  let remaining = Math.max(0, effective - rule.firstBlockMinutes); let blocks=0;
  while (remaining > 0) { blocks++; remaining -= rule.additionalBlockMinutes; }
  if (blocks>0){ const add = blocks*rule.additionalBlockPrice; total+=add; breakdown.push({code:'ADDITIONAL',label:'Additional time',detail:`${blocks} x ${rule.additionalBlockMinutes} min`,amount:add}); }
  if (rule.dailyMaxPrice != null && total > rule.dailyMaxPrice) { total = rule.dailyMaxPrice; dailyMaxApplied = true; breakdown.push({code:'DAILY_MAX',label:'Daily max applied',detail:'Cap reached',amount:0}); }
  return { total:Math.round(total), breakdown, gracePeriodApplied: grace>0, dailyMaxApplied };
}

pricingRouter.get('/pricing-rules', authenticate, requirePermission(P.PRICING_VIEW), asyncHandler(async (req,res)=>{
  const q = {};
  if (req.query.lotId) { scopeFacility(req, req.query.lotId); q.facilityId = req.query.lotId; }
  if (req.query.vehicleType) q.vehicleType = req.query.vehicleType;
  if (req.query.status) q.status = req.query.status;
  const list = await PricingRule.find(q).sort({ effectiveFrom:-1 });
  res.json(list.map(ruleDTO));
}));

pricingRouter.post('/pricing-rules', authenticate, requirePermission(P.PRICING_MANAGE), asyncHandler(async (req,res)=>{
  const b = req.body || {};
  if (!b.lotId) throw new ApiError(422,'VALIDATION_ERROR','lotId required',{fields:{lotId:'Required'}});
  scopeFacility(req, b.lotId);
  const rule = await PricingRule.create({ ...b, facilityId:b.lotId, createdBy:req.user._id, updatedBy:req.user._id, status: b.status || 'ACTIVE' });
  res.status(201).json(ruleDTO(rule));
}));

pricingRouter.patch('/pricing-rules/:id', authenticate, requirePermission(P.PRICING_MANAGE), asyncHandler(async (req,res)=>{
  const r = await PricingRule.findById(req.params.id);
  if (!r) throw new ApiError(404,'NOT_FOUND','Pricing rule not found');
  scopeFacility(req, r.facilityId);
  Object.assign(r, req.body || {}, { updatedBy:req.user._id });
  await r.save();
  res.json(ruleDTO(r));
}));

pricingRouter.post('/pricing-rules/preview', authenticate, requirePermission(P.PRICING_VIEW), asyncHandler(async (req,res)=>{
  const body = req.body || {};
  const rule = { gracePeriodMinutes:Number(body.gracePeriodMinutes||0), firstBlockMinutes:Number(body.firstBlockMinutes||60), firstBlockPrice:Number(body.firstBlockPrice||0), additionalBlockMinutes:Number(body.additionalBlockMinutes||30), additionalBlockPrice:Number(body.additionalBlockPrice||0), dailyMaxPrice: body.dailyMaxPrice==null?null:Number(body.dailyMaxPrice) };
  const out = computePrice(rule, Number(body.sampleMinutes||0));
  res.json({ sampleMinutes:Number(body.sampleMinutes||0), breakdown: out.breakdown, total: out.total, currency:'RWF' });
}));
