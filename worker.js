/**
 * Crumb and Chai It! — Stripe Checkout Worker
 * Deploy as a Cloudflare Worker. Never put STRIPE_SECRET_KEY in index.html.
 * Required Worker variables/secrets:
 *   STRIPE_SECRET_KEY (secret)
 *   SITE_URL (e.g. https://YOURNAME.github.io)
 *   ALLOWED_ORIGIN (same exact origin as SITE_URL)
 *   BOX_PRICE_3_PENCE, BOX_PRICE_6_PENCE, BOX_PRICE_12_PENCE (integer GBP pence)
 */
const ALLOWED_ITEMS = new Set([
  "Brownie One", "Brownie Two", "Brownie Three",
  "Cookie One", "Cookie Two", "Cookie Three",
  "Cookie Dough One", "Cookie Dough Two", "Cookie Dough Three"
]);

function corsHeaders(origin, env) {
  const allowed = env.ALLOWED_ORIGIN || env.SITE_URL;
  return {
    "Access-Control-Allow-Origin": origin === allowed ? origin : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...headers } });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (url.pathname !== "/create-checkout-session" || request.method !== "POST") return json({ error: "Not found" }, 404, headers);
    if (origin !== (env.ALLOWED_ORIGIN || env.SITE_URL)) return json({ error: "Origin not allowed" }, 403, headers);
    if (!env.STRIPE_SECRET_KEY || !env.SITE_URL) return json({ error: "Checkout is not configured yet." }, 503, headers);

    let order;
    try { order = await request.json(); } catch { return json({ error: "Invalid request." }, 400, headers); }
    const size = Number(order.boxSize);
    if (![3, 6, 12].includes(size) || !Array.isArray(order.items)) return json({ error: "Invalid gift box." }, 400, headers);
    const items = order.items;
    const total = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    if (total !== size || items.length < 1 || items.some(item => !ALLOWED_ITEMS.has(item.name) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > size)) {
      return json({ error: "Please check your gift-box selection and try again." }, 400, headers);
    }
    const name = String(order.customer?.name || "").trim().slice(0, 100);
    const email = String(order.customer?.email || "").trim().slice(0, 200);
    const phone = String(order.customer?.phone || "").trim().slice(0, 40);
    const deliveryDate = String(order.customer?.deliveryDate || "");
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
      return json({ error: "Please provide a valid name, email, phone number and delivery date." }, 400, headers);
    }
    // The selected date must be at least 24 hours away. Stripe collects the full delivery address.
    const deliveryEnd = Date.parse(deliveryDate + "T23:59:59Z");
    if (!Number.isFinite(deliveryEnd) || deliveryEnd < Date.now() + 24 * 60 * 60 * 1000) {
      return json({ error: "Gift boxes require at least 24 hours' notice. Please choose a later delivery date." }, 400, headers);
    }
    const price = Number(env[`BOX_PRICE_${size}_PENCE`]);
    if (!Number.isInteger(price) || price < 100) return json({ error: `The ${size}-item box price has not been configured yet. Please contact the business.` }, 503, headers);

    const itemSummary = items.map(item => `${item.quantity} x ${item.name}`).join(", ").slice(0, 450);
    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("success_url", `${env.SITE_URL}/?payment=success&session_id={CHECKOUT_SESSION_ID}`);
    params.set("cancel_url", `${env.SITE_URL}/?payment=cancelled#menu`);
    params.set("customer_email", email);
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[0][price_data][currency]", "gbp");
    params.set("line_items[0][price_data][unit_amount]", String(price));
    params.set("line_items[0][price_data][product_data][name]", `${size}-item ${size === 3 ? "Single" : size === 6 ? "Double" : "Large"} gift box`);
    params.set("line_items[0][price_data][product_data][description]", itemSummary);
    params.set("shipping_address_collection[allowed_countries][0]", "GB");
    params.set("phone_number_collection[enabled]", "true");
    params.set("metadata[box_size]", String(size));
    params.set("metadata[items]", itemSummary);
    params.set("metadata[customer_name]", name.slice(0, 100));
    params.set("metadata[customer_phone]", phone.slice(0, 40));
    params.set("metadata[delivery_date]", deliveryDate);
    params.set("metadata[delivery_notes]", String(order.customer?.notes || "").slice(0, 400));
    params.set("automatic_payment_methods[enabled]", "true");

    const stripeResponse = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: params
    });
    const stripeData = await stripeResponse.json();
    if (!stripeResponse.ok) {
      // Do not return Stripe internals or secrets to the browser.
      console.error("Stripe session creation failed", stripeData?.error?.type || "unknown");
      return json({ error: "We couldn't start secure checkout. Please try again shortly." }, 502, headers);
    }
    return json({ url: stripeData.url }, 200, headers);
  }
};
