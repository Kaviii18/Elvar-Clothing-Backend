-- ══════════════════════════════════════════════════════════════════════════════
--  discount-schema.sql  —  Discount System Schema for Elvar Clothing
--  Add discount functionality to the products table
--  Run this ONCE to add columns.
-- ══════════════════════════════════════════════════════════════════════════════

-- NOTE: "USE elvar_clothing;" removed for Railway compatibility.
-- Railway assigns its own database name; the connection is already
-- scoped to the correct database via config/db.js, so no USE is needed.

-- ──────────────────────────────────────────────────────────────────────────────
--  1. ALTER PRODUCTS TABLE TO ADD DISCOUNT FIELDS
--     This preserves existing data while extending functionality.
-- ──────────────────────────────────────────────────────────────────────────────

ALTER TABLE products
ADD COLUMN IF NOT EXISTS discount_price DECIMAL(10, 2) DEFAULT NULL COMMENT 'Sale price if discount is active',
ADD COLUMN IF NOT EXISTS discount_end_date DATETIME DEFAULT NULL COMMENT 'When the discount expires (UTC)',
ADD INDEX idx_products_discount_end (discount_end_date) COMMENT 'Index for efficient discount expiry queries';

-- ──────────────────────────────────────────────────────────────────────────────
--  2. CREATE A VIEW FOR COMPUTED CURRENT_PRICE
--     This makes the discount logic available everywhere without duplication.
--
--     Logic:
--     - If discount_end_date > NOW() AND discount_price IS NOT NULL
--       → Use discount_price
--     - Otherwise
--       → Use price (original_price)
--
--     Also includes:
--     - is_discount_active: Boolean flag (true if discount active)
--     - discount_percentage: % off calculation
--     - savings_amount: How much customer saves
-- ──────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW vw_products_with_pricing AS
SELECT
  p.id,
  p.title,
  p.description,
  p.price AS original_price,
  p.category,
  p.category_id,
  p.image_url,
  p.size_chart_url,
  p.is_active,
  p.discount_price,
  p.discount_end_date,
  
  -- Flag to indicate if discount is currently active
  (p.discount_end_date > NOW() AND p.discount_price IS NOT NULL) AS is_discount_active,
  
  -- Current price logic (discount OR regular price)
  CASE
    WHEN p.discount_end_date > NOW() AND p.discount_price IS NOT NULL
      THEN p.discount_price
    ELSE p.price
  END AS current_price,
  
  -- Calculate discount percentage (if applicable)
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
  
  p.created_at,
  p.updated_at
FROM products p;

-- ──────────────────────────────────────────────────────────────────────────────
--  3. SAMPLE UPDATE QUERY (for manual testing)
--     Set a 20% discount on a product that expires in 7 days
-- ──────────────────────────────────────────────────────────────────────────────

-- UPDATE products
-- SET
--   discount_price = ROUND(price * 0.8, 2),
--   discount_end_date = DATE_ADD(NOW(), INTERVAL 7 DAY)
-- WHERE id = 1;

-- ──────────────────────────────────────────────────────────────────────────────
--  4. OPTIONAL: Create PRODUCTS_DISCOUNT_AUDIT table for compliance/tracking
--     (Useful for marketing analytics)
-- ──────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS products_discount_audit (
  id INT NOT NULL AUTO_INCREMENT,
  product_id INT NOT NULL,
  original_price DECIMAL(10, 2) NOT NULL,
  discount_price DECIMAL(10, 2) NOT NULL,
  discount_percentage DECIMAL(5, 2),
  discount_start_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  discount_end_date DATETIME NOT NULL,
  created_by INT DEFAULT NULL COMMENT 'Admin user ID',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  
  PRIMARY KEY (id),
  KEY idx_audit_product_id (product_id),
  KEY idx_audit_end_date (discount_end_date),
  CONSTRAINT fk_audit_product
    FOREIGN KEY (product_id) REFERENCES products (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
