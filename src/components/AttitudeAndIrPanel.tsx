import type { IrPoint, Vec3 } from '../types/wiimote';

interface AttitudeAndIrPanelProps {
  pitch: number;
  roll: number;
  accel: Vec3;
  irPoints: IrPoint[];
  onPointerMoveIr?: (x: number, y: number) => void;
}

export function AttitudeAndIrPanel({
  pitch,
  roll,
  accel,
  irPoints,
  onPointerMoveIr,
}: AttitudeAndIrPanelProps) {
  const clampedPitch = Math.max(-60, Math.min(60, pitch));
  const pitchOffsetPx = (clampedPitch / 60) * 34;

  // Map raw 1024x768 IR points to percentage coordinates
  const visibleIr = irPoints.filter((p) => p.visible);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* Tilt / Artificial Horizon */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tilt Horizon</h3>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {pitch.toFixed(1)}° / {roll.toFixed(1)}°
          </span>
        </div>

        <div className="flex items-center justify-center">
          <svg
            viewBox="0 0 180 180"
            className="h-40 w-40 overflow-visible"
            aria-label="Wii Remote artificial horizon showing pitch and roll"
          >
            <defs>
              <clipPath id="horizon-clip">
                <circle cx="90" cy="90" r="76" />
              </clipPath>
            </defs>

            <circle
              cx="90"
              cy="90"
              r="78"
              className="fill-slate-100 stroke-slate-300 dark:fill-slate-950 dark:stroke-slate-700"
              strokeWidth="1.5"
            />

            <g clipPath="url(#horizon-clip)">
              <g transform={`rotate(${-roll} 90 90) translate(0 ${pitchOffsetPx})`}>
                {/* Sky / upper hemisphere */}
                <rect x="-40" y="-60" width="260" height="150" className="fill-sky-100 dark:fill-sky-950/60" />
                {/* Ground / lower hemisphere */}
                <rect x="-40" y="90" width="260" height="150" className="fill-slate-200 dark:fill-slate-800/80" />
                {/* Horizon line */}
                <line
                  x1="-40"
                  y1="90"
                  x2="220"
                  y2="90"
                  stroke="#0284C7"
                  strokeWidth="2"
                />
                {/* Pitch ladder ticks */}
                {[-30, -15, 15, 30].map((deg) => {
                  const dy = -(deg / 60) * 34;
                  const halfW = Math.abs(deg) === 30 ? 22 : 12;
                  return (
                    <line
                      key={deg}
                      x1={90 - halfW}
                      y1={90 + dy}
                      x2={90 + halfW}
                      y2={90 + dy}
                      className="stroke-slate-500/70 dark:stroke-slate-400/70"
                      strokeWidth="1.2"
                    />
                  );
                })}
              </g>
            </g>

            {/* Fixed center reference wings */}
            <path
              d="M52 90 L78 90 L82 95 M128 90 L102 90 L98 95"
              fill="none"
              stroke="#0F172A"
              className="dark:stroke-white"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="90" cy="90" r="2.6" fill="#0096C7" />
          </svg>
        </div>

        <div className="mt-2 flex items-center justify-center gap-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          <span>X {accel.x >= 0 ? '+' : ''}{accel.x.toFixed(2)}g</span>
          <span aria-hidden="true">·</span>
          <span>Y {accel.y >= 0 ? '+' : ''}{accel.y.toFixed(2)}g</span>
          <span aria-hidden="true">·</span>
          <span>Z {accel.z >= 0 ? '+' : ''}{accel.z.toFixed(2)}g</span>
        </div>
      </div>

      {/* IR Optical Sensor Bar Tracker */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">IR Camera Sensor</h3>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {visibleIr.length}/4 pts
          </span>
        </div>

        <div
          onPointerMove={(e) => {
            if (!onPointerMoveIr) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
            onPointerMoveIr(Math.round(nx * 1023), Math.round(ny * 767));
          }}
          className="relative h-40 w-full cursor-crosshair overflow-hidden rounded-lg border border-slate-200 bg-slate-950 dark:border-slate-700"
        >
          {/* Subtle reticle grid */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-px w-full bg-slate-800/80" />
          </div>
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-full w-px bg-slate-800/80" />
          </div>

          {/* Tracked IR points */}
          {irPoints.map((pt, idx) => {
            if (!pt.visible) return null;
            const leftPct = ((1023 - pt.x) / 1023) * 100;
            const topPct = (pt.y / 767) * 100;
            const radius = Math.max(7, Math.min(18, 6 + pt.size * 1.4));
            return (
              <div
                key={idx}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${leftPct}%`, top: `${topPct}%` }}
              >
                <div
                  className="rounded-full border border-cyan-300 bg-cyan-400/35"
                  style={{ width: `${radius * 2}px`, height: `${radius * 2}px` }}
                />
                <span className="mt-0.5 block text-center font-mono text-[9px] text-cyan-200">
                  IR{idx + 1}
                </span>
              </div>
            );
          })}

          {visibleIr.length === 0 && (
            <div className="pointer-events-none flex h-full items-center justify-center text-xs text-slate-500">
              No IR LEDs in view (switch mode to 0x33)
            </div>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
          <span>1024 × 768 px</span>
          <span>
            {visibleIr[0] ? `P1: ${visibleIr[0].x}, ${visibleIr[0].y}` : 'Hover to simulate'}
          </span>
        </div>
      </div>
    </div>
  );
}
