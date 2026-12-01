CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  blurb TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  summary TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL,
  compare_at_cents INTEGER,
  category_id TEXT,
  on_sale INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  stock INTEGER NOT NULL DEFAULT 0,
  sizes TEXT NOT NULL DEFAULT 'S, M, L, XL',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS product_tags (
  product_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (product_id, tag_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  address TEXT NOT NULL,
  street TEXT NOT NULL,
  floor TEXT NOT NULL,
  gift_wrap INTEGER NOT NULL DEFAULT 0,
  fulfillment TEXT NOT NULL DEFAULT 'delivery',
  subtotal_cents INTEGER NOT NULL,
  gift_cents INTEGER NOT NULL,
  delivery_cents INTEGER NOT NULL,
  total_cents INTEGER NOT NULL,
  items_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_whatsapp',
  policy_accepted INTEGER NOT NULL DEFAULT 0,
  admin_note TEXT NOT NULL DEFAULT '',
  restocked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  ok INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_sale ON products(on_sale, published);
CREATE INDEX IF NOT EXISTS idx_images_product ON product_images(product_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_at ON login_attempts(at);

INSERT OR REPLACE INTO settings (key, value) VALUES
  ('whatsapp_number', '96179352217'),
  ('delivery_cents', '500'),
  ('gift_wrap_cents', '300'),
  ('hours_open', '10:00'),
  ('hours_close', '18:00'),
  ('hours_label', 'Every day, 10:00 to 6:00'),
  ('refund_policy', 'All sales are final. Amber Men''s Wear does not offer refunds or exchanges. Please confirm size and colour on WhatsApp before you send the order if you are unsure.'),
  ('instagram_url', 'https://www.instagram.com/amber.mens.account'),
  ('facebook_url', 'https://www.facebook.com/share/1ANBRtrmMK/?mibextid=wwXIfr'),
  ('instagram_handle', 'amber.mens.account'),
  ('shop_name', 'Amber'),
  ('tagline', 'Men''s wear'),
  ('city', 'Batroun'),
  ('announcement', ''),
  ('pickup_note', 'Collect from the house during opening hours, 10:00 to 6:00.'),
  ('shop_address', ''),
  ('currency', 'USD');
