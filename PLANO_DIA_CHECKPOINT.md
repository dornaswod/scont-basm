# PLANO_DIA_CHECKPOINT — Hub da SSCONT (Execução Autônoma 6 Etapas)

> **Início:** 29/12/2026
> **Escopo:** `scont-basm`, `scont-agent`, `siloms-cli` + integração Supabase / SILOMS / SIGADAER / Zimbra
> **Padrão visual:** Estética Apple (fundos claros, transparência sutil, animações 60 fps, Helvetica / Helvetica Neue)

## Status Geral das Etapas

| Etapa | Descrição | Status | Commits | Resumo |
|---|---|---|---|---|
| **Etapa 1** | Conexão INTRAER (MacBook), Botão da Cabine e Empenhos (PI, contagem real, movimentações) | `CONCLUIDA` | `siloms-cli`: `e0e97fd`<br>`scont-agent`: `5d96bd7`<br>`scont-basm`: `6c3ba83` | VPN condicional MacBook, botão split/dropdown Cabine, ícone estação, PI indexado/exibido, contagem real NEs e Movimentações recentes |
| **Etapa 2** | Zimbra (Original + IA anti-alucinação + fix mobile) e Equipe / SLA | `CONCLUIDA` | `scont-agent`: `5aa6415`<br>`scont-basm`: `ca010ef` | Resumo IA no topo + Mensagem Original completa, prompt/guarda anti-alucinação + regressão, fix select mobile, sobrecarga relativa e SLA andamento 2d/5d |
| **Etapa 3** | Padrão Apple Lembretes/Mail, Zero Zoom iOS e Card SILOMS | `CONCLUIDA` | `scont-basm`: `05403f5` | Zero zoom 16px universal iOS, fix busca Empenhos e corte COMFIS, Apple Lembretes 2 níveis mobile, Cabine split-view desktop e card SILOMS em 4 submenus limpos |
| **Etapa 4** | Central de Acompanhamento de Eventos Contratuais (3 Ritos) | `CONCLUIDA` | `scont-agent`: `62d879c`<br>`scont-basm`: `d2df5bc` | Tabela `contract_event_workflows` (RLS + Realtime), 3 ritos completos (19 etapas Apostilamento, Prorrogação MJR/CJU+DOU, Reequilíbrio Manifestação+OD+TA) e sincronia total com Sininho e Visão Geral |
| **Etapa 5** | SIGADAER (Miniatura PDF, Fim do Flicker, Autocomplete Real + Atalhos Fixos, Prazo Condicional) | `CONCLUIDA` | `scont-agent`: `ede7655`<br>`scont-basm`: `c87d200` | Miniatura PDF.js sem retângulo branco/ID duplicado, layout CSS Grid sem sobreposição, zero flicker, 587 destinatários reais em `sigadaer_destinatarios` + 4 grupos de atalhos reais, prazo condicional Análise/Providência e keep-alive 10 min |
| **Etapa 6** | Testes Reais no SIGADAER (Produção), Auditoria Final Mobile+Desktop e Relatório | `CONCLUIDA` | `scont-agent`: `469ef1d`<br>`scont-basm`: (commit etapa-6) | Ciência real confirmada no Ofício SIGAD `270054`, validação dry-run Análise sem prazo (`#601293`) + encaminhamento real confirmado da Portaria SIGAD `270034` para `3S AGUIAR` (`#602693`), 3 fixes reais de produção no SIGADAER Writer e auditoria final Mobile+Desktop 100% PASS |

---

## Log Detalhado por Etapa

### Etapa 1 — Conexão INTRAER (MacBook), Botão da Cabine e Empenhos
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `siloms-cli/siloms_modules.py` (`e0e97fd`) — captura e enriquecimento reverso de `plano_interno` (PI) em empenhos, solicitações, anulações/reforços e pendentes de assinatura.
  - `scont-agent/intraer_vpn.py`, `tests/test_intraer_vpn.py`, `sql/15_empenhos_pi_e_movimentacoes.sql`, `config.py`, `agent.py`, `plugins/siloms.py`, `plugins/sigadaer.py` (`5d96bd7`) — conexão automática VPN INTRAER condicional ao MacBook (pulada no iMac/PC da base), telemetria `network` no heartbeat e migração + backfill da coluna `plano_interno` em `siloms_empenhos` (3.721 registros populados; 76 registros com `CP063100600`).
  - `scont-basm/cockpit.js`, `hub-siloms.js`, `cockpit.css`, `sw.js`, `index.html` — ícone claro SVG de estado de conexão na Cabine (corrigindo também `renderStationSheet` e `renderNotifCenter`), botão split/dropdown animado unificado ("Atualizar Hub" completo + SIGADAER / SILOMS / Zimbra / Despachos rotineiros), busca por PI case-insensitive sem espaços/hífens (`Cp063100600`), contagem exclusiva de NEs emitidas separada de solicitações pendentes/reforços/assinaturas/subprocessos, visão dedicada "Movimentações recentes", `CACHE_NAME=scont-basm-shell-v60`.
- **Validações executadas:** `scont-agent/_tools/check-syntax`, `test_intraer_vpn.py` (6/6 OK), `siloms-cli/_tools/check-syntax`, `scont-basm/_tools/validar` (PASS), `node --check` em todos JS, teste funcional Node (busca `Cp-063100600`, contagem sem soma artificial, ordenação de movimentações), Supabase Security Advisors (0 `ERROR`), `local-ai diff`.

### Etapa 2 — Zimbra (Original + IA Anti-Alucinação) e Equipe / SLA
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `scont-agent/plugins/sigadaer_intelligence.py`, `zimbra/triage_adapter.py`, `tests/test_zimbra_grounding.py` (`5aa6415`) — reescrita estrita de ancoragem factual no prompt Zimbra (proibindo sistemas/tipos documentais não presentes no texto/anexos), guarda determinística pós-LLM `enforce_zimbra_factual_grounding` e teste de regressão NF 000.018.730 Dental Universo.
  - `scont-basm/hub-zimbra.js`, `cockpit.css`, `index.html`, `sw.js` — Resumo de IA compacto no topo + Mensagem Original completa logo abaixo (cabeçalho, anexos e corpo), fix do `<select>` "De" no celular (`flex-direction: column`, `min-width: 0; max-width: 100%; width: 100%; overflow: hidden; text-overflow: ellipsis`), sobrecarga relativa com indicador único sóbrio `"Volume elevado na seção"` quando todo efetivo ativo está sobrecarregado, controle de prazos de andamento (`2d úteis` rotina / `5d úteis` jurídico-complexo / override prioridade máxima), capacidade estimada de giro diário e fila priorizada expandível por militar, `CACHE_NAME=scont-basm-shell-v61`.
- **Validações executadas:** `scont-agent/_tools/check-syntax`, `unittest` Zimbra (39/39 OK incluindo `test_zimbra_grounding.py`), `scont-basm/_tools/validar` (PASS, 32/32 business rules), `node --check` em todos os JS, teste funcional Node de sobrecarga relativa + SLA de andamento, `local-ai diff`.

### Etapa 3 — Padrão Apple Lembretes/Mail, Zero Zoom iOS e Card SILOMS
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `scont-basm/cockpit.css`, `hub-siloms.js`, `cockpit.js`, `index.html`, `sw.js` — Zero Zoom iOS Safari (`font-size: 16px !important` em todos inputs/selects/textareas no mobile + remoção de `font-size:12px` inline em inputs), `overflow-x: clip`, eliminação do espaço vazio de `.mo-search-morph` em `.sh-toolbar` (altura real 36px), correção do corte lateral em "Consulta por Militar / COMFIS", arquitetura Apple Lembretes 2 níveis no mobile (Nível 1 grid 2 colunas com 6 cards + listas agrupadas com `›`, Nível 2 dedicado com `< Voltar` e busca recolhível ao rolar), split-view Master-Detail na Cabine desktop e refatoração do card monolítico SILOMS em 4 submenus limpos (Conferir anexos, Encaminhar, Devolver com ressalva, Enviar e-mail ao fiscal) com alvos `>= 46px`, `CACHE_NAME=scont-basm-shell-v62`.
- **Validações executadas:** `scont-basm/_tools/validar` (PASS, 32/32), `node --check` todos JS, auditoria Chrome headless real em `390×844` (`0` overflow, `0` inputs <16px, `searchH=36px`, `backRight=179<=390`, 6 cards Nível 1, `0` console/page errors) e `1440×900` (`0` overflow, `0` erros), `local-ai diff`.

### Etapa 4 — Central de Acompanhamento de Eventos Contratuais
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `scont-agent/sql/16_contract_event_workflows.sql` (`62d879c`) — criação da tabela `public.contract_event_workflows` no Supabase (`bibuovyeyhcfolodkusb`) com índices, trigger `updated_at`, RLS forçada e Realtime ativo.
  - `scont-basm/hub-eventos.js` [NEW], `hub-siloms.js`, `cockpit.js`, `index.html`, `cockpit.css`, `sw.js` — módulo completo da Central de Eventos Contratuais com os 3 ritos oficiais (Reajuste/Repactuação 19 etapas, Prorrogação com flag MJR/CJU + DOU, Reequilíbrio com Manifestação da Subseção de Contratos + Despacho Decisório da OD + TA), criação a partir de alertas do radar ou manual, checklist persistido por etapa (data, responsável, prazo, observações), subaba `Eventos` em Contratos + card Nível 1 mobile, sincronia bidirecional com o sininho (`SCONT_NOTIF.openEvento`) e Visão Geral, `CACHE_NAME=scont-basm-shell-v63`.
- **Validações executadas:** `scont-basm/_tools/validar` (PASS, 32/32), `node --check` em todos os JS, teste funcional Node dos 3 ritos (`19`, `22`/`20`, `24` etapas), smoke test SQL insert/delete no Supabase, Security Advisors (0 `ERROR`), `local-ai diff`.

### Etapa 5 — SIGADAER (Miniatura, Fim do Flicker, Autocomplete e Prazo)
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `scont-agent` (`ede7655`): `sql/17_sigadaer_destinatarios.sql` [NEW], `plugins/sigadaer_writer.py`, `plugins/sigadaer.py`, `plugins/sigadaer_http.py`, `agent.py`, `config.py`, `tests/test_sigadaer_etapa5.py` [NEW], `tests/test_sigadaer_writer.py` — tabela `public.sigadaer_destinatarios` (RLS + Realtime, Advisors 0 `ERROR`), coleta ao vivo de **587 destinatários reais** via PrimeFaces autocomplete (com `Escape + focus()` anti-overlay e `timeout_ms=45000`), classificação exata dos 4 grupos de atalhos fixos reais, `match_autocomplete_candidate` com `preferred_value` e desempate por `#ID` de função compartilhado, supressão automática de prazo em `Análise`/`Conhecimento`, `dispatch_portarias_batch` na allowlist, e keep-alive leve (`GET /caixa/CAIXA_ENTRADA/` a cada 10 min enquanto VPN/INTRAER conectada).
  - `scont-basm/hub-sigadaer.js`, `scont-basm/cockpit.css`, `scont-basm/sw.js` (`v64`), `scont-basm/index.html` (`?v=64`) — fix definitivo da miniatura PDF.js (sem IDs duplicados mobile/desktop, `DPR` até 2x, fallback via `storage.download`, preservação de `min-height`), fix de sobreposição `"Destinatátipo de trâmite"` via CSS Grid, eliminação das 4 causas de flicker (breakpoint resize, diff heartbeat, `rerender()` adiado com foco em `.sg-actions-card`, updates cirúrgicos de DOM), autocomplete conectado a `sigadaer_destinatarios` com atalhos fixos no topo e regra condicional de Prazo (`Providência` exibe/envia; `Análise`/`Conhecimento` oculta com `.is-hidden` e limpa estado).
- **Validações executadas:** `scont-agent/_tools/check-syntax`, `unittest test_sigadaer*.py` (31/31 OK incluindo keep-alive), coleta ao vivo no SIGADAER real (587 destinatários salvos no Supabase), Supabase Security Advisors (0 `ERROR`), `scont-basm/_tools/validar` (PASS, 32/32), `node --check`, auditoria Chrome headless Mobile `390×844` (`canvasCount=1`, `nonWhiteSamples=1326`, `overflowX=0`, `overlap=false`, `smallInputs=[]`, `focus_preserved_on_kb_resize=true`, `prazo_visible_prov=true`, `prazo_visible_analise=false`, `0` erros) e Desktop `1440×900` (`canvasCount=1`, `nonWhiteSamples=8332`, `overflowX=0`, `overlap=false`, `0` erros), `local-ai diff`.

### Etapa 6 — Testes Reais no SIGADAER, Auditoria Final e Relatório
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `scont-agent` (`469ef1d`): `plugins/sigadaer_writer.py`, `tests/test_sigadaer_etapa5.py` — 3 correções críticas descobertas durante os testes ao vivo em produção no SIGADAER: (1) clique no checkbox PrimeFaces `.ui-chkbox-box` com `scrollIntoView({block:'center'})` para não interceptar na barra fixa nem no `<input>` oculto; (2) separação de severidade em `_read_primefaces_messages` para não tratar growls de sucesso/info do PrimeFaces como erro; (3) `_build_autocomplete_search_terms` extraindo nome de guerra sem posto/graduação (`AGUIAR`, `QUIRINO`) + trecho curto da função (`Aux da CCO`, `Cmt do EI`) para o autocomplete do SIGADAER.
  - `scont-basm`: `PLANO_DIA_CHECKPOINT.md` atualizado com o registro completo das 6 etapas e evidências reais de produção.
- **Documentos reais movimentados no SIGADAER (via fluxo real Hub/backend `cockpit_jobs` + `scont-agent`):**
  1. **SIGAD `270054`** — **Ofício (entre OM da Força)** nº `5878/SPOG-30/13062` (OM Origem: `COMPREP`)
     - **Assunto:** Desenvolvimento do Programa de Eficiência Energética no COMAER
     - **Ação executada:** `Registrar Ciência` (`batch_action` `operation="register_science"`, `dry_run` `34aa3360-a354-491a-a503-1f31e57ddc19` -> `execute` `4bb5a722-ad98-4170-998c-600ab3f198a4`)
     - **Confirmação independente no SIGADAER real:** documento saiu da `CAIXA_ENTRADA` (total caiu de 31 para 30), ação `ciencia` não mais disponível em `acoes_disponiveis`, e o encaminhamento `DE: CAP QUIRINO(GSB-EI-CMT) Conhecimento AO: GSB-EI-SLC-CCO-CH` foi confirmado com `recebido: "SIM"` e `ciente: "SIM"`.
  2. **SIGAD `270034`** — **Portaria (ordinatória nominal)** nº `AUTO_SM/GSB`
     - **Assunto:** Comissões de Fiscalização e de Recebimento do Contrato nº 002/BASM/2023 - CLEVISON CARNELOZO DA COSTA ME
     - **Validação prévia `dry_run` Análise sem prazo (sem envio):** `bda5ab00-ff69-4f49-9427-ce06fd4432ed` para `CAP QUIRINO - Cmt do EI do GSB#601293` com `tipo="Análise"` — confirmou resolução exata do atalho fixo CMT do EI e supressão automática de prazo (`prazo: ""`), cancelado em seguida pois a minuta continha erros reais.
     - **Ação real executada:** `Encaminhar` (`forward`, `dry_run` `70e5e85d-7e11-4a5c-bec2-e937acf30909` -> `execute` `2f69a533-ac6d-40ad-bcff-510aec08179f`, `status: "completed"`, `error_message: null`)
     - **Destinatário / Trâmite aplicado:** `3S AGUIAR - Aux da CCO da SLC do EI do GSB da BASM` (`#602693`, atalho fixo Aux CCO) | **Tipo:** `Providência` | **Prazo:** `30/12/2026` (1 dia útil, conforme rito de devolução para correção de minuta com erros reais na posição da cláusula de vigência, digitação, hífens e fundamentação)
     - **Confirmação independente no SIGADAER real:** novo encaminhamento registrado em `29/12/26 (09:39)` — `DE: 1º TEN DORNAS(GSB-EI-SLC-CCO-CH) Providência AO: GSB-EI-SLC-CCO-AUX 2`, prazo `30/12/26`, com o encaminhamento anterior da `3S AGUIAR` marcado como `resolvido: "SIM"`.
- **Referências reais SIGADAER (587 registros coletados em `public.sigadaer_destinatarios`):**
  - **CMT do EI (`#601293`):** `CAP MARTINS - Cmt do EI do GSB` (`CAP MARTINS - Cmt do EI do GSB#601293`), `CAP QUIRINO - Cmt do EI do GSB` (`CAP QUIRINO - Cmt do EI do GSB#601293`)
  - **CMT do GSB (`#600329`):** `TEN CEL ROBERTA - Comandante do GSB` (`TEN CEL ROBERTA - Comandante do GSB#600329`), `TEN CEL FREIRE - Comandante do GSB` (`TEN CEL FREIRE - Comandante do GSB#600329`), `S1 L COUTO - Comandante do GSB` (`S1 L COUTO - Comandante do GSB#600329`)
  - **Ch SLC (`#601290`):** `CAP ALVES - Ch da SLC do EI do GSB da BASM` (`CAP ALVES - Ch da SLC do EI do GSB da BASM#601290`)
  - **Aux CCO (todos):**
    - `3S AGUIAR - Aux da CCO da SLC do EI do GSB da BASM` (`#602693`)
    - `3S POMPEO - Aux da CCO da SLC do EI do GSB da BASM` (`#602594`)
    - `CB MORO - Aux da CCO da SLC do EI do GSB da BASM` (`#601297`)
    - `S2 EDNILSON - Aux da CCO da SLC do EI do GSB da BASM` (`#601384`)
    - Grupos oficiais no SIGADAER: `CCO - TODOS` (`#601546#602594#601297#601384`), `CCO - SGT` (`#602594#601297`), `CCO - CB/SD` (`#601546#601384`)
- **Validações executadas:** `siloms-cli/_tools/check-syntax` (OK), `scont-agent/_tools/check-syntax` + `unittest` completo (`77/77` OK), `scont-basm/_tools/validar` (PASS, 32/32), `node --check` em todos os JS, auditoria Chrome headless multi-telas Mobile `390×844` (`overflowX=0`, `smallInputsCount=0` em SIGADAER/Zimbra/Eventos/Contratos/Login, `canvasCount=1`, `0` erros) e Desktop `1440×900` (`overflowX=0`, `canvasCount=1`, `0` erros), `local-ai diff`.

### Complemento Solicitado — Atualização Instantânea + Ping de Notificação (SIGADAER e SILOMS)
- **Status:** `CONCLUIDA`
- **Arquivos alterados:**
  - `scont-agent`: `config.py` (intervalos rápidos `SILOMS_FAST_POLL_SECONDS=30`, `SIGADAER_POLL_SECONDS=60`), `plugins/sigadaer.py` (probe ultraleve em `<1s` por assinatura da Caixa de Entrada + pendências com sync imediato quando há novidade + refresh imediato pós-mutação), `agent.py`, `tests/test_sigadaer_etapa5.py` (`78/78` testes OK).
  - `scont-basm`: `cockpit.js` (`window.SCONT_LIVE_NOTIFY` com ping sonoro Web Audio API estilo Apple diferenciado para SIGADAER/SILOMS/Urgente, Web Notification nativa em segundo plano, throttle anti-rajada, preferências + botão `Testar ping` no Sininho, e listeners Realtime em `sigadaer_docs`, `sigadaer_pendencias`, `siloms_empenhos`, `movements`, `processes`, `cockpit_inbox`), `hub-sigadaer.js` (`openDoc` + `onRealtimeDocChange`), `hub-siloms.js` (debounce Realtime + `openEmpenhosMovs`), `cockpit.css`, `sw.js` (`v65`), `index.html` (`?v=65`).
- **Validações executadas:** `scont-agent` `78/78` testes OK, `scont-basm/_tools/validar` PASS (`v65`, 32/32), teste funcional Chrome headless validando `SCONT_LIVE_NOTIFY` + banners + badge pop + 0 erros em Mobile `390×844` e Desktop `1440×900`, `local-ai diff`.
