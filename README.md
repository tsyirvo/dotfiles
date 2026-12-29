# tsyirvo/dotfiles

Personal dotfiles managed with [chezmoi](https://www.chezmoi.io). One repository, three machine classes.

## Machine classes

| Class           | OS                                 | role      | Packages from                                                                                       |
| --------------- | ---------------------------------- | --------- | --------------------------------------------------------------------------------------------------- |
| MacBook Pro     | macOS (Apple Silicon)              | `macbook` | Homebrew (+ casks, + Mac App Store, + Nerd Fonts, + vendored DMGs); Grok Build (formerly Cursor) user config + extensions; Hex settings; Rex config (Lanes + Float links to `~/Developer/open-source`); AeroSpace + SketchyBar; Rancher Desktop `PATH` and GitHub Packages `NODE_AUTH_TOKEN` from `~/.npmrc` (client work, temporary); `agent-device-m1` and its `~/.config/agent-device/` config, when the tailnet domain (and, for the token file, the simlock token) is set |
| Omarchy desktop | Arch Linux + Hyprland              | `omarchy` | pacman + Omarchy's built-in package manager; shared Nerd Font; systemd user env (mise shims)        |
| Dev box         | Debian/Ubuntu, headless (VM / VPS) | `devbox`  | apt + mise for modern CLIs; shared Nerd Font; `bat`/`fd` symlinks; systemd user env (mise shims)    |

Routing per class (which config is installed where) lives in `home/.chezmoiignore` — **keep this
table in sync with it** (same commit).

## Install on a new machine

OS packages come from `home/.chezmoidata/packages.yaml`; cross-platform CLI tools, runtimes,
and global npm tools from `home/dot_config/mise/config.toml`. A fresh machine gets both automatically.

On macOS, first install the Xcode Command Line Tools and wait for them to finish. A fresh Mac
ships only a `git` stub that opens an installer dialog, and chezmoi needs a real `git` to clone:

```bash
xcode-select --install
```

Then run:

```bash
sh -c "$(curl -fsLS get.chezmoi.io)" -- init --apply tsyirvo
```

To try a branch before it merges, add `--branch <name>` after `--apply`.

The role (macbook / omarchy / devbox) is inferred from the OS; force it with
`DOTFILES_ROLE=…` (or `--promptString role=…`) when the OS guess isn't right — CI does this.
During an interactive install, chezmoi asks once for Git's `user.name` and `user.email` and stores
those values only in the machine-local chezmoi config. For scripted installs, provide
`DOTFILES_GIT_NAME` and `DOTFILES_GIT_EMAIL`; when either value is absent, no `[user]` section is
written to `.gitconfig`. chezmoi also asks once for your Tailscale tailnet domain (for example
`tail1234.ts.net`, or `DOTFILES_TAILNET` for scripted installs). The domain is stored only in the
machine-local chezmoi config and is used to build the Tailscale hosts in `~/.ssh/config`. If you leave it
blank, those hosts are not written. On a MacBook with a tailnet domain, chezmoi then asks once for the
simlock token of `agent-device-m1` (`DOTFILES_AGENT_DEVICE_M1_TOKEN` for scripted installs). It is
stored only in the machine-local chezmoi config (0600) and written to `~/.config/agent-device/m1-token`.
If you leave it blank, that file is not written. Per-machine Git settings (signing key, `gpg.*`, `commit.gpgsign`) go in the
unmanaged `~/.gitconfig.local`, included last — write them with `git config --file ~/.gitconfig.local`,
never `--global`. On an existing machine, run `chezmoi init` interactively once after pulling
this change, then run `chezmoi apply`.

The bootstrap then runs automatically, in order:

1. **Package manager** — Homebrew on macOS, pacman/Omarchy PM on Arch, apt on Debian.
2. **Packages** — `brew bundle` / pacman / apt per the class + **cross-platform CLI tools,
   runtimes, and global npm tools** via `mise install`.
3. **Shell** — Fisher installs the plugins declared in `home/dot_config/fish/fish_plugins`,
   then fish becomes your login shell (added to `/etc/shells`, `chsh`).
   On dev boxes, Docker Engine is also installed from Docker's apt repo and your user joins the
   `docker` group (sudo-less containers for agents). The group only reaches new sessions: after
   the first apply, run `tmux kill-server`, restart herdr and reconnect — or reboot.
4. **Pre-commit hook** — gitleaks guards the repo against secret leaks.
5. **Agent stack** (macbook, devbox) — clones [tstack](https://github.com/tsyirvo/tstack) to
   `~/Developer/agentic/tstack` and runs `tstack install`: skills, the generated
   `~/.claude/CLAUDE.md` and `~/.pi/agent/AGENTS.md`, Claude Code and Pi settings, and the
   statusline. It then installs rtk's and Worktrunk's own Pi extensions. The clone needs the SSH
   key, so on a fresh machine this step fails until the secrets step below; `chezmoi apply` again
   then.
   Conflicts are reported, never forced: `tstack doctor`, then `tstack install --backup`.
6. **Pupitre** (macbook) — clones [Pupitre](https://github.com/tsyirvo/pupitre) to
   `~/Developer/open-source/pupitre` and installs its `agent-usage` CLI in `~/.local/bin`.
   SketchyBar's AI limits item reads it. Like tstack, the clone waits for the SSH key. The Stream
   Deck plugin stays a manual step (Pupitre's README).

Last, the **secrets step** (2 minutes, once per machine): SSH keys are
deliberately **not** in this repo — copy them from your Mac / 1Password per
`tasks/secrets/README.md`, then `chezmoi apply` if needed.

## Managing your config

`home/` is the source of truth; `chezmoi apply` writes real files to `$HOME`.
Source-name prefixes encode behavior: `dot_` → hidden file · `private_` → 0600 ·
`executable_` → +x · `.tmpl` suffix → template rendered per machine.

| Task                                   | Command                                           |
| -------------------------------------- | ------------------------------------------------- |
| Edit a managed file, apply immediately | `chezmoi edit --apply ~/.config/fish/config.fish` |
| You edited the live file directly      | `chezmoi re-add ~/.config/zed/settings.json`      |
| What would change                      | `chezmoi diff` · `chezmoi status` (short)         |
| Apply everything                       | `chezmoi apply -v`                                |
| Pull the repo + apply updates          | `chezmoi update`                                  |
| Adopt a new tool's config              | `chezmoi add -R ~/.config/<tool>`                 |
| What's managed / not                   | `chezmoi managed` · `chezmoi unmanaged ~/.config` |
| Health check                           | `chezmoi doctor`                                  |

Also: `chezmoi cd` → shell inside `home/`; `chezmoi data` → every template variable.

### Hex settings

`home/.chezmoidata/hex.json` stores the Hex preferences, including dictation modes and vocabulary.
On MacBooks, chezmoi writes each of its top-level keys into `~/Library/Application Support/hex/settings.json`.
Keys it does not list, such as `transcription_recents`, remain unchanged.
`migrations` is merged with the existing list, so Hex does not run a migration again.
Credentials, history, downloaded models, and runtime state stay outside the repository.

Quit Hex before applying its settings file. OpenCode provider connections must be restored separately.
To keep changes made in Hex, run `mise run hex:capture`. It copies the live settings into
`home/.chezmoidata/hex.json`; review the diff and commit it.

Run `python3 tasks/ci/test-hex-settings.py` to test restoration in temporary home directories.

### Adopting a new tool (checklist)

1. `chezmoi add -R ~/.config/<tool>` (is it a secret? then **don't add it** — see Secrets).
2. Add its package to `home/.chezmoidata/packages.yaml`, or its runtime/global to
   `mise/config.toml`.
3. Machine-specific? Add routing in `home/.chezmoiignore`.
4. `chezmoi apply`, then commit (`git add home && git commit`).

## Packages

Two manifests, no overlap. The full taxonomy (what goes where, how to remove) is the header
comment of `home/.chezmoidata/packages.yaml`.

| What                                                       | Where                                  | Installed by                                                                  |
| ---------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------- |
| OS packages (brew / pacman / apt / casks / mas)            | `home/.chezmoidata/packages.yaml`      | `10-install-packages` + `12-tailscale` + `13-docker` scripts (auto, on apply) |
| Vendored DMG apps — no brew cask, no MAS (e.g. Astro, Pen) | `packages.yaml` → `darwin.custom_apps` | `11-install-extra-apps` script (auto, on apply)                               |
| Cross-platform CLIs, runtimes, global npm tools            | `home/dot_config/mise/config.toml`     | `mise install` (auto, on apply)                                               |
| tmux plugins (8 via tpm; tpm itself an external)           | tmux.conf `@plugin` lines              | `20-install-tmux-plugins` script (auto, on apply)                             |
| Fish plugins (including Fisher itself)                     | `home/dot_config/fish/fish_plugins`    | `21-install-fish-plugins` script (on first apply and manifest changes)        |
| SbarLua (SketchyBar Lua module, pinned commit)             | `16-sketchybar` script                 | `16-sketchybar` script (auto, on apply; also starts the brew service)         |
| simslim service (slims simulators as they boot) and profile | `17-simslim` script                     | `17-simslim` script (on first apply and profile changes; macbook only)        |
| `agent-usage` CLI (Claude + Codex limits, shared cache)     | `tsyirvo/pupitre` repo                 | `96-pupitre` script (on first apply; update: `bun run install-cli` in clone)  |

- **Add:** one commented line in the right manifest → `chezmoi apply` installs it.
- **Remove:** delete the line → `chezmoi apply`, then uninstall from the OS
  (`brew uninstall <x>` / `sudo pacman -R <x>` / `sudo apt remove <x>`).

Fisher owns the downloaded plugin files and Fish's local installation state; chezmoi manages
only the plugin manifest and our own Fish configuration. The existing portable Mocha colors
remain in `conf.d/20-catppuccin-mocha.fish`.

### Node / global npm rules

- Every global is a `npm:<pkg>` entry in `mise/config.toml` — **never** `npm i -g`.
- The global config selects the default Node; projects can select another version.
  Mise npm tools have separate install directories, not one copy per Node prefix.
  Run `mise install` (or `mise run fix-globals`) to provision missing tools.

### Updating pi

On a chezmoi-managed machine, run `pi-update`, or `update-ai-tools` to update all AI tools.
The updater upgrades pi through mise using the global tool selection, so every project runs the
same pi whatever its Node version. It then refreshes pi's extension packages and model catalogs,
and last runs `bun run pi:sync-packages` and `bun run verify` in tstack with tstack's own mise tools.
The sync pins the harness's SDK devDependencies to the exact executable and regenerates the subagent
tool lists from the updated packages. pi does not self-update the mise-owned executable.

Both commands show one status line per tool. The full output of each step is in
`~/.local/state/update-ai-tools/`. A failed tool does not stop the others.

The updater syncs the checkout `tstack root` reports, else `~/Developer/agentic/tstack`; override
it with `TSTACK_DIR`. If absent, the harness sync is skipped. A sync/verify failure
stops the pi update. The sync can modify
tstack's `package.json`, `bun.lock` and `harnesses/pi/settings.json`; review and commit those
changes there. `chezmoi apply` never runs this sync automatically. Restart running agents/panes and
Herdr/tmux daemons after updating.

## Shortcuts (`mise run …`)

`apply` · `diff` · `update` · `check` (unmanaged scan) · `check:shellcheck` · `check:gitleaks` ·
`fix-globals` (`mise install`) · `macos` (defaults, manual re-run) · `test` (docker e2e) ·
`update:pinact` (re-pin CI actions)

## Secrets

Out-of-band by design: SSH keys, and any future tokens are copied per machine
and **never committed**. See `tasks/secrets/README.md`. gitleaks enforces this on every commit
and in CI.

## Keeping this README honest

- No package lists here — they live in `packages.yaml` / `mise/config.toml`.
- No file inventories here — `chezmoi managed` is the truth.
- The install command above is exactly what CI runs (`tasks/ci/test.sh`); if it stops working,
  CI fails before a user does.
- Change routing? Update the machine-classes table in the same commit.
