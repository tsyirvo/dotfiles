import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Board, type Row } from "./board.ts";
import { PI_ID, piRow, updatePi } from "./pi.ts";
import { has, run } from "./run.ts";
import { Session } from "./session.ts";
import {
  format,
  installedCasks,
  installedMiseTools,
  MISE,
  outdatedCasks,
  outdatedMiseTools,
  type Upgrade,
} from "./versions.ts";

const CASKS = [
  { name: "Claude desktop", id: "claude" },
  { name: "ChatGPT", id: "chatgpt" },
  { name: "Factory", id: "factory" },
  { name: "TinyBar", id: "tinybar" },
];

const MISE_TOOLS = [
  { name: "Claude Code", id: "claude-code" },
  { name: "Codex", id: "npm:@openai/codex" },
  { name: "OpenCode", id: "npm:@opencode/cli" },
  { name: "Droid", id: "npm:droid" },
  { name: "CodeRabbit", id: "npm:coderabbit" },
  { name: "Herdr", id: "herdr" },
  { name: "RTK", id: "rtk" },
  { name: "agent-device", id: "npm:agent-device" },
  { name: "Simlock", id: "npm:simlock" },
];

// The launchd plist pins the versioned Node and Simlock paths, so a Simlock
// upgrade must install the service again. The install also restarts the
// daemon, so it then runs the new agent-device.
const SIMLOCK_PLIST = join(
  homedir(),
  "Library/LaunchAgents/com.callstack.simlock.worker.plist"
);
const SIMLOCK_DEPENDENCIES = ["npm:simlock", "npm:agent-device"];

// These CLIs update themselves, unless mise or Homebrew owns them.
const NATIVE_CLIS = [
  { name: "Claude Code", command: "claude", miseId: "claude-code", cask: "claude-code" },
  { name: "Droid", command: "droid", miseId: "npm:droid", cask: "droid" },
];

interface ManagedTool {
  id: string;
  row: Row;
}

interface UnversionedTool {
  row: Row;
  argv: string[];
}

const onlyPi = process.argv[2] === "pi";

const [casks, miseTools] = await Promise.all([
  onlyPi ? new Map<string, string>() : installedCasks(),
  installedMiseTools(),
]);

const managed = (
  tools: { name: string; id: string }[],
  installed: Map<string, string>
): ManagedTool[] =>
  tools.flatMap(({ name, id }) => {
    const detail = installed.get(id);
    return detail === undefined || onlyPi
      ? []
      : [{ id, row: { name, kind: "active", label: "checking", detail } }];
  });

const caskTools = managed(CASKS, casks);
const cliTools = managed(MISE_TOOLS, miseTools);

const unversionedTools: UnversionedTool[] = [
  ...(has("herdr")
    ? [{ name: "Herdr plugins", argv: ["herdr", "plugin", "update", "--yes"] }]
    : []),
  ...NATIVE_CLIS.filter(
    ({ command, miseId, cask }) =>
      has(command) && !miseTools.has(miseId) && !casks.has(cask)
  ).map(({ name, command }) => ({ name, argv: [command, "update"] })),
]
  .filter(() => !onlyPi)
  .map(({ name, argv }) => ({
    argv,
    row: { name, kind: "waiting", label: "waiting" },
  }));

const simlockService: Row | undefined =
  !onlyPi && existsSync(SIMLOCK_PLIST)
    ? { name: "Simlock service", kind: "waiting", label: "waiting" }
    : undefined;

const piVersion = miseTools.get(PI_ID);
const pi = piVersion === undefined ? undefined : piRow(piVersion);

if (onlyPi && !pi) {
  console.error(
    "pi is not installed as a mise npm tool; apply the chezmoi mise config and run mise install first."
  );
  process.exit(1);
}

const board = new Board([
  ...[...caskTools, ...cliTools, ...unversionedTools].map(({ row }) => row),
  ...(simlockService ? [simlockService] : []),
  ...(pi ? [pi] : []),
]);
const session = new Session(board);

interface Check {
  title: string;
  tools: ManagedTool[];
  outdated: (ids: string[]) => Promise<Map<string, Upgrade>>;
}

async function check({
  title,
  tools,
  outdated,
}: Check): Promise<Map<string, Upgrade>> {
  if (tools.length === 0) {
    return new Map();
  }
  let upgrades = new Map<string, Upgrade>();
  const ok = await session.attempt(title, async () => {
    upgrades = await outdated(tools.map(({ id }) => id));
  });
  for (const { id, row } of tools) {
    const { detail } = row;
    const upgrade = upgrades.get(id);
    if (!ok) {
      board.set(row, { kind: "failed", label: "failed", detail });
    } else if (upgrade) {
      board.set(row, {
        kind: "waiting",
        label: "waiting",
        detail: format(upgrade),
      });
    } else if (row === pi) {
      board.set(row, { kind: "waiting", label: "waiting", detail });
    } else {
      board.set(row, { kind: "idle", label: "up to date", detail });
    }
  }
  return upgrades;
}

interface Upgrader {
  tools: ManagedTool[];
  upgrades: Map<string, Upgrade>;
  argv: string[];
}

async function upgradeAll({ tools, upgrades, argv }: Upgrader): Promise<void> {
  for (const { id, row } of tools) {
    if (!upgrades.has(id)) {
      continue;
    }
    const { detail } = row;
    board.set(row, { kind: "active", label: "updating", detail });
    await session.attemptRow(row, async () => {
      await run({ argv: [...argv, id], log: id.replaceAll(/[^\w-]+/gu, "-") });
      board.set(row, { kind: "success", label: "updated", detail });
    });
  }
}

board.start();
try {
  const [caskUpgrades, miseUpgrades] = await Promise.all([
    check({
      title: "Check brew casks",
      tools: caskTools,
      outdated: outdatedCasks,
    }),
    check({
      title: "Check mise tools",
      tools: [...cliTools, ...(pi ? [{ id: PI_ID, row: pi }] : [])],
      outdated: outdatedMiseTools,
    }),
  ]);

  await upgradeAll({
    tools: caskTools,
    upgrades: caskUpgrades,
    argv: ["brew", "upgrade", "--cask", "--greedy"],
  });
  await upgradeAll({
    tools: cliTools,
    upgrades: miseUpgrades,
    argv: [...MISE, "upgrade"],
  });

  if (simlockService) {
    if (SIMLOCK_DEPENDENCIES.some((id) => miseUpgrades.has(id))) {
      board.set(simlockService, { kind: "active", label: "updating" });
      await session.attemptRow(simlockService, async () => {
        await run({
          argv: ["simlock", "daemon", "install"],
          log: "simlock-service",
        });
        board.set(simlockService, { kind: "success", label: "updated" });
      });
    } else {
      board.set(simlockService, { kind: "idle", label: "up to date" });
    }
  }

  for (const { row, argv } of unversionedTools) {
    board.set(row, { kind: "active", label: "updating" });
    await session.attemptRow(row, async () => {
      await run({ argv, log: row.name.toLowerCase().replaceAll(" ", "-") });
      board.set(row, { kind: "success", label: "done" });
    });
  }

  if (pi && pi.kind !== "failed") {
    await updatePi(session, { row: pi, upgrade: miseUpgrades.get(PI_ID) });
  }
} finally {
  board.stop();
}

session.report();
process.exitCode = session.hasFailed ? 1 : 0;
