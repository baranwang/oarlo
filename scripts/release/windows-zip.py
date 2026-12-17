"""The Windows release archive: nsh's .zip with the oarlo CLI in bin/ beside Oarlo.exe (where
the app looks for it, setup.rs find_cli; Windows takes oarlo.exe and Oarlo.exe for one file),
every .exe and .dll signed when WINDOWS_SIGN=1 (scripts/release/sign-windows.ps1), and the
entries in nsh's layout, under its top folder if it has one, so the updater installs it as nsh's.
Usage: python windows-zip.py <nsh .zip> <oarlo.exe> <out .zip>
"""
import os, shutil, subprocess, sys, tempfile, zipfile

src, cli, out = sys.argv[1:4]
here = os.path.dirname(os.path.abspath(__file__))
with zipfile.ZipFile(src) as z, tempfile.TemporaryDirectory() as stage:
    names = z.namelist()
    first = names[0].split("/")[0]
    top = first + "/" if all(n.startswith(first + "/") for n in names) else ""
    z.extractall(stage)
    os.makedirs(os.path.join(stage, top, "bin"), exist_ok=True)
    shutil.copy(cli, os.path.join(stage, top, "bin", "oarlo.exe"))
    names.append(top + "bin/oarlo.exe")
    if os.environ.get("WINDOWS_SIGN") == "1":
        for n in names:
            if n.lower().endswith((".exe", ".dll")):
                subprocess.run(["pwsh", "-NoProfile", "-File", os.path.join(here, "sign-windows.ps1"),
                                os.path.join(stage, n)], check=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as w:
        for n in names:
            w.write(os.path.join(stage, n), n)
    print("\n".join(names))
