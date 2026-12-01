import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CartProvider, Router, StoreProvider, useRouter } from "./app";
import { ShopApp } from "./shop";
import { AdminApp } from "./admin";
import "./styles.css";

function Root() {
  const { path } = useRouter();
  const pathname = path.split("?")[0];
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return <AdminApp />;
  return (
    <StoreProvider>
      <ShopApp />
    </StoreProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Router>
      <CartProvider>
        <Root />
      </CartProvider>
    </Router>
  </StrictMode>,
);
