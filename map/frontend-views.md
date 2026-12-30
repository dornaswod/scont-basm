# Estrutura de Views e Front-end (`scont-basm`)

## Navegação principal e módulos (Sidebar reorganizada pós-v2)
A barra lateral no desktop (`#scont-tabbar`, recolhida em `70px` e expansível por hover ou fixação via `#sidebar-toggle-btn`, com transição sóbria `cubic-bezier(0.2, 0, 0, 1)` de `200ms` sem overshoot) e a barra inferior no mobile (`<= 1023px`, com `.racs-tab-btn` oculta para evitar quebra de rótulos) organizam as views definidas por `TAB_ORDER` / `DESKTOP_TAB_TITLES` em `index.html` e `SIDEBAR_GROUPS` / `SIDEBAR_TOOLTIPS` em `motion.js`:

| Grupo | Ordem | `data-tab` | Rótulo | Origem | Função |
|---|---|---|---|---|---|
| **Operação** | 1 | `overview` | Visão Geral | `index.html` | Central de Decisão do Gestor, atalho executivo RACS, KPIs, alertas, fila do dia e movimentações |
| **Operação** | 2 | `siloms_hub` | Contratos | `hub-siloms.js` | 3 subabas enxutas (`Contratos` com Dossiê 360° e encerramento em 5 etapas, `Financeiro` unificado, `Ritos & Diligências`) |
| **Operação** | 3 | `racs_hub` | RACS | `hub-racs.js` | Snapshot semanal, Assistente de Preparação, Mesa de Conferência (`dry_run` + RPC), download do último PPTX gerado e Histórico |
| **Sistemas** | 4 | `kanban` | SILOMS | `index.html` | Colunas Na SCONT, Na BASM, Externos, despacho direto com janela de Desfazer e bloco colapsável Radar Pré-Contratual |
| **Sistemas** | 5 | `sigadaer_hub` | SIGADAER | `hub-sigadaer.js` | Caixa de entrada, síntese + ação direta, leitor PDF/Texto, detalhes colapsáveis e acionamento do login SIGADAER embutido |
| **Sistemas** | 6 | `zimbra_hub` | Zimbra | `hub-zimbra.js` | Leitura segura HTML/texto com preservação de `<ol>`, saudação militar (Posto + Nome de Guerra), compositor com drag & drop e `Ajustar com IA` |
| **Ferramentas** | 7 | `pdf` | PAG · PDF | `index.html` | Shell embutido do editor de PDFs do PAG |
| **Ferramentas** | 8 | `cockpit` | Cabine | `cockpit.js` | Estação, preferências, caixa de conferência dinâmica, fila persistente e acompanhamento de onda multiusuário |

A antiga aba exclusiva **Movimentações** foi suprimida. Chamadas legadas `switchTab('movements')` redirecionam para `overview` com a seção de movimentações expandida.

## Movimentações integradas e resumo absoluto de "Novo despacho"
- **Visão Geral (`#overview-movements-card`):** exibe as 4 movimentações mais recentes em formato enxuto e o botão **Ver todas as movimentações**, que expande inline a lista completa com busca e filtros (`Todas`, `Trâmites`, `Retornos`, `CJU / Alertas`) sem trocar de aba.
- **Parser (`parseMovementDispatch`) e renderizador (`renderMovementCardHTML`) em `index.html`:**
  - Mostra identificação curta única do processo (título curto e número `#doc`).
  - Remove prefixos redundantes (`Novo despacho em...`, repetições do número e repetições do título no corpo) e travessões duplos.
  - Exibe diretamente **quem mandou** (setor ou remetente) e **o trecho útil do despacho**.

## Bolinha dinâmica de prioridade e catalogação discreta
- **Cards (Quadro e Prioridade do dia):** exibem a bolinha dinâmica `.card-prio-dot` (`normal` cinza, `alta` âmbar, `urgente` vermelho). Para gestores, o clique cicla imediatamente o nível (`cycleProcessPriority`) com atualização otimista e persistência em `processes.prioridade_gestor` no Supabase.
- **Cabeçalho da gaveta de detalhes (`renderDetailSheet`):**
  - `.sheet-prio-trigger`: bolinha dinâmica com micro-popover compacto para definir `Normal`, `Alta` ou `Urgente` e motivo opcional.
  - `.sheet-cat-trigger`: pílula discreta ao lado para catalogação do **Tipo de demanda** (`updateProcessCategory`) via micro-popover, removendo o bloco antigo de prioridade do menu `...`.

## Botão `+ Novo` no cabeçalho e Modal de Empenho Simplificado
- `#hub-new-subproc-btn` exibe **+ Novo** e aciona `#hub-new-menu` (`window.SCONT_NEW_MENU`), posicionado fora do `backdrop-filter` do cabeçalho (`position: fixed`, ancorado com margem segura de viewport):
  - **Subprocesso:** abre o fluxo `window.SCONT_NEW_SUBPROCESS.open()` com o campo **Responsável (Unidade do ePAG)** em combobox de busca inteligente com `flipping chevron` (`.mo-chev`), pré-selecionado com `1T Int Dornas` (`3770023927` / `DORNAS`), atalhos rápidos da equipe (`1T Int Dornas`, `Sgt Pompeo`, `Sgt Aguiar`) e pesquisa por nome/nome de guerra no catálogo de pessoas do SILOMS (`siloms_people` + busca sob demanda `search_people`), sem exigir código numérico manual.
  - **Empenho:** abre a gaveta `#empenho-backdrop` (`window.SCONT_NEW_EMPENHO.open()`) com layout simplificado (sem caixas aninhadas, divisores sutis, faixa compacta `.emp-meta-strip` para NE/ID/IL/PI/PTRES e nota única `.emp-inline-note` para crédito zerado), alternância entre **Empenho**, **Reforço** e **Anulação** (`ease-out resize`), seletor pesquisável dos contratos com `.mo-chev`, pré-preenchimento inteligente mantendo **Valor** em branco com foco automático, validação semântica ampliada de subelemento (`empEvaluateSubelementoCompatibility`, incluindo obras/reforma/engenharia como `91 - OBRAS EM ANDAMENTO`), acompanhamento via `reasoning scroll` (`ScontMotion.reasoningMount`) e conferência em `--dry-run`.

## Aba Contratos (SILOMS-First, 3 Subabas, Dossiê 360° e Encerramento em 5 Etapas)
- Consome exclusivamente contratos consolidados do **SILOMS** e views 360° no Supabase (`v_contrato_financeiro_360`, `v_empenho_pipeline_pendente`, `v_empenhos_credito_disponivel`).
- Organizada em **3 subabas** (`Contratos`, `Financeiro` com lentes Empenhos / Liquidação / Créditos & Lotação, e `Ritos & Diligências`).
- **Vigência real e 5 etapas de encerramento:** `getContractVigenciaInfo` calcula dias corridos por `data_final` (usando `prazo_vigencia_dias` apenas como fallback para nunca exibir `"Vence hoje"` em contrato vencido), exibe `"Vencido há X dias"` (ou meses e dias acima de 60 dias) e `evaluateContractClosureStage` aponta a etapa pendente entre as 5 etapas do encerramento contratual.
- Toolbar da aba Contratos (`#sh-ctt-tipo-dd`) inclui filtro dropdown **Tipo de contrato** com `.mo-chev` (`ScontMotion.menuOpen`/`menuClose`), contendo os 11 tipos oficiais da CCO e integrado à busca textual e aos filtros de status.
- O painel de detalhe apresenta o **Dossiê 360°** em seções colapsáveis (`ScontMotion.flipAccordion`), vínculo estrito de **Subprocessos em Tramitação** apenas quando o PAG normalizado coincide exatamente, e renderização completa da **Comissão de Fiscalização** vinda do SILOMS (`AQS08014W`).
- **Consulta de Contratos por Militar:** clicar no card do militar expande o próprio card no lugar (`ScontMotion.flipAccordion` + `ease-out resize` + `.mo-chev`).
- **Crédito Disponível (`N`):** exibe no indicador da subaba somente a contagem filtrada pelo recorte ativo e destaca saldo livre positivo em verde discreto.

## Cabine, Fluxo Único SILOMS + Desfazer e Banner Atualizar Hub
- **Cabine (`cockpit.js`):**
  - Aba e painel legados **E-mail Fiscal** foram removidos; permanecem `Anexos`, `Encaminhar`, `Devolver` e `Arquivar`.
  - **Seleção unificada (`cs.selectedItem = { kind: "alert" | "ready", jobId, id }`):** clicar em qualquer item de *Prontos para encaminhar* (`[data-open-ready]`, fora do checkbox) abre imediatamente o detalhe completo à direita (`renderReadyDetail`) com destaque `.is-selected` e botão individual **Encaminhar este** (`[data-ck-approve-one]`).
  - **Fila persistente (`preserveRemainingQueue`):** após aprovar 1 item ou subconjunto, recria/preserva os itens restantes (ex.: `19` de `20`) em `PRONTOS PARA ENCAMINHAR`.
  - **Atalhos (`⌘`):** botão `[data-ck-act="cmd"]` abre a paleta de comandos `#ck-cmd-backdrop` sem conflito com o listener global de click-outside.
  - **Fluxo único no SILOMS + Desfazer (`enqueueDirectDispatch`):** encaminhamento direto no SILOMS com janela de **Desfazer** de 6s no `.scont-toast-stack` e opção **Cancelar envio** após enfileirar, registrando apenas o resultado na Cabine.
- **Banner Atualizar Hub e Onda Multiusuário (`renderBanner`, `renderWaveSheet`, `cancelWaveJobs`):**
  - Botão **Detalhes** (`[data-open-wave]` / `[data-open-job]`) abre o modal de acompanhamento em desktop e mobile.
  - Botão **Interromper** (`[data-ck-cancel-wave]` / `#ck-wave-stop-btn`) cancela exclusivamente os jobs ativos pertencentes ao usuário/onda da sessão atual (`getCancellableWaveJobs`), preservando atualizações de outros integrantes da Subseção de Contratos.
- **Mensagens de erro amigáveis (`diagnoseError`):** traduz erros de allowlist, plugin/ação desconhecida (como `vpn_set_mode` ou `racs` em estação antiga), conexão e credenciais sem vazar listas internas no texto principal, mantendo detalhes técnicos no bloco expansível com botão *Copiar erro técnico*.

## Login SIGADAER Embutido por Usuário e Estação
- **Modal embutido (`openSigadaerAuthModal` / `#sg-auth-backdrop`):** formulário sobreposto direto no Hub (`#sg-auth-form`) acionado pelo banner do SIGADAER, menus, diagnósticos, paleta de comandos e *Estação e Preferências* (`Renovar SIGADAER` ao lado de `Renovar SILOMS`).
- Envia `plugin: "sigadaer"`, `action: "auth"` com `auth_mode: "credentials"` e `user_id` explícito do usuário Supabase atual; limpa a senha da tela imediatamente após o envio, acompanha a confirmação em tempo real e exibe confirmação nominal com Posto/Grad e Nome de Guerra.
- **Toggle Ping ao vivo INTRAER SILOMS (`vpn_set_mode`):** aplica atualização otimista sem flicker, sincroniza com a resposta do `scont-agent` e faz rollback apenas em falha real.

## Zimbra (`hub-zimbra.js`)
- **Listas numeradas (`sanitizeEmailHtml`):** preserva `start` e `value` em `<ol>`/`<li>` e continua a contagem entre blocos `<ol>` adjacentes quebrados pelo Zimbra, com CSS `counter-reset: none` no `srcdoc` do leitor.
- **Tratamento militar (`extractMilitaryAddressee` / `applyMilitaryGreeting`):** cruza `From`, e-mail `@fab.mil.br`, assinatura e diretório para saudar sempre por **Posto/Graduação + Nome de Guerra** (nunca o primeiro nome), reforçado nas instruções enviadas a `cockpit-ai`.
- **Ajustar com IA (`extractAiTextPayload` + `sanitizeAiEmailText`):** trata `Blob`, `Response` e strings JSON com segurança (impedindo `[native code]` ou `function ...`), preserva saudação em linha própria e mantém o texto original em caso de falha.
- **Drag and drop de anexos:** eventos globais no card `#zm-composer-card` exibem zona de soltura (*"Solte aqui para anexar"*) e reutilizam `handleComposerFileSelect`.

## Coordenador de Overlays, Competência SCONT (4 Buckets) e RACS
- **Coordenador único (`window.SCONT_OVERLAYS`):** centraliza `Escape` em capture phase respeitando a escala documentada de `z-index`, fecha sheets antes de abrir a busca global (`Cmd+K`), mantém `#hub-notif-backdrop` restrito ao mobile (`<= 640px`, abaixo do cabeçalho via `top: var(--ck-header-h)`) e limpa portais/locks (`sg-modal-lock`) ao trocar de aba.
- **Competência SCONT (`window.SCONT_TEAM_INTEL.classifyScontScope`):** classifica subprocessos em 4 buckets (`na_caixa`, `acompanhamento`, `radar_pre_contrato` e `fora_escopo`). Empenhos/Conferências de NE (`SLC 2 - Conferência de Nota de Empenho` de ARP/PR como `#898882`) só entram no Hub com vínculo objetivo com a Subseção de Contratos (CCO/SCONT no setor/fluxo/histórico, número de contrato ou PAG coincidente). Processos pré-contratuais fora da Subseção de Contratos não geram alertas nem entram nos KPIs, aparecendo apenas no bloco recolhido *"A chegar · Radar Pré-Contratual"* no Quadro.
- **RACS (`window.SCONT_RACS_HUB`):** gera prévia (`racs_prepare` em `dry_run`), edita providências e exceções (`racs_excecoes`), exibe status real da atualização, data/hora da última geração e falhas recentes sanitizadas, confirma geração via RPC `racs_approve_and_enqueue_generate` e força download do novo PPTX gerado (`Content-Disposition: attachment`). Possui ramo dedicado em `diagnoseError` para nunca exibir mensagens do SILOMS.

## Supabase Realtime e Fluxo ao Vivo
- `startScontRealtime` em `cockpit.js` assina `movements`, `processes`, `cockpit_inbox`, `siloms_subprocess_docs` e `settings`, disparando `window.ScontMotion.pushBanner`, `window.ScontMotion.popBadge` e atualizando as views em tela sem recarregar a página.

## Layout mobile (375px a 430px) e notificações
- **Cabeçalho compacto (`<= 600px`):** usa rótulo compacto `SCONT` (mantendo `aria-label="Subseção de Contratos"`), brasão de `34px`, botões compactos e avatar circular sem texto de nome no botão de perfil.
- **Central de Notificações (`#hub-notif-popover` + `#hub-notif-backdrop`):** montada fora de `.top-header`; usa `e.composedPath()` no click-outside; no mobile (`<= 640px`), abre como sheet centralizado.
- **Leitor SIGADAER mobile (`.sg-modal-body`):** filhos diretos usam `flex-shrink: 0` para impedir sobreposição do `iframe` PDF sobre `details.sg-secondary-details`.
- **Barra inferior (`<= 1023px`):** `updateTabbarIndicator()` ignora `.racs-tab-btn` (oculta no dock mobile); acesso ao RACS em 1 toque via `.decision-racs-btn` ou `.rc-ov-pill`.
