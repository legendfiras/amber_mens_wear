import type { Category, Order, OrderItem, Product, ProductImage, Tag } from "../shared/types";

type ProductRow = {
  id: string;
  name: string;
  slug: string;
  summary: string;
  description: string;
  priceCents: number;
  compareAtCents: number | null;
  onSale: number;
  published: number;
  stock: number;
  sizes: string;
  sortOrder: number;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  createdAt: string;
};

function bit(value: number): boolean {
  return Number(value) === 1;
}

export async function getSettings(env: Env): Promise<Record<string, string>> {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
  const settings: Record<string, string> = {};
  for (const row of results) settings[row.key] = row.value;
  return settings;
}

export async function listCategories(env: Env): Promise<Category[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, name, slug, blurb, image_key AS imageKey, sort_order AS sortOrder,
            sizes
     FROM categories ORDER BY sort_order, name`,
  ).all<Category>();
  return results;
}

export async function listTags(env: Env): Promise<Tag[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, name, slug FROM tags ORDER BY name",
  ).all<Tag>();
  return results;
}

export async function listProducts(env: Env, publishedOnly: boolean): Promise<Product[]> {
  const where = publishedOnly ? "WHERE p.published = 1" : "";
  const { results: rows } = await env.DB.prepare(
    `SELECT p.id, p.name, p.slug, p.summary, p.description,
            p.price_cents AS priceCents, p.compare_at_cents AS compareAtCents,
            p.on_sale AS onSale, p.published AS published, p.stock AS stock,
            p.sizes AS sizes, p.sort_order AS sortOrder, p.category_id AS categoryId,
            c.name AS categoryName, c.slug AS categorySlug, p.created_at AS createdAt
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     ${where}
     ORDER BY p.sort_order, p.created_at DESC`,
  ).all<ProductRow>();

  const { results: images } = await env.DB.prepare(
    `SELECT id, product_id AS productId, r2_key AS key, alt, sort_order AS sortOrder,
            color_name AS color
     FROM product_images ORDER BY sort_order, id`,
  ).all<ProductImage & { productId: string }>();

  const { results: links } = await env.DB.prepare(
    `SELECT pt.product_id AS productId, t.id, t.name, t.slug
     FROM product_tags pt JOIN tags t ON t.id = pt.tag_id
     ORDER BY t.name`,
  ).all<Tag & { productId: string }>();

  const imagesByProduct = new Map<string, ProductImage[]>();
  for (const image of images) {
    const list = imagesByProduct.get(image.productId) ?? [];
    list.push({ id: image.id, key: image.key, alt: image.alt, sortOrder: image.sortOrder, color: image.color || "" });
    imagesByProduct.set(image.productId, list);
  }
  const tagsByProduct = new Map<string, Tag[]>();
  for (const link of links) {
    const list = tagsByProduct.get(link.productId) ?? [];
    list.push({ id: link.id, name: link.name, slug: link.slug });
    tagsByProduct.set(link.productId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    summary: row.summary,
    description: row.description,
    priceCents: row.priceCents,
    compareAtCents: row.compareAtCents,
    onSale: bit(row.onSale),
    published: bit(row.published),
    stock: row.stock,
    sizes: row.sizes,
    sortOrder: row.sortOrder,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    categorySlug: row.categorySlug,
    createdAt: row.createdAt,
    tags: tagsByProduct.get(row.id) ?? [],
    images: imagesByProduct.get(row.id) ?? [],
  }));
}

type OrderRow = {
  id: string;
  createdAt: string;
  customerName: string;
  phone: string;
  email: string;
  address: string;
  street: string;
  floor: string;
  giftWrap: number;
  fulfillment: string;
  subtotalCents: number;
  giftCents: number;
  deliveryCents: number;
  totalCents: number;
  itemsJson: string;
  status: string;
  policyAccepted: number;
  adminNote: string;
  restocked: number;
};

function mapOrder(row: OrderRow): Order {
  let items: OrderItem[] = [];
  try {
    const parsed = JSON.parse(row.itemsJson) as unknown;
    if (Array.isArray(parsed)) {
      items = parsed.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const candidate = item as Partial<OrderItem>;
        if (typeof candidate.productId !== "string" || typeof candidate.name !== "string" || typeof candidate.qty !== "number") return [];
        return [{
          productId: candidate.productId,
          name: candidate.name,
          qty: candidate.qty,
          priceCents: typeof candidate.priceCents === "number" ? candidate.priceCents : 0,
          size: typeof candidate.size === "string" ? candidate.size : "",
          color: typeof candidate.color === "string" ? candidate.color : "",
          imageKey: typeof candidate.imageKey === "string" ? candidate.imageKey : "",
        }];
      });
    }
  } catch {
    items = [];
  }
  return {
    id: row.id,
    createdAt: row.createdAt,
    customerName: row.customerName,
    phone: row.phone,
    email: row.email,
    address: row.address,
    street: row.street,
    floor: row.floor,
    giftWrap: bit(row.giftWrap),
    fulfillment: row.fulfillment === "pickup" ? "pickup" : "delivery",
    subtotalCents: row.subtotalCents,
    giftCents: row.giftCents,
    deliveryCents: row.deliveryCents,
    totalCents: row.totalCents,
    items,
    status: row.status,
    policyAccepted: bit(row.policyAccepted),
    adminNote: row.adminNote,
    restocked: bit(row.restocked),
  };
}

async function attachItemImages(env: Env, orders: Order[]): Promise<Order[]> {
  const missing = [...new Set(orders.flatMap((order) => order.items.filter((item) => !item.imageKey).map((item) => item.productId)))];
  if (!missing.length) return orders;
  const placeholders = missing.map(() => "?").join(", ");
  const { results } = await env.DB.prepare(
    `SELECT product_id AS productId, r2_key AS key
     FROM product_images WHERE product_id IN (${placeholders}) ORDER BY sort_order, id`,
  ).bind(...missing).all<{ productId: string; key: string }>();
  const first = new Map<string, string>();
  for (const row of results) if (!first.has(row.productId)) first.set(row.productId, row.key);
  return orders.map((order) => ({
    ...order,
    items: order.items.map((item) => ({ ...item, imageKey: item.imageKey || first.get(item.productId) || "" })),
  }));
}

export async function listOrders(env: Env): Promise<Order[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, created_at AS createdAt, customer_name AS customerName, phone, email,
            address, street, floor, gift_wrap AS giftWrap, fulfillment,
            subtotal_cents AS subtotalCents, gift_cents AS giftCents,
            delivery_cents AS deliveryCents, total_cents AS totalCents,
            items_json AS itemsJson, status, policy_accepted AS policyAccepted,
            admin_note AS adminNote, restocked
     FROM orders ORDER BY created_at DESC LIMIT 200`,
  ).all<OrderRow>();
  return attachItemImages(env, results.map(mapOrder));
}

export async function getOrder(env: Env, id: string): Promise<Order | null> {
  const row = await env.DB.prepare(
    `SELECT id, created_at AS createdAt, customer_name AS customerName, phone, email,
            address, street, floor, gift_wrap AS giftWrap, fulfillment,
            subtotal_cents AS subtotalCents, gift_cents AS giftCents,
            delivery_cents AS deliveryCents, total_cents AS totalCents,
            items_json AS itemsJson, status, policy_accepted AS policyAccepted,
            admin_note AS adminNote, restocked
     FROM orders WHERE id = ?`,
  ).bind(id).first<OrderRow>();
  if (!row) return null;
  const [order] = await attachItemImages(env, [mapOrder(row)]);
  return order;
}

export const SETTING_KEYS = [
  "whatsapp_number",
  "delivery_cents",
  "gift_wrap_cents",
  "hours_open",
  "hours_close",
  "hours_label",
  "refund_policy",
  "instagram_url",
  "facebook_url",
  "instagram_handle",
  "socials_json",
  "shop_name",
  "tagline",
  "city",
  "announcement",
  "pickup_note",
  "shop_address",
  "currency",
] as const;
