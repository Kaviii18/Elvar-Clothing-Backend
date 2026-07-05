-- ══════════════════════════════════════════════════════════════════
--  schema.sql  —  Elvar Clothing  |  Database: elvar_clothing
--  Run this once to initialise all tables.
--  Command: mysql -u root -p elvar_clothing < schema.sql
-- ══════════════════════════════════════════════════════════════════

-- NOTE: "USE elvar_clothing;" removed for Railway compatibility.
-- Railway assigns its own database name; the connection is already
-- scoped to the correct database via config/db.js, so no USE is needed.

-- ──────────────────────────────────────────────────────────────────
--  1. USERS
--     Stores both customers and admin accounts.
--     Email is unique; password is stored as a bcrypt hash.
-- ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id         INT          NOT NULL AUTO_INCREMENT,
  name       VARCHAR(120) NOT NULL,
  email      VARCHAR(255) NOT NULL,
  password   VARCHAR(255) NOT NULL,
  phone      VARCHAR(20)  DEFAULT NULL,
  role       ENUM('customer', 'admin') NOT NULL DEFAULT 'customer',
  is_active  TINYINT(1)   NOT NULL DEFAULT 1,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


-- ──────────────────────────────────────────────────────────────────
--  2. CATEGORIES
--     Stores product categories for dynamic admin management.
-- ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS categories (
  id         INT          NOT NULL AUTO_INCREMENT,
  name       VARCHAR(100) NOT NULL,
  created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name)
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


-- ──────────────────────────────────────────────────────────────────
--  3. PRODUCTS
--     Core product catalogue. Stock quantities are managed separately.
-- ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS products (
  id           INT            NOT NULL AUTO_INCREMENT,
  title        VARCHAR(255)   NOT NULL,
  description  TEXT           DEFAULT NULL,
  price        DECIMAL(10, 2) NOT NULL,
  category     VARCHAR(100)   NOT NULL,
  category_id  INT            DEFAULT NULL,
  image_url    VARCHAR(500)   DEFAULT NULL,
  size_chart_url VARCHAR(500) DEFAULT NULL,
  is_active    TINYINT(1)     NOT NULL DEFAULT 1,
  created_at   TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP
                  ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_products_category (category),
  KEY idx_products_category_id (category_id),
  KEY idx_products_is_active (is_active),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id)
    ON UPDATE CASCADE
    ON DELETE SET NULL
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


-- ──────────────────────────────────────────────────────────────────
--  4. PRODUCT_STOCK
--     One row per (product × size) combination.
--     Quantities are decremented on order and restored on cancellation.
-- ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS product_stock (
  id         INT         NOT NULL AUTO_INCREMENT,
  product_id INT         NOT NULL,
  size       VARCHAR(10) NOT NULL,
  quantity   INT         NOT NULL DEFAULT 0 CHECK (quantity >= 0),

  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_product_size (product_id, size),
  CONSTRAINT fk_stock_product
    FOREIGN KEY (product_id) REFERENCES products (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;


-- ──────────────────────────────────────────────────────────────────
--  5. ORDERS
--     items_json stores the ordered line-items as JSON so we don't
--     need a separate order_items table for this project scope.
-- ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS orders (
  id                INT             NOT NULL AUTO_INCREMENT,
  user_id           INT             NOT NULL,
  items_json        JSON            NOT NULL,
  total_price       DECIMAL(10, 2)  NOT NULL,
  payment_method    ENUM('COD', 'Bank Transfer', 'Store Pickup') NOT NULL,
  delivery_district VARCHAR(100)    DEFAULT NULL,
  customer_name     VARCHAR(255)    NOT NULL,
  phone_number      VARCHAR(50)     NOT NULL,
  street_address    VARCHAR(255)    NOT NULL,
  city              VARCHAR(100)    NOT NULL,
  postal_code       VARCHAR(20)     NOT NULL,
  shipping_fee      DECIMAL(10, 2)  NOT NULL DEFAULT 0.00,
  status            ENUM('Pending', 'Processing', 'Shipped',
                         'Delivered', 'Cancelled')
                    NOT NULL DEFAULT 'Pending',
  created_at        TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP       NOT NULL DEFAULT CURRENT_TIMESTAMP
                    ON UPDATE CURRENT_TIMESTAMP,

  PRIMARY KEY (id),
  KEY idx_orders_user_id  (user_id),
  KEY idx_orders_status   (status),
  CONSTRAINT fk_orders_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
