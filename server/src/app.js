import dns from 'node:dns';

// Configure DNS servers for MongoDB SRV resolution
dns.setServers(['8.8.8.8', '8.8.4.4']);

import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoSanitize from 'express-mongo-sanitize';
import morgan from 'morgan';
import { env } from './config/env.js';
import routes from './routes/index.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { requireClientHeader } from './middleware/security.js';
import { errorHandler, notFound } from './middleware/error.js';
import { UPLOAD_DIR } from './services/image.service.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // Render / Vercel proxies — needed for correct IPs, secure cookies and rate limiting

  app.use(helmet());
  const allowed = env.clientUrl.split(',').map((s) => s.trim());
  app.use(cors({
    origin: (origin, cb) => (!origin || allowed.includes(origin) ? cb(null, true) : cb(new Error('Origin not allowed by CORS'))),
    credentials: true,
    allowedHeaders: ['Content-Type', 'X-Portal', 'X-Requested-With', 'Idempotency-Key'],
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  }));
  if (env.nodeEnv !== 'test') app.use(morgan(env.isProd ? 'combined' : 'dev'));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());

  if (!env.isProd) {
    // Local development photos only. Production photos live on Cloudinary.
    app.use('/uploads', express.static(UPLOAD_DIR, {
      dotfiles: 'deny', index: false, fallthrough: false,
      setHeaders: (res) => res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'),
    }));
  }

  app.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

  app.use('/api/v1', apiLimiter, requireClientHeader, routes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
