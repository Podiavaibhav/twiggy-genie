#!/usr/bin/env node
/**
 * Builds packages/seed/data/dish-images.json — one relevant stock photo per
 * distinct dish item, sourced from Wikipedia lead images and Wikimedia Commons
 * search (CC-licensed, hotlink-friendly 960px thumbnails).
 *
 * Run: node scripts/fetch-dish-images.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "packages/seed/data/dish-images.json");
const UA = "TwiggyGenieDemo/1.0 (local demo; contact demo@example.com)";

/** canonical dish item -> Wikipedia title / Commons search query */
const DISHES = [
  { name: "Aloo Paratha", wiki: "Aloo paratha", query: "aloo paratha" },
  { name: "Bhel Puri", wiki: "Bhel puri", query: "bhel puri" },
  { name: "Butter Chicken", wiki: "Butter chicken", query: "butter chicken" },
  { name: "Chettinad Chicken", wiki: null, query: "chettinad chicken" },
  { name: "Chicken Kathi Roll", wiki: "Kathi roll", query: "chicken kathi roll" },
  { name: "Chilli Paneer", wiki: "Chilli paneer", query: "chilli paneer" },
  { name: "Chocolate Brownie", wiki: "Chocolate brownie", query: "chocolate brownie" },
  { name: "Chole Bhature", wiki: "Chole bhature", query: "chole bhature" },
  { name: "Crab Masala", wiki: null, query: "crab masala", fallbackQuery: "crab curry" },
  { name: "Dabeli", wiki: "Dabeli", query: "dabeli" },
  { name: "Dal Makhani", wiki: "Dal makhani", query: "dal makhani" },
  { name: "Egg Biryani", wiki: "Egg biryani", query: "egg biryani" },
  { name: "Egg Fried Rice", wiki: null, query: "egg fried rice", file: "File:Indian-Style_Egg_Fried_Rice.jpg" },
  { name: "Fish Fry", wiki: null, query: "fish fry", fallbackQuery: "fried fish", file: "File:Fish_fry_(Kerala_style).jpg" },
  { name: "Fruit Custard", wiki: null, query: "fruit custard" },
  { name: "Grilled Chicken Bowl", wiki: null, query: "grilled chicken bowl", fallbackQuery: "grilled chicken rice" },
  { name: "Gulab Jamun", wiki: null, query: "gulab jamun", file: "File:Gulab_Jamun-3052.jpg" },
  { name: "Hyderabadi Chicken Biryani", wiki: "Hyderabadi biryani", query: "hyderabadi chicken biryani" },
  { name: "Idli Sambar", wiki: "Idli", query: "idli sambar" },
  { name: "Jeera Rice", wiki: "Jeera rice", query: "jeera rice" },
  { name: "Kadai Paneer", wiki: "Kadai paneer", query: "kadai paneer" },
  { name: "Kung Pao Chicken", wiki: "Kung Pao chicken", query: "kung pao chicken" },
  { name: "Lemon Rice", wiki: "Lemon rice", query: "lemon rice" },
  { name: "Masala Dosa", wiki: "Masala dosa", query: "masala dosa" },
  { name: "Medu Vada", wiki: "Medu vada", query: "medu vada" },
  { name: "Millet Khichdi", wiki: "Khichdi", query: "millet khichdi", fallbackQuery: "khichdi" },
  { name: "Mutton Biryani", wiki: null, query: "mutton biryani" },
  { name: "Mysore Masala Dosa", wiki: null, query: "mysore masala dosa", file: "File:Mysore_Masala_Dosa.jpg" },
  { name: "Paneer Biryani", wiki: null, query: "paneer biryani", file: "File:Panner_Pulao.JPG" },
  { name: "Paneer Butter Masala", wiki: "Paneer butter masala", query: "paneer butter masala" },
  { name: "Paneer Tikka Salad", wiki: null, query: "paneer tikka salad", fallbackQuery: "paneer tikka", file: "File:Bawarchi_Paneer_Tikka.jpg" },
  { name: "Pani Puri", wiki: "Panipuri", query: "pani puri" },
  { name: "Pav Bhaji", wiki: null, query: "pav bhaji", file: "File:Homemade_Pav_Bhaji.jpg" },
  { name: "Peanut Chikki", wiki: "Chikki", query: "peanut chikki", fallbackQuery: "chikki" },
  { name: "Prawn Curry", wiki: "Prawn curry", query: "prawn curry" },
  { name: "Quinoa Salad", wiki: "Quinoa salad", query: "quinoa salad" },
  { name: "Rasmalai", wiki: "Ras malai", query: "rasmalai" },
  { name: "Rava Upma", wiki: "Upma", query: "rava upma" },
  { name: "Rogan Josh", wiki: "Rogan josh", query: "rogan josh" },
  { name: "Schezwan Fried Rice", wiki: null, query: "schezwan fried rice" },
  { name: "Sprouts Chaat", wiki: null, query: "sprouts chaat", fallbackQuery: "sprouts salad" },
  { name: "Vada Pav", wiki: "Vada pav", query: "vada pav" },
  { name: "Veg Dum Biryani", wiki: null, query: "veg dum biryani", fallbackQuery: "vegetable biryani" },
  { name: "Veg Hakka Noodles", wiki: "Hakka noodles", query: "hakka noodles" },
  { name: "Veg Manchurian", wiki: null, query: "veg manchurian", fallbackQuery: "manchurian", file: "File:Veg_manchurian_Balls.jpg" },
  { name: "Veg Thali", wiki: "Thali", query: "veg thali", fallbackQuery: "indian thali" },
  { name: "Veg Thali (Coastal)", wiki: null, query: "south indian thali", fallbackQuery: "south indian meals" },
];

const BAD_TITLE = /\b(logo|map|poster|menu|packaged|packet|canned|tin|ingredients?|raw|uncooked|diagram|chart|infographic|restaurant\s+interior|storefront|advertisement|stamp|coin)\b/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 4) {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (res.status === 429 || res.status >= 500) {
        await sleep(1200 * (i + 1));
        continue;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      await sleep(800 * (i + 1));
    }
  }
  return null;
}

function stripUtm(url) {
  return url.split("?")[0];
}

function thumb960(url) {
  const clean = stripUtm(url);
  // Already a thumbnail URL: just normalize its width.
  if (clean.includes("/wikipedia/commons/thumb/")) {
    return clean.replace(/\/(\d+)px-/, "/960px-");
  }
  // Original file URL -> build a 960px thumbnail on thumb.wikimedia.org
  // (upload.wikimedia.org originals reject non-browser clients).
  const m = clean.match(/^https:\/\/upload\.wikimedia\.org\/(wikipedia\/commons)\/([0-9a-f])\/([0-9a-f]{2})\/(.+)$/);
  if (m) {
    return `https://thumb.wikimedia.org/${m[1]}/thumb/${m[2]}/${m[3]}/${m[4]}/960px-${m[4]}`;
  }
  return clean;
}

function tokensOf(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !["with", "and", "the", "from", "food", "dish", "style", "served"].includes(t));
}

const usedUrls = new Set();

async function urlOk(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: controller.signal });
    clearTimeout(timer);
    const type = res.headers.get("content-type") ?? "";
    const ok = res.ok && type.startsWith("image/");
    await res.body?.cancel().catch(() => undefined);
    return ok;
  } catch {
    return false;
  }
}

async function getWikipediaImages(titles) {
  const map = new Map();
  if (titles.length === 0) return map;
  const url = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join("|"))}&prop=pageimages&piprop=thumbnail%7Cname&pithumbsize=1000&redirects=1&format=json&origin=*`;
  const json = await fetchJson(url);
  if (!json?.query) return map;
  const normalized = new Map((json.query.normalized ?? []).map((n) => [n.from, n.to]));
  const redirects = new Map((json.query.redirects ?? []).map((r) => [r.from, r.to]));
  const pages = Object.values(json.query.pages ?? {});
  const byTitle = new Map(pages.map((p) => [p.title, p]));
  for (const t of titles) {
    let cur = normalized.get(t) ?? t;
    if (redirects.has(cur)) cur = redirects.get(cur);
    const page = byTitle.get(cur) ?? pages.find((p) => p.title?.toLowerCase() === cur.toLowerCase());
    if (!page || page.missing !== undefined) continue;
    const src = page.thumbnail?.source;
    if (!src) continue;
    map.set(t, {
      url: thumb960(src),
      title: page.pageimage ? String(page.pageimage).replace(/_/g, " ") : page.title ?? t,
      pageTitle: page.title ?? t,
      pageUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent((page.title ?? t).replace(/ /g, "_"))}`,
    });
  }
  return map;
}

async function getFileThumb(fileTitle) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent(fileTitle)}&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=960&format=json`;
  const json = await fetchJson(url);
  const page = Object.values(json?.query?.pages ?? {})[0];
  const info = page?.imageinfo?.[0];
  if (!info?.url) return null;
  return {
    url: thumb960(info.url),
    title: fileTitle.replace(/^File:/, "").replace(/_/g, " "),
    pageUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(fileTitle.replace(/ /g, "_"))}`,
  };
}

async function commonsCandidates(query) {
  const url = `https://api.wikimedia.org/core/v1/commons/search/page?q=${encodeURIComponent(query)}&limit=12`;
  const json = await fetchJson(url);
  const qTokens = tokensOf(query);
  const out = [];
  for (const page of json?.pages ?? []) {
    const key = page.key ?? "";
    if (!/\.(jpe?g|png|webp)$/i.test(key)) continue;
    const title = page.title ?? key.replace(/^File:/, "");
    if (BAD_TITLE.test(title)) continue;
    const thumb = page.thumbnail?.url;
    if (!thumb) continue;
    const w = page.thumbnail?.width ?? 0;
    const h = page.thumbnail?.height ?? 0;
    const aspect = h > 0 ? w / h : 1;
    if (aspect < 0.75) continue;
    const tTokens = tokensOf(title.replace(/\.(jpe?g|png|webp)$/i, ""));
    const matched = qTokens.filter((t) => tTokens.some((w2) => w2 === t || w2.startsWith(t) || t.startsWith(w2)));
    const missing = qTokens.length - matched.length;
    let score = matched.length * 3 - missing * 1.5;
    if (aspect >= 1.05 && aspect <= 2.1) score += 2;
    if (aspect > 2.6) score -= 2;
    if (tTokens.length > qTokens.length + 4) score -= 1;
    if (/^File:/i.test(page.title ?? "")) score += 0;
    out.push({
      score,
      url: thumb960(thumb),
      title,
      pageUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(key.replace(/ /g, "_"))}`,
    });
  }
  out.sort((a, b) => b.score - a.score);
  return out;
}

function pickFromCommons(candidates, minScore = 1.5) {
  return candidates.filter((c) => c.score >= minScore && !usedUrls.has(c.url));
}

async function main() {
  const wikiTitles = Array.from(new Set(DISHES.map((d) => d.wiki).filter(Boolean)));
  console.log(`Fetching Wikipedia lead images for ${wikiTitles.length} titles…`);
  const wikiImages = await getWikipediaImages(wikiTitles);
  const images = {};
  const failures = [];

  for (const dish of DISHES) {
    let chosen = null;

    // 0. Curated manual file override (reviewed in the contact sheet).
    if (dish.file) {
      const f = await getFileThumb(dish.file);
      if (f && !usedUrls.has(f.url) && (await urlOk(f.url))) {
        chosen = { ...f, source: "Wikimedia Commons", query: dish.query };
      } else {
        console.log(`! override failed for ${dish.name}: ${dish.file}`);
      }
    }

    // 1. Wikipedia lead image (curated) if available, unused, and valid.
    if (dish.wiki && wikiImages.has(dish.wiki)) {
      const w = wikiImages.get(dish.wiki);
      if (!usedUrls.has(w.url) && (await urlOk(w.url))) {
        chosen = { ...w, source: "Wikipedia", query: dish.wiki };
      }
    }

    // 2. Wikimedia Commons search (exact query, then fallback query).
    if (!chosen) {
      for (const q of [dish.query, dish.fallbackQuery].filter(Boolean)) {
        const candidates = await commonsCandidates(q);
        await sleep(250);
        const pool = pickFromCommons(candidates);
        for (const cand of pool.slice(0, 4)) {
          if (await urlOk(cand.url)) {
            chosen = { ...cand, source: "Wikimedia Commons", query: q };
            break;
          }
        }
        if (chosen) break;
      }
    }

    if (chosen) {
      usedUrls.add(chosen.url);
      images[dish.name] = {
        url: chosen.url,
        title: chosen.title,
        source: chosen.source,
        pageUrl: chosen.pageUrl,
        query: chosen.query,
      };
      console.log(`✓ ${dish.name} → [${chosen.source}] ${chosen.title} (${chosen.url.split("/").pop()})`);
    } else {
      failures.push(dish.name);
      console.log(`✗ ${dish.name} → NO IMAGE`);
    }
  }

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(
    OUT,
    `${JSON.stringify(
      {
        _meta: {
          description:
            "One stock photo per distinct dish item. Sourced from Wikipedia lead images and Wikimedia Commons search (CC-licensed). Each URL is a 960px Wikimedia thumbnail. Same base item variants (Regular/Special/Large/Combo) share the item photo; different items use different photos.",
          generatedAt: new Date().toISOString(),
          count: Object.keys(images).length,
          attributionNote:
            "Images are CC-licensed works from Wikipedia/Wikimedia Commons contributors. See each entry's pageUrl for the file page, author and license.",
        },
        images,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  console.log(`\nWrote ${Object.keys(images).length}/${DISHES.length} images to ${OUT}`);
  if (failures.length > 0) {
    console.log(`Failures: ${failures.join(", ")}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
