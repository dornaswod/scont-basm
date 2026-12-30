# Mapa de Schema Supabase, Migrations e Queries do Front-end (`scont-basm`)

> **Uso obrigatório (economia de tokens ICM):** consulte este mapa antes de rodar `mcp__supabase__list_tables` ou varrer `index.html`/`*.js` em busca de consultas ao Supabase. Atualize-o ao adicionar tabelas, migrations ou novas queries.

## 1. Inventário do schema `public` (44 tabelas + 4 views)

- **Núcleo (`13`):** `holidays`, `profiles`, `settings`, `scan_runs`, `processes`, `movements`, `notes`, `dispatch_logs`, `internal_handoffs`, `cockpit_agent_status`, `cockpit_jobs`, `cockpit_logs`, `cockpit_inbox`
- **SILOMS (`13` + 4 views):** `siloms_perfis_catalogo`, `siloms_pdf_audits`, `siloms_fluxos_catalogo`, `siloms_subprocess_docs`, `siloms_contratos`, `siloms_empenhos`, `siloms_liquidacao`, `siloms_lotacao`, `siloms_hub_snapshots`, `siloms_fornecedores`, `siloms_people`, `siloms_contrato_comissoes`, `siloms_subelementos` · Views (`SECURITY INVOKER`): `v_empenhos_credito_disponivel`, `v_contrato_financeiro_360`, `v_empenho_pipeline_pendente`, `v_processos_competencia_scont`
- **SIGADAER (`7`):** `sigadaer_docs`, `sigadaer_pendencias`, `sigadaer_processos`, `sigadaer_frases`, `sigadaer_patterns`, `sigadaer_triage`, `sigadaer_destinatarios`
- **Zimbra (`3`):** `zimbra_sync_state`, `zimbra_messages`, `zimbra_style_patterns` *(RLS: `mailbox = 'pessoal'` restrito ao Gestor)*
- **RACS e fluxos (`5`):** `contract_event_workflows`, `racs_snapshots`, `racs_excecoes`, `racs_coletas`, `racs_preparacoes`
- **Bloco B/C (criadas pela migration 20, aplicada no Supabase):** `hub_entity_links`, `rite_evidence_suggestions`, `compras_gov_contratos` (RLS + Realtime; referenciadas com fallback defensivo em `hub-eventos.js`, `hub-siloms.js` e `hub-zimbra.js`).

## 2. Migrations em `scont-agent/sql/` (numeração livre)

- Últimas migrations existentes: `16_contract_event_workflows.sql`, `17_sigadaer_destinatarios.sql`, `18_racs.sql`, `19_racs_cockpit_jobs.sql`, `20_entity_links_and_rite_evidence.sql` (em `feat/racs-automacao`).
- **Aplicadas no Supabase (projeto `bibuovyeyhcfolodkusb`):** `18_racs.sql` (`racs`), `19_racs_cockpit_jobs.sql` (`racs_cockpit_jobs`), `20_entity_links_and_rite_evidence.sql` (`entity_links_and_rite_evidence`), `21_unified_search_rpc.sql` (`unified_search_rpc`), `22_`–`23_` (`zimbra_direction_and_rite_audit`) e **`24_hub_intelligence_views_and_hardening.sql`** (`hub_intelligence_views_and_hardening`: hardening de Security/Performance Advisors + `normalize_contrato_canon` + views `v_contrato_financeiro_360`, `v_empenho_pipeline_pendente` e `v_processos_competencia_scont`).
- **Próxima numeração livre:** **`25_`** (nunca reutilizar `18_`–`24_`).

## 3. Pontos exatos de leitura/escrita no front-end (`scont-basm`)

| Arquivo | Linha(s) aproximada(s) | Tabela(s) / View | Observação de payload / uso |
|---|---|---|---|
| `index.html` | `4137–4142` | `settings`, `holidays`, `profiles`, `processes`, `movements`, `dispatch_logs` | Carga inicial do Hub. **Coluna pesada:** `processes.historico_siloms` (JSONB) — evitar no `select` de listagem e carregar sob demanda no detalhe. |
| `index.html` | `4483`, `4720`, `4908`, `4926`, `5474`, `5586`, `5602`, `7597`, `7767–7791`, `8396`, `8410` | `internal_handoffs`, `profiles`, `processes`, `dispatch_logs`, `movements`, `settings` | Mutações pontuais (tema, foto, férias, atribuição, tramitação interna). |
| `cockpit.js` | `2867–2870`, `3848` | `cockpit_agent_status`, `cockpit_jobs`, `cockpit_logs`, `cockpit_inbox` | Estado da Estação, fila de jobs, logs de progresso e inbox. |
| `cockpit.js` | `1939`, `5340`, `6093`, `6167`, `6667`, `6832`, `8413`, `8821` | `siloms_pdf_audits`, `siloms_perfis_catalogo`, `siloms_subprocess_docs`, `siloms_fluxos_catalogo`, `siloms_people`, `siloms_subelementos` | Catálogos sob demanda (modais de despacho, criação de subprocesso, auditoria PDF e empenho). |
| `cockpit.js` | `9182`, `9235–9238` | `v_empenhos_credito_disponivel`, `siloms_contratos`, `siloms_empenhos`, `siloms_lotacao` | Modal de Solicitação de Empenho. **Coluna pesada:** `siloms_contratos.raw` (JSONB). |
| `hub-siloms.js` | `318`, `370–383`, `440`, `455`, `495` | `hub_entity_links`, `siloms_contratos`, `siloms_contrato_comissoes`, `siloms_empenhos` (paginado `0..3999`), `siloms_liquidacao`, `siloms_lotacao`, `siloms_hub_snapshots`, **`v_contrato_financeiro_360`**, **`v_empenho_pipeline_pendente`** | Carga dos 3 módulos (`Contratos` Dossiê 360°, `Financeiro` 4 lentes e `Ritos & Diligências`). Projeção estreita de `siloms_contratos` sem `raw` (`ensureContratoRaw` sob demanda). Views S1 lidas com fallback defensivo em memória caso indisponíveis. |
| `hub-sigadaer.js` | `894–901`, `1221`, `1241` | `sigadaer_docs`, `sigadaer_triage`, `sigadaer_patterns`, `sigadaer_frases`, `sigadaer_pendencias`, `sigadaer_processos`, `cockpit_agent_status`, `sigadaer_destinatarios`, `cockpit_jobs` | Carga da aba SIGADAER. Projeção estreita de `sigadaer_docs` sem `raw`; detalhe/PDF chamam `ensureDocRaw` (cache em memória). `encaminhamentos` (32 kB) permanece na carga inicial por enquanto. |
| `hub-zimbra.js` | `690`, `710`, `735–737`, `960`, `990`, `1801`, `1849`, `1888`, `1960` | `zimbra_messages`, `zimbra_sync_state`, `cockpit_agent_status`, `hub_entity_links`, `cockpit_jobs` | Carga e ações da aba Zimbra. **Coluna pesada:** `zimbra_messages.body_html` (carregar sob demanda quando possível). |
| `hub-eventos.js` | `269`, `288`, `314`, `422`, `460`, `874`, `894`, `911` | `contract_event_workflows`, `hub_entity_links`, `rite_evidence_suggestions` | Ritos contratuais (Reajuste/Repactuação, Prorrogação, Reequilíbrio) e vínculos 360°. |

## 4. Regras de leitura seletiva para agentes

1. **Nunca leia `index.html` ou `cockpit.js` inteiros:** use as linhas acima (ou `grep -n`) para ler apenas o bloco exato da função/query que precisa alterar.
2. **Não rode `mcp__supabase__list_tables` por reflexo:** só chame ferramentas MCP do Supabase quando precisar inspecionar dados reais, colunas de uma tabela específica ou rodar `get_advisors` / `apply_migration`.
3. **Respeite o contrato Realtime:** `cockpit_jobs`, `cockpit_agent_status`, `cockpit_logs`, `cockpit_inbox`, `processes`, `siloms_*`, `sigadaer_*`, `zimbra_*` e `contract_event_workflows` atualizam a UI por patch incremental em memória (sem reload).

## 5. Telemetria real de payload e gotchas do schema (auditoria SQL)

Medições reais no banco de produção para orientar otimizações (evita otimizar coluna leve e ignorar gargalo real):

- **`processes` (49 colunas, 191 linhas):**
  - `historico_siloms`: **189 kB** total (~1,01 kB/linha) — maior payload do boot. Usar projeção explícita + `ensureProcessHistory(p)` sob demanda com cache em memória (`state.processHistoryCache`).
  - `observacoes`: 955 B total (~5 B/linha) — peso desprezível.
  - **Gotcha:** `processes` **não tem** coluna `doc_id`; a chave de documento é `nr_documento`.
- **`siloms_contratos` (108 linhas):**
  - `raw`: **92 kB** total (~870 B/linha) — espelho da grade SILOMS (`DT_INICIAL`, `DT_FINAL`, `ST_CONTRATO`, `TP_PRESSUPOSTO`, `vVL_EMPENHADO_CONTRATO`, `vGVL_A_EMPENHAR`, `NR_PROCESSO_CONTRATO`, `origem`, etc.).
  - `meta_gestao`: **101 kB** total (~954 B/linha) — **mais pesado que `raw`**; próximo candidato natural se o boot da aba Contratos precisar enxugar mais no futuro.
  - `rsc_pendencias`: 540 B total — desprezível.
  - **Estado real dos dados:** 108/108 têm `raw->>'origem' = 'siloms'`, `status = 'Vigente'` e `fornecedor` já normalizado como nome (0 vazios, 0 códigos numéricos); 0/108 guardam comissão em `raw` (comissões vivem em `siloms_contrato_comissoes` e `meta_gestao`).
- **`sigadaer_docs` (37 linhas):**
  - `raw`: **814 B** total (~22 B/linha, só contém a chave `scope`).
  - `encaminhamentos`: **32 kB** total (~883 B/linha) — **40× mais pesado que `raw`**; próximo alvo real de lazy-load na aba SIGADAER conforme a caixa crescer.
