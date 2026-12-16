import mongoose from 'mongoose';

/** Server-side record for an uploaded photo. The browser only ever sends the opaque `url` from this record. */
const photoSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    url: { type: String, required: true },
    contentType: { type: String, required: true },
    bytes: { type: Number, required: true, min: 0 },
    captureType: { type: String, default: '' },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', default: null, index: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

export const Photo = mongoose.model('Photo', photoSchema);
