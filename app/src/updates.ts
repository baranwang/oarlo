// OTA updates (docs/release.md §3.1): a newer build of the app's TSX, signed, downloaded now and run
// from the next cold start. The app itself updates from the App Store, or on Android from the
// APK the website offers. Without "updater" in nsh.json (a development run, or before the release
// keys exist) nothing is found.
import { checkForPackage, downloadPackage } from "nsh/updater";

export async function checkForPackageUpdate() {
  try {
    if (await checkForPackage()) await downloadPackage();
  } catch (error) {
    console.warn("update check failed:", error); // the next start or return tries again
  }
}
