import bridge from "./bridge.js?raw";

export const TRUSTED_SCRIPT_CDNS = [
  "https://cdn.tailwindcss.com",
  "https://cdn.jsdelivr.net",
  "https://unpkg.com",
  "https://cdnjs.cloudflare.com",
  "https://esm.sh",
  "https://cdn.skypack.dev",
  "https://ga.jspm.io",
  "https://ajax.googleapis.com",
  "https://code.jquery.com",
  "https://d3js.org",
  "https://cdn.plot.ly",
] as const;

const trustedOrigins = new Set(TRUSTED_SCRIPT_CDNS.map((u) => new URL(u).origin));

export function buildDocumentCsp() {
  return [
    "default-src data: blob: https: http:",
    `script-src 'unsafe-inline' 'unsafe-eval' data: blob: ${TRUSTED_SCRIPT_CDNS.join(" ")}`,
    "style-src 'unsafe-inline' data: blob: https: http:",
    "font-src data: blob: https: http:",
    "img-src data: blob: https: http:",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
  ].join("; ");
}

export function inspectExternalScripts(html: string): {
  trusted: string[];
  blocked: string[];
} {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const trusted = new Set<string>();
  const blocked = new Set<string>();
  doc.querySelectorAll("script[src]").forEach((el) => {
    const raw = (el.getAttribute("src") || "").trim();
    if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) return;
    if (!/^(?:https?:)?\/\//i.test(raw)) return;
    try {
      const parsed = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
      if (trustedOrigins.has(parsed.origin)) trusted.add(parsed.hostname);
      else blocked.add(parsed.hostname);
    } catch {
      blocked.add(raw.slice(0, 40));
    }
  });
  return { trusted: [...trusted], blocked: [...blocked] };
}

export function prepareDocument(html: string, channel: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let charset = doc.querySelector("meta[charset]");
  if (!charset) {
    charset = doc.createElement("meta");
    doc.head.prepend(charset);
  }
  charset.setAttribute("charset", "utf-8");
  doc
    .querySelectorAll(
      '[data-folio-runtime],script[data-folio-bridge],meta[http-equiv="Content-Security-Policy"]',
    )
    .forEach((el) => el.remove());
  // Keep source documents from resolving local paths against the studio origin.
  doc.querySelectorAll("base").forEach((el) => el.remove());
  const base = doc.createElement("base");
  base.href = "https://folio-document.invalid/";
  base.dataset.folioBase = "";
  doc.head.prepend(base);
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.dataset.folioCsp = "";
  policy.content = buildDocumentCsp();
  doc.head.prepend(policy);
  const script = doc.createElement("script");
  script.dataset.folioBridge = "";
  script.dataset.channel = channel;
  script.dataset.parent = location.origin;
  script.textContent = bridge;
  doc.body.append(script);
  return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
}

export function preparePresentationDocument(
  html: string,
  channel: string,
  initialPage = 0,
) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let charset = doc.querySelector("meta[charset]");
  if (!charset) {
    charset = doc.createElement("meta");
    doc.head.prepend(charset);
  }
  charset.setAttribute("charset", "utf-8");
  doc
    .querySelectorAll(
      '[data-folio-runtime],script[data-folio-bridge],meta[http-equiv="Content-Security-Policy"]',
    )
    .forEach((el) => el.remove());
  doc.querySelectorAll("base").forEach((el) => el.remove());
  const base = doc.createElement("base");
  base.href = "https://folio-document.invalid/";
  base.dataset.folioBase = "";
  doc.head.prepend(base);
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.dataset.folioCsp = "";
  policy.content = buildDocumentCsp();
  doc.head.prepend(policy);

  const presentScript = doc.createElement("script");
  presentScript.dataset.folioRuntime = "present";
  presentScript.textContent = `(() => {
    const channel = ${JSON.stringify(channel)};
    const parentOrigin = ${JSON.stringify(location.origin)};
    const initial = ${Number(initialPage) || 0};
    const send = (type, payload = {}) => parent.postMessage({ folioPresent: channel, type, ...payload }, parentOrigin);
    let pages = [], index = initial, activeCls = "", started = false;
    const detectPages = () => {
      let list = [...document.querySelectorAll(".page")].filter(el => !el.parentElement?.closest(".page"));
      if (!list.length) list = [...document.querySelectorAll("[data-page]")];
      if (!list.length) list = [...document.querySelectorAll("[data-folio-slide]")];
      if (!list.length) {
        const reveal = [...document.querySelectorAll(".reveal .slides > section")];
        if (reveal.length) {
          list = reveal.flatMap(sec => {
            const nested = [...sec.querySelectorAll(":scope > section")];
            return nested.length ? nested : [sec];
          });
        }
      }
      if (!list.length) list = [...document.querySelectorAll("[data-slide], .slide, .deck-slide, .ppt-slide, .presentation-slide")].filter(el => !el.parentElement?.closest("[data-slide], .slide, .deck-slide, .ppt-slide, .presentation-slide"));
      if (!list.length) {
        const sections = [...document.querySelectorAll("body > section, main > section, #slides > section, #slides > div, .slides > section, .slides > div")].filter(el => !el.matches("nav, header, footer, script, style"));
        if (sections.length >= 2) list = sections;
      }
      if (!list.length) {
        const wrapper = document.querySelector("[data-folio-document]") || document.body;
        list = [wrapper];
      }
      return list;
    };
    const style = document.createElement("style");
    style.textContent = "html,body{margin:0!important;padding:0!important;background:transparent!important;overflow:hidden!important}[data-folio-present-hidden]{display:none!important}[data-folio-present-active]{visibility:visible!important;opacity:1!important;position:relative!important;inset:auto!important;transform:none!important;margin:0!important}";
    document.head.append(style);
    const show = (next) => {
      if (!started || !pages.length) {
        index = Math.max(0, Number(next) || 0);
        return;
      }
      index = Math.max(0, Math.min(pages.length - 1, next));
      pages.forEach((p, i) => {
        if (i === index) {
          p.removeAttribute("data-folio-present-hidden");
          p.setAttribute("data-folio-present-active", "");
          if (activeCls) p.classList.add(activeCls);
          if (getComputedStyle(p).display === "none") p.style.setProperty("display", "block", "important");
        } else {
          p.setAttribute("data-folio-present-hidden", "");
          p.removeAttribute("data-folio-present-active");
          if (activeCls) p.classList.remove(activeCls);
        }
      });
      const active = pages[index];
      if (!active) return;
      const rect = active.getBoundingClientRect();
      send("page", { index, total: pages.length, width: Math.round(rect.width || 1280), height: Math.round(rect.height || 720) });
    };
    const start = async () => {
      await Promise.race([document.fonts?.ready, new Promise(r => setTimeout(r, 2500))]);
      await new Promise(r => setTimeout(r, 120));
      pages = detectPages();
      started = true;
      activeCls = ["active", "current", "is-active", "show", "visible", "present"].find(
        (cls) => pages.some((p) => p.classList.contains(cls)) && !pages.every((p) => p.classList.contains(cls))
      ) || "";
      show(index);
    };
    window.addEventListener("message", (e) => {
      if (e.source !== parent || e.origin !== parentOrigin || e.data?.folioPresent !== channel) return;
      if (e.data.action === "page") show(e.data.value);
    });
    window.addEventListener("keydown", (e) => {
      if (["ArrowRight", "PageDown", " "].includes(e.key)) { e.preventDefault(); send("key", { key: "next" }); }
      if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); send("key", { key: "prev" }); }
      if (e.key === "Escape") { e.preventDefault(); send("key", { key: "exit" }); }
    });
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
  })();`;
  doc.body.append(presentScript);
  return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
}

export function downloadHtml(html: string, name: string) {
  const url = URL.createObjectURL(
    new Blob([html], { type: "text/html;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/\.(html?|zip)$/i, "") || "handbook"}_edited.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadZip(bytes: Uint8Array, name: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const url = URL.createObjectURL(
    new Blob([copy], { type: "application/zip" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/\.(html?|zip)$/i, "") || "project"}_edited.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printProjectDocuments(
  docs: { path: string; html: string }[],
  title: string,
) {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "-99999px";
  iframe.style.top = "0";
  iframe.style.width = "1280px";
  iframe.style.height = "900px";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");

  const escapeAttr = (value: string) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const framesHtml = docs
    .map(
      (doc, idx) =>
        `<div class="folio-print-doc" data-doc-index="${idx}" data-doc-path="${escapeAttr(doc.path)}"><iframe class="folio-print-frame" sandbox="allow-scripts allow-same-origin" srcdoc="${escapeAttr(doc.html)}"></iframe></div>`,
    )
    .join("\n");

  const hostHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${escapeAttr(title)}</title>
<style>
  html, body { margin: 0; padding: 0; background: #ffffff; }
  .folio-print-doc { page-break-after: always; break-after: page; }
  .folio-print-doc:last-child { page-break-after: auto; break-after: auto; }
  .folio-print-frame { display: block; border: 0; width: 100%; height: 900px; overflow: hidden; }
  @media print {
    @page { margin: 0; }
    html, body { margin: 0; padding: 0; }
  }
</style>
</head>
<body>
${framesHtml}
<script>
  (async () => {
    const frames = [...document.querySelectorAll(".folio-print-frame")];
    await Promise.all(frames.map((frame) => new Promise((resolve) => {
      const done = async () => {
        try {
          const doc = frame.contentDocument;
          if (doc?.fonts?.ready) {
            await Promise.race([doc.fonts.ready, new Promise((r) => setTimeout(r, 2000))]);
          }
          const body = doc?.body;
          const root = doc?.documentElement;
          const w = Math.max(body?.scrollWidth || 0, root?.scrollWidth || 0, 794);
          const h = Math.max(body?.scrollHeight || 0, root?.scrollHeight || 0, 600);
          frame.style.width = w + "px";
          frame.style.height = h + "px";
        } catch {}
        resolve();
      };
      if (frame.contentDocument?.readyState === "complete") done();
      else frame.addEventListener("load", done, { once: true });
      setTimeout(resolve, 4000);
    })));
    setTimeout(() => {
      window.focus();
      window.print();
    }, 150);
  })();
</script>
</body>
</html>`;

  iframe.srcdoc = hostHtml;
  document.body.appendChild(iframe);
  const cleanup = () => {
    setTimeout(() => iframe.remove(), 500);
  };
  iframe.addEventListener(
    "load",
    () => {
      try {
        iframe.contentWindow?.addEventListener("afterprint", cleanup, {
          once: true,
        });
      } catch {
        /* ignore */
      }
      setTimeout(() => iframe.remove(), 60000);
    },
    { once: true },
  );
}
