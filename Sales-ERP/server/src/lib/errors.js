// Helpers so every error the API returns looks the same:  { "error": "message" }
import { ZodError } from 'zod';

/** Throw this anywhere in a route: throw new HttpError(404, 'Order not found') */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Wraps an async route so thrown errors reach the error handler below. */
export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

/** 404 for unknown /api routes. */
export function notFound(req, res) {
  res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
}

/** Final error handler — turns any error into a clean JSON response. */
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first.path.join('.');
    return res.status(400).json({ error: field ? `${field}: ${first.message}` : first.message });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });

  // Prisma: unique constraint failed (e.g. duplicate invoiceNo + item)
  if (err?.code === 'P2002')
    return res.status(409).json({ error: 'A record with these details already exists' });
  // Prisma: record not found
  if (err?.code === 'P2025') return res.status(404).json({ error: 'Record not found' });
  // Bad JSON body
  if (err?.type === 'entity.parse.failed')
    return res.status(400).json({ error: 'Invalid JSON body' });
  // Other "client" errors from Express helpers (a missing website file → 404, body too large → 413)
  const status = err?.status ?? err?.statusCode;
  if (status >= 400 && status < 500) {
    return res
      .status(status)
      .json({ error: status === 404 ? 'Not found' : err.expose ? err.message : 'Bad request' });
  }

  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server' });
}
