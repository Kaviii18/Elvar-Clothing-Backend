// ─────────────────────────────────────────────────────────────────
//  routes/orderRoutes.js  |  Elvar Clothing Backend
// ─────────────────────────────────────────────────────────────────
"use strict";

const express = require("express");
const router  = express.Router();

const { createOrder, getMyOrders, getShippingFee } = require("../controllers/orderController");
const { verifyToken }                             = require("../middleware/auth");

// GET  /api/orders/shipping-fee?district=Colombo
router.get("/shipping-fee", getShippingFee);

// POST /api/orders/create     (authenticated customers)
router.post("/create", verifyToken, createOrder);

// GET  /api/orders/my-orders  (authenticated customers)
router.get("/my-orders", verifyToken, getMyOrders);

module.exports = router;
