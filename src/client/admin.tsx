import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { Link, useRouter } from "./app";
import { formatMoney, httpUrl, mediaUrl, readSocials, type DeskPayload, type MediaObject, type Product, type SocialLink } from "../shared/types";

const STATUSES = ["awaiting_whatsapp", "confirmed", "ready", "delivered", "cancelled"];

function dollars(cents: number | null): string {
  if (cents == null) return "";
  return (cents / 100).toFixed(2);
}

function toCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0 || amount > 20000) return null;
  return Math.round(amount * 100);
}

export function AdminApp() {
  const { path, go } = useRouter();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [desk, setDesk] = useState<DeskPayload | null>(null);
  const [error, setError] = useState("");

  async function reload() {
    const payload = await api<DeskPayload>("/api/admin/store");
    setDesk(payload);
    setError("");
  }

  useEffect(() => {
    document.title = "House desk · Amber";
    api("/api/admin/me").then(() => setAuthed(true)).catch(() => setAuthed(false));
  }, []);

  useEffect(() => {
    if (authed) reload().catch((reason: Error) => setError(reason.message));
  }, [authed]);

  if (authed === null) return <main className="desk-login"><p>Opening the desk…</p></main>;
  if (!authed) return <Login onSuccess={() => setAuthed(true)} />;
  if (!desk) return <main className="desk-login"><p>{error || "Loading the rail…"}</p></main>;

  const pathname = path.split("?")[0].replace(/\/$/, "") || "/admin";
  const pieceId = pathname.startsWith("/admin/pieces/") ? pathname.slice("/admin/pieces/".length) : "";

  return (
    <div className="desk">
      <aside>
        <Link href="/" className="desk-brand">Amber</Link>
        <nav>
          <Link href="/admin">Overview</Link>
          <Link href="/admin/pieces" className={pathname.startsWith("/admin/pieces") ? "on" : undefined}>Pieces</Link>
          <Link href="/admin/categories" className={pathname.startsWith("/admin/categories") ? "on" : undefined}>Categories</Link>
          <Link href="/admin/tags" className={pathname.startsWith("/admin/tags") ? "on" : undefined}>Tags</Link>
          <Link href="/admin/orders" className={pathname.startsWith("/admin/orders") ? "on" : undefined}>Orders</Link>
          <Link href="/admin/library" className={pathname.startsWith("/admin/library") ? "on" : undefined}>Library</Link>
          <Link href="/admin/settings" className={pathname.startsWith("/admin/settings") ? "on" : undefined}>House</Link>
        </nav>
        <button
          type="button"
          className="sign-out"
          onClick={() => api("/api/admin/logout", { method: "POST" }).then(() => setAuthed(false))}
        >
          Sign out
        </button>
      </aside>
      <main>
        {error && <p className="form-error">{error}</p>}
        {pathname === "/admin" && <Overview desk={desk} />}
        {pathname === "/admin/pieces" && <PieceList desk={desk} />}
        {pieceId === "new" && <PieceForm key="new" desk={desk} product={null} onReload={reload} onSaved={async (id) => { await reload(); go(`/admin/pieces/${id}`); }} />}
        {pieceId && pieceId !== "new" && <PieceEditor id={pieceId} desk={desk} onReload={reload} />}
        {pathname === "/admin/categories" && <CategoryDesk desk={desk} onChange={reload} />}
        {pathname === "/admin/tags" && <TagDesk desk={desk} onChange={reload} />}
        {pathname === "/admin/orders" && <OrderList desk={desk} />}
        {pathname.startsWith("/admin/orders/") && <OrderDetail id={pathname.slice("/admin/orders/".length)} onChange={reload} />}
        {pathname === "/admin/library" && <Library />}
        {pathname === "/admin/settings" && <SettingsForm desk={desk} onSaved={reload} />}
      </main>
    </div>
  );
}

function Login({ onSuccess }: { onSuccess: () => void }) {
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") || "");
    try {
      await api("/api/admin/login", { method: "POST", body: JSON.stringify({ password }) });
      onSuccess();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign in.");
    }
  }
  return (
    <main className="desk-login">
      <form className="desk-panel" onSubmit={submit}>
        <p className="kicker">Amber</p>
        <h1>House desk</h1>
        <p className="quiet">Sign in to manage the shop. Nothing here changes until you save.</p>
        <label>Password<input name="password" type="password" required autoFocus /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn" type="submit">Enter</button>
        <p><Link href="/">Back to the shop</Link></p>
      </form>
    </main>
  );
}

function Overview({ desk }: { desk: DeskPayload }) {
  const sale = desk.products.filter((product) => product.onSale).length;
  const open = desk.orders.filter((order) => order.status === "awaiting_whatsapp" || order.status === "confirmed").length;
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">Overview</p>
          <h1>The rail today</h1>
        </div>
      </header>
      <div className="stats">
        <Link href="/admin/pieces"><strong>{desk.products.length}</strong><span>Pieces</span></Link>
        <Link href="/admin/pieces"><strong>{sale}</strong><span>On sale</span></Link>
        <Link href="/admin/categories"><strong>{desk.categories.length}</strong><span>Categories</span></Link>
        <Link href="/admin/tags"><strong>{desk.tags.length}</strong><span>Tags</span></Link>
        <Link href="/admin/orders"><strong>{open}</strong><span>Open orders</span></Link>
      </div>
      <div className="desk-panel">
        <h2>Latest orders</h2>
        <OrderTable orders={desk.orders.slice(0, 6)} />
      </div>
    </section>
  );
}

function PieceList({ desk }: { desk: DeskPayload }) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const products = needle
    ? desk.products.filter((product) => [product.name, product.categoryName, product.sizes, ...product.tags.map((tag) => tag.name)].join(" ").toLowerCase().includes(needle))
    : desk.products;
  return (
    <section className="desk-page">
      <div className="row-head">
        <div>
          <p className="kicker">Pieces</p>
          <h1>Everything on the rail</h1>
        </div>
        <Link href="/admin/pieces/new" className="btn">New piece</Link>
      </div>
      <input className="desk-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a piece, cut, or tag" />
      <div className="table">
        <div className="table-head piece-head"><span /><span>Piece</span><span>Price</span><span>Stock</span></div>
        {products.map((product) => (
          <Link key={product.id} href={`/admin/pieces/${product.id}`} className="table-row">
            {product.images[0] ? <img src={mediaUrl(product.images[0].key)} alt="" /> : <span className="ph" />}
            <span>
              <strong>{product.name}</strong>
              <small>{product.categoryName || "No category"} · {product.tags.map((tag) => tag.name).join(", ") || "No tags"}</small>
            </span>
            <span>{formatMoney(product.priceCents)}{product.onSale ? " · Sale" : ""}</span>
            <span className={product.published ? "pill live" : "pill hidden"}>{product.published ? `${product.stock} in stock` : "Hidden"}</span>
          </Link>
        ))}
        {products.length === 0 && <p className="empty">No pieces match.</p>}
      </div>
    </section>
  );
}

function PieceEditor({ id, desk, onReload }: { id: string; desk: DeskPayload; onReload: () => Promise<void> }) {
  const product = desk.products.find((item) => item.id === id);
  if (!product) return <p>That piece is not on the desk.</p>;
  return <PieceForm key={product.id} desk={desk} product={product} onReload={onReload} onSaved={async () => onReload()} />;
}

const LETTER_SIZES = "S, M, L, XL";
const NUMBER_SIZES = "30, 32, 34, 36, 38, 40";

function PieceForm({ desk, product, onSaved, onReload }: { desk: DeskPayload; product: Product | null; onSaved: (id: string) => Promise<void>; onReload: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [tagName, setTagName] = useState("");
  const [tags, setTags] = useState(product?.tags.map((tag) => tag.id) || []);
  const [sizes, setSizes] = useState(product?.sizes || LETTER_SIZES);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const priceCents = toCents(String(form.get("price") || ""));
    if (priceCents == null) {
      setError("Enter a price.");
      return;
    }
    const body = {
      name: String(form.get("name") || ""),
      slug: String(form.get("slug") || ""),
      summary: String(form.get("summary") || ""),
      description: String(form.get("description") || ""),
      priceCents,
      compareAtCents: toCents(String(form.get("compare") || "")),
      onSale: form.get("onSale") === "on",
      published: form.get("published") === "on",
      stock: Number(form.get("stock") || 0),
      sizes: String(form.get("sizes") || ""),
      sortOrder: Number(form.get("sortOrder") || 0),
      categoryId: String(form.get("categoryId") || ""),
      tagIds: tags,
      // Send each photo's colour back too: the server rewrites color_name on save, and leaving it out wiped the variations.
      images: (product?.images || []).map((image) => ({ id: image.id, alt: image.alt, color: image.color })),
    };
    try {
      const saved = product
        ? await api<{ id: string }>(`/api/admin/products/${product.id}`, { method: "PUT", body: JSON.stringify(body) })
        : await api<{ id: string }>("/api/admin/products", { method: "POST", body: JSON.stringify(body) });
      setError("");
      await onSaved(saved.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save.");
    }
  }

  async function createTag() {
    if (!tagName.trim()) return;
    const created = await api<{ id: string }>("/api/admin/tags", { method: "POST", body: JSON.stringify({ name: tagName }) });
    setTags((current) => [...current, created.id]);
    setTagName("");
    await onReload();
  }

  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">{product ? "Edit piece" : "New piece"}</p>
          <h1>{product ? product.name : "Add a piece"}</h1>
        </div>
        <div className="desk-actions">
          <Link href="/admin/pieces">All pieces</Link>
          <button className="btn" type="submit" form="piece-form">Save piece</button>
        </div>
      </header>
      <form id="piece-form" className="desk-grid two" onSubmit={save}>
        <div className="desk-panel">
          <h2>The piece</h2>
          <label>Name<input name="name" required defaultValue={product?.name || ""} /></label>
          <label>Slug<input name="slug" defaultValue={product?.slug || ""} placeholder="Filled from the name if empty" /></label>
          <label>Summary<textarea name="summary" rows={2} defaultValue={product?.summary || ""} /></label>
          <label>Description<textarea name="description" rows={4} defaultValue={product?.description || ""} /></label>
        </div>
        <div className="desk-panel">
          <h2>Price and stock</h2>
          <div className="split">
            <label>Price USD<input name="price" required defaultValue={product ? dollars(product.priceCents) : ""} inputMode="decimal" /></label>
            <label>Was USD<input name="compare" defaultValue={dollars(product?.compareAtCents ?? null)} inputMode="decimal" placeholder="Optional" /></label>
          </div>
          <div className="split">
            <label>Stock<input name="stock" type="number" min={0} defaultValue={product?.stock ?? 8} /></label>
            <label>Sort<input name="sortOrder" type="number" defaultValue={product?.sortOrder ?? 0} /></label>
          </div>
          <label className="choice"><input type="checkbox" name="onSale" defaultChecked={product?.onSale ?? false} /> On the sale, under the logo</label>
          <label className="choice"><input type="checkbox" name="published" defaultChecked={product?.published ?? true} /> Visible in the shop</label>
        </div>
        <div className="desk-panel">
          <h2>Sizes and category</h2>
          <label>
            Sizes
            <input name="sizes" value={sizes} onChange={(event) => setSizes(event.target.value)} />
          </label>
          <div className="row-actions">
            <button type="button" className="ghost" onClick={() => setSizes(LETTER_SIZES)}>Letters S–XL</button>
            <button type="button" className="ghost" onClick={() => setSizes(NUMBER_SIZES)}>Numbers 30–40</button>
          </div>
          <p className="quiet">Separate sizes with commas. Shirts stay letters. Trousers use waist numbers, and you can type any list.</p>
          <label>
            Category
            <select
              name="categoryId"
              defaultValue={product?.categoryId || ""}
              onChange={(event) => {
                if (product) return;
                const category = desk.categories.find((item) => item.id === event.target.value);
                if (category?.sizes) setSizes(category.sizes);
              }}
            >
              <option value="">None</option>
              {desk.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </label>
          <fieldset>
            <legend>Tags</legend>
            <div className="checks">
              {desk.tags.map((tag) => (
                <label key={tag.id}>
                  <input
                    type="checkbox"
                    checked={tags.includes(tag.id)}
                    onChange={(event) => setTags((current) => event.target.checked ? [...current, tag.id] : current.filter((id) => id !== tag.id))}
                  />
                  {tag.name}
                </label>
              ))}
            </div>
            <div className="inline">
              <input value={tagName} onChange={(event) => setTagName(event.target.value)} placeholder="New tag" />
              <button type="button" className="ghost" onClick={() => createTag().catch((reason: Error) => setError(reason.message))}>Add tag</button>
            </div>
          </fieldset>
        </div>
      </form>
      {error && <p className="form-error">{error}</p>}
      {product && <ImageDesk productId={product.id} images={product.images} onChange={async () => onSaved(product.id)} />}
    </section>
  );
}

function fileLabel(key: string) {
  return key.split("/").filter(Boolean).pop() || key;
}

function ImageDesk({ productId, images, onChange }: { productId: string; images: Product["images"]; onChange: () => Promise<void> }) {
  const colors = [...new Set(images.map((image) => image.color.trim()).filter(Boolean))];
  const [active, setActive] = useState(colors[0] || "");
  const [library, setLibrary] = useState<MediaObject[]>([]);
  const [key, setKey] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const selected = colors.find((color) => color.toLowerCase() === active.toLowerCase()) || colors[0] || "";
  const shots = images.filter((image) => image.color.trim().toLowerCase() === selected.toLowerCase());

  useEffect(() => {
    api<{ objects: MediaObject[] }>("/api/admin/media").then((payload) => setLibrary(payload.objects)).catch(() => setLibrary([]));
  }, [productId]);

  async function upload(color: string, file: File) {
    const body = new FormData();
    body.set("file", file);
    body.set("alt", color);
    body.set("color", color);
    await api(`/api/admin/products/${productId}/images`, { method: "POST", body });
    setActive(color);
    setError("");
    await onChange();
  }

  return (
    <>
      <div className="image-desk desk-panel wide">
        <h2>Variations</h2>
        {colors.length > 0 ? (
          <div className="variation-switch" role="tablist" aria-label="Variations">
            {colors.map((color) => (
              <button
                key={color}
                type="button"
                role="tab"
                className={color === selected ? "on" : ""}
                aria-selected={color === selected}
                onClick={() => setActive(color)}
              >
                {color}
              </button>
            ))}
          </div>
        ) : <p className="quiet">No variations yet. Add the first one under Other options.</p>}
        {selected && (
          <>
            <div className="admin-thumbs">
              {shots.map((image) => (
                <figure key={image.id}>
                  <img src={mediaUrl(image.key)} alt={image.alt || selected} />
                  <figcaption>{fileLabel(image.key)}</figcaption>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => {
                      if (!confirm("Remove this photograph from the variation?")) return;
                      api(`/api/admin/products/${productId}/images/${image.id}`, { method: "DELETE" }).then(onChange);
                    }}
                  >
                    Remove
                  </button>
                </figure>
              ))}
            </div>
            <label>
              Upload for {selected}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  upload(selected, file).catch((reason: Error) => setError(reason.message));
                }}
              />
            </label>
          </>
        )}
        {error && <p className="form-error">{error}</p>}
      </div>
      <div className="desk-panel wide">
        <h2>Other options</h2>
        <div className="split">
          <label>
            New variation
            <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Navy" />
          </label>
          <label>
            Upload it
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                const color = draft.trim();
                if (!file) return;
                if (!color) {
                  setError("Name the variation before uploading.");
                  return;
                }
                upload(color, file).then(() => setDraft("")).catch((reason: Error) => setError(reason.message));
              }}
            />
          </label>
        </div>
        <div className="inline">
          <select value={key} onChange={(event) => setKey(event.target.value)}>
            <option value="">Choose a saved photograph</option>
            {library.map((object) => <option key={object.key} value={object.key}>{fileLabel(object.key)}</option>)}
          </select>
          <button
            type="button"
            className="ghost"
            disabled={!key || !selected}
            onClick={() => api(`/api/admin/products/${productId}/attach`, {
              method: "POST",
              body: JSON.stringify({ key, color: selected, alt: selected }),
            }).then(onChange).catch((reason: Error) => setError(reason.message))}
          >
            Add to {selected || "variation"}
          </button>
        </div>
      </div>
    </>
  );
}

function CategoryDesk({ desk, onChange }: { desk: DeskPayload; onChange: () => Promise<void> }) {
  const [error, setError] = useState("");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await api("/api/admin/categories", {
        method: "POST",
        body: JSON.stringify({ name: data.get("name"), blurb: data.get("blurb"), sortOrder: Number(data.get("sortOrder") || 0) }),
      });
      form.reset();
      await onChange();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add the category.");
    }
  }
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">Categories</p>
          <h1>The cuts</h1>
        </div>
      </header>
      <p className="lede">Each cut uses one photograph, framed the same way on the shop. Replace it whenever you want.</p>
      {error && <p className="form-error">{error}</p>}
      {desk.categories.map((category) => (
        <article key={category.id} className="category-desk">
          <div className="category-photo">
            {category.imageKey ? <img src={mediaUrl(category.imageKey)} alt="" /> : <span className="cut-placeholder">{category.name.slice(0, 1)}</span>}
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                const file = data.get("file");
                if (!(file instanceof File) || file.size < 1) {
                  setError("Choose a photograph first.");
                  return;
                }
                try {
                  await api(`/api/admin/categories/${category.id}/image`, { method: "POST", body: data });
                  form.reset();
                  setError("");
                  await onChange();
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : "The photograph was not saved.");
                }
              }}
            >
              <input name="file" type="file" accept="image/jpeg,image/png,image/webp" />
              <button className="ghost" type="submit">Replace photo</button>
            </form>
          </div>
          <form
            className="stack"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              await api(`/api/admin/categories/${category.id}`, {
                method: "PUT",
                body: JSON.stringify({
                  name: form.get("name"),
                  slug: form.get("slug"),
                  blurb: form.get("blurb"),
                  sizes: form.get("sizes"),
                  sortOrder: Number(form.get("sortOrder") || 0),
                }),
              });
              await onChange();
            }}
          >
            <label>Name<input name="name" defaultValue={category.name} required /></label>
            <label>Slug<input name="slug" defaultValue={category.slug} /></label>
            <label>Line<input name="blurb" defaultValue={category.blurb} placeholder="Short line under the name" /></label>
            <label>Sizes<input name="sizes" defaultValue={category.sizes || ""} placeholder="30, 32, 34, 36, 38, 40" /></label>
            <p className="quiet">This is the size list for the cut. Trousers use numbers. Save them, or put that list on every piece in the cut.</p>
            <label>Order<input name="sortOrder" type="number" defaultValue={category.sortOrder} /></label>
            <div className="row-actions">
              <button type="submit">Save</button>
              <button
                type="button"
                className="ghost"
                onClick={async (event) => {
                  const form = new FormData(event.currentTarget.form || undefined);
                  await api(`/api/admin/categories/${category.id}`, {
                    method: "PUT",
                    body: JSON.stringify({
                      name: form.get("name"),
                      slug: form.get("slug"),
                      blurb: form.get("blurb"),
                      sizes: form.get("sizes"),
                      sortOrder: Number(form.get("sortOrder") || 0),
                      applySizes: true,
                    }),
                  });
                  await onChange();
                }}
              >
                Use these sizes on every piece
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (!confirm(`Delete ${category.name}?`)) return;
                  api(`/api/admin/categories/${category.id}`, { method: "DELETE" }).then(onChange);
                }}
              >
                Delete
              </button>
            </div>
          </form>
        </article>
      ))}
      <form className="category-add desk-panel" onSubmit={create}>
        <input name="name" required placeholder="New category" />
        <input name="blurb" placeholder="Blurb" />
        <input name="sortOrder" type="number" defaultValue={desk.categories.length} />
        <button type="submit">Add category</button>
      </form>
    </section>
  );
}

function TagDesk({ desk, onChange }: { desk: DeskPayload; onChange: () => Promise<void> }) {
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">Tags</p>
          <h1>How pieces are marked</h1>
        </div>
      </header>
      <p className="lede">Tags are yours. Colour, cloth, season, or anything else you want shoppers to filter by.</p>
      {desk.tags.map((tag) => {
        const count = desk.products.filter((product) => product.tags.some((item) => item.id === tag.id)).length;
        return (
          <form
            key={tag.id}
            className="tag-line desk-panel"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              await api(`/api/admin/tags/${tag.id}`, { method: "PUT", body: JSON.stringify({ name: form.get("name"), slug: form.get("slug") }) });
              await onChange();
            }}
          >
            <input name="name" defaultValue={tag.name} required />
            <input name="slug" defaultValue={tag.slug} />
            <span>{count} pieces</span>
            <button type="submit">Save</button>
            <button type="button" className="danger" onClick={() => { if (!confirm(`Delete ${tag.name}?`)) return; api(`/api/admin/tags/${tag.id}`, { method: "DELETE" }).then(onChange); }}>Delete</button>
          </form>
        );
      })}
      <form
        className="inline desk-panel"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const name = String(new FormData(form).get("name") || "");
          await api("/api/admin/tags", { method: "POST", body: JSON.stringify({ name }) });
          form.reset();
          await onChange();
        }}
      >
        <input name="name" required placeholder="New tag" />
        <button type="submit">Add tag</button>
      </form>
    </section>
  );
}

function OrderTable({ orders }: { orders: DeskPayload["orders"] }) {
  if (!orders.length) return <p className="empty">No orders yet.</p>;
  return (
    <div className="table">
      <div className="table-head order-head"><span>Pieces</span><span>Customer</span><span>Total</span><span>Status</span><span>Placed</span></div>
      {orders.map((order) => (
        <Link key={order.id} href={`/admin/orders/${order.id}`} className="table-row order-row">
          <span className="order-thumbs">
            {order.items.slice(0, 3).map((item) => (
              item.imageKey
                ? <img key={item.productId} src={mediaUrl(item.imageKey)} alt="" />
                : <span key={item.productId} className="ph" />
            ))}
          </span>
          <span><strong>{order.customerName}</strong><small>{order.phone}</small></span>
          <span>{formatMoney(order.totalCents)}</span>
          <span className={`pill ${order.status}`}>{order.status.replaceAll("_", " ")}</span>
          <span>{new Date(order.createdAt).toLocaleString()}</span>
        </Link>
      ))}
    </div>
  );
}

function OrderList({ desk }: { desk: DeskPayload }) {
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">Orders</p>
          <h1>WhatsApp orders</h1>
        </div>
      </header>
      <OrderTable orders={desk.orders} />
    </section>
  );
}

function OrderDetail({ id, onChange }: { id: string; onChange: () => Promise<void> }) {
  const [order, setOrder] = useState<DeskPayload["orders"][number] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<DeskPayload["orders"][number]>(`/api/admin/orders/${id}`).then(setOrder).catch((reason: Error) => setError(reason.message));
  }, [id]);
  if (!order) return <p>{error || "Loading the order…"}</p>;
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">Order {order.id.slice(0, 8)}</p>
          <h1>{order.customerName}</h1>
        </div>
        <Link href="/admin/orders">All orders</Link>
      </header>
      <div className="desk-grid two">
      <div className="desk-panel">
        <h2>Delivery</h2>
        <p>{order.phone}<br />{order.email}</p>
        <p>{order.address}<br />{order.street}<br />Floor {order.floor}</p>
        <p>Gift wrap {formatMoney(order.giftCents)} · {order.fulfillment} {formatMoney(order.deliveryCents)} · Total {formatMoney(order.totalCents)}</p>
        <p>{order.policyAccepted ? "No-refund policy accepted." : "Policy was not accepted."}</p>
      </div>
      <div className="desk-panel">
        <h2>Desk</h2>
      <label>
        Status
        <select
          value={order.status}
          onChange={(event) => api(`/api/admin/orders/${order.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: event.target.value, adminNote: order.adminNote }),
          }).then(() => onChange()).then(() => setOrder({ ...order, status: event.target.value }))}
        >
          {STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const adminNote = String(new FormData(event.currentTarget).get("adminNote") || "");
          api(`/api/admin/orders/${order.id}`, { method: "PATCH", body: JSON.stringify({ status: order.status, adminNote }) })
            .then(onChange);
        }}
      >
        <label>Desk note<textarea name="adminNote" rows={3} defaultValue={order.adminNote} /></label>
        <button type="submit">Save note</button>
      </form>
      <button
        type="button"
        className="danger"
        disabled={order.restocked}
        onClick={() => {
          if (!confirm("Cancel this order and return the stock?")) return;
          api(`/api/admin/orders/${order.id}/restock`, { method: "POST" }).then(onChange).then(() => setOrder({ ...order, restocked: true, status: "cancelled" }));
        }}
      >
        {order.restocked ? "Stock already returned" : "Cancel and return stock"}
      </button>
      </div>
      </div>
      <div className="desk-panel">
        <h2>Pieces</h2>
      <div className="order-pieces">
        {order.items.map((item) => (
          <div className="order-line" key={item.productId}>
            {item.imageKey ? <img src={mediaUrl(item.imageKey)} alt="" /> : <span className="ph" />}
            <span><strong>{item.name}</strong><small>{[item.color, item.size ? `Size ${item.size}` : ""].filter(Boolean).join(" · ")}{item.color || item.size ? " · " : ""}× {item.qty}</small></span>
            <strong>{formatMoney(item.priceCents * item.qty)}</strong>
          </div>
        ))}
      </div>
      </div>
    </section>
  );
}

function Library() {
  const [objects, setObjects] = useState<MediaObject[]>([]);
  const [error, setError] = useState("");
  function load() {
    api<{ objects: MediaObject[] }>("/api/admin/media").then((payload) => setObjects(payload.objects)).catch((reason: Error) => setError(reason.message));
  }
  useEffect(() => { load(); }, []);
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">Library</p>
          <h1>Photographs</h1>
        </div>
      </header>
      {error && <p className="form-error">{error}</p>}
      <form
        className="inline desk-panel"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const file = new FormData(form).get("file");
          if (!(file instanceof File) || file.size === 0) return;
          const body = new FormData();
          body.set("file", file);
          await api("/api/admin/media", { method: "POST", body });
          form.reset();
          load();
        }}
      >
        <input name="file" type="file" accept="image/jpeg,image/png,image/webp" required />
        <button type="submit">Upload</button>
      </form>
      <div className="library">
        {objects.map((object) => (
          <figure key={object.key}>
            <img src={mediaUrl(object.key)} alt={object.key} />
            <figcaption>{fileLabel(object.key)}</figcaption>
            <button
              type="button"
              className="danger"
              onClick={() => {
                if (!confirm("Delete this photograph?")) return;
                api(`/api/admin/media?key=${encodeURIComponent(object.key)}`, { method: "DELETE" }).then(load);
              }}
            >
              Delete
            </button>
          </figure>
        ))}
      </div>
    </section>
  );
}

function SettingsForm({ desk, onSaved }: { desk: DeskPayload; onSaved: () => Promise<void> }) {
  const [error, setError] = useState("");
  const settings = desk.settings;
  const [socials, setSocials] = useState<SocialLink[]>(() => {
    const current = readSocials(settings);
    return current.length ? current : [{ name: "", url: "" }];
  });
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const delivery = toCents(String(form.get("delivery") || ""));
    const gift = toCents(String(form.get("gift") || ""));
    if (delivery == null || gift == null) {
      setError("Enter delivery and gift wrap amounts.");
      return;
    }
    const cleaned = socials
      .map((link) => ({ name: link.name.trim(), url: link.url.trim() }))
      .filter((link) => link.name || link.url);
    if (cleaned.some((link) => !link.name || !httpUrl(link.url))) {
      setError("Each social needs a name and a full https:// link.");
      return;
    }
    const instagram = cleaned.find((link) => link.name.toLowerCase() === "instagram");
    const facebook = cleaned.find((link) => link.name.toLowerCase() === "facebook");
    let instagramHandle = "";
    if (instagram) {
      try {
        instagramHandle = new URL(instagram.url).pathname.split("/").filter(Boolean)[0] || "";
      } catch {
        instagramHandle = "";
      }
    }
    const body: Record<string, string> = {
      whatsapp_number: String(form.get("whatsapp_number") || ""),
      delivery_cents: String(delivery),
      gift_wrap_cents: String(gift),
      hours_open: String(form.get("hours_open") || ""),
      hours_close: String(form.get("hours_close") || ""),
      hours_label: String(form.get("hours_label") || ""),
      refund_policy: String(form.get("refund_policy") || ""),
      instagram_url: instagram?.url || "",
      facebook_url: facebook?.url || "",
      instagram_handle: instagramHandle,
      socials_json: JSON.stringify(cleaned),
      shop_name: String(form.get("shop_name") || ""),
      tagline: String(form.get("tagline") || ""),
      city: String(form.get("city") || ""),
      announcement: String(form.get("announcement") || ""),
      pickup_note: String(form.get("pickup_note") || ""),
      shop_address: String(form.get("shop_address") || ""),
      currency: "USD",
    };
    try {
      await api("/api/admin/settings", { method: "PUT", body: JSON.stringify(body) });
      setError("");
      await onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the house settings.");
    }
  }
  return (
    <section className="desk-page">
      <header className="desk-head">
        <div>
          <p className="kicker">House</p>
          <h1>What the shop says</h1>
        </div>
        <button className="btn" type="submit" form="house-form">Save house settings</button>
      </header>
      <form id="house-form" className="desk-grid two" onSubmit={save}>
        <div className="desk-panel">
          <h2>The shop</h2>
          <label>WhatsApp number<input name="whatsapp_number" defaultValue={settings.whatsapp_number} /></label>
          <label>City<input name="city" defaultValue={settings.city} /></label>
          <label>Shop address<input name="shop_address" defaultValue={settings.shop_address} placeholder="Shown in the footer when you add it" /></label>
          <label>Shop name<input name="shop_name" defaultValue={settings.shop_name} /></label>
          <label>Tagline<input name="tagline" defaultValue={settings.tagline} /></label>
          <label>Announcement<input name="announcement" defaultValue={settings.announcement} placeholder="Optional line above the logo" /></label>
        </div>
        <div className="desk-panel">
          <h2>Money and hours</h2>
          <div className="split">
            <label>Delivery USD<input name="delivery" defaultValue={dollars(Number(settings.delivery_cents || 500))} /></label>
            <label>Gift wrap USD<input name="gift" defaultValue={dollars(Number(settings.gift_wrap_cents || 300))} /></label>
          </div>
          <label>Hours line<input name="hours_label" defaultValue={settings.hours_label} /></label>
          <div className="split">
            <label>Opens<input name="hours_open" defaultValue={settings.hours_open} /></label>
            <label>Closes<input name="hours_close" defaultValue={settings.hours_close} /></label>
          </div>
          <label>Collection note<textarea name="pickup_note" rows={2} defaultValue={settings.pickup_note} /></label>
        </div>
        <div className="desk-panel wide">
          <h2>No-refund policy</h2>
          <label>Policy text<textarea name="refund_policy" rows={4} defaultValue={settings.refund_policy} /></label>
        </div>
        <fieldset className="socials desk-panel wide">
          <legend>Socials</legend>
          <p className="quiet">Add each account with its link. They show in the header and the footer.</p>
          {socials.map((link, index) => (
            <div className="social-row" key={index}>
              <label>
                Name
                <input
                  value={link.name}
                  placeholder="Instagram"
                  onChange={(event) => setSocials((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row))}
                />
              </label>
              <label>
                Link
                <input
                  value={link.url}
                  placeholder="https://"
                  inputMode="url"
                  onChange={(event) => setSocials((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, url: event.target.value } : row))}
                />
              </label>
              <button
                type="button"
                className="ghost"
                onClick={() => setSocials((current) => current.filter((_, rowIndex) => rowIndex !== index))}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="ghost"
            disabled={socials.length >= 8}
            onClick={() => setSocials((current) => [...current, { name: "", url: "" }])}
          >
            Add a social
          </button>
        </fieldset>
        {error && <p className="form-error desk-panel wide">{error}</p>}
        <button className="btn" type="submit">Save house settings</button>
      </form>
    </section>
  );
}
