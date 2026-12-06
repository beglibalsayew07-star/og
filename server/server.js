
import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import authRoutes from './routes/authRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import profileRoutes from './routes/profileRoutes.js';
import messagesRoutes from './routes/messagesRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import announcementsRoutes from './routes/announcementsRoutes.js';
import materialsRoutes from './routes/materialsRoutes.js';
import notificationsRoutes from './routes/notificationsRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import { testConnection } from './config/database.js';
import { initializeMessagesSchema } from './services/messagesService.js';
import { initializeAcademicFeaturesSchema } from './services/academicFeaturesService.js';
import { initializeMaterialsNotificationsSchema } from './services/materialsNotificationsService.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = [
  process.env.CLIENT_URL,

  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://localhost:5176',
  'http://localhost:5177',

  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:5175',
  'http://127.0.0.1:5176',
  'http://127.0.0.1:5177',

  'http://192.168.31.238:5177',
  'http://192.168.31.238:5176',
  'http://192.168.31.238:5175',
  'http://192.168.31.238:5174',
  'http://192.168.31.238:5173',
  ].filter(Boolean);
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`Origin ${origin} is not allowed by CORS`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};

// Middleware
app.use(cors(corsOptions));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('dev'));
app.use(
  '/uploads',
  express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), 'uploads'))
);

// Health check
app.get('/api/health', async (req, res) => {
  const dbReady = await testConnection();

  res.json({
    status: 'ok',
    database: dbReady ? 'connected' : 'disconnected',
    message: 'Server işledýär.',
  });
});

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/announcements', announcementsRoutes);
app.use('/api/materials', materialsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/settings', settingsRoutes);

// Error handler
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error(err.stack);

  res.status(500).json({
    message: 'Serverde näsazlyk ýüze çykdy.',
    error: err.message,
  });
});

await initializeMessagesSchema();
await initializeAcademicFeaturesSchema();
await initializeMaterialsNotificationsSchema();

app.listen(PORT, () => {
  console.log(`Server ${PORT} portunda işleýär.`);
});
