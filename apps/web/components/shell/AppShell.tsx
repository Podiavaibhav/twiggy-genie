"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, MapPin, ShoppingBag } from "lucide-react";
import type { ProfileOutput } from "@twiggy/contracts";
import { api } from "@/lib/client";
import { cn, initials } from "@/lib/utils";
import { SideSheet } from "@/components/overlays";
import { CartPanel } from "@/components/cart/CartPanel";
import { useCart } from "@/components/cart/CartProvider";

const NAV = [
  { href: "/order", label: "Discover" },
  { href: "/genie", label: "Genie" },
  { href: "/foodspace", label: "My Foodspace" },
  { href: "/orders", label: "Orders" },
];

export function AppShell({ profile, children }: { profile: ProfileOutput; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { itemCount, cartOpen, openCart, closeCart } = useCart();

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // The local session is cleared even if the API call fails.
    }
    router.push("/");
    router.refresh();
  }

  return (
    <div className="tg-app flex min-h-screen flex-col bg-bg">
      <header className="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-content items-center gap-4 px-5 md:px-8 lg:px-12">
          <Link href="/order" className="shrink-0" aria-label="Twiggy home">
            <span className="font-editorial text-2xl text-cream">twiggy</span>
            <span className="ml-1.5 align-middle text-xs font-medium text-accent">Genie</span>
          </Link>

          <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Main navigation">
            {NAV.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-2 text-[13px] transition-colors",
                    active ? "bg-soft text-cream" : "text-muted hover:bg-soft/60 hover:text-cream",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <Link
              href="/profile"
              className="hidden items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-strong transition-colors hover:border-border-strong hover:text-cream sm:inline-flex"
              title="Your delivery city and safety profile"
            >
              <MapPin className="h-4 w-4 text-muted" aria-hidden />
              {profile.city}
            </Link>

            <button
              type="button"
              onClick={openCart}
              className="relative inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-cream transition-colors hover:bg-soft"
              aria-label={`Open cart, ${itemCount} item${itemCount === 1 ? "" : "s"}`}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden />
              <span className="hidden sm:inline">Cart</span>
              {itemCount > 0 ? (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-medium tabular-nums text-[#120d08]">
                  {itemCount}
                </span>
              ) : null}
            </button>

            <Link
              href="/profile"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-soft text-xs font-medium text-cream transition-colors hover:border-border-strong"
              aria-label={`Profile for ${profile.name}`}
              title={profile.name}
            >
              {initials(profile.name)}
            </Link>

            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-sm p-2 text-muted transition-colors hover:bg-white/5 hover:text-cream"
              aria-label="Log out"
              title="Log out"
            >
              <LogOut className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>

        <nav className="tg-scroll-thin flex gap-1 overflow-x-auto border-t border-border px-4 py-1.5 md:hidden" aria-label="Mobile navigation">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-md px-3 py-1.5 text-xs transition-colors",
                  active ? "bg-soft text-cream" : "text-muted hover:text-cream",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex flex-1 flex-col">{children}</main>

      <SideSheet open={cartOpen} onOpenChange={(open) => (open ? openCart() : closeCart())} title="Your cart">
        <CartPanel onNavigate={closeCart} />
      </SideSheet>
    </div>
  );
}
