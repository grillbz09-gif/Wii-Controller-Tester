import { Crosshair, RotateCcw, Vibrate } from 'lucide-react';
import type { AccelerometerCalibration, MotionPreset } from '../types/wiimote';

interface SimulatorControlsProps {
  isSimulation: boolean;
  pitch: number;
  roll: number;
  yaw: number;
  activePreset: MotionPreset;
  leds: boolean[];
  rumble: boolean;
  calibration: AccelerometerCalibration;
  onPitchChange: (deg: number) => void;
  onRollChange: (deg: number) => void;
  onYawChange: (deg: number) => void;
  onPresetChange: (preset: MotionPreset) => void;
  onToggleLed: (index: number) => void;
  onRumblePulse: () => void;
  onRumbleHold: (active: boolean) => void;
  onCalibrateZero: () => void;
  onResetCalibration: () => void;
}

const PRESETS: Array<{ id: MotionPreset; label: string }> = [
  { id: 'level', label: 'Level' },
  { id: 'pointing', label: 'Pointing' },
  { id: 'sideways', label: 'Sideways' },
  { id: 'bowling', label: 'Bowling' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'shake', label: 'Shake' },
  { id: 'freefall', label: 'Freefall' },
];

export function SimulatorControls({
  isSimulation,
  pitch,
  roll,
  yaw,
  activePreset,
  leds,
  rumble,
  calibration,
  onPitchChange,
  onRollChange,
  onYawChange,
  onPresetChange,
  onToggleLed,
  onRumblePulse,
  onRumbleHold,
  onCalibrateZero,
  onResetCalibration,
}: SimulatorControlsProps) {
  return (
    <section className="flex flex-col justify-between gap-5 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isSimulation ? 'Motion Simulator' : 'Hardware Controls'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSimulation
                ? 'Test tilt angles, gestures, LEDs, and rumble before pairing'
                : 'Send live output reports (0x11 LED/Rumble) to connected remote'}
            </p>
          </div>
          {isSimulation && (
            <button
              type="button"
              onClick={() => {
                onPresetChange('level');
                onPitchChange(0);
                onRollChange(0);
                onYawChange(0);
              }}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Zero</span>
            </button>
          )}
        </div>

        {/* Orientation Sliders (interactive in simulation, readout in hardware) */}
        <div className="space-y-3">
          {[
            { label: 'Pitch', val: pitch, min: -90, max: 90, set: onPitchChange },
            { label: 'Roll', val: roll, min: -90, max: 90, set: onRollChange },
            { label: 'Yaw', val: yaw, min: -180, max: 180, set: onYawChange },
          ].map((axis) => (
            <div key={axis.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">{axis.label}</span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {axis.val >= 0 ? '+' : ''}
                  {axis.val.toFixed(1)}°
                </span>
              </div>
              <input
                type="range"
                min={axis.min}
                max={axis.max}
                step={0.5}
                value={axis.val}
                disabled={!isSimulation}
                onChange={(e) => axis.set(parseFloat(e.target.value))}
                className="wiilab-slider w-full disabled:opacity-45"
              />
            </div>
          ))}
        </div>

        {/* Gesture Presets */}
        {isSimulation && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Gesture Presets</p>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPresetChange(p.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    activePreset === p.id
                      ? 'border-[#0096C7] bg-[#0096C7] text-white dark:border-cyan-400 dark:bg-cyan-500 dark:text-slate-950'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* LEDs, Rumble & Calibration */}
      <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Player LEDs</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              {[0, 1, 2, 3].map((idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onToggleLed(idx)}
                  aria-label={`Toggle Player LED ${idx + 1}`}
                  className={`flex h-7 w-7 items-center justify-center rounded-md border font-mono text-xs font-semibold transition-colors ${
                    leds[idx]
                      ? 'border-sky-500 bg-sky-500 text-white dark:border-cyan-400 dark:bg-cyan-400 dark:text-slate-950'
                      : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-end gap-1.5">
            <button
              type="button"
              onClick={onRumblePulse}
              onPointerDown={() => onRumbleHold(true)}
              onPointerUp={() => onRumbleHold(false)}
              onPointerLeave={() => rumble && onRumbleHold(false)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                rumble
                  ? 'border-amber-500 bg-amber-500 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Vibrate className="h-3.5 w-3.5" />
              <span>Rumble</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            Cal ({calibration.source}): Z={calibration.zero.z} · +1g={calibration.oneG.z}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCalibrateZero}
              className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Crosshair className="h-3 w-3" />
              <span>Calibrate</span>
            </button>
            <button
              type="button"
              onClick={onResetCalibration}
              className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Reset
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
