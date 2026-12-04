import { useEffect, useState } from "react";
import Icon from "./Icons";
import { extractHtmlFragment } from "./importer";
import type { Selection } from "./types";

const PRESET_PROMPTS = [
  "改为清晰的左右双栏对比卡片，保留原有配色",
  "精简 30% 文案避免溢出，突出核心数字",
  "翻译成自然地道的商务英文，严格保持原样式",
  "把这段内容重构为 3 张等宽亮点 KPI 卡片",
];

export default function ModulePatchPanel({
  selection,
  pageWidth,
  pageHeight,
  onSelectParent,
  onQuickLayout,
  onReplaceHtml,
  onNotify,
}: {
  selection: Selection;
  pageWidth: number;
  pageHeight: number;
  onSelectParent: () => void;
  onQuickLayout: (preset: string) => void;
  onReplaceHtml: (html: string) => void;
  onNotify: (msg: string) => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [replyHtml, setReplyHtml] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setError("");
    setReplyHtml("");
  }, [selection.id]);

  const copyAiPrompt = async () => {
    const goal =
      instruction.trim() ||
      "优化这个模块的视觉层级与排版，保持简洁专业，避免文字溢出。";
    const prompt = [
      "请只改写下面这一小段 HTML 模块，不要返回整页 <html>/<body>，不要使用 <script>，保持内联样式或原有类名风格兼容。",
      `画布参考尺寸：${pageWidth}×${pageHeight}px；当前模块尺寸：${selection.width}×${selection.height}px。`,
      `改版要求：${goal}`,
      "",
      "当前模块 HTML：",
      "```html",
      selection.outerHtml,
      "```",
      "",
      "请仅输出可直接替换该模块的 HTML 代码块。",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(prompt);
      onNotify(
        "已复制局部改版指令与模块 HTML，粘贴给任意 AI 后把返回代码贴回下方即可精准替换。",
      );
    } catch {
      onNotify("当前环境无法自动写入剪贴板，请手动复制或直接编辑下方代码。");
    }
  };

  const applyReplacement = () => {
    setError("");
    try {
      const clean = extractHtmlFragment(replyHtml);
      onReplaceHtml(clean);
      setReplyHtml("");
      onNotify("已精准替换当前模块，不满意可随时 ⌘Z 撤销。");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "未能提取有效的 HTML 片段。",
      );
    }
  };

  return (
    <section className="inspector-section module-patch-section">
      <div className="data-editor-head">
        <h3>
          <Icon name="sparkles" size={14} /> 局部改版 · 模块精修
        </h3>
        {selection.canSelectParent && (
          <button
            type="button"
            className="text-button compact"
            onClick={onSelectParent}
            title={`向上选中父级容器 ${selection.parentLabel || ""}`}
          >
            <Icon name="parent" size={13} />
            选父级{selection.parentLabel ? ` (${selection.parentLabel})` : ""}
          </button>
        )}
      </div>

      <div className="quick-layout-grid" aria-label="快捷局部布局">
        {[
          ["cols-2", "双栏网格"],
          ["cols-3", "三栏网格"],
          ["stack", "纵向堆叠"],
          ["center", "居中对齐"],
          ["tight", "紧凑间距"],
          ["spacious", "舒展留白"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="chip-btn"
            onClick={() => onQuickLayout(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <details className="ai-handoff-box">
        <summary>复制给外部 AI 改版 / 局部 HTML 热替换</summary>
        <div className="ai-handoff-body">
          <div className="preset-chips">
            {PRESET_PROMPTS.map((preset) => (
              <button
                key={preset}
                type="button"
                className="preset-chip"
                onClick={() => setInstruction(preset)}
              >
                {preset}
              </button>
            ))}
          </div>
          <textarea
            aria-label="局部改版要求"
            rows={2}
            placeholder="输入你的局部改版要求，例如：改成三张 KPI 卡片…"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
          />
          <button
            type="button"
            className="button secondary full-width"
            onClick={() => void copyAiPrompt()}
          >
            <Icon name="copy" size={14} />
            复制模块 HTML + 改版指令给 AI
          </button>

          <label className="patch-paste-label">
            <span>粘贴 AI 返回的代码（或手改 HTML）以热替换当前模块</span>
            <textarea
              aria-label="局部 HTML 热替换输入框"
              rows={4}
              placeholder="直接粘贴包含 ```html 代码块的回复或 HTML 片段…"
              value={replyHtml}
              onChange={(e) => {
                setReplyHtml(e.target.value);
                if (error) setError("");
              }}
            />
          </label>
          <div className="patch-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => setReplyHtml(selection.outerHtml)}
            >
              载入当前 HTML
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!replyHtml.trim()}
              onClick={applyReplacement}
            >
              热替换此模块
            </button>
          </div>
          {error && (
            <p className="patch-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </details>
    </section>
  );
}
