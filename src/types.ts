export type PageInfo = {
  id: string;
  title: string;
  width: number;
  height: number;
  color: string;
};

export type ChartEngine = "chartjs" | "echarts" | "svg-bar" | "css-bar";

export type ChartSeries = {
  name: string;
  values: number[];
  color?: string;
};

export type ChartDataModel = {
  engine: ChartEngine;
  chartType: string;
  title?: string;
  labels: string[];
  series: ChartSeries[];
  canChangeType?: boolean;
};

export type TableDataModel = {
  headers: string[];
  rows: string[][];
};

export type OverflowItem = {
  id: string;
  label: string;
  reason: "page" | "box";
};

export type Selection = {
  id: string;
  sourceId: string | null;
  editId: string | null;
  traceable: { text: boolean; style: boolean; image: boolean };
  label: string;
  tag: string;
  text: string;
  image: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  fontWeight: number;
  color: string;
  background: string;
  align: string;
  wrap: string;
  wrapSupport: { pretty: boolean; balance: boolean };
  bold: boolean;
  italic: boolean;
  underline: boolean;
  letterSpacing: number;
  kind: "text" | "image" | "graphic" | "shape" | "chart" | "table" | "container";
  originalFont: string;
  styleLabel: string;
  zIndex: number;
  borderRadius: number;
  opacity: number;
  overflowing: boolean;
  canSelectParent: boolean;
  parentLabel: string | null;
  outerHtml: string;
  chart: ChartDataModel | null;
  table: TableDataModel | null;
  scopes: {
    id: string;
    label: string;
    count: number;
    pages: number[];
    examples: string[];
  }[];
  graphic: {
    brand: boolean;
    opacity: number;
    scale: number;
    rotation: number;
    color: string;
  } | null;
};

export type HandbookSource = {
  build: string;
  lang: string | null;
  title: string | null;
};

export type PageBackground = {
  id: string;
  label: string;
  opacity: number;
  fit: "cover" | "contain";
};

export type LayoutGridInfo = {
  visible: boolean;
  columns: number;
  lines: number;
  source: "css-grid" | "typographic";
  rhythm: number;
  gutter: number;
};

export type ProjectBundle = {
  name: string;
  files: Record<string, Uint8Array>;
  htmlPaths: string[];
  activePath: string;
  editedHtmls: Record<string, string>;
  dirtyPaths: string[];
};

export type EditorState = {
  source: HandbookSource | null;
  pages: PageInfo[];
  page: number;
  slideMode: "page" | "slide" | "single";
  selection: Selection | null;
  selectedIds: string[];
  objects: { id: string; label: string; tag: string; kind: string }[];
  documentFonts: { family: string; embedded: boolean }[];
  documentColors: string[];
  background: PageBackground | null;
  grid: LayoutGridInfo | null;
  snapEnabled: boolean;
  undo: boolean;
  redo: boolean;
  warnings: number;
  overflows: OverflowItem[];
};
