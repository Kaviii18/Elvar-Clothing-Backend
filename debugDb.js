"use strict";

const { pool } = require("./config/db");

async function runDebug() {
  try {
    console.log("\n== DEBUG: Database connection and data check ==\n");

    const [dbInfo] = await pool.execute("SELECT DATABASE() AS currentDatabase");
    console.log("Connected database:", dbInfo[0].currentDatabase);

    const [adminRows] = await pool.execute(
      `SELECT id, email, role, password, is_active
       FROM users
       WHERE email = ?`,
      ["admin@elvar.com"]
    );

    console.log("\nAdmin user row count:", adminRows.length);
    if (adminRows.length > 0) {
      const admin = adminRows[0];
      console.log("Admin row:", {
        id: admin.id,
        email: admin.email,
        role: admin.role,
        is_active: admin.is_active,
        password_preview: admin.password ? `${admin.password.slice(0, 8)}...` : null,
      });
    } else {
      console.log("No admin user found for email admin@elvar.com");
    }

    const [productCounts] = await pool.execute(
      `SELECT
        COUNT(*) AS totalProducts,
        SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS activeProducts
       FROM products`
    );
    console.log("\nProducts:", productCounts[0]);

    const [activeProducts] = await pool.execute(
      `SELECT id, title, category, is_active
       FROM products
       ORDER BY created_at DESC
       LIMIT 5`
    );
    console.log("\nSample latest products:", activeProducts);

    const [orderCounts] = await pool.execute(
      `SELECT
        COUNT(*) AS totalOrders,
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pendingOrders,
        SUM(CASE WHEN status != 'Cancelled' THEN total_price ELSE 0 END) AS totalRevenue
       FROM orders`
    );
    console.log("\nOrders stats:", orderCounts[0]);

    console.log("\n== DEBUG complete ==\n");
  } catch (err) {
    console.error("Debug error:", err.message || err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

runDebug();
