# skills/ — Regras estáveis do `scont-basm`

Fábrica (L3): documentação de regras que não mudam a cada execução. Carregue apenas o arquivo relevante para a tarefa atual.

## Índice
- [arquitetura-hibrida.md](arquitetura-hibrida.md) — Os 3 pilares (GitHub Pages + Supabase + daemon local no iMac da BASM) e contratos invioláveis.
- [nomenclatura-contratos.md](nomenclatura-contratos.md) — Regra obrigatória `"Subseção de Contratos"` e allowlist de nomes legados para matching interno.
- [frontend-pwa.md](frontend-pwa.md) — Regras de HTML/CSS/JS vanilla, Service Worker, UI/negócio, segurança RLS e entregas Git.
- [integracao-siloms.md](integracao-siloms.md) — Regras do agente local SILOMS/Playwright (`--dry-run`, `mac1`/`mac2`, macOS 13) e uso de `local-ai`.

## Check
Toda alteração em `skills/` deve manter links relativos válidos (`python3 -I _tools/links.py`) e não duplicar regras em `AGENTS.md`.
