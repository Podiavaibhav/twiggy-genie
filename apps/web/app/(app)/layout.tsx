import { requireProfile } from "@/lib/server";
import { CartProvider } from "@/components/cart/CartProvider";
import { AppShell } from "@/components/shell/AppShell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireProfile();
  return (
    <CartProvider>
      <AppShell profile={profile}>{children}</AppShell>
    </CartProvider>
  );
}
