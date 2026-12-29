#!/usr/bin/env python3
"""Cross-platform browser & CLI auto-installer (adb / fastboot).
Zero external dependencies (Python 3.9+ stdlib only)."""
from __future__ import annotations

import argparse
import hashlib
import http.server
import json
import os
import platform
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
import urllib.parse
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
WORKDIR = Path.home() / ("xigua-install" if CFG.get("device") == "xigua" else "cerro-install")
PT_DIR = WORKDIR / "platform-tools"
DL_DIR = WORKDIR / "downloads" / CFG["repo"]
UA = "rom-web-installer/3.0"
MIME = {".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml"}

PT_URLS = {
    "Windows": "https://dl.google.com/android/repository/platform-tools-latest-windows.zip",
    "Linux": "https://dl.google.com/android/repository/platform-tools-latest-linux.zip",
    "Darwin": "https://dl.google.com/android/repository/platform-tools-latest-darwin.zip",
}

STATE = {
    "stage": "idle",       # idle | work | done | failed
    "step": "",
    "step_en": "",
    "pct": 0,
    "log": [],
    "error": "",
    "release": None,
}
LOCK = threading.Lock()
WORKER: threading.Thread | None = None


def log(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    with LOCK:
        STATE["log"].append(line)
        if len(STATE["log"]) > 600:
            STATE["log"] = STATE["log"][-600:]
    if not sys.stdout.isatty():
        return
    try:
        print(line, flush=True)
    except Exception:
        pass


def set_progress(ru: str, en: str, pct: int | None = None) -> None:
    with LOCK:
        STATE["step"] = ru
        STATE["step_en"] = en
        if pct is not None:
            STATE["pct"] = max(0, min(100, int(pct)))


def find_tool(name: str) -> str | None:
    ext = ".exe" if os.name == "nt" else ""
    for base in (PT_DIR / "platform-tools", PT_DIR, ROOT / "tools", ROOT / "tools/bin"):
        cand = base / f"{name}{ext}"
        if cand.is_file():
            return str(cand)
    return shutil.which(name)


def ensure_platform_tools() -> tuple[str, str]:
    adb = find_tool("adb")
    fb = find_tool("fastboot")
    if adb and fb:
        return adb, fb
    sysname = platform.system()
    url = PT_URLS.get(sysname)
    if not url:
        raise RuntimeError(f"Please install adb and fastboot manually on {sysname}.")
    PT_DIR.mkdir(parents=True, exist_ok=True)
    zpath = PT_DIR / "platform-tools.zip"
    set_progress("Скачиваю adb и fastboot (Google platform-tools)…", "Downloading adb and fastboot (Google platform-tools)…", 5)
    log(f"Downloading {url}")
    download_file(url, zpath)
    with zipfile.ZipFile(zpath) as zf:
        zf.extractall(PT_DIR)
    zpath.unlink(missing_ok=True)
    for t in ("adb", "fastboot"):
        p = PT_DIR / "platform-tools" / t
        if p.exists() and os.name != "nt":
            p.chmod(0o755)
    adb, fb = find_tool("adb"), find_tool("fastboot")
    if not adb or not fb:
        raise RuntimeError("Could not locate adb/fastboot after extracting platform-tools.")
    return adb, fb


def run_cmd(cmd: list[str], timeout: int = 30) -> tuple[int, str]:
    kw = {"stdout": subprocess.PIPE, "stderr": subprocess.STDOUT, "text": True, "errors": "replace", "timeout": timeout}
    if os.name == "nt":
        kw["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
    try:
        p = subprocess.run(cmd, **kw)
        return p.returncode, p.stdout or ""
    except Exception as e:
        return 1, str(e)


def detect_phone() -> dict:
    adb = find_tool("adb")
    fb = find_tool("fastboot")
    info = {
        "connected": False,
        "mode": "none",
        "serial": "",
        "model": "",
        "device": "",
        "slot": "",
        "unlocked": None,
        "has_tools": bool(adb and fb),
        "ok_device": True,
    }
    if adb:
        rc, out = run_cmd([adb, "devices", "-l"], timeout=8)
        if rc == 0:
            for line in out.splitlines()[1:]:
                line = line.strip()
                if not line or line.startswith("*"):
                    continue
                parts = line.split()
                if len(parts) < 2:
                    continue
                serial, st = parts[0], parts[1]
                if st in ("device", "recovery", "sideload", "unauthorized"):
                    info["connected"] = True
                    info["serial"] = serial
                    info["mode"] = "android" if st == "device" else st
                    for tok in parts[2:]:
                        if tok.startswith("model:"):
                            info["model"] = tok.split(":", 1)[1]
                        elif tok.startswith("device:"):
                            info["device"] = tok.split(":", 1)[1]
                    if st in ("device", "recovery"):
                        _, dev = run_cmd([adb, "-s", serial, "shell", "getprop ro.product.device"], timeout=5)
                        dev = dev.strip()
                        if dev:
                            info["device"] = dev
                        _, slot = run_cmd([adb, "-s", serial, "shell", "getprop ro.boot.slot_suffix"], timeout=5)
                        info["slot"] = slot.strip().lstrip("_")
                    break
    if not info["connected"] and fb:
        rc, out = run_cmd([fb, "devices"], timeout=8)
        if rc == 0:
            for line in out.splitlines():
                parts = line.strip().split()
                if len(parts) >= 2 and parts[1] == "fastboot":
                    info["connected"] = True
                    info["serial"] = parts[0]
                    info["mode"] = "fastboot"
                    _, gv = run_cmd([fb, "-s", parts[0], "getvar", "product"], timeout=5)
                    m = re.search(r"product:\s*(\S+)", gv)
                    if m:
                        info["device"] = m.group(1)
                    _, ul = run_cmd([fb, "-s", parts[0], "getvar", "unlocked"], timeout=5)
                    m2 = re.search(r"unlocked:\s*(\S+)", ul)
                    if m2:
                        info["unlocked"] = m2.group(1).lower() == "yes"
                    _, sl = run_cmd([fb, "-s", parts[0], "getvar", "current-slot"], timeout=5)
                    m3 = re.search(r"current-slot:\s*(\S+)", sl)
                    if m3:
                        info["slot"] = m3.group(1)
                    break
    if info["device"]:
        low = info["device"].lower()
        info["ok_device"] = any(k in low for k in CFG["codenames"])
    return info


def fetch_latest_release() -> dict:
    with LOCK:
        if STATE["release"]:
            return STATE["release"]
    url = f"https://api.github.com/repos/param0/{CFG['repo']}/releases/latest"
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.loads(r.read().decode("utf-8"))
    rel = {
        "tag": data.get("tag_name", ""),
        "name": data.get("name", ""),
        "assets": [
            {"name": a["name"], "size": a["size"], "url": a["browser_download_url"], "sha256": (a.get("digest") or "").replace("sha256:", "")}
            for a in data.get("assets", [])
        ],
    }
    with LOCK:
        STATE["release"] = rel
    return rel


def download_file(url: str, dst: Path, expected_size: int = 0, pct_base: int = 0, pct_span: int = 0, label: str = "") -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() and expected_size and dst.stat().st_size == expected_size:
        log(f"Using cached {dst.name}")
        return
    part = dst.with_suffix(dst.suffix + ".downloading")
    existing = part.stat().st_size if part.exists() else 0
    headers = {"User-Agent": UA}
    if existing > 0 and expected_size and existing < expected_size:
        headers["Range"] = f"bytes={existing}-"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=60) as resp:
        is_partial = resp.status == 206
        mode = "ab" if is_partial else "wb"
        got = existing if is_partial else 0
        total = expected_size or int(resp.headers.get("Content-Length") or 0) + got
        t0 = time.monotonic()
        with open(part, mode) as f:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                f.write(chunk)
                got += len(chunk)
                if pct_span and total > 0 and time.monotonic() - t0 > 0.25:
                    t0 = time.monotonic()
                    mb = got / 1e6
                    tot_mb = total / 1e6
                    set_progress(
                        f"Скачиваю {label or dst.name}: {mb:.0f} / {tot_mb:.0f} МБ",
                        f"Downloading {label or dst.name}: {mb:.0f} / {tot_mb:.0f} MB",
                        pct_base + int(pct_span * got / total),
                    )
    part.replace(dst)


def file_hash(path: Path, algo: str = "sha256") -> str:
    h = hashlib.new(algo)
    with open(path, "rb") as f:
        while True:
            b = f.read(4 * 1024 * 1024)
            if not b:
                break
            h.update(b)
    return h.hexdigest().lower()


def stream_proc(cmd: list[str], on_line=None, cwd: Path | None = None) -> int:
    log("$ " + " ".join(cmd))
    kw = {
        "stdout": subprocess.PIPE,
        "stderr": subprocess.STDOUT,
        "text": True,
        "errors": "replace",
        "bufsize": 1,
        "cwd": str(cwd) if cwd else None,
    }
    if os.name == "nt":
        kw["creationflags"] = 0x08000000
    proc = subprocess.Popen(cmd, **kw)
    assert proc.stdout is not None
    for line in proc.stdout:
        line = line.rstrip("\r\n")
        if line:
            log(line)
            if on_line:
                on_line(line)
    return proc.wait()


def parse_sums(text: str) -> dict[str, str]:
    out = {}
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^([0-9a-fA-F]{32,64})\s+\*?(.+)$", line)
        if m:
            out[Path(m.group(2).strip()).name] = m.group(1).lower()
    return out


def hash_range(path: Path, start: int, size: int) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        f.seek(start)
        while size > 0:
            b = f.read(min(size, 4 * 1024 * 1024))
            if not b:
                break
            h.update(b)
            size -= len(b)
    return h.hexdigest()


def check_local(path: Path) -> None:
    """Compare a file chosen by the user with the latest release. A joined archive is checked part by part."""
    try:
        assets = fetch_latest_release()["assets"]
    except Exception as e:
        log(f"GitHub is unreachable, SHA-256 of {path.name} was not compared ({e})")
        return
    size = path.stat().st_size
    parts = sorted((a for a in assets if re.search(CFG.get("part_re") or "$^", a["name"], re.I)), key=lambda a: a["name"])
    same = next((a for a in assets if a["name"] == path.name), None)
    if parts and sum(a["size"] for a in parts) == size:
        todo, at = [], 0
        for a in parts:
            todo.append((a, at))
            at += a["size"]
    elif same:
        todo = [(same, 0)]
    else:
        log(f"{path.name} is not from the latest release, nothing to compare its SHA-256 with")
        return
    for a, at in todo:
        if not a.get("sha256"):
            continue
        set_progress(f"Проверяю SHA-256: {a['name']}…", f"Verifying SHA-256: {a['name']}…", 40)
        if a["size"] != size and len(todo) == 1 or hash_range(path, at, a["size"]) != a["sha256"]:
            raise RuntimeError(f"SHA-256 mismatch: {path.name} is damaged or not from the latest release.")
        log(f"SHA-256 OK: {a['name']}")


def check_ota(path: Path) -> None:
    """The archive must be a sideload package for this very phone."""
    try:
        with zipfile.ZipFile(path) as z:
            meta = z.read("META-INF/com/android/metadata").decode("utf-8", "replace")
    except (zipfile.BadZipFile, KeyError) as e:
        raise RuntimeError(f"{path.name} is not a complete OTA package ({e}).")
    m = re.search(r"^pre-device=(.+)$", meta, re.M)
    if m and not any(k in m.group(1).lower() for k in CFG["codenames"]):
        raise RuntimeError(f"This ROM is for a different phone: {m.group(1).strip()} (expected {CFG['device_name']}).")


def check_image(path: Path) -> None:
    with open(path, "rb") as f:
        if f.read(8) != b"ANDROID!":
            raise RuntimeError(f"{path.name} is not an Android image.")


def wait_for_mode(adb: str, fb: str, want: tuple[str, ...], timeout: int = 90) -> dict:
    t0 = time.monotonic()
    while time.monotonic() - t0 < timeout:
        ph = detect_phone()
        if ph["connected"] and ph["mode"] in want:
            return ph
        time.sleep(1.5)
    raise RuntimeError(f"Timed out waiting for phone in mode: {', '.join(want)}")


def work_cerro(opts: dict) -> None:
    adb, _ = ensure_platform_tools()
    mode = opts.get("mode", "4")
    lang = opts.get("lang", "ru")
    if mode == "sync":
        script = ROOT / "tools/sync-patchlevel.py"
        if not script.exists():
            raise RuntimeError("tools/sync-patchlevel.py not found in repository.")
        set_progress("Синхронизирую патч безопасности Android…", "Syncing Android security patch level…", 20)
        cmd = [sys.executable, str(script), "--flash"]
        if opts.get("local_path"):
            cmd += ["--boot", opts["local_path"]]
        rc = stream_proc(cmd, cwd=ROOT)
        if rc != 0:
            raise RuntimeError(f"sync-patchlevel.py exited with code {rc}")
        set_progress("Готово!", "Done!", 100)
        return

    script = ROOT / "tools/install-cerro.py"
    if not script.exists():
        raise RuntimeError("tools/install-cerro.py not found in repository.")
    cmd = [sys.executable, "-u", str(script), "--mode", str(mode), "--adb", adb, "--lang", lang, "--yes"]
    if opts.get("arch_gb") and str(mode) in ("1", "2"):
        cmd += ["--size", str(int(opts["arch_gb"]))]
    if opts.get("local_path"):
        flag = "--uefi" if CFG["repo"] == "Nubia-Z60-Ultra-UEFI" else "--rootfs"
        if not Path(opts["local_path"]).is_file():
            raise RuntimeError(f"File not found: {opts['local_path']}")
        cmd += [flag, opts["local_path"]]

    set_progress("Запускаю установщик…", "Starting installer…", 10)
    step_pct = [12]

    def track(line: str):
        low = line.lower()
        if "download" in low or "скачив" in low:
            step_pct[0] = max(step_pct[0], 25)
            set_progress("Скачиваю файлы релиза…", "Downloading release files…", step_pct[0])
        elif "backup" in low or "копи" in low:
            step_pct[0] = max(step_pct[0], 40)
            set_progress("Сохраняю резервную копию…", "Saving backup…", step_pct[0])
        elif "partition" in low or "размет" in low:
            step_pct[0] = max(step_pct[0], 55)
            set_progress("Размечаю память…", "Partitioning storage…", step_pct[0])
        elif "rootfs" in low or "extract" in low or "распак" in low or "tar" in low:
            step_pct[0] = max(step_pct[0], 72)
            set_progress("Разворачиваю Arch Linux ARM…", "Deploying Arch Linux ARM…", step_pct[0])
        elif "uefi" in low or "flash" in low or "прошив" in low:
            step_pct[0] = max(step_pct[0], 88)
            set_progress("Записываю UEFI и меню загрузки…", "Writing UEFI and boot menu…", step_pct[0])

    rc = stream_proc(cmd, on_line=track, cwd=ROOT)
    if rc != 0:
        raise RuntimeError(f"Installer exited with code {rc}. Check the log above.")
    set_progress("Установка завершена!", "Installation complete!", 100)


def work_rom(opts: dict) -> None:
    adb, fb = ensure_platform_tools()
    mode = opts.get("mode", "update")
    local_path = (opts.get("local_path") or "").strip()
    recovery_img: Path | None = None

    if local_path:
        ota_zip = Path(local_path)
        if not ota_zip.is_file():
            raise RuntimeError(f"File not found: {ota_zip}")
        log(f"Using local OTA archive: {ota_zip}")
        check_local(ota_zip)
        if mode == "recovery_and_rom":
            recovery_img = Path(opts.get("recovery_path") or "")
            if not recovery_img.is_file():
                raise RuntimeError("recovery.img was not selected.")
            check_local(recovery_img)
            check_image(recovery_img)
    else:
        set_progress("Ищу последний релиз на GitHub…", "Checking latest GitHub release…", 8)
        rel = fetch_latest_release()
        tag_dir = DL_DIR / (rel["tag"] or "latest")
        tag_dir.mkdir(parents=True, exist_ok=True)
        assets = {a["name"]: a for a in rel["assets"]}

        sums: dict[str, str] = {}
        for sname in ("SHA256SUMS", "SHA256SUMS.txt"):
            if sname in assets:
                sp = tag_dir / sname
                download_file(assets[sname]["url"], sp, assets[sname]["size"], label=sname)
                sums = parse_sums(sp.read_text(encoding="utf-8", errors="ignore"))
                break

        parts = sorted((a for a in rel["assets"] if ".zip.part" in a["name"]), key=lambda a: a["name"])
        single_zips = [a for a in rel["assets"] if a["name"].endswith(".zip")]

        if mode == "recovery_and_rom" and "recovery.img" in assets:
            recovery_img = tag_dir / "recovery.img"
            download_file(assets["recovery.img"]["url"], recovery_img, assets["recovery.img"]["size"], 10, 6, "recovery.img")
            if "recovery.img" in sums and file_hash(recovery_img) != sums["recovery.img"]:
                raise RuntimeError("SHA-256 mismatch for recovery.img")

        if parts:
            base_name = re.sub(r"\.part[-_]?\d+$", "", parts[0]["name"])
            ota_zip = tag_dir / base_name
            need_join = not (ota_zip.exists() and base_name in sums and file_hash(ota_zip) == sums[base_name])
            if need_join:
                span = 46 // max(1, len(parts))
                part_paths = []
                for idx, pa in enumerate(parts):
                    pp = tag_dir / pa["name"]
                    download_file(pa["url"], pp, pa["size"], 16 + idx * span, span, pa["name"])
                    if pa["name"] in sums:
                        set_progress(f"Проверяю SHA-256: {pa['name']}…", f"Verifying SHA-256: {pa['name']}…", 16 + (idx + 1) * span)
                        if file_hash(pp) != sums[pa["name"]]:
                            pp.unlink(missing_ok=True)
                            raise RuntimeError(f"SHA-256 mismatch for {pa['name']}. Please run again.")
                    part_paths.append(pp)
                set_progress("Склеиваю части OTA-архива…", "Joining OTA archive parts…", 64)
                with open(ota_zip, "wb") as out_f:
                    for pp in part_paths:
                        with open(pp, "rb") as in_f:
                            shutil.copyfileobj(in_f, out_f, 4 * 1024 * 1024)
                if base_name in sums:
                    set_progress("Проверяю SHA-256 итогового архива…", "Verifying final archive SHA-256…", 68)
                    if file_hash(ota_zip) != sums[base_name]:
                        ota_zip.unlink(missing_ok=True)
                        raise RuntimeError(f"SHA-256 mismatch for joined {base_name}")
                log(f"Verified {ota_zip.name} ({ota_zip.stat().st_size / 1e9:.2f} GB)")
        elif single_zips:
            za = single_zips[0]
            ota_zip = tag_dir / za["name"]
            download_file(za["url"], ota_zip, za["size"], 16, 48, za["name"])
            if za["name"] in sums and file_hash(ota_zip) != sums[za["name"]]:
                raise RuntimeError(f"SHA-256 mismatch for {za['name']}")
        else:
            raise RuntimeError("No OTA zip or .part files found in the latest GitHub release.")

    check_ota(ota_zip)
    if mode == "download_only":
        log(f"Saved and verified: {ota_zip}")
        set_progress(f"Архив готов и проверен: {ota_zip.name}", f"Archive ready & verified: {ota_zip.name}", 100)
        return

    ph = detect_phone()
    if not ph["connected"]:
        raise RuntimeError("Phone is not connected. Connect via USB-C and try again.")
    if not ph["ok_device"]:
        raise RuntimeError(f"Refusing to flash wrong device: {ph['device']} (expected {CFG['device_name']}).")

    if mode == "recovery_and_rom" and not recovery_img:
        raise RuntimeError("The release has no recovery.img.")
    if mode == "recovery_and_rom" and recovery_img:
        if ph["mode"] != "fastboot":
            set_progress("Перезагружаю телефон в Fastboot…", "Rebooting phone to Fastboot…", 70)
            run_cmd([adb, "-s", ph["serial"], "reboot", "bootloader"], timeout=15)
            ph = wait_for_mode(adb, fb, ("fastboot",), timeout=60)
        if not ph["ok_device"]:
            raise RuntimeError(f"Refusing to flash wrong device: {ph['device']} (expected {CFG['device_name']}).")
        if ph["unlocked"] is False:
            raise RuntimeError("The bootloader is locked. Unlock it first.")
        set_progress("Прошиваю Recovery из релиза…", "Flashing Recovery from release…", 74)
        for part in ("recovery_a", "recovery_b"):
            rc = stream_proc([fb, "-s", ph["serial"], "flash", part, str(recovery_img)])
            if rc != 0:
                raise RuntimeError(f"fastboot flash {part} failed")
        run_cmd([fb, "-s", ph["serial"], "reboot", "recovery"], timeout=15)
        set_progress("Жду загрузки Recovery (включите ADB Sideload)…", "Waiting for Recovery (enable ADB Sideload)…", 78)
        ph = wait_for_mode(adb, fb, ("recovery", "sideload"), timeout=120)

    if ph["mode"] == "android":
        set_progress("Перевожу телефон в режим ADB Sideload…", "Rebooting phone into ADB Sideload…", 76)
        run_cmd([adb, "-s", ph["serial"], "reboot", "sideload-auto-reboot"], timeout=15)
        ph = wait_for_mode(adb, fb, ("sideload", "recovery"), timeout=120)

    if ph["mode"] == "recovery":
        set_progress("Включите «ADB Sideload» на экране телефона…", "Tap “ADB Sideload” on the phone screen…", 78)
        ph = wait_for_mode(adb, fb, ("sideload",), timeout=180)

    set_progress("Прошиваю OTA через adb sideload…", "Flashing OTA via adb sideload…", 80)

    def on_side(line: str):
        m = re.search(r"(\d+)%", line)
        if m:
            p = int(m.group(1))
            set_progress(f"Прошивка OTA: {p}%", f"Flashing OTA: {p}%", 80 + int(p * 0.19))

    rc = stream_proc([adb, "-s", ph["serial"], "sideload", str(ota_zip)], on_line=on_side)
    if rc != 0:
        raise RuntimeError(f"adb sideload exited with code {rc}")
    if mode == "clean":
        set_progress("Прошито! Выполните Format Data в Recovery и перезагрузитесь.", "Flashed! Perform Format Data in Recovery and reboot.", 100)
    else:
        set_progress("Готово! Телефон можно перезагружать в систему.", "Done! You can reboot into the system.", 100)


def work_recovery(opts: dict) -> None:
    adb, fb = ensure_platform_tools()
    mode = opts.get("mode", "flash")
    local_path = (opts.get("local_path") or "").strip()

    if local_path:
        img = Path(local_path)
        if not img.is_file():
            raise RuntimeError(f"File not found: {img}")
        log(f"Using local recovery image: {img}")
        check_local(img)
    else:
        set_progress("Ищу последний релиз AERA на GitHub…", "Checking latest AERA release on GitHub…", 10)
        rel = fetch_latest_release()
        tag_dir = DL_DIR / (rel["tag"] or "latest")
        tag_dir.mkdir(parents=True, exist_ok=True)
        imgs = [a for a in rel["assets"] if a["name"].endswith(".img")]
        if not imgs:
            raise RuntimeError("No .img file found in the latest GitHub release.")
        ia = imgs[0]
        img = tag_dir / ia["name"]
        download_file(ia["url"], img, ia["size"], 15, 45, ia["name"])
        md5_asset = next((a for a in rel["assets"] if a["name"] == ia["name"] + ".md5"), None)
        if md5_asset:
            mp = tag_dir / md5_asset["name"]
            download_file(md5_asset["url"], mp, md5_asset["size"], 62, 3, md5_asset["name"])
            expected = mp.read_text(encoding="utf-8", errors="ignore").strip().split()[0].lower()
            set_progress("Проверяю MD5 образа…", "Verifying image MD5…", 66)
            if file_hash(img, "md5") != expected:
                img.unlink(missing_ok=True)
                raise RuntimeError("MD5 mismatch for downloaded AERA image.")
            log(f"MD5 verified: {expected}")

    check_image(img)
    if mode == "download_only":
        set_progress(f"Образ готов и проверен: {img.name}", f"Image ready & verified: {img.name}", 100)
        return

    ph = detect_phone()
    if not ph["connected"]:
        raise RuntimeError("Phone is not connected. Connect via USB-C and try again.")
    if not ph["ok_device"]:
        raise RuntimeError(f"Refusing to flash wrong device: {ph['device']} (expected {CFG['device_name']}).")

    if ph["mode"] in ("android", "recovery"):
        set_progress("Перевожу телефон в Fastboot…", "Rebooting phone to Fastboot…", 72)
        run_cmd([adb, "-s", ph["serial"], "reboot", "bootloader"], timeout=15)
        ph = wait_for_mode(adb, fb, ("fastboot",), timeout=60)

    if ph["unlocked"] is False:
        raise RuntimeError("Bootloader is locked! Unlock the bootloader before flashing AERA Recovery.")

    if mode == "boot":
        set_progress("Загружаю AERA временно (fastboot boot)…", "Booting AERA temporarily (fastboot boot)…", 85)
        rc = stream_proc([fb, "-s", ph["serial"], "boot", str(img)])
        if rc != 0:
            raise RuntimeError(f"fastboot boot failed (code {rc})")
        set_progress("Готово! AERA запущена на один раз.", "Done! AERA booted temporarily.", 100)
        return

    set_progress("Прошиваю recovery_a и recovery_b…", "Flashing recovery_a and recovery_b…", 82)
    for part in ("recovery_a", "recovery_b"):
        rc = stream_proc([fb, "-s", ph["serial"], "flash", part, str(img)])
        if rc != 0:
            raise RuntimeError(f"fastboot flash {part} failed (code {rc})")
    set_progress("Перезагружаю телефон в AERA Recovery…", "Rebooting into AERA Recovery…", 95)
    stream_proc([fb, "-s", ph["serial"], "reboot", "recovery"])
    set_progress("Готово! AERA Recovery установлена.", "Done! AERA Recovery is installed.", 100)


def start_job(opts: dict) -> None:
    global WORKER
    with LOCK:
        if STATE["stage"] == "work":
            raise RuntimeError("Installation is already running.")
        STATE.update(stage="work", step="Подготовка…", step_en="Preparing…", pct=2, log=[], error="")

    def runner():
        try:
            kind = CFG["kind"]
            if kind == "cerro":
                work_cerro(opts)
            elif kind == "rom":
                work_rom(opts)
            elif kind == "recovery":
                work_recovery(opts)
            else:
                raise RuntimeError(f"Unknown installer kind: {kind}")
            with LOCK:
                STATE["stage"] = "done"
        except Exception as e:
            log(f"ERROR: {e}")
            with LOCK:
                STATE["stage"] = "failed"
                STATE["error"] = str(e)

    WORKER = threading.Thread(target=runner, daemon=True)
    WORKER.start()


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code: int, body: bytes, ctype: str = "application/json; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _ours(self) -> bool:
        """Only this page may drive the phone: other web sites are refused."""
        port = self.server.server_address[1]
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        origin = self.headers.get("Origin")
        if self.headers.get("Host") in hosts and (not origin or origin.split("://", 1)[-1] in hosts):
            return True
        self.close_connection = True
        self._send(403, b'{"error":"forbidden"}')
        return False

    def do_PUT(self):
        """A file chosen in the browser. Parts come one after another and are appended to one archive."""
        if not self._ours():
            return
        url = urllib.parse.urlsplit(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        left = int(self.headers.get("Content-Length") or 0)
        try:
            if url.path != "/api/upload" or not left:
                raise RuntimeError("Nothing to receive.")
            if STATE["stage"] == "work":
                raise RuntimeError("Installation is already running.")
            name = re.sub(r"[^\w.+-]", "_", Path(q.get("name", "file").replace("\\", "/")).name)
            if q.get("kind") != "recovery":
                name = re.sub(r"\.part[-_]?\d+$", "", name)
            folder = DL_DIR / "chosen"
            folder.mkdir(parents=True, exist_ok=True)
            dst = folder / name
            if q.get("first") == "1" and dst.exists():
                dst.unlink()
            if shutil.disk_usage(folder).free < left + 200_000_000:
                raise RuntimeError(f"Not enough free space in {folder}.")
            with open(dst, "ab") as f:
                while left:
                    b = self.rfile.read(min(left, 1024 * 1024))
                    if not b:
                        raise RuntimeError("The transfer was interrupted.")
                    f.write(b)
                    left -= len(b)
            self._send(200, json.dumps({"path": str(dst)}).encode("utf-8"))
        except Exception as e:
            self.close_connection = True
            self._send(400, json.dumps({"error": str(e)}).encode("utf-8"))

    def do_GET(self):
        if not self._ours():
            return
        p = self.path.split("?", 1)[0]
        if p.startswith("/ui/"):
            f = HERE / "ui" / Path(p).name
            if f.is_file() and f.suffix in MIME:
                self._send(200, f.read_bytes(), MIME[f.suffix])
            else:
                self._send(404, b"")
            return
        if p in ("/", "/index.html"):
            self._send(200, (HERE / "page.html").read_bytes(), "text/html; charset=utf-8")
        elif p == "/api/config":
            self._send(200, json.dumps(CFG, ensure_ascii=False).encode("utf-8"))
        elif p == "/api/state":
            with LOCK:
                st = dict(STATE)
            self._send(200, json.dumps(st, ensure_ascii=False).encode("utf-8"))
        elif p == "/api/phone":
            self._send(200, json.dumps(detect_phone(), ensure_ascii=False).encode("utf-8"))
        elif p == "/api/release":
            try:
                rel = fetch_latest_release()
                self._send(200, json.dumps(rel, ensure_ascii=False).encode("utf-8"))
            except Exception as e:
                self._send(200, json.dumps({"tag": CFG.get("version", ""), "name": CFG["title_en"], "error": str(e)}).encode("utf-8"))
        else:
            self._send(404, b'{"error":"not found"}')

    def do_POST(self):
        if not self._ours():
            return
        p = self.path.split("?", 1)[0]
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n) if n else b"{}"
        data = json.loads(raw.decode("utf-8") or "{}")
        if p == "/api/start":
            try:
                start_job(data)
                self._send(200, b'{"ok":true}')
            except Exception as e:
                self._send(400, json.dumps({"error": str(e)}).encode("utf-8"))
        elif p == "/api/reset":
            with LOCK:
                if STATE["stage"] != "work":
                    STATE.update(stage="idle", step="", step_en="", pct=0, error="")
            self._send(200, b'{"ok":true}')
        else:
            self._send(404, b'{"error":"not found"}')


def run_console(args: argparse.Namespace) -> int:
    print(f"=== {CFG['title_en']} ({CFG['version']}) ===")
    modes = CFG["modes"]
    mode = args.mode
    if not mode:
        for i, m in enumerate(modes, 1):
            print(f"  {i}. {m['title_en']} — {m['desc_en']}")
        pick = input("Select number [1]: ").strip() or "1"
        mode = modes[int(pick) - 1]["key"]
    opts = {"mode": mode, "arch_gb": args.arch_gb, "local_path": args.file or "", "recovery_path": args.recovery, "lang": args.lang}
    start_job(opts)
    assert WORKER is not None
    WORKER.join()
    if STATE["stage"] == "done":
        print("OK:", STATE["step_en"])
        return 0
    print("FAILED:", STATE["error"], file=sys.stderr)
    return 1


def main() -> int:
    ap = argparse.ArgumentParser(description=f"{CFG['title_en']} browser & CLI installer")
    ap.add_argument("--console", action="store_true", help="Run in terminal instead of browser")
    ap.add_argument("--mode", help="Mode key for --console")
    ap.add_argument("--arch-gb", type=int, default=64, help="Partition size in GiB for Arch Linux")
    ap.add_argument("--file", help="Optional local image/zip path instead of downloading")
    ap.add_argument("--lang", choices=("ru", "en"), default="ru")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--recovery", default="", help="recovery.img for the mode that also flashes Recovery")
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    if args.console:
        return run_console(args)

    socketserver.TCPServer.allow_reuse_address = True
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://127.0.0.1:{srv.server_port}/"
    print(f"Installer running at {url}")
    print("Close this window (or press Ctrl+C) when finished.")
    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
