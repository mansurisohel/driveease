import 'dotenv/config';

const bool = (v, d = false) => (v === undefined ? d : String(v).toLowerCase() === 'true');

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 5000,
  clientUrl: (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, ''),
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  publicApiUrl: (process.env.PUBLIC_API_URL || `http://localhost:${Number(process.env.PORT) || 5000}`).replace(/\/$/, ''),
  cookieSecure: bool(process.env.COOKIE_SECURE, process.env.NODE_ENV === 'production'),
  cookieSameSite: process.env.COOKIE_SAMESITE || 'lax',
  ownerRegistrationCode: process.env.OWNER_REGISTRATION_CODE || '',
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
    apiKey: process.env.CLOUDINARY_API_KEY,
    apiSecret: process.env.CLOUDINARY_API_SECRET,
  },
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.MAIL_FROM || 'DriveEase <no-reply@driveease.example>',
  },
  demoPaymentFailureRate: Number(process.env.DEMO_PAYMENT_FAILURE_RATE ?? 0.1),
};

export function assertEnv() {
  const missing = [];
  if (!env.mongoUri) missing.push('MONGODB_URI');
  if (!env.jwtSecret || env.jwtSecret.length < 32) missing.push('JWT_SECRET (min 32 chars)');
  // A copied example value must never reach production: it is public in the repository.
  if (env.isProd && env.jwtSecret && /replace-with|change-me|^example/i.test(env.jwtSecret)) {
    missing.push('JWT_SECRET (placeholder value detected; generate a real one)');
  }
  if (missing.length) {
    throw new Error(`Missing/invalid environment variables: ${missing.join(', ')}. See server/.env.example`);
  }
}
