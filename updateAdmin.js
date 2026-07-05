"use strict";

const bcrypt = require("bcryptjs");
const { pool } = require("./config/db");

const ADMIN_EMAIL = "admin@elvar.com";
const NEW_PASSWORD = "MyNewAdminPass123";
const SALT_ROUNDS = 12;

async function updateAdminPassword() {
  try {
    console.log(`Generating bcrypt hash for admin password...`);
    const passwordHash = await bcrypt.hash(NEW_PASSWORD, SALT_ROUNDS);

    const [result] = await pool.execute(
      `UPDATE users
       SET password = ?, role = 'admin'
       WHERE email = ?`,
      [passwordHash, ADMIN_EMAIL]
    );

    if (result.affectedRows === 0) {
      console.error(`No admin user found with email ${ADMIN_EMAIL}.`);
      return process.exit(1);
    }

    console.log(`Admin user updated successfully for ${ADMIN_EMAIL}.`);
    console.log(`New password hash stored and role set to 'admin'.`);
  } catch (err) {
    console.error("Failed to update admin user:", err.message || err);
    process.exitCode = 1;
  } finally {
    try {
      await pool.end();
    } catch (closeErr) {
      console.error("Failed to close database pool:", closeErr.message || closeErr);
    }
  }
}

updateAdminPassword();
