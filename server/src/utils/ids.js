import crypto from 'node:crypto';

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rand = (n) => Array.from(crypto.randomBytes(n), (b) => CHARS[b % CHARS.length]).join('');

export function generateBookingId(now = new Date()) {
  const d = now.toISOString().slice(0, 10).replace(/-/g, '');
  return `DE-${d}-${rand(5)}`;
}
export const generateTxnRef = () => `DEMO-TXN-${Date.now().toString(36).toUpperCase()}-${rand(6)}`;
