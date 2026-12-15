/**
 * Self-hosted fonts: Outfit, Sora and JetBrains Mono.
 *
 * Why not `next/font/google`: it downloads the fonts from Google at build time,
 * and when that request failed the whole build failed ("Can't resolve
 * '@vercel/turbopack-next/internal/font/google/font'"), twice on previews and
 * once on production (#3673). These are the same woff2 files Google served,
 * byte for byte, committed beside their SIL OFL 1.1 licence texts.
 *
 * Shape (kept identical to what `next/font/google` generated):
 * - One call per subset file, each with the subset's `unicode-range`, so the
 *   browser fetches Latin-extended, Cyrillic, Greek or Vietnamese only when a
 *   page uses those characters. Calls run in Google's order (extended first,
 *   Latin last) because the ranges overlap and the later face wins.
 * - Only the Latin file of each family is preloaded.
 * - The family name is set with `declarations`, not derived from the constant
 *   name, because `map-utils.ts` and `ClusteredMarkers.tsx` name
 *   'JetBrains Mono' directly. That is also why the `--font-*` variables and the
 *   metric-matched fallback faces are written by hand in `fonts.css`: a
 *   `variable:` class would point at a family named after the constant, which
 *   has no @font-face. Do not add `variable` or `className` to these calls.
 * - `adjustFontFallback: false` because `fonts.css` carries the fallbacks.
 *
 * To change a font, replace its files with the new release from fonts.gstatic.com
 * (or the family's own repository), keep the licence file with them, and check
 * the `unicode-range` values against the Google Fonts CSS for that release.
 *
 * Importing this module for its side effect (`import "./fonts"` in the root
 * layout) is what emits the @font-face rules and the preload links.
 */
import localFont from "next/font/local";
import "./fonts.css";

export const outfitLatinExt = localFont({
  src: "./outfit/latin-ext.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Outfit" },
    { prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

export const outfitLatin = localFont({
  src: "./outfit/latin.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Outfit" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

export const soraLatinExt = localFont({
  src: [
    { path: "./sora/latin-ext.woff2", weight: "700", style: "normal" },
    { path: "./sora/latin-ext.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Sora" },
    { prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

export const soraLatin = localFont({
  src: [
    { path: "./sora/latin.woff2", weight: "700", style: "normal" },
    { path: "./sora/latin.woff2", weight: "800", style: "normal" },
  ],
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Sora" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

export const jetbrainsMonoCyrillicExt = localFont({
  src: "./jetbrains-mono/cyrillic-ext.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F" },
  ],
});

export const jetbrainsMonoCyrillic = localFont({
  src: "./jetbrains-mono/cyrillic.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" },
  ],
});

export const jetbrainsMonoGreek = localFont({
  src: "./jetbrains-mono/greek.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF" },
  ],
});

export const jetbrainsMonoVietnamese = localFont({
  src: "./jetbrains-mono/vietnamese.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB" },
  ],
});

export const jetbrainsMonoLatinExt = localFont({
  src: "./jetbrains-mono/latin-ext.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

export const jetbrainsMonoLatin = localFont({
  src: "./jetbrains-mono/latin.woff2",
  weight: "100 800",
  style: "normal",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});
