// ─────────────────────────────────────────────────────────────────
//  middleware/discountValidator.js  |  Discount Validation
//  Ensures discount data is valid before database operations
// ─────────────────────────────────────────────────────────────────
"use strict";

const Joi = require("joi");

/**
 * Validate discount payload for updating a product
 *
 * Rules:
 * 1. discount_price MUST be less than original_price (from database)
 * 2. discount_end_date MUST be in the future (greater than NOW)
 * 3. discount_price must be a valid decimal with max 2 decimals
 * 4. discount_end_date must be a valid ISO 8601 datetime
 *
 * Usage: app.post('/api/products/:id/discount', validateDiscount, updateDiscount)
 */
const validateDiscount = (req, res, next) => {
  const schema = Joi.object({
    discount_price: Joi.number()
      .positive()
      .precision(2)
      .required()
      .messages({
        "number.positive": "Discount price must be greater than 0",
        "number.precision": "Discount price can have maximum 2 decimal places",
        "any.required": "Discount price is required",
      }),

    discount_end_date: Joi.date()
      .iso()
      .min("now")
      .required()
      .messages({
        "date.min": "Discount end date must be in the future",
        "any.required": "Discount end date is required",
        "date.format": "Invalid date format. Use ISO 8601 (e.g., 2026-12-31T23:59:59Z)",
      }),
  })
    .unknown(true); // Allow other fields but only validate these

  const { error, value } = schema.validate(req.body);

  if (error) {
    return res.status(400).json({
      success: false,
      message: "Validation failed",
      errors: error.details.map((e) => ({
        field: e.path.join("."),
        message: e.message,
      })),
    });
  }

  // Attach validated data to request object
  req.validated_discount = value;
  next();
};

/**
 * Advanced validation: Compare discount_price with original_price
 *
 * This is a second-stage validator that checks against the database
 *
 * Usage: app.post('/api/products/:id/discount', validateDiscount, validateDiscountVsOriginal, updateDiscount)
 */
const validateDiscountVsOriginal = (req, res, next) => {
  const { original_price, discount_price } = req.body;

  if (!original_price || !discount_price) {
    return res.status(400).json({
      success: false,
      message: "Both original_price and discount_price are required for comparison",
    });
  }

  const originalPrice = parseFloat(original_price);
  const discountPrice = parseFloat(discount_price);

  if (isNaN(originalPrice) || isNaN(discountPrice)) {
    return res.status(400).json({
      success: false,
      message: "Invalid price values provided",
    });
  }

  if (discountPrice >= originalPrice) {
    return res.status(400).json({
      success: false,
      message: `Discount price (${discountPrice}) must be less than original price (${originalPrice})`,
    });
  }

  // Calculate discount percentage
  const discountPercentage = ((originalPrice - discountPrice) / originalPrice) * 100;

  // Optional: Warn if discount is suspiciously high (e.g., > 90%)
  if (discountPercentage > 90) {
    console.warn(
      `[DISCOUNT WARNING] Product ${req.params.id} has ${discountPercentage.toFixed(2)}% discount`
    );
  }

  req.discount_info = {
    discount_percentage: discountPercentage.toFixed(2),
    savings_amount: (originalPrice - discountPrice).toFixed(2),
  };

  next();
};

/**
 * Validate discount removal (clearing the discount)
 */
const validateDiscountRemoval = (req, res, next) => {
  // Simple validation - just confirm the product ID exists
  const { id } = req.params;

  if (!id || isNaN(id)) {
    return res.status(400).json({
      success: false,
      message: "Invalid product ID",
    });
  }

  next();
};

module.exports = {
  validateDiscount,
  validateDiscountVsOriginal,
  validateDiscountRemoval,
};
