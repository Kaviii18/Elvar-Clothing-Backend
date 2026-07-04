"use strict";

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const nodemailer = require("nodemailer");

console.log("Email User:", process.env.EMAIL_USER);

const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
  tls: {
    // do not fail on invalid certs
    rejectUnauthorized: false,
  },
});

function buildOrderConfirmationHTML({
  customerName,
  orderId,
  items,
  shippingAddress,
  postalCode,
  subtotal,
  shippingFee,
  totalAmount,
  paymentMethod,
  orderStatus,
}) {
  const itemRows = items
    .map((item) => {
      const unitPrice = item.unit_price ?? item.price ?? 0;
      const lineTotal = unitPrice * item.quantity;
      return `
        <tr>
          <td style="padding:16px 12px;border-bottom:1px solid rgba(255,255,255,0.08);">
            <strong style="color:#f8f3eb;display:block;font-size:14px;">${item.title}</strong>
            <span style="color:#bfb7aa;font-size:12px;">Size: ${item.size}</span>
          </td>
          <td style="padding:16px 12px;border-bottom:1px solid rgba(255,255,255,0.08);text-align:center;color:#bfb7aa;">
            ${item.quantity}
          </td>
          <td style="padding:16px 12px;border-bottom:1px solid rgba(255,255,255,0.08);text-align:right;color:#f8f3eb;">
            Rs. ${lineTotal.toFixed(2)}
          </td>
        </tr>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Order Confirmation — Élvar Clothing</title>
</head>
<body style="margin:0;padding:0;background:#080708;color:#f8f3eb;font-family:Arial,Helvetica,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#080708;padding:24px;">
    <tr>
      <td align="center">
        <table width="650" cellpadding="0" cellspacing="0" style="max-width:650px;background:#111111;border-radius:24px;overflow:hidden;border:1px solid rgba(255,255,255,0.06);">
          <tr>
            <td style="padding:32px 40px;background:#090909;text-align:center;">
              <h1 style="margin:0;font-size:32px;letter-spacing:4px;text-transform:uppercase;color:#d4a95a;">Élvar Clothing</h1>
              <p style="margin:12px 0 0;color:#aaa;font-size:14px;">Luxury Sri Lankan fashion, delivered with care.</p>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 40px;border-bottom:1px solid rgba(255,255,255,0.08);">
              <p style="margin:0;color:#bfb7aa;font-size:13px;letter-spacing:1px;text-transform:uppercase;">Order confirmation</p>
              <h2 style="margin:12px 0 0;font-size:24px;color:#ffffff;">Thank you, ${customerName}</h2>
              <p style="margin:10px 0 0;color:#8f8a82;font-size:14px;">Your order has been placed successfully.</p>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 40px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#bfb7aa;">
                <tr>
                  <td style="padding:8px 0;">Order ID</td>
                  <td style="padding:8px 0;text-align:right;color:#f8f3eb;font-weight:700;">#${String(orderId).padStart(6, "0")}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;">Status</td>
                  <td style="padding:8px 0;text-align:right;color:#d4a95a;font-weight:700;">${orderStatus}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;">Payment Method</td>
                  <td style="padding:8px 0;text-align:right;color:#f8f3eb;">${paymentMethod}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;">Shipping Address</td>
                  <td style="padding:8px 0;text-align:right;color:#f8f3eb;">${shippingAddress || "Store Pickup / No address provided"}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;">Postal Code</td>
                  <td style="padding:8px 0;text-align:right;color:#f8f3eb;">${postalCode || "—"}</td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 40px 24px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="border-radius:14px;overflow:hidden;background:#181818;border:1px solid rgba(255,255,255,0.05);">
                <thead>
                  <tr style="background:#121212;color:#8e857c;font-size:12px;text-transform:uppercase;letter-spacing:1px;">
                    <th align="left" style="padding:16px 12px;">Item</th>
                    <th align="center" style="padding:16px 12px;">Qty</th>
                    <th align="right" style="padding:16px 12px;">Price</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemRows}
                </tbody>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:16px 40px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;color:#bfb7aa;">
                <tr>
                  <td style="padding:8px 0;">Subtotal</td>
                  <td style="padding:8px 0;text-align:right;color:#f8f3eb;">Rs. ${subtotal.toFixed(2)}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;">Shipping</td>
                  <td style="padding:8px 0;text-align:right;color:#f8f3eb;">${shippingFee === 0 ? "Free" : `Rs. ${shippingFee.toFixed(2)}`}</td>
                </tr>
                <tr>
                  <td style="padding:16px 0 0;border-top:1px solid rgba(255,255,255,0.08);font-weight:700;color:#ffffff;">Total</td>
                  <td style="padding:16px 0 0;border-top:1px solid rgba(255,255,255,0.08);text-align:right;font-weight:700;color:#d4a95a;">Rs. ${totalAmount.toFixed(2)}</td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:28px 40px;background:#090909;text-align:center;">
              <p style="margin:0;color:#7a7266;font-size:13px;">If you have any questions, reply to this email or contact us at</p>
              <p style="margin:8px 0 0;color:#d4a95a;font-size:13px;"><a href="mailto:${process.env.EMAIL_USER}" style="color:#d4a95a;text-decoration:none;">${process.env.EMAIL_USER}</a></p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendOrderConfirmationEmail(customerEmail, orderDetails) {
  const html = buildOrderConfirmationHTML(orderDetails);

  const mailOptions = {
    from: `"Élvar Clothing" <${process.env.EMAIL_USER}>`,
    to: customerEmail,
    subject: `Order Confirmed #${String(orderDetails.orderId).padStart(6, "0")} — Élvar Clothing`,
    html,
  };

  // Optional BCC (e.g. to notify the store owner of every order).
  // Was previously hardcoded to an invalid, malformed address which
  // caused every order-confirmation email to fail to send.
  if (process.env.EMAIL_BCC && process.env.EMAIL_BCC.trim()) {
    mailOptions.bcc = process.env.EMAIL_BCC.trim();
  }

  await transporter.sendMail(mailOptions);
}

module.exports = { sendOrderConfirmationEmail };
