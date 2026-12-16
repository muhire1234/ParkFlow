import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/utils/tokens.js';
import { permissionsForRole } from '../src/utils/permissions.js';
import { User } from '../src/models/User.js';
import { ParkingSession } from '../src/models/ParkingSession.js';
import { Payment } from '../src/models/Payment.js';
import { Receipt } from '../src/models/Receipt.js';
import { Setting } from '../src/models/Setting.js';
import { IdempotencyRecord } from '../src/models/IdempotencyRecord.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { ParkingSlot } from '../src/models/ParkingSlot.js';
import { Vehicle } from '../src/models/Vehicle.js';
import { Facility } from '../src/models/Facility.js';

// Array-based chain so both `.sort().limit()` query builders and plain `await Model.find()` work.
const chain = (value) => {
  const rows = Array.isArray(value) ? value.slice() : [];
  rows.sort = () => rows;
  rows.limit = () => rows;
  rows.lean = () => rows;
  return rows;
};

function makeUser(id, role) {
  return { _id: id, name: role, role, status: 'ACTIVE', assignedFacilityIds: ['f1'], permissions: permissionsForRole(role) };
}

function installStubs(t, { status = 'EXIT_PENDING' } = {}) {
  const users = {
    cashier: makeUser('cashier', 'CASHIER'),
    attendant: makeUser('attendant', 'ATTENDANT'),
    manager: makeUser('manager', 'MANAGER'),
    owner: makeUser('owner', 'PARKING_OWNER'),
  };
  const state = { slotUpdates: [], audits: [], paymentsCreated: [] };
  const session = {
    _id: 's1', facilityId: 'f1', slotId: 'slot1', vehicleId: 'v1', ticketNumber: 'PKG-TEST-1',
    status, entryTime: new Date(Date.now() - 3600_000), exitTime: new Date(), durationMinutes: 60,
    checkout: { total: 2300, enabledPaymentMethods: ['CASH', 'MTN_MOMO'] }, amountDue: 2300, currency: 'RWF',
    receiptId: null, saves: 0,
    async save() { this.saves += 1; return this; },
  };

  const originals = {
    findUser: User.findById,
    findSession: ParkingSession.findById,
    findSessions: ParkingSession.find,
    findOnePayment: Payment.findOne,
    createPayment: Payment.create,
    findPayments: Payment.find,
    findSetting: Setting.findOne,
    findReceipt: Receipt.findOne,
    createReceipt: Receipt.create,
    findIdem: IdempotencyRecord.findOne,
    createIdem: IdempotencyRecord.create,
    createAudit: AuditLog.create,
    updateSlot: ParkingSlot.findByIdAndUpdate,
    findVehicle: Vehicle.findById,
    findFacility: Facility.findById,
    findSlot: ParkingSlot.findById,
  };

  User.findById = async (id) => users[String(id)] || null;
  ParkingSession.findById = async (id) => (String(id) === 's1' ? session : null);
  ParkingSession.find = () => chain([]);
  Payment.findOne = async (q) => (q?.status === 'SUCCESS' && session.status === 'PAID' ? { _id: 'p1' } : null);
  Payment.create = async (data) => {
    const p = { _id: `p${state.paymentsCreated.length + 1}`, ...data, async save() { return this; } };
    state.paymentsCreated.push(p);
    return p;
  };
  Payment.find = () => chain([]);
  Setting.findOne = async () => ({ value: [{ method: 'CASH', enabled: true }, { method: 'MTN_MOMO', enabled: true }] });
  Receipt.findOne = async () => null;
  Receipt.create = async (data) => ({ _id: 'r1', ...data });
  IdempotencyRecord.findOne = async () => null;
  IdempotencyRecord.create = async () => ({});
  AuditLog.create = async (data) => { state.audits.push(data); return data; };
  ParkingSlot.findByIdAndUpdate = async (...args) => { state.slotUpdates.push(args); return {}; };
  Vehicle.findById = async () => ({ _id: 'v1', plateNumber: 'RAD123A', displayPlate: 'RAD 123 A', vehicleType: 'CAR', ownerName: 'A', ownerPhone: '0788123456' });
  Facility.findById = async () => ({ _id: 'f1', name: 'Main Lot' });
  ParkingSlot.findById = async () => ({ _id: 'slot1', slotNumber: 'A1' });

  t.after(() => {
    Object.assign(User, { findById: originals.findUser });
    Object.assign(ParkingSession, { findById: originals.findSession, find: originals.findSessions });
    Object.assign(Payment, { findOne: originals.findOnePayment, create: originals.createPayment, find: originals.findPayments });
    Setting.findOne = originals.findSetting;
    Receipt.findOne = originals.findReceipt;
    Receipt.create = originals.createReceipt;
    IdempotencyRecord.findOne = originals.findIdem;
    IdempotencyRecord.create = originals.createIdem;
    AuditLog.create = originals.createAudit;
    ParkingSlot.findByIdAndUpdate = originals.updateSlot;
    ParkingSlot.findById = originals.findSlot;
    Vehicle.findById = originals.findVehicle;
    Facility.findById = originals.findFacility;
  });

  return { session, state, users };
}

const app = createApp();
const auth = (id, role) => ({ Authorization: `Bearer ${signAccessToken({ _id: id, role })}` });
const payCash = (id, role) => request(app).post('/api/v1/parking-sessions/s1/payments')
  .set(auth(id, role)).send({ method: 'CASH', amount: 2300, amountReceived: 2300 });

test('cash confirmation records payment only; the space stays occupied until physical exit', async (t) => {
  const { session, state } = installStubs(t);
  const res = await payCash('cashier', 'CASHIER');
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'SUCCESS');
  assert.equal(session.status, 'PAID');
  assert.equal(session.receiptId, 'r1');
  assert.equal(state.slotUpdates.length, 0, 'slot must not be released by payment');
  assert.ok(state.audits.some((a) => a.action === 'PAYMENT_SUCCEEDED'));
  assert.ok(!state.audits.some((a) => a.action === 'SESSION_COMPLETED'));
});

test('attendant confirms physical exit after payment and releases the slot', async (t) => {
  const { session, state } = installStubs(t, { status: 'PAID' });
  const res = await request(app).post('/api/v1/parking-sessions/s1/complete')
    .set(auth('attendant', 'ATTENDANT')).send({ reason: 'Vehicle departed after payment' });
  assert.equal(res.status, 200);
  assert.equal(session.status, 'COMPLETED');
  assert.equal(state.slotUpdates.length, 1);
  assert.ok(state.audits.some((a) => a.action === 'SESSION_COMPLETED'));
});

test('manager is read-only and cannot collect or confirm a payment', async (t) => {
  installStubs(t);
  const res = await payCash('manager', 'MANAGER');
  assert.equal(res.status, 403);
});

test('attendant cannot take payment', async (t) => {
  installStubs(t);
  assert.equal((await payCash('attendant', 'ATTENDANT')).status, 403);
});

test('cashier cannot confirm physical exit', async (t) => {
  const { session } = installStubs(t, { status: 'PAID' });
  const res = await request(app).post('/api/v1/parking-sessions/s1/complete')
    .set(auth('cashier', 'CASHIER')).send({ reason: 'Vehicle departed after payment' });
  assert.equal(res.status, 403);
  assert.equal(session.status, 'PAID');
});

test('payment queue route resolves to the queue handler, not the :id detail handler', async (t) => {
  installStubs(t);
  const res = await request(app).get('/api/v1/payments/queue').set(auth('cashier', 'CASHIER'));
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, []);
});
