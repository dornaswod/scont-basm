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
| **Etapa 4** | Central de Acompanhamento de Eventos Contratuais (3 Ritos) | `CONCLUIDA` | `scont-agent`: `62d879c`<br>`scont-basm`: (commit etapa-4) | Tabela `contract_event_workflows` (RLS + Realtime), 3 ritos completos (19 etapas Apostilamento, Prorrogação MJR/CJU+DOU, Reequilíbrio Manifestação+OD+TA) e sincronia total com Sininho e Visão Geral |
| **Etapa 5** | SIGADAER (Miniatura PDF, Fim do Flicker, Autocomplete Real + Atalhos Fixos, Prazo Condicional) | `EM_ANDAMENTO` | — | Iniciando Etapa 5 |
| **Etapa 6** | Testes Reais no SIGADAER (Produção), Auditoria Final Mobile+Desktop e Relatório | `PENDENTE` | — | Aguardando conclusão da Etapa 5 |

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
- **Status:** `EM_ANDAMENTO`
- **Arquivos alterados:** —
- **Validações executadas:** —

### Etapa 6 — Testes Reais no SIGADAER, Auditoria Final e Relatório
- **Status:** `PENDENTE`
- **Documentos reais movimentados no SIGADAER:** (a preencher na Etapa 6)
- **Referências reais SIGADAER (CMT do EI, CMT do GSB, Ch SLC, Aux CCO):** (a preencher na Etapa 5/6)
- **Validações executadas:** —
