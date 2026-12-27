import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function DiscoverRedirectPage({
  searchParams,
}: {
  searchParams: Promise<{ cuisine?: string }>;
}) {
  const sp = await searchParams;
  redirect(sp.cuisine ? `/order?cuisine=${encodeURIComponent(sp.cuisine)}` : "/order");
}
