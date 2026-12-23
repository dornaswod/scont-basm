# Regras do Projeto — Hub SCONT / BASM (`scont-basm` + `siloms-cli`)

## 1. Arquitetura e Princípios
- **Front-end (`index.html`, `cockpit.js`, `cockpit.css`, `sw.js`):** HTML, CSS e JavaScript puros (vanilla). Não introduzir frameworks, bundlers ou etapas de build no front-end.
- **UI e Responsividade:** Priorizar layout limpo, tipografia `Helvetica Neue` / `Helvetica`, foco em decisão rápida e compatibilidade explícita entre visualização desktop e mobile.
- **Backend (Supabase):** Toda consulta do front-end deve respeitar RLS. Nunca expor chave `service_role` ou segredos administrativos no código cliente.
- **Agente Local (`siloms_cli.py`, `siloms_workflow.py`):** Python 3 + Playwright rodando em macOS 13 (Ventura) via `launchd`. Não usar recursos exclusivos de versões mais novas do macOS.

## 2. Regras Obrigatórias de Front-end
- **Service Worker:** Sempre incrementar a versão de cache em `sw.js` quando houver qualquer edição em `index.html`, `cockpit.js` ou `cockpit.css`.
- **Validação de Sintaxe:** Nunca usar patches frágeis via regex para editar JS/HTML. Após alterar qualquer arquivo `.js`, validar sintaxe antes de finalizar (`node --check cockpit.js`).
- **Separação de Controles:** Manter separação visual (cores e ícones distintos) e lógica clara entre ações de despacho no SILOMS e envio de e-mail ao fiscal.
- **Regras de Negócio da UI:**
  - Não truncar textos de encaminhamento ao fiscal.
  - Roteamento de visões: `Gestor de Contratos` direciona para a visão da equipe; `Subseção de Contratos` direciona para a visão da chefia.
  - Suportar remapeamento genérico de caixas de destino (não restringir apenas a `ACI-2`).

## 3. Regras do Agente SILOMS e Playwright
- **Dry-run obrigatório:** Toda rotina de escrita, encaminhamento ou inserção de documento (`aqs01093w`, `aqs01094w`, etc.) deve suportar `--dry-run` e enfileiramento `dry_run` em `cockpit_jobs` antes de `--execute`.
- **Trava de Execução Real:** Nunca rodar comandos Playwright que alterem estado real no SILOMS (`--execute`, despacho ou inserção de documentos) sem confirmação explícita do usuário no terminal.
- **Servidores `mac1` e `mac2`:** Nunca assumir cookies ou sessão compartilhada entre `mac1` e `mac2`; tratar troca de servidor e reautenticação de forma explícita.
- **Detecção Dinâmica:** Evitar dicionários fixos de nomes de usuários ou caixas quando houver alternativa dinâmica via DOM/configuração.

## 4. Segurança e Privacidade (Inviolável)
- Nunca commitar, registrar em logs públicos ou incluir em exemplos de teste: `SESSAO_FILE`, arquivos de cookies, `.env`, chaves `service_role`, tokens do Telegram ou PDFs/dados reais de processos e militares.
- Antes de sugerir `git add`, verificar se arquivos temporários, sessões e snapshots não sanitizados estão cobertos pelo `.gitignore`.

## 5. Entregas e Git
- Fazer alterações atômicas por etapa (ex.: `10b.2`) para facilitar rollback.
- Ao concluir uma tarefa, listar arquivos alterados, validações executadas e o resumo do que deve ser testado no navegador ou em `--dry-run`.