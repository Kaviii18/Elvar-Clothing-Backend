// ─────────────────────────────────────────────────────────────────
//  middleware/auth.js  —  JWT Verification  |  Elvar Clothing
// ─────────────────────────────────────────────────────────────────
"use strict";

const jwt = require("jsonwebtoken");

/**
 * Verifies a Bearer JWT token from the Authorization header.
 * Attaches the decoded payload to req.user on success.
 */
const verifyToken = (req, res, next) => {
  const authHeader = req.headers["authorization"];

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Access denied. No token provided." });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded; // { id, name, email, role }
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: "Invalid or expired token." });
  }
};

/**
 * Must be used AFTER verifyToken.
 * Ensures only admin-role users can access the protected route.
 */
const requireAdmin = (req, res, next) => {
  if (!req.user || String(req.user.role || "").toLowerCase() !== "admin") {
    return res.status(403).json({ success: false, message: "Forbidden. Admin access only." });
  }
  next();
};

module.exports = { verifyToken, requireAdmin };
