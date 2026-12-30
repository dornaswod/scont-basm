# AGENTS.md — Subseção de Contratos / BASM (`scont-basm`)

Front-end estático (PWA vanilla HTML/CSS/JS) publicado no **GitHub Pages**, integrado ao **Supabase** e ao daemon local no **iMac da BASM** (`scont-agent` + `siloms-cli`).

## Regras invioláveis (sempre ativas)
- **Runtime fixo na raiz:** nunca mover ou renomear `index.html`, `cockpit.js`, `cockpit.css`, `sw.js`, `hub-siloms.js`, `config.js`, `manifest.webmanifest`, `icon.svg`, `basm-banner.png` ou `basm-brasao.png`.
- **Service Worker:** manter todos os caminhos `./...` em `SHELL_ASSETS` de `sw.js` e incrementar `CACHE_NAME` ao editar arquivos do shell.
- **Contrato Supabase:** preservar os nomes `cockpit_jobs`, `cockpit_agent_status`, `cockpit_logs`, `cockpit_inbox` e a Edge Function `cockpit-ai`.
- **Nomenclatura:** usar sempre **"Subseção de Contratos"** em UI, prompts e despachos. Nomes legados ficam restritos a matching interno (SILOMS/SIGADAER/Zimbra) e identificadores técnicos.
- **Segurança:** nunca commitar ou expor `SESSAO_FILE`, cookies, `.env`, `service_role`, tokens do Telegram ou PDFs/dados reais de processos e militares.

## Onde ir para cada tarefa

| Tarefa | Arquivo |
|---|---|
| Estrutura de views, 5 abas, `+ Novo`, prioridade e layout mobile | [map/frontend-views.md](map/frontend-views.md) |
| Schema Supabase (41 tabelas), migrations livres e linhas exatas das queries `.from()` | [map/supabase-schema-e-queries.md](map/supabase-schema-e-queries.md) |
| Evolução do Hub e auditoria | [map/contexto-evolucao-hub.md](map/contexto-evolucao-hub.md) |
| Índice do mapa de front-end | [map/CONTEXT.md](map/CONTEXT.md) |
| Visão geral da arquitetura híbrida (GitHub Pages + Supabase + iMac BASM) | [skills/arquitetura-hibrida.md](skills/arquitetura-hibrida.md) |
| Regras de nomenclatura e allowlist de matching legado | [skills/nomenclatura-contratos.md](skills/nomenclatura-contratos.md) |
| Editar UI, CSS, JS, PWA, `sw.js` ou entregas Git | [skills/frontend-pwa.md](skills/frontend-pwa.md) |
| Regras de negócio da SCONT (SILOMS-first, taxonomia CCO, ePAG `3770023927`, Pompeo/Aguiar, escalonamento) | [skills/regras-negocio-scont.md](skills/regras-negocio-scont.md) |
| Sistema de animações a 60 fps (`window.ScontMotion`) | [skills/ui-animacoes.md](skills/ui-animacoes.md) |
| Solicitação de Empenho, Reforço e Anulação (campos reais SILOMS e `--dry-run`) | [skills/solicitacao-empenho.md](skills/solicitacao-empenho.md) |
| Integração com SILOMS/Playwright, `--dry-run`, `mac1`/`mac2` e `local-ai` | [skills/integracao-siloms.md](skills/integracao-siloms.md) |
| Índice das skills e regras estáveis | [skills/CONTEXT.md](skills/CONTEXT.md) |
| Validar shell, nomenclatura, contrato Supabase e links ICM | [_tools/CONTEXT.md](_tools/CONTEXT.md) |

## Checagens rápidas (da raiz do repo)
- `_tools/validar` (executa todas as checagens abaixo de uma vez; aceita `--help`)
- `python3 -I _tools/links.py`
- `_tools/check-shell.py`
- `_tools/check-naming.py`
- `_tools/check-supabase.py`
- `_tools/check-business-rules.py`

## Consumidores externos conhecidos
- GitHub Pages (publica a raiz estática deste repositório).
- `siloms-cli/PLAN_10B.md` (referencia nomes de arquivos do shell web).
- `scont-agent` (comunicação exclusivamente via Supabase; não importa arquivos deste repo).
