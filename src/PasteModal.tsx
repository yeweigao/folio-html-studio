import { useState } from "react";
import Icon from "./Icons";
import { parsePastedHtml } from "./importer";

const AI_DECK_SAMPLE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>2026 Q3 产品增长复盘</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "PingFang SC", sans-serif; background: #0f172a; color: #182238; }
  .slide { display: none; width: 1280px; height: 720px; padding: 64px 72px; position: relative; overflow: hidden; background: #ffffff; }
  .slide.active { display: flex; flex-direction: column; justify-content: space-between; }
  .eyebrow { display: inline-block; padding: 6px 14px; border-radius: 999px; background: #e8efff; color: #164be8; font-size: 13px; font-weight: 700; letter-spacing: .06em; width: fit-content; }
  h1 { margin: 20px 0 16px; font-size: 56px; line-height: 1.12; letter-spacing: -0.02em; color: #0f172a; }
  h2 { margin: 0 0 12px; font-size: 36px; line-height: 1.2; color: #0f172a; }
  .lead { font-size: 20px; line-height: 1.65; color: #475569; max-width: 760px; margin: 0; }
  .grid-2 { display: grid; grid-template-columns: 1.15fr 1fr; gap: 36px; align-items: center; flex: 1; margin-top: 24px; }
  .card { background: #f7f9fc; border: 1px solid #e2e8f0; border-radius: 18px; padding: 28px; }
  .kpi-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; margin-top: 32px; }
  .kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 16px; padding: 24px; }
  .kpi strong { display: block; font-size: 40px; color: #164be8; margin-bottom: 6px; }
  .kpi span { font-size: 15px; color: #64748b; }
  table { width: 100%; border-collapse: collapse; font-size: 16px; }
  th, td { text-align: left; padding: 14px 16px; border-bottom: 1px solid #e2e8f0; }
  th { font-weight: 700; color: #475569; background: #f8fafc; }
  .footer { display: flex; justify-content: space-between; font-size: 13px; color: #94a3b8; border-top: 1px solid #eef2f6; padding-top: 16px; }
</style>
</head>
<body>
  <section class="slide active">
    <div>
      <span class="eyebrow">AI GENERATED DECK · 16:9</span>
      <h1>2026 Q3 产品增长与商业化复盘</h1>
      <p class="lead">直接粘贴 AI 生成的 HTML 演示文稿：自动识别多页幻灯片，可视化修改文案、图表数据、表格、版式并全屏放映。</p>
      <div class="kpi-row">
        <div class="kpi"><strong>3.4×</strong><span>季度活跃工作区增长</span></div>
        <div class="kpi"><strong>68%</strong><span>单次编辑 3 分钟内完成交付</span></div>
        <div class="kpi"><strong>¥49</strong><span>Pro 方案早期付费意愿中位数</span></div>
      </div>
    </div>
    <div class="footer"><span>Folio HTML Studio 示例演示文稿</span><span>01 / 03</span></div>
  </section>

  <section class="slide">
    <div>
      <span class="eyebrow">DATA VISUALIZATION</span>
      <h2>季度活跃转化趋势（点选图表即可改数）</h2>
    </div>
    <div class="grid-2">
      <div class="card">
        <svg viewBox="0 0 520 300" width="520" height="300" style="width:100%;height:auto">
          <line x1="40" y1="250" x2="490" y2="250" stroke="#cbd5e1" stroke-width="1.5"/>
          <rect x="70" y="150" width="64" height="100" rx="8" fill="#164be8" data-label="Q1" data-value="120"/>
          <text x="102" y="140" text-anchor="middle" font-size="15" font-weight="700" fill="#182238">120</text>
          <text x="102" y="276" text-anchor="middle" font-size="14" fill="#64748b">Q1</text>
          <rect x="180" y="110" width="64" height="140" rx="8" fill="#164be8" data-label="Q2" data-value="185"/>
          <text x="212" y="100" text-anchor="middle" font-size="15" font-weight="700" fill="#182238">185</text>
          <text x="212" y="276" text-anchor="middle" font-size="14" fill="#64748b">Q2</text>
          <rect x="290" y="65" width="64" height="185" rx="8" fill="#164be8" data-label="Q3" data-value="260"/>
          <text x="322" y="55" text-anchor="middle" font-size="15" font-weight="700" fill="#182238">260</text>
          <text x="322" y="276" text-anchor="middle" font-size="14" fill="#64748b">Q3</text>
          <rect x="400" y="35" width="64" height="215" rx="8" fill="#164be8" data-label="Q4 预估" data-value="340"/>
          <text x="432" y="25" text-anchor="middle" font-size="15" font-weight="700" fill="#182238">340</text>
          <text x="432" y="276" text-anchor="middle" font-size="14" fill="#64748b">Q4 预估</text>
        </svg>
      </div>
      <div class="card">
        <h3 style="margin:0 0 12px;font-size:22px">核心结论</h3>
        <p style="margin:0 0 16px;font-size:16px;line-height:1.7;color:#475569">点击左侧柱状图，在右侧面板直接修改 Q1–Q4 的数值、标签与主色，柱高会实时重算并随 HTML 保存。</p>
        <p style="margin:0;font-size:16px;line-height:1.7;color:#475569">也可以点击左侧「复制当前页」，把这张 16:9 风格版式复用为下一页。</p>
      </div>
    </div>
    <div class="footer"><span>数据图表实时编辑</span><span>02 / 03</span></div>
  </section>

  <section class="slide">
    <div>
      <span class="eyebrow">TABLE &amp; MODULE EDIT</span>
      <h2>渠道转化明细（点选表格可整表编辑）</h2>
    </div>
    <div class="card" style="flex:1;margin-top:24px">
      <table>
        <thead>
          <tr><th>获客渠道</th><th>周访问</th><th>导出率</th><th>付费意愿</th></tr>
        </thead>
        <tbody>
          <tr><td>AI 社区分享</td><td>4,280</td><td>42%</td><td>高</td></tr>
          <tr><td>小红书教程</td><td>6,150</td><td>38%</td><td>中</td></tr>
          <tr><td>演示链接裂变</td><td>2,940</td><td>51%</td><td>极高</td></tr>
        </tbody>
      </table>
    </div>
    <div class="footer"><span>点击表格直接增删行列</span><span>03 / 03</span></div>
  </section>
</body>
</html>`;

export default function PasteModal({
  initialCode = "",
  onClose,
  onImport,
}: {
  initialCode?: string;
  onClose: () => void;
  onImport: (result: { html: string; name: string; notices: string[] }) => void;
}) {
  const [code, setCode] = useState(initialCode);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");

  const submit = () => {
    setErr("");
    try {
      const parsed = parsePastedHtml(code, title);
      onImport(parsed);
      onClose();
    } catch (reason) {
      setErr(
        reason instanceof Error ? reason.message : "无法解析粘贴的 HTML 代码。",
      );
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="粘贴 HTML 代码"
      onClick={onClose}
    >
      <div
        className="modal paste-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <h2>粘贴 AI 生成的 HTML</h2>
            <p className="modal-subtitle">
              支持直接粘贴 ChatGPT / Claude / Gemini / DeepSeek
              的完整回复，自动提取 HTML 代码块与分页结构。
            </p>
          </div>
          <button
            className="icon-button"
            aria-label="关闭粘贴窗口"
            onClick={onClose}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <label className="paste-name-field">
          <span>文档名称（可选，默认自动提取标题）</span>
          <input
            type="text"
            placeholder="例如：Q3 产品增长汇报"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <div className="paste-code-field">
          <div className="paste-code-head">
            <label htmlFor="folio-paste-code">HTML 代码或 AI 对话内容</label>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setCode(AI_DECK_SAMPLE);
                setTitle("2026 Q3 产品增长复盘");
                setErr("");
              }}
            >
              <Icon name="sparkles" size={14} />
              填入 16:9 AI PPT 示例
            </button>
          </div>
          <textarea
            id="folio-paste-code"
            aria-label="粘贴 HTML 代码输入框"
            placeholder="直接 Ctrl+V / ⌘V 粘贴 <!DOCTYPE html>... 或包含 ```html 代码块的整段 AI 回复"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (err) setErr("");
            }}
            rows={12}
            autoFocus
          />
        </div>

        {err && (
          <p className="modal-error" role="alert">
            {err}
          </p>
        )}

        <div className="modal-foot">
          <span className="modal-tip">
            已内置 Tailwind / Chart.js / ECharts / Lucide 等主流安全 CDN
            白名单，沙箱隔离且禁止外传数据。
          </span>
          <div className="modal-foot-actions">
            <button className="button secondary" onClick={onClose}>
              取消
            </button>
            <button
              className="button primary"
              disabled={!code.trim()}
              onClick={submit}
            >
              <Icon name="code" size={15} />
              开始可视化编辑
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
