"use client";

import * as React from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  BadgeIndianRupee,
  Ban,
  ScanSearch,
  ShieldCheck,
  Star,
} from "lucide-react";
import type { FeaturedRestaurant } from "@/lib/types";
import { CUISINE_LIST, priceTier } from "@/lib/utils";
import { FoodImage } from "@/components/ui";

const CUISINE_BLURBS: Record<string, string> = {
  "South Indian": "Crisp dosas, pillowy idlis and coconut-forward chutneys from the coast.",
  "North Indian": "Slow-simmered gravies, tandoor smoke and buttery breads.",
  Biryani: "Long-grain rice, saffron, fried onions — layered and sealed.",
  Chinese: "Wok-tossed Indo-Chinese classics with heat you can dial in.",
  "Street Food": "Chaat, pav and handheld bites built for the stroll.",
  Seafood: "Coastal catches, pepper-forward masalas and tangy curries.",
  Desserts: "Mithai, halwa and cool, creamy finishes.",
  Healthy: "Grain bowls, grills and lighter plates that still satisfy.",
};

const STEPS = [
  {
    n: "01",
    title: "Tell Genie what you crave",
    body: "A mood, a budget, a time limit, a cuisine. Type it the way you would say it out loud.",
  },
  {
    n: "02",
    title: "Genie checks every rule",
    body: "Diet, allergens, open kitchens, delivery time and budget are verified before a dish is shown or added.",
  },
  {
    n: "03",
    title: "You confirm. We place it.",
    body: "A full preview comes first. Nothing is ordered until you explicitly confirm — every confirmation is single-use.",
  },
];

const SAFETY = [
  {
    icon: ShieldCheck,
    title: "Diet, locked to your profile",
    body: "Vegetarian, Jain, eggetarian or non-vegetarian — enforced on every dish we show, add, preview and place.",
  },
  {
    icon: Ban,
    title: "Allergens, never guessed",
    body: "We show what dishes contain and never promise a dish is free of an allergen we cannot verify.",
  },
  {
    icon: BadgeIndianRupee,
    title: "Budget with the fees included",
    body: "Delivery fee and taxes count. Going over is your call, never a quiet surprise.",
  },
  {
    icon: ScanSearch,
    title: "Your confirmation, once",
    body: "Previews expire, bind to your cart and profile, and cannot be replayed or reused. High-value orders need a separate nod.",
  },
];

export function Landing({ featured }: { featured: FeaturedRestaurant[] }) {
  const reduce = useReducedMotion();
  const [cuisine, setCuisine] = React.useState<string>(CUISINE_LIST[0]);

  const rise = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 18 },
          whileInView: { opacity: 1, y: 0 },
          viewport: { once: true, margin: "-80px" },
          transition: { duration: 0.65, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  return (
    <div className="tg-app bg-bg">
      {/* Header */}
      <header className="absolute inset-x-0 top-0 z-30">
        <div className="mx-auto flex h-20 w-full max-w-content items-center justify-between px-5 md:px-8 lg:px-12">
          <Link href="/" aria-label="Twiggy home">
            <span className="font-editorial text-[26px] text-cream">twiggy</span>
            <span className="ml-1.5 align-middle text-xs font-medium text-accent">Genie</span>
          </Link>
          <nav className="hidden items-center gap-7 text-[13px] text-cream/75 md:flex" aria-label="Landing navigation">
            <a href="#how" className="transition-colors hover:text-cream">
              How it works
            </a>
            <a href="#kitchens" className="transition-colors hover:text-cream">
              Featured kitchens
            </a>
            <a href="#safety" className="transition-colors hover:text-cream">
              Safety
            </a>
          </nav>
          <div className="flex items-center gap-2.5">
            <Link href="/login" className="rounded-sm px-3.5 py-2 text-[13px] text-cream/85 transition-colors hover:text-cream">
              Sign in
            </Link>
            <Link href="/genie" className="tg-btn tg-btn-primary !py-2.5 text-[13px]">
              Ask Genie
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative flex min-h-[92svh] items-end overflow-hidden pt-28">
        <div className="absolute inset-0" aria-hidden>
          <img
            src="/images/hero.jpg"
            alt=""
            className="h-full w-full object-cover object-[70%_center]"
            fetchPriority="high"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/85 to-bg/20" />
          <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-bg/60" />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-content px-5 pb-16 pt-16 md:px-8 md:pb-24 lg:px-12">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
            className="max-w-2xl"
          >
            <p className="tg-eyebrow text-cream/70">Twiggy Genie · food ordering for India</p>
            <h1 className="mt-6 font-editorial text-[clamp(3rem,9vw,6.5rem)] font-medium leading-[0.95] tracking-[-0.02em] text-cream">
              Cravings,
              <br />
              <span className="text-accent">understood</span>
            </h1>
            <p className="mt-7 max-w-xl text-[15px] leading-relaxed text-cream/75 sm:text-base">
              Tell Genie what you feel like eating. It searches India&apos;s best kitchens, checks your diet,
              allergens, delivery time and budget, and builds your order. You confirm every step.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/genie" className="tg-btn tg-btn-primary tg-btn-lg">
                Ask Genie
              </Link>
              <Link href="/order" className="tg-btn tg-btn-secondary tg-btn-lg">
                Explore restaurants
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <p className="mt-8 flex flex-wrap gap-x-4 gap-y-1 text-xs text-cream/60">
              <span>Diet-safe</span>
              <span aria-hidden>·</span>
              <span>Allergen-aware</span>
              <span aria-hidden>·</span>
              <span>Budget-aware</span>
              <span aria-hidden>·</span>
              <span>You confirm every order</span>
            </p>
          </motion.div>
        </div>
      </section>

      {/* Marquee strip */}
      <div className="border-y border-border bg-elevated/60">
        <div className="mx-auto flex w-full max-w-content flex-wrap items-center justify-between gap-x-8 gap-y-2 px-5 py-4 text-xs text-muted-strong md:px-8 lg:px-12">
          <span>120 kitchens across India</span>
          <span className="hidden h-1 w-1 rounded-full bg-accent sm:block" aria-hidden />
          <span>6 cities</span>
          <span className="hidden h-1 w-1 rounded-full bg-accent sm:block" aria-hidden />
          <span>3,000 dishes, safety-checked</span>
          <span className="hidden h-1 w-1 rounded-full bg-accent sm:block" aria-hidden />
          <span>Simulated demo orders</span>
        </div>
      </div>

      {/* How it works */}
      <section id="how" className="mx-auto w-full max-w-content px-5 py-20 md:px-8 md:py-28 lg:px-12">
        <motion.div {...rise(0)} className="max-w-2xl">
          <p className="tg-eyebrow">The Genie difference</p>
          <h2 className="mt-4 font-editorial text-4xl leading-tight text-cream sm:text-5xl">
            A concierge that listens, then checks everything
          </h2>
        </motion.div>
        <div className="mt-12 grid gap-px overflow-hidden rounded-panel border border-border bg-border md:grid-cols-3">
          {STEPS.map((step, i) => (
            <motion.div key={step.n} {...rise(i * 0.08)} className="bg-elevated p-7 sm:p-9">
              <span className="font-editorial text-3xl tabular-nums text-accent">{step.n}</span>
              <h3 className="mt-5 font-editorial text-2xl text-cream">{step.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-strong">{step.body}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Featured kitchens */}
      <section id="kitchens" className="border-t border-border bg-elevated/40">
        <div className="mx-auto w-full max-w-content px-5 py-20 md:px-8 lg:px-12">
          <motion.div {...rise(0)} className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="tg-eyebrow">Featured kitchens</p>
              <h2 className="mt-3 font-editorial text-4xl text-cream sm:text-5xl">Where we&apos;re eating this week.</h2>
            </div>
            <Link href="/order" className="tg-link inline-flex items-center gap-1.5 text-sm">
              See every restaurant <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </motion.div>

          {featured.length > 0 ? (
            <div className="mt-10 grid gap-x-5 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
              {featured.slice(0, 6).map((r, i) => (
                <motion.article key={r.restaurantId} {...rise(i * 0.05)}>
                  <Link href={`/restaurants/${r.restaurantId}`} className="group block">
                    <div className="relative overflow-hidden rounded-lg border border-border">
                      <FoodImage
                        src={r.imageUrl}
                        alt={`${r.name} — ${r.cuisines.join(", ")}`}
                        className="aspect-[4/3] w-full"
                      />
                      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/70 to-transparent" aria-hidden />
                      <span className="absolute left-3 top-3 rounded-md border border-cream/20 bg-black/45 px-2.5 py-1 text-[11px] text-cream backdrop-blur">
                        {r.city}
                      </span>
                      <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-md bg-black/55 px-2 py-1 text-[11px] text-cream backdrop-blur">
                        <Star className="h-3 w-3 fill-accent text-accent" aria-hidden />
                        {r.rating.toFixed(1)}
                      </span>
                    </div>
                    <div className="mt-3.5 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="font-editorial text-xl text-cream transition-colors group-hover:text-accent">{r.name}</h3>
                        <p className="mt-0.5 text-xs text-muted-strong">
                          {r.cuisines.join(" · ")} <span className="text-muted">· {priceTier(r.priceTier)}</span>
                        </p>
                      </div>
                      <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted" aria-hidden />
                    </div>
                  </Link>
                </motion.article>
              ))}
            </div>
          ) : (
            <p className="mt-8 text-sm text-muted">Kitchens are resting right now. Check back in a moment.</p>
          )}
        </div>
      </section>

      {/* Cuisines editorial tabs */}
      <section className="mx-auto w-full max-w-content px-5 py-20 md:px-8 md:py-28 lg:px-12">
        <motion.div {...rise(0)} className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
          <div>
            <p className="tg-eyebrow">Explore by craving</p>
            <h2 className="mt-4 font-editorial text-4xl leading-tight text-cream sm:text-5xl">
              Browse by cuisine
            </h2>
            <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-2" role="tablist" aria-label="Cuisines">
              {CUISINE_LIST.map((c, i) => {
                const active = cuisine === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCuisine(c)}
                    className={`flex items-baseline gap-3 border-b border-border py-3.5 text-left transition-colors ${
                      active ? "text-cream" : "text-muted hover:text-cream/85"
                    }`}
                  >
                    <span className="w-6 shrink-0 text-xs tabular-nums text-muted">{i + 1}</span>
                    <span className={`font-editorial text-lg ${active ? "text-accent" : ""}`}>{c}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="relative flex min-h-[300px] flex-col justify-between overflow-hidden rounded-panel border border-border bg-elevated p-8 sm:p-10">
            <div>
              <p className="tg-eyebrow">Now showing</p>
              <h3 className="mt-5 font-editorial text-5xl leading-none text-cream sm:text-6xl">{cuisine}</h3>
              <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted-strong" aria-live="polite">
                {CUISINE_BLURBS[cuisine]}
              </p>
            </div>
            <Link
              href={`/order?cuisine=${encodeURIComponent(cuisine)}`}
              className="tg-link mt-10 inline-flex w-fit items-center gap-2 text-sm"
            >
              Explore {cuisine} kitchens <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
        </motion.div>
      </section>

      {/* Safety */}
      <section id="safety" className="border-t border-border bg-elevated/40">
        <div className="mx-auto w-full max-w-content px-5 py-20 md:px-8 md:py-28 lg:px-12">
          <motion.div {...rise(0)} className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
            <div>
              <p className="tg-eyebrow">Why you can relax</p>
              <h2 className="mt-4 font-editorial text-4xl leading-tight text-cream sm:text-5xl">
                An assistant should say no when it matters
              </h2>
              <p className="mt-5 max-w-md text-sm leading-relaxed text-muted-strong">
                Genie will not quietly relax a rule to make a sale. If nothing safe fits your request, it tells you
                and asks what to change. Safety is enforced by the commerce service itself — not just suggested in
                a prompt.
              </p>
              <Link href="/genie" className="tg-btn tg-btn-secondary mt-8">
                Try it with your profile
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <ul className="grid gap-px overflow-hidden rounded-panel border border-border bg-border sm:grid-cols-2">
              {SAFETY.map((item, i) => (
                <motion.li key={item.title} {...rise(i * 0.06)} className="bg-elevated p-6 sm:p-7">
                  <item.icon className="h-5 w-5 text-accent" aria-hidden />
                  <h3 className="mt-4 font-editorial text-xl text-cream">{item.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-muted-strong">{item.body}</p>
                </motion.li>
              ))}
            </ul>
          </motion.div>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="relative overflow-hidden border-t border-border">
        <div className="absolute inset-0" aria-hidden>
          <img src="/images/hero.jpg" alt="" className="h-full w-full object-cover object-[70%_center] opacity-40" />
          <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/90 to-bg/60" />
        </div>
        <div className="relative mx-auto flex w-full max-w-content flex-col items-start justify-between gap-8 px-5 py-20 md:flex-row md:items-end md:px-8 md:py-28 lg:px-12">
          <div className="max-w-xl">
            <p className="tg-eyebrow">Start an order</p>
            <h2 className="mt-4 font-editorial text-4xl leading-[1.02] text-cream sm:text-6xl">
              Tell Genie what you&apos;re craving
            </h2>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/genie" className="tg-btn tg-btn-primary tg-btn-lg">
              Ask Genie
            </Link>
            <Link href="/signup" className="tg-btn tg-btn-secondary tg-btn-lg">
              Create your profile
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-border bg-bg">
        <div className="mx-auto flex w-full max-w-content flex-col justify-between gap-4 px-5 py-8 text-[11px] text-muted sm:flex-row sm:items-center md:px-8 lg:px-12">
          <div>
            <span className="font-editorial text-lg text-cream">twiggy</span>
            <span className="ml-1.5 align-middle text-xs font-medium text-accent">Genie</span>
            <span className="ml-3">Food ordering with your rules.</span>
          </div>
          <p>Demo experience · No real orders are placed or delivered online.</p>
        </div>
      </footer>
    </div>
  );
}
