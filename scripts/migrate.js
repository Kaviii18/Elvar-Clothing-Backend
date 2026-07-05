// ─────────────────────────────────────────────────────────────────
//  scripts/migrate.js  —  One-off DB schema initializer
//  Elvar Clothing Backend
//
//  Applies config/schema.sql and sql/discount-schema.sql against
//  whatever database is configured via the same env vars / DATABASE_URL
//  that config/db.js uses. Safe to re-run (uses IF NOT EXISTS / IF
//  NOT EXISTS COLUMN guards already present in the .sql files).
//
//  Usage (local):    npm run db:migrate
//  Usage (Railway):  railway run npm run db:migrate
// ─────────────────────────────────────────────────────────────────
"use strict";

const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const { getPoolConfig } = require("../config/db");
const mysql = require("mysql2/promise");

// Error codes that only occur when this script is run more than once
// against the same database (e.g. an index/column already exists).
// These are safe to ignore so the script remains idempotent.
const IGNORABLE_RERUN_CODES = new Set([
  "ER_DUP_KEYNAME",
  "ER_DUP_FIELDNAME",
  "ER_TABLE_EXISTS_ERROR",
]);

async function runSqlFile(connection, filePath) {
  const sql = fs.readFileSync(filePath, "utf8");

  // Strip a leading "USE <db>;" statement — the connection is already
  // scoped to the correct database (Railway assigns its own DB name).
  const cleaned = sql.replace(/^\s*USE\s+[`\w]+\s*;/im, "");

  try {
    // mysql2 can execute multiple statements when multipleStatements: true
    await connection.query(cleaned);
    console.log(`✅  Applied: ${path.basename(filePath)}`);
  } catch (err) {
    if (IGNORABLE_RERUN_CODES.has(err.code)) {
      console.log(`ℹ️   Skipped (already applied): ${path.basename(filePath)} — ${err.code}`);
      return;
    }
    throw err;
  }
}

async function main() {
  const config = { ...getPoolConfig(), multipleStatements: true };
  delete config.waitForConnections;
  delete config.connectionLimit;
  delete config.queueLimit;

  console.log(`[migrate] Connecting to ${config.host}:${config.port}/${config.database} ...`);
  const connection = await mysql.createConnection(config);

  try {
    await runSqlFile(connection, path.resolve(__dirname, "../config/schema.sql"));
    await runSqlFile(connection, path.resolve(__dirname, "../sql/discount-schema.sql"));
    console.log("\n🎉  Database schema is up to date.");
  } catch (err) {
    console.error("❌  Migration failed:", err.message);
    process.exitCode = 1;
  } finally {
    await connection.end();
  }
}

main();
