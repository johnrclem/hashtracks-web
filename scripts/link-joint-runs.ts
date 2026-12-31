/**
 * Lists the runs two kennels posted separately (src/pipeline/joint-runs.ts), and
 * with --apply links them. The hourly dispatch keeps upcoming runs linked; this is
 * for past ones, and for reading every match after a change to the rule.
 *
 * Usage:
 *   npx tsx scripts/link-joint-runs.ts 2024-01-01 2027-12-31           # writes nothing
 *   npx tsx scripts/link-joint-runs.ts 2024-01-01 2027-12-31 --apply
 *   … --not=<eventId>,<eventId>   keeps the pairs of these events apart (stored as dismissed)
 */
import { findJointPairs, toJointRows, type JointPair } from "@/pipeline/joint-runs";
import type { JointRunCandidate } from "@/pipeline/joint-run-rule";
import { runOneShot } from "./lib/one-shot";

const [from, to] = process.argv.slice(2);
const notJoint = new Set(process.argv.find((arg) => arg.startsWith("--not="))?.slice("--not=".length).split(","));
const isRejected = ({ a, b }: JointPair) => notJoint.has(a.id) || notJoint.has(b.id);

const describeRun = (e: JointRunCandidate) =>
  [e.kennel.shortName + (e.runNumber ? ` #${e.runNumber}` : ""), e.startTime ?? "no time", e.title ?? "", e.haresText ?? "no hares", e.id].join(" | ");

/** The same number on two pages can be a copy of the other kennel's post. */
const isMaybeCopy = ({ a, b }: JointPair) => a.runNumber !== null && a.runNumber === b.runNumber;

function print(heading: string, pairs: JointPair[]) {
  console.log(`\n## ${heading}: ${pairs.length}`);
  for (const pair of pairs) {
    const note = isMaybeCopy(pair) ? "  [same run number: may be a copy]" : "";
    console.log(`${pair.a.date.toISOString().slice(0, 10)}${note}\n  ${describeRun(pair.a)}\n  ${describeRun(pair.b)}`);
  }
}

void runOneShot(async ({ prisma, apply }) => {
  if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? ""))) {
    throw new Error("Usage: link-joint-runs.ts <from> <to> [--apply]");
  }
  const pairs = await findJointPairs(prisma, { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T23:59:59Z`) });
  const linked = pairs.filter((p) => p.match === "linked");
  const [rejected, accepted] = [linked.filter(isRejected), linked.filter((p) => !isRejected(p))];
  print("Linked", accepted);
  print("Kept apart by --not", rejected);
  print("Possible, not linked", pairs.filter((p) => p.match === "possible"));
  if (!apply) return;
  const dismissedAt = new Date();
  const rejectedRows = toJointRows(rejected);
  const data = [...toJointRows(accepted), ...rejectedRows.map((row) => ({ ...row, dismissedAt }))];
  const [added, dismissed] = await prisma.$transaction([
    prisma.jointRun.createMany({ data, skipDuplicates: true }),
    // A rejected pair may be linked already, and createMany skips those rows.
    prisma.jointRun.updateMany({ where: { dismissedAt: null, OR: rejectedRows }, data: { dismissedAt } }),
  ]);
  console.log(`\n${added.count} rows added, ${dismissed.count} existing links dismissed (two rows per pair)`);
});
