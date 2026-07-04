// ─────────────────────────────────────────────────────────────────
//  controllers/adminDiscountController.js  |  Discount Management
//  Admin-only endpoints for creating, updating, and removing discounts
// ─────────────────────────────────────────────────────────────────
"use strict";

const { pool } = require("../config/db");

/**
 * POST /api/admin/products/:id/discount
 *
 * Create or update a discount for a product
 *
 * Request body:
 * {
 *   "original_price": 5000,
 *   "discount_price": 3500,
 *   "discount_end_date": "2026-12-31T23:59:59Z"
 * }
 *
 * Response includes:
 * - discount_percentage
 * - savings_amount
 * - audit trail entry
 */
const createDiscount = async (req, res) => {
  const { id } = req.params;
  const { original_price, discount_price, discount_end_date } = req.body;
  const admin_id = req.user?.id; // From auth middleware

  const connection = await pool.getConnection();

  try {
    // Validate price comparison
    if (parseFloat(discount_price) >= parseFloat(original_price)) {
      return res.status(400).json({
        success: false,
        message: `Discount price must be less than original price (${original_price})`,
      });
    }

    // Validate end date is in future
    const endDate = new Date(discount_end_date);
    if (endDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Discount end date must be in the future",
      });
    }

    // Start transaction
    await connection.beginTransaction();

    // Update product with discount
    const [updateResult] = await connection.execute(
      `UPDATE products
       SET discount_price = ?,
           discount_end_date = ?
       WHERE id = ? AND is_active = 1`,
      [discount_price, discount_end_date, id]
    );

    if (updateResult.affectedRows === 0) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Product not found or inactive",
      });
    }

    // Create audit trail
    const discount_percentage = (((parseFloat(original_price) - parseFloat(discount_price)) / parseFloat(original_price)) * 100).toFixed(2);

    await connection.execute(
      `INSERT INTO products_discount_audit
       (product_id, original_price, discount_price, discount_percentage, discount_end_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, original_price, discount_price, discount_percentage, discount_end_date, admin_id]
    );

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: "Discount created successfully",
      data: {
        product_id: id,
        original_price,
        discount_price,
        discount_percentage: `${discount_percentage}%`,
        savings_amount: (parseFloat(original_price) - parseFloat(discount_price)).toFixed(2),
        discount_end_date,
      },
    });
  } catch (err) {
    await connection.rollback();
    console.error("[createDiscount] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to create discount",
    });
  } finally {
    connection.release();
  }
};

/**
 * DELETE /api/admin/products/:id/discount
 *
 * Remove discount from a product (set to NULL)
 * Useful for expired or cancelled promotions
 */
const removeDiscount = async (req, res) => {
  const { id } = req.params;

  try {
    const [result] = await pool.execute(
      `UPDATE products
       SET discount_price = NULL,
           discount_end_date = NULL
       WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Discount removed successfully",
      product_id: id,
    });
  } catch (err) {
    console.error("[removeDiscount] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to remove discount",
    });
  }
};

/**
 * GET /api/admin/discounts/active
 *
 * Fetch all products with active discounts
 */
const getActiveDiscounts = async (req, res) => {
  const { page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  try {
    const [discounts] = await pool.execute(
      `SELECT
         p.id, p.title, p.price AS original_price,
         p.discount_price, p.discount_end_date,
         ROUND(((p.price - p.discount_price) / p.price * 100), 2) AS discount_percentage,
         ROUND((p.price - p.discount_price), 2) AS savings_amount,
         DATEDIFF(p.discount_end_date, NOW()) AS days_remaining,
         p.image_url
       FROM products p
       WHERE p.discount_end_date > NOW()
         AND p.discount_price IS NOT NULL
         AND p.is_active = 1
       ORDER BY p.discount_end_date ASC
       LIMIT ? OFFSET ?`,
      [parseInt(limit, 10), offset]
    );

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM products p
       WHERE p.discount_end_date > NOW()
         AND p.discount_price IS NOT NULL
         AND p.is_active = 1`
    );

    return res.status(200).json({
      success: true,
      total,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      discounts,
    });
  } catch (err) {
    console.error("[getActiveDiscounts] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch active discounts",
    });
  }
};

/**
 * GET /api/admin/discounts/expired
 *
 * Fetch all products with EXPIRED discounts
 * Helps admins clean up old promotions
 */
const getExpiredDiscounts = async (req, res) => {
  const { page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  try {
    const [discounts] = await pool.execute(
      `SELECT
         p.id, p.title, p.price AS original_price,
         p.discount_price, p.discount_end_date,
         ROUND(((p.price - p.discount_price) / p.price * 100), 2) AS discount_percentage,
         DATEDIFF(NOW(), p.discount_end_date) AS days_expired
       FROM products p
       WHERE p.discount_end_date <= NOW()
         AND p.discount_price IS NOT NULL
         AND p.is_active = 1
       ORDER BY p.discount_end_date DESC
       LIMIT ? OFFSET ?`,
      [parseInt(limit, 10), offset]
    );

    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM products p
       WHERE p.discount_end_date <= NOW()
         AND p.discount_price IS NOT NULL
         AND p.is_active = 1`
    );

    return res.status(200).json({
      success: true,
      total,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      discounts,
    });
  } catch (err) {
    console.error("[getExpiredDiscounts] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch expired discounts",
    });
  }
};

/**
 * GET /api/admin/discounts/audit?product_id=123
 *
 * Fetch discount audit trail for a product
 */
const getDiscountAudit = async (req, res) => {
  const { product_id, page = 1, limit = 50 } = req.query;

  if (!product_id || isNaN(product_id)) {
    return res.status(400).json({
      success: false,
      message: "Valid product_id is required",
    });
  }

  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  try {
    const [audit] = await pool.execute(
      `SELECT
         da.id,
         da.product_id,
         p.title,
         da.original_price,
         da.discount_price,
         da.discount_percentage,
         da.discount_start_date,
         da.discount_end_date,
         u.name AS created_by_name,
         da.created_at
       FROM products_discount_audit da
       LEFT JOIN products p ON p.id = da.product_id
       LEFT JOIN users u ON u.id = da.created_by
       WHERE da.product_id = ?
       ORDER BY da.created_at DESC
       LIMIT ? OFFSET ?`,
      [product_id, parseInt(limit, 10), offset]
    );

    return res.status(200).json({
      success: true,
      product_id: parseInt(product_id, 10),
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      audit,
    });
  } catch (err) {
    console.error("[getDiscountAudit] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch audit trail",
    });
  }
};

module.exports = {
  createDiscount,
  removeDiscount,
  getActiveDiscounts,
  getExpiredDiscounts,
  getDiscountAudit,
};
