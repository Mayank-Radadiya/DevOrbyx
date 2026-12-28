import { readFile, writeFile } from "node:fs/promises";

const projectConfig = new URL("../apps/web/vercel.json", import.meta.url);
const jobs = [
  ["/api/cron/preview-cleanup", "CRON_PREVIEW_CLEANUP_SCHEDULE", "10 3 * * *"],
  ["/api/cron/negotiation-sweep", "CRON_NEGOTIATION_SWEEP_SCHEDULE", "40 3 * * *"],
] as const;

const fieldBounds = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 6],
] as const;

function validField(field: string, minimum: number, maximum: number): boolean {
  return field.split(",").every((item) => {
    const match = /^(\*|[0-9]{1,2})(?:-([0-9]{1,2}))?(?:\/([0-9]{1,2}))?$/.exec(item);
    if (!match) return false;
    const [, first, last, increment] = match;
    const step = Number(increment ?? 1);
    if (step < 1 || step > maximum - minimum + 1) return false;
    if (first === "*") return last === undefined;
    const start = Number(first);
    const end = Number(last ?? first);
    return minimum <= start && start <= end && end <= maximum;
  });
}

const crons = jobs.map(([path, key, fallback]) => {
  const fields = (process.env[key] ?? fallback).trim().split(/\s+/);
  if (
    fields.length !== fieldBounds.length ||
    !fieldBounds.every(([minimum, maximum], index) => validField(fields[index], minimum, maximum))
  ) {
    throw new Error(`${key} must be a five-field numeric cron expression`);
  }
  return { path, schedule: fields.join(" ") };
});
const config = JSON.parse(await readFile(projectConfig, "utf8"));
const output = JSON.stringify({ ...config, crons }, null, 2) + "\n";
if (process.argv.includes("--print")) process.stdout.write(output);
else await writeFile(projectConfig, output);
