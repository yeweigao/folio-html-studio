import { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icons";
import { preparePresentationDocument } from "./document";
import type { PageInfo } from "./types";

export default function PresentModal({
  html,
  pages,
  initialPage,
  onClose,
}: {
  html: string;
  pages: PageInfo[];
  initialPage: number;
  onClose: () => void;
}) {
  const channel = useRef(crypto.randomUUID());
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [index, setIndex] = useState(initialPage);
  const [pageSize, setPageSize] = useState(() => ({
    width: pages[initialPage]?.width || 1280,
    height: pages[initialPage]?.height || 720,
  }));
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  const srcDoc = useMemo(
    () => preparePresentationDocument(html, channel.current, initialPage),
    [html, initialPage],
  );

  const go = (next: number) => {
    const clamped = Math.max(0, Math.min(pages.length - 1, next));
    setIndex(clamped);
    frameRef.current?.contentWindow?.postMessage(
      { folioPresent: channel.current, action: "page", value: clamped },
      "*",
    );
  };

  useEffect(() => {
    const onResize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (["ArrowRight", "PageDown", " "].includes(e.key)) {
        e.preventDefault();
        go(index + 1);
      } else if (["ArrowLeft", "PageUp"].includes(e.key)) {
        e.preventDefault();
        go(index - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, pages.length, onClose]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.source !== frameRef.current?.contentWindow ||
        event.data?.folioPresent !== channel.current
      )
        return;
      if (event.data.type === "page") {
        setIndex(event.data.index);
        if (event.data.width && event.data.height) {
          setPageSize({ width: event.data.width, height: event.data.height });
        }
      } else if (event.data.type === "key") {
        if (event.data.key === "next") go(index + 1);
        else if (event.data.key === "prev") go(index - 1);
        else if (event.data.key === "exit") onClose();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [index, pages.length, onClose]);

  const padW = 48;
  const padH = 104;
  const scale = Math.min(
    (viewport.width - padW) / Math.max(pageSize.width, 320),
    (viewport.height - padH) / Math.max(pageSize.height, 240),
    2,
  );

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void stageRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <div
      className="present-overlay"
      ref={stageRef}
      role="dialog"
      aria-modal="true"
      aria-label="演示放映模式"
    >
      <div className="present-stage">
        <div
          className="present-frame-wrap"
          style={{
            width: Math.round(pageSize.width * scale),
            height: Math.round(pageSize.height * scale),
          }}
        >
          <iframe
            ref={frameRef}
            title="全屏放映画布"
            className="present-frame"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
            style={{
              width: pageSize.width,
              height: pageSize.height,
              transform: `scale(${scale})`,
            }}
          />
        </div>
      </div>

      <div className="present-controls">
        <button
          className="present-btn"
          disabled={index <= 0}
          onClick={() => go(index - 1)}
          aria-label="放映上一页"
        >
          <span className="previous">
            <Icon name="chevron" size={16} />
          </span>
          上一页
        </button>
        <div className="present-dots" role="tablist" aria-label="选择放映页码">
          {pages.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className={i === index ? "present-dot active" : "present-dot"}
              aria-label={`跳到第 ${i + 1} 页`}
              title={`第 ${i + 1} 页 · ${p.title}`}
              onClick={() => go(i)}
            />
          ))}
        </div>
        <span className="present-counter">
          {index + 1} / {pages.length}
        </span>
        <button
          className="present-btn"
          disabled={index >= pages.length - 1}
          onClick={() => go(index + 1)}
          aria-label="放映下一页"
        >
          下一页
          <Icon name="chevron" size={16} />
        </button>
        <span className="present-divider" />
        <button
          className="present-btn"
          onClick={toggleFullscreen}
          title="切换浏览器全屏"
          aria-label="切换全屏"
        >
          <Icon name="maximize" size={15} />
        </button>
        <button
          className="present-btn exit"
          onClick={onClose}
          aria-label="退出放映"
        >
          <Icon name="close" size={15} />
          退出 Esc
        </button>
      </div>
    </div>
  );
}
