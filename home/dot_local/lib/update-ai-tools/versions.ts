import { homedir } from "node:os";
import { has, read } from "./run.ts";

export interface Upgrade {
  current: string;
  latest: string;
}

// The home folder keeps mise away from the pins of the current project.
export const MISE = ["mise", "-C", homedir()];

export const format = ({ current, latest }: Upgrade): string =>
  `${current} → ${latest}`;

export async function installedMiseTools(): Promise<Map<string, string>> {
  if (!has("mise")) {
    return new Map();
  }
  const output = await read({
    argv: [...MISE, "ls", "--current", "--json"],
    log: "mise-list",
  });
  const tools = JSON.parse(output) as Record<
    string,
    { version: string; installed: boolean }[]
  >;
  return new Map(
    Object.entries(tools).flatMap(([id, versions]) =>
      versions[0]?.installed ? [[id, versions[0].version]] : []
    )
  );
}

export async function outdatedMiseTools(
  ids: string[]
): Promise<Map<string, Upgrade>> {
  const output = await read({
    argv: [...MISE, "outdated", "--json", ...ids],
    log: "mise-outdated",
  });
  const tools = JSON.parse(output) as Record<string, Upgrade>;
  return new Map(Object.entries(tools));
}

export async function installedCasks(): Promise<Map<string, string>> {
  if (!has("brew")) {
    return new Map();
  }
  const output = await read({
    argv: ["brew", "list", "--cask", "--versions"],
    log: "brew-list",
  });
  return new Map(
    output
      .trim()
      .split("\n")
      .map((line): [string, string] => {
        const [id = "", version = ""] = line.split(" ");
        return [id, shortCaskVersion(version)];
      })
  );
}

export async function outdatedCasks(
  ids: string[]
): Promise<Map<string, Upgrade>> {
  const output = await read({
    // Without --greedy, brew skips casks that declare auto_updates.
    argv: ["brew", "outdated", "--cask", "--greedy", "--json=v2", ...ids],
    log: "brew-outdated",
    // brew exits 1 when a cask is outdated.
    // On a real error, it also exits 1, with no output.
    okExitCodes: [0, 1],
  });
  const { casks } = JSON.parse(output) as {
    casks: {
      name: string;
      installed_versions: string[];
      current_version: string;
    }[];
  };
  return new Map(
    casks.map((cask) => [
      cask.name,
      {
        current: shortCaskVersion(cask.installed_versions.at(-1) ?? ""),
        latest: shortCaskVersion(cask.current_version),
      },
    ])
  );
}

// "18.35363.2,46c892d3651c" is the version, then a build hash.
const shortCaskVersion = (version: string): string =>
  version.split(",")[0] ?? version;
