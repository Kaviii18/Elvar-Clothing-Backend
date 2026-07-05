// ─────────────────────────────────────────────────────────────────
//  controllers/adminController.js  |  Elvar Clothing Backend
// ─────────────────────────────────────────────────────────────────
"use strict";

const { pool } = require("../config/db");

// ─── Product Management ───────────────────────────────────────────

/**
 * POST /api/admin/products/add
 * Auth: verifyToken + requireAdmin
 * Supports file upload via multer + Cloudinary (middleware/upload.js).
 * Expects 'image' (and optionally 'sizeChart') in req.files, and text
 * fields in req.body. 'stock' can arrive as a JSON string from
 * FormData, which we parse.
 */
const addProduct = async (req, res) => {
  const { title, description, price, category_id, stock } = req.body;

  // ── Validation ────────────────────────────────────────────────
  if (!title || !price || !category_id) {
    return res.status(400).json({ success: false, message: "title, price, and category are required." });
  }

  if (isNaN(price) || parseFloat(price) <= 0) {
    return res.status(400).json({ success: false, message: "price must be a positive number." });
  }

  const categoryId = parseInt(category_id, 10);
  if (isNaN(categoryId) || categoryId <= 0) {
    return res.status(400).json({ success: false, message: "category_id must be a valid category id." });
  }

  let parsedStock = stock;
  if (typeof stock === "string") {
    try {
      parsedStock = JSON.parse(stock);
    } catch (e) {
      return res.status(400).json({ success: false, message: "Invalid stock format. Must be a valid array." });
    }
  }

  if (!Array.isArray(parsedStock) || parsedStock.length === 0) {
    return res.status(400).json({
      success: false,
      message: "stock must be a non-empty array of { size, quantity } objects.",
    });
  }

  for (const entry of parsedStock) {
    if (!entry.size || entry.quantity === undefined || entry.quantity < 0) {
      return res.status(400).json({
        success: false,
        message: "Each stock entry must have a size and a non-negative quantity.",
      });
    }
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    const [categoryRows] = await conn.execute(
      `SELECT id, name FROM categories WHERE id = ?`,
      [categoryId]
    );

    if (categoryRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ success: false, message: "Category not found." });
    }

    const categoryName = categoryRows[0].name;
    const files = req.files || {};
    const imgFile = Array.isArray(files.image) ? files.image[0] : files.image || null;
    const sizeChartFile = Array.isArray(files.sizeChart) ? files.sizeChart[0] : files.sizeChart || null;

    // With the Cloudinary storage engine (middleware/upload.js), multer
    // exposes the fully-qualified HTTPS Cloudinary URL on `file.path`
    // (not a local disk path) and the Cloudinary public_id on
    // `file.filename`. We only ever persist the secure_url.
    const finalImageUrl = imgFile ? imgFile.path : null;
    const finalSizeChartUrl = sizeChartFile ? sizeChartFile.path : null;

    const [productResult] = await conn.execute(
      `INSERT INTO products (title, description, price, category, category_id, image_url, size_chart_url)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        title.trim(),
        description || null,
        parseFloat(price),
        categoryName,
        categoryId,
        finalImageUrl,
        finalSizeChartUrl,
      ]
    );

    const productId = productResult.insertId;

    const stockValues = parsedStock.map((s) => [productId, s.size.toUpperCase(), parseInt(s.quantity, 10)]);
    const placeholders = stockValues.map(() => "(?, ?, ?)").join(", ");
    const flatParams = stockValues.flat();

    await conn.execute(
      `INSERT INTO product_stock (product_id, size, quantity) VALUES ${placeholders}`,
      flatParams
    );

    await conn.commit();

    return res.status(201).json({
      success: true,
      message: "Product added successfully with image upload!",
      product: {
        id: productId,
        title,
        price: parseFloat(price),
        category: categoryName,
        category_id: categoryId,
        stock: parsedStock,
        image_url: finalImageUrl,
        size_chart_url: finalSizeChartUrl,
      },
    });
  } catch (err) {
    console.error("[addProduct] Error:", err?.message || err);
    if (conn) {
      try {
        await conn.rollback();
      } catch (rollbackErr) {
        console.error("[addProduct] Rollback failed:", rollbackErr?.message || rollbackErr);
      }
    }
    return res.status(500).json({ success: false, message: "Failed to add product." });
  } finally {
    if (conn) conn.release();
  }
};

/**
 * PUT /api/admin/products/:id
 * Supports optional image upload update via multer as well.
 */
const updateProduct = async (req, res) => {
  const productId = parseInt(req.params.id, 10);
  const { title, description, price, category, category_id, is_active } = req.body;

  const [existingRows] = await pool.execute(
    `SELECT category FROM products WHERE id = ?`,
    [productId]
  );

  if (existingRows.length === 0) {
    return res.status(404).json({ success: false, message: 'Product not found.' });
  }

  const existingProduct = existingRows[0];
  let targetCategoryName = existingProduct.category;

  const fields = [];
  const values = [];

  try {
    if (title !== undefined) {
      fields.push("title = ?");
      values.push(title.trim());
    }

    if (description !== undefined) {
      fields.push("description = ?");
      values.push(description);
    }

    if (price !== undefined) {
      fields.push("price = ?");
      values.push(parseFloat(price));
    }

    if (category_id !== undefined) {
      const categoryId = parseInt(category_id, 10);
      if (isNaN(categoryId) || categoryId <= 0) {
        return res.status(400).json({ success: false, message: "category_id must be a valid category id." });
      }

      const [categoryRows] = await pool.execute(
        `SELECT id, name FROM categories WHERE id = ?`,
        [categoryId]
      );

      if (categoryRows.length === 0) {
        return res.status(400).json({ success: false, message: "Category not found." });
      }

      const categoryName = categoryRows[0].name;
      targetCategoryName = categoryName;

      fields.push("category_id = ?");
      values.push(categoryId);
      fields.push("category = ?");
      values.push(categoryName);
    } else if (category !== undefined) {
      const trimmedCategory = category.trim();
      targetCategoryName = trimmedCategory;

      fields.push("category = ?");
      values.push(trimmedCategory);

      const [categoryRows] = await pool.execute(
        `SELECT id FROM categories WHERE LOWER(name) = ?`,
        [trimmedCategory.toLowerCase()]
      );

      if (categoryRows.length > 0) {
        fields.push("category_id = ?");
        values.push(categoryRows[0].id);
      } else {
        fields.push("category_id = NULL");
      }
    }

    if (is_active !== undefined) {
      fields.push("is_active = ?");
      values.push(is_active ? 1 : 0);
    }

    if (req.files) {
      const files = req.files || {};
      const imgFile = Array.isArray(files.image) ? files.image[0] : files.image || null;
      const sizeChartFile = Array.isArray(files.sizeChart) ? files.sizeChart[0] : files.sizeChart || null;

      // Same as addProduct: file.path is the Cloudinary secure_url,
      // not a local disk path — see middleware/upload.js.
      if (imgFile) {
        fields.push("image_url = ?");
        values.push(imgFile.path);
      }
      if (sizeChartFile) {
        fields.push("size_chart_url = ?");
        values.push(sizeChartFile.path);
      }
    }

    if (fields.length === 0) {
      return res.status(400).json({ success: false, message: "No fields provided to update." });
    }

    values.push(productId);
    const [result] = await pool.execute(
      `UPDATE products SET ${fields.join(", ")} WHERE id = ?`,
      values
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    return res.status(200).json({ success: true, message: "Product updated successfully." });
  } catch (err) {
    console.error("[updateProduct] Error:", err?.message || err);
    return res.status(500).json({ success: false, message: "Failed to update product." });
  }
};

/**
 * GET /api/admin/products
 */
const getAllProducts = async (req, res) => {
  try {
    const [products] = await pool.execute(
      `SELECT p.id, p.title, p.description, p.price,
              COALESCE(c.name, p.category) AS category,
              p.category_id,
              p.image_url, p.is_active, p.created_at,
              JSON_ARRAYAGG(
                JSON_OBJECT('size', ps.size, 'quantity', ps.quantity)
              ) AS stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN product_stock ps ON ps.product_id = p.id
       GROUP BY p.id
       ORDER BY p.created_at DESC`
    );

    return res.status(200).json({ success: true, products });
  } catch (err) {
    console.error("[getAllProducts] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch products." });
  }
};

// ─── Order Management ─────────────────────────────────────────────

/**
 * GET /api/admin/orders
 */
const getAllOrders = async (req, res) => {
  try {
    const [orders] = await pool.execute(
      `SELECT o.id, o.user_id, u.name AS customer_name, u.email AS customer_email,
              o.items_json, o.total_price, o.shipping_fee, o.payment_method,
              o.delivery_district, o.status, o.created_at
       FROM orders o
       JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC`
    );

    const parsed = orders.map((o) => ({
      ...o,
      items_json: typeof o.items_json === "string" ? JSON.parse(o.items_json) : o.items_json,
    }));

    return res.status(200).json({ success: true, orders: parsed });
  } catch (err) {
    console.error("[getAllOrders] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch orders." });
  }
};

/**
 * PUT /api/admin/orders/update-status
 */
const updateOrderStatus = async (req, res) => {
  const { order_id, status } = req.body;

  const validStatuses = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled"];

  if (!order_id || !status) {
    return res.status(400).json({ success: false, message: "order_id and status are required." });
  }

  if (!validStatuses.includes(status)) {
    return res.status(400).json({
      success: false,
      message: `status must be one of: ${validStatuses.join(", ")}.`,
    });
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [orderRows] = await conn.execute(
      "SELECT id, status, items_json FROM orders WHERE id = ? FOR UPDATE",
      [order_id]
    );

    if (orderRows.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Order not found." });
    }

    const order         = orderRows[0];
    const currentStatus = order.status;

    if (currentStatus === "Delivered" || currentStatus === "Cancelled") {
      await conn.rollback();
      conn.release();
      return res.status(409).json({
        success: false,
        message: `Cannot update an order that is already '${currentStatus}'.`,
      });
    }

    if (status === "Cancelled") {
      const items =
        typeof order.items_json === "string"
          ? JSON.parse(order.items_json)
          : order.items_json;

      for (const item of items) {
        await conn.execute(
          `UPDATE product_stock
           SET quantity = quantity + ?
           WHERE product_id = ? AND size = ?`,
          [item.quantity, item.product_id, item.size]
        );
      }
      console.log(`🔄  Stock restored for cancelled order #${order_id}`);
    }

    await conn.execute(
      "UPDATE orders SET status = ? WHERE id = ?",
      [status, order_id]
    );

    await conn.commit();
    conn.release();

    return res.status(200).json({
      success: true,
      message: `Order #${order_id} status updated to '${status}'.`,
      ...(status === "Cancelled" && { note: "Stock quantities have been automatically restored." }),
    });
  } catch (err) {
    await conn.rollback();
    conn.release();
    console.error("[updateOrderStatus] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to update order status." });
  }
};

/**
 * PUT /api/admin/products/stock/update
 */
const updateStock = async (req, res) => {
  const { product_id, size, quantity } = req.body;

  if (!product_id || !size || quantity === undefined || quantity < 0) {
    return res.status(400).json({
      success: false,
      message: "product_id, size, and a non-negative quantity are required.",
    });
  }

  try {
    await pool.execute(
      `INSERT INTO product_stock (product_id, size, quantity)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE quantity = VALUES(quantity)`,
      [product_id, size.toUpperCase(), parseInt(quantity, 10)]
    );

    return res.status(200).json({
      success: true,
      message: `Stock for product ${product_id} (${size.toUpperCase()}) set to ${quantity}.`,
    });
  } catch (err) {
    console.error("[updateStock] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to update stock." });
  }
};

/**
 * DELETE /api/admin/products/:id
 * Auth: verifyToken + requireAdmin
 * Deletes a product and its associated stock entries.
 * Also removes the product from any existing orders in the database.
 */
const deleteProduct = async (req, res) => {
  const productId = parseInt(req.params.id, 10);

  if (isNaN(productId) || productId <= 0) {
    return res.status(400).json({ success: false, message: "Invalid product ID." });
  }

  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Verify product exists
    const [productRows] = await conn.execute(
      `SELECT id, title FROM products WHERE id = ?`,
      [productId]
    );

    if (productRows.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    const productTitle = productRows[0].title;

    // Delete associated stock entries
    await conn.execute(
      `DELETE FROM product_stock WHERE product_id = ?`,
      [productId]
    );

    // Delete the product itself
    await conn.execute(
      `DELETE FROM products WHERE id = ?`,
      [productId]
    );

    await conn.commit();
    conn.release();

    console.log(`🗑️  Product #${productId} (${productTitle}) deleted successfully.`);

    return res.status(200).json({
      success: true,
      message: `Product "${productTitle}" deleted successfully.`,
    });
  } catch (err) {
    if (conn) {
      try {
        await conn.rollback();
      } catch (rollbackErr) {
        console.error("[deleteProduct] Rollback failed:", rollbackErr?.message || rollbackErr);
      }
    }
    console.error("[deleteProduct] Error:", err?.message || err);
    return res.status(500).json({ success: false, message: "Failed to delete product." });
  } finally {
    if (conn) conn.release();
  }
};

/**
 * GET /api/admin/reports/sales
 * Query params: ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD (optional)
 * Returns sales report data: totalRevenue, totalOrders, salesData array
 */
const getSalesReport = async (req, res) => {
  const { startDate, endDate } = req.query;

  try {
    let dateCondition = "";
    const dateParams = [];

    // Build date filter if provided
    if (startDate) {
      dateCondition += "o.created_at >= ?";
      dateParams.push(`${startDate} 00:00:00`);
    }

    if (endDate) {
      if (dateCondition) dateCondition += " AND ";
      dateCondition += "o.created_at <= ?";
      dateParams.push(`${endDate} 23:59:59`);
    }

    // Always exclude cancelled orders
    if (dateCondition) {
      dateCondition += " AND o.status != 'Cancelled'";
    } else {
      dateCondition = "o.status != 'Cancelled'";
    }

    const whereClause = dateCondition ? `WHERE ${dateCondition}` : "";

    // Fetch total revenue and order count
    const [[revenueData]] = await pool.execute(
      `SELECT 
        COALESCE(SUM(o.total_price), 0) AS totalRevenue,
        COUNT(*) AS totalOrders
       FROM orders o
       ${whereClause}`,
      dateParams
    );

    // Fetch individual order details for the table
    const [salesData] = await pool.execute(
      `SELECT 
        o.id AS order_id,
        o.created_at,
        u.name AS customer_name,
        o.total_price,
        o.payment_method,
        o.status
       FROM orders o
       JOIN users u ON u.id = o.user_id
       ${whereClause}
       ORDER BY o.created_at DESC`,
      dateParams
    );

    return res.status(200).json({
      success: true,
      report: {
        totalRevenue: parseFloat(revenueData.totalRevenue).toFixed(2),
        totalOrders: revenueData.totalOrders,
        salesData: salesData.map((order) => ({
          order_id: order.order_id,
          created_at: order.created_at,
          customer_name: order.customer_name,
          total_price: parseFloat(order.total_price).toFixed(2),
          payment_method: order.payment_method,
          status: order.status,
        })),
      },
    });
  } catch (err) {
    console.error("[getSalesReport] Error:", err?.message || err);
    return res.status(500).json({ success: false, message: "Failed to fetch sales report." });
  }
};

/**
 * GET /api/admin/dashboard/stats
 */
const getDashboardStats = async (req, res) => {
  try {
    const [[{ totalOrders }]]    = await pool.execute("SELECT COUNT(*) AS totalOrders FROM orders");
    const [[{ pendingOrders }]]  = await pool.execute("SELECT COUNT(*) AS pendingOrders FROM orders WHERE status = 'Pending'");
    const [[{ totalRevenue }]]   = await pool.execute("SELECT COALESCE(SUM(total_price), 0) AS totalRevenue FROM orders WHERE status != 'Cancelled'");
    const [[{ totalProducts }]]  = await pool.execute("SELECT COUNT(*) AS totalProducts FROM products WHERE is_active = 1");
    const [[{ totalCustomers }]] = await pool.execute("SELECT COUNT(*) AS totalCustomers FROM users WHERE role = 'customer'");

    return res.status(200).json({
      success: true,
      stats: {
        total_orders:    totalOrders,
        pending_orders:  pendingOrders,
        total_revenue:   parseFloat(totalRevenue).toFixed(2),
        total_products:  totalProducts,
        total_customers: totalCustomers,
      },
    });
  } catch (err) {
    console.error("[getDashboardStats] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch stats." });
  }
};

module.exports = {
  addProduct,
  updateProduct,
  deleteProduct,
  getAllProducts,
  getAllOrders,
  updateOrderStatus,
  updateStock,
  getDashboardStats,
  getSalesReport,
};