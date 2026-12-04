import multer from 'multer';
import { AppError } from '../utils/AppError.js';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

/** Confirms the file's first bytes match its type. A renamed text or script file is rejected. */
export function matchesImageSignature(buf, mimetype) {
  if (!buf || buf.length < 12) return false;
  if (mimetype === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mimetype === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimetype === 'image/webp') return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

const single = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) =>
    ALLOWED.includes(file.mimetype) ? cb(null, true) : cb(new AppError('Only JPG, PNG or WebP images are allowed.', 400)),
}).single('image');

const checkContent = (req, res, next) => {
  if (req.file && !matchesImageSignature(req.file.buffer, req.file.mimetype)) {
    return next(new AppError('The file is not a valid JPG, PNG or WebP image.', 400));
  }
  next();
};

// Exported as an array so it can be used anywhere a middleware is expected.
export const uploadImage = [single, checkContent];
