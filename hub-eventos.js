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
        auto_verified: Boolean(prev.auto_verified),
        evidence_mode: prev.evidence_mode || "",
        evidence_source: prev.evidence_source || "",
        evidence_id: prev.evidence_id || "",
        evidence_date: prev.evidence_date || "",
        evidence_label: prev.evidence_label || "",
      };
    });
  }

  const ev = {
    loaded: false,
    loading: false,
    events: [],
    links360: [],
    suggestions: [],
    linksAvailable: true,
    suggestionsAvailable: true,
    confirmingIds: {},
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
  function isGestorUser() {
    const h = host();
    if (typeof h.isGestor === "function") return Boolean(h.isGestor());
    const prof = typeof h.getActiveProfile === "function" ? h.getActiveProfile() : null;
    if (prof && prof.role) return String(prof.role).toLowerCase() === "gestor";
    return false;
  }
  function sfIcon(kind, size = 14) {
    const paths = {
      check: '<path d="M20 6 9 17l-5-5"/>',
      "check-circle": '<circle cx="12" cy="12" r="9"/><path d="m8.75 12.25 2.25 2.25 4.5-4.75"/>',
      "lightbulb": '<circle cx="12" cy="12" r="9"/><path d="M12 8v4"/><circle cx="12" cy="16" r="0.75" fill="currentColor" stroke="none"/>',
      "hand": '<circle cx="12" cy="12" r="9"/><path d="M9 12h6"/>',
      link: '<path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L10.5 5.43"/><path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07l1.61-1.61"/>',
      sigadaer: '<path d="M3 20h18"/><path d="M5 20V10"/><path d="M10 20V10"/><path d="M14 20V10"/><path d="M19 20V10"/><path d="M3 10 12 4l9 6Z"/>',
      siloms: '<path d="M14 2.5H6.5A2 2 0 0 0 4.5 4.5v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8Z"/><path d="M14 2.5V8h5.5"/><path d="M8.5 13h7"/><path d="M8.5 16.5h4.5"/>',
      zimbra: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>',
      contrato: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8.5 7V5.2A1.7 1.7 0 0 1 10.2 3.5h3.6a1.7 1.7 0 0 1 1.7 1.7V7"/><path d="M3 12.5h18"/>',
      compras: '<circle cx="12" cy="12" r="9"/><path d="M3.5 12h17"/><path d="M12 3a13.5 13.5 0 0 1 0 18"/><path d="M12 3a13.5 13.5 0 0 0 0 18"/>',
    };
    const body = paths[kind] || paths.link;
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }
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

  function isMissingTableError(err) {
    if (!err) return false;
    const code = String(err.code || "").toUpperCase();
    const msg = String(err.message || err.details || "").toLowerCase();
    return code === "42P01" || code === "PGRST205" || msg.includes("does not exist") || msg.includes("could not find the table");
  }

  function isRecordPersonalOnly(rec) {
    if (!rec || typeof rec !== "object") return false;
    if (rec.is_personal_only === true) return true;
    const meta = (rec.metadata && typeof rec.metadata === "object")
      ? rec.metadata
      : ((rec.evidence_meta && typeof rec.evidence_meta === "object") ? rec.evidence_meta : {});
    if (meta.is_personal_only === true) return true;
    const acct = String(
      rec.account || rec.primary_account || rec.mailbox ||
      meta.account || meta.primary_account || meta.mailbox || ""
    ).toLowerCase();
    if (acct.includes("dornaswod") || acct === "pessoal") return true;
    if (Array.isArray(meta.mailboxes) && meta.mailboxes.length === 1 && meta.mailboxes[0] === "pessoal") return true;
    return false;
  }

  async function loadLinksAndSuggestions() {
    if (!sb()) return;
    const allowPersonal = isGestorUser();
    const tasks = [];

    if (ev.linksAvailable) {
      tasks.push(
        Promise.resolve()
          .then(() => sb().from("hub_entity_links").select("*").order("created_at", { ascending: false }).limit(500))
          .then((res) => {
            if (res?.error) {
              if (isMissingTableError(res.error)) ev.linksAvailable = false;
              ev.links360 = [];
              return;
            }
            const rows = Array.isArray(res?.data) ? res.data : [];
            ev.links360 = allowPersonal ? rows : rows.filter((r) => !isRecordPersonalOnly(r));
          })
          .catch(() => {
            ev.links360 = [];
          })
      );
    }

    if (ev.suggestionsAvailable) {
      tasks.push(
        Promise.resolve()
          .then(() => sb().from("rite_evidence_suggestions").select("*").order("created_at", { ascending: false }).limit(500))
          .then((res) => {
            if (res?.error) {
              if (isMissingTableError(res.error)) ev.suggestionsAvailable = false;
              ev.suggestions = [];
              return;
            }
            const rows = Array.isArray(res?.data) ? res.data : [];
            ev.suggestions = allowPersonal ? rows : rows.filter((r) => !isRecordPersonalOnly(r));
          })
          .catch(() => {
            ev.suggestions = [];
          })
      );
    }

    if (tasks.length) await Promise.all(tasks);
  }

  async function loadAll(force = false) {
    if (!sb() || ev.loading) return;
    if (ev.loaded && !force) return;
    ev.loading = true;
    try {
      const [res] = await Promise.all([
        sb()
          .from("contract_event_workflows")
          .select("*")
          .order("updated_at", { ascending: false })
          .limit(300),
        loadLinksAndSuggestions(),
      ]);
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
      .on("postgres_changes", { event: "*", schema: "public", table: "rite_evidence_suggestions" }, () => loadAll(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "hub_entity_links" }, () => loadAll(true))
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
        .eq("updated_at", prev.updated_at)
        .select("*")
        .single();
      if (error) throw error;
      const current = ev.events.findIndex((x) => x.id === id);
      if (current < 0) { await loadAll(true); return data; }
      ev.events[current] = { ...data, etapas: reconcileRitoSteps(data.tipo_rito, data.etapas, { possui_mjr: data.possui_mjr }) };
      if (okMsg) toast(okMsg);
      rerenderHost();
      return ev.events[current];
    } catch (err) {
      const current = ev.events.findIndex((x) => x.id === id);
      if (current >= 0) ev.events[current] = prev;
      if (err?.code === "PGRST116") {
        await loadAll(true);
        toast("Outra pessoa alterou este rito. Confira a versão atual.");
        return null;
      }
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
        auto_verified: false,
        evidence_mode: nextDone ? "manual" : "manual_override",
        evidence_source: "", evidence_id: "", evidence_date: "", evidence_label: "",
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

  function normContratoKey(v) {
    return norm(v).replace(/\s+/g, "");
  }

  function digitsOnly(v) {
    return String(v || "").replace(/\D/g, "");
  }

  function normalizeEntityType(raw) {
    const t = norm(raw);
    if (t.includes("sigad")) return "sigadaer";
    if (t.includes("subproc") || t.includes("siloms") || t === "process" || t === "processo") return "siloms";
    if (t.includes("zimbra") || t.includes("mail") || t.includes("email")) return "zimbra";
    if (t.includes("contrat") && !t.includes("gov")) return "contrato";
    if (t.includes("compras") || t.includes("pncp") || t.includes("dou")) return "compras";
    if (t.includes("event") || t.includes("rito") || t.includes("workflow")) return "evento";
    return t || "outro";
  }

  function entityTypeLabel(type) {
    if (type === "sigadaer") return "SIGADAER";
    if (type === "siloms") return "SILOMS";
    if (type === "zimbra") return "Zimbra";
    if (type === "contrato") return "Contrato";
    if (type === "compras") return "Compras.gov / PNCP";
    if (type === "evento") return "Rito";
    return "Documento";
  }

  function normalizeLinkMode(rawMode, confidence) {
    const m = norm(rawMode);
    if (m === "auto" || m === "auto_det" || m === "deterministic" || m === "verified") return "auto";
    if (m === "heuristic" || m === "sugestao" || m === "suggestion" || m === "pending") return "sugestao";
    if (m === "manual" || m === "confirmed" || m === "confirmed_suggestion") return "manual";
    if (typeof confidence === "number" && confidence >= 0.95) return "auto";
    if (typeof confidence === "number" && confidence > 0 && confidence < 0.95) return "sugestao";
    return "manual";
  }

  function fmtShortEvidenceDate(raw) {
    if (!raw) return "";
    const s = String(raw).trim();
    if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s.slice(0, 16);
    const d = new Date(s);
    if (!Number.isFinite(d.getTime())) return s.slice(0, 16);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function getLinks360ForEvent(row) {
    if (!row) return [];
    const allowPersonal = isGestorUser();
    const ctKey = normContratoKey(row.numero_contrato);
    const silomsId = String(row.siloms_doc_id || "").trim();
    const sigadId = String(row.sigad_oficio || "").trim();
    const contratos = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    const matchedCtt = contratos.find((c) => normContratoKey(c.numero_contrato) === ctKey) || null;
    const pagDig = digitsOnly(matchedCtt?.pag || matchedCtt?.nup || "");

    const seen = new Set();
    const out = [];
    const pushItem = (item) => {
      const k = `${item.type}::${String(item.entityId || "").trim().toLowerCase()}`;
      if (!item.entityId || seen.has(k)) return;
      seen.add(k);
      out.push(item);
    };

    (ev.links360 || []).forEach((link) => {
      if (!link || norm(link.status) === "rejected") return;
      if (!allowPersonal && isRecordPersonalOnly(link)) return;
      const meta = (link.metadata && typeof link.metadata === "object") ? link.metadata : {};
      const sType = normalizeEntityType(link.source_type);
      const tType = normalizeEntityType(link.target_type);
      const sId = String(link.source_id || "").trim();
      const tId = String(link.target_id || "").trim();
      const linkCt = normContratoKey(link.numero_contrato || link.contrato_numero || meta.numero_contrato || "");
      const linkPag = digitsOnly(link.pag || meta.pag || "");

      const matchesEvent =
        (link.workflow_id && String(link.workflow_id) === String(row.id)) ||
        (link.event_id && String(link.event_id) === String(row.id)) ||
        (sType === "evento" && sId === String(row.id)) ||
        (tType === "evento" && tId === String(row.id)) ||
        (ctKey && (linkCt === ctKey || (sType === "contrato" && normContratoKey(sId) === ctKey) || (tType === "contrato" && normContratoKey(tId) === ctKey))) ||
        (silomsId && ((sType === "siloms" && sId === silomsId) || (tType === "siloms" && tId === silomsId))) ||
        (sigadId && ((sType === "sigadaer" && sId === sigadId) || (tType === "sigadaer" && tId === sigadId))) ||
        (!linkCt && pagDig.length === 17 && linkPag === pagDig && contratos.filter(c => digitsOnly(c.pag) === pagDig).length === 1);

      if (!matchesEvent) return;

      // Escolhe o lado mais informativo (prioriza documento externo/origem em vez do próprio evento)
      const pickSource = sType !== "evento" && sType !== "contrato"
        ? true
        : (tType === "evento" || tType === "contrato");
      const entType = pickSource ? sType : tType;
      const entId = pickSource ? sId : tId;
      if (!entId || entType === "evento") return;

      const mode = normalizeLinkMode(link.link_mode || link.mode || link.origem, link.confidence);
      const title = String(
        (pickSource ? link.source_label : link.target_label) ||
        link.label || link.title || meta.title || meta.subject || meta.assunto ||
        `${entityTypeLabel(entType)} ${entId}`
      ).trim();
      const subtitleParts = [];
      if (link.rule || link.match_rule) subtitleParts.push(String(link.rule || link.match_rule));
      const dt = fmtShortEvidenceDate(link.verified_at || link.created_at);
      if (dt) subtitleParts.push(dt);

      pushItem({
        id: String(link.id || `${entType}-${entId}`),
        type: entType,
        entityId: entId,
        title,
        subtitle: subtitleParts.join(" · "),
        mode,
        url: String(link.url || meta.url || "").trim(),
        isFromDb: true,
      });
    });

    // Fallbacks garantidos a partir dos vínculos diretos do evento
    if (row.numero_contrato) {
      pushItem({
        id: `manual-ctt-${row.numero_contrato}`,
        type: "contrato",
        entityId: row.numero_contrato,
        title: `Contrato ${row.numero_contrato}`,
        subtitle: matchedCtt?.fornecedor ? String(matchedCtt.fornecedor).slice(0, 42) : "Vínculo principal",
        mode: "manual",
        url: "",
        isFromDb: false,
      });
    }
    if (silomsId) {
      pushItem({
        id: `manual-siloms-${silomsId}`,
        type: "siloms",
        entityId: silomsId,
        title: `Subprocesso SILOMS #${silomsId}`,
        subtitle: "Vínculo do evento",
        mode: "manual",
        url: "",
        isFromDb: false,
      });
    }
    if (sigadId) {
      pushItem({
        id: `manual-sigad-${sigadId}`,
        type: "sigadaer",
        entityId: sigadId,
        title: `Ofício SIGAD ${sigadId}`,
        subtitle: "Vínculo do evento",
        mode: "manual",
        url: "",
        isFromDb: false,
      });
    }

    const order = { auto: 0, sugestao: 1, manual: 2 };
    return out.sort((a, b) => (order[a.mode] ?? 9) - (order[b.mode] ?? 9));
  }

  function getSuggestionsMapForEvent(row) {
    const map = new Map();
    if (!row) return map;
    const allowPersonal = isGestorUser();
    (ev.suggestions || []).forEach((sug) => {
      if (!sug) return;
      const st = norm(sug.status || "pending");
      if (st === "rejected" || st === "dismissed") return;
      if (!allowPersonal && isRecordPersonalOnly(sug)) return;
      if (String(sug.workflow_id || sug.event_id) !== String(row.id)) return;
      const stepId = String(sug.step_id || sug.etapa_id || "").trim();
      if (!stepId) return;

      const cur = map.get(stepId) || { autoMatch: null, pending: null };
      const mode = normalizeLinkMode(sug.mode || sug.evidence_mode || sug.link_mode, sug.confidence);
      if (st === "auto_applied" || st === "applied" || (mode === "auto" && st !== "pending")) {
        if (!cur.autoMatch) cur.autoMatch = sug;
      } else if (st === "pending" || !st) {
        if (!cur.pending) cur.pending = sug;
      }
      map.set(stepId, cur);
    });
    return map;
  }

  function formatProvenanceLine(obj) {
    if (!obj) return "";
    const parts = [];
    const src = obj.evidence_source || obj.source_type || obj.fonte || "";
    const eid = obj.evidence_id || obj.source_id || obj.doc_id || "";
    const lbl = obj.evidence_label || obj.label || obj.summary || obj.titulo || "";
    const dt = fmtShortEvidenceDate(obj.evidence_date || obj.verified_at || obj.created_at || obj.concluida_em);
    if (src) parts.push(entityTypeLabel(normalizeEntityType(src)));
    if (eid) parts.push(`#${eid}`);
    if (lbl && (!eid || !String(lbl).includes(String(eid)))) parts.push(String(lbl).slice(0, 70));
    if (dt) parts.push(dt);
    return parts.join(" · ");
  }

  function getPendingSuggestions() {
    return ev.events.filter(w => w.status === "ativo").flatMap(w => {
      const byStep = getSuggestionsMapForEvent(w);
      return w.etapas.filter(st => !st.concluida && byStep.get(st.id)?.pending).map(st => ({
        id: byStep.get(st.id).pending.id,
        event_id: w.id,
        label: w.numero_contrato + " · " + st.titulo,
      }));
    });
  }

  async function decideSuggestion(sug, confirm) {
    if (!sug || !sb() || sug.status !== "pending") return;
    const key = [sug.workflow_id,sug.step_id,sug.id].join("::");
    if (ev.confirmingIds[key]) return;
    ev.confirmingIds[key] = true;
    rerenderHost();
    try {
      // O trigger aplica a etapa na mesma transação, com bloqueio do rito.
      const result = await sb().from("rite_evidence_suggestions")
        .update({status: confirm ? "confirmed" : "rejected"})
        .eq("id",sug.id).eq("status","pending").select("id").single();
      if (result.error || !result.data) throw new Error();
      toast(confirm ? "Evidência confirmada." : "Sugestão dispensada.");
    } catch {
      toast("Não foi possível salvar. Confira a versão atual do rito.");
    } finally {
      delete ev.confirmingIds[key];
      await loadAll(true);
      rerenderHost();
    }
  }

  function confirmSuggestion(eventId, stepId, suggestionId) {
    return decideSuggestion(ev.suggestions.find(s => s.id === suggestionId &&
      s.workflow_id === eventId && s.step_id === stepId), true);
  }

  function dismissSuggestion(suggestionId) {
    return decideSuggestion(ev.suggestions.find(s => s.id === suggestionId), false);
  }

  async function confirmEntityLink(linkId) {
    if (!sb()) return;
    try {
      const result = await sb().from("hub_entity_links").update({link_mode:"manual", status:"confirmed"})
        .eq("id",linkId).eq("status","pending").select("id").single();
      if (result.error || !result.data) throw new Error();
      toast("Vínculo confirmado.");
    } catch {
      toast("Vínculo indisponível ou alterado. Confira a versão atual.");
    } finally {
      await loadAll(true);
    }
  }

  function openLinkedEntity(type, entityId, url) {
    const t = normalizeEntityType(type);
    const id = String(entityId || "").trim();
    if (!id && !url) return;
    if (t === "contrato" && window.SCONT_SILOMS_HUB?.openContrato) {
      window.SCONT_SILOMS_HUB.openContrato(id);
      return;
    }
    if (t === "siloms" && typeof window.openDetailSheet === "function") {
      window.openDetailSheet(id);
      return;
    }
    if (t === "sigadaer") {
      if (typeof window.switchTab === "function") window.switchTab("sigadaer_hub", { preserveSublevel: true });
      if (window.SCONT_SIGADAER_HUB?.selectDoc) setTimeout(() => window.SCONT_SIGADAER_HUB.selectDoc(id), 80);
      return;
    }
    if (t === "zimbra") {
      if (window.SCONT_ZIMBRA_HUB?.openUnread) {
        window.SCONT_ZIMBRA_HUB.openUnread(id);
        return;
      }
      if (typeof window.switchTab === "function") window.switchTab("zimbra_hub", { preserveSublevel: true });
      return;
    }
    if (url && /^https?:\/\//i.test(url)) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    toast(`Referência ${entityTypeLabel(t)} ${id}`);
  }

  function renderLinks360HTML(row) {
    const links = getLinks360ForEvent(row);
    if (!links.length) return "";
    return `
      <section class="ev-links-360" aria-label="Vínculos 360 graus do evento">
        <div class="ev-links-360-head">
          <strong>${sfIcon("link", 14)} Vínculos 360° (${links.length})</strong>
          <span>SIGADAER · SILOMS · Zimbra · Contrato</span>
        </div>
        <div class="ev-links-360-list">
          ${links.map((lk) => {
            const badgeHtml = lk.mode === "auto"
              ? `<span class="ev-badge-auto">${sfIcon("check-circle", 11)} Auto (verificado)</span>`
              : (lk.mode === "sugestao"
                ? `<span class="ev-badge-sugestao">${sfIcon("lightbulb", 11)} Sugestão (1 clique)</span>`
                : `<span class="ev-badge-manual">Manual</span>`);
            return `
              <div class="ev-link-360-item is-${esc(lk.mode)}">
                <button
                  type="button"
                  class="ev-link-360-open"
                  onclick="window.SCONT_EVENTOS.openLinkedEntity('${esc(lk.type)}','${esc(lk.entityId)}','${esc(lk.url)}')"
                >
                  <span class="ev-link-360-ico">${sfIcon(lk.type, 14)}</span>
                  <span class="ev-link-360-info">
                    <span class="ev-link-360-title">${esc(lk.title)}</span>
                    ${lk.subtitle ? `<span class="ev-link-360-sub tabular">${esc(lk.subtitle)}</span>` : ""}
                  </span>
                </button>
                <div class="ev-link-360-badges">
                  ${badgeHtml}
                  ${lk.mode === "sugestao" && lk.isFromDb ? `
                    <button type="button" class="ev-confirm-btn" onclick="window.SCONT_EVENTOS.confirmEntityLink('${esc(lk.id)}')">Confirmar</button>` : ""}
                </div>
              </div>`;
          }).join("")}
        </div>
      </section>
    `;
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
    const suggestionsMap = getSuggestionsMapForEvent(row);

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

        ${renderLinks360HTML(row)}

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
              const sugEntry = suggestionsMap.get(st.id) || {};
              const autoMatch = sugEntry.autoMatch || null;
              const pendingSug = !st.concluida ? (sugEntry.pending || null) : null;
              const isAuto = Boolean(
                st.auto_verified ||
                st.evidence_mode === "auto" ||
                st.modo === "auto" ||
                (autoMatch && !st.evidence_mode && st.concluida)
              );
              const autoProv = isAuto ? (formatProvenanceLine(st.evidence_source || st.evidence_id ? st : autoMatch) || "") : "";
              const sugProv = pendingSug ? formatProvenanceLine(pendingSug) : "";
              const confirmKey = pendingSug ? `${row.id}::${st.id}::${pendingSug.id}` : "";
              const isConfirming = Boolean(confirmKey && ev.confirmingIds[confirmKey]);

              const modeBadgeHtml = isAuto
                ? `<span class="ev-badge-auto" title="${esc(autoProv || "Comprovado automaticamente")}">${sfIcon("check-circle", 11)} Auto (verificado)</span>`
                : (pendingSug
                  ? `<span class="ev-badge-sugestao">${sfIcon("lightbulb", 11)} Sugestão (1 clique)</span>`
                  : `<span class="ev-badge-manual">Manual</span>`);

              return `
                <li class="ev-step-item ${st.concluida ? "is-done" : ""} ${locked ? "is-locked" : ""} ${st.condicional_cju ? "is-cju" : ""} ${pendingSug ? "has-suggestion" : ""}">
                  <div class="ev-step-row">
                    <button
                      type="button"
                      class="ev-step-check ${st.concluida ? "checked" : ""}"
                      ${locked ? "disabled" : ""}
                      aria-label="${st.concluida ? "Desmarcar etapa" : "Concluir etapa"} ${idx + 1}"
                      onclick="window.SCONT_EVENTOS.toggleStep('${esc(row.id)}','${esc(st.id)}')"
                    >${st.concluida ? sfIcon("check", 13) : ""}</button>
                    <div class="ev-step-body">
                      <div class="ev-step-title-line">
                        <span class="ev-step-num tabular">${idx + 1}.</span>
                        <span class="ev-step-title">${esc(st.titulo)}</span>
                        ${modeBadgeHtml}
                        ${st.condicional_cju ? `<span class="sh-pill warn">CJU</span>` : ""}
                        ${locked ? `<span class="sh-pill err">Encerrado (OD)</span>` : ""}
                      </div>
                      <div class="ev-step-meta">
                        ${isAuto && autoProv ? `<span class="ev-meta-auto tabular">Fonte: ${esc(autoProv)}</span>` : ""}
                        ${st.concluida_em ? `<span class="ev-meta-ok tabular">Concluída em ${esc(st.concluida_em)}</span>` : ""}
                        ${st.responsavel_nome ? `<span>Resp.: ${esc(st.responsavel_nome)}</span>` : ""}
                        ${st.prazo ? `<span class="tabular">Prazo: ${esc(st.prazo)}</span>` : ""}
                        ${st.observacoes ? `<span>Obs.: ${esc(st.observacoes)}</span>` : ""}
                      </div>
                      ${pendingSug && !locked ? `
                        <div class="ev-step-suggestion-bar">
                          <span class="ev-step-sug-text tabular">${esc(sugProv || "Evidência detectada para conferência")}</span>
                          <div class="ev-step-sug-actions">
                            <button
                              type="button"
                              class="ev-confirm-btn"
                              ${isConfirming ? "disabled" : ""}
                              onclick="window.SCONT_EVENTOS.confirmSuggestion('${esc(row.id)}','${esc(st.id)}','${esc(pendingSug.id)}')"
                            >${isConfirming ? "Confirmando…" : "Confirmar etapa"}</button>
                            <button
                              type="button"
                              class="ck-btn quiet"
                              style="height:24px;font-size:11px;padding:0 8px;"
                              onclick="window.SCONT_EVENTOS.dismissSuggestion('${esc(pendingSug.id)}')"
                            >Ignorar</button>
                          </div>
                        </div>` : ""}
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
    const allRadar = getRadarAlertsRaw();
    const unstartedRadar = allRadar.filter((al) => !findEventForAlertKey(al.key));
    const activeEvents = ev.events.filter((x) => x.status === "ativo");
    const closedEvents = ev.events.filter((x) => x.status !== "ativo");
    const dilOpenCount = (window.SCONT_SILOMS_HUB?.getPendingDiligenciasSummary?.()?.openLogCount) || 0;

    const filterEvent = (x) => {
      if (!q) return true;
      return norm(`${x.numero_contrato} ${x.subtipo} ${x.titulo} ${x.responsavel_nome} ${x.sigad_oficio} ${x.siloms_doc_id} ${x.observacoes}`).includes(q);
    };

    const listEvents = (ev.filter === "ativos" ? activeEvents : (ev.filter === "concluidos" ? closedEvents : ev.events)).filter(filterEvent);
    const filteredRadar = allRadar.filter((al) => !q || norm(`${al.numero_contrato} ${al.empresa} ${al.tipo_alerta} ${al.resumo} ${al.fiscal}`).includes(q));
    const isDilLens = ev.filter === "diligencias";
    const isRadarLens = ev.filter === "radar";

    let selected = ev.events.find((x) => x.id === ev.selectedId) || listEvents[0] || activeEvents[0] || ev.events[0] || null;
    if (selected && !ev.selectedId && !isMobileViewport()) {
      ev.selectedId = selected.id;
    }

    const mobileShowDetail = !isDilLens && !isRadarLens && isMobileViewport() && ev.mobileDetailOpen && Boolean(selected);
    const dilHistoryHTML = isDilLens && window.SCONT_SILOMS_HUB?.renderDiligenciasHistoryHTML
      ? window.SCONT_SILOMS_HUB.renderDiligenciasHistoryHTML(ev.q)
      : "";

    return `
      <div class="ev-hub-root ${mobileShowDetail ? "is-mobile-detail" : ""} ${isDilLens || isRadarLens ? "is-full-width" : ""}">
        ${!mobileShowDetail ? `
          <div class="ev-list-col">
            <div class="ev-top-actions">
              <div class="sh-chips">
                <button type="button" class="filter-chip ${ev.filter === "ativos" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('ativos')">Ativos (${activeEvents.length})</button>
                <button type="button" class="filter-chip ${ev.filter === "radar" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('radar')">Radar acionável (${allRadar.length})</button>
                <button type="button" class="filter-chip ${ev.filter === "diligencias" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('diligencias')">Diligências (${dilOpenCount})</button>
                <button type="button" class="filter-chip ${ev.filter === "concluidos" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('concluidos')">Encerrados (${closedEvents.length})</button>
                <button type="button" class="filter-chip ${ev.filter === "todos" ? "active" : ""}" onclick="window.SCONT_EVENTOS.setFilter('todos')">Todos (${ev.events.length})</button>
              </div>
              <button type="button" class="ck-btn primary" onclick="window.SCONT_EVENTOS.toggleCreate(true)">+ Novo Rito</button>
            </div>

            <div class="ev-search-row">
              <input type="search" class="ck-input" placeholder="Buscar por contrato, rito, diligência, fiscal, responsável ou SIGAD…" value="${esc(ev.q)}" oninput="window.SCONT_EVENTOS.setQuery(this.value)" />
            </div>

            ${ev.creating ? renderCreateModalInlineHTML() : ""}

            ${ev.filter === "ativos" && unstartedRadar.length ? `
              <button type="button" class="sh-radar-hint-bar" onclick="window.SCONT_EVENTOS.setFilter('radar')">
                <span><strong>${unstartedRadar.length}</strong> alerta${unstartedRadar.length === 1 ? "" : "s"} no radar sem rito iniciado (prorrogação / reajuste)</span>
                <span class="sh-radar-hint-cta">Abrir radar ›</span>
              </button>` : ""}

            ${isDilLens ? dilHistoryHTML : ""}

            ${!isRadarLens && !isDilLens ? `
              <div class="ev-list-stack">
                ${!listEvents.length ? `
                  <div class="glass-card sh-empty">Nenhum rito contratual neste filtro. Abra o <strong>Radar acionável</strong> ou clique em <strong>+ Novo Rito</strong>.</div>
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

            ${isRadarLens ? `
              <div class="ev-list-stack">
                ${!filteredRadar.length ? `
                  <div class="glass-card sh-empty">Nenhum contrato com alerta de prorrogação ou reajuste no radar.</div>
                ` : filteredRadar.map((al) => {
                  const linkedEv = findEventForAlertKey(al.key);
                  const dilAtiva = al.diligenciaAtiva || window.SCONT_SILOMS_HUB?.getDiligenciaAtivaForContrato?.(al.numero_contrato, al.tipo_alerta);
                  return `
                    <article class="glass-card ev-radar-card">
                      <div class="ev-card-top">
                        <strong>${esc(al.numero_contrato)}</strong>
                        <span class="sh-pill ${al.urgencia === "err" ? "err" : "warn"}">${esc(al.tipo_alerta)}</span>
                        ${linkedEv ? `<span class="sh-pill info">Rito vinculado</span>` : `<span class="sh-pill">Sem rito</span>`}
                        ${dilAtiva ? `<span class="sh-pill ok">Diligência enviada</span>` : ""}
                      </div>
                      <div class="ev-card-next">${esc(al.resumo)}</div>
                      <div class="sh-ctt-meta">${esc(al.empresa || "")}${al.fiscal ? ` · Fiscal: ${esc(al.fiscal)}` : ""}${al.prazo ? ` · ${esc(al.prazo)}` : ""}</div>
                      <div class="ev-radar-foot" style="gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                        <button type="button" class="ck-btn quiet" style="height:28px;font-size:11.5px;" onclick="window.SCONT_SILOMS_HUB?.openContratoFromContext?.('${esc(al.numero_contrato)}','Ritos & Diligências')">Contrato</button>
                        <button type="button" class="ck-btn" style="height:28px;font-size:11.5px;" onclick="window.SCONT_SILOMS_HUB?.openComposeDil?.('${esc(al.key)}')">Notificar Fiscal</button>
                        ${linkedEv
                          ? `<button type="button" class="ck-btn primary" style="height:28px;font-size:11.5px;" onclick="window.SCONT_EVENTOS.openEventOrAlert('${esc(linkedEv.id)}')">Abrir rito ›</button>`
                          : `<button type="button" class="ck-btn primary" style="height:28px;font-size:11.5px;" onclick="window.SCONT_EVENTOS.startFromAlert('${esc(al.key)}')">Iniciar rito ›</button>`}
                      </div>
                    </article>`;
                }).join("")}
              </div>` : ""}
          </div>` : ""}

        ${(!isDilLens && !isRadarLens && (!isMobileViewport() || mobileShowDetail)) ? `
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
      window.SCONT_SILOMS_HUB.openMobileSection("ritos", { preserveRitoFilter: true });
    } else if (window.SCONT_SILOMS_HUB?.setSubtab) {
      window.SCONT_SILOMS_HUB.setSubtab("ritos");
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
      ev.links360 = [];
      ev.suggestions = [];
      ev.linksAvailable = true;
      ev.suggestionsAvailable = true;
      ev.confirmingIds = {};
    },
    init() {
      subscribe();
      return loadAll(false);
    },
    reload() { return loadAll(true); },
    getEvents() { return ev.events || []; },
    getNotificationSummary,
    getPendingSuggestions,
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
    confirmSuggestion,
    dismissSuggestion,
    confirmEntityLink,
    openLinkedEntity,
  };
})();
