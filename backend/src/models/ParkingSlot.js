import mongoose from 'mongoose';

const parkingSlotSchema = new mongoose.Schema(
  {
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
    slotNumber: { type: String, required: true, trim: true },
    zone: { type: String, trim: true, default: '' },
    vehicleType: { type: String, enum: ['CAR', 'MOTORCYCLE', 'TRUCK', 'ANY'], default: 'ANY' },
    status: { type: String, enum: ['AVAILABLE', 'OCCUPIED', 'OUT_OF_SERVICE'], default: 'AVAILABLE' },
    outOfServiceReason: { type: String, default: '' },
    currentSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSession', default: null },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

parkingSlotSchema.index({ facilityId: 1, slotNumber: 1 }, { unique: true });
parkingSlotSchema.index({ facilityId: 1, status: 1 });

export const ParkingSlot = mongoose.model('ParkingSlot', parkingSlotSchema);
