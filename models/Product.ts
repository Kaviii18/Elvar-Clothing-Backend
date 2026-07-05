/**
 * ─────────────────────────────────────────────────────────────────
 * models/Product.ts  |  Elvar Clothing Backend
 * TypeScript interfaces and types for Product data model
 * ─────────────────────────────────────────────────────────────────
 *
 * NOTE: This is NOT an ORM model. We use raw SQL with mysql2/promise.
 * These interfaces exist purely for type safety and documentation.
 */

/**
 * Stock item: one per (product × size) combination
 */
export interface StockItem {
  size: string;
  quantity: number;
}

/**
 * Base product data (without calculated/discount fields)
 */
export interface ProductBase {
  id: number;
  title: string;
  description: string | null;
  price: number;
  category: string;
  category_id: number | null;
  image_url: string | null;
  size_chart_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/**
 * Discount fields (added by discount-schema.sql migration)
 * May be NULL if migration hasn't been run yet
 */
export interface DiscountFields {
  discount_price: number | null;
  discount_end_date: string | null;
}

/**
 * Computed discount fields (calculated in SQL CASE statements)
 * Always present, may be 0/false if no active discount
 */
export interface ComputedDiscountFields {
  original_price: number;          // Always = price (for clarity)
  current_price: number;           // price if no discount, discount_price otherwise
  is_discount_active: boolean;     // true if discount is currently active
  discount_percentage: number;     // 0 if no discount, otherwise calculated %
  savings_amount: number;          // 0 if no discount, otherwise price - discount_price
}

/**
 * Full product response with discount info
 */
export interface Product extends ProductBase, DiscountFields, ComputedDiscountFields {
  stock: StockItem[] | null;
}

/**
 * API Response for GET /api/products
 */
export interface GetProductsResponse {
  success: boolean;
  total: number;
  page: number;
  limit: number;
  products: Product[];
  _debug?: {
    hasDiscountColumns: boolean;
    message: string;
  };
}

/**
 * API Response for GET /api/products/:id
 */
export interface GetProductByIdResponse {
  success: boolean;
  product?: Product;
  message?: string;
  error?: string;
  _debug?: {
    hasDiscountColumns: boolean;
    errorType?: string;
    errorCode?: string;
  };
}

/**
 * Database schema information for products table
 */
export interface ProductSchema {
  id: "int" | "bigint";
  title: "varchar";
  description: "text";
  price: "decimal";
  category: "varchar";
  category_id: "int";
  image_url: "varchar";
  size_chart_url: "varchar";
  is_active: "tinyint";
  created_at: "timestamp";
  updated_at: "timestamp";
  discount_price?: "decimal";      // Optional - added by migration
  discount_end_date?: "datetime";  // Optional - added by migration
}

/**
 * Query filters for product searches
 */
export interface ProductFilters {
  category?: string | null;
  search?: string | null;
  page?: number;
  limit?: number;
  inStock?: boolean;
  maxPrice?: number | null;
}

/**
 * Database column names (for reference)
 */
export const PRODUCT_COLUMNS = {
  BASE: [
    "id",
    "title",
    "description",
    "price",
    "category",
    "category_id",
    "image_url",
    "size_chart_url",
    "is_active",
    "created_at",
    "updated_at",
  ],
  DISCOUNT: [
    "discount_price",
    "discount_end_date",
  ],
  COMPUTED: [
    "original_price",
    "current_price",
    "is_discount_active",
    "discount_percentage",
    "savings_amount",
  ],
} as const;

/**
 * SQL table information
 */
export const PRODUCT_TABLE_INFO = {
  name: "products",
  pk: "id",
  indexes: [
    "idx_products_category",
    "idx_products_category_id",
    "idx_products_is_active",
    "idx_products_discount_end", // Added by migration
  ],
  fk: {
    category_id: "categories(id)",
  },
} as const;

/**
 * Migration files
 */
export const MIGRATION_FILES = {
  BASE: "config/schema.sql",
  DISCOUNT: "sql/discount-schema.sql",
} as const;

/**
 * Example product response (for reference)
 */
export const PRODUCT_EXAMPLE: Product = {
  id: 1,
  title: "Batik Shirt",
  description: "Traditional batik design",
  price: 5000,
  category: "Shirts",
  category_id: 1,
  image_url: "/images/batik-shirt.jpg",
  size_chart_url: "/guides/size-chart.jpg",
  is_active: true,
  created_at: "2024-01-15T10:00:00Z",
  updated_at: "2024-01-15T10:00:00Z",
  discount_price: 4000,
  discount_end_date: "2024-02-15T23:59:59Z",
  original_price: 5000,
  current_price: 4000,
  is_discount_active: true,
  discount_percentage: 20,
  savings_amount: 1000,
  stock: [
    { size: "XS", quantity: 5 },
    { size: "S", quantity: 10 },
    { size: "M", quantity: 8 },
  ],
};
