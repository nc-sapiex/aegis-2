"use client";

import * as React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

/**
 * Risk MIS charts on the repo's shadcn/recharts ChartContainer. Data comes
 * from the pure engines as plain props; nothing here computes a status.
 */

const SERIES_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-5))",
  "hsl(var(--chart-3))",
];

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia(REDUCED_MOTION);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function useReducedMotion() {
  return React.useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

export interface TrendSeries {
  key: string;
  label: string;
}

export function TrendChart({
  title,
  data,
  series,
  unit = "%",
  reference,
}: {
  title: string;
  data: Record<string, string | number | null>[];
  series: TrendSeries[];
  unit?: string;
  reference?: { value: number; label: string };
}) {
  const reduced = useReducedMotion();
  const config = Object.fromEntries(
    series.map((s, i) => [
      s.key,
      { label: s.label, color: SERIES_COLORS[i % SERIES_COLORS.length] },
    ]),
  ) satisfies ChartConfig;
  const hasData = data.some((d) => series.some((s) => d[s.key] != null));

  return (
    <figure className="space-y-1">
      <figcaption className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        {title}
      </figcaption>
      {hasData ? (
        <ChartContainer
          config={config}
          className="h-[220px] w-full"
          aria-label={`${title}, ${data.length} quarters`}
        >
          <LineChart data={data} accessibilityLayer>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="period" tickLine={false} axisLine={false} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={48}
              tickFormatter={(v) => `${v}${unit}`}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            {series.length > 1 && (
              <ChartLegend content={<ChartLegendContent />} />
            )}
            {reference && (
              <ReferenceLine
                y={reference.value}
                stroke="hsl(var(--destructive))"
                strokeDasharray="4 4"
                label={{
                  value: reference.label,
                  position: "insideTopRight",
                  fontSize: 11,
                  fill: "hsl(var(--destructive))",
                }}
              />
            )}
            {series.map((s) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                stroke={`var(--color-${s.key})`}
                strokeWidth={2}
                dot={{ r: 3 }}
                connectNulls={false}
                isAnimationActive={!reduced}
              />
            ))}
          </LineChart>
        </ChartContainer>
      ) : (
        <p className="py-8 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          No figures entered for these quarters yet.
        </p>
      )}
    </figure>
  );
}

export function ValueBarChart({
  title,
  data,
  unit = "",
  limit,
}: {
  title: string;
  data: { name: string; value: number | null }[];
  unit?: string;
  limit?: { value: number; label: string };
}) {
  const reduced = useReducedMotion();
  const config = {
    value: { label: title, color: "hsl(var(--chart-1))" },
  } satisfies ChartConfig;
  const rows = data.filter((d) => d.value != null);

  return (
    <figure className="space-y-1">
      <figcaption className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        {title}
      </figcaption>
      {rows.length > 0 ? (
        <ChartContainer
          config={config}
          className="h-[220px] w-full"
          aria-label={title}
        >
          <BarChart data={rows} accessibilityLayer>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="name" tickLine={false} axisLine={false} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(v) => `${v}${unit}`}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            {limit && (
              <ReferenceLine
                y={limit.value}
                stroke="hsl(var(--destructive))"
                strokeDasharray="4 4"
                label={{
                  value: limit.label,
                  position: "insideTopRight",
                  fontSize: 11,
                  fill: "hsl(var(--destructive))",
                }}
              />
            )}
            <Bar
              dataKey="value"
              fill="var(--color-value)"
              radius={2}
              isAnimationActive={!reduced}
            />
          </BarChart>
        </ChartContainer>
      ) : (
        <p className="py-8 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          No figures entered for this quarter yet.
        </p>
      )}
    </figure>
  );
}

/** Branches by RAG for each housekeeping metric, stacked. */
export function HousekeepingRagChart({
  data,
}: {
  data: { metric: string; red: number; amber: number; green: number }[];
}) {
  const reduced = useReducedMotion();
  const config = {
    red: { label: "Red", color: "hsl(var(--destructive))" },
    amber: { label: "Amber", color: "hsl(var(--warning))" },
    green: { label: "Green", color: "hsl(var(--success))" },
  } satisfies ChartConfig;
  const any = data.some((d) => d.red + d.amber + d.green > 0);

  return (
    <figure className="space-y-1">
      <figcaption className="text-[12.5px] text-[color:hsl(var(--muted-foreground))]">
        Branches by status, per metric
      </figcaption>
      {any ? (
        <ChartContainer
          config={config}
          className="h-[260px] w-full"
          aria-label="Branches by housekeeping status for each metric"
        >
          <BarChart data={data} layout="vertical" accessibilityLayer>
            <CartesianGrid horizontal={false} strokeDasharray="3 3" />
            <XAxis type="number" allowDecimals={false} tickLine={false} />
            <YAxis
              type="category"
              dataKey="metric"
              width={190}
              tickLine={false}
              axisLine={false}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <ChartLegend content={<ChartLegendContent />} />
            {(["red", "amber", "green"] as const).map((k) => (
              <Bar
                key={k}
                dataKey={k}
                stackId="rag"
                fill={`var(--color-${k})`}
                isAnimationActive={!reduced}
              />
            ))}
          </BarChart>
        </ChartContainer>
      ) : (
        <p className="py-8 text-[13px] text-[color:hsl(var(--muted-foreground))]">
          No readings for this month yet.
        </p>
      )}
    </figure>
  );
}
