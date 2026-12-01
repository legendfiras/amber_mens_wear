import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import type { StorePayload } from "../shared/types";

type RouterValue = { path: string; go: (href: string, options?: { replace?: boolean; scroll?: boolean }) => void };
const RouterContext = createContext<RouterValue | null>(null);

export function scrollToTopNow() {
  const root = document.documentElement;
  const previous = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  window.scrollTo(0, 0);
  root.scrollTop = 0;
  document.body.scrollTop = 0;
  root.style.scrollBehavior = previous;
}

export function Router({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(() => window.location.pathname + window.location.search);
  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    const onPop = () => setPath(window.location.pathname + window.location.search);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const go = useCallback((href: string, options?: { replace?: boolean; scroll?: boolean }) => {
    const current = window.location.pathname + window.location.search;
    if (current === href) return;
    if (options?.replace) window.history.replaceState({}, "", href);
    else window.history.pushState({}, "", href);
    setPath(window.location.pathname + window.location.search);
    const scroll = options?.scroll ?? !options?.replace;
    if (scroll) scrollToTopNow();
  }, []);
  const value = useMemo(() => ({ path, go }), [path, go]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter() {
  const value = useContext(RouterContext);
  if (!value) throw new Error("Router missing");
  return value;
}

export function Link({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  const { go, path } = useRouter();
  const current = path.split("?")[0];
  return (
    <a
      href={href}
      className={className}
      aria-current={current === href ? "page" : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        go(href);
      }}
    >
      {children}
    </a>
  );
}

type CartLine = { productId: string; qty: number; size: string; color: string };
type CartValue = {
  lines: CartLine[];
  count: number;
  add: (productId: string, qty: number, size: string, color: string) => void;
  setQty: (productId: string, size: string, color: string, qty: number) => void;
  setSize: (productId: string, color: string, fromSize: string, toSize: string) => void;
  setColor: (productId: string, size: string, fromColor: string, toColor: string) => void;
  prune: (productIds: Set<string>) => void;
  clear: () => void;
};

const CartContext = createContext<CartValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("amber-bag") || "[]") as CartLine[];
      return Array.isArray(saved)
        ? saved.flatMap((line) => (
          line && typeof line.productId === "string" && line.qty > 0
            ? [{
              productId: line.productId,
              qty: line.qty,
              size: typeof line.size === "string" ? line.size : "",
              color: typeof line.color === "string" ? line.color : "",
            }]
            : []
        ))
        : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem("amber-bag", JSON.stringify(lines));
  }, [lines]);
  const value = useMemo<CartValue>(() => ({
    lines,
    count: lines.reduce((sum, line) => sum + line.qty, 0),
    add: (productId, qty, size, color) => {
      setLines((current) => {
        const found = current.find((line) => line.productId === productId && line.size === size && line.color === color);
        if (!found) return [...current, { productId, qty, size, color }];
        return current.map((line) => (
          line.productId === productId && line.size === size && line.color === color
            ? { ...line, qty: Math.min(8, line.qty + qty) }
            : line
        ));
      });
    },
    setQty: (productId, size, color, qty) => {
      setLines((current) => qty <= 0
        ? current.filter((line) => !(line.productId === productId && line.size === size && line.color === color))
        : current.map((line) => (
          line.productId === productId && line.size === size && line.color === color ? { ...line, qty } : line
        )));
    },
    setSize: (productId, color, fromSize, toSize) => {
      setLines((current) => {
        if (fromSize === toSize) return current;
        const moving = current.find((line) => line.productId === productId && line.color === color && line.size === fromSize);
        if (!moving) return current;
        const target = current.find((line) => line.productId === productId && line.color === color && line.size === toSize);
        return current.flatMap((line) => {
          if (line.productId === productId && line.color === color && line.size === fromSize) {
            return target ? [] : [{ ...line, size: toSize }];
          }
          if (target && line.productId === productId && line.color === color && line.size === toSize) {
            return [{ ...line, qty: Math.min(8, line.qty + moving.qty) }];
          }
          return [line];
        });
      });
    },
    setColor: (productId, size, fromColor, toColor) => {
      setLines((current) => {
        if (fromColor === toColor) return current;
        const moving = current.find((line) => line.productId === productId && line.size === size && line.color === fromColor);
        if (!moving) return current;
        const target = current.find((line) => line.productId === productId && line.size === size && line.color === toColor);
        return current.flatMap((line) => {
          if (line.productId === productId && line.size === size && line.color === fromColor) {
            return target ? [] : [{ ...line, color: toColor }];
          }
          if (target && line.productId === productId && line.size === size && line.color === toColor) {
            return [{ ...line, qty: Math.min(8, line.qty + moving.qty) }];
          }
          return [line];
        });
      });
    },
    prune: (productIds) => {
      setLines((current) => {
        const next = current.filter((line) => productIds.has(line.productId));
        return next.length === current.length ? current : next;
      });
    },
    clear: () => setLines([]),
  }), [lines]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("Cart missing");
  return value;
}

const StoreContext = createContext<{ data: StorePayload | null; error: string; reload: () => void } | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<StorePayload | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => {
    api<StorePayload>("/api/store").then((payload) => {
      setData(payload);
      setError("");
    }).catch((reason: Error) => setError(reason.message));
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  const value = useMemo(() => ({ data, error, reload }), [data, error, reload]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const value = useContext(StoreContext);
  if (!value) throw new Error("Store missing");
  return value;
}
