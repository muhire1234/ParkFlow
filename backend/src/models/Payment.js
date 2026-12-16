import mongoose from 'mongoose';

const paymentSchema = new mongoose.Schema(
  {
    sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSession', required: true, index: true },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'RWF' },
    method: { type: String, enum: ['CASH', 'MTN_MOMO', 'AIRTEL_MONEY', 'CARD', 'BANK'], required: true },
    status: { type: String, enum: ['PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED'], default: 'PENDING' },
    transactionReference: { type: String, required: true, unique: true },
    providerReference: { type: String, default: '' },
    maskedPhone: { type: String, default: '' },
    amountReceived: { type: Number },
    idempotencyKey: { type: String },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    failureReason: { type: String, default: '' },
    paidAt: { type: Date },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

paymentSchema.index({ sessionId: 1, status: 1, createdAt: -1 });
paymentSchema.index({ facilityId: 1, createdAt: -1 });

export const Payment = mongoose.model('Payment', paymentSchema);
