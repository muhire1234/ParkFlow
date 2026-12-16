import { ApiError } from '../utils/ApiError.js';

export const validate = (schema) => (req, _res, next) => {
  try {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
      headers: req.headers,
    });
    if (parsed.body) req.body = parsed.body;
    if (parsed.query) req.query = parsed.query;
    if (parsed.params) req.params = parsed.params;
    next();
  } catch (err) {
    if (err?.issues) {
      const fields = {};
      for (const issue of err.issues) {
        const path = issue.path.filter((p) => !['body', 'query', 'params', 'headers'].includes(String(p))).join('.') || 'value';
        fields[path] = issue.message;
      }
      return next(new ApiError(422, 'VALIDATION_ERROR', 'Invalid request', { fields }));
    }
    next(err);
  }
};
