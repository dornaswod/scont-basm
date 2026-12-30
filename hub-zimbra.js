/* ============================================================================
 * SCONT HUB — MODULO E-MAIL (ZIMBRA · PADRAO APPLE MAIL)
 * - Modulo de primeiro nivel separado do SIGADAER (aba irmã "E-mail")
 * - Seletor de caixas: contratos.basm@fab.mil.br e dornaswod@fab.mil.br
 * - Acoes leves de cliente de e-mail: Responder, Responder a todos, Encaminhar,
 *   Salvar rascunho, Marcar lido/nao lido, Arquivar/Mover e Etiquetas
 * - Pontes discretas secundarias: Vincular a Contrato e Criar tarefa
 * - Diagnostico especifico de sincronizacao (daemon, Keychain, IMAP 993, Supabase)
 * ========================================================================== */
(function () {
  "use strict";

  const HIDE_PERSONAL_STORAGE_KEY = "scont_zimbra_hide_personal";
  const READ_MAP_STORAGE_KEY = "scont_zimbra_read_ids_v1";
  const LABELS_MAP_STORAGE_KEY = "scont_zimbra_labels_v1";
  const FLAGGED_MAP_STORAGE_KEY = "scont_zimbra_flagged_ids_v1";

  const STATUS_LABELS = {
    pending_filter: "Caixa de Entrada",
    pending_ai: "Caixa de Entrada",
    triaged: "Caixa de Entrada",
    draft_created: "Rascunho salvo",
    done: "Arquivado",
    ignored: "Ignorado",
  };

  const PRIORITY_META = {
    P0: { label: "Crítico", short: "P0", cls: "p0" },
    P1: { label: "Alto", short: "P1", cls: "p1" },
    P2: { label: "Médio", short: "P2", cls: "p2" },
    P3: { label: "Informativo", short: "P3", cls: "p3" },
  };

  const FOLDER_FILTERS = [
    { key: "inbox", label: "Caixa de Entrada" },
    { key: "draft_created", label: "Rascunhos" },
    { key: "done", label: "Arquivados" },
    { key: "ignored", label: "Ignorados" },
    { key: "all", label: "Todos" },
  ];

  const AVAILABLE_LABELS = [
    { key: "urgente", label: "Urgente", tone: "red" },
    { key: "aguardando", label: "Aguardando", tone: "amber" },
    { key: "faturamento", label: "Faturamento", tone: "blue" },
    { key: "comissao", label: "Comissão", tone: "green" },
    { key: "acompanhar", label: "Acompanhar", tone: "slate" },
  ];

  function readHidePersonalPref() {
    try {
      return sessionStorage.getItem(HIDE_PERSONAL_STORAGE_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function saveHidePersonalPref(val) {
    try {
      sessionStorage.setItem(HIDE_PERSONAL_STORAGE_KEY, val ? "1" : "0");
    } catch (_) {}
  }

  function readJsonMap(key) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveJsonMap(key, obj) {
    try {
      localStorage.setItem(key, JSON.stringify(obj || {}));
    } catch (_) {}
  }

  const ZIMBRA_WEBMAIL_URL = "https://mail.fab.mil.br";
  const MAX_COMPOSE_ATTACHMENT_BYTES = 15 * 1024 * 1024;
  const ZIMBRA_ACCOUNTS = [
    { email: "contratos.basm@fab.mil.br", label: "Zimbra Inst. (contratos.basm@fab.mil.br)", short: "Zimbra Inst.", mailbox: "institucional" },
    { email: "dornaswod@fab.mil.br", label: "Zimbra Pessoal (dornaswod@fab.mil.br)", short: "Zimbra Pessoal", mailbox: "pessoal" },
  ];

  const zm = {
    loaded: false,
    loading: false,
    messages: [],
    syncStates: [],
    entityLinks: [],
    entityLinksAvailable: true,
    mailboxFilter: "all", // 'all' | 'institucional' | 'pessoal'
    statusFilter: "inbox", // 'inbox' | 'draft_created' | 'done' | 'ignored' | 'all'
    onlyUnread: false,
    activeLabelFilter: "", // '' | label key
    hidePersonal: readHidePersonalPref(),
    q: "",
    selectedId: "", // mensagem aberta no painel direito (Master-Detail)
    mobileView: "mailboxes", // 'mailboxes' (Nível 1 Apple Mail) | 'list' (Nível 2)
    mobileDetailOpen: false,
    mobileListScroll: 0,
    readIds: readJsonMap(READ_MAP_STORAGE_KEY), // id -> true (lido) / false (nao lido)
    flaggedIds: readJsonMap(FLAGGED_MAP_STORAGE_KEY), // id -> true (sinalizado)
    labelsById: readJsonMap(LABELS_MAP_STORAGE_KEY), // id -> [labelKey, ...]
    labelPickerOpenFor: "",
    moveMenuOpenFor: "",
    composer: null, // { msgId, mode: 'new'|'reply'|'reply_all'|'forward', account, toChips, ccChips, bccChips, toDraft, ccDraft, bccDraft, showCcBcc, subject, body, quotedText, showQuote, attachments, keepOriginalAttachments, originalAttachments, inReplyTo, references, sending, savingDraft, aiBusy, error, activeSuggestField }
    inlineAttachment: null, // { msgId, index }
    suggestedEdits: {}, // msgId -> string
    busyIds: {}, // id -> 'draft' | 'status' | 'local_ai' | 'save_text' | 'archive' | 'delete'
    selectedIds: {}, // id -> true (lote)
    batchBusy: false,
    syncBusy: false,
    syncJobId: "",
    lastSyncDiagError: "",
    agentOnline: true,
    agentChecked: false,
    zimbraHealth: null,
    localAi: null,
    pendingJobs: {},
    jobPollTimers: {},
    pendingOps: {}, // opKey -> { kind: 'send_email'|'draft', label, msgId, account, startedAt }
    threadOpen: {}, // msgId -> boolean (expansão manual na cadeia de e-mails)
    channel: null,
    reloadTimer: null,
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
  function shouldHidePersonal() {
    return !isGestorUser() || zm.hidePersonal;
  }
  function ic(name, size = 16, className = "") {
    return window.SCONT_ICONS ? window.SCONT_ICONS.icon(name, { size, className }) : "";
  }

  function esc(v) {
    return String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function norm(v) {
    return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  }

  function digits(v) {
    return String(v || "").replace(/\D/g, "");
  }

  function toast(msg) {
    if (host().showToast) {
      host().showToast(msg);
    } else if (typeof window.showToast === "function") {
      window.showToast(msg);
    }
  }

  function isCurrentTab() {
    return host().ui?.tab === "zimbra_hub";
  }

  function isCompactMobile() {
    return typeof window !== "undefined" && window.innerWidth < 1024;
  }

  // ---- DIAGNOSTICO ESPECIFICO DE ERROS (ZERO ERRO GENERICO OPACO) ----

  function diagnoseSyncError(rawErr) {
    const s = String(rawErr || "").trim();
    if (!s) return "";
    const low = s.toLowerCase();

    if (/ativado na fase 4|desatualizado|plugin desconhecido/i.test(s)) {
      return "Daemon local (scont-agent) desatualizado em execução neste Mac. Reinicie o scont-agent para ativar o coletor IMAP do Zimbra.";
    }
    if (/daemon_offline|agente local offline|não respondeu à fila|sem responder/i.test(low)) {
      return "Daemon local (scont-agent) offline ou sem responder à fila de comandos.";
    }
    if (/keychain_missing|zimbracredentialerror|keychain|security find-generic-password|scont-zimbra|hub-scont/i.test(low)) {
      return "Senha de aplicativo (hub-scont / serviço scont-zimbra) ausente no Keychain deste Mac.";
    }
    if (/smtp_auth_error/i.test(low)) {
      return "Falha de autenticação SMTP em smtp.fab.mil.br:587. Verifique a senha de aplicativo hub-scont no Keychain.";
    }
    if (/smtp_rejected/i.test(low)) {
      return `Destinatário recusado pelo servidor SMTP: ${s.slice(0, 180)}`;
    }
    if (/smtp_conn_error|smtp_error/i.test(low)) {
      return "Não foi possível enviar pelo correio institucional. Verifique a conexão ou VPN.";
    }
    if (/imap_auth_error|authenticationfailed|login failed|invalid credentials|imap4\.error|credencial|password|senha|auth/i.test(low)) {
      return "Sessão de e-mail recusada. Verifique suas credenciais do correio institucional.";
    }
    if (/imap_conn_error|timeout|timed out|eof|connection|socket|gaierror|ssl|network|offline|vpn|intraer|unreachable/i.test(low)) {
      return "Não foi possível conectar ao correio institucional. Verifique a rede ou VPN.";
    }
    if (/supabase_error|42501|row-level security|permission denied|pgrst|postgrest|jwt|supabase/i.test(low)) {
      return "Não foi possível salvar a atualização no momento. Tente novamente em instantes.";
    }
    return "Não foi possível concluir a atualização dos e-mails. Verifique o registro de erros no sininho.";
  }

  // ---- FORMATACAO E HELPERS DE DOMINIO ----

  function getMailboxes(msg) {
    const raw = Array.isArray(msg?.mailboxes) ? msg.mailboxes : [];
    const out = [];
    if (raw.includes("institucional")) out.push("institucional");
    if (raw.includes("pessoal")) out.push("pessoal");
    return out;
  }

  function isPersonalOnly(msg) {
    if (!msg) return false;
    if (msg.is_personal_only === true) return true;
    const mbs = getMailboxes(msg);
    if (mbs.includes("institucional")) return false;
    if (mbs.length === 1 && mbs[0] === "pessoal") return true;
    const acct = String(msg.primary_account || msg.account || "").toLowerCase();
    return acct.includes("dornaswod");
  }

  function isLinkPersonalOnly(link) {
    if (!link || typeof link !== "object") return false;
    if (link.is_personal_only === true) return true;
    const meta = link.metadata && typeof link.metadata === "object" ? link.metadata : {};
    if (meta.is_personal_only === true) return true;
    const acct = String(
      link.account || link.primary_account || link.mailbox ||
      meta.account || meta.primary_account || meta.mailbox || ""
    ).toLowerCase();
    if (acct.includes("dornaswod") || acct === "pessoal") return true;
    if (Array.isArray(meta.mailboxes) && meta.mailboxes.length === 1 && meta.mailboxes[0] === "pessoal") return true;
    return false;
  }

  function isMissingTableError(err) {
    if (!err) return false;
    const code = String(err.code || "").toUpperCase();
    const msg = String(err.message || err.details || "").toLowerCase();
    return code === "42P01" || code === "PGRST205" || msg.includes("does not exist") || msg.includes("could not find the table");
  }

  function formatTargetAccountShort(accountEmail) {
    const raw = String(accountEmail || "").trim().toLowerCase();
    if (!raw) return "contratos.basm@fab.mil.br";
    if (raw.includes("contratos.basm")) return "contratos.basm@fab.mil.br";
    if (raw.includes("dornaswod")) return "dornaswod@fab.mil.br";
    return raw;
  }

  function formatTargetAccountChip(accountEmail) {
    const raw = String(accountEmail || "").trim().toLowerCase();
    if (raw.includes("contratos.basm")) return "contratos.basm";
    if (raw.includes("dornaswod")) return "dornaswod";
    return raw.split("@")[0] || "conta padrão";
  }

  function getTargetAccountForMsg(msg) {
    if (shouldHidePersonal()) return "contratos.basm@fab.mil.br";
    const mbs = getMailboxes(msg);
    if (mbs.includes("institucional")) return "contratos.basm@fab.mil.br";
    return String(msg?.primary_account || "dornaswod@fab.mil.br").trim() || "dornaswod@fab.mil.br";
  }

  function getAccountBadge(msg) {
    const mbs = getMailboxes(msg);
    const hasInst = mbs.includes("institucional");
    const hasPers = mbs.includes("pessoal");
    const hidePers = shouldHidePersonal();
    if (hasInst && hasPers) {
      if (hidePers) {
        return { label: "Zimbra Inst.", shortAcct: "contratos.basm", cls: "inst", title: "Caixa contratos.basm@fab.mil.br" };
      }
      return { label: "Zimbra Inst. + Pessoal", shortAcct: "contratos.basm · dornaswod", cls: "both", title: "Recebido em contratos.basm@fab.mil.br e dornaswod@fab.mil.br" };
    }
    if (hasInst || hidePers) return { label: "Zimbra Inst.", shortAcct: "contratos.basm", cls: "inst", title: "Caixa contratos.basm@fab.mil.br" };
    return { label: "Zimbra Pessoal", shortAcct: "dornaswod", cls: "pers", title: "Caixa dornaswod@fab.mil.br" };
  }

  // ---- RENDERIZACAO SEGURA DE CORPO HTML (SRCDOC) E TEXTO FORMATADO ----

  // Os delimitadores só são interpretados em texto. URLs e código são tokens opacos.
  function mailInline(text, links = true) {
    const token = /`([^`\n]+)`|(https?:\/\/[^\s<>"'*]+)|(\*{1,3})([^*\n]+?)\3/g;
    let out = "", offset = 0;
    for (const match of String(text).matchAll(token)) {
      out += esc(text.slice(offset, match.index));
      const [raw, code, url, marks, content] = match;
      if (code) out += `<code>${esc(code)}</code>`;
      else if (url) {
        const href = url.replace(/[.,;:!?]+$/, "");
        out += links ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(href)}</a>${esc(url.slice(href.length))}` : esc(url);
      } else if (!content.trim()) out += esc(raw);
      else {
        const val = esc(content);
        out += marks.length === 3 ? `<strong><em>${val}</em></strong>` :
          marks.length === 2 ? `<strong>${val}</strong>` : `<em>${val}</em>`;
      }
      offset = match.index + raw.length;
    }
    return out + esc(text.slice(offset));
  }

  function sanitizeEmailHtml(rawHtml) {
    // O conteúdo de template é inerte, inclusive para pixels de rastreamento.
    const source = document.createElement("template");
    source.innerHTML = rawHtml;
    const allowed = new Set("p div span a b strong u i em s del font small sub sup br hr h1 h2 h3 h4 h5 h6 blockquote ul ol li table caption thead tbody tfoot tr th td pre code center address".split(" "));
    const ignored = new Set("script style object iframe embed form template textarea title noscript select button".split(" "));
    // Zimbra costuma quebrar uma lista numerada em varios <ol>: continua a contagem entre irmaos adjacentes.
    const isGap = (n) => n.nodeType === Node.TEXT_NODE ? !n.data.trim()
      : n.nodeType === Node.ELEMENT_NODE && (n.localName === "br" || (/^(?:p|div|span)$/.test(n.localName) && !n.textContent.trim() && !n.querySelector("ol,ul,img")));
    source.content.querySelectorAll("ol").forEach((ol) => {
      let prev = ol.previousSibling;
      while (prev && isGap(prev)) prev = prev.previousSibling;
      if (!prev || prev.localName !== "ol") return;
      const pStart = Number.parseInt(prev.getAttribute("start") || "1", 10) || 1;
      const pCount = Array.from(prev.children).filter(c => c.localName === "li").length;
      const own = Number.parseInt(ol.getAttribute("start") || "", 10);
      if (!Number.isInteger(own) || own === 1) ol.setAttribute("start", String(pStart + pCount));
    });
    function copy(node, depth = 0, literal = false) {
      if (node.nodeType === Node.TEXT_NODE) return literal ? esc(node.data) : mailInline(node.data, false);
      if (depth > 90 || (node.nodeType !== Node.ELEMENT_NODE && node !== source.content)) return "";
      const tag = node.localName;
      if (ignored.has(tag) || (tag && node.namespaceURI !== "http://www.w3.org/1999/xhtml")) return "";
      if (tag === "img") return esc(node.getAttribute("alt") || "");
      const inner = Array.from(node.childNodes, child => copy(child, depth + 1, literal || tag === "pre" || tag === "code")).join("");
      if (!allowed.has(tag)) return inner;
      if (tag === "br" || tag === "hr") return `<${tag}>`;
      if (tag === "blockquote") return `<details open><summary>Mensagem citada</summary><blockquote>${inner}</blockquote></details>`;
      let attrs = "";
      if (tag === "a") {
        const href = (node.getAttribute("href") || "").trim();
        if (/^(?:https?:\/\/|mailto:|tel:)/i.test(href)) attrs += ` href="${esc(href)}" target="_blank" rel="noopener noreferrer"`;
      }
      if (tag === "ol") {
        const n = Number.parseInt(node.getAttribute("start") || "", 10);
        if (Number.isInteger(n) && n > 1 && n < 10000) attrs += ` start="${n}"`;
        if (node.hasAttribute("reversed")) attrs += " reversed";
      }
      if (tag === "li" && node.parentElement?.localName === "ol") {
        const n = Number.parseInt(node.getAttribute("value") || "", 10);
        if (Number.isInteger(n) && n > 0 && n < 10000) attrs += ` value="${n}"`;
      }
      if (tag === "td" || tag === "th") {
        for (const key of ["colspan", "rowspan"]) {
          const n = Number(node.getAttribute(key));
          if (Number.isInteger(n) && n > 1 && n <= 100) attrs += ` ${key}="${n}"`;
        }
      }
      const styles = [];
      for (const key of ["color", "background-color", "text-align", "font-weight", "font-style", "text-decoration-line"]) {
        const value = node.style.getPropertyValue(key) || (key === "color" && node.getAttribute("color"));
        if (value && /^[\w#.,% ()-]+$/.test(value) && CSS.supports(key, value)) styles.push(key + ":" + value);
      }
      if (styles.length) attrs += ` style="${esc(styles.join(";"))}"`;
      return `<${tag}${attrs}>${inner}</${tag}>`;
    }
    return copy(source.content);
  }

  function buildEmailSrcDoc(rawHtml) {
    const safeBody = sanitizeEmailHtml(rawHtml);
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
      <meta name="referrer" content="no-referrer"><style>
      html,body{margin:0;padding:0;background:#fff;color:#1d1d1f;font:14px/1.52 -apple-system,BlinkMacSystemFont,"SF Pro Text","SF Pro Display",system-ui,sans-serif;overflow-wrap:anywhere}
      body{display:flow-root}table{max-width:100%;border-collapse:collapse}td,th{padding:3px 6px}
      pre,code{white-space:pre-wrap;overflow-wrap:anywhere}
      a,summary{color:#007aff;cursor:pointer}summary{font-size:12px}
      blockquote{margin:6px 0;padding-left:12px;border-left:2px solid #007aff;color:#465770}
      ol{list-style:decimal outside;padding-left:1.8em;margin:0 0 .65em;counter-reset:none}ul{list-style:disc outside;padding-left:1.8em;margin:0 0 .65em}li{display:list-item}
    </style></head><body>${safeBody}</body></html>`;
  }

  function formatPlainEmailBodyHtml(rawText) {
    const text = String(rawText || "").replace(/\r\n?/g, "\n").trim();
    if (!text) return '<div class="zm-body-empty">Sem conteúdo textual disponível.</div>';
    const out = [];
    let group = "", lines = [], olNext = 1, lastOlEnd = 0;
    function flush() {
      if (!group) return;
      const inside = group === "blockquote" ? ' class="zm-email-quote"' : "";
      const items = group === "ul" || group === "ol";
      const body = items ? lines.map(l => `<li>${l}</li>`).join("") : lines.join("<br>");
      const startAttr = group === "ol" && olNext > 1 ? ` start="${olNext}"` : "";
      const html = `<${group}${inside}${startAttr} style="margin:0 0 .65em">${body}</${group}>`;
      lastOlEnd = group === "ol" ? olNext + lines.length - 1 : 0;
      out.push(group === "blockquote" ? `<details open><summary>Mensagem citada</summary>${html}</details>` : html);
      group = "";
      lines = [];
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) { flush(); continue; }
      const mark = line.match(/^\s*(>|&gt;|[-*+]\s+|\d+\.\s+)\s?/);
      const kind = !mark ? "p" : /^[>&]/.test(mark[1]) ? "blockquote" : /^\d/.test(mark[1]) ? "ol" : "ul";
      if (group !== kind) flush();
      if (kind === "ol" && group !== "ol") {
        // Lista quebrada por linha em branco ("1." repetido) continua a contagem da lista anterior adjacente.
        const num = Number.parseInt(mark[1], 10);
        olNext = Number.isInteger(num) && num > 1 ? num : (lastOlEnd > 0 ? lastOlEnd + 1 : 1);
      }
      group = kind;
      lines.push(mailInline(line.slice(mark?.[0].length || 0)));
    }
    flush();
    return `<div class="zm-body-text">${out.join("")}</div>`;
  }

  // ---- DEDUPLICACAO DE MENSAGENS (LISTA, REALTIME E CARREGAMENTO) ----

  function dedupeMessageList(list) {
    const byId = new Map();
    const idByMessageId = new Map();
    (Array.isArray(list) ? list : []).forEach((m) => {
      if (!m || !m.id) return;
      const mid = String(m.message_id || "").trim().toLowerCase();
      const canonical = mid && idByMessageId.has(mid) ? idByMessageId.get(mid) : String(m.id);
      const id = canonical;
      if (mid) idByMessageId.set(mid, id);
      const prev = byId.get(id);
      if (!prev) {
        byId.set(id, m);
        return;
      }
      const prevTs = Date.parse(prev.updated_at || prev.received_at || "") || 0;
      const nextTs = Date.parse(m.updated_at || m.received_at || "") || 0;
      const merged = nextTs >= prevTs ? { ...prev, ...m } : { ...m, ...prev };
      merged.id = prev.id || m.id;
      byId.set(id, merged);
    });
    return Array.from(byId.values());
  }

  // ---- LIMPEZA DE TEXTO AJUSTADO POR IA (CORPO PRONTO PARA ENVIO) ----

  function decodeHtmlEntitiesLite(text) {
    return String(text || "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, n) => {
        const code = Number(n);
        return Number.isFinite(code) ? String.fromCharCode(code) : "";
      });
  }

  function normalizeEmailSubjectKey(raw) {
    return norm(
      String(raw || "")
        .replace(/^\s*(?:(?:re|res|aw|sv|enc|fwd|fw)\s*(?:\[\d+\])?\s*:\s*)+/i, "")
        .replace(/\s+/g, " ")
    );
  }

  function ensureEmailParagraphBreaks(text) {
    let out = String(text || "");
    // Saudação no início: garante parágrafo próprio e linha em branco após o cumprimento (sem quebrar nomes quando a linha já termina após a vírgula).
    out = out.replace(/^(Prezad[oa]s?(?:\s+[^\n,!]{1,80})?[,!])[ \t]+(?=\S)/gmi, "$1\n\n");
    out = out.replace(/^(Bom dia|Boa tarde|Boa noite|Ol[aá]|Oi)([,!]?)[ \t]+(?=\S)/gmi, "$1$2\n\n");
    // Despedida no meio do texto corrido: separa em parágrafo próprio.
    out = out.replace(
      /([^\n])\s+(Atenciosamente|Cordialmente|Respeitosamente|Abraços|Grande abraço|Att\.?)\s*[,，]?\s*/g,
      "$1\n\n$2,\n"
    );
    const lines = out.replace(/\r\n?/g, "\n").split("\n");
    const fixed = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].replace(/[ \t]+$/g, "");
      const prev = fixed.length ? fixed[fixed.length - 1] : "";
      const isGreeting = /^(Prezad[oa]s?|Bom dia|Boa tarde|Boa noite|Ol[aá]|Oi)\b/i.test(line.trim());
      const isClosing = /^(Atenciosamente|Cordialmente|Respeitosamente|Abraços|Grande abraço|Att\.?|Sem mais,?)\b/i.test(line.trim());
      if ((isGreeting || isClosing) && prev.trim()) fixed.push("");
      fixed.push(line);
    }
    return fixed.join("\n");
  }

  const MIL_RANKS = "Ten Cel|Maj Brig|Ten Brig|Marechal|Brig|Cel|TC|Maj|Cap|1T|2T|Asp|Cad|SO|1S|2S|3S|Cb|S1|S2|Sd|Ten";
  const MIL_RANK_RE = new RegExp(`\\b(${MIL_RANKS})\\b\\.?`, "i");
  const MIL_RANK_LABEL = { tc: "Ten Cel", "ten cel": "Ten Cel", so: "SO", sd: "Sd", cb: "Cb", asp: "Asp", cad: "Cad" };
  const MIL_QUALIF = new Set("int av eng med inf art cav qoea qoint qsd qoc qse qcea qsa qesa qoem bce qcb".split(" "));
  const NAME_PARTICLES = new Set("de da do das dos e di du del".split(" "));

  function milRankLabel(raw) {
    const k = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (MIL_RANK_LABEL[k]) return MIL_RANK_LABEL[k];
    return k.replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/^(\d)([ts])$/i, (_, a, b) => a + b.toUpperCase());
  }

  // Extrai { rank, warName, greetingName } a partir de From, assinatura e diretorio conhecido.
  function extractMilitaryAddressee(msg, directory) {
    const fromName = String(msg?.from_name || msg?.sender_name || "").trim();
    const fromEmail = String(msg?.from_email || "").trim().toLowerCase();
    const local = fromEmail.split("@")[0].replace(/[^a-z0-9]/g, "");
    const isFab = /@(?:[a-z0-9-]+\.)*fab\.mil\.br$/.test(fromEmail);
    const body = String(msg?.body_text || msg?.body_clean || msg?.body_snippet || "");
    const tail = body.replace(/\r\n?/g, "\n").split("\n").filter(l => !/^\s*>/.test(l)).slice(-40);
    let rank = "", fullName = "", sigWar = "";
    const rankAfter = fromName.match(new RegExp(`^(.*?)\\s*[-–,/]\\s*(${MIL_RANKS})\\b(?:\\s+([A-Za-zÀ-ú]{2,6}))?\\s*$`, "i"));
    if (rankAfter) { rank = rankAfter[2]; fullName = rankAfter[1].trim(); }
    const candidates = [];
    for (const raw of tail) {
      const line = raw.trim();
      if (!line || line.length > 90) continue;
      let m = line.match(new RegExp(`^(.{3,70}?)\\s*[-–,/]\\s*(${MIL_RANKS})\\b(?:\\s+([A-Za-zÀ-ú]{2,6}))?\\s*$`, "i"));
      if (m) { candidates.push({ name: m[1].trim(), rank: m[2] }); continue; }
      m = line.match(new RegExp(`^(${MIL_RANKS})\\b\\s+(?:([A-Za-z]{2,6})\\s+)?([A-ZÀ-Ú][A-Za-zÀ-ú]{2,})\\s*$`));
      if (m) {
        const second = m[2] && !MIL_QUALIF.has(m[2].toLowerCase()) ? m[2] : "";
        candidates.push({ name: "", rank: m[1], war: m[3] || second });
      }
    }
    const fromTokens = fullName.toLowerCase().split(/\s+/).filter(Boolean);
    const cand = candidates.reverse().find(c => c.name && fromTokens.length && c.name.toLowerCase().split(/\s+/).some(t => fromTokens.includes(t)))
      || candidates.find(c => c.name) || candidates[0];
    if (!rank && cand) rank = cand.rank;
    if (!fullName && cand?.name) fullName = cand.name;
    if (cand?.war) sigWar = cand.war;
    if (!rank) {
      const m = fromName.match(MIL_RANK_RE);
      if (m) rank = m[1];
    }
    const nameTokens = (fullName || fromName.replace(MIL_RANK_RE, "")).split(/[\s]+/).map(t => t.replace(/[^A-Za-zÀ-ú]/g, "")).filter(t => t.length >= 2 && !NAME_PARTICLES.has(t.toLowerCase()));
    const dir = directory && typeof directory === "object" ? (directory[fromEmail] || directory[fromEmail.split("@")[0]]) : null;
    let war = "";
    if (dir) war = String(dir.war_name || dir.nome_guerra || dir.warName || "").trim();
    if (!war && sigWar) war = sigWar;
    if (!war && isFab && local) {
      // Prefixo do e-mail FAB casando com um sobrenome ("alves..." -> Alves). Evita o primeiro nome.
      const pool = nameTokens.slice(1).length ? nameTokens.slice(1) : nameTokens;
      const hits = pool.filter(t => t.length >= 3 && local.startsWith(t.toLowerCase()));
      if (hits.length) war = hits.sort((a, b) => b.length - a.length)[0];
      else {
        const loose = pool.filter(t => t.length >= 4 && local.includes(t.toLowerCase()));
        if (loose.length) war = loose[0];
      }
    }
    if (!war && rank && nameTokens.length > 1) war = nameTokens[nameTokens.length - 1];
    if (!rank && !war) return null;
    const rankLabel = rank ? milRankLabel(rank) : "";
    const cap = (w) => w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "";
    return { rank: rankLabel, warName: cap(war), greetingName: [rankLabel, cap(war)].filter(Boolean).join(" ") };
  }

  // Reescreve a saudacao do rascunho para Posto/Graduacao + Nome de Guerra.
  function applyMilitaryGreeting(text, msg, directory) {
    const body = String(text || "");
    const who = extractMilitaryAddressee(msg, directory);
    if (!body || !who || !who.rank || !who.warName) return body;
    return body.replace(/^(\s*)(Prezad[oa])\b[^\n,!]{0,80}([,!]?)/i, (_, ws, p, punct) => `${ws}${p} ${who.greetingName}${punct || ","}`);
  }

  function sanitizeAiEmailText(raw) {
    let text = String(raw ?? "").trim();
    if (!text) return "";
    if (/\[native code\]/i.test(text) || /^function\s*\w*\s*\(/.test(text)) return "";

    // Alguns modelos devolvem JSON estruturado mesmo pedindo texto puro.
    if (/^\{[\s\S]*\}$/.test(text)) {
      try {
        const obj = JSON.parse(text);
        const candidate = obj?.text || obj?.result || obj?.reply || obj?.body || obj?.body_text || obj?.email;
        if (typeof candidate === "string" && candidate.trim()) text = candidate;
      } catch (_) {}
    }

    text = text.replace(/\r\n?/g, "\n");

    // Blocos de código markdown: preserva apenas o conteúdo.
    text = text.replace(/^```[a-zA-Z0-9_-]*\s*$/gm, "").replace(/```/g, "");

    // Se o modelo devolver HTML, converte para texto limpo respeitando quebras.
    if (/<(?:p|br|div|li|ul|ol|strong|b|em|i|h[1-6])\b/i.test(text)) {
      text = text
        .replace(/<\s*br\s*\/?\s*>/gi, "\n")
        .replace(/<\s*\/\s*(?:p|div|li|h[1-6]|blockquote|tr)\s*>/gi, "\n")
        .replace(/<\s*li[^>]*>/gi, "- ")
        .replace(/<\s*\/?\s*(?:strong|b|em|i|u|span|a|blockquote|font|small|sub|sup)[^>]*>/gi, "")
        .replace(/<[^>]+>/g, "");
      text = decodeHtmlEntitiesLite(text);
    }

    // Remove preâmbulo/posfácio típicos de IA.
    text = text.replace(
      /^(?:(?:claro|com certeza|certamente)[,!.]?\s*)?(?:aqui (?:est[aá]|vai)|segue|abaixo(?: est[aá])?|texto ajustado|vers[aã]o (?:ajustada|revisada))[^\n]{0,140}:\s*\n*/i,
      ""
    );
    text = text.replace(/\n*(?:espero que (?:isso )?ajude|qualquer d[uú]vida[^\n]*|se precisar de (?:mais )?ajustes?[^\n]*?)\.?\s*$/i, "");
    text = text.replace(/^"(.*)"$/s, "$1");

    // Markdown bruto: títulos, citações, negrito, itálico, código, links e réguas.
    text = text.replace(/^\s{0,3}#{1,6}\s+(.+)$/gm, "\n$1\n");
    text = text.replace(/^\s{0,3}>\s?/gm, "");
    text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, "$1")
      .replace(/\*\*([^*\n]+)\*\*/g, "$1")
      .replace(/__([^_\n]+)__/g, "$1");
    text = text.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1$2");
    text = text.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, "$1$2");
    text = text.replace(/`([^`\n]+)`/g, "$1");
    text = text.replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, "");
    text = text.replace(/^\s*[*•]\s+/gm, "- ");
    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1 ($2)");

    // Padrão institucional e pontuação.
    text = text.replace(/C[eé]lula\s+de\s+Contratos/gi, "Subseção de Contratos");
    text = text.replace(/[—–]{2,}/g, "—");
    text = text.replace(/\s*--+\s*/g, " - ");

    // Espaços, linhas em branco e resíduos de markdown remanescentes.
    text = text.replace(/[ \t]+$/gm, "").replace(/[ \t]{2,}/g, " ");
    text = text.replace(/^\s*\*\*\s*/gm, "").replace(/\*\*/g, "");
    text = text.replace(/^\s*#{1,6}\s*/gm, "");
    text = text.replace(/\n{3,}/g, "\n\n");
    text = ensureEmailParagraphBreaks(text);
    text = text.replace(/\n{3,}/g, "\n\n").trim();
    return text;
  }

  // ---- CADEIA COMPLETA DE E-MAILS (THREADS) ----

  function getMessageHeaderIds(msg) {
    const ids = new Set();
    const addOne = (v) => {
      if (v === null || v === undefined) return;
      const s = String(v).trim().toLowerCase();
      if (!s) return;
      if (/\s/.test(s) && /<[^<>\s]+>/.test(s)) {
        s.split(/\s+/).forEach((part) => addOne(part));
        return;
      }
      ids.add(s);
    };
    addOne(msg?.message_id);
    addOne(msg?.in_reply_to);
    const refs = msg?.references ?? msg?.email_references ?? msg?.reference_ids;
    if (Array.isArray(refs)) refs.forEach(addOne);
    else if (typeof refs === "string") addOne(refs);
    return ids;
  }

  function getThreadMessages(msg) {
    if (!msg) return [];
    const base = getVisibleBaseMessages();
    const selectedIds = new Set([String(msg.id)]);
    const threadIds = new Set();
    const headerIds = new Set(getMessageHeaderIds(msg));
    const msgThread = String(msg.thread_id || "").trim().toLowerCase();
    if (msgThread) threadIds.add(msgThread);
    const subjectKey = normalizeEmailSubjectKey(msg.subject);

    let changed = true;
    while (changed) {
      changed = false;
      base.forEach((candidate) => {
        const cid = String(candidate.id);
        if (selectedIds.has(cid)) return;
        const cThread = String(candidate.thread_id || "").trim().toLowerCase();
        const cHeaders = getMessageHeaderIds(candidate);
        let linked = false;
        if (cThread && threadIds.has(cThread)) linked = true;
        if (!linked) {
          for (const id of cHeaders) {
            if (headerIds.has(id)) {
              linked = true;
              break;
            }
          }
        }
        if (!linked && subjectKey && subjectKey.length >= 3) {
          if (normalizeEmailSubjectKey(candidate.subject) === subjectKey) linked = true;
        }
        if (!linked) return;
        selectedIds.add(cid);
        if (cThread) threadIds.add(cThread);
        cHeaders.forEach((id) => headerIds.add(id));
        changed = true;
      });
    }

    return base
      .filter((m) => selectedIds.has(String(m.id)))
      .sort((a, b) => {
        const ta = Date.parse(a.received_at || a.created_at || "") || 0;
        const tb = Date.parse(b.received_at || b.created_at || "") || 0;
        if (ta !== tb) return ta - tb;
        return String(a.id).localeCompare(String(b.id));
      });
  }

  function isOutboundMessage(msg) {
    return String(msg?.direction || "").trim().toLowerCase() === "outbound";
  }

  function renderMessageBodyHTML(msg) {
    const rawHtml = String(msg?.body_html || "").trim();
    const bodyText = String(msg?.body_text || msg?.body_clean || msg?.body_snippet || "").trim();
    if (rawHtml) {
      return `<iframe class="zm-email-iframe" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" title="Corpo do e-mail" srcdoc="${esc(buildEmailSrcDoc(rawHtml))}" onload="window.SCONT_ZIMBRA_HUB.resizeEmailFrame(this)"></iframe>`;
    }
    return formatPlainEmailBodyHtml(bodyText);
  }

  function renderThreadSectionHTML(selectedMsg, thread) {
    if (!thread || thread.length <= 1) return "";
    const latestId = String(thread[thread.length - 1].id);
    return `
      <section class="zm-thread-section" aria-label="Cadeia completa de e-mails (${thread.length} mensagens)">
        <div class="zm-thread-head">
          <span>Cadeia de e-mails</span>
          <span class="sg-sec-meta">${thread.length} mensagens · mais recente expandida</span>
        </div>
        <div class="zm-thread-list">
          ${thread.map((m) => {
            const mid = String(m.id);
            const isLatest = mid === latestId;
            const manual = zm.threadOpen[mid];
            const isOpen = isLatest ? manual !== false : manual === true;
            const outbound = isOutboundMessage(m);
            const toStr = formatAddressList(m.to_list);
            const ccStr = formatAddressList(m.cc_list);
            return `
              <details class="zm-thread-item ${outbound ? "is-outbound" : "is-inbound"} ${mid === String(selectedMsg.id) ? "is-selected" : ""}" data-zm-thread-id="${esc(mid)}" ${isOpen ? "open" : ""} ontoggle="window.SCONT_ZIMBRA_HUB.onThreadToggle('${esc(mid)}', this.open)">
                <summary class="zm-thread-summary">
                  <span class="zm-thread-dir">${outbound ? "Enviada" : "Recebida"}</span>
                  <span class="zm-thread-from">${esc(formatSenderDisplay(m))}</span>
                  <span class="zm-thread-date tabular">${esc(formatFullDateTime(m.received_at))}</span>
                  <span class="zm-thread-subj">${esc(m.subject || "Sem assunto")}</span>
                </summary>
                <div class="zm-thread-body">
                  <div class="zm-thread-meta">
                    <span><strong>De:</strong> ${esc(formatSenderDisplay(m))}${m.from_email ? ` &lt;${esc(m.from_email)}&gt;` : ""}</span>
                    ${toStr ? `<span><strong>Para:</strong> ${esc(toStr)}</span>` : ""}
                    ${ccStr ? `<span><strong>Cc:</strong> ${esc(ccStr)}</span>` : ""}
                  </div>
                  <div class="zm-thread-body-card">${renderMessageBodyHTML(m)}</div>
                </div>
              </details>`;
          }).join("")}
        </div>
      </section>
    `;
  }

  function resizeEmailFrame(frame) {
    const body = frame.contentDocument?.body;
    if (!body) return;
    frame.mailObserver?.disconnect();
    const resize = () => {
      frame.style.height = Math.ceil(body.getBoundingClientRect().height + 2) + "px";
    };
    resize();
    frame.mailObserver = new ResizeObserver(resize);
    frame.mailObserver.observe(body);
  }

  function isMessageRead(msg) {
    if (!msg) return true;
    const id = String(msg.id);
    if (typeof zm.readIds[id] === "boolean") return zm.readIds[id];
    const st = String(msg.triage_status || "").toLowerCase();
    return st === "done" || st === "ignored" || st === "draft_created";
  }

  function isMessageFlagged(msgOrId) {
    const id = String(typeof msgOrId === "object" && msgOrId ? msgOrId.id : msgOrId || "");
    return Boolean(id && zm.flaggedIds[id]);
  }

  function getMessageLabels(msgId) {
    const arr = zm.labelsById[String(msgId)];
    return Array.isArray(arr) ? arr : [];
  }

  function formatStatusLabel(status) {
    return STATUS_LABELS[String(status || "").toLowerCase()] || "Caixa de Entrada";
  }

  function formatRelativeTime(isoStr) {
    if (!isoStr) return "";
    const dt = new Date(isoStr);
    const ts = dt.getTime();
    if (!Number.isFinite(ts) || ts <= 0) return "";
    const diffSec = Math.floor((Date.now() - ts) / 1000);
    if (diffSec < 45) return "agora";
    if (diffSec < 3600) return `há ${Math.max(1, Math.floor(diffSec / 60))} min`;
    if (diffSec < 86400) return `há ${Math.floor(diffSec / 3600)} h`;
    const now = new Date();
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (
      dt.getFullYear() === yesterday.getFullYear() &&
      dt.getMonth() === yesterday.getMonth() &&
      dt.getDate() === yesterday.getDate()
    ) {
      return "ontem";
    }
    const meses = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
    return `${String(dt.getDate()).padStart(2, "0")} ${meses[dt.getMonth()] || ""}`;
  }

  function formatFullDateTime(isoStr) {
    if (!isoStr) return "";
    const dt = new Date(isoStr);
    if (!Number.isFinite(dt.getTime())) return "";
    try {
      return dt.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch (_) {
      return formatRelativeTime(isoStr);
    }
  }

  function formatSyncTimestamp(isoStr) {
    if (!isoStr) return "Nunca sincronizado";
    const rel = formatRelativeTime(isoStr);
    const dt = new Date(isoStr);
    const hh = String(dt.getHours()).padStart(2, "0");
    const mm = String(dt.getMinutes()).padStart(2, "0");
    return rel ? `${rel} (${hh}:${mm})` : `${hh}:${mm}`;
  }

  function formatSenderDisplay(msg) {
    const name = String(msg?.from_name || "").trim();
    const email = String(msg?.from_email || "").trim();
    if (name && name.toLowerCase() !== email.toLowerCase()) return name;
    if (email) return email.split("@")[0] || email;
    return "Remetente não informado";
  }

  function formatAddressList(arr) {
    if (!Array.isArray(arr) || !arr.length) return "";
    return arr
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (item && typeof item === "object") return item.email || item.address || item.name || "";
        return "";
      })
      .filter(Boolean)
      .join(", ");
  }

  function formatFileSize(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  }

  // ---- RESOLUCAO DE CONTRATOS / PAGS E ANEXOS PDF ----

  function findContratoByRef(contratoStr, pagStr) {
    const list = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    if (!list.length) return null;
    const ctNorm = norm(contratoStr).replace(/\s+/g, "");
    const pagDig = digits(pagStr);
    if (ctNorm) {
      const byNum = list.find((c) => {
        const cn = norm(c.numero_contrato).replace(/\s+/g, "");
        return cn && (cn === ctNorm || cn.includes(ctNorm) || ctNorm.includes(cn));
      });
      if (byNum) return byNum;
    }
    if (pagDig.length >= 9) {
      const byPag = list.find((c) => {
        const cp = digits(c.pag || c.nup || "");
        return cp && (cp === pagDig || cp.endsWith(pagDig) || pagDig.endsWith(cp));
      });
      if (byPag) return byPag;
    }
    return null;
  }

  function extractPdfAttachments(msg) {
    const meta = Array.isArray(msg?.attachments_meta) ? msg.attachments_meta : [];
    const hasExtractedText = String(msg?.attachments_text || "").trim().length > 0;
    return meta
      .filter((a) => a && (a.is_pdf || /\.pdf$/i.test(String(a.filename || ""))))
      .map((a, idx) => ({
        index: idx,
        filename: String(a.filename || `Anexo_${idx + 1}.pdf`).trim(),
        sizeLabel: formatFileSize(a.size_bytes),
        canOpen: Boolean(a.text_extracted || hasExtractedText || a.url || a.storage_url),
        url: a.url || a.storage_url || "",
      }));
  }

  function extractTextForAttachment(msg, filename) {
    const full = String(msg?.attachments_text || "").trim();
    if (!full) return "";
    const marker = `[Anexo PDF: ${filename}]`;
    const pos = full.indexOf(marker);
    if (pos >= 0) {
      const rest = full.slice(pos);
      const nextIdx = rest.indexOf("\n\n[Anexo PDF:", marker.length);
      return (nextIdx > 0 ? rest.slice(0, nextIdx) : rest).trim();
    }
    return full;
  }

  // ---- TELEMETRIA DO AGENTE & KEYCHAIN ----

  function extractZimbraTelemetry(agents) {
    if (!Array.isArray(agents) || !agents.length) {
      return { online: false, zimbraHealth: null, localAi: null };
    }
    const now = Date.now();
    const sorted = agents.slice().sort((a, b) =>
      String(b.last_heartbeat_at || "").localeCompare(String(a.last_heartbeat_at || ""))
    );
    const onlineAgents = sorted.filter((a) => {
      const hb = a?.last_heartbeat_at ? new Date(a.last_heartbeat_at).getTime() : 0;
      return hb > 0 && (now - hb) < 90000;
    });
    const primary = onlineAgents.find((a) => a.session_health?.zimbra) || onlineAgents[0] || sorted[0];
    const hb = primary?.last_heartbeat_at ? new Date(primary.last_heartbeat_at).getTime() : 0;
    const online = hb > 0 && (now - hb) < 90000;
    const zh = primary?.session_health?.zimbra || null;
    const lai = primary?.local_ai
      || primary?.session_health?.local_ai
      || primary?.session_health?.zimbra?.local_ai
      || primary?.session_health?.sigadaer?.local_ai
      || null;
    return { online, zimbraHealth: zh, localAi: lai };
  }

  function getVisibleSyncStates() {
    const hidePers = shouldHidePersonal();
    return (zm.syncStates || [])
      .filter((s) => !(hidePers && (s.mailbox === "pessoal" || String(s.account || "").toLowerCase().includes("dornaswod"))))
      .slice()
      .sort((a, b) => (a.mailbox === "institucional" ? -1 : 1) - (b.mailbox === "institucional" ? -1 : 1));
  }

  function getSyncAlertInfo() {
    if (zm.lastSyncDiagError) {
      return {
        tone: "err",
        title: "Diagnóstico da sincronização",
        detail: zm.lastSyncDiagError,
      };
    }

    if (zm.agentChecked && !zm.agentOnline) {
      return {
        tone: "warn",
        title: "Daemon local (scont-agent) offline",
        detail: "Nenhum agente respondeu nos últimos 90s. Inicie ou reinicie o scont-agent no Mac para sincronizar ou salvar rascunhos.",
      };
    }

    const missingAccounts = [];
    const accountsObj = zm.zimbraHealth?.accounts;
    if (accountsObj && typeof accountsObj === "object") {
      Object.entries(accountsObj).forEach(([email, info]) => {
        if (!info || info.keychain_ok === true) return;
        const isPers = String(info.mailbox || "").toLowerCase() === "pessoal" || email.includes("dornaswod");
        if (shouldHidePersonal() && isPers) return;
        missingAccounts.push(email);
      });
    }
    if (missingAccounts.length > 0) {
      return {
        tone: "err",
        title: "Senha hub-scont ausente no Keychain deste Mac",
        detail: `Cadastre a senha de aplicativo (serviço scont-zimbra) no Keychain para ${missingAccounts.join(" e ")}.`,
      };
    }

    const visibleStates = getVisibleSyncStates();
    const errRow = visibleStates.find((s) => String(s.last_error || "").trim().length > 0);
    if (errRow) {
      const boxLabel = errRow.mailbox === "pessoal" ? "dornaswod@fab.mil.br" : "contratos.basm@fab.mil.br";
      return {
        tone: "warn",
        title: `Atenção na caixa ${boxLabel}`,
        detail: diagnoseSyncError(errRow.last_error),
      };
    }

    return null;
  }

  // ---- MONTAGEM DA ABA DE PRIMEIRO NIVEL ("Zimbra") ----

  function updateTabBadge() {
    const btn = document.querySelector('.tab-btn[data-tab="zimbra_hub"]');
    if (!btn) return;
    const unreadCount = getVisibleBaseMessages().filter(
      (m) => isActionableStatus(m.triage_status) && !isMessageRead(m)
    ).length;
    let badge = btn.querySelector(".zimbra-tab-badge");
    if (unreadCount > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "sigadaer-tab-badge zimbra-tab-badge";
        btn.appendChild(badge);
      }
      badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    } else if (badge) {
      badge.remove();
    }
  }

  function ensureTabMounted() {
    const inner = document.querySelector(".tab-bar-inner");
    if (!inner) return;
    let btn = inner.querySelector('.tab-btn[data-tab="zimbra_hub"]');
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tab-btn zimbra-tab-btn";
      btn.dataset.tab = "zimbra_hub";
      btn.setAttribute("onclick", "switchTab('zimbra_hub')");
      btn.innerHTML = `
        ${window.SCONT_ICONS ? window.SCONT_ICONS.icon("tab-mail", { size: 21 }) : '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>'}
        <span class="dock-label">Zimbra</span>`;
      const sigBtn = inner.querySelector('.tab-btn[data-tab="sigadaer_hub"]');
      const cockpitBtn = inner.querySelector('.tab-btn[data-tab="cockpit"]');
      if (sigBtn && sigBtn.nextSibling) inner.insertBefore(btn, sigBtn.nextSibling);
      else if (cockpitBtn) inner.insertBefore(btn, cockpitBtn);
      else inner.appendChild(btn);
    }
    if (host().ui) btn.classList.toggle("active", host().ui.tab === "zimbra_hub");
    updateTabBadge();
  }

  // ---- CARREGAMENTO E REALTIME ----

  function scheduleReload(delayMs = 350) {
    if (zm.reloadTimer) clearTimeout(zm.reloadTimer);
    zm.reloadTimer = setTimeout(() => {
      zm.reloadTimer = null;
      loadAll(true);
    }, delayMs);
  }

  async function refreshAgentHealth() {
    if (!sb()) return { online: zm.agentOnline };
    try {
      const agentRes = await sb()
        .from("cockpit_agent_status")
        .select("agent_id,status,last_heartbeat_at,session_health")
        .order("last_heartbeat_at", { ascending: false })
        .limit(6);
      if (!agentRes.error && Array.isArray(agentRes.data)) {
        const tel = extractZimbraTelemetry(agentRes.data);
        zm.agentOnline = tel.online;
        zm.agentChecked = true;
        if (tel.zimbraHealth) zm.zimbraHealth = tel.zimbraHealth;
        if (tel.localAi) zm.localAi = tel.localAi;
        return tel;
      }
    } catch (_) {}
    return { online: zm.agentOnline };
  }

  async function loadEntityLinksSafe() {
    if (!sb() || !zm.entityLinksAvailable) return;
    try {
      const res = await sb()
        .from("hub_entity_links")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (res?.error) {
        if (isMissingTableError(res.error)) zm.entityLinksAvailable = false;
        zm.entityLinks = [];
        return;
      }
      const allowPers = isGestorUser();
      const rows = Array.isArray(res?.data) ? res.data : [];
      zm.entityLinks = allowPers ? rows : rows.filter((r) => !isLinkPersonalOnly(r));
    } catch (_) {
      zm.entityLinks = [];
    }
  }

  let mailSession = 0;
  async function loadAll(force = false) {
    const session = mailSession;
    if (!sb() || zm.loading) return;
    if (zm.loaded && !force) return;
    zm.loading = true;
    try {
      const [msgRes, syncRes, agentRes] = await Promise.all([
        sb().from("zimbra_messages").select("*").order("received_at", { ascending: false }).limit(300),
        sb().from("zimbra_sync_state").select("*").order("mailbox", { ascending: true }),
        sb().from("cockpit_agent_status").select("agent_id,status,last_heartbeat_at,session_health").order("last_heartbeat_at", { ascending: false }).limit(6),
        loadEntityLinksSafe(),
      ]);

      if (session !== mailSession) return;
      if (msgRes.error) {
        zm.lastSyncDiagError = diagnoseSyncError(`SUPABASE_ERROR: ${msgRes.error.code || ""} ${msgRes.error.message || ""}`);
      } else if (Array.isArray(msgRes.data)) {
        const allowPers = isGestorUser();
        const uniqueRows = dedupeMessageList(msgRes.data);
        zm.messages = allowPers ? uniqueRows : uniqueRows.filter((m) => !isPersonalOnly(m));
        const existing = new Set(zm.messages.map((m) => String(m.id)));
        Object.keys(zm.selectedIds).forEach((id) => {
          if (!existing.has(id)) delete zm.selectedIds[id];
        });
        if (zm.selectedId && !existing.has(zm.selectedId)) {
          zm.selectedId = "";
        }
      }
      if (!syncRes.error && Array.isArray(syncRes.data)) {
        zm.syncStates = syncRes.data;
      }
      if (!agentRes.error && Array.isArray(agentRes.data)) {
        const tel = extractZimbraTelemetry(agentRes.data);
        zm.agentOnline = tel.online;
        zm.agentChecked = true;
        if (tel.zimbraHealth) zm.zimbraHealth = tel.zimbraHealth;
        if (tel.localAi) zm.localAi = tel.localAi;
      }

      zm.loaded = true;
      updateTabBadge();
      if (!window.__SCONT_HYDRATING) {
        rerender();
      }
    } catch (err) {
      console.error("[hub-zimbra] loadAll:", err);
    } finally {
      if (session === mailSession) zm.loading = false;
    }
  }

  function openUnread(id) {
    window.SCONT_NOTIF?.close();
    window.switchTab?.("zimbra_hub", {preserveSublevel:true});
    Object.assign(zm, {mailboxFilter:"all", statusFilter:"inbox", q:"", activeLabelFilter:"", onlyUnread:!id, mobileView:"list", mobileDetailOpen:false});
    if (id && getMessageById(id)) selectMessage(id);
    else rerender();
  }

  function applyMail(rec, live = false) {
    if (!rec?.id) return;
    if (!isGestorUser() && isPersonalOnly(rec)) return;
    const id = String(rec.id);
    const idx = zm.messages.findIndex(m => String(m.id) === id);
    const prev = zm.messages[idx];
    if (prev && rec.updated_at && prev.updated_at && Date.parse(rec.updated_at) <= Date.parse(prev.updated_at)) return;
    if (prev) {
      zm.messages[idx] = {...prev, ...rec};
      // Remove eventuais cópias duplicadas do mesmo id sem mudar a posição da linha.
      zm.messages = zm.messages.filter((m, i) => i === idx || String(m.id) !== id);
    } else {
      zm.messages = zm.messages.filter((m) => String(m.id) !== id);
      zm.messages.unshift(rec);
    }
    if (!live || prev || isMessageRead(rec) || isOutboundMessage(rec) || (shouldHidePersonal() && isPersonalOnly(rec))) return;
    const title = "Zimbra · Novo e-mail";
    const onClick = () => openUnread(rec.id);
    const sender = formatSenderDisplay(rec);
    const body = `${sender ? sender + ": " : ""}${rec.subject || "Abrir mensagem"}`;
    window.ScontMotion?.pushBanner?.({id:"mail_"+rec.id, title, tone:"info", body, onClick, duration:6000});
    window.SCONT_LIVE_NOTIFY?.notify({source:"zimbra", title, body: body || "Abra o Hub para ler.", tag:"mail_"+rec.id, onClick});
  }

  function paintMail(silent = false) {
    zm.messages = dedupeMessageList(zm.messages);
    zm.messages.sort((a,b) => String(b.received_at || "").localeCompare(String(a.received_at || "")));
    zm.messages.length = Math.min(zm.messages.length, 300);
    updateTabBadge();
    window.SCONT_NOTIF?.refresh({silent});
    if (!zm.composer) rerender();
  }

  function subscribeRealtime() {
    if (!sb() || zm.channel) return;
    zm.channel = sb()
      .channel("scont-zimbra-hub-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "zimbra_messages" }, (payload) => {
        const rec = payload?.new;
        if (payload?.eventType === "DELETE" && payload?.old?.id) {
          const delId = String(payload.old.id);
          zm.messages = zm.messages.filter((m) => String(m.id) !== delId);
          delete zm.selectedIds[delId];
          if (zm.selectedId === delId) zm.selectedId = "";
          paintMail(true);
          return;
        }
        if (rec && rec.id) {
          applyMail(rec, payload.eventType === "INSERT");
          paintMail();
        } else {
          scheduleReload(300);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "zimbra_sync_state" }, ({new:row,old,eventType}) => {
        const box = row?.mailbox || old?.mailbox;
        if (!box) return;
        zm.syncStates = zm.syncStates.filter(r => r.mailbox !== box);
        if (eventType !== "DELETE") zm.syncStates.push(row);
        if (!zm.composer) rerender();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "cockpit_agent_status" }, (payload) => {
        const rec = payload?.new;
        if (!rec) return;
        let changed = false;
        const hb = rec.last_heartbeat_at ? new Date(rec.last_heartbeat_at).getTime() : 0;
        if (hb > 0 && (Date.now() - hb) < 90000) {
          zm.agentOnline = true;
          zm.agentChecked = true;
          changed = true;
        }
        if (rec.session_health?.zimbra) {
          zm.zimbraHealth = rec.session_health.zimbra;
          changed = true;
        }
        const lai = rec.local_ai || rec.session_health?.local_ai || rec.session_health?.zimbra?.local_ai;
        if (lai) {
          zm.localAi = lai;
          changed = true;
        }
        if (changed) rerender();
      });
    window.scontWatch(zm, "channel", subscribeRealtime, {zimbra_messages: row => applyMail(row, true)}, () => paintMail(true));
  }

  // ---- FILTRAGEM E CONTADORES ----

  function getVisibleBaseMessages() {
    const hidePers = shouldHidePersonal();
    return dedupeMessageList(zm.messages || []).filter((m) => {
      if (hidePers && isPersonalOnly(m)) return false;
      return true;
    });
  }

  function isActionableStatus(st) {
    const s = String(st || "").toLowerCase();
    return s !== "done" && s !== "ignored";
  }

  function getCounts() {
    const base = getVisibleBaseMessages();
    const hidePers = shouldHidePersonal();
    const inst = base.filter((m) => getMailboxes(m).includes("institucional") && isActionableStatus(m.triage_status)).length;
    const pers = hidePers
      ? 0
      : base.filter((m) => getMailboxes(m).includes("pessoal") && isActionableStatus(m.triage_status)).length;
    const totalZimbra = base.filter((m) => isActionableStatus(m.triage_status)).length;
    const unread = base.filter((m) => isActionableStatus(m.triage_status) && !isMessageRead(m)).length;
    return { inst, pers, totalZimbra, unread };
  }

  function getFilteredMessages(externalQuery) {
    const qRaw = externalQuery !== undefined ? externalQuery : zm.q;
    const qNorm = norm(qRaw);

    return getVisibleBaseMessages().filter((m) => {
      const mbs = getMailboxes(m);
      if (zm.mailboxFilter === "institucional" && !mbs.includes("institucional")) return false;
      if (zm.mailboxFilter === "pessoal" && !mbs.includes("pessoal")) return false;

      const st = String(m.triage_status || "pending_filter").toLowerCase();
      if (zm.statusFilter === "inbox" && (st === "done" || st === "ignored")) return false;
      if (zm.statusFilter === "draft_created" && st !== "draft_created") return false;
      if (zm.statusFilter === "done" && st !== "done") return false;
      if (zm.statusFilter === "ignored" && st !== "ignored") return false;

      if (zm.onlyUnread && isMessageRead(m)) return false;

      if (zm.activeLabelFilter) {
        const lbls = getMessageLabels(m.id);
        if (!lbls.includes(zm.activeLabelFilter)) return false;
      }

      if (qNorm) {
        const refs = m.detected_refs || {};
        const refText = [
          ...(refs.pags || []),
          ...(refs.contratos || []),
          ...(refs.processos || []),
          ...(refs.empenhos || []),
        ].join(" ");
        const attText = (m.attachments_meta || []).map((a) => a?.filename || "").join(" ");
        const hay = norm([
          m.from_name,
          m.from_email,
          m.subject,
          m.ai_summary,
          m.body_snippet,
          refText,
          attText,
        ].join(" "));
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
  }

  function getSelectedMessage(list) {
    const items = Array.isArray(list) ? list : getFilteredMessages();
    if (!items.length) return null;
    if (zm.selectedId) {
      const found = items.find((m) => String(m.id) === zm.selectedId);
      if (found) return found;
    }
    return items[0];
  }

  // ---- FILA DE COMANDOS NO SUPABASE ----

  async function enqueueZimbraJob(action, params, opts = {}) {
    const mode = opts.mode || "read_only";
    if (!sb()) {
      toast("Sessão Supabase não inicializada.");
      return null;
    }
    try {
      const userRes = await sb().auth.getUser();
      const uid = userRes?.data?.user?.id;
      if (!uid) {
        toast("Faça login para sincronizar ou enviar comandos ao Zimbra.");
        return null;
      }
      const { data, error } = await sb()
        .from("cockpit_jobs")
        .insert({
          created_by: uid,
          plugin: "zimbra",
          action,
          mode,
          params: params || {},
        })
        .select("*")
        .single();
      if (error) throw error;
      return data;
    } catch (err) {
      const diag = diagnoseSyncError(`SUPABASE_ERROR: ${err?.code || ""} ${err?.message || err}`);
      zm.lastSyncDiagError = diag;
      toast(diag);
      console.error("[hub-zimbra] enqueueZimbraJob:", err);
      return null;
    }
  }

  function watchJob(jobId, meta) {
    if (!jobId || !sb()) return;
    zm.pendingJobs[jobId] = meta;
    let attempts = 0;
    let pendingPolls = 0;
    const poll = async () => {
      if (!zm.pendingJobs[jobId]) return;
      attempts += 1;
      try {
        const { data, error } = await sb().from("cockpit_jobs").select("*").eq("id", jobId).single();
        if (error) {
          const diag = diagnoseSyncError(`SUPABASE_ERROR: ${error.code || ""} ${error.message || ""}`);
          finishWatchedJob({ id: jobId, status: "failed", error_message: diag });
          return;
        }
        if (data) {
          const st = String(data.status || "").toLowerCase();
          if (st === "completed" || st === "failed" || st === "cancelled" || st === "expired") {
            finishWatchedJob(data);
            return;
          }
          if (st === "pending") {
            pendingPolls += 1;
            // Se ficou ~15s em "pending", nenhum scont-agent ativo consumiu a fila
            if (pendingPolls >= 18) {
              finishWatchedJob({
                id: jobId,
                status: "failed",
                error_message: "DAEMON_OFFLINE: Daemon local (scont-agent) offline ou sem responder à fila de comandos.",
              });
              return;
            }
          } else {
            pendingPolls = 0;
          }
        }
      } catch (_) {}
      if (attempts < 70 && zm.pendingJobs[jobId]) {
        zm.jobPollTimers[jobId] = setTimeout(poll, attempts < 8 ? 350 : (attempts < 20 ? 900 : 1800));
      } else if (zm.pendingJobs[jobId]) {
        finishWatchedJob({
          id: jobId,
          status: "failed",
          error_message: "DAEMON_OFFLINE: Tempo esgotado aguardando resposta do daemon local (scont-agent).",
        });
      }
    };
    zm.jobPollTimers[jobId] = setTimeout(poll, 300);
  }

  function finishWatchedJob(job) {
    const meta = zm.pendingJobs[job.id];
    delete zm.pendingJobs[job.id];
    if (zm.jobPollTimers[job.id]) {
      clearTimeout(zm.jobPollTimers[job.id]);
      delete zm.jobPollTimers[job.id];
    }
    const ok = String(job.status || "").toLowerCase() === "completed";
    if (!meta) return;
    if (meta.opKey) delete zm.pendingOps[meta.opKey];

    if (meta.type === "sync") {
      zm.syncBusy = false;
      zm.syncJobId = "";
      if (ok) {
        const partialDiag = job?.preview_summary?.diagnostic_error || "";
        zm.lastSyncDiagError = partialDiag ? diagnoseSyncError(partialDiag) : "";
        if (partialDiag) {
          toast(`Sincronização parcial: ${zm.lastSyncDiagError}`);
        } else {
          toast("Caixa de e-mail atualizada.");
        }
        loadAll(true);
      } else {
        const diag = diagnoseSyncError(job.error_message || job?.preview_summary?.diagnostic_error || "Falha ao sincronizar Zimbra.");
        zm.lastSyncDiagError = diag;
        toast(diag);
        rerender();
      }
      return;
    }

    if (meta.type === "draft") {
      if (meta.msgId) delete zm.busyIds[meta.msgId];
      if (zm.composer && zm.composer.savingDraft) zm.composer.savingDraft = false;
      if (ok) {
        if (meta.msgId) {
          const doneMsg = zm.messages.find((m) => String(m.id) === String(meta.msgId));
          if (doneMsg) doneMsg.triage_status = "draft_created";
        }
        if (zm.composer && meta.composerSnapshot && zm.composer === meta.composerSnapshot) zm.composer = null;
        toast(`Rascunho salvo em ${meta.targetLabel || "Zimbra"}.`);
        loadAll(true);
      } else {
        const diag = diagnoseSyncError(job.error_message) || "Não foi possível salvar o rascunho.";
        if (meta.msgId && meta.prevStatus) {
          const failMsg = zm.messages.find((m) => String(m.id) === String(meta.msgId));
          if (failMsg) failMsg.triage_status = meta.prevStatus;
        }
        if (!zm.composer && meta.composerSnapshot) {
          zm.composer = { ...meta.composerSnapshot, savingDraft: false, error: diag };
        } else if (zm.composer && meta.composerSnapshot && zm.composer === meta.composerSnapshot) {
          zm.composer.error = diag;
        } else if (zm.composer && zm.composer.savingDraft) {
          zm.composer.error = diag;
        }
        toast(diag);
        rerender();
      }
      return;
    }

    if (meta.type === "send_email") {
      if (meta.msgId) delete zm.busyIds[meta.msgId];
      if (zm.composer && zm.composer.sending) zm.composer.sending = false;
      if (ok) {
        const toLbl = (job?.preview_summary?.to || job?.result_summary?.to || []).join(", ");
        if (zm.composer && meta.composerSnapshot && zm.composer === meta.composerSnapshot) zm.composer = null;
        toast(`E-mail enviado${toLbl ? ` para ${toLbl}` : ""} via ${meta.targetLabel || "Zimbra"}.`);
        loadAll(true);
      } else {
        const diag = diagnoseSyncError(job.error_message) || "Não foi possível enviar o e-mail pelo Zimbra.";
        if (meta.suggestedSnapshot) {
          const snap = meta.suggestedSnapshot;
          const failMsg = zm.messages.find((m) => String(m.id) === String(snap.msgId));
          if (failMsg) failMsg.ai_suggested_reply = snap.previousReply;
          if (snap.prevSuggestedEdit !== undefined) zm.suggestedEdits[snap.msgId] = snap.prevSuggestedEdit;
        }
        if (!zm.composer && meta.composerSnapshot) {
          zm.composer = { ...meta.composerSnapshot, sending: false, error: diag };
        } else if (zm.composer && meta.composerSnapshot && zm.composer === meta.composerSnapshot) {
          zm.composer.error = diag;
        } else if (zm.composer && zm.composer.sending) {
          zm.composer.error = diag;
        }
        toast(diag);
        rerender();
      }
      return;
    }

    if (meta.type === "move_msg") {
      if (meta.msgId) delete zm.busyIds[meta.msgId];
      if (!ok) {
        const diag = diagnoseSyncError(job.error_message) || "Não foi possível sincronizar a pasta no Zimbra.";
        toast(diag);
      }
      rerender();
      return;
    }

    if (meta.type === "local_ai") {
      if (meta.msgId) delete zm.busyIds[meta.msgId];
      if (ok) {
        toast("E-mail reprocessado via IA Local.");
        loadAll(true);
      } else {
        toast("IA Local indisponível no Mac ativo. Nenhum dado sensível foi enviado à nuvem.");
        rerender();
      }
    }
  }

  // ---- ACOES DO CLIENTE DE E-MAIL ----

  function selectMessage(msgId) {
    const id = String(msgId || "");
    if (!id) return;
    if (isCompactMobile() && !zm.mobileDetailOpen) {
      const listEl = document.getElementById("zm-list-slot");
      if (listEl) zm.mobileListScroll = listEl.scrollTop;
    }
    zm.selectedId = id;
    zm.mobileView = "list";
    zm.mobileDetailOpen = true;
    zm.labelPickerOpenFor = "";
    zm.moveMenuOpenFor = "";
    if (zm.inlineAttachment && zm.inlineAttachment.msgId !== id) zm.inlineAttachment = null;
    if (zm.composer && zm.composer.msgId !== id) {
      zm.composer = null;
    }
    if (zm.readIds[id] !== true) {
      zm.readIds[id] = true;
      saveJsonMap(READ_MAP_STORAGE_KEY, zm.readIds);
      updateTabBadge();
      window.SCONT_NOTIF?.refresh({silent:true});
    }
    rerender();
  }

  function closeMobileDetail() {
    zm.mobileDetailOpen = false;
    if (zm.composer && zm.composer.mode === "new") {
      zm.composer = null;
    }
    rerender();
    requestAnimationFrame(() => {
      const listEl = document.getElementById("zm-list-slot");
      if (listEl && zm.mobileListScroll > 0) listEl.scrollTop = zm.mobileListScroll;
    });
  }

  function toggleReadState(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;
    const nextRead = !isMessageRead(msg);
    zm.readIds[id] = nextRead;
    saveJsonMap(READ_MAP_STORAGE_KEY, zm.readIds);
    updateTabBadge();
    toast(nextRead ? "Marcado como lido." : "Marcado como não lido.");
    rerender();
    if (sb() && zm.agentOnline) {
      enqueueZimbraJob("mark_read", { message_uuid: id, read: nextRead }, { mode: "read_only" }).catch(() => {});
    }
  }

  function toggleLabelPicker(msgId) {
    const id = String(msgId || "");
    const willOpen = zm.labelPickerOpenFor !== id;
    if (willOpen) window.SCONT_OVERLAYS?.closeAllExcept("zm_popover");
    zm.moveMenuOpenFor = "";
    zm.labelPickerOpenFor = willOpen ? id : "";
    rerender();
  }

  function toggleMoveMenu(msgId) {
    const id = String(msgId || "");
    const willOpen = zm.moveMenuOpenFor !== id;
    if (willOpen) window.SCONT_OVERLAYS?.closeAllExcept("zm_popover");
    zm.labelPickerOpenFor = "";
    zm.moveMenuOpenFor = willOpen ? id : "";
    rerender();
  }

  function closePopovers() {
    if (!zm.labelPickerOpenFor && !zm.moveMenuOpenFor) return;
    zm.labelPickerOpenFor = "";
    zm.moveMenuOpenFor = "";
    rerender();
  }

  document.addEventListener("click", (ev) => {
    if (!zm.labelPickerOpenFor && !zm.moveMenuOpenFor) return;
    if (ev.target && ev.target.closest && ev.target.closest(".zm-popover-anchor")) return;
    closePopovers();
  });

  function toggleMessageLabel(msgId, labelKey) {
    const id = String(msgId || "");
    if (!id || !labelKey) return;
    const cur = getMessageLabels(id).slice();
    const idx = cur.indexOf(labelKey);
    if (idx >= 0) cur.splice(idx, 1);
    else cur.push(labelKey);
    zm.labelsById[id] = cur;
    saveJsonMap(LABELS_MAP_STORAGE_KEY, zm.labelsById);
    rerender();
  }

  function setMailboxFilter(nextBox) {
    const valid = ["all", "institucional", "pessoal"];
    if (!valid.includes(nextBox)) return;
    if (nextBox === "pessoal" && !isGestorUser()) {
      return;
    }
    if (nextBox === "pessoal" && zm.hidePersonal) {
      toast('Desative "Ocultar pessoais" para visualizar dornaswod@fab.mil.br.');
      return;
    }
    zm.mailboxFilter = nextBox;
    rerender();
  }

  function setStatusFilter(st) {
    zm.statusFilter = st || "inbox";
    rerender();
  }

  function toggleOnlyUnread() {
    zm.onlyUnread = !zm.onlyUnread;
    rerender();
  }

  function setActiveLabelFilter(labelKey) {
    zm.activeLabelFilter = zm.activeLabelFilter === labelKey ? "" : labelKey;
    rerender();
  }

  function toggleHidePersonal() {
    zm.hidePersonal = !zm.hidePersonal;
    saveHidePersonalPref(zm.hidePersonal);
    if (zm.hidePersonal) {
      if (zm.mailboxFilter === "pessoal") zm.mailboxFilter = "all";
      Object.keys(zm.selectedIds).forEach((id) => {
        const msg = zm.messages.find((m) => String(m.id) === id);
        if (msg && isPersonalOnly(msg)) delete zm.selectedIds[id];
      });
      toast("Caixa pessoal ocultada para compartilhamento de tela.");
    } else {
      toast("Exibindo contratos.basm@fab.mil.br e dornaswod@fab.mil.br.");
    }
    updateTabBadge();
    rerender();
  }

  function setQuery(val) {
    zm.q = String(val || "");
    rerender();
  }

  function parseEmailTokens(raw) {
    return String(raw || "")
      .split(/[,;\n]+/)
      .map((s) => {
        const m = s.match(/<([^<>\s]+@[^<>\s]+)>/);
        return (m ? m[1] : s).trim().toLowerCase();
      })
      .filter((s) => /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(s));
  }

  function getHubContactSuggestions() {
    const byEmail = new Map();
    const add = (email, name, role) => {
      const e = String(email || "").trim().toLowerCase();
      if (!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(e)) return;
      if (!byEmail.has(e)) {
        byEmail.set(e, { email: e, name: String(name || "").trim(), role: String(role || "").trim() });
      } else if (name && !byEmail.get(e).name) {
        byEmail.get(e).name = String(name).trim();
      }
    };
    add("contratos.basm@fab.mil.br", "Subseção de Contratos BASM", "Caixa institucional");
    add("dornaswod@fab.mil.br", "1T Int Dornas", "Chefe SCONT");

    // Fiscais e comissões de contratos do Hub
    const contratos = window.SCONT_SILOMS_HUB?.getContratos?.() || [];
    contratos.forEach((c) => {
      const coms = window.SCONT_SILOMS_HUB?.getComissoes?.(c.numero_contrato) || [];
      coms.forEach((m) => {
        const mc = String(m?.meio_contato || "");
        const emails = mc.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
        emails.forEach((em) => add(em, m.nome || c.meta_gestao?.fiscal_titular || "", `Fiscal · ${c.numero_contrato}`));
      });
      const ativos = c?.meta_gestao?.comissao_siloms?.integrantes_ativos || [];
      ativos.forEach((m) => {
        const mc = String(m?.meio_contato || "");
        const emails = mc.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
        emails.forEach((em) => add(em, m.nome || "", `${m.tipo_funcao || "Comissão"} · ${c.numero_contrato}`));
      });
    });

    // Remetentes e destinatários recentes do Zimbra
    (zm.messages || []).slice(0, 120).forEach((m) => {
      if (m.from_email) add(m.from_email, m.from_name || "", "Contato recente");
      (m.to_list || []).forEach((it) => {
        const em = typeof it === "string" ? it : (it?.email || it?.address || "");
        const nm = typeof it === "object" ? (it?.name || "") : "";
        if (em) add(em, nm, "Contato recente");
      });
    });

    return Array.from(byEmail.values());
  }

  function buildQuotedBlock(msg, isForward) {
    if (!msg) return "";
    const orig = String(msg.body_clean || msg.body_snippet || "").trim();
    const subjRaw = String(msg.subject || "Sem assunto").trim();
    const header = isForward
      ? `Mensagem encaminhada\nDe: ${formatSenderDisplay(msg)} <${msg.from_email || ""}>\nData: ${formatFullDateTime(msg.received_at)}\nAssunto: ${subjRaw}`
      : `Em ${formatFullDateTime(msg.received_at)}, ${formatSenderDisplay(msg)} <${msg.from_email || ""}> escreveu:`;
    return `${header}\n\n${orig}`.trim();
  }

  function openNewComposer(opts = {}) {
    const hidePers = shouldHidePersonal();
    const requestedAcct = String(opts.account || "").trim();
    const safeRequested = hidePers && requestedAcct.toLowerCase().includes("dornaswod") ? "" : requestedAcct;
    const defaultAcct = safeRequested
      || (zm.mailboxFilter === "pessoal" && !hidePers ? "dornaswod@fab.mil.br" : "contratos.basm@fab.mil.br");
    zm.composer = {
      msgId: "",
      mode: "new",
      account: defaultAcct,
      toChips: parseEmailTokens(opts.to || ""),
      ccChips: parseEmailTokens(opts.cc || ""),
      bccChips: parseEmailTokens(opts.bcc || ""),
      toDraft: "",
      ccDraft: "",
      bccDraft: "",
      showCcBcc: Boolean(opts.cc || opts.bcc),
      subject: String(opts.subject || "").trim(),
      body: String(opts.body || ""),
      quotedText: "",
      showQuote: false,
      attachments: [],
      keepOriginalAttachments: false,
      originalAttachments: [],
      inReplyTo: "",
      references: "",
      sending: false,
      savingDraft: false,
      aiBusy: false,
      error: "",
      activeSuggestField: "",
    };
    zm.labelPickerOpenFor = "";
    zm.moveMenuOpenFor = "";
    if (isCompactMobile() && !zm.mobileDetailOpen) {
      const listEl = document.getElementById("zm-list-slot");
      if (listEl) zm.mobileListScroll = listEl.scrollTop;
    }
    zm.mobileDetailOpen = true;
    rerender();
    requestAnimationFrame(() => {
      const target = zm.composer?.toChips?.length ? document.getElementById("zm-composer-subject") : document.getElementById("zm-chip-inp-to");
      if (target) target.focus();
    });
  }

  function openComposer(msgId, mode) {
    if (mode === "new" || !msgId) {
      return openNewComposer();
    }
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;
    const replyMode = mode || "reply";
    const targetAccount = getTargetAccountForMsg(msg);
    const subjRaw = String(msg.subject || "Sem assunto").trim();
    const isForward = replyMode === "forward";
    const cleanSubj = subjRaw.replace(/^(?:(?:re|res|enc|fwd)\s*:\s*)+/i, "").trim() || "Sem assunto";
    const subject = `${isForward ? "Enc: " : "Re: "}${cleanSubj}`;

    const toChips = isForward ? [] : parseEmailTokens(msg.from_email || "");
    const ccChips = replyMode === "reply_all"
      ? parseEmailTokens([formatAddressList(msg.to_list), formatAddressList(msg.cc_list)].filter(Boolean).join(", "))
          .filter((addr) => addr !== targetAccount.toLowerCase() && !toChips.includes(addr))
      : [];

    const origAtts = Array.isArray(msg.attachments_meta)
      ? msg.attachments_meta.filter((a) => a && a.filename).map((a) => ({
          filename: String(a.filename),
          sizeBytes: Number(a.size_bytes || 0),
        }))
      : [];

    const quotedText = buildQuotedBlock(msg, isForward);
    const initialBody = isForward ? "" : applyMilitaryGreeting(String(msg.ai_suggested_reply || "").trim(), msg);
    const refsParts = [String(msg.thread_id || "").trim(), String(msg.message_id || "").trim()].filter(Boolean);

    zm.composer = {
      msgId: id,
      mode: replyMode,
      account: targetAccount,
      toChips,
      ccChips,
      bccChips: [],
      toDraft: "",
      ccDraft: "",
      bccDraft: "",
      showCcBcc: replyMode === "reply_all" || ccChips.length > 0,
      subject,
      body: initialBody,
      quotedText,
      showQuote: isForward,
      attachments: [],
      keepOriginalAttachments: isForward && origAtts.length > 0,
      originalAttachments: origAtts,
      inReplyTo: isForward ? "" : String(msg.message_id || "").trim(),
      references: isForward ? "" : Array.from(new Set(refsParts)).join(" "),
      sending: false,
      savingDraft: false,
      aiBusy: false,
      error: "",
      activeSuggestField: "",
    };
    zm.labelPickerOpenFor = "";
    zm.moveMenuOpenFor = "";
    if (isCompactMobile() && !zm.mobileDetailOpen) {
      const listEl = document.getElementById("zm-list-slot");
      if (listEl) zm.mobileListScroll = listEl.scrollTop;
    }
    zm.mobileDetailOpen = true;
    rerender();
    requestAnimationFrame(() => {
      const target = isForward && !toChips.length
        ? document.getElementById("zm-chip-inp-to")
        : document.getElementById("zm-composer-body");
      if (target) {
        target.focus();
        if (target.id === "zm-composer-body") {
          target.selectionStart = isForward ? 0 : target.value.length;
        }
      }
    });
  }

  function updateComposerField(field, value) {
    if (!zm.composer) return;
    zm.composer[field] = value;
    if (field === "account" || field === "showCcBcc" || field === "showQuote" || field === "keepOriginalAttachments") {
      zm.composer.error = "";
      rerender();
    }
  }

  function commitComposerChip(field, explicitValue) {
    if (!zm.composer) return false;
    const chipsKey = `${field}Chips`;
    const draftKey = `${field}Draft`;
    const raw = explicitValue !== undefined ? String(explicitValue) : String(zm.composer[draftKey] || "");
    const parts = raw.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return false;
    const valid = [];
    const invalid = [];
    parts.forEach((p) => {
      const parsed = parseEmailTokens(p);
      if (parsed.length) valid.push(...parsed);
      else invalid.push(p);
    });
    if (valid.length) {
      const cur = Array.isArray(zm.composer[chipsKey]) ? zm.composer[chipsKey] : [];
      valid.forEach((addr) => {
        if (!cur.includes(addr)) cur.push(addr);
      });
      zm.composer[chipsKey] = cur;
      zm.composer[draftKey] = invalid.join(", ");
      zm.composer.error = invalid.length ? `Endereço inválido: ${invalid.join(", ")}` : "";
      zm.composer.activeSuggestField = "";
      rerender();
      return true;
    }
    if (invalid.length && explicitValue === undefined) {
      zm.composer.error = `Endereço de e-mail inválido: ${invalid[0]}`;
      rerender();
    }
    return false;
  }

  function onComposerChipKeydown(event, field) {
    if (!zm.composer) return;
    const draftKey = `${field}Draft`;
    const chipsKey = `${field}Chips`;
    if (event.key === "Enter" || event.key === "," || event.key === ";" || (event.key === "Tab" && String(zm.composer[draftKey] || "").trim())) {
      event.preventDefault();
      commitComposerChip(field);
      requestAnimationFrame(() => document.getElementById(`zm-chip-inp-${field}`)?.focus());
    } else if (event.key === "Escape") {
      clearComposerSuggestions();
    } else if (event.key === "Backspace" && !String(zm.composer[draftKey] || "")) {
      const cur = zm.composer[chipsKey] || [];
      if (cur.length) {
        cur.pop();
        rerender();
        requestAnimationFrame(() => document.getElementById(`zm-chip-inp-${field}`)?.focus());
      }
    }
  }

  function onComposerChipInput(field, value) {
    if (!zm.composer) return;
    zm.composer[`${field}Draft`] = String(value || "");
    zm.composer.activeSuggestField = field;
    if (/[,;]$/.test(String(value || ""))) {
      commitComposerChip(field);
      requestAnimationFrame(() => document.getElementById(`zm-chip-inp-${field}`)?.focus());
      return;
    }
    const slot = document.getElementById(`zm-suggest-${field}`);
    if (slot) slot.innerHTML = renderContactSuggestItemsHTML(field, value);
  }

  function focusComposerChipField(field) {
    if (!zm.composer) return;
    const prev = zm.composer.activeSuggestField;
    if (prev && prev !== field) {
      const prevSlot = document.getElementById(`zm-suggest-${prev}`);
      if (prevSlot) prevSlot.innerHTML = "";
    }
    zm.composer.activeSuggestField = field;
    const slot = document.getElementById(`zm-suggest-${field}`);
    if (slot) slot.innerHTML = renderContactSuggestItemsHTML(field, zm.composer[`${field}Draft`] || "");
  }

  function blurComposerChipField(field) {
    if (!zm.composer) return;
    commitComposerChip(field);
    window.setTimeout(() => {
      if (!zm.composer) return;
      if (zm.composer.activeSuggestField === field) {
        const activeId = document.activeElement?.id || "";
        if (activeId !== `zm-chip-inp-${field}`) {
          zm.composer.activeSuggestField = "";
          const slot = document.getElementById(`zm-suggest-${field}`);
          if (slot) slot.innerHTML = "";
        }
      }
    }, 150);
  }

  function clearComposerSuggestions() {
    if (!zm.composer || !zm.composer.activeSuggestField) return;
    const prev = zm.composer.activeSuggestField;
    zm.composer.activeSuggestField = "";
    const slot = document.getElementById(`zm-suggest-${prev}`);
    if (slot) slot.innerHTML = "";
  }

  function removeComposerChip(field, index) {
    if (!zm.composer) return;
    const cur = zm.composer[`${field}Chips`] || [];
    cur.splice(Number(index), 1);
    rerender();
  }

  function pickContactSuggestion(field, email) {
    if (!zm.composer) return;
    commitComposerChip(field, email);
    requestAnimationFrame(() => document.getElementById(`zm-chip-inp-${field}`)?.focus());
  }

  function handleComposerFileSelect(fileList) {
    if (!zm.composer || !fileList || !fileList.length) return;
    clearComposerSuggestions();
    const files = Array.from(fileList);
    let currentBytes = (zm.composer.attachments || []).reduce((acc, a) => acc + Number(a.size || 0), 0);
    files.forEach((file) => {
      if (currentBytes + file.size > MAX_COMPOSE_ATTACHMENT_BYTES) {
        zm.composer.error = `Limite de 15 MB excedido ao anexar "${file.name}".`;
        rerender();
        return;
      }
      currentBytes += file.size;
      const reader = new FileReader();
      reader.onload = () => {
        if (!zm.composer) return;
        const dataUrl = String(reader.result || "");
        const b64 = dataUrl.includes(",") ? dataUrl.split(",", 2)[1] : dataUrl;
        zm.composer.attachments.push({
          filename: file.name,
          size: file.size,
          content_type: file.type || "application/octet-stream",
          content_base64: b64,
        });
        zm.composer.error = "";
        rerender();
      };
      reader.readAsDataURL(file);
    });
  }

  function dragHasFiles(e) {
    const types = e?.dataTransfer?.types;
    return !!types && Array.from(types).includes("Files");
  }
  function setComposerDrop(on) {
    const card = document.getElementById("zm-composer-card");
    if (card) card.classList.toggle("is-dropping", !!on);
  }
  if (typeof document !== "undefined" && !window.__SCONT_ZM_DND__) {
    window.__SCONT_ZM_DND__ = true;
    const inCard = (e) => zm.composer && e.target?.closest?.("#zm-composer-card");
    document.addEventListener("dragenter", (e) => { if (inCard(e) && dragHasFiles(e)) { e.preventDefault(); setComposerDrop(true); } });
    document.addEventListener("dragover", (e) => {
      if (inCard(e) && dragHasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; setComposerDrop(true); }
    });
    document.addEventListener("dragleave", (e) => {
      const card = document.getElementById("zm-composer-card");
      if (card && (!e.relatedTarget || !card.contains(e.relatedTarget))) setComposerDrop(false);
    });
    document.addEventListener("drop", (e) => {
      if (!inCard(e) || !dragHasFiles(e)) return;
      e.preventDefault();
      setComposerDrop(false);
      handleComposerFileSelect(e.dataTransfer.files);
    });
  }

  function removeComposerAttachment(index) {
    if (!zm.composer) return;
    zm.composer.attachments.splice(Number(index), 1);
    rerender();
  }

  function closeComposer() {
    zm.composer = null;
    rerender();
  }

  function assembleComposerPayload() {
    if (!zm.composer) return null;
    ["to", "cc", "bcc"].forEach((f) => {
      if (String(zm.composer[`${f}Draft`] || "").trim()) commitComposerChip(f);
    });
    const c = zm.composer;
    const mainBody = String(c.body || "").trim();
    const quoted = String(c.quotedText || "").trim();
    const combinedBody = quoted
      ? (mainBody ? `${mainBody}\n\n${quoted}` : quoted)
      : mainBody;
    return {
      mode: c.mode,
      account: c.account || "contratos.basm@fab.mil.br",
      to: (c.toChips || []).slice(),
      cc: (c.ccChips || []).slice(),
      bcc: (c.bccChips || []).slice(),
      subject: String(c.subject || "").trim() || "(sem assunto)",
      body_text: combinedBody,
      in_reply_to: c.inReplyTo || "",
      references: c.references || "",
      message_uuid: c.msgId || "",
      reply_to_uuid: (c.mode === "reply" || c.mode === "reply_all") ? (c.msgId || "") : "",
      forward_source_uuid: c.mode === "forward" ? (c.msgId || "") : "",
      include_original_attachments: Boolean(c.mode === "forward" && c.keepOriginalAttachments),
      attachments: (c.attachments || []).map((a) => ({
        filename: a.filename,
        content_type: a.content_type,
        content_base64: a.content_base64,
      })),
    };
  }

  // Normaliza a resposta da Edge Function cockpit-ai (string, objeto, Blob ou Response) sem vazar funcoes nativas.
  async function extractAiTextPayload(res) {
    const bad = (v) => typeof v !== "string" || !v.trim() || /\[native code\]/.test(v) || /^\s*function\b/.test(v);
    if (res?.error) {
      return { text: "", error: "A IA não respondeu agora. Seu texto foi mantido." };
    }
    let d = res?.data;
    try {
      if ((typeof Blob !== "undefined" && d instanceof Blob) || (d && typeof d === "object" && typeof d.text === "function")) {
        d = await d.text();
      }
    } catch (_) {
      return { text: "", error: "Resposta da IA ilegível. Seu texto foi mantido." };
    }
    if (typeof d === "string") {
      const t = d.trim();
      if (/^[\[{]/.test(t)) { try { d = JSON.parse(t); } catch (_) { d = t; } } else d = t;
    }
    if (typeof d === "string") return bad(d) ? { text: "", error: "Resposta da IA inválida. Seu texto foi mantido." } : { text: d, error: "" };
    if (d && typeof d === "object") {
      if (d.error && typeof d.error === "string") return { text: "", error: "A IA não conseguiu ajustar o texto. Seu texto foi mantido." };
      for (const key of ["text", "result", "reply", "body", "body_text"]) {
        const val = d[key];
        if (typeof val === "string" && !bad(val)) return { text: val, error: "" };
      }
    }
    return { text: "", error: "Resposta da IA vazia. Seu texto foi mantido." };
  }

  async function refineComposerWithAi() {
    if (!zm.composer || zm.composer.aiBusy) return;
    const composerRef = zm.composer;
    const raw = String(zm.composer.body || "").trim();
    if (!raw) {
      zm.composer.error = "Escreva um rascunho inicial antes de pedir ajuste com IA.";
      rerender();
      return;
    }
    zm.composer.aiBusy = true;
    zm.composer.error = "";
    rerender();
    try {
      let refined = "", aiError = "";
      if (sb()) {
        const res = await sb().functions.invoke("cockpit-ai", {
          body: {
            mode: "refine_email",
            subject: zm.composer.subject || "",
            text: raw,
            instructions: "Ajuste para português claro, cordial e objetivo no padrão da Subseção de Contratos da BASM, sem usar travessões duplos. Em comunicações militares da FAB, dirija-se SEMPRE por Posto/Graduação + Nome de Guerra (ex.: Prezado Cap Alves, Prezado Cel Arthur), jamais pelo primeiro nome. Preserve listas numeradas com a sequência correta. Devolva apenas o corpo do e-mail em texto puro, com parágrafos separados por uma linha em branco, saudação e despedida em linhas próprias, sem markdown, sem títulos, sem comentários e sem explicações.",
          },
        });
        const payload = await extractAiTextPayload(res);
        if (payload.error) aiError = payload.error;
        else refined = sanitizeAiEmailText(payload.text);
        if (!aiError && !refined) aiError = "A IA não devolveu um texto utilizável.";
      }
      if (zm.composer && zm.composer === composerRef) {
        if (aiError || !refined) {
          toast(aiError || "Ajuste com IA indisponível. Seu texto foi mantido.");
        } else {
          zm.composer.body = refined;
          toast("Texto ajustado.");
        }
      }
    } catch (_) {
      if (zm.composer && zm.composer === composerRef) toast("Não foi possível ajustar com IA. Seu texto foi mantido.");
    } finally {
      if (zm.composer && zm.composer === composerRef) {
        zm.composer.aiBusy = false;
        rerender();
      }
    }
  }

  function snapshotComposer() {
    if (!zm.composer) return null;
    const c = zm.composer;
    return {
      ...c,
      toChips: Array.isArray(c.toChips) ? c.toChips.slice() : [],
      ccChips: Array.isArray(c.ccChips) ? c.ccChips.slice() : [],
      bccChips: Array.isArray(c.bccChips) ? c.bccChips.slice() : [],
      attachments: Array.isArray(c.attachments) ? c.attachments.slice() : [],
      originalAttachments: Array.isArray(c.originalAttachments) ? c.originalAttachments.slice() : [],
      sending: false,
      savingDraft: false,
      aiBusy: false,
    };
  }

  function makeOpKey(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function buildReplyPayloadFromMessage(msg, bodyText) {
    if (!msg) return null;
    const id = String(msg.id || "");
    const targetAccount = getTargetAccountForMsg(msg);
    const cleanSubj = String(msg.subject || "Sem assunto").trim().replace(/^(?:(?:re|res|enc|fwd)\s*:\s*)+/i, "").trim() || "Sem assunto";
    const refsParts = [String(msg.thread_id || "").trim(), String(msg.message_id || "").trim()].filter(Boolean);
    return {
      mode: "reply",
      account: targetAccount,
      to: parseEmailTokens(msg.from_email || ""),
      cc: [],
      bcc: [],
      subject: `Re: ${cleanSubj}`,
      body_text: String(bodyText || "").trim(),
      in_reply_to: String(msg.message_id || "").trim(),
      references: Array.from(new Set(refsParts)).join(" "),
      message_uuid: id,
      reply_to_uuid: id,
      forward_source_uuid: "",
      include_original_attachments: false,
      attachments: [],
    };
  }

  async function sendEmailFromComposer() {
    if (!zm.composer || zm.composer.sending) return false;
    const payload = assembleComposerPayload();
    if (!payload) return false;
    if (!payload.to.length && !payload.cc.length && !payload.bcc.length) {
      zm.composer.error = "Informe ao menos um destinatário em Para, Cc ou Cco.";
      rerender();
      return false;
    }
    if (!payload.body_text) {
      zm.composer.error = "Escreva o conteúdo da mensagem antes de enviar.";
      rerender();
      return false;
    }
    if (zm.agentChecked && !zm.agentOnline) {
      zm.composer.error = "Agente local (scont-agent) offline neste Mac. Inicie o agente para enviar via smtp.fab.mil.br:587.";
      rerender();
      return false;
    }

    const composerSnapshot = snapshotComposer();
    const opKey = makeOpKey("send");
    const acctShort = formatTargetAccountShort(payload.account);
    zm.composer.error = "";
    zm.pendingOps[opKey] = {
      kind: "send_email",
      label: `Enviando e-mail para ${(payload.to || []).join(", ") || acctShort}…`,
      msgId: payload.message_uuid,
      account: payload.account,
      startedAt: Date.now(),
    };
    zm.composer = null;
    rerender();
    toast("Enviando e-mail…");

    const job = await enqueueZimbraJob("send_email", payload, { mode: "read_only" });
    if (!job) {
      delete zm.pendingOps[opKey];
      if (!zm.composer && composerSnapshot) {
        zm.composer = {
          ...composerSnapshot,
          error: zm.lastSyncDiagError || "Não foi possível enfileirar o envio no agente local.",
        };
      }
      rerender();
      return false;
    }
    watchJob(job.id, {
      type: "send_email",
      msgId: payload.message_uuid,
      targetLabel: acctShort,
      opKey,
      composerSnapshot,
    });
    return true;
  }

  async function saveDraftFromComposer() {
    if (!zm.composer || zm.composer.savingDraft) return false;
    const payload = assembleComposerPayload();
    if (!payload) return false;
    if (!payload.body_text) {
      zm.composer.error = "Escreva o texto da mensagem antes de salvar o rascunho.";
      rerender();
      return false;
    }
    if (zm.agentChecked && !zm.agentOnline) {
      zm.composer.error = "Agente local (scont-agent) offline neste Mac. Inicie o agente para salvar rascunhos no Zimbra.";
      rerender();
      return false;
    }

    const composerSnapshot = snapshotComposer();
    const opKey = makeOpKey("draft");
    const acctShort = formatTargetAccountShort(payload.account);
    zm.composer.error = "";
    if (payload.message_uuid) zm.busyIds[payload.message_uuid] = "draft";
    zm.pendingOps[opKey] = {
      kind: "draft",
      label: "Salvando rascunho…",
      msgId: payload.message_uuid,
      account: payload.account,
      startedAt: Date.now(),
    };
    zm.composer = null;
    rerender();
    toast(`Salvando rascunho em ${acctShort}…`);

    const job = await enqueueZimbraJob("save_draft", payload, { mode: "read_only" });
    if (!job) {
      delete zm.pendingOps[opKey];
      if (!zm.composer && composerSnapshot) {
        zm.composer = {
          ...composerSnapshot,
          error: zm.lastSyncDiagError || "Não foi possível enfileirar o rascunho no agente local.",
        };
      }
      if (payload.message_uuid) delete zm.busyIds[payload.message_uuid];
      rerender();
      return false;
    }
    watchJob(job.id, {
      type: "draft",
      msgId: payload.message_uuid,
      targetLabel: acctShort,
      opKey,
      composerSnapshot,
    });
    return true;
  }

  async function archiveOrDeleteMessage(msgId, action) {
    const id = String(msgId || "");
    const act = action === "delete" ? "delete" : "archive";
    const nextStatus = act === "delete" ? "ignored" : "done";
    const okLocal = await updateTriageStatus(id, nextStatus, { silent: false });
    if (!okLocal) return false;
    if (sb() && zm.agentOnline) {
      zm.busyIds[id] = act;
      const job = await enqueueZimbraJob(act, { message_uuid: id }, { mode: "read_only" });
      if (job) {
        watchJob(job.id, { type: "move_msg", msgId: id, action: act });
      } else {
        delete zm.busyIds[id];
      }
    }
    return true;
  }

  async function createDraft(msgId, opts = {}) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return false;

    const replyText = String(
      opts.overrideText !== undefined
        ? opts.overrideText
        : (zm.composer && zm.composer.msgId === id ? zm.composer.body : (msg.ai_suggested_reply || ""))
    ).trim();

    if (!replyText) {
      openComposer(id, "reply");
      toast("Escreva o texto da resposta antes de salvar o rascunho.");
      return false;
    }

    const targetAccount = getTargetAccountForMsg(msg);
    const targetShort = formatTargetAccountShort(targetAccount);
    const prevStatus = msg.triage_status;
    const prevSuggested = msg.ai_suggested_reply;
    const prevEdit = zm.suggestedEdits[id];
    msg.ai_suggested_reply = replyText;
    msg.triage_status = "draft_created";
    zm.busyIds[id] = "draft";
    if (!opts.silent) rerender();

    // Atualização remota do texto sugerido não bloqueia o salvamento do rascunho.
    if (sb()) {
      try {
        sb().from("zimbra_messages").update({ ai_suggested_reply: replyText }).eq("id", id)
          .then(() => {}, () => {});
      } catch (_) {}
    }

    const job = await enqueueZimbraJob(
      "create_zimbra_draft",
      {
        message_uuid: id,
        reply_text: replyText,
        target_account: targetAccount,
      },
      { mode: "read_only" }
    );

    if (!job) {
      delete zm.busyIds[id];
      msg.triage_status = prevStatus;
      msg.ai_suggested_reply = prevSuggested;
      if (prevEdit !== undefined) zm.suggestedEdits[id] = prevEdit;
      if (!opts.silent) rerender();
      return false;
    }

    if (!opts.silent) {
      toast(`Salvando rascunho em ${targetShort}…`);
    }
    watchJob(job.id, { type: "draft", msgId: id, targetLabel: targetShort, prevStatus });
    if (!opts.silent) rerender();
    return true;
  }

  async function sendSuggestedDraft(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return false;
    if (zm.busyIds[id] === "sending" || zm.busyIds[id] === "draft") return false;
    const txt = String(
      zm.suggestedEdits[id] !== undefined ? zm.suggestedEdits[id] : applyMilitaryGreeting(msg.ai_suggested_reply || "", msg)
    ).trim();
    if (!txt) {
      openComposer(id, "reply");
      toast("Escreva o texto da resposta antes de enviar.");
      return false;
    }
    if (zm.agentChecked && !zm.agentOnline) {
      toast("Agente local (scont-agent) offline neste Mac. Inicie o agente para enviar via correio institucional.");
      return false;
    }
    const payload = buildReplyPayloadFromMessage(msg, txt);
    if (!payload || !payload.to.length) {
      openComposer(id, "reply");
      toast("Revise o destinatário no editor antes de enviar.");
      return false;
    }

    const targetShort = formatTargetAccountShort(payload.account);
    const opKey = makeOpKey("send");
    const suggestedSnapshot = {
      msgId: id,
      previousReply: msg.ai_suggested_reply,
      prevSuggestedEdit: zm.suggestedEdits[id],
    };
    zm.busyIds[id] = "sending";
    zm.suggestedEdits[id] = "";
    msg.ai_suggested_reply = "";
    zm.pendingOps[opKey] = {
      kind: "send_email",
      label: `Enviando e-mail para ${(payload.to || []).join(", ") || targetShort}…`,
      msgId: id,
      account: payload.account,
      startedAt: Date.now(),
    };
    rerender();
    toast("Enviando e-mail…");

    const job = await enqueueZimbraJob("send_email", payload, { mode: "read_only" });
    if (!job) {
      delete zm.busyIds[id];
      delete zm.pendingOps[opKey];
      msg.ai_suggested_reply = suggestedSnapshot.previousReply;
      if (suggestedSnapshot.prevSuggestedEdit !== undefined) zm.suggestedEdits[id] = suggestedSnapshot.prevSuggestedEdit;
      else delete zm.suggestedEdits[id];
      rerender();
      return false;
    }
    watchJob(job.id, {
      type: "send_email",
      msgId: id,
      targetLabel: targetShort,
      opKey,
      suggestedSnapshot,
    });
    return true;
  }

  async function updateTriageStatus(msgId, nextStatus, opts = {}) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return false;

    const prevStatus = msg.triage_status;
    msg.triage_status = nextStatus;
    zm.moveMenuOpenFor = "";
    delete zm.selectedIds[id];
    if (!opts.silent) {
      updateTabBadge();
      rerender();
    }

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ triage_status: nextStatus })
          .eq("id", id);
        if (error) throw error;
      }
      if (!opts.silent) {
        const msgText = nextStatus === "done"
          ? "E-mail arquivado."
          : (nextStatus === "ignored"
            ? "E-mail movido para Ignorados."
            : "E-mail movido para a Caixa de Entrada.");
        toast(msgText);
      }
      return true;
    } catch (err) {
      msg.triage_status = prevStatus;
      if (!opts.silent) {
        toast(diagnoseSyncError(`SUPABASE_ERROR: ${err?.code || ""} ${err?.message || err}`));
        rerender();
      }
      console.error("[hub-zimbra] updateTriageStatus:", err);
      return false;
    }
  }

  async function toggleSensitiveLocalAi(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;

    const prevVal = Boolean(msg.is_sensitive);
    const nextVal = !prevVal;
    msg.is_sensitive = nextVal;
    zm.busyIds[id] = "local_ai";
    rerender();

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ is_sensitive: nextVal })
          .eq("id", id);
        if (error) throw error;
      }

      if (nextVal) {
        const job = await enqueueZimbraJob(
          "reanalyze_zimbra_local",
          { message_uuid: id, ai_mode: "local" },
          { mode: "read_only" }
        );
        if (job) {
          toast("Marcado como sensível. Reprocessando via IA Local (Ollama)…");
          watchJob(job.id, { type: "local_ai", msgId: id });
          return;
        }
      } else {
        toast("Marcação de IA Local removida.");
      }
    } catch (err) {
      msg.is_sensitive = prevVal;
      toast(diagnoseSyncError(`SUPABASE_ERROR: ${err?.code || ""} ${err?.message || err}`));
      console.error("[hub-zimbra] toggleSensitiveLocalAi:", err);
    }

    delete zm.busyIds[id];
    rerender();
  }

  // ---- SELECAO EM LOTE ----

  function toggleSelect(msgId) {
    const id = String(msgId || "");
    if (!id) return;
    if (zm.selectedIds[id]) delete zm.selectedIds[id];
    else zm.selectedIds[id] = true;
    rerender();
  }

  function clearSelection() {
    zm.selectedIds = {};
    rerender();
  }

  function getSelectedMessages() {
    const visibleIds = new Set(getVisibleBaseMessages().map((m) => String(m.id)));
    return Object.keys(zm.selectedIds)
      .filter((id) => visibleIds.has(id))
      .map((id) => zm.messages.find((m) => String(m.id) === id))
      .filter(Boolean);
  }

  async function batchArchive() {
    const selected = getSelectedMessages();
    if (!selected.length || zm.batchBusy) return;
    zm.batchBusy = true;
    rerender();

    const prevMap = new Map();
    const ids = selected.map((m) => {
      prevMap.set(m.id, m.triage_status);
      m.triage_status = "done";
      delete zm.selectedIds[m.id];
      return m.id;
    });
    updateTabBadge();
    rerender();

    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ triage_status: "done" })
          .in("id", ids);
        if (error) throw error;
      }
      toast(`${ids.length} e-mail(s) arquivado(s).`);
    } catch (err) {
      selected.forEach((m) => {
        if (prevMap.has(m.id)) m.triage_status = prevMap.get(m.id);
      });
      toast(diagnoseSyncError(`SUPABASE_ERROR: ${err?.code || ""} ${err?.message || err}`));
      console.error("[hub-zimbra] batchArchive:", err);
    } finally {
      zm.batchBusy = false;
      rerender();
    }
  }

  function batchMarkRead(readVal) {
    const selected = getSelectedMessages();
    if (!selected.length) return;
    selected.forEach((m) => {
      zm.readIds[String(m.id)] = Boolean(readVal);
      delete zm.selectedIds[String(m.id)];
    });
    saveJsonMap(READ_MAP_STORAGE_KEY, zm.readIds);
    updateTabBadge();
    toast(`${selected.length} e-mail(s) marcado(s) como ${readVal ? "lido(s)" : "não lido(s)"}.`);
    rerender();
  }

  function setReadStateMany(ids, readVal) {
    const list = (ids || []).map((id) => String(id)).filter(Boolean);
    if (!list.length) return;
    const nextRead = Boolean(readVal);
    list.forEach((id) => {
      zm.readIds[id] = nextRead;
      if (list.length > 1) delete zm.selectedIds[id];
    });
    saveJsonMap(READ_MAP_STORAGE_KEY, zm.readIds);
    updateTabBadge();
    toast(
      list.length > 1
        ? `${list.length} e-mail(s) marcado(s) como ${nextRead ? "lido(s)" : "não lido(s)"}.`
        : (nextRead ? "Marcado como lido." : "Marcado como não lido.")
    );
    rerender();
    if (sb() && zm.agentOnline) {
      list.forEach((id) => {
        enqueueZimbraJob("mark_read", { message_uuid: id, read: nextRead }, { mode: "read_only" }).catch(() => {});
      });
    }
  }

  function setFlaggedMany(ids, flagged) {
    const list = (ids || []).map((id) => String(id)).filter(Boolean);
    if (!list.length) return;
    const nextFlag = Boolean(flagged);
    list.forEach((id) => {
      if (nextFlag) zm.flaggedIds[id] = true;
      else delete zm.flaggedIds[id];
      if (list.length > 1) delete zm.selectedIds[id];
    });
    saveJsonMap(FLAGGED_MAP_STORAGE_KEY, zm.flaggedIds);
    toast(
      list.length > 1
        ? `${list.length} e-mail(s) ${nextFlag ? "sinalizado(s)" : "com sinalização removida"}.`
        : (nextFlag ? "E-mail sinalizado." : "Sinalização removida.")
    );
    rerender();
  }

  async function applyArchiveOrDeleteMany(ids, action) {
    const act = action === "delete" ? "delete" : "archive";
    const nextStatus = act === "delete" ? "ignored" : "done";
    const list = (ids || [])
      .map((id) => String(id))
      .map((id) => zm.messages.find((m) => String(m.id) === id))
      .filter(Boolean);
    if (!list.length) return false;
    if (list.length === 1) return archiveOrDeleteMessage(list[0].id, act);
    if (zm.batchBusy) return false;

    zm.batchBusy = true;
    const prevMap = new Map();
    const listIds = list.map((m) => {
      prevMap.set(String(m.id), m.triage_status);
      m.triage_status = nextStatus;
      delete zm.selectedIds[String(m.id)];
      return String(m.id);
    });
    updateTabBadge();
    rerender();

    let ok = true;
    try {
      if (sb()) {
        const { error } = await sb()
          .from("zimbra_messages")
          .update({ triage_status: nextStatus })
          .in("id", listIds);
        if (error) throw error;
      }
    } catch (err) {
      ok = false;
      list.forEach((m) => {
        const prev = prevMap.get(String(m.id));
        if (prev !== undefined) m.triage_status = prev;
      });
      toast(diagnoseSyncError(`SUPABASE_ERROR: ${err?.code || ""} ${err?.message || err}`));
      console.error("[hub-zimbra] applyArchiveOrDeleteMany:", err);
    } finally {
      zm.batchBusy = false;
      rerender();
    }

    if (!ok) return false;
    toast(
      act === "delete"
        ? `${list.length} e-mail(s) movido(s) para a Lixeira.`
        : `${list.length} e-mail(s) arquivado(s).`
    );
    if (sb() && zm.agentOnline) {
      listIds.forEach(async (id) => {
        zm.busyIds[id] = act;
        const job = await enqueueZimbraJob(act, { message_uuid: id }, { mode: "read_only" });
        if (job) watchJob(job.id, { type: "move_msg", msgId: id, action: act });
        else delete zm.busyIds[id];
      });
    }
    return true;
  }

  // ---- MENU DE CONTEXTO ESTILO APPLE MAIL (BOTAO DIREITO) ----

  let ctxMenuState = null;

  const CTX_MENU_ICONS = {
    reply: '<path d="M9 17 4 12l5-5"/><path d="M4 12h9.5a5.5 5.5 0 0 1 5.5 5.5V19"/>',
    reply_all: '<path d="m7 17-5-5 5-5"/><path d="m12 17-5-5 5-5"/><path d="M7 12h8.5a5.5 5.5 0 0 1 5.5 5.5V19"/>',
    forward: '<path d="m15 17 5-5-5-5"/><path d="M20 12h-9.5A5.5 5.5 0 0 0 5 17.5V19"/>',
    mark_unread: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/><circle cx="19" cy="6" r="2.6" fill="currentColor" stroke="none"/>',
    mark_read: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/><path d="m8 16 2.2 1.6L15 12"/>',
    flag: '<path d="M5 4v17"/><path d="M5 5h11l-2 4.5L16 14H5"/>',
    archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    sender: '<circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  };

  function ctxMenuSvg(body, size = 16) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function getContextMenuTargets(clickedId) {
    const id = String(clickedId || "");
    const selected = getSelectedMessages();
    const selectedIds = selected.map((m) => String(m.id));
    if (selectedIds.length > 1 && selectedIds.includes(id)) return selected;
    const msg = zm.messages.find((m) => String(m.id) === id);
    return msg ? [msg] : [];
  }

  function ensureContextPortal() {
    let el = document.getElementById("zm-context-portal");
    if (!el && document.body) {
      el = document.createElement("div");
      el.id = "zm-context-portal";
      document.body.appendChild(el);
    }
    return el;
  }

  function getCtxMenuEl() {
    return document.querySelector("#zm-context-portal .zm-ctx-menu");
  }

  function closeContextMenu(restoreFocus = false) {
    const state = ctxMenuState;
    const portal = document.getElementById("zm-context-portal");
    if (portal) portal.innerHTML = "";
    document.removeEventListener("pointerdown", onCtxDocPointerDown, true);
    document.removeEventListener("keydown", onCtxKeydown, true);
    window.removeEventListener("scroll", onCtxWindowScroll, true);
    window.removeEventListener("resize", onCtxWindowResize, true);
    ctxMenuState = null;
    if (restoreFocus && state?.returnFocus?.focus) {
      try { state.returnFocus.focus({ preventScroll: true }); } catch (_) {}
    }
  }

  function onCtxDocPointerDown(event) {
    const menuEl = getCtxMenuEl();
    if (menuEl && menuEl.contains(event.target)) return;
    closeContextMenu(false);
  }

  function onCtxWindowScroll(event) {
    const menuEl = getCtxMenuEl();
    if (event?.target && menuEl && event.target instanceof Node && menuEl.contains(event.target)) return;
    closeContextMenu(false);
  }

  function onCtxWindowResize() {
    closeContextMenu(false);
  }

  function onCtxKeydown(event) {
    if (!ctxMenuState) return;
    const menuEl = getCtxMenuEl();
    if (!menuEl) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu(true);
      return;
    }
    const items = Array.from(menuEl.querySelectorAll(".zm-ctx-item:not(:disabled)"));
    if (!items.length) return;
    const active = document.activeElement;
    const idx = items.indexOf(active);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      items[(idx + 1) % items.length].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      items[idx < 0 ? items.length - 1 : (idx - 1 + items.length) % items.length].focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      items[0].focus();
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      items[items.length - 1].focus();
    } else if (event.key === "Enter" || event.key === " ") {
      if (idx >= 0) {
        event.preventDefault();
        event.stopPropagation();
        items[idx].click();
      } else if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        items[0].click();
      }
    } else if (event.key === "Tab") {
      closeContextMenu(false);
    }
  }

  function positionContextMenu(menuEl, clientX, clientY) {
    const margin = 8;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const rect = menuEl.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    let x = clientX;
    let y = clientY;
    if (x + w + margin > vw) x = clientX - w;
    if (x < margin) x = margin;
    if (x + w + margin > vw) x = Math.max(margin, vw - w - margin);
    if (y + h + margin > vh) y = clientY - h;
    if (y < margin) y = margin;
    if (y + h + margin > vh) y = Math.max(margin, vh - h - margin);
    menuEl.style.left = `${Math.round(x)}px`;
    menuEl.style.top = `${Math.round(y)}px`;
    menuEl.style.transformOrigin = `${clientX > x + w / 2 ? "right" : "left"} ${clientY > y + h / 2 ? "bottom" : "top"}`;
  }

  function renderContextMenuHTML(targets, primary) {
    const ids = targets.map((m) => String(m.id));
    const multi = targets.length > 1;
    const allRead = targets.every((m) => isMessageRead(m));
    const allFlagged = targets.every((m) => isMessageFlagged(m));
    const item = (action, label, icon, opts = {}) => `
      <button
        type="button"
        class="zm-ctx-item ${opts.danger ? "is-danger" : ""}"
        role="menuitem"
        tabindex="-1"
        data-zm-ctx-action="${action}"
        ${opts.disabled ? "disabled" : ""}
      >
        <span class="zm-ctx-ico" aria-hidden="true">${ctxMenuSvg(CTX_MENU_ICONS[icon] || CTX_MENU_ICONS.copy)}</span>
        <span class="zm-ctx-label">${label}</span>
      </button>`;
    return `
      <div class="zm-ctx-menu" role="menu" aria-label="Ações do e-mail" tabindex="-1">
        ${item("reply", "Responder", "reply", { disabled: multi })}
        ${item("reply_all", "Responder a todos", "reply_all", { disabled: multi })}
        ${item("forward", "Encaminhar", "forward", { disabled: multi })}
        <div class="zm-ctx-sep" role="separator"></div>
        ${item("toggle_read", allRead ? "Marcar como não lido" : "Marcar como lido", allRead ? "mark_unread" : "mark_read")}
        ${item("toggle_flag", allFlagged ? "Remover sinalização" : "Sinalizar", "flag")}
        ${item("archive", "Arquivar", "archive")}
        ${item("delete", "Mover para Lixeira", "trash", { danger: true })}
        <div class="zm-ctx-sep" role="separator"></div>
        ${item("copy_subject", "Copiar assunto", "copy")}
        ${item("copy_sender", "Copiar e-mail do remetente", "sender")}
      </div>`;
  }

  function onCtxMenuClick(event) {
    const btn = event.target?.closest?.("[data-zm-ctx-action]");
    if (!btn || btn.disabled) return;
    const action = btn.getAttribute("data-zm-ctx-action");
    const state = ctxMenuState;
    closeContextMenu(false);
    if (state) handleContextMenuAction(action, state);
  }

  function handleContextMenuAction(action, state) {
    const primary = zm.messages.find((m) => String(m.id) === state.primaryId)
      || zm.messages.find((m) => state.ids.includes(String(m.id)));
    if (!primary) return;
    const ids = state.ids.slice();
    const targetMsgs = ids.map((id) => zm.messages.find((m) => String(m.id) === id)).filter(Boolean);
    switch (action) {
      case "reply":
        openComposer(primary.id, "reply");
        break;
      case "reply_all":
        openComposer(primary.id, "reply_all");
        break;
      case "forward":
        openComposer(primary.id, "forward");
        break;
      case "toggle_read": {
        const nextRead = !targetMsgs.every((m) => isMessageRead(m));
        setReadStateMany(ids, nextRead);
        break;
      }
      case "toggle_flag": {
        const nextFlag = !targetMsgs.every((m) => isMessageFlagged(m));
        setFlaggedMany(ids, nextFlag);
        break;
      }
      case "archive":
        applyArchiveOrDeleteMany(ids, "archive");
        break;
      case "delete":
        applyArchiveOrDeleteMany(ids, "delete");
        break;
      case "copy_subject":
        copyTextToClipboard(primary.subject || "").then((ok) => {
          toast(ok ? "Assunto copiado." : "Não foi possível copiar o assunto.");
        });
        break;
      case "copy_sender":
        copyTextToClipboard(primary.from_email || "").then((ok) => {
          toast(ok ? "E-mail do remetente copiado." : "Não foi possível copiar o e-mail do remetente.");
        });
        break;
      default:
        break;
    }
  }

  async function copyTextToClipboard(text) {
    const value = String(text ?? "");
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, ta.value.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (_) {
      return false;
    }
  }

  function openContextMenu(event, msgId) {
    const ev = event || window.event;
    if (!ev) return;
    ev.preventDefault();
    ev.stopPropagation();
    window.SCONT_OVERLAYS?.closeAllExcept("zm_ctx");
    const id = String(msgId || "");
    const clicked = zm.messages.find((m) => String(m.id) === id);
    if (!clicked) return;

    const selectedBefore = getSelectedMessages().map((m) => String(m.id));
    const inSelection = selectedBefore.includes(id);
    const row = (ev.currentTarget && ev.currentTarget.closest && ev.currentTarget.closest("[data-zm-id]"))
      || Array.from(document.querySelectorAll(".zm-mail-row[data-zm-id]")).find((el) => el.getAttribute("data-zm-id") === id)
      || null;
    let x = Number(ev.clientX) || 0;
    let y = Number(ev.clientY) || 0;
    if ((!x || !y) && row) {
      const r = row.getBoundingClientRect();
      x = r.left + Math.min(28, r.width / 2);
      y = r.top + Math.min(22, r.height / 2);
    }
    if (!x || !y) {
      x = Math.max(8, (window.innerWidth || 0) / 2);
      y = Math.max(8, (window.innerHeight || 0) / 3);
    }

    if (!inSelection && selectedBefore.length) {
      zm.selectedIds = {};
      rerender();
    }
    const targets = inSelection && selectedBefore.length > 1
      ? getContextMenuTargets(id)
      : [clicked];
    if (!targets.length) return;

    closeContextMenu(false);
    ctxMenuState = {
      msgId: id,
      primaryId: id,
      ids: targets.map((m) => String(m.id)),
      returnFocus: row && row.isConnected ? row : document.querySelector(`.zm-mail-row[data-zm-id="${id}"]`),
    };
    const portal = ensureContextPortal();
    if (!portal) return;
    portal.innerHTML = renderContextMenuHTML(targets, clicked);
    const menuEl = getCtxMenuEl();
    if (!menuEl) {
      ctxMenuState = null;
      return;
    }
    menuEl.style.visibility = "hidden";
    positionContextMenu(menuEl, x, y);
    menuEl.style.visibility = "visible";
    menuEl.addEventListener("click", onCtxMenuClick);
    document.addEventListener("pointerdown", onCtxDocPointerDown, true);
    document.addEventListener("keydown", onCtxKeydown, true);
    window.addEventListener("scroll", onCtxWindowScroll, true);
    window.addEventListener("resize", onCtxWindowResize, true);
    try { menuEl.focus({ preventScroll: true }); } catch (_) {}
  }

  // ---- SINCRONIZACAO AGORA (COM DIAGNOSTICO ESPECIFICO) ----

  async function triggerSyncNow() {
    if (zm.syncBusy) return;
    zm.syncBusy = true;
    zm.lastSyncDiagError = "";
    rerender();

    const tel = await refreshAgentHealth();
    if (zm.agentChecked && !tel.online) {
      zm.syncBusy = false;
      zm.lastSyncDiagError = "Agente local offline neste computador. Inicie o serviço para atualizar os e-mails.";
      toast(zm.lastSyncDiagError);
      rerender();
      return;
    }

    const job = await enqueueZimbraJob("sync_zimbra_now", {}, { mode: "read_only" });
    if (!job) {
      zm.syncBusy = false;
      rerender();
      return;
    }
    zm.syncJobId = job.id;
    toast("Atualizando caixa de e-mail…");
    watchJob(job.id, { type: "sync" });
    rerender();
  }

  // ---- PONTES DISCRETAS SECUNDARIAS ----

  function openRef(kind, value) {
    const val = String(value || "").trim();
    if (!val) {
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub");
      return;
    }
    if (kind === "subprocesso") {
      if (typeof window.openDetailSheet === "function") {
        window.openDetailSheet(val);
        return;
      }
      if (typeof window.switchTab === "function") window.switchTab("kanban");
      toast(`Abrindo Quadro para subprocesso #${val}.`);
      return;
    }
    if (kind === "rito") {
      if (window.SCONT_EVENTOS && typeof window.SCONT_EVENTOS.openEventOrAlert === "function") {
        window.SCONT_EVENTOS.openEventOrAlert(val);
        return;
      }
    }
    if (kind === "empenho") {
      if (window.SCONT_SILOMS_HUB?.setSubtab) {
        window.SCONT_SILOMS_HUB.setSubtab("empenhos");
      }
      if (typeof window.switchTab === "function") {
        window.switchTab("siloms_hub", { preserveSublevel: true });
      }
      toast(`Abrindo Empenhos para consultar ${val}.`);
      return;
    }
    const ctt = kind === "contrato" ? findContratoByRef(val, "") : findContratoByRef("", val);
    if (ctt && window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.openContrato === "function") {
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub", { preserveSublevel: true });
      setTimeout(() => window.SCONT_SILOMS_HUB.openContrato(ctt.numero_contrato), 60);
      return;
    }
    if (kind === "contrato" && window.SCONT_SILOMS_HUB && typeof window.SCONT_SILOMS_HUB.openContrato === "function") {
      if (typeof window.switchTab === "function") window.switchTab("siloms_hub", { preserveSublevel: true });
      setTimeout(() => window.SCONT_SILOMS_HUB.openContrato(val), 60);
      return;
    }
    if (typeof window.switchTab === "function") {
      window.switchTab("siloms_hub", { preserveSublevel: true });
      toast(`Abrindo Contratos para consultar ${kind === "pag" ? "PAG" : "contrato"} ${val}.`);
    }
  }

  function createTaskFromEmail(msgId) {
    const msg = zm.messages.find((m) => String(m.id) === String(msgId || ""));
    if (window.SCONT_NEW_MENU && typeof window.SCONT_NEW_MENU.openSubprocess === "function") {
      window.SCONT_NEW_MENU.openSubprocess();
      if (msg?.subject) {
        toast(`Nova demanda a partir de "${String(msg.subject).slice(0, 48)}".`);
      }
      return;
    }
    if (typeof window.switchTab === "function") {
      window.switchTab("kanban");
      toast("Abrindo Quadro para registrar a demanda.");
    }
  }

  function openAttachmentInPagPdf(msgId, attIdx) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    if (!msg) return;
    const pdfs = extractPdfAttachments(msg);
    const att = pdfs[Number(attIdx)] || pdfs[0];
    if (!att) return;

    const extracted = extractTextForAttachment(msg, att.filename);
    if (!extracted && !att.url) {
      toast("Texto deste anexo PDF ainda não está disponível.");
      return;
    }

    const firstPag = (msg.detected_refs?.pags || [])[0] || "";
    if (typeof window.switchTab === "function") {
      window.switchTab("pdf", { preserveSublevel: true });
    }

    const deliver = () => {
      if (window.SCONT_PAG_PDF && typeof window.SCONT_PAG_PDF.openExternalText === "function") {
        window.SCONT_PAG_PDF.openExternalText({
          title: msg.subject || att.filename,
          filename: att.filename,
          content: extracted || `Anexo PDF: ${att.filename}`,
          pagHint: firstPag,
          sourceLabel: `E-mail · ${formatSenderDisplay(msg)}`,
        });
      } else if (window.SCONT_PAG_PDF && firstPag) {
        window.SCONT_PAG_PDF.setPagHint(firstPag);
      }
    };

    if (window.SCONT_PAG_PDF) deliver();
    else setTimeout(deliver, 260);
  }

  // ---- RENDERIZACAO: TOPBAR + SELETOR DE CAIXAS + STATUS ----

  function renderHeaderHTML() {
    const counts = getCounts();
    const alertInfo = getSyncAlertInfo();
    const states = getVisibleSyncStates();
    const latestSync = states
      .map((s) => s.last_sync_at)
      .filter(Boolean)
      .sort()
      .pop();

    const pillCls = !zm.agentChecked
      ? "neutral"
      : (!zm.agentOnline || alertInfo?.tone === "err" ? "err" : "ok");
    const pillText = !zm.agentChecked
      ? "Verificando agente…"
      : (!zm.agentOnline
        ? "Agente offline"
        : (latestSync ? `Sync ${formatRelativeTime(latestSync)}` : "IMAP pronto"));

    return `
      <div class="sg-topbar zm-desk-topbar">
        <div class="sg-topbar-left">
          <span class="sg-sess-dot-pill ${pillCls}" title="Status da conexão com o correio institucional">
            <span class="sg-dot" aria-hidden="true"></span>
            <span>${esc(pillText)}</span>
          </span>
        </div>
        <div class="sg-topbar-right">
          ${isGestorUser() ? `
            <button
              type="button"
              class="zm-privacy-toggle ${zm.hidePersonal ? "is-on" : ""}"
              aria-pressed="${zm.hidePersonal ? "true" : "false"}"
              title="Ocultar e-mails de dornaswod@fab.mil.br ao compartilhar a tela"
              onclick="window.SCONT_ZIMBRA_HUB.toggleHidePersonal()"
            >
              <span class="zm-privacy-ico" aria-hidden="true">
                ${zm.hidePersonal
                  ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
                  : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`}
              </span>
              <span>Ocultar pessoais</span>
              <span class="zm-switch-track" aria-hidden="true"><span class="zm-switch-thumb"></span></span>
            </button>` : ""}

          <button
            type="button"
            class="sg-secondary-btn sm zm-sync-action-btn ${zm.syncBusy ? "is-busy" : ""}"
            title="Atualizar e sincronizar contas Zimbra via IMAP"
            ${zm.syncBusy ? "disabled" : ""}
            onclick="window.SCONT_ZIMBRA_HUB.triggerSyncNow()"
          >
            <svg class="zm-sync-ico ${zm.syncBusy ? "is-spin" : ""}" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>
            <span>${zm.syncBusy ? "Sincronizando…" : "Atualizar"}</span>
          </button>

          <button
            type="button"
            id="zm-new-email-btn"
            class="sg-primary-btn zm-compose-new-btn"
            title="Redigir novo e-mail"
            onclick="window.SCONT_ZIMBRA_HUB.openNewComposer()"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            <span>Novo E-mail</span>
          </button>
        </div>
      </div>

      ${alertInfo ? `
        <div class="zm-sync-alert tone-${alertInfo.tone}" role="alert">
          <strong>${esc(alertInfo.title)}:</strong> ${esc(alertInfo.detail)}
        </div>` : ""}

      <div class="zm-mail-controls-bar">
        <div class="zm-origin-pills" role="tablist" aria-label="Selecionar caixa de e-mail">
          <button type="button" role="tab" aria-selected="${zm.mailboxFilter === "all" ? "true" : "false"}" class="zm-origin-pill ${zm.mailboxFilter === "all" ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.setMailboxFilter('all')">
            <span>Todas</span>
            <span class="zm-origin-count tabular">${counts.totalZimbra}</span>
          </button>
          <button type="button" role="tab" aria-selected="${zm.mailboxFilter === "institucional" ? "true" : "false"}" class="zm-origin-pill ${zm.mailboxFilter === "institucional" ? "active" : ""}" title="contratos.basm@fab.mil.br" onclick="window.SCONT_ZIMBRA_HUB.setMailboxFilter('institucional')">
            <span>Zimbra Inst.</span>
            <span class="zm-origin-count tabular">${counts.inst}</span>
          </button>
          ${!shouldHidePersonal() ? `
            <button type="button" role="tab" aria-selected="${zm.mailboxFilter === "pessoal" ? "true" : "false"}" class="zm-origin-pill ${zm.mailboxFilter === "pessoal" ? "active" : ""}" title="dornaswod@fab.mil.br" onclick="window.SCONT_ZIMBRA_HUB.setMailboxFilter('pessoal')">
              <span>Zimbra Pessoal</span>
              <span class="zm-origin-count tabular">${counts.pers}</span>
            </button>` : ""}
        </div>

        <div class="zm-status-pills" role="tablist" aria-label="Pastas de e-mail">
          ${FOLDER_FILTERS.map((sf) => {
            const active = zm.statusFilter === sf.key;
            return `
              <button type="button" role="tab" aria-selected="${active ? "true" : "false"}" class="zm-status-tab ${active ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.setStatusFilter('${sf.key}')">
                ${esc(sf.label)}
              </button>`;
          }).join("")}
          <button
            type="button"
            class="zm-status-tab ${zm.onlyUnread ? "active" : ""}"
            aria-pressed="${zm.onlyUnread ? "true" : "false"}"
            onclick="window.SCONT_ZIMBRA_HUB.toggleOnlyUnread()"
          >
            Não lidos${counts.unread ? ` (${counts.unread})` : ""}
          </button>
        </div>
      </div>
    `;
  }

  // ---- RENDERIZACAO: LISTA ESQUERDA (MASTER · LIMPA ESTILO APPLE MAIL) ----

  function renderListRowHTML(msg, isActive) {
    const id = String(msg.id);
    const badge = getAccountBadge(msg);
    const read = isMessageRead(msg);
    const flagged = isMessageFlagged(msg);
    const isChecked = Boolean(zm.selectedIds[id]);
    const relTime = formatRelativeTime(msg.received_at);
    const snippet = String(msg.ai_summary || msg.body_snippet || "").trim();
    const rowEntities = collectEntityBadgesForMsg(msg);
    const rowQuickTags = [];
    if (rowEntities.contratos.length) {
      rowQuickTags.push(`<span class="zm-ref-pill is-compact">Ctt ${esc(rowEntities.contratos[0].value)}</span>`);
    }
    if (rowEntities.empenhos.length) {
      const emp = rowEntities.empenhos[0];
      rowQuickTags.push(`<span class="${esc(emp.cls)} is-compact" title="${esc(emp.label)}: ${esc(emp.code)}">${esc(emp.label)} · <span class="tabular">${esc(emp.code)}</span></span>`);
    } else if (rowEntities.subprocessos.length) {
      rowQuickTags.push(`<span class="zm-ref-pill is-compact tabular">#${esc(rowEntities.subprocessos[0].value)}</span>`);
    }

    return `
      <div
        class="zm-mail-row ${isActive ? "is-active" : ""} ${!read ? "is-unread" : ""} ${isChecked ? "is-checked" : ""} ${flagged ? "is-flagged" : ""}"
        data-zm-id="${esc(id)}"
        onclick="window.SCONT_ZIMBRA_HUB.selectMessage('${esc(id)}')"
        oncontextmenu="window.SCONT_ZIMBRA_HUB.openContextMenu(event, '${esc(id)}')"
      >
        <div class="zm-mail-row-gutter" onclick="event.stopPropagation()">
          <span class="zm-unread-dot ${!read ? "is-visible" : ""}" aria-hidden="true"></span>
          <label class="zm-check-wrap" title="Selecionar e-mail">
            <input
              type="checkbox"
              class="zm-check"
              aria-label="Selecionar ${esc(msg.subject || "e-mail")}"
              ${isChecked ? "checked" : ""}
              onchange="window.SCONT_ZIMBRA_HUB.toggleSelect('${esc(id)}')"
            />
            <span class="zm-check-box" aria-hidden="true"></span>
          </label>
        </div>
        <div class="zm-mail-row-main">
          <div class="zm-mail-row-top">
            <span class="zm-mail-sender">${esc(formatSenderDisplay(msg))}</span>
            <span class="zm-mail-time tabular">${esc(relTime)}</span>
          </div>
          <div class="zm-mail-subject">${esc(msg.subject || "Sem assunto")}</div>
          ${snippet ? `<div class="zm-mail-snippet">${mailInline(snippet, false)}</div>` : ""}
          <div class="zm-mail-row-tags">
            <span class="zm-acct-badge ${badge.cls}" title="${esc(badge.title)}">${esc(badge.label)}</span>
            ${flagged ? `<span class="zm-flag-mark" title="Sinalizado" aria-label="Sinalizado">${ic("flag", 12)}</span>` : ""}
            ${rowQuickTags.join("")}
          </div>
        </div>
      </div>
    `;
  }

  // ---- RENDERIZACAO: PAINEL DIREITO (DETAIL · ESTILO APPLE MAIL) ----

  function classifyEmpenhoCode(rawCode) {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) return null;
    if (/^2\dS\d{3,}$/.test(code)) {
      return { code, kind: "26s", label: "Solicitação de Empenho", cls: "ck-emp-badge-26s" };
    }
    if (/^2\dM\d{3,}$/.test(code)) {
      return { code, kind: "26m", label: "Solicitação de Anulação/Reforço", cls: "ck-emp-badge-26m" };
    }
    if (/^2\dE\d{3,}$/.test(code) || /^20\d{2}NE\d{4,}$/.test(code)) {
      return { code, kind: "26e", label: "Empenho", cls: "ck-emp-badge-26e" };
    }
    return null;
  }

  function collectEntityBadgesForMsg(msg) {
    const out = { contratos: [], subprocessos: [], ritos: [], empenhos: [], pags: [] };
    if (!msg) return out;
    const seenCtt = new Set();
    const seenSub = new Set();
    const seenRito = new Set();
    const seenEmp = new Set();
    const seenPag = new Set();

    const addCtt = (val, mode = "") => {
      const v = String(val || "").trim().toUpperCase();
      if (!v) return;
      const k = norm(v).replace(/\s+/g, "");
      if (seenCtt.has(k)) return;
      seenCtt.add(k);
      out.contratos.push({ value: v, mode });
    };
    const addSub = (val, mode = "") => {
      const v = String(val || "").replace(/\D/g, "");
      if (v.length < 5 || seenSub.has(v)) return;
      seenSub.add(v);
      out.subprocessos.push({ value: v, mode });
    };
    const addRito = (id, label, mode = "") => {
      const k = String(id || "").trim();
      if (!k || seenRito.has(k)) return;
      seenRito.add(k);
      out.ritos.push({ id: k, label: String(label || "Rito contratual"), mode });
    };
    const addEmp = (rawCode) => {
      const meta = classifyEmpenhoCode(rawCode);
      if (!meta || seenEmp.has(meta.code)) return;
      seenEmp.add(meta.code);
      out.empenhos.push(meta);
    };
    const addPag = (val) => {
      const v = String(val || "").trim();
      const d = digits(v);
      if (d.length < 9 || seenPag.has(d)) return;
      seenPag.add(d);
      out.pags.push(v);
    };

    // 1. Vínculos determinísticos/heurísticos de hub_entity_links (respeitando RLS)
    const msgIdStr = String(msg.id || "");
    const allowPers = isGestorUser();
    (zm.entityLinks || []).forEach((lk) => {
      if (!lk || norm(lk.status) === "rejected") return;
      if (!allowPers && isLinkPersonalOnly(lk)) return;
      const sType = norm(lk.source_type);
      const tType = norm(lk.target_type);
      const sId = String(lk.source_id || "").trim();
      const tId = String(lk.target_id || "").trim();
      const isSourceZimbra = (sType.includes("zimbra") || sType.includes("mail")) && sId === msgIdStr;
      const isTargetZimbra = (tType.includes("zimbra") || tType.includes("mail")) && tId === msgIdStr;
      if (!isSourceZimbra && !isTargetZimbra) return;

      const otherType = isSourceZimbra ? tType : sType;
      const otherId = isSourceZimbra ? tId : sId;
      const modeRaw = norm(lk.link_mode || lk.mode || "");
      const mode = modeRaw === "auto_det" || modeRaw === "auto" ? "auto" : (modeRaw === "heuristic" || modeRaw === "sugestao" ? "sugestao" : "");

      if (otherType.includes("contrat") && otherId) addCtt(otherId, mode);
      else if ((otherType.includes("subproc") || otherType.includes("siloms") || otherType === "process") && otherId) addSub(otherId, mode);
      else if ((otherType.includes("event") || otherType.includes("rito") || otherType.includes("workflow")) && otherId) {
        addRito(otherId, lk.target_label || lk.label || "Rito contratual", mode);
      } else if (otherType.includes("empenh") && otherId) addEmp(otherId);

      if (lk.numero_contrato || lk.contrato_numero) addCtt(lk.numero_contrato || lk.contrato_numero, mode);
    });

    // 2. Fallback: detected_refs do e-mail
    const refs = msg.detected_refs || {};
    (refs.contratos_canonicos || []).forEach((c) => addCtt(c));
    (refs.contratos || []).forEach((c) => addCtt(c));
    (refs.subprocesso_ids || []).forEach((s) => addSub(s));
    (refs.processos || []).forEach((s) => addSub(s));
    (refs.solicitacoes_26sme || []).forEach((e) => addEmp(e));
    (refs.nes || []).forEach((e) => addEmp(e));
    (refs.empenhos || []).forEach((e) => addEmp(e));
    (refs.pags || []).forEach((p) => addPag(p));

    // 3. Fallback leve no assunto/trecho para códigos inequívocos (26S/26M/26E/2026NE e Subprocesso)
    const scanText = `${msg.subject || ""} ${msg.body_snippet || ""}`;
    const empMatches = scanText.match(/\b(?:20\d{2}NE\d{6}|2[4-7][SME]\d{4,6})\b/gi) || [];
    empMatches.forEach((m) => addEmp(m));
    const subMatches = scanText.match(/(?:subprocesso|doc(?:umento)?\.?\s*#?)\s*(\d{6,8})\b/gi) || [];
    subMatches.forEach((m) => {
      const num = m.replace(/\D/g, "");
      if (num.length >= 6) addSub(num);
    });

    // 4. Cruzamento automático com Ritos ativos em window.SCONT_EVENTOS
    const activeRitos = window.SCONT_EVENTOS?.getEvents?.() || [];
    if (activeRitos.length && out.contratos.length) {
      const cttKeys = new Set(out.contratos.map((c) => norm(c.value).replace(/\s+/g, "")));
      activeRitos.forEach((evRow) => {
        if (evRow.status === "cancelado") return;
        const rk = norm(evRow.numero_contrato).replace(/\s+/g, "");
        if (rk && cttKeys.has(rk)) {
          addRito(evRow.id, `${evRow.subtipo || "Rito"} · ${evRow.numero_contrato}`);
        }
      });
    }

    return out;
  }

  function renderRefsBridgeHTML(msg) {
    const ents = collectEntityBadgesForMsg(msg);
    const chips = [];
    ents.contratos.slice(0, 4).forEach((ct) => {
      chips.push(`
        <button type="button" class="zm-ref-pill" onclick="window.SCONT_ZIMBRA_HUB.openRef('contrato','${esc(ct.value)}')">
          Contrato ${esc(ct.value)} ›
        </button>`);
    });
    ents.subprocessos.slice(0, 3).forEach((sub) => {
      chips.push(`
        <button type="button" class="zm-ref-pill tabular" onclick="window.SCONT_ZIMBRA_HUB.openRef('subprocesso','${esc(sub.value)}')">
          Subprocesso #${esc(sub.value)} ›
        </button>`);
    });
    ents.ritos.slice(0, 2).forEach((rt) => {
      chips.push(`
        <button type="button" class="zm-ref-pill is-rito" onclick="window.SCONT_ZIMBRA_HUB.openRef('rito','${esc(rt.id)}')">
          Rito · ${esc(rt.label)} ›
        </button>`);
    });
    ents.empenhos.slice(0, 4).forEach((emp) => {
      chips.push(`
        <button type="button" class="zm-ref-pill ${esc(emp.cls)}" title="${esc(emp.label)}: ${esc(emp.code)}" onclick="window.SCONT_ZIMBRA_HUB.openRef('empenho','${esc(emp.code)}')">
          <strong>${esc(emp.label)}</strong> · <span class="tabular">${esc(emp.code)}</span>
        </button>`);
    });
    ents.pags.slice(0, 2).forEach((pag) => {
      const matched = findContratoByRef("", pag);
      const label = matched ? `Contrato ${matched.numero_contrato} · NUP ${pag}` : `NUP ${pag}`;
      chips.push(`
        <button type="button" class="zm-ref-pill tabular" onclick="window.SCONT_ZIMBRA_HUB.openRef('pag','${esc(pag)}')">
          ${esc(label)} ›
        </button>`);
    });
    if (!chips.length) return "";
    return `<div class="zm-entity-badges">${chips.join("")}</div>`;
  }

  function renderAttachmentsRowHTML(msg) {
    const allMeta = Array.isArray(msg?.attachments_meta) ? msg.attachments_meta : [];
    const pdfs = extractPdfAttachments(msg);
    const otherAtts = allMeta.filter((a) => a && !a.is_pdf && !/\.pdf$/i.test(String(a.filename || "")));
    if (!pdfs.length && !otherAtts.length) return "";

    const activeInline = zm.inlineAttachment && zm.inlineAttachment.msgId === String(msg.id)
      ? pdfs.find((p) => p.index === zm.inlineAttachment.index) || null
      : null;

    let inlinePreviewHtml = "";
    if (activeInline) {
      const extractedText = extractTextForAttachment(msg, activeInline.filename);
      inlinePreviewHtml = `
        <div class="zm-inline-att-viewer">
          <div class="zm-inline-att-head">
            <strong>${esc(activeInline.filename)}</strong>
            <div class="zm-inline-att-actions">
              <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_ZIMBRA_HUB.openAttachmentInPagPdf('${esc(msg.id)}', ${activeInline.index})">Abrir no PAG · PDF ›</button>
              <button type="button" class="sg-ghost-link" onclick="window.SCONT_ZIMBRA_HUB.toggleInlineAttachment('${esc(msg.id)}', ${activeInline.index})">Fechar</button>
            </div>
          </div>
          ${activeInline.url
            ? `<iframe class="sg-oficio-pdf-frame" src="${esc(activeInline.url)}#toolbar=0&navpanes=0" title="Prévia do anexo ${esc(activeInline.filename)}"></iframe>`
            : (extractedText
              ? `<div class="sg-oficio-text-viewer">${esc(extractedText)}</div>`
              : `<div class="sg-muted-copy">Prévia inline indisponível para este anexo. Use "Abrir no PAG · PDF".</div>`)}
        </div>`;
    }

    return `
      <div class="zm-att-section" aria-label="Anexos do e-mail">
        <div class="zm-att-row">
          ${pdfs.map((att) => {
            const isOpen = Boolean(activeInline && activeInline.index === att.index);
            if (att.canOpen) {
              return `
                <button type="button" class="zm-pdf-chip is-clickable ${isOpen ? "is-open" : ""}" title="Clique para visualizar anexo PDF inline" onclick="window.SCONT_ZIMBRA_HUB.toggleInlineAttachment('${esc(msg.id)}', ${att.index})">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                  <span class="zm-pdf-name">${esc(att.filename)}</span>
                  ${att.sizeLabel ? `<span class="zm-pdf-size tabular">${esc(att.sizeLabel)}</span>` : ""}
                  <span class="zm-pdf-open">${isOpen ? "Ocultar" : "Visualizar"}</span>
                </button>`;
            }
            return `
              <span class="zm-pdf-chip is-passive" title="Anexo PDF">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span class="zm-pdf-name">${esc(att.filename)}</span>
                ${att.sizeLabel ? `<span class="zm-pdf-size tabular">${esc(att.sizeLabel)}</span>` : ""}
              </span>`;
          }).join("")}
          ${otherAtts.map((a) => `
            <span class="zm-pdf-chip is-passive" title="Anexo">
              <span class="zm-pdf-name">${esc(a.filename || "Anexo")}</span>
              ${a.size_bytes ? `<span class="zm-pdf-size tabular">${esc(formatFileSize(a.size_bytes))}</span>` : ""}
            </span>`).join("")}
        </div>
        ${inlinePreviewHtml}
      </div>
    `;
  }

  function renderContactSuggestItemsHTML(field, query) {
    if (!zm.composer || zm.composer.activeSuggestField !== field) return "";
    const q = norm(query);
    const existing = new Set([
      ...(zm.composer.toChips || []),
      ...(zm.composer.ccChips || []),
      ...(zm.composer.bccChips || []),
    ]);
    const list = getHubContactSuggestions()
      .filter((item) => !existing.has(item.email))
      .filter((item) => !q || norm(`${item.name} ${item.email} ${item.role}`).includes(q))
      .slice(0, 6);
    if (!list.length) return "";
    return `
      <div class="zm-suggest-menu" role="listbox" aria-label="Sugestões de contatos">
        ${list.map((item) => `
          <button type="button" class="zm-suggest-opt" onmousedown="event.preventDefault(); window.SCONT_ZIMBRA_HUB.pickContactSuggestion('${field}', '${esc(item.email)}')">
            <span class="zm-suggest-name">${esc(item.name || item.email)}</span>
            <span class="zm-suggest-sub">${esc(item.email)}${item.role ? ` · ${esc(item.role)}` : ""}</span>
          </button>`).join("")}
      </div>`;
  }

  function renderChipFieldHTML(field, label, placeholder) {
    const c = zm.composer;
    const chips = Array.isArray(c[`${field}Chips`]) ? c[`${field}Chips`] : [];
    const draft = String(c[`${field}Draft`] || "");
    return `
      <div class="zm-composer-row zm-chip-row">
        <label for="zm-chip-inp-${field}">${esc(label)}</label>
        <div class="zm-chip-box" onclick="document.getElementById('zm-chip-inp-${field}')?.focus()">
          ${chips.map((addr, idx) => `
            <span class="zm-addr-chip">
              <span>${esc(addr)}</span>
              <button type="button" class="zm-addr-chip-x" aria-label="Remover ${esc(addr)}" onclick="event.stopPropagation(); window.SCONT_ZIMBRA_HUB.removeComposerChip('${field}', ${idx})">×</button>
            </span>`).join("")}
          <input
            id="zm-chip-inp-${field}"
            type="text"
            class="zm-chip-input"
            value="${esc(draft)}"
            placeholder="${chips.length ? "Adicionar outro…" : esc(placeholder)}"
            autocomplete="off"
            onclick="window.SCONT_ZIMBRA_HUB.focusComposerChipField('${field}')"
            oninput="window.SCONT_ZIMBRA_HUB.onComposerChipInput('${field}', this.value)"
            onkeydown="window.SCONT_ZIMBRA_HUB.onComposerChipKeydown(event, '${field}')"
            onblur="window.SCONT_ZIMBRA_HUB.blurComposerChipField('${field}')"
          />
          <div id="zm-suggest-${field}" class="zm-suggest-slot">${renderContactSuggestItemsHTML(field, draft)}</div>
        </div>
        ${field === "to" && !c.showCcBcc ? `
          <button type="button" class="zm-cc-toggle" onclick="window.SCONT_ZIMBRA_HUB.updateComposerField('showCcBcc', true)">Cc / Cco</button>` : ""}
      </div>`;
  }

  function renderComposerHTML(msg) {
    if (!zm.composer) return "";
    const c = zm.composer;
    if (c.mode !== "new" && msg && c.msgId !== String(msg.id)) return "";
    const modeTitle = c.mode === "new"
      ? "Novo E-mail"
      : (c.mode === "reply_all"
        ? "Responder a todos"
        : (c.mode === "forward" ? "Encaminhar e-mail" : "Responder"));
    const isBusy = Boolean(c.sending || c.savingDraft);
    const availAccounts = shouldHidePersonal()
      ? ZIMBRA_ACCOUNTS.filter((a) => a.mailbox === "institucional")
      : ZIMBRA_ACCOUNTS;
    const lockInst = Boolean(msg && (c.mode === "reply" || c.mode === "reply_all") && getMailboxes(msg).includes("institucional"));

    return `
      <section class="zm-composer-card ${c.mode === "new" ? "is-standalone" : ""}" id="zm-composer-card" aria-label="${esc(modeTitle)}">
        <div class="zm-composer-head">
          <div class="zm-composer-title-wrap">
            <strong>${esc(modeTitle)}</strong>
            <span class="zm-composer-from">${esc(formatTargetAccountShort(c.account))}</span>
          </div>
          <button type="button" class="sg-ghost-link" onclick="window.SCONT_ZIMBRA_HUB.closeComposer()">Fechar</button>
        </div>

        <div class="zm-composer-fields">
          <div class="zm-composer-row">
            <label for="zm-composer-from">De</label>
            <select
              id="zm-composer-from"
              class="zm-composer-select"
              ${lockInst ? "disabled" : ""}
              title="${lockInst ? "E-mails institucionais respondem exclusivamente por contratos.basm@fab.mil.br" : "Selecionar conta remetente"}"
              onchange="window.SCONT_ZIMBRA_HUB.updateComposerField('account', this.value)"
            >
              ${availAccounts.map((a) => `<option value="${esc(a.email)}" ${String(c.account).toLowerCase() === a.email ? "selected" : ""}>${esc(a.label)}</option>`).join("")}
            </select>
          </div>

          ${renderChipFieldHTML("to", "Para", "destinatario@fab.mil.br (Enter ou vírgula)")}
          ${c.showCcBcc ? `
            ${renderChipFieldHTML("cc", "Cc", "copia@fab.mil.br")}
            ${renderChipFieldHTML("bcc", "Cco", "copia.oculta@fab.mil.br")}
          ` : ""}

          <div class="zm-composer-row">
            <label for="zm-composer-subject">Assunto</label>
            <input
              id="zm-composer-subject"
              type="text"
              class="zm-composer-input"
              value="${esc(c.subject)}"
              placeholder="Assunto da mensagem"
              oninput="window.SCONT_ZIMBRA_HUB.updateComposerField('subject', this.value)"
            />
          </div>
        </div>

        <div class="zm-composer-body-wrap">
          <textarea
            id="zm-composer-body"
            class="zm-inline-ta zm-composer-ta"
            rows="7"
            placeholder="Escreva sua mensagem…"
            oninput="window.SCONT_ZIMBRA_HUB.updateComposerField('body', this.value)"
          >${esc(c.body)}</textarea>

          ${c.quotedText ? `
            <div class="zm-quote-box">
              <button type="button" class="zm-quote-toggle" onclick="window.SCONT_ZIMBRA_HUB.updateComposerField('showQuote', !window.SCONT_ZIMBRA_HUB._getState().composer.showQuote)">
                <span>${c.showQuote ? "Ocultar mensagem original citada" : "Mostrar mensagem original citada"}</span>
              </button>
              ${c.showQuote ? `<blockquote class="zm-email-quote zm-composer-quote">${esc(c.quotedText)}</blockquote>` : ""}
            </div>` : ""}
        </div>

        <div class="zm-composer-attachments">
          <div class="zm-att-bar">
            <label class="zm-attach-btn" title="Anexar arquivos locais">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
              <span>Anexar arquivo</span>
              <input id="zm-composer-file-input" type="file" multiple style="display:none;" onchange="window.SCONT_ZIMBRA_HUB.handleComposerFileSelect(this.files); this.value='';" />
            </label>

            <button
              type="button"
              class="zm-ai-refine-btn"
              title="Ajustar clareza e tom institucional com IA"
              ${c.aiBusy ? "disabled" : ""}
              onclick="window.SCONT_ZIMBRA_HUB.refineComposerWithAi()"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M4 12h11"/><path d="M4 17h8"/><path d="m17 15 2 2 4-4"/></svg>
              <span>${c.aiBusy ? "Ajustando…" : "Ajustar com IA"}</span>
            </button>

            ${c.mode === "forward" && c.originalAttachments.length ? `
              <label class="zm-keep-orig-atts">
                <input
                  type="checkbox"
                  ${c.keepOriginalAttachments ? "checked" : ""}
                  onchange="window.SCONT_ZIMBRA_HUB.updateComposerField('keepOriginalAttachments', this.checked)"
                />
                <span>Manter anexos originais (${c.originalAttachments.length})</span>
              </label>` : ""}
          </div>

          ${(c.attachments.length || (c.mode === "forward" && c.keepOriginalAttachments && c.originalAttachments.length)) ? `
            <div class="zm-att-chips-list">
              ${c.attachments.map((att, idx) => `
                <span class="zm-compose-att-chip">
                  <span>${esc(att.filename)}</span>
                  <span class="zm-pdf-size tabular">${esc(formatFileSize(att.size))}</span>
                  <button type="button" class="zm-addr-chip-x" aria-label="Remover anexo ${esc(att.filename)}" onclick="window.SCONT_ZIMBRA_HUB.removeComposerAttachment(${idx})">×</button>
                </span>`).join("")}
              ${c.mode === "forward" && c.keepOriginalAttachments ? c.originalAttachments.map((oa) => `
                <span class="zm-compose-att-chip is-orig" title="Anexo original do e-mail encaminhado">
                  <span>${esc(oa.filename)}</span>
                  ${oa.sizeBytes ? `<span class="zm-pdf-size tabular">${esc(formatFileSize(oa.sizeBytes))}</span>` : ""}
                </span>`).join("") : ""}
            </div>` : ""}
        </div>

        ${c.error ? `<div class="zm-composer-error" role="alert">${esc(c.error)}</div>` : ""}

        <div class="zm-inline-editor-actions zm-composer-footer">
          <div class="zm-composer-footer-left">
            <button
              type="button"
              id="zm-composer-send-btn"
              class="sg-primary-btn sm"
              ${isBusy ? "disabled" : ""}
              onclick="window.SCONT_ZIMBRA_HUB.sendEmailFromComposer()"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
              <span>${c.sending ? "Enviando…" : "Enviar"}</span>
            </button>
            <button
              type="button"
              id="zm-composer-draft-btn"
              class="sg-secondary-btn sm"
              ${isBusy ? "disabled" : ""}
              onclick="window.SCONT_ZIMBRA_HUB.saveDraftFromComposer()"
            >
              <span>${c.savingDraft ? "Salvando rascunho…" : "Salvar rascunho"}</span>
            </button>
          </div>
          <button type="button" class="sg-ghost-link" ${isBusy ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.closeComposer()">Descartar</button>
        </div>
      </section>
    `;
  }

  function renderPendingOpsHTML() {
    const ops = Object.values(zm.pendingOps || {});
    if (!ops.length) return "";
    return `
      <div class="zm-pending-ops" role="status" aria-live="polite">
        ${ops.map((op) => `
          <div class="zm-pending-op ${op.kind === "draft" ? "is-draft" : "is-send"}">
            <span class="zm-pending-dot" aria-hidden="true"></span>
            <span>${esc(op.label || (op.kind === "draft" ? "Salvando rascunho…" : "Enviando e-mail…"))}</span>
          </div>`).join("")}
      </div>
    `;
  }

  function renderDetailHTML(msg) {
    if (zm.composer && zm.composer.mode === "new") {
      return renderComposerHTML(null);
    }
    if (!msg) {
      return `
        ${renderPendingOpsHTML()}
        <div class="zm-detail-empty">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2.5"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
          <div class="zm-empty-title">Selecione um e-mail para ler</div>
          <div class="zm-empty-sub">Escolha uma mensagem na lista ao lado, clique em Atualizar ou redija um Novo E-mail.</div>
        </div>
      `;
    }

    const id = String(msg.id);
    const badge = getAccountBadge(msg);
    const read = isMessageRead(msg);
    const stKey = String(msg.triage_status || "pending_filter").toLowerCase();
    const targetShort = formatTargetAccountChip(getTargetAccountForMsg(msg));
    const busy = zm.busyIds[id] || "";
    const lbls = getMessageLabels(id);
    const toStr = formatAddressList(msg.to_list);
    const ccStr = formatAddressList(msg.cc_list);
    const rawHtml = String(msg.body_html || "").trim();
    const bodyText = String(msg.body_text || msg.body_clean || msg.body_snippet || "").trim();
    const useHtmlFrame = Boolean(rawHtml);
    const htmlSource = rawHtml;
    const threadMessages = getThreadMessages(msg);
    const hasThread = threadMessages.length > 1;
    const summaryText = String(msg.ai_summary || "").trim();
    const suggestedReply = String(
      zm.suggestedEdits[id] !== undefined ? zm.suggestedEdits[id] : applyMilitaryGreeting(msg.ai_suggested_reply || "", msg)
    );
    const hasSuggested = Boolean(String(msg.ai_suggested_reply || "").trim() || zm.suggestedEdits[id]);
    const isSensitive = Boolean(msg.is_sensitive);
    const refsBridge = renderRefsBridgeHTML(msg);

    const actionMetaMap = {
      responder: { label: "Responder", tone: "info" },
      encaminhar: { label: "Encaminhar", tone: "warn" },
      acompanhar: { label: "Acompanhar", tone: "muted" },
      arquivar: { label: "Arquivar", tone: "ok" },
    };
    const actKey = String(msg.ai_action_type || "").trim().toLowerCase();
    const actMeta = actionMetaMap[actKey] || null;
    const prioKey = String(msg.ai_priority || "").trim().toLowerCase();
    const prioLabel = prioKey === "alta" ? "Prioridade alta" : (prioKey === "media" ? "Prioridade média" : "");

    return `
      ${renderPendingOpsHTML()}
      <div class="zm-detail-toolbar">
        <div class="zm-detail-actions-primary">
          <button type="button" class="sg-primary-btn sm" title="Responder ao remetente" onclick="window.SCONT_ZIMBRA_HUB.openComposer('${esc(id)}','reply')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
            <span>Responder</span>
          </button>
          <button type="button" class="sg-secondary-btn sm" title="Responder a todos os destinatários" onclick="window.SCONT_ZIMBRA_HUB.openComposer('${esc(id)}','reply_all')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="7 17 2 12 7 7"/><polyline points="12 17 7 12 12 7"/><path d="M22 18v-2a4 4 0 0 0-4-4H7"/></svg>
            <span>Responder a todos</span>
          </button>
          <button type="button" class="sg-secondary-btn sm" title="Encaminhar mensagem e anexos" onclick="window.SCONT_ZIMBRA_HUB.openComposer('${esc(id)}','forward')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/></svg>
            <span>Encaminhar</span>
          </button>
        </div>

        <div class="zm-detail-actions-tools">
          <button type="button" class="zm-tool-btn" title="${read ? "Marcar mensagem como não lida" : "Marcar mensagem como lida"}" onclick="window.SCONT_ZIMBRA_HUB.toggleReadState('${esc(id)}')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>
            <span>${read ? "Não lido" : "Lido"}</span>
          </button>
          ${stKey !== "done" ? `
            <button type="button" class="zm-tool-btn" title="Arquivar mensagem no Zimbra" onclick="window.SCONT_ZIMBRA_HUB.archiveOrDeleteMessage('${esc(id)}','archive')">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>
              <span>Arquivar</span>
            </button>` : `
            <button type="button" class="zm-tool-btn" title="Retornar para Caixa de Entrada" onclick="window.SCONT_ZIMBRA_HUB.updateTriageStatus('${esc(id)}','triaged')">
              <span>Mover p/ Entrada</span>
            </button>`}
          <button type="button" class="zm-tool-btn is-danger" title="Excluir mensagem (mover para Lixeira no Zimbra)" onclick="window.SCONT_ZIMBRA_HUB.archiveOrDeleteMessage('${esc(id)}','delete')">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            <span>Excluir</span>
          </button>
          <a class="zm-tool-btn zm-tool-link" href="${ZIMBRA_WEBMAIL_URL}" target="_blank" rel="noopener noreferrer" title="Abrir Webmail Zimbra FAB em nova aba">
            <span>Abrir no Zimbra</span>
            ${ic("external-link", 12)}
          </a>

          <div class="zm-popover-anchor">
            <button type="button" class="zm-tool-btn" aria-haspopup="menu" aria-expanded="${zm.labelPickerOpenFor === id ? "true" : "false"}" title="Aplicar etiquetas locais" onclick="window.SCONT_ZIMBRA_HUB.toggleLabelPicker('${esc(id)}')">
              <span>Etiquetas</span>
              ${ic("chevron-down", 12, "mo-chev")}
            </button>
            ${zm.labelPickerOpenFor === id ? `
              <div class="zm-popover-menu" role="menu">
                ${AVAILABLE_LABELS.map((l) => {
                  const has = lbls.includes(l.key);
                  return `
                    <button type="button" role="menuitem" class="${has ? "is-checked" : ""}" onclick="window.SCONT_ZIMBRA_HUB.toggleMessageLabel('${esc(id)}','${l.key}')">
                      <span class="zm-label-dot tone-${l.tone}"></span>
                      <span>${esc(l.label)}</span>
                      ${has ? `<span class="zm-check-mark">${ic("check", 13)}</span>` : ""}
                    </button>`;
                }).join("")}
              </div>` : ""}
          </div>
        </div>
      </div>

      ${(summaryText || actMeta) ? `
        <section class="zm-summary-card zm-summary-top" aria-label="Resumo de IA">
          <div class="zm-summary-card-head">
            <div class="zm-summary-title-row">
              <span class="zm-summary-badge-ico" aria-hidden="true">${ic("file-text", 13)}</span>
              <span>Resumo de IA</span>
              ${(isSensitive || msg.ai_provider_used === "local") ? `<span class="zm-local-pill">IA Local</span>` : ""}
            </div>
            <div class="zm-summary-pills">
              ${prioLabel ? `<span class="zm-ai-pill ${prioKey === "alta" ? "err" : "warn"}">${esc(prioLabel)}</span>` : ""}
              ${actMeta ? `<span class="zm-ai-pill ${esc(actMeta.tone)}">Ação sugerida: ${esc(actMeta.label)}</span>` : ""}
            </div>
          </div>
          ${summaryText ? `<div class="zm-summary">${formatPlainEmailBodyHtml(summaryText)}</div>` : ""}
        </section>` : ""}

      <section class="zm-original-section" aria-label="Mensagem original">
        <div class="zm-original-label-bar">
          <span>Mensagem original</span>
          <span class="zm-acct-badge ${badge.cls}" title="${esc(badge.title)}">${esc(badge.shortAcct || badge.label)}</span>
        </div>

        <header class="zm-detail-header">
          <div class="zm-detail-subject-row">
            <h2 class="zm-detail-subject">${esc(msg.subject || "Sem assunto")}</h2>
          </div>
          <div class="zm-detail-meta">
            <div><strong>De:</strong> ${esc(formatSenderDisplay(msg))}${msg.from_email ? ` &lt;${esc(msg.from_email)}&gt;` : ""}</div>
            ${toStr ? `<div><strong>Para:</strong> ${esc(toStr)}</div>` : ""}
            ${ccStr ? `<div><strong>Cc:</strong> ${esc(ccStr)}</div>` : ""}
            <div><strong>Data:</strong> <span class="tabular">${esc(formatFullDateTime(msg.received_at))}</span> · <strong>Conta:</strong> ${esc(badge.shortAcct || targetShort)}</div>
          </div>
          ${refsBridge ? `
            <div class="zm-refs-inline-bar" aria-label="Vínculos detectados">
              <span class="zm-refs-label">Vínculos:</span>
              ${refsBridge}
            </div>` : ""}
          ${lbls.length ? `
            <div class="zm-detail-labels">
              ${lbls.map((lk) => {
                const meta = AVAILABLE_LABELS.find((l) => l.key === lk);
                return meta ? `<span class="zm-label-chip tone-${meta.tone}">${esc(meta.label)}</span>` : "";
              }).join("")}
            </div>` : ""}
        </header>

        ${renderComposerHTML(msg)}

        ${renderAttachmentsRowHTML(msg)}

        ${hasThread
          ? renderThreadSectionHTML(msg, threadMessages)
          : `<div class="zm-body-card">
              ${useHtmlFrame
                ? `<iframe class="zm-email-iframe" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" title="Corpo do e-mail" srcdoc="${esc(buildEmailSrcDoc(htmlSource))}" onload="window.SCONT_ZIMBRA_HUB.resizeEmailFrame(this)"></iframe>`
                : formatPlainEmailBodyHtml(bodyText)}
            </div>`}
      </section>

      ${hasSuggested && (!zm.composer || zm.composer.msgId !== id) ? `
        <section class="zm-suggested-draft-card" aria-label="Rascunho sugerido">
          <div class="zm-suggested-draft-head">
            <span>Rascunho sugerido (revise antes de salvar no Zimbra)</span>
            <span class="sg-sec-meta">${esc(targetShort)}</span>
          </div>
          <textarea
            id="zm-suggested-ta-${esc(id)}"
            class="zm-inline-ta"
            rows="4"
            placeholder="Edite o rascunho antes de salvar…"
            oninput="window.SCONT_ZIMBRA_HUB.updateSuggestedDraft('${esc(id)}', this.value)"
          >${esc(suggestedReply)}</textarea>
          <div class="zm-inline-editor-actions">
            <button type="button" class="sg-primary-btn sm" ${busy === "sending" || busy === "draft" ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.sendSuggestedDraft('${esc(id)}')">
              ${busy === "sending" ? "Enviando…" : "Enviar direto"}
            </button>
            <button type="button" class="sg-secondary-btn sm" ${busy === "draft" || busy === "sending" ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.saveSuggestedDraft('${esc(id)}')">
              ${busy === "draft" ? "Salvando rascunho…" : `Salvar rascunho (${esc(targetShort)})`}
            </button>
            <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_ZIMBRA_HUB.openComposer('${esc(id)}','reply')">
              Abrir no editor completo
            </button>
            <span class="sg-composer-hint">Revise o texto: "Enviar direto" envia agora; salvar mantém apenas em Rascunhos.</span>
          </div>
        </section>` : ""}

      <footer class="zm-detail-secondary-bar" aria-label="Ações secundárias">
        <div class="zm-bridge-group">
          ${!refsBridge ? `
            <button type="button" class="zm-bridge-link" onclick="window.SCONT_ZIMBRA_HUB.openRef('','')">
              Vincular a Contrato ›
            </button>` : ""}
          <button type="button" class="zm-bridge-link" onclick="window.SCONT_ZIMBRA_HUB.createTaskFromEmail('${esc(id)}')">
            Criar tarefa ›
          </button>
        </div>
        <button
          type="button"
          class="zm-sens-btn ${isSensitive ? "is-on" : ""}"
          aria-pressed="${isSensitive ? "true" : "false"}"
          ${busy === "local_ai" ? "disabled" : ""}
          title="Reprocessar apenas via IA Local (Ollama)"
          onclick="window.SCONT_ZIMBRA_HUB.toggleSensitiveLocalAi('${esc(id)}')"
        >
          <span class="zm-sens-dot" aria-hidden="true"></span>
          <span>${busy === "local_ai" ? "Reprocessando…" : "Sensível (IA Local)"}</span>
        </button>
      </footer>
    `;
  }

  function getMobileMailboxTitle() {
    if (zm.activeLabelFilter) {
      const lm = AVAILABLE_LABELS.find((l) => l.key === zm.activeLabelFilter);
      if (lm) return lm.label;
    }
    if (zm.onlyUnread) return "Não lidos";
    if (zm.statusFilter && zm.statusFilter !== "inbox") {
      const ff = FOLDER_FILTERS.find((f) => f.key === zm.statusFilter);
      if (ff) return ff.label;
    }
    if (zm.mailboxFilter === "institucional") return "Zimbra Inst.";
    if (zm.mailboxFilter === "pessoal") return "Zimbra Pessoal";
    return "Caixas de Entrada";
  }

  function renderMobileMailboxesHomeHTML() {
    const counts = getCounts();
    const alertInfo = getSyncAlertInfo();
    const states = getVisibleSyncStates();
    const latestSync = states.map((s) => s.last_sync_at).filter(Boolean).sort().pop();
    const syncSub = !zm.agentChecked
      ? "Verificando IMAP…"
      : (!zm.agentOnline ? "Agente offline" : (latestSync ? `Atualizado ${formatRelativeTime(latestSync)}` : "IMAP pronto"));

    const hidePers = shouldHidePersonal();
    const folderCount = (stKey) => {
      return (zm.messages || []).filter((m) => {
        if (hidePers && isPersonalOnly(m)) return false;
        return String(m.triage_status || "").toLowerCase() === stKey;
      }).length;
    };
    const labelCount = (lKey) => {
      return (zm.messages || []).filter((m) => {
        if (hidePers && isPersonalOnly(m)) return false;
        const arr = zm.labelsById[String(m.id)] || [];
        return arr.includes(lKey);
      }).length;
    };

    return `
      <div class="zm-mob-mailboxes">
        <div class="sh-rem-header">
          <div>
            <h1 class="sh-rem-title">Caixas</h1>
            <div class="sh-rem-sub">${esc(syncSub)}</div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            ${isGestorUser() ? `
              <button type="button" class="sg-secondary-btn sm" title="Ocultar e-mails pessoais" onclick="window.SCONT_ZIMBRA_HUB.toggleHidePersonal()">
                ${zm.hidePersonal ? "Mostrar pessoais" : "Privacidade"}
              </button>` : ""}
            <button type="button" class="sg-secondary-btn sm" ${zm.syncBusy ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.triggerSyncNow()" aria-label="Atualizar e-mails">
              ${ic("refresh", 14)}
            </button>
          </div>
        </div>

        ${alertInfo ? `
          <div class="zm-sync-alert tone-${alertInfo.tone}" role="alert">
            <strong>${esc(alertInfo.title)}:</strong> ${esc(alertInfo.detail)}
          </div>` : ""}

        <div class="sh-rem-list zm-mailboxes-group">
          <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'all', statusFilter: 'inbox', onlyUnread: false, activeLabelFilter: '' })">
            <span class="zm-mb-ico blue">${ic("inbox", 18)}</span>
            <span class="sh-rem-row-label">Caixas de Entrada</span>
            <span class="sh-rem-row-count tabular">${counts.totalZimbra || ""}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
          <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'institucional', statusFilter: 'inbox', onlyUnread: false, activeLabelFilter: '' })">
            <span class="zm-mb-ico blue">${ic("mail", 18)}</span>
            <span class="sh-rem-row-label">Zimbra Inst. (contratos.basm)</span>
            <span class="sh-rem-row-count tabular">${counts.inst || ""}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
          ${!hidePers ? `
            <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'pessoal', statusFilter: 'inbox', onlyUnread: false, activeLabelFilter: '' })">
              <span class="zm-mb-ico blue">${ic("mail", 18)}</span>
              <span class="sh-rem-row-label">Zimbra Pessoal (dornaswod)</span>
              <span class="sh-rem-row-count tabular">${counts.pers || ""}</span>
              <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
            </button>` : ""}
          <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'all', statusFilter: 'inbox', onlyUnread: true, activeLabelFilter: '' })">
            <span class="zm-mb-ico amber">${ic("flag", 17)}</span>
            <span class="sh-rem-row-label">Não lidos</span>
            <span class="sh-rem-row-count tabular">${counts.unread || ""}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
        </div>

        <div class="sh-rem-group-title">Pastas</div>
        <div class="sh-rem-list zm-mailboxes-group">
          <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'all', statusFilter: 'draft_created', onlyUnread: false, activeLabelFilter: '' })">
            <span class="zm-mb-ico blue">${ic("edit", 17)}</span>
            <span class="sh-rem-row-label">Rascunhos</span>
            <span class="sh-rem-row-count tabular">${folderCount("draft_created") || ""}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
          <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'all', statusFilter: 'done', onlyUnread: false, activeLabelFilter: '' })">
            <span class="zm-mb-ico blue">${ic("archive", 17)}</span>
            <span class="sh-rem-row-label">Arquivados</span>
            <span class="sh-rem-row-count tabular">${folderCount("done") || ""}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
          <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'all', statusFilter: 'ignored', onlyUnread: false, activeLabelFilter: '' })">
            <span class="zm-mb-ico slate">${ic("trash", 17)}</span>
            <span class="sh-rem-row-label">Ignorados</span>
            <span class="sh-rem-row-count tabular">${folderCount("ignored") || ""}</span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
        </div>

        <div class="sh-rem-group-title">Etiquetas</div>
        <div class="sh-rem-list zm-mailboxes-group">
          ${AVAILABLE_LABELS.map((l) => `
            <button type="button" class="sh-rem-row" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ mailboxFilter: 'all', statusFilter: 'all', onlyUnread: false, activeLabelFilter: '${l.key}' })">
              <span class="zm-label-dot tone-${l.tone}" style="width:10px;height:10px;margin:0 6px;"></span>
              <span class="sh-rem-row-label">${esc(l.label)}</span>
              <span class="sh-rem-row-count tabular">${labelCount(l.key) || ""}</span>
              <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
            </button>`).join("")}
        </div>

        <button type="button" class="zm-mob-fab" aria-label="Novo E-mail" title="Redigir novo e-mail" onclick="window.SCONT_ZIMBRA_HUB.openNewComposer()">
          ${ic("edit", 20)}
        </button>
      </div>
    `;
  }

  // ---- RENDERIZACAO PRINCIPAL (WORKSPACE MASTER-DETAIL) ----

  function renderBody() {
    syncBatchBarPortal();
    const isMob = isCompactMobile();
    const items = getFilteredMessages();
    const selected = getSelectedMessage(items);
    const activeId = selected ? String(selected.id) : "";
    const mobileOpen = Boolean(zm.mobileDetailOpen && (selected || (zm.composer && zm.composer.mode === "new")));

    if (isMob && zm.mobileView === "mailboxes" && !mobileOpen) {
      return `
        <div class="sg-wrap zm-standalone-wrap is-mobile-mailboxes-home">
          <div class="sh-subtab-scroll">${renderMobileMailboxesHomeHTML()}</div>
        </div>`;
    }

    let listHtml = "";
    if (!zm.loaded && zm.loading) {
      listHtml = `<div class="zm-empty">Carregando e-mails…</div>`;
    } else if (!items.length) {
      listHtml = `
        <div class="zm-empty">
          <div class="zm-empty-title">Nenhum e-mail nesta visualização</div>
          <div class="zm-empty-sub">${zm.q ? "Tente ajustar o termo de busca ou o filtro de caixa." : "Clique em Atualizar para buscar novas mensagens."}</div>
        </div>`;
    } else {
      listHtml = items.map((m) => renderListRowHTML(m, String(m.id) === activeId)).join("");
    }

    const mobileTitle = zm.composer && zm.composer.mode === "new"
      ? "Novo E-mail"
      : (selected?.subject || "Leitura do e-mail");

    const mobL2Header = isMob ? `
      <div class="sh-rem-l2-bar zm-mob-l2-bar">
        <button type="button" class="sh-rem-back-btn" onclick="window.SCONT_ZIMBRA_HUB.backToMobileMailboxes()">
          <span aria-hidden="true">‹</span>
          <span>Caixas</span>
        </button>
        <div class="sh-rem-l2-title-wrap">
          <h1 class="sh-rem-l2-title">${esc(getMobileMailboxTitle())}</h1>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="sg-secondary-btn sm" ${zm.syncBusy ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.triggerSyncNow()" aria-label="Atualizar">${ic("refresh", 14)}</button>
          <button type="button" class="sg-primary-btn sm" onclick="window.SCONT_ZIMBRA_HUB.openNewComposer()" aria-label="Novo E-mail">${ic("edit", 14)}</button>
        </div>
      </div>` : "";

    return `
      <div class="sg-wrap zm-standalone-wrap ${mobileOpen ? "is-mobile-detail-open" : ""} ${isMob ? "is-mobile-l2-list" : ""}">
        ${isMob ? mobL2Header : renderHeaderHTML()}
        <div class="sg-workspace zm-workspace ${mobileOpen ? "is-mobile-detail-open" : ""}">
          <div class="sg-master-col">
            <div class="sg-search-wrap">
              <div class="sg-search-field">
                <svg class="sg-search-ico" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                <input
                  id="zm-search-input"
                  type="search"
                  class="sg-search-input"
                  placeholder="Buscar remetente, assunto, contrato ou PAG…"
                  value="${esc(zm.q)}"
                  oninput="window.SCONT_ZIMBRA_HUB.setQuery(this.value)"
                />
              </div>
              <div class="zm-label-filter-strip sh-chips-scroll">
                ${isMob ? `
                  <button type="button" class="zm-label-filter-pill ${!zm.onlyUnread && !zm.activeLabelFilter ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.openMobileMailbox({ onlyUnread: false, activeLabelFilter: '' })">
                    <span>Todos</span>
                  </button>
                  <button type="button" class="zm-label-filter-pill ${zm.onlyUnread ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.toggleOnlyUnread()">
                    <span>Não lidos</span>
                  </button>` : ""}
                ${AVAILABLE_LABELS.map((l) => `
                  <button type="button" class="zm-label-filter-pill ${zm.activeLabelFilter === l.key ? "active" : ""}" onclick="window.SCONT_ZIMBRA_HUB.setActiveLabelFilter('${l.key}')">
                    <span class="zm-label-dot tone-${l.tone}"></span>
                    <span>${esc(l.label)}</span>
                  </button>`).join("")}
              </div>
            </div>
            <div class="sg-mail-list zm-mail-list" id="zm-list-slot">
              ${listHtml}
            </div>
          </div>
          <aside class="sg-detail-col zm-detail-col" id="zm-detail-slot" aria-label="Leitura do e-mail">
            <div class="md-mobile-bar">
              <button type="button" class="md-back-btn" onclick="window.SCONT_ZIMBRA_HUB.closeMobileDetail()">← Voltar</button>
              <span class="md-bar-title">${esc(mobileTitle)}</span>
            </div>
            ${renderDetailHTML(selected)}
          </aside>
        </div>
      </div>
    `;
  }

  function render() {
    if (!zm.loaded && !zm.loading) loadAll(false);
    return `<div id="zimbra-hub-root">${renderBody()}</div>`;
  }

  function rerender() {
    if (host().ui?.tab === "sigadaer_hub" && window.SCONT_SIGADAER_HUB && typeof window.SCONT_SIGADAER_HUB.rerender === "function") {
      window.SCONT_SIGADAER_HUB.rerender();
    }
    if (!isCurrentTab()) {
      syncBatchBarPortal();
      return;
    }
    const root = document.getElementById("zimbra-hub-root");
    if (!root) return;
    const activeEl = document.activeElement;
    const keepId = activeEl && activeEl.id ? activeEl.id : "";
    const selStart = keepId && typeof activeEl.selectionStart === "number" ? activeEl.selectionStart : null;
    const listSlot = document.getElementById("zm-list-slot");
    const listScroll = listSlot ? listSlot.scrollTop : 0;
    const detailSlot = document.getElementById("zm-detail-slot");
    const detailScroll = detailSlot ? detailSlot.scrollTop : 0;

    root.innerHTML = renderBody();

    const nextList = document.getElementById("zm-list-slot");
    if (nextList && listScroll > 0) nextList.scrollTop = listScroll;
    const nextDetail = document.getElementById("zm-detail-slot");
    if (nextDetail && detailScroll > 0) nextDetail.scrollTop = detailScroll;
    if (keepId) {
      const el = document.getElementById(keepId);
      if (el) {
        el.focus();
        if (selStart !== null && typeof el.setSelectionRange === "function") {
          try { el.setSelectionRange(selStart, selStart); } catch (_) {}
        }
      }
    }
  }

  // ---- BARRA FLUTUANTE DE ACOES EM LOTE ----

  function ensureBatchPortal() {
    let el = document.getElementById("zm-batch-portal");
    if (!el && document.body) {
      el = document.createElement("div");
      el.id = "zm-batch-portal";
      document.body.appendChild(el);
    }
    return el;
  }

  function syncBatchBarPortal() {
    const portal = ensureBatchPortal();
    if (!portal) return;

    const selected = isCurrentTab() ? getSelectedMessages() : [];
    if (!selected.length) {
      portal.innerHTML = "";
      return;
    }

    const count = selected.length;
    portal.innerHTML = `
      <div class="zm-batch-bar" role="region" aria-label="Ações em lote de e-mail">
        <div class="zm-batch-count">
          <span class="zm-batch-badge tabular">${count}</span>
          <span>${count === 1 ? "selecionado" : "selecionados"}</span>
        </div>
        <div class="zm-batch-actions">
          <button type="button" class="sg-secondary-btn sm" onclick="window.SCONT_ZIMBRA_HUB.batchMarkRead(true)">
            Marcar lidos
          </button>
          <button type="button" class="sg-primary-btn sm" ${zm.batchBusy ? "disabled" : ""} onclick="window.SCONT_ZIMBRA_HUB.batchArchive()">
            ${zm.batchBusy ? "Arquivando…" : "Arquivar"}
          </button>
          <button type="button" class="zm-batch-clear" aria-label="Limpar seleção" onclick="window.SCONT_ZIMBRA_HUB.clearSelection()">×</button>
        </div>
      </div>
    `;
  }

  // ---- INICIALIZACAO E API PUBLICA ----

  function init() {
    ensureTabMounted();
    subscribeRealtime();
    return loadAll(false);
  }

  function teardown() {
    mailSession++;
    zm.loading = false; zm.syncStates = []; zm.suggestedEdits = {};
    zm.entityLinks = []; zm.entityLinksAvailable = true;
    zm.channel?.stopWatch?.();
    zm.messages = []; zm.loaded = false; zm.composer = null; zm.selectedId = "";
    zm.pendingOps = {}; zm.threadOpen = {};
    if (zm.channel && sb()) {
      try { sb().removeChannel(zm.channel); } catch (_) {}
      zm.channel = null;
    }
    if (zm.reloadTimer) {
      clearTimeout(zm.reloadTimer);
      zm.reloadTimer = null;
    }
    Object.values(zm.jobPollTimers).forEach((t) => clearTimeout(t));
    zm.jobPollTimers = {};
    zm.pendingJobs = {};
    zm.selectedIds = {};
    const portal = document.getElementById("zm-batch-portal");
    if (portal) portal.innerHTML = "";
    closeContextMenu(false);
    const ctxPortal = document.getElementById("zm-context-portal");
    if (ctxPortal) ctxPortal.innerHTML = "";
  }

  function toggleInlineAttachment(msgId, index) {
    const id = String(msgId || "");
    const idx = Number(index);
    if (zm.inlineAttachment && zm.inlineAttachment.msgId === id && zm.inlineAttachment.index === idx) {
      zm.inlineAttachment = null;
    } else {
      zm.inlineAttachment = { msgId: id, index: idx };
    }
    rerender();
  }

  function updateSuggestedDraft(msgId, val) {
    zm.suggestedEdits[String(msgId)] = String(val || "");
  }

  function onThreadToggle(msgId, open) {
    const id = String(msgId || "");
    if (!id) return;
    zm.threadOpen[id] = Boolean(open);
  }

  function saveSuggestedDraft(msgId) {
    const id = String(msgId || "");
    const msg = zm.messages.find((m) => String(m.id) === id);
    const txt = zm.suggestedEdits[id] !== undefined ? zm.suggestedEdits[id] : (msg?.ai_suggested_reply || "");
    return createDraft(id, { overrideText: txt });
  }

  function getMessageById(msgId) {
    const id = String(msgId || "");
    return zm.messages.find((m) => String(m.id) === id) || null;
  }

  function getUnifiedMessages(opts = {}) {
    const origin = String(opts.origin || "all");
    const qNorm = norm(opts.query || "");
    const hidePers = shouldHidePersonal();
    if (origin === "zimbra_pessoal" && hidePers) return [];
    const list = (zm.messages || []).filter((m) => {
      const st = String(m.triage_status || "").toLowerCase();
      if (st === "done" || st === "ignored") return false;
      if (hidePers && isPersonalOnly(m)) return false;
      const mbs = getMailboxes(m);
      if (origin === "zimbra_inst" && !mbs.includes("institucional")) return false;
      if (origin === "zimbra_pessoal" && !mbs.includes("pessoal")) return false;
      if (qNorm) {
        const hay = norm([
          m.subject,
          m.from_name,
          m.from_email,
          m.ai_summary,
          m.body_snippet,
          ...(m.detected_refs?.contratos || []),
          ...(m.detected_refs?.pags || []),
        ].join(" "));
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });
    return list.slice().sort((a, b) => String(b.received_at || "").localeCompare(String(a.received_at || "")));
  }

  window.SCONT_ZIMBRA_HUB = {
    init,
    teardown,
    ensureTabMounted,
    loadAll,
    render,
    rerender,
    renderDetailHTML,
    getCounts,
    getSyncAlertInfo,
    openUnread,
    getFilteredMessages,
    getUnifiedMessages,
    getMessageById,
    getAccountBadge,
    isMessageRead,
    formatSenderDisplay,
    formatRelativeTime,
    selectMessage,
    closeMobileDetail,
    openMobileMailbox(opts = {}) {
      if (opts.mailboxFilter !== undefined) zm.mailboxFilter = opts.mailboxFilter;
      if (opts.statusFilter !== undefined) zm.statusFilter = opts.statusFilter;
      if (opts.onlyUnread !== undefined) zm.onlyUnread = Boolean(opts.onlyUnread);
      if (opts.activeLabelFilter !== undefined) zm.activeLabelFilter = opts.activeLabelFilter;
      zm.mobileView = "list";
      zm.mobileDetailOpen = false;
      rerender();
    },
    backToMobileMailboxes() {
      zm.mobileDetailOpen = false;
      zm.mobileView = "mailboxes";
      zm.composer = null;
      rerender();
    },
    toggleReadState,
    openContextMenu,
    closeContextMenu,
    toggleLabelPicker,
    toggleMoveMenu,
    closePopovers,
    hasOpenPopover: () => Boolean(zm.labelPickerOpenFor || zm.moveMenuOpenFor),
    onTabLeave() {
      closeContextMenu(false);
      zm.labelPickerOpenFor = "";
      zm.moveMenuOpenFor = "";
      syncBatchBarPortal();
    },
    toggleMessageLabel,
    setMailboxFilter,
    setStatusFilter,
    toggleOnlyUnread,
    setActiveLabelFilter,
    toggleHidePersonal,
    setQuery,
    openNewComposer,
    openComposer,
    updateComposerField,
    commitComposerChip,
    onComposerChipKeydown,
    onComposerChipInput,
    focusComposerChipField,
    blurComposerChipField,
    clearComposerSuggestions,
    removeComposerChip,
    pickContactSuggestion,
    handleComposerFileSelect,
    removeComposerAttachment,
    refineComposerWithAi,
    sendEmailFromComposer,
    closeComposer,
    saveDraftFromComposer,
    archiveOrDeleteMessage,
    createDraft,
    updateTriageStatus,
    toggleSensitiveLocalAi,
    toggleSelect,
    clearSelection,
    batchArchive,
    batchMarkRead,
    triggerSyncNow,
    openRef,
    createTaskFromEmail,
    openAttachmentInPagPdf,
    toggleInlineAttachment,
    updateSuggestedDraft,
    saveSuggestedDraft,
    sendSuggestedDraft,
    onThreadToggle,
    formatSnippet: text => mailInline(text, false),
    resizeEmailFrame,
    sanitizeAiEmailText,
    extractAiTextPayload,
    extractMilitaryAddressee,
    applyMilitaryGreeting,
    getThreadMessages,
    syncBatchBarPortal,
    diagnoseSyncError,
    getHubContactSuggestions,
    assembleComposerPayload,
    _getState: () => zm,
    resetToHome() {
      zm.mobileDetailOpen = false;
      zm.mobileView = "mailboxes";
      zm.composer = null;
      zm.selectedIds = {};
      syncBatchBarPortal();
      rerender();
    },
    _patchState(patch) {
      Object.assign(zm, patch || {});
      zm.loaded = true;
    },
  };
})();
