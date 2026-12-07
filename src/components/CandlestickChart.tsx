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
  axisLabelVisible?: boolean;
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
  theme = 'dark',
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

    let dataMin = Infinity;
    let dataMax = 0;
    for (const c of unique) {
      if (c.low > 0 && c.low < dataMin) dataMin = c.low;
      if (c.high > dataMax) dataMax = c.high;
    }
    if (!Number.isFinite(dataMin) || dataMin <= 0) dataMin = minMove;
    if (dataMax <= dataMin) dataMax = dataMin * 1.05;

    // Dynamically cap bottom scale margin so low-priced tokens never dip below 0 on the Y-axis.
    const ratio = dataMin / dataMax;
    const safeBottomMargin = Math.min(0.18, Math.max(0.03, ratio * 0.55));
    const safeTopMargin = 0.08;

    const bg = '#121214';
    const textColor = '#8a8a93';
    const gridColor = 'rgba(237, 237, 237, 0.045)';
    const borderColor = 'rgba(237, 237, 237, 0.08)';
    const upColor = '#4cc38a';
    const downColor = '#e5484d';

    const chart = createChart(el, {
      width: el.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor,
        fontFamily: 'var(--font-geist-mono), ui-monospace, monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      localization: {
        priceFormatter: (price: number) => {
          if (!Number.isFinite(price) || price < 0) return '';
          return price.toFixed(precision);
        },
      },
      grid: {
        vertLines: { color: gridColor },
        horzLines: { color: gridColor },
      },
      crosshair: {
        vertLine: {
          color: 'rgba(237, 237, 237, 0.24)',
          width: 1,
          style: LineStyle.Dashed,
        },
        horzLine: {
          color: 'rgba(237, 237, 237, 0.24)',
          width: 1,
          style: LineStyle.Dashed,
        },
      },
      rightPriceScale: {
        borderColor,
        minimumWidth: 68,
        scaleMargins: { top: safeTopMargin, bottom: safeBottomMargin },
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
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const res = original();
        if (!res || !res.priceRange) return res;
        const maxVal = Math.max(res.priceRange.maxValue, dataMax);
        const minNonNegFloor = (safeBottomMargin / (1 - safeTopMargin)) * maxVal;
        const clampedMin = Math.max(0, Math.min(res.priceRange.minValue, dataMin));
        return {
          ...res,
          priceRange: {
            minValue: Math.max(clampedMin, Math.min(dataMin, minNonNegFloor)),
            maxValue: maxVal,
          },
        };
      },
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
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });
    volumeSeries.setData(
      unique.map((c) => ({
        time: c.timestamp as UTCTimestamp,
        value: Math.max(0, c.volumeUsd || 0),
        color:
          c.close >= c.open
            ? 'rgba(76, 195, 138, 0.20)'
            : 'rgba(229, 72, 77, 0.20)',
      }))
    );

    for (const pl of priceLines) {
      if (!Number.isFinite(pl.price) || pl.price <= 0) continue;
      candleSeries.createPriceLine({
        price: pl.price,
        color: pl.color,
        lineWidth: 1,
        lineStyle: pl.style === 'solid' ? LineStyle.Solid : LineStyle.Dashed,
        axisLabelVisible: pl.axisLabelVisible ?? true,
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
