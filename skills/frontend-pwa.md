# Regras de Front-end, PWA e Entregas Git

## Arquitetura e UI
- **Vanilla puro:** `index.html`, `cockpit.js`, `cockpit.css`, `sw.js` e `hub-siloms.js` usam HTML, CSS e JavaScript puros. Não introduzir frameworks, bundlers ou etapas de build no front-end.
- **UI e Responsividade:** priorizar layout limpo, tipografia `Helvetica Neue` / `Helvetica`, foco em decisão rápida e compatibilidade explícita entre desktop e mobile.
- **Backend (Supabase):** toda consulta do front-end deve respeitar RLS. Nunca expor chave `service_role` ou segredos administrativos no código cliente.

## Regras obrigatórias de alteração
- **Service Worker:** sempre incrementar a versão de cache (`CACHE_NAME`) em `sw.js` quando houver qualquer edição em `index.html`, `cockpit.js`, `cockpit.css` ou `hub-siloms.js`.
- **Validação de sintaxe:** nunca usar patches frágeis via regex para editar JS/HTML. Após alterar qualquer arquivo `.js`, validar sintaxe antes de finalizar (ex.: `node --check cockpit.js`).
- **Separação de controles:** manter separação visual (cores e ícones distintos) e lógica clara entre ações de despacho no SILOMS e envio de e-mail ao fiscal.

## Regras de negócio da UI
- Não truncar textos de encaminhamento ao fiscal.
- Roteamento de visões: `Gestor de Contratos` direciona para a visão da equipe; `Subseção de Contratos` direciona para a visão da chefia.
- Suportar remapeamento genérico de caixas de destino (não restringir apenas a `ACI-2`).

## Segurança e privacidade (inviolável)
- Nunca commitar, registrar em logs públicos ou incluir em exemplos de teste: `SESSAO_FILE`, arquivos de cookies, `.env`, chaves `service_role`, tokens do Telegram ou PDFs/dados reais de processos e militares.
- Antes de sugerir `git add`, verificar se arquivos temporários, sessões e snapshots não sanitizados estão cobertos pelo `.gitignore`.

## Entregas e Git
- Fazer alterações atômicas por etapa (ex.: `10b.2`) para facilitar rollback.
- Ao concluir uma tarefa, listar arquivos alterados, validações executadas e o resumo do que deve ser testado no navegador ou em `--dry-run`.
- Antes de finalizar alterações, rodar `git diff -- <arquivos_editados> | local-ai diff` quando houver `local-ai` disponível.
