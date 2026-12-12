import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icons";
import { preparePresentationDocument } from "./document";
import type { PageInfo } from "./types";

export type PresentDoc = {
  path: string;
  title: string;
  html: string;
};

export default function PresentModal({
  html,
  pages,
  initialPage,
  projectDocs,
  initialDocIndex = 0,
  onClose,
}: {
  html: string;
  pages: PageInfo[];
  initialPage: number;
  projectDocs?: PresentDoc[];
  initialDocIndex?: number;
  onClose: () => void;
}) {
  const isMultiDoc = !!projectDocs && projectDocs.length > 1;
  const channel = useRef(crypto.randomUUID());
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const [docIndex, setDocIndex] = useState(isMultiDoc ? initialDocIndex : 0);
  const [index, setIndex] = useState(initialPage);
  const [docPageTotal, setDocPageTotal] = useState(pages.length || 1);
  const [pageSize, setPageSize] = useState(() => ({
    width: pages[initialPage]?.width || 1280,
    height: pages[initialPage]?.height || 720,
  }));
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));

  const activeDoc = isMultiDoc ? projectDocs[docIndex] : null;
  const activeHtml = activeDoc ? activeDoc.html : html;
  const frameInitialPage = isMultiDoc
    ? docIndex === initialDocIndex
      ? initialPage
      : 0
    : initialPage;

  const srcDoc = useMemo(
    () =>
      preparePresentationDocument(activeHtml, channel.current, frameInitialPage),
    [activeHtml, frameInitialPage],
  );

  const goPageInCurrentDoc = useCallback(
    (next: number) => {
      const total = isMultiDoc ? docPageTotal : pages.length;
      const clamped = Math.max(0, Math.min(total - 1, next));
      setIndex(clamped);
      frameRef.current?.contentWindow?.postMessage(
        { folioPresent: channel.current, action: "page", value: clamped },
        "*",
      );
    },
    [isMultiDoc, docPageTotal, pages.length],
  );

  const goDoc = useCallback(
    (nextDoc: number) => {
      if (!isMultiDoc || !projectDocs) return;
      const clamped = Math.max(0, Math.min(projectDocs.length - 1, nextDoc));
      setDocIndex(clamped);
      setIndex(0);
      setDocPageTotal(1);
    },
    [isMultiDoc, projectDocs],
  );

  const goNext = useCallback(() => {
    if (isMultiDoc && projectDocs) {
      if (index < docPageTotal - 1) {
        goPageInCurrentDoc(index + 1);
      } else if (docIndex < projectDocs.length - 1) {
        goDoc(docIndex + 1);
      }
      return;
    }
    goPageInCurrentDoc(index + 1);
  }, [isMultiDoc, projectDocs, index, docPageTotal, docIndex, goPageInCurrentDoc, goDoc]);

  const goPrev = useCallback(() => {
    if (isMultiDoc && projectDocs) {
      if (index > 0) {
        goPageInCurrentDoc(index - 1);
      } else if (docIndex > 0) {
        goDoc(docIndex - 1);
      }
      return;
    }
    goPageInCurrentDoc(index - 1);
  }, [isMultiDoc, projectDocs, index, docIndex, goPageInCurrentDoc, goDoc]);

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
        goNext();
      } else if (["ArrowLeft", "PageUp"].includes(e.key)) {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goNext, goPrev, onClose]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.source !== frameRef.current?.contentWindow ||
        event.data?.folioPresent !== channel.current
      )
        return;
      if (event.data.type === "page") {
        setIndex(event.data.index);
        if (event.data.total) setDocPageTotal(event.data.total);
        if (event.data.width && event.data.height) {
          setPageSize({ width: event.data.width, height: event.data.height });
        }
      } else if (event.data.type === "key") {
        if (event.data.key === "next") goNext();
        else if (event.data.key === "prev") goPrev();
        else if (event.data.key === "exit") onClose();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [goNext, goPrev, onClose]);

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

  const atStart = isMultiDoc ? docIndex <= 0 && index <= 0 : index <= 0;
  const atEnd =
    isMultiDoc && projectDocs
      ? docIndex >= projectDocs.length - 1 && index >= docPageTotal - 1
      : index >= pages.length - 1;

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
            key={isMultiDoc ? `doc-${docIndex}` : "single-doc"}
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
        {isMultiDoc && activeDoc && (
          <span className="present-file-badge" title={activeDoc.path}>
            {activeDoc.title}
          </span>
        )}
        <button
          className="present-btn"
          disabled={atStart}
          onClick={goPrev}
          aria-label="放映上一页"
        >
          <span className="previous">
            <Icon name="chevron" size={16} />
          </span>
          上一页
        </button>
        <div className="present-dots" role="tablist" aria-label="选择放映页码">
          {isMultiDoc && projectDocs
            ? projectDocs.map((doc, i) => (
                <button
                  key={doc.path}
                  type="button"
                  className={i === docIndex ? "present-dot active" : "present-dot"}
                  aria-label={`跳到文件 ${doc.title}`}
                  title={doc.path}
                  onClick={() => goDoc(i)}
                />
              ))
            : pages.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  className={i === index ? "present-dot active" : "present-dot"}
                  aria-label={`跳到第 ${i + 1} 页`}
                  title={`第 ${i + 1} 页 · ${p.title}`}
                  onClick={() => goPageInCurrentDoc(i)}
                />
              ))}
        </div>
        <span className="present-counter">
          {isMultiDoc && projectDocs
            ? docPageTotal > 1
              ? `${docIndex + 1} / ${projectDocs.length} · P${index + 1}/${docPageTotal}`
              : `${docIndex + 1} / ${projectDocs.length}`
            : `${index + 1} / ${pages.length}`}
        </span>
        <button
          className="present-btn"
          disabled={atEnd}
          onClick={goNext}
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
