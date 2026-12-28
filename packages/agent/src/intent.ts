import type { DietType } from "@twiggy/domain";
import type { RecommendationItem } from "./types";

export interface ParsedConstraints {
  diet?: DietType;
  allergens: string[];
  maxTotalBudget?: number;
  maxEtaMinutes?: number;
  spiceLevel?: number;
  maxSpiceLevel?: number;
  cuisines: string[];
  quantity?: number;
  partySize?: number;
  query?: string;
  vague: boolean;
  hasAnyConstraint: boolean;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const ALLERGEN_MATCHERS: Array<{ key: string; pattern: string }> = [
  { key: "peanut", pattern: "peanuts?|groundnuts?|moongphali" },
  { key: "tree_nut", pattern: "tree\\s*nuts?|almonds?|cashews?|walnuts?|pistachios?|hazelnuts?" },
  { key: "dairy", pattern: "dairy|milk|lactose" },
  { key: "gluten", pattern: "gluten|wheat" },
  { key: "soy", pattern: "soy|soya" },
  { key: "egg", pattern: "eggs?" },
  { key: "shellfish", pattern: "shellfish|prawns?|shrimps?|crab|lobster" },
  { key: "sesame", pattern: "sesame" },
  { key: "fish", pattern: "fish" },
  { key: "mustard", pattern: "mustard" },
];

const CUISINE_ALIASES: Array<[RegExp, string]> = [
  [/\bsouth\s*indian\b/, "South Indian"],
  [/\bnorth\s*indian\b/, "North Indian"],
  [/\bchinese\b/, "Chinese"],
  [/\bbiryani\b/, "Biryani"],
  [/\bstreet\s*food\b/, "Street Food"],
  [/\bhealthy\b/, "Healthy"],
  [/\b(?:desserts?|sweets?)\b/, "Desserts"],
  [/\bseafood\b/, "Seafood"],
];

const QUERY_STOP_WORDS = new Set([
  "a", "an", "the", "i", "im", "i'm", "me", "my", "we", "us", "want", "would", "like",
  "need", "please", "order", "get", "find", "show", "recommend", "suggest", "something",
  "anything", "some", "for", "of", "and", "or", "with", "to", "it", "that", "this", "is",
  "am", "are", "at", "near", "nearby", "from", "whatever", "they", "you", "can", "could",
  "today", "now", "office", "lunch", "dinner", "breakfast", "snack", "meal", "light",
  "nice", "good", "best", "food", "spicy", "less", "mild", "extra", "very", "not", "too",
  "bring", "give", "have", "i'll", "ill", "take", "choose", "select", "yes", "ok", "okay",
  "again", "more", "also", "just", "only", "really", "bit", "little", "please",
]);

const ALLERGEN_PHRASE_RE = new RegExp(
  `\\b(?:no|without|avoid|free of|allergic to|allergy to|i'?m allergic to|i am allergic to)\\b[^,.]{0,24}\\b(?:${ALLERGEN_MATCHERS.map((m) => m.pattern).join("|")})\\b`,
  "g",
);

const ALLERGEN_FREE_RE = new RegExp(
  `\\b(?:${ALLERGEN_MATCHERS.map((m) => m.pattern).join("|")})[- ]free\\b`,
  "g",
);

const BUDGET_RE =
  /\b(?:under|below|less than|within|max(?:imum)?|up to|budget(?: is| of)?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})\b(?!\s*(?:min|mins|minutes|km))/;
const ETA_RE = /\b(?:arrives? in|within|in under|in)\s*(\d{1,3})\s*(?:min|mins|minutes)\b/;

function numberFromWord(word: string): number | null {
  const w = word.toLowerCase().trim();
  if (NUMBER_WORDS[w] !== undefined) return NUMBER_WORDS[w]!;
  const n = Number.parseInt(w, 10);
  return Number.isFinite(n) ? n : null;
}

export function extractIntentConstraints(text: string): ParsedConstraints {
  const raw = text.toLowerCase();
  const allergens: string[] = [];

  for (const matcher of ALLERGEN_MATCHERS) {
    const avoidRe = new RegExp(
      `\\b(?:no|without|avoid|free of|allergic to|allergy to|i'?m allergic to|i am allergic to)\\b[^,.]{0,24}\\b(?:${matcher.pattern})\\b`,
    );
    const freeRe = new RegExp(`\\b(?:${matcher.pattern})[- ]free\\b`);
    if (avoidRe.test(raw) || freeRe.test(raw)) allergens.push(matcher.key);
  }

  let diet: DietType | undefined;
  if (/\bjain\b/.test(raw)) diet = "jain";
  else if (/\beggetarian\b|\beggitarian\b/.test(raw)) diet = "eggetarian";
  else if (/\bnon[- ]?veg(?:etarian)?\b/.test(raw)) diet = "nonveg";
  else if (/\bvegetarian\b|\bveg only\b|\bpure veg\b|\bi am veg\b|\bi'?m veg\b|\bveg\b/.test(raw)) {
    diet = "veg";
  }

  const budgetMatch = raw.match(BUDGET_RE);
  const maxTotalBudget = budgetMatch ? Number.parseInt(budgetMatch[1]!, 10) : undefined;
  const etaMatch = raw.match(ETA_RE);
  const maxEtaMinutes = etaMatch ? Number.parseInt(etaMatch[1]!, 10) : undefined;

  let maxSpiceLevel: number | undefined;
  let spiceLevel: number | undefined;
  if (/\b(?:less spicy|mild|not too spicy|not spicy|low spice|milder)\b/.test(raw)) {
    maxSpiceLevel = /\bnot spicy\b/.test(raw) ? 1 : 2;
  } else if (/\b(?:extra spicy|very spicy|really spicy|fiery|super spicy)\b/.test(raw)) {
    spiceLevel = 4;
  } else if (/\bspicy\b/.test(raw)) {
    spiceLevel = 3;
  }

  const cuisines: string[] = [];
  for (const [re, name] of CUISINE_ALIASES) {
    if (re.test(raw) && !cuisines.includes(name)) cuisines.push(name);
  }

  // "for two" / "for 2" party size
  let partySize: number | undefined;
  const partyMatch = raw.match(/\bfor\s+(two|three|four|five|\d)\b/);
  if (partyMatch) {
    const n = numberFromWord(partyMatch[1]!);
    if (n && n >= 2 && n <= 20) partySize = n;
  }

  // Explicit quantity: "order 10 paneer biryanis", "get 2 dosa", "5 x ..."
  let quantity: number | undefined;
  const withoutBudgetEta = raw
    .replace(BUDGET_RE, " ")
    .replace(ETA_RE, " ");
  const qtyMatch =
    withoutBudgetEta.match(/\b(?:order|get|add|want|need|bring)\s+(\d{1,2})\b/) ??
    withoutBudgetEta.match(
      /\b(\d{1,2})\s+(?=(?:x\s+)?(?:paneer|chicken|mutton|veg|egg|biryani|dosa|idli|noodles?|rice|curry|thali|burger|pizza|upma|vada|manchurian|roti|naan|bowl|sandwich|pasta|rolls?|momos?|desserts?))/,
    );
  if (qtyMatch) {
    const n = Number.parseInt(qtyMatch[1]!, 10);
    if (n >= 1 && n <= 20) quantity = n;
  }

  // Build a dish/restaurant query from the remaining content words.
  let q = raw;
  q = q.replace(ALLERGEN_PHRASE_RE, " ");
  q = q.replace(ALLERGEN_FREE_RE, " ");
  q = q.replace(new RegExp(BUDGET_RE.source, "g"), " ");
  q = q.replace(new RegExp(ETA_RE.source, "g"), " ");
  q = q.replace(/\bfor\s+(two|three|four|five|\d)\b/g, " ");
  q = q.replace(/\b(?:order|get|add|want|need|bring)\s+\d{1,2}\b/g, " ");
  q = q.replace(/\b(?:jain|vegetarian|non[- ]?veg(?:etarian)?|nonveg|eggetarian|eggitarian|pure veg|veg only)\b/g, " ");
  q = q.replace(/\b(?:not too spicy|not spicy|less spicy|mild|milder|extra spicy|very spicy|really spicy|fiery|super spicy|spicy|low spice)\b/g, " ");
  q = q.replace(/[^a-z0-9\s]/g, " ");
  const tokens = q
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !QUERY_STOP_WORDS.has(tok));
  const query = tokens.length > 0 ? tokens.join(" ") : undefined;

  const hasAnyConstraint =
    Boolean(diet) ||
    allergens.length > 0 ||
    maxTotalBudget !== undefined ||
    maxEtaMinutes !== undefined ||
    spiceLevel !== undefined ||
    maxSpiceLevel !== undefined ||
    cuisines.length > 0 ||
    Boolean(query) ||
    quantity !== undefined ||
    partySize !== undefined;

  const vague = !hasAnyConstraint;

  return {
    diet,
    allergens,
    maxTotalBudget,
    maxEtaMinutes,
    spiceLevel,
    maxSpiceLevel,
    cuisines,
    quantity,
    partySize,
    query,
    vague,
    hasAnyConstraint,
  };
}

// ---------------------------------------------------------------------------
// Affirmation / approval classification
// ---------------------------------------------------------------------------

export function isNegative(text: string): boolean {
  return /\b(no|nope|nah|not now|not yet|don'?t|do not|stop|wait|hold on|never ?mind|nahi|nahin|nai|mat karo|mat kijiye|ruko|rehne do|chhodo)\b/i.test(
    text,
  );
}

/**
 * Semantic confirmation for a pending preview or question.
 * Once Genie has shown the order preview and asked one direct yes/no question,
 * ordinary spoken approvals ("yes", "ok", "sure", "looks good", "theek hai",
 * "haan", "order kar do") all mean the same thing. Utterances that ask to edit
 * or add something are never treated as placement confirmation.
 */
export function isExplicitPlacementAffirmative(text: string): boolean {
  const t = text
    .toLowerCase()
    .replace(/[.!?,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return false;
  if (
    /\b(no|nope|nah|not now|not yet|don'?t|do not|stop|wait|hold on|never ?mind|nahi|nahin|nai|mat karo|mat kijiye|ruko|rehne do|chhodo|cancel)\b/.test(
      t,
    )
  ) {
    return false;
  }
  if (
    /\b(add|another|more|extra|also|plus|change|swap|replace|remove|instead|make it|update|edit|except|without|different|other)\b/.test(
      t,
    )
  ) {
    return false;
  }
  return /\b(yes|yeah|yep|yup|sure|ok|okay|alright|fine|cool|great|nice|perfect|sounds good|sounds great|sounds perfect|looks good|looks great|that works|works for me|go ahead|do it|done|let s do it|lets do it|place|confirm|checkout|order it|proceed|haan|haa|han|ha|ji|bilkul|theek hai|thik hai|chal|chalo|kar do|kardo|kar de|kar dijiye|kijiye|bhej do|bhejdo|bhijwa do|mangwa do|la do|le aao|take it|acknowledge|accept)\b/.test(
    t,
  );
}

/**
 * The user is asking Genie to actually order, not merely browse ideas.
 * Used by the deterministic engine to pick the best safe match, build the
 * preview and ask exactly one confirmation.
 */
export function isDirectOrderRequest(text: string): boolean {
  const t = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return false;
  if (/\b(show|recommend|suggest|options?|ideas?|suggestions?|what should|what can|kya khaun|kya khaon|kya lu|kya loon)\b/.test(t)) {
    return false;
  }
  return /\b(order|checkout|buy|deliver|mangwa\w*|mangwana|bhej\w*|bhijwa\w*|la do|le aao|get me|give me|i want|i d like|i would like|craving|crave|need|i ll have|i will have|ill have)\b/.test(
    t,
  );
}

export function isApprovalOnly(text: string): boolean {
  return /^(looks? good|looks? great|sounds? good|that works|nice|fine|okay|ok|perfect|great)[.! ]*$/i.test(
    text.trim(),
  );
}

export function isHighValueAckPhrase(text: string): boolean {
  return (
    /\b(acknowledge|accept|understand|agree)\b[^.]{0,40}\b(high[- ]value|above|order|total|₹|rs|rupees|\d{4})\b/i.test(
      text,
    ) || /\bhigh[- ]value\b/i.test(text)
  );
}

export function isExplicitBudgetOverrideConsent(text: string): boolean {
  return (
    /\b(proceed anyway|override( my)? budget|increase( my)? budget|go over( my)? budget|exceed( my)? budget|budget override|over[- ]budget)\b/i.test(
      text,
    ) || /\byes\b[^.]{0,30}\b(anyway|proceed|override|go ahead)\b/i.test(text)
  );
}

export function parseQuantityChange(text: string): number | null {
  const raw = text.toLowerCase();
  const m =
    raw.match(
      /\b(?:make it|make (?:the |that )?(?:quantity |order )?(?:to )?|set (?:the )?(?:quantity |order )?(?:to )?|change (?:the )?(?:quantity |order )?(?:to )?|make(?: the)? .{0,30}?)\s*(two|three|four|five|six|seven|eight|nine|ten|one|\d{1,2})\b/,
    ) ?? null;
  if (!m) return null;
  if (!/\bmake it\b|\b(?:set|change|make)\b.*\b(?:quantity|order|to|two|three|four|five|six|seven|eight|nine|ten)\b/.test(raw)) {
    return null;
  }
  const n = numberFromWord(m[1]!);
  if (n === null || n < 1 || n > 20) return null;
  return n;
}

export function isUsualRequest(text: string): boolean {
  const raw = text.toLowerCase().trim();
  if (/\b(something|anything)\b/.test(raw)) return false;
  return (
    /\b(my|the|same) usual\b/.test(raw) ||
    /\bmera (usual|wahi|same)|\bwahi (order|dish)|\bphir se wahi|\busual (order|from)\b/.test(raw) ||
    /\b(repeat|reorder|order again|same as last time|my last order|last order again|order (?:it|that|the same) again)\b/.test(raw) ||
    /\b(previous|past|last) order\b/.test(raw)
  );
}

export function isSwapRequest(text: string): boolean {
  const raw = text.toLowerCase();
  return /\b(swap|replace)\b/.test(raw) || (/\bactually\b/.test(raw) && /\b(less spicy|milder|different|something else|another|change)\b/.test(raw));
}

export function wantsLessSpicy(text: string): boolean {
  return /\b(less spicy|milder|less heat|lower spice|not as spicy)\b/i.test(text);
}

export function isTrackRequest(text: string): boolean {
  return /\b(track|where(?:'s| is) (?:my|the) order|order status|status of (?:my|the) order|where is it)\b/i.test(
    text,
  );
}

export function isCancelRequest(text: string): boolean {
  return /\bcancel\b/i.test(text) && !/\bcancel that\b/i.test(text);
}

export function isPreviewRequest(text: string): boolean {
  return /\b(preview|review(?: my)? order|checkout|show (?:me )?(?:the )?preview|what(?:'s| is) the total)\b/i.test(
    text,
  );
}

export function isViewCartRequest(text: string): boolean {
  return /\b(view|show|see|open)(?: my)? cart\b|\bwhat(?:'s| is) in my cart\b|\bmy cart\b/i.test(text);
}

export function extractOrderNumber(text: string): string | undefined {
  const m = text.match(/\b(TG-[A-Z0-9-]{4,})\b/i);
  return m ? m[1]!.toUpperCase() : undefined;
}

export function isVagueRequest(text: string): boolean {
  return /^(something|anything|whatever|surprise me|anything works|something nice|food|hungry|i'?m hungry|something good)[.! ]*$/i.test(
    text.trim(),
  );
}

export function hasOrderIntentVerb(text: string): boolean {
  return /\b(order|find|show|recommend|suggest|want|need|craving|get me|looking for|hungry|eat|food|dinner|lunch|breakfast|snack|dessert|spicy|curry|biryani|dosa|rice|noodles?|paneer|chicken|idli|vada|upma|thali|pizza|burger|bowl|meal)\b/i.test(
    text,
  );
}

// ---------------------------------------------------------------------------
// Recommendation selection
// ---------------------------------------------------------------------------

const SELECTION_STOP = new Set([
  "add", "please", "the", "one", "looks", "look", "good", "that", "this", "it", "i'll", "ill",
  "take", "me", "choose", "select", "order", "get", "want", "have", "go", "with", "for", "a",
  "an", "and", "yes", "okay", "ok", "sure", "first", "second", "third", "option", "number",
  "i", "i'd", "id", "like", "let's", "lets", "do", "great", "sounds", "my", "cart", "goes",
]);

function tokenizeForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !SELECTION_STOP.has(w));
}

export type SelectionResult =
  | { kind: "selected"; dishId: string }
  | { kind: "ambiguous" }
  | { kind: "none" };

export function matchRecommendation(
  text: string,
  recs: RecommendationItem[],
): SelectionResult {
  if (recs.length === 0) return { kind: "none" };
  const raw = text.toLowerCase();

  const ordinalPatterns: Array<[RegExp, number]> = [
    [/\b(first|1st|option 1|number 1|no\.? 1)\b/, 0],
    [/\b(second|2nd|option 2|number 2|no\.? 2)\b/, 1],
    [/\b(third|3rd|option 3|number 3|no\.? 3)\b/, 2],
    [/\b(fourth|4th|option 4|number 4|no\.? 4)\b/, 3],
    [/\b(fifth|5th|option 5|number 5|no\.? 5)\b/, 4],
  ];
  for (const [re, idx] of ordinalPatterns) {
    if (re.test(raw)) {
      if (idx < recs.length) return { kind: "selected", dishId: recs[idx]!.dishId };
      return { kind: "ambiguous" };
    }
  }

  const tokens = tokenizeForMatch(text);
  if (tokens.length === 0) {
    if (recs.length === 1 && /\b(that one|this one|it|yes|add it|the one)\b/i.test(raw)) {
      return { kind: "selected", dishId: recs[0]!.dishId };
    }
    return { kind: "none" };
  }

  const scored = recs.map((rec) => {
    const nameTokens = rec.name.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    const score = nameTokens.reduce((acc, nt) => {
      return acc + (tokens.some((tok) => nt === tok || (tok.length >= 3 && (nt.includes(tok) || tok.includes(nt)))) ? 1 : 0);
    }, 0);
    return { rec, score };
  });
  const bestScore = Math.max(...scored.map((s) => s.score));
  if (bestScore === 0) {
    const selectionVerb = /\b(add|take|choose|select|i'll have|ill have|give me|get me|that one|this one)\b/i.test(
      raw,
    );
    if (selectionVerb && recs.length === 1) return { kind: "selected", dishId: recs[0]!.dishId };
    return { kind: "none" };
  }
  const winners = scored.filter((s) => s.score === bestScore);
  if (winners.length > 1) {
    // Prefer exact dish-name token matches when one name contains all tokens.
    const exact = winners.filter((w) => {
      const nt = w.rec.name.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/);
      return tokens.every((tok) => nt.some((n) => n === tok || n.includes(tok) || tok.includes(n)));
    });
    if (exact.length === 1) return { kind: "selected", dishId: exact[0]!.rec.dishId };
    return { kind: "ambiguous" };
  }
  return { kind: "selected", dishId: winners[0]!.rec.dishId };
}

export function extractSwapTargetTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 1 &&
        !new Set([
          "swap", "replace", "change", "actually", "the", "that", "this", "for", "with",
          "something", "less", "spicy", "milder", "another", "different", "else", "please",
          "item", "dish", "one", "my", "cart", "can", "you", "i", "want", "to", "a", "an",
          "and", "it", "of", "make", "cheaper", "better", "healthier", "else",
        ]).has(w),
    );
}
