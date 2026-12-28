"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react";
import type { ProfileOutput } from "@twiggy/contracts";
import { api, apiMessage } from "@/lib/client";
import {
  ALLERGEN_OPTIONS,
  CITY_LIST,
  cn,
  DIET_DESCRIPTIONS,
  DIET_LABELS,
  inr,
} from "@/lib/utils";
import { Button, InlineNote } from "@/components/ui";

const DIETS = ["veg", "nonveg", "jain", "eggetarian"] as const;

export function ProfileForm({ initialProfile }: { initialProfile: ProfileOutput }) {
  const router = useRouter();
  const [profile, setProfile] = React.useState(initialProfile);
  const [name, setName] = React.useState(initialProfile.name);
  const [phone, setPhone] = React.useState(initialProfile.phone ?? "");
  const [city, setCity] = React.useState(initialProfile.city);
  const [address, setAddress] = React.useState(initialProfile.address);
  const [diet, setDiet] = React.useState<(typeof DIETS)[number]>(
    (DIETS as readonly string[]).includes(initialProfile.diet) ? (initialProfile.diet as (typeof DIETS)[number]) : "veg",
  );
  const [allergens, setAllergens] = React.useState<string[]>(initialProfile.allergens);
  const [budget, setBudget] = React.useState(String(initialProfile.budget));
  const [spice, setSpice] = React.useState(initialProfile.preferredSpiceLevel === null ? "" : String(initialProfile.preferredSpiceLevel));
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  function toggleAllergen(value: string) {
    setAllergens((prev) => (prev.includes(value) ? prev.filter((a) => a !== value) : [...prev, value]));
    setSaved(false);
  }

  function dirty(value: string) {
    setSaved(false);
    return value;
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const budgetNumber = Number(budget);
    if (!Number.isFinite(budgetNumber) || budgetNumber <= 0) {
      setError("Enter a budget above ₹0.");
      return;
    }
    if (address.trim().length < 3) {
      setError("Enter your delivery address.");
      return;
    }
    setSaving(true);
    try {
      const updated = await api<ProfileOutput>("/profile", {
        method: "PATCH",
        body: {
          name: name.trim(),
          phone: phone.trim() ? phone.trim() : null,
          city,
          address: address.trim(),
          diet,
          allergens,
          budget: budgetNumber,
          preferredSpiceLevel: spice === "" ? null : Number(spice),
        },
      });
      setProfile(updated);
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-content px-5 py-10 md:px-8 md:py-14 lg:px-12">
      <div className="max-w-2xl">
        <p className="tg-eyebrow">Your profile</p>
        <h1 className="mt-3 font-editorial text-4xl leading-[1.05] text-cream sm:text-5xl">
          Your rules, remembered
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-strong">
          Genie treats these as hard rules on every search, cart edit, preview and order. Saving changes invalidates any
          open order preview so nothing is placed with stale details.
        </p>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <form onSubmit={onSubmit} className="tg-card space-y-5 p-5 sm:p-7" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-name" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Full name
              </label>
              <input
                id="profile-name"
                value={name}
                onChange={(e) => setName(dirty(e.target.value))}
                className="tg-input"
                autoComplete="name"
                required
              />
            </div>
            <div>
              <label htmlFor="profile-phone" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Phone <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="profile-phone"
                value={phone}
                onChange={(e) => setPhone(dirty(e.target.value))}
                className="tg-input"
                autoComplete="tel"
                inputMode="tel"
                placeholder="+91 98…"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="profile-city" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Delivery city
              </label>
              <select
                id="profile-city"
                value={city}
                onChange={(e) => setCity(dirty(e.target.value))}
                className="tg-input"
              >
                {Array.from(new Set([...CITY_LIST, city])).map((c) => (
                  <option key={c} value={c} className="bg-elevated">
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="profile-budget" className="mb-1.5 block text-xs font-medium text-muted-strong">
                Per-order budget (₹)
              </label>
              <input
                id="profile-budget"
                type="number"
                inputMode="numeric"
                min={1}
                max={100000}
                value={budget}
                onChange={(e) => setBudget(dirty(e.target.value))}
                className="tg-input"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-address" className="mb-1.5 block text-xs font-medium text-muted-strong">
              Delivery address
            </label>
            <input
              id="profile-address"
              value={address}
              onChange={(e) => setAddress(dirty(e.target.value))}
              className="tg-input"
              autoComplete="street-address"
              required
            />
            <p className="mt-1.5 text-[11px] text-muted">
              Used to estimate delivery distance and ETA. Changing city recentres your delivery location.
            </p>
          </div>

          <fieldset>
            <legend className="mb-2 text-xs font-medium text-muted-strong">Diet</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Diet">
              {DIETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={diet === d}
                  onClick={() => {
                    setDiet(d);
                    setSaved(false);
                  }}
                  className={cn(
                    "rounded-sm border px-3 py-2.5 text-xs transition-colors",
                    diet === d
                      ? "border-accent bg-accent/10 text-cream"
                      : "border-border text-muted-strong hover:border-border-strong hover:text-cream",
                  )}
                >
                  {DIET_LABELS[d]}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted">{DIET_DESCRIPTIONS[diet]}</p>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-medium text-muted-strong">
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
                      "rounded-full border px-3.5 py-1.5 text-xs transition-colors",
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
            <p className="mt-2 text-[11px] leading-relaxed text-muted">
              We hide dishes that list these allergens. We never guarantee a kitchen is allergen-free — tell the
              restaurant directly for severe allergies.
            </p>
          </fieldset>

          <div className="max-w-xs">
            <label htmlFor="profile-spice" className="mb-1.5 block text-xs font-medium text-muted-strong">
              Preferred spice level <span className="font-normal text-muted">(optional)</span>
            </label>
            <select
              id="profile-spice"
              value={spice}
              onChange={(e) => setSpice(dirty(e.target.value))}
              className="tg-input"
            >
              <option value="">No preference</option>
              <option value="0">Not spicy</option>
              <option value="1">Mild</option>
              <option value="2">Medium</option>
              <option value="3">Spicy</option>
              <option value="4">Very spicy</option>
              <option value="5">Fiery</option>
            </select>
          </div>

          {error ? (
            <InlineNote tone="danger">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span role="alert">{error}</span>
            </InlineNote>
          ) : null}
          {saved ? (
            <InlineNote tone="success">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span role="status">Profile saved. Open order previews were refreshed.</span>
            </InlineNote>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" size="lg" disabled={saving}>
              {saving ? "Saving…" : "Save profile"}
            </Button>
            <p className="text-[11px] text-muted">Changes apply to the next Genie request.</p>
          </div>
        </form>

        {/* Current rules */}
        <aside className="space-y-4">
          <div className="tg-card p-5 sm:p-6">
            <p className="tg-eyebrow flex items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-success" aria-hidden />
              Active safety rules
            </p>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <dt className="text-muted">Diet</dt>
                <dd className="text-right text-cream">{DIET_LABELS[profile.diet] ?? profile.diet}</dd>
              </div>
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <dt className="text-muted">Avoiding</dt>
                <dd className="max-w-[60%] text-right text-cream">
                  {profile.allergens.length > 0
                    ? profile.allergens.map((a) => ALLERGEN_OPTIONS.find((o) => o.value === a)?.label ?? a).join(", ")
                    : "No allergens set"}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <dt className="text-muted">Default budget</dt>
                <dd className="text-right text-cream">{inr(profile.budget)} per order</dd>
              </div>
              <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
                <dt className="text-muted">Delivery city</dt>
                <dd className="text-right text-cream">{profile.city}</dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="text-muted">Spice preference</dt>
                <dd className="text-right text-cream">
                  {profile.preferredSpiceLevel === null ? "No preference" : `${profile.preferredSpiceLevel} / 5`}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-panel border border-warning/30 bg-warning/[0.05] p-5 text-xs leading-relaxed text-muted-strong sm:p-6">
            <p className="font-editorial text-lg text-cream">How the rules are enforced</p>
            <ul className="mt-3 space-y-2">
              <li>· Search, menu, cart, preview and placement all re-check your diet and allergens on the server.</li>
              <li>· Going above your budget requires an explicit approval for that one order only.</li>
              <li>· Orders above ₹2,000 show a high-value warning in the final confirmation; Genie places them on a single yes.</li>
              <li>· Every confirmation ID is single-use and tied to this profile, your cart and the total.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
