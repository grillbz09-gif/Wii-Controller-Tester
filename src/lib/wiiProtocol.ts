import {
  AccelerometerCalibration,
  ButtonKey,
  DEFAULT_CALIBRATION,
  IrPoint,
  ReportMode,
  Vec3,
  WiiButtons,
} from '../types/wiimote';

export const NINTENDO_VENDOR_ID = 0x057e;
export const WIIMOTE_PID_CLASSIC = 0x0306;
export const WIIMOTE_PID_PLUS = 0x0330;

export const HID_REPORTS = {
  OUT_RUMBLE: 0x10,
  OUT_LEDS: 0x11,
  OUT_REPORT_MODE: 0x12,
  OUT_IR_ENABLE: 0x13,
  OUT_SPEAKER_ENABLE: 0x14,
  OUT_STATUS_REQ: 0x15,
  OUT_MEM_WRITE: 0x16,
  OUT_MEM_READ: 0x17,
  OUT_IR_ENABLE_2: 0x1a,

  IN_STATUS: 0x20,
  IN_MEM_READ: 0x21,
  IN_ACK: 0x22,
  IN_BTN: 0x30,
  IN_BTN_ACC: 0x31,
  IN_BTN_EXT8: 0x32,
  IN_BTN_ACC_IR12: 0x33,
  IN_BTN_EXT19: 0x34,
  IN_BTN_ACC_EXT16: 0x35,
  IN_BTN_IR10_EXT9: 0x36,
  IN_BTN_ACC_IR10_EXT6: 0x37,
} as const;

export function formatHex(bytes: Uint8Array | number[]): string {
  const arr = bytes instanceof Uint8Array ? Array.from(bytes) : bytes;
  return arr.map((b) => (b & 0xff).toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function formatHexByte(b: number): string {
  return `0x${(b & 0xff).toString(16).toUpperCase().padStart(2, '0')}`;
}

export function parseCoreButtons(b0: number, b1: number): WiiButtons {
  return {
    left: (b0 & 0x01) !== 0,
    right: (b0 & 0x02) !== 0,
    down: (b0 & 0x04) !== 0,
    up: (b0 & 0x08) !== 0,
    plus: (b0 & 0x10) !== 0,
    two: (b1 & 0x01) !== 0,
    one: (b1 & 0x02) !== 0,
    b: (b1 & 0x04) !== 0,
    a: (b1 & 0x08) !== 0,
    minus: (b1 & 0x10) !== 0,
    home: (b1 & 0x80) !== 0,
  };
}

export function encodeCoreButtons(buttons: WiiButtons): [number, number] {
  let b0 = 0;
  let b1 = 0;
  if (buttons.left) b0 |= 0x01;
  if (buttons.right) b0 |= 0x02;
  if (buttons.down) b0 |= 0x04;
  if (buttons.up) b0 |= 0x08;
  if (buttons.plus) b0 |= 0x10;

  if (buttons.two) b1 |= 0x01;
  if (buttons.one) b1 |= 0x02;
  if (buttons.b) b1 |= 0x04;
  if (buttons.a) b1 |= 0x08;
  if (buttons.minus) b1 |= 0x10;
  if (buttons.home) b1 |= 0x80;
  return [b0, b1];
}

/**
 * Extract 10-bit raw accelerometer counts from Wii Remote input reports.
 * Per WiiBrew specification:
 *  - X[9:2] = byte[2], X[1:0] = (b0 >> 5) & 0x03
 *  - Y[9:2] = byte[3], Y[1]   = (b1 >> 5) & 0x01 (shifted left 1)
 *  - Z[9:2] = byte[4], Z[1]   = (b1 >> 6) & 0x01 (shifted left 1)
 */
export function parseRawAccel(
  b0: number,
  b1: number,
  axMsb: number,
  ayMsb: number,
  azMsb: number
): Vec3 {
  const x = (axMsb << 2) | ((b0 >> 5) & 0x03);
  const y = (ayMsb << 2) | (((b1 >> 5) & 0x01) << 1);
  const z = (azMsb << 2) | (((b1 >> 6) & 0x01) << 1);
  return { x, y, z };
}

export function encodeReport31(
  buttons: WiiButtons,
  raw: Vec3
): Uint8Array {
  const [btn0, btn1] = encodeCoreButtons(buttons);
  const rx = Math.max(0, Math.min(1023, Math.round(raw.x)));
  const ry = Math.max(0, Math.min(1023, Math.round(raw.y)));
  const rz = Math.max(0, Math.min(1023, Math.round(raw.z)));

  const b0 = btn0 | ((rx & 0x03) << 5);
  const b1 = btn1 | (((ry >> 1) & 0x01) << 5) | (((rz >> 1) & 0x01) << 6);
  const ax = (rx >> 2) & 0xff;
  const ay = (ry >> 2) & 0xff;
  const az = (rz >> 2) & 0xff;
  return new Uint8Array([HID_REPORTS.IN_BTN_ACC, b0, b1, ax, ay, az]);
}

export function rawToG(raw: Vec3, cal: AccelerometerCalibration = DEFAULT_CALIBRATION): Vec3 {
  const scaleX = Math.max(10, cal.oneG.x - cal.zero.x);
  const scaleY = Math.max(10, cal.oneG.y - cal.zero.y);
  const scaleZ = Math.max(10, cal.oneG.z - cal.zero.z);
  return {
    x: (raw.x - cal.zero.x) / scaleX,
    y: (raw.y - cal.zero.y) / scaleY,
    z: (raw.z - cal.zero.z) / scaleZ,
  };
}

export function gToRaw(g: Vec3, cal: AccelerometerCalibration = DEFAULT_CALIBRATION): Vec3 {
  const scaleX = cal.oneG.x - cal.zero.x;
  const scaleY = cal.oneG.y - cal.zero.y;
  const scaleZ = cal.oneG.z - cal.zero.z;
  return {
    x: Math.max(0, Math.min(1023, Math.round(cal.zero.x + g.x * scaleX))),
    y: Math.max(0, Math.min(1023, Math.round(cal.zero.y + g.y * scaleY))),
    z: Math.max(0, Math.min(1023, Math.round(cal.zero.z + g.z * scaleZ))),
  };
}

/**
 * Derive pitch and roll angles in degrees from gravity-normalized acceleration.
 * Wii Remote held flat pointing forward: X=right, Y=forward(IR), Z=up(+1G)
 */
export function accelToEulerDeg(g: Vec3): { pitch: number; roll: number } {
  const pitch = Math.atan2(g.y, Math.sqrt(g.x * g.x + g.z * g.z)) * (180 / Math.PI);
  const roll = Math.atan2(-g.x, g.z) * (180 / Math.PI);
  return {
    pitch: Number.isFinite(pitch) ? pitch : 0,
    roll: Number.isFinite(roll) ? roll : 0,
  };
}

export function parseIrExtended12(bytes: Uint8Array): IrPoint[] {
  const points: IrPoint[] = [];
  for (let i = 0; i < 4; i++) {
    const offset = i * 3;
    if (offset + 2 >= bytes.length) break;
    const xLow = bytes[offset];
    const yLow = bytes[offset + 1];
    const meta = bytes[offset + 2];
    const visible = !(xLow === 0xff && yLow === 0xff && meta === 0xff);
    if (!visible) {
      points.push({ x: 0, y: 0, size: 0, visible: false });
      continue;
    }
    const x = xLow | ((meta & 0x30) << 4);
    const y = yLow | ((meta & 0xc0) << 2);
    const size = meta & 0x0f;
    points.push({ x, y, size, visible: true });
  }
  return points;
}

export function parseCalibrationBlock(data: Uint8Array): AccelerometerCalibration | null {
  if (data.length < 7) return null;
  // Factory calibration at 0x0016: 0G (x,y,z), lsb byte, 1G (x,y,z), lsb byte
  const zLsb = data[3];
  const gLsb = data[7] ?? 0;
  const zero: Vec3 = {
    x: (data[0] << 2) | ((zLsb >> 4) & 0x03),
    y: (data[1] << 2) | ((zLsb >> 2) & 0x03),
    z: (data[2] << 2) | (zLsb & 0x03),
  };
  const oneG: Vec3 = {
    x: (data[4] << 2) | ((gLsb >> 4) & 0x03),
    y: (data[5] << 2) | ((gLsb >> 2) & 0x03),
    z: (data[6] << 2) | (gLsb & 0x03),
  };
  if (
    Math.abs(oneG.x - zero.x) < 20 ||
    Math.abs(oneG.y - zero.y) < 20 ||
    Math.abs(oneG.z - zero.z) < 20
  ) {
    return null;
  }
  return { zero, oneG, source: 'factory' };
}

export function buildLedRumblePayload(leds: boolean[], rumble: boolean): Uint8Array {
  let mask = rumble ? 0x01 : 0x00;
  if (leds[0]) mask |= 0x10;
  if (leds[1]) mask |= 0x20;
  if (leds[2]) mask |= 0x40;
  if (leds[3]) mask |= 0x80;
  return new Uint8Array([mask]);
}

export function buildReportModePayload(mode: ReportMode, continuous: boolean, rumble: boolean): Uint8Array {
  const modeByte = parseInt(mode, 16) & 0xff;
  const flags = (continuous ? 0x04 : 0x00) | (rumble ? 0x01 : 0x00);
  return new Uint8Array([flags, modeByte]);
}

export function buildStatusRequestPayload(rumble: boolean): Uint8Array {
  return new Uint8Array([rumble ? 0x01 : 0x00]);
}

export function buildMemoryReadPayload(
  address: number,
  size: number,
  fromRegister: boolean,
  rumble: boolean
): Uint8Array {
  const flags = (fromRegister ? 0x04 : 0x00) | (rumble ? 0x01 : 0x00);
  return new Uint8Array([
    flags,
    (address >> 16) & 0xff,
    (address >> 8) & 0xff,
    address & 0xff,
    (size >> 8) & 0xff,
    size & 0xff,
  ]);
}

export function parseStatusReport(data: Uint8Array): {
  batteryPercent: number;
  batteryRaw: number;
  leds: boolean[];
  extensionConnected: boolean;
  speakerEnabled: boolean;
  irEnabled: boolean;
  batteryLow: boolean;
} {
  const flags = data[2] ?? 0;
  const batteryRaw = data[5] ?? 0;
  // Wii Remote battery byte ranges roughly 0x00..0xC8 (0..200)
  const batteryPercent = Math.max(0, Math.min(100, Math.round((batteryRaw / 200) * 100)));
  return {
    batteryPercent,
    batteryRaw,
    batteryLow: (flags & 0x01) !== 0,
    extensionConnected: (flags & 0x02) !== 0,
    speakerEnabled: (flags & 0x04) !== 0,
    irEnabled: (flags & 0x08) !== 0,
    leds: [
      (flags & 0x10) !== 0,
      (flags & 0x20) !== 0,
      (flags & 0x40) !== 0,
      (flags & 0x80) !== 0,
    ],
  };
}

export function diffButtons(prev: WiiButtons, next: WiiButtons): Array<{ key: ButtonKey; action: 'press' | 'release' }> {
  const keys = Object.keys(next) as ButtonKey[];
  const changes: Array<{ key: ButtonKey; action: 'press' | 'release' }> = [];
  for (const k of keys) {
    if (prev[k] !== next[k]) {
      changes.push({ key: k, action: next[k] ? 'press' : 'release' });
    }
  }
  return changes;
}

export function describeReportId(reportId: number): string {
  switch (reportId) {
    case HID_REPORTS.OUT_RUMBLE: return 'Set Rumble';
    case HID_REPORTS.OUT_LEDS: return 'Set LEDs';
    case HID_REPORTS.OUT_REPORT_MODE: return 'Set Reporting Mode';
    case HID_REPORTS.OUT_IR_ENABLE: return 'IR Camera Enable';
    case HID_REPORTS.OUT_SPEAKER_ENABLE: return 'Speaker Enable';
    case HID_REPORTS.OUT_STATUS_REQ: return 'Status Request';
    case HID_REPORTS.OUT_MEM_WRITE: return 'Write Memory';
    case HID_REPORTS.OUT_MEM_READ: return 'Read Memory';
    case HID_REPORTS.IN_STATUS: return 'Status Info';
    case HID_REPORTS.IN_MEM_READ: return 'Memory Read Data';
    case HID_REPORTS.IN_ACK: return 'Acknowledge';
    case HID_REPORTS.IN_BTN: return 'Core Buttons';
    case HID_REPORTS.IN_BTN_ACC: return 'Buttons + Accel';
    case HID_REPORTS.IN_BTN_ACC_IR12: return 'Buttons + Accel + IR';
    case HID_REPORTS.IN_BTN_ACC_EXT16: return 'Buttons + Accel + Ext';
    case HID_REPORTS.IN_BTN_ACC_IR10_EXT6: return 'Buttons + Accel + IR + Ext';
    default: return 'Report';
  }
}
