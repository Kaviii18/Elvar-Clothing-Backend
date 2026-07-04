// ─────────────────────────────────────────────────────────────────
//  server.js  —  Entry Point  |  Elvar Clothing Backend
// ─────────────────────────────────────────────────────────────────
"use strict";

const path = require("path");
const fs = require("fs");
const dotenv = require("dotenv");

const envPath = path.resolve(__dirname, ".env");
console.log("[startup] __dirname:", __dirname);
console.log("[startup] process.cwd():", process.cwd());

let envResult = dotenv.config({ path: envPath });
if (envResult.error) {
  console.warn("[startup] .env load failed:", envPath, envResult.error.message || envResult.error);

  try {
    const envFile = fs.readFileSync(envPath, "utf8");
    envFile.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return;
      const index = trimmed.indexOf("=");
      if (index === -1) return;
      const key = trimmed.slice(0, index).trim();
      let value = trimmed.slice(index + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = value;
      }
    });
    envResult = { parsed: true };
    console.log("[startup] Manually loaded .env from", envPath);
  } catch (manualError) {
    console.error("[startup] Failed to manually load .env:", manualError);
  }
} else {
  console.log("[startup] Loaded .env from", envPath);
}

const payhereMerchantId = String(process.env.PAYHERE_MERCHANT_ID || "").trim();
const payhereSecretLoaded = Boolean(String(process.env.PAYHERE_MERCHANT_SECRET || "").trim());
console.log(`[startup] PAYHERE_MERCHANT_ID = ${payhereMerchantId || 'MISSING'}`);
console.log(`[startup] PAYHERE_MERCHANT_SECRET loaded = ${payhereSecretLoaded ? 'YES' : 'NO'}`);

const express = require("express");
const cors    = require("cors");
const multer  = require("multer");

const { testConnection } = require("./config/db");

// ── Route modules ──────────────────────────────────────────────────
const authRoutes           = require("./routes/authRoutes");
const productRoutes        = require("./routes/productRoutes");
const orderRoutes          = require("./routes/orderRoutes");
const paymentRoutes        = require("./routes/paymentRoutes");
const adminRoutes          = require("./routes/adminRoutes");
const categoryRoutes       = require("./routes/categoryRoutes");
const adminDiscountRoutes  = require("./routes/adminDiscountRoutes");

const app  = express();

// Railway (and most PaaS providers) inject PORT at runtime. Never
// hardcode a port — always fall back to 3000 for local development.
const PORT = process.env.PORT || 3000;

// ── Global Middleware ──────────────────────────────────────────────

// CORS — allow the frontend origin(s) via env var in production, while
// still supporting local dev out of the box.
// Set ALLOWED_ORIGINS="https://your-frontend.com,https://admin.your-frontend.com"
const defaultDevOrigins = ["http://localhost:3000", "http://localhost:5173"];
const configuredOrigins = String(process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const allowedOrigins = configuredOrigins.length > 0 ? configuredOrigins : defaultDevOrigins;

const corsOptions = {
  origin: (origin, callback) => {
    // Allow non-browser requests (no Origin header) e.g. curl, PayHere webhooks
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    console.warn(`[CORS] Blocked request from unlisted origin: ${origin}`);
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
};
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

// Parse JSON bodies (max 10mb to allow image_url strings)
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Serve static files from uploads directory
app.use("/uploads", express.static(uploadsDir));

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const timestamp = Date.now();
    const randomStr = Math.random().toString(36).substring(2, 8);
    const ext = path.extname(file.originalname);
    cb(null, `${timestamp}-${randomStr}${ext}`);
  },
});

const imageFilter = (_req, file, cb) => {
  if (file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(new Error("Only image files are allowed."), false);
  }
};

const upload = multer({ storage, fileFilter: imageFilter });

// ── Health Check ───────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    service: "Elvar Clothing API",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
  });
});

// ── API Routes ─────────────────────────────────────────────────────
app.use("/api/auth",     authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/orders",   orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin",    adminRoutes);
app.use("/api/admin/products", adminDiscountRoutes);

// Export upload middleware for use in routes
app.locals.upload = upload;

// ── 404 Handler ────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ success: false, message: "Route not found." });
});

// ── Global Error Handler ───────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error("[Unhandled Error]", err);
  res.status(500).json({ success: false, message: "An unexpected error occurred." });
});

// ── Boot ───────────────────────────────────────────────────────────
async function start() {

  // JWT_SECRET is required. In production we refuse to boot with a
  // guessable fallback secret; in development we warn and continue.
  if (!process.env.JWT_SECRET) {
    if (process.env.NODE_ENV === "production") {
      console.error("❌  JWT_SECRET is not set. Refusing to start in production without it.");
      process.exit(1);
    }
    console.log("⚠️  Warning: JWT_SECRET was missing from .env! Using fallback key for development only.");
    process.env.JWT_SECRET = "ElvarClothingSecretKey2026_Secure123!";
  }

  await testConnection(); // Verify DB pool before accepting traffic (with retry)

  // Bind explicitly to 0.0.0.0 so the app is reachable inside Railway's
  // container network (binding to 'localhost' only would make the
  // health check and external routing fail).
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`\n🚀  Elvar Clothing API running on port ${PORT}`);
    console.log(`📌  Environment : ${process.env.NODE_ENV || "development"}`);
    console.log(`🗄️   Database    : ${process.env.DB_NAME || process.env.MYSQLDATABASE || "elvar_clothing"}`);
    console.log(`\n   Auth    → POST /api/auth/register`);
    console.log(`            → POST /api/auth/login`);
    console.log(`            → POST /api/auth/admin-login`);
    console.log(`   Products → GET  /api/products`);
    console.log(`   Orders   → POST /api/orders/create`);
    console.log(`   Admin    → /api/admin/* (JWT + role=admin)\n`);
  });
}

start();