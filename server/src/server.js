import 'dotenv/config';
import http from 'http';
import app, { allowedOrigins } from './app.js';
import { connectDB } from './config/db.js';
import { seedAdmin } from './utils/seedAdmin.js';
import { initSocketIO } from './socket/index.js';

const PORT = process.env.PORT || 5000;

// Validate critical env vars
const requiredVars = ['JWT_SECRET'];
const missing = requiredVars.filter((v) => !process.env[v]);
if (missing.length > 0) {
  console.error(`[CONFIG] Missing required environment variables: ${missing.join(', ')}`);
  console.error('[CONFIG] Please create a .env file based on .env.example');
  process.exit(1);
}

// Optional warnings
if (!process.env.MONGODB_URI) {
  console.warn('[CONFIG] MONGODB_URI is not set. Database features will be unavailable.');
}
if (!process.env.GEMINI_API_KEY) {
  console.warn('[CONFIG] GEMINI_API_KEY is not set. AI Resume Analyzer will be unavailable.');
}
if (!process.env.RESEND_API_KEY && !process.env.SMTP_USER) {
  console.warn('[CONFIG] Neither RESEND_API_KEY nor SMTP_USER is set. OTP emails will fail.');
}

const startServer = async () => {
  await connectDB();
  await seedAdmin();

  const httpServer = http.createServer(app);
  initSocketIO(httpServer, allowedOrigins);

  httpServer.listen(PORT, () => {
    console.log(`[SERVER] GradLink API running on http://localhost:${PORT}`);
    console.log(`[SERVER] Environment: ${process.env.NODE_ENV || 'development'}`);
  });
};

startServer();
