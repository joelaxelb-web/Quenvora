import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Activity, Cpu, RefreshCw, Server, Wifi } from 'lucide-react';
import type { SystemMetricsResponse, SystemMetricsSample } from '../types/solana';
import { isStaticBackendUnavailable } from '../utils/staticApiFallback';

function formatUptime(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}j ${mins}m ${secs}d`;
  if (mins > 0) return `${mins}m ${secs}d`;
  return `${secs}d`;
}

interface TelemetryChartProps {
  samples: SystemMetricsSample[];
  valueSelector: (s: SystemMetricsSample) => number;
  title: string;
  unit: string;
  strokeColor: string;
  gradientId: string;
}

const D3TelemetryChart: React.FC<TelemetryChartProps> = React.memo(({
  samples,
  valueSelector,
  title,
  unit,
  strokeColor,
  gradientId,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastDrawSigRef = useRef<string>('');

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const latest = samples[samples.length - 1];
    const sig = `${samples.length}:${latest?.timestamp ?? ''}:${latest ? valueSelector(latest).toFixed(2) : ''}`;
    if (sig === lastDrawSigRef.current) return;
    lastDrawSigRef.current = sig;

    const width = 420;
    const height = 112;
    const margin = { top: 10, right: 12, bottom: 20, left: 38 };
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    const parsed = samples.map((s, idx) => ({
      idx,
      date: new Date(s.timestamp),
      val: valueSelector(s),
    }));

    const defs = svg.append('defs');
    const grad = defs
      .append('linearGradient')
      .attr('id', gradientId)
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '0%')
      .attr('y2', '100%');
    grad.append('stop').attr('offset', '0%').attr('stop-color', strokeColor).attr('stop-opacity', 0.28);
    grad.append('stop').attr('offset', '100%').attr('stop-color', strokeColor).attr('stop-opacity', 0.02);

    const g = svg
      .attr('viewBox', `0 0 ${width} ${height}`)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    if (parsed.length === 0) {
      g.append('text')
        .attr('x', innerWidth / 2)
        .attr('y', innerHeight / 2)
        .attr('text-anchor', 'middle')
        .attr('fill', '#64748b')
        .attr('font-size', '11')
        .text('Menunggu sampel telemetri...');
      return;
    }

    const x = d3
      .scaleLinear()
      .domain([0, Math.max(1, parsed.length - 1)])
      .range([0, innerWidth]);

    const maxVal = d3.max(parsed, (d) => d.val) ?? 10;
    const minVal = d3.min(parsed, (d) => d.val) ?? 0;
    const padding = Math.max(2, (maxVal - minVal) * 0.25);
    const y = d3
      .scaleLinear()
      .domain([Math.max(0, minVal - padding * 0.4), maxVal + padding])
      .nice()
      .range([innerHeight, 0]);

    // Horizontal gridlines
    g.append('g')
      .call(
        d3
          .axisLeft(y)
          .ticks(3)
          .tickSize(-innerWidth)
          .tickFormat(() => '')
      )
      .call((axis) => axis.select('.domain').remove())
      .call((axis) =>
        axis
          .selectAll('line')
          .attr('stroke', '#1e293b')
          .attr('stroke-dasharray', '3,3')
      );

    // Y axis
    g.append('g')
      .call(d3.axisLeft(y).ticks(3).tickSize(0))
      .call((axis) => axis.select('.domain').remove())
      .call((axis) =>
        axis
          .selectAll('text')
          .attr('fill', '#64748b')
          .attr('font-size', '10')
          .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      );

    // X axis labels (start / mid / end)
    const tickIndices =
      parsed.length >= 3
        ? [0, Math.floor((parsed.length - 1) / 2), parsed.length - 1]
        : parsed.map((_, i) => i);

    g.append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(
        d3
          .axisBottom(x)
          .tickValues(tickIndices)
          .tickSize(0)
          .tickFormat((d) => {
            const item = parsed[Number(d)];
            if (!item) return '';
            return item.date.toLocaleTimeString('id-ID', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });
          })
      )
      .call((axis) => axis.select('.domain').attr('stroke', '#1e293b'))
      .call((axis) =>
        axis
          .selectAll('text')
          .attr('fill', '#64748b')
          .attr('font-size', '9')
          .attr('dy', '10')
          .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      );

    const area = d3
      .area<(typeof parsed)[number]>()
      .x((d) => x(d.idx))
      .y0(innerHeight)
      .y1((d) => y(d.val))
      .curve(d3.curveMonotoneX);

    const line = d3
      .line<(typeof parsed)[number]>()
      .x((d) => x(d.idx))
      .y((d) => y(d.val))
      .curve(d3.curveMonotoneX);

    g.append('path').datum(parsed).attr('fill', `url(#${gradientId})`).attr('d', area);

    g.append('path')
      .datum(parsed)
      .attr('fill', 'none')
      .attr('stroke', strokeColor)
      .attr('stroke-width', 2)
      .attr('d', line);

    const lastPt = parsed[parsed.length - 1];
    if (lastPt) {
      g.append('circle')
        .attr('cx', x(lastPt.idx))
        .attr('cy', y(lastPt.val))
        .attr('r', 3.5)
        .attr('fill', strokeColor)
        .attr('stroke', '#090D16')
        .attr('stroke-width', 1.5);
    }
  }, [samples, valueSelector, strokeColor, gradientId]);

  const latestVal = samples.length > 0 ? valueSelector(samples[samples.length - 1]) : 0;

  return (
    <div className="rounded-lg border border-slate-800/90 bg-[#090D16] p-3.5 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-300">{title}</span>
        <span className="font-mono font-semibold text-slate-100 tabular-nums">
          {latestVal.toFixed(unit === 'ms' ? 0 : 1)} {unit}
        </span>
      </div>
      <svg ref={svgRef} className="h-[112px] w-full overflow-visible" />
    </div>
  );
});

const selectRssMb = (s: SystemMetricsSample) => s.rssMb;
const selectLatencyMs = (s: SystemMetricsSample) => s.marketLatencyMs;

export const SystemResources: React.FC = React.memo(() => {
  const [metrics, setMetrics] = useState<SystemMetricsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sectionRef = useRef<HTMLElement | null>(null);
  const isInViewportRef = useRef<boolean>(false);
  const inFlightRef = useRef(false);

  const fetchMetrics = useCallback(async (showSpin = false) => {
    if (inFlightRef.current && !showSpin) return;
    inFlightRef.current = true;
    if (showSpin) setLoading(true);
    try {
      const res = await fetch('/api/system/metrics');
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Gagal membaca telemetri System Resources.');
      }
      const data = (await res.json()) as SystemMetricsResponse;
      setMetrics(data);
      setError(null);
    } catch (err) {
      if (showSpin) {
        setError(err instanceof Error ? err.message : 'Gagal memuat System Resources.');
      }
    } finally {
      inFlightRef.current = false;
      if (showSpin) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (typeof IntersectionObserver === 'undefined' || !el) {
      isInViewportRef.current = true;
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        isInViewportRef.current = visible;
        if (visible && !isStaticBackendUnavailable()) {
          void fetchMetrics(false);
        }
      },
      { rootMargin: '220px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchMetrics]);

  useEffect(() => {
    void fetchMetrics(true);
    // In static GitHub Pages mode there is no Node.js server process to poll every second
    if (isStaticBackendUnavailable()) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!isInViewportRef.current) return;
      void fetchMetrics(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [fetchMetrics]);

  const samples = metrics?.recentSamples ?? [];
  const latencyHealth =
    !metrics
      ? 'text-slate-400'
      : metrics.lastMarketFeedLatencyMs <= 600
      ? 'text-emerald-400'
      : metrics.lastMarketFeedLatencyMs <= 1600
      ? 'text-amber-400'
      : 'text-red-400';

  return (
    <section
      ref={sectionRef}
      aria-label="System Resources dan Latensi Feed 24/7"
      className="rounded-xl border border-slate-800 bg-[#0F1623] p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3.5">
        <div className="flex items-center gap-2.5">
          <Server className="h-4 w-4 text-sky-400 shrink-0" />
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-100">
              System Resources · Kesehatan Koneksi 24/7 (D3.js)
            </h2>
            <p className="text-[11px] text-slate-400">
              Pemakaian memori server &amp; latensi feed data pasar Solana Mainnet secara real-time
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {metrics && (
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              RPC: {metrics.rpcEndpointHost} · Uptime {formatUptime(metrics.uptimeSec)} · Bot 24/7{' '}
              <strong className={metrics.telegramMonitorActive ? 'text-emerald-400' : 'text-slate-400'}>
                {metrics.telegramMonitorActive ? 'Aktif' : 'Siaga'}
              </strong>
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchMetrics(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}

      {metrics && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Cpu className="h-3.5 w-3.5 text-sky-400" />
              Memori Heap / RSS
            </p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              {metrics.heapUsedMb.toFixed(1)} MB / {metrics.rssMb.toFixed(0)} MB
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Server className="h-3.5 w-3.5 text-slate-400" />
              Penggunaan RAM Sistem
            </p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              {metrics.systemMemUsedPct.toFixed(1)}%{' '}
              <span className="text-[11px] font-normal text-slate-500">
                (Sisa {metrics.systemMemFreeMb} MB)
              </span>
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              Latensi Feed Pasar
            </p>
            <p className={`mt-1 font-mono text-base font-semibold tabular-nums ${latencyHealth}`}>
              {metrics.lastMarketFeedLatencyMs} ms
            </p>
          </div>

          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Tick Monitor 24/7 Terakhir
            </p>
            <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              {metrics.lastMonitorTickAt
                ? new Date(metrics.lastMonitorTickAt).toLocaleTimeString('id-ID')
                : 'Menunggu tick'}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <D3TelemetryChart
          samples={samples}
          valueSelector={selectRssMb}
          title="Grafik Penggunaan Memori Proses (RSS)"
          unit="MB"
          strokeColor="#38bdf8"
          gradientId="d3-mem-rss-grad"
        />
        <D3TelemetryChart
          samples={samples}
          valueSelector={selectLatencyMs}
          title="Grafik Latensi Feed Data Pasar"
          unit="ms"
          strokeColor="#10b981"
          gradientId="d3-latency-ms-grad"
        />
      </div>
    </section>
  );
});
