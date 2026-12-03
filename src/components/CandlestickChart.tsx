'use client';

import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  HistogramSeries,
  LineStyle,
  type UTCTimestamp,
} from 'lightweight-charts';
import { Skeleton } from '@/components/ui/skeleton';
import { OhlcvCandle } from '@/lib/quant/types';
import { cn } from '@/lib/utils';

export interface ChartPriceLine {
  price: number;
  color: string;
  title: string;
  style?: 'dashed' | 'solid';
}

interface CandlestickChartProps {
  candles: OhlcvCandle[];
  loading?: boolean;
  height?: number;
  theme?: 'light' | 'dark';
  priceLines?: ChartPriceLine[];
  className?: string;
}

function inferPrecision(candles: OhlcvCandle[]): { precision: number; minMove: number } {
  const sample = candles[candles.length - 1]?.close ?? 1;
  if (sample >= 100) return { precision: 2, minMove: 0.01 };
  if (sample >= 1) return { precision: 3, minMove: 0.001 };
  if (sample >= 0.01) return { precision: 4, minMove: 0.0001 };
  if (sample >= 0.0001) return { precision: 6, minMove: 0.000001 };
  return { precision: 8, minMove: 0.00000001 };
}

export default function CandlestickChart({
  candles,
  loading = false,
  height = 240,
  theme = 'light',
  priceLines = [],
  className,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length < 2) return;

    const sorted = [...candles]
      .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.timestamp - b.timestamp);

    const unique: OhlcvCandle[] = [];
    for (const c of sorted) {
      if (unique.length === 0 || unique[unique.length - 1].timestamp < c.timestamp) {
        unique.push(c);
      } else {
        unique[unique.length - 1] = c;
      }
    }
    if (unique.length < 2) return;

    const { precision, minMove } = inferPrecision(unique);
    const isDark = theme === 'dark';

    const bg = isDark ? '#121210' : '#faf8f4';
    const textColor = isDark ? '#9a958b' : '#5c5852';
    const gridColor = isDark ? '#1e1d1a' : '#eae5da';
    const borderColor = isDark ? '#2a2824' : '#d8d2c5';
    const upColor = isDark ? '#22c55e' : '#0b6e47';
    const downColor = isDark ? '#f05246' : '#c92a1d';

    const chart = createChart(el, {
      width: el.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor,
        fontFamily: 'var(--font-ibm-plex-mono), monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: {
        vertLine: {
          color: isDark ? '#57534e' : '#a8a29e',
          width: 1,
          style: LineStyle.Dashed,
        },
        horzLine: {
          color: isDark ? '#57534e' : '#a8a29e',
          width: 1,
          style: LineStyle.Dashed,
        },
      },
      rightPriceScale: {
        borderColor,
        scaleMargins: { top: 0.1, bottom: 0.24 },
      },
      timeScale: {
        borderColor,
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor,
      downColor,
      borderVisible: false,
      wickUpColor: upColor,
      wickDownColor: downColor,
      priceFormat: { type: 'price', precision, minMove },
    });

    candleSeries.setData(
      unique.map((c) => ({
        time: c.timestamp as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    volumeSeries.setData(
      unique.map((c) => ({
        time: c.timestamp as UTCTimestamp,
        value: Math.max(0, c.volumeUsd || 0),
        color:
          c.close >= c.open
            ? isDark
              ? 'rgba(34, 197, 94, 0.24)'
              : 'rgba(11, 110, 71, 0.22)'
            : isDark
            ? 'rgba(240, 82, 70, 0.24)'
            : 'rgba(201, 42, 29, 0.22)',
      }))
    );

    for (const pl of priceLines) {
      if (!Number.isFinite(pl.price) || pl.price <= 0) continue;
      candleSeries.createPriceLine({
        price: pl.price,
        color: pl.color,
        lineWidth: 1,
        lineStyle: pl.style === 'solid' ? LineStyle.Solid : LineStyle.Dashed,
        axisLabelVisible: true,
        title: pl.title,
      });
    }

    chart.timeScale().fitContent();

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0) {
        chart.applyOptions({ width: el.clientWidth });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, height, theme, priceLines]);

  if (loading && candles.length < 2) {
    return (
      <div
        className={cn('flex flex-col justify-end gap-2 bg-card p-3', className)}
        style={{ height }}
      >
        <Skeleton className="h-3/4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }

  if (candles.length < 2) {
    return (
      <div
        className={cn(
          'flex items-center justify-center bg-card text-xs text-muted-foreground',
          className
        )}
        style={{ height }}
      >
        Insufficient OHLCV candles returned for this pool window.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn('w-full overflow-hidden bg-card', className)}
      style={{ height }}
    />
  );
}
