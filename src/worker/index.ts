import { Hono } from "hono";
import { formatMoney, readSocials, settingCents, slugify } from "../shared/types";
import {
  adminPassword,
  clearSession,
  createSession,
  hasSession,
  loginBlocked,
  recordLogin,
  secretsMatch,
  sessionPepper,
} from "./auth";
import { SETTING_KEYS, getOrder, getSettings, listCategories, listOrders, listProducts, listTags } from "./data";

class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type AppEnv = { Bindings: Env };

const app = new Hono<AppEnv>();
const api = new Hono<AppEnv>();

app.onError((err, c) => {
  const known = err instanceof HttpError;
  if (!known) {
    console.error(JSON.stringify({ event: "error", message: err instanceof Error ? err.message : "unknown" }));
  }
  const status = known ? err.status : 500;
  const message = known ? err.message : "The house hit a snag. Try again.";
  return c.json({ error: message }, status as 400);
});

function text(body: Record<string, unknown>, key: string, max: number, required = false): string {
  const value = body[key];
  if (value == null || value === "") {
    if (required) throw new HttpError(`${label(key)} is required.`, 400);
    return "";
  }
  if (typeof value !== "string") throw new HttpError(`${label(key)} must be text.`, 400);
  const trimmed = value.trim();
  if (required && !trimmed) throw new HttpError(`${label(key)} is required.`, 400);
  if (trimmed.length > max) throw new HttpError(`${label(key)} is too long.`, 400);
  return trimmed;
}

function label(key: string): string {
  const names: Record<string, string> = {
    name: "Name",
    phone: "Number",
    email: "Email",
    address: "Address",
    street: "Street",
    floor: "Floor",
    summary: "Summary",
    description: "Description",
    sizes: "Sizes",
    size: "Size",
    blurb: "Description",
    refund_policy: "No-refund policy",
    whatsapp_number: "WhatsApp number",
  };
  return names[key] ?? key;
}

function integer(body: Record<string, unknown>, key: string, min: number, max: number, fallback?: number): number {
  const value = body[key];
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : fallback;
  if (parsed == null || !Number.isFinite(parsed)) throw new HttpError(`${label(key)} must be a number.`, 400);
  const rounded = Math.round(parsed);
  if (rounded < min || rounded > max) throw new HttpError(`${label(key)} is out of range.`, 400);
  return rounded;
}

function flag(body: Record<string, unknown>, key: string): boolean {
  return body[key] === true || body[key] === 1 || body[key] === "1";
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > 200_000) throw new HttpError("That request is too large.", 413);
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("shape");
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError("The request could not be read.", 400);
  }
}

function ids(body: Record<string, unknown>, key: string): string[] {
  const value = body[key];
  if (value == null) return [];
  if (!Array.isArray(value)) throw new HttpError(`${key} must be a list.`, 400);
  return value.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length < 80).slice(0, 40);
}

async function uniqueSlug(env: Env, table: "products" | "categories" | "tags", base: string, ignoreId = ""): Promise<string> {
  const root = slugify(base);
  let slug = root;
  for (let n = 2; n < 40; n += 1) {
    const row = await env.DB.prepare(`SELECT id FROM ${table} WHERE slug = ? AND id != ?`).bind(slug, ignoreId).first<{ id: string }>();
    if (!row) return slug;
    slug = `${root.slice(0, 60)}-${n}`;
  }
  throw new HttpError("Could not save a unique name.", 409);
}

function safeKey(key: string): string {
  if (!key || key.length > 300 || key.includes("..") || key.startsWith("/") || key.includes("\\") || key.includes("\0")) {
    throw new HttpError("That photograph could not be used.", 400);
  }
  return key;
}

function sniffedType(bytes: Uint8Array): string | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  return null;
}

async function storeImage(env: Env, file: File, folder = "library"): Promise<{ key: string; contentType: string }> {
  if (file.size <= 0 || file.size > 6_000_000) throw new HttpError("Photographs must be under 6 MB.", 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = sniffedType(bytes);
  if (!contentType) throw new HttpError("Use a JPEG, PNG, or WebP photograph.", 400);
  const ext = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const key = `${folder}/${crypto.randomUUID()}.${ext}`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType } });
  return { key, contentType };
}

async function requireProduct(env: Env, id: string): Promise<void> {
  const row = await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(id).first();
  if (!row) throw new HttpError("That piece is no longer on the rail.", 404);
}

api.get("/health", (c) => c.json({ ok: true }));

api.get("/store", async (c) => {
  const [settings, categories, tags, products] = await Promise.all([
    getSettings(c.env),
    listCategories(c.env),
    listTags(c.env),
    listProducts(c.env, true),
  ]);
  return c.json({ settings, categories, tags, products }, 200, { "cache-control": "no-store" });
});

api.post("/orders", async (c) => {
  const body = await readJson(c.req.raw);
  if (body.acceptPolicy !== true) throw new HttpError("Confirm the no-refund policy to place the order.", 400);
  const customerName = text(body, "name", 80, true);
  if (customerName.length < 2) throw new HttpError("Name is required.", 400);
  const phone = text(body, "phone", 30, true);
  if (phone.replace(/\D/g, "").length < 6) throw new HttpError("Number is required.", 400);
  const email = text(body, "email", 120, true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError("Email is required.", 400);
  const address = text(body, "address", 140, true);
  const street = text(body, "street", 140, true);
  const floor = text(body, "floor", 40, true);
  const giftWrap = flag(body, "giftWrap");
  const fulfillment = body.fulfillment === "pickup" ? "pickup" : "delivery";
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 20) {
    throw new HttpError("Add at least one piece.", 400);
  }

  const requested: { productId: string; qty: number; size: string; color: string }[] = [];
  for (const item of body.items) {
    if (!item || typeof item !== "object") throw new HttpError("A bag line could not be read.", 400);
    const line = item as Record<string, unknown>;
    const productId = text(line, "productId", 80, true);
    const qty = integer(line, "qty", 1, 8);
    const size = text(line, "size", 40);
    const color = text(line, "color", 40);
    const existing = requested.find((entry) => (
      entry.productId === productId
      && entry.size.toLowerCase() === size.toLowerCase()
      && entry.color.toLowerCase() === color.toLowerCase()
    ));
    if (existing) existing.qty += qty;
    else requested.push({ productId, qty, size, color });
  }

  const settings = await getSettings(c.env);
  const shopNumber = (settings.whatsapp_number || "").replace(/\D/g, "");
  if (shopNumber.length < 8) throw new HttpError("WhatsApp checkout is not ready yet.", 500);
  const products = await listProducts(c.env, true);
  const byId = new Map(products.map((product) => [product.id, product]));
  const needed = new Map<string, number>();
  for (const line of requested) needed.set(line.productId, (needed.get(line.productId) || 0) + line.qty);
  const priced = requested.map((line) => {
    const product = byId.get(line.productId);
    if (!product) throw new HttpError("A piece in the bag is no longer available.", 409);
    const sizes = product.sizes.split(",").map((size) => size.trim()).filter(Boolean);
    const chosen = sizes.find((size) => size.toLowerCase() === line.size.toLowerCase());
    if (sizes.length && !chosen) throw new HttpError(`Choose a size for ${product.name}.`, 400);
    const colors = [...new Set(product.images.map((image) => image.color.trim()).filter(Boolean))];
    const chosenColor = colors.find((color) => color.toLowerCase() === line.color.toLowerCase());
    if (colors.length > 1 && !chosenColor) throw new HttpError(`Choose a colour for ${product.name}.`, 400);
    const colorName = chosenColor || colors[0] || "";
    const shot = product.images.find((image) => image.color.toLowerCase() === colorName.toLowerCase()) || product.images[0];
    if ((needed.get(product.id) || line.qty) > product.stock) throw new HttpError(`${product.name} does not have enough left.`, 409);
    return {
      productId: product.id,
      name: product.name,
      qty: line.qty,
      priceCents: product.priceCents,
      size: chosen || "",
      color: colorName,
      imageKey: shot?.key || "",
    };
  });

  const subtotalCents = priced.reduce((sum, line) => sum + line.priceCents * line.qty, 0);
  const giftCents = giftWrap ? settingCents(settings, "gift_wrap_cents", 300) : 0;
  const deliveryCents = fulfillment === "delivery" ? settingCents(settings, "delivery_cents", 500) : 0;
  const totalCents = subtotalCents + giftCents + deliveryCents;
  const orderId = crypto.randomUUID();
  const held: { id: string; qty: number }[] = [];

  try {
    for (const [productId, qty] of needed) {
      const name = priced.find((line) => line.productId === productId)?.name || "A piece";
      const updated = await c.env.DB.prepare(
        "UPDATE products SET stock = stock - ? WHERE id = ? AND published = 1 AND stock >= ? RETURNING id",
      ).bind(qty, productId, qty).first<{ id: string }>();
      if (!updated) throw new HttpError(`${name} does not have enough left.`, 409);
      held.push({ id: productId, qty });
    }
    await c.env.DB.prepare(
      `INSERT INTO orders (
        id, created_at, customer_name, phone, email, address, street, floor, gift_wrap, fulfillment,
        subtotal_cents, gift_cents, delivery_cents, total_cents, items_json, status, policy_accepted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_whatsapp', 1)`,
    ).bind(
      orderId,
      new Date().toISOString(),
      customerName,
      phone,
      email,
      address,
      street,
      floor,
      giftWrap ? 1 : 0,
      fulfillment,
      subtotalCents,
      giftCents,
      deliveryCents,
      totalCents,
      JSON.stringify(priced),
    ).run();
  } catch (error) {
    for (const line of held) {
      await c.env.DB.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").bind(line.qty, line.id).run();
    }
    throw error;
  }

  const lines = priced.map((line) => {
    const detail = [line.color, line.size].filter(Boolean).join(", ");
    return `${line.name}${detail ? ` (${detail})` : ""} × ${line.qty} — ${formatMoney(line.priceCents * line.qty)}`;
  });
  const message = [
    "Amber Men's Wear",
    `Order ${orderId.slice(0, 8)}`,
    "",
    ...lines,
    "",
    `Subtotal: ${formatMoney(subtotalCents)}`,
    `Gift wrap: ${formatMoney(giftCents)}`,
    `${fulfillment === "delivery" ? "Delivery" : "Collect from the house"}: ${formatMoney(deliveryCents)}`,
    `Total: ${formatMoney(totalCents)}`,
    "",
    `Name: ${customerName}`,
    `Number: ${phone}`,
    `Email: ${email}`,
    `Address: ${address}`,
    `Street: ${street}`,
    `Floor: ${floor}`,
    "",
    "All sales are final. I accept the no-refund policy.",
  ].join("\n");

  return c.json({
    orderId,
    subtotalCents,
    giftCents,
    deliveryCents,
    totalCents,
    whatsappUrl: `https://wa.me/${shopNumber}?text=${encodeURIComponent(message)}`,
    message,
  });
});

api.use("/admin/*", async (c, next) => {
  const path = new URL(c.req.url).pathname;
  const signingIn = path === "/api/admin/login" && c.req.method === "POST";
  if (!signingIn && !(await hasSession(c.env, c.req.raw))) throw new HttpError("Sign in to the house desk.", 401);
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && c.req.header("x-amber-admin") !== "1") {
    throw new HttpError("Open the desk from the site.", 403);
  }
  await next();
});

api.post("/admin/login", async (c) => {
  if (await loginBlocked(c.env)) throw new HttpError("Too many attempts. Wait a few minutes.", 429);
  const password = adminPassword(c.env);
  const pepper = sessionPepper(c.env);
  if (!password || !pepper) throw new HttpError("The desk password is not configured.", 503);
  const body = await readJson(c.req.raw);
  const provided = text(body, "password", 200, true);
  const ok = await secretsMatch(provided, password);
  await recordLogin(c.env, ok);
  if (!ok) throw new HttpError("That password does not open the desk.", 401);
  c.header("set-cookie", await createSession(c.env, c.req.raw));
  return c.json({ ok: true });
});

api.post("/admin/logout", async (c) => {
  c.header("set-cookie", await clearSession(c.env, c.req.raw));
  return c.json({ ok: true });
});

api.get("/admin/me", (c) => c.json({ ok: true }));

api.get("/admin/store", async (c) => {
  const [settings, categories, tags, products, orders] = await Promise.all([
    getSettings(c.env),
    listCategories(c.env),
    listTags(c.env),
    listProducts(c.env, false),
    listOrders(c.env),
  ]);
  return c.json({ settings, categories, tags, products, orders }, 200, { "cache-control": "no-store" });
});

api.post("/admin/categories", async (c) => {
  const body = await readJson(c.req.raw);
  const name = text(body, "name", 60, true);
  const id = crypto.randomUUID();
  const slug = await uniqueSlug(c.env, "categories", text(body, "slug", 72) || name);
  await c.env.DB.prepare(
    "INSERT INTO categories (id, name, slug, blurb, sizes, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(id, name, slug, text(body, "blurb", 240), text(body, "sizes", 200), integer(body, "sortOrder", -1000, 1000, 0), new Date().toISOString()).run();
  return c.json({ id, slug });
});

api.put("/admin/categories/:id", async (c) => {
  const body = await readJson(c.req.raw);
  const id = c.req.param("id");
  const current = await c.env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(id).first();
  if (!current) throw new HttpError("That category is gone.", 404);
  const name = text(body, "name", 60, true);
  const slug = await uniqueSlug(c.env, "categories", text(body, "slug", 72) || name, id);
  const sizes = text(body, "sizes", 200);
  await c.env.DB.prepare(
    "UPDATE categories SET name = ?, slug = ?, blurb = ?, sizes = ?, sort_order = ? WHERE id = ?",
  ).bind(name, slug, text(body, "blurb", 240), sizes, integer(body, "sortOrder", -1000, 1000, 0), id).run();
  if (flag(body, "applySizes")) {
    await c.env.DB.prepare("UPDATE products SET sizes = ? WHERE category_id = ?").bind(sizes, id).run();
  }
  if ("imageKey" in body) {
    const imageKey = text(body, "imageKey", 300);
    if (imageKey) safeKey(imageKey);
    await c.env.DB.prepare("UPDATE categories SET image_key = ? WHERE id = ?").bind(imageKey, id).run();
  }
  return c.json({ id, slug });
});

api.post("/admin/categories/:id/image", async (c) => {
  const id = c.req.param("id");
  const current = await c.env.DB.prepare("SELECT id, image_key AS imageKey FROM categories WHERE id = ?").bind(id).first<{ id: string; imageKey: string }>();
  if (!current) throw new HttpError("That category is gone.", 404);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError("Choose a photograph.", 400);
  const stored = await storeImage(c.env, file, "categories");
  await c.env.DB.prepare("UPDATE categories SET image_key = ? WHERE id = ?").bind(stored.key, id).run();
  if (current.imageKey?.startsWith("categories/") && current.imageKey !== stored.key) {
    await c.env.MEDIA.delete(current.imageKey);
  }
  return c.json(stored);
});

api.delete("/admin/categories/:id", async (c) => {
  const id = c.req.param("id");
  await c.env.DB.prepare("UPDATE products SET category_id = NULL WHERE category_id = ?").bind(id).run();
  await c.env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

api.post("/admin/tags", async (c) => {
  const body = await readJson(c.req.raw);
  const name = text(body, "name", 40, true);
  const id = crypto.randomUUID();
  const slug = await uniqueSlug(c.env, "tags", text(body, "slug", 48) || name);
  await c.env.DB.prepare("INSERT INTO tags (id, name, slug, created_at) VALUES (?, ?, ?, ?)").bind(id, name, slug, new Date().toISOString()).run();
  return c.json({ id, slug });
});

api.put("/admin/tags/:id", async (c) => {
  const body = await readJson(c.req.raw);
  const id = c.req.param("id");
  const current = await c.env.DB.prepare("SELECT id FROM tags WHERE id = ?").bind(id).first();
  if (!current) throw new HttpError("That tag is gone.", 404);
  const name = text(body, "name", 40, true);
  const slug = await uniqueSlug(c.env, "tags", text(body, "slug", 48) || name, id);
  await c.env.DB.prepare("UPDATE tags SET name = ?, slug = ? WHERE id = ?").bind(name, slug, id).run();
  return c.json({ id, slug });
});

api.delete("/admin/tags/:id", async (c) => {
  const id = c.req.param("id");
  await c.env.DB.prepare("DELETE FROM product_tags WHERE tag_id = ?").bind(id).run();
  await c.env.DB.prepare("DELETE FROM tags WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

function productFields(body: Record<string, unknown>) {
  const name = text(body, "name", 90, true);
  const priceCents = integer(body, "priceCents", 0, 2_000_000);
  const compareRaw = body.compareAtCents;
  const compareAtCents = compareRaw == null || compareRaw === "" ? null : integer(body, "compareAtCents", 0, 2_000_000);
  return {
    name,
    summary: text(body, "summary", 240),
    description: text(body, "description", 2000),
    priceCents,
    compareAtCents,
    onSale: flag(body, "onSale"),
    published: flag(body, "published"),
    stock: integer(body, "stock", 0, 9999, 0),
    sizes: text(body, "sizes", 200) || "S, M, L, XL",
    sortOrder: integer(body, "sortOrder", -1000, 1000, 0),
    categoryId: text(body, "categoryId", 80) || null,
    tagIds: ids(body, "tagIds"),
    slugInput: text(body, "slug", 72),
  };
}

async function writeTags(env: Env, productId: string, tagIds: string[]): Promise<void> {
  await env.DB.prepare("DELETE FROM product_tags WHERE product_id = ?").bind(productId).run();
  for (const tagId of tagIds) {
    const tag = await env.DB.prepare("SELECT id FROM tags WHERE id = ?").bind(tagId).first();
    if (tag) await env.DB.prepare("INSERT INTO product_tags (product_id, tag_id) VALUES (?, ?)").bind(productId, tagId).run();
  }
}

async function assertCategory(env: Env, categoryId: string | null): Promise<void> {
  if (!categoryId) return;
  const row = await env.DB.prepare("SELECT id FROM categories WHERE id = ?").bind(categoryId).first();
  if (!row) throw new HttpError("Choose a category that exists.", 400);
}

api.post("/admin/products", async (c) => {
  const body = await readJson(c.req.raw);
  const fields = productFields(body);
  await assertCategory(c.env, fields.categoryId);
  const id = crypto.randomUUID();
  const slug = await uniqueSlug(c.env, "products", fields.slugInput || fields.name);
  await c.env.DB.prepare(
    `INSERT INTO products (
      id, name, slug, summary, description, price_cents, compare_at_cents, category_id,
      on_sale, published, stock, sizes, sort_order, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, fields.name, slug, fields.summary, fields.description, fields.priceCents, fields.compareAtCents, fields.categoryId,
    fields.onSale ? 1 : 0, fields.published ? 1 : 0, fields.stock, fields.sizes, fields.sortOrder, new Date().toISOString(),
  ).run();
  await writeTags(c.env, id, fields.tagIds);
  return c.json({ id, slug });
});

api.put("/admin/products/:id", async (c) => {
  const id = c.req.param("id");
  await requireProduct(c.env, id);
  const body = await readJson(c.req.raw);
  const fields = productFields(body);
  await assertCategory(c.env, fields.categoryId);
  const slug = await uniqueSlug(c.env, "products", fields.slugInput || fields.name, id);
  await c.env.DB.prepare(
    `UPDATE products SET name = ?, slug = ?, summary = ?, description = ?, price_cents = ?, compare_at_cents = ?,
      category_id = ?, on_sale = ?, published = ?, stock = ?, sizes = ?, sort_order = ? WHERE id = ?`,
  ).bind(
    fields.name, slug, fields.summary, fields.description, fields.priceCents, fields.compareAtCents, fields.categoryId,
    fields.onSale ? 1 : 0, fields.published ? 1 : 0, fields.stock, fields.sizes, fields.sortOrder, id,
  ).run();
  await writeTags(c.env, id, fields.tagIds);
  if (Array.isArray(body.images)) {
    for (const [index, image] of body.images.entries()) {
      if (!image || typeof image !== "object") continue;
      const record = image as Record<string, unknown>;
      const imageId = text(record, "id", 80, true);
      await c.env.DB.prepare(
        "UPDATE product_images SET alt = ?, sort_order = ?, color_name = ? WHERE id = ? AND product_id = ?",
      ).bind(text(record, "alt", 180), index, text(record, "color", 40), imageId, id).run();
    }
  }
  return c.json({ id, slug });
});

api.delete("/admin/products/:id", async (c) => {
  const id = c.req.param("id");
  await c.env.DB.prepare("DELETE FROM product_tags WHERE product_id = ?").bind(id).run();
  await c.env.DB.prepare("DELETE FROM product_images WHERE product_id = ?").bind(id).run();
  await c.env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
  return c.json({ ok: true });
});

api.post("/admin/products/:id/images", async (c) => {
  const productId = c.req.param("id");
  await requireProduct(c.env, productId);
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError("Choose a photograph.", 400);
  const stored = await storeImage(c.env, file);
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?").bind(productId).first<{ n: number }>();
  const id = crypto.randomUUID();
  const alt = String(form.get("alt") ?? "").trim().slice(0, 180);
  const color = String(form.get("color") ?? "").trim().slice(0, 40);
  await c.env.DB.prepare(
    "INSERT INTO product_images (id, product_id, r2_key, alt, sort_order, color_name) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(id, productId, stored.key, alt, count?.n ?? 0, color).run();
  return c.json({ id, key: stored.key });
});

api.post("/admin/products/:id/attach", async (c) => {
  const productId = c.req.param("id");
  await requireProduct(c.env, productId);
  const body = await readJson(c.req.raw);
  const key = safeKey(text(body, "key", 300, true));
  const head = await c.env.MEDIA.head(key);
  if (!head) throw new HttpError("That photograph is not in the library.", 404);
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM product_images WHERE product_id = ?").bind(productId).first<{ n: number }>();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO product_images (id, product_id, r2_key, alt, sort_order, color_name) VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(id, productId, key, text(body, "alt", 180), count?.n ?? 0, text(body, "color", 40)).run();
  return c.json({ id, key });
});

api.patch("/admin/products/:id/images/:imageId", async (c) => {
  const productId = c.req.param("id");
  const imageId = c.req.param("imageId");
  const current = await c.env.DB.prepare("SELECT id FROM product_images WHERE id = ? AND product_id = ?")
    .bind(imageId, productId)
    .first();
  if (!current) throw new HttpError("That photograph is not on this piece.", 404);
  const body = await readJson(c.req.raw);
  await c.env.DB.prepare("UPDATE product_images SET color_name = ? WHERE id = ? AND product_id = ?")
    .bind(text(body, "color", 40), imageId, productId)
    .run();
  return c.json({ ok: true });
});

api.delete("/admin/products/:id/images/:imageId", async (c) => {
  const image = await c.env.DB.prepare("SELECT r2_key FROM product_images WHERE id = ? AND product_id = ?")
    .bind(c.req.param("imageId"), c.req.param("id"))
    .first<{ r2_key: string }>();
  if (!image) throw new HttpError("That photograph is not on this piece.", 404);
  await c.env.DB.prepare("DELETE FROM product_images WHERE id = ?").bind(c.req.param("imageId")).run();
  if (c.req.query("library") === "1") {
    await c.env.DB.prepare("DELETE FROM product_images WHERE r2_key = ?").bind(image.r2_key).run();
    await c.env.MEDIA.delete(image.r2_key);
  }
  return c.json({ ok: true });
});

api.get("/admin/orders/:id", async (c) => {
  const order = await getOrder(c.env, c.req.param("id"));
  if (!order) throw new HttpError("That order is not on the desk.", 404);
  return c.json(order);
});

api.patch("/admin/orders/:id", async (c) => {
  const order = await getOrder(c.env, c.req.param("id"));
  if (!order) throw new HttpError("That order is not on the desk.", 404);
  const body = await readJson(c.req.raw);
  const allowed = ["awaiting_whatsapp", "confirmed", "ready", "delivered", "cancelled"];
  const status = text(body, "status", 40) || order.status;
  if (!allowed.includes(status)) throw new HttpError("That status is not used.", 400);
  const adminNote = body.adminNote == null ? order.adminNote : text(body, "adminNote", 500);
  await c.env.DB.prepare("UPDATE orders SET status = ?, admin_note = ? WHERE id = ?").bind(status, adminNote, order.id).run();
  return c.json({ ok: true });
});

api.post("/admin/orders/:id/restock", async (c) => {
  const order = await getOrder(c.env, c.req.param("id"));
  if (!order) throw new HttpError("That order is not on the desk.", 404);
  if (order.restocked) throw new HttpError("Those pieces were already returned to stock.", 409);
  for (const item of order.items) {
    await c.env.DB.prepare("UPDATE products SET stock = stock + ? WHERE id = ?").bind(item.qty, item.productId).run();
  }
  await c.env.DB.prepare("UPDATE orders SET restocked = 1, status = 'cancelled' WHERE id = ?").bind(order.id).run();
  return c.json({ ok: true });
});

api.put("/admin/settings", async (c) => {
  const body = await readJson(c.req.raw);
  for (const key of SETTING_KEYS) {
    if (!(key in body)) continue;
    let value = text(body, key, key === "refund_policy" ? 1200 : key === "socials_json" ? 2400 : 300);
    if (key === "socials_json") {
      let parsed: unknown = [];
      try {
        parsed = value ? JSON.parse(value) : [];
      } catch {
        throw new HttpError("Social links could not be read.", 400);
      }
      if (!Array.isArray(parsed)) throw new HttpError("Social links could not be read.", 400);
      const links = readSocials({ socials_json: value || "[]" });
      const provided = parsed.filter((item) => item && typeof item === "object" && String((item as { url?: unknown }).url || "").trim());
      if (links.length !== provided.length) throw new HttpError("Each social link must start with https://.", 400);
      value = JSON.stringify(links);
    }
    if ((key === "delivery_cents" || key === "gift_wrap_cents") && !/^\d+$/.test(value)) {
      throw new HttpError("Delivery and gift wrap must be amounts in cents.", 400);
    }
    await c.env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    ).bind(key, value).run();
  }
  return c.json({ ok: true });
});

api.get("/admin/media", async (c) => {
  const objects: { key: string; size: number; uploaded: string }[] = [];
  let cursor: string | undefined;
  do {
    const page = await c.env.MEDIA.list({ limit: 500, cursor });
    for (const object of page.objects) {
      objects.push({ key: object.key, size: object.size, uploaded: object.uploaded.toISOString() });
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor && objects.length < 2000);
  objects.sort((a, b) => a.key.localeCompare(b.key));
  return c.json({ objects });
});

api.post("/admin/media", async (c) => {
  const form = await c.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError("Choose a photograph.", 400);
  const stored = await storeImage(c.env, file);
  return c.json(stored);
});

api.delete("/admin/media", async (c) => {
  const key = safeKey(c.req.query("key") ?? "");
  await c.env.MEDIA.delete(key);
  await c.env.DB.prepare("DELETE FROM product_images WHERE r2_key = ?").bind(key).run();
  return c.json({ ok: true });
});

app.route("/api", api);

app.get("/media/*", async (c) => {
  const key = safeKey(decodeURIComponent(new URL(c.req.url).pathname.slice("/media/".length)));
  const object = await c.env.MEDIA.get(key);
  if (!object) throw new HttpError("Photograph not found.", 404);
  const headers = new Headers();
  headers.set("content-type", object.httpMetadata?.contentType || "image/jpeg");
  headers.set("etag", object.httpEtag);
  headers.set("cache-control", key.startsWith("categories/") ? "public, max-age=0, must-revalidate" : "public, max-age=86400");
  if (c.req.header("if-none-match") === object.httpEtag) return new Response(null, { status: 304, headers });
  return new Response(object.body, { headers });
});

app.all("*", async (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  async fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
