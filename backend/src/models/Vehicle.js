import mongoose from 'mongoose';

const vehicleSchema = new mongoose.Schema(
  {
    plateNumber: { type: String, required: true, trim: true, uppercase: true },
    displayPlate: { type: String, trim: true },
    vehicleType: { type: String, enum: ['CAR', 'MOTORCYCLE', 'TRUCK', 'OTHER'], default: 'CAR' },
    ownerName: { type: String, trim: true, default: '' },
    ownerPhone: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

vehicleSchema.index({ plateNumber: 1 }, { unique: true });

export const Vehicle = mongoose.model('Vehicle', vehicleSchema);
