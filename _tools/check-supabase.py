#!/usr/bin/env python3
"""Confirma que os contratos inviolaveis do Supabase permanecem intactos no front-end."""
import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REQUIRED_TABLES = [
    "cockpit_jobs",
    "cockpit_agent_status",
    "cockpit_logs",
    "cockpit_inbox",
]
REQUIRED_EDGE_FN = "cockpit-ai"
SEARCH_FILES = ["cockpit.js", "hub-siloms.js", "index.html", "config.js"]


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Verifica referencias as tabelas inviolaveis Supabase e a Edge Function cockpit-ai."
    )
    parser.add_argument("root", nargs="?", default=str(ROOT), help="Raiz do repositorio scont-basm (padrao: pasta pai de _tools/).")
    args = parser.parse_args()
    root = Path(args.root).resolve()

    corpus = {}
    for name in SEARCH_FILES:
        p = root / name
        if p.is_file():
            corpus[name] = p.read_text(encoding="utf-8", errors="ignore")

    missing = []
    for table in REQUIRED_TABLES:
        hits = {name: len(re.findall(rf"\b{re.escape(table)}\b", txt)) for name, txt in corpus.items()}
        total = sum(hits.values())
        if total == 0:
            missing.append(f"[FAIL] tabela ausente: {table}")
        else:
            where = ", ".join(f"{k}:{v}" for k, v in hits.items() if v)
            print(f"[OK] {table} ({where})")

    edge_hits = {name: len(re.findall(rf"\b{re.escape(REQUIRED_EDGE_FN)}\b", txt)) for name, txt in corpus.items()}
    if sum(edge_hits.values()) == 0:
        missing.append(f"[FAIL] Edge Function ausente: {REQUIRED_EDGE_FN}")
    else:
        where = ", ".join(f"{k}:{v}" for k, v in edge_hits.items() if v)
        print(f"[OK] {REQUIRED_EDGE_FN} ({where})")

    # Garantia basica: nunca expor service_role no cliente
    for name, txt in corpus.items():
        if "service_role" in txt:
            missing.append(f"[FAIL] referencia a service_role detectada em {name}")

    for m in missing:
        print(m)
    status = "FAIL" if missing else "PASS"
    print(f"check-supabase: {status} ({len(missing)} falhas)")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
