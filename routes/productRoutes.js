// ─────────────────────────────────────────────────────────────────
//  routes/productRoutes.js  |  Elvar Clothing Backend
//  Public storefront routes — no authentication required.
// ─────────────────────────────────────────────────────────────────
"use strict";

const express = require("express");
const router  = express.Router();

const { getProducts, getProductById } = require("../controllers/productController");

// GET /api/products           (supports ?category=&page=&limit=)
router.get("/", getProducts);

// GET /api/products/:id
router.get("/:id", getProductById);

module.exports = router;
