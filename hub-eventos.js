/* ============================================================================
 * SCONT HUB — CENTRAL DE ACOMPANHAMENTO DE EVENTOS CONTRATUAIS (ETAPA 4)
 * - 3 Ritos Oficiais completos:
 *   1) Reajuste / Repactuação (Apostilamento — 19 etapas)
 *   2) Prorrogação (Termo Aditivo + Flag MJR / CJU + DOU)
 *   3) Reequilíbrio Econômico-Financeiro (Manifestação Subseção de Contratos +
 *      Despacho Decisório OD + Termo Aditivo + Flag MJR / CJU + DOU)
 * - Persistência real no Supabase (public.contract_event_workflows) + Realtime
 * - Padrão visual Apple Lembretes / Apple Mail + sincronia total com Sininho
 * ========================================================================== */
(function () {
  "use strict";

  const RITO_META = {
    reajuste_repactuacao: {
      key: "reajuste_repactuacao",
      label: "Reajuste / Repactuação (Apostilamento)",
      shortLabel: "Apostilamento",
      instrumento: "Apostila",
      publicacao: "PNCP",
      requiresMjr: false,
      requiresOdDecision: false,
      defaultSubtipos: ["Reajuste", "Repactuação"],
    },
    prorrogacao: {
      key: "prorrogacao",
      label: "Prorrogação (Termo Aditivo)",
      shortLabel: "Prorrogação · TA",
      instrumento: "Termo Aditivo",
      publicacao: "DOU",
      requiresMjr: true,
      requiresOdDecision: false,
      defaultSubtipos: ["Prorrogação"],
    },
    reequilibrio: {
      key: "reequilibrio",
      label: "Reequilíbrio Econômico-Financeiro (Termo Aditivo)",
      shortLabel: "Reequilíbrio · TA",
      instrumento: "Termo Aditivo",
      publicacao: "DOU",
      requiresMjr: true,
      requiresOdDecision: true,
      defaultSubtipos: ["Reequilíbrio Econômico-Financeiro"],
    },
  };

  function buildRitoSteps(tipoRito, opts = {}) {
    const possuiMjr = opts.possui_mjr === true;
    const mk = (id, titulo, extra = {}) => ({
      id,
      titulo,
      concluida: false,
      concluida_em: "",
      responsavel_nome: "",
      prazo: "",
      observacoes: "",
      ...extra,
    });

    if (tipoRito === "reajuste_repactuacao") {
      return [
        mk("gatilho", "Gatilho identificado (aniversário da proposta / solicitação)"),
        mk("oficio_sigadaer", "Confeccionar Ofício no SIGADAER solicitando providências à COMFIS (com prazo definido)"),
        mk("acompanhar_comfis", "Acompanhar resposta da COMFIS (controle de prazo)"),
        mk("receber_docs", "Receber documentação da COMFIS/contratada"),
        mk("analisar_sscont", "Analisar documentação na Subseção de Contratos"),
        mk("inserir_siloms", "Inserir documentação no SILOMS"),
        mk("confeccionar_apostila", "Confeccionar a Apostila"),
        mk("conf_chefe_1", "Encaminhar para conferência do Chefe da Subseção de Contratos"),
        mk("conf_controle_1", "Encaminhar para o Controle (Controle Interno)"),
        mk("assinatura_od", "Assinatura do Coronel / Ordenador de Despesas"),
        mk("atualizar_contratosgov", "Atualizar no Contratos.gov.br"),
        mk("publicar_pncp", "Publicar no PNCP"),
        mk("atualizar_siloms", "Atualizar no SILOMS"),
        mk("emitir_dh_siafi", "Emitir Documento Hábil (DH) no SIAFI"),
        mk("preencher_lv", "Preencher Lista de Verificação (LV)"),
        mk("conf_chefe_2", "Encaminhar novamente para conferência do Chefe da Subseção de Contratos"),
        mk("conf_controle_2", "Encaminhar para o Controle (conferência final)"),
        mk("receber_controle", "Receber processo conferido de volta do Controle"),
        mk("autuacao", "Encaminhar para autuação"),
      ];
    }

    const steps = [
      mk("gatilho", "Gatilho identificado (vigência / solicitação formal)"),
      mk("oficio_sigadaer", "Confeccionar Ofício no SIGADAER solicitando providências à COMFIS (com prazo definido)"),
      mk("acompanhar_comfis", "Acompanhar resposta da COMFIS (controle de prazo)"),
      mk("receber_docs", "Receber documentação da COMFIS/contratada"),
      mk("analisar_sscont", "Analisar documentação na Subseção de Contratos"),
      mk("inserir_siloms", "Inserir documentação no SILOMS"),
    ];

    if (tipoRito === "reequilibrio") {
      steps.push(
        mk("manifestacao_sscont", "Manifestação Técnico-Administrativa da Subseção de Contratos sobre a viabilidade do pedido", { fase: "decisoria" }),
        mk("despacho_decisorio_od", "Despacho Decisório da Ordenadora de Despesas (acatamento ou indeferimento)", { fase: "decisoria" }),
      );
    }

    steps.push(
      mk("confeccionar_ta", "Confeccionar o Termo Aditivo", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("verificar_mjr", "Verificar Manifestação Jurídica Referencial (MJR) e enquadramento jurídico", { pos_decisao_od: tipoRito === "reequilibrio" }),
    );

    if (!possuiMjr) {
      steps.push(
        mk("enviar_cju", "Enviar Termo Aditivo à CJU para análise jurídica (sem MJR)", { condicional_cju: true, pos_decisao_od: tipoRito === "reequilibrio" }),
        mk("retorno_cju", "Acompanhar retorno da CJU e providenciar saneamento", { condicional_cju: true, pos_decisao_od: tipoRito === "reequilibrio" }),
      );
    }

    steps.push(
      mk("conf_chefe_1", "Encaminhar para conferência do Chefe da Subseção de Contratos", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("conf_controle_1", "Encaminhar para o Controle (Controle Interno)", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("assinatura_od", "Assinatura do Coronel / Ordenador de Despesas", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("atualizar_contratosgov", "Atualizar no Contratos.gov.br", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("publicar_dou", "Publicar no DOU (e espelhar no PNCP)", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("atualizar_siloms", "Atualizar no SILOMS", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("emitir_dh_siafi", "Emitir Documento Hábil (DH) no SIAFI", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("preencher_lv", "Preencher Lista de Verificação (LV)", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("conf_chefe_2", "Encaminhar novamente para conferência do Chefe da Subseção de Contratos", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("conf_controle_2", "Encaminhar para o Controle (conferência final)", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("receber_controle", "Receber processo conferido de volta do Controle", { pos_decisao_od: tipoRito === "reequilibrio" }),
      mk("autuacao", "Encaminhar para autuação", { pos_decisao_od: tipoRito === "reequilibrio" }),
    );
    return steps;
  }

  function reconcileRitoSteps(tipoRito, existingSteps, opts = {}) {
    const template = buildRitoSteps(tipoRito, opts);
    const byId = new Map();
    (Array.isArray(existingSteps) ? existingSteps : []).forEach((st) => {
      if (st && st.id) byId.set(st.id, st);
    });
    return template.map((tpl) => {
      const prev = byId.get(tpl.id);
      if (!prev) return tpl;
      return {
        ...tpl,
        concluida: Boolean(prev.concluida),
        concluida_em: prev.concluida_em || "",
        responsavel_nome: prev.responsavel_nome || "",
        prazo: prev.prazo || "",
        observacoes: prev.observacoes || "",
      };
    });
  }

  const ev = {
    loaded: false,
    loading: false,
    events: [],
    filter: "ativos", // ativos | radar | concluidos | todos
    q: "",
    selectedId: "",
    mobileDetailOpen: false,
    creating: false,
    editingStepId: "",
    saving: false,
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
  function toast(msg) {
    if (host().showToast) host().showToast(msg);
  }
  function activeUserName() {
    const p = host().getActiveProfile ? host().getActiveProfile() : null;
    if (p && (p.name || p.shortName)) return p.name || p.shortName;
    return "Subseção de Contratos";
  }
  function nowBrShort() {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${dd}/${mm}/${yyyy} ${hh}:${mi}`;
  }
  function isMobileViewport() {
    return typeof window !== "undefined" && window.innerWidth < 1024;
  }

  function rerenderHost() {
    if (window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.rerender === "function") {
      window.SCONT_SILOMS_HUB.rerender();
    }
    if (window.SCONT_NOTIF && typeof window.SCONT_NOTIF.refresh === "function") {
      window.SCONT_NOTIF.refresh();
    }
    if (host().ui?.tab === "overview" && typeof host().renderAll === "function") {
      host().renderAll();
    }
  }

  async function loadAll(force = false) {
    if (!sb() || ev.loading) return;
    if (ev.loaded && !force) return;
    ev.loading = true;
    try {
      const res = await sb()
        .from("contract_event_workflows")
        .select("*")
        .order("updated_at", { ascending: false })
        .limit(300);
      if (!res.error && Array.isArray(res.data)) {
        ev.events = res.data.map((row) => ({
          ...row,
          etapas: reconcileRitoSteps(row.tipo_rito, row.etapas, { possui_mjr: row.possui_mjr }),
        }));
      }
      ev.loaded = true;
      if (!window.__SCONT_HYDRATING) rerenderHost();
    } catch (err) {
      console.warn("hub-eventos loadAll:", err);
    } finally {
      ev.loading = false;
    }
  }

  function subscribe() {
    if (ev.channel || !sb()) return;
    ev.channel = sb()
      .channel("contract-event-workflows-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "contract_event_workflows" }, () => loadAll(true));
    window.scontWatch(ev,"channel",subscribe,{},() => loadAll(true));
  }

  function getRadarAlertsRaw() {
    return window.SCONT_SILOMS_HUB?._fiscalEmailHelpers?.computeRadarDiligencias?.() || [];
  }

  function findEventForAlertKey(alertKey) {
    if (!alertKey) return null;
    return ev.events.find((x) => x.origem_alerta_key === alertKey && x.status !== "cancelado") || null;
  }

  function getUnstartedRadarAlerts() {
    return getRadarAlertsRaw().filter((al) => !findEventForAlertKey(al.key));
  }

  function computeEventProgress(row) {
    const steps = Array.isArray(row?.etapas) ? row.etapas : [];
    const total = steps.length;
    const done = steps.filter((s) => s.concluida).length;
    const nextStep = steps.find((s) => !s.concluida) || null;
    const pct = total ? Math.round((done / total) * 100) : 0;
    return { done, total, pct, nextStep };
  }

  function inferRitoFromAlert(al) {
    const t = norm(`${al?.tipo_alerta || ""} ${al?.cenario || ""} ${al?.resumo || ""}`);
    if (t.includes("reequil")) return { tipo_rito: "reequilibrio", subtipo: "Reequilíbrio Econômico-Financeiro" };
    if (t.includes("repact")) return { tipo_rito: "reajuste_repactuacao", subtipo: "Repactuação" };
    if (t.includes("reajust")) return { tipo_rito: "reajuste_repactuacao", subtipo: "Reajuste" };
    return { tipo_rito: "prorrogacao", subtipo: "Prorrogação" };
  }

  async function createWorkflowRow(payload) {
    const tipoRito = RITO_META[payload.tipo_rito] ? payload.tipo_rito : "reajuste_repactuacao";
    const meta = RITO_META[tipoRito];
    const subtipo = String(payload.subtipo || meta.defaultSubtipos[0] || meta.shortLabel).trim();
    const numCtt = String(payload.numero_contrato || "").trim().toUpperCase();
    if (!numCtt) {
      toast("Selecione ou informe o número do contrato.");
      return null;
    }
    const steps = buildRitoSteps(tipoRito, { possui_mjr: payload.possui_mjr === true });
    if (steps[0]) {
      steps[0].concluida = true;
      steps[0].concluida_em = nowBrShort();
      steps[0].responsavel_nome = activeUserName();
      if (payload.observacoes) steps[0].observacoes = String(payload.observacoes).trim();
    }

    const rowData = {
      numero_contrato: numCtt,
      tipo_rito: tipoRito,
      subtipo,
      titulo: String(payload.titulo || `${subtipo} · Contrato ${numCtt}`).trim(),
      status: "ativo",
      possui_mjr: meta.requiresMjr ? (payload.possui_mjr === true ? true : (payload.possui_mjr === false ? false : null)) : null,
      numero_mjr: String(payload.numero_mjr || "").trim(),
      decisao_od: "pendente",
      decisao_od_observacao: "",
      sigad_oficio: String(payload.sigad_oficio || "").trim(),
      siloms_doc_id: String(payload.siloms_doc_id || "").trim(),
      responsavel_nome: String(payload.responsavel_nome || activeUserName()).trim(),
      origem_alerta_key: String(payload.origem_alerta_key || "").trim(),
      data_gatilho: String(payload.data_gatilho || nowBrShort().slice(0, 10)).trim(),
      etapas: steps,
      observacoes: String(payload.observacoes || "").trim(),
    };

    if (!sb()) {
      const localRow = { id: `local-${Date.now()}`, ...rowData, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      ev.events = [localRow, ...ev.events];
      ev.selectedId = localRow.id;
      ev.creating = false;
      ev.mobileDetailOpen = true;
      rerenderHost();
      return localRow;
    }

    ev.saving = true;
    try {
      const { data, error } = await sb()
        .from("contract_event_workflows")
        .insert(rowData)
        .select("*")
        .single();
      if (error) throw error;
      const inserted = { ...data, etapas: reconcileRitoSteps(data.tipo_rito, data.etapas, { possui_mjr: data.possui_mjr }) };
      ev.events = [inserted, ...ev.events.filter((x) => x.id !== inserted.id)];
      ev.selectedId = inserted.id;
      ev.creating = false;
      ev.mobileDetailOpen = true;
      toast(`Acompanhamento iniciado: ${subtipo} (${numCtt}).`);
      rerenderHost();
      return inserted;
    } catch (err) {
      toast("Erro ao criar evento contratual: " + (err.message || err));
      return null;
    } finally {
      ev.saving = false;
    }
  }

  async function patchWorkflowRow(id, patch, okMsg = "") {
    const idx = ev.events.findIndex((x) => x.id === id);
    if (idx < 0) return null;
    const prev = ev.events[idx];
    const next = { ...prev, ...patch, updated_at: new Date().toISOString() };
    ev.events[idx] = next;
    rerenderHost();

    if (!sb() || String(id).startsWith("local-")) {
      if (okMsg) toast(okMsg);
      return next;
    }
    try {
      const dbPatch = { ...patch };
      delete dbPatch.id;
      delete dbPatch.created_at;
      const { data, error } = await sb()
        .from("contract_event_workflows")
        .update(dbPatch)
        .eq("id", id)
        .select("*")
        .single();
      if (error) throw error;
      ev.events[idx] = { ...data, etapas: reconcileRitoSteps(data.tipo_rito, data.etapas, { possui_mjr: data.possui_mjr }) };
      if (okMsg) toast(okMsg);
      rerenderHost();
      return ev.events[idx];
    } catch (err) {
      ev.events[idx] = prev;
      rerenderHost();
      toast("Erro ao salvar alteração: " + (err.message || err));
      return null;
    }
  }

  async function startFromRadarAlert(alertKey) {
    const existing = findEventForAlertKey(alertKey);
    if (existing) {
      ev.selectedId = existing.id;
      ev.filter = existing.status === "ativo" ? "ativos" : "todos";
      ev.mobileDetailOpen = true;
      rerenderHost();
      return existing;
    }
    const al = getRadarAlertsRaw().find((a) => a.key === alertKey);
    if (!al) {
      toast("Alerta contratual não localizado.");
      return null;
    }
    const { tipo_rito, subtipo } = inferRitoFromAlert(al);
    const created = await createWorkflowRow({
      numero_contrato: al.numero_contrato,
      tipo_rito,
      subtipo,
      titulo: `${subtipo} · Contrato ${al.numero_contrato}`,
      origem_alerta_key: al.key,
      data_gatilho: al.data_evento || "",
      observacoes: al.resumo || "",
      responsavel_nome: activeUserName(),
    });
    if (created) ev.filter = "ativos";
    return created;
  }

  async function toggleStep(eventId, stepId) {
    const row = ev.events.find((x) => x.id === eventId);
    if (!row) return;
    const isBlockedByOd = row.tipo_rito === "reequilibrio" && row.decisao_od === "indeferido";
    const steps = (row.etapas || []).map((st) => {
      if (st.id !== stepId) return st;
      if (isBlockedByOd && st.pos_decisao_od && !st.concluida) {
        toast("Fluxo encerrado por indeferimento da Ordenadora de Despesas.");
        return st;
      }
      const nextDone = !st.concluida;
      return {
        ...st,
        concluida: nextDone,
        concluida_em: nextDone ? nowBrShort() : "",
        responsavel_nome: nextDone ? (st.responsavel_nome || activeUserName()) : st.responsavel_nome,
      };
    });
    const allDone = steps.length > 0 && steps.every((s) => s.concluida);
    const nextStatus = row.decisao_od === "indeferido" ? "indeferido" : (allDone ? "concluido" : "ativo");
    await patchWorkflowRow(eventId, { etapas: steps, status: nextStatus });
  }

  async function saveStepDetails(eventId, stepId, formEl) {
    const row = ev.events.find((x) => x.id === eventId);
    if (!row) return;
    const fd = new FormData(formEl);
    const steps = (row.etapas || []).map((st) => {
      if (st.id !== stepId) return st;
      return {
        ...st,
        responsavel_nome: String(fd.get("responsavel_nome") || "").trim(),
        prazo: String(fd.get("prazo") || "").trim(),
        observacoes: String(fd.get("observacoes") || "").trim(),
      };
    });
    ev.editingStepId = "";
    await patchWorkflowRow(eventId, { etapas: steps }, "Etapa atualizada.");
  }

  async function setMjrStatus(eventId, hasMjr, numeroMjr = null) {
    const row = ev.events.find((x) => x.id === eventId);
    if (!row) return;
    const nextMjrNum = numeroMjr !== null ? String(numeroMjr).trim() : (row.numero_mjr || "");
    const nextSteps = reconcileRitoSteps(row.tipo_rito, row.etapas, { possui_mjr: hasMjr === true });
    // Marca automaticamente a etapa de verificação MJR quando a flag for definida
    const verIdx = nextSteps.findIndex((s) => s.id === "verificar_mjr");
    if (verIdx >= 0 && hasMjr !== null) {
      nextSteps[verIdx] = {
        ...nextSteps[verIdx],
        concluida: true,
        concluida_em: nextSteps[verIdx].concluida_em || nowBrShort(),
        responsavel_nome: nextSteps[verIdx].responsavel_nome || activeUserName(),
        observacoes: hasMjr
          ? (nextMjrNum ? `MJR nº ${nextMjrNum}` : "Possui Manifestação Jurídica Referencial (MJR).")
          : "Sem MJR — envio obrigatório à CJU ativado.",
      };
    }
    await patchWorkflowRow(
      eventId,
      { possui_mjr: hasMjr, numero_mjr: nextMjrNum, etapas: nextSteps },
      hasMjr ? "MJR registrada — envio à CJU dispensado." : "Sem MJR — etapas obrigatórias de envio à CJU ativadas."
    );
  }

  async function setOdDecision(eventId, decision, obs = null) {
    const row = ev.events.find((x) => x.id === eventId);
    if (!row) return;
    const dec = ["pendente", "acatado", "indeferido"].includes(decision) ? decision : "pendente";
    const obsTxt = obs !== null ? String(obs).trim() : (row.decisao_od_observacao || "");
    const nextSteps = (row.etapas || []).map((st) => {
      if (st.id !== "despacho_decisorio_od") return st;
      const done = dec !== "pendente";
      return {
        ...st,
        concluida: done,
        concluida_em: done ? (st.concluida_em || nowBrShort()) : "",
        responsavel_nome: done ? (st.responsavel_nome || activeUserName()) : st.responsavel_nome,
        observacoes: dec === "indeferido"
          ? `Indeferido pela Ordenadora de Despesas${obsTxt ? `: ${obsTxt}` : ""}`
          : (dec === "acatado" ? `Acatado pela Ordenadora de Despesas${obsTxt ? `: ${obsTxt}` : ""}` : obsTxt),
      };
    });
    const nextStatus = dec === "indeferido" ? "indeferido" : (nextSteps.every((s) => s.concluida) ? "concluido" : "ativo");
    await patchWorkflowRow(
      eventId,
      { decisao_od: dec, decisao_od_observacao: obsTxt, status: nextStatus, etapas: nextSteps },
      dec === "indeferido"
        ? "Reequilíbrio encerrado por indeferimento da Ordenadora de Despesas."
        : (dec === "acatado" ? "Despacho Decisório acatado — confecção do Termo Aditivo liberada." : "Decisão da OD reaberta como pendente.")
    );
  }

  async function saveEventLinks(eventId, formEl) {
    const fd = new FormData(formEl);
    await patchWorkflowRow(
      eventId,
      {
        responsavel_nome: String(fd.get("responsavel_nome") || "").trim(),
        sigad_oficio: String(fd.get("sigad_oficio") || "").trim(),
        siloms_doc_id: String(fd.get("siloms_doc_id") || "").trim(),
        numero_mjr: String(fd.get("numero_mjr") || "").trim(),
        observacoes: String(fd.get("observacoes") || "").trim(),
      },
      "Vínculos e dados do acompanhamento salvos."
    );
  }

  function statusBadgeMeta(status) {
    if (status === "concluido") return { label: "Concluído", cls: "ok" };
    if (status === "indeferido") return { label: "Indeferido (OD)", cls: "err" };
    if (status === "cancelado") return { label: "Cancelado", cls: "muted" };
    return { label: "Em andamento", cls: "info" };
  }

  function renderCreateModalInlineHTML() {
    const contratos = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    const team = host().state?.team || [];
    return `
      <div class="glass-card ev-create-card">
        <div class="sh-box-head">
          <span>Novo Acompanhamento de Evento Contratual</span>
          <button type="button" class="ck-btn quiet" style="height:26px;font-size:11.5px;" onclick="window.SCONT_EVENTOS.toggleCreate(false)">Fechar</button>
        </div>
        <form class="ev-create-form" onsubmit="event.preventDefault(); window.SCONT_EVENTOS.submitCreate(this)">
          <label class="ev-field">
            <span>Contrato</span>
            <select name="numero_contrato" class="ck-input" required>
              <option value="">Selecione o contrato…</option>
              ${contratos.map((c) => `<option value="${esc(c.numero_contrato)}">${esc(c.numero_contrato)} — ${esc((c.fornecedor || "").slice(0, 48))}</option>`).join("")}
            </select>
          </label>
          <label class="ev-field">
            <span>Rito Oficial</span>
            <select name="tipo_rito" class="ck-input" onchange="window.SCONT_EVENTOS.onCreateRitoChange(this)">
              <option value="reajuste_repactuacao">Reajuste / Repactuação (Apostilamento · 19 etapas)</option>
              <option value="prorrogacao">Prorrogação (Termo Aditivo · MJR/CJU + DOU)</option>
              <option value="reequilibrio">Reequilíbrio Econômico-Financeiro (Manifestação + OD + TA)</option>
            </select>
          </label>
          <label class="ev-field">
            <span>Tipo do evento</span>
            <select name="subtipo" id="ev-create-subtipo" class="ck-input">
              <option value="Reajuste">Reajuste</option>
              <option value="Repactuação">Repactuação</option>
              <option value="Prorrogação">Prorrogação</option>
              <option value="Reequilíbrio Econômico-Financeiro">Reequilíbrio Econômico-Financeiro</option>
            </select>
          </label>
          <label class="ev-field">
            <span>Responsável na Subseção</span>
            <input name="responsavel_nome" class="ck-input" list="ev-team-list" value="${esc(activeUserName())}" placeholder="Militar responsável" />
            <datalist id="ev-team-list">
              ${team.map((m) => `<option value="${esc(m.name || m.shortName)}"></option>`).join("")}
            </datalist>
          </label>
          <label class="ev-field">
            <span>Ofício SIGAD (opcional)</span>
            <input name="sigad_oficio" class="ck-input" placeholder="Ex.: 269263 ou 40/SLC" />
          </label>
          <label class="ev-field">
            <span>Subprocesso SILOMS (opcional)</span>
            <input name="siloms_doc_id" class="ck-input" placeholder="Ex.: 123456" />
          </label>
          <label class="ev-field ev-field-full">
            <span>Observações iniciais / gatilho</span>
            <input name="observacoes" class="ck-input" placeholder="Ex.: Aniversário da proposta em DD/MM/AAAA ou pedido da contratada" />
          </label>
          <div class="ev-form-actions ev-field-full">
            <button type="button" class="ck-btn" onclick="window.SCONT_EVENTOS.toggleCreate(false)">Cancelar</button>
            <button type="submit" class="ck-btn primary">Iniciar Rito Completo</button>
          </div>
        </form>
      </div>
    `;
  }

  function renderEventDetailPaneHTML(row) {
    if (!row) {
      return `
        <div class="ev-detail-empty">
          <div class="ev-empty-ico">${window.SCONT_ICONS ? window.SCONT_ICONS.icon("clipboard-list", { size: 28 }) : ""}</div>
          <strong>Selecione um evento contratual</strong>
          <span>Escolha um acompanhamento na lista ou inicie um novo rito oficial de Reajuste, Repactuação, Prorrogação ou Reequilíbrio.</span>
        </div>
      `;
    }

    const rito = RITO_META[row.tipo_rito] || RITO_META.reajuste_repactuacao;
    const prog = computeEventProgress(row);
    const stMeta = statusBadgeMeta(row.status);
    const isBlockedByOd = row.tipo_rito === "reequilibrio" && row.decisao_od === "indeferido";
    const steps = Array.isArray(row.etapas) ? row.etapas : [];

    return `
      <div class="ev-detail-wrap">
        ${isMobileViewport() ? `
          <div class="ck-subview-bar">
            <button type="button" class="ck-subview-back" onclick="window.SCONT_EVENTOS.closeMobileDetail()">‹ Eventos</button>
            <span class="sh-pill ${stMeta.cls}">${esc(stMeta.label)}</span>
          </div>` : ""}

        <header class="ev-detail-head">
          <div class="ev-detail-top">
            <div>
              <div class="ev-detail-sub">${esc(rito.label)}</div>
              <h2 class="ev-detail-title">${esc(row.subtipo || rito.shortLabel)} · Contrato ${esc(row.numero_contrato)}</h2>
            </div>
            <span class="sh-pill ${stMeta.cls}">${esc(stMeta.label)}</span>
          </div>

          <div class="ev-progress-wrap">
            <div class="ev-progress-meta">
              <strong class="tabular">${prog.done} de ${prog.total} etapas concluídas (${prog.pct}%)</strong>
              ${prog.nextStep && !isBlockedByOd ? `<span>Próxima: ${esc(prog.nextStep.titulo)}</span>` : ""}
            </div>
            <div class="sh-bar"><span style="width:${prog.pct}%;"></span></div>
          </div>

          <div class="ev-links-chips">
            <button type="button" class="sh-pill info clickable" onclick="window.SCONT_SILOMS_HUB.openContrato('${esc(row.numero_contrato)}')">Contrato ${esc(row.numero_contrato)} ›</button>
            ${row.sigad_oficio ? `<span class="sh-pill tabular">SIGAD ${esc(row.sigad_oficio)}</span>` : ""}
            ${row.siloms_doc_id ? `<button type="button" class="sh-pill info clickable tabular" onclick="openDetailSheet('${esc(row.siloms_doc_id)}')">SILOMS #${esc(row.siloms_doc_id)} ›</button>` : ""}
            ${row.responsavel_nome ? `<span class="sh-pill">Resp.: ${esc(row.responsavel_nome)}</span>` : ""}
          </div>
        </header>

        ${rito.requiresOdDecision ? `
          <section class="ev-gate-card ${row.decisao_od === "indeferido" ? "err" : (row.decisao_od === "acatado" ? "ok" : "warn")}">
            <div class="ev-gate-head">
              <strong>Despacho Decisório da Ordenadora de Despesas</strong>
              <span class="sh-pill ${row.decisao_od === "indeferido" ? "err" : (row.decisao_od === "acatado" ? "ok" : "warn")}">${row.decisao_od === "acatado" ? "Acatado" : (row.decisao_od === "indeferido" ? "Indeferido" : "Pendente")}</span>
            </div>
            <div class="ev-gate-desc">Obrigatório antes da confecção do Termo Aditivo. Se indeferido, o fluxo é encerrado automaticamente.</div>
            <div class="ev-gate-btns">
              <button type="button" class="ck-btn ${row.decisao_od === "acatado" ? "primary" : ""}" onclick="window.SCONT_EVENTOS.setOdDecision('${esc(row.id)}','acatado')">Acatado (libera TA)</button>
              <button type="button" class="ck-btn ${row.decisao_od === "indeferido" ? "danger" : ""}" onclick="window.SCONT_EVENTOS.setOdDecision('${esc(row.id)}','indeferido')">Indeferido (encerrar)</button>
              ${row.decisao_od !== "pendente" ? `<button type="button" class="ck-btn quiet" onclick="window.SCONT_EVENTOS.setOdDecision('${esc(row.id)}','pendente')">Reabrir</button>` : ""}
            </div>
          </section>` : ""}

        ${rito.requiresMjr && !isBlockedByOd ? `
          <section class="ev-gate-card ${row.possui_mjr === true ? "ok" : (row.possui_mjr === false ? "warn" : "info")}">
            <div class="ev-gate-head">
              <strong>Possui Manifestação Jurídica Referencial (MJR)?</strong>
              <span class="sh-pill ${row.possui_mjr === true ? "ok" : (row.possui_mjr === false ? "warn" : "info")}">
                ${row.possui_mjr === true ? `Sim${row.numero_mjr ? ` · ${esc(row.numero_mjr)}` : ""}` : (row.possui_mjr === false ? "Não · CJU obrigatória" : "Não definido")}
              </span>
            </div>
            <div class="ev-gate-desc">
              ${row.possui_mjr === true
                ? "Com MJR registrada, segue direto para conferência e assinatura sem envio à CJU."
                : "Sem MJR, as etapas obrigatórias de envio à CJU e acompanhamento do retorno ficam ativas no checklist."}
            </div>
            <div class="ev-gate-btns">
              <button type="button" class="ck-btn ${row.possui_mjr === true ? "primary" : ""}" onclick="window.SCONT_EVENTOS.setMjr('${esc(row.id)}', true)">Sim, possui MJR</button>
              <button type="button" class="ck-btn ${row.possui_mjr === false ? "primary" : ""}" onclick="window.SCONT_EVENTOS.setMjr('${esc(row.id)}', false)">Não (enviar à CJU)</button>
            </div>
            ${row.possui_mjr === true ? `
              <div class="ev-mjr-input-row">
                <input id="ev-mjr-num-${esc(row.id)}" class="ck-input" placeholder="Número da MJR (ex.: Parecer Referencial nº 00001/2025/CJU-RS)" value="${esc(row.numero_mjr || "")}" />
                <button type="button" class="ck-btn primary" onclick="window.SCONT_EVENTOS.saveMjrNumber('${esc(row.id)}')">Salvar MJR</button>
              </div>` : ""}
          </section>` : ""}

        <details class="ev-meta-editor">
          <summary>Vínculos e responsável geral (SIGAD, SILOMS, observações)</summary>
          <form class="ev-create-form" style="margin-top:10px;" onsubmit="event.preventDefault(); window.SCONT_EVENTOS.saveLinks('${esc(row.id)}', this)">
            <label class="ev-field"><span>Responsável geral</span><input name="responsavel_nome" class="ck-input" value="${esc(row.responsavel_nome || "")}" /></label>
            <label class="ev-field"><span>Ofício SIGAD</span><input name="sigad_oficio" class="ck-input" value="${esc(row.sigad_oficio || "")}" /></label>
            <label class="ev-field"><span>Subprocesso SILOMS</span><input name="siloms_doc_id" class="ck-input" value="${esc(row.siloms_doc_id || "")}" /></label>
            <label class="ev-field"><span>Número da MJR</span><input name="numero_mjr" class="ck-input" value="${esc(row.numero_mjr || "")}" /></label>
            <label class="ev-field ev-field-full"><span>Observações gerais</span><input name="observacoes" class="ck-input" value="${esc(row.observacoes || "")}" /></label>
            <div class="ev-form-actions ev-field-full">
              <button type="submit" class="ck-btn primary">Salvar vínculos</button>
            </div>
          </form>
        </details>

        <section class="ev-checklist-card" aria-label="Etapas sequenciais do rito">
          <div class="ev-checklist-head">
            <strong>Checklist sequencial do rito (${steps.length} etapas)</strong>
            <span>Toque no círculo para marcar conclusão</span>
          </div>
          <ol class="ev-step-list">
            ${steps.map((st, idx) => {
              const locked = isBlockedByOd && st.pos_decisao_od;
              const isEditing = ev.editingStepId === `${row.id}::${st.id}`;
              return `
                <li class="ev-step-item ${st.concluida ? "is-done" : ""} ${locked ? "is-locked" : ""} ${st.condicional_cju ? "is-cju" : ""}">
                  <div class="ev-step-row">
                    <button
                      type="button"
                      class="ev-step-check ${st.concluida ? "checked" : ""}"
                      ${locked ? "disabled" : ""}
                      aria-label="${st.concluida ? "Desmarcar etapa" : "Concluir etapa"} ${idx + 1}"
                      onclick="window.SCONT_EVENTOS.toggleStep('${esc(row.id)}','${esc(st.id)}')"
                    >${st.concluida ? (window.SCONT_ICONS ? window.SCONT_ICONS.icon("check", { size: 13 }) : "") : ""}</button>
                    <div class="ev-step-body">
                      <div class="ev-step-title-line">
                        <span class="ev-step-num tabular">${idx + 1}.</span>
                        <span class="ev-step-title">${esc(st.titulo)}</span>
                        ${st.condicional_cju ? `<span class="sh-pill warn">CJU</span>` : ""}
                        ${locked ? `<span class="sh-pill err">Encerrado (OD)</span>` : ""}
                      </div>
                      <div class="ev-step-meta">
                        ${st.concluida_em ? `<span class="ev-meta-ok tabular">Concluída em ${esc(st.concluida_em)}</span>` : ""}
                        ${st.responsavel_nome ? `<span>Resp.: ${esc(st.responsavel_nome)}</span>` : ""}
                        ${st.prazo ? `<span class="tabular">Prazo: ${esc(st.prazo)}</span>` : ""}
                        ${st.observacoes ? `<span>Obs.: ${esc(st.observacoes)}</span>` : ""}
                      </div>
                    </div>
                    <button type="button" class="ck-btn quiet ev-step-edit-btn" onclick="window.SCONT_EVENTOS.toggleEditStep('${esc(row.id)}','${esc(st.id)}')">${isEditing ? "Fechar" : "Editar"}</button>
                  </div>
                  ${isEditing ? `
                    <form class="ev-step-editor" onsubmit="event.preventDefault(); window.SCONT_EVENTOS.saveStep('${esc(row.id)}','${esc(st.id)}', this)">
                      <input name="responsavel_nome" class="ck-input" placeholder="Responsável" value="${esc(st.responsavel_nome || row.responsavel_nome || "")}" />
                      <input name="prazo" class="ck-input" placeholder="Prazo (ex.: 15/01/2027)" value="${esc(st.prazo || "")}" />
                      <input name="observacoes" class="ck-input ev-field-full" placeholder="Observações, nº SIGAD ou andamento" value="${esc(st.observacoes || "")}" />
                      <div class="ev-form-actions ev-field-full">
                        <button type="submit" class="ck-btn primary">Salvar etapa</button>
                      </div>
                    </form>` : ""}
                </li>`;
            }).join("")}
          </ol>
        </section>
      </div>
    `;
  }

  function renderEventosTab() {
    if (!ev.loaded && !ev.loading) loadAll(false);
    const q = norm(ev.q);
    const unstartedRadar = getUnstartedRadarAlerts();
    const activeEvents = ev.events.filter((x) => x.status === "ativo");
    const closedEvents = ev.events.filter((x) => x.status !== "ativo");

    const filterEvent = (x) => {
      if (!q) return true;
      return norm(`${x.numero_contrato} ${x.subtipo} ${x.titulo} ${x.responsavel_nome} ${x.sigad_oficio} ${x.siloms_doc_id} ${x.observacoes}`).includes(q);
    };

    const listEvents = (ev.filter === "ativos" ? activeEvents : (ev.filter === "concluidos" ? closedEvents : ev.events)).filter(filterEvent);
    const filteredRadar = unstartedRadar.filter((al) => !q || norm(`${al.numero_contrato} ${al.empresa} ${al.tipo_alerta} ${al.resumo} ${al.fiscal}`).includes(q));

    let selected = ev.events.find((x) => x.id === ev.selectedId) || listEvents[0] || activeEvents[0] || ev.events[0] || null;
    if (selected && !ev.selectedId && !isMobileViewport()) {
      ev.selectedId = selected.id;
    }

    const mobileShowDetail = isMobileViewport() && ev.mobileDetailOpen && Boolean(selected);

    return `
      <div class="ev-hub-root ${mobileShowDetail ? "is-mobile-detail" : ""}">
        ${!mobileShowDetail ? `
          <div class="ev-list-col">
            <div class="ev-top-actions">
              <div class="sh-chips">
                <button type="button" class="filter-chip ${ev.filter === "ativos" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('ativos')">Ativos (${activeEvents.length})</button>
                <button type="button" class="filter-chip ${ev.filter === "radar" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('radar')">Alertas no radar (${unstartedRadar.length})</button>
                <button type="button" class="filter-chip ${ev.filter === "concluidos" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('concluidos')">Encerrados (${closedEvents.length})</button>
                <button type="button" class="filter-chip ${ev.filter === "todos" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('todos')">Todos (${ev.events.length})</button>
              </div>
              <button type="button" class="ck-btn primary" onclick="window.SCONT_EVENTOS.toggleCreate(true)">+ Novo Evento</button>
            </div>

            <div class="ev-search-row">
              <input type="search" class="ck-input" placeholder="Buscar por contrato, rito (reajuste, prorrogação, reequilíbrio), responsável ou SIGAD…" value="${esc(ev.q)}" oninput="window.SCONT_EVENTOS.setQuery(this.value)" />
            </div>

            ${ev.creating ? renderCreateModalInlineHTML() : ""}

            ${ev.filter !== "radar" ? `
              <div class="ev-list-stack">
                ${!listEvents.length ? `
                  <div class="glass-card sh-empty">Nenhum evento contratual em acompanhamento neste filtro. Inicie a partir de um alerta do radar ou clique em <strong>+ Novo Evento</strong>.</div>
                ` : listEvents.map((row) => {
                  const prog = computeEventProgress(row);
                  const rito = RITO_META[row.tipo_rito] || RITO_META.reajuste_repactuacao;
                  const stMeta = statusBadgeMeta(row.status);
                  const activeCls = selected && selected.id === row.id ? "is-selected" : "";
                  return `
                    <article class="glass-card ev-list-card ${activeCls}" onclick="window.SCONT_EVENTOS.selectEvent('${esc(row.id)}')">
                      <div class="ev-card-top">
                        <strong>${esc(row.numero_contrato)}</strong>
                        <span class="sh-pill ${stMeta.cls}">${esc(row.subtipo || rito.shortLabel)}</span>
                        <span class="ev-card-pct tabular">${prog.done}/${prog.total}</span>
                      </div>
                      <div class="ev-card-next">${esc(prog.nextStep ? `Etapa atual: ${prog.nextStep.titulo}` : (row.status === "indeferido" ? "Encerrado por indeferimento da OD" : "Todas as etapas concluídas"))}</div>
                      <div class="sh-bar" style="margin:6px 0;"><span style="width:${prog.pct}%;"></span></div>
                      <div class="sh-ctt-meta">
                        ${row.responsavel_nome ? `Resp.: ${esc(row.responsavel_nome)}` : "Sem responsável"}
                        ${row.sigad_oficio ? ` · SIGAD ${esc(row.sigad_oficio)}` : ""}
                        ${row.possui_mjr === false ? " · Envio à CJU" : (row.possui_mjr === true ? " · Com MJR" : "")}
                      </div>
                    </article>`;
                }).join("")}
              </div>` : ""}

            ${(ev.filter === "radar" || ev.filter === "ativos" || ev.filter === "todos") && filteredRadar.length ? `
              <div class="ev-radar-sec">
                <div class="ev-radar-sec-title">Alertas prontos para iniciar acompanhamento (${filteredRadar.length})</div>
                <div class="ev-list-stack">
                  ${filteredRadar.map((al) => `
                    <article class="glass-card ev-radar-card">
                      <div class="ev-card-top">
                        <strong>${esc(al.numero_contrato)}</strong>
                        <span class="sh-pill ${al.urgencia === "err" ? "err" : "warn"}">${esc(al.tipo_alerta)}</span>
                      </div>
                      <div class="ev-card-next">${esc(al.resumo)}</div>
                      <div class="ev-radar-foot">
                        <span class="sh-ctt-meta">${esc(al.empresa || "")}</span>
                        <button type="button" class="ck-btn primary" style="height:30px;font-size:12px;" onclick="window.SCONT_EVENTOS.startFromAlert('${esc(al.key)}')">Iniciar rito ›</button>
                      </div>
                    </article>`).join("")}
                </div>
              </div>` : ""}
          </div>` : ""}

        ${(!isMobileViewport() || mobileShowDetail) ? `
          <div class="ev-detail-col">
            ${renderEventDetailPaneHTML(selected)}
          </div>` : ""}
      </div>
    `;
  }

  function getNotificationSummary() {
    const activeEvents = ev.events.filter((x) => x.status === "ativo").map((row) => {
      const prog = computeEventProgress(row);
      return {
        kind: "event",
        id: row.id,
        key: row.id,
        numero_contrato: row.numero_contrato,
        tipo_alerta: row.subtipo || (RITO_META[row.tipo_rito]?.shortLabel || "Evento Contratual"),
        resumo: prog.nextStep ? `${prog.done}/${prog.total} · ${prog.nextStep.titulo}` : `${prog.done}/${prog.total} concluído`,
        urgencia: "info",
        pct: prog.pct,
      };
    });
    const unstarted = getUnstartedRadarAlerts().map((al) => ({
      kind: "radar",
      id: "",
      key: al.key,
      numero_contrato: al.numero_contrato,
      tipo_alerta: al.tipo_alerta,
      resumo: al.resumo,
      urgencia: al.urgencia || "warn",
      dias: al.dias,
    }));
    const items = [...activeEvents, ...unstarted];
    return {
      activeCount: activeEvents.length,
      radarCount: unstarted.length,
      totalCount: items.length,
      items,
    };
  }

  async function openEventOrAlert(keyOrId) {
    if (!ev.loaded) await loadAll(false);
    const byId = ev.events.find((x) => x.id === keyOrId);
    if (byId) {
      ev.selectedId = byId.id;
      ev.filter = byId.status === "ativo" ? "ativos" : "todos";
      ev.mobileDetailOpen = true;
    } else if (keyOrId) {
      const byAlert = findEventForAlertKey(keyOrId);
      if (byAlert) {
        ev.selectedId = byAlert.id;
        ev.filter = "ativos";
        ev.mobileDetailOpen = true;
      } else {
        await startFromRadarAlert(keyOrId);
      }
    }
    if (window.SCONT_SILOMS_HUB?.openMobileSection) {
      window.SCONT_SILOMS_HUB.openMobileSection("eventos");
    } else if (window.SCONT_SILOMS_HUB?.setSubtab) {
      window.SCONT_SILOMS_HUB.setSubtab("eventos");
    }
    if (host().switchTab) host().switchTab("siloms_hub", { preserveSublevel: true });
    rerenderHost();
  }

  window.SCONT_EVENTOS = {
    RITO_META,
    buildRitoSteps,
    reconcileRitoSteps,
    teardown() {
      ev.channel?.stopWatch?.();
      if (ev.channel && sb()) sb().removeChannel(ev.channel);
      ev.channel = null;
      ev.loaded = false;
    },
    init() {
      subscribe();
      return loadAll(false);
    },
    reload() { return loadAll(true); },
    getEvents() { return ev.events || []; },
    getNotificationSummary,
    renderTab: renderEventosTab,
    openEventOrAlert,
    setFilter(f) { ev.filter = f; rerenderHost(); },
    setQuery(q) { ev.q = q; rerenderHost(); },
    selectEvent(id) { ev.selectedId = id; ev.mobileDetailOpen = true; ev.editingStepId = ""; rerenderHost(); },
    closeMobileDetail() { ev.mobileDetailOpen = false; rerenderHost(); },
    resetToHome() { ev.mobileDetailOpen = false; ev.creating = false; ev.editingStepId = ""; },
    toggleCreate(open) { ev.creating = Boolean(open); rerenderHost(); },
    onCreateRitoChange(selEl) {
      const sub = document.getElementById("ev-create-subtipo");
      if (!sub || !selEl) return;
      const r = selEl.value;
      if (r === "prorrogacao") sub.value = "Prorrogação";
      else if (r === "reequilibrio") sub.value = "Reequilíbrio Econômico-Financeiro";
      else sub.value = "Reajuste";
    },
    submitCreate(formEl) {
      const fd = new FormData(formEl);
      return createWorkflowRow({
        numero_contrato: fd.get("numero_contrato"),
        tipo_rito: fd.get("tipo_rito"),
        subtipo: fd.get("subtipo"),
        responsavel_nome: fd.get("responsavel_nome"),
        sigad_oficio: fd.get("sigad_oficio"),
        siloms_doc_id: fd.get("siloms_doc_id"),
        observacoes: fd.get("observacoes"),
      });
    },
    startFromAlert: startFromRadarAlert,
    toggleStep,
    toggleEditStep(eventId, stepId) {
      const k = `${eventId}::${stepId}`;
      ev.editingStepId = ev.editingStepId === k ? "" : k;
      rerenderHost();
    },
    saveStep: saveStepDetails,
    setMjr(eventId, val) { return setMjrStatus(eventId, Boolean(val)); },
    saveMjrNumber(eventId) {
      const inp = document.getElementById(`ev-mjr-num-${eventId}`);
      return setMjrStatus(eventId, true, inp ? inp.value : "");
    },
    setOdDecision: setOdDecision,
    saveLinks: saveEventLinks,
  };
})();
