import { AppError } from '../utils/AppError.js';

/**
 * CSRF defence for cookie auth: every state-changing request must carry a custom header.
 * Browsers cannot attach custom headers cross-site without a CORS preflight, and our CORS policy
 * only allows CLIENT_URL — so a forged form/img request from another site is rejected.
 */
export function requireClientHeader(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] !== 'DriveEase') {
    return next(new AppError('Missing or invalid client header.', 403));
  }
  next();
}
