import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

/**
 * Guards for the self-hosted fonts (see ./index.ts). These read the sources
 * rather than importing them: the font module pulls in `next/font`, which only
 * works inside the Next.js compiler.
 */

const FONTS_DIR = __dirname;
const SRC_DIR = path.join(FONTS_DIR, "..", "..");
const read = (file: string) => readFileSync(path.join(FONTS_DIR, file), "utf8");
const stripComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const indexSource = stripComments(read("index.ts"));
const cssSource = stripComments(read("fonts.css"));
const referencedFiles = [...indexSource.matchAll(/(?:src|path):\s*"\.\/([^"]+\.woff2)"/g)].map(
  (match) => match[1],
);
const uniqueReferencedFiles = [...new Set(referencedFiles)].sort((a, b) => a.localeCompare(b));
const woff2OnDisk = walk(FONTS_DIR)
  .filter((file) => file.endsWith(".woff2"))
  .map((file) => path.relative(FONTS_DIR, file).split(path.sep).join("/"))
  .sort((a, b) => a.localeCompare(b));

describe("self-hosted fonts", () => {
  it("nothing under src imports next/font/google (it fetches from Google at build time)", () => {
    const googleFontImport = /(?:from|import|require\()\s*\(?\s*["']next\/font\/google["']/;
    const offenders = walk(SRC_DIR)
      .filter((file) => /\.(tsx?|jsx?|mjs)$/.test(file))
      .filter((file) => googleFontImport.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(SRC_DIR, file));
    expect(offenders).toEqual([]);
  });

  it("references exactly the woff2 files that are committed", () => {
    expect(uniqueReferencedFiles.length).toBeGreaterThan(0);
    expect(uniqueReferencedFiles).toEqual(woff2OnDisk);
    for (const file of uniqueReferencedFiles) {
      expect(existsSync(path.join(FONTS_DIR, file))).toBe(true);
    }
  });

  it("keeps a SIL OFL licence text next to each family's files", () => {
    const families = new Set(woff2OnDisk.map((file) => file.split("/")[0]));
    expect([...families].sort((a, b) => a.localeCompare(b))).toEqual(["jetbrains-mono", "outfit", "sora"]);
    for (const family of families) {
      const licence = readFileSync(path.join(FONTS_DIR, family, "OFL.txt"), "utf8");
      expect(licence).toContain("SIL OPEN FONT LICENSE Version 1.1");
    }
  });

  it("preloads only the Latin file of each family and sets display swap on every call", () => {
    const calls = indexSource.split("localFont({").length - 1;
    expect(calls).toBe(10);
    expect(indexSource.match(/preload: true/g)).toHaveLength(3);
    expect(indexSource.match(/preload: false/g)).toHaveLength(calls - 3);
    expect(indexSource.match(/display: "swap"/g)).toHaveLength(calls);
    for (const preloaded of indexSource.matchAll(/src: "\.\/([^"]+)",[^]*?preload: (true|false)/g)) {
      expect(preloaded[2] === "true").toBe(preloaded[1].endsWith("/latin.woff2"));
    }
  });

  it("does not use variable/className: they would name a family with no @font-face", () => {
    expect(indexSource).not.toMatch(/\bvariable\s*:/);
    expect(indexSource).not.toMatch(/\.className\b/);
  });

  it("declares the three families that fonts.css and the map markers name", () => {
    const declared = new Set(
      [...indexSource.matchAll(/prop: "font-family", value: "([^"]+)"/g)].map((match) => match[1]),
    );
    expect([...declared].sort((a, b) => a.localeCompare(b))).toEqual(["JetBrains Mono", "Outfit", "Sora"]);
    for (const family of declared) {
      expect(cssSource).toContain(`"${family}", "${family} Fallback"`);
      expect(cssSource).toContain(`font-family: "${family} Fallback"`);
    }
  });

  it("defines every --font-* variable that globals.css reads", () => {
    const globals = readFileSync(path.join(SRC_DIR, "app", "globals.css"), "utf8");
    const used = new Set(
      [...globals.matchAll(/var\((--font-(?:outfit|sora|jetbrains-mono))\)/g)].map((match) => match[1]),
    );
    expect(used.size).toBe(3);
    for (const variable of used) {
      expect(cssSource).toMatch(new RegExp(`body\\s*\\{[^}]*${variable}:`));
    }
  });
});
