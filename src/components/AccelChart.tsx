import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
import type { TelemetrySample } from '../types/wiimote';

interface AccelChartProps {
  samplesRef: React.MutableRefObject<TelemetrySample[]>;
  dark: boolean;
  height?: number;
  title?: string;
  onClear: () => void;
}

export function AccelChart({
  samplesRef,
  dark,
  height = 220,
  title = 'Accelerometer Waveform',
  onClear,
}: AccelChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [paused, setPaused] = useState(false);
  const [showX, setShowX] = useState(true);
  const [showY, setShowY] = useState(true);
  const [showZ, setShowZ] = useState(true);
  const [showMag, setShowMag] = useState(false);

  const optsRef = useRef({ paused, showX, showY, showZ, showMag, dark });
  optsRef.current = { paused, showX, showY, showZ, showMag, dark };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let frozenSnapshot: TelemetrySample[] = [];

    const draw = () => {
      const { paused: isPaused, showX: sx, showY: sy, showZ: sz, showMag: sm, dark: isDark } = optsRef.current;
      if (!isPaused) {
        frozenSnapshot = samplesRef.current;
      }
      const data = frozenSnapshot;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || height;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Clear
      ctx.fillStyle = isDark ? '#0F172A' : '#FFFFFF';
      ctx.fillRect(0, 0, w, h);

      const padLeft = 38;
      const padRight = 12;
      const padTop = 14;
      const padBottom = 20;
      const plotW = Math.max(10, w - padLeft - padRight);
      const plotH = Math.max(10, h - padTop - padBottom);

      const minG = -3.0;
      const maxG = 3.0;
      const yForG = (g: number) => {
        const clamped = Math.max(minG, Math.min(maxG, g));
        return padTop + ((maxG - clamped) / (maxG - minG)) * plotH;
      };

      // Horizontal grid lines
      const gridLevels = [-2, -1, 0, 1, 2];
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';

      for (const level of gridLevels) {
        const y = yForG(level);
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.strokeStyle =
          level === 0
            ? isDark ? '#475569' : '#94A3B8'
            : isDark ? 'rgba(51, 65, 85, 0.7)' : 'rgba(226, 232, 240, 0.95)';
        ctx.lineWidth = level === 0 ? 1 : 1;
        if (level !== 0) ctx.setLineDash([3, 3]);
        else ctx.setLineDash([]);
        ctx.stroke();

        ctx.fillStyle = isDark ? '#64748B' : '#94A3B8';
        ctx.fillText(`${level > 0 ? '+' : ''}${level}g`, padLeft - 6, y);
      }
      ctx.setLineDash([]);

      // Subtle vertical time divisions
      const vCols = 6;
      for (let i = 0; i <= vCols; i++) {
        const x = padLeft + (plotW / vCols) * i;
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, h - padBottom);
        ctx.strokeStyle = isDark ? 'rgba(30, 41, 59, 0.8)' : 'rgba(241, 245, 249, 1)';
        ctx.stroke();
      }

      // Draw traces
      const count = data.length;
      if (count > 1) {
        const stepX = plotW / Math.max(1, 240 - 1);
        const startOffset = Math.max(0, 240 - count);

        const drawSeries = (
          getter: (s: TelemetrySample) => number,
          color: string,
          lineWidth = 1.75
        ) => {
          ctx.beginPath();
          ctx.strokeStyle = color;
          ctx.lineWidth = lineWidth;
          ctx.lineJoin = 'round';
          for (let i = 0; i < count; i++) {
            const x = padLeft + (startOffset + i) * stepX;
            const y = yForG(getter(data[i]));
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        };

        if (sx) drawSeries((s) => s.ax, '#E11D48', 1.75);
        if (sy) drawSeries((s) => s.ay, '#059669', 1.75);
        if (sz) drawSeries((s) => s.az, '#0284C7', 1.85);
        if (sm) drawSeries((s) => s.magnitude, isDark ? '#FBBF24' : '#D97706', 1.4);
      }

      // Footer scale caption inside plot area
      ctx.fillStyle = isDark ? '#64748B' : '#94A3B8';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText('240-sample sliding window · ±3.0g range', w - padRight, h - 4);

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [samplesRef, height]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
          <span className="text-xs text-slate-400">·</span>
          <div className="flex items-center gap-1">
            {[
              { key: 'X', active: showX, toggle: () => setShowX((v) => !v), dot: 'bg-rose-600' },
              { key: 'Y', active: showY, toggle: () => setShowY((v) => !v), dot: 'bg-emerald-600' },
              { key: 'Z', active: showZ, toggle: () => setShowZ((v) => !v), dot: 'bg-sky-600' },
              { key: '|G|', active: showMag, toggle: () => setShowMag((v) => !v), dot: 'bg-amber-500' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={item.toggle}
                className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-mono font-medium whitespace-nowrap transition-colors ${
                  item.active
                    ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <span className={`h-2 w-2 rounded-sm ${item.dot} ${item.active ? 'opacity-100' : 'opacity-30'}`} />
                <span>{item.key}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      <div className="p-2">
        <canvas
          ref={canvasRef}
          style={{ height: `${height}px` }}
          className="block w-full rounded-lg"
        />
      </div>
    </section>
  );
}
