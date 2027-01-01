import { useState } from 'react';
import { Download, RefreshCw, Sliders, Trash2 } from 'lucide-react';
import type { PacketLogEntry, ReportMode } from '../types/wiimote';

interface ProtocolInspectorProps {
  packets: PacketLogEntry[];
  reportMode: ReportMode;
  onReportModeChange: (mode: ReportMode) => void;
  onRequestStatus: () => void;
  onReadCalibration: () => void;
  onClearPackets: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
}

const REPORT_MODES: Array<{ id: ReportMode; label: string; desc: string }> = [
  { id: '0x30', label: '0x30', desc: 'Core Buttons' },
  { id: '0x31', label: '0x31', desc: 'Buttons + Accel' },
  { id: '0x33', label: '0x33', desc: 'Buttons + Accel + IR (12B)' },
  { id: '0x35', label: '0x35', desc: 'Buttons + Accel + Ext (16B)' },
];

export function ProtocolInspector({
  packets,
  reportMode,
  onReportModeChange,
  onRequestStatus,
  onReadCalibration,
  onClearPackets,
  onExportCsv,
  onExportJson,
}: ProtocolInspectorProps) {
  const [layerFilter, setLayerFilter] = useState<'ALL' | 'HID' | 'HCI' | 'L2CAP' | 'SIM'>('ALL');
  const [dirFilter, setDirFilter] = useState<'ALL' | 'IN' | 'OUT' | 'SYS'>('ALL');

  const filtered = packets.filter((p) => {
    if (layerFilter !== 'ALL' && p.layer !== layerFilter) return false;
    if (dirFilter !== 'ALL' && p.direction !== dirFilter) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Control & Export Strip */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Sliders className="h-3.5 w-3.5" />
            <span>Reporting Mode</span>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {REPORT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.desc}
                onClick={() => onReportModeChange(m.id)}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium whitespace-nowrap transition-colors ${
                  reportMode === m.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-cyan-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRequestStatus}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Status (0x15)</span>
          </button>
          <button
            type="button"
            onClick={onReadCalibration}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Read Cal (0x17)
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>JSON</span>
          </button>
        </div>
      </section>

      {/* Packet Log Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Packet Stream
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {filtered.length} entries
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
              {(['ALL', 'HID', 'HCI', 'L2CAP', 'SIM'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLayerFilter(l)}
                  className={`rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                    layerFilter === l
                      ? 'bg-white text-slate-900 dark:bg-slate-950 dark:text-cyan-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-0.5 rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
              {(['ALL', 'IN', 'OUT', 'SYS'] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirFilter(d)}
                  className={`rounded px-2 py-1 font-mono text-[11px] font-medium transition-colors ${
                    dirFilter === d
                      ? 'bg-white text-slate-900 dark:bg-slate-950 dark:text-cyan-400'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClearPackets}
              className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Trash2 className="h-3 w-3" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        <div className="wiilab-scroll max-h-[420px] overflow-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[11px] text-slate-500 dark:bg-slate-800/90 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2 font-medium">Time</th>
                <th className="px-3 py-2 font-medium">Dir</th>
                <th className="px-3 py-2 font-medium">Layer</th>
                <th className="px-3 py-2 font-medium">ID</th>
                <th className="px-3 py-2 font-medium">Description</th>
                <th className="px-4 py-2 font-medium">Hex Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center font-sans text-xs text-slate-500">
                    No packets match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((pkt) => (
                  <tr key={pkt.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-4 py-1.5 text-slate-400">
                      {new Date(pkt.timestamp).toISOString().slice(11, 23)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-semibold">
                      <span
                        className={
                          pkt.direction === 'IN'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : pkt.direction === 'OUT'
                            ? 'text-sky-600 dark:text-cyan-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }
                      >
                        {pkt.direction}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-slate-500 dark:text-slate-400">
                      {pkt.layer}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-slate-900 dark:text-slate-100">
                      {pkt.reportId}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-sans text-slate-700 dark:text-slate-300">
                      {pkt.summary}
                    </td>
                    <td className="whitespace-nowrap px-4 py-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {pkt.hex}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
