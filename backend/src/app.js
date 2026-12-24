import express from 'express';
import fs from 'fs';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import authRoutes from './routes/authRoutes.js';
import teamRoutes from './routes/teamRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import portfolioRoutes from './routes/portfolioRoutes.js';
import blogRoutes from './routes/blogRoutes.js';
import contactRoutes from './routes/contactRoutes.js';
import subscriberRoutes from './routes/subscriberRoutes.js';
import settingsRoutes from './routes/settingsRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import partnerRoutes from './routes/partnerRoutes.js';
import opportunityRoutes from './routes/opportunityRoutes.js';
import opportunityApplicationRoutes from './routes/opportunityApplicationRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import adminHrAiRoutes from './routes/adminHrAiRoutes.js';
import emailRoutes from './routes/emailRoutes.js';
import userManagementRoutes from './routes/userManagementRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import teamDirectoryRoutes from './routes/teamDirectoryRoutes.js';
import supportRoutes from './routes/supportRoutes.js';
import exportRoutes from './routes/exportRoutes.js';
import brandingRoutes from './routes/brandingRoutes.js';
import galleryRoutes from './routes/galleryRoutes.js';
import talentRegistrationRoutes from './routes/talentRegistrationRoutes.js';
import datasetRoutes from './routes/datasetRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import emailInboxRoutes from './routes/emailInboxRoutes.js';
import scheduledEmailRoutes from './routes/scheduledEmailRoutes.js';
import talentHubRoutes from './routes/talentHubRoutes.js';
import publicTeamInviteRoutes from './routes/publicTeamInviteRoutes.js';
import adminTalentTeamsRoutes from './routes/adminTalentTeamsRoutes.js';
import googleGroupSyncRoutes from './routes/googleGroupSyncRoutes.js';
import peopleDirectoryRoutes from './routes/peopleDirectoryRoutes.js';
import reviewRoutes from './routes/reviewRoutes.js';
import announcementRoutes from './routes/announcementRoutes.js';
import poolRoutes from './routes/poolRoutes.js';
import shortenerRoutes from './routes/shortenerRoutes.js';
import invoiceRoutes from './routes/invoiceRoutes.js';
import staffIdCardRoutes from './routes/staffIdCardRoutes.js';
import birthdayRoutes from './routes/birthdayRoutes.js';
import privateDocumentRoutes from './routes/privateDocumentRoutes.js';
import { kvShortenerService } from './services/kvShortenerService.js';
import { handleCashfreeWebhook } from './controllers/supportPaymentController.js';
import { proxyCdnImage, getImageSitemap } from './controllers/sitemapController.js';
import { errorHandler } from './middleware/errorHandler.js';

const app = express();

// Trust reverse proxy / Cloudflare fronting the API to accurately resolve client req.ip
app.set('trust proxy', 1);

// Robust CORS configuration supporting localhost dev and production domains
const allowedOrigins = [
  'https://www.zenemoo.in',
  'https://zenemoo.in',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

// Production Security Headers (Step 6)
// ContentSecurityPolicy is handled at the frontend hosting layer to protect dynamic Vite/Turnstile/Cloudinary scripts
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
  })
);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    exposedHeaders: ['X-New-Token'],
  })
);
app.use(morgan('dev'));

// Route-Specific Body Size Protection (Step 5)
// Email composing endpoints require larger payloads for inline/base64 attachments (up to 25MB)
const LARGE_PAYLOAD_ROUTES = [
  '/api/email/send',
  '/api/email/drafts',
  '/api/emails/send',
  '/api/emails/reply',
  '/api/emails/forward',
  '/api/emails/scheduled',
  '/email/send',
  '/email/drafts',
  '/emails/send',
  '/emails/reply',
  '/emails/forward',
  '/emails/scheduled',
];

app.use(
  LARGE_PAYLOAD_ROUTES,
  express.json({
    limit: '25mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(LARGE_PAYLOAD_ROUTES, express.urlencoded({ limit: '25mb', extended: true }));

// Dedicated Body Size Protection for Dataset Binary Upload Endpoints (15MB limit)
// Dataset uploads send 5MB Base64 chunks (approx. 5.25MB JSON payload), requiring a dedicated 15MB limit
const DATASET_UPLOAD_ROUTES = [
  '/api/datasets/:id/upload',
  '/api/datasets/:id/upload-chunk',
  '/datasets/:id/upload',
  '/datasets/:id/upload-chunk',
];

app.use(
  DATASET_UPLOAD_ROUTES,
  express.json({
    limit: '15mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
// Dedicated Body Size Protection for Private Documents Vault Upload Endpoints (25MB limit)
const PRIVATE_DOCUMENT_UPLOAD_ROUTES = [
  '/api/private-documents',
  '/api/private-documents/:id/versions',
  '/private-documents',
  '/private-documents/:id/versions',
];

app.use(
  PRIVATE_DOCUMENT_UPLOAD_ROUTES,
  express.json({
    limit: '25mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(PRIVATE_DOCUMENT_UPLOAD_ROUTES, express.urlencoded({ limit: '25mb', extended: true }));

// Standard Secure Body Limit for all general API endpoints (max 2MB)
app.use(
  express.json({
    limit: '2mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ limit: '2mb', extended: true }));

// Health Check API Route
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    service: 'ZENEMOO Data Solutions API Server',
    timestamp: new Date().toISOString(),
  });
});

app.get('/health', (req, res) => {
  res.json({
    status: 'ONLINE',
    service: 'ZENEMOO Data Solutions API Server',
    timestamp: new Date().toISOString(),
  });
});

// Explicit Android APK Download Handlers
app.get(['/downloads/zenemoo-latest.apk', '/downloads/:filename', '/api/downloads/zenemoo-latest.apk'], (req, res, next) => {
  const candidatePaths = [
    path.resolve(process.cwd(), '../frontend/public/downloads/zenemoo-latest.apk'),
    path.resolve(process.cwd(), 'frontend/public/downloads/zenemoo-latest.apk'),
    path.resolve(process.cwd(), '../frontend/dist/downloads/zenemoo-latest.apk'),
    path.resolve(process.cwd(), 'frontend/dist/downloads/zenemoo-latest.apk'),
    path.resolve(process.cwd(), 'public/downloads/zenemoo-latest.apk'),
  ];
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', 'attachment; filename="zenemoo-latest.apk"');
      return res.sendFile(p);
    }
  }
  next();
});

// Edge-Cached Branded Image CDN Proxy & Dynamic Google Image Sitemap
app.get('/cdn/*', proxyCdnImage);
app.get('/image-sitemap.xml', getImageSitemap);

// Mounting API Routes under /api
app.use('/api/auth', authRoutes);
app.use('/api/team', teamRoutes);
app.use('/api/users', userManagementRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/partners', partnerRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/opportunity-applications', opportunityApplicationRoutes);
app.use('/api/talent-registration', talentRegistrationRoutes);
app.use('/api/datasets', datasetRoutes);
app.use('/api/portfolio', portfolioRoutes);
app.use('/api/blog', blogRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/subscribers', subscriberRoutes);
app.use('/api/subscribe', subscriberRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/branding', brandingRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/gallery', galleryRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/media', uploadRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/admin-hr-ai', adminHrAiRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/directory', teamDirectoryRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/admin/bookings', bookingRoutes);
app.use('/api/emails/scheduled', scheduledEmailRoutes);
app.use('/api/emails', emailInboxRoutes);
app.use('/api/admin', exportRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/talent-hub', talentHubRoutes);
app.use('/api/public/team-invite', publicTeamInviteRoutes);
app.use('/api/admin/talent-teams', adminTalentTeamsRoutes);
app.use('/api/admin/google-group', googleGroupSyncRoutes);
app.use('/api/admin/people', peopleDirectoryRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/admin/announcements', announcementRoutes);
app.use('/api/pools', poolRoutes);
app.use('/api/talent-pools', poolRoutes);
app.use('/api/shortener', shortenerRoutes);
app.use('/api/admin/shortener', shortenerRoutes);
app.use('/api/admin/invoices', invoiceRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/staff-id-cards', staffIdCardRoutes);
app.use('/api/admin/staff-id-cards', staffIdCardRoutes);
app.use('/api/admin/birthdays', birthdayRoutes);
app.use('/api/private-documents', privateDocumentRoutes);

// Dedicated Cashfree Webhook Handler
app.post(['/api/payments/cashfree/webhook', '/api/payments/webhook'], handleCashfreeWebhook);

// Direct Public URL Shortener Redirection
app.get('/l/:code', async (req, res) => {
  try {
    const { code } = req.params;
    const link = await kvShortenerService.getLink(code);
    if (!link || link.status === 'disabled' || (link.expires_at && new Date(link.expires_at).getTime() <= Date.now())) {
      return res.redirect(`https://zenemoo.in/l/${encodeURIComponent(code)}`);
    }
    const clientIp = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1';
    await kvShortenerService.recordClick(code, clientIp).catch(() => null);
    return res.redirect(307, link.destination_url);
  } catch (err) {
    return res.redirect('https://zenemoo.in');
  }
});

// Root Fallback Aliases
app.use('/datasets', datasetRoutes);
app.use('/private-documents', privateDocumentRoutes);
app.use('/bookings', bookingRoutes);
app.use('/30min', bookingRoutes);
app.use('/public/team-invite', publicTeamInviteRoutes);
app.use('/admin/talent-teams', adminTalentTeamsRoutes);

// Root Fallback Aliases
app.use('/auth', authRoutes);
app.use('/team', teamRoutes);
app.use('/users', userManagementRoutes);
app.use('/notifications', notificationRoutes);
app.use('/directory', teamDirectoryRoutes);
app.use('/services', serviceRoutes);
app.use('/partners', partnerRoutes);
app.use('/opportunities', opportunityRoutes);
app.use('/opportunity-applications', opportunityApplicationRoutes);
app.use('/talent-registration', talentRegistrationRoutes);
app.use('/portfolio', portfolioRoutes);
app.use('/blog', blogRoutes);
app.use('/contact', contactRoutes);
app.use('/contacts', contactRoutes);
app.use('/subscribers', subscriberRoutes);
app.use('/subscribe', subscriberRoutes);
app.use('/settings', settingsRoutes);
app.use('/branding', brandingRoutes);
app.use('/upload', uploadRoutes);
app.use('/media', uploadRoutes);
app.use('/ai', aiRoutes);
app.use('/email', emailRoutes);
app.use('/emails/scheduled', scheduledEmailRoutes);
app.use('/emails', emailInboxRoutes);
app.use('/support', supportRoutes);
app.use('/pools', poolRoutes);

// Global 404 Route Handler
app.use('*', (req, res) => {
  res.status(404).json({ success: false, message: 'API Endpoint Not Found' });
});

// Centralized Error Handler Middleware
app.use(errorHandler);

export default app;
