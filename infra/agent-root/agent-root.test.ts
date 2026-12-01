/**
 * The agent root's scripts fail closed, and its settings keep the speed bumps (docs/ops/system.md#identity).
 * Runs the real shell scripts in a scratch folder with no config, so nothing reaches GitHub.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(path.join(HERE, file), "utf8");

function scratchRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), "agent-root-"));
  mkdirSync(path.join(root, "bin"));
  cpSync(path.join(HERE, "bin"), path.join(root, "bin"), { recursive: true });
  symlinkSync("agent-gh.sh", path.join(root, "bin", "gh"));
  return root;
}

describe("the gh shim", () => {
  it.each([
    [["api", "user", "--jq", ".login"]],
    [["pr", "list"]],
    [["auth", "git-credential", "get"]],
  ])("runs nothing and prints nothing when it can't mint a token (gh %j)", (args) => {
    const root = scratchRoot();
    const run = spawnSync("bash", [path.join(root, "bin", "gh"), ...args], { encoding: "utf8", input: "" });
    expect(run.status).toBe(97);
    expect(run.stdout).toBe("");
    expect(run.stderr).toMatch(/couldn't mint a HashTracks Agent token/);
  });
});

/** A scratch root whose minter and real gh are stubs: no network, no App. */
function stubbedRoot(): { root: string; ghLog: string } {
  const root = scratchRoot();
  mkdirSync(path.join(root, ".agent"));
  const ghLog = path.join(root, "gh.log");
  const stubMint = path.join(root, "bin", "mint-token.sh");
  writeFileSync(stubMint, '#!/usr/bin/env bash\necho ghs_stub_token\n');
  chmodSync(stubMint, 0o755);
  const realGh = path.join(root, "real-gh");
  writeFileSync(realGh, `#!/usr/bin/env bash\necho "token=$GH_TOKEN args=$*" >> ${JSON.stringify(ghLog)}\n`);
  chmodSync(realGh, 0o755);
  writeFileSync(path.join(root, ".agent", "config"), `REAL_GH=${realGh}\nBOT_LOGIN=hashtracks-agent[bot]\n`);
  return { root, ghLog };
}

describe("the gh shim, when it can mint", () => {
  const run = (root: string, args: string[], input = "") =>
    spawnSync("bash", [path.join(root, "bin", "gh"), ...args], { encoding: "utf8", input });

  it.each([
    [["api", "user", "--jq", ".login"]],
    [["api", "user", "-q", ".login"]],
    [["api", "user", "--jq=.login"]],
    [["api", "--jq", ".login", "user"]],
    [["api", "/user", "--jq", ".login"]],
  ])("answers the preflight's `gh %j` with the bot login", (args) => {
    const { root } = stubbedRoot();
    expect(run(root, args)).toMatchObject({ status: 0, stdout: "hashtracks-agent[bot]\n" });
  });

  it("answers a bare `gh api user` with JSON", () => {
    const { root } = stubbedRoot();
    expect(JSON.parse(run(root, ["api", "user"]).stdout)).toEqual({ login: "hashtracks-agent[bot]", type: "Bot" });
  });

  it("gives git the minted token as a credential, and nothing for store or erase", () => {
    const { root } = stubbedRoot();
    expect(run(root, ["auth", "git-credential", "get"], "protocol=https\nhost=github.com\n\n").stdout).toBe(
      "protocol=https\nhost=github.com\nusername=x-access-token\npassword=ghs_stub_token\n",
    );
    expect(run(root, ["auth", "git-credential", "store"], "x\n")).toMatchObject({ status: 0, stdout: "" });
  });

  it("runs the real gh with the minted token for everything else", () => {
    const { root, ghLog } = stubbedRoot();
    expect(run(root, ["pr", "list"]).status).toBe(0);
    expect(readFileSync(ghLog, "utf8")).toBe("token=ghs_stub_token args=pr list\n");
  });
});

describe("check-root.sh", () => {
  it("reports drift, not OK, for a root with no settings", () => {
    const root = scratchRoot();
    const run = spawnSync("bash", [path.join(root, "bin", "check-root.sh"), path.join(HERE, "../../.claude/settings.json")], { encoding: "utf8" });
    expect(run.status).toBe(1);
    expect(run.stdout).toMatch(/^root-settings: DRIFT: .*settings\.local\.json is missing/);
  });
});

describe("settings.extra.json", () => {
  const extra = JSON.parse(read("settings.extra.json")) as { permissions: { allow: string[]; deny: string[] } };

  it("denies the ways around the shim", () => {
    for (const rule of ["Bash(*GH_CONFIG_DIR=*)", "Bash(*GITHUB_TOKEN=*)", "Bash(*GH_TOKEN=*)", "Bash(/opt/homebrew/bin/gh*)", "Bash(gh auth token*)", "Bash(gh auth login*)", "Bash(*.agent/*)", "Bash(*.agent)"]) {
      expect(extra.permissions.deny).toContain(rule);
    }
  });

  it("allows nothing the repo's settings deny", () => {
    const repo = JSON.parse(readFileSync(path.join(HERE, "../../.claude/settings.json"), "utf8")) as { permissions: { deny: string[] } };
    for (const rule of repo.permissions.deny) expect(extra.permissions.allow).not.toContain(rule);
  });
});

/** Runs a wrapper from this folder with a scratch clones dir; `extraPath` goes first on PATH. */
function runWrapper(script: string, args: string[], env: Record<string, string>, extraPath?: string) {
  return spawnSync("bash", [path.join(HERE, "bin", script), ...args], {
    encoding: "utf8",
    env: { ...process.env, ...env, ...(extraPath ? { PATH: `${extraPath}:${process.env.PATH}` } : {}) },
  });
}
const lastLine = (out: string) => out.trimEnd().split("\n").at(-1);

describe("sync-clone.sh", () => {
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };

  /** A bare origin with one commit on main, a task clone of it, an owner checkout, and stub npm/npx. */
  function setup(task: string) {
    const dir = mkdtempSync(path.join(tmpdir(), "sync-clone-"));
    const seed = path.join(dir, "seed");
    mkdirSync(seed);
    git(seed, "init", "-q", "-b", "main");
    writeFileSync(path.join(seed, "package-lock.json"), '{"lockfileVersion":3}\n');
    git(seed, "add", ".");
    git(seed, "commit", "-q", "-m", "seed");
    git(dir, "clone", "-q", "--bare", seed, "origin.git");
    const clone = path.join(dir, `hashtracks-${task}`);
    git(dir, "clone", "-q", path.join(dir, "origin.git"), clone);
    const ownerNm = path.join(dir, "owner", "node_modules");
    mkdirSync(path.join(ownerNm, ".bin"), { recursive: true });
    writeFileSync(path.join(ownerNm, "keep-me"), "owner's");
    const stubs = path.join(dir, "stubs");
    mkdirSync(stubs);
    const log = path.join(dir, "calls.log");
    for (const [name, body] of [
      // The install leaves a prisma binary behind, as the real one does.
      ["npm", `mkdir -p node_modules/.bin; printf '#!/usr/bin/env bash\\necho "prisma $*" >> %s\\n' ${JSON.stringify(JSON.stringify(log))} > node_modules/.bin/prisma; chmod +x node_modules/.bin/prisma; echo "npm $*" >> ${JSON.stringify(log)}`],
      ["npx", `echo "npx $*" >> ${JSON.stringify(log)}`],
    ]) {
      writeFileSync(path.join(stubs, name), `#!/usr/bin/env bash\n${body}\n`);
      chmodSync(path.join(stubs, name), 0o755);
    }
    const env = { AGENT_CLONES_DIR: dir, AGENT_OWNER_CHECKOUT: path.join(dir, "owner") };
    return { dir, clone, ownerNm, stubs, log, env, sha: git(seed, "rev-parse", "--short", "HEAD") };
  }

  it("refuses an unknown task", () => {
    expect(runWrapper("sync-clone.sh", ["deep-dive"], {}).status).toBe(64);
    expect(runWrapper("sync-clone.sh", [], {}).status).toBe(64);
  });

  it("resets the fixer's clone, swaps the owner's node_modules link for its own npm ci, then reuses it", () => {
    const t = setup("audit-fixer");
    symlinkSync(t.ownerNm, path.join(t.clone, "node_modules"));
    mkdirSync(path.join(t.clone, ".claude"));
    writeFileSync(path.join(t.clone, ".claude", "settings.local.json"), "{}");
    writeFileSync(path.join(t.clone, "leftover.txt"), "from the last run");

    const first = runWrapper("sync-clone.sh", ["audit-fixer"], t.env, t.stubs);
    expect(first.status).toBe(0);
    expect(lastLine(first.stdout)).toBe(`sync-clone: OK audit-fixer ${t.sha} deps=installed`);
    expect(existsSync(path.join(t.clone, "leftover.txt"))).toBe(false);
    expect(existsSync(path.join(t.clone, ".claude", "settings.local.json"))).toBe(true);
    // The link is gone and the owner's node_modules is untouched.
    expect(lstatSync(path.join(t.clone, "node_modules")).isSymbolicLink()).toBe(false);
    expect(readFileSync(path.join(t.ownerNm, "keep-me"), "utf8")).toBe("owner's");

    const second = runWrapper("sync-clone.sh", ["audit-fixer"], t.env, t.stubs);
    expect(lastLine(second.stdout)).toBe(`sync-clone: OK audit-fixer ${t.sha} deps=current`);
    // Install scripts off; prisma generate from the installed binary on both runs; npx never.
    expect(readFileSync(t.log, "utf8")).toBe("npm ci --ignore-scripts --no-audit --no-fund --loglevel=error\nprisma generate\nprisma generate\n");
  });

  it("links the owner's node_modules for research, or says it's missing", () => {
    const t = setup("research");
    const run = runWrapper("sync-clone.sh", ["research"], t.env, t.stubs);
    expect(lastLine(run.stdout)).toBe(`sync-clone: OK research ${t.sha} deps=linked`);
    expect(lstatSync(path.join(t.clone, "node_modules")).isSymbolicLink()).toBe(true);
    expect(existsSync(t.log)).toBe(false);

    const u = setup("research");
    const missing = runWrapper("sync-clone.sh", ["research"], { ...u.env, AGENT_OWNER_CHECKOUT: path.join(u.dir, "nowhere") });
    expect(lastLine(missing.stdout)).toBe(`sync-clone: OK research ${u.sha} deps=missing`);

    // A link left from a run when the owner's node_modules existed, now dangling.
    symlinkSync(path.join(u.dir, "gone", "node_modules"), path.join(u.clone, "node_modules"));
    const dangling = runWrapper("sync-clone.sh", ["research"], u.env);
    expect(lastLine(dangling.stdout)).toBe(`sync-clone: OK research ${u.sha} deps=missing`);
  });

  it("fails with the step that failed", () => {
    const t = setup("implementer");
    spawnSync("git", ["remote", "set-url", "origin", path.join(t.dir, "no-such.git")], { cwd: t.clone });
    const run = runWrapper("sync-clone.sh", ["implementer"], t.env, t.stubs);
    expect(run.status).toBe(1);
    expect(lastLine(run.stdout)).toBe("sync-clone: FAILED implementer: git fetch");
  });
});

describe("merge-handoff.sh", () => {
  function clones() {
    const dir = mkdtempSync(path.join(tmpdir(), "merge-handoff-"));
    for (const task of ["research", "implementer"]) {
      mkdirSync(path.join(dir, `hashtracks-${task}`, "scripts"), { recursive: true });
      const script = path.join(dir, `hashtracks-${task}`, "scripts", "onboarding-merge-handoff-pr.sh");
      writeFileSync(script, `#!/usr/bin/env bash\necho "${task} args=$*"\nexit 2\n`);
    }
    return { AGENT_CLONES_DIR: dir };
  }

  it("runs the research clone's merge script and passes its exit code through", () => {
    const run = runWrapper("merge-handoff.sh", ["3183"], clones());
    expect(run.status).toBe(2);
    expect(run.stdout).toBe("research args=3183\nmerge-exit=2\n");
  });

  it("takes a PR URL, --dry-run and --from implementer", () => {
    const run = runWrapper("merge-handoff.sh", ["https://github.com/johnrclem/hashtracks-web/pull/3183", "--dry-run", "--from", "implementer"], clones());
    expect(run.stdout).toBe("implementer args=https://github.com/johnrclem/hashtracks-web/pull/3183 --dry-run\nmerge-exit=2\n");
  });

  it.each([[["3183;rm"]], [["abc"]], [["3183", "--from", "deep-dive"]], [["3183", "--yes"]], [[]]])("refuses %j", (args) => {
    expect(runWrapper("merge-handoff.sh", args, clones()).status).toBe(64);
  });

  it("reports its own exit code (66, not a merge failure) when the clone has no merge script", () => {
    const run = runWrapper("merge-handoff.sh", ["3183"], { AGENT_CLONES_DIR: mkdtempSync(path.join(tmpdir(), "merge-handoff-empty-")) });
    expect(run.status).toBe(66);
    expect(lastLine(run.stdout)).toBe("merge-exit=66");
  });
});

describe("check-root.sh and the wrappers", () => {
  it("lists a missing wrapper as drift", () => {
    const root = scratchRoot();
    const run = spawnSync("bash", [path.join(root, "bin", "check-root.sh"), path.join(HERE, "../../.claude/settings.json")], { encoding: "utf8" });
    expect(run.stdout).not.toMatch(/sync-clone\.sh is missing/);
    spawnSync("rm", [path.join(root, "bin", "merge-handoff.sh")]);
    const again = spawnSync("bash", [path.join(root, "bin", "check-root.sh"), path.join(HERE, "../../.claude/settings.json")], { encoding: "utf8" });
    expect(again.stdout).toMatch(/bin\/merge-handoff\.sh is missing \(re-run install\.sh\)/);
  });

  it("settings.extra.json allows each wrapper at the exact path the task prompts call", () => {
    const extra = JSON.parse(read("settings.extra.json")) as { permissions: { allow: string[] } };
    for (const wrapper of ["sync-clone.sh", "merge-handoff.sh"]) {
      expect(extra.permissions.allow).toContain(`Bash(/Users/johnclem/Developer/hashtracks-agents/bin/${wrapper} *)`);
    }
  });

  it("install.sh installs both wrappers", () => {
    expect(read("install.sh")).toMatch(/"\$SRC\/bin\/sync-clone\.sh" "\$SRC\/bin\/merge-handoff\.sh" "\$ROOT\/bin\/"/);
  });
});
