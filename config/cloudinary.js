// ─────────────────────────────────────────────────────────────────
//  config/cloudinary.js  |  Elvar Clothing Backend
//
//  Single source of truth for the Cloudinary SDK configuration.
//  Every place in the app that needs to talk to Cloudinary (currently
//  middleware/upload.js) imports the already-configured client from
//  here instead of calling cloudinary.config() itself, so credentials
//  are only ever read from process.env in exactly one place.
//
//  Required environment variables (set these in Railway → Variables,
//  never commit real values to source control):
//    CLOUDINARY_CLOUD_NAME
//    CLOUDINARY_API_KEY
//    CLOUDINARY_API_SECRET
// ─────────────────────────────────────────────────────────────────
"use strict";

const cloudinary = require("cloudinary").v2;

const REQUIRED_ENV_VARS = [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];

const missing = REQUIRED_ENV_VARS.filter((key) => !String(process.env[key] || "").trim());

if (missing.length > 0) {
  const message = `[cloudinary] Missing required environment variable(s): ${missing.join(", ")}`;

  if (process.env.NODE_ENV === "production") {
    // Fail fast and loud rather than booting an API that will 500 on
    // every single image upload — the same philosophy server.js
    // already applies to a missing JWT_SECRET.
    console.error(`❌  ${message}. Refusing to start in production without Cloudinary configured.`);
    process.exit(1);
  }

  console.warn(`⚠️  ${message}. Image uploads will fail until these are set in .env.`);
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true, // force https:// URLs in every response (never http://)
});

console.log(
  `[startup] Cloudinary configured for cloud_name="${process.env.CLOUDINARY_CLOUD_NAME || "MISSING"}"`
);

module.exports = cloudinary;
