import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const LOG_DIR = join(
  process.env.XDG_STATE_HOME || join(homedir(), ".local/state"),
  "update-ai-tools"
);
const TAIL_LINES = 10;

export interface Command {
  argv: string[];
  log: string;
  env?: Record<string, string>;
  okExitCodes?: number[];
}

export class CommandError extends Error {
  readonly logPath: string;

  constructor(logPath: string) {
    super(`Command failed, see ${logPath}`);
    this.logPath = logPath;
  }

  get tail(): string[] {
    return stripVTControlCharacters(readFileSync(this.logPath, "utf8"))
      .split(/[\r\n]+/u)
      .filter((line) => line.trim() !== "")
      .slice(-TAIL_LINES);
  }
}

function openLog(name: string): { path: string; fd: number } {
  mkdirSync(LOG_DIR, { recursive: true });
  const path = join(LOG_DIR, `${name}.log`);
  return { path, fd: openSync(path, "w") };
}

export async function run({ argv, log, env }: Command): Promise<void> {
  const { path, fd } = openLog(log);
  const child = Bun.spawn(argv, {
    env: { ...process.env, ...env },
    stdio: ["ignore", fd, fd],
  });
  const exitCode = await child.exited;
  closeSync(fd);
  if (exitCode !== 0) {
    throw new CommandError(path);
  }
}

export async function read({
  argv,
  log,
  env,
  okExitCodes = [0],
}: Command): Promise<string> {
  const { path, fd } = openLog(log);
  const child = Bun.spawn(argv, {
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", fd],
  });
  const output = await new Response(child.stdout).text();
  const exitCode = await child.exited;
  closeSync(fd);
  if (exitCode !== 0 && (output === "" || !okExitCodes.includes(exitCode))) {
    throw new CommandError(path);
  }
  return output;
}

export const has = (command: string): boolean => Bun.which(command) !== null;
