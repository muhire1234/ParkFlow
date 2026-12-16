import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';

export function errorHandler(err, req, res, _next) {
  const requestId = req.id || req.headers['x-request-id'] || undefined;
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong';
  let details = undefined;

  if (err instanceof ApiError) {
    status = err.status;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Validation failed';
    details = { fields: Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message])) };
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    code = 'INVALID_ID';
    message = `Invalid ${err.path}`;
  } else if (err?.code === 11000) {
    status = 409;
    code = 'DUPLICATE_KEY';
    const fields = Object.keys(err.keyPattern || {});
    message = fields.length ? `${fields.join(', ')} already exists` : 'Duplicate value';
    details = { fields };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Invalid JSON body';
  } else if (err?.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    code = 'UPLOAD_TOO_LARGE';
    message = 'Upload too large';
  }

  if (status >= 500 && process.env.NODE_ENV !== 'test') {
    console.error(err);
  }

  res.status(status).json({ error: { code, message, details, requestId } });
}
