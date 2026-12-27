import type { Metadata } from "next";
import { redirectIfAuthed } from "@/lib/server";
import { AuthForm } from "@/components/auth/AuthForm";

export const metadata: Metadata = { title: "Create your profile" };
export const dynamic = "force-dynamic";

export default async function SignupPage() {
  await redirectIfAuthed();
  return <AuthForm mode="signup" />;
}
