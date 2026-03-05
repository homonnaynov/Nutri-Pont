// netlify/functions/create-checkout.js
// Stripe Checkout session létrehozás (HUF)
// A biztonság kedvéért: nem fogadunk el árat a böngészőből, csak termék+gramm+db jön.

const Stripe = require("stripe");

// ====== ÁRAK (másolva az index.html-ből) ======
const prices = {
      "Pisztácia pörkölt, sózott": { kgPrice: 6000 },
      "Kesudió natúr": { kgPrice: 4150 },
      "Kesudió pörkölt, sózott": { kgPrice: 5500 },
      "Dió": { kgPrice: 3500 },
      "Pekándió": { kgPrice: 7700, packPrices: { 500: 4300, 250: 2300 } },
      "Bundás mogyoró szalsza": { kgPrice: 2700 },
      "Bundás mogyoró wasabi": { kgPrice: 2700 },
      "Bundás mogyoró barbecue": { kgPrice: 2700 },
      "Bundás mogyoró paprika": { kgPrice: 2700 },
      "Bundás mogyoró tejszínes hagymás": { kgPrice: 2700 },
      "Bundás mogyoró sajtos": { kgPrice: 2700 },
      "Aszalt szilva": { kgPrice: 3000, packPrices: { 500: 1750, 250: 900 } },
      "Aszalt barack": { kgPrice: 5000, packPrices: { 500: 2750, 250: 1500 } },
      "Szezámmag": { kgPrice: 2000, packPrices: { 500: 1200, 250: 700 } },
      "Diákcsemege": { kgPrice: 3500 },
      "Hántolt napraforgó": { kgPrice: 1000, packPrices: { 500: 650, 250: 400 } },
      "Földimogyoró natúr": { kgPrice: 1800 },
      "Földimogyoró sózott": { kgPrice: 2000 },
      "Mandula egész, hámozott": { kgPrice: 5900 },
      "Mandula reszelt": { kgPrice: 6000, packPrices: { 500: 4000, 250: 3000 } },
      "Mandula héjas": { kgPrice: 4800 },
    };

// ====== SEGÉD ======
function getPackPrice(productName, grams) {
  const p = prices[productName];
  if(!p) return null;
  if(p.packPrices && p.packPrices[grams] != null) return p.packPrices[grams];
  if(p.kgPrice != null) return Math.round(p.kgPrice * (grams / 1000));
  return null;
}

function calcShippingFromItems(items) {
  // bankkártya = nem utánvét
  const totalGrams = items.reduce((sum,i)=> sum + (Number(i.grams)||0) * (Number(i.qty)||0), 0);
  const w = totalGrams / 1000;
  if(w <= 0) return 0;
  if(w < 5) return 1350;
  if(w < 10) return 2350;
  return 0;
}

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== "POST") {
      return { statusCode: 405, body: "Method Not Allowed" };
    }

    const secret = process.env.STRIPE_SECRET_KEY;
    if(!secret) {
      return { statusCode: 500, body: "Hiányzik a STRIPE_SECRET_KEY (Netlify Environment variables)" };
    }

    const stripe = Stripe(secret);

    const body = JSON.parse(event.body || "{}");
    const items = Array.isArray(body.items) ? body.items : [];
    const customer = body.customer || {};

    if(items.length === 0) {
      return { statusCode: 400, body: "Üres kosár." };
    }

    // line_items összeállítás szerveroldali árral
    const line_items = items.map((i) => {
      const product = String(i.product || "").trim();
      const grams = Number(i.grams);
      const qty = Number(i.qty);

      if(!product || !Number.isFinite(grams) || grams <= 0 || !Number.isFinite(qty) || qty <= 0) {
        throw new Error("Hibás tétel a kosárban.");
      }

      const unitAmountFt = getPackPrice(product, grams);
      if(unitAmountFt == null) {
        throw new Error(`Nincs ár beállítva ehhez: ${product} (${grams} g)`);
      }

      return {
        price_data: {
          currency: "huf",
          product_data: { name: `${product} – ${grams} g` },
          unit_amount: Math.round(unitAmountFt) * 100, // fillér
        },
        quantity: Math.round(qty),
      };
    });

    const shippingFt = calcShippingFromItems(items);
    if(shippingFt > 0) {
      line_items.push({
        price_data: {
          currency: "huf",
          product_data: { name: "Szállítás" },
          unit_amount: Math.round(shippingFt) * 100,
        },
        quantity: 1,
      });
    }

    const origin = event.headers.origin || "";
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items,
      success_url: `${origin}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/cancel.html`,
      customer_email: (customer.email && String(customer.email).includes("@")) ? String(customer.email) : undefined,
      metadata: {
        customer_name: customer.name ? String(customer.name) : "",
        customer_phone: customer.phone ? String(customer.phone) : "",
      },
    });

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: session.url, sessionId: session.id }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
      body: String(err?.message || err),
    };
  }
};
