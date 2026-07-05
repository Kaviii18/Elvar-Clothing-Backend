// ─────────────────────────────────────────────────────────────────
//  routes/adminDiscountRoutes.js  |  Admin Discount Endpoints
//  Routes for managing product discounts
// ─────────────────────────────────────────────────────────────────
"use strict";

const express = require("express");
const router = express.Router();
const adminDiscountController = require("../controllers/adminDiscountController");
const { validateDiscount, validateDiscountVsOriginal } = require("../middleware/discountValidator");
const { verifyToken, requireAdmin } = require("../middleware/auth");

/**
 * Apply authentication and admin verification middleware to all routes
 * NOTE: middleware/auth.js exports `verifyToken` / `requireAdmin` — this
 * previously imported non-existent `authMiddleware` / `adminOnly` names,
 * which crashed the server at startup with
 * "TypeError: Router.use() requires a middleware function".
 */
router.use(verifyToken);
router.use(requireAdmin);

/**
 * POST /api/admin/products/:id/discount
 * Create or update discount for a product
 */
router.post("/:productId/discount", validateDiscount, validateDiscountVsOriginal, adminDiscountController.createDiscount);

/**
 * DELETE /api/admin/products/:id/discount
 * Remove discount from a product
 */
router.delete("/:productId/discount", adminDiscountController.removeDiscount);

/**
 * GET /api/admin/discounts/active
 * Fetch all active discounts (paginated)
 */
router.get("/discounts/active", adminDiscountController.getActiveDiscounts);

/**
 * GET /api/admin/discounts/expired
 * Fetch all expired discounts (for cleanup)
 */
router.get("/discounts/expired", adminDiscountController.getExpiredDiscounts);

/**
 * GET /api/admin/discounts/audit?product_id=123
 * Fetch discount audit trail for a product
 */
router.get("/discounts/audit", adminDiscountController.getDiscountAudit);

module.exports = router;
