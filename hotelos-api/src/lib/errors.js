'use strict';
class ApiError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const make = (status, code) => (message, override) => new ApiError(status, override ?? code, message);
module.exports = {
  ApiError,
  badRequest: make(400, 'bad_request'),
  unauthorised: make(401, 'unauthorised'),
  forbidden: make(403, 'forbidden'),
  notFound: (what = 'That') => new ApiError(404, 'not_found', `${what} could not be found. It may have been removed.`),
  conflict: (code, message) => new ApiError(409, code, message),
  invalid: make(422, 'invalid_input'),
  tooMany: (message = 'Too many requests. Wait a minute and try again.') => new ApiError(429, 'too_many_requests', message),
};
