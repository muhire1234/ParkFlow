import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  scope: { type: String, required: true },
  key: { type: String, required: true },
  response: { type: mongoose.Schema.Types.Mixed },
  statusCode: { type: Number, default: 200 },
}, { timestamps: true });
schema.index({ scope: 1, key: 1 }, { unique: true });
export const IdempotencyRecord = mongoose.model('IdempotencyRecord', schema);
