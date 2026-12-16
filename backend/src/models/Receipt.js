import mongoose from 'mongoose';

const receiptSchema = new mongoose.Schema(
  {
    receiptNumber: { type: String, required: true, unique: true },
    sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSession', required: true, unique: true },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true },
    issuedAt: { type: Date, required: true },
    reprintCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Receipt = mongoose.model('Receipt', receiptSchema);
