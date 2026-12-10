import { homedir } from "node:os";
import type { Board, Row } from "./board.ts";
import { CommandError } from "./run.ts";

interface Failure {
  title: string;
  error: CommandError;
}

export class Session {
  readonly board: Board;
  readonly #failures: Failure[] = [];
  readonly #startedAt = Date.now();

  constructor(board: Board) {
    this.board = board;
  }

  get hasFailed(): boolean {
    return this.#failures.length > 0;
  }

  async attempt(title: string, work: () => Promise<void>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      if (!(error instanceof CommandError)) {
        throw error;
      }
      this.#failures.push({ title, error });
      return false;
    }
  }

  async attemptRow(row: Row, work: () => Promise<void>): Promise<void> {
    if (!(await this.attempt(row.name, work))) {
      this.board.set(row, {
        kind: "failed",
        label: "failed",
        detail: row.detail,
      });
    }
  }

  report(): void {
    const counts = new Map<string, number>();
    for (const { label } of this.board.rows) {
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const seconds = Math.round((Date.now() - this.#startedAt) / 1000);
    const elapsed =
      seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    const summary = [...counts].map(([label, count]) => `${count} ${label}`);
    console.log(`\n  ${[...summary, elapsed].join(" · ")}`);

    for (const { title, error } of this.#failures) {
      console.log(`\n  ${title}`);
      for (const line of error.tail) {
        console.log(`    ${line}`);
      }
      console.log(`    Full log: ${error.logPath.replace(homedir(), "~")}`);
    }
    if (counts.has("updated")) {
      console.log("\n  Restart running agents and panes to use the new versions.");
    }
  }
}
