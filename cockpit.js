(() => {
  "use strict";
  const OWNER_UUID = "6558cd89-1da1-4869-bd12-976fbd5f5db7";
  const STALE_SEC = 120;
  const DISMISSED_KEY = "scont_cockpit_dismissed_alerts_v1";
  const DECODE_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

  const cs = {
    authorized: false, userId: null, agent: null, jobs: [], logs: [], inbox: [],
    loadedOnce: false,
    view: "inbox",
    form: { rotina: "todas", allFlows: true, limit: "", despacho: "", headless: true },
    selectedIdsByJob: {},
    dismissed: new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]")),
    sheet: null,
    cmdOpen: false, cmdQuery: "", cmdIndex: 0,
    channel: null, pollTimer: null, tickTimer: null, missionTimer: null, keyBound: false, busy: false,
    lastDecoded: {},
    knownJobStates: {},
    toasts: [],
    slotCache: { topbar: "", banner: "", toolbar: "", body: "" },
  };

  const host = () => window.SCONT_COCKPIT_HOST || {};
  const sb = () => host().sb;
  const AI_MERIT_CACHE_KEY = "scont_cockpit_ai_merit_v1";

  function isOwnerAiAllowed() {
    return cs.userId === OWNER_UUID;
  }

  function getSilomsDirectUrl(al) {
    if (al && al.siloms_url && /^https?:\/\//i.test(al.siloms_url)) return al.siloms_url;
    if (al && al.doc_id) return `https://mac2.siloms.intraer/siloms_mac/servlet/aqs01093w?${encodeURIComponent(al.doc_id)}`;
    return "";
  }

  function getAiCacheKey(al) {
    return `${al?.doc_id || "?"}::${al?.data_etapa_anterior || "nodate"}`;
  }

  function loadAiMeritCache(al) {
    try {
      const store = JSON.parse(localStorage.getItem(AI_MERIT_CACHE_KEY) || "{}");
      return store[getAiCacheKey(al)] || null;
    } catch { return null; }
  }

  function saveAiMeritCache(al, data) {
    try {
      const store = JSON.parse(localStorage.getItem(AI_MERIT_CACHE_KEY) || "{}");
      store[getAiCacheKey(al)] = { ...data, cached_at: new Date().toISOString() };
      const keys = Object.keys(store);
      if (keys.length > 80) keys.slice(0, keys.length - 80).forEach((k) => delete store[k]);
      localStorage.setItem(AI_MERIT_CACHE_KEY, JSON.stringify(store));
    } catch {}
  }

  function buildAiContext(al, chosen) {
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || null;
    return {
      doc_id: al.doc_id,
      pag: al.pag,
      nome: al.nome,
      assunto: al.assunto,
      tipo_subprocesso: al.tipo_subprocesso || null,
      rotina: al.rotina || null,
      etapa_anterior: al.etapa_anterior,
      data_etapa_anterior: al.data_etapa_anterior,
      etapa_anterior_despacho: al.etapa_anterior_despacho || null,
      proxima_etapa: al.proxima_etapa,
      nes_processo: al.nes_processo || [],
      documentos_nomes: al.documentos_nomes || [],
      motivos_bloqueio: al.motivos_bloqueio || [],
      anexo_auditado: av ? { documento: av.documento, nes_pdf: av.nes_pdf, ne_divergente: av.ne_divergente, eh_email_valido: av.eh_email_valido } : null,
      destino_escolhido: chosen ? (chosen.destino_label || chosen.destino_perfil || "") : "",
    };
  }

  async function getAiEndpointAndHeaders() {
    const cfg = window.SCONT_CONFIG || {};
    const sessRes = await sb().auth.getSession();
    const token = sessRes?.data?.session?.access_token;
    if (!cfg.SUPABASE_URL || !token) throw new Error("Sessão autenticada indisponível.");
    return {
      url: `${cfg.SUPABASE_URL}/functions/v1/cockpit-ai`,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
        "apikey": cfg.SUPABASE_ANON_KEY || "",
      },
    };
  }

  async function runAiMeritAnalysis(al, chosen, btnEl) {
    if (!isOwnerAiAllowed()) return;
    const orig = btnEl ? btnEl.textContent : "";
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "Analisando mérito…"; }
    try {
      const { url, headers } = await getAiEndpointAndHeaders();
      const resp = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ mode: "analisar_merito", context: buildAiContext(al, chosen) }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || `Erro HTTP ${resp.status}`);
      saveAiMeritCache(al, json);
      renderSheet();
    } catch (err) {
      toast(`IA: ${err.message || err}`);
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = orig; }
    }
  }

  async function streamAiDespacho(al, chosen, taEl, btnEl) {
    if (!isOwnerAiAllowed() || !taEl) return;
    if (cs.sheet?.aiAbort) {
      try { cs.sheet.aiAbort.abort(); } catch {}
      cs.sheet.aiAbort = null;
    }
    const ac = new AbortController();
    if (cs.sheet) cs.sheet.aiAbort = ac;
    const origLabel = btnEl ? btnEl.textContent : "";
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = "Gerando…"; }
    taEl.value = "";
    if (cs.sheet) cs.sheet.draftDespacho = "";

    try {
      const { url, headers } = await getAiEndpointAndHeaders();
      const resp = await fetch(url, {
        method: "POST",
        headers,
        signal: ac.signal,
        body: JSON.stringify({ mode: "stream_despacho", context: buildAiContext(al, chosen) }),
      });
      if (!resp.ok || !resp.body) {
        let msg = `HTTP ${resp.status}`;
        try { const j = await resp.json(); if (j.error) msg = j.error; } catch {}
        throw new Error(msg);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buf = "";
      let full = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() || "";
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === "[DONE]") continue;
          try {
            const parsed = JSON.parse(raw);
            const parts = parsed?.candidates?.[0]?.content?.parts || [];
            for (const pt of parts) {
              if (pt.text) {
                full += pt.text;
                taEl.value = full;
                taEl.scrollTop = taEl.scrollHeight;
                if (cs.sheet) cs.sheet.draftDespacho = full;
              }
            }
          } catch {}
        }
      }
      taEl.value = full.trim();
      if (cs.sheet) cs.sheet.draftDespacho = taEl.value;
    } catch (err) {
      if (err.name !== "AbortError") toast(`Streaming IA: ${err.message || err}`);
    } finally {
      if (cs.sheet && cs.sheet.aiAbort === ac) cs.sheet.aiAbort = null;
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = origLabel; }
    }
  }
  const esc = (v) => host().esc ? host().esc(String(v ?? "")) : String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = (iso) => !iso ? "—" : (host().fmtDateTimeBR ? host().fmtDateTimeBR(iso) : new Date(iso).toLocaleString("pt-BR"));

  function ensureToastStack() {
    let stack = document.getElementById("ck-toast-stack");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "ck-toast-stack";
      stack.className = "ck-toast-stack";
      stack.setAttribute("aria-live", "polite");
      document.body.appendChild(stack);
    }
    return stack;
  }

  function renderToastStack(bumpedId = null) {
    const stack = ensureToastStack();
    stack.innerHTML = cs.toasts.map((t) => `
      <div class="ck-toast-item ${esc(t.level || "info")} ${t.id === bumpedId ? "bump" : ""}" data-ck-toast="${esc(t.id)}">
        ${t.count > 1 ? `<span class="ck-toast-badge tabular">${t.count}</span>` : ""}
        <div class="ck-toast-body">
          <div class="ck-toast-title">${esc(t.title)}</div>
          ${t.detail ? `<div class="ck-toast-detail">${esc(t.detail)}</div>` : ""}
        </div>
        ${t.actionLabel ? `<button type="button" class="ck-toast-act" data-ck-toast-act="${esc(t.id)}">${esc(t.actionLabel)}</button>` : ""}
        <button type="button" class="ck-toast-x" data-ck-toast-x="${esc(t.id)}" aria-label="Fechar">✕</button>
      </div>`).join("");
    stack.onclick = (e) => {
      const act = e.target.closest("[data-ck-toast-act]");
      if (act) {
        const item = cs.toasts.find((x) => x.id === act.dataset.ckToastAct);
        if (item?.onAction) item.onAction();
        removeToast(act.dataset.ckToastAct);
        return;
      }
      const cls = e.target.closest("[data-ck-toast-x]");
      if (cls) removeToast(cls.dataset.ckToastX);
    };
  }

  function removeToast(id) {
    const idx = cs.toasts.findIndex((t) => t.id === id);
    if (idx === -1) return;
    if (cs.toasts[idx].timer) clearTimeout(cs.toasts[idx].timer);
    cs.toasts.splice(idx, 1);
    renderToastStack();
  }

  function pushToast({ group = null, title, detail = "", level = "info", count = 1, actionLabel = "", onAction = null, ttl = 5200 }) {
    const existing = group ? cs.toasts.find((t) => t.group === group) : null;
    if (existing) {
      existing.count += count;
      existing.title = title;
      if (detail) existing.detail = detail;
      if (actionLabel) existing.actionLabel = actionLabel;
      if (onAction) existing.onAction = onAction;
      if (existing.timer) clearTimeout(existing.timer);
      existing.timer = setTimeout(() => removeToast(existing.id), ttl);
      renderToastStack(existing.id);
      return;
    }
    const id = `t_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry = { id, group, title, detail, level, count, actionLabel, onAction, timer: null };
    entry.timer = setTimeout(() => removeToast(id), ttl);
    cs.toasts.unshift(entry);
    while (cs.toasts.length > 3) {
      const old = cs.toasts.pop();
      if (old?.timer) clearTimeout(old.timer);
    }
    renderToastStack();
  }

  function toast(m) {
    if (host().ui?.tab === "cockpit") pushToast({ title: String(m || ""), level: "info", ttl: 3200 });
    else if (host().showToast) host().showToast(m);
  }

  function copyText(txt, okMsg) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(() => toast(okMsg)).catch(() => fallbackCopy(txt, okMsg));
    } else fallbackCopy(txt, okMsg);
  }
  function fallbackCopy(txt, okMsg) {
    const ta = document.createElement("textarea");
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast(okMsg); } catch {}
    ta.remove();
  }

  function relAge(iso) {
    if (!iso) return "sem sinal";
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return `há ${s}s`;
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)}h`;
    return `há ${Math.floor(s / 86400)}d`;
  }

  function minsLeft(iso) { return iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 60000)) : null; }
  function cleanTitle(raw) { return String(raw || "").replace(/\s+/g, " ").trim(); }

  function formatListPt(arr) {
    const list = (arr || []).map((x) => String(x || "").trim()).filter(Boolean);
    if (!list.length) return "";
    if (list.length === 1) return list[0];
    if (list.length === 2) return `${list[0]} e ${list[1]}`;
    return `${list.slice(0, -1).join(", ")} e ${list[list.length - 1]}`;
  }

  function parseDateLoose(val) {
    if (!val) return Number.MAX_SAFE_INTEGER;
    const s = String(val).trim();
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
    if (br) return new Date(`${br[3]}-${br[2]}-${br[1]}T${br[4] || "00"}:${br[5] || "00"}:00`).getTime();
    const t = new Date(s).getTime();
    return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
  }

  function dedupeItems(items) {
    const out = [], seen = new Set();
    (items || []).forEach((it) => {
      const key = String(it?.doc_id || it?.nr_documento || it?.nome || "");
      if (!key || !seen.has(key)) {
        if (key) seen.add(key);
        out.push(it);
      }
    });
    return out;
  }

  const SCONT_ACI2_KEY = "scont_aci2_perfil_override_v1";
  const SCONT_PERFIL_MAP_KEY = "scont_siloms_perfis_v1";
  const FISCAL_EMAIL_MAP_KEY = "scont_fiscal_email_by_doc_v1";
  const DEFAULT_PERFIL_MAP = {
    scont: "CONTRATOS",
    gestor: "GESTOR DE CONTRATOS",
    aci2: "ACI-2 - Conf. Contratos",
    fiscal: "FISCAL DE CONTRATO",
  };

  function syncDeviceAttribute() {
    try {
      const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
      const uaMobile = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || "");
      const narrow = window.innerWidth < 860;
      const isMobile = narrow || (coarse && uaMobile && window.innerWidth < 1024);
      document.documentElement.dataset.device = isMobile ? "mobile" : "desktop";
    } catch {}
  }
  syncDeviceAttribute();
  window.addEventListener("resize", syncDeviceAttribute, { passive: true });

  function getPerfilMap() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(SCONT_PERFIL_MAP_KEY) || "{}"); } catch {}
    // Migrar override antigo da ACI-2 se existir
    try {
      const legacyAci = (localStorage.getItem(SCONT_ACI2_KEY) || "").trim();
      if (legacyAci && !saved.aci2) saved.aci2 = legacyAci;
    } catch {}
    return {
      scont: String(saved.scont || "").trim() || DEFAULT_PERFIL_MAP.scont,
      gestor: String(saved.gestor || "").trim() || DEFAULT_PERFIL_MAP.gestor,
      aci2: String(saved.aci2 || "").trim() || DEFAULT_PERFIL_MAP.aci2,
      fiscal: String(saved.fiscal || "").trim() || DEFAULT_PERFIL_MAP.fiscal,
    };
  }
  function savePerfilMap(next) {
    try {
      const cur = getPerfilMap();
      const merged = {
        scont: String(next?.scont ?? cur.scont).trim() || DEFAULT_PERFIL_MAP.scont,
        gestor: String(next?.gestor ?? cur.gestor).trim() || DEFAULT_PERFIL_MAP.gestor,
        aci2: String(next?.aci2 ?? cur.aci2).trim() || DEFAULT_PERFIL_MAP.aci2,
        fiscal: String(next?.fiscal ?? cur.fiscal).trim() || DEFAULT_PERFIL_MAP.fiscal,
      };
      localStorage.setItem(SCONT_PERFIL_MAP_KEY, JSON.stringify(merged));
      localStorage.setItem(SCONT_ACI2_KEY, merged.aci2);
    } catch {}
  }
  function resetPerfilMap() {
    try {
      localStorage.removeItem(SCONT_PERFIL_MAP_KEY);
      localStorage.removeItem(SCONT_ACI2_KEY);
    } catch {}
  }
  function getAci2Perfil() { return getPerfilMap().aci2; }

  function getSavedFiscalEmail(docId) {
    try {
      const map = JSON.parse(localStorage.getItem(FISCAL_EMAIL_MAP_KEY) || "{}");
      return String(map[String(docId || "")] || "").trim();
    } catch { return ""; }
  }
  function saveFiscalEmail(docId, email) {
    try {
      const key = String(docId || "");
      if (!key) return;
      const map = JSON.parse(localStorage.getItem(FISCAL_EMAIL_MAP_KEY) || "{}");
      const v = String(email || "").trim();
      if (v) map[key] = v; else delete map[key];
      localStorage.setItem(FISCAL_EMAIL_MAP_KEY, JSON.stringify(map));
    } catch {}
  }

  function parsePerfilNaoEncontrado(msg) {
    const s = String(msg || "");
    const m = s.match(/PERFIL_NAO_ENCONTRADO::(\{[\s\S]*?\})(?:\s*\||$)/);
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch { return null; }
  }

  function buildFiscalEmailDraft(al) {
    const doc = al.doc_id || al.doc || "subprocesso";
    const obj = (al.objeto || al.titulo || al.nome || "").trim();
    const nes = Array.isArray(al.nes_processo) && al.nes_processo.length ? al.nes_processo.join(", ") : "";
    const pend = (al.motivo_curto || al.pendencia || "").trim();
    const assunto = `Subprocesso ${doc}${nes ? ` (${nes})` : ""} — acompanhamento no SILOMS`;
    const linhas = [
      "Bom dia,",
      "",
      `Acabei de encaminhar o subprocesso ${doc}${obj ? ` (${obj})` : ""}${nes ? `, referente à NE ${nes},` : ""} para a sua caixa no SILOMS.`,
    ];
    if (pend) {
      linhas.push(`Quando conseguir dar uma olhada, o ponto principal é: ${pend.replace(/\.$/, "")}.`);
    } else {
      linhas.push("Quando conseguir dar uma olhada, peço a gentileza de conferir e seguir com as providências por aí para não travar o andamento.");
    }
    linhas.push("", "Se precisar de algum documento ou esclarecimento da nossa parte, é só chamar.", "", "Um abraço,", "Subseção de Contratos — BASM");
    return {
      para: getSavedFiscalEmail(doc),
      assunto,
      corpo: linhas.join("\n"),
    };
  }

  function dispatchFiscalEmail(mail) {
    const para = String(mail?.para || "").trim();
    const assunto = String(mail?.assunto || "").trim();
    const corpo = String(mail?.corpo || "").trim();
    if (!para || !para.includes("@")) {
      toast("Informe um e-mail válido do Fiscal antes de enviar.");
      return false;
    }
    const mailto = `mailto:${encodeURIComponent(para)}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
    try { window.location.href = mailto; } catch {}
    copyText(`Para: ${para}\nAssunto: ${assunto}\n\n${corpo}`, "E-mail aberto e copiado (Zimbra direto na etapa 10D)");
    return true;
  }

  function appendSmartRouteActions(baseActions, al) {
    // Cabine é a tela do Gestor: destinos = Subseção de Contratos, ACI-2 e Fiscal de Contrato
    const pmap = getPerfilMap();
    const list = [];
    const seen = new Set();
    const bucket = (a) => {
      const p = String(a.destino_perfil || a.destino_label || "").toUpperCase();
      if (a.tipo === "smart_aci2" || /ACI/.test(p)) return "aci2";
      if (a.tipo === "smart_fiscal" || /FISCAL/.test(p)) return "fiscal";
      if (a.tipo === "smart_scont" || (/CONTRATOS|SCONT/.test(p) && !/GESTOR/.test(p))) return "scont";
      if (/GESTOR/.test(p)) return "gestor_skip";
      return a.tipo || p;
    };
    for (const raw of (Array.isArray(baseActions) ? baseActions : [])) {
      const a = { ...raw };
      const b = bucket(a);
      if (b === "gestor_skip") continue;
      if (b === "aci2") {
        a.despacho = "Encaminho para conferência";
        a.destino_perfil = pmap.aci2;
        a.destino_label = pmap.aci2;
        a.short_label = "ACI-2";
      } else if (b === "scont") {
        a.destino_perfil = pmap.scont;
        a.destino_label = "Subseção de Contratos";
        a.short_label = "Subseção de Contratos";
      } else if (b === "fiscal") {
        a.destino_perfil = pmap.fiscal;
        a.destino_label = pmap.fiscal;
        a.short_label = "Fiscal de Contrato";
      }
      if (!seen.has(b)) {
        seen.add(b);
        list.push(a);
      }
    }
    if (!seen.has("scont")) {
      list.unshift({
        tipo: "smart_scont",
        short_label: "Subseção de Contratos",
        titulo: "Subseção de Contratos",
        subtitulo: pmap.scont,
        destino_perfil: pmap.scont,
        destino_label: "Subseção de Contratos",
        precisa_inserir_etapa: true,
        despacho: "Encaminho à Subseção de Contratos para providências.",
      });
    }
    if (!seen.has("aci2")) {
      list.push({
        tipo: "smart_aci2",
        short_label: "ACI-2",
        titulo: "ACI-2",
        subtitulo: pmap.aci2,
        destino_perfil: pmap.aci2,
        destino_label: pmap.aci2,
        precisa_inserir_etapa: true,
        despacho: "Encaminho para conferência",
      });
    }
    if (!seen.has("fiscal")) {
      list.push({
        tipo: "smart_fiscal",
        short_label: "Fiscal de Contrato",
        titulo: "Fiscal de Contrato",
        subtitulo: "SILOMS + E-mail",
        destino_perfil: pmap.fiscal,
        destino_label: pmap.fiscal,
        precisa_inserir_etapa: true,
        despacho: "Encaminho ao Fiscal de Contrato para ciência e providências.",
      });
    }
    return list;
  }

  function buildCleanFallbackActions(al) {
    if (Array.isArray(al.acoes_sugeridas) && al.acoes_sugeridas.length) return appendSmartRouteActions(al.acoes_sugeridas, al);
    if (al.plano_acao) return appendSmartRouteActions([al.plano_acao], al);
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || {};
    const nesProc = formatListPt(al.nes_processo || []);
    const nesPdf = formatListPt(av.nes_pdf || []);
    let despacho = "Encaminho para conferência e regularização do comprovante de e-mail anexado neste subprocesso.";
    let titulo = "Comprovante de e-mail pendente";
    if (av.ne_divergente) {
      titulo = "Comprovante de e-mail de outro empenho";
      despacho = nesProc && nesPdf
        ? `Encaminho para correção do comprovante de e-mail anexado, pois o arquivo juntado refere-se à nota de empenho ${nesPdf}, divergindo da nota de empenho ${nesProc} deste subprocesso.`
        : "Encaminho para correção do comprovante de e-mail anexado, pois o arquivo juntado refere-se a nota de empenho diversa da deste subprocesso.";
    }
    return appendSmartRouteActions([{
      tipo: "devolver_secao",
      titulo,
      subtitulo: "Inserir Contratos no fluxo e devolver para correção",
      destino_perfil: "CONTRATOS",
      destino_label: "Subseção de Contratos",
      precisa_inserir_etapa: true,
      despacho,
      alegacao_origem: al.etapa_anterior_despacho || null,
    }], al);
  }

  function cleanReasonText(al) {
    if (Array.isArray(al.motivos_didaticos) && al.motivos_didaticos.length) return al.motivos_didaticos[0];
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || {};
    if (av.ne_divergente) {
      const p = formatListPt(al.nes_processo || []);
      const f = formatListPt(av.nes_pdf || []);
      if (p && f) return `O comprovante anexado cita ${f}, mas este processo trata de ${p}.`;
      return "O comprovante de e-mail anexado pertence a outra nota de empenho.";
    }
    const raw = (al.motivos_bloqueio && al.motivos_bloqueio[0]) || "Comprovação de e-mail pendente de conferência.";
    return raw.replace(/[\[\]']/g, "");
  }

  function agentStatus() {
    const a = cs.agent;
    if (!a || !a.last_heartbeat_at) return { code: "offline", label: "Base offline" };
    if ((Date.now() - new Date(a.last_heartbeat_at).getTime()) / 1000 > STALE_SEC) return { code: "offline", label: "Base sem sinal" };
    const m = { online: "Base online", busy: "Processando", waiting_auth: "Aguardando login", error: "Atenção na base", offline: "Base offline" };
    return { code: a.status || "online", label: m[a.status] || "Base online" };
  }

  function stLabel(s) {
    return ({ pending: "Na fila", claimed: "Iniciando", running: "Em andamento", awaiting_approval: "Aguardando aprovação", approved: "Aprovado", completed: "Concluído", failed: "Não concluído", cancelled: "Interrompido", expired: "Expirado" })[s] || s || "—";
  }

  function jobTitle(j) {
    const rot = ({ todas: j.params?.all_flows ? "Todos os fluxos" : "Empenhos", remessa: "Remessa inicial", autuacao: "Autuação ACI-2" })[j.params?.rotina] || "";
    const suf = rot ? ` · ${rot}` : "";
    if (j.plugin === "siloms") {
      if (j.action === "dispatch" && j.mode === "dry_run") return `Preparação de encaminhamento · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "dispatch" && j.mode === "execute") return `Encaminhamento realizado · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "run" && j.mode === "dry_run") return `Verificação SILOMS${suf}`;
      if (j.action === "run" && j.mode === "execute") return `Envio no SILOMS${suf}`;
      if (j.action === "forward") return `Encaminhamento SILOMS${suf}`;
      if (j.action === "scan") return `Consulta SILOMS${suf}`;
      if (j.action === "auth") return "Renovação de login SILOMS";
      if (j.action === "session_check") return "Checagem de sessão SILOMS";
    }
    if (j.plugin === "collector") return "Atualização do Painel SCONT";
    if (j.plugin === "system" && j.action === "ping") return "Teste de conexão da estação";
    if (j.plugin === "system" && j.action === "self_update") return "Atualização do agente";
    return "Operação na estação da base";
  }

  function diagnoseError(raw, job = null) {
    const t = String(raw || ""), low = t.toLowerCase();
    if (!t) return null;
    if (low.includes("siloms_cli.py auth") || (low.includes("sess") && (low.includes("expir") || low.includes("ausente") || low.includes("login")))) {
      return {
        level: "warn",
        title: "Sessão do SILOMS expirada",
        text: "Renove o login no iMac da base para voltar a auditar e encaminhar processos.",
        primary: { id: "siloms_auth", label: "Renovar login no iMac" },
        secondary: { id: "station", label: "Ver estação" },
      };
    }
    if (low.includes("407") || low.includes("proxy")) {
      return {
        level: "error",
        title: "Proxy INTRAER rejeitou a conexão",
        text: "Atualize a senha do proxy no Chaves do macOS e teste a conexão.",
        primary: { id: "ping", label: "Testar conexão" },
        secondary: { id: "copy_error", label: "Copiar diagnóstico" },
      };
    }
    if (low.includes("timeout") || low.includes("timed out") || low.includes("err_timed_out")) {
      return {
        level: "warn",
        title: "SILOMS demorou para responder",
        text: "Lentidão temporária na INTRAER. Você pode repetir a verificação imediatamente.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : { id: "verify", label: "Verificar novamente" },
        secondary: job ? { id: "open_job", label: "Ver detalhes", jobId: job.id } : null,
      };
    }
    if (low.includes("perfil") || low.includes("etapa") || low.includes("modal")) {
      return {
        level: "error",
        title: "Não foi possível ajustar a etapa no fluxo",
        text: "O SILOMS não confirmou a inserção da etapa. Tente novamente ou abra o diagnóstico técnico.",
        primary: job ? { id: "retry_job", label: "Repetir preparação", jobId: job.id } : null,
        secondary: { id: "copy_error", label: "Copiar diagnóstico" },
      };
    }
    return {
      level: "error",
      title: "Não foi possível concluir a operação",
      text: "A estação encontrou uma falha ao operar no SILOMS. Você pode tentar novamente ou abrir o diagnóstico técnico.",
      primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
      secondary: { id: "copy_error", label: "Copiar diagnóstico" },
    };
  }

  function getMissionModel(job, jobLogs) {
    const elapsedSec = Math.max(0, (Date.now() - new Date(job.created_at).getTime()) / 1000);
    const logsText = jobLogs.map((l) => String(l.message || "").toLowerCase()).join(" | ");
    const sum = job.preview_summary || {};
    const isAuth = job.action === "auth" || job.action === "session_check";
    const isDispatch = job.action === "dispatch" || job.action === "forward" || (job.action === "run" && job.mode === "execute");

    // 1. Etapas amigáveis (sem nenhum texto técnico de CLI)
    const steps = isAuth
      ? ["Conexão", "Login", "Validação"]
      : isDispatch
        ? ["Conexão", "Fluxo", "Despacho", "Confirmação"]
        : ["Conexão", "Caixa", "Anexos", "Resumo"];

    let stageKey = "scan";
    let stepIdx = 0;
    let title = "Verificando caixa no SILOMS";
    let subtitle = "Conectando com a estação da base…";

    if (job.status === "pending") {
      stageKey = "auth";
      stepIdx = 0;
      title = isDispatch ? "Preparando encaminhamento" : "Iniciando verificação";
      subtitle = "Aguardando a estação da base assumir a solicitação…";
    } else if (isAuth) {
      stageKey = "auth";
      stepIdx = elapsedSec < 4 ? 0 : 1;
      title = "Renovando acesso ao SILOMS";
      subtitle = "Aguardando confirmação de login no iMac da base…";
    } else if (isDispatch) {
      if (/inser|etapa|perfil|c[eé]lula|subse[cç][aã]o/.test(logsText)) {
        stageKey = "insert";
        stepIdx = 1;
        title = "Ajustando fluxo do subprocesso";
        subtitle = "Inserindo a Subseção de Contratos no roteiro de tramitação…";
      } else if (job.status === "claimed" || elapsedSec < 5) {
        stageKey = "auth";
        stepIdx = 0;
        title = "Acessando o subprocesso no SILOMS";
        subtitle = "Abrindo a sessão segura na INTRAER…";
      } else {
        stageKey = "dispatch";
        stepIdx = job.mode === "execute" ? 2 : 1;
        title = job.mode === "execute" ? "Encaminhando processo no SILOMS" : "Preparando encaminhamento";
        subtitle = job.mode === "execute" ? "Registrando o despacho e avançando a etapa…" : "Validando o roteiro e a etapa de destino…";
      }
    } else {
      // Varredura / Auditoria
      if (job.status === "claimed" || elapsedSec < 4) {
        stageKey = "auth";
        stepIdx = 0;
        title = "Conectando ao SILOMS";
        subtitle = "Validando a sessão segura na INTRAER…";
      } else if (/pdf|ocr|anexo|auditoria|comprovante/.test(logsText) || Number(sum.inspecionados) > 0 || elapsedSec >= 18) {
        stageKey = "scan";
        stepIdx = 2;
        title = "Conferindo anexos e empenhos";
        subtitle = "Verificando comprovantes de e-mail e pendências na caixa…";
      } else {
        stageKey = "scan";
        stepIdx = 1;
        title = "Consultando a caixa de processos";
        subtitle = "Lendo os subprocessos disponíveis no SILOMS…";
      }
    }

    // 2. Progresso real (usa contagem exata quando existir; caso contrário avança suavemente por etapa real)
    let pct = 8;
    let statusText = "";

    if (Number(sum.total_na_grid) > 0 && sum.inspecionados != null) {
      const cur = Math.min(Number(sum.inspecionados), Number(sum.total_na_grid));
      const tot = Number(sum.total_na_grid);
      pct = Math.min(96, Math.max(15, Math.round((cur / tot) * 92)));
      statusText = `${cur} de ${tot} processos conferidos`;
    } else {
      let parsed = null;
      for (const l of jobLogs) {
        const msg = String(l.message || "");
        const m = msg.match(/\b(\d{1,3})\s*(?:\/|de)\s*(\d{1,3})\b/i);
        if (m && Number(m[2]) > 0 && Number(m[1]) <= Number(m[2])) {
          const cur = Number(m[1]), tot = Number(m[2]);
          parsed = { pct: Math.min(95, Math.max(15, Math.round((cur / tot) * 92))), text: `${cur} de ${tot} processos conferidos` };
          break;
        }
      }
      if (parsed) {
        pct = parsed.pct;
        statusText = parsed.text;
      } else if (job.status === "pending") {
        pct = Math.min(14, Math.round(6 + elapsedSec * 1.5));
      } else if (job.status === "claimed") {
        pct = Math.min(22, Math.round(14 + elapsedSec * 1.6));
      } else {
        // Curva real assintótica suave (20% -> 92% conforme duração típica da INTRAER)
        const expectedSec = isDispatch ? 24 : 38;
        const norm = 1 - Math.exp(-elapsedSec / (expectedSec * 0.55));
        pct = Math.min(92, Math.max(18, Math.round(18 + norm * 74)));
      }
    }

    if (pct >= 84 && stepIdx < steps.length - 1) stepIdx = steps.length - 1;
    if (statusText) subtitle = statusText;

    return { stageKey, title, subtitle, steps, stepIdx, pct, elapsed: relAge(job.created_at) };
  }

  function stageIconHtml(stageKey) {
    if (stageKey === "auth") {
      return `
        <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M16 4L26 8.2v6.8c0 6-4 10.3-10 12.8C10 25.3 6 21 6 15V8.2L16 4Z" stroke="currentColor" stroke-width="1.7" fill="rgba(11,42,82,0.06)"/>
          <circle cx="16" cy="15" r="2.6" stroke="currentColor" stroke-width="1.6"/>
        </svg>
        <span class="ck-stage-sweep"></span>`;
    }
    if (stageKey === "insert") {
      return `
        <div class="ck-stage-float">
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <line x1="4" y1="16" x2="10" y2="16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            <line x1="22" y1="16" x2="28" y2="16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            <rect x="11" y="11" width="10" height="10" rx="3" stroke="currentColor" stroke-width="1.7" fill="rgba(11,42,82,0.08)"/>
            <path d="M16 13.5v5M13.5 16h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </div>`;
    }
    if (stageKey === "dispatch") {
      return `
        <div class="ck-stage-jet">
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <path d="M6 18.5L26 8l-5.5 18-3.8-5.4L6 18.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" fill="rgba(11,42,82,0.10)"/>
          </svg>
        </div>`;
    }
    return `
      <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <circle cx="16" cy="16" r="11.5" stroke="currentColor" stroke-width="1.4" opacity="0.28"/>
        <circle cx="16" cy="16" r="6.8" stroke="currentColor" stroke-width="1.3" opacity="0.45"/>
        <circle cx="16" cy="16" r="2" fill="currentColor"/>
      </svg>
      <div class="ck-stage-spin">
        <svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
          <path d="M16 16V4.5A11.5 11.5 0 0 1 26 10.2Z" fill="currentColor" opacity="0.22"/>
          <line x1="16" y1="16" x2="16" y2="4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
        </svg>
      </div>`;
  }

  function decodeElementText(el, key, target) {
    if (!el) return;
    const prev = cs.lastDecoded[key];
    cs.lastDecoded[key] = target;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !prev || prev === target) {
      if (el.textContent !== target) el.textContent = target;
      return;
    }
    const start = performance.now();
    const duration = 200;
    const step = (now) => {
      if (!el.isConnected) return;
      const p = Math.min(1, (now - start) / duration);
      const reveal = Math.floor(p * target.length);
      let out = "";
      for (let i = 0; i < target.length; i++) {
        const ch = target[i];
        if (i < reveal || ch === " " || ch === "·") out += ch;
        else out += DECODE_GLYPHS[(i + Math.floor(now / 32)) % DECODE_GLYPHS.length];
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(step);
      else el.textContent = target;
    };
    requestAnimationFrame(step);
  }

  function alertPriorityScore(al) {
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || {};
    if (al.remetente_categoria === "controle_interno") return 300;
    if (av.ne_divergente) return 220;
    if (al.alerta_sem_email) return 140;
    return 60;
  }

  function getActiveAlerts() {
    const scanJob = cs.jobs.find((j) =>
      j.plugin === "siloms" && j.action !== "dispatch" && j.preview_summary &&
      (Array.isArray(j.preview_summary.pendencias_acao) || Array.isArray(j.preview_summary.alertas))
    );
    if (!scanJob) return [];
    const scanTs = new Date(scanJob.created_at).getTime();
    const dispatchedAfter = new Set(
      cs.jobs
        .filter((j) => j.plugin === "siloms" && j.action === "dispatch" && j.mode === "execute" && j.status === "completed" && new Date(j.created_at).getTime() >= scanTs)
        .map((j) => String(j.params?.doc_id || ""))
    );
    const rawList = Array.isArray(scanJob.preview_summary.pendencias_acao) && scanJob.preview_summary.pendencias_acao.length
      ? scanJob.preview_summary.pendencias_acao
      : (scanJob.preview_summary.alertas || []);
    const seenDoc = new Set();
    return rawList
      .filter((al) => {
        const docId = String(al?.doc_id || "");
        if (!docId || seenDoc.has(docId)) return false;
        seenDoc.add(docId);
        return !dispatchedAfter.has(docId);
      })
      .map((al) => ({ key: `${scanJob.id}:${al.doc_id}`, job: scanJob, alert: al }))
      .filter((x) => !cs.dismissed.has(x.key))
      .sort((a, b) => {
        const diff = alertPriorityScore(b.alert) - alertPriorityScore(a.alert);
        if (diff !== 0) return diff;
        return parseDateLoose(a.alert.data_etapa_anterior) - parseDateLoose(b.alert.data_etapa_anterior);
      });
  }

  function getWaitingJobs() {
    const byKey = new Map();
    const list = [];
    cs.jobs.filter((j) => j.status === "awaiting_approval").forEach((j) => {
      const sig = j.action === "dispatch"
        ? `dispatch:${j.params?.doc_id || j.id}`
        : `batch:${j.plugin}`;
      if (byKey.has(sig)) {
        const kept = byKey.get(sig);
        kept._supersededIds = kept._supersededIds || [];
        kept._supersededIds.push(j.id);
        return;
      }
      j._supersededIds = [];
      byKey.set(sig, j);
      list.push(j);
    });
    return list.sort((a, b) => {
      const aRecentDispatch = a.action === "dispatch" && (Date.now() - new Date(a.created_at).getTime()) < 300000 ? 1 : 0;
      const bRecentDispatch = b.action === "dispatch" && (Date.now() - new Date(b.created_at).getTime()) < 300000 ? 1 : 0;
      if (aRecentDispatch !== bRecentDispatch) return bRecentDispatch - aRecentDispatch;
      const ta = a.expires_at ? new Date(a.expires_at).getTime() : Number.MAX_SAFE_INTEGER;
      const tb = b.expires_at ? new Date(b.expires_at).getTime() : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });
  }

  function getSortedInbox() {
    const rank = { P1: 1, P2: 2, P3: 3 };
    return [...(cs.inbox || [])].sort((a, b) => {
      const r = (rank[a.priority] || 4) - (rank[b.priority] || 4);
      if (r !== 0) return r;
      return parseDateLoose(a.due_date || a.received_at) - parseDateLoose(b.due_date || b.received_at);
    });
  }

  function notifyJobTransitions(jobs) {
    const firstSnap = Object.keys(cs.knownJobStates).length === 0;
    jobs.slice(0, 12).forEach((j) => {
      const prev = cs.knownJobStates[j.id];
      cs.knownJobStates[j.id] = j.status;
      if (firstSnap || !prev || prev === j.status) return;
      if (j.status === "awaiting_approval") {
        const cnt = dedupeItems(j.preview_items || []).length;
        pushToast({
          group: "subprocess_ready",
          level: "warn",
          count: Math.max(1, cnt),
          title: j.action === "dispatch" ? `Encaminhamento pronto · Doc ${j.params?.doc_id || ""}` : `${cnt} subprocesso(s) pronto(s) para envio`,
          detail: "Revise e confirme na Caixa da Cabine.",
          actionLabel: "Abrir",
          onAction: () => { cs.view = "inbox"; rerender(); },
        });
      } else if (j.status === "completed" && j.mode === "execute") {
        const cnt = dedupeItems(j.result_items || []).length || 1;
        pushToast({
          group: "subprocess_sent",
          level: "ok",
          count: cnt,
          title: `${cnt} subprocesso(s) encaminhado(s) no SILOMS`,
          detail: jobTitle(j),
          actionLabel: "Resumo",
          onAction: () => openSheet({ type: "job", data: j }),
        });
      } else if (j.status === "failed") {
        const d = diagnoseError(j.error_message, j);
        pushToast({
          group: "job_failed",
          level: "error",
          title: d?.title || "Operação não concluída",
          detail: d?.text || jobTitle(j),
          actionLabel: d?.primary?.id === "siloms_auth" ? "Login" : "Ver",
          onAction: () => {
            if (d?.primary?.id === "siloms_auth") enqueueJob("siloms", "auth", "read_only", {});
            else openSheet({ type: "job", data: j });
          },
        });
      }
    });
  }

  function dismissAlert(key) {
    cs.dismissed.add(key);
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(cs.dismissed).slice(-100))); } catch {}
    closeSheet();
    rerender();
    toast("Item arquivado da sua caixa");
  }

  function updateTabDot() {
    const dot = document.getElementById("ck-tab-dot");
    if (!dot) return;
    const st = agentStatus();
    dot.className = `cockpit-tab-dot ${st.code}`;
    dot.title = st.label;
  }

  function ensureTabMounted() {
    const inner = document.querySelector(".tab-bar-inner");
    if (!inner) return;
    inner.classList.add("has-cockpit");
    let btn = inner.querySelector('.tab-btn[data-tab="cockpit"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn cockpit-tab-btn";
      btn.dataset.tab = "cockpit";
      btn.setAttribute("onclick", "switchTab('cockpit')");
      btn.innerHTML = `<span class="cockpit-tab-dot offline" id="ck-tab-dot"></span><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg><span>Cabine</span>`;
      inner.appendChild(btn);
    }
    if (host().ui) btn.classList.toggle("active", host().ui.tab === "cockpit");
    updateTabDot();
  }

  function ensureOverlays() {
    if (!document.getElementById("ck-sheet-bg")) {
      const bg = document.createElement("div");
      bg.id = "ck-sheet-bg";
      bg.className = "ck-sheet-bg";
      bg.addEventListener("click", (e) => { if (e.target === bg) closeSheet(); });
      bg.innerHTML = `<div class="ck-sheet" role="dialog"><div class="ck-sheet-head"><div class="ck-sheet-title" id="ck-sheet-title">Detalhes</div><button type="button" class="close-circle" id="ck-sheet-close" aria-label="Fechar">✕</button></div><div class="ck-sheet-body" id="ck-sheet-body"></div></div>`;
      document.body.appendChild(bg);
      bg.querySelector("#ck-sheet-close").onclick = closeSheet;
    }
    if (!document.getElementById("ck-cmd-bg")) {
      const cmd = document.createElement("div");
      cmd.id = "ck-cmd-bg";
      cmd.className = "ck-cmd-bg";
      cmd.addEventListener("click", (e) => { if (e.target === cmd) closeCmd(); });
      cmd.innerHTML = `<div class="ck-cmd-box" role="dialog"><input id="ck-cmd-input" class="ck-cmd-input" type="text" placeholder="Buscar ação (ex.: verificar SILOMS, todos os fluxos, renovar login)..." autocomplete="off" /><div id="ck-cmd-list" class="ck-cmd-list"></div></div>`;
      document.body.appendChild(cmd);
      const inp = cmd.querySelector("#ck-cmd-input");
      inp.oninput = () => { cs.cmdQuery = inp.value; cs.cmdIndex = 0; renderCmdList(); };
      inp.onkeydown = (e) => {
        const items = filteredCmds();
        if (e.key === "ArrowDown") { e.preventDefault(); cs.cmdIndex = Math.min(items.length - 1, cs.cmdIndex + 1); renderCmdList(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); cs.cmdIndex = Math.max(0, cs.cmdIndex - 1); renderCmdList(); }
        else if (e.key === "Enter" && items[cs.cmdIndex]) { e.preventDefault(); const fn = items[cs.cmdIndex].run; closeCmd(); fn(); }
        else if (e.key === "Escape") { e.preventDefault(); closeCmd(); }
      };
      cmd.querySelector("#ck-cmd-list").onclick = (e) => {
        const b = e.target.closest("[data-cmd-idx]");
        if (!b) return;
        const item = filteredCmds()[Number(b.dataset.cmdIdx)];
        if (item) { closeCmd(); item.run(); }
      };
    }
    ensureToastStack();
  }

  function cmdItems() {
    return [
      { label: "Verificar caixa completa do SILOMS", cat: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "todas", all_flows: true, headless: cs.form.headless }) },
      { label: "Abrir login do SILOMS no iMac", cat: "SILOMS", run: () => enqueueJob("siloms", "auth", "read_only", {}) },
      { label: "Atualizar painel da seção agora", cat: "Painel", run: () => enqueueJob("collector", "sync", "read_only", {}) },
      { label: "Abrir Estação & Preferências", cat: "Sistema", run: () => openSheet({ type: "station" }) },
    ];
  }

  function filteredCmds() { const q = cs.cmdQuery.trim().toLowerCase(); return q ? cmdItems().filter((i) => `${i.label} ${i.cat}`.toLowerCase().includes(q)) : cmdItems(); }

  function renderCmdList() {
    const list = document.getElementById("ck-cmd-list");
    if (!list) return;
    const items = filteredCmds();
    list.innerHTML = items.length
      ? items.map((it, idx) => `<button type="button" class="ck-cmd-item ${idx === cs.cmdIndex ? "selected" : ""}" data-cmd-idx="${idx}"><span>${esc(it.label)}</span><span class="ck-cmd-cat">${esc(it.cat)}</span></button>`).join("")
      : `<div class="ck-empty" style="padding:18px;">Nenhum atalho encontrado.</div>`;
  }

  function openCmd() {
    if (!cs.authorized) return;
    ensureOverlays();
    cs.cmdOpen = true; cs.cmdQuery = ""; cs.cmdIndex = 0;
    const el = document.getElementById("ck-cmd-bg"), inp = document.getElementById("ck-cmd-input");
    if (el) el.classList.add("open");
    if (inp) { inp.value = ""; renderCmdList(); requestAnimationFrame(() => inp.focus()); }
  }
  function closeCmd() { cs.cmdOpen = false; const el = document.getElementById("ck-cmd-bg"); if (el) el.classList.remove("open"); }

  function openSheet(spec) {
    if (!cs.authorized) return;
    ensureOverlays();
    if (spec.type === "alert") {
      const actions = buildCleanFallbackActions(spec.data.alert || {});
      spec.actionIdx = 0;
      spec.draftDespacho = actions[0]?.despacho || "";
    }
    cs.sheet = spec;
    renderSheet();
    requestAnimationFrame(() => {
      const bg = document.getElementById("ck-sheet-bg");
      if (bg) bg.classList.add("open");
    });
  }
  function closeSheet() {
    if (cs.sheet?.aiAbort) { try { cs.sheet.aiAbort.abort(); } catch {} }
    cs.sheet = null;
    const bg = document.getElementById("ck-sheet-bg");
    if (bg) bg.classList.remove("open");
  }

  function runDiagAction(actionId, job = null) {
    if (actionId === "siloms_auth") return enqueueJob("siloms", "auth", "read_only", {});
    if (actionId === "ping") return enqueueJob("system", "ping", "read_only", {});
    if (actionId === "station") return openSheet({ type: "station" });
    if (actionId === "open_job" && job) return openSheet({ type: "job", data: job });
    if (actionId === "copy_error" && job?.error_message) return copyText(String(job.error_message), "Diagnóstico copiado");
    if (actionId === "retry_job" && job) {
      const mode = job.mode === "execute" ? "dry_run" : (job.mode || "dry_run");
      return enqueueJob(job.plugin, job.action, mode, job.params || {});
    }
    if (actionId === "verify") {
      const p = { rotina: "todas", all_flows: true, headless: cs.form.headless };
      if (cs.form.limit) p.limit = Number(cs.form.limit);
      if (cs.form.despacho.trim()) p.despacho = cs.form.despacho.trim();
      return enqueueJob("siloms", "run", "dry_run", p);
    }
  }

  function renderAlertSheet(spec) {
    const al = spec.data.alert || {};
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || null;
    const actions = buildCleanFallbackActions(al);
    const idx = Math.min(spec.actionIdx || 0, Math.max(0, actions.length - 1));
    const chosen = actions[idx] || actions[0];
    const neProc = formatListPt(al.nes_processo || []) || "";
    const nePdf = av && Array.isArray(av.nes_pdf) && av.nes_pdf.length ? formatListPt(av.nes_pdf) : "";
    const isNeDiv = !!(av && av.ne_divergente && neProc && nePdf);
    const isCtrl = al.remetente_categoria === "controle_interno";
    const motivoLimpo = cleanReasonText(al);
    const destLabel = chosen.destino_label || (chosen.destino_perfil === "CONTRATOS" ? "Subseção de Contratos" : chosen.destino_perfil) || "Próxima etapa";
    const silomsUrl = getSilomsDirectUrl(al);
    const aiMerit = isOwnerAiAllowed() ? loadAiMeritCache(al) : null;
    const tipoLabel = al.tipo_subprocesso ? String(al.tipo_subprocesso).replace("_", " ").toUpperCase() : "";
    const isFiscal = chosen.tipo === "smart_fiscal" || /FISCAL/i.test(chosen.destino_perfil || "");
    const fiscalMail = isFiscal ? (spec.fiscalMail || buildFiscalEmailDraft(al)) : null;

    const btnShortLabel = (act) => {
      if (act.short_label) return act.short_label;
      if (/CONTRATOS/i.test(act.destino_perfil || "") && !/GESTOR|ACI/i.test(act.destino_perfil || "")) return "Devolver à SCONT";
      return act.destino_label || act.titulo || "Encaminhar";
    };
    const btnHint = (act) => {
      if (act.tipo === "smart_aci2") return getAci2Perfil();
      if (act.tipo === "smart_gestor") return "Verifica etapa auto";
      if (act.tipo === "smart_fiscal") return "SILOMS + E-mail";
      return act.subtitulo || act.destino_label || "";
    };

    return `
      <div class="ck-as-head">
        <div class="ck-as-title">${esc(cleanTitle(al.nome || `Subprocesso ${al.doc_id}`))}</div>
        <div class="ck-as-meta-bar">
          <div class="ck-as-chips">
            ${tipoLabel ? `<span class="ck-as-chip type">${esc(tipoLabel)}</span>` : ""}
            <span class="ck-as-chip tabular">PAG ${esc(al.pag || "—")}</span>
            <span class="ck-as-chip tabular">#${esc(al.doc_id || "—")}</span>
          </div>
          ${silomsUrl ? `<a class="ck-siloms-pill" href="${esc(silomsUrl)}" target="_blank" rel="noopener noreferrer"><span>Abrir no SILOMS</span><svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3.5 8.5L8.5 3.5M8.5 3.5H4.25M8.5 3.5V7.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : ""}
        </div>
      </div>

      <div class="ck-modal-split">
        <div class="ck-modal-col">
          <div class="ck-as-alert ${isNeDiv || isCtrl ? "error" : "warn"}">
            <div class="ck-as-alert-title">${esc(chosen.titulo || "Atenção necessária")}</div>
            <div class="ck-as-alert-desc">${esc(motivoLimpo)}</div>
            ${isNeDiv ? `
              <div class="ck-as-diff">
                <div class="ck-as-diff-item"><span>No processo</span><strong class="tabular">${esc(neProc)}</strong></div>
                <span class="ck-as-diff-sep">≠</span>
                <div class="ck-as-diff-item bad"><span>No anexo</span><strong class="tabular">${esc(nePdf)}</strong></div>
              </div>` : ""}
          </div>

          <div class="ck-as-card">
            <div class="ck-as-grid">
              <div class="ck-as-cell">
                <span class="ck-as-k">Recebido de</span>
                <span class="ck-as-v">${esc(al.etapa_anterior || "—")}</span>
              </div>
              <div class="ck-as-cell">
                <span class="ck-as-k">Movimentado em</span>
                <span class="ck-as-v tabular">${esc(al.data_etapa_anterior || "—")}</span>
              </div>
              ${av?.documento ? `
                <div class="ck-as-cell">
                  <span class="ck-as-k">Anexo conferido</span>
                  <span class="ck-as-v">${esc(av.documento)}</span>
                </div>` : ""}
              ${neProc ? `
                <div class="ck-as-cell">
                  <span class="ck-as-k">Nota de empenho</span>
                  <span class="ck-as-v tabular">${esc(neProc)}</span>
                </div>` : ""}
            </div>
            ${al.etapa_anterior_despacho ? `
              <div class="ck-as-quote">
                <span class="ck-as-k">Despacho recebido</span>
                <p>“${esc(al.etapa_anterior_despacho)}”</p>
              </div>` : ""}
          </div>

          ${isOwnerAiAllowed() ? `
            <div class="ck-ai-card">
              <div class="ck-ai-head">
                <div class="ck-ai-title-wrap">
                  <span class="ck-ai-dot"></span>
                  <span class="ck-ai-title">Análise de Mérito</span>
                  ${aiMerit ? `<span class="ck-ai-pill ${aiMerit.tem_pendencia_real ? "error" : "ok"}">${aiMerit.tem_pendencia_real ? "Pendência real" : "Liberável"}</span>` : ""}
                </div>
                <button type="button" class="ck-btn quiet" id="ck-ai-merit-btn" style="height:26px;font-size:12px;">${aiMerit ? "Reanalisar" : "Analisar com IA"}</button>
              </div>
              ${aiMerit ? `
                <div class="ck-ai-body">${esc(aiMerit.resumo_merito || "")}</div>
                ${aiMerit.acao_sugerida ? `<div class="ck-ai-sug"><strong>Ação:</strong> ${esc(aiMerit.acao_sugerida)}</div>` : ""}
                ${aiMerit.despacho_saneador ? `<div style="margin-top:8px;"><button type="button" class="ck-btn" id="ck-ai-use-merit-desp" style="height:28px;font-size:12px;">Aplicar despacho sugerido</button></div>` : ""}
              ` : `<div class="ck-ai-hint">Avalia o mérito do processo sob demanda (com cache por movimentação).</div>`}
            </div>` : ""}
        </div>

        <div class="ck-modal-col">
          <div class="ck-dest-box">
            <div class="ck-dest-head">
              <span class="ck-dest-title">Encaminhar para</span>
              <button type="button" class="ck-btn quiet" id="ck-toggle-aci-remap" style="height:24px;font-size:11px;">Remapear caixas</button>
            </div>
            <div class="ck-dest-grid">
              ${actions.map((act, i) => `
                <button type="button" class="ck-dest-btn ${i === idx ? "active" : ""}" data-pick-action="${i}">
                  <span class="ck-dest-btn-label">${esc(btnShortLabel(act))}</span>
                  <span class="ck-dest-btn-hint">${esc(btnHint(act))}</span>
                </button>`).join("")}
            </div>
            ${spec.showAciRemap ? (() => {
              const pm = getPerfilMap();
              return `
              <div class="ck-remap-box">
                <div><strong>Nomes exatos das caixas no SILOMS</strong> (edite qualquer uma se mudar):</div>
                <div class="ck-remap-grid">
                  <div class="ck-remap-field"><label>Subseção de Contratos</label><input type="text" id="ck-map-scont" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.scont)}" /></div>
                  <div class="ck-remap-field"><label>Gestor de Contratos</label><input type="text" id="ck-map-gestor" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.gestor)}" /></div>
                  <div class="ck-remap-field"><label>ACI-2</label><input type="text" id="ck-map-aci2" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.aci2)}" /></div>
                  <div class="ck-remap-field"><label>Fiscal de Contrato</label><input type="text" id="ck-map-fiscal" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.fiscal)}" /></div>
                </div>
                <div class="ck-remap-row">
                  <button type="button" class="ck-btn quiet" id="ck-map-reset" style="height:28px;font-size:11.5px;">Restaurar padrões</button>
                  <button type="button" class="ck-btn primary" id="ck-aci-remap-save" style="height:28px;font-size:11.5px;">Salvar caixas</button>
                </div>
              </div>`;
            })() : ""}
          </div>

          <div class="ck-field">
            <div class="ck-as-field-head">
              <label class="ck-label" for="ck-draft-despacho" style="margin:0;">Despacho no SILOMS</label>
              ${isOwnerAiAllowed() ? `<button type="button" class="ck-ai-gen-btn" id="ck-ai-stream-btn">✨ Gerar com IA</button>` : ""}
            </div>
            <textarea id="ck-draft-despacho" class="ck-textarea" placeholder="Escreva o despacho ou gere com IA...">${esc(spec.draftDespacho ?? chosen.despacho ?? "")}</textarea>
          </div>

          ${isFiscal && fiscalMail ? `
            <div class="ck-fiscal-mail">
              <div class="ck-fiscal-mail-head">
                <span class="ck-fiscal-mail-title"><span class="ck-fiscal-mail-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg></span><span>E-mail para o Fiscal</span></span>
                <span class="ck-fiscal-badge">Zimbra direto na 10D</span>
              </div>
              <input type="email" id="ck-fiscal-mail-to" class="ck-input" style="height:34px;font-size:12.5px;" value="${esc(fiscalMail.para || "")}" placeholder="E-mail do fiscal (ex.: fulano@fab.mil.br)" />
              <input type="text" id="ck-fiscal-mail-subj" class="ck-input" style="height:32px;font-size:12px;" value="${esc(fiscalMail.assunto)}" />
              <textarea id="ck-fiscal-mail-body" class="ck-textarea" style="min-height:160px;">${esc(fiscalMail.corpo)}</textarea>
              <div class="ck-fiscal-mail-actions">
                <button type="button" class="ck-btn mail-primary" id="ck-send-fiscal-mail" style="flex:1;justify-content:center;">Encaminhar e-mail</button>
                <button type="button" class="ck-btn" id="ck-copy-fiscal-mail">Copiar</button>
              </div>
            </div>` : ""}
        </div>
      </div>

      <div class="ck-sheet-footer">
        <div class="ck-as-route-line">
          ${chosen.precisa_inserir_etapa
            ? `Insere <strong>${esc(destLabel)}</strong> se necessário e avança no SILOMS.`
            : `Avança diretamente para <strong>${esc(destLabel)}</strong>.`}
        </div>
        <div class="ck-as-actions">
          <button type="button" class="ck-btn primary" id="ck-prep-dispatch" style="flex:1;justify-content:center;">Preparar encaminhamento</button>
          <button type="button" class="ck-btn" id="ck-copy-dispatch">Copiar</button>
          <button type="button" class="ck-btn quiet" id="ck-dismiss-alert">Arquivar</button>
        </div>
      </div>
    `;
  }

  function renderJobSheet(job) {
    const d = job.error_message ? diagnoseError(job.error_message, job) : null;
    const pend = Array.isArray(job.preview_summary?.pendencias_acao) && job.preview_summary.pendencias_acao.length
      ? job.preview_summary.pendencias_acao
      : (job.preview_summary?.alertas || []);
    const items = dedupeItems(job.mode === "execute" ? (job.result_items || []) : (job.preview_items || []));
    const jobLogs = cs.logs.filter((l) => l.job_id === job.id).slice(0, 20);
    const active = ["pending", "claimed", "running"].includes(job.status);

    return `
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">
        <div>
          <div style="font-size:16px;font-weight:600;color:var(--text-title);">${esc(jobTitle(job))}</div>
          <div style="font-size:12px;color:var(--text-meta);margin-top:2px;" class="tabular">${esc(fmtDate(job.created_at))} · ${esc(stLabel(job.status))}</div>
        </div>
        ${active ? `<button type="button" class="ck-btn danger" id="ck-sheet-stop">Parar agora</button>` : ""}
      </div>

      ${d ? `<div class="ck-callout ${d.level === "error" ? "error" : ""}">
        <strong>${esc(d.title)}</strong><br>${esc(d.text)}
        <div class="ck-callout-actions">
          ${d.primary ? `<button type="button" class="ck-btn primary" data-diag-act="${esc(d.primary.id)}">${esc(d.primary.label)}</button>` : ""}
          ${d.secondary ? `<button type="button" class="ck-btn" data-diag-act="${esc(d.secondary.id)}">${esc(d.secondary.label)}</button>` : ""}
        </div>
      </div>` : ""}

      <div class="ck-kv">
        <div class="ck-kv-row"><span class="ck-kv-k">Status</span><span class="ck-kv-v">${esc(stLabel(job.status))}</span></div>
        ${job.preview_summary?.total_na_grid != null ? `<div class="ck-kv-row"><span class="ck-kv-k">Processos na caixa</span><span class="ck-kv-v tabular">${esc(job.preview_summary.total_na_grid)}</span></div>` : ""}
        ${job.preview_summary?.inspecionados != null ? `<div class="ck-kv-row"><span class="ck-kv-k">Auditados (PDF/OCR)</span><span class="ck-kv-v tabular">${esc(job.preview_summary.inspecionados)}</span></div>` : ""}
        <div class="ck-kv-row"><span class="ck-kv-k">${job.mode === "execute" ? "Encaminhados" : "Prontos para envio"}</span><span class="ck-kv-v tabular">${items.length}</span></div>
        ${pend.length ? `<div class="ck-kv-row"><span class="ck-kv-k">Atenção necessária</span><span class="ck-kv-v tabular" style="color:var(--amber);">${pend.length}</span></div>` : ""}
      </div>

      ${pend.length ? `
        <div class="ck-group">
          <div class="ck-group-label">Itens com ação sugerida</div>
          <div class="ck-list">
            ${pend.map((al, i) => `
              <div class="ck-mail-row" data-open-job-alert="${i}">
                <span class="ck-unread warn"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-sender">${esc(cleanTitle(al.nome || al.doc_id))}</div>
                  <div class="ck-mail-preview">${esc(cleanReasonText(al))}</div>
                </div>
                <span class="ck-chevron">›</span>
              </div>`).join("")}
          </div>
        </div>` : ""}

      ${items.length ? `
        <div class="ck-group">
          <div class="ck-group-label">${job.mode === "execute" ? "Encaminhados" : "Preparados"} (${items.length})</div>
          <div class="ck-list">
            ${items.slice(0, 30).map((it) => `
              <div class="ck-mail-row" style="cursor:default;">
                <span class="ck-unread ok"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-sender">${esc(cleanTitle(it.nome || it.assunto || it.doc_id))}</div>
                  <div class="ck-mail-preview">${it.etapa_inserida ? `Etapa inserida: ${esc(it.etapa_inserida)} · ` : ""}${it.proxima_etapa ? `Destino: ${esc(it.proxima_etapa)}` : `Doc ${esc(it.doc_id || "—")}`}${it.despacho ? ` · “${esc(it.despacho)}”` : ""}</div>
                </div>
              </div>`).join("")}
          </div>
        </div>` : ""}

      ${(jobLogs.length || job.error_message) ? `
        <details class="ck-debug-box">
          <summary>Diagnóstico técnico (debug · ${jobLogs.length} registro${jobLogs.length === 1 ? "" : "s"})</summary>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
            ${job.error_message ? `<div class="ck-log-line error"><div class="ck-log-meta"><span>ERRO BRUTO</span></div><div class="ck-log-msg">${esc(job.error_message)}</div></div>` : ""}
            ${jobLogs.map((l) => `<div class="ck-log-line ${esc(l.level)}"><div class="ck-log-meta"><span>${esc((l.plugin || "").toUpperCase())}</span><span class="tabular">${esc(fmtDate(l.created_at))}</span></div><div class="ck-log-msg">${esc(l.message)}</div></div>`).join("")}
          </div>
        </details>` : ""}
    `;
  }

  function renderStationSheet() {
    const a = cs.agent, st = agentStatus();
    const sh = a?.session_health?.siloms || {};
    const sessOk = !!sh.session_exists && (sh.session_age_hours == null || sh.session_age_hours < 8);
    const sessWarn = !!sh.session_exists && !sessOk;
    const sessTone = sessOk ? "ok" : (sessWarn ? "warn" : "error");
    const sessTxt = !sh.session_exists ? "Sessão ausente" : (sh.session_age_hours < 1 ? "SILOMS ativo" : `SILOMS há ${sh.session_age_hours}h`);
    const dotTone = st.tone || (st.online ? "online" : "offline");
    const cleanLogs = cs.logs.slice(0, 12);

    return `
      <div class="ck-st-hero">
        <div class="ck-st-hero-top">
          <div class="ck-st-id">
            <span class="ck-dot ${esc(dotTone)}" style="width:9px;height:9px;"></span>
            <div>
              <div class="ck-st-name">${esc(st.label || "Estação da Base")}</div>
              <div class="ck-st-meta">${esc(a?.os_version || "macOS Ventura")} · contato ${esc(relAge(a?.last_heartbeat_at))}</div>
            </div>
          </div>
          <span class="ck-st-badge ${sessTone}">${esc(sessTxt)}</span>
        </div>
      </div>

      <div class="ck-group">
        <div class="ck-group-label">Ações rápidas</div>
        <div class="ck-st-grid">
          <button type="button" class="ck-st-tile primary" data-st-act="siloms_auth">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
            <span class="ck-st-tile-title">Renovar SILOMS</span>
            <span class="ck-st-tile-sub">Login manual no iMac</span>
          </button>
          <button type="button" class="ck-st-tile" data-st-act="collector_sync">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg></span>
            <span class="ck-st-tile-title">Atualizar SCONT</span>
            <span class="ck-st-tile-sub">Sincronizar painel</span>
          </button>
          <button type="button" class="ck-st-tile" data-st-act="ping">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg></span>
            <span class="ck-st-tile-title">Testar conexão</span>
            <span class="ck-st-tile-sub">Ping na estação</span>
          </button>
          <button type="button" class="ck-st-tile" data-st-act="self_update">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg></span>
            <span class="ck-st-tile-title">Atualizar agente</span>
            <span class="ck-st-tile-sub">Baixar última versão</span>
          </button>
        </div>
      </div>

      <div class="ck-group">
        <div class="ck-group-label">Preferências da verificação</div>
        <div class="ck-st-card">
          <div class="ck-st-row">
            <div>
              <div class="ck-st-row-title">Executar em segundo plano</div>
              <div class="ck-st-row-sub">Mantém o navegador oculto durante a varredura</div>
            </div>
            <label class="ck-switch">
              <input id="ck-sh-headless" type="checkbox" ${cs.form.headless ? "checked" : ""} />
              <span class="ck-switch-track"></span>
            </label>
          </div>
          <div class="ck-st-row">
            <div>
              <div class="ck-st-row-title">Limite por varredura</div>
              <div class="ck-st-row-sub">Deixe vazio para verificar toda a caixa</div>
            </div>
            <input id="ck-sh-limit" class="ck-input tabular" style="width:84px;text-align:center;" type="number" min="1" max="50" placeholder="Todos" value="${esc(cs.form.limit)}" />
          </div>
          <div class="ck-st-row col">
            <label class="ck-st-row-title" for="ck-sh-despacho">Despacho padrão em lote</label>
            <input id="ck-sh-despacho" class="ck-input" type="text" placeholder="Vazio = usa o texto automático de cada rotina" value="${esc(cs.form.despacho)}" />
          </div>
        </div>
      </div>

      <details class="ck-debug-box">
        <summary>Atividade técnica (${cs.logs.length})</summary>
        <div class="ck-st-log-list">
          ${cleanLogs.map((l) => {
            const msg = String(l.message || "").replace(/^Executando\s+siloms_cli\.py\s+/i, "SILOMS · ");
            return `<div class="ck-st-log-item ${esc(l.level || "info")}">
              <div class="ck-st-log-top"><span>${esc((l.plugin || "estação").toUpperCase())}</span><span class="tabular">${esc(fmtDate(l.created_at))}</span></div>
              <div class="ck-st-log-text">${esc(msg.length > 140 ? msg.slice(0, 140) + "…" : msg)}</div>
            </div>`;
          }).join("") || `<div class="ck-st-row-sub" style="padding:8px 2px;">Sem eventos recentes.</div>`}
        </div>
      </details>
    `;
  }

  function renderSheet() {
    if (!cs.sheet) return;
    const titleEl = document.getElementById("ck-sheet-title");
    const bodyEl = document.getElementById("ck-sheet-body");
    if (!titleEl || !bodyEl) return;

    const closeHeaderBtn = document.querySelector(".ck-sheet-close-btn");
    if (closeHeaderBtn) {
      closeHeaderBtn.onclick = () => closeSheet();
    }

    if (cs.sheet.type === "alert") {
      const al = cs.sheet.data.alert || {};
      const actions = buildCleanFallbackActions(al);
      titleEl.textContent = al.remetente_categoria === "controle_interno" ? "Retorno do Controle Interno" : "Conferência & Encaminhamento";
      bodyEl.innerHTML = renderAlertSheet(cs.sheet);

      const ta = bodyEl.querySelector("#ck-draft-despacho");
      if (ta) ta.oninput = () => { cs.sheet.draftDespacho = ta.value; };

      bodyEl.querySelectorAll("[data-pick-action]").forEach((btn) => {
        btn.onclick = () => {
          const idx = Number(btn.dataset.pickAction);
          cs.sheet.actionIdx = idx;
          cs.sheet.draftDespacho = actions[idx]?.despacho || "";
          if (actions[idx]?.tipo === "smart_fiscal" && !cs.sheet.fiscalMail) {
            cs.sheet.fiscalMail = buildFiscalEmailDraft(al);
          }
          renderSheet();
        };
      });

      const prepBtn = bodyEl.querySelector("#ck-prep-dispatch");
      if (prepBtn) {
        prepBtn.onclick = () => {
          const chosen = actions[cs.sheet.actionIdx || 0] || actions[0];
          const despacho = (cs.sheet.draftDespacho || "").trim();
          if (!despacho) { toast("Escreva o despacho antes de preparar o envio."); return; }
          const docId = String(al.doc_id || "");
          closeSheet();
          enqueueJob("siloms", "dispatch", "dry_run", {
            doc_id: docId,
            despacho,
            add_perfil: chosen.destino_perfil || "",
            headless: cs.form.headless,
          });
        };
      }

      const copyBtn = bodyEl.querySelector("#ck-copy-dispatch");
      if (copyBtn) copyBtn.onclick = () => copyText((cs.sheet.draftDespacho || "").trim(), "Despacho copiado");

      const disBtn = bodyEl.querySelector("#ck-dismiss-alert");
      if (disBtn) disBtn.onclick = () => dismissAlert(cs.sheet.data.key);

      const aiMeritBtn = bodyEl.querySelector("#ck-ai-merit-btn");
      if (aiMeritBtn) {
        aiMeritBtn.onclick = () => {
          const chosen = actions[cs.sheet.actionIdx || 0] || actions[0];
          runAiMeritAnalysis(al, chosen, aiMeritBtn);
        };
      }

      const aiUseDesp = bodyEl.querySelector("#ck-ai-use-merit-desp");
      if (aiUseDesp && ta) {
        aiUseDesp.onclick = () => {
          const cached = loadAiMeritCache(al);
          if (cached?.despacho_saneador) {
            ta.value = cached.despacho_saneador;
            cs.sheet.draftDespacho = cached.despacho_saneador;
            toast("Despacho sugerido aplicado.");
          }
        };
      }

      const remapToggle = bodyEl.querySelector("#ck-toggle-aci-remap");
      if (remapToggle) {
        remapToggle.onclick = () => {
          cs.sheet.showAciRemap = !cs.sheet.showAciRemap;
          renderSheet();
        };
      }
      const remapSave = bodyEl.querySelector("#ck-aci-remap-save");
      if (remapSave) {
        remapSave.onclick = () => {
          savePerfilMap({
            scont: bodyEl.querySelector("#ck-map-scont")?.value,
            gestor: bodyEl.querySelector("#ck-map-gestor")?.value,
            aci2: bodyEl.querySelector("#ck-map-aci2")?.value,
            fiscal: bodyEl.querySelector("#ck-map-fiscal")?.value,
          });
          cs.sheet.showAciRemap = false;
          toast("Mapeamento de caixas do SILOMS atualizado.");
          renderSheet();
        };
      }
      const mapReset = bodyEl.querySelector("#ck-map-reset");
      if (mapReset) {
        mapReset.onclick = () => {
          resetPerfilMap();
          toast("Caixas restauradas para o padrão.");
          renderSheet();
        };
      }
      const fTo = bodyEl.querySelector("#ck-fiscal-mail-to");
      const fSubj = bodyEl.querySelector("#ck-fiscal-mail-subj");
      const fBody = bodyEl.querySelector("#ck-fiscal-mail-body");
      const syncFiscalMail = () => {
        if (!cs.sheet.fiscalMail) cs.sheet.fiscalMail = buildFiscalEmailDraft(al);
        if (fTo) {
          cs.sheet.fiscalMail.para = fTo.value.trim();
          saveFiscalEmail(al.doc_id, cs.sheet.fiscalMail.para);
        }
        if (fSubj) cs.sheet.fiscalMail.assunto = fSubj.value;
        if (fBody) cs.sheet.fiscalMail.corpo = fBody.value;
      };
      if (fTo) fTo.oninput = syncFiscalMail;
      if (fSubj) fSubj.oninput = syncFiscalMail;
      if (fBody) fBody.oninput = syncFiscalMail;
      const sendFiscalBtn = bodyEl.querySelector("#ck-send-fiscal-mail");
      if (sendFiscalBtn) {
        sendFiscalBtn.onclick = () => {
          syncFiscalMail();
          dispatchFiscalEmail(cs.sheet.fiscalMail || buildFiscalEmailDraft(al));
        };
      }
      const copyFiscalBtn = bodyEl.querySelector("#ck-copy-fiscal-mail");
      if (copyFiscalBtn) {
        copyFiscalBtn.onclick = () => {
          syncFiscalMail();
          const m = cs.sheet.fiscalMail || buildFiscalEmailDraft(al);
          copyText(`${m.para ? `Para: ${m.para}\n` : ""}Assunto: ${m.assunto}\n\n${m.corpo}`, "E-mail para o Fiscal copiado");
        };
      }

      const aiStreamBtn = bodyEl.querySelector("#ck-ai-stream-btn");
      if (aiStreamBtn && ta) {
        aiStreamBtn.onclick = () => {
          const chosen = actions[cs.sheet.actionIdx || 0] || actions[0];
          streamAiDespacho(al, chosen, ta, aiStreamBtn);
        };
      }

    } else if (cs.sheet.type === "job") {
      titleEl.textContent = "Resumo da Operação";
      bodyEl.innerHTML = renderJobSheet(cs.sheet.data);
      const stopBtn = bodyEl.querySelector("#ck-sheet-stop");
      if (stopBtn) stopBtn.onclick = () => { cancelJob(cs.sheet.data.id); closeSheet(); };
      bodyEl.querySelectorAll("[data-diag-act]").forEach((btn) => {
        btn.onclick = () => {
          const act = btn.dataset.diagAct;
          const job = cs.sheet.data;
          if (act !== "copy_error") closeSheet();
          runDiagAction(act, job);
        };
      });
      bodyEl.querySelectorAll("[data-open-job-alert]").forEach((el) => {
        el.onclick = () => {
          const list = cs.sheet.data.preview_summary?.pendencias_acao?.length
            ? cs.sheet.data.preview_summary.pendencias_acao
            : (cs.sheet.data.preview_summary?.alertas || []);
          const al = list[Number(el.dataset.openJobAlert)];
          if (al) openSheet({ type: "alert", data: { key: `${cs.sheet.data.id}:${al.doc_id}`, job: cs.sheet.data, alert: al } });
        };
      });

    } else if (cs.sheet.type === "station") {
      titleEl.textContent = "Estação da Base & Preferências";
      bodyEl.innerHTML = renderStationSheet();
      const dp = bodyEl.querySelector("#ck-sh-despacho");
      if (dp) dp.oninput = () => (cs.form.despacho = dp.value);
      const lm = bodyEl.querySelector("#ck-sh-limit");
      if (lm) lm.oninput = () => (cs.form.limit = lm.value);
      const hd = bodyEl.querySelector("#ck-sh-headless");
      if (hd) hd.onchange = () => (cs.form.headless = hd.checked);
      bodyEl.querySelectorAll("[data-st-act]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.stAct;
          if (k === "siloms_auth") enqueueJob("siloms", "auth", "read_only", {});
          else if (k === "collector_sync") enqueueJob("collector", "sync", "read_only", {});
          else if (k === "ping") enqueueJob("system", "ping", "read_only", {});
          else if (k === "self_update") enqueueJob("system", "self_update", "read_only", {});
        };
      });
    }
  }

  function bindKeys() {
    if (cs.keyBound) return;
    cs.keyBound = true;
    document.addEventListener("keydown", (e) => {
      if (!cs.authorized) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); cs.cmdOpen ? closeCmd() : openCmd(); }
      else if (e.key === "Escape") { if (cs.cmdOpen) closeCmd(); else if (cs.sheet) closeSheet(); }
    });
  }

  const SCONT_COCKPIT_SWR_KEY = "scont_cockpit_swr_v1";
  let _refreshInFlight = null;
  let _refreshDebounceTimer = null;
  let _lastRefreshAt = 0;

  function hydrateCockpitCache() {
    try {
      const raw = localStorage.getItem(SCONT_COCKPIT_SWR_KEY);
      if (!raw) return false;
      const snap = JSON.parse(raw);
      if (!snap || typeof snap !== "object") return false;
      if (snap.agent) cs.agent = snap.agent;
      if (Array.isArray(snap.jobs)) cs.jobs = snap.jobs;
      if (Array.isArray(snap.logs)) cs.logs = snap.logs;
      if (Array.isArray(snap.inbox)) cs.inbox = snap.inbox;
      cs.loadedOnce = true;
      cs.jobs.forEach((job) => {
        if (job.status === "awaiting_approval" && Array.isArray(job.preview_items) && !cs.selectedIdsByJob[job.id]) {
          cs.selectedIdsByJob[job.id] = new Set(dedupeItems(job.preview_items).map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean));
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function persistCockpitCache() {
    try {
      localStorage.setItem(SCONT_COCKPIT_SWR_KEY, JSON.stringify({
        ts: Date.now(),
        agent: cs.agent,
        jobs: (cs.jobs || []).slice(0, 25),
        logs: (cs.logs || []).slice(0, 40),
        inbox: (cs.inbox || []).slice(0, 40),
      }));
    } catch {}
  }

  function scheduleRefresh(delayMs = 450) {
    if (_refreshDebounceTimer) clearTimeout(_refreshDebounceTimer);
    _refreshDebounceTimer = setTimeout(() => {
      _refreshDebounceTimer = null;
      refresh(true);
    }, delayMs);
  }

  function bindSpeculativeTabPrefetch() {
    const btn = document.querySelector('.tab-btn[data-tab="cockpit"]');
    if (!btn || btn.dataset.prefetchBound) return;
    btn.dataset.prefetchBound = "1";
    const prefetch = () => {
      if (!cs.authorized || document.hidden) return;
      if (Date.now() - _lastRefreshAt > 15000) refresh(true);
    };
    btn.addEventListener("pointerenter", prefetch, { passive: true });
    btn.addEventListener("focus", prefetch, { passive: true });
  }

  async function refresh(silent = true) {
    if (!cs.authorized || !sb()) return;
    if (_refreshInFlight) return _refreshInFlight;
    _refreshInFlight = (async () => {
      try {
        const [a, j, l, i] = await Promise.all([
          sb().from("cockpit_agent_status").select("*").order("last_heartbeat_at", { ascending: false }).limit(1),
          sb().from("cockpit_jobs").select("*").order("created_at", { ascending: false }).limit(25),
          sb().from("cockpit_logs").select("*").order("created_at", { ascending: false }).limit(80),
          sb().from("cockpit_inbox").select("*").order("received_at", { ascending: false, nullsFirst: false }).limit(40),
        ]);
        if (!a.error) cs.agent = (a.data && a.data[0]) || null;
        if (!j.error) cs.jobs = j.data || [];
        if (!l.error) cs.logs = l.data || [];
        if (!i.error) cs.inbox = i.data || [];
        cs.loadedOnce = true;
        notifyJobTransitions(cs.jobs);
        cs.jobs.forEach((job) => {
          if (job.status === "awaiting_approval" && Array.isArray(job.preview_items) && !cs.selectedIdsByJob[job.id]) {
            cs.selectedIdsByJob[job.id] = new Set(dedupeItems(job.preview_items).map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean));
          }
        });
        _lastRefreshAt = Date.now();
        persistCockpitCache();
        updateTabDot();
        if (cs.sheet && cs.sheet.type !== "alert") renderSheet();
        rerender();
        if (!silent) toast("Atualizado");
      } catch (err) {
        cs.loadedOnce = true;
        if (!silent) toast("Não foi possível atualizar");
        console.error("[cockpit]", err);
      } finally {
        _refreshInFlight = null;
      }
    })();
    return _refreshInFlight;
  }

  function syncMissionTimer() {
    const hasActive = cs.jobs.some((j) => ["pending", "claimed", "running"].includes(j.status));
    if (hasActive && host().ui?.tab === "cockpit") {
      if (!cs.missionTimer) {
        cs.missionTimer = setInterval(() => {
          if (host().ui?.tab !== "cockpit") { clearInterval(cs.missionTimer); cs.missionTimer = null; return; }
          patchActiveMissionBanner();
        }, 900);
      }
    } else if (cs.missionTimer) {
      clearInterval(cs.missionTimer);
      cs.missionTimer = null;
    }
  }

  function patchActiveMissionBanner() {
    const active = cs.jobs.find((j) => ["pending", "claimed", "running"].includes(j.status));
    const banner = document.getElementById("ck-mission-banner");
    if (!active || !banner || banner.dataset.jobId !== String(active.id)) return false;

    const jobLogs = cs.logs.filter((l) => l.job_id === active.id);
    const m = getMissionModel(active, jobLogs);

    const iconEl = banner.querySelector("[data-m-icon]");
    if (iconEl && iconEl.dataset.stage !== m.stageKey) {
      iconEl.dataset.stage = m.stageKey;
      iconEl.innerHTML = stageIconHtml(m.stageKey);
    }

    const titleEl = banner.querySelector("[data-m-title]");
    if (titleEl && titleEl.dataset.val !== m.title) {
      titleEl.dataset.val = m.title;
      decodeElementText(titleEl, "mission-title", m.title);
    }

    const subEl = banner.querySelector("[data-m-sub]");
    if (subEl && subEl.textContent !== m.subtitle) subEl.textContent = m.subtitle;

    const fillEl = banner.querySelector("[data-m-fill]");
    if (fillEl) fillEl.style.transform = `scaleX(${Math.max(0.05, Math.min(1, m.pct / 100))}) translateZ(0)`;

    const pctEl = banner.querySelector("[data-m-pct]");
    if (pctEl) pctEl.textContent = `${m.pct}%`;

    const footEl = banner.querySelector("[data-m-foot]");
    if (footEl) footEl.textContent = m.elapsed;

    banner.querySelectorAll("[data-m-step]").forEach((el) => {
      const idx = Number(el.dataset.mStep);
      el.classList.toggle("done", idx < m.stepIdx);
      el.classList.toggle("active", idx === m.stepIdx);
    });
    return true;
  }

  function rerender() {
    if (host().ui?.tab !== "cockpit") { syncMissionTimer(); return; }
    const c = document.getElementById("app-content");
    if (!c) return;
    let root = c.querySelector("#ck-root");
    if (!root) {
      cs.slotCache = { topbar: "", banner: "", toolbar: "", body: "" };
      c.innerHTML = `<div class="scroll-view"><div class="view-inner">${render()}</div></div>`;
      afterRender();
      return;
    }

    const parts = buildViewParts();

    const topEl = root.querySelector("#ck-slot-topbar");
    if (topEl && parts.topbar !== cs.slotCache.topbar) {
      cs.slotCache.topbar = parts.topbar;
      topEl.innerHTML = parts.topbar;
      const pillLabel = topEl.querySelector("[data-station-label]");
      if (pillLabel) decodeElementText(pillLabel, "station-label", parts.stationLabel);
    }

    const banEl = root.querySelector("#ck-slot-banner");
    if (banEl) {
      const active = cs.jobs.find((j) => ["pending", "claimed", "running"].includes(j.status));
      const existingMission = banEl.querySelector("#ck-mission-banner");
      if (active && existingMission && existingMission.dataset.jobId === String(active.id)) {
        patchActiveMissionBanner();
      } else if (parts.banner !== cs.slotCache.banner) {
        cs.slotCache.banner = parts.banner;
        banEl.innerHTML = parts.banner;
      }
    }

    const toolEl = root.querySelector("#ck-slot-toolbar");
    if (toolEl && parts.toolbar !== cs.slotCache.toolbar) {
      cs.slotCache.toolbar = parts.toolbar;
      toolEl.innerHTML = parts.toolbar;
      bindScopeSelect(root);
    }

    const bodyEl = root.querySelector("#ck-slot-body");
    if (bodyEl && parts.body !== cs.slotCache.body) {
      cs.slotCache.body = parts.body;
      bodyEl.innerHTML = parts.body;
    }

    syncMissionTimer();
  }

  function subscribe() {
    if (cs.channel || !sb()) return;
    cs.channel = sb().channel("cockpit-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, () => scheduleRefresh(450))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_jobs" }, () => scheduleRefresh(350))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cockpit_logs" }, () => scheduleRefresh(600))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_inbox" }, () => scheduleRefresh(450))
      .subscribe();
    if (!cs.pollTimer) cs.pollTimer = setInterval(() => { if (cs.authorized && !document.hidden && (host().ui?.tab === "cockpit" || cs.sheet)) refresh(true); }, 12000);
    if (!cs.tickTimer) cs.tickTimer = setInterval(updateTabDot, 15000);
  }

  async function enqueueJob(plugin, action, mode, params) {
    if (!cs.authorized || cs.busy) return;
    if (mode === "execute") { toast("Faça a verificação prévia antes de enviar."); return; }
    cs.busy = true;
    try {
      const { error } = await sb().from("cockpit_jobs").insert({ created_by: cs.userId, plugin, action, mode, params: params || {} });
      if (error) throw error;
      pushToast({ group: "enqueue", title: "Solicitação enviada à estação", detail: "Acompanhe o progresso na barra acima.", level: "info", ttl: 3200 });
      await refresh(true);
    } catch (err) {
      pushToast({ group: "enqueue_err", title: "Não foi possível enviar o comando", detail: String(err.message || err), level: "error" });
    } finally { cs.busy = false; }
  }

  async function approveJob(jobId) {
    if (!cs.authorized || cs.busy) return;
    const selected = Array.from(cs.selectedIdsByJob[jobId] || []);
    if (!selected.length) { toast("Selecione pelo menos um processo."); return; }
    if (!window.confirm(`Confirmar envio REAL no SILOMS para ${selected.length} processo(s)?`)) return;
    cs.busy = true;
    try {
      const { error } = await sb().rpc("cockpit_approve_and_enqueue_execute", { p_dry_run_job_id: jobId, p_selected_ids: selected });
      if (error) throw error;
      const dupIds = (getWaitingJobs().find((x) => x.id === jobId)?._supersededIds) || [];
      for (const oldId of dupIds) { try { await sb().rpc("cockpit_cancel_job", { p_job_id: oldId }); } catch {} }
      pushToast({ group: "subprocess_dispatching", count: selected.length, title: `Encaminhando ${selected.length} processo(s) no SILOMS`, detail: "Acompanhe o progresso na barra superior.", level: "info" });
      await refresh(true);
    } catch (err) {
      pushToast({ group: "approve_err", title: "Erro ao aprovar envio", detail: String(err.message || err), level: "error" });
    } finally { cs.busy = false; }
  }

  async function cancelJob(jobId) {
    if (!cs.authorized || cs.busy) return;
    cs.busy = true;
    try {
      const dupIds = (getWaitingJobs().find((x) => x.id === jobId)?._supersededIds) || [];
      const { error } = await sb().rpc("cockpit_cancel_job", { p_job_id: jobId });
      if (error) throw error;
      for (const oldId of dupIds) { try { await sb().rpc("cockpit_cancel_job", { p_job_id: oldId }); } catch {} }
      pushToast({ group: "stop_job", title: "Parada solicitada", detail: "A estação interromperá a operação atual.", level: "warn" });
      await refresh(true);
    } catch (err) {
      pushToast({ group: "stop_err", title: "Não foi possível parar", detail: String(err.message || err), level: "error" });
    } finally { cs.busy = false; }
  }

  function renderSkeletonView() {
    return `<div class="ck-list">
      ${[1, 2, 3].map(() => `<div class="ck-skel-card">
        <div class="ck-skel ck-skel-dot"></div>
        <div class="ck-skel-lines">
          <div class="ck-skel ck-skel-line w-60"></div>
          <div class="ck-skel ck-skel-line w-85"></div>
          <div class="ck-skel ck-skel-line w-40"></div>
        </div>
      </div>`).join("")}
    </div>`;
  }

  function renderBanner(st) {
    const active = cs.jobs.find((j) => ["pending", "claimed", "running"].includes(j.status));
    if (active) {
      const jobLogs = cs.logs.filter((l) => l.job_id === active.id);
      const m = getMissionModel(active, jobLogs);
      return `<div class="ck-banner mission" id="ck-mission-banner" data-job-id="${esc(active.id)}">
        <div class="ck-mission-head">
          <div class="ck-mission-lead">
            <div class="ck-stage-icon" data-m-icon data-stage="${esc(m.stageKey)}">${stageIconHtml(m.stageKey)}</div>
            <div class="ck-mission-titles">
              <div class="ck-mission-title" data-m-title data-val="${esc(m.title)}">${esc(m.title)}</div>
              <div class="ck-mission-sub" data-m-sub>${esc(m.subtitle)}</div>
            </div>
          </div>
          <div class="ck-banner-actions">
            <button type="button" class="ck-btn" data-open-job="${esc(active.id)}">Detalhes</button>
            <button type="button" class="ck-btn danger" data-ck-cancel="${esc(active.id)}">Parar</button>
          </div>
        </div>
        <div class="ck-progress-wrap">
          <div class="ck-progress-row">
            <div class="ck-progress-track">
              <div class="ck-progress-fill" data-m-fill style="transform:scaleX(${Math.max(0.05, m.pct / 100)}) translateZ(0);"></div>
              <div class="ck-progress-sheen"></div>
            </div>
            <span class="ck-progress-pct" data-m-pct>${m.pct}%</span>
          </div>
          <div class="ck-steps">
            <div class="ck-step-list">
              ${m.steps.map((s, idx) => `<span class="ck-step ${idx < m.stepIdx ? "done" : (idx === m.stepIdx ? "active" : "")}" data-m-step="${idx}"><span class="ck-step-dot"></span>${esc(s)}</span>`).join("")}
            </div>
            <span class="ck-mission-foot" data-m-foot>${esc(m.elapsed)}</span>
          </div>
        </div>
      </div>`;
    }
    if (st.code === "offline") {
      return `<div class="ck-banner error">
        <div class="ck-banner-text"><strong>Estação da base sem sinal</strong>O iMac não responde há mais de 2 minutos. Verifique se está ligado na INTRAER.</div>
        <div class="ck-banner-actions">
          <button type="button" class="ck-btn" data-ck-act="ping">Testar conexão</button>
          <button type="button" class="ck-btn" data-ck-act="station">Ver estação</button>
        </div>
      </div>`;
    }
    const latest = cs.jobs[0];
    if (latest && latest.status === "failed" && latest.error_message) {
      const d = diagnoseError(latest.error_message, latest);
      if (d) {
        return `<div class="ck-banner ${d.level === "error" ? "error" : ""}">
          <div class="ck-banner-text"><strong>${esc(d.title)}</strong>${esc(d.text)}</div>
          <div class="ck-banner-actions">
            ${d.primary ? `<button type="button" class="ck-btn primary" data-banner-diag="${esc(d.primary.id)}" data-banner-job="${esc(latest.id)}">${esc(d.primary.label)}</button>` : ""}
            ${d.secondary ? `<button type="button" class="ck-btn" data-banner-diag="${esc(d.secondary.id)}" data-banner-job="${esc(latest.id)}">${esc(d.secondary.label)}</button>` : `<button type="button" class="ck-btn" data-open-job="${esc(latest.id)}">Ver detalhes</button>`}
          </div>
        </div>`;
      }
    }
    return "";
  }

  function renderWaitingSection(job) {
    const items = dedupeItems(Array.isArray(job.preview_items) ? job.preview_items : []);
    const sel = cs.selectedIdsByJob[job.id] || new Set();
    const mins = minsLeft(job.expires_at);
    const isDispatch = job.action === "dispatch";
    return `
      <section class="ck-group">
        <div class="ck-group-head">
          <span class="ck-group-label">${isDispatch ? "Encaminhamento pronto para confirmar" : `Prontos para encaminhar (${items.length})`}</span>
          ${items.length > 1 ? `<div style="display:flex;gap:6px;">
            <button type="button" class="ck-btn quiet" data-ck-toggle="${esc(job.id)}" data-mode="all">Todos</button>
            <button type="button" class="ck-btn quiet" data-ck-toggle="${esc(job.id)}" data-mode="none">Nenhum</button>
          </div>` : ""}
        </div>
        <div class="ck-list">
          ${items.map((it) => {
            const id = String(it.doc_id || it.nr_documento || "");
            const checked = sel.has(id);
            const destLabel = it.destino_perfil === "CONTRATOS" ? "Subseção de Contratos" : (it.destino_perfil || it.proxima_etapa || it.etapa_atual || "");
            return `<label class="ck-mail-row ${checked ? "checked-row" : ""}">
              <input type="checkbox" data-ck-job="${esc(job.id)}" data-ck-id="${esc(id)}" ${checked ? "checked" : ""} style="margin-top:4px;accent-color:var(--accent);width:15px;height:15px;flex-shrink:0;" />
              <div class="ck-mail-body">
                <div class="ck-mail-top">
                  <span class="ck-mail-sender">${esc(cleanTitle(it.nome || it.assunto || id))}</span>
                  <span class="ck-mail-time tabular">${esc(it.doc_id || "")}</span>
                </div>
                <div class="ck-mail-subject">${isDispatch ? `Destino: ${esc(destLabel)}` : (it.assunto ? esc(cleanTitle(it.assunto)) : "Auditado e pronto para envio")}</div>
                <div class="ck-mail-preview">${it.despacho || it.despacho_sugerido ? `“${esc(it.despacho || it.despacho_sugerido)}”` : `${esc(it.etapa_anterior || "")} → ${esc(destLabel)}`}</div>
                <div class="ck-mail-tags">
                  ${it.pag ? `<span class="ck-tag tabular">PAG ${esc(it.pag)}</span>` : ""}
                  ${it.precisa_inserir_etapa ? `<span class="ck-tag warn">Inserirá etapa no fluxo</span>` : ""}
                  ${!isDispatch && it.rotina ? `<span class="ck-tag ok">${esc(it.rotina === "autuacao_pos_remessa" ? "Autuação ACI-2" : (it.rotina === "remessa_fiscal" ? "Remessa inicial" : it.rotina))}</span>` : ""}
                </div>
              </div>
            </label>`;
          }).join("")}
          <div class="ck-batch-bar">
            <span style="font-size:12px;color:var(--text-meta);" class="tabular">${sel.size} selecionado(s)${mins !== null ? ` · válido por ${mins} min` : ""}</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="ck-btn danger" data-ck-cancel="${esc(job.id)}">Descartar</button>
              <button type="button" class="ck-btn primary" data-ck-approve="${esc(job.id)}">Confirmar envio (${sel.size})</button>
            </div>
          </div>
        </div>
      </section>`;
  }

  function renderInboxView(waiting, activeAlerts) {
    if (!cs.loadedOnce && !waiting.length && !activeAlerts.length && !cs.inbox.length) {
      return renderSkeletonView();
    }
    const blocks = [];
    const recentDispatches = waiting.filter((j) => j.action === "dispatch" && (Date.now() - new Date(j.created_at).getTime()) < 300000);
    const otherWaiting = waiting.filter((j) => !recentDispatches.includes(j));

    recentDispatches.forEach((job) => blocks.push(renderWaitingSection(job)));

    if (activeAlerts.length) {
      blocks.push(`
        <section class="ck-group">
          <div class="ck-group-head">
            <span class="ck-group-label">Atenção necessária (${activeAlerts.length})</span>
          </div>
          <div class="ck-list">
            ${activeAlerts.map((item, idx) => {
              const al = item.alert;
              const actions = buildCleanFallbackActions(al);
              const primary = actions[0] || {};
              const motivo = cleanReasonText(al);
              const isCtrl = al.remetente_categoria === "controle_interno";
              const isNeDiv = !!(al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]?.ne_divergente);
              return `<div class="ck-mail-row" data-open-alert="${idx}">
                <span class="ck-unread ${isCtrl || isNeDiv ? "error" : "warn"}"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-top">
                    <span class="ck-mail-sender">${esc(cleanTitle(al.nome || `Subprocesso ${al.doc_id}`))}</span>
                    <span class="ck-mail-time tabular">${esc(al.data_etapa_anterior || fmtDate(item.job.created_at))}</span>
                  </div>
                  <div class="ck-mail-subject">${esc(primary.titulo || "Ação sugerida")}</div>
                  <div class="ck-mail-preview">${esc(motivo)}</div>
                  <div class="ck-mail-tags">
                    <span class="ck-tag ${isCtrl || isNeDiv ? "error" : "warn"}">${esc(isCtrl ? "Controle Interno" : (isNeDiv ? "NE divergente" : (al.alerta_sem_email ? "Ajuste de anexo" : "Retorno")))}</span>
                    ${al.pag ? `<span class="ck-tag tabular">PAG ${esc(al.pag)}</span>` : ""}
                    ${al.etapa_anterior ? `<span class="ck-tag">${esc(al.etapa_anterior)}</span>` : ""}
                  </div>
                </div>
                <div class="ck-mail-aside">
                  ${getSilomsDirectUrl(al) ? `<a class="ck-siloms-pill" href="${esc(getSilomsDirectUrl(al))}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()" title="Abrir subprocesso direto no SILOMS"><span>SILOMS</span><svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3.5 8.5L8.5 3.5M8.5 3.5H4.25M8.5 3.5V7.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : ""}
                  <span class="ck-chevron">›</span>
                </div>
              </div>`;
            }).join("")}
          </div>
        </section>`);
    }

    otherWaiting.forEach((job) => blocks.push(renderWaitingSection(job)));

    const sortedInbox = getSortedInbox();
    if (sortedInbox.length) {
      blocks.push(`
        <section class="ck-group">
          <div class="ck-group-head"><span class="ck-group-label">Ofícios &amp; Mensagens (${sortedInbox.length})</span></div>
          <div class="ck-list">
            ${sortedInbox.map((it) => `
              <div class="ck-mail-row" style="cursor:default;">
                <span class="ck-unread ${it.priority === "P1" ? "error" : it.priority === "P2" ? "warn" : ""}"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-top">
                    <span class="ck-mail-sender">${esc(it.sender || (it.source || "").toUpperCase())}</span>
                    <span class="ck-mail-time tabular">${esc(fmtDate(it.received_at))}</span>
                  </div>
                  <div class="ck-mail-subject">${esc(it.title)}</div>
                  ${Array.isArray(it.summary_bullets) && it.summary_bullets.length ? `<div class="ck-mail-preview">${esc(it.summary_bullets.join(" · "))}</div>` : ""}
                  <div class="ck-mail-tags">
                    <span class="ck-tag">${esc((it.source || "").toUpperCase())}</span>
                    <span class="ck-tag">${esc(it.priority || "P3")}</span>
                    ${it.due_date ? `<span class="ck-tag warn">Prazo ${esc(it.due_date)}</span>` : ""}
                  </div>
                </div>
              </div>`).join("")}
          </div>
        </section>`);
    }

    if (!blocks.length) {
      return `<div class="ck-list"><div class="ck-empty">
        <div class="ck-empty-icon">✓</div>
        <div class="ck-empty-title">Caixa em dia</div>
        <div class="ck-empty-sub">Nenhuma ressalva ou remessa pendente. Clique em <strong>Verificar SILOMS</strong> para auditar novos processos.</div>
      </div></div>`;
    }
    return blocks.join("");
  }

  function renderJobsList(list, emptyMsg) {
    if (!cs.loadedOnce && !list.length) return renderSkeletonView();
    if (!list.length) return `<div class="ck-list"><div class="ck-empty"><div class="ck-empty-title">${esc(emptyMsg)}</div></div></div>`;
    return `<div class="ck-list">${list.map((j) => {
      const cnt = dedupeItems(j.mode === "execute" ? (j.result_items || []) : (j.preview_items || [])).length;
      const pendN = (j.preview_summary?.pendencias_acao?.length || j.preview_summary?.alertas?.length || 0);
      const isRun = ["pending", "claimed", "running"].includes(j.status);
      const dotCls = j.status === "completed" || j.status === "approved" ? "ok" : (j.status === "failed" ? "error" : (j.status === "awaiting_approval" || isRun ? "warn" : "muted"));
      const sub = j.error_message
        ? (diagnoseError(j.error_message, j)?.title || "Não concluído")
        : (cnt || pendN ? `${cnt} processo(s)${pendN ? ` · ${pendN} pendência(s)` : ""}` : stLabel(j.status));
      return `<div class="ck-mail-row" data-open-job="${esc(j.id)}">
        <span class="ck-unread ${dotCls}"></span>
        <div class="ck-mail-body">
          <div class="ck-mail-top">
            <span class="ck-mail-sender">${esc(jobTitle(j))}</span>
            <span class="ck-mail-time tabular">${esc(fmtDate(j.created_at))}</span>
          </div>
          <div class="ck-mail-preview">${esc(sub)}</div>
        </div>
        ${isRun ? `<button type="button" class="ck-btn danger" style="height:26px;padding:0 10px;font-size:11px;" data-ck-cancel="${esc(j.id)}">Parar</button>` : `<span class="ck-chevron">›</span>`}
      </div>`;
    }).join("")}</div>`;
  }

  function buildViewParts() {
    const st = agentStatus();
    const waiting = getWaitingJobs();
    const activeAlerts = getActiveAlerts();
    const inboxBadge = waiting.length + activeAlerts.length + cs.inbox.length;
    const sentJobs = cs.jobs.filter((j) => j.mode === "execute" && j.status === "completed");
    const scopeVal = cs.form.allFlows ? "all_flows" : cs.form.rotina;

    const subtitle = !cs.loadedOnce
      ? "Sincronizando estação da base…"
      : (inboxBadge
        ? `${activeAlerts.length ? `${activeAlerts.length} pendência(s)` : ""}${activeAlerts.length && waiting.length ? " · " : ""}${waiting.length ? `${waiting.length} aguardando confirmação` : ""}` || `${inboxBadge} item(ns) na caixa`
        : "Tudo em dia · Auditoria automática de anexos ativa");

    const topbar = `<div class="ck-topbar">
      <div>
        <h2 class="ck-title">Cabine</h2>
        <div class="ck-sub">${esc(subtitle)}</div>
      </div>
      <div class="ck-top-right">
        <button type="button" class="ck-station-pill" data-ck-act="station" title="Status da estação e preferências">
          <span class="ck-dot ${esc(st.code)}"></span>
          <span data-station-label>${esc(st.label)}</span>
        </button>
        <button type="button" class="ck-btn icon-only" data-ck-act="cmd" title="Atalhos (⌘K)">⌘</button>
      </div>
    </div>`;

    const banner = renderBanner(st);

    const toolbar = `<div class="ck-toolbar">
      <div class="ck-seg">
        <button type="button" class="ck-seg-btn ${cs.view === "inbox" ? "active" : ""}" data-ck-view="inbox">Caixa${inboxBadge ? `<span class="ck-seg-count tabular">${inboxBadge}</span>` : ""}</button>
        <button type="button" class="ck-seg-btn ${cs.view === "sent" ? "active" : ""}" data-ck-view="sent">Enviados</button>
        <button type="button" class="ck-seg-btn ${cs.view === "history" ? "active" : ""}" data-ck-view="history">Atividade</button>
      </div>
      <div class="ck-action-bar">
        <button type="button" class="ck-btn primary" data-ck-act="verify">Verificar SILOMS</button>
      </div>
    </div>`;

    const body = cs.view === "inbox"
      ? renderInboxView(waiting, activeAlerts)
      : cs.view === "sent"
        ? renderJobsList(sentJobs, "Nenhum envio registrado ainda.")
        : renderJobsList(cs.jobs.slice(0, 15), "Nenhuma atividade recente.");

    return { topbar, banner, toolbar, body, stationLabel: st.label };
  }

  function render() {
    const parts = buildViewParts();
    cs.slotCache = { topbar: parts.topbar, banner: parts.banner, toolbar: parts.toolbar, body: parts.body };
    return `<div class="ck-wrap" id="ck-root">
      <div id="ck-slot-topbar">${parts.topbar}</div>
      <div id="ck-slot-banner">${parts.banner}</div>
      <div id="ck-slot-toolbar">${parts.toolbar}</div>
      <div id="ck-slot-body">${parts.body}</div>
    </div>`;
  }

  function bindScopeSelect(root) {
    const sc = root.querySelector("#ck-scope");
    if (!sc) return;
    sc.onchange = () => {
      if (sc.value === "all_flows") { cs.form.rotina = "todas"; cs.form.allFlows = true; }
      else { cs.form.rotina = sc.value; cs.form.allFlows = false; }
    };
  }

  function afterRender() {
    const root = document.getElementById("ck-root");
    if (!root) return;
    bindScopeSelect(root);
    syncMissionTimer();

    root.onclick = (e) => {
      const cn = e.target.closest("[data-ck-cancel]");
      if (cn) { e.stopPropagation(); return cancelJob(cn.dataset.ckCancel); }

      const bd = e.target.closest("[data-banner-diag]");
      if (bd) {
        e.stopPropagation();
        const job = cs.jobs.find((x) => x.id === bd.dataset.bannerJob) || null;
        return runDiagAction(bd.dataset.bannerDiag, job);
      }

      const vw = e.target.closest("[data-ck-view]");
      if (vw) { cs.view = vw.dataset.ckView; return rerender(); }

      const act = e.target.closest("[data-ck-act]");
      if (act) {
        const k = act.dataset.ckAct;
        if (k === "station") return openSheet({ type: "station" });
        if (k === "cmd") return openCmd();
        if (k === "ping") return enqueueJob("system", "ping", "read_only", {});
        if (k === "siloms_auth") return enqueueJob("siloms", "auth", "read_only", {});
        if (k === "verify") {
          const p = { rotina: cs.form.rotina, all_flows: cs.form.allFlows, headless: cs.form.headless };
          if (cs.form.limit) p.limit = Number(cs.form.limit);
          if (cs.form.despacho.trim()) p.despacho = cs.form.despacho.trim();
          return enqueueJob("siloms", "run", "dry_run", p);
        }
      }

      const alRow = e.target.closest("[data-open-alert]");
      if (alRow) {
        const activeAlerts = getActiveAlerts();
        const item = activeAlerts[Number(alRow.dataset.openAlert)];
        if (item) openSheet({ type: "alert", data: item });
        return;
      }

      const jobRow = e.target.closest("[data-open-job]");
      if (jobRow) {
        const job = cs.jobs.find((x) => x.id === jobRow.dataset.openJob);
        if (job) openSheet({ type: "job", data: job });
        return;
      }

      const ap = e.target.closest("[data-ck-approve]");
      if (ap) return approveJob(ap.dataset.ckApprove);

      const tg = e.target.closest("[data-ck-toggle]");
      if (tg) {
        const jid = tg.dataset.ckToggle, job = cs.jobs.find((x) => x.id === jid);
        if (!job) return;
        cs.selectedIdsByJob[jid] = tg.dataset.mode === "all"
          ? new Set(dedupeItems(job.preview_items || []).map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean))
          : new Set();
        return rerender();
      }
    };

    root.onchange = (e) => {
      const cb = e.target.closest("[data-ck-job]");
      if (!cb) return;
      const jid = cb.dataset.ckJob, id = cb.dataset.ckId;
      if (!cs.selectedIdsByJob[jid]) cs.selectedIdsByJob[jid] = new Set();
      cb.checked ? cs.selectedIdsByJob[jid].add(id) : cs.selectedIdsByJob[jid].delete(id);
      const btn = root.querySelector(`[data-ck-approve="${jid}"]`);
      if (btn) btn.textContent = `Confirmar envio (${cs.selectedIdsByJob[jid].size})`;
    };
  }

  async function init(userId) {
    if (userId !== OWNER_UUID) { teardown(); return false; }
    const { data, error } = await sb().rpc("is_cockpit_owner");
    if (error || data !== true) { teardown(); return false; }
    cs.authorized = true; cs.userId = userId;
    ensureTabMounted(); bindSpeculativeTabPrefetch(); ensureOverlays(); bindKeys(); subscribe();
    if (hydrateCockpitCache()) { updateTabDot(); rerender(); }
    await refresh(true);
    return true;
  }

  function teardown() {
    cs.authorized = false; cs.userId = null;
    if (cs.channel && sb()) { try { sb().removeChannel(cs.channel); } catch {} }
    cs.channel = null;
    if (cs.pollTimer) { clearInterval(cs.pollTimer); cs.pollTimer = null; }
    if (cs.tickTimer) { clearInterval(cs.tickTimer); cs.tickTimer = null; }
    if (cs.missionTimer) { clearInterval(cs.missionTimer); cs.missionTimer = null; }
    closeCmd(); closeSheet();
    const stack = document.getElementById("ck-toast-stack"); if (stack) stack.remove();
    const b = document.querySelector('.tab-btn[data-tab="cockpit"]'); if (b) b.remove();
    const inner = document.querySelector(".tab-bar-inner"); if (inner) inner.classList.remove("has-cockpit");
    if (host().ui?.tab === "cockpit" && host().switchTab) host().switchTab("overview");
  }


  // ============================================================================
  // Módulo unificado de Encaminhamento nos Cards do Hub (Efetivo + Gestor)
  // ============================================================================
  const hubFwdState = {};

  function getHubFwdRoutes(isGestor) {
    const pm = getPerfilMap();
    const primary = isGestor
      ? {
          id: "scont",
          label: "Subseção de Contratos",
          hint: pm.scont,
          perfil: pm.scont,
          despacho: "Encaminho à Subseção de Contratos para providências.",
        }
      : {
          id: "gestor",
          label: "Gestor de Contratos",
          hint: pm.gestor,
          perfil: pm.gestor,
          despacho: "Encaminho ao Gestor de Contratos para conferência e deliberação.",
        };
    return [
      primary,
      {
        id: "aci2",
        label: "ACI-2",
        hint: pm.aci2,
        perfil: pm.aci2,
        despacho: "Encaminho para conferência",
      },
      {
        id: "fiscal",
        label: "Fiscal de Contrato",
        hint: "SILOMS + E-mail",
        perfil: pm.fiscal,
        despacho: "Encaminho ao Fiscal de Contrato para ciência e providências.",
      },
    ];
  }

  function ensureHubState(p, isGestor) {
    const doc = String(p?.doc || p?.doc_id || "");
    const routes = getHubFwdRoutes(!!isGestor);
    if (!hubFwdState[doc] || hubFwdState[doc].isGestor !== !!isGestor) {
      const prevMail = hubFwdState[doc]?.fiscalMail;
      hubFwdState[doc] = {
        proc: p,
        isGestor: !!isGestor,
        routeId: routes[0].id,
        despacho: routes[0].despacho,
        showRemap: false,
        fiscalMail: prevMail || buildFiscalEmailDraft({ doc_id: doc, objeto: p?.objeto || p?.titulo || p?.assunto || "" }),
      };
    } else {
      hubFwdState[doc].proc = p;
    }
    return hubFwdState[doc];
  }

  function renderHubFwdCard(p, isGestor) {
    const doc = String(p?.doc || p?.doc_id || "");
    if (!doc) return "";
    const g = !!isGestor;
    const st = ensureHubState(p, g);
    const routes = getHubFwdRoutes(g);
    const cur = routes.find((r) => r.id === st.routeId) || routes[0];
    const canAuto = !!(cs.authorized && g);
    const pm = getPerfilMap();
    return `
      <div class="hub-fwd-stack" id="hub-fwd-card-${esc(doc)}">
        <div class="hub-fwd-card">
          <div class="ck-dest-head">
            <div>
              <div class="ck-dest-title">Encaminhar no SILOMS</div>
              <div class="ck-dest-sub">${canAuto ? "Envia via Estação (conferência prévia)" : "Prepara o despacho e abre no SILOMS"}</div>
            </div>
            <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_FWD.toggleRemap('${esc(doc)}')">Remapear caixas</button>
          </div>

          <div class="ck-dest-grid">
            ${routes.map((r) => `
              <button type="button" class="ck-dest-btn ${r.id === cur.id ? "active" : ""}" onclick="window.SCONT_FWD.select('${esc(doc)}','${r.id}')">
                <span class="ck-dest-btn-label">${esc(r.label)}</span>
                <span class="ck-dest-btn-hint">${esc(r.hint)}</span>
              </button>`).join("")}
          </div>

          ${st.showRemap ? `
            <div class="ck-remap-box">
              <div><strong>Nomes exatos das caixas no SILOMS</strong></div>
              <div class="ck-remap-grid">
                <div class="ck-remap-field"><label>Subseção de Contratos</label><input type="text" id="hub-map-scont-${esc(doc)}" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.scont)}" /></div>
                <div class="ck-remap-field"><label>Gestor de Contratos</label><input type="text" id="hub-map-gestor-${esc(doc)}" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.gestor)}" /></div>
                <div class="ck-remap-field"><label>ACI-2</label><input type="text" id="hub-map-aci2-${esc(doc)}" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.aci2)}" /></div>
                <div class="ck-remap-field"><label>Fiscal de Contrato</label><input type="text" id="hub-map-fiscal-${esc(doc)}" class="ck-input" style="height:30px;font-size:12px;" value="${esc(pm.fiscal)}" /></div>
              </div>
              <div class="ck-remap-row">
                <button type="button" class="ck-btn quiet" style="height:28px;font-size:11.5px;" onclick="window.SCONT_FWD.resetMap('${esc(doc)}')">Restaurar padrões</button>
                <button type="button" class="ck-btn primary" style="height:28px;font-size:11.5px;" onclick="window.SCONT_FWD.saveMap('${esc(doc)}')">Salvar caixas</button>
              </div>
            </div>` : ""}

          <div class="ck-field" style="gap:4px;">
            <label class="ck-label" for="hub-fwd-desp-${esc(doc)}">Despacho no SILOMS</label>
            <textarea id="hub-fwd-desp-${esc(doc)}" class="hub-fwd-textarea" oninput="window.SCONT_FWD.setDespacho('${esc(doc)}', this.value)">${esc(st.despacho)}</textarea>
          </div>

          <div class="hub-fwd-actions">
            <button type="button" class="ck-btn primary" style="flex:1;justify-content:center;" onclick="window.SCONT_FWD.submit('${esc(doc)}')">
              ${canAuto ? `Encaminhar para ${esc(cur.label)}` : `Copiar e abrir SILOMS ↗`}
            </button>
            <button type="button" class="ck-btn" onclick="window.SCONT_FWD.copyDespacho('${esc(doc)}')">Copiar despacho</button>
          </div>
        </div>

        ${cur.id === "fiscal" ? `
          <div class="ck-fiscal-mail">
            <div class="ck-fiscal-mail-head">
              <span class="ck-fiscal-mail-title">
                <span class="ck-fiscal-mail-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg></span>
                <span>E-mail para o Fiscal</span>
              </span>
              <span class="ck-fiscal-badge">Zimbra direto na 10D</span>
            </div>
            <input type="email" class="ck-input" style="height:34px;font-size:12.5px;" value="${esc(st.fiscalMail.para || "")}" placeholder="E-mail do fiscal (ex.: fulano@fab.mil.br)" oninput="window.SCONT_FWD.setFiscalField('${esc(doc)}','para',this.value)" />
            <input type="text" class="ck-input" style="height:32px;font-size:12px;" value="${esc(st.fiscalMail.assunto || "")}" oninput="window.SCONT_FWD.setFiscalField('${esc(doc)}','assunto',this.value)" />
            <textarea class="hub-fwd-textarea fiscal-body" oninput="window.SCONT_FWD.setFiscalField('${esc(doc)}','corpo',this.value)">${esc(st.fiscalMail.corpo || "")}</textarea>
            <div class="ck-fiscal-mail-actions">
              <button type="button" class="ck-btn mail-primary" style="flex:1;justify-content:center;" onclick="window.SCONT_FWD.sendFiscalMail('${esc(doc)}')">Encaminhar e-mail</button>
              <button type="button" class="ck-btn" onclick="window.SCONT_FWD.copyFiscalMail('${esc(doc)}')">Copiar</button>
            </div>
          </div>` : ""}
      </div>
    `;
  }

  function rerenderHubCard(doc) {
    const st = hubFwdState[String(doc)];
    const el = document.getElementById(`hub-fwd-card-${doc}`);
    if (st && el) el.outerHTML = renderHubFwdCard(st.proc, st.isGestor);
  }

  window.SCONT_FWD = {
    renderCard: renderHubFwdCard,
    select(doc, routeId) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      const r = getHubFwdRoutes(st.isGestor).find((x) => x.id === routeId);
      if (!r) return;
      st.routeId = r.id;
      st.despacho = r.despacho;
      rerenderHubCard(doc);
    },
    setDespacho(doc, val) {
      const st = hubFwdState[String(doc)];
      if (st) st.despacho = val;
    },
    toggleRemap(doc) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      st.showRemap = !st.showRemap;
      rerenderHubCard(doc);
    },
    saveMap(doc) {
      savePerfilMap({
        scont: document.getElementById(`hub-map-scont-${doc}`)?.value,
        gestor: document.getElementById(`hub-map-gestor-${doc}`)?.value,
        aci2: document.getElementById(`hub-map-aci2-${doc}`)?.value,
        fiscal: document.getElementById(`hub-map-fiscal-${doc}`)?.value,
      });
      const st = hubFwdState[String(doc)];
      if (st) st.showRemap = false;
      toast("Mapeamento de caixas do SILOMS atualizado.");
      rerenderHubCard(doc);
    },
    resetMap(doc) {
      resetPerfilMap();
      toast("Caixas restauradas para o padrão.");
      rerenderHubCard(doc);
    },
    setFiscalField(doc, field, val) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      st.fiscalMail[field] = val;
      if (field === "para") saveFiscalEmail(doc, val);
    },
    sendFiscalMail(doc) {
      const st = hubFwdState[String(doc)];
      if (st) dispatchFiscalEmail(st.fiscalMail);
    },
    copyFiscalMail(doc) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      const m = st.fiscalMail;
      copyText(`${m.para ? `Para: ${m.para}\n` : ""}Assunto: ${m.assunto}\n\n${m.corpo}`, "E-mail para o Fiscal copiado");
    },
    copyDespacho(doc) {
      const st = hubFwdState[String(doc)];
      if (st) copyText(st.despacho || "", "Despacho copiado");
    },
    submit(doc) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      const r = getHubFwdRoutes(st.isGestor).find((x) => x.id === st.routeId) || getHubFwdRoutes(st.isGestor)[0];
      const despacho = (st.despacho || "").trim();
      if (!despacho) return toast("Escreva o despacho antes de encaminhar.");
      if (cs.authorized && st.isGestor) {
        enqueueJob("siloms", "dispatch", "dry_run", {
          doc_id: String(doc),
          despacho,
          add_perfil: r.perfil,
          precisa_inserir_etapa: true,
          destino_label: r.label,
        });
        toast(`Encaminhamento para ${r.label} enviado à estação (conferência prévia).`);
      } else {
        copyText(despacho, `Despacho para ${r.label} copiado — cole no SILOMS`);
        const url = st.proc?.silomsUrl || st.proc?.siloms_url || st.proc?.link || `https://mac2.siloms.intraer/siloms_mac/servlet/aqs01093w?${encodeURIComponent(doc)}`;
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
  };

  window.SCONT_COCKPIT = {
    init, teardown, refresh, ensureTabMounted, render, afterRender, openCmd,
    openDrawer: () => openSheet({ type: "station" }),
    isAuthorized: () => cs.authorized,
  };
})();
