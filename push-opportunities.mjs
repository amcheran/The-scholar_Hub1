import fs from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";


const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  "https://fdcxyivhqbmybdavxazn.supabase.co";

const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  "sb_publishable_IuBSfhiQ0bD1ExmnGie9ZQ_ClS2Upvk";

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const ALLOWED_TYPES = new Set(["Scholarship", "Grant", "Loan"]);

function normalizeType(rawType) {
  if (!rawType) return "Scholarship";
  const cleaned = String(rawType).trim().toLowerCase();
  if (cleaned.startsWith("grant")) return "Grant";
  if (cleaned.startsWith("loan")) return "Loan";
  if (cleaned.startsWith("scholar")) return "Scholarship";
  return ALLOWED_TYPES.has(rawType) ? rawType : "Scholarship";
}

function normalizeTimestamp(val) {
  if (!val) return null;
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function normalizeGpa(val) {
  if (val === null || val === undefined || val === "") return null;
  const num = Number(val);
  if (Number.isNaN(num) || num < 0 || num > 9.99) return null;
  return Number(num.toFixed(2));
}

const raw = await fs.readFile("staged-opportunities.json", "utf8");
const items = JSON.parse(raw);

if (!Array.isArray(items) || items.length === 0) {
  console.log("No records in staged-opportunities.json to push.");
  process.exit(0);
}

const rows = items
  .filter((item) => item?.title && (item?.apply_url || item?.source_url))
  .map((item) => ({
    title: String(item.title).trim(),
    provider_name: String(
      item.provider || item.provider_name || item.source_name || "Unknown Provider"
    ).trim(),
    type: normalizeType(item.type),
    award_summary: item.award_summary ?? null,
    deadline: normalizeTimestamp(item.deadline),
    gpa_requirement: normalizeGpa(item.gpa_requirement),
    major_tags: Array.isArray(item.major_tags)
      ? item.major_tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean)
      : [],
    external_url: String(item.apply_url || item.source_url).trim(),
    is_sponsored: Boolean(item.is_sponsored ?? false),
    is_verified: false, // keep unverified until you double-check scraped records
  }));

if (rows.length === 0) {
  console.log("No valid records with title and URL found in staged-opportunities.json.");
  process.exit(0);
}

// Note: external_url doesn't have a UNIQUE constraint in your DDL, so use insert()
// (add a unique index on external_url later if you want upsert deduplication)
const { data, error } = await supabase
  .from("opportunities")
  .insert(rows)
  .select("id, title, type, deadline, is_verified");

if (error) {
  throw new Error(`Supabase insert failed: ${error.message} (code: ${error.code})`);
}

console.log(`Inserted ${data.length} row(s) into public.opportunities:`);
console.dir(data, { depth: null, colors: true });