/** validate({ body: zodSchema, query: zodSchema, params: zodSchema }) — parsed values replace the originals. */
export const validate = (schemas) => (req, res, next) => {
  try {
    if (schemas.body) req.body = schemas.body.parse(req.body);
    if (schemas.params) req.params = schemas.params.parse(req.params);
    if (schemas.query) {
      const parsed = schemas.query.parse(req.query);
      Object.defineProperty(req, 'query', { value: parsed, writable: true, configurable: true });
    }
    next();
  } catch (err) { next(err); }
};
