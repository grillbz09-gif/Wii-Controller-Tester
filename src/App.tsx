import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Moon, Sun, Volume2, VolumeX } from 'lucide-react';
import { WiimoteViewport3D } from './components/WiimoteViewport3D';
import { AccelChart } from './components/AccelChart';
import { AttitudeAndIrPanel } from './components/AttitudeAndIrPanel';
import { ButtonMatrix } from './components/ButtonMatrix';
import { ConnectionHub } from './components/ConnectionHub';
import { ProtocolInspector } from './components/ProtocolInspector';
import { SimulatorControls } from './components/SimulatorControls';
import {
  accelToEulerDeg,
  diffButtons,
  encodeReport31,
  formatHex,
  gToRaw,
  rawToG,
} from './lib/wiiProtocol';
import { WebHidWiiTransport } from './lib/webHidTransport';
import { WebUsbHciWiiTransport } from './lib/webUsbHciTransport';
import { audioFeedback } from './lib/audioFeedback';
import {
  getPermissionsPolicyStatus,
  getStandaloneUrl,
  isPermissionsPolicyError,
} from './lib/permissions';
import {
  DEFAULT_CALIBRATION,
  EMPTY_BUTTONS,
  type AccelerometerCalibration,
  type ButtonKey,
  type ConnectionState,
  type HciDiscoveredDevice,
  type IrPoint,
  type MotionPreset,
  type PacketLogEntry,
  type ReportMode,
  type ShellFinish,
  type TelemetrySample,
  type TransportMode,
  type Vec3,
  type WiiButtons,
  type WiiDeviceInfo,
} from './types/wiimote';

type NavTab = 'overview' | 'sensors' | 'connection' | 'protocol';

const EMPTY_COUNTS: Record<ButtonKey, number> = {
  a: 0,
  b: 0,
  up: 0,
  down: 0,
  left: 0,
  right: 0,
  minus: 0,
  home: 0,
  plus: 0,
  one: 0,
  two: 0,
};

const KEY_TO_BUTTON: Record<string, ButtonKey> = {
  Space: 'a',
  Enter: 'a',
  ShiftLeft: 'b',
  ShiftRight: 'b',
  KeyB: 'b',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Minus: 'minus',
  Equal: 'plus',
  KeyH: 'home',
  Digit1: 'one',
  Digit2: 'two',
};

function computeGravityFromEuler(pitchDeg: number, rollDeg: number): Vec3 {
  const p = (pitchDeg * Math.PI) / 180;
  const r = (rollDeg * Math.PI) / 180;
  return {
    x: -Math.sin(r) * Math.cos(p),
    y: Math.sin(p),
    z: Math.cos(r) * Math.cos(p),
  };
}

export default function App() {
  // Preferences persisted in localStorage
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wiilab-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [finish, setFinish] = useState<ShellFinish>(() => {
    try {
      const saved = localStorage.getItem('wiilab-finish') as ShellFinish | null;
      if (saved && ['white', 'black', 'luigi-green', 'mario-red'].includes(saved)) return saved;
    } catch {
      // ignore
    }
    return 'white';
  });
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    try {
      return localStorage.getItem('wiilab-sound') !== 'off';
    } catch {
      return true;
    }
  });

  const [tab, setTab] = useState<NavTab>('overview');
  const [mode, setMode] = useState<TransportMode>('simulation');
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deviceInfo, setDeviceInfo] = useState<WiiDeviceInfo | null>(null);
  const [discoveredDevices, setDiscoveredDevices] = useState<HciDiscoveredDevice[]>([]);
  const [isScanning, setIsScanning] = useState(false);

  // Sensor & controller state
  const [buttons, setButtons] = useState<WiiButtons>({ ...EMPTY_BUTTONS });
  const [pressCounts, setPressCounts] = useState<Record<ButtonKey, number>>({ ...EMPTY_COUNTS });
  const [accel, setAccel] = useState<Vec3>({ x: 0, y: 0, z: 1 });
  const [rawAccel, setRawAccel] = useState<Vec3>({ x: 512, y: 512, z: 616 });
  const [peakG, setPeakG] = useState<number>(1.0);
  const [pitch, setPitch] = useState(0);
  const [roll, setRoll] = useState(0);
  const [yaw, setYaw] = useState(0);
  const [leds, setLeds] = useState<boolean[]>([true, false, false, false]);
  const [rumble, setRumble] = useState(false);
  const [batteryPercent, setBatteryPercent] = useState<number>(84);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [reportMode, setReportMode] = useState<ReportMode>('0x31');
  const [calibration, setCalibration] = useState<AccelerometerCalibration>(DEFAULT_CALIBRATION);
  const [irPoints, setIrPoints] = useState<IrPoint[]>([
    { x: 420, y: 384, size: 4, visible: true },
    { x: 604, y: 384, size: 4, visible: true },
  ]);
  const [showVector, setShowVector] = useState(true);
  const [packets, setPackets] = useState<PacketLogEntry[]>([]);
  const [activePreset, setActivePreset] = useState<MotionPreset>('level');

  // High-frequency refs so chart rendering & drivers avoid stale closures
  const samplesRef = useRef<TelemetrySample[]>([]);
  const buttonsRef = useRef<WiiButtons>({ ...EMPTY_BUTTONS });
  const calibrationRef = useRef<AccelerometerCalibration>(DEFAULT_CALIBRATION);
  const modeRef = useRef<TransportMode>('simulation');
  const presetRef = useRef<MotionPreset>('level');
  const manualEulerRef = useRef({ pitch: 0, roll: 0, yaw: 0 });
  const packetSeqRef = useRef(1);
  const packetCountRef = useRef(0);
  const hidRateRef = useRef(0);
  const [reportRateHz, setReportRateHz] = useState<number>(60);
  const hidTransportRef = useRef<WebHidWiiTransport | null>(null);
  const usbTransportRef = useRef<WebUsbHciWiiTransport | null>(null);
  const rumbleTimerRef = useRef<number | null>(null);

  buttonsRef.current = buttons;
  calibrationRef.current = calibration;
  modeRef.current = mode;
  presetRef.current = activePreset;

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('wiilab-theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  useEffect(() => {
    try {
      localStorage.setItem('wiilab-finish', finish);
    } catch {
      // ignore
    }
  }, [finish]);

  useEffect(() => {
    audioFeedback.enabled = soundOn;
    try {
      localStorage.setItem('wiilab-sound', soundOn ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundOn]);

  const pushPacket = useCallback(
    (
      direction: 'IN' | 'OUT' | 'SYS',
      layer: 'HID' | 'HCI' | 'L2CAP' | 'SIM',
      reportId: string,
      summary: string,
      hex: string
    ) => {
      const entry: PacketLogEntry = {
        id: packetSeqRef.current++,
        timestamp: Date.now(),
        direction,
        layer,
        reportId,
        summary,
        hex,
      };
      setPackets((prev) => {
        const next = [entry, ...prev];
        return next.length > 180 ? next.slice(0, 180) : next;
      });
    },
    []
  );

  const ingestSample = useCallback((nextAccel: Vec3, nextRaw: Vec3, nextPitch: number, nextRoll: number) => {
    const mag = Math.sqrt(nextAccel.x ** 2 + nextAccel.y ** 2 + nextAccel.z ** 2);
    const sample: TelemetrySample = {
      timestamp: Date.now(),
      ax: nextAccel.x,
      ay: nextAccel.y,
      az: nextAccel.z,
      magnitude: mag,
      rawX: nextRaw.x,
      rawY: nextRaw.y,
      rawZ: nextRaw.z,
      pitch: nextPitch,
      roll: nextRoll,
    };
    const arr = samplesRef.current;
    arr.push(sample);
    if (arr.length > 240) arr.shift();
    hidRateRef.current += 1;
    packetCountRef.current += 1;

    setAccel(nextAccel);
    setRawAccel(nextRaw);
    setPitch(nextPitch);
    setRoll(nextRoll);
    setPeakG((prev) => (mag > prev ? mag : prev * 0.999 + mag * 0.001));
  }, []);

  const applyButtons = useCallback((next: WiiButtons) => {
    const prev = buttonsRef.current;
    const changes = diffButtons(prev, next);
    if (changes.length > 0) {
      setButtons(next);
      setPressCounts((counts) => {
        const updated = { ...counts };
        for (const ch of changes) {
          if (ch.action === 'press') {
            updated[ch.key] += 1;
            audioFeedback.playClick(ch.key === 'a' ? 760 : ch.key === 'b' ? 540 : 620);
          }
        }
        return updated;
      });
    }
  }, []);

  // Build shared transport callbacks for WebHID & WebUSB HCI
  const makeCallbacks = useCallback(
    () => ({
      onDeviceInfo: (info: WiiDeviceInfo) => {
        setDeviceInfo(info);
        if (info.vendorId === 0x057e) {
          setConnectionState('connected');
          audioFeedback.playConnect();
        }
      },
      onInputState: (state: { buttons: WiiButtons; rawAccel?: Vec3; irPoints?: IrPoint[] }) => {
        applyButtons(state.buttons);
        if (state.rawAccel) {
          const g = rawToG(state.rawAccel, calibrationRef.current);
          const euler = accelToEulerDeg(g);
          ingestSample(g, state.rawAccel, euler.pitch, euler.roll);
        }
        if (state.irPoints) {
          setIrPoints(state.irPoints);
        }
      },
      onStatus: (status: {
        batteryPercent: number;
        leds: boolean[];
        extensionConnected: boolean;
      }) => {
        setBatteryPercent(status.batteryPercent);
        setLeds(status.leds);
        setExtensionConnected(status.extensionConnected);
      },
      onCalibration: (cal: AccelerometerCalibration) => {
        setCalibration(cal);
      },
      onPacket: pushPacket,
      onDisconnect: (reason: string) => {
        setMode('simulation');
        setConnectionState('disconnected');
        setDeviceInfo(null);
        setIsScanning(false);
        setDiscoveredDevices([]);
        pushPacket('SYS', 'HID', 'DISC', reason, '');
        audioFeedback.playDisconnect();
      },
    }),
    [applyButtons, ingestSample, pushPacket]
  );

  // Measure real packet rate every 500ms
  useEffect(() => {
    const id = window.setInterval(() => {
      setReportRateHz(hidRateRef.current * 2);
      hidRateRef.current = 0;
    }, 500);
    return () => clearInterval(id);
  }, []);

  // Simulation sensor loop (~33 Hz for smooth UI & crisp oscilloscope without burning CPU)
  useEffect(() => {
    let simFrame = 0;
    let tickCounter = 0;
    const startTime = performance.now();

    const interval = window.setInterval(() => {
      if (modeRef.current !== 'simulation') return;
      simFrame += 1;
      const t = (performance.now() - startTime) / 1000;
      const preset = presetRef.current;

      let p = manualEulerRef.current.pitch;
      let r = manualEulerRef.current.roll;
      let y = manualEulerRef.current.yaw;
      let extraAx = 0;
      let extraAy = 0;
      let extraAz = 0;
      let zeroGravity = false;

      if (preset === 'pointing') {
        p = 14 + Math.sin(t * 1.4) * 3;
        r = Math.sin(t * 0.9) * 4;
        y = Math.sin(t * 0.7) * 14;
        setYaw(y);
      } else if (preset === 'sideways') {
        p = Math.sin(t * 1.1) * 5;
        r = -88 + Math.sin(t * 1.8) * 4;
      } else if (preset === 'bowling') {
        const phase = Math.sin(t * 2.8);
        p = phase * 58;
        r = Math.cos(t * 1.4) * 8;
        extraAy = Math.cos(t * 2.8) * 1.25;
        extraAz = Math.abs(Math.sin(t * 2.8)) * 0.45;
      } else if (preset === 'tennis') {
        const swing = Math.sin(t * 4.2);
        p = 20 + swing * 42;
        r = Math.sin(t * 4.2) * 55;
        extraAx = Math.cos(t * 4.2) * 1.6;
        extraAy = swing * 0.8;
      } else if (preset === 'shake') {
        p = Math.sin(t * 14) * 16;
        r = Math.cos(t * 17) * 18;
        extraAx = Math.sin(t * 21) * 1.55;
        extraAy = Math.cos(t * 19) * 1.35;
        extraAz = Math.sin(t * 24) * 1.45;
      } else if (preset === 'freefall') {
        zeroGravity = true;
        p = Math.sin(t * 2.4) * 18;
        r = Math.cos(t * 2.1) * 20;
      }

      const baseG = zeroGravity ? { x: 0, y: 0, z: 0 } : computeGravityFromEuler(p, r);
      // Tiny ADXL330 MEMS noise (~±0.012g)
      const noise = () => (Math.random() - 0.5) * 0.022;
      const nextG: Vec3 = {
        x: Math.max(-3, Math.min(3, baseG.x + extraAx + noise())),
        y: Math.max(-3, Math.min(3, baseG.y + extraAy + noise())),
        z: Math.max(-3, Math.min(3, baseG.z + extraAz + noise())),
      };

      const nextRaw = gToRaw(nextG, calibrationRef.current);
      ingestSample(nextG, nextRaw, p, r);

      // Update simulated IR sensor bar points subtly when pointing
      if (preset === 'pointing' || preset === 'level') {
        const cx = 512 - y * 8 + Math.sin(t * 1.1) * 12;
        const cy = 384 - p * 5 + Math.cos(t * 0.9) * 8;
        setIrPoints([
          { x: Math.max(20, Math.min(1000, Math.round(cx - 88))), y: Math.max(20, Math.min(740, Math.round(cy))), size: 4, visible: true },
          { x: Math.max(20, Math.min(1000, Math.round(cx + 88))), y: Math.max(20, Math.min(740, Math.round(cy))), size: 4, visible: true },
        ]);
      }

      // Periodically log a live 0x31 wire frame into Packet Stream (~2 Hz in sim to stay readable)
      tickCounter += 1;
      if (tickCounter % 15 === 0) {
        const reportBytes = encodeReport31(buttonsRef.current, nextRaw);
        pushPacket(
          'IN',
          'SIM',
          '0x31',
          'Buttons + Accel',
          formatHex(reportBytes)
        );
      }
    }, 30);

    return () => {
      window.clearInterval(interval);
      void simFrame;
    };
  }, [ingestSample, pushPacket]);

  // Keyboard mapping for fast testing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (modeRef.current !== 'simulation') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const btn = KEY_TO_BUTTON[e.code];
      if (!btn || e.repeat) return;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      applyButtons({ ...buttonsRef.current, [btn]: true });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (modeRef.current !== 'simulation') return;
      const btn = KEY_TO_BUTTON[e.code];
      if (!btn) return;
      applyButtons({ ...buttonsRef.current, [btn]: false });
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [applyButtons]);

  // Connection handlers
  const handleConnectWebHid = async (unfiltered = false) => {
    setErrorMessage(null);
    setConnectionState('connecting');
    try {
      if (usbTransportRef.current) {
        await usbTransportRef.current.disconnect();
        usbTransportRef.current = null;
      }
      const transport = new WebHidWiiTransport(makeCallbacks());
      const ok = await transport.connect(unfiltered);
      if (ok) {
        hidTransportRef.current = transport;
        setMode('webhid');
        setConnectionState('connected');
        setTab('overview');
      } else {
        setConnectionState('disconnected');
      }
    } catch (err) {
      setConnectionState('error');
      const rawMsg = err instanceof Error ? err.message : String(err);
      setErrorMessage(
        isPermissionsPolicyError(err)
          ? 'WebHID is disallowed by this embedded preview frame’s Permissions Policy. Click "Open Full Page" to launch WiiLab in its own browser tab where Bluetooth HID is allowed.'
          : rawMsg
      );
    }
  };

  const handleOpenWebUsb = async (unfiltered = false) => {
    setErrorMessage(null);
    setConnectionState('initializing');
    try {
      if (hidTransportRef.current) {
        await hidTransportRef.current.disconnect();
        hidTransportRef.current = null;
      }
      const transport = new WebUsbHciWiiTransport({
        ...makeCallbacks(),
        onDiscoveredDevices: (devs) => setDiscoveredDevices(devs),
        onScanState: (scanning) => setIsScanning(scanning),
      });
      const ok = await transport.openDongle(unfiltered);
      if (ok) {
        usbTransportRef.current = transport;
        setMode('webusb-hci');
        setConnectionState('scanning');
        setTab('connection');
      } else {
        setConnectionState('disconnected');
      }
    } catch (err) {
      setConnectionState('error');
      const rawMsg = err instanceof Error ? err.message : String(err);
      setErrorMessage(
        isPermissionsPolicyError(err)
          ? 'WebUSB is disallowed by this embedded preview frame’s Permissions Policy. Click "Open Full Page" to launch WiiLab in its own browser tab where Zadig/WinUSB access is allowed.'
          : rawMsg
      );
    }
  };

  const handleConnectHciDevice = async (bdAddr: string) => {
    if (!usbTransportRef.current) return;
    setErrorMessage(null);
    setConnectionState('connecting');
    try {
      await usbTransportRef.current.connectToBdAddr(bdAddr);
    } catch (err) {
      setConnectionState('error');
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDisconnect = async () => {
    if (hidTransportRef.current) {
      await hidTransportRef.current.disconnect();
      hidTransportRef.current = null;
    }
    if (usbTransportRef.current) {
      await usbTransportRef.current.disconnect();
      usbTransportRef.current = null;
    }
    setMode('simulation');
    setConnectionState('disconnected');
    setDeviceInfo(null);
    setDiscoveredDevices([]);
  };

  const handleToggleLed = async (index: number) => {
    const next = [...leds];
    next[index] = !next[index];
    setLeds(next);
    audioFeedback.playClick(next[index] ? 820 : 480);
    if (mode === 'webhid' && hidTransportRef.current) {
      await hidTransportRef.current.setLeds(next).catch(() => {});
    } else if (mode === 'webusb-hci' && usbTransportRef.current) {
      await usbTransportRef.current.setLeds(next).catch(() => {});
    } else {
      pushPacket('OUT', 'SIM', '0x11', `Set LEDs [${next.map((v, i) => (v ? i + 1 : '-')).join('')}]`, ((next[0] ? 0x10 : 0) | (next[1] ? 0x20 : 0) | (next[2] ? 0x40 : 0) | (next[3] ? 0x80 : 0)).toString(16).toUpperCase().padStart(2, '0'));
    }
  };

  const handleRumbleState = async (active: boolean) => {
    setRumble(active);
    if (active) audioFeedback.playRumblePulse();
    if (mode === 'webhid' && hidTransportRef.current) {
      await hidTransportRef.current.setRumble(active).catch(() => {});
    } else if (mode === 'webusb-hci' && usbTransportRef.current) {
      await usbTransportRef.current.setRumble(active).catch(() => {});
    }
  };

  const handleRumblePulse = () => {
    handleRumbleState(true);
    if (rumbleTimerRef.current) window.clearTimeout(rumbleTimerRef.current);
    rumbleTimerRef.current = window.setTimeout(() => {
      handleRumbleState(false);
    }, 220);
  };

  const handleReportModeChange = async (nextMode: ReportMode) => {
    setReportMode(nextMode);
    if (mode === 'webhid' && hidTransportRef.current) {
      await hidTransportRef.current.setReportMode(nextMode).catch(() => {});
    } else if (mode === 'webusb-hci' && usbTransportRef.current) {
      await usbTransportRef.current.setReportMode(nextMode).catch(() => {});
    } else {
      pushPacket('OUT', 'SIM', '0x12', `Reporting mode set to ${nextMode}`, `04 ${nextMode.slice(2)}`);
    }
  };

  const handleCalibrateZero = () => {
    // Set current orientation raw values as 0G baseline on X/Y and +1G offset on Z
    const scaleX = calibration.oneG.x - calibration.zero.x;
    const scaleY = calibration.oneG.y - calibration.zero.y;
    const scaleZ = calibration.oneG.z - calibration.zero.z;
    const nextCal: AccelerometerCalibration = {
      zero: { x: rawAccel.x, y: rawAccel.y, z: Math.round(rawAccel.z - scaleZ) },
      oneG: { x: rawAccel.x + scaleX, y: rawAccel.y + scaleY, z: rawAccel.z },
      source: 'calibrated',
    };
    setCalibration(nextCal);
    audioFeedback.playClick(920);
    pushPacket('SYS', mode === 'simulation' ? 'SIM' : 'HID', 'CAL', 'Zero-G orientation calibrated', `Z0=${nextCal.zero.z} Z1=${nextCal.oneG.z}`);
  };

  const handleExportCsv = () => {
    const rows = samplesRef.current;
    const header = 'timestamp,ax_g,ay_g,az_g,magnitude_g,raw_x,raw_y,raw_z,pitch_deg,roll_deg';
    const body = rows.map(
      (s) =>
        `${new Date(s.timestamp).toISOString()},${s.ax.toFixed(4)},${s.ay.toFixed(4)},${s.az.toFixed(4)},${s.magnitude.toFixed(4)},${s.rawX},${s.rawY},${s.rawZ},${s.pitch.toFixed(2)},${s.roll.toFixed(2)}`
    );
    const blob = new Blob([[header, ...body].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wiilab-telemetry-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      transport: mode,
      device: deviceInfo,
      calibration,
      pressCounts,
      samples: samplesRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wiilab-snapshot-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const accelMag = Math.sqrt(accel.x ** 2 + accel.y ** 2 + accel.z ** 2);

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900 transition-colors dark:bg-[#0A0F1A] dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-[#0F172A]/95">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setTab('overview')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-white"
          >
            WiiLab
          </button>

          {/* Zone 2: 4 concise single-line navigation links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'sensors', label: 'Sensors' },
                { id: 'connection', label: 'Connection' },
                { id: 'protocol', label: 'Protocol' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative py-4 text-sm transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
                {tab === item.id && (
                  <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-[#0096C7] dark:bg-cyan-400" />
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={() => (mode === 'simulation' ? setTab('connection') : handleDisconnect())}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              mode === 'simulation'
                ? 'bg-[#0096C7] text-white hover:bg-[#007BA7] dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400'
                : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white'
            }`}
          >
            {mode === 'simulation' ? 'Connect Device' : 'Disconnect'}
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-[1400px] space-y-5 px-4 py-5 sm:px-6">
        {/* Quiet Context & Preference Strip (unboxed metadata + functional theme/sound buttons) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-800 dark:text-slate-200">
              {mode === 'simulation'
                ? 'Virtual Wii Remote'
                : mode === 'webhid'
                ? deviceInfo?.name || 'Wii Remote (WebHID)'
                : deviceInfo?.name || 'WinUSB BT Adapter (WebUSB HCI)'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {mode === 'simulation' ? 'Simulation' : connectionState === 'connected' ? 'Connected' : connectionState === 'scanning' ? 'Scanning' : 'Connecting'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{reportRateHz} Hz</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Battery {batteryPercent}%</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Mode {reportMode}</span>
            {extensionConnected && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#0096C7] dark:text-cyan-400">Extension Detected</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {getPermissionsPolicyStatus().inIframe && (
              <a
                href={getStandaloneUrl()}
                target="_blank"
                rel="noopener noreferrer"
                title="Open WiiLab in a standalone tab to enable WebHID & WebUSB Bluetooth access"
                className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#0096C7] dark:text-cyan-400" />
                <span>Open Full Page</span>
              </a>
            )}
            {!getPermissionsPolicyStatus().inIframe && (
              <a
                href={getStandaloneUrl()}
                target="_blank"
                rel="noopener noreferrer"
                title="Open a new full-page window"
                className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium whitespace-nowrap text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Full Page</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              title={soundOn ? 'Mute tactile audio' : 'Enable tactile audio'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              title={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <div className="space-y-5">
            {/* Full-width compact 4-column telemetry readout strip */}
            <section className="grid grid-cols-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {[
                { label: 'Accel X (Roll)', value: `${accel.x >= 0 ? '+' : ''}${accel.x.toFixed(2)}`, unit: 'g', sub: `Raw ${rawAccel.x}`, color: 'text-rose-600 dark:text-rose-400' },
                { label: 'Accel Y (Pitch)', value: `${accel.y >= 0 ? '+' : ''}${accel.y.toFixed(2)}`, unit: 'g', sub: `Raw ${rawAccel.y}`, color: 'text-emerald-600 dark:text-emerald-400' },
                { label: 'Accel Z (Vertical)', value: `${accel.z >= 0 ? '+' : ''}${accel.z.toFixed(2)}`, unit: 'g', sub: `Raw ${rawAccel.z}`, color: 'text-sky-600 dark:text-cyan-400' },
                { label: 'Total Vector |G|', value: accelMag.toFixed(2), unit: 'g', sub: `Peak ${peakG.toFixed(2)} g`, color: 'text-slate-900 dark:text-white' },
              ].map((m) => (
                <div key={m.label} className="px-4 py-3.5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{m.label}</p>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className={`font-mono text-2xl font-semibold tabular-nums ${m.color}`}>
                      {m.value}
                    </span>
                    <span className="font-mono text-xs text-slate-400">{m.unit}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-400">{m.sub}</p>
                </div>
              ))}
            </section>

            {/* Primary Hero Split: 3D Wii Remote Viewport + Motion / Hardware Controls */}
            <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
              <div className="min-h-[420px] lg:col-span-8">
                <WiimoteViewport3D
                  buttons={buttons}
                  accel={accel}
                  pitch={pitch}
                  roll={roll}
                  yaw={yaw}
                  leds={leds}
                  rumble={rumble}
                  finish={finish}
                  dark={dark}
                  showVector={showVector}
                  onToggleVector={() => setShowVector((v) => !v)}
                  onFinishChange={setFinish}
                />
              </div>
              <div className="flex flex-col lg:col-span-4">
                <SimulatorControls
                  isSimulation={mode === 'simulation'}
                  pitch={pitch}
                  roll={roll}
                  yaw={yaw}
                  activePreset={activePreset}
                  leds={leds}
                  rumble={rumble}
                  calibration={calibration}
                  onPitchChange={(v) => {
                    manualEulerRef.current.pitch = v;
                    setPitch(v);
                    setActivePreset('level');
                  }}
                  onRollChange={(v) => {
                    manualEulerRef.current.roll = v;
                    setRoll(v);
                    setActivePreset('level');
                  }}
                  onYawChange={(v) => {
                    manualEulerRef.current.yaw = v;
                    setYaw(v);
                  }}
                  onPresetChange={(p) => {
                    setActivePreset(p);
                    if (p === 'level') {
                      manualEulerRef.current = { pitch: 0, roll: 0, yaw: 0 };
                      setYaw(0);
                    }
                  }}
                  onToggleLed={handleToggleLed}
                  onRumblePulse={handleRumblePulse}
                  onRumbleHold={handleRumbleState}
                  onCalibrateZero={handleCalibrateZero}
                  onResetCalibration={() => setCalibration(DEFAULT_CALIBRATION)}
                />
              </div>
            </div>

            {/* Live Waveform Chart */}
            <AccelChart
              samplesRef={samplesRef}
              dark={dark}
              height={210}
              onClear={() => {
                samplesRef.current = [];
                setPeakG(0);
              }}
            />

            {/* Bottom Split: Button Matrix + Attitude & IR Sensor */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <div className="xl:col-span-7">
                <ButtonMatrix
                  buttons={buttons}
                  pressCounts={pressCounts}
                  interactive={mode === 'simulation'}
                  onVirtualPress={(key, down) => {
                    applyButtons({ ...buttonsRef.current, [key]: down });
                  }}
                />
              </div>
              <div className="xl:col-span-5">
                <AttitudeAndIrPanel
                  pitch={pitch}
                  roll={roll}
                  accel={accel}
                  irPoints={irPoints}
                  onPointerMoveIr={
                    mode === 'simulation'
                      ? (x, y) =>
                          setIrPoints([
                            { x: Math.max(10, x - 72), y, size: 4, visible: true },
                            { x: Math.min(1013, x + 72), y, size: 4, visible: true },
                          ])
                      : undefined
                  }
                />
              </div>
            </div>
          </div>
        )}

        {/* SENSORS DEEP-DIVE TAB */}
        {tab === 'sensors' && (
          <div className="space-y-5">
            <AccelChart
              samplesRef={samplesRef}
              dark={dark}
              height={320}
              title="3-Axis Accelerometer Oscilloscope"
              onClear={() => {
                samplesRef.current = [];
                setPeakG(0);
              }}
            />
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <AttitudeAndIrPanel
                pitch={pitch}
                roll={roll}
                accel={accel}
                irPoints={irPoints}
                onPointerMoveIr={
                  mode === 'simulation'
                    ? (x, y) =>
                        setIrPoints([
                          { x: Math.max(10, x - 72), y, size: 4, visible: true },
                          { x: Math.min(1013, x + 72), y, size: 4, visible: true },
                        ])
                    : undefined
                }
              />
              <SimulatorControls
                isSimulation={mode === 'simulation'}
                pitch={pitch}
                roll={roll}
                yaw={yaw}
                activePreset={activePreset}
                leds={leds}
                rumble={rumble}
                calibration={calibration}
                onPitchChange={(v) => {
                  manualEulerRef.current.pitch = v;
                  setPitch(v);
                  setActivePreset('level');
                }}
                onRollChange={(v) => {
                  manualEulerRef.current.roll = v;
                  setRoll(v);
                  setActivePreset('level');
                }}
                onYawChange={(v) => {
                  manualEulerRef.current.yaw = v;
                  setYaw(v);
                }}
                onPresetChange={setActivePreset}
                onToggleLed={handleToggleLed}
                onRumblePulse={handleRumblePulse}
                onRumbleHold={handleRumbleState}
                onCalibrateZero={handleCalibrateZero}
                onResetCalibration={() => setCalibration(DEFAULT_CALIBRATION)}
              />
            </div>
            <ButtonMatrix
              buttons={buttons}
              pressCounts={pressCounts}
              interactive={mode === 'simulation'}
              onVirtualPress={(key, down) => {
                applyButtons({ ...buttonsRef.current, [key]: down });
              }}
            />
          </div>
        )}

        {/* CONNECTION TAB (WebHID + Zadig WebUSB HCI) */}
        {tab === 'connection' && (
          <ConnectionHub
            mode={mode}
            connectionState={connectionState}
            errorMessage={errorMessage}
            deviceInfo={deviceInfo}
            discoveredDevices={discoveredDevices}
            isScanning={isScanning}
            onConnectWebHid={handleConnectWebHid}
            onOpenWebUsb={handleOpenWebUsb}
            onScanHci={() => usbTransportRef.current?.startInquiry()}
            onConnectHciDevice={handleConnectHciDevice}
            onDisconnect={handleDisconnect}
            onSwitchSimulation={() => {
              handleDisconnect();
              setTab('overview');
            }}
          />
        )}

        {/* PROTOCOL INSPECTOR TAB */}
        {tab === 'protocol' && (
          <ProtocolInspector
            packets={packets}
            reportMode={reportMode}
            onReportModeChange={handleReportModeChange}
            onRequestStatus={() => {
              if (mode === 'webhid') hidTransportRef.current?.requestStatus().catch(() => {});
              else if (mode === 'webusb-hci') usbTransportRef.current?.requestStatus().catch(() => {});
              else pushPacket('IN', 'SIM', '0x20', `Status Info (Battery ${batteryPercent}%)`, `00 00 10 00 00 ${Math.round(batteryPercent * 2).toString(16).toUpperCase().padStart(2, '0')}`);
            }}
            onReadCalibration={() => {
              if (mode === 'webhid') hidTransportRef.current?.readCalibration().catch(() => {});
              else if (mode === 'webusb-hci') usbTransportRef.current?.readCalibration().catch(() => {});
              else pushPacket('IN', 'SIM', '0x21', 'Calibration Block (0x0016)', '00 00 F0 00 16 80 80 80 00 9A 9A 9A 00');
            }}
            onClearPackets={() => setPackets([])}
            onExportCsv={handleExportCsv}
            onExportJson={handleExportJson}
          />
        )}
      </main>
    </div>
  );
}
