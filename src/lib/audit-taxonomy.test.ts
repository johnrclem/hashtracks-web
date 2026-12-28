import { readFileSync } from "node:fs";
import { join } from "node:path";

import { AGENT_RULE_SLUGS, AUTOMATED_RULE_SLUGS, PATTERN_SLUGS, RULE_SLUG_VOCABULARY_MD, describePattern, isAgentRuleSlug, isPatternSlug } from "./audit-taxonomy";
import { RULE_SLUG_RE } from "./audit-rule-slug";

describe("audit taxonomy", () => {
  it("has only names the submit endpoint's shape check accepts, each once", () => {
    for (const slug of AGENT_RULE_SLUGS) expect(slug).toMatch(RULE_SLUG_RE);
    expect(new Set(AGENT_RULE_SLUGS).size).toBe(AGENT_RULE_SLUGS.length);
  });

  it("lists exactly the automated audit's rules", () => {
    const source = readFileSync(join(process.cwd(), "src/pipeline/audit-checks.ts"), "utf8");
    const inChecks = [...new Set([...source.matchAll(/rule: "([a-z0-9-]+)"/g)].map((m) => m[1]))].sort((a, b) => a.localeCompare(b));
    expect([...AUTOMATED_RULE_SLUGS].sort((a, b) => a.localeCompare(b))).toEqual(inChecks);
  });

  it.each([
    ["hares-not-read", true, true],
    ["run-number-junk", true, true],
    ["run-missing", true, false],
    ["run-cancel-state", true, false],
    ["run-duplicate", true, true],
    ["schedule-wrong", true, false],
    ["other", true, false],
    ["profile-bundle", true, false],
    ["hare-url", true, false],
    ["hares-theme-leak", false, false],
    ["hares-missing", false, false],
  ])("%s: agent may submit %s, grouped across kennels %s", (slug, allowed, grouped) => {
    expect(isAgentRuleSlug(slug)).toBe(allowed);
    expect(isPatternSlug(slug)).toBe(grouped);
  });

  it("describes a name for an issue title", () => {
    expect(describePattern("run-number-not-read")).toBe("run number: not read");
    expect(describePattern("on-after-junk")).toBe("on after: junk");
    expect(describePattern("run-wrong-kennel")).toBe("run wrong kennel");
  });

  it("prints every grouped name's parts into the prompt", () => {
    for (const part of ["`trail-details`", "`not-read`", "`run-cancel-state`", "`other`", "`profile-bundle`", "`schema-gap`"]) {
      expect(RULE_SLUG_VOCABULARY_MD).toContain(part);
    }
    expect(PATTERN_SLUGS).toHaveLength(13 * 4 + 4);
  });
});
