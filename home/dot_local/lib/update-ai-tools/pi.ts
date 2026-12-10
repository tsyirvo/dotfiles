import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Row } from "./board.ts";
import { CommandError, has, read, run } from "./run.ts";
import type { Session } from "./session.ts";
import { format, MISE, type Upgrade } from "./versions.ts";

export const PI_ID = "npm:@earendil-works/pi-coding-agent";

const waiting = (name: string): Row => ({
  name,
  kind: "waiting",
  label: "waiting",
});

const children = {
  cli: waiting("Pi CLI"),
  extensions: waiting("Extensions"),
  models: waiting("Models"),
  sync: waiting("Sync tstack"),
  verify: waiting("Verify tstack"),
  settings: waiting("Install settings"),
  integrations: waiting("Integrations"),
};

export const piRow = (version: string): Row => ({
  name: "Pi",
  kind: "active",
  label: "checking",
  detail: version,
  children: Object.values(children),
});

// The checkout that tstack is installed from, else the path 95-tstack clones to.
async function tstackDir(): Promise<string> {
  if (process.env.TSTACK_DIR) {
    return process.env.TSTACK_DIR;
  }
  const root = has("tstack")
    ? await read({ argv: ["tstack", "root"], log: "tstack-root" }).catch(() => "")
    : "";
  return root.trim() || join(homedir(), "Developer/agentic/tstack");
}

interface Step {
  row: Row;
  label: string;
  work: () => Promise<Pick<Row, "kind" | "label" | "detail"> | void>;
}

export async function updatePi(
  session: Session,
  { row, upgrade }: { row: Row; upgrade: Upgrade | undefined }
): Promise<void> {
  const { board } = session;
  const detail = upgrade ? format(upgrade) : row.detail;
  board.set(row, { kind: "active", label: "updating", detail });

  const tstack = await tstackDir();
  const hasTstack = existsSync(join(tstack, "package.json"));
  // PATH can hold an old `pi`, so use the path that mise reports.
  let pi = "";

  const updatePiWith = (flag: string, log: string) =>
    run({ argv: [...MISE, "exec", "--", pi, "update", flag], log });
  // tstack's own mise.toml pins the Bun and Node its scripts expect.
  const runInTstack = (script: string[], log: string) =>
    run({
      argv: [
        ...["mise", "-C", tstack, "exec", "--"],
        ...["bun", "run", "--cwd", tstack, ...script],
      ],
      log,
      env: { PI_BIN: pi },
    });

  const tstackSteps: Step[] = [
    {
      // After the extensions, so the subagent tool lists see the new pi-subagents.
      row: children.sync,
      label: "syncing",
      work: () => runInTstack(["pi:sync-packages"], "pi-sync"),
    },
    {
      row: children.verify,
      label: "verifying",
      work: () => runInTstack(["verify"], "pi-verify"),
    },
    {
      row: children.settings,
      label: "installing",
      work: async () => {
        try {
          await runInTstack(["tstack", "install"], "pi-settings");
        } catch (error) {
          if (!(error instanceof CommandError)) {
            throw error;
          }
          return {
            kind: "warning",
            label: "needs you",
            detail: "conflicts, run `tstack doctor`",
          };
        }
      },
    },
  ];

  const steps: Step[] = [
    {
      row: children.cli,
      label: "updating",
      work: async () => {
        if (upgrade) {
          await run({ argv: [...MISE, "upgrade", PI_ID], log: "pi-cli" });
        }
        const path = await read({
          argv: [...MISE, "which", "pi", "--tool", PI_ID],
          log: "pi-which",
        });
        pi = path.trim();
        return upgrade
          ? { kind: "success", label: "updated" }
          : { kind: "idle", label: "up to date" };
      },
    },
    {
      row: children.extensions,
      label: "updating",
      work: () => updatePiWith("--extensions", "pi-extensions"),
    },
    {
      row: children.models,
      label: "updating",
      work: () => updatePiWith("--models", "pi-models"),
    },
    ...(hasTstack ? tstackSteps : []),
    {
      // rtk and Worktrunk own their Pi extensions (tstack ADR 0012).
      row: children.integrations,
      label: "refreshing",
      work: async () => {
        if (has("rtk")) {
          const argv = ["rtk", "init", "-g", "--agent", "pi", "--auto-patch"];
          await run({ argv, log: "pi-rtk" });
        }
        if (has("wt")) {
          const argv = ["wt", "config", "plugins", "pi", "install", "--yes"];
          await run({ argv, log: "pi-worktrunk" });
        }
      },
    },
  ];

  if (!hasTstack) {
    for (const { row: child } of tstackSteps) {
      board.set(child, {
        kind: "idle",
        label: "not run",
        detail: `tstack not found at ${tstack}`,
      });
    }
  }


  let hasFailed = false;
  for (const { row: child, label, work } of steps) {
    if (hasFailed) {
      board.set(child, { kind: "idle", label: "not run" });
      continue;
    }
    board.set(child, { kind: "active", label });
    const ok = await session.attempt(`Pi › ${child.name}`, async () => {
      const result = await work();
      board.set(child, result ?? { kind: "success", label: "done" });
    });
    if (!ok) {
      hasFailed = true;
      board.set(child, { kind: "failed", label: "failed" });
    }
  }
  if (hasFailed) {
    board.set(row, { kind: "failed", label: "failed", detail });
  } else if (children.settings.kind === "warning") {
    board.set(row, { kind: "warning", label: "needs you", detail });
  } else {
    board.set(row, {
      kind: "success",
      label: upgrade ? "updated" : "done",
      detail,
    });
  }
}
