// ─────────────────────────────────────────────────────────────────
//  controllers/productControllerV2.js  |  With Discount Logic
//  Updated endpoints that include current_price calculation
// ─────────────────────────────────────────────────────────────────
"use strict";

const { pool } = require("../config/db");

/**
 * GET /api/products (with discount logic)
 * Query params: ?category=shirts&search=batik&page=1&limit=12
 *
 * Returns active products with:
 * - current_price (accounts for active discounts)
 * - is_discount_active (boolean)
 * - discount_percentage
 * - savings_amount
 * - stock information
 */
const getProducts = async (req, res) => {
  const { category, search, page = 1, limit = 12 } = req.query;
  const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

  try {
    console.log(`[getProducts] Incoming query - category: "${category}", search: "${search}"`);

    const conditions = ["p.is_active = 1"];
    const params = [];

    if (category) {
      conditions.push("LOWER(COALESCE(c.name, p.category)) = ?");
      params.push(category.toLowerCase().trim());
    }

    if (search) {
      conditions.push("(p.title LIKE ? OR p.description LIKE ?)");
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm);
    }

    const WHERE = conditions.join(" AND ");

    // ──────────────────────────────────────────────────────────────
    //  OPTIMIZED QUERY WITH DISCOUNT LOGIC
    //
    //  Key features:
    //  1. Calculates current_price conditionally:
    //     If discount_end_date > NOW() AND discount_price IS NOT NULL
    //       → Use discount_price
    //     Else
    //       → Use price
    //
    //  2. Includes discount metadata:
    //     - is_discount_active
    //     - discount_percentage
    //     - savings_amount
    //
    //  3. Uses efficient JSON aggregation for stock
    // ──────────────────────────────────────────────────────────────

    const [products] = await pool.execute(
      `SELECT 
         p.id, p.title, p.description,
         p.price AS original_price,
         p.discount_price,
         p.discount_end_date,
         
         -- Main discount logic: calculate current price
         CASE
           WHEN p.discount_end_date > NOW() AND p.discount_price IS NOT NULL
             THEN p.discount_price
           ELSE p.price
         END AS current_price,
         
         -- Flag to indicate if discount is currently active
         (p.discount_end_date > NOW() AND p.discount_price IS NOT NULL) AS is_discount_active,
         
         -- Calculate discount percentage
         CASE
           WHEN p.discount_price IS NOT NULL AND p.price > 0
             THEN ROUND(((p.price - p.discount_price) / p.price * 100), 2)
           ELSE 0
         END AS discount_percentage,
         
         -- Calculate savings amount
         CASE
           WHEN p.discount_price IS NOT NULL
             THEN ROUND((p.price - p.discount_price), 2)
           ELSE 0
         END AS savings_amount,
         
         COALESCE(c.name, p.category) AS category,
         p.category_id,
         p.image_url, p.size_chart_url,
         
         -- Stock aggregation as JSON
         COALESCE(
           JSON_ARRAYAGG(
             CASE
               WHEN ps.size IS NOT NULL 
                 THEN JSON_OBJECT('size', ps.size, 'quantity', ps.quantity)
               ELSE NULL
             END
           ), JSON_ARRAY()
         ) AS stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN product_stock ps ON ps.product_id = p.id
       WHERE ${WHERE}
       GROUP BY p.id
       ORDER BY p.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit, 10), offset]
    );

    // Get total count for pagination
    const [[{ total }]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${WHERE}`,
      params
    );

    return res.status(200).json({
      success: true,
      total,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      products,
    });
  } catch (err) {
    console.error("[getProducts] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch products." });
  }
};

/**
 * GET /api/products/:id (with discount logic)
 *
 * Returns a single product with:
 * - Full discount metadata
 * - Stock details
 * - Pricing calculations
 */
const getProductById = async (req, res) => {
  const { id } = req.params;

  try {
    const [rows] = await pool.execute(
      `SELECT 
         p.id, p.title, p.description,
         p.price AS original_price,
         p.discount_price,
         p.discount_end_date,
         
         -- Current price calculation
         CASE
           WHEN p.discount_end_date > NOW() AND p.discount_price IS NOT NULL
             THEN p.discount_price
           ELSE p.price
         END AS current_price,
         
         -- Discount active flag
         (p.discount_end_date > NOW() AND p.discount_price IS NOT NULL) AS is_discount_active,
         
         -- Discount percentage
         CASE
           WHEN p.discount_price IS NOT NULL AND p.price > 0
             THEN ROUND(((p.price - p.discount_price) / p.price * 100), 2)
           ELSE 0
         END AS discount_percentage,
         
         -- Savings amount
         CASE
           WHEN p.discount_price IS NOT NULL
             THEN ROUND((p.price - p.discount_price), 2)
           ELSE 0
         END AS savings_amount,
         
         COALESCE(c.name, p.category) AS category,
         p.category_id,
         p.image_url, p.size_chart_url, p.created_at,
         
         -- Stock as JSON
         COALESCE(
           JSON_ARRAYAGG(
             CASE
               WHEN ps.size IS NOT NULL 
                 THEN JSON_OBJECT('size', ps.size, 'quantity', ps.quantity)
               ELSE NULL
             END
           ), JSON_ARRAY()
         ) AS stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN product_stock ps ON ps.product_id = p.id
       WHERE p.id = ? AND p.is_active = 1
       GROUP BY p.id`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    return res.status(200).json({ success: true, product: rows[0] });
  } catch (err) {
    console.error("[getProductById] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch product." });
  }
};

/**
 * GET /api/products/category/:categoryId
 * Fetch products by category with discount pricing
 */
const getProductsByCategory = async (req, res) => {
  try {
    const { categoryId } = req.params;
    const { page = 1, limit = 12 } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    const [products] = await pool.execute(
      `SELECT
         p.id, p.title, p.description,
         p.price AS original_price,
         CASE
           WHEN p.discount_end_date > NOW() AND p.discount_price IS NOT NULL
             THEN p.discount_price
           ELSE p.price
         END AS current_price,
         (p.discount_end_date > NOW() AND p.discount_price IS NOT NULL) AS is_discount_active,
         CASE
           WHEN p.discount_price IS NOT NULL AND p.price > 0
             THEN ROUND(((p.price - p.discount_price) / p.price * 100), 2)
           ELSE 0
         END AS discount_percentage,
         p.image_url,
         c.name AS category_name
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p.category_id = ? AND p.is_active = 1
       ORDER BY p.created_at DESC
       LIMIT ? OFFSET ?`,
      [categoryId, parseInt(limit, 10), offset]
    );

    const [[{ total }]] = await pool.execute(
      "SELECT COUNT(*) AS total FROM products WHERE category_id = ? AND is_active = 1",
      [categoryId]
    );

    return res.status(200).json({
      success: true,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      total,
      products,
    });
  } catch (err) {
    console.error("[getProductsByCategory] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch products",
    });
  }
};

/**
 * GET /api/products/discounted
 * Fetch only products with active discounts
 */
const getDiscountedProducts = async (req, res) => {
  try {
    const { page = 1, limit = 12 } = req.query;
    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);

    const [products] = await pool.execute(
      `SELECT
         p.id, p.title, p.description,
         p.price AS original_price,
         p.discount_price AS current_price,
         TRUE AS is_discount_active,
         ROUND(((p.price - p.discount_price) / p.price * 100), 2) AS discount_percentage,
         ROUND((p.price - p.discount_price), 2) AS savings_amount,
         p.discount_end_date,
         p.image_url,
         c.name AS category_name,
         DATEDIFF(p.discount_end_date, NOW()) AS days_remaining
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p.discount_end_date > NOW()
         AND p.discount_price IS NOT NULL
         AND p.is_active = 1
       ORDER BY p.discount_end_date ASC, RAND()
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
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      total,
      products,
    });
  } catch (err) {
    console.error("[getDiscountedProducts] Error:", err.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch discounted products",
    });
  }
};

module.exports = { 
  getProducts, 
  getProductById, 
  getProductsByCategory,
  getDiscountedProducts
};
