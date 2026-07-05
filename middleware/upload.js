// ─────────────────────────────────────────────────────────────────
//  middleware/upload.js  |  Elvar Clothing Backend
//
//  Single source of truth for "how do uploaded files get stored".
//  Replaces the old multer.diskStorage() implementation entirely —
//  files are streamed straight to Cloudinary and NEVER touch the
//  local filesystem, so Railway's ephemeral container disk can no
//  longer lose them on redeploy/restart/scale.
//
//  Every route that previously did `multer({ storage: diskStorage })`
//  now imports `upload` from this single file instead, so the
//  Cloudinary folder, filename strategy, and validation rules can
//  never drift apart between routers.
// ─────────────────────────────────────────────────────────────────
"use strict";

const multer = require("multer");
const crypto = require("crypto");
const path = require("path");
const { CloudinaryStorage } = require("multer-storage-cloudinary");
const cloudinary = require("../config/cloudinary");

// Formats Cloudinary itself is allowed to accept/transcode.
const ALLOWED_FORMATS = ["jpg", "jpeg", "png", "webp"];

// Mime types multer checks BEFORE the file is ever sent over the wire
// to Cloudinary — fails fast on obviously-wrong uploads (e.g. a .pdf
// renamed to .jpg won't pass this because its mimetype still reports
// as application/pdf in most clients) without burning bandwidth/quota.
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

// Reasonable production ceiling per file. Adjust if product photography
// requires larger originals.
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Builds a unique, collision-safe public_id for each upload.
 * Result (combined with folder "products") ends up looking like:
 *   products/black-hoodie-1751702400123-9f8c2a
 * which Cloudinary returns as:
 *   https://res.cloudinary.com/<cloud>/image/upload/v.../products/black-hoodie-1751702400123-9f8c2a.jpg
 */
function generatePublicId(_req, file) {
  const timestamp = Date.now();
  const randomStr = crypto.randomBytes(6).toString("hex");
  const baseName = path
    .parse(file.originalname || "image")
    .name.trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "image";

  return `${baseName}-${timestamp}-${randomStr}`;
}

// Cloudinary-backed multer storage engine. Every file that passes
// through any `upload.*` middleware exported below is streamed
// directly into the "products/" folder on Cloudinary — nothing is
// ever written to local disk.
const storage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: "products",
    allowed_formats: ALLOWED_FORMATS,
    public_id: generatePublicId,
    resource_type: "image",
  },
});

const imageFilter = (_req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    return cb(null, true);
  }
  return cb(new Error("Only .jpg, .jpeg, .png, and .webp image files are allowed."), false);
};

const upload = multer({
  storage,
  fileFilter: imageFilter,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
});

module.exports = { upload };
