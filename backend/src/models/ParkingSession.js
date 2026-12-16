import mongoose from 'mongoose';

const breakdownSchema = new mongoose.Schema({
  code: String,
  label: String,
  detail: String,
  amount: Number,
}, { _id: false });

const photoSchema = new mongoose.Schema({
  key: String,
  url: String,
  capturedAt: Date,
  contentType: String,
  bytes: Number,
}, { _id: false });

const sessionSchema = new mongoose.Schema(
  {
    ticketNumber: { type: String, required: true, unique: true },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
    slotId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSlot', required: true, index: true },
    vehicleId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle', required: true, index: true },
    entryTime: { type: Date, required: true },
    exitTime: { type: Date },
    durationMinutes: { type: Number },
    status: {
      type: String,
      enum: ['ACTIVE', 'EXIT_PENDING', 'PAYMENT_PENDING', 'PAYMENT_FAILED', 'PAID', 'DISPUTED', 'COMPLETED', 'CANCELLED'],
      default: 'ACTIVE',
      index: true,
    },
    amountDue: { type: Number },
    currency: { type: String, default: 'RWF' },
    checkout: {
      pricingRuleId: { type: mongoose.Schema.Types.ObjectId, ref: 'PricingRule' },
      pricingRuleName: String,
      vehicleType: String,
      breakdown: [breakdownSchema],
      total: Number,
      gracePeriodApplied: { type: Boolean, default: false },
      dailyMaxApplied: { type: Boolean, default: false },
      enabledPaymentMethods: [String],
    },
    entryPhoto: photoSchema,
    exitPhoto: photoSchema,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, default: '' },
    completionReason: { type: String, default: '' },
    receiptId: { type: mongoose.Schema.Types.ObjectId, ref: 'Receipt' },
  },
  { timestamps: true }
);

sessionSchema.index({ facilityId: 1, status: 1, entryTime: -1 });
sessionSchema.index({ vehicleId: 1, status: 1 });

export const ParkingSession = mongoose.model('ParkingSession', sessionSchema);
