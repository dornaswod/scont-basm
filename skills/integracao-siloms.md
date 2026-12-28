# Integração SILOMS / Playwright e Delegação para `local-ai`

## Regras do agente local (iMac da BASM)
- **Compatibilidade macOS:** o agente local (`siloms_cli.py`, `siloms_workflow.py`, `scont-agent`) usa Python 3 + Playwright em **macOS 13 (Ventura)** via `launchd`. Não usar recursos exclusivos de versões mais novas do macOS.
- **Dry-run obrigatório:** toda rotina de escrita, encaminhamento ou inserção de documento (`aqs01093w`, `aqs01094w`, etc.) deve suportar `--dry-run` e enfileiramento `dry_run` em `cockpit_jobs` antes de `--execute`.
- **Trava de execução real:** nunca rodar comandos Playwright que alterem estado real no SILOMS (`--execute`, despacho ou inserção de documentos) sem confirmação explícita do usuário no terminal.
- **Servidores `mac1` e `mac2`:** nunca assumir cookies ou sessão compartilhada entre `mac1` e `mac2`; tratar troca de servidor e reautenticação de forma explícita.
- **Detecção dinâmica:** evitar dicionários fixos de nomes de usuários ou caixas quando houver alternativa dinâmica via DOM/configuração.

## Delegação para IA local (`local-ai` — parser determinístico + Ollama)
Este Mac possui o comando global `local-ai` para economizar cota e contexto sem perder dados técnicos.

1. **Qualquer arquivo HTML/JSP (telas do SILOMS, fixtures, dumps de DOM):**
   - Nunca abra o HTML bruto diretamente no contexto.
   - Execute primeiro: `local-ai dom <arquivo.html>` (retorna frames, forms, inputs ocultos, menus/submenus `[OCULTO]`, imagens/ícones com `onclick`/`src`, tabelas e rotas JS de forma compacta).
   - Se a saída ainda for longa, filtre com foco: `local-ai dom <arquivo.html> "<elemento ou fluxo desejado>"`.
2. **Logs extensos, JSONs grandes ou arquivos > 250 linhas:**
   - Execute `local-ai summarize <arquivo> "<o que extrair>"` antes de abrir o arquivo original.
3. **Exploração de repositório e pré-revisão:**
   - Use `local-ai map <diretorio>` para entender a estrutura de pastas.
   - Use `git diff -- <arquivos_editados> | local-ai diff` antes de finalizar alterações para detectar regressões ou logs esquecidos.

**Regra de ouro:** use o `local-ai` apenas para extrair, filtrar e mapear. Toda decisão de arquitetura, lógica de negócio e edição de código deve ser feita pelo agente principal.
