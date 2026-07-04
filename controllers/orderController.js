// ─────────────────────────────────────────────────────────────────
//  controllers/orderController.js  |  Elvar Clothing Backend
// ─────────────────────────────────────────────────────────────────
"use strict";

const crypto = require("crypto");
const { pool }                         = require("../config/db");
const { sendOrderConfirmationEmail }   = require("../utils/sendEmail");

// ─── Sri Lanka Shipping Rate Table ───────────────────────────────
//
// Colombo and Gampaha get a flat Rs. 350 rate.
// All other districts are Rs. 500.
// Store Pickup is always free regardless of district.

const SHIPPING_350_DISTRICTS = new Set([
  "colombo",
  "gampaha",
]);

/**
 * Returns the shipping fee for the selected district.
 *
 * @param {string} district  – delivery district name (case-insensitive)
 * @returns {number} shipping fee in LKR
 */
function getShippingCostForDistrict(district) {
  const normalised = (district || "").toLowerCase().trim();
  return SHIPPING_350_DISTRICTS.has(normalised) ? 350 : 500;
}

/**
 * Calculates the flat shipping fee based on payment method and district.
 *
 * @param {string} paymentMethod  – 'COD' | 'Bank Transfer' | 'Store Pickup' | 'PayHere'
 * @param {string} district       – delivery district name (case-insensitive)
 * @returns {number} shipping fee in LKR
 */
function calculateShippingFee(paymentMethod, district) {
  if (paymentMethod === "Store Pickup") return 0;
  return getShippingCostForDistrict(district);
}

/** Returns a lowercase MD5 hex string. */
function md5(value) {
  return crypto.createHash("md5").update(String(value), "utf8").digest("hex");
}

/**
 * Generates the PayHere payment hash.
 *
 * PayHere's required formula:
 *   MD5( merchant_id + order_id + amount + currency + UPPERCASE( MD5(merchant_secret) ) )
 *
 * CRITICAL: The inner MD5 of merchant_secret MUST be uppercased before
 * concatenation. Failing to uppercase the inner hash is the most common
 * cause of "Unauthorized payment request" errors.
 *
 * @returns {string} Uppercase MD5 hash string
 */
function generatePayHereHash({ merchant_id, order_id, amount, currency, merchant_secret }) {
  // FIX: .toUpperCase() on the inner hash — was missing, causing "Unauthorized payment request"
  const secretHash = md5(merchant_secret).toUpperCase(); // ✅ e.g. "A3F2C1..."
  const payload    = `${merchant_id}${order_id}${amount}${currency}${secretHash}`;
  return md5(payload).toUpperCase();
}

// ─── PayHere: Generate Hash ───────────────────────────────────────

const getPayHereHash = (req, res) => {
  const { order_id, amount, currency = process.env.PAYHERE_CURRENCY || "LKR" } = req.body;
  const merchant_id     = String(process.env.PAYHERE_MERCHANT_ID     || "").trim();
  const merchant_secret = String(process.env.PAYHERE_MERCHANT_SECRET || "").trim();

  if (!merchant_id || !merchant_secret) {
    console.error("[getPayHereHash] Missing PayHere credentials at runtime", {
      merchant_id:     merchant_id     ? "SET" : "MISSING",
      merchant_secret: merchant_secret ? "SET" : "MISSING",
    });
    return res
      .status(500)
      .json({ success: false, message: "PayHere credentials are not configured." });
  }

  if (!order_id || !amount) {
    return res
      .status(400)
      .json({ success: false, message: "order_id and amount are required." });
  }

  // Normalise amount to exactly 2 decimal places — must match frontend payload exactly
  const normalizedAmount   = typeof amount === "number"
    ? amount.toFixed(2)
    : String(amount).trim();
  const normalizedCurrency = String(currency).trim().toUpperCase();
  const normalizedOrderId  = String(order_id).trim();

  const hash = generatePayHereHash({
    merchant_id,
    order_id:        normalizedOrderId,
    amount:          normalizedAmount,
    currency:        normalizedCurrency,
    merchant_secret,
  });

  return res.status(200).json({
    success: true,
    hash,
    merchant_id,
    currency: normalizedCurrency,
  });
};

// ─── PayHere: Notify Handler ──────────────────────────────────────

/**
 * POST /api/payments/notify
 *
 * PayHere posts payment status to this endpoint.
 *
 * Notification hash formula (different from payment hash — includes status_code):
 *   MD5( merchant_id + order_id + payhere_amount + payhere_currency + status_code
 *        + UPPERCASE( MD5(merchant_secret) ) )
 */
const handlePayHereNotification = async (req, res) => {
  const {
    merchant_id,
    order_id,
    payhere_amount,
    payhere_currency,
    status_code,
    md5sig,
    custom_1: customerEmail,
  } = req.body;

  const expectedMerchantId = String(process.env.PAYHERE_MERCHANT_ID     || "").trim();
  const merchant_secret    = String(process.env.PAYHERE_MERCHANT_SECRET  || "").trim();
  const expectedCurrency   = String(process.env.PAYHERE_CURRENCY         || "LKR").trim().toUpperCase();

  const logAndOk = (reason, details) => {
    console.warn(`[handlePayHereNotification] ${reason}`, details || {});
    return res.status(200).send("OK");
  };

  if (!expectedMerchantId || !merchant_secret) {
    console.error("[handlePayHereNotification] Missing PayHere server credentials");
    return res.status(500).send("INVALID");
  }

  if (
    !merchant_id     ||
    !order_id        ||
    !payhere_amount  ||
    !payhere_currency ||
    !status_code     ||
    !md5sig
  ) {
    return logAndOk("MISSING_PAYHERE_FIELDS", {
      merchant_id, order_id, payhere_amount, payhere_currency, status_code, md5sig,
    });
  }

  if (String(merchant_id).trim() !== expectedMerchantId) {
    return logAndOk("MERCHANT_ID_MISMATCH", {
      received: merchant_id,
      expected: expectedMerchantId,
    });
  }

  const normalizedCurrency = String(payhere_currency).trim().toUpperCase();
  if (normalizedCurrency !== expectedCurrency) {
    return logAndOk("CURRENCY_MISMATCH", {
      received: normalizedCurrency,
      expected: expectedCurrency,
    });
  }

  try {
    const [orderRows] = await pool.execute(
      `SELECT id, status, total_price, shipping_fee, payment_method,
              customer_name, items_json, street_address, city, postal_code, delivery_district
       FROM orders
       WHERE id = ?`,
      [order_id]
    );

    if (!Array.isArray(orderRows) || orderRows.length === 0) {
      return logAndOk("ORDER_NOT_FOUND", { order_id });
    }

    const order = orderRows[0];

    const expectedAmount  = Number(order.total_price).toFixed(2);
    const normalizedAmount = String(payhere_amount).trim();

    if (normalizedAmount !== expectedAmount) {
      return logAndOk("AMOUNT_MISMATCH", {
        order_id,
        expectedAmount,
        receivedAmount: normalizedAmount,
      });
    }

    // FIX: md5(merchant_secret) MUST be uppercased before concatenation.
    // PayHere notification hash formula:
    //   MD5( merchant_id + order_id + amount + currency + status_code + UPPERCASE(MD5(secret)) )
    const expectedMd5 = md5(
      `${merchant_id}${order_id}${normalizedAmount}${normalizedCurrency}${status_code}${md5(merchant_secret).toUpperCase()}`
      //                                                                                  ↑ FIX: .toUpperCase() was missing
    ).toUpperCase();

    if (expectedMd5 !== String(md5sig).toUpperCase()) {
      return logAndOk("INVALID_HASH", {
        order_id,
        expectedMd5,
        receivedMd5: md5sig,
      });
    }

    if (String(status_code).trim() !== "2") {
      return logAndOk("NON_SUCCESS_STATUS_CODE", { order_id, status_code });
    }

    if (String(order.status).trim().toLowerCase() === "paid") {
      return logAndOk("ORDER_ALREADY_PAID", { order_id });
    }

    const [updateResult] = await pool.execute(
      `UPDATE orders
       SET status = 'Paid'
       WHERE id = ? AND status != 'Paid'`,
      [order_id]
    );

    if (!updateResult || updateResult.affectedRows === 0) {
      return logAndOk("ORDER_UPDATE_FAILED", { order_id });
    }

    if (customerEmail && String(customerEmail).trim()) {
      const items = typeof order.items_json === "string"
        ? JSON.parse(order.items_json)
        : order.items_json;

      const shippingAddress = order.delivery_district
        ? `${order.street_address}, ${order.city}, ${order.delivery_district}`
        : `${order.street_address}, ${order.city}`;

      const subtotal = Number(order.total_price) - Number(order.shipping_fee);

      try {
        await sendOrderConfirmationEmail(String(customerEmail).trim(), {
          customerName:  order.customer_name || "Customer",
          orderId:       order_id,
          items,
          shippingAddress,
          postalCode:    order.postal_code || "",
          subtotal:      Number.isFinite(subtotal) ? subtotal : 0,
          shippingFee:   Number(order.shipping_fee) || 0,
          totalAmount:   Number(order.total_price)  || 0,
          paymentMethod: order.payment_method || "PayHere",
          orderStatus:   "Paid",
        });
      } catch (emailError) {
        console.error(
          "[handlePayHereNotification] PayHere confirmation email failed:",
          emailError.message || emailError
        );
      }
    } else {
      console.warn(
        "[handlePayHereNotification] custom_1 user email missing; skipping confirmation email",
        { order_id }
      );
    }

    return res.status(200).send("OK");
  } catch (err) {
    console.error(
      "[handlePayHereNotification] Error processing PayHere notification:",
      err.message || err
    );
    return res.status(500).send("INVALID");
  }
};

// ─── Shipping Fee ─────────────────────────────────────────────────

const getShippingFee = (req, res) => {
  const district = req.query.district;
  if (!district || typeof district !== "string") {
    return res.status(400).json({
      success: false,
      message: "district query parameter is required.",
    });
  }

  const shippingFee = getShippingCostForDistrict(district);
  return res.status(200).json({ success: true, shipping_fee: shippingFee });
};

// ─── Create Order ─────────────────────────────────────────────────

/**
 * POST /api/orders/create
 * Auth: verifyToken (customer or admin)
 *
 * Body:
 * {
 *   items: [
 *     { product_id: 3, size: "M", quantity: 2 },
 *     { product_id: 7, size: "L", quantity: 1 }
 *   ],
 *   payment_method: "COD" | "Bank Transfer" | "Store Pickup" | "PayHere",
 *   delivery_district: "Colombo"   // omit if Store Pickup
 * }
 *
 * Flow:
 *  1. Validate input.
 *  2. Calculate shipping fee.
 *  3. Open a MySQL TRANSACTION on elvar_clothing.
 *  4. For each item → SELECT … FOR UPDATE to lock the stock row.
 *  5. If any item has insufficient stock → ROLLBACK immediately.
 *  6. Deduct stock via UPDATE.
 *  7. Fetch product details to build items_json.
 *  8. INSERT into orders.
 *  9. COMMIT.
 * 10. Send HTML confirmation email (non-blocking).
 */
const createOrder = async (req, res) => {
  const {
    items,
    payment_method,
    delivery_district,
    customer_name,
    phone_number,
    street_address,
    city,
    postal_code,
  } = req.body;
  const userId    = req.user.id;
  const userEmail = req.user.email;
  const userName  = req.user.name;

  // ── Input validation ──────────────────────────────────────────
  if (!items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Order must contain at least one item.",
    });
  }

  const validPaymentMethods = ["COD", "Bank Transfer", "Store Pickup", "PayHere"];
  if (!validPaymentMethods.includes(payment_method)) {
    return res.status(400).json({
      success: false,
      message: `payment_method must be one of: ${validPaymentMethods.join(", ")}.`,
    });
  }

  if (
    !customer_name   || !customer_name.trim()   ||
    !phone_number    || !phone_number.trim()     ||
    !street_address  || !street_address.trim()   ||
    !city            || !city.trim()             ||
    !postal_code     || !postal_code.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Please provide your full name, phone number, street address, city, and postal code.",
    });
  }

  if (payment_method !== "Store Pickup" && !delivery_district) {
    return res.status(400).json({
      success: false,
      message: "delivery_district is required for delivery orders.",
    });
  }

  for (const item of items) {
    if (!item.product_id || !item.size || !item.quantity || item.quantity < 1) {
      return res.status(400).json({
        success: false,
        message: "Each item must have product_id, size, and a quantity ≥ 1.",
      });
    }
  }

  // ── Shipping fee ──────────────────────────────────────────────
  const shippingFee = calculateShippingFee(payment_method, delivery_district);

  // ── Begin MySQL Transaction ───────────────────────────────────
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const enrichedItems = [];
    let subtotal = 0;

    for (const item of items) {
      // Lock the stock row to prevent race conditions
      const [stockRows] = await conn.execute(
        `SELECT ps.id, ps.quantity, p.title, p.price
         FROM product_stock ps
         JOIN products p ON ps.product_id = p.id
         WHERE ps.product_id = ? AND ps.size = ?
         FOR UPDATE`,
        [item.product_id, item.size]
      );

      if (stockRows.length === 0) {
        await conn.rollback();
        return res.status(404).json({
          success: false,
          message: `Product ID ${item.product_id} (size ${item.size}) not found in stock.`,
        });
      }

      const stockRow = stockRows[0];

      if (stockRow.quantity < item.quantity) {
        await conn.rollback();
        return res.status(409).json({
          success: false,
          message: `Insufficient stock for "${stockRow.title}" (size ${item.size}). Available: ${stockRow.quantity}, Requested: ${item.quantity}.`,
        });
      }

      await conn.execute(
        `UPDATE product_stock
         SET quantity = quantity - ?
         WHERE id = ?`,
        [item.quantity, stockRow.id]
      );

      const lineTotal = parseFloat(stockRow.price) * item.quantity;
      subtotal += lineTotal;

      enrichedItems.push({
        product_id: item.product_id,
        title:      stockRow.title,
        size:       item.size,
        quantity:   item.quantity,
        unit_price: parseFloat(stockRow.price),
      });
    }

    const totalPrice      = subtotal + shippingFee;
    const shippingAddress = `${street_address.trim()}, ${city.trim()}${delivery_district ? `, ${delivery_district}` : ""}`;

    const [orderResult] = await conn.execute(
      `INSERT INTO orders
         (user_id, items_json, total_price, payment_method,
          delivery_district, shipping_fee,
          customer_name, phone_number, street_address, city, postal_code,
          status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        userId,
        JSON.stringify(enrichedItems),
        totalPrice,
        payment_method,
        delivery_district || null,
        shippingFee,
        customer_name.trim(),
        phone_number.trim(),
        street_address.trim(),
        city.trim(),
        postal_code.trim(),
      ]
    );

    const orderId = orderResult.insertId;

    await conn.commit();
    conn.release();

    // Send confirmation email (non-blocking — failure does not affect order response)
    try {
      await sendOrderConfirmationEmail(userEmail, {
        customerName:    userName,
        orderId,
        items:           enrichedItems,
        shippingAddress,
        postalCode:      postal_code.trim(),
        phoneNumber:     phone_number.trim(),
        subtotal,
        shippingFee,
        totalAmount:     totalPrice,
        paymentMethod:   payment_method,
        orderStatus:     "Pending",
      });
    } catch (emailError) {
      console.error(
        "[sendOrderConfirmationEmail] Email delivery failed:",
        emailError.message || emailError
      );
    }

    return res.status(201).json({
      success: true,
      message: "Order placed successfully.",
      order: {
        id:                orderId,
        items:             enrichedItems,
        subtotal:          subtotal.toFixed(2),
        shipping_fee:      shippingFee.toFixed(2),
        total_price:       totalPrice.toFixed(2),
        payment_method,
        customer_name:     customer_name.trim(),
        phone_number:      phone_number.trim(),
        street_address:    street_address.trim(),
        city:              city.trim(),
        postal_code:       postal_code.trim(),
        delivery_district: delivery_district || null,
        status:            "Pending",
      },
    });
  } catch (err) {
    await conn.rollback();
    conn.release();
    console.error("[createOrder] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Order failed. Please try again.",
    });
  }
};

// ─── Get My Orders ────────────────────────────────────────────────

/**
 * GET /api/orders/my-orders
 * Auth: verifyToken
 *
 * Returns all orders for the currently authenticated customer, newest first.
 */
const getMyOrders = async (req, res) => {
  try {
    const [orders] = await pool.execute(
      `SELECT id, items_json, total_price, shipping_fee, payment_method,
              customer_name, phone_number, street_address, city, postal_code,
              delivery_district, status, created_at
       FROM orders
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    const parsed = orders.map((o) => ({
      ...o,
      items_json: typeof o.items_json === "string"
        ? JSON.parse(o.items_json)
        : o.items_json,
    }));

    return res.status(200).json({ success: true, orders: parsed });
  } catch (err) {
    console.error("[getMyOrders] Error:", err.message);
    return res.status(500).json({ success: false, message: "Could not fetch orders." });
  }
};

module.exports = {
  createOrder,
  getMyOrders,
  getShippingFee,
  getPayHereHash,
  handlePayHereNotification,
};