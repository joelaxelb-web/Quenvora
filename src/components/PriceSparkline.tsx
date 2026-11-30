import React, { useEffect, useMemo, useRef } from 'react';

interface PriceSparklineProps {
  data: number[];
  positive: boolean;
  width?: number;
  height?: number;
  detailed?: boolean;
  animateRaf?: boolean;
  isTabVisible?: boolean;
}

function buildSparklineGeometry(
  values: number[],
  width: number,
  height: number,
  detailed: boolean
) {
  const safeData = values.length >= 2 ? values : [values[0] ?? 1, values[0] ?? 1];
  const min = Math.min(...safeData);
  const max = Math.max(...safeData);
  const range = max - min || min * 0.01 || 1;
  const padY = detailed ? 8 : 3;
  const innerHeight = height - padY * 2;

  const points = safeData.map((val, idx) => {
    const x = (idx / Math.max(safeData.length - 1, 1)) * width;
    const y = padY + innerHeight - ((val - min) / range) * innerHeight;
    return { x, y };
  });

  const polylinePoints = points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  const areaPath = [
    `M ${points[0].x.toFixed(2)} ${height}`,
    ...points.map((p) => `L ${p.x.toFixed(2)} ${p.y.toFixed(2)}`),
    `L ${points[points.length - 1].x.toFixed(2)} ${height}`,
    'Z',
  ].join(' ');
  const lastPoint = points[points.length - 1];
  return { polylinePoints, areaPath, lastPoint };
}

export const PriceSparkline: React.FC<PriceSparklineProps> = ({
  data,
  positive,
  width = 88,
  height = 28,
  detailed = false,
  animateRaf = false,
  isTabVisible = true,
}) => {
  const strokeColor = positive ? '#10B981' : '#EF4444';
  const gradId = React.useId();

  const polylineRef = useRef<SVGPolylineElement | null>(null);
  const areaPathRef = useRef<SVGPathElement | null>(null);
  const dotRef = useRef<SVGCircleElement | null>(null);
  const displayedTipRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const safeData = useMemo(
    () => (data.length >= 2 ? data : [data[0] ?? 1, data[0] ?? 1]),
    [data]
  );

  const initialGeometry = useMemo(
    () => buildSparklineGeometry(safeData, width, height, detailed),
    [safeData, width, height, detailed]
  );

  useEffect(() => {
    if (!animateRaf || safeData.length < 2) return;
    const targetTip = safeData[safeData.length - 1];
    if (!Number.isFinite(targetTip) || targetTip <= 0) return;

    const applyGeometry = (tipValue: number) => {
      const frameSeries = [...safeData];
      frameSeries[frameSeries.length - 1] = tipValue;
      const geom = buildSparklineGeometry(frameSeries, width, height, detailed);
      if (polylineRef.current) {
        polylineRef.current.setAttribute('points', geom.polylinePoints);
      }
      if (areaPathRef.current) {
        areaPathRef.current.setAttribute('d', geom.areaPath);
      }
      if (dotRef.current && geom.lastPoint) {
        dotRef.current.setAttribute('cx', geom.lastPoint.x.toFixed(2));
        dotRef.current.setAttribute('cy', geom.lastPoint.y.toFixed(2));
      }
    };

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!isTabVisible || prefersReducedMotion || displayedTipRef.current === null) {
      displayedTipRef.current = targetTip;
      applyGeometry(targetTip);
      return;
    }

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    let prevTs = performance.now();
    const step = (nowTs: number) => {
      const currentTip = displayedTipRef.current;
      if (currentTip === null) {
        rafIdRef.current = null;
        return;
      }
      const dt = Math.min(48, Math.max(8, nowTs - prevTs));
      prevTs = nowTs;
      const diff = targetTip - currentTip;
      const epsilon = Math.max(targetTip * 1e-6, 1e-12);
      if (Math.abs(diff) <= epsilon) {
        displayedTipRef.current = targetTip;
        applyGeometry(targetTip);
        rafIdRef.current = null;
        return;
      }
      const alpha = 1 - Math.exp(-dt / 90);
      const nextTip = currentTip + diff * alpha;
      displayedTipRef.current = nextTip;
      applyGeometry(nextTip);
      rafIdRef.current = requestAnimationFrame(step);
    };

    rafIdRef.current = requestAnimationFrame(step);

    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [animateRaf, safeData, width, height, detailed, isTabVisible]);

  return (
    <svg
      width={detailed ? '100%' : width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="overflow-visible"
      aria-hidden="true"
    >
      {detailed && (
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
      )}
      {detailed && (
        <path ref={areaPathRef} d={initialGeometry.areaPath} fill={`url(#${gradId})`} />
      )}
      <polyline
        ref={polylineRef}
        fill="none"
        stroke={strokeColor}
        strokeWidth={detailed ? 2 : 1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={initialGeometry.polylinePoints}
      />
      {(detailed || animateRaf) && initialGeometry.lastPoint && (
        <circle
          ref={dotRef}
          cx={initialGeometry.lastPoint.x}
          cy={initialGeometry.lastPoint.y}
          r={detailed ? '3.2' : '2.2'}
          fill={strokeColor}
        />
      )}
    </svg>
  );
};
