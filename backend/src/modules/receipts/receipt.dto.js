import { Receipt } from '../../models/Receipt.js';
import { ParkingSession } from '../../models/ParkingSession.js';
import { Payment } from '../../models/Payment.js';
import { Vehicle } from '../../models/Vehicle.js';
import { Facility } from '../../models/Facility.js';
import { Organization } from '../../models/Organization.js';
import { ParkingSlot } from '../../models/ParkingSlot.js';
import { User } from '../../models/User.js';

export async function receiptDTO(r) {
  const [s, p] = await Promise.all([ParkingSession.findById(r.sessionId), Payment.findById(r.paymentId)]);
  const [v, lot, slot, confirmer] = await Promise.all([
    s ? Vehicle.findById(s.vehicleId) : null,
    s ? Facility.findById(s.facilityId) : null,
    s ? ParkingSlot.findById(s.slotId) : null,
    p?.confirmedBy ? User.findById(p.confirmedBy) : (p?.initiatedBy ? User.findById(p.initiatedBy) : null),
  ]);
  const org = lot?.organizationId ? await Organization.findById(lot.organizationId) : null;
  return {
    id: String(r._id),
    receiptNumber: r.receiptNumber,
    ticketNumber: s?.ticketNumber || '',
    sessionId: String(r.sessionId),
    lotName: lot?.name || '',
    organizationName: org?.name || lot?.name || 'ParkFlow',
    vehicle: { plateNumber: v?.displayPlate || v?.plateNumber || '', vehicleType: v?.vehicleType || '' },
    slotNumber: slot?.slotNumber || '',
    entryTime: s?.entryTime || null,
    exitTime: s?.exitTime || null,
    durationMinutes: s?.durationMinutes || 0,
    breakdown: (s?.checkout?.breakdown || []).map((b) => ({ label: b.label, amount: b.amount })),
    total: p?.amount || s?.checkout?.total || 0,
    currency: p?.currency || 'RWF',
    payment: { method: p?.method || '', transactionReference: p?.transactionReference || '', paidAt: p?.paidAt || r.issuedAt, confirmedBy: confirmer?.name || '' },
    issuedAt: r.issuedAt,
    reprintCount: r.reprintCount || 0,
  };
}
