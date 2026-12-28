/**
 * The open list of missing kennel-profile facts: one GitHub issue, one comment per kennel.
 *
 * Deep dives find these facts at almost every kennel, and an issue each made them a fifth of a
 * week's defects (owner, 27 Dec 2026). The facts themselves (a founding year, a logo URL, the page
 * they were read on) are what a session needs, so they are kept, on one issue that one session works
 * through and closes. The label marks the list as open for more: the session takes it off first, and
 * the next finding opens a new list.
 */
import { LANE_LABELS, PROFILE_LIST_LABEL } from "@/lib/audit-labels";
import { getValidatedRepo } from "@/lib/github-repo";
import { opsGithubFromEnv, type OpsGithub } from "@/lib/ops-github";

import { redactFindingInput, type FileFindingInput, type FileFindingOutcome, type FilerActions } from "./audit-filer";

/** The fixer builds adapter and config fixes; this list is one session's migration. */
const LABELS = [LANE_LABELS.defect, PROFILE_LIST_LABEL, "audit-fixer:skip"];

const TITLE = "Kennel profiles to fill in";
const BODY = `Missing profile facts the kennel deep dives found, one comment per kennel, each with the page it was read on.

**For the session that takes this:** first remove the \`${PROFILE_LIST_LABEL}\` label, so a kennel found meanwhile starts a new list instead of being closed with this one. Then check the values, fill them all in one migration and close the issue. Leave a value out when its page no longer shows it.

A profile value that is *wrong*, not missing, has its own issue.`;

/** True while list issue `number` is open and still carries `label`: a session takes a list by removing it. */
export async function isOpenList(github: OpsGithub, number: number, label: string): Promise<boolean> {
  const { closedAt, labels } = await github.getIssue(number);
  return !closedAt && labels.includes(label);
}

/** Posts one kennel's finding on list issue `list` and reports it as filed there. */
export async function commentOnList(
  actions: Pick<FilerActions, "postComment">,
  list: number,
  rawInput: FileFindingInput,
): Promise<FileFindingOutcome> {
  // Short names repeat (three kennels are MH3), so the code says which kennel this is.
  const { title, bodyMarkdown } = await redactFindingInput(rawInput);
  const posted = await actions.postComment(list, `### ${title} (\`${rawInput.kennelCode}\`)\n\n${bodyMarkdown}`);
  if (!posted) return { action: "error", reason: "comment-failed-github" };
  return { action: "created", issueNumber: list, htmlUrl: `https://github.com/${getValidatedRepo()}/issues/${list}` };
}

/**
 * The open list's number, null when none is open. Throws when GitHub can't answer. `last` is the list
 * this run used before: it is read by number, because a session may have taken it since, and GitHub's
 * listing can lag behind both a removed label and a new issue.
 */
async function findOpenList(last: number | null): Promise<number | null> {
  const github = opsGithubFromEnv();
  if (!github) throw new Error("no GitHub credential");
  if (last !== null && (await isOpenList(github, last, PROFILE_LIST_LABEL))) return last;
  const open = await github.listIssues({ labels: PROFILE_LIST_LABEL, state: "open", limit: 10 });
  return open.find((i) => !i.pull && i.number !== last)?.number ?? null;
}

/** Adds findings to the open list, opening one when there is none. Make one per promoter run. */
export function createProfileList(actions: Pick<FilerActions, "createIssue" | "postComment">) {
  let list: number | null = null;
  return {
    async add(rawInput: FileFindingInput): Promise<FileFindingOutcome> {
      try {
        list = await findOpenList(list);
      } catch (err) {
        console.error("[audit-profile-list] couldn't look for the open list:", err);
        return { action: "error", reason: "github-list-failed" };
      }
      if (list === null) {
        const created = await actions.createIssue({ title: TITLE, body: BODY, labels: LABELS });
        if (!created) return { action: "error", reason: "create-failed" };
        list = created.number;
      }
      return commentOnList(actions, list, rawInput);
    },
  };
}
