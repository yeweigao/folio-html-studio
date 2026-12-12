import { strToU8, unzipSync, zipSync } from "fflate";
import { inspectExternalScripts } from "./document";
import type { ProjectBundle } from "./types";

const MAX_FILE = 60 * 1024 * 1024;
const MAX_UNPACKED = 180 * 1024 * 1024;
const MAX_ENTRIES = 3000;

const mime: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
};

const mimeToExt: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/avif": "avif",
};

const decoder = new TextDecoder();
const external = (url: string) => /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(url);

export type ImportResult = {
  html: string;
  name: string;
  notices: string[];
  project?: ProjectBundle;
};

function fnv1aHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${value.length}:${(hash >>> 0).toString(16)}`;
}

function normalizeEntryPath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/");
}

function shouldSkipPath(path: string): boolean {
  if (!path || path.endsWith("/")) return true;
  if (path.startsWith("__MACOSX/") || path.includes("/__MACOSX/")) return true;
  const parts = path.split("/");
  return parts.some(
    (part) => part.startsWith(".") || part === "Thumbs.db" || part === "desktop.ini",
  );
}

function resolvePath(url: string, from: string) {
  const path = decodeURIComponent(url.split(/[?#]/)[0]);
  const parts = (
    path.startsWith("/")
      ? path.slice(1)
      : `${from.slice(0, from.lastIndexOf("/") + 1)}${path}`
  ).split("/");
  const result: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") result.pop();
    else result.push(part);
  }
  return result.join("/");
}

function relativePath(fromHtml: string, toAsset: string): string {
  const fromParts = fromHtml.split("/").slice(0, -1);
  const toParts = toAsset.split("/");
  let common = 0;
  while (
    common < fromParts.length &&
    common < toParts.length - 1 &&
    fromParts[common] === toParts[common]
  ) {
    common++;
  }
  const ups = Array.from({ length: fromParts.length - common }, () => "..");
  return [...ups, ...toParts.slice(common)].join("/");
}

function asData(bytes: Uint8Array, name: string) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const ext = name.split(".").pop()?.toLowerCase() || "";
  return `data:${mime[ext] || "application/octet-stream"};base64,${btoa(binary)}`;
}

function decodeDataUri(uri: string): { bytes: Uint8Array; ext: string } | null {
  const match = uri.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/i);
  if (!match) return null;
  const mimeType = (match[1] || "application/octet-stream").toLowerCase();
  const isBase64 = !!match[2];
  const payload = match[3] || "";
  const ext = mimeToExt[mimeType] || "bin";
  try {
    if (isBase64) {
      const bin = atob(payload);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { bytes, ext };
    }
    return { bytes: strToU8(decodeURIComponent(payload)), ext };
  } catch {
    return null;
  }
}

function scriptNotices(html: string): string[] {
  const { trusted, blocked } = inspectExternalScripts(html);
  const notices: string[] = [];
  if (trusted.length) {
    notices.push(
      `已通过可信 CDN 白名单放行外部脚本（${trusted.slice(0, 3).join("、")}${trusted.length > 3 ? " 等" : ""}）。`,
    );
  }
  if (blocked.length) {
    notices.push(
      `已拦截 ${blocked.length} 个非白名单外链脚本（${blocked.slice(0, 2).join("、")}），防止沙箱外风险；如需运行请打包为单文件或 ZIP。`,
    );
  }
  return notices;
}

export function sortHtmlPaths(paths: string[]): string[] {
  const rank = (name: string) => {
    const depth = name.split("/").length;
    if (/(^|\/)book\.html?$/i.test(name)) return depth - 200;
    if (/(^|\/)index\.html?$/i.test(name)) return depth - 100;
    return depth;
  };
  return [...paths].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
  });
}

function stripCommonRoot(rawFiles: Record<string, Uint8Array>): {
  files: Record<string, Uint8Array>;
  rootName: string | null;
} {
  const cleaned: Record<string, Uint8Array> = {};
  for (const [rawPath, bytes] of Object.entries(rawFiles)) {
    const norm = normalizeEntryPath(rawPath);
    if (shouldSkipPath(norm)) continue;
    cleaned[norm] = bytes;
  }
  const keys = Object.keys(cleaned);
  if (!keys.length) return { files: cleaned, rootName: null };
  const firstSegments = new Set(
    keys.map((k) => (k.includes("/") ? k.slice(0, k.indexOf("/")) : "")),
  );
  if (firstSegments.size === 1) {
    const [only] = [...firstSegments];
    if (only) {
      const stripped: Record<string, Uint8Array> = {};
      const prefix = `${only}/`;
      for (const [k, v] of Object.entries(cleaned)) {
        stripped[k.slice(prefix.length)] = v;
      }
      return { files: stripped, rootName: only };
    }
  }
  return { files: cleaned, rootName: null };
}

export function renderBundleHtml(
  files: Record<string, Uint8Array>,
  htmlPath: string,
  rawHtml?: string,
  options?: { trackOriginals?: boolean },
): { html: string; notices: string[]; missingCount: number } {
  const track = !!options?.trackOriginals;
  const sourceText =
    rawHtml ?? (files[htmlPath] ? decoder.decode(files[htmlPath]) : "");
  const doc = new DOMParser().parseFromString(sourceText, "text/html");
  const missing = new Set<string>();
  const cache = new Map<string, string>();

  const resource = (url: string, from: string): { value: string; inlined: boolean } => {
    if (!url || external(url)) return { value: url, inlined: false };
    let path: string;
    try {
      path = resolvePath(url, from);
    } catch {
      missing.add(url);
      return { value: url, inlined: false };
    }
    if (!files[path]) {
      missing.add(path);
      return { value: url, inlined: false };
    }
    if (!cache.has(path)) cache.set(path, asData(files[path], path));
    return { value: cache.get(path)!, inlined: true };
  };

  const css = (
    text: string,
    from: string,
    seen = new Set<string>(),
  ): string => {
    const imported = text.replace(
      /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?\s*([^;]*);/g,
      (match, url, media) => {
        if (external(url)) return match;
        const path = resolvePath(url, from);
        if (!files[path] || seen.has(path)) {
          missing.add(path);
          return "";
        }
        const next = css(
          decoder.decode(files[path]),
          path,
          new Set([...seen, path]),
        );
        return media.trim() ? `@media ${media}{${next}}` : next;
      },
    );
    return imported.replace(
      /url\(\s*(["']?)([^)"']+)\1\s*\)/g,
      (_, _quote, url) => `url("${resource(url.trim(), from).value}")`,
    );
  };

  doc
    .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
    .forEach((link) => {
      const href = link.getAttribute("href") || "";
      if (external(href)) return;
      const path = resolvePath(href, htmlPath);
      if (!files[path]) {
        missing.add(path);
        return;
      }
      const style = doc.createElement("style");
      style.textContent = css(decoder.decode(files[path]), path);
      if (link.media) style.media = link.media;
      if (track) {
        style.setAttribute("data-folio-orig-href", href);
        if (link.media) style.setAttribute("data-folio-orig-media", link.media);
      }
      link.replaceWith(style);
    });

  doc.querySelectorAll("style").forEach((style) => {
    if (style.hasAttribute("data-folio-orig-href")) return;
    const orig = style.textContent || "";
    const next = css(orig, htmlPath);
    if (next !== orig) {
      style.textContent = next;
      if (track) {
        style.setAttribute("data-folio-orig-css", orig);
        style.setAttribute("data-folio-orig-css-hash", fnv1aHash(next));
      }
    }
  });

  doc.querySelectorAll("[style]").forEach((el) => {
    const orig = el.getAttribute("style") || "";
    const next = css(orig, htmlPath);
    if (next !== orig) el.setAttribute("style", next);
  });

  doc
    .querySelectorAll(
      "img[src],source[src],video[poster],script[src],image[href],image[xlink\\:href]",
    )
    .forEach((el) => {
      for (const attr of ["src", "poster", "href", "xlink:href"]) {
        if (!el.hasAttribute(attr)) continue;
        const raw = el.getAttribute(attr)!;
        const resolved = resource(raw, htmlPath);
        if (resolved.inlined) {
          el.setAttribute(attr, resolved.value);
          if (track) {
            const safeAttr = attr.replace(":", "-");
            el.setAttribute(`data-folio-orig-${safeAttr}`, raw);
            el.setAttribute(
              `data-folio-orig-${safeAttr}-hash`,
              fnv1aHash(resolved.value),
            );
          }
        }
      }
    });

  doc.querySelectorAll("img[srcset],source[srcset]").forEach((el) => {
    const set = el.getAttribute("srcset")!;
    if (set.includes("data:")) return;
    let changed = false;
    const next = set
      .split(",")
      .map((candidate) => {
        const [url, ...descriptor] = candidate.trim().split(/\s+/);
        const resolved = resource(url, htmlPath);
        if (resolved.inlined) changed = true;
        return `${resolved.value} ${descriptor.join(" ")}`.trim();
      })
      .join(", ");
    if (changed) {
      el.setAttribute("srcset", next);
      if (track) {
        el.setAttribute("data-folio-orig-srcset", set);
        el.setAttribute("data-folio-orig-srcset-hash", fnv1aHash(next));
      }
    }
  });

  const notices = missing.size
    ? [
        `有 ${missing.size} 个本地资源未在项目中找到，预览时请留意缺图或字体变化。`,
      ]
    : [];
  const fullHtml = "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
  notices.push(...scriptNotices(fullHtml));
  return { html: fullHtml, notices, missingCount: missing.size };
}

export function stripTrackingAttrs(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((attr) => {
      if (attr.name.startsWith("data-folio-orig-")) {
        el.removeAttribute(attr.name);
      }
    });
  });
  return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
}

export function restoreBundleHtml(
  editedHtml: string,
  htmlPath: string,
  outFiles: Record<string, Uint8Array>,
): string {
  const doc = new DOMParser().parseFromString(editedHtml, "text/html");
  let assetCounter = 1;
  const allocateAsset = (bytes: Uint8Array, ext: string): string => {
    while (outFiles[`assets/folio-asset-${assetCounter}.${ext}`]) {
      assetCounter++;
    }
    const target = `assets/folio-asset-${assetCounter}.${ext}`;
    assetCounter++;
    outFiles[target] = bytes;
    return relativePath(htmlPath, target);
  };

  doc.querySelectorAll("style[data-folio-orig-href]").forEach((style) => {
    const href = style.getAttribute("data-folio-orig-href")!;
    const media = style.getAttribute("data-folio-orig-media");
    const link = doc.createElement("link");
    link.setAttribute("rel", "stylesheet");
    link.setAttribute("href", href);
    if (media) link.setAttribute("media", media);
    style.replaceWith(link);
  });

  doc.querySelectorAll("style[data-folio-orig-css-hash]").forEach((style) => {
    const orig = style.getAttribute("data-folio-orig-css") || "";
    const hash = style.getAttribute("data-folio-orig-css-hash") || "";
    if (fnv1aHash(style.textContent || "") === hash) {
      style.textContent = orig;
    }
    style.removeAttribute("data-folio-orig-css");
    style.removeAttribute("data-folio-orig-css-hash");
  });

  const trackedAttrs: [string, string][] = [
    ["src", "src"],
    ["poster", "poster"],
    ["href", "href"],
    ["xlink:href", "xlink-href"],
  ];

  doc.querySelectorAll("*").forEach((el) => {
    for (const [attr, safeAttr] of trackedAttrs) {
      const origAttr = `data-folio-orig-${safeAttr}`;
      const hashAttr = `data-folio-orig-${safeAttr}-hash`;
      if (!el.hasAttribute(origAttr)) continue;
      const orig = el.getAttribute(origAttr)!;
      const origHash = el.getAttribute(hashAttr) || "";
      const current = el.getAttribute(attr) || "";
      if (fnv1aHash(current) === origHash) {
        el.setAttribute(attr, orig);
      } else if (current.startsWith("data:")) {
        const decoded = decodeDataUri(current);
        if (decoded) {
          el.setAttribute(attr, allocateAsset(decoded.bytes, decoded.ext));
        }
      }
      el.removeAttribute(origAttr);
      el.removeAttribute(hashAttr);
    }

    if (el.hasAttribute("data-folio-orig-srcset")) {
      const orig = el.getAttribute("data-folio-orig-srcset")!;
      const origHash = el.getAttribute("data-folio-orig-srcset-hash") || "";
      const current = el.getAttribute("srcset") || "";
      if (fnv1aHash(current) === origHash) {
        el.setAttribute("srcset", orig);
      }
      el.removeAttribute("data-folio-orig-srcset");
      el.removeAttribute("data-folio-orig-srcset-hash");
    }

    // Extract newly inserted data:image/* into assets/
    if (el.tagName === "IMG") {
      const src = el.getAttribute("src") || "";
      if (src.startsWith("data:image/")) {
        const decoded = decodeDataUri(src);
        if (decoded) {
          el.setAttribute("src", allocateAsset(decoded.bytes, decoded.ext));
        }
      }
    }

    [...el.attributes].forEach((a) => {
      if (a.name.startsWith("data-folio-orig-")) el.removeAttribute(a.name);
    });
  });

  return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
}

export function exportProjectZip(bundle: ProjectBundle): Uint8Array {
  const outFiles: Record<string, Uint8Array> = { ...bundle.files };
  for (const path of bundle.htmlPaths) {
    const edited = bundle.editedHtmls[path];
    if (edited) {
      const restored = restoreBundleHtml(edited, path, outFiles);
      outFiles[path] = strToU8(restored);
    }
  }
  return zipSync(outFiles);
}

export function importFilesMap(
  rawFiles: Record<string, Uint8Array>,
  sourceName: string,
): ImportResult {
  const { files, rootName } = stripCommonRoot(rawFiles);
  const htmlPaths = sortHtmlPaths(
    Object.keys(files).filter((name) => /\.html?$/i.test(name)),
  );
  if (!htmlPaths.length) {
    throw new Error("未找到可编辑的 HTML 文件，请确认文件夹或 ZIP 包含 .html 文件。");
  }

  const activePath = htmlPaths[0];
  const isMultiHtml = htmlPaths.length > 1;
  const rendered = renderBundleHtml(files, activePath, undefined, {
    trackOriginals: isMultiHtml,
  });

  if (!isMultiHtml) {
    return {
      html: rendered.html,
      name: activePath.split("/").pop() || sourceName,
      notices: rendered.notices,
    };
  }

  const projectName =
    rootName || sourceName.replace(/\.(zip|html?)$/i, "") || "HTML 项目";
  const notices = [
    `已打开多页面项目「${projectName}」（共 ${htmlPaths.length} 个 HTML 文件），可在左侧切换各页编辑，下载时将打包为完整 ZIP。`,
    ...rendered.notices,
  ];
  const project: ProjectBundle = {
    name: projectName,
    files,
    htmlPaths,
    activePath,
    editedHtmls: { [activePath]: rendered.html },
    dirtyPaths: [],
  };
  return {
    html: rendered.html,
    name: projectName,
    notices,
    project,
  };
}

export function looksLikeHtml(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 16) return false;
  if (/```(?:html?|xml)?\s*\n[\s\S]*?<[a-z]/i.test(trimmed)) return true;
  return /<!doctype\s+html|<html\b|<body\b|<section\b|<div\b|<article\b|<main\b|<h[1-6]\b|<table\b|<svg\b/i.test(
    trimmed,
  );
}

export function extractCodeFromMarkdown(raw: string): string {
  const trimmed = raw.trim();
  const blocks: { lang: string; content: string }[] = [];
  const regex = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    const lang = (match[1] || "").toLowerCase();
    const content = match[2].trim();
    if (/<[a-z][\s\S]*>/i.test(content)) blocks.push({ lang, content });
  }
  if (blocks.length) {
    blocks.sort((a, b) => {
      const scoreA = (a.lang === "html" || a.lang === "htm" ? 100000 : 0) + a.content.length;
      const scoreB = (b.lang === "html" || b.lang === "htm" ? 100000 : 0) + b.content.length;
      return scoreB - scoreA;
    });
    return blocks[0].content;
  }
  const openFence = trimmed.match(/```(?:html?|xml)?\s*\n([\s\S]+)$/i);
  if (openFence && /<[a-z]/i.test(openFence[1])) return openFence[1].trim();
  return trimmed;
}

export function parsePastedHtml(
  raw: string,
  customName?: string,
): { html: string; name: string; notices: string[] } {
  const extracted = extractCodeFromMarkdown(raw);
  if (!/<(?:html|body|div|main|section|article|h[1-6]|p|table|svg|header|figure)\b/i.test(extracted)) {
    throw new Error("粘贴的内容中没有识别到可编辑的 HTML 代码。");
  }
  const hasShell = /<html\b|<body\b|<!doctype\s+html/i.test(extracted);
  const html = hasShell
    ? extracted
    : `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
body { margin: 0; font-family: system-ui, -apple-system, "PingFang SC", sans-serif; background: #ffffff; color: #182238; }
</style>
</head>
<body>
${extracted}
</body>
</html>`;

  const doc = new DOMParser().parseFromString(html, "text/html");
  const titleText =
    customName?.trim() ||
    doc.querySelector("title")?.textContent?.trim() ||
    doc.querySelector("h1, h2")?.textContent?.trim().replace(/\s+/g, " ").slice(0, 32) ||
    "粘贴的 HTML 演示文稿";
  const safeName = titleText.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 48);
  const name = /\.html?$/i.test(safeName) ? safeName : `${safeName}.html`;

  const notices: string[] = [];
  if (extracted !== raw.trim()) {
    notices.push("已自动从对话文本中提取 HTML 代码块。");
  }
  const localImages = [...doc.querySelectorAll("img[src],link[href]")].filter(
    (el) => !external(el.getAttribute("src") || el.getAttribute("href") || ""),
  );
  if (localImages.length) {
    notices.push(
      "代码里包含本地相对路径资源；如图片缺失，可在画布中直接点选替换图片。",
    );
  }
  notices.push(...scriptNotices(html));
  return { html, name, notices };
}

export function extractHtmlFragment(raw: string): string {
  const extracted = extractCodeFromMarkdown(raw);
  if (!/<[a-z][\s\S]*>/i.test(extracted)) {
    throw new Error("没有识别到有效的 HTML 片段。");
  }
  const doc = new DOMParser().parseFromString(extracted, "text/html");
  doc
    .querySelectorAll("script, iframe, object, embed, form, base, meta")
    .forEach((el) => el.remove());
  doc.body.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((attr) => {
      if (
        /^on/i.test(attr.name) ||
        (/^(href|src|xlink:href)$/i.test(attr.name) &&
          /^\s*javascript:/i.test(attr.value))
      ) {
        el.removeAttribute(attr.name);
      }
    });
  });
  const inner = doc.body.innerHTML.trim();
  if (!inner) throw new Error("提取后的 HTML 片段为空，请检查粘贴内容。");
  return inner;
}

export async function importFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_FILE)
    throw new Error(
      "文件超过 60 MB，请先减少未使用的图片，或导入单文件 HTML。",
    );
  if (!/\.(html?|zip)$/i.test(file.name))
    throw new Error("请选择 HTML 或 ZIP 文件。");
  if (!/\.zip$/i.test(file.name)) {
    const html = await file.text();
    if (!/<(?:html|body|div|main|section|article|h1|p)\b/i.test(html))
      throw new Error("文件中没有找到可编辑的 HTML 内容。");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const localImages = [...doc.querySelectorAll("img[src],link[href]")].filter(
      (el) =>
        !external(el.getAttribute("src") || el.getAttribute("href") || ""),
    );
    const notices = localImages.length
      ? [
          "这个 HTML 引用了外部文件。如果图片或字体缺失，请直接导入整个文件夹或包含资源的 ZIP。",
        ]
      : [];
    notices.push(...scriptNotices(html));
    return {
      html,
      name: file.name,
      notices,
    };
  }

  const input = new Uint8Array(await file.arrayBuffer());
  let total = 0,
    count = 0;
  const files = unzipSync(input, {
    filter: (entry) => {
      total += entry.originalSize;
      count++;
      if (total > MAX_UNPACKED || count > MAX_ENTRIES)
        throw new Error(
          "ZIP 解压后的资源过多，请只保留需要的 HTML、图片和字体。",
        );
      return !shouldSkipPath(normalizeEntryPath(entry.name));
    },
  });
  return importFilesMap(files, file.name.replace(/\.zip$/i, ""));
}

export async function importDirectoryFiles(
  fileList: FileList | File[],
): Promise<ImportResult> {
  const list = Array.from(fileList);
  if (!list.length) throw new Error("未选择任何文件。");
  const files: Record<string, Uint8Array> = {};
  let total = 0;
  let count = 0;
  let inferredName = "HTML 文件夹";

  for (const file of list) {
    const rel = normalizeEntryPath(
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    );
    if (shouldSkipPath(rel)) continue;
    if (rel.includes("/") && inferredName === "HTML 文件夹") {
      inferredName = rel.slice(0, rel.indexOf("/"));
    }
    count++;
    total += file.size;
    if (total > MAX_UNPACKED || count > MAX_ENTRIES) {
      throw new Error(
        "文件夹资源超过上限（180 MB 或 3000 个文件），请先移除无关目录（如 node_modules）。",
      );
    }
    files[rel] = new Uint8Array(await file.arrayBuffer());
  }
  return importFilesMap(files, inferredName);
}

type WebkitEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      cb: (entries: WebkitEntry[]) => void,
      err?: (e: unknown) => void,
    ) => void;
  };
};

async function readEntryRecursive(
  entry: WebkitEntry,
  files: Record<string, Uint8Array>,
  stats: { total: number; count: number },
): Promise<void> {
  const rel = normalizeEntryPath(entry.fullPath || entry.name);
  if (entry.isFile && entry.file) {
    if (shouldSkipPath(rel)) return;
    const file = await new Promise<File>((resolve, reject) =>
      entry.file!(resolve, reject),
    );
    stats.count++;
    stats.total += file.size;
    if (stats.total > MAX_UNPACKED || stats.count > MAX_ENTRIES) {
      throw new Error(
        "拖入的文件夹资源超过上限（180 MB 或 3000 个文件），请先移除无关目录。",
      );
    }
    files[rel] = new Uint8Array(await file.arrayBuffer());
    return;
  }
  if (entry.isDirectory && entry.createReader) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "__MACOSX") {
      return;
    }
    const reader = entry.createReader();
    while (true) {
      const batch = await new Promise<WebkitEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (!batch.length) break;
      for (const child of batch) {
        await readEntryRecursive(child, files, stats);
      }
    }
  }
}

export async function importDataTransfer(
  dataTransfer: DataTransfer,
): Promise<ImportResult> {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map(
      (item) =>
        (item.webkitGetAsEntry?.() as unknown as WebkitEntry | null) ?? null,
    )
    .filter((entry): entry is WebkitEntry => entry !== null);

  const hasDirectory = entries.some((entry) => entry.isDirectory);
  if (hasDirectory || entries.length > 1) {
    const files: Record<string, Uint8Array> = {};
    const stats = { total: 0, count: 0 };
    for (const entry of entries) {
      await readEntryRecursive(entry, files, stats);
    }
    const rootDir = entries.find((e) => e.isDirectory)?.name || "拖入的项目";
    return importFilesMap(files, rootDir);
  }

  const droppedFiles = Array.from(dataTransfer.files || []);
  if (droppedFiles.length > 1) {
    return importDirectoryFiles(droppedFiles);
  }
  if (droppedFiles.length === 1) {
    return importFile(droppedFiles[0]);
  }
  throw new Error("未检测到可导入的文件或文件夹。");
}
