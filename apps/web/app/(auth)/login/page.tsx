import type { Metadata } from "next";
import { redirectIfAuthed } from "@/lib/server";
import { AuthForm } from "@/components/auth/AuthForm";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  await redirectIfAuthed();
  return <AuthForm mode="login" />;
}
