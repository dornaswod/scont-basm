#!/usr/bin/env python3
"""Valida o shell estatico PWA do scont-basm (somente leitura)."""
import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS_FILES = ["cockpit.js", "hub-siloms.js", "hub-racs.js", "config.js", "sw.js"]


def check_js_syntax(root: Path) -> list[str]:
    node = shutil.which("node")
    if not node:
        return ["[WARN] node nao encontrado no PATH; pulando node --check."]
    errors = []
    for name in JS_FILES:
        path = root / name
        if not path.is_file():
            errors.append(f"[FAIL] arquivo ausente: {name}")
            continue
        res = subprocess.run([node, "--check", str(path)], capture_output=True, text=True)
        if res.returncode != 0:
            msg = (res.stderr or res.stdout).strip().splitlines()[0] if (res.stderr or res.stdout).strip() else "erro de sintaxe"
            errors.append(f"[FAIL] node --check {name}: {msg}")
    return errors


def check_manifest(root: Path) -> list[str]:
    path = root / "manifest.webmanifest"
    if not path.is_file():
        return ["[FAIL] manifest.webmanifest ausente"]
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return [f"[FAIL] manifest.webmanifest JSON invalido: {exc}"]
    errors = []
    for icon in data.get("icons", []):
        src = icon.get("src", "")
        if src and not (root / src).is_file():
            errors.append(f"[FAIL] icone do manifest ausente: {src}")
    return errors


def check_sw_assets(root: Path) -> tuple[list[str], list[str], str]:
    sw_path = root / "sw.js"
    if not sw_path.is_file():
        return ["[FAIL] sw.js ausente"], [], ""
    text = sw_path.read_text(encoding="utf-8")
    cache_m = re.search(r'CACHE_NAME\s*=\s*"([^"]+)"', text)
    cache_name = cache_m.group(1) if cache_m else ""
    errors = []
    if not cache_name:
        errors.append("[FAIL] CACHE_NAME nao encontrado em sw.js")

    block_m = re.search(r"SHELL_ASSETS\s*=\s*\[(.*?)\];", text, re.S)
    if not block_m:
        errors.append("[FAIL] SHELL_ASSETS nao encontrado em sw.js")
        return errors, [], cache_name

    assets = re.findall(r'"([^"]+)"', block_m.group(1))
    for asset in assets:
        if asset == "./":
            continue
        target = root / asset.removeprefix("./")
        if not target.is_file():
            errors.append(f"[FAIL] asset em SHELL_ASSETS ausente: {asset}")

    warnings = []
    index_path = root / "index.html"
    if index_path.is_file() and cache_name:
        sw_ver_m = re.search(r"v(\d+)$", cache_name)
        sw_ver = sw_ver_m.group(1) if sw_ver_m else None
        idx_text = index_path.read_text(encoding="utf-8")
        refs = re.findall(r"(cockpit\.css|cockpit\.js|hub-siloms\.js|hub-racs\.js)\?v=([0-9A-Za-z._-]+)", idx_text)
        if refs:
            versions = {f"{f}?v={v}" for f, v in refs}
            unique_v = {v for _, v in refs}
            if len(unique_v) > 1 or (sw_ver and unique_v != {sw_ver}):
                warnings.append(
                    f"[WARN] drift de cache-busting: sw.js={cache_name} vs index.html={', '.join(sorted(versions))}"
                )
    return errors, warnings, cache_name


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Valida sintaxe JS, manifest.webmanifest, SHELL_ASSETS do sw.js e reporta drift de ?v=."
    )
    parser.add_argument("root", nargs="?", default=str(ROOT), help="Raiz do repositorio scont-basm (padrao: pasta pai de _tools/).")
    parser.add_argument("--strict-version", action="store_true", help="Falha (exit 1) se houver drift entre CACHE_NAME e ?v= em index.html.")
    args = parser.parse_args()
    root = Path(args.root).resolve()

    errors = []
    warnings = []
    errors.extend(check_js_syntax(root))
    errors.extend(check_manifest(root))
    sw_errors, sw_warnings, cache_name = check_sw_assets(root)
    errors.extend(sw_errors)
    warnings.extend(sw_warnings)

    for w in warnings:
        print(w)
    for e in errors:
        print(e)

    hard_fail = [e for e in errors if e.startswith("[FAIL]")]
    if args.strict_version and warnings:
        hard_fail.extend(warnings)

    status = "FAIL" if hard_fail else "PASS"
    print(f"check-shell: {status} (CACHE_NAME={cache_name or 'N/A'}, {len(hard_fail)} falhas, {len(warnings)} avisos)")
    return 1 if hard_fail else 0


if __name__ == "__main__":
    sys.exit(main())
