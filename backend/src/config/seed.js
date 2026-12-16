import dotenv from 'dotenv';
dotenv.config();
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from './db.js';
import { Organization } from '../models/Organization.js';
import { User } from '../models/User.js';
import { Facility } from '../models/Facility.js';
import { ParkingSlot } from '../models/ParkingSlot.js';
import { PricingRule } from '../models/PricingRule.js';
import { Setting } from '../models/Setting.js';
import { permissionsForRole } from '../utils/permissions.js';

const reset = process.argv.includes('--reset');

async function run() {
  await connectDb();
  if (reset) {
    const collections = ['payments','receipts','parkingsessions','parkingslots','vehicles','pricingrules','auditlogs','users','facilities','organizations','settings'];
    for (const name of collections) {
      if (mongoose.connection.collections[name]) await mongoose.connection.collections[name].deleteMany({});
    }
    console.log('Cleared collections');
  }

  let org = await Organization.findOne({ name: 'ParkFlow Demo Org' });
  if (!org) org = await Organization.create({ name: 'ParkFlow Demo Org', status: 'ACTIVE', contactEmail: 'owner@parkflow.demo', contactPhone: '+250700000000' });

  let lot1 = await Facility.findOne({ name: 'Kigali City Center Lot' });
  if (!lot1) lot1 = await Facility.create({ name: 'Kigali City Center Lot', address: 'KN 4 Ave, Kigali', description: 'Main downtown lot', organizationId: org._id, timezone: 'Africa/Kigali', status: 'ACTIVE' });
  let lot2 = await Facility.findOne({ name: 'Airport Parking' });
  if (!lot2) lot2 = await Facility.create({ name: 'Airport Parking', address: 'Kigali International Airport', description: 'Airport lot', organizationId: org._id, timezone: 'Africa/Kigali', status: 'ACTIVE' });

  const slotDefs = [
    ...Array.from({length: 8}, (_,i)=>({ facilityId: lot1._id, slotNumber:`A-${String(i+1).padStart(2,'0')}`, zone:'A', vehicleType: i<6?'CAR':'MOTORCYCLE' })),
    ...Array.from({length: 4}, (_,i)=>({ facilityId: lot1._id, slotNumber:`B-${String(i+1).padStart(2,'0')}`, zone:'B', vehicleType:'ANY' })),
    ...Array.from({length: 6}, (_,i)=>({ facilityId: lot2._id, slotNumber:`P-${String(i+1).padStart(2,'0')}`, zone:'P', vehicleType: i<4?'CAR':'TRUCK' })),
  ];
  for (const s of slotDefs) {
    await ParkingSlot.updateOne({ facilityId: s.facilityId, slotNumber: s.slotNumber }, { $setOnInsert: { ...s, status:'AVAILABLE', version:0 } }, { upsert: true });
  }

  const users = [
    { name:'Super Admin', email:'superadmin@parkflow.demo', phone:'+250700000001', role:'SUPER_ADMIN', assignedFacilityIds:[] },
    { name:'Paul Owner', email:'owner@parkflow.demo', phone:'+250700000002', role:'PARKING_OWNER', assignedFacilityIds:[lot1._id, lot2._id] },
    { name:'Mariam Manager', email:'manager@parkflow.demo', phone:'+250700000003', role:'MANAGER', assignedFacilityIds:[lot1._id] },
    { name:'Alex Attendant', email:'attendant@parkflow.demo', phone:'+250700000004', role:'ATTENDANT', assignedFacilityIds:[lot1._id] },
    { name:'Claire Cashier', email:'cashier@parkflow.demo', phone:'+250700000005', role:'CASHIER', assignedFacilityIds:[lot1._id] },
  ];
  const defaultPassword = 'Parkflow@123';
  for (const u of users) {
    const existing = await User.findOne({ email: u.email });
    if (!existing) {
      await User.create({
        ...u,
        organizationId: u.role === 'SUPER_ADMIN' ? null : org._id,
        status:'ACTIVE',
        permissions: permissionsForRole(u.role),
        passwordHash: await bcrypt.hash(defaultPassword, 10),
      });
      console.log('Created user', u.email);
    } else {
      // ensure permissions/assignments up to date
      existing.permissions = permissionsForRole(u.role);
      existing.assignedFacilityIds = u.assignedFacilityIds;
      existing.organizationId = u.role === 'SUPER_ADMIN' ? null : org._id;
      existing.status = 'ACTIVE';
      await existing.save();
      console.log('Updated user', u.email);
    }
  }

  const pricingDefs = [
    { facilityId: lot1._id, vehicleType:'CAR', gracePeriodMinutes:10, firstBlockMinutes:60, firstBlockPrice:500, additionalBlockMinutes:30, additionalBlockPrice:200, dailyMaxPrice:5000 },
    { facilityId: lot1._id, vehicleType:'MOTORCYCLE', gracePeriodMinutes:10, firstBlockMinutes:60, firstBlockPrice:200, additionalBlockMinutes:30, additionalBlockPrice:100, dailyMaxPrice:2000 },
    { facilityId: lot1._id, vehicleType:'TRUCK', gracePeriodMinutes:10, firstBlockMinutes:60, firstBlockPrice:1000, additionalBlockMinutes:30, additionalBlockPrice:500, dailyMaxPrice:10000 },
    { facilityId: lot2._id, vehicleType:'CAR', gracePeriodMinutes:10, firstBlockMinutes:60, firstBlockPrice:800, additionalBlockMinutes:30, additionalBlockPrice:300, dailyMaxPrice:8000 },
  ];
  for (const p of pricingDefs) {
    const exists = await PricingRule.findOne({ facilityId: p.facilityId, vehicleType: p.vehicleType, status:'ACTIVE' });
    if (!exists) await PricingRule.create({ ...p, status:'ACTIVE', effectiveFrom: new Date() });
  }

  await Setting.updateOne({ key:'policy' }, { $set: { value: { requireCustomerPhone:false, requirePhotos:false, allowPhotoException:true, longSessionMinutes:240, currency:'RWF', timezone:'Africa/Kigali', capabilities:{ socialLogin:false, notifications:false } } } }, { upsert:true });
  await Setting.updateOne({ key:'paymentMethods' }, { $set: { value: [
    { method:'CASH', enabled:true, status:'ACTIVE' },
    { method:'MTN_MOMO', enabled:true, status:'SIMULATED' },
    { method:'AIRTEL_MONEY', enabled:true, status:'SIMULATED' },
    { method:'CARD', enabled:false, status:'DISABLED' },
    { method:'BANK', enabled:false, status:'DISABLED' },
  ] } }, { upsert:true });

  console.log('Seed complete. Dev password for all seeded users:', defaultPassword);
  console.log('Facilities:', lot1.name, ',', lot2.name);
  await disconnectDb();
}

run().catch(async (e) => { console.error(e); await disconnectDb().catch(()=>{}); process.exit(1); });
