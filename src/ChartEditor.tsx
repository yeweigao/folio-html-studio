import { useEffect, useState } from "react";
import Icon from "./Icons";
import type { ChartDataModel, TableDataModel } from "./types";

const ENGINE_LABELS: Record<ChartDataModel["engine"], string> = {
  chartjs: "Chart.js 图表",
  echarts: "ECharts 图表",
  "svg-bar": "SVG 数据图",
  "css-bar": "CSS 数据条",
};

export function ChartDataEditor({
  chart,
  onChange,
}: {
  chart: ChartDataModel;
  onChange: (next: ChartDataModel) => void;
}) {
  const [model, setModel] = useState<ChartDataModel>(chart);

  useEffect(() => {
    setModel(chart);
  }, [chart]);

  const commit = (next: ChartDataModel) => {
    setModel(next);
    onChange(next);
  };

  const updateLabel = (rowIndex: number, value: string) => {
    const labels = [...model.labels];
    labels[rowIndex] = value;
    commit({ ...model, labels });
  };

  const updateValue = (seriesIndex: number, rowIndex: number, raw: string) => {
    const num = Number(raw);
    if (!Number.isFinite(num)) return;
    const series = model.series.map((s, si) => {
      if (si !== seriesIndex) return s;
      const values = [...s.values];
      values[rowIndex] = num;
      return { ...s, values };
    });
    commit({ ...model, series });
  };

  const updateSeriesName = (seriesIndex: number, name: string) => {
    const series = model.series.map((s, si) =>
      si === seriesIndex ? { ...s, name } : s,
    );
    commit({ ...model, series });
  };

  const updateSeriesColor = (seriesIndex: number, color: string) => {
    const series = model.series.map((s, si) =>
      si === seriesIndex ? { ...s, color } : s,
    );
    commit({ ...model, series });
  };

  const addRow = () => {
    const labels = [...model.labels, `项目 ${model.labels.length + 1}`];
    const series = model.series.map((s) => ({
      ...s,
      values: [...s.values, Math.round((s.values.at(-1) || 50) * 1.1)],
    }));
    commit({ ...model, labels, series });
  };

  const removeRow = (rowIndex: number) => {
    if (model.labels.length <= 1) return;
    const labels = model.labels.filter((_, i) => i !== rowIndex);
    const series = model.series.map((s) => ({
      ...s,
      values: s.values.filter((_, i) => i !== rowIndex),
    }));
    commit({ ...model, labels, series });
  };

  const canModifyRows =
    model.engine === "chartjs" || model.engine === "echarts";

  return (
    <section className="inspector-section data-editor-section">
      <div className="data-editor-head">
        <h3>
          <Icon name="chart" size={14} /> 图表数据
        </h3>
        <span className="engine-pill">{ENGINE_LABELS[model.engine]}</span>
      </div>

      {model.canChangeType && (
        <label className="select-field">
          <span>图表类型</span>
          <select
            aria-label="图表类型"
            value={model.chartType}
            onChange={(e) => commit({ ...model, chartType: e.target.value })}
          >
            <option value="bar">柱状图 · Bar</option>
            <option value="line">折线图 · Line</option>
            <option value="pie">饼图 · Pie</option>
            {model.engine === "chartjs" && (
              <>
                <option value="doughnut">环形图 · Doughnut</option>
                <option value="radar">雷达图 · Radar</option>
              </>
            )}
          </select>
        </label>
      )}

      <div className="series-strip">
        {model.series.map((s, si) => (
          <div className="series-item" key={si}>
            <input
              type="color"
              aria-label={`系列 ${si + 1} 颜色`}
              value={s.color || "#164be8"}
              onChange={(e) => updateSeriesColor(si, e.target.value)}
            />
            <input
              type="text"
              aria-label={`系列 ${si + 1} 名称`}
              value={s.name}
              onChange={(e) => updateSeriesName(si, e.target.value)}
            />
          </div>
        ))}
      </div>

      <div className="data-grid-wrap">
        <table className="data-mini-table">
          <thead>
            <tr>
              <th>标签</th>
              {model.series.map((s, si) => (
                <th key={si}>{s.name || `值 ${si + 1}`}</th>
              ))}
              {canModifyRows && <th aria-label="操作" />}
            </tr>
          </thead>
          <tbody>
            {model.labels.map((lbl, ri) => (
              <tr key={ri}>
                <td>
                  <input
                    type="text"
                    aria-label={`第 ${ri + 1} 项标签`}
                    value={lbl}
                    onChange={(e) => updateLabel(ri, e.target.value)}
                  />
                </td>
                {model.series.map((s, si) => (
                  <td key={si}>
                    <input
                      type="number"
                      aria-label={`${lbl} 数值`}
                      value={s.values[ri] ?? 0}
                      onChange={(e) => updateValue(si, ri, e.target.value)}
                    />
                  </td>
                ))}
                {canModifyRows && (
                  <td className="row-del-cell">
                    <button
                      type="button"
                      className="mini-icon-btn"
                      aria-label={`删除第 ${ri + 1} 行`}
                      disabled={model.labels.length <= 1}
                      onClick={() => removeRow(ri)}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canModifyRows && (
        <button
          type="button"
          className="button secondary full-width"
          onClick={addRow}
        >
          <Icon name="plus" size={14} />
          添加数据项
        </button>
      )}
      <p className="field-hint">
        修改后画布实时重绘，并自动随 HTML 保存，下次打开保留修改后的数值。
      </p>
    </section>
  );
}

export function TableDataEditor({
  table,
  onChange,
}: {
  table: TableDataModel;
  onChange: (next: TableDataModel) => void;
}) {
  const [model, setModel] = useState<TableDataModel>(table);

  useEffect(() => {
    setModel(table);
  }, [table]);

  const commit = (next: TableDataModel) => {
    setModel(next);
    onChange(next);
  };

  const updateHeader = (col: number, val: string) => {
    const headers = [...model.headers];
    headers[col] = val;
    commit({ ...model, headers });
  };

  const updateCell = (row: number, col: number, val: string) => {
    const rows = model.rows.map((r, ri) =>
      ri === row ? r.map((c, ci) => (ci === col ? val : c)) : r,
    );
    commit({ ...model, rows });
  };

  const addRow = () => {
    const cols = Math.max(model.headers.length, model.rows[0]?.length || 2);
    commit({
      ...model,
      rows: [...model.rows, Array.from({ length: cols }, () => "新数据")],
    });
  };

  const removeRow = (row: number) => {
    if (model.rows.length <= 1) return;
    commit({ ...model, rows: model.rows.filter((_, i) => i !== row) });
  };

  const addColumn = () => {
    commit({
      headers: [...model.headers, `列 ${model.headers.length + 1}`],
      rows: model.rows.map((r) => [...r, "—"]),
    });
  };

  return (
    <section className="inspector-section data-editor-section">
      <div className="data-editor-head">
        <h3>
          <Icon name="table" size={14} /> 整表数据编辑
        </h3>
        <span className="engine-pill">
          {model.rows.length} 行 × {model.headers.length} 列
        </span>
      </div>
      <div className="data-grid-wrap">
        <table className="data-mini-table">
          <thead>
            <tr>
              {model.headers.map((h, ci) => (
                <th key={ci}>
                  <input
                    type="text"
                    aria-label={`表头第 ${ci + 1} 列`}
                    value={h}
                    onChange={(e) => updateHeader(ci, e.target.value)}
                  />
                </th>
              ))}
              <th aria-label="操作" />
            </tr>
          </thead>
          <tbody>
            {model.rows.map((row, ri) => (
              <tr key={ri}>
                {row.map((cell, ci) => (
                  <td key={ci}>
                    <input
                      type="text"
                      aria-label={`表格第 ${ri + 1} 行第 ${ci + 1} 列`}
                      value={cell}
                      onChange={(e) => updateCell(ri, ci, e.target.value)}
                    />
                  </td>
                ))}
                <td className="row-del-cell">
                  <button
                    type="button"
                    className="mini-icon-btn"
                    aria-label={`删除表格第 ${ri + 1} 行`}
                    disabled={model.rows.length <= 1}
                    onClick={() => removeRow(ri)}
                  >
                    <Icon name="close" size={12} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-editor-actions">
        <button type="button" className="button secondary" onClick={addRow}>
          <Icon name="plus" size={13} /> 添加行
        </button>
        <button type="button" className="button secondary" onClick={addColumn}>
          <Icon name="plus" size={13} /> 添加列
        </button>
      </div>
    </section>
  );
}
