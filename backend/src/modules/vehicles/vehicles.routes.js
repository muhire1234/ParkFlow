import { Router } from 'express';
import { Vehicle } from '../../models/Vehicle.js';
import { ParkingSession } from '../../models/ParkingSession.js';
import { authenticate, requirePermission } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiError } from '../../utils/ApiError.js';
import { P } from '../../utils/permissions.js';

export const vehiclesRouter = Router();
const normPlate = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

vehiclesRouter.get('/vehicles', authenticate, requirePermission(P.VEHICLES_VIEW), asyncHandler(async (req,res)=>{
  const q = {};
  if (req.query.q) { const rx = new RegExp(String(req.query.q).trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'); q.$or=[{plateNumber:rx},{displayPlate:rx},{ownerPhone:rx},{ownerName:rx}]; }
  const list = await Vehicle.find(q).sort({ updatedAt:-1 }).limit(200);
  const items = await Promise.all(list.map(async v=>({ id:String(v._id), plateNumber:v.plateNumber, displayPlate:v.displayPlate||v.plateNumber, vehicleType:v.vehicleType, ownerName:v.ownerName||'', ownerPhone:v.ownerPhone||'', visits: await ParkingSession.countDocuments({ vehicleId:v._id }) })));
  const page=Math.max(1,Number(req.query.page||1)); const pageSize=Math.min(100,Number(req.query.pageSize||20));
  res.json({ items: items.slice((page-1)*pageSize,(page-1)*pageSize+pageSize), page, pageSize, total: items.length });
}));

vehiclesRouter.post('/vehicles', authenticate, requirePermission(P.VEHICLES_MANAGE), asyncHandler(async (req,res)=>{
  const plate = normPlate(req.body?.plateNumber);
  if (!plate) throw new ApiError(422,'VALIDATION_ERROR','Plate required',{fields:{plateNumber:'Required'}});
  const exists = await Vehicle.findOne({ plateNumber: plate });
  if (exists) throw new ApiError(409,'DUPLICATE_VEHICLE','Vehicle already registered');
  const v = await Vehicle.create({ plateNumber: plate, displayPlate:String(req.body.plateNumber).toUpperCase().trim(), vehicleType:req.body.vehicleType||'CAR', ownerName:req.body.ownerName||'', ownerPhone:req.body.customerPhone||req.body.ownerPhone||'' });
  res.status(201).json({ id:String(v._id), plateNumber:v.plateNumber, displayPlate:v.displayPlate, vehicleType:v.vehicleType, ownerName:v.ownerName, ownerPhone:v.ownerPhone });
}));

vehiclesRouter.get('/vehicles/:id', authenticate, requirePermission(P.VEHICLES_VIEW), asyncHandler(async (req,res)=>{
  const v = await Vehicle.findById(req.params.id); if(!v) throw new ApiError(404,'NOT_FOUND','Vehicle not found');
  res.json({ id:String(v._id), plateNumber:v.plateNumber, displayPlate:v.displayPlate, vehicleType:v.vehicleType, ownerName:v.ownerName, ownerPhone:v.ownerPhone, visits: await ParkingSession.countDocuments({ vehicleId:v._id }) });
}));

vehiclesRouter.get('/vehicles/:id/sessions', authenticate, requirePermission(P.SESSIONS_VIEW), asyncHandler(async (req,res)=>{
  const sessions = await ParkingSession.find({ vehicleId:req.params.id }).sort({ entryTime:-1 }).limit(100);
  res.json({ items: sessions.map(s=>({ id:String(s._id), ticketNumber:s.ticketNumber, status:s.status, entryTime:s.entryTime, exitTime:s.exitTime, amountDue:s.amountDue })), page:1, pageSize:sessions.length, total:sessions.length });
}));
