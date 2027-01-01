import { useState } from 'react';
import {
  Bluetooth,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Radio,
  RefreshCw,
  Unplug,
  Usb,
  AlertCircle,
} from 'lucide-react';
import { isWebHidSupported } from '../lib/webHidTransport';
import { isWebUsbSupported } from '../lib/webUsbHciTransport';
import {
  GITHUB_PAGES_SETTINGS_URL,
  GITHUB_REPO_URL,
  getPermissionsPolicyStatus,
  getStandaloneUrl,
  isPermissionsPolicyError,
  isRunningOnGithubPages,
} from '../lib/permissions';
import type {
  ConnectionState,
  HciDiscoveredDevice,
  TransportMode,
  WiiDeviceInfo,
} from '../types/wiimote';

interface ConnectionHubProps {
  mode: TransportMode;
  connectionState: ConnectionState;
  errorMessage: string | null;
  deviceInfo: WiiDeviceInfo | null;
  discoveredDevices: HciDiscoveredDevice[];
  isScanning: boolean;
  onConnectWebHid: (unfiltered?: boolean) => void;
  onOpenWebUsb: (unfiltered?: boolean) => void;
  onScanHci: () => void;
  onConnectHciDevice: (bdAddr: string) => void;
  onDisconnect: () => void;
  onSwitchSimulation: () => void;
}

export function ConnectionHub({
  mode,
  connectionState,
  errorMessage,
  deviceInfo,
  discoveredDevices,
  isScanning,
  onConnectWebHid,
  onOpenWebUsb,
  onScanHci,
  onConnectHciDevice,
  onDisconnect,
  onSwitchSimulation,
}: ConnectionHubProps) {
  const [copied, setCopied] = useState(false);
  const hidSupported = isWebHidSupported();
  const usbSupported = isWebUsbSupported();
  const policy = getPermissionsPolicyStatus();
  const standaloneUrl = getStandaloneUrl();
  const policyBlocked = !policy.hidAllowed || !policy.usbAllowed || isPermissionsPolicyError(errorMessage);
  const showFullPageNotice = !isRunningOnGithubPages() && (policy.inIframe || policyBlocked);

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(standaloneUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="space-y-6">
      {/* Standalone Full-Page Escape Banner (fixes iframe Permissions Policy block for WebHID & WebUSB) */}
      {showFullPageNotice && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-5 dark:border-amber-900/60 dark:bg-amber-950/35">
          <div className="max-w-2xl space-y-1">
            <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-200">
              {policyBlocked
                ? 'Bluetooth & USB blocked by preview frame Permissions Policy'
                : 'Open full page for native Bluetooth & USB access'}
            </h2>
            <p className="text-xs leading-relaxed text-amber-900/85 dark:text-amber-200/80">
              This preview runs inside a restricted iframe that blocks <code className="font-mono">hid</code> and <code className="font-mono">usb</code>. Click <strong>Open Full Page</strong> to launch the standalone site at{' '}
              <code className="font-mono text-[11px]">grillbz09-gif.github.io/Wii-Controller-Tester</code> (completely separate from this workspace). If it shows 404, push your changes and set{' '}
              <a
                href={GITHUB_PAGES_SETTINGS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100"
              >
                GitHub Pages source
              </a>{' '}
              to <strong>GitHub Actions</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap dark:bg-amber-400 dark:text-slate-950 dark:hover:bg-amber-300"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Full Page</span>
            </a>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-medium text-amber-950 transition-colors hover:bg-amber-100/60 whitespace-nowrap dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-slate-800"
            >
              <span>GitHub</span>
            </a>
            <button
              type="button"
              onClick={handleCopyUrl}
              className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-medium text-amber-950 transition-colors hover:bg-amber-100/60 whitespace-nowrap dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-slate-800"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy URL'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Active Session Banner */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Transport · {mode === 'simulation' ? 'Virtual Simulator' : mode === 'webhid' ? 'WebHID Bluetooth' : 'WebUSB HCI Passthrough (Zadig)'}
          </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
            {deviceInfo?.name ?? 'Virtual Wii Remote (Simulation)'}
          </h2>
          <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
            {deviceInfo?.model ?? 'RVL-CNT-01'}
            {deviceInfo?.bdAddr ? ` · ${deviceInfo.bdAddr}` : ''}
            {deviceInfo?.dongleName ? ` · Adapter: ${deviceInfo.dongleName}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {mode !== 'simulation' ? (
            <button
              type="button"
              onClick={onDisconnect}
              className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <Unplug className="h-3.5 w-3.5" />
              <span>Disconnect Hardware</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSwitchSimulation}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Simulation Active</span>
            </button>
          )}
        </div>
      </section>

      {errorMessage && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Connection Error</p>
              <p className="mt-0.5 text-xs leading-relaxed opacity-90">{errorMessage}</p>
            </div>
          </div>
          {isPermissionsPolicyError(errorMessage) && (
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-800 whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Full Page</span>
            </a>
          )}
        </div>
      )}

      {/* Two Native Bluetooth Driver Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Path 1: Standard OS Bluetooth (WebHID) */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-[#0096C7] dark:bg-cyan-950/60 dark:text-cyan-400">
                  <Bluetooth className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Standard Bluetooth (WebHID)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Default Windows, macOS &amp; Linux Bluetooth stack
                  </p>
                </div>
              </div>
              <span className={`text-xs font-medium ${hidSupported ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {hidSupported ? 'Supported' : 'Chromium req.'}
              </span>
            </div>

            <ol className="mt-5 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-slate-400">1.</span>
                <span>Press and hold <strong>1 + 2</strong> (or press the red <strong>SYNC</strong> button inside the battery cover) until the 4 LEDs blink.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-slate-400">2.</span>
                <span>Pair <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] dark:bg-slate-800">Nintendo RVL-CNT-01</code> in your OS Bluetooth settings. If asked for a PIN, leave it blank and click Next/Connect.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-slate-400">3.</span>
                <span>Click Connect below and select your Wii Remote (<code className="font-mono text-[11px]">057E:0306</code> or MotionPlus <code className="font-mono text-[11px]">057E:0330</code>).</span>
              </li>
            </ol>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={!hidSupported || connectionState === 'connecting'}
              onClick={() => onConnectWebHid(false)}
              className="flex items-center gap-2 rounded-lg bg-[#0096C7] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#007BA7] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
            >
              <Bluetooth className="h-3.5 w-3.5" />
              <span>Connect via WebHID</span>
            </button>
            <button
              type="button"
              disabled={!hidSupported}
              onClick={() => onConnectWebHid(true)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Show All HID Devices
            </button>
          </div>
        </section>

        {/* Path 2: Zadig / WinUSB Bluetooth Passthrough (WebUSB HCI + L2CAP) */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Usb className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Zadig / WinUSB Passthrough
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Direct WebUSB HCI + L2CAP driver (no OS stack needed)
                  </p>
                </div>
              </div>
              <span className={`text-xs font-medium ${usbSupported ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {usbSupported ? 'Supported' : 'Chromium req.'}
              </span>
            </div>

            <ol className="mt-5 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-slate-400">1.</span>
                <span>In <strong>Zadig</strong>, select your USB Bluetooth dongle and replace its driver with <strong>WinUSB</strong> (not libusbK) so Chrome can claim the radio.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-slate-400">2.</span>
                <span>Close Dolphin or any other app currently using the adapter, then click <strong>Open BT Dongle</strong> below.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="font-mono font-semibold text-slate-400">3.</span>
                <span>Press <strong>1 + 2</strong> or red <strong>SYNC</strong> on the Wii Remote. WiiLab automatically sends the HCI Reset, GIAC Inquiry, PIN reply, and opens L2CAP PSM <code className="font-mono text-[11px]">0x11</code> &amp; <code className="font-mono text-[11px]">0x13</code>.</span>
              </li>
            </ol>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={!usbSupported}
              onClick={() => onOpenWebUsb(false)}
              className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
            >
              <Usb className="h-3.5 w-3.5" />
              <span>Open BT Dongle (WebUSB)</span>
            </button>
            <button
              type="button"
              disabled={!usbSupported}
              onClick={() => onOpenWebUsb(true)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Any USB Device
            </button>
          </div>
        </section>
      </div>

      {/* HCI Discovered Devices List (when WebUSB dongle is open) */}
      {mode === 'webusb-hci' && (
        <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Radio className="h-4 w-4 text-[#0096C7] dark:text-cyan-400" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Nearby Bluetooth Devices (HCI Inquiry)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isScanning ? 'Scanning via GIAC 0x9E8B33…' : `${discoveredDevices.length} device(s) discovered`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onScanHci}
              disabled={isScanning}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Scanning…' : 'Rescan'}</span>
            </button>
          </div>

          {discoveredDevices.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {isScanning
                ? 'Listening for Inquiry responses… Hold 1 + 2 or press SYNC on your Wii Remote.'
                : 'No devices found yet. Press SYNC on the Wii Remote and click Rescan.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {discoveredDevices.map((dev) => (
                <div key={dev.bdAddr} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {dev.name}
                      </span>
                      {dev.isNintendo && (
                        <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Nintendo Match
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {dev.bdAddr} · RSSI {dev.rssi} dBm · CoD {dev.classOfDevice}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onConnectHciDevice(dev.bdAddr)}
                    className="rounded-lg bg-[#0096C7] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#007BA7] dark:bg-cyan-500 dark:text-slate-950"
                  >
                    Connect L2CAP
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
