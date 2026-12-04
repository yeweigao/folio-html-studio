import type { ReactNode } from "react";
export type IconName =
  | "upload"
  | "download"
  | "undo"
  | "redo"
  | "plus"
  | "minus"
  | "chevron"
  | "cursor"
  | "type"
  | "image"
  | "settings"
  | "grid"
  | "print"
  | "check"
  | "close"
  | "help"
  | "sparkles"
  | "eyedropper"
  | "arrow"
  | "reset"
  | "align-left"
  | "align-center"
  | "align-right"
  | "align-justify"
  | "code"
  | "play"
  | "copy"
  | "trash"
  | "layers"
  | "chart"
  | "table"
  | "shapes"
  | "arrow-up"
  | "arrow-down"
  | "alert"
  | "folder"
  | "maximize"
  | "parent"
  | "fit";

const paths: Record<IconName, ReactNode> = {
  upload: (
    <>
      <path d="M12 16V3m-5 5 5-5 5 5" />
      <path d="M4 16v4h16v-4" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v13m-5-5 5 5 5-5" />
      <path d="M4 17v4h16v-4" />
    </>
  ),
  undo: (
    <>
      <path d="m8 4-5 5 5 5" />
      <path d="M3 9h10a7 7 0 0 1 7 7v3" />
    </>
  ),
  redo: (
    <>
      <path d="m16 4 5 5-5 5" />
      <path d="M21 9H11a7 7 0 0 0-7 7v3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  cursor: <path d="m5 3 14 10-7 1-3 7Z" />,
  type: (
    <>
      <path d="M4 5h16M12 5v15M8 20h8M4 5v3m16-3v3" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8" cy="8" r="1.5" />
      <path d="m3 17 5-5 4 4 4-6 5 7" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <path d="M8 3v6m8 0v6m-6 0v6" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="1.5" />
      <path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
    </>
  ),
  print: (
    <>
      <path d="M6 8V3h12v5M6 17H3V8h18v9h-3" />
      <path d="M6 13h12v8H6Z" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9a3 3 0 1 1 5 2c-2 1-2 1-2 3m0 3h.01" />
    </>
  ),
  sparkles: (
    <>
      <path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z" />
      <path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15ZM5 3l.6 1.4L7 5l-1.4.6L5 7l-.6-1.4L3 5l1.4-.6L5 3Z" />
    </>
  ),
  eyedropper: (
    <>
      <path d="m14.5 6.5 3 3" />
      <path d="m4 20 5.5-1 9.2-9.2a2.1 2.1 0 0 0-3-3L6.5 16 4 20Z" />
      <path d="m12 8 4 4" />
    </>
  ),
  arrow: (
    <>
      <path d="M4 12h16m-6-6 6 6-6 6" />
    </>
  ),
  reset: (
    <>
      <path d="M4 4v6h6" />
      <path d="M4 10a8 8 0 1 1 0 6" />
    </>
  ),
  "align-left": <path d="M4 5h16M4 10h11M4 15h16M4 20h11" />,
  "align-center": <path d="M4 5h16M7 10h10M4 15h16M7 20h10" />,
  "align-right": <path d="M4 5h16M9 10h11M4 15h16M9 20h11" />,
  "align-justify": <path d="M4 5h16M4 10h16M4 15h16M4 20h16" />,
  code: (
    <>
      <path d="m8 8-4 4 4 4" />
      <path d="m16 8 4 4-4 4" />
      <path d="m13.5 5-3 14" />
    </>
  ),
  play: <path d="m7 4 13 8-13 8V4Z" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M6 6l1 14h10l1-14" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 16.5 9 5 9-5" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V4" />
      <path d="M4 20h16" />
      <rect x="7" y="12" width="3" height="8" />
      <rect x="12" y="8" width="3" height="12" />
      <rect x="17" y="5" width="3" height="15" />
    </>
  ),
  table: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M3 14h18M9 4v16M15 4v16" />
    </>
  ),
  shapes: (
    <>
      <rect x="3" y="13" width="8" height="8" rx="1.5" />
      <circle cx="17" cy="17" r="4" />
      <path d="m12 3 5 8H7l5-8Z" />
    </>
  ),
  "arrow-up": <path d="M12 19V5m-6 6 6-6 6 6" />,
  "arrow-down": <path d="M12 5v14m-6-6 6 6 6-6" />,
  alert: (
    <>
      <path d="M12 3 2.5 19.5h19L12 3Z" />
      <path d="M12 9v5m0 3h.01" />
    </>
  ),
  folder: (
    <>
      <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z" />
    </>
  ),
  maximize: (
    <>
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </>
  ),
  parent: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M12 16V8m-3.5 3.5L12 8l3.5 3.5" />
    </>
  ),
  fit: (
    <>
      <path d="M4 7V4h3M20 7V4h-3M4 17v3h3M20 17v3h-3" />
      <path d="M9 12h6M12 9v6" />
    </>
  ),
};

export default function Icon({
  name,
  size = 18,
}: {
  name: IconName;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
