# Arquitetura Híbrida — Subseção de Contratos / BASM

O sistema opera em **três pilares desacoplados**. Este repositório (`scont-basm`) contém apenas o primeiro pilar (front-end estático).

## 1. GitHub Pages (`scont-basm` — este repositório)
- **Natureza:** PWA estático em HTML, CSS e JavaScript puros (vanilla), sem bundler ou etapa de build.
- **Arquivos de runtime invioláveis na raiz:** `index.html`, `cockpit.js`, `cockpit.css`, `sw.js`, `hub-siloms.js`, `config.js`, `manifest.webmanifest`, `icon.svg`, `basm-banner.png`, `basm-brasao.png`.
- **Cache offline:** `sw.js` mantém `SHELL_ASSETS` com caminhos relativos `./...`. Nenhum arquivo do shell pode ser movido ou renomeado sem quebrar o cache e a publicação no Pages.
- **Configuração pública:** `config.js` expõe apenas `SUPABASE_URL` e `SUPABASE_ANON_KEY` (publishable/anon).

## 2. Supabase (barramento central)
- **Papel:** banco Postgres com RLS, Auth, Realtime (`postgres_changes`), Storage e Edge Functions.
- **Segurança:** toda consulta do front-end deve respeitar RLS. Nunca expor `service_role` ou segredos administrativos no código cliente.
- **Tabelas invioláveis do Cockpit (consumidas por `cockpit.js`):**
  - `cockpit_jobs` — fila de comandos/execuções (`dry_run` e `execute`) para o daemon local.
  - `cockpit_agent_status` — heartbeat e disponibilidade do agente local.
  - `cockpit_logs` — trilha de execução em tempo real (`INSERT` via Realtime).
  - `cockpit_inbox` — notificações/itens recebidos para triagem.
- **Edge Function inviolável:**
  - `cockpit-ai` (`${cfg.SUPABASE_URL}/functions/v1/cockpit-ai`).

## 3. Daemon local no iMac da BASM (`scont-agent` + `siloms-cli`)
- **Ambiente:** macOS 13 (Ventura), executado continuamente via `launchd`.
- **Comunicação:** **exclusivamente via Supabase** (consome `cockpit_jobs`, publica em `cockpit_agent_status`, `cockpit_logs` e `cockpit_inbox`). Não importa arquivos deste repositório.
- **Automação:** Python 3 + Playwright (`siloms_cli.py`, `siloms_workflow.py`) para interação com sistemas `.intraer` (SILOMS, SIGADAER, Zimbra).
- **Fronteira de segurança:** credenciais, sessões, cookies e PDFs reais permanecem apenas no ambiente local (nunca neste repo).

## Fluxo de ponta a ponta
1. Usuário interage no PWA (`GitHub Pages`) autenticado via Supabase Auth.
2. Front-end lê/escreve via RLS nas tabelas `cockpit_*` e aciona `cockpit-ai` quando necessário.
3. Daemon local no iMac da BASM lê `cockpit_jobs` (preferencialmente `dry_run` antes de execução real), executa o fluxo no SILOMS/SIGADAER/Zimbra e devolve status/logs/resultados via Supabase.
4. PWA recebe atualizações via Supabase Realtime (`postgres_changes`).
