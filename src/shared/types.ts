export type Tag = {
  id: string;
  name: string;
  slug: string;
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  blurb: string;
  imageKey: string;
  sortOrder: number;
  sizes: string;
};

export type ProductImage = {
  id: string;
  key: string;
  alt: string;
  sortOrder: number;
  color: string;
};

export type Product = {
  id: string;
  name: string;
  slug: string;
  summary: string;
  description: string;
  priceCents: number;
  compareAtCents: number | null;
  onSale: boolean;
  published: boolean;
  stock: number;
  sizes: string;
  sortOrder: number;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  createdAt: string;
  tags: Tag[];
  images: ProductImage[];
};

export type OrderItem = {
  productId: string;
  name: string;
  qty: number;
  priceCents: number;
  size: string;
  color: string;
  imageKey: string;
};

export type SocialLink = {
  name: string;
  url: string;
};

export type Order = {
  id: string;
  createdAt: string;
  customerName: string;
  phone: string;
  email: string;
  address: string;
  street: string;
  floor: string;
  giftWrap: boolean;
  fulfillment: "delivery" | "pickup";
  subtotalCents: number;
  giftCents: number;
  deliveryCents: number;
  totalCents: number;
  items: OrderItem[];
  status: string;
  policyAccepted: boolean;
  adminNote: string;
  restocked: boolean;
};

export type StorePayload = {
  settings: Record<string, string>;
  categories: Category[];
  tags: Tag[];
  products: Product[];
};

export type DeskPayload = StorePayload & {
  orders: Order[];
};

export type MediaObject = {
  key: string;
  size: number;
  uploaded: string;
};

export function formatMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const grouped = dollars.toLocaleString("en-US");
  if (rem === 0) return `${sign}$${grouped}`;
  return `${sign}$${grouped}.${String(rem).padStart(2, "0")}`;
}

export function mediaUrl(key: string): string {
  const path = `/media/${key.split("/").map(encodeURIComponent).join("/")}`;
  return key.startsWith("categories/") ? `${path}?v=2` : path;
}

export function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return slug || "piece";
}

export function httpUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.toString();
  } catch {
    return "";
  }
}

export function readSocials(settings: Record<string, string>): SocialLink[] {
  const raw = settings.socials_json;
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const record = item as { name?: unknown; url?: unknown };
        const name = typeof record.name === "string" ? record.name.trim().slice(0, 40) : "";
        const url = typeof record.url === "string" ? httpUrl(record.url) : "";
        return name && url ? [{ name, url }] : [];
      }).slice(0, 8);
    } catch {
      return [];
    }
  }
  const seeded: SocialLink[] = [];
  const instagram = httpUrl(settings.instagram_url || "");
  const facebook = httpUrl(settings.facebook_url || "");
  if (instagram) seeded.push({ name: "Instagram", url: instagram });
  if (facebook) seeded.push({ name: "Facebook", url: facebook });
  return seeded;
}

export function settingCents(settings: Record<string, string>, key: string, fallback: number): number {
  const n = Number(settings[key]);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}
