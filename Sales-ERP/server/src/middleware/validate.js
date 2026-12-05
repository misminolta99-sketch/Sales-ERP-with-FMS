// Validates request body / query with a zod schema.
// On success the cleaned data replaces req.body / req.query.
// On failure the error handler returns 400 { error: "field: message" }.
export const validate =
  (schema, where = 'body') =>
  (req, res, next) => {
    try {
      const data = schema.parse(req[where] ?? {});
      if (where === 'query')
        req.validQuery = data; // req.query is read-only in Express 5
      else req[where] = data;
      next();
    } catch (err) {
      next(err);
    }
  };
