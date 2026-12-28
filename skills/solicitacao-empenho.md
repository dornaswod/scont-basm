# Solicitação de Empenho, Reforço e Anulação (`scont-basm`)

Fluxo completo para solicitar **Empenho**, **Reforço** ou **Anulação** a partir do Hub da **Subseção de Contratos / BASM** (`+ Novo → Empenho`, `window.SCONT_NEW_EMPENHO` em `cockpit.js`), integrado ao `scont-agent` (`request_empenho`) e ao `siloms-cli` (`request-empenho`).

## 1. Regras obrigatórias de UI e nomenclatura
- **Rótulo obrigatório:** usar sempre **"Crédito Disponível"** em toda a interface onde o SILOMS utiliza `"Indicador de Lotação"` ou `"Lotação"`.
- **Segurança contra erro humano (campo Valor):** ao selecionar um contrato ou alternar entre Empenho, Reforço e Anulação, o sistema pré-preenche todos os campos compatíveis com base na última solicitação/empenho daquele contrato (`siloms_empenhos`), **exceto o campo de Valor**, que deve vir **sempre em branco** e receber **foco automático** (`empFocusValorInput`).
- **Aviso de reaproveitamento:** exibir aviso discreto indicando a data e o número da solicitação anterior usada como base (`"Campos preenchidos com base na última solicitação de [data] ([número]). Informe apenas o novo valor."`).
- **Padrão visual e animações (`window.ScontMotion`):**
  - Seletor pesquisável dos 108 contratos e seletores de Crédito Disponível / Nota de Empenho com `flipping chevron` (`.mo-chev`).
  - Alternância entre `Empenho`, `Reforço` e `Anulação` usando `ease-out resize` (`window.ScontMotion.resize`).
  - Acompanhamento em tempo real das 5 etapas via `reasoning scroll` (`window.ScontMotion.reasoningMount`) alimentado pelos eventos `[EMPENHO][ETAPA k/5]` em `cockpit_logs`.
  - Notificação de conclusão via `stacking banner` (`window.ScontMotion.pushBanner`).

## 2. Mapa de campos reais no SILOMS

### A) Nova Solicitação – Contratos (`aqs08001wse?` → `aqs08040wse`)
| Campo na UI do Hub | Campo real no SILOMS | Seletor DOM | Obrigatório | Observação |
|---|---|---|---|---|
| Unidade Requisitante | UG Requisitante | `#vSG_UNIDADE` | Sim | Padrão `BASM` |
| Projeto | Projeto | `#PROMPT_PROJ` → `buscaprojetosectt` (`#vCD_PROJETO`, `#vSG_PROJETO`) | Sim | `TU` (Gestão de Contratos) ou `SA` (Saúde) |
| Valor Total (R$) | Valor Total | `#vVL_A_EMPENHAR` | Sim | Sempre em branco na UI; foco automático |
| Quantidade | Qtd | `#vQT_REQUISICAO` | Fixo (`1,00`) | Somente leitura (`disabled`) no SILOMS |
| Natureza de Despesa | Natureza Despesa | `#vCD_NATUREZA_REQ` | Sim | 6 dígitos (ex.: `339039`) |
| Subelemento | Subelemento | `#vCD_SUB_ELEMENTO_REQ` | Sim | 2 dígitos (ex.: `50`) |
| Crédito Disponível | Indicador de Lotação | `#PROMPT_NR_DIGITO` → `aqs01031w2` (`#vWNR_DIGITO`) | Sim | Campo `#vWNR_DIGITO` é `disabled`; obrigatório usar o modal `#PROMPT_NR_DIGITO` |
| Descrição da Requisição | Descrição | `#vDS_REQUISICAO` | Sim | Até 4000 caracteres |
| Observação da Solicitação | Obs Solict Empenho | `#vTX_OBS_OC_PRE` | Opcional | Até 4000 caracteres |

### B) Nova Solicitação de Reforço / Anulação (`aqs05054w?,S` → `aqs05055w?S` → `aqs05056w`)
| Campo na UI do Hub | Campo real no SILOMS | Seletor DOM | Obrigatório | Observação |
|---|---|---|---|---|
| Nota de Empenho de Origem | Empenho / Identificador | `#vNR_NOTA_EMPENHO` / `#vNR_ORDEM_COMPRA` | Sim | Abre `EVREFORCARLINK.CLICK` (`R`) ou `EVANULARLINK.CLICK` (`A`) |
| Ajuste no Valor Unitário | Valor Ajuste do Valor Unitário* | `#vVALOR_UNITARIO_AJUSTE_0001` | Exclusivo* | Regra do SILOMS: usar apenas valor OU quantidade |
| Ajuste de Quantidade | Ajuste de Quantidade* | `#vQT_AJUSTE_0001` | Exclusivo* | Nunca preencher ambos na mesma linha |
| Recálculo ao vivo | Calculadora | `#vCALCULADORA_0001` | Automático | Recalcula `Ajuste Total` e `Total Ajustado` antes da conferência |
| Observação e Justificativa | Observação | `#vTX_OBS_OC_PRE` | Recomendado | Até 4000 caracteres |

## 3. Protocolo obrigatório de `--dry-run` (Modo Teste)
1. O botão principal da tela envia sempre `cockpit_jobs` com `action: "request_empenho"` e `mode: "dry_run"`.
2. O `siloms-cli` preenche todos os campos no SILOMS, imprime os valores efetivamente lidos do DOM (`[EMPENHO][CONFERÊNCIA]`) e salva um screenshot completo **antes** de clicar em `BUTTON1` (`Solicitar Empenho`) ou `BUTTONGERARSOLICITACAO` (`Reforçar`/`Anular`).
3. O `scont-agent` publica o screenshot no bucket privado `cockpit-files` (URL assinada temporária) e devolve o job em `awaiting_approval`.
4. O envio definitivo (`mode: "execute"`) só pode ser disparado após conferência explícita via `cockpit_approve_and_enqueue_execute`.
