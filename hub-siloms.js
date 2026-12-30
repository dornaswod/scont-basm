/* ============================================================================
 * SCONT HUB — MÓDULO GESTÃO SILOMS (CONTROLE INTEGRADO DE CONTRATOS)
 * - Contratos (Liquid Glass Executivo + Comissões/Fiscais + Consulta por Pessoa
 *              + TODOS os subprocessos em tramitação + Empenhos + NFs + RSC)
 * - Diligências (Automação de Reajustes e Prorrogações + E-mail Zimbra + Log)
 * - Empenhos (Solicitações, Anulação/Reforço, Assinaturas e Fluxo configurável)
 * - Liquidação (Pipeline oficial de 7 etapas até 2ª assinatura OD -> Paga)
 * - Lotação / IL (Detalhamento com Observação + Omitir/Restaurar persistido)
 * - Assinaturas Pendentes (exibido exclusivamente na Visão Geral do Gestor)
 * Vanilla JS puro · Estilo Liquid Glass · Supabase Realtime
 * ========================================================================== */
(function () {
  "use strict";

  const LIQ_STAGES = [
    { num: 1, short: "Comissão Rec.", label: "1. Comissão de Recebimento" },
    { num: 2, short: "ACI (1ª)", label: "2. ACI (1ª análise)" },
    { num: 3, short: "OD (1ª)", label: "3. OD (1ª assinatura)" },
    { num: 4, short: "Gestor Mat. / CPR", label: "4. Gestor de Material (até CPR)" },
    { num: 5, short: "ACI (2ª)", label: "5. ACI (2ª análise)" },
    { num: 6, short: "Finanças / OB", label: "6. Gestor de Finanças (até OB)" },
    { num: 7, short: "OD (2ª)", label: "7. OD (2ª assinatura)" },
  ];

  // Taxonomia oficial de tipos de contrato levantada em "CONTROLE DE CONTRATOS – CCO" (01_TIPOS_CONTRATOS)
  const CONTRACT_TYPES_CCO = [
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
  ];

  const hs = {
    loaded: false,
    loading: false,
    subtab: "contratos", // contratos | financeiro | ritos (aliases legados redirecionam automaticamente)
    finLens: "assinaturas", // assinaturas | empenhos | creditos | liquidacao
    sigFilter: "all", // all | p1 | GL | ACI | OD
    liqOnly15d: false,
    dossieSections: { resumo: true, empenhos: true, liquidacoes: false, vinculos: false },
    returnToContext: null,
    q: "",
    cttView: "lista", // lista | pessoas
    cttFilter: "all", // all | v90 | falta_assinar | liq15d | rsc | pend | sem_meta
    cttTipo: "all", // all | <CONTRACT_TYPES_CCO> | __sem_tipo__
    cttTipoOpen: false,
    personQuery: "",
    selectedPerson: "",
    empYear: "", // "" (auto: exercício mais recente) | "2026" | "2027" | "Sem exercício" | "all"
    empYearManual: false,
    empFilter: "empenho", // empenho | movimentacoes | solicitacao_pendente | anulacao_reforco | pendente_assinatura | subprocessos | solicitacao
    liqStage: "andamento", // andamento | 1..7 | pagas | cpr | todas
    lotMode: "vinculados", // vinculados | compativeis | todos | omitidos
    dilFilter: "radar", // radar | pendentes | historico
    dilSubFilter: "pendentes", // pendentes | historico (usado dentro de Ritos & Diligências)
    expandedCtt: "",
    mobileDetailOpen: false,
    mobileLevel: "home",
    mobileSearchCollapsed: false,
    mobileFiltersExpanded: false,
    mobileListScroll: 0,
    expandedIl: "",
    expandedEmp: "",
    expandedLiq: "",
    editingMetaCtt: "",
    creatingCtt: false,
    composingDil: null, // { numero_contrato, tipo_alerta, fiscal, email_destino, providencia, prazo, assunto, corpo, observacoes }
    showLotConfig: false,
    showFlowConfig: false,
    contratos: [],
    fin360ByContrato: new Map(),
    fin360Loaded: false,
    empPipeline: [],
    empPipelineLoaded: false,
    contratoRawCache: {},
    contratoRawPending: {},
    comissoesByContrato: {},
    empenhos: [],
    fornecedoresByCode: new Map(),
    liquidacao: [],
    lotacao: [],
    entityLinks: [],
    entityLinksAvailable: true,
    diligencias: [],
    assinaturas: { usuario_sessao: "", unidade_sessao: "BASM", total: 0, itens: [] },
    homeAlertas: { usuario_sessao: "", unidade_sessao: "BASM", cards: [] },
    config: {
      fluxo_empenhos_contratos: "SLC 2 - CCO - Conferência de empenho de contratos",
      pis_contratos: ["CP063100200", "CP063100600"],
      acoes_extras: ["212B", "219D", "SISHT"],
      excluir_gsau: true,
      ils_omitidos: [],
      diligencia_dias_prorrogacao: 90,
      diligencia_dias_reajuste: 60,
    },
    updatedAt: null,
    channel: null,
  };

  function host() { return window.SCONT_COCKPIT_HOST || {}; }
  function sb() { return host().sb || null; }
  function esc(v) {
    return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function norm(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }
  function normCompact(v) {
    return norm(v).replace(/[\s\-._/]+/g, "");
  }
  function fmtBRL(n) {
    const num = Number(n || 0);
    return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
  }
  function fmtBRLCompact(n) {
    const num = Number(n || 0);
    if (Math.abs(num) >= 1e6) return `R$ ${(num / 1e6).toFixed(2).replace(".", ",")} mi`;
    if (Math.abs(num) >= 1e3) return `R$ ${(num / 1e3).toFixed(1).replace(".", ",")} mil`;
    return fmtBRL(num);
  }
  function toast(msg) {
    if (host().showToast) host().showToast(msg);
  }
  function isCurrentTab() {
    return host().ui?.tab === "siloms_hub";
  }
  function isCurrentUserGestor() {
    const h = host();
    if (typeof h.isGestor === "function") return Boolean(h.isGestor());
    if (typeof window !== "undefined" && typeof window.isGestor === "function") return Boolean(window.isGestor());
    const role = String(h.state?.userProfile?.role || h.state?.role || "").toLowerCase();
    return role === "gestor" || role === "admin" || role === "chefe";
  }
  const SF_FALLBACK_PATHS = {
    "file-text": '<path d="M14 2H6.5A2.5 2.5 0 0 0 4 4.5v15A2.5 2.5 0 0 0 6.5 22h11a2.5 2.5 0 0 0 2.5-2.5V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h6"/>',
    "credit-card": '<rect x="2.5" y="5.5" width="19" height="13" rx="2.5"/><path d="M2.5 10h19"/><path d="M6.5 14.5h4"/>',
    "bell": '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
    "activity": '<path d="M22 12h-4l-3 8-6-16-3 8H2"/>',
    "coins": '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v9"/><path d="M9.5 10c0-1.1 1.1-2 2.5-2s2.5.9 2.5 2-1.1 2-2.5 2-2.5.9-2.5 2 1.1 2 2.5 2 2.5-.9 2.5-2"/>',
    "clock": '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    "users": '<circle cx="9" cy="8" r="3.5"/><path d="M3 19.5a6 6 0 0 1 12 0"/><circle cx="16.5" cy="8.5" r="2.5"/><path d="M16.5 14a5 5 0 0 1 4.5 5.5"/>',
    "alert-circle": '<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none"/>',
    "mail": '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>',
    "chevron-left": '<path d="m15 18-6-6 6-6"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    "chevron-up": '<path d="m18 15-6-6-6 6"/>',
    "refresh": '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    "filter": '<path d="M4 6h16"/><path d="M7 12h10"/><path d="M10 18h4"/>',
    "sliders": '<path d="M4 7h16"/><circle cx="9" cy="7" r="2"/><path d="M4 17h16"/><circle cx="15" cy="17" r="2"/>',
    "search": '<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>',
    "edit": '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
    "check": '<path d="M20 6 9 17l-5-5"/>',
    "check-circle": '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>',
    "link": '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    "tab-sigadaer": '<path d="M3 21h18"/><path d="M5 21V9.5"/><path d="M9.5 21V9.5"/><path d="M14.5 21V9.5"/><path d="M19 21V9.5"/><path d="M2.5 9.5 12 3.5l9.5 6Z"/>',
    "layers": '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
  };
  function sfIcon(name, size = 15, stroke = 1.65, cls = "") {
    if (window.SCONT_ICONS && typeof window.SCONT_ICONS.has === "function" && window.SCONT_ICONS.has(name)) {
      return window.SCONT_ICONS.icon(name, { size, stroke, className: cls });
    }
    const body = SF_FALLBACK_PATHS[name] || SF_FALLBACK_PATHS["file-text"];
    const clsAttr = cls ? ` class="${esc(cls)}"` : "";
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"${clsAttr} aria-hidden="true">${body}</svg>`;
  }
  function getEmpenhoBadgeMeta(e) {
    if (!e) return null;
    const ne = String(e.ne || "").trim().toUpperCase();
    const id = String(e.identificador || "").trim().toUpperCase();
    const tr = String(e.tipo_registro || "").trim().toLowerCase();
    if (/^\d{2}M/i.test(id) || tr === "anulacao_reforco") {
      return { cls: "hs-emp-badge-26m", label: "Solicitação de Anulação/Reforço" };
    }
    if ((/^\d{2}S/i.test(id) && tr !== "empenho" && !/^\d{4}NE/i.test(ne)) || tr === "solicitacao" || tr === "pendente_assinatura") {
      return { cls: "hs-emp-badge-26s", label: "Solicitação de Empenho" };
    }
    if (/^\d{4}NE/i.test(ne) || /^\d{2}E/i.test(id) || tr === "empenho") {
      return { cls: "hs-emp-badge-26e", label: "Empenho" };
    }
    return null;
  }
  function renderEmpenhoTypeBadge(e) {
    const meta = getEmpenhoBadgeMeta(e);
    if (!meta) return "";
    return `<span class="sh-pill ${meta.cls}">${esc(meta.label)}</span>`;
  }
  function renderHubSearch(id, value, placeholder, onInputExpr, onEnterExpr) {
    if (window.SCONT_MOTION && typeof window.SCONT_MOTION.renderMorphSearch === "function") {
      return window.SCONT_MOTION.renderMorphSearch({
        id,
        value,
        placeholder,
        buttonLabel: "Buscar",
        onInputExpr,
        onEnterExpr: onEnterExpr || "",
        ariaLabel: placeholder,
      });
    }
    const keydownAttr = onEnterExpr ? ` onkeydown="if(event.key==='Enter'){event.preventDefault();${onEnterExpr}}"` : "";
    return `<input type="search" class="ck-input sh-search" placeholder="${esc(placeholder)}" value="${esc(value)}" oninput="${onInputExpr}"${keydownAttr} />`;
  }

  function normalizeSubtab(rawTab) {
    const t = String(rawTab || "").trim().toLowerCase();
    if (t === "contratos") return { subtab: "contratos" };
    if (t === "financeiro") return { subtab: "financeiro" };
    if (t === "empenhos") return { subtab: "financeiro", finLens: "empenhos" };
    if (t === "lotacao" || t === "creditos") return { subtab: "financeiro", finLens: "creditos" };
    if (t === "liquidacao") return { subtab: "financeiro", finLens: "liquidacao" };
    if (t === "assinaturas") return { subtab: "financeiro", finLens: "assinaturas" };
    if (t === "ritos" || t === "eventos") return { subtab: "ritos", ritoFilter: "ativos" };
    if (t === "diligencias") return { subtab: "ritos", ritoFilter: "radar" };
    return { subtab: "contratos" };
  }

  function applySubtabRoute(rawTab, opts = {}) {
    const mapped = normalizeSubtab(rawTab);
    hs.subtab = mapped.subtab;
    if (opts.finLens) hs.finLens = opts.finLens;
    else if (mapped.finLens) hs.finLens = mapped.finLens;
    if (mapped.ritoFilter && window.SCONT_EVENTOS && typeof window.SCONT_EVENTOS.setFilter === "function" && !opts.preserveRitoFilter) {
      if (rawTab === "diligencias") window.SCONT_EVENTOS.setFilter(opts.dilFilter === "pendentes" || opts.dilFilter === "historico" ? "diligencias" : "radar");
      else if (rawTab === "eventos") window.SCONT_EVENTOS.setFilter("ativos");
    }
    return mapped;
  }

  function renderCurrentResultsHTML() {
    if (hs.subtab === "contratos") {
      return hs.cttView === "pessoas" ? renderConsultaPessoasResultsHTML() : renderContratosListHTML();
    }
    if (hs.subtab === "financeiro") {
      if (hs.finLens === "assinaturas") return renderAssinaturasPipelineListHTML();
      if (hs.finLens === "empenhos") return renderEmpenhosListHTML();
      if (hs.finLens === "liquidacao") return renderLiquidacaoListHTML();
      return renderLotacaoListHTML();
    }
    if (hs.subtab === "ritos" && window.SCONT_EVENTOS?.renderTab) return window.SCONT_EVENTOS.renderTab();
    return renderDiligenciasHistoryHTML();
  }

  function updateResultsOnly() {
    if (!isCurrentTab()) return;
    if (hs.subtab === "ritos") {
      rerender();
      return;
    }
    const isPeople = hs.subtab === "contratos" && hs.cttView === "pessoas";
    const slotId = isPeople ? "sh-people-results-slot" : "sh-results-slot";
    const slot = document.getElementById(slotId);
    if (!slot) {
      rerender();
      return;
    }
    slot.innerHTML = renderCurrentResultsHTML();
    if (hs.subtab === "contratos" && hs.cttView !== "pessoas") {
      const detailSlot = document.getElementById("sh-detail-slot");
      if (detailSlot) detailSlot.innerHTML = renderSelectedContratoPaneHTML();
    }
  }

  function rerender() {
    if (window.__SCONT_HYDRATING) return;
    if (isCurrentTab()) {
      const slot = document.getElementById("siloms-hub-root");
      if (slot) {
        const activeEl = document.activeElement;
        const keepId = activeEl && activeEl.id ? activeEl.id : "";
        const selStart = keepId && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
        const listEl = document.getElementById("sh-results-slot");
        const listScroll = listEl ? listEl.scrollTop : 0;
        const detailEl = document.getElementById("sh-detail-slot");
        const detailScroll = detailEl ? detailEl.scrollTop : 0;
        const subScrollEl = document.getElementById("sh-subtab-scroll");
        const subScroll = subScrollEl ? subScrollEl.scrollTop : 0;

        if (window.SCONT_MOTION) {
          window.SCONT_MOTION.revertScope("siloms-hub");
          window.SCONT_MOTION.revertScope("siloms-hub-results");
        }
        slot.innerHTML = renderBody();

        const nextList = document.getElementById("sh-results-slot");
        if (nextList && listScroll > 0) nextList.scrollTop = listScroll;
        const nextDetail = document.getElementById("sh-detail-slot");
        if (nextDetail && detailScroll > 0) nextDetail.scrollTop = detailScroll;
        const nextSub = document.getElementById("sh-subtab-scroll");
        if (nextSub && subScroll > 0) nextSub.scrollTop = subScroll;
        if (keepId) {
          const el = document.getElementById(keepId);
          if (el) {
            el.focus();
            if (selStart !== null && typeof el.setSelectionRange === "function") {
              try { el.setSelectionRange(selStart, selStart); } catch (_) {}
            }
          }
        }
      } else if (host().renderAll) {
        host().renderAll();
      }
    }
    if (window.SCONT_NOTIF && typeof window.SCONT_NOTIF.refresh === "function") {
      window.SCONT_NOTIF.refresh();
    }
  }

  function parseBrDate(str) {
    const m = String(str || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (!m) return null;
    const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function nextAnniversaryInfo(brDateStr) {
    const base = parseBrDate(brDateStr);
    if (!base) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let target = new Date(today.getFullYear(), base.getMonth(), base.getDate());
    if (target.getTime() < today.getTime() - 15 * 86400000) {
      target = new Date(today.getFullYear() + 1, base.getMonth(), base.getDate());
    }
    const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000);
    const dd = String(target.getDate()).padStart(2, "0");
    const mm = String(target.getMonth() + 1).padStart(2, "0");
    const yyyy = target.getFullYear();
    return { dias: diffDays, dataBr: `${dd}/${mm}/${yyyy}`, baseBr: brDateStr };
  }

  function ensureTabMounted() {
    const inner = document.querySelector(".tab-bar-inner");
    if (!inner) return;
    inner.classList.add("has-siloms-hub");
    let btn = inner.querySelector('.tab-btn[data-tab="siloms_hub"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn siloms-hub-tab-btn";
      btn.dataset.tab = "siloms_hub";
      btn.setAttribute("onclick", "switchTab('siloms_hub')");
      btn.innerHTML = `
        ${window.SCONT_ICONS ? window.SCONT_ICONS.icon("tab-contracts", { size: 21 }) : '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>'}
        <span class="dock-label">Contratos</span>`;
      const cockpitBtn = inner.querySelector('.tab-btn[data-tab="cockpit"]');
      if (cockpitBtn) inner.insertBefore(btn, cockpitBtn);
      else inner.appendChild(btn);
    }
    if (host().ui) btn.classList.toggle("active", host().ui.tab === "siloms_hub");
  }

  async function loadEntityLinksSafe() {
    if (!sb() || hs.entityLinksAvailable === false) return;
    try {
      const { data, error } = await sb()
        .from("hub_entity_links")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) {
        const msg = String(error.message || error.code || "");
        if (/42P01|PGRST205|does not exist|not found|404/i.test(msg)) {
          hs.entityLinksAvailable = false;
        }
        hs.entityLinks = [];
        return;
      }
      hs.entityLinks = Array.isArray(data) ? data : [];
    } catch (_) {
      hs.entityLinksAvailable = false;
      hs.entityLinks = [];
    }
  }

  async function loadAll(force = false) {
    if (!sb() || hs.loading) return;
    if (hs.loaded && !force) return;
    hs.loading = true;
    try {
      const [cRes, comRes, eRes1, eRes2, eRes3, eRes4, lRes, ilRes, sRes, v360Res, vPipeRes] = await Promise.all([
        sb().from("siloms_contratos").select("numero_contrato,cod_contrato,pag,fornecedor,objeto,ug_exec,ug_resp,ug_fisc,status,tipo,acao,valor_total,valor_a_empenhar,valor_empenhado,valor_liquidado,saldo_a_faturar,data_inicio,data_final,prazo_execucao_dias,prazo_vigencia_dias,rsc_pendencias,rsc_total_pendentes,meta_gestao,updated_at").order("prazo_vigencia_dias", { ascending: true, nullsFirst: false }).limit(500),
        sb().from("siloms_contrato_comissoes").select("*").limit(2000),
        sb().from("siloms_empenhos").select("*").order("updated_at", { ascending: false }).range(0, 999),
        sb().from("siloms_empenhos").select("*").order("updated_at", { ascending: false }).range(1000, 1999),
        sb().from("siloms_empenhos").select("*").order("updated_at", { ascending: false }).range(2000, 2999),
        sb().from("siloms_empenhos").select("*").order("updated_at", { ascending: false }).range(3000, 3999),
        sb().from("siloms_liquidacao").select("*").order("dias_na_fase", { ascending: false, nullsFirst: false }).limit(600),
        sb().from("siloms_lotacao").select("*").order("saldo", { ascending: false }).limit(500),
        sb().from("siloms_hub_snapshots").select("*").limit(25),
        Promise.resolve().then(() => sb().from("v_contrato_financeiro_360").select("*").limit(500)).catch(() => ({ error: true, data: null })),
        Promise.resolve().then(() => sb().from("v_empenho_pipeline_pendente").select("*").order("prioridade_operacional", { ascending: true }).limit(1500)).catch(() => ({ error: true, data: null })),
      ]);
      if (!cRes.error && Array.isArray(cRes.data)) {
        hs.contratos = cRes.data.filter((c) => !isLegacyPlanilhaContrato(c));
      }
      if (!v360Res?.error && Array.isArray(v360Res.data)) {
        const vMap = new Map();
        v360Res.data.forEach((row) => {
          const num = String(row.numero_contrato || "").trim();
          const canon = String(row.chave_canonica || "").trim().toUpperCase();
          if (num) vMap.set(num.toUpperCase(), row);
          if (num) vMap.set(normCompact(num).toUpperCase(), row);
          if (canon) vMap.set(canon, row);
        });
        hs.fin360ByContrato = vMap;
        hs.fin360Loaded = true;
      } else {
        hs.fin360Loaded = false;
      }
      if (!vPipeRes?.error && Array.isArray(vPipeRes.data)) {
        hs.empPipeline = vPipeRes.data;
        hs.empPipelineLoaded = true;
      } else {
        hs.empPipelineLoaded = false;
      }
      if (!comRes.error && Array.isArray(comRes.data)) {
        const byCtt = {};
        comRes.data.forEach((row) => {
          const num = String(row.numero_contrato || "").trim();
          if (!num) return;
          if (!byCtt[num]) byCtt[num] = [];
          byCtt[num].push(row);
        });
        hs.comissoesByContrato = byCtt;
      }
      const empsCombined = [
        ...(!eRes1.error && Array.isArray(eRes1.data) ? eRes1.data : []),
        ...(!eRes2.error && Array.isArray(eRes2.data) ? eRes2.data : []),
        ...(!eRes3.error && Array.isArray(eRes3.data) ? eRes3.data : []),
        ...(!eRes4.error && Array.isArray(eRes4.data) ? eRes4.data : []),
      ];
      if (empsCombined.length || (!eRes1.error && Array.isArray(eRes1.data))) hs.empenhos = empsCombined;
      if (!lRes.error && Array.isArray(lRes.data)) hs.liquidacao = lRes.data;
      if (!ilRes.error && Array.isArray(ilRes.data)) hs.lotacao = ilRes.data;
      await Promise.all([loadFornecedoresForHub(), loadEntityLinksSafe()]);
      if (!sRes.error && Array.isArray(sRes.data)) {
        sRes.data.forEach((row) => {
          if (row.chave === "assinaturas_pendentes") hs.assinaturas = row.dados || hs.assinaturas;
          if (row.chave === "home_alertas") hs.homeAlertas = row.dados || hs.homeAlertas;
          if (row.chave === "diligencias_log" && Array.isArray(row.dados?.itens)) {
            hs.diligencias = row.dados.itens;
          }
          if (row.chave === "config_filtros" && row.dados) {
            hs.config = { ...hs.config, ...row.dados };
            if (!Array.isArray(hs.config.ils_omitidos)) hs.config.ils_omitidos = [];
          }
          if (row.updated_at && (!hs.updatedAt || row.updated_at > hs.updatedAt)) hs.updatedAt = row.updated_at;
        });
      }
      if (!hs.updatedAt && hs.contratos[0]?.updated_at) hs.updatedAt = hs.contratos[0].updated_at;
      hs.loaded = true;
      if (!window.__SCONT_HYDRATING) {
        rerender();
        if (host().ui?.tab === "overview" && typeof host().renderAll === "function") host().renderAll();
        if (host().ui?.detailDoc && typeof host().renderDetailSheet === "function") host().renderDetailSheet();
      }
    } catch (err) {
      console.warn("hub-siloms loadAll:", err);
    } finally {
      hs.loading = false;
    }
  }

  let _silomsReloadTimer = null;
  function scheduleSilomsReload(delayMs = 250) {
    if (_silomsReloadTimer) clearTimeout(_silomsReloadTimer);
    _silomsReloadTimer = setTimeout(() => {
      _silomsReloadTimer = null;
      loadAll(true);
    }, delayMs);
  }

  function patchEmpenho(row, remove = false) {
    if (!row?.id_chave) return scheduleSilomsReload();
    const i = hs.empenhos.findIndex(e => e.id_chave === row.id_chave);
    if (i >= 0 && !remove && hs.empenhos[i].updated_at > row.updated_at) return;
    if (i >= 0) hs.empenhos.splice(i,1);
    if (!remove) hs.empenhos.unshift(row);
    rerender();
  }
  function subscribe() {
    if (hs.channel || !sb()) return;
    hs.channel = sb().channel("siloms-hub-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_contratos" }, () => scheduleSilomsReload(250))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_contrato_comissoes" }, () => scheduleSilomsReload(250))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_empenhos" }, p => p.eventType === "DELETE" ? patchEmpenho(p.old,true) : patchEmpenho(p.new))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_fornecedores" }, () => scheduleSilomsReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_liquidacao" }, () => scheduleSilomsReload(250))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_lotacao" }, () => scheduleSilomsReload(350))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_hub_snapshots" }, () => scheduleSilomsReload(250));
    window.scontWatch(hs,"channel",subscribe,{siloms_empenhos:row => patchEmpenho(row)});
  }

  async function saveConfig(patch, msg = "Configuração salva no painel.") {
    hs.config = { ...hs.config, ...patch };
    rerender();
    if (!sb()) return;
    try {
      const { error } = await sb()
        .from("siloms_hub_snapshots")
        .upsert({ chave: "config_filtros", dados: hs.config }, { onConflict: "chave" });
      if (error) throw error;
      if (msg) toast(msg);
    } catch (err) {
      toast("Erro ao salvar configuração: " + (err.message || err));
    }
  }

  async function saveDiligenciasList(items, msg = "") {
    hs.diligencias = items;
    rerender();
    if (!sb()) return;
    try {
      const { error } = await sb()
        .from("siloms_hub_snapshots")
        .upsert({ chave: "diligencias_log", dados: { itens: items, total: items.length } }, { onConflict: "chave" });
      if (error) throw error;
      if (msg) toast(msg);
    } catch (err) {
      toast("Erro ao salvar diligência: " + (err.message || err));
    }
  }

  function rebuildComissaoMembros(meta) {
    const out = [];
    const add = (papel, nome, guerra) => {
      const n = String(nome || "").trim();
      const g = String(guerra || "").trim();
      if (n || g) out.push({ papel, nome: n || g, guerra: g || n });
    };
    add("Gestor Titular", meta.fiscal_titular_completo || meta.fiscal_titular, meta.fiscal_titular);
    add("Substituto I", meta.fiscal_substituto_completo || meta.fiscal_substituto, meta.fiscal_substituto);
    add("Substituto II", meta.fiscal_substituto_2_completo || meta.fiscal_substituto_2, meta.fiscal_substituto_2);
    (meta.fiscais_administrativos || []).forEach((x) => add("Fiscal Administrativo", x, x));
    (meta.fiscais_tecnicos || []).forEach((x) => add("Fiscal Técnico", x, x));
    return out;
  }

  async function saveContratoMeta(numeroContrato, metaPatch) {
    const c = hs.contratos.find((x) => x.numero_contrato === numeroContrato);
    if (!c) return;
    const merged = { ...(c.meta_gestao || {}), ...metaPatch };
    merged.comissao_membros = rebuildComissaoMembros(merged);
    if (!merged.data_reajuste) {
      merged.data_reajuste = /mapa/i.test(merged.criterio_reajuste || "")
        ? (merged.vencimento_mapa || merged.vencimento_proposta || "")
        : (merged.vencimento_proposta || merged.vencimento_mapa || "");
    }
    c.meta_gestao = merged;
    hs.editingMetaCtt = "";
    rerender();
    if (!sb()) return;
    try {
      const { error } = await sb()
        .from("siloms_contratos")
        .update({ meta_gestao: merged })
        .eq("numero_contrato", numeroContrato);
      if (error) throw error;
      toast(`Cadastro de gestão atualizado (${numeroContrato}).`);
    } catch (err) {
      toast("Erro ao salvar dados do contrato: " + (err.message || err));
    }
  }

  async function createContratoManual(formEl) {
    const fd = new FormData(formEl);
    const num = String(fd.get("numero_contrato") || "").trim().toUpperCase();
    if (!num) return toast("Informe o número do contrato (ex.: 025/BASM/2026).");
    const fiscAdm = String(fd.get("fiscais_administrativos") || "").split(/\n|;/).map((s) => s.trim()).filter(Boolean);
    const fiscTec = String(fd.get("fiscais_tecnicos") || "").split(/\n|;/).map((s) => s.trim()).filter(Boolean);
    const meta = {
      empresa_nome: String(fd.get("fornecedor") || "").trim(),
      tipo_contrato: String(fd.get("tipo_contrato") || "").trim(),
      abreviacao: String(fd.get("abreviacao") || "").trim(),
      lei: String(fd.get("lei") || "14.133").trim(),
      portaria: String(fd.get("portaria") || "").trim(),
      fiscal_titular: String(fd.get("fiscal_titular") || "").trim(),
      fiscal_titular_completo: String(fd.get("fiscal_titular") || "").trim(),
      fiscal_substituto: String(fd.get("fiscal_substituto") || "").trim(),
      fiscal_substituto_completo: String(fd.get("fiscal_substituto") || "").trim(),
      fiscal_substituto_2: String(fd.get("fiscal_substituto_2") || "").trim(),
      fiscal_substituto_2_completo: String(fd.get("fiscal_substituto_2") || "").trim(),
      fiscais_administrativos: fiscAdm,
      fiscais_tecnicos: fiscTec,
      vencimento_proposta: String(fd.get("vencimento_proposta") || "").trim(),
      vencimento_mapa: String(fd.get("vencimento_mapa") || "").trim(),
      criterio_reajuste: String(fd.get("criterio_reajuste") || "Proposta").trim(),
      data_reajuste: String(fd.get("vencimento_proposta") || fd.get("vencimento_mapa") || "").trim(),
      origem_meta: "hub_manual",
    };
    meta.comissao_membros = rebuildComissaoMembros(meta);
    const row = {
      numero_contrato: num,
      pag: String(fd.get("pag") || "").trim(),
      fornecedor: String(fd.get("fornecedor") || "").trim(),
      objeto: String(fd.get("objeto") || "").trim(),
      data_inicio: String(fd.get("data_inicio") || "").trim(),
      data_final: String(fd.get("data_final") || "").trim(),
      status: "Cadastrado no Hub",
      meta_gestao: meta,
      raw: { origem: "hub_manual" },
    };
    hs.creatingCtt = false;
    if (!sb()) return;
    try {
      const { error } = await sb().from("siloms_contratos").upsert(row, { onConflict: "numero_contrato" });
      if (error) throw error;
      toast(`Contrato ${num} cadastrado no painel.`);
      hs.expandedCtt = num;
      await loadAll(true);
    } catch (err) {
      toast("Erro ao cadastrar contrato: " + (err.message || err));
    }
  }

  function triggerSync(modules = "all") {
    if (window.SCONT_COCKPIT && typeof window.SCONT_COCKPIT.enqueueSyncHub === "function") {
      window.SCONT_COCKPIT.enqueueSyncHub(modules);
    } else {
      toast("Conecte-se à Estação para sincronizar com o SILOMS.");
    }
  }

  const plural = (n, singular, pluralForm) => `${Number(n || 0)} ${Number(n || 0) === 1 ? singular : pluralForm}`;
  const normPagDigits = (pag) => String(pag || "").replace(/\D+/g, "");
  function formatMapaReajusteLabel(val) {
    const raw = String(val || "").trim();
    if (!raw) return "";
    const n = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    if (n === "NAO ENCONTRADO" || n === "NÃO ENCONTRADO" || n === "NAO LOCALIZADO" || n === "N/A") {
      return "Mapa de preços não localizado";
    }
    return `Mapa de preços: ${raw}`;
  }

  // ---- Extração inteligente de Comissão / Fiscal + Cruzamento com Processos ----
  function normalizeComissaoEntry(item) {
    if (!item || typeof item !== "object") return null;
    const nome = String(item.nome || item.nome_completo || item.militar || item.guerra || "").trim();
    const guerra = String(item.guerra || item.nome_guerra || nome).trim();
    if (!nome && !guerra) return null;
    const papel = String(item.tipo_funcao || item.funcao || item.papel || item.cargo || "Integrante").trim();
    const portaria = String(item.portaria_boletim || item.portaria || item.boletim || item.ato || "").trim();
    const inicio = String(item.vigencia_inicio || item.data_inicio || item.inicio || "").trim();
    const fim = String(item.vigencia_fim || item.data_final || item.data_fim || item.data_termino || item.termino || "").trim();
    const vigencia = String(item.vigencia || (inicio || fim ? [inicio, fim].filter(Boolean).join(" → ") : "")).trim();
    const ativo = item.ativo !== undefined ? Boolean(item.ativo) : true;
    return {
      papel,
      nome: nome || guerra,
      guerra: guerra || nome,
      portaria,
      vigencia,
      ativo,
      codigo_pessoa: String(item.cd_comissao_pessoa || item.codigo_pessoa || "").trim(),
      contato: String(item.meio_contato || "").trim(),
    };
  }

  function getContratoComissao(c) {
    const m = c?.meta_gestao || {};
    const tableRows = hs.comissoesByContrato?.[c?.numero_contrato];
    if (Array.isArray(tableRows) && tableRows.length) {
      const ativos = tableRows.filter((r) => r.ativo !== false);
      const base = ativos.length ? ativos : tableRows;
      const normalized = base.map(normalizeComissaoEntry).filter(Boolean);
      if (normalized.length) return normalized;
    }
    const metaSilomsArr = Array.isArray(m.comissao_siloms)
      ? m.comissao_siloms
      : (Array.isArray(m.comissao_siloms?.integrantes_ativos) ? m.comissao_siloms.integrantes_ativos : []);
    const silomsList = Array.isArray(c?.raw?.comissao_siloms) ? c.raw.comissao_siloms
      : (Array.isArray(c?.raw?.comissao) ? c.raw.comissao : metaSilomsArr);
    if (silomsList.length) {
      const normalized = silomsList.map(normalizeComissaoEntry).filter(Boolean);
      if (normalized.length) return normalized;
    }
    if (Array.isArray(m.comissao_membros) && m.comissao_membros.length) {
      return m.comissao_membros.map(normalizeComissaoEntry).filter(Boolean);
    }
    const rebuilt = rebuildComissaoMembros(m);
    if (rebuilt.length) return rebuilt.map(normalizeComissaoEntry).filter(Boolean);
    const silomsFisc = String(c?.raw?.["Nome do Fiscal"] || c?.raw?.fiscal || "").trim();
    if (silomsFisc) return [{ papel: "Fiscal (SILOMS)", nome: silomsFisc, guerra: silomsFisc, portaria: "", vigencia: "", ativo: true }];
    return [];
  }

  function getFiscalTitularDisplay(c) {
    const m = c?.meta_gestao || {};
    if (m.fiscal_titular) return m.fiscal_titular;
    if (m.fiscal_titular_completo) return m.fiscal_titular_completo;
    const com = getContratoComissao(c);
    if (com.length) return com[0].guerra || com[0].nome;
    return "";
  }

  function isLegacyPlanilhaContrato(c) {
    if (!c) return true;
    const rawObj = c?.raw && typeof c.raw === "object" ? c.raw : null;
    const rawOrig = norm(rawObj?.origem);
    const statusNorm = norm(c?.status);
    if (rawOrig === "siloms" || rawOrig === "hub_manual") return false;
    if (rawOrig === "planilha_scont") return true;
    if (statusNorm.includes("planilha")) return true;
    // A projeção estreita da listagem não traz raw; sem origem explícita, mantém o contrato.
    return false;
  }

  async function ensureContratoRaw(c) {
    const num = String(c?.numero_contrato || "").trim();
    if (!num || !sb()) return null;
    if (c?.raw && typeof c.raw === "object") {
      hs.contratoRawCache[num] = c.raw;
      return c.raw;
    }
    if (Object.prototype.hasOwnProperty.call(hs.contratoRawCache, num)) {
      const cached = hs.contratoRawCache[num] || {};
      if (c) c.raw = cached;
      return cached;
    }
    if (hs.contratoRawPending[num]) return hs.contratoRawPending[num];
    hs.contratoRawPending[num] = (async () => {
      try {
        const { data, error } = await sb()
          .from("siloms_contratos")
          .select("numero_contrato,raw")
          .eq("numero_contrato", num)
          .maybeSingle();
        if (error) throw error;
        const raw = (data && data.raw && typeof data.raw === "object") ? data.raw : {};
        hs.contratoRawCache[num] = raw;
        const targets = [c, ...(hs.contratos || [])]
          .filter(Boolean)
          .filter((x) => String(x.numero_contrato || "").trim() === num);
        targets.forEach((x) => { x.raw = raw; });
        return raw;
      } catch (err) {
        console.warn("hub-siloms ensureContratoRaw:", err);
        return null;
      } finally {
        delete hs.contratoRawPending[num];
      }
    })();
    return hs.contratoRawPending[num];
  }

  function requestContratoRaw(c) {
    const num = String(c?.numero_contrato || "").trim();
    if (!num || !sb()) return;
    if (c.raw && typeof c.raw === "object") {
      hs.contratoRawCache[num] = c.raw;
      return;
    }
    if (Object.prototype.hasOwnProperty.call(hs.contratoRawCache, num)) {
      c.raw = hs.contratoRawCache[num] || {};
      return;
    }
    if (hs.contratoRawPending[num]) return;
    ensureContratoRaw(c).then((raw) => {
      if (!raw) return;
      if (isCurrentTab()) rerender();
    });
  }

  function getContratoTipo(c) {
    const t = String(c?.meta_gestao?.tipo_contrato || c?.tipo_contrato || "").trim();
    return t;
  }

  function getEmpresaDisplay(c) {
    const m = c?.meta_gestao || {};
    const forn = String(c?.fornecedor || "").trim();
    if (forn && !/^\d+#?$/.test(forn) && !isLikelySilomsCode(forn)) return forn;
    const rawCff = normSilomsCode(c?.raw?.CD_CFF || c?.raw?.CODEMP || forn);
    if (rawCff && hs.fornecedoresByCode && hs.fornecedoresByCode.has(rawCff)) {
      const razao = cleanFornecedorName(hs.fornecedoresByCode.get(rawCff)?.razao_social, rawCff);
      if (razao) return razao;
    }
    if (m.empresa_nome) return m.empresa_nome;
    return m.abreviacao || forn || "Fornecedor não informado";
  }

  function extractContractNumbersFromText(txt) {
    const matches = String(txt || "").match(/\b(\d{2,4}\/[A-Z0-9-]{2,14}\/\d{4})\b/gi) || [];
    return [...new Set(matches.map((x) => x.toUpperCase()))];
  }

  function findContratoForProcess(p) {
    if (!p || !hs.contratos.length) return null;
    const pPagDigits = normPagDigits(p.pag);
    if (pPagDigits.length >= 10) {
      const byPag = hs.contratos.find((c) => normPagDigits(c.pag) === pPagDigits);
      if (byPag) return byPag;
      return null;
    }
    const cands = extractContractNumbersFromText(`${p.nome || ""} ${p.despachoTexto || ""}`);
    for (const num of cands) {
      const hit = hs.contratos.find((c) => String(c.numero_contrato || "").trim().toUpperCase() === num);
      if (hit) return hit;
    }
    return null;
  }

  function getSubprocessosEmpenhoFluxo() {
    const procs = Array.isArray(host().state?.processes) ? host().state.processes : [];
    const filtroFluxo = norm(hs.config.fluxo_empenhos_contratos || "");
    return procs.filter((p) => {
      if (!filtroFluxo) return /empenho|anul|refor/i.test(`${p.fluxo} ${p.nome} ${p.tipo}`);
      return norm(p.fluxo).includes(filtroFluxo) || (filtroFluxo.includes("empenho") && /confer[eê]ncia de empenho/i.test(p.fluxo || ""));
    });
  }

  function extractNd6(val) {
    const d = String(val || "").replace(/\D+/g, "");
    return d.length >= 6 ? d.slice(0, 6) : "";
  }

  function buildContratoLookupMaps() {
    const byNum = new Map();
    const byCanon = new Map();
    const byPag = new Map();
    (hs.contratos || []).forEach((c) => {
      const num = String(c.numero_contrato || "").trim().toUpperCase();
      if (num) {
        byNum.set(num, c);
        byCanon.set(normCompact(num).toUpperCase(), c);
      }
      const pagD = normPagDigits(c.pag);
      if (pagD.length >= 10 && !byPag.has(pagD)) byPag.set(pagD, c);
    });
    return { byNum, byCanon, byPag };
  }

  function resolveContratoForEmpenho(e, maps = null) {
    if (!e) return null;
    const lkMaps = maps || buildContratoLookupMaps();
    const rawNum = String(e.numero_contrato || e.contrato || e.raw?.Contrato || e.raw?.["Nº Contrato"] || "").trim();
    if (rawNum) {
      const up = rawNum.toUpperCase();
      const canon = normCompact(rawNum).toUpperCase();
      const hit = lkMaps.byNum.get(up) || lkMaps.byCanon.get(canon) || null;
      return {
        numero_contrato: hit ? hit.numero_contrato : rawNum,
        via: e.numero_contrato && !e.contrato ? "view" : "direto",
        contratoObj: hit,
      };
    }
    const pagD = normPagDigits(e.pag || e.raw?.PAG || e.raw?.NUP || "");
    if (pagD.length >= 10 && lkMaps.byPag.has(pagD)) {
      const hit = lkMaps.byPag.get(pagD);
      return {
        numero_contrato: hit.numero_contrato,
        via: "pag",
        contratoObj: hit,
      };
    }
    return null;
  }

  function getContrato360(c) {
    if (!c) return null;
    const num = String(c.numero_contrato || "").trim().toUpperCase();
    const canon = normCompact(num).toUpperCase();
    const fromView = hs.fin360ByContrato?.get(num) || hs.fin360ByContrato?.get(canon) || null;
    if (fromView) return fromView;

    // Fallback defensivo calculado em memória caso a view SQL esteja indisponível
    const lk = getLinksForContrato(c);
    const nfsAndam = lk.nfs.filter((n) => getLiqStageNum(n) < 8);
    const liq15 = nfsAndam.filter((n) => Number(n.dias_na_fase || 0) >= 15);
    const maxDiasLiq = nfsAndam.reduce((m, n) => Math.max(m, Number(n.dias_na_fase || 0)), 0);
    const faltaAss = lk.empsTram.filter((e) => Boolean(String(e.falta_assinar || "").trim())).length;
    const nds = [...new Set(lk.empsAtivos.map((e) => extractNd6(e.nd)).filter(Boolean))];
    const pis = [...new Set(lk.empsAtivos.map((e) => resolveEmpenhoPI(e)).filter(Boolean))];
    const totEmpNes = lk.empsAtivos.reduce((s, e) => s + Number(e.valor_atual || e.valor_original || 0), 0);
    const totALiqNes = lk.empsAtivos.reduce((s, e) => s + Number(e.valor_a_liquidar || 0), 0);
    const totLiqNes = Math.max(0, totEmpNes - totALiqNes);
    const dtIni = parseAnyDateToLocal(c.data_inicio);
    const dtFim = parseAnyDateToLocal(c.data_final);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const mesesDecorridos = dtIni ? Math.max(1, (today.getTime() - dtIni.getTime()) / (86400000 * 30.4375)) : null;
    const mesesRestantes = dtFim ? Math.max(0, (dtFim.getTime() - today.getTime()) / (86400000 * 30.4375)) : (c.prazo_vigencia_dias != null ? Math.max(0, Number(c.prazo_vigencia_dias) / 30.4375) : null);
    const liqBase = Number(c.valor_liquidado || totLiqNes || 0);
    const gastoMensal = mesesDecorridos && liqBase > 0 ? liqBase / mesesDecorridos : null;
    const autonomia = gastoMensal && gastoMensal > 0 ? totALiqNes / gastoMensal : null;

    return {
      numero_contrato: c.numero_contrato,
      total_empenhado_nes: totEmpNes,
      total_liquidado_nes: totLiqNes,
      total_a_liquidar_nes: totALiqNes,
      qtd_nes: lk.empsAtivos.length,
      qtd_solicitacoes_falta_assinar: faltaAss,
      nds_principais: nds,
      pis_principais: pis,
      saldo_il_vinculado: 0,
      saldo_il_compativel_nd_pi: 0,
      qtd_liquidacoes_andamento: nfsAndam.length,
      qtd_liquidacoes_paradas_15d: liq15.length,
      max_dias_na_fase_liquidacao: maxDiasLiq,
      compras_gov_match: false,
      compras_gov_numero: "",
      compras_gov_atos_count: 0,
      compras_gov_checked_at: null,
      meses_decorridos: mesesDecorridos != null ? Number(mesesDecorridos.toFixed(1)) : null,
      meses_restantes_vigencia: mesesRestantes != null ? Number(mesesRestantes.toFixed(1)) : null,
      gasto_mensal_estimado: gastoMensal != null ? Number(gastoMensal.toFixed(2)) : null,
      autonomia_meses_empenho: autonomia != null ? Number(autonomia.toFixed(1)) : null,
      _fallback: true,
    };
  }

  function getEmpenhoPipelineRows() {
    const lkMaps = buildContratoLookupMaps();
    if (hs.empPipelineLoaded && Array.isArray(hs.empPipeline)) {
      return hs.empPipeline.map((row) => {
        if (row.numero_contrato) return row;
        const resolved = resolveContratoForEmpenho(row, lkMaps);
        return resolved ? { ...row, numero_contrato: resolved.numero_contrato, _resolvedVia: resolved.via } : row;
      });
    }
    // Fallback defensivo a partir de hs.empenhos
    const lotMap = buildLotacaoByIndicadorMap();
    const piByNe = buildEmpenhoPiByNeMap(hs.empenhos, lotMap);
    const out = [];
    (hs.empenhos || []).forEach((e) => {
      const falta = String(e.falta_assinar || "").trim();
      const aLiq = Number(e.valor_a_liquidar || 0);
      if (!falta && !(e.tipo_registro === "empenho" && aLiq > 0)) return;
      const ilKey = String(e.indicador_lotacao || "").trim().toUpperCase();
      const il = ilKey ? lotMap.get(ilKey) : null;
      const resolved = resolveContratoForEmpenho(e, lkMaps);
      const isFalta = Boolean(falta);
      const hasSaldo = Number(il?.saldo || 0) > 0;
      out.push({
        id_chave: e.id_chave || `${e.tipo_registro}|${e.ne}|${e.identificador}`,
        tipo_registro: e.tipo_registro,
        ne: e.ne,
        identificador: e.identificador,
        numero_contrato: resolved ? resolved.numero_contrato : (e.contrato || ""),
        _resolvedVia: resolved ? resolved.via : "",
        pag: e.pag,
        fornecedor: e.fornecedor,
        indicador_lotacao: e.indicador_lotacao,
        nd: e.nd,
        subelemento: e.subelemento,
        plano_interno: resolveEmpenhoPI(e, lotMap, piByNe),
        especie: e.especie,
        situacao: e.situacao,
        status: e.status,
        data_emissao: e.data_emissao,
        valor_original: e.valor_original,
        valor_atual: e.valor_atual,
        valor_a_liquidar: e.valor_a_liquidar,
        falta_assinar: falta,
        lotacao_saldo: il ? Number(il.saldo || 0) : null,
        categoria_pendencia: isFalta ? "falta_assinar" : "a_liquidar",
        prioridade_operacional: isFalta ? (hasSaldo ? 1 : 2) : 3,
        updated_at: e.updated_at,
      });
    });
    return out.sort((a, b) => Number(a.prioridade_operacional || 9) - Number(b.prioridade_operacional || 9));
  }

  function findCompatibleCreditsForContrato(c, fin360, lk) {
    const info360 = fin360 || getContrato360(c);
    const links = lk || getLinksForContrato(c);
    const cNumUp = String(c?.numero_contrato || "").trim().toUpperCase();
    const cCanon = normCompact(cNumUp).toUpperCase();
    const omitSet = new Set((hs.config.ils_omitidos || []).map((x) => String(x).toUpperCase()));

    const usedIls = new Set(
      [...links.empsAtivos, ...links.empsTram]
        .map((e) => String(e.indicador_lotacao || "").trim().toUpperCase())
        .filter(Boolean)
    );
    const nds = new Set([
      ...(Array.isArray(info360?.nds_principais) ? info360.nds_principais : []),
      ...links.empsAtivos.map((e) => e.nd),
      ...links.empsTram.map((e) => e.nd),
    ].map(extractNd6).filter(Boolean));
    const pis = new Set([
      ...(Array.isArray(info360?.pis_principais) ? info360.pis_principais : []),
      ...links.empsAtivos.map((e) => resolveEmpenhoPI(e)),
    ].map((x) => String(x || "").trim().toUpperCase()).filter(Boolean));

    const vinculados = [];
    const compativeisNdPi = [];
    (hs.lotacao || []).forEach((il) => {
      const indUp = String(il.indicador || "").trim().toUpperCase();
      if (!indUp || omitSet.has(indUp)) return;
      const saldo = Number(il.saldo || 0);
      const linkedCtts = Array.isArray(il.contratos_vinculados) ? il.contratos_vinculados : [];
      const isDirect = usedIls.has(indUp) || linkedCtts.some((x) => {
        const u = String(x || "").trim().toUpperCase();
        return u === cNumUp || normCompact(u).toUpperCase() === cCanon;
      });
      if (isDirect) {
        vinculados.push(il);
        return;
      }
      if (saldo <= 0) return;
      const ilNd = extractNd6(il.natureza);
      const ilPi = String(il.plano_interno || "").trim().toUpperCase();
      const ndHit = Boolean(ilNd && nds.has(ilNd));
      const piHit = Boolean(ilPi && pis.has(ilPi));
      if (ndHit || piHit) {
        compativeisNdPi.push({
          ...il,
          _matchLabel: ndHit && piHit ? "ND + PI" : (ndHit ? `ND ${ilNd}` : `PI ${ilPi}`),
        });
      }
    });

    vinculados.sort((a, b) => Number(b.saldo || 0) - Number(a.saldo || 0));
    compativeisNdPi.sort((a, b) => Number(b.saldo || 0) - Number(a.saldo || 0));
    return { vinculados, compativeisNdPi, nds: [...nds], pis: [...pis] };
  }

  function findCompatibleContratosForIl(il) {
    if (!il) return { diretos: [], compativeisNdPi: [] };
    const indUp = String(il.indicador || "").trim().toUpperCase();
    const ilNd = extractNd6(il.natureza);
    const ilPi = String(il.plano_interno || "").trim().toUpperCase();
    const directSet = new Set((il.contratos_vinculados || []).map((x) => normCompact(x).toUpperCase()).filter(Boolean));
    if (indUp) {
      (hs.empenhos || []).forEach((e) => {
        if (String(e.indicador_lotacao || "").trim().toUpperCase() === indUp && e.contrato) {
          directSet.add(normCompact(e.contrato).toUpperCase());
        }
      });
    }
    const diretos = [];
    const compativeisNdPi = [];
    (hs.contratos || []).forEach((c) => {
      const canon = normCompact(c.numero_contrato).toUpperCase();
      if (directSet.has(canon)) {
        diretos.push(c);
        return;
      }
      if (!ilNd && !ilPi) return;
      const f360 = hs.fin360ByContrato?.get(String(c.numero_contrato || "").trim().toUpperCase()) || hs.fin360ByContrato?.get(canon);
      if (!f360) return;
      const cNds = (Array.isArray(f360.nds_principais) ? f360.nds_principais : []).map(extractNd6);
      const cPis = (Array.isArray(f360.pis_principais) ? f360.pis_principais : []).map((x) => String(x || "").trim().toUpperCase());
      const ndHit = Boolean(ilNd && cNds.includes(ilNd));
      const piHit = Boolean(ilPi && cPis.includes(ilPi));
      if (ndHit && piHit) compativeisNdPi.push({ c, match: "ND+PI", f360 });
      else if (ndHit) compativeisNdPi.push({ c, match: `ND ${ilNd}`, f360 });
      else if (piHit) compativeisNdPi.push({ c, match: `PI ${ilPi}`, f360 });
    });
    return { diretos, compativeisNdPi };
  }

  function getLinksForContrato(c) {
    const num = String(c.numero_contrato || "").trim().toUpperCase();
    const pagDigits = normPagDigits(c.pag);
    const cff = String(c.raw?.CD_CFF || "").trim().toUpperCase();
    const empNorm = norm(getEmpresaDisplay(c)).slice(0, 18);

    const emps = hs.empenhos.filter((e) =>
      (num && e.contrato && e.contrato.trim().toUpperCase() === num)
      || (pagDigits.length >= 10 && normPagDigits(e.pag) === pagDigits)
    );
    const empsAtivos = emps.filter((e) => e.tipo_registro === "empenho");
    const empsTram = emps.filter((e) => e.tipo_registro !== "empenho");

    // Vínculo estrito por número do PAG normalizado (evita falsos positivos de outros PAGs)
    const allProcs = pagDigits.length >= 10
      ? (host().state?.processes || []).filter((p) => normPagDigits(p.pag) === pagDigits)
      : [];
    const subprocsEmp = getSubprocessosEmpenhoFluxo().filter((p) => allProcs.some((ap) => ap.doc === p.doc));

    const nfs = hs.liquidacao.filter((l) => {
      if (num && l.contrato && l.contrato.toUpperCase().includes(num)) return true;
      if (pagDigits.length >= 10 && normPagDigits(l.pag) === pagDigits) return true;
      if (cff && l.raw?.["g CD_CFF"] && String(l.raw["g CD_CFF"]).trim().toUpperCase() === cff) return true;
      if (empNorm.length >= 6 && l.fornecedor && norm(l.fornecedor).includes(empNorm)) return true;
      return false;
    });
    return { empsAtivos, empsTram, subprocs: subprocsEmp, allProcs, nfs };
  }

  // ---- Classificação das 7 etapas oficiais de Liquidação ----
  function getLiqStageNum(l) {
    if (!l) return 1;
    const rawNum = Number(l.raw?.etapa_num);
    if (Number.isFinite(rawNum) && rawNum >= 1 && rawNum <= 8) return rawNum;
    const st = norm(l.status);
    const fa = norm(l.fase);
    const posCpr = st.includes("nl/cpr") || st.includes("cpr");
    if (st === "paga" || fa === "paga" || fa.includes("finaliz")) return 8;
    if (fa.includes("comiss") || fa.includes("prepara") || fa.includes("assinaturas recebimento") || fa.includes("falta de documento")) return 1;
    if (fa.includes("aci")) return (fa.includes("2") || posCpr) ? 5 : 2;
    if (fa.includes("ordenador") || fa.startsWith("od")) return (fa.includes("2") || posCpr) ? 7 : 3;
    if (fa.includes("material") || fa.includes("cpr") || fa.includes("emissao da pa")) return 4;
    if (fa.includes("finan") || fa.includes("ob")) return 6;
    return 1;
  }

  function getLiqStageLabel(num) {
    if (num === 8) return "Paga (2ª ass. OD)";
    const found = LIQ_STAGES.find((s) => s.num === num);
    return found ? found.label : "Em andamento";
  }

  // ---- Helpers de Linguagem Humana, Datas Naturais e E-mail ao Fiscal (F7) ----

  function parseAnyDateToLocal(str) {
    const s = String(str || "").trim();
    if (!s) return null;
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return parseBrDate(s);
  }

  function computeDaysFromDate(dateStr, referenceDate) {
    const dt = parseAnyDateToLocal(dateStr);
    if (!dt || !Number.isFinite(dt.getTime())) return null;
    const ref = referenceDate ? new Date(referenceDate.getTime()) : new Date();
    ref.setHours(0, 0, 0, 0);
    dt.setHours(0, 0, 0, 0);
    return Math.round((dt.getTime() - ref.getTime()) / 86400000);
  }

  function addBusinessDaysLocal(days, referenceDate) {
    const cur = referenceDate ? new Date(referenceDate.getTime()) : new Date();
    cur.setHours(12, 0, 0, 0);
    let added = 0;
    const n = Math.max(1, Number(days || 5));
    while (added < n) {
      cur.setDate(cur.getDate() + 1);
      const dow = cur.getDay();
      if (dow !== 0 && dow !== 6) added += 1;
    }
    const dd = String(cur.getDate()).padStart(2, "0");
    const mm = String(cur.getMonth() + 1).padStart(2, "0");
    const yyyy = cur.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function verbalizeDateDiff(dias, dataBr, mode = "vigencia") {
    const dtTxt = dataBr ? String(dataBr).trim() : "";
    if (dias === null || dias === undefined || !Number.isFinite(Number(dias))) {
      return dtTxt ? `em ${dtTxt}` : "sem data informada";
    }
    const d = Math.round(Number(dias));
    if (mode === "vigencia") {
      if (d === 0) return dtTxt ? `encerra hoje (${dtTxt})` : "encerra hoje";
      if (d === -1) return dtTxt ? `se encerrou ontem (${dtTxt})` : "se encerrou ontem";
      if (d < -1) {
        const abs = Math.abs(d);
        return dtTxt ? `se encerrou em ${dtTxt} (há ${abs} dias)` : `se encerrou há ${abs} dias`;
      }
      if (d === 1) return dtTxt ? `vence amanhã (${dtTxt})` : "vence amanhã";
      return dtTxt ? `vence em ${dtTxt} (daqui a ${d} dias)` : `vence daqui a ${d} dias`;
    }
    if (d === 0) return dtTxt ? `ocorre hoje (${dtTxt})` : "ocorre hoje";
    if (d === -1) return dtTxt ? `ocorreu ontem (${dtTxt})` : "ocorreu ontem";
    if (d < -1) return dtTxt ? `ocorreu em ${dtTxt} (há ${Math.abs(d)} dias)` : `ocorreu há ${Math.abs(d)} dias`;
    if (d === 1) return dtTxt ? `ocorre amanhã (${dtTxt})` : "ocorre amanhã";
    return dtTxt ? `ocorre em ${dtTxt} (daqui a ${d} dias)` : `ocorre daqui a ${d} dias`;
  }

  function formatOverdueSpan(dias) {
    const abs = Math.max(1, Math.abs(Math.round(Number(dias) || 0)));
    if (abs <= 60) return `${abs} ${abs === 1 ? "dia" : "dias"}`;
    const meses = Math.floor(abs / 30);
    const resto = abs - meses * 30;
    if (resto === 0) return `${meses} ${meses === 1 ? "mês" : "meses"}`;
    return `${meses} ${meses === 1 ? "mês" : "meses"} e ${resto} ${resto === 1 ? "dia" : "dias"}`;
  }

  // Vigência sempre calculada pela data_final (o SILOMS devolve Prazo Final = 0 após o vencimento).
  function getContractVigenciaInfo(c, referenceDate) {
    if (!c) {
      return { dias: null, dataFinal: "", vencido: false, venceHoje: false, emEncerramento: false, tone: "", label: "", labelCurto: "", overdueText: "" };
    }
    let dias = c.data_final ? computeDaysFromDate(c.data_final, referenceDate) : null;
    if (dias == null && c.prazo_vigencia_dias != null && c.prazo_vigencia_dias !== "" && Number.isFinite(Number(c.prazo_vigencia_dias))) {
      dias = Number(c.prazo_vigencia_dias);
    }
    const n = dias == null ? null : Math.round(dias);
    const vencido = n != null && n < 0;
    const venceHoje = n === 0;
    const overdueText = vencido ? `Vencido há ${formatOverdueSpan(n)}` : "";
    const label = n == null
      ? ""
      : (vencido ? overdueText : (venceHoje ? "Vence hoje" : (n === 1 ? "Vence amanhã" : `Vence em ${n} dias`)));
    return {
      dias: n,
      dataFinal: c.data_final || "",
      vencido,
      venceHoje,
      emEncerramento: n != null && n <= 30,
      tone: n == null ? "" : (n <= 0 ? "err" : (n <= 90 ? "warn" : "ok")),
      label,
      labelCurto: n == null ? "" : (vencido ? "Vencido" : (venceHoje ? "Vence hoje" : `${n}d`)),
      overdueText,
    };
  }

  // Motor determinístico das 5 etapas do encerramento contratual.
  // Cruza siloms_contratos, contrato_eventos, subprocessos do PAG, documentos SIGADAER e e-mails Zimbra.
  function evaluateContractClosureStage(c, ctx = {}) {
    if (!c) return null;
    const vig = getContractVigenciaInfo(c, ctx.referenceDate || null);
    const entries = [];
    const pushText = (source, raw) => {
      const text = norm(raw);
      if (text) entries.push({ source, text });
    };
    const numUp = String(c.numero_contrato || "").trim().toUpperCase();
    const numCanon = normCompact(numUp).toUpperCase();
    const pagDigits = normPagDigits(c.pag);
    const fin360 = ctx.fin360 || (typeof getContrato360 === "function" ? getContrato360(c) : null);
    const lk = ctx.links || (typeof getLinksForContrato === "function" ? getLinksForContrato(c) : null) || { allProcs: [], empsAtivos: [], empsTram: [], nfs: [] };

    const procSeen = new Set();
    const procs = [];
    [...(Array.isArray(lk.allProcs) ? lk.allProcs : []), ...(Array.isArray(ctx.processes) ? ctx.processes : [])].forEach((p) => {
      if (!p) return;
      const key = String(p.doc || p.id || p.nome || "");
      if (key && procSeen.has(key)) return;
      if (key) procSeen.add(key);
      procs.push(p);
    });
    procs.forEach((p) => {
      const hist = Array.isArray(p.historicoSiloms) ? p.historicoSiloms : [];
      pushText("siloms", [
        p.nome, p.assunto, p.fluxo, p.etapaInterna, p.setorAtual, p.ugAtual,
        p.despachoTexto, p.ultimoFeito, p.proximoPasso,
        ...(Array.isArray(p.observacoes) ? p.observacoes : []),
      ].join(" "));
      hist.forEach((h) => pushText("siloms", [h?.setor_ug, h?.texto, h?.resumo, h?.despacho].join(" ")));
    });

    let events = Array.isArray(ctx.events) ? ctx.events : (window.SCONT_EVENTOS?.getEvents?.() || []);
    if (!Array.isArray(ctx.events)) {
      events = events.filter((ev) => {
        const evNum = String(ev?.numero_contrato || "").trim().toUpperCase();
        return Boolean(evNum && (evNum === numUp || normCompact(evNum).toUpperCase() === numCanon));
      });
    }
    events.forEach((ev) => {
      pushText("evento", [ev.tipo_rito, ev.subtipo, ev.titulo, ev.observacoes, ev.status, ev.responsavel_nome].join(" "));
      (Array.isArray(ev.steps) ? ev.steps : []).forEach((st) => pushText("evento", [st?.titulo, st?.observacoes, st?.responsavel_nome].join(" ")));
    });

    let sigDocs = [];
    let sigProcs = [];
    if (Array.isArray(ctx.sigadaerDocs)) {
      sigDocs = ctx.sigadaerDocs;
    } else {
      const linked = window.SCONT_SIGADAER_HUB?.getLinkedForContrato?.(c.numero_contrato, c.pag);
      if (linked) {
        sigDocs = Array.isArray(linked.docs) ? linked.docs : [];
        sigProcs = Array.isArray(linked.processos) ? linked.processos : [];
      }
      (window.SCONT_SIGADAER_HUB?.getOverviewItems?.() || []).forEach((d) => {
        if (d.contrato_id && String(d.contrato_id).trim().toUpperCase() === numUp) sigDocs.push(d);
      });
    }
    [...sigDocs, ...sigProcs].forEach((d) => {
      pushText("sigadaer", [d.assunto, d.tipo, d.numero, d.om_origem, d.resumo, d.ultima_acao, d.observacoes, d.descricao].join(" "));
    });
    const sigCount = sigDocs.length + sigProcs.length;

    let zMsgs = [];
    if (Array.isArray(ctx.zimbraMessages)) {
      zMsgs = ctx.zimbraMessages;
    } else {
      const allMsgs = window.SCONT_ZIMBRA_HUB?.getUnifiedMessages?.({ origin: "all" }) || [];
      zMsgs = allMsgs.filter((m) => {
        const refs = m?.detected_refs || {};
        const ctts = Array.isArray(refs.contratos) ? refs.contratos : [];
        const pags = Array.isArray(refs.pags) ? refs.pags : [];
        if (ctts.some((x) => String(x || "").trim().toUpperCase() === numUp || normCompact(x).toUpperCase() === numCanon)) return true;
        if (pagDigits.length >= 10 && pags.some((x) => normPagDigits(x) === pagDigits)) return true;
        const body = norm(`${m?.subject || ""} ${m?.body_snippet || ""} ${m?.ai_summary || ""}`);
        if (numUp && body.includes(norm(numUp))) return true;
        return Boolean(pagDigits.length >= 10 && normPagDigits(body).includes(pagDigits));
      });
    }
    let zimOutbound = 0;
    zMsgs.forEach((m) => {
      if (/outbound|sent|enviad/i.test(String(m?.direction || m?.folder || m?.mailbox || ""))) zimOutbound += 1;
      pushText("zimbra", [m?.subject, m?.body_snippet, m?.ai_summary].join(" "));
    });

    const allText = entries.map((e) => e.text).join(" | ");
    const sourceOf = (re) => {
      const hit = entries.find((e) => re.test(e.text));
      return hit ? hit.source : "";
    };

    // Etapa 2: Termo de Encerramento do Fiscal (provocação por Ofício/E-mail + devolução do termo)
    const termoRe = /termo de encerramento/i;
    const termoPosRe = /termo de encerramento.{0,100}(assinad|recebid|encaminh|anex|devolv|apresent|conclu|entreg|enviad|protocol)|(assinad|recebid|encaminh|anex|devolv|apresent|conclu|entreg|protocol|remet).{0,100}termo de encerramento/i;
    const termoNegRe = /(cobrar|solicitar|solicitacao|providenciar|aguardando|pendente|oficio|e-?mail).{0,60}termo de encerramento|termo de encerramento.{0,60}(cobrar|solicitar|pendente|aguardando)/i;
    const termoPresent = termoRe.test(allText);
    const fiscalTermDone = termoPresent && (termoPosRe.test(allText) || !termoNegRe.test(allText));
    const provoked = sigCount > 0 || zimOutbound > 0 || entries.some((e) =>
      /(oficio|e-?mail|diligencia|notificacao).{0,100}(fiscal|comissao)|(fiscal|comissao).{0,100}(oficio|e-?mail|diligencia|notificacao|cobran)/i.test(e.text)
    );

    // Etapa 3: Relatório Final da Subseção de Contratos no SILOMS
    const relatorioRe = /relatorio final/i;
    const relPosRe = /relatorio final.{0,80}(elaborad|inserid|incluid|assinad|conclu|protocolad|anexad)|(elaborad|inserid|incluid|assinad|conclu|protocolad|anexad).{0,80}relatorio final/i;
    const relNegRe = /(elaborar|confeccionar|providenciar|pendente|falta).{0,50}relatorio final|relatorio final.{0,50}(pendente|a elaborar|nao elaborado)/i;
    const relatorioFinalDone = relatorioRe.test(allText) && (relPosRe.test(allText) || !relNegRe.test(allText));

    // Etapa 4: Assinatura do Comandante / Ordenador (Cel)
    const assinaturaRe = /(assinatura|assinado|assinar|assinou).{0,80}(cel|coronel|comandante|ordenador)|(cel|coronel|comandante|ordenador).{0,80}(assinatura|assinado|assinar|assinou)/i;
    const assinaturaNegRe = /(pendente|aguardando|falta).{0,40}assinatura.{0,40}(cel|coronel|comandante|ordenador)|assinatura.{0,40}(cel|coronel|comandante|ordenador).{0,40}(pendente|aguardando)/i;
    const assinaturaCelDone = assinaturaRe.test(allText) && !assinaturaNegRe.test(allText);

    // Etapa 5: Atualização de sistemas e publicação (Compras.gov, SILOMS e PNCP/DOU)
    const comprasSignal = Boolean(fin360?.compras_gov_match) || /compras\.?gov|contratos\.?gov/i.test(allText);
    const silomsUpdateSignal = /(atualiz|registr|alter|inclu).{0,60}siloms|siloms.{0,60}(atualiz|registr|alter|inclu)/i.test(allText);
    const publicSignal = /(publica|publicad|publicacao).{0,80}(pncp|dou)|(pncp|dou).{0,80}(publica|publicad|publicacao)/i.test(allText);
    const sistemasDone = comprasSignal && silomsUpdateSignal && publicSignal;

    const vigPendencia = vig.vencido
      ? ""
      : (vig.dias != null ? `aguardar encerramento da vigência (${vig.label.toLowerCase()})` : "informar a data final de vigência");
    const termoPendencia = fiscalTermDone
      ? ""
      : (provoked ? "cobrar Termo de Encerramento do fiscal" : "providenciar Ofício ao fiscal e cobrar o Termo de Encerramento");

    const stages = [
      {
        num: 1,
        key: "vigencia_encerrada",
        titulo: "Vigência encerrada",
        completado: vig.vencido,
        evidencia: vig.vencido ? `Vigência encerrada em ${c.data_final || "data final"}` : "",
        pendencia: vigPendencia,
      },
      {
        num: 2,
        key: "termo_fiscal",
        titulo: "Termo de Encerramento do Fiscal",
        completado: fiscalTermDone,
        evidencia: fiscalTermDone ? `Termo de Encerramento identificado (${sourceOf(termoRe) || "acervo"})` : (provoked ? "Fiscal já provocado por Ofício/e-mail" : ""),
        pendencia: termoPendencia,
      },
      {
        num: 3,
        key: "relatorio_final_siloms",
        titulo: "Relatório Final da Subseção de Contratos no SILOMS",
        completado: relatorioFinalDone,
        evidencia: relatorioFinalDone ? `Relatório Final identificado (${sourceOf(relatorioRe) || "acervo"})` : "",
        pendencia: relatorioFinalDone ? "" : "elaborar Relatório Final no SILOMS",
      },
      {
        num: 4,
        key: "assinatura_cel",
        titulo: "Assinatura do Comandante / Ordenador (Cel)",
        completado: assinaturaCelDone,
        evidencia: assinaturaCelDone ? `Assinatura do Cel/Ordenador identificada (${sourceOf(assinaturaRe) || "acervo"})` : "",
        pendencia: assinaturaCelDone ? "" : "assinatura do Cel (Ordenador de Despesas)",
      },
      {
        num: 5,
        key: "sistemas_publicacao",
        titulo: "Atualização de sistemas e publicação (Compras.gov, SILOMS e PNCP/DOU)",
        completado: sistemasDone,
        evidencia: sistemasDone
          ? "Compras.gov, SILOMS e PNCP/DOU atualizados"
          : [comprasSignal ? "Compras.gov ok" : "Compras.gov pendente", silomsUpdateSignal ? "SILOMS ok" : "SILOMS pendente", publicSignal ? "PNCP/DOU ok" : "PNCP/DOU pendente"].join(" · "),
        pendencia: sistemasDone ? "" : "atualizar sistemas e publicar no PNCP/DOU",
      },
    ];

    let pending = stages.find((s) => !s.completado && !(s.num === 1 && !vig.vencido));
    if (!pending) pending = stages.find((s) => !s.completado);
    const allCompleted = stages.every((s) => s.completado);
    return {
      contrato: c.numero_contrato || "",
      vigencia: vig,
      dias: vig.dias,
      vencido: vig.vencido,
      emEncerramento: vig.emEncerramento,
      elegivel: vig.dias != null && vig.dias <= 30,
      stages,
      completedCount: stages.filter((s) => s.completado).length,
      allCompleted,
      currentStage: pending ? pending.num : 5,
      pendingStage: pending ? pending.num : null,
      pendingKey: pending ? pending.key : "",
      pendingLabel: allCompleted ? "Encerramento concluído nas 5 etapas" : `Pendente: ${pending.pendencia}`,
      provoked,
      fiscalTermDone,
      relatorioFinalDone,
      assinaturaCelDone,
      sistemasDone,
      fontes: {
        subprocessos: procs.length,
        eventos: events.length,
        sigadaer: sigCount,
        zimbra: zMsgs.length,
      },
    };
  }

  function formatFiscalTitleCase(rawName) {
    const cleaned = String(rawName || "")
      .replace(/^\s*(?:subst\.?|substituto|titular)\s*[:\-]?\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return "";
    const ranksKeepUpper = new Set(["1T", "2T", "3S", "2S", "1S", "SO", "S1", "S2", "CB", "TB", "MB", "BR"]);
    const ranksTitle = { CEL: "Cel", TC: "Ten Cel", MAJ: "Maj", MJ: "Maj", CAP: "Cap", CP: "Cap", TEN: "Ten", ASP: "Asp", SGT: "Sgt", CB: "Cb" };
    const lowerWords = new Set(["de", "da", "do", "dos", "das", "e"]);
    const quadrosUpper = new Set(["INT", "CCO", "ENG", "BEI", "TEE", "BFT", "QSS", "QOINT", "ADM", "SAD", "SEL", "SIN", "MED", "DENT", "FARM"]);

    return cleaned.split(" ").map((tok, idx) => {
      const up = tok.toUpperCase();
      if (idx <= 1 && ranksKeepUpper.has(up)) return up === "CB" ? "Cb" : up;
      if (idx <= 1 && ranksTitle[up]) return ranksTitle[up];
      if (idx <= 2 && quadrosUpper.has(up)) return up;
      if (idx > 0 && lowerWords.has(tok.toLowerCase())) return tok.toLowerCase();
      return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
    }).join(" ");
  }

  function parseFiscalList(fiscalStr, contrato) {
    const m = contrato?.meta_gestao || {};
    const names = [];
    const pushUnique = (raw) => {
      const f = formatFiscalTitleCase(raw);
      if (!f || /nao cadastrado|não cadastrado/i.test(f)) return;
      if (!names.some((n) => norm(n) === norm(f))) names.push(f);
    };

    if (fiscalStr) {
      String(fiscalStr).split(/\s*(?:\/|\be\b|,|;)\s*/i).forEach(pushUnique);
    } else {
      const tit = contrato ? getFiscalTitularDisplay(contrato) : "";
      if (tit) pushUnique(tit);
      if (m.fiscal_substituto) pushUnique(m.fiscal_substituto);
    }
    return names;
  }

  function buildFiscalGreeting(names) {
    if (!names.length) return "Prezado(a) Fiscal,";
    if (names.length === 1) return `Prezado(a) ${names[0]},`;
    if (names.length === 2) return `Prezados ${names[0]} e ${names[1]},`;
    return `Prezados ${names.slice(0, -1).join(", ")} e ${names[names.length - 1]},`;
  }

  function formatCompanyClean(raw) {
    const s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s) return "a empresa contratada";
    const keepUpper = new Set(["BASM", "FAB", "COMAER", "S/A", "S.A.", "S.A", "ME", "EPP", "EIRELI", "CNPJ", "BR", "RS", "TI", "TIC"]);
    const lowerWords = new Set(["de", "da", "do", "dos", "das", "e", "em", "com", "para", "por"]);
    return s.split(" ").map((tok, idx) => {
      const up = tok.toUpperCase();
      if (keepUpper.has(up)) return up;
      if (up === "LTDA" || up === "LTDA.") return "Ltda";
      if (/^[A-Z]\.$/.test(up)) return up;
      if (idx > 0 && lowerWords.has(tok.toLowerCase())) return tok.toLowerCase();
      if (tok.includes("-")) {
        return tok.split("-").map((p) => p ? p.charAt(0).toUpperCase() + p.slice(1).toLowerCase() : "").join("-");
      }
      return tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase();
    }).join(" ");
  }

  function formatObjectNatural(rawObj) {
    let s = String(rawObj || "").replace(/\s+/g, " ").trim().replace(/\.$/, "");
    if (!s) return "";
    const letters = s.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "");
    const upperLetters = s.replace(/[^A-ZÀ-ÖØ-Þ]/g, "");
    if (letters.length >= 10 && upperLetters.length / letters.length > 0.65) {
      s = s.toLowerCase();
      s = s.replace(/\bbasm\b/gi, "BASM").replace(/\bfab\b/gi, "FAB").replace(/\bgsau\b/gi, "GSAU").replace(/\bsiloms\b/gi, "SILOMS");
    } else {
      s = s.charAt(0).toLowerCase() + s.slice(1);
    }
    s = s.replace(/^(?:contratação de empresa especializada (?:em|na|no|para)\s+(?:prestação de serviços de\s+)?)/i, "");
    if (s.length > 95) s = `${s.slice(0, 92).replace(/\s+\S*$/, "")}...`;
    return s;
  }

  function detectEmailScenario(al) {
    if (al.cenario) return al.cenario;
    const t = norm(`${al.tipo_alerta || ""} ${al.resumo || ""} ${al.providencia || ""}`);
    if (t.includes("encerramento") || (al.dias != null && al.dias <= 0 && !t.includes("reajust") && !t.includes("inercia"))) {
      return "vigencia_encerrada";
    }
    if (t.includes("prorrog") || t.includes("vigenc")) return "vigencia_proxima";
    if (t.includes("reajust")) return "reajuste";
    if (t.includes("saldo") || t.includes("empenho baixo") || t.includes("reforco")) return "saldo_baixo";
    if (t.includes("inercia") || t.includes("parado") || t.includes("prazo vencido")) return "inercia_prazo";
    if (t.includes("subprocesso") || t.includes("faturamento") || t.includes("siloms")) return "pendencia_siloms";
    return "vigencia_proxima";
  }

  // ---- Radar Automático de Diligências (Apps Script -> Hub) ----
  function computeRadarDiligencias(referenceDate) {
    const diasProrr = Number(hs.config.diligencia_dias_prorrogacao || 90);
    const diasReaj = Number(hs.config.diligencia_dias_reajuste || 60);
    const alerts = [];

    hs.contratos.forEach((c) => {
      const m = c.meta_gestao || {};
      const fiscal = getFiscalTitularDisplay(c) || "Fiscal não cadastrado";
      const sub = m.fiscal_substituto ? ` / ${m.fiscal_substituto}` : "";
      const emp = getEmpresaDisplay(c);

      // 1) Alerta de Prorrogação / Encerramento: SEMPRE recalcula dias reais pela data_final quando disponível
      let diasVig = c.data_final ? computeDaysFromDate(c.data_final, referenceDate) : null;
      if (diasVig == null && c.prazo_vigencia_dias != null) {
        diasVig = Number(c.prazo_vigencia_dias);
      }
      const closureStage = (diasVig != null && diasVig <= 30)
        ? evaluateContractClosureStage(c, { referenceDate, fin360: getContrato360(c) })
        : null;

      if (diasVig != null && diasVig <= diasProrr && diasVig >= -180) {
        const vencido = diasVig <= 0;
        const tipo = vencido ? "Encerramento contratual" : "Prorrogação contratual";
        const jaReg = hs.diligencias.find((d) =>
          d.numero_contrato === c.numero_contrato
          && norm(d.tipo_alerta).includes(vencido ? "encerr" : "prorrog")
          && d.status !== "Resolvido"
        );
        const prazoDiasUteis = vencido ? 5 : (diasVig <= 30 ? 3 : 5);
        const prazoFuturo = addBusinessDaysLocal(prazoDiasUteis, referenceDate);
        alerts.push({
          key: `prorr:${c.numero_contrato}`,
          cenario: vencido ? "vigencia_encerrada" : "vigencia_proxima",
          contrato: c,
          numero_contrato: c.numero_contrato,
          empresa: emp,
          fiscal: `${fiscal}${sub}`,
          tipo_alerta: tipo,
          urgencia: diasVig <= 30 ? "err" : "warn",
          dias: diasVig,
          data_evento: c.data_final || "",
          closureStage,
          pendencia_etapa: closureStage && !closureStage.allCompleted ? closureStage.pendingLabel : "",
          resumo: `A vigência ${verbalizeDateDiff(diasVig, c.data_final, "vigencia")}.${closureStage && !closureStage.allCompleted ? ` ${closureStage.pendingLabel}.` : ""}`,
          prazo_dias_uteis: prazoDiasUteis,
          prazo: `Em até ${prazoDiasUteis} dias úteis (${prazoFuturo})`,
          providencia: vencido
            ? (closureStage && !closureStage.allCompleted ? closureStage.pendingLabel : "Conferir pendências finais e encaminhar o termo de encerramento ou justificativa")
            : "Informar interesse na prorrogação ou nova contratação e instruir o processo no SILOMS",
          diligenciaAtiva: jaReg || null,
        });
      }

      // 2) Alerta de Reajuste (aniversário da Proposta ou Mapa Comparativo)
      const dataBase = m.data_reajuste || m.vencimento_proposta || m.vencimento_mapa || "";
      if (dataBase) {
        const aniv = nextAnniversaryInfo(dataBase);
        if (aniv && aniv.dias >= -15 && aniv.dias <= diasReaj) {
          const jaReg = hs.diligencias.find((d) =>
            d.numero_contrato === c.numero_contrato
            && norm(d.tipo_alerta).includes("reajust")
            && d.status !== "Resolvido"
          );
          const prazoDiasUteis = aniv.dias <= 15 ? 3 : 5;
          const prazoFuturo = addBusinessDaysLocal(prazoDiasUteis, referenceDate);
          alerts.push({
            key: `reaj:${c.numero_contrato}`,
            cenario: "reajuste",
            contrato: c,
            numero_contrato: c.numero_contrato,
            empresa: emp,
            fiscal: `${fiscal}${sub}`,
            tipo_alerta: "Reajuste contratual",
            urgencia: aniv.dias <= 20 ? "err" : "info",
            dias: aniv.dias,
            data_evento: aniv.dataBr || "",
            resumo: `Aniversário da data-base (${m.criterio_reajuste || "Proposta"}: ${dataBase}) ${verbalizeDateDiff(aniv.dias, aniv.dataBr, "evento")}.`,
            prazo_dias_uteis: prazoDiasUteis,
            prazo: `Em até ${prazoDiasUteis} dias úteis (${prazoFuturo})`,
            providencia: "Verificar eventual pedido de reajuste junto à contratada e instruir apostilamento no SILOMS",
            diligenciaAtiva: jaReg || null,
          });
        }
      }
    });

    return alerts.sort((a, b) => a.dias - b.dias);
  }

  function buildDiligenciaEmail(al, opts = {}) {
    const refDate = opts.referenceDate || null;
    const c = al.contrato || {};
    const m = c.meta_gestao || {};
    const scenario = detectEmailScenario(al);

    const empClean = formatCompanyClean(al.empresa || getEmpresaDisplay(c));
    const empShort = m.abreviacao
      ? formatCompanyClean(m.abreviacao)
      : empClean.replace(/\s+(?:Ltda|S\/A|S\.A\.?|ME|EPP|EIRELI)$/i, "").trim();
    const objNatural = formatObjectNatural(c.objeto || al.objeto || "");
    const fiscalNames = parseFiscalList(al.fiscal, c);
    const greeting = buildFiscalGreeting(fiscalNames);

    const dataEvt = al.data_evento || c.data_final || "";
    const diasCalc = dataEvt ? computeDaysFromDate(dataEvt, refDate) : (al.dias != null ? Number(al.dias) : null);

    // Prazo de retorno SEMPRE no futuro (nunca data passada)
    const diasUteisRetorno = Number(al.prazo_dias_uteis || ((diasCalc != null && diasCalc <= 15 && diasCalc > -999 && scenario !== "vigencia_encerrada") ? 3 : 5));
    const dataRetornoFuturo = addBusinessDaysLocal(diasUteisRetorno, refDate);
    const prazoTexto = `nos próximos ${diasUteisRetorno} dias úteis (até ${dataRetornoFuturo})`;

    const contextoParen = [objNatural, c.pag ? `PAG ${c.pag}` : ""].filter(Boolean).join(", ");
    const abertura = `Entro em contato a respeito do Contrato nº ${al.numero_contrato}, firmado com a ${empClean}${contextoParen ? ` (${contextoParen})` : ""}.`;

    let temaAssunto = "Acompanhamento contratual";
    let paragrafoCentral = "";

    if (scenario === "vigencia_encerrada") {
      temaAssunto = "Encerramento contratual";
      const quando = verbalizeDateDiff(diasCalc, dataEvt, "vigencia");
      paragrafoCentral = `Verificamos em nosso acompanhamento que a vigência contratual ${quando} e ainda não consta o encerramento definitivo no processo. Para regularizarmos a situação, peço a gentileza de conferirem eventuais pendências finais e encaminharem o termo de encerramento (ou justificativa, caso haja alguma pendência em andamento) diretamente pelo subprocesso no SILOMS, ou retornarem por este e-mail ${prazoTexto}.`;
    } else if (scenario === "vigencia_proxima") {
      temaAssunto = "Prorrogação ou nova contratação";
      const quando = verbalizeDateDiff(diasCalc, dataEvt, "vigencia");
      paragrafoCentral = `Verificamos que a vigência do contrato ${quando}. Para evitarmos descontinuidade dos serviços, peço a gentileza de avaliarem se há interesse na prorrogação (ou necessidade de nova contratação) e iniciarem a instrução correspondente no SILOMS, ou nos retornarem por este e-mail ${prazoTexto}.`;
    } else if (scenario === "reajuste") {
      temaAssunto = "Data-base de reajuste contratual";
      const quando = verbalizeDateDiff(diasCalc, dataEvt, "evento");
      paragrafoCentral = `O aniversário da data-base de reajuste do contrato ${quando}. Peço a gentileza de verificarem se houve solicitação formal da contratada e, sendo o caso, instruírem o pedido de apostilamento no SILOMS para acompanhamento, ou retornarem por este e-mail ${prazoTexto}.`;
    } else if (scenario === "saldo_baixo") {
      temaAssunto = "Saldo de empenho";
      const detalheSaldo = al.saldo_info ? ` (${al.saldo_info})` : "";
      paragrafoCentral = `Identificamos em nosso acompanhamento que o saldo disponível em empenho para este contrato está reduzido${detalheSaldo}. Para não comprometer os próximos faturamentos, peço a gentileza de conferirem a previsão de consumo e solicitarem reforço ou novo empenho no SILOMS, ou retornarem por este e-mail ${prazoTexto}.`;
    } else if (scenario === "inercia_prazo") {
      temaAssunto = "Andamento de pendência no SILOMS";
      const detalhePend = al.detalhe_pendencia ? ` (${al.detalhe_pendencia})` : "";
      paragrafoCentral = `Notamos que há uma pendência em aberto para este contrato sem movimentação recente${detalhePend}. Para mantermos o processo em dia, peço a gentileza de verificarem a situação no SILOMS e darem sequência às providências, ou retornarem por este e-mail ${prazoTexto}.`;
    } else {
      temaAssunto = al.doc_id ? `Subprocesso ${al.doc_id} no SILOMS` : "Pendência de faturamento no SILOMS";
      const detalhe = String(al.detalhe_pendencia || al.providencia || "").trim().replace(/\.$/, "");
      paragrafoCentral = `Identificamos uma pendência no acompanhamento deste contrato no SILOMS${al.doc_id ? ` (subprocesso ${al.doc_id})` : ""}${detalhe ? `: ${detalhe.charAt(0).toLowerCase() + detalhe.slice(1)}` : ""}. Peço a gentileza de conferirem o processo e registrarem as providências no SILOMS, ou retornarem por este e-mail ${prazoTexto}.`;
    }

    const refExtra = m.portaria ? `Referência: Portaria de Fiscalização ${m.portaria}.` : "";

    const assunto = `Contrato nº ${al.numero_contrato} (${empShort}) - ${temaAssunto}`.replace(/--+/g, "-").replace(/—/g, "-");
    const corpoLinhas = [
      greeting,
      "",
      abertura,
      "",
      paragrafoCentral,
    ];
    if (refExtra) corpoLinhas.push("", refExtra);
    corpoLinhas.push(
      "",
      "Qualquer dúvida, fico à disposição.",
      "",
      "Atenciosamente,",
      "Subseção de Contratos - BASM"
    );

    const corpo = corpoLinhas.join("\n").replace(/--+/g, "-").replace(/—/g, "-");
    return {
      numero_contrato: al.numero_contrato,
      tipo_alerta: temaAssunto,
      cenario: scenario,
      fiscal: fiscalNames.join(", ") || al.fiscal || "",
      email_destino: m.email_fiscal || "",
      providencia: al.providencia || "",
      prazo: `Até ${dataRetornoFuturo} (${diasUteisRetorno} dias úteis)`,
      observacoes: al.resumo || "",
      assunto,
      corpo,
      aiRefining: false,
    };
  }

  // ---- Índice de Pessoas / Fiscais (Consulta por Militar) ----
  function buildPeopleIndex() {
    const map = new Map();
    hs.contratos.forEach((c) => {
      const com = getContratoComissao(c);
      com.forEach((m) => {
        const display = (m.guerra || m.nome || "").trim();
        if (!display) return;
        // Normaliza chave para agrupar variações leves do mesmo militar
        const key = norm(display).replace(/\bsaram\s*\d+/g, "").replace(/\s+/g, " ").trim();
        if (!key) return;
        if (!map.has(key)) {
          map.set(key, { key, nome: display, nomeCompleto: m.nome || display, vinculos: [] });
        }
        const entry = map.get(key);
        if ((m.nome || "").length > entry.nomeCompleto.length) entry.nomeCompleto = m.nome;
        if (!entry.vinculos.some((v) => v.numero_contrato === c.numero_contrato && v.papel === m.papel)) {
          entry.vinculos.push({
            numero_contrato: c.numero_contrato,
            papel: m.papel,
            empresa: getEmpresaDisplay(c),
            objeto: c.objeto || "",
            portaria: c.meta_gestao?.portaria || "",
            data_final: c.data_final || "",
            prazo_vigencia_dias: c.prazo_vigencia_dias,
          });
        }
      });
    });
    return [...map.values()].sort((a, b) => b.vinculos.length - a.vinculos.length || a.nome.localeCompare(b.nome, "pt-BR"));
  }

  // ---- Filtro de Lotação (A4: 3 escopos objetivos + busca na carteira completa sem perda) ----
  function getLotacaoFilterCtx() {
    return {
      omitSet: new Set((hs.config.ils_omitidos || []).map((x) => String(x).toUpperCase())),
      pis: (hs.config.pis_contratos || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean),
      acoes: (hs.config.acoes_extras || []).map((x) => String(x).trim().toUpperCase()).filter(Boolean),
      exclGsau: Boolean(hs.config.excluir_gsau),
    };
  }

  function normalizeLotMode(mode) {
    if (!mode || mode === "contratos") return "vinculados";
    return mode;
  }

  function classifyLotacaoItem(il, ctx) {
    const indUp = String(il.indicador || "").toUpperCase();
    const isOmit = ctx.omitSet.has(indUp);
    const hasSaldo = Number(il.saldo || 0) > 0;
    const isVinculado = il.vinculado_contrato === true;
    const pi = String(il.plano_interno || "").toUpperCase();
    const ac = String(il.acao || "").toUpperCase();
    const desc = `${il.raw?.["Descrição"] || ""} ${il.raw?.["Observação"] || ""} ${il.ug_cred || ""} ${il.projetos || ""}`.toUpperCase();
    const ehGsau = /GSAU|ES-SM|ESSM|SAUDE|SAÚDE/.test(desc) || pi.startsWith("SS") || pi.startsWith("SA");
    const matchPi = ctx.pis.some((p) => pi.includes(p));
    const matchAcao = ctx.acoes.some((a) => ac.includes(a) || pi.includes(a) || desc.includes(a));
    const gsauBlocked = ctx.exclGsau && ehGsau && !isVinculado;
    const isCompativel = !gsauBlocked && (isVinculado || matchPi || matchAcao);
    return { indUp, isOmit, hasSaldo, isVinculado, isCompativel, desc };
  }

  function filterLotacaoWithMeta(items) {
    const q = norm(hs.q);
    const fullSearch = q.length >= 2;
    const mode = normalizeLotMode(hs.lotMode);
    const ctx = getLotacaoFilterCtx();
    const results = [];

    (items || []).forEach((il) => {
      const info = classifyLotacaoItem(il, ctx);
      const matchesScope = mode === "omitidos"
        ? info.isOmit
        : mode === "vinculados"
          ? (!info.isOmit && info.isVinculado)
          : mode === "compativeis"
            ? (!info.isOmit && info.isCompativel)
            : !info.isOmit;

      const matchesZeroRule = mode === "omitidos" ? true : (hs.lotShowZero || info.hasSaldo);
      const inActiveFilter = matchesScope && matchesZeroRule;

      if (q) {
        const hay = norm(`${il.indicador} ${il.plano_interno} ${il.ptres} ${il.natureza} ${il.subelemento} ${il.acao} ${il.notas_credito} ${(il.contratos_vinculados || []).join(" ")} ${info.desc}`);
        if (!hay.includes(q)) return;
      }

      if (!fullSearch && !inActiveFilter) return;

      let outOfFilter = false;
      let outOfFilterLabel = "";
      if (fullSearch && !inActiveFilter) {
        outOfFilter = true;
        if (info.isOmit && mode !== "omitidos") {
          outOfFilterLabel = "Fora do filtro · Omitido";
        } else if (!info.hasSaldo && !hs.lotShowZero) {
          outOfFilterLabel = matchesScope ? "Zerado" : "Fora do filtro · Zerado";
        } else if (info.hasSaldo) {
          outOfFilterLabel = "Fora do filtro · Saldo livre";
        } else {
          outOfFilterLabel = "Fora do filtro";
        }
      }

      results.push({ il, outOfFilter, outOfFilterLabel, info });
    });

    return results;
  }

  function filterLotacao(items) {
    return filterLotacaoWithMeta(items).map((x) => x.il);
  }

  function tipoRegistroLabel(tr) {
    return ({
      empenho: "NE emitida",
      solicitacao: "Solicitação",
      anulacao_reforco: "Anulação/Reforço",
      pendente_assinatura: "Pendente de assinatura",
    }[tr] || String(tr || "").replace(/_/g, " "));
  }

  // ---- 1. ABA CONTRATOS (Visual Executivo Liquid Glass + Comissões + Pessoa + Todos Subprocessos) ----
  function filterContratosList(contratosList = hs.contratos, opts = {}) {
    const q = norm(opts.q !== undefined ? opts.q : hs.q);
    const cttFilter = opts.cttFilter !== undefined ? opts.cttFilter : hs.cttFilter;
    const cttTipo = opts.cttTipo !== undefined ? opts.cttTipo : hs.cttTipo;
    const filtered = (contratosList || []).filter((c) => {
      if (isLegacyPlanilhaContrato(c)) return false;
      const tipoCtt = getContratoTipo(c);
      if (cttTipo && cttTipo !== "all") {
        if (cttTipo === "__sem_tipo__") {
          if (tipoCtt) return false;
        } else if (norm(tipoCtt) !== norm(cttTipo)) {
          return false;
        }
      }
      if (cttFilter === "v90") {
        const vig = getContractVigenciaInfo(c);
        if (!(vig.dias != null && vig.dias <= 90)) return false;
      }
      if (cttFilter === "rsc" && !(Number(c.rsc_total_pendentes || 0) > 0)) return false;
      if (cttFilter === "falta_assinar") {
        const f360 = getContrato360(c);
        if (!(Number(f360?.qtd_solicitacoes_falta_assinar || 0) > 0)) return false;
      }
      if (cttFilter === "liq15d") {
        const f360 = getContrato360(c);
        if (!(Number(f360?.qtd_liquidacoes_paradas_15d || 0) > 0)) return false;
      }
      if (cttFilter === "sem_meta" && (getFiscalTitularDisplay(c) && c.meta_gestao?.portaria)) return false;
      if (cttFilter === "pend") {
        const lk = getLinksForContrato(c);
        const nfAtiva = lk.nfs.some((n) => getLiqStageNum(n) < 8);
        if (!lk.empsTram.length && !lk.allProcs.length && !nfAtiva) return false;
      }
      if (q) {
        const m = c.meta_gestao || {};
        const comTxt = getContratoComissao(c).map((x) => `${x.nome} ${x.guerra} ${x.papel}`).join(" ");
        const hay = norm(`${c.numero_contrato} ${c.pag} ${getEmpresaDisplay(c)} ${c.objeto} ${c.acao} ${tipoCtt} ${m.abreviacao || ""} ${m.portaria || ""} ${m.lei || ""} ${comTxt}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return filtered.sort((a, b) => {
      const da = getContractVigenciaInfo(a).dias;
      const db = getContractVigenciaInfo(b).dias;
      if (da == null && db == null) return String(a.numero_contrato || "").localeCompare(String(b.numero_contrato || ""));
      if (da == null) return 1;
      if (db == null) return -1;
      if (da !== db) return da - db;
      return String(a.numero_contrato || "").localeCompare(String(b.numero_contrato || ""));
    });
  }

  function renderContratoTipoDropdownHTML() {
    const counts = new Map();
    let semTipoCount = 0;
    const extraTypes = [];
    const ccoNormSet = new Set(CONTRACT_TYPES_CCO.map((t) => norm(t)));
    hs.contratos.forEach((c) => {
      const t = getContratoTipo(c);
      if (!t) {
        semTipoCount += 1;
        return;
      }
      const key = norm(t);
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!ccoNormSet.has(key) && !extraTypes.some((x) => norm(x) === key)) {
        extraTypes.push(t);
      }
    });
    const orderedTypes = [...CONTRACT_TYPES_CCO, ...extraTypes];
    const activeLabel = hs.cttTipo === "all"
      ? "Todos os tipos"
      : (hs.cttTipo === "__sem_tipo__" ? "Sem classificação" : hs.cttTipo);
    const activeCnt = hs.cttTipo === "all"
      ? hs.contratos.length
      : (hs.cttTipo === "__sem_tipo__" ? semTipoCount : (counts.get(norm(hs.cttTipo)) || 0));

    return `
      <div class="mo-dd-wrap" id="sh-ctt-tipo-dd">
        <button type="button" class="mo-dd-trigger" id="sh-ctt-tipo-btn" aria-haspopup="listbox" aria-expanded="${hs.cttTipoOpen ? "true" : "false"}" onclick="window.SCONT_SILOMS_HUB.toggleCttTipoMenu(event)">
          <span class="mo-dd-trigger-main">
            <span class="mo-dd-prefix">Tipo de contrato:</span>
            <span class="mo-dd-value">${esc(activeLabel)}</span>
            <span class="mo-dd-badge tabular">${activeCnt}</span>
          </span>
          <svg class="mo-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div class="mo-dd-menu ${hs.cttTipoOpen ? "open" : ""}" id="sh-ctt-tipo-menu" role="listbox" aria-label="Filtrar por tipo de contrato">
          <button type="button" class="mo-dd-opt ${hs.cttTipo === "all" ? "active" : ""}" role="option" aria-selected="${hs.cttTipo === "all" ? "true" : "false"}" onclick="window.SCONT_SILOMS_HUB.setCttTipo('all')">
            <span>Todos os tipos</span>
            <span class="mo-dd-opt-cnt tabular">${hs.contratos.length}</span>
          </button>
          <div class="mo-dd-sep" role="separator"></div>
          ${orderedTypes.map((tipo) => {
            const cnt = counts.get(norm(tipo)) || 0;
            const isAct = norm(hs.cttTipo) === norm(tipo);
            return `
              <button type="button" class="mo-dd-opt ${isAct ? "active" : ""}" role="option" aria-selected="${isAct ? "true" : "false"}" onclick="window.SCONT_SILOMS_HUB.setCttTipo('${esc(tipo)}')">
                <span>${esc(tipo)}</span>
                <span class="mo-dd-opt-cnt tabular">${cnt}</span>
              </button>`;
          }).join("")}
          ${semTipoCount > 0 ? `
            <div class="mo-dd-sep" role="separator"></div>
            <button type="button" class="mo-dd-opt ${hs.cttTipo === "__sem_tipo__" ? "active" : ""}" role="option" aria-selected="${hs.cttTipo === "__sem_tipo__" ? "true" : "false"}" onclick="window.SCONT_SILOMS_HUB.setCttTipo('__sem_tipo__')">
              <span>Sem classificação</span>
              <span class="mo-dd-opt-cnt tabular">${semTipoCount}</span>
            </button>` : ""}
        </div>
      </div>
    `;
  }

  function getSelectedContrato(list) {
    const items = Array.isArray(list) ? list : filterContratosList();
    if (!items.length) return null;
    if (hs.expandedCtt) {
      const found = items.find((c) => c.numero_contrato === hs.expandedCtt);
      if (found) return found;
    }
    return items[0];
  }

  function formatAutonomiaLabel(fin360) {
    if (!fin360 || fin360.autonomia_meses_empenho == null) return null;
    const auto = Number(fin360.autonomia_meses_empenho);
    if (!Number.isFinite(auto)) return null;
    const rest = fin360.meses_restantes_vigencia != null ? Number(fin360.meses_restantes_vigencia) : null;
    const warn = auto < 2 || (rest != null && rest > 0 && auto < rest * 0.75);
    return {
      text: auto >= 99 ? ">99m" : `${auto.toFixed(1).replace(".", ",")}m`,
      warn,
      critical: auto < 1,
    };
  }

  function renderContratoClosureHTML(c, closure, vigInfo) {
    const vig = vigInfo || getContractVigenciaInfo(c);
    const stage = closure || evaluateContractClosureStage(c, { fin360: getContrato360(c) });
    if (!stage) return "";
    const tone = vig.vencido ? "err" : "warn";
    return `
      <div class="sh-detail-subbox sh-closure-box">
        <div class="sh-box-head">
          <span>Encerramento contratual · 5 etapas</span>
          <span class="sh-pill ${tone} tabular">${esc(vig.label || "Vigência")}</span>
        </div>
        <div class="sh-closure-pending ${stage.allCompleted ? "is-done" : ""}">${esc(stage.pendingLabel)}</div>
        <div class="sh-mini-list">
          ${stage.stages.map((s) => `
            <div class="sh-mini-row ${s.completado ? "" : "warn"}">
              <div>
                <strong>${s.num}. ${esc(s.titulo)}</strong>
                ${s.evidencia ? `<div style="font-size:11px;color:var(--text-meta);">${esc(s.evidencia)}</div>` : ""}
              </div>
              <span class="sh-pill ${s.completado ? "ok" : "warn"}">${s.completado ? "Concluída" : "Pendente"}</span>
            </div>`).join("")}
        </div>
      </div>
    `;
  }

  function renderSelectedContratoPaneHTML(list) {
    const c = getSelectedContrato(list);
    if (!c) {
      return `
        <div class="zm-detail-empty">
          <div class="zm-empty-title">Nenhum contrato selecionado</div>
          <div class="zm-empty-sub">Selecione um contrato na lista ao lado ou ajuste os filtros.</div>
        </div>`;
    }
    requestContratoRaw(c);
    const lk = getLinksForContrato(c);
    const fin360 = getContrato360(c);
    const meta = c.meta_gestao || {};
    const vig = getContractVigenciaInfo(c);
    const dias = vig.dias;
    const vigTone = vig.tone;
    const execPct = Number(c.valor_total) > 0 ? Math.min(100, Math.round((Number(c.valor_liquidado) / Number(c.valor_total)) * 100)) : 0;
    const tipoCtt = getContratoTipo(c);
    const fiscal = getFiscalTitularDisplay(c);
    const empresa = getEmpresaDisplay(c);
    const anivReaj = meta.data_reajuste ? nextAnniversaryInfo(meta.data_reajuste) : null;
    const comCount = getContratoComissao(c).length;
    const autoInfo = formatAutonomiaLabel(fin360);
    const faltaAssCount = Number(fin360?.qtd_solicitacoes_falta_assinar || 0);
    const liq15Count = Number(fin360?.qtd_liquidacoes_paradas_15d || 0);
    const cgMatch = Boolean(fin360?.compras_gov_match);
    const cgAtos = Number(fin360?.compras_gov_atos_count || 0);
    const ctxBack = hs.returnToContext;

    return `
      ${ctxBack ? `
        <div class="sh-ctx-back-bar">
          <button type="button" class="ck-btn quiet sh-ctx-back-btn" onclick="window.SCONT_SILOMS_HUB.returnToPrevContext()">
            ${sfIcon("chevron-left", 14, 1.9)}
            <span>Voltar para ${esc(ctxBack.label || "Financeiro")}</span>
          </button>
        </div>` : ""}
      <header class="sh-detail-hero">
        <div class="sh-detail-hero-top">
          <div class="sh-detail-hero-titles">
            <div class="sh-ctt-top">
              <h2 class="sh-detail-title">${esc(c.numero_contrato)}</h2>
              ${tipoCtt ? `<span class="sh-pill sh-pill-tipo">${esc(tipoCtt)}</span>` : ""}
              ${meta.lei ? `<span class="sh-pill">Lei ${esc(meta.lei)}</span>` : ""}
              ${dias != null ? `<span class="sh-pill ${vigTone} tabular">${esc(vig.label)}</span>` : ""}
              ${anivReaj && anivReaj.dias <= 60 && anivReaj.dias >= -15 ? `<span class="sh-pill warn tabular">Reajuste ${anivReaj.dias <= 0 ? "agora" : `em ${plural(anivReaj.dias, "dia", "dias")}`}</span>` : ""}
              ${faltaAssCount > 0 ? `<span class="sh-pill err tabular">${plural(faltaAssCount, "solicitação p/ assinar", "solicitações p/ assinar")}</span>` : ""}
              ${liq15Count > 0 ? `<span class="sh-pill err tabular">${plural(liq15Count, "liq. ≥ 15d", "liq. ≥ 15d")}</span>` : ""}
              ${cgMatch ? `<span class="sh-pill cg-badge">${sfIcon("check-circle", 11, 2)}<span>ComprasGov${cgAtos > 0 ? ` · ${cgAtos} ato${cgAtos === 1 ? "" : "s"}` : ""}</span></span>` : ""}
              ${Number(c.rsc_total_pendentes) > 0 ? `<span class="sh-pill warn tabular">${c.rsc_total_pendentes} RSC</span>` : ""}
            </div>
            <div class="sh-detail-company">${esc(empresa)}</div>
            <div class="sh-detail-obj">${esc(c.objeto || "Sem descrição")}</div>
          </div>
          ${Number(c.valor_total) > 0 ? `
            <div class="sh-detail-fin-box">
              <div class="sh-fin-val tabular">${esc(fmtBRL(c.valor_total))}</div>
              <div class="sh-fin-sub tabular">Liq. ${execPct}%${autoInfo ? ` · <span class="${autoInfo.warn ? "sh-autonomia-warn" : ""}">Auton. ${esc(autoInfo.text)}</span>` : ""}</div>
              <div class="sh-bar"><span style="width:${execPct}%;"></span></div>
            </div>` : ""}
        </div>
        <div class="sh-ctt-meta-row">
          <span><strong>Fiscal:</strong> ${esc(fiscal || "Pendente cadastro")}${comCount > 1 ? ` (+${comCount - 1})` : ""}</span>
          ${c.pag ? `<span class="tabular"><strong>PAG:</strong> ${esc(c.pag)}</span>` : ""}
          ${c.data_final ? `<span class="tabular"><strong>Vigência:</strong> ${esc(c.data_final)}</span>` : ""}
          ${meta.data_reajuste ? `<span class="tabular"><strong>Reajuste (${esc(meta.criterio_reajuste || "Base")}):</strong> ${esc(meta.data_reajuste)}</span>` : ""}
          <button type="button" class="sg-primary-btn sm sh-hero-emp-btn" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(c.numero_contrato)}','empenho')">+ Solicitar Empenho</button>
        </div>
      </header>
      ${renderContratoDetail(c, lk, fin360)}
    `;
  }

  function renderContratosListHTML() {
    const list = filterContratosList();
    if (!list.length) return `<div class="zm-empty"><div class="zm-empty-title">Nenhum contrato encontrado</div><div class="zm-empty-sub">Ajuste a busca ou os filtros acima.</div></div>`;
    const sel = getSelectedContrato(list);
    const activeNum = sel ? sel.numero_contrato : "";

    return list.map((c) => {
      const isActive = c.numero_contrato === activeNum;
      const vig = getContractVigenciaInfo(c);
      const dias = vig.dias;
      const vigTone = vig.tone;
      const closure = vig.emEncerramento ? evaluateContractClosureStage(c, { fin360: getContrato360(c) }) : null;
      const execPct = Number(c.valor_total) > 0 ? Math.min(100, Math.round((Number(c.valor_liquidado) / Number(c.valor_total)) * 100)) : 0;
      const tipoCtt = getContratoTipo(c);
      const fiscal = getFiscalTitularDisplay(c);
      const empresa = getEmpresaDisplay(c);
      const fin360 = getContrato360(c);
      const autoInfo = formatAutonomiaLabel(fin360);
      const faltaAssCount = Number(fin360?.qtd_solicitacoes_falta_assinar || 0);
      const liq15Count = Number(fin360?.qtd_liquidacoes_paradas_15d || 0);
      const cgMatch = Boolean(fin360?.compras_gov_match);
      const cgAtos = Number(fin360?.compras_gov_atos_count || 0);
      const hasSignals = tipoCtt || faltaAssCount > 0 || liq15Count > 0 || cgMatch || Number(c.rsc_total_pendentes) > 0;
      return `
        <article class="sh-mail-row ${isActive ? "is-active" : ""}" data-ctt="${esc(c.numero_contrato)}" onclick="window.SCONT_SILOMS_HUB.toggleCtt('${esc(c.numero_contrato)}')">
          <div class="sh-mail-row-top">
            <strong class="sh-mail-num">${esc(c.numero_contrato)}</strong>
            ${dias != null ? `<span class="sh-pill ${vigTone} tabular">${esc(vig.label)}</span>` : ""}
          </div>
          <div class="sh-mail-company">${esc(empresa)}</div>
          <div class="sh-mail-obj">${esc(c.objeto || "Sem descrição")}</div>
          ${closure && !closure.allCompleted ? `<div class="sh-mail-closure-pending">${esc(closure.pendingLabel)}</div>` : ""}
          <div class="sh-mail-meta">
            <span class="sh-mail-fiscal">${esc(fiscal || "Fiscal pendente")}</span>
            ${Number(c.valor_total) > 0 ? `<span class="sh-mail-val tabular">${execPct}%${autoInfo ? ` · <span class="${autoInfo.warn ? "sh-autonomia-warn" : ""}">aut. ${esc(autoInfo.text)}</span>` : ""}</span>` : ""}
          </div>
          ${hasSignals ? `
          <div class="sh-mail-pills">
            ${faltaAssCount > 0 ? `<span class="sh-pill err tabular">${faltaAssCount} ass. pend.</span>` : ""}
            ${liq15Count > 0 ? `<span class="sh-pill err tabular">Liq. ≥15d</span>` : ""}
            ${cgMatch ? `<span class="sh-pill cg-badge">ComprasGov${cgAtos > 0 ? ` · ${cgAtos}` : ""}</span>` : ""}
            ${Number(c.rsc_total_pendentes) > 0 ? `<span class="sh-pill warn tabular">${c.rsc_total_pendentes} RSC</span>` : ""}
            ${tipoCtt ? `<span class="sh-pill sh-pill-tipo">${esc(tipoCtt)}</span>` : ""}
          </div>` : ""}
        </article>`;
    }).join("");
  }

  function renderContratosTab() {
    const total = hs.contratos.length;
    const v90 = hs.contratos.filter((c) => {
      const d = getContractVigenciaInfo(c).dias;
      return d != null && d > 0 && d <= 90;
    }).length;
    const vencidos = hs.contratos.filter((c) => {
      const d = getContractVigenciaInfo(c).dias;
      return d != null && d <= 0;
    }).length;
    const comFaltaAss = hs.contratos.filter((c) => Number(getContrato360(c)?.qtd_solicitacoes_falta_assinar || 0) > 0).length;
    const comLiq15 = hs.contratos.filter((c) => Number(getContrato360(c)?.qtd_liquidacoes_paradas_15d || 0) > 0).length;
    const comRsc = hs.contratos.filter((c) => Number(c.rsc_total_pendentes || 0) > 0).length;
    const semMeta = hs.contratos.filter((c) => !getFiscalTitularDisplay(c) || !c.meta_gestao?.portaria).length;
    const totVal = hs.contratos.reduce((a, c) => a + Number(c.valor_total || 0), 0);
    const totLiq = hs.contratos.reduce((a, c) => a + Number(c.valor_liquidado || 0), 0);
    const execCarteiraPct = totVal > 0 ? Math.round((totLiq / totVal) * 100) : 0;

    if (hs.cttView === "pessoas") {
      return `<div class="sh-subtab-scroll" id="sh-subtab-scroll">${renderConsultaPessoas()}</div>`;
    }

    const filteredList = filterContratosList();
    const isMobile = isMobileSilomsViewport();
    const activeFilterCount = (hs.cttFilter !== "all" ? 1 : 0) + (hs.cttTipo !== "all" ? 1 : 0);
    const mobilePanelOpen = !isMobile || Boolean(hs.mobileFiltersExpanded);

    const kpiStripHTML = `
      <div class="sh-kpi-strip">
        <button type="button" class="sh-kpi-tile ${hs.cttFilter === "all" ? "is-active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('all')">
          <span class="sh-kpi-lbl">Carteira</span>
          <span class="sh-kpi-val tabular">${total}</span>
          <span class="sh-kpi-sub">${vencidos ? `${plural(vencidos, "vencido", "vencidos")} · ` : ""}${execCarteiraPct}% liquidado</span>
        </button>
        <button type="button" class="sh-kpi-tile ${hs.cttFilter === "v90" ? "is-active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('v90')">
          <span class="sh-kpi-lbl">Vigência ≤ 90d</span>
          <span class="sh-kpi-val tabular" style="color:${v90 ? "var(--sg-amber, #ff9500)" : "inherit"};">${v90}</span>
          <span class="sh-kpi-sub">prioridade prorrogação</span>
        </button>
        <button type="button" class="sh-kpi-tile ${hs.cttFilter === "falta_assinar" ? "is-active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('falta_assinar')">
          <span class="sh-kpi-lbl">Falta assinar</span>
          <span class="sh-kpi-val tabular" style="color:${comFaltaAss ? "var(--sg-red, #ff3b30)" : "inherit"};">${comFaltaAss}</span>
          <span class="sh-kpi-sub">contratos c/ pend. NE</span>
        </button>
        <button type="button" class="sh-kpi-tile ${hs.cttFilter === "liq15d" ? "is-active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('liq15d')">
          <span class="sh-kpi-lbl">Liq. parada ≥ 15d</span>
          <span class="sh-kpi-val tabular" style="color:${comLiq15 ? "var(--sg-red, #ff3b30)" : "inherit"};">${comLiq15}</span>
          <span class="sh-kpi-sub">${esc(fmtBRLCompact(totVal))} na carteira</span>
        </button>
      </div>`;

    return `
      ${!isMobile ? kpiStripHTML : ""}

      ${hs.creatingCtt ? `
        <div class="sh-cfg-box sh-apple-panel">
          <div class="sh-box-head">
            <span>Cadastrar Novo Contrato, Portaria e Reajuste</span>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.toggleCreateCtt()">Fechar</button>
          </div>
          <form class="sh-meta-form" onsubmit="event.preventDefault(); window.SCONT_SILOMS_HUB.submitNewCtt(this)">
            <input name="numero_contrato" class="ck-input" required placeholder="Nº Contrato (ex.: 025/BASM/2026)" />
            <input name="pag" class="ck-input" placeholder="PAG (ex.: 67273.001234/2026-00)" />
            <input name="fornecedor" class="ck-input" placeholder="Empresa contratada" />
            <input name="abreviacao" class="ck-input" placeholder="Abreviação (ex.: TELEFONICA)" />
            <select name="tipo_contrato" class="ck-input">
              <option value="">Tipo de contrato (CCO)...</option>
              ${CONTRACT_TYPES_CCO.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join("")}
            </select>
            <input name="objeto" class="ck-input" style="grid-column:1 / -1;" placeholder="Objeto do contrato" />
            <input name="portaria" class="ck-input" placeholder="Portaria de fiscalização (ex.: 385/EI)" />
            <input name="lei" class="ck-input" placeholder="Lei (14.133 ou 8.666)" value="14.133" />
            <input name="fiscal_titular" class="ck-input" placeholder="Gestor / Fiscal Titular (Posto + Nome + SARAM)" />
            <input name="fiscal_substituto" class="ck-input" placeholder="Substituto I" />
            <input name="fiscal_substituto_2" class="ck-input" placeholder="Substituto II (opcional)" />
            <input name="vencimento_proposta" class="ck-input" placeholder="Data-base Proposta (DD/MM/AAAA)" />
            <input name="vencimento_mapa" class="ck-input" placeholder="Data-base Mapa Comparativo (DD/MM/AAAA)" />
            <input name="criterio_reajuste" class="ck-input" placeholder="Critério reajuste (Proposta / Mapa)" value="Proposta" />
            <input name="data_inicio" class="ck-input" placeholder="Início vigência (DD/MM/AAAA)" />
            <input name="data_final" class="ck-input" placeholder="Término vigência (DD/MM/AAAA)" />
            <textarea name="fiscais_administrativos" class="ck-textarea" style="min-height:56px;" placeholder="Fiscais Administrativos (um por linha ou ;)"></textarea>
            <textarea name="fiscais_tecnicos" class="ck-textarea" style="min-height:56px;" placeholder="Fiscais Técnicos (um por linha ou ;)"></textarea>
            <div style="grid-column:1 / -1;display:flex;justify-content:flex-end;gap:8px;">
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.toggleCreateCtt()">Cancelar</button>
              <button type="submit" class="sg-primary-btn sm">Salvar Contrato</button>
            </div>
          </form>
        </div>
      ` : ""}

      <div class="sg-workspace sh-workspace ${hs.mobileDetailOpen && hs.expandedCtt ? "is-mobile-detail-open" : ""}">
        <div class="sg-master-col">
          <div class="sg-search-wrap">
            <div class="sh-search-row-compact">
              <div class="sg-search-field">
                ${sfIcon("search", 15, 1.75, "sg-search-ico")}
                <input
                  id="hub-contratos-search"
                  type="search"
                  class="sg-search-input"
                  placeholder="Buscar contrato, PAG, empresa, objeto ou fiscal…"
                  value="${esc(hs.q)}"
                  oninput="window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-contratos',false)"
                />
              </div>
              ${isMobile ? `
                <button
                  type="button"
                  class="hs-mobile-compact-toggle ${hs.mobileFiltersExpanded ? "is-open" : ""} ${activeFilterCount ? "has-active" : ""}"
                  aria-expanded="${hs.mobileFiltersExpanded ? "true" : "false"}"
                  aria-controls="hs-ctt-mobile-collapsible"
                  onclick="window.SCONT_SILOMS_HUB.toggleMobileCompactFilters()"
                >
                  ${sfIcon("sliders", 14, 1.7)}
                  <span>Filtros${activeFilterCount ? ` (${activeFilterCount})` : ""}</span>
                  ${sfIcon("chevron-down", 13, 1.8, "mo-chev")}
                </button>` : ""}
            </div>
            <div id="hs-ctt-mobile-collapsible" class="hs-mobile-collapsible ${mobilePanelOpen ? "is-open" : "is-collapsed"}" data-collapsed="${mobilePanelOpen ? "false" : "true"}">
              ${isMobile ? kpiStripHTML : ""}
              <div class="sh-master-controls">
                ${renderContratoTipoDropdownHTML()}
                <button type="button" class="zm-tool-btn" onclick="window.SCONT_SILOMS_HUB.setCttView('pessoas')">Por Fiscal</button>
                <button type="button" class="zm-tool-btn is-accent" onclick="window.SCONT_SILOMS_HUB.toggleCreateCtt()">+ Novo</button>
              </div>
              <div class="sh-master-chips">
                <button type="button" class="zm-status-tab ${hs.cttFilter === "all" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('all')">Todos (${total})</button>
                <button type="button" class="zm-status-tab ${hs.cttFilter === "v90" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('v90')">≤ 90d (${v90 + vencidos})</button>
                <button type="button" class="zm-status-tab ${hs.cttFilter === "falta_assinar" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('falta_assinar')">Assinaturas (${comFaltaAss})</button>
                <button type="button" class="zm-status-tab ${hs.cttFilter === "liq15d" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('liq15d')">Liq. ≥15d (${comLiq15})</button>
                <button type="button" class="zm-status-tab ${hs.cttFilter === "rsc" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('rsc')">RSC (${comRsc})</button>
                <button type="button" class="zm-status-tab ${hs.cttFilter === "pend" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('pend')">Trâmite</button>
                <button type="button" class="zm-status-tab ${hs.cttFilter === "sem_meta" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setCttFilter('sem_meta')">Cadastro (${semMeta})</button>
              </div>
            </div>
          </div>
          <div class="sg-mail-list sh-mail-list" id="sh-results-slot">
            ${renderContratosListHTML()}
          </div>
        </div>
        <aside class="sg-detail-col sh-detail-col" id="sh-detail-slot" aria-label="Dossiê 360° do contrato">
          <div class="md-mobile-bar">
            <button type="button" class="md-back-btn" onclick="window.SCONT_SILOMS_HUB.closeMobileDetail()">${sfIcon("chevron-left", 14, 1.9)}<span>Voltar</span></button>
            <span class="md-bar-title">${esc(hs.expandedCtt ? `Contrato ${hs.expandedCtt}` : "Dossiê do contrato")}</span>
          </div>
          ${renderSelectedContratoPaneHTML(filteredList)}
        </aside>
      </div>
    `;
  }

  function renderPersonCardDetailHTML(p) {
    return `
      <div class="sh-person-detail">
        <div class="sh-person-detail-meta">${plural(p.vinculos.length, "vínculo contratual", "vínculos contratuais")}</div>
        <div class="sh-mini-list">
          ${p.vinculos.map((v) => `
            <div class="sh-mini-row clickable" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.openContrato('${esc(v.numero_contrato)}')">
              <div>
                <strong>${esc(v.numero_contrato)}</strong> · <span>${esc(v.empresa)}</span>
                <div style="font-size:11px;color:var(--text-meta);">${esc(v.objeto.slice(0, 110))}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="sh-pill info">${esc(v.papel)}</span>
                ${v.portaria ? `<span class="sh-pill">Portaria ${esc(v.portaria)}</span>` : ""}
                <span class="sh-pill">Abrir ›</span>
              </div>
            </div>`).join("")}
        </div>
      </div>
    `;
  }

  function renderConsultaPessoasResultsHTML() {
    const people = buildPeopleIndex();
    const pq = norm(hs.personQuery);
    const filtered = people.filter((p) => !pq || norm(`${p.nome} ${p.nomeCompleto} ${p.vinculos.map((v) => v.numero_contrato + " " + v.empresa).join(" ")}`).includes(pq));

    if (!filtered.length) {
      return `<div class="glass-card sh-empty">Nenhum militar encontrado para a busca informada.</div>`;
    }

    return `
      <div class="sh-people-grid" data-mo-grid="pessoas">
        ${filtered.slice(0, 80).map((p) => {
          const exp = hs.selectedPerson === p.key;
          return `
            <article class="glass-card sh-person-card mo-morph-card ${exp ? "active expanded is-expanded" : ""}" data-person-key="${esc(p.key)}" data-flip-id="person-card-${esc(p.key)}" aria-expanded="${exp ? "true" : "false"}">
              <div class="sh-person-trigger" onclick="window.SCONT_SILOMS_HUB.selectPerson('${esc(p.key)}')">
                <div class="sh-person-head">
                  <strong>${esc(p.nome)}</strong>
                  <div class="sh-person-head-right">
                    <span class="sh-pill info tabular">${plural(p.vinculos.length, "contrato", "contratos")}</span>
                    <svg class="mo-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                  </div>
                </div>
                <div class="sh-person-full">${esc(p.nomeCompleto)}</div>
                ${!exp ? `
                  <div class="sh-chips" style="margin-top:6px;">
                    ${p.vinculos.slice(0, 4).map((v) => `<span class="sh-pill">${esc(v.numero_contrato)} · ${esc(v.papel.replace("Gestor ", ""))}</span>`).join("")}
                    ${p.vinculos.length > 4 ? `<span class="sh-pill">+${p.vinculos.length - 4}</span>` : ""}
                  </div>` : ""}
              </div>
              <div class="mo-card-detail-slot">${exp ? renderPersonCardDetailHTML(p) : ""}</div>
            </article>`;
        }).join("")}
      </div>
    `;
  }

  function renderConsultaPessoas() {
    const people = buildPeopleIndex();
    return `
      <div class="glass-card sh-cfg-box">
        <div class="sh-box-head">
          <span>Consulta de Contratos por Militar / Comissão de Fiscalização (${people.length} militares mapeados)</span>
          <button type="button" class="ck-btn quiet" style="height:26px;font-size:11.5px;display:inline-flex;align-items:center;gap:4px;" onclick="window.SCONT_SILOMS_HUB.setCttView('lista')">${sfIcon("chevron-left", 13, 1.85)}<span>Voltar aos Contratos</span></button>
        </div>
        ${renderHubSearch(
          "hub-pessoas",
          hs.personQuery,
          "Digite nome de guerra, nome completo ou SARAM do militar...",
          "window.SCONT_SILOMS_HUB.setPersonQuery(this.value,false)",
          "window.SCONT_SILOMS_HUB.setPersonQuery(this.value,true)"
        )}
      </div>

      <div id="sh-people-results-slot">${renderConsultaPessoasResultsHTML()}</div>
    `;
  }

  // ---- A6: Vínculos 360° (hub_entity_links + fallback determinístico, respeitando RLS) ----
  function isPersonalEmailEntityRow(row) {
    if (!row || typeof row !== "object") return false;
    const meta = row.meta || row.metadata || {};
    if (row.is_personal_only === true || meta.is_personal_only === true) return true;
    const probe = [
      row.account,
      row.mailbox,
      row.source_account,
      row.target_account,
      meta.account,
      meta.mailbox,
      meta.primary_account,
      row.label,
      row.title,
      row.summary,
    ].filter(Boolean).join(" ");
    return /dornaswod/i.test(probe);
  }

  function normalizeEntityLinkMode(row) {
    const raw = String(row.link_mode || row.mode || row.origem_modo || "").toLowerCase();
    const conf = Number(row.confidence ?? row.score ?? NaN);
    if (raw === "auto_det" || raw === "auto" || raw === "deterministic" || raw === "verified" || (Number.isFinite(conf) && conf >= 0.9 && raw !== "manual")) {
      return { key: "auto", cls: "ev-badge-auto", label: "Auto (verificado)" };
    }
    if (raw === "heuristic" || raw === "sugestao" || raw === "suggestion" || raw === "suggested" || (Number.isFinite(conf) && conf >= 0.5 && conf < 0.9 && raw !== "manual")) {
      return { key: "sugestao", cls: "ev-badge-sugestao", label: "Sugestão (1 clique)" };
    }
    return { key: "manual", cls: "ev-badge-manual", label: "Manual" };
  }

  function normalizeEntitySystem(rawType) {
    const t = String(rawType || "").toLowerCase();
    if (t.includes("sigadaer") || t.includes("oficio") || t.includes("sigad")) return { key: "sigadaer", label: "SIGADAER", icon: "tab-sigadaer" };
    if (t.includes("zimbra") || t.includes("mail") || t.includes("email")) return { key: "zimbra", label: "Zimbra", icon: "mail" };
    if (t.includes("process") || t.includes("subprocess") || t.includes("siloms")) return { key: "siloms", label: "Subprocesso", icon: "layers" };
    if (t.includes("contrat")) return { key: "contrato", label: "Contrato", icon: "file-text" };
    if (t.includes("rito") || t.includes("event")) return { key: "evento", label: "Evento/Rito", icon: "bell" };
    return { key: "outro", label: rawType ? String(rawType) : "Vínculo", icon: "link" };
  }

  function getEntityLinksForContrato(c, lk) {
    const canSeePersonal = isCurrentUserGestor();
    const cNumNorm = normCompact(c.numero_contrato || "");
    const cPagDigits = String(c.pag || "").replace(/\D/g, "");
    const items = [];
    const seen = new Set();

    (hs.entityLinks || []).forEach((row) => {
      if (!canSeePersonal && isPersonalEmailEntityRow(row)) return;
      const meta = row.meta || row.metadata || {};
      const rowCtt = normCompact(row.numero_contrato || row.contrato || row.contract_number || meta.numero_contrato || "");
      const rowPag = String(row.pag || meta.pag || "").replace(/\D/g, "");
      const srcType = String(row.source_type || row.from_type || row.entity_type || "").toLowerCase();
      const srcId = String(row.source_id || row.from_id || row.entity_id || "").trim();
      const tgtType = String(row.target_type || row.to_type || "").toLowerCase();
      const tgtId = String(row.target_id || row.to_id || "").trim();

      const matchesCtt = (cNumNorm && rowCtt === cNumNorm)
        || (cPagDigits.length >= 10 && rowPag === cPagDigits)
        || (srcType.includes("contrat") && normCompact(srcId) === cNumNorm)
        || (tgtType.includes("contrat") && normCompact(tgtId) === cNumNorm);
      if (!matchesCtt) return;

      const peerIsTarget = srcType.includes("contrat") && tgtType && !tgtType.includes("contrat");
      const peerType = peerIsTarget ? tgtType : (srcType && !srcType.includes("contrat") ? srcType : (tgtType || srcType));
      const peerId = peerIsTarget ? tgtId : (srcType && !srcType.includes("contrat") ? srcId : (tgtId || srcId));
      const sys = normalizeEntitySystem(peerType);
      const dedupeKey = `${sys.key}:${normCompact(peerId || row.id)}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);

      const mode = normalizeEntityLinkMode(row);
      const title = String(row.title || row.label || meta.title || meta.subject || meta.assunto || peerId || "Documento vinculado").trim();
      const rule = String(row.rule || row.match_rule || meta.rule || "").trim();
      const dateStr = row.event_date || meta.date || row.created_at || "";
      items.push({
        id: row.id || "",
        sys,
        refId: peerId,
        title,
        subtitle: [rule ? `Chave: ${rule}` : "", dateStr && host().fmtDateTimeBR ? host().fmtDateTimeBR(dateStr) : ""].filter(Boolean).join(" · "),
        mode,
        canConfirm: mode.key === "sugestao" && Boolean(row.id),
      });
    });

    (lk?.allProcs || []).forEach((p) => {
      const dedupeKey = `siloms:${normCompact(p.doc)}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      items.push({
        id: "",
        sys: { key: "siloms", label: "Subprocesso", icon: "layers" },
        refId: String(p.doc || ""),
        title: `#${p.doc} · ${(p.nome || "").split(" — ")[0]}`,
        subtitle: [p.fluxo || p.tipo || "", p.setorAtual ? `Com: ${p.setorAtual}` : ""].filter(Boolean).join(" · "),
        mode: { key: "auto", cls: "ev-badge-auto", label: "Auto (verificado)" },
        canConfirm: false,
      });
    });

    return items;
  }

  function renderContratoLinks360HTML(c, lk) {
    const links = getEntityLinksForContrato(c, lk);
    return `
      <div class="sh-detail-box mo-detail-stagger hs-links-360">
        <div class="sh-box-head">
          <span style="display:inline-flex;align-items:center;gap:6px;">${sfIcon("link", 14, 1.7)}<span>Vínculos 360° (SIGADAER · Subprocesso · Zimbra · Contrato) (${links.length})</span></span>
          <span class="sh-muted-line">${hs.entityLinksAvailable ? "Correlação determinística" : "Modo local"}</span>
        </div>
        ${links.length ? `
          <div class="sh-mini-list">
            ${links.slice(0, 20).map((item) => `
              <div class="sh-mini-row ${item.refId ? "clickable" : ""}" ${item.refId ? `onclick="window.SCONT_SILOMS_HUB.openLinkedEntity('${esc(item.sys.key)}','${esc(item.refId)}')"` : ""}>
                <div style="display:flex;align-items:flex-start;gap:8px;min-width:0;">
                  <span class="hs-link-ico" style="margin-top:2px;flex-shrink:0;opacity:0.8;">${sfIcon(item.sys.icon, 14, 1.65)}</span>
                  <div style="min-width:0;">
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      <span class="sh-pill info">${esc(item.sys.label)}</span>
                      <strong>${esc(item.title)}</strong>
                    </div>
                    ${item.subtitle ? `<div style="font-size:11px;color:var(--text-meta);margin-top:2px;">${esc(item.subtitle)}</div>` : ""}
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex-shrink:0;">
                  <span class="sh-pill ${esc(item.mode.cls)}">${esc(item.mode.label)}</span>
                  ${item.canConfirm ? `<button type="button" class="ck-btn quiet ev-confirm-btn" style="height:24px;font-size:11px;" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.confirmEntityLink('${esc(item.id)}')">Confirmar</button>` : ""}
                </div>
              </div>`).join("")}
          </div>` : `<div class="sh-muted-line">Nenhum vínculo 360° registrado para este contrato até o momento.</div>`}
      </div>
    `;
  }

  function renderDossieAccordionHTML(key, iconName, title, summaryBadgeHTML, bodyHTML, isOpen) {
    return `
      <section class="sh-dossie-acc mo-morph-card ${isOpen ? "is-expanded" : ""}" data-dossie-sec="${esc(key)}">
        <button type="button" class="sh-dossie-head" aria-expanded="${isOpen ? "true" : "false"}" aria-controls="sh-dossie-body-${esc(key)}" onclick="window.SCONT_SILOMS_HUB.toggleDossieSection('${esc(key)}')">
          <span class="sh-dossie-head-left">
            <span class="sh-dossie-ico" aria-hidden="true">${sfIcon(iconName, 14, 1.75)}</span>
            <span class="sh-dossie-title">${esc(title)}</span>
          </span>
          <span class="sh-dossie-head-right">
            ${summaryBadgeHTML || ""}
            <svg class="mo-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
          </span>
        </button>
        <div id="sh-dossie-body-${esc(key)}" class="sh-dossie-body mo-card-detail-slot" ${isOpen ? "" : "hidden"}>
          ${isOpen ? bodyHTML : ""}
        </div>
      </section>
    `;
  }

  function renderContratoDetail(c, lk, fin360Arg) {
    const fin360 = fin360Arg || getContrato360(c);
    const meta = c.meta_gestao || {};
    const editing = hs.editingMetaCtt === c.numero_contrato;
    const comissao = getContratoComissao(c);
    const rscEntries = Object.entries(c.rsc_pendencias || {});
    const fiscAdmStr = (meta.fiscais_administrativos || []).join("\n");
    const fiscTecStr = (meta.fiscais_tecnicos || []).join("\n");
    const autoInfo = formatAutonomiaLabel(fin360);
    const compatCredits = findCompatibleCreditsForContrato(c, fin360, lk);
    const nfsAtivas = lk.nfs.filter((n) => getLiqStageNum(n) < 8);
    const liq15Count = Number(fin360?.qtd_liquidacoes_paradas_15d || nfsAtivas.filter((n) => Number(n.dias_na_fase || 0) >= 15).length);
    const vigInfo = getContractVigenciaInfo(c);
    const closureInfo = vigInfo.emEncerramento ? evaluateContractClosureStage(c, { fin360, links: lk }) : null;

    // Combina solicitações pendentes com falta_assinar da view SQL + empenhos locais
    const pipeForCtt = getEmpenhoPipelineRows().filter((r) => {
      if (r.categoria_pendencia !== "falta_assinar") return false;
      return normCompact(r.numero_contrato || "").toUpperCase() === normCompact(c.numero_contrato).toUpperCase();
    });
    const tramKeys = new Set(pipeForCtt.map((r) => normCompact(r.identificador || r.ne || r.id_chave)));
    const extraTram = lk.empsTram.filter((e) => !tramKeys.has(normCompact(e.identificador || e.ne || e.id_chave)));
    const faltaAssTotal = pipeForCtt.length + extraTram.filter((e) => Boolean(String(e.falta_assinar || "").trim())).length;

    // Ritos / Eventos vinculados a este contrato
    const ritosDoContrato = (window.SCONT_EVENTOS?.getEvents?.() || []).filter(
      (ev) => normCompact(ev.numero_contrato).toUpperCase() === normCompact(c.numero_contrato).toUpperCase()
    );
    const links360 = getEntityLinksForContrato(c, lk);
    const cgMatch = Boolean(fin360?.compras_gov_match);
    const cgAtos = Number(fin360?.compras_gov_atos_count || 0);

    // Seção 1: Resumo Executivo, Vigência & Autonomia
    const resumoBody = `
      ${closureInfo ? renderContratoClosureHTML(c, closureInfo, vigInfo) : ""}
      <div class="sh-detail-grid">
        <div class="sh-detail-subbox">
          <div class="sh-box-head">
            <span>Execução &amp; Autonomia Mensal</span>
            <span class="tabular">Ação: ${esc(c.acao || "—")}</span>
          </div>
          <div class="sh-kv-grid">
            <div><span>Total Contratado</span><strong class="tabular">${esc(fmtBRL(c.valor_total))}</strong></div>
            <div><span>Saldo a Faturar</span><strong class="tabular">${esc(fmtBRL(c.saldo_a_faturar))}</strong></div>
            <div><span>Empenhado</span><strong class="tabular">${esc(fmtBRL(c.valor_empenhado || fin360?.total_empenhado_nes || 0))}</strong></div>
            <div><span>Liquidado</span><strong class="tabular">${esc(fmtBRL(c.valor_liquidado || fin360?.total_liquidado_nes || 0))}</strong></div>
            <div><span>A Empenhar</span><strong class="tabular">${esc(fmtBRL(c.valor_a_empenhar))}</strong></div>
            <div><span>A Liquidar (NEs)</span><strong class="tabular">${esc(fmtBRL(fin360?.total_a_liquidar_nes || 0))}</strong></div>
            <div><span>Gasto Mensal Estimado</span><strong class="tabular">${fin360?.gasto_mensal_estimado != null ? esc(fmtBRL(fin360.gasto_mensal_estimado)) : "—"}</strong></div>
            <div>
              <span>Autonomia vs Vigência</span>
              <strong class="tabular ${autoInfo?.warn ? "sh-autonomia-warn" : ""}">
                ${autoInfo ? `${esc(autoInfo.text)}` : "—"}${fin360?.meses_restantes_vigencia != null ? ` / ${Number(fin360.meses_restantes_vigencia).toFixed(1).replace(".", ",")}m rest.` : ""}
              </strong>
            </div>
            <div><span>Período de Vigência</span><strong class="tabular">${esc(c.data_inicio || "—")} → ${esc(c.data_final || "—")}</strong></div>
            <div><span>Meses Decorridos</span><strong class="tabular">${fin360?.meses_decorridos != null ? `${Number(fin360.meses_decorridos).toFixed(1).replace(".", ",")} meses` : "—"}</strong></div>
          </div>
          ${rscEntries.length ? `
            <div class="sh-sub-label" style="margin-top:10px;">RSC — Relatório de Situação Contratual</div>
            <div class="sh-rsc-strip">
              ${rscEntries.map(([mes, val]) => {
                const isPend = /pend|atras|nao|não|abert|!|x/i.test(String(val || ""));
                return `<span class="sh-pill ${isPend ? "err" : "ok"}">${esc(mes)}: ${esc(val || "Em dia")}</span>`;
              }).join("")}
            </div>` : ""}
        </div>

        <div class="sh-detail-subbox">
          <div class="sh-box-head">
            <span>Comissão de Fiscalização</span>
            <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_SILOMS_HUB.toggleEditMeta('${esc(c.numero_contrato)}')">${editing ? "Cancelar" : "Editar"}</button>
          </div>
          ${editing ? `
            <form class="sh-meta-form" onsubmit="event.preventDefault(); window.SCONT_SILOMS_HUB.submitMeta('${esc(c.numero_contrato)}', this)">
              <input name="fiscal_titular" class="ck-input" placeholder="Gestor Titular (Nome de guerra)" value="${esc(meta.fiscal_titular || "")}" />
              <input name="fiscal_titular_completo" class="ck-input" placeholder="Gestor Titular (Completo + SARAM)" value="${esc(meta.fiscal_titular_completo || "")}" />
              <input name="fiscal_substituto" class="ck-input" placeholder="Substituto I (Guerra)" value="${esc(meta.fiscal_substituto || "")}" />
              <input name="fiscal_substituto_2" class="ck-input" placeholder="Substituto II" value="${esc(meta.fiscal_substituto_2 || "")}" />
              <input name="portaria" class="ck-input" placeholder="Portaria (ex.: 385/EI)" value="${esc(meta.portaria || "")}" />
              <input name="lei" class="ck-input" placeholder="Lei (8.666 / 14.133)" value="${esc(meta.lei || "")}" />
              <input name="vencimento_proposta" class="ck-input" placeholder="Data Proposta (DD/MM/AAAA)" value="${esc(meta.vencimento_proposta || "")}" />
              <input name="vencimento_mapa" class="ck-input" placeholder="Data Mapa Comparativo" value="${esc(meta.vencimento_mapa || "")}" />
              <input name="criterio_reajuste" class="ck-input" placeholder="Critério (Proposta / Mapa)" value="${esc(meta.criterio_reajuste || "")}" />
              <input name="abreviacao" class="ck-input" placeholder="Abreviação empresa" value="${esc(meta.abreviacao || "")}" />
              <select name="tipo_contrato" class="ck-input" style="grid-column:1 / -1;">
                <option value="">Tipo de contrato (CCO)...</option>
                ${CONTRACT_TYPES_CCO.map((t) => `<option value="${esc(t)}" ${norm(meta.tipo_contrato) === norm(t) ? "selected" : ""}>${esc(t)}</option>`).join("")}
              </select>
              <input name="email_fiscal" class="ck-input" style="grid-column:1 / -1;" placeholder="E-mail institucional do fiscal (ex.: fulano@fab.mil.br)" value="${esc(meta.email_fiscal || "")}" />
              <textarea name="fiscais_administrativos" class="ck-textarea" style="min-height:54px;" placeholder="Fiscais Administrativos (1 por linha)">${esc(fiscAdmStr)}</textarea>
              <textarea name="fiscais_tecnicos" class="ck-textarea" style="min-height:54px;" placeholder="Fiscais Técnicos (1 por linha)">${esc(fiscTecStr)}</textarea>
              <button type="submit" class="ck-btn primary" style="grid-column:1 / -1;height:30px;font-size:12px;">Salvar cadastro</button>
            </form>
          ` : `
            <div class="sh-kv-grid">
              <div><span>Portaria / Lei</span><strong>${esc(meta.portaria || "—")}${meta.lei ? ` · Lei ${esc(meta.lei)}` : ""}</strong></div>
              <div><span>Data-base Reajuste (${esc(meta.criterio_reajuste || "Base")})</span><strong>${esc(meta.data_reajuste || "—")}${meta.vencimento_mapa && meta.vencimento_mapa !== meta.data_reajuste ? ` · ${esc(formatMapaReajusteLabel(meta.vencimento_mapa))}` : ""}</strong></div>
            </div>
            <div class="sh-sub-label" style="margin-top:8px;">Integrantes ativos (${comissao.length})</div>
            ${comissao.length ? `
              <div class="sh-mini-list">
                ${comissao.map((m) => `
                  <div class="sh-mini-row sh-com-member-row">
                    <div class="sh-com-member-info">
                      <div><strong>${esc(m.nome || m.guerra)}</strong> <span class="sh-pill info">${esc(m.papel)}</span></div>
                      ${m.portaria || m.vigencia ? `<div class="sh-com-meta">${[m.portaria ? `Portaria/Boletim: ${esc(m.portaria)}` : "", m.vigencia ? `Vigência: ${esc(m.vigencia)}` : ""].filter(Boolean).join(" · ")}</div>` : ""}
                    </div>
                    <button type="button" class="mini-copy-link" onclick="window.SCONT_SILOMS_HUB.lookupPersonByName('${esc(m.guerra || m.nome)}')">Ver contratos ›</button>
                  </div>`).join("")}
              </div>` : `<div class="sh-muted-line">Comissão não cadastrada. Clique em <strong>Editar</strong> para registrar.</div>`}
          `}
        </div>
      </div>
    `;

    // Seção 2: Empenhos, Solicitações Pendentes & Créditos Compatíveis
    const totalSaldoIlCompat = [...compatCredits.vinculados, ...compatCredits.compativeisNdPi]
      .reduce((s, il) => s + Math.max(0, Number(il.saldo || 0)), 0);

    const empenhosBody = `
      <div class="sh-dossie-cta-row">
        <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(c.numero_contrato)}','empenho')">+ Solicitar Empenho / Reforço / Anulação</button>
        <div class="sh-dossie-cta-secondary">
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(c.numero_contrato)}','reforco')">Reforço</button>
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(c.numero_contrato)}','anulacao')">Anulação</button>
        </div>
      </div>

      ${pipeForCtt.length || extraTram.length ? `
        <div class="sh-sub-label">Solicitações Pendentes &amp; Assinaturas (${pipeForCtt.length + extraTram.length})</div>
        <div class="sh-mini-list">
          ${pipeForCtt.map((r) => `
            <div class="sh-mini-row err-tint">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong class="tabular">${esc(r.identificador || r.ne)}</strong>
                ${renderEmpenhoTypeBadge(r)}
                ${r.prioridade_operacional === 1 ? `<span class="sh-pill err">P1 · c/ saldo</span>` : `<span class="sh-pill warn">P2</span>`}
                <span>${esc(r.especie || tipoRegistroLabel(r.tipo_registro))}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="tabular"><strong>${esc(fmtBRL(r.valor_atual || r.valor_original))}</strong></span>
                <span class="sh-pill err">Falta: ${esc(r.falta_assinar)}</span>
              </div>
            </div>`).join("")}
          ${extraTram.map((e) => `
            <div class="sh-mini-row warn">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong class="tabular">${esc(e.identificador || e.ne)}</strong>
                ${renderEmpenhoTypeBadge(e)}
                <span>${esc(e.especie || tipoRegistroLabel(e.tipo_registro))} · ${esc(e.status || e.situacao || "")}</span>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span class="tabular">${esc(fmtBRL(e.valor_atual || e.valor_original))}</span>
                ${e.falta_assinar ? `<span class="sh-pill err">Falta: ${esc(e.falta_assinar)}</span>` : `<span class="sh-pill ok">Assinado</span>`}
              </div>
            </div>`).join("")}
        </div>` : ""}

      <div class="sh-sub-label">Notas de Empenho do Contrato (${lk.empsAtivos.length})</div>
      ${lk.empsAtivos.length ? `
        <div class="sh-mini-list">
          ${lk.empsAtivos.slice(0, 16).map((e) => `
            <div class="sh-mini-row">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong class="tabular">${esc(e.ne || e.identificador)}</strong>
                ${e.indicador_lotacao ? `<span class="sh-pill tabular">IL ${esc(e.indicador_lotacao)}</span>` : ""}
                ${e.nd ? `<span class="sh-pill tabular">ND ${esc(extractNd6(e.nd) || e.nd)}</span>` : ""}
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span class="tabular">Atual: ${esc(fmtBRLCompact(e.valor_atual))} · A liq.: <strong>${esc(fmtBRL(e.valor_a_liquidar))}</strong></span>
                <button type="button" class="mini-copy-link" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(c.numero_contrato)}','reforco')">Reforço</button>
                <button type="button" class="mini-copy-link" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(c.numero_contrato)}','anulacao')">Anular</button>
              </div>
            </div>`).join("")}
        </div>` : `<div class="sh-muted-line">Nenhuma Nota de Empenho vinculada diretamente.</div>`}

      <div class="sh-sub-label" style="margin-top:10px;">
        Créditos / ILs Vinculados (${compatCredits.vinculados.length}) e Compatíveis por ND/PI (${compatCredits.compativeisNdPi.length})
      </div>
      ${compatCredits.vinculados.length || compatCredits.compativeisNdPi.length ? `
        <div class="sh-mini-list">
          ${compatCredits.vinculados.slice(0, 8).map((il) => `
            <div class="sh-mini-row clickable ${Number(il.saldo || 0) > 0 ? "credit-tint" : ""}" onclick="window.SCONT_SILOMS_HUB.openCreditInFinanceiro('${esc(il.indicador)}')">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong class="tabular">${esc(il.indicador)}</strong>
                <span class="sh-pill ok">Vinculado</span>
                <span class="sh-pill tabular">ND ${esc(il.natureza || "—")}</span>
                ${il.plano_interno ? `<span class="sh-pill info tabular">PI ${esc(il.plano_interno)}</span>` : ""}
              </div>
              <strong class="tabular ${Number(il.saldo || 0) > 0 ? "sh-credit-val-pos" : ""}">${esc(fmtBRL(il.saldo))}</strong>
            </div>`).join("")}
          ${compatCredits.compativeisNdPi.slice(0, 8).map((il) => `
            <div class="sh-mini-row clickable" onclick="window.SCONT_SILOMS_HUB.openCreditInFinanceiro('${esc(il.indicador)}')">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong class="tabular">${esc(il.indicador)}</strong>
                <span class="sh-pill sh-pill-credit">Compat. ${esc(il._matchLabel)}</span>
                <span class="sh-pill tabular">ND ${esc(il.natureza || "—")}</span>
                ${il.plano_interno ? `<span class="sh-pill info tabular">PI ${esc(il.plano_interno)}</span>` : ""}
              </div>
              <strong class="tabular sh-credit-val-pos">${esc(fmtBRL(il.saldo))}</strong>
            </div>`).join("")}
        </div>` : `<div class="sh-muted-line">Nenhum IL vinculado ou compatível com saldo livre identificado para este contrato.</div>`}
    `;

    // Seção 3: Liquidações & Subprocessos em Tramitação
    const liquidacoesBody = `
      <div class="sh-sub-label">Liquidações em Andamento / NFs (${lk.nfs.length})</div>
      ${lk.nfs.length ? `
        <div class="sh-mini-list">
          ${lk.nfs.slice(0, 14).map((n) => {
            const stNum = getLiqStageNum(n);
            const diasFase = Number(n.dias_na_fase || 0);
            const isGargalo = stNum < 8 && diasFase >= 15;
            return `
              <div class="sh-mini-row ${isGargalo ? "err-tint" : ""}">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong>${n.tipo_registro === "cpr" ? "CPR" : "NF"} ${esc(n.nr_documento)}</strong>
                  <span class="sh-pill ${stNum === 8 ? "ok" : (isGargalo ? "err" : "warn")}">${esc(getLiqStageLabel(stNum))}${stNum < 8 && n.dias_na_fase != null ? ` · ${diasFase}d` : ""}</span>
                  ${isGargalo ? `<span class="sh-pill err">≥ 15d</span>` : ""}
                </div>
                <span class="tabular">${esc(fmtBRL(n.valor))}${n.data_vencimento ? ` · Venc. ${esc(n.data_vencimento)}` : ""}</span>
              </div>`;
          }).join("")}
        </div>` : `<div class="sh-muted-line">Nenhuma Nota Fiscal em tramitação para este contrato.</div>`}

      <div class="sh-sub-label" style="margin-top:10px;">Subprocessos Ativos do PAG (${lk.allProcs.length})</div>
      ${lk.allProcs.length ? `
        <div class="sh-mini-list">
          ${lk.allProcs.map((p) => `
            <div class="sh-mini-row info clickable" onclick="openDetailSheet('${esc(p.doc)}')">
              <div>
                <strong>#${esc(p.doc)} · ${esc((p.nome || "").split(" — ")[0])}</strong>
                <div style="font-size:11px;color:var(--text-meta);">${esc(p.tipo || "")} · ${esc(p.fluxo || "—")}</div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                <span class="sh-pill info">${esc(p.setorAtual)} (${p.diasParado}d)</span>
                <span class="sh-pill">Abrir ›</span>
              </div>
            </div>`).join("")}
        </div>` : `<div class="sh-muted-line">Nenhum subprocesso aberto vinculado ao PAG deste contrato.</div>`}
    `;

    // Seção 4: Vínculos 360° (ComprasGov/PNCP + SIGADAER + Zimbra institucional + Eventos/Ritos)
    const vinculosBody = `
      ${cgMatch ? `
        <div class="sh-cg-box">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="sh-pill cg-badge">${sfIcon("check-circle", 12, 2)}<span>ComprasGov / PNCP</span></span>
            <strong class="tabular">${esc(fin360.compras_gov_numero || c.numero_contrato)}</strong>
            <span class="sh-pill tabular">${plural(cgAtos, "ato/termo publicado", "atos/termos publicados")}</span>
          </div>
          ${fin360.compras_gov_checked_at && host().fmtDateTimeBR ? `<span class="sh-muted-line tabular">Verificado ${esc(host().fmtDateTimeBR(fin360.compras_gov_checked_at))}</span>` : ""}
        </div>` : ""}

      ${ritosDoContrato.length ? `
        <div class="sh-sub-label" style="margin-top:8px;">Ritos / Eventos Contratuais (${ritosDoContrato.length})</div>
        <div class="sh-mini-list">
          ${ritosDoContrato.map((ev) => `
            <div class="sh-mini-row info clickable" onclick="window.SCONT_EVENTOS?.openEventOrAlert?.('${esc(ev.id)}')">
              <div>
                <strong>${esc(ev.subtipo || ev.titulo || ev.tipo_rito)}</strong>
                <div style="font-size:11px;color:var(--text-meta);">${esc(ev.responsavel_nome || "Sem responsável")}${ev.sigad_oficio ? ` · SIGAD ${esc(ev.sigad_oficio)}` : ""}</div>
              </div>
              <span class="sh-pill ${ev.status === "concluido" ? "ok" : (ev.status === "indeferido" ? "err" : "info")}">${esc(ev.status === "ativo" ? "Em andamento" : ev.status)}</span>
            </div>`).join("")}
        </div>` : ""}

      ${renderContratoLinks360HTML(c, lk)}

      ${window.SCONT_SIGADAER_HUB && typeof window.SCONT_SIGADAER_HUB.renderContractSectionHTML === "function"
        ? window.SCONT_SIGADAER_HUB.renderContractSectionHTML(c.numero_contrato, c.pag)
        : ""}
    `;

    const secState = hs.dossieSections || { resumo: true, empenhos: true, liquidacoes: false, vinculos: false };
    const autoOpenLiq = secState.liquidacoes || (liq15Count > 0 && hs.dossieSections?.liquidacoes !== false);
    const resumoBadge = autoInfo
      ? `<span class="sh-pill ${autoInfo.warn ? "warn" : "ok"} tabular">Auton. ${esc(autoInfo.text)}</span>`
      : (Number(c.valor_total) > 0 ? `<span class="sh-pill tabular">${esc(fmtBRLCompact(c.saldo_a_faturar))} saldo</span>` : "");
    const empBadge = `
      <span class="sh-dossie-badges">
        <span class="sh-pill tabular">${lk.empsAtivos.length} NE</span>
        ${faltaAssTotal > 0 ? `<span class="sh-pill err tabular">${faltaAssTotal} p/ assinar</span>` : ""}
        ${totalSaldoIlCompat > 0 ? `<span class="sh-pill sh-pill-credit tabular">${esc(fmtBRLCompact(totalSaldoIlCompat))} livre</span>` : ""}
      </span>`;
    const liqBadge = `
      <span class="sh-dossie-badges">
        <span class="sh-pill tabular">${nfsAtivas.length} liq. · ${lk.allProcs.length} proc.</span>
        ${liq15Count > 0 ? `<span class="sh-pill err tabular">${liq15Count} ≥15d</span>` : ""}
      </span>`;
    const vincCount = links360.length + ritosDoContrato.length + (cgMatch ? 1 : 0);
    const vincBadge = `
      <span class="sh-dossie-badges">
        ${cgMatch ? `<span class="sh-pill cg-badge">ComprasGov</span>` : ""}
        <span class="sh-pill tabular">${vincCount} vínculo${vincCount === 1 ? "" : "s"}</span>
      </span>`;

    return `
      <div class="sh-ctt-detail sh-dossie-stack" data-mo-grid="dossie">
        ${renderDossieAccordionHTML("resumo", "activity", "Resumo Executivo, Vigência & Autonomia", resumoBadge, resumoBody, Boolean(secState.resumo))}
        ${renderDossieAccordionHTML("empenhos", "credit-card", "Empenhos, Solicitações Pendentes & Créditos Compatíveis", empBadge, empenhosBody, Boolean(secState.empenhos))}
        ${renderDossieAccordionHTML("liquidacoes", "clock", "Liquidações & Subprocessos em Tramitação", liqBadge, liquidacoesBody, Boolean(autoOpenLiq))}
        ${renderDossieAccordionHTML("vinculos", "link", "Vínculos 360° (SIGADAER · Zimbra · Ritos · ComprasGov)", vincBadge, vinculosBody, Boolean(secState.vinculos))}
      </div>
    `;
  }

  // ---- COMPOSER & HISTÓRICO DE DILIGÊNCIAS (integrado à Subaba 3: Ritos & Diligências) ----
  function renderDiligenciasComposeBoxHTML() {
    if (!hs.composingDil) return "";
    return `
      <div class="glass-card sh-cfg-box" style="border-color:rgba(30,100,183,0.32);margin-bottom:10px;">
        <div class="sh-box-head">
          <span>Notificar Fiscal · ${esc(hs.composingDil.numero_contrato)} (${esc(hs.composingDil.tipo_alerta)})</span>
          <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_SILOMS_HUB.closeComposeDil()">Fechar</button>
        </div>
        <form class="sh-meta-form" onsubmit="event.preventDefault(); window.SCONT_SILOMS_HUB.sendAndLogDil(this)">
          <input name="email_destino" type="email" class="ck-input" placeholder="E-mail do fiscal (ex.: fulano@fab.mil.br)" value="${esc(hs.composingDil.email_destino || "")}" />
          <input name="prazo" class="ck-input" placeholder="Prazo" value="${esc(hs.composingDil.prazo || "")}" />
          <input name="assunto" class="ck-input" style="grid-column:1 / -1;" value="${esc(hs.composingDil.assunto || "")}" />
          <textarea name="corpo" id="sh-dil-corpo-ta" class="ck-textarea" style="grid-column:1 / -1;min-height:155px;" oninput="window.SCONT_SILOMS_HUB.updateDilDraftField('corpo',this.value)">${esc(hs.composingDil.corpo || "")}</textarea>
          <div style="grid-column:1 / -1;display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between;align-items:center;">
            <button type="button" class="ck-btn quiet" style="display:inline-flex;align-items:center;gap:5px;" ${hs.composingDil.aiRefining ? "disabled" : ""} onclick="window.SCONT_SILOMS_HUB.refineDilEmailWithAi()">
              ${sfIcon("edit", 13, 1.7)}<span>${hs.composingDil.aiRefining ? "Refinando…" : "Refinar tom com IA"}</span>
            </button>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="ck-btn" onclick="window.SCONT_SILOMS_HUB.copyDilEmail()">Copiar</button>
              <button type="button" class="ck-btn" onclick="window.SCONT_SILOMS_HUB.openMailtoDil()">Cliente local + Registrar</button>
              <button type="submit" class="ck-btn primary">Enviar e Registrar</button>
            </div>
          </div>
        </form>
      </div>
    `;
  }

  function renderDiligenciasHistoryHTML(searchQuery = "") {
    const q = norm(searchQuery || "");
    const pendentes = hs.diligencias.filter((d) => d.status !== "Resolvido");
    const historico = hs.diligencias;
    const sub = hs.dilSubFilter === "historico" ? "historico" : "pendentes";
    const base = sub === "pendentes" ? pendentes : historico;
    const items = base.filter((it) => {
      if (!q) return true;
      return norm(`${it.numero_contrato} ${it.fiscal} ${it.tipo_alerta} ${it.providencia} ${it.observacoes} ${it.status}`).includes(q);
    });

    return `
      <div class="sh-chips" style="margin-bottom:8px;">
        <button type="button" class="filter-chip ${sub === "pendentes" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setDilSubFilter('pendentes')">Em acompanhamento (${pendentes.length})</button>
        <button type="button" class="filter-chip ${sub === "historico" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setDilSubFilter('historico')">Histórico (${historico.length})</button>
      </div>
      <div class="sh-list">
        ${!items.length
          ? `<div class="glass-card sh-empty">Nenhuma diligência registrada neste filtro.</div>`
          : items.slice(0, 120).map((d) => {
            const resolv = d.status === "Resolvido";
            return `
              <article class="glass-card sh-row-card">
                <div class="sh-ctt-top">
                  <strong>${esc(d.numero_contrato)}</strong>
                  <span class="sh-pill ${norm(d.tipo_alerta).includes("reajust") ? "info" : "warn"}">${esc(d.tipo_alerta)}</span>
                  <span class="sh-pill ${resolv ? "ok" : "err"}">${esc(d.status || "Pendente")}</span>
                  <span class="sh-ctt-meta tabular" style="margin-left:auto;">${esc(d.data_br || "")}</span>
                  <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(d.numero_contrato)}','Ritos & Diligências')">Contrato</button>
                  <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_SILOMS_HUB.toggleDilStatus('${esc(d.id)}')">${resolv ? "Reabrir" : "Resolver"}</button>
                </div>
                <div class="sh-ctt-obj" style="margin-top:3px;">${esc(d.providencia || d.observacoes || "—")}</div>
                <div class="sh-ctt-meta">
                  Fiscal: ${esc(d.fiscal || "—")} · Canal: ${esc(d.documento_canal || "E-mail")} · Resp.: ${esc(d.responsavel || "—")}${d.prazo ? ` · Prazo: ${esc(d.prazo)}` : ""}
                  ${d.observacoes && d.observacoes !== d.providencia ? ` · Obs.: ${esc(d.observacoes)}` : ""}
                </div>
              </article>`;
          }).join("")}
      </div>
    `;
  }

  function renderRitosDiligenciasTab() {
    if (window.SCONT_EVENTOS && typeof window.SCONT_EVENTOS.renderTab === "function") {
      return `${renderDiligenciasComposeBoxHTML()}${window.SCONT_EVENTOS.renderTab()}`;
    }
    return `${renderDiligenciasComposeBoxHTML()}${renderDiligenciasHistoryHTML(hs.q)}`;
  }

  function getDiligenciaAtivaForContrato(numContrato, tipoAlerta) {
    const up = String(numContrato || "").trim().toUpperCase();
    const isReaj = norm(tipoAlerta).includes("reajust");
    const isEnc = norm(tipoAlerta).includes("encerr");
    return hs.diligencias.find((d) =>
      String(d.numero_contrato || "").trim().toUpperCase() === up
      && d.status !== "Resolvido"
      && (isReaj ? norm(d.tipo_alerta).includes("reajust") : norm(d.tipo_alerta).includes(isEnc ? "encerr" : "prorrog"))
    ) || null;
  }

  // ---- 3. ABA EMPENHOS ----
  const NO_EXERCISE_LABEL = "Sem exercício";

  function normSilomsCode(val) {
    return String(val ?? "").trim().toUpperCase();
  }

  function isLikelySilomsCode(val, knownCode = "") {
    const s = normSilomsCode(val);
    if (!s) return false;
    if (knownCode && s === normSilomsCode(knownCode)) return true;
    if (/^[A-Z0-9]{3,7}\$$/.test(s)) return true;
    if (/^\d+#?$/.test(s)) return true;
    if (/^\d{2}[A-Z0-9]{3}$/.test(s)) return true;
    return false;
  }

  function extractEmpSilomsCode(e) {
    if (!e) return "";
    const candidates = [
      e.raw?.CODEMP,
      e.raw?.CD_CFF,
      e.raw?.["g CD_CFF"],
      e.codigo_siloms,
      e.cd_cff,
    ];
    for (const cand of candidates) {
      const c = normSilomsCode(cand);
      if (c) return c;
    }
    const rawForn = String(e.fornecedor || "").trim();
    if (rawForn.includes("|")) {
      const left = normSilomsCode(rawForn.split("|")[0]);
      if (isLikelySilomsCode(left)) return left;
    }
    if (isLikelySilomsCode(rawForn)) return normSilomsCode(rawForn);
    return "";
  }

  function cleanFornecedorName(val, code = "") {
    let s = String(val || "").trim();
    if (!s) return "";
    if (s.includes("|")) {
      const idx = s.indexOf("|");
      const left = normSilomsCode(s.slice(0, idx));
      const right = s.slice(idx + 1).trim();
      if (right && isLikelySilomsCode(left, code)) s = right;
    }
    if (isLikelySilomsCode(s, code)) return "";
    if (norm(s) === "fornecedor nao informado") return "";
    return s;
  }

  function formatCpfCnpj(val) {
    const d = String(val || "").replace(/\D/g, "");
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
    return "";
  }

  function extractRawCnpjCpf(obj) {
    if (!obj) return "";
    const r = obj.raw || {};
    const cand = obj.cnpj_cpf || r.cnpj_cpf || r.CNPJ_CPF || r.NR_CNPJ || r.CNPJ || r.CPF_CNPJ || r.CPF || "";
    const digits = String(cand || "").replace(/\D/g, "");
    return (digits.length === 11 || digits.length === 14) ? digits : "";
  }

  async function loadFornecedoresForHub() {
    if (!sb()) return;
    const codeSet = new Set();
    const addCode = (v) => {
      const c = normSilomsCode(v);
      if (c) codeSet.add(c);
    };
    hs.empenhos.forEach((e) => {
      addCode(extractEmpSilomsCode(e));
      addCode(e.raw?.CODEMP);
      addCode(e.raw?.CD_CFF);
      addCode(e.raw?.["g CD_CFF"]);
    });
    hs.contratos.forEach((c) => {
      addCode(c.raw?.CD_CFF);
      addCode(c.raw?.CODEMP);
    });
    hs.liquidacao.forEach((l) => {
      addCode(l.raw?.["g CD_CFF"]);
      addCode(l.raw?.CD_CFF);
      addCode(l.raw?.CODEMP);
    });

    const codes = [...codeSet];
    const map = new Map();
    if (!codes.length) {
      hs.fornecedoresByCode = map;
      return;
    }

    const CHUNK = 150;
    const tasks = [];
    for (let i = 0; i < codes.length; i += CHUNK) {
      const slice = codes.slice(i, i + CHUNK);
      tasks.push(
        sb().from("siloms_fornecedores")
          .select("codigo_siloms, cd_cff, razao_social, cnpj_cpf, tipo_pessoa, situacao")
          .in("codigo_siloms", slice)
      );
      tasks.push(
        sb().from("siloms_fornecedores")
          .select("codigo_siloms, cd_cff, razao_social, cnpj_cpf, tipo_pessoa, situacao")
          .in("cd_cff", slice)
      );
    }

    try {
      const results = await Promise.all(tasks);
      results.forEach((res) => {
        if (res && !res.error && Array.isArray(res.data)) {
          res.data.forEach((row) => {
            const c1 = normSilomsCode(row.codigo_siloms);
            const c2 = normSilomsCode(row.cd_cff);
            if (c1) map.set(c1, row);
            if (c2 && !map.has(c2)) map.set(c2, row);
          });
        }
      });
      hs.fornecedoresByCode = map;
    } catch (err) {
      console.warn("hub-siloms loadFornecedoresForHub:", err);
    }
  }

  function buildEmpenhoFornecedorIndex(empenhosList = hs.empenhos, contratosList = hs.contratos, liquidacaoList = hs.liquidacao) {
    const byCode = new Map();
    const byContrato = new Map();
    const byPag = new Map();
    const byNe = new Map();

    const putBetter = (map, key, nome, cnpjDigits) => {
      if (!key || !nome) return;
      const prev = map.get(key);
      if (!prev) {
        map.set(key, { nome, cnpjDigits: cnpjDigits || "" });
        return;
      }
      const nextNome = nome.length > prev.nome.length ? nome : prev.nome;
      const nextCnpj = prev.cnpjDigits || cnpjDigits || "";
      map.set(key, { nome: nextNome, cnpjDigits: nextCnpj });
    };

    const crossTypes = new Set(["solicitacao", "anulacao_reforco", "pendente_assinatura"]);
    (empenhosList || []).forEach((e) => {
      if (!crossTypes.has(e.tipo_registro)) return;
      const code = extractEmpSilomsCode(e);
      const nome = cleanFornecedorName(e.fornecedor, code);
      if (!nome) return;
      const cnpj = extractRawCnpjCpf(e);
      if (code) putBetter(byCode, code, nome, cnpj);
      const neKey = normSilomsCode(e.ne);
      if (neKey) putBetter(byNe, neKey, nome, cnpj);
      const pagKey = String(e.pag || "").trim();
      if (pagKey) putBetter(byPag, pagKey, nome, cnpj);
    });

    (contratosList || []).forEach((c) => {
      const code = normSilomsCode(c.raw?.CD_CFF || c.raw?.CODEMP);
      const nome = cleanFornecedorName(getEmpresaDisplay(c), code);
      if (!nome) return;
      const cnpj = extractRawCnpjCpf(c);
      if (code) putBetter(byCode, code, nome, cnpj);
      const cttKey = normSilomsCode(c.numero_contrato);
      if (cttKey) putBetter(byContrato, cttKey, nome, cnpj);
      const pagKey = String(c.pag || "").trim();
      if (pagKey) putBetter(byPag, pagKey, nome, cnpj);
    });

    (liquidacaoList || []).forEach((l) => {
      const code = normSilomsCode(l.raw?.["g CD_CFF"] || l.raw?.CD_CFF || l.raw?.CODEMP);
      const nome = cleanFornecedorName(l.fornecedor, code);
      if (!nome) return;
      const cnpj = extractRawCnpjCpf(l);
      if (code) putBetter(byCode, code, nome, cnpj);
      const neKey = normSilomsCode(l.ne);
      if (neKey) putBetter(byNe, neKey, nome, cnpj);
      const pagKey = String(l.pag || "").trim();
      if (pagKey) putBetter(byPag, pagKey, nome, cnpj);
    });

    return { byCode, byContrato, byPag, byNe };
  }

  function resolveEmpenhoFornecedor(e, fallbackIdx, masterMap = hs.fornecedoresByCode) {
    const code = extractEmpSilomsCode(e);

    // 1. Tabela mestre siloms_fornecedores
    if (code && masterMap && masterMap.has(code)) {
      const m = masterMap.get(code);
      const nomeMaster = cleanFornecedorName(m.razao_social, code);
      const cnpjDigits = String(m.cnpj_cpf || "").replace(/\D/g, "");
      if (nomeMaster) {
        return {
          nome: nomeMaster,
          cnpjCpf: formatCpfCnpj(cnpjDigits),
          cnpjDigits,
          code,
          source: "master",
          resolved: true,
        };
      }
    }

    // 2. Fallback: cruzamento contra solicitacao, anulacao_reforco, pendente_assinatura, contratos e liquidacao (+ nome proprio valido)
    const idx = fallbackIdx || buildEmpenhoFornecedorIndex();
    const ownNome = cleanFornecedorName(e?.fornecedor, code);
    const ownCnpj = extractRawCnpjCpf(e);
    const hit = (code && idx.byCode.get(code))
      || (e?.contrato && idx.byContrato.get(normSilomsCode(e.contrato)))
      || (e?.ne && idx.byNe.get(normSilomsCode(e.ne)))
      || (e?.pag && idx.byPag.get(String(e.pag).trim()))
      || null;

    if (hit || ownNome) {
      const nome = hit && (!ownNome || hit.nome.length >= ownNome.length) ? hit.nome : ownNome;
      const cnpjDigits = (hit && hit.cnpjDigits) || ownCnpj || "";
      if (nome) {
        return {
          nome,
          cnpjCpf: formatCpfCnpj(cnpjDigits),
          cnpjDigits,
          code,
          source: hit ? "cross" : "record",
          resolved: true,
        };
      }
    }

    // 3. Ultimo fallback
    return {
      nome: "Fornecedor não informado",
      cnpjCpf: "",
      cnpjDigits: "",
      code,
      source: "unknown",
      resolved: false,
    };
  }

  function extractEmpenhoExercicio(e) {
    if (!e) return NO_EXERCISE_LABEL;
    const dt = String(e.data_emissao || e.raw?.Data || e.raw?.["Dt Solicitação"] || e.raw?.["Dt Identificador"] || "").trim();
    const mDate = dt.match(/(?:^|\D)((?:19|20)\d{2})(?:\D|$)/);
    if (mDate) return mDate[1];

    const id = String(e.identificador || "").trim().toUpperCase();
    const mId = id.match(/^(\d{2})[ESM]\d+/);
    if (mId) return `20${mId[1]}`;

    const ne = String(e.ne || "").trim().toUpperCase();
    const mNe = ne.match(/^(\d{4})NE\d+/);
    if (mNe) return mNe[1];

    return NO_EXERCISE_LABEL;
  }

  function getEmpenhosExercicios(list = hs.empenhos) {
    const set = new Set();
    (list || []).forEach((e) => set.add(extractEmpenhoExercicio(e)));
    const arr = [...set];
    const numeric = arr.filter((y) => /^\d{4}$/.test(y)).sort((a, b) => Number(b) - Number(a));
    const others = arr.filter((y) => !/^\d{4}$/.test(y));
    return [...numeric, ...others];
  }

  function getActiveEmpenhoExercicio(list = hs.empenhos, manual = hs.empYearManual, selected = hs.empYear) {
    const years = getEmpenhosExercicios(list);
    const numeric = years.filter((y) => /^\d{4}$/.test(y));
    const latest = numeric[0] || years[0] || "all";
    if (!manual || !selected) return latest;
    if (selected === "all" || years.includes(selected)) return selected;
    return latest;
  }

  function extractIdPrefixes(list) {
    const set = new Set();
    (list || []).forEach((e) => {
      const m = String(e.identificador || "").trim().toUpperCase().match(/^(\d{2}[A-Z])/);
      if (m) set.add(m[1]);
    });
    return [...set].sort((a, b) => b.localeCompare(a));
  }

  function buildLotacaoByIndicadorMap(lotacaoList = hs.lotacao) {
    const map = new Map();
    (lotacaoList || []).forEach((il) => {
      const key = String(il.indicador || "").trim().toUpperCase();
      if (key) map.set(key, il);
    });
    return map;
  }

  function buildEmpenhoPiByNeMap(empenhosList = hs.empenhos, lotMap = null) {
    const lMap = lotMap || buildLotacaoByIndicadorMap();
    const map = new Map();
    (empenhosList || []).forEach((e) => {
      const ne = String(e.ne || "").trim().toUpperCase();
      if (!ne || map.has(ne)) return;
      const directPi = String(e.plano_interno || e.lotacao_plano_interno || e.raw?.["Plano Interno"] || e.raw?.PI || "").trim().toUpperCase();
      if (directPi) {
        map.set(ne, directPi);
        return;
      }
      const ilKey = String(e.indicador_lotacao || "").trim().toUpperCase();
      const lotPi = ilKey && lMap.get(ilKey) ? String(lMap.get(ilKey).plano_interno || "").trim().toUpperCase() : "";
      if (lotPi) map.set(ne, lotPi);
    });
    return map;
  }

  function resolveEmpenhoPI(e, lotMap = null, piByNe = null) {
    if (!e) return "";
    const direct = String(
      e.plano_interno
      || e.lotacao_plano_interno
      || e.raw?.["Plano Interno"]
      || e.raw?.PI
      || e.raw?.plano_interno
      || ""
    ).trim().toUpperCase();
    if (direct) return direct;
    const ilKey = String(e.indicador_lotacao || "").trim().toUpperCase();
    if (ilKey) {
      const lMap = lotMap || buildLotacaoByIndicadorMap();
      const il = lMap.get(ilKey);
      const lotPi = String(il?.plano_interno || "").trim().toUpperCase();
      if (lotPi) return lotPi;
    }
    const neKey = String(e.ne || "").trim().toUpperCase();
    if (neKey && piByNe && piByNe.has(neKey)) {
      return piByNe.get(neKey);
    }
    return "";
  }

  function isSolicitacaoPendenteSemNe(e) {
    if (!e || e.tipo_registro !== "solicitacao") return false;
    const st = norm(e.status || e.situacao || "");
    if (st.includes("encerrad") || st.includes("cancelad") || st.includes("anulad")) return false;
    const ne = String(e.ne || "").trim().toUpperCase();
    if (/^\d{4}NE\d+/.test(ne)) return false;
    return true;
  }

  function parseEmpenhoEventInfo(e) {
    const candidates = [];
    const pushDate = (rawVal, label, rank) => {
      const s = String(rawVal || "").trim();
      if (!s) return;
      const dt = parseAnyDateToLocal(s);
      if (dt && Number.isFinite(dt.getTime())) {
        candidates.push({ ts: dt.getTime(), dateLabel: s.slice(0, 16), label, rank });
      }
    };
    pushDate(e.assinatura_od, "Assinatura OD", 5);
    pushDate(e.assinatura_aci, "Assinatura ACI", 4);
    pushDate(e.assinatura_gl, "Assinatura GL", 3);
    const tipo = e.tipo_registro;
    const espLow = norm(e.especie || "");
    const baseLabel = tipo === "empenho"
      ? "Emissão de NE"
      : tipo === "anulacao_reforco"
        ? (espLow.includes("anul") ? "Anulação de NE" : (espLow.includes("refor") ? "Reforço de NE" : "Anulação/Reforço"))
        : tipo === "pendente_assinatura"
          ? "Pendente de assinatura"
          : (isSolicitacaoPendenteSemNe(e) ? "Solicitação pendente" : "Solicitação de empenho");
    pushDate(e.data_emissao || e.raw?.Data || e.raw?.["Dt Solicitação"] || e.raw?.["Dt Identificador"], baseLabel, 2);
    candidates.sort((a, b) => b.ts - a.ts || b.rank - a.rank);
    if (candidates.length) return candidates[0];
    const updTs = e.updated_at ? Date.parse(e.updated_at) : 0;
    return {
      ts: Number.isFinite(updTs) ? updTs : 0,
      dateLabel: e.data_emissao || "",
      label: baseLabel,
      rank: 1,
    };
  }

  function buildEmpenhoComposition(yearPool, activeYear) {
    const ativos = yearPool.filter((e) => e.tipo_registro === "empenho");
    const sols = yearPool.filter((e) => e.tipo_registro === "solicitacao");
    const solsPendentes = sols.filter((e) => isSolicitacaoPendenteSemNe(e));
    const anuls = yearPool.filter((e) => e.tipo_registro === "anulacao_reforco");
    const pendAss = yearPool.filter((e) => e.tipo_registro === "pendente_assinatura");

    const solPrefixes = extractIdPrefixes(sols);
    const anulPrefixes = extractIdPrefixes(anuls);

    const segments = [
      `${ativos.length} ${ativos.length === 1 ? "NE emitida" : "NEs emitidas"}`,
      `${solsPendentes.length} ${solsPendentes.length === 1 ? "solicitação pendente" : "solicitações pendentes"}`,
      `${anuls.length} ${anuls.length === 1 ? "anulação/reforço" : "anulações/reforços"}`,
      `${pendAss.length} ${pendAss.length === 1 ? "pendente de assinatura" : "pendentes de assinatura"}`,
    ];

    const title = activeYear === "all"
      ? "Todos os exercícios"
      : activeYear === NO_EXERCISE_LABEL
        ? NO_EXERCISE_LABEL
        : `Exercício ${activeYear}`;

    return {
      title,
      total: ativos.length,
      rawTotal: yearPool.length,
      ativos,
      sols,
      solsPendentes,
      anuls,
      pendAss,
      solPrefixes,
      anulPrefixes,
      segments,
    };
  }

  function buildRecentEmpenhoMovements(yearPool, subprocs, lotMap, piByNe, fallbackIdx) {
    const events = [];
    (yearPool || []).forEach((e, idx) => {
      const ev = parseEmpenhoEventInfo(e);
      const forn = resolveEmpenhoFornecedor(e, fallbackIdx);
      const pi = resolveEmpenhoPI(e, lotMap, piByNe);
      events.push({
        kind: "empenho_rec",
        id: String(e.id_chave || e.ne || e.identificador || `mv-${idx}`),
        empKey: String(e.ne || e.identificador || `emp-${idx}`),
        ts: ev.ts,
        dateLabel: ev.dateLabel || e.data_emissao || "—",
        eventLabel: ev.label,
        tone: e.tipo_registro === "pendente_assinatura"
          ? "err"
          : (e.tipo_registro === "anulacao_reforco" ? "warn" : (e.tipo_registro === "empenho" ? "ok" : "info")),
        e,
        forn,
        pi,
      });
    });

    (subprocs || []).forEach((p) => {
      const dt = parseAnyDateToLocal(p.dataUltimaMovISO || p.despachoData || "");
      const ts = dt && Number.isFinite(dt.getTime()) ? dt.getTime() : 0;
      events.push({
        kind: "subprocesso",
        id: `sub:${p.doc}`,
        doc: p.doc,
        ts,
        dateLabel: p.despachoData || p.dataUltimaMovISO || "—",
        eventLabel: `Tramitação SILOMS · ${p.setorAtual || "em andamento"}`,
        tone: Number(p.diasParado || 0) >= 3 ? "warn" : "info",
        p,
        pi: "",
      });
    });

    return events.sort((a, b) => {
      if (b.ts !== a.ts) return b.ts - a.ts;
      const ua = a.e?.updated_at ? Date.parse(a.e.updated_at) : 0;
      const ub = b.e?.updated_at ? Date.parse(b.e.updated_at) : 0;
      if (ub !== ua) return ub - ua;
      return String(b.id).localeCompare(String(a.id));
    });
  }

  function renderEmpenhosListHTML() {
    const q = norm(hs.q);
    const qCompact = normCompact(hs.q);
    const qDigits = String(hs.q || "").replace(/\D/g, "");
    const activeYear = getActiveEmpenhoExercicio(hs.empenhos, hs.empYearManual, hs.empYear);
    const yearPool = activeYear === "all"
      ? hs.empenhos
      : hs.empenhos.filter((e) => extractEmpenhoExercicio(e) === activeYear);

    const comp = buildEmpenhoComposition(yearPool, activeYear);
    const subprocs = getSubprocessosEmpenhoFluxo();
    const lotMap = buildLotacaoByIndicadorMap();
    const piByNe = buildEmpenhoPiByNeMap(hs.empenhos, lotMap);
    const fallbackIdx = buildEmpenhoFornecedorIndex();
    const cttMaps = buildContratoLookupMaps();

    const renderCttChip = (e) => {
      const res = resolveContratoForEmpenho(e, cttMaps);
      if (!res || !res.numero_contrato) return "";
      const viaBadge = res.via === "pag" ? ` <span class="sh-via-tag">via PAG</span>` : "";
      return `<span class="sh-pill info clickable" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(res.numero_contrato)}','Financeiro')">Ctt ${esc(res.numero_contrato)}${viaBadge}</span>`;
    };

    if (hs.empFilter === "subprocessos") {
      const filteredSubs = subprocs.filter((p) => {
        if (!q) return true;
        const hay = norm(`${p.doc} ${p.pag} ${p.nome} ${p.setorAtual} ${p.fluxo}`);
        return hay.includes(q) || (qCompact && normCompact(hay).includes(qCompact));
      });
      return `
        <div class="sh-list">
          ${!filteredSubs.length ? `<div class="glass-card sh-empty">Nenhum subprocesso ativo no fluxo “${esc(hs.config.fluxo_empenhos_contratos)}”.</div>` : filteredSubs.map((p) => `
            <article class="glass-card sh-row-card clickable" onclick="openDetailSheet('${esc(p.doc)}')">
              <div class="sh-ctt-top">
                <strong>#${esc(p.doc)} · ${esc((p.nome || "").split(" — ")[0])}</strong>
                <span class="sh-pill info">Com: ${esc(p.setorAtual)} (${p.diasParado}d)</span>
              </div>
              <div class="sh-ctt-meta">PAG ${esc(p.pag || "—")} · Fluxo: ${esc(p.fluxo || "—")}</div>
            </article>`).join("")}
        </div>
      `;
    }

    if (hs.empFilter === "movimentacoes") {
      const allMovs = buildRecentEmpenhoMovements(yearPool, subprocs, lotMap, piByNe, fallbackIdx);
      const filteredMovs = allMovs.filter((m) => {
        if (!q) return true;
        if (m.kind === "subprocesso") {
          const hay = norm(`${m.p.doc} ${m.p.pag} ${m.p.nome} ${m.p.setorAtual} ${m.p.fluxo}`);
          return hay.includes(q) || (qCompact && normCompact(hay).includes(qCompact));
        }
        const e = m.e;
        const hay = norm(`${e.ne} ${e.identificador} ${e.contrato} ${e.pag} ${e.fornecedor} ${m.forn.nome} ${m.forn.cnpjCpf} ${m.forn.code} ${e.indicador_lotacao} ${m.pi} ${e.falta_assinar} ${m.eventLabel}`);
        if (hay.includes(q)) return true;
        if (qCompact && normCompact(hay).includes(qCompact)) return true;
        if (qDigits.length >= 3 && m.forn.cnpjDigits && m.forn.cnpjDigits.includes(qDigits)) return true;
        return false;
      });

      const isDesk = !isMobileSilomsViewport();
      const firstEmpRec = filteredMovs.find((x) => x.kind === "empenho_rec");
      let selMov = filteredMovs.find((x) => x.kind === "empenho_rec" && x.empKey === hs.expandedEmp) || (isDesk ? firstEmpRec : null);
      if (isDesk && selMov && !hs.expandedEmp) hs.expandedEmp = selMov.empKey;

      const listHtml = `
        <div class="sh-list" data-mo-grid="empenhos">
          ${!filteredMovs.length ? `<div class="glass-card sh-empty">Nenhuma movimentação encontrada para este filtro.</div>` : filteredMovs.slice(0, 150).map((m) => {
            if (m.kind === "subprocesso") {
              const p = m.p;
              return `
                <article class="glass-card sh-row-card sh-emp-mov-card clickable" onclick="openDetailSheet('${esc(p.doc)}')">
                  <div class="sh-ctt-top">
                    <span class="sh-pill ${esc(m.tone)}">${esc(m.eventLabel)}</span>
                    <strong>#${esc(p.doc)} · ${esc((p.nome || "").split(" — ")[0])}</strong>
                    <span class="sh-ctt-meta tabular" style="margin-left:auto;">${esc(m.dateLabel)}</span>
                  </div>
                  <div class="sh-ctt-meta">PAG ${esc(p.pag || "—")} · Parado há ${p.diasParado}d úteis · Fluxo: ${esc(p.fluxo || "—")}</div>
                </article>`;
            }
            const e = m.e;
            const exp = hs.expandedEmp === m.empKey;
            return `
              <div class="mo-reveal-item">
                <article class="glass-card sh-row-card sh-emp-card sh-emp-mov-card mo-morph-card ${exp ? "expanded is-expanded is-desk-selected" : ""}" data-emp-key="${esc(m.empKey)}" aria-expanded="${exp ? "true" : "false"}">
                  <div class="sh-emp-head" onclick="window.SCONT_SILOMS_HUB.toggleEmp('${esc(m.empKey)}')">
                    <div class="sh-ctt-top">
                      ${renderEmpenhoTypeBadge(e)}
                      <span class="sh-pill ${esc(m.tone)}">${esc(m.eventLabel)}</span>
                      <strong class="tabular">${esc(e.ne || e.identificador)}</strong>
                      ${m.pi ? `<span class="sh-pill info tabular sh-emp-pi-pill">PI ${esc(m.pi)}</span>` : ""}
                      ${renderCttChip(e)}
                      <span class="sh-fin-val tabular sh-emp-val">${esc(fmtBRL(e.valor_atual || e.valor_original))}</span>
                      <span class="sh-ctt-meta tabular">${esc(m.dateLabel)}</span>
                    </div>
                    <div class="sh-emp-forn-line">
                      <span class="sh-emp-forn-name${m.forn.resolved ? "" : " muted"}">${esc(m.forn.nome)}</span>
                      ${e.falta_assinar ? `<span class="sh-pill err">Falta assinar: ${esc(e.falta_assinar)}</span>` : ""}
                    </div>
                    <div class="sh-ctt-meta">
                      ${e.pag ? `PAG ${esc(e.pag)}` : ""}
                      ${e.indicador_lotacao ? `${e.pag ? " · " : ""}IL ${esc(e.indicador_lotacao)}` : ""}
                      ${e.situacao || e.status ? ` · ${esc(e.situacao || e.status)}` : ""}
                    </div>
                  </div>
                  ${!isDesk ? `<div class="mo-card-detail-slot">${exp ? renderEmpenhoDetail(e, m.forn, m.pi) : ""}</div>` : ""}
                </article>
              </div>`;
          }).join("")}
        </div>`;

      if (isDesk && filteredMovs.length) {
        return `
          <div class="sh-desktop-split">
            <div class="sh-desktop-list-col">${listHtml}</div>
            <aside class="sh-desktop-detail-col">${selMov ? renderEmpenhoDetail(selMov.e, selMov.forn, selMov.pi) : `<div class="glass-card sh-empty">Selecione um empenho ou movimentação na lista ao lado.</div>`}</aside>
          </div>`;
      }
      return listHtml;
    }

    const pool = hs.empFilter === "empenho" ? comp.ativos
      : hs.empFilter === "solicitacao_pendente" ? comp.solsPendentes
        : hs.empFilter === "solicitacao" ? comp.sols
          : hs.empFilter === "anulacao_reforco" ? comp.anuls
            : hs.empFilter === "pendente_assinatura" ? comp.pendAss
              : comp.ativos;

    const enriched = pool.map((e) => {
      const cttRes = resolveContratoForEmpenho(e, cttMaps);
      return {
        e,
        forn: resolveEmpenhoFornecedor(e, fallbackIdx),
        pi: resolveEmpenhoPI(e, lotMap, piByNe),
        cttRes,
      };
    });

    const filtered = enriched.filter(({ e, forn, pi, cttRes }) => {
      if (!q) return true;
      const hay = norm(`${e.ne} ${e.identificador} ${e.contrato} ${cttRes?.numero_contrato || ""} ${e.pag} ${e.fornecedor} ${forn.nome} ${forn.cnpjCpf} ${forn.code} ${e.indicador_lotacao} ${pi} ${e.nd} ${e.subelemento} ${e.falta_assinar}`);
      if (hay.includes(q)) return true;
      if (qCompact && normCompact(hay).includes(qCompact)) return true;
      if (qDigits.length >= 3 && forn.cnpjDigits && forn.cnpjDigits.includes(qDigits)) return true;
      return false;
    });

    const isDesk = !isMobileSilomsViewport();
    const sliced = filtered.slice(0, 250);
    let selItem = sliced.find(({ e }, idx) => String(e.ne || e.identificador || `emp-${idx}`) === hs.expandedEmp) || (isDesk ? sliced[0] : null);
    if (isDesk && selItem && !hs.expandedEmp) {
      hs.expandedEmp = String(selItem.e.ne || selItem.e.identificador || "emp-0");
    }
    const listHtml = `
      <div class="sh-list" data-mo-grid="empenhos">
        ${!filtered.length ? `<div class="glass-card sh-empty">${hs.empFilter === "solicitacao_pendente" && !q ? "Nenhuma solicitação pendente de emissão de NE neste exercício." : "Nenhum registro neste filtro."}</div>` : sliced.map(({ e, forn, pi, cttRes }, empIdx) => {
          const empKey = String(e.ne || e.identificador || `emp-${empIdx}`);
          const exp = hs.expandedEmp === empKey;
          const resolvedCtt = cttRes?.numero_contrato || "";
          return `
          <div class="mo-reveal-item">
            <article class="glass-card sh-row-card sh-emp-card mo-morph-card ${exp ? "expanded is-expanded is-desk-selected" : ""}" data-emp-key="${esc(empKey)}" data-flip-id="emp-card-${esc(empKey)}" aria-expanded="${exp ? "true" : "false"}">
              <div class="sh-emp-head" onclick="window.SCONT_SILOMS_HUB.toggleEmp('${esc(empKey)}')">
                <div class="sh-ctt-top">
                  <strong class="tabular" data-flip-id="emp-id-${esc(empKey)}">${esc(e.ne || e.identificador)}</strong>
                  ${renderEmpenhoTypeBadge(e)}
                  ${e.identificador && e.ne ? `<span class="sh-pill tabular">${esc(e.identificador)}</span>` : ""}
                  ${pi ? `<span class="sh-pill info tabular sh-emp-pi-pill">PI ${esc(pi)}</span>` : ""}
                  ${renderCttChip(e)}
                  ${e.falta_assinar ? `<span class="sh-pill err">Falta assinar: ${esc(e.falta_assinar)}</span>` : ""}
                  <span class="sh-fin-val tabular sh-emp-val" data-flip-id="emp-val-${esc(empKey)}">${esc(fmtBRL(e.valor_atual || e.valor_original))}</span>
                  <span class="mo-chevron" data-flip-id="emp-chev-${esc(empKey)}" aria-hidden="true">${sfIcon("chevron-down", 13, 1.85)}</span>
                </div>
                <div class="sh-emp-forn-line">
                  <span class="sh-emp-forn-name${forn.resolved ? "" : " muted"}">${esc(forn.nome)}</span>
                  ${forn.cnpjCpf ? `<span class="sh-emp-doc tabular">${esc(forn.cnpjCpf)}</span>` : ""}
                </div>
                <div class="sh-emp-meta-row">
                  <div class="sh-ctt-meta">
                    ${e.pag ? `PAG ${esc(e.pag)}` : ""}
                    ${e.indicador_lotacao ? `${e.pag ? " · " : ""}IL ${esc(e.indicador_lotacao)}` : ""}
                    ${e.data_emissao ? `${(e.pag || e.indicador_lotacao) ? " · " : ""}${esc(e.data_emissao)}` : ""}
                    ${e.tipo_registro === "empenho" ? ` · A liquidar: <strong>${esc(fmtBRL(e.valor_a_liquidar))}</strong>` : ""}
                  </div>
                  ${resolvedCtt && e.tipo_registro === "empenho" ? `
                    <div class="sh-emp-quick-acts" onclick="event.stopPropagation()">
                      <button type="button" class="mini-copy-link" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(resolvedCtt)}','reforco')">Reforço</button>
                      <button type="button" class="mini-copy-link" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(resolvedCtt)}','anulacao')">Anular</button>
                    </div>` : ""}
                </div>
              </div>
              ${!isDesk ? `<div class="mo-card-detail-slot">${exp ? renderEmpenhoDetail(e, forn, pi, cttRes) : ""}</div>` : ""}
            </article>
          </div>`;
        }).join("")}
      </div>`;
    if (isDesk && filtered.length) {
      return `
        <div class="sh-desktop-split">
          <div class="sh-desktop-list-col">${listHtml}</div>
          <aside class="sh-desktop-detail-col">${selItem ? renderEmpenhoDetail(selItem.e, selItem.forn, selItem.pi, selItem.cttRes) : `<div class="glass-card sh-empty">Selecione um empenho para ver todos os detalhes.</div>`}</aside>
        </div>`;
    }
    return listHtml;
  }

  function renderAssinaturasPipelineListHTML() {
    const q = norm(hs.q);
    const qCompact = normCompact(hs.q);
    const allPend = getEmpenhoPipelineRows().filter((r) => r.categoria_pendencia === "falta_assinar");
    const sigF = hs.sigFilter || "all";
    const filtered = allPend.filter((r) => {
      const faltaUp = String(r.falta_assinar || "").toUpperCase();
      if (sigF === "p1" && Number(r.prioridade_operacional) !== 1) return false;
      if ((sigF === "GL" || sigF === "ACI" || sigF === "OD") && !faltaUp.includes(sigF)) return false;
      if (!q) return true;
      const hay = norm(`${r.identificador} ${r.ne} ${r.numero_contrato} ${r.pag} ${r.fornecedor} ${r.plano_interno} ${r.nd} ${r.indicador_lotacao} ${r.falta_assinar} ${r.especie}`);
      return hay.includes(q) || (qCompact && normCompact(hay).includes(qCompact));
    });

    if (!filtered.length) {
      return `<div class="glass-card sh-empty">Nenhuma solicitação pendente de assinatura neste filtro.</div>`;
    }

    return `
      <div class="sh-list">
        ${filtered.slice(0, 200).map((r) => {
          const isP1 = Number(r.prioridade_operacional) === 1;
          const faltaUp = String(r.falta_assinar || "").trim();
          const ctt = String(r.numero_contrato || "").trim();
          const hasSaldoIl = r.lotacao_saldo != null && Number(r.lotacao_saldo) > 0;
          return `
            <article class="glass-card sh-row-card sh-sig-row ${isP1 ? "is-p1" : ""}">
              <div class="sh-ctt-top">
                <strong class="tabular">${esc(r.identificador || r.ne)}</strong>
                ${renderEmpenhoTypeBadge(r)}
                ${isP1 ? `<span class="sh-pill err">P1 · saldo livre</span>` : `<span class="sh-pill warn">P2</span>`}
                ${ctt ? `<span class="sh-pill info clickable" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(ctt)}','Financeiro')">Ctt ${esc(ctt)}${r._resolvedVia === "pag" ? ` <span class="sh-via-tag">via PAG</span>` : ""}</span>` : `<span class="sh-pill">Sem contrato vinculado</span>`}
                <span class="sh-pill err">Falta: ${esc(faltaUp)}</span>
                <span class="sh-fin-val tabular sh-emp-val">${esc(fmtBRL(r.valor_atual || r.valor_original))}</span>
              </div>
              <div class="sh-emp-meta-row" style="margin-top:4px;">
                <div class="sh-ctt-meta">
                  <strong>${esc(r.fornecedor || "Fornecedor não informado")}</strong>
                  ${r.plano_interno ? ` · PI ${esc(r.plano_interno)}` : ""}
                  ${r.nd ? ` · ND ${esc(extractNd6(r.nd) || r.nd)}` : ""}
                  ${r.indicador_lotacao ? ` · IL ${esc(r.indicador_lotacao)}${hasSaldoIl ? ` (${esc(fmtBRLCompact(r.lotacao_saldo))})` : ""}` : ""}
                  ${r.data_emissao ? ` · ${esc(r.data_emissao)}` : ""}
                </div>
                <div class="sh-emp-quick-acts">
                  ${ctt ? `<button type="button" class="mini-copy-link" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(ctt)}','Financeiro')">Dossiê ›</button>` : ""}
                </div>
              </div>
            </article>`;
        }).join("")}
      </div>
    `;
  }

  function renderAssinaturasLensHTML() {
    const allPend = getEmpenhoPipelineRows().filter((r) => r.categoria_pendencia === "falta_assinar");
    const cntP1 = allPend.filter((r) => Number(r.prioridade_operacional) === 1).length;
    const cntGL = allPend.filter((r) => String(r.falta_assinar || "").toUpperCase().includes("GL")).length;
    const cntACI = allPend.filter((r) => String(r.falta_assinar || "").toUpperCase().includes("ACI")).length;
    const cntOD = allPend.filter((r) => String(r.falta_assinar || "").toUpperCase().includes("OD")).length;
    const sigF = hs.sigFilter || "all";

    return `
      <div class="sh-toolbar sh-toolbar-compact">
        ${renderHubSearch(
          "hub-assinaturas",
          hs.q,
          "Buscar solicitação, contrato, PAG, fornecedor, PI ou IL...",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-assinaturas',false)",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-assinaturas',true)"
        )}
        <div class="sh-chips sh-chips-scroll" role="group" aria-label="Filtrar por assinatura faltante">
          <button type="button" class="filter-chip ${sigF === "all" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSigFilter('all')">Todas (${allPend.length})</button>
          <button type="button" class="filter-chip ${sigF === "p1" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSigFilter('p1')">Prioridade 1 · c/ saldo (${cntP1})</button>
          <span class="sh-chips-sep" aria-hidden="true"></span>
          <button type="button" class="filter-chip ${sigF === "GL" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSigFilter('GL')">Falta GL (${cntGL})</button>
          <button type="button" class="filter-chip ${sigF === "ACI" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSigFilter('ACI')">Falta ACI (${cntACI})</button>
          <button type="button" class="filter-chip ${sigF === "OD" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSigFilter('OD')">Falta OD (${cntOD})</button>
        </div>
      </div>
      <div id="sh-results-slot">${renderAssinaturasPipelineListHTML()}</div>
    `;
  }

  function renderEmpenhosTab() {
    const years = getEmpenhosExercicios(hs.empenhos);
    const activeYear = getActiveEmpenhoExercicio(hs.empenhos, hs.empYearManual, hs.empYear);
    const yearPool = activeYear === "all"
      ? hs.empenhos
      : hs.empenhos.filter((e) => extractEmpenhoExercicio(e) === activeYear);

    const comp = buildEmpenhoComposition(yearPool, activeYear);
    const subprocs = getSubprocessosEmpenhoFluxo();

    return `
      ${hs.showFlowConfig ? `
        <div class="glass-card sh-cfg-box">
          <label class="ck-label">Nome do fluxo de subprocessos de empenho de contratos</label>
          <div style="display:flex;gap:8px;margin-top:6px;">
            <input id="sh-fluxo-emp-inp" class="ck-input" style="flex:1;" value="${esc(hs.config.fluxo_empenhos_contratos || "")}" />
            <button type="button" class="ck-btn primary" onclick="window.SCONT_SILOMS_HUB.saveFlowConfig()">Salvar</button>
          </div>
        </div>` : ""}

      <div class="sh-toolbar sh-toolbar-compact">
        ${renderHubSearch(
          "hub-empenhos",
          hs.q,
          "Buscar NE, PI, fornecedor, PAG ou contrato...",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-empenhos',false)",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-empenhos',true)"
        )}

        <div class="sh-chips sh-chips-scroll" role="group" aria-label="Filtro por visão de empenhos">
          <button type="button" class="filter-chip ${hs.empFilter === "empenho" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpFilter('empenho')">NEs emitidas (${comp.ativos.length.toLocaleString("pt-BR")})</button>
          <button type="button" class="filter-chip ${hs.empFilter === "anulacao_reforco" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpFilter('anulacao_reforco')">Anul./Reforços (${comp.anuls.length})</button>
          <button type="button" class="filter-chip ${hs.empFilter === "solicitacao_pendente" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpFilter('solicitacao_pendente')">Solic. sem NE (${comp.solsPendentes.length})</button>
          <button type="button" class="filter-chip ${hs.empFilter === "movimentacoes" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpFilter('movimentacoes')">Movimentações</button>
          <button type="button" class="filter-chip ${hs.empFilter === "subprocessos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpFilter('subprocessos')">Subprocessos (${subprocs.length})</button>
          <button type="button" class="filter-chip ${hs.empFilter === "solicitacao" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpFilter('solicitacao')">Histórico (${comp.sols.length.toLocaleString("pt-BR")})</button>
          ${years.length > 1 ? `<span class="sh-chips-sep" aria-hidden="true"></span>${years.map((y) => `<button type="button" class="filter-chip ${activeYear === y ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpYear('${esc(y)}')">${esc(y)}</button>`).join("")}<button type="button" class="filter-chip ${activeYear === "all" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setEmpYear('all')">Todos</button>` : ""}
          <span class="sh-chips-sep" aria-hidden="true"></span>
          <button type="button" class="filter-chip ${hs.showFlowConfig ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.toggleFlowConfig()">Fluxo</button>
        </div>
      </div>

      <div id="sh-results-slot">${renderEmpenhosListHTML()}</div>
    `;
  }

  function renderFinanceiroTab() {
    const lens = hs.finLens || "assinaturas";
    const assCount = getEmpenhoPipelineRows().filter((r) => r.categoria_pendencia === "falta_assinar").length;
    const neCount = hs.empenhos.filter((e) => e.tipo_registro === "empenho").length;
    const ilPosCount = filterLotacao(hs.lotacao).filter((x) => Number(x.saldo || 0) > 0).length;
    const liqNfs = hs.liquidacao.filter((l) => l.tipo_registro === "nf" && getLiqStageNum(l) < 8);
    const liq15Count = liqNfs.filter((l) => Number(l.dias_na_fase || 0) >= 15).length;

    const lensBody = lens === "assinaturas" ? renderAssinaturasLensHTML()
      : lens === "empenhos" ? renderEmpenhosTab()
        : lens === "creditos" ? renderLotacaoTab()
          : renderLiquidacaoTab();

    return `
      <div class="sh-fin-bar">
        <div class="sh-fin-lenses" role="tablist" aria-label="Lentes do Financeiro">
          <button type="button" role="tab" aria-selected="${lens === "assinaturas" ? "true" : "false"}" class="sh-fin-lens ${lens === "assinaturas" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setFinLens('assinaturas')">
            <span>Assinaturas</span>
            <span class="sh-fin-lens-cnt ${assCount ? "is-alert" : ""} tabular">${assCount}</span>
          </button>
          <button type="button" role="tab" aria-selected="${lens === "empenhos" ? "true" : "false"}" class="sh-fin-lens ${lens === "empenhos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setFinLens('empenhos')">
            <span>Empenhos (NEs)</span>
            <span class="sh-fin-lens-cnt tabular">${neCount.toLocaleString("pt-BR")}</span>
          </button>
          <button type="button" role="tab" aria-selected="${lens === "creditos" ? "true" : "false"}" class="sh-fin-lens ${lens === "creditos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setFinLens('creditos')">
            <span>Créditos / ILs</span>
            <span class="sh-fin-lens-cnt ${ilPosCount ? "is-credit" : ""} tabular">${ilPosCount}</span>
          </button>
          <button type="button" role="tab" aria-selected="${lens === "liquidacao" ? "true" : "false"}" class="sh-fin-lens ${lens === "liquidacao" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setFinLens('liquidacao')">
            <span>Liquidação</span>
            <span class="sh-fin-lens-cnt ${liq15Count ? "is-alert" : ""} tabular">${liqNfs.length}${liq15Count ? ` · ${liq15Count}≥15d` : ""}</span>
          </button>
        </div>
        <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('','empenho')">+ Solicitar Empenho</button>
      </div>
      ${lensBody}
    `;
  }

  // ---- 4. ABA LIQUIDAÇÃO (Pipeline Oficial de 7 Etapas até 2ª Assinatura OD -> Paga) ----
  function renderLiquidacaoListHTML() {
    const q = norm(hs.q);
    const nfs = hs.liquidacao.filter((l) => l.tipo_registro === "nf");
    const cprs = hs.liquidacao.filter((l) => l.tipo_registro === "cpr");
    const emAndamento = nfs.filter((l) => getLiqStageNum(l) < 8);
    const pagas = nfs.filter((l) => getLiqStageNum(l) === 8);

    let pool = emAndamento;
    if (hs.liqStage === "pagas") pool = pagas;
    else if (hs.liqStage === "cpr") pool = cprs;
    else if (hs.liqStage === "todas") pool = hs.liquidacao;
    else if (/^[1-7]$/.test(String(hs.liqStage))) {
      const target = Number(hs.liqStage);
      pool = emAndamento.filter((l) => getLiqStageNum(l) === target);
    }
    if (hs.liqOnly15d) {
      pool = emAndamento.filter((l) => Number(l.dias_na_fase || 0) >= 15);
    }

    const cttMaps = buildContratoLookupMaps();
    const list = pool.filter((l) => !q || norm(`${l.nr_documento} ${l.contrato} ${l.ne} ${l.fornecedor} ${l.fase} ${l.status} ${l.setor} ${l.raw?.situacao_siloms || ""}`).includes(q));

    const isDesk = !isMobileSilomsViewport();
    const sliced = list.slice(0, 120);
    let selLiq = sliced.find((l, idx) => String(l.nr_documento || `liq-${idx}`) === hs.expandedLiq) || (isDesk ? sliced[0] : null);
    if (isDesk && selLiq && !hs.expandedLiq) hs.expandedLiq = String(selLiq.nr_documento || "liq-0");

    const listHtml = `
      <div class="sh-list" data-mo-grid="liquidacao">
        ${!list.length ? `<div class="glass-card sh-empty">${hs.liqOnly15d ? "Nenhum gargalo ≥ 15 dias na liquidação." : "Nenhuma Nota Fiscal nesta etapa."}</div>` : sliced.map((l, liqIdx) => {
          const stNum = getLiqStageNum(l);
          const isPaid = stNum === 8;
          const pct = isPaid ? 100 : Math.round((stNum / 7) * 100);
          const liqKey = String(l.nr_documento || `liq-${liqIdx}`);
          const exp = hs.expandedLiq === liqKey;
          const diasFase = Number(l.dias_na_fase || 0);
          const isGargalo = !isPaid && diasFase >= 15;
          const cttRes = resolveContratoForEmpenho(l, cttMaps);
          const cttNum = cttRes?.numero_contrato || (l.contrato ? l.contrato.split(",")[0].trim() : "");
          return `
            <div class="mo-reveal-item">
              <article class="glass-card sh-row-card sh-liq-card mo-morph-card ${exp ? "expanded is-expanded is-desk-selected" : ""} ${isGargalo ? "is-p1" : ""}" data-liq-key="${esc(liqKey)}" data-flip-id="liq-card-${esc(liqKey)}" aria-expanded="${exp ? "true" : "false"}">
                <div class="sh-emp-head" onclick="window.SCONT_SILOMS_HUB.toggleLiq('${esc(liqKey)}')">
                  <div class="sh-ctt-top">
                    <strong data-flip-id="liq-id-${esc(liqKey)}">${l.tipo_registro === "cpr" ? "CPR" : "NF"} ${esc(l.nr_documento)}</strong>
                    ${cttNum ? `<span class="sh-pill info clickable" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(cttNum)}','Financeiro')">Ctt ${esc(cttNum)}</span>` : ""}
                    <span class="sh-pill ${isPaid ? "ok" : (isGargalo ? "err" : (diasFase >= 10 ? "warn" : "info"))}" data-flip-id="liq-st-${esc(liqKey)}">${esc(getLiqStageLabel(stNum))}${!isPaid && l.dias_na_fase != null ? ` · ${diasFase}d` : ""}</span>
                    ${isGargalo ? `<span class="sh-pill err">≥ 15d</span>` : ""}
                    <span class="sh-fin-val tabular" style="margin-left:auto;" data-flip-id="liq-val-${esc(liqKey)}">${esc(fmtBRL(l.valor))}</span>
                    <span class="mo-chevron" data-flip-id="liq-chev-${esc(liqKey)}" aria-hidden="true">${sfIcon("chevron-down", 13, 1.85)}</span>
                  </div>
                  <div class="sh-bar" style="margin:6px 0;"><span style="width:${pct}%;"></span></div>
                  <div class="sh-ctt-meta">
                    ${esc(l.fornecedor || "—")}
                    ${l.raw?.situacao_siloms ? ` · ${esc(l.raw.situacao_siloms)}` : ""}
                    ${l.data_vencimento ? ` · <strong>Venc.: ${esc(l.data_vencimento)}</strong>` : ""}
                  </div>
                </div>
                ${!isDesk ? `<div class="mo-card-detail-slot">${exp ? renderLiquidacaoDetail(l, stNum) : ""}</div>` : ""}
              </article>
            </div>`;
        }).join("")}
      </div>`;

    if (isDesk && list.length) {
      return `
        <div class="sh-desktop-split">
          <div class="sh-desktop-list-col">${listHtml}</div>
          <aside class="sh-desktop-detail-col">${selLiq ? renderLiquidacaoDetail(selLiq, getLiqStageNum(selLiq)) : `<div class="glass-card sh-empty">Selecione uma Nota Fiscal para rastrear a liquidação.</div>`}</aside>
        </div>`;
    }
    return listHtml;
  }

  function renderLiquidacaoTab() {
    const nfs = hs.liquidacao.filter((l) => l.tipo_registro === "nf");
    const cprs = hs.liquidacao.filter((l) => l.tipo_registro === "cpr");
    const emAndamento = nfs.filter((l) => getLiqStageNum(l) < 8);
    const pagas = nfs.filter((l) => getLiqStageNum(l) === 8);

    const stageCounts = {};
    LIQ_STAGES.forEach((s) => { stageCounts[s.num] = 0; });
    emAndamento.forEach((l) => {
      const n = getLiqStageNum(l);
      stageCounts[n] = (stageCounts[n] || 0) + 1;
    });

    const gargalos15 = emAndamento.filter((l) => Number(l.dias_na_fase || 0) >= 15).length;

    return `
      <div class="glass-card sh-liq-pipeline">
        <div class="sh-box-head" style="margin-bottom:8px;">
          <span>Pipeline de Liquidação (7 etapas)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <button type="button" class="filter-chip sh-liq-gargalo-btn ${hs.liqOnly15d ? "active is-alert" : (gargalos15 ? "is-alert-outline" : "")}" onclick="window.SCONT_SILOMS_HUB.toggleLiqOnly15d()">Gargalos ≥ 15d (${gargalos15})</button>
            <button type="button" class="filter-chip ${hs.liqStage === "cpr" && !hs.liqOnly15d ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setLiqStage('cpr')">CPRs (${cprs.length})</button>
            <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_SILOMS_HUB.setLiqStage('andamento')">Ativas (${emAndamento.length})</button>
          </div>
        </div>
        <div class="sh-liq-steps">
          ${LIQ_STAGES.map((s) => `
            <button type="button" class="sh-liq-step ${!hs.liqOnly15d && String(hs.liqStage) === String(s.num) ? "active" : ""} ${stageCounts[s.num] > 0 ? "has-items" : ""}" onclick="window.SCONT_SILOMS_HUB.setLiqStage('${s.num}')">
              <span class="sh-liq-num">${s.num}</span>
              <span class="sh-liq-name">${esc(s.short)}</span>
              <strong class="sh-liq-cnt tabular">${stageCounts[s.num] || 0}</strong>
            </button>`).join("")}
          <button type="button" class="sh-liq-step paid ${!hs.liqOnly15d && hs.liqStage === "pagas" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setLiqStage('pagas')">
            <span class="sh-liq-num">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("check", { size: 12 }) : "ok"}</span>
            <span class="sh-liq-name">Paga</span>
            <strong class="sh-liq-cnt tabular">${pagas.length}</strong>
          </button>
        </div>
      </div>

      <div class="sh-toolbar">
        ${renderHubSearch(
          "hub-liquidacao",
          hs.q,
          "Buscar NF, contrato, fornecedor, etapa ou setor...",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-liquidacao',false)",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-liquidacao',true)"
        )}
      </div>

      <div id="sh-results-slot">${renderLiquidacaoListHTML()}</div>
    `;
  }

  // ---- 5. ABA CRÉDITO DISPONÍVEL (IL) — A4: 3 escopos objetivos + busca completa sem perda ----
  function renderLotacaoListHTML() {
    const entries = filterLotacaoWithMeta(hs.lotacao);
    const isDesk = !isMobileSilomsViewport();
    const omitSet = new Set((hs.config.ils_omitidos || []).map((x) => x.toUpperCase()));
    const selEntry = entries.find((x) => x.il.indicador === hs.expandedIl) || (isDesk ? entries[0] : null);
    if (isDesk && selEntry && !hs.expandedIl) hs.expandedIl = selEntry.il.indicador;

    const listHtml = `
      <div class="sh-list" data-mo-grid="lotacao">
        ${!entries.length ? `<div class="glass-card sh-empty">${hs.lotMode === "omitidos" ? "Nenhum crédito disponível omitido." : "Nenhum crédito disponível neste filtro. Experimente alternar para Compatíveis ou Todos com saldo, ou digite ≥ 2 caracteres para buscar na carteira completa."}</div>` : entries.map(({ il, outOfFilter, outOfFilterLabel }) => {
          const exp = hs.expandedIl === il.indicador;
          const isOmit = omitSet.has(String(il.indicador).toUpperCase());
          const hasCredit = Number(il.saldo || 0) > 0;
          const desc = il.raw?.["Descrição"] || "";
          const matchCtts = findCompatibleContratosForIl(il);
          return `
            <div class="mo-reveal-item">
              <article class="glass-card sh-row-card sh-il-card mo-morph-card ${exp ? "expanded is-expanded is-desk-selected" : ""} ${hasCredit ? "has-positive-credit" : ""} ${outOfFilter ? "is-out-of-filter" : ""}" data-il="${esc(il.indicador)}" data-flip-id="il-card-${esc(il.indicador)}" aria-expanded="${exp ? "true" : "false"}">
                <div class="sh-ctt-head" onclick="window.SCONT_SILOMS_HUB.toggleIl('${esc(il.indicador)}')">
                  <div class="sh-ctt-main">
                    <div class="sh-ctt-top">
                      <strong class="tabular" data-flip-id="il-id-${esc(il.indicador)}">${esc(il.indicador)}</strong>
                      ${outOfFilter && outOfFilterLabel ? `<span class="sh-pill warn hs-out-of-filter-badge">${esc(outOfFilterLabel)}</span>` : ""}
                      ${hasCredit ? `<span class="sh-pill sh-pill-credit">Saldo livre</span>` : ""}
                      <span class="sh-pill info tabular">PI ${esc(il.plano_interno || "—")}</span>
                      <span class="sh-pill tabular">ND ${esc(il.natureza)}${il.subelemento ? `.${esc(il.subelemento)}` : ""}</span>
                      ${il.acao ? `<span class="sh-pill tabular">Ação ${esc(il.acao)}</span>` : ""}
                      ${il.vinculado_contrato ? `<span class="sh-pill ok">Vínculo Contrato</span>` : ""}
                      ${isOmit ? `<span class="sh-pill warn">Omitido</span>` : ""}
                    </div>
                    <div class="sh-ctt-meta">
                      PTRES ${esc(il.ptres || "—")} · Creditado ${esc(fmtBRL(il.creditado))} · Utilizado ${esc(fmtBRL(il.utilizado))}
                    </div>
                    ${matchCtts.diretos.length || matchCtts.compativeisNdPi.length ? `
                      <div class="sh-il-matches" onclick="event.stopPropagation()">
                        ${matchCtts.diretos.slice(0, 4).map((c) => `<button type="button" class="sh-pill ok clickable" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(c.numero_contrato)}','Financeiro')">${esc(c.numero_contrato)}</button>`).join("")}
                        ${matchCtts.compativeisNdPi.slice(0, 3).map((m) => `<button type="button" class="sh-pill info clickable" title="Compatível por ${esc(m.match)}" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(m.c.numero_contrato)}','Financeiro')">${esc(m.c.numero_contrato)} · ${esc(m.match)}</button>`).join("")}
                        ${matchCtts.compativeisNdPi.length > 3 ? `<span class="sh-ctt-meta">+${matchCtts.compativeisNdPi.length - 3} compat.</span>` : ""}
                      </div>` : ""}
                    ${desc ? `<div class="sh-ctt-meta" style="color:var(--text-body);">${esc(desc.slice(0, 120))}${desc.length > 120 ? "…" : ""}</div>` : ""}
                  </div>
                  <div class="sh-ctt-fin" style="min-width:130px;" data-flip-id="il-fin-${esc(il.indicador)}">
                    <div class="sh-fin-val tabular ${hasCredit ? "sh-credit-val-pos" : ""}">${esc(fmtBRL(il.saldo))}</div>
                    <div class="sh-fin-sub"><span class="mo-chevron" data-flip-id="il-chev-${esc(il.indicador)}" aria-hidden="true">${sfIcon("chevron-down", 13, 1.85)}</span></div>
                  </div>
                </div>
                ${!isDesk ? `<div class="mo-card-detail-slot">${exp ? renderIlDetail(il, isOmit) : ""}</div>` : ""}
              </article>
            </div>`;
        }).join("")}
      </div>`;

    if (isDesk && entries.length) {
      return `
        <div class="sh-desktop-split">
          <div class="sh-desktop-list-col">${listHtml}</div>
          <aside class="sh-desktop-detail-col">${selEntry ? renderIlDetail(selEntry.il, omitSet.has(String(selEntry.il.indicador).toUpperCase())) : `<div class="glass-card sh-empty">Selecione um indicador de lotação para ver a observação do SILOMS.</div>`}</aside>
        </div>`;
    }
    return listHtml;
  }

  function renderLotacaoTab() {
    const omitCount = (hs.config.ils_omitidos || []).length;
    const mode = normalizeLotMode(hs.lotMode);
    const ctx = getLotacaoFilterCtx();
    let cntVinculados = 0;
    let cntCompativeis = 0;
    let cntTodosComSaldo = 0;
    (hs.lotacao || []).forEach((il) => {
      const info = classifyLotacaoItem(il, ctx);
      if (info.isOmit) return;
      const passZero = hs.lotShowZero || info.hasSaldo;
      if (passZero && info.isVinculado) cntVinculados += 1;
      if (passZero && info.isCompativel) cntCompativeis += 1;
      if (passZero) cntTodosComSaldo += 1;
    });

    const filtered = filterLotacao(hs.lotacao);
    const totSal = filtered.reduce((a, x) => a + Number(x.saldo || 0), 0);

    return `
      <div class="sh-toolbar">
        ${renderHubSearch(
          "hub-lotacao",
          hs.q,
          "Buscar em toda a carteira (IL, PI, PTRES, ND, Ação, NC ou contrato)...",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-lotacao',false)",
          "window.SCONT_SILOMS_HUB.setQuery(this.value,'hub-lotacao',true)"
        )}
        <div class="sh-chips sh-chips-scroll hs-credit-scope-chips" role="group" aria-label="Escopo de crédito disponível">
          <button type="button" class="filter-chip ${mode === "vinculados" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setLotMode('vinculados')">Vinculados (${cntVinculados})</button>
          <button type="button" class="filter-chip ${mode === "compativeis" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setLotMode('compativeis')">Compatíveis PI/Ação (${cntCompativeis})</button>
          <button type="button" class="filter-chip ${mode === "todos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setLotMode('todos')">Todos (${cntTodosComSaldo})</button>
          <span class="sh-chips-sep" aria-hidden="true"></span>
          <button type="button" class="filter-chip ${hs.lotShowZero ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.toggleLotShowZero()">${hs.lotShowZero ? "Ocultar zerados" : "Incluir zerados"}</button>
          <button type="button" class="filter-chip ${mode === "omitidos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setLotMode('omitidos')">Omitidos (${omitCount})</button>
          <button type="button" class="filter-chip ${hs.showLotConfig ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.toggleLotConfig()">PIs / Ações</button>
          <span class="sh-pill ${totSal > 0 ? "sh-pill-credit" : ""} tabular" style="margin-left:auto;">Saldo livre: <strong>${esc(fmtBRLCompact(totSal))}</strong> (${filtered.length}/${hs.lotacao.length})</span>
        </div>
      </div>

      ${hs.showLotConfig ? `
        <div class="glass-card sh-cfg-box">
          <div class="sh-meta-form">
            <div>
              <label class="ck-label">Planos Internos de Contratos (separados por vírgula)</label>
              <input id="sh-pis-inp" class="ck-input" value="${esc((hs.config.pis_contratos || []).join(", "))}" />
            </div>
            <div>
              <label class="ck-label">Ações / Créditos extras de ODS (separados por vírgula)</label>
              <input id="sh-acoes-inp" class="ck-input" value="${esc((hs.config.acoes_extras || []).join(", "))}" />
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:12px;">
              <input type="checkbox" id="sh-gsau-chk" ${hs.config.excluir_gsau ? "checked" : ""} />
              Ocultar PIs do GSAU (exceto se vinculados a contrato da BASM)
            </label>
            <button type="button" class="ck-btn primary" onclick="window.SCONT_SILOMS_HUB.saveLotConfig()">Salvar filtros</button>
          </div>
        </div>` : ""}

      <div id="sh-results-slot">${renderLotacaoListHTML()}</div>
    `;
  }

  function renderEmpenhoDetail(e, forn, piVal, cttResArg = null) {
    const pi = piVal || resolveEmpenhoPI(e);
    const cttRes = cttResArg || resolveContratoForEmpenho(e);
    const cttNum = cttRes?.numero_contrato || "";
    return `
      <div class="sh-ctt-detail">
        <div class="sh-detail-box mo-detail-stagger">
          <div class="sh-box-head">
            <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">Detalhamento do Empenho ${renderEmpenhoTypeBadge(e)}</span>
            ${cttNum ? `<button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(cttNum)}','Financeiro')">Abrir Dossiê ${esc(cttNum)} ›</button>` : ""}
          </div>
          ${cttNum ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(cttNum)}','reforco')">+ Reforço</button>
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.openNewEmpenhoModal('${esc(cttNum)}','anulacao')">+ Anulação</button>
            </div>` : ""}
          <div class="sh-kv-grid">
            <div><span>Fornecedor</span><strong>${esc(forn.nome || "—")}</strong></div>
            <div><span>CNPJ / CPF · Cód. SILOMS</span><strong class="tabular">${esc(forn.cnpjCpf || "—")}${forn.code ? ` · ${esc(forn.code)}` : ""}</strong></div>
            <div><span>Plano Interno (PI)</span><strong class="tabular">${esc(pi || "—")}</strong></div>
            <div><span>ND / Subelemento</span><strong class="tabular">${esc(e.nd || "—")}${e.subelemento ? ` / ${esc(e.subelemento)}` : ""}</strong></div>
            <div><span>Valor Original / Atual</span><strong class="tabular">${esc(fmtBRL(e.valor_original))} / ${esc(fmtBRL(e.valor_atual || e.valor_original))}</strong></div>
            <div><span>A Liquidar</span><strong class="tabular">${e.tipo_registro === "empenho" ? esc(fmtBRL(e.valor_a_liquidar)) : "—"}</strong></div>
            <div><span>PAG / IL</span><strong class="tabular">${esc(e.pag || "—")}${e.indicador_lotacao ? ` · IL ${esc(e.indicador_lotacao)}` : ""}</strong></div>
            <div><span>Emissão / Situação</span><strong class="tabular">${esc(e.data_emissao || "—")}${e.situacao || e.status ? ` · ${esc(e.situacao || e.status)}` : ""}</strong></div>
          </div>
        </div>
      </div>
    `;
  }

  function renderLiquidacaoDetail(l, stNum) {
    const cttRes = resolveContratoForEmpenho(l);
    const cttNum = cttRes?.numero_contrato || (l.contrato ? l.contrato.split(",")[0].trim() : "");
    return `
      <div class="sh-ctt-detail">
        <div class="sh-detail-box mo-detail-stagger">
          <div class="sh-box-head">
            <span>Rastreamento da Liquidação</span>
            ${cttNum ? `<button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(cttNum)}','Financeiro')">Abrir Dossiê ${esc(cttNum)} ›</button>` : ""}
          </div>
          <div class="sh-kv-grid">
            <div><span>Fornecedor</span><strong>${esc(l.fornecedor || "—")}</strong></div>
            <div><span>Etapa / Setor</span><strong>${esc(getLiqStageLabel(stNum))}${l.setor ? ` · ${esc(l.setor)}` : ""}</strong></div>
            <div><span>Situação SILOMS</span><strong>${esc(l.raw?.situacao_siloms || l.status || "—")}</strong></div>
            <div><span>Nota de Empenho</span><strong class="tabular">${esc(l.ne || "—")}</strong></div>
            <div><span>Data de Entrada</span><strong class="tabular">${esc(l.data_entrada || "—")}</strong></div>
            <div><span>Referência / Vencimento</span><strong class="tabular">${esc(l.data_vencimento || "—")}</strong></div>
          </div>
        </div>
      </div>
    `;
  }

  function renderIlDetail(il, isOmit) {
    const obs = il.raw?.["Observação"] || "";
    const desc = il.raw?.["Descrição"] || "";
    const matchCtts = findCompatibleContratosForIl(il);
    return `
      <div class="sh-ctt-detail">
        <div class="sh-detail-box mo-detail-stagger">
          <div class="sh-box-head">
            <span>Detalhamento e observação do crédito</span>
            <button type="button" class="ck-btn ${isOmit ? "primary" : "quiet"}" style="height:26px;font-size:11.5px;" onclick="event.stopPropagation(); window.SCONT_SILOMS_HUB.toggleOmitIl('${esc(il.indicador)}')">
              ${isOmit ? "Restaurar na relação" : "Não aplicável · Omitir"}
            </button>
          </div>
          ${obs ? `<div class="sh-il-obs mo-detail-stagger"><strong>Observação (SILOMS):</strong><p>${esc(obs)}</p></div>` : `<div class="sh-muted-line">Sem observação registrada no SILOMS.</div>`}
          ${desc ? `<div class="sh-il-obs mo-detail-stagger" style="margin-top:6px;"><strong>Descrição:</strong><p>${esc(desc)}</p></div>` : ""}
          <div class="sh-kv-grid mo-detail-stagger" style="margin-top:8px;">
            <div><span>UG Executora / Credora</span><strong>${esc(il.ug_exec || "—")} / ${esc(il.ug_cred || "—")}</strong></div>
            <div><span>Fonte / Gestão / Ano</span><strong class="tabular">${esc(il.fonte || "—")} · ${esc(il.raw?.["Gestão"] || "—")} · ${esc(il.ano || "—")}</strong></div>
            <div><span>Projetos / Situação</span><strong>${esc(il.projetos || "—")} · ${esc(il.raw?.["Situação"] || "Ativo")}</strong></div>
            <div><span>Notas de Crédito</span><strong class="tabular">${esc(il.notas_credito || "—")}</strong></div>
          </div>
          ${matchCtts.diretos.length || matchCtts.compativeisNdPi.length ? `
            <div class="sh-sub-label" style="margin-top:10px;">Contratos Vinculados (${matchCtts.diretos.length}) &amp; Compatíveis ND/PI (${matchCtts.compativeisNdPi.length})</div>
            <div class="sh-mini-list">
              ${matchCtts.diretos.slice(0, 6).map((c) => `
                <div class="sh-mini-row clickable" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(c.numero_contrato)}','Financeiro')">
                  <div><strong>${esc(c.numero_contrato)}</strong> · ${esc(getEmpresaDisplay(c).slice(0, 42))}</div>
                  <span class="sh-pill ok">Vínculo direto</span>
                </div>`).join("")}
              ${matchCtts.compativeisNdPi.slice(0, 8).map((m) => `
                <div class="sh-mini-row clickable" onclick="window.SCONT_SILOMS_HUB.openContratoFromContext('${esc(m.c.numero_contrato)}','Financeiro')">
                  <div><strong>${esc(m.c.numero_contrato)}</strong> · ${esc(getEmpresaDisplay(m.c).slice(0, 42))}</div>
                  <span class="sh-pill info">${esc(m.match)}</span>
                </div>`).join("")}
            </div>` : ""}
        </div>
      </div>
    `;
  }

  // ---- Card de Assinaturas EXCLUSIVO para Visão Geral do Gestor ----
  function renderOverviewAssinaturasGestor() {
    const ass = hs.assinaturas || {};
    const itens = Array.isArray(ass.itens) ? ass.itens : [];
    const total = Number(ass.total || itens.length || 0);
    return `
      <section class="glass-card section-block" style="margin-bottom:14px;">
        <div class="card-header">
          <div>
            <h2 class="card-heading">Assinaturas Pendentes no SILOMS${ass.usuario_sessao ? ` · ${esc(ass.usuario_sessao)}` : ""}</h2>
            <span class="row-meta">${total ? `${plural(total, "documento aguardando", "documentos aguardando")} assinatura do gestor` : "Nenhum documento pendente para assinatura na sessão ativa"}</span>
          </div>
          <button type="button" class="ck-btn quiet" style="height:28px;font-size:12px;" onclick="window.SCONT_SILOMS_HUB.sync('assinaturas')">Atualizar</button>
        </div>
        ${itens.length ? `
          <div class="sh-mini-list" style="margin-top:8px;">
            ${itens.slice(0, 12).map((it) => `
              <div class="sh-mini-row warn">
                <strong>${esc(Object.values(it).slice(0, 2).join(" · "))}</strong>
                <span>${esc(Object.values(it).slice(2, 5).join(" · "))}</span>
              </div>`).join("")}
          </div>` : ""}
      </section>
    `;
  }

  function isMobileSilomsViewport() {
    return typeof window !== "undefined" && window.innerWidth < 1024;
  }

  function getMobileSectionMeta() {
    if (hs.subtab === "contratos" && hs.cttView === "pessoas") {
      return { title: "Militar / COMFIS", sub: "Consulta por fiscal ou comissão" };
    }
    if (hs.subtab === "contratos") {
      const fMap = {
        all: "Contratos",
        v90: "Vigência ≤ 90 dias",
        falta_assinar: "Falta assinar NE",
        liq15d: "Liquidação ≥ 15d",
        rsc: "Pendências RSC",
        pend: "Em trâmite",
        sem_meta: "Cadastro pendente",
      };
      return { title: fMap[hs.cttFilter] || "Contratos", sub: `${hs.contratos.length} contratos no SILOMS` };
    }
    if (hs.subtab === "financeiro") {
      if (hs.finLens === "assinaturas") return { title: "Assinaturas Pendentes", sub: "Solicitações aguardando GL, ACI ou OD" };
      if (hs.finLens === "creditos") return { title: "Créditos / ILs", sub: "Saldos livres e contratos compatíveis" };
      if (hs.finLens === "liquidacao") return { title: "Liquidação", sub: "Pipeline de 7 etapas e gargalos ≥ 15d" };
      if (hs.empFilter === "movimentacoes") return { title: "Movimentações", sub: "Andamentos recentes de empenhos" };
      return { title: "Financeiro · Empenhos", sub: "NEs emitidas, reforços e anulações" };
    }
    return { title: "Ritos & Diligências", sub: "Alertas no radar, prorrogações, reajustes e notificações" };
  }

  function renderMobileRemindersHomeHTML(emittedNeCount, ritoTotalCount, emAndamLiq, positiveIlsCount, assPendCount, liq15Count) {
    const peopleCount = buildPeopleIndex().length;
    const v90Count = hs.contratos.filter((c) => {
      const d = getContractVigenciaInfo(c).dias;
      return d != null && d <= 90 && d >= -180;
    }).length;
    const rscCount = hs.contratos.filter((c) => Number(c.rsc_total_pendentes || 0) > 0).length;
    const openDilCount = hs.diligencias.filter((d) => d.status !== "Resolvido").length;

    return `
      <div class="sh-reminders-home">
        <div class="sh-rem-header">
          <div>
            <h1 class="sh-rem-title">Contratos</h1>
            <div class="sh-rem-sub">Subseção de Contratos · BASM</div>
          </div>
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.sync('all')">Sincronizar</button>
        </div>

        <div class="sh-rem-grid" role="list" aria-label="Módulos de Contratos">
          <button type="button" class="sh-rem-tile" onclick="window.SCONT_SILOMS_HUB.openMobileSection('contratos', { cttView: 'lista', cttFilter: 'all' })">
            <div class="sh-rem-tile-top">
              <span class="sh-rem-ico blue">${sfIcon("file-text", 16, 1.65)}</span>
              <strong class="sh-rem-count tabular">${hs.contratos.length.toLocaleString("pt-BR")}</strong>
            </div>
            <span class="sh-rem-label">Contratos</span>
          </button>

          <button type="button" class="sh-rem-tile" onclick="window.SCONT_SILOMS_HUB.openMobileSection('financeiro', { finLens: 'assinaturas' })">
            <div class="sh-rem-tile-top">
              <span class="sh-rem-ico red">${sfIcon("edit", 16, 1.65)}</span>
              <strong class="sh-rem-count tabular">${assPendCount.toLocaleString("pt-BR")}</strong>
            </div>
            <span class="sh-rem-label">Assinaturas Pendentes</span>
          </button>

          <button type="button" class="sh-rem-tile" onclick="window.SCONT_SILOMS_HUB.openMobileSection('financeiro', { finLens: 'empenhos', empFilter: 'empenho' })">
            <div class="sh-rem-tile-top">
              <span class="sh-rem-ico green">${sfIcon("credit-card", 16, 1.65)}</span>
              <strong class="sh-rem-count tabular">${emittedNeCount.toLocaleString("pt-BR")}</strong>
            </div>
            <span class="sh-rem-label">Empenhos (NEs)</span>
          </button>

          <button type="button" class="sh-rem-tile" onclick="window.SCONT_SILOMS_HUB.openMobileSection('financeiro', { finLens: 'creditos', lotMode: 'vinculados' })">
            <div class="sh-rem-tile-top">
              <span class="sh-rem-ico teal">${sfIcon("coins", 16, 1.65)}</span>
              <strong class="sh-rem-count tabular">${positiveIlsCount}</strong>
            </div>
            <span class="sh-rem-label">Créditos / ILs</span>
          </button>

          <button type="button" class="sh-rem-tile" onclick="window.SCONT_SILOMS_HUB.openMobileSection('financeiro', { finLens: 'liquidacao', liqStage: 'andamento' })">
            <div class="sh-rem-tile-top">
              <span class="sh-rem-ico purple">${sfIcon("activity", 16, 1.65)}</span>
              <strong class="sh-rem-count tabular">${emAndamLiq}${liq15Count ? ` · ${liq15Count}!` : ""}</strong>
            </div>
            <span class="sh-rem-label">Liquidação</span>
          </button>

          <button type="button" class="sh-rem-tile" onclick="window.SCONT_SILOMS_HUB.openMobileSection('ritos')">
            <div class="sh-rem-tile-top">
              <span class="sh-rem-ico amber">${sfIcon("bell", 16, 1.65)}</span>
              <strong class="sh-rem-count tabular">${ritoTotalCount}</strong>
            </div>
            <span class="sh-rem-label">Ritos &amp; Diligências</span>
          </button>
        </div>

        <div class="sh-rem-group-title">Atalhos rápidos</div>
        <div class="sh-rem-list">
          <button type="button" class="sh-rem-row" onclick="window.SCONT_SILOMS_HUB.openMobileSection('contratos', { cttView: 'pessoas' })">
            <span class="sh-rem-row-ico blue">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("users", { size: 15 }) : ""}</span>
            <span class="sh-rem-row-label">Consulta por Militar / COMFIS</span>
            <span class="sh-rem-row-count tabular">${peopleCount}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("chevron-right", { size: 16 }) : "›"}</span>
          </button>
          <button type="button" class="sh-rem-row" onclick="window.SCONT_SILOMS_HUB.openMobileSection('contratos', { cttView: 'lista', cttFilter: 'v90' })">
            <span class="sh-rem-row-ico red">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("clock", { size: 15 }) : ""}</span>
            <span class="sh-rem-row-label">Vigência próxima (≤ 90 dias)</span>
            <span class="sh-rem-row-count tabular">${v90Count}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("chevron-right", { size: 16 }) : "›"}</span>
          </button>
          <button type="button" class="sh-rem-row" onclick="window.SCONT_SILOMS_HUB.openMobileSection('contratos', { cttView: 'lista', cttFilter: 'rsc' })">
            <span class="sh-rem-row-ico amber">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("alert-circle", { size: 15 }) : ""}</span>
            <span class="sh-rem-row-label">Contratos com pendências RSC</span>
            <span class="sh-rem-row-count tabular">${rscCount}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("chevron-right", { size: 16 }) : "›"}</span>
          </button>
          <button type="button" class="sh-rem-row" onclick="window.SCONT_SILOMS_HUB.openMobileSection('diligencias', { dilFilter: 'pendentes' })">
            <span class="sh-rem-row-ico purple">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("mail", { size: 15 }) : ""}</span>
            <span class="sh-rem-row-label">Diligências em acompanhamento</span>
            <span class="sh-rem-row-count tabular">${openDilCount}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("chevron-right", { size: 16 }) : "›"}</span>
          </button>
        </div>
      </div>
    `;
  }

  function renderBody() {
    // Normaliza defensivamente qualquer estado legado que aponte para uma das 6 subabas antigas
    if (!["contratos", "financeiro", "ritos"].includes(hs.subtab)) {
      applySubtabRoute(hs.subtab, { preserveRitoFilter: true });
    }
    const syncStamp = hs.updatedAt && host().fmtDateTimeBR ? `Atualizado ${host().fmtDateTimeBR(hs.updatedAt)}` : "Pronto";
    const radarCount = computeRadarDiligencias().length;
    const emittedNeCount = hs.empenhos.filter((e) => e.tipo_registro === "empenho").length;
    const liqNfs = hs.liquidacao.filter((l) => l.tipo_registro === "nf" && getLiqStageNum(l) < 8);
    const emAndamLiq = liqNfs.length;
    const liq15Count = liqNfs.filter((l) => Number(l.dias_na_fase || 0) >= 15).length;
    const positiveIlsCount = hs.lotacao.filter((x) => Number(x.saldo || 0) > 0).length;
    const assPendCount = getEmpenhoPipelineRows().filter((r) => r.categoria_pendencia === "falta_assinar").length;
    const hasPositiveCredit = positiveIlsCount > 0;
    const isMobile = isMobileSilomsViewport();
    const evSummary = window.SCONT_EVENTOS?.getNotificationSummary?.() || { totalCount: radarCount, activeCount: 0 };
    const ritoTotalCount = Number(evSummary.totalCount || 0) || radarCount;

    if (isMobile && hs.mobileLevel !== "section") {
      return `
        <div class="sg-wrap sh-apple-wrap is-mobile-reminders-home">
          <div class="sh-subtab-scroll" id="sh-subtab-scroll">
            ${renderMobileRemindersHomeHTML(emittedNeCount, ritoTotalCount, emAndamLiq, positiveIlsCount, assPendCount, liq15Count)}
          </div>
        </div>
      `;
    }

    const isContratosMaster = hs.subtab === "contratos";
    const mobileCttOpen = Boolean(isContratosMaster && hs.cttView !== "pessoas" && hs.mobileDetailOpen && hs.expandedCtt);
    const rawContent = hs.subtab === "contratos" ? renderContratosTab()
      : hs.subtab === "financeiro" ? renderFinanceiroTab()
        : renderRitosDiligenciasTab();
    const content = isContratosMaster ? rawContent : `<div class="sh-subtab-scroll" id="sh-subtab-scroll" onscroll="window.SCONT_SILOMS_HUB.onMobileSectionScroll(this)">${rawContent}</div>`;
    const secMeta = getMobileSectionMeta();
    const finBadgeCount = assPendCount + liq15Count;

    return `
      <div class="sg-wrap sh-apple-wrap ${mobileCttOpen ? "is-mobile-detail-open" : ""} ${isMobile ? "is-mobile-level2" : ""} ${hs.mobileSearchCollapsed ? "is-search-collapsed" : ""}">
        ${isMobile ? `
          <div class="sh-rem-l2-bar">
            <button type="button" class="sh-rem-back-btn" onclick="window.SCONT_SILOMS_HUB.backToMobileHome()">
              <span aria-hidden="true">${sfIcon("chevron-left", 16, 1.9)}</span>
              <span>Contratos</span>
            </button>
            <div class="sh-rem-l2-title-wrap">
              <h1 class="sh-rem-l2-title">${esc(secMeta.title)}</h1>
            </div>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.reload()" title="Atualizar lista" aria-label="Atualizar lista">${sfIcon("refresh", 14, 1.75)}</button>
          </div>
        ` : `
          <div class="sg-topbar sh-desktop-bar">
            <div class="zm-origin-pills sh-subtabs-apple" role="tablist" aria-label="Módulos de Contratos e Execução">
              <button type="button" role="tab" aria-selected="${hs.subtab === "contratos" ? "true" : "false"}" class="zm-origin-pill ${hs.subtab === "contratos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSubtab('contratos')"><span>Contratos</span><span class="zm-origin-count tabular">${hs.contratos.length}</span></button>
              <button type="button" role="tab" aria-selected="${hs.subtab === "financeiro" ? "true" : "false"}" class="zm-origin-pill ${hs.subtab === "financeiro" ? "active" : ""} ${hasPositiveCredit ? "has-credit" : ""}" onclick="window.SCONT_SILOMS_HUB.setSubtab('financeiro')">${hasPositiveCredit ? `<span class="sh-credit-dot" aria-hidden="true"></span>` : ""}<span>Financeiro</span>${finBadgeCount ? `<span class="zm-origin-count tabular">${finBadgeCount}</span>` : `<span class="zm-origin-count tabular">${emittedNeCount}</span>`}</button>
              <button type="button" role="tab" aria-selected="${hs.subtab === "ritos" ? "true" : "false"}" class="zm-origin-pill ${hs.subtab === "ritos" ? "active" : ""}" onclick="window.SCONT_SILOMS_HUB.setSubtab('ritos')"><span>Ritos &amp; Diligências</span>${ritoTotalCount ? `<span class="zm-origin-count tabular">${ritoTotalCount}</span>` : ""}</button>
            </div>
            <div class="sg-topbar-right">
              <span class="sg-sess-dot-pill ok"><span class="sg-dot" aria-hidden="true"></span><span>${esc(syncStamp)}</span></span>
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_SILOMS_HUB.reload()">Recarregar</button>
              <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_SILOMS_HUB.sync('all')">Sincronizar</button>
            </div>
          </div>
        `}

        ${content}
      </div>
    `;
  }

  // Mini-bloco automático dentro da gaveta de detalhes do Kanban (casa por PAG OU nº do contrato no título!)
  function renderContractBridgeForProcess(p) {
    const c = findContratoForProcess(p);
    if (!c) return "";
    const meta = c.meta_gestao || {};
    const fiscal = getFiscalTitularDisplay(c);
    const lk = getLinksForContrato(c);
    const nfsAtivas = lk.nfs.filter((n) => getLiqStageNum(n) < 8);
    return `
      <div class="sheet-card sh-bridge-card">
        <div class="sheet-section-label">
          <span>Contrato vinculado · ${esc(c.numero_contrato)}</span>
          <button type="button" class="mini-copy-link" onclick="closeSheet('detail'); window.SCONT_SILOMS_HUB.openContrato('${esc(c.numero_contrato)}')">Abrir na aba Contratos ›</button>
        </div>
        <div style="font-size:12.5px;font-weight:600;color:var(--text-title);margin-bottom:5px;">${esc(getEmpresaDisplay(c))}${meta.portaria ? ` · Port. ${esc(meta.portaria)}` : ""}</div>
        <div class="sh-bridge-stats">
          <span><strong>Fiscal:</strong> ${esc(fiscal || "Não cadastrado")}</span>
          ${c.data_final ? `<span><strong>Vigência:</strong> ${esc(c.data_final)}${getContractVigenciaInfo(c).label ? ` (${esc(getContractVigenciaInfo(c).label)})` : ""}</span>` : ""}
          ${meta.data_reajuste ? `<span><strong>Reajuste:</strong> ${esc(meta.data_reajuste)}</span>` : ""}
          ${Number(c.valor_total) > 0 ? `<span><strong>Saldo a Faturar:</strong> ${esc(fmtBRL(c.saldo_a_faturar))}</span>` : ""}
          ${nfsAtivas.length ? `<span><strong>NFs ativas:</strong> ${nfsAtivas.length}</span>` : ""}
        </div>
      </div>
    `;
  }

  window.SCONT_SILOMS_HUB = {
    teardown() {
      hs.channel?.stopWatch?.();
      if (hs.channel && sb()) sb().removeChannel(hs.channel);
      hs.channel = null;
      hs.loaded = false;
    },
    init() {
      ensureTabMounted();
      subscribe();
      return loadAll(false);
    },
    ensureTabMounted,
    render() {
      if (!hs.loaded && !hs.loading) loadAll(false);
      return `<div id="siloms-hub-root">${renderBody()}</div>`;
    },
    renderContractBridgeForProcess,
    renderOverviewAssinaturasGestor,
    getContractVigenciaInfo,
    evaluateContractClosureStage,
    getPendingDiligenciasSummary() {
      const radar = computeRadarDiligencias();
      return {
        radarCount: radar.length,
        openLogCount: hs.diligencias.filter((d) => d.status !== "Resolvido").length,
        topAlerts: radar.slice(0, 4),
      };
    },
    reload() { loadAll(true); },
    rerender,
    sync(mods) { triggerSync(mods); },
    setSubtab(t) {
      applySubtabRoute(t);
      hs.q = "";
      hs.mobileLevel = "section";
      hs.mobileSearchCollapsed = false;
      hs.returnToContext = null;
      rerender();
    },
    setFinLens(lens) {
      const allowed = ["assinaturas", "empenhos", "creditos", "liquidacao"];
      hs.subtab = "financeiro";
      hs.finLens = allowed.includes(lens) ? lens : "assinaturas";
      hs.q = "";
      hs.returnToContext = null;
      hs.mobileLevel = "section";
      rerender();
    },
    setSigFilter(f) { hs.sigFilter = f || "all"; rerender(); },
    toggleLiqOnly15d() { hs.liqOnly15d = !hs.liqOnly15d; rerender(); },
    setDilSubFilter(f) { hs.dilSubFilter = f === "historico" ? "historico" : "pendentes"; rerender(); },
    toggleDossieSection(key) {
      if (!hs.dossieSections) hs.dossieSections = { resumo: true, empenhos: true, liquidacoes: false, vinculos: false };
      const cur = Boolean(hs.dossieSections[key]);
      const next = !cur;
      const gridEl = document.querySelector('#siloms-hub-root [data-mo-grid="dossie"]');
      const cardEl = gridEl ? gridEl.querySelector(`.sh-dossie-acc[data-dossie-sec="${key}"]`) : null;
      const mutate = () => {
        hs.dossieSections[key] = next;
        const slot = document.getElementById("sh-detail-slot");
        if (slot) {
          const barHtml = slot.querySelector(".md-mobile-bar")?.outerHTML || "";
          slot.innerHTML = `${barHtml}${renderSelectedContratoPaneHTML()}`;
        } else {
          rerender();
        }
      };
      if (cardEl && gridEl && window.ScontMotion && typeof window.ScontMotion.flipAccordion === "function") {
        window.ScontMotion.flipAccordion({ gridEl, cardEl, expanding: next, mutate });
      } else {
        mutate();
      }
    },
    openNewEmpenhoModal(contratoNum, tipo = "empenho") {
      if (window.SCONT_NEW_EMPENHO && typeof window.SCONT_NEW_EMPENHO.open === "function") {
        window.SCONT_NEW_EMPENHO.open({ contrato: contratoNum || "", tipo: tipo || "empenho" });
      } else {
        toast("Modal de Solicitação de Empenho indisponível.");
      }
    },
    openCreditInFinanceiro(indicador) {
      hs.subtab = "financeiro";
      hs.finLens = "creditos";
      hs.lotMode = "todos";
      hs.q = String(indicador || "");
      hs.expandedIl = String(indicador || "");
      hs.mobileLevel = "section";
      rerender();
    },
    openContratoFromContext(num, label = "Financeiro") {
      hs.returnToContext = {
        label,
        subtab: hs.subtab,
        finLens: hs.finLens,
        empFilter: hs.empFilter,
        sigFilter: hs.sigFilter,
        liqStage: hs.liqStage,
        liqOnly15d: hs.liqOnly15d,
        lotMode: hs.lotMode,
        q: hs.q,
      };
      hs.subtab = "contratos";
      hs.cttView = "lista";
      hs.cttFilter = "all";
      hs.cttTipo = "all";
      hs.cttTipoOpen = false;
      hs.q = "";
      hs.expandedCtt = num;
      hs.mobileDetailOpen = true;
      hs.mobileLevel = "section";
      const selected = (hs.contratos || []).find((x) => String(x.numero_contrato) === String(num));
      if (selected) requestContratoRaw(selected);
      if (host().switchTab) host().switchTab("siloms_hub", { preserveSublevel: true });
      rerender();
    },
    returnToPrevContext() {
      const ctx = hs.returnToContext;
      hs.returnToContext = null;
      if (!ctx) {
        hs.subtab = "financeiro";
        rerender();
        return;
      }
      hs.subtab = ctx.subtab || "financeiro";
      hs.finLens = ctx.finLens || hs.finLens;
      hs.empFilter = ctx.empFilter || hs.empFilter;
      hs.sigFilter = ctx.sigFilter || hs.sigFilter;
      hs.liqStage = ctx.liqStage || hs.liqStage;
      hs.liqOnly15d = Boolean(ctx.liqOnly15d);
      hs.lotMode = ctx.lotMode || hs.lotMode;
      hs.q = ctx.q || "";
      hs.mobileDetailOpen = false;
      hs.mobileLevel = "section";
      rerender();
    },
    getSubtabState() {
      return { subtab: hs.subtab, finLens: hs.finLens, sigFilter: hs.sigFilter, liqOnly15d: hs.liqOnly15d, dossieSections: { ...hs.dossieSections } };
    },
    getContrato360,
    getEmpenhoPipeline: getEmpenhoPipelineRows,
    findCompatibleCreditsForContrato,
    findCompatibleContratosForIl,
    resolveContratoForEmpenho,
    getDiligenciaAtivaForContrato,
    renderDiligenciasComposeBoxHTML,
    renderDiligenciasHistoryHTML,
    openMobileSection(subtab, opts = {}) {
      applySubtabRoute(subtab || "contratos", opts);
      hs.mobileLevel = "section";
      hs.mobileDetailOpen = false;
      hs.mobileSearchCollapsed = false;
      hs.returnToContext = null;
      hs.q = "";
      if (opts.cttView !== undefined) hs.cttView = opts.cttView;
      if (opts.cttFilter !== undefined) hs.cttFilter = opts.cttFilter;
      if (opts.empFilter !== undefined) hs.empFilter = opts.empFilter;
      if (opts.dilFilter !== undefined) hs.dilFilter = opts.dilFilter;
      if (opts.liqStage !== undefined) hs.liqStage = opts.liqStage;
      if (opts.lotMode !== undefined) hs.lotMode = opts.lotMode;
      if (opts.finLens !== undefined) hs.finLens = opts.finLens;
      rerender();
    },
    backToMobileHome() {
      hs.mobileLevel = "home";
      hs.mobileDetailOpen = false;
      hs.mobileSearchCollapsed = false;
      hs.q = "";
      rerender();
    },
    onMobileSectionScroll(el) {
      if (!isMobileSilomsViewport() || !el) return;
      const top = el.scrollTop || 0;
      const next = hs.mobileSearchCollapsed ? top > 28 : top > 64;
      if (next !== hs.mobileSearchCollapsed) {
        hs.mobileSearchCollapsed = next;
        const wrap = document.querySelector("#siloms-hub-root .sh-apple-wrap");
        if (wrap) wrap.classList.toggle("is-search-collapsed", next);
      }
    },
    setQuery(v, searchId, immediate = false) {
      hs.q = v;
      const isImm = immediate === true || !String(v || "").trim();
      if (window.SCONT_MOTION && typeof window.SCONT_MOTION.scheduleSearch === "function") {
        window.SCONT_MOTION.scheduleSearch(searchId || `hub-${hs.subtab}`, updateResultsOnly, {
          delay: 300,
          immediate: isImm,
        });
      } else {
        updateResultsOnly();
      }
    },
    setCttView(v) { hs.cttView = v; hs.cttTipoOpen = false; rerender(); },
    setCttFilter(f) { hs.cttFilter = f; hs.cttView = "lista"; hs.cttTipoOpen = false; rerender(); },
    setCttTipo(t) {
      hs.cttTipo = t || "all";
      hs.cttTipoOpen = false;
      const menu = document.getElementById("sh-ctt-tipo-menu");
      const btn = document.getElementById("sh-ctt-tipo-btn");
      if (btn) btn.setAttribute("aria-expanded", "false");
      if (menu && window.ScontMotion && typeof window.ScontMotion.menuClose === "function") {
        window.ScontMotion.menuClose(menu, btn);
      }
      rerender();
    },
    toggleCttTipoMenu(e) {
      if (e) e.stopPropagation();
      const menu = document.getElementById("sh-ctt-tipo-menu");
      const btn = document.getElementById("sh-ctt-tipo-btn");
      if (!menu || !btn) {
        hs.cttTipoOpen = !hs.cttTipoOpen;
        rerender();
        return;
      }
      const next = !menu.classList.contains("open");
      if (next) window.SCONT_OVERLAYS?.closeAllExcept("ctt_tipo_dd");
      hs.cttTipoOpen = next;
      btn.setAttribute("aria-expanded", next ? "true" : "false");
      if (next) {
        if (window.ScontMotion && typeof window.ScontMotion.menuOpen === "function") {
          window.ScontMotion.menuOpen(menu, btn);
        } else {
          menu.classList.add("open");
        }
      } else if (window.ScontMotion && typeof window.ScontMotion.menuClose === "function") {
        window.ScontMotion.menuClose(menu, btn);
      } else {
        menu.classList.remove("open");
      }
    },
    closeCttTipoMenu() {
      if (!hs.cttTipoOpen) return;
      hs.cttTipoOpen = false;
      const menu = document.getElementById("sh-ctt-tipo-menu");
      const btn = document.getElementById("sh-ctt-tipo-btn");
      if (btn) btn.setAttribute("aria-expanded", "false");
      if (menu) {
        if (window.ScontMotion && typeof window.ScontMotion.menuClose === "function") {
          window.ScontMotion.menuClose(menu, btn);
        } else {
          menu.classList.remove("open");
        }
      }
    },
    setPersonQuery(v, immediate = false) {
      hs.personQuery = v;
      const isImm = immediate === true || !String(v || "").trim();
      if (window.SCONT_MOTION && typeof window.SCONT_MOTION.scheduleSearch === "function") {
        window.SCONT_MOTION.scheduleSearch("hub-pessoas", updateResultsOnly, {
          delay: 300,
          immediate: isImm,
        });
      } else {
        updateResultsOnly();
      }
    },
    getContratos() { return hs.contratos || []; },
    getEmpenhos() { return hs.empenhos || []; },
    getLotacao() { return hs.lotacao || []; },
    getComissoes(numContrato) {
      if (numContrato === undefined || numContrato === null) return hs.comissoesByContrato || {};
      return (hs.comissoesByContrato && hs.comissoesByContrato[numContrato]) || [];
    },
    toggleLotShowZero() { hs.lotShowZero = !hs.lotShowZero; rerender(); },
    selectPerson(key) {
      const next = hs.selectedPerson === key ? "" : key;
      const expanding = Boolean(next);
      hs.selectedPerson = next;
      const slot = document.getElementById("sh-people-results-slot");
      if (!slot) { rerender(); return; }
      const gridEl = slot.querySelector('.sh-people-grid');
      const cardEl = gridEl
        ? Array.from(gridEl.querySelectorAll('.sh-person-card')).find((el) => el.dataset.personKey === key)
        : null;

      if (!gridEl || !cardEl || !window.ScontMotion || typeof window.ScontMotion.flipAccordion !== "function") {
        slot.innerHTML = renderConsultaPessoasResultsHTML();
        return;
      }

      const people = buildPeopleIndex();
      window.ScontMotion.flipAccordion({
        gridEl,
        cardEl,
        expanding,
        mutate() {
          gridEl.querySelectorAll(".sh-person-card").forEach((el) => {
            const k = el.dataset.personKey;
            const isExp = k === hs.selectedPerson;
            el.classList.toggle("active", isExp);
            el.classList.toggle("expanded", isExp);
            el.classList.toggle("is-expanded", isExp);
            el.setAttribute("aria-expanded", isExp ? "true" : "false");
            const pObj = people.find((x) => x.key === k);
            const chips = el.querySelector(".sh-person-trigger .sh-chips");
            if (chips) chips.style.display = isExp ? "none" : "";
            const detSlot = el.querySelector(".mo-card-detail-slot");
            if (detSlot) detSlot.innerHTML = isExp && pObj ? renderPersonCardDetailHTML(pObj) : "";
          });
        },
      });
    },
    lookupPersonByName(name) {
      hs.subtab = "contratos";
      hs.cttView = "pessoas";
      hs.personQuery = String(name || "").replace(/\bSARAM\s*\d+/gi, "").trim();
      hs.selectedPerson = "";
      rerender();
    },
    setEmpYear(y) { hs.empYear = y; hs.empYearManual = true; rerender(); },
    setEmpFilter(f) { hs.empFilter = f; rerender(); },
    _fiscalEmailHelpers: {
      buildDiligenciaEmail,
      computeRadarDiligencias,
      computeDaysFromDate,
      verbalizeDateDiff,
      formatFiscalTitleCase,
      formatCompanyClean,
      buildFiscalGreeting,
      addBusinessDaysLocal,
    },
    _contratosHelpers: {
      CONTRACT_TYPES_CCO,
      isLegacyPlanilhaContrato,
      getContratoTipo,
      getEmpresaDisplay,
      filterContratosList,
      getContractVigenciaInfo,
      evaluateContractClosureStage,
      renderContratoClosureHTML,
      setStateForTest(patch) {
        if (patch && typeof patch === "object") {
          Object.assign(hs, patch);
          rerender();
        }
      },
      renderContratosTab,
      renderContratosListHTML,
    },
    _empenhosHelpers: {
      normSilomsCode,
      extractEmpSilomsCode,
      formatCpfCnpj,
      extractEmpenhoExercicio,
      getEmpenhosExercicios,
      getActiveEmpenhoExercicio,
      buildEmpenhoComposition,
      buildEmpenhoFornecedorIndex,
      resolveEmpenhoFornecedor,
      resolveEmpenhoPI,
      isSolicitacaoPendenteSemNe,
      buildRecentEmpenhoMovements,
      normCompact,
      setStateForTest(patch) {
        if (patch && typeof patch === "object") {
          Object.assign(hs, patch);
          rerender();
        }
      },
      renderEmpenhosTab,
    },
    setLiqStage(s) { hs.liqStage = s; hs.liqOnly15d = false; rerender(); },
    setLotMode(m) { hs.lotMode = normalizeLotMode(m); rerender(); },
    setDilFilter(f) {
      hs.dilFilter = f;
      if (window.SCONT_EVENTOS?.setFilter) {
        if (f === "pendentes" || f === "historico") {
          hs.dilSubFilter = f;
          window.SCONT_EVENTOS.setFilter("diligencias");
        } else {
          window.SCONT_EVENTOS.setFilter("radar");
        }
      }
      rerender();
    },
    toggleMobileCompactFilters() {
      const mutate = () => {
        hs.mobileFiltersExpanded = !hs.mobileFiltersExpanded;
        rerender();
      };
      if (window.ScontMotion?.resize && document.querySelector(".sh-master-head")) {
        window.ScontMotion.resize(".sh-master-head", mutate, { duration: 280, fade: "#hs-ctt-mobile-collapsible" });
      } else {
        mutate();
      }
    },
    openLinkedEntity(sys, refId) {
      if (!refId) return;
      if (sys === "siloms" && typeof window.openDetailSheet === "function") {
        window.openDetailSheet(refId);
        return;
      }
      if (sys === "sigadaer" && window.SCONT_SIGADAER_HUB && typeof window.SCONT_SIGADAER_HUB.openDoc === "function") {
        window.SCONT_SIGADAER_HUB.openDoc(refId);
        return;
      }
      if (sys === "zimbra" && window.SCONT_ZIMBRA_HUB && typeof window.SCONT_ZIMBRA_HUB.openMessage === "function") {
        window.SCONT_ZIMBRA_HUB.openMessage(refId);
        return;
      }
      if (sys === "contrato") {
        this.openContrato(refId);
      }
    },
    async confirmEntityLink(linkId) {
      if (!linkId || !sb() || !hs.entityLinksAvailable) return;
      try {
        const { error } = await sb()
          .from("hub_entity_links")
          .update({ link_mode: "manual", confidence: 1.0 })
          .eq("id", linkId);
        if (error) throw error;
        hs.entityLinks = (hs.entityLinks || []).map((row) =>
          String(row.id) === String(linkId) ? { ...row, link_mode: "manual", confidence: 1.0 } : row
        );
        toast("Vínculo confirmado.");
        rerender();
      } catch (err) {
        toast("Não foi possível confirmar o vínculo agora.");
      }
    },
    toggleCtt(num) {
      const compact = typeof window !== "undefined" && window.innerWidth < 1024;
      if (hs.expandedCtt === num && (!compact || hs.mobileDetailOpen)) return;
      if (compact && !hs.mobileDetailOpen) {
        const listEl = document.getElementById("sh-results-slot");
        if (listEl) hs.mobileListScroll = listEl.scrollTop;
      }
      hs.expandedCtt = num;
      hs.mobileDetailOpen = true;
      hs.editingMetaCtt = "";
      const selected = (hs.contratos || []).find((x) => String(x.numero_contrato) === String(num));
      if (selected) requestContratoRaw(selected);
      rerender();
    },
    closeMobileDetail() {
      hs.mobileDetailOpen = false;
      rerender();
      requestAnimationFrame(() => {
        const listEl = document.getElementById("sh-results-slot");
        if (listEl && hs.mobileListScroll > 0) listEl.scrollTop = hs.mobileListScroll;
      });
    },
    toggleIl(ind) {
      if (!isMobileSilomsViewport()) {
        hs.expandedIl = ind;
        rerender();
        return;
      }
      const next = hs.expandedIl === ind ? "" : ind;
      const expanding = Boolean(next);
      hs.expandedIl = next;

      const gridEl = document.querySelector('#siloms-hub-root [data-mo-grid="lotacao"]');
      const cardEl = gridEl
        ? Array.from(gridEl.querySelectorAll(".sh-il-card")).find((el) => el.dataset.il === ind)
        : null;

      if (!gridEl || !cardEl || !window.SCONT_MOTION) {
        rerender();
        return;
      }

      window.SCONT_MOTION.flipAccordion({
        gridEl,
        cardEl,
        expanding,
        mutate: () => {
          gridEl.querySelectorAll(".sh-il-card.is-expanded").forEach((other) => {
            if (other === cardEl && expanding) return;
            other.classList.remove("expanded", "is-expanded");
            other.setAttribute("aria-expanded", "false");
            const slot = other.querySelector(".mo-card-detail-slot");
            if (slot) slot.innerHTML = "";
          });
          if (expanding) {
            const il = hs.lotacao.find((x) => x.indicador === ind);
            const isOmit = (hs.config.ils_omitidos || []).map((x) => x.toUpperCase()).includes(String(ind).toUpperCase());
            cardEl.classList.add("expanded", "is-expanded");
            cardEl.setAttribute("aria-expanded", "true");
            const slot = cardEl.querySelector(".mo-card-detail-slot");
            if (slot && il) slot.innerHTML = renderIlDetail(il, isOmit);
          }
        },
      });
    },
    toggleEmp(empKey) {
      if (!isMobileSilomsViewport()) {
        hs.expandedEmp = empKey;
        rerender();
        return;
      }
      const next = hs.expandedEmp === empKey ? "" : empKey;
      const expanding = Boolean(next);
      hs.expandedEmp = next;

      const gridEl = document.querySelector('#siloms-hub-root [data-mo-grid="empenhos"]');
      const cardEl = gridEl
        ? Array.from(gridEl.querySelectorAll(".sh-emp-card")).find((el) => el.dataset.empKey === empKey)
        : null;

      if (!gridEl || !cardEl || !window.SCONT_MOTION) {
        rerender();
        return;
      }

      const fornIndex = buildEmpenhoFornecedorIndex();
      const lotMap = buildLotacaoByIndicadorMap();
      const piByNe = buildEmpenhoPiByNeMap(hs.empenhos, lotMap);
      window.SCONT_MOTION.flipAccordion({
        gridEl,
        cardEl,
        expanding,
        mutate: () => {
          gridEl.querySelectorAll(".sh-emp-card.is-expanded").forEach((other) => {
            if (other === cardEl && expanding) return;
            other.classList.remove("expanded", "is-expanded");
            other.setAttribute("aria-expanded", "false");
            const slot = other.querySelector(".mo-card-detail-slot");
            if (slot) slot.innerHTML = "";
          });
          if (expanding) {
            const emp = hs.empenhos.find((x, idx) => String(x.ne || x.identificador || `emp-${idx}`) === empKey);
            cardEl.classList.add("expanded", "is-expanded");
            cardEl.setAttribute("aria-expanded", "true");
            const slot = cardEl.querySelector(".mo-card-detail-slot");
            if (slot && emp) {
              slot.innerHTML = renderEmpenhoDetail(emp, resolveEmpenhoFornecedor(emp, fornIndex), resolveEmpenhoPI(emp, lotMap, piByNe));
            }
          }
        },
      });
    },
    toggleLiq(liqKey) {
      if (!isMobileSilomsViewport()) {
        hs.expandedLiq = liqKey;
        rerender();
        return;
      }
      const next = hs.expandedLiq === liqKey ? "" : liqKey;
      const expanding = Boolean(next);
      hs.expandedLiq = next;

      const gridEl = document.querySelector('#siloms-hub-root [data-mo-grid="liquidacao"]');
      const cardEl = gridEl
        ? Array.from(gridEl.querySelectorAll(".sh-liq-card")).find((el) => el.dataset.liqKey === liqKey)
        : null;

      if (!gridEl || !cardEl || !window.SCONT_MOTION) {
        rerender();
        return;
      }

      window.SCONT_MOTION.flipAccordion({
        gridEl,
        cardEl,
        expanding,
        mutate: () => {
          gridEl.querySelectorAll(".sh-liq-card.is-expanded").forEach((other) => {
            if (other === cardEl && expanding) return;
            other.classList.remove("expanded", "is-expanded");
            other.setAttribute("aria-expanded", "false");
            const slot = other.querySelector(".mo-card-detail-slot");
            if (slot) slot.innerHTML = "";
          });
          if (expanding) {
            const liq = hs.liquidacao.find((x, idx) => String(x.nr_documento || `liq-${idx}`) === liqKey);
            cardEl.classList.add("expanded", "is-expanded");
            cardEl.setAttribute("aria-expanded", "true");
            const slot = cardEl.querySelector(".mo-card-detail-slot");
            if (slot && liq) slot.innerHTML = renderLiquidacaoDetail(liq, getLiqStageNum(liq));
          }
        },
      });
    },
    toggleOmitIl(ind) {
      const up = String(ind || "").toUpperCase();
      const list = [...(hs.config.ils_omitidos || [])].map((x) => String(x).toUpperCase());
      const idx = list.indexOf(up);
      if (idx >= 0) {
        list.splice(idx, 1);
        saveConfig({ ils_omitidos: list }, `IL ${up} restaurado na relação.`);
      } else {
        list.push(up);
        hs.expandedIl = "";
        saveConfig({ ils_omitidos: list }, `IL ${up} omitido (você pode restaurar em "Omitidos").`);
      }
    },
    toggleEditMeta(num) { hs.editingMetaCtt = hs.editingMetaCtt === num ? "" : num; rerender(); },
    toggleCreateCtt() { hs.creatingCtt = !hs.creatingCtt; rerender(); },
    submitNewCtt(formEl) { createContratoManual(formEl); },
    submitMeta(num, formEl) {
      const fd = new FormData(formEl);
      const fiscAdm = String(fd.get("fiscais_administrativos") || "").split(/\n|;/).map((s) => s.trim()).filter(Boolean);
      const fiscTec = String(fd.get("fiscais_tecnicos") || "").split(/\n|;/).map((s) => s.trim()).filter(Boolean);
      const crit = String(fd.get("criterio_reajuste") || "").trim();
      const vp = String(fd.get("vencimento_proposta") || "").trim();
      const vm = String(fd.get("vencimento_mapa") || "").trim();
      saveContratoMeta(num, {
        fiscal_titular: String(fd.get("fiscal_titular") || "").trim(),
        fiscal_titular_completo: String(fd.get("fiscal_titular_completo") || fd.get("fiscal_titular") || "").trim(),
        fiscal_substituto: String(fd.get("fiscal_substituto") || "").trim(),
        fiscal_substituto_2: String(fd.get("fiscal_substituto_2") || "").trim(),
        portaria: String(fd.get("portaria") || "").trim(),
        lei: String(fd.get("lei") || "").trim(),
        vencimento_proposta: vp,
        vencimento_mapa: vm,
        criterio_reajuste: crit || (vp ? "Proposta" : "Mapa Comparativo"),
        data_reajuste: /mapa/i.test(crit) ? (vm || vp) : (vp || vm),
        abreviacao: String(fd.get("abreviacao") || "").trim(),
        tipo_contrato: String(fd.get("tipo_contrato") || "").trim(),
        email_fiscal: String(fd.get("email_fiscal") || "").trim(),
        fiscais_administrativos: fiscAdm,
        fiscais_tecnicos: fiscTec,
      });
    },
    openComposeDil(key) {
      const al = computeRadarDiligencias().find((x) => x.key === key);
      if (!al) return;
      hs.composingDil = buildDiligenciaEmail(al);
      hs.subtab = "ritos";
      hs.mobileLevel = "section";
      if (window.SCONT_EVENTOS?.setFilter) window.SCONT_EVENTOS.setFilter("radar");
      rerender();
    },
    closeComposeDil() { hs.composingDil = null; rerender(); },
    updateDilDraftField(field, val) {
      if (!hs.composingDil) return;
      hs.composingDil[field] = String(val || "");
    },
    async refineDilEmailWithAi() {
      if (!hs.composingDil || hs.composingDil.aiRefining) return;
      const cfg = window.SCONT_CONFIG || {};
      if (!sb() || !cfg.SUPABASE_URL) {
        toast("API de IA indisponível no momento. Você pode editar o texto livremente.");
        return;
      }
      hs.composingDil.aiRefining = true;
      rerender();
      try {
        const sess = await sb().auth.getSession();
        const token = sess?.data?.session?.access_token;
        if (!token) throw new Error("Sessão indisponível");
        const resp = await fetch(`${cfg.SUPABASE_URL}/functions/v1/cockpit-ai`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`,
            "apikey": cfg.SUPABASE_ANON_KEY || "",
          },
          body: JSON.stringify({
            mode: "stream_despacho",
            context: {
              instrucao: "Refine o e-mail institucional abaixo da Subseção de Contratos da BASM para torná-lo ainda mais natural, humano, cordial e objetivo. Preserve nomes, números, datas e a assinatura 'Subseção de Contratos - BASM'. Não use travessões duplos nem caixa alta excessiva. Retorne apenas o corpo do e-mail.",
              texto_atual: hs.composingDil.corpo,
            },
          }),
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const raw = await resp.text();
        let out = "";
        for (const line of raw.split("\n")) {
          const t = line.trim();
          if (!t.startsWith("data:")) continue;
          const p = t.slice(5).trim();
          if (!p || p === "[DONE]") continue;
          try {
            const obj = JSON.parse(p);
            (obj?.candidates?.[0]?.content?.parts || []).forEach((pt) => { if (pt?.text) out += pt.text; });
          } catch (_) {}
        }
        const refined = out.trim().replace(/--+/g, "-").replace(/—/g, "-");
        if (refined) {
          hs.composingDil.corpo = refined;
          toast("Texto refinado com IA.");
        }
      } catch (_) {
        toast("Não foi possível refinar com IA agora. O texto segue livre para edição.");
      } finally {
        if (hs.composingDil) hs.composingDil.aiRefining = false;
        rerender();
      }
    },
    copyDilEmail() {
      if (!hs.composingDil) return;
      const txt = `Assunto: ${hs.composingDil.assunto}\n\n${hs.composingDil.corpo}`;
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(txt).then(() => toast("Texto do e-mail copiado."));
    },
    openMailtoDil() {
      if (!hs.composingDil) return;
      const d = hs.composingDil;
      const url = `mailto:${encodeURIComponent(d.email_destino || "")}?subject=${encodeURIComponent(d.assunto || "")}&body=${encodeURIComponent(d.corpo || "")}`;
      window.open(url, "_blank");
      this._recordDiligencia(d, "E-mail (cliente local)", "Em acompanhamento");
    },
    async sendAndLogDil(formEl) {
      if (!hs.composingDil) return;
      const fd = new FormData(formEl);
      const d = {
        ...hs.composingDil,
        email_destino: String(fd.get("email_destino") || "").trim(),
        prazo: String(fd.get("prazo") || "").trim(),
        assunto: String(fd.get("assunto") || "").trim(),
        corpo: String(fd.get("corpo") || "").trim(),
      };
      // Se e-mail destino preenchido e agente online, tenta enfileirar via Zimbra também
      let canal = "E-mail registrado no painel";
      if (d.email_destino && window.SCONT_COCKPIT && typeof window.SCONT_COCKPIT.enqueueZimbraDraft === "function") {
        window.SCONT_COCKPIT.enqueueZimbraDraft({ para: d.email_destino, assunto: d.assunto, corpo: d.corpo });
        canal = `Zimbra (${d.email_destino})`;
      }
      await this._recordDiligencia(d, canal, "Em acompanhamento");
    },
    async _recordDiligencia(d, canal, status) {
      const now = new Date();
      const dtBr = now.toLocaleString("pt-BR");
      const entry = {
        id: `hub_${Date.now()}`,
        data_br: dtBr,
        numero_contrato: d.numero_contrato,
        fiscal: d.fiscal,
        tipo_alerta: d.tipo_alerta,
        providencia: d.providencia,
        documento_canal: canal,
        responsavel: host().state?.userProfile?.shortName || "Subseção de Contratos",
        prazo: d.prazo,
        observacoes: d.observacoes,
        status: status || "Em acompanhamento",
        origem: "hub_scont",
      };
      hs.composingDil = null;
      await saveDiligenciasList([entry, ...hs.diligencias], `Diligência registrada para ${d.numero_contrato}.`);
    },
    toggleDilStatus(id) {
      const next = hs.diligencias.map((d) =>
        d.id === id ? { ...d, status: d.status === "Resolvido" ? "Em acompanhamento" : "Resolvido" } : d
      );
      saveDiligenciasList(next, "Status da diligência atualizado.");
    },
    toggleLotConfig() { hs.showLotConfig = !hs.showLotConfig; rerender(); },
    toggleFlowConfig() { hs.showFlowConfig = !hs.showFlowConfig; rerender(); },
    saveFlowConfig() {
      const val = document.getElementById("sh-fluxo-emp-inp")?.value || "";
      hs.showFlowConfig = false;
      saveConfig({ fluxo_empenhos_contratos: val.trim() });
    },
    saveLotConfig() {
      const pis = (document.getElementById("sh-pis-inp")?.value || "").split(/[,;\n]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
      const acoes = (document.getElementById("sh-acoes-inp")?.value || "").split(/[,;\n]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
      const excl = Boolean(document.getElementById("sh-gsau-chk")?.checked);
      hs.showLotConfig = false;
      saveConfig({ pis_contratos: pis, acoes_extras: acoes, excluir_gsau: excl });
    },
    openContrato(num) {
      hs.subtab = "contratos";
      hs.cttView = "lista";
      hs.cttFilter = "all";
      hs.cttTipo = "all";
      hs.cttTipoOpen = false;
      hs.returnToContext = null;
      hs.q = "";
      hs.expandedCtt = num;
      hs.mobileDetailOpen = true;
      hs.mobileLevel = "section";
      const selected = (hs.contratos || []).find((x) => String(x.numero_contrato) === String(num));
      if (selected) requestContratoRaw(selected);
      if (host().switchTab) host().switchTab("siloms_hub", { preserveSublevel: true });
      rerender();
    },
    openDiligencias() {
      hs.subtab = "ritos";
      hs.dilFilter = "radar";
      hs.mobileLevel = "section";
      hs.returnToContext = null;
      if (window.SCONT_EVENTOS?.setFilter) window.SCONT_EVENTOS.setFilter("radar");
      if (host().switchTab) host().switchTab("siloms_hub", { preserveSublevel: true });
      rerender();
    },
    openEmpenhosMovs() {
      hs.subtab = "financeiro";
      hs.finLens = "empenhos";
      hs.empFilter = "movimentacoes";
      hs.mobileDetailOpen = true;
      hs.mobileLevel = "section";
      hs.returnToContext = null;
      if (host().switchTab) host().switchTab("siloms_hub", { preserveSublevel: true });
      rerender();
    },
    resetToHome() {
      hs.mobileLevel = "home";
      hs.mobileDetailOpen = false;
      hs.cttTipoOpen = false;
      hs.q = "";
      if (window.SCONT_EVENTOS && typeof window.SCONT_EVENTOS.resetToHome === "function") {
        window.SCONT_EVENTOS.resetToHome();
      }
      rerender();
    },
  };

  document.addEventListener("click", (e) => {
    if (!hs.cttTipoOpen) return;
    if (!e.target.closest || !e.target.closest("#sh-ctt-tipo-dd")) {
      window.SCONT_SILOMS_HUB.closeCttTipoMenu();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && hs.cttTipoOpen && !window.SCONT_OVERLAYS) {
      window.SCONT_SILOMS_HUB.closeCttTipoMenu();
    }
  });
})();
