"""Read-only updater regression tests: all package-manager calls are mocked."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
TOOL = "npm:@earendil-works/pi-coding-agent"
CLIS = ("claude-code", "npm:@openai/codex", "npm:@opencode/cli", "npm:droid")


class PiUpdateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.home = self.root / "home"
        self.bin = self.root / "bin"
        self.project = self.root / "project"
        self.tstack = self.home / "Developer/agentic/tstack"
        for directory in (self.home, self.bin, self.project, self.tstack):
            directory.mkdir(parents=True, exist_ok=True)
        (self.tstack / "package.json").write_text("{}")
        (self.project / "node_modules").mkdir()
        self.log = self.root / "calls"
        self.env = {
            **os.environ,
            "HOME": str(self.home),
            "PATH": f"{self.bin}:/usr/bin:/bin",
            "CALL_LOG": str(self.log),
            "CANONICAL_PI": str(self.root / "canonical pi"),
            # Keep the cached log-update, or each test downloads it again.
            "BUN_INSTALL_CACHE_DIR": str(Path.home() / ".bun/install/cache"),
        }
        for key in ("TSTACK_DIR", "PI_BIN", "XDG_STATE_HOME"):
            self.env.pop(key, None)
        for name in ("pi-update", "update-ai-tools"):
            target = self.bin / name
            shutil.copyfile(ROOT / f"home/bin/executable_{name}", target)
            target.chmod(0o755)
        shutil.copytree(
            ROOT / "home/dot_local/lib/update-ai-tools",
            self.home / ".local/lib/update-ai-tools",
        )
        (self.bin / "bun").symlink_to(shutil.which("bun"))
        self.install(*CLIS, TOOL)
        self.outdate(*CLIS, TOOL)
        self.mock("mise", '''case "$*" in
    *"ls --current"*) printf '%s' "$MISE_LIST"; exit ;;
    *outdated*) printf '%s' "$MISE_OUTDATED"; exit "${OUTDATED_STATUS:-0}" ;;
    *which*) printf '%s\\n' "$CANONICAL_PI"; exit ;;
esac
printf '%s|%s|PI_BIN=%s\\n' "$PWD" "$*" "${PI_BIN:-}" >> "$CALL_LOG"
echo "output of $*"
case "$*" in
    *"upgrade npm:@openai/codex") exit "${CODEX_STATUS:-0}" ;;
    *upgrade*) exit "${UPGRADE_STATUS:-0}" ;;
    *pi:sync-packages) exit "${SYNC_STATUS:-0}" ;;
    *" verify") exit "${VERIFY_STATUS:-0}" ;;
    *"tstack install") exit "${INSTALL_STATUS:-0}" ;;
esac
''')
        # A stale pi on PATH must never be used, including for extension updates.
        self.mock("pi", 'echo "STALE PI" >> "$CALL_LOG"; exit 99\n')
        self.mock("brew", '''case "$*" in
    list*) echo "claude 1.0,abc" ;;
    outdated*) printf '%s' '{"casks":[{"name":"claude","installed_versions":["1.0,abc"],"current_version":"1.1,def"}]}' ;;
    *) echo "BREW $*" >> "$CALL_LOG" ;;
esac
''')
        for name in ("claude", "droid"):
            self.mock(name, f'echo "NATIVE {name} $*" >> "$CALL_LOG"\n')

    def install(self, *tools):
        versions = {tool: [{"version": "1.0.0", "installed": True}] for tool in tools}
        self.env["MISE_LIST"] = json.dumps(versions)

    def outdate(self, *tools):
        upgrade = {"current": "1.0.0", "latest": "1.1.0"}
        self.env["MISE_OUTDATED"] = json.dumps({tool: upgrade for tool in tools})

    def mock(self, name, body):
        target = self.bin / name
        target.write_text("#!/bin/sh\n" + body)
        target.chmod(0o755)

    def run_updater(self, name="pi-update", *args):
        return subprocess.run(
            [str(self.bin / name), *args],
            cwd=self.project,
            env=self.env,
            text=True,
            capture_output=True,
            check=False,
        )

    def calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def assertLine(self, pattern, result):
        self.assertRegex(result.stdout, rf"(?m)^\s*{pattern}$")

    def test_packages_update_before_tstack_syncs_with_its_own_tools(self):
        self.env["PI_BIN"] = "stale override"
        result = self.run_updater()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        calls = self.calls()
        self.assertEqual(len(calls), 6, calls)
        self.assertIn(f"upgrade {TOOL}|", calls[0])
        self.assertIn("update --extensions", calls[1])
        self.assertIn("update --models", calls[2])
        in_tstack = f"-C {self.tstack} exec -- bun run --cwd {self.tstack}"
        self.assertIn(f"{in_tstack} pi:sync-packages", calls[3])
        self.assertIn(f"PI_BIN={self.env['CANONICAL_PI']}", calls[3])
        self.assertIn(f"{in_tstack} verify", calls[4])
        self.assertIn(f"{in_tstack} tstack install", calls[5])
        self.assertTrue(all(call.startswith(f"{self.home}|") for call in calls))
        self.assertLine("✔ Pi +updated +1.0.0 → 1.1.0", result)
        self.assertNotIn("output of", result.stdout)
        self.assertNotIn("\x1b", result.stdout)

    def test_current_pi_still_updates_its_packages(self):
        self.outdate()
        result = self.run_updater()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("update --extensions", self.calls()[0])
        self.assertLine("─ Pi CLI +up to date", result)
        self.assertLine("✔ Pi +done +1.0.0", result)

    def test_relative_tstack_override(self):
        tstack = self.project / "custom tstack"
        tstack.mkdir()
        (tstack / "package.json").write_text("{}")
        self.env["TSTACK_DIR"] = "custom tstack"
        self.assertEqual(self.run_updater().returncode, 0)
        self.assertIn(f"--cwd {tstack} pi:sync-packages", self.calls()[3])

    def test_installed_tstack_checkout_is_synced(self):
        relocated = self.root / "relocated tstack"
        relocated.mkdir()
        (relocated / "package.json").write_text("{}")
        self.mock("tstack", f'[ "$1" = root ] && printf "%s\\n" "{relocated}"\n')
        self.assertEqual(self.run_updater().returncode, 0)
        self.assertIn(f"--cwd {relocated} pi:sync-packages", self.calls()[3])

    def test_override_wins_over_installed_checkout(self):
        self.mock("tstack", 'echo /nowhere\n')
        self.env["TSTACK_DIR"] = str(self.tstack)
        self.assertEqual(self.run_updater().returncode, 0)
        self.assertIn(f"--cwd {self.tstack} pi:sync-packages", self.calls()[3])

    def test_missing_tstack_skips_sync_but_updates_packages(self):
        self.env["TSTACK_DIR"] = str(self.root / "missing")
        result = self.run_updater()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertRegex(result.stdout, "Sync tstack +not run +tstack not found at")
        self.assertEqual(len(self.calls()), 3)
        self.assertIn("update --models", self.calls()[-1])

    def test_failures_stop_subsequent_steps(self):
        for variable, count in (("UPGRADE_STATUS", 1), ("SYNC_STATUS", 4), ("VERIFY_STATUS", 5)):
            with self.subTest(variable=variable):
                self.log.unlink(missing_ok=True)
                self.env[variable] = "1"
                result = self.run_updater()
                self.assertEqual(result.returncode, 1)
                self.assertEqual(len(self.calls()), count)
                self.assertLine("✖ Pi +failed +1.0.0 → 1.1.0", result)
                self.assertLine("─ Integrations +not run", result)
                self.assertIn("output of", result.stdout)
                self.assertIn("Full log: ~/.local/state/update-ai-tools/pi-", result.stdout)
                self.env.pop(variable)

    def test_missing_pi_is_an_error(self):
        self.install()
        result = self.run_updater()
        self.assertEqual(result.returncode, 1)
        self.assertIn("pi is not installed", result.stderr)
        self.assertEqual(self.calls(), [])

    def test_install_conflicts_warn_without_failing(self):
        self.env["INSTALL_STATUS"] = "1"
        result = self.run_updater()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertLine("⚠ Install settings +needs you +conflicts, run `tstack doctor`", result)
        self.assertLine("⚠ Pi +needs you +1.0.0 → 1.1.0", result)
        self.assertEqual(len(self.calls()), 6)

    def test_bad_arguments_are_rejected_without_updates(self):
        for name in ("pi-update", "update-ai-tools"):
            self.assertEqual(self.run_updater(name, "--all").returncode, 2)
        self.assertEqual(self.calls(), [])

    def test_update_ai_tools_updates_every_tool_and_pi(self):
        result = self.run_updater("update-ai-tools")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        calls = "\n".join(self.calls())
        for tool in CLIS:
            self.assertIn(f"|-C {self.home} upgrade {tool}|", calls)
        self.assertIn("BREW upgrade --cask --greedy claude", calls)
        self.assertIn("pi:sync-packages", calls)
        self.assertNotIn("NATIVE", calls)
        self.assertNotIn("STALE PI", calls)
        self.assertLine("✔ Claude desktop +updated +1.0 → 1.1", result)
        self.assertIn("6 updated", result.stdout)

    def test_current_tools_are_not_upgraded(self):
        self.outdate("npm:droid")
        result = self.run_updater("update-ai-tools")
        upgrades = [call for call in self.calls() if "upgrade npm" in call or "upgrade claude" in call]
        self.assertEqual(len(upgrades), 1)
        self.assertIn("upgrade npm:droid", upgrades[0])
        self.assertLine("─ Codex +up to date +1.0.0", result)

    def test_a_failed_tool_does_not_stop_the_others(self):
        self.env["CODEX_STATUS"] = "1"
        result = self.run_updater("update-ai-tools")
        self.assertEqual(result.returncode, 1)
        self.assertLine("✖ Codex +failed +1.0.0 → 1.1.0", result)
        self.assertLine("✔ Droid +updated +1.0.0 → 1.1.0", result)
        self.assertIn("output of -C", result.stdout)

    def test_a_failed_check_fails_its_tools(self):
        self.env["OUTDATED_STATUS"] = "1"
        result = self.run_updater("update-ai-tools")
        self.assertEqual(result.returncode, 1)
        self.assertLine("✖ Codex +failed +1.0.0", result)
        self.assertLine("✔ Claude desktop +updated +1.0 → 1.1", result)

    def test_update_ai_tools_self_updates_unmanaged_native_clis(self):
        self.install()
        result = self.run_updater("update-ai-tools")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        calls = "\n".join(self.calls())
        self.assertIn("NATIVE claude update", calls)
        self.assertIn("NATIVE droid update", calls)


if __name__ == "__main__":
    unittest.main()
