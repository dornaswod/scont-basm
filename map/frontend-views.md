# Estrutura de Views e Front-end (`scont-basm`)

## Navegação principal e módulos
A barra lateral no desktop (`#scont-tabbar`, recolhida em `70px` e expansível ao passar o mouse ou fixar) e a barra inferior no mobile (`<= 1023px`, com `.racs-tab-btn` oculta para evitar quebra de rótulos) organizam as views definidas por `TAB_ORDER` em `index.html` e `SIDEBAR_GROUPS` em `motion.js`:

| Ordem | `data-tab` | Rótulo | Origem | Função |
|---|---|---|---|---|
| 1 | `overview` | Visão Geral | `index.html` | Central de Decisão do Gestor, atalho executivo RACS, KPIs, alertas, fila do dia e movimentações |
| 2 | `kanban` | SILOMS / Quadro | `index.html` | Colunas Na SCONT, Na BASM, Externos e bloco colapsável Radar Pré-Contratual ("A chegar") |
| 3 | `siloms_hub` | Contratos | `hub-siloms.js` | 3 subabas enxutas (`Contratos` com Dossiê 360°, `Financeiro` unificado, `Ritos & Diligências`) |
| 4 | `racs_hub` | RACS | `hub-racs.js` | Snapshot semanal, Assistente de Preparação, Mesa de Conferência (`dry_run` + RPC) e Histórico (atalho 1 toque no mobile pela Visão Geral) |
| 5 | `sigadaer_hub` | SIGADAER | `hub-sigadaer.js` | Caixa de entrada, síntese + ação direta, leitor PDF/Texto e detalhes secundários colapsáveis |
| 6 | `zimbra_hub` | E-mail | `hub-zimbra.js` | Leitura segura HTML/texto, etiquetas e vinculação de mensagens |
| 7 | `pdf` | PAG · PDF | `index.html` | Shell embutido do editor de PDFs do PAG |
| 8 | `cockpit` | Cabine | `cockpit.js` | Estação SILOMS, caixa de entrada de conferência e execuções em andamento |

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

## Botão `+ Novo` no cabeçalho
- `#hub-new-subproc-btn` exibe **+ Novo** e aciona `#hub-new-menu` (`window.SCONT_NEW_MENU`), posicionado fora do `backdrop-filter` do cabeçalho (`position: fixed`, ancorado com margem segura de viewport):
  - **Subprocesso:** abre o fluxo `window.SCONT_NEW_SUBPROCESS.open()` com o campo **Responsável (Unidade do ePAG)** em combobox de busca inteligente com `flipping chevron` (`.mo-chev`), pré-selecionado com `1T Int Dornas` (`3770023927` / `DORNAS`), atalhos rápidos da equipe (`1T Int Dornas`, `Sgt Pompeo`, `Sgt Aguiar`) e pesquisa por nome/nome de guerra no catálogo de pessoas do SILOMS (`siloms_people` + busca sob demanda `search_people`), sem exigir código numérico manual.
  - **Empenho:** abre a gaveta `#empenho-backdrop` (`window.SCONT_NEW_EMPENHO.open()`) com alternância entre **Empenho**, **Reforço** e **Anulação** (`ease-out resize`), seletor pesquisável dos 108 contratos com `flipping chevron` (`.mo-chev`), pré-preenchimento inteligente com base na última solicitação do contrato mantendo o campo **Valor** sempre em branco e com foco automático, rótulo obrigatório **Crédito Disponível**, acompanhamento em tempo real via `reasoning scroll` (`ScontMotion.reasoningMount`), conferência em modo teste (`--dry-run`) com captura do SILOMS e `stacking banner` (`ScontMotion.pushBanner`) ao concluir.

## Aba Contratos (SILOMS-First, 3 Subabas, Dossiê 360° e Crédito Disponível)
- Consome exclusivamente contratos consolidados do **SILOMS** e views 360° no Supabase (`v_contrato_financeiro_360`, `v_empenho_pipeline_pendente`, `v_empenhos_credito_disponivel`).
- Organizada em **3 subabas** (`Contratos`, `Financeiro` com lentes Empenhos / Liquidação / Créditos & Lotação, e `Ritos & Diligências`).
- Toolbar da aba Contratos (`#sh-ctt-tipo-dd`) inclui filtro dropdown **Tipo de contrato** com `flipping chevron` (`.mo-chev` + `ScontMotion.menuOpen`/`menuClose`), contendo os 11 tipos oficiais da CCO e integrado à busca textual e aos filtros de status.
- O painel de detalhe do contrato apresenta o **Dossiê 360°** em seções colapsáveis (`ScontMotion.flipAccordion`), vínculo estrito de **Subprocessos em Tramitação** apenas quando o PAG normalizado coincide exatamente, e renderização completa da **Comissão de Fiscalização** vinda do SILOMS (`AQS08014W`: nome, função, portaria/boletim e vigência).
- **Consulta de Contratos por Militar:** clicar no card do militar expande o próprio card no lugar (`ScontMotion.flipAccordion` + `ease-out resize` + `.mo-chev`), revelando os contratos vinculados sem duplicação.
- **Crédito Disponível (`N`):** exibe no indicador da subaba somente a contagem filtrada pelo recorte ativo e destaca visualmente em verde discreto estilo Apple quando houver saldo livre maior que zero.

## Coordenador de Overlays, Competência SCONT (4 Buckets) e RACS
- **Coordenador único (`window.SCONT_OVERLAYS`):** centraliza `Escape` em capture phase respeitando a escala documentada de `z-index`, fecha sheets antes de abrir a busca global (`Cmd+K`), mantém `#hub-notif-backdrop` restrito ao mobile (`<= 640px`, abaixo do cabeçalho via `top: var(--ck-header-h)`, permitindo alternância direta para `+ Novo` ou busca no desktop) e limpa portais/locks (`sg-modal-lock`) ao trocar de aba.
- **Competência SCONT (`window.SCONT_TEAM_INTEL.classifyScontScope`):** classifica subprocessos em 4 buckets (`na_caixa`, `acompanhamento`, `radar_pre_contrato` e `fora_escopo`). Processos pré-contratuais fora da Subseção de Contratos (ex.: `1 - SLC 1 - Pré CJU` em `SETOR SOLICITANTE`) não geram alertas nem entram nos KPIs, aparecendo apenas no bloco recolhido *"A chegar · Radar Pré-Contratual"* no Quadro.
- **RACS (`window.SCONT_RACS_HUB`):** gera prévia (`racs_prepare` em `dry_run`), edita providências e exceções (`racs_excecoes`) e confirma a geração via RPC `racs_approve_and_enqueue_generate` com assinatura temporária de PPTX/XLSX no bucket `racs-files`. No mobile, o acesso ocorre em 1 toque pela Visão Geral (`.decision-racs-btn` na Central de Decisão e `.rc-ov-pill` em Indicadores).

## Supabase Realtime e Fluxo ao Vivo
- `startScontRealtime` em `cockpit.js` assina `movements`, `processes`, `cockpit_inbox`, `siloms_subprocess_docs` e `settings`, disparando `window.ScontMotion.pushBanner` (stacking banners), `window.ScontMotion.popBadge` (diagonal badge pop no sininho `[data-bell-badge]`) e atualizando as views em tela sem recarregar a página.
- Clique no banner de movimentação abre diretamente o processo via `window.openProcessByNrDoc`.
- **Fluxo do Subprocesso (SILOMS ao vivo):** normaliza aliases de chaves JSON, filtra linhas fantasmas vazias, exibe fallbacks legíveis e recorre ao histórico do processo quando o raspador retornar etapas vazias.

## Inteligência de Equipe e Escalonamento
- **Sugestão de Responsável (`window.SCONT_TEAM_INTEL`):** cards sem responsável no Quadro exibem pílula de aplicação em 1 clique e a gaveta de detalhes exibe o cartão completo (Sgt Pompeo para demandas jurídicas/CJU/aditivos/apostilamentos/sanções; Sgt Aguiar para rotina operacional) com botão **Justificar com IA** renderizado via `reasoning scroll` (`ScontMotion.reasoningMount`).
- **Escalonamento e Distribuição da equipe:** exclui explicitamente `1T Int Dornas` (chefia/gestor) de alertas de sobrecarga, balanceamento na redistribuição e rankings de volume, com nota discreta no painel.

## Layout mobile (375px a 430px) e notificações
- **Cabeçalho compacto (`<= 600px`):** usa rótulo compacto `SCONT` (mantendo `aria-label="Subseção de Contratos"`), brasão de `34px`, botões compactos e avatar circular sem texto de nome no botão de perfil para evitar quebra ou colisão.
- **Central de Notificações (`#hub-notif-popover` + `#hub-notif-backdrop`):** montada fora de `.top-header` para escapar do contexto de empilhamento do `backdrop-filter`; usa `e.composedPath()` no click-outside para alternar entre `Avisos` e `Erros do sistema` sem fechar ao re-renderizar. No mobile (`<= 640px`), abre como sheet centralizado com margens laterais fixas de `12px`, fundo opaco `#FFFFFF` e backdrop escuro translúcido.
- **Leitor SIGADAER mobile (`.sg-modal-body`):** filhos diretos usam `flex-shrink: 0` para impedir que o `iframe` PDF sobreponha `details.sg-secondary-details` (*Metadados & Trâmite Completo*).
- **Barra inferior (`<= 1023px`):** `updateTabbarIndicator()` ignora `.racs-tab-btn` (oculta no dock mobile para evitar quebra/sobreposição de rótulos); espaçamento ajustado com `safe-area-inset-bottom`, fonte `9.5px`, ícones `19px` e `text-overflow: ellipsis`. Acesso ao RACS em 1 toque via `.decision-racs-btn` (Central de Decisão) ou `.rc-ov-pill` (Indicadores).

## Fila e busca
O Quadro alterna entre colunas e [fila de acompanhamento](critica-ux-e-kanban.md). Cmd+K inclui resultados dos módulos carregados e mantém os atalhos da Cabine.
