import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

const root = process.cwd();
const photos = "C:\\Users\\User\\Desktop\\Amber men wear\\wetransfer_img_2527-jpg_2026-11-29_1526";
const coveredNew = path.join(root, ".wrangler", "new-covered");
const remote = process.argv.includes("--remote");
const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");

const fullPrice = {
  Sweatshirts: 5500,
  Knitwear: 6800,
  Polos: 4800,
  Shirts: 4500,
  Outerwear: 12000,
  Trousers: 6400,
  Shoes: 9800,
  Accessories: 2800,
};
const salePrice = {
  Sweatshirts: 4200,
  Knitwear: 5200,
  Polos: 3600,
  Shirts: 3400,
  Outerwear: 8900,
  Trousers: 4900,
  Shoes: 7600,
  Accessories: 1900,
};
// Photographs set on the live desk. A reseed has to keep these, not the stock stand-ins.
const categoryImages = {
  Sweatshirts: "categories/976a4bc2-a408-4b15-9bee-419137ff7e2a.png",
  Knitwear: "categories/7cc297e9-8a6a-492a-bcc5-fc81a531bcee.png",
  Polos: "categories/3f49600a-d668-4949-8df1-523ba290cfb0.png",
  Shirts: "categories/9c64cf9d-9379-466f-966c-0357090e0d1e.png",
  Outerwear: "categories/cf14af5c-1f08-4f14-8e27-be6d6ea3310d.png",
  Trousers: "categories/7a07c045-6d70-449b-aee4-16aa9b8918a4.png",
};
const blurbs = {
  Sweatshirts: "Fleece and loopback, cut for the city.",
  Knitwear: "Turtlenecks, cables, and quiet texture.",
  Polos: "Long-sleeve polos for warm afternoons.",
  Shirts: "Shirts with a clean shoulder.",
  Outerwear: "Layers for the evening air.",
  Trousers: "Trousers with a straight, easy line.",
  Shoes: "Shoes for the same palette.",
  Accessories: "The smaller pieces.",
};

function idFor(prefix, value) {
  return `${prefix}_${createHash("sha256").update(value).digest("hex").slice(0, 16)}`;
}

function sql(value) {
  return `'${String(value ?? "").replaceAll("'", "''")}'`;
}

function slugify(value) {
  const slug = String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return slug || "piece";
}

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [wrangler, ...args], { cwd: root, stdio: "inherit" });
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`wrangler ${args[0]} exited ${code}`))));
  });
}

async function pool(items, limit, worker) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) {
      const item = queue.shift();
      await worker(item);
    }
  }));
}

const catalog = JSON.parse(await readFile(path.join(root, "seed", "pieces.json"), "utf8"));
const items = catalog.products;
const now = new Date().toISOString();
const categories = [...new Set(items.map((item) => item.category))];
const tagsBySlug = new Map();
for (const item of items) {
  for (const name of [...item.colors.map((color) => color.name), ...(item.tags || [])]) {
    const slug = slugify(name);
    if (!tagsBySlug.has(slug)) tagsBySlug.set(slug, name);
  }
}
const tagNames = [...tagsBySlug.values()];
const usedSlugs = new Set();

const statements = [
  "DELETE FROM product_tags;",
  "DELETE FROM product_images;",
  "DELETE FROM products;",
  "DELETE FROM tags;",
  "DELETE FROM categories;",
];

categories.forEach((name, index) => {
  const slug = slugify(name);
  statements.push(
    `INSERT INTO categories (id, name, slug, blurb, image_key, sort_order, created_at) VALUES (${sql(idFor("cat", slug))}, ${sql(name)}, ${sql(slug)}, ${sql(blurbs[name] || "")}, ${sql(categoryImages[name] || "")}, ${index}, ${sql(now)});`,
  );
});

tagNames.forEach((name) => {
  const slug = slugify(name);
  statements.push(
    `INSERT INTO tags (id, name, slug, created_at) VALUES (${sql(idFor("tag", slug))}, ${sql(name)}, ${sql(slug)}, ${sql(now)});`,
  );
});

const webpDir = path.join(root, ".wrangler", "catalog-webp");
const conversions = [];
const uploads = [];

items.forEach((item, index) => {
  const onSale = index % 2 === 0;
  const full = fullPrice[item.category] || 5000;
  const sale = salePrice[item.category] || 3900;
  let slug = slugify(item.name);
  let n = 2;
  while (usedSlugs.has(slug)) {
    slug = `${slugify(item.name).slice(0, 60)}-${n}`;
    n += 1;
  }
  usedSlugs.add(slug);
  const productId = idFor("prod", slug);
  const sizes = item.category === "Trousers"
    ? "30, 32, 34, 36, 38, 40"
    : item.category === "Shoes"
      ? "40, 41, 42, 43, 44, 45"
      : item.category === "Accessories"
        ? "One size"
        : "S, M, L, XL";
  const summary = item.summary || item.name;
  const extra = item.details && item.details !== "One colour." ? item.details : "";
  const description = [summary, extra].filter(Boolean).join(" ");
  const stock = Math.max(8, 8 * item.colors.length);
  statements.push(
    `INSERT INTO products (id, name, slug, summary, description, price_cents, compare_at_cents, category_id, on_sale, published, stock, sizes, sort_order, created_at) VALUES (${sql(productId)}, ${sql(item.name)}, ${sql(slug)}, ${sql(summary)}, ${sql(description)}, ${onSale ? sale : full}, ${onSale ? full : "NULL"}, ${sql(idFor("cat", slugify(item.category)))}, ${onSale ? 1 : 0}, 1, ${stock}, ${sql(sizes)}, ${index}, ${sql(now)});`,
  );
  let sort = 0;
  for (const color of item.colors) {
    color.files.forEach((file, shot) => {
      const source = file.startsWith("new/")
        ? path.join(coveredNew, file.slice(4))
        : path.join(photos, file);
      const key = `catalog/${slug}-${slugify(color.name)}-${shot + 1}.webp`;
      const dest = path.join(webpDir, key.replaceAll("/", "__"));
      conversions.push({ src: source, dest });
      uploads.push({ file: dest, key });
      statements.push(
        `INSERT INTO product_images (id, product_id, r2_key, alt, sort_order, color_name) VALUES (${sql(idFor("img", key))}, ${sql(productId)}, ${sql(key)}, ${sql(`${item.name}, ${color.name}`)}, ${sort}, ${sql(color.name)});`,
      );
      sort += 1;
    });
  }
  const tags = [...new Set([...(item.tags || []), ...item.colors.map((color) => color.name)])];
  for (const tag of tags) {
    statements.push(
      `INSERT OR IGNORE INTO product_tags (product_id, tag_id) VALUES (${sql(productId)}, ${sql(idFor("tag", slugify(tag)))});`,
    );
  }
});

const sqlPath = path.join(root, "seed", "catalog.sql");
await writeFile(sqlPath, statements.join("\n"));

const missing = [];
for (const job of conversions) {
  try {
    await readFile(job.src);
  } catch {
    missing.push(job.src);
  }
}
if (missing.length) throw new Error(`Missing photographs:\n${missing.join("\n")}`);

await new Promise((resolve, reject) => {
  const child = spawn("python", ["-c", `
import json, sys
from pathlib import Path
from PIL import Image, ImageOps
jobs = json.load(sys.stdin)
for job in jobs:
    image = ImageOps.exif_transpose(Image.open(job["src"])).convert("RGB")
    image.thumbnail((1600, 2000), Image.Resampling.LANCZOS)
    Path(job["dest"]).parent.mkdir(parents=True, exist_ok=True)
    image.save(job["dest"], "WEBP", quality=82, method=6)
print(f"Converted {len(jobs)} photographs to WebP")
`], { cwd: root, stdio: ["pipe", "inherit", "inherit"] });
  child.stdin.end(JSON.stringify(conversions));
  child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`webp conversion exited ${code}`))));
});

const logo = path.join(root, "public", "logo.png");
try {
  await readFile(logo);
  uploads.push({ file: logo, key: "brand/logo.png", contentType: "image/png" });
} catch {
  console.log("Logo file was not in public/logo.png, skipped.");
}

if (remote) {
  await pool(uploads, 4, (item) => run([
    "r2", "object", "put", `amber-mens-wear/${item.key}`,
    `--file=${item.file}`,
    `--content-type=${item.contentType || "image/webp"}`,
    "--remote",
  ]));
} else {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "export default { async fetch() { return new Response('ok'); } }",
    resourcePersistencePath: path.join(root, ".wrangler", "state", "v3"),
    r2Buckets: { MEDIA: "amber-mens-wear" },
  }));
  try {
    const bucket = await mf.getR2Bucket("MEDIA");
    for (const item of uploads) {
      const bytes = await readFile(item.file);
      await bucket.put(item.key, bytes, { httpMetadata: { contentType: item.contentType || "image/webp" } });
    }
    console.log(`Uploaded ${uploads.length} photographs to local R2.`);
  } finally {
    await mf.dispose();
  }
}

if (remote) {
  await run(["d1", "migrations", "apply", "amber-mens-wear", "--remote"]);
  await run(["d1", "execute", "amber-mens-wear", "--remote", `--file=${sqlPath}`]);
} else {
  await run(["d1", "migrations", "apply", "amber-mens-wear", "--local"]);
  await run(["d1", "execute", "amber-mens-wear", "--local", `--file=${sqlPath}`]);
}

console.log(`Seeded ${items.length} pieces (${remote ? "remote" : "local"}).`);
