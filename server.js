const express = require("express");
const crypto = require("crypto");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "https://sergunktm.github.io";

app.use(cors({
  origin: ALLOWED_ORIGIN.split(",").map(s => s.trim()),
  methods: ["POST", "GET"],
  allowedHeaders: ["Content-Type"]
}));
app.use(express.json({ limit: "32kb" }));

const PRODUCTS = [
  { brand: "Tom Ford", name: "Tobacco Vanille", price: 50 },
  { brand: "Jo Malone", name: "Blackberry & Bay", price: 50 },
  { brand: "Byredo", name: "Bal d’Afrique", price: 50 },
  { brand: "Parfums de Marly", name: "Delina", price: 50 },
  { brand: "Amouage", name: "Guidance", price: 50 },
  { brand: "Chanel", name: "N°5", price: 50 },
  { brand: "Ex Nihilo", name: "Fleur Narcotique", price: 50 },
  { brand: "Escentric Molecules", name: "Molecule 02", price: 50 },
  { brand: "Escentric Molecules", name: "Molecule 01", price: 50 },
  { brand: "Kilian", name: "Good Girl Gone Bad", price: 50 }
];

function verifyTelegramInitData(initData) {
  if (!BOT_TOKEN || !initData) return null;

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !Number.isFinite(authDate)) return null;

  // Reject stale launch data (24 hours).
  const ageSeconds = Math.floor(Date.now() / 1000) - authDate;
  if (ageSeconds < -60 || ageSeconds > 86400) return null;

  params.delete("hash");
  params.delete("signature");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(BOT_TOKEN)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(calculatedHash, "hex");
  const b = Buffer.from(receivedHash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    return JSON.parse(params.get("user") || "null");
  } catch {
    return null;
  }
}

app.get("/", (_req, res) => res.status(200).send("ParfMarket order service is running."));
app.get("/health", (_req, res) => res.json({ ok: true }));

app.post("/api/order", async (req, res) => {
  try {
    if (!BOT_TOKEN || !ADMIN_CHAT_ID) {
      return res.status(503).json({ error: "Сервис заказов ещё не настроен." });
    }

    const user = verifyTelegramInitData(req.body?.initData);
    if (!user) {
      return res.status(401).json({ error: "Не удалось подтвердить запуск через Telegram. Закройте магазин и откройте его заново." });
    }

    const items = req.body?.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > PRODUCTS.length) {
      return res.status(400).json({ error: "Корзина пуста или содержит некорректные данные." });
    }

    const normalized = [];
    const seen = new Set();
    for (const item of items) {
      const id = Number(item?.productId);
      const quantity = Number(item?.quantity);
      if (!Number.isInteger(id) || id < 0 || id >= PRODUCTS.length ||
          !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(id)) {
        return res.status(400).json({ error: "Некорректный состав заказа." });
      }
      seen.add(id);
      normalized.push({ ...PRODUCTS[id], quantity });
    }

    const total = normalized.reduce((sum, item) => sum + item.price * item.quantity, 0);
    const customerName = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Не указано";
    const username = user.username ? `@${user.username}` : "не указан";
    const lines = normalized.map(item =>
      `• ${item.brand} ${item.name} — ${item.quantity} шт. × $${item.price} = $${item.quantity * item.price}`
    );

    const message = [
      "🛍 НОВЫЙ ЗАКАЗ — PARFMARKET",
      "",
      ...lines,
      "",
      `ИТОГО: $${total}`,
      "",
      `Покупатель: ${customerName}`,
      `Telegram: ${username}`,
      `ID покупателя: ${user.id}`,
      "",
      "Свяжитесь с покупателем для подтверждения заказа."
    ].join("\n");

    const tgResponse = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: ADMIN_CHAT_ID, text: message })
    });
    const tgResult = await tgResponse.json();

    if (!tgResponse.ok || !tgResult.ok) {
      console.error("Telegram sendMessage failed:", tgResult);
      return res.status(502).json({ error: "Telegram не принял заказ. Проверьте настройки бота." });
    }

    return res.json({ ok: true });
  } catch (error) {
    console.error("Order error:", error);
    return res.status(500).json({ error: "Внутренняя ошибка при оформлении заказа." });
  }
});

app.listen(PORT, () => console.log(`ParfMarket order service listening on ${PORT}`));
