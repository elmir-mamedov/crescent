---
name: windows-vm
description: Try a crescent change on Windows, in the maintainer's Windows 11 VM reached over `ssh crescent-win`. It is for changes to how crescent runs there - app/shell/windows/, install.ps1, what the installer or the launcher do on Windows - which neither crescent dev nor a browser on a Mac shows. Offer it to the maintainer rather than deciding it, and start only once they have started the VM.
---

# Trying a change on the Windows VM

The maintainer keeps a Windows 11 VM in UTM, with crescent installed by the one-liner. While it runs, `ssh crescent-win` reaches it from the Mac, in Windows PowerShell. It keeps Windows' default execution policy, so a script file runs as `powershell -ExecutionPolicy Bypass -File <file>`.

## Installing a branch there

1. Build `kb25.zip` with `npm run build:release`, from `app/`. It builds both windows, so it needs the .NET SDK on the Mac (`DOTNET` names a `dotnet` not on `PATH`).
2. Copy it and `dist/install.ps1` in with `scp`.
3. Write `0.0.0` into `$env:LOCALAPPDATA\KB25\app\VERSION`, since the installer leaves a copy of the same version alone.
4. Run `install.ps1` the way `release.yml` does, with `KB25_ZIP` naming the zip: `$env:KB25_ZIP = "<zip>"; Get-Content <install.ps1> -Raw | Invoke-Expression`.

## Running what opens a window

A program started over SSH never reaches the VM's screen, so a window it opens is one nobody sees. So run the installer, and anything else that opens crescent, through `$HOME\vm-tools\run-on-desktop.ps1 -Script <file>`. `$HOME\vm-tools\crescent-status.ps1` shows the version, crescent's processes and the end of `kb25.log`.

## Keep in mind

- A test that changes the VM runs in UTM's "Run without saving changes", which keeps its base state.
- The VM runs Windows on ARM, while most people use x64.
