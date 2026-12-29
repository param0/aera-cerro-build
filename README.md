<a href="https://param0.github.io/aera-cerro-build/?lang=en"><img src="assets/banner.jpg" width="100%" alt="AERA Recovery for nubia Z60 Ultra"></a>

# AERA Recovery for nubia Z60 Ultra

Unofficial AERA Recovery R1.0 Beta for nubia Z60 Ultra (NX721J / cerro): Android data decryption, Wi-Fi 7, built-in browser, ADB Sideload, backups, and a one-click browser installer.

**[Download release](../../releases/latest)** &nbsp;·&nbsp; **[Flash right from the browser](https://param0.github.io/aera-cerro-build/flash/)** &nbsp;·&nbsp; **[Try the installer in your browser](https://param0.github.io/aera-cerro-build/?lang=en#install)** &nbsp;·&nbsp; [Project page](https://param0.github.io/aera-cerro-build/?lang=en) &nbsp;·&nbsp; [По-русски](README.ru.md)

## What works

<a href="https://param0.github.io/aera-cerro-build/?lang=en#works"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/status-en-dark.svg"><img src="assets/status-en-light.svg" width="100%" alt="AERA Recovery for nubia Z60 Ultra"></picture></a>

A blue tile works, an outlined one works partly, a grey one is not supported yet. On the [project page](https://param0.github.io/aera-cerro-build/?lang=en#works) the tiles are clickable; the same details are listed below:

<details>
<summary><b>Detailed feature list</b></summary>
<br>

- **Decryption**. Decrypts Android FBE user storage right inside Recovery.
- **ADB Sideload**. OTA zip sideloading, MTP storage access and full ADB shell.
- **Recovery Wi-Fi**. Working Wi-Fi bring-up script (rfkill + vendor config) and plugin catalog.
- **Built-in Browser**. WPE WebKit browser works out of the box with cgroup2 and kgsl GPU access.
- **Display & Touch**. Sharp full-screen UI with fixed pixel format and responsive touch.
- **Multiboot ready**. Recommended Recovery for the Windows 11, Arch Linux ARM and UEFI installers.
- **Terminal**. Full root terminal with BusyBox and UFS partition tools.
- **10 fixes**. All 10 hardware-verified fixes documented and applied cleanly in one script.

</details>

## Browser-based auto-installer (Windows / Linux / macOS)

There are two ways, both verify the checksum:

- **[From the browser](https://param0.github.io/aera-cerro-build/flash/)**: Chrome, Edge or Opera, no programs to install. Put the phone into Fastboot, the image goes to both slots.
- **The auto-installer on a computer** below: downloads the release, `adb` and `fastboot`. Your own files work too.

The browser installer downloads AERA, checks MD5, reboots into Fastboot, flashes recovery_a & recovery_b, and boots straight into AERA.

1. Download the [repository archive](https://github.com/param0/aera-cerro-build/archive/refs/heads/master.zip) and unpack all of it.
2. Run `install.cmd` on Windows (downloads Python and `adb`/`fastboot` automatically if missing), `./install.sh` on Linux, or `install.command` on macOS.
3. A step-by-step wizard opens in your browser: it detects the phone, downloads and verifies the latest GitHub release automatically, and runs the installation safely.

1. **Connect the phone.** The bootloader must be unlocked. Android (USB debugging), Recovery or Fastboot all work.
2. **Run the auto-installer.** Unpack the archive and run <code>install.cmd</code> (Windows), <code>./install.sh</code> (Linux) or <code>install.command</code> (macOS).
3. **Flash or boot once.** Choose permanent flash (<code>recovery_a</code> + <code>recovery_b</code>) or temporary <code>fastboot boot</code>.

<details>
<summary><b>Command-line mode (without a browser)</b></summary>
<br>

```sh
./install.sh --console
```

Run `./install.sh --help` for all options.

</details>

<details>
<summary><b>Build from source (10 hardware fixes)</b></summary>
<br>

```bash
bash build-aera-cerro.sh              # full sync (~90 GB) + build
NO_SYNC=1   bash build-aera-cerro.sh  # rebuild only
```

`build-aera-cerro.sh` applies and documents 10 device-tested fixes (bp2a release target, pixel format, USB/ADB, WCN7850 Wi-Fi, BusyBox, cgroup2 + kgsl for WPE browser, and UPX compression to fit inside the 100 MB recovery partition).

</details>

## Questions

<details>
<summary><b>Does flashing AERA Recovery erase my data?</b></summary>
<br>

No. Only recovery_a and recovery_b are written; your OS and files stay untouched.

</details>

<details>
<summary><b>Why use AERA Recovery?</b></summary>
<br>

AERA offers modern Android decryption, Wi-Fi and full Recovery ADB, making it the ideal base for installing Windows 11, Arch Linux ARM and custom ROMs.

</details>

<details>
<summary><b>How do I build AERA from source?</b></summary>
<br>

Run <code>bash build-aera-cerro.sh</code> (needs ~90 GB, builds both .img and flashable .zip with all 10 documented fixes).

</details>

---

Other nubia Z60 Ultra (`cerro`) projects: [Windows 11](https://github.com/param0/Nubia-Z60-Ultra-Windows) · [Arch Linux ARM](https://github.com/param0/Nubia-Z60-Ultra-ArchLinuxARM) · [UEFI Boot Menu](https://github.com/param0/Nubia-Z60-Ultra-UEFI) · [Infinity X 17](https://github.com/param0/infinity-x-cerro) · [uwuAOSP 17](https://github.com/param0/uwuaosp-cerro)
