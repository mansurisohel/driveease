import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import cloudinary, { cloudinaryConfigured } from '../config/cloudinary.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/AppError.js';

/**
 * Car photos.
 *  - With Cloudinary credentials: uploaded to Cloudinary (the only option in production).
 *  - Without them, outside production: saved to server/uploads for local development. Render's disk is
 *    temporary, so production never uses this path.
 * Either way the car record stores { url, publicId }.
 */
export const UPLOAD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads');
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const LOCAL_PREFIX = 'local:';

export const localStorageEnabled = () => !cloudinaryConfigured && !env.isProd;

export async function uploadBuffer(buffer, folder = 'driveease/cars', mimetype = 'image/jpeg') {
  if (cloudinaryConfigured) {
    return new Promise((resolve, reject) => {
      cloudinary.uploader
        .upload_stream({ folder, resource_type: 'image', transformation: [{ quality: 'auto', fetch_format: 'auto' }] }, (err, result) =>
          err ? reject(new AppError('Image upload failed.', 502)) : resolve({ url: result.secure_url, publicId: result.public_id }))
        .end(buffer);
    });
  }
  if (!localStorageEnabled()) {
    throw new AppError('Image uploads are not configured on the server (missing Cloudinary credentials).', 503);
  }
  const name = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${EXT[mimetype] || 'jpg'}`;
  const dir = path.join(UPLOAD_DIR, 'cars');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buffer, { flag: 'wx' });
  return { url: `${env.publicApiUrl}/uploads/cars/${name}`, publicId: `${LOCAL_PREFIX}cars/${name}` };
}

export async function deleteImage(publicId) {
  if (!publicId) return;
  if (publicId.startsWith(LOCAL_PREFIX)) {
    const rel = publicId.slice(LOCAL_PREFIX.length);
    const target = path.resolve(UPLOAD_DIR, rel);
    if (!target.startsWith(UPLOAD_DIR + path.sep)) return; // never delete outside the uploads folder
    await fs.rm(target, { force: true }).catch(() => {});
    return;
  }
  if (!cloudinaryConfigured) return;
  try { await cloudinary.uploader.destroy(publicId); } catch (e) { console.error('[cloudinary:destroy]', e.message); }
}
