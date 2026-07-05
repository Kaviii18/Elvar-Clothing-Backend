// ─────────────────────────────────────────────────────────────────
//  controllers/categoryController.js  |  Elvar Clothing Backend
//  Category endpoints for public listing and admin creation.
// ─────────────────────────────────────────────────────────────────
"use strict";

const { pool } = require("../config/db");

const getCategories = async (req, res) => {
  try {
    const [categories] = await pool.execute(
      `SELECT id, name FROM categories ORDER BY name ASC`
    );

    return res.status(200).json({ success: true, categories });
  } catch (err) {
    console.error("[getCategories] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to fetch categories." });
  }
};

const addCategory = async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ success: false, message: "Category name is required." });
  }

  const normalized = name.trim();

  try {
    const [result] = await pool.execute(
      `INSERT INTO categories (name) VALUES (?)`,
      [normalized]
    );

    return res.status(201).json({
      success: true,
      category: {
        id: result.insertId,
        name: normalized,
      },
    });
  } catch (err) {
    if (err.code === "ER_DUP_ENTRY") {
      return res.status(409).json({ success: false, message: "Category already exists." });
    }
    console.error("[addCategory] Error:", err.message);
    return res.status(500).json({ success: false, message: "Failed to add category." });
  }
};

module.exports = { getCategories, addCategory };