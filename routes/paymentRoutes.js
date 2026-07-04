"use strict";

const express = require("express");
const router = express.Router();

const {
  getPayHereHash,
  handlePayHereNotification,
} = require("../controllers/orderController");

// POST /api/payments/hash
router.post("/hash", getPayHereHash);

// POST /api/payments/notify
router.post("/notify", handlePayHereNotification);

module.exports = router;
