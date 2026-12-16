import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/utils/tokens.js';
import { permissionsForRole } from '../src/utils/permissions.js';
import { User } from '../src/models/User.js';
import { Organization } from '../src/models/Organization.js';
import { Facility } from '../src/models/Facility.js';
import { ParkingSlot } from '../src/models/ParkingSlot.js';
import { ParkingSession } from '../src/models/ParkingSession.js';
import { Payment } from '../src/models/Payment.js';
import { Vehicle } from '../src/models/Vehicle.js';
import { AuditLog } from '../src/models/AuditLog.js';

const now = new Date().toISOString();
const chain = (value) => {
  const rows = Array.isArray(value) ? value.slice() : [];
  rows.sort = () => rows;
  rows.limit = () => rows;
  rows.lean = () => rows;
  return rows;
};

test('GET /api/v1/dashboard/summary returns real PLATFORM metrics for SUPER_ADMIN', async (t) => {
  const originals = {
    findUser: User.findById,
    countUser: User.countDocuments,
    aggregateUser: User.aggregate,
    countOrg: Organization.countDocuments,
    countFacility: Facility.countDocuments,
    countSession: ParkingSession.countDocuments,
    countVehicle: Vehicle.countDocuments,
    findSlot: ParkingSlot.find,
    findPayment: Payment.find,
    findOrg: Organization.find,
    findAudit: AuditLog.find,
  };

  User.findById = async () => ({ _id: 'superadmin', role: 'SUPER_ADMIN', status: 'ACTIVE', permissions: permissionsForRole('SUPER_ADMIN') });
  Organization.countDocuments = async (q) => (!q ? 2 : q.status === 'ACTIVE' ? 1 : 1);
  Facility.countDocuments = async (q) => (!q ? 3 : q.status === 'ACTIVE' ? 2 : 1);
  User.countDocuments = async (q) => (!q ? 5 : q.status === 'ACTIVE' ? 4 : 1);
  ParkingSession.countDocuments = async (q) => (!q ? 9 : q.status?.$in ? 2 : 7);
  Vehicle.countDocuments = async () => 8;
  User.aggregate = async () => [{ _id: 'SUPER_ADMIN', count: 1 }, { _id: 'MANAGER', count: 2 }];
  ParkingSlot.find = () => chain([
    { status: 'AVAILABLE' }, { status: 'AVAILABLE' }, { status: 'OCCUPIED' }, { status: 'OUT_OF_SERVICE' },
  ]);
  Payment.find = ({ status }) => chain(status === 'SUCCESS'
    ? [{ method: 'CASH', amount: 1000, paidAt: now }, { method: 'MTN_MOMO', amount: 500, paidAt: now }]
    : status === 'PENDING'
      ? [{ amount: 300, createdAt: now }]
      : []);
  Organization.find = () => chain([{ _id: 'o1', name: 'Acme Parking', status: 'ACTIVE', createdAt: now }]);
  AuditLog.find = () => chain([{ _id: 'a1', action: 'SESSION_CREATED', entityType: 'session', actorName: 'Admin', createdAt: now }]);

  t.after(() => {
    User.findById = originals.findUser;
    User.countDocuments = originals.countUser;
    User.aggregate = originals.aggregateUser;
    Organization.countDocuments = originals.countOrg;
    Facility.countDocuments = originals.countFacility;
    ParkingSession.countDocuments = originals.countSession;
    Vehicle.countDocuments = originals.countVehicle;
    ParkingSlot.find = originals.findSlot;
    Payment.find = originals.findPayment;
    Organization.find = originals.findOrg;
    AuditLog.find = originals.findAudit;
  });

  const app = createApp();
  const token = signAccessToken({ _id: 'superadmin', role: 'SUPER_ADMIN' });
  const res = await request(app).get('/api/v1/dashboard/summary').set('Authorization', `Bearer ${token}`);

  assert.equal(res.status, 200);
  assert.equal(res.body.kind, 'PLATFORM');
  assert.deepEqual(res.body.organizations, { total: 2, active: 1, suspended: 1 });
  assert.equal(res.body.lots, 3);
  assert.equal(res.body.users, 5);
  assert.deepEqual(res.body.sessions, { total: 9, active: 2, completed: 7 });
  assert.equal(res.body.vehicles, 8);
  assert.deepEqual(res.body.spaces, { total: 4, available: 2, occupied: 1, outOfService: 1 });
  assert.equal(res.body.confirmedRevenue, 1500);
  assert.equal(res.body.cashRevenue, 1000);
  assert.equal(res.body.mobileMoneyRevenue, 500);
  assert.deepEqual(res.body.pendingPayments, { count: 1, amount: 300 });
  assert.deepEqual(res.body.failedPayments, { count: 0 });
  assert.deepEqual(res.body.staffByRole, { SUPER_ADMIN: 1, MANAGER: 2 });
  assert.equal(res.body.recent.length, 1);
  assert.equal(res.body.recent[0].name, 'Acme Parking');
  assert.equal(res.body.recentActivity.length, 1);
});
