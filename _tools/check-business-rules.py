#!/usr/bin/env python3
"""Valida as regras de negocio consolidadas do Hub SCONT (somente leitura).

Comprova:
1. Aposentadoria da Planilha SCONT como fonte de consulta (SILOMS-first).
2. Filtro por Tipo de Contrato na aba Contratos com os 11 tipos oficiais da CCO e flipping chevron.
3. Criacao de Novo Subprocesso com Responsavel (Unidade do ePAG) padrao 3770023927 e troca dinamica (UI + siloms-cli --dry-run).
4. Sugestao inteligente de responsavel (Sgt Pompeo juridico vs Sgt Aguiar operacional) e reasoning scroll.
5. Exclusao do 1T Int Dornas (gestor/chefia) no escalonamento, balanceamento de carga e rankings.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

EXPECTED_CCO_TYPES = [
    "Credenciamento",
    "Despesa – Continuado – GSAU",
    "Despesa – Serviço sob demanda",
    "Despesa – Continuado",
    "4º/1º GCC",
    "Despesa – Serviço Público",
    "Despesa – Serviços de Engenharia",
    "Receita – Cessão Onerosa",
    "Despesa – Agricultura familiar",
    "Obra",
    "Receita – Cessão Não-onerosa",
]


def run_node_tests(root: Path) -> list[str]:
    node = shutil.which("node")
    if not node:
        return ["[FAIL] node nao encontrado no PATH para validar regras JS."]

    test_js = r"""
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = process.argv[2];
const expectedTypes = JSON.parse(process.argv[3]);
const failures = [];
const ok = [];

function assert(cond, msg) {
  if (!cond) failures.push('[FAIL] ' + msg);
  else ok.push('[OK] ' + msg);
}

// ---------- 1 & 2: Test hub-siloms.js (Planilha SCONT retired + CCO contract type filter) ----------
const hubCode = fs.readFileSync(path.join(root, 'hub-siloms.js'), 'utf8');
assert(!/Planilha da Subse[cç][aã]o/i.test(hubCode), 'hub-siloms.js sem rotulo legado "Planilha da Subsecao"');
assert(!/planilha e painel da Subse[cç][aã]o/i.test(hubCode), 'hub-siloms.js sem rotulo legado "planilha e painel"');
assert(!/empresa_planilha/.test(hubCode), 'hub-siloms.js sem dependencia de empresa_planilha');

const mockDoc = {
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
  addEventListener: () => {},
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, dataset: {} }),
  body: { appendChild() {} },
};
const hubCtx = {
  window: {},
  document: mockDoc,
  console,
  setTimeout,
  clearTimeout,
  requestAnimationFrame: (fn) => fn(),
  localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } },
  CSS: { escape: (s) => String(s) },
  FormData: function() {},
};
hubCtx.window = hubCtx;
hubCtx.window.SCONT_COCKPIT_HOST = { ui: { tab: 'siloms_hub' }, state: { processes: [], team: [] }, showToast() {} };
vm.runInNewContext(hubCode, hubCtx, { filename: 'hub-siloms.js' });

const ch = hubCtx.window.SCONT_SILOMS_HUB._contratosHelpers;
assert(Boolean(ch), 'hub-siloms.js expoe _contratosHelpers');
assert(
  JSON.stringify(ch.CONTRACT_TYPES_CCO) === JSON.stringify(expectedTypes),
  `Taxonomia CCO exata com ${expectedTypes.length} tipos de contrato`
);

const sampleContratos = [
  { numero_contrato: '006/BASM/2021', fornecedor: 'TELEFONICA BRASIL S.A.', objeto: 'Telefonia movel', status: 'Vigente', raw: { origem: 'siloms' }, meta_gestao: { tipo_contrato: 'Despesa – Serviço Público' } },
  { numero_contrato: '011/BASM-ESSM/2021', fornecedor: 'SAPRA LANDAUER', objeto: 'Dosimetria', status: 'Vigente', raw: { origem: 'siloms' }, meta_gestao: { tipo_contrato: 'Despesa – Continuado – GSAU' } },
  { numero_contrato: '999/BASM/2020', fornecedor: 'LEGADO PLANILHA', objeto: 'Antigo', status: 'Planilha SCONT', raw: { origem: 'planilha_scont' }, meta_gestao: { tipo_contrato: 'Obra' } },
];

assert(ch.isLegacyPlanilhaContrato(sampleContratos[2]) === true, 'Detecta contrato legado da Planilha SCONT');
assert(ch.isLegacyPlanilhaContrato(sampleContratos[0]) === false, 'Aceita contrato consolidado do SILOMS');

const filteredAll = ch.filterContratosList(sampleContratos, { cttTipo: 'all', cttFilter: 'all', q: '' });
assert(filteredAll.length === 2, 'Lista principal exclui registros legados da Planilha SCONT (2 de 3)');

const filteredPub = ch.filterContratosList(sampleContratos, { cttTipo: 'Despesa – Serviço Público', cttFilter: 'all', q: '' });
assert(filteredPub.length === 1 && filteredPub[0].numero_contrato === '006/BASM/2021', 'Filtro por tipo "Despesa – Serviço Público" retorna exatamente o contrato correspondente');

const filteredCombined = ch.filterContratosList(sampleContratos, { cttTipo: 'Despesa – Serviço Público', cttFilter: 'all', q: 'sapra' });
assert(filteredCombined.length === 0, 'Filtro por tipo integrado a busca textual combina ambos criterios');

ch.setStateForTest({ contratos: filteredAll, cttTipo: 'all', q: '' });
const cttHtml = ch.renderContratosTab();
assert(cttHtml.includes('sh-ctt-tipo-dd') && cttHtml.includes('mo-chev') && cttHtml.includes('Tipo de contrato:'), 'Aba Contratos renderiza dropdown Tipo de contrato com flipping chevron (.mo-chev)');

// ---------- S03: Vigência real por data_final + 5 etapas de encerramento ----------
const refS03 = new Date(2026, 11, 30);
const cttVenc81 = { numero_contrato: '030/BASM/2023', pag: '67273.000001/2026-01', data_final: '10/10/2026', prazo_vigencia_dias: 0, status: 'Vigente' };
const vinfo81 = ch.getContractVigenciaInfo(cttVenc81, refS03);
assert(vinfo81.vencido === true && vinfo81.dias < 0 && vinfo81.venceHoje === false, 'Contrato vencido calcula dias negativos por data_final ignorando prazo_vigencia_dias=0');
assert(vinfo81.label === 'Vencido há 2 meses e 21 dias', `Vencido há mais de 60 dias usa meses e dias (${vinfo81.label})`);
assert(!/Vence hoje/.test(vinfo81.label), 'Contrato vencido nunca exibe "Vence hoje"');
const vinfo29 = ch.getContractVigenciaInfo({ numero_contrato: '031/BASM/2024', data_final: '01/12/2026', prazo_vigencia_dias: 0 }, refS03);
assert(vinfo29.label === 'Vencido há 29 dias', `Vencido há até 60 dias usa dias corridos (${vinfo29.label})`);
const cttHoje = ch.getContractVigenciaInfo({ numero_contrato: '032/BASM/2024', data_final: '30/12/2026', prazo_vigencia_dias: 0 }, refS03);
assert(cttHoje.venceHoje === true && cttHoje.label === 'Vence hoje', 'Vence hoje apenas quando data_final é realmente hoje');

const ctxBaseS03 = { referenceDate: refS03, fin360: {}, links: { allProcs: [] }, processes: [], events: [], sigadaerDocs: [], zimbraMessages: [] };
const clo0 = hubCtx.window.SCONT_SILOMS_HUB.evaluateContractClosureStage(cttVenc81, ctxBaseS03);
assert(Boolean(clo0) && clo0.stages.length === 5 && clo0.stages[0].completado === true, 'Motor de encerramento expõe 5 etapas e conclui etapa 1 para contrato vencido');
assert(clo0.pendingLabel === 'Pendente: providenciar Ofício ao fiscal e cobrar o Termo de Encerramento', `Etapa 2 sem provocação (${clo0.pendingLabel})`);
const clo1 = hubCtx.window.SCONT_SILOMS_HUB.evaluateContractClosureStage(cttVenc81, { ...ctxBaseS03, sigadaerDocs: [{ assunto: 'Ofício 12 ao fiscal solicitando encerramento contratual' }] });
assert(clo1.provoked === true && clo1.pendingLabel === 'Pendente: cobrar Termo de Encerramento do fiscal', `Etapa 2 após Ofício/e-mail ao fiscal (${clo1.pendingLabel})`);
const clo2 = hubCtx.window.SCONT_SILOMS_HUB.evaluateContractClosureStage(cttVenc81, {
  ...ctxBaseS03,
  processes: [{ doc: '1', nome: 'Encerramento contratual', despachoTexto: 'Termo de Encerramento assinado pelo fiscal recebido' }],
});
assert(clo2.stages[1].completado === true && clo2.pendingLabel === 'Pendente: elaborar Relatório Final no SILOMS', `Etapa 3 após Termo do fiscal (${clo2.pendingLabel})`);
const clo3 = hubCtx.window.SCONT_SILOMS_HUB.evaluateContractClosureStage(cttVenc81, {
  ...ctxBaseS03,
  processes: [{ doc: '1', nome: 'Encerramento contratual', despachoTexto: 'Termo de Encerramento assinado pelo fiscal recebido; Relatório Final elaborado e inserido no SILOMS' }],
});
assert(clo3.stages[2].completado === true && clo3.pendingLabel === 'Pendente: assinatura do Cel (Ordenador de Despesas)', `Etapa 4 após Relatório Final (${clo3.pendingLabel})`);
const clo4 = hubCtx.window.SCONT_SILOMS_HUB.evaluateContractClosureStage(cttVenc81, {
  ...ctxBaseS03,
  processes: [{ doc: '1', nome: 'Encerramento contratual', despachoTexto: 'Termo de Encerramento assinado pelo fiscal; Relatório Final elaborado e inserido no SILOMS; processo assinado pelo Cel/Ordenador de Despesas' }],
});
assert(clo4.stages[3].completado === true && clo4.pendingLabel === 'Pendente: atualizar sistemas e publicar no PNCP/DOU', `Etapa 5 após assinatura do Cel (${clo4.pendingLabel})`);
const clo5 = hubCtx.window.SCONT_SILOMS_HUB.evaluateContractClosureStage(cttVenc81, {
  ...ctxBaseS03,
  processes: [{ doc: '1', nome: 'Encerramento contratual', despachoTexto: 'Termo de Encerramento assinado pelo fiscal; Relatório Final elaborado e inserido no SILOMS; assinatura do Cel; atualizado no Compras.gov e no SILOMS; publicação no PNCP/DOU' }],
});
assert(clo5.allCompleted === true && clo5.completedCount === 5 && clo5.pendingLabel === 'Encerramento concluído nas 5 etapas', 'Encerramento concluído quando as 5 etapas possuem evidência');

// ---------- 3: Test cockpit.js (Novo Subprocesso Responsavel ePAG 3770023927 + troca dinamica) ----------
const ckCode = fs.readFileSync(path.join(root, 'cockpit.js'), 'utf8');
const ckCtx = {
  window: {},
  document: {
    ...mockDoc,
    documentElement: { dataset: {}, style: { setProperty() {} } },
  },
  console,
  setTimeout,
  clearTimeout,
  requestAnimationFrame: (fn) => fn(),
  addEventListener: () => {},
  removeEventListener: () => {},
  innerWidth: 1280,
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); } },
  CSS: { escape: (s) => String(s) },
  URL,
  navigator: {},
};
ckCtx.window = ckCtx;
ckCtx.window.SCONT_CONFIG = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' };
ckCtx.window.SCONT_COCKPIT_HOST = {
  ui: { tab: 'cockpit' },
  state: {
    processes: [],
    team: [
      { id: 'u-dornas', name: '1T Int Dornas', shortName: '1T Int Dornas', role: 'gestor' },
      { id: 'u-pompeo', name: 'Sgt Pompeo', shortName: 'Sgt Pompeo', role: 'efetivo' },
      { id: 'u-aguiar', name: 'Sgt Aguiar', shortName: 'Sgt Aguiar', role: 'efetivo' },
    ],
  },
  showToast() {},
};
vm.runInNewContext(ckCode, ckCtx, { filename: 'cockpit.js' });

const nsApi = ckCtx.window.SCONT_NEW_SUBPROCESS;
assert(Boolean(nsApi), 'cockpit.js expoe SCONT_NEW_SUBPROCESS');
assert(nsApi.getState().responsavel_epag === '3770023927', 'Novo Subprocesso pre-preenche codigo padrao 3770023927');
assert(nsApi.getState().responsavel_epag_nome === '1T Int Dornas', 'Novo Subprocesso identifica padrao 1T Int Dornas');
const switched = nsApi.setResponsavelEpag('1234567890', 'Sgt Pompeo', { id: 'u-pompeo' });
assert(switched.responsavel_epag === '1234567890' && switched.responsavel_epag_nome === 'Sgt Pompeo', 'Novo Subprocesso permite troca dinamica do Responsavel (Unidade do ePAG)');
assert(ckCode.includes('ns-resp-epag-dd') && ckCode.includes('mo-chev') && ckCode.includes('responsavel_epag: responsavelEpag'), 'Modal Novo Subprocesso usa flipping chevron e envia responsavel_epag no payload');

// ---------- S03: Alerta inteligente de subelemento (obras/reforma/engenharia) ----------
const empHelpers = ckCtx.window.SCONT_NEW_EMPENHO._helpers;
const cttObraPaiol = {
  numero_contrato: '040/BASM/2025',
  objeto: 'OBRA PARA REFORMA DO PAIOL 01 DA BASE AÉREA DE SANTA MARIA',
  meta_gestao: { tipo_contrato: 'Obra' },
  fornecedor: 'Construtora Exemplo',
};
const compObra = empHelpers.empEvaluateSubelementoCompatibility('91 - OBRAS EM ANDAMENTO', cttObraPaiol);
assert(compObra.status === 'ok' && /Compatível com o objeto/.test(compObra.label), 'Subelemento 91 OBRAS EM ANDAMENTO fica compatível com contrato de obra/reforma do paiol');
const cttLimpeza = { numero_contrato: '041/BASM/2025', objeto: 'SERVIÇOS DE LIMPEZA E CONSERVAÇÃO PREDIAL', meta_gestao: { tipo_contrato: 'Despesa – Continuado' }, fornecedor: 'Limpa Ltda' };
const compDivergente = empHelpers.empEvaluateSubelementoCompatibility('91 - OBRAS EM ANDAMENTO', cttLimpeza);
assert(compDivergente.status === 'warn', 'Subelemento de obras continua em alerta para contrato de limpeza sem evidência de obra');
empHelpers.empPatchState({ descricao: 'Reforma do paiol da BASM', natureza: '339039', subelemento: '91' });
const cttEscritorio = { numero_contrato: '042/BASM/2025', objeto: 'FORNECIMENTO DE MATERIAL DE ESCRITÓRIO', meta_gestao: { tipo_contrato: 'Despesa – Continuado' }, fornecedor: 'Papelaria Ltda' };
const compReq = empHelpers.empEvaluateSubelementoCompatibility('91 - OBRAS EM ANDAMENTO', cttEscritorio);
assert(compReq.status === 'ok', 'Compatibilidade considera descrição da requisição e natureza de despesa, não apenas o objeto do contrato');
empHelpers.empPatchState({ descricao: '', natureza: '', subelemento: '' });

// ---------- 4 & 5: Test index.html inline script (Pompeo vs Aguiar + Reasoning Scroll + Dornas exclusion) ----------
const idxHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scriptMatch = idxHtml.match(/<script>\s*\/\* =+\s*CONFIGURAÇÃO SUPABASE[\s\S]*?<\/script>/);
assert(Boolean(scriptMatch), 'Bloco principal de script localizado em index.html');

if (scriptMatch) {
  const inlineJs = scriptMatch[0].replace(/^<script>/, '').replace(/<\/script>$/, '');
  const idxCtx = {
    window: {},
    document: {
      ...mockDoc,
      documentElement: { style: { setProperty() {} } },
    },
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => fn(),
    localStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    sessionStorage: { _d: {}, getItem(k) { return this._d[k] || null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    innerWidth: 1280,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    navigator: {},
    URL,
    Blob: function() {},
    MutationObserver: function() { return { observe() {} }; },
    addEventListener: () => {},
  };
  idxCtx.window = idxCtx;
  idxCtx.window.SCONT_CONFIG = { SUPABASE_URL: '', SUPABASE_ANON_KEY: '' };
  vm.createContext(idxCtx);
  vm.runInContext(inlineJs, idxCtx, { filename: 'index.html' });

  const intel = idxCtx.window.SCONT_TEAM_INTEL;
  assert(Boolean(intel), 'index.html expoe SCONT_TEAM_INTEL');

  const team = [
    { id: 'u-dornas', name: '1T Int Dornas', shortName: '1T Int Dornas', role: 'gestor', onLeave: false, completedDays: [1, 2] },
    { id: 'u-pompeo', name: 'Sgt Pompeo', shortName: 'Sgt Pompeo', role: 'efetivo', onLeave: false, completedDays: [2] },
    { id: 'u-aguiar', name: 'Sgt Aguiar', shortName: 'Sgt Aguiar', role: 'efetivo', onLeave: false, completedDays: [1] },
  ];

  // Regra 5: Exclusao 1T Int Dornas no escalonamento
  assert(intel.isExcludedFromEscalation(team[0]) === true, '1T Int Dornas (gestor) excluido do escalonamento');
  assert(intel.isExcludedFromEscalation(team[1]) === false && intel.isExcludedFromEscalation(team[2]) === false, 'Sgt Pompeo e Sgt Aguiar participam do escalonamento operacional');
  const opsTeam = intel.getOperationalTeam(team);
  assert(opsTeam.length === 2 && !opsTeam.some((m) => m.id === 'u-dornas'), 'getOperationalTeam exclui 1T Int Dornas do balanceamento e ranking');

  // Mesmo com tarefas atribuidas, 1T Int Dornas nao gera sobrecarga/escalonamento
  idxCtx.__testTeam = team;
  idxCtx.__testProcs = Array.from({ length: 6 }, (_, i) => ({
    id: `p${i}`, doc: `${1000 + i}`, nome: `Demanda ${i}`, tipo: 'Termo Aditivo', coluna: 'scont', assigneeId: 'u-dornas', diasParado: 1
  }));
  vm.runInContext('state.team = __testTeam; state.processes = __testProcs;', idxCtx);
  const dornasStats = intel.getMemberStats(team[0]);
  assert(dornasStats.excluded === true && dornasStats.overloaded === false, '1T Int Dornas nao entra em sobrecarga mesmo com processos atribuidos');

  // Regra 4: Sugestao Pompeo (juridico) vs Aguiar (operacional)
  const casesLegal = [
    { doc: '1', nome: '2º Termo Aditivo de prorrogação', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [] },
    { doc: '2', nome: 'Reajuste contratual', tipo: 'Apostilamento', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [] },
    { doc: '3', nome: 'Processo contratual', tipo: 'Rotina', cjuStatus: 'aguardando_envio', despachoTexto: 'Encaminhar à CJU para parecer jurídico', historicoSiloms: [] },
    { doc: '4', nome: 'Revisão de minuta jurídica do contrato', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [] },
    { doc: '5', nome: 'Notificação de empresa', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [{ texto: 'Instaurar processo de sanção e penalidade por descumprimento.' }] },
    { doc: '6', nome: 'Instrução jurídica complementar', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [] },
  ];
  for (const c of casesLegal) {
    const sug = intel.suggestAssigneeForProcess(c, team);
    assert(sug.profile === 'juridico' && sug.memberId === 'u-pompeo', `Caso juridico "${c.nome}" sugere Sgt Pompeo`);
  }

  const casesOp = [
    { doc: '10', nome: 'Conferência de Empenho 2026NE001510', fluxo: 'CCO - Conferência de Empenho', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: 'Conferir NE e enviar e-mail ao fiscal.', historicoSiloms: [] },
    { doc: '11', nome: 'Portaria de designação de comissão de fiscalização', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: 'Atualizar portaria no painel.', historicoSiloms: [] },
    { doc: '12', nome: 'Autuação de comprovante no ePAG', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: 'Seguir rotina diária.', historicoSiloms: [] },
  ];
  for (const c of casesOp) {
    const sug = intel.suggestAssigneeForProcess(c, team);
    assert(sug.profile === 'operacional' && sug.memberId === 'u-aguiar', `Caso operacional "${c.nome}" sugere Sgt Aguiar`);
  }

  // Regra 4b: Filtro de relevância — assuntos administrativos alheios à Subseção de Contratos não geram sugestão
  const outOfScopeCases = [
    { doc: '900067', nome: 'TERMO DE TRANSMISSÃO E ASSUNÇÃO DE CARGO - CMDGLOG', fluxo: 'Fluxo Administrativo', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: 'Encaminhado para ciência.', historicoSiloms: [], setorAtual: 'CMDGLOG', ugAtual: 'CMDGLOG', coluna: 'basm' },
    { doc: '900068', nome: 'Boletim Interno nº 42', fluxo: 'Pessoal', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [], setorAtual: 'Pessoal', ugAtual: 'BASM', coluna: 'basm' },
    { doc: '900069', nome: 'Escala de serviço mensal', fluxo: 'Pessoal', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [], setorAtual: 'Pessoal', ugAtual: 'BASM', coluna: 'basm' },
    { doc: '900070', nome: 'Relatório de atividades diversas', fluxo: 'Administrativo', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [], setorAtual: 'OUTRO', ugAtual: 'OUTRA_OM', coluna: 'externo' },
  ];
  for (const c of outOfScopeCases) {
    const sug = intel.suggestAssigneeForProcess(c, team);
    assert(sug.inScope === false && sug.outOfScope === true && sug.memberId === null, `Fora do escopo "${c.nome}" não sugere responsável`);
  }
  const inScopeBySector = intel.suggestAssigneeForProcess(
    { doc: '900071', nome: 'Demanda sem palavra-chave contratual', fluxo: 'Rotina', tipo: 'Rotina', cjuStatus: 'nao_necessita', despachoTexto: '', historicoSiloms: [], setorAtual: 'SCONT', ugAtual: 'BASM', coluna: 'scont' },
    team
  );
  assert(inScopeBySector.inScope === true && inScopeBySector.bucket === 'na_caixa' && inScopeBySector.memberId === 'u-aguiar', 'Subprocesso no setor SCONT permanece em na_caixa (escopo operacional)');
  assert(intel.isSubprocessInScontScope({ nome: 'Conferência de Empenho 2026NE001510 - CONTRATO 030/BASM/2023' }) === true, 'Empenho com vínculo contratual explícito permanece no escopo da Subseção de Contratos');
  assert(intel.isSubprocessInScontScope({ nome: 'TERMO DE TRANSMISSÃO E ASSUNÇÃO DE CARGO - CMDGLOG' }) === false, 'Helper exclui assunção de cargo do escopo da Subseção de Contratos');

  // S03: Filtro de empenhos de ARP/SLC-2 sem vínculo contratual (#898882)
  const arp898882 = {
    doc: '898882',
    pag: '67273.009161/2025-96',
    nome: '07DEZ/26-PR 46/2025-AQUISIÇÃO DE MATERIAIS DE CONSUMO DE PINTURA E HIDRÁULICA-EMPENHO',
    fluxo: 'SLC 2 - Conferência de Nota de Empenho',
    setorAtual: 'SLC-2',
    ugAtual: 'BASM',
    coluna: 'basm',
    historicoSiloms: [
      { setor_ug: 'SLC-2', texto: 'Conferência de Nota de Empenho' },
      { setor_ug: 'GESTOR DE LICITAÇÕES', texto: 'Acompanhamento do certame' },
      { setor_ug: 'ACI-2 - CONF. EMPENHOS', texto: 'Conferência da NE' },
      { setor_ug: 'ACI-2 - CHEFE', texto: 'Chefia ACI-2' },
      { setor_ug: 'ACI-2 - Autuação no EPAG', texto: 'Autuação no EPAG' },
    ],
    etapas: ['ASSESSORIA DE RISCOS CONTRATUAIS', 'GESTOR DE LICITAÇÕES', 'SLC-2', 'ACI-2 - CONF. EMPENHOS', 'ACI-2 - CHEFE', 'SLC-2 (Autuação NE SIAFI)', 'ACI-2 - Autuação no EPAG'],
  };
  const arp898882Scope = intel.classifyScontScope(arp898882);
  assert(arp898882Scope.bucket === 'fora_escopo' && arp898882Scope.inScope === false, 'Caso #898882 (SLC 2 Conferência de NE de ARP sem CCO/contrato) é excluído do Hub');

  const arpPeSemContrato = {
    doc: '898883',
    pag: '67273.009170/2025-10',
    nome: 'PE 12/2026 - ATA DE REGISTRO DE PREÇOS - EMPENHO',
    fluxo: 'SLC 2 - Conferência de Nota de Empenho',
    setorAtual: 'SLC-2',
    ugAtual: 'BASM',
    coluna: 'basm',
    historicoSiloms: [{ setor_ug: 'SLC-2', texto: 'Conferência de NE de ARP' }],
  };
  const arpPeScope = intel.classifyScontScope(arpPeSemContrato);
  assert(arpPeScope.bucket === 'fora_escopo' && arpPeScope.inScope === false, 'Empenho de PE/ARP no SLC 2 sem CCO/contrato fica fora do Hub');

  const neContratoNumero = {
    doc: '900101',
    pag: '67273.000001/2026-01',
    nome: 'EMPENHO NE 2026NE000111 - CONTRATO 030/BASM/2023 - MANUTENÇÃO PREDIAL',
    fluxo: 'SLC 2 - Conferência de Nota de Empenho',
    setorAtual: 'SLC-2',
    ugAtual: 'BASM',
    coluna: 'basm',
    historicoSiloms: [{ setor_ug: 'SLC-2', texto: 'Conferência de NE' }],
  };
  const neContratoNumeroScope = intel.classifyScontScope(neContratoNumero);
  assert(neContratoNumeroScope.bucket === 'acompanhamento' && neContratoNumeroScope.inScope === true, 'Empenho com número de contrato no título continua entrando no Hub');

  const neSectorHist = {
    doc: '900102',
    pag: '67273.000002/2026-02',
    nome: 'EMPENHO DE SERVIÇO CONTINUADO',
    fluxo: 'SLC 2 - Conferência de Nota de Empenho',
    setorAtual: 'SLC-2',
    ugAtual: 'BASM',
    coluna: 'basm',
    historicoSiloms: [{ setor_ug: 'Subseção de Contratos', texto: 'Conferência de empenho contratual' }],
  };
  const neSectorHistScope = intel.classifyScontScope(neSectorHist);
  assert(neSectorHistScope.bucket === 'acompanhamento' && neSectorHistScope.inScope === true, 'Empenho com Subseção de Contratos no histórico continua entrando no Hub');

  const neEtapaCco = {
    doc: '900103',
    pag: '67273.000003/2026-03',
    nome: 'EMPENHO DE CONTRATO DE SERVIÇOS',
    fluxo: 'SLC 2 - Conferência de Nota de Empenho',
    setorAtual: 'SLC-2',
    ugAtual: 'BASM',
    coluna: 'basm',
    etapas: ['SLC-2', 'CCO - Contratos', 'ACI-2 - CONF. EMPENHOS'],
    historicoSiloms: [],
  };
  const neEtapaCcoScope = intel.classifyScontScope(neEtapaCco);
  assert(neEtapaCcoScope.bucket === 'acompanhamento' && neEtapaCcoScope.inScope === true, 'Empenho com etapa prevista no CCO continua entrando no Hub');

  idxCtx.SCONT_SILOMS_HUB = {
    getContratos() {
      return [{ numero_contrato: '033/BASM/2024', pag: '67273.000004/2026-04', status: 'Vigente' }];
    },
  };
  const nePagContrato = {
    doc: '900104',
    pag: '67273.000004/2026-04',
    nome: 'CONFERÊNCIA DE EMPENHO 2026NE000222',
    fluxo: 'SLC 2 - Conferência de Nota de Empenho',
    setorAtual: 'SLC-2',
    ugAtual: 'BASM',
    coluna: 'basm',
    historicoSiloms: [],
  };
  const nePagScope = intel.classifyScontScope(nePagContrato);
  assert(nePagScope.bucket === 'acompanhamento' && nePagScope.inScope === true, 'Empenho com PAG coincidente com contrato cadastrado continua entrando no Hub');
  delete idxCtx.SCONT_SILOMS_HUB;

  // Regra 4c: 4 buckets de competência (na_caixa, acompanhamento, radar_pre_contrato, fora_escopo)
  const cc42 = {
    doc: '888397',
    pag: '67273.006621/2026-13',
    nome: 'CC 42/2026 - AQUISIÇÃO E INSTALAÇÃO DOS ELEVADORES',
    fluxo: '1 - SLC 1 - Pré CJU',
    tipo: 'Rotina',
    cjuStatus: 'nao_necessita',
    setorAtual: 'SETOR SOLICITANTE',
    ugAtual: 'BASM',
    coluna: 'basm',
    diasParado: 94,
    historicoSiloms: [{ setor_ug: 'SLC-1', texto: 'Pré-CJU' }],
  };
  const cc42Scope = intel.classifyScontScope(cc42);
  const cc42Sug = intel.suggestAssigneeForProcess(cc42, team);
  assert(cc42Scope.bucket === 'radar_pre_contrato' && cc42Scope.inScope === false && cc42Scope.shouldAlert === false, 'CC 42/2026 (1 - SLC 1 - Pré CJU, SETOR SOLICITANTE) vai para radar_pre_contrato sem alerta');
  assert(cc42Sug.memberId === null && cc42Sug.inScope === false && cc42Sug.isRadar === true, 'CC 42/2026 no Radar Pré-Contratual não sugere responsável mesmo citando CJU');

  const pregoeiroScope = intel.classifyScontScope({
    doc: '896701',
    nome: 'PR13/2026 - AQUISIÇÃO DE INSTRUMENTOS MUSICAIS',
    fluxo: 'SLC - Pregoeiro - Fase Externa Licitações + LV III',
    setorAtual: 'PREGOEIROS',
    coluna: 'basm',
  });
  assert(pregoeiroScope.bucket === 'radar_pre_contrato' && pregoeiroScope.shouldAlert === false, 'PREGOEIROS vai para radar_pre_contrato sem alerta');

  const sregScope = intel.classifyScontScope({
    doc: '899802',
    nome: 'TERMO DE TRANSMISSÃO E ASSUNÇÃO DE CARGO - ETEC',
    fluxo: 'SREG - COM DIRIGENTE MÁXIMO',
    setorAtual: 'GESTORES - DOCS SREG',
    coluna: 'basm',
  });
  assert(sregScope.bucket === 'fora_escopo' && sregScope.inScope === false, 'GESTORES - DOCS SREG fica em fora_escopo');

  const suprScope = intel.classifyScontScope({
    doc: '888904',
    nome: 'SUPRIMENTO DE FUNDOS - PROJETO DE FALCOARIA',
    fluxo: 'SUPRIMENTO DE FUNDOS',
    setorAtual: 'SLC-2',
    coluna: 'basm',
  });
  assert(suprScope.bucket === 'fora_escopo' && suprScope.inScope === false, 'SUPRIMENTO DE FUNDOS fica em fora_escopo');

  const acompScope = intel.classifyScontScope({
    doc: '890889',
    nome: '1º APOSTILAMENTO CTT 030/BASM/2023',
    fluxo: 'CCO - Alteração contratual',
    setorAtual: 'FISCAL DE CONTRATO',
    coluna: 'basm',
    historicoSiloms: [{ setor_ug: 'Célula de Contratos', texto: 'Encaminhado ao fiscal.' }],
  });
  assert(acompScope.bucket === 'acompanhamento' && acompScope.inScope === true && acompScope.isActiveInbox === false, 'Processo já tramitado na SCONT vai para acompanhamento passivo');

  const agriRadarScope = intel.classifyScontScope({
    doc: '891263',
    nome: 'AQUISIÇÃO DE GÊNEROS DA AGRICULTURA FAMILIAR',
    fluxo: 'SLC 1 - Agricultura Familiar - Contrata + Brasil',
    setorAtual: 'SETOR SOLICITANTE',
    temContratoVigentePag: true,
    coluna: 'basm',
  });
  assert(agriRadarScope.bucket === 'radar_pre_contrato' && agriRadarScope.inScope === false, 'Agricultura Familiar sem passagem pela SCONT permanece em radar_pre_contrato');

  assert(idxHtml.includes('radar-pre-card') && idxHtml.includes('A chegar · Radar Pré-Contratual') && idxHtml.includes('ScontMotion.flipAccordion'), 'Quadro renderiza bloco colapsável "A chegar · Radar Pré-Contratual" com flipAccordion');

  assert(idxHtml.includes('ScontMotion.reasoningMount') && idxHtml.includes('team-escalation-note'), 'index.html usa reasoningMount (reasoning scroll) para IA e exibe nota discreta de escalonamento');
}

for (const line of ok) console.log(line);
for (const line of failures) console.log(line);
console.log(`check-business-rules-js: ${failures.length ? 'FAIL' : 'PASS'} (${ok.length} OK, ${failures.length} falhas)`);
process.exit(failures.length ? 1 : 0);
"""

    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
        tf.write(test_js)
        tmp_path = tf.name

    try:
        res = subprocess.run(
            [node, tmp_path, str(root), json.dumps(EXPECTED_CCO_TYPES, ensure_ascii=False)],
            capture_output=True,
            text=True,
        )
        out = (res.stdout or "") + ("\n" + res.stderr if res.stderr else "")
        for line in out.strip().splitlines():
            print(line)
        if res.returncode != 0:
            return ["[FAIL] Validacao JS de regras de negocio falhou."]
        return []
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def run_cli_dryrun_tests(root: Path) -> list[str]:
    cli_path = root.parent / "siloms-cli" / "siloms_cli.py"
    if not cli_path.is_file():
        print("[SKIP] siloms-cli nao localizado ao lado do repositorio; pulando teste CLI --dry-run.")
        return []

    py_bin = root.parent / "scont-agent" / ".venv" / "bin" / "python"
    python_exec = str(py_bin) if py_bin.is_file() else sys.executable
    errors: list[str] = []

    # 1) Default 3770023927
    cmd_default = [
        python_exec, str(cli_path), "create-subprocess",
        "--pag", "67273.005891/2025-18",
        "--nome", "Teste DryRun Padrao ePAG",
        "--tipo", "1",
        "--assunto", "Validacao automatizada de dry-run padrao",
        "--json",
    ]
    res1 = subprocess.run(cmd_default, capture_output=True, text=True)
    if res1.returncode != 0:
        errors.append(f"[FAIL] siloms_cli create-subprocess dry-run padrao falhou: {(res1.stderr or res1.stdout).strip()[:200]}")
    else:
        idx = res1.stdout.find("{")
        data1 = json.loads(res1.stdout[idx:]) if idx >= 0 else {}
        if data1.get("responsavel_epag") == "3770023927" and data1.get("modo") == "dry_run":
            print("[OK] siloms_cli create-subprocess --dry-run padrao retorna responsavel_epag=3770023927")
        else:
            errors.append(f"[FAIL] siloms_cli dry-run padrao retornou responsavel_epag={data1.get('responsavel_epag')!r}")

    # 2) Dynamic override
    cmd_dyn = [
        python_exec, str(cli_path), "create-subprocess",
        "--pag", "67273.005891/2025-18",
        "--nome", "Teste DryRun Dinamico ePAG",
        "--tipo", "C",
        "--assunto", "Validacao automatizada de troca dinamica",
        "--responsavel-epag", "9988776655",
        "--responsavel-epag-nome", "Sgt Pompeo",
        "--json",
    ]
    res2 = subprocess.run(cmd_dyn, capture_output=True, text=True)
    if res2.returncode != 0:
        errors.append(f"[FAIL] siloms_cli create-subprocess dry-run dinamico falhou: {(res2.stderr or res2.stdout).strip()[:200]}")
    else:
        idx = res2.stdout.find("{")
        data2 = json.loads(res2.stdout[idx:]) if idx >= 0 else {}
        if data2.get("responsavel_epag") == "9988776655" and data2.get("responsavel_epag_nome") == "Sgt Pompeo":
            print("[OK] siloms_cli create-subprocess --dry-run dinamico aplica responsavel_epag=9988776655 (Sgt Pompeo)")
        else:
            errors.append(f"[FAIL] siloms_cli dry-run dinamico retornou {data2!r}")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Valida regras de negocio SCONT: aposentadoria Planilha SCONT, tipos CCO, ePAG 3770023927, Pompeo/Aguiar e exclusao 1T Int Dornas."
    )
    parser.add_argument("root", nargs="?", default=str(ROOT), help="Raiz do repositorio scont-basm.")
    args = parser.parse_args()
    root = Path(args.root).resolve()

    errors = []
    errors.extend(run_node_tests(root))
    errors.extend(run_cli_dryrun_tests(root))

    for e in errors:
        print(e)
    status = "FAIL" if errors else "PASS"
    print(f"check-business-rules: {status} ({len(errors)} falhas)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
