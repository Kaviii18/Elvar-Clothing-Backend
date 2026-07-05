// ─────────────────────────────────────────────────────────────────
//  routes/adminRoutes.js  |  Elvar Clothing Backend
//  All routes here are protected by verifyToken + requireAdmin.
// ─────────────────────────────────────────────────────────────────
"use strict";

const express = require("express");
const router  = express.Router();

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

// Cloudinary-backed upload middleware — files are streamed straight
// to Cloudinary's "products/" folder, never written to local disk.
// See middleware/upload.js for the storage engine, filename strategy,
// and validation (allowed formats + max size).
const { upload } = require("../middleware/upload");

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
