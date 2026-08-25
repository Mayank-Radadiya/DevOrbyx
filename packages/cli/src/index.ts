#!/usr/bin/env node
import { Command } from "commander";
import { runLogin } from "./commands/auth.js";
import { runScan } from "./commands/scan.js";

const program = new Command();
program.name("devorbit").description("DevOrbit CLI — local guardrail scans").version("0.1.0");

program
  .command("auth")
  .description("Authentication commands")
  .command("login")
  .description("Authenticate with a personal access token")
  .option("--token <token>", "supply token non-interactively")
  .option("--org <orgId>", "default organization id")
  .option("--base-url <url>")
  .action(async (opts) =>
    process.exit(await runLogin(opts, { log: console.log, warn: console.error }))
  );

program
  .command("scan")
  .description("Scan uncommitted changes against your organization's guardrails")
  .option("--ci", "CI mode: no spinner, exit 1 on critical findings")
  .option("--org <orgId>")
  .option("--base-url <url>")
  .action(async (opts) =>
    runScan(opts, {
      log: console.log,
      err: console.error,
      exit: (c) => process.exit(c),
      isTTY: Boolean(process.stdout.isTTY),
    })
  );

program.parseAsync(process.argv);
