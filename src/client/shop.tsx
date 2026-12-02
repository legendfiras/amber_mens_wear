import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "./api";
import { Link, scrollToTopNow, useCart, useRouter, useStore } from "./app";
import { formatMoney, mediaUrl, readSocials, settingCents, type Product, type StorePayload } from "../shared/types";

const PAGE_SIZE = 10;

function pathnameOf(path: string) {
  const bare = path.split("?")[0].replace(/\/$/, "");
  return bare || "/";
}

function queryOf(path: string) {
  return new URLSearchParams(path.split("?")[1] || "");
}

function withQuery(pathname: string, params: URLSearchParams) {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  return (
    <svg className="chevron" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={dir === "left" ? "M14.5 5.5 8 12l6.5 6.5" : "M9.5 5.5 16 12l-6.5 6.5"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.15"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function WhatsAppMark() {
  return (
    <svg className="wa-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#25D366"
        d="M12.04 2C6.58 2 2.15 6.4 2.15 11.83c0 1.74.46 3.44 1.34 4.94L2 22l5.39-1.41a10 10 0 0 0 4.65 1.16h.01c5.46 0 9.89-4.4 9.89-9.83C21.94 6.4 17.5 2 12.04 2zm5.76 14.15c-.24.68-1.4 1.3-1.94 1.38-.5.08-1.12.11-1.81-.11-.41-.14-.95-.31-1.64-.61-2.88-1.24-4.76-4.14-4.9-4.33-.14-.19-1.16-1.54-1.16-2.94s.73-2.08 1-2.37c.24-.26.64-.38.86-.38.21 0 .43 0 .62.01.2.01.46-.07.72.55.27.64.91 2.2.99 2.36.08.16.13.35.03.56-.1.21-.16.34-.31.52-.16.18-.33.4-.47.54-.16.16-.32.32-.14.63.19.31.83 1.36 1.78 2.2 1.22 1.09 2.25 1.43 2.57 1.59.32.16.5.13.69-.08.19-.21.8-.93 1.01-1.25.21-.32.43-.26.72-.16.29.1 1.84.87 2.16 1.03.32.16.53.24.61.37.08.13.08.76-.16 1.44z"
      />
    </svg>
  );
}

function phoneLabel(value: string) {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("961") && digits.length > 6) {
    return `+961 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`.trim();
  }
  return digits ? `+${digits}` : value;
}

type Filters = {
  q: string;
  categorySlug: string;
  tagSlug: string;
  size: string;
  saleOnly: boolean;
  page: number;
};

function readFilters(path: string): Filters {
  const pathname = pathnameOf(path);
  const params = queryOf(path);
  const page = Number(params.get("page") || "1");
  return {
    q: params.get("q") || "",
    categorySlug: params.get("category") || (pathname.startsWith("/c/") ? decodeURIComponent(pathname.slice(3)) : ""),
    tagSlug: params.get("tag") || (pathname.startsWith("/t/") ? decodeURIComponent(pathname.slice(3)) : ""),
    size: params.get("size") || "",
    saleOnly: params.get("sale") === "1",
    page: Number.isFinite(page) && page > 0 ? Math.floor(page) : 1,
  };
}

function hrefFor(filters: Filters) {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (filters.categorySlug) params.set("category", filters.categorySlug);
  if (filters.tagSlug) params.set("tag", filters.tagSlug);
  if (filters.size) params.set("size", filters.size);
  if (filters.saleOnly) params.set("sale", "1");
  if (filters.page > 1) params.set("page", String(filters.page));
  return withQuery("/shop", params);
}

function productSizes(product: Product) {
  return product.sizes.split(",").map((size) => size.trim()).filter(Boolean);
}

function productColors(product: Product) {
  const colors: string[] = [];
  for (const image of product.images) {
    const color = image.color.trim();
    if (color && !colors.some((item) => item.toLowerCase() === color.toLowerCase())) colors.push(color);
  }
  return colors;
}

// A card links with ?colour= so the piece opens in the colour the customer picked there.
function colourFromUrl(product: Product) {
  const colors = productColors(product);
  const wanted = (new URLSearchParams(window.location.search).get("colour") || "").toLowerCase();
  return colors.find((color) => color.toLowerCase() === wanted) || colors[0] || "";
}

// One listing card per colour: a piece photographed in sand and black shows on the rail twice,
// each card opening the piece in its own colour. `prefer` (a search or a colour tag) narrows a
// piece to the colours it names, so searching "sand" shows only the sand cards.
type Entry = { product: Product; color: string };

function entriesFor(products: Product[], prefer = ""): Entry[] {
  const words = prefer.trim().toLowerCase();
  return products.flatMap((product) => {
    const colors = productColors(product);
    if (colors.length < 2) return [{ product, color: colors[0] || "" }];
    const named = words
      ? colors.filter((color) => {
        const name = color.toLowerCase();
        return words === name || words.split(/\s+/).includes(name) || (words.length > 2 && name.includes(words));
      })
      : [];
    return (named.length ? named : colors).map((color) => ({ product, color }));
  });
}

function shotsFor(product: Product, color: string) {
  const matched = product.images.filter((image) => image.color.toLowerCase() === color.toLowerCase());
  return matched.length ? matched : product.images;
}

function askLink(number: string, text: string) {
  const digits = (number || "96179352217").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function matches(product: Product, filters: Filters, categoryId: string | null, tagId: string | null) {
  if (filters.saleOnly && !product.onSale) return false;
  if (categoryId && product.categoryId !== categoryId) return false;
  if (tagId && !product.tags.some((tag) => tag.id === tagId)) return false;
  if (filters.size && !productSizes(product).some((size) => size.toLowerCase() === filters.size.toLowerCase())) return false;
  const needle = filters.q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [
    product.name,
    product.summary,
    product.description,
    product.categoryName || "",
    product.sizes,
    ...productColors(product),
    ...product.tags.map((tag) => tag.name),
  ].join(" ").toLowerCase();
  return hay.includes(needle);
}

function uniqueSizes(products: Product[]) {
  const sizes = new Set<string>();
  for (const product of products) {
    for (const size of productSizes(product)) sizes.add(size);
  }
  const rank: Record<string, number> = { XS: 1, S: 2, M: 3, L: 4, XL: 5, XXL: 6 };
  return [...sizes].sort((a, b) => {
    const left = rank[a.toUpperCase()];
    const right = rank[b.toUpperCase()];
    if (left && right) return left - right;
    if (left) return -1;
    if (right) return 1;
    return a.localeCompare(b, undefined, { numeric: true });
  });
}

function rangeLabel(total: number, page: number) {
  if (total < 1) return "No pieces";
  const from = (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(total, page * PAGE_SIZE);
  return `Showing ${from}–${to} of ${total}`;
}

function Mark() {
  return (
    <div className="mark" aria-hidden="true">
      <svg viewBox="0 0 160 160">
        <rect x="34" y="34" width="86" height="86" transform="rotate(45 77 77)" fill="none" stroke="#c6a15a" strokeWidth="1.6" />
        <rect x="42" y="42" width="70" height="70" transform="rotate(45 77 77)" fill="none" stroke="#c6a15a" strokeWidth="0.7" />
        <path d="M96 108 L132 144" stroke="#c6a15a" strokeWidth="14" />
        <path d="M77 28 V48" stroke="#c6a15a" strokeWidth="2" />
      </svg>
      <strong>AMBER</strong>
      <em>Men's wear</em>
    </div>
  );
}

function Logo() {
  const [photo, setPhoto] = useState(true);
  return (
    <Link href="/" className="logo-link" aria-label="Amber Men's Wear, home">
      {photo ? (
        <img
          className="logo-photo"
          src="/logo.png"
          alt="Amber Men's Wear"
          onError={() => setPhoto(false)}
        />
      ) : (
        <Mark />
      )}
    </Link>
  );
}

function CartButton({ count, onClick, className = "" }: { count: number; onClick: () => void; className?: string }) {
  return (
    <button type="button" className={`cart-btn ${className}`.trim()} onClick={onClick} aria-label={count ? `Cart, ${count} items` : "Cart"}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          d="M6.5 7h14l-1.4 8.2a1 1 0 0 1-1 .8H8.2a1 1 0 0 1-1-.8L5.2 4.5H2.5"
        />
        <circle cx="9" cy="19.5" r="1.35" fill="currentColor" />
        <circle cx="17" cy="19.5" r="1.35" fill="currentColor" />
      </svg>
      {count > 0 && <span className="cart-count">{count > 9 ? "9+" : count}</span>}
    </button>
  );
}

export function ShopApp() {
  const { path } = useRouter();
  const { data, error } = useStore();
  const { count, prune } = useCart();
  const [cartOpen, setCartOpen] = useState(false);
  const pathname = pathnameOf(path);
  const filters = readFilters(path);
  const productSlug = pathname.startsWith("/p/") ? decodeURIComponent(pathname.slice(3)) : "";
  const isHome = pathname === "/" && !filters.q && !filters.categorySlug && !filters.tagSlug && !filters.size && !filters.saleOnly;
  const isCheckout = pathname === "/checkout";
  const isPolicy = pathname === "/policy";
  const showFilters = isHome || pathname === "/shop" || pathname.startsWith("/c/") || pathname.startsWith("/t/");

  useEffect(() => {
    if (!data) return;
    prune(new Set(data.products.map((product) => product.id)));
  }, [data, prune]);

  useEffect(() => {
    const page = productSlug ? "Piece" : isCheckout ? "Checkout" : isPolicy ? "No refunds" : "Amber Men's Wear";
    document.title = page === "Amber Men's Wear" ? page : `${page} · Amber`;
  }, [isCheckout, isPolicy, productSlug]);

  useLayoutEffect(() => {
    if (!productSlug && !filters.categorySlug) return;
    scrollToTopNow();
    const frame = requestAnimationFrame(() => scrollToTopNow());
    return () => cancelAnimationFrame(frame);
  }, [productSlug, filters.categorySlug]);

  useEffect(() => {
    if (!cartOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [cartOpen]);

  if (error && !data) {
    return (
      <main className="notice-page">
        <Mark />
        <h1>The house is briefly closed.</h1>
        <p>{error}</p>
      </main>
    );
  }
  if (!data) return <main className="notice-page"><p className="kicker">Amber</p><h1>Opening the rail…</h1></main>;

  const settings = data.settings;
  const city = settings.city || "Batroun";
  const socials = readSocials(settings);
  const product = productSlug ? data.products.find((item) => item.slug === productSlug) : undefined;
  const onPiece = Boolean(productSlug);
  const onCategory = Boolean(filters.categorySlug);

  let content: ReactNode;
  if (isCheckout) content = <Checkout />;
  else if (isPolicy) content = <Policy />;
  else if (productSlug) content = product ? <ProductView product={product} products={data.products} settings={data.settings} onCart={() => setCartOpen(true)} /> : <Missing />;
  else if (isHome) content = <Home products={data.products} categories={data.categories} page={filters.page} />;
  else content = <Catalog data={data} filters={filters} city={city} />;

  return (
    <>
      {settings.announcement && <p className="announce">{settings.announcement}</p>}
      <header className={onPiece || onCategory ? "mast slim" : "mast"}>
        {onPiece || onCategory ? (
          <div className="piece-bar">
            <Link href={onPiece && product?.categorySlug ? `/c/${product.categorySlug}` : "/"}>Back</Link>
            <CartButton count={count} onClick={() => setCartOpen(true)} />
          </div>
        ) : (
          <>
            <div className="mast-top">
              <span>{city}</span>
              {socials.length > 0 && (
                <nav>
                  {socials.map((link) => <a key={`${link.name}-${link.url}`} href={link.url} target="_blank" rel="noreferrer">{link.name}</a>)}
                </nav>
              )}
              <CartButton count={count} onClick={() => setCartOpen(true)} />
            </div>
            <Logo />
          </>
        )}
      </header>
      {!onPiece && (
        <div className="after-mast">
          {isHome && (
            <Sale
              products={data.products.filter((item) => item.onSale)}
              search={<Finder showFilters={showFilters} placed="sale" />}
            />
          )}
          {!isHome && !isCheckout && <Finder showFilters={showFilters} />}
        </div>
      )}
      {content}
      <Footer mark={!onCategory} />
      {!cartOpen && <CartButton className="cart-fab" count={count} onClick={() => setCartOpen(true)} />}
      {cartOpen && <Cart onClose={() => setCartOpen(false)} />}
    </>
  );
}

function Finder({ showFilters, placed = "stack" }: { showFilters: boolean; placed?: "stack" | "sale" }) {
  const { path, go } = useRouter();
  const { data } = useStore();
  const [opened, setOpened] = useState<boolean | null>(null);
  if (!data) return null;
  const filters = readFilters(path);
  const sizes = uniqueSizes(data.products);
  const filtersOpen = opened === true;

  function apply(partial: Partial<Filters>) {
    const next = { ...filters, ...partial, page: 1 };
    const href = hrefFor(next);
    const leaving = pathnameOf(path) !== "/shop";
    go(href, { replace: !leaving });
  }

  return (
    <form className={placed === "sale" ? "finder finder-sale" : "finder"} role="search" onSubmit={(event) => event.preventDefault()}>
      <label className="name-find">
        <span>Name</span>
        <input
          type="search"
          name="q"
          placeholder="Name, cut, or colour"
          value={filters.q}
          enterKeyHint="search"
          autoComplete="off"
          onChange={(event) => apply({ q: event.target.value })}
        />
      </label>
      {showFilters && (
        <>
        <button type="button" className="filter-toggle" aria-expanded={filtersOpen} onClick={() => setOpened(!filtersOpen)}>
          {filtersOpen ? "Hide filters" : "Filters"}
        </button>
        <div className={filtersOpen ? "finder-filters open" : "finder-filters"}>
          <label>
            Category
            <select value={filters.categorySlug} onChange={(event) => apply({ categorySlug: event.target.value })}>
              <option value="">All categories</option>
              {data.categories.map((category) => (
                <option key={category.id} value={category.slug}>{category.name}</option>
              ))}
            </select>
          </label>
          <label>
            Size
            <select value={filters.size} onChange={(event) => apply({ size: event.target.value })}>
              <option value="">All sizes</option>
              {sizes.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          <label>
            Tag
            <select value={filters.tagSlug} onChange={(event) => apply({ tagSlug: event.target.value })}>
              <option value="">All tags</option>
              {data.tags.map((tag) => <option key={tag.id} value={tag.slug}>{tag.name}</option>)}
            </select>
          </label>
          <label className="sale-check">
            <input type="checkbox" checked={filters.saleOnly} onChange={(event) => apply({ saleOnly: event.target.checked })} />
            Sale
          </label>
        </div>
        </>
      )}
    </form>
  );
}

function Home({ products, categories, page }: { products: Product[]; categories: StorePayload["categories"]; page: number }) {
  const { go } = useRouter();
  const rest = products.filter((product) => !product.onSale);
  return (
    <>
      {page <= 1 && <Categories categories={categories} products={products} />}
      <section className="band">
        <div className="band-head">
          <div>
            <p className="kicker">The collection</p>
            <h2>The rest of the rail</h2>
          </div>
        </div>
        <Paged
          entries={entriesFor(rest)}
          page={page}
          onPage={(next) => go(next <= 1 ? "/" : `/?page=${next}`, { scroll: false })}
          empty="Everything on the rail is in the sale."
        />
      </section>
    </>
  );
}

function Catalog({ data, filters, city }: { data: StorePayload; filters: Filters; city: string }) {
  const { path, go } = useRouter();
  const category = data.categories.find((item) => item.slug === filters.categorySlug) || null;
  const tag = data.tags.find((item) => item.slug === filters.tagSlug) || null;
  const filtered = data.products.filter((product) => matches(product, filters, category?.id || null, tag?.id || null));
  const title = filters.q.trim()
    ? `Results for “${filters.q.trim()}”`
    : category?.name || tag?.name || (filters.saleOnly ? "The sale" : "All pieces");
  const intro = filters.q.trim()
    ? "Matches from the current rail."
    : category?.blurb || (filters.saleOnly ? "Pieces marked down from the current rail." : "Everything currently on the floor.");

  function onPage(next: number) {
    const params = queryOf(path);
    if (pathnameOf(path) !== "/shop") {
      go(hrefFor({ ...filters, page: next }), { scroll: false });
      return;
    }
    if (next <= 1) params.delete("page");
    else params.set("page", String(next));
    go(withQuery("/shop", params), { scroll: false });
  }

  return (
    <section className="band">
      <div className="band-head">
        <div>
          <p className="kicker">{city}</p>
          <h1>{title}</h1>
          <p className="lede">{intro}</p>
        </div>
      </div>
      <Paged entries={entriesFor(filtered, filters.q.trim() || tag?.name || "")} page={filters.page} onPage={onPage} empty="Nothing matches that search." />
    </section>
  );
}

function Sale({ products: pieces, search }: { products: Product[]; search?: ReactNode }) {
  const products = entriesFor(pieces);
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const safe = Math.min(Math.max(1, page), pages);
  const slice = products.slice((safe - 1) * PAGE_SIZE, safe * PAGE_SIZE);

  useEffect(() => {
    document.getElementById("sale-rail")?.scrollTo({ left: 0 });
  }, [safe]);

  return (
    <section className="sale" aria-labelledby="sale-title">
      <div className="sale-find">
        <p className="kicker">The sale</p>
        {search}
      </div>
      <div className="band-head sale-head">
        <div>
          <h1 id="sale-title">Chosen from the rail</h1>
          <p className="lede">Marked pieces, directly under the mark. Prices already include the reduction.</p>
        </div>
        {pages > 1 && (
          <div className="rail-nav">
            <button type="button" onClick={() => setPage(safe - 1)} disabled={safe <= 1} aria-label="Previous sale page"><Chevron dir="left" /></button>
            <span>{safe} / {pages}</span>
            <button type="button" onClick={() => setPage(safe + 1)} disabled={safe >= pages} aria-label="Next sale page"><Chevron dir="right" /></button>
          </div>
        )}
      </div>
      {slice.length === 0 ? (
        <p className="empty">Nothing is marked down today. The desk can put pieces on sale at any time.</p>
      ) : (
        <>
          <p className="quiet page-count">{rangeLabel(products.length, safe)}</p>
          <div className="rail" id="sale-rail">
            {slice.map((entry) => <Card key={`${entry.product.id}:${entry.color}`} entry={entry} />)}
          </div>
        </>
      )}
      <p className="sale-more"><Link href="/shop?sale=1">View the sale</Link></p>
    </section>
  );
}

function Categories({ categories, products }: { categories: StorePayload["categories"]; products: Product[] }) {
  return (
    <section className="band">
      <div className="band-head">
        <div>
          <p className="kicker">Categories</p>
          <h2>Shop by cut</h2>
        </div>
      </div>
      <div className="cuts">
        {categories.map((category) => {
          const inCut = products.filter((product) => product.categoryId === category.id);
          const fallback = inCut.find((product) => product.images[0])?.images[0]?.key || "";
          return <CategoryCard key={category.id} category={category} count={inCut.length} photoKey={category.imageKey || fallback} />;
        })}
      </div>
    </section>
  );
}

function CategoryCard({
  category,
  count,
  photoKey,
}: {
  category: StorePayload["categories"][number];
  count: number;
  photoKey: string;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <Link href={`/c/${category.slug}`} className="cut">
      <div className="cut-frame">
        {photoKey && !broken ? (
          <img src={mediaUrl(photoKey)} alt="" onError={() => setBroken(true)} />
        ) : (
          <span className="cut-placeholder">{category.name.slice(0, 1)}</span>
        )}
      </div>
      <span className="cut-copy">
        <strong>{category.name}</strong>
        <em>{count ? `${count} pieces` : "Coming onto the rail"}</em>
      </span>
    </Link>
  );
}

function Paged({
  entries: products,
  page,
  onPage,
  empty,
}: {
  entries: Entry[];
  page: number;
  onPage: (page: number) => void;
  empty: string;
}) {
  const pages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const safe = Math.min(Math.max(1, page), pages);
  const slice = products.slice((safe - 1) * PAGE_SIZE, safe * PAGE_SIZE);
  const items = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const node = items.current;
    if (!node) return;
    const top = node.getBoundingClientRect().top + window.scrollY - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [safe]);
  if (!products.length) return <p className="empty">{empty}</p>;
  return (
    <>
      <p className="quiet page-count" aria-live="polite">{rangeLabel(products.length, safe)}</p>
      <div className="page-items" ref={items}>
        <Grid entries={slice} />
      </div>
      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" onClick={() => onPage(safe - 1)} disabled={safe <= 1} aria-label="Previous page"><Chevron dir="left" /></button>
          <span>{safe} / {pages}</span>
          <button type="button" onClick={() => onPage(safe + 1)} disabled={safe >= pages} aria-label="Next page"><Chevron dir="right" /></button>
        </nav>
      )}
    </>
  );
}

function Grid({ entries }: { entries: Entry[] }) {
  return <div className="grid">{entries.map((entry) => <Card key={`${entry.product.id}:${entry.color}`} entry={entry} />)}</div>;
}

function Card({ entry }: { entry: Entry }) {
  const { product } = entry;
  const colors = productColors(product);
  const [shown, setShown] = useState(colors.length > 1 ? entry.color : "");
  const photo = shown ? shotsFor(product, shown)[0] : product.images[0];
  const marked = product.compareAtCents != null && product.compareAtCents > product.priceCents;
  const href = shown ? `/p/${product.slug}?colour=${encodeURIComponent(shown)}` : `/p/${product.slug}`;
  return (
    <Link href={href} className="card">
      <div className="card-photo">
        {product.onSale && <span className="ribbon">Sale</span>}
        {product.stock < 1 && <span className="ribbon sold">Sold out</span>}
        {photo ? <img key={photo.id} src={mediaUrl(photo.key)} alt={photo.alt || product.name} loading="lazy" /> : <span className="no-photo">Amber</span>}
      </div>
      <p className="card-cat">{product.categoryName || "The house"}</p>
      <h3>{product.name}</h3>
      <p className="price">
        <span>{formatMoney(product.priceCents)}</span>
        {marked && <s>{formatMoney(product.compareAtCents || 0)}</s>}
      </p>
      {colors.length > 1 && (
        // Spans, not buttons: the whole card is a link. A tap picks the colour; tapping the card then opens it in that colour.
        <span className="card-colors" aria-label={`Available in ${colors.join(", ")}`}>
          {colors.slice(0, 3).map((option) => {
            const shot = shotsFor(product, option)[0];
            return (
              <span
                key={option}
                className={`card-color${shown === option ? " on" : ""}`}
                onMouseEnter={() => setShown(option)}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setShown(option);
                }}
              >
                {shot && <img src={mediaUrl(shot.key)} alt="" loading="lazy" />}
                <span>{option}</span>
              </span>
            );
          })}
          {colors.length > 3 && <span className="card-color more">+{colors.length - 3}</span>}
        </span>
      )}
    </Link>
  );
}

function suggestionsFor(product: Product, products: Product[]): Product[] {
  const others = products.filter((item) => item.id !== product.id);
  const sameCut = others.filter((item) => product.categoryId && item.categoryId === product.categoryId);
  const tagIds = new Set(product.tags.map((tag) => tag.id));
  const picked: Product[] = [];
  for (const item of [...sameCut, ...others.filter((item) => item.tags.some((tag) => tagIds.has(tag.id))), ...others]) {
    if (picked.length >= 4) break;
    if (!picked.some((chosen) => chosen.id === item.id)) picked.push(item);
  }
  return picked;
}

function ProductView({ product, products, settings, onCart }: { product: Product; products: Product[]; settings: StorePayload["settings"]; onCart: () => void }) {
  const { add } = useCart();
  const { go } = useRouter();
  const sizes = productSizes(product);
  const colors = productColors(product);
  const [photo, setPhoto] = useState(0);
  const [qty, setQty] = useState(1);
  const [size, setSize] = useState(sizes.length === 1 ? sizes[0] : "");
  const [color, setColor] = useState(() => colourFromUrl(product));
  const [sizeError, setSizeError] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const next = productSizes(product);
    setPhoto(0);
    setQty(1);
    setSize(next.length === 1 ? next[0] : "");
    setColor(colourFromUrl(product));
    setSizeError("");
    stage.current?.scrollTo({ left: 0 });
  }, [product]);
  const shots = shotsFor(product, color);
  useEffect(() => {
    stage.current?.scrollTo({ left: 0 });
  }, [color]);
  function showPhoto(index: number) {
    const next = Math.max(0, Math.min(shots.length - 1, index));
    setPhoto(next);
    const node = stage.current;
    if (node) node.scrollTo({ left: next * node.clientWidth, behavior: "smooth" });
  }
  function onStageScroll() {
    const node = stage.current;
    if (!node || node.clientWidth < 1) return;
    const index = Math.round(node.scrollLeft / node.clientWidth);
    if (index >= 0 && index < shots.length) setPhoto((current) => (current === index ? current : index));
  }
  const marked = product.compareAtCents != null && product.compareAtCents > product.priceCents;
  const suggested = suggestionsFor(product, products);
  const ask = askLink(settings.whatsapp_number, [
    "Hello Amber,",
    `I have a question about the ${product.name}${color ? ` in ${color}` : ""}${size ? `, size ${size}` : ""}.`,
    window.location.href,
  ].join("\n"));
  return (
    <>
    <article className="piece">
      <div className="piece-photos">
        {shots.length ? (
          <div className="piece-stage" ref={stage} onScroll={onStageScroll}>
            {shots.map((item) => (
              <img key={item.id} src={mediaUrl(item.key)} alt={item.alt || product.name} />
            ))}
          </div>
        ) : (
          <div className="no-photo large">Amber</div>
        )}
        {shots.length > 1 && (
          <>
          <p className="quiet stage-hint">Swipe for the other photograph.</p>
          <div className="stage-dots" role="tablist" aria-label="Photographs">
            {shots.map((item, index) => (
              <button
                type="button"
                key={item.id}
                className={index === photo ? "on" : ""}
                aria-label={`Photograph ${index + 1}`}
                aria-pressed={index === photo}
                onClick={() => showPhoto(index)}
              />
            ))}
          </div>
          </>
        )}
      </div>
      <div className="piece-copy">
        <p className="kicker">{product.categoryName || "The house"}</p>
        <h1>{product.name}</h1>
        <p className="price large">
          <span>{formatMoney(product.priceCents)}</span>
          {marked && <s>{formatMoney(product.compareAtCents || 0)}</s>}
        </p>
        {product.summary && <p className="lede">{product.summary}</p>}
        {product.description && product.description !== product.summary && (
          <p className="quiet">{product.description.startsWith(product.summary) ? product.description.slice(product.summary.length).trim() : product.description}</p>
        )}
        {colors.length > 1 && (
          <div className="size-field">
            <p className="meta"><span>Colour</span></p>
            <div className="color-picks" role="group" aria-label="Colour">
              {colors.map((option) => {
                const shot = product.images.find((item) => item.color.toLowerCase() === option.toLowerCase());
                return (
                  <button
                    type="button"
                    key={option}
                    className={color === option ? "on" : ""}
                    aria-pressed={color === option}
                    onClick={() => {
                      setColor(option);
                      setPhoto(0);
                      // Keep the address on the colour in view, so a shared or reloaded link opens it.
                      go(`/p/${product.slug}?colour=${encodeURIComponent(option)}`, { replace: true, scroll: false });
                    }}
                  >
                    {shot && <img src={mediaUrl(shot.key)} alt="" />}
                    <span>{option}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {sizes.length > 0 && (
          <div className="size-field">
            <p className="meta"><span>Size</span></p>
            <div className="size-picks" role="group" aria-label="Size">
              {sizes.map((option) => (
                <button
                  type="button"
                  key={option}
                  className={size === option ? "on" : ""}
                  aria-pressed={size === option}
                  onClick={() => {
                    setSize(option);
                    setSizeError("");
                  }}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
        )}
        {product.tags.length > 0 && (
          <p className="tag-row">{product.tags.map((tag) => <Link key={tag.id} href={`/t/${tag.slug}`}>{tag.name}</Link>)}</p>
        )}
        {sizeError && <p className="form-error">{sizeError}</p>}
        {product.stock < 1 ? (
          <p className="empty">Sold out.</p>
        ) : (
          <form
            className="add-row"
            onSubmit={(event) => {
              event.preventDefault();
              if (sizes.length && !size) {
                setSizeError("Choose a size.");
                return;
              }
              add(product.id, qty, size, color);
              onCart();
            }}
          >
            <label>
              Qty
              <input
                type="number"
                min={1}
                max={Math.min(8, product.stock)}
                value={qty}
                onChange={(event) => setQty(Math.max(1, Math.min(product.stock, Number(event.target.value) || 1)))}
              />
            </label>
            <button className="btn" type="submit">Add to cart</button>
          </form>
        )}
        <a className="btn ghost ask-link" href={ask} target="_blank" rel="noreferrer"><WhatsAppMark />Ask on WhatsApp</a>
      </div>
    </article>
    {suggested.length > 0 && (
      <section className="band suggest">
        <div className="band-head">
          <div>
            <p className="kicker">{product.categoryName || "The house"}</p>
            <h2>More from this category</h2>
          </div>
        </div>
        <Grid entries={entriesFor(suggested).slice(0, 8)} />
      </section>
    )}
    </>
  );
}

function Cart({ onClose }: { onClose: () => void }) {
  const { lines, setQty, setSize, setColor } = useCart();
  const { data } = useStore();
  const { go } = useRouter();
  const products = data?.products || [];
  const detailed = lines.flatMap((line) => {
    const product = products.find((item) => item.id === line.productId);
    return product ? [{ line, product }] : [];
  });
  const subtotal = detailed.reduce((sum, item) => sum + item.product.priceCents * Math.min(item.line.qty, item.product.stock), 0);
  const missingSize = detailed.some(({ line, product }) => productSizes(product).length > 0 && !line.size);
  const missingColor = detailed.some(({ line, product }) => productColors(product).length > 1 && !line.color);
  return (
    <div className="drawer-back" onClick={onClose}>
      <aside className="drawer" onClick={(event) => event.stopPropagation()} aria-label="Cart">
        <header>
          <h2>Your cart</h2>
          <button type="button" onClick={onClose} aria-label="Close cart">Close</button>
        </header>
        {detailed.length === 0 && <p className="empty">The cart is empty.</p>}
        {detailed.map(({ line, product }) => {
          const sizes = productSizes(product);
          const colors = productColors(product);
          const shot = shotsFor(product, line.color)[0];
          return (
          <div className="bag-line" key={`${product.id}-${line.color}-${line.size}`}>
            {shot && <img src={mediaUrl(shot.key)} alt="" />}
            <div>
              <strong>{product.name}</strong>
              <p>{formatMoney(product.priceCents)}{line.color ? ` · ${line.color}` : ""}</p>
              {colors.length > 1 && (
                <div className="size-picks compact" role="group" aria-label={`Colour for ${product.name}`}>
                  {colors.map((option) => (
                    <button
                      type="button"
                      key={option}
                      className={line.color === option ? "on" : ""}
                      aria-pressed={line.color === option}
                      onClick={() => setColor(product.id, line.size, line.color, option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}
              {sizes.length > 0 && (
                <div className="size-picks compact" role="group" aria-label={`Size for ${product.name}`}>
                  {sizes.map((option) => (
                    <button
                      type="button"
                      key={option}
                      className={line.size === option ? "on" : ""}
                      aria-pressed={line.size === option}
                      onClick={() => setSize(product.id, line.color, line.size, option)}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              )}
              <QtyStepper
                name={product.name}
                qty={Math.min(line.qty, product.stock)}
                max={Math.min(8, product.stock)}
                onChange={(qty) => setQty(product.id, line.size, line.color, qty)}
              />
            </div>
          </div>
          );
        })}
        <p className="bag-total"><span>Subtotal</span><strong>{formatMoney(subtotal)}</strong></p>
        {missingSize && <p className="form-error">Choose a size for each piece before checkout.</p>}
        {missingColor && <p className="form-error">Choose a colour for each piece before checkout.</p>}
        <button className="btn ghost" type="button" onClick={onClose}>Continue shopping</button>
        <button
          className="btn"
          type="button"
          disabled={!detailed.length || missingSize || missingColor}
          onClick={() => {
            onClose();
            go("/checkout");
          }}
        >
          Checkout on WhatsApp
        </button>
      </aside>
    </div>
  );
}

// The cart caps each line at 8 and at stock; qty 0 removes the line.
function QtyStepper({ name, qty, max, onChange }: { name: string; qty: number; max: number; onChange: (qty: number) => void }) {
  return (
    <div className="qty-step">
      <div className="qty-box" role="group" aria-label={`Quantity of ${name}`}>
        <button type="button" onClick={() => onChange(qty - 1)} disabled={qty <= 1} aria-label={`One less ${name}`}>−</button>
        <span aria-live="polite">{qty}</span>
        <button type="button" onClick={() => onChange(qty + 1)} disabled={qty >= max} aria-label={`One more ${name}`}>+</button>
      </div>
      <button type="button" className="qty-remove" onClick={() => onChange(0)} aria-label={`Remove ${name}`} title="Remove">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5.5M14 11v5.5" />
        </svg>
      </button>
    </div>
  );
}

function Checkout() {
  const { data } = useStore();
  const { lines, clear, setQty } = useCart();
  const [giftWrap, setGiftWrap] = useState(false);
  const [fulfillment, setFulfillment] = useState<"delivery" | "pickup">("delivery");
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ whatsappUrl: string; totalCents: number; orderId: string } | null>(null);
  if (!data) return null;
  const settings = data.settings;
  const deliveryCents = settingCents(settings, "delivery_cents", 500);
  const giftCents = settingCents(settings, "gift_wrap_cents", 300);
  const detailed = lines.flatMap((line) => {
    const product = data.products.find((item) => item.id === line.productId);
    if (!product || product.stock < 1) return [];
    return [{ line, product, qty: Math.min(line.qty, product.stock, 8) }];
  });
  const missingSize = detailed.some((item) => productSizes(item.product).length > 0 && !item.line.size);
  const missingColor = detailed.some((item) => productColors(item.product).length > 1 && !item.line.color);
  const question = askLink(settings.whatsapp_number, [
    "Hello Amber,",
    detailed.length ? "I have a question about these pieces." : "I have a question about a piece.",
    ...detailed.map((item) => {
      const detail = [item.line.color, item.line.size].filter(Boolean).join(", ");
      return `${item.product.name}${detail ? ` (${detail})` : ""} × ${item.qty}`;
    }),
  ].join("\n"));
  const subtotal = detailed.reduce((sum, item) => sum + item.product.priceCents * item.qty, 0);
  const gift = giftWrap ? giftCents : 0;
  const delivery = fulfillment === "delivery" && detailed.length ? deliveryCents : 0;
  const total = subtotal + gift + delivery;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (missingSize || missingColor) {
      setError(missingColor ? "Choose a colour for each piece before checkout." : "Choose a size for each piece before checkout.");
      return;
    }
    if (!accept) {
      setError("Confirm the no-refund policy.");
      return;
    }
    const form = new FormData(event.currentTarget);
    const popup = window.open("about:blank", "_blank");
    setSending(true);
    setError("");
    try {
      const order = await api<{ whatsappUrl: string; totalCents: number; orderId: string }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") || ""),
          phone: String(form.get("phone") || ""),
          email: String(form.get("email") || ""),
          address: String(form.get("address") || ""),
          street: String(form.get("street") || ""),
          floor: String(form.get("floor") || ""),
          giftWrap,
          fulfillment,
          acceptPolicy: true,
          items: detailed.map((item) => ({ productId: item.product.id, qty: item.qty, size: item.line.size, color: item.line.color })),
        }),
      });
      if (popup) popup.location.href = order.whatsappUrl;
      clear();
      setDone(order);
    } catch (reason) {
      popup?.close();
      setError(reason instanceof Error ? reason.message : "The order was not sent.");
    } finally {
      setSending(false);
    }
  }

  if (done) {
    return (
      <section className="checkout done">
        <p className="kicker">Order {done.orderId.slice(0, 8)}</p>
        <h1>Held for WhatsApp</h1>
        <p className="lede">Total {formatMoney(done.totalCents)}. Send the message so the house can prepare it. All sales are final.</p>
        <a className="btn" href={done.whatsappUrl} target="_blank" rel="noreferrer">Open WhatsApp</a>
      </section>
    );
  }

  return (
    <section className="checkout">
      <div>
        <p className="kicker">Checkout</p>
        <h1>Send the order</h1>
        <p className="lede">It opens WhatsApp with {phoneLabel(settings.whatsapp_number || "96179352217")}. Nothing is paid on this page.</p>
        <p><Link href="/">Continue shopping</Link></p>
        {detailed.length === 0 ? (
          <p className="empty">Your cart is empty. <Link href="/">Continue shopping</Link>.</p>
        ) : (
          <form onSubmit={submit}>
            <label>Name<input name="name" required autoComplete="name" /></label>
            <label>Number<input name="phone" required inputMode="tel" autoComplete="tel" placeholder="+961…" /></label>
            <label>Email<input name="email" type="email" required autoComplete="email" /></label>
            <label>Address<input name="address" required autoComplete="address-level2" placeholder="Area, Batroun" /></label>
            <label>Street<input name="street" required autoComplete="address-line1" /></label>
            <label>Floor<input name="floor" required placeholder="3" /></label>
            <fieldset>
              <legend>Arrival</legend>
              <label className="choice">
                <input type="radio" name="fulfillment" checked={fulfillment === "delivery"} onChange={() => setFulfillment("delivery")} />
                <span>Delivery <strong>{formatMoney(deliveryCents)}</strong></span>
              </label>
              <label className="choice">
                <input type="radio" name="fulfillment" checked={fulfillment === "pickup"} onChange={() => setFulfillment("pickup")} />
                <span>Collect from the house <strong>No charge</strong><small>{settings.pickup_note}</small></span>
              </label>
            </fieldset>
            <label className="choice">
              <input type="checkbox" checked={giftWrap} onChange={(event) => setGiftWrap(event.target.checked)} />
              <span>Wrap it as a gift <strong>{formatMoney(giftCents)}</strong><small>Tissue, ribbon, and a card.</small></span>
            </label>
            <label className="choice policy">
              <input type="checkbox" checked={accept} onChange={(event) => setAccept(event.target.checked)} required />
              <span>I understand all sales are final. Amber does not offer refunds. <Link href="/policy">Policy</Link></span>
            </label>
            {missingSize && <p className="form-error">Choose a size for each piece before checkout.</p>}
            {missingColor && <p className="form-error">Choose a colour for each piece before checkout.</p>}
            {error && <p className="form-error">{error}</p>}
            <button className="btn" type="submit" disabled={sending || !accept || missingSize || missingColor}>{sending ? "Holding the order…" : "Send on WhatsApp"}</button>
          </form>
        )}
        <a className="btn ghost ask-link" href={question} target="_blank" rel="noreferrer"><WhatsAppMark />Ask on WhatsApp</a>
      </div>
      <aside className="summary">
        <h2>The cart</h2>
        {detailed.map(({ line, product, qty }) => (
          <div className="summary-line" key={`${product.id}-${line.color}-${line.size}`}>
            <p><span>{product.name}{[line.color, line.size].filter(Boolean).length ? ` · ${[line.color, line.size].filter(Boolean).join(", ")}` : ""} × {qty}</span><strong>{formatMoney(product.priceCents * qty)}</strong></p>
            <QtyStepper
              name={product.name}
              qty={qty}
              max={Math.min(8, product.stock)}
              onChange={(next) => setQty(product.id, line.size, line.color, next)}
            />
          </div>
        ))}
        <p><span>Subtotal</span><strong>{formatMoney(subtotal)}</strong></p>
        <p><span>Gift wrap</span><strong>{formatMoney(gift)}</strong></p>
        <p><span>{fulfillment === "delivery" ? "Delivery" : "Collection"}</span><strong>{formatMoney(delivery)}</strong></p>
        <p className="due"><span>Total</span><strong>{formatMoney(total)}</strong></p>
      </aside>
    </section>
  );
}

function Policy() {
  const { data } = useStore();
  return (
    <section className="prose">
      <p className="kicker">House rule</p>
      <h1>No refunds</h1>
      <p>{data?.settings.refund_policy}</p>
      <p><Link href="/checkout">Return to checkout</Link></p>
    </section>
  );
}

function Missing() {
  return (
    <section className="prose">
      <h1>That piece has left the rail.</h1>
      <p><Link href="/">Back to the sale</Link></p>
    </section>
  );
}

function Footer({ mark = true }: { mark?: boolean }) {
  const { data } = useStore();
  const settings = data?.settings || {};
  const socials = readSocials(settings);
  return (
    <footer className="foot">
      <div className="foot-brand">
        {mark && <img src="/logo.png" alt="Amber Men's Wear" />}
        <p>{settings.city || "Batroun"}{settings.shop_address ? ` · ${settings.shop_address}` : ""}</p>
      </div>
      <div className="foot-contact">
        <p>{settings.hours_label || "Monday to Saturday, 10:00 to 6:00"}</p>
        <p><a href={`https://wa.me/${(settings.whatsapp_number || "96179352217").replace(/\D/g, "")}`}>{phoneLabel(settings.whatsapp_number || "96179352217")}</a></p>
        {socials.length > 0 && (
          <div className="foot-socials">
            {socials.map((link) => <p key={`${link.name}-${link.url}`}><a href={link.url} target="_blank" rel="noreferrer">{link.name}</a></p>)}
          </div>
        )}
      </div>
      <nav className="foot-links" aria-label="House">
        <p><Link href="/policy">No refund policy</Link></p>
        <p><Link href="/shop">All pieces</Link></p>
        <p><Link href="/admin">House desk</Link></p>
      </nav>
    </footer>
  );
}
