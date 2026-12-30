(() => {
  "use strict";
  const OWNER_UUID = "6558cd89-1da1-4869-bd12-976fbd5f5db7";
  const STALE_SEC = 120;
  const DISMISSED_KEY = "scont_cockpit_dismissed_alerts_v1";

  const cs = {
    authorized: false, isOwner: false, userId: null, agent: null, jobs: [], logs: [], inbox: [],
    loadedOnce: false,
    view: "inbox",
    form: { rotina: "todas", allFlows: true, limit: "", despacho: "", headless: true },
    selectedIdsByJob: {},
    dismissed: new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]")),
    sheet: null,
    selectedAlertKey: null,
    selectedItem: null,
    desktopAlertSpec: null,
    selectedJobId: null,
    mobileLevel: "home",
    mobileQueueSection: null,
    verifyMenuOpen: false,
    cmdOpen: false, cmdQuery: "", cmdIndex: 0,
    cmdRemote: [], cmdRemoteQuery: "", cmdRemoteSeq: 0, cmdRemoteTimer: null,
    channel: null, hubLiveChannel: null, realtimeStatus: "", pollTimer: null, tickTimer: null, missionTimer: null, keyBound: false, busy: false,
    lastDecoded: {},
    knownJobStates: {},
    maxPctByJob: {},
    dismissedBgIds: new Set(),
    bgPollCounter: 0,
    toasts: [],
    verifyWaveAt: 0,
    verifyWaveJobIds: [],
    verifyWaveId: null,
    verifyWaveOwnerId: null,
    vpnModePending: null,
    vpnModeSyncAt: 0,
    vpnModeSyncedValue: null,
    slotCache: { topbar: "", banner: "", toolbar: "", bg: "", body: "" },
  };

  const host = () => window.SCONT_COCKPIT_HOST || {};
  const sb = () => host().sb;
  const ic = (name, size = 16, cls = "") => (window.SCONT_ICONS ? window.SCONT_ICONS.icon(name, { size, cls }) : "");
  const plural = (n, singular, pluralForm) => `${Number(n || 0)} ${Number(n || 0) === 1 ? singular : pluralForm}`;
  const AI_MERIT_CACHE_KEY = "scont_cockpit_ai_merit_v1";

  function isOwnerAiAllowed() {
    return cs.userId === OWNER_UUID;
  }

  function isGestorUser() {
    const h = host();
    if (typeof h.isGestor === "function") return Boolean(h.isGestor());
    return Boolean(cs.isOwner);
  }

  function classifyEmpenhoBadge(code = "", tipo = "") {
    const raw = String(code || "").trim().toUpperCase();
    const t = String(tipo || "").trim().toLowerCase();
    if (/^\d{2}S\d*/.test(raw) || t === "solicitacao" || t === "solicitação") {
      return { kind: "26s", cls: "ck-emp-badge-26s", label: "Solicitação de Empenho" };
    }
    if (/^\d{2}M\d*/.test(raw) || t === "anulacao_reforco" || t === "reforco" || t === "anulacao") {
      return { kind: "26m", cls: "ck-emp-badge-26m", label: "Solicitação de Anulação/Reforço" };
    }
    if (/^(?:20\d{2}NE\d*|\d{2}E\d*)/.test(raw) || t === "empenho") {
      return { kind: "26e", cls: "ck-emp-badge-26e", label: "Empenho" };
    }
    return null;
  }

  function renderEmpenhoBadgeHtml(code = "", tipo = "") {
    const b = classifyEmpenhoBadge(code, tipo);
    if (!b) return "";
    return `<span class="${b.cls}" title="${esc(b.label)}">${esc(b.label)}</span>`;
  }

  function getVpnState(agent) {
    const a = agent || cs.agent || null;
    const net = a?.session_health?.network || null;
    const metaVpn = a?.meta?.vpn || a?.session_health?.vpn || null;
    const connected = Boolean(
      a?.vpn_connected ?? metaVpn?.vpn_connected ?? metaVpn?.connected ?? net?.vpn_connected ?? false
    );
    const rawMode = String(
      a?.vpn_mode || metaVpn?.vpn_mode || metaVpn?.mode || net?.vpn_mode || "on_demand"
    ).trim().toLowerCase();
    const mode = rawMode === "always_on" || rawMode === "plantao" ? "always_on" : "on_demand";
    const idleDisconnectAt =
      a?.vpn_idle_disconnect_at || metaVpn?.vpn_idle_disconnect_at || metaVpn?.idle_disconnect_at || net?.vpn_idle_disconnect_at || null;
    return { connected, mode, idleDisconnectAt };
  }

  function fmtVpnCountdown(iso) {
    if (!iso) return "";
    const ms = new Date(iso).getTime() - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return "00:00";
    const totalSec = Math.floor(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  const SILOMS_ALLOWED_HOSTS = ["mac2.siloms.intraer", "mac1.siloms.intraer"];

  function getSilomsActiveHost(al) {
    const rawCandidates = [
      al?.siloms_url,
      al?.silomsDetailUrl,
      al?.silomsUrl,
      al?.link,
      (() => { try { return localStorage.getItem("scont_siloms_active_host") || ""; } catch { return ""; } })(),
    ];
    for (const raw of rawCandidates) {
      if (!raw) continue;
      try {
        const u = new URL(String(raw), "https://mac2.siloms.intraer");
        const host = u.host.toLowerCase();
        if (SILOMS_ALLOWED_HOSTS.includes(host)) return host;
      } catch {}
    }
    return "mac2.siloms.intraer";
  }

  function buildSilomsDetailUrl(docId, al = null) {
    const did = String(docId || "").trim();
    if (!did) return "";
    const host = getSilomsActiveHost(al);
    return `https://${host}/siloms_mac/servlet/aqs01093w?${encodeURIComponent(did)},694,,DSP,,`;
  }

  function getSilomsDirectUrl(al) {
    const docId = al?.doc_id || al?.doc || al?.nr_documento || "";
    if (docId) return buildSilomsDetailUrl(docId, al);
    if (al && al.siloms_url && /^https?:\/\//i.test(al.siloms_url)) {
      try {
        const u = new URL(al.siloms_url);
        if (SILOMS_ALLOWED_HOSTS.includes(u.host.toLowerCase())) return al.siloms_url;
      } catch {}
    }
    return "";
  }

  function openSilomsTarget(url, docId) {
    const did = String(docId || "").trim();
    if (did) {
      try {
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(did).catch(() => {});
      } catch {}
    }
    if (url) {
      try { window.open(url, "_blank", "noopener,noreferrer"); }
      catch { try { window.location.href = url; } catch {} }
    }
    if (did) {
      toast(`Abrindo #${did} no SILOMS. O número foi copiado: se o login redirecionar para a caixa, use-o para localizar o processo.`);
    } else {
      toast("Abrindo o SILOMS…");
    }
    return false;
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
    const card = btnEl ? btnEl.closest(".ck-ai-card") : null;
    let reasonHost = card ? card.querySelector(".ck-ai-reason-slot") : null;
    if (card && !reasonHost) {
      reasonHost = document.createElement("div");
      reasonHost.className = "ck-ai-reason-slot";
      reasonHost.style.marginTop = "8px";
      card.appendChild(reasonHost);
    }
    const reason = reasonHost && window.ScontMotion
      ? window.ScontMotion.reasoningMount(reasonHost, {
          title: "Análise de Mérito · IA",
          rows: 3,
          steps: [
            "Lendo contexto e movimentações do processo",
            "Verificando pendências e despacho recebido",
            "Consultando avaliação de mérito (IA)",
            "Consolidando recomendação e despacho saneador",
          ],
          active: 0,
        })
      : null;
    const stepTimer1 = reason ? setTimeout(() => reason.setActive(1), 550) : null;
    const stepTimer2 = reason ? setTimeout(() => reason.setActive(2), 1400) : null;
    try {
      const { url, headers } = await getAiEndpointAndHeaders();
      const resp = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ mode: "analisar_merito", context: buildAiContext(al, chosen) }),
      });
      if (reason) reason.setActive(3);
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || `Erro HTTP ${resp.status}`);
      if (reason) reason.complete("Concluído");
      saveAiMeritCache(al, json);
      renderSheet();
    } catch (err) {
      if (reason) reason.fail(String(err.message || err));
      toast(`IA: ${err.message || err}`);
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = orig; }
    } finally {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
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

    let reasonHost = taEl.parentElement ? taEl.parentElement.querySelector(".ck-ai-stream-reason") : null;
    if (!reasonHost && taEl.parentElement) {
      reasonHost = document.createElement("div");
      reasonHost.className = "ck-ai-stream-reason";
      reasonHost.style.marginBottom = "8px";
      taEl.parentElement.insertBefore(reasonHost, taEl);
    }
    const reason = reasonHost && window.ScontMotion
      ? window.ScontMotion.reasoningMount(reasonHost, {
          title: "Redação Assistida · IA",
          rows: 3,
          steps: [
            "Preparando contexto do subprocesso",
            "Conectando ao assistente de despacho",
            "Redigindo minuta em tempo real",
            "Minuta pronta para revisão",
          ],
          active: 0,
        })
      : null;

    try {
      const { url, headers } = await getAiEndpointAndHeaders();
      if (reason) reason.setActive(1);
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
      if (reason) reason.setActive(2);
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
      if (reason) {
        reason.complete("Concluído");
        setTimeout(() => { if (reasonHost && reasonHost.isConnected) reasonHost.remove(); }, 1800);
      }
    } catch (err) {
      if (reason) reason.fail(err.name === "AbortError" ? "Cancelado" : String(err.message || err));
      if (err.name !== "AbortError") toast(`Streaming IA: ${err.message || err}`);
    } finally {
      if (cs.sheet && cs.sheet.aiAbort === ac) cs.sheet.aiAbort = null;
      if (btnEl) { btnEl.disabled = false; btnEl.textContent = origLabel; }
    }
  }
  const esc = (v) => host().esc ? host().esc(String(v ?? "")) : String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = (iso) => !iso ? "—" : (host().fmtDateTimeBR ? host().fmtDateTimeBR(iso) : new Date(iso).toLocaleString("pt-BR"));

  function pushToast({ group = null, title, detail = "", level = "info", count = 1, actionLabel = "", onAction = null, ttl = 4800 }) {
    if (level === "error" && group !== "job_failed") {
      try {
        const hay = `${title || ""} ${detail || ""}`.toLowerCase();
        const mod = /zimbra|e-mail|imap|smtp/.test(hay) ? "Zimbra"
          : /sigadaer|sigad/.test(hay) ? "SIGADAER"
            : /siloms|epag|empenho/.test(hay) ? "SILOMS"
              : "Agente";
        window.SCONT_ERRORS?.add?.({
          id: `toast:${group || title || "erro"}`,
          module: mod,
          title: String(title || "Não foi possível concluir a operação"),
          detail: String(detail || ""),
        });
        window.SCONT_NOTIF?.refresh?.({ silent: true });
      } catch (_) {}
    }
    if (window.SCONT_TOAST && typeof window.SCONT_TOAST.push === "function") {
      window.SCONT_TOAST.push({ group, title, detail, level, count, actionLabel, onAction, ttl });
      return;
    }
    if (host().showToast) host().showToast(title);
  }

  function toast(m) {
    if (m && typeof m === "object" && m.level === "error") {
      try {
        window.SCONT_ERRORS?.add?.({
          id: `toast:${m.group || m.title || "erro"}`,
          module: /zimbra/i.test(String(m.title || m.detail || "")) ? "Zimbra"
            : /sigadaer/i.test(String(m.title || m.detail || "")) ? "SIGADAER"
              : /siloms/i.test(String(m.title || m.detail || "")) ? "SILOMS" : "Agente",
          title: String(m.title || "Não foi possível concluir a operação"),
          detail: String(m.detail || ""),
        });
        window.SCONT_NOTIF?.refresh?.({ silent: true });
      } catch (_) {}
    }
    if (window.SCONT_TOAST && typeof window.SCONT_TOAST.push === "function") {
      window.SCONT_TOAST.push(typeof m === "string" ? { title: m, level: "info", ttl: 3200 } : m);
    } else if (host().showToast) {
      host().showToast(m);
    }
  }

  function copyText(txt, okMsg) {
    const triggerEl = document.activeElement;
    const done = () => {
      toast(okMsg);
      if (window.ScontMotion) window.ScontMotion.flashCopied(triggerEl);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, okMsg, triggerEl));
    } else fallbackCopy(txt, okMsg, triggerEl);
  }
  function fallbackCopy(txt, okMsg, triggerEl) {
    const ta = document.createElement("textarea");
    ta.value = txt; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    try {
      document.execCommand("copy");
      toast(okMsg);
      if (window.ScontMotion) window.ScontMotion.flashCopied(triggerEl);
    } catch {}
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
    autuacao: "ACI-2 - Autuação no EPAG",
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
      autuacao: String(saved.autuacao || "").trim() || DEFAULT_PERFIL_MAP.autuacao,
      fiscal: String(saved.fiscal || "").trim() || DEFAULT_PERFIL_MAP.fiscal,
    };
  }
  // ---------------------------------------------------------------------------
  // Posse do subprocesso: o SILOMS só libera editar/assinar/anexar/encaminhar
  // documentos que estão na caixa (perfil) ativa do usuário.
  // 1) Se alguma flag booleana do scanner (na_minha_caixa | in_my_inbox | meu_perfil | in_inbox)
  //    estiver explícita como true, libera imediatamente (inclui perfis extras da sessão).
  // 2) Normaliza localização atual (ug_atual / setor_atual / local_atual / perfil_atual),
  //    tratando separadores ("·", "•", "-", "–", "—", "/", "|"), prefixo de OM ("BASM"),
  //    espaços e caixa alta/baixa, e compara com as caixas do perfil ativo do usuário.
  // ---------------------------------------------------------------------------
  function _normBox(s) {
    return String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toUpperCase()
      .replace(/[·•–—|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  function _extractUgAndSetor(proc) {
    let ug = _normBox(proc?.ugAtual ?? proc?.ug_atual ?? proc?.om_atual ?? "");
    let setorRaw = String(proc?.setorAtual ?? proc?.setor_atual ?? proc?.local_atual ?? proc?.perfil_atual ?? "").trim();
    // Se setor vier concatenado como "BASM · GESTOR DE CONTRATOS" ou "BASM - GESTOR DE CONTRATOS"
    const sepMatch = setorRaw.match(/^\s*([A-Z0-9-]{2,12})\s*[·•\-–—/|:]\s*(.+)$/i);
    if (sepMatch) {
      const prefixNorm = _normBox(sepMatch[1]);
      if (!ug || prefixNorm === ug || prefixNorm === "BASM") {
        if (!ug) ug = prefixNorm;
        setorRaw = sepMatch[2].trim();
      }
    }
    let setor = _normBox(setorRaw);
    // Remove prefixo redundante de OM no início do setor (ex.: "BASM GESTOR DE CONTRATOS")
    if (setor.startsWith("BASM ")) {
      if (!ug) ug = "BASM";
      setor = setor.slice(5).trim();
    } else if (ug && setor.startsWith(`${ug} `)) {
      setor = setor.slice(ug.length + 1).trim();
    }
    return { ug, setor };
  }
  function _boxMatches(setorNorm, candidateNorm) {
    if (!setorNorm || !candidateNorm) return false;
    if (setorNorm === candidateNorm) return true;
    const escaped = candidateNorm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^A-Z0-9])${escaped}([^A-Z0-9]|$)`).test(setorNorm);
  }
  function isSubprocessoNaMinhaCaixa(proc) {
    if (!proc) return false;
    const raw = proc.raw || proc._raw || {};
    // 1) Se o scanner/banco confirmou explicitamente true (ex.: filtro "Exibir somente documentos no meu perfil"), libera
    for (const k of ["na_minha_caixa", "in_my_inbox", "meu_perfil", "in_inbox", "naMinhaCaixa"]) {
      if (proc[k] === true || raw[k] === true) return true;
    }

    // 2) Compara a localização normalizada do processo com o perfil/caixa ativa do usuário
    const { ug, setor } = _extractUgAndSetor(proc);
    if (!setor) return false;
    if (ug && !/\bBASM\b/.test(ug)) return false;

    const pm = getPerfilMap();
    const h = host();
    const userIsGestor = typeof h.isGestor === "function" ? Boolean(h.isGestor()) : true;

    const scontBoxes = [
      "SUBSECAO DE CONTRATOS", "CELULA DE CONTRATOS", "SSCONT", "CCO", "SCONT", "CONTRATOS", pm.scont,
    ];
    const gestorBoxes = ["GESTOR DE CONTRATOS", pm.gestor];
    const activeBoxes = (userIsGestor ? [...gestorBoxes, ...scontBoxes] : scontBoxes)
      .map(_normBox)
      .filter(Boolean);

    return activeBoxes.some((b) => _boxMatches(setor, b));
  }
  function localAtualLabel(proc) {
    const ug = String(proc?.ugAtual || proc?.ug_atual || "").trim();
    const setor = String(proc?.setorAtual || proc?.setor_atual || proc?.local_atual || proc?.perfil_atual || "").trim();
    if (ug && setor && _normBox(setor).startsWith(_normBox(ug))) return setor;
    return [ug, setor].filter(Boolean).join(" · ") || "outra caixa";
  }
  function renderReadOnlyNotice(proc, idAttr) {
    const loc = localAtualLabel(proc);
    return `
      <div class="hub-fwd-stack" ${idAttr || ""}>
        <div class="ck-readonly-card" role="note">
          <span class="ck-readonly-ico" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          </span>
          <div class="ck-readonly-txt">
            <div class="ck-readonly-title">Somente leitura</div>
            <div class="ck-readonly-msg">Este processo está atualmente em <strong>${esc(loc)}</strong>. No SILOMS, encaminhamento, anexos e assinaturas só ficam disponíveis quando o documento está na sua caixa.</div>
          </div>
        </div>
      </div>`;
  }
  function savePerfilMap(next) {
    try {
      const cur = getPerfilMap();
      const merged = {
        scont: String(next?.scont ?? cur.scont).trim() || DEFAULT_PERFIL_MAP.scont,
        gestor: String(next?.gestor ?? cur.gestor).trim() || DEFAULT_PERFIL_MAP.gestor,
        aci2: String(next?.aci2 ?? cur.aci2).trim() || DEFAULT_PERFIL_MAP.aci2,
        autuacao: String(next?.autuacao ?? cur.autuacao).trim() || DEFAULT_PERFIL_MAP.autuacao,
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
    const objRaw = (al.objeto || al.titulo || al.nome || "").trim();
    const obj = objRaw.length > 90 ? `${objRaw.slice(0, 87).replace(/\s+\S*$/, "")}...` : objRaw;
    const nes = Array.isArray(al.nes_processo) && al.nes_processo.length ? al.nes_processo.join(", ") : "";
    const pend = (al.motivo_curto || al.pendencia || "").trim().replace(/\.$/, "");
    const fiscalHelper = window.SCONT_SILOMS_HUB?._fiscalEmailHelpers;
    const greeting = al.fiscal && fiscalHelper?.formatFiscalTitleCase
      ? `Prezado(a) ${fiscalHelper.formatFiscalTitleCase(al.fiscal)},`
      : "Prezado(a) Fiscal,";
    const assunto = `Subprocesso ${doc}${nes ? ` (${nes})` : ""} - Acompanhamento no SILOMS`.replace(/--+/g, "-").replace(/—/g, "-");
    const linhas = [
      greeting,
      "",
      `Encaminhei o subprocesso ${doc}${obj ? ` (${obj})` : ""}${nes ? `, referente à NE ${nes},` : ""} para a sua caixa no SILOMS.`,
    ];
    if (pend) {
      linhas.push(`Para mantermos o processo em dia, peço a gentileza de verificar o seguinte ponto: ${pend.charAt(0).toLowerCase() + pend.slice(1)}.`);
    } else {
      linhas.push("Peço a gentileza de conferir os documentos e dar sequência às providências no SILOMS nos próximos 3 dias úteis.");
    }
    linhas.push(
      "",
      "Qualquer dúvida ou necessidade de apoio, fico à disposição.",
      "",
      "Atenciosamente,",
      "Subseção de Contratos - BASM"
    );
    return {
      para: getSavedFiscalEmail(doc),
      assunto,
      corpo: linhas.join("\n").replace(/--+/g, "-").replace(/—/g, "-"),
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
    copyText(`Para: ${para}\nAssunto: ${assunto}\n\n${corpo}`, "E-mail aberto e copiado");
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
    const nesDetectadas = formatListPt(
      (Array.isArray(al.nes_detectadas) && al.nes_detectadas.length ? al.nes_detectadas : null)
      || (Array.isArray(av.nes_detectadas) && av.nes_detectadas.length ? av.nes_detectadas : null)
      || av.nes_pdf
      || []
    );
    const empenhoNoLugar = !!(al.empenho_no_lugar_email || av.empenho_no_lugar_email);
    let despacho = "Encaminho para conferência e regularização do comprovante de e-mail anexado neste subprocesso.";
    let titulo = "Comprovante de e-mail pendente";
    if (empenhoNoLugar) {
      titulo = "Nota de Empenho anexada no lugar do e-mail";
      despacho = String(al.despacho_devolucao_sugerido || "").trim() || (
        nesDetectadas
          ? `Encaminho para correção do anexo juntado, pois foi anexada a Nota de Empenho (${nesDetectadas}) no lugar da comprovação de envio por e-mail ao fornecedor. Solicito anexar o comprovante de envio do e-mail (mensagem com cabeçalhos, remetente, destinatário e data) e retornar o subprocesso.`
          : "Encaminho para correção do anexo juntado, pois foi anexada uma Nota de Empenho no lugar da comprovação de envio por e-mail ao fornecedor. Solicito anexar o comprovante de envio do e-mail (mensagem com cabeçalhos, remetente, destinatário e data) e retornar o subprocesso."
      );
    } else if (av.ne_divergente) {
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
    const empenhoNoLugar = !!(al.empenho_no_lugar_email || av.empenho_no_lugar_email);
    if (empenhoNoLugar) {
      const nesDetectadas = formatListPt(
        (Array.isArray(al.nes_detectadas) && al.nes_detectadas.length ? al.nes_detectadas : null)
        || (Array.isArray(av.nes_detectadas) && av.nes_detectadas.length ? av.nes_detectadas : null)
        || av.nes_pdf
        || []
      );
      return nesDetectadas
        ? `Foi anexada a Nota de Empenho (${nesDetectadas}) no lugar da comprovação de envio por e-mail ao fornecedor.`
        : "Foi anexada uma Nota de Empenho no lugar da comprovação de envio por e-mail ao fornecedor.";
    }
    if (av.ne_divergente) {
      const p = formatListPt(al.nes_processo || []);
      const f = formatListPt(av.nes_pdf || []);
      if (p && f) return `O comprovante anexado cita ${f}, mas este processo trata de ${p}.`;
      return "O comprovante de e-mail anexado pertence a outra nota de empenho.";
    }
    let raw = (al.motivos_bloqueio && al.motivos_bloqueio[0]) || "Comprovação de e-mail pendente de conferência.";
    if (/Documento\(s\) inserido\(s\) pela seção não comprovaram estrutura de e-mail/i.test(String(raw))) {
      raw = "O documento anexado pela seção não comprova o envio do e-mail ao fornecedor (cabeçalhos e remetente/destinatário ausentes).";
    }
    return raw.replace(/[\[\]']/g, "");
  }

  function renderStationStateIconSvg(code, net, vpnState = null) {
    const c = String(code || "offline");
    const isVpn = Boolean(net && net.is_macbook);
    const vpnOn = Boolean(vpnState ? vpnState.connected : (net && net.vpn_connected));
    if (c === "busy") {
      return `<span class="ck-station-ico busy" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg></span>`;
    }
    if (c === "waiting_auth") {
      return `<span class="ck-station-ico warn" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>`;
    }
    if (c === "online") {
      if (isVpn && vpnOn) {
        return `<span class="ck-station-ico online" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg></span>`;
      }
      return `<span class="ck-station-ico online" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg></span>`;
    }
    return `<span class="ck-station-ico offline" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="2" x2="22" y2="22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg></span>`;
  }

  function agentStatus() {
    const a = cs.agent;
    const isLocal = Boolean(cs.localAgentId && a && a.agent_id === cs.localAgentId);
    const net = a?.session_health?.network || null;
    const vpn = getVpnState(a);
    if (!a || !a.last_heartbeat_at) {
      if (cs.localAgent && cs.localAgent.ok) {
        return { code: "online", tone: "online", online: true, label: "Este computador conectado", isLocal: true, net, vpn, isMacBook: false };
      }
      return { code: "offline", tone: "offline", online: false, label: "Estação desconectada", isLocal: false, net, vpn, isMacBook: false };
    }
    if ((Date.now() - new Date(a.last_heartbeat_at).getTime()) / 1000 > STALE_SEC) {
      return { code: "offline", tone: "offline", online: false, label: "Estação sem sinal", isLocal, net, vpn, isMacBook: false };
    }
    const isMacBook = Boolean(net?.is_macbook || /macbook/i.test(`${a.agent_id || ""} ${a.hostname || ""}`));
    const baseLabel = isLocal
      ? "Este computador"
      : (isMacBook ? "MacBook" : "Estação");
    const vpnTag = isMacBook
      ? (vpn.connected ? (vpn.mode === "always_on" ? " · VPN Plantão" : " · VPN ativa") : " · VPN sob demanda")
      : " · INTRAER";
    const code = a.status || "online";
    const m = {
      online: `${baseLabel}${vpnTag}`,
      busy: `${baseLabel} · processando`,
      waiting_auth: `${baseLabel} · aguardando login`,
      error: `Atenção (${baseLabel})`,
      offline: "Estação desconectada",
    };
    const online = code === "online" || code === "busy" || code === "waiting_auth";
    return { code, tone: code, online, label: m[code] || `${baseLabel} conectada`, isLocal, net, vpn, isMacBook };
  }

  let _lastLocalProbeAt = 0;
  async function detectLocalAgent(force = false) {
    // A descoberta de estações ativas já ocorre via tabela cockpit_agent_status no Supabase.
    // A sonda HTTP local em 127.0.0.1:8765 só é usada se explicitamente habilitada, evitando ERR_FAILED no console.
    if (localStorage.getItem("scont_enable_local_bridge") !== "1") {
      cs.localAgent = null;
      cs.localAgentId = "";
      return "";
    }
    if (!force && (Date.now() - _lastLocalProbeAt) < 12000) return cs.localAgentId || "";
    _lastLocalProbeAt = Date.now();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 700);
      const res = await fetch("http://127.0.0.1:8765/health", { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(t);
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok && data.agent_id) {
          cs.localAgent = data;
          cs.localAgentId = String(data.agent_id).trim();
          return cs.localAgentId;
        }
      }
    } catch {
      // Sem agente local rodando nesta máquina — usará estação online disponível
    }
    cs.localAgent = null;
    cs.localAgentId = "";
    return "";
  }

  function stLabel(s) {
    return ({ pending: "Na fila", claimed: "Iniciando", running: "Em andamento", awaiting_approval: "Aguardando aprovação", approved: "Aprovado", completed: "Concluído", failed: "Não concluído", cancelled: "Interrompido", expired: "Expirado" })[s] || s || "—";
  }

  function jobTitle(j) {
    const rot = ({ todas: j.params?.all_flows ? "Todos os fluxos" : "Empenhos", remessa: "Remessa inicial", autuacao: "Autuação ACI-2" })[j.params?.rotina] || "";
    const suf = rot ? ` · ${rot}` : "";
    if (j.plugin === "siloms") {
      const cardTag = j.params?.card_title
        ? `#${j.params?.doc_id || ""} · ${cleanTitle(j.params.card_title)}`
        : `Doc ${j.params?.doc_id || ""}`;
      if (j.action === "dispatch" && j.mode === "dry_run") return `Preparação de encaminhamento · ${cardTag}`;
      if (j.action === "dispatch" && j.mode === "execute") return `Encaminhamento concluído · ${cardTag}`;
      if (j.action === "profiles") return "Sincronização do catálogo de perfis SILOMS";
      if (j.action === "validate_pdf") return `Validação inteligente de PDF · ${j.params?.filename || j.params?.doc_id || ""}`;
      if (j.action === "upload" && j.mode === "dry_run") return `Preparação de upload PDF · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "upload" && j.mode === "execute") return `Upload PDF no SILOMS · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "download") return `Download de anexo PDF · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "delete_doc" && j.mode === "dry_run") return `Preparação de exclusão de anexo · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "delete_doc" && j.mode === "execute") return `Exclusão de anexo no SILOMS · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "reorder_docs" && j.mode === "dry_run") return `Preparação de reordenação · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "reorder_docs" && j.mode === "execute") return `Reordenação de anexos · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "create_subprocess" && j.mode === "dry_run") return `Preparação de novo subprocesso · ${j.params?.pag || ""}`;
      if (j.action === "create_subprocess" && j.mode === "execute") return `Criação de subprocesso · ${j.params?.pag || ""}`;
      if (j.action === "request_empenho") {
        const tipoLbl = j.params?.tipo === "reforco" ? "Reforço" : (j.params?.tipo === "anulacao" ? "Anulação" : "Empenho");
        const alvo = j.params?.contrato || j.params?.empenho || "";
        return j.mode === "execute"
          ? `Envio de ${tipoLbl} no SILOMS${alvo ? ` · ${alvo}` : ""}`
          : `Conferência de ${tipoLbl}${alvo ? ` · ${alvo}` : ""}`;
      }
      if (j.action === "run" && j.mode === "dry_run") return `Verificação SILOMS${suf}`;
      if (j.action === "run" && j.mode === "execute") return `Envio no SILOMS${suf}`;
      if (j.action === "forward") return `Encaminhamento SILOMS${suf}`;
      if (j.action === "scan") return `Consulta SILOMS${suf}`;
      if (j.action === "flows") return "Sincronização de fluxos SILOMS";
      if (j.action === "list_docs") return `Lista de anexos · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "download_all") return `Download de anexos (.zip) · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "audit_pdfs") return "Auditoria de anexos (2º plano)";
      if (j.action === "audit_pdf_single") return `Auditoria rápida do anexo · Doc ${j.params?.doc_id || ""}`;
      if (j.action === "sync_hub") return "Sincronização Contratos / Empenhos / Liquidação";
      if (j.action === "netcheck") return "Diagnóstico de rede SILOMS";
      if (j.action === "auth") return "Renovação de login SILOMS";
      if (j.action === "session_check") return "Checagem de sessão SILOMS";
    }
    if (j.plugin === "sigadaer") {
      const docTag = j.params?.doc_id ? ` · SIGAD #${j.params.doc_id}` : "";
      if (j.action === "auth") return "Login no SIGADAER";
      if (j.action === "sync") return `Sincronização SIGADAER (${j.params?.scope === "full" ? "completa" : "rápida"})`;
      if (j.action === "session_check") return "Checagem de sessão SIGADAER";
      if (j.action === "doc_detail") return `Detalhes do expediente${docTag}`;
      if (j.action === "fetch_doc_pdf") return `Carregando PDF do ofício SIGADAER${docTag}`;
      if (j.action === "fetch_reference") return `Buscando referência SIGADAER (${j.params?.query || ""})`;
      if (j.action === "read_draft") return `Leitura de expediente SIGADAER${docTag}`;
      if (j.action === "analyze_doc") return `Análise IA SIGADAER${docTag}`;
      if (j.action === "triage_inbox") return "Triagem IA da Caixa de Entrada SIGADAER";
      if (j.action === "suggest_reply") return `Sugestão de despacho SIGADAER${docTag}`;
      if (j.action === "mine_patterns") return "Mineração de padrões SIGADAER";
      if (j.action === "search") return `Busca no acervo SIGADAER (${j.params?.query || ""})`;
      if (j.action === "export_csv") return `Exportação CSV SIGADAER${docTag}`;
      if (j.action === "audit_portarias") return "Conferência de Portarias (SIGADAER)";
      if (j.action === "dispatch_portarias_batch") return j.mode === "execute" ? "Disparo em lote de Portarias (SIGADAER)" : "Prévia de lote de Portarias (SIGADAER)";
      if (j.action === "forward") return j.mode === "execute" ? `Encaminhamento no SIGADAER${docTag}` : `Prévia de encaminhamento SIGADAER${docTag}`;
      if (j.action === "create_draft") return j.mode === "execute" ? "Rascunho salvo no SIGADAER" : "Prévia de novo rascunho SIGADAER";
      if (j.action === "update_draft") return j.mode === "execute" ? `Minuta atualizada no SIGADAER${docTag}` : `Prévia de edição de minuta${docTag}`;
      if (j.action === "approve") return j.mode === "execute" ? `Aprovação no SIGADAER${docTag}` : `Prévia de aprovação SIGADAER${docTag}`;
      if (j.action === "resolve") return j.mode === "execute" ? `Resolução no SIGADAER${docTag}` : `Prévia de resolução SIGADAER${docTag}`;
      if (j.action === "finalizar_analise") return j.mode === "execute" ? `Finalização de análise SIGADAER${docTag}` : `Prévia de finalização SIGADAER${docTag}`;
      if (j.action === "batch_action") return j.mode === "execute" ? "Ação em lote no SIGADAER" : "Prévia em lote no SIGADAER";
      return `Operação SIGADAER${docTag}`;
    }
    if (j.plugin === "zimbra") {
      if (j.action === "sync" || j.action === "sync_zimbra_now") return "Sincronização de e-mails Zimbra";
      if (j.action === "send_email") return `Envio de e-mail · ${j.params?.subject || "Zimbra"}`;
      if (j.action === "save_draft" || j.action === "create_draft" || j.action === "create_zimbra_draft") return "Rascunho salvo no Zimbra";
      if (j.action === "mark_read") return j.params?.read === false ? "Marcar e-mail não lido" : "Marcar e-mail lido";
      if (j.action === "archive") return "Arquivar e-mail no Zimbra";
      if (j.action === "delete") return "Excluir e-mail no Zimbra";
      if (j.action === "triage_inbox" || j.action === "analyze_message") return "Triagem IA de e-mails Zimbra";
      return "Operação no Zimbra";
    }
    if (j.plugin === "racs") {
      if (j.action === "racs_prepare") {
        return j.mode === "read_only" ? "Consulta de dados da RACS" : "Preparação da prévia RACS";
      }
      if (j.action === "racs_generate") return "Geração da apresentação PPTX da RACS";
      return "Operação da RACS";
    }
    if (j.plugin === "collector") return "Atualização do Painel SCONT";
    if (j.plugin === "system" && j.action === "ping") return "Verificação de conexão da estação";
    if (j.plugin === "system" && j.action === "self_update") return "Atualização do agente";
    if (j.plugin === "system" && j.action === "vpn_connect") return "Conexão da VPN Intraer";
    if (j.plugin === "system" && j.action === "vpn_disconnect") return "Desconexão da VPN Intraer";
    if (j.plugin === "system" && j.action === "vpn_status") return "Verificação de status da VPN Intraer";
    if (j.plugin === "system" && j.action === "vpn_set_mode") return j.params?.mode === "always_on" ? "Ativação do modo Plantão INTRAER" : "Retorno da VPN ao modo sob demanda";
    return "Operação na estação local";
  }

  function getCurrentUserLabel() {
    const h = host();
    const prof = (typeof h.getActiveProfile === "function" ? h.getActiveProfile() : null) || h.state?.userProfile || null;
    const raw = String(prof?.shortName || prof?.name || "").trim();
    if (raw) return raw;
    return "sua conta";
  }

  function isJobOwnedByCurrentUser(job) {
    if (!job || !cs.userId) return false;
    const me = String(cs.userId);
    const owner = String(job.requested_by || job.created_by || job.params?.user_id || "");
    if (owner && owner === me) return true;
    if (!owner && cs.verifyWaveOwnerId && String(cs.verifyWaveOwnerId) === me) {
      return new Set((cs.verifyWaveJobIds || []).map(String)).has(String(job.id));
    }
    return false;
  }

  function getCancellableWaveJobs(jobs) {
    const list = Array.isArray(jobs) ? jobs : [];
    const me = String(cs.userId || "");
    if (!me) return [];
    const waveId = cs.verifyWaveId && cs.verifyWaveOwnerId === me ? String(cs.verifyWaveId) : "";
    return list.filter((j) => {
      if (!j || !["pending", "claimed", "running"].includes(j.status)) return false;
      if (!isJobOwnedByCurrentUser(j)) return false;
      if (waveId && j.params?.wave_id && String(j.params.wave_id) !== waveId) return false;
      return true;
    });
  }

  function stripTechnicalNoise(raw) {
    return String(raw || "")
      .replace(/Permitidas?:\s*[^.\n]+/gi, "")
      .replace(/Ações?\s+permitidas?:\s*[^.\n]+/gi, "")
      .replace(/\(código\s*\d+\)\.?/gi, "")
      .replace(/\ballowlist\b/gi, "lista de ações autorizadas")
      .replace(/\bChrome CDP\b/gi, "navegador")
      .replace(/\bCDP\b/gi, "")
      .replace(/\bJSESSIONID\b/gi, "sessão")
      .replace(/\bscont-agent\b/gi, "estação local")
      .replace(/\bECONNREFUSED\b/gi, "conexão recusada")
      .replace(/\bETIMEDOUT\b/gi, "tempo esgotado")
      .replace(/\bENOTFOUND\b/gi, "endereço não localizado")
      .replace(/\bECONNRESET\b/gi, "conexão interrompida")
      .replace(/\bINTRAER\b/gi, "rede interna")
      .replace(/\s*[—–]\s*/g, ". ")
      .replace(/\s*&\s*/g, " e ")
      .replace(/\s{2,}/g, " ")
      .replace(/\.(\s*\.)+/g, ".")
      .trim();
  }

  function diagnoseError(raw, job = null) {
    const t = String(raw || "").trim(), low = t.toLowerCase();
    if (!t) return null;
    const plugin = String(job?.plugin || "").trim().toLowerCase();
    const action = String(job?.action || "").trim().toLowerCase();

    // Erros transversais de compatibilidade / permissão / rede (nunca expõem allowlist ou listas internas)
    if (
      low.includes("allowlist")
      || low.includes("permitidas:")
      || low.includes("ação não permitida")
      || low.includes("acao nao permitida")
      || low.includes("not allowed")
    ) {
      return {
        level: "warn",
        title: "Comando indisponível nesta versão da estação",
        text: "A estação local não autorizou este comando. Atualize a estação local e tente novamente.",
        primary: { id: "station", label: "Ver estação" },
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }
    if (
      low.includes("plugin desconhecido")
      || low.includes("unknown plugin")
      || /plugin\s+[a-z0-9_-]+\s+(não encontrado|nao encontrado|indisponível|indisponivel)/i.test(t)
    ) {
      return {
        level: "warn",
        title: "Recurso ainda não instalado na estação",
        text: "A estação local está em uma versão anterior à do Hub. Atualize a estação local e tente novamente.",
        primary: { id: "station", label: "Ver estação" },
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }
    if (
      /a[çc][ãa]o\s+.*desconhecida/i.test(t)
      || low.includes("unknown action")
      || low.includes("modo vpn inválido")
      || low.includes("modo vpn invalido")
    ) {
      const isVpnCmd = action.startsWith("vpn_") || low.includes("vpn_set_mode") || low.includes("system desconhecida");
      return {
        level: "warn",
        title: isVpnCmd ? "Atualize a estação para usar este controle" : "Comando não reconhecido pela estação",
        text: isVpnCmd
          ? "A estação local está em uma versão anterior e ainda não aceita este ajuste de VPN. Atualize a estação e tente novamente."
          : "A estação local precisa ser atualizada para executar esta ação. Atualize o agente e tente novamente.",
        primary: { id: "station", label: "Ver estação" },
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }
    if (
      low.includes("econnrefused")
      || low.includes("connection refused")
      || low.includes("conexão recusada")
      || low.includes("conexao recusada")
      || low.includes("econnreset")
      || low.includes("enotfound")
      || low.includes("network is unreachable")
      || low.includes("failed to fetch")
    ) {
      return {
        level: "warn",
        title: "Sem conexão com o serviço",
        text: "Não foi possível falar com a estação ou com o sistema na rede interna. Verifique se o computador e a VPN estão ativos e tente novamente.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : { id: "ping", label: "Verificar conexão" },
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }

    // Separação rigorosa por origem: SIGADAER nunca exibe mensagens do SILOMS
    if (plugin === "sigadaer") {
      if (low.includes("credentials_required") || (low.includes("informe seu usuário") && low.includes("senha"))) {
        return {
          level: "warn",
          title: "Login necessário no SIGADAER",
          text: "Informe seu usuário e senha no formulário do Hub para iniciar sua sessão individual.",
          primary: { id: "sigadaer_auth", label: "Entrar no SIGADAER" },
          secondary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        };
      }
      if (low.includes("invalid_credentials") || low.includes("usuário ou senha recusados") || low.includes("credenciais recusadas")) {
        return {
          level: "warn",
          title: "Usuário ou senha recusados no SIGADAER",
          text: "Confira seu CPF ou usuário e sua senha do SIGADAER e tente novamente.",
          primary: { id: "sigadaer_auth", label: "Tentar login novamente" },
          secondary: { id: "copy_error", label: "Copiar erro técnico" },
        };
      }
      if (low.includes("fase 2") || low.includes("plugin sigadaer")) {
        return {
          level: "warn",
          title: "Integração do SIGADAER desatualizada",
          text: "Atualize a estação local neste computador e tente novamente.",
          primary: { id: "station", label: "Ver estação" },
          secondary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        };
      }
      if (low.includes("session_expired") || low.includes("session_check_failed") || low.includes("jsessionid") || low.includes("cdp") || (low.includes("sess") && (low.includes("expir") || low.includes("indispon") || low.includes("login") || low.includes("válida")))) {
        return {
          level: "warn",
          title: "Sessão do SIGADAER expirada",
          text: "Renove sua sessão individual pelo formulário do Hub; após confirmar, a sincronização continua automaticamente.",
          primary: { id: "sigadaer_auth", label: "Fazer login no SIGADAER" },
          secondary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        };
      }
      if (low.includes("timeout") || low.includes("timed out") || low.includes("etimedout") || low.includes("tempo esgotado")) {
        return {
          level: "warn",
          title: "Tempo de resposta esgotado no SIGADAER",
          text: "O SIGADAER demorou mais do que o esperado para responder. Aguarde alguns segundos e tente novamente.",
          primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
          secondary: { id: "copy_error", label: "Copiar erro técnico" },
        };
      }
      if (low.includes("hard-block") || low.includes("bloqueada permanentemente")) {
        return {
          level: "warn",
          title: "Ação protegida no SIGADAER",
          text: stripTechnicalNoise(t) || "Esta ação exige confirmação manual diretamente no SIGADAER.",
          primary: null,
          secondary: { id: "copy_error", label: "Copiar erro técnico" },
        };
      }
      if (low.includes("local_ai") || low.includes("ollama") || low.includes("ia local")) {
        return {
          level: "warn",
          title: "IA local indisponível para o SIGADAER",
          text: stripTechnicalNoise(t) || "Verifique se o serviço de IA local está ativo neste computador.",
          primary: null,
          secondary: { id: "station", label: "Ver estação" },
        };
      }
      const friendlyMsg = stripTechnicalNoise(t);
      return {
        level: "error",
        title: "Não foi possível concluir a ação no SIGADAER",
        text: friendlyMsg || "O SIGADAER não respondeu como esperado. Tente novamente em instantes.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }

    // Separação rigorosa por origem: Zimbra
    if (plugin === "zimbra") {
      if (low.includes("timeout") || low.includes("timed out") || low.includes("etimedout") || low.includes("tempo esgotado")) {
        return {
          level: "warn",
          title: "Tempo de resposta esgotado no Zimbra",
          text: "O servidor de e-mail demorou além do esperado para responder. Tente novamente em instantes.",
          primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
          secondary: { id: "copy_error", label: "Copiar erro técnico" },
        };
      }
      if (low.includes("sess") && (low.includes("expir") || low.includes("ausente") || low.includes("login") || low.includes("inval"))) {
        return {
          level: "warn",
          title: "Sessão do Zimbra expirada",
          text: "Renove o acesso do Zimbra na estação local e tente novamente.",
          primary: { id: "station", label: "Ver estação" },
          secondary: { id: "copy_error", label: "Copiar erro técnico" },
        };
      }
      const friendlyMsg = stripTechnicalNoise(t);
      return {
        level: "error",
        title: "Não foi possível concluir a ação no Zimbra",
        text: friendlyMsg || "O servidor Zimbra não respondeu como esperado. Tente novamente em instantes.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }

    // Separação rigorosa por origem: RACS nunca exibe mensagens do SILOMS
    if (plugin === "racs") {
      const friendlyMsg = stripTechnicalNoise(t)
        .replace(/siloms_cli\.py\s+auth/gi, "renovação de login do SILOMS")
        .replace(/siloms_cli\.py/gi, "coleta do SILOMS")
        .replace(/no coleta do SILOMS/gi, "na coleta do SILOMS")
        .replace(/awaiting_approval/gi, "aguardando aprovação")
        .replace(/\bPPTX\b/gi, "apresentação PPTX")
        .replace(/\bRPC\b/gi, "confirmação")
        .replace(/apresentação apresentação/gi, "apresentação")
        .replace(/\s{2,}/g, " ")
        .trim();
      if (low.includes("vpn") || low.includes("intraer") || low.includes("err_connection") || low.includes("timed out") || low.includes("timeout") || low.includes("rede interna") || low.includes("name_not_resolved")) {
        return {
          level: "warn",
          title: "Falha de conexão ao atualizar a RACS",
          text: "A rede interna não respondeu durante a coleta da RACS. Verifique a conexão da estação e tente novamente.",
          primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
          secondary: { id: "station", label: "Ver estação" },
        };
      }
      if (low.includes("sess") && (low.includes("expir") || low.includes("ausente") || low.includes("login") || low.includes("inval"))) {
        return {
          level: "warn",
          title: "Sessão expirada durante a atualização da RACS",
          text: "Renove o acesso da estação e tente preparar a RACS novamente.",
          primary: { id: "station", label: "Ver estação" },
          secondary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        };
      }
      if (low.includes("expir") || low.includes("awaiting_approval") || low.includes("prév") || low.includes("previa") || low.includes("aprova")) {
        return {
          level: "warn",
          title: "Prévia da RACS expirada ou indisponível",
          text: friendlyMsg || "Prepare uma nova prévia na aba RACS antes de gerar a apresentação.",
          primary: null,
          secondary: job ? { id: "open_job", label: "Ver detalhes", jobId: job.id } : { id: "copy_error", label: "Copiar detalhes" },
        };
      }
      if (low.includes("pptx") || low.includes("storage") || low.includes("bucket") || low.includes("signed") || low.includes("assin") || low.includes("upload")) {
        return {
          level: "error",
          title: "Não foi possível publicar a apresentação RACS",
          text: "O arquivo PPTX não pôde ser salvo ou liberado para download. Tente gerar novamente.",
          primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
          secondary: job ? { id: "open_job", label: "Ver detalhes", jobId: job.id } : { id: "copy_error", label: "Copiar detalhes" },
        };
      }
      return {
        level: "error",
        title: "Não foi possível concluir a atualização da RACS",
        text: friendlyMsg || "A preparação ou geração da RACS não respondeu como esperado. Tente novamente em instantes.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        secondary: job ? { id: "open_job", label: "Ver detalhes", jobId: job.id } : { id: "copy_error", label: "Copiar detalhes" },
      };
    }
    if (low.includes("siloms_cli.py auth") || (low.includes("sess") && (low.includes("expir") || low.includes("ausente") || low.includes("login")))) {
      return {
        level: "warn",
        title: "Sessão do SILOMS expirada",
        text: "A conexão do iMac com o SILOMS venceu. Clique em 'Renovar login no iMac' e faça login novamente.",
        primary: cs.isOwner ? { id: "siloms_auth", label: "Renovar login no iMac" } : null,
        secondary: { id: "station", label: "Ver estação" },
      };
    }
    if (low.includes("407") || low.includes("proxy")) {
      return {
        level: "error",
        title: "Senha do proxy da INTRAER recusada",
        text: "Atualize a senha da rede INTRAER no Chaves do macOS no iMac e clique em 'Verificar conexão'.",
        primary: { id: "ping", label: "Verificar conexão" },
        secondary: { id: "copy_error", label: "Copiar detalhes" },
      };
    }
    if (low.includes("não está disponível na caixa") || low.includes("não foi localizado na unidade") || low.includes("não apareceu na caixa")) {
      return {
        level: "warn",
        title: "Processo não encontrado na caixa da unidade",
        text: "Este processo pode ter sido tramitado para outra OM ou encerrado no SILOMS. Confira abrindo diretamente no SILOMS.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        secondary: null,
      };
    }
    if (low.includes("pag") && low.includes("não encontrado")) {
      return {
        level: "warn",
        title: "Número do PAG não localizado no SILOMS",
        text: "Verifique os 17 dígitos do PAG (XXXXX.YYYYYY/AAAA-NN) e tente novamente.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        secondary: null,
      };
    }
    if (low.includes("divergência") || low.includes("pdf_divergente") || low.includes("conferência automática")) {
      return {
        level: "warn",
        title: "Divergência encontrada no documento PDF",
        text: t,
        primary: null,
        secondary: { id: "copy_error", label: "Copiar detalhes" },
      };
    }
    if (low.includes("falha na etapa") || low.includes("[etapa_siloms:") || low.includes("aguardando um campo/botão") || low.includes("locator.wait_for") || low.includes("locator.click") || low.includes("wait_for_function")) {
      return {
        level: "error",
        title: "O fluxo travou em uma etapa do SILOMS",
        text: t,
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
        secondary: job ? { id: "open_job", label: "Ver detalhes", jobId: job.id } : { id: "copy_error", label: "Copiar detalhes" },
      };
    }
    if (
      low.includes("err_connection_timed_out")
      || low.includes("err_timed_out")
      || low.includes("err_connection_refused")
      || low.includes("err_connection_reset")
      || low.includes("err_name_not_resolved")
      || low.includes("falha de conexão com os servidores do siloms")
      || low.includes("parou de responder")
      || low.includes("demorou além do esperado")
      || low.includes("page.goto: timeout")
      || low.includes("etimedout")
      || low.includes("timed out")
      || low.includes("tempo esgotado")
      || low.includes("timeout")
    ) {
      return {
        level: "warn",
        title: plugin === "system" ? "Tempo de resposta esgotado na estação" : "Falha de conexão com o SILOMS na rede interna",
        text: plugin === "system"
          ? "A estação local demorou além do esperado para responder. Aguarde alguns segundos e tente novamente."
          : "Os servidores do SILOMS (mac1/mac2) não responderam na rede interna. Aguarde alguns segundos e clique em Tentar novamente.",
        primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : { id: "verify", label: "Verificar novamente" },
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }
    if (low.includes("perfil") || low.includes("etapa") || low.includes("caixa de destino")) {
      const cleaned = stripTechnicalNoise(t);
      return {
        level: "error",
        title: "Caixa de destino não localizada no SILOMS",
        text: cleaned.length > 25 ? cleaned : "O SILOMS não encontrou a caixa de destino escolhida. Sincronize os perfis e tente novamente.",
        primary: job ? { id: "retry_job", label: "Repetir preparação", jobId: job.id } : null,
        secondary: { id: "copy_error", label: "Copiar erro técnico" },
      };
    }
    if (low.includes("object not found") || low.includes("404") || low.includes("expirou da fila")) {
      return {
        level: "warn",
        title: "Arquivo PDF precisou ser reenviado",
        text: "O arquivo temporário expirou antes de concluir. Selecione o PDF novamente na tela e reenvie.",
        primary: null,
        secondary: null,
      };
    }
    const cleanMsg = stripTechnicalNoise(t);
    return {
      level: "error",
      title: plugin === "system" ? "Não foi possível concluir o ajuste na estação" : "Não foi possível concluir a ação no SILOMS",
      text: cleanMsg && cleanMsg.length > 12
        ? cleanMsg
        : "O sistema não respondeu como esperado. Aguarde alguns segundos e clique em Tentar novamente.",
      primary: job ? { id: "retry_job", label: "Tentar novamente", jobId: job.id } : null,
      secondary: { id: "copy_error", label: "Copiar erro técnico" },
    };
  }

  function isBackgroundJob(j) {
    if (!j) return false;
    return j.action === "audit_pdfs"
      || ((j.action === "profiles" || j.action === "flows") && Boolean(j.params?.background));
  }

  function getPrimaryActiveJob() {
    return cs.jobs.find((j) => ["pending", "claimed", "running"].includes(j.status) && !isBackgroundJob(j)) || null;
  }

  function getBackgroundActiveJob() {
    return cs.jobs.find((j) => ["pending", "claimed", "running"].includes(j.status) && isBackgroundJob(j)) || null;
  }

  function getActivePrimaryJobs() {
    return cs.jobs.filter((j) => ["pending", "claimed", "running"].includes(j.status) && !isBackgroundJob(j));
  }

  function getMultiSourceBannerJobs() {
    const active = getActivePrimaryJobs();
    if (!active.length) return [];
    const VERIFY_KEYS = new Set(["sigadaer:sync", "sigadaer:audit_portarias", "siloms:run", "zimbra:sync_zimbra_now", "zimbra:sync"]);
    const waveIds = new Set(cs.verifyWaveJobIds || []);
    const recentWave = cs.verifyWaveAt && (Date.now() - cs.verifyWaveAt) < 180000;

    if (recentWave && waveIds.size >= 2) {
      const waveJobs = cs.jobs.filter((j) => waveIds.has(String(j.id)));
      if (waveJobs.length >= 2 && waveJobs.some((j) => ["pending", "claimed", "running"].includes(j.status))) {
        return waveJobs;
      }
    }

    if (active.length >= 2) return active;

    // Se apenas 1 job de verify_all ainda está rodando, mas irmãos da mesma onda terminaram há <= 90s, mostra o resumo multi-fonte
    const lead = active[0];
    if (lead && VERIFY_KEYS.has(`${lead.plugin}:${lead.action}`)) {
      const leadTs = new Date(lead.created_at).getTime();
      const leadOwner = String(lead.requested_by || lead.created_by || "");
      const siblings = cs.jobs.filter((j) => {
        if (isBackgroundJob(j)) return false;
        if (!VERIFY_KEYS.has(`${j.plugin}:${j.action}`)) return false;
        const jOwner = String(j.requested_by || j.created_by || "");
        if (leadOwner && jOwner && jOwner !== leadOwner) return false;
        const ts = new Date(j.created_at).getTime();
        return Math.abs(ts - leadTs) <= 15000;
      });
      if (siblings.length >= 2) return siblings;
    }

    return [];
  }

  function extractRealProgress(job, jobLogs) {
    const live = job?.preview_summary?.live_progress;
    let latestMeta = (live && typeof live === "object") ? live : null;
    let latestMetaTs = latestMeta?.updated_at ? new Date(latestMeta.updated_at).getTime() : 0;
    let hostAtivo = String(latestMeta?.host || "").trim();
    let activeDocId = String(latestMeta?.doc_id || job?.params?.doc_id || "").trim();
    let activeTitulo = String(latestMeta?.titulo || job?.params?.card_title || "").trim();

    for (const l of (jobLogs || [])) {
      const pMeta = l?.meta?.progress;
      if (pMeta && typeof pMeta === "object") {
        const lTs = l.created_at ? new Date(l.created_at).getTime() : 0;
        if (!latestMeta || lTs >= latestMetaTs) {
          latestMeta = pMeta;
          latestMetaTs = lTs;
        }
        if (!hostAtivo && pMeta.host) hostAtivo = String(pMeta.host).trim();
        if (!activeDocId && pMeta.doc_id) activeDocId = String(pMeta.doc_id).trim();
        if (!activeTitulo && pMeta.titulo) activeTitulo = String(pMeta.titulo).trim();
      }
      if (!hostAtivo && /servidor siloms em uso:\s*(\S+)/i.test(String(l.message || ""))) {
        hostAtivo = String(l.message).match(/servidor siloms em uso:\s*(\S+)/i)[1];
      }
    }
    if (hostAtivo) {
      const hostNorm = String(hostAtivo).trim().toLowerCase();
      if (SILOMS_ALLOWED_HOSTS.includes(hostNorm)) {
        try { localStorage.setItem("scont_siloms_active_host", hostNorm); } catch {}
      }
    }

    const stage = String(latestMeta?.stage || latestMeta?.fase || "").trim().toLowerCase();
    const label = String(latestMeta?.label || "").trim();
    const stepIdxRaw = latestMeta?.step_idx;
    const totalStepsRaw = latestMeta?.total_steps;
    const curRaw = latestMeta?.cur;
    const totRaw = latestMeta?.tot;
    const elapsedMs = latestMeta?.elapsed_ms != null ? Number(latestMeta.elapsed_ms) : null;

    const hasStep = stepIdxRaw != null && totalStepsRaw != null && Number(totalStepsRaw) > 0;
    const hasCount = curRaw != null && totRaw != null && Number(totRaw) > 0;
    const parsedCount = hasCount
      ? { cur: Math.min(Number(curRaw), Number(totRaw)), tot: Number(totRaw) }
      : null;

    return {
      hasRealProgress: Boolean(latestMeta && (label || stage || hasStep || hasCount)),
      stage,
      label,
      stepIdx: hasStep ? Math.max(0, Number(stepIdxRaw)) : null,
      totalSteps: hasStep ? Math.max(1, Number(totalStepsRaw)) : null,
      parsedCount,
      elapsedMs,
      hostAtivo,
      activeDocId,
      activeTitulo,
    };
  }

  function getMissionModel(job, jobLogs) {
    const nowMs = Date.now();
    const plugin = String(job.plugin || "").trim().toLowerCase();
    const action = String(job.action || "").trim().toLowerCase();
    const sum = job.preview_summary || {};
    const prog = extractRealProgress(job, jobLogs);

    const isSiloms = plugin === "siloms";
    const isSigadaer = plugin === "sigadaer";
    const isZimbra = plugin === "zimbra";
    const isSystem = plugin === "system";
    const isCollector = plugin === "collector";

    const isSigadaerAuth = isSigadaer && action === "auth";
    const isAuth = (isSiloms && (action === "auth" || action === "session_check")) || isSigadaerAuth;
    const isDispatch = isSiloms && (action === "dispatch" || action === "forward" || (action === "run" && job.mode === "execute"));
    const isPdfAudit = isSiloms && (action === "audit_pdfs" || action === "audit_pdf_single");
    const isProfiles = isSiloms && (action === "profiles" || action === "flows");

    // Última atividade real nos logs (para detectar travamento com precisão)
    const lastLogIso = (jobLogs && jobLogs[0]?.created_at) || job.started_at || job.created_at;
    const idleSec = Math.max(0, Math.round((nowMs - new Date(lastLogIso).getTime()) / 1000));
    const stalled = job.status === "running" && !isAuth && idleSec >= 55;

    const pluginLabel = isSigadaer
      ? "SIGADAER"
      : isZimbra
        ? "Zimbra"
        : isSystem
          ? "Estação"
          : isCollector
            ? "Painel SCONT"
            : "SILOMS";

    // 1. Etapas específicas por (plugin, action)
    let steps;
    if (isSigadaerAuth) {
      steps = ["Conexão", "Login", "Validação"];
    } else if (isSigadaer) {
      steps = action === "audit_portarias"
        ? ["Sessão", "Portarias", "Gabarito", "Fila"]
        : ["Sessão", "Caixas", "Expedientes", "Resumo"];
    } else if (isZimbra) {
      steps = ["IMAP", "Caixas", "Triagem", "Resumo"];
    } else if (isSystem) {
      steps = (action === "vpn_connect" || action === "vpn_disconnect" || action === "vpn_set_mode")
        ? ["Estação", "VPN Intraer", "Confirmação"]
        : ["Estação", "Execução", "Confirmação"];
    } else if (isCollector) {
      steps = ["Conexão", "Coleta", "Sincronia"];
    } else if (isAuth) {
      steps = ["Conexão", "Login", "Validação"];
    } else if (isDispatch) {
      steps = ["Conexão", "Fluxo", "Despacho", "Confirmação"];
    } else if (isPdfAudit) {
      steps = ["Conexão", "Anexos", "Atualização"];
    } else if (isProfiles) {
      steps = ["Conexão", "Catálogo", "Sincronia"];
    } else {
      steps = ["Conexão", "Caixa", "Processos", "Resumo"];
    }

    let activeDocId = prog.activeDocId;
    let activeTitulo = prog.activeTitulo;
    if (isDispatch && activeDocId && !activeTitulo) {
      const hubProc = (host().state?.processes || []).find((x) => String(x.doc) === activeDocId);
      if (hubProc?.nome) activeTitulo = String(hubProc.nome).split(" — ")[0].trim();
    }
    const activeIdent = activeDocId
      ? (activeTitulo && activeTitulo !== activeDocId ? `#${activeDocId} · ${cleanTitle(activeTitulo)}` : `#${activeDocId}`)
      : (activeTitulo ? cleanTitle(activeTitulo) : "");

    let stageKey = isSystem || isAuth ? "auth" : (isDispatch ? "dispatch" : "scan");
    let stepIdx = 0;
    let title = jobTitle(job);
    let subtitle = "";

    // 2. Estado real por (plugin, action) — ZERO texto hardcoded de SILOMS para outros plugins
    if (job.status === "pending") {
      stageKey = "auth";
      stepIdx = 0;
      subtitle = `Na fila · aguardando a estação assumir (${pluginLabel})…`;
    } else if (job.status === "claimed") {
      stageKey = "auth";
      stepIdx = 0;
      subtitle = prog.label || `Estação assumiu · iniciando ${pluginLabel}…`;
    } else if (prog.hasRealProgress) {
      // Consome telemetria real meta.progress / preview_summary.live_progress
      if (prog.stage === "etapa" || prog.stage === "insert") stageKey = "insert";
      else if (prog.stage === "dispatch" || prog.stage === "despacho") stageKey = "dispatch";
      else if (prog.stage === "auth" || prog.stage === "login" || prog.stage === "vpn") stageKey = "auth";
      else stageKey = "scan";

      if (prog.stepIdx != null && prog.totalSteps != null) {
        const ratio = prog.stepIdx / Math.max(1, prog.totalSteps);
        stepIdx = Math.min(steps.length - 1, Math.max(0, Math.round(ratio * (steps.length - 1))));
      } else if (prog.stage === "consolidando" || prog.stage === "done" || prog.stage === "resumo") {
        stepIdx = steps.length - 1;
      } else if (prog.parsedCount) {
        stepIdx = Math.min(steps.length - 2, 2);
      } else {
        stepIdx = Math.min(steps.length - 1, 1);
      }

      const countTxt = prog.parsedCount ? `${prog.parsedCount.cur}/${prog.parsedCount.tot}` : "";
      const hostTxt = prog.hostAtivo ? ` · ${prog.hostAtivo}` : "";
      if (prog.label) {
        const hasCountInLabel = countTxt && prog.label.includes(countTxt);
        subtitle = `${prog.label}${countTxt && !hasCountInLabel ? ` (${countTxt})` : ""}${hostTxt && !prog.label.includes(prog.hostAtivo) ? hostTxt : ""}`;
      } else if (prog.parsedCount) {
        subtitle = `${prog.parsedCount.cur} de ${prog.parsedCount.tot} itens processados${hostTxt}`;
      } else {
        subtitle = `Executando etapa ${prog.stage || "ativa"} (${pluginLabel})${hostTxt}…`;
      }
    } else if (isSigadaerAuth) {
      stageKey = "auth";
      stepIdx = 1;
      subtitle = "Validando credenciais no SIGADAER…";
    } else if (isSigadaer) {
      stageKey = "scan";
      stepIdx = 1;
      if (action === "audit_portarias") {
        subtitle = "Auditando portarias pendentes no SIGADAER…";
      } else if (action === "sync") {
        subtitle = "Consultando caixas e expedientes no SIGADAER…";
      } else if (action === "fetch_doc_pdf") {
        subtitle = "Baixando PDF do ofício no SIGADAER…";
      } else {
        subtitle = "Executando operação no SIGADAER…";
      }
    } else if (isZimbra) {
      stageKey = "scan";
      stepIdx = 1;
      subtitle = (action === "sync" || action === "sync_zimbra_now")
        ? "Sincronizando caixas IMAP do Zimbra…"
        : "Executando operação no Zimbra…";
    } else if (isSystem) {
      stageKey = "auth";
      stepIdx = 1;
      if (action === "vpn_connect") subtitle = "Acionando VPN Intraer no MacBook…";
      else if (action === "vpn_disconnect") subtitle = "Encerrando conexão VPN Intraer…";
      else if (action === "vpn_set_mode") subtitle = job.params?.mode === "always_on" ? "Ativando modo Plantão INTRAER…" : "Alterando VPN para modo sob demanda…";
      else if (action === "self_update") subtitle = "Atualizando código do agente na estação…";
      else subtitle = "Verificando resposta da estação…";
    } else if (isCollector) {
      stageKey = "scan";
      stepIdx = 1;
      subtitle = "Sincronizando dados do Painel SCONT…";
    } else if (isPdfAudit) {
      stageKey = "scan";
      stepIdx = 1;
      subtitle = action === "audit_pdf_single"
        ? "Lendo comprovante de e-mail anexado…"
        : "Conferindo anexos em segundo plano…";
    } else if (isProfiles) {
      stageKey = "scan";
      stepIdx = 1;
      subtitle = action === "flows"
        ? "Consultando catálogo de fluxos do SILOMS…"
        : "Consultando catálogo de perfis do SILOMS…";
    } else if (isAuth) {
      stageKey = "auth";
      stepIdx = 1;
      subtitle = "Aguardando confirmação de login no SILOMS…";
    } else if (isDispatch) {
      const destSub = job.params?.destino_label ? ` → ${job.params.destino_label}` : "";
      stageKey = "dispatch";
      stepIdx = job.mode === "execute" ? 2 : 1;
      title = job.mode === "execute"
        ? (activeIdent ? `Encaminhando ${activeIdent}` : "Encaminhando processo no SILOMS")
        : (activeIdent ? `Preparando ${activeIdent}` : "Preparando encaminhamento");
      subtitle = job.mode === "execute"
        ? `Registrando despacho no SILOMS${destSub}…`
        : `Validando roteiro e etapa de destino${destSub}…`;
    } else {
      stageKey = "scan";
      stepIdx = Number(sum.inspecionados) > 0 ? 2 : 1;
      subtitle = Number(sum.inspecionados) > 0 && Number(sum.total_na_grid) > 0
        ? `${sum.inspecionados} de ${sum.total_na_grid} processos conferidos${prog.hostAtivo ? ` · ${prog.hostAtivo}` : ""}`
        : (prog.hostAtivo ? `Consultando SILOMS em ${prog.hostAtivo}…` : "Executando consulta no SILOMS…");
    }

    // 3. Percentual ESTRITAMENTE real — ZERO curva exponencial fake por tempo decorrido
    let pct = null;
    let pctLabel = job.status === "pending" ? "Na fila" : (job.status === "claimed" ? "Iniciando" : "Em curso");
    if (job.status === "completed") {
      pct = 100;
      pctLabel = "100%";
      stepIdx = steps.length - 1;
    } else if (prog.stage === "done") {
      pct = 100;
      pctLabel = "100%";
      stepIdx = steps.length - 1;
    } else if (prog.stage === "consolidando") {
      pct = 95;
      pctLabel = "95%";
      stepIdx = steps.length - 1;
    } else if (prog.parsedCount) {
      pct = Math.min(98, Math.max(1, Math.round((prog.parsedCount.cur / prog.parsedCount.tot) * 100)));
      pctLabel = `${pct}%`;
    } else if (Number(sum.total_na_grid) > 0 && sum.inspecionados != null) {
      const cur = Math.min(Number(sum.inspecionados), Number(sum.total_na_grid));
      const tot = Number(sum.total_na_grid);
      pct = Math.min(98, Math.max(1, Math.round((cur / tot) * 100)));
      pctLabel = `${pct}%`;
    } else if (prog.stepIdx != null && prog.totalSteps != null) {
      pct = Math.min(95, Math.max(5, Math.round(((prog.stepIdx + 1) / prog.totalSteps) * 90)));
      pctLabel = `${pct}%`;
    }

    // Trava monotônica apenas quando há percentual real medido
    if (pct != null) {
      const prevMax = cs.maxPctByJob[job.id] || 0;
      if (pct < prevMax) {
        pct = prevMax;
        pctLabel = `${pct}%`;
      }
      cs.maxPctByJob[job.id] = pct;
    }

    if (stalled) {
      subtitle = `Sem avanço há ${idleSec}s — ${pluginLabel} lento ou sem resposta (clique em Parar se necessário)`;
    }

    return {
      stageKey,
      title,
      subtitle,
      steps,
      stepIdx,
      pct,
      pctLabel,
      indeterminate: pct == null,
      elapsed: relAge(job.created_at),
      elapsedMs: prog.elapsedMs,
      idleSec,
      stalled,
      parsedCount: prog.parsedCount,
      hostAtivo: prog.hostAtivo,
      pluginLabel,
    };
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
    cs.lastDecoded[key] = target;
    if (el.textContent !== target) el.textContent = target;
  }

  function alertPriorityScore(al) {
    if (al.auditoria_pendente) return 20;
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
        : j.action === "upload"
          ? `upload:${j.params?.doc_id || j.id}:${j.params?.filename || ""}`
          : j.action === "delete_doc"
            ? `delete_doc:${j.params?.doc_id || j.id}:${j.params?.seq || j.params?.nuxeo_id || ""}`
            : j.action === "reorder_docs"
              ? `reorder_docs:${j.params?.doc_id || j.id}`
              : j.action === "create_subprocess"
                ? `create_subprocess:${j.id}`
                : j.action === "request_empenho"
                  ? `request_empenho:${j.id}`
                  : `batch:${j.plugin}:${j.action}`;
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
      const quickActions = new Set(["dispatch", "upload", "delete_doc", "reorder_docs", "create_subprocess", "request_empenho"]);
      const aRecent = quickActions.has(a.action) && (Date.now() - new Date(a.created_at).getTime()) < 300000 ? 1 : 0;
      const bRecent = quickActions.has(b.action) && (Date.now() - new Date(b.created_at).getTime()) < 300000 ? 1 : 0;
      if (aRecent !== bRecent) return bRecent - aRecent;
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
        const readyTitleMap = {
          dispatch: `Encaminhamento pronto · Doc ${j.params?.doc_id || ""}`,
          upload: `Upload PDF pronto para confirmar · Doc ${j.params?.doc_id || ""}`,
          delete_doc: `Exclusão de anexo pronta · Doc ${j.params?.doc_id || ""}`,
          reorder_docs: `Reordenação pronta · Doc ${j.params?.doc_id || ""}`,
          create_subprocess: `Novo subprocesso pronto · ${j.params?.pag || ""}`,
          request_empenho: `Conferência de empenho pronta · ${j.params?.contrato || j.params?.empenho || ""}`,
        };
        pushToast({
          group: `ready_${j.action}`,
          level: "warn",
          count: Math.max(1, cnt),
          title: readyTitleMap[j.action] || `${plural(cnt, "subprocesso pronto", "subprocessos prontos")} para envio`,
          detail: "Revise e confirme na Caixa da Cabine.",
          actionLabel: "Abrir",
          onAction: () => { cs.view = "inbox"; if (host().switchTab) host().switchTab("cockpit"); rerender(); },
        });
        if (j.action === "upload" && typeof handleUploadDryRunUpdate === "function") handleUploadDryRunUpdate(j);
        if ((j.action === "request_empenho" || j.action === "lookup_subelemento") && window.SCONT_NEW_EMPENHO && typeof window.SCONT_NEW_EMPENHO.onJobUpdate === "function") {
          window.SCONT_NEW_EMPENHO.onJobUpdate(j);
        }
      } else if (j.status === "completed" && j.action === "profiles") {
        if (typeof loadProfilesCatalog === "function") loadProfilesCatalog(true);
        const isBgProf = Boolean(j.params?.background);
        const semMud = Boolean(j.preview_summary?.sem_mudancas);
        if (!isBgProf || !semMud) {
          pushToast({
            group: "profiles_synced",
            level: "ok",
            title: "Catálogo de perfis SILOMS atualizado",
            detail: semMud
              ? `${plural(j.preview_summary?.total ?? 0, "perfil conferido", "perfis conferidos")} — sem alterações.`
              : `${plural(j.preview_summary?.sincronizados ?? j.preview_summary?.total ?? 0, "perfil atualizado", "perfis atualizados")}.`,
          });
        }
      } else if (j.status === "completed" && (j.action === "audit_pdfs" || j.action === "audit_pdf_single")) {
        const totAud = Number(j.preview_summary?.total_auditados || 0);
        pushToast({
          group: "pdf_audit_done",
          level: "ok",
          title: j.action === "audit_pdf_single" ? `Anexo conferido · Doc ${j.params?.doc_id || ""}` : "Anexos conferidos em segundo plano",
          detail: totAud > 0 ? `${plural(totAud, "anexo auditado", "anexos auditados")} — Caixa atualizada automaticamente.` : "Caixa atualizada automaticamente.",
          ttl: 3800,
        });
      } else if (j.status === "completed" && j.action === "sync_hub") {
        if (window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.reload === "function") window.SCONT_SILOMS_HUB.reload();
        const cnts = j.preview_summary?.counts || {};
        pushToast({
          group: "sync_hub_done",
          level: "ok",
          title: "Painéis SILOMS atualizados",
          detail: `Contratos: ${cnts.contratos ?? 0} · Empenhos: ${cnts.empenhos ?? 0} · NFs: ${cnts.liquidacao ?? 0} · Crédito Disponível: ${cnts.lotacao ?? 0}`,
        });
      } else if (j.status === "completed" && j.action === "flows") {
        if (typeof loadFlowsCatalog === "function") loadFlowsCatalog(true);
        const isBgFlw = Boolean(j.params?.background);
        const semMud = Boolean(j.preview_summary?.sem_mudancas);
        if (!isBgFlw || !semMud) {
          pushToast({
            group: "flows_synced",
            level: "ok",
            title: "Catálogo de fluxos SILOMS atualizado",
            detail: `${plural(j.preview_summary?.total ?? 0, "fluxo disponível", "fluxos disponíveis")}.`,
          });
        }
      } else if (j.status === "completed" && j.action === "search_people") {
        if (typeof loadEpagPeopleCache === "function") loadEpagPeopleCache(true);
      } else if (j.status === "completed" && j.action === "list_docs") {
        const did = String(j.params?.doc_id || "");
        const docs = Array.isArray(j.preview_items) ? j.preview_items : (j.preview_summary?.documentos || []);
        const flw = j.preview_summary?.fluxo_resumo || null;
        if (did && typeof handleListDocsCompleted === "function") handleListDocsCompleted(did, docs, flw);
      } else if (j.status === "completed" && (j.action === "download" || j.action === "download_all")) {
        const url = j.preview_summary?.download_url || j.result_summary?.download_url || "";
        if (url && typeof handleDownloadCompleted === "function") handleDownloadCompleted(j, url);
      } else if (j.status === "completed" && j.action === "validate_pdf") {
        if (typeof handleValidatePdfCompleted === "function") handleValidatePdfCompleted(j);
      } else if (j.status === "completed" && j.mode === "execute") {
        const cnt = dedupeItems(j.result_items || []).length || 1;
        const cardTag = j.params?.card_title
          ? `#${j.params?.doc_id || ""} · ${cleanTitle(j.params.card_title)}`
          : `Doc ${j.params?.doc_id || ""}`;
        const doneTitleMap = {
          dispatch: `Pronto · Encaminhado ${cardTag}`,
          upload: `PDF anexado e verificado no SILOMS · Doc ${j.params?.doc_id || ""}`,
          delete_doc: `Anexo excluído no SILOMS · Doc ${j.params?.doc_id || ""}`,
          reorder_docs: `Ordem de anexos atualizada · Doc ${j.params?.doc_id || ""}`,
          create_subprocess: `Subprocesso criado no SILOMS · #${j.result_summary?.doc_id || ""}`,
          request_empenho: `Solicitação registrada no SILOMS · ${j.params?.contrato || j.params?.empenho || ""}`,
        };
        if ((j.action === "request_empenho" || j.action === "lookup_subelemento") && window.SCONT_NEW_EMPENHO && typeof window.SCONT_NEW_EMPENHO.onJobUpdate === "function") {
          window.SCONT_NEW_EMPENHO.onJobUpdate(j);
        }
        if (typeof handleMutationCompleted === "function") handleMutationCompleted(j);
        pushToast({
          group: `done_${j.action}`,
          level: "ok",
          count: cnt,
          title: doneTitleMap[j.action] || `${plural(cnt, "subprocesso encaminhado", "subprocessos encaminhados")} no SILOMS`,
          detail: j.action === "dispatch" && j.params?.destino_label
            ? `Enviado para ${j.params.destino_label} no SILOMS.`
            : jobTitle(j),
          actionLabel: "Resumo",
          onAction: () => openSheet({ type: "job", data: j }),
        });
      } else if (j.status === "completed") {
        if (j.plugin === "system" && j.action === "vpn_set_mode") handleVpnModeJobUpdate(j);
        if (j.plugin === "sigadaer" && j.action === "auth") handleSigAuthJobUpdate(j);
      } else if (j.status === "failed" || j.status === "cancelled" || j.status === "expired") {
        if (j.plugin === "system" && j.action === "vpn_set_mode") {
          handleVpnModeJobUpdate(j);
          return;
        }
        if (j.plugin === "sigadaer" && j.action === "auth") {
          const handled = handleSigAuthJobUpdate(j);
          if (handled) return;
        }
        if (j.status !== "failed") return;
        if ((j.action === "request_empenho" || j.action === "lookup_subelemento") && window.SCONT_NEW_EMPENHO && typeof window.SCONT_NEW_EMPENHO.onJobUpdate === "function") {
          window.SCONT_NEW_EMPENHO.onJobUpdate(j);
        }
        captureJobError(j);
        const d = diagnoseError(j.error_message, j);
        pushToast({
          group: "job_failed",
          level: "error",
          title: d?.title || "Operação não concluída",
          detail: d?.text || jobTitle(j),
          actionLabel: d?.primary?.id === "siloms_auth" ? "Login" : (d?.primary?.id === "sigadaer_auth" ? "Entrar" : "Ver"),
          onAction: () => {
            if (d?.primary?.id === "siloms_auth") enqueueJob("siloms", "auth", "read_only", {});
            else if (d?.primary?.id === "sigadaer_auth") openSigadaerAuthModal({ source: "job_failed_toast" });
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

  function computeCabineConnectionState() {
    const st = agentStatus();
    const a = cs.agent || null;
    const sh = (a && a.session_health && typeof a.session_health === "object") ? a.session_health : {};
    const hasRunningJob = (cs.jobs || []).some((j) => j.status === "running");

    // 1. Agente local
    const agentOnline = st.code !== "offline";
    const agentState = !agentOnline
      ? { ok: false, tone: "offline", text: "Desconectado" }
      : (st.code === "busy" || hasRunningJob)
        ? { ok: true, tone: "syncing", text: "Executando fila" }
        : st.code === "waiting_auth"
          ? { ok: false, tone: "partial", text: "Aguardando login" }
          : st.code === "error"
            ? { ok: false, tone: "partial", text: "Com alerta" }
            : { ok: true, tone: "online", text: st.isLocal ? "Conectado (local)" : "Conectado" };

    // 2. SILOMS
    const silomsHealth = sh.siloms || null;
    let silomsState;
    if (!agentOnline) {
      silomsState = { ok: false, tone: "offline", text: "Indisponível (agente offline)" };
    } else if (st.code === "waiting_auth" || silomsHealth?.ok === false) {
      silomsState = { ok: false, tone: "partial", text: "Sessão expirada" };
    } else if (silomsHealth?.ok === true || a?.siloms_ok === true) {
      silomsState = { ok: true, tone: "online", text: "Sessão ativa" };
    } else {
      silomsState = { ok: true, tone: "neutral", text: "Pronto" };
    }

    // 3. SIGADAER
    const sigHealth = sh.sigadaer || null;
    let sigState;
    if (!agentOnline) {
      sigState = { ok: false, tone: "offline", text: "Indisponível (agente offline)" };
    } else if (sigHealth && (sigHealth.ok === false || sigHealth.reason === "session_expired")) {
      sigState = { ok: false, tone: "partial", text: "Sessão expirada" };
    } else if (sigHealth && sigHealth.ok === true) {
      sigState = { ok: true, tone: "online", text: "Sessão ativa" };
    } else {
      sigState = { ok: true, tone: "neutral", text: "Não verificado" };
    }

    // 4. Zimbra
    const zmHealth = sh.zimbra || null;
    const zmSt = window.SCONT_ZIMBRA_HUB?._getState?.() || null;
    let zmState;
    if (!agentOnline) {
      zmState = { ok: false, tone: "offline", text: "Indisponível (agente offline)" };
    } else if ((zmHealth && zmHealth.ok === false) || (zmSt && zmSt.lastSyncDiagError)) {
      zmState = { ok: false, tone: "partial", text: "Atenção na sincronização" };
    } else if (zmHealth && zmHealth.ok === true) {
      zmState = { ok: true, tone: "online", text: "Conectado" };
    } else {
      zmState = { ok: true, tone: "neutral", text: "Pronto" };
    }

    // Estado consolidado da Cabine: syncing | offline | partial | online
    let state = "online";
    if (!agentOnline) {
      state = "offline";
    } else if (agentState.tone === "syncing") {
      state = "syncing";
    } else if (
      agentState.tone === "partial" ||
      silomsState.tone === "partial" ||
      sigState.tone === "partial" ||
      zmState.tone === "partial"
    ) {
      state = "partial";
    }

    const summaryMap = {
      online: "Cabine conectada",
      syncing: "Cabine sincronizando fila",
      partial: "Cabine com atenção em serviço",
      offline: "Cabine desconectada",
    };

    return {
      state,
      summary: summaryMap[state],
      services: [
        { key: "agent", label: "Agente local", ...agentState },
        { key: "siloms", label: "SILOMS", ...silomsState },
        { key: "sigadaer", label: "SIGADAER", ...sigState },
        { key: "zimbra", label: "Zimbra", ...zmState },
      ],
    };
  }

  function renderCabineIconSvg(state) {
    if (state === "syncing") {
      return `<svg class="ck-tab-svg is-syncing" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><path class="ck-sync-arc" d="M15.2 11.2a3.3 3.3 0 1 0 .3 2.3"/><polyline points="15.5 9.2 15.5 11.5 13.2 11.5"/></svg>`;
    }
    if (state === "partial") {
      return `<svg class="ck-tab-svg is-partial" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><line x1="12" y1="9" x2="12" y2="13"/><circle cx="12" cy="16.2" r="0.8" fill="currentColor" stroke="none"/></svg>`;
    }
    if (state === "offline") {
      return `<svg class="ck-tab-svg is-offline" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z" stroke-dasharray="2.5 2"/><line x1="9.5" y1="10" x2="14.5" y2="15"/><line x1="14.5" y1="10" x2="9.5" y2="15"/></svg>`;
    }
    return `<svg class="ck-tab-svg is-online" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg>`;
  }

  function updateTabDot(overrideState) {
    const btn = document.querySelector('.tab-btn[data-tab="cockpit"]');
    if (!btn) return;
    const info = overrideState || computeCabineConnectionState();
    btn.dataset.cabineState = info.state;
    const iconSlot = btn.querySelector("#ck-tab-icon");
    if (iconSlot) iconSlot.innerHTML = renderCabineIconSvg(info.state);

    const tooltipLines = info.services.map((s) => `${s.label}: ${s.text}`);
    btn.setAttribute("aria-label", `${info.summary}. ${tooltipLines.join(". ")}`);
    btn.title = `${info.summary}\n${tooltipLines.join("\n")}`;

    const tip = btn.querySelector("#ck-tab-tooltip");
    if (tip) {
      tip.innerHTML = `
        <div class="ck-tip-title">${esc(info.summary)}</div>
        <div class="ck-tip-list">
          ${info.services.map((s) => `
            <div class="ck-tip-row">
              <span class="ck-tip-dot is-${esc(s.tone)}"></span>
              <span class="ck-tip-name">${esc(s.label)}</span>
              <span class="ck-tip-val">${esc(s.text)}</span>
            </div>`).join("")}
        </div>`;
    }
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
      btn.dataset.cabineState = "offline";
      btn.setAttribute("onclick", "switchTab('cockpit')");
      btn.innerHTML = `<span class="ck-tab-icon-slot" id="ck-tab-icon">${renderCabineIconSvg("offline")}</span><span class="dock-label">Cabine</span><div class="ck-tab-tooltip" id="ck-tab-tooltip" role="tooltip"></div>`;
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
      const closeIco = window.SCONT_ICONS ? window.SCONT_ICONS.icon("x", { size: 15 }) : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      bg.innerHTML = `<div class="ck-sheet" role="dialog"><div class="ck-sheet-head"><div class="ck-sheet-title" id="ck-sheet-title">Detalhes</div><button type="button" class="close-circle" id="ck-sheet-close" aria-label="Fechar">${closeIco}</button></div><div class="ck-sheet-body" id="ck-sheet-body"></div></div>`;
      document.body.appendChild(bg);
      bg.querySelector("#ck-sheet-close").onclick = closeSheet;
    }
    ensureInlineSearch();
  }

  function ensureInlineSearch() {
    let hostEl = document.getElementById("ck-inline-search");
    if (!hostEl) {
      const shell = document.getElementById("app-shell");
      const content = document.getElementById("app-content");
      if (!shell) return null;
      hostEl = document.createElement("section");
      hostEl.id = "ck-inline-search";
      hostEl.className = "ck-chat-search";
      hostEl.setAttribute("aria-label", "Busca unificada da Subseção de Contratos");
      hostEl.setAttribute("aria-hidden", "true");
      if (content && content.parentNode === shell) shell.insertBefore(hostEl, content);
      else shell.appendChild(hostEl);
    }
    if (!hostEl.dataset.bound) {
      const searchIco = window.SCONT_ICONS ? window.SCONT_ICONS.icon("search", { size: 17 }) : "";
      const closeIco = window.SCONT_ICONS ? window.SCONT_ICONS.icon("x", { size: 15 }) : "×";
      hostEl.innerHTML = `
        <div class="ck-chat-search-inner">
          <div class="ck-chat-composer" id="ck-chat-composer">
            <span class="ck-chat-ico" aria-hidden="true">${searchIco}<span class="ck-chat-spinner"></span></span>
            <input id="ck-cmd-input" class="ck-chat-input" type="search" placeholder="Buscar contrato, NUP, subprocesso, ofício, e-mail ou empenho…" autocomplete="off" spellcheck="false" aria-label="Buscar na Subseção de Contratos" />
            <button type="button" id="ck-cmd-clear" class="ck-chat-clear" aria-label="Limpar busca" hidden>${closeIco}</button>
            <button type="button" id="ck-cmd-close" class="ck-chat-close" aria-label="Fechar busca">Fechar <kbd>Esc</kbd></button>
          </div>
          <div id="ck-cmd-filters" class="ck-chat-filters" role="tablist" aria-label="Filtrar resultados por tipo"></div>
          <div id="ck-cmd-status" class="ck-chat-status" aria-live="polite"></div>
          <div id="ck-cmd-list" class="ck-chat-stream" role="listbox" aria-label="Resultados da busca"></div>
        </div>
      `;
      hostEl.dataset.bound = "1";
      const inp = hostEl.querySelector("#ck-cmd-input");
      const clearBtn = hostEl.querySelector("#ck-cmd-clear");
      const closeBtn = hostEl.querySelector("#ck-cmd-close");
      const filtersEl = hostEl.querySelector("#ck-cmd-filters");
      const listEl = hostEl.querySelector("#ck-cmd-list");

      const syncClear = () => {
        if (clearBtn) clearBtn.hidden = !String(inp.value || "").length;
      };

      inp.oninput = () => {
        cs.cmdQuery = inp.value;
        cs.cmdIndex = 0;
        syncClear();
        clearRemoteSearch();
        renderCmdList();
        scheduleRemoteSearch();
      };
      inp.onkeydown = (e) => {
        const items = getVisibleCmdItems();
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (items.length) {
            cs.cmdIndex = Math.min(items.length - 1, cs.cmdIndex + 1);
            updateCmdSelection();
          }
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (items.length) {
            cs.cmdIndex = Math.max(0, cs.cmdIndex - 1);
            updateCmdSelection();
          }
        } else if (e.key === "Enter" && items[cs.cmdIndex]) {
          e.preventDefault();
          const fn = items[cs.cmdIndex].run;
          closeCmd();
          fn();
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeCmd();
        }
      };
      if (clearBtn) {
        clearBtn.onclick = () => {
          inp.value = "";
          cs.cmdQuery = "";
          cs.cmdFilter = "all";
          cs.cmdIndex = 0;
          syncClear();
          clearRemoteSearch();
          renderCmdList();
          inp.focus();
        };
      }
      if (closeBtn) closeBtn.onclick = () => closeCmd();
      if (filtersEl) {
        filtersEl.onclick = (e) => {
          const chip = e.target.closest("[data-cmd-filter]");
          if (chip) {
            cs.cmdFilter = chip.dataset.cmdFilter || "all";
            cs.cmdIndex = 0;
            renderCmdList();
            inp.focus();
            return;
          }
          const sug = e.target.closest("[data-cmd-suggest]");
          if (sug) {
            inp.value = sug.dataset.cmdSuggest || "";
            cs.cmdQuery = inp.value;
            cs.cmdFilter = "all";
            cs.cmdIndex = 0;
            syncClear();
            clearRemoteSearch();
            renderCmdList();
            scheduleRemoteSearch();
            inp.focus();
          }
        };
      }
      if (listEl) {
        listEl.onclick = (e) => {
          const b = e.target.closest("[data-cmd-idx]");
          if (!b) return;
          const item = getVisibleCmdItems()[Number(b.dataset.cmdIdx)];
          if (item) {
            closeCmd();
            item.run();
          }
        };
      }
    }
    return hostEl;
  }

  function cmdItems() {
    return [
      { type: "acao", icon: "plus", title: "Novo Subprocesso no SILOMS", tag: "SILOMS", run: () => window.SCONT_NEW_SUBPROCESS?.open() },
      { type: "acao", icon: "refresh", title: "Atualizar painel da seção agora", tag: "Painel", run: () => enqueueJob("collector", "sync", "read_only", {}) },
      { type: "acao", icon: "clipboard-list", title: "Conferir Portarias pendentes no SIGADAER", tag: "SIGADAER", run: () => enqueueJob("sigadaer", "audit_portarias", "read_only", { limit: 20 }, { toastTitle: "Conferindo Portarias no SIGADAER", toastDetail: "Validando cabeçalho, preâmbulo, alíneas, militares e assinatura…" }) },
      { type: "acao", icon: "lock", title: "Renovar sessão do SIGADAER", tag: "SIGADAER", run: () => openSigadaerAuthModal({ source: "command_palette" }) },
      { type: "acao", icon: "activity", title: "Verificar caixa completa do SILOMS", tag: "SILOMS", run: () => enqueueJob("siloms", "run", "dry_run", { rotina: "todas", all_flows: true, headless: cs.form.headless }) },
      { type: "acao", icon: "building", title: "Abrir Estação e Preferências", tag: "Sistema", run: () => openSheet({ type: "station" }) },
    ];
  }

  const CMD_ENTITY_META = {
    contrato: { tone: "contrato", label: "Contrato", plural: "Contratos", icon: "file-text" },
    processo: { tone: "subprocesso", label: "Subprocesso", plural: "Subprocessos", icon: "layers" },
    sigadaer: { tone: "oficio", label: "Ofício SIGADAER", plural: "Ofícios SIGADAER", icon: "clipboard-list" },
    zimbra: { tone: "email", label: "E-mail", plural: "E-mails", icon: "mail" },
    empenho: { tone: "empenho", label: "Empenho", plural: "Empenhos", icon: "coins" },
    credito: { tone: "credito", label: "Crédito", plural: "Créditos", icon: "credit-card" },
    evento: { tone: "rito", label: "Rito contratual", plural: "Ritos", icon: "calendar" },
    acao: { tone: "acao", label: "Ação rápida", plural: "Ações", icon: "sparkles" },
  };
  const cmdNormKey = (type, id) => {
    const norm = String(id || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
    return norm ? `${type}:${norm}` : "";
  };
  function cmdFmtDate(val) {
    if (!val) return "";
    const s = String(val).trim();
    if (/^\d{2}\/\d{2}\/\d{2,4}/.test(s)) return s.slice(0, 10);
    const iso = s.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, m, d] = iso.split("-");
      return `${d}/${m}/${y}`;
    }
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("pt-BR");
    }
    return "";
  }
  function cmdFmtMoney(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return "";
    return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
  }
  function cmdRelatedEventsForContract(numContrato) {
    const key = cmdNormKey("c", numContrato);
    if (!key) return [];
    const evs = window.SCONT_EVENTOS?.getEvents?.() || [];
    const out = [];
    for (const ev of evs) {
      if (cmdNormKey("c", ev.numero_contrato) !== key) continue;
      const rito = ev.subtipo || ev.tipo_rito || ev.titulo || "Rito";
      const st = ev.status ? ` (${ev.status})` : "";
      out.push(`Rito: ${rito}${st}`);
      if (out.length >= 2) break;
    }
    const procs = host().state?.processes || [];
    let activeProcs = 0;
    for (const p of procs) {
      if (p.coluna === "arquivado") continue;
      const hay = `${p.nome || ""} ${p.pag || ""} ${p.contrato || ""}`;
      if (cmdNormKey("c", hay).includes(key.slice(2))) activeProcs += 1;
    }
    if (activeProcs > 0) out.push(`${activeProcs} ${activeProcs === 1 ? "subprocesso ativo" : "subprocessos ativos"}`);
    return out;
  }
  function cmdLastMovementForDoc(docNr) {
    const target = String(docNr || "").replace(/^#/, "").trim();
    if (!target) return null;
    const movs = host().state?.movements || [];
    for (const m of movs) {
      if (String(m.doc || "").replace(/^#/, "").trim() === target) return m;
    }
    return null;
  }
  function cmdProcessStatusInfo(p) {
    if (!p) return null;
    if (p.cjuStatus === "enviado_cju") return { label: "Aguardando CJU", tone: "warn" };
    if (p.coluna === "arquivado") return { label: "Arquivado", tone: "neutral" };
    if (p.prioridade === "urgente") return { label: "Urgente", tone: "danger" };
    if (p.coluna && p.coluna !== "scont") return { label: p.setorAtual || p.ugAtual || "Em outro setor", tone: "warn" };
    if (Number(p.diasParado) >= 7) return { label: `${p.diasParado}d sem andamento`, tone: "danger" };
    return { label: p.etapaInterna || "Na Subseção de Contratos", tone: "info" };
  }
  function cmdContractStatusInfo(c) {
    if (!c) return null;
    const viaHub = window.SCONT_SILOMS_HUB?.getContractVigenciaInfo?.(c);
    let n = viaHub && viaHub.dias != null ? viaHub.dias : null;
    if (n == null && c.data_final) {
      const s = String(c.data_final).trim();
      const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
      const dt = br ? new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1])) : (iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : null);
      if (dt && Number.isFinite(dt.getTime())) {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        dt.setHours(0, 0, 0, 0);
        n = Math.round((dt.getTime() - today.getTime()) / 86400000);
      }
    }
    if (n == null && c.prazo_vigencia_dias != null && Number.isFinite(Number(c.prazo_vigencia_dias))) {
      n = Number(c.prazo_vigencia_dias);
    }
    if (n != null) {
      if (n < 0) return { label: viaHub?.label || `Vencido há ${-n}d`, tone: "danger" };
      if (n === 0) return { label: "Vence hoje", tone: "danger" };
      if (n <= 30) return { label: `Vence em ${n}d`, tone: "warn" };
      if (n <= 90) return { label: `Vence em ${n}d`, tone: "info" };
    }
    const st = String(c.status || "").trim();
    if (st) return { label: st, tone: /venc|encerr/i.test(st) ? "danger" : "ok" };
    return { label: "Vigente", tone: "ok" };
  }

  function openRemoteSearchItem(type, entityId, meta) {
    const m = meta || {};
    const id = String(entityId || "").trim();
    if (type === "processo") {
      const nr = String(m.nr_documento || id).replace(/^#/, "").trim();
      if (nr && typeof window.openProcessByNrDoc === "function") window.openProcessByNrDoc(nr);
      return;
    }
    if (type === "contrato") {
      const num = String(m.numero_contrato || id).trim();
      if (num) window.SCONT_SILOMS_HUB?.openContrato?.(num);
      return;
    }
    if (type === "sigadaer") {
      if (id) window.SCONT_SIGADAER_HUB?.openDoc?.(id);
      return;
    }
    if (type === "zimbra") {
      if (id) window.SCONT_ZIMBRA_HUB?.openUnread?.(id);
      return;
    }
    if (type === "evento") {
      if (id && typeof window.SCONT_EVENTOS?.openEventOrAlert === "function") window.SCONT_EVENTOS.openEventOrAlert(id);
      return;
    }
    if (type === "empenho") {
      const hub = window.SCONT_SILOMS_HUB;
      if (!hub) return;
      const key = String(m.ne || m.identificador || id).trim();
      if (!key) return;
      const tipo = String(m.tipo_registro || "empenho");
      const filter = tipo === "anulacao_reforco" ? "anulacao_reforco"
        : tipo === "pendente_assinatura" ? "pendente_assinatura"
          : tipo === "solicitacao" ? "solicitacao"
            : "empenho";
      if (hub.setFinLens) {
        hub.setFinLens(filter === "pendente_assinatura" ? "assinaturas" : "empenhos");
      } else {
        hub.setSubtab?.("empenhos");
      }
      hub.setEmpYear?.("all");
      if (filter !== "pendente_assinatura") hub.setEmpFilter?.(filter);
      hub.setQuery?.(key, filter === "pendente_assinatura" ? "hub-assinaturas" : "hub-empenhos", true);
      hub.toggleEmp?.(key);
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub", { preserveSublevel: true });
      return;
    }
    if (type === "credito") {
      const hub = window.SCONT_SILOMS_HUB;
      if (!hub) return;
      const ind = String(m.lotacao_indicador || "").trim();
      if (!ind) {
        openRemoteSearchItem("empenho", m.id_chave || id, m);
        return;
      }
      if (hub.setFinLens) hub.setFinLens("creditos");
      else hub.setSubtab?.("lotacao");
      hub.setLotMode?.("todos");
      hub.toggleIl?.(ind);
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub", { preserveSublevel: true });
    }
  }

  function remoteSearchItem(row) {
    const type = String(row?.entity_type || "").trim();
    const entityId = String(row?.entity_id || "").trim();
    const meta = row?.meta && typeof row.meta === "object" ? row.meta : {};
    if (!type || !entityId) return null;
    const rawTitle = String(row?.title || entityId);
    const rawSubtitle = String(row?.subtitle || "");
    const key = type === "processo"
      ? cmdNormKey("processo", meta.nr_documento || entityId)
      : type === "contrato"
        ? cmdNormKey("contrato", meta.numero_contrato || entityId)
        : cmdNormKey(type, entityId);

    let title = rawTitle;
    let code = "";
    let summary = rawSubtitle;
    let status = null;
    const dates = [];
    const related = [];

    if (type === "contrato") {
      const num = String(meta.numero_contrato || rawTitle).trim();
      const localC = (window.SCONT_SILOMS_HUB?.getContratos?.() || []).find((c) => cmdNormKey("contrato", c.numero_contrato) === key);
      title = `Contrato ${num}`;
      code = meta.pag ? `PAG ${meta.pag}` : (localC?.pag ? `PAG ${localC.pag}` : "");
      summary = [meta.fornecedor || localC?.fornecedor, meta.objeto || localC?.objeto].filter(Boolean).join(" — ") || rawSubtitle;
      status = cmdContractStatusInfo(localC || meta);
      const val = cmdFmtMoney(meta.valor_total || localC?.valor_total);
      if (val) dates.push(`Valor: ${val}`);
      const vig = cmdFmtDate(localC?.vigencia_fim || localC?.data_fim_vigencia);
      if (vig) dates.push(`Vigência até ${vig}`);
      related.push(...cmdRelatedEventsForContract(num));
    } else if (type === "processo") {
      const nr = String(meta.nr_documento || entityId).replace(/^#/, "").trim();
      const localP = (host().state?.processes || []).find((p) => cmdNormKey("processo", p.doc) === key);
      title = meta.nome_objeto || localP?.nome || `Subprocesso ${nr}`;
      code = [nr ? `Subprocesso nº ${nr}` : "", meta.pag || localP?.pag ? `PAG ${meta.pag || localP?.pag}` : ""].filter(Boolean).join(" · ");
      summary = [localP?.proximoPasso || localP?.etapaInterna, meta.fluxo || meta.categoria].filter(Boolean).join(" · ") || rawSubtitle;
      status = localP
        ? cmdProcessStatusInfo(localP)
        : (meta.coluna_kanban === "arquivado"
            ? { label: "Arquivado no SILOMS", tone: "neutral" }
            : (meta.coluna_kanban ? { label: meta.coluna_kanban === "scont" || meta.coluna_kanban === "na_scont" ? "Na Subseção de Contratos" : meta.coluna_kanban, tone: "info" } : null));
      if (localP?.diasParado > 0) dates.push(`${localP.diasParado} dias úteis sem andamento`);
      if (localP?.cjuExpectedDate) dates.push(`Previsão CJU: ${cmdFmtDate(localP.cjuExpectedDate)}`);
      const lastMov = cmdLastMovementForDoc(nr);
      if (lastMov?.evento) related.push(`Último movimento: ${lastMov.evento}${lastMov.hora ? " · " + lastMov.hora : ""}`);
    } else if (type === "sigadaer") {
      const localD = (window.SCONT_SIGADAER_HUB?.getOverviewItems?.() || []).find((d) => cmdNormKey("sigadaer", d.doc_id) === key);
      title = meta.assunto || localD?.assunto || rawTitle;
      code = [meta.numero || meta.numero_sigad ? `Nº ${meta.numero || meta.numero_sigad}` : "", meta.nup ? `NUP ${meta.nup}` : ""].filter(Boolean).join(" · ");
      summary = [meta.om_origem ? `Origem: ${meta.om_origem}` : "", meta.caixa ? `Caixa: ${meta.caixa}` : "", meta.tipo].filter(Boolean).join(" · ") || rawSubtitle;
      status = localD?.nao_lido ? { label: "Não lido", tone: "warn" } : (meta.estado ? { label: meta.estado, tone: "info" } : null);
      if (meta.data_documento) dates.push(`Documento: ${cmdFmtDate(meta.data_documento)}`);
      if (localD?.prazo_iso) dates.push(`Prazo: ${cmdFmtDate(localD.prazo_iso)}`);
      if (localD?.contrato_id) related.push(`Contrato ${localD.contrato_id}`);
    } else if (type === "zimbra") {
      title = meta.subject || rawTitle || "Mensagem sem assunto";
      code = meta.from_name || meta.from_email ? `De ${meta.from_name || meta.from_email}` : "";
      summary = meta.body_snippet ? String(meta.body_snippet).replace(/\s+/g, " ").trim().slice(0, 180) : rawSubtitle;
      const tri = String(meta.triage_status || "").trim();
      status = tri ? { label: tri, tone: /pend|acao|urg/i.test(tri) ? "warn" : "neutral" } : { label: "E-mail", tone: "neutral" };
      if (meta.received_at) dates.push(`Recebido em ${cmdFmtDate(meta.received_at)}`);
      if (Array.isArray(meta.detected_refs) && meta.detected_refs.length) {
        related.push(`Refs: ${meta.detected_refs.slice(0, 3).join(", ")}`);
      }
    } else if (type === "empenho") {
      title = [meta.identificador || rawTitle, meta.ne && meta.ne !== meta.identificador ? meta.ne : ""].filter(Boolean).join(" · ");
      code = [meta.contrato ? `Contrato ${meta.contrato}` : "", meta.pag ? `PAG ${meta.pag}` : ""].filter(Boolean).join(" · ");
      summary = meta.fornecedor || rawSubtitle;
      status = meta.situacao ? { label: meta.situacao, tone: /pend|anul/i.test(meta.situacao) ? "warn" : "ok" } : null;
      const val = cmdFmtMoney(meta.valor_atual);
      if (val) dates.push(`Valor atual: ${val}`);
      if (meta.contrato) related.push(...cmdRelatedEventsForContract(meta.contrato).slice(0, 1));
    } else if (type === "credito") {
      title = meta.lotacao_indicador ? `Crédito ${meta.lotacao_indicador}` : rawTitle;
      code = [meta.nd_efetiva ? `ND ${meta.nd_efetiva}` : "", meta.plano_interno ? `PI ${meta.plano_interno}` : "", meta.lotacao_ug_exec ? `UGR ${meta.lotacao_ug_exec}` : ""].filter(Boolean).join(" · ");
      summary = [meta.fornecedor, meta.numero_contrato ? `Contrato ${meta.numero_contrato}` : ""].filter(Boolean).join(" · ") || rawSubtitle;
      const saldo = cmdFmtMoney(meta.lotacao_saldo);
      if (saldo) dates.push(`Saldo disponível: ${saldo}`);
      status = meta.elegivel_reforco ? { label: "Elegível p/ reforço", tone: "ok" } : { label: "Crédito", tone: "info" };
    } else if (type === "evento") {
      title = meta.titulo || meta.subtipo || rawTitle;
      code = [meta.numero_contrato ? `Contrato ${meta.numero_contrato}` : "", meta.tipo_rito || ""].filter(Boolean).join(" · ");
      summary = meta.observacoes || rawSubtitle;
      status = meta.status ? { label: meta.status, tone: /concl|encerr/i.test(meta.status) ? "ok" : "info" } : null;
      if (meta.data_gatilho) dates.push(`Data do gatilho: ${cmdFmtDate(meta.data_gatilho)}`);
    }

    return {
      type,
      title,
      code,
      summary,
      status,
      dates,
      related,
      key,
      remote: true,
      run: () => openRemoteSearchItem(type, entityId, meta),
    };
  }

  function clearRemoteSearch() {
    cs.cmdRemote = [];
    cs.cmdRemoteQuery = "";
    cs.cmdRemoteLoading = false;
    cs.cmdRemoteSeq = Number(cs.cmdRemoteSeq || 0) + 1;
    if (cs.cmdRemoteTimer) { clearTimeout(cs.cmdRemoteTimer); cs.cmdRemoteTimer = null; }
    const comp = document.getElementById("ck-chat-composer");
    if (comp) comp.classList.remove("is-loading");
  }

  function scheduleRemoteSearch() {
    if (cs.cmdRemoteTimer) { clearTimeout(cs.cmdRemoteTimer); cs.cmdRemoteTimer = null; }
    const q = String(cs.cmdQuery || "").trim();
    const seq = Number(cs.cmdRemoteSeq || 0) + 1;
    cs.cmdRemoteSeq = seq;
    const comp = document.getElementById("ck-chat-composer");
    if (!cs.cmdOpen || q.length < 2) {
      cs.cmdRemoteLoading = false;
      if (comp) comp.classList.remove("is-loading");
      return;
    }
    cs.cmdRemoteLoading = true;
    if (comp) comp.classList.add("is-loading");
    renderCmdStatus();
    cs.cmdRemoteTimer = setTimeout(async () => {
      cs.cmdRemoteTimer = null;
      let client = null;
      try { client = sb(); } catch (_) { client = null; }
      if (!client || typeof client.rpc !== "function") {
        cs.cmdRemoteLoading = false;
        if (comp) comp.classList.remove("is-loading");
        renderCmdStatus();
        return;
      }
      try {
        const { data, error } = await client.rpc("hub_unified_search", { q, lim: 24 });
        if (seq !== cs.cmdRemoteSeq || !cs.cmdOpen || String(cs.cmdQuery || "").trim() !== q) return;
        cs.cmdRemoteLoading = false;
        if (comp) comp.classList.remove("is-loading");
        if (error) {
          cs.cmdRemote = [];
          cs.cmdRemoteQuery = "";
          renderCmdList();
          return;
        }
        const rows = Array.isArray(data) ? data : [];
        cs.cmdRemote = rows.map(remoteSearchItem).filter(Boolean);
        cs.cmdRemoteQuery = q;
        cs.cmdIndex = 0;
        renderCmdList({ animate: true });
      } catch (_) {
        if (seq === cs.cmdRemoteSeq) {
          cs.cmdRemoteLoading = false;
          if (comp) comp.classList.remove("is-loading");
          cs.cmdRemote = [];
          cs.cmdRemoteQuery = "";
          if (cs.cmdOpen) renderCmdList();
        }
      }
    }, 200);
  }

  function filteredCmds() {
    const normalize = text => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const q = normalize(String(cs.cmdQuery || "").trim());
    if (!q) return cmdItems();
    const found = [];

    // 1. Subprocessos em memória
    let procCount = 0;
    for (const r of host().state?.processes || []) {
      const hay = [r.doc, r.nome, r.pag, r.etapaInterna, r.proximoPasso, r.setorAtual].filter(Boolean).join(" ");
      if (!normalize(hay).includes(q)) continue;
      const dates = [];
      if (r.diasParado > 0) dates.push(`${r.diasParado} dias úteis sem andamento`);
      else dates.push("Atualizado hoje");
      if (r.cjuExpectedDate) dates.push(`Previsão CJU: ${cmdFmtDate(r.cjuExpectedDate)}`);
      const related = [];
      const lastMov = cmdLastMovementForDoc(r.doc);
      if (lastMov?.evento) related.push(`Último movimento: ${lastMov.evento}${lastMov.hora ? " · " + lastMov.hora : ""}`);
      if (r.setorAtual && r.coluna !== "scont") related.push(`Local atual: ${r.setorAtual}`);
      found.push({
        type: "processo",
        title: r.nome || `Subprocesso ${r.doc}`,
        code: [r.doc ? `Subprocesso nº ${r.doc}` : "", r.pag ? `PAG ${r.pag}` : ""].filter(Boolean).join(" · "),
        summary: [r.proximoPasso || r.etapaInterna, r.objeto].filter(Boolean).join(" · "),
        status: cmdProcessStatusInfo(r),
        dates,
        related,
        key: cmdNormKey("processo", r.doc),
        run: () => window.openProcessByNrDoc(r.doc),
      });
      if (++procCount >= 8) break;
    }

    // 2. Contratos em memória
    const contracts = window.SCONT_SILOMS_HUB;
    let contractCount = 0;
    for (const r of contracts?.getContratos?.() || []) {
      const hay = [r.numero_contrato, r.pag, r.fornecedor, r.objeto, r.nup].filter(Boolean).join(" ");
      if (!normalize(hay).includes(q)) continue;
      const dates = [];
      const vig = cmdFmtDate(r.vigencia_fim || r.data_fim_vigencia);
      if (vig) dates.push(`Vigência até ${vig}`);
      const val = cmdFmtMoney(r.valor_total);
      if (val) dates.push(`Valor: ${val}`);
      found.push({
        type: "contrato",
        title: `Contrato ${r.numero_contrato}`,
        code: [r.pag ? `PAG ${r.pag}` : "", r.nup ? `NUP ${r.nup}` : ""].filter(Boolean).join(" · "),
        summary: [r.fornecedor, r.objeto].filter(Boolean).join(" — "),
        status: cmdContractStatusInfo(r),
        dates,
        related: cmdRelatedEventsForContract(r.numero_contrato),
        key: cmdNormKey("contrato", r.numero_contrato),
        run: () => contracts.openContrato(r.numero_contrato),
      });
      if (++contractCount >= 8) break;
    }

    // 3. Ofícios SIGADAER em memória
    const docs = window.SCONT_SIGADAER_HUB;
    let docCount = 0;
    for (const r of docs?.getOverviewItems?.() || []) {
      const hay = [r.numero, r.assunto, r.nup, r.contrato_id, r.om_origem].filter(Boolean).join(" ");
      if (!normalize(hay).includes(q)) continue;
      const dates = [];
      if (r.data_documento) dates.push(`Documento: ${cmdFmtDate(r.data_documento)}`);
      if (r.prazo_iso) dates.push(`Prazo: ${cmdFmtDate(r.prazo_iso)}`);
      const related = [];
      if (r.contrato_id) related.push(`Contrato ${r.contrato_id}`);
      if (r.om_origem) related.push(`Origem: ${r.om_origem}`);
      found.push({
        type: "sigadaer",
        title: r.assunto || r.numero || "Ofício SIGADAER",
        code: [r.numero ? `Nº ${r.numero}` : "", r.nup ? `NUP ${r.nup}` : ""].filter(Boolean).join(" · "),
        summary: [r.om_origem ? `Origem: ${r.om_origem}` : "", r.caixa ? `Caixa: ${r.caixa}` : ""].filter(Boolean).join(" · "),
        status: r.nao_lido ? { label: "Não lido", tone: "warn" } : (r.dias_prazo != null && r.dias_prazo <= 7 ? { label: `Prazo em ${r.dias_prazo}d`, tone: "danger" } : { label: "SIGADAER", tone: "info" }),
        dates,
        related,
        key: cmdNormKey("sigadaer", r.doc_id),
        run: () => docs.openDoc(r.doc_id),
      });
      if (++docCount >= 8) break;
    }

    // 4. E-mails em memória
    const mail = window.SCONT_ZIMBRA_HUB;
    let mailCount = 0;
    for (const r of mail?.getUnifiedMessages?.() || []) {
      const hay = [r.subject, r.from_name, r.from_email, r.body_snippet, Array.isArray(r.detected_refs) ? r.detected_refs.join(" ") : ""].filter(Boolean).join(" ");
      if (!normalize(hay).includes(q)) continue;
      const unread = mail && typeof mail.isMessageRead === "function" ? !mail.isMessageRead(r) : false;
      const dates = [];
      if (r.received_at || r.date) dates.push(`Recebido em ${cmdFmtDate(r.received_at || r.date)}`);
      const related = [];
      if (Array.isArray(r.detected_refs) && r.detected_refs.length) related.push(`Refs: ${r.detected_refs.slice(0, 3).join(", ")}`);
      found.push({
        type: "zimbra",
        title: r.subject || "Mensagem sem assunto",
        code: r.from_name || r.from_email ? `De ${r.from_name || r.from_email}` : "",
        summary: r.body_snippet ? String(r.body_snippet).replace(/\s+/g, " ").trim().slice(0, 180) : (r.from_email || ""),
        status: unread ? { label: "Não lido", tone: "warn" } : { label: "Lido", tone: "neutral" },
        dates,
        related,
        key: cmdNormKey("zimbra", r.id),
        run: () => mail.openUnread(r.id),
      });
      if (++mailCount >= 8) break;
    }

    // 5. Eventos/Ritos em memória
    const evHub = window.SCONT_EVENTOS;
    let evCount = 0;
    for (const r of evHub?.getEvents?.() || []) {
      const hay = [r.titulo, r.numero_contrato, r.tipo_rito, r.subtipo, r.observacoes, r.status].filter(Boolean).join(" ");
      if (!normalize(hay).includes(q)) continue;
      const dates = [];
      if (r.data_gatilho) dates.push(`Gatilho: ${cmdFmtDate(r.data_gatilho)}`);
      found.push({
        type: "evento",
        title: r.titulo || r.subtipo || r.tipo_rito || "Rito contratual",
        code: [r.numero_contrato ? `Contrato ${r.numero_contrato}` : "", r.tipo_rito || ""].filter(Boolean).join(" · "),
        summary: r.observacoes || [r.subtipo, r.responsavel_nome ? `Responsável: ${r.responsavel_nome}` : ""].filter(Boolean).join(" · "),
        status: r.status ? { label: r.status, tone: /concl|encerr/i.test(r.status) ? "ok" : "info" } : null,
        dates,
        related: [],
        key: cmdNormKey("evento", r.id),
        run: () => evHub.openEventOrAlert?.(r.id),
      });
      if (++evCount >= 6) break;
    }

    // 6. Resultados remotos (hub_unified_search 360°) com dedupe
    const seen = new Set(found.map(it => it.key).filter(Boolean));
    for (const remote of cs.cmdRemote || []) {
      if (!remote || !remote.key || seen.has(remote.key)) continue;
      seen.add(remote.key);
      found.push(remote);
    }

    // 7. Ações rápidas compatíveis
    const matchedActions = cmdItems().filter(i => normalize(`${i.title} ${i.tag || ""}`).includes(q));
    return found.concat(matchedActions);
  }

  function getVisibleCmdItems() {
    const all = filteredCmds();
    const activeFilter = cs.cmdFilter || "all";
    if (activeFilter === "all" || !String(cs.cmdQuery || "").trim()) return all;
    return all.filter((it) => it.type === activeFilter);
  }

  function renderCmdStatus(allItems, visibleItems) {
    const statusEl = document.getElementById("ck-cmd-status");
    if (!statusEl) return;
    const q = String(cs.cmdQuery || "").trim();
    if (!q) {
      statusEl.innerHTML = "";
      statusEl.hidden = true;
      return;
    }
    statusEl.hidden = false;
    const total = Array.isArray(allItems) ? allItems.length : filteredCmds().length;
    const shown = Array.isArray(visibleItems) ? visibleItems.length : getVisibleCmdItems().length;
    if (cs.cmdRemoteLoading && total === 0) {
      statusEl.innerHTML = `<span class="ck-chat-assistant-msg is-loading">Buscando na Subseção de Contratos por <strong>“${esc(q)}”</strong>…</span>`;
      return;
    }
    const loadingTag = cs.cmdRemoteLoading ? ` <span class="ck-chat-sync-note">· ampliando busca…</span>` : "";
    if (total === 0) {
      statusEl.innerHTML = `<span class="ck-chat-assistant-msg">Nenhum registro encontrado para <strong>“${esc(q)}”</strong>.</span>`;
      return;
    }
    const filterNote = cs.cmdFilter && cs.cmdFilter !== "all" && shown !== total ? ` (${shown} exibidos)` : "";
    statusEl.innerHTML = `<span class="ck-chat-assistant-msg"><strong>${total} ${total === 1 ? "resultado" : "resultados"}</strong> para <strong>“${esc(q)}”</strong>${filterNote}${loadingTag}</span>`;
  }

  function renderCmdFilters(allItems) {
    const filtersEl = document.getElementById("ck-cmd-filters");
    if (!filtersEl) return;
    const q = String(cs.cmdQuery || "").trim();
    if (!q) {
      const suggestions = [
        { label: "Contratos", q: "202", tone: "contrato" },
        { label: "Subprocessos", q: "26", tone: "subprocesso" },
        { label: "Ofícios SIGADAER", q: "67", tone: "oficio" },
        { label: "Empenhos", q: "NE", tone: "empenho" },
      ];
      filtersEl.innerHTML = `
        <span class="ck-chat-filters-label">Pesquisar por:</span>
        ${suggestions.map((s) => `<button type="button" class="ck-chat-chip is-suggest" data-entity="${s.tone}" data-cmd-suggest="${esc(s.q)}">${esc(s.label)}</button>`).join("")}
      `;
      return;
    }
    const counts = new Map();
    for (const it of allItems) {
      if (it.type === "acao") continue;
      counts.set(it.type, (counts.get(it.type) || 0) + 1);
    }
    const order = ["contrato", "processo", "sigadaer", "zimbra", "empenho", "credito", "evento"];
    const active = cs.cmdFilter || "all";
    const totalEntities = [...counts.values()].reduce((a, b) => a + b, 0);
    if (!totalEntities) {
      filtersEl.innerHTML = "";
      return;
    }
    const chips = [
      `<button type="button" role="tab" aria-selected="${active === "all"}" class="ck-chat-chip ${active === "all" ? "is-active" : ""}" data-cmd-filter="all">Todos <b>${allItems.length}</b></button>`,
    ];
    for (const t of order) {
      const qty = counts.get(t);
      if (!qty) continue;
      const meta = CMD_ENTITY_META[t] || CMD_ENTITY_META.acao;
      const ico = window.SCONT_ICONS ? window.SCONT_ICONS.icon(meta.icon, { size: 13 }) : "";
      chips.push(
        `<button type="button" role="tab" aria-selected="${active === t}" class="ck-chat-chip ${active === t ? "is-active" : ""}" data-entity="${meta.tone}" data-cmd-filter="${t}">${ico}<span>${esc(meta.plural)}</span><b>${qty}</b></button>`
      );
    }
    filtersEl.innerHTML = chips.join("");
  }

  function updateCmdSelection() {
    const list = document.getElementById("ck-cmd-list");
    if (!list) return;
    const cards = list.querySelectorAll("[data-cmd-idx]");
    cards.forEach((card, idx) => {
      const sel = idx === cs.cmdIndex;
      card.classList.toggle("is-selected", sel);
      card.setAttribute("aria-selected", sel ? "true" : "false");
      if (sel) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  }

  function renderCmdList(opts = {}) {
    const list = document.getElementById("ck-cmd-list");
    if (!list) return;
    const q = String(cs.cmdQuery || "").trim();
    const allItems = filteredCmds();
    renderCmdFilters(allItems);
    const items = getVisibleCmdItems();
    if (cs.cmdIndex >= items.length) cs.cmdIndex = Math.max(0, items.length - 1);
    renderCmdStatus(allItems, items);

    if (!items.length) {
      list.innerHTML = `<div class="ck-chat-empty">Nenhum resultado. Tente buscar pelo número do contrato, NUP, subprocesso, ofício ou remetente.</div>`;
      return;
    }

    const renderActionRow = (it, idx) => {
      const isSelected = idx === cs.cmdIndex;
      const ico = window.SCONT_ICONS ? window.SCONT_ICONS.icon(it.icon || "sparkles", { size: 15 }) : "";
      return `
        <button type="button" role="option" aria-selected="${isSelected ? "true" : "false"}" class="ck-gh-action ${isSelected ? "is-selected" : ""}" data-cmd-idx="${idx}">
          <span class="ck-gh-action-left">
            <span class="ck-gh-action-ico" aria-hidden="true">${ico}</span>
            <span class="ck-gh-action-title">${esc(it.title)}</span>
          </span>
          <span class="ck-gh-action-tag">${esc(it.tag || "Atalho")}</span>
        </button>
      `;
    };

    if (!q) {
      list.innerHTML = `
        <div class="ck-gh-section-label">Ações rápidas</div>
        <div class="ck-gh-action-list">${items.map((it, idx) => renderActionRow(it, idx)).join("")}</div>
      `;
      return;
    }

    const calIco = window.SCONT_ICONS ? window.SCONT_ICONS.icon("clock", { size: 12 }) : "";
    const linkIco = window.SCONT_ICONS ? window.SCONT_ICONS.icon("link", { size: 12 }) : "";
    const entityRows = [];
    const actionRows = [];

    items.forEach((it, idx) => {
      if (it.type === "acao") {
        actionRows.push(renderActionRow(it, idx));
        return;
      }
      const meta = CMD_ENTITY_META[it.type] || CMD_ENTITY_META.acao;
      const ico = window.SCONT_ICONS ? window.SCONT_ICONS.icon(meta.icon, { size: 16 }) : "";
      const isSelected = idx === cs.cmdIndex;
      const statusHtml = it.status && it.status.label
        ? `<span class="ck-chat-status-pill is-${esc(it.status.tone || "neutral")}">${esc(it.status.label)}</span>`
        : "";
      const datesHtml = Array.isArray(it.dates) && it.dates.length
        ? it.dates.map((d) => `<span class="ck-gh-meta-item">${calIco}<span>${esc(d)}</span></span>`).join("")
        : "";
      const relHtml = Array.isArray(it.related) && it.related.length
        ? it.related.map((r) => `<span class="ck-gh-meta-item is-rel">${linkIco}<span>${esc(r)}</span></span>`).join("")
        : "";
      const metaRow = (datesHtml || relHtml)
        ? `<div class="ck-gh-row-meta">${datesHtml}${relHtml}</div>`
        : "";

      entityRows.push(`
        <button type="button" role="option" aria-selected="${isSelected ? "true" : "false"}" class="ck-gh-row ${isSelected ? "is-selected" : ""}" data-entity="${meta.tone}" data-cmd-idx="${idx}">
          <span class="ck-gh-row-ico" aria-hidden="true">${ico}</span>
          <span class="ck-gh-row-main">
            <span class="ck-gh-row-top">
              <span class="ck-gh-row-title-wrap">
                <span class="ck-chat-entity-badge" data-entity="${meta.tone}">${esc(meta.label)}</span>
                <strong class="ck-gh-row-title">${esc(it.title)}</strong>
                ${it.code ? `<span class="ck-gh-row-code">${esc(it.code)}</span>` : ""}
              </span>
              ${statusHtml}
            </span>
            ${it.summary ? `<span class="ck-gh-row-summary">${esc(it.summary)}</span>` : ""}
            ${metaRow}
          </span>
        </button>
      `);
    });

    list.innerHTML = `
      ${entityRows.length ? `<div class="ck-gh-list">${entityRows.join("")}</div>` : ""}
      ${actionRows.length ? `<div class="ck-gh-section-label is-sub">Ações</div><div class="ck-gh-action-list">${actionRows.join("")}</div>` : ""}
    `;

    if (opts.animate && window.SCONT_MOTION?.staggerReveal) {
      window.SCONT_MOTION.staggerReveal(list, ".ck-gh-row");
    }
  }

  function openCmd(initialQuery = "") {
    if (!cs.authorized) return;
    window.SCONT_OVERLAYS?.closeAllExcept("search");
    ensureOverlays();
    const el = ensureInlineSearch();
    if (!el) return;
    const hdr = document.querySelector(".top-header");
    if (hdr) {
      document.documentElement.style.setProperty("--ck-header-h", `${Math.round(hdr.getBoundingClientRect().height)}px`);
    }
    cs.cmdOpen = true;
    cs.cmdQuery = typeof initialQuery === "string" ? initialQuery : "";
    cs.cmdFilter = "all";
    cs.cmdIndex = 0;
    clearRemoteSearch();
    document.body.classList.add("ck-search-open");
    const inp = el.querySelector("#ck-cmd-input");
    const clearBtn = el.querySelector("#ck-cmd-clear");
    if (inp) inp.value = cs.cmdQuery;
    if (clearBtn) clearBtn.hidden = !cs.cmdQuery.length;
    renderCmdList();
    if (cs.cmdQuery.trim().length >= 2) scheduleRemoteSearch();
    if (window.SCONT_MOTION?.expandInlinePanel) {
      window.SCONT_MOTION.expandInlinePanel(el, {
        duration: 300,
        onComplete: () => { if (inp) inp.focus(); },
      });
    } else {
      el.classList.add("is-open");
      el.setAttribute("aria-hidden", "false");
    }
    if (inp) requestAnimationFrame(() => inp.focus());
  }
  function closeCmd() {
    cs.cmdOpen = false;
    clearRemoteSearch();
    document.body.classList.remove("ck-search-open");
    const el = document.getElementById("ck-inline-search");
    if (!el) {
      window.SCONT_OVERLAYS?.syncLocks?.();
      return;
    }
    if (window.SCONT_MOTION?.collapseInlinePanel) {
      window.SCONT_MOTION.collapseInlinePanel(el, {
        duration: 220,
        onComplete: () => window.SCONT_OVERLAYS?.syncLocks?.(),
      });
    } else {
      el.classList.remove("is-open");
      el.setAttribute("aria-hidden", "true");
      window.SCONT_OVERLAYS?.syncLocks?.();
    }
  }
  function toggleCmd() {
    if (cs.cmdOpen) closeCmd();
    else openCmd();
  }

  async function triggerOnDemandPdfAudit(spec) {
    const al = spec?.data?.alert;
    const scanJob = spec?.data?.job;
    if (!al || !al.auditoria_pendente || !al.doc_id) return;
    const docId = String(al.doc_id);
    const pends = Array.isArray(al.pendentes_auditoria_pdf) ? al.pendentes_auditoria_pdf : [];

    // 1. Tenta ler resultado já pré-carregado no cache SQL (siloms_pdf_audits) antes de acionar o iMac
    try {
      const nids = pends.map((p) => String(p?.nuxeo_id || "").trim()).filter(Boolean);
      if (nids.length && sb()) {
        const { data, error } = await sb()
          .from("siloms_pdf_audits")
          .select("nuxeo_id,status,metodo_extracao,erro_extracao,estrutura_email_ok,parece_ne_siafi,nes_pdf,cabecalhos_encontrados,sinais_webmail")
          .in("nuxeo_id", nids)
          .eq("status", "completed");
        if (!error && Array.isArray(data) && data.length > 0) {
          const nesProc = (al.nes_processo || []).map((x) => String(x).toUpperCase());
          const byNid = new Map(data.map((r) => [String(r.nuxeo_id), r]));
          const avs = [];
          let emailOk = false;
          let neDivMsg = null;
          for (const p of pends) {
            const hit = byNid.get(String(p.nuxeo_id || ""));
            if (!hit) continue;
            const nesPdf = (hit.nes_pdf || []).map((x) => String(x).toUpperCase());
            const neDiv = !!(nesProc.length && nesPdf.length && !nesProc.some((n) => nesPdf.includes(n)));
            const ok = !!(hit.estrutura_email_ok && !neDiv);
            avs.push({
              seq: p.seq,
              documento: p.documento,
              nuxeo_id: p.nuxeo_id,
              metodo_extracao: `sql:${hit.metodo_extracao || "pdf"}`,
              estrutura_email_ok: !!hit.estrutura_email_ok,
              parece_ne_siafi: !!hit.parece_ne_siafi,
              ne_divergente: neDiv,
              eh_email_valido: ok,
              nes_processo: nesProc,
              nes_pdf: nesPdf,
            });
            if (ok) { emailOk = true; break; }
            if (neDiv) neDivMsg = `O comprovante anexado cita ${nesPdf.join(", ")}, mas este processo trata de ${nesProc.join(", ")}.`;
          }
          if (emailOk || avs.length >= nids.length) {
            al.auditoria_pendente = false;
            al.auditoria_pdf = { ...(al.auditoria_pdf || {}), pendente: false, avaliacoes: avs };
            al.email_anexado = emailOk;
            al.alerta_sem_email = !emailOk;
            al.elegivel = emailOk;
            al.motivos_bloqueio = emailOk ? [] : [neDivMsg || "O documento anexado não apresentou comprovante válido de e-mail."];
            if (cs.sheet === spec) renderSheet();
            return;
          }
        }
      }
    } catch { /* tabela opcional */ }

    // 2. Se não está no SQL, dispara auditoria sob demanda com prioridade máxima na fila
    const jaRodando = cs.jobs.some(
      (j) => j.plugin === "siloms"
        && j.action === "audit_pdf_single"
        && ["pending", "claimed", "running"].includes(j.status)
        && String(j.params?.doc_id || "") === docId
    );
    if (jaRodando) return;
    spec.onDemandAuditing = true;
    if (cs.sheet === spec) renderSheet();
    await enqueueJob(
      "siloms",
      "audit_pdf_single",
      "read_only",
      {
        doc_id: docId,
        parent_scan_job_id: scanJob?.id || null,
        pendentes: pends,
        headless: cs.form.headless,
      },
      {
        toastTitle: `Conferindo anexo · Doc ${docId}`,
        toastDetail: "Auditoria priorizada na fila da estação.",
      }
    );
  }

  function openSheet(spec) {
    if (!cs.authorized) return;
    window.SCONT_OVERLAYS?.closeAllExcept("cockpit_sheet");
    ensureOverlays();
    if (spec.type === "alert") {
      const actions = buildCleanFallbackActions(spec.data.alert || {});
      spec.actionIdx = 0;
      spec.draftDespacho = actions[0]?.despacho || "";
    }
    cs.sheet = spec;
    const sheetEl = document.querySelector("#ck-sheet-bg .ck-sheet");
    if (sheetEl) sheetEl.dataset.kind = spec.type || "";
    renderSheet();
    requestAnimationFrame(() => {
      const bg = document.getElementById("ck-sheet-bg");
      if (bg) bg.classList.add("open");
    });
    if (spec.type === "alert" && spec.data?.alert?.auditoria_pendente) {
      triggerOnDemandPdfAudit(spec);
    }
  }
  function closeSheet() {
    if (cs.sheet?.aiAbort) { try { cs.sheet.aiAbort.abort(); } catch {} }
    cs.sheet = null;
    const bg = document.getElementById("ck-sheet-bg");
    if (bg) bg.classList.remove("open");
  }

  function runDiagAction(actionId, job = null) {
    if (actionId === "siloms_auth") return enqueueJob("siloms", "auth", "read_only", {});
    if (actionId === "sigadaer_auth") return openSigadaerAuthModal({ source: "diag_action" });
    if (actionId === "ping") return enqueueJob("system", "ping", "read_only", {});
    if (actionId === "station") return openSheet({ type: "station" });
    if (actionId === "open_job") {
      const target = job || cs.jobs.find((x) => x.status === "failed") || cs.jobs[0] || null;
      if (target) return openSheet({ type: "job", data: target });
      return toast("Detalhes desta operação não estão mais disponíveis na fila.");
    }
    if (actionId === "copy_error") {
      const msg = job?.error_message || cs.jobs[0]?.error_message || "";
      if (msg) return copyText(String(msg), "Diagnóstico copiado");
    }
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

  function renderAlertSheet(spec, opts = {}) {
    const al = spec.data.alert || {};
    const av = (al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]) || null;
    const actions = buildCleanFallbackActions(al);
    const idx = Math.min(spec.actionIdx || 0, Math.max(0, actions.length - 1));
    const chosen = actions[idx] || actions[0];
    const neProc = formatListPt(al.nes_processo || []) || "";
    const nePdf = av && Array.isArray(av.nes_pdf) && av.nes_pdf.length ? formatListPt(av.nes_pdf) : "";
    const isNeDiv = !!(av && av.ne_divergente && neProc && nePdf);
    const isEmpenhoNoLugar = !!(al.empenho_no_lugar_email || av?.empenho_no_lugar_email);
    const nesDetectadas = formatListPt(
      (Array.isArray(al.nes_detectadas) && al.nes_detectadas.length ? al.nes_detectadas : null)
      || (Array.isArray(av?.nes_detectadas) && av.nes_detectadas.length ? av.nes_detectadas : null)
      || av?.nes_pdf
      || []
    );
    const isCtrl = al.remetente_categoria === "controle_interno";
    const motivoLimpo = cleanReasonText(al);
    const destLabel = chosen.destino_label || (chosen.destino_perfil === "CONTRATOS" ? "Subseção de Contratos" : chosen.destino_perfil) || "Próxima etapa";
    const silomsUrl = getSilomsDirectUrl(al);
    const aiMerit = isOwnerAiAllowed() ? loadAiMeritCache(al) : null;
    const tipoLabel = al.tipo_subprocesso ? String(al.tipo_subprocesso).replace("_", " ").toUpperCase() : "";
    const fiscalMail = spec.fiscalMail || buildFiscalEmailDraft(al);
    const isInlineDesktop = Boolean(opts.inlineDesktop);
    const subView = spec.subView || (isInlineDesktop ? "anexos" : "menu");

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

    const statusCardHtml = al.auditoria_pendente ? `
      <div class="ck-as-alert warn">
        <div class="ck-as-alert-title">Conferindo comprovante de e-mail agora…</div>
        <div class="ck-as-alert-desc">Este processo foi priorizado automaticamente na estação. O resultado aparecerá assim que a leitura do anexo concluir.</div>
      </div>` : (al.elegivel ? `
      <div class="ck-as-alert ok">
        <div class="ck-as-alert-title">Comprovante de e-mail validado</div>
        <div class="ck-as-alert-desc">O anexo foi conferido e o processo está liberado para encaminhamento.</div>
      </div>` : `
      <div class="ck-as-alert ${isNeDiv || isCtrl || isEmpenhoNoLugar ? "error" : "warn"}">
        <div class="ck-as-alert-title">${esc(chosen.titulo || "Atenção necessária")}</div>
        <div class="ck-as-alert-desc">${esc(motivoLimpo)}</div>
        ${isEmpenhoNoLugar ? `
          <div class="ck-as-diff">
            <div class="ck-as-diff-item bad"><span>No lugar do e-mail</span><strong class="tabular">${esc(nesDetectadas || "Nota de Empenho")}</strong></div>
          </div>` : (isNeDiv ? `
          <div class="ck-as-diff">
            <div class="ck-as-diff-item"><span>No processo</span><strong class="tabular">${esc(neProc)}</strong></div>
            <span class="ck-as-diff-sep">≠</span>
            <div class="ck-as-diff-item bad"><span>No anexo</span><strong class="tabular">${esc(nePdf)}</strong></div>
          </div>` : "")}
      </div>`);

    const anexosPanelHtml = `
      <div class="ck-subpanel">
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
                <span class="ck-as-v tabular">${esc(neProc)}${Array.isArray(al.nes_processo) && al.nes_processo[0] ? ` ${renderEmpenhoBadgeHtml(al.nes_processo[0])}` : ""}</span>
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
              <button type="button" class="ck-btn quiet" id="ck-ai-merit-btn" style="height:28px;font-size:12px;">${aiMerit ? "Reanalisar" : "Analisar com IA"}</button>
            </div>
            ${aiMerit ? `
              <div class="ck-ai-body">${esc(aiMerit.resumo_merito || "")}</div>
              ${aiMerit.acao_sugerida ? `<div class="ck-ai-sug"><strong>Ação:</strong> ${esc(aiMerit.acao_sugerida)}</div>` : ""}
              ${aiMerit.despacho_saneador ? `<div style="margin-top:8px;"><button type="button" class="ck-btn" id="ck-ai-use-merit-desp" style="height:30px;font-size:12px;">Aplicar despacho sugerido</button></div>` : ""}
            ` : `<div class="ck-ai-hint">Avalia o mérito do processo sob demanda (salvo por movimentação).</div>`}
          </div>` : ""}
      </div>`;

    const isReturnMode = subView === "devolver";
    const forwardPanelHtml = `
      <div class="ck-subpanel">
        <div class="ck-dest-box">
          <div class="ck-dest-head">
            <span class="ck-dest-title">${isReturnMode ? "Devolver com ressalva para" : "Encaminhar para"}</span>
            <button type="button" class="ck-btn quiet" id="ck-toggle-aci-remap" style="height:26px;font-size:11.5px;">Remapear caixas</button>
          </div>
          <div class="ck-dest-grid">
            ${actions.map((act, i) => `
              <button type="button" class="ck-dest-btn ${!spec.customPerfil && i === idx ? "active" : ""}" data-pick-action="${i}">
                <span class="ck-dest-btn-label">${esc(btnShortLabel(act))}</span>
                <span class="ck-dest-btn-hint">${esc(btnHint(act))}</span>
              </button>`).join("")}
          </div>
          ${renderProfilePickerBlock({
            scopeId: "cabine-alert",
            selectedPerfil: spec.customPerfil || "",
            canSync: cs.authorized,
          })}
          ${spec.showAciRemap ? (() => {
            const pm = getPerfilMap();
            return `
            <div class="ck-remap-box">
              <div><strong>Nomes exatos das caixas no SILOMS</strong> (edite qualquer uma se mudar):</div>
              <div class="ck-remap-grid">
                <div class="ck-remap-field"><label>Subseção de Contratos</label><input type="text" id="ck-map-scont" class="ck-input" value="${esc(pm.scont)}" /></div>
                <div class="ck-remap-field"><label>Gestor de Contratos</label><input type="text" id="ck-map-gestor" class="ck-input" value="${esc(pm.gestor)}" /></div>
                <div class="ck-remap-field"><label>ACI-2</label><input type="text" id="ck-map-aci2" class="ck-input" value="${esc(pm.aci2)}" /></div>
                <div class="ck-remap-field"><label>Fiscal de Contrato</label><input type="text" id="ck-map-fiscal" class="ck-input" value="${esc(pm.fiscal)}" /></div>
              </div>
              <div class="ck-remap-row">
                <button type="button" class="ck-btn quiet" id="ck-map-reset" style="height:30px;font-size:12px;">Restaurar padrões</button>
                <button type="button" class="ck-btn primary" id="ck-aci-remap-save" style="height:30px;font-size:12px;">Salvar caixas</button>
              </div>
            </div>`;
          })() : ""}
        </div>

        <div class="ck-field">
          <div class="ck-as-field-head">
            <label class="ck-label" for="ck-draft-despacho" style="margin:0;">${isReturnMode ? "Ressalva / despacho de devolução" : "Despacho no SILOMS"}</label>
            ${isOwnerAiAllowed() ? `<button type="button" class="ck-ai-gen-btn" id="ck-ai-stream-btn"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Gerar com IA</span></button>` : ""}
          </div>
          <textarea id="ck-draft-despacho" class="ck-textarea" placeholder="${isReturnMode ? "Descreva a ressalva para devolução..." : "Escreva o despacho ou gere com IA..."}">${esc(spec.draftDespacho ?? chosen.despacho ?? "")}</textarea>
        </div>

        <div class="ck-sheet-footer">
          <div class="ck-as-route-line">
            ${spec.customPerfil
              ? `Insere o perfil <strong>${esc(spec.customPerfil)}</strong> no fluxo e avança no SILOMS.`
              : (chosen.precisa_inserir_etapa
                ? `Insere <strong>${esc(destLabel)}</strong> se necessário e avança no SILOMS.`
                : `Avança diretamente para <strong>${esc(destLabel)}</strong>.`)}
          </div>
          <div class="ck-as-actions">
            <button type="button" class="ck-btn primary ck-btn-touch" id="ck-prep-dispatch" style="flex:1;justify-content:center;">${isReturnMode ? "Preparar devolução" : "Preparar encaminhamento"}</button>
            <button type="button" class="ck-btn ck-btn-touch" id="ck-copy-dispatch">Copiar</button>
          </div>
        </div>
      </div>`;

    const actionMenuHtml = `
      <div class="ck-action-menu-grid" role="list" aria-label="Ações do subprocesso">
        <button type="button" class="ck-action-tile" data-ck-subview="anexos">
          <span class="ck-action-tile-ico blue">${ic("paperclip", 17)}</span>
          <span class="ck-action-tile-copy">
            <strong>Conferir anexos e auditoria</strong>
            <span>${esc(av?.documento ? `Anexo: ${av.documento}` : "Metadados, despacho recebido e análise IA")}</span>
          </span>
          <span class="ck-chevron" aria-hidden="true">${ic("chevron-right", 16)}</span>
        </button>
        <button type="button" class="ck-action-tile" data-ck-subview="encaminhar">
          <span class="ck-action-tile-ico green">${ic("send", 17)}</span>
          <span class="ck-action-tile-copy">
            <strong>Encaminhar no SILOMS</strong>
            <span>Destino sugerido: ${esc(destLabel)}</span>
          </span>
          <span class="ck-chevron" aria-hidden="true">${ic("chevron-right", 16)}</span>
        </button>
        <button type="button" class="ck-action-tile" data-ck-subview="devolver">
          <span class="ck-action-tile-ico amber">${ic("undo", 17)}</span>
          <span class="ck-action-tile-copy">
            <strong>Devolver com ressalva</strong>
            <span>Registrar pendência e retornar o processo</span>
          </span>
          <span class="ck-chevron" aria-hidden="true">${ic("chevron-right", 16)}</span>
        </button>
     </div>
      <div class="ck-menu-foot-actions">
        <button type="button" class="ck-btn quiet ck-btn-touch" id="ck-dismiss-alert" style="width:100%;justify-content:center;">Arquivar pendência na Cabine</button>
      </div>`;

    const subViewTitles = {
      anexos: "Anexos e Conferência",
      encaminhar: "Encaminhar no SILOMS",
      devolver: "Devolver com Ressalva",
      fiscal: "E-mail ao Fiscal",
    };

    const navHtml = isInlineDesktop ? `
      <div class="ck-detail-tabs" role="tablist" aria-label="Ações do subprocesso">
        <button type="button" role="tab" aria-selected="${subView === "anexos" ? "true" : "false"}" class="ck-detail-tab ${subView === "anexos" ? "active" : ""}" data-ck-subview="anexos">Anexos</button>
        <button type="button" role="tab" aria-selected="${subView === "encaminhar" ? "true" : "false"}" class="ck-detail-tab ${subView === "encaminhar" ? "active" : ""}" data-ck-subview="encaminhar">Encaminhar</button>
        <button type="button" role="tab" aria-selected="${subView === "devolver" ? "true" : "false"}" class="ck-detail-tab ${subView === "devolver" ? "active" : ""}" data-ck-subview="devolver">Devolver</button>
        <button type="button" class="ck-btn quiet" id="ck-dismiss-alert" style="margin-left:auto;height:28px;font-size:11.5px;">Arquivar</button>
      </div>` : (subView !== "menu" ? `
      <div class="ck-subview-bar">
        <button type="button" class="ck-subview-back" data-ck-subview="menu">‹ Voltar às ações</button>
        <strong>${esc(subViewTitles[subView] || "")}</strong>
      </div>` : "");

    const activeBodyHtml = subView === "menu"
      ? actionMenuHtml
      : subView === "anexos"
        ? anexosPanelHtml
        : forwardPanelHtml;

    return `
      <div class="ck-as-head">
        <div class="ck-as-title">${esc(cleanTitle(al.nome || `Subprocesso ${al.doc_id}`))}</div>
        <div class="ck-as-meta-bar">
          <div class="ck-as-chips">
            ${tipoLabel ? `<span class="ck-as-chip type">${esc(tipoLabel)}</span>` : ""}
            <span class="ck-as-chip tabular">PAG ${esc(al.pag || "—")}</span>
            <span class="ck-as-chip tabular">#${esc(al.doc_id || "—")}</span>
          </div>
          ${silomsUrl ? `<a class="ck-siloms-pill" href="${esc(silomsUrl)}" target="_blank" rel="noopener noreferrer" data-siloms-open="${esc(silomsUrl)}" data-siloms-doc="${esc(al.doc_id || "")}"><span>Abrir no SILOMS</span><svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3.5 8.5L8.5 3.5M8.5 3.5H4.25M8.5 3.5V7.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : ""}
        </div>
      </div>

      ${statusCardHtml}
      ${navHtml}
      ${activeBodyHtml}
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
          ${d.secondary && d.secondary.id !== "open_job"
            ? `<button type="button" class="ck-btn" data-diag-act="${esc(d.secondary.id)}">${esc(d.secondary.label)}</button>`
            : `<button type="button" class="ck-btn" data-diag-act="copy_error">Copiar erro técnico</button>`}
        </div>
      </div>` : ""}

      <div class="ck-kv">
        <div class="ck-kv-row"><span class="ck-kv-k">Situação</span><span class="ck-kv-v">${esc(stLabel(job.status))}</span></div>
        ${job.preview_summary?.total_na_grid != null ? `<div class="ck-kv-row"><span class="ck-kv-k">Processos na caixa</span><span class="ck-kv-v tabular">${esc(job.preview_summary.total_na_grid)}</span></div>` : ""}
        ${job.preview_summary?.inspecionados != null ? `<div class="ck-kv-row"><span class="ck-kv-k">Processos verificados</span><span class="ck-kv-v tabular">${esc(job.preview_summary.inspecionados)}</span></div>` : ""}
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
          <summary>Detalhes técnicos (${jobLogs.length} registro${jobLogs.length === 1 ? "" : "s"})</summary>
          <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
            ${job.error_message ? `<div class="ck-debug-copy-row"><button type="button" class="ck-btn quiet" data-diag-act="copy_error">Copiar erro técnico</button></div><div class="ck-log-line error"><div class="ck-log-meta"><span>ERRO BRUTO</span></div><div class="ck-log-msg">${esc(job.error_message)}</div></div>` : ""}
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
    const dotTone = st.code || (st.online ? "online" : "offline");
    const cleanLogs = cs.logs.slice(0, 12);
    const canControlVpn = Boolean(st.isMacBook && isGestorUser());
    const vpn = st.vpn || getVpnState(a);
    const vpnPending = cs.vpnModePending;
    const effectiveVpnMode = vpnPending ? vpnPending.targetMode : vpn.mode;
    const vpnCountdown = (vpn.connected && effectiveVpnMode !== "always_on" && vpn.idleDisconnectAt)
      ? fmtVpnCountdown(vpn.idleDisconnectAt)
      : "";
    const vpnStatusLine = vpn.connected
      ? (effectiveVpnMode === "always_on"
        ? "Conectada · Plantão ativo na rede interna"
        : (vpnCountdown ? `Conectada · auto-desconexão em ${vpnCountdown}` : "Conectada · auto-desconexão ociosa (5 min)"))
      : "Desconectada · sobe automaticamente sob demanda";
    const vpnSwitchSub = vpnPending
      ? (vpnPending.targetMode === "always_on"
        ? "Ativando ping ao vivo na estação local…"
        : "Voltando ao modo sob demanda na estação local…")
      : "Mantém a VPN ativa para ping ao vivo do SILOMS e SIGADAER; ao desligar, desconecta após ociosidade";

    return `
      <div class="ck-st-hero">
        <div class="ck-st-hero-top">
          <div class="ck-st-id">
            ${renderStationStateIconSvg(dotTone, st.net, vpn)}
            <div>
              <div class="ck-st-name">${esc(st.label || "Estação")}</div>
              <div class="ck-st-meta">${esc(a?.os_version || "macOS")} · contato ${esc(relAge(a?.last_heartbeat_at))}</div>
            </div>
          </div>
          <span class="ck-st-badge ${sessTone}">${esc(sessTxt)}</span>
        </div>
      </div>

      ${canControlVpn ? `
      <div class="ck-group">
        <div class="ck-group-label">VPN Intraer (MacBook)</div>
        <div class="ck-st-card">
          <button type="button" class="ck-st-tile ck-vpn-tile ${vpn.connected ? "is-connected" : ""}" data-st-act="${vpn.connected ? "vpn_disconnect" : "vpn_connect"}">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>${vpn.connected ? `<path d="m9 12 2 2 4-4"/>` : `<path d="M12 8v4"/><path d="M12 16h.01"/>`}</svg></span>
            <span class="ck-st-tile-title">${vpn.connected ? "Desconectar VPN Intraer" : "Conectar VPN Intraer"}</span>
            <span class="ck-st-tile-sub ck-vpn-countdown tabular" data-vpn-countdown data-idle-at="${esc(vpn.idleDisconnectAt || "")}" data-vpn-connected="${vpn.connected ? "1" : "0"}" data-vpn-mode="${esc(vpn.mode)}">${esc(vpnStatusLine)}</span>
          </button>
          <div class="ck-st-row ck-vpn-plantao">
            <div>
              <div class="ck-st-row-title">Ping ao vivo INTRAER SILOMS</div>
              <div class="ck-st-row-sub" data-vpn-mode-sub>${esc(vpnSwitchSub)}</div>
            </div>
            <label class="ck-switch ${vpnPending ? "is-busy" : ""}">
              <input id="ck-sh-vpn-plantao" type="checkbox" ${effectiveVpnMode === "always_on" ? "checked" : ""} ${vpnPending ? "disabled" : ""} />
              <span class="ck-switch-track"></span>
            </label>
          </div>
        </div>
      </div>` : ""}

      <div class="ck-group">
        <div class="ck-group-label">Ações rápidas</div>
        <div class="ck-st-grid">
          <button type="button" class="ck-st-tile primary" data-st-act="siloms_auth">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg></span>
            <span class="ck-st-tile-title">Renovar SILOMS</span>
            <span class="ck-st-tile-sub">Login manual na estação</span>
          </button>
          <button type="button" class="ck-st-tile primary" data-st-act="sigadaer_auth">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><circle cx="12" cy="11" r="2.2"/><path d="M9.5 16a3 3 0 0 1 5 0"/></svg></span>
            <span class="ck-st-tile-title">Renovar SIGADAER</span>
            <span class="ck-st-tile-sub">Login individual no Hub</span>
          </button>
          <button type="button" class="ck-st-tile" data-st-act="collector_sync">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg></span>
            <span class="ck-st-tile-title">Atualizar SCONT</span>
            <span class="ck-st-tile-sub">Sincronizar painel</span>
          </button>
          <button type="button" class="ck-st-tile" data-st-act="ping">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg></span>
            <span class="ck-st-tile-title">Verificar conexão</span>
            <span class="ck-st-tile-sub">Verificar resposta</span>
          </button>
          <button type="button" class="ck-st-tile span-2" data-st-act="self_update">
            <span class="ck-st-ico"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg></span>
            <span class="ck-st-tile-title">Atualizar agente</span>
            <span class="ck-st-tile-sub">Baixar última versão da estação local</span>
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
        <summary>Registro de atividades (${cs.logs.length})</summary>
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

  function bindAlertInteractivePanel(containerEl, spec, onRerender) {
    if (!containerEl || !spec) return;
    const al = spec.data.alert || {};
    const actions = buildCleanFallbackActions(al);

    containerEl.querySelectorAll("[data-ck-subview]").forEach((btn) => {
      btn.onclick = () => {
        const nextView = btn.dataset.ckSubview;
        spec.subView = nextView;
        if (nextView === "devolver") {
          const retIdx = actions.findIndex((a) => /CONTRATOS|DEVOLV|RESSALVA/i.test(`${a.destino_perfil || ""} ${a.titulo || ""}`));
          if (retIdx >= 0) {
            spec.actionIdx = retIdx;
            if (!spec.draftDespacho) spec.draftDespacho = actions[retIdx]?.despacho || "";
          }
        }
        onRerender();
      };
    });

    const ta = containerEl.querySelector("#ck-draft-despacho");
    if (ta) ta.oninput = () => { spec.draftDespacho = ta.value; };

    containerEl.querySelectorAll("[data-pick-action]").forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.pickAction);
        spec.actionIdx = idx;
        spec.customPerfil = "";
        spec.draftDespacho = actions[idx]?.despacho || "";
        onRerender();
      };
    });

    bindProfilePickerEvents(containerEl, "cabine-alert", (perfilEscolhido) => {
      spec.customPerfil = perfilEscolhido;
      if (!spec.draftDespacho || !spec.draftDespacho.trim()) {
        spec.draftDespacho = `Encaminho a ${perfilEscolhido} para providências.`;
      }
      onRerender();
    }, () => {
      spec.customPerfil = "";
      onRerender();
    });

    const prepBtn = containerEl.querySelector("#ck-prep-dispatch");
    if (prepBtn) {
      prepBtn.onclick = () => {
        const chosen = actions[spec.actionIdx || 0] || actions[0];
        const despacho = (spec.draftDespacho || chosen?.despacho || "").trim();
        if (!despacho) { toast("Escreva o despacho antes de preparar o envio."); return; }
        const docId = String(al.doc_id || "");
        const perfilFinal = (spec.customPerfil || chosen.destino_perfil || "").trim();
        pushToast({
          group: `enqueue_dispatch_${docId}`,
          title: `Encaminhando #${docId}`,
          detail: `Preparando envio para ${perfilFinal || "o SILOMS"} na estação…`,
          level: "info",
          ttl: 3200,
        });
        if (cs.sheet && cs.sheet === spec) closeSheet();
        enqueueJob("siloms", "dispatch", "dry_run", {
          doc_id: docId,
          despacho,
          add_perfil: perfilFinal,
          headless: cs.form.headless,
        }, { silentToast: true });
      };
    }

    const copyBtn = containerEl.querySelector("#ck-copy-dispatch");
    if (copyBtn) copyBtn.onclick = () => copyText((spec.draftDespacho || "").trim(), "Despacho copiado");

    const disBtn = containerEl.querySelector("#ck-dismiss-alert");
    if (disBtn) disBtn.onclick = () => dismissAlert(spec.data.key);

    const aiMeritBtn = containerEl.querySelector("#ck-ai-merit-btn");
    if (aiMeritBtn) {
      aiMeritBtn.onclick = () => {
        const chosen = actions[spec.actionIdx || 0] || actions[0];
        runAiMeritAnalysis(al, chosen, aiMeritBtn);
      };
    }

    const aiUseDesp = containerEl.querySelector("#ck-ai-use-merit-desp");
    if (aiUseDesp) {
      aiUseDesp.onclick = () => {
        const cached = loadAiMeritCache(al);
        if (cached?.despacho_saneador) {
          spec.draftDespacho = cached.despacho_saneador;
          spec.subView = "encaminhar";
          toast("Despacho sugerido aplicado.");
          onRerender();
        }
      };
    }

    const remapToggle = containerEl.querySelector("#ck-toggle-aci-remap");
    if (remapToggle) {
      remapToggle.onclick = () => {
        spec.showAciRemap = !spec.showAciRemap;
        onRerender();
      };
    }
    const remapSave = containerEl.querySelector("#ck-aci-remap-save");
    if (remapSave) {
      remapSave.onclick = () => {
        savePerfilMap({
          scont: containerEl.querySelector("#ck-map-scont")?.value,
          gestor: containerEl.querySelector("#ck-map-gestor")?.value,
          aci2: containerEl.querySelector("#ck-map-aci2")?.value,
          fiscal: containerEl.querySelector("#ck-map-fiscal")?.value,
        });
        spec.showAciRemap = false;
        toast("Mapeamento de caixas do SILOMS atualizado.");
        onRerender();
      };
    }
    const mapReset = containerEl.querySelector("#ck-map-reset");
    if (mapReset) {
      mapReset.onclick = () => {
        resetPerfilMap();
        toast("Caixas restauradas para o padrão.");
        onRerender();
      };
    }
    const aiStreamBtn = containerEl.querySelector("#ck-ai-stream-btn");
    if (aiStreamBtn && ta) {
      aiStreamBtn.onclick = () => {
        const chosen = actions[spec.actionIdx || 0] || actions[0];
        streamAiDespacho(al, chosen, ta, aiStreamBtn);
      };
    }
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
      titleEl.textContent = al.remetente_categoria === "controle_interno" ? "Retorno do Controle Interno" : "Conferência e Encaminhamento";
      bodyEl.innerHTML = renderAlertSheet(cs.sheet, { inlineDesktop: false });
      bindAlertInteractivePanel(bodyEl, cs.sheet, () => renderSheet());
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

    } else if (cs.sheet.type === "wave") {
      titleEl.textContent = "Acompanhamento da atualização";
      bodyEl.innerHTML = renderWaveSheet(cs.sheet.data || {});
      const stopWaveBtn = bodyEl.querySelector("#ck-wave-stop-btn");
      if (stopWaveBtn) stopWaveBtn.onclick = () => cancelWaveJobs(stopWaveBtn);
      bodyEl.querySelectorAll("[data-wave-open-job]").forEach((el) => {
        el.onclick = () => {
          const j = cs.jobs.find((x) => String(x.id) === String(el.dataset.waveOpenJob));
          if (j) openSheet({ type: "job", data: j });
        };
      });

    } else if (cs.sheet.type === "station") {
      titleEl.textContent = "Estação e Preferências";
      bodyEl.innerHTML = renderStationSheet();
      const dp = bodyEl.querySelector("#ck-sh-despacho");
      if (dp) dp.oninput = () => (cs.form.despacho = dp.value);
      const lm = bodyEl.querySelector("#ck-sh-limit");
      if (lm) lm.oninput = () => (cs.form.limit = lm.value);
      const hd = bodyEl.querySelector("#ck-sh-headless");
      if (hd) hd.onchange = () => (cs.form.headless = hd.checked);
      const vp = bodyEl.querySelector("#ck-sh-vpn-plantao");
      if (vp) {
        vp.onchange = async () => {
          const nextMode = vp.checked ? "always_on" : "on_demand";
          const prevMode = nextMode === "always_on" ? "on_demand" : "always_on";
          cs.vpnModePending = { jobId: null, targetMode: nextMode, prevMode, startedAt: Date.now() };
          renderSheet();
          const created = await enqueueJob("system", "vpn_set_mode", "read_only", { mode: nextMode }, {
            silentToast: true,
            allowConcurrent: true,
          });
          if (!created || !created.id) {
            cs.vpnModePending = null;
            if (cs.sheet?.type === "station") renderSheet();
            return;
          }
          if (cs.vpnModePending && !cs.vpnModePending.jobId) {
            cs.vpnModePending.jobId = String(created.id);
          }
          if (created.status === "completed" || created.status === "failed" || created.status === "cancelled") {
            handleVpnModeJobUpdate(created);
          }
        };
      }
      bodyEl.querySelectorAll("[data-st-act]").forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.stAct;
          if (k === "siloms_auth") enqueueJob("siloms", "auth", "read_only", {});
          else if (k === "sigadaer_auth") openSigadaerAuthModal({ source: "station" });
          else if (k === "collector_sync") enqueueJob("collector", "sync", "read_only", {});
          else if (k === "ping") enqueueJob("system", "ping", "read_only", {});
          else if (k === "self_update") enqueueJob("system", "self_update", "read_only", {});
          else if (k === "vpn_connect") {
            enqueueJob("system", "vpn_connect", "read_only", {}, {
              toastTitle: "Conectando VPN Intraer",
              toastDetail: "Acionando túnel INTRAER no MacBook…",
            });
          } else if (k === "vpn_disconnect") {
            enqueueJob("system", "vpn_disconnect", "read_only", {}, {
              toastTitle: "Desconectando VPN Intraer",
              toastDetail: "Encerrando túnel INTRAER no MacBook…",
            });
          }
        };
      });
      syncMissionTimer();
    } else if (cs.sheet.type === "new_subprocess") {
      titleEl.textContent = "Novo Subprocesso no SILOMS";
      bodyEl.innerHTML = renderNewSubprocessSheet();
      bindNewSubprocessSheet(bodyEl);
    }
  }

  function bindKeys() {
    if (cs.keyBound) return;
    cs.keyBound = true;
    document.addEventListener("keydown", (e) => {
      if (!cs.authorized) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); cs.cmdOpen ? closeCmd() : openCmd(); }
      else if (e.key === "Escape" && !window.SCONT_OVERLAYS) {
        if (sigAuthModal.open) closeSigadaerAuthModal();
        else if (cs.verifyMenuOpen) { cs.verifyMenuOpen = false; rerender(); }
        else if (cs.cmdOpen) closeCmd();
        else if (cs.sheet) closeSheet();
      }
    });
    document.addEventListener("click", (e) => {
      if (!cs.verifyMenuOpen) return;
      if (!e.target.closest("#ck-verify-split") && !e.target.closest("#ck-verify-mobile-portal")) {
        cs.verifyMenuOpen = false;
        rerender();
      }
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
        const [localId, a, j, l, i] = await Promise.all([
          detectLocalAgent(false),
          sb().from("cockpit_agent_status").select("*").order("last_heartbeat_at", { ascending: false }).limit(10),
          sb().from("cockpit_jobs").select("*").order("created_at", { ascending: false }).limit(25),
          sb().from("cockpit_logs").select("*").order("created_at", { ascending: false }).limit(80),
          sb().from("cockpit_inbox").select("*").order("received_at", { ascending: false, nullsFirst: false }).limit(40),
        ]);
        if (!a.error) {
          const allAgents = a.data || [];
          cs.agents = allAgents;
          const isAlive = (ag) => ag && ag.last_heartbeat_at && ((Date.now() - new Date(ag.last_heartbeat_at).getTime()) / 1000 <= STALE_SEC);
          const localRec = localId ? allAgents.find((x) => x.agent_id === localId) : null;
          const firstAlive = allAgents.find(isAlive);
          const nextAgent = (localRec && isAlive(localRec)) ? localRec : (firstAlive || localRec || allAgents[0] || null);
          if (nextAgent && cs.vpnModeSyncAt && (Date.now() - cs.vpnModeSyncAt) < 12000 && cs.vpnModeSyncedValue) {
            const hbMs = nextAgent.last_heartbeat_at ? new Date(nextAgent.last_heartbeat_at).getTime() : 0;
            if (!hbMs || hbMs < cs.vpnModeSyncAt) {
              nextAgent.vpn_mode = cs.vpnModeSyncedValue;
            }
          }
          cs.agent = nextAgent;
        }
        if (!j.error) {
          cs.jobs = j.data || [];
          if (cs.vpnModePending?.jobId) {
            const pj = cs.jobs.find((x) => String(x.id) === String(cs.vpnModePending.jobId));
            if (pj && ["completed", "failed", "cancelled", "expired"].includes(pj.status)) {
              handleVpnModeJobUpdate(pj);
            }
          }
        }
        if (!l.error) cs.logs = l.data || [];
        if (!i.error) cs.inbox = i.data || [];
        if (!profilesState.loaded && !profilesState.loading && typeof loadProfilesCatalog === "function") {
          loadProfilesCatalog(false);
        }
        if (!flowsState.loaded && !flowsState.loading && typeof loadFlowsCatalog === "function") {
          loadFlowsCatalog(false);
        }
        if (!docsSqlState.loaded && !docsSqlState.loading && typeof loadSubprocessDocsIndex === "function") {
          loadSubprocessDocsIndex(false);
        }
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
        if (window.SCONT_NOTIF && typeof window.SCONT_NOTIF.refresh === "function") window.SCONT_NOTIF.refresh();
        if (cs.sheet && cs.sheet.type !== "alert") {
          renderSheet();
        } else if (cs.sheet && cs.sheet.type === "alert" && cs.sheet.data?.alert?.auditoria_pendente) {
          const openDocId = String(cs.sheet.data.alert.doc_id || "");
          const scanId = cs.sheet.data.job?.id;
          const updatedJob = cs.jobs.find((x) => x.id === scanId) || cs.jobs.find((x) => x.plugin === "siloms" && x.preview_summary);
          if (updatedJob && openDocId) {
            const pends = updatedJob.preview_summary?.pendencias_acao || updatedJob.preview_summary?.alertas || [];
            const foundAl = pends.find((x) => String(x?.doc_id || "") === openDocId);
            const foundEl = (updatedJob.preview_items || []).find((x) => String(x?.doc_id || "") === openDocId);
            const nextRec = foundAl || foundEl;
            if (nextRec && !nextRec.auditoria_pendente) {
              cs.sheet.data.alert = nextRec;
              cs.sheet.data.job = updatedJob;
              cs.sheet.onDemandAuditing = false;
              const acts = buildCleanFallbackActions(nextRec);
              cs.sheet.draftDespacho = acts[0]?.despacho || cs.sheet.draftDespacho;
              renderSheet();
            }
          }
        }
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

  function patchVpnCountdownLive() {
    const el = document.querySelector("[data-vpn-countdown]");
    if (!el) return;
    const connected = el.dataset.vpnConnected === "1";
    const mode = el.dataset.vpnMode || "on_demand";
    const idleAt = el.dataset.idleAt || "";
    if (connected && mode !== "always_on" && idleAt) {
      const rem = fmtVpnCountdown(idleAt);
      const txt = rem ? `Conectada · auto-desconexão em ${rem}` : "Conectada · encerrando por ociosidade…";
      if (el.textContent !== txt) el.textContent = txt;
    }
  }

  function syncMissionTimer() {
    const hasActive = cs.jobs.some((j) => ["pending", "claimed", "running"].includes(j.status));
    const hasVpnCountdown = Boolean(cs.sheet?.type === "station" && document.querySelector("[data-vpn-countdown][data-vpn-connected='1'][data-idle-at]:not([data-idle-at=''])"));
    if ((hasActive && (host().ui?.tab === "cockpit" || cs.sheet)) || hasVpnCountdown) {
      if (!cs.missionTimer) {
        cs.bgPollCounter = 0;
        cs.missionTimer = setInterval(() => {
          const stillActive = cs.jobs.some((j) => ["pending", "claimed", "running"].includes(j.status));
          const stillVpn = Boolean(cs.sheet?.type === "station" && document.querySelector("[data-vpn-countdown][data-vpn-connected='1'][data-idle-at]:not([data-idle-at=''])"));
          if ((!stillActive || (host().ui?.tab !== "cockpit" && !cs.sheet)) && !stillVpn) {
            clearInterval(cs.missionTimer);
            cs.missionTimer = null;
            return;
          }
          patchVpnCountdownLive();
          if (stillActive) {
            patchActiveMissionBanner();
            patchBgStrip();
            // Polling leve de garantia a cada ~3.6s enquanto houver tarefa ativa (principal ou 2º plano)
            cs.bgPollCounter = (cs.bgPollCounter + 1) % 4;
            if (cs.bgPollCounter === 0 && !document.hidden) refresh(true);
          }
        }, 900);
      }
    } else if (cs.missionTimer) {
      clearInterval(cs.missionTimer);
      cs.missionTimer = null;
    }
  }

  function multiSourceLabel(job) {
    const p = String(job?.plugin || "").toLowerCase();
    const a = String(job?.action || "").toLowerCase();
    if (p === "sigadaer" && a === "audit_portarias") return "Portarias";
    if (p === "sigadaer") return "SIGADAER";
    if (p === "zimbra") return "Zimbra";
    if (p === "siloms") return "SILOMS";
    if (p === "collector") return "SCONT";
    if (p === "system") return "Estação";
    return (p || "Fonte").toUpperCase();
  }

  function fmtJobDurationShort(job, m) {
    if (m?.elapsedMs != null && Number.isFinite(m.elapsedMs) && m.elapsedMs > 0) {
      return `${(m.elapsedMs / 1000).toFixed(1).replace(".", ",")}s`;
    }
    const startMs = new Date(job.started_at || job.created_at).getTime();
    const endMs = job.finished_at ? new Date(job.finished_at).getTime() : Date.now();
    const sec = Math.max(0.1, (endMs - startMs) / 1000);
    return sec < 60 ? `${sec.toFixed(1).replace(".", ",")}s` : `${Math.floor(sec / 60)}m${Math.round(sec % 60)}s`;
  }

  function renderMultiProgressItemsHtml(jobs) {
    const order = { sigadaer: 1, zimbra: 2, siloms: 3, collector: 4, system: 5 };
    const sorted = [...jobs].sort((a, b) => {
      const oa = order[String(a.plugin || "").toLowerCase()] || 9;
      const ob = order[String(b.plugin || "").toLowerCase()] || 9;
      if (oa !== ob) return oa - ob;
      return String(a.action || "").localeCompare(String(b.action || ""));
    });
    return sorted.map((j) => {
      const jLogs = cs.logs.filter((l) => l.job_id === j.id);
      const m = getMissionModel(j, jLogs);
      const st = j.status;
      const isDone = st === "completed" || st === "awaiting_approval" || st === "approved";
      const isFail = st === "failed" || st === "cancelled" || st === "expired";
      const isPending = st === "pending";
      const stateCls = isDone ? "is-done" : (isFail ? "is-error" : (isPending ? "is-pending" : "is-running"));
      const icoSvg = isDone
        ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`
        : isFail
          ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`
          : isPending
            ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>`
            : `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`;
      const statusTxt = isDone
        ? fmtJobDurationShort(j, m)
        : isFail
          ? (st === "cancelled" ? "Parado" : "Falhou")
          : isPending
            ? "Na fila"
            : (m.parsedCount
              ? `${m.parsedCount.cur}/${m.parsedCount.tot}`
              : (m.pct != null ? `${m.pct}%` : (m.subtitle.length > 34 ? `${m.subtitle.slice(0, 34)}…` : m.subtitle)));
      return `
        <div class="ck-mp-item ${stateCls}" data-open-job="${esc(j.id)}" title="${esc(m.subtitle)}">
          <span class="ck-mp-ico">${icoSvg}</span>
          <span class="ck-mp-name">${esc(multiSourceLabel(j))}</span>
          <span class="ck-mp-status tabular">${esc(statusTxt)}</span>
        </div>`;
    }).join("");
  }

  function patchActiveMissionBanner() {
    const banner = document.getElementById("ck-mission-banner");
    if (!banner) return false;

    const multiJobs = getMultiSourceBannerJobs();
    if (banner.dataset.multiMode === "1") {
      if (multiJobs.length < 2) return false;
      const cancellableNow = getCancellableWaveJobs(multiJobs);
      if (String(banner.dataset.cancelCount || "0") !== String(cancellableNow.length)) return false;
      const listEl = banner.querySelector(".ck-multi-progress");
      if (listEl) listEl.innerHTML = renderMultiProgressItemsHtml(multiJobs);
      const runningCount = multiJobs.filter((j) => ["pending", "claimed", "running"].includes(j.status)).length;
      const doneCount = multiJobs.length - runningCount;
      const subEl = banner.querySelector("[data-m-sub]");
      const activeFirst = multiJobs.find((j) => j.status === "running") || multiJobs.find((j) => ["claimed", "pending"].includes(j.status));
      const activeModel = activeFirst ? getMissionModel(activeFirst, cs.logs.filter((l) => l.job_id === activeFirst.id)) : null;
      const nextSub = activeModel
        ? `${multiSourceLabel(activeFirst)}: ${activeModel.subtitle}`
        : `${doneCount} de ${multiJobs.length} fontes concluídas`;
      if (subEl && subEl.textContent !== nextSub) subEl.textContent = nextSub;
      const pctEl = banner.querySelector("[data-m-pct]");
      const fillEl = banner.querySelector("[data-m-fill]");
      const wavePct = Math.round((doneCount / multiJobs.length) * 100);
      if (pctEl) pctEl.textContent = `${doneCount}/${multiJobs.length}`;
      if (fillEl) fillEl.style.transform = `scaleX(${Math.max(0.08, wavePct / 100)}) translateZ(0)`;
      const footEl = banner.querySelector("[data-m-foot]");
      if (footEl && multiJobs[0]) footEl.textContent = relAge(multiJobs[0].created_at);
      return true;
    }

    const active = getPrimaryActiveJob();
    if (!active || banner.dataset.jobId !== String(active.id)) return false;

    const jobLogs = cs.logs.filter((l) => l.job_id === active.id);
    const m = getMissionModel(active, jobLogs);

    banner.classList.toggle("stalled", Boolean(m.stalled));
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

    const trackEl = banner.querySelector(".ck-progress-track");
    if (trackEl) trackEl.classList.toggle("is-indeterminate", Boolean(m.indeterminate));

    const fillEl = banner.querySelector("[data-m-fill]");
    if (fillEl) {
      const scale = m.pct != null ? Math.max(0.05, Math.min(1, m.pct / 100)) : 0.25;
      fillEl.style.transform = `scaleX(${scale}) translateZ(0)`;
    }

    const pctEl = banner.querySelector("[data-m-pct]");
    if (pctEl) pctEl.textContent = m.pctLabel;

    const footEl = banner.querySelector("[data-m-foot]");
    if (footEl) footEl.textContent = m.elapsed;

    banner.querySelectorAll("[data-m-step]").forEach((el) => {
      const idx = Number(el.dataset.mStep);
      el.classList.toggle("done", idx < m.stepIdx);
      el.classList.toggle("active", idx === m.stepIdx);
    });
    return true;
  }

  function patchBgStrip() {
    const bgJob = getBackgroundActiveJob();
    const strip = document.getElementById("ck-bg-strip");
    if (!bgJob || !strip || strip.dataset.jobId !== String(bgJob.id)) return false;

    const jobLogs = cs.logs.filter((l) => l.job_id === bgJob.id);
    const m = getMissionModel(bgJob, jobLogs);

    strip.classList.toggle("stalled", Boolean(m.stalled));
    const titleEl = strip.querySelector("[data-bg-title]");
    if (titleEl) {
      const t = m.parsedCount ? `${m.title} · ${m.parsedCount.cur} de ${m.parsedCount.tot}` : m.title;
      if (titleEl.textContent !== t) titleEl.textContent = t;
    }
    const subEl = strip.querySelector("[data-bg-sub]");
    if (subEl && subEl.textContent !== m.subtitle) subEl.textContent = m.subtitle;
    const pctEl = strip.querySelector("[data-bg-pct]");
    if (pctEl) pctEl.textContent = m.pctLabel;
    const fillEl = strip.querySelector("[data-bg-fill]");
    if (fillEl) {
      const scale = m.pct != null ? Math.max(0.05, Math.min(1, m.pct / 100)) : 0.25;
      fillEl.style.transform = `scaleX(${scale}) translateZ(0)`;
    }
    const ageEl = strip.querySelector("[data-bg-age]");
    if (ageEl) ageEl.textContent = m.elapsed;
    return true;
  }

  function renderBgStrip(activeAlerts) {
    const bgJob = getBackgroundActiveJob();
    if (bgJob) {
      const jobLogs = cs.logs.filter((l) => l.job_id === bgJob.id);
      const m = getMissionModel(bgJob, jobLogs);
      const heading = m.parsedCount ? `${m.title} · ${m.parsedCount.cur} de ${m.parsedCount.tot}` : m.title;
      return `<div class="ck-bg-strip ${m.stalled ? "stalled" : ""}" id="ck-bg-strip" data-job-id="${esc(bgJob.id)}">
        <div class="ck-bg-row">
          <span class="ck-bg-pulse ${m.stalled ? "warn" : ""}"></span>
          <div class="ck-bg-copy">
            <div class="ck-bg-head">
              <span class="ck-bg-title" data-bg-title>${esc(heading)}</span>
              <span class="ck-bg-meta tabular"><span data-bg-pct>${m.pct}%</span> · <span data-bg-age>${esc(m.elapsed)}</span></span>
            </div>
            <div class="ck-bg-sub" data-bg-sub>${esc(m.subtitle)}</div>
            <div class="ck-bg-track"><div class="ck-bg-fill" data-bg-fill style="transform:scaleX(${Math.max(0.05, Math.min(1, m.pct / 100))}) translateZ(0);"></div></div>
          </div>
          <div class="ck-bg-actions">
            <button type="button" class="ck-btn quiet" style="height:26px;padding:0 9px;font-size:11px;" data-open-job="${esc(bgJob.id)}">Detalhes</button>
            <button type="button" class="ck-btn danger" style="height:26px;padding:0 9px;font-size:11px;" data-ck-cancel="${esc(bgJob.id)}">Parar</button>
          </div>
        </div>
      </div>`;
    }

    // Se existem cards com auditoria_pendente mas nenhum job audit_pdfs/audit_pdf_single rodando, oferece retomada em 1 clique
    const pendsAlerts = (activeAlerts || []).filter((x) => x.alert?.auditoria_pendente);
    const hasSingleAudit = cs.jobs.some((j) => j.action === "audit_pdf_single" && ["pending", "claimed", "running"].includes(j.status));
    if (pendsAlerts.length > 0 && !hasSingleAudit) {
      const scanJob = pendsAlerts[0].job;
      return `<div class="ck-bg-strip paused">
        <div class="ck-bg-row">
          <span class="ck-bg-pulse warn static"></span>
          <div class="ck-bg-copy">
            <div class="ck-bg-head">
              <span class="ck-bg-title">${plural(pendsAlerts.length, "anexo aguardando conferência", "anexos aguardando conferência")}</span>
            </div>
            <div class="ck-bg-sub">A auditoria em segundo plano está parada. Clique em um processo para conferir na hora ou retome todos agora.</div>
          </div>
          <div class="ck-bg-actions">
            <button type="button" class="ck-btn primary" style="height:27px;padding:0 11px;font-size:11.5px;" data-ck-act="resume_bg_audit" data-scan-id="${esc(scanJob?.id || "")}">Conferir agora</button>
          </div>
        </div>
      </div>`;
    }

    // Se o último job de segundo plano falhou recentemente (<10 min) e não foi dispensado
    const recentFail = cs.jobs.find(
      (j) => isBackgroundJob(j)
        && j.status === "failed"
        && !cs.dismissedBgIds.has(j.id)
        && (Date.now() - new Date(j.finished_at || j.created_at).getTime()) < 600000
    );
    if (recentFail) {
      return `<div class="ck-bg-strip stalled">
        <div class="ck-bg-row">
          <span class="ck-bg-pulse warn static"></span>
          <div class="ck-bg-copy">
            <div class="ck-bg-head"><span class="ck-bg-title">${esc(jobTitle(recentFail))} não concluída</span></div>
            <div class="ck-bg-sub">${esc((recentFail.error_message || "Falha temporária na estação.").slice(0, 160))}</div>
          </div>
          <div class="ck-bg-actions">
            <button type="button" class="ck-btn" style="height:26px;padding:0 9px;font-size:11px;" data-banner-diag="retry_job" data-banner-job="${esc(recentFail.id)}">Tentar de novo</button>
            <button type="button" class="ck-btn quiet" style="height:26px;padding:0 8px;font-size:11px;" data-dismiss-bg="${esc(recentFail.id)}">×</button>
          </div>
        </div>
      </div>`;
    }
    return "";
  }

  function syncVerifyMobilePortal() {
    let portal = document.getElementById("ck-verify-mobile-portal");
    const isMob = typeof window !== "undefined" && window.innerWidth < 1024;
    if (!cs.verifyMenuOpen || !isMob || host().ui?.tab !== "cockpit") {
      if (portal) portal.remove();
      return;
    }
    if (!portal) {
      portal = document.createElement("div");
      portal.id = "ck-verify-mobile-portal";
      document.body.appendChild(portal);
    }
    portal.innerHTML = `
      <div class="ck-split-backdrop open" data-ck-portal-act="close_verify_menu" aria-hidden="true"></div>
      <div class="ck-split-menu open is-mobile-portal" role="menu" aria-label="Opções de conferência">
        <div class="ck-split-menu-head">
          <span>Escolher rotina</span>
          <button type="button" class="ck-split-close-mob" data-ck-portal-act="close_verify_menu" aria-label="Fechar menu">${ic("x", 15)}</button>
        </div>
        <button type="button" class="ck-split-item" role="menuitem" data-ck-portal-act="verify_all">
          <span class="ck-split-item-ico all">${ic("refresh", 14)}</span>
          <span class="ck-split-item-copy"><strong>Conferência completa</strong><span>SIGADAER + SILOMS + Zimbra em paralelo</span></span>
        </button>
        <button type="button" class="ck-split-item" role="menuitem" data-ck-portal-act="verify_sigadaer">
          <span class="ck-split-item-ico sig">${ic("tab-sigadaer", 14)}</span>
          <span class="ck-split-item-copy"><strong>Atualizar apenas SIGADAER</strong><span>Sincronizar caixa de entrada e ofícios</span></span>
        </button>
        <button type="button" class="ck-split-item" role="menuitem" data-ck-portal-act="verify_siloms">
          <span class="ck-split-item-ico sil">${ic("tab-contracts", 14)}</span>
          <span class="ck-split-item-copy"><strong>Atualizar apenas SILOMS</strong><span>Auditar subprocessos e anexos pendentes</span></span>
        </button>
        <button type="button" class="ck-split-item" role="menuitem" data-ck-portal-act="verify_zimbra">
          <span class="ck-split-item-ico zim">${ic("tab-mail", 14)}</span>
          <span class="ck-split-item-copy"><strong>Atualizar apenas Zimbra</strong><span>Sincronizar e-mails e triagem institucional</span></span>
        </button>
        <div class="ck-split-divider" role="separator"></div>
        <button type="button" class="ck-split-item highlight" role="menuitem" data-ck-portal-act="verify_routine">
          <span class="ck-split-item-ico rot">${ic("list-checks", 14)}</span>
          <span class="ck-split-item-copy"><strong>Despachos rotineiros</strong><span>Empenhos (fiscal e autuação SILOMS) + Portarias (SIGADAER)</span></span>
        </button>
      </div>`;
    portal.onclick = (ev) => {
      const btn = ev.target.closest("[data-ck-portal-act]");
      if (!btn) return;
      const k = btn.dataset.ckPortalAct;
      cs.verifyMenuOpen = false;
      portal.remove();
      if (k === "close_verify_menu") { rerender(); return; }
      const fake = document.querySelector(`#ck-root [data-ck-act="${k}"]`);
      if (fake) fake.click();
      else {
        rerender();
        if (k === "verify_all") enqueueJob("siloms", "run", "dry_run", { rotina: cs.form.rotina, all_flows: cs.form.allFlows, headless: cs.form.headless });
      }
    };
  }

  function rerender() {
    if (host().ui?.tab !== "cockpit") { syncMissionTimer(); syncVerifyMobilePortal(); return; }
    const c = document.getElementById("app-content");
    if (!c) return;
    let root = c.querySelector("#ck-root");
    if (!root) {
      cs.slotCache = { topbar: "", banner: "", toolbar: "", bg: "", body: "" };
      if (window.SCONT_MOTION) window.SCONT_MOTION.revertScope("cockpit-body");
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
      const multiJobs = getMultiSourceBannerJobs();
      const active = getPrimaryActiveJob();
      const existingMission = banEl.querySelector("#ck-mission-banner");
      const sameMulti = multiJobs.length >= 2 && existingMission && existingMission.dataset.multiMode === "1";
      const sameSingle = multiJobs.length < 2 && active && existingMission && existingMission.dataset.multiMode !== "1" && existingMission.dataset.jobId === String(active.id);
      if (sameMulti || sameSingle) {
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
    syncVerifyMobilePortal();

    const bgEl = root.querySelector("#ck-slot-bg");
    if (bgEl) {
      const bgActive = getBackgroundActiveJob();
      const existingBg = bgEl.querySelector("#ck-bg-strip");
      if (bgActive && existingBg && existingBg.dataset.jobId === String(bgActive.id)) {
        patchBgStrip();
      } else if (parts.bg !== cs.slotCache.bg) {
        cs.slotCache.bg = parts.bg;
        bgEl.innerHTML = parts.bg;
      }
    }

    const bodyEl = root.querySelector("#ck-slot-body");
    if (bodyEl && parts.body !== cs.slotCache.body) {
      if (window.SCONT_MOTION) window.SCONT_MOTION.revertScope("cockpit-body");
      cs.slotCache.body = parts.body;
      bodyEl.innerHTML = parts.body;
      bindDesktopDetailPane(root);
      if (window.SCONT_MOTION) {
        window.SCONT_MOTION.initScrollCards(bodyEl, {
          scope: "cockpit-body",
          selector: ".ck-mail-row, .ck-wait",
        });
      }
    }

    syncMissionTimer();
  }

  // Uma assinatura por módulo. Descarte explícito antes de recriar o canal.
  window.scontWatch = function (state, key, connect, changes, after = () => {}) {
    const client = sb();
    let timer, failures = state[key + "Failures"] || 0, stopped = false, pending = false, again = false;
    let since = new Date(Date.now() - 5000).toISOString();
    const events = new AbortController();
    const active = () => !stopped && state[key] === channel;
    async function recover() {
      if (!active() || !navigator.onLine) return;
      if (pending) { again = true; return; }
      pending = true;
      const next = new Date(Date.now() - 5000).toISOString();
      try {
        await Promise.all(Object.entries(changes).map(async ([table, apply]) => {
          const time = table === "movements" ? "detectado_em" : "updated_at";
          const id = ({sigadaer_docs:"doc_id", siloms_empenhos:"id_chave"})[table] || "id";
          for (let offset = 0; active(); offset += 100) {
            const {data, error} = await client.from(table).select("*").gt(time, since)
              .order(time).order(id).range(offset, offset + 99);
            if (error) throw error;
            if (!active()) return;
            for (const row of data || []) apply(row);
            if (!data || data.length < 100) break;
          }
        }));
        if (active()) { since = next; after(); }
      } catch (_) {
        if (active()) retry();
      } finally {
        pending = false;
        if (again) { again = false; recover(); }
      }
    }
    function retry() {
      if (timer || !active()) return;
      timer = setTimeout(async () => {
        timer = null;
        if (!active() || !navigator.onLine) return;
        channel.stopWatch();
        try { await client.removeChannel(channel); } catch (_) {}
        if (state[key] !== channel) return;
        state[key] = null;
        state[key + "Since"] = since;
        state[key + "Failures"] = failures;
        connect();
      }, Math.min(30000, 500 * 2 ** Math.min(failures++, 6)));
    }
    function wake() {
      if (document.hidden || !active()) return;
      if (failures || channel.state && channel.state !== "joined") retry();
      recover();
    }
    const channel = state[key];
    channel.stopWatch = () => { stopped = true; clearTimeout(timer); events.abort(); };
    window.addEventListener("online", wake, {signal:events.signal});
    document.addEventListener("visibilitychange", wake, {signal:events.signal});
    let joined = false;
    if (state[key + "Since"]) since = state[key + "Since"];
    channel.subscribe(status => {
      if (!active()) return;
      if (key === "hubLiveChannel") state.realtimeStatus = status;
      if (status === "SUBSCRIBED") {
        clearTimeout(timer); timer = null; failures = 0;
        if (joined || state[key + "Since"]) recover();
        joined = true;
        delete state[key + "Since"];
        delete state[key + "Failures"];
      } else if (["CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(status)) retry();
    });
  };

  // Motor unificado de Ping Sonoro (Web Audio estilo Apple) + Web Notification + Throttle anti-rajada
  const liveNotify = (() => {
    const SOUND_KEY = "scont_live_ping_sound";

    const lastBySource = {};
    let audioCtx = null;

    function isSoundEnabled() {
      try {
        const v = localStorage.getItem(SOUND_KEY);
        return v === null ? true : v !== "0";
      } catch (_) {
        return true;
      }
    }

    function setSoundEnabled(enabled) {
      try {
        localStorage.setItem(SOUND_KEY, enabled ? "1" : "0");
      } catch (_) {}
      if (enabled) unlockAudio();
    }

    function ensureAudioCtx() {
      if (audioCtx) return audioCtx;
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try {
        audioCtx = new Ctx();
      } catch (_) {
        audioCtx = null;
      }
      return audioCtx;
    }

    function unlockAudio() {
      const ctx = ensureAudioCtx();
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
    }

    if (typeof window !== "undefined") {
      const onceUnlock = () => {
        unlockAudio();
        window.removeEventListener("pointerdown", onceUnlock, true);
        window.removeEventListener("keydown", onceUnlock, true);
      };
      window.addEventListener("pointerdown", onceUnlock, true);
      window.addEventListener("keydown", onceUnlock, true);
    }

    function playPing(source = "siloms", force = false) {
      if (!force && !isSoundEnabled()) return false;
      const now = Date.now();

      if (!force && lastBySource[source] && now - lastBySource[source] < 2400) return false;
      lastBySource[source] = now;
      const ctx = ensureAudioCtx();
      if (!ctx) return false;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      try {
        const t0 = ctx.currentTime + 0.01;
        const notes = source === "zimbra" ? [{f:1046.5,d:0.12,off:0,g:0.08},{f:783.99,d:0.22,off:0.09,g:0.09}] : source === "sigadaer"
          ? [{ f: 783.99, d: 0.14, off: 0, g: 0.09 }, { f: 1174.66, d: 0.22, off: 0.085, g: 0.10 }]
          : source === "urgent"
            ? [{ f: 880.0, d: 0.13, off: 0, g: 0.11 }, { f: 1318.51, d: 0.24, off: 0.08, g: 0.12 }]
            : [{ f: 659.25, d: 0.14, off: 0, g: 0.085 }, { f: 987.77, d: 0.20, off: 0.085, g: 0.095 }];
        notes.forEach((n) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(n.f, t0 + n.off);
          gain.gain.setValueAtTime(0.0001, t0 + n.off);
          gain.gain.exponentialRampToValueAtTime(n.g, t0 + n.off + 0.018);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.off + n.d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0 + n.off);
          osc.stop(t0 + n.off + n.d + 0.02);
        });
        return true;
      } catch (_) {
        return false;
      }
    }

    function sendSystemNotification(title, body, tag, onClick) {
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      if (!document.hidden && tag !== "scont_ping_test") return;
      try {
        const n = new Notification(title, {
          body: String(body || "").slice(0, 180),
          tag: tag || `scont_${Date.now()}`,
          silent: false,
        });
        n.onclick = () => {
          try { window.focus(); } catch (_) {}
          try { n.close(); } catch (_) {}
          if (typeof onClick === "function") onClick();
        };
      } catch (_) {}
    }

    function notify({ source = "siloms", title = "Subseção de Contratos", body = "", tag = "", force = false, onClick = null } = {}) {
      playPing(source, force);
      sendSystemNotification(title, body, tag, onClick);
    }

    async function requestPermission() {
      unlockAudio();
      if (typeof Notification === "undefined") {
        toast("Notificações do sistema não suportadas neste navegador.");
        return "unsupported";
      }
      try {
        const perm = await Notification.requestPermission();
        if (perm === "granted") {
          playPing("sigadaer", true);
          toast("Alertas instantâneos do Zimbra, SIGADAER e SILOMS ativados.");
        }
        renderNotifCenter({ silent: true });
        return perm;
      } catch (_) {
        return Notification.permission || "default";
      }
    }

    function testPing() {
      unlockAudio();
      playPing("sigadaer", true);
      window.ScontMotion?.pushBanner?.({
        id: `ping_test_${Date.now()}`,
        tone: "info",
        title: "Ping ativo (Zimbra, SIGADAER e SILOMS)",
        body: "Novos expedientes, portarias, movimentações e empenhos avisam em tempo real.",
        duration: 4500,
      });
      sendSystemNotification(
        "Subseção de Contratos · Ping ativo",
        "Alertas em tempo real do SIGADAER e SILOMS configurados.",
        "scont_ping_test"
      );
    }

    return {
      isSoundEnabled,
      setSoundEnabled,
      toggleSound() {
        const next = !isSoundEnabled();
        setSoundEnabled(next);
        if (next) playPing("siloms", true);
        renderNotifCenter({ silent: true });
        return next;
      },
      permission() {
        return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
      },
      requestPermission,
      playPing,
      notify,
      testPing,
    };
  })();
  window.SCONT_LIVE_NOTIFY = liveNotify;

  // Conecta Supabase Realtime (publicação supabase_realtime + REPLICA IDENTITY FULL)
  // aos componentes stacking banners (window.ScontMotion.pushBanner), ping sonoro/system notification e badge pop do sininho.
  function startScontRealtime(supabaseClient, callbacks = {}) {
    const seenMov = new Set();
    const seenSigadaer = new Set();
    const seenEmpenho = new Set();
    const META = {
      entrada_scont:      { tone: "info",    tag: "Novo no SILOMS" },
      retorno_scont:      { tone: "warning", tag: "Retornou à Subseção" },
      novo_despacho:      { tone: "info",    tag: "Novo despacho" },
      mudanca_setor:      { tone: "neutral", tag: "Tramitação" },
      saida_scont:        { tone: "success", tag: "Encaminhado" },
      arquivamento:       { tone: "neutral", tag: "Encerrado" },
      tramitacao_interna: { tone: "info",    tag: "Encaminhamento interno" },
      alerta_sla:         { tone: "warning", tag: "Alerta de prazo" },
    };

    function popBell(delta = 1) {
      const badge = document.querySelector("#notif-badge, [data-bell-badge], .bell-badge");
      if (!badge) return;
      const next = Math.max(0, (parseInt(badge.textContent || "0", 10) || 0) + delta);
      badge.textContent = String(next);
      badge.hidden = next === 0;
      badge.style.display = next === 0 ? "none" : "inline-flex";
      badge.classList.remove("badge-pop-diagonal", "is-popping");
      void badge.offsetWidth;
      badge.classList.add("badge-pop-diagonal", "is-popping");
      window.ScontMotion?.popBadge?.(badge, next);
    }

    const channel = supabaseClient
      .channel("scont-hub-live")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "movements" }, ({ new: mov }) => {
        if (!mov?.id || seenMov.has(mov.id)) return;
        seenMov.add(mov.id);
        // Defesa em profundidade: nunca alerta no sininho para Radar Pré-Contratual ou fora do escopo
        const intel = window.SCONT_TEAM_INTEL;
        if (intel && typeof intel.classifyScontScope === "function" && mov.nr_documento) {
          const procList = window.SCONT_COCKPIT_HOST?.state?.processes || [];
          const knownProc = procList.find((x) => String(x?.doc || "") === String(mov.nr_documento));
          if (knownProc) {
            const scope = intel.classifyScontScope({
              ...knownProc,
              setorAtual: mov.setor_nova || knownProc.setorAtual,
              ugAtual: mov.ug_nova || knownProc.ugAtual,
            });
            if (scope && (scope.bucket === "radar_pre_contrato" || scope.bucket === "fora_escopo")) {
              callbacks.onMovement?.(mov);
              return;
            }
          }
        }
        const m = META[mov.tipo_evento] || { tone: "info", tag: "SILOMS" };
        const detail = mov.despacho_texto
          ? `${mov.despacho_autor ? mov.despacho_autor + ": " : ""}${String(mov.despacho_texto).slice(0, 140)}`
          : String(mov.resumo || "").slice(0, 160);
        const title = `${m.tag}${mov.nr_documento ? " · #" + mov.nr_documento : ""}`;
        const onClick = () => mov.nr_documento && window.openProcessByNrDoc?.(String(mov.nr_documento));
        window.ScontMotion?.pushBanner?.({
          id: `mov_${mov.id}`,
          tone: m.tone,
          title,
          body: detail,
          meta: mov.setor_nova || mov.ug_nova || "",
          duration: 6500,
          onClick,
        });
        liveNotify.notify({
          source: mov.tipo_evento === "alerta_sla" ? "urgent" : "siloms",
          title,
          body: detail,
          tag: `mov_${mov.id}`,
          onClick,
        });
        pushNotifFeed({
          id: `mov_${mov.id}`,
          title,
          body: detail,
          meta: mov.setor_nova || mov.ug_nova || "",
          tone: m.tone,
          time: new Date().toISOString(),
          source: "siloms",
          action: mov.nr_documento
            ? { type: "process", value: String(mov.nr_documento) }
            : { type: "tab", value: "kanban" },
        });
        popBell(1);
        callbacks.onMovement?.(mov);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "processes" }, ({ eventType, new: rec, old }) => {
        callbacks.onProcess?.(eventType, rec, old || {});
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_empenhos" }, ({ eventType, new: rec }) => {
        if (!rec || (eventType !== "INSERT" && eventType !== "UPDATE")) return;
        const empKey = `${eventType}:${rec.id_chave || rec.id || rec.numero_empenho}:${rec.situacao || ""}:${rec.updated_at || ""}`;
        if (seenEmpenho.has(empKey)) return;
        seenEmpenho.add(empKey);
        if (eventType === "INSERT") {
          const num = rec.numero_empenho || rec.nr_solicitacao || rec.identificador || "Empenho";
          const empBadge = classifyEmpenhoBadge(num, rec.tipo_registro);
          const title = `SILOMS · ${empBadge ? empBadge.label : "Empenho"} ${num}`;
          const body = [rec.fornecedor, rec.numero_contrato ? `Ctt ${rec.numero_contrato}` : "", rec.plano_interno ? `PI ${rec.plano_interno}` : ""]
            .filter(Boolean).join(" · ") || "Nova movimentação de empenho registrada.";
          const onClick = () => window.SCONT_SILOMS_HUB?.openEmpenhosMovs?.();
          window.ScontMotion?.pushBanner?.({
            id: `emp_${rec.id || num}`,
            tone: "info",
            title,
            body,
            duration: 6000,
            onClick,
          });
          liveNotify.notify({ source: "siloms", title, body, tag: `emp_${rec.id || num}`, onClick });
          pushNotifFeed({
            id: `emp_${rec.id || num}`,
            title,
            body,
            meta: rec.situacao || "Empenho",
            tone: "info",
            time: new Date().toISOString(),
            source: "siloms",
            action: { type: "empenhos" },
          });
          popBell(1);
        }
        callbacks.onEmpenho?.(eventType, rec);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "sigadaer_docs" }, ({ eventType, new: rec, old }) => {
        if (!rec || !rec.doc_id) return;
        const did = String(rec.doc_id);
        const caixasNew = Array.isArray(rec.caixas) ? rec.caixas : [rec.caixa].filter(Boolean);
        const caixasOld = Array.isArray(old?.caixas) ? old.caixas : [old?.caixa].filter(Boolean);
        const inInboxNew = caixasNew.includes("CAIXA_ENTRADA") || rec.caixa === "CAIXA_ENTRADA";
        const inInboxOld = caixasOld.includes("CAIXA_ENTRADA") || old?.caixa === "CAIXA_ENTRADA";
        const enteredInbox = inInboxNew && (eventType === "INSERT" || !inInboxOld);
        const updatedTramite = inInboxNew && eventType === "UPDATE" && (
          (rec.ultimo_enc && rec.ultimo_enc !== old?.ultimo_enc) ||
          (rec.nao_lido === true && old?.nao_lido === false)
        );
        if (enteredInbox || updatedTramite) {
          const dedupKey = `${did}|${rec.ultimo_enc || ""}|${rec.ultima_acao || ""}|${enteredInbox ? "in" : "upd"}`;
          if (!seenSigadaer.has(dedupKey)) {
            seenSigadaer.add(dedupKey);
            const isPortaria = /portaria/i.test(String(rec.tipo || rec.assunto || ""));
            const title = `${isPortaria ? "Portaria no SIGADAER" : "Novo no SIGADAER"} · ${rec.numero || "#" + did}`;
            const body = String(rec.assunto || rec.tipo || "Expediente recebido na Caixa de Entrada").slice(0, 150);
            const onClick = () => window.SCONT_SIGADAER_HUB?.openDoc?.(did);
            window.ScontMotion?.pushBanner?.({
              id: `sg_${did}_${Date.now()}`,
              tone: isPortaria ? "warning" : "info",
              title,
              body,
              meta: rec.om_origem || "Caixa de Entrada",
              duration: 7500,
              onClick,
            });
            liveNotify.notify({
              source: "sigadaer",
              title,
              body,
              tag: `sg_${did}`,
              onClick,
            });
            pushNotifFeed({
              id: `sg_${did}_${rec.ultimo_enc || Date.now()}`,
              title,
              body,
              meta: rec.om_origem || "Caixa de Entrada",
              tone: isPortaria ? "warning" : "info",
              time: new Date().toISOString(),
              source: "sigadaer",
              action: { type: "sigadaer", value: did },
            });
            popBell(1);
          }
        }

        callbacks.onSigadaerDoc?.(eventType, rec, old || {});
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "sigadaer_pendencias" }, ({ new: rec, old }) => {
        if (!rec) return;
        const prevQ = Number(old?.quantidade || 0);
        const nextQ = Number(rec.quantidade || 0);
        if (nextQ > prevQ && (rec.chave === "prazo_vencido" || rec.chave === "nao_lidos")) {
          popBell(1);
          liveNotify.playPing(rec.chave === "prazo_vencido" ? "urgent" : "sigadaer");
        }
        callbacks.onSigadaerPendencia?.(rec);
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cockpit_inbox" }, ({ new: item }) => {
        if (!item || item.status === "noise") return;
        const title = item.title || "Nova notificação na Subseção de Contratos";
        const body = item.sender ? `De: ${item.sender}` : `Origem: ${(item.source || "siloms").toUpperCase()}`;
        window.ScontMotion?.pushBanner?.({
          id: `inbox_${item.id}`,
          tone: item.priority === "P1" ? "danger" : item.priority === "P2" ? "warning" : "info",
          title,
          body,
          duration: 7000,
        });
        liveNotify.notify({
          source: item.priority === "P1" ? "urgent" : (String(item.source || "").toLowerCase().includes("sigad") ? "sigadaer" : "siloms"),
          title,
          body,
          tag: `inbox_${item.id}`,
        });
        pushNotifFeed({
          id: `inbox_${item.id}`,
          title,
          body,
          meta: (item.source || "siloms").toUpperCase(),
          tone: item.priority === "P1" ? "danger" : item.priority === "P2" ? "warning" : "info",
          time: item.received_at || new Date().toISOString(),
          source: item.source || "siloms",
          action: { type: "cockpit" },
        });
        popBell(1);
        callbacks.onInbox?.(item);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "siloms_subprocess_docs" }, ({ new: row }) => {
        callbacks.onSubprocessDocs?.(row);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "settings" }, ({ new: row }) => {
        callbacks.onSettings?.(row);
      });
    if (!callbacks.watch) return channel.subscribe(status => callbacks.onStatus?.(status));
    return channel;
  }
  window.startScontRealtime = startScontRealtime;

  function applySubprocessDocsRow(row) {
    if (!row || !row.doc_id) return;
    const did = String(row.doc_id);
    if (row.fluxo_resumo && typeof row.fluxo_resumo === "object") {
      docsSqlState.flowByDoc[did] = row.fluxo_resumo;
      if (typeof host().updateKanbanColumnsDOM === "function") host().updateKanbanColumnsDOM();
      if (host().ui?.detailDoc === did && typeof host().renderDetailSheet === "function") host().renderDetailSheet();
    }
    if (Array.isArray(row.documentos) && typeof handleListDocsCompleted === "function") {
      handleListDocsCompleted(did, row.documentos, row.fluxo_resumo);
    }
  }

  function subscribe() {
    if (cs.channel || !sb()) return;
    cs.channel = sb().channel("cockpit-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, () => scheduleRefresh(450))
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_jobs" }, (payload) => {
        scheduleRefresh(350);
        if ((payload?.new?.action === "request_empenho" || payload?.new?.action === "lookup_subelemento") && window.SCONT_NEW_EMPENHO?.onJobUpdate) {
          window.SCONT_NEW_EMPENHO.onJobUpdate(payload.new);
        }
        if (payload?.new?.plugin === "system" && payload?.new?.action === "vpn_set_mode") {
          handleVpnModeJobUpdate(payload.new);
        }
        if (payload?.new?.plugin === "sigadaer" && payload?.new?.action === "auth") {
          handleSigAuthJobUpdate(payload.new);
        }
        if (payload?.new?.plugin === "sigadaer" && window.SCONT_SIGADAER_HUB?.onJobUpdate) {
          window.SCONT_SIGADAER_HUB.onJobUpdate(payload.new);
        }
        if (payload?.new?.plugin === "racs" && window.SCONT_RACS_HUB?.onJobUpdate) {
          window.SCONT_RACS_HUB.onJobUpdate(payload.new);
        }
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "cockpit_logs" }, (payload) => {
        scheduleRefresh(500);
        if (payload?.new && window.SCONT_NEW_EMPENHO?.onLogInsert) {
          window.SCONT_NEW_EMPENHO.onLogInsert(payload.new);
        }
        if (payload?.new && window.SCONT_RACS_HUB?.onLogInsert) {
          window.SCONT_RACS_HUB.onLogInsert(payload.new);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_inbox" }, () => scheduleRefresh(450))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_pdf_audits" }, () => scheduleRefresh(400))
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_perfis_catalogo" }, () => {
        if (typeof loadProfilesCatalog === "function") loadProfilesCatalog(true);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_fluxos_catalogo" }, () => {
        if (typeof loadFlowsCatalog === "function") loadFlowsCatalog(true);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "siloms_people" }, () => {
        if (typeof loadEpagPeopleCache === "function") loadEpagPeopleCache(true);
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "siloms_subprocess_docs" }, (payload) => {
        applySubprocessDocsRow(payload?.new);
      });
    window.scontWatch(cs,"channel",subscribe,{},() => scheduleRefresh(100));
    subscribeHub();
  }

  function subscribeHub() {
    if (!cs.hubLiveChannel && typeof sb().channel === "function") {
      cs.hubLiveChannel = startScontRealtime(sb(), {
        watch: true,
        onMovement: (mov) => {
          if (typeof host().onRealtimeMovement === "function") host().onRealtimeMovement(mov);
        },
        onProcess: (eventType, rec, old) => {
          if (typeof host().onRealtimeProcess === "function") host().onRealtimeProcess(eventType, rec, old);
        },
        onInbox: () => {
          scheduleRefresh(300);
          if (window.SCONT_NOTIF && typeof window.SCONT_NOTIF.refresh === "function") window.SCONT_NOTIF.refresh();
        },
        onSubprocessDocs: (row) => applySubprocessDocsRow(row),
        onSettings: (row) => {
          if (typeof host().onRealtimeSetting === "function") host().onRealtimeSetting(row);
        },
        onStatus: (status) => {
          cs.realtimeStatus = String(status || "");
        },
      });
      window.scontWatch(cs, "hubLiveChannel", subscribeHub, {
        processes: row => host().onRealtimeProcess?.("UPDATE", row, {}),
        movements: row => host().onRealtimeMovement?.(row),
      }, () => scheduleRefresh(100));
    }
    if (!cs.pollTimer) cs.pollTimer = setInterval(() => { if (cs.authorized && !document.hidden && (host().ui?.tab === "cockpit" || cs.sheet)) refresh(true); }, 12000);
    if (!cs.tickTimer) cs.tickTimer = setInterval(updateTabDot, 15000);
  }

  async function enqueueJob(plugin, action, mode, params, opts = {}) {
    if (!cs.authorized) { toast("Ação disponível apenas para o titular autenticado na estação."); return null; }
    if (cs.busy && !opts.background && !opts.allowConcurrent) return null;
    if (mode === "execute") { toast("Faça a verificação prévia antes de enviar."); return null; }
    const lockBusy = !opts.background && !opts.allowConcurrent;
    if (lockBusy) cs.busy = true;
    try {
      const localId = await detectLocalAgent(true);
      const finalParams = { ...(params || {}) };
      if (localId && !finalParams.preferred_agent_id) finalParams.preferred_agent_id = localId;
      const { data, error } = await sb()
        .from("cockpit_jobs")
        .insert({ created_by: cs.userId, plugin, action, mode, params: finalParams })
        .select("*")
        .single();
      if (error) throw error;
      if (!opts.silentToast && !opts.silent) {
        const whereHint = localId ? `Executando neste computador (${localId}).` : "Acompanhe o progresso na estação.";
        pushToast({ group: `enqueue_${action}`, title: opts.toastTitle || "Solicitação enviada à estação", detail: opts.toastDetail || whereHint, level: "info", ttl: 3200 });
      }
      if (!opts.skipRefresh) await refresh(true);
      return data || null;
    } catch (err) {
      pushToast({ group: "enqueue_err", title: "Não foi possível enviar o comando", detail: String(err.message || err), level: "error" });
      return null;
    } finally { if (lockBusy) cs.busy = false; }
  }

  const UNDO_WINDOW_MS = 6000;
  async function enqueueDirectDispatch(params, opts = {}) {
    if (!cs.authorized) { toast("Ação disponível apenas para integrantes ativos da Subseção de Contratos."); return null; }
    if (cs.busy) return null;
    const ident = params?.card_title
      ? `#${params.doc_id} · ${cleanTitle(params.card_title)}`
      : `#${params?.doc_id || ""}`;
    const dest = params?.destino_label || "o SILOMS";
    // Etapa 1: janela de Desfazer. Nada é enfileirado nem tocado no SILOMS antes do fim da contagem.
    const undone = await new Promise((resolve) => {
      let settled = false;
      const finish = (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } };
      const timer = setTimeout(() => finish(false), UNDO_WINDOW_MS);
      pushToast({
        group: `dispatch_undo_${params?.doc_id || ""}`,
        title: opts.toastTitle || `Encaminhando ${ident}`,
        detail: `Envio para ${dest} em ${Math.round(UNDO_WINDOW_MS / 1000)} segundos.`,
        level: "info",
        ttl: UNDO_WINDOW_MS,
        actionLabel: "Desfazer",
        onAction: () => finish(true),
      });
    });
    if (undone) {
      pushToast({ group: `dispatch_undo_${params?.doc_id || ""}`, title: "Envio desfeito", detail: `${ident} não foi enviado ao SILOMS.`, level: "info", ttl: 3200 });
      return null;
    }
    if (cs.busy) return null;
    cs.busy = true;
    try {
      const localId = await detectLocalAgent(true);
      const finalParams = { ...(params || {}) };
      if (localId && !finalParams.preferred_agent_id) finalParams.preferred_agent_id = localId;
      const { data, error } = await sb().rpc("cockpit_enqueue_direct_dispatch", { p_params: finalParams });
      if (error) throw error;
      const jobId = (data && typeof data === "object") ? (data.id || data.job_id) : (typeof data === "string" ? data : null);
      pushToast({
        group: `dispatch_direct_${params?.doc_id || ""}`,
        title: `Enviando ${ident}`,
        detail: `Destino: ${dest}. O resultado fica em Enviados.`,
        level: "info",
        ttl: 5000,
        actionLabel: jobId ? "Cancelar envio" : "",
        onAction: jobId ? async () => {
          try {
            const { error: cErr } = await sb().rpc("cockpit_cancel_job", { p_job_id: jobId });
            if (cErr) throw cErr;
            pushToast({ group: `dispatch_cancel_${jobId}`, title: "Envio cancelado", detail: "Se a estação já iniciou, ela interromperá a operação.", level: "warn" });
            await refresh(true);
          } catch (err) {
            pushToast({ group: "stop_err", title: "Não foi possível cancelar", detail: String(err.message || err), level: "error" });
          }
        } : null,
      });
      await refresh(true);
      return data || null;
    } catch (err) {
      pushToast({ group: "enqueue_err", title: "Não foi possível encaminhar", detail: String(err.message || err), level: "error" });
      return null;
    } finally { cs.busy = false; }
  }

  // Fila persistente: o servidor consome o job-mãe inteiro ao aprovar; recria a prévia só com os itens restantes.
  async function preserveRemainingQueue(parentJob, remaining) {
    if (!parentJob || !remaining.length) return;
    if (["dispatch", "upload", "delete_doc", "reorder_docs", "create_subprocess", "request_empenho"].includes(parentJob.action)) return;
    try {
      const { data, error } = await sb().from("cockpit_jobs").insert({
        created_by: parentJob.created_by || cs.userId,
        plugin: parentJob.plugin,
        action: parentJob.action,
        mode: "dry_run",
        status: "awaiting_approval",
        params: parentJob.params || {},
        preview_items: remaining,
        expires_at: parentJob.expires_at || null,
      }).select("*").single();
      if (error) throw error;
      if (data?.id) cs.selectedIdsByJob[data.id] = new Set(remaining.map((x) => String(x.doc_id || x.nr_documento || "")).filter(Boolean));
      if (cs.selectedItem?.kind === "ready") cs.selectedItem = null;
    } catch (err) {
      pushToast({ group: "queue_keep_err", title: "Fila restante não pôde ser mantida", detail: "Refaça a conferência para listar os demais itens.", level: "warn" });
    }
  }

  async function approveJob(jobId, onlyIds = null) {
    if (!cs.authorized || cs.busy) return;
    const selected = Array.isArray(onlyIds) && onlyIds.length ? onlyIds.map(String) : Array.from(cs.selectedIdsByJob[jobId] || []);
    const parentJob = getWaitingJobs().find((x) => x.id === jobId) || cs.jobs.find((x) => x.id === jobId) || null;
    const allItems = parentJob ? dedupeItems(Array.isArray(parentJob.preview_items) ? parentJob.preview_items : []) : [];
    const remaining = allItems.filter((it) => !selected.includes(String(it.doc_id || it.nr_documento || "")));
    if (!selected.length) { toast("Selecione pelo menos um processo."); return; }
    if (!window.confirm(`Confirmar envio REAL no SILOMS para ${plural(selected.length, "processo", "processos")}?`)) return;
    cs.busy = true;
    try {
      const { error } = await sb().rpc("cockpit_approve_and_enqueue_execute", { p_dry_run_job_id: jobId, p_selected_ids: selected });
      if (error) throw error;
      const dupIds = (getWaitingJobs().find((x) => x.id === jobId)?._supersededIds) || [];
      for (const oldId of dupIds) { try { await sb().rpc("cockpit_cancel_job", { p_job_id: oldId }); } catch {} }
      await preserveRemainingQueue(parentJob, remaining);
      pushToast({ group: "subprocess_dispatching", count: selected.length, title: `Encaminhando ${plural(selected.length, "processo", "processos")} no SILOMS`, detail: "Acompanhe o progresso na barra superior.", level: "info" });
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

  function resolveWaveJobsFromData(waveData) {
    const idSet = new Set((waveData?.jobIds || []).map(String));
    const matched = idSet.size ? cs.jobs.filter((j) => idSet.has(String(j.id))) : [];
    return matched.length ? matched : getMultiSourceBannerJobs();
  }

  function renderWaveSheet(waveData) {
    const jobs = resolveWaveJobsFromData(waveData);
    const order = { sigadaer: 1, siloms: 2, zimbra: 3, collector: 4, system: 5 };
    const sorted = [...jobs].sort((a, b) => {
      const oa = order[String(a.plugin || "").toLowerCase()] || 9;
      const ob = order[String(b.plugin || "").toLowerCase()] || 9;
      if (oa !== ob) return oa - ob;
      return String(a.action || "").localeCompare(String(b.action || ""));
    });
    const activeCount = sorted.filter((j) => ["pending", "claimed", "running"].includes(j.status)).length;
    const doneCount = sorted.length - activeCount;
    const cancellable = getCancellableWaveJobs(sorted);
    const othersActive = activeCount - cancellable.length;

    return `
      <div class="ck-wave-head">
        <div>
          <div style="font-size:16px;font-weight:600;color:var(--text-title);">Atualização do Hub</div>
          <div style="font-size:12px;color:var(--text-meta);margin-top:2px;" class="tabular">${doneCount} de ${sorted.length} fontes concluídas${activeCount ? ` · ${activeCount} em andamento` : ""}</div>
        </div>
        ${cancellable.length ? `<button type="button" class="ck-btn danger" id="ck-wave-stop-btn">Interromper</button>` : ""}
      </div>
      ${othersActive > 0 ? `<div class="ck-wave-note">Há atualização iniciada por outro integrante da Subseção de Contratos em andamento. Ao interromper, apenas os envios da sua sessão serão cancelados.</div>` : ""}
      <div class="ck-wave-list">
        ${sorted.map((j) => {
          const jLogs = cs.logs.filter((l) => l.job_id === j.id);
          const m = getMissionModel(j, jLogs);
          const st = j.status;
          const isDone = st === "completed" || st === "awaiting_approval" || st === "approved";
          const isFail = st === "failed" || st === "cancelled" || st === "expired";
          const isMine = isJobOwnedByCurrentUser(j);
          const diag = j.status === "failed" && j.error_message ? diagnoseError(j.error_message, j) : null;
          const tone = isDone ? "is-done" : (isFail ? "is-error" : (st === "pending" ? "is-pending" : "is-running"));
          const sub = diag ? diag.title : (isDone ? `Concluído · ${fmtJobDurationShort(j, m)}` : (st === "cancelled" ? "Interrompido pelo usuário" : m.subtitle));
          return `
            <button type="button" class="ck-wave-row ${tone}" data-wave-open-job="${esc(j.id)}">
              <div class="ck-wave-row-main">
                <div class="ck-wave-row-top">
                  <strong>${esc(multiSourceLabel(j))}</strong>
                  <span class="ck-wave-badge ${tone}">${esc(stLabel(st))}</span>
                </div>
                <div class="ck-wave-row-sub">${esc(sub)}</div>
                <div class="ck-wave-row-meta">${isMine ? "Sua sessão" : "Outro integrante"} · ${esc(relAge(j.created_at))}</div>
              </div>
              <span class="ck-chevron" aria-hidden="true">›</span>
            </button>`;
        }).join("") || `<div class="ck-empty-sub">Nenhuma fonte encontrada nesta atualização.</div>`}
      </div>
    `;
  }

  async function cancelWaveJobs(btnEl = null) {
    if (!cs.authorized || cs.busy) return;
    const multiJobs = cs.sheet?.type === "wave"
      ? resolveWaveJobsFromData(cs.sheet.data || {})
      : getMultiSourceBannerJobs();
    const targets = getCancellableWaveJobs(multiJobs);
    if (!targets.length) {
      pushToast({
        group: "wave_stop_none",
        title: "Nada para interromper na sua sessão",
        detail: "Os envios ativos pertencem a outro integrante da Subseção de Contratos.",
        level: "info",
        ttl: 3600,
      });
      return;
    }
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "Interrompendo…";
    }
    cs.busy = true;
    try {
      const results = await Promise.allSettled(
        targets.map((j) => sb().rpc("cockpit_cancel_job", { p_job_id: j.id }))
      );
      let okCount = 0;
      let errMsg = "";
      results.forEach((res, idx) => {
        const failed = res.status === "rejected" || res.value?.error;
        if (!failed) {
          okCount += 1;
          targets[idx].status = "cancelled";
        } else if (!errMsg) {
          errMsg = String(res.status === "rejected" ? res.reason?.message || res.reason : res.value.error?.message || res.value.error);
        }
      });
      const stillOwnActive = getCancellableWaveJobs(multiJobs).length;
      if (!stillOwnActive && cs.verifyWaveOwnerId === String(cs.userId || "")) {
        cs.verifyWaveJobIds = [];
        cs.verifyWaveId = null;
        cs.verifyWaveOwnerId = null;
        cs.verifyWaveAt = 0;
      }
      rerender();
      if (cs.sheet?.type === "wave") renderSheet();
      if (okCount > 0) {
        pushToast({
          group: "stop_wave",
          title: "Atualização interrompida",
          detail: okCount === 1
            ? "1 fonte da sua sessão foi interrompida."
            : `${okCount} fontes da sua sessão foram interrompidas sem afetar outros integrantes.`,
          level: "warn",
          ttl: 4200,
        });
      }
      if (errMsg && okCount === 0) {
        pushToast({
          group: "stop_err",
          title: "Não foi possível interromper",
          detail: diagnoseError(errMsg)?.text || "Tente novamente em instantes.",
          level: "error",
        });
      }
      await refresh(true);
    } finally {
      cs.busy = false;
      if (btnEl && btnEl.isConnected) {
        btnEl.disabled = false;
        btnEl.textContent = "Interromper";
      }
    }
  }

  function applyConfirmedVpnState(ret, fallbackMode) {
    const modeRaw = String(ret?.vpn_mode || ret?.mode || fallbackMode || "on_demand").trim().toLowerCase();
    const finalMode = modeRaw === "always_on" || modeRaw === "plantao" ? "always_on" : "on_demand";
    cs.vpnModeSyncAt = Date.now();
    cs.vpnModeSyncedValue = finalMode;
    if (cs.agent && typeof cs.agent === "object") {
      cs.agent.vpn_mode = finalMode;
      if (typeof ret?.vpn_connected === "boolean" || typeof ret?.connected === "boolean") {
        cs.agent.vpn_connected = typeof ret.vpn_connected === "boolean" ? ret.vpn_connected : ret.connected;
      }
      if (ret && "vpn_idle_disconnect_at" in ret) {
        cs.agent.vpn_idle_disconnect_at = ret.vpn_idle_disconnect_at || null;
      }
      if (cs.agent.session_health && typeof cs.agent.session_health === "object") {
        cs.agent.session_health.vpn = {
          ...(cs.agent.session_health.vpn || {}),
          vpn_mode: finalMode,
          ...(typeof ret?.vpn_connected === "boolean" || typeof ret?.connected === "boolean"
            ? { vpn_connected: typeof ret.vpn_connected === "boolean" ? ret.vpn_connected : ret.connected }
            : {}),
          ...(ret && "vpn_idle_disconnect_at" in ret
            ? { vpn_idle_disconnect_at: ret.vpn_idle_disconnect_at || null }
            : {}),
        };
      }
    }
    return finalMode;
  }

  function handleVpnModeJobUpdate(job) {
    if (!job || job.plugin !== "system" || job.action !== "vpn_set_mode") return;
    const pend = cs.vpnModePending;
    if (!pend || (pend.jobId && String(pend.jobId) !== String(job.id))) return;
    const st = String(job.status || "").toLowerCase();
    if (!["completed", "failed", "cancelled", "expired"].includes(st)) return;

    const targetMode = pend.targetMode || job.params?.mode || "on_demand";
    const summary = job.result_summary || job.preview_summary || {};
    cs.vpnModePending = null;

    if (st === "completed" && summary.ok !== false) {
      const confirmedMode = applyConfirmedVpnState(summary, targetMode);
      pushToast({
        group: "vpn_mode_done",
        title: confirmedMode === "always_on" ? "Ping ao vivo ativado" : "VPN em modo sob demanda",
        detail: confirmedMode === "always_on"
          ? "A VPN permanecerá ativa para monitoramento contínuo na rede interna."
          : "A VPN voltará a desconectar automaticamente após ociosidade.",
        level: "ok",
        ttl: 4000,
      });
    } else {
      const rawErr = String(job.error_message || summary.error || "");
      const lowErr = rawErr.toLowerCase();
      const outdated = lowErr.includes("desconhecida") || lowErr.includes("unknown") || lowErr.includes("allowlist") || lowErr.includes("vpn_set_mode");
      const detail = outdated
        ? "A estação local está em uma versão anterior e ainda não aceita este ajuste. Atualize a estação e tente novamente."
        : (diagnoseError(rawErr, job)?.text || "Não foi possível alterar o modo da VPN. A opção foi restaurada.");
      pushToast({
        group: "vpn_mode_err",
        title: outdated ? "Estação local precisa ser atualizada" : "Não foi possível alterar o modo da VPN",
        detail,
        level: "error",
        ttl: 5600,
      });
    }
    updateTabDot();
    if (cs.sheet?.type === "station") renderSheet();
  }

  function renderBanner(st) {
    const multiJobs = getMultiSourceBannerJobs();
    if (multiJobs.length >= 2) {
      const runningCount = multiJobs.filter((j) => ["pending", "claimed", "running"].includes(j.status)).length;
      const doneCount = multiJobs.length - runningCount;
      const cancellable = getCancellableWaveJobs(multiJobs);
      const activeFirst = multiJobs.find((j) => j.status === "running") || multiJobs.find((j) => ["claimed", "pending"].includes(j.status)) || multiJobs[0];
      const activeModel = activeFirst ? getMissionModel(activeFirst, cs.logs.filter((l) => l.job_id === activeFirst.id)) : null;
      const wavePct = Math.round((doneCount / multiJobs.length) * 100);
      const subTxt = activeModel
        ? `${multiSourceLabel(activeFirst)}: ${activeModel.subtitle}`
        : `${doneCount} de ${multiJobs.length} fontes concluídas`;
      return `<div class="ck-banner mission" id="ck-mission-banner" data-multi-mode="1" data-cancel-count="${cancellable.length}" data-job-id="${esc(activeFirst?.id || "")}">
        <div class="ck-mission-head">
          <div class="ck-mission-lead">
            <div class="ck-stage-icon" data-m-icon data-stage="scan">${stageIconHtml("scan")}</div>
            <div class="ck-mission-titles">
              <div class="ck-mission-title" data-m-title data-val="Atualização simultânea do Hub">Atualização simultânea do Hub</div>
              <div class="ck-mission-sub" data-m-sub>${esc(subTxt)}</div>
            </div>
          </div>
          <div class="ck-banner-actions">
            <button type="button" class="ck-btn" data-open-wave="1">Detalhes</button>
            ${cancellable.length ? `<button type="button" class="ck-btn danger" data-ck-cancel-wave="1">Interromper</button>` : ""}
          </div>
        </div>
        <div class="ck-multi-progress" aria-label="Progresso por fonte">
          ${renderMultiProgressItemsHtml(multiJobs)}
        </div>
        <div class="ck-progress-wrap">
          <div class="ck-progress-row">
            <div class="ck-progress-track">
              <div class="ck-progress-fill" data-m-fill style="transform:scaleX(${Math.max(0.08, wavePct / 100)}) translateZ(0);"></div>
              <div class="ck-progress-sheen"></div>
            </div>
            <span class="ck-progress-pct tabular" data-m-pct>${doneCount}/${multiJobs.length}</span>
          </div>
          <div class="ck-steps">
            <span class="ck-mission-foot" data-m-foot>${esc(relAge(multiJobs[0]?.created_at))}</span>
          </div>
        </div>
      </div>`;
    }

    const active = getPrimaryActiveJob();
    if (active) {
      const jobLogs = cs.logs.filter((l) => l.job_id === active.id);
      const m = getMissionModel(active, jobLogs);
      const fillScale = m.pct != null ? Math.max(0.05, Math.min(1, m.pct / 100)) : 0.25;
      return `<div class="ck-banner mission ${m.stalled ? "stalled" : ""}" id="ck-mission-banner" data-job-id="${esc(active.id)}">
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
            <div class="ck-progress-track ${m.indeterminate ? "is-indeterminate" : ""}">
              <div class="ck-progress-fill" data-m-fill style="transform:scaleX(${fillScale}) translateZ(0);"></div>
              <div class="ck-progress-sheen"></div>
            </div>
            <span class="ck-progress-pct tabular" data-m-pct>${esc(m.pctLabel)}</span>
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
        <div class="ck-banner-text"><strong>Estação local sem sinal</strong>O agente local não responde há mais de 2 minutos. Verifique se está ligado na rede interna.</div>
        <div class="ck-banner-actions">
          <button type="button" class="ck-btn" data-ck-act="ping">Verificar conexão</button>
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

  const portariaDespachoEdits = {};

  function renderPortariaAuditSection(job) {
    const items = dedupeItems(Array.isArray(job.preview_items) ? job.preview_items : []);
    const sel = cs.selectedIdsByJob[job.id] || new Set();
    const okN = items.filter((it) => it.passed).length;
    const failN = items.length - okN;

    return `
      <section class="ck-group ck-portaria-group" aria-label="Conferência de Portarias no SIGADAER">
        <div class="ck-group-head">
          <span class="ck-group-label">Conferência de Portarias · SIGADAER (${items.length})</span>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${okN ? `<span class="ck-tag ok">${okN} aprovada${okN > 1 ? "s" : ""}</span>` : ""}
            ${failN ? `<span class="ck-tag warn">${failN} p/ devolução</span>` : ""}
            ${items.length > 1 ? `
              <button type="button" class="ck-btn quiet" data-ck-toggle="${esc(job.id)}" data-mode="all">Todas</button>
              <button type="button" class="ck-btn quiet" data-ck-toggle="${esc(job.id)}" data-mode="none">Nenhuma</button>` : ""}
          </div>
        </div>
        <div class="ck-list">
          ${items.map((it) => {
            const id = String(it.doc_id || "");
            const checked = sel.has(id);
            const editKey = `${job.id}::${id}`;
            const curDesp = portariaDespachoEdits[editKey] !== undefined ? portariaDespachoEdits[editKey] : String(it.despacho || "");
            const checks = Array.isArray(it.checks) ? it.checks : [];
            const passedCount = checks.filter((c) => c.passed).length;
            const hasFallback = Array.isArray(it.destinatario_fallbacks) && it.destinatario_fallbacks.length > 0;

            return `
              <div class="ck-portaria-card ${checked ? "is-checked" : ""} ${it.passed ? "is-pass" : "is-fail"}">
                <div class="ck-portaria-head">
                  <label class="ck-portaria-check-label">
                    <input type="checkbox" data-ck-job="${esc(job.id)}" data-ck-id="${esc(id)}" ${checked ? "checked" : ""} style="accent-color:var(--accent);width:15px;height:15px;flex-shrink:0;" />
                    <span class="ck-portaria-status ${it.passed ? "pass" : "fail"}">${it.passed ? "PASSOU" : "FALHOU"}</span>
                    <strong class="ck-portaria-title">${esc(it.extracted?.portaria_numero || `SIGAD #${it.numero_sigad || id}`)}</strong>
                  </label>
                  <div class="ck-portaria-head-right">
                    ${it.nup ? `<span class="ck-tag tabular">NUP ${esc(it.nup)}</span>` : ""}
                    ${it.deep_link ? `<a class="sg-ghost-link" href="${esc(it.deep_link)}" target="_blank" rel="noopener noreferrer">SIGADAER ↗</a>` : ""}
                  </div>
                </div>
                ${it.assunto ? `<div class="ck-portaria-sub">${esc(it.assunto)}</div>` : ""}

                <div class="ck-portaria-route">
                  <div><strong>Destino:</strong> ${esc(it.destino || "—")}${hasFallback ? ` <span class="ck-portaria-fb">(fallback automático: ${esc(it.destinatario_fallbacks[0])})</span>` : ""}</div>
                  <div><strong>Trâmite:</strong> ${esc(it.tipo_tramite || "Providência")}${it.prazo_data ? ` · <strong>Prazo:</strong> <span class="tabular">${esc(it.prazo_data)}</span> (${it.prazo_dias_uteis || 1} dia útil)` : ""}</div>
                </div>

                <details class="ck-portaria-checks" ${!it.passed ? "open" : ""}>
                  <summary>Checklist de conferência (${passedCount}/${checks.length} critérios aprovados)</summary>
                  <ul class="ck-portaria-checklist">
                    ${checks.map((c) => `
                      <li class="${c.passed ? "ok" : "fail"}">
                        <span class="ck-check-ico" aria-hidden="true">${c.passed ? "✓" : "✕"}</span>
                        <div>
                          <strong>${esc(c.label)}:</strong> ${esc(c.detail)}
                        </div>
                      </li>`).join("")}
                  </ul>
                </details>

                <div class="ck-portaria-desp-wrap">
                  <label class="ck-portaria-desp-label">Despacho a encaminhar (editável antes do disparo)</label>
                  <textarea
                    class="ck-portaria-desp-ta"
                    rows="${it.passed ? "2" : "5"}"
                    data-ck-portaria-desp="${esc(editKey)}"
                  >${esc(curDesp)}</textarea>
                </div>
              </div>`;
          }).join("")}
          <div class="ck-batch-bar">
            <span style="font-size:12px;color:var(--text-meta);" class="tabular">${plural(sel.size, "portaria selecionada", "portarias selecionadas")}</span>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="ck-btn danger" data-ck-cancel="${esc(job.id)}">Descartar</button>
              <button type="button" class="ck-btn primary" data-ck-portaria-dispatch="${esc(job.id)}">Disparar lote (${sel.size})</button>
            </div>
          </div>
        </div>
      </section>`;
  }

  function renderWaitingSection(job) {
    if (job.plugin === "sigadaer" && job.action === "audit_portarias") {
      return renderPortariaAuditSection(job);
    }
    const items = dedupeItems(Array.isArray(job.preview_items) ? job.preview_items : []);
    const sel = cs.selectedIdsByJob[job.id] || new Set();
    const mins = minsLeft(job.expires_at);
    const isDispatch = job.action === "dispatch";
    const isUpload = job.action === "upload";
    const isDelete = job.action === "delete_doc";
    const isReorder = job.action === "reorder_docs";
    const isNewSub = job.action === "create_subprocess";
    const headLabel = isDispatch
      ? "Encaminhamento pronto para confirmar"
      : isUpload
        ? "Upload PDF pronto para confirmar"
        : isDelete
          ? "Exclusão de anexo pronta para confirmar"
          : isReorder
            ? "Reordenação de anexos pronta para confirmar"
            : isNewSub
              ? "Novo subprocesso pronto para confirmar"
              : `Prontos para encaminhar (${items.length})`;
    const confirmVerb = isUpload
      ? "Confirmar upload"
      : isDelete
        ? "Confirmar exclusão"
        : isReorder
          ? "Confirmar ordem"
          : isNewSub
            ? "Confirmar criação"
            : `Confirmar envio (${sel.size})`;
    return `
      <section class="ck-group">
        <div class="ck-group-head">
          <span class="ck-group-label">${esc(headLabel)}</span>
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
            const senderTxt = isUpload
              ? `${it.metadados?.nome || it.arquivo || "Anexo PDF"}`
              : isDelete
                ? `Excluir: ${it.documento || `Seq ${it.seq}`}`
                : isReorder
                  ? `Reordenar anexos · Doc ${id}`
                  : isNewSub
                    ? `${it.nome || "Novo Subprocesso"}`
                    : cleanTitle(it.nome || it.assunto || id);
            const subjTxt = isUpload
              ? `Arquivo: ${it.arquivo || "PDF"} · ${it.metadados?.sigilo || "OSTENSIVO"} · ${it.metadados?.conferencia || "ORIGINAL"}`
              : isDelete
                ? `Linha ${it.seq || "—"} (${it.cb_name || ""})`
                : isReorder
                  ? `Nova ordem: ${(it.ordem_desejada || []).join(" → ")}`
                  : isNewSub
                    ? (() => {
                        const respLabel = resolveFriendlyResponsavelLabel(it.responsavel_epag, it.responsavel_epag_nome || it.responsavel_epag_guerra);
                        const anexosTxt = Number(it.total_arquivos || 0) > 0 ? plural(it.total_arquivos, "anexo", "anexos") : "Sem anexos";
                        return `PAG ${it.pag || "—"} · Tipo ${it.tipo_label || it.tipo || ""} · Responsável: ${respLabel} · ${anexosTxt}`;
                      })()
                    : (isDispatch ? `Destino: ${destLabel}` : (it.assunto ? cleanTitle(it.assunto) : "Auditado e pronto para envio"));
            const prevTxt = isUpload
              ? (it.metadados?.assunto || `Titular SILOMS: ${it.usuario_sessao_siloms || "—"}`)
              : isDelete
                ? (it.assunto || "Ação irreversível no SILOMS após confirmação.")
                : isReorder
                  ? `Antes: ${(it.ordem_atual || []).join(" → ")}`
                  : isNewSub
                    ? `${it.assunto || ""}${it.fluxo ? ` · Fluxo: ${it.fluxo}` : ""}`
                    : (it.despacho || it.despacho_sugerido ? `“${it.despacho || it.despacho_sugerido}”` : `${it.etapa_anterior || ""} → ${destLabel}`);
            const isReadySel = cs.selectedItem?.kind === "ready" && String(cs.selectedItem.jobId) === String(job.id) && String(cs.selectedItem.id) === id;
            return `<label class="ck-mail-row ${checked ? "checked-row" : ""} ${isReadySel ? "is-selected" : ""}" data-open-ready="${esc(job.id)}" data-ready-id="${esc(id)}">
              <input type="checkbox" data-ck-job="${esc(job.id)}" data-ck-id="${esc(id)}" ${checked ? "checked" : ""} style="margin-top:4px;accent-color:var(--accent);width:15px;height:15px;flex-shrink:0;" />
              <div class="ck-mail-body">
                <div class="ck-mail-top">
                  <span class="ck-mail-sender">${esc(senderTxt)}</span>
                  <span class="ck-mail-time tabular">${esc(it.doc_id === "NOVO_SUBPROCESSO" ? "Novo subprocesso" : (it.doc_id || ""))}</span>
                </div>
                <div class="ck-mail-subject">${esc(subjTxt)}</div>
                <div class="ck-mail-preview">${esc(prevTxt)}</div>
                <div class="ck-mail-tags">
                  ${it.pag ? `<span class="ck-tag tabular">PAG ${esc(it.pag)}</span>` : ""}
                  ${it.precisa_inserir_etapa ? `<span class="ck-tag warn">Inserirá etapa no fluxo</span>` : ""}
                  ${Array.isArray(it.divergencias) && it.divergencias.length ? `<span class="ck-tag error">${plural(it.divergencias.length, "divergência", "divergências")}</span>` : ""}
                  ${it.arquivos_divergentes ? `<span class="ck-tag error">${plural(it.arquivos_divergentes, "PDF divergente", "PDFs divergentes")}</span>` : ""}
                  ${!isDispatch && !isUpload && !isDelete && !isReorder && !isNewSub && it.rotina ? `<span class="ck-tag ok">${esc(it.rotina === "autuacao_pos_remessa" ? "Autuação ACI-2" : (it.rotina === "autuacao_epag" ? "Autuação ePAG" : (it.rotina === "remessa_fiscal" ? "Remessa inicial" : it.rotina)))}</span>` : ""}
                </div>
              </div>
            </label>`;
          }).join("")}
          <div class="ck-batch-bar">
            <span style="font-size:12px;color:var(--text-meta);" class="tabular">${plural(sel.size, "selecionado", "selecionados")}${mins !== null ? ` · válido por ${mins} min` : ""}</span>
            <div style="display:flex;gap:8px;">
              <button type="button" class="ck-btn danger" data-ck-cancel="${esc(job.id)}">Descartar</button>
              <button type="button" class="ck-btn primary" data-ck-approve="${esc(job.id)}">${esc(confirmVerb)}</button>
            </div>
          </div>
        </div>
      </section>`;
  }

  function renderReadyDetail(job, it) {
    const id = String(it.doc_id || it.nr_documento || "");
    const destLabel = it.destino_perfil === "CONTRATOS" ? "Subseção de Contratos" : (it.destino_perfil || it.proxima_etapa || it.etapa_atual || "Não informado");
    const despacho = it.despacho || it.despacho_sugerido || "";
    const url = buildSilomsDetailUrl(id, it);
    const divs = Array.isArray(it.divergencias) ? it.divergencias : [];
    const total = Number(it.total_arquivos || 0);
    return `<div class="ck-desktop-job-pane ck-ready-detail">
      <div class="ck-as-head">
        <div class="ck-as-title">${esc(cleanTitle(it.nome || it.assunto || `Subprocesso ${id}`))}</div>
        <div class="ck-as-meta-bar"><div class="ck-as-chips">
          ${it.pag ? `<span class="ck-as-chip tabular">PAG ${esc(it.pag)}</span>` : ""}
          <span class="ck-as-chip tabular">#${esc(id)}</span>
          <span class="ck-as-chip type">Pronto para encaminhar</span>
        </div>${url ? `<a class="ck-siloms-pill" href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-siloms-open="${esc(url)}" data-siloms-doc="${esc(id)}"><span>Abrir no SILOMS</span></a>` : ""}</div>
      </div>
      <div class="ck-subpanel">
        <div class="ck-kv-row"><span class="ck-kv-k">Destino</span><span class="ck-kv-v">${esc(destLabel)}</span></div>
        <div class="ck-kv-row"><span class="ck-kv-k">Anexos</span><span class="ck-kv-v tabular">${total > 0 ? esc(plural(total, "anexo", "anexos")) : "Conferidos na auditoria"}</span></div>
        ${divs.length ? `<div class="ck-kv-row"><span class="ck-kv-k">Divergências</span><span class="ck-kv-v">${esc(divs.map((d) => (typeof d === "string" ? d : (d.detalhe || d.mensagem || d.tipo || ""))).filter(Boolean).join("; "))}</span></div>` : ""}
        <div class="ck-portaria-desp-wrap">
          <label class="ck-portaria-desp-label">Despacho</label>
          <div class="ck-detail-despacho">${esc(despacho || "Sem despacho sugerido.")}</div>
        </div>
        <div class="ck-batch-bar">
          <button type="button" class="ck-btn quiet" data-ck-ready-close="1">Fechar detalhe</button>
          <button type="button" class="ck-btn primary" data-ck-approve-one="${esc(job.id)}" data-ck-one-id="${esc(id)}">Encaminhar este</button>
        </div>
      </div>
    </div>`;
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
              const isAudPend = !!al.auditoria_pendente;
              const actions = buildCleanFallbackActions(al);
              const primary = actions[0] || {};
              const motivo = isAudPend
                ? "Conferindo comprovante em segundo plano — clique para auditar agora."
                : cleanReasonText(al);
              const isCtrl = al.remetente_categoria === "controle_interno";
              const isNeDiv = !!(al.auditoria_pdf?.avaliacoes && al.auditoria_pdf.avaliacoes[0]?.ne_divergente);
              const isEmpenhoNoLugar = !!(al.empenho_no_lugar_email || al.auditoria_pdf?.avaliacoes?.[0]?.empenho_no_lugar_email);
              const tagCls = isAudPend ? "" : (isCtrl || isNeDiv || isEmpenhoNoLugar ? "error" : "warn");
              const tagTxt = isAudPend
                ? "Auditando anexo…"
                : (isCtrl ? "Controle Interno" : (isEmpenhoNoLugar ? "NE no lugar do e-mail" : (isNeDiv ? "NE divergente" : (al.alerta_sem_email ? "Ajuste de anexo" : "Retorno"))));
              const isAlertSel = cs.selectedItem?.kind !== "ready" && item.key === cs.selectedAlertKey && window.innerWidth >= 1024;
              return `<div class="ck-mail-row ${isAlertSel ? "is-selected" : ""}" data-open-alert="${idx}">
                <span class="ck-unread ${isAudPend ? "muted" : (isCtrl || isNeDiv ? "error" : "warn")}"></span>
                <div class="ck-mail-body">
                  <div class="ck-mail-top">
                    <span class="ck-mail-sender">${esc(cleanTitle(al.nome || `Subprocesso ${al.doc_id}`))}</span>
                    <span class="ck-mail-time tabular">${esc(al.data_etapa_anterior || fmtDate(item.job.created_at))}</span>
                  </div>
                  <div class="ck-mail-subject">${esc(isAudPend ? "Auditoria de comprovante em segundo plano" : (primary.titulo || "Ação sugerida"))}</div>
                  <div class="ck-mail-preview">${esc(motivo)}</div>
                  <div class="ck-mail-tags">
                    <span class="ck-tag ${tagCls}">${esc(tagTxt)}</span>
                    ${al.pag ? `<span class="ck-tag tabular">PAG ${esc(al.pag)}</span>` : ""}
                    ${al.etapa_anterior ? `<span class="ck-tag">${esc(al.etapa_anterior)}</span>` : ""}
                  </div>
                </div>
                <div class="ck-mail-aside">
                  ${getSilomsDirectUrl(al) ? `<a class="ck-siloms-pill" href="${esc(getSilomsDirectUrl(al))}" target="_blank" rel="noopener noreferrer" data-siloms-open="${esc(getSilomsDirectUrl(al))}" data-siloms-doc="${esc(al.doc_id || "")}" title="Abrir subprocesso direto no SILOMS"><span>SILOMS</span><svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3.5 8.5L8.5 3.5M8.5 3.5H4.25M8.5 3.5V7.75" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : ""}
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
        <div class="ck-empty-icon">${ic("check-circle", 22)}</div>
        <div class="ck-empty-title">Caixa em dia</div>
        <div class="ck-empty-sub">Nenhuma ressalva ou remessa pendente. Clique em <strong>Atualizar Hub</strong> para conferir SIGADAER, SILOMS e Zimbra.</div>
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
        : (cnt || pendN ? `${plural(cnt, "processo", "processos")}${pendN ? ` · ${plural(pendN, "pendência", "pendências")}` : ""}` : stLabel(j.status));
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
      ? "Sincronizando estação local…"
      : (inboxBadge
        ? `${activeAlerts.length ? plural(activeAlerts.length, "pendência", "pendências") : ""}${activeAlerts.length && waiting.length ? " · " : ""}${waiting.length ? `${waiting.length} aguardando confirmação` : ""}` || `${plural(inboxBadge, "item", "itens")} na caixa`
        : "Tudo em dia · Auditoria automática de anexos ativa");

    const renderSplitMenuControl = (compactLabel = "Atualizar Hub") => `
        <div class="ck-split-wrap ${cs.verifyMenuOpen ? "open" : ""}" id="ck-verify-split">
          <div class="ck-split-btn">
            <button type="button" class="ck-split-main" data-ck-act="verify_all" title="Executar conferência completa: SIGADAER + SILOMS + Zimbra">
              ${ic("refresh", 14)}
              <span>${esc(compactLabel)}</span>
            </button>
            <span class="ck-split-sep" aria-hidden="true"></span>
            <button type="button" class="ck-split-caret" data-ck-act="toggle_verify_menu" aria-haspopup="menu" aria-expanded="${cs.verifyMenuOpen ? "true" : "false"}" aria-label="Opções de atualização da Cabine" title="Escolher sistema ou despachos rotineiros">
              ${ic("chevron-down", 13)}
            </button>
          </div>
          <div class="ck-split-backdrop ${cs.verifyMenuOpen ? "open" : ""}" data-ck-act="close_verify_menu" aria-hidden="true"></div>
          <div class="ck-split-menu ${cs.verifyMenuOpen ? "open" : ""}" role="menu" aria-label="Opções de conferência">
            <div class="ck-split-menu-head">
              <span>Escolher rotina</span>
              <button type="button" class="ck-split-close-mob" data-ck-act="close_verify_menu" aria-label="Fechar menu">${ic("x", 15)}</button>
            </div>
            <button type="button" class="ck-split-item" role="menuitem" data-ck-act="verify_all">
              <span class="ck-split-item-ico all">${ic("refresh", 14)}</span>
              <span class="ck-split-item-copy">
                <strong>Conferência completa</strong>
                <span>SIGADAER + SILOMS + Zimbra em paralelo</span>
              </span>
            </button>
            <button type="button" class="ck-split-item" role="menuitem" data-ck-act="verify_sigadaer">
              <span class="ck-split-item-ico sig">${ic("tab-sigadaer", 14)}</span>
              <span class="ck-split-item-copy">
                <strong>Atualizar apenas SIGADAER</strong>
                <span>Sincronizar caixa de entrada e ofícios</span>
              </span>
            </button>
            <button type="button" class="ck-split-item" role="menuitem" data-ck-act="verify_siloms">
              <span class="ck-split-item-ico sil">${ic("tab-contracts", 14)}</span>
              <span class="ck-split-item-copy">
                <strong>Atualizar apenas SILOMS</strong>
                <span>Auditar subprocessos e anexos pendentes</span>
              </span>
            </button>
            <button type="button" class="ck-split-item" role="menuitem" data-ck-act="verify_zimbra">
              <span class="ck-split-item-ico zim">${ic("tab-mail", 14)}</span>
              <span class="ck-split-item-copy">
                <strong>Atualizar apenas Zimbra</strong>
                <span>Sincronizar e-mails e triagem institucional</span>
              </span>
            </button>
            <div class="ck-split-divider" role="separator"></div>
            <button type="button" class="ck-split-item highlight" role="menuitem" data-ck-act="verify_routine">
              <span class="ck-split-item-ico rot">${ic("list-checks", 14)}</span>
              <span class="ck-split-item-copy">
                <strong>Despachos rotineiros</strong>
                <span>Empenhos (fiscal e autuação SILOMS) + Portarias (SIGADAER)</span>
              </span>
            </button>
          </div>
        </div>`;

    const isMobile = typeof window !== "undefined" && window.innerWidth < 1024;
    const banner = renderBanner(st);
    const bg = renderBgStrip(activeAlerts);

    if (isMobile) {
      if (cs.mobileLevel !== "list") {
        const topbar = `<div class="ck-topbar ck-topbar-mob">
          <div>
            <h2 class="ck-title ck-title-lg">Cabine</h2>
            <div class="ck-sub">${esc(subtitle)}</div>
          </div>
          <div class="ck-top-right">
            <button type="button" class="ck-station-pill ${esc(st.code)}" data-ck-act="station" title="Situação da estação e preferências">
              ${renderStationStateIconSvg(st.code, st.net, st.vpn)}
              <span data-station-label>${esc(st.label)}</span>
            </button>
          </div>
        </div>`;
        const toolbar = `<div class="ck-toolbar ck-toolbar-mob">${renderSplitMenuControl("Atualizar Hub")}</div>`;
        const sortedInbox = getSortedInbox();
        const body = `
          <div class="ck-rem-home">
            <div class="sh-rem-grid">
              <button type="button" class="sh-rem-tile" data-ck-mob-sec="alerts">
                <div class="sh-rem-tile-top">
                  <span class="sh-rem-ico red">${ic("alert-circle", 16)}</span>
                  <strong class="sh-rem-count tabular">${activeAlerts.length}</strong>
                </div>
                <span class="sh-rem-label">Atenção</span>
              </button>
              <button type="button" class="sh-rem-tile" data-ck-mob-sec="waiting">
                <div class="sh-rem-tile-top">
                  <span class="sh-rem-ico blue">${ic("check-circle", 16)}</span>
                  <strong class="sh-rem-count tabular">${waiting.length}</strong>
                </div>
                <span class="sh-rem-label">Confirmar</span>
              </button>
              <button type="button" class="sh-rem-tile" data-ck-mob-sec="sent">
                <div class="sh-rem-tile-top">
                  <span class="sh-rem-ico green">${ic("send", 16)}</span>
                  <strong class="sh-rem-count tabular">${sentJobs.length}</strong>
                </div>
                <span class="sh-rem-label">Enviados</span>
              </button>
              <button type="button" class="sh-rem-tile" data-ck-mob-sec="history">
                <div class="sh-rem-tile-top">
                  <span class="sh-rem-ico indigo">${ic("clock", 16)}</span>
                  <strong class="sh-rem-count tabular">${cs.jobs.length}</strong>
                </div>
                <span class="sh-rem-label">Atividade</span>
              </button>
            </div>

            <div class="sh-rem-group-title">Rotinas e Estação</div>
            <div class="sh-rem-list">
              ${sortedInbox.length ? `
                <button type="button" class="sh-rem-row" data-ck-mob-sec="inbox">
                  <span class="sh-rem-row-ico blue">${ic("inbox", 15)}</span>
                  <span class="sh-rem-row-label">Ofícios e Mensagens</span>
                  <span class="sh-rem-row-count tabular">${sortedInbox.length}</span>
                  <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
                </button>` : ""}
              <button type="button" class="sh-rem-row" data-ck-act="station">
                <span class="sh-rem-row-ico purple">${ic("sliders", 15)}</span>
                <span class="sh-rem-row-label">Estação e preferências</span>
                <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
              </button>
              <button type="button" class="sh-rem-row" data-ck-act="cmd">
                <span class="sh-rem-row-ico blue">${ic("command", 15)}</span>
                <span class="sh-rem-row-label">Paleta de comandos rápidos</span>
                <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
              </button>
            </div>
          </div>`;
        return { topbar, banner, toolbar, bg, body, stationLabel: st.label };
      }

      const sec = cs.mobileQueueSection || "alerts";
      const secTitles = {
        alerts: "Atenção necessária",
        waiting: "Aguardando confirmação",
        sent: "Enviados",
        history: "Atividade recente",
        inbox: "Ofícios e Mensagens",
      };
      const topbar = `<div class="sh-rem-l2-bar ck-l2-bar">
        <button type="button" class="sh-rem-back-btn" data-ck-mob-back>
          <span aria-hidden="true">‹</span>
          <span>Cabine</span>
        </button>
        <div class="sh-rem-l2-title-wrap">
          <h1 class="sh-rem-l2-title">${esc(secTitles[sec] || "Cabine")}</h1>
        </div>
        <button type="button" class="sg-secondary-btn sm" data-ck-act="toggle_verify_menu" title="Opções de atualização">${ic("refresh", 14)}</button>
      </div>`;
      const toolbar = cs.verifyMenuOpen ? `<div class="ck-toolbar ck-toolbar-mob">${renderSplitMenuControl("Atualizar Hub")}</div>` : "";
      let body = "";
      if (sec === "sent") body = renderJobsList(sentJobs, "Nenhum envio registrado ainda.");
      else if (sec === "history") body = renderJobsList(cs.jobs.slice(0, 20), "Nenhuma atividade recente.");
      else if (sec === "waiting") {
        body = waiting.length
          ? waiting.map((j) => renderWaitingSection(j)).join("")
          : `<div class="ck-list"><div class="ck-empty"><div class="ck-empty-icon">${ic("check-circle", 22)}</div><div class="ck-empty-title">Nada aguardando confirmação</div><div class="ck-empty-sub">Quando um lote de encaminhamentos ou portarias estiver pronto, aparecerá aqui.</div></div></div>`;
      } else if (sec === "alerts") {
        body = activeAlerts.length
          ? renderInboxView([], activeAlerts)
          : `<div class="ck-list"><div class="ck-empty"><div class="ck-empty-icon">${ic("check-circle", 22)}</div><div class="ck-empty-title">Sem pendências de atenção</div><div class="ck-empty-sub">Todos os subprocessos auditados estão em conformidade.</div></div></div>`;
      } else {
        body = renderInboxView(waiting, activeAlerts);
      }
      return { topbar, banner, toolbar, bg, body, stationLabel: st.label };
    }

    const topbar = `<div class="ck-topbar">
      <div>
        <div class="ck-sub">${esc(subtitle)}</div>
      </div>
      <div class="ck-top-right">
        <button type="button" class="ck-station-pill ${esc(st.code)}" data-ck-act="station" title="Situação da estação e preferências">
          ${renderStationStateIconSvg(st.code, st.net, st.vpn)}
          <span data-station-label>${esc(st.label)}</span>
        </button>
        <button type="button" class="ck-btn icon-only" data-ck-act="cmd" title="Atalhos (⌘K)">${ic("command", 14)}</button>
      </div>
    </div>`;

    const toolbar = `<div class="ck-toolbar">
      <div class="ck-seg">
        <button type="button" class="ck-seg-btn ${cs.view === "inbox" ? "active" : ""}" data-ck-view="inbox">Caixa${inboxBadge ? `<span class="ck-seg-count tabular">${inboxBadge}</span>` : ""}</button>
        <button type="button" class="ck-seg-btn ${cs.view === "sent" ? "active" : ""}" data-ck-view="sent">Enviados</button>
        <button type="button" class="ck-seg-btn ${cs.view === "history" ? "active" : ""}" data-ck-view="history">Atividade</button>
      </div>
      <div class="ck-action-bar">
        ${renderSplitMenuControl("Atualizar Hub")}
      </div>
    </div>`;

    let masterHtml = cs.view === "inbox"
      ? renderInboxView(waiting, activeAlerts)
      : cs.view === "sent"
        ? renderJobsList(sentJobs, "Nenhum envio registrado ainda.")
        : renderJobsList(cs.jobs.slice(0, 20), "Nenhuma atividade recente.");

    let detailPaneHtml = "";
    let selReady = null;
    if (cs.view === "inbox" && cs.selectedItem?.kind === "ready") {
      const rj = waiting.find((j) => String(j.id) === String(cs.selectedItem.jobId));
      const ri = rj ? dedupeItems(Array.isArray(rj.preview_items) ? rj.preview_items : []).find((x) => String(x.doc_id || x.nr_documento || "") === String(cs.selectedItem.id)) : null;
      if (rj && ri) selReady = { job: rj, item: ri };
      else cs.selectedItem = null;
    }
    if (selReady) {
      cs.desktopAlertSpec = null;
      detailPaneHtml = renderReadyDetail(selReady.job, selReady.item);
    } else if (cs.view === "inbox" && activeAlerts.length > 0) {
      let selItem = activeAlerts.find((it) => it.key === cs.selectedAlertKey) || activeAlerts[0];
      if (selItem) {
        cs.selectedAlertKey = selItem.key;
        if (!cs.desktopAlertSpec || cs.desktopAlertSpec.data?.key !== selItem.key) {
          cs.desktopAlertSpec = { type: "alert", data: selItem, subView: "anexos" };
        } else {
          cs.desktopAlertSpec.data = selItem;
        }
        detailPaneHtml = renderAlertSheet(cs.desktopAlertSpec, { inlineDesktop: true });
      }
    } else {
      cs.desktopAlertSpec = null;
      const pool = cs.view === "sent" ? sentJobs : (cs.view === "history" ? cs.jobs.slice(0, 20) : waiting);
      const selJob = pool.find((j) => String(j.id) === String(cs.selectedJobId)) || pool[0] || null;
      if (selJob) {
        cs.selectedJobId = selJob.id;
        detailPaneHtml = `<div class="ck-desktop-job-pane">${renderJobSheet(selJob)}</div>`;
      } else {
        detailPaneHtml = `
          <div class="ck-desktop-empty-pane">
            <div class="ck-empty-icon">${ic("tab-cockpit", 24)}</div>
            <strong>${/^esta[çc][ãa]o/i.test(String(st.label || "")) ? esc(st.label) : `Estação ${esc(st.label)}`}</strong>
            <p>Nenhuma pendência aguardando deliberação nesta fila. Use <strong>Atualizar Hub</strong> para auditar SIGADAER, SILOMS e Zimbra ou inicie uma rotina rápida abaixo.</p>
            <div class="ck-desktop-quick-grid">
              <button type="button" class="ck-btn primary" data-ck-act="verify_all">${ic("refresh", 14)}<span>Conferência completa</span></button>
              <button type="button" class="ck-btn" data-ck-act="verify_routine">${ic("list-checks", 14)}<span>Despachos rotineiros</span></button>
              <button type="button" class="ck-btn" data-ck-act="station">${ic("sliders", 14)}<span>Estação e preferências</span></button>
            </div>
          </div>`;
      }
    }

    const body = `
      <div class="ck-desktop-split">
        <div class="ck-master-col">${masterHtml}</div>
        <aside class="ck-detail-pane" id="ck-desktop-detail-pane" aria-label="Detalhamento da Cabine">
          ${detailPaneHtml}
        </aside>
      </div>`;

    return { topbar, banner, toolbar, bg, body, stationLabel: st.label };
  }

  function render() {
    const parts = buildViewParts();
    cs.slotCache = { topbar: parts.topbar, banner: parts.banner, toolbar: parts.toolbar, bg: parts.bg, body: parts.body };
    return `<div class="ck-wrap" id="ck-root">
      <div id="ck-slot-topbar">${parts.topbar}</div>
      <div id="ck-slot-banner">${parts.banner}</div>
      <div id="ck-slot-toolbar">${parts.toolbar}</div>
      <div id="ck-slot-bg">${parts.bg}</div>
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

  function bindDesktopDetailPane(root) {
    if (!root) return;
    const desktopPane = root.querySelector("#ck-desktop-detail-pane");
    if (!desktopPane) return;
    if (cs.desktopAlertSpec) {
      const rebindSelf = () => {
        const curPane = document.getElementById("ck-desktop-detail-pane");
        if (curPane && cs.desktopAlertSpec) {
          curPane.innerHTML = renderAlertSheet(cs.desktopAlertSpec, { inlineDesktop: true });
          bindAlertInteractivePanel(curPane, cs.desktopAlertSpec, rebindSelf);
        } else {
          rerender();
        }
      };
      bindAlertInteractivePanel(desktopPane, cs.desktopAlertSpec, rebindSelf);
    } else if (cs.selectedJobId) {
      const selJob = cs.jobs.find((x) => String(x.id) === String(cs.selectedJobId));
      if (selJob) {
        const stopBtn = desktopPane.querySelector("#ck-sheet-stop");
        if (stopBtn) stopBtn.onclick = () => cancelJob(selJob.id);
        desktopPane.querySelectorAll("[data-diag-act]").forEach((btn) => {
          btn.onclick = () => runDiagAction(btn.dataset.diagAct, selJob);
        });
        desktopPane.querySelectorAll("[data-open-job-alert]").forEach((el) => {
          el.onclick = () => {
            const list = selJob.preview_summary?.pendencias_acao?.length
              ? selJob.preview_summary.pendencias_acao
              : (selJob.preview_summary?.alertas || []);
            const al = list[Number(el.dataset.openJobAlert)];
            if (al) openSheet({ type: "alert", data: { key: `${selJob.id}:${al.doc_id}`, job: selJob, alert: al } });
          };
        });
      }
    }
  }

  function afterRender() {
    const root = document.getElementById("ck-root");
    if (!root) return;
    bindScopeSelect(root);
    syncMissionTimer();
    syncVerifyMobilePortal();
    const bodyEl = root.querySelector("#ck-slot-body");
    if (bodyEl && window.SCONT_MOTION) {
      window.SCONT_MOTION.initScrollCards(bodyEl, {
        scope: "cockpit-body",
        selector: ".ck-mail-row, .ck-wait",
      });
    }
    bindDesktopDetailPane(root);

    root.onclick = (e) => {
      const sil = e.target.closest("[data-siloms-open]");
      if (sil) {
        e.preventDefault();
        e.stopPropagation();
        return openSilomsTarget(sil.dataset.silomsOpen, sil.dataset.silomsDoc);
      }

      const cn = e.target.closest("[data-ck-cancel]");
      if (cn) { e.stopPropagation(); return cancelJob(cn.dataset.ckCancel); }

      const bd = e.target.closest("[data-banner-diag]");
      if (bd) {
        e.stopPropagation();
        const job = cs.jobs.find((x) => x.id === bd.dataset.bannerJob) || null;
        return runDiagAction(bd.dataset.bannerDiag, job);
      }

      const vw = e.target.closest("[data-ck-view]");
      if (vw) { cs.view = vw.dataset.ckView; cs.selectedJobId = null; return rerender(); }

      const mobSec = e.target.closest("[data-ck-mob-sec]");
      if (mobSec) {
        cs.mobileLevel = "list";
        cs.mobileQueueSection = mobSec.dataset.ckMobSec || "alerts";
        cs.verifyMenuOpen = false;
        return rerender();
      }
      const mobBack = e.target.closest("[data-ck-mob-back]");
      if (mobBack) {
        cs.mobileLevel = "home";
        cs.mobileQueueSection = null;
        cs.verifyMenuOpen = false;
        return rerender();
      }

      const dbg = e.target.closest("[data-dismiss-bg]");
      if (dbg) {
        e.stopPropagation();
        cs.dismissedBgIds.add(dbg.dataset.dismissBg);
        return rerender();
      }

      const act = e.target.closest("[data-ck-act]");
      if (act) {
        const k = act.dataset.ckAct;
        if (k === "station") return openSheet({ type: "station" });
        if (k === "cmd") return openCmd();
        if (k === "ping") return enqueueJob("system", "ping", "read_only", {});
        if (k === "siloms_auth") return enqueueJob("siloms", "auth", "read_only", {});
        if (k === "resume_bg_audit") {
          const activeAlerts = getActiveAlerts().filter((x) => x.alert?.auditoria_pendente);
          const scanId = act.dataset.scanId || activeAlerts[0]?.job?.id || null;
          const pends = [];
          activeAlerts.forEach((x) => {
            const lista = Array.isArray(x.alert?.pendentes_auditoria_pdf) && x.alert.pendentes_auditoria_pdf.length
              ? x.alert.pendentes_auditoria_pdf
              : [{ doc_id: String(x.alert.doc_id) }];
            lista.forEach((it) => pends.push(it));
          });
          if (!pends.length) return;
          return enqueueJob("siloms", "audit_pdfs", "read_only", {
            parent_scan_job_id: scanId,
            pendentes: pends,
            headless: cs.form.headless,
            background: true,
          }, {
            background: true,
            toastTitle: "Conferindo anexos em segundo plano",
            toastDetail: `${plural(pends.length, "anexo colocado", "anexos colocados")} na fila da estação.`,
          });
        }
        if (k === "toggle_verify_menu") {
          e.stopPropagation();
          const willOpen = !cs.verifyMenuOpen;
          if (willOpen) window.SCONT_OVERLAYS?.closeAllExcept("verify_menu");
          cs.verifyMenuOpen = willOpen;
          return rerender();
        }
        if (k === "close_verify_menu") {
          e.stopPropagation();
          cs.verifyMenuOpen = false;
          return rerender();
        }
        if (k === "verify_all") {
          cs.verifyMenuOpen = false;
          rerender();
          const waveId = `wave-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const pSil = { rotina: cs.form.rotina, all_flows: cs.form.allFlows, headless: cs.form.headless, wave_id: waveId };
          if (cs.form.limit) pSil.limit = Number(cs.form.limit);
          if (cs.form.despacho.trim()) pSil.despacho = cs.form.despacho.trim();
          const batchOpts = { silentToast: true, allowConcurrent: true, skipRefresh: true };
          Promise.all([
            enqueueJob("sigadaer", "sync", "read_only", { scope: "fast", wave_id: waveId }, batchOpts),
            enqueueJob("sigadaer", "audit_portarias", "read_only", { limit: 20, wave_id: waveId }, batchOpts),
            enqueueJob("siloms", "run", "dry_run", pSil, batchOpts),
            enqueueJob("zimbra", "sync_zimbra_now", "read_only", { run_triage: true, wave_id: waveId }, batchOpts),
          ]).then((created) => {
            const ids = created.filter(Boolean).map((j) => String(j.id));
            if (ids.length >= 2) {
              cs.verifyWaveAt = Date.now();
              cs.verifyWaveJobIds = ids;
              cs.verifyWaveId = waveId;
              cs.verifyWaveOwnerId = String(cs.userId || "");
            }
            refresh(true);
            pushToast({
              group: "verify_all",
              title: "Conferência completa iniciada",
              detail: "SIGADAER, SILOMS e Zimbra em andamento paralelo.",
              level: "info",
              ttl: 3600,
            });
          });
          return;
        }
        if (k === "verify_sigadaer") {
          cs.verifyMenuOpen = false;
          rerender();
          return enqueueJob("sigadaer", "sync", "read_only", { scope: "fast" }, {
            toastTitle: "Atualizando SIGADAER",
            toastDetail: "Sincronizando expedientes e pendências da caixa…",
          });
        }
        if (k === "verify_siloms") {
          cs.verifyMenuOpen = false;
          rerender();
          const p = { rotina: cs.form.rotina, all_flows: cs.form.allFlows, headless: cs.form.headless };
          if (cs.form.limit) p.limit = Number(cs.form.limit);
          if (cs.form.despacho.trim()) p.despacho = cs.form.despacho.trim();
          return enqueueJob("siloms", "run", "dry_run", p, {
            toastTitle: "Atualizando SILOMS",
            toastDetail: "Verificando processos e comprovantes pendentes…",
          });
        }
        if (k === "verify_zimbra") {
          cs.verifyMenuOpen = false;
          rerender();
          return enqueueJob("zimbra", "sync_zimbra_now", "read_only", { run_triage: true }, {
            toastTitle: "Atualizando Zimbra",
            toastDetail: "Sincronizando caixas e triando novas mensagens…",
          });
        }
        if (k === "verify_routine") {
          cs.verifyMenuOpen = false;
          rerender();
          const waveId = `wave-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const pRot = { rotina: "todas", all_flows: false, headless: cs.form.headless, wave_id: waveId };
          if (cs.form.limit) pRot.limit = Number(cs.form.limit);
          const batchOpts = { silentToast: true, allowConcurrent: true, skipRefresh: true };
          Promise.all([
            enqueueJob("siloms", "run", "dry_run", pRot, batchOpts),
            enqueueJob("sigadaer", "audit_portarias", "read_only", { limit: 20, wave_id: waveId }, batchOpts),
          ]).then((created) => {
            const ids = created.filter(Boolean).map((j) => String(j.id));
            if (ids.length >= 2) {
              cs.verifyWaveAt = Date.now();
              cs.verifyWaveJobIds = ids;
              cs.verifyWaveId = waveId;
              cs.verifyWaveOwnerId = String(cs.userId || "");
            }
            refresh(true);
            pushToast({
              group: "verify_routine",
              title: "Despachos rotineiros em andamento",
              detail: "Empenhos (fiscal e autuação SILOMS) + conferência de Portarias (SIGADAER).",
              level: "info",
              ttl: 3600,
            });
          });
          return;
        }
        if (k === "audit_portarias") {
          cs.verifyMenuOpen = false;
          return enqueueJob("sigadaer", "audit_portarias", "read_only", { limit: 20 }, {
            toastTitle: "Conferindo Portarias no SIGADAER",
            toastDetail: "Validando gabarito oficial e preparando fila da Cabine…",
          });
        }
        if (k === "verify") {
          cs.verifyMenuOpen = false;
          const p = { rotina: cs.form.rotina, all_flows: cs.form.allFlows, headless: cs.form.headless };
          if (cs.form.limit) p.limit = Number(cs.form.limit);
          if (cs.form.despacho.trim()) p.despacho = cs.form.despacho.trim();
          return enqueueJob("siloms", "run", "dry_run", p);
        }
      }

      const rdyClose = e.target.closest("[data-ck-ready-close]");
      if (rdyClose) { e.preventDefault(); cs.selectedItem = null; return rerender(); }
      const one = e.target.closest("[data-ck-approve-one]");
      if (one) { e.preventDefault(); return approveJob(one.dataset.ckApproveOne, [String(one.dataset.ckOneId)]); }
      const rdyRow = e.target.closest("[data-open-ready]");
      if (rdyRow && !e.target.closest('input[type="checkbox"]') && typeof window !== "undefined" && window.innerWidth >= 1024 && cs.view === "inbox") {
        e.preventDefault();
        cs.selectedItem = { kind: "ready", jobId: rdyRow.dataset.openReady, id: rdyRow.dataset.readyId };
        return rerender();
      }

      const alRow = e.target.closest("[data-open-alert]");
      if (alRow) {
        const activeAlerts = getActiveAlerts();
        const item = activeAlerts[Number(alRow.dataset.openAlert)];
        if (item) {
          if (typeof window !== "undefined" && window.innerWidth >= 1024 && cs.view === "inbox") {
            cs.selectedAlertKey = item.key;
            cs.selectedItem = { kind: "alert", id: item.key };
            cs.desktopAlertSpec = { type: "alert", data: item, subView: "anexos" };
            return rerender();
          }
          openSheet({ type: "alert", data: item, subView: "menu" });
        }
        return;
      }

      const waveBtn = e.target.closest("[data-open-wave]");
      if (waveBtn) {
        e.stopPropagation();
        const waveJobs = getMultiSourceBannerJobs();
        return openSheet({
          type: "wave",
          data: {
            jobIds: waveJobs.map((j) => String(j.id)),
            createdAt: waveJobs[0]?.created_at || null,
          },
        });
      }

      const stopWaveBtn = e.target.closest("[data-ck-cancel-wave]");
      if (stopWaveBtn) {
        e.stopPropagation();
        return cancelWaveJobs(stopWaveBtn);
      }

      const jobRow = e.target.closest("[data-open-job]");
      if (jobRow) {
        e.stopPropagation();
        const job = cs.jobs.find((x) => String(x.id) === String(jobRow.dataset.openJob));
        if (job) {
          const fromBanner = Boolean(jobRow.closest("#ck-slot-banner, #ck-slot-bg, #ck-mission-banner"));
          const desktopInboxBusy = cs.view === "inbox" && (cs.selectedItem?.kind === "ready" || getActiveAlerts().length > 0);
          if (!fromBanner && !desktopInboxBusy && typeof window !== "undefined" && window.innerWidth >= 1024) {
            cs.selectedJobId = job.id;
            return rerender();
          }
          openSheet({ type: "job", data: job });
        }
        return;
      }

      const pDisp = e.target.closest("[data-ck-portaria-dispatch]");
      if (pDisp) {
        const jid = pDisp.dataset.ckPortariaDispatch;
        const job = cs.jobs.find((x) => x.id === jid);
        if (!job) return;
        const sel = cs.selectedIdsByJob[jid] || new Set();
        const selectedItems = dedupeItems(job.preview_items || [])
          .filter((it) => sel.has(String(it.doc_id || "")))
          .map((it) => {
            const editKey = `${jid}::${it.doc_id}`;
            const desp = portariaDespachoEdits[editKey] !== undefined ? portariaDespachoEdits[editKey] : (it.despacho || "");
            return {
              doc_id: String(it.doc_id),
              destino: it.destino,
              destinatario_fallbacks: it.destinatario_fallbacks || [],
              tipo_tramite: it.tipo_tramite,
              prazo_data: it.prazo_data || "",
              despacho: String(desp || "").trim(),
            };
          });
        if (!selectedItems.length) {
          toast("Selecione ao menos uma Portaria para disparar.");
          return;
        }
        return enqueueJob("sigadaer", "dispatch_portarias_batch", "dry_run", {
          source_audit_job_id: jid,
          items: selectedItems,
        }, {
          toastTitle: `Preparando lote de ${selectedItems.length} Portaria(s)`,
          toastDetail: "Validando destinatários e despachos no SIGADAER…",
        });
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

    root.oninput = (e) => {
      const ta = e.target.closest("[data-ck-portaria-desp]");
      if (ta) {
        portariaDespachoEdits[ta.dataset.ckPortariaDesp] = ta.value;
      }
    };

    root.onchange = (e) => {
      const cb = e.target.closest("[data-ck-job]");
      if (!cb) return;
      const jid = cb.dataset.ckJob, id = cb.dataset.ckId;
      if (!cs.selectedIdsByJob[jid]) cs.selectedIdsByJob[jid] = new Set();
      cb.checked ? cs.selectedIdsByJob[jid].add(id) : cs.selectedIdsByJob[jid].delete(id);
      const btn = root.querySelector(`[data-ck-approve="${jid}"]`);
      const pBtn = root.querySelector(`[data-ck-portaria-dispatch="${jid}"]`);
      if (pBtn) pBtn.textContent = `Disparar lote (${cs.selectedIdsByJob[jid].size})`;
      if (btn) btn.textContent = `Confirmar envio (${cs.selectedIdsByJob[jid].size})`;
    };
  }

  async function init(userId, opts = {}) {
    if (!userId || !sb()) { teardown(); return false; }
    const deferRender = Boolean(opts.deferRender || window.__SCONT_HYDRATING);
    let isOwner = false;
    let isMember = false;
    try {
      const [ownRes, memRes] = await Promise.all([
        sb().rpc("is_cockpit_owner"),
        sb().rpc("is_scont_member"),
      ]);
      isOwner = !ownRes.error && ownRes.data === true;
      isMember = !memRes.error && memRes.data === true;
    } catch {
      isOwner = userId === OWNER_UUID;
    }
    if (!isOwner && !isMember) { teardown(); return false; }

    cs.authorized = true;
    cs.isOwner = isOwner;
    cs.userId = userId;
    const newBtn = document.getElementById("hub-new-subproc-btn");
    if (newBtn) newBtn.style.display = "inline-flex";
    const notifWrap = document.getElementById("hub-notif-wrap");
    if (notifWrap) notifWrap.style.display = "inline-flex";
    ensureTabMounted(); bindSpeculativeTabPrefetch(); ensureOverlays(); bindKeys(); subscribe();
    loadProfilesCatalog(false).catch(() => {});
    loadFlowsCatalog(false).catch(() => {});
    loadSubprocessDocsIndex(false).catch(() => {});
    if (hydrateCockpitCache() && !deferRender) { updateTabDot(); rerender(); }
    await refresh(true);
    if (!deferRender && window.SCONT_NOTIF && typeof window.SCONT_NOTIF.refresh === "function") window.SCONT_NOTIF.refresh();
    return true;
  }

  function teardown() {
    cs.authorized = false; cs.isOwner = false; cs.userId = null;
    const newBtn = document.getElementById("hub-new-subproc-btn");
    if (newBtn) newBtn.style.display = "none";
    const notifWrap = document.getElementById("hub-notif-wrap");
    if (notifWrap) notifWrap.style.display = "none";
    if (window.SCONT_NEW_MENU && typeof window.SCONT_NEW_MENU.close === "function") window.SCONT_NEW_MENU.close();
    if (window.SCONT_NOTIF && typeof window.SCONT_NOTIF.close === "function") window.SCONT_NOTIF.close();
    cs.channel?.stopWatch?.();
    if (cs.channel && sb()) { try { sb().removeChannel(cs.channel); } catch {} }
    cs.channel = null;
    cs.hubLiveChannel?.stopWatch?.();
    if (cs.hubLiveChannel && sb()) { try { sb().removeChannel(cs.hubLiveChannel); } catch {} }
    cs.hubLiveChannel = null;
    if (cs.pollTimer) { clearInterval(cs.pollTimer); cs.pollTimer = null; }
    if (cs.tickTimer) { clearInterval(cs.tickTimer); cs.tickTimer = null; }
    if (cs.missionTimer) { clearInterval(cs.missionTimer); cs.missionTimer = null; }
    closeCmd(); closeSheet(); closeSigadaerAuthModal();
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
        id: "autuacao",
        label: "Autuação no ePAG",
        hint: pm.autuacao,
        perfil: pm.autuacao,
        despacho: "Encaminho para autuação",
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
        customPerfil: "",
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
    if (!isSubprocessoNaMinhaCaixa(p)) return renderReadOnlyNotice(p, `id="hub-fwd-card-${esc(doc)}"`);
    const g = !!isGestor;
    const st = ensureHubState(p, g);
    const routes = getHubFwdRoutes(g);
    const cur = routes.find((r) => r.id === st.routeId) || routes[0];
    const canAuto = !!(cs.authorized && g);
    const pm = getPerfilMap();
    const activeLabel = st.customPerfil || cur.label;
    const forwarding = !!st.forwarding;
    const forwardingLabel = st.forwardingLabel || activeLabel;
    return `
      <div class="hub-fwd-stack" id="hub-fwd-card-${esc(doc)}">
        <div class="hub-fwd-card">
          <div class="ck-dest-head">
            <div>
              <div class="ck-dest-title">Encaminhar no SILOMS</div>
              <div class="ck-dest-sub">${canAuto ? "Envio direto via Estação (sem dupla conferência)" : "Prepara o despacho e abre no SILOMS"}</div>
            </div>
            <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_FWD.toggleRemap('${esc(doc)}')">Remapear caixas</button>
          </div>

          <div class="ck-dest-grid">
            ${routes.map((r) => `
              <button type="button" class="ck-dest-btn ${!st.customPerfil && r.id === cur.id ? "active" : ""}" onclick="window.SCONT_FWD.select('${esc(doc)}','${r.id}')">
                <span class="ck-dest-btn-label">${esc(r.label)}</span>
                <span class="ck-dest-btn-hint">${esc(r.hint)}</span>
              </button>`).join("")}
          </div>

          ${renderProfilePickerBlock({
            scopeId: `hub-${doc}`,
            selectedPerfil: st.customPerfil || "",
            canSync: canAuto,
            inlineDoc: doc,
          })}

          ${st.showRemap ? `
            <div class="ck-remap-box">
              <div><strong>Nomes exatos das caixas no SILOMS</strong></div>
              <div class="ck-remap-grid">
                <div class="ck-remap-field"><label>Subseção de Contratos</label><input type="text" id="hub-map-scont-${esc(doc)}" class="ck-input" value="${esc(pm.scont)}" /></div>
                <div class="ck-remap-field"><label>Gestor de Contratos</label><input type="text" id="hub-map-gestor-${esc(doc)}" class="ck-input" value="${esc(pm.gestor)}" /></div>
                <div class="ck-remap-field"><label>ACI-2 (Conferência)</label><input type="text" id="hub-map-aci2-${esc(doc)}" class="ck-input" value="${esc(pm.aci2)}" /></div>
                <div class="ck-remap-field"><label>Autuação no ePAG</label><input type="text" id="hub-map-autuacao-${esc(doc)}" class="ck-input" value="${esc(pm.autuacao)}" /></div>
                <div class="ck-remap-field"><label>Fiscal de Contrato</label><input type="text" id="hub-map-fiscal-${esc(doc)}" class="ck-input" value="${esc(pm.fiscal)}" /></div>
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
            <button type="button" class="ck-btn primary" style="flex:1;justify-content:center;" ${forwarding ? "disabled" : ""} onclick="window.SCONT_FWD.submit('${esc(doc)}')">
              ${forwarding ? "Encaminhando…" : (canAuto ? `Encaminhar para ${esc(activeLabel)}` : `Copiar e abrir SILOMS ↗`)}
            </button>
            <button type="button" class="ck-btn" onclick="window.SCONT_FWD.copyDespacho('${esc(doc)}')">Copiar despacho</button>
          </div>
          ${forwarding ? `<div class="ck-dest-sub" style="margin-top:6px;color:var(--sg-blue,#007aff);font-weight:600;">Encaminhando para ${esc(forwardingLabel)}… acompanhe na barra superior.</div>` : ""}
        </div>

        ${!st.customPerfil && cur.id === "fiscal" ? `
          <div class="ck-fiscal-mail">
            <div class="ck-fiscal-mail-head">
              <span class="ck-fiscal-mail-title">
                <span class="ck-fiscal-mail-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg></span>
                <span>E-mail para o Fiscal</span>
              </span>
              <span class="ck-fiscal-badge">Envio via Zimbra</span>
            </div>
            <input type="email" class="ck-input" value="${esc(st.fiscalMail.para || "")}" placeholder="E-mail do fiscal (ex.: fulano@fab.mil.br)" oninput="window.SCONT_FWD.setFiscalField('${esc(doc)}','para',this.value)" />
            <input type="text" class="ck-input" value="${esc(st.fiscalMail.assunto || "")}" oninput="window.SCONT_FWD.setFiscalField('${esc(doc)}','assunto',this.value)" />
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

  function setHubForwarding(doc, forwarding, label = "") {
    const st = hubFwdState[String(doc)];
    if (!st) return;
    st.forwarding = !!forwarding;
    st.forwardingLabel = forwarding ? label : "";
    st.forwardingSince = forwarding ? Date.now() : null;
    rerenderHubCard(doc);
  }

  window.SCONT_FWD = {
    renderCard: renderHubFwdCard,
    isNaMinhaCaixa: isSubprocessoNaMinhaCaixa,
    select(doc, routeId) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      const r = getHubFwdRoutes(st.isGestor).find((x) => x.id === routeId);
      if (!r) return;
      st.routeId = r.id;
      st.customPerfil = "";
      st.despacho = r.despacho;
      rerenderHubCard(doc);
    },
    selectCustomPerfil(doc, perfil) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      st.customPerfil = String(perfil || "").trim();
      if (st.customPerfil && (!st.despacho || !st.despacho.trim())) {
        st.despacho = `Encaminho a ${st.customPerfil} para providências.`;
      }
      if (profilePickerState[`hub-${doc}`]) profilePickerState[`hub-${doc}`].open = false;
      rerenderHubCard(doc);
    },
    clearCustomPerfil(doc) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      st.customPerfil = "";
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
        autuacao: document.getElementById(`hub-map-autuacao-${doc}`)?.value,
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
    quickAutuacao(doc) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      if (!isSubprocessoNaMinhaCaixa(st.proc)) return toast("Somente leitura: o processo não está na sua caixa no SILOMS.");
      const pm = getPerfilMap();
      const perfilDestino = (pm.autuacao || "ACI-2 - Autuação no EPAG").trim();
      const despacho = "Encaminho para autuação";
      const cardTitle = String(st.proc?.nome || "").split(" — ")[0].trim() || String(doc);
      st.despacho = despacho;
      if (cs.authorized) {
        setHubForwarding(doc, true, "Autuação no ePAG (ACI-2)");
        enqueueDirectDispatch(
          {
            doc_id: String(doc),
            card_title: cardTitle,
            despacho,
            add_perfil: perfilDestino,
            precisa_inserir_etapa: true,
            destino_label: "Autuação no ePAG (ACI-2)",
            headless: cs.form.headless,
          },
          {
            toastTitle: `Encaminhando para autuação · #${doc}`,
            toastDetail: `${cardTitle} — “${despacho}”`,
          }
        ).then((res) => {
          if (!res) setHubForwarding(doc, false);
          else setTimeout(() => setHubForwarding(doc, false), 2500);
        });
      } else {
        copyText(despacho, `Despacho “${despacho}” copiado — cole no SILOMS`);
        const url = buildSilomsDetailUrl(doc, st.proc);
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
    submit(doc) {
      const st = hubFwdState[String(doc)];
      if (!st) return;
      if (!isSubprocessoNaMinhaCaixa(st.proc)) return toast("Somente leitura: o processo não está na sua caixa no SILOMS.");
      const r = getHubFwdRoutes(st.isGestor).find((x) => x.id === st.routeId) || getHubFwdRoutes(st.isGestor)[0];
      const perfilDestino = (st.customPerfil || r.perfil || "").trim();
      const labelDestino = st.customPerfil || r.label;
      const despacho = (st.despacho || "").trim();
      const cardTitle = String(st.proc?.nome || "").split(" — ")[0].trim() || String(doc);
      if (!despacho) return toast("Escreva o despacho antes de encaminhar.");
      if (cs.authorized) {
        setHubForwarding(doc, true, labelDestino);
        enqueueDirectDispatch(
          {
            doc_id: String(doc),
            card_title: cardTitle,
            despacho,
            add_perfil: perfilDestino,
            precisa_inserir_etapa: true,
            destino_label: labelDestino,
            headless: cs.form.headless,
          },
          {
            toastTitle: `Encaminhando #${doc} · ${cardTitle}`,
            toastDetail: `Enviando para ${labelDestino} no SILOMS…`,
          }
        ).then((res) => {
          if (!res) setHubForwarding(doc, false);
          else setTimeout(() => setHubForwarding(doc, false), 2500);
        });
      } else {
        copyText(despacho, `Despacho para ${labelDestino} copiado — cole no SILOMS`);
        const url = buildSilomsDetailUrl(doc, st.proc);
        window.open(url, "_blank", "noopener,noreferrer");
      }
    },
  };

  // ============================================================================
  // MISSÃO 10B.1 — CATÁLOGO DE PERFIS SILOMS ("+ Adicionar perfil no fluxo")
  // ============================================================================
  const PROFILES_CACHE_KEY = "scont_siloms_perfis_catalogo_v1";
  const profilesState = {
    loaded: false,
    loading: false,
    items: [],
    updatedAt: null,
  };
  const profilePickerState = {};

  function normSearchText(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  function hydrateProfilesCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(PROFILES_CACHE_KEY) || "null");
      if (raw && Array.isArray(raw.items)) {
        profilesState.items = raw.items;
        profilesState.updatedAt = raw.updatedAt || null;
      }
    } catch {}
  }
  hydrateProfilesCache();

  async function loadProfilesCatalog(force = false) {
    if (!sb() || profilesState.loading) return profilesState.items;
    if (profilesState.loaded && !force) return profilesState.items;
    profilesState.loading = true;
    try {
      const { data, error } = await sb()
        .from("siloms_perfis_catalogo")
        .select("perfil, descricao, updated_at")
        .order("perfil", { ascending: true });
      if (!error && Array.isArray(data)) {
        profilesState.items = data;
        profilesState.updatedAt = data.reduce((acc, row) => (!acc || (row.updated_at && row.updated_at > acc) ? row.updated_at : acc), null);
        profilesState.loaded = true;
        try { localStorage.setItem(PROFILES_CACHE_KEY, JSON.stringify({ items: data, updatedAt: profilesState.updatedAt })); } catch {}
        refreshOpenProfilePickers();
      }
    } catch (err) {
      console.warn("[scont-profiles]", err);
    } finally {
      profilesState.loading = false;
    }
    return profilesState.items;
  }

  function refreshOpenProfilePickers() {
    Object.keys(profilePickerState).forEach((scopeId) => {
      if (!profilePickerState[scopeId]?.open) return;
      if (scopeId.startsWith("hub-")) {
        rerenderHubCard(scopeId.slice(4));
      } else if (scopeId === "cabine-alert" && cs.sheet?.type === "alert") {
        renderSheet();
      }
    });
  }

  function getFilteredProfiles(query) {
    const q = normSearchText(query);
    if (!q) return profilesState.items.slice(0, 60);
    return profilesState.items.filter((it) => normSearchText(`${it.perfil} ${it.descricao || ""}`).includes(q)).slice(0, 60);
  }

  function renderProfileListItems({ query = "", isHub = false, inlineDoc = "" }) {
    const filtered = getFilteredProfiles(query);
    const qTrim = (query || "").trim();
    const hasExact = qTrim && profilesState.items.some((x) => normSearchText(x.perfil) === normSearchText(qTrim));
    return `
      ${filtered.map((it) => `
        <button type="button" class="ck-prof-opt" data-prof-pick="${esc(it.perfil)}" ${isHub ? `onclick="window.SCONT_FWD.selectCustomPerfil('${esc(inlineDoc)}', this.dataset.profPick)"` : ""}>
          <span class="ck-prof-opt-name">${esc(it.perfil)}</span>
          ${it.descricao ? `<span class="ck-prof-opt-desc">${esc(it.descricao)}</span>` : ""}
        </button>`).join("")}
      ${!filtered.length && !qTrim ? `<div style="font-size:11.5px;color:var(--text-meta);padding:6px 4px;">${profilesState.loading ? "Carregando catálogo..." : "Catálogo vazio. Clique em Sincronizar ou digite um perfil livre."}</div>` : ""}
      ${qTrim && !hasExact ? `
        <button type="button" class="ck-prof-opt" style="border-style:dashed;" data-prof-pick="${esc(qTrim)}" ${isHub ? `onclick="window.SCONT_FWD.selectCustomPerfil('${esc(inlineDoc)}', this.dataset.profPick)"` : ""}>
          <span class="ck-prof-opt-name">Usar perfil livre: “${esc(qTrim)}”</span>
          <span class="ck-prof-opt-desc">Perfil personalizado — será localizado no SILOMS</span>
        </button>` : ""}
    `;
  }

  function renderProfilePickerBlock({ scopeId, selectedPerfil = "", canSync = false, inlineDoc = "" }) {
    if (!profilePickerState[scopeId]) profilePickerState[scopeId] = { open: false, query: "" };
    const pst = profilePickerState[scopeId];
    const isHub = !!inlineDoc;

    return `
      <div class="ck-prof-wrap" data-prof-scope="${esc(scopeId)}">
        <div class="ck-prof-bar">
          <button type="button" class="ck-prof-trigger" data-prof-toggle="${esc(scopeId)}" ${isHub ? `onclick="window.SCONT_PROFILES.toggleHub('${esc(inlineDoc)}')"` : ""}>
            <span>+ Adicionar perfil no fluxo</span>
          </button>
          ${selectedPerfil ? `
            <span class="ck-prof-selected-pill">
              <span>${esc(selectedPerfil)}</span>
              <button type="button" title="Limpar perfil escolhido" data-prof-clear="${esc(scopeId)}" ${isHub ? `onclick="window.SCONT_FWD.clearCustomPerfil('${esc(inlineDoc)}')"` : ""}>×</button>
            </span>` : ""}
        </div>
        ${pst.open ? `
          <div class="ck-prof-picker">
            <div class="ck-prof-search-row">
              <input type="text" class="ck-input" style="flex:1;" placeholder="Pesquisar perfil real do SILOMS ou digitar nome livre..." value="${esc(pst.query || "")}" data-prof-search="${esc(scopeId)}" ${isHub ? `oninput="window.SCONT_PROFILES.searchHub('${esc(inlineDoc)}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();window.SCONT_PROFILES.searchHub('${esc(inlineDoc)}', this.value, true);}"` : ""} />
              ${canSync ? `<button type="button" class="ck-btn quiet" style="height:32px;font-size:11px;white-space:nowrap;" data-prof-sync="${esc(scopeId)}" ${isHub ? `onclick="window.SCONT_PROFILES.syncCatalog()"` : ""}>Sincronizar</button>` : ""}
            </div>
            <div class="ck-prof-list" data-prof-list="${esc(scopeId)}">
              ${renderProfileListItems({ query: pst.query, isHub, inlineDoc })}
            </div>
            <div class="ck-prof-foot">
              <span class="tabular">${plural(profilesState.items.length, "perfil", "perfis")} no catálogo${profilesState.updatedAt ? ` · ${fmtDate(profilesState.updatedAt)}` : ""}</span>
              <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" data-prof-toggle="${esc(scopeId)}" ${isHub ? `onclick="window.SCONT_PROFILES.toggleHub('${esc(inlineDoc)}')"` : ""}>Fechar</button>
            </div>
          </div>` : ""}
      </div>
    `;
  }

  function bindProfilePickerEvents(container, scopeId, onSelect, onClear) {
    const wrap = container.querySelector(`[data-prof-scope="${scopeId}"]`);
    if (!wrap) return;
    wrap.querySelectorAll(`[data-prof-toggle="${scopeId}"]`).forEach((btn) => {
      btn.onclick = () => {
        if (!profilePickerState[scopeId]) profilePickerState[scopeId] = { open: false, query: "" };
        profilePickerState[scopeId].open = !profilePickerState[scopeId].open;
        if (profilePickerState[scopeId].open) loadProfilesCatalog(false);
        renderSheet();
      };
    });
    const clr = wrap.querySelector(`[data-prof-clear="${scopeId}"]`);
    if (clr) clr.onclick = () => onClear();
    const syncBtn = wrap.querySelector(`[data-prof-sync="${scopeId}"]`);
    if (syncBtn) syncBtn.onclick = () => window.SCONT_PROFILES.syncCatalog();
    const bindPickButtons = (listEl) => {
      if (!listEl) return;
      listEl.querySelectorAll("[data-prof-pick]").forEach((opt) => {
        opt.onclick = () => {
          profilePickerState[scopeId].open = false;
          onSelect(opt.dataset.profPick);
        };
      });
    };
    const listEl = wrap.querySelector(`[data-prof-list="${scopeId}"]`);
    bindPickButtons(listEl);
    const search = wrap.querySelector(`[data-prof-search="${scopeId}"]`);
    if (search) {
      let timer = null;
      const applyFilter = () => {
        profilePickerState[scopeId].query = search.value;
        const target = wrap.querySelector(`[data-prof-list="${scopeId}"]`);
        if (target) {
          target.innerHTML = renderProfileListItems({ query: search.value, isHub: false });
          bindPickButtons(target);
        }
      };
      search.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(applyFilter, 260);
      };
      search.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          clearTimeout(timer);
          applyFilter();
        }
      };
    }
  }

  const _profHubTimers = {};
  window.SCONT_PROFILES = {
    load: loadProfilesCatalog,
    toggleHub(doc) {
      const sid = `hub-${doc}`;
      if (!profilePickerState[sid]) profilePickerState[sid] = { open: false, query: "" };
      profilePickerState[sid].open = !profilePickerState[sid].open;
      if (profilePickerState[sid].open) loadProfilesCatalog(false);
      rerenderHubCard(doc);
    },
    searchHub(doc, val, immediate = false) {
      const sid = `hub-${doc}`;
      if (!profilePickerState[sid]) profilePickerState[sid] = { open: true, query: "" };
      profilePickerState[sid].query = val;
      clearTimeout(_profHubTimers[sid]);
      const apply = () => {
        const listEl = document.querySelector(`[data-prof-list="${CSS.escape(sid)}"]`);
        if (listEl) {
          listEl.innerHTML = renderProfileListItems({ query: val, isHub: true, inlineDoc: doc });
        }
      };
      if (immediate) apply();
      else _profHubTimers[sid] = setTimeout(apply, 260);
    },
    syncCatalog() {
      if (!cs.authorized) { toast("Sincronização de catálogo disponível apenas na estação autorizada."); return; }
      enqueueJob("siloms", "profiles", "read_only", { headless: cs.form.headless }, {
        toastTitle: "Sincronizando catálogo de perfis",
        toastDetail: "Lendo perfis disponíveis no SILOMS...",
      });
    },
  };

  // ============================================================================
  // MISSÃO 10B.2 — MÓDULO REUTILIZÁVEL SCONT_DOC_UPLOADER (Drag-and-Drop <= 15 MB)
  // ============================================================================
  const MAX_PDF_BYTES = 15 * 1024 * 1024;
  const uploaderInstances = {};
  const validateJobMap = {};

  function getActiveUserId() {
    return cs.userId || host().state?.session?.user?.id || host().state?.userProfile?.id || "";
  }

  function isOwnerSignatureAllowed() {
    const uid = getActiveUserId();
    if (!uid || uid !== OWNER_UUID) return false;
    if (sessionStorage.getItem("scont_dev_view_efetivo") === "1") return false;
    return !!cs.authorized;
  }

  function sanitizePdfStorageName(raw) {
    const ascii = String(raw || "documento.pdf").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const stem = ascii.replace(/\.pdf$/i, "").replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+|[._-]+$/g, "");
    return `${(stem || "documento").slice(0, 80)}.pdf`;
  }

  function todayBR() {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  }

  function formatBytesMB(bytes) {
    const b = Number(bytes || 0);
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(b / 1024))} KB`;
  }

  async function quickClientPdfInspect(file, ctx) {
    const head = await file.slice(0, 5).text();
    if (!head.startsWith("%PDF-")) {
      throw new Error("Arquivo inválido: cabeçalho %PDF- não encontrado.");
    }
    let sample = "";
    try {
      sample = await file.slice(0, Math.min(file.size, 400000)).text();
    } catch {}
    const pags = Array.from(new Set(sample.match(/\b\d{5}\.\d{6}\/\d{4}-\d{2}\b/g) || []));
    const nes = Array.from(new Set((sample.match(/\b20\d{2}NE\d{4,6}\b/gi) || []).map((x) => x.toUpperCase())));
    const datas = Array.from(new Set(sample.match(/\b(?:0[1-9]|[12]\d|3[01])\/(?:0[1-9]|1[0-2])\/(?:19|20)\d{2}\b/g) || []));
    const sols = Array.from(new Set((sample.match(/\b\d{2}[SM]\d+\b/gi) || []).map((x) => x.toUpperCase())));
    const contratos = Array.from(new Set((sample.match(/\b\d{2,4}\/[A-Z]{2,8}\/20\d{2}\b/gi) || []).map((x) => x.toUpperCase())));

    const stem = file.name.replace(/\.pdf$/i, "").replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim();
    const nomeSug = (nes[0] || sols[0] || stem || "Documento PDF").slice(0, 60);
    const assuntoSug = (stem || nomeSug).slice(0, 200);
    const dataSug = datas[0] || todayBR();

    const divergencias = [];
    const pagEsp = String(ctx?.pag || "").trim();
    if (pagEsp && pags.length) {
      const espDig = pagEsp.replace(/\D/g, "");
      if (espDig && !pags.some((x) => x.replace(/\D/g, "") === espDig)) {
        divergencias.push({
          campo: "PAG",
          esperado: pagEsp,
          encontrado_pdf: pags,
          mensagem: `PDF cita PAG ${pags.join(", ")}, divergindo do PAG esperado ${pagEsp}.`,
        });
      }
    }
    const nesEsp = Array.isArray(ctx?.nes) ? ctx.nes.filter(Boolean).map((x) => String(x).toUpperCase()) : [];
    if (nesEsp.length && nes.length && !nesEsp.some((x) => nes.includes(x))) {
      divergencias.push({
        campo: "NE",
        esperado: nesEsp,
        encontrado_pdf: nes,
        mensagem: `PDF cita NE ${nes.join(", ")}, divergindo ${nesEsp.length === 1 ? "da NE" : "das NEs"} ${nesEsp.join(", ")}.`,
      });
    }
    const contratoEsp = String(ctx?.contrato || "").trim().toUpperCase();
    if (contratoEsp && contratos.length && !contratos.some((c) => c.includes(contratoEsp) || contratoEsp.includes(c))) {
      divergencias.push({
        campo: "CONTRATO",
        esperado: contratoEsp,
        encontrado_pdf: contratos,
        mensagem: `PDF cita contrato ${contratos.join(", ")}, divergindo de ${contratoEsp}.`,
      });
    }

    return {
      nome: nomeSug,
      assunto: assuntoSug,
      data: dataSug,
      sigilo: "OSTENSIVO",
      conferencia: "ORIGINAL",
      tipo: "0",
      assinado: "N",
      divergencias,
      extraido: { pags, nes, contratos, solicitacoes: sols },
    };
  }

  async function uploadFileToCockpitBucket(file) {
    if (!sb()) throw new Error("Cliente Supabase indisponível.");
    const uid = getActiveUserId();
    if (!uid) throw new Error("Você precisa estar conectado para enviar o documento.");
    const safeName = sanitizePdfStorageName(file.name);
    const storagePath = `uploads/${uid}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${safeName}`;
    const { error } = await sb().storage
      .from("cockpit-files")
      .upload(storagePath, file, { contentType: "application/pdf", upsert: false });
    if (error) throw new Error(`Falha ao subir PDF para cockpit-files: ${error.message || error}`);
    return storagePath;
  }

  function ensureUploaderInstance(instanceId, ctx = {}) {
    if (!uploaderInstances[instanceId]) {
      uploaderInstances[instanceId] = {
        id: instanceId,
        mode: ctx.mode || "single",
        docId: String(ctx.docId || ""),
        pag: String(ctx.pag || ""),
        nes: Array.isArray(ctx.nes) ? ctx.nes : [],
        contrato: String(ctx.contrato || ""),
        items: [],
        busy: false,
        sessionOwner: "",
        lastDryRunJobId: null,
        error: "",
      };
    } else {
      const inst = uploaderInstances[instanceId];
      if (ctx.docId !== undefined) inst.docId = String(ctx.docId || "");
      if (ctx.pag !== undefined) inst.pag = String(ctx.pag || "");
      if (ctx.nes !== undefined) inst.nes = Array.isArray(ctx.nes) ? ctx.nes : [];
      if (ctx.contrato !== undefined) inst.contrato = String(ctx.contrato || "");
      if (ctx.mode) inst.mode = ctx.mode;
    }
    return uploaderInstances[instanceId];
  }

  function rerenderUploader(instanceId) {
    const el = document.getElementById(`scont-uploader-${instanceId}`);
    if (el && uploaderInstances[instanceId]) {
      el.outerHTML = renderUploaderHtml(instanceId);
    }
  }

  function handleValidatePdfCompleted(job) {
    const ref = validateJobMap[job.id];
    if (!ref) return;
    delete validateJobMap[job.id];
    const inst = uploaderInstances[ref.instanceId];
    if (!inst) return;
    const item = inst.items.find((x) => x.uid === ref.itemUid);
    if (!item) return;
    const sum = job.preview_summary || {};
    const sug = sum.sugestao || {};
    item.validating = false;
    item.stationValidated = true;
    item.divergencias = Array.isArray(sum.divergencias) ? sum.divergencias : [];
    item.alertas = Array.isArray(sum.alertas) ? sum.alertas : [];
    if (!item.userEditedNome && sug.nome) item.nome = sug.nome;
    if (!item.userEditedAssunto && sug.assunto) item.assunto = sug.assunto;
    if (!item.userEditedData && sug.data) item.data = sug.data;
    if (sug.sigilo) item.sigilo = sug.sigilo;
    if (sug.conferencia) item.conferencia = sug.conferencia;
    if (sug.tipo) item.tipo = String(sug.tipo);
    rerenderUploader(ref.instanceId);
  }

  function handleUploadDryRunUpdate(job) {
    const docId = String(job.params?.doc_id || "");
    const instId = `hub-doc-${docId}`;
    const inst = uploaderInstances[instId];
    if (!inst) return;
    inst.lastDryRunJobId = job.id;
    const owner = job.preview_summary?.usuario_sessao_siloms || "";
    if (owner) inst.sessionOwner = owner;
    rerenderUploader(instId);
  }

  function renderDivergenceAlertCard(divergencias, instanceId, itemUid, ignorar) {
    if (!Array.isArray(divergencias) || !divergencias.length) return "";
    return `
      <div class="ck-as-alert error" style="margin:2px 0;">
        <div class="ck-as-alert-title">Divergência documental detectada</div>
        ${divergencias.map((d) => {
          const esp = Array.isArray(d.esperado) ? d.esperado.join(", ") : String(d.esperado || "—");
          const enc = Array.isArray(d.encontrado_pdf) ? d.encontrado_pdf.join(", ") : String(d.encontrado_pdf || "—");
          return `
            <div class="ck-as-alert-desc">${esc(d.mensagem || `${d.campo} divergente`)}</div>
            <div class="ck-as-diff" style="margin-top:6px;">
              <div class="ck-as-diff-item"><span>No processo (${esc(d.campo)})</span><strong class="tabular">${esc(esp)}</strong></div>
              <span class="ck-as-diff-sep">≠</span>
              <div class="ck-as-diff-item bad"><span>No PDF</span><strong class="tabular">${esc(enc)}</strong></div>
            </div>`;
        }).join("")}
        <label class="ck-up-override-check">
          <input type="checkbox" ${ignorar ? "checked" : ""} onchange="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(itemUid)}','ignorarDivergencia',this.checked)" />
          <span>Estou ciente da divergência e autorizo enviar este PDF mesmo assim</span>
        </label>
      </div>
    `;
  }

  function hasValidContextForPdfCheck(inst) {
    if (!inst) return false;
    if (String(inst.docId || "") === "NOVO_SUBPROCESSO") {
      return smartNormalizePag(inst.pag).valid;
    }
    return Boolean(smartNormalizePag(inst.pag).valid || (inst.nes && inst.nes.length) || /^\d+$/.test(String(inst.docId || "")));
  }

  function renderUploaderHtml(instanceId) {
    const inst = uploaderInstances[instanceId];
    if (!inst) return "";
    const canSign = isOwnerSignatureAllowed();
    const isMulti = inst.mode === "multi";
    const fileInputId = `scont-up-file-${instanceId}`;
    const hasCtx = hasValidContextForPdfCheck(inst);

    return `
      <div class="ck-up-wrap" id="scont-uploader-${esc(instanceId)}">
        <div class="ck-up-dropzone"
             ondragover="event.preventDefault();this.classList.add('dragover')"
             ondragleave="this.classList.remove('dragover')"
             ondrop="event.preventDefault();this.classList.remove('dragover');window.SCONT_DOC_UPLOADER.handleFiles('${esc(instanceId)}', event.dataTransfer.files)"
             onclick="document.getElementById('${esc(fileInputId)}').click()">
          <input id="${esc(fileInputId)}" type="file" accept=".pdf,application/pdf" ${isMulti ? "multiple" : ""} style="display:none;" onchange="window.SCONT_DOC_UPLOADER.handleFiles('${esc(instanceId)}', this.files); this.value='';" />
          <span class="ck-up-drop-ico">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          </span>
          <div class="ck-up-drop-title">${isMulti ? "Arraste e solte os PDFs iniciais aqui" : "Arraste e solte um PDF aqui ou clique para selecionar"}</div>
          <div class="ck-up-drop-sub">Apenas .pdf · limite de 15 MB por arquivo · conferência automática com o número do PAG</div>
        </div>

        ${inst.error ? `<div class="ck-as-alert error"><div class="ck-as-alert-desc">${esc(inst.error)}</div></div>` : ""}

        ${!canSign ? `
          <div class="ck-up-lock-note">
            <strong>Assinatura protegida:</strong> apenas o titular conectado ao SILOMS no iMac pode assinar documentos. Seus envios serão anexados normalmente com <em>Assinado = Não</em>.
          </div>` : ""}

        ${inst.items.map((it) => `
          <div class="ck-up-file-card">
            <div class="ck-up-file-head">
              <div>
                <div class="ck-up-file-name">${esc(it.file.name)}</div>
                <div class="ck-up-file-meta tabular">
                  ${esc(formatBytesMB(it.file.size))}
                  ${it.validating
                    ? " · Conferindo documento…"
                    : (it.waitingPag || !hasCtx
                      ? " · Aguardando número do PAG para conferir"
                      : (it.stationValidated ? " · Conferido com o PAG" : " · Aguardando conferência"))}
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;">
                ${it.waitingPag || !hasCtx
                  ? `<span class="ck-ns-pag-pill warn">Informe o PAG</span>`
                  : (it.stationValidated && !it.divergencias.length ? `<span class="ck-up-ok-pill">Coerente</span>` : "")}
                <button type="button" class="ck-btn quiet" style="height:26px;font-size:11px;color:var(--red);" onclick="window.SCONT_DOC_UPLOADER.removeItem('${esc(instanceId)}','${esc(it.uid)}')">Remover</button>
              </div>
            </div>

            ${renderDivergenceAlertCard(it.divergencias, instanceId, it.uid, it.ignorarDivergencia)}

            <div class="ck-up-form-grid">
              <div class="ck-up-field span-2">
                <label>Nome do documento</label>
                <input type="text" class="ck-input" maxlength="60" value="${esc(it.nome)}" oninput="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','nome',this.value,true)" />
              </div>
              <div class="ck-up-field span-2">
                <label>Assunto</label>
                <input type="text" class="ck-input" maxlength="200" value="${esc(it.assunto)}" oninput="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','assunto',this.value,true)" />
              </div>
              <div class="ck-up-field">
                <label>Data (DD/MM/AAAA)</label>
                <input type="text" class="ck-input tabular" value="${esc(it.data)}" placeholder="DD/MM/AAAA" oninput="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','data',this.value,true)" />
              </div>
              <div class="ck-up-field">
                <label>Sigilo</label>
                <select class="ck-input" onchange="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','sigilo',this.value)">
                  <option value="OSTENSIVO" ${it.sigilo === "OSTENSIVO" ? "selected" : ""}>OSTENSIVO</option>
                  <option value="RESERVADO" ${it.sigilo === "RESERVADO" ? "selected" : ""}>RESERVADO</option>
                </select>
              </div>
              <div class="ck-up-field">
                <label>Conferência</label>
                <select class="ck-input" onchange="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','conferencia',this.value)">
                  <option value="ORIGINAL" ${it.conferencia === "ORIGINAL" ? "selected" : ""}>ORIGINAL</option>
                  <option value="COPIA SIMPLES" ${it.conferencia === "COPIA SIMPLES" ? "selected" : ""}>CÓPIA SIMPLES</option>
                  <option value="COPIA AUTENTICADA" ${it.conferencia === "COPIA AUTENTICADA" ? "selected" : ""}>CÓPIA AUTENTICADA</option>
                </select>
              </div>
              <div class="ck-up-field">
                <label>Tipo / Assinado</label>
                <div style="display:flex;gap:6px;">
                  <select class="ck-input" style="flex:1;" onchange="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','tipo',this.value)">
                    <option value="0" ${String(it.tipo) === "0" ? "selected" : ""}>Outros</option>
                  </select>
                  <select class="ck-input" style="width:94px;" ${!canSign ? "disabled title='Assinatura bloqueada fora da sessão do titular'" : ""} onchange="window.SCONT_DOC_UPLOADER.setItemField('${esc(instanceId)}','${esc(it.uid)}','assinado',this.value)">
                    <option value="N" ${(!canSign || it.assinado !== "S") ? "selected" : ""}>Não</option>
                    ${canSign ? `<option value="S" ${it.assinado === "S" ? "selected" : ""}>Assinar (S)</option>` : ""}
                  </select>
                </div>
              </div>
            </div>

            ${!isMulti ? `
              <div class="ck-up-actions">
                ${cs.authorized ? `
                  <button type="button" class="ck-btn primary" style="flex:1;justify-content:center;" ${inst.busy ? "disabled" : ""} onclick="window.SCONT_DOC_UPLOADER.submitSingleUpload('${esc(instanceId)}','${esc(it.uid)}')">
                    ${inst.busy ? "Enviando…" : "Preparar upload no SILOMS"}
                  </button>
                  <button type="button" class="ck-btn" ${it.validating ? "disabled" : ""} onclick="window.SCONT_DOC_UPLOADER.validateOnStation('${esc(instanceId)}','${esc(it.uid)}')">
                    ${it.validating ? "Conferindo…" : "Conferir PDF"}
                  </button>` : `<span style="font-size:11.5px;color:var(--text-meta);">Anexação remota ativa para integrantes autorizados.</span>`}
              </div>` : ""}
          </div>
        `).join("")}
      </div>
    `;
  }

  window.SCONT_DOC_UPLOADER = {
    mount(instanceId, ctx) {
      ensureUploaderInstance(instanceId, ctx);
      return renderUploaderHtml(instanceId);
    },
    getInstance(instanceId) {
      return uploaderInstances[instanceId] || null;
    },
    reset(instanceId) {
      if (uploaderInstances[instanceId]) {
        uploaderInstances[instanceId].items = [];
        uploaderInstances[instanceId].error = "";
        uploaderInstances[instanceId].busy = false;
        rerenderUploader(instanceId);
      }
    },
    async handleFiles(instanceId, fileList) {
      const inst = uploaderInstances[instanceId];
      if (!inst || !fileList || !fileList.length) return;
      inst.error = "";
      const files = Array.from(fileList);
      for (const file of files) {
        if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
          inst.error = `Arquivo rejeitado (${file.name}): apenas documentos .pdf são permitidos.`;
          continue;
        }
        if (file.size <= 0) {
          inst.error = `Arquivo vazio (${file.name}).`;
          continue;
        }
        if (file.size > MAX_PDF_BYTES) {
          inst.error = `Arquivo excede o limite de 15 MB (${file.name}: ${formatBytesMB(file.size)}).`;
          continue;
        }
        try {
          const info = await quickClientPdfInspect(file, inst);
          const temContexto = hasValidContextForPdfCheck(inst);
          const entry = {
            uid: `f_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            file,
            storagePath: "",
            nome: info.nome,
            assunto: info.assunto,
            data: info.data,
            sigilo: info.sigilo,
            conferencia: info.conferencia,
            tipo: info.tipo,
            assinado: "N",
            divergencias: temContexto ? (info.divergencias || []) : [],
            alertas: [],
            ignorarDivergencia: false,
            validating: false,
            stationValidated: false,
            waitingPag: !temContexto,
            validatedForPag: "",
            userEditedNome: false,
            userEditedAssunto: false,
            userEditedData: false,
          };
          if (inst.mode === "single") inst.items = [entry];
          else inst.items.push(entry);
          rerenderUploader(instanceId);
          // Só confere na estação quando já existe número do PAG válido (nunca aprova sem PAG!)
          if (cs.authorized && temContexto) {
            this.validateOnStation(instanceId, entry.uid).catch(() => {});
          }
        } catch (err) {
          inst.error = String(err.message || err);
        }
      }
      rerenderUploader(instanceId);
    },
    revalidateAllForPag(instanceId, formattedPag) {
      const inst = uploaderInstances[instanceId];
      if (!inst) return;
      const pagClean = String(formattedPag || "").trim();
      const pagValido = smartNormalizePag(pagClean).valid;
      inst.pag = pagClean;
      inst.items.forEach((it) => {
        if (!pagValido) {
          it.waitingPag = true;
          it.stationValidated = false;
          it.validatedForPag = "";
          it.divergencias = [];
          return;
        }
        if (it.validatedForPag === pagClean && it.stationValidated) return;
        it.waitingPag = false;
        it.stationValidated = false;
        it.divergencias = [];
        it.ignorarDivergencia = false;
        it.validatedForPag = pagClean;
        if (cs.authorized) {
          this.validateOnStation(instanceId, it.uid).catch(() => {});
        }
      });
      rerenderUploader(instanceId);
    },
    removeItem(instanceId, itemUid) {
      const inst = uploaderInstances[instanceId];
      if (!inst) return;
      inst.items = inst.items.filter((x) => x.uid !== itemUid);
      rerenderUploader(instanceId);
    },
    setItemField(instanceId, itemUid, field, val, markEdited = false) {
      const inst = uploaderInstances[instanceId];
      if (!inst) return;
      const it = inst.items.find((x) => x.uid === itemUid);
      if (!it) return;
      if (field === "assinado" && val === "S" && !isOwnerSignatureAllowed()) {
        it.assinado = "N";
        toast("Assinatura bloqueada: apenas o titular da sessão no iMac pode assinar.");
        rerenderUploader(instanceId);
        return;
      }
      it[field] = val;
      if (markEdited) {
        if (field === "nome") it.userEditedNome = true;
        if (field === "assunto") it.userEditedAssunto = true;
        if (field === "data") it.userEditedData = true;
      }
    },
    async validateOnStation(instanceId, itemUid) {
      const inst = uploaderInstances[instanceId];
      if (!inst || !cs.authorized) return;
      const it = inst.items.find((x) => x.uid === itemUid);
      if (!it || it.validating) return;
      it.validating = true;
      rerenderUploader(instanceId);
      try {
        if (!it.storagePath) {
          it.storagePath = await uploadFileToCockpitBucket(it.file);
        }
        const job = await enqueueJob(
          "siloms",
          "validate_pdf",
          "read_only",
          {
            storage_path: it.storagePath,
            filename: it.file.name,
            doc_id: inst.docId || undefined,
            pag: inst.pag || undefined,
            nes: inst.nes || [],
            contrato: inst.contrato || undefined,
          },
          { background: true, silentToast: true }
        );
        if (job && job.id) {
          validateJobMap[job.id] = { instanceId, itemUid };
        } else {
          it.validating = false;
        }
      } catch (err) {
        it.validating = false;
        inst.error = String(err.message || err);
      }
      rerenderUploader(instanceId);
    },
    async submitSingleUpload(instanceId, itemUid) {
      const inst = uploaderInstances[instanceId];
      if (!inst || !cs.authorized || inst.busy) return;
      const it = inst.items.find((x) => x.uid === itemUid);
      if (!it) return;
      if (it.divergencias.length && !it.ignorarDivergencia) {
        toast("Revise o alerta vermelho de divergência ou marque a ciência antes de prosseguir.");
        return;
      }
      inst.busy = true;
      inst.error = "";
      rerenderUploader(instanceId);
      try {
        if (!it.storagePath) {
          it.storagePath = await uploadFileToCockpitBucket(it.file);
        }
        const canSign = isOwnerSignatureAllowed();
        const assinadoFinal = canSign && it.assinado === "S" ? "S" : "N";
        const profEmail = host().state?.session?.user?.email || "";
        await enqueueJob(
          "siloms",
          "upload",
          "dry_run",
          {
            doc_id: inst.docId,
            storage_path: it.storagePath,
            filename: it.file.name,
            nome: (it.nome || it.file.name).trim(),
            sigilo: it.sigilo || "OSTENSIVO",
            conferencia: it.conferencia || "ORIGINAL",
            data: (it.data || todayBR()).trim(),
            tipo: String(it.tipo || "0"),
            assunto: (it.assunto || it.nome || it.file.name).trim(),
            assinado: assinadoFinal,
            usuario_solicitante: profEmail,
            pag: inst.pag || undefined,
            nes: inst.nes || [],
            contrato: inst.contrato || undefined,
            ignorar_divergencia: !!it.ignorarDivergencia,
            headless: cs.form.headless,
          },
          {
            toastTitle: `Prévia de envio preparada · Doc ${inst.docId}`,
            toastDetail: "Confirme na Cabine assim que a conferência concluir.",
          }
        );
      } catch (err) {
        inst.error = String(err.message || err);
      } finally {
        inst.busy = false;
        rerenderUploader(instanceId);
      }
    },
    async prepareMultiFilesForStorage(instanceId) {
      const inst = uploaderInstances[instanceId];
      if (!inst) return [];
      const canSign = isOwnerSignatureAllowed();
      const out = [];
      for (const it of inst.items) {
        if (it.divergencias.length && !it.ignorarDivergencia) {
          throw new Error(`O PDF "${it.file.name}" possui divergência documental não confirmada.`);
        }
        if (!it.storagePath) {
          it.storagePath = await uploadFileToCockpitBucket(it.file);
        }
        out.push({
          storage_path: it.storagePath,
          filename: it.file.name,
          nome: (it.nome || it.file.name).trim(),
          sigilo: it.sigilo || "OSTENSIVO",
          conferencia: it.conferencia || "ORIGINAL",
          data: (it.data || todayBR()).trim(),
          tipo: String(it.tipo || "0"),
          assunto: (it.assunto || it.nome || it.file.name).trim(),
          assinado: canSign && it.assinado === "S" ? "S" : "N",
          nes: inst.nes || [],
          contrato: inst.contrato || undefined,
        });
      }
      return out;
    },
  };

  // ============================================================================
  // MISSÃO 10B.3 — PAINEL DE ANEXOS NO HUB (Cache SQL instantâneo, Baixar 1/Todos, Drag & Drop)
  // ============================================================================
  const docsPanelState = {};
  const downloadJobToDoc = {};
  const docsSqlState = { loaded: false, loading: false, byDoc: {}, flowByDoc: {} };
  const autoListRequested = new Set();
  const dragDocState = { docId: "", fromIdx: -1 };

  async function loadSubprocessDocsIndex(force = false) {
    if (!sb() || docsSqlState.loading) return;
    if (docsSqlState.loaded && !force) return;
    docsSqlState.loading = true;
    try {
      const { data, error } = await sb()
        .from("siloms_subprocess_docs")
        .select("doc_id, documentos, fluxo_resumo, updated_at")
        .order("updated_at", { ascending: false })
        .limit(400);
      if (!error && Array.isArray(data)) {
        let anyFlow = false;
        data.forEach((row) => {
          const did = String(row.doc_id || "").trim();
          if (!did) return;
          if (row.fluxo_resumo && typeof row.fluxo_resumo === "object") {
            docsSqlState.flowByDoc[did] = row.fluxo_resumo;
            anyFlow = true;
          }
          if (Array.isArray(row.documentos)) {
            docsSqlState.byDoc[did] = row.documentos;
            if (docsPanelState[did] && !docsPanelState[did].orderDirty) {
              docsPanelState[did].docs = row.documentos.map((d, i) => ({
                seq: d.seq || String(i + 1).padStart(4, "0"),
                documento: d.documento || d.nome || `Documento ${i + 1}`,
                assunto: d.assunto || "",
                inserido_em: d.inserido_em || "",
                inserido_por: d.inserido_por || "",
                nuxeo_href: d.nuxeo_href || "",
                nuxeo_id: d.nuxeo_id || "",
              }));
              docsPanelState[did].loadingList = false;
              rerenderDocsPanel(did);
            }
          }
        });
        docsSqlState.loaded = true;
        if (anyFlow) {
          if (typeof host().updateKanbanColumnsDOM === "function") host().updateKanbanColumnsDOM();
          if (host().ui?.detailDoc && typeof host().renderDetailSheet === "function") host().renderDetailSheet();
        }
      }
    } catch { /* tabela opcional */ } finally {
      docsSqlState.loading = false;
    }
  }

  function handleListDocsCompleted(docId, docs, fluxoResumo = null) {
    const did = String(docId || "").trim();
    if (!did) return;
    if (fluxoResumo && typeof fluxoResumo === "object") {
      docsSqlState.flowByDoc[did] = fluxoResumo;
      if (typeof host().updateKanbanColumnsDOM === "function") host().updateKanbanColumnsDOM();
      if (host().ui?.detailDoc === did && typeof host().renderDetailSheet === "function") host().renderDetailSheet();
    }
    if (!Array.isArray(docs)) return;
    docsSqlState.byDoc[did] = docs;
    if (docsPanelState[did]) {
      docsPanelState[did].loadingList = false;
      if (!docsPanelState[did].orderDirty) {
        docsPanelState[did].docs = docs.map((d, idx) => ({
          seq: d.seq || String(idx + 1).padStart(4, "0"),
          documento: d.documento || d.nome || `Documento ${idx + 1}`,
          assunto: d.assunto || "",
          inserido_em: d.inserido_em || "",
          inserido_por: d.inserido_por || "",
          nuxeo_href: d.nuxeo_href || "",
          nuxeo_id: d.nuxeo_id || "",
        }));
      }
      rerenderDocsPanel(did);
    }
  }

  async function fetchDocListFromSqlOrStation(docId) {
    const did = String(docId || "").trim();
    if (!did) return;
    if (sb()) {
      try {
        const { data, error } = await sb()
          .from("siloms_subprocess_docs")
          .select("documentos")
          .eq("doc_id", did)
          .limit(1);
        if (!error && data && data[0] && Array.isArray(data[0].documentos)) {
          handleListDocsCompleted(did, data[0].documentos);
          return;
        }
      } catch {}
    }
    if (!cs.authorized || autoListRequested.has(did)) return;
    autoListRequested.add(did);
    if (docsPanelState[did]) {
      docsPanelState[did].loadingList = true;
      rerenderDocsPanel(did);
    }
    await enqueueJob(
      "siloms",
      "list_docs",
      "read_only",
      { doc_id: did, headless: cs.form.headless },
      { background: true, silentToast: true }
    );
  }

  function extractNesFromProcess(p) {
    const txt = `${p?.nome || ""} ${p?.despachoTexto || ""}`;
    return Array.from(new Set((txt.match(/\b20\d{2}NE\d{4,6}\b/gi) || []).map((x) => x.toUpperCase())));
  }

  function findKnownDocsFromJobs(docId) {
    const idStr = String(docId || "");
    if (!idStr) return [];
    if (Array.isArray(docsSqlState.byDoc[idStr]) && docsSqlState.byDoc[idStr].length) {
      return docsSqlState.byDoc[idStr].map((d, idx) => ({
        seq: d.seq || String(idx + 1).padStart(4, "0"),
        documento: d.documento || d.nome || `Documento ${idx + 1}`,
        assunto: d.assunto || "",
        inserido_em: d.inserido_em || "",
        inserido_por: d.inserido_por || "",
        nuxeo_href: d.nuxeo_href || "",
        nuxeo_id: d.nuxeo_id || "",
      }));
    }
    for (const j of (cs.jobs || [])) {
      const pools = [
        ...(Array.isArray(j.preview_items) ? j.preview_items : []),
        ...(Array.isArray(j.preview_summary?.pendencias_acao) ? j.preview_summary.pendencias_acao : []),
        ...(Array.isArray(j.preview_summary?.alertas) ? j.preview_summary.alertas : []),
      ];
      for (const rec of pools) {
        if (!rec || String(rec.doc_id || rec.nr_documento || "") !== idStr) continue;
        if (Array.isArray(rec.documentos) && rec.documentos.length) {
          return rec.documentos.map((d, idx) => ({
            seq: d.seq || String(idx + 1).padStart(4, "0"),
            documento: d.documento || d.nome || `Documento ${idx + 1}`,
            assunto: d.assunto || "",
            inserido_em: d.inserido_em || "",
            inserido_por: d.inserido_por || "",
            nuxeo_href: d.nuxeo_href || "",
            nuxeo_id: d.nuxeo_id || "",
          }));
        }
        if (Array.isArray(rec.documentos_nomes) && rec.documentos_nomes.length) {
          return rec.documentos_nomes.map((nm, idx) => ({
            seq: String(idx + 1).padStart(4, "0"),
            documento: String(nm),
            assunto: "",
            inserido_em: "",
            inserido_por: "",
            nuxeo_href: "",
            nuxeo_id: "",
          }));
        }
      }
    }
    return [];
  }

  function ensureDocsPanelState(p) {
    const docId = String(p?.doc || p?.doc_id || "");
    const baseDocs = (Array.isArray(p?.documentos) && p.documentos.length)
      ? p.documentos.map((d, idx) => (typeof d === "string"
        ? { seq: String(idx + 1).padStart(4, "0"), documento: d, assunto: "", nuxeo_href: "", nuxeo_id: "" }
        : {
            seq: d.seq || String(idx + 1).padStart(4, "0"),
            documento: d.documento || d.nome || `Documento ${idx + 1}`,
            assunto: d.assunto || "",
            inserido_em: d.inserido_em || "",
            inserido_por: d.inserido_por || "",
            nuxeo_href: d.nuxeo_href || d.href || "",
            nuxeo_id: d.nuxeo_id || "",
          }))
      : findKnownDocsFromJobs(docId);

    if (!docsPanelState[docId]) {
      docsPanelState[docId] = {
        proc: p,
        docs: baseDocs,
        orderDirty: false,
        showUploader: false,
        downloadingKey: "",
        downloadingAll: false,
        loadingList: false,
        readyDownload: null,
      };
      if (!baseDocs.length) {
        setTimeout(() => fetchDocListFromSqlOrStation(docId), 0);
      }
    } else {
      docsPanelState[docId].proc = p;
      if (!docsPanelState[docId].orderDirty && !docsPanelState[docId].docs.length && baseDocs.length) {
        docsPanelState[docId].docs = baseDocs;
      }
    }
    return docsPanelState[docId];
  }

  function rerenderDocsPanel(docId) {
    const el = document.getElementById(`hub-docs-panel-${docId}`);
    const st = docsPanelState[String(docId)];
    if (el && st) el.outerHTML = renderDocsPanelHtml(st.proc);
  }

  function handleDownloadCompleted(job, url) {
    const docId = downloadJobToDoc[job.id] || String(job.params?.doc_id || "");
    delete downloadJobToDoc[job.id];
    const isZip = job.action === "download_all";
    const filename = job.preview_summary?.filename || job.result_summary?.filename || (isZip ? `Anexos_${docId}.zip` : `doc_${docId}.pdf`);
    if (docsPanelState[docId]) {
      docsPanelState[docId].downloadingKey = "";
      docsPanelState[docId].downloadingAll = false;
      docsPanelState[docId].readyDownload = { url, filename, isZip, at: Date.now() };
      rerenderDocsPanel(docId);
    }
    try { window.open(url, "_blank", "noopener,noreferrer"); } catch {}
    pushToast({
      group: `dl_ready_${docId}`,
      level: "ok",
      title: isZip ? `Pacote pronto: ${filename}` : `PDF pronto: ${filename}`,
      detail: "Acesso seguro válido por 5 minutos.",
      actionLabel: isZip ? "Baixar pacote" : "Abrir PDF",
      onAction: () => window.open(url, "_blank", "noopener,noreferrer"),
      ttl: 12000,
    });
  }

  function handleMutationCompleted(job) {
    const docId = String(job.params?.doc_id || "");
    const st = docsPanelState[docId];
    if (!st) return;
    if (job.action === "upload") {
      const res = job.result_summary || {};
      const item = (job.result_items && job.result_items[0]) || {};
      const novo = {
        seq: res.seq || item.seq || String(st.docs.length + 1).padStart(4, "0"),
        documento: item.documento || res.metadados_finais?.nome || job.params?.nome || "Novo anexo",
        assunto: res.metadados_finais?.assunto || job.params?.assunto || "",
        inserido_em: todayBR(),
        inserido_por: res.usuario_sessao_siloms || "",
        nuxeo_href: res.nuxeo_href || item.nuxeo_href || "",
        nuxeo_id: res.nuxeo_id || item.nuxeo_id || "",
      };
      if (!st.docs.some((d) => novo.nuxeo_id && d.nuxeo_id === novo.nuxeo_id)) {
        st.docs.push(novo);
      }
      window.SCONT_DOC_UPLOADER?.reset(`hub-doc-${docId}`);
      rerenderDocsPanel(docId);
    } else if (job.action === "delete_doc") {
      const seqDel = String(job.params?.seq || "");
      const nidDel = String(job.params?.nuxeo_id || "");
      st.docs = st.docs.filter((d) => !((nidDel && d.nuxeo_id === nidDel) || (seqDel && d.seq === seqDel)));
      rerenderDocsPanel(docId);
    } else if (job.action === "reorder_docs") {
      st.orderDirty = false;
      rerenderDocsPanel(docId);
    }
  }

  function renderDocsPanelHtml(p) {
    const docId = String(p?.doc || p?.doc_id || "");
    if (!docId) return "";
    const st = ensureDocsPanelState(p);
    const readOnly = !isSubprocessoNaMinhaCaixa(p);
    const nes = extractNesFromProcess(p);
    const uploaderHtml = st.showUploader && !readOnly
      ? window.SCONT_DOC_UPLOADER.mount(`hub-doc-${docId}`, {
          mode: "single",
          docId,
          pag: p.pag || "",
          nes,
          contrato: "",
        })
      : "";

    return `
      <div class="sheet-card hub-docs-card" id="hub-docs-panel-${esc(docId)}">
        <div class="sheet-section-label">
          <span>Anexos do Subprocesso (${st.docs.length})</span>
          <div class="hub-docs-head-actions">
            ${cs.authorized && st.docs.length > 1 ? `
              <button type="button" class="mini-copy-link" ${st.downloadingAll ? "disabled" : ""} onclick="window.SCONT_DOCS_PANEL.downloadAll('${esc(docId)}')">
                ${st.downloadingAll ? "Empacotando…" : "Baixar todos (.zip)"}
              </button>` : ""}
            ${cs.authorized ? `
              <button type="button" class="mini-copy-link" ${st.loadingList ? "disabled" : ""} onclick="window.SCONT_DOCS_PANEL.refreshList('${esc(docId)}')" title="Sincronizar lista de documentos do SILOMS">
                ${st.loadingList ? "Lendo…" : "Atualizar"}
              </button>` : ""}
            ${readOnly ? "" : `
            <button type="button" class="mini-copy-link" onclick="window.SCONT_DOCS_PANEL.toggleUploader('${esc(docId)}')">
              ${st.showUploader ? "Ocultar envio" : "+ Anexar PDF"}
            </button>`}
          </div>
        </div>

        ${st.readyDownload ? `
          <div class="hub-docs-dl-ready">
            <span><strong>${esc(st.readyDownload.filename)}</strong> pronto (disponível por 5 min)</span>
            <a class="ck-btn primary" style="height:26px;font-size:11.5px;text-decoration:none;" href="${esc(st.readyDownload.url)}" target="_blank" rel="noopener noreferrer">${st.readyDownload.isZip ? "Baixar pacote ↗" : "Abrir PDF ↗"}</a>
          </div>` : ""}

        ${st.docs.length ? `
          ${cs.authorized && st.docs.length > 1 ? `<div class="hub-docs-hint">Arraste e solte para reordenar os anexos no SILOMS.</div>` : ""}
          <div class="hub-docs-list">
            ${st.docs.map((d, i) => {
              const dlKey = `${d.seq}:${d.nuxeo_id || d.documento}`;
              const isDl = st.downloadingKey === dlKey;
              const canDrag = !readOnly && cs.authorized && st.docs.length > 1;
              return `
                <div class="hub-doc-row ${canDrag ? "draggable" : ""}"
                     ${canDrag ? `draggable="true"
                     ondragstart="window.SCONT_DOCS_PANEL.onDragStart(event,'${esc(docId)}',${i})"
                     ondragover="window.SCONT_DOCS_PANEL.onDragOver(event)"
                     ondragleave="window.SCONT_DOCS_PANEL.onDragLeave(event)"
                     ondrop="window.SCONT_DOCS_PANEL.onDrop(event,'${esc(docId)}',${i})"
                     ondragend="window.SCONT_DOCS_PANEL.onDragEnd(event)"` : ""}>
                  <div class="hub-doc-lead">
                    ${canDrag ? `<span class="hub-doc-grip" title="Arrastar para reordenar" aria-hidden="true">⋮⋮</span>` : ""}
                    <span class="hub-doc-idx tabular">${i + 1}</span>
                    <div class="hub-doc-info">
                      <div class="hub-doc-title" title="${esc(d.documento)}">${esc(d.documento)}</div>
                      <div class="hub-doc-sub">${esc([d.assunto, d.inserido_em, d.inserido_por].filter(Boolean).join(" · ") || `Seq ${d.seq}`)}</div>
                    </div>
                  </div>
                  <div class="hub-doc-actions">
                    <button type="button" class="hub-doc-icon-btn dl" ${isDl || !cs.authorized ? "disabled" : ""} title="Baixar PDF direto do SILOMS" onclick="window.SCONT_DOCS_PANEL.downloadDoc('${esc(docId)}', ${i})">
                      ${isDl ? "…" : "↓ PDF"}
                    </button>
                    ${canDrag ? `
                      <button type="button" class="hub-doc-icon-btn mob-only" ${i === 0 ? "disabled" : ""} title="Mover para cima" aria-label="Mover para cima" onclick="window.SCONT_DOCS_PANEL.moveDoc('${esc(docId)}', ${i}, -1)">↑</button>
                      <button type="button" class="hub-doc-icon-btn mob-only" ${i === st.docs.length - 1 ? "disabled" : ""} title="Mover para baixo" aria-label="Mover para baixo" onclick="window.SCONT_DOCS_PANEL.moveDoc('${esc(docId)}', ${i}, 1)">↓</button>
                    ` : ""}
                    ${cs.authorized && !readOnly ? `
                      <button type="button" class="hub-doc-icon-btn del" title="Excluir documento no SILOMS" aria-label="Excluir documento" onclick="window.SCONT_DOCS_PANEL.deleteDoc('${esc(docId)}', ${i})">×</button>
                    ` : ""}
                  </div>
                </div>`;
            }).join("")}
          </div>
          ${st.orderDirty && !readOnly ? `
            <div class="hub-docs-order-bar">
              <span>Ordem alterada — pronta para aplicar no SILOMS.</span>
              <div style="display:flex;gap:6px;">
                <button type="button" class="ck-btn quiet" style="height:26px;font-size:11.5px;" onclick="window.SCONT_DOCS_PANEL.cancelOrder('${esc(docId)}')">Desfazer</button>
                <button type="button" class="ck-btn primary" style="height:26px;font-size:11.5px;" onclick="window.SCONT_DOCS_PANEL.saveOrder('${esc(docId)}')">Salvar ordem no SILOMS</button>
              </div>
            </div>` : ""}
        ` : `
          <div style="font-size:12px;color:var(--text-meta);line-height:1.42;">
            ${st.loadingList
              ? "Carregando os documentos deste processo no SILOMS (ficará salvo para abertura instantânea)…"
              : `Ainda não há documentos listados para este processo. Clique em Atualizar para buscar no SILOMS${readOnly ? "" : " ou anexe um PDF"}.`}
          </div>
        `}

        ${st.showUploader && !readOnly ? `<div style="margin-top:4px;">${uploaderHtml}</div>` : ""}
      </div>
    `;
  }

  window.SCONT_DOCS_PANEL = {
    renderCard: renderDocsPanelHtml,
    toggleUploader(docId) {
      const st = docsPanelState[String(docId)];
      if (!st) return;
      if (st.proc && !isSubprocessoNaMinhaCaixa(st.proc)) return toast("Somente leitura: o processo não está na sua caixa no SILOMS.");
      st.showUploader = !st.showUploader;
      rerenderDocsPanel(docId);
    },
    async refreshList(docId) {
      const did = String(docId);
      if (!cs.authorized) return;
      if (docsPanelState[did]) {
        docsPanelState[did].loadingList = true;
        rerenderDocsPanel(did);
      }
      await enqueueJob(
        "siloms",
        "list_docs",
        "read_only",
        { doc_id: did, headless: cs.form.headless },
        { background: true, toastTitle: `Lendo anexos · Doc ${did}`, toastDetail: "A lista aparecerá aqui assim que terminar." }
      );
    },
    async downloadDoc(docId, idx) {
      const st = docsPanelState[String(docId)];
      if (!st || !cs.authorized) return toast("Baixar diretamente requer a estação autorizada conectada.");
      const d = st.docs[idx];
      if (!d) return;
      st.downloadingKey = `${d.seq}:${d.nuxeo_id || d.documento}`;
      rerenderDocsPanel(docId);
      const job = await enqueueJob(
        "siloms",
        "download",
        "read_only",
        {
          doc_id: String(docId),
          nuxeo_href: d.nuxeo_href || undefined,
          nuxeo_id: d.nuxeo_id || undefined,
          seq: d.seq || undefined,
          doc_nome: d.documento || undefined,
          headless: cs.form.headless,
        },
        {
          background: true,
          toastTitle: `Baixando ${d.documento}…`,
          toastDetail: "Arquivo autenticado (acesso válido por 5 min).",
        }
      );
      if (job && job.id) {
        downloadJobToDoc[job.id] = String(docId);
      } else {
        st.downloadingKey = "";
        rerenderDocsPanel(docId);
      }
    },
    async downloadAll(docId) {
      const st = docsPanelState[String(docId)];
      if (!st || !cs.authorized || st.downloadingAll) return;
      st.downloadingAll = true;
      rerenderDocsPanel(docId);
      const job = await enqueueJob(
        "siloms",
        "download_all",
        "read_only",
        {
          doc_id: String(docId),
          docs: st.docs.map((d) => ({
            seq: d.seq,
            documento: d.documento,
            nuxeo_id: d.nuxeo_id,
            nuxeo_href: d.nuxeo_href,
          })),
          headless: cs.form.headless,
        },
        {
          background: true,
          toastTitle: `Baixando ${plural(st.docs.length, "anexo", "anexos")}…`,
          toastDetail: "Baixando anexos diretamente do SILOMS.",
        }
      );
      if (job && job.id) {
        downloadJobToDoc[job.id] = String(docId);
      } else {
        st.downloadingAll = false;
        rerenderDocsPanel(docId);
      }
    },
    onDragStart(ev, docId, idx) {
      dragDocState.docId = String(docId);
      dragDocState.fromIdx = Number(idx);
      try {
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", String(idx));
      } catch {}
      ev.currentTarget?.classList.add("dragging");
    },
    onDragOver(ev) {
      ev.preventDefault();
      try { ev.dataTransfer.dropEffect = "move"; } catch {}
      ev.currentTarget?.classList.add("drag-over");
    },
    onDragLeave(ev) {
      ev.currentTarget?.classList.remove("drag-over");
    },
    onDrop(ev, docId, toIdx) {
      ev.preventDefault();
      ev.currentTarget?.classList.remove("drag-over");
      const did = String(docId);
      const fromIdx = dragDocState.docId === did ? dragDocState.fromIdx : -1;
      dragDocState.docId = "";
      dragDocState.fromIdx = -1;
      if (fromIdx < 0 || fromIdx === toIdx) return;
      const st = docsPanelState[did];
      if (!st || fromIdx >= st.docs.length || toIdx >= st.docs.length) return;
      const [moved] = st.docs.splice(fromIdx, 1);
      st.docs.splice(toIdx, 0, moved);
      st.orderDirty = true;
      rerenderDocsPanel(did);
    },
    onDragEnd(ev) {
      ev.currentTarget?.classList.remove("dragging");
      document.querySelectorAll(".hub-doc-row.drag-over").forEach((el) => el.classList.remove("drag-over"));
    },
    moveDoc(docId, idx, delta) {
      const st = docsPanelState[String(docId)];
      if (!st) return;
      if (st.proc && !isSubprocessoNaMinhaCaixa(st.proc)) return toast("Somente leitura: o processo não está na sua caixa no SILOMS.");
      const next = idx + delta;
      if (next < 0 || next >= st.docs.length) return;
      const tmp = st.docs[idx];
      st.docs[idx] = st.docs[next];
      st.docs[next] = tmp;
      st.orderDirty = true;
      rerenderDocsPanel(docId);
    },
    cancelOrder(docId) {
      const st = docsPanelState[String(docId)];
      if (!st) return;
      delete docsPanelState[String(docId)];
      if (document.getElementById(`hub-docs-panel-${docId}`)) {
        document.getElementById(`hub-docs-panel-${docId}`).outerHTML = renderDocsPanelHtml(st.proc);
      }
    },
    async saveOrder(docId) {
      const st = docsPanelState[String(docId)];
      if (!st || !cs.authorized) return;
      if (st.proc && !isSubprocessoNaMinhaCaixa(st.proc)) return toast("Somente leitura: o processo não está na sua caixa no SILOMS.");
      const order = st.docs.map((d) => d.documento || d.seq);
      await enqueueJob(
        "siloms",
        "reorder_docs",
        "dry_run",
        { doc_id: String(docId), order, headless: cs.form.headless },
        {
          toastTitle: `Prévia de reordenação enviada · Doc ${docId}`,
          toastDetail: "Confirme na Cabine para gravar a nova ordem no SILOMS.",
        }
      );
    },
    async deleteDoc(docId, idx) {
      const st = docsPanelState[String(docId)];
      if (!st || !cs.authorized) return;
      if (st.proc && !isSubprocessoNaMinhaCaixa(st.proc)) return toast("Somente leitura: o processo não está na sua caixa no SILOMS.");
      const d = st.docs[idx];
      if (!d) return;
      const ok = window.confirm(
        `Confirma preparar a EXCLUSÃO do documento "${d.documento}" (Seq ${d.seq}) do subprocesso ${docId} no SILOMS?\n\nSerá gerada uma prévia antes da exclusão definitiva.`
      );
      if (!ok) return;
      await enqueueJob(
        "siloms",
        "delete_doc",
        "dry_run",
        {
          doc_id: String(docId),
          seq: d.seq || undefined,
          nuxeo_id: d.nuxeo_id || undefined,
          doc_nome: d.documento || undefined,
          headless: cs.form.headless,
        },
        {
          toastTitle: `Prévia de exclusão enviada · Doc ${docId}`,
          toastDetail: "Confirme na Cabine para concluir a exclusão no SILOMS.",
        }
      );
    },
  };

  // ============================================================================
  // CATÁLOGO DE FLUXOS DO SILOMS (CCO primeiro!) + MODAL "+ NOVO SUBPROCESSO"
  // ============================================================================
  const FLOWS_CACHE_KEY = "scont_siloms_fluxos_catalogo_v1";
  const flowsState = { loaded: false, loading: false, items: [], updatedAt: null, pickerOpen: false, query: "" };

  function sortFlowsCcoFirst(list) {
    return [...(list || [])].sort((a, b) => {
      const aCco = /\bcco\b/i.test(String(a.fluxo || "")) || /cco/i.test(String(a.fluxo || "")) ? 0 : 1;
      const bCco = /\bcco\b/i.test(String(b.fluxo || "")) || /cco/i.test(String(b.fluxo || "")) ? 0 : 1;
      if (aCco !== bCco) return aCco - bCco;
      return String(a.fluxo || "").localeCompare(String(b.fluxo || ""), "pt-BR");
    });
  }

  (function hydrateFlowsCache() {
    try {
      const raw = JSON.parse(localStorage.getItem(FLOWS_CACHE_KEY) || "null");
      if (raw && Array.isArray(raw.items)) {
        flowsState.items = sortFlowsCcoFirst(raw.items);
        flowsState.updatedAt = raw.updatedAt || null;
      }
    } catch {}
  })();

  async function loadFlowsCatalog(force = false) {
    if (!sb() || flowsState.loading) return flowsState.items;
    if (flowsState.loaded && !force) return flowsState.items;
    flowsState.loading = true;
    try {
      const { data, error } = await sb()
        .from("siloms_fluxos_catalogo")
        .select("fluxo, id_fluxo, descricao, updated_at")
        .order("fluxo", { ascending: true });
      if (!error && Array.isArray(data)) {
        flowsState.items = sortFlowsCcoFirst(data);
        flowsState.updatedAt = data.reduce((acc, row) => (!acc || (row.updated_at && row.updated_at > acc) ? row.updated_at : acc), null);
        flowsState.loaded = true;
        try { localStorage.setItem(FLOWS_CACHE_KEY, JSON.stringify({ items: flowsState.items, updatedAt: flowsState.updatedAt })); } catch {}
        if (cs.sheet?.type === "new_subprocess") renderSheet();
      }
    } catch (err) {
      console.warn("[scont-flows]", err);
    } finally {
      flowsState.loading = false;
    }
    return flowsState.items;
  }

  function getFilteredFlows(query) {
    // Fallback com os fluxos já vistos nos processos do painel se o catálogo ainda estiver vazio
    let base = flowsState.items;
    if (!base.length) {
      const seen = new Set();
      base = [];
      (host().state?.processes || []).forEach((p) => {
        const fn = String(p.fluxo || "").trim();
        if (fn && !seen.has(fn)) { seen.add(fn); base.push({ fluxo: fn, id_fluxo: "", descricao: "" }); }
      });
      base = sortFlowsCcoFirst(base);
    }
    const q = normSearchText(query);
    if (!q) return base.slice(0, 60);
    return base.filter((it) => normSearchText(`${it.fluxo} ${it.id_fluxo || ""} ${it.descricao || ""}`).includes(q)).slice(0, 60);
  }

  const SIGNER_PRESETS = ["OD", "ACI", "GC", "Fiscal", "Cmt"];
  const DEFAULT_EPAG_RESPONSAVEL = {
    codigo: "3770023927",
    guerra: "DORNAS",
    label: "1T Int Dornas",
  };
  const EPAG_MEMBER_CODES_KEY = "scont_epag_member_codes_v1";

  const epagPeopleState = {
    loaded: false,
    loading: false,
    items: [], // [{ id, label, guerra, nomeCompleto, codigo, sub, source }]
    query: "",
    remoteSearching: false,
  };

  function extractWarName(label) {
    const clean = String(label || "").trim();
    if (!clean) return "";
    const parts = clean.split(/\s+/).filter(Boolean);
    return (parts[parts.length - 1] || clean).toUpperCase();
  }

  function loadSavedEpagCodes() {
    try {
      const raw = JSON.parse(localStorage.getItem(EPAG_MEMBER_CODES_KEY) || "{}");
      return raw && typeof raw === "object" ? raw : {};
    } catch {
      return {};
    }
  }

  function saveEpagCodeForMember(memberId, code) {
    const clean = String(code || "").replace(/\D+/g, "").trim();
    if (!memberId || !clean) return;
    try {
      const map = loadSavedEpagCodes();
      map[memberId] = clean;
      localStorage.setItem(EPAG_MEMBER_CODES_KEY, JSON.stringify(map));
    } catch {}
  }

  function buildEpagTeamShortcuts() {
    const saved = loadSavedEpagCodes();
    const team = Array.isArray(host().state?.team) ? host().state.team : [];
    const opts = [
      {
        id: "default_dornas",
        label: DEFAULT_EPAG_RESPONSAVEL.label,
        guerra: DEFAULT_EPAG_RESPONSAVEL.guerra,
        nomeCompleto: "1T Int Walace de Oliveira Dornas",
        codigo: DEFAULT_EPAG_RESPONSAVEL.codigo,
        sub: "Padrão · Chefe da Subseção de Contratos",
        isDefault: true,
        isTeam: true,
      },
    ];
    const seen = new Set(["dornas"]);
    const addTeamMember = (m) => {
      const rawName = String(m.name || m.shortName || "").trim();
      if (!rawName) return;
      const nameNorm = normSearchText(rawName);
      if (/\bdornas\b/.test(nameNorm)) return;
      const guerra = extractWarName(rawName);
      const gKey = normSearchText(guerra);
      if (seen.has(gKey)) return;
      seen.add(gKey);
      const savedCode = String(m.codigoPessoaSiloms || m.codigo_pessoa_siloms || saved[m.id] || "").replace(/\D+/g, "");
      opts.push({
        id: m.id || `team_${gKey}`,
        label: rawName,
        guerra,
        nomeCompleto: rawName,
        codigo: savedCode,
        sub: m.role === "gestor" ? "Gestão da Subseção" : "Equipe da Subseção de Contratos",
        isDefault: false,
        isTeam: true,
      });
    };
    team.forEach(addTeamMember);
    // Garante atalhos rápidos da Sgt Pompeo (feminino) e do Sgt Aguiar (masculino) mesmo antes do carregamento completo da equipe
    [
      { id: "shortcut_pompeo", name: "Sgt Pompeo", role: "efetivo", gender: "f" },
      { id: "shortcut_aguiar", name: "Sgt Aguiar", role: "efetivo", gender: "m" },
    ].forEach(addTeamMember);
    return opts;
  }

  function resolveFriendlyResponsavelLabel(codigoOrValue, nomeHint = "") {
    const hint = String(nomeHint || "").trim();
    if (hint && !/^\d+$/.test(hint) && !/^outro respons/i.test(hint)) return hint;
    const raw = String(codigoOrValue || "").trim();
    const digits = raw.replace(/\D+/g, "");
    if (!raw || digits === DEFAULT_EPAG_RESPONSAVEL.codigo) return DEFAULT_EPAG_RESPONSAVEL.label;
    const pool = [...buildEpagTeamShortcuts(), ...(epagPeopleState.items || [])];
    const byCode = digits ? pool.find((p) => p.codigo && p.codigo === digits) : null;
    if (byCode) return byCode.label;
    const byName = pool.find((p) => normSearchText(p.guerra) === normSearchText(raw) || normSearchText(p.label) === normSearchText(raw));
    if (byName) return byName.label;
    return /^\d+$/.test(raw) ? "Responsável selecionado no SILOMS" : raw;
  }

  async function loadEpagPeopleCache(force = false) {
    if (!sb() || epagPeopleState.loading || (epagPeopleState.loaded && !force)) return;
    epagPeopleState.loading = true;
    try {
      const collected = [];
      const seenKeys = new Set();
      const pushPerson = (p) => {
        const label = String(p.label || p.nome_exibicao || p.nome_completo || p.nome || "").trim();
        const guerra = String(p.guerra || p.nome_guerra || extractWarName(label)).trim().toUpperCase();
        const codigo = String(p.codigo || p.codigo_pessoa || p.cd_pessoa || "").replace(/\D+/g, "");
        if (!label && !guerra) return;
        const key = codigo || normSearchText(label || guerra);
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        collected.push({
          id: p.id || `siloms_${key}`,
          label: label || guerra,
          guerra,
          nomeCompleto: String(p.nome_completo || p.nome || label || "").trim(),
          codigo,
          sub: String(p.sub || p.om || p.unidade || p.posto_grad || "Cadastro SILOMS").trim(),
          source: p.source || "siloms_people",
        });
      };

      // 1) Consulta tabela dedicada siloms_people (populada pelo backend 6A)
      try {
        const { data, error } = await sb()
          .from("siloms_people")
          .select("*")
          .order("updated_at", { ascending: false })
          .limit(500);
        if (!error && Array.isArray(data)) {
          data.forEach((r) => {
            const posto = String(r.posto_grad || r.posto || "").trim();
            const guerra = String(r.nome_guerra || r.guerra || "").trim();
            const completo = String(r.nome_completo || r.nome || "").trim();
            const label = [posto, guerra].filter(Boolean).join(" ") || completo;
            pushPerson({
              id: r.id || r.codigo_pessoa || r.cd_pessoa,
              label,
              guerra: guerra || extractWarName(label),
              nome_completo: completo,
              codigo: r.codigo_pessoa || r.cd_pessoa || r.codigo || "",
              sub: [r.sg_unidade || r.om || r.unidade || "BASM", completo && completo !== label ? completo : ""].filter(Boolean).join(" · "),
              source: "siloms_people",
            });
          });
        }
      } catch {}

      // 2) Complementa com militares conhecidos da aba Contratos (comissões de fiscalização AQS08014W)
      try {
        const comByCtt = window.SCONT_SILOMS_HUB?.getComissoes?.() || {};
        Object.values(comByCtt).forEach((rows) => {
          if (!Array.isArray(rows)) return;
          rows.forEach((mb) => {
            if (mb && mb.ativo === false) return;
            const nm = String(mb.nome || mb.guerra || "").trim();
            if (!nm) return;
            pushPerson({
              label: nm,
              guerra: extractWarName(mb.nome_guerra || mb.guerra || nm),
              nome_completo: nm,
              codigo: mb.cd_comissao_pessoa || mb.codigo_pessoa || "",
              sub: mb.tipo_funcao ? `${mb.tipo_funcao} · BASM` : "Comissão de Fiscalização",
              source: "comissao_siloms",
            });
          });
        });
        const hubContratos = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
        if (Array.isArray(hubContratos)) {
          hubContratos.forEach((c) => {
            const m = c?.meta_gestao || {};
            const silomsMembros = Array.isArray(m.comissao_siloms?.integrantes_ativos)
              ? m.comissao_siloms.integrantes_ativos
              : (Array.isArray(m.comissao_siloms) ? m.comissao_siloms : []);
            const membros = [...silomsMembros, ...(Array.isArray(m.comissao_membros) ? m.comissao_membros : [])];
            membros.forEach((mb) => {
              const nm = String(mb.nome || mb.guerra || "").trim();
              if (!nm) return;
              pushPerson({
                label: String(mb.guerra || nm).trim(),
                guerra: extractWarName(mb.guerra || nm),
                nome_completo: nm,
                codigo: mb.cd_comissao_pessoa || mb.codigo_pessoa || "",
                sub: (mb.tipo_funcao || mb.papel) ? `${mb.tipo_funcao || mb.papel} · BASM` : "Comissão de Fiscalização",
                source: "comissao",
              });
            });
          });
        }
      } catch {}

      epagPeopleState.items = collected;
      epagPeopleState.loaded = true;
    } finally {
      epagPeopleState.loading = false;
      if (cs.sheet?.type === "new_subprocess" && newSubState.responsavelEpagOpen) {
        updateEpagPeopleDropdownList();
      }
    }
  }

  function getFilteredEpagPeople(query = "") {
    const shortcuts = buildEpagTeamShortcuts();
    const shortcutKeys = new Set(shortcuts.map((s) => normSearchText(s.guerra || s.label)));
    const extras = (epagPeopleState.items || []).filter((p) => !shortcutKeys.has(normSearchText(p.guerra || p.label)));
    const q = normSearchText(query);
    if (!q) {
      return { shortcuts, others: extras.slice(0, 24) };
    }
    const matchFn = (p) => normSearchText(`${p.label} ${p.guerra} ${p.nomeCompleto || ""} ${p.sub || ""}`).includes(q);
    return {
      shortcuts: shortcuts.filter(matchFn),
      others: extras.filter(matchFn).slice(0, 40),
    };
  }

  function renderEpagPeopleOptionsHtml(query = "") {
    const { shortcuts, others } = getFilteredEpagPeople(query);
    const qTrim = String(query || "").trim();
    const renderOpt = (opt) => {
      const isAct = newSubState.responsavelEpagId === opt.id
        || (opt.codigo && newSubState.responsavelEpagCodigo && opt.codigo === newSubState.responsavelEpagCodigo);
      return `
        <button type="button" class="mo-dd-opt ${isAct ? "active" : ""}" role="option" aria-selected="${isAct ? "true" : "false"}"
          data-epag-resp-id="${esc(opt.id)}"
          data-epag-resp-code="${esc(opt.codigo || "")}"
          data-epag-resp-guerra="${esc(opt.guerra || extractWarName(opt.label))}"
          data-epag-resp-label="${esc(opt.label)}">
          <span class="mo-dd-opt-body">
            <span>${esc(opt.label)}</span>
            <span class="mo-dd-opt-sub">${esc(opt.sub || "Cadastro SILOMS")}</span>
          </span>
          ${opt.isDefault ? `<span class="mo-dd-opt-cnt">Padrão</span>` : ""}
        </button>`;
    };

    const parts = [];
    if (shortcuts.length) {
      parts.push(`<div class="ck-ns-resp-group-lbl">Equipe da Subseção</div>`);
      parts.push(shortcuts.map(renderOpt).join(""));
    }
    if (others.length) {
      if (shortcuts.length) parts.push(`<div class="mo-dd-sep" role="separator"></div>`);
      parts.push(`<div class="ck-ns-resp-group-lbl">Pessoas cadastradas no SILOMS</div>`);
      parts.push(others.map(renderOpt).join(""));
    }
    if (!shortcuts.length && !others.length && !qTrim) {
      parts.push(`<div class="ck-ns-resp-empty">${epagPeopleState.loading ? "Carregando pessoas do SILOMS…" : "Digite o nome ou nome de guerra para pesquisar."}</div>`);
    }
    if (qTrim) {
      parts.push(`<div class="mo-dd-sep" role="separator"></div>`);
      parts.push(`
        <button type="button" class="mo-dd-opt" role="option" style="border-style:dashed;"
          data-epag-resp-id="name_${esc(normSearchText(qTrim))}"
          data-epag-resp-code=""
          data-epag-resp-guerra="${esc(extractWarName(qTrim))}"
          data-epag-resp-label="${esc(qTrim)}">
          <span class="mo-dd-opt-body">
            <span>Selecionar “${esc(qTrim)}”</span>
            <span class="mo-dd-opt-sub">Localizar automaticamente pelo nome no SILOMS</span>
          </span>
        </button>`);
      if (cs.authorized) {
        parts.push(`
          <button type="button" class="mo-dd-opt" id="ns-resp-epag-siloms-search" data-epag-siloms-q="${esc(qTrim)}">
            <span class="mo-dd-opt-body">
              <span>${epagPeopleState.remoteSearching ? "Consultando no SILOMS…" : `Consultar “${esc(qTrim)}” ao vivo no SILOMS`}</span>
              <span class="mo-dd-opt-sub">Atualiza o catálogo de pessoas da base</span>
            </span>
          </button>`);
      }
    }
    return parts.join("");
  }

  function updateEpagPeopleDropdownList() {
    const listEl = document.querySelector("#ns-resp-epag-list");
    if (!listEl) return;
    listEl.innerHTML = renderEpagPeopleOptionsHtml(epagPeopleState.query);
    bindEpagPeopleOptionButtons(listEl);
  }

  function bindEpagPeopleOptionButtons(scope) {
    if (!scope) return;
    scope.querySelectorAll("[data-epag-resp-id]").forEach((optBtn) => {
      optBtn.onclick = () => {
        const id = optBtn.dataset.epagRespId || "default_dornas";
        const code = String(optBtn.dataset.epagRespCode || "").replace(/\D+/g, "");
        const label = optBtn.dataset.epagRespLabel || DEFAULT_EPAG_RESPONSAVEL.label;
        const guerra = optBtn.dataset.epagRespGuerra || extractWarName(label);
        newSubState.responsavelEpagId = id;
        newSubState.responsavelEpagLabel = label;
        newSubState.responsavelEpagGuerra = guerra;
        newSubState.responsavelEpagCodigo = code;
        newSubState.responsavelEpagCustom = false;
        newSubState.responsavelEpagOpen = false;
        epagPeopleState.query = "";
        renderSheet();
      };
    });
    const remoteBtn = scope.querySelector("#ns-resp-epag-siloms-search");
    if (remoteBtn) {
      remoteBtn.onclick = async () => {
        const q = String(remoteBtn.dataset.epagSilomsQ || "").trim();
        if (!q || epagPeopleState.remoteSearching) return;
        epagPeopleState.remoteSearching = true;
        updateEpagPeopleDropdownList();
        try {
          await enqueueJob("siloms", "search_people", "read_only", { query: q, unidade: "BASM" }, {
            background: true,
            toastTitle: `Consultando “${q}” no SILOMS`,
            toastDetail: "Assim que concluído, o nome aparecerá na lista de pessoas.",
          });
        } finally {
          epagPeopleState.remoteSearching = false;
          updateEpagPeopleDropdownList();
        }
      };
    }
  }

  const newSubState = {
    pag: "",
    nome: "",
    tipo: "1",
    assunto: "",
    fluxo: "",
    unidadeEpag: "BASM",
    responsavelEpagId: "default_dornas",
    responsavelEpagCodigo: DEFAULT_EPAG_RESPONSAVEL.codigo,
    responsavelEpagGuerra: DEFAULT_EPAG_RESPONSAVEL.guerra,
    responsavelEpagLabel: DEFAULT_EPAG_RESPONSAVEL.label,
    responsavelEpagCustom: false,
    responsavelEpagOpen: false,
    assinaturas: [], // [{ role: "OD", docs: [1, 2], extra: "" }]
    busy: false,
    error: "",
  };

  function smartNormalizePag(raw) {
    const s = String(raw || "").trim();
    const digits = s.replace(/\D+/g, "");
    if (digits.length === 17) {
      return {
        formatted: `${digits.slice(0, 5)}.${digits.slice(5, 11)}/${digits.slice(11, 15)}-${digits.slice(15, 17)}`,
        valid: true,
        digitsCount: 17,
      };
    }
    return { formatted: s, valid: false, digitsCount: digits.length };
  }

  function formatDocNumbersPt(nums, extraText = "") {
    const uniq = Array.from(new Set((nums || []).map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0))).sort((a, b) => a - b);
    const parts = uniq.map((n) => `doc ${n}`);
    const extraClean = String(extraText || "").trim();
    if (extraClean) {
      extraClean.split(/[,;]+/).map((x) => x.trim()).filter(Boolean).forEach((tok) => {
        parts.push(/^\d+$/.test(tok) ? `doc ${tok}` : tok);
      });
    }
    if (!parts.length) return "";
    if (parts.length === 1) return parts[0];
    return `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
  }

  function buildAssinaturasBlock(list) {
    const linhas = [];
    (list || []).forEach((s) => {
      const role = String(s.role || "").trim();
      const docsTxt = formatDocNumbersPt(s.docs, s.extra);
      if (role && docsTxt) linhas.push(`${role}: ${docsTxt}`);
    });
    if (!linhas.length) return "";
    return `Assinaturas\n${linhas.join("\n")}`;
  }

  function applyAssinaturasToAssunto() {
    const base = String(newSubState.assunto || "").replace(/(?:\r?\n\r?\n|\r?\n|^)Assinaturas\r?\n[\s\S]*$/i, "").trimEnd();
    const bloco = buildAssinaturasBlock(newSubState.assinaturas);
    if (!bloco) {
      newSubState.assunto = base;
    } else {
      newSubState.assunto = base ? `${base}\n\n${bloco}` : bloco;
    }
  }

  function getKnownPagsForDatalist() {
    const procs = host().state?.processes || [];
    return Array.from(new Set(procs.map((p) => String(p.pag || "").trim()).filter(Boolean))).slice(0, 60);
  }

  function renderNewSubprocessSheet() {
    const pags = getKnownPagsForDatalist();
    const pagInfo = smartNormalizePag(newSubState.pag);
    const uploaderHtml = window.SCONT_DOC_UPLOADER.mount("new-subproc", {
      mode: "multi",
      docId: "NOVO_SUBPROCESSO",
      pag: pagInfo.valid ? pagInfo.formatted : newSubState.pag,
      nes: [],
      contrato: "",
    });
    const inst = window.SCONT_DOC_UPLOADER.getInstance("new-subproc");
    const docSlotsCount = Math.max(5, (inst?.items?.length || 0) + 1);
    const filteredFlows = flowsState.pickerOpen ? getFilteredFlows(flowsState.query) : [];
    const qFlow = (flowsState.query || "").trim();

    return `
      <div class="ck-modal-split">
        <div class="ck-modal-col">
          <div class="ck-ns-card">
            <div class="ck-ns-section-title">Dados do novo subprocesso (SILOMS)</div>
            <div class="ck-field">
              <div class="ck-ns-label-row">
                <label class="ck-label" for="ns-pag">Número do PAG *</label>
                ${newSubState.pag.trim() ? `<span class="ck-ns-pag-pill ${pagInfo.valid ? "ok" : "warn"}">${pagInfo.valid ? `SILOMS: ${esc(pagInfo.formatted)}` : `${pagInfo.digitsCount}/17 dígitos`}</span>` : ""}
              </div>
              <input id="ns-pag" type="text" list="ns-pag-list" class="ck-input tabular" placeholder="Cole com ou sem pontuação (ex.: 67273005891202518)" value="${esc(newSubState.pag)}" />
              <datalist id="ns-pag-list">
                ${pags.map((pg) => `<option value="${esc(pg)}"></option>`).join("")}
              </datalist>
            </div>
            <div class="ck-field">
              <label class="ck-label" for="ns-nome">Nome do subprocesso *</label>
              <input id="ns-nome" type="text" class="ck-input" maxlength="80" placeholder="Ex.: Conferência de Empenho 2026NE001510" value="${esc(newSubState.nome)}" />
            </div>
            <div class="ck-field">
              <label class="ck-label" for="ns-tipo">Tipo *</label>
              <select id="ns-tipo" class="ck-input">
                <option value="1" ${newSubState.tipo === "1" ? "selected" : ""}>1 — Documentos Iniciais</option>
                <option value="C" ${newSubState.tipo === "C" ? "selected" : ""}>C — Termo Aditivo / Apostilamento</option>
                <option value="D" ${newSubState.tipo === "D" ? "selected" : ""}>D — Assinatura de Contrato</option>
                <option value="E" ${newSubState.tipo === "E" ? "selected" : ""}>E — Garantia</option>
                <option value="F" ${newSubState.tipo === "F" ? "selected" : ""}>F — Sanção</option>
                <option value="6" ${newSubState.tipo === "6" ? "selected" : ""}>6 — Outros</option>
              </select>
            </div>

            <div class="ck-field">
              ${(() => {
                const isDefault = newSubState.responsavelEpagId === "default_dornas" || newSubState.responsavelEpagCodigo === DEFAULT_EPAG_RESPONSAVEL.codigo;
                const triggerLabel = newSubState.responsavelEpagLabel || DEFAULT_EPAG_RESPONSAVEL.label;
                return `
                  <div class="ck-ns-label-row">
                    <label class="ck-label" for="ns-resp-epag-btn">Responsável (Unidade do ePAG) *</label>
                    ${!isDefault ? `<button type="button" class="mini-copy-link" id="ns-resp-epag-reset">Restaurar padrão</button>` : `<span class="ck-ns-resp-pill">Padrão da Subseção</span>`}
                  </div>
                  <div class="mo-dd-wrap mo-dd-block" id="ns-resp-epag-dd">
                    <button type="button" class="mo-dd-trigger" id="ns-resp-epag-btn" aria-haspopup="listbox" aria-expanded="${newSubState.responsavelEpagOpen ? "true" : "false"}" title="${esc(triggerLabel)}">
                      <span class="mo-dd-trigger-main" style="min-width:0;flex-wrap:wrap;">
                        <span class="mo-dd-value" style="white-space:normal;overflow:visible;text-overflow:clip;">${esc(triggerLabel)}</span>
                        ${isDefault ? `<span class="mo-dd-badge">Padrão</span>` : ""}
                      </span>
                      <svg class="mo-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
                    </button>
                    <div class="mo-dd-menu ${newSubState.responsavelEpagOpen ? "open" : ""}" id="ns-resp-epag-menu" role="listbox" aria-label="Selecionar responsável da Unidade do ePAG">
                      <div class="ck-ns-resp-search-wrap">
                        <input id="ns-resp-epag-search" type="search" class="ck-input" placeholder="Pesquisar por nome ou nome de guerra no SILOMS…" value="${esc(epagPeopleState.query || "")}" autocomplete="off" />
                      </div>
                      <div class="ck-ns-resp-list" id="ns-resp-epag-list">
                        ${renderEpagPeopleOptionsHtml(epagPeopleState.query)}
                      </div>
                    </div>
                  </div>
                `;
              })()}
            </div>

            <div class="ck-field">
              <label class="ck-label">Assinaturas (adiciona automaticamente no Assunto)</label>
              <div class="ck-sig-presets">
                ${SIGNER_PRESETS.map((role) => {
                  const ativo = newSubState.assinaturas.some((x) => x.role === role);
                  return `<button type="button" class="ck-sig-chip ${ativo ? "active" : ""}" data-sig-toggle="${esc(role)}">${ativo ? "✓ " : "+ "}${esc(role)}</button>`;
                }).join("")}
                <button type="button" class="ck-sig-chip ghost" id="ns-sig-add-custom">+ Outra</button>
              </div>
              ${newSubState.assinaturas.length ? `
                <div class="ck-sig-rows">
                  ${newSubState.assinaturas.map((s, sIdx) => `
                    <div class="ck-sig-row">
                      <div class="ck-sig-row-head">
                        <strong>${esc(s.role)}</strong>
                        <button type="button" class="ck-sig-rm" data-sig-rm="${sIdx}" title="Remover">×</button>
                      </div>
                      <div class="ck-sig-docs">
                        ${Array.from({ length: docSlotsCount }, (_, i) => i + 1).map((n) => {
                          const on = (s.docs || []).includes(n);
                          return `<button type="button" class="ck-sig-doc-btn ${on ? "on" : ""}" data-sig-doc="${sIdx}:${n}">doc ${n}</button>`;
                        }).join("")}
                        <input type="text" class="ck-input ck-sig-extra" placeholder="outros (ex: 7, 8)" value="${esc(s.extra || "")}" data-sig-extra="${sIdx}" />
                      </div>
                    </div>`).join("")}
                </div>` : ""}
            </div>

            <div class="ck-field">
              <label class="ck-label" for="ns-assunto">Assunto *</label>
              <textarea id="ns-assunto" class="ck-textarea" style="min-height:92px;" placeholder="Descreva o objeto e a finalidade do subprocesso...">${esc(newSubState.assunto)}</textarea>
            </div>

            <div class="ck-field">
              <label class="ck-label">Fluxo a associar (opcional · CCO primeiro)</label>
              <div class="ck-prof-bar">
                <button type="button" class="ck-prof-trigger" id="ns-flow-toggle">
                  <span>${newSubState.fluxo ? "Alterar fluxo" : "+ Selecionar fluxo do SILOMS"}</span>
                </button>
                ${newSubState.fluxo ? `
                  <span class="ck-prof-selected-pill">
                    <span>${esc(newSubState.fluxo)}</span>
                    <button type="button" id="ns-flow-clear" title="Limpar fluxo">×</button>
                  </span>` : ""}
              </div>
              ${flowsState.pickerOpen ? `
                <div class="ck-prof-picker">
                  <div class="ck-prof-search-row">
                    <input type="text" class="ck-input" id="ns-flow-search" style="flex:1;" placeholder="Pesquisar fluxo (CCO aparece no topo)..." value="${esc(flowsState.query || "")}" />
                    ${cs.authorized ? `<button type="button" class="ck-btn quiet" id="ns-flow-sync" style="height:32px;font-size:11px;white-space:nowrap;">Sincronizar</button>` : ""}
                  </div>
                  <div class="ck-prof-list" id="ns-flow-list">
                    ${filteredFlows.map((fl) => {
                      const isCco = /cco/i.test(String(fl.fluxo || ""));
                      return `<button type="button" class="ck-prof-opt" data-flow-pick="${esc(fl.fluxo)}">
                        <span class="ck-prof-opt-name">${isCco ? `<span class="ck-cco-badge">CCO</span> ` : ""}${esc(fl.fluxo)}</span>
                        ${fl.descricao || fl.id_fluxo ? `<span class="ck-prof-opt-desc">${esc([fl.id_fluxo ? `Código ${fl.id_fluxo}` : "", fl.descricao].filter(Boolean).join(" · "))}</span>` : ""}
                      </button>`;
                    }).join("")}
                    ${!filteredFlows.length && !qFlow ? `<div style="font-size:11.5px;color:var(--text-meta);padding:6px 4px;">${flowsState.loading ? "Carregando fluxos..." : "Nenhum fluxo sincronizado ainda. Clique em Sincronizar ou digite o nome."}</div>` : ""}
                    ${qFlow ? `<button type="button" class="ck-prof-opt" style="border-style:dashed;" data-flow-pick="${esc(qFlow)}">
                      <span class="ck-prof-opt-name">Usar fluxo digitado: “${esc(qFlow)}”</span>
                    </button>` : ""}
                  </div>
                  <div class="ck-prof-foot">
                    <span class="tabular">${plural(flowsState.items.length, "fluxo", "fluxos")} no catálogo${flowsState.updatedAt ? ` · ${fmtDate(flowsState.updatedAt)}` : ""}</span>
                    <button type="button" class="ck-btn quiet" id="ns-flow-close" style="height:24px;font-size:11px;">Fechar</button>
                  </div>
                </div>` : ""}
            </div>
          </div>
          ${newSubState.error ? `<div class="ck-as-alert error"><div class="ck-as-alert-desc">${esc(newSubState.error)}</div></div>` : ""}
        </div>

        <div class="ck-modal-col">
          <div class="ck-ns-card">
            <div class="ck-ns-section-title">Documentos iniciais (PDF ≤ 15 MB)</div>
            <div class="ck-ns-hint">Arraste os PDFs iniciais para validar contra o PAG acima e anexar automaticamente após criar o subprocesso.</div>
            ${uploaderHtml}
          </div>
        </div>
      </div>

      <div class="ck-sheet-footer">
        <div class="ck-as-route-line">
          Envio seguro: o sistema confere os dados e os PDFs antes e pede sua confirmação para gravar no SILOMS.
        </div>
        <div class="ck-as-actions">
          <button type="button" class="ck-btn primary" id="ns-submit-btn" style="flex:1;justify-content:center;" ${newSubState.busy ? "disabled" : ""}>
            ${newSubState.busy ? "Enviando prévia…" : "Preparar criação no SILOMS"}
          </button>
          <button type="button" class="ck-btn quiet" id="ns-cancel-btn">Cancelar</button>
        </div>
      </div>
    `;
  }

  function bindNewSubprocessSheet(bodyEl) {
    const pagEl = bodyEl.querySelector("#ns-pag");
    if (pagEl) {
      pagEl.oninput = () => {
        newSubState.pag = pagEl.value;
        const info = smartNormalizePag(pagEl.value);
        const pill = bodyEl.querySelector(".ck-ns-pag-pill");
        if (pill) {
          pill.className = `ck-ns-pag-pill ${info.valid ? "ok" : "warn"}`;
          pill.textContent = info.valid ? `SILOMS: ${info.formatted}` : `${info.digitsCount}/17 dígitos`;
        }
        window.SCONT_DOC_UPLOADER.revalidateAllForPag("new-subproc", info.valid ? info.formatted : pagEl.value.trim());
      };
      pagEl.onblur = () => {
        const info = smartNormalizePag(pagEl.value);
        if (info.valid && pagEl.value !== info.formatted) {
          newSubState.pag = info.formatted;
          pagEl.value = info.formatted;
          window.SCONT_DOC_UPLOADER.revalidateAllForPag("new-subproc", info.formatted);
          renderSheet();
        }
      };
    }

    const syncField = (id, key) => {
      const el = bodyEl.querySelector(id);
      if (!el) return;
      el.oninput = () => { newSubState[key] = el.value; };
      if (el.tagName === "SELECT") el.onchange = el.oninput;
    };
    syncField("#ns-nome", "nome");
    syncField("#ns-tipo", "tipo");
    syncField("#ns-assunto", "assunto");

    // Combobox com flipping chevron e busca inteligente: Responsável (Unidade do ePAG)
    const respBtn = bodyEl.querySelector("#ns-resp-epag-btn");
    const respMenu = bodyEl.querySelector("#ns-resp-epag-menu");
    const respSearch = bodyEl.querySelector("#ns-resp-epag-search");
    if (respBtn && respMenu) {
      respBtn.onclick = (e) => {
        e.stopPropagation();
        const next = !respMenu.classList.contains("open");
        newSubState.responsavelEpagOpen = next;
        respBtn.setAttribute("aria-expanded", next ? "true" : "false");
        if (next) {
          loadEpagPeopleCache(false);
          if (window.ScontMotion && typeof window.ScontMotion.menuOpen === "function") {
            window.ScontMotion.menuOpen(respMenu, respBtn);
          } else {
            respMenu.classList.add("open");
          }
          requestAnimationFrame(() => respSearch?.focus());
        } else if (window.ScontMotion && typeof window.ScontMotion.menuClose === "function") {
          window.ScontMotion.menuClose(respMenu, respBtn);
        } else {
          respMenu.classList.remove("open");
        }
      };
    }
    bindEpagPeopleOptionButtons(bodyEl);
    if (respSearch) {
      let epagSearchTimer = null;
      respSearch.onclick = (e) => e.stopPropagation();
      respSearch.oninput = () => {
        epagPeopleState.query = respSearch.value;
        clearTimeout(epagSearchTimer);
        epagSearchTimer = setTimeout(() => {
          updateEpagPeopleDropdownList();
        }, 200);
      };
      respSearch.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          clearTimeout(epagSearchTimer);
          updateEpagPeopleDropdownList();
        }
      };
    }
    const respResetBtn = bodyEl.querySelector("#ns-resp-epag-reset");
    if (respResetBtn) {
      respResetBtn.onclick = () => {
        newSubState.responsavelEpagId = "default_dornas";
        newSubState.responsavelEpagLabel = DEFAULT_EPAG_RESPONSAVEL.label;
        newSubState.responsavelEpagGuerra = DEFAULT_EPAG_RESPONSAVEL.guerra;
        newSubState.responsavelEpagCodigo = DEFAULT_EPAG_RESPONSAVEL.codigo;
        newSubState.responsavelEpagCustom = false;
        newSubState.responsavelEpagOpen = false;
        epagPeopleState.query = "";
        renderSheet();
      };
    }

    // Assinaturas
    bodyEl.querySelectorAll("[data-sig-toggle]").forEach((btn) => {
      btn.onclick = () => {
        const role = btn.dataset.sigToggle;
        const idx = newSubState.assinaturas.findIndex((x) => x.role === role);
        if (idx >= 0) newSubState.assinaturas.splice(idx, 1);
        else newSubState.assinaturas.push({ role, docs: [1], extra: "" });
        applyAssinaturasToAssunto();
        renderSheet();
      };
    });
    const addCustomSig = bodyEl.querySelector("#ns-sig-add-custom");
    if (addCustomSig) {
      addCustomSig.onclick = () => {
        const nome = (window.prompt("Sigla/Cargo do assinante (ex.: Ordenadora, Fiscal, Chefe ACI):") || "").trim();
        if (!nome) return;
        if (!newSubState.assinaturas.some((x) => x.role.toLowerCase() === nome.toLowerCase())) {
          newSubState.assinaturas.push({ role: nome, docs: [1], extra: "" });
          applyAssinaturasToAssunto();
          renderSheet();
        }
      };
    }
    bodyEl.querySelectorAll("[data-sig-rm]").forEach((btn) => {
      btn.onclick = () => {
        newSubState.assinaturas.splice(Number(btn.dataset.sigRm), 1);
        applyAssinaturasToAssunto();
        renderSheet();
      };
    });
    bodyEl.querySelectorAll("[data-sig-doc]").forEach((btn) => {
      btn.onclick = () => {
        const [sIdx, docNum] = btn.dataset.sigDoc.split(":").map(Number);
        const row = newSubState.assinaturas[sIdx];
        if (!row) return;
        const pos = row.docs.indexOf(docNum);
        if (pos >= 0) row.docs.splice(pos, 1);
        else row.docs.push(docNum);
        applyAssinaturasToAssunto();
        renderSheet();
      };
    });
    bodyEl.querySelectorAll("[data-sig-extra]").forEach((inp) => {
      inp.oninput = () => {
        const row = newSubState.assinaturas[Number(inp.dataset.sigExtra)];
        if (!row) return;
        row.extra = inp.value;
        applyAssinaturasToAssunto();
        const assEl = bodyEl.querySelector("#ns-assunto");
        if (assEl) assEl.value = newSubState.assunto;
      };
    });

    // Picker de Fluxo (CCO primeiro)
    const fTog = bodyEl.querySelector("#ns-flow-toggle");
    if (fTog) {
      fTog.onclick = () => {
        flowsState.pickerOpen = !flowsState.pickerOpen;
        if (flowsState.pickerOpen) loadFlowsCatalog(false);
        renderSheet();
      };
    }
    const fClr = bodyEl.querySelector("#ns-flow-clear");
    if (fClr) fClr.onclick = () => { newSubState.fluxo = ""; renderSheet(); };
    const fCls = bodyEl.querySelector("#ns-flow-close");
    if (fCls) fCls.onclick = () => { flowsState.pickerOpen = false; renderSheet(); };
    const fSync = bodyEl.querySelector("#ns-flow-sync");
    if (fSync) {
      fSync.onclick = () => enqueueJob("siloms", "flows", "read_only", { headless: cs.form.headless }, {
        toastTitle: "Sincronizando fluxos do SILOMS",
        toastDetail: "O catálogo será atualizado automaticamente (CCO primeiro).",
      });
    }
    const bindFlowPickButtons = (scope) => {
      if (!scope) return;
      scope.querySelectorAll("[data-flow-pick]").forEach((btn) => {
        btn.onclick = () => {
          newSubState.fluxo = btn.dataset.flowPick;
          flowsState.pickerOpen = false;
          flowsState.query = "";
          renderSheet();
        };
      });
    };
    bindFlowPickButtons(bodyEl);
    const fSearch = bodyEl.querySelector("#ns-flow-search");
    if (fSearch) {
      let flowTimer = null;
      const applyFlowFilter = () => {
        flowsState.query = fSearch.value;
        const listEl = bodyEl.querySelector("#ns-flow-list");
        if (!listEl) return;
        const filtered = getFilteredFlows(flowsState.query);
        const qFlow = (flowsState.query || "").trim();
        listEl.innerHTML = `
          ${filtered.map((fl) => {
            const isCco = /cco/i.test(String(fl.fluxo || ""));
            return `<button type="button" class="ck-prof-opt" data-flow-pick="${esc(fl.fluxo)}">
              <span class="ck-prof-opt-name">${isCco ? `<span class="ck-cco-badge">CCO</span> ` : ""}${esc(fl.fluxo)}</span>
              ${fl.descricao || fl.id_fluxo ? `<span class="ck-prof-opt-desc">${esc([fl.id_fluxo ? `Código ${fl.id_fluxo}` : "", fl.descricao].filter(Boolean).join(" · "))}</span>` : ""}
            </button>`;
          }).join("")}
          ${!filtered.length && !qFlow ? `<div style="font-size:11.5px;color:var(--text-meta);padding:6px 4px;">${flowsState.loading ? "Carregando fluxos..." : "Nenhum fluxo sincronizado ainda. Clique em Sincronizar ou digite o nome."}</div>` : ""}
          ${qFlow ? `<button type="button" class="ck-prof-opt" style="border-style:dashed;" data-flow-pick="${esc(qFlow)}">
            <span class="ck-prof-opt-name">Usar fluxo digitado: “${esc(qFlow)}”</span>
          </button>` : ""}
        `;
        bindFlowPickButtons(listEl);
      };
      fSearch.oninput = () => {
        clearTimeout(flowTimer);
        flowTimer = setTimeout(applyFlowFilter, 260);
      };
      fSearch.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          clearTimeout(flowTimer);
          applyFlowFilter();
        }
      };
    }

    const cancelBtn = bodyEl.querySelector("#ns-cancel-btn");
    if (cancelBtn) cancelBtn.onclick = () => closeSheet();

    const submitBtn = bodyEl.querySelector("#ns-submit-btn");
    if (submitBtn) {
      submitBtn.onclick = async () => {
        if (!cs.authorized) {
          toast("Criação remota disponível apenas para a estação autorizada.");
          return;
        }
        const pagNorm = smartNormalizePag(newSubState.pag);
        const pag = pagNorm.valid ? pagNorm.formatted : (newSubState.pag || "").trim();
        const nome = (newSubState.nome || "").trim();
        const tipo = (newSubState.tipo || "1").trim().toUpperCase();
        const assunto = (newSubState.assunto || "").trim();
        const fluxo = (newSubState.fluxo || "").trim();
        const responsavelEpagCode = String(newSubState.responsavelEpagCodigo || "").replace(/\D+/g, "").trim();
        const responsavelEpagNome = String(newSubState.responsavelEpagLabel || DEFAULT_EPAG_RESPONSAVEL.label).trim();
        const responsavelEpagGuerra = String(newSubState.responsavelEpagGuerra || extractWarName(responsavelEpagNome)).trim();
        const responsavelEpag = responsavelEpagCode || responsavelEpagGuerra || DEFAULT_EPAG_RESPONSAVEL.codigo;
        if (!pag || !nome || !assunto) {
          newSubState.error = "Preencha PAG, Nome e Assunto antes de continuar.";
          renderSheet();
          return;
        }
        if (!responsavelEpag) {
          newSubState.error = "Selecione o Responsável (Unidade do ePAG) antes de continuar.";
          renderSheet();
          return;
        }
        if (!pagNorm.valid) {
          newSubState.error = `Número do PAG incompleto (${pagNorm.digitsCount} dígitos). O padrão SILOMS possui 17 dígitos (XXXXX.YYYYYY/AAAA-NN).`;
          renderSheet();
          return;
        }
        const instCheck = window.SCONT_DOC_UPLOADER.getInstance("new-subproc");
        if (instCheck && instCheck.items.some((x) => x.validating)) {
          newSubState.error = "Aguarde a conferência automática dos PDFs terminar (leva poucos segundos).";
          renderSheet();
          return;
        }
        newSubState.busy = true;
        newSubState.error = "";
        renderSheet();
        try {
          const filesPayload = await window.SCONT_DOC_UPLOADER.prepareMultiFilesForStorage("new-subproc");
          const inst = window.SCONT_DOC_UPLOADER.getInstance("new-subproc");
          const ignorarDiv = !!(inst && inst.items.some((x) => x.ignorarDivergencia));
          const profEmail = host().state?.session?.user?.email || "";
          await enqueueJob(
            "siloms",
            "create_subprocess",
            "dry_run",
            {
              pag,
              nome,
              tipo,
              assunto,
              unidade_epag: newSubState.unidadeEpag || "BASM",
              responsavel_epag: responsavelEpag,
              responsavel_epag_nome: responsavelEpagNome || undefined,
              responsavel_epag_guerra: responsavelEpagGuerra || undefined,
              fluxo: fluxo || undefined,
              usuario_solicitante: profEmail,
              ignorar_divergencia: ignorarDiv,
              files: filesPayload,
              headless: cs.form.headless,
            },
            {
              toastTitle: `Prévia de novo subprocesso enviada (${pag})`,
              toastDetail: "Revise e confirme na Cabine para criar no SILOMS.",
            }
          );
          newSubState.pag = "";
          newSubState.nome = "";
          newSubState.assunto = "";
          newSubState.fluxo = "";
          newSubState.responsavelEpagId = "default_dornas";
          newSubState.responsavelEpagCodigo = DEFAULT_EPAG_RESPONSAVEL.codigo;
          newSubState.responsavelEpagGuerra = DEFAULT_EPAG_RESPONSAVEL.guerra;
          newSubState.responsavelEpagLabel = DEFAULT_EPAG_RESPONSAVEL.label;
          newSubState.responsavelEpagCustom = false;
          newSubState.responsavelEpagOpen = false;
          epagPeopleState.query = "";
          newSubState.assinaturas = [];
          flowsState.pickerOpen = false;
          window.SCONT_DOC_UPLOADER.reset("new-subproc");
          closeSheet();
        } catch (err) {
          newSubState.error = String(err.message || err);
          renderSheet();
        } finally {
          newSubState.busy = false;
        }
      };
    }
  }

  window.SCONT_NEW_SUBPROCESS = {
    DEFAULT_EPAG_RESPONSAVEL,
    open(prefill = {}) {
      if (!cs.authorized) {
        toast("Criação de subprocesso disponível para o titular conectado à estação.");
        return;
      }
      if (prefill.pag) newSubState.pag = smartNormalizePag(prefill.pag).formatted;
      if (prefill.nome) newSubState.nome = String(prefill.nome);
      if (prefill.tipo) newSubState.tipo = String(prefill.tipo);
      if (prefill.assunto) newSubState.assunto = String(prefill.assunto);
      if (prefill.responsavel_epag) {
        const clean = String(prefill.responsavel_epag).replace(/\D+/g, "");
        newSubState.responsavelEpagCodigo = clean || DEFAULT_EPAG_RESPONSAVEL.codigo;
        newSubState.responsavelEpagLabel = prefill.responsavel_epag_nome || (clean === DEFAULT_EPAG_RESPONSAVEL.codigo ? DEFAULT_EPAG_RESPONSAVEL.label : "Outro responsável");
        newSubState.responsavelEpagCustom = clean !== DEFAULT_EPAG_RESPONSAVEL.codigo && !prefill.responsavel_epag_id;
        newSubState.responsavelEpagId = prefill.responsavel_epag_id || (clean === DEFAULT_EPAG_RESPONSAVEL.codigo ? "default_dornas" : "custom");
      } else if (!newSubState.responsavelEpagCodigo) {
        newSubState.responsavelEpagId = "default_dornas";
        newSubState.responsavelEpagCodigo = DEFAULT_EPAG_RESPONSAVEL.codigo;
        newSubState.responsavelEpagLabel = DEFAULT_EPAG_RESPONSAVEL.label;
        newSubState.responsavelEpagCustom = false;
      }
      newSubState.responsavelEpagOpen = false;
      epagPeopleState.query = "";
      newSubState.error = "";
      newSubState.busy = false;
      loadFlowsCatalog(false);
      loadEpagPeopleCache(false);
      openSheet({ type: "new_subprocess" });
    },
    getState() {
      return {
        pag: newSubState.pag,
        nome: newSubState.nome,
        tipo: newSubState.tipo,
        assunto: newSubState.assunto,
        fluxo: newSubState.fluxo,
        unidade_epag: newSubState.unidadeEpag || "BASM",
        responsavel_epag: newSubState.responsavelEpagCodigo,
        responsavel_epag_nome: newSubState.responsavelEpagLabel,
        responsavel_epag_guerra: newSubState.responsavelEpagGuerra,
        responsavel_epag_custom: newSubState.responsavelEpagCustom,
      };
    },
    setResponsavelEpag(codigo, label = "", opts = {}) {
      const clean = String(codigo || "").replace(/\D+/g, "").trim();
      newSubState.responsavelEpagCodigo = clean;
      newSubState.responsavelEpagLabel = label || (clean === DEFAULT_EPAG_RESPONSAVEL.codigo ? DEFAULT_EPAG_RESPONSAVEL.label : "Responsável selecionado");
      newSubState.responsavelEpagGuerra = opts.guerra || extractWarName(newSubState.responsavelEpagLabel);
      newSubState.responsavelEpagId = opts.id || (clean === DEFAULT_EPAG_RESPONSAVEL.codigo ? "default_dornas" : "custom");
      newSubState.responsavelEpagCustom = opts.custom !== undefined ? Boolean(opts.custom) : false;
      return this.getState();
    },
  };

  // ============================================================================
  // RESUMO DO FLUXO (COM QUEM ESTÁ, PARA QUEM VAI E DURAÇÃO POR CAIXA) NOS CARDS
  // ============================================================================
  function fmtShortDurationHours(hours) {
    if (hours == null || !Number.isFinite(hours) || hours < 0) return "";
    if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m`;
    if (hours < 24) return `${Math.round(hours)}h`;
    const d = Math.floor(hours / 24);
    const h = Math.round(hours - d * 24);
    return (d >= 5 || h === 0) ? `${d}d` : `${d}d ${h}h`;
  }

  function friendlyBoxName(raw) {
    const s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    if (/^c[eé]lula de contratos$/i.test(s)) return "Subseção de Contratos";
    return s;
  }

  function shortBoxLabel(raw) {
    const s = friendlyBoxName(raw);
    if (!s) return "";
    if (/^subse[cç][aã]o de contratos$/i.test(s)) return "SCONT";
    if (/^gestor de contratos$/i.test(s)) return "Gestor";
    if (/aci-2.*autua/i.test(s)) return "ACI-2 Autuação";
    if (/aci-2.*conf\.\s*contratos/i.test(s)) return "ACI-2 Contratos";
    if (/aci-2.*conf\.\s*empenhos/i.test(s)) return "ACI-2 Empenhos";
    if (/slc-2.*autua/i.test(s)) return "SLC-2 NE";
    if (/fiscal de contrato/i.test(s)) return "Fiscal";
    return s.length > 22 ? `${s.slice(0, 20)}…` : s;
  }

  function looksLikePersonLogin(str) {
    const s = String(str || "").trim();
    if (!s) return true;
    // Logins militares do SILOMS são 1 palavra em caixa alta sem espaços/hífens (ex.: WALACEOD, MONTAGNERAPM, ROBERTALC)
    if (/^[A-Z0-9._]{5,24}$/.test(s) && !/(ACI|OD|GL|GM|GF|SLC|SCONT|CCO|GSAU|BASM|CJU|AGU|EPAG)/.test(s)) return true;
    return false;
  }

  function extractCleanProfileFromHistory(h, autorUpper) {
    const setorRaw = String(h.setor_ug || "").replace(/\s+/g, " ").trim();
    if (setorRaw && !/^\d+$/.test(setorRaw)) {
      // Remove qualquer texto de despacho/seta que venha colado no setor
      const base = setorRaw.split(/\s*[→\u2192]\s*/)[0].split(/\s+-\s+(?=[a-zà-ÿ]|nada|encaminho|segue|conforme|devolvo)/i)[0].trim();
      if (base && base.toUpperCase() !== autorUpper && !looksLikePersonLogin(base)) {
        return friendlyBoxName(base);
      }
    }
    const txt = String(h.texto || "").replace(/\s+/g, " ").trim();
    if (txt.includes(" - ")) {
      const pref = txt.split(" - ")[0].trim();
      if (pref.length >= 3 && pref.length <= 42 && !/^(encaminho|segue|devolvo|informo|nada|favor|prezado|sr\.|sra\.|bom dia|boa tarde)/i.test(pref) && !looksLikePersonLogin(pref)) {
        return friendlyBoxName(pref);
      }
    }
    return "";
  }

  function buildFallbackFlowResumo(p) {
    if (!p) return null;
    const atual = friendlyBoxName(p.setorAtual || p.ugAtual || "Subseção de Contratos");
    const hist = Array.isArray(p.historicoSiloms) ? p.historicoSiloms : [];
    const chronologicalRaw = [...hist]
      .filter((h) => h && (h.data || h.data_br))
      .map((h) => {
        const ms = h.data ? new Date(h.data).getTime() : parseDateLoose(h.data_br);
        const usuario = String(h.autor || "").trim();
        const dataMov = String(h.data_br || (h.data ? fmtDate(h.data) : "")).trim();
        const perfil = extractCleanProfileFromHistory(h, usuario.toUpperCase());
        return { ms: Number.isFinite(ms) ? ms : 0, caixa: perfil, data_mov: dataMov, usuario };
      })
      .filter((x) => x.ms > 0)
      .sort((a, b) => a.ms - b.ms);

    // Mantém apenas linhas com perfil real (se alguma linha veio só com login de pessoa, associa ao perfil anterior ou ignora duplicata)
    const chronological = [];
    for (const item of chronologicalRaw) {
      let perfil = item.caixa;
      if (!perfil) {
        if (chronological.length) {
          // Atualiza usuário/data da etapa imediatamente anterior se ela estava sem usuário
          const prev = chronological[chronological.length - 1];
          if (!prev.usuario && item.usuario) prev.usuario = item.usuario;
          continue;
        }
        perfil = "Tramitação SILOMS";
      }
      const prev = chronological[chronological.length - 1];
      if (prev && prev.caixa === perfil && prev.data_mov === item.data_mov) continue;
      chronological.push({ ...item, caixa: perfil });
    }

    const etapas = [];
    for (let i = 0; i < chronological.length; i++) {
      const cur = chronological[i];
      const prevMs = i > 0 ? chronological[i - 1].ms : (p.dataCriacao ? new Date(p.dataCriacao).getTime() : 0);
      const durH = prevMs > 0 && cur.ms >= prevMs ? (cur.ms - prevMs) / 3600000 : null;
      etapas.push({
        caixa: cur.caixa,
        status: "concluida",
        data_mov: cur.data_mov,
        usuario: cur.usuario,
        duracao_horas: durH,
        duracao_label: fmtShortDurationHours(durH),
      });
    }
    const lastMs = chronological.length ? chronological[chronological.length - 1].ms : 0;
    const atualH = lastMs > 0 && Date.now() >= lastMs
      ? (Date.now() - lastMs) / 3600000
      : (Number.isFinite(Number(p.diasParado)) ? Number(p.diasParado) * 24 : null);
    etapas.push({
      caixa: atual,
      status: "atual",
      data_mov: "",
      usuario: "",
      duracao_horas: atualH,
      duracao_label: fmtShortDurationHours(atualH) || `${Number(p.diasParado || 0)}d`,
    });

    return {
      com_quem_esta: atual,
      para_quem_vai: p.proximoPasso ? friendlyBoxName(p.proximoPasso) : null,
      duracao_atual_label: etapas[etapas.length - 1].duracao_label,
      etapas,
      source: "fallback",
    };
  }

  function normalizeFlowStage(e) {
    if (!e || typeof e !== "object") return null;
    const rawPerfil = String(
      e.caixa || e.perfil_raw || e.perfil || e.setor || e.etapa || e.nome || e.destino || ""
    ).trim();
    const cleanPerfil = rawPerfil === "—" || rawPerfil === "-" ? "" : rawPerfil;
    const dataMov = String(
      e.data_mov || e.data_movimentacao || e.movimentacao || e.data || e.dt_mov || e.quando || ""
    ).trim();
    const cleanData = dataMov === "—" || dataMov === "-" ? "" : dataMov;
    const usuario = String(
      e.usuario || e.usuario_mov || e.responsavel || e.autor || e.militar || ""
    ).trim();
    const cleanUser = usuario === "—" || usuario === "-" ? "" : usuario;
    const durRaw = String(
      e.duracao_label || e.tempo || e.duracao || (e.duracao_horas != null ? fmtShortDurationHours(Number(e.duracao_horas)) : "") || ""
    ).trim();
    const cleanDur = durRaw === "—" || durRaw === "-" ? "" : durRaw;

    // Ignora linhas fantasmas completamente vazias vindas do raspador
    if (!cleanPerfil && !cleanData && !cleanUser && !cleanDur) return null;

    const st = e.status
      || (String(e.estagio_atual || "").toUpperCase() === "S" ? "atual" : (cleanData ? "concluida" : "proxima"));

    return {
      ...e,
      caixa: cleanPerfil,
      perfil_raw: cleanPerfil,
      data_mov: cleanData,
      usuario: cleanUser,
      duracao_label: cleanDur,
      status: st,
    };
  }

  function getFlowResumoForProcess(p) {
    const doc = String(p?.doc || p?.doc_id || "").trim();
    if (!doc) return null;
    const fromScan = docsSqlState.flowByDoc[doc];
    if (fromScan && typeof fromScan === "object") {
      const normalizedEtapas = Array.isArray(fromScan.etapas)
        ? fromScan.etapas.map(normalizeFlowStage).filter(Boolean)
        : [];
      if (normalizedEtapas.length > 0) {
        const curStage = normalizedEtapas.find((x) => x.status === "atual") || normalizedEtapas[normalizedEtapas.length - 1];
        const curIdx = normalizedEtapas.indexOf(curStage);
        const nextStage = curIdx >= 0 ? normalizedEtapas[curIdx + 1] : null;
        return {
          ...fromScan,
          com_quem_esta: fromScan.com_quem_esta || curStage?.caixa || p?.setorAtual || "",
          para_quem_vai: fromScan.para_quem_vai || nextStage?.caixa || p?.proximoPasso || null,
          duracao_atual_label: fromScan.duracao_atual_label || curStage?.duracao_label || "",
          etapas: normalizedEtapas,
          source: "siloms",
        };
      }
    }
    return buildFallbackFlowResumo(p);
  }

  const flowExpandState = {};

  function renderFlowRowHtml(e) {
    const norm = normalizeFlowStage(e);
    if (!norm) return "";
    const st = norm.status || "concluida";
    const isCur = st === "atual";
    const perfil = friendlyBoxName(norm.caixa || norm.perfil_raw || "") || "Etapa no SILOMS";
    const dataMov = norm.data_mov || (st === "proxima" ? "Prevista" : (isCur ? "Em andamento" : "Registrada"));
    const usuario = norm.usuario || (st === "proxima" ? "Aguardando" : "SILOMS");
    const durHtml = norm.duracao_label
      ? `<span class="hub-flow-dur-chip ${esc(st)}">${esc(norm.duracao_label)}</span>`
      : `<span class="hub-flow-muted">${st === "proxima" ? "Prevista" : (isCur ? "Em curso" : "—")}</span>`;
    return `
      <tr class="hub-flow-row ${esc(st)}">
        <td class="col-ind">
          ${isCur
            ? `<span class="hub-flow-arrow-pill" title="Caixa atual" aria-label="Caixa atual">➜</span>`
            : (st === "concluida" ? `<span class="hub-flow-done-dot" aria-hidden="true"></span>` : `<span class="hub-flow-next-dot" aria-hidden="true"></span>`)}
        </td>
        <td class="col-perfil">${esc(perfil)}</td>
        <td class="col-data tabular">${esc(dataMov)}</td>
        <td class="col-user">${esc(usuario)}</td>
        <td class="col-dur tabular">${durHtml}</td>
      </tr>`;
  }

  function renderFlowSummaryBlock(p, opts = {}) {
    const resumo = getFlowResumoForProcess(p);
    if (!resumo) return "";
    const compact = opts.compact !== false;
    const comQuem = friendlyBoxName(resumo.com_quem_esta || p?.setorAtual || "");
    const paraQuem = friendlyBoxName(resumo.para_quem_vai || "");
    const durAtual = String(resumo.duracao_atual_label || "").trim();
    const etapas = Array.isArray(resumo.etapas) ? resumo.etapas : [];

    const relevantes = compact
      ? etapas.filter((e) => e.status === "concluida" || e.status === "atual")
      : etapas;
    const maxChips = compact ? 4 : 16;
    const ocultas = Math.max(0, relevantes.length - maxChips);
    const visiveis = ocultas > 0 ? relevantes.slice(relevantes.length - maxChips) : relevantes;

    if (compact) {
      return `
        <div class="hub-flow-box compact">
          <div class="hub-flow-route">
            <span class="hub-flow-cur" title="Com quem está: ${esc(comQuem)}">
              <span class="hub-flow-k">Com:</span> <strong>${esc(shortBoxLabel(comQuem))}</strong>${durAtual ? ` <span class="hub-flow-dur tabular">${esc(durAtual)}</span>` : ""}
            </span>
            <span class="hub-flow-arrow" aria-hidden="true">→</span>
            <span class="hub-flow-next" title="${paraQuem ? `Próxima etapa: ${esc(paraQuem)}` : "Próxima etapa ainda não sincronizada"}">
              <span class="hub-flow-k">Vai:</span> ${paraQuem ? `<strong>${esc(shortBoxLabel(paraQuem))}</strong>` : `<span class="hub-flow-muted">—</span>`}
            </span>
          </div>
          ${visiveis.length ? `
            <div class="hub-flow-trail" title="Duração resumida em cada caixa">
              ${ocultas > 0 ? `<span class="hub-flow-pill more">+${ocultas}</span>` : ""}
              ${visiveis.map((e) => `
                <span class="hub-flow-pill ${esc(e.status || "concluida")}" title="${esc(friendlyBoxName(e.caixa))}${e.duracao_label ? ` · ${esc(e.duracao_label)}` : ""}">
                  <span>${esc(shortBoxLabel(e.caixa))}</span>${e.duracao_label ? `<span class="hub-flow-pill-d tabular">${esc(e.duracao_label)}</span>` : ""}
                </span>
              `).join("")}
            </div>
          ` : ""}
        </div>
      `;
    }

    const docKey = String(p?.doc || p?.doc_id || "flow");
    const ultimoDespacho = String(p?.despachoTexto || "").trim();
    const ultimoAutor = String(p?.despachoAutor || "").trim();
    const todasEtapas = etapas.length ? etapas : visiveis;

    // Resumo nas 3 últimas etapas (até a caixa atual) + restante em menu expansível animado!
    const idxAtual = todasEtapas.findIndex((e) => e.status === "atual");
    const endIdx = idxAtual >= 0 ? idxAtual + 1 : todasEtapas.length;
    const startIdx = Math.max(0, endIdx - 3);
    const resumo3 = todasEtapas.slice(startIdx, endIdx);
    const anteriores = todasEtapas.slice(0, startIdx);
    const futuras = todasEtapas.slice(endIdx);
    const totalOcultas = anteriores.length + futuras.length;
    const isExpanded = Boolean(flowExpandState[docKey]);

    return `
      <div class="sheet-card hub-flow-glass" id="hub-flow-card-${esc(docKey)}">
        <div class="hub-flow-glass-head">
          <div>
            <div class="hub-flow-glass-title">Fluxo do Subprocesso</div>
            <div class="hub-flow-glass-sub">
              <span><strong>Com:</strong> ${esc(comQuem || "—")}${durAtual ? ` (${esc(durAtual)})` : ""}</span>
              <span aria-hidden="true">→</span>
              <span><strong>Vai:</strong> ${esc(paraQuem || "Etapa final")}</span>
            </div>
          </div>
          <span class="hub-flow-source-pill">${resumo.source === "siloms" ? "SILOMS ao vivo" : "Histórico"}</span>
        </div>

        <div class="hub-flow-table-wrap">
          <table class="hub-flow-table">
            <thead>
              <tr>
                <th class="col-ind" aria-label="Etapa atual"></th>
                <th>Perfil</th>
                <th>Movimentação</th>
                <th>Usuário</th>
                <th class="col-dur">Tempo</th>
              </tr>
            </thead>
            <tbody>
              ${resumo3.map(renderFlowRowHtml).join("")}
            </tbody>
          </table>
        </div>

        ${totalOcultas > 0 ? `
          <div class="hub-flow-accordion ${isExpanded ? "open" : ""}" id="hub-flow-acc-${esc(docKey)}">
            <button type="button" class="hub-flow-toggle-btn" onclick="window.SCONT_FLOW_SUMMARY.toggleExpand('${esc(docKey)}')">
              <span>${isExpanded ? "Recolher fluxo completo" : `Ver fluxo completo (+${totalOcultas} etapa${totalOcultas === 1 ? "" : "s"})`}</span>
              <span class="hub-flow-chevron" aria-hidden="true">▾</span>
            </button>
            <div class="hub-flow-collapse">
              <div class="hub-flow-collapse-inner">
                <div class="hub-flow-table-wrap" style="margin-top:8px;">
                  <table class="hub-flow-table">
                    <tbody>
                      ${anteriores.length ? `<tr><td colspan="5" class="hub-flow-grp-lbl">Etapas anteriores (${anteriores.length})</td></tr>${anteriores.map(renderFlowRowHtml).join("")}` : ""}
                      ${futuras.length ? `<tr><td colspan="5" class="hub-flow-grp-lbl">Próximas etapas previstas (${futuras.length})</td></tr>${futuras.map(renderFlowRowHtml).join("")}` : ""}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ` : ""}

        ${ultimoDespacho && ultimoDespacho !== "Sem despacho registrado." ? `
          <div class="hub-flow-despacho-box">
            <div class="hub-flow-despacho-label">Despacho da última movimentação${ultimoAutor && ultimoAutor !== "SILOMS" ? ` · ${esc(ultimoAutor)}` : ""}</div>
            <div class="hub-flow-despacho-text">${esc(ultimoDespacho)}</div>
          </div>
        ` : ""}
      </div>
    `;
  }

  window.SCONT_FLOW_SUMMARY = {
    renderCardBlock: renderFlowSummaryBlock,
    getResumo: getFlowResumoForProcess,
    toggleExpand(docKey) {
      flowExpandState[docKey] = !flowExpandState[docKey];
      const acc = document.getElementById(`hub-flow-acc-${docKey}`);
      if (!acc) return;
      const mutate = () => {
        acc.classList.toggle("open", flowExpandState[docKey]);
        const btn = acc.querySelector(".hub-flow-toggle-btn");
        if (btn) btn.setAttribute("aria-expanded", flowExpandState[docKey] ? "true" : "false");
        const lbl = acc.querySelector(".hub-flow-toggle-btn span:first-child");
        if (lbl) {
          const totalHidden = acc.querySelectorAll(".hub-flow-collapse .hub-flow-row").length;
          lbl.textContent = flowExpandState[docKey]
            ? "Recolher fluxo completo"
            : `Ver fluxo completo (+${totalHidden} etapa${totalHidden === 1 ? "" : "s"})`;
        }
      };
      if (window.SCONT_MOTION && typeof window.SCONT_MOTION.flipContainer === "function") {
        window.SCONT_MOTION.flipContainer(acc, mutate, {
          staggerSelector: flowExpandState[docKey] ? ".hub-flow-collapse .hub-flow-row" : null,
        });
      } else {
        mutate();
      }
    },
  };

  // ============================================================================
  // CENTRAL ORGÂNICA E DINÂMICA DE NOTIFICAÇÕES (HEADER)
  // ============================================================================
  const NOTIF_FEED_KEY = "scont_notif_feed_v1";
  const ERROR_LOG_KEY = "scont_error_log_v1";
  const ERROR_DISMISSED_KEY = "scont_error_dismissed_v1";
  const NOTIF_TAB_KEY = "scont_notif_tab_v1";

  function readStoredArray(key, limit = 40) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(raw) ? raw.filter((x) => x && typeof x === "object").slice(0, limit) : [];
    } catch (_) {
      return [];
    }
  }

  function readStoredIdList(key, limit = 300) {
    try {
      const raw = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(raw)
        ? raw.map((x) => String((x && typeof x === "object" ? x.id : x) || "")).filter(Boolean).slice(-limit)
        : [];
    } catch (_) {
      return [];
    }
  }

  function writeStored(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }

  function readStoredTab() {
    try { return localStorage.getItem(NOTIF_TAB_KEY) === "erros" ? "erros" : "avisos"; } catch (_) { return "avisos"; }
  }

  function maskSensitiveDetail(value) {
    return String(value || "")
      .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token mascarado]")
      .replace(/\b(Bearer\s+)[A-Za-z0-9._-]+/gi, "$1[token mascarado]")
      .replace(/\b(password|senha|token|secret|api[_-]?key|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[mascarado]")
      .slice(0, 4000);
  }

  function jobModuleLabel(plugin) {
    const p = String(plugin || "").trim().toLowerCase();
    if (p === "siloms") return "SILOMS";
    if (p === "sigadaer") return "SIGADAER";
    if (p === "zimbra") return "Zimbra";
    if (p === "collector") return "Coletor";
    if (p === "system") return "Agente";
    return p ? p.toUpperCase() : "Sistema";
  }

  let notifFeed = readStoredArray(NOTIF_FEED_KEY, 30);
  const errorState = {
    items: readStoredArray(ERROR_LOG_KEY, 40),
    dismissed: new Set(readStoredIdList(ERROR_DISMISSED_KEY, 300)),
  };
  const notifState = { open: false, dismissedIds: new Set(), tab: readStoredTab(), errorDetails: new Set() };

  function addScontError(err = {}) {
    const id = String(err.id || `err:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`);
    if (errorState.dismissed.has(id)) return null;
    const idx = errorState.items.findIndex((x) => x.id === id);
    const prev = idx >= 0 ? errorState.items[idx] : null;
    const entry = {
      id,
      title: String(err.title || "Falha na operação").slice(0, 180),
      module: String(err.module || "Sistema").slice(0, 24),
      detail: maskSensitiveDetail(err.detail || ""),
      time: err.time || (prev && prev.time) || new Date().toISOString(),
      action: err.action && typeof err.action === "object" ? err.action : (prev ? prev.action : null),
    };
    if (idx >= 0) errorState.items.splice(idx, 1);
    errorState.items.unshift(entry);
    errorState.items.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
    if (errorState.items.length > 40) errorState.items.length = 40;
    writeStored(ERROR_LOG_KEY, errorState.items);
    return entry;
  }

  function captureJobError(j) {
    if (!j || j.status !== "failed") return null;
    const d = diagnoseError(j.error_message, j);
    const detail = [
      `Job: ${j.id}`,
      `Plugin: ${j.plugin || "—"} · Ação: ${j.action || "—"} (${j.mode || "—"})`,
      j.params?.doc_id ? `Documento: ${j.params.doc_id}` : "",
      j.error_message ? `Erro: ${j.error_message}` : "",
    ].filter(Boolean).join("\n");
    return addScontError({
      id: `job:${j.id}`,
      module: jobModuleLabel(j.plugin),
      title: d?.title || `Falha em ${jobTitle(j)}`,
      detail,
      time: j.updated_at || j.created_at || new Date().toISOString(),
      action: { type: "job", value: String(j.id) },
    });
  }

  function syncSystemErrors() {
    (cs.jobs || []).forEach((j) => {
      if (j && j.status === "failed") captureJobError(j);
    });
    try {
      const zmAlert = window.SCONT_ZIMBRA_HUB?.getSyncAlertInfo?.();
      if (zmAlert && (zmAlert.tone === "err" || zmAlert.tone === "warn")) {
        addScontError({
          id: "sync:zimbra",
          module: "Zimbra",
          title: zmAlert.title || "Falha na sincronização do Zimbra",
          detail: zmAlert.detail || "",
          action: { type: "tab", value: "zimbra_hub" },
        });
      }
    } catch (_) {}
    const sh = (cs.agent && cs.agent.session_health && typeof cs.agent.session_health === "object")
      ? cs.agent.session_health
      : {};
    [["siloms", "SILOMS", "siloms_hub"], ["sigadaer", "SIGADAER", "sigadaer_hub"]].forEach(([key, mod, tab]) => {
      const h = sh[key];
      if (h && typeof h === "object" && h.ok === false) {
        const detail = [h.error, h.message, h.reason, h.status]
          .filter((x) => typeof x === "string" && x.trim())
          .join(" · ") || JSON.stringify(h);
        addScontError({
          id: `sync:${key}`,
          module: mod,
          title: `Falha de sincronização ou sessão do ${mod}`,
          detail,
          action: { type: "tab", value: tab },
        });
      }
    });
  }

  function pushNotifFeed(item = {}) {
    const id = String(item.id || `feed:${Date.now()}`);
    const entry = {
      id,
      title: String(item.title || "Aviso").slice(0, 180),
      body: String(item.body || "").slice(0, 320),
      meta: String(item.meta || "").slice(0, 80),
      tone: String(item.tone || "info"),
      time: item.time || new Date().toISOString(),
      source: String(item.source || ""),
      action: item.action && typeof item.action === "object" ? item.action : null,
    };
    notifFeed = [entry, ...notifFeed.filter((x) => x.id !== id)].slice(0, 30);
    writeStored(NOTIF_FEED_KEY, notifFeed);
    if (notifState.open && notifState.tab === "avisos") renderNotifCenter({ silent: true });
    return entry;
  }

  function notifClockLabel(iso) {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    } catch (_) {
      return "";
    }
  }

  window.SCONT_ERRORS = {
    add: addScontError,
    captureJob: captureJobError,
    sync: syncSystemErrors,
    list: () => errorState.items.slice(),
    clear() {
      errorState.items.forEach((it) => errorState.dismissed.add(it.id));
      errorState.items = [];
      writeStored(ERROR_LOG_KEY, []);
      writeStored(ERROR_DISMISSED_KEY, Array.from(errorState.dismissed).slice(-300));
    },
  };

  function positionNotifPopover() {
    const btn = document.getElementById("hub-notif-btn");
    const pop = document.getElementById("hub-notif-popover");
    if (!btn || !pop) return;
    if (window.innerWidth <= 640) {
      pop.style.left = "";
      pop.style.right = "";
      pop.style.top = "";
      return;
    }
    const rect = btn.getBoundingClientRect();
    const popW = Math.min(370, window.innerWidth - 24);
    const top = Math.round(rect.bottom + 10);
    let right = Math.round(window.innerWidth - rect.right);
    if (right < 12) right = 12;
    if (window.innerWidth - right - popW < 12) {
      right = Math.max(12, window.innerWidth - 12 - popW);
    }
    pop.style.left = "auto";
    pop.style.top = `${top}px`;
    pop.style.right = `${right}px`;
  }

  function renderNotifCenter(opts = {}) {
    if (window.__SCONT_HYDRATING) return;
    const btn = document.getElementById("hub-notif-btn");
    const badge = document.getElementById("hub-notif-badge");
    const pop = document.getElementById("hub-notif-popover");
    const backdrop = document.getElementById("hub-notif-backdrop");
    if (!btn || !badge || !pop) return;

    syncSystemErrors();
    const errorItems = errorState.items.slice();
    const feedItems = notifFeed.slice(0, 12);
    const running = cs.jobs.filter((j) => ["pending", "claimed", "running"].includes(j.status));
    const recent = cs.jobs
      .filter((j) => !["pending", "claimed", "running"].includes(j.status) && !notifState.dismissedIds.has(j.id))
      .slice(0, 8);
    const failedRecent = recent.filter((j) => j.status === "failed");
    const dilSum = window.SCONT_SILOMS_HUB?.getPendingDiligenciasSummary ? window.SCONT_SILOMS_HUB.getPendingDiligenciasSummary() : { radarCount: 0, openLogCount: 0, topAlerts: [] };
    const evSum = window.SCONT_EVENTOS?.getNotificationSummary ? window.SCONT_EVENTOS.getNotificationSummary() : { activeCount: 0, radarCount: dilSum.radarCount, totalCount: dilSum.radarCount, items: [] };

    const mailCount = window.SCONT_ZIMBRA_HUB?.getCounts?.().unread || 0;
    const avisosCount = mailCount + running.length + (evSum.totalCount > 0 ? 1 : 0);
    const errorCount = errorItems.length;
    const alertCount = avisosCount + errorCount;
    const tab = notifState.tab === "erros" ? "erros" : "avisos";
    btn.classList.toggle("is-running", running.length > 0);
    btn.classList.toggle("has-error", running.length === 0 && errorCount > 0);
    const badgeVal = alertCount > 0
      ? String(Math.min(99, alertCount))
      : 0;
    const badgeKey = `${badgeVal}|${running.length > 0 ? "r" : ""}|${errorCount > 0 ? "e" : ""}`;
    badge.hidden = alertCount === 0;
    if (notifState._lastBadgeKey !== badgeKey) {
      notifState._lastBadgeKey = badgeKey;
      if (!opts.silent && window.ScontMotion && typeof window.ScontMotion.setBadge === "function") {
        window.ScontMotion.setBadge(badge, badgeVal, { bellEl: btn });
      } else if (alertCount > 0) {
        badge.textContent = String(badgeVal);
        badge.style.display = "inline-flex";
      } else {
        badge.textContent = "0";
        badge.style.display = "none";
      }
      if (alertCount > 0) {
        badge.classList.toggle("running", running.length > 0);
        badge.classList.toggle("error", running.length === 0 && errorCount > 0);
      }
    }

    if (!notifState.open) {
      pop.classList.remove("open");
      if (backdrop) backdrop.classList.remove("open");
      return;
    }

    const st = agentStatus();
    positionNotifPopover();
    if (backdrop) backdrop.classList.add("open");
    pop.classList.add("open");
    const feedHtml = feedItems.length ? `
      <div class="hub-notif-sec">
        <div class="hub-notif-sec-lbl">Alertas em tempo real</div>
        ${feedItems.map((it) => {
          const toneCls = it.tone === "error" || it.tone === "danger" ? "error" : (it.tone === "warning" ? "warn" : (it.tone === "success" ? "ok" : ""));
          return `
            <div class="hub-notif-item ${toneCls} clickable hub-notif-feed-item" data-notif-feed-id="${esc(it.id)}">
              <div class="hub-notif-item-top">
                <strong>${esc(it.title)}</strong>
                <span class="tabular hub-notif-time">${esc(relAge(it.time))}${notifClockLabel(it.time) ? ` · ${esc(notifClockLabel(it.time))}` : ""}</span>
              </div>
              ${it.body ? `<div class="hub-notif-item-desc">${esc(it.body)}</div>` : ""}
              ${it.meta ? `<div class="hub-notif-feed-meta">${esc(it.meta)}</div>` : ""}
            </div>`;
        }).join("")}
      </div>
    ` : "";

    const errorsHtml = errorItems.length ? `
      <div class="hub-notif-err-list">
        ${errorItems.map((it) => {
          const canOpen = Boolean(it.action && it.action.type && it.action.value);
          const clock = notifClockLabel(it.time);
          return `
            <div class="hub-notif-item error hub-notif-err-item" data-notif-error-item="${esc(it.id)}">
              <div class="hub-notif-item-top">
                <span class="hub-notif-module-pill">${esc(it.module || "Sistema")}</span>
                <span class="tabular hub-notif-time">${clock ? `${esc(clock)} · ` : ""}${esc(relAge(it.time))}</span>
              </div>
              ${canOpen ? `
                <button type="button" class="hub-notif-err-open" data-notif-open-error="${esc(it.id)}">${esc(it.title)}</button>
              ` : `<div class="hub-notif-err-title">${esc(it.title)}</div>`}
              <details class="hub-notif-err-details" data-error-detail-id="${esc(it.id)}" ${notifState.errorDetails.has(it.id) ? "open" : ""}>
                <summary>Ver detalhes técnicos</summary>
                <pre class="hub-notif-err-pre">${esc(it.detail || "Sem detalhes adicionais.")}</pre>
              </details>
            </div>`;
        }).join("")}
      </div>
    ` : `<div class="hub-notif-empty">Nenhum erro registrado. Tudo em ordem.</div>`;

    pop.innerHTML = `
      <div class="hub-notif-head">
        <div>
          <strong>Central de Atividades</strong>
          <div class="hub-notif-sub">${renderStationStateIconSvg(st.code, st.net, st.vpn)}<span>${esc(st.label || "Estação")}</span></div>
        </div>
        <button type="button" class="ck-btn quiet" style="height:24px;font-size:11px;" onclick="window.SCONT_NOTIF.close()">Fechar</button>
      </div>

      <div class="hub-notif-tabs" role="tablist" aria-label="Categorias de notificações">
        <button type="button" role="tab" id="hub-notif-tab-avisos" class="hub-notif-tab ${tab === "avisos" ? "active" : ""}" aria-selected="${tab === "avisos" ? "true" : "false"}" aria-controls="hub-notif-panel-avisos" onclick="window.SCONT_NOTIF.setTab('avisos')">
          <span>Avisos</span>${avisosCount > 0 ? `<span class="hub-notif-tab-count">${Math.min(99, avisosCount)}</span>` : ""}
        </button>
        <button type="button" role="tab" id="hub-notif-tab-erros" class="hub-notif-tab ${tab === "erros" ? "active" : ""}" aria-selected="${tab === "erros" ? "true" : "false"}" aria-controls="hub-notif-panel-erros" onclick="window.SCONT_NOTIF.setTab('erros')">
          <span>Erros do sistema</span>${errorCount > 0 ? `<span class="hub-notif-tab-count is-error">${Math.min(99, errorCount)}</span>` : ""}
        </button>
      </div>

      <div id="hub-notif-panel-avisos" role="tabpanel" aria-labelledby="hub-notif-tab-avisos" class="hub-notif-panel" ${tab === "avisos" ? "" : "hidden"}>
        <div class="hub-notif-prefs-bar" aria-label="Preferências de alertas instantâneos">
          <button type="button" class="hub-notif-pref-pill ${liveNotify.isSoundEnabled() ? "is-on" : ""}" onclick="window.SCONT_LIVE_NOTIFY.toggleSound()">
            <span>${liveNotify.isSoundEnabled() ? "Ping: Ativo" : "Ping: Mudo"}</span>
          </button>
          ${liveNotify.permission() === "default" ? `
            <button type="button" class="hub-notif-pref-pill" onclick="window.SCONT_LIVE_NOTIFY.requestPermission()">
              <span>Ativar alertas do sistema</span>
            </button>` : (liveNotify.permission() === "granted" ? `
            <span class="hub-notif-pref-pill is-on is-static">Alertas SO: Ativos</span>` : "")}
          <button type="button" class="hub-notif-pref-pill" onclick="window.SCONT_LIVE_NOTIFY.testPing()" title="Testar som e banner de notificação">
            <span>Testar ping</span>
          </button>
        </div>

        ${running.length ? `
          <div class="hub-notif-sec">
            <div class="hub-notif-sec-lbl">Executando agora (${running.length})</div>
            ${running.map((j) => {
              const m = getMissionModel(j, cs.logs.filter((l) => l.job_id === j.id));
              const pTxt = j.progress_message || m.subtitle;
              return `
                <div class="hub-notif-item running">
                  <div class="hub-notif-item-top">
                    <strong>${esc(jobTitle(j))}</strong>
                    <button type="button" class="mini-copy-link" style="color:var(--red);" onclick="window.SCONT_NOTIF.cancel('${esc(j.id)}')">Parar</button>
                  </div>
                  <div class="hub-notif-item-desc">${esc(pTxt)}</div>
                  <div class="hub-notif-bar"><span></span></div>
                </div>`;
            }).join("")}
          </div>
        ` : ""}

        ${mailCount ? `<button class="hub-notif-item clickable" onclick="window.SCONT_ZIMBRA_HUB.openUnread()">E-mails não lidos (${mailCount})</button>` : ""}
        ${evSum.totalCount > 0 ? `
          <div class="hub-notif-sec">
            <div class="hub-notif-sec-lbl">Eventos Contratuais (${evSum.activeCount} em andamento · ${evSum.radarCount} no radar)</div>
            ${evSum.items.slice(0, 6).map((it) => `
              <div class="hub-notif-item ${it.kind === "event" ? "ok" : (it.urgencia === "err" ? "error" : "warn")} clickable" onclick="window.SCONT_NOTIF.openEvento('${esc(it.key)}')">
                <div class="hub-notif-item-top">
                  <strong>${esc(it.numero_contrato)} · ${esc(it.tipo_alerta)}</strong>
                  <span class="sh-pill ${it.kind === "event" ? "info" : "warn"}">${it.kind === "event" ? `${it.pct}%` : "Iniciar"}</span>
                </div>
                <div class="hub-notif-item-desc">${esc(it.resumo)}</div>
              </div>`).join("")}
          </div>
        ` : ""}

        ${feedHtml}

        <div class="hub-notif-sec">
          <div class="hub-notif-sec-lbl">Operações recentes</div>
          ${!recent.length ? `<div class="hub-notif-empty">Nenhuma operação recente na fila.</div>` : recent.map((j) => {
            const isErr = j.status === "failed";
            const isOk = j.status === "completed";
            const isWait = j.status === "awaiting_approval";
            const tone = isErr ? "error" : (isWait ? "warn" : (isOk ? "ok" : ""));
            const sub = isErr
              ? (diagnoseError(j.error_message, j)?.title || j.error_message || "Falha na execução")
              : (j.params?.card_title ? `#${j.params?.doc_id || ""} · ${cleanTitle(j.params.card_title)}` : stLabel(j.status));
            return `
              <div class="hub-notif-item ${tone} clickable" onclick="window.SCONT_NOTIF.openJob('${esc(j.id)}')">
                <div class="hub-notif-item-top">
                  <strong>${esc(jobTitle(j))}</strong>
                  <span class="tabular" style="font-size:10.5px;color:var(--text-meta);">${esc(relAge(j.updated_at || j.created_at))}</span>
                </div>
                <div class="hub-notif-item-desc">${esc(sub)}</div>
              </div>`;
          }).join("")}
        </div>
      </div>

      <div id="hub-notif-panel-erros" role="tabpanel" aria-labelledby="hub-notif-tab-erros" class="hub-notif-panel" ${tab === "erros" ? "" : "hidden"}>
        <div class="hub-notif-panel-head">
          <div class="hub-notif-sec-lbl">Erros recentes${errorCount ? ` (${errorCount})` : ""}</div>
          ${errorCount ? `<button type="button" class="hub-notif-clear-btn" onclick="window.SCONT_NOTIF.clearErrors()">Limpar</button>` : ""}
        </div>
        ${errorsHtml}
      </div>
    `;
    pop.querySelectorAll("[data-notif-feed-id]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        window.SCONT_NOTIF.openFeedItem(el.dataset.notifFeedId);
      });
    });
    pop.querySelectorAll("[data-notif-open-error]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        window.SCONT_NOTIF.openError(el.dataset.notifOpenError);
      });
    });
    pop.querySelectorAll("details.hub-notif-err-details").forEach((d) => {
      d.addEventListener("toggle", () => {
        const id = d.dataset.errorDetailId;
        if (!id) return;
        if (d.open) notifState.errorDetails.add(id);
        else notifState.errorDetails.delete(id);
      });
    });
  }

  document.addEventListener("click", (e) => {
    if (!notifState.open) return;
    const wrap = document.getElementById("hub-notif-wrap");
    const pop = document.getElementById("hub-notif-popover");
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    const inWrap = Boolean(wrap && (wrap.contains(e.target) || path.includes(wrap)));
    const inPop = Boolean(pop && (pop.contains(e.target) || path.includes(pop)));
    if (!inWrap && !inPop) {
      notifState.open = false;
      renderNotifCenter();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && notifState.open && !window.SCONT_OVERLAYS) {
      notifState.open = false;
      renderNotifCenter();
    }
  });

  window.addEventListener("resize", () => {
    if (notifState.open) positionNotifPopover();
    if (cs.cmdOpen) {
      const hdr = document.querySelector(".top-header");
      if (hdr) document.documentElement.style.setProperty("--ck-header-h", `${Math.round(hdr.getBoundingClientRect().height)}px`);
    }
  }, { passive: true });

  window.SCONT_NOTIF = {
    toggle() {
      const willOpen = !notifState.open;
      if (willOpen) {
        if (window.SCONT_OVERLAYS && typeof window.SCONT_OVERLAYS.closeAllExcept === "function") {
          window.SCONT_OVERLAYS.closeAllExcept("notif");
        } else if (window.SCONT_NEW_MENU && typeof window.SCONT_NEW_MENU.close === "function") {
          window.SCONT_NEW_MENU.close();
        }
      }
      notifState.open = willOpen;
      renderNotifCenter();
    },
    close() {
      notifState.open = false;
      renderNotifCenter();
    },
    refresh: renderNotifCenter,
    setTab(nextTab) {
      notifState.tab = nextTab === "erros" ? "erros" : "avisos";
      try { localStorage.setItem(NOTIF_TAB_KEY, notifState.tab); } catch (_) {}
      renderNotifCenter();
    },
    pushItem(item) {
      return pushNotifFeed(item);
    },
    getItems() {
      return notifFeed.slice();
    },
    clearErrors() {
      window.SCONT_ERRORS?.clear?.();
      renderNotifCenter({ silent: true });
    },
    toggleErrorDetail(id, open) {
      if (open) notifState.errorDetails.add(id);
      else notifState.errorDetails.delete(id);
    },
    openError(id) {
      notifState.open = false;
      renderNotifCenter();
      const err = errorState.items.find((x) => x.id === id);
      const action = err && err.action;
      if (!action || !action.type) return;
      if (action.type === "job") {
        const job = cs.jobs.find((x) => String(x.id) === String(action.value));
        if (job) openSheet({ type: "job", data: job });
        else toast("Detalhes desta operação não estão mais disponíveis na fila.");
      } else if (action.type === "process") {
        window.openProcessByNrDoc?.(String(action.value));
      } else if (action.type === "tab") {
        window.switchTab?.(action.value);
      } else if (action.type === "empenhos") {
        window.SCONT_SILOMS_HUB?.openEmpenhosMovs?.();
      } else if (action.type === "sigadaer") {
        window.SCONT_SIGADAER_HUB?.openDoc?.(String(action.value));
      } else if (action.type === "evento") {
        window.SCONT_EVENTOS?.openEventOrAlert?.(action.value);
      } else if (action.type === "feed") {
        this.openFeedItem(action.value);
      }
    },
    openFeedItem(id) {
      notifState.open = false;
      renderNotifCenter();
      const item = notifFeed.find((x) => x.id === id);
      const action = item && item.action;
      if (!action || !action.type) return;
      if (action.type === "process") {
        window.openProcessByNrDoc?.(String(action.value));
      } else if (action.type === "job") {
        this.openJob(action.value);
      } else if (action.type === "tab") {
        window.switchTab?.(action.value);
      } else if (action.type === "cockpit") {
        window.switchTab?.("cockpit");
      } else if (action.type === "empenhos") {
        window.SCONT_SILOMS_HUB?.openEmpenhosMovs?.();
      } else if (action.type === "sigadaer") {
        window.SCONT_SIGADAER_HUB?.openDoc?.(String(action.value));
      } else if (action.type === "evento") {
        window.SCONT_EVENTOS?.openEventOrAlert?.(action.value);
      }
    },
    openJob(id) {
      notifState.open = false;
      renderNotifCenter();
      const job = cs.jobs.find((x) => x.id === id);
      if (job) openSheet({ type: "job", data: job });
    },
    cancel(id) {
      cancelJob(id);
    },
    openDiligencias() {
      notifState.open = false;
      renderNotifCenter();
      if (window.SCONT_SILOMS_HUB) window.SCONT_SILOMS_HUB.openDiligencias();
    },
    openEvento(keyOrId) {
      notifState.open = false;
      renderNotifCenter();
      if (window.SCONT_EVENTOS && typeof window.SCONT_EVENTOS.openEventOrAlert === "function") {
        window.SCONT_EVENTOS.openEventOrAlert(keyOrId);
      } else if (window.SCONT_SILOMS_HUB) {
        window.SCONT_SILOMS_HUB.openDiligencias();
      }
    },
  };

  /* ==========================================================================
     MODAL SOBREPOSTO EMBUTIDO: LOGIN SIGADAER INDIVIDUAL POR USUÁRIO
     ========================================================================== */
  const sigAuthModal = {
    open: false,
    phase: "form", // form | submitting | waiting | success | error
    source: "",
    autoSync: false,
    username: "",
    showPassword: false,
    jobId: "",
    errorText: "",
    rawError: "",
    funcaoAtiva: "",
    userLabel: "",
    pollTimer: null,
    pollCount: 0,
    autoCloseTimer: null,
    onSuccess: null,
  };

  function clearSigAuthTimers() {
    if (sigAuthModal.pollTimer) { clearTimeout(sigAuthModal.pollTimer); sigAuthModal.pollTimer = null; }
    if (sigAuthModal.autoCloseTimer) { clearTimeout(sigAuthModal.autoCloseTimer); sigAuthModal.autoCloseTimer = null; }
  }

  function ensureSigAuthPortal() {
    let portal = document.getElementById("ck-sigadaer-auth-portal");
    if (!portal) {
      portal = document.createElement("div");
      portal.id = "ck-sigadaer-auth-portal";
      document.body.appendChild(portal);
    }
    return portal;
  }

  function syncSigAuthBodyLock() {
    if (window.SCONT_OVERLAYS?.syncLocks) {
      window.SCONT_OVERLAYS.syncLocks();
    } else {
      document.body.style.overflow = sigAuthModal.open ? "hidden" : "";
    }
  }

  function closeSigadaerAuthModal() {
    clearSigAuthTimers();
    const passEl = document.getElementById("sg-auth-pass");
    if (passEl) passEl.value = "";
    sigAuthModal.open = false;
    sigAuthModal.phase = "form";
    sigAuthModal.showPassword = false;
    sigAuthModal.jobId = "";
    sigAuthModal.errorText = "";
    sigAuthModal.rawError = "";
    sigAuthModal.pollCount = 0;
    const portal = document.getElementById("ck-sigadaer-auth-portal");
    if (portal) portal.innerHTML = "";
    syncSigAuthBodyLock();
  }

  function openSigadaerAuthModal(opts = {}) {
    clearSigAuthTimers();
    sigAuthModal.open = true;
    sigAuthModal.phase = "form";
    sigAuthModal.source = String(opts.source || "");
    sigAuthModal.autoSync = Boolean(opts.autoSync);
    sigAuthModal.showPassword = false;
    sigAuthModal.jobId = "";
    sigAuthModal.errorText = "";
    sigAuthModal.rawError = "";
    sigAuthModal.funcaoAtiva = "";
    sigAuthModal.userLabel = getCurrentUserLabel();
    sigAuthModal.onSuccess = typeof opts.onSuccess === "function" ? opts.onSuccess : null;
    if (typeof opts.username === "string") sigAuthModal.username = opts.username;
    renderSigAuthModal();
    syncSigAuthBodyLock();
    window.setTimeout(() => {
      const targetId = sigAuthModal.username ? "sg-auth-pass" : "sg-auth-user";
      const el = document.getElementById(targetId);
      if (el && typeof el.focus === "function") el.focus();
    }, 60);
  }

  function mapSigAuthFailure(summary, rawErr) {
    const reason = String(summary?.reason || "").toLowerCase();
    const low = String(rawErr || "").toLowerCase();
    if (reason === "invalid_credentials" || low.includes("recusados")) {
      return "Usuário ou senha recusados pelo SIGADAER. Confira suas credenciais e tente novamente.";
    }
    if (reason === "credentials_required") {
      return "Informe seu CPF ou usuário e sua senha do SIGADAER.";
    }
    if (reason === "session_check_failed") {
      return "O acesso foi enviado, mas o SIGADAER não liberou uma sessão válida. Tente novamente.";
    }
    if (reason === "auth_error") {
      return "Não foi possível concluir o login no SIGADAER. Verifique a rede interna e tente novamente.";
    }
    return diagnoseError(rawErr, { plugin: "sigadaer", action: "auth" })?.text
      || "Não foi possível renovar sua sessão no SIGADAER. Tente novamente.";
  }

  function handleSigAuthJobUpdate(job) {
    if (!job || job.plugin !== "sigadaer" || job.action !== "auth") return false;
    if (!sigAuthModal.open || !sigAuthModal.jobId || String(job.id) !== String(sigAuthModal.jobId)) {
      return false;
    }
    const st = String(job.status || "").toLowerCase();
    const summary = job.result_summary || job.preview_summary || {};
    if (st === "pending" || st === "claimed" || st === "running") {
      sigAuthModal.phase = "waiting";
      renderSigAuthModal();
      return true;
    }
    clearSigAuthTimers();
    if (st === "completed" && summary.ok !== false) {
      sigAuthModal.phase = "success";
      sigAuthModal.funcaoAtiva = String(summary.funcao_ativa || "");
      const label = sigAuthModal.userLabel || getCurrentUserLabel();
      sigAuthModal.errorText = "";
      sigAuthModal.rawError = "";
      if (cs.agent && cs.agent.session_health && typeof cs.agent.session_health === "object") {
        cs.agent.session_health.sigadaer = {
          ...(cs.agent.session_health.sigadaer || {}),
          ok: true,
          reason: null,
          funcao_ativa: sigAuthModal.funcaoAtiva || cs.agent.session_health.sigadaer?.funcao_ativa || "",
        };
      }
      renderSigAuthModal();
      pushToast({
        group: "sigadaer_auth_ok",
        title: `Sessão SIGADAER renovada para ${label}`,
        detail: sigAuthModal.funcaoAtiva ? `Perfil ativo: ${sigAuthModal.funcaoAtiva}` : "Pronto para sincronizar seus expedientes.",
        level: "ok",
        ttl: 4200,
      });
      if (window.SCONT_SIGADAER_HUB && typeof window.SCONT_SIGADAER_HUB.applyAuthSuccess === "function") {
        window.SCONT_SIGADAER_HUB.applyAuthSuccess(summary, { autoSync: sigAuthModal.autoSync });
      }
      if (typeof sigAuthModal.onSuccess === "function") {
        try { sigAuthModal.onSuccess(summary); } catch {}
      }
      sigAuthModal.autoCloseTimer = setTimeout(() => {
        if (sigAuthModal.open && sigAuthModal.phase === "success") closeSigadaerAuthModal();
      }, 1700);
      return true;
    }
    if (st === "cancelled") {
      sigAuthModal.phase = "error";
      sigAuthModal.jobId = "";
      sigAuthModal.errorText = "Login cancelado antes da confirmação.";
      sigAuthModal.rawError = "";
      renderSigAuthModal();
      return true;
    }
    if (st === "failed" || st === "expired" || summary.ok === false) {
      sigAuthModal.phase = "error";
      sigAuthModal.jobId = "";
      sigAuthModal.rawError = String(job.error_message || summary.reason || "");
      sigAuthModal.errorText = mapSigAuthFailure(summary, job.error_message);
      renderSigAuthModal();
      return true;
    }
    return false;
  }

  function scheduleSigAuthPoll(jobId) {
    if (!sigAuthModal.open || !jobId || String(sigAuthModal.jobId) !== String(jobId) || !sb()) return;
    sigAuthModal.pollCount += 1;
    if (sigAuthModal.pollCount > 75) {
      sigAuthModal.phase = "error";
      sigAuthModal.jobId = "";
      sigAuthModal.errorText = "A estação local demorou além do esperado para confirmar o login. Tente novamente.";
      sigAuthModal.rawError = "";
      renderSigAuthModal();
      return;
    }
    const delay = sigAuthModal.pollCount <= 10 ? 1100 : 2000;
    sigAuthModal.pollTimer = setTimeout(async () => {
      if (!sigAuthModal.open || String(sigAuthModal.jobId) !== String(jobId)) return;
      try {
        const { data, error } = await sb().from("cockpit_jobs").select("*").eq("id", jobId).single();
        if (!error && data) {
          handleSigAuthJobUpdate(data);
          if (["completed", "failed", "cancelled", "expired"].includes(String(data.status || "").toLowerCase())) {
            return;
          }
        }
      } catch {}
      scheduleSigAuthPoll(jobId);
    }, delay);
  }

  async function submitSigAuthForm(e) {
    if (e) e.preventDefault();
    if (!sigAuthModal.open || sigAuthModal.phase === "submitting" || sigAuthModal.phase === "waiting") return;
    const userEl = document.getElementById("sg-auth-user");
    const passEl = document.getElementById("sg-auth-pass");
    const username = String(userEl?.value || sigAuthModal.username || "").trim();
    let password = String(passEl?.value || "");
    sigAuthModal.username = username;

    if (!username || !password) {
      sigAuthModal.phase = "error";
      sigAuthModal.errorText = "Preencha seu CPF ou usuário e sua senha do SIGADAER.";
      sigAuthModal.rawError = "";
      renderSigAuthModal();
      return;
    }
    if (!cs.authorized || !cs.userId || !sb()) {
      password = "";
      if (passEl) passEl.value = "";
      sigAuthModal.phase = "error";
      sigAuthModal.errorText = "Sua sessão do Hub precisa estar ativa para autenticar no SIGADAER.";
      sigAuthModal.rawError = "";
      renderSigAuthModal();
      return;
    }

    // Limpa o campo de senha imediatamente para nunca manter o valor exposto em tela
    if (passEl) passEl.value = "";
    sigAuthModal.phase = "submitting";
    sigAuthModal.errorText = "";
    sigAuthModal.rawError = "";
    sigAuthModal.pollCount = 0;
    renderSigAuthModal();

    try {
      const localId = await detectLocalAgent(true);
      const authParams = {
        auth_mode: "credentials",
        user_id: cs.userId,
        username,
        password,
      };
      if (localId) authParams.preferred_agent_id = localId;
      password = "";
      const { data, error } = await sb()
        .from("cockpit_jobs")
        .insert({
          created_by: cs.userId,
          plugin: "sigadaer",
          action: "auth",
          mode: "read_only",
          params: authParams,
        })
        .select("id,status,plugin,action,created_by,created_at,result_summary,preview_summary,error_message")
        .single();
      authParams.password = "";
      if (error) throw error;
      if (!data?.id) throw new Error("Solicitação de login não registrada.");
      sigAuthModal.jobId = String(data.id);
      sigAuthModal.phase = "waiting";
      renderSigAuthModal();
      scheduleSigAuthPoll(sigAuthModal.jobId);
    } catch (err) {
      password = "";
      sigAuthModal.phase = "error";
      sigAuthModal.jobId = "";
      sigAuthModal.rawError = String(err?.message || err || "");
      sigAuthModal.errorText = diagnoseError(sigAuthModal.rawError, { plugin: "sigadaer", action: "auth" })?.text
        || "Não foi possível enviar o login para a estação local. Tente novamente.";
      renderSigAuthModal();
    }
  }

  function renderSigAuthModal() {
    if (!sigAuthModal.open) return;
    const portal = ensureSigAuthPortal();
    const isBusy = sigAuthModal.phase === "submitting" || sigAuthModal.phase === "waiting";
    const isSuccess = sigAuthModal.phase === "success";
    const isError = sigAuthModal.phase === "error";
    const userLabel = sigAuthModal.userLabel || getCurrentUserLabel();
    const eyeIcon = sigAuthModal.showPassword
      ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
      : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;

    portal.innerHTML = `
      <div class="sg-modal-backdrop sg-auth-backdrop" id="sg-auth-backdrop">
        <div class="sg-modal-sheet sg-auth-sheet" role="dialog" aria-modal="true" aria-labelledby="sg-auth-title">
          <div class="sg-modal-topbar">
            <div class="sg-modal-title-group">
              <h3 class="sg-modal-title" id="sg-auth-title">Login SIGADAER</h3>
              <span class="sg-modal-sub">Sessão individual · Subseção de Contratos</span>
            </div>
            <button type="button" class="sg-close-btn" id="sg-auth-close" aria-label="Fechar">×</button>
          </div>
          <div class="sg-modal-body sg-auth-body">
            ${isSuccess ? `
              <div class="sg-auth-success" role="status">
                <div class="sg-auth-success-ico" aria-hidden="true">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
                <strong>Sessão SIGADAER renovada para ${esc(userLabel)}</strong>
                <span>${sigAuthModal.funcaoAtiva ? `Perfil ativo: ${esc(sigAuthModal.funcaoAtiva)}` : "Credenciais validadas com sucesso. A sincronização continuará automaticamente."}</span>
                <button type="button" class="ck-btn primary" id="sg-auth-done-btn" style="margin-top:8px;">Concluir</button>
              </div>
            ` : `
              <div class="sg-auth-notice">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                <span>Suas credenciais são usadas apenas neste momento para autenticar a sessão individual de <strong>${esc(userLabel)}</strong> e nunca ficam salvas em tela ou no navegador.</span>
              </div>

              ${isError ? `
                <div class="sg-auth-err" role="alert">
                  <strong>Não foi possível entrar no SIGADAER</strong>
                  <span>${esc(sigAuthModal.errorText)}</span>
                  ${sigAuthModal.rawError ? `
                    <details class="ck-debug-box sg-auth-debug">
                      <summary>Erro técnico</summary>
                      <div class="ck-log-line error" style="margin-top:6px;">
                        <div class="ck-log-msg">${esc(sigAuthModal.rawError)}</div>
                      </div>
                      <button type="button" class="ck-btn quiet" id="sg-auth-copy-raw" style="margin-top:6px;">Copiar erro técnico</button>
                    </details>
                  ` : ""}
                </div>
              ` : ""}

              ${isBusy ? `
                <div class="sg-auth-status" role="status">
                  <span class="sg-auth-spinner" aria-hidden="true"></span>
                  <div>
                    <strong>${sigAuthModal.phase === "submitting" ? "Enviando credenciais com segurança…" : "Validando sessão no SIGADAER…"}</strong>
                    <span>Aguarde alguns segundos. Esta janela será fechada automaticamente após a confirmação.</span>
                  </div>
                </div>
              ` : ""}

              <form id="sg-auth-form" class="sg-auth-form" autocomplete="off">
                <label class="sg-auth-field">
                  <span>CPF ou usuário</span>
                  <input id="sg-auth-user" class="ck-input" type="text" name="sigadaer_user" autocomplete="username" inputmode="text" placeholder="Digite seu CPF ou login do SIGADAER" value="${esc(sigAuthModal.username)}" ${isBusy ? "disabled" : ""} required />
                </label>
                <label class="sg-auth-field">
                  <span>Senha</span>
                  <div class="sg-auth-pass-wrap">
                    <input id="sg-auth-pass" class="ck-input" type="${sigAuthModal.showPassword ? "text" : "password"}" name="sigadaer_password" autocomplete="current-password" placeholder="Digite sua senha do SIGADAER" ${isBusy ? "disabled" : ""} required />
                    <button type="button" class="sg-auth-eye" id="sg-auth-eye-btn" aria-label="${sigAuthModal.showPassword ? "Ocultar senha" : "Mostrar senha"}" aria-pressed="${sigAuthModal.showPassword ? "true" : "false"}" ${isBusy ? "disabled" : ""}>${eyeIcon}</button>
                  </div>
                </label>
                <div class="sg-auth-actions">
                  <button type="button" class="ck-btn" id="sg-auth-cancel-btn">Cancelar</button>
                  <button type="submit" class="ck-btn primary" id="sg-auth-submit-btn" ${isBusy ? "disabled" : ""}>${isBusy ? "Validando…" : (isError ? "Tentar novamente" : "Entrar no SIGADAER")}</button>
                </div>
              </form>
            `}
          </div>
        </div>
      </div>
    `;

    const backdrop = portal.querySelector("#sg-auth-backdrop");
    if (backdrop) {
      backdrop.onclick = (ev) => {
        if (ev.target === backdrop) closeSigadaerAuthModal();
      };
    }
    const closeBtn = portal.querySelector("#sg-auth-close");
    if (closeBtn) closeBtn.onclick = closeSigadaerAuthModal;
    const cancelBtn = portal.querySelector("#sg-auth-cancel-btn");
    if (cancelBtn) cancelBtn.onclick = closeSigadaerAuthModal;
    const doneBtn = portal.querySelector("#sg-auth-done-btn");
    if (doneBtn) doneBtn.onclick = closeSigadaerAuthModal;
    const copyRawBtn = portal.querySelector("#sg-auth-copy-raw");
    if (copyRawBtn) copyRawBtn.onclick = () => copyText(sigAuthModal.rawError, "Erro técnico copiado");
    const userInput = portal.querySelector("#sg-auth-user");
    if (userInput) userInput.oninput = () => { sigAuthModal.username = userInput.value; };
    const eyeBtn = portal.querySelector("#sg-auth-eye-btn");
    if (eyeBtn) {
      eyeBtn.onclick = () => {
        sigAuthModal.showPassword = !sigAuthModal.showPassword;
        const p = portal.querySelector("#sg-auth-pass");
        if (p) p.type = sigAuthModal.showPassword ? "text" : "password";
        eyeBtn.setAttribute("aria-pressed", sigAuthModal.showPassword ? "true" : "false");
        eyeBtn.setAttribute("aria-label", sigAuthModal.showPassword ? "Ocultar senha" : "Mostrar senha");
        eyeBtn.innerHTML = sigAuthModal.showPassword
          ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
          : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
      };
    }
    const form = portal.querySelector("#sg-auth-form");
    if (form) form.onsubmit = submitSigAuthForm;
  }

  window.SCONT_COCKPIT = {
    init, teardown, refresh, ensureTabMounted, render, afterRender, openCmd, closeCmd, toggleCmd, closeSheet,
    openSigadaerAuthModal, closeSigadaerAuthModal,
    isSigadaerAuthModalOpen: () => Boolean(sigAuthModal.open),
    openDrawer: () => openSheet({ type: "station" }),
    isVerifyMenuOpen: () => Boolean(cs.verifyMenuOpen),
    isCmdOpen: () => Boolean(cs.cmdOpen),
    closeVerifyMenu() {
      if (!cs.verifyMenuOpen) return;
      cs.verifyMenuOpen = false;
      syncVerifyMobilePortal();
      if (host().ui?.tab === "cockpit") rerender();
    },
    resetToHome() {
      closeSheet();
      closeCmd();
      cs.verifyMenuOpen = false;
      syncVerifyMobilePortal();
      cs.view = "inbox";
      cs.mobileLevel = "home";
      cs.mobileQueueSection = null;
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        cs.selectedAlertKey = null;
      }
      if (host().ui?.tab === "cockpit") rerender();
    },
    isAuthorized: () => cs.authorized,
    getCabineConnectionState: computeCabineConnectionState,
    refreshCabineIndicator: updateTabDot,
    getOverviewPendingJobs() {
      return getWaitingJobs().map((j) => ({
        id: j.id,
        plugin: j.plugin,
        action: j.action,
        title: jobTitle(j),
        count: dedupeItems(Array.isArray(j.preview_items) ? j.preview_items : []).length,
        created_at: j.created_at,
      }));
    },
    enqueueSyncHub(modules = "all") {
      return enqueueJob("siloms", "sync_hub", "read_only", { modules, headless: cs.form.headless }, {
        toastTitle: "Sincronizando módulos do SILOMS",
        toastDetail: "Contratos, Empenhos, Liquidação e Crédito Disponível atualizando em segundo plano…",
      });
    },
    enqueueZimbraDraft({ para, assunto, corpo }) {
      return enqueueJob("zimbra", "draft_send", "execute", { para, assunto, corpo, headless: cs.form.headless }, {
        toastTitle: `Enviando diligência para ${para}`,
        toastDetail: "Acompanhe a situação na Central de Notificações (sino no topo).",
      });
    },
    enqueueSigadaerJob(action, params = {}, opts = {}) {
      const mode = opts.mode || "read_only";
      return enqueueJob("sigadaer", action, mode, params, {
        background: action === "auth" ? false : true,
        ...opts,
      });
    },
  };

  /* ==========================================================================
     NOVA TELA DE SOLICITAÇÃO DE EMPENHO, REFORÇO E ANULAÇÃO (+ Novo -> Empenho)
     ========================================================================== */
  const empModalState = {
    open: false,
    tipo: "empenho", // empenho | reforco | anulacao
    contratos: [],
    empenhos: [],
    creditos: [],
    dataLoaded: false,
    loadingData: false,
    contractOpen: false,
    contractQuery: "",
    selectedContratoNum: "",
    creditoOpen: false,
    creditoQuery: "",
    neOpen: false,
    neQuery: "",
    // Campos reais do SILOMS (aqs08040wse e aqs05056w)
    ugRequisitante: "BASM",
    projeto: "TU",
    natureza: "",
    subelemento: "",
    creditoDisponivel: "",
    linkedZeroCredito: null, // IL vinculado ao contrato que está zerado (referência, NÃO disponível)
    valor: "", // SEMPRE em branco ao trocar contrato ou tipo para evitar erro humano
    quantidadeAjuste: "",
    modoAjuste: "valor", // valor | quantidade (Reforço e Anulação)
    descricao: "",
    observacao: "",
    empenhoOrigem: "",
    identificadorOrigem: "",
    manualNeOpen: false,
    // Cache local + tabela dedicada siloms_subelementos (resposta instantânea < 50 ms)
    subelementoCache: {},
    subelementoByNd: {},
    subelementoCatalogLoaded: false,
    subelementoLookupBusy: false,
    subelementoLookupKey: "",
    subelementoLookupJobId: "",
    subelementoLookupErr: "",
    // Registros da view v_empenhos_credito_disponivel por contrato (evita truncamento)
    contractViewCache: {},
    contractViewLoading: false,
    // Metadados do preenchimento automático oficial (Fiscal, Ramal, PTA)
    obsAutoMeta: null,
    // Aviso de reaproveitamento inteligente
    prefillSource: null,
    // Andamento em tempo real (reasoning scroll e conferência)
    activeJobId: "",
    activeJobMode: "",
    activeJobStatus: "",
    reasoningCtrl: null,
    lastResult: null,
    error: "",
    busy: false,
  };

  const SUBELEMENTO_LOCAL_KEY = "scont_siloms_subelementos_v2";

  // Referência básica inicial caso o dispositivo esteja offline no primeiro acesso
  const SUBELEMENTO_FALLBACK_DESC = {
    "339039-01": "ASSINATURA DE PERIÓDICOS E ANUIDADES",
    "339039-05": "SERVIÇOS TÉCNICOS PROFISSIONAIS",
    "339039-12": "LOCAÇÃO DE MÁQUINAS E EQUIPAMENTOS",
    "339039-14": "LOCAÇÃO DE BENS MÓVEIS E OUTRAS NATUREZAS E INTANGÍVEIS",
    "339039-16": "MANUTENÇÃO E CONSERVAÇÃO DE BENS IMÓVEIS",
    "339039-17": "MANUTENÇÃO E CONSERVAÇÃO DE MÁQUINAS E EQUIPAMENTOS",
    "339039-19": "MANUTENÇÃO E CONSERVAÇÃO DE VEÍCULOS",
    "339039-25": "TAXAS DE ADMINISTRAÇÃO",
    "339039-43": "SERVIÇOS DE ENERGIA ELÉTRICA",
    "339039-44": "SERVIÇOS DE ÁGUA E ESGOTO",
    "339039-46": "SERVIÇOS DOMÉSTICOS",
    "339039-47": "SERVIÇOS DE COMUNICAÇÃO EM GERAL",
    "339039-50": "SERVIÇOS MÉDICOS-HOSPITALARES, ODONTOLÓGICOS E LABORATORIAIS",
    "339039-58": "SERVIÇOS DE TELECOMUNICAÇÕES",
    "339039-69": "SEGUROS EM GERAL",
    "339039-74": "FRETES E TRANSPORTES DE ENCOMENDAS",
    "339039-77": "VIGILÂNCIA OSTENSIVA",
    "339039-78": "LIMPEZA E CONSERVAÇÃO",
    "339039-79": "SERVIÇO DE APOIO ADMINISTRATIVO, TÉCNICO E OPERACIONAL",
    "339039-83": "SERVIÇOS DE CÓPIAS E REPRODUÇÃO DE DOCUMENTOS",
    "339039-99": "OUTROS SERVIÇOS DE TERCEIROS - PESSOA JURÍDICA",
    "339037-01": "APOIO ADMINISTRATIVO, TÉCNICO E OPERACIONAL",
    "339037-02": "LIMPEZA E CONSERVAÇÃO",
    "339037-03": "VIGILÂNCIA OSTENSIVA",
    "339037-04": "MANUTENÇÃO E CONSERVAÇÃO DE BENS IMÓVEIS",
    "339037-05": "SERVIÇOS DE COPA E COZINHA",
    "339040-01": "LOCAÇÃO DE EQUIPAMENTOS DE TIC",
    "339040-06": "LOCAÇÃO DE SOFTWARES",
    "339040-12": "MANUTENÇÃO E CONSERVAÇÃO DE EQUIPAMENTOS DE TIC",
    "339040-13": "COMUNICAÇÃO DE DADOS E REDES EM GERAL",
    "339030-01": "COMBUSTÍVEIS E LUBRIFICANTES AUTOMOTIVOS",
    "339030-07": "GÊNEROS DE ALIMENTAÇÃO",
    "339030-24": "MATERIAL PARA MANUTENÇÃO DE BENS IMÓVEIS",
    "339030-39": "MATERIAL PARA MANUTENÇÃO DE VEÍCULOS",
  };

  function empIndexSubelementoMap(mapObj) {
    if (!mapObj || typeof mapObj !== "object") return;
    const byNd = empModalState.subelementoByNd || {};
    Object.entries(mapObj).forEach(([k, desc]) => {
      const m = String(k || "").match(/^(\d{6})-(\d{2})$/);
      const d = String(desc || "").trim();
      if (!m || !d) return;
      const nd = m[1];
      const sub = m[2];
      empModalState.subelementoCache[`${nd}-${sub}`] = d;
      if (!byNd[nd]) byNd[nd] = {};
      byNd[nd][sub] = d;
    });
    empModalState.subelementoByNd = byNd;
  }

  function empLoadLocalSubelementoCache() {
    try {
      const raw = localStorage.getItem(SUBELEMENTO_LOCAL_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          empIndexSubelementoMap(parsed.map || parsed);
        }
      }
    } catch {}
  }

  function empSaveLocalSubelementoCache() {
    try {
      localStorage.setItem(SUBELEMENTO_LOCAL_KEY, JSON.stringify({
        ts: Date.now(),
        map: empModalState.subelementoCache || {},
      }));
    } catch {}
  }

  async function empRefreshSubelementosFromSupabase(silent = true) {
    if (!sb()) return;
    try {
      const allRows = [];
      for (let from = 0; from < 4000; from += 1000) {
        const r = await sb()
          .from("siloms_subelementos")
          .select("nd,codigo,descricao")
          .order("nd", { ascending: true })
          .order("codigo", { ascending: true })
          .range(from, from + 999);
        if (r.error || !Array.isArray(r.data)) break;
        allRows.push(...r.data);
        if (r.data.length < 1000) break;
      }
      if (allRows.length > 0) {
        const nextMap = {};
        allRows.forEach((row) => {
          const nd = String(row.nd || "").replace(/\D+/g, "");
          const cod = String(row.codigo || "").replace(/\D+/g, "").padStart(2, "0");
          const desc = String(row.descricao || "").trim();
          if (nd.length === 6 && cod.length === 2 && desc) {
            nextMap[`${nd}-${cod}`] = desc;
          }
        });
        empIndexSubelementoMap(nextMap);
        empModalState.subelementoCatalogLoaded = true;
        empSaveLocalSubelementoCache();
        if (!silent || empModalState.open) {
          empUpdateSubelementoDatalistDom();
          empUpdateSubelementoBoxDom();
        }
      }
    } catch (err) {
      if (!silent) console.warn("siloms_subelementos load:", err);
    }
  }

  function empRenderSubelementoDatalistOptions(nd) {
    const ndClean = String(nd || "").replace(/\D+/g, "");
    if (ndClean.length !== 6) return "";
    const merged = {};
    Object.entries(SUBELEMENTO_FALLBACK_DESC).forEach(([k, v]) => {
      if (k.startsWith(`${ndClean}-`)) merged[k.slice(7)] = v;
    });
    const fromCat = empModalState.subelementoByNd?.[ndClean] || {};
    Object.assign(merged, fromCat);
    return Object.keys(merged)
      .filter((code) => code !== "00")
      .sort()
      .map((code) => `<option value="${esc(code)}">${esc(code)} · ${esc(merged[code])}</option>`)
      .join("");
  }

  function empUpdateSubelementoDatalistDom() {
    const dl = document.getElementById("emp-sub-datalist");
    if (!dl) return;
    dl.innerHTML = empRenderSubelementoDatalistOptions(empModalState.natureza);
  }

  function empCleanObjetoDescricao(c) {
    if (!c) return "";
    let txt = String(c.objeto || c.raw?.Objeto || c.raw?.["Descrição"] || "").trim();
    if (!txt) return "";
    txt = txt
      .replace(/[\r\n\t]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.;:)])/g, "$1")
      .replace(/\(\s+/g, "(")
      .replace(/\s+-\s+/g, " - ")
      .trim();
    return txt;
  }

  const FISCAL_POSTO_RE = /^(TB|MB|BR|CEL|TC|TEN\s*CEL|MAJ|CAP|1[º°]?T|2[º°]?T|1[º°]?\s*TEN|2[º°]?\s*TEN|TEN|ASP|SO|1S|2S|3S|1[º°]?\s*SGT|2[º°]?\s*SGT|3[º°]?\s*SGT|SGT|CB|SD|CV|SC)\b/i;
  const FISCAL_QUADRO_STOP = new Set([
    "QOFOT", "QOCON", "QSCON", "QOAV", "QOINT", "QOENG", "QOMED", "QODENT", "QOFARM",
    "QOE", "QOA", "QSS", "QESA", "QTA", "ADM", "ENF", "DENT", "BLG", "SED", "STB", "PSC",
    "BMA", "TET", "TEE", "TIN", "SAD", "TAD", "TEF", "SEF", "SEL", "INF", "SEM", "TEM",
    "SJU", "MED", "FIS", "NUT", "FON", "EST", "ANV", "CCO", "SVA", "BCO", "BET", "BMB",
    "BEI", "BFT", "BMT", "SDE", "SGS", "SLB", "SMU", "SIN", "SARAM", "FISCAL", "TITULAR",
    "SUBSTITUTO", "GESTOR", "PRESIDENTE",
  ]);

  function empNormalizePostoGrad(rawPosto) {
    const p = String(rawPosto || "").trim().toUpperCase().replace(/[º°]/g, "").replace(/\s+/g, " ");
    if (!p) return "";
    if (p === "1 TEN" || p === "1TEN" || p === "1T") return "1T";
    if (p === "2 TEN" || p === "2TEN" || p === "2T") return "2T";
    if (p === "TEN CEL" || p === "TC") return "TC";
    if (p === "1 SGT" || p === "1SGT" || p === "1S") return "1S";
    if (p === "2 SGT" || p === "2SGT" || p === "2S") return "2S";
    if (p === "3 SGT" || p === "3SGT" || p === "3S") return "3S";
    return p;
  }

  function empFormatFiscalName(rawName) {
    let s = String(rawName || "").trim();
    if (!s) return "";
    s = s
      .replace(/\bSARAM\s*[:#-]?\s*\d+\b/gi, "")
      .replace(/[-–—]\s*(Fiscal|Titular|Substituto|Gestor|Presidente).*$/i, "")
      .replace(/\b\d{5,}\b/g, "")
      .replace(/[-–—/]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (!s) return "";
    const mPosto = s.match(FISCAL_POSTO_RE);
    let posto = "";
    let rest = s;
    if (mPosto) {
      posto = empNormalizePostoGrad(mPosto[1]);
      rest = s.slice(mPosto[0].length).trim();
    }
    const tokens = rest.split(/\s+/).filter(Boolean);
    const cleanedTokens = [];
    let strippingQuadros = Boolean(posto);
    for (const tok of tokens) {
      const up = tok.toUpperCase().replace(/[^A-ZÀ-Ý]/g, "");
      if (strippingQuadros && FISCAL_QUADRO_STOP.has(up)) continue;
      strippingQuadros = false;
      cleanedTokens.push(tok.toUpperCase());
    }
    let guerra = cleanedTokens.join(" ").trim();
    // Se vier nome completo (> 3 palavras), compacta para Nome + Último Sobrenome (ex.: DE OLIVEIRA)
    if (cleanedTokens.length >= 4) {
      const last = cleanedTokens[cleanedTokens.length - 1];
      const prev = cleanedTokens[cleanedTokens.length - 2];
      const preps = new Set(["DE", "DA", "DO", "DAS", "DOS", "E"]);
      guerra = preps.has(prev) ? `${prev} ${last}` : `${cleanedTokens[0]} ${last}`;
    }
    return [posto, guerra].filter(Boolean).join(" ").trim();
  }

  function empResolveFiscalInteligente(c, comissoes = []) {
    if (!c) return "";
    const meta = c.meta_gestao || {};
    // 1) Fiscal titular direto da gestão (já no padrão Posto + Nome de Guerra)
    const directTit = empFormatFiscalName(meta.fiscal_titular || "");
    if (directTit) return directTit;

    // 2) Membros consolidados da comissão (Gestor Titular / Presidente -> Substituto)
    const membros = Array.isArray(meta.comissao_membros) ? meta.comissao_membros : [];
    const pickMembro = (re) => membros.find((m) => re.test(String(m?.papel || "")));
    const mTit = pickMembro(/gestor\s*titular|presidente(?!\s*subst)/i);
    if (mTit) {
      const fmt = empFormatFiscalName(mTit.guerra || mTit.nome || "");
      if (fmt) return fmt;
    }

    // 3) Fiscal substituto se não houver titular
    const directSub = empFormatFiscalName(meta.fiscal_substituto || "");
    if (directSub) return directSub;
    const mSub = pickMembro(/substituto/i);
    if (mSub) {
      const fmt = empFormatFiscalName(mSub.guerra || mSub.nome || "");
      if (fmt) return fmt;
    }

    // 4) Comissão SILOMS (integrantes ativos ou tabela siloms_contrato_comissoes)
    const ativos = [
      ...(Array.isArray(meta.comissao_siloms?.integrantes_ativos) ? meta.comissao_siloms.integrantes_ativos : []),
      ...(Array.isArray(comissoes) ? comissoes.filter((x) => x && x.ativo !== false) : []),
    ];
    const pickAtivo = (re) => ativos.find((a) => re.test(String(a?.tipo_funcao || "")));
    const aTit = pickAtivo(/^presidente$|^gestor/i) || pickAtivo(/presidente\s*substituto/i) || ativos[0];
    if (aTit?.nome) {
      return empFormatFiscalName(aTit.nome);
    }
    return "";
  }

  function empExtractRamalFromText(text) {
    const s = String(text || "");
    if (!s) return "";
    // 1) Padrão explícito RAMAL 3529 / RAMAL:3321 / Ramal - 3504
    const mRamal = s.match(/\bRAMAL\s*[:#\-–.]*\s*(\d{3,5})\b/i);
    if (mRamal) return mRamal[1];
    // 2) Padrão CONTATO / TEL / FONE: (55)3220-3443 -> 3443
    const mTel = s.match(/\b(?:CONTATO|TEL(?:EFONE)?|FONE)\s*[:\-–.]*\s*(?:\(\d{2}\)\s*)?(?:3220[-\s]?)?(\d{4})\b/i);
    if (mTel) return mTel[1];
    // 3) Padrão "<POSTO> <NOME> 3517" (evitando anos 19xx/20xx)
    const mPostoNum = s.match(/\b(?:CEL|TC|MAJ|CAP|1T|2T|TEN|ASP|SO|1S|2S|3S|SGT|CB|SD)\s+[A-ZÀ-Ý]{2,}(?:\s+[A-ZÀ-Ý]{2,})?\s+(\d{4})\b/i);
    if (mPostoNum && !/^(?:19|20)\d{2}$/.test(mPostoNum[1])) return mPostoNum[1];
    return "";
  }

  function empExtractCodigoPtaFromText(text) {
    const s = String(text || "").replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
    if (!s) return "";

    // 1) Código anual PTA: 2 dígitos do ano (20-39) + 2 a 5 letras + 2 a 5 dígitos (ex.: 25LOG029, 26SAU079, 27EIE055)
    // Exclui códigos de documento/NE do SILOMS (26NE..., 26NC..., 26SA9..., 26OB..., 26NL...)
    const annualRe = /\b((?:2\d|3\d)[A-Z]{2,5}\d{2,5})\b/gi;
    let m;
    while ((m = annualRe.exec(s)) !== null) {
      const tok = m[1].toUpperCase();
      if (/^\d{2}(?:NE|NC|OB|NL|NS|PF|SA9)\d+$/i.test(tok)) continue;
      return tok;
    }

    // 2) EXTRA PTA e variações (EXTRA PTA, EXTRA-PTA, EXTRAPTA, EXTRA CODIGO PTA, EXTRA PLANO DE AÇÃO), preservando complemento útil
    const extraRe = /\b(EXTRA[\s\-]*PTA|EXTRA\s+(?:C[ÓO]DIGO\s+)?PTA|EXTRA\s+PLANO\s+DE\s+A[ÇC][ÃA]O)(?:\s*[-–:]\s*([^.,;\-–]+)|\s+\(([^)]+)\))?/i;
    const me = s.match(extraRe);
    if (me) {
      const base = "EXTRA PTA";
      const compDash = String(me[2] || "").trim();
      const compPar = String(me[3] || "").trim();
      const comp = compDash || compPar;
      const isNoise = /^(?:N[ÃA]O\s+POSSUI\s+C[ÓO]DIGO|SOLICITANTE|RESPONS[ÁA]VEL|RAMAL|FISCAL|TIPO\s+DE|EMPENHO|APL\b|CONTATO|OF[ÍI]CIO)/i.test(comp);
      if (comp && !isNoise) {
        return compPar ? `${base} (${comp.toUpperCase()})` : `${base} ${comp.toUpperCase()}`;
      }
      return base;
    }

    return "";
  }

  function empBuildObservacaoOficial({ contrato, linkedRecords = [], comissoes = [] }) {
    const fiscal = empResolveFiscalInteligente(contrato, comissoes);
    let ramal = "";
    let pta = "";

    // Busca no histórico da última solicitação / reforço / empenho do mesmo contrato (mais recente primeiro)
    for (const rec of (linkedRecords || [])) {
      const obsTxt = empExtractObs(rec);
      if (!obsTxt) continue;
      if (!ramal) ramal = empExtractRamalFromText(obsTxt);
      if (!pta) pta = empExtractCodigoPtaFromText(obsTxt);
      if (ramal && pta) break;
    }

    // Fallback de ramal nos meios de contato da comissão do contrato
    if (!ramal) {
      const contatos = [
        ...(Array.isArray(contrato?.meta_gestao?.comissao_siloms?.integrantes_ativos) ? contrato.meta_gestao.comissao_siloms.integrantes_ativos : []),
        ...(Array.isArray(comissoes) ? comissoes : []),
      ];
      for (const m of contatos) {
        const mc = String(m?.meio_contato || "").trim();
        if (!mc) continue;
        const r = empExtractRamalFromText(`RAMAL ${mc}`) || (mc.match(/\b3\d{3}\b/)?.[0] || "");
        if (r) { ramal = r; break; }
      }
    }

    const parts = ["APL BASM"];
    if (fiscal) parts.push(`FISCAL ${fiscal}`);
    if (ramal) parts.push(`RAMAL ${ramal}`);
    if (pta) parts.push(pta);

    return {
      text: parts.join(" "),
      fiscal,
      ramal,
      pta,
    };
  }

  function empNormContractCode(code) {
    const raw = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    const m = raw.match(/^0*(\d+)\/([A-Z0-9-]+)\/(\d{4})$/);
    if (m) return `${String(Number(m[1])).padStart(3, "0")}/${m[2]}/${m[3]}`;
    return raw;
  }

  function empExtractNdAndSub(rec) {
    if (!rec) return { nd: "", sub: "" };
    const raw = rec.raw || {};
    const ndRaw = String(rec.nd || rec.natureza || raw["N.D."] || raw["ND"] || raw["Natureza"] || "").trim();
    const subRaw = String(rec.subelemento || raw["Sb"] || raw["Subelemento"] || raw["Sub."] || raw["Sub"] || "").trim();

    let nd = "";
    let sub = "";

    const mSplit = ndRaw.match(/(\d{6})\D+(\d{1,2})/);
    if (mSplit) {
      nd = mSplit[1];
      sub = mSplit[2].padStart(2, "0");
    } else {
      const ndDig = ndRaw.replace(/\D+/g, "");
      if (ndDig.length >= 6) nd = ndDig.slice(0, 6);
      if (ndDig.length >= 8 && !sub) sub = ndDig.slice(6, 8);
    }

    const subDig = subRaw.replace(/\D+/g, "");
    if (subDig.length >= 1 && subDig.length <= 2) {
      sub = subDig.padStart(2, "0");
    }
    return { nd, sub };
  }

  function empExtractObs(rec) {
    if (!rec) return "";
    const raw = rec.raw || {};
    const candidates = [
      rec.observacao,
      rec.obs,
      raw["Obs"],
      raw["Obs Solict Empenho"],
      raw["Observação"],
      raw["Observacao"],
      raw["Justificativa"],
      raw["Historico"],
      raw["Histórico"],
    ];
    for (const v of candidates) {
      const s = String(v || "").trim();
      if (s && s !== "-" && s !== "—") return s;
    }
    return "";
  }

  function empExtractDesc(rec) {
    if (!rec) return "";
    const raw = rec.raw || {};
    const candidates = [
      rec.descricao,
      raw["Descrição"],
      raw["Descricao"],
      raw["Descrição da Requisição"],
      raw["Objeto"],
      empExtractObs(rec),
    ];
    for (const v of candidates) {
      const s = String(v || "").trim();
      if (s && s !== "-" && s !== "—") return s;
    }
    return "";
  }

  function empGetSubelementoDesc(nd, sub) {
    const ndClean = String(nd || "").replace(/\D+/g, "");
    const subClean = String(sub || "").replace(/\D+/g, "").padStart(2, "0");
    if (ndClean.length !== 6 || subClean.length !== 2) return null;
    const key = `${ndClean}-${subClean}`;
    if (empModalState.subelementoCache[key]) {
      return { key, descricao: empModalState.subelementoCache[key], source: "siloms_cache" };
    }
    if (SUBELEMENTO_FALLBACK_DESC[key]) {
      return { key, descricao: SUBELEMENTO_FALLBACK_DESC[key], source: "referencia" };
    }
    return null;
  }

  function empEvaluateSubelementoCompatibility(desc, contrato) {
    if (!desc || !contrato) return { status: "neutral", label: "Conferir descrição do subelemento" };
    const reqDesc = String(empModalState?.descricao || "").trim();
    const ndRaw = String(empModalState?.natureza || contrato?.natureza || "").trim();
    const ndText = ndRaw ? `${ndRaw} natureza de despesa` : "";
    const objNorm = normSearchText(`${contrato.objeto || ""} ${contrato.meta_gestao?.tipo_contrato || ""} ${contrato.acao || ""} ${empGetContratoEmpresa(contrato)} ${reqDesc} ${ndText}`);
    const descNorm = normSearchText(desc);
    const stop = new Set([
      "servicos", "servico", "outros", "outras", "terceiros", "terceiro", "pessoa", "juridica", "juridico", "geral",
      "material", "materiais", "para", "de", "da", "do", "das", "dos", "com", "em", "na", "no", "por", "e", "ou", "a", "o", "as", "os",
      "aquisicao", "contratacao", "fornecimento", "prestacao", "execucao", "demais", "diversos", "diversas", "unidade", "unidades", "item", "itens"
    ]);
    const words = descNorm.split(/[^a-z0-9]+/).filter(Boolean);
    const descTokens = words.filter((t) => t.length >= 4 && !stop.has(t));
    if (!descTokens.length || descNorm.includes("outros servicos")) {
      return { status: "ok", label: "Subelemento genérico compatível com serviços de terceiros", matchedBy: "generico" };
    }
    const singular = (t) => (t.length > 4 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);
    const radicalOf = (tok) => {
      const t = singular(tok);
      if (t.length >= 8) return t.slice(0, 6);
      if (t.length >= 6) return t.slice(0, 5);
      return t;
    };
    const objTokens = objNorm.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    const objRadicals = new Set(objTokens.map(radicalOf));
    const matched = descTokens.some((tok) => {
      const rt = radicalOf(tok);
      if (objNorm.includes(tok)) return true;
      if (rt.length >= 4 && objNorm.includes(rt)) return true;
      return objRadicals.has(rt);
    });
    if (matched) {
      return { status: "ok", label: "Compatível com o objeto", matchedBy: "radical" };
    }
    // Equivalências semânticas ampliadas (inclui obras/reforma/engenharia/construção/infraestrutura/edificação/paiol/adequação)
    const groups = [
      ["transport", "bagag", "frete", "veicul", "mudanc", "automov", "caminhao", "locomocao"],
      ["medic", "hospit", "saude", "clinic", "laborat", "odont", "exame", "credenci"],
      ["limpez", "conserv", "asseio", "higien", "faxina", "sanitiz", "dedetiz"],
      ["vigilanc", "seguranc", "monitor", "portar", "alarme", "cftv"],
      ["energ", "eletric", "agua", "esgot", "saneament", "gas", "combust", "lubrif", "abastec"],
      ["manutenc", "repar", "equipament", "imovel", "predial", "elevador", "ar condicionado", "conserto", "instalac"],
      ["telecom", "internet", "link", "telefoni", "dados", "rede", "software", "tic", "licenca", "sistema", "informatic", "computador", "nuvem", "suporte tecnico"],
      ["aliment", "refeic", "genero", "cozinha", "copa", "rancho"],
      ["obra", "reforma", "engenhari", "construc", "infraestrutur", "edific", "paiol", "adequac", "ampliac", "pintur", "hidraul", "alvenari", "estrutur", "telhad", "paviment", "terraplen", "projeto", "consultiv", "consultori", "laudo", "pericia"],
      ["locac", "aluguel", "imoveis", "veiculos"],
      ["terceiriz", "mao de obra", "mao obra", "servicos continuados", "apoio administrativo", "zelador", "porteiro"],
      ["consumo", "expediente", "papelari", "escritorio", "suprimento"],
      ["uniform", "vestuari", "fardament", "epi", "equipamento de protecao"],
      ["mobiliari", "moveis", "cadeira", "mesa", "armario"],
      ["impress", "grafic", "publicac", "livro", "didatic"],
    ];
    for (const grp of groups) {
      const inDesc = grp.some((k) => descNorm.includes(k));
      const inObj = grp.some((k) => objNorm.includes(k));
      if (inDesc && inObj) {
        return { status: "ok", label: "Compatível com o objeto", matchedBy: "grupo_semantico" };
      }
    }
    return { status: "warn", label: "Conferir compatibilidade com o objeto do contrato", matchedBy: "sem_evidencia" };
  }

  let _subLookupDebounce = null;
  function empScheduleSubelementoLookup(forceLive = false) {
    if (_subLookupDebounce) clearTimeout(_subLookupDebounce);
    const ndClean = String(empModalState.natureza || "").replace(/\D+/g, "");
    const subClean = String(empModalState.subelemento || "").replace(/\D+/g, "").padStart(2, "0");
    empUpdateSubelementoDatalistDom();
    if (ndClean.length !== 6 || subClean.length !== 2) {
      empModalState.subelementoLookupBusy = false;
      empModalState.subelementoLookupErr = "";
      empUpdateSubelementoBoxDom();
      return;
    }
    const key = `${ndClean}-${subClean}`;
    // Resposta instantânea (< 5 ms) via catálogo em memória + localStorage
    empUpdateSubelementoBoxDom();
    if (!forceLive && empModalState.subelementoCache[key]) {
      empModalState.subelementoLookupBusy = false;
      empModalState.subelementoLookupErr = "";
      return;
    }
    if (!cs.authorized || !sb()) return;
    if (empModalState.subelementoLookupBusy && empModalState.subelementoLookupKey === key) return;

    // Fallback assíncrono em background apenas para códigos inéditos (ou revalidação manual)
    _subLookupDebounce = setTimeout(async () => {
      empModalState.subelementoLookupBusy = true;
      empModalState.subelementoLookupKey = key;
      empModalState.subelementoLookupErr = "";
      empUpdateSubelementoBoxDom();
      try {
        // Primeiro tenta buscar diretamente na tabela siloms_subelementos antes de acionar o agente
        if (!forceLive) {
          const dbRes = await sb()
            .from("siloms_subelementos")
            .select("nd,codigo,descricao")
            .eq("nd", ndClean)
            .eq("codigo", subClean)
            .limit(1);
          if (!dbRes.error && dbRes.data?.[0]?.descricao) {
            empIndexSubelementoMap({ [key]: dbRes.data[0].descricao });
            empSaveLocalSubelementoCache();
            empModalState.subelementoLookupBusy = false;
            empUpdateSubelementoBoxDom();
            return;
          }
        }
        const job = await enqueueJob("siloms", "lookup_subelemento", "read_only", {
          natureza: ndClean,
          subelemento: subClean,
          force_live: forceLive,
        }, { silentToast: true, background: true });
        if (job && job.id) {
          empModalState.subelementoLookupJobId = job.id;
        } else {
          empModalState.subelementoLookupBusy = false;
          empUpdateSubelementoBoxDom();
        }
      } catch (_) {
        empModalState.subelementoLookupBusy = false;
        empUpdateSubelementoBoxDom();
      }
    }, forceLive ? 50 : 400);
  }

  function empRenderSubelementoFeedbackHtml() {
    const ndClean = String(empModalState.natureza || "").replace(/\D+/g, "");
    const subClean = String(empModalState.subelemento || "").replace(/\D+/g, "");
    if (ndClean.length !== 6 || subClean.length < 1) return "";
    const subPad = subClean.padStart(2, "0");
    const info = empGetSubelementoDesc(ndClean, subPad);
    const c = empGetSelectedContrato();

    if (empModalState.subelementoLookupBusy && !info) {
      return `<div class="emp-sub-feedback is-loading">Consultando descrição oficial do subelemento ${esc(ndClean)}-${esc(subPad)} no SILOMS…</div>`;
    }
    if (info) {
      const compat = empEvaluateSubelementoCompatibility(info.descricao, c);
      const srcTag = info.source === "siloms_cache" ? "SILOMS" : "Tabela SIAFI";
      return `
        <div class="emp-sub-feedback is-${esc(compat.status)}">
          <div class="emp-sub-fb-top">
            <strong>${esc(subPad)} - ${esc(info.descricao)}</strong>
            <span class="emp-sub-src">${esc(srcTag)}${empModalState.subelementoLookupBusy ? " · validando ao vivo…" : ""}</span>
          </div>
          <div class="emp-sub-fb-compat">
            <span>${esc(compat.label)}</span>
            ${!empModalState.subelementoLookupBusy && info.source !== "siloms_cache" && cs.authorized ? `
              <button type="button" class="sg-ghost-link" style="font-size:11px;padding:0;" data-emp-lookup-sub="1">Validar ao vivo no SILOMS</button>` : ""}
          </div>
        </div>`;
    }
    if (empModalState.subelementoLookupErr) {
      return `<div class="emp-sub-feedback is-warn">${esc(empModalState.subelementoLookupErr)}</div>`;
    }
    return `
      <div class="emp-sub-feedback is-neutral">
        <span>Subelemento ${esc(ndClean)}-${esc(subPad)} sem descrição em cache.</span>
        ${cs.authorized ? `<button type="button" class="sg-ghost-link" style="font-size:11px;padding:0;" data-emp-lookup-sub="1">Consultar no SILOMS</button>` : ""}
      </div>`;
  }

  function empUpdateSubelementoBoxDom() {
    const slot = document.getElementById("emp-sub-feedback-slot");
    if (!slot) return;
    slot.innerHTML = empRenderSubelementoFeedbackHtml();
    const btn = slot.querySelector("[data-emp-lookup-sub]");
    if (btn) btn.onclick = () => empScheduleSubelementoLookup(true);
  }

  const EMPENHO_PROJECTS = [
    { codigo: "TU", sigla: "GEST CRT", nome: "Gestão de Contratos" },
    { codigo: "SA", sigla: "SAUDE", nome: "Área de Saúde" },
    { codigo: "SP", sigla: "SERV PUB", nome: "Serviço Público" },
  ];

  // O CLI recebe uma vírgula explícita, inclusive para valores inteiros.
  function empDecimal(value, scale) {
    const text = String(value ?? "").trim().replace(/^R\$\s*/i, "");
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d*)?$/.test(text)) return "";
    const [whole, fraction = ""] = text.replaceAll(".", "").split(",");
    if (fraction.length > scale || !Number.isSafeInteger(Number(whole + fraction.padEnd(scale, "0")))) return "";
    return whole + "," + fraction.padEnd(scale, "0");
  }

  function empBindCurrency(el) {
    if (!el) return;
    const scale = empModalState.tipo === "empenho" ? 2 : 4;
    el.placeholder = "R$ 0," + "0".repeat(scale);
    const format = (complete) => {
      const before = el.value.slice(0, el.selectionStart).replace(/[^\d,]/g, "").length;
      const raw = el.value.trim().replace(/^R\$\s*/i, "");
      const amount = empDecimal(raw, scale);
      const valid = !raw || !!amount;
      el.setAttribute("aria-invalid", String(!valid));
      el.setCustomValidity(valid ? "" : "Use vírgula e até " + scale + " casas decimais.");
      if (valid) {
        const [whole, fraction] = (complete && amount ? amount : raw.replaceAll(".", "")).split(",");
        const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
        el.value = !raw ? "" : "R$ " + grouped + (fraction === undefined ? "" : "," + fraction);
        if (!complete) {
          let pos = 3, remaining = before;
          while (remaining && pos < el.value.length) {
            if (el.value[pos++] !== ".") remaining--;
          }
          el.setSelectionRange(pos, pos);
        }
      }
      empModalState.valor = el.value;
    };
    el.oninput = (event) => {
      // A máscara anterior deixa pontos fora de posição ao inserir um dígito.
      if ((event.inputType?.startsWith("delete") || (event.inputType === "insertText" && /^\d$/.test(event.data))) && el.value.startsWith("R$ ") && /^\d[\d.]*(,\d*)?$/.test(el.value.slice(3))) {
        const pos = el.selectionStart;
        const left = el.value.slice(0, pos).replaceAll(".", "").length;
        el.value = el.value.replaceAll(".", "");
        el.setSelectionRange(left, left);
      }
      format(false);
    };
    el.onblur = () => format(true);
  }

  function empNormDigits(v) {
    return String(v || "").replace(/\D+/g, "");
  }

  function empFmtBRL(v) {
    const num = Number(v);
    if (!Number.isFinite(num)) return "R$ 0,00";
    return num.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function empParseDateSort(s) {
    const str = String(s || "").trim();
    const m = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
    const t = Date.parse(str);
    return Number.isFinite(t) ? t : 0;
  }

  function empTipoLabel(tipo) {
    if (tipo === "reforco") return "Reforço";
    if (tipo === "anulacao") return "Anulação";
    return "Empenho";
  }

  function empGetSelectedContrato() {
    if (!empModalState.selectedContratoNum) return null;
    return empModalState.contratos.find((c) => String(c.numero_contrato || "") === empModalState.selectedContratoNum) || null;
  }

  function empGetContratoEmpresa(c) {
    if (!c) return "";
    if (window.SCONT_SILOMS_HUB?._contratosHelpers?.getEmpresaDisplay) {
      return window.SCONT_SILOMS_HUB._contratosHelpers.getEmpresaDisplay(c);
    }
    return String(c.fornecedor || c.meta_gestao?.empresa_nome || "Fornecedor não informado").trim();
  }

  function empGetLinkedRecords(c) {
    if (!c) return [];
    const numNorm = empNormContractCode(c.numero_contrato);
    const numRaw = String(c.numero_contrato || "").trim().toUpperCase();
    const pagDigits = empNormDigits(c.pag);
    const viewRows = empModalState.contractViewCache?.[c.numero_contrato] || [];
    const sourceList = (empModalState.empenhos && empModalState.empenhos.length)
      ? empModalState.empenhos
      : (window.SCONT_SILOMS_HUB?.getEmpenhos?.() || []);
    const embedded = Array.isArray(c.empenhos) ? c.empenhos : [];

    // Mescla priorizando registros da view v_empenhos_credito_disponivel (sem truncamento e já com saldo de lotação)
    const byKey = new Map();
    const pushIfMatches = (e, fromView = false) => {
      if (!e) return;
      if (!fromView) {
        const eCtt = String(e.contrato || e.numero_contrato || e.raw?.Contrato || e.raw?.["Nº Contrato"] || "").trim().toUpperCase();
        const cttHit = Boolean(numRaw && eCtt && (eCtt === numRaw || empNormContractCode(eCtt) === numNorm));
        const ePag = empNormDigits(e.pag || e.raw?.PAG || e.raw?.NUP || "");
        const pagHit = Boolean(pagDigits.length >= 10 && ePag && ePag === pagDigits);
        if (!cttHit && !pagHit) return;
      }
      const k = String(e.id_chave || `${e.tipo_registro || ""}|${e.ne || ""}|${e.identificador || ""}`);
      if (!byKey.has(k) || fromView) {
        byKey.set(k, e);
      }
    };
    viewRows.forEach((r) => pushIfMatches(r, true));
    sourceList.forEach((r) => pushIfMatches(r, false));
    embedded.forEach((r) => pushIfMatches(r, false));

    return Array.from(byKey.values()).sort((a, b) => {
      const da = empParseDateSort(a.data_emissao || a.raw?.Data || a.raw?.["Dt Solicitação"] || a.updated_at);
      const db = empParseDateSort(b.data_emissao || b.raw?.Data || b.raw?.["Dt Solicitação"] || b.updated_at);
      return db - da;
    });
  }

  function empFindCompatibleCredit(creditoCode, nd, ug) {
    const list = (empModalState.creditos && empModalState.creditos.length)
      ? empModalState.creditos
      : (window.SCONT_SILOMS_HUB?.getLotacao?.() || []);
    const codeUp = String(creditoCode || "").trim().toUpperCase();
    const ndDig = String(nd || "").replace(/\D+/g, "");
    const ugUp = String(ug || "").trim().toUpperCase();

    let exact = null;
    if (codeUp) {
      exact = list.find((il) => String(il.indicador || "").trim().toUpperCase() === codeUp) || null;
    }

    const effNd = ndDig.length >= 6
      ? ndDig.slice(0, 6)
      : String(exact?.natureza || "").replace(/\D+/g, "").slice(0, 6);

    let compat = null;
    if (effNd.length === 6) {
      const candidates = list
        .filter((il) => {
          const ilNd = String(il.natureza || "").replace(/\D+/g, "");
          const saldo = Number(il.saldo || 0);
          if (saldo <= 0) return false;
          if (!ilNd.startsWith(effNd)) return false;
          const ilUg = String(il.ug_exec || il.ug || "").trim().toUpperCase();
          if (ugUp && ilUg && ilUg !== ugUp) return false;
          return true;
        })
        .sort((a, b) => Number(b.saldo || 0) - Number(a.saldo || 0));
      compat = candidates[0] || null;
    }

    if (exact) {
      return { credit: exact, matchType: "exact", altCredit: Number(exact.saldo || 0) <= 0 ? compat : null };
    }
    if (compat) {
      return { credit: compat, matchType: "compatible", altCredit: null };
    }
    return { credit: null, matchType: "none", altCredit: null };
  }

  function empGetLinkedNEs(c) {
    const linked = empGetLinkedRecords(c);
    // Mapa de enriquecimento (solicitações / anulação-reforço trazem ND, subelemento, Original e Obs)
    const metaByNe = new Map();
    const metaByOrig = new Map();
    linked.forEach((e) => {
      const neU = String(e.ne || e.nota_empenho || e.raw?.Empenho || "").trim().toUpperCase();
      const origU = String(e.raw?.Original || "").trim().toUpperCase();
      const { nd, sub } = empExtractNdAndSub({ ...e, nd: e.nd_efetiva || e.nd, subelemento: e.subelemento_efetivo || e.subelemento });
      const ilU = String(e.indicador_lotacao || e.raw?.["Indicador Lotação"] || e.raw?.["I/Lotação"] || "").trim().toUpperCase();
      const obs = empExtractObs(e);
      const mergeMeta = (map, k) => {
        if (!k) return;
        const prev = map.get(k) || {};
        map.set(k, {
          nd: prev.nd || nd,
          sub: prev.sub || sub,
          il: prev.il || ilU,
          obs: prev.obs || obs,
          ident: prev.ident || (e.tipo_registro === "empenho" ? String(e.identificador || "").trim() : origU),
        });
      };
      mergeMeta(metaByNe, neU);
      mergeMeta(metaByOrig, origU);
    });

    const byNe = new Map();
    linked.forEach((e) => {
      const ne = String(e.ne || e.nota_empenho || e.raw?.Empenho || e.raw?.["Nota de Empenho"] || "").trim().toUpperCase();
      let ident = String(e.identificador || e.raw?.Identificador || e.raw?.["Id."] || "").trim().toUpperCase();
      if (e.tipo_registro === "anulacao_reforco" && e.raw?.Original) {
        ident = String(e.raw.Original).trim().toUpperCase();
      }
      if (!ne && !ident) return;
      const isNeRow = e.tipo_registro === "empenho" || /^20\d{2}NE/i.test(ne) || /^\d{2}E\d+/i.test(ident);
      if (!isNeRow) return;

      const dedupKey = ne || ident;
      const existing = byNe.get(dedupKey);
      // Prefere a linha tipo_registro === "empenho" (tem valor_atual e valor_a_liquidar reais)
      if (existing && existing._isPrimary && e.tipo_registro !== "empenho") return;

      const donor = metaByNe.get(ne) || metaByOrig.get(ident) || {};
      const extracted = empExtractNdAndSub({
        ...e,
        nd: e.nd_efetiva || e.nd || donor.nd,
        subelemento: e.subelemento_efetivo || e.subelemento || donor.sub,
      });
      const nd = extracted.nd || donor.nd || "";
      const sub = extracted.sub || donor.sub || "";
      const rawCred = String(e.indicador_lotacao || e.lotacao_indicador || e.raw?.["Indicador Lotação"] || e.raw?.["I/Lotação"] || donor.il || "").trim().toUpperCase();
      const ug = String(e.lotacao_ug_exec || e.raw?.["UG Exec"] || c?.ug_exec || "BASM").trim().toUpperCase();
      const { credit: matchedCred, matchType, altCredit } = empFindCompatibleCredit(rawCred, nd, ug);

      const hasViewLot = e.lotacao_indicador !== undefined && e.lotacao_indicador !== null && String(e.lotacao_indicador).trim() !== "";
      const credCode = rawCred || String(matchedCred?.indicador || "").trim().toUpperCase();
      const saldoReforco = hasViewLot
        ? Number(e.lotacao_saldo || 0)
        : Number(matchedCred?.saldo || 0);
      const pi = String(e.lotacao_plano_interno || matchedCred?.plano_interno || "").trim();
      const ptres = String(e.lotacao_ptres || matchedCred?.ptres || "").trim();
      const fonte = String(e.lotacao_fonte || matchedCred?.fonte || "").trim();

      byNe.set(dedupKey, {
        _isPrimary: e.tipo_registro === "empenho",
        ne,
        identificador: ident || donor.ident || "",
        credito: credCode,
        creditoObj: matchedCred,
        creditoMatchType: hasViewLot ? "exact" : matchType,
        altCredito: altCredit ? String(altCredit.indicador || "").trim().toUpperCase() : "",
        altCreditoSaldo: Number(altCredit?.saldo || 0),
        saldoReforco,
        elegivelReforco: saldoReforco > 0,
        nd: nd || String(e.lotacao_natureza || matchedCred?.natureza || "").replace(/\D+/g, ""),
        subelemento: sub,
        pi,
        ptres,
        fonte,
        valorAtual: Number(e.valor_atual ?? e.valor_original ?? 0),
        saldoLiquidar: Number(e.valor_a_liquidar ?? 0),
        data: String(e.data_emissao || e.raw?.Data || "").trim(),
        situacao: String(e.situacao || e.status || "").trim(),
        obs: empExtractObs(e) || donor.obs || "",
      });
    });

    const out = Array.from(byNe.values());
    // Ordena: empenhos ativos elegíveis para reforço primeiro, depois elegíveis, depois maior saldo a liquidar, depois maior valor atual
    out.sort((a, b) => {
      const aActiveElig = a.elegivelReforco && a.valorAtual > 0 ? 1 : 0;
      const bActiveElig = b.elegivelReforco && b.valorAtual > 0 ? 1 : 0;
      if (bActiveElig !== aActiveElig) return bActiveElig - aActiveElig;
      if (a.elegivelReforco !== b.elegivelReforco) return a.elegivelReforco ? -1 : 1;
      if (b.saldoReforco !== a.saldoReforco) return b.saldoReforco - a.saldoReforco;
      if (b.saldoLiquidar !== a.saldoLiquidar) return b.saldoLiquidar - a.saldoLiquidar;
      if (b.valorAtual !== a.valorAtual) return b.valorAtual - a.valorAtual;
      return empParseDateSort(b.data) - empParseDateSort(a.data);
    });
    return out;
  }

  async function empLoadContractViewRecords(c, force = false) {
    if (!c || !sb()) return;
    const key = String(c.numero_contrato || "").trim();
    if (!key) return;
    if (!force && Array.isArray(empModalState.contractViewCache[key])) return;
    const formSnapshot = () => JSON.stringify({ ...empPayload(c), valor: "", quantidade: "" });
    const original = formSnapshot();
    empModalState.contractViewLoading = true;
    try {
      const pagDig = empNormDigits(c.pag);
      const clauses = [`numero_contrato.eq."${key.replace(/"/g, '\\"')}"`];
      if (pagDig.length >= 10) clauses.push(`pag_digits.eq.${pagDig}`);
      const res = await sb()
        .from("v_empenhos_credito_disponivel")
        .select("*")
        .or(clauses.join(","))
        .order("updated_at", { ascending: false })
        .limit(200);
      if (!res.error && Array.isArray(res.data)) {
        empModalState.contractViewCache[key] = res.data;
        // Uma consulta lenta não deve substituir campos já editados.
        if (empModalState.open && !empModalState.busy && empModalState.selectedContratoNum === key && original === formSnapshot()) {
          const active = document.activeElement;
          const restore = ["emp-inp-valor", "emp-inp-qtd"].includes(active?.id);
          const start = active?.selectionStart, end = active?.selectionEnd;
          const prevVal = empModalState.valor;
          const prevQtd = empModalState.quantidadeAjuste;
          empApplySmartPrefill(c);
          empModalState.valor = prevVal;
          empModalState.quantidadeAjuste = prevQtd;
          renderEmpenhoModal();
          if (restore) {
            const next = document.getElementById(active.id);
            next?.focus({ preventScroll: true });
            next?.setSelectionRange(start, end);
          }
        }
      }
    } catch (err) {
      console.warn("v_empenhos_credito_disponivel load:", err);
    } finally {
      empModalState.contractViewLoading = false;
    }
  }

  async function empEnsureData(force = false) {
    if (empModalState.loadingData) return;
    empLoadLocalSubelementoCache();
    // Refresh silencioso do catálogo de subelementos em segundo plano (sem travar UI)
    if (!empModalState.subelementoCatalogLoaded || force) {
      empRefreshSubelementosFromSupabase(true);
    }
    const hubCtts = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    const hubEmps = window.SCONT_SILOMS_HUB?.getEmpenhos?.() || [];
    const hubLots = window.SCONT_SILOMS_HUB?.getLotacao?.() || [];
    if (!force && hubCtts.length > 0 && (hubEmps.length > 0 || hubLots.length > 0)) {
      empModalState.contratos = hubCtts;
      empModalState.empenhos = hubEmps;
      empModalState.creditos = hubLots;
      empModalState.dataLoaded = true;
      return;
    }
    if (!sb()) return;
    empModalState.loadingData = true;
    try {
      const [cRes, eRes1, eRes2, lRes] = await Promise.all([
        sb().from("siloms_contratos").select("numero_contrato,cod_contrato,pag,fornecedor,objeto,ug_exec,ug_resp,ug_fisc,status,tipo,acao,valor_total,valor_a_empenhar,valor_empenhado,valor_liquidado,saldo_a_faturar,data_inicio,data_final,prazo_execucao_dias,prazo_vigencia_dias,rsc_pendencias,rsc_total_pendentes,meta_gestao,updated_at").order("numero_contrato", { ascending: true }).limit(500),
        sb().from("siloms_empenhos").select("*").order("updated_at", { ascending: false }).range(0, 999),
        sb().from("siloms_empenhos").select("*").order("updated_at", { ascending: false }).range(1000, 1999),
        sb().from("siloms_lotacao").select("*").order("saldo", { ascending: false }).limit(500),
      ]);
      if (!cRes.error && Array.isArray(cRes.data)) {
        empModalState.contratos = cRes.data.filter((c) => String(c?.raw?.origem || "").toLowerCase() !== "planilha_scont");
      }
      const empsAll = [
        ...(!eRes1.error && Array.isArray(eRes1.data) ? eRes1.data : []),
        ...(!eRes2.error && Array.isArray(eRes2.data) ? eRes2.data : []),
      ];
      if (empsAll.length) empModalState.empenhos = empsAll;
      if (!lRes.error && Array.isArray(lRes.data)) empModalState.creditos = lRes.data;
      empModalState.dataLoaded = true;
    } catch (err) {
      console.warn("SCONT_NEW_EMPENHO load:", err);
    } finally {
      empModalState.loadingData = false;
    }
  }

  function empApplySmartPrefill(c) {
    empModalState.valor = "";
    empModalState.quantidadeAjuste = "";
    empModalState.linkedZeroCredito = null;
    empModalState.prefillSource = null;
    empModalState.obsAutoMeta = null;
    empModalState.manualNeOpen = false;
    empModalState.subelementoLookupErr = "";
    if (!c) return;

    const linked = empGetLinkedRecords(c);
    const lastSol = linked.find((e) => e.tipo_registro === "solicitacao");
    const lastAr = linked.find((e) => e.tipo_registro === "anulacao_reforco");
    const lastEmp = linked.find((e) => e.tipo_registro === "empenho");
    const primary = empModalState.tipo === "empenho"
      ? (lastSol || lastAr || lastEmp)
      : (lastEmp || lastAr || lastSol);

    const tipoCtt = normSearchText(`${c.meta_gestao?.tipo_contrato || ""} ${c.objeto || ""} ${empGetContratoEmpresa(c)}`);
    if (/(gsau|saude|medic|hospital|clinic|laborator|credenciamento)/.test(tipoCtt)) {
      empModalState.projeto = "SA";
    } else if (/(servico publico|energia eletrica|agua e esgoto|corsan|rge|correios)/.test(tipoCtt)) {
      empModalState.projeto = "SP";
    } else {
      empModalState.projeto = "TU";
    }
    empModalState.ugRequisitante = String(primary?.lotacao_ug_exec || primary?.raw?.["UG Exec"] || c.ug_exec || "BASM").trim().toUpperCase() || "BASM";

    // Busca em cascata por todos os registros do contrato para ND, Subelemento e Crédito Disponível
    let bestNd = "";
    let bestSub = "";
    let bestCred = "";

    const scanOrder = [primary, lastSol, lastAr, lastEmp, ...linked].filter(Boolean);
    for (const rec of scanOrder) {
      const { nd, sub } = empExtractNdAndSub({
        ...rec,
        nd: rec.nd_efetiva || rec.nd || rec.lotacao_natureza,
        subelemento: rec.subelemento_efetivo || rec.subelemento,
      });
      if (!bestNd && nd) bestNd = nd;
      if (!bestSub && sub && sub !== "00") bestSub = sub;
      if (!bestCred) {
        const cr = String(rec.indicador_lotacao || rec.lotacao_indicador || rec.raw?.["I/Lotação"] || rec.raw?.["Indicador Lotação"] || "").trim().toUpperCase();
        if (cr) bestCred = cr;
      }
    }

    empModalState.natureza = bestNd || "339039";
    empModalState.subelemento = bestSub || "";

    // Cruza Crédito Disponível real — NUNCA pré-seleciona indicador zerado (saldo <= 0) como crédito disponível para empenhar!
    const { credit: matchedCred, altCredit } = empFindCompatibleCredit(bestCred, empModalState.natureza, empModalState.ugRequisitante);
    const matchedSaldo = matchedCred ? Number(matchedCred.saldo || 0) : 0;
    const altSaldo = altCredit ? Number(altCredit.saldo || 0) : 0;
    if (matchedCred && matchedSaldo > 0) {
      empModalState.creditoDisponivel = String(matchedCred.indicador || "").trim().toUpperCase();
    } else if (empModalState.tipo === "empenho" && altCredit && altSaldo > 0) {
      empModalState.creditoDisponivel = String(altCredit.indicador || "").trim().toUpperCase();
      if (bestCred) {
        empModalState.linkedZeroCredito = {
          indicador: String(matchedCred?.indicador || bestCred).trim().toUpperCase(),
          saldo: matchedSaldo,
          natureza: String(matchedCred?.natureza || empModalState.natureza || "").trim(),
        };
      }
    } else {
      // Contrato possui IL vinculado mas zerado (ou sem saldo livre): mantém apenas referência visual, sem marcar como crédito disponível
      empModalState.creditoDisponivel = "";
      if (matchedCred || bestCred) {
        empModalState.linkedZeroCredito = {
          indicador: String(matchedCred?.indicador || bestCred).trim().toUpperCase(),
          saldo: matchedSaldo,
          natureza: String(matchedCred?.natureza || empModalState.natureza || "").trim(),
        };
      }
    }

    // REGRA OFICIAL 1: Descrição (Solicitação de Empenho) = objeto da contratação do contrato selecionado (limpo e legível)
    const objetoLimpo = empCleanObjetoDescricao(c);
    empModalState.descricao = objetoLimpo || empExtractDesc(primary) || "";

    // REGRA OFICIAL 2: Observação (Empenho, Reforço e Anulação) = APL BASM FISCAL <FISCAL> RAMAL <RAMAL> <PTA>
    const comissoes = window.SCONT_SILOMS_HUB?.getComissoes?.(c.numero_contrato) || [];
    const obsAuto = empBuildObservacaoOficial({
      contrato: c,
      linkedRecords: scanOrder,
      comissoes,
    });
    empModalState.observacao = obsAuto.text;
    empModalState.obsAutoMeta = obsAuto;

    if (primary) {
      const refNum = String(primary.ne || primary.identificador || primary.raw?.Solicitação || "").trim();
      const refData = String(primary.data_emissao || primary.raw?.["Dt Solicitação"] || primary.raw?.Data || "").trim();
      const refTipo = primary.tipo_registro === "solicitacao"
        ? "última solicitação"
        : (primary.tipo_registro === "anulacao_reforco" ? "último ajuste" : "último empenho");
      empModalState.prefillSource = {
        tipo: refTipo,
        numero: refNum || "registro anterior",
        data: refData || "",
      };
    }

    const nes = empGetLinkedNEs(c);
    if (nes.length > 0) {
      const bestNe = empModalState.tipo === "reforco"
        ? (nes.find((x) => x.elegivelReforco) || nes[0])
        : (nes.find((x) => x.saldoLiquidar > 0) || nes[0]);
      empModalState.empenhoOrigem = bestNe.ne;
      empModalState.identificadorOrigem = bestNe.identificador;
      if (empModalState.tipo === "reforco") {
        if (bestNe.elegivelReforco && bestNe.credito) {
          empModalState.creditoDisponivel = bestNe.credito;
          empModalState.linkedZeroCredito = null;
        } else {
          empModalState.creditoDisponivel = "";
          empModalState.linkedZeroCredito = bestNe.credito
            ? { indicador: bestNe.credito, saldo: Number(bestNe.saldoReforco || 0), natureza: bestNe.nd || "" }
            : null;
        }
      } else if (empModalState.tipo === "anulacao" && bestNe.credito) {
        empModalState.creditoDisponivel = bestNe.credito;
      }
    } else {
      empModalState.empenhoOrigem = "";
      empModalState.identificadorOrigem = "";
    }

    if (empModalState.natureza && empModalState.subelemento) {
      empScheduleSubelementoLookup(false);
    }
  }

  function empFocusValorInput() {
    window.setTimeout(() => {
      const sel = empModalState.tipo !== "empenho" && empModalState.modoAjuste === "quantidade"
        ? "#emp-inp-qtd"
        : "#emp-inp-valor";
      const el = document.querySelector(sel);
      if (el && typeof el.focus === "function") {
        el.focus({ preventScroll: true });
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
        if (typeof el.select === "function") el.select();
      }
    }, 90);
  }

  function empStepsForMode(tipo, isExecute = false) {
    const tela = tipo === "empenho"
      ? "Abrindo tela de Nova solicitação para Contratos"
      : "Abrindo tela de Anulação e Reforço no SILOMS";
    const acaoFinal = isExecute
      ? "Registrando solicitação definitiva no SILOMS"
      : "Validando tela preenchida para confirmação final";
    return [
      "Validando sessão e perfil no SILOMS",
      tela,
      "Selecionando contrato e dados base",
      "Preenchendo e conferindo todos os campos",
      acaoFinal,
    ];
  }

  function empMountReasoning(activeIdx = 0) {
    const slot = document.getElementById("emp-reasoning-slot");
    if (!slot) return;
    if (empModalState.reasoningCtrl && typeof empModalState.reasoningCtrl.destroy === "function") {
      try { empModalState.reasoningCtrl.destroy(); } catch {}
    }
    const steps = empStepsForMode(empModalState.tipo, empModalState.activeJobMode === "execute");
    if (window.ScontMotion && typeof window.ScontMotion.reasoningMount === "function") {
      empModalState.reasoningCtrl = window.ScontMotion.reasoningMount(slot, {
        title: empModalState.activeJobMode === "execute"
          ? `Registrando ${empTipoLabel(empModalState.tipo)} no SILOMS`
          : `Preparando ${empTipoLabel(empModalState.tipo)} no SILOMS`,
        rows: 3,
        steps,
        active: activeIdx,
      });
    } else {
      slot.innerHTML = `<div class="emp-prefill-notice"><span class="emp-prefill-dot"></span><span>${esc(steps[activeIdx] || steps[0])}</span></div>`;
    }
  }

  function empRenderFieldsBlockHtml() {
    const c = empGetSelectedContrato();
    const isEmpenho = empModalState.tipo === "empenho";
    const tipoNome = empTipoLabel(empModalState.tipo);
    const nes = empGetLinkedNEs(c);
    const selectedNe = nes.find((x) => x.ne === empModalState.empenhoOrigem || x.identificador === empModalState.identificadorOrigem) || null;
    const selectedCred = empModalState.creditos.find((x) => String(x.indicador || "").toUpperCase() === String(empModalState.creditoDisponivel || "").toUpperCase()) || null;

    const prefillHtml = !c ? "" : (empModalState.prefillSource
      ? `<div class="emp-prefill-notice">
          <span class="emp-prefill-dot"></span>
          <span>Baseado ${empModalState.prefillSource.tipo.startsWith("última") ? "na" : "no"} ${esc(empModalState.prefillSource.tipo)}${empModalState.prefillSource.data ? ` de ${esc(empModalState.prefillSource.data)}` : ""} (<strong>${esc(empModalState.prefillSource.numero)}</strong>). Informe apenas o novo valor.</span>
        </div>`
      : `<div class="emp-prefill-notice empty">
          <span class="emp-prefill-dot"></span>
          <span>Sem solicitação anterior para este contrato. Confira os campos e informe o valor.</span>
        </div>`);

    const prepTipo = empModalState.tipo === "anulacao" ? "da" : "do";
    const valorSectionHtml = isEmpenho ? `
      <div class="emp-valor-box emp-col-full">
        <label class="emp-field-lbl" for="emp-inp-valor">
          <span>Valor Total do Empenho (R$) <span class="emp-req-dot">*</span></span>
          <span class="emp-field-hint">Sempre em branco por segurança</span>
        </label>
        <input id="emp-inp-valor" type="text" inputmode="decimal" class="emp-input emp-valor-input"
          placeholder="0,00" value="${esc(empModalState.valor)}" autocomplete="off" />
      </div>
    ` : `
      <div class="emp-valor-box emp-col-full">
        <div class="emp-field-lbl" style="margin-bottom:6px;">
          <span>Valor ${prepTipo} ${esc(tipoNome)} <span class="emp-req-dot">*</span></span>
          <span class="emp-field-hint">Preencha apenas valor unitário ou quantidade</span>
        </div>
        <div class="emp-adjust-toggle" role="tablist" aria-label="Forma de ajuste">
          <button type="button" class="emp-adjust-btn ${empModalState.modoAjuste === "valor" ? "active" : ""}" data-emp-adjust="valor">Ajuste no valor unitário (R$)</button>
          <button type="button" class="emp-adjust-btn ${empModalState.modoAjuste === "quantidade" ? "active" : ""}" data-emp-adjust="quantidade">Ajuste de quantidade</button>
        </div>
        ${empModalState.modoAjuste === "quantidade" ? `
          <input id="emp-inp-qtd" type="text" inputmode="decimal" class="emp-input emp-valor-input"
            placeholder="0,00" value="${esc(empModalState.quantidadeAjuste)}" autocomplete="off" />
        ` : `
          <input id="emp-inp-valor" type="text" inputmode="decimal" class="emp-input emp-valor-input"
            placeholder="0,00" value="${esc(empModalState.valor)}" autocomplete="off" />
        `}
      </div>
    `;

    const empenhoFieldsHtml = `
      <div class="emp-fields-grid">
        ${valorSectionHtml}
        <div>
          <label class="emp-field-lbl" for="emp-inp-ug"><span>Unidade Requisitante <span class="emp-req-dot">*</span></span></label>
          <input id="emp-inp-ug" type="text" class="emp-input" maxlength="9" value="${esc(empModalState.ugRequisitante)}" placeholder="BASM" />
        </div>
        <div>
          <label class="emp-field-lbl" for="emp-inp-proj"><span>Projeto <span class="emp-req-dot">*</span></span></label>
          <select id="emp-inp-proj" class="emp-select">
            ${EMPENHO_PROJECTS.map((p) => `<option value="${esc(p.codigo)}" ${empModalState.projeto === p.codigo ? "selected" : ""}>${esc(p.codigo)} · ${esc(p.nome)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="emp-field-lbl" for="emp-inp-nd"><span>Natureza de Despesa <span class="emp-req-dot">*</span></span></label>
          <input id="emp-inp-nd" type="text" inputmode="numeric" class="emp-input" maxlength="8" value="${esc(empModalState.natureza)}" placeholder="339039" />
        </div>
        <div>
          <label class="emp-field-lbl" for="emp-inp-sub"><span>Subelemento <span class="emp-req-dot">*</span></span></label>
          <input id="emp-inp-sub" type="text" inputmode="numeric" list="emp-sub-datalist" class="emp-input" maxlength="2" value="${esc(empModalState.subelemento)}" placeholder="50" autocomplete="off" />
          <datalist id="emp-sub-datalist">${empRenderSubelementoDatalistOptions(empModalState.natureza)}</datalist>
        </div>
        <div class="emp-col-full" id="emp-sub-feedback-slot">${empRenderSubelementoFeedbackHtml()}</div>

        <div class="emp-col-full">
          <div class="emp-field-lbl">
            <span>Crédito Disponível <span class="emp-req-dot">*</span></span>
            <span class="emp-field-hint">${selectedCred && Number(selectedCred.saldo || 0) > 0
              ? `Saldo livre: ${esc(empFmtBRL(selectedCred.saldo))}`
              : "Selecione um crédito com saldo livre"}</span>
          </div>
          <button type="button" id="emp-cred-trigger" class="emp-combo-trigger" aria-expanded="${empModalState.creditoOpen ? "true" : "false"}">
            <span class="emp-combo-main">
              <span class="emp-combo-title">${empModalState.creditoDisponivel ? esc(empModalState.creditoDisponivel) : "Selecionar Crédito Disponível"}</span>
              <span class="emp-combo-sub">${selectedCred
                ? [selectedCred.natureza ? `ND ${selectedCred.natureza}` : "", selectedCred.ptres ? `PTRES ${selectedCred.ptres}` : ""].filter(Boolean).join(" · ") || "Indicador selecionado"
                : "Escolha um indicador com saldo livre ou digite o código"}</span>
            </span>
            <svg class="mo-chev" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          ${(!empModalState.creditoDisponivel && empModalState.linkedZeroCredito) ? `
            <p class="emp-inline-note is-warn" role="status">IL vinculado (${esc(empModalState.linkedZeroCredito.indicador)}) está zerado (R$ 0,00) · escolha outro indicador com saldo livre.</p>` : ""}
          ${(selectedCred && Number(selectedCred.saldo || 0) <= 0) ? `
            <p class="emp-inline-note is-error" role="alert">Indicador ${esc(selectedCred.indicador)} sem saldo disponível (R$ 0,00).</p>` : ""}
          ${empModalState.creditoOpen ? `
            <div class="emp-combo-panel" id="emp-cred-panel">
              <input id="emp-cred-search" type="text" class="emp-combo-search" placeholder="Filtrar por código, natureza, plano interno ou PTRES..." value="${esc(empModalState.creditoQuery)}" />
              <div class="emp-combo-list" id="emp-cred-list">${empRenderCreditOptionsHtml(empModalState.creditoQuery)}</div>
            </div>
          ` : ""}
        </div>

        <div class="emp-col-full">
          <label class="emp-field-lbl" for="emp-inp-desc"><span>Descrição da Requisição <span class="emp-req-dot">*</span></span></label>
          <textarea id="emp-inp-desc" class="emp-textarea" maxlength="4000" placeholder="Descreva o objeto da despesa para a requisição de empenho...">${esc(empModalState.descricao)}</textarea>
        </div>

        <div class="emp-col-full">
          <label class="emp-field-lbl" for="emp-inp-obs">
            <span>Observação da Solicitação</span>
            <span class="emp-field-hint">${empModalState.obsAutoMeta
              ? [
                  empModalState.obsAutoMeta.fiscal ? `Fiscal: ${empModalState.obsAutoMeta.fiscal}` : "Fiscal não cadastrado",
                  empModalState.obsAutoMeta.ramal ? `Ramal: ${empModalState.obsAutoMeta.ramal}` : "Ramal pendente",
                  empModalState.obsAutoMeta.pta ? `PTA: ${empModalState.obsAutoMeta.pta}` : "PTA pendente",
                ].join(" · ")
              : "Padrão APL BASM FISCAL ... RAMAL ... PTA"}</span>
          </label>
          <textarea id="emp-inp-obs" class="emp-textarea" style="min-height:60px;" maxlength="4000" placeholder="APL BASM FISCAL ... RAMAL ... 26XXX000">${esc(empModalState.observacao)}</textarea>
        </div>
      </div>
    `;

    const reforcoAnulacaoFieldsHtml = `
      <div class="emp-fields-grid">
        <div class="emp-col-full">
          <div class="emp-field-lbl">
            <span>Nota de Empenho de Origem <span class="emp-req-dot">*</span></span>
            <span class="emp-field-hint">${nes.length
              ? `${nes.length} empenho${nes.length === 1 ? "" : "s"} do contrato (${empModalState.tipo === "anulacao"
                ? `${nes.filter((x) => x.saldoLiquidar > 0).length} com saldo a liquidar`
                : `${nes.filter((x) => x.elegivelReforco).length} com crédito disponível`})`
              : "Nenhum empenho vinculado encontrado na aba Contratos"}</span>
          </div>
          ${nes.length ? `
            <button type="button" id="emp-ne-trigger" class="emp-combo-trigger" aria-expanded="${empModalState.neOpen ? "true" : "false"}">
              <span class="emp-combo-main">
                <span class="emp-combo-title">${selectedNe
                  ? `${esc(selectedNe.ne || selectedNe.identificador)}${selectedNe.identificador && selectedNe.ne ? ` · ${esc(selectedNe.identificador)}` : ""}`
                  : "Selecionar Nota de Empenho"}</span>
                <span class="emp-combo-sub">${selectedNe
                  ? [
                      `Atual ${empFmtBRL(selectedNe.valorAtual)}`,
                      selectedNe.data || "",
                    ].filter(Boolean).join(" · ")
                  : "Escolha o empenho do contrato que receberá o ajuste"}</span>
              </span>
              <svg class="mo-chev" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            ${selectedNe ? `
              <div class="emp-ne-cross-strip" aria-label="Metadados da linha de crédito">
                ${[
                  selectedNe.ne ? `<span class="emp-ne-meta-item"><strong>NE</strong> ${esc(selectedNe.ne)}</span>` : "",
                  selectedNe.identificador ? `<span class="emp-ne-meta-item"><strong>ID</strong> ${esc(selectedNe.identificador)}</span>` : "",
                  selectedNe.credito ? `<span class="emp-ne-meta-item"><strong>IL</strong> ${esc(selectedNe.credito)}</span>` : "",
                  selectedNe.pi ? `<span class="emp-ne-meta-item"><strong>PI</strong> ${esc(selectedNe.pi)}</span>` : "",
                  selectedNe.ptres ? `<span class="emp-ne-meta-item"><strong>PTRES</strong> ${esc(selectedNe.ptres)}</span>` : "",
                ].filter(Boolean).join('<span class="emp-ne-meta-sep" aria-hidden="true">·</span>')}
              </div>
              ${empModalState.tipo === "reforco"
                ? (selectedNe.saldoReforco > 0
                  ? `<p class="emp-inline-note is-ok" role="status">Saldo livre para reforço: ${esc(empFmtBRL(selectedNe.saldoReforco))}</p>`
                  : `<p class="emp-inline-note is-warn" role="status">Crédito zerado no IL ${esc(selectedNe.credito || "vinculado")} (R$ 0,00) · referência histórica.</p>`)
                : `<p class="emp-inline-note ${selectedNe.saldoLiquidar > 0 ? "is-ok" : "is-warn"}" role="status">Saldo a liquidar: ${esc(empFmtBRL(selectedNe.saldoLiquidar))}</p>`}` : ""}
            ${empModalState.neOpen ? `
              <div class="emp-combo-panel" id="emp-ne-panel">
                <div class="emp-combo-list">
                  ${nes.map((item) => {
                    const active = item.ne === empModalState.empenhoOrigem && item.identificador === empModalState.identificadorOrigem;
                    return `
                      <button type="button" class="mo-dd-opt ${active ? "active" : ""}" data-emp-ne="${esc(item.ne)}" data-emp-ident="${esc(item.identificador)}" data-emp-ne-cred="${esc(item.credito || "")}" data-emp-ne-saldo="${esc(String(item.saldoReforco || 0))}">
                        <span class="mo-dd-opt-body">
                          <span>${esc(item.ne || item.identificador)}${item.identificador && item.ne ? ` · ${esc(item.identificador)}` : ""} ${renderEmpenhoBadgeHtml(item.identificador || item.ne, "empenho")}</span>
                          <span class="mo-dd-opt-sub">${[
                            item.credito ? `IL ${item.credito}` : "Sem IL vinculado",
                            empModalState.tipo === "anulacao" ? `A liquidar: ${empFmtBRL(item.saldoLiquidar)}` : "",
                            item.data,
                          ].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span class="emp-saldo-badge ${(empModalState.tipo === "reforco" ? item.saldoReforco : item.saldoLiquidar) > 0 ? "" : "zero"}">${esc(empModalState.tipo === "reforco" ? (item.saldoReforco > 0 ? empFmtBRL(item.saldoReforco) : "Zerado") : empFmtBRL(item.valorAtual))}</span>
                      </button>`;
                  }).join("")}
                </div>
              </div>
            ` : ""}
          ` : ""}
          <details class="emp-manual-ne-details" ${!nes.length || empModalState.manualNeOpen ? "open" : ""}>
            <summary>Informar manualmente</summary>
            <div class="emp-fields-grid" style="margin-top:8px;">
              <input id="emp-inp-ne-manual" type="text" class="emp-input" placeholder="Nota de Empenho (ex.: 2026NE001532)" value="${esc(empModalState.empenhoOrigem)}" />
              <input id="emp-inp-ident-manual" type="text" class="emp-input" placeholder="Identificador (ex.: 26E1465)" value="${esc(empModalState.identificadorOrigem)}" />
            </div>
          </details>
        </div>

        ${valorSectionHtml}

        <div class="emp-col-full">
          <label class="emp-field-lbl" for="emp-inp-obs">
            <span>Observação e Justificativa ${prepTipo} ${esc(tipoNome)}</span>
            <span class="emp-field-hint">${empModalState.obsAutoMeta
              ? [
                  empModalState.obsAutoMeta.fiscal ? `Fiscal: ${empModalState.obsAutoMeta.fiscal}` : "Fiscal não cadastrado",
                  empModalState.obsAutoMeta.ramal ? `Ramal: ${empModalState.obsAutoMeta.ramal}` : "Ramal pendente",
                  empModalState.obsAutoMeta.pta ? `PTA: ${empModalState.obsAutoMeta.pta}` : "PTA pendente",
                ].join(" · ")
              : "Enviada ao SILOMS junto ao pedido"}</span>
          </label>
          <textarea id="emp-inp-obs" class="emp-textarea" maxlength="4000" placeholder="APL BASM FISCAL ... RAMAL ... 26XXX000">${esc(empModalState.observacao)}</textarea>
        </div>
      </div>
    `;

    return `${prefillHtml}${isEmpenho ? empenhoFieldsHtml : reforcoAnulacaoFieldsHtml}`;
  }

  function empRenderContractOptionsHtml(query = "") {
    const q = normSearchText(query);
    const list = (empModalState.contratos || []).filter((c) => {
      if (!q) return true;
      return normSearchText(`${c.numero_contrato} ${empGetContratoEmpresa(c)} ${c.pag} ${c.objeto}`).includes(q);
    });
    if (!list.length) {
      return `<div class="ck-ns-resp-empty">${empModalState.loadingData ? "Carregando carteira de contratos..." : "Nenhum contrato encontrado para a busca informada."}</div>`;
    }
    return list.slice(0, 120).map((c) => {
      const active = String(c.numero_contrato) === empModalState.selectedContratoNum;
      const empNome = empGetContratoEmpresa(c);
      const saldo = Number(c.valor_a_empenhar || 0);
      return `
        <button type="button" class="mo-dd-opt ${active ? "active" : ""}" role="option" aria-selected="${active ? "true" : "false"}" data-emp-ctt="${esc(c.numero_contrato)}">
          <span class="mo-dd-opt-body">
            <span>${esc(c.numero_contrato)} · ${esc(empNome.slice(0, 44))}</span>
            <span class="mo-dd-opt-sub">${[c.pag ? `PAG ${c.pag}` : "", String(c.objeto || "").slice(0, 58)].filter(Boolean).join(" · ")}</span>
          </span>
          <span class="emp-saldo-badge ${saldo > 0 ? "" : "zero"}">${esc(empFmtBRL(saldo))}</span>
        </button>`;
    }).join("");
  }

  function empRenderCreditOptionsHtml(query = "") {
    const q = normSearchText(query);
    const qUp = String(query || "").trim().toUpperCase();
    const c = empGetSelectedContrato();
    const cNumRaw = String(c?.numero_contrato || "").trim().toUpperCase();
    const cNumNorm = c ? empNormContractCode(c.numero_contrato) : "";

    // Extrai indicadores e PIs vinculados ao contrato via v_empenhos_credito_disponivel e histórico do contrato
    const linkedRecords = c ? empGetLinkedRecords(c) : [];
    const linkedCodes = new Set();
    const contractPis = new Set();
    const contractNds = new Set();
    const formNd = String(empModalState.natureza || "").replace(/\D+/g, "").slice(0, 6);
    if (formNd.length === 6) contractNds.add(formNd);

    linkedRecords.forEach((rec) => {
      const cr = String(rec.indicador_lotacao || rec.lotacao_indicador || rec.raw?.["I/Lotação"] || rec.raw?.["Indicador Lotação"] || "").trim().toUpperCase();
      if (cr) linkedCodes.add(cr);
      const pi = String(rec.plano_interno || rec.lotacao_pi || rec.raw?.["Plano Interno"] || rec.raw?.PI || "").trim().toUpperCase();
      if (pi) contractPis.add(pi);
      const ndDig = String(rec.nd_efetiva || rec.nd || rec.lotacao_natureza || "").replace(/\D+/g, "").slice(0, 6);
      if (ndDig.length === 6) contractNds.add(ndDig);
    });
    if (empModalState.linkedZeroCredito?.indicador) {
      linkedCodes.add(String(empModalState.linkedZeroCredito.indicador).trim().toUpperCase());
    }

    const isLinkedToContract = (il) => {
      const code = String(il.indicador || "").trim().toUpperCase();
      if (code && linkedCodes.has(code)) return true;
      if (cNumRaw && Array.isArray(il.contratos_vinculados)) {
        return il.contratos_vinculados.some((cv) => {
          const cvStr = String(typeof cv === "object" ? (cv?.numero_contrato || cv?.contrato || "") : cv).trim().toUpperCase();
          return cvStr && (cvStr === cNumRaw || (cNumNorm && empNormContractCode(cvStr) === cNumNorm));
        });
      }
      if (cNumRaw && typeof il.contratos_vinculados === "string") {
        const cvUp = il.contratos_vinculados.toUpperCase();
        if (cvUp.includes(cNumRaw)) return true;
      }
      return false;
    };

    const isCompatibleNdPi = (il) => {
      const ilNd = String(il.natureza || "").replace(/\D+/g, "").slice(0, 6);
      const ilPi = String(il.plano_interno || "").trim().toUpperCase();
      if (ilNd.length === 6 && contractNds.has(ilNd)) return true;
      if (ilPi && contractPis.has(ilPi)) return true;
      return false;
    };

    const list = (empModalState.creditos || []).filter((il) => {
      if (!q) return true;
      return normSearchText(`${il.indicador} ${il.natureza} ${il.subelemento} ${il.ptres} ${il.plano_interno} ${il.acao} ${il.notas_credito}`).includes(q);
    });

    const sortBySaldoDesc = (a, b) => Number(b.saldo || 0) - Number(a.saldo || 0);

    // Seção 1: Vinculados a este contrato (com saldo no topo; zerados mantidos como referência com alerta)
    const sec1 = [];
    const sec2 = [];
    const sec3 = [];
    const otherZeroed = [];

    list.forEach((il) => {
      const saldo = Number(il.saldo || 0);
      if (isLinkedToContract(il)) {
        sec1.push(il);
      } else if (saldo > 0 && isCompatibleNdPi(il)) {
        sec2.push(il);
      } else if (saldo > 0) {
        sec3.push(il);
      } else {
        otherZeroed.push(il);
      }
    });

    sec1.sort((a, b) => {
      const aPos = Number(a.saldo || 0) > 0 ? 1 : 0;
      const bPos = Number(b.saldo || 0) > 0 ? 1 : 0;
      if (bPos !== aPos) return bPos - aPos;
      return sortBySaldoDesc(a, b);
    });
    sec2.sort(sortBySaldoDesc);
    sec3.sort(sortBySaldoDesc);

    const renderOpt = (il, isZero, extraHint = "") => {
      const code = String(il.indicador || "").trim().toUpperCase();
      const active = code === String(empModalState.creditoDisponivel || "").toUpperCase();
      const saldo = Number(il.saldo || 0);
      return `
        <button type="button" class="mo-dd-opt ${active ? "active" : ""} ${isZero ? "is-zero-disabled" : ""}" ${isZero ? `disabled aria-disabled="true" title="Indicador zerado (R$ 0,00) — referência do contrato, sem crédito disponível para empenhar"` : `data-emp-cred="${esc(code)}"`}>
          <span class="mo-dd-opt-body">
            <span>${esc(code)}${il.plano_interno ? ` · PI ${esc(il.plano_interno)}` : ""}</span>
            <span class="mo-dd-opt-sub">${[il.natureza ? `ND ${il.natureza}` : "", il.ptres ? `PTRES ${il.ptres}` : "", il.acao ? `Ação ${il.acao}` : "", extraHint || (isZero ? "Zerado · referência do contrato" : "")].filter(Boolean).join(" · ")}</span>
          </span>
          <span class="emp-saldo-badge tabular ${isZero ? "zero" : ""}">${esc(isZero ? "Zerado" : empFmtBRL(saldo))}</span>
        </button>`;
    };

    const parts = [];
    if (sec1.length) {
      parts.push(`<div class="ck-emp-group-hdr">Vinculados a este contrato (${sec1.length})</div>`);
      parts.push(...sec1.map((il) => {
        const isZero = Number(il.saldo || 0) <= 0;
        return renderOpt(il, isZero, isZero ? "Sem saldo livre · referência do contrato" : "Vinculado ao contrato");
      }));
    }
    if (sec2.length) {
      parts.push(`<div class="ck-emp-group-hdr">Compatíveis · ND/PI do contrato (${sec2.length})</div>`);
      parts.push(...sec2.slice(0, 40).map((il) => renderOpt(il, false)));
    }
    if (sec3.length) {
      parts.push(`<div class="ck-emp-group-hdr">Outros créditos disponíveis na BASM (${sec3.length})</div>`);
      parts.push(...sec3.slice(0, 50).map((il) => renderOpt(il, false)));
    }
    if (!sec1.length && !sec2.length && !sec3.length) {
      parts.push(`<div class="ck-ns-resp-empty">Nenhum indicador com saldo disponível corresponde à busca.</div>`);
    }
    if (otherZeroed.length && q) {
      parts.push(`<div class="ck-emp-group-hdr is-muted">Outros indicadores zerados (${otherZeroed.length})</div>`);
      parts.push(...otherZeroed.slice(0, 15).map((il) => renderOpt(il, true, "Sem saldo para empenhar")));
    }
    if (qUp && !list.some((il) => String(il.indicador || "").toUpperCase() === qUp)) {
      parts.push(`
        <button type="button" class="mo-dd-opt" style="border-style:dashed;" data-emp-cred="${esc(qUp)}">
          <span class="mo-dd-opt-body">
            <span>Usar código “${esc(qUp)}”</span>
            <span class="mo-dd-opt-sub">Consultar este Crédito Disponível diretamente no SILOMS</span>
          </span>
        </button>`);
    }
    return parts.join("") || `<div class="ck-ns-resp-empty">Digite o código do Crédito Disponível para pesquisar.</div>`;
  }

  function empRenderConferenceHtml() {
    const res = empModalState.lastResult;
    if (!res) return "";
    const campos = res.campos_conferidos || {};
    const entries = Object.entries(campos).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== "");
    const labelMap = {
      contrato: "Contrato",
      pag: "PAG",
      ug_requisitante: "Unidade Requisitante",
      projeto: "Projeto",
      valor_total: "Valor Total",
      quantidade: "Quantidade",
      natureza: "Natureza de Despesa",
      subelemento: "Subelemento",
      credito_disponivel: "Crédito Disponível",
      saldo_credito: "Saldo do Crédito Disponível",
      descricao: "Descrição",
      observacao: "Observação",
      nota_empenho: "Nota de Empenho",
      identificador: "Identificador",
      ajuste_valor_unitario: "Ajuste no Valor Unitário",
      ajuste_quantidade: "Ajuste de Quantidade",
      ajuste_total: "Ajuste Total Calculado",
      total_ajustado: "Novo Total do Empenho",
    };
    const isAwaiting = empModalState.activeJobStatus === "awaiting_approval" && empModalState.activeJobId;
    return `
      <div class="emp-conf-card">
        <div class="emp-conf-title">Conferência dos campos preenchidos no SILOMS</div>
        <div class="emp-conf-grid">
          ${entries.map(([k, v]) => `
            <div class="emp-conf-kv">
              <span>${esc(labelMap[k] || k)}</span>
              <strong>${esc(String(v))}</strong>
            </div>
          `).join("")}
        </div>
        ${res.screenshot_url ? `
          <div class="emp-shot-wrap">
            <img src="${esc(res.screenshot_url)}" alt="Captura de conferência da tela preenchida no SILOMS" loading="lazy" />
          </div>
        ` : ""}
        ${isAwaiting ? `
          <div class="emp-actions-bar" style="justify-content:space-between;">
            <span class="emp-field-hint">Campos conferidos no SILOMS. Revise antes de confirmar o envio definitivo.</span>
            <button type="button" id="emp-confirm-real-btn" class="sheet-btn primary">Confirmar envio no SILOMS</button>
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderEmpenhoModal() {
    const body = document.getElementById("empenho-sheet-body");
    if (!body) return;
    const c = empGetSelectedContrato();
    const totalCtts = empModalState.contratos.length;
    const tipoNome = empTipoLabel(empModalState.tipo);

    body.innerHTML = `
      <div class="sheet-top">
        <div>
          <h2 class="sheet-title">Nova Solicitação · ${esc(tipoNome)}</h2>
          <div class="emp-modal-sub">Solicitação integrada ao SILOMS com etapa de conferência antes do envio definitivo.</div>
        </div>
        <button type="button" class="close-circle" onclick="window.SCONT_NEW_EMPENHO.close()" aria-label="Fechar">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      <div class="emp-modal-wrap">
        <div class="emp-seg-bar" role="tablist" aria-label="Tipo de solicitação">
          <button type="button" role="tab" aria-selected="${empModalState.tipo === "empenho" ? "true" : "false"}" class="emp-seg-btn ${empModalState.tipo === "empenho" ? "active" : ""}" data-emp-mode="empenho">Empenho</button>
          <button type="button" role="tab" aria-selected="${empModalState.tipo === "reforco" ? "true" : "false"}" class="emp-seg-btn tone-reforco ${empModalState.tipo === "reforco" ? "active" : ""}" data-emp-mode="reforco">Reforço</button>
          <button type="button" role="tab" aria-selected="${empModalState.tipo === "anulacao" ? "true" : "false"}" class="emp-seg-btn tone-anulacao ${empModalState.tipo === "anulacao" ? "active" : ""}" data-emp-mode="anulacao">Anulação</button>
        </div>

        <div class="emp-section-card">
          <div>
            <div class="emp-field-lbl">
              <span>Contrato <span class="emp-req-dot">*</span></span>
              <span class="emp-field-hint">${totalCtts ? `${totalCtts} contratos vigentes` : "Carregando carteira..."}</span>
            </div>
            <button type="button" id="emp-ctt-trigger" class="emp-combo-trigger" aria-expanded="${empModalState.contractOpen ? "true" : "false"}">
              <span class="emp-combo-main">
                <span class="emp-combo-title">${c ? `${esc(c.numero_contrato)} · ${esc(empGetContratoEmpresa(c))}` : "Pesquisar e selecionar contrato..."}</span>
                <span class="emp-combo-sub">${c ? `${c.pag ? `PAG ${esc(c.pag)} · ` : ""}${esc(String(c.objeto || "").slice(0, 72))}` : "Busque pelo número do contrato, empresa, PAG ou objeto"}</span>
              </span>
              <svg class="mo-chev" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            ${empModalState.contractOpen ? `
              <div class="emp-combo-panel" id="emp-ctt-panel">
                <input id="emp-ctt-search" type="text" class="emp-combo-search" placeholder="Digite o número do contrato, razão social ou PAG..." value="${esc(empModalState.contractQuery)}" autocomplete="off" />
                <div class="emp-combo-list" id="emp-ctt-list">${empRenderContractOptionsHtml(empModalState.contractQuery)}</div>
              </div>
            ` : ""}
          </div>

          ${c ? `
            <div class="emp-ctt-summary">
              <span class="emp-ctt-chip saldo-ok">Saldo a empenhar: ${esc(empFmtBRL(c.valor_a_empenhar || 0))}</span>
              ${c.pag ? `<span class="emp-ctt-chip"><strong>PAG</strong> ${esc(c.pag)}</span>` : ""}
              ${c.data_final ? `<span class="emp-ctt-chip">Vigência até ${esc(c.data_final)}</span>` : ""}
            </div>
          ` : ""}
        </div>

        <div id="emp-fields-wrap" class="emp-section-card is-last">
          ${empRenderFieldsBlockHtml()}
        </div>

        <div id="emp-reasoning-slot"></div>
        ${empRenderConferenceHtml()}
        ${empModalState.error ? `<div class="emp-err-box">${esc(empModalState.error)}</div>` : ""}

        <div class="emp-actions-bar">
          <button type="button" class="sheet-btn" onclick="window.SCONT_NEW_EMPENHO.close()">Cancelar</button>
          <button type="button" id="emp-run-dry-btn" class="sheet-btn primary" ${empModalState.busy ? "disabled" : ""}>
            ${empModalState.busy ? "Preparando solicitação..." : `Verificar ${esc(tipoNome)}`}
          </button>
        </div>
      </div>
    `;

    bindEmpenhoModalEvents(body);
    if (empModalState.activeJobId && empModalState.busy) {
      empMountReasoning(0);
    }
  }

  function bindEmpenhoFieldEvents(scope) {
    if (!scope) return;
    const bindVal = (sel, key) => {
      const el = scope.querySelector(sel);
      if (!el) return;
      el.oninput = (e) => { empModalState[key] = e.target.value; };
      el.onchange = (e) => { empModalState[key] = e.target.value; };
    };
    empBindCurrency(scope.querySelector("#emp-inp-valor"));
    bindVal("#emp-inp-qtd", "quantidadeAjuste");
    bindVal("#emp-inp-ug", "ugRequisitante");
    bindVal("#emp-inp-proj", "projeto");
    const ndEl = scope.querySelector("#emp-inp-nd");
    if (ndEl) {
      const onNd = (e) => { empModalState.natureza = e.target.value; empScheduleSubelementoLookup(false); };
      ndEl.oninput = onNd;
      ndEl.onchange = onNd;
    }
    const subEl = scope.querySelector("#emp-inp-sub");
    if (subEl) {
      const onSub = (e) => { empModalState.subelemento = e.target.value; empScheduleSubelementoLookup(false); };
      subEl.oninput = onSub;
      subEl.onchange = onSub;
    }
    const lookupSubBtn = scope.querySelector("[data-emp-lookup-sub]");
    if (lookupSubBtn) lookupSubBtn.onclick = () => empScheduleSubelementoLookup(true);
    bindVal("#emp-inp-desc", "descricao");
    bindVal("#emp-inp-obs", "observacao");
    bindVal("#emp-inp-ne-manual", "empenhoOrigem");
    bindVal("#emp-inp-ident-manual", "identificadorOrigem");

    scope.querySelectorAll("[data-emp-adjust]").forEach((btn) => {
      btn.onclick = () => {
        const nextAdj = btn.dataset.empAdjust === "quantidade" ? "quantidade" : "valor";
        if (nextAdj === empModalState.modoAjuste) return;
        empModalState.modoAjuste = nextAdj;
        empModalState.valor = "";
        empModalState.quantidadeAjuste = "";
        const wrap = document.getElementById("emp-fields-wrap");
        const mutate = () => {
          if (wrap) {
            wrap.innerHTML = empRenderFieldsBlockHtml();
            bindEmpenhoFieldEvents(wrap);
          }
        };
        if (window.ScontMotion?.resize && wrap) window.ScontMotion.resize(wrap, mutate, { duration: 320 });
        else mutate();
        empFocusValorInput();
      };
    });

    const credBtn = scope.querySelector("#emp-cred-trigger");
    if (credBtn) {
      credBtn.onclick = () => {
        empModalState.creditoOpen = !empModalState.creditoOpen;
        const wrap = document.getElementById("emp-fields-wrap");
        const mutate = () => {
          if (wrap) {
            wrap.innerHTML = empRenderFieldsBlockHtml();
            bindEmpenhoFieldEvents(wrap);
          }
        };
        if (window.ScontMotion?.resize && wrap) window.ScontMotion.resize(wrap, mutate, { duration: 280 });
        else mutate();
        if (empModalState.creditoOpen) {
          window.setTimeout(() => { document.getElementById("emp-cred-search")?.focus(); }, 60);
        }
      };
    }

    const credSearch = scope.querySelector("#emp-cred-search");
    if (credSearch) {
      credSearch.oninput = (e) => {
        empModalState.creditoQuery = e.target.value;
        const listEl = document.getElementById("emp-cred-list");
        if (listEl) {
          listEl.innerHTML = empRenderCreditOptionsHtml(empModalState.creditoQuery);
          bindCreditOptionClicks(listEl);
        }
      };
    }
    bindCreditOptionClicks(scope);

    const neBtn = scope.querySelector("#emp-ne-trigger");
    if (neBtn) {
      neBtn.onclick = () => {
        empModalState.neOpen = !empModalState.neOpen;
        const wrap = document.getElementById("emp-fields-wrap");
        const mutate = () => {
          if (wrap) {
            wrap.innerHTML = empRenderFieldsBlockHtml();
            bindEmpenhoFieldEvents(wrap);
          }
        };
        if (window.ScontMotion?.resize && wrap) window.ScontMotion.resize(wrap, mutate, { duration: 280 });
        else mutate();
      };
    }
    scope.querySelectorAll("[data-emp-ne]").forEach((opt) => {
      opt.onclick = () => {
        empModalState.empenhoOrigem = opt.dataset.empNe || "";
        empModalState.identificadorOrigem = opt.dataset.empIdent || "";
        const neCred = String(opt.dataset.empNeCred || "").trim().toUpperCase();
        const neSaldo = Number(opt.dataset.empNeSaldo || 0);
        if (empModalState.tipo === "reforco") {
          empModalState.creditoDisponivel = neSaldo > 0 ? neCred : "";
          empModalState.linkedZeroCredito = neSaldo <= 0 && neCred ? { indicador: neCred, saldo: 0 } : null;
        } else if (neCred) {
          empModalState.creditoDisponivel = neCred;
        }
        empModalState.neOpen = false;
        empModalState.valor = "";
        empModalState.quantidadeAjuste = "";
        const wrap = document.getElementById("emp-fields-wrap");
        if (wrap) {
          wrap.innerHTML = empRenderFieldsBlockHtml();
          bindEmpenhoFieldEvents(wrap);
        }
        empFocusValorInput();
      };
    });
  }

  function bindCreditOptionClicks(scope) {
    if (!scope) return;
    scope.querySelectorAll("[data-emp-cred]").forEach((opt) => {
      opt.onclick = () => {
        empModalState.creditoDisponivel = String(opt.dataset.empCred || "").trim().toUpperCase();
        empModalState.creditoOpen = false;
        empModalState.creditoQuery = "";
        const wrap = document.getElementById("emp-fields-wrap");
        const mutate = () => {
          if (wrap) {
            wrap.innerHTML = empRenderFieldsBlockHtml();
            bindEmpenhoFieldEvents(wrap);
          }
        };
        if (window.ScontMotion?.resize && wrap) window.ScontMotion.resize(wrap, mutate, { duration: 260 });
        else mutate();
      };
    });
  }

  function bindContractOptionClicks(scope) {
    if (!scope) return;
    scope.querySelectorAll("[data-emp-ctt]").forEach((opt) => {
      opt.onclick = () => {
        const num = opt.dataset.empCtt || "";
        empModalState.selectedContratoNum = num;
        empModalState.contractOpen = false;
        empModalState.contractQuery = "";
        empModalState.error = "";
        empModalState.lastResult = null;
        const cttObj = empGetSelectedContrato();
        empApplySmartPrefill(cttObj);
        renderEmpenhoModal();
        empLoadContractViewRecords(cttObj, false);
        empFocusValorInput();
      };
    });
  }

  function bindEmpenhoModalEvents(body) {
    body.querySelectorAll("[data-emp-mode]").forEach((btn) => {
      btn.onclick = () => {
        const nextMode = btn.dataset.empMode;
        if (!nextMode || nextMode === empModalState.tipo) return;
        empModalState.tipo = nextMode;
        empModalState.creditoOpen = false;
        empModalState.neOpen = false;
        empModalState.error = "";
        empModalState.lastResult = null;
        empModalState.valor = "";
        empModalState.quantidadeAjuste = "";
        if (empGetSelectedContrato()) empApplySmartPrefill(empGetSelectedContrato());

        body.querySelectorAll("[data-emp-mode]").forEach((b) => {
          const act = b.dataset.empMode === nextMode;
          b.classList.toggle("active", act);
          b.setAttribute("aria-selected", act ? "true" : "false");
        });
        const titleEl = body.querySelector(".sheet-title");
        if (titleEl) titleEl.textContent = `Nova Solicitação · ${empTipoLabel(nextMode)}`;
        const runBtn = body.querySelector("#emp-run-dry-btn");
        if (runBtn && !empModalState.busy) runBtn.textContent = `Verificar ${empTipoLabel(nextMode)}`;

        const wrap = document.getElementById("emp-fields-wrap");
        const mutate = () => {
          if (wrap) {
            wrap.innerHTML = empRenderFieldsBlockHtml();
            bindEmpenhoFieldEvents(wrap);
          }
        };
        if (window.ScontMotion?.resize && wrap) {
          window.ScontMotion.resize(wrap, mutate, { duration: 360 });
        } else {
          mutate();
        }
        if (empGetSelectedContrato()) empFocusValorInput();
      };
    });

    const cttTrigger = body.querySelector("#emp-ctt-trigger");
    if (cttTrigger) {
      cttTrigger.onclick = () => {
        empModalState.contractOpen = !empModalState.contractOpen;
        renderEmpenhoModal();
        if (empModalState.contractOpen) {
          window.setTimeout(() => { document.getElementById("emp-ctt-search")?.focus(); }, 60);
        }
      };
    }

    const cttSearch = body.querySelector("#emp-ctt-search");
    if (cttSearch) {
      cttSearch.oninput = (e) => {
        empModalState.contractQuery = e.target.value;
        const listEl = document.getElementById("emp-ctt-list");
        if (listEl) {
          listEl.innerHTML = empRenderContractOptionsHtml(empModalState.contractQuery);
          bindContractOptionClicks(listEl);
        }
      };
    }
    bindContractOptionClicks(body);
    bindEmpenhoFieldEvents(body);

    const runBtn = body.querySelector("#emp-run-dry-btn");
    if (runBtn) {
      runBtn.onclick = () => submitEmpenhoDryRun();
    }
    const confirmRealBtn = body.querySelector("#emp-confirm-real-btn");
    if (confirmRealBtn) {
      confirmRealBtn.onclick = () => confirmEmpenhoExecute();
    }
  }

  async function submitEmpenhoDryRun() {
    if (!cs.authorized) {
      empModalState.error = "A execução no SILOMS está disponível apenas para a estação autorizada.";
      renderEmpenhoModal();
      return;
    }
    const c = empGetSelectedContrato();
    if (!c) {
      empModalState.error = "Selecione um contrato antes de continuar.";
      renderEmpenhoModal();
      return;
    }
    const isEmpenho = empModalState.tipo === "empenho";
    const valorLimpo = empDecimal(empModalState.valor, isEmpenho ? 2 : 4);
    const qtdLimpa = empDecimal(empModalState.quantidadeAjuste, 6);
    const quantity = !isEmpenho && empModalState.modoAjuste === "quantidade";
    if (Number((quantity ? qtdLimpa : valorLimpo).replace(",", ".")) <= 0) {
      const scale = quantity ? 6 : isEmpenho ? 2 : 4;
      empModalState.error = "Informe " + (quantity ? "uma quantidade positiva" : "um valor positivo") +
        " com vírgula e até " + scale + " casas decimais.";
      renderEmpenhoModal();
      empFocusValorInput();
      return;
    }

    if (isEmpenho) {
      const valorNum = Number(valorLimpo.replace(",", "."));
      if (!String(empModalState.natureza || "").trim() || !String(empModalState.subelemento || "").trim()) {
        empModalState.error = "Informe a Natureza de Despesa e o Subelemento.";
        renderEmpenhoModal();
        return;
      }
      const credCode = String(empModalState.creditoDisponivel || "").trim().toUpperCase();
      if (!credCode) {
        empModalState.error = empModalState.linkedZeroCredito
          ? `O indicador vinculado (${empModalState.linkedZeroCredito.indicador}) está zerado (R$ 0,00). Selecione um Crédito Disponível com saldo livre para empenhar.`
          : "Selecione um Crédito Disponível com saldo livre antes de continuar.";
        renderEmpenhoModal();
        return;
      }
      const credObj = (empModalState.creditos || []).find((x) => String(x.indicador || "").trim().toUpperCase() === credCode);
      if (credObj && Number(credObj.saldo || 0) <= 0) {
        empModalState.error = `O indicador ${credCode} está com saldo zerado (R$ 0,00) e não possui crédito disponível para empenhar.`;
        renderEmpenhoModal();
        return;
      }
      if (credObj && valorNum > Number(credObj.saldo || 0) + 0.001) {
        empModalState.error = `O valor informado (${empFmtBRL(valorNum)}) excede o saldo disponível (${empFmtBRL(credObj.saldo)}) no indicador ${credCode}.`;
        renderEmpenhoModal();
        empFocusValorInput();
        return;
      }
      if (!String(empModalState.descricao || "").trim()) {
        empModalState.error = "Preencha a Descrição da Requisição.";
        renderEmpenhoModal();
        return;
      }
    } else {
      if (!String(empModalState.empenhoOrigem || "").trim() && !String(empModalState.identificadorOrigem || "").trim()) {
        empModalState.error = "Selecione ou informe a Nota de Empenho de origem.";
        renderEmpenhoModal();
        return;
      }
      const nes = empGetLinkedNEs(c);
      const selectedNe = nes.find((x) => x.ne === empModalState.empenhoOrigem || x.identificador === empModalState.identificadorOrigem) || null;
      if (empModalState.tipo === "reforco" && selectedNe && !selectedNe.elegivelReforco) {
        empModalState.error = `O indicador de lotação ${selectedNe.credito ? `${selectedNe.credito} vinculado` : "vinculado"} à NE ${selectedNe.ne || selectedNe.identificador} está zerado (R$ 0,00). Não há crédito disponível para reforço.`;
        renderEmpenhoModal();
        return;
      }
      if (empModalState.tipo === "anulacao" && selectedNe && Number(selectedNe.saldoLiquidar || 0) <= 0) {
        empModalState.error = `A NE ${selectedNe.ne || selectedNe.identificador} não possui saldo a liquidar disponível para anulação.`;
        renderEmpenhoModal();
        return;
      }
      if (empModalState.tipo === "reforco" && empModalState.modoAjuste !== "quantidade" && selectedNe) {
        const valorNum = Number(valorLimpo.replace(",", "."));
        if (valorNum > Number(selectedNe.saldoReforco || 0) + 0.001) {
          empModalState.error = `O valor do reforço (${empFmtBRL(valorNum)}) excede o saldo disponível (${empFmtBRL(selectedNe.saldoReforco)}) no indicador ${selectedNe.credito}.`;
          renderEmpenhoModal();
          empFocusValorInput();
          return;
        }
      }
    }

    empModalState.busy = true;
    empModalState.error = "";
    empModalState.lastResult = null;
    empModalState.activeJobMode = "dry_run";
    empModalState.activeJobStatus = "queued";
    renderEmpenhoModal();
    empMountReasoning(0);

    const payload = empPayload(c);
    empModalState.reviewedFields = JSON.stringify(payload);
    empModalState.activeJobId = "";

    try {
      const job = await enqueueJob("siloms", "request_empenho", "dry_run", payload, {
        silentToast: true,
      });
      if (!job || !job.id) {
        empModalState.busy = false;
        empModalState.error = "Não foi possível enviar a solicitação para a fila da Cabine.";
        renderEmpenhoModal();
        return;
      }
      empModalState.activeJobId = job.id;
    } catch (err) {
      empModalState.busy = false;
      empModalState.error = String(err?.message || err || "Falha ao preparar a solicitação no SILOMS.");
      renderEmpenhoModal();
    }
  }

  function empPayload(c) {
    const isEmpenho = empModalState.tipo === "empenho";
    const valorLimpo = empDecimal(empModalState.valor, isEmpenho ? 2 : 4);
    const qtdLimpa = empDecimal(empModalState.quantidadeAjuste, 6);
    return {
      tipo: empModalState.tipo,
      contrato: c.numero_contrato,
      cod_contrato: c.cod_contrato || "",
      pag: c.pag || "",
      ug_requisitante: String(empModalState.ugRequisitante || "BASM").trim().toUpperCase(),
      projeto: String(empModalState.projeto || "TU").trim().toUpperCase(),
      natureza: String(empModalState.natureza || "").replace(/\D+/g, ""),
      subelemento: String(empModalState.subelemento || "").replace(/\D+/g, ""),
      credito_disponivel: String(empModalState.creditoDisponivel || "").trim().toUpperCase(),
      valor: empModalState.modoAjuste === "quantidade" && !isEmpenho ? "" : valorLimpo,
      quantidade: empModalState.modoAjuste === "quantidade" && !isEmpenho ? qtdLimpa : "",
      descricao: String(empModalState.descricao || "").trim(),
      observacao: String(empModalState.observacao || "").trim(),
      empenho: String(empModalState.empenhoOrigem || "").trim(),
      identificador: String(empModalState.identificadorOrigem || "").trim(),
      headless: true,
    };
  }

  async function confirmEmpenhoExecute() {
    if (!empModalState.activeJobId || empModalState.busy || empModalState.activeJobStatus !== "awaiting_approval") return;
    const contract = empGetSelectedContrato();
    if (!contract || JSON.stringify(empPayload(contract)) !== empModalState.reviewedFields) {
      empModalState.error = "Os campos mudaram após a conferência. Faça uma nova verificação antes do envio.";
      empModalState.lastResult = null;
      renderEmpenhoModal();
      return;
    }
    const tipoNome = empTipoLabel(empModalState.tipo);
    if (!window.confirm(`Confirmar o envio definitivo da solicitação de ${tipoNome} no SILOMS?`)) return;
    empModalState.busy = true;
    empModalState.activeJobMode = "execute";
    empModalState.error = "";
    renderEmpenhoModal();
    empMountReasoning(0);
    try {
      const itemId = String(empModalState.lastResult?.item_id || `empenho_${empModalState.tipo}`);
      const { error } = await sb().rpc("cockpit_approve_and_enqueue_execute", {
        p_dry_run_job_id: empModalState.activeJobId,
        p_selected_ids: [itemId],
      });
      if (error) throw error;
      if (window.ScontMotion?.pushBanner) {
        window.ScontMotion.pushBanner({
          title: `Envio de ${tipoNome} autorizado`,
          message: "A estação está finalizando o registro no SILOMS.",
          tone: "info",
          timeout: 5500,
        });
      }
      await refresh(true);
    } catch (err) {
      empModalState.busy = false;
      empModalState.error = `Não foi possível confirmar o envio: ${err?.message || err}`;
      renderEmpenhoModal();
    }
  }

  window.SCONT_NEW_EMPENHO = {
    async open(opts = {}) {
      const backdrop = document.getElementById("empenho-backdrop");
      if (!backdrop) return;
      window.SCONT_OVERLAYS?.closeAllExcept("empenho");
      empModalState.open = true;
      empModalState.error = "";
      empModalState.contractOpen = false;
      empModalState.creditoOpen = false;
      empModalState.neOpen = false;
      if (opts.tipo && ["empenho", "reforco", "anulacao"].includes(opts.tipo)) {
        empModalState.tipo = opts.tipo;
      }
      backdrop.classList.add("open");
      renderEmpenhoModal();
      await empEnsureData(false);
      if (opts.contrato) {
        empModalState.selectedContratoNum = String(opts.contrato);
        const cttObj = empGetSelectedContrato();
        empApplySmartPrefill(cttObj);
        empLoadContractViewRecords(cttObj, false);
      }
      renderEmpenhoModal();
      if (opts.contrato) empFocusValorInput();
    },
    close(e) {
      if (e && e.target && e.target.id !== "empenho-backdrop") return;
      empModalState.open = false;
      empModalState.contractOpen = false;
      empModalState.creditoOpen = false;
      empModalState.neOpen = false;
      const backdrop = document.getElementById("empenho-backdrop");
      if (backdrop) backdrop.classList.remove("open");
    },
    onLogInsert(logRow) {
      if (!empModalState.open || !empModalState.activeJobId) return;
      if (logRow.job_id && String(logRow.job_id) !== String(empModalState.activeJobId)) return;
      const msg = String(logRow.message || "");
      const m = msg.match(/\[EMPENHO\]\[ETAPA\s+(\d+)\/\d+\]\s*(.*)/i);
      if (m && empModalState.reasoningCtrl) {
        const idx = Math.max(0, Number(m[1]) - 1);
        empModalState.reasoningCtrl.setActive(idx);
      }
    },
    onJobUpdate(job) {
      if (!job) return;
      if (job.action === "lookup_subelemento" && empModalState.subelementoLookupJobId && String(job.id) === String(empModalState.subelementoLookupJobId)) {
        if (job.status === "completed") {
          const sum = job.result_summary || job.preview_summary || {};
          const nd = String(sum.natureza || job.params?.natureza || "").replace(/\D+/g, "");
          const sub = String(sum.subelemento || job.params?.subelemento || "").replace(/\D+/g, "").padStart(2, "0");
          const desc = String(sum.descricao || "").trim();
          if (nd && sub && desc) {
            empIndexSubelementoMap({ [`${nd}-${sub}`]: desc });
            empSaveLocalSubelementoCache();
            empUpdateSubelementoDatalistDom();
          }
          empModalState.subelementoLookupBusy = false;
          empModalState.subelementoLookupErr = desc ? "" : "Descrição não retornada pelo SILOMS.";
          empUpdateSubelementoBoxDom();
        } else if (job.status === "failed") {
          empModalState.subelementoLookupBusy = false;
          empModalState.subelementoLookupErr = "Não foi possível consultar ao vivo no SILOMS agora.";
          empUpdateSubelementoBoxDom();
        }
        return;
      }
      if (!empModalState.open) return;
      const matchesActive = empModalState.activeJobId && (
        String(job.id) === String(empModalState.activeJobId)
        || String(job.parent_job_id || "") === String(empModalState.activeJobId)
      );
      if (!matchesActive) return;

      empModalState.activeJobStatus = job.status;
      if (job.status === "running" && empModalState.reasoningCtrl) {
        empModalState.reasoningCtrl.setActive(1);
        return;
      }
      if (job.status === "awaiting_approval" || job.status === "completed") {
        empModalState.busy = false;
        const summary = job.result_summary || job.preview_summary || {};
        empModalState.lastResult = summary;
        if (empModalState.reasoningCtrl) {
          empModalState.reasoningCtrl.complete(
            job.status === "awaiting_approval"
              ? "Conferência pronta antes do envio definitivo"
              : "Solicitação registrada no SILOMS"
          );
        }
        renderEmpenhoModal();
        if (window.ScontMotion?.pushBanner) {
          const tipoNome = empTipoLabel(job.params?.tipo || empModalState.tipo);
          window.ScontMotion.pushBanner({
            title: job.status === "awaiting_approval"
              ? `Conferência pronta · ${tipoNome}`
              : `${tipoNome} registrado no SILOMS`,
            message: job.status === "awaiting_approval"
              ? `Campos conferidos para ${job.params?.contrato || "o contrato selecionado"}. Revise e confirme o envio.`
              : `Solicitação de ${tipoNome.toLowerCase()} concluída para ${job.params?.contrato || "o contrato selecionado"}.`,
            tone: "success",
            key: `emp-done-${job.id}`,
            timeout: 7000,
          });
        }
      } else if (job.status === "failed") {
        empModalState.busy = false;
        empModalState.error = diagnoseError(job.error_message, job)?.text || job.error_message || "Não foi possível concluir a operação no SILOMS.";
        if (empModalState.reasoningCtrl) {
          empModalState.reasoningCtrl.fail("Operação interrompida durante o preenchimento");
        }
        renderEmpenhoModal();
        if (window.ScontMotion?.pushBanner) {
          window.ScontMotion.pushBanner({
            title: "Não foi possível concluir no SILOMS",
            message: empModalState.error,
            tone: "error",
            timeout: 7000,
          });
        }
      }
    },
    _helpers: {
      empApplySmartPrefill,
      empGetLinkedNEs,
      empGetSubelementoDesc,
      empEvaluateSubelementoCompatibility,
      empRenderFieldsBlockHtml,
      empCleanObjetoDescricao,
      empResolveFiscalInteligente,
      empExtractRamalFromText,
      empExtractCodigoPtaFromText,
      empBuildObservacaoOficial,
      empFindCompatibleCredit,
      empIndexSubelementoMap,
      empGetState: () => empModalState,
      empPatchState(patch) {
        Object.assign(empModalState, patch || {});
      },
    },
  };
})();
