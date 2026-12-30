# Regras de Negócio da Subseção de Contratos (`scont-basm`)

Referência oficial das regras operacionais consolidadas no Hub da **Subseção de Contratos / BASM**.

## 1. Fonte de Dados Principal (SILOMS-First)
- **SILOMS (via sync no Supabase) é a fonte alimentadora principal** de contratos (`siloms_contratos`), empenhos (`siloms_empenhos`), liquidação (`siloms_liquidacao`), créditos disponíveis (`siloms_lotacao`) e subprocessos (`processes`).
- A antiga **Planilha SCONT** foi **aposentada como fonte de consulta**:
  - `hub-siloms.js` filtra e ignora qualquer registro legado (`raw.origem === "planilha_scont"` ou `status` contendo `"planilha"`).
  - A resolução do fornecedor prioriza o nome retornado pelo SILOMS (`aqs08001w`), seguido da tabela mestre `siloms_fornecedores` e de metadados gerenciados no próprio Hub (`meta_gestao`).
  - No daemon (`scont-agent/plugins/siloms.py`), o sync de contratos grava `raw.origem = "siloms"`, preserva `meta_gestao` (comissões, portarias, reajustes e `tipo_contrato`) e remove registros órfãos legados.

## 2. Taxonomia Oficial de Tipos de Contrato (Aba Contratos)
Lista exata adotada pela seção (levantada de `CONTROLE DE CONTRATOS – CCO`, aba `01_TIPOS_CONTRATOS`), armazenada em `siloms_contratos.meta_gestao.tipo_contrato` e exposta no filtro dropdown com **`flipping chevron`** (`.mo-chev` + `ScontMotion.menuOpen`/`menuClose`), integrado à busca textual:
1. `Credenciamento`
2. `Despesa – Continuado – GSAU`
3. `Despesa – Serviço sob demanda`
4. `Despesa – Continuado`
5. `4º/1º GCC`
6. `Despesa – Serviço Público`
7. `Despesa – Serviços de Engenharia`
8. `Receita – Cessão Onerosa`
9. `Despesa – Agricultura familiar`
10. `Obra`
11. `Receita – Cessão Não-onerosa`

## 3. Criação de Novo Subprocesso — Responsável (Unidade do ePAG)
- **Padrão obrigatório pré-selecionado:** **1T Int Dornas** (código `3770023927`, nome de guerra `DORNAS`).
- No modal de Novo Subprocesso (`cockpit.js`), o campo **Responsável (Unidade do ePAG)** usa combobox de busca inteligente com **`flipping chevron`** (`.mo-chev`), atalhos rápidos da equipe (`1T Int Dornas`, `Sgt Pompeo`, `Sgt Aguiar`) e busca com debounce por nome ou nome de guerra no catálogo de pessoas (`siloms_people` + consulta sob demanda `search_people` no SILOMS), eliminando a digitação manual de códigos numéricos.
- O valor escolhido segue ponta a ponta no payload `create_subprocess` (`responsavel_epag` + `responsavel_epag_nome` + `responsavel_epag_guerra`) → `scont-agent/plugins/siloms.py` (`--responsavel-epag`) → `siloms-cli/siloms_cli.py` (`#vCD_COMISSAO_PESSOA` / `#IMAGE8` → `aqs01017w`).
- Na tela de confirmação, exibe sempre o nome legível do responsável (ex.: `Responsável: 1T Int Dornas`), nunca código numérico cru.

## 4. Sugestão Inteligente de Responsável (Pompeo vs Aguiar)
Heurística determinística em `index.html` (`window.SCONT_TEAM_INTEL.suggestAssigneeForProcess`), com aplicação em **1 clique** no card/gaveta e opção de ajuste manual:
- **Sgt Pompeo (Análise Jurídica):** sugerido para demandas que envolvam **CJU/AGU**, **termo aditivo**, **apostilamento**, **parecer jurídico**, **minuta jurídica**, **sanção/penalidade**, **rescisão**, **reequilíbrio/repactuação** ou **instrução jurídica** (detectados no tipo de demanda, status CJU, título, fluxo ou histórico de despachos).
- **Sgt Aguiar (Operacional):** sugerido para o restante que compõe a rotina operacional diária da Subseção de Contratos (ele coordena com o soldado a execução diária).
- **Filtro definitivo de competência (3 camadas + Radar Pré-Contratual):** o classificador determinístico (`classifyScontScope` em `index.html` e `classify_subprocess_scope` em `scont-agent/plugins/scont_relevance.py`, espelhando `public.v_processos_competencia_scont`) divide todo subprocesso em **4 buckets**:
  1. **`na_caixa`:** `setor_atual` pertence efetivamente à Subseção de Contratos (`Célula de Contratos`, `GESTOR DE CONTRATOS`, `Subseção de Contratos`, `SCONT`/`SSCONT`). Único bucket que contabiliza SLA interno, urgência própria, distribuição/carga da equipe e sugestão ativa.
  2. **`acompanhamento`:** fora da caixa agora, mas já tramitou pela Subseção de Contratos no histórico (`historico_siloms`) ou está ligado a contrato vigente em fluxo contratual/execução/empenho/aditivo/fiscalização/sanção. Permanece visível na mesa em monitoramento passivo (sem estourar SLA interno da Subseção de Contratos).
  3. **`radar_pre_contrato` ("A chegar"):** ainda **não** passou pela Subseção de Contratos e está em fluxo pré-contratual (`1 - SLC 1 - Pré CJU`, `SLC - Pregoeiro`, `Dispensa de Licitação ou Inexigibilidade`, `Agricultura Familiar`, `SLC 1 - Ajustes`/`CUMPRIMENTO DE PARECER` ou indício de certame `CC`/`PE`/`PR`/`DL`/`INEX`). **Zero** alertas críticos, **zero** movimentações no sininho, **zero** cobrança de SLA e **zero** sugestão/atribuição automática; exibido no Quadro em bloco colapsável fechado por padrão (**"A chegar · Radar Pré-Contratual (N)"**), somente leitura, com `ScontMotion.flipAccordion` + `.mo-chev`.
  4. **`fora_escopo`:** matérias administrativas ou alheias (`SREG - COM DIRIGENTE MÁXIMO`, `GESTORES - DOCS SREG`, `SUPRIMENTO DE FUNDOS`, `SFIN - ajuste`, `PCM - SMI`, `SLC 2 - Cancelamentos de RP` sem contrato/passagem, boletim, escala, férias, licença, transmissão/assunção de cargo etc.). Oculto por padrão em todas as visões operacionais e sem alertas/atribuições.
- **Sinalização `na_minha_caixa` (SILOMS):** em `scont-agent/plugins/siloms.py`, `na_minha_caixa = true` só é gravado quando o subprocesso está na grid da caixa **e** seu `setor_atual` pertence efetivamente à Subseção de Contratos (não basta aparecer na grid `aqs01104w` por perfil colateral de `SREG`, `PREGOEIROS` ou `SLC-1`).
- **Justificativa assistida por IA:** ao acionar `Justificar com IA` (Edge Function `cockpit-ai`, modo `sugerir_responsavel`), o progresso e os critérios são exibidos com o componente **`reasoning scroll`** (`window.ScontMotion.reasoningMount`).

## 5. Regra de Escalonamento da Equipe (Exclusão da Chefia)
- **1T Int Dornas** (papel `gestor` / chefia) é **excluído** de todos os cálculos de escalonamento, alertas de sobrecarga, balanceamento de carga na redistribuição e rankings de volume de tarefas (`isExcludedFromEscalation` / `getOperationalTeam`).
- A gestão/supervisão coordena todos os fluxos e executa as demandas mais complexas; contabilizar suas tarefas nos indicadores de rotina distorce a leitura de carga da seção.
- O painel de equipe e o card **Distribuição da equipe** exibem nota discreta explicitando essa regra.

## Validação automatizada
Execute da raiz do repositório:
```bash
_tools/check-business-rules.py
```
