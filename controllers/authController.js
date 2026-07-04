// ─────────────────────────────────────────────────────────────────
//  controllers/authController.js  |  Elvar Clothing Backend
// ─────────────────────────────────────────────────────────────────
"use strict";

const bcrypt = require("bcryptjs");
const jwt    = require("jsonwebtoken");
const { pool } = require("../config/db");

// ─── Helpers ──────────────────────────────────────────────────────

/**
 * Signs a JWT with the user's core identity.
 * Expires according to JWT_EXPIRES_IN env var (default 7 days).
 */
function signToken(user, expiresIn = process.env.JWT_EXPIRES_IN || "7d") {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured.");
  }
  return jwt.sign(
    { id: user.id, name: user.name, email: user.email, role: user.role },
    secret,
    { expiresIn }
  );
}

// ─── Controller Methods ───────────────────────────────────────────

/**
 * POST /api/auth/register
 */
const register = async (req, res) => {
  const { name, email, password, phone } = req.body;

  // ── Input validation ──────────────────────────────────────────
  if (!name || !email || !password) {
    return res.status(400).json({ success: false, message: "Name, email and password are required." });
  }
  if (password.length < 8) {
    return res.status(400).json({ success: false, message: "Password must be at least 8 characters." });
  }

  try {
    // ── Duplicate email check ─────────────────────────────────────
    const [existing] = await pool.execute(
      "SELECT id FROM users WHERE email = ?",
      [email.toLowerCase().trim()]
    );
    if (existing.length > 0) {
      return res.status(409).json({ success: false, message: "An account with this email already exists." });
    }

    // ── Hash password ─────────────────────────────────────────────
    const hashedPassword = await bcrypt.hash(password, 12);

    // ── Insert into elvar_clothing.users ──────────────────────────
    const [result] = await pool.execute(
      `INSERT INTO users (name, email, password, phone, role)
       VALUES (?, ?, ?, ?, 'customer')`,
      [
        name.trim(),
        email.toLowerCase().trim(),
        hashedPassword,
        phone || null,
      ]
    );

    const newUser = { id: result.insertId, name: name.trim(), email: email.toLowerCase().trim(), role: "customer" };
    const token   = signToken(newUser);

    return res.status(201).json({
      success: true,
      message: "Account created successfully.",
      token,
      user: newUser,
    });
  } catch (err) {
    console.error("[register] Error:", err.message);
    return res.status(500).json({ success: false, message: "Server error. Please try again." });
  }
};

/**
 * POST /api/auth/login
 */
const login = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ success: false, message: "Email and password are required." });
  }

  try {
    // ── Fetch user from elvar_clothing.users ──────────────────────
    const [rows] = await pool.execute(
      "SELECT id, name, email, password, phone, role FROM users WHERE email = ?",
      [email.toLowerCase().trim()]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    const user = rows[0];

    // ── Compare password ──────────────────────────────────────────
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    const token = signToken(user);

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone },
    });
  } catch (err) {
    console.error("[login] Error:", err.message);
    return res.status(500).json({ success: false, message: "Server error. Please try again." });
  }
};

/**
 * POST /api/auth/admin-login
 */
const adminLogin = async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    console.log('[adminLogin] Missing email or password in request body');
    return res.status(400).json({ success: false, message: "Email and password are required." });
  }

  const emailLower = String(email).toLowerCase().trim();
  console.log(`[adminLogin] Attempt: email=${emailLower}`);

  try {
    // Select only admin users matching the provided email
    const [rows] = await pool.execute(
      "SELECT id, name, email, password AS passwordHash, role, COALESCE(is_active, 1) AS is_active FROM users WHERE email = ? AND role = 'admin'",
      [emailLower]
    );

    console.log(`[adminLogin] DB rows returned: ${rows.length}`);

    if (rows.length === 0) {
      console.log('[adminLogin] No admin user found with that email');
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    const user = rows[0];

    // Log fetched user summary (do not print full password hash)
    console.log('[adminLogin] Fetched user:', {
      id: user.id,
      email: user.email,
      role: user.role,
      is_active: user.is_active,
      password_preview: user.passwordHash ? `${user.passwordHash.slice(0, 12)}...` : null,
    });

    if (!user.is_active) {
      console.log('[adminLogin] Admin account is inactive');
      return res.status(403).json({ success: false, message: "Admin account is disabled." });
    }

    // Compare plaintext password with stored bcrypt hash (ensure both are strings)
    let isMatch = false;
    try {
      const plain = password.toString();
      const hash = (user.passwordHash || '').toString();
      isMatch = await bcrypt.compare(plain, hash);
      console.log('[DEBUG] Password Compare Result:', isMatch);
    } catch (cmpErr) {
      console.error('[adminLogin] bcrypt.compare error:', cmpErr?.message || cmpErr);
      return res.status(500).json({ success: false, message: 'Server error during password verification.' });
    }

    if (!isMatch) {
      console.log('[adminLogin] Password mismatch');
      return res.status(401).json({ success: false, message: "Invalid email or password." });
    }

    const roleLower = String(user.role || '').toLowerCase();
    const token = signToken({ id: user.id, name: user.name, email: user.email, role: roleLower }, "4h");

    console.log('[adminLogin] Authentication successful, issuing token');

    return res.status(200).json({
      success: true,
      token,
      user: {
        id: String(user.id),
        name: user.name,
        email: user.email,
        role: roleLower,
      },
      message: "Logged in successfully",
    });
  } catch (err) {
    console.error("[adminLogin] Error:", err?.stack || err?.message || err);
    return res.status(500).json({ success: false, message: "Server error. Please try again." });
  }
};

module.exports = { register, login, adminLogin };