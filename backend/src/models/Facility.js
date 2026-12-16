import mongoose from 'mongoose';

const facilitySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    address: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    timezone: { type: String, default: 'Africa/Kigali' },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], default: 'ACTIVE' },
  },
  { timestamps: true }
);

facilitySchema.index({ organizationId: 1, name: 1 });

export const Facility = mongoose.model('Facility', facilitySchema);
