import { styleText } from "node:util";
import logUpdate from "log-update@8.0.0";

const FRAMES = [..."⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"];
const FRAME_MS = 80;

const LOOKS = {
  active: { icon: "", color: "blue" },
  waiting: { icon: "◦", color: "dim" },
  idle: { icon: "─", color: "dim" },
  success: { icon: "✔", color: "green" },
  warning: { icon: "⚠", color: "yellow" },
  failed: { icon: "✖", color: "red" },
} as const;

export type Kind = keyof typeof LOOKS;

export interface Row {
  name: string;
  kind: Kind;
  label: string;
  detail?: string;
  children?: Row[];
}

const isOpen = (kind: Kind) => kind === "active" || kind === "waiting";

export class Board {
  readonly rows: Row[];
  readonly #live = process.stdout.isTTY === true;
  readonly #nameWidth: number;
  #frame = 0;
  #timer?: ReturnType<typeof setInterval>;

  constructor(rows: Row[]) {
    this.rows = rows;
    const widths = rows.flatMap((row) => [
      row.name.length,
      ...(row.children ?? []).map((child) => child.name.length + 2),
    ]);
    this.#nameWidth = Math.max(0, ...widths) + 3;
  }

  start(): void {
    if (!this.#live) {
      return;
    }
    this.#draw();
    this.#timer = setInterval(() => {
      this.#frame = (this.#frame + 1) % FRAMES.length;
      this.#draw();
    }, FRAME_MS);
  }

  stop(): void {
    if (!this.#live) {
      return;
    }
    clearInterval(this.#timer);
    this.#draw();
    logUpdate.done();
  }

  set(row: Row, state: Pick<Row, "kind" | "label" | "detail">): void {
    Object.assign(row, state);
    if (!(this.#live || isOpen(row.kind))) {
      console.log(this.#line(row, this.rows.includes(row) ? 0 : 1));
    }
  }

  get #spinner(): string {
    return FRAMES[this.#frame] ?? "";
  }

  #draw(): void {
    logUpdate(this.rows.flatMap((row) => this.#lines(row)).join("\n"));
  }

  #lines(row: Row): string[] {
    const isCollapsed =
      row.kind === "waiting" || row.kind === "success" || row.label === "checking";
    const children = isCollapsed ? [] : (row.children ?? []);
    return [
      this.#line(row, 0),
      ...children.map((child) => this.#line(child, 1)),
    ];
  }

  #line({ name, kind, label, detail = "" }: Row, depth: number): string {
    const { icon, color } = LOOKS[kind];
    const glyph = styleText(color, kind === "active" ? this.#spinner : icon);
    const indent = "  ".repeat(depth);
    const title = name.padEnd(this.#nameWidth - indent.length);
    const status = styleText(color, label.padEnd(13));
    return `  ${indent}${glyph} ${title}${status}${styleText("dim", detail)}`.trimEnd();
  }
}
