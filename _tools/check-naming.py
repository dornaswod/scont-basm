#!/usr/bin/env python3
"""Audita nomenclatura obrigatoria 'Subsecao de Contratos' fora da allowlist interna."""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TARGET_FILES = ["index.html", "cockpit.js", "hub-siloms.js", "manifest.webmanifest", "icon.svg", "config.js"]
LEGACY_RE = re.compile(r"\bc[eé]lula de contratos\b|\bse[cç][aã]o de contratos\b|\bsscont\b", re.I)

# Regras internas de matching/normalizacao do SILOMS/SIGADAER/Zimbra permitidas.
ALLOWLIST_PATTERNS = {
    "cockpit.js": [
        re.compile(r'"CELULA DE CONTRATOS".*"SSCONT"', re.I),
        re.compile(r"/\^c\[eé\]lula de contratos\$/i", re.I),
    ],
}


def is_allowlisted(filename: str, line: str) -> bool:
    return any(pat.search(line) for pat in ALLOWLIST_PATTERNS.get(filename, []))


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Verifica nomes legados (Celula/Secao de Contratos, SSCONT) fora da allowlist de matching interno."
    )
    parser.add_argument("root", nargs="?", default=str(ROOT), help="Raiz do repositorio scont-basm (padrao: pasta pai de _tools/).")
    args = parser.parse_args()
    root = Path(args.root).resolve()

    violations = []
    allowed = 0
    for name in TARGET_FILES:
        path = root / name
        if not path.is_file():
            continue
        for lineno, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
            if LEGACY_RE.search(line):
                if is_allowlisted(name, line):
                    allowed += 1
                else:
                    violations.append(f"[FAIL] {name}:{lineno}: {line.strip()[:120]}")

    for v in violations:
        print(v)
    status = "FAIL" if violations else "PASS"
    print(f"check-naming: {status} ({len(violations)} violacoes, {allowed} allowlisted)")
    return 1 if violations else 0


if __name__ == "__main__":
    sys.exit(main())
