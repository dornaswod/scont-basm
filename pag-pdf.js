/* ============================================================================
   PAG · PDF — Processador 100% Client-Side integrado nativamente ao Hub SCONT
   Dividir e Comprimir (CJU/SIGADAER 10 MB · SILOMS 15 MB), Juntar PDFs e
   PDF para Markdown (com fatiamento para janela do Gemini).
   ============================================================================ */
(function () {
  "use strict";

  const CDN = {
    pdfLib: "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",
    pdfJs: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
    jsZip: "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
  };

  const COMPRESSION_PROFILES = {
    nenhuma: { dpi: 0, quality: 1, gray: false, label: "Sem compressão (otimização estrutural)" },
    leve:    { dpi: 130, quality: 0.78, gray: false, label: "Leve · Cor (~130 DPI)" },
    media:   { dpi: 115, quality: 0.68, gray: false, label: "Média · Cor (~115 DPI)" },
    alta:    { dpi: 115, quality: 0.62, gray: true,  label: "Alta · Cinza (~115 DPI · Recomendado)" },
    maxima:  { dpi: 95,  quality: 0.52, gray: true,  label: "Máxima · Cinza (~95 DPI · Menor tamanho)" },
  };

  const PRESET_LIMITS_MB = {
    CJU: 10,
    SILOMS: 15,
    UNICO: 0,
  };

  const state = {
    mode: "dividir", // 'dividir' | 'juntar' | 'markdown'
    mobileLevel: "home", // 'home' (Nível 1 Apple Lembretes) | 'tool' (Nível 2)
    busy: false,
    cancelRequested: false,
    libsPromise: null,
    mounted: false,
    pagHint: "",

    // Dividir e Comprimir
    splitFile: null,
    splitPages: null,
    splitBaseName: "",
    splitPreset: "CJU",
    splitZip: true,
    splitCompression: "alta",
    splitNumbering: true,
    splitStartPage: 1,
    splitPrefix: "fl. ",
    splitProgress: { visible: false, pct: 0, eta: "" },
    splitStatus: { text: "", tone: "" },

    // Juntar PDFs
    mergeItems: [], // { id, file, pages }
    mergeNextId: 1,
    mergeOutName: "",
    mergeNumbering: false,
    mergeStartPage: 1,
    mergePrefix: "fl. ",
    mergeProgress: { visible: false, pct: 0, eta: "" },
    mergeStatus: { text: "", tone: "" },

    // PDF para Markdown
    mdFiles: [], // { id, file, kind: 'pdf'|'md', pages }
    mdNextId: 1,
    mdGeminiSplit: true,
    mdMaxChars: 180000,
    mdIncludePageMarkers: true,
    mdOutBase: "",
    mdParts: [], // [{ name, content }]
    mdActivePartIdx: 0,
    mdProgress: { visible: false, pct: 0, eta: "" },
    mdStatus: { text: "", tone: "" },
  };

  function esc(v) {
    return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function ic(name, size = 16) {
    return window.SCONT_ICONS ? window.SCONT_ICONS.icon(name, { size }) : "";
  }
  function isMobileViewport() {
    return typeof window !== "undefined" && window.innerWidth < 1024;
  }

  function notify(msgOrOpts) {
    if (window.SCONT_TOAST && typeof window.SCONT_TOAST.push === "function") {
      window.SCONT_TOAST.push(msgOrOpts);
    } else if (typeof window.showToast === "function") {
      window.showToast(msgOrOpts);
    }
  }

  function formatMB(bytes) {
    return (Number(bytes || 0) / (1024 * 1024)).toFixed(2).replace(".", ",") + " MB";
  }

  function stripExt(name) {
    return String(name || "").replace(/\.(pdf|md|markdown)$/i, "").trim();
  }

  function sanitizeWinAnsi(str) {
    return String(str || "").replace(/[^\x20-\x7E\xA0-\xFF]/g, "");
  }

  function loadScriptOnce(src, checkFn) {
    if (checkFn()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const existing = Array.from(document.scripts).find((s) => s.src === src);
      if (existing) {
        if (checkFn()) return resolve();
        existing.addEventListener("load", () => resolve(), { once: true });
        existing.addEventListener("error", () => reject(new Error(`Falha ao carregar ${src}`)), { once: true });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Falha ao carregar ${src}`));
      document.head.appendChild(s);
    });
  }

  async function ensureLibs() {
    if (state.libsPromise) return state.libsPromise;
    state.libsPromise = (async () => {
      await Promise.all([
        loadScriptOnce(CDN.pdfLib, () => Boolean(window.PDFLib)),
        loadScriptOnce(CDN.pdfJs, () => Boolean(window.pdfjsLib)),
        loadScriptOnce(CDN.jsZip, () => Boolean(window.JSZip)),
      ]);
      if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN.pdfWorker;
      }
    })().catch((err) => {
      state.libsPromise = null;
      throw err;
    });
    return state.libsPromise;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1200);
  }

  function drawPageNumber(page, font, textNum) {
    const clean = sanitizeWinAnsi(textNum);
    if (!clean) return;
    const { width } = page.getSize();
    const fontSize = 10;
    const textW = font.widthOfTextAtSize(clean, fontSize);
    const padX = 6;
    const padY = 3;
    const boxW = textW + padX * 2;
    const boxH = fontSize + padY * 2;
    const x = Math.max(12, width - boxW - 18);
    const y = 16;
    page.drawRectangle({
      x,
      y,
      width: boxW,
      height: boxH,
      color: window.PDFLib.rgb(1, 1, 1),
      opacity: 0.92,
    });
    page.drawText(clean, {
      x: x + padX,
      y: y + padY + 1,
      size: fontSize,
      font,
      color: window.PDFLib.rgb(0.08, 0.14, 0.24),
    });
  }

  async function quickPageCount(file) {
    try {
      await ensureLibs();
      const buf = await file.arrayBuffer();
      const doc = await window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
      return doc.getPageCount();
    } catch {
      return null;
    }
  }

  function checkCancelled() {
    if (state.cancelRequested) {
      const e = new Error("CANCELLED");
      e.isCancel = true;
      throw e;
    }
  }

  async function renderCompressedPageJpeg(pdfJsDoc, pageNum, profile, canvas, ctx) {
    const page = await pdfJsDoc.getPage(pageNum);
    const scale = Math.max(0.8, profile.dpi / 72);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    if (profile.gray) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
        d[i] = d[i + 1] = d[i + 2] = lum;
      }
      ctx.putImageData(img, 0, 0);
    }

    const origVp = page.getViewport({ scale: 1 });
    const dataUrl = canvas.toDataURL("image/jpeg", profile.quality);
    const base64 = dataUrl.split(",")[1];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { jpgBytes: bytes, widthPt: origVp.width, heightPt: origVp.height };
  }

  async function buildVolumeBytes(items, srcPdfDoc, cfgNum) {
    const outDoc = await window.PDFLib.PDFDocument.create();
    const font = cfgNum.enabled ? await outDoc.embedFont(window.PDFLib.StandardFonts.Helvetica) : null;

    for (const item of items) {
      let page;
      if (item.mode === "jpeg") {
        const img = await outDoc.embedJpg(item.jpgBytes);
        page = outDoc.addPage([item.widthPt, item.heightPt]);
        page.drawImage(img, { x: 0, y: 0, width: item.widthPt, height: item.heightPt });
      } else {
        const [copied] = await outDoc.copyPages(srcPdfDoc, [item.pageIndex]);
        page = outDoc.addPage(copied);
      }
      if (cfgNum.enabled && font) {
        const num = cfgNum.startPage + item.pageIndex;
        drawPageNumber(page, font, `${cfgNum.prefix}${num}`);
      }
    }
    return outDoc.save({ useObjectStreams: true });
  }

  /* ==========================================================================
     AÇÃO 1: DIVIDIR E COMPRIMIR
     ========================================================================== */
  async function runSplitAndCompress() {
    if (state.busy) return;
    if (!state.splitFile) {
      notify({ title: "Selecione um arquivo PDF primeiro", level: "warn" });
      return;
    }

    state.busy = true;
    state.cancelRequested = false;
    state.splitStatus = { text: "Carregando motor PDF local…", tone: "info" };
    state.splitProgress = { visible: true, pct: 3, eta: "Preparando…" };
    render();

    try {
      await ensureLibs();
      const rawBuf = await state.splitFile.arrayBuffer();
      const srcDoc = await window.PDFLib.PDFDocument.load(rawBuf, { ignoreEncryption: true });
      const totalPages = srcDoc.getPageCount();
      state.splitPages = totalPages;

      const profile = COMPRESSION_PROFILES[state.splitCompression] || COMPRESSION_PROFILES.alta;
      const limitMB = PRESET_LIMITS_MB[state.splitPreset] || 0;
      const limitBytes = limitMB > 0 ? Math.floor(limitMB * 1024 * 1024 * 0.96) : 0;
      const cfgNum = {
        enabled: Boolean(state.splitNumbering),
        startPage: Math.max(1, parseInt(state.splitStartPage, 10) || 1),
        prefix: state.splitPrefix || "",
      };
      const baseOut = (state.splitBaseName || stripExt(state.splitFile.name) || "PAG").trim();

      let pdfJsDoc = null;
      let canvas = null;
      let ctx = null;
      if (profile.dpi > 0) {
        pdfJsDoc = await window.pdfjsLib.getDocument({ data: rawBuf.slice(0) }).promise;
        canvas = document.createElement("canvas");
        ctx = canvas.getContext("2d", { willReadFrequently: true });
      }

      const prepared = [];
      const startedAt = Date.now();
      for (let i = 0; i < totalPages; i++) {
        checkCancelled();
        if (profile.dpi > 0 && pdfJsDoc) {
          const jpg = await renderCompressedPageJpeg(pdfJsDoc, i + 1, profile, canvas, ctx);
          prepared.push({ mode: "jpeg", pageIndex: i, ...jpg, approxBytes: jpg.jpgBytes.length + 1400 });
        } else {
          prepared.push({ mode: "copy", pageIndex: i, approxBytes: Math.ceil(rawBuf.byteLength / Math.max(1, totalPages)) });
        }
        const pct = Math.min(72, Math.round(((i + 1) / totalPages) * 70) + 4);
        const elapsed = Date.now() - startedAt;
        const perPage = elapsed / (i + 1);
        const remSec = Math.max(1, Math.round(((totalPages - i - 1) * perPage) / 1000));
        state.splitProgress = { visible: true, pct, eta: `Página ${i + 1} de ${totalPages} · ~${remSec}s` };
        updateProgressDOM("split");
      }

      // Monta volumes respeitando o limite do preset (10 MB CJU/SIGADAER ou 15 MB SILOMS)
      const volumes = [];
      if (limitBytes <= 0) {
        state.splitProgress = { visible: true, pct: 86, eta: "Finalizando PDF único…" };
        updateProgressDOM("split");
        const bytes = await buildVolumeBytes(prepared, srcDoc, cfgNum);
        volumes.push({ name: `${baseOut}.pdf`, bytes });
      } else {
        let bucket = [];
        let approxSum = 0;
        let partNum = 1;

        for (let i = 0; i < prepared.length; i++) {
          checkCancelled();
          const item = prepared[i];
          const wouldExceedApprox = bucket.length > 0 && (approxSum + item.approxBytes) > limitBytes;
          if (wouldExceedApprox) {
            const candidateBytes = await buildVolumeBytes([...bucket, item], srcDoc, cfgNum);
            if (candidateBytes.length <= limitBytes) {
              bucket.push(item);
              approxSum = candidateBytes.length;
            } else {
              const volBytes = await buildVolumeBytes(bucket, srcDoc, cfgNum);
              volumes.push({ name: `${baseOut} Parte ${partNum}.pdf`, bytes: volBytes });
              partNum++;
              bucket = [item];
              approxSum = item.approxBytes;
            }
          } else {
            bucket.push(item);
            approxSum += item.approxBytes;
          }
          const pct = Math.min(96, 74 + Math.round(((i + 1) / prepared.length) * 20));
          state.splitProgress = { visible: true, pct, eta: `Empacotando volume ${partNum}…` };
          updateProgressDOM("split");
        }

        if (bucket.length) {
          const volBytes = await buildVolumeBytes(bucket, srcDoc, cfgNum);
          if (volBytes.length > limitBytes && bucket.length > 1) {
            // Split fallback ao meio para garantir respeito estrito ao teto
            const mid = Math.ceil(bucket.length / 2);
            const b1 = await buildVolumeBytes(bucket.slice(0, mid), srcDoc, cfgNum);
            const b2 = await buildVolumeBytes(bucket.slice(mid), srcDoc, cfgNum);
            volumes.push({ name: `${baseOut} Parte ${partNum}.pdf`, bytes: b1 });
            volumes.push({ name: `${baseOut} Parte ${partNum + 1}.pdf`, bytes: b2 });
          } else {
            const name = volumes.length === 0 ? `${baseOut}.pdf` : `${baseOut} Parte ${partNum}.pdf`;
            volumes.push({ name, bytes: volBytes });
          }
        }
      }

      state.splitProgress = { visible: true, pct: 99, eta: "Gerando download…" };
      updateProgressDOM("split");

      if (volumes.length > 1 && state.splitZip) {
        const zip = new window.JSZip();
        volumes.forEach((v) => zip.file(v.name, v.bytes));
        const zipBlob = await zip.generateAsync({ type: "blob" });
        triggerDownload(zipBlob, `${baseOut}.zip`);
      } else {
        volumes.forEach((v) => {
          triggerDownload(new Blob([v.bytes], { type: "application/pdf" }), v.name);
        });
      }

      const totalOutBytes = volumes.reduce((acc, v) => acc + v.bytes.length, 0);
      state.splitProgress = { visible: false, pct: 100, eta: "" };
      state.splitStatus = {
        text: `Concluído: ${volumes.length} ${volumes.length === 1 ? "arquivo gerado" : "volumes gerados"} (${formatMB(totalOutBytes)} total).`,
        tone: "ok",
      };
      notify({
        title: "PDF processado com sucesso",
        detail: `${volumes.length} ${volumes.length === 1 ? "arquivo" : "volumes"} · ${formatMB(totalOutBytes)}`,
        level: "ok",
      });
    } catch (err) {
      state.splitProgress = { visible: false, pct: 0, eta: "" };
      if (err && err.isCancel) {
        state.splitStatus = { text: "Processamento cancelado.", tone: "warn" };
      } else {
        console.error("[pag-pdf split]", err);
        state.splitStatus = { text: `Erro ao processar PDF: ${err.message || err}`, tone: "error" };
        notify({ title: "Falha ao processar PDF", detail: String(err.message || err), level: "error" });
      }
    } finally {
      state.busy = false;
      state.cancelRequested = false;
      render();
    }
  }

  /* ==========================================================================
     AÇÃO 2: JUNTAR PDFs
     ========================================================================== */
  async function runMergePdfs(sendToSplit = false) {
    if (state.busy) return;
    if (state.mergeItems.length < 2) {
      notify({ title: "Adicione pelo menos 2 PDFs para juntar", level: "warn" });
      return;
    }

    state.busy = true;
    state.cancelRequested = false;
    state.mergeProgress = { visible: true, pct: 5, eta: "Carregando motor PDF…" };
    state.mergeStatus = { text: "", tone: "" };
    render();

    try {
      await ensureLibs();
      const outDoc = await window.PDFLib.PDFDocument.create();
      const font = state.mergeNumbering ? await outDoc.embedFont(window.PDFLib.StandardFonts.Helvetica) : null;
      const startPage = Math.max(1, parseInt(state.mergeStartPage, 10) || 1);
      const prefix = state.mergePrefix || "";
      let globalPageIdx = 0;

      for (let i = 0; i < state.mergeItems.length; i++) {
        checkCancelled();
        const it = state.mergeItems[i];
        const buf = await it.file.arrayBuffer();
        const doc = await window.PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
        const pages = await outDoc.copyPages(doc, doc.getPageIndices());
        pages.forEach((p) => {
          const added = outDoc.addPage(p);
          if (state.mergeNumbering && font) {
            drawPageNumber(added, font, `${prefix}${startPage + globalPageIdx}`);
          }
          globalPageIdx++;
        });
        state.mergeProgress = {
          visible: true,
          pct: Math.round(((i + 1) / state.mergeItems.length) * 90),
          eta: `Unindo ${i + 1} de ${state.mergeItems.length}…`,
        };
        updateProgressDOM("merge");
      }

      const outBytes = await outDoc.save({ useObjectStreams: true });
      const outName = (state.mergeOutName || `${stripExt(state.mergeItems[0].file.name)}_Unificado`).trim();
      const finalFileName = outName.toLowerCase().endsWith(".pdf") ? outName : `${outName}.pdf`;
      const blob = new Blob([outBytes], { type: "application/pdf" });

      state.mergeProgress = { visible: false, pct: 100, eta: "" };

      if (sendToSplit) {
        const mergedFile = new File([blob], finalFileName, { type: "application/pdf" });
        state.splitFile = mergedFile;
        state.splitPages = globalPageIdx;
        state.splitBaseName = stripExt(finalFileName);
        state.splitStatus = { text: `PDF unificado carregado (${globalPageIdx} páginas · ${formatMB(outBytes.length)}).`, tone: "ok" };
        state.mode = "dividir";
        notify({ title: "PDFs unidos e enviados para Dividir / Comprimir", detail: `${globalPageIdx} páginas`, level: "ok" });
      } else {
        triggerDownload(blob, finalFileName);
        state.mergeStatus = {
          text: `Arquivo unificado pronto: ${finalFileName} (${globalPageIdx} páginas · ${formatMB(outBytes.length)}).`,
          tone: "ok",
        };
        notify({ title: "PDF unificado baixado", detail: `${globalPageIdx} páginas · ${formatMB(outBytes.length)}`, level: "ok" });
      }
    } catch (err) {
      state.mergeProgress = { visible: false, pct: 0, eta: "" };
      if (err && err.isCancel) {
        state.mergeStatus = { text: "Junção cancelada.", tone: "warn" };
      } else {
        console.error("[pag-pdf merge]", err);
        state.mergeStatus = { text: `Erro ao unir PDFs: ${err.message || err}`, tone: "error" };
        notify({ title: "Falha ao unir PDFs", detail: String(err.message || err), level: "error" });
      }
    } finally {
      state.busy = false;
      state.cancelRequested = false;
      render();
    }
  }

  /* ==========================================================================
     AÇÃO 3: PDF PARA MARKDOWN
     ========================================================================== */
  function extractStructuredPageMarkdown(textContent) {
    const items = (textContent?.items || []).filter((it) => it && typeof it.str === "string" && it.str.trim());
    if (!items.length) return "";

    const lines = [];
    let currentLine = null;
    const sorted = [...items].sort((a, b) => {
      const ay = a.transform?.[5] ?? 0;
      const by = b.transform?.[5] ?? 0;
      if (Math.abs(ay - by) > 3.5) return by - ay;
      return (a.transform?.[4] ?? 0) - (b.transform?.[4] ?? 0);
    });

    for (const it of sorted) {
      const y = it.transform?.[5] ?? 0;
      const h = Math.abs(it.height || it.transform?.[0] || 10);
      if (!currentLine || Math.abs(currentLine.y - y) > Math.max(4, h * 0.45)) {
        currentLine = { y, maxH: h, parts: [it.str] };
        lines.push(currentLine);
      } else {
        currentLine.maxH = Math.max(currentLine.maxH, h);
        currentLine.parts.push(it.str);
      }
    }

    const avgH = lines.reduce((acc, l) => acc + l.maxH, 0) / Math.max(1, lines.length);
    return lines
      .map((l) => {
        const text = l.parts.join(" ").replace(/\s+/g, " ").trim();
        if (!text) return "";
        if (l.maxH >= avgH * 1.32 && text.length <= 120) return `## ${text}`;
        if (l.maxH >= avgH * 1.15 && text.length <= 100 && text === text.toUpperCase() && /[A-ZÀ-Ú]/.test(text)) {
          return `### ${text}`;
        }
        return text;
      })
      .filter(Boolean)
      .join("\n");
  }

  function splitMarkdownByWindow(fullText, baseName, maxChars) {
    if (!state.mdGeminiSplit || fullText.length <= maxChars) {
      return [{ name: `${baseName}.md`, content: fullText }];
    }
    const paragraphs = fullText.split(/\n{2,}/);
    const parts = [];
    let acc = "";
    let idx = 1;
    for (const para of paragraphs) {
      if (acc.length + para.length + 2 > maxChars && acc.length > 0) {
        parts.push({ name: `${baseName}_Parte_${idx}.md`, content: acc.trim() });
        idx++;
        acc = para;
      } else {
        acc += (acc ? "\n\n" : "") + para;
      }
    }
    if (acc.trim()) {
      parts.push({ name: `${baseName}_Parte_${idx}.md`, content: acc.trim() });
    }
    return parts;
  }

  async function runPdfToMarkdown() {
    if (state.busy) return;
    if (!state.mdFiles.length) {
      notify({ title: "Adicione pelo menos um arquivo PDF ou Markdown", level: "warn" });
      return;
    }

    state.busy = true;
    state.cancelRequested = false;
    state.mdProgress = { visible: true, pct: 5, eta: "Preparando extração…" };
    state.mdStatus = { text: "", tone: "" };
    state.mdParts = [];
    render();

    try {
      await ensureLibs();
      const blocks = [];

      for (let fIdx = 0; fIdx < state.mdFiles.length; fIdx++) {
        checkCancelled();
        const entry = state.mdFiles[fIdx];
        if (entry.kind === "md") {
          const txt = await entry.file.text();
          blocks.push(`# ${stripExt(entry.file.name)}\n\n${txt.trim()}`);
        } else {
          const buf = await entry.file.arrayBuffer();
          const pdfDoc = await window.pdfjsLib.getDocument({ data: buf }).promise;
          const total = pdfDoc.numPages;
          const pageChunks = [`# ${stripExt(entry.file.name)}`];
          for (let p = 1; p <= total; p++) {
            checkCancelled();
            const page = await pdfDoc.getPage(p);
            const tc = await page.getTextContent();
            const mdPage = extractStructuredPageMarkdown(tc);
            if (mdPage) {
              pageChunks.push(state.mdIncludePageMarkers ? `<!-- Página ${p} -->\n${mdPage}` : mdPage);
            }
            const pct = Math.min(95, Math.round(((fIdx + p / total) / state.mdFiles.length) * 90) + 5);
            state.mdProgress = { visible: true, pct, eta: `${entry.file.name} · pág. ${p}/${total}` };
            updateProgressDOM("md");
          }
          blocks.push(pageChunks.join("\n\n"));
        }
      }

      const combined = blocks.join("\n\n---\n\n");
      const baseName = (state.mdOutBase || stripExt(state.mdFiles[0].file.name) || "Documento_PAG").trim();
      state.mdParts = splitMarkdownByWindow(combined, baseName, state.mdMaxChars);
      state.mdActivePartIdx = 0;
      state.mdProgress = { visible: false, pct: 100, eta: "" };
      state.mdStatus = {
        text: `Extraído com sucesso: ${state.mdParts.length} ${state.mdParts.length === 1 ? "bloco Markdown" : "partes otimizadas"} (${combined.length.toLocaleString("pt-BR")} caracteres).`,
        tone: "ok",
      };
      notify({
        title: "Markdown gerado localmente",
        detail: `${state.mdParts.length} ${state.mdParts.length === 1 ? "arquivo" : "partes"}`,
        level: "ok",
      });
    } catch (err) {
      state.mdProgress = { visible: false, pct: 0, eta: "" };
      if (err && err.isCancel) {
        state.mdStatus = { text: "Conversão cancelada.", tone: "warn" };
      } else {
        console.error("[pag-pdf md]", err);
        state.mdStatus = { text: `Erro ao converter para Markdown: ${err.message || err}`, tone: "error" };
        notify({ title: "Falha na conversão para Markdown", detail: String(err.message || err), level: "error" });
      }
    } finally {
      state.busy = false;
      state.cancelRequested = false;
      render();
    }
  }

  function updateProgressDOM(kind) {
    const p = kind === "split" ? state.splitProgress : kind === "merge" ? state.mergeProgress : state.mdProgress;
    const bar = document.getElementById(`pag-prog-bar-${kind}`);
    const pct = document.getElementById(`pag-prog-pct-${kind}`);
    const eta = document.getElementById(`pag-prog-eta-${kind}`);
    if (bar) bar.style.width = `${p.pct}%`;
    if (pct) pct.textContent = `${p.pct}%`;
    if (eta) eta.textContent = p.eta;
  }

  /* ==========================================================================
     HANDLERS DE ARQUIVOS
     ========================================================================== */
  async function setSplitFile(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      notify({ title: "Selecione um arquivo no formato PDF", level: "warn" });
      return;
    }
    state.splitFile = file;
    state.splitPages = null;
    if (!state.splitBaseName || state.splitBaseName === state.pagHint) {
      state.splitBaseName = state.pagHint ? `PAG_${state.pagHint.replace(/[^\w.-]/g, "")}` : stripExt(file.name);
    }
    state.splitStatus = { text: "", tone: "" };
    render();
    const pages = await quickPageCount(file);
    if (state.splitFile === file) {
      state.splitPages = pages;
      render();
    }
  }

  async function addMergeFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (!files.length) return;
    const added = files.map((file) => ({ id: state.mergeNextId++, file, pages: null }));
    state.mergeItems.push(...added);
    if (!state.mergeOutName && state.mergeItems.length) {
      state.mergeOutName = state.pagHint
        ? `PAG_${state.pagHint.replace(/[^\w.-]/g, "")}_Unificado`
        : `${stripExt(state.mergeItems[0].file.name)}_Unificado`;
    }
    render();
    for (const item of added) {
      item.pages = await quickPageCount(item.file);
      render();
    }
  }

  async function addMdFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => /\.(pdf|md|markdown)$/i.test(f.name) || f.type === "application/pdf");
    if (!files.length) return;
    const added = files.map((file) => ({
      id: state.mdNextId++,
      file,
      kind: /\.(md|markdown)$/i.test(file.name) ? "md" : "pdf",
      pages: null,
    }));
    state.mdFiles.push(...added);
    if (!state.mdOutBase && state.mdFiles.length) {
      state.mdOutBase = stripExt(state.mdFiles[0].file.name);
    }
    render();
    for (const item of added) {
      if (item.kind === "pdf") {
        item.pages = await quickPageCount(item.file);
        render();
      }
    }
  }

  /* ==========================================================================
     RENDERIZAÇÃO NATIVA (DESIGN TOKENS SCONT)
     ========================================================================== */
  function renderProgressHTML(kind, prog) {
    if (!prog.visible) return "";
    return `
      <div class="pag-progress-box">
        <div class="pag-progress-head">
          <span id="pag-prog-pct-${kind}" class="tabular" style="font-weight:600;color:var(--accent);">${prog.pct}%</span>
          <span id="pag-prog-eta-${kind}">${esc(prog.eta)}</span>
        </div>
        <div class="pag-progress-track">
          <div id="pag-prog-bar-${kind}" class="pag-progress-bar" style="width:${prog.pct}%;"></div>
        </div>
        <button type="button" class="btn-sm" style="margin-top:8px;color:var(--red);" onclick="window.SCONT_PAG_PDF.cancel()">Cancelar</button>
      </div>
    `;
  }

  function renderStatusHTML(st) {
    if (!st || !st.text) return "";
    const color = st.tone === "ok" ? "var(--green)" : st.tone === "error" ? "var(--red)" : st.tone === "warn" ? "var(--amber)" : "var(--text-meta)";
    return `<div class="pag-status-msg" style="color:${color};">${esc(st.text)}</div>`;
  }

  function renderSplitPanel() {
    const f = state.splitFile;
    const previewNum = `${state.splitPrefix}${Math.max(1, parseInt(state.splitStartPage, 10) || 1)}`;
    return `
      <div class="glass-card pag-card">
        <div class="pag-card-head">
          <div>
            <h2 class="pag-card-title">Dividir e Comprimir PDF</h2>
            <p class="pag-card-sub">Processamento 100% local no navegador — nenhum arquivo sai do seu computador.</p>
          </div>
        </div>

        <input type="file" id="pag-split-file" accept="application/pdf" style="display:none;" onchange="window.SCONT_PAG_PDF.onSplitFile(this.files[0]); this.value='';" />
        <div class="pag-dropzone ${f ? "has-file" : ""}" data-pag-drop="split" onclick="document.getElementById('pag-split-file').click()">
          <div class="pag-drop-ico" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          </div>
          ${f ? `
            <div class="pag-drop-title">${esc(f.name)}</div>
            <div class="pag-drop-meta">${esc(formatMB(f.size))}${state.splitPages != null ? ` · ${state.splitPages} páginas` : " · lendo páginas…"} · Clique para trocar</div>
          ` : `
            <div class="pag-drop-title">Clique para selecionar ou arraste o PDF aqui</div>
            <div class="pag-drop-meta">Compatível com processos extensos do PAG</div>
          `}
        </div>

        <div class="pag-field-group">
          <label class="field-label" for="pag-split-base">Nome base dos arquivos de saída</label>
          <input id="pag-split-base" type="text" class="text-input" placeholder="Ex: PAG_672730026" value="${esc(state.splitBaseName)}" oninput="window.SCONT_PAG_PDF.setField('splitBaseName', this.value)" />
        </div>

        <div class="pag-field-group">
          <span class="field-label">Destino e limite por volume</span>
          <div class="pag-preset-grid">
            <button type="button" class="pag-preset-btn ${state.splitPreset === "CJU" ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setField('splitPreset','CJU',true)">
              <strong>CJU / SIGADAER</strong>
              <span>Máx. 10 MB por volume</span>
            </button>
            <button type="button" class="pag-preset-btn ${state.splitPreset === "SILOMS" ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setField('splitPreset','SILOMS',true)">
              <strong>SILOMS</strong>
              <span>Máx. 15 MB por volume</span>
            </button>
            <button type="button" class="pag-preset-btn ${state.splitPreset === "UNICO" ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setField('splitPreset','UNICO',true)">
              <strong>Apenas Comprimir</strong>
              <span>Volume único sem dividir</span>
            </button>
          </div>
        </div>

        <div class="pag-two-col">
          <div class="pag-field-group">
            <label class="field-label" for="pag-split-comp">Nível de compressão</label>
            <select id="pag-split-comp" class="text-input" onchange="window.SCONT_PAG_PDF.setField('splitCompression', this.value)">
              ${Object.entries(COMPRESSION_PROFILES).map(([k, v]) => `<option value="${k}" ${state.splitCompression === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}
            </select>
          </div>
          <div class="pag-field-group pag-checks-col">
            ${state.splitPreset !== "UNICO" ? `
              <label class="pag-check-row">
                <input type="checkbox" ${state.splitZip ? "checked" : ""} onchange="window.SCONT_PAG_PDF.setField('splitZip', this.checked)" />
                <span>Agrupar volumes em um único arquivo .ZIP</span>
              </label>
            ` : ""}
            <label class="pag-check-row">
              <input type="checkbox" ${state.splitNumbering ? "checked" : ""} onchange="window.SCONT_PAG_PDF.setField('splitNumbering', this.checked, true)" />
              <span>Numerar páginas no canto inferior direito</span>
            </label>
          </div>
        </div>

        ${state.splitNumbering ? `
          <div class="pag-num-box">
            <div class="pag-two-col">
              <div>
                <label class="field-label" for="pag-split-start">Página inicial</label>
                <input id="pag-split-start" type="number" min="1" step="1" class="text-input" value="${esc(state.splitStartPage)}" oninput="window.SCONT_PAG_PDF.setField('splitStartPage', this.value, true)" />
              </div>
              <div>
                <label class="field-label" for="pag-split-prefix">Prefixo</label>
                <input id="pag-split-prefix" type="text" class="text-input" value="${esc(state.splitPrefix)}" placeholder="fl. " oninput="window.SCONT_PAG_PDF.setField('splitPrefix', this.value, true)" />
              </div>
            </div>
            <div class="pag-preview-line">Prévia na 1ª página: <span class="avg-pill">${esc(previewNum)}</span></div>
          </div>
        ` : ""}

        <div class="pag-actions-row">
          <button type="button" class="sheet-btn primary" ${state.busy ? "disabled" : ""} onclick="window.SCONT_PAG_PDF.runSplit()">
            ${state.busy ? "Processando…" : "Iniciar processamento"}
          </button>
        </div>

        ${renderProgressHTML("split", state.splitProgress)}
        ${renderStatusHTML(state.splitStatus)}
      </div>
    `;
  }

  function renderMergePanel() {
    const totalPages = state.mergeItems.reduce((acc, it) => acc + (Number(it.pages) || 0), 0);
    return `
      <div class="glass-card pag-card">
        <div class="pag-card-head">
          <div>
            <h2 class="pag-card-title">Juntar PDFs</h2>
            <p class="pag-card-sub">Combine documentos na ordem exata e opcionalmente envie direto para divisão/compressão.</p>
          </div>
          ${state.mergeItems.length ? `<span class="avg-pill">${state.mergeItems.length} arquivos${totalPages ? ` · ${totalPages} págs.` : ""}</span>` : ""}
        </div>

        <input type="file" id="pag-merge-files" accept="application/pdf" multiple style="display:none;" onchange="window.SCONT_PAG_PDF.onMergeFiles(this.files); this.value='';" />
        <div class="pag-dropzone" data-pag-drop="merge" onclick="document.getElementById('pag-merge-files').click()">
          <div class="pag-drop-ico" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>
          </div>
          <div class="pag-drop-title">Adicionar PDFs para unir</div>
          <div class="pag-drop-meta">Clique ou arraste vários arquivos de uma vez</div>
        </div>

        ${state.mergeItems.length ? `
          <ul class="pag-file-list">
            ${state.mergeItems.map((it, idx) => `
              <li class="pag-file-item">
                <span class="pag-file-idx tabular">${idx + 1}</span>
                <div class="pag-file-info">
                  <div class="pag-file-name">${esc(it.file.name)}</div>
                  <div class="pag-file-meta">${esc(formatMB(it.file.size))}${it.pages != null ? ` · ${it.pages} páginas` : " · lendo…"}</div>
                </div>
                <div class="pag-file-ctrls">
                  <button type="button" class="btn-sm pag-ico-btn" ${idx === 0 || state.busy ? "disabled" : ""} onclick="window.SCONT_PAG_PDF.moveMerge(${idx}, -1)" title="Subir" aria-label="Subir">${ic("arrow-up", 15)}</button>
                  <button type="button" class="btn-sm pag-ico-btn" ${idx === state.mergeItems.length - 1 || state.busy ? "disabled" : ""} onclick="window.SCONT_PAG_PDF.moveMerge(${idx}, 1)" title="Descer" aria-label="Descer">${ic("arrow-down", 15)}</button>
                  <button type="button" class="btn-sm pag-ico-btn" ${state.busy ? "disabled" : ""} style="color:var(--red);" onclick="window.SCONT_PAG_PDF.removeMerge(${idx})" title="Remover" aria-label="Remover">${ic("x", 15)}</button>
                </div>
              </li>
            `).join("")}
          </ul>
        ` : ""}

        <div class="pag-field-group">
          <label class="field-label" for="pag-merge-name">Nome do PDF unificado</label>
          <input id="pag-merge-name" type="text" class="text-input" placeholder="Ex: PAG_672730026_Unificado" value="${esc(state.mergeOutName)}" oninput="window.SCONT_PAG_PDF.setField('mergeOutName', this.value)" />
        </div>

        <label class="pag-check-row">
          <input type="checkbox" ${state.mergeNumbering ? "checked" : ""} onchange="window.SCONT_PAG_PDF.setField('mergeNumbering', this.checked, true)" />
          <span>Numerar páginas do arquivo unificado</span>
        </label>

        ${state.mergeNumbering ? `
          <div class="pag-num-box">
            <div class="pag-two-col">
              <div>
                <label class="field-label" for="pag-merge-start">Página inicial</label>
                <input id="pag-merge-start" type="number" min="1" step="1" class="text-input" value="${esc(state.mergeStartPage)}" oninput="window.SCONT_PAG_PDF.setField('mergeStartPage', this.value)" />
              </div>
              <div>
                <label class="field-label" for="pag-merge-prefix">Prefixo</label>
                <input id="pag-merge-prefix" type="text" class="text-input" value="${esc(state.mergePrefix)}" placeholder="fl. " oninput="window.SCONT_PAG_PDF.setField('mergePrefix', this.value)" />
              </div>
            </div>
          </div>
        ` : ""}

        <div class="pag-actions-row">
          <button type="button" class="sheet-btn primary" ${state.busy || state.mergeItems.length < 2 ? "disabled" : ""} onclick="window.SCONT_PAG_PDF.runMerge(false)">
            Juntar e Baixar PDF
          </button>
          <button type="button" class="sheet-btn" ${state.busy || state.mergeItems.length < 2 ? "disabled" : ""} onclick="window.SCONT_PAG_PDF.runMerge(true)">
            Juntar e Enviar para Dividir / Comprimir →
          </button>
        </div>

        ${renderProgressHTML("merge", state.mergeProgress)}
        ${renderStatusHTML(state.mergeStatus)}
      </div>
    `;
  }

  function renderMarkdownPanel() {
    const activePart = state.mdParts[state.mdActivePartIdx] || null;
    return `
      <div class="glass-card pag-card">
        <div class="pag-card-head">
          <div>
            <h2 class="pag-card-title">PDF para Markdown (.md)</h2>
            <p class="pag-card-sub">Extrai texto estruturado localmente e fatia na janela ideal para análise assistida.</p>
          </div>
        </div>

        <input type="file" id="pag-md-files" accept="application/pdf,.md,.markdown,text/markdown" multiple style="display:none;" onchange="window.SCONT_PAG_PDF.onMdFiles(this.files); this.value='';" />
        <div class="pag-dropzone" data-pag-drop="md" onclick="document.getElementById('pag-md-files').click()">
          <div class="pag-drop-ico" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>
          </div>
          <div class="pag-drop-title">Adicionar PDFs ou arquivos Markdown (.md)</div>
          <div class="pag-drop-meta">Clique ou arraste os documentos na ordem desejada</div>
        </div>

        ${state.mdFiles.length ? `
          <ul class="pag-file-list">
            ${state.mdFiles.map((it, idx) => `
              <li class="pag-file-item">
                <span class="pag-file-idx tabular">${idx + 1}</span>
                <div class="pag-file-info">
                  <div class="pag-file-name">${esc(it.file.name)}</div>
                  <div class="pag-file-meta">${it.kind === "md" ? "Markdown" : "PDF"} · ${esc(formatMB(it.file.size))}${it.pages != null ? ` · ${it.pages} páginas` : ""}</div>
                </div>
                <div class="pag-file-ctrls">
                  <button type="button" class="btn-sm pag-ico-btn" ${state.busy ? "disabled" : ""} style="color:var(--red);" onclick="window.SCONT_PAG_PDF.removeMd(${idx})" title="Remover" aria-label="Remover">${ic("x", 15)}</button>
                </div>
              </li>
            `).join("")}
          </ul>
        ` : ""}

        <div class="pag-two-col">
          <div class="pag-field-group">
            <label class="field-label" for="pag-md-base">Nome base do arquivo de saída</label>
            <input id="pag-md-base" type="text" class="text-input" placeholder="Ex: PAG_Analise" value="${esc(state.mdOutBase)}" oninput="window.SCONT_PAG_PDF.setField('mdOutBase', this.value)" />
          </div>
          <div class="pag-field-group pag-checks-col">
            <label class="pag-check-row">
              <input type="checkbox" ${state.mdGeminiSplit ? "checked" : ""} onchange="window.SCONT_PAG_PDF.setField('mdGeminiSplit', this.checked)" />
              <span>Dividir automaticamente para janela ótima do Gemini</span>
            </label>
            <label class="pag-check-row">
              <input type="checkbox" ${state.mdIncludePageMarkers ? "checked" : ""} onchange="window.SCONT_PAG_PDF.setField('mdIncludePageMarkers', this.checked)" />
              <span>Incluir marcadores de página</span>
            </label>
          </div>
        </div>

        <div class="pag-actions-row">
          <button type="button" class="sheet-btn primary" ${state.busy || !state.mdFiles.length ? "disabled" : ""} onclick="window.SCONT_PAG_PDF.runMarkdown()">
            ${state.busy ? "Convertendo…" : "Converter para Markdown"}
          </button>
        </div>

        ${renderProgressHTML("md", state.mdProgress)}
        ${renderStatusHTML(state.mdStatus)}

        ${state.mdParts.length ? `
          <div class="pag-md-result">
            <div class="pag-md-result-head">
              <div class="chips-scroller">
                ${state.mdParts.map((part, idx) => `
                  <button type="button" class="filter-chip ${idx === state.mdActivePartIdx ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setMdPart(${idx})">${esc(part.name)}</button>
                `).join("")}
              </div>
              <div class="pag-md-result-acts">
                <button type="button" class="btn-sm" onclick="window.SCONT_PAG_PDF.copyMd()">Copiar</button>
                <button type="button" class="btn-sm primary" onclick="window.SCONT_PAG_PDF.downloadMd()">${state.mdParts.length > 1 ? "Baixar .ZIP" : "Baixar .MD"}</button>
              </div>
            </div>
            <textarea class="pag-md-textarea" spellcheck="false" oninput="window.SCONT_PAG_PDF.editMdPart(this.value)">${esc(activePart ? activePart.content : "")}</textarea>
          </div>
        ` : ""}
      </div>
    `;
  }

  function renderMobileHome() {
    return `
      <div class="pag-mob-home">
        <div class="sh-rem-header">
          <div>
            <h1 class="sh-rem-title">PAG · PDF</h1>
            <div class="sh-rem-sub">Processamento 100% local no dispositivo</div>
          </div>
        </div>

        <div class="sh-rem-group-title">Ferramentas</div>
        <div class="sh-rem-list">
          <button type="button" class="sh-rem-row pag-tool-row" onclick="window.SCONT_PAG_PDF.openMobileTool('dividir')">
            <span class="sh-rem-row-ico blue">${ic("scissors", 16)}</span>
            <span class="pag-tool-copy">
              <strong>Dividir e Comprimir PDF</strong>
              <span>Volumes 10 MB (CJU/SIGADAER) ou 15 MB (SILOMS) com numeração</span>
            </span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
          <button type="button" class="sh-rem-row pag-tool-row" onclick="window.SCONT_PAG_PDF.openMobileTool('juntar')">
            <span class="sh-rem-row-ico green">${ic("merge", 16)}</span>
            <span class="pag-tool-copy">
              <strong>Juntar PDFs</strong>
              <span>Unificar documentos na ordem exata e renumerar páginas</span>
            </span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
          <button type="button" class="sh-rem-row pag-tool-row" onclick="window.SCONT_PAG_PDF.openMobileTool('markdown')">
            <span class="sh-rem-row-ico purple">${ic("code-doc", 16)}</span>
            <span class="pag-tool-copy">
              <strong>PDF para Markdown (.md)</strong>
              <span>Extração estruturada fatiada para análise assistida</span>
            </span>
            <span class="sh-rem-row-chev" aria-hidden="true">${ic("chevron-right", 16)}</span>
          </button>
        </div>
      </div>
    `;
  }

  function render() {
    const shell = document.getElementById("pdf-app-shell");
    if (!shell) return;
    const isMob = isMobileViewport();
    const modeTitles = {
      dividir: "Dividir e Comprimir",
      juntar: "Juntar PDFs",
      markdown: "PDF para Markdown",
    };

    if (isMob && state.mobileLevel !== "tool") {
      shell.innerHTML = `
        <div class="scroll-view">
          <div class="view-inner pag-view-inner">${renderMobileHome()}</div>
        </div>`;
      return;
    }

    shell.innerHTML = `
      <div class="scroll-view">
        <div class="view-inner pag-view-inner">
          ${isMob ? `
            <div class="sh-rem-l2-bar">
              <button type="button" class="sh-rem-back-btn" onclick="window.SCONT_PAG_PDF.resetToHome()">
                <span aria-hidden="true">‹</span>
                <span>PAG · PDF</span>
              </button>
              <div class="sh-rem-l2-title-wrap">
                <h1 class="sh-rem-l2-title">${esc(modeTitles[state.mode] || "PAG · PDF")}</h1>
              </div>
              <span style="width:36px;"></span>
            </div>` : `
            <div class="pag-hero-bar">
              <div class="pag-hero-copy">
                <p class="pag-hero-sub">Numere, comprima, divida, una e converta processos 100% no seu navegador.</p>
              </div>
              <div class="pag-segmented" role="tablist" aria-label="Ferramentas PDF">
                <button type="button" role="tab" aria-selected="${state.mode === "dividir"}" class="pag-seg-btn ${state.mode === "dividir" ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setMode('dividir')">${ic("scissors", 14)}<span>Dividir e Comprimir</span></button>
                <button type="button" role="tab" aria-selected="${state.mode === "juntar"}" class="pag-seg-btn ${state.mode === "juntar" ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setMode('juntar')">${ic("merge", 14)}<span>Juntar PDFs</span></button>
                <button type="button" role="tab" aria-selected="${state.mode === "markdown"}" class="pag-seg-btn ${state.mode === "markdown" ? "active" : ""}" onclick="window.SCONT_PAG_PDF.setMode('markdown')">${ic("code-doc", 14)}<span>PDF para Markdown</span></button>
              </div>
            </div>`}

          ${state.mode === "dividir" ? renderSplitPanel() : state.mode === "juntar" ? renderMergePanel() : renderMarkdownPanel()}
        </div>
      </div>
    `;
    bindDropzones(shell);
  }

  function bindDropzones(root) {
    root.querySelectorAll("[data-pag-drop]").forEach((zone) => {
      if (zone.dataset.bound === "1") return;
      zone.dataset.bound = "1";
      const kind = zone.dataset.pagDrop;
      zone.addEventListener("dragover", (e) => {
        e.preventDefault();
        zone.classList.add("is-dragover");
      });
      zone.addEventListener("dragleave", () => zone.classList.remove("is-dragover"));
      zone.addEventListener("drop", (e) => {
        e.preventDefault();
        zone.classList.remove("is-dragover");
        const files = e.dataTransfer?.files;
        if (!files || !files.length) return;
        if (kind === "split") setSplitFile(files[0]);
        else if (kind === "merge") addMergeFiles(files);
        else if (kind === "md") addMdFiles(files);
      });
    });
  }

  window.SCONT_PAG_PDF = {
    mount() {
      state.mounted = true;
      render();
    },
    render,
    setPagHint(pag) {
      const clean = String(pag || "").trim();
      if (!clean) return;
      state.pagHint = clean;
      if (!state.splitBaseName) state.splitBaseName = `PAG_${clean.replace(/[^\w.-]/g, "")}`;
      if (!state.mergeOutName) state.mergeOutName = `PAG_${clean.replace(/[^\w.-]/g, "")}_Unificado`;
      if (state.mounted) render();
    },
    openExternalText(opts = {}) {
      const filename = String(opts.filename || opts.title || "Anexo_Zimbra.pdf").trim();
      const rawContent = String(opts.content || "").trim();
      const pagHint = String(opts.pagHint || "").trim();
      const sourceLabel = String(opts.sourceLabel || "Zimbra").trim();
      if (pagHint) {
        state.pagHint = pagHint;
      }
      state.mode = "markdown";
      state.mobileLevel = "tool";
      state.mdOutBase = stripExt(filename) || "Anexo_Zimbra";
      const header = `# ${filename}\n\n> Origem: ${sourceLabel}${pagHint ? ` · PAG ${pagHint}` : ""}\n\n---\n\n`;
      state.mdParts = [{
        name: `${state.mdOutBase}.md`,
        content: rawContent ? `${header}${rawContent}` : `${header}Conteúdo extraído indisponível.`,
      }];
      state.mdActivePartIdx = 0;
      state.mdStatus = {
        text: `Anexo carregado do ${sourceLabel}: ${filename}`,
        tone: "ok",
      };
      state.mounted = true;
      render();
      notify({ title: "Anexo aberto no PAG · PDF", detail: filename, level: "ok" });
    },
    setMode(mode) {
      if (state.busy) return;
      if (!["dividir", "juntar", "markdown"].includes(mode)) return;
      state.mode = mode;
      render();
    },
    openMobileTool(mode) {
      if (["dividir", "juntar", "markdown"].includes(mode)) state.mode = mode;
      state.mobileLevel = "tool";
      render();
    },
    resetToHome() {
      state.mobileLevel = "home";
      if (state.mounted) render();
    },
    setField(key, val, shouldRender = false) {
      state[key] = val;
      if (shouldRender) render();
    },
    onSplitFile(file) { setSplitFile(file); },
    onMergeFiles(files) { addMergeFiles(files); },
    onMdFiles(files) { addMdFiles(files); },
    moveMerge(idx, delta) {
      const next = idx + delta;
      if (next < 0 || next >= state.mergeItems.length) return;
      const tmp = state.mergeItems[idx];
      state.mergeItems[idx] = state.mergeItems[next];
      state.mergeItems[next] = tmp;
      render();
    },
    removeMerge(idx) {
      state.mergeItems.splice(idx, 1);
      render();
    },
    removeMd(idx) {
      state.mdFiles.splice(idx, 1);
      render();
    },
    runSplit: runSplitAndCompress,
    runMerge: runMergePdfs,
    runMarkdown: runPdfToMarkdown,
    cancel() {
      state.cancelRequested = true;
    },
    setMdPart(idx) {
      state.mdActivePartIdx = idx;
      render();
    },
    editMdPart(val) {
      if (state.mdParts[state.mdActivePartIdx]) {
        state.mdParts[state.mdActivePartIdx].content = val;
      }
    },
    copyMd() {
      const part = state.mdParts[state.mdActivePartIdx];
      if (!part) return;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(part.content).then(() => notify({ title: "Markdown copiado", level: "ok" }));
      }
    },
    async downloadMd() {
      if (!state.mdParts.length) return;
      if (state.mdParts.length === 1) {
        const p = state.mdParts[0];
        triggerDownload(new Blob([p.content], { type: "text/markdown;charset=utf-8" }), p.name);
        return;
      }
      await ensureLibs();
      const zip = new window.JSZip();
      state.mdParts.forEach((p) => zip.file(p.name, p.content));
      const blob = await zip.generateAsync({ type: "blob" });
      const base = (state.mdOutBase || "PAG_Markdown").trim();
      triggerDownload(blob, `${base}.zip`);
    },
  };
})();
