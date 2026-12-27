"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { api, apiMessage } from "@/lib/client";
import { ALLERGEN_OPTIONS, CITY_LIST, cn, DIET_LABELS, DIET_DESCRIPTIONS } from "@/lib/utils";
import { Button, InlineNote } from "@/components/ui";
import { Typewriter } from "./Typewriter";

const DIETS = ["veg", "nonveg", "jain", "eggetarian"] as const;

const GENIE_PHRASES = [
  "Something spicy, under ₹300, here in thirty minutes — no peanuts.",
  "A Jain-friendly dinner that isn't boring.",
  "Abhi kya khaun? Kuch teekha aur sasta.",
  "My usual. Same joy, zero thinking.",
  "Dinner for four. One link. Nobody argues.",
  "Too tired to decide. Surprise me — gently.",
] as const;

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Shared fields
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  // Signup fields
  const [name, setName] = React.useState("");
  const [city, setCity] = React.useState<string>("Bengaluru");
  const [address, setAddress] = React.useState("");
  const [diet, setDiet] = React.useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = React.useState<string[]>([]);
  const [budget, setBudget] = React.useState("500");

  function toggleAllergen(value: string) {
    setAllergens((prev) => (prev.includes(value) ? prev.filter((a) => a !== value) : [...prev, value]));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await api("/auth/login", { method: "POST", body: { email: email.trim(), password } });
      } else {
        const budgetNumber = Number(budget);
        if (!Number.isFinite(budgetNumber) || budgetNumber <= 0) {
          throw new Error("Enter a budget above ₹0.");
        }
        if (address.trim().length < 3) {
          throw new Error("Enter your delivery address so we can estimate delivery time.");
        }
        await api("/auth/signup", {
          method: "POST",
          body: {
            name: name.trim(),
            email: email.trim(),
            password,
            city,
            address: address.trim(),
            diet,
            allergens,
            budget: budgetNumber,
          },
        });
      }
      router.push("/genie");
      router.refresh();
    } catch (err) {
      setError(apiMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      {/* Editorial image panel */}
      <div className="relative hidden overflow-hidden lg:block">
        <img src="/images/hero.jpg" alt="" className="absolute inset-0 h-full w-full object-cover object-[68%_center]" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/45 to-bg/20" />
        <div className="tg-grain absolute inset-0 opacity-40" />
        <div className="relative flex h-full flex-col justify-between p-10 xl:p-14">
          <Link href="/" aria-label="Twiggy home" className="w-fit">
            <span className="font-editorial text-[28px] tracking-tight text-cream">twiggy</span>
            <span className="ml-1.5 align-middle text-[9px] font-medium uppercase tracking-[0.24em] text-accent">Genie</span>
          </Link>
          <div className="max-w-xl">
            <p className="tg-eyebrow flex items-center gap-2 text-cream/70">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
              Crave it. Say it. Genie gets it.
            </p>
            <div className="mt-6 flex min-h-[11.5rem] items-start sm:min-h-[10.5rem]">
              <p className="font-editorial text-[2.35rem] leading-[1.14] text-cream xl:text-[2.9rem]">
                <span className="text-accent/80">&ldquo;</span>
                <Typewriter phrases={GENIE_PHRASES} />
                <span className="text-accent/80">&rdquo;</span>
              </p>
            </div>
            <div className="mt-7 h-px w-14 bg-accent/70" aria-hidden />
            <p className="mt-5 max-w-md text-sm leading-relaxed text-cream/70">
              Say it once. Genie reads the craving, checks your diet, allergens, budget and delivery time, and finds the
              dish. Nothing is ordered until you say yes.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] uppercase tracking-[0.16em] text-cream/45">
            <span>English · हिंदी · Hinglish</span>
            <span aria-hidden>·</span>
            <span>Demo experience · orders are simulated</span>
          </div>
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-10 inline-block lg:hidden" aria-label="Twiggy home">
            <span className="font-editorial text-[26px] tracking-tight text-cream">twiggy</span>
            <span className="ml-1.5 align-middle text-[9px] font-medium uppercase tracking-[0.24em] text-accent">Genie</span>
          </Link>

          <p className="tg-eyebrow">{mode === "login" ? "Back for seconds?" : "New around here?"}</p>
          <h1 className="mt-3 font-editorial text-4xl leading-tight text-cream sm:text-5xl">
            {mode === "login" ? (
              <>
                Your table is <em className="text-accent">ready.</em>
              </>
            ) : (
              <>
                Make Genie <em className="text-accent">yours.</em>
              </>
            )}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-strong">
            {mode === "login"
              ? "Sign in and pick up where your last craving left off — cart, live orders and your usual, all remembered."
              : "Set your diet, allergens and budget once. Genie treats them as hard rules for every search and every order."}
          </p>
          {mode === "login" ? (
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-border bg-elevated px-3 py-1.5 text-[11px] text-muted-strong lg:hidden">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
              Crave it. Say it. Genie gets it.
            </p>
          ) : null}

          <form onSubmit={onSubmit} className="mt-8 space-y-4" noValidate>
            {mode === "signup" ? (
              <div>
                <label htmlFor="name" className="mb-1.5 block text-xs font-medium text-muted-strong">
                  Full name
                </label>
                <input
                  id="name"
                  name="name"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="tg-input"
                  placeholder="Aarav Sharma"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Email
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="tg-input"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Password
              </label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "signup" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="tg-input"
                placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
              />
            </div>

            {mode === "signup" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="city" className="mb-1.5 block text-xs font-medium text-muted-strong">
                      Delivery city
                    </label>
                    <select
                      id="city"
                      name="city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="tg-input"
                    >
                      {CITY_LIST.map((c) => (
                        <option key={c} value={c} className="bg-elevated">
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="budget" className="mb-1.5 block text-xs font-medium text-muted-strong">
                      Per-order budget (₹)
                    </label>
                    <input
                      id="budget"
                      name="budget"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100000}
                      required
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                      className="tg-input"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="address" className="mb-1.5 block text-xs font-medium text-muted-strong">
                    Delivery address
                  </label>
                  <input
                    id="address"
                    name="address"
                    autoComplete="street-address"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="tg-input"
                    placeholder="Flat, street, area"
                  />
                  <p className="mt-1.5 text-[11px] text-muted">Used to estimate delivery time and range.</p>
                </div>

                <fieldset>
                  <legend className="mb-1.5 text-xs font-medium text-muted-strong">Diet</legend>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Diet">
                    {DIETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={diet === d}
                        onClick={() => setDiet(d)}
                        className={cn(
                          "rounded-sm border px-3 py-2 text-left text-xs transition-colors",
                          diet === d
                            ? "border-accent bg-accent/10 text-cream"
                            : "border-border text-muted-strong hover:border-border-strong hover:text-cream",
                        )}
                      >
                        {DIET_LABELS[d]}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{DIET_DESCRIPTIONS[diet]}</p>
                </fieldset>

                <fieldset>
                  <legend className="mb-1.5 text-xs font-medium text-muted-strong">
                    Allergens to avoid <span className="font-normal text-muted">(optional)</span>
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {ALLERGEN_OPTIONS.map((a) => {
                      const active = allergens.includes(a.value);
                      return (
                        <button
                          key={a.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleAllergen(a.value)}
                          className={cn(
                            "rounded-full border px-3 py-1.5 text-xs transition-colors",
                            active
                              ? "border-accent bg-accent/15 text-accent"
                              : "border-border text-muted-strong hover:border-border-strong hover:text-cream",
                          )}
                        >
                          {a.label}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              </>
            ) : null}

            {error ? (
              <InlineNote tone="danger" className="!py-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span role="alert">{error}</span>
              </InlineNote>
            ) : null}

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting
                ? mode === "login"
                  ? "Opening the door…"
                  : "Setting your table…"
                : mode === "login"
                  ? "Enter Genie"
                  : "Create profile & meet Genie"}
              {!submitting ? <ArrowRight className="h-4 w-4" aria-hidden /> : null}
            </Button>
          </form>

          <p className="mt-6 text-center text-xs text-muted">
            {mode === "login" ? (
              <>
                First time at Twiggy?{" "}
                <Link href="/signup" className="tg-link">
                  Pull up a chair
                </Link>
              </>
            ) : (
              <>
                Already have a seat?{" "}
                <Link href="/login" className="tg-link">
                  Back to your table
                </Link>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
