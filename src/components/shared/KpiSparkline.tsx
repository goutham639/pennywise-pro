import React, { useId, useMemo } from 'react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';

export interface SparklinePoint {
  label: string;
  value: number;
}

interface KpiSparklineProps {
  data: SparklinePoint[];
  className?: string;
  ariaLabel?: string;
}

/**
 * Compact smooth-curve area sparkline rendered strictly from real data points.
 * Inherits stroke & fill tint from the CSS custom property `--spark-stroke`
 * so light and dark theme variants stay seamlessly synchronized.
 */
export function KpiSparkline({
  data,
  className = 'h-11 w-24 shrink-0 [--spark-stroke:#1F6B54] dark:[--spark-stroke:#7CD4B2]',
  ariaLabel,
}: KpiSparklineProps) {
  const rawId = useId();
  const gradientId = `kpi-spark-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const domain = useMemo<[number, number] | undefined>(() => {
    if (data.length < 2) return undefined;
    let min = Infinity;
    let max = -Infinity;
    for (const pt of data) {
      if (pt.value < min) min = pt.value;
      if (pt.value > max) max = pt.value;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return undefined;
    if (min === max) {
      const pad = Math.max(Math.abs(min) * 0.15, 1);
      return [min - pad, max + pad];
    }
    const spread = max - min;
    return [min - spread * 0.12, max + spread * 0.12];
  }, [data]);

  if (data.length < 2) {
    return null;
  }

  return (
    <div
      className={`pointer-events-none select-none ${className}`}
      aria-hidden={!ariaLabel}
      aria-label={ariaLabel}
    >
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 6, bottom: 3, left: 3 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--spark-stroke)" stopOpacity={0.38} />
              <stop offset="60%" stopColor="var(--spark-stroke)" stopOpacity={0.14} />
              <stop offset="100%" stopColor="var(--spark-stroke)" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <YAxis hide domain={domain} />
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--spark-stroke)"
            strokeWidth={2.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={`url(#${gradientId})`}
            fillOpacity={1}
            dot={(props: { cx?: number; cy?: number; index?: number }) => {
              if (props.index !== data.length - 1 || props.cx == null || props.cy == null) {
                return <g key={`empty-${props.index ?? 0}`} />;
              }
              return (
                <circle
                  key={`end-${props.index}`}
                  cx={props.cx}
                  cy={props.cy}
                  r={3.25}
                  fill="var(--spark-stroke)"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              );
            }}
            activeDot={false}
            isAnimationActive={true}
            animationDuration={550}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
