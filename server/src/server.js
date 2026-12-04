import dns from 'node:dns';

// Configure DNS servers for MongoDB SRV resolution
dns.setServers(['8.8.8.8', '8.8.4.4']);

import mongoose from 'mongoose';
import { assertEnv, env } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { expireUnpaidHolds } from './services/booking.service.js';
import { assignOrphanCars } from './services/fleet.service.js';

async function main() {
  assertEnv();
  await connectDB();
  const fixed = await assignOrphanCars().catch((e) => { console.error('owner assignment skipped:', e.message); return 0; });
  if (fixed) console.log(`✔ Assigned ${fixed} car(s) with no owner to the owner account`);
  console.log('✔ MongoDB connected');
  const server = createApp().listen(env.port, () => console.log(`✔ DriveEase API on :${env.port} (${env.nodeEnv})`));

  // Background sweep: closes unpaid holds whose time has passed, so they never block cars for long.
  const sweep = setInterval(() => expireUnpaidHolds().catch((e) => console.error('hold sweep failed:', e.message)), 60 * 1000);
  sweep.unref();

  const shutdown = async (sig) => {
    clearInterval(sweep);
    console.log(`\n${sig} received — shutting down`);
    server.close(async () => { await mongoose.disconnect(); process.exit(0); });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  ['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => shutdown(s)));
}

main().catch((err) => { console.error('✖ Failed to start:', err.message); process.exit(1); });
