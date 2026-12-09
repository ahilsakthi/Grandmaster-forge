// One small trend chart (inline SVG, no chart library). The drawing is decorative for screen readers: the figure carries an
// aria-label with every value, and the values are also printed as real text under the chart (so nothing depends on colour or shape).
import type { ReactElement } from 'react';
import type { ProfileMetric } from '../../ui/services';

const W = 300;
const H = 84;
const PAD_Y = 12;

const fmt = (v: number | null, unit: string) => (v === null ? '–' : `${v}${unit === ' min' ? '' : unit}`);

/** Plain-language description of the whole series, used as the figure's accessible name. */
export function describeSeries(m: ProfileMetric, periodName: string): string {
  const parts = m.buckets.map((b) => `${b.label} ${b.value === null ? 'no data' : `${b.value}${m.unit}`}`).join(', ');
  return `${m.label}, ${periodName.toLowerCase()}: ${parts}.`;
}

export function TrendChart({ metric, periodName }: { metric: ProfileMetric; periodName: string }) {
  const n = metric.buckets.length;
  const vals = metric.buckets.map((b) => b.value);
  const known = vals.filter((v): v is number => v !== null);
  const x = (i: number) => ((i + 0.5) / n) * W;
  let drawing: ReactElement;
  if (known.length === 0) {
    drawing = <text x={W / 2} y={H / 2} textAnchor="middle" className="pf-chart-empty">Not enough data yet</text>;
  } else if (metric.kind === 'bars') {
    const max = Math.max(1, ...known);
    const bw = Math.min(26, (W / n) * 0.56);
    drawing = (
      <>
        <line x1={0} x2={W} y1={H - 1} y2={H - 1} className="pf-chart-base" />
        {vals.map((v, i) => {
          const h = v === null || v === 0 ? 0 : Math.max(3, (v / max) * (H - PAD_Y));
          return h > 0 ? <rect key={i} x={x(i) - bw / 2} y={H - 1 - h} width={bw} height={h} rx={3} className="pf-chart-bar" /> : null;
        })}
      </>
    );
  } else {
    const lo = Math.min(...known), hi = Math.max(...known);
    // A flat series still sits mid-chart; a nearly flat one is not blown up to look dramatic (minimum visible span of 8 units).
    const span = Math.max(hi - lo, 8);
    const mid = (hi + lo) / 2;
    const y = (v: number) => H - PAD_Y - ((v - (mid - span / 2)) / span) * (H - 2 * PAD_Y);
    const segs: string[] = [];
    let cur = '';
    vals.forEach((v, i) => {
      if (v === null) { if (cur) segs.push(cur); cur = ''; return; }
      cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    if (cur) segs.push(cur);
    drawing = (
      <>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} className="pf-chart-grid" />)}
        {segs.map((d, i) => <path key={i} d={d} className="pf-chart-line" fill="none" />)}
        {vals.map((v, i) => (v === null ? null : <circle key={i} cx={x(i)} cy={y(v)} r={4.5} className="pf-chart-dot" />))}
      </>
    );
  }
  return (
    <figure className="pf-chart" role="img" aria-label={describeSeries(metric, periodName)}>
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid meet">{drawing}</svg>
      <div className="pf-chart-x" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-hidden="true">
        {metric.buckets.map((b, i) => (
          <div key={i} className="pf-chart-col"><span className="pf-chart-val">{fmt(b.value, metric.unit)}</span><span className="pf-chart-lab">{b.label}</span></div>
        ))}
      </div>
    </figure>
  );
}
