# Plano Técnico v69 — Hub SCONT · BASM

> **Data da coleta e medição:** 29/12/2026 (MacBook Air local + `/usr/local/bin/vpn-intraer` sob demanda, desconectada ao término)  
> **Escopo:** `scont-basm` (v68 → v69), `scont-agent` e `siloms-cli`  
> **Governança:** arquivo privado fora do Git (`map/plano-v69.md` — **não versionar**). Zero alterações em produção e zero commits durante esta fase de diagnóstico e medição.

---

## 1. Coleta Real, Padrões de Identificação e Motor de Correlação (SILOMS ↔ SIGADAER ↔ Zimbra ↔ Contrato)

### 1.1 Inventário real inspecionado (somente leitura)

| Origem | Amostra real inspecionada | Achados operacionais críticos |
|---|---|---|
| **Supabase (`processes` / `movements` / `siloms_subprocess_docs`)** | `191` subprocessos (`89` `na_scont`, `71` `na_basm`, `31` `arquivado`, **`0` `externos`**), `1.240` movimentações, `137` dossiês de anexos + `fluxo_resumo` | `100%` dos `191` subprocessos têm `ug_atual = 'BASM'`. `22` são de Alteração Contratual / Aditivo / Apostilamento / Reequilíbrio. |
| **SILOMS ao vivo (`mac2.siloms.intraer`, HTTP puro)** | Caixa ativa (`146` meus / `537` unidade / `33.920` histórico total sem filtro de status) + `8` subprocessos já tramitados/arquivados (`899907`, `899661`, `899692`, `899812`, `899473`, `899470`, `899696`, `899809`) | Empenhos seguem o roteiro exato de 9 etapas (`SLC-2` → `GESTOR DE LICITAÇÕES` → `ACI-2 - CONF. EMPENHOS` → `ACI-2 - CHEFE` → `SLC-2 (Autuação NE SIAFI)` → `GESTOR DE CONTRATOS` → `Célula de Contratos` → `GESTOR DE CONTRATOS` → `ACI-2 - Autuação no EPAG`), com anexos padrão `26Sxxxx`/`26Mxxxx`, `2026NExxxxxx` e `REMESSA AO FISCAL`. |
| **SILOMS Contratos / Empenhos / Crédito (`siloms_*`)** | `108` contratos vigentes (`102` PAGs únicos), `3.796` empenhos (`1.819` solicitações `26S`, `1.464` NEs `26E`, `498` ajustes `26M`, `15` pendentes), `105` indicadores de lotação (`siloms_lotacao`) | Apenas **`16/105` ILs têm saldo > 0**; `30/105` têm `vinculado_contrato = true`, mas apenas **`1/105`** (`C26095`, saldo `R$ 9.282,10`, contrato `321/EI/4794`) combina ambos simultaneamente no encerramento do exercício. |
| **SIGADAER (Supabase + ao vivo HTTP)** | `36` docs no banco (`29` `CAIXA_ENTRADA`, `5` `RASCUNHOS`, `2` `HISTORICO`) + 5 caixas ao vivo: `CAIXA_ENTRADA` (`29`), `EXPEDIDOS` (`68`), `DOCUMENTOS_DO_SETOR` (`1.054`), `ACOMPANHAMENTOS` (`953`), `RASCUNHOS` (`5`) | **Bug real encontrado no parser (`sigadaer_http.py::_parse_doc_rows`):** colunas deslocadas em `EXPEDIDOS`, `DOCUMENTOS_DO_SETOR`, `ACOMPANHAMENTOS` e `RASCUNHOS` porque o parser usa índices fixos da `CAIXA_ENTRADA` em vez do `<thead>`. Em `RASCUNHOS`, o assunto caiu em `om_origem` e o autor caiu em `assunto`. |
| **Zimbra (`imap.fab.mil.br:993`, sem VPN + Supabase)** | `56` msgs no Supabase + `80` msgs ao vivo (`20` `INBOX` + `20` `Sent` em `contratos.basm@fab.mil.br` e `dornaswod@fab.mil.br`) | **`78/80` (`97,5%`) dos e-mails ao vivo possuem `text/html`**, mas **`0/56`** no Supabase têm `body_html` preenchido (agente ativo ainda no commit `4612764` sem backfill). A pasta **`Sent` não é sincronizada** — invisibilizando 17/20 e-mails recentes de remessa de NE (`NE 2026NE... - CTT ...`) e cobranças enviadas. |

---

### 1.2 Padrões reais de identificação extraídos das 3 caixas

| Tipo de chave | Formatos reais observados em produção | Frequência / Cobertura real | Risco de falso positivo |
|---|---|---|---|
| **PAG / NUP (17 dígitos)** | `67273.003924/2024-12`, `67273.002327/2023-81`, `67273.001216/2021-96` | SILOMS Contratos: `102/108` (`94,4%`). SILOMS Subprocessos: `131/191` batem em contrato por PAG/nº. **SIGADAER vs Contrato por NUP: `0/36` (`0%`)!** | **Crítico (armadilha real):** no SIGADAER, o campo `nup` é o **NUP próprio do ofício** (ano corrente `2026`), **não** o PAG originário do contrato (`2021–2025`). Logo, `sigadaer.nup` só vincula ao contrato se o PAG do contrato aparecer no *corpo/assunto/anexo* ou se houver tabela de associação explícita. |
| **Nº de Contrato (chave-mestra real cross-sistema)** | `NNN/BASM/YYYY` (`100/108`), `NNN/BASM-ESSM/YYYY` (`3/108`), `NNN/BASM-4/1GCC/YYYY` (`3/108`), `NNN/BASM-4º1ºGCC/YYYY` (`2/108`). Variações reais em texto: `CTT 029/BASM/2023`, `CT 009/BASM-ESSM/2022`, `CONTRATO N.004/BASM/2026`, `Contrato nº 036/2023-BASM` (invertido!), `CONTRATO 038/2023` (sem OM), `contrato de limpeza da BASM (036)` | **Maior ponte determinística real:** SIGADAER `13/36` (`36,1%` de todos os expedientes, ~`80%+` dos que citam contrato); Zimbra Supabase `20/56` (`35,7%`); Zimbra `contratos.basm` ao vivo `25/40` (`62,5%`). | **Baixo** se normalizado para chave canônica `NNN/YYYY` + validação contra `siloms_contratos` (e desambiguação por sub-OM quando houver colisão entre `005/BASM/2025` e `005/BASM-4/1GCC/2025`!). |
| **Nota de Empenho (`NE`)** | `2026NE001490`, `2025NE001692`, `2024NE...` (`1.925` registros `2026NE` + `47` `2025NE`) | Zimbra `Sent` (`contratos.basm`): **`17/20` (`85%`)** no padrão exato `NE 2026NE\d{6} - CTT \d{3}/BASM/\d{4} - <FORNECEDOR>`. Anexos SILOMS: `2026NE001476`, `2026NE001516`. | **Zero** — chave única SIAFI que resolve determinísticamente `NE -> siloms_empenhos.contrato -> PAG`. |
| **Solicitação / Ajuste SILOMS (`26S`/`26M`/`26E`)** | `26S1757` (`1.817`), `26E1452` (`1.479`), `26M0487` (`494`), `25M`/`25S` (`6`) | Presente em `100%` dos subprocessos de empenho (`docs[0]` = `26Sxxxx` ou `26Mxxxx`) e em e-mails de crédito/ajuste (`Re: Nota de crédito` → `26M0487`, `26M0488`). | **Zero** — resolve determinísticamente via `siloms_empenhos.identificador`. |
| **ID do Subprocesso SILOMS** | `Subprocesso 898207`, `Subprocesso 898222`, `#890889` (`6` dígitos) | Observado diretamente em assuntos de e-mail (`Re: Subprocesso 898207`). | **Zero** quando precedido de `subprocesso|doc(?:umento)?\s*#?` e validado em `processes.nr_documento`. |
| **Ofício / Carta / Portaria / SIGAD** | `Ofício nº 41/SLC`, `236/GLOG/10083`, `5830/AAJ/12972`, `Ofício nº 496/GSAU/7543`, `Carta nº 003/CAPITHAL-BSB/2026`, `SIGAD 269531` | `36/36` no SIGADAER; citado em e-mails (`3/56` no Supabase, ex.: `Ofício nº 496/GSAU/7543`, `Ofício nº 84/2026`, `Carta nº 003/CAPITHAL-BSB/2026`) e em anexos SILOMS (`OFICIO DE ABERTURA DE PAG`, `Ofício CJU`). | **Baixo** se normalizado `(tipo, numero, sigla_setor)` + ano; requer match contra `sigadaer_docs.numero` ou `doc_id`. |
| **Thread de e-mail (`In-Reply-To` / `References` / `thread_id`)** | `100%` (`56/56`) no Supabase têm `thread_id`; ao vivo `35/80` (`43,8%`) são respostas/encaminhamentos encadeados (`Re:`/`RES:`/`Fwd:`/`ENC:`) | Permite propagar vínculo determinístico de qualquer mensagem da thread para respostas sem número no assunto (ex.: `Re: Solicitação de Análise – Aditivo de Serviços` herda `PAG 67273.002270/2025-82` e `004/BASM/2026` da mensagem-raiz). | **Zero** dentro da mesma `thread_id` RFC 5322 (`References`/`In-Reply-To`), **nunca** por assunto genérico sozinho. |

---

### 1.3 Arquitetura do motor de correlação (Determinístico + Heurístico)

Princípio inviolável (alinhado a `map/critica-ux-e-kanban.md`): **vínculo automático só por chave verificável; heurística entra apenas como sugestão explícita para conferência humana ("Confirmar vínculo")**.

#### Camada 1 — Correlação Determinística (`confidence = 1.0`, gravação automática em `hub_entity_links` com `link_mode = 'auto_det'`)
Ordem de prioridade das regras:
1. **PAG normalizado (17 dígitos):** `digits(pag) == digits(siloms_contratos.pag)` → liga `processes` ↔ `siloms_contratos` ↔ `sigadaer_docs` (quando PAG aparece no corpo/anexo) ↔ `zimbra_messages`.
2. **Nº de Contrato canônico + desambiguação de sub-OM:**
   - Extrair com regex unificada cobrindo `001/BASM/2024`, `001/BASM-4º1ºGCC/2024`, `005/BASM-4/1GCC/2025`, `009/BASM-ESSM/2022`, `036/2023-BASM`, `CTT 029/BASM/2023`, `CONTRATO 038/2023`.
   - Se a sub-OM (`ESSM`, `4/1GCC`, `4º1ºGCC`) estiver presente, exigir match exato. Se ausente (`038/2023`), só vincular automaticamente se houver **exatamente 1 contrato** na carteira para `NNN/YYYY` (caso haja 2+, rebaixar para Camada 2!).
3. **Empenho / Solicitação (`2026NE\d{6}` ou `2[4-7][SME]\d{4,6}`):** lookup direto em `siloms_empenhos` → herda `contrato` + `pag` + subprocesso SILOMS correspondente.
4. **Subprocesso SILOMS explícito (`(?:subprocesso|doc\.?)\s*#?\s*(\d{6,8})`):** match exato em `processes.nr_documento`.
5. **Ofício / SIGAD explícito:** match exato por `sigadaer_docs.doc_id` (`SIGAD \d{6}`) ou `(numero normalizado + ano)` contra `sigadaer_docs.numero` e `processes.sigad_oficio`.
6. **Herança de Thread Zimbra (`thread_id` RFC 5322):** se qualquer mensagem da mesma `thread_id` (respeitando escopo RLS — pessoal nunca vaza para institucional!) já tem vínculo determinístico `confidence = 1.0`, todas as mensagens da thread herdam o vínculo (`rule = 'thread_inherit'`, `confidence = 0.95`).

#### Camada 2 — Correlação Heurística (`confidence = 0.50–0.85`, **NUNCA auto-vincula**, exibe badge *"Sugestão · Confirmar"*)
- **Fornecedor distintivo + janela temporal (≤ 90 dias):** exige ≥ 2 tokens distintivos da razão social (ou CNPJ/nome fantasia único, bloqueando stop-tokens como `COMERCIAL`, `SERVICOS`, `CENTRAL`, `ENERGIA`, `LTDA`, `BASM`, `BRASIL`) + concordância de tema (`reajuste`, `apostilamento`, `prorrogação`, `empenho`, `fiscalização`). Nos testes reais, token único gerou falso positivo em ~60% dos hits (`forn_hits` com 3–5 contratos simultâneos); exigir unicidade (`len(matched_contracts) == 1`) + 2 sinais derruba falsos positivos a <5%.
- **Assunto curto com dígito isolado de contrato** (ex.: `limpeza da BASM (036)` → objeto `LIMPEZA` + número `036` → único candidato `036/BASM/2023`): apresenta como sugestão 1-clique.
- **Membro da comissão de fiscalização (`siloms_contrato_comissoes`) como remetente** + menção de objeto do contrato (sem número explícito): sugestão para conferência.

---

### 1.4 Mapeamento de evidências reais para auto-tick dos 3 Ritos (sem falsos positivos)

Baseado nos 3 ritos oficiais de `scont-basm/hub-eventos.js:47-127` (**Reajuste/Repactuação** 19 etapas; **Prorrogação** 19–21 etapas; **Reequilíbrio** 21–23 etapas) e nos documentos/despachos reais coletados no SILOMS, SIGADAER e Zimbra.

> **Política anti-falso-positivo (3 níveis):**
> - **AUTO (verde, marca sozinho + grava fonte/data/ID):** exige vínculo determinístico com o contrato do evento **E** evidência estruturada inequívoca (ex.: etapa `concluida` do perfil oficial no SILOMS `fluxo_resumo` ou ofício `Expedido`/`Protocolado` no SIGADAER com número/NUP).
> - **SUGESTÃO (âmbar, 1 clique para confirmar):** evidência forte em título de anexo/e-mail/despacho que pode variar de nomenclatura ou ter múltiplas rodadas (ex.: restituição da ACI).
> - **MANUAL (cinza, nunca auto-tica):** sistemas externos sem integração no Hub (Contratos.gov.br, PNCP, DOU, SIAFI) ou atos jurídicos/decisórios que exigem conferência formal humana, salvo quando houver PDF/comprovante inequívoco anexado no subprocesso vinculado (caso em que vira **SUGESTÃO**).

| Etapa (`id` em `hub-eventos.js`) | Ritos | Modo | Evidência real exata (SILOMS / SIGADAER / Zimbra) | Trava anti-falso-positivo |
|---|---|---|---|---|
| `gatilho` | Todos | **AUTO** | Alerta Radar (`origem_alerta_key`) OU e-mail Zimbra vinculado (`Reajuste`/`Repactuação`/`Prorrogação`/`Reequilíbrio` + `Carta nº` ou solicitação da contratada) | Exige match determinístico do `numero_contrato` + palavra-chave compatível com `tipo_rito`. |
| `oficio_sigadaer` | Todos | **AUTO** | `sigadaer_docs` vinculado ao contrato, caixa `EXPEDIDOS` (ou `estado` contém `Protocolado`/`Expedido`), `tipo` = `Ofício`, assunto compatível (`Documentação para Reajuste/Prorrogação/...` ou `Providências`) | **Nunca** marcar por `RASCUNHOS` ou `Estado: Minuta` (vimos 5 rascunhos reais que ainda não foram expedidos!). |
| `acompanhar_comfis` | Todos | **SUGESTÃO** | E-mail Zimbra `Sent` ou `INBOX` da thread de fiscalização/cobrança vinculado ao contrato **após** `data_gatilho`, ou encaminhamento SIGADAER pendente de resposta | Nunca auto-ticar só porque o ofício foi criado; exige interação de cobrança ou resposta posterior. |
| `receber_docs` | Todos | **SUGESTÃO** | E-mail Zimbra `INBOX` vinculado com anexos (`Calculadora do cidadão`, `planilha`, `certidão`, `proposta`, `parecer`) OU documento `CAIXA_ENTRADA` SIGADAER de resposta da COMFIS/fiscal | Exige `anexos.length > 0` ou ofício de resposta posterior à `oficio_sigadaer`. |
| `analisar_sscont` | Todos | **SUGESTÃO** | Subprocesso SILOMS vinculado (`CCO - Alteração contratual`) com etapa `Célula de Contratos` em andamento ou concluída + despacho de análise | Não ticar apenas pela criação vazia (`DOCS(0)` visto em `887225`/`886001`). |
| `inserir_siloms` | Todos | **AUTO** | Subprocesso SILOMS vinculado (`siloms_doc_id` ou `processes` com `PAG` do contrato + `fluxo` ∈ `{CCO - Alteração contratual, Fluxo #113}` + tipo compatível) com **`documentos.length >= 1`** | Exige `documentos.length >= 1` e `data_criacao >= data_gatilho - 15d`. |
| `manifestacao_sscont` | Reequilíbrio | **SUGESTÃO** | Anexo no subprocesso SILOMS vinculado contendo `MANIFESTAÇÃO` / `PARECER TÉCNICO` (ex.: `MANIFESTAÇÃO DE REGULARIZAÇÃO`, `PARECER TÉCNICO-ADMINISTRATIVO`) | Exige anexo presente + confirmação (não confundir parecer do fiscal com manifestação da Subseção). |
| `despacho_decisorio_od` | Reequilíbrio | **SUGESTÃO** | Anexo `DESPACHO DECISÓRIO` no subprocesso SILOMS OU etapa `ORDENADOR DE DESPESAS` (`status='concluida'`) antes da confecção do TA | Nunca auto-decidir `acatado`/`indeferido`; apenas sugere preenchimento de `decisao_od`. |
| `confeccionar_apostila` / `confeccionar_ta` | Todos | **AUTO** | Anexo em `siloms_subprocess_docs` do subprocesso vinculado cujo `documento`/`assunto` casa `\b\d+[º°]?\s*(?:TERMO\s+DE\s+)?(?:APOSTILAMENTO|APOSTILA|TERMO\s+ADITIVO|ADITIVO)\b` (ex.: `1º APOSTILAMENTO CTT 029/BASM/2023`, `2° APOSTILAMENTO CTT 019/BASM/2023`) | Exige regex de minuta/instrumento (exclui `OFÍCIO`, `PARECER`, `LISTA DE VERIFICAÇÃO`). |
| `verificar_mjr` | Prorrogação / Reequilíbrio | **SUGESTÃO** | Anexo contendo `MJR` / `MANIFESTAÇÃO JURÍDICA REFERENCIAL` ou despacho citando `MJR`/`AGU` no subprocesso vinculado | Sempre pede confirmação do nº da MJR (`numero_mjr`). |
| `enviar_cju` | Prorrogação / Reequilíbrio (sem MJR) | **AUTO** | `processes.cju_status == 'enviado_cju'` OU ofício `EXPEDIDOS` no SIGADAER destinado à `CJU`/`AGU` vinculado ao contrato/PAG | Exige `possui_mjr == false`. |
| `retorno_cju` | Prorrogação / Reequilíbrio (sem MJR) | **SUGESTÃO** | Anexo `PARECER.*CJU|OFÍCIO CJU` no subprocesso SILOMS (como visto em `899171`: `Ofício CJU`) OU expediente `CAIXA_ENTRADA` SIGADAER com `om_origem` ∈ `{CJU, AGU, PRU}` | Confirmação humana obrigatória para registrar saneamento. |
| `conf_chefe_1` | Todos | **AUTO** | No `fluxo_resumo.etapas` do subprocesso vinculado: 1ª ocorrência de `perfil_raw == 'GESTOR DE CONTRATOS'` com `status == 'concluida'` cujo despacho **NÃO** contenha `restituo|correção|corrigir|ajuste` e cujo próximo passo avance para `ACI-2` / `FISCAL` | **Trava real crítica:** nos dados reais (`898687`, `890889`, `884953`), `WALACEOD` restitui 1–2 vezes antes de aprovar! Bloquear despachos de restituição evita 100% dos falsos positivos. |
| `conf_controle_1` | Todos | **AUTO** | No `fluxo_resumo.etapas`: 1ª ocorrência de `perfil_raw` ∈ `{'ACI-2 - CONF. CONTRATOS', 'ACI - CHEFE'}` com `status == 'concluida'` e despacho **sem** `restituo|apontamento|solicito incluir|correção` (ex.: `890867`: `"após conferência, para assinatura"` → `ACI - CHEFE` concluída) | Mesma trava anti-restituição (em `898687` e `890867`, `LARISSALS`/`LIDIANELCJ` devolveram com apontamento antes da aprovação!). |
| `assinatura_od` | Todos | **AUTO** | No `fluxo_resumo.etapas`: etapa `ORDENADOR DE DESPESAS` com `status == 'concluida'` (ex.: `890867`: `ROBERTALC` concluída) **OU** e-mail Zimbra vinculado com anexo `*_assinado.pdf` (`Apostilamento_assinado.pdf`, `Contrato_..._assinado.pdf`) → este último como **SUGESTÃO** | Diferencia `ORDENADOR DE DESPESAS` concluída (**AUTO**) de anexo em e-mail (**SUGESTÃO**, pois pode ser assinatura só da contratada). |
| `atualizar_contratosgov` | Todos | **AUTO** (via `MCP_Compras`) | Consulta pública sem VPN via **MCP Compras** (`opedrosoares/MCP_Compras` — `Dados Abertos /modulo-contratos/1_consultarContratos` com `codigoOrgao=52111`, `codigoUnidadeGestora=120643`, validado ao vivo em `187 ms`, + fallback `Comprasnet Contratos /api/contrato/{id}/historico`): detecta novo termo/apostila ou atualização de `dataVigenciaFinal`/`valorGlobal`/`valorAcumulado` vinculada ao `processo` (PAG exato) após `assinatura_od` | Exige match exato de `processo` (PAG 17 dígitos) ou `numeroContrato` + `dataVigenciaFinal`/`valorGlobal`/`valorAcumulado` ou novo termo registrado posteriormente à `assinatura_od`. |
| `publicar_pncp` / `publicar_dou` | Todos | **AUTO** (via `MCP_Compras`) | `publicar_pncp`: `numeroControlePncpContrato` + consulta oficial **PNCP** (`/v1/orgaos/00394429000100/contratos/{ano}/{seq}/termos` via `MCP_Compras`) confirmando o termo aditivo/apostilamento publicado com `dataPublicacaoPncp`. `publicar_dou`: `/api/contrato/{id}/publicacoes` (Comprasnet Contratos via `MCP_Compras`) **OU** anexo `DIVULGAÇÃO ... NO DOU` / `EXTRATO DOU` no subprocesso SILOMS | Exige `tipoTermoContrato` compatível com `tipo_rito` (Aditivo vs Apostilamento) e data de publicação ≥ `assinatura_od`; se upstream Comprasnet DOU retornar 404, cai automaticamente para detecção de anexo DOU no SILOMS como **SUGESTÃO**. |
| `atualizar_siloms` | Todos | **SUGESTÃO** | Alteração detectada em `siloms_contratos` (`valor_total` ou `data_final` mudou após `assinatura_od`) OU anexo de extrato SILOMS | Só dispara após `assinatura_od` concluída. |
| `emitir_dh_siafi` | Todos | **SUGESTÃO** | Anexo no subprocesso ou e-mail vinculado contendo regex `202[5-7]` seguido de `NP`, `NS`, `OB`, `DH`, `RP`, `LF` ou `PF` e de 6 dígitos ou `DOCUMENTO HÁBIL|SIAFI` | Exige código SIAFI válido ou anexo explícito. |
| `preencher_lv` | Todos | **AUTO** | Anexo no subprocesso vinculado contendo `LISTA DE VERIFICA[ÇC][ÃA]O|\bLV\b` (padrão real visto em `890867` e `899171`) | Exige ocorrência pós-`assinatura_od` (ou na instrução do subprocesso vinculado). |
| `conf_chefe_2` | Todos | **AUTO** | Ocorrência de `GESTOR DE CONTRATOS` (`status == 'concluida'`, sem restituição) **posterior** a `assinatura_od` | Índice de ordem estritamente maior que `assinatura_od`. |
| `conf_controle_2` | Todos | **AUTO** | Ocorrência de `ACI-2 - CONF. CONTRATOS` (`status == 'concluida'`, sem restituição) **posterior** a `conf_chefe_2` | Índice de ordem estritamente maior que `conf_chefe_2`. |
| `receber_controle` | Todos | **AUTO** | Etapa subsequente à `conf_controle_2` devolvida para `Célula de Contratos`/`GESTOR DE CONTRATOS` com conferência aprovada (ou avanço direto para autuação) | Índice de ordem estritamente maior que `conf_controle_2`. |
| `autuacao` | Todos | **AUTO** | Etapa `ACI-2 - Autuação no EPAG` com `status` ∈ `{'atual', 'concluida'}` OU `processes.arquivado_siloms == true` após despacho `"Encaminho para autuação"` (ex.: `899907`, `899661`) | Exige despacho/perfil explícito de autuação no EPAG. |

---

## 2. Diagnóstico Pontual de Causa Raiz (5 Pontos Críticos)

### 2.1 Por que o filtro "Externo" mostra contador `0` e exibe itens ao clicar

- **Arquivos/linhas exatas:** [index.html](file:///Users/dornas/Desktop/Programação/scont-basm/index.html#L7152-L7165), [index.html](file:///Users/dornas/Desktop/Programação/scont-basm/index.html#L7305-L7345), [index.html](file:///Users/dornas/Desktop/Programação/scont-basm/index.html#L7407-L7412), [index.html](file:///Users/dornas/Desktop/Programação/scont-basm/index.html#L7464-L7474).
- **Causa raiz comprovada em dados + código:**
  1. No Supabase (`processes`), existem **0** registros com `coluna_kanban = 'externos'` (`89` `na_scont`, `71` `na_basm`, `31` `arquivado`), pois todos os `191` subprocessos têm `ug_atual = 'BASM'`. Por isso `built.counts[2] === 0` e `exCnt === 0`.
  2. Em `buildKanbanColumnsHTML()` (`index.html:7161`), a coluna `externo` é **removida do DOM** quando vazia:
     `const visibleCols = builtCols.filter(c => c.key !== 'externo' || c.items.length > 0);`
     Assim `#kanban-track` contém apenas **2 elementos `.kanban-col`** (`0` = Na SCONT, `1` = Na BASM).
  3. Porém o tile mobile (`index.html:7339`) e o botão segmentado (`index.html:7411`) continuam visíveis com contador **`0`** e disparam `openKanbanMobileCol(2)` / `jumpToColumn(2, true)`.
  4. Em `jumpToColumn(idx)` (`index.html:7466-7473`), o código calcula `maxCol = track.querySelectorAll('.kanban-col').length - 1` (= **`1`**) e faz `clamped = Math.min(1, 2) = 1`, rolando o trilho para a **coluna 1 ("Na BASM" — 71 itens!)** e exibindo os itens da BASM sob o rótulo "Externos (0)".
  5. **Divergência secundária:** `buildActionQueue()` (`index.html:7136`) agrupa `cju || p.coluna === 'externo'` em "Acompanhar terceiros", mas `filterForColumn('externo')` (`index.html:7100`) só testa `p.coluna === 'externo'` (ignorando `cjuStatus === 'enviado_cju'` caso `coluna_kanban` não tenha sido migrada).
- **Correção exata (Bloco A — APROVADA: ocultar quando vazio):**
  - Unificar o predicado `isExternoProcess(p)` = `p.coluna === 'externo' || p.cjuStatus === 'enviado_cju'` em `filterForColumn`, `exCnt` e `buildActionQueue`.
  - **Ocultar o tile/botão `Externos` quando `counts[2] === 0`** (reaparecendo automaticamente assim que existir qualquer processo externo ou enviado à CJU), ajustando a largura/tradução do `segmented-thumb` dinamicamente para `2` ou `3` abas e garantindo que `ui.kanbanCol` nunca aponte para índice inexistente.

---

### 2.2 Por que o progresso de atualização do Hub exibe texto fixo em vez de telemetria real por etapa

- **Arquivos/linhas exatas:** [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L1018-L1215), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L3569-L3604), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L4345-L4391), [agent.py](file:///Users/dornas/Desktop/Programação/scont-agent/agent.py#L179-L265), `plugins/sigadaer.py`, `plugins/zimbra.py`, `plugins/siloms.py`.
- **Causa raiz (3 camadas desconectadas):**
  1. `getMissionModel(job, jobLogs)` (`cockpit.js:1018-1215`) só conhece 4 ações do **SILOMS** (`auth`, `dispatch`/`forward`, `audit_pdfs`, `profiles`/`flows`). Qualquer job de `sigadaer:sync`, `sigadaer:audit_portarias`, `zimbra:sync_zimbra_now`, `siloms:sync_hub` ou `collector:sync` cai no `else` (`cockpit.js:1138-1163`), exibindo texto hardcoded do SILOMS (**`"Conectando ao SILOMS"` / `"Validando sessão e servidor saudável na INTRAER…"`**) e uma curva assintótica artificial por tempo decorrido (`pct = 12 + (1 - exp(-elapsedSec/14)) * 5`, travada em `17%`!).
  2. Ao clicar em **"Atualizar Hub"** (`verify_all`, `cockpit.js:4345-4363`), o front dispara **4 jobs paralelos** (`sigadaer:sync`, `sigadaer:audit_portarias`, `siloms:run`, `zimbra:sync_zimbra_now`), mostra um toast estático (`"SIGADAER, SILOMS e Zimbra colocados na fila da estação."`) e `renderBanner()` (`cockpit.js:3570`) chama `getPrimaryActiveJob()`, exibindo apenas 1 job por vez.
  3. No backend, `plugins/sigadaer.py`, `plugins/zimbra.py` e `plugins/siloms.py` (`sync_hub`/`sync_fast`) não emitem eventos estruturados `meta.progress = {stage, step_idx, total_steps, label, cur, tot, elapsed_ms}` durante a execução — apenas gravam 1 log de início e o resultado final.
- **Correção exata (Blocos A + B):**
  - **Backend (`scont-agent`):** padronizar `emit_progress(stage, step_idx, total_steps, label, cur=None, tot=None, host=None)` gravando `meta.progress` em `cockpit_logs` (já escutado via Realtime em `cockpit.js:3413`) + campo leve `preview_summary.live_progress` em `cockpit_jobs` para cada plugin (`siloms`, `sigadaer`, `zimbra`, `system`).
  - **Front-end (`cockpit.js`):** reescrever `getMissionModel()` por `(job.plugin, job.action)` lendo `meta.progress` real e renderizar no banner um **resumo multi-fonte simultâneo** quando houver 2+ jobs ativos de `verify_all` (ex.: `SIGADAER ✓ 1,1s · Zimbra ✓ 1,6s · SILOMS 2/4 Caixa…`), sem jamais inventar texto SILOMS para jobs de SIGADAER/Zimbra nem mascarar silêncio com curva fake de tempo.

---

### 2.3 Por que o botão de VPN no Hub não aciona `/usr/local/bin/vpn-intraer` sozinho

- **Arquivos/linhas exatas:** [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L670-L717), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L2217-L2265), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L4024-L4026), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L4135-L4137), [agent.py](file:///Users/dornas/Desktop/Programação/scont-agent/agent.py#L128-L176), [intraer_vpn.py](file:///Users/dornas/Desktop/Programação/scont-agent/intraer_vpn.py#L182-L334), [config.py](file:///Users/dornas/Desktop/Programação/scont-agent/config.py#L105-L106).
- **Causa raiz comprovada:**
  1. **Permissão `sudo -n` NÃO é o bloqueio:** testado ao vivo no MacBook Air — `sudo -n /usr/local/bin/vpn-intraer status` retornou `exit=0` (`NOPASSWD` já configurado no sudoers!).
  2. **O pill na UI não dispara VPN:** o botão `"MacBook · VPN sob demanda"` / `"MacBook · VPN ativa"` (`cockpit.js:4024`, `:4135`) tem apenas `data-ck-act="station"`, que abre `renderStationSheet()` (`cockpit.js:2217`) — e dentro da folha da Estação **não existe nenhum tile/botão de conectar ou desconectar VPN** (só existem `siloms_auth`, `collector_sync`, `ping`, `self_update`).
  3. **O backend não expõe ação de VPN:** `handle_system_job()` (`agent.py:128-166`) aceita apenas `ping` e `self_update`. Não há `system:vpn_connect` nem `system:vpn_disconnect` em `agent.py` (nem em `FAST_PARALLEL_ACTIONS`), e `intraer_vpn.py` só implementa `ensure_intraer_vpn()` — falta `stop_intraer_vpn()` (além de um wait curto pós-`stop`, pois `/usr/local/bin/vpn-intraer stop` retorna antes de o `openvpn` encerrar totalmente ~1–2s depois!).
  4. **Agente em produção desatualizado + background off:** o processo ativo em `cockpit_agent_status` ainda reporta commit `4612764` e `INTRAER_VPN_AUTO_BACKGROUND` vem `false` por padrão (`config.py:106`).
- **Correção exata (Blocos A + B — APROVADA: auto-conectar sob demanda + auto-desconectar quando ocioso + modo Plantão opcional):**
  - **Bloco B:** adicionar `stop_intraer_vpn()` (com espera ativa até `vpn_status().connected == False`, máx. 8 s) e temporizador de ociosidade (`INTRAER_VPN_IDLE_DISCONNECT_SECONDS=300`, padrão 5 min sem jobs `.intraer` ativos nem modo Plantão) em `intraer_vpn.py` + `agent.py`; garantir `ensure_intraer_vpn()` automático antes de **toda** ação interativa de SILOMS/SIGADAER no MacBook; registrar `vpn_connect`, `vpn_disconnect`, `vpn_status` e `vpn_set_mode` (`on_demand` vs `always_on` Plantão) em `handle_system_job()` + `FAST_PARALLEL_ACTIONS`, publicando heartbeat imediato pós-execução.
  - **Arquitetura de Ping Imediato vs VPN (esclarecimento técnico):**
    - **Zimbra (`imap.fab.mil.br:993`) e MCP Compras (`Dados Abertos` / `PNCP`):** **não precisam de VPN** → ping imediato 24/7 no MacBook mesmo com VPN desligada.
    - **SILOMS e SIGADAER (`.intraer`):** exigem rede INTRAER. Quando o **iMac da BASM** está online na base (rede direta INTRAER), ele entrega o ping imediato de 17–20 s sem o MacBook precisar abrir VPN. Quando o MacBook opera **sozinho fora da base**, há dois modos limpos: (1) **Sob demanda + auto-desconexão ociosa (padrão):** VPN sobe sozinha (~4–6 s) ao acionar qualquer rotina SILOMS/SIGADAER e desliga após 5 min ociosos (sem polling passivo `.intraer` enquanto desligada); (2) **Toggle "Plantão INTRAER" (quando iMac da base estiver offline e o usuário quiser ping imediato SILOMS/SIGADAER no MacBook):** mantém VPN ativa durante o expediente para polling 17–20 s e volta para auto-desconexão ao desligar.
  - **Bloco A:** na folha da Estação (`renderStationSheet()`) e ação rápida do pill quando `st.isMacBook === true`, exibir botão explícito **"Conectar / Desconectar VPN Intraer"** + switch **"Manter VPN ativa (Ping ao vivo SILOMS/SIGADAER)"** com indicador do tempo restante de auto-desconexão.

---

### 2.4 Como filtrar "Crédito Disponível" vinculado a contrato sem perder a busca/seleção manual

- **Arquivos/linhas exatas:** [hub-siloms.js](file:///Users/dornas/Desktop/Programação/scont-basm/hub-siloms.js#L1020-L1056), [hub-siloms.js](file:///Users/dornas/Desktop/Programação/scont-basm/hub-siloms.js#L2653-L2760), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L8882-L8907), [cockpit.js](file:///Users/dornas/Desktop/Programação/scont-basm/cockpit.js#L9266-L9313), [14_siloms_subelementos_e_credito_view.sql](file:///Users/dornas/Desktop/Programação/scont-agent/sql/14_siloms_subelementos_e_credito_view.sql#L52-L130).
- **Diagnóstico real nos dados (`siloms_lotacao` = `105` itens):**
  - `16/105` têm `saldo > 0`; `30/105` têm `vinculado_contrato = true`; mas apenas **`1/105`** (`C26095`, `321/EI/4794`) tem simultaneamente `vinculado_contrato = true` **e** `saldo > 0`. Os outros `15` créditos com saldo livre (`C26106` R$ 6.370, `C26041` R$ 3.618,87, `C26047` R$ 2.946,46, `C26002` R$ 2.879,96, etc.) são NCs novas ou ainda sem NE emitida contra contrato — por isso `vinculado_contrato = false`!
  - **Na aba Crédito Disponível (`hub-siloms.js:1043-1054`):** hoje `hs.lotMode === "contratos"` mistura `vinculado_contrato` com `pis_contratos` e `acoes_extras`, **e aplica esse filtro ANTES da busca textual `q`**, então se o usuário digitar um código de crédito não listado nos PIs (ex.: `C26106`), ele **desaparece** enquanto o chip `Contratos` estiver ativo!
  - **No modal `+ Novo Empenho` (`cockpit.js:9266-9313`):** `empRenderCreditOptionsHtml()` lista **todos os 16 créditos com saldo** sem separar claramente os vinculados ao contrato selecionado (ou mesma ND/PI) dos demais créditos da UG.
- **Solução arquitetural limpa (Bloco A):**
  1. **Na aba Crédito Disponível (`hub-siloms.js`):**
     - Separar os chips em 3 escopos objetivos com contadores reais: **`Vinculados a contratos (N)`** (`il.vinculado_contrato === true`), **`Compatíveis (PIs/Ações)`** e **`Todos com saldo (16)`**.
     - **Regra de ouro da busca:** quando `q` estiver preenchido (≥ 2 caracteres), buscar em **toda a carteira `hs.lotacao`** (ignorando o filtro de escopo e `lotShowZero`), exibindo badge de contexto (`"Fora do filtro Contratos · Saldo livre"` / `"Zerado"`) quando o resultado vier fora do filtro ativo — assim a busca manual **nunca** esconde um crédito existente!
  2. **No modal de Solicitação de Empenho (`cockpit.js:9266-9313`):**
     - Organizar o dropdown em **3 seções ordenadas**:
       1. *Vinculados a este contrato* (por `contratos_vinculados` ou `v_empenhos_credito_disponivel`, mesmo se zerados ficam visíveis como referência com alerta, e se com saldo ficam no topo);
       2. *Compatíveis por ND/PI do contrato (com saldo livre)*;
       3. *Outros créditos disponíveis na BASM (com saldo livre)* — sempre pesquisáveis + opção de entrada manual `"Usar código <IL>"` preservada no rodapé.

---

### 2.5 Análise crítica da tela de Ofício (`hub-sigadaer.js`)

- **Arquivos/linhas exatas:** [hub-sigadaer.js](file:///Users/dornas/Desktop/Programação/scont-basm/hub-sigadaer.js#L2198-L2372), [hub-sigadaer.js](file:///Users/dornas/Desktop/Programação/scont-basm/hub-sigadaer.js#L2729-L2879), [sigadaer_http.py](file:///Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer_http.py#L362-L430).
- **Problemas observados na tela atual:**
  1. **Sobrecarga vertical acima da dobra (especialmente em 1440×900 e iPhone 390×844):** antes do usuário ler o conteúdo ou agir, a tela empilha 5 blocos pesados na vertical: cabeçalho com 6+ pills → card completo de Análise Inteligente (com seletor de engine, avisos, resumo, bullets, referências) → visualizador de PDF → Action Composer → **grid de 6 metadados brutos** (`NUP`, `OM Origem`, `Autor`, `Data`, `Última ação`, `Último encaminhamento`) → Marcadores → 2 botões de cache/CSV → Lista completa de encaminhamentos → Anexos → Expedições → rodapé read-only.
  2. **Ruído de metadados não decisórios:** `NUP` (do ofício, que não bate com o PAG do contrato), `Autor` (assinante da OM remetente), `Última ação` (string longa técnica), `Marcadores`, `Expedições` e `Exportar CSV` consomem espaço nobre mesmo sem alterar a decisão de gestão contratual.
  3. **Bug de dados visível na tela (Bloco B):** em `RASCUNHOS`/`ACOMPANHAMENTOS`/`EXPEDIDOS`, `om_origem` e `assunto` estão invertidos/vazios por causa de `_parse_doc_rows` posicional!
- **Hierarquia recomendada para decisão de gestão de contratos (Bloco A):**

| Zona da tela | Campos / Ações | Justificativa de decisão |
|---|---|---|
| **1. Cabeçalho Executivo (fixo no topo, 1 bloco enxuto)** | **Tipo + Nº do Ofício** · **OM Origem** · **Assunto** · **Pill de Prazo** (vencido/dias restantes) · **Pill de Prioridade (P0/P1/P2)** · **Chip clicável do Contrato vinculado** (+ vigência/fornecedor) + link **Evento/Rito vinculado** (se houver) + botão `Abrir no SIGADAER ↗` | Responde em <3s: *o que é, de quem veio, de qual contrato trata, qual a urgência e o prazo*. |
| **2. Decisão & Síntese (logo abaixo do topo)** | **Resumo factual (2–3 linhas)** + **Pontos de atenção / Valores / Prazos** + **Documentos referenciados** (clicáveis) + **Ação direta** (`Encaminhar / Despachar / Ciência / Vincular a Rito`) | Concentra o fluxo cognitivo de decisão sem obrigar rolagem até o meio da página. |
| **3. Leitor do Ofício (PDF / Texto)** | Toolbar limpa (`PDF | Texto`, zoom, página, `Baixar PDF`) — carregando automaticamente o texto/PDF em cache quando já extraído | Leitura primária sem competir visualmente com metadados burocráticos. |
| **4. Detalhe Recolhido (`<details>` colapsado por padrão)** | **Metadados & Trâmite Completo:** `NUP`, `Nº SIGAD`, `Autor`, `Data do documento`, `Estado bruto`, `Última ação`, `Marcadores`, histórico integral de `Encaminhamentos (N)`, `Anexos (N)`, `Expedições (N)`, botão `Recarregar encaminhamentos`, `Exportar CSV` e seletor `Gemini / IA Local` (exposto fora do `<details>` apenas se `Sensível = true`) | Preserva 100% da rastreabilidade e auditoria sem poluir a triagem diária. |

---

## 3. Benchmarking Real de Desempenho, Concorrência e Arquitetura-Alvo

Todas as medições abaixo foram executadas **ao vivo no MacBook Air** em 29/12/2026 (SILOMS/SIGADAER via `/usr/local/bin/vpn-intraer`; Zimbra IMAP e Supabase **sem VPN**).

### 3.1 Latência real ponta a ponta (p50 / p95)

| Camada / Operação | Método | N | p50 | p95 | Min–Max | Observação real |
|---|---|---:|---:|---:|---:|---|
| **SILOMS `aqs01093w` (detalhe 1 subprocesso)** | Reverse API HTTP | 5 | **869,9 ms** | **1.390,4 ms** | 818–1.390 ms | `8,5×` mais rápido que Playwright |
| **SILOMS `aqs01093w` (mesmo `doc_id`)** | Playwright Chromium | 2 | **7.410,0 ms** | **7.764,6 ms** | 7.410–7.765 ms | Boot 217–443 ms + render/JS GeneXus ~7,2 s |
| **SILOMS `adicionaretapa` (236 perfis)** | Reverse API HTTP | 5 | **864,6 ms** | **1.922,0 ms** | 519–1.922 ms | Elimina timeout ~18 s do Playwright |
| **SILOMS `aqs01017w` (busca pessoas)** | Reverse API HTTP | 3 | **865,3 ms** | **1.088,8 ms** | 855–1.089 ms | Sub-segundo consistente |
| **SILOMS `aqs01104w` (caixa meus, 146 itens)** | Reverse API HTTP | 5 | **7.163,7 ms** | **9.539,2 ms** | 3.971–9.539 ms | `auth/GET` ~1,8–3,2 s + `POST` ~3,9–5,5 s |
| **SILOMS `ensure_session` (reuso cookie)** | Reverse API HTTP | 1 | **3.840,8 ms** | — | — | Paga cold GET `aqs01104w` a cada subprocesso CLI! |
| **SIGADAER `session_check` (CDP+HTTP)** | HTTP + CDP WS | 1 | **516,0 ms** | — | — | CDP `Network.getCookies` p50 = **5,6 ms** (`n=3`) |
| **SIGADAER `fetch_pendencias` (6 cards)** | HTTP Keep-Alive | 5 | **611,2 ms** | **637,6 ms** | 515–638 ms | Estável abaixo de 650 ms |
| **SIGADAER `probe` Caixa Entrada (15 itens)** | HTTP Keep-Alive | 5 | **637,7 ms** | **766,3 ms** | 620–766 ms | Dentro da meta `<1 s` (sem backoff) |
| **SIGADAER `keepalive_ping`** | HTTP Keep-Alive | 5 | **721,3 ms** | **1.128,5 ms** | 622–1.129 ms | Mantém `JSESSIONID` sem tocar aba |
| **SIGADAER `EXPEDIDOS` (25 itens)** | HTTP Keep-Alive | 3 | **1.101,8 ms** | **1.146,3 ms** | 1.040–1.146 ms | `DOCUMENTOS_DO_SETOR` 25 itens: 2.127 ms |
| **Zimbra IMAP `connect + LOGIN` (sem VPN)** | IMAP4_SSL :993 | 6 | **386,8 ms** | **~420 ms** | — | Ambas as contas (`contratos.basm` e `dornaswod`) |
| **Zimbra IMAP `EXAMINE INBOX` (sem VPN)** | IMAP4_SSL :993 | 6 | **41,5 ms** | **~50 ms** | — | Quase instantâneo |
| **Zimbra IMAP `FETCH 10 RFC822` (sem VPN)** | IMAP4_SSL :993 | 6 | **1.552–1.600 ms** | — | — | ~155 ms/mensagem completa |
| **Zimbra IMAP `IDLE` + `DONE` (sem VPN)** | RFC 2177 | 6 | **< 50 ms** | — | — | Overhead de despertar desprezível |
| **Supabase REST `processes` (`SELECT *`, 160)** | HTTPS REST | 7 | **872,1 ms** | **997,1 ms** | — | **Maior gargalo REST** (`historico_siloms` JSONB) |
| **Supabase REST `siloms_contratos` (`*`, 108)** | HTTPS REST | 7 | **465,3 ms** | **788,5 ms** | — | Pesado por incluir coluna `raw` JSONB |
| **Supabase REST `v_empenhos_credito_disponivel`** | HTTPS REST | 7 | **343,9 ms** | **995,8 ms** | — | 500 linhas com projeção estreita |
| **Supabase REST `sigadaer_docs` (36)** | HTTPS REST | 7 | **352,4 ms** | **763,2 ms** | — | Inclui `raw` e `encaminhamentos` |
| **Supabase REST `siloms_lotacao` (105)** | HTTPS REST | 7 | **312,8 ms** | **743,0 ms** | — | — |
| **Supabase REST `zimbra_messages` (56 estreito)** | HTTPS REST | 7 | **182,5 ms** | **536,0 ms** | — | Sem `body_html` no listado |
| **Supabase REST `cockpit_jobs` / `agent_status`** | HTTPS REST | 7 | **177,6–180,8 ms** | **220–571 ms** | — | — |
| **Supabase Realtime WS `connect`** | WSS Phoenix | 5 | **188,2 ms** | **203,4 ms** | 161–203 ms | Handshake TLS + upgrade |
| **Supabase Realtime `phx_join` (canal)** | WSS Phoenix | 5 | **38,9 ms** | **483,2 ms** | 34–483 ms | — |
| **Supabase Realtime `heartbeat` RTT** | WSS Phoenix | 5 | **36,9 ms** | **40,1 ms** | 33–40 ms | Prova entrega push < 150 ms |

#### Histórico real de produção (`cockpit_jobs`, últimos 200 jobs)
| Job (`plugin:action`) | Status | N | Fila (`queue` p50) | Execução (`run` p50 / p95) | Ponta a ponta (`e2e` p50 / p95) |
|---|---|---:|---:|---:|---:|
| `siloms:validate_pdf` | completed | 12 | **3,15 s** | 3,62 s / 4,23 s | 7,05 s / 15,56 s |
| `siloms:list_docs` | completed | 5 | **0,81 s** | 13,27 s / 13,83 s | 14,24 s / 17,84 s |
| `siloms:create_subprocess` | completed | 1 | **0,82 s** | 35,19 s | 36,01 s |
| `siloms:run` | completed | 2 | **0,31 s** | 48,44 s / 66,72 s | 53,94 s / 67,03 s |
| `siloms:run` | failed | 8 | **1,99 s** | 44,20 s / 604,30 s | 46,19 s / 605,52 s |
| `siloms:lookup_subelemento` | failed/ok | 14 | **1,59–2,95 s** | 1,11–1,48 s | 3,07–4,43 s |

---

### 3.2 Resultados reais de concorrência (2+ sessões simultâneas) e gargalos/locks identificados

| Cenário concorrente medido | Resultado real | Gargalo / Risco comprovado |
|---|---|---|
| **SILOMS `aqs01093w` (2 / 4 / 6 threads no mesmo `JSESSIONID`)** | 2 thr: wall **748 ms** (p50 648 ms, 0 err) · 4 thr: wall **826 ms** (p50 787 ms, 0 err) · 6 thr: wall **2.013 ms** (p50 **1.483 ms**, 0 err) | **Sweet spot = 4 threads** (`3,8×` speedup linear). Acima de 4 threads há saturação de VPN/Tomcat (`2,3×` pior por chamada). |
| **SILOMS `aqs01104w` (2 chamadas simultâneas com filtros distintos no mesmo `JSESSIONID`)** | `meus_A`: esperava `146`, **retornou só `50`** (`5,76 s`) · `unidade_A`: esperava `537`, **retornou só `50`** (`10,16 s`) · wall **10,16 s** | **CORRUPÇÃO DE SESSÃO COMPROVADA!** O servlet GeneXus `aqs01104w` grava `vQTD_REGISTROS` e filtros **mutáveis no `HttpSession` do Tomcat (`JSESSIONID`)**. Concorrer 2 buscas na caixa sobre o mesmo `JSESSIONID` trunca silenciosamente até **90% dos registros**! Exige `threading.Lock()` exclusivo para `aqs01104w` (mantendo `aqs01093w` paralelo em 4 threads). |
| **SIGADAER `fetch_pendencias` (2 / 4 threads)** | 2 thr: wall **1.101 ms** (p50 546 ms, p95 1.101 ms) · 4 thr: wall **3.359 ms** (p50 **2.799 ms**, p95 3.359 ms) | **`_JSF_SEMAPHORE(1)` + pacing 250 ms** serializa tudo (`4,6×` mais lento na 4ª sessão). Necessário para proteger ViewState LRU do JSF, mas exige **coalescing/cache curto (TTL 5–10s)** para leituras idênticas de múltiplos usuários. |
| **Zimbra IMAP (2 conexões simultâneas / conta)** | `contratos.basm`: wall **2.011 ms** (p50 1.738 ms, 0 err) · `dornaswod`: wall **1.106 ms** (p50 1.051 ms, 0 err) | Escala bem sem lock (suporta IDLE persistente + sync sob demanda em paralelo). |
| **Supabase REST (2 / 4 usuários hidratando o Hub inteiro simultaneamente)** | 2 usuários: wall **1.155 ms** (p50/usuário **1.135 ms**) · 4 usuários: wall **1.258 ms** (p50/usuário **1.206 ms**) | Quase linear (+6,3% de 2→4 usuários). O custo dominante é trafegar JSONBs (`historico_siloms`, `raw`) nas listagens iniciais. |
| **`agent.py` (arquitetura atual de filas e pools)** | `queue_p50 = 1,59–3,15 s` + **90 queries REST/min em idle** + spawn de subprocesso Python frio por ação + `fast_pool(4)` disputado por 4 pollers de background + `browser_pool(1)` segurando `audit_portarias` e `lookup_subelemento` | 4 intermediários/saltos elimináveis diretamente (ver 3.3). |

---

### 3.3 Arquitetura mais direta possível (menos saltos UI ↔ Supabase ↔ Agente/Reverse API)

#### Intermediários elimináveis comprovados pelas medições
1. **Eliminar polling de 2 s em `cockpit_jobs` no `agent.py`** → substituir por **assinatura Realtime WebSocket** em `cockpit_jobs` (RTT medido **36,9 ms**, com fallback safety-poll a cada 30 s e `expire_stale_jobs()` a cada 60 s em vez de 2 s). **Ganho:** fila cai de `1,6–3,2 s` para `< 150 ms` e tráfego ocioso cai de `90` para `~3` req/min.
2. **Eliminar cold-start de subprocesso `python3 siloms_cli.py`** nas leituras HTTP de `plugins/siloms.py` → instanciar um **`SilomsHttpClient` persistente em memória** dentro do processo do `scont-agent` (com Keep-Alive + `aqs01104w_lock` + pool dedicado de 4 threads para `aqs01093w`). **Ganho:** elimina ~2–3,5 s de boot + `ensure_session` repetido a cada sync/consulta.
3. **Eliminar contenção de background no `fast_pool` e ações leves presas no `browser_pool`** → separar **`bg_poll_pool(3)`** (exclusivo para fast_poll SILOMS, probe SIGADAER e Zimbra) de **`interactive_pool(6)`** (comandos de usuários + `audit_portarias`, `lookup_subelemento`, `vpn_connect`/`vpn_disconnect`) e manter `browser_pool(1)` apenas para mutações Playwright inevitáveis (e migrar consultas/mutações simples via `reverse-api-engineer` local Ollama).
4. **Eliminar payload morto na hidratação inicial do Hub** → trocar `SELECT *` em `processes`, `siloms_contratos` e `sigadaer_docs` por projeção estreita na carga inicial (carregando `historico_siloms`, `raw` e `body_html` sob demanda ao abrir o detalhe) + coalescing/dedupe de jobs idênticos (`sync`/`pendencias`) no agente quando 2+ usuários clicarem "Atualizar" juntos.

```mermaid
flowchart LR
  UI["Hub PWA (iPhone / MBA / iMac 5K)"]
  SB["Supabase (Postgres narrow + Realtime WSS 37ms)"]
  AG["scont-agent (Realtime listener + Interactive Pool 6 / BG Pool 3 / Browser Pool 1)"]
  HTTP["Clientes Persistentes em Processo (SilomsHttpClient + aqs01104w_lock | SigadaerHttpClient + TTL cache | Zimbra IMAP IDLE)"]
  PW["Playwright (somente mutações GeneXus/#gxp0_ifrm)"]

  UI <-->|"REST narrow + WSS <150ms"| SB
  SB <-->|"WSS cockpit_jobs <150ms (0 poll 2s)"| AG
  AG --> HTTP
  AG --> PW
  HTTP -->|"Batch upsert deltas + meta.progress"| SB
```

---

## 4. Plano de Execução v69 — 3 Blocos Independentes

> Cada bloco abaixo pode ser executado, testado e entregue de forma independente, respeitando rigorosamente as regras dos `AGENTS.md` (runtime fixo na raiz, `CACHE_NAME` em `sw.js` sincronizado com `?v=69` em `index.html`, nomenclatura **Subseção de Contratos**, `--dry-run` obrigatório antes de `--execute`, e zero vazamento de credenciais/dados reais).

---

### BLOCO A — Front-end (`scont-basm`, shell v68 → v69)

**Objetivo:** corrigir os 5 bugs/atritos de UX diagnosticados, entregar telemetria real por etapa, controle de VPN no Hub, filtro inteligente de Crédito Disponível, tela de Ofício orientada à decisão e painel 360° de vínculos + auto-tick/sugestão nos 3 Ritos.

| Entrega | O que implementar | Arquivos exatos a alterar |
|---|---|---|
| **A1. Correção definitiva do filtro "Externo"** | Unificar `isExternoProcess(p)` (`p.coluna === 'externo' \|\| p.cjuStatus === 'enviado_cju'`); **ocultar o botão/tile `Externos` quando `counts[2] === 0`** (reaparecendo automaticamente se houver item externo ou enviado à CJU), ajustar o `segmented-thumb` para 2 ou 3 abas e remover clamp silencioso para coluna 1 em `jumpToColumn()`. | `/Users/dornas/Desktop/Programação/scont-basm/index.html` |
| **A2. Telemetria real de progresso na Cabine** | Expandir `getMissionModel()` para `(plugin, action)` de `siloms`, `sigadaer`, `zimbra`, `system` consumindo `meta.progress` em tempo real; suportar barra multi-fonte paralela em `verify_all` (exibindo status individual de SIGADAER, SILOMS e Zimbra sem texto fixo e sem curva fake de tempo). | `/Users/dornas/Desktop/Programação/scont-basm/cockpit.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.css` |
| **A3. Controle real de VPN Intraer no Hub** | Adicionar tile/botão **"Conectar / Desconectar VPN Intraer"** + toggle **"Ping ao vivo INTRAER (Plantão)"** em `renderStationSheet()` (quando `st.isMacBook === true`, restrito ao Gestor) com feedback de estado e contador de auto-desconexão via Realtime (`cockpit_agent_status`). | `/Users/dornas/Desktop/Programação/scont-basm/cockpit.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.css` |
| **A4. Crédito Disponível vinculado + busca sem perda** | Em `hub-siloms.js`: separar chips `Vinculados a contratos`, `Compatíveis (PIs/Ações)` e `Todos com saldo`; quando houver busca textual `q`, pesquisar na carteira completa exibindo selo de contexto fora do filtro. Em `cockpit.js`: agrupar dropdown de Crédito do modal de Empenho em *Vinculados ao contrato → Compatíveis (ND/PI) → Outros disponíveis + entrada manual*. | `/Users/dornas/Desktop/Programação/scont-basm/hub-siloms.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.css` |
| **A5. Redesenho da tela de Ofício orientada à decisão** | Reorganizar `renderSelectedDetailInnerHTML()` em `hub-sigadaer.js`: cabeçalho executivo enxuto (Tipo/Nº, OM, Assunto, Prazo, Prioridade, Contrato + Rito) → Síntese IA + Ação direta → Leitor PDF/Texto → bloco `<details>` recolhido com `NUP`, `Autor`, `Data`, `Última ação`, `Marcadores`, `Encaminhamentos`, `Anexos`, `Expedições` e `Exportar CSV`. | `/Users/dornas/Desktop/Programação/scont-basm/hub-sigadaer.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.css` |
| **A6. Linha do tempo 360° e badges de auto-tick/sugestão nos Ritos** | Exibir em `hub-eventos.js` (e ficha de contrato em `hub-siloms.js`) os vínculos determinísticos (`hub_entity_links`: SIGADAER ↔ Subprocesso ↔ Zimbra ↔ Contrato), separar visualmente etapas marcadas **Auto (verificado)** de **Sugestões para confirmar (1 clique)** e manter conferência humana nas etapas manuais; respeitar RLS (e-mails pessoais visíveis só ao Gestor). | `/Users/dornas/Desktop/Programação/scont-basm/hub-eventos.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/hub-siloms.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/hub-zimbra.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.css` |
| **A7. Bump de shell v69 e validação** | Atualizar `CACHE_NAME` para `v69` em `sw.js`, query `?v=69` em `index.html`, atualizar `map/contexto-evolucao-hub.md` e rodar `./_tools/validar` + `node --check *.js`. | `/Users/dornas/Desktop/Programação/scont-basm/sw.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/index.html`<br>`/Users/dornas/Desktop/Programação/scont-basm/map/contexto-evolucao-hub.md` |

---

### BLOCO B — Backend / CLI (`siloms-cli` + `scont-agent` + SQL Supabase)

**Objetivo:** corrigir bugs reais de coleta/sessão (`_parse_doc_rows`, colisão `aqs01104w`, `Sent`/`body_html` Zimbra), entregar VPN acionável pelo Hub, telemetria real `meta.progress`, motor de correlação + auto-tick seguro dos 3 ritos, e arquitetura sem polling de 2 s.

| Entrega | O que implementar | Arquivos exatos a alterar |
|---|---|---|
| **B1. Correção de `_parse_doc_rows` no SIGADAER (todas as caixas)** | Mapear colunas dinamicamente via `_extract_thead_headers()` em vez de índices fixos da `CAIXA_ENTRADA`, corrigindo o deslocamento de `assunto`/`om_origem`/`tipo`/`nup` em `EXPEDIDOS`, `DOCUMENTOS_DO_SETOR`, `ACOMPANHAMENTOS` e `RASCUNHOS`. Incluir `EXPEDIDOS` no sync periódico para alimentar a etapa `oficio_sigadaer` dos ritos. | `/Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer_http.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer.py` |
| **B2. Lock de sessão `aqs01104w` + cap de 4 threads em `aqs01093w`** | Proteger `SilomsHttpClient.fetch_caixa()` com `threading.Lock()` (evitando a corrupção comprovada de `vQTD_REGISTROS` no `JSESSIONID` que truncou 146→50 e 537→50 itens!) e travar `fetch_details_parallel` em `max_workers=4` (ponto ótimo medido: 826 ms / 4 itens, 0 erros). | `/Users/dornas/Desktop/Programação/siloms-cli/siloms_http.py` |
| **B3. Zimbra `Sent` + backfill `body_html` + captura de `Subprocesso`/`26M`/`NE`** | Adicionar sincronização incremental somente-leitura da pasta `Sent` (com flag `direction='outbound'` e RLS preservada) + rotina única de backfill de `body_html` nas 56 mensagens já salvas + enriquecer `detected_refs` com `subprocesso_ids`, `solicitacoes_26sme`, `nes`, `oficios` e `contratos_canonicos`. | `/Users/dornas/Desktop/Programação/scont-agent/zimbra/sync.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/zimbra/parser.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/zimbra.py` |
| **B4. Ações de VPN no agente + auto-connect/auto-disconnect ocioso** | Implementar `stop_intraer_vpn()` (espera ativa até `DESCONECTADA`) e watchdog de ociosidade (`INTRAER_VPN_IDLE_DISCONNECT_SECONDS=300`, default 5 min sem jobs `.intraer` quando fora do modo Plantão) em `intraer_vpn.py` + `agent.py`; garantir auto-connect transparente em toda ação interativa SILOMS/SIGADAER no MacBook; adicionar `vpn_connect`, `vpn_disconnect`, `vpn_status` e `vpn_set_mode` em `handle_system_job()` + `FAST_PARALLEL_ACTIONS` com heartbeat imediato. | `/Users/dornas/Desktop/Programação/scont-agent/intraer_vpn.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/agent.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/config.py` |
| **B5. Telemetria real por etapa (`meta.progress`)** | Emitir `log_fn(..., meta={"progress": {...}})` nas etapas reais de `plugins/siloms.py`, `plugins/sigadaer.py` e `plugins/zimbra.py` (incluindo contagem `cur/tot`, caixa/host ativo e latência de cada etapa). | `/Users/dornas/Desktop/Programação/scont-agent/plugins/siloms.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/zimbra.py` |
| **B6. Integração MCP Compras Contratos (`opedrosoares/MCP_Compras`) + Motor de correlação 360° + auto-tick dos 3 Ritos** | 1) Integrar `compras_mcp` (MIT, `https://gitlab.com/opedrosoares/MCP_Compras`, rodando localmente sem VPN) via `plugins/compras_gov.py` consultando BASM (`codigoOrgao=52111`, `codigoUnidadeGestora=120643`) em **Dados Abertos** (`/modulo-contratos/1_consultarContratos`, validado ao vivo em `187 ms`, trazendo `processo`, `valorGlobal`, `valorAcumulado`, `dataVigenciaFinal`, `numeroControlePncpContrato`), **PNCP** (`/v1/orgaos/00394429000100/contratos/{ano}/{seq}/termos` para aditivos/apostilamentos publicados) e **Comprasnet Contratos** (`/api/contrato/{id}/historico`, `/publicacoes` DOU, `/faturas`, `/responsaveis` com fallback limpo quando upstream retornar 404). 2) Criar migration SQL (`hub_entity_links` + `rite_evidence_suggestions` + cache `compras_gov_contratos`, com RLS respeitando `is_personal_only` e publicação `supabase_realtime`) e `correlation_engine.py` aplicando **AUTO** inclusive em `atualizar_contratosgov`, `publicar_pncp` e `publicar_dou` + travas anti-restituição/anti-minuta. | `/Users/dornas/Desktop/Programação/scont-agent/sql/18_entity_links_and_rite_evidence.sql` *(novo)*<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/compras_gov.py` *(novo)*<br>`/Users/dornas/Desktop/Programação/scont-agent/correlation_engine.py` *(novo)*<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/__init__.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/siloms.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/zimbra.py` |
| **B7. Eliminação de polling 2 s + pools segregados + cliente SILOMS persistente** | Adicionar listener Realtime WebSocket em `cockpit_jobs` (wakeup imediato < 150 ms, safety-poll 30 s, `expire_stale_jobs` 60 s); separar `bg_poll_pool(3)` de `interactive_pool(6)`; mover `sigadaer:audit_portarias` e `siloms:lookup_subelemento` para `FAST_PARALLEL_ACTIONS`; manter `SilomsHttpClient` em processo em `plugins/siloms.py` para `sync_fast`/`list_docs`/`profiles`/`search_people` (eliminando spawn Python frio); adicionar coalescing + TTL 8 s para leituras concorrentes SIGADAER. | `/Users/dornas/Desktop/Programação/scont-agent/agent.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/db.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/siloms.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer_http.py` |

---

### BLOCO C — Busca Unificada + Otimização Reverse API + Validação Real (iPhone Safari e Multiusuário)

**Objetivo:** transformar o `Cmd+K` em busca instantânea 360° (desktop + mobile), cortar a latência de carga inicial e das últimas rotas lentas em Playwright, e comprovar os SLOs em dispositivos reais e concorrência real.

| Entrega | O que implementar | Arquivos exatos a alterar |
|---|---|---|
| **C1. Busca Unificada 360° (`Cmd+K` + botão mobile)** | Corrigir bug real `r.razao_social` → `r.fornecedor` em `filteredCmds()`; adicionar botão de lupa na barra superior mobile (acessível no iPhone Safari sem teclado físico); ampliar índice em memória + consulta remota debounce (200 ms) via RPC SQL `hub_unified_search(q)` respeitando RLS (`is_personal_only`), cobrindo: **Subprocessos**, **Contratos**, **Empenhos (`26S`/`26M`/`26E`/`2026NE`)**, **Crédito Disponível (`C26xxx`)**, **SIGADAER (`numero`, `nup`, `assunto`, `om_origem`, `EXPEDIDOS`)**, **Zimbra (`subject`, `from`, `detected_refs`, `body_snippet`)** e **Eventos/Ritos**, abrindo exatamente o item selecionado. | `/Users/dornas/Desktop/Programação/scont-basm/cockpit.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/index.html`<br>`/Users/dornas/Desktop/Programação/scont-basm/cockpit.css`<br>`/Users/dornas/Desktop/Programação/scont-agent/sql/19_unified_search_rpc.sql` *(novo)* |
| **C2. Projeção estreita no carregamento inicial do Hub** | Remover `SELECT *` de `processes` (tirar `historico_siloms` da listagem, reduzindo p50 de `872 ms` para `< 250 ms`), `siloms_contratos` (tirar `raw`) e `sigadaer_docs` (tirar `raw` e carregar detalhe completo on-click), com carregamento lazy + cache SWR em memória (`< 150 ms` na troca de abas). | `/Users/dornas/Desktop/Programação/scont-basm/index.html`<br>`/Users/dornas/Desktop/Programação/scont-basm/hub-siloms.js`<br>`/Users/dornas/Desktop/Programação/scont-basm/hub-sigadaer.js` |
| **C3. Otimização Reverse API (Playwright → HTTP puro seguro)** | 1) Migrar `siloms:list_docs` (hoje 13,3 s Playwright → **0,87 s** HTTP via `aqs01093w` já existente!) e `siloms:lookup_subelemento` para HTTP puro. 2) Avaliar captura HAR manual + `reverse-api-engineer --isolated` **estritamente com Ollama local (`127.0.0.1:11434`)** e `purge` imediato para `aqs05019wse` (pré-validação de empenho) e `sigadaer:forward`/`batch_action`, mantendo sempre `--dry-run` obrigatório antes de `--execute`. | `/Users/dornas/Desktop/Programação/siloms-cli/siloms_http.py`<br>`/Users/dornas/Desktop/Programação/siloms-cli/siloms_cli.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/siloms.py`<br>`/Users/dornas/Desktop/Programação/scont-agent/plugins/sigadaer_writer.py` |
| **C4. Atualização da estação + validação real multiusuário & iPhone Safari** | 1) Atualizar e reiniciar daemon `scont-agent` nas estações (saindo de `4612764` → v69) e conferir heartbeat/versão CLI. 2) Executar bateria de validação real: **iPhone Safari real (390×844)** (barra inferior sem cobrir último item, zero zoom iOS `16px`, botão lupa Busca Unificada, tela de Ofício colapsável, filtro Externos sem fantasma, reconexão pós-bloqueio `< 2 s`), **MacBook Air (1440×900)** e **iMac 5K (2560×1440)** nos 3 modos (`auto`/`focused`/`wide`). 3) Teste multiusuário real: 2+ sessões autenticadas simultâneas (Gestor + Auxiliar) lendo, buscando e disparando ações concorrentes, verificando `0` vazamentos de e-mail pessoal (RLS), `0` truncamentos em `aqs01104w` e novos p50/p95 documentados. | `/Users/dornas/Desktop/Programação/scont-basm/map/contexto-evolucao-hub.md`<br>`/Users/dornas/Desktop/Programação/scont-basm/HANDOFF_CODEX.md` *(local, não commitar)* |

---

## 5. Decisões Aprovadas (Travadas em 29/12/2026)

1. **Auto-tick nos Ritos (`hub-eventos.js` + Bloco B6):** **APROVADO com `MCP_Compras` (`https://gitlab.com/opedrosoares/MCP_Compras`)** — `atualizar_contratosgov`, `publicar_pncp` e `publicar_dou` promovidos para **AUTO** via APIs públicas do governo (sem VPN, BASM validada ao vivo como `codigoOrgao=52111` / `UASG=120643` em `187 ms` + PNCP `/v1/orgaos/00394429000100/contratos/{ano}/{seq}/termos` + Comprasnet Contratos `/publicacoes`/`/historico` com fallback para anexo DOU).
2. **Sincronização da pasta `Sent` no Zimbra (Bloco B3):** **APROVADO** — leitura incremental somente-leitura nas 2 contas (`contratos.basm` para a Subseção; `dornaswod` restrita ao Gestor via RLS).
3. **Filtro "Externos" quando `0` (Bloco A1):** **APROVADO — ocultar botão/tile quando vazio** (reaparecendo automaticamente assim que houver item externo ou enviado à CJU).
4. **VPN Intraer no Hub (Blocos A3 + B4):** **APROVADO — auto-conectar quando precisar + auto-desconectar quando ocioso (5 min)**, com toggle opcional **"Ping ao vivo INTRAER (Plantão)"** para manter a VPN conectada no MacBook caso o iMac da BASM esteja offline e o usuário deseje ping imediato de SILOMS/SIGADAER (Zimbra e MCP Compras pingam 24/7 sem VPN).
5. **Ordem de execução:** **APROVADA** — **Bloco B + Bloco A em paralelo**, seguidos pelo **Bloco C** (Busca Unificada + Reverse API + validação real no iPhone Safari e multiusuário).
