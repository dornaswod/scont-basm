# _tools/ — Utilitários de validação (`scont-basm`)

Todos os scripts são Python 3 (biblioteca padrão), executáveis (`chmod +x`), somente leitura e aceitam `--help`.

## Scripts
- [validar](validar) — Executa em sequência todas as validações abaixo (`links.py`, `check-shell.py`, `check-naming.py`, `check-supabase.py` e `check-business-rules.py`), com suporte a `--help`.
- [check-shell.py](check-shell.py) — Valida sintaxe JS (`node --check`), JSON de `manifest.webmanifest`, existência de cada entrada em `SHELL_ASSETS` (`sw.js`) e reporta drift entre `CACHE_NAME` e `?v=` em `index.html`.
- [check-naming.py](check-naming.py) — Verifica ocorrências de nomes legados (`Célula de Contratos`, `Seção de Contratos`, `SSCONT`) fora da allowlist definida em [../skills/nomenclatura-contratos.md](../skills/nomenclatura-contratos.md).
- [check-supabase.py](check-supabase.py) — Confirma que as tabelas invioláveis (`cockpit_jobs`, `cockpit_agent_status`, `cockpit_logs`, `cockpit_inbox`) e a Edge Function `cockpit-ai` continuam referenciadas intactas.
- [check-business-rules.py](check-business-rules.py) — Valida aposentadoria da Planilha SCONT, taxonomia CCO (11 tipos), padrão ePAG `3770023927` com troca dinâmica (UI + `siloms_cli.py --dry-run`), sugestão Pompeo/Aguiar + `reasoning scroll` e exclusão do 1T Int Dornas no escalonamento.
- [links.py](links.py) — Valida todos os links markdown relativos e ponteiros `@AGENTS.md` / `@./AGENTS.md` (copiado da skill `icm-architect`, com suporte a `--help`).

## Uso (da raiz do repositório)
```bash
python3 -I _tools/links.py
_tools/check-shell.py
_tools/check-naming.py
_tools/check-supabase.py
_tools/check-business-rules.py
```

## Check
Cada script retorna código `0` quando passa e `1` quando encontra falha estrutural. Avisos (como drift de `?v=` no `check-shell.py`) são reportados explicitamente sem bloquear o fluxo enquanto não forem corrigidos.
