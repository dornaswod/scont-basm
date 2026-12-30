# HANDOFF_CODEX.md — Diretriz Completa do Hub SCONT · BASM para o Codex

> **Atualizado em:** 29/12/2026  
> **Escopo:** `scont-basm`, `scont-agent` e `siloms-cli`  
> **Regra Git:** arquivo local de governança — **nunca commitar** `HANDOFF_CODEX.md` nem `RESUMO_FINAL_MADRUGADA.md`.

## 1. Visão, Missão e Padrão do Produto

- **Missão:** fazer do **Hub SCONT · BASM** o cockpit operacional definitivo da **Subseção de Contratos** (BASM), unificando **SILOMS** (contratos, subprocessos, empenhos `2026NE`, solicitações `26S`/`26M`, movimentações), **SIGADAER** (expedientes, encaminhamentos, ciência, prazos), **Zimbra** (e-mails pessoal e institucional) e **Eventos Contratuais** (Reajuste/Repactuação, Prorrogação, Reequilíbrio).
- **Experiência-alvo ("efeito Instagram"):** qualquer novidade no SILOMS, SIGADAER ou Zimbra deve **pingar instantaneamente no Hub** (som Web Audio + banner clicável + badge no Sininho + atualização imediata na tela), **sem jamais exigir recarregar a página**.
- **Direção visual:** Apple iOS/macOS nativo (Lembretes + Mail), tema claro, `Helvetica Neue`, ícones SVG (`icons.js`), zero emojis como ícone, zero "cara de IA", zero zoom iOS (`16px` em inputs mobile), 60 fps.
- **Telas de alta resolução (iMac 5K + MacBook Air) com seletor nas Configurações do Usuário:** o Antigravity já iniciou na Etapa A (`d187ec1`) a visão otimizada para **iMac 5K (`2560×1440`)** e **MacBook Air (`1440×900`)** com escolha de modo de exibição nas **Configurações/Opções do Usuário** (`auto` / `focused` / `wide`). Toda nova tela, leitor (ex.: Zimbra Apple Mail), visualização alternativa ao Kanban ou melhoria de usabilidade feita pelo Codex deve respeitar e aproveitar integralmente esse seletor de largura/densidade sem quebrar a experiência em 5K, Retina ou Mobile.
- **Postura esperada do Codex:** seja um engenheiro sênior crítico e proativo. Você tem **liberdade total para criticar telas, fluxos e escolhas arquiteturais** e para **sugerir e implementar melhorias de usabilidade e produtividade** — sem apenas cumprir tarefas mecanicamente.

## 2. Divisão de Trabalho (Antigravity vs. Codex) e Estado do Disco

O usuário vai **finalizar o redesign visual (`PLANO_UX_APPLE_CHECKPOINT.md`, Etapas B–E) com o Antigravity** assim que a cota do Gemini retornar.

| Repositório | Caminho local (MacBook Air) | Último commit (`main`) | Estado atual e fronteira |
|---|---|---|---|
| `scont-basm` | `/Users/dornas/Desktop/Programação/scont-basm` | `d187ec1` | **Working tree com Etapa B do Antigravity em andamento** (`cockpit.css`, `cockpit.js`, `hub-eventos.js`, `hub-siloms.js` — `+504/-135` linhas). **Preservar intacto o trabalho da Etapa B**: nunca dar `git checkout --` nem descartar esse diff; se precisar editar arquivos compartilhados (`cockpit.js`/`cockpit.css`), faça alterações cirúrgicas compatíveis e faça commit seletivo/limpo apenas do que você validou, documentando o estado exato no checkpoint. |
| `scont-agent` | `/Users/dornas/Desktop/Programação/scont-agent` | `4612764` | Limpo — Realtime/Ping SILOMS (`fast_poll 30s` HTTP puro) + SIGADAER (`probe 60s`) já commitados. |
| `siloms-cli` | `/Users/dornas/Desktop/Programação/siloms-cli` | `e0e97fd` | Limpo — `siloms_http.py` (`sync-fast` HTTP puro) + captura de `plano_interno` (PI) já commitados. |

## 3. Regra Obrigatória de Memória Viva (.md) e Releitura Inicial (ICM)

1. **Releitura inicial (fazer UMA vez no início, sem varredura cega):**
   - Leia primeiro `AGENTS.md` de cada repositório, `PLANO_DIA_CHECKPOINT.md`, `PLANO_UX_APPLE_CHECKPOINT.md` e `scont-agent/map/sync-dinamico-e-realtime.md`.
   - Consolide o entendimento relevante do que o Antigravity já construiu em **`scont-basm/map/contexto-evolucao-hub.md`** e registre o link em `scont-basm/map/CONTEXT.md` e `scont-basm/AGENTS.md` (validando com `python3 -I _tools/links.py`), seguindo exatamente o padrão ICM da reestruturação dos repositórios. Assim, futuras sessões (Codex, Antigravity ou Claude Code) consultam um único mapa enxuto sem gastar tokens relendo tudo.
2. **Checkpoint obrigatório ao fechar CADA etapa:**
   - Sempre que concluir qualquer etapa ou entrega, **atualize imediatamente** `HANDOFF_CODEX.md` (seção de log abaixo) e `scont-basm/map/contexto-evolucao-hub.md` com: o que foi feito, commits/hashes, decisões técnicas, riscos descobertos e próximo passo exato.

## 4. Parâmetros de Desempenho (SLOs Obrigatórios — "Estilo Instagram")

| Camada / Sistema | Meta de latência e desempenho | Requisito técnico |
|---|---|---|
| **Zimbra (`imap.fab.mil.br:993`)** | **< 2s** da chegada do e-mail ao ping no Hub | **IMAP IDLE (RFC 2177)** persistente em `scont-agent` para `dornaswod@fab.mil.br` (`pessoal`, RLS estrito ao Gestor) e `contratos.basm@fab.mil.br` (`institucional`), credenciais só via Keychain (`scont-zimbra`), `DONE`/`IDLE` a cada 20–25 min, backoff exponencial + jitter, funcionando **sem VPN INTRAER**. |
| **SILOMS** | **15–30s** em background / **< 2s** pós-mutação | Manter/otimizar `siloms_http.py` (`sync-fast` HTTP puro, zero Chromium no polling), diff real em lote sem escritas vazias. |
| **SIGADAER** | **15–20s** adaptativo / **< 2s** pós-mutação | Probe leve HTTP Keep-Alive (`< 1s` sem novidade) comparando hash dos 15 primeiros itens da caixa, backoff automático para `60s` se latência > `1.5s`, recuperação limpa de `ViewExpiredException`. |
| **Supabase Realtime → UI** | **< 300ms** até patch no DOM + ping | Todas as tabelas (`siloms_*`, `sigadaer_*`, tabelas Zimbra, `cockpit_inbox`, `contract_event_workflows`) na publicação `supabase_realtime`; **patch incremental em memória** (`INSERT`/`UPDATE`/`DELETE`), **0 reloads**, **60 fps**, abertura de abas via cache SWR **< 150ms**. |
| **Resiliência (Sleep / Mobile)** | Recuperação **< 2s** ao desbloquear | Monitorar `CHANNEL_ERROR`, `TIMED_OUT`, `CLOSED`, `window.online` e `document.visibilitychange` (`visible`) com *catch-up* delta silencioso (`updated_at > lastSyncIso`) e deduplicação (`source:id:updated_at`). |
| **Notificação com app fechado** | Avaliar e propor/implementar | Avaliar **Web Push real (VAPID via `sw.js` + Supabase Edge Function)** para que o ping chegue no iPhone/Mac mesmo com o navegador/PWA fechado. |

## 5. Uso de Engenharia Reversa de API (`reverse-api-engineer`)

- **Repositório de referência:** `https://github.com/kalil0321/reverse-api-engineer` (v0.19.0).
- **Onde aplicar:** apenas em fluxos web sem API oficial onde ainda exista automação lenta via Playwright (ex.: migrar mutações do SIGADAER como `forward`/`batch_action` ou novos endpoints GeneXus do SILOMS para HTTP puro). **Não usar para Zimbra** (IMAP IDLE é nativo).
- **Protocolo de segurança obrigatório (dados INTRAER/FAB):**
  1. Capturar o `.har` manualmente no Chrome DevTools (o modo `--isolated` da v0.19.0 bloqueia captura automática/manual).
  2. Rodar `engineer <run_id> --isolated` apontando exclusivamente para o **Ollama local** (`127.0.0.1:11434`, compatível com MacBook Air 16 GB RAM) e com `allowed_origins` restrito ao host alvo — **nunca enviar `.har` INTRAER para modelos em nuvem**.
  3. Revisar o cliente gerado e executar `purge` do `.har` imediatamente após extrair rotas e contratos.

## 6. Correções, Críticas e Melhorias Prioritárias no Escopo

### A. E-mail Zimbra com renderização fiel ao Apple Mail (Bug crítico atual)
- **Problema relatado:** a formatação do e-mail no Hub não está sendo renderizada — aparecem asteriscos literais (`*` / `**`) no lugar de negrito e o corpo não parece um e-mail nativo.
- **Solução esperada:**
  - **Corpo da Mensagem Original:** reproduzir a leitura fiel ao **Apple Mail** — quando houver `body_html`, renderizar HTML sanitizado em container isolado (`iframe sandbox="allow-popups allow-popups-to-escape-sandbox"` com `srcdoc` e auto-resize de altura + CSS limpo estilo Apple Mail) preservando negrito, itálico, tabelas, listas, cores, assinaturas e blocos de citação colapsáveis sem vazar CSS para o Hub. Quando houver apenas `text/plain`, formatar parágrafos, links clicáveis, citações `>` com barra lateral estilo Apple Mail e **nunca exibir `*` literais de formatação**.
  - **Resumo IA no topo:** converter corretamente Markdown (`**negrito**`, `*itálico*`, listas, códigos) em HTML seguro e limpo (zero `*` crus na tela).

### B. Crítica Fundamentada ao Kanban de Subprocessos
- **Avaliar criticamente a aba `kanban` atual:** o Kanban em colunas horizontais é realmente a ferramenta mais adequada e produtiva para a Subseção de Contratos?
- **Pontos obrigatórios na análise:** subprocessos públicos têm longas esperas em órgãos externos (CJU, Ordenador de Despesas, SIAFI/SILOMS, Fiscal, Contratada), prazos/SLAs legais e prioridade dinâmica; Kanban horizontal gera rolagem penosa no mobile e esconde gargalos reais.
- **Entregável:** registrar uma crítica objetiva em `scont-basm/map/critica-ux-e-kanban.md` comparando o Kanban atual com alternativas de maior produtividade (ex.: **Fila Operacional por Gargalo/Ação** estilo Apple Lembretes / Linear — *"Comigo agora"*, *"Aguardando Terceiros (com dias parados)"*, *"Prazo Crítico"* — ou alternador **Lista SLA ↔ Kanban**) e implementar a melhoria que trouxer ganho real sem quebrar o trabalho do Antigravity.

### C. Crítica Inteligente das Telas + Alta Resolução (iMac 5K / MacBook Air) + Extrapolações de Alto Valor
Avalie criticamente todas as telas principais (incluindo aproveitamento real de espaço no **iMac 5K `2560×1440`** e no **MacBook Air `1440×900`**, respeitando o seletor de exibição nas Configurações do Usuário) e proponha/implemente melhorias concretas de usabilidade e produtividade, considerando:
- **Vínculo cruzado 360°:** ligar automaticamente e-mails Zimbra ↔ expedientes SIGADAER ↔ PAG/Contratos SILOMS na mesma linha do tempo.
- **Busca Global Instantânea (`Cmd+K`)** unificada em todos os módulos com atalhos de teclado nativos macOS.
- **Optimistic UI:** feedback visual imediato (`< 50ms`) antes da ida ao servidor.
- **Telemetria de frescor real na Cabine:** exibir latência e idade exata da última checagem de SILOMS, SIGADAER e Zimbra.
- **Modo Foco ("Ação Imediata"):** filtrar em 1 clique tudo que exige decisão do Chefe da Subseção agora.

## 7. Testes em Navegador Real e Git Automático (Obrigatório)

1. **Testes em navegador real:**
   - Toda função implementada deve ser testada em **navegador real** (Chrome/Playwright contra servidor local servindo `scont-basm`, com simulação de eventos Supabase Realtime e interação real de cliques/navegação).
   - Validar em **Mobile (`390×844`)**, **MacBook Air (`1440×900`)** e **iMac 5K (`2560×1440`)** (testando inclusive a troca do seletor de exibição nas Configurações do Usuário): `0` erros de console, `overflowX=0`, leitor Zimbra estilo Apple Mail sem `*` literais, ping sonoro + banner + badge pop funcionando ao vivo sem reload, e reconexão após simular offline/online.
2. **Validação de código:**
   - `scont-basm`: `node --check *.js`, `python3 -I _tools/links.py`, `./_tools/validar` (incluindo `_tools/check-shell.py --strict-version`, alinhando `CACHE_NAME` em `sw.js` e `?v=` em `index.html`).
   - `scont-agent` / `siloms-cli`: `./_tools/check-syntax`, `pytest` dos testes novos/afetados.
3. **Commit e `git push origin main` automáticos ao finalizar:**
   - Assim que cada entrega passar em todos os testes, faça `git commit` limpo e **`git push origin main`** imediatamente (confirmando antes que a VPN INTRAER está desconectada) para que o usuário acesse de qualquer lugar via GitHub Pages e o iMac da BASM sincronize automaticamente.
   - **Nunca commitar** `HANDOFF_CODEX.md`, `RESUMO_FINAL_MADRUGADA.md`, `.env`, `sessao_siloms.json`, cookies ou dados reais.

## 8. Log de Etapas (Atualizar ao Fechar Cada Entrega)

- **29/12/2026 (Pré-Codex):** `PLANO_DIA_CHECKPOINT.md` 100% concluído + `PLANO_UX_APPLE_CHECKPOINT.md` Etapa A commitada (`d187ec1`) + Etapa B iniciada no working tree de `scont-basm` (reservada para fechamento no Antigravity).
- **[Próxima entrada do Codex]:** registrar aqui data, resumo do que foi concluído, hashes de commit/push e próximo passo.
- 29/12/2026 Fase 0 — cbc84c5. ICM validado, 35 links/entradas. B–E já integradas até 4f28042. Verificar conflito interno no desktop e seguir com eventos e retomada.
- 29/12/2026 Fase 1 — agente 57b4994, CLI e9b6d9f. IDLE real sem VPN, 27/27 tabelas publicadas, restrição pessoal inclusive em fusões. SLO real pendente. Segue validação do leitor.
- 29/12/2026 Fase 2 — shell v68 em validação, HTML novo, resumo e plain testados em três tamanhos. Sem retrocarga. Seguem campos e fila.
- 29/12/2026 Fase 3 — fila alternativa, Cmd+K, máscara e proteção da prévia. Corrigida inicialização dos seis canais. Segue rodada final no shell v68.
- 29/12/2026 Validação e publicação — front 472c1e4 e mapa b1cc5c8, agente 57b4994, CLI e9b6d9f. Push e hashes remotos confirmados. VPN desconectada. Pages built com 8 arquivos idênticos. Chrome 63 cenários de layout, sem overflow ou erros de console. Agente ativo ainda sinaliza 4612764. Próximo passo: Atualizar agente na Estação pelo perfil titular, conferir heartbeat e versão do CLI no iMac antes de medir SLO de produção.
