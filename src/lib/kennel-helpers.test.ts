import { describe, expect, it } from "vitest";
import { parentKennelDisplay } from "./kennel-helpers";

describe("parentKennelDisplay", () => {
  it("links a visible parent by name", () => {
    expect(
      parentKennelDisplay("svh3", { slug: "svh3", shortName: "SVH3", isHidden: false }),
    ).toEqual({ text: "SVH3", href: "/kennels/svh3" });
  });

  it("shows a hidden parent's name without a link (#3152)", () => {
    expect(
      parentKennelDisplay("sech3", { slug: "sech3", shortName: "Secession H3", isHidden: true }),
    ).toEqual({ text: "Secession H3", href: null });
  });

  it("uses the parent's slug, not its code, in the link", () => {
    expect(
      parentKennelDisplay("bh3-barbados", { slug: "barbados-h3", shortName: "Barbados H3", isHidden: false }),
    ).toEqual({ text: "Barbados H3", href: "/kennels/barbados-h3" });
  });

  it("falls back to the stored code when no kennel has it", () => {
    expect(parentKennelDisplay("cheshire-h3", null)).toEqual({ text: "cheshire-h3", href: null });
    expect(parentKennelDisplay("cheshire-h3", undefined)).toEqual({ text: "cheshire-h3", href: null });
  });
});
