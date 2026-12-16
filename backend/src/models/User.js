import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, sparse: true, unique: true },
    phone: { type: String, trim: true, sparse: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['SUPER_ADMIN', 'PARKING_OWNER', 'MANAGER', 'ATTENDANT', 'CASHIER'], required: true },
    status: { type: String, enum: ['ACTIVE', 'DISABLED'], default: 'ACTIVE' },
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization' },
    assignedFacilityIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Facility' }],
    permissions: [{ type: String }],
    lastLoginAt: { type: Date },
    refreshTokenHash: { type: String, select: false },
    refreshTokenExpiresAt: { type: Date, select: false },
  },
  { timestamps: true }
);

userSchema.index({ role: 1, status: 1 });
userSchema.index({ organizationId: 1 });

export const User = mongoose.model('User', userSchema);
