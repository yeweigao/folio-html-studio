import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const artifacts = `${root}.qa`;
const port = 4180;
const url = `http://127.0.0.1:${port}`;

async function launch() {
  try {
    return await chromium.launch();
  } catch (error) {
    const executablePath =
      process.env.FOLIO_CHROME ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    try {
      await access(executablePath);
    } catch {
      throw error;
    }
    return chromium.launch({ executablePath });
  }
}

async function loaded(page, count) {
  await page
    .locator('.paper-wrap[aria-busy="false"]')
    .waitFor({ timeout: 20000 });
  if (count !== undefined) {
    await page.waitForFunction(
      (n) =>
        document
          .querySelector(".page-total")
          ?.textContent?.replace(/\s/g, "") === `/${n}`,
      count,
      { timeout: 15000 },
    );
  }
  return page.frames().find((frame) => frame.parentFrame());
}

const aiMarkdownReply = `好的，这里为你生成了一份 3 页的 16:9 HTML 演示文稿，包含 Chart.js 图表、SVG 柱状图与数据表格：

\`\`\`html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>AI 生成季度汇报</title>
<script src="https://evil.untrusted.example/tracker.js"></script>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Arial, sans-serif; background: #111; }
  .slide { display: none; width: 1280px; height: 720px; padding: 56px; position: relative; background: #ffffff; color: #182238; overflow: hidden; }
  .slide.active { display: flex; flex-direction: column; gap: 20px; }
  .fixed-nav { position: fixed; bottom: 12px; right: 12px; z-index: 999; }
  .card { background: #f5f7fb; border: 1px solid #dce3ef; border-radius: 14px; padding: 24px; }
  .box-a { position: absolute; left: 80px; top: 460px; width: 180px; height: 60px; background: #e8efff; }
  .box-b { position: absolute; left: 360px; top: 500px; width: 180px; height: 60px; background: #ffe8ef; }
  .clipped-note { position: absolute; left: 760px; top: 460px; width: 220px; height: 48px; overflow: hidden; font-size: 28px; line-height: 36px; margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 10px 12px; border: 1px solid #dfe5ee; text-align: left; }
</style>
</head>
<body>
  <div class="fixed-nav"><button>Prev</button><button>Next</button></div>

  <section class="slide active" id="s1">
    <h1>季度增长总览</h1>
    <div class="card" id="target-card">
      <h3 class="card-title">核心亮点</h3>
      <p>自然访问提升明显，可视化编辑器大幅降低了返工成本。</p>
    </div>
    <div class="card" id="sibling-card">
      <p>保持不变的相邻卡片</p>
    </div>
    <div class="box-a">对象 A</div>
    <div class="box-b">对象 B</div>
    <p class="clipped-note">这是一段故意写得很长很长很长一定会超出固定高度容器的溢出测试文字内容</p>
  </section>

  <section class="slide" id="s2">
    <h2>SVG 与 Chart.js 数据图</h2>
    <div style="display:flex;gap:32px;align-items:flex-start">
      <svg id="svg-chart" viewBox="0 0 420 240" width="420" height="240" style="flex-shrink:0">
        <rect id="bar-q1" x="40" y="120" width="50" height="80" fill="#164be8" data-label="Q1" data-value="120"/>
        <text id="val-q1" x="65" y="110" text-anchor="middle" font-size="14">120</text>
        <text x="65" y="220" text-anchor="middle" font-size="13">Q1</text>
        <rect id="bar-q2" x="140" y="60" width="50" height="140" fill="#164be8" data-label="Q2" data-value="240"/>
        <text id="val-q2" x="165" y="50" text-anchor="middle" font-size="14">240</text>
        <text x="165" y="220" text-anchor="middle" font-size="13">Q2</text>
      </svg>
      <canvas id="cjs-canvas" width="420" height="200" style="width:420px;height:200px;flex-shrink:0"></canvas>
    </div>
    <script>
      (function () {
        const registry = new Map();
        window.Chart = {
          instances: {},
          getChart: (el) => registry.get(el) || null,
        };
        const canvas = document.getElementById("cjs-canvas");
        const inst = {
          canvas,
          config: { type: "bar", options: { plugins: { title: { text: "月度转化" } } } },
          data: {
            labels: ["一月", "二月"],
            datasets: [{ label: "付费人数", data: [40, 85], backgroundColor: "#164be8", borderColor: "#164be8" }],
          },
          updateCalls: 0,
          update() {
            this.updateCalls++;
            const ctx = canvas.getContext("2d");
            if (ctx) {
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              ctx.fillStyle = this.data.datasets[0]?.backgroundColor || "#164be8";
              ctx.fillRect(10, 10, 80, 80);
            }
          },
        };
        registry.set(canvas, inst);
        window.Chart.instances["c0"] = inst;
        inst.update();
      })();
    </script>
  </section>

  <section class="slide" id="s3">
    <h2>渠道明细表</h2>
    <table id="metrics-table">
      <thead><tr><th>渠道</th><th>人数</th></tr></thead>
      <tbody>
        <tr><td>社区</td><td>1200</td></tr>
        <tr><td>搜索</td><td>860</td></tr>
      </tbody>
    </table>
  </section>
</body>
</html>
\`\`\`

希望这份汇报符合你的预期！`;

test(
  "Studio upgrades: paste AI HTML, slide flattening, page/element Canva CRUD, multi-align, overflow fit, charts/tables, surgical patch, present mode",
  { timeout: 240000 },
  async (t) => {
    await mkdir(artifacts, { recursive: true });
    const server = spawn(
      "./node_modules/.bin/vite",
      ["--host", "127.0.0.1", "--port", String(port), "--strictPort"],
      { cwd: root, stdio: "pipe", detached: true },
    );
    let serverOutput = "";
    server.stdout.on("data", (d) => (serverOutput += d));
    server.stderr.on("data", (d) => (serverOutput += d));
    let browser;
    try {
      for (let i = 0; i < 120; i++) {
        try {
          if ((await fetch(url)).ok) break;
        } catch {
          /* wait */
        }
        if (server.exitCode !== null) throw new Error(serverOutput);
        await new Promise((r) => setTimeout(r, 100));
      }
      browser = await launch();
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        acceptDownloads: true,
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));

      await page.goto(url);
      await loaded(page, 3);

      await t.test(
        "Pillar 1: Paste Markdown-wrapped AI HTML, flatten hidden .slide deck, enforce CDN CSP whitelist",
        async () => {
          await page.getByRole("button", { name: "粘贴代码" }).click();
          await page
            .getByLabel("粘贴 HTML 代码输入框", { exact: true })
            .fill(aiMarkdownReply);
          await page.getByRole("button", { name: "开始可视化编辑" }).click();
          const frame = await loaded(page, 3);

          // Notice should mention Markdown extraction and untrusted script blocking
          await page
            .locator(".notice", { hasText: "非白名单外链脚本" })
            .waitFor({ timeout: 5000 });

          // Slide badge & CSP check
          assert.equal(await page.locator(".slide-badge").innerText(), "幻灯片");
          const csp = await frame.evaluate(
            () =>
              document.querySelector('meta[http-equiv="Content-Security-Policy"]')
                ?.content || "",
          );
          assert.ok(csp.includes("https://cdn.tailwindcss.com"));
          assert.ok(csp.includes("https://cdn.jsdelivr.net"));
          assert.ok(csp.includes("connect-src 'none'"));

          // Hidden outside fixed chrome should be hidden during edit
          assert.equal(
            await frame
              .locator(".fixed-nav")
              .evaluate((el) => getComputedStyle(el).display),
            "none",
          );

          // Switching to Slide 2 (which started as display: none) should reveal it cleanly
          await page.getByRole("button", { name: /^第 2 页/ }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 2 页"),
          );
          const s2Box = await frame.locator("#s2").boundingBox();
          assert.ok(s2Box && s2Box.width > 500 && s2Box.height > 300);
        },
      );

      await t.test(
        "Pillar 2: Page duplicate/add/reorder/delete, insert/duplicate/delete elements, multi-select align, overflow fit-to-box, present mode",
        async () => {
          let frame = page.frames().find((f) => f.parentFrame());

          // Duplicate page 2 -> total 4
          await page.getByRole("button", { name: "复制页", exact: true }).click();
          await loaded(page, 4);

          // Add template page -> total 5
          await page.getByRole("button", { name: "新增页", exact: true }).click();
          await page.getByRole("button", { name: "左右双栏对比" }).click();
          await loaded(page, 5);
          assert.ok(
            await frame
              .locator("h2", { hasText: "左右对比版式" })
              .isVisible(),
          );

          // Move current page up & delete it -> back to 4, then delete duplicated -> back to 3
          await page.getByLabel("当前页上移", { exact: true }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 3 页"),
          );
          await page.getByLabel("删除当前页", { exact: true }).click();
          await loaded(page, 4);
          await page.getByLabel("删除当前页", { exact: true }).click();
          await loaded(page, 3);

          // Go back to page 1
          await page.getByRole("button", { name: /^第 1 页/ }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 1 页"),
          );

          // Insert heading & shape, duplicate & delete
          await page.getByRole("button", { name: "标题", exact: true }).click();
          await frame.locator("h2", { hasText: "双击输入标题" }).waitFor();
          await page.getByRole("button", { name: "复制", exact: true }).click();
          await frame.waitForFunction(
            () =>
              [...document.querySelectorAll("h2")].filter((el) =>
                el.textContent.includes("双击输入标题"),
              ).length === 2,
          );
          await page.getByRole("button", { name: "删除", exact: true }).click();
          await frame.waitForFunction(
            () =>
              [...document.querySelectorAll("h2")].filter((el) =>
                el.textContent.includes("双击输入标题"),
              ).length === 1,
          );
          // Delete remaining inserted heading
          await frame.locator("h2", { hasText: "双击输入标题" }).click();
          await page.getByRole("button", { name: "删除", exact: true }).click();
          await frame.waitForFunction(
            () =>
              [...document.querySelectorAll("h2")].filter((el) =>
                el.textContent.includes("双击输入标题"),
              ).length === 0,
          );

          // Multi-select box-a & box-b and left-align them
          await frame.locator(".box-a").click();
          await frame.locator(".box-b").click({ modifiers: ["Shift"] });
          await page
            .locator(".align-strip-label", { hasText: "多选对齐（2 项）" })
            .waitFor();
          await page.getByLabel("对象左对齐", { exact: true }).click();
          await page.waitForTimeout(200);
          const lefts = await frame.evaluate(() => ({
            a: document.querySelector(".box-a").getBoundingClientRect().left,
            b: document.querySelector(".box-b").getBoundingClientRect().left,
          }));
          assert.ok(
            Math.abs(lefts.a - lefts.b) < 2,
            `Expected box-a and box-b left-aligned, got ${JSON.stringify(lefts)}`,
          );

          // Overflow detection + Fit-to-Box on .clipped-note
          await page.locator(".overflow-jump").waitFor();
          await frame.locator(".clipped-note").click();
          const beforeSize = await frame
            .locator(".clipped-note")
            .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
          await page.getByRole("button", { name: "自适应字号" }).click();
          await page.waitForTimeout(200);
          const afterFit = await frame.locator(".clipped-note").evaluate((el) => ({
            fontSize: parseFloat(getComputedStyle(el).fontSize),
            scrollH: el.scrollHeight,
            clientH: el.clientHeight,
          }));
          assert.ok(
            afterFit.fontSize < beforeSize,
            `Font size should shrink: before=${beforeSize}, after=${afterFit.fontSize}`,
          );

          // Fullscreen Present Mode
          await page.getByRole("button", { name: "放映", exact: true }).click();
          await page.locator(".present-overlay").waitFor();
          assert.equal(
            await page.locator(".present-counter").innerText(),
            "1 / 3",
          );
          await page.getByLabel("放映下一页", { exact: true }).click();
          await page.waitForFunction(
            () =>
              document.querySelector(".present-counter")?.textContent?.trim() ===
              "2 / 3",
          );
          await page.getByLabel("退出放映", { exact: true }).click();
          await page.locator(".present-overlay").waitFor({ state: "detached" });
        },
      );

      await t.test(
        "Pillar 3: SVG bar chart edit, Chart.js live edit + export persistence, Table edit, and Surgical Module Patch + Undo",
        async () => {
          let frame = page.frames().find((f) => f.parentFrame());

          // Slide 2: edit SVG bar chart
          await page.getByRole("button", { name: /^第 2 页/ }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 2 页"),
          );
          await frame.locator("#svg-chart").click();
          await page
            .locator(".engine-pill", { hasText: "SVG 数据图" })
            .waitFor();
          const q1Input = page.getByLabel("Q1 数值", { exact: true });
          await q1Input.fill("480");
          await page.waitForTimeout(150);
          assert.equal(await frame.locator("#val-q1").textContent(), "480");
          const h1 = Number(
            await frame.locator("#bar-q1").getAttribute("height"),
          );
          const h2 = Number(
            await frame.locator("#bar-q2").getAttribute("height"),
          );
          assert.ok(h1 > h2, `Q1 bar (${h1}) should now be taller than Q2 (${h2})`);

          // Slide 2: edit Chart.js canvas, switch chart type, add row, export and verify persistence
          await frame.locator("#cjs-canvas").click();
          await page
            .locator(".engine-pill", { hasText: "Chart.js 图表" })
            .waitFor();
          await page.getByLabel("图表类型", { exact: true }).selectOption("line");
          await page.getByLabel("一月 数值", { exact: true }).fill("199");
          await page.getByRole("button", { name: "添加数据项" }).click();
          await page.waitForTimeout(150);
          const chartState = await frame.evaluate(() => {
            const inst = window.Chart.getChart(
              document.getElementById("cjs-canvas"),
            );
            return {
              type: inst.config.type,
              labels: inst.data.labels,
              data: inst.data.datasets[0].data,
              hasRestore: !!document.getElementById("folio-chart-restore"),
            };
          });
          assert.equal(chartState.type, "line");
          assert.equal(chartState.labels.length, 3);
          assert.equal(chartState.data[0], 199);
          assert.equal(chartState.hasRestore, true);

          // Download HTML and re-import to verify Chart.js edits persist across reload
          const pendingDownload = page.waitForEvent("download");
          await page.getByRole("button", { name: "下载 HTML", exact: true }).click();
          const dl = await pendingDownload;
          const dlPath = `${artifacts}/ai-deck-edited.html`;
          await dl.saveAs(dlPath);
          const exportedHtml = await readFile(dlPath, "utf8");
          assert.ok(exportedHtml.includes("folio-chart-restore"));
          assert.ok(exportedHtml.includes("data-folio-chart-data"));
          assert.ok(exportedHtml.includes("199"));

          // Re-import exported HTML and verify Chart.js instance restores 199 + line
          await page
            .getByLabel("选择 HTML 或 ZIP", { exact: true })
            .setInputFiles(dlPath);
          frame = await loaded(page, 3);
          await page.getByRole("button", { name: /^第 2 页/ }).click();
          await page.waitForTimeout(250);
          const reloadedChart = await frame.evaluate(() => {
            const inst = window.Chart.getChart(
              document.getElementById("cjs-canvas"),
            );
            return {
              type: inst.config.type,
              first: inst.data.datasets[0].data[0],
              len: inst.data.labels.length,
            };
          });
          assert.equal(reloadedChart.type, "line");
          assert.equal(reloadedChart.first, 199);
          assert.equal(reloadedChart.len, 3);

          // Slide 3: Table data editing
          await page.getByRole("button", { name: /^第 3 页/ }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 3 页"),
          );
          await frame.locator("#metrics-table td").first().click();
          await page
            .locator(".data-editor-head", { hasText: "整表数据编辑" })
            .waitFor();
          await page
            .getByLabel("表格第 1 行第 2 列", { exact: true })
            .fill("9999");
          await page.getByRole("button", { name: "添加行" }).click();
          await page.waitForTimeout(150);
          assert.equal(
            await frame.locator("#metrics-table tbody tr").count(),
            3,
          );
          assert.equal(
            await frame
              .locator("#metrics-table tbody tr")
              .first()
              .locator("td")
              .nth(1)
              .innerText(),
            "9999",
          );

          // Slide 1: Select parent container & Surgical Module Patch + Undo
          await page.getByRole("button", { name: /^第 1 页/ }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 1 页"),
          );
          await frame.locator(".card-title").click();
          await page
            .getByRole("button", { name: /选父级/ })
            .click();
          await page
            .locator("summary", { hasText: "复制给外部 AI 改版 / 局部 HTML 热替换" })
            .click();
          await page
            .getByLabel("局部 HTML 热替换输入框", { exact: true })
            .fill(
              '这是改写好的模块：\n```html\n<div class="card" id="target-card"><h3>热替换成功</h3><p>仅重写了这一张卡片。</p></div>\n```',
            );
          await page.getByRole("button", { name: "热替换此模块" }).click();
          await page.waitForTimeout(200);
          assert.equal(
            await frame.locator("#target-card h3").innerText(),
            "热替换成功",
          );
          assert.equal(
            await frame.locator("#sibling-card p").innerText(),
            "保持不变的相邻卡片",
          );

          // Undo restores original card
          const nav = page.waitForEvent("framenavigated", {
            predicate: (f) => !!f.parentFrame(),
          });
          await page.getByRole("button", { name: "撤销 ⌘Z", exact: true }).click();
          await nav;
          frame = await loaded(page, 3);
          assert.equal(
            await frame.locator("#target-card .card-title").innerText(),
            "核心亮点",
          );
        },
      );

      await t.test(
        "Pillar 4: Built-in AI PPT sample cards selectable, hover/marquee/Ctrl+A, snap toggle, 8-way & aspect-locked resize",
        async () => {
          // Load built-in 16:9 AI PPT sample via PasteModal
          await page.getByRole("button", { name: "粘贴代码" }).click();
          await page.getByRole("button", { name: "填入 16:9 AI PPT 示例" }).click();
          await page.getByRole("button", { name: "开始可视化编辑" }).click();
          const frame = await loaded(page, 3);

          // Navigate to Slide 2 (the two .card boxes)
          await page.getByRole("button", { name: /^第 2 页/ }).click();
          await page.waitForFunction(() =>
            document.querySelector(".current-page")?.textContent.includes("第 2 页"),
          );

          // 1. Hover & select right .card box directly on its background padding
          const rightCard = frame.locator(".card").nth(1);
          const cardBox = await rightCard.boundingBox();
          assert.ok(cardBox && cardBox.width > 100);
          await page.mouse.move(cardBox.x + 10, cardBox.y + 10);
          await frame.locator("#folio-hover:not([hidden])").waitFor();
          assert.equal(await frame.locator("#folio-hover-tag").innerText(), "底色框");

          await page.mouse.click(cardBox.x + 10, cardBox.y + 10);
          await page
            .locator(".selected-summary p", { hasText: "底色框 · 核心结论" })
            .waitFor();

          // Verify all 8 resize handles are rendered
          assert.equal(await frame.locator("#folio-outline .folio-h").count(), 8);

          // 4a. Drag left edge handle ("w") leftward: width grows, right edge stays anchored
          const beforeW = await rightCard.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, width: r.width };
          });
          const wHandle = await frame.locator('[data-handle="w"]').boundingBox();
          await page.mouse.move(
            wHandle.x + wHandle.width / 2,
            wHandle.y + wHandle.height / 2,
          );
          await page.mouse.down();
          await page.mouse.move(
            wHandle.x + wHandle.width / 2 - 40,
            wHandle.y + wHandle.height / 2,
            { steps: 8 },
          );
          await page.mouse.up();
          await page.waitForTimeout(200);
          const afterW = await rightCard.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, width: r.width };
          });
          assert.ok(
            afterW.width > beforeW.width + 20,
            `Left handle drag should widen card: ${JSON.stringify({ beforeW, afterW })}`,
          );
          assert.ok(
            Math.abs(afterW.right - beforeW.right) < 8,
            `Right edge should remain anchored when resizing from west: ${JSON.stringify({ beforeW, afterW })}`,
          );

          // 4b. Aspect-ratio lock on SVG chart corner drag ("se" default locks ratio for chart)
          const chartSvg = frame.locator("svg").first();
          const beforeChart = await chartSvg.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height, ratio: r.width / r.height };
          });
          await chartSvg.click();
          await page.locator(".engine-pill", { hasText: "SVG 数据图" }).waitFor();
          const seHandle = await frame.locator('[data-handle="se"]').boundingBox();
          await page.mouse.move(
            seHandle.x + seHandle.width / 2,
            seHandle.y + seHandle.height / 2,
          );
          await page.mouse.down();
          await page.mouse.move(
            seHandle.x + seHandle.width / 2 - 50,
            seHandle.y + seHandle.height / 2 + 15,
            { steps: 8 },
          );
          await page.mouse.up();
          await page.waitForTimeout(200);
          const afterChart = await chartSvg.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height, ratio: r.width / r.height };
          });
          assert.ok(
            Math.abs(afterChart.ratio - beforeChart.ratio) < 0.12,
            `Chart corner drag should keep aspect ratio: ${JSON.stringify({ beforeChart, afterChart })}`,
          );

          // 2a. Ctrl/Cmd+A selects all top-level page objects (no native text selection)
          await page.keyboard.press(
            process.platform === "darwin" ? "Meta+a" : "Control+a",
          );
          await page
            .locator(".statusbar", { hasText: /已多选 \d+ 个对象/ })
            .waitFor();
          const nativeSel = await frame.evaluate(() =>
            window.getSelection()?.toString().trim(),
          );
          assert.equal(nativeSel, "", "Ctrl+A should select objects, not browser text");

          // 2b. Drag marquee on empty area to multi-select both cards
          const slideBox = await frame
            .locator('[data-folio-slide]:not([data-folio-hidden])')
            .boundingBox();
          await page.mouse.click(slideBox.x + 12, slideBox.y + 12);
          await page.waitForTimeout(100);
          await page.mouse.move(slideBox.x + 12, slideBox.y + slideBox.height * 0.3);
          await page.mouse.down();
          await page.mouse.move(
            slideBox.x + slideBox.width - 12,
            slideBox.y + slideBox.height * 0.78,
            { steps: 10 },
          );
          await page.mouse.up();
          await page
            .locator(".statusbar", { hasText: /已多选 \d+ 个对象/ })
            .waitFor();

          // 3. Snap toggle disables/enables snapping cleanly
          await page.getByLabel("关闭自动吸附", { exact: true }).click();
          await page
            .locator(".statusbar", { hasText: "自动吸附已关闭" })
            .waitFor();
          await page.getByLabel("开启自动吸附", { exact: true }).click();
          await page.waitForFunction(
            () =>
              !document
                .querySelector(".statusbar")
                ?.textContent?.includes("自动吸附已关闭"),
          );
        },
      );

      assert.deepEqual(
        errors,
        [],
        `Unexpected page errors: ${errors.join("\n")}`,
      );
    } finally {
      await browser?.close();
      try {
        process.kill(-server.pid, "SIGTERM");
      } catch {
        server.kill();
      }
    }
  },
);
