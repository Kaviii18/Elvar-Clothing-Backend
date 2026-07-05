// ─────────────────────────────────────────────────────────────────
//  db.js  —  MySQL Connection Pool  |  Elvar Clothing Backend
//
//  Railway compatibility:
//  Railway's MySQL plugin injects a full connection string as
//  `DATABASE_URL` (or `MYSQL_URL` / `MYSQL_PUBLIC_URL`) as well as the
//  discrete variables `MYSQLHOST`, `MYSQLUSER`, `MYSQLPASSWORD`,
//  `MYSQLDATABASE`, `MYSQLPORT`. This module resolves the connection
//  config in the following priority order so it works both locally
//  (.env with DB_HOST/DB_USER/...) and on Railway automatically:
//
//    1. DATABASE_URL / MYSQL_URL / MYSQL_PUBLIC_URL (a mysql:// URI)
//    2. Railway's discrete MYSQLHOST / MYSQLUSER / ... vars
//    3. Legacy local vars: DB_HOST / DB_USER / DB_PASSWORD / DB_NAME / DB_PORT
// ─────────────────────────────────────────────────────────────────
"use strict";

const mysql = require("mysql2/promise");
require("dotenv").config();

/**
 * Parses a mysql:// connection string into discrete pool options.
 * Handles URIs like:
 *   mysql://user:password@host:3306/database
 */
function parseConnectionUrl(connectionString) {
  const url = new URL(connectionString);
  return {
    host: url.hostname,
    port: url.port ? parseInt(url.port, 10) : 3306,
    user: decodeURIComponent(url.username || ""),
    password: decodeURIComponent(url.password || ""),
    database: url.pathname ? url.pathname.replace(/^\//, "") : undefined,
  };
}

/**
 * Resolves the MySQL connection configuration from the environment,
 * supporting both Railway-provided variables and legacy local vars.
 */
function getPoolConfig() {
  const connectionString =
    process.env.DATABASE_URL ||
    process.env.MYSQL_URL ||
    process.env.MYSQL_PUBLIC_URL ||
    null;

  let base;

  if (connectionString) {
    base = parseConnectionUrl(connectionString);
  } else {
    base = {
      host: process.env.MYSQLHOST || process.env.DB_HOST || "localhost",
      port: parseInt(process.env.MYSQLPORT || process.env.DB_PORT || "3306", 10),
      user: process.env.MYSQLUSER || process.env.DB_USER || "root",
      password: process.env.MYSQLPASSWORD || process.env.DB_PASSWORD || "",
      database: process.env.MYSQLDATABASE || process.env.DB_NAME || "elvar_clothing",
    };
  }

  return {
    ...base,
    waitForConnections: true, // Queue requests instead of failing immediately
    connectionLimit: 10, // Max 10 simultaneous connections
    queueLimit: 0, // Unlimited queued requests
    timezone: "+05:30", // Sri Lanka Standard Time (IST+0:30)
    charset: "utf8mb4",
    // Keep-alive: prevent idle connections from being dropped by MySQL
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    // Railway's managed MySQL does not require SSL by default; if the
    // provider ever requires it, set DB_SSL=true in the environment.
    ...(process.env.DB_SSL === "true" ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

const pool = mysql.createPool(getPoolConfig());

/**
 * Verify the pool can reach the database on startup.
 * Retries a few times with backoff before giving up — this avoids
 * spurious crash-loops on Railway if the MySQL plugin isn't fully
 * warmed up yet when the app container starts.
 */
async function testConnection(retries = 5, delayMs = 3000) {
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const conn = await pool.getConnection();
      console.log(`✅  MySQL connected → database: ${getPoolConfig().database}`);
      conn.release();
      return;
    } catch (err) {
      console.error(
        `❌  MySQL connection attempt ${attempt}/${retries} failed:`,
        err.message
      );
      if (attempt === retries) {
        console.error("❌  Giving up on MySQL connection. Exiting.");
        process.exit(1);
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

module.exports = { pool, testConnection, getPoolConfig };
