// ─────────────────────────────────────────────────────────────────
//  routes/adminRoutes.js  |  Elvar Clothing Backend
//  All routes here are protected by verifyToken + requireAdmin.
// ─────────────────────────────────────────────────────────────────
"use strict";

const express = require("express");
const router  = express.Router();
const multer  = require("multer");
const path    = require("path");
const fs      = require("fs");

const {
  addProduct,
  updateProduct,
  deleteProduct,
  getAllProducts,
  getAllOrders,
  updateOrderStatus,
  updateStock,
  getDashboardStats,
  getSalesReport,
} = require("../controllers/adminController");

const { addCategory } = require("../controllers/categoryController");

const { verifyToken, requireAdmin } = require("../middleware/auth");

// Configure multer for image + optional size chart uploads
const uploadsDir = path.join(__dirname, "../uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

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

// Apply both middleware to every route in this router
router.use(verifyToken, requireAdmin);

// ── Dashboard ──────────────────────────────────────────────────
// GET  /api/admin/dashboard/stats
router.get("/dashboard/stats", getDashboardStats);

// ── Reports ────────────────────────────────────────────────────
// GET  /api/admin/reports/sales  (optional: ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD)
router.get("/reports/sales", getSalesReport);

// ── Products ───────────────────────────────────────────────────
// GET  /api/admin/products
router.get("/products", getAllProducts);

// POST /api/admin/products/add  (with file upload)
// Accept both 'image' and optional 'sizeChart' fields from FormData
router.post("/products/add", upload.fields([{ name: 'image', maxCount: 1 }, { name: 'sizeChart', maxCount: 1 }]), addProduct);

// PUT  /api/admin/products/:id  (with optional file uploads)
router.put("/products/:id", upload.fields([{ name: 'image', maxCount: 1 }, { name: 'sizeChart', maxCount: 1 }]), updateProduct);

// DELETE /api/admin/products/:id
router.delete("/products/:id", deleteProduct);

// PUT  /api/admin/products/stock/update
router.put("/products/stock/update", updateStock);

// POST /api/admin/categories/add
router.post("/categories/add", addCategory);

// ── Orders ─────────────────────────────────────────────────────
// GET  /api/admin/orders
router.get("/orders", getAllOrders);

// PUT  /api/admin/orders/update-status
router.put("/orders/update-status", updateOrderStatus);

module.exports = router;
