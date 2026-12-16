import mongoose from 'mongoose';

const pricingRuleSchema = new mongoose.Schema(
  {
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
    vehicleType: { type: String, enum: ['CAR', 'MOTORCYCLE', 'TRUCK', 'OTHER', 'ANY'], required: true },
    gracePeriodMinutes: { type: Number, default: 0 },
    firstBlockMinutes: { type: Number, required: true },
    firstBlockPrice: { type: Number, required: true },
    additionalBlockMinutes: { type: Number, required: true },
    additionalBlockPrice: { type: Number, required: true },
    dailyMaxPrice: { type: Number, default: null },
    effectiveFrom: { type: Date, default: () => new Date() },
    effectiveTo: { type: Date, default: null },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

pricingRuleSchema.index({ facilityId: 1, vehicleType: 1, status: 1 });

export const PricingRule = mongoose.model('PricingRule', pricingRuleSchema);
