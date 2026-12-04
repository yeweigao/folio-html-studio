/* Runs inside an opaque-origin sandbox. Communication is through the parent
   window only; imported document scripts never get access to the studio DOM. */
(() => {
  const script = document.currentScript;
  const channel = script.dataset.channel;
  const parentOrigin = script.dataset.parent;
  script.remove();
  const send = (type, payload = {}) =>
    parent.postMessage({ folio: channel, type, ...payload }, parentOrigin);
  let pages = [],
    candidates = [],
    selected = null,
    selectedSet = new Set(),
    slideMode = "page",
    preferredSlideDisplay = "block",
    activeSlideClass = "",
    snapEnabled = true,
    aspectLocked = false,
    pageIndex = 0;
  let undo = [],
    redo = [],
    editing = null,
    drag = null,
    marquee = null,
    hoverEl = null,
    overlay,
    outline,
    hoverBox,
    hoverTag,
    marqueeBox,
    multiLayer,
    overflowLayer,
    handle,
    label,
    style,
    gridLayer,
    guideLayer;
  let nodeSequence = 0,
    insertSequence = 0,
    savedTimer;
  let backgroundTransaction = false;
  let layoutGrids = [],
    gridVisible = true;
  const pageSizes = new Map();
  const documentFonts = new Map();
  let sharedRules = [];
  let graphicTransaction = false;
  let documentColors = [];
  try {
    sharedRules = JSON.parse(
      document.getElementById("folio-shared-styles")?.dataset.rules || "[]",
    );
  } catch {
    /* old documents have no shared rules */
  }
  const chartPalette = [
    "#164be8",
    "#0ea5e9",
    "#10b981",
    "#f59e0b",
    "#ef4444",
    "#8b5cf6",
    "#ec4899",
    "#14b8a6",
  ];
  const normalizeHex = (color, fallback = "#164be8") => {
    if (!color || typeof color !== "string") return fallback;
    const trimmed = color.trim();
    if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
      return (
        "#" +
        trimmed
          .slice(1)
          .split("")
          .map((c) => c + c)
          .join("")
          .toLowerCase()
      );
    }
    const m = trimmed.match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
    if (m) {
      return (
        "#" +
        m
          .slice(1, 4)
          .map((n) => Number(n).toString(16).padStart(2, "0"))
          .join("")
      );
    }
    return fallback;
  };
  const findChartJs = (el) => {
    if (!(el instanceof HTMLCanvasElement)) return null;
    const ChartLib = window.Chart;
    if (!ChartLib) return null;
    try {
      if (typeof ChartLib.getChart === "function") {
        const found = ChartLib.getChart(el);
        if (found) return found;
      }
      if (ChartLib.instances) {
        const list = Array.isArray(ChartLib.instances)
          ? ChartLib.instances
          : Object.values(ChartLib.instances);
        const found = list.find((inst) => inst && inst.canvas === el);
        if (found) return found;
      }
    } catch {
      /* ignore non-ChartJS canvases */
    }
    return null;
  };
  const findECharts = (el) => {
    if (!(el instanceof HTMLElement)) return null;
    const lib = window.echarts;
    if (!lib || typeof lib.getInstanceByDom !== "function") return null;
    try {
      return lib.getInstanceByDom(el) || null;
    } catch {
      return null;
    }
  };
  const detectSvgBarChart = (el) => {
    if (!(el instanceof SVGSVGElement) || el.matches(".cn-brand-graphic"))
      return null;
    const vb = el.viewBox?.baseVal;
    const svgW = vb && vb.width ? vb.width : el.getBoundingClientRect().width || 400;
    const svgH = vb && vb.height ? vb.height : el.getBoundingClientRect().height || 260;
    const rects = [...el.querySelectorAll("rect")].filter((r) => {
      if (r.closest("defs,clipPath,mask")) return false;
      const w = parseFloat(r.getAttribute("width") || "0");
      const h = parseFloat(r.getAttribute("height") || "0");
      if (w <= 2 || h <= 2) return false;
      if (w > svgW * 0.85 && h > svgH * 0.85) return false;
      return true;
    });
    if (rects.length < 2 || rects.length > 24) return null;
    const texts = [...el.querySelectorAll("text")].filter((t) =>
      t.textContent.trim(),
    );
    const numTexts = texts.filter((t) =>
      /^-?\$?¥?€?\d[\d,.]*%?$/.test(t.textContent.trim()),
    );
    const labelTexts = texts.filter(
      (t) => !/^-?\$?¥?€?\d[\d,.]*%?$/.test(t.textContent.trim()),
    );
    if (!numTexts.length && !rects.every((r) => r.hasAttribute("data-value")))
      return null;
    // Determine orientation: vertical bars share similar bottom (y + height)
    const bottoms = rects.map(
      (r) =>
        parseFloat(r.getAttribute("y") || "0") +
        parseFloat(r.getAttribute("height") || "0"),
    );
    const lefts = rects.map((r) => parseFloat(r.getAttribute("x") || "0"));
    const verticalSpread = Math.max(...bottoms) - Math.min(...bottoms);
    const horizontalSpread = Math.max(...lefts) - Math.min(...lefts);
    const vertical = verticalSpread <= horizontalSpread + 6;
    const items = rects.map((rect, idx) => {
      const rx = parseFloat(rect.getAttribute("x") || "0");
      const ry = parseFloat(rect.getAttribute("y") || "0");
      const rw = parseFloat(rect.getAttribute("width") || "0");
      const rh = parseFloat(rect.getAttribute("height") || "0");
      const cx = rx + rw / 2;
      const cy = ry + rh / 2;
      const nearest = (pool) => {
        let best = null,
          bestDist = Infinity;
        pool.forEach((node) => {
          const tx = parseFloat(node.getAttribute("x") || "0");
          const ty = parseFloat(node.getAttribute("y") || "0");
          const dist = vertical
            ? Math.abs(tx - cx) + Math.abs(ty - ry) * 0.3
            : Math.abs(ty - cy) + Math.abs(tx - (rx + rw)) * 0.3;
          if (dist < bestDist) {
            bestDist = dist;
            best = node;
          }
        });
        return best;
      };
      const valNode = nearest(numTexts);
      const lblNode = nearest(labelTexts);
      const rawVal =
        rect.getAttribute("data-value") ||
        (valNode ? valNode.textContent.trim() : "");
      const parsedVal = Number.parseFloat(rawVal.replace(/[^0-9.-]/g, ""));
      const fallbackVal = Math.round(vertical ? rh : rw);
      return {
        rect,
        valNode,
        lblNode,
        label:
          rect.getAttribute("data-label") ||
          lblNode?.textContent.trim() ||
          `项目 ${idx + 1}`,
        value: Number.isFinite(parsedVal) ? parsedVal : fallbackVal,
        suffix: rawVal.includes("%") ? "%" : "",
        prefix: rawVal.match(/^[$¥€]/)?.[0] || "",
        baseline: vertical ? ry + rh : rx,
        size: vertical ? rh : rw,
      };
    });
    const maxSize = Math.max(...items.map((it) => it.size), 1);
    const maxVal = Math.max(...items.map((it) => Math.abs(it.value)), 1);
    return {
      vertical,
      items,
      maxSize: Math.max(maxSize, vertical ? svgH * 0.65 : svgW * 0.65),
      scaleRatio: maxSize / maxVal,
    };
  };
  const detectCssBarChart = (el) => {
    if (!(el instanceof HTMLElement) || el.matches("table,tbody,tr,td,th"))
      return null;
    if (el.dataset.folioCssChart === "1" || el.children.length >= 2) {
      const bars = [...el.querySelectorAll("[style*='width:'],[style*='width :'],[data-bar-value]")].filter(
        (node) => {
          const w = node.style.width || "";
          return (
            (/%$/.test(w) && parseFloat(w) > 0 && parseFloat(w) <= 100) ||
            node.hasAttribute("data-bar-value")
          );
        },
      );
      if (bars.length < 2 || bars.length > 20) return null;
      // Avoid matching outer page/section containers that accidentally contain bars far down
      const rows = bars
        .map((bar) => bar.parentElement?.parentElement || bar.parentElement)
        .filter(Boolean);
      const common = rows.every((r) => el.contains(r));
      if (!common) return null;
      const ownDirectText = [...el.childNodes].some(
        (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim(),
      );
      if (ownDirectText) return null;
      const items = bars.map((bar, idx) => {
        const row =
          bars.length > 1 && bar.parentElement && !bar.parentElement.contains(bars[(idx + 1) % bars.length])
            ? bar.parentElement.parentElement &&
              !bar.parentElement.parentElement.contains(bars[(idx + 1) % bars.length])
              ? bar.parentElement.parentElement
              : bar.parentElement
            : bar.parentElement;
        const textNodes = [];
        if (row) {
          const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (n.textContent.trim()) textNodes.push(n);
          }
        }
        const valTextNode = textNodes.find((n) =>
          /^-?\d+(?:\.\d+)?\s*%?$/.test(n.textContent.trim()),
        );
        const labelTextNode = textNodes.find((n) => n !== valTextNode);
        const rawPct = parseFloat(bar.style.width || "0");
        const rawVal = bar.getAttribute("data-bar-value") || valTextNode?.textContent.trim() || `${rawPct}`;
        const value = Number.parseFloat(rawVal.replace(/[^0-9.-]/g, ""));
        return {
          bar,
          valTextNode,
          labelTextNode,
          label: labelTextNode?.textContent.trim() || `项目 ${idx + 1}`,
          value: Number.isFinite(value) ? value : rawPct,
          isPercent: rawVal.includes("%") || !valTextNode,
        };
      });
      return { items };
    }
    return null;
  };
  const readChartData = (el) => {
    const chartJs = findChartJs(el);
    if (chartJs) {
      const cfg = chartJs.config || {};
      const type = cfg.type || "bar";
      const labels = (chartJs.data?.labels || []).map((v) => String(v ?? ""));
      const series = (chartJs.data?.datasets || []).map((ds, i) => ({
        name: ds.label || `系列 ${i + 1}`,
        values: (ds.data || []).map((v) =>
          typeof v === "number" ? v : Number(v?.y ?? v) || 0,
        ),
        color: normalizeHex(
          Array.isArray(ds.backgroundColor)
            ? ds.backgroundColor[0]
            : ds.backgroundColor || ds.borderColor,
          chartPalette[i % chartPalette.length],
        ),
      }));
      return {
        engine: "chartjs",
        chartType: type,
        title: cfg.options?.plugins?.title?.text || "",
        labels,
        series,
        canChangeType: ["bar", "line", "pie", "doughnut", "radar", "polarArea"].includes(
          type,
        ),
      };
    }
    const echartsInst = findECharts(el);
    if (echartsInst) {
      try {
        const opt = echartsInst.getOption() || {};
        const rawSeries = Array.isArray(opt.series) ? opt.series : [];
        if (!rawSeries.length) return null;
        const firstType = rawSeries[0].type || "bar";
        let labels = [];
        if (firstType === "pie") {
          labels = (rawSeries[0].data || []).map((d, i) =>
            typeof d === "object" && d ? String(d.name ?? `项 ${i + 1}`) : `项 ${i + 1}`,
          );
        } else {
          const xData = opt.xAxis?.[0]?.data;
          const yData = opt.yAxis?.[0]?.data;
          labels = (Array.isArray(xData) ? xData : Array.isArray(yData) ? yData : []).map(
            String,
          );
        }
        const series = rawSeries.map((s, i) => ({
          name: s.name || `系列 ${i + 1}`,
          values: (s.data || []).map((d) =>
            typeof d === "number" ? d : Number(d?.value ?? d) || 0,
          ),
          color: normalizeHex(
            s.itemStyle?.color || s.color,
            chartPalette[i % chartPalette.length],
          ),
        }));
        if (!labels.length && series[0]) {
          labels = series[0].values.map((_, i) => `项 ${i + 1}`);
        }
        return {
          engine: "echarts",
          chartType: firstType,
          title: opt.title?.[0]?.text || "",
          labels,
          series,
          canChangeType: ["bar", "line", "pie"].includes(firstType),
        };
      } catch {
        return null;
      }
    }
    const svgChart = detectSvgBarChart(el);
    if (svgChart) {
      const firstFill = svgChart.items[0]?.rect.getAttribute("fill") || "#164be8";
      return {
        engine: "svg-bar",
        chartType: "bar",
        labels: svgChart.items.map((it) => it.label),
        series: [
          {
            name: "数值",
            values: svgChart.items.map((it) => it.value),
            color: normalizeHex(firstFill, "#164be8"),
          },
        ],
        canChangeType: false,
      };
    }
    const cssChart = detectCssBarChart(el);
    if (cssChart) {
      const firstBg = getComputedStyle(cssChart.items[0].bar).backgroundColor;
      return {
        engine: "css-bar",
        chartType: "bar",
        labels: cssChart.items.map((it) => it.label),
        series: [
          {
            name: "数值",
            values: cssChart.items.map((it) => it.value),
            color: normalizeHex(firstBg, "#164be8"),
          },
        ],
        canChangeType: false,
      };
    }
    return null;
  };
  const ensureChartRestoreScript = () => {
    let restore = document.getElementById("folio-chart-restore");
    if (!restore) {
      restore = document.createElement("script");
      restore.id = "folio-chart-restore";
      restore.textContent = `(() => {
        const applyAll = () => {
          document.querySelectorAll("[data-folio-chart-data]").forEach((el) => {
            try {
              const model = JSON.parse(el.dataset.folioChartData || "null");
              if (!model) return;
              if (model.engine === "chartjs" && window.Chart) {
                const inst = window.Chart.getChart?.(el) || Object.values(window.Chart.instances || {}).find(c => c && c.canvas === el);
                if (!inst) return;
                if (model.chartType && inst.config.type !== model.chartType) inst.config.type = model.chartType;
                inst.data.labels = model.labels;
                const isRadial = ["pie","doughnut","polarArea"].includes(inst.config.type);
                const palette = ["#164be8","#0ea5e9","#10b981","#f59e0b","#ef4444","#8b5cf6","#ec4899","#14b8a6"];
                inst.data.datasets = model.series.map((s, i) => ({
                  ...(inst.data.datasets[i] || {}),
                  label: s.name,
                  data: s.values,
                  backgroundColor: isRadial ? model.labels.map((_, j) => palette[j % palette.length]) : (s.color || palette[i % palette.length]),
                  borderColor: isRadial ? "#ffffff" : (s.color || palette[i % palette.length]),
                }));
                inst.update("none");
              } else if (model.engine === "echarts" && window.echarts) {
                const inst = window.echarts.getInstanceByDom?.(el);
                if (!inst) return;
                const isPie = model.chartType === "pie";
                inst.setOption(isPie ? {
                  series: [{ type: "pie", name: model.series[0]?.name || "", data: model.labels.map((name, idx) => ({ name, value: model.series[0]?.values[idx] ?? 0 })) }]
                } : {
                  xAxis: { data: model.labels },
                  series: model.series.map(s => ({ type: model.chartType || "bar", name: s.name, data: s.values, itemStyle: s.color ? { color: s.color } : undefined }))
                });
              }
            } catch {}
          });
        };
        if (document.readyState === "complete") setTimeout(applyAll, 60);
        else window.addEventListener("load", () => setTimeout(applyAll, 80), { once: true });
      })();`;
      document.body.append(restore);
    }
  };
  const applyChartData = (el, model) => {
    if (!model) return false;
    const chartJs = findChartJs(el);
    if (chartJs) {
      const nextType = model.chartType || chartJs.config.type || "bar";
      if (chartJs.config.type !== nextType) {
        chartJs.config.type = nextType;
      }
      const isRadial = ["pie", "doughnut", "polarArea"].includes(nextType);
      chartJs.data.labels = [...model.labels];
      chartJs.data.datasets = model.series.map((s, i) => {
        const prev = chartJs.data.datasets[i] || {};
        const color = s.color || chartPalette[i % chartPalette.length];
        return {
          ...prev,
          label: s.name,
          data: s.values.map((v) => Number(v) || 0),
          backgroundColor: isRadial
            ? model.labels.map((_, j) => chartPalette[j % chartPalette.length])
            : color,
          borderColor: isRadial ? "#ffffff" : color,
        };
      });
      if (model.title !== undefined && chartJs.options?.plugins?.title) {
        chartJs.options.plugins.title.text = model.title;
      }
      chartJs.update("none");
      el.dataset.folioChartData = JSON.stringify({ ...model, engine: "chartjs" });
      ensureChartRestoreScript();
      return true;
    }
    const echartsInst = findECharts(el);
    if (echartsInst) {
      const nextType = model.chartType || "bar";
      if (nextType === "pie") {
        const first = model.series[0] || { name: "数据", values: [] };
        echartsInst.setOption({
          xAxis: { show: false },
          yAxis: { show: false },
          series: [
            {
              type: "pie",
              name: first.name,
              data: model.labels.map((name, idx) => ({
                name,
                value: Number(first.values[idx]) || 0,
              })),
            },
          ],
        });
      } else {
        echartsInst.setOption({
          xAxis: { show: true, type: "category", data: [...model.labels] },
          yAxis: { show: true, type: "value" },
          series: model.series.map((s) => ({
            type: nextType,
            name: s.name,
            data: s.values.map((v) => Number(v) || 0),
            itemStyle: s.color ? { color: s.color } : undefined,
          })),
        });
      }
      el.dataset.folioChartData = JSON.stringify({ ...model, engine: "echarts" });
      ensureChartRestoreScript();
      return true;
    }
    const svgChart = detectSvgBarChart(el);
    if (svgChart) {
      const series = model.series[0];
      if (!series) return false;
      const maxVal = Math.max(
        ...series.values.map((v) => Math.abs(Number(v) || 0)),
        1,
      );
      svgChart.items.forEach((item, idx) => {
        if (idx >= series.values.length) return;
        const val = Number(series.values[idx]) || 0;
        const lbl = model.labels[idx] ?? item.label;
        const size = Math.max(4, (Math.abs(val) / maxVal) * svgChart.maxSize);
        if (svgChart.vertical) {
          item.rect.setAttribute("height", String(Math.round(size)));
          item.rect.setAttribute("y", String(Math.round(item.baseline - size)));
          if (item.valNode) {
            item.valNode.setAttribute("y", String(Math.round(item.baseline - size - 8)));
          }
        } else {
          item.rect.setAttribute("width", String(Math.round(size)));
        }
        item.rect.setAttribute("data-value", String(val));
        item.rect.setAttribute("data-label", lbl);
        if (series.color) item.rect.setAttribute("fill", series.color);
        if (item.valNode)
          item.valNode.textContent = `${item.prefix}${val}${item.suffix}`;
        if (item.lblNode) item.lblNode.textContent = lbl;
      });
      return true;
    }
    const cssChart = detectCssBarChart(el);
    if (cssChart) {
      const series = model.series[0];
      if (!series) return false;
      const maxVal = Math.max(
        ...series.values.map((v) => Math.abs(Number(v) || 0)),
        1,
      );
      cssChart.items.forEach((item, idx) => {
        if (idx >= series.values.length) return;
        const val = Number(series.values[idx]) || 0;
        const lbl = model.labels[idx] ?? item.label;
        const pct = item.isPercent
          ? clip(val, 0, 100)
          : clip((Math.abs(val) / maxVal) * 100, 2, 100);
        item.bar.style.width = `${Math.round(pct * 10) / 10}%`;
        item.bar.setAttribute("data-bar-value", String(val));
        if (series.color) item.bar.style.backgroundColor = series.color;
        if (item.valTextNode)
          item.valTextNode.textContent = item.isPercent ? `${val}%` : String(val);
        if (item.labelTextNode) item.labelTextNode.textContent = lbl;
      });
      return true;
    }
    return false;
  };
  const findNearestTable = (el) =>
    el ? (el.tagName === "TABLE" ? el : el.closest("table")) : null;
  const readTableData = (table) => {
    if (!table) return null;
    const trs = [...table.querySelectorAll("tr")];
    if (!trs.length) return null;
    const firstCells = [...trs[0].children].filter((c) =>
      /^(TH|TD)$/.test(c.tagName),
    );
    const hasHeader =
      table.querySelector("thead") || firstCells.every((c) => c.tagName === "TH");
    const headers = hasHeader
      ? firstCells.map((c) => c.textContent.trim())
      : firstCells.map((_, i) => `列 ${i + 1}`);
    const bodyTrs = hasHeader ? trs.slice(1) : trs;
    const rows = bodyTrs.map((tr) =>
      [...tr.children]
        .filter((c) => /^(TH|TD)$/.test(c.tagName))
        .map((c) => c.textContent.trim()),
    );
    return { headers, rows };
  };
  const applyTableData = (table, model) => {
    if (!table || !model) return false;
    const thead = table.querySelector("thead");
    const tbody = table.querySelector("tbody") || table;
    const existingTrs = [...table.querySelectorAll("tr")];
    const hasHeader =
      !!thead ||
      (existingTrs[0] &&
        [...existingTrs[0].children].every((c) => c.tagName === "TH"));
    const sampleThClass = table.querySelector("th")?.className || "";
    const sampleTdClass = table.querySelector("td")?.className || "";
    const sampleTrClass = existingTrs[hasHeader ? 1 : 0]?.className || "";
    if (hasHeader) {
      const headerRow = thead?.querySelector("tr") || existingTrs[0];
      if (headerRow) {
        headerRow.replaceChildren(
          ...model.headers.map((text) => {
            const th = document.createElement("th");
            if (sampleThClass) th.className = sampleThClass;
            th.textContent = text;
            return th;
          }),
        );
      }
    }
    const bodyTarget = thead ? tbody : table;
    const existingBodyRows = thead
      ? [...tbody.querySelectorAll("tr")]
      : hasHeader
        ? existingTrs.slice(1)
        : existingTrs;
    existingBodyRows.forEach((r) => r.remove());
    model.rows.forEach((cells) => {
      const tr = document.createElement("tr");
      if (sampleTrClass) tr.className = sampleTrClass;
      cells.forEach((text) => {
        const td = document.createElement("td");
        if (sampleTdClass) td.className = sampleTdClass;
        td.textContent = text;
        tr.append(td);
      });
      bodyTarget.append(tr);
    });
    return true;
  };
  const kindOf = (el) => {
    if (
      el.dataset?.folioCssChart === "1" ||
      el.dataset?.folioSvgChart === "1" ||
      findChartJs(el) ||
      findECharts(el)
    )
      return "chart";
    if (el instanceof SVGSVGElement) return "graphic";
    if (el.tagName === "TABLE") return "table";
    if (el.tagName === "IMG" || getComputedStyle(el).backgroundImage !== "none")
      return "image";
    if (
      el.dataset?.folioVisualBox === "1" ||
      el.dataset?.folioContainer === "1"
    )
      return "container";
    return el.textContent.trim() ? "text" : "shape";
  };
  const firstFont = (family) =>
    family
      .split(",")[0]
      .trim()
      .replace(/^["']|["']$/g, "")
      .toLowerCase();
  const originalData = (el) => {
    try {
      return JSON.parse(el.dataset.folioOriginal || "{}");
    } catch {
      return {};
    }
  };
  const rememberFont = (family, embedded = false) => {
    if (!family) return;
    const key = firstFont(family);
    const previous = documentFonts.get(key);
    documentFonts.set(key, {
      family: previous?.family || family,
      embedded: embedded || previous?.embedded || false,
    });
  };
  const readDocumentFonts = () => {
    document.fonts.forEach((face) =>
      rememberFont(face.family.replace(/^["']|["']$/g, ""), true),
    );
    candidates
      .filter((el) => kindOf(el) === "text")
      .forEach((el) => {
        rememberFont(
          originalData(el).fontFamily || getComputedStyle(el).fontFamily,
        );
        rememberFont(getComputedStyle(el).fontFamily);
      });
  };
  const originalBodyStyle = document.body.getAttribute("style");
  const runtimeId = "data-folio-runtime";
  const skip = (el) => el.closest(`[${runtimeId}],script,style,noscript,head`);
  const clip = (n, a, b) => Math.max(a, Math.min(b, n));
  const rgbaToHex = (value) => {
    const m = value.match(/rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/);
    return m
      ? "#" +
          m
            .slice(1, 4)
            .map((n) => Number(n).toString(16).padStart(2, "0"))
            .join("")
      : "#ffffff";
  };
  const parseCssColor = (value) => {
    const match = value.match(/rgba?\(([^)]+)\)/i);
    if (!match) return null;
    const parts = match[1].replace(/,/g, " ").replace(/\//g, " ").trim().split(/\s+/);
    if (parts.length < 3) return null;
    const channel = (part) => {
      const number = Number.parseFloat(part);
      return Number.isFinite(number)
        ? Math.max(0, Math.min(255, Math.round(part.includes("%") ? number * 2.55 : number)))
        : 0;
    };
    const rgb = parts.slice(0, 3).map(channel);
    const alpha = parts[3] ? Number.parseFloat(parts[3]) * (parts[3].includes("%") ? 0.01 : 1) : 1;
    return { rgb, alpha: Number.isFinite(alpha) ? alpha : 1 };
  };
  const scanDocumentColors = () => {
    const scores = new Map();
    const add = (cssValue, weight) => {
      const values = cssValue.match(/rgba?\([^)]+\)/gi) || [];
      values.forEach((value) => {
        const parsed = parseCssColor(value);
        if (!parsed || parsed.alpha < 0.16) return;
        const [red, green, blue] = parsed.rgb;
        const maximum = Math.max(red, green, blue),
          minimum = Math.min(red, green, blue);
        const saturation = maximum === 0 ? 0 : (maximum - minimum) / maximum;
        if (saturation < 0.12 || maximum > 247 || maximum < 22) return;
        const hex = `#${parsed.rgb.map((part) => part.toString(16).padStart(2, "0")).join("")}`;
        scores.set(hex, (scores.get(hex) || 0) + weight * parsed.alpha);
      });
    };
    pages.forEach((page) => {
      [page, ...page.querySelectorAll("*")].forEach((el) => {
        if (!(el instanceof HTMLElement || el instanceof SVGElement) || skip(el)) return;
        const computed = getComputedStyle(el);
        if (computed.display === "none" || computed.visibility === "hidden" || Number(computed.opacity) === 0) return;
        add(computed.backgroundColor, 2.4);
        add(computed.color, 0.75);
        add(computed.borderTopColor, 0.24);
        add(computed.backgroundImage, 0.45);
        if (el instanceof SVGElement) {
          add(computed.fill, 1.1);
          add(computed.stroke, 0.6);
        }
      });
    });
    return [...scores.entries()]
      .sort((first, second) => second[1] - first[1])
      .slice(0, 8)
      .map(([color]) => color);
  };
  const pageFor = (el) => pages.find((p) => p === el || p.contains(el));
  const ruleData = (el) => {
    try {
      return JSON.parse(el.dataset.folioOverrides || "{}");
    } catch {
      return {};
    }
  };
  const backgroundProperties = [
    "background-image",
    "background-size",
    "background-position",
    "background-repeat",
  ];
  const readBackground = (page) => {
    try {
      return JSON.parse(page.dataset.folioBackground || "null");
    } catch {
      return null;
    }
  };
  const backgroundInfo = (page) => {
    const value = page && readBackground(page);
    if (!value) return null;
    const opacity = Number(value.opacity ?? 30);
    return {
      id: value.id || "custom",
      label: value.label || "页面底纹",
      opacity: Math.round(Number.isFinite(opacity) ? Math.max(0, Math.min(100, opacity)) : 30),
      fit: value.fit === "contain" ? "contain" : "cover",
    };
  };
  const cssLayers = (value) => {
    const layers = [];
    let start = 0,
      depth = 0,
      quote = "";
    for (let i = 0; i < value.length; i++) {
      const char = value[i];
      if (quote) {
        if (char === "\\") i++;
        else if (char === quote) quote = "";
        continue;
      }
      if (char === "'" || char === '"') quote = char;
      else if (char === "(") depth++;
      else if (char === ")") depth--;
      else if (char === "," && depth === 0) {
        layers.push(value.slice(start, i).trim());
        start = i + 1;
      }
    }
    const last = value.slice(start).trim();
    if (last) layers.push(last);
    return layers;
  };
  const captureBackgroundStyles = (page) =>
    Object.fromEntries(
      backgroundProperties.map((property) => [
        property,
        {
          value: page.style.getPropertyValue(property),
          priority: page.style.getPropertyPriority(property),
        },
      ]),
    );
  const setBackgroundStyle = (page, property, value) =>
    page.style.setProperty(property, value, "important");
  const backgroundUrl = (source) => `url("${source}")`;
  const xmlEscape = (value) =>
    value
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;");
  const imageLayer = (source, opacity, page) => {
    const rect = page.getBoundingClientRect(),
      size = pageSizes.get(page) || {
        width: rect.width || 794,
        height: rect.height || 1123,
      },
      ratio = Math.max(0.1, Math.min(5, size.width / size.height));
    const width = 1000,
      height = Math.round(width / ratio),
      svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" data-folio-background-layer="1"><image x="0" y="0" width="${width}" height="${height}" href="${xmlEscape(source)}" preserveAspectRatio="xMidYMid slice" opacity="${Math.max(0, Math.min(100, opacity)) / 100}"/></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };
  const updateLayerOpacity = (url, opacity) => {
    const comma = url.indexOf(",");
    if (!url.startsWith("data:image/svg+xml") || comma < 0) return url;
    try {
      const svg = decodeURIComponent(url.slice(comma + 1));
      if (!svg.includes('data-folio-background-layer="1"')) return url;
      const updated = svg.replace(
        /(<image\b[^>]*\bopacity=")[^"]*(")/,
        `$1${Math.max(0, Math.min(100, opacity)) / 100}$2`,
      );
      return `${url.slice(0, comma + 1)}${encodeURIComponent(updated)}`;
    } catch {
      return url;
    }
  };
  const firstBackgroundUrl = (value) => {
    const match = value.match(/url\((?:"([^"]*)"|'([^']*)'|([^)]*))\)/i);
    return match ? match[1] || match[2] || match[3].trim() : "";
  };
  const applyPageBackground = (page, value) => {
    const previous = readBackground(page),
      original = previous?.original || captureBackgroundStyles(page),
      computed = getComputedStyle(page),
      currentImages = previous
        ? cssLayers(page.style.getPropertyValue("background-image")).slice(1)
        : computed.backgroundImage === "none"
          ? []
          : cssLayers(computed.backgroundImage),
      currentSizes = previous
        ? cssLayers(page.style.getPropertyValue("background-size")).slice(1)
        : computed.backgroundImage === "none"
          ? []
          : cssLayers(computed.backgroundSize),
      currentPositions = previous
        ? cssLayers(page.style.getPropertyValue("background-position")).slice(1)
        : computed.backgroundImage === "none"
          ? []
          : cssLayers(computed.backgroundPosition),
      currentRepeats = previous
        ? cssLayers(page.style.getPropertyValue("background-repeat")).slice(1)
        : computed.backgroundImage === "none"
          ? []
          : cssLayers(computed.backgroundRepeat),
      opacity = Math.max(0, Math.min(100, Number(value.opacity ?? 30)));
    const source = imageLayer(value.src, opacity, page),
      images = [backgroundUrl(source), ...currentImages],
      sizes = [value.fit === "contain" ? "contain" : "cover", ...currentSizes],
      positions = ["center", ...currentPositions],
      repeats = ["no-repeat", ...currentRepeats];
    setBackgroundStyle(page, "background-image", images.join(", "));
    setBackgroundStyle(page, "background-size", sizes.join(", "));
    setBackgroundStyle(page, "background-position", positions.join(", "));
    setBackgroundStyle(page, "background-repeat", repeats.join(", "));
    page.dataset.folioBackground = JSON.stringify({
      id: value.id || "custom",
      label: value.label || "页面底纹",
      opacity,
      fit: value.fit === "contain" ? "contain" : "cover",
      original,
    });
  };
  const updatePageBackground = (page, patch) => {
    const background = readBackground(page);
    if (!background) return;
    if (patch.opacity !== undefined) {
      const layers = cssLayers(page.style.getPropertyValue("background-image"));
      const source = updateLayerOpacity(
        firstBackgroundUrl(layers[0] || ""),
        patch.opacity,
      );
      if (source) {
        layers[0] = backgroundUrl(source);
        setBackgroundStyle(page, "background-image", layers.join(", "));
      }
      background.opacity = Math.max(0, Math.min(100, Number(patch.opacity)));
    }
    if (patch.fit !== undefined) {
      const layers = cssLayers(page.style.getPropertyValue("background-size"));
      layers[0] = patch.fit === "contain" ? "contain" : "cover";
      setBackgroundStyle(page, "background-size", layers.join(", "));
      background.fit = patch.fit === "contain" ? "contain" : "cover";
    }
    page.dataset.folioBackground = JSON.stringify(background);
  };
  const removePageBackground = (page) => {
    const background = readBackground(page);
    if (!background) return;
    backgroundProperties.forEach((property) => {
      const original = background.original?.[property];
      if (original?.value)
        page.style.setProperty(property, original.value, original.priority || "");
      else page.style.removeProperty(property);
    });
    delete page.dataset.folioBackground;
  };
  const serialize = () => {
    const doc = document.documentElement.cloneNode(true);
    let charset = doc.querySelector("meta[charset]");
    if (!charset) {
      charset = document.createElement("meta");
      doc.querySelector("head").prepend(charset);
    }
    charset.setAttribute("charset", "utf-8");
    doc.querySelectorAll(`[${runtimeId}]`).forEach((el) => el.remove());
    doc.querySelectorAll("[contenteditable]").forEach((el) => {
      if (el.hasAttribute("data-folio-editing")) {
        const old = el.getAttribute("data-folio-editing");
        if (old === "") el.removeAttribute("contenteditable");
        else el.setAttribute("contenteditable", old);
        el.removeAttribute("data-folio-editing");
      }
    });
    doc
      .querySelectorAll("[data-folio-hidden]")
      .forEach((el) => el.removeAttribute("data-folio-hidden"));
    doc
      .querySelectorAll(
        "[data-folio-measuring],[data-folio-chrome-hidden],[data-folio-force-display],[data-folio-text-editing]",
      )
      .forEach((el) => {
        el.removeAttribute("data-folio-measuring");
        el.removeAttribute("data-folio-chrome-hidden");
        el.removeAttribute("data-folio-force-display");
        el.removeAttribute("data-folio-text-editing");
      });
    const body = doc.querySelector("body");
    if (originalBodyStyle === null) body.removeAttribute("style");
    else body.setAttribute("style", originalBodyStyle);
    doc
      .querySelectorAll("meta[data-folio-csp],base[data-folio-base]")
      .forEach((el) => el.remove());
    return "<!DOCTYPE html>\n" + doc.outerHTML;
  };
  const checkpoint = () => {
    const snapshot = serialize();
    if (undo.at(-1) !== snapshot) undo.push(snapshot);
    if (undo.length > 35) undo.shift();
    while (
      undo.length > 1 &&
      undo.reduce((sum, item) => sum + item.length, 0) > 32 * 1024 * 1024
    )
      undo.shift();
    redo = [];
  };
  const commit = () => {
    updateOutline();
    emitState();
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => send("snapshot", { html: serialize() }), 180);
  };
  const rebuildRules = () => {
    let css = "";
    document.querySelectorAll("[data-folio-overrides]").forEach((el) => {
      const d = ruleData(el);
      const rules = Object.entries(d.styles || {})
        .map(([key, value]) => `${key}:${value}!important;`)
        .join("");
      const move =
        d.dx || d.dy
          ? `transform:translate(${d.dx || 0}px,${d.dy || 0}px) ${d.baseTransform || ""}!important;`
          : "";
      css += `[data-folio-id="${el.dataset.folioId}"]{${rules}${move}}\n`;
      if (d.graphicStyles)
        css += `[data-folio-id="${el.dataset.folioId}"] .cn-brand-ink{${Object.entries(
          d.graphicStyles,
        )
          .map(([key, value]) => `${key}:${value}!important;`)
          .join("")}}\n`;
    });
    let persisted = document.getElementById("folio-persistent-styles");
    if (!persisted) {
      persisted = document.createElement("style");
      persisted.id = "folio-persistent-styles";
      document.head.append(persisted);
    }
    persisted.textContent = css;
    let shared = document.getElementById("folio-shared-styles");
    if (!shared) {
      shared = document.createElement("style");
      shared.id = "folio-shared-styles";
    }
    shared.dataset.rules = JSON.stringify(sharedRules);
    shared.textContent = sharedRules
      .map(
        (rule) =>
          `${rule.selector}${rule.graphic ? " .cn-brand-ink" : ""}{${Object.entries(
            rule.styles,
          )
            .map(([key, value]) => `${key}:${value}!important;`)
            .join("")}}`,
      )
      .join("\n");
    persisted.before(shared);
  };
  const apply = (el, patch) => {
    const d = ruleData(el);
    if (patch.styles) d.styles = { ...d.styles, ...patch.styles };
    Object.entries(patch).forEach(([key, value]) => {
      if (key !== "styles") d[key] = value;
    });
    el.dataset.folioOverrides = JSON.stringify(d);
    rebuildRules();
  };
  const assignNodes = (onlyPage = null) => {
    const targetPages = onlyPage ? [onlyPage] : pages;
    candidates = onlyPage
      ? candidates.filter((el) => el.isConnected && pageFor(el) !== onlyPage)
      : [];
    const used = new Set(
      [...document.querySelectorAll("[data-folio-id]")].map(
        (el) => el.dataset.folioId,
      ),
    );
    const styleKeys = new Map();
    document
      .querySelectorAll("[data-folio-style]")
      .forEach((el) =>
        styleKeys.set(el.dataset.folioStyleSignature, el.dataset.folioStyle),
      );
    let styleSequence = Math.max(
      0,
      ...[...styleKeys.values()].map((value) => Number(value.slice(1)) || 0),
    );
    const isTransparentColor = (color) => {
      if (!color || color === "transparent") return true;
      const parsed = parseCssColor(color);
      return !parsed || parsed.alpha < 0.02;
    };
    const hasVisibleBorder = (cs) => {
      const sides = [
        [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
        [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
        [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
        [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor],
      ];
      let visible = 0;
      for (const [w, st, col] of sides) {
        if (parseFloat(w) >= 1 && st && st !== "none" && !isTransparentColor(col))
          visible++;
      }
      return visible >= 2;
    };
    targetPages.forEach((page) => {
      page.dataset.folioPageKey ||= `p${pages.indexOf(page) + 1}`;
      const pageRect = page.getBoundingClientRect();
      const pageBg = getComputedStyle(page).backgroundColor;
      page.querySelectorAll("*").forEach((el) => {
        if (
          !(el instanceof HTMLElement || el instanceof SVGSVGElement) ||
          skip(el) ||
          (el.closest("svg") && !(el instanceof SVGSVGElement)) ||
          (el.closest("[_echarts_instance_]") && !el.hasAttribute("_echarts_instance_"))
        )
          return;
        const cs = getComputedStyle(el),
          rect = el.getBoundingClientRect();
        const directText = [...el.childNodes].some(
          (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim(),
        );
        const semanticText = /^(H[1-6]|P|LI|TD|TH|BLOCKQUOTE|FIGCAPTION)$/.test(
          el.tagName,
        );
        const picture =
          el.tagName === "IMG" ||
          el instanceof SVGSVGElement ||
          cs.backgroundImage !== "none";
        const isSvgChart = el instanceof SVGSVGElement && !!detectSvgBarChart(el);
        const isCssChart =
          !(el instanceof SVGSVGElement) &&
          (el.dataset.folioCssChart === "1" || !!detectCssBarChart(el));
        if (isSvgChart) el.dataset.folioSvgChart = "1";
        else if (el instanceof SVGSVGElement) delete el.dataset.folioSvgChart;
        if (isCssChart) el.dataset.folioCssChart = "1";
        const chartOrTable =
          el.tagName === "TABLE" ||
          !!findChartJs(el) ||
          !!findECharts(el) ||
          (el instanceof HTMLCanvasElement && rect.width > 60 && rect.height > 40) ||
          isCssChart;
        const shape =
          el.children.length === 0 &&
          cs.backgroundColor !== "rgba(0, 0, 0, 0)" &&
          rect.width > 8 &&
          rect.height > 8;
        const isVisualBox =
          el instanceof HTMLElement &&
          !directText &&
          !semanticText &&
          !picture &&
          !chartOrTable &&
          !shape &&
          !/^(TABLE|THEAD|TBODY|TFOOT|TR|TD|TH|UL|OL|LI|NAV|SCRIPT|STYLE)$/i.test(
            el.tagName,
          ) &&
          cs.display !== "inline" &&
          rect.width >= 28 &&
          rect.height >= 24 &&
          !(
            pageRect.width > 0 &&
            pageRect.height > 0 &&
            rect.width >= pageRect.width * 0.94 &&
            rect.height >= pageRect.height * 0.94
          ) &&
          ((!isTransparentColor(cs.backgroundColor) &&
            cs.backgroundColor !== pageBg) ||
            hasVisibleBorder(cs) ||
            (cs.boxShadow && cs.boxShadow !== "none") ||
            (cs.backdropFilter && cs.backdropFilter !== "none"));
        if (isVisualBox) el.dataset.folioVisualBox = "1";
        else if (el instanceof HTMLElement && el.dataset.folioVisualBox)
          delete el.dataset.folioVisualBox;
        const insertedOrContainer =
          el.hasAttribute("data-folio-inserted") ||
          el.dataset.folioContainer === "1" ||
          isVisualBox;
        if (
          !(
            directText ||
            semanticText ||
            picture ||
            chartOrTable ||
            insertedOrContainer ||
            shape
          ) ||
          !rect.width ||
          !rect.height
        )
          return;
        if (!el.dataset.folioId) {
          while (used.has(`f${++nodeSequence}`)) {
            /* stable IDs survive export/import */
          }
          el.dataset.folioId = `f${nodeSequence}`;
          used.add(el.dataset.folioId);
        }
        candidates.push(el);
        if (el instanceof SVGSVGElement && !el.dataset.folioGraphicBase)
          el.dataset.folioGraphicBase = JSON.stringify(measureGraphic(el));
        if (!el.dataset.folioOriginal)
          el.dataset.folioOriginal = JSON.stringify({
            fontFamily: cs.fontFamily,
            fontSize: cs.fontSize,
            lineHeight: cs.lineHeight,
            letterSpacing: cs.letterSpacing,
            color: cs.color,
            fontWeight: cs.fontWeight,
            fontStyle: cs.fontStyle,
            textAlign: cs.textAlign,
          });
        const signature =
          kindOf(el) +
          "|" +
          el.tagName +
          "|" +
          [...el.classList]
            .filter((c) => !c.startsWith("folio-"))
            .sort()
            .join(".");
        if (!styleKeys.has(signature))
          styleKeys.set(signature, `s${++styleSequence}`);
        el.dataset.folioStyleSignature = signature;
        el.dataset.folioStyle = styleKeys.get(signature);
      });
    });
    readDocumentFonts();
  };
  const scopeTargets = (scope, target = selected) => {
    if (!target || scope === "single") return target ? [target] : [];
    const kind = kindOf(target),
      cs = getComputedStyle(target);
    return candidates.filter((el) => {
      if (kindOf(el) !== kind) return false;
      if (scope === "page-heading" || scope === "book-heading")
        return (
          kind === "text" &&
          /^H[1-6]$/.test(target.tagName) &&
          el.tagName === target.tagName &&
          (scope === "book-heading" || pageFor(el) === pageFor(target))
        );
      if (scope === "page-style" || scope === "book-style")
        return (
          el.dataset.folioStyle === target.dataset.folioStyle &&
          (scope === "book-style" || pageFor(el) === pageFor(target))
        );
      if (scope === "book-font")
        return (
          kind === "text" &&
          firstFont(getComputedStyle(el).fontFamily) ===
            firstFont(cs.fontFamily)
        );
      if (scope === "book-size")
        return (
          kind === "text" &&
          Math.abs(
            parseFloat(getComputedStyle(el).fontSize) - parseFloat(cs.fontSize),
          ) < 0.1
        );
      if (scope === "spread-graphic") {
        const index = pages.indexOf(pageFor(target));
        const paired = target.dataset.spread === "left" ? index + 1 : index - 1;
        return (
          el instanceof SVGSVGElement &&
          el.dataset.variant === target.dataset.variant &&
          [index, paired].includes(pages.indexOf(pageFor(el))) &&
          !!el.dataset.spread
        );
      }
      return false;
    });
  };
  const scopeInfo = () =>
    [
      ["single", "仅此对象"],
      ["page-style", "本页同类样式"],
      ["book-style", "全册同类样式"],
      ...(selected instanceof SVGSVGElement && selected.dataset.spread
        ? [["spread-graphic", "当前跨页暗纹"]]
        : []),
      ...(kindOf(selected) === "text"
        ? [
            ["book-font", "全册同字体"],
            ["book-size", "全册同字号"],
            ...(/^H[1-6]$/.test(selected.tagName)
              ? [
                  ["page-heading", "本页同级标题"],
                  ["book-heading", "全册同级标题"],
                ]
              : []),
          ]
        : []),
    ].map(([id, label]) => {
      const targets = scopeTargets(id);
      return {
        id,
        label,
        count: targets.length,
        pages: [
          ...new Set(targets.map((el) => pages.indexOf(pageFor(el)) + 1)),
        ],
        examples: targets.slice(0, 3).map((el) => describe(el).label),
      };
    });
  const sharedProperties = new Set([
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "text-decoration-line",
    "line-height",
    "letter-spacing",
    "color",
    "text-align",
    "text-align-last",
    "text-wrap",
    "background-color",
    "opacity",
    "object-fit",
    "object-position",
    "background-size",
    "background-position",
  ]);
  const setStyles = (
    target,
    styles,
    scope = "single",
    graphic = false,
    explicitTargets = null,
  ) => {
    const targets = explicitTargets || scopeTargets(scope, target);
    if (scope === "single" && !explicitTargets) {
      if (graphic) {
        const d = ruleData(target);
        d.graphicStyles = { ...d.graphicStyles, ...styles };
        target.dataset.folioOverrides = JSON.stringify(d);
        rebuildRules();
      } else apply(target, { styles });
      return;
    }
    const common = Object.fromEntries(
      Object.entries(styles).filter(([key]) => sharedProperties.has(key)),
    );
    const local = Object.fromEntries(
      Object.entries(styles).filter(([key]) => !sharedProperties.has(key)),
    );
    if (Object.keys(local).length) apply(target, { styles: local });
    if (!Object.keys(common).length || !targets.length) return;
    // All batch selectors have equal specificity; latest shared rule wins.
    let selector;
    if (!explicitTargets && (scope === "book-style" || scope === "page-style"))
      selector =
        (scope === "page-style"
          ? `:where([data-folio-page-key="${pageFor(target).dataset.folioPageKey}"]) `
          : "") + `[data-folio-style="${target.dataset.folioStyle}"]`;
    else {
      const group = `g${Date.now().toString(36)}${sharedRules.length}`;
      targets.forEach((el) => {
        el.dataset.folioGroups =
          `${el.dataset.folioGroups || ""} ${group}`.trim();
      });
      selector = `[data-folio-groups~="${group}"]`;
    }
    targets.forEach((el) => {
      const d = ruleData(el),
        key = graphic ? "graphicStyles" : "styles";
      Object.keys(common).forEach((property) => {
        if (d[key]) delete d[key][property];
      });
      if (el.hasAttribute("data-folio-overrides"))
        el.dataset.folioOverrides = JSON.stringify(d);
      el.dataset.folioStyleEdited = "";
    });
    // Reuse an existing class rule but place it last to supersede older batches.
    const prior = sharedRules.find(
      (r) => r.selector === selector && r.graphic === graphic,
    );
    sharedRules = sharedRules.filter((r) => r !== prior);
    sharedRules.push({
      selector,
      graphic,
      styles: { ...prior?.styles, ...common },
    });
    rebuildRules();
  };
  const describe = (el) => {
    const cs = getComputedStyle(el);
    const kind = kindOf(el);
    const image = el.tagName === "IMG" || cs.backgroundImage !== "none";
    const chart = kind === "chart" ? readChartData(el) : null;
    const boxTitle =
      kind === "container"
        ? el.querySelector("h1,h2,h3,h4,strong")?.textContent?.trim().slice(0, 18) || ""
        : "";
    return {
      id: el.dataset.folioId,
      kind,
      label: (el.matches(".cn-brand-graphic")
        ? "品牌暗纹（SVG）"
        : kind === "chart"
          ? chart?.title || `数据图表（${chart?.labels.length || 0} 项）`
          : kind === "table"
            ? "数据表格"
            : kind === "container"
              ? boxTitle
                ? `底色框 · ${boxTitle}`
                : `底色框 · ${el.tagName.toLowerCase()}${el.classList[0] ? "." + el.classList[0] : ""}`
              : image
                ? el.getAttribute("alt") || "图片"
                : el.textContent.trim() ||
                  (el instanceof SVGSVGElement ? "矢量图形" : "色块")
      )
        .replace(/\s+/g, " ")
        .slice(0, 54),
      tag: el.tagName.toLowerCase(),
    };
  };
  const graphicInk = (el) => el.querySelector(".cn-brand-ink") || el;
  const measureGraphic = (el) => {
    const ink = graphicInk(el),
      matrix = ink.transform?.baseVal.consolidate()?.matrix || new DOMMatrix(),
      box = ink.getBBox();
    return {
      baseTransform: [
        matrix.a,
        matrix.b,
        matrix.c,
        matrix.d,
        matrix.e,
        matrix.f,
      ],
      center: [
        matrix.a * (box.x + box.width / 2) +
          matrix.c * (box.y + box.height / 2) +
          matrix.e,
        matrix.b * (box.x + box.width / 2) +
          matrix.d * (box.y + box.height / 2) +
          matrix.f,
      ],
    };
  };
  const graphicInfo = (el) => {
    const ink = graphicInk(el),
      cs = getComputedStyle(ink);
    let meta = {};
    try {
      meta = JSON.parse(el.dataset.folioGraphic || "{}");
    } catch {
      /* initial graphic */
    }
    return {
      brand: ink !== el,
      opacity: Math.round(Number(cs.opacity) * 100),
      scale: (meta.scale || 1) * 100,
      rotation: meta.rotation || 0,
      color: rgbaToHex(cs.color),
    };
  };
  const editGraphic = (el, value) => {
    const ink = graphicInk(el);
    let meta = {};
    try {
      meta = JSON.parse(el.dataset.folioGraphic || "{}");
    } catch {
      /* initial graphic */
    }
    if (!meta.baseTransform) {
      // getBBox() on a display:none page is zero in Chromium. Measure before
      // navigation hides pages, then keep that source geometry for all edits.
      Object.assign(
        meta,
        JSON.parse(
          el.dataset.folioGraphicBase || JSON.stringify(measureGraphic(el)),
        ),
      );
    }
    if (value.scale !== undefined)
      meta.scale = clip(Number(value.scale) / 100, 0.05, 10);
    if (value.rotation !== undefined)
      meta.rotation = Number(value.rotation) || 0;
    const base = new DOMMatrix(meta.baseTransform),
      [cx, cy] = meta.center;
    const transformed = new DOMMatrix()
      .translate(cx, cy)
      .rotate(meta.rotation || 0)
      .scale(meta.scale || 1)
      .translate(-cx, -cy)
      .multiply(base);
    ink.setAttribute(
      "transform",
      `matrix(${transformed.a} ${transformed.b} ${transformed.c} ${transformed.d} ${transformed.e} ${transformed.f})`,
    );
    el.dataset.folioGraphic = JSON.stringify(meta);
  };
  const replaceSvg = (el, text) => {
    const parsed = new DOMParser().parseFromString(text, "image/svg+xml");
    const svg = parsed.documentElement;
    if (svg.localName !== "svg" || parsed.querySelector("parsererror"))
      throw new Error("这个文件不是有效的 SVG。");
    svg
      .querySelectorAll(
        "script,style,foreignObject,iframe,image,use,animate,animateTransform,set",
      )
      .forEach((node) => node.remove());
    svg.querySelectorAll("*").forEach((node) =>
      [...node.attributes].forEach((attribute) => {
        const urls = [...attribute.value.matchAll(/url\(([^)]+)\)/gi)];
        if (
          /^on|href$/i.test(attribute.name) ||
          urls.some(
            (match) =>
              !match[1]
                .trim()
                .replace(/^["']|["']$/g, "")
                .startsWith("#"),
          )
        )
          node.removeAttribute(attribute.name);
      }),
    );
    const prefix = `folio-svg-${el.dataset.folioId}-${Date.now()}-`;
    const ids = [...svg.querySelectorAll("[id]")].map((node) => node.id);
    svg.querySelectorAll("*").forEach((node) =>
      [...node.attributes].forEach((attr) => {
        let value = attr.value;
        if (attr.name === "id") value = prefix + value;
        else
          ids.forEach((id) => {
            value = value.split(`url(#${id})`).join(`url(#${prefix}${id})`);
          });
        node.setAttribute(attr.name, value);
      }),
    );
    const ink = graphicInk(el);
    if (ink !== el) {
      const oldBox = ink.getBBox();
      const values = (
        svg.getAttribute("viewBox") ||
        `0 0 ${parseFloat(svg.getAttribute("width")) || 100} ${parseFloat(svg.getAttribute("height")) || 100}`
      )
        .trim()
        .split(/[ ,]+/)
        .map(Number);
      const [x, y, w, h] = values;
      if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0)
        throw new Error("SVG 需要有效的 viewBox 尺寸。");
      const scale = Math.min(oldBox.width / w, oldBox.height / h);
      const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.setAttribute("fill", "currentColor");
      svg.querySelectorAll("[fill],[stroke]").forEach((node) => {
        for (const property of ["fill", "stroke"])
          if (
            node.hasAttribute(property) &&
            node.getAttribute(property) !== "none"
          )
            node.setAttribute(property, "currentColor");
      });
      group.setAttribute(
        "transform",
        `translate(${oldBox.x + (oldBox.width - w * scale) / 2 - x * scale} ${oldBox.y + (oldBox.height - h * scale) / 2 - y * scale}) scale(${scale})`,
      );
      [...svg.childNodes].forEach((node) =>
        group.append(document.importNode(node, true)),
      );
      ink.replaceChildren(group);
    } else {
      if (svg.hasAttribute("viewBox"))
        el.setAttribute("viewBox", svg.getAttribute("viewBox"));
      for (const attr of [
        "fill",
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
      ]) {
        const value =
          svg.getAttribute(attr) || svg.style.getPropertyValue(attr);
        if (value && !value.includes("url(")) el.setAttribute(attr, value);
        else el.removeAttribute(attr);
      }
      el.replaceChildren(
        ...[...svg.childNodes].map((node) => document.importNode(node, true)),
      );
    }
  };
  const recolorGraphic = (el) => {
    graphicInk(el)
      .querySelectorAll("path,rect,circle,ellipse,polygon,polyline,line,text")
      .forEach((node) => {
        if (node.closest("defs")) return;
        const cs = getComputedStyle(node);
        if (cs.fill !== "none") node.setAttribute("fill", "currentColor");
        if (cs.stroke !== "none") node.setAttribute("stroke", "currentColor");
      });
  };
  const cleanOuterHtml = (el) => {
    if (!el) return "";
    const clone = el.cloneNode(true);
    const cleanNode = (node) => {
      if (!(node instanceof Element)) return;
      [...node.attributes].forEach((attr) => {
        if (attr.name.startsWith("data-folio-")) node.removeAttribute(attr.name);
      });
      if (node.getAttribute("contenteditable") === "true")
        node.removeAttribute("contenteditable");
    };
    cleanNode(clone);
    clone.querySelectorAll("*").forEach(cleanNode);
    const html = clone.outerHTML || "";
    return html.length > 24000 ? html.slice(0, 24000) + "\n<!-- 已截断 -->" : html;
  };
  const findSelectableParent = (el) => {
    const page = pageFor(el);
    if (!el || !page || el === page) return null;
    let cur = el.parentElement;
    while (cur && cur !== page) {
      if (
        cur instanceof HTMLElement &&
        !skip(cur) &&
        cur.getBoundingClientRect().width > 12 &&
        cur.getBoundingClientRect().height > 12
      ) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  };
  const isOverflowingElement = (el, page, pageRect) => {
    if (!el || !page) return null;
    if (el instanceof SVGSVGElement || el.matches(".cn-brand-graphic"))
      return null;
    const r = el.getBoundingClientRect(),
      p = pageRect || page.getBoundingClientRect();
    if (!r.width || !r.height || !p.width || !p.height) return null;
    const outsidePage =
      r.left < p.left - 4 ||
      r.right > p.right + 4 ||
      r.top < p.top - 4 ||
      r.bottom > p.bottom + 4;
    const clippedBox =
      el.scrollHeight > el.clientHeight + 3 ||
      el.scrollWidth > el.clientWidth + 3;
    if (!outsidePage && !clippedBox) return null;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0)
      return null;
    const kind = kindOf(el);
    if (
      clippedBox &&
      kind === "text" &&
      (cs.overflow === "hidden" ||
        cs.overflowY === "hidden" ||
        cs.overflowX === "hidden" ||
        cs.overflow === "clip" ||
        cs.textOverflow === "ellipsis")
    ) {
      return "box";
    }
    const edited =
      el.hasAttribute("data-folio-overrides") ||
      el.hasAttribute("data-folio-style-edited") ||
      el.hasAttribute("data-folio-content-edited") ||
      el.hasAttribute("data-folio-inserted");
    if (
      outsidePage &&
      (edited || kind === "text" || kind === "table")
    ) {
      return "page";
    }
    return null;
  };
  const scanOverflows = () => {
    const page = pages[pageIndex];
    if (!page) return [];
    const pageRect = page.getBoundingClientRect();
    const items = [];
    const seen = new Set();
    candidates
      .filter((el) => pageFor(el) === page)
      .forEach((el) => {
        const reason = isOverflowingElement(el, page, pageRect);
        if (!reason || seen.has(el.dataset.folioId)) return;
        seen.add(el.dataset.folioId);
        items.push({
          id: el.dataset.folioId,
          label: describe(el).label,
          reason,
        });
      });
    return items;
  };
  const selectionInfo = () => {
    if (!selected) return null;
    const page = pageFor(selected);
    if (!page) return null;
    const r = selected.getBoundingClientRect(),
      p = page.getBoundingClientRect(),
      cs = getComputedStyle(selected);
    const parentCandidate = findSelectableParent(selected);
    const kind = kindOf(selected);
    const chartData = kind === "chart" ? readChartData(selected) : null;
    const nearestTable = findNearestTable(selected);
    const tableData = nearestTable ? readTableData(nearestTable) : null;
    const parsedZ = Number.parseInt(cs.zIndex, 10);
    return {
      ...describe(selected),
      sourceId:
        selected.closest("[data-source-id]")?.getAttribute("data-source-id") || null,
      editId: selected.closest("[data-edit-id]")?.getAttribute("data-edit-id") || null,
      traceable: traceability(selected),
      text: selected.textContent,
      image: selected.tagName === "IMG" || cs.backgroundImage !== "none",
      x: Math.round(r.left - p.left),
      y: Math.round(r.top - p.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
      fontSize: parseFloat(cs.fontSize),
      lineHeight: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2,
      fontFamily: cs.fontFamily,
      fontWeight: Number.parseFloat(cs.fontWeight) || (cs.fontWeight === "bold" ? 700 : 400),
      color: rgbaToHex(cs.color),
      background: rgbaToHex(cs.backgroundColor),
      align: cs.textAlign,
      wrap: cs.getPropertyValue("text-wrap-style") || "auto",
      wrapSupport: {
        pretty: CSS.supports("text-wrap", "pretty"),
        balance: CSS.supports("text-wrap", "balance"),
      },
      bold: parseInt(cs.fontWeight) >= 600 || cs.fontWeight === "bold",
      italic: cs.fontStyle === "italic",
      underline: cs.textDecorationLine.split(/\s+/).includes("underline"),
      letterSpacing: parseFloat(cs.letterSpacing) || 0,
      kind: kindOf(selected),
      originalFont: originalData(selected).fontFamily || cs.fontFamily,
      styleLabel:
        selected.tagName.toLowerCase() +
        [...selected.classList]
          .filter((c) => !c.startsWith("folio-"))
          .map((c) => "." + c)
          .join(""),
      zIndex: Number.isFinite(parsedZ) ? parsedZ : 0,
      borderRadius: Math.round(parseFloat(cs.borderTopLeftRadius) || 0),
      opacity: Math.round((Number.parseFloat(cs.opacity) ?? 1) * 100),
      overflowing: !!isOverflowingElement(selected, page),
      canSelectParent: !!parentCandidate,
      parentLabel: parentCandidate
        ? `${parentCandidate.tagName.toLowerCase()}${parentCandidate.classList[0] ? "." + parentCandidate.classList[0] : ""}`
        : null,
      outerHtml: cleanOuterHtml(selected),
      chart: chartData,
      table: tableData,
      scopes: scopeInfo(),
      graphic: selected instanceof SVGSVGElement ? graphicInfo(selected) : null,
    };
  };
  const pageInfo = () =>
    pages.map((p, i) => {
      const r = p.getBoundingClientRect();
      if (r.width && r.height)
        pageSizes.set(p, { width: r.width, height: r.height });
      const size = pageSizes.get(p) || { width: 794, height: 1123 };
      const titleElement =
        p.querySelector("h1,h2,.cn-disp,.cn-ttl,[data-page-title]") ||
        p.querySelector("h3,.cn-h");
      const titleCopy = titleElement?.cloneNode(true);
      titleCopy?.querySelectorAll("br").forEach((br) => br.replaceWith(" "));
      const title = titleCopy?.textContent.trim() || `第 ${i + 1} 页`;
      return {
        id: p.id || p.dataset.folioPageKey || `page-${i + 1}`,
        title: title.replace(/\s+/g, " ").slice(0, 55),
        width: Math.round(size.width),
        height: Math.round(size.height),
        color: rgbaToHex(getComputedStyle(p).backgroundColor),
      };
    });
  const warningCount = () => scanOverflows().length;
  // ---- Layout grid and snapping ------------------------------------------
  const snapDistance = 7;
  const baseGrid = 4;
  const edgeTolerance = 4;
  const clusterEdges = (values) => {
    const clusters = [];
    [...values]
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
      .forEach((value) => {
        const last = clusters[clusters.length - 1];
        if (last && value - last.max <= edgeTolerance) {
          last.sum += value;
          last.max = value;
          last.count++;
          last.value = last.sum / last.count;
        } else clusters.push({ value, sum: value, max: value, count: 1 });
      });
    return clusters;
  };
  const uniqueEdges = (values) => {
    const out = [];
    [...values]
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
      .forEach((value) => {
        if (!out.length || value - out[out.length - 1] > 0.6)
          out.push(value);
      });
    return out;
  };
  const rectInPage = (el, page) => {
    const rect = el.getBoundingClientRect(),
      origin = page.getBoundingClientRect();
    return {
      left: rect.left - origin.left,
      top: rect.top - origin.top,
      right: rect.right - origin.left,
      bottom: rect.bottom - origin.top,
      width: rect.width,
      height: rect.height,
    };
  };
  const candidateBlocks = (page) =>
    candidates.filter(
      (el) =>
        pageFor(el) === page &&
        !el.parentElement?.closest("[data-folio-id]"),
    );
  const gridTracks = (el) => {
    const cs = getComputedStyle(el);
    if (!cs.display.includes("grid")) return null;
    const widths = cs.gridTemplateColumns
      .split(/\s+/)
      .map((track) => Number.parseFloat(track))
      .filter((width) => Number.isFinite(width) && width > 0);
    if (widths.length < 2 || widths.length > 8) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const gapValue = Number.parseFloat(cs.columnGap);
    const gap = Number.isFinite(gapValue) ? gapValue : 0;
    const borderLeft = Number.parseFloat(cs.borderLeftWidth) || 0,
      borderRight = Number.parseFloat(cs.borderRightWidth) || 0,
      paddingLeft = Number.parseFloat(cs.paddingLeft) || 0,
      paddingRight = Number.parseFloat(cs.paddingRight) || 0;
    const available =
      rect.width - borderLeft - borderRight - paddingLeft - paddingRight;
    const used =
      widths.reduce((sum, width) => sum + width, 0) +
      gap * (widths.length - 1);
    if (available <= 0 || used > available + 3) return null;
    const scale = available / used;
    return {
      widths: widths.map((width) => width * scale),
      gap: gap * scale,
      rect,
      inset: borderLeft + paddingLeft,
    };
  };
  const readContentMargins = (entries) => {
    const lefts = [],
      rights = [];
    entries.forEach(({ page, rect }) => {
      if (!rect.width) return;
      [...page.children].forEach((el) => {
        if (!(el instanceof HTMLElement)) return;
        const block = el.getBoundingClientRect();
        if (block.width < 8 || block.height < 8) return;
        const left = block.left - rect.left,
          right = rect.right - block.right;
        if (left > 1 && left < rect.width * 0.35) lefts.push(left);
        if (right > 1 && right < rect.width * 0.35) rights.push(right);
      });
    });
    const fallback = Math.round((entries[0]?.rect.width || 794) * 0.07);
    const pick = (values) => {
      const cluster = clusterEdges(values).sort(
        (a, b) => b.count - a.count || a.value - b.value,
      )[0];
      return cluster ? cluster.value : null;
    };
    let left = pick(lefts),
      right = pick(rights);
    if (left == null && right == null) left = right = fallback;
    else if (left == null) left = right;
    else if (right == null) right = left;
    return { left, right };
  };
  const readPageGrid = (entries) => {
    const found = [];
    entries.forEach(({ page, rect }) => {
      const pageWidth = rect.width,
        pageHeight = rect.height;
      if (!pageWidth || !pageHeight) return;
      [...page.querySelectorAll("*")].forEach((el) => {
        if (!(el instanceof HTMLElement)) return;
        const template = gridTracks(el);
        if (!template) return;
        const grid = template.rect;
        if (grid.width < pageWidth * 0.78) return;
        const left = grid.left - rect.left,
          right = rect.right - grid.right;
        if (left < 0 || right < 0) return;
        if (left > pageWidth * 0.3 || right > pageWidth * 0.3) return;
        const direct = el.parentElement === page;
        const named = /(^|[-_ ])(?:ed-grid|layout-grid|page-grid)(?:$|[-_ ])/.test(
          String(el.className),
        );
        if (!direct && !named) return;
        // Layout grids are modular: equal tracks. Content tables have mixed
        // widths and must not redefine the page grid.
        if (
          Math.max(...template.widths) - Math.min(...template.widths) >
          Math.max(2, template.widths[0] * 0.04)
        )
          return;
        if (direct && !named && grid.height < pageHeight * 0.25) return;
        let x = left + template.inset;
        const columns = template.widths.map((width) => {
          const column = { start: x, end: x + width };
          x += width + template.gap;
          return column;
        });
        const start = columns[0].start,
          end = columns[columns.length - 1].end;
        if (start < -2 || end > pageWidth + 2) return;
        found.push({
          page,
          pageWidth,
          columns,
          gap: template.gap,
          marginLeft: start,
          marginRight: pageWidth - end,
          direct,
          named,
          area: grid.width * grid.height,
          signature: `${columns.length}:${Math.round(template.gap)}:${Math.round(
            start,
          )}:${Math.round(pageWidth - end)}`,
        });
      });
    });
    if (!found.length) return null;
    const groups = new Map();
    found.forEach((item) => {
      const group = groups.get(item.signature) || {
        items: [],
        pages: new Set(),
      };
      group.items.push(item);
      group.pages.add(item.page);
      groups.set(item.signature, group);
    });
    const group = [...groups.values()].sort(
      (a, b) =>
        b.pages.size - a.pages.size ||
        b.items.length - a.items.length ||
        Number(b.items.some((item) => item.named)) -
          Number(a.items.some((item) => item.named)) ||
        Math.max(...b.items.map((item) => item.area)) -
          Math.max(...a.items.map((item) => item.area)),
    )[0];
    return group.items.sort(
      (a, b) => Number(b.direct) - Number(a.direct) || b.area - a.area,
    )[0];
  };
  const readGridVars = () => {
    const cs = getComputedStyle(document.body);
    const read = (name) => {
      const value = Number.parseFloat(cs.getPropertyValue(name));
      return Number.isFinite(value) ? value : 0;
    };
    return { gutter: read("--gut"), rhythm: read("--lh") };
  };
  const readRhythm = (blocks) => {
    const scores = new Map();
    blocks.forEach(({ el }) => {
      if (kindOf(el) !== "text") return;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cs = getComputedStyle(el),
        size = Number.parseFloat(cs.fontSize),
        height = Number.parseFloat(cs.lineHeight);
      if (!Number.isFinite(height) || height < 8 || height > 56) return;
      const value = Math.round(height);
      scores.set(value, (scores.get(value) || 0) + (size <= 30 ? 2 : 1));
    });
    const best = [...scores.entries()].sort(
      (a, b) => b[1] - a[1] || a[0] - b[0],
    )[0];
    return best && best[1] >= 2 ? best[0] : 0;
  };
  const buildLayoutGrid = () => {
    const entries = pages.map((page) => ({
      page,
      rect: page.getBoundingClientRect(),
    }));
    const visible = entries.filter((entry) => entry.rect.width > 0);
    if (!visible.length) {
      layoutGrids = [];
      return;
    }
    const baseWidth = visible[0].rect.width;
    const margins = readContentMargins(visible);
    const explicit = readPageGrid(visible);
    const vars = readGridVars();
    const rhythm =
      vars.rhythm >= 8 && vars.rhythm <= 56
        ? Math.round(vars.rhythm)
        : readRhythm(
            visible.flatMap(({ page }) =>
              candidates
                .filter((el) => pageFor(el) === page)
                .map((el) => ({ el })),
            ),
          );
    layoutGrids = entries.map(({ rect }) => {
      const width = rect.width || baseWidth,
        scale = width / baseWidth,
        height = rect.height || Math.round(baseWidth * 1.414);
      if (explicit) {
        const gridScale = width / explicit.pageWidth;
        return {
          width,
          height,
          columns: explicit.columns.map((column) => ({
            start: column.start * gridScale,
            end: column.end * gridScale,
          })),
          lines: uniqueEdges(
            explicit.columns.flatMap((column) => [column.start, column.end]),
          ).map((x) => x * gridScale),
          marginLeft: explicit.marginLeft * gridScale,
          marginRight: explicit.marginRight * gridScale,
          gutter: explicit.gap * gridScale,
          rhythm: rhythm ? Math.max(0, Math.round(rhythm * gridScale)) : 0,
          source: "css-grid",
        };
      }
      const marginLeft = Math.min(margins.left * scale, width * 0.4),
        marginRight = Math.min(margins.right * scale, width * 0.4),
        contentWidth = Math.max(0, width - marginLeft - marginRight),
        gutter = Math.max(
          0,
          (vars.gutter || 32 * (baseWidth / 794)) * scale,
        );
      let count = 6;
      while (
        count > 2 &&
        (contentWidth - (count - 1) * gutter) / count < 14
      )
        count--;
      const columnWidth = Math.max(
        0,
        (contentWidth - (count - 1) * gutter) / count,
      );
      const columns = [];
      for (let index = 0; index < count; index++) {
        const start = marginLeft + index * (columnWidth + gutter);
        columns.push({ start, end: start + columnWidth });
      }
      return {
        width,
        height,
        columns,
        lines: uniqueEdges(
          columns.flatMap((column) => [column.start, column.end]),
        ),
        marginLeft,
        marginRight,
        gutter,
        rhythm: rhythm ? Math.max(0, Math.round(rhythm * scale)) : 0,
        source: "typographic",
      };
    });
  };
  const gridInfo = () => {
    const grid = layoutGrids[pageIndex];
    if (!grid) return null;
    return {
      visible: gridVisible,
      columns: grid.columns.length,
      lines: grid.lines.length,
      source: grid.source,
      rhythm: grid.rhythm,
      gutter: Math.round(grid.gutter),
    };
  };
  const gridSvg = (parts) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" aria-hidden="true">${parts.join("")}</svg>`;
  const renderGrid = () => {
    if (!gridLayer) return;
    const page = pages[pageIndex],
      grid = layoutGrids[pageIndex];
    if (!gridVisible || !page || !grid) {
      gridLayer.hidden = true;
      return;
    }
    const rect = page.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      gridLayer.hidden = true;
      return;
    }
    gridLayer.hidden = false;
    gridLayer.style.left = `${rect.left}px`;
    gridLayer.style.top = `${rect.top}px`;
    gridLayer.style.width = `${rect.width}px`;
    gridLayer.style.height = `${rect.height}px`;
    const width = rect.width,
      height = rect.height,
      parts = [];
    grid.columns.forEach((column) => {
      parts.push(
        `<rect data-folio-grid-column="" x="${column.start}" y="0" width="${Math.max(
          0,
          column.end - column.start,
        )}" height="${height}" fill="#ff4d7d" fill-opacity=".03"/>`,
      );
    });
    const rhythmParts = [];
    if (grid.rhythm >= 8 && grid.rhythm <= 48)
      for (let y = grid.rhythm; y < height; y += grid.rhythm)
        rhythmParts.push(
          `<path d="M0 ${y}H${width}" stroke="#164be8" stroke-opacity=".06"/>`,
        );
    const lineParts = [];
    if (grid.columns.length)
      uniqueEdges(
        grid.columns.flatMap((column) => [column.start, column.end]),
      ).forEach((x) =>
        lineParts.push(
          `<path d="M${x} 0V${height}" stroke="#ff4d7d" stroke-opacity=".17"/>`,
        ),
      );
    else
      grid.lines.forEach((x) =>
        lineParts.push(
          `<path d="M${x} 0V${height}" stroke="#ff4d7d" stroke-opacity=".18"/>`,
        ),
      );
    parts.push(
      ...rhythmParts,
      ...lineParts,
      `<path d="M${grid.marginLeft} 0V${height}M${width - grid.marginRight} 0V${height}" stroke="#ff4d7d" stroke-opacity=".26" stroke-dasharray="3 3"/>`,
    );
    gridLayer.innerHTML = gridSvg(parts);
  };
  const snapPriority = { element: 0, grid: 1, page: 2 };
  const buildSnapLines = (page, excluded) => {
    const rect = page.getBoundingClientRect(),
      x = [
        { axis: "x", position: 0, kind: "page" },
        { axis: "x", position: rect.width / 2, kind: "page" },
        { axis: "x", position: rect.width, kind: "page" },
      ],
      y = [
        { axis: "y", position: 0, kind: "page" },
        { axis: "y", position: rect.height / 2, kind: "page" },
        { axis: "y", position: rect.height, kind: "page" },
      ];
    const grid = layoutGrids[pageIndex];
    if (grid && gridVisible) {
      grid.lines.forEach((position) =>
        x.push({ axis: "x", position, kind: "grid" }),
      );
      if (grid.rhythm >= 8 && grid.rhythm <= 48)
        for (let position = grid.rhythm; position < rect.height; position += grid.rhythm)
          y.push({ axis: "y", position, kind: "grid" });
    }
    candidateBlocks(page).forEach((el) => {
      if (
        el === excluded ||
        excluded?.contains(el) ||
        (el.contains(excluded) && el !== excluded)
      )
        return;
      const block = rectInPage(el, page);
      if (block.width < 2 || block.height < 2) return;
      [block.left, block.left + block.width / 2, block.right].forEach(
        (position) => {
          if (position < 0 || position > rect.width) return;
          x.push({
            axis: "x",
            position,
            kind: "element",
            rect: block,
          });
        },
      );
      [block.top, block.top + block.height / 2, block.bottom].forEach(
        (position) => {
          if (position < 0 || position > rect.height) return;
          y.push({
            axis: "y",
            position,
            kind: "element",
            rect: block,
          });
        },
      );
    });
    const compact = (lines) => {
      const map = new Map();
      lines.forEach((line) => {
        const key = Math.round(line.position * 2);
        const current = map.get(key);
        if (
          !current ||
          snapPriority[line.kind] < snapPriority[current.kind]
        )
          map.set(key, line);
      });
      return [...map.values()].sort(
        (a, b) => a.position - b.position,
      );
    };
    return { x: compact(x), y: compact(y) };
  };
  const findSnap = (anchors, lines, skipGridCenter = false) => {
    let best = null;
    anchors.forEach((value, index) => {
      lines.forEach((line) => {
        if (
          skipGridCenter &&
          index === 1 &&
          anchors.length === 3 &&
          line.kind === "grid"
        )
          return;
        const delta = line.position - value,
          distance = Math.abs(delta);
        if (distance > snapDistance) return;
        if (
          !best ||
          distance < Math.abs(best.delta) - 0.01 ||
          (Math.abs(distance - Math.abs(best.delta)) < 0.01 &&
            snapPriority[line.kind] < snapPriority[best.line.kind])
        )
          best = { delta, line };
      });
    });
    return best;
  };
  const clearGuides = () => {
    if (!guideLayer) return;
    guideLayer.hidden = true;
    guideLayer.replaceChildren();
  };
  const renderGuides = (lines, target, pageRect) => {
    if (!guideLayer) return;
    if (!lines.length) {
      clearGuides();
      return;
    }
    const parts = [];
    lines.forEach((line) => {
      const color = line.kind === "page" ? "#164be8" : "#ff3b6b",
        opacity = line.kind === "element" ? 0.92 : 0.66,
        strokeWidth = line.kind === "element" ? 1.5 : 1,
        dash = line.kind === "element" ? "" : ' stroke-dasharray="3 3"';
      if (line.axis === "x") {
        let from = 0,
          to = pageRect.height;
        if (line.rect) {
          from = Math.max(
            0,
            Math.min(target.top, line.rect.top) - 12,
          );
          to = Math.min(
            pageRect.height,
            Math.max(
              target.top + target.height,
              line.rect.top + line.rect.height,
            ) + 12,
          );
        }
        parts.push(
          `<path data-folio-guide="" d="M${pageRect.left + line.position} ${
            pageRect.top + from
          }V${pageRect.top + to}" stroke="${color}" stroke-width="${strokeWidth}" stroke-opacity="${opacity}"${dash}/>`,
        );
      } else {
        let from = 0,
          to = pageRect.width;
        if (line.rect) {
          from = Math.max(
            0,
            Math.min(target.left, line.rect.left) - 12,
          );
          to = Math.min(
            pageRect.width,
            Math.max(
              target.left + target.width,
              line.rect.left + line.rect.width,
            ) + 12,
          );
        }
        parts.push(
          `<path data-folio-guide="" d="M${pageRect.left + from} ${
            pageRect.top + line.position
          }H${pageRect.left + to}" stroke="${color}" stroke-width="${strokeWidth}" stroke-opacity="${opacity}"${dash}/>`,
        );
      }
    });
    guideLayer.hidden = false;
    guideLayer.innerHTML = gridSvg(parts);
  };
  // handbook-designer 编辑包：读取构建标记；判断所选对象能否按 ID 写回手册源文件。
  const hbSource = () => {
    const meta = (name) =>
      document.querySelector(`meta[name="${name}"]`)?.getAttribute("content") || null;
    const build = meta("hb-build");
    return build ? { build, lang: meta("hb-lang"), title: meta("hb-title") } : null;
  };
  const traceability = (el) => {
    const styleTarget = el.matches("[data-edit-id],[data-source-id],.page");
    const texts = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if (n.textContent.trim()) texts.push(n);
    const text =
      texts.length === 0 ||
      texts.every((n) => n.parentElement.closest("[data-source-id]"));
    const image = el.tagName !== "IMG" || el.hasAttribute("data-edit-id");
    return { text, style: styleTarget, image };
  };
  const emitState = () => {
    const overflows = scanOverflows();
    send("state", {
      state: {
        source: hbSource(),
        pages: pageInfo(),
        page: pageIndex,
        slideMode,
        selection: selectionInfo(),
        selectedIds: [...selectedSet]
          .filter((el) => el.isConnected && el.dataset.folioId)
          .map((el) => el.dataset.folioId),
        objects: candidates
          .filter((el) => el.isConnected && pageFor(el) === pages[pageIndex])
          .map(describe),
        undo: undo.length > 0,
        redo: redo.length > 0,
        warnings: overflows.length,
        overflows,
        documentFonts: [...documentFonts.values()],
        documentColors,
        background: backgroundInfo(pages[pageIndex]),
        grid: gridInfo(),
        snapEnabled,
      },
    });
    renderOverflows(overflows);
  };
  const dedupeOutermost = (list) =>
    list.filter(
      (el) => !list.some((other) => other !== el && other.contains(el)),
    );
  const hitCandidate = (target) => {
    if (!target || !(target instanceof Element) || skip(target)) return null;
    const page = pages[pageIndex];
    if (!page || !page.contains(target)) return null;
    return (
      candidates.find((c) => c === target && pageFor(c) === page) ||
      [...candidates]
        .reverse()
        .find((c) => pageFor(c) === page && c.contains(target)) ||
      null
    );
  };
  const updateHover = (el) => {
    hoverEl = el;
    if (!hoverBox) return;
    if (
      !el ||
      !el.isConnected ||
      el === selected ||
      selectedSet.has(el) ||
      editing ||
      drag ||
      marquee?.active
    ) {
      hoverBox.hidden = true;
      return;
    }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) {
      hoverBox.hidden = true;
      return;
    }
    hoverBox.hidden = false;
    hoverBox.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
    if (hoverTag) {
      const k = kindOf(el);
      hoverTag.textContent =
        k === "container"
          ? "底色框"
          : k === "chart"
            ? "图表"
            : k === "table"
              ? "表格"
              : k === "image"
                ? "图片"
                : k === "graphic"
                  ? "图形"
                  : k === "shape"
                    ? "色块"
                    : "文字";
    }
  };
  const selectAllOnPage = () => {
    const page = pages[pageIndex];
    if (!page) return;
    finishText();
    const onPage = candidates.filter(
      (el) => el.isConnected && pageFor(el) === page,
    );
    const topLevel = dedupeOutermost(onPage);
    if (!topLevel.length) return;
    selectedSet = new Set(topLevel);
    selected = topLevel[0];
    updateHover(null);
    clearGuides();
    updateOutline();
    emitState();
  };
  const renderOverflows = (items = scanOverflows()) => {
    if (!overflowLayer) return;
    if (!items.length) {
      overflowLayer.hidden = true;
      overflowLayer.replaceChildren();
      return;
    }
    const parts = [];
    items.forEach((item) => {
      const el = candidates.find((c) => c.dataset.folioId === item.id);
      if (!el || !el.isConnected) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      parts.push(
        `<div class="folio-overflow-box" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"><span>溢出</span></div>`,
      );
    });
    overflowLayer.hidden = !parts.length;
    overflowLayer.innerHTML = parts.join("");
  };
  const updateOutline = () => {
    if (!outline) return;
    if (multiLayer) {
      const extras = [...selectedSet].filter(
        (el) => el !== selected && el.isConnected && pageFor(el) === pages[pageIndex],
      );
      if (extras.length && !editing) {
        multiLayer.hidden = false;
        multiLayer.innerHTML = extras
          .map((el) => {
            const r = el.getBoundingClientRect();
            return `<div class="folio-multi-box" style="left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px"></div>`;
          })
          .join("");
      } else {
        multiLayer.hidden = true;
        multiLayer.replaceChildren();
      }
    }
    if (!selected || !selected.isConnected || editing) {
      outline.hidden = true;
      return;
    }
    const r = selected.getBoundingClientRect();
    outline.hidden = false;
    outline.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
    outline.classList.toggle("compact-w", r.width < 46);
    outline.classList.toggle("compact-h", r.height < 36);
    label.textContent =
      selectedSet.size > 1
        ? `已选 ${selectedSet.size} 项 · ${Math.round(r.width)} × ${Math.round(r.height)}`
        : drag?.lockedRatio
          ? `${Math.round(r.width)} × ${Math.round(r.height)} · 等比`
          : `${Math.round(r.width)} × ${Math.round(r.height)}`;
  };
  const select = (el) => {
    finishText();
    selected = el;
    selectedSet = new Set(el ? [el] : []);
    updateHover(null);
    clearGuides();
    updateOutline();
    emitState();
  };
  const toggleSelect = (el) => {
    if (!el) return;
    finishText();
    if (selected && pageFor(selected) !== pageFor(el)) {
      select(el);
      return;
    }
    if (selectedSet.has(el)) {
      selectedSet.delete(el);
      if (selected === el) selected = [...selectedSet].at(-1) || null;
    } else {
      selectedSet.add(el);
      selected = el;
    }
    updateHover(null);
    clearGuides();
    updateOutline();
    emitState();
  };
  const showPage = (index) => {
    finishText();
    pageIndex = clip(index, 0, pages.length - 1);
    selected = null;
    selectedSet = new Set();
    updateHover(null);
    pages.forEach((p, i) => {
      if (i === pageIndex) {
        p.removeAttribute("data-folio-hidden");
        if (slideMode === "slide") {
          p.setAttribute("data-folio-force-display", "");
          if (activeSlideClass) p.classList.add(activeSlideClass);
        }
      } else {
        p.setAttribute("data-folio-hidden", "");
        p.removeAttribute("data-folio-force-display");
        if (slideMode === "slide" && activeSlideClass)
          p.classList.remove(activeSlideClass);
      }
    });
    document.body.style.margin = "0";
    document.body.style.padding = "0";
    window.scrollTo(0, 0);
    clearGuides();
    updateOutline();
    renderGrid();
    emitState();
  };
  function finishText() {
    if (!editing) return;
    const el = editing;
    editing = null;
    document.body.removeAttribute("data-folio-text-editing");
    const old = el.dataset.folioEditing;
    if (old === "") el.removeAttribute("contenteditable");
    else el.setAttribute("contenteditable", old);
    delete el.dataset.folioEditing;
    el.dataset.folioContentEdited = "";
    el.blur();
    // Runtime-computed heights in handbook text blocks need to follow new copy.
    if (
      el.scrollHeight > el.clientHeight + 2 &&
      getComputedStyle(el).overflow === "hidden"
    )
      apply(el, {
        styles: { height: "auto", "min-height": `${el.clientHeight}px` },
      });
    commit();
  }
  const startText = () => {
    if (
      !selected ||
      selected.tagName === "IMG" ||
      selected.tagName === "CANVAS" ||
      selected.tagName === "TABLE" ||
      selected instanceof SVGSVGElement ||
      kindOf(selected) === "chart" ||
      kindOf(selected) === "container" ||
      getComputedStyle(selected).backgroundImage !== "none"
    )
      return;
    checkpoint();
    editing = selected;
    document.body.setAttribute("data-folio-text-editing", "");
    editing.dataset.folioEditing =
      editing.getAttribute("contenteditable") || "";
    editing.setAttribute("contenteditable", "true");
    editing.focus();
    const range = document.createRange();
    range.selectNodeContents(editing);
    range.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
    updateHover(null);
    updateOutline();
  };
  const beginDrag = (event, handleDir = null) => {
    if (!selected || editing || event.button !== 0) return;
    event.preventDefault();
    checkpoint();
    updateHover(null);
    const cs = getComputedStyle(selected),
      d = ruleData(selected),
      r = selected.getBoundingClientRect(),
      page = pageFor(selected),
      p = page.getBoundingClientRect();
    const rawTargets = dedupeOutermost(
      [...selectedSet].filter((el) => el.isConnected && pageFor(el) === page),
    );
    const followers = handleDir
      ? []
      : rawTargets
          .filter((el) => el !== selected && !selected.contains(el))
          .map((el) => {
            const fd = ruleData(el),
              fcs = getComputedStyle(el);
            return {
              el,
              dx: fd.dx || 0,
              dy: fd.dy || 0,
              baseTransform:
                fd.baseTransform ?? (fcs.transform === "none" ? "" : fcs.transform),
            };
          });
    const resize = Boolean(handleDir);
    drag = {
      x: event.clientX,
      y: event.clientY,
      dx: d.dx || 0,
      dy: d.dy || 0,
      width: r.width,
      height: r.height,
      ratio: r.height > 0 ? r.width / r.height : 1,
      startLeft: r.left - p.left,
      startTop: r.top - p.top,
      snapLines: buildSnapLines(page, selected),
      lastDx: d.dx || 0,
      lastDy: d.dy || 0,
      lastW: Math.round(r.width),
      lastH: Math.round(r.height),
      baseTransform:
        d.baseTransform ?? (cs.transform === "none" ? "" : cs.transform),
      followers,
      resize,
      handleDir: handleDir || "",
      isCorner: typeof handleDir === "string" && handleDir.length === 2,
      kind: kindOf(selected),
      lockedRatio: false,
      moved: false,
    };
    event.target.setPointerCapture?.(event.pointerId);
  };
  const detectPages = () => {
    let list = [...document.querySelectorAll(".page")].filter(
      (el) => !el.parentElement?.closest(".page"),
    );
    if (list.length) {
      slideMode = "page";
      return list;
    }
    list = [...document.querySelectorAll("[data-page]")];
    if (list.length) {
      slideMode = "page";
      return list;
    }
    list = [...document.querySelectorAll("[data-folio-slide]")].filter(
      (el) => !el.parentElement?.closest("[data-folio-slide]"),
    );
    if (list.length) {
      slideMode = "slide";
      return list;
    }
    const revealSections = [
      ...document.querySelectorAll(".reveal .slides > section"),
    ];
    if (revealSections.length) {
      slideMode = "slide";
      return revealSections.flatMap((sec) => {
        const nested = [...sec.querySelectorAll(":scope > section")];
        return nested.length ? nested : [sec];
      });
    }
    const slideSelector =
      "[data-slide],[data-slide-index],.slide,.deck-slide,.ppt-slide,.presentation-slide,.swiper-slide";
    list = [...document.querySelectorAll(slideSelector)].filter(
      (el) => !el.parentElement?.closest(slideSelector) && !skip(el),
    );
    if (list.length) {
      slideMode = "slide";
      return list;
    }
    const groupSelectors = [
      "main > section",
      "#slides > section",
      "#slides > div",
      ".slides > section",
      ".slides > div",
      ".deck > section",
      ".deck > div",
      "body > section",
      "body > article",
    ];
    for (const sel of groupSelectors) {
      const items = [...document.querySelectorAll(sel)].filter(
        (el) => !skip(el) && !el.matches("nav,header,footer"),
      );
      if (items.length >= 2) {
        const slideLike = items.some((el) => {
          const cs = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const cls = `${el.id} ${el.className}`.toLowerCase();
          return (
            cs.display === "none" ||
            Number(cs.opacity) === 0 ||
            cs.scrollSnapAlign !== "none" ||
            rect.height >= 360 ||
            /slide|page|screen|deck|card|panel/.test(cls)
          );
        });
        if (slideLike) {
          slideMode = "slide";
          return items;
        }
      }
    }
    let wrapper = document.querySelector("[data-folio-document]");
    if (!wrapper) {
      wrapper = document.createElement("main");
      wrapper.dataset.folioDocument = "";
      [...document.body.childNodes].forEach((n) => {
        if (!(n instanceof Element) || !n.matches("script,style"))
          wrapper.append(n);
      });
      document.body.append(wrapper);
    }
    const w = Math.max(320, Math.min(wrapper.scrollWidth || 794, 2400));
    wrapper.style.width ||= `${w}px`;
    wrapper.style.minHeight ||= "1123px";
    slideMode = "single";
    return [wrapper];
  };
  const refreshDocumentStructure = (nextPage = pageIndex) => {
    pageSizes.clear();
    pages.forEach((p) => {
      p.removeAttribute("data-folio-hidden");
      if (slideMode === "slide") {
        p.setAttribute("data-folio-measuring", "");
        if (activeSlideClass) p.classList.add(activeSlideClass);
      }
    });
    pageInfo();
    assignNodes();
    buildLayoutGrid();
    documentColors = scanDocumentColors();
    if (slideMode === "slide") {
      pages.forEach((p) => p.removeAttribute("data-folio-measuring"));
    }
    rebuildRules();
    showPage(clip(nextPage, 0, Math.max(0, pages.length - 1)));
  };
  const init = async () => {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 6000)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 160));
    pages = detectPages();
    if (slideMode === "slide") {
      const commonActive = ["active", "current", "is-active", "show", "visible", "present"];
      activeSlideClass =
        commonActive.find(
          (cls) =>
            pages.some((p) => p.classList.contains(cls)) &&
            !pages.every((p) => p.classList.contains(cls)),
        ) || "";
      const visibleSlide = pages.find(
        (p) => getComputedStyle(p).display !== "none",
      );
      if (visibleSlide) {
        const d = getComputedStyle(visibleSlide).display;
        preferredSlideDisplay = d && d !== "none" ? d : "block";
      } else {
        preferredSlideDisplay = "block";
      }
      pages.forEach((p) => {
        p.setAttribute("data-folio-slide", "");
      });
      // Hide outside fixed chrome (e.g. AI-generated prev/next floating bars) during edit
      [...document.body.children].forEach((child) => {
        if (
          !(child instanceof HTMLElement) ||
          skip(child) ||
          pages.some((p) => p === child || child.contains(p))
        )
          return;
        const cs = getComputedStyle(child);
        if (cs.position === "fixed" || child.matches("nav,.controls,.slide-nav,.pagination,.progress-bar")) {
          child.setAttribute("data-folio-chrome-hidden", "");
        }
      });
    }
    // Clear any previous studio instance without changing document styling.
    document.querySelectorAll(`[${runtimeId}]`).forEach((el) => el.remove());
    style = document.createElement("style");
    style.setAttribute(runtimeId, "");
    style.textContent = `html{scrollbar-width:none}body{display:block!important;min-width:0!important}body:not([data-folio-text-editing]){user-select:none!important;-webkit-user-select:none!important}[data-folio-editing],[data-folio-editing] *{user-select:text!important;-webkit-user-select:text!important}[data-folio-hidden]{display:none!important}[data-folio-chrome-hidden]{display:none!important}.page{margin:0!important;flex-shrink:0!important}[data-folio-slide][data-folio-measuring],[data-folio-slide][data-folio-force-display]{display:${preferredSlideDisplay}!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;position:relative!important;inset:auto!important;transform:none!important;margin:0!important;flex-shrink:0!important}[data-folio-slide-normalized]{width:1280px!important;min-height:720px!important;box-sizing:border-box!important} [data-folio-editing]{outline:2px solid #164be8!important;cursor:text!important} [data-folio-runtime="overlay"]{position:fixed;inset:0;z-index:2147483646;pointer-events:none} #folio-hover{border:1.5px solid rgba(22,75,232,.55);background:rgba(22,75,232,.03);box-sizing:border-box;pointer-events:none;border-radius:2px} #folio-hover-tag{position:absolute;top:-20px;left:0;padding:1px 6px;background:#164be8;color:#fff;font:600 10px/1.4 system-ui;border-radius:3px;white-space:nowrap;opacity:.92} #folio-marquee{position:fixed;border:1.5px solid #164be8;background:rgba(22,75,232,.10);border-radius:3px;box-sizing:border-box;pointer-events:none} #folio-outline{border:2px solid #164be8;box-sizing:border-box;pointer-events:none} .folio-h{position:absolute;background:#fff;border:2px solid #164be8;box-sizing:border-box;pointer-events:auto;touch-action:none;box-shadow:0 1px 3px rgba(15,23,42,.2)} .folio-h-nw,.folio-h-ne,.folio-h-sw,.folio-h-se{width:10px;height:10px;border-radius:50%} .folio-h-nw{left:-6px;top:-6px;cursor:nwse-resize} .folio-h-ne{right:-6px;top:-6px;cursor:nesw-resize} .folio-h-sw{left:-6px;bottom:-6px;cursor:nesw-resize} .folio-h-se{right:-6px;bottom:-6px;cursor:nwse-resize} .folio-h-n,.folio-h-s{width:18px;height:6px;left:50%;margin-left:-9px;border-radius:999px;cursor:ns-resize} .folio-h-n{top:-4px} .folio-h-s{bottom:-4px} .folio-h-e,.folio-h-w{width:6px;height:18px;top:50%;margin-top:-9px;border-radius:999px;cursor:ew-resize} .folio-h-e{right:-4px} .folio-h-w{left:-4px} #folio-outline.compact-w .folio-h-n,#folio-outline.compact-w .folio-h-s{display:none} #folio-outline.compact-h .folio-h-e,#folio-outline.compact-h .folio-h-w{display:none} #folio-size{position:absolute;bottom:-26px;left:0;white-space:nowrap;padding:3px 6px;border-radius:3px;background:#164be8;color:white;font:11px/1.2 system-ui;letter-spacing:0} .folio-multi-box{position:fixed;border:1.5px dashed #164be8;background:rgba(22,75,232,.05);box-sizing:border-box;pointer-events:none} .folio-overflow-box{position:fixed;border:1.5px dashed #dc2626;background:rgba(220,38,38,.04);box-sizing:border-box;pointer-events:none} .folio-overflow-box span{position:absolute;top:-18px;right:0;padding:1px 5px;background:#dc2626;color:#fff;font:600 10px/1.4 system-ui;border-radius:3px} @media print{[data-folio-runtime]{display:none!important}[data-folio-hidden]{display:block!important}[data-folio-slide]{display:${preferredSlideDisplay}!important;visibility:visible!important;opacity:1!important;position:relative!important;transform:none!important;page-break-after:always!important}.page{margin:0!important;box-shadow:none!important}body{margin:0!important;padding:0!important}}`;
    style.textContent +=
      ".cn-brand-graphic .cn-brand-ink path,.cn-brand-graphic .cn-brand-ink rect,.cn-brand-graphic .cn-brand-ink polygon,.cn-brand-graphic .cn-brand-ink line{pointer-events:visiblePainted!important}";
    style.textContent +=
      "#folio-grid{position:absolute;overflow:hidden;pointer-events:none} #folio-guides{position:absolute;inset:0;pointer-events:none} #folio-grid svg,#folio-guides svg{display:block;width:100%;height:100%}";
    document.head.append(style);
    if (slideMode === "slide") {
      pages.forEach((p) => {
        p.setAttribute("data-folio-measuring", "");
        if (activeSlideClass) p.classList.add(activeSlideClass);
      });
      // Normalize collapsed or tiny slides (e.g. 100vh/100vw inside small initial frame) to 1280x720
      const firstRect = pages[0]?.getBoundingClientRect();
      const needsNormalize =
        !firstRect || firstRect.width < 360 || firstRect.height < 260;
      if (needsNormalize) {
        pages.forEach((p) => p.setAttribute("data-folio-slide-normalized", ""));
      }
    }
    overlay = document.createElement("div");
    overlay.setAttribute(runtimeId, "overlay");
    overlay.innerHTML =
      '<div id="folio-overflows" hidden></div><div id="folio-hover" hidden><span id="folio-hover-tag"></span></div><div id="folio-marquee" hidden></div><div id="folio-multi-outlines" hidden></div><div id="folio-outline" hidden><span id="folio-size"></span><span class="folio-h folio-h-nw" data-handle="nw" aria-label="左上缩放"></span><span class="folio-h folio-h-n" data-handle="n" aria-label="上边缩放"></span><span class="folio-h folio-h-ne" data-handle="ne" aria-label="右上缩放"></span><span class="folio-h folio-h-e" data-handle="e" aria-label="右边缩放"></span><span id="folio-handle" class="folio-h folio-h-se" data-handle="se" aria-label="调整尺寸"></span><span class="folio-h folio-h-s" data-handle="s" aria-label="下边缩放"></span><span class="folio-h folio-h-sw" data-handle="sw" aria-label="左下缩放"></span><span class="folio-h folio-h-w" data-handle="w" aria-label="左边缩放"></span></div>';
    document.body.append(overlay);
    overflowLayer = document.getElementById("folio-overflows");
    hoverBox = document.getElementById("folio-hover");
    hoverTag = document.getElementById("folio-hover-tag");
    marqueeBox = document.getElementById("folio-marquee");
    multiLayer = document.getElementById("folio-multi-outlines");
    outline = document.getElementById("folio-outline");
    label = document.getElementById("folio-size");
    handle = document.getElementById("folio-handle");
    gridLayer = document.createElement("div");
    gridLayer.id = "folio-grid";
    gridLayer.setAttribute(runtimeId, "grid");
    gridLayer.hidden = true;
    overlay.prepend(gridLayer);
    guideLayer = document.createElement("div");
    guideLayer.id = "folio-guides";
    guideLayer.setAttribute(runtimeId, "guides");
    guideLayer.hidden = true;
    overlay.append(guideLayer);
    // Replay saved chart edits if document had charts modified earlier
    document.querySelectorAll("[data-folio-chart-data]").forEach((el) => {
      try {
        const saved = JSON.parse(el.dataset.folioChartData || "null");
        if (saved) applyChartData(el, saved);
      } catch {
        /* ignore malformed saved chart state */
      }
    });
    pageInfo();
    assignNodes();
    buildLayoutGrid();
    documentColors = scanDocumentColors();
    if (slideMode === "slide") {
      pages.forEach((p) => p.removeAttribute("data-folio-measuring"));
    }
    rebuildRules();
    showPage(0);
    send("ready");
    send("snapshot", { html: serialize(), initial: true });
    document.addEventListener(
      "click",
      (e) => {
        if (e.target.closest("a")) e.preventDefault();
      },
      true,
    );
    const computeMarqueeHits = (mLeft, mTop, mRight, mBottom) => {
      const page = pages[pageIndex];
      if (!page) return [];
      const hits = candidates.filter((el) => {
        if (!el.isConnected || pageFor(el) !== page) return false;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return false;
        return (
          r.right >= mLeft &&
          r.left <= mRight &&
          r.bottom >= mTop &&
          r.top <= mBottom
        );
      });
      if (!hits.length) return [];
      // If a visual backdrop card completely encloses the marquee while inner items are hit, select inner items
      const filtered = hits.filter((el) => {
        if (kindOf(el) !== "container") return true;
        const r = el.getBoundingClientRect();
        const enclosesMarquee =
          r.left <= mLeft &&
          r.right >= mRight &&
          r.top <= mTop &&
          r.bottom >= mBottom;
        if (!enclosesMarquee) return true;
        return !hits.some((other) => other !== el && el.contains(other));
      });
      return dedupeOutermost(filtered);
    };
    document.addEventListener(
      "pointerdown",
      (e) => {
        const resizeHandle =
          e.target instanceof Element ? e.target.closest(".folio-h") : null;
        if (resizeHandle) {
          beginDrag(e, resizeHandle.getAttribute("data-handle") || "se");
          return;
        }
        if (skip(e.target)) return;
        if (editing) {
          if (editing.contains(e.target)) return;
          finishText();
        }
        const el = hitCandidate(e.target);
        if (!el) {
          if (e.button === 0) {
            e.preventDefault();
            updateHover(null);
            marquee = {
              startX: e.clientX,
              startY: e.clientY,
              active: false,
              additive: e.shiftKey,
              base: e.shiftKey ? new Set(selectedSet) : new Set(),
            };
          } else {
            select(null);
          }
          return;
        }
        if (e.shiftKey && selected) {
          toggleSelect(el);
          return;
        }
        if (selected !== el && !selectedSet.has(el)) select(el);
        else if (selected !== el && selectedSet.has(el)) {
          selected = el;
          updateOutline();
          emitState();
        }
        if (e.detail < 2) beginDrag(e, null);
      },
      true,
    );
    document.addEventListener("pointermove", (e) => {
      if (marquee) {
        const dist = Math.hypot(
          e.clientX - marquee.startX,
          e.clientY - marquee.startY,
        );
        if (dist > 4) marquee.active = true;
        if (!marquee.active) return;
        const left = Math.min(marquee.startX, e.clientX);
        const top = Math.min(marquee.startY, e.clientY);
        const right = Math.max(marquee.startX, e.clientX);
        const bottom = Math.max(marquee.startY, e.clientY);
        if (marqueeBox) {
          marqueeBox.hidden = false;
          marqueeBox.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px;`;
        }
        const hits = computeMarqueeHits(left, top, right, bottom);
        const nextSet = new Set(marquee.base);
        hits.forEach((el) => nextSet.add(el));
        selectedSet = nextSet;
        selected = hits.at(-1) || [...nextSet].at(-1) || null;
        updateOutline();
        return;
      }
      if (!drag || !selected) {
        if (!editing) {
          const onHandle =
            e.target instanceof Element && e.target.closest(".folio-h");
          updateHover(onHandle ? null : hitCandidate(e.target));
        }
        return;
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) < 2 && !drag.moved) return;
      drag.moved = true;
      const page = pageFor(selected),
        p = page.getBoundingClientRect(),
        guides = [];
      const shouldSnap = snapEnabled && !e.altKey;
      let target;
      if (drag.resize) {
        const dir = drag.handleDir || "se";
        const moveW = dir.includes("w"),
          moveE = dir.includes("e"),
          moveN = dir.includes("n"),
          moveS = dir.includes("s");
        const anchorRight = drag.startLeft + drag.width;
        const anchorBottom = drag.startTop + drag.height;
        let left = drag.startLeft,
          top = drag.startTop,
          right = anchorRight,
          bottom = anchorBottom;
        if (moveE) right = anchorRight + dx;
        if (moveW) left = drag.startLeft + dx;
        if (moveS) bottom = anchorBottom + dy;
        if (moveN) top = drag.startTop + dy;

        if (shouldSnap) {
          if (moveE || moveW) {
            const edge = moveE ? right : left;
            const xSnap = findSnap([edge], drag.snapLines.x);
            if (xSnap) {
              if (moveE) right += xSnap.delta;
              else left += xSnap.delta;
              guides.push({ ...xSnap.line, axis: "x" });
            } else if (gridVisible) {
              if (moveE) right = Math.round(right / baseGrid) * baseGrid;
              else left = Math.round(left / baseGrid) * baseGrid;
            }
          }
          if (moveS || moveN) {
            const edge = moveS ? bottom : top;
            const ySnap = findSnap([edge], drag.snapLines.y);
            if (ySnap) {
              if (moveS) bottom += ySnap.delta;
              else top += ySnap.delta;
              guides.push({ ...ySnap.line, axis: "y" });
            } else if (gridVisible) {
              if (moveS) bottom = Math.round(bottom / baseGrid) * baseGrid;
              else top = Math.round(top / baseGrid) * baseGrid;
            }
          }
        }

        let w = Math.max(20, Math.round(right - left));
        let h = Math.max(16, Math.round(bottom - top));
        if (moveW) left = anchorRight - w;
        if (moveN) top = anchorBottom - h;

        const defaultLock = ["image", "graphic", "chart"].includes(drag.kind);
        const lockRatio =
          drag.isCorner &&
          (aspectLocked || (defaultLock ? !e.shiftKey : e.shiftKey));
        drag.lockedRatio = lockRatio;
        if (lockRatio && drag.ratio > 0) {
          const dwRatio = Math.abs(w / Math.max(1, drag.width) - 1);
          const dhRatio = Math.abs(h / Math.max(1, drag.height) - 1);
          if (dwRatio >= dhRatio) {
            h = Math.max(16, Math.round(w / drag.ratio));
          } else {
            w = Math.max(20, Math.round(h * drag.ratio));
          }
          if (moveW) left = anchorRight - w;
          if (moveN) top = anchorBottom - h;
        }

        const widthOnlyReflow =
          (dir === "e" || dir === "w") &&
          (drag.kind === "text" || drag.kind === "container");

        target = {
          left,
          top,
          width: w,
          height: widthOnlyReflow ? drag.height : h,
        };
        if (w !== drag.lastW || h !== drag.lastH) {
          const styles = {
            "box-sizing": "border-box",
            "max-width": "none",
          };
          if (moveE || moveW || drag.isCorner) styles.width = `${w}px`;
          if ((moveN || moveS || drag.isCorner) && !widthOnlyReflow)
            styles.height = `${h}px`;
          apply(selected, { styles });
          // Closed-loop anchor correction: works cleanly inside CSS Grid, Flexbox, and absolute layouts
          const curData = ruleData(selected);
          const curDx = curData.dx || 0;
          const curDy = curData.dy || 0;
          const actual = selected.getBoundingClientRect();
          const fixX = moveW
            ? anchorRight - (actual.right - p.left)
            : moveE
              ? drag.startLeft - (actual.left - p.left)
              : 0;
          const fixY = moveN
            ? anchorBottom - (actual.bottom - p.top)
            : moveS
              ? drag.startTop - (actual.top - p.top)
              : 0;
          if (Math.abs(fixX) >= 0.5 || Math.abs(fixY) >= 0.5) {
            const nextDx = Math.round(curDx + fixX);
            const nextDy = Math.round(curDy + fixY);
            apply(selected, {
              dx: nextDx,
              dy: nextDy,
              baseTransform: drag.baseTransform,
            });
            drag.lastDx = nextDx;
            drag.lastDy = nextDy;
          }
          drag.lastW = w;
          drag.lastH = h;
        }
      } else {
        let left = drag.startLeft + dx,
          top = drag.startTop + dy;
        if (shouldSnap) {
          const xSnap = findSnap(
            [left, left + drag.width / 2, left + drag.width],
            drag.snapLines.x,
          );
          const ySnap = findSnap(
            [top, top + drag.height / 2, top + drag.height],
            drag.snapLines.y,
            true,
          );
          if (xSnap) {
            left += xSnap.delta;
            guides.push({ ...xSnap.line, axis: "x" });
          } else if (gridVisible) {
            left = Math.round(left / baseGrid) * baseGrid;
          } else {
            left = Math.round(left);
          }
          if (ySnap) {
            top += ySnap.delta;
            guides.push({ ...ySnap.line, axis: "y" });
          } else if (gridVisible) {
            top = Math.round(top / baseGrid) * baseGrid;
          } else {
            top = Math.round(top);
          }
        } else {
          left = Math.round(left);
          top = Math.round(top);
        }
        target = {
          left,
          top,
          width: drag.width,
          height: drag.height,
        };
        const nextDx = drag.dx + (left - drag.startLeft),
          nextDy = drag.dy + (top - drag.startTop);
        if (
          nextDx !== drag.lastDx ||
          nextDy !== drag.lastDy
        ) {
          const moveX = nextDx - drag.dx,
            moveY = nextDy - drag.dy;
          apply(selected, {
            dx: nextDx,
            dy: nextDy,
            baseTransform: drag.baseTransform,
          });
          if (drag.followers?.length) {
            drag.followers.forEach((f) => {
              const fd = ruleData(f.el);
              fd.dx = f.dx + moveX;
              fd.dy = f.dy + moveY;
              fd.baseTransform = f.baseTransform;
              f.el.dataset.folioOverrides = JSON.stringify(fd);
            });
            rebuildRules();
          }
          drag.lastDx = nextDx;
          drag.lastDy = nextDy;
        }
      }
      renderGuides(guides, target, p);
      updateOutline();
    });
    const endDrag = () => {
      if (marquee) {
        const wasActive = marquee.active;
        marquee = null;
        if (marqueeBox) marqueeBox.hidden = true;
        if (!wasActive) {
          select(null);
        } else {
          clearGuides();
          updateOutline();
          emitState();
        }
        return;
      }
      if (!drag) return;
      if (!drag.moved) undo.pop();
      drag = null;
      clearGuides();
      commit();
    };
    document.addEventListener("pointerup", endDrag);
    document.addEventListener("pointercancel", endDrag);
    document.addEventListener("pointerleave", () => updateHover(null));
    document.addEventListener(
      "dblclick",
      (e) => {
        if (selected && selected.contains(e.target)) {
          e.preventDefault();
          startText();
        }
      },
      true,
    );
    document.addEventListener("focusout", () => {
      if (editing)
        setTimeout(() => {
          if (editing && !editing.contains(document.activeElement))
            finishText();
        }, 0);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        finishText();
        select(null);
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !editing &&
        e.key.toLowerCase() === "a"
      ) {
        e.preventDefault();
        selectAllOnPage();
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !editing &&
        ["z", "y"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        history(e.key.toLowerCase() === "y" || e.shiftKey ? "redo" : "undo");
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !editing &&
        selected &&
        e.key.toLowerCase() === "d"
      ) {
        e.preventDefault();
        duplicateSelectedElements();
      }
      if (
        !editing &&
        selected &&
        (e.key === "Delete" || e.key === "Backspace")
      ) {
        e.preventDefault();
        deleteSelectedElements();
      }
      if (
        !editing &&
        selected &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
      ) {
        e.preventDefault();
        checkpoint();
        const step = e.shiftKey ? 10 : 1;
        const targets = selectedSet.size > 1 ? [...selectedSet] : [selected];
        targets.forEach((el) => {
          const d = ruleData(el),
            cs = getComputedStyle(el);
          apply(el, {
            dx:
              (d.dx || 0) +
              (e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0),
            dy:
              (d.dy || 0) +
              (e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0),
            baseTransform:
              d.baseTransform ?? (cs.transform === "none" ? "" : cs.transform),
          });
        });
        commit();
      }
    });
    const syncOverlay = () => {
      updateOutline();
      renderGrid();
      renderOverflows();
    };
    window.addEventListener("scroll", syncOverlay);
    window.addEventListener("resize", syncOverlay);
    window.addEventListener("blur", finishText);
  };
  const ensureMultiPageCapable = () => {
    if (slideMode === "single" && pages.length === 1) {
      pages[0].setAttribute("data-folio-slide", "");
      slideMode = "slide";
    }
  };
  const nextUniqueId = () => {
    const used = new Set(
      [...document.querySelectorAll("[data-folio-id]")].map(
        (el) => el.dataset.folioId,
      ),
    );
    while (used.has(`f${++nodeSequence}`)) {
      /* advance */
    }
    return `f${nodeSequence}`;
  };
  const ensurePageRelative = (page) => {
    if (getComputedStyle(page).position === "static") {
      page.style.position = "relative";
    }
  };
  const deleteSelectedElements = () => {
    const targets = (selectedSet.size ? [...selectedSet] : selected ? [selected] : []).filter(
      (el) => el && el.isConnected && !pages.includes(el),
    );
    if (!targets.length) return;
    finishText();
    checkpoint();
    targets.forEach((el) => el.remove());
    selected = null;
    selectedSet = new Set();
    assignNodes(pages[pageIndex]);
    rebuildRules();
    commit();
  };
  const duplicateSelectedElements = () => {
    const targets = (selectedSet.size ? [...selectedSet] : selected ? [selected] : []).filter(
      (el) => el && el.isConnected && !pages.includes(el),
    );
    if (!targets.length) return;
    finishText();
    checkpoint();
    const clones = [];
    targets.forEach((el) => {
      const clone = el.cloneNode(true);
      const stripAndReassign = (node) => {
        if (!(node instanceof Element)) return;
        node.removeAttribute("id");
        node.removeAttribute("data-source-id");
        node.removeAttribute("data-edit-id");
        if (node.hasAttribute("data-folio-id")) {
          node.dataset.folioId = nextUniqueId();
        }
      };
      stripAndReassign(clone);
      clone.querySelectorAll("*").forEach(stripAndReassign);
      clone.setAttribute("data-folio-inserted", "1");
      el.after(clone);
      const d = ruleData(clone),
        cs = getComputedStyle(el);
      apply(clone, {
        dx: (d.dx || 0) + 24,
        dy: (d.dy || 0) + 24,
        baseTransform:
          d.baseTransform ?? (cs.transform === "none" ? "" : cs.transform),
      });
      clones.push(clone);
    });
    assignNodes(pages[pageIndex]);
    selectedSet = new Set(clones);
    selected = clones.at(-1) || null;
    rebuildRules();
    commit();
  };
  const insertElementOnPage = (payload) => {
    const page = pages[pageIndex];
    if (!page) return;
    finishText();
    checkpoint();
    ensurePageRelative(page);
    const rect = page.getBoundingClientRect();
    const pw = rect.width || 960;
    const ph = rect.height || 540;
    const offset = ((insertSequence++ % 6) - 2) * 18;
    const accent = documentColors[0] || "#164be8";
    const bodyFont = getComputedStyle(page).fontFamily || "system-ui, sans-serif";
    const type = payload?.type || "text";
    let el;
    if (type === "heading") {
      el = document.createElement("h2");
      el.textContent = "双击输入标题";
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.14 + offset)}px;top:${Math.round(ph * 0.18 + offset)}px;width:${Math.round(Math.min(pw * 0.65, 520))}px;margin:0;font-family:${bodyFont};font-size:32px;font-weight:700;line-height:1.25;color:#182238;z-index:20;`;
    } else if (type === "text") {
      el = document.createElement("p");
      el.textContent = "双击输入正文内容，拖动可自由摆放位置。";
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.14 + offset)}px;top:${Math.round(ph * 0.34 + offset)}px;width:${Math.round(Math.min(pw * 0.52, 420))}px;margin:0;font-family:${bodyFont};font-size:18px;line-height:1.6;color:#334155;z-index:20;`;
    } else if (type === "image" && typeof payload?.src === "string" && /^data:image\//.test(payload.src)) {
      el = document.createElement("img");
      el.src = payload.src;
      el.alt = payload.alt || "插入的图片";
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.28 + offset)}px;top:${Math.round(ph * 0.24 + offset)}px;width:${Math.round(Math.min(pw * 0.38, 320))}px;height:${Math.round(Math.min(ph * 0.38, 220))}px;object-fit:contain;border-radius:8px;z-index:20;`;
    } else if (type === "pill") {
      el = document.createElement("div");
      el.textContent = "核心要点";
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.2 + offset)}px;top:${Math.round(ph * 0.22 + offset)}px;padding:8px 18px;border-radius:999px;background:${accent};color:#ffffff;font-family:${bodyFont};font-size:14px;font-weight:600;line-height:1.3;display:inline-flex;align-items:center;justify-content:center;z-index:20;`;
    } else if (type === "circle") {
      el = document.createElement("div");
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.38 + offset)}px;top:${Math.round(ph * 0.34 + offset)}px;width:120px;height:120px;border-radius:50%;background:${accent};opacity:0.18;z-index:10;`;
    } else if (type === "divider") {
      el = document.createElement("div");
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.14)}px;top:${Math.round(ph * 0.5 + offset)}px;width:${Math.round(pw * 0.72)}px;height:3px;border-radius:2px;background:${accent};opacity:0.45;z-index:15;`;
    } else {
      el = document.createElement("div");
      el.style.cssText = `position:absolute;left:${Math.round(pw * 0.22 + offset)}px;top:${Math.round(ph * 0.28 + offset)}px;width:280px;height:150px;border-radius:14px;background:#f4f7fc;border:1.5px solid #d5dfef;z-index:10;`;
    }
    el.setAttribute("data-folio-inserted", "1");
    el.dataset.folioId = nextUniqueId();
    page.append(el);
    assignNodes(page);
    selected = el;
    selectedSet = new Set([el]);
    commit();
  };
  const createTemplatePage = (template = "blank") => {
    const current = pages[pageIndex];
    const size = pageSizes.get(current) || { width: 1280, height: 720 };
    const bg = rgbaToHex(getComputedStyle(current).backgroundColor) || "#ffffff";
    const font = getComputedStyle(current).fontFamily || 'system-ui, "PingFang SC", sans-serif';
    const accent = documentColors[0] || "#164be8";
    const isDark = (() => {
      const hex = bg.replace("#", "");
      if (hex.length !== 6) return false;
      const r = parseInt(hex.slice(0, 2), 16),
        g = parseInt(hex.slice(2, 4), 16),
        b = parseInt(hex.slice(4, 6), 16);
      return (r * 299 + g * 587 + b * 114) / 1000 < 120;
    })();
    const fg = isDark ? "#f8fafc" : "#182238";
    const muted = isDark ? "#cbd5e1" : "#64748b";
    const cardBg = isDark ? "rgba(255,255,255,0.08)" : "#f6f8fc";
    const cardBorder = isDark ? "rgba(255,255,255,0.14)" : "#e2e8f0";
    const page = document.createElement("section");
    if (slideMode === "page") page.className = "page";
    else page.setAttribute("data-folio-slide", "");
    const w = Math.round(size.width || 1280),
      h = Math.round(size.height || 720);
    const padX = Math.round(w * 0.07),
      padY = Math.round(h * 0.09);
    page.style.cssText = `position:relative;width:${w}px;height:${h}px;background:${bg};color:${fg};font-family:${font};padding:${padY}px ${padX}px;box-sizing:border-box;overflow:hidden;`;
    if (template === "cover") {
      page.innerHTML = `<div style="display:flex;flex-direction:column;justify-content:center;height:100%;gap:18px"><span style="display:inline-block;width:fit-content;padding:6px 14px;border-radius:999px;background:${accent};color:#fff;font-size:13px;font-weight:600;letter-spacing:0.06em">NEW SECTION</span><h1 style="margin:0;font-size:${Math.round(w * 0.055)}px;line-height:1.12;font-weight:700;color:${fg}">双击编辑章节主标题</h1><p style="margin:0;max-width:68%;font-size:${Math.round(w * 0.019)}px;line-height:1.6;color:${muted}">补充这一章的核心结论、时间背景或汇报人信息。</p></div>`;
    } else if (template === "two-col") {
      page.innerHTML = `<h2 style="margin:0 0 24px;font-size:${Math.round(w * 0.032)}px;line-height:1.25;font-weight:700;color:${fg}">左右对比版式</h2><div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;height:calc(100% - 76px)"><div style="background:${cardBg};border:1px solid ${cardBorder};border-radius:14px;padding:24px"><h3 style="margin:0 0 12px;font-size:20px;color:${accent}">要点一</h3><p style="margin:0;font-size:15px;line-height:1.7;color:${muted}">双击编辑左侧内容，或继续添加新的文字和图片块。</p></div><div style="background:${cardBg};border:1px solid ${cardBorder};border-radius:14px;padding:24px"><h3 style="margin:0 0 12px;font-size:20px;color:${accent}">要点二</h3><p style="margin:0;font-size:15px;line-height:1.7;color:${muted}">双击编辑右侧内容，与左侧形成清晰的对比结构。</p></div></div>`;
    } else if (template === "title-body") {
      page.innerHTML = `<h2 style="margin:0 0 16px;font-size:${Math.round(w * 0.034)}px;line-height:1.22;font-weight:700;color:${fg}">双击输入页面标题</h2><p style="margin:0 0 20px;font-size:17px;line-height:1.7;color:${muted};max-width:82%">这里可以放置本页核心摘要、数据结论或行动建议。点击顶部插入按钮，随时添加文本框、图片或形状。</p>`;
    } else {
      page.innerHTML = `<h2 style="margin:0;font-size:28px;font-weight:600;color:${fg}">空白页</h2>`;
    }
    return page;
  };
  const alignSelectedElements = (mode) => {
    const page = pages[pageIndex];
    if (!page) return;
    const targets = (selectedSet.size ? [...selectedSet] : selected ? [selected] : []).filter(
      (el) => el && el.isConnected && pageFor(el) === page,
    );
    if (!targets.length) return;
    finishText();
    checkpoint();
    const p = page.getBoundingClientRect();
    const items = targets.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        el,
        left: r.left - p.left,
        top: r.top - p.top,
        width: r.width,
        height: r.height,
        right: r.right - p.left,
        bottom: r.bottom - p.top,
      };
    });
    const shiftEl = (item, deltaX, deltaY) => {
      if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) return;
      const d = ruleData(item.el),
        cs = getComputedStyle(item.el);
      apply(item.el, {
        dx: Math.round((d.dx || 0) + deltaX),
        dy: Math.round((d.dy || 0) + deltaY),
        baseTransform:
          d.baseTransform ?? (cs.transform === "none" ? "" : cs.transform),
      });
    };
    if (items.length === 1) {
      const it = items[0];
      const pad = 40;
      if (mode === "left") shiftEl(it, pad - it.left, 0);
      if (mode === "center-x") shiftEl(it, (p.width - it.width) / 2 - it.left, 0);
      if (mode === "right") shiftEl(it, p.width - pad - it.width - it.left, 0);
      if (mode === "top") shiftEl(it, 0, pad - it.top);
      if (mode === "center-y") shiftEl(it, 0, (p.height - it.height) / 2 - it.top);
      if (mode === "bottom") shiftEl(it, 0, p.height - pad - it.height - it.top);
    } else if (mode === "distribute-x" && items.length >= 3) {
      const sorted = [...items].sort((a, b) => a.left - b.left);
      const minL = sorted[0].left;
      const maxR = sorted[sorted.length - 1].right;
      const totalW = sorted.reduce((s, it) => s + it.width, 0);
      const gap = (maxR - minL - totalW) / (sorted.length - 1);
      let cursor = minL;
      sorted.forEach((it) => {
        shiftEl(it, cursor - it.left, 0);
        cursor += it.width + gap;
      });
    } else if (mode === "distribute-y" && items.length >= 3) {
      const sorted = [...items].sort((a, b) => a.top - b.top);
      const minT = sorted[0].top;
      const maxB = sorted[sorted.length - 1].bottom;
      const totalH = sorted.reduce((s, it) => s + it.height, 0);
      const gap = (maxB - minT - totalH) / (sorted.length - 1);
      let cursor = minT;
      sorted.forEach((it) => {
        shiftEl(it, 0, cursor - it.top);
        cursor += it.height + gap;
      });
    } else {
      const minL = Math.min(...items.map((it) => it.left));
      const maxR = Math.max(...items.map((it) => it.right));
      const minT = Math.min(...items.map((it) => it.top));
      const maxB = Math.max(...items.map((it) => it.bottom));
      const midX = (minL + maxR) / 2;
      const midY = (minT + maxB) / 2;
      items.forEach((it) => {
        if (mode === "left") shiftEl(it, minL - it.left, 0);
        if (mode === "center-x") shiftEl(it, midX - (it.left + it.width / 2), 0);
        if (mode === "right") shiftEl(it, maxR - it.right, 0);
        if (mode === "top") shiftEl(it, 0, minT - it.top);
        if (mode === "center-y") shiftEl(it, 0, midY - (it.top + it.height / 2));
        if (mode === "bottom") shiftEl(it, 0, maxB - it.bottom);
      });
    }
    commit();
  };
  const fitSelectedText = () => {
    if (!selected || kindOf(selected) !== "text") return;
    const page = pageFor(selected);
    if (!page) return;
    finishText();
    checkpoint();
    const cs = getComputedStyle(selected);
    let size = parseFloat(cs.fontSize) || 16;
    const ratio = (parseFloat(cs.lineHeight) || size * 1.35) / size;
    const minSize = 10;
    const fits = () => {
      const r = selected.getBoundingClientRect(),
        p = page.getBoundingClientRect();
      const boxOk =
        selected.scrollHeight <= selected.clientHeight + 2 &&
        selected.scrollWidth <= selected.clientWidth + 2;
      const pageOk =
        r.left >= p.left - 2 &&
        r.right <= p.right + 2 &&
        r.top >= p.top - 2 &&
        r.bottom <= p.bottom + 2;
      return boxOk && pageOk;
    };
    let steps = 0;
    while (!fits() && size > minSize && steps < 40) {
      size = Math.max(minSize, Math.round((size - Math.max(1, size * 0.08)) * 10) / 10);
      apply(selected, {
        styles: {
          "font-size": `${size}px`,
          "line-height": `${Math.round(size * ratio * 10) / 10}px`,
        },
      });
      steps++;
    }
    commit();
  };
  const sanitizeFragmentNodes = (html) => {
    const parsed = new DOMParser().parseFromString(html, "text/html");
    parsed
      .querySelectorAll("script,iframe,object,embed,form,base,meta")
      .forEach((n) => n.remove());
    parsed.body.querySelectorAll("*").forEach((n) => {
      [...n.attributes].forEach((attr) => {
        if (
          /^on/i.test(attr.name) ||
          (/^(href|src|xlink:href)$/i.test(attr.name) &&
            /^\s*javascript:/i.test(attr.value))
        ) {
          n.removeAttribute(attr.name);
        }
      });
    });
    return [...parsed.body.childNodes].filter(
      (n) =>
        n.nodeType === Node.ELEMENT_NODE ||
        (n.nodeType === Node.TEXT_NODE && n.textContent.trim()),
    );
  };
  const history = (direction) => {
    finishText();
    const from = direction === "undo" ? undo : redo,
      to = direction === "undo" ? redo : undo;
    if (!from.length) return;
    to.push(serialize());
    send("restore", { html: from.pop(), undo, redo, page: pageIndex });
  };
  window.addEventListener("message", (e) => {
    if (
      e.source !== parent ||
      e.origin !== parentOrigin ||
      e.data?.folio !== channel
    )
      return;
    const { action, value } = e.data;
    if (action === "page") showPage(value);
    if (action === "grid") {
      gridVisible = Boolean(value);
      renderGrid();
      clearGuides();
      emitState();
    }
    if (action === "snap") {
      snapEnabled = Boolean(value);
      clearGuides();
      emitState();
    }
    if (action === "aspectLock") {
      aspectLocked = Boolean(value);
    }
    if (action === "selectAll") {
      selectAllOnPage();
    }
    if (action === "select")
      select(candidates.find((el) => el.dataset.folioId === value) || null);
    if (action === "toggleSelect") {
      const target = candidates.find((el) => el.dataset.folioId === value);
      if (target) toggleSelect(target);
    }
    if (action === "addPage") {
      finishText();
      checkpoint();
      ensureMultiPageCapable();
      const newPage = createTemplatePage(value?.template || "title-body");
      pages[pageIndex].after(newPage);
      pages.splice(pageIndex + 1, 0, newPage);
      refreshDocumentStructure(pageIndex + 1);
      commit();
    }
    if (action === "duplicatePage") {
      const idx =
        typeof value?.index === "number"
          ? clip(value.index, 0, pages.length - 1)
          : pageIndex;
      finishText();
      checkpoint();
      ensureMultiPageCapable();
      const orig = pages[idx];
      const clone = orig.cloneNode(true);
      clone.removeAttribute("data-folio-hidden");
      clone.removeAttribute("data-folio-force-display");
      clone.removeAttribute("data-folio-page-key");
      if (clone.id) clone.id = `${clone.id}-copy-${Date.now().toString(36)}`;
      const reassign = (node) => {
        if (!(node instanceof Element)) return;
        if (node !== clone && node.id)
          node.id = `${node.id}-${Date.now().toString(36)}`;
        node.removeAttribute("data-source-id");
        node.removeAttribute("data-edit-id");
        if (node.hasAttribute("data-folio-id")) {
          node.dataset.folioId = nextUniqueId();
        }
      };
      reassign(clone);
      clone.querySelectorAll("*").forEach(reassign);
      orig.after(clone);
      pages.splice(idx + 1, 0, clone);
      refreshDocumentStructure(idx + 1);
      commit();
    }
    if (action === "deletePage") {
      if (pages.length <= 1) {
        send("error", { message: "文档至少需要保留 1 页，无法删除最后一页。" });
        return;
      }
      const idx =
        typeof value?.index === "number"
          ? clip(value.index, 0, pages.length - 1)
          : pageIndex;
      finishText();
      checkpoint();
      pages[idx].remove();
      pages.splice(idx, 1);
      refreshDocumentStructure(Math.min(idx, pages.length - 1));
      commit();
    }
    if (action === "reorderPage") {
      const from = clip(Number(value?.from), 0, pages.length - 1);
      const to = clip(Number(value?.to), 0, pages.length - 1);
      if (from === to || !pages[from] || !pages[to]) return;
      finishText();
      checkpoint();
      const moving = pages[from];
      const target = pages[to];
      if (from < to) target.after(moving);
      else target.before(moving);
      pages.splice(from, 1);
      pages.splice(to, 0, moving);
      refreshDocumentStructure(to);
      commit();
    }
    if (action === "insertElement") insertElementOnPage(value);
    if (action === "deleteSelected") deleteSelectedElements();
    if (action === "duplicateSelected") duplicateSelectedElements();
    if (action === "layerOrder" && selected) {
      finishText();
      checkpoint();
      const page = pageFor(selected);
      const siblings = candidates.filter((el) => pageFor(el) === page);
      const zValues = siblings
        .map((el) => Number.parseInt(getComputedStyle(el).zIndex, 10))
        .filter(Number.isFinite);
      const maxZ = zValues.length ? Math.max(...zValues) : 1;
      const minZ = zValues.length ? Math.min(...zValues) : 0;
      const curZ = Number.parseInt(getComputedStyle(selected).zIndex, 10) || 0;
      let nextZ = curZ;
      if (value === "front") nextZ = maxZ + 1;
      else if (value === "forward") nextZ = curZ + 1;
      else if (value === "backward") nextZ = Math.max(0, curZ - 1);
      else if (value === "back") nextZ = Math.max(0, minZ - 1);
      const patchStyles = { "z-index": String(nextZ) };
      if (getComputedStyle(selected).position === "static") {
        patchStyles.position = "relative";
      }
      apply(selected, { styles: patchStyles });
      commit();
    }
    if (action === "selectParent" && selected) {
      const parent = findSelectableParent(selected);
      if (parent) {
        parent.dataset.folioContainer = "1";
        if (!parent.dataset.folioId) parent.dataset.folioId = nextUniqueId();
        if (!candidates.includes(parent)) candidates.push(parent);
        select(parent);
      }
    }
    if (action === "alignSelected") alignSelectedElements(value);
    if (action === "fitText") fitSelectedText();
    if (action === "updateChart" && selected) {
      finishText();
      checkpoint();
      if (applyChartData(selected, value)) {
        commit();
      } else {
        undo.pop();
        send("error", { message: "未能更新图表数据，请确认图表仍处于有效状态。" });
      }
    }
    if (action === "updateTable" && selected) {
      const table = findNearestTable(selected);
      if (table) {
        finishText();
        checkpoint();
        applyTableData(table, value);
        assignNodes(pages[pageIndex]);
        if (!selected.isConnected) {
          selected = table;
          selectedSet = new Set([table]);
        }
        commit();
      }
    }
    if (action === "replaceHtml" && selected && typeof value === "string") {
      try {
        const nodes = sanitizeFragmentNodes(value);
        if (!nodes.length) {
          send("error", { message: "粘贴的 HTML 片段为空或被安全策略过滤。" });
          return;
        }
        finishText();
        checkpoint();
        const oldId = selected.dataset.folioId;
        let replacement;
        if (nodes.length === 1 && nodes[0] instanceof Element) {
          replacement = document.importNode(nodes[0], true);
        } else {
          replacement = document.createElement("div");
          nodes.forEach((n) => replacement.append(document.importNode(n, true)));
        }
        replacement.dataset.folioId = oldId || nextUniqueId();
        replacement.dataset.folioContainer = "1";
        selected.replaceWith(replacement);
        assignNodes(pages[pageIndex]);
        selected = replacement;
        selectedSet = new Set([replacement]);
        rebuildRules();
        commit();
      } catch (err) {
        undo.pop();
        send("error", { message: err?.message || "局部 HTML 替换失败。" });
      }
    }
    if (action === "quickLayout" && selected) {
      finishText();
      checkpoint();
      const preset = value;
      if (preset === "cols-2") {
        apply(selected, {
          styles: {
            display: "grid",
            "grid-template-columns": "repeat(2, minmax(0, 1fr))",
            gap: "20px",
          },
        });
      } else if (preset === "cols-3") {
        apply(selected, {
          styles: {
            display: "grid",
            "grid-template-columns": "repeat(3, minmax(0, 1fr))",
            gap: "16px",
          },
        });
      } else if (preset === "stack") {
        apply(selected, {
          styles: {
            display: "flex",
            "flex-direction": "column",
            gap: "12px",
          },
        });
      } else if (preset === "center") {
        apply(selected, {
          styles: {
            "text-align": "center",
            "align-items": "center",
            "justify-content": "center",
          },
        });
      } else if (preset === "tight") {
        apply(selected, {
          styles: {
            padding: "12px",
            gap: "8px",
          },
        });
      } else if (preset === "spacious") {
        apply(selected, {
          styles: {
            padding: "28px",
            gap: "20px",
          },
        });
      }
      commit();
    }
    if (action === "editText") startText();
    if (action === "finishText") finishText();
    if (action === "history") history(value);
    if (action === "setHistory") {
      undo = value.undo;
      redo = value.redo;
      showPage(value.page);
    }
    if (action === "patch" && selected) {
      finishText();
      checkpoint();
      const d = ruleData(selected),
        cs = getComputedStyle(selected);
      if (value.x !== undefined || value.y !== undefined) {
        const r = selected.getBoundingClientRect(),
          p = pageFor(selected).getBoundingClientRect();
        apply(selected, {
          dx:
            (d.dx || 0) +
            (value.x !== undefined ? value.x - (r.left - p.left) : 0),
          dy:
            (d.dy || 0) +
            (value.y !== undefined ? value.y - (r.top - p.top) : 0),
          baseTransform:
            d.baseTransform ?? (cs.transform === "none" ? "" : cs.transform),
        });
      }
      if (value.styles)
        setStyles(selected, value.styles, value.scope || "single");
      if (value.text !== undefined) selected.textContent = value.text;
      commit();
    }
    if (action === "restoreFont" && selected) {
      checkpoint();
      const targets = scopeTargets(value?.scope || "single");
      const groups = new Map();
      targets.forEach((el) => {
        const family =
          originalData(el).fontFamily || getComputedStyle(el).fontFamily;
        if (!groups.has(family)) groups.set(family, []);
        groups.get(family).push(el);
      });
      groups.forEach((items, family) =>
        setStyles(
          selected,
          { "font-family": family },
          value?.scope || "single",
          false,
          targets.length > 1 ? items : null,
        ),
      );
      commit();
    }
    if (
      action === "installFont" &&
      selected &&
      selected.dataset.folioId === value.targetId
    ) {
      const target = selected,
        scope = value.scope || "single";
      checkpoint();
      let fontStyle = document.querySelector(
        `style[data-folio-font="${CSS.escape(value.id)}"]`,
      );
      if (!fontStyle) {
        fontStyle = document.createElement("style");
        fontStyle.dataset.folioFont = value.id;
        fontStyle.textContent = value.css;
        document.head.append(fontStyle);
      }
      Promise.all([
        document.fonts.load(`400 16px "${value.family}"`),
        document.fonts.load(`700 16px "${value.family}"`),
      ])
        .then(() => {
          setStyles(
            target,
            { "font-family": `"${value.family}", ${value.fallback}` },
            scope,
          );
          rememberFont(`"${value.family}", ${value.fallback}`, true);
          commit();
          send("fontReady");
        })
        .catch(() =>
          send("error", {
            message: "字体没有成功加载，请重试。原来的字体没有替换。",
          }),
        );
    }
    if (action === "graphic" && selected instanceof SVGSVGElement) {
      if (!graphicTransaction) checkpoint();
      const targets = scopeTargets(value.scope || "single");
      if (value.styles) {
        if (value.styles.color) targets.forEach(recolorGraphic);
        setStyles(
          selected,
          value.styles,
          value.scope || "single",
          graphicInk(selected) !== selected,
        );
      }
      if (value.scale !== undefined || value.rotation !== undefined)
        targets.forEach((el) => editGraphic(el, value));
      commit();
    }
    if (action === "beginGraphic" && selected instanceof SVGSVGElement) {
      checkpoint();
      graphicTransaction = true;
    }
    if (action === "endGraphic") {
      graphicTransaction = false;
      commit();
    }
    if (action === "beginBackground") {
      checkpoint();
      backgroundTransaction = true;
    }
    if (action === "endBackground") {
      backgroundTransaction = false;
      commit();
    }
    if (action === "background" && pages.length) {
      const mode = value?.mode || "apply",
        targets = value?.scope === "all" ? pages : [pages[pageIndex]];
      if (mode === "apply") {
        const source = value?.background?.src;
        if (
          typeof source !== "string" ||
          !/^data:image\/(?:svg\+xml|png|jpe?g|webp|gif)(?:;|,)/i.test(source) ||
          source.length > 20 * 1024 * 1024
        ) {
          send("error", { message: "底纹图片格式不支持，或文件超过 15 MB。" });
        } else {
          if (!backgroundTransaction) checkpoint();
          targets.forEach((page) =>
            applyPageBackground(page, value.background),
          );
          commit();
        }
      } else if (
        (mode === "opacity" || mode === "fit") &&
        targets.some((page) => readBackground(page))
      ) {
        if (!backgroundTransaction) checkpoint();
        targets.forEach((page) =>
          updatePageBackground(
            page,
            mode === "opacity"
              ? { opacity: value.opacity }
              : { fit: value.fit },
          ),
        );
        commit();
      } else if (
        mode === "remove" &&
        targets.some((page) => readBackground(page))
      ) {
        checkpoint();
        targets.forEach(removePageBackground);
        commit();
      }
    }
    if (action === "replaceSvg" && selected instanceof SVGSVGElement) {
      try {
        checkpoint();
        replaceSvg(selected, value);
        commit();
      } catch (error) {
        undo.pop();
        send("error", { message: error.message });
      }
    }
    if (
      action === "image" &&
      selected &&
      typeof value === "string" &&
      /^data:image\//.test(value)
    ) {
      checkpoint();
      if (selected.tagName === "IMG") {
        selected.src = value;
        selected.removeAttribute("srcset");
      } else
        apply(selected, { styles: { "background-image": `url("${value}")` } });
      commit();
    }
    if (action === "reset" && selected) {
      checkpoint();
      delete selected.dataset.folioOverrides;
      if (selected instanceof SVGSVGElement && selected.dataset.folioGraphic) {
        const base = JSON.parse(selected.dataset.folioGraphicBase || "{}");
        if (base.baseTransform)
          graphicInk(selected).setAttribute(
            "transform",
            `matrix(${base.baseTransform.join(" ")})`,
          );
        delete selected.dataset.folioGraphic;
      }
      rebuildRules();
      commit();
    }
    if (action === "export") {
      finishText();
      send("export", { html: serialize() });
    }
    if (action === "print") {
      finishText();
      selected = null;
      updateOutline();
      window.print();
    }
  });
  if (document.readyState === "complete") init();
  else window.addEventListener("load", init, { once: true });
})();
