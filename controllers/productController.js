// ─────────────────────────────────────────────────────────────────
//  controllers/productController.js  |  Elvar Clothing Backend
//  Public-facing endpoints with discount-aware pricing
// ─────────────────────────────────────────────────────────────────
"use strict";

const { pool } = require("../config/db");

// ─────────────────────────────────────────────────────────────────
//  SCHEMA VALIDATION: Check if discount columns exist
// ─────────────────────────────────────────────────────────────────

let discountColumnsExist = null; // Cache result to avoid repeated queries

/**
 * Check if discount columns (discount_price, discount_end_date) exist in products table.
 * This helps us handle graceful degradation if migration hasn't been run yet.
 */
async function checkDiscountColumnsExist() {
  if (discountColumnsExist !== null) return discountColumnsExist; // Return cached result

  try {
    const [columns] = await pool.execute(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_NAME = 'products' 
       AND COLUMN_NAME IN ('discount_price', 'discount_end_date')`
    );
    
    discountColumnsExist = columns.length === 2;
    
    if (discountColumnsExist) {
      console.log("✅  Discount columns exist in products table");
    } else {
      console.warn("⚠️   Discount columns NOT found. Run: mysql -u root -p elvar_clothing < sql/discount-schema.sql");
    }
    
    return discountColumnsExist;
  } catch (err) {
    console.error("❌  Error checking discount columns:", err.message);
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────
//  DYNAMIC SQL: Select discount fields only if they exist
// ─────────────────────────────────────────────────────────────────

const getDiscountSelectFields = (hasDiscountColumns) => {
  if (!hasDiscountColumns) {
    // Fallback: Without discount columns, use regular price
    return `
      p.price AS original_price,
      NULL AS discount_price,
      NULL AS discount_end_date,
      p.price AS current_price,
      FALSE AS is_discount_active,
      0 AS discount_percentage,
      0 AS savings_amount`;
  }

  // Full discount calculation when columns exist
  return `
    p.price AS original_price,
    p.discount_price,
    p.discount_end_date,
    CASE
      WHEN p.discount_end_date > NOW()
        AND p.discount_price IS NOT NULL
        AND p.price > 0
        AND p.discount_price > 0
      THEN p.discount_price
      ELSE p.price
    END AS current_price,
    (p.discount_end_date > NOW()
      AND p.discount_price IS NOT NULL
      AND p.price > 0
      AND p.discount_price > 0) AS is_discount_active,
    CASE
      WHEN p.discount_end_date > NOW()
        AND p.discount_price IS NOT NULL
        AND p.price > 0
        AND p.discount_price > 0
      THEN ROUND(((p.price - p.discount_price) / p.price * 100), 2)
      ELSE 0
    END AS discount_percentage,
    CASE
      WHEN p.discount_end_date > NOW()
        AND p.discount_price IS NOT NULL
        AND p.price > 0
        AND p.discount_price > 0
      THEN ROUND((p.price - p.discount_price), 2)
      ELSE 0
    END AS savings_amount`;
};

/**
 * GET /api/products
 * Query params: ?category=shirts&search=batik&page=1&limit=12
 *
 * Returns active products with stock details.
 * Uses pool.query() for complex GROUP BY + JSON_ARRAYAGG queries.
 */
const getProducts = async (req, res) => {
  // ═════════════════════════════════════════════════════════════════
  // DECLARE ALL VARIABLES AT FUNCTION SCOPE
  // ═════════════════════════════════════════════════════════════════
  let category = null;
  let search = null;
  let limit = 12;
  let offset = 0;
  let params = [];
  let whereParamsCount = 0;
  let WHERE = "p.is_active = 1";

  try {
    // ─────────────────────────────────────────────────────────────
    // 1. PARSE AND VALIDATE INPUT PARAMETERS
    // ─────────────────────────────────────────────────────────────
    category = req.query.category ? String(req.query.category).trim() : null;
    search = req.query.search ? String(req.query.search).trim() : null;

    // Parse limit: ensure integer, within range, default 12
    limit = parseInt(req.query.limit, 10);
    if (isNaN(limit) || limit < 1) {
      limit = 12;
    } else if (limit > 100) {
      limit = 100;
    }

    // Parse offset: ensure integer, non-negative, default 0
    offset = parseInt(req.query.offset, 10);
    if (isNaN(offset) || offset < 0) {
      offset = 0;
    }

    // Alternative: calculate offset from page parameter
    if (req.query.page) {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      offset = (page - 1) * limit;
    }

    // Ensure limit and offset are integers
    limit = Number.isInteger(limit) ? limit : parseInt(limit, 10);
    offset = Number.isInteger(offset) ? offset : parseInt(offset, 10);

    console.log("[getProducts] 🔍 Input Params:", { category, search, limit, offset });

    // ─────────────────────────────────────────────────────────────
    // 2. BUILD WHERE CLAUSE AND PARAMETERS
    // ─────────────────────────────────────────────────────────────
    const conditions = ["p.is_active = 1"];
    params = [];

    if (category) {
      conditions.push("LOWER(COALESCE(c.name, p.category)) = ?");
      params.push(category.toLowerCase());
      console.log("[getProducts] ✓ Category filter applied");
    }

    if (search) {
      conditions.push("(p.title LIKE ? OR p.description LIKE ?)");
      const searchTerm = `%${search}%`;
      params.push(searchTerm, searchTerm);
      console.log("[getProducts] ✓ Search filter applied");
    }

    WHERE = conditions.join(" AND ");
    whereParamsCount = params.length;

    console.log("[getProducts] WHERE clause:", WHERE);
    console.log("[getProducts] WHERE params:", whereParamsCount);

    // ─────────────────────────────────────────────────────────────
    // 3. BUILD FINAL PARAMETERS ARRAY (WHERE + LIMIT + OFFSET)
    // ─────────────────────────────────────────────────────────────
    params.push(limit);
    params.push(offset);

    console.log("[getProducts] 📊 Final params:", {
      whereParams: whereParamsCount,
      limitParam: limit,
      offsetParam: offset,
      totalParams: params.length,
      paramsArray: params
    });

    // ─────────────────────────────────────────────────────────────
    // 4. EXECUTE: FETCH PRODUCTS (using pool.query for complex query)
    // ─────────────────────────────────────────────────────────────
    const productsQuery = `
      SELECT
        p.id,
        p.title,
        p.description,
        p.price,
        COALESCE(c.name, p.category) AS category,
        p.category_id,
        p.image_url,
        p.size_chart_url,
        COALESCE(
          JSON_ARRAYAGG(
            CASE
              WHEN ps.size IS NOT NULL THEN JSON_OBJECT('size', ps.size, 'quantity', ps.quantity)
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
      LIMIT ? OFFSET ?
    `;

    console.log("[getProducts] 🔄 Using pool.query() for complex GROUP BY + JSON query...");
    console.log("[getProducts] Executing with", params.length, "parameters...");
    
    // pool.query() handles complex queries with GROUP BY, JSON functions better than execute()
    // It escapes parameters properly to prevent SQL injection while avoiding prepared statement parsing issues
    const [products] = await pool.query(productsQuery, params);

    console.log("[getProducts] ✅ Success! Found", products.length, "products");

    // ─────────────────────────────────────────────────────────────
    // 4.5 PARSE JSON FIELDS: MySQL returns JSON_ARRAYAGG as strings
    // ─────────────────────────────────────────────────────────────
    const parsedProducts = products.map((product) => {
      // Parse stock JSON if it's a string
      let parsedStock = product.stock;
      if (typeof product.stock === "string") {
        try {
          parsedStock = JSON.parse(product.stock);
          // Filter out any null entries from CASE WHEN PS.size IS NOT NULL
          parsedStock = Array.isArray(parsedStock)
            ? parsedStock.filter((item) => item !== null && item.size && item.quantity !== undefined)
            : [];
          console.log(`[getProducts] ✓ Parsed stock for product ${product.id}: ${parsedStock.length} sizes`);
        } catch (parseErr) {
          console.warn(`[getProducts] ⚠ Failed to parse stock JSON for product ${product.id}:`, parseErr.message);
          parsedStock = [];
        }
      }
      
      return {
        ...product,
        stock: parsedStock || [],
      };
    });

    console.log("[getProducts] ✓ All JSON fields parsed successfully");

    // ─────────────────────────────────────────────────────────────
    // 5. EXECUTE: GET TOTAL COUNT
    // ─────────────────────────────────────────────────────────────
    const countQuery = `
      SELECT COUNT(*) AS total
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE ${WHERE}
    `;

    // Use only WHERE params for count query (no LIMIT/OFFSET)
    const countParams = params.slice(0, whereParamsCount);
    console.log("[getProducts] 🔄 Executing count query with", countParams.length, "parameters...");
    
    // Use pool.query() for consistency with products query
    const [[{ total }]] = await pool.query(countQuery, countParams);

    console.log("[getProducts] Total products available:", total);

    // ─────────────────────────────────────────────────────────────
    // 6. RETURN SUCCESS RESPONSE
    // ─────────────────────────────────────────────────────────────
    return res.status(200).json({
      success: true,
      total,
      page: Math.ceil((offset + 1) / limit) || 1,
      limit,
      offset,
      products: parsedProducts,
    });


  } catch (err) {
    // ─────────────────────────────────────────────────────────────
    // ERROR HANDLING
    // ─────────────────────────────────────────────────────────────
    console.error("❌  [getProducts] ERROR DETAILS:");
    console.error("   Error Type:", err.constructor.name);
    console.error("   Error Message:", err.message);
    console.error("   Error Code:", err.code);
    console.error("   SQL State:", err.sqlState);

    // Debug parameter mismatch issues
    if (err.code === "ER_WRONG_ARGUMENTS") {
      console.error("   📊 PARAMETER DEBUG:");
      console.error("      - WHERE clause params:", whereParamsCount);
      console.error("      - LIMIT:", limit);
      console.error("      - OFFSET:", offset);
      console.error("      - Total params array:", params.length);
      console.error("      - All params:", params);
    }

    let debugMessage = "Failed to fetch products. Please try again.";

    if (err.code === "ER_WRONG_ARGUMENTS") {
      debugMessage = "Parameter mismatch in query. Check console for details.";
    } else if (err.code === "ER_BAD_FIELD_ERROR") {
      debugMessage = "Invalid column in query.";
    } else if (err.code === "PROTOCOL_CONNECTION_LOST") {
      debugMessage = "Database connection lost.";
    }

    return res.status(500).json({
      success: false,
      message: "Failed to fetch products.",
      error: err.message,
      debug: debugMessage,
    });
  }
};

/**
 * GET /api/products/:id
 *
 * Returns a single product with stock details and basic pricing.
 * Uses pool.query() for complex GROUP BY + JSON_ARRAYAGG queries.
 */
const getProductById = async (req, res) => {
  try {
    // ─────────────────────────────────────────────────────────────
    // 1. VALIDATION: Ensure ID is a positive integer
    // ─────────────────────────────────────────────────────────────
    const id = parseInt(req.params.id, 10);
    
    if (!Number.isInteger(id) || id <= 0) {
      console.warn("[getProductById] ⚠️  Invalid product ID:", req.params.id);
      return res.status(400).json({
        success: false,
        message: "Invalid product ID. Must be a positive integer.",
      });
    }

    console.log("[getProductById] 🔍 Fetching product ID:", id);

    // ─────────────────────────────────────────────────────────────
    // 2. EXECUTE QUERY: Fetch product with stock aggregation
    // ─────────────────────────────────────────────────────────────
    const query = `
      SELECT
        p.id,
        p.title,
        p.description,
        p.price,
        COALESCE(c.name, p.category) AS category,
        p.category_id,
        p.image_url,
        p.size_chart_url,
        p.created_at,
        COALESCE(
          JSON_ARRAYAGG(
            CASE
              WHEN ps.size IS NOT NULL THEN JSON_OBJECT('size', ps.size, 'quantity', ps.quantity)
              ELSE NULL
            END
          ), JSON_ARRAY()
        ) AS stock
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN product_stock ps ON ps.product_id = p.id
      WHERE p.id = ? AND p.is_active = 1
      GROUP BY p.id
    `;

    console.log("[getProductById] 🔄 Using pool.query() for complex GROUP BY + JSON query...");
    const [rows] = await pool.query(query, [id]);

    if (rows.length === 0) {
      console.log("[getProductById] ℹ️  Product not found - ID:", id);
      return res.status(404).json({
        success: false,
        message: "Product not found.",
      });
    }

    // ─────────────────────────────────────────────────────────────
    // 3. PARSE JSON FIELDS: MySQL returns JSON_ARRAYAGG as strings
    // ─────────────────────────────────────────────────────────────
    let product = rows[0];
    let parsedStock = product.stock;
    
    if (typeof product.stock === "string") {
      try {
        parsedStock = JSON.parse(product.stock);
        // Filter out any null entries from CASE WHEN ps.size IS NOT NULL
        parsedStock = Array.isArray(parsedStock)
          ? parsedStock.filter((item) => item !== null && item.size && item.quantity !== undefined)
          : [];
        console.log(`[getProductById] ✓ Parsed stock for product ${product.id}: ${parsedStock.length} sizes`);
      } catch (parseErr) {
        console.warn(`[getProductById] ⚠ Failed to parse stock JSON:`, parseErr.message);
        parsedStock = [];
      }
    }

    product = {
      ...product,
      stock: parsedStock || [],
    };

    console.log("[getProductById] ✅ Found product:", product.title);

    // ─────────────────────────────────────────────────────────────
    // 4. RETURN SUCCESS RESPONSE
    // ─────────────────────────────────────────────────────────────
    return res.status(200).json({
      success: true,
      product,
    });

  } catch (err) {
    // ─────────────────────────────────────────────────────────────
    // ERROR HANDLING
    // ─────────────────────────────────────────────────────────────
    console.error("❌  [getProductById] ERROR DETAILS:");
    console.error("   Error Type:", err.constructor.name);
    console.error("   Error Message:", err.message);
    console.error("   Error Code:", err.code);

    let debugMessage = "Failed to fetch product. Please try again.";

    if (err.code === "ER_BAD_FIELD_ERROR") {
      debugMessage = "Invalid column in query. Check server logs.";
    } else if (err.code === "ER_WRONG_ARGUMENTS") {
      debugMessage = "Parameter mismatch in query.";
    } else if (err.code === "PROTOCOL_CONNECTION_LOST") {
      debugMessage = "Database connection lost.";
    }

    return res.status(500).json({
      success: false,
      message: "Failed to fetch product.",
      error: err.message,
      debug: debugMessage,
    });
  }
};

module.exports = { 
  getProducts, 
  getProductById,
  checkDiscountColumnsExist,
  // Export schema check for initialization
  initializeSchema: checkDiscountColumnsExist,
};
