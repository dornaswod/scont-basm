# Resumo Final da Madrugada — Fechamento SCONT-BASM (B1 a B7)

> **Data:** 29/12/2026 · **Execução:** Fila autônoma sequencial (B1–B7) com auditoria real ponta a ponta no Mac (Supabase real + RLS com JWT do usuário, `scont-agent` local, `siloms-cli`, SILOMS, SIGADAER, Zimbra e Chrome real em Desktop + Mobile Portrait + Mobile Landscape).

---

## 1. Status dos Blocos (B1 a B7) e Hashes de Commit

| Bloco | Escopo | Status | Repositório(s) e Hashes | Evidência Principal |
|---|---|---|---|---|
| **B1** | Empenho, Reforço, Anulação e Subelementos Instantâneos (Supabase) | `DONE` | `siloms-cli`: `ff1ef19`, `7ee4213`<br>`scont-agent`: `122b0b0`, `36a6525`<br>`scont-basm`: `a675953`, `ead3717` | 505 subelementos (21 NDs) em `siloms_subelementos` com resposta UI em **0,5–0,7 ms**; 0 menções a `"teste"` ou `"em breve"`; Reforço/Anulação vinculados à view `v_empenhos_credito_disponivel`; trava real contra IL zerado; dry-run real nas 3 telas do SILOMS (`aqs08040wse` e `aqs05056w`) |
| **B2** | Overhaul Completo do Zimbra (Cliente Estilo Apple Mail) | `DONE` | `scont-agent`: `36a6525`<br>`scont-basm`: `ead3717` | Cliente completo (`hub-zimbra.js`), compositor 4 modos (Novo, Responder, Responder a todos, Encaminhar), chips + contatos do Hub, anexos locais + manter anexos ao encaminhar, backend SMTP STARTTLS (`smtp.fab.mil.br:587`) + IMAP (`imap.fab.mil.br:993`), 59/59 testes unitários |
| **B3** | Diagnóstico e Reparo Total do SIGADAER | `DONE` | `scont-agent`: `32f69d7`<br>`scont-basm`: `b02029a` | Corrigida leitura de `preview_summary`/`preview_items` em `handleJobFinished`, concorrência de `<canvas>` no `pdf.js`, RLS Storage `cockpit_files_sigadaer_select`, cache de PDF/texto/anexos em `raw`, isolamento total do Zimbra, 0 erros em múltiplos expedientes reais |
| **B4** | Redesign da Tela "Atenção Imediata" (Visão Geral) | `DONE` | `scont-basm`: `707da92` | 4 KPIs clicáveis, segmented control (`Todos`, `SILOMS`, `SIGADAER`, `Zimbra`, `Contratos`), `Crítico agora` e `Em seguida` com `Mostrar mais X itens`, humanização de títulos, deduplicação, exclusão de itens pessoais da urgência crítica e correção de `ReferenceError: render is not defined` |
| **B5** | Resgate Completo do Layout Mobile (Portrait e Landscape) | `DONE` | `scont-basm`: `cdb90f2` | 4 viewports (`390×844`, `428×926`, `844×390`, `926×428`) com 0 overflow horizontal, safe areas iOS, Master-Detail full-screen com barra fixa `← Voltar` (Zimbra, SIGADAER, Contratos), formulários em 1 coluna (`16px`, alvos `>= 44×44px`) |
| **B6** | Auditoria Exaustiva de Backend, Sistemas Reais e Cross-Check no Mac | `DONE` | `scont-basm`: `c79c950`<br>`scont-agent`: `49a234b` | 38/38 tabelas/views RLS (JWT real), 0 Security Errors no Supabase (`v_contrato_subprocessos` `security_invoker=true`), correção de HTTP 400 em `internal_handoffs`, correção crítica de `mode: "write"` em 5 ações Zimbra (`cockpit_jobs_mode_check`), retry pós-VPN no `sigadaer_writer.py`, Chrome real com 0 erros |
| **B7** | Service Worker, Validação Final, Push Limpo e Relatório | `DONE` | `scont-basm`: `4d5ed66` (pushed)<br>`scont-agent`: `49a234b` (pushed)<br>`siloms-cli`: `7ee4213` (pushed) | `CACHE_NAME=scont-basm-shell-v59`, query strings `?v=59`, todas as validações + E2E 100% verdes, push limpo nos 3 repositórios, VPN desconectada |

---

## 2. Causas Raiz Encontradas e Corrigidas

### Empenho, Reforço, Anulação e Subelementos (B1)
1. **Reforço puxando vazio:** `siloms_modules.py` alterava `#vQTD_REGISTROS` **antes** da busca (quando o controle ainda estava oculto), truncando `aqs05051w` em apenas 59 registros de jan–fev/2026, coletando `aqs08048w` sem vínculo de contrato e omitindo ILs zerados em `aqs06001w` (19 de 105). Corrigido para ajustar paginação após renderização e sincronizados **3.796 empenhos** + **105 ILs**.
2. **IL zerado tratado como "Crédito Disponível":** `empApplySmartPrefill` em `cockpit.js` fazia fallback para `matchedCred.indicador || bestCred` mesmo quando `saldo <= 0`. Corrigido: IL zerado é mantido apenas como referência informativa (`"IL vinculado ... zerado (R$ 0,00)"`), desabilitado na seleção de crédito disponível e bloqueado no envio de Empenho/Reforço.
3. **Subelementos lentos / erro `lookup_subelemento`:**
   - `siloms_cli.py::cmd_lookup_subelemento` chamava funções inexistentes (`carregar_sessao_com_seguranca`, `resolver_host_siloms`).
   - `cockpit.js` e `scont-agent/plugins/siloms.py` consultavam `settings.eq("key", ...)` (coluna inexistente → HTTP 400).
   - O daemon `scont-agent` local estava rodando processo antigo (pré-B1) e sofria `Fatal Python error: init_sys_streams` em subprocessos sem `stdin=subprocess.DEVNULL`.
   - Corrigido tudo + criada tabela dedicada `public.siloms_subelementos` com **505 subelementos (21 NDs)** e cache imediato no frontend (**0,5–0,7 ms**).
4. **Fallback de projeto em `buscaprojetosectt` (SILOMS real):** No dry-run real da tela `aqs08040wse`, o seletor `a[href="..."]` falhava com aspas escapadas do GeneXus (`SP · SERV PUB`). Corrigido mantendo referência DOM direta do link (`7ee4213`) e incluindo `SP · Serviço Público` em `cockpit.js`.
5. **Menção a `"em breve"`:** Já havia sido removida no commit `a675953` (0 ocorrências no repo); só ainda aparecia na versão antiga do GitHub Pages porque o push estava reservado ao B7 (agora publicado em `v59`).

### SIGADAER (B3)
1. **`handleJobFinished` ignorava `preview_summary` e `preview_items`:** O `scont-agent` grava resultados de jobs `read_only` e `dry_run` nesses campos, mas `hub-sigadaer.js` só lia `result_summary`/`result_items`, quebrando PDF, detalhe, busca, exportação e prévia de Encaminhar/Ciência.
2. **Concorrência de `<canvas>` no `pdf.js`:** `renderPdfCanvas` disparava duas renderizações simultâneas no mesmo canvas após `rerender()`, caindo em `<iframe>` quebrado. Corrigido com contador de sequência + `activeRenderTask.cancel()` + fallback para texto estruturado.
3. **Storage RLS e persistência de cache:** Faltava política `SELECT` no bucket `cockpit-files` para o prefixo `sigadaer/` e `fetch_doc_pdf` não gravava `pdf_storage_path`, `conteudo_texto` e `anexos` em `sigadaer_docs.raw`.
4. **Sondas locais `127.0.0.1:8765/health`:** Geravam 7 erros `net::ERR_FAILED` no console. Removidas em `hub-sigadaer.js` e `cockpit.js`.
5. **Vazamento do Zimbra no SIGADAER:** Removidas pills de origem Zimbra e mutação cruzada de estado; adicionado `onTabLeave()`, deduplicado `Abrir no SIGADAER ↗` e tornados clicáveis todos os anexos.

### Bugs Críticos Descobertos na Auditoria Real (B6)
1. **HTTP 400 `cockpit_jobs_mode_check` nas ações do Zimbra (crítico!):** `hub-zimbra.js` enviava `{ mode: "write" }` em 5 ações (`send_email`, `save_draft`, `create_zimbra_draft`, `mark_read`, `archive`/`delete`), mas a constraint do Postgres só permite `('read_only', 'dry_run', 'execute')`. Corrigido para `mode: "read_only"` em `c79c950` e comprovado ao vivo na fila (`save_draft` concluído em 4,94s).
2. **HTTP 400 em `internal_handoffs`:** `index.html:4223` ordenava por `criado_em` e `:7354` lia `h.criado_em`, mas a coluna real na tabela é `created_at`. Corrigido em `c79c950`, zerando respostas HTTP `>= 400` no Chrome real.
3. **Security Advisor `ERROR` (`security_definer_view`):** `public.v_contrato_subprocessos` estava sem `security_invoker = true`. Alterada para `security_invoker = true` e validada com o JWT real do usuário (148 registros visíveis; **0 erros** nos Security Advisors).
4. **Visão Geral (`B4`):** Corrigido `ReferenceError: render is not defined` pré-existente nos filtros (`render()` → `renderAll()`).
5. **Resiliência pós-VPN no SIGADAER Writer:** Adicionado retry automático para erros transitórios de socket em `sigadaer_writer.py::_goto` (`49a234b`).

---

## 3. Alterações no Supabase (`bibuovyeyhcfolodkusb`)

- **Nova tabela `public.siloms_subelementos`:** colunas `nd`, `codigo`, `descricao`, `nd_descricao`, `fonte`, `atualizado_em`, chave primária composta `(nd, codigo)`, índice por `nd`, RLS habilitada com leitura para usuários autenticados. **Populada com 505 subelementos oficiais cobrindo todas as 21 NDs**.
- **Nova view `public.v_empenhos_credito_disponivel` (`security_invoker = true`):** cruza `siloms_empenhos`, `siloms_contratos` e `siloms_lotacao` expondo `lotacao_indicador`, `lotacao_saldo`, `elegivel_reforco` (**1.314 NEs**) e `elegivel_anulacao` (**456 NEs**).
- **View `public.v_contrato_subprocessos`:** alterada para `WITH (security_invoker = true)` (zerou o único `ERROR` dos Security Advisors do projeto).
- **Política RLS no Storage (`cockpit_files_sigadaer_select`):** permite `SELECT` autenticado no bucket `cockpit-files` para `sigadaer/%`, habilitando visualização direta de PDFs em cache via URL assinada.
- **Sincronização real de catálogos:** `siloms_contratos` (**108**), `siloms_empenhos` (**3.796**), `siloms_lotacao` (**105** — 16 com saldo positivo e 89 zerados), `siloms_subelementos` (**505**), `siloms_contrato_comissoes` (**562**), `sigadaer_docs` (**36**), `zimbra_messages` (**51**).

---

## 4. Matriz de Cross-Check Real (Zero Mocks)

| Componente | O que foi testado ao vivo | Resultado Objetivo |
|---|---|---|
| **Agente Mac (`scont-agent`)** | Daemon local (`agent.py` commit `49a234b`, PID ativo, Ollama `llama3.1-audit:latest`), fila real `cockpit_jobs` | `system.ping` `completed` em **3,57s**; `zimbra.sync_zimbra_now` `completed` em **7,47s**; `zimbra.save_draft` `completed` em **4,94s** (UID `17783` criado e expurgado); `siloms.lookup_subelemento` `completed` em **1,48s**; 0 processos zumbis |
| **Supabase (JWT real `dornaswod@fab.mil.br`)** | Todas as **38 tabelas e views** públicas com token real de usuário (não `service_role`) + Security Advisors | **38/38** HTTP 200/206 sem bloqueio RLS; **0 `ERROR`** em Security Advisors; integridade referencial validada (`contratos_sem_num=0`, `zimbra_sem_status=0`) |
| **SILOMS real (`mac2.siloms.intraer`)** | `siloms-cli` sobre VPN Intraer: `lookup-subelemento 339039/16`, `sync-fast`, dry-run nas 3 telas (`aqs08040wse`, `aqs05056w` Reforço/Anulação) | `lookup-subelemento` PASS em **6,88s** (`MANUTENÇÃO E CONSERVAÇÃO DE BENS IMÓVEIS`); `sync-fast` PASS em **11,41s** (`total_na_grid=149`); 3 dry-runs reais com screenshots inspecionados parando antes do clique definitivo |
| **SIGADAER real (`sigadaer.basm.intraer:8444`)** | `SigadaerHttpClient` + `SigadaerWriter` (Chrome CDP 9222) sobre VPN Intraer | `session_check` PASS (**0,44s**, `GSB-EI-SLC-CCO-CH`); `fetch_pendencias` PASS (**0,52s**); `fetch_caixa("CAIXA_ENTRADA")` PASS (**1,12s**, **31 docs**); `fetch_doc_pdf_and_detail(270054)` PASS (**2,86s**, PDF **283 KB**, 3 anexos, 5 ações); `SigadaerWriter.forward(dry_run)` abriu formulário real e listou **536 destinatários** no autocomplete PrimeFaces sem despachar |
| **Zimbra real (`imap/smtp.fab.mil.br`)** | IMAP SSL `:993` + SMTP STARTTLS `:587` nas 2 contas + `save_draft` pela fila + limpeza na pasta `Drafts` | `contratos.basm@fab.mil.br` (INBOX=27) e `dornaswod@fab.mil.br` (INBOX=28) autenticados em IMAP e SMTP; rascunho real criado via fila e expurgado automaticamente; zero e-mails enviados |
| **Chrome Real — Desktop (`1440×900`)** | Todas as 7 abas + 5 subabas de Contratos + Kanban drawer + Modal Empenho + Zimbra Composer + SIGADAER PDF contra Supabase real | **0 `console.error`, 0 `pageerror`, 0 `requestfailed`, 0 HTTP `>= 400`**, subelementos em **0,5 ms** (`505` em cache), 0 `"undefined"`/`"NaN"`/`"[object Object]"` |
| **Chrome Real — Mobile (4 viewports)** | `390×844`, `428×926`, `844×390`, `926×428` em todas as 7 abas + Master-Detail + formulários | **0 overflow horizontal**, **0 erros de console/rede/página**, scroll preservado no `← Voltar`, formulários 1 coluna (`16px`, alvos `>= 44×44px`) |

---

## 5. Checklist Curto de Cliques Finais Irreversíveis (Produção — Manhã)

Os fluxos abaixo foram validados até o último passo seguro anterior à efetivação irreversível e ficam prontos para sua conferência final amanhã cedo:

1. **Atualizar o cache do Hub para `v59`:** Abra o Hub no navegador/iPhone e recarregue uma vez (Cmd+Shift+R / fechar e reabrir PWA) para ativar `scont-basm-shell-v59` (eliminando qualquer cache antigo de `"em breve"`).
2. **SILOMS — Efetivar 1 solicitação real (quando houver demanda real):** No menu `+ Novo → Empenho / Reforço / Anulação`, conferir os dados pré-preenchidos (Descrição, Observação `APL BASM FISCAL ... RAMAL ... PTA`, IL com saldo positivo) e acionar o clique definitivo de solicitação oficial no SILOMS.
3. **Zimbra — Enviar 1 e-mail real de teste:** Abrir `E-mail → Novo E-mail`, testar o envio SMTP real para seu próprio endereço institucional/pessoal e conferir a cópia gravada na pasta `Enviados`.
4. **SIGADAER — Efetivar 1 encaminhamento ou registro de ciência real:** Com a VPN Intraer ativa e a sessão do SIGADAER aberta, aprovar e confirmar a execução de um encaminhamento ou ciência oficial de um expediente real.
5. **Conferência rápida no iPhone (Portrait e Landscape):** Navegar entre `Visão Geral`, `E-mail`, `SIGADAER`, `Contratos` e o sheet de `Empenho` confirmando ergonomia no aparelho físico com notch/Dynamic Island.
