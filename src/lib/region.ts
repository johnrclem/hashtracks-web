import type { RegionData } from "@/lib/types/region";

/**
 * Region data module — single source of truth for region display data.
 *
 * Provides:
 * 1. REGION_SEED_DATA — canonical region records for migration & seed
 * 2. Sync compat wrappers — drop-in replacements for the old REGION_CONFIG lookups
 * 3. DB-backed async queries — for admin CRUD and future use
 *
 * The sync wrappers use an in-memory fallback map built from REGION_SEED_DATA so they
 * work even without a DB connection (tests, build-time, etc.). Once the Region table
 * is populated, the async functions read from DB with caching.
 */

// ── Canonical region data (used for seed + migration + sync fallback) ──

export type RegionLevel = "COUNTRY" | "STATE_PROVINCE" | "METRO";

export interface RegionSeedRecord {
  name: string;
  country: string;
  level?: RegionLevel; // defaults to METRO
  timezone: string;
  abbrev: string;
  colorClasses: string;
  pinColor: string;
  centroidLat: number | null;
  centroidLng: number | null;
  /** Names that should resolve to this region (e.g., "London, England" → "London") */
  aliases?: string[];
}

/**
 * Canonical region seed data — merges the old REGION_CONFIG, REGION_CENTROIDS,
 * and REGION_COLORS into a single array. Deduplicated: variants like
 * "London, England" / "London, UK" map to the canonical "London" record via aliases.
 */
// NOTE: colorClasses values below are referenced by RegionBadge via the DB.
// Tailwind scans this file at build time, so these classes are NOT purged.
// Do not remove these string literals. Dark mode variants are appended at
// runtime by withDarkVariants() — see the CSS safelist in globals.css.
export const REGION_SEED_DATA: RegionSeedRecord[] = [
  // ── COUNTRIES (top-level) ──
  {
    name: "United States",
    country: "USA",
    level: "COUNTRY",
    timezone: "America/New_York",
    abbrev: "USA",
    colorClasses: "bg-slate-200 text-slate-800",
    pinColor: "#475569",
    centroidLat: 39.83,
    centroidLng: -98.58,
    aliases: ["USA", "US"],
  },
  {
    name: "United Kingdom",
    country: "UK",
    level: "COUNTRY",
    timezone: "Europe/London",
    abbrev: "UK",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 54.0,
    centroidLng: -2.0,
    aliases: ["UK", "Great Britain", "GB"],
  },
  // ── US East Coast — New York ──
  {
    name: "New York",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "NY",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 42.65,
    centroidLng: -73.75,
    aliases: ["New York State", "NYS"],
  },
  {
    name: "New York City, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "NYC",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#2563eb",
    centroidLat: 40.71,
    centroidLng: -74.01,
  },
  {
    name: "Long Island, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "LI",
    colorClasses: "bg-cyan-200 text-cyan-800",
    pinColor: "#0891b2",
    centroidLat: 40.79,
    centroidLng: -73.13,
  },
  {
    name: "Syracuse, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "SYR",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#7c3aed",
    centroidLat: 43.05,
    centroidLng: -76.15,
    aliases: ["Syracuse"],
  },
  {
    name: "Capital District, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ALB",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#059669",
    centroidLat: 42.65,
    centroidLng: -73.76,
    aliases: ["Albany, NY", "Albany", "Capital Region"],
  },
  {
    name: "Ithaca, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ITH",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#d97706",
    centroidLat: 42.44,
    centroidLng: -76.50,
    aliases: ["Ithaca"],
  },
  {
    name: "Rochester, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ROC",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#e11d48",
    centroidLat: 43.16,
    centroidLng: -77.61,
    aliases: ["Rochester"],
  },
  {
    name: "Buffalo, NY",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "BUF",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0284c7",
    centroidLat: 42.89,
    centroidLng: -78.88,
    aliases: ["Buffalo"],
  },
  {
    name: "Boston, MA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "BOS",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 42.36,
    centroidLng: -71.06,
  },
  {
    name: "North NJ",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "NNJ",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#059669",
    centroidLat: 40.78,
    centroidLng: -74.11,
  },
  {
    name: "New Jersey",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "NJ",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#16a34a",
    centroidLat: 40.06,
    centroidLng: -74.41,
  },
  {
    name: "Philadelphia, PA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "PHI",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: 39.95,
    centroidLng: -75.17,
  },
  // ── US East Coast — Pennsylvania ──
  {
    name: "Pennsylvania",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "PA",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 40.59,
    centroidLng: -77.21,
    aliases: ["PA"],
  },
  {
    name: "Pittsburgh, PA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "PIT",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#ca8a04",
    centroidLat: 40.44,
    centroidLng: -79.99,
    aliases: ["Pittsburgh"],
  },
  {
    name: "State College, PA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "SCE",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#4f46e5",
    centroidLat: 40.79,
    centroidLng: -77.86,
    aliases: ["State College", "Central PA", "Happy Valley PA"],
  },
  {
    name: "Lehigh Valley, PA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ABE",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#0d9488",
    centroidLat: 40.60,
    centroidLng: -75.49,
    aliases: ["Lehigh Valley", "Allentown", "Bethlehem PA"],
  },
  {
    name: "Reading, PA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "RDG",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 40.34,
    centroidLng: -75.93,
    aliases: ["Reading"],
  },
  {
    name: "Harrisburg, PA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "HAR",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#c026d3",
    centroidLat: 40.27,
    centroidLng: -76.88,
    aliases: ["Harrisburg", "Hershey"],
  },
  // ── US East Coast — Delaware ──
  {
    name: "Delaware",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "DE",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#0891b2",
    centroidLat: 39.16,
    centroidLng: -75.52,
    aliases: ["DE"],
  },
  {
    name: "Wilmington, DE",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ILG",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#65a30d",
    centroidLat: 39.74,
    centroidLng: -75.55,
    aliases: ["Wilmington"],
  },
  // ── US New England ──
  {
    name: "Massachusetts",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "MA",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 42.41,
    centroidLng: -71.38,
    aliases: ["MA"],
  },
  {
    name: "Pioneer Valley, MA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "PV",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 42.39,
    centroidLng: -72.53,
    aliases: ["Pioneer Valley", "Western Massachusetts", "Western MA"],
  },
  {
    name: "Vermont",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "VT",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#16a34a",
    centroidLat: 44.26,
    centroidLng: -72.58,
    aliases: ["VT"],
  },
  {
    name: "Connecticut",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "CT",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 41.60,
    centroidLng: -72.70,
    aliases: ["CT"],
  },
  {
    name: "Rhode Island",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "RI",
    colorClasses: "bg-indigo-200 text-indigo-800",
    pinColor: "#4f46e5",
    centroidLat: 41.58,
    centroidLng: -71.48,
    aliases: ["RI"],
  },
  {
    name: "Maine",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "ME",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#dc2626",
    centroidLat: 45.25,
    centroidLng: -69.45,
    aliases: ["ME"],
  },
  {
    name: "Portland, ME",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "PME",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 43.66,
    centroidLng: -70.26,
    aliases: ["Portland, Maine"],
  },
  // ── US Midwest ──
  {
    name: "Illinois",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "IL",
    colorClasses: "bg-purple-100 text-purple-700",
    pinColor: "#7c3aed",
    centroidLat: 40.06,
    centroidLng: -89.40,
    aliases: ["IL"],
  },
  {
    name: "Chicago, IL",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "CHI",
    colorClasses: "bg-purple-200 text-purple-800",
    pinColor: "#9333ea",
    centroidLat: 41.88,
    centroidLng: -87.63,
  },
  {
    name: "South Shore, IN",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "IN",
    colorClasses: "bg-violet-200 text-violet-800",
    pinColor: "#7c3aed",
    centroidLat: 41.6,
    centroidLng: -87.34,
  },
  // ── US Midwest — Ohio ──
  {
    name: "Ohio",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "OH",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 40.42,
    centroidLng: -82.91,
    aliases: ["OH"],
  },
  {
    name: "Columbus, OH",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CMH",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#f97316",
    centroidLat: 39.96,
    centroidLng: -82.99,
  },
  {
    name: "Cincinnati, OH",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CIN",
    colorClasses: "bg-violet-200 text-violet-800",
    pinColor: "#8b5cf6",
    centroidLat: 39.10,
    centroidLng: -84.51,
  },
  {
    name: "Dayton, OH",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "DAY",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#3b82f6",
    centroidLat: 39.76,
    centroidLng: -84.19,
  },
  {
    name: "Cleveland, OH",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CLE",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#10b981",
    centroidLat: 41.50,
    centroidLng: -81.69,
  },
  {
    name: "Akron, OH",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "AKR",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#14b8a6",
    centroidLat: 41.08,
    centroidLng: -81.52,
  },
  // ── US DC / DMV ──
  {
    name: "Washington, DC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "DC",
    colorClasses: "bg-slate-200 text-slate-800",
    pinColor: "#475569",
    centroidLat: 38.91,
    centroidLng: -77.04,
  },
  {
    name: "Northern Virginia",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "NoVA",
    colorClasses: "bg-stone-300 text-stone-900",
    pinColor: "#57534e",
    centroidLat: 38.85,
    centroidLng: -77.2,
  },
  {
    name: "Maryland",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "MD",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 39.05,
    centroidLng: -76.79,
    aliases: ["MD"],
  },
  {
    name: "Baltimore, MD",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "BAL",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#ea580c",
    centroidLat: 39.29,
    centroidLng: -76.61,
  },
  {
    name: "Frederick, MD",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "FRD",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 39.41,
    centroidLng: -77.41,
  },
  {
    name: "Fredericksburg, VA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "FXBG",
    colorClasses: "bg-stone-200 text-stone-900",
    pinColor: "#78716c",
    centroidLat: 38.3,
    centroidLng: -77.46,
  },
  {
    name: "Southern Maryland",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "SMD",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 38.55,
    centroidLng: -76.8,
  },
  {
    name: "Jefferson County, WV",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "WV",
    colorClasses: "bg-lime-200 text-lime-800",
    pinColor: "#65a30d",
    centroidLat: 39.32,
    centroidLng: -77.87,
  },
  // ── US East Coast — Virginia ──
  {
    name: "Virginia",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "VA",
    colorClasses: "bg-stone-200 text-stone-800",
    pinColor: "#57534e",
    centroidLat: 37.43,
    centroidLng: -78.66,
    aliases: ["VA"],
  },
  {
    name: "Richmond, VA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "RVA",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 37.54,
    centroidLng: -77.44,
    aliases: ["Richmond", "RVA"],
  },
  {
    name: "Hampton Roads, VA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "HRV",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 36.85,
    centroidLng: -76.29,
    aliases: ["Hampton Roads", "Norfolk", "Virginia Beach", "Newport News"],
  },
  {
    name: "Charlottesville, VA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CVL",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#7c3aed",
    centroidLat: 38.03,
    centroidLng: -78.48,
    aliases: ["Charlottesville"],
  },
  {
    name: "Lynchburg, VA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "LYH",
    colorClasses: "bg-pink-100 text-pink-700",
    pinColor: "#ec4899",
    centroidLat: 37.41,
    centroidLng: -79.14,
    aliases: ["Lynchburg"],
  },
  // ── US Southeast ──
  {
    name: "Georgia",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "GA",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#ca8a04",
    centroidLat: 32.65,
    centroidLng: -83.44,
    aliases: ["GA"],
  },
  {
    name: "Atlanta, GA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ATL",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 33.75,
    centroidLng: -84.39,
    aliases: ["Atlanta, Georgia"],
  },
  {
    name: "Savannah, GA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "SAV",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#ca8a04",
    centroidLat: 32.08,
    centroidLng: -81.09,
    aliases: ["Savannah, Georgia"],
  },
  {
    name: "Augusta, GA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "AUG",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 33.47,
    centroidLng: -81.97,
    aliases: ["Augusta, Georgia"],
  },
  {
    name: "Macon, GA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "MAC",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 32.84,
    centroidLng: -83.63,
    aliases: ["Macon, Georgia"],
  },
  {
    name: "Columbus, GA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CSG",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 32.46,
    centroidLng: -84.99,
    aliases: ["Columbus, Georgia"],
  },
  {
    name: "Rome, GA",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ROM",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: 34.26,
    centroidLng: -85.16,
    aliases: ["Rome, Georgia"],
  },
  // ── US Southeast — North Carolina ──
  {
    name: "North Carolina",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "NC",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 35.63,
    centroidLng: -79.81,
    aliases: ["NC"],
  },
  {
    name: "Raleigh, NC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "RAL",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 35.78,
    centroidLng: -78.64,
    aliases: ["Raleigh, North Carolina", "Triangle"],
  },
  {
    name: "Charlotte, NC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CLT",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 35.23,
    centroidLng: -80.84,
    aliases: ["Charlotte", "Charlotte, North Carolina"],
  },
  {
    name: "Asheville, NC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "AVL",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: 35.60,
    centroidLng: -82.55,
    aliases: ["Asheville", "Asheville, North Carolina"],
  },
  {
    name: "Wilmington, NC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ILM",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 34.24,
    centroidLng: -77.95,
    aliases: ["Wilmington NC", "Wilmington, North Carolina"],
  },
  {
    name: "Fayetteville, NC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "FAY",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 35.05,
    centroidLng: -78.88,
    aliases: ["Fayetteville", "Fayetteville, North Carolina"],
  },
  // ── US Southeast — South Carolina ──
  {
    name: "South Carolina",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "SC",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 33.84,
    centroidLng: -81.16,
    aliases: ["SC"],
  },
  {
    name: "Charleston, SC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CHS",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 32.78,
    centroidLng: -79.93,
    aliases: ["Charleston, South Carolina"],
  },
  {
    name: "Columbia, SC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "COL",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 34.0,
    centroidLng: -81.03,
    aliases: ["Columbia, South Carolina"],
  },
  {
    name: "Greenville, SC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "GVL",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 34.85,
    centroidLng: -82.4,
    aliases: ["Greenville, South Carolina"],
  },
  {
    name: "Myrtle Beach, SC",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "MYR",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 33.69,
    centroidLng: -78.89,
    aliases: ["Myrtle Beach, South Carolina"],
  },
  // ── US West Coast ──
  {
    name: "California",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Los_Angeles",
    abbrev: "CA",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 36.78,
    centroidLng: -119.42,
    aliases: ["CA"],
  },
  {
    name: "San Francisco, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SF",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 37.77,
    centroidLng: -122.42,
  },
  {
    name: "Oakland, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "OAK",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 37.8,
    centroidLng: -122.27,
  },
  {
    name: "San Jose, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SJ",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 37.34,
    centroidLng: -121.89,
  },
  {
    name: "Marin County, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "MRN",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 37.97,
    centroidLng: -122.53,
  },
  {
    name: "San Diego, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SD",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 32.72,
    centroidLng: -117.16,
  },
  {
    name: "Sacramento, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SAC",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 38.5816,
    centroidLng: -121.4944,
    aliases: ["Sacramento, California"],
  },
  {
    name: "Santa Cruz, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SCZ",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 36.97,
    centroidLng: -122.03,
    aliases: ["Santa Cruz, California"],
  },
  {
    name: "Los Angeles, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "LA",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 34.05,
    centroidLng: -118.24,
    aliases: ["Los Angeles, California", "LA"],
  },
  {
    name: "Long Beach, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "LB",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 33.77,
    centroidLng: -118.19,
    aliases: ["Long Beach, California"],
  },
  {
    name: "Orange County, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "OC",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 33.72,
    centroidLng: -117.83,
    aliases: ["Orange County, California", "OC"],
  },
  {
    name: "San Luis Obispo, CA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SLO",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 35.28,
    centroidLng: -120.66,
    aliases: ["San Luis Obispo, California", "SLO"],
  },
  // ── US Pacific Northwest ──
  {
    name: "Washington",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Los_Angeles",
    abbrev: "WA",
    colorClasses: "bg-indigo-200 text-indigo-800",
    pinColor: "#4f46e5",
    centroidLat: 47.75,
    centroidLng: -120.74,
    aliases: ["WA"],
  },
  {
    name: "Seattle, WA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SEA",
    colorClasses: "bg-indigo-200 text-indigo-800",
    pinColor: "#4f46e5",
    centroidLat: 47.61,
    centroidLng: -122.33,
    aliases: ["Washington State", "Seattle, Washington"],
  },
  {
    name: "Tacoma, WA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "TAC",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 47.25,
    centroidLng: -122.44,
    aliases: ["Tacoma, Washington"],
  },
  {
    name: "Olympia, WA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "OLY",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 47.04,
    centroidLng: -122.90,
    aliases: ["Olympia, Washington"],
  },
  {
    name: "Bremerton, WA",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "BRE",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 47.57,
    centroidLng: -122.63,
    aliases: ["Bremerton, Washington", "Kitsap County"],
  },
  {
    name: "Oregon",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Los_Angeles",
    abbrev: "OR",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 44.0,
    centroidLng: -120.5,
    aliases: ["OR"],
  },
  {
    name: "Portland, OR",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "PDX",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 45.52,
    centroidLng: -122.68,
    aliases: ["Portland, Oregon"],
  },
  {
    name: "Salem, OR",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "SLM",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 44.94,
    centroidLng: -123.04,
    aliases: ["Salem, Oregon"],
  },
  {
    name: "Eugene, OR",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "EUG",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 44.05,
    centroidLng: -123.09,
    aliases: ["Eugene, Oregon"],
  },
  {
    name: "Bend, OR",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "BND",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 44.06,
    centroidLng: -121.32,
    aliases: ["Bend, Oregon", "Central Oregon"],
  },
  // ── US Mountain West — Idaho ──
  {
    name: "Idaho",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Boise",
    abbrev: "ID",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#65a30d",
    centroidLat: 44.24,
    centroidLng: -114.48,
    aliases: ["ID"],
  },
  {
    name: "Boise, ID",
    country: "USA",
    timezone: "America/Boise",
    abbrev: "BOI",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#65a30d",
    centroidLat: 43.615,
    centroidLng: -116.2023,
    aliases: ["Boise, Idaho"],
  },
  // ── US Mountain West — Montana ──
  {
    name: "Montana",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Denver",
    abbrev: "MT",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 47.38,
    centroidLng: -109.64,
    aliases: ["MT"],
  },
  {
    name: "Missoula, MT",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "MSO",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 46.87,
    centroidLng: -114,
    aliases: ["Missoula, Montana"],
  },
  // ── US Mountain West — Colorado ──
  {
    name: "Colorado",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Denver",
    abbrev: "CO",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: 39.55,
    centroidLng: -105.78,
    aliases: ["CO"],
  },
  {
    name: "Denver, CO",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "DEN",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: 39.74,
    centroidLng: -104.99,
    aliases: ["Denver, Colorado", "Mile High City"],
  },
  {
    name: "Boulder, CO",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "BLD",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 40.01,
    centroidLng: -105.27,
    aliases: ["Boulder, Colorado"],
  },
  {
    name: "Fort Collins, CO",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "FTC",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 40.59,
    centroidLng: -105.08,
    aliases: ["Fort Collins, Colorado"],
  },
  {
    name: "Colorado Springs, CO",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "COS",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 38.83,
    centroidLng: -104.82,
    aliases: ["Colorado Springs, Colorado", "The Springs"],
  },
  // ── US Texas ──
  {
    name: "Austin, TX",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "AUS",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#c026d3",
    centroidLat: 30.27,
    centroidLng: -97.74,
    aliases: ["Austin, Texas"],
  },
  {
    name: "Texas",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "TX",
    colorClasses: "bg-gray-200 text-gray-800",
    pinColor: "#6b7280",
    centroidLat: 31.97,
    centroidLng: -99.90,
  },
  {
    name: "Houston, TX",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "HOU",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 29.76,
    centroidLng: -95.37,
    aliases: ["Houston, Texas"],
  },
  {
    name: "Dallas-Fort Worth, TX",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "DFW",
    colorClasses: "bg-purple-100 text-purple-700",
    pinColor: "#9333ea",
    centroidLat: 32.78,
    centroidLng: -96.80,
    aliases: ["Dallas, TX", "Fort Worth, TX", "Dallas-Fort Worth, Texas", "DFW"],
  },
  {
    name: "San Antonio, TX",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "SAT",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 29.42,
    centroidLng: -98.49,
    aliases: ["San Antonio, Texas"],
  },
  {
    name: "Corpus Christi, TX",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "CC",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 27.80,
    centroidLng: -97.40,
    aliases: ["Corpus Christi, Texas"],
  },
  {
    name: "Killeen, TX",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "KIL",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#65a30d",
    centroidLat: 31.12,
    centroidLng: -97.73,
    aliases: ["Killeen, Texas", "Fort Cavazos"],
  },
  {
    name: "El Paso",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "EPTX",
    colorClasses: "bg-gray-200 text-gray-800",
    pinColor: "#6b7280",
    centroidLat: 31.76,
    centroidLng: -106.49,
    aliases: ["El Paso, TX", "El Paso, Texas"],
  },
  // ── US Midwest ──
  {
    name: "Minnesota",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "MN",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 46.73,
    centroidLng: -94.69,
    aliases: ["MN"],
  },
  {
    name: "Minneapolis, MN",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "MPLS",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#38bdf8",
    centroidLat: 44.98,
    centroidLng: -93.27,
    aliases: ["Minneapolis, Minnesota", "Twin Cities", "Minneapolis\u2013Saint Paul"],
  },
  {
    name: "Michigan",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Detroit",
    abbrev: "MI",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 44.31,
    centroidLng: -85.60,
    aliases: ["MI"],
  },
  {
    name: "Detroit, MI",
    country: "USA",
    timezone: "America/Detroit",
    abbrev: "DET",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#38bdf8",
    centroidLat: 42.33,
    centroidLng: -83.05,
    aliases: ["Detroit, Michigan", "Metro Detroit"],
  },
  {
    name: "Lansing, MI",
    country: "USA",
    timezone: "America/Detroit",
    abbrev: "LAN",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#38bdf8",
    centroidLat: 42.73,
    centroidLng: -84.56,
    aliases: ["Lansing, Michigan", "Greater Lansing"],
  },
  // ── US Southwest ──
  {
    name: "Arizona",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Phoenix",
    abbrev: "AZ",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#ea580c",
    centroidLat: 34.05,
    centroidLng: -111.09,
    aliases: ["AZ"],
  },
  {
    name: "Phoenix, AZ",
    country: "USA",
    timezone: "America/Phoenix",
    abbrev: "PHX",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#ea580c",
    centroidLat: 33.45,
    centroidLng: -112.07,
    aliases: ["Phoenix, Arizona", "Valley of the Sun"],
  },
  {
    name: "Tucson, AZ",
    country: "USA",
    timezone: "America/Phoenix",
    abbrev: "TUS",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 32.22,
    centroidLng: -110.97,
    aliases: ["Tucson, Arizona"],
  },
  // ── US Pacific ──
  {
    name: "Hawaii",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "Pacific/Honolulu",
    abbrev: "HI",
    colorClasses: "bg-cyan-200 text-cyan-800",
    pinColor: "#0891b2",
    centroidLat: 21.31,
    centroidLng: -157.86,
    aliases: ["HI"],
  },
  {
    name: "Honolulu, HI",
    country: "USA",
    timezone: "Pacific/Honolulu",
    abbrev: "HNL",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 21.31,
    centroidLng: -157.86,
    aliases: ["Honolulu, Hawaii", "Oahu"],
  },
  // ── US Southeast — Florida ──
  {
    name: "Florida",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "FL",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 27.99,
    centroidLng: -81.76,
    aliases: ["FL"],
  },
  {
    name: "Miami, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "MIA",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#ea580c",
    centroidLat: 25.76,
    centroidLng: -80.19,
    aliases: ["South Florida", "Fort Lauderdale, FL", "Palm Beach, FL"],
  },
  {
    name: "Tampa Bay, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "TPA",
    colorClasses: "bg-lime-200 text-lime-800",
    pinColor: "#65a30d",
    centroidLat: 27.95,
    centroidLng: -82.46,
    aliases: ["Tampa, FL", "St Petersburg, FL", "Sarasota, FL", "Lakeland, FL"],
  },
  {
    name: "Orlando, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "ORL",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 28.54,
    centroidLng: -81.38,
    aliases: ["Central Florida", "Space Coast, FL", "Melbourne, FL"],
  },
  {
    name: "Gainesville, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "GNV",
    colorClasses: "bg-lime-200 text-lime-800",
    pinColor: "#65a30d",
    centroidLat: 29.65,
    centroidLng: -82.32,
    aliases: ["North Central Florida"],
  },
  {
    name: "Jacksonville, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "JAX",
    colorClasses: "bg-violet-200 text-violet-800",
    pinColor: "#7c3aed",
    centroidLat: 30.33,
    centroidLng: -81.66,
    aliases: ["Northeast Florida"],
  },
  {
    name: "Florida Keys",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "KEY",
    colorClasses: "bg-pink-200 text-pink-800",
    pinColor: "#db2777",
    centroidLat: 24.56,
    centroidLng: -81.78,
    aliases: ["Key West, FL"],
  },
  {
    name: "Florida Panhandle",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "PNH",
    colorClasses: "bg-stone-200 text-stone-800",
    pinColor: "#78716c",
    centroidLat: 30.44,
    centroidLng: -86.65,
    aliases: ["Pensacola, FL", "Fort Walton Beach, FL", "Panama City, FL", "Destin, FL"],
  },
  {
    name: "Daytona Beach, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "DAY",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#ca8a04",
    centroidLat: 29.21,
    centroidLng: -81.02,
  },
  {
    name: "Tallahassee, FL",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "TLH",
    colorClasses: "bg-slate-200 text-slate-800",
    pinColor: "#475569",
    centroidLat: 30.44,
    centroidLng: -84.28,
    aliases: ["Big Bend, FL"],
  },
  // ── Ireland ──
  {
    name: "Ireland",
    country: "IE",
    level: "COUNTRY",
    timezone: "Europe/Dublin",
    abbrev: "IE",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#10b981",
    centroidLat: 53.41,
    centroidLng: -8.24,
    aliases: ["Republic of Ireland"],
  },
  {
    name: "Dublin",
    country: "IE",
    timezone: "Europe/Dublin",
    abbrev: "DUB",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#059669",
    centroidLat: 53.35,
    centroidLng: -6.26,
    aliases: ["Dublin, Ireland"],
  },
  // ── UK ──
  {
    name: "London",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "LDN",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 51.51,
    centroidLng: -0.13,
    aliases: ["London, England", "London, UK"],
  },
  {
    name: "South West London",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "SWL",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 51.46,
    centroidLng: -0.2,
  },
  {
    name: "Surrey",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "SRY",
    colorClasses: "bg-pink-200 text-pink-800",
    pinColor: "#db2777",
    centroidLat: 51.31,
    centroidLng: -0.31,
    aliases: ["Surrey, UK"],
  },
  {
    name: "Old Coulsdon",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "OC",
    colorClasses: "bg-pink-100 text-pink-700",
    pinColor: "#ec4899",
    centroidLat: 51.32,
    centroidLng: -0.1,
  },
  {
    name: "Enfield",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "ENF",
    colorClasses: "bg-pink-100 text-pink-700",
    pinColor: "#ec4899",
    centroidLat: 51.65,
    centroidLng: -0.08,
  },
  {
    name: "Barnes",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "BRN",
    colorClasses: "bg-pink-200 text-pink-800",
    pinColor: "#db2777",
    centroidLat: 51.47,
    centroidLng: -0.25,
  },
  {
    name: "West London",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "WL",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 51.51,
    centroidLng: -0.27,
  },
  // ── UK — Scotland ──
  {
    name: "Scotland",
    country: "UK",
    level: "STATE_PROVINCE",
    timezone: "Europe/London",
    abbrev: "SCO",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#2563eb",
    centroidLat: 56.49,
    centroidLng: -4.20,
    aliases: ["Scotland"],
  },
  {
    name: "Edinburgh",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "EDI",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 55.95,
    centroidLng: -3.19,
    aliases: ["Edinburgh, Scotland"],
  },
  {
    name: "Glasgow",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "GLA",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 55.86,
    centroidLng: -4.25,
    aliases: ["Glasgow, Scotland"],
  },
  {
    name: "Aberdeen",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "ABZ",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 57.1497,
    centroidLng: -2.0943,
    aliases: ["Aberdeen, Scotland"],
  },
  // ── UK — England (outside London) ──
  {
    name: "Bristol",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "BRS",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.45,
    centroidLng: -2.59,
    aliases: ["Bristol, England"],
  },
  {
    name: "Newcastle",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "NCL",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 54.9783,
    centroidLng: -1.6178,
    aliases: ["Newcastle upon Tyne", "Newcastle, England"],
  },
  {
    name: "Lancaster",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "LNC", // "LAN" is taken by Lansing, MI
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 54.05,
    centroidLng: -2.8,
    aliases: ["Lancaster, England", "Lune Valley", "South Cumbria"],
  },
  {
    name: "Swindon",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "SWN",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.5558,
    centroidLng: -1.7797,
    aliases: ["Swindon, England", "North Wilts"],
  },
  {
    name: "Plymouth",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "PLY",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 50.3755,
    centroidLng: -4.1427,
    aliases: ["Plymouth, England", "Plympton"],
  },
  {
    name: "South Hams",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "SHM",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 50.283,
    centroidLng: -3.777, // Kingsbridge
    aliases: ["South Hams, Devon", "Kingsbridge"],
  },
  {
    name: "Exeter",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "EXE",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 50.7184,
    centroidLng: -3.5339,
    aliases: ["Exeter, England", "Devon"],
  },
  {
    name: "Torbay",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "TBY",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 50.4619,
    centroidLng: -3.5253,
    aliases: ["Torbay, England", "South Devon", "Teign Valley", "Newton Abbot", "Torquay"],
  },
  {
    name: "East Midlands",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "EML",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.77,
    centroidLng: -1.21,
    aliases: ["East Midlands, England", "Derby"],
  },
  {
    name: "Bedford",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "BDF",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.1364,
    centroidLng: -0.4667, // Bedford town centre
    aliases: ["Bedford, England", "Bedfordshire"],
  },
  {
    name: "Hertfordshire",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "HRT",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.8098,
    centroidLng: -0.2377,
    aliases: ["Hertfordshire, England", "Herts", "Hertford"],
  },
  {
    name: "Bicester",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "BIC",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.9007,
    centroidLng: -1.1522,
    aliases: ["Bicester, England", "Oxfordshire"],
  },
  {
    name: "Warwick",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "WRW",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.2823,
    centroidLng: -1.5849,
    aliases: ["Warwick, England", "Warwickshire"],
  },
  {
    name: "Aldershot",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "ALD",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.2483,
    centroidLng: -0.7594,
    aliases: ["Aldershot, England", "North Hampshire"],
  },
  {
    name: "Oxford",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "OXF",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.752,
    centroidLng: -1.2577,
    aliases: ["Oxford, England"],
  },
  {
    name: "Milton Keynes",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "MKY",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.04,
    centroidLng: -0.76,
    aliases: ["Milton Keynes, England", "Buckinghamshire"],
  },
  {
    name: "High Wycombe",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "HWY",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.6287,
    centroidLng: -0.7482, // High Wycombe town centre
    aliases: ["High Wycombe, England"],
  },
  {
    name: "Winchester",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "WNC", // "WIN" is Winterthur
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.0632, // Winchester city centre; approximate, not from the kennel
    centroidLng: -1.308,
    aliases: ["Winchester, England", "Winchester, Hampshire"],
  },
  {
    name: "Cambridge",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "CAM",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.2053,
    centroidLng: 0.1218,
    aliases: ["Cambridge, England", "Cambridgeshire"],
  },
  {
    name: "Essex",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "ESX",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.74,
    centroidLng: 0.47, // Chelmsford
    aliases: ["Essex, England"],
  },
  {
    name: "Shropshire",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "SHR",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.6784,
    centroidLng: -2.4453, // Telford
    aliases: ["Telford", "Shropshire, England"],
  },
  {
    name: "Malvern",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "MAL",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.1101,
    centroidLng: -2.3265,
    aliases: ["Malvern, England", "Worcestershire"],
  },
  {
    name: "Cotswolds",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "COT",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 51.8875, // Bourton-on-the-Water (central Cotswolds)
    centroidLng: -1.7594,
    aliases: ["Cotswolds, England", "Cheltenham"],
  },
  {
    name: "Chichester",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "CIC",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 50.8365,
    centroidLng: -0.7792,
    aliases: ["Chichester, England", "West Sussex"],
  },
  {
    name: "Cornwall",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "CWL",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 50.503,
    centroidLng: -4.313, // Callington / Tamar valley
    aliases: ["Cornwall, England", "Callington", "Kernow"],
  },
  {
    name: "Kidderminster",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "KID",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.388,
    centroidLng: -2.2497,
    aliases: ["Kidderminster, England", "Wyre Forest", "Bewdley"],
  },
  {
    name: "Sheffield",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "SHF",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 53.3811,
    centroidLng: -1.4701,
    aliases: ["Sheffield, England", "South Yorkshire"],
  },
  {
    name: "Leeds",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "LDS",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 53.8008,
    centroidLng: -1.5491,
    aliases: ["Leeds, England", "West Yorkshire", "Bradford", "Saltaire"],
  },
  {
    name: "Manchester",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "MCR",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 53.4808,
    centroidLng: -2.2426,
    aliases: ["Manchester, England", "Greater Manchester"],
  },
  {
    name: "Norfolk",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "NFK",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.63,
    centroidLng: 1.30,
    aliases: ["Norfolk, England", "Norwich"],
  },
  {
    name: "Liverpool",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "LPL",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 53.41,
    centroidLng: -2.98,
    aliases: ["Liverpool, England", "Merseyside"],
  },
  {
    name: "Birmingham",
    country: "UK",
    timezone: "Europe/London",
    abbrev: "BHM",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 52.49,
    centroidLng: -1.89,
    aliases: ["Birmingham, England", "West Midlands"],
  },
  // ── Continental Europe — Germany ──
  {
    name: "Germany",
    country: "Germany",
    level: "COUNTRY",
    timezone: "Europe/Berlin",
    abbrev: "DE",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#ca8a04",
    centroidLat: 51.16,
    centroidLng: 10.45,
    aliases: ["Deutschland", "DE"],
  },
  {
    name: "Berlin",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "BER",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 52.52,
    centroidLng: 13.41,
    aliases: ["Berlin, Germany"],
  },
  {
    name: "Stuttgart",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "STR",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 48.78,
    centroidLng: 9.18,
    aliases: ["Stuttgart, Germany"],
  },
  {
    name: "Kaiserslautern",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "KL",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 49.4401,
    centroidLng: 7.7491,
    aliases: ["Kaiserslautern, Germany", "Sembach", "KMC", "Ramstein"],
  },
  {
    name: "Munich",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "MUC",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 48.14,
    centroidLng: 11.58,
    aliases: ["Munich, Germany", "München"],
  },
  {
    name: "Frankfurt",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "FRA",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 50.11,
    centroidLng: 8.68,
    aliases: ["Frankfurt, Germany", "Frankfurt am Main"],
  },
  {
    name: "Hamburg",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "HAM",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 53.55,
    centroidLng: 9.99,
    aliases: ["Hamburg, Germany"],
  },
  {
    name: "Nuremberg",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "NUE",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 49.4521,
    centroidLng: 11.0767,
    aliases: ["Nuremberg, Germany", "Nürnberg"],
  },
  {
    name: "Hannover",
    country: "Germany",
    timezone: "Europe/Berlin",
    abbrev: "HAJ",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 52.3759,
    centroidLng: 9.732,
    aliases: ["Hannover, Germany", "Hanover"],
  },
  // ── Japan ──
  {
    name: "Japan",
    country: "Japan",
    level: "COUNTRY",
    timezone: "Asia/Tokyo",
    abbrev: "JP",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 36.2,
    centroidLng: 138.25,
    aliases: ["JP", "日本"],
  },
  {
    name: "Tokyo",
    country: "Japan",
    timezone: "Asia/Tokyo",
    abbrev: "TYO",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 35.68,
    centroidLng: 139.77,
    aliases: ["Tokyo, Japan", "東京"],
  },
  {
    name: "Kansai",
    country: "Japan",
    timezone: "Asia/Tokyo",
    abbrev: "KIX",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 34.69,
    centroidLng: 135.50,
    aliases: ["Kansai, Japan", "Osaka, Japan", "Kyoto, Japan", "Kobe, Japan", "関西"],
  },
  {
    name: "Okinawa",
    country: "Japan",
    timezone: "Asia/Tokyo",
    abbrev: "OKA",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 26.34,
    centroidLng: 127.77,
    aliases: ["Okinawa, Japan", "沖縄"],
  },
  // ── Taiwan (country → metro, like Singapore / Hong Kong / NZ; sky palette
  // keeps it distinct from the red/orange/green East-Asian neighbors). ──
  {
    name: "Taiwan",
    country: "Taiwan",
    level: "COUNTRY",
    timezone: "Asia/Taipei",
    abbrev: "TW",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 23.97,
    centroidLng: 120.97,
    aliases: ["TW", "台灣"],
  },
  {
    name: "Taipei",
    country: "Taiwan",
    timezone: "Asia/Taipei",
    abbrev: "TPE",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 25.0375,
    centroidLng: 121.5637,
    aliases: ["Taipei, Taiwan", "台北", "New Taipei"],
  },
  {
    name: "Kaohsiung",
    country: "Taiwan",
    timezone: "Asia/Taipei",
    abbrev: "KHH",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 22.6273,
    centroidLng: 120.3014,
    aliases: ["Kaohsiung, Taiwan", "高雄"],
  },
  {
    name: "Taichung",
    country: "Taiwan",
    timezone: "Asia/Taipei",
    abbrev: "TXG",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 24.1477,
    centroidLng: 120.6736,
    aliases: ["Taichung, Taiwan", "台中", "Fengyuan", "豐原"],
  },
  {
    name: "Taoyuan",
    country: "Taiwan",
    timezone: "Asia/Taipei",
    abbrev: "TYN",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 24.9937,
    centroidLng: 121.2969,
    aliases: ["Taoyuan, Taiwan", "桃園"],
  },
  {
    // Douliu (Yunlin County) is ~50 km SW of Taichung with its own county, so it gets
    // its own METRO — unlike Fengyuan, which folds into the Taichung metro as an alias.
    name: "Douliu",
    country: "Taiwan",
    timezone: "Asia/Taipei",
    abbrev: "DOU",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 23.7075,
    centroidLng: 120.5439,
    aliases: ["Douliu, Taiwan", "斗六", "Yunlin"],
  },
  // ── China (country → metro, like Singapore / Hong Kong / Taiwan; red palette) ──
  {
    name: "China",
    country: "China",
    level: "COUNTRY",
    timezone: "Asia/Shanghai",
    abbrev: "CN",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 35.86,
    centroidLng: 104.2,
    aliases: ["CN", "中国", "PRC"],
  },
  {
    name: "Shanghai",
    country: "China",
    timezone: "Asia/Shanghai",
    abbrev: "SHA",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 31.2304,
    centroidLng: 121.4737,
    aliases: ["Shanghai, China", "上海"],
  },
  // ── Belgium ──
  {
    name: "Belgium",
    country: "Belgium",
    level: "COUNTRY",
    timezone: "Europe/Brussels",
    abbrev: "BE",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: 50.85,
    centroidLng: 4.35,
    aliases: ["BE", "Belgique", "België"],
  },
  {
    name: "Brussels",
    country: "Belgium",
    timezone: "Europe/Brussels",
    abbrev: "BRU",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 50.85,
    centroidLng: 4.35,
    aliases: ["Brussels, Belgium", "Bruxelles"],
  },
  // ── Spain ──
  {
    name: "Spain",
    country: "Spain",
    level: "COUNTRY",
    timezone: "Europe/Madrid",
    abbrev: "ES",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 40.4,
    centroidLng: -3.7,
    aliases: ["ES", "España", "Espana"],
  },
  {
    name: "Costa del Sol",
    country: "Spain",
    timezone: "Europe/Madrid",
    abbrev: "CDS",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 36.6,
    centroidLng: -4.6,
    aliases: ["Mijas", "Costa del Sol, Spain", "Málaga"],
  },
  {
    name: "Madrid",
    country: "Spain",
    timezone: "Europe/Madrid",
    abbrev: "MAD",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 40.4168,
    centroidLng: -3.7038,
    aliases: ["Madrid, Spain"],
  },
  // ── France ──
  {
    name: "France",
    country: "France",
    level: "COUNTRY",
    timezone: "Europe/Paris",
    abbrev: "FR",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#2563eb",
    centroidLat: 46.6,
    centroidLng: 2.4,
    aliases: ["FR", "République française"],
  },
  {
    name: "Paris",
    country: "France",
    timezone: "Europe/Paris",
    abbrev: "PAR",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 48.8566,
    centroidLng: 2.3522,
    aliases: ["Paris, France", "Île-de-France"],
  },
  {
    name: "Toulouse",
    country: "France",
    timezone: "Europe/Paris",
    abbrev: "TLS",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 43.6047,
    centroidLng: 1.4442,
    aliases: ["Toulouse, France"],
  },
  {
    name: "Lyon",
    country: "France",
    timezone: "Europe/Paris",
    abbrev: "LYO",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 45.764,
    centroidLng: 4.8357,
    aliases: ["Lyon, France"],
  },
  {
    name: "Montpellier",
    country: "France",
    timezone: "Europe/Paris", // NOT HC's Europe/Berlin quirk for Heraultics
    abbrev: "MPL",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 43.6108,
    centroidLng: 3.8767,
    aliases: ["Montpellier, France", "Hérault"],
  },
  // ── Hungary ──
  {
    name: "Hungary",
    country: "Hungary",
    level: "COUNTRY",
    timezone: "Europe/Budapest",
    abbrev: "HU",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#ea580c",
    centroidLat: 47.16,
    centroidLng: 19.5,
    aliases: ["HU", "Magyarország"],
  },
  {
    name: "Budapest",
    country: "Hungary",
    timezone: "Europe/Budapest",
    abbrev: "BUD",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 47.4979,
    centroidLng: 19.0402,
    aliases: ["Budapest, Hungary"],
  },
  // ── Romania (first 🇷🇴 kennels: Bucharest H3, est. 1986) — 2-level COUNTRY→METRO.
  //    Indigo palette; neighbouring Hungary is orange, Serbia red. ──
  {
    name: "Romania",
    country: "Romania",
    level: "COUNTRY",
    timezone: "Europe/Bucharest",
    abbrev: "RO",
    colorClasses: "bg-indigo-200 text-indigo-800",
    pinColor: "#4f46e5",
    centroidLat: 45.9432,
    centroidLng: 24.9668,
    aliases: ["România"],
  },
  {
    name: "Bucharest",
    country: "Romania",
    timezone: "Europe/Bucharest",
    abbrev: "BUH",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 44.4268,
    centroidLng: 26.1025,
    aliases: ["Bucharest, Romania", "București"],
  },
  // ── Poland ──
  {
    name: "Poland",
    country: "Poland",
    level: "COUNTRY",
    timezone: "Europe/Warsaw",
    abbrev: "PL",
    colorClasses: "bg-indigo-200 text-indigo-800",
    pinColor: "#4f46e5",
    centroidLat: 52.07,
    centroidLng: 19.48,
    aliases: ["PL", "Polska"],
  },
  {
    name: "Warsaw",
    country: "Poland",
    timezone: "Europe/Warsaw",
    abbrev: "WAW",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 52.2297,
    centroidLng: 21.0122,
    aliases: ["Warsaw, Poland", "Warszawa"],
  },
  {
    name: "Poznan",
    country: "Poland",
    timezone: "Europe/Warsaw",
    abbrev: "POZ",
    colorClasses: "bg-indigo-100 text-indigo-700",
    pinColor: "#6366f1",
    centroidLat: 52.4064,
    centroidLng: 16.9252,
    aliases: ["Poznan, Poland", "Poznań", "Poznań, Poland"],
  },
  // ── Nepal (first 🇳🇵 kennel: Himalayan H3, Kathmandu) — 2-level COUNTRY→METRO,
  //    mirrors the Poland precedent (no seed.ts stateMetroLinks needed). ──
  {
    name: "Nepal",
    country: "Nepal",
    level: "COUNTRY",
    timezone: "Asia/Kathmandu",
    abbrev: "NP",
    colorClasses: "bg-violet-200 text-violet-800",
    pinColor: "#7c3aed",
    centroidLat: 28.39,
    centroidLng: 84.12,
    aliases: ["NP", "नेपाल"],
  },
  {
    name: "Kathmandu",
    country: "Nepal",
    timezone: "Asia/Kathmandu",
    abbrev: "KTM",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 27.7172,
    centroidLng: 85.324,
    aliases: ["Kathmandu, Nepal", "Kathmandu Valley"],
  },
  // ── Cambodia (first 🇰🇭 kennel: Phnom Penh H3) — 2-level COUNTRY→METRO,
  //    mirrors the Poland/Nepal precedent (no seed.ts stateMetroLinks needed).
  //    Purple palette (free: Nepal=violet, Poland=indigo). ──
  {
    name: "Cambodia",
    country: "Cambodia",
    level: "COUNTRY",
    timezone: "Asia/Phnom_Penh",
    abbrev: "KH",
    colorClasses: "bg-purple-200 text-purple-800",
    pinColor: "#9333ea",
    centroidLat: 12.5657,
    centroidLng: 104.991,
    aliases: ["KH", "Kingdom of Cambodia"],
  },
  {
    name: "Phnom Penh",
    country: "Cambodia",
    timezone: "Asia/Phnom_Penh",
    abbrev: "PNH",
    colorClasses: "bg-purple-100 text-purple-700",
    pinColor: "#a855f7",
    centroidLat: 11.5564,
    centroidLng: 104.9282,
    aliases: ["Phnom Penh, Cambodia"],
  },
  // ── Laos (first 🇱🇦 kennels: Vientiane H3, est. 1981) — 2-level COUNTRY→METRO,
  //    mirrors Cambodia. Lime palette; neighbouring Cambodia/Thailand/Vietnam differ. ──
  {
    name: "Laos",
    country: "Laos",
    level: "COUNTRY",
    timezone: "Asia/Vientiane",
    abbrev: "LAO", // "LA" is already Los Angeles + Louisiana
    colorClasses: "bg-lime-200 text-lime-800",
    pinColor: "#65a30d",
    centroidLat: 19.8563,
    centroidLng: 102.4955,
    aliases: ["Lao PDR", "Lao People's Democratic Republic"],
  },
  {
    name: "Vientiane",
    country: "Laos",
    timezone: "Asia/Vientiane",
    abbrev: "VTE",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 17.9757,
    centroidLng: 102.6331,
    aliases: ["Vientiane, Laos"],
  },
  // ── Barbados (first 🇧🇧 / first Caribbean kennel: Barbados H3, est. 1985) —
  //    2-level COUNTRY→METRO, mirrors the Nepal/Cambodia precedent (no seed.ts
  //    stateMetroLinks needed). Fuchsia palette — its other owner is the
  //    Philippines (Pacific), nowhere near the Caribbean on the map. ──
  {
    name: "Barbados",
    country: "Barbados",
    level: "COUNTRY",
    timezone: "America/Barbados",
    abbrev: "BB",
    colorClasses: "bg-fuchsia-200 text-fuchsia-800",
    pinColor: "#c026d3",
    centroidLat: 13.1939,
    centroidLng: -59.5432,
    aliases: ["Barbados, Caribbean", "Bim"],
  },
  {
    name: "Bridgetown",
    country: "Barbados",
    timezone: "America/Barbados",
    abbrev: "BGI",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#d946ef",
    centroidLat: 13.0975,
    centroidLng: -59.6167,
    aliases: ["Bridgetown, Barbados"],
  },
  // ── Jamaica (first 🇯🇲 kennel: Jamaica H3, est. 1998) — 2-level COUNTRY→METRO,
  //    mirrors the Barbados precedent. Emerald palette (Jamaican flag green); the
  //    nearest seeded Caribbean country (Barbados) is fuchsia. ──
  {
    name: "Jamaica",
    country: "Jamaica",
    level: "COUNTRY",
    timezone: "America/Jamaica",
    abbrev: "JM",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#059669",
    centroidLat: 18.1096,
    centroidLng: -77.2975,
    aliases: ["Jamaica, Caribbean", "Jamaica, West Indies"],
  },
  {
    name: "Kingston",
    country: "Jamaica",
    timezone: "America/Jamaica",
    abbrev: "KIN",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: 18.0179,
    centroidLng: -76.8099,
    aliases: ["Kingston, Jamaica"],
  },
  // ── Grenada (first 🇬🇩 kennel: Grenada H3, est. 1985) — 2-level COUNTRY→METRO,
  //    mirrors Barbados/Jamaica. Red palette (Grenadian flag); Barbados is fuchsia,
  //    Jamaica emerald. ──
  {
    name: "Grenada",
    country: "Grenada",
    level: "COUNTRY",
    timezone: "America/Grenada",
    abbrev: "GD",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 12.1165,
    centroidLng: -61.679,
    aliases: ["Grenada, Caribbean", "Spice Isle"],
  },
  {
    name: "St George's",
    country: "Grenada",
    timezone: "America/Grenada",
    abbrev: "GND",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 12.0561,
    centroidLng: -61.7488,
    aliases: ["St George's, Grenada", "St. George's, Grenada"],
  },
  // ── Serbia (first 🇷🇸 kennel: BEER H3, Belgrade) — 2-level COUNTRY→METRO,
  //    mirrors the Barbados/Cambodia precedent (no seed.ts stateMetroLinks). Red
  //    palette (Serbian flag) — no adjacent seeded country uses red (Germany=yellow,
  //    Austria=teal, Hungary=orange). tz Europe/Belgrade (HC feed's Europe/Warsaw
  //    is a data quirk — same offset, canonical zone must be Belgrade). ──
  {
    name: "Serbia",
    country: "Serbia",
    level: "COUNTRY",
    timezone: "Europe/Belgrade",
    abbrev: "RS",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 44.02,
    centroidLng: 21.01,
    aliases: ["Serbia", "Srbija"],
  },
  {
    name: "Belgrade",
    country: "Serbia",
    timezone: "Europe/Belgrade",
    abbrev: "BEG",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 44.8125,
    centroidLng: 20.4612,
    aliases: ["Belgrade, Serbia", "Beograd"],
  },
  // ── Croatia (first 🇭🇷 kennel: Zagreb H4) — 2-level COUNTRY→METRO, mirrors the
  //    Serbia/Belgrade precedent (no seed.ts stateMetroLinks). Blue palette —
  //    neighbours use red (Serbia), orange (Hungary), teal (Austria); blue's other
  //    owners (France, Scotland) aren't adjacent. ──
  {
    name: "Croatia",
    country: "Croatia",
    level: "COUNTRY",
    timezone: "Europe/Zagreb",
    abbrev: "HR",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#2563eb",
    centroidLat: 45.1,
    centroidLng: 15.2,
    aliases: ["Croatia", "Hrvatska"],
  },
  {
    name: "Zagreb",
    country: "Croatia",
    timezone: "Europe/Zagreb",
    abbrev: "ZAG",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 45.815,
    centroidLng: 15.982,
    aliases: ["Zagreb, Croatia"],
  },
  // ── Vietnam (first 🇻🇳 kennel: Saigon H3, Ho Chi Minh City) — 2-level
  //    COUNTRY→METRO, mirrors the Poland/Nepal/Cambodia precedent (no seed.ts
  //    stateMetroLinks needed). Cyan palette — distinct from every SE-Asia
  //    neighbour (Thailand=orange, Cambodia=purple, Nepal=violet, Malaysia=green,
  //    Indonesia=teal, Taiwan=sky, Singapore/HK/Japan=red, Philippines=fuchsia);
  //    cyan's other owners (Hawaii, US-east, NZ) are nowhere near it on the map. ──
  {
    name: "Vietnam",
    country: "Vietnam",
    level: "COUNTRY",
    timezone: "Asia/Ho_Chi_Minh",
    abbrev: "VN",
    colorClasses: "bg-cyan-200 text-cyan-800",
    pinColor: "#0e7490",
    centroidLat: 16.16,
    centroidLng: 107.84,
    aliases: ["VN", "Việt Nam"],
  },
  {
    name: "Ho Chi Minh City",
    country: "Vietnam",
    timezone: "Asia/Ho_Chi_Minh",
    abbrev: "SGN",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#0891b2",
    centroidLat: 10.7769,
    centroidLng: 106.7009,
    aliases: ["Ho Chi Minh City, Vietnam", "Saigon"],
  },
  // Hanoi METRO — Vietnam's second metro (Hanoi H3, #2271 sibling of Saigon H3
  // #2269). Cyan family to match the Vietnam COUNTRY, lighter -100 shade; pin
  // distinct from the HCMC metro's #0891b2 so the two metros differ on the map.
  {
    name: "Hanoi",
    country: "Vietnam",
    timezone: "Asia/Ho_Chi_Minh",
    abbrev: "HAN",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 21.0278,
    centroidLng: 105.8342,
    aliases: ["Hanoi, Vietnam", "Hà Nội"],
  },
  // ── Sri Lanka (first Sri Lankan country; country → metro, no state-province
  //    intermediate, mirroring Cambodia/Vietnam/Nepal). Rose palette — distinct
  //    from every Asian neighbour (Vietnam=cyan, Nepal=violet, Cambodia=purple,
  //    Thailand=orange, Malaysia=green, Indonesia=teal, Taiwan=sky,
  //    Singapore/HK/Japan=red, Philippines=fuchsia); rose's other owners (UK,
  //    US-east) are nowhere near it on the map. ──
  {
    name: "Sri Lanka",
    country: "Sri Lanka",
    level: "COUNTRY",
    timezone: "Asia/Colombo",
    abbrev: "LK",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 7.8731,
    centroidLng: 80.7718,
    aliases: ["LK", "Ceylon", "Democratic Socialist Republic of Sri Lanka"],
  },
  {
    name: "Colombo",
    country: "Sri Lanka",
    timezone: "Asia/Colombo",
    abbrev: "CMB",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 6.9271,
    centroidLng: 79.8612,
    aliases: ["Colombo, Sri Lanka", "Colombo, LK"],
  },
  // ── India (first India country: Bombay H3, Mumbai's hash since 1983). 2-level
  //    COUNTRY → METRO, no state-province intermediate, mirroring Sri Lanka /
  //    Nepal / UAE. Blue palette — distinct from every Asian neighbour on the map
  //    (Nepal=violet, Sri Lanka=rose, Thailand=orange, Malaysia=green,
  //    Indonesia=teal, Taiwan=sky, Vietnam=cyan, UAE=amber, Singapore/HK/Japan=red,
  //    Philippines=fuchsia); blue's other owners (US/Europe) are nowhere near it. ──
  {
    name: "India",
    country: "India",
    level: "COUNTRY",
    timezone: "Asia/Kolkata",
    abbrev: "IN",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#2563eb",
    centroidLat: 22.5937,
    centroidLng: 78.9629,
    // "IN" intentionally omitted as a region alias — it collides with Indiana's
    // abbrev and findCanonicalRegionName is first-match by seed order. ISO-code
    // "IN" → India is handled separately in COUNTRY_CODE_TO_NAME.
    aliases: ["Republic of India", "भारत"],
  },
  {
    name: "Mumbai",
    country: "India",
    timezone: "Asia/Kolkata",
    abbrev: "BOM",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 19.076,
    centroidLng: 72.8777,
    aliases: ["Mumbai, India", "Bombay", "Bombay, India"],
  },
  // ── United Arab Emirates (first UAE country: Desert H3, Dubai's oldest hash,
  //    est. 1979). 2-level COUNTRY → METRO, no state-province intermediate,
  //    mirroring Nepal/Sri Lanka/Cambodia. Amber palette — distinct from every
  //    Asian/Gulf neighbour (Nepal=violet, Sri Lanka=rose, Thailand=orange,
  //    Malaysia=green); amber's other owners (Belgium, Kenya, Colorado, Nevada,
  //    New Mexico, US-east) are nowhere near the Gulf on the map. ──
  {
    name: "United Arab Emirates",
    country: "United Arab Emirates",
    level: "COUNTRY",
    timezone: "Asia/Dubai",
    abbrev: "AE",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: 23.42,
    centroidLng: 53.85,
    aliases: ["AE", "UAE", "الإمارات"],
  },
  {
    name: "Dubai",
    country: "United Arab Emirates",
    timezone: "Asia/Dubai",
    abbrev: "DXB",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 25.2048,
    centroidLng: 55.2708,
    aliases: ["Dubai, UAE", "Dubai, United Arab Emirates"],
  },
  // ── Oman (first 🇴🇲 kennel: Muscateers H3) — 2-level COUNTRY→METRO, mirrors UAE.
  //    Rose palette — distinct from UAE (amber) and Saudi Arabia (teal). ──
  {
    name: "Oman",
    country: "Oman",
    level: "COUNTRY",
    timezone: "Asia/Muscat",
    abbrev: "OM",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 21.4735,
    centroidLng: 55.9754,
    aliases: ["Sultanate of Oman"],
  },
  {
    name: "Muscat",
    country: "Oman",
    timezone: "Asia/Muscat",
    abbrev: "MCT",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 23.588,
    centroidLng: 58.3829,
    aliases: ["Muscat, Oman"],
  },
  // ── Saudi Arabia (first KSA country: Riyadh H3 / R3H4). 2-level COUNTRY → METRO,
  //    no state-province intermediate, mirroring UAE/Nepal/Sri Lanka. Teal palette —
  //    distinct from UAE (amber) and every Asian/Gulf neighbour; teal's other owners
  //    (Austria, Indonesia, Christchurch, US metros) are nowhere near the Gulf. NOTE:
  //    abbrev is "KSA" not "SA" — South Australia owns the bare "SA" alias. ──
  {
    name: "Saudi Arabia",
    country: "Saudi Arabia",
    level: "COUNTRY",
    timezone: "Asia/Riyadh",
    abbrev: "KSA",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 24,
    centroidLng: 45,
    aliases: ["KSA", "Saudi Arabia", "السعودية"], // no bare "SA" — collides with South Australia
  },
  {
    name: "Riyadh",
    country: "Saudi Arabia",
    timezone: "Asia/Riyadh",
    abbrev: "RUH",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 24.7136,
    centroidLng: 46.6753,
    aliases: ["Riyadh, Saudi Arabia", "Riyadh, KSA"],
  },
  // ── Portugal ──
  {
    name: "Portugal",
    country: "Portugal",
    level: "COUNTRY",
    timezone: "Europe/Lisbon",
    abbrev: "PT",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#16a34a",
    centroidLat: 39.5,
    centroidLng: -8,
    aliases: ["PT", "Portuguesa"],
  },
  {
    name: "Lisbon",
    country: "Portugal",
    timezone: "Europe/Lisbon",
    abbrev: "LIS",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#22c55e",
    centroidLat: 38.7223,
    centroidLng: -9.1393,
    aliases: ["Lisboa", "Lisbon, Portugal"],
  },
  {
    name: "Porto",
    country: "Portugal",
    timezone: "Europe/Lisbon",
    abbrev: "OPO",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#22c55e",
    centroidLat: 41.1579,
    centroidLng: -8.6291,
    aliases: ["Porto, Portugal", "Oporto"],
  },
  {
    name: "Algarve",
    country: "Portugal",
    timezone: "Europe/Lisbon", // real city tz — NOT the HC feed's incorrect "Europe/London"
    abbrev: "FAO",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#22c55e",
    centroidLat: 37.1,
    centroidLng: -8,
    aliases: ["Faro", "Algarve, Portugal"],
  },
  // ── Switzerland ──
  {
    name: "Switzerland",
    country: "Switzerland",
    level: "COUNTRY",
    timezone: "Europe/Zurich",
    abbrev: "CH",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 46.8,
    centroidLng: 8.23,
    aliases: ["CH", "Schweiz", "Suisse", "Svizzera"],
  },
  {
    name: "Zürich",
    country: "Switzerland",
    timezone: "Europe/Zurich",
    abbrev: "ZRH",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 47.37,
    centroidLng: 8.54,
    aliases: ["Zurich", "Zürich, Switzerland"],
  },
  {
    name: "Winterthur",
    country: "Switzerland",
    timezone: "Europe/Zurich",
    abbrev: "WIN",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#f87171",
    centroidLat: 47.5,
    centroidLng: 8.72,
    aliases: ["Winterthur, Switzerland", "Schaffhausen"],
  },
  {
    name: "Basel",
    country: "Switzerland",
    timezone: "Europe/Zurich",
    abbrev: "BSL",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#b91c1c",
    centroidLat: 47.5596,
    centroidLng: 7.5886,
    aliases: ["Basel, Switzerland", "Basel-Stadt"],
  },
  {
    name: "Geneva",
    country: "Switzerland",
    timezone: "Europe/Zurich",
    abbrev: "GVA",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#fca5a5",
    centroidLat: 46.2044,
    centroidLng: 6.1432,
    aliases: ["Geneva, Switzerland", "Genève"],
  },
  // ── Austria ──
  {
    name: "Austria",
    country: "Austria",
    level: "COUNTRY",
    timezone: "Europe/Vienna",
    abbrev: "AT",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: 47.6,
    centroidLng: 14.55,
    aliases: ["AT", "Österreich"],
  },
  {
    name: "Vienna",
    country: "Austria",
    timezone: "Europe/Vienna",
    abbrev: "VIE",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: 48.21,
    centroidLng: 16.37,
    aliases: ["Wien", "Vienna, Austria"],
  },
  // ── Louisiana ──
  {
    name: "Louisiana",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "LA",
    colorClasses: "bg-purple-100 text-purple-700",
    pinColor: "#9333ea",
    centroidLat: 30.98,
    centroidLng: -91.96,
  },
  {
    name: "New Orleans, LA",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "NOLA",
    colorClasses: "bg-purple-100 text-purple-700",
    pinColor: "#a855f7",
    centroidLat: 29.95,
    centroidLng: -90.07,
    aliases: ["New Orleans", "NOLA"],
  },
  // ── Tennessee ──
  {
    name: "Tennessee",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "TN",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#7c3aed",
    centroidLat: 35.52,
    centroidLng: -86.58,
    aliases: ["TN"],
  },
  {
    name: "Nashville, TN",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "NASH",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 36.16,
    centroidLng: -86.78,
    aliases: ["Nashville"],
  },
  {
    name: "Memphis, TN",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "MEM",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 35.15,
    centroidLng: -90.05,
    aliases: ["Memphis"],
  },
  {
    name: "Chattanooga, TN",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "CHA",
    colorClasses: "bg-violet-100 text-violet-700",
    pinColor: "#8b5cf6",
    centroidLat: 35.05,
    centroidLng: -85.31,
    aliases: ["Chattanooga"],
  },
  // ── Missouri ──
  {
    name: "Missouri",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "MO",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#059669",
    centroidLat: 38.57,
    centroidLng: -92.60,
    aliases: ["MO"],
  },
  {
    name: "Kansas City, MO",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "KC",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: 39.10,
    centroidLng: -94.58,
    aliases: ["Kansas City"],
  },
  {
    name: "St. Louis, MO",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "STL",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: 38.63,
    centroidLng: -90.20,
    aliases: ["St. Louis", "Saint Louis"],
  },
  // ── Kansas ──
  {
    name: "Kansas",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "KS",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#65a30d",
    centroidLat: 38.50,
    centroidLng: -98.00,
    aliases: ["KS"],
  },
  {
    name: "Wichita, KS",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "ICT",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 37.69,
    centroidLng: -97.34,
    aliases: ["Wichita"],
  },
  {
    name: "Lawrence, KS",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "LWR",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 38.97,
    centroidLng: -95.24,
    aliases: ["Lawrence"],
  },
  // ── Wisconsin ──
  {
    name: "Wisconsin",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "WI",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#dc2626",
    centroidLat: 44.50,
    centroidLng: -89.50,
    aliases: ["WI"],
  },
  {
    name: "Madison, WI",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "MSN",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 43.07,
    centroidLng: -89.40,
    aliases: ["Madison"],
  },
  {
    name: "Milwaukee, WI",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "MKE",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 43.04,
    centroidLng: -87.91,
    aliases: ["Milwaukee"],
  },
  // ── New Mexico ──
  {
    name: "New Mexico",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Denver",
    abbrev: "NM",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#d97706",
    centroidLat: 34.52,
    centroidLng: -105.87,
    aliases: ["NM"],
  },
  {
    name: "Albuquerque, NM",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "ABQ",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 35.08,
    centroidLng: -106.65,
    aliases: ["Albuquerque"],
  },
  // ── Alabama ──
  {
    name: "Alabama",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "AL",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#dc2626",
    centroidLat: 32.81,
    centroidLng: -86.79,
    aliases: ["AL"],
  },
  {
    name: "Mobile, AL",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "MOB",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 30.69,
    centroidLng: -88.04,
    aliases: ["Mobile"],
  },
  {
    name: "Birmingham, AL",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "BHAM",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 33.52,
    centroidLng: -86.81,
    // Bare "Birmingham" alias collides with the UK Birmingham region (canonical
    // name "Birmingham") and was overwriting the regionMap entry, mis-routing
    // Bull Moon kennel and its 435 events to America/Chicago. See issue #984
    // and the feedback_state_abbrev_collisions memory for the pattern.
    aliases: [],
  },
  {
    name: "Enterprise, AL",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "ENT",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 31.32,
    centroidLng: -85.86,
    aliases: ["Enterprise"],
  },
  // ── Indiana ──
  {
    name: "Indiana",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Indiana/Indianapolis",
    abbrev: "IN",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#eab308",
    centroidLat: 39.77,
    centroidLng: -86.15,
    aliases: ["IN"],
  },
  {
    name: "Indianapolis, IN",
    country: "USA",
    timezone: "America/Indiana/Indianapolis",
    abbrev: "IND",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#facc15",
    centroidLat: 39.77,
    centroidLng: -86.15,
    aliases: ["Indianapolis", "Indy"],
  },
  {
    name: "Bloomington, IN",
    country: "USA",
    timezone: "America/Indiana/Indianapolis",
    abbrev: "BTN",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#facc15",
    centroidLat: 39.17,
    centroidLng: -86.53,
    aliases: ["Bloomington"],
  },
  // ── West Virginia ──
  {
    name: "West Virginia",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/New_York",
    abbrev: "WV",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 38.6,
    centroidLng: -80.45,
    aliases: ["WV"],
  },
  {
    name: "Morgantown, WV",
    country: "USA",
    timezone: "America/New_York",
    abbrev: "MGW",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#a3e635",
    centroidLat: 39.63,
    centroidLng: -79.96,
    aliases: ["Morgantown"],
  },
  // ── Arkansas ──
  {
    name: "Arkansas",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Chicago",
    abbrev: "AR",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#e11d48",
    centroidLat: 34.97,
    centroidLng: -92.37,
    aliases: ["AR"],
  },
  {
    name: "Little Rock, AR",
    country: "USA",
    timezone: "America/Chicago",
    abbrev: "LR",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 34.75,
    centroidLng: -92.29,
    aliases: ["Little Rock"],
  },
  // ── Nevada ──
  {
    name: "Nevada",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Los_Angeles",
    abbrev: "NV",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#d97706",
    centroidLat: 38.8,
    centroidLng: -116.42,
    aliases: ["NV"],
  },
  {
    name: "Las Vegas, NV",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "LV",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#b45309",
    centroidLat: 36.17,
    centroidLng: -115.14,
    aliases: ["Las Vegas", "Las Vegas, Nevada"],
  },
  {
    name: "Reno, NV",
    country: "USA",
    timezone: "America/Los_Angeles",
    abbrev: "RNO",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#92400e",
    centroidLat: 39.53,
    centroidLng: -119.81,
    aliases: ["Reno", "Reno, Nevada"],
  },
  // ── Utah ──
  {
    name: "Utah",
    country: "USA",
    level: "STATE_PROVINCE",
    timezone: "America/Denver",
    abbrev: "UT",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#dc2626",
    centroidLat: 39.32,
    centroidLng: -111.09,
    aliases: ["UT"],
  },
  {
    name: "Salt Lake City, UT",
    country: "USA",
    timezone: "America/Denver",
    abbrev: "SLC",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#b91c1c",
    centroidLat: 40.76,
    centroidLng: -111.89,
    aliases: ["Salt Lake City", "SLC", "Salt Lake City, Utah"],
  },
  // ── Canada ──
  {
    name: "Canada",
    country: "Canada",
    level: "COUNTRY",
    timezone: "America/Toronto",
    abbrev: "CA",
    colorClasses: "bg-red-200 text-red-800",
    pinColor: "#dc2626",
    centroidLat: 56.13,
    centroidLng: -106.35,
    aliases: ["CA"],
  },
  // Quebec
  {
    name: "Quebec",
    country: "Canada",
    level: "STATE_PROVINCE",
    timezone: "America/Montreal",
    abbrev: "QC",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#3b82f6",
    centroidLat: 46.81,
    centroidLng: -71.21,
    aliases: ["QC", "Québec"],
  },
  {
    name: "Montreal, QC",
    country: "Canada",
    timezone: "America/Montreal",
    abbrev: "MTL",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#60a5fa",
    centroidLat: 45.50,
    centroidLng: -73.57,
    aliases: ["Montreal", "Montréal"],
  },
  // Ontario
  {
    name: "Ontario",
    country: "Canada",
    level: "STATE_PROVINCE",
    timezone: "America/Toronto",
    abbrev: "ON",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#ef4444",
    centroidLat: 51.25,
    centroidLng: -85.32,
    aliases: ["ON"],
  },
  {
    name: "Ottawa, ON",
    country: "Canada",
    timezone: "America/Toronto",
    abbrev: "OTT",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#f87171",
    centroidLat: 45.42,
    centroidLng: -75.70,
    aliases: ["Ottawa"],
  },
  {
    name: "Toronto, ON",
    country: "Canada",
    timezone: "America/Toronto",
    abbrev: "TOR",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#f87171",
    centroidLat: 43.65,
    centroidLng: -79.38,
    aliases: ["Toronto"],
  },
  // Alberta
  {
    name: "Alberta",
    country: "Canada",
    level: "STATE_PROVINCE",
    timezone: "America/Edmonton",
    abbrev: "AB",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#1d4ed8",
    centroidLat: 53.93,
    centroidLng: -116.58,
    aliases: ["AB"],
  },
  {
    name: "Calgary, AB",
    country: "Canada",
    timezone: "America/Edmonton",
    abbrev: "YYC",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#60a5fa",
    centroidLat: 51.04,
    centroidLng: -114.07,
    aliases: ["Calgary"],
  },
  {
    name: "Edmonton, AB",
    country: "Canada",
    timezone: "America/Edmonton",
    abbrev: "YEG",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#60a5fa",
    centroidLat: 53.55,
    centroidLng: -113.49,
    aliases: ["Edmonton"],
  },
  // British Columbia (green — distinct from Quebec/Ontario/Alberta blue/red)
  {
    name: "British Columbia",
    country: "Canada",
    level: "STATE_PROVINCE",
    timezone: "America/Vancouver",
    abbrev: "BC",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#16a34a",
    centroidLat: 53.73,
    centroidLng: -127.65,
    aliases: ["BC"],
  },
  {
    name: "Victoria, BC",
    country: "Canada",
    timezone: "America/Vancouver",
    abbrev: "YYJ",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#22c55e",
    centroidLat: 48.43,
    centroidLng: -123.37,
    aliases: ["Victoria", "Saanich"],
  },
  // ── Netherlands ──
  {
    name: "Netherlands",
    country: "Netherlands",
    level: "COUNTRY",
    timezone: "Europe/Amsterdam",
    abbrev: "NL",
    colorClasses: "bg-orange-200 text-orange-800",
    pinColor: "#ea580c",
    centroidLat: 52.13,
    centroidLng: 5.29,
    aliases: ["NL", "Holland", "Nederland"],
  },
  {
    name: "Amsterdam",
    country: "Netherlands",
    timezone: "Europe/Amsterdam",
    abbrev: "AMS",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 52.37,
    centroidLng: 4.90,
    aliases: ["Amsterdam, Netherlands"],
  },
  {
    name: "The Hague",
    country: "Netherlands",
    timezone: "Europe/Amsterdam",
    abbrev: "DH",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#f97316",
    centroidLat: 52.08,
    centroidLng: 4.30,
    aliases: ["The Hague, Netherlands", "Den Haag"],
  },
  // ── Denmark ──
  {
    name: "Denmark",
    country: "Denmark",
    level: "COUNTRY",
    timezone: "Europe/Copenhagen",
    abbrev: "DK",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 56.26,
    centroidLng: 9.50,
    aliases: ["DK", "Danmark"],
  },
  {
    name: "Copenhagen",
    country: "Denmark",
    timezone: "Europe/Copenhagen",
    abbrev: "CPH",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#fb7185",
    centroidLat: 55.68,
    centroidLng: 12.57,
    aliases: ["Copenhagen, Denmark", "København"],
  },
  // ── Sweden ──
  {
    name: "Sweden",
    country: "Sweden",
    level: "COUNTRY",
    timezone: "Europe/Stockholm",
    abbrev: "SE",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 60.13,
    centroidLng: 18.64,
    aliases: ["SE", "Sverige"],
  },
  {
    name: "Stockholm",
    country: "Sweden",
    timezone: "Europe/Stockholm",
    abbrev: "STO",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#38bdf8",
    centroidLat: 59.33,
    centroidLng: 18.07,
    aliases: ["Stockholm, Sweden"],
  },
  // ── Norway ──
  {
    name: "Norway",
    country: "Norway",
    level: "COUNTRY",
    timezone: "Europe/Oslo",
    abbrev: "NO",
    colorClasses: "bg-blue-200 text-blue-800",
    pinColor: "#1d4ed8",
    centroidLat: 60.47,
    centroidLng: 8.47,
    aliases: ["NO", "Norge"],
  },
  {
    name: "Oslo",
    country: "Norway",
    timezone: "Europe/Oslo",
    abbrev: "OSL",
    colorClasses: "bg-blue-100 text-blue-700",
    pinColor: "#60a5fa",
    centroidLat: 59.91,
    centroidLng: 10.75,
    aliases: ["Oslo, Norway"],
  },
  // ── Singapore ──
  {
    name: "Singapore",
    country: "Singapore",
    level: "COUNTRY",
    timezone: "Asia/Singapore",
    abbrev: "SG",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#dc2626",
    centroidLat: 1.35,
    centroidLng: 103.82,
    aliases: ["SG", "Republic of Singapore"],
  },
  // ── Guam (first 🇬🇺 kennel: Agana H3, est. 1981) — single COUNTRY-level region,
  //    mirrors the Singapore precedent (no METRO, no STATE_GROUP_MAP entry). Pink
  //    palette: Japan/Singapore/HK are red, Philippines fuchsia, Taiwan sky. ──
  {
    name: "Guam",
    country: "Guam",
    level: "COUNTRY",
    timezone: "Pacific/Guam",
    abbrev: "GU",
    colorClasses: "bg-pink-100 text-pink-700",
    pinColor: "#db2777",
    centroidLat: 13.4443,
    centroidLng: 144.7937,
    aliases: ["GU", "Territory of Guam", "Guam, USA"],
  },
  // ── Thailand ──
  {
    name: "Thailand",
    country: "Thailand",
    level: "COUNTRY",
    timezone: "Asia/Bangkok",
    abbrev: "TH",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 15.87,
    centroidLng: 100.99,
    aliases: ["TH", "Kingdom of Thailand"],
  },
  {
    name: "Bangkok",
    country: "Thailand",
    timezone: "Asia/Bangkok",
    abbrev: "BKK",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 13.76,
    centroidLng: 100.50,
    aliases: ["Bangkok, Thailand", "Bangkok, TH"],
  },
  {
    name: "Pattaya",
    country: "Thailand",
    timezone: "Asia/Bangkok",
    abbrev: "PYA",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 12.93,
    centroidLng: 100.88,
    aliases: ["Pattaya, Thailand", "Pattaya, TH"],
  },
  {
    name: "Chiang Mai",
    country: "Thailand",
    timezone: "Asia/Bangkok",
    abbrev: "CNX",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 18.79,
    centroidLng: 98.98,
    aliases: ["Chiang Mai, Thailand", "Chiang Mai, TH"],
  },
  {
    name: "Phuket",
    country: "Thailand",
    timezone: "Asia/Bangkok",
    abbrev: "HKT",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 7.88,
    centroidLng: 98.39,
    aliases: ["Phuket, Thailand", "Phuket, TH"],
  },
  {
    name: "Hua Hin",
    country: "Thailand",
    timezone: "Asia/Bangkok",
    abbrev: "HHN",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 12.57,
    centroidLng: 99.96,
    aliases: ["Hua Hin, Thailand", "Hua Hin, TH"],
  },
  {
    name: "Chiang Rai",
    country: "Thailand",
    timezone: "Asia/Bangkok",
    abbrev: "CEI",
    colorClasses: "bg-orange-100 text-orange-700",
    pinColor: "#ea580c",
    centroidLat: 19.91,
    centroidLng: 99.83,
    aliases: ["Chiang Rai, Thailand", "Chiang Rai, TH"],
  },
  // ── Philippines (first 🇵🇭 kennel: Manila H3) ──
  {
    name: "Philippines",
    country: "Philippines",
    level: "COUNTRY",
    timezone: "Asia/Manila",
    abbrev: "PH",
    colorClasses: "bg-fuchsia-200 text-fuchsia-800",
    pinColor: "#c026d3",
    centroidLat: 12.8797,
    centroidLng: 121.774,
    aliases: ["PH", "Republic of the Philippines"],
  },
  {
    name: "Manila",
    country: "Philippines",
    timezone: "Asia/Manila",
    abbrev: "MNL",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#d946ef",
    centroidLat: 14.5995,
    centroidLng: 120.9842,
    aliases: ["Manila, Philippines", "Metro Manila", "Maynila"],
  },
  {
    name: "Cebu",
    country: "Philippines",
    timezone: "Asia/Manila",
    abbrev: "CEB",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#a21caf",
    centroidLat: 10.3157,
    centroidLng: 123.8854,
    aliases: ["Cebu, Philippines", "Cebu City", "Metro Cebu"],
  },
  {
    name: "Subic Bay",
    country: "Philippines",
    timezone: "Asia/Manila",
    abbrev: "SFS",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#c026d3",
    centroidLat: 14.8639,
    centroidLng: 120.2586,
    aliases: ["Subic Bay, Philippines", "Olongapo", "Olongapo City", "Barrio Barretto"],
  },
  {
    name: "Puerto Galera",
    country: "Philippines",
    timezone: "Asia/Manila",
    abbrev: "PGA",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#e879f9",
    centroidLat: 13.5167,
    centroidLng: 120.9667,
    aliases: ["Puerto Galera, Philippines", "Sabang, Puerto Galera", "Oriental Mindoro"],
  },
  // ── South Korea (first 🇰🇷 kennel: Seoul H3) ──
  {
    name: "South Korea",
    country: "South Korea",
    level: "COUNTRY",
    timezone: "Asia/Seoul",
    abbrev: "KR",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#059669",
    centroidLat: 36.5,
    centroidLng: 127.85,
    aliases: ["KR", "Korea", "Republic of Korea"],
  },
  {
    name: "Seoul",
    country: "South Korea",
    timezone: "Asia/Seoul",
    abbrev: "SEL",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: 37.5665,
    centroidLng: 126.978,
    aliases: ["Seoul, South Korea", "Seoul, Korea", "서울"],
  },
  // ── Hong Kong ──
  {
    name: "Hong Kong",
    country: "Hong Kong",
    level: "COUNTRY",
    timezone: "Asia/Hong_Kong",
    abbrev: "HK",
    colorClasses: "bg-red-100 text-red-700",
    pinColor: "#dc2626",
    centroidLat: 22.3193,
    centroidLng: 114.1694,
    aliases: ["HK", "Hong Kong SAR"],
  },
  // ── Australia (Phase 1a: Perth + Darwin + Canberra) ──
  {
    name: "Australia",
    country: "Australia",
    level: "COUNTRY",
    timezone: "Australia/Sydney", // default — per-state timezones override below
    abbrev: "AU",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#ca8a04",
    centroidLat: -25.27,
    centroidLng: 133.77,
    aliases: ["AU", "Commonwealth of Australia"],
  },
  {
    // NOTE: abbrev is "W.Aus" not "WA" — the "WA" alias is already
    // claimed by Washington State in the US, and the alias map
    // overwrites on collision. Keep aliases disjoint so US-WA
    // lookups still work.
    name: "Western Australia",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Perth",
    abbrev: "W.Aus",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#b45309",
    centroidLat: -27.67,
    centroidLng: 121.63,
    aliases: ["Western Australia, Australia"],
  },
  {
    name: "Northern Territory",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Darwin",
    abbrev: "NT",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#92400e",
    centroidLat: -19.49,
    centroidLng: 132.55,
    aliases: ["NT"],
  },
  {
    // ACT is a Federal Territory — state-equivalent like DC vs Maryland
    // or Kuala Lumpur vs Selangor. It's its own top-level region, NOT
    // parented under New South Wales. See `reference_kl_federal_territory`.
    name: "Australian Capital Territory",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Sydney",
    abbrev: "ACT",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#78350f",
    centroidLat: -35.47,
    centroidLng: 149.01,
    aliases: ["ACT", "Federal Capital Territory"],
  },
  {
    name: "Tasmania",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Hobart",
    abbrev: "TAS",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#713f12",
    centroidLat: -42,
    centroidLng: 146.6,
    aliases: ["Tasmania, Australia"],
  },
  {
    name: "Perth, WA",
    country: "Australia",
    timezone: "Australia/Perth",
    abbrev: "PER",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#a16207",
    centroidLat: -31.9523,
    centroidLng: 115.8613,
    aliases: ["Perth", "Perth, Australia"],
  },
  {
    name: "Devonport, TAS",
    country: "Australia",
    timezone: "Australia/Hobart",
    abbrev: "DPO",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#eab308",
    centroidLat: -41.1789,
    centroidLng: 146.351,
    aliases: ["Devonport, Tasmania"], // NO bare "Devonport" (Plymouth UK / Auckland NZ collide)
  },
  {
    name: "Darwin, NT",
    country: "Australia",
    timezone: "Australia/Darwin",
    abbrev: "DAR",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#854d0e",
    centroidLat: -12.4634,
    centroidLng: 130.8456,
    aliases: ["Darwin", "Darwin, Australia"],
  },
  // ── Australia Phase 1b: NSW + SA + QLD ──
  {
    name: "New South Wales",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Sydney",
    abbrev: "NSW",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#a16207",
    centroidLat: -32.16,
    centroidLng: 147.02,
    aliases: ["NSW", "New South Wales, Australia"],
  },
  {
    name: "South Australia",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Adelaide",
    abbrev: "SAU", // SA collides with US South-East abbrevs/region keys; use SAU
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#854d0e",
    centroidLat: -30.05,
    centroidLng: 135.76,
    aliases: ["SA", "South Australia, Australia"],
  },
  {
    name: "Queensland",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Brisbane",
    abbrev: "QLD",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#92400e",
    centroidLat: -22.49,
    centroidLng: 144.43,
    aliases: ["QLD", "Queensland, Australia"],
  },
  {
    name: "Sydney, NSW",
    country: "Australia",
    timezone: "Australia/Sydney",
    abbrev: "SYD",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#b45309",
    centroidLat: -33.8688,
    centroidLng: 151.2093,
    aliases: ["Sydney", "Sydney, Australia"],
  },
  {
    name: "Adelaide, SA",
    country: "Australia",
    timezone: "Australia/Adelaide",
    abbrev: "ADL",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#a16207",
    centroidLat: -34.9285,
    centroidLng: 138.6007,
    aliases: ["Adelaide", "Adelaide, Australia"],
  },
  {
    name: "Gold Coast, QLD",
    country: "Australia",
    timezone: "Australia/Brisbane",
    abbrev: "GCO",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#854d0e",
    centroidLat: -28.0167,
    centroidLng: 153.4000,
    aliases: ["Gold Coast", "Gold Coast, Australia"],
  },
  // NOTE: No separate "Canberra" metro — ACT is a Federal Territory
  // (state-equivalent), and Canberra is effectively the entire
  // territory. Kennels in Canberra attach to "Australian Capital
  // Territory" directly. Same pattern as "Kuala Lumpur, MY".
  // ── Australia Phase 2: Victoria ──
  {
    name: "Victoria",
    country: "Australia",
    level: "STATE_PROVINCE",
    timezone: "Australia/Melbourne",
    abbrev: "Vic",
    colorClasses: "bg-yellow-100 text-yellow-700",
    pinColor: "#a16207",
    centroidLat: -37.81,
    centroidLng: 144.96,
    aliases: ["Victoria, Australia"],
  },
  {
    name: "Melbourne, VIC",
    country: "Australia",
    timezone: "Australia/Melbourne",
    abbrev: "MEL",
    colorClasses: "bg-yellow-200 text-yellow-800",
    pinColor: "#854d0e",
    centroidLat: -37.8136,
    centroidLng: 144.9631,
    aliases: ["Melbourne", "Melbourne, Australia"],
  },
  // ── Malaysia — the birthplace of hashing (Mother Hash, KL, 1938) ──
  {
    name: "Malaysia",
    country: "Malaysia",
    level: "COUNTRY",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "MY",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#16a34a",
    centroidLat: 3.14,
    centroidLng: 101.69,
    aliases: ["MY", "Malaysian"],
  },
  {
    name: "Selangor",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "SGR",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#15803d",
    centroidLat: 3.0,
    centroidLng: 101.5,
    aliases: ["Selangor, MY"],
  },
  {
    name: "Penang",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "PNG",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#047857",
    centroidLat: 5.42,
    centroidLng: 100.33,
    aliases: ["Penang, MY", "Pulau Pinang"],
  },
  {
    // Kuala Lumpur is a Federal Territory — state-equivalent, NOT a
    // metro under Selangor. Selangor surrounds KL but KL itself is
    // administratively separate (like Washington, DC vs Maryland).
    name: "Kuala Lumpur, MY",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "KL",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#166534",
    centroidLat: 3.1390,
    centroidLng: 101.6869,
    aliases: ["Kuala Lumpur", "KL", "Kuala Lumpur, Malaysia", "Federal Territory of Kuala Lumpur"],
  },
  {
    name: "Penang Island, MY",
    country: "Malaysia",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "PEN",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#065f46",
    centroidLat: 5.4164,
    centroidLng: 100.3327,
    aliases: ["Penang Island", "Penang, Malaysia", "George Town"],
  },
  // ── Malaysia Phase 2: Sarawak, Sabah, Perak, Johor + city metros ──
  {
    name: "Sarawak",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuching",
    abbrev: "SWK",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#15803d",
    centroidLat: 2.3,
    centroidLng: 111.8,
    aliases: ["Sarawak, MY"],
  },
  {
    name: "Kuching, MY",
    country: "Malaysia",
    timezone: "Asia/Kuching",
    abbrev: "KCH",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#166534",
    centroidLat: 1.5497,
    centroidLng: 110.3444,
    aliases: ["Kuching", "Kuching, Malaysia"],
  },
  {
    name: "Sabah",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuching",
    abbrev: "SBH",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#15803d",
    centroidLat: 5.3,
    centroidLng: 116.7,
    aliases: ["Sabah, MY"],
  },
  {
    name: "Kota Kinabalu, MY",
    country: "Malaysia",
    timezone: "Asia/Kuching",
    abbrev: "KK",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#166534",
    centroidLat: 5.9804,
    centroidLng: 116.0735,
    aliases: ["Kota Kinabalu", "Kota Kinabalu, Malaysia", "KK"],
  },
  {
    name: "Perak",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "PRK",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#047857",
    centroidLat: 4.6,
    centroidLng: 101.1,
    aliases: ["Perak, MY"],
  },
  {
    name: "Ipoh, MY",
    country: "Malaysia",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "IPH",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#065f46",
    centroidLat: 4.5975,
    centroidLng: 101.0901,
    aliases: ["Ipoh", "Ipoh, Malaysia"],
  },
  {
    name: "Johor",
    country: "Malaysia",
    level: "STATE_PROVINCE",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "JHR",
    colorClasses: "bg-green-100 text-green-700",
    pinColor: "#15803d",
    centroidLat: 1.9,
    centroidLng: 103.7,
    aliases: ["Johor, MY"],
  },
  {
    name: "Johor Bahru, MY",
    country: "Malaysia",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "JB",
    colorClasses: "bg-green-200 text-green-800",
    pinColor: "#166534",
    centroidLat: 1.4927,
    centroidLng: 103.7414,
    aliases: ["Johor Bahru", "JB", "Johor Bahru, Malaysia"],
  },
  {
    name: "Butterworth, MY",
    country: "Malaysia",
    timezone: "Asia/Kuala_Lumpur",
    abbrev: "BWN",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#065f46",
    centroidLat: 5.3987,
    centroidLng: 100.3649,
    aliases: ["Butterworth", "Butterworth, Malaysia"],
  },
  // ── New Zealand (Phase 1: Auckland + Christchurch + Hamilton/Waikato + Wellington founder kennels) ──
  // Follows the Singapore/Hong Kong pattern: country → metro, no state-province
  // intermediate. NZ regions map cleanly to metros tied to a single timezone.
  {
    name: "New Zealand",
    country: "New Zealand",
    level: "COUNTRY",
    timezone: "Pacific/Auckland",
    abbrev: "NZ",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0284c7",
    centroidLat: -41,
    centroidLng: 173,
    aliases: ["NZ", "Aotearoa"],
  },
  {
    name: "Auckland, NZ",
    country: "New Zealand",
    timezone: "Pacific/Auckland",
    abbrev: "AKL",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0369a1",
    centroidLat: -36.8485,
    centroidLng: 174.7633,
    aliases: ["Auckland", "Auckland, New Zealand"],
  },
  {
    name: "Wellington, NZ",
    country: "New Zealand",
    timezone: "Pacific/Auckland",
    abbrev: "WLG",
    colorClasses: "bg-cyan-200 text-cyan-800",
    pinColor: "#0e7490",
    centroidLat: -41.2866,
    centroidLng: 174.7756,
    aliases: ["Wellington", "Wellington, New Zealand"],
  },
  {
    name: "Christchurch, NZ",
    country: "New Zealand",
    timezone: "Pacific/Auckland",
    abbrev: "CHC",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0f766e",
    centroidLat: -43.5321,
    centroidLng: 172.6362,
    aliases: ["Christchurch", "Christchurch, New Zealand", "ChCh"],
  },
  {
    name: "Hamilton, NZ",
    country: "New Zealand",
    timezone: "Pacific/Auckland",
    abbrev: "HLZ",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#047857",
    centroidLat: -37.787,
    centroidLng: 175.2793,
    aliases: ["Hamilton", "Waikato", "Hamilton, New Zealand", "Hamilton/Waikato"],
  },
  // ── Africa — Kenya (first African country; country → metro, no state-province
  // intermediate, mirroring the New Zealand/Singapore pattern). Amber palette
  // keeps Africa visually distinct from existing continents. ──
  {
    name: "Kenya",
    country: "Kenya",
    level: "COUNTRY",
    timezone: "Africa/Nairobi",
    abbrev: "KE",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: -0.024,
    centroidLng: 37.906,
    aliases: ["KE"],
  },
  {
    name: "Nairobi",
    country: "Kenya",
    timezone: "Africa/Nairobi",
    abbrev: "NBO",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: -1.286,
    centroidLng: 36.817,
    aliases: ["Nairobi, Kenya"],
  },
  // ── Indonesia (first Indonesian country; country → metro, no state-province
  // intermediate). Teal palette stays distinct from the red (Japan/Singapore)
  // and orange (Thailand) used by other Asian regions. ──
  {
    name: "Indonesia",
    country: "Indonesia",
    level: "COUNTRY",
    timezone: "Asia/Jakarta",
    abbrev: "ID",
    colorClasses: "bg-teal-200 text-teal-800",
    pinColor: "#0d9488",
    centroidLat: -2.55,
    centroidLng: 118.01,
    aliases: ["ID", "Republic of Indonesia"],
  },
  {
    name: "Bali",
    country: "Indonesia",
    timezone: "Asia/Makassar",
    abbrev: "DPS",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#14b8a6",
    centroidLat: -8.41,
    centroidLng: 115.19,
    aliases: ["Bali, Indonesia", "Denpasar", "Denpasar, Bali", "Bali, ID"],
  },
  {
    name: "Bandung",
    country: "Indonesia",
    timezone: "Asia/Jakarta", // WIB / UTC+7 — NOT Asia/Makassar (that's Bali) and NOT the HC quirk Asia/Bangkok
    abbrev: "BDO",
    colorClasses: "bg-teal-100 text-teal-700",
    pinColor: "#2dd4bf", // teal-400, distinct from Bali's #14b8a6
    centroidLat: -6.9175,
    centroidLng: 107.6191,
    aliases: ["Bandung, Indonesia", "Bandung, ID", "Lembang"],
  },
  // ── South America — Paraguay (first South American country; country → metro,
  // no state-province intermediate, mirroring Kenya/Indonesia). Purple palette
  // keeps South America visually distinct from every other continent. ──
  {
    name: "Paraguay",
    country: "Paraguay",
    level: "COUNTRY",
    timezone: "America/Asuncion",
    abbrev: "PY",
    colorClasses: "bg-purple-200 text-purple-800",
    pinColor: "#9333ea",
    centroidLat: -23.442,
    centroidLng: -58.444,
    aliases: ["PY"],
  },
  {
    name: "Asunción",
    country: "Paraguay",
    timezone: "America/Asuncion",
    abbrev: "ASU",
    colorClasses: "bg-purple-100 text-purple-700",
    pinColor: "#a855f7",
    centroidLat: -25.264,
    centroidLng: -57.576,
    aliases: ["Asuncion", "Asunción, Paraguay"],
  },
  // ── South America — Suriname (first 🇸🇷 kennel: Paramaribo H3, est. 1989).
  //    Country → metro, no state-province intermediate (mirrors Paraguay). Sky
  //    palette. tz America/Paramaribo (HC's America/Cayenne is a same-offset quirk). ──
  {
    name: "Suriname",
    country: "Suriname",
    level: "COUNTRY",
    timezone: "America/Paramaribo",
    abbrev: "SR",
    colorClasses: "bg-sky-200 text-sky-800",
    pinColor: "#0284c7",
    centroidLat: 3.9193,
    centroidLng: -56.0278,
    aliases: ["Surinam"],
  },
  {
    name: "Paramaribo",
    country: "Suriname",
    timezone: "America/Paramaribo",
    abbrev: "PBM",
    colorClasses: "bg-sky-100 text-sky-700",
    pinColor: "#0ea5e9",
    centroidLat: 5.852,
    centroidLng: -55.2038,
    aliases: ["Paramaribo, Suriname"],
  },
  // ── South America — Brazil (first Brazilian country; country → metro, no
  // state-province intermediate, mirroring Paraguay). Emerald palette keeps it
  // visually distinct from Paraguay's purple within South America. ──
  {
    name: "Brazil",
    country: "Brazil",
    level: "COUNTRY",
    timezone: "America/Sao_Paulo",
    abbrev: "BR",
    colorClasses: "bg-emerald-200 text-emerald-800",
    pinColor: "#059669",
    centroidLat: -14.235,
    centroidLng: -51.925,
    aliases: ["BR", "Brasil"],
  },
  {
    name: "Brasília",
    country: "Brazil",
    timezone: "America/Sao_Paulo",
    abbrev: "BSB",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: -15.793,
    centroidLng: -47.882,
    aliases: ["Brasilia", "Brasília, Brazil"],
  },
  {
    name: "São Paulo",
    country: "Brazil",
    timezone: "America/Sao_Paulo",
    abbrev: "SAO",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: -23.5558,
    centroidLng: -46.6396,
    aliases: ["Sao Paulo", "São Paulo, Brazil"],
  },
  {
    name: "Rio de Janeiro",
    country: "Brazil",
    timezone: "America/Sao_Paulo",
    abbrev: "RIO",
    colorClasses: "bg-emerald-100 text-emerald-700",
    pinColor: "#10b981",
    centroidLat: -22.9068,
    centroidLng: -43.1729,
    aliases: ["Rio de Janeiro, Brazil", "Rio"],
  },
  // ── North America — Mexico (first Mexican country; country → metro, no
  // state-province intermediate, mirroring Kenya/Indonesia/Paraguay). Fuchsia
  // palette keeps it distinct from South-America purple and the US/Canada hues. ──
  {
    name: "Mexico",
    country: "Mexico",
    level: "COUNTRY",
    timezone: "America/Mexico_City",
    abbrev: "MX",
    colorClasses: "bg-fuchsia-200 text-fuchsia-800",
    pinColor: "#c026d3", // fuchsia-600
    centroidLat: 23.6345,
    centroidLng: -102.5528,
    aliases: ["MX"],
  },
  {
    name: "Mexico City",
    country: "Mexico",
    timezone: "America/Mexico_City",
    abbrev: "CDMX",
    colorClasses: "bg-fuchsia-100 text-fuchsia-700",
    pinColor: "#d946ef", // fuchsia-500
    centroidLat: 19.4326,
    centroidLng: -99.1332,
    aliases: ["CDMX", "Ciudad de México"],
  },
  // ── Czech Republic (first 🇨🇿 kennel: Prague H3, est. 1984 — oldest hash in
  //    the former Czechoslovakia) — 2-level COUNTRY→METRO, mirrors the
  //    Serbia/Poland precedent (no seed.ts stateMetroLinks). Pink palette
  //    (free among neighbours: Germany=yellow, Poland=indigo, Austria=teal,
  //    Serbia=red). tz Europe/Prague (HC feed's Europe/Warsaw is a data
  //    quirk — same offset, canonical zone must be Prague). ──
  {
    name: "Czech Republic",
    country: "Czech Republic",
    level: "COUNTRY",
    timezone: "Europe/Prague",
    abbrev: "CZ",
    colorClasses: "bg-pink-200 text-pink-800",
    pinColor: "#db2777",
    centroidLat: 49.82,
    centroidLng: 15.47,
    aliases: ["Czechia", "Česko"],
  },
  {
    name: "Prague",
    country: "Czech Republic",
    timezone: "Europe/Prague",
    abbrev: "PRG",
    colorClasses: "bg-pink-100 text-pink-700",
    pinColor: "#ec4899",
    centroidLat: 50.0755,
    centroidLng: 14.4378,
    aliases: ["Prague, Czech Republic", "Praha"],
  },
  // ── Cyprus (first 🇨🇾 kennel: Larnaca H3, est. 1987) — 2-level COUNTRY→METRO,
  //    mirrors the Czech/Serbia precedent (no seed.ts stateMetroLinks). Amber
  //    palette (the copper of the Cypriot flag); its other owner, Kenya, is far away. ──
  {
    name: "Cyprus",
    country: "Cyprus",
    level: "COUNTRY",
    timezone: "Asia/Nicosia",
    abbrev: "CY",
    colorClasses: "bg-amber-200 text-amber-800",
    pinColor: "#d97706",
    centroidLat: 35.1264,
    centroidLng: 33.4299,
    aliases: ["Republic of Cyprus"],
  },
  {
    name: "Larnaca",
    country: "Cyprus",
    timezone: "Asia/Nicosia",
    abbrev: "LCA",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#f59e0b",
    centroidLat: 34.9167,
    centroidLng: 33.6333,
    aliases: ["Larnaca, Cyprus"],
  },
  {
    name: "Nicosia",
    country: "Cyprus",
    timezone: "Asia/Nicosia",
    abbrev: "NIC",
    colorClasses: "bg-amber-100 text-amber-700",
    pinColor: "#b45309",
    centroidLat: 35.1856,
    centroidLng: 33.3823,
    aliases: ["Nicosia, Cyprus", "Lefkosia"],
  },
  // ── Turkey (first 🇹🇷 kennel: Big Lik H3, Incirlik Air Base / Adana) —
  //    country → metro. Cyan palette. ──
  {
    name: "Turkey",
    country: "Turkey",
    level: "COUNTRY",
    timezone: "Europe/Istanbul",
    abbrev: "TR",
    colorClasses: "bg-cyan-200 text-cyan-800",
    pinColor: "#0891b2",
    centroidLat: 39,
    centroidLng: 35,
    aliases: ["Türkiye"],
  },
  {
    name: "Adana",
    country: "Turkey",
    timezone: "Europe/Istanbul",
    abbrev: "ADA",
    colorClasses: "bg-cyan-100 text-cyan-700",
    pinColor: "#06b6d4",
    centroidLat: 37.0017,
    centroidLng: 35.4259,
    aliases: ["Adana, Turkey", "Incirlik"],
  },
  // ── Africa — Sierra Leone (2nd African country after Kenya; first West
  //    Africa; country → metro, no state-province intermediate). Lime
  //    palette keeps it distinct from Kenya's amber. ──
  {
    name: "Sierra Leone",
    country: "Sierra Leone",
    level: "COUNTRY",
    timezone: "Africa/Freetown",
    abbrev: "SL",
    colorClasses: "bg-lime-200 text-lime-800",
    pinColor: "#65a30d",
    centroidLat: 8.46,
    centroidLng: -11.78,
    aliases: ["SL"],
  },
  {
    name: "Freetown",
    country: "Sierra Leone",
    timezone: "Africa/Freetown",
    abbrev: "FNA",
    colorClasses: "bg-lime-100 text-lime-700",
    pinColor: "#84cc16",
    centroidLat: 8.484,
    centroidLng: -13.2299,
    aliases: ["Freetown, Sierra Leone"],
  },
  // ── Africa — Nigeria (first 🇳🇬 kennel: Abuja H3) — country → metro.
  //    Rose palette keeps it distinct from Kenya amber / Sierra Leone lime. ──
  {
    name: "Nigeria",
    country: "Nigeria",
    level: "COUNTRY",
    timezone: "Africa/Lagos",
    abbrev: "NG",
    colorClasses: "bg-rose-200 text-rose-800",
    pinColor: "#e11d48",
    centroidLat: 9.082,
    centroidLng: 8.6753,
    aliases: ["NG"],
  },
  {
    name: "Abuja",
    country: "Nigeria",
    timezone: "Africa/Lagos",
    abbrev: "ABV",
    colorClasses: "bg-rose-100 text-rose-700",
    pinColor: "#f43f5e",
    centroidLat: 9.0765,
    centroidLng: 7.3986,
    aliases: ["Abuja, Nigeria", "Federal Capital Territory"],
  },
];

// ── Sync fallback map (built from REGION_SEED_DATA at module load) ──

export interface RegionLookup {
  name: string;
  slug: string;
  timezone: string;
  abbrev: string;
  colorClasses: string;
  pinColor: string;
  centroidLat: number | null;
  centroidLng: number | null;
}

/** Generate a slug from a region name. */
export function regionSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[()'’]/g, "") // drop parens + apostrophes ("St George's" → "st-georges")
    .replace(/[,.\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Map from region name (and aliases) to canonical data. */
const REGION_MAP = new Map<string, RegionLookup>();
/** Map from region slug to canonical data. */
const REGION_SLUG_MAP = new Map<string, RegionLookup>();
/** Map from region name (and aliases) to slug — for backward-compat URL migration. */
const REGION_NAME_TO_SLUG = new Map<string, string>();

for (const r of REGION_SEED_DATA) {
  const slug = regionSlug(r.name);
  const entry: RegionLookup = {
    name: r.name,
    slug,
    timezone: r.timezone,
    abbrev: r.abbrev,
    colorClasses: r.colorClasses,
    pinColor: r.pinColor,
    centroidLat: r.centroidLat,
    centroidLng: r.centroidLng,
  };
  REGION_MAP.set(r.name, entry);
  REGION_SLUG_MAP.set(slug, entry);
  REGION_NAME_TO_SLUG.set(r.name, slug);
  if (r.aliases) {
    for (const alias of r.aliases) {
      REGION_MAP.set(alias, entry);
      REGION_NAME_TO_SLUG.set(alias, slug);
    }
  }
}

// ── Lookup helper — checks slug map first, then name map ──

/** Resolve a region key (name, alias, or slug) to its canonical lookup entry. */
function resolveRegion(key: string): RegionLookup | undefined {
  return REGION_SLUG_MAP.get(key) ?? REGION_MAP.get(key);
}

// ── Public lookup functions ──

/** Look up full region data by slug. Returns null for unknown slugs. */
export function regionBySlug(slug: string): RegionLookup | null {
  return REGION_SLUG_MAP.get(slug) ?? null;
}

/**
 * Look up a region from a route param. Some slugs are non-ASCII ("zürich"),
 * and the param can arrive still percent-encoded ("z%C3%BCrich"), so try the
 * decoded form when the raw one misses.
 */
export function regionFromParam(param: string): RegionLookup | null {
  const direct = regionBySlug(param);
  if (direct) return direct;
  try {
    return regionBySlug(decodeURIComponent(param));
  } catch {
    return null; // malformed escape sequence
  }
}

/** Site-relative region page path, percent-encoding non-ASCII slugs. */
export function regionPath(slug: string): string {
  return `/kennels/region/${encodeURIComponent(slug)}`;
}

/** Convert a region name (or alias) to its canonical slug. Returns null for unknown names. */
export function regionNameToSlug(name: string): string | null {
  return REGION_NAME_TO_SLUG.get(name) ?? null;
}

/** All regions as {slug, name, abbrev} tuples — for filter dropdowns. */
export function allRegionOptions(): { slug: string; name: string; abbrev: string }[] {
  return REGION_SEED_DATA.map((r) => ({
    slug: REGION_NAME_TO_SLUG.get(r.name) ?? regionSlug(r.name),
    name: r.name,
    abbrev: r.abbrev,
  }));
}

/** Get the primary IANA timezone for a region string or slug, defaults to America/New_York */
export function regionTimezone(region: string): string {
  const entry = resolveRegion(region);
  if (entry) return entry.timezone;

  // Case-insensitive partial match fallback
  const lc = region.toLowerCase();
  for (const [key, val] of REGION_MAP) {
    const keyLc = key.toLowerCase();
    if (lc.includes(keyLc) || keyLc.includes(lc)) {
      return val.timezone;
    }
  }
  return "America/New_York";
}

/** Short abbreviation for a region. Accepts name, alias, or slug. */
export function regionAbbrev(region: string): string {
  return resolveRegion(region)?.abbrev ?? region;
}

/** Appends dark-mode Tailwind classes to light-mode region color classes.
 *  Expects "bg-{color}-N text-{color}-N" format (no opacity modifiers). */
function withDarkVariants(classes: string): string {
  const bgMatch = classes.match(/bg-(\w+)-\d+/);
  if (!bgMatch) return classes;
  const color = bgMatch[1];
  return `${classes} dark:bg-${color}-900/40 dark:text-${color}-200`;
}

const _darkVariantCache = new Map<string, string>();

/** Tailwind color classes for a region badge. Accepts name, alias, or slug. Falls back to gray. */
export function regionColorClasses(region: string): string {
  const cached = _darkVariantCache.get(region);
  if (cached) return cached;
  const base = resolveRegion(region)?.colorClasses ?? "bg-gray-200 text-gray-800";
  const result = withDarkVariants(base);
  _darkVariantCache.set(region, result);
  return result;
}

/** Tailwind background class only (no text class). Useful for color dots/indicators. */
export function regionBgClass(region: string): string {
  const classes = regionColorClasses(region);
  return classes.split(/\s+/).find(c => c.startsWith("bg-")) ?? "bg-gray-200";
}

/** Hex pin color for a region on maps. Accepts name, alias, or slug. Falls back to gray. */
export function getRegionColor(region: string): string {
  return resolveRegion(region)?.pinColor ?? "#6b7280";
}

/** Parse a hex color string (e.g. "#ff8800") into [r, g, b] components. */
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/** Region centroid {lat, lng} for map fallback. Accepts name, alias, or slug. */
export function getRegionCentroid(
  region: string,
): { lat: number; lng: number } | null {
  const entry = resolveRegion(region);
  if (entry?.centroidLat != null && entry?.centroidLng != null) {
    return { lat: entry.centroidLat, lng: entry.centroidLng };
  }
  return null;
}

// Build level lookup from seed data (name + aliases → level)
const REGION_NAME_TO_LEVEL = new Map<string, RegionLevel>();
for (const r of REGION_SEED_DATA) {
  REGION_NAME_TO_LEVEL.set(r.name, r.level ?? "METRO");
  if (r.aliases) {
    for (const alias of r.aliases) REGION_NAME_TO_LEVEL.set(alias, r.level ?? "METRO");
  }
}

/** Convert a region name string to a RegionData object using sync fallback maps. */
export function regionNameToData(name: string): RegionData {
  const centroid = getRegionCentroid(name);
  return {
    slug: regionNameToSlug(name) ?? regionSlug(name),
    name,
    abbrev: regionAbbrev(name),
    level: REGION_NAME_TO_LEVEL.get(name) ?? "METRO",
    colorClasses: regionColorClasses(name),
    pinColor: getRegionColor(name),
    centroidLat: centroid?.lat ?? null,
    centroidLng: centroid?.lng ?? null,
  };
}

/**
 * Country inference table. Order-sensitive: the first match wins, so more
 * specific suffix-gated rules (e.g. NZ's `, nz` matcher for ambiguous city
 * names) precede broader country/city lists.
 *
 * Naming conventions baked into these patterns:
 *   - Avoid short abbreviations that collide with US state codes (\bwa\b vs
 *     Washington State, \bsa\b for South Australia, \bnt\b for Northern
 *     Territory, \bnz\b for New Zealand).
 *   - Stick to full names and city names so "Seattle, WA" still resolves
 *     to USA, not Australia.
 *   - For ambiguous NZ city names (Auckland/Wellington/Hamilton/...) that
 *     collide with US cities, require a `, nz` suffix.
 */
const COUNTRY_INFERENCE_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(ireland|dublin|cork|galway|limerick)\b/, "IE"],
  [/\b(uk|england|scotland|wales|london|surrey|sussex)\b/, "UK"],
  // MUST precede the Australia rule: that rule matches `\bvictoria\b`, so
  // without this qualified rule first, "Victoria, BC" would infer Australia
  // (the Victoria/Melbourne analog of the Mexico-City "New Mexico" guard).
  [/\b(british columbia|victoria,? bc|saanich|vancouver island)\b/, "Canada"],
  [/\b(australia|sydney|melbourne|brisbane|perth|adelaide|canberra|darwin|hobart|gold coast|newcastle|wollongong|geelong|tasmania|queensland|victoria|western australia|northern territory|australian capital territory|new south wales)\b/, "Australia"],
  [/\b(canada|toronto|vancouver|montreal|calgary|edmonton|ottawa|winnipeg)\b/, "Canada"],
  [/\b(germany|berlin|munich|münchen|muenchen|hamburg|stuttgart|frankfurt|kaiserslautern|sembach|hannover|nuremberg|nürnberg|nurnberg)\b/, "Germany"],
  [/\b(japan|tokyo|osaka)\b/, "Japan"],
  [/\b(belgium|brussels|bruxelles|antwerp|ghent)\b/, "Belgium"],
  [/\b(spain|españa|espana|costa del sol|mijas|malaga|málaga|marbella|fuengirola|andalucia|andalucía|madrid|barcelona)\b/, "Spain"],
  [/\b(switzerland|schweiz|suisse|svizzera|zurich|zürich|geneva|bern|basel|winterthur|schaffhausen)\b/, "Switzerland"],
  // `\b` is ASCII-only, so a leading `\bösterreich` boundary never matches the
  // non-ASCII `ö`; anchor the diacritic form explicitly (mirrors île-de-france).
  [/\b(austria|osterreich|vienna|wien|vindobona)\b|(?:^|\W)österreich\b/, "Austria"],
  // "montpellier" (double-L) and "herault" (the département) are unambiguously French —
  // "montpellier" does NOT collide with US "Montpelier" (single-L, VT/ID/OH). Bare "lyon"
  // is intentionally EXCLUDED — it doubles as US Lyon County (KS/NV/IA/MN/KY) and
  // inferCountry() is first-match with USA as the default fallthrough; "Lyon, France"
  // still resolves via the "france" token. Accented "hérault" is anchored separately
  // (\b is ASCII-only, so it can't bound the é — mirrors île-de-france/österreich).
  [/\b(france|paris|ile-de-france|toulouse|montpellier|herault)\b|(?:^|\W)(?:île-de-france|hérault)\b/, "France"],
  [/\b(hungary|budapest|magyar|magyarorszag|magyarország)\b/, "Hungary"],
  // Romania — country + capital (English and Romanian ASCII spellings); no US
  // namesakes. The accented "românia"/"bucurești" ride bare native tokens.
  [/\b(romania|bucharest|bucuresti)\b|românia|bucurești/, "Romania"],
  // NB: bare "warsaw" is intentionally excluded — it's also a common US place
  // name (Warsaw, IN/NY/MO), and inferCountry() is first-match with USA as the
  // default fallthrough. "Warsaw, Poland" still matches via the "poland" token;
  // the Polish-only "warszawa"/"polska" are unambiguous. (#2234, Codex review)
  // `poznan` is unambiguous (no US collision), so unlike bare `warsaw` it is safe to include.
  // The accented `poznań` can't ride the trailing `\b` (ń is a non-word char, so `pozna[nń]\b`
  // never matches the "poznań" spelling) — add it as a bare native token, mirroring `loulé` below.
  [/\b(poland|warszawa|polska|poznan)\b|poznań/, "Poland"],
  [/\b(portugal|lisbon|lisboa|estoril|cascais|oporto|invicta|algarve|faro|loule|almancil)\b/, "Portugal"],
  // Accented "loulé" can't ride the \b-anchored ASCII group above (é is a
  // non-word char, so the literal "loule" never matches the "loulé" spelling) —
  // add it as a bare native token. Input is lowercased before matching, no `i` flag.
  [/loulé/, "Portugal"],
  [/\b(netherlands|amsterdam|rotterdam|den haag|the hague|holland)\b/, "Netherlands"],
  [/\b(denmark|copenhagen|københavn|aarhus)\b/, "Denmark"],
  [/\b(sweden|stockholm|göteborg|gothenburg|malmö)\b/, "Sweden"],
  [/\b(norway|oslo|bergen|stavanger)\b/, "Norway"],
  [/\b(singapore)\b/, "Singapore"],
  // Guam — territory + its capital (Hagåtña, formerly Agana). Required: Guam is a US
  // territory and inferCountry() falls through to USA. "Micronesia" is omitted (the
  // Federated States of Micronesia is a separate country).
  [/\bguam\b|\baga[nñ]a\b|\bhag[aå]t[nñ]a\b/, "Guam"],
  // Nepal — country + the two unambiguous Nepali cities. Bare "himalayan" is
  // excluded: the Himalaya span India/Bhutan/Tibet too, and inferCountry() is
  // first-match with USA as the default fallthrough.
  [/\b(nepal|kathmandu|katmandu|pokhara)\b/, "Nepal"],
  // Cambodia — country + capital. Both tokens are unambiguous; inferCountry() is
  // first-match with USA as the default fallthrough.
  [/\b(cambodia|phnom\s*penh)\b/, "Cambodia"],
  // Laos — country + capital. Both unambiguous (no US namesakes).
  [/\b(laos|lao pdr|vientiane)\b/, "Laos"],
  // Barbados — country + capital. Both tokens are unambiguous; inferCountry() is
  // first-match with USA as the default fallthrough.
  [/\b(barbados|bridgetown)\b/, "Barbados"],
  // Jamaica — country name only, with the US "Jamaica Plain, MA" / "Jamaica, Queens,
  // NY" neighborhoods excluded. "kingston" is OMITTED (Kingston, ON / NY / TN).
  // inferCountry() is first-match with USA as the default fallthrough.
  [/\bjamaica\b(?! plain)(?!,? (?:ny|queens|new york)\b)/, "Jamaica"],
  // Grenada — country + Carriacou. "Grenada" is also a town in Mississippi
  // (Grenada, MS), so that US form is excluded; "st george's" is omitted (common
  // worldwide). inferCountry() is first-match with USA as the default fallthrough.
  [/\bgrenada\b(?!,? (?:ms|mississippi)\b)|\bcarriacou\b/, "Grenada"],
  // Serbia — country name + native spelling only. "belgrade" is OMITTED because it
  // doubles as US place names (Belgrade, MT / Belgrade, ME); "serbia"/"beograd" are
  // unambiguous. inferCountry() is first-match with USA as the default fallthrough.
  [/\b(serbia|srbija|beograd)\b/, "Serbia"],
  // Croatia — "zagreb" is kept: unlike "belgrade"/"prague" it names no US or
  // other-country place, so it can't misroute. Native spelling "hrvatska" too.
  [/\b(croatia|hrvatska|zagreb)\b/, "Croatia"],
  // Czech Republic — country-name tokens only. "prague" is OMITTED because it
  // doubles as US place names (Prague, OK / Prague, NE); "czech"/"czechia"/"praha"
  // are unambiguous. inferCountry() is first-match with USA as the default fallthrough.
  [/\b(czech|czechia|praha)\b/, "Czech Republic"],
  // Cyprus — country + Larnaca / Nicosia (Lefkosia). All tokens are unambiguous (no US namesakes);
  // inferCountry() is first-match with USA as the default fallthrough.
  [/\b(cyprus|larnaca|nicosia|lefkosia)\b/, "Cyprus"],
  // Sierra Leone — country-name token only. "freetown" is OMITTED (Freetown, MA/IN
  // collisions) and bare "sierra" is OMITTED (Sierra Vista, AZ + the kennel's own
  // "Sierra H4" name). "sierra leone" is unambiguous; inferCountry() is first-match
  // with USA as the default fallthrough.
  [/\bsierra leone\b/, "Sierra Leone"],
  // Nigeria — "lagos" is OMITTED (collides with Lagos, Portugal in the Algarve);
  // "nigeria"/"abuja" are unambiguous.
  [/\b(nigeria|abuja)\b/, "Nigeria"],
  // Turkey — bare "turkey" is OMITTED (the bird / "Turkey Creek" / "Turkey Trot"
  // trail names); "türkiye"/"turkiye"/"incirlik"/"adana" are unambiguous.
  [/\b(t[üu]rkiye|incirlik|adana)\b/, "Turkey"],
  // Vietnam — country (+ native) + the two unambiguous metros. None collide with
  // common US place names; inferCountry() is first-match with USA as the default
  // fallthrough. Including "hanoi" also serves the Hanoi H3 sibling onboarding.
  [/\b(vietnam|viet\s*nam|saigon|ho\s*chi\s*minh|hanoi)\b/, "Vietnam"],
  // Sri Lanka — country + capital. Both tokens are unambiguous (no notable US
  // "Colombo"); inferCountry() is first-match with USA as the default fallthrough.
  // "Ceylon" deliberately excluded — Ceylon, MN collides; kept only as a region alias.
  [/\b(sri\s*lanka|colombo)\b/, "Sri Lanka"],
  // India — country + Mumbai. "india"/"mumbai" have no US namesake. Bare "bombay"
  // is NOT matched (Bombay Beach, CA / Bombay, NY would mis-resolve since
  // inferCountry defaults to USA); only the kennel-brand forms "Bombay H3" /
  // "Bombay Hash" do. inferCountry() is first-match with USA as the fallthrough.
  [/\b(india|mumbai)\b|\bbombay\s+(?:h3|hash|hhh)\b/, "India"],
  // United Arab Emirates — country + emirates. All tokens are unambiguous (no
  // notable US "Dubai"/"Emirates"); inferCountry() is first-match with USA as
  // the default fallthrough. Maps to the canonical country NAME, not "AE".
  [/\b(united arab emirates|uae|dubai|abu dhabi|emirates)\b/, "United Arab Emirates"],
  // Oman — country + capital. "muscat" alone could be the grape, but there is no US
  // place of that name; inferCountry() is first-match with USA as the fallthrough.
  [/\b(oman|muscat)\b/, "Oman"],
  [/\b(saudi arabia|saudi|riyadh|ksa)\b/, "Saudi Arabia"], // unambiguous tokens only — NOT bare "sa" (South Australia)
  // CJK branch: `\b` is ASCII-only, so Chinese-only location text (e.g. the
  // "新北市, 台灣" venue field on TwH3 events) needs explicit token matching.
  // `[台臺]` unifies the common/formal Tai- forms (台灣/臺灣, 台北/臺北, etc.).
  // `douliu`/`yunlin` are unambiguous; the CJK 斗六 must ride the CJK alternation
  // (\b is ASCII-only and can't bound CJK characters).
  [/\b(taiwan|taipei|new taipei|formosa|kaohsiung|taichung|tainan|taoyuan|douliu|yunlin)\b|[台臺][灣北中南]|新北|高雄|桃園|斗六/, "Taiwan"],
  [/\b(thailand|bangkok|pattaya|chiang mai|chiang rai|phuket|hua hin|samui|krabi)\b/, "Thailand"],
  // Include the venue city (Parañaque) so venue-derived inference resolves;
  // without this, "Manila"/"Philippines" text falls through to "USA".
  [/\b(philippines|manila|maynila|para[ñn]aque|cebu|olongapo|subic|puerto galera|mindoro)\b/, "Philippines"],
  // seoulhash.com is all-English so the ASCII rule suffices; the Hangul branch
  // (서울/한국/대한민국) is defensive (`\b` is ASCII-only, can't bound CJK). No
  // North Korea kennels, so the bare "korea" token is safe.
  [/\b(south korea|korea|seoul)\b|서울|한국|대한민국/, "South Korea"],
  [/\b(hong kong|kowloon|lantau|new territories|wan\s?chai|sai kung|sek kong)\b/, "Hong Kong"],
  // Placed AFTER Hong Kong / Taiwan so HK and Taiwan tokens resolve to their own
  // regions first. "Republic of China" (=Taiwan) contains "China" and would match
  // here, but real Taiwan events carry "Taiwan"/台 tokens and resolve via the earlier
  // Taiwan rule. Bare CJK tokens (no \W boundaries) match the adjacent Taiwan rule's
  // convention; \b is ASCII-only so it can't bound CJK anyway.
  [/\b(china|shanghai|beijing|guangzhou|shenzhen)\b|上海|中国/, "China"],
  [/\b(malaysia|kuala lumpur|\bkl\b|petaling|penang|pulau pinang|george town|selangor|johor|sabah|sarawak|melaka|malacca|ipoh|kuching|kota kinabalu|miri|kelana jaya|butterworth|kluang)\b/, "Malaysia"],
  [/\b(new zealand|aotearoa|christchurch|otepoti|tokoroa|whangarei|whakatane|invercargill|dunedin|tauranga|rotorua|hibiscus coast|coromandel|manawat[uū])\b/, "New Zealand"],
  [/\b(auckland|wellington|hamilton|nelson|napier|hastings|palmerston north|new plymouth),\s*nz\b/, "New Zealand"],
  [/\b(kenya|nairobi|mombasa|kisumu)\b/, "Kenya"],
  [/\b(bali|indonesia|denpasar|bandung|lembang)\b/, "Indonesia"],
  [/\b(paraguay|asuncion|asunción|luque)\b/, "Paraguay"],
  [/\b(suriname|surinam|paramaribo)\b/, "Suriname"],
  // "rio de janeiro" only — bare `rio` would misroute US places (Rio WI / Rio Grande / Rio Rancho NM).
  [/\b(brazil|brasil|bras[ií]lia|são paulo|sao paulo|rio de janeiro)\b/, "Brazil"],
  // Mexico — guard "New Mexico" (US state, Albuquerque) to USA BEFORE the Mexico rule
  // fires (first-match-wins), since \bmexico\b would otherwise match "New Mexico".
  [/\bnew mexico\b/, "USA"],
  [/\bm[eé]xico\b|\bcdmx\b|\bciudad de m[eé]xico\b/, "Mexico"],
];

/** Infer country from region name heuristics. Defaults to "USA". */
export function inferCountry(name: string): string {
  const lower = name.toLowerCase();
  for (const [pattern, country] of COUNTRY_INFERENCE_RULES) {
    if (pattern.test(lower)) return country;
  }
  return "USA";
}

/** Build a short abbreviation from a region name (up to 4 chars). */
export function buildAbbrev(name: string): string {
  const words = name.split(/[\s,]+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.map((w) => w[0]).join("").toUpperCase().slice(0, 4);
}

/** Default pin color for unknown regions. */
export const DEFAULT_PIN_COLOR = "#6b7280"; // gray-500

// ── State group mapping (region name → display group for /kennels directory) ──

const STATE_GROUP_MAP: Record<string, string> = {
  // D.C. Metro (cross-state corridor)
  "Washington, DC": "D.C. Metro",
  "Northern Virginia": "D.C. Metro",
  "Baltimore, MD": "D.C. Metro",
  "Frederick, MD": "D.C. Metro",
  "Fredericksburg, VA": "D.C. Metro",
  "Southern Maryland": "D.C. Metro",
  "Jefferson County, WV": "D.C. Metro",
  // New York
  "New York City, NY": "New York",
  "Long Island, NY": "New York",
  "Syracuse, NY": "New York",
  "Capital District, NY": "New York",
  "Ithaca, NY": "New York",
  "Rochester, NY": "New York",
  "Buffalo, NY": "New York",
  // New Jersey
  "North NJ": "New Jersey",
  "New Jersey": "New Jersey",
  // Pennsylvania
  "Philadelphia, PA": "Pennsylvania",
  "Pittsburgh, PA": "Pennsylvania",
  "State College, PA": "Pennsylvania",
  "Lehigh Valley, PA": "Pennsylvania",
  "Reading, PA": "Pennsylvania",
  "Harrisburg, PA": "Pennsylvania",
  // Delaware
  "Wilmington, DE": "Delaware",
  // Massachusetts
  "Boston, MA": "Massachusetts",
  "Pioneer Valley, MA": "Massachusetts",
  // New England (state = metro)
  "Vermont": "Vermont",
  "Connecticut": "Connecticut",
  "Rhode Island": "Rhode Island",
  "Portland, ME": "Maine",
  // Virginia (non-DMV)
  "Richmond, VA": "Virginia",
  "Hampton Roads, VA": "Virginia",
  "Charlottesville, VA": "Virginia",
  "Lynchburg, VA": "Virginia",
  // Georgia
  "Atlanta, GA": "Georgia",
  "Savannah, GA": "Georgia",
  "Augusta, GA": "Georgia",
  "Macon, GA": "Georgia",
  "Columbus, GA": "Georgia",
  "Rome, GA": "Georgia",
  // North Carolina
  "Raleigh, NC": "North Carolina",
  "Charlotte, NC": "North Carolina",
  "Asheville, NC": "North Carolina",
  "Wilmington, NC": "North Carolina",
  "Fayetteville, NC": "North Carolina",
  // South Carolina
  "Charleston, SC": "South Carolina",
  "Columbia, SC": "South Carolina",
  "Greenville, SC": "South Carolina",
  "Myrtle Beach, SC": "South Carolina",
  // Florida
  "Miami, FL": "Florida",
  "Tampa Bay, FL": "Florida",
  "Orlando, FL": "Florida",
  "Gainesville, FL": "Florida",
  "Jacksonville, FL": "Florida",
  "Florida Keys": "Florida",
  "Florida Panhandle": "Florida",
  "Daytona Beach, FL": "Florida",
  "Tallahassee, FL": "Florida",
  // Texas
  "Austin, TX": "Texas",
  "Houston, TX": "Texas",
  "Dallas-Fort Worth, TX": "Texas",
  "San Antonio, TX": "Texas",
  "Corpus Christi, TX": "Texas",
  "Killeen, TX": "Texas",
  "El Paso": "Texas",
  // Illinois / Chicagoland
  "Chicago, IL": "Illinois + NW Indiana",
  "South Shore, IN": "Illinois + NW Indiana",
  // California
  "San Francisco, CA": "California",
  "Oakland, CA": "California",
  "San Jose, CA": "California",
  "Marin County, CA": "California",
  "San Diego, CA": "California",
  "Sacramento, CA": "California",
  "Santa Cruz, CA": "California",
  "Los Angeles, CA": "California",
  "Long Beach, CA": "California",
  "Orange County, CA": "California",
  "San Luis Obispo, CA": "California",
  // Ohio
  "Columbus, OH": "Ohio",
  "Cincinnati, OH": "Ohio",
  "Dayton, OH": "Ohio",
  "Cleveland, OH": "Ohio",
  "Akron, OH": "Ohio",
  // Washington
  "Seattle, WA": "Washington",
  "Tacoma, WA": "Washington",
  "Olympia, WA": "Washington",
  "Bremerton, WA": "Washington",
  // Oregon
  "Portland, OR": "Oregon",
  "Salem, OR": "Oregon",
  "Eugene, OR": "Oregon",
  "Bend, OR": "Oregon",
  // Idaho
  "Boise, ID": "Idaho",
  // Montana
  "Missoula, MT": "Montana",
  "Denver, CO": "Colorado",
  "Boulder, CO": "Colorado",
  "Fort Collins, CO": "Colorado",
  "Colorado Springs, CO": "Colorado",
  "Minneapolis, MN": "Minnesota",
  // Michigan
  "Detroit, MI": "Michigan",
  "Lansing, MI": "Michigan",
  // Arizona
  "Phoenix, AZ": "Arizona",
  "Tucson, AZ": "Arizona",
  // Hawaii
  "Honolulu, HI": "Hawaii",
  // United Kingdom
  "London": "United Kingdom",
  "South West London": "United Kingdom",
  "Surrey": "United Kingdom",
  "Old Coulsdon": "United Kingdom",
  "Enfield": "United Kingdom",
  "Barnes": "United Kingdom",
  "West London": "United Kingdom",
  // Scotland
  "Edinburgh": "Scotland",
  "Glasgow": "Scotland",
  "Aberdeen": "Scotland",
  // England (outside London)
  "Bristol": "United Kingdom",
  "Newcastle": "United Kingdom",
  "Plymouth": "United Kingdom",
  "South Hams": "United Kingdom",
  "Exeter": "United Kingdom",
  "Torbay": "United Kingdom",
  "East Midlands": "United Kingdom",
  "Bedford": "United Kingdom",
  "Hertfordshire": "United Kingdom",
  "Bicester": "United Kingdom",
  "Essex": "United Kingdom",
  "Shropshire": "United Kingdom",
  "Cambridge": "United Kingdom",
  "Milton Keynes": "United Kingdom",
  "High Wycombe": "United Kingdom",
  "Winchester": "United Kingdom",
  "Oxford": "United Kingdom",
  "Aldershot": "United Kingdom",
  "Warwick": "United Kingdom",
  "Malvern": "United Kingdom",
  "Cotswolds": "United Kingdom",
  "Chichester": "United Kingdom",
  "Lancaster": "United Kingdom",
  "Swindon": "United Kingdom",
  "Cornwall": "United Kingdom",
  "Kidderminster": "United Kingdom",
  "Sheffield": "United Kingdom",
  "Leeds": "United Kingdom",
  "Manchester": "United Kingdom",
  "Norfolk": "United Kingdom",
  "Liverpool": "United Kingdom",
  "Birmingham": "United Kingdom",
  // Ireland
  "Dublin": "Ireland",
  // Germany
  "Berlin": "Germany",
  "Stuttgart": "Germany",
  "Kaiserslautern": "Germany",
  "Munich": "Germany",
  "Frankfurt": "Germany",
  "Hamburg": "Germany",
  "Nuremberg": "Germany",
  "Hannover": "Germany",
  // Japan
  "Tokyo": "Japan",
  "Kansai": "Japan",
  "Okinawa": "Japan",
  // Taiwan (country → metro)
  "Taipei": "Taiwan",
  "Kaohsiung": "Taiwan",
  "Taichung": "Taiwan",
  "Taoyuan": "Taiwan",
  "Douliu": "Taiwan",
  // China (country → metro)
  "Shanghai": "China",
  // Thailand
  "Bangkok": "Thailand",
  "Pattaya": "Thailand",
  "Chiang Mai": "Thailand",
  "Phuket": "Thailand",
  "Hua Hin": "Thailand",
  "Chiang Rai": "Thailand",
  "Koh Samui": "Thailand",
  "Krabi": "Thailand",
  // Philippines
  "Manila": "Philippines",
  "Cebu": "Philippines",
  "Subic Bay": "Philippines",
  "Puerto Galera": "Philippines",
  // South Korea
  "Seoul": "South Korea",
  // Belgium
  "Brussels": "Belgium",
  // Spain
  "Costa del Sol": "Spain",
  "Madrid": "Spain",
  // France
  "Paris": "France",
  "Toulouse": "France",
  "Lyon": "France",
  "Montpellier": "France",
  // Hungary
  "Budapest": "Hungary",
  "Bucharest": "Romania",
  "Warsaw": "Poland",
  "Poznan": "Poland",
  // Nepal
  "Kathmandu": "Nepal",
  // Cambodia
  "Phnom Penh": "Cambodia",
  // Laos
  "Vientiane": "Laos",
  // Barbados
  "Bridgetown": "Barbados",
  // Jamaica
  "Kingston": "Jamaica",
  // Grenada
  "St George's": "Grenada",
  // Serbia
  "Belgrade": "Serbia",
  // Croatia
  "Zagreb": "Croatia",
  "Prague": "Czech Republic",
  // Cyprus
  "Larnaca": "Cyprus",
  "Nicosia": "Cyprus",
  "Freetown": "Sierra Leone",
  "Abuja": "Nigeria",
  "Adana": "Turkey",
  // Vietnam
  "Ho Chi Minh City": "Vietnam",
  "Hanoi": "Vietnam",
  // Sri Lanka
  "Colombo": "Sri Lanka",
  // India — metro "Mumbai" resolves via STATE_GROUP_MAP first (2-level
  // COUNTRY → METRO), so the country-group key "India" is reachable below.
  "Mumbai": "India",
  // United Arab Emirates
  "Dubai": "United Arab Emirates",
  "Muscat": "Oman",
  "Riyadh": "Saudi Arabia",
  // Portugal
  "Lisbon": "Portugal",
  "Porto": "Portugal",
  "Algarve": "Portugal",
  // Louisiana
  "New Orleans, LA": "Louisiana",
  // Tennessee
  "Nashville, TN": "Tennessee",
  "Memphis, TN": "Tennessee",
  "Chattanooga, TN": "Tennessee",
  // Missouri
  "Kansas City, MO": "Missouri",
  "St. Louis, MO": "Missouri",
  // Kansas
  "Wichita, KS": "Kansas",
  "Lawrence, KS": "Kansas",
  // Wisconsin
  "Madison, WI": "Wisconsin",
  "Milwaukee, WI": "Wisconsin",
  // New Mexico
  "Albuquerque, NM": "New Mexico",
  // Alabama
  "Mobile, AL": "Alabama",
  "Birmingham, AL": "Alabama",
  "Enterprise, AL": "Alabama",
  // Indiana
  "Indianapolis, IN": "Indiana",
  "Bloomington, IN": "Indiana",
  // West Virginia
  "Morgantown, WV": "West Virginia",
  // Arkansas
  "Little Rock, AR": "Arkansas",
  // Nevada
  "Las Vegas, NV": "Nevada",
  "Reno, NV": "Nevada",
  // Utah
  "Salt Lake City, UT": "Utah",
  // Canada
  "Montreal, QC": "Quebec",
  "Ottawa, ON": "Ontario",
  "Toronto, ON": "Ontario",
  "Calgary, AB": "Alberta",
  "Edmonton, AB": "Alberta",
  "Victoria, BC": "British Columbia",
  // Netherlands
  "Amsterdam": "Netherlands",
  "The Hague": "Netherlands",
  // Denmark
  "Copenhagen": "Denmark",
  // Sweden
  "Stockholm": "Sweden",
  // Norway
  "Oslo": "Norway",
  // Switzerland
  "Zürich": "Switzerland",
  "Winterthur": "Switzerland",
  "Basel": "Switzerland",
  "Geneva": "Switzerland",
  // Austria
  "Vienna": "Austria",
  // Malaysia — Kuala Lumpur is a Federal Territory (state-equivalent),
  // NOT part of Selangor. Penang Island is a metro under Penang state.
  "Kuala Lumpur, MY": "Kuala Lumpur, MY",
  "Penang Island, MY": "Penang",
  "Selangor": "Selangor",
  "Penang": "Penang",
  // Malaysia Phase 2 — Sarawak, Sabah, Perak, Johor states + metros
  "Sarawak": "Sarawak",
  "Kuching, MY": "Sarawak",
  "Sabah": "Sabah",
  "Kota Kinabalu, MY": "Sabah",
  "Perak": "Perak",
  "Ipoh, MY": "Perak",
  "Johor": "Johor",
  "Johor Bahru, MY": "Johor",
  "Butterworth, MY": "Penang",
  // Australia — ACT is a Federal Territory (state-equivalent), NOT part
  // of NSW. WA and NT each own one metro (Perth / Darwin). ACT has no
  // separate metro — kennels attach directly to the state.
  "Western Australia": "Western Australia",
  "Northern Territory": "Northern Territory",
  "Australian Capital Territory": "Australian Capital Territory",
  "New South Wales": "New South Wales",
  "South Australia": "South Australia",
  "Queensland": "Queensland",
  "Victoria": "Victoria",
  "Tasmania": "Tasmania",
  "Perth, WA": "Western Australia",
  "Darwin, NT": "Northern Territory",
  "Sydney, NSW": "New South Wales",
  "Adelaide, SA": "South Australia",
  "Gold Coast, QLD": "Queensland",
  "Melbourne, VIC": "Victoria",
  "Devonport, TAS": "Tasmania",
  // New Zealand — country → metro (Singapore/Hong Kong pattern; no state-province intermediate)
  "Auckland, NZ": "New Zealand",
  "Wellington, NZ": "New Zealand",
  "Christchurch, NZ": "New Zealand",
  "Hamilton, NZ": "New Zealand",
  // Kenya — country → metro (no state-province intermediate)
  "Nairobi": "Kenya",
  // Indonesia — country → metro (no state-province intermediate)
  "Bali": "Indonesia",
  "Bandung": "Indonesia",
  // Paraguay — country → metro (no state-province intermediate)
  "Asunción": "Paraguay",
  // Suriname — country → metro (no state-province intermediate)
  "Paramaribo": "Suriname",
  // Brazil — country → metro (no state-province intermediate)
  "Brasília": "Brazil",
  "São Paulo": "Brazil",
  "Rio de Janeiro": "Brazil",
  // Mexico — country → metro (no state-province intermediate)
  "Mexico City": "Mexico",
};

/** Get the state/country group for a region name (for kennel directory grouping). */
export function getStateGroup(regionName: string): string {
  return STATE_GROUP_MAP[regionName] ?? regionName;
}

/** Group metro region names by state using STATE_GROUP_MAP. */
export function groupRegionsByState(regions: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const region of regions) {
    const state = getStateGroup(region);
    const metros = map.get(state) ?? [];
    metros.push(region);
    map.set(state, metros);
  }
  return map;
}

/** Expand state-level and country-level selections to metro region names. */
export function expandRegionSelections(
  selectedRegions: string[],
  regionsByState: Map<string, string[]>,
): Set<string> {
  const expanded = new Set<string>();
  for (const r of selectedRegions) {
    if (r.startsWith("country:")) {
      const countryName = r.slice(8);
      // Expand to all metros in all states belonging to this country
      for (const [state, metros] of regionsByState) {
        if (getCountryGroup(state) === countryName) {
          for (const m of metros) expanded.add(m);
        }
      }
    } else if (r.startsWith("state:")) {
      const metros = regionsByState.get(r.slice(6)) ?? [];
      for (const m of metros) expanded.add(m);
    } else {
      expanded.add(r);
    }
  }
  return expanded;
}

/** Strip "state:" or "country:" prefix from a region selection key for display. */
export function regionDisplayName(regionKey: string): string {
  if (regionKey.startsWith("state:")) return regionKey.slice(6);
  if (regionKey.startsWith("country:")) return regionKey.slice(8);
  return regionKey;
}

// ── Country group mapping (state group → country for 3-level region hierarchy) ──

const COUNTRY_GROUP_MAP: Record<string, string> = {
  // US states
  "D.C. Metro": "United States",
  "New York": "United States",
  "New Jersey": "United States",
  "Pennsylvania": "United States",
  "Delaware": "United States",
  "Massachusetts": "United States",
  "Vermont": "United States",
  "Connecticut": "United States",
  "Rhode Island": "United States",
  "Maine": "United States",
  "Virginia": "United States",
  "Georgia": "United States",
  "North Carolina": "United States",
  "South Carolina": "United States",
  "Florida": "United States",
  "Texas": "United States",
  "Illinois + NW Indiana": "United States",
  "Illinois": "United States",
  "Maryland": "United States",
  "California": "United States",
  "Ohio": "United States",
  "Washington": "United States",
  "Oregon": "United States",
  "Idaho": "United States",
  "Montana": "United States",
  "Colorado": "United States",
  "Minnesota": "United States",
  "Michigan": "United States",
  "Arizona": "United States",
  "Hawaii": "United States",
  "Louisiana": "United States",
  "Tennessee": "United States",
  "Missouri": "United States",
  "Kansas": "United States",
  "Wisconsin": "United States",
  "New Mexico": "United States",
  "Alabama": "United States",
  "Indiana": "United States",
  "West Virginia": "United States",
  "Arkansas": "United States",
  "Nevada": "United States",
  "Utah": "United States",
  // Canada
  "Alberta": "Canada",
  "British Columbia": "Canada",
  "Ontario": "Canada",
  "Quebec": "Canada",
  "Victoria, BC": "Canada",
  // International (state group name = country name)
  "United Kingdom": "United Kingdom",
  "Scotland": "United Kingdom",
  "Ireland": "Ireland",
  "Germany": "Germany",
  "Japan": "Japan",
  "Belgium": "Belgium",
  "Spain": "Spain",
  // France — metro "Paris" resolves via STATE_GROUP_MAP first, so only the
  // state-group key "France" is reachable here (mirrors the Spain precedent).
  "France": "France",
  // Hungary — metro "Budapest" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Hungary" is reachable here (mirrors the Portugal precedent).
  "Hungary": "Hungary",
  "Romania": "Romania",
  // Poland — metro "Warsaw" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Poland" is reachable here (mirrors the Hungary precedent).
  "Poland": "Poland",
  // Nepal — metro "Kathmandu" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Nepal" is reachable here (mirrors the Poland precedent).
  "Nepal": "Nepal",
  // Cambodia — metro "Phnom Penh" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Cambodia" is reachable here (mirrors the Nepal precedent).
  "Cambodia": "Cambodia",
  "Laos": "Laos",
  // Barbados — metro "Bridgetown" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Barbados" is reachable here (mirrors the Cambodia precedent).
  "Barbados": "Barbados",
  "Jamaica": "Jamaica",
  "Grenada": "Grenada",
  // Serbia — metro "Belgrade" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Serbia" is reachable here (mirrors the Barbados precedent).
  "Serbia": "Serbia",
  // Croatia — metro "Zagreb" resolves via STATE_GROUP_MAP first (Serbia precedent).
  "Croatia": "Croatia",
  // Czech Republic / Sierra Leone — metro "Prague"/"Freetown" resolves via
  // STATE_GROUP_MAP first, so only the country-group key is reachable here
  // (mirrors the Serbia precedent; a metro-name key would be a dead no-op —
  // see hc-batch-4/-6 retros).
  "Czech Republic": "Czech Republic",
  "Cyprus": "Cyprus",
  "Sierra Leone": "Sierra Leone",
  "Nigeria": "Nigeria",
  "Turkey": "Turkey",
  // Vietnam — metro "Ho Chi Minh City" resolves via STATE_GROUP_MAP first, so only
  // the country-group key "Vietnam" is reachable here (mirrors the Cambodia precedent).
  "Vietnam": "Vietnam",
  // Sri Lanka — metro "Colombo" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Sri Lanka" is reachable here (mirrors the Vietnam precedent).
  "Sri Lanka": "Sri Lanka",
  // India — metro "Mumbai" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "India" is reachable here (mirrors the Sri Lanka precedent).
  "India": "India",
  // United Arab Emirates — metro "Dubai" resolves via STATE_GROUP_MAP first, so
  // only the country-group key is reachable here (mirrors the Sri Lanka precedent).
  "United Arab Emirates": "United Arab Emirates",
  "Oman": "Oman",
  "Saudi Arabia": "Saudi Arabia", // metro "Riyadh" resolves via STATE_GROUP_MAP first, so only the country key is needed
  // Portugal — metro "Lisbon" resolves via STATE_GROUP_MAP first, so only the
  // country-group key "Portugal" is reachable here (mirrors the Spain/France precedent).
  "Portugal": "Portugal",
  "Netherlands": "Netherlands",
  "Denmark": "Denmark",
  "Sweden": "Sweden",
  "Norway": "Norway",
  "Switzerland": "Switzerland",
  "Austria": "Austria",
  "Singapore": "Singapore",
  "Guam": "Guam",
  "Taiwan": "Taiwan",
  // China — country → metro (both names map to the China group)
  "China": "China",
  "Shanghai": "China",
  "Thailand": "Thailand",
  "Bangkok": "Thailand",
  "Pattaya": "Thailand",
  "Chiang Mai": "Thailand",
  "Phuket": "Thailand",
  "Hua Hin": "Thailand",
  "Chiang Rai": "Thailand",
  "Koh Samui": "Thailand",
  "Krabi": "Thailand",
  "Philippines": "Philippines",
  "Manila": "Philippines",
  "South Korea": "South Korea",
  "Seoul": "South Korea",
  "Hong Kong": "Hong Kong",
  // Malaysia — state groups (per feedback_country_group_map memory: both
  // state names AND metro names need explicit entries).
  "Selangor": "Malaysia",
  "Penang": "Malaysia",
  "Kuala Lumpur, MY": "Malaysia",
  "Penang Island, MY": "Malaysia",
  // Malaysia Phase 2 — Sarawak, Sabah, Perak, Johor + metros
  "Sarawak": "Malaysia",
  "Kuching, MY": "Malaysia",
  "Sabah": "Malaysia",
  "Kota Kinabalu, MY": "Malaysia",
  "Perak": "Malaysia",
  "Ipoh, MY": "Malaysia",
  "Johor": "Malaysia",
  "Johor Bahru, MY": "Malaysia",
  "Butterworth, MY": "Malaysia",
  // Australia — both states and metros need entries (per
  // feedback_country_group_map memory). ACT has no separate metro.
  "Western Australia": "Australia",
  "Northern Territory": "Australia",
  "Australian Capital Territory": "Australia",
  "New South Wales": "Australia",
  "South Australia": "Australia",
  "Queensland": "Australia",
  "Victoria": "Australia",
  "Tasmania": "Australia",
  "Perth, WA": "Australia",
  "Darwin, NT": "Australia",
  "Sydney, NSW": "Australia",
  "Adelaide, SA": "Australia",
  "Gold Coast, QLD": "Australia",
  "Melbourne, VIC": "Australia",
  "Devonport, TAS": "Australia",
  // New Zealand — country → metro (Singapore/Hong Kong pattern; no state-province intermediate)
  "New Zealand": "New Zealand",
  "Auckland, NZ": "New Zealand",
  "Wellington, NZ": "New Zealand",
  "Christchurch, NZ": "New Zealand",
  "Hamilton, NZ": "New Zealand",
  // Kenya — both the country-level region and its metro map to "Kenya"
  "Kenya": "Kenya",
  "Nairobi": "Kenya",
  // Indonesia — both the country-level region and its metro map to "Indonesia"
  "Indonesia": "Indonesia",
  "Bali": "Indonesia",
  "Bandung": "Indonesia",
  // Paraguay — both the country-level region and its metro map to "Paraguay"
  "Paraguay": "Paraguay",
  "Asunción": "Paraguay",
  // Suriname — country-group key (metro "Paramaribo" resolves via STATE_GROUP_MAP first)
  "Suriname": "Suriname",
  // Brazil — both the country-level region and its metro map to "Brazil"
  "Brazil": "Brazil",
  "Brasília": "Brazil",
  // Mexico — both the country-level region and its metro map to "Mexico"
  "Mexico": "Mexico",
  "Mexico City": "Mexico",
};

/** Get the country for a state group name (for 3-level region hierarchy). */
export function getCountryGroup(stateGroup: string): string {
  const country = COUNTRY_GROUP_MAP[stateGroup];
  if (!country && typeof console !== "undefined") {
    console.warn(`[region] Unmapped state group "${stateGroup}" — defaulting to "United States". Add it to COUNTRY_GROUP_MAP.`);
  }
  return country ?? "United States";
}

/** Group metro region names into a 3-level hierarchy: country → state → metros. */
export function groupRegionsByCountry(
  regions: string[],
): Map<string, Map<string, string[]>> {
  const byState = groupRegionsByState(regions);
  const result = new Map<string, Map<string, string[]>>();
  for (const [state, metros] of byState) {
    const country = getCountryGroup(state);
    let stateMap = result.get(country);
    if (!stateMap) {
      stateMap = new Map<string, string[]>();
      result.set(country, stateMap);
    }
    stateMap.set(state, metros);
  }
  return result;
}

/** Map country short codes (from URL params) to full country names. */
const COUNTRY_CODE_TO_NAME: Record<string, string> = {
  USA: "United States",
  US: "United States",
  UK: "United Kingdom",
  GB: "United Kingdom",
  IE: "Ireland",
  DE: "Germany",
  JP: "Japan",
  BE: "Belgium",
  ES: "Spain",
  FR: "France",
  HU: "Hungary",
  RO: "Romania",
  PL: "Poland",
  NP: "Nepal",
  KH: "Cambodia",
  LA: "Laos",
  BB: "Barbados",
  JM: "Jamaica",
  GD: "Grenada",
  RS: "Serbia",
  HR: "Croatia",
  CZ: "Czech Republic",
  CY: "Cyprus",
  VN: "Vietnam",
  LK: "Sri Lanka",
  IN: "India",
  AE: "United Arab Emirates",
  OM: "Oman",
  SA: "Saudi Arabia",
  PT: "Portugal",
  NL: "Netherlands",
  DK: "Denmark",
  SE: "Sweden",
  NO: "Norway",
  CH: "Switzerland",
  AT: "Austria",
  AU: "Australia",
  CA: "Canada",
  SG: "Singapore",
  GU: "Guam",
  TW: "Taiwan",
  CN: "China",
  TH: "Thailand",
  PH: "Philippines",
  KR: "South Korea",
  HK: "Hong Kong",
  MY: "Malaysia",
  NZ: "New Zealand",
  KE: "Kenya",
  SL: "Sierra Leone",
  NG: "Nigeria",
  TR: "Turkey",
  ID: "Indonesia",
  PY: "Paraguay",
  BR: "Brazil",
  SR: "Suriname",
  MX: "Mexico",
};

/** All canonical country names used in COUNTRY_GROUP_MAP values. */
const KNOWN_COUNTRY_NAMES = new Set(Object.values(COUNTRY_GROUP_MAP));

/** Convert a country code or name to the canonical country name used in region selections. */
export function resolveCountryName(codeOrName: string): string | null {
  // Try exact code match first
  const byCode = COUNTRY_CODE_TO_NAME[codeOrName] ?? COUNTRY_CODE_TO_NAME[codeOrName.toUpperCase()];
  if (byCode) return byCode;
  // Fallback: try matching as a full country name (case-insensitive)
  for (const name of KNOWN_COUNTRY_NAMES) {
    if (name.toLowerCase() === codeOrName.toLowerCase()) return name;
  }
  return null;
}
