// Updates (docs/release.md §3): a newer build of the TSX (an OTA package) is downloaded and runs
// from the next start; a newer app (native code, the bridge) is offered in NSH's own prompt, which
// installs it on quit or on relaunch. Beta builds ("-beta." versions) follow the beta channel.
// Without "updater" in nsh.json (a development run, or before the release keys exist) both checks
// find nothing.
import { checkForPackage, downloadPackage, promptForUpdate, shellInfo } from "nsh/updater";

/** How often a menu-bar app, which rarely quits, looks again. */
const EVERY_MS = 6 * 60 * 60 * 1000;

const channel = () => (shellInfo().version?.includes("-beta.") ? "beta" : null);

/** `asked`: from "Check for Updates…", so the prompt also says when there is nothing new. */
export async function checkForUpdates(asked = false) {
  try {
    if (await checkForPackage()) await downloadPackage();
  } catch (error) {
    console.warn("package check failed:", error);
  }
  await promptForUpdate({ quiet: !asked, channel: channel() });
}

export function watchForUpdates() {
  void checkForUpdates();
  setInterval(() => void checkForUpdates(), EVERY_MS);
}
