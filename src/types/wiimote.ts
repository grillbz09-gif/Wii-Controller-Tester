export type TransportMode = 'simulation' | 'webhid' | 'webusb-hci';

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'initializing'
  | 'scanning'
  | 'connected'
  | 'error';

export type ReportMode = '0x30' | '0x31' | '0x33' | '0x35';

export type ShellFinish = 'white' | 'black' | 'luigi-green' | 'mario-red';

export type MotionPreset =
  | 'level'
  | 'pointing'
  | 'sideways'
  | 'bowling'
  | 'tennis'
  | 'shake'
  | 'freefall';

export type ButtonKey =
  | 'a'
  | 'b'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'minus'
  | 'home'
  | 'plus'
  | 'one'
  | 'two';

export interface WiiButtons {
  a: boolean;
  b: boolean;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  minus: boolean;
  home: boolean;
  plus: boolean;
  one: boolean;
  two: boolean;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AccelerometerCalibration {
  zero: Vec3; // 10-bit raw count representing 0G
  oneG: Vec3; // 10-bit raw count representing +1G
  source: 'factory' | 'calibrated' | 'default';
}

export interface IrPoint {
  x: number; // 0..1023
  y: number; // 0..767
  size: number; // 0..15
  visible: boolean;
}

export interface TelemetrySample {
  timestamp: number;
  ax: number; // G-force
  ay: number;
  az: number;
  magnitude: number;
  rawX: number; // 10-bit 0..1023
  rawY: number;
  rawZ: number;
  pitch: number; // degrees
  roll: number; // degrees
}

export interface WiiDeviceInfo {
  name: string;
  vendorId: number;
  productId: number;
  model: 'RVL-CNT-01' | 'RVL-CNT-01-TR' | 'Virtual Wiimote' | 'Unknown';
  bdAddr?: string;
  dongleName?: string;
  hciVersion?: string;
}

export interface HciDiscoveredDevice {
  bdAddr: string;
  name: string;
  rssi: number;
  classOfDevice: string;
  isNintendo: boolean;
  lastSeen: number;
}

export interface PacketLogEntry {
  id: number;
  timestamp: number;
  direction: 'IN' | 'OUT' | 'SYS';
  layer: 'HID' | 'HCI' | 'L2CAP' | 'SIM';
  reportId: string;
  summary: string;
  hex: string;
}

export interface ButtonEventEntry {
  id: number;
  timestamp: number;
  button: ButtonKey;
  action: 'press' | 'release';
}

export const EMPTY_BUTTONS: WiiButtons = {
  a: false,
  b: false,
  up: false,
  down: false,
  left: false,
  right: false,
  minus: false,
  home: false,
  plus: false,
  one: false,
  two: false,
};

export const DEFAULT_CALIBRATION: AccelerometerCalibration = {
  zero: { x: 512, y: 512, z: 512 },
  oneG: { x: 616, y: 616, z: 616 }, // ~104 counts per 1G (typical ADXL330)
  source: 'default',
};

export const BUTTON_LABELS: Record<ButtonKey, string> = {
  a: 'A',
  b: 'B',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  minus: '−',
  home: 'Home',
  plus: '+',
  one: '1',
  two: '2',
};

export const BUTTON_KEYBINDS: Record<ButtonKey, string> = {
  a: 'Space',
  b: 'Shift',
  up: 'W / ↑',
  down: 'S / ↓',
  left: 'A / ←',
  right: 'D / →',
  minus: '-',
  home: 'H',
  plus: '=',
  one: '1',
  two: '2',
};
