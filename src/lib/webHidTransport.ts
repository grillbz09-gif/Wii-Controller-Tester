import {
  AccelerometerCalibration,
  IrPoint,
  ReportMode,
  Vec3,
  WiiButtons,
  WiiDeviceInfo,
} from '../types/wiimote';
import {
  buildLedRumblePayload,
  buildMemoryReadPayload,
  buildReportModePayload,
  buildStatusRequestPayload,
  describeReportId,
  formatHex,
  formatHexByte,
  HID_REPORTS,
  NINTENDO_VENDOR_ID,
  parseCalibrationBlock,
  parseCoreButtons,
  parseIrExtended12,
  parseRawAccel,
  parseStatusReport,
  WIIMOTE_PID_CLASSIC,
  WIIMOTE_PID_PLUS,
} from './wiiProtocol';

export interface WiiTransportCallbacks {
  onDeviceInfo: (info: WiiDeviceInfo) => void;
  onInputState: (state: {
    buttons: WiiButtons;
    rawAccel?: Vec3;
    irPoints?: IrPoint[];
  }) => void;
  onStatus: (status: {
    batteryPercent: number;
    batteryRaw: number;
    leds: boolean[];
    extensionConnected: boolean;
    batteryLow: boolean;
  }) => void;
  onCalibration: (cal: AccelerometerCalibration) => void;
  onPacket: (
    direction: 'IN' | 'OUT' | 'SYS',
    layer: 'HID' | 'HCI' | 'L2CAP' | 'SIM',
    reportId: string,
    summary: string,
    hex: string
  ) => void;
  onDisconnect: (reason: string) => void;
}

interface HIDDeviceLike extends EventTarget {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}

interface HIDNavigator {
  hid?: {
    requestDevice(options: { filters: Array<{ vendorId?: number; productId?: number }> }): Promise<HIDDeviceLike[]>;
    addEventListener(type: string, listener: (e: { device: HIDDeviceLike }) => void): void;
    removeEventListener(type: string, listener: (e: { device: HIDDeviceLike }) => void): void;
  };
}

export function isWebHidSupported(): boolean {
  return typeof navigator !== 'undefined' && 'hid' in navigator && !!(navigator as unknown as HIDNavigator).hid;
}

export class WebHidWiiTransport {
  private device: HIDDeviceLike | null = null;
  private cb: WiiTransportCallbacks;
  private rumble = false;
  private leds = [true, false, false, false];
  private reportMode: ReportMode = '0x31';

  constructor(callbacks: WiiTransportCallbacks) {
    this.cb = callbacks;
  }

  private onInputReport = (event: Event) => {
    const e = event as unknown as { reportId: number; data: DataView };
    const reportId = e.reportId;
    const bytes = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);

    this.cb.onPacket(
      'IN',
      'HID',
      formatHexByte(reportId),
      describeReportId(reportId),
      `${reportId.toString(16).toUpperCase().padStart(2, '0')} ${formatHex(bytes.slice(0, 12))}`
    );

    if (reportId === HID_REPORTS.IN_STATUS && bytes.length >= 6) {
      const buttons = parseCoreButtons(bytes[0], bytes[1]);
      this.cb.onInputState({ buttons });
      this.cb.onStatus(parseStatusReport(bytes));
      return;
    }

    if (reportId === HID_REPORTS.IN_MEM_READ && bytes.length >= 12) {
      const addrHigh = bytes[3];
      const addrLow = bytes[4];
      const addr = (addrHigh << 8) | addrLow;
      if (addr === 0x0016) {
        const cal = parseCalibrationBlock(bytes.slice(5, 13));
        if (cal) {
          this.cb.onCalibration(cal);
          this.cb.onPacket('SYS', 'HID', 'CAL', 'Loaded factory accelerometer calibration', formatHex(bytes.slice(5, 13)));
        }
      }
      return;
    }

    if (reportId === HID_REPORTS.IN_BTN && bytes.length >= 2) {
      this.cb.onInputState({ buttons: parseCoreButtons(bytes[0], bytes[1]) });
      return;
    }

    if (
      (reportId === HID_REPORTS.IN_BTN_ACC ||
        reportId === HID_REPORTS.IN_BTN_ACC_IR12 ||
        reportId === HID_REPORTS.IN_BTN_ACC_EXT16 ||
        reportId === HID_REPORTS.IN_BTN_ACC_IR10_EXT6) &&
      bytes.length >= 5
    ) {
      const buttons = parseCoreButtons(bytes[0], bytes[1]);
      const rawAccel = parseRawAccel(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]);
      const irPoints =
        reportId === HID_REPORTS.IN_BTN_ACC_IR12 && bytes.length >= 17
          ? parseIrExtended12(bytes.slice(5, 17))
          : undefined;
      this.cb.onInputState({ buttons, rawAccel, irPoints });
    }
  };

  private onHidDisconnect = (event: { device: HIDDeviceLike }) => {
    if (this.device && event.device === this.device) {
      this.cleanup();
      this.cb.onDisconnect('Wii Remote disconnected from Bluetooth HID');
    }
  };

  public async connect(allowUnfiltered = false): Promise<boolean> {
    if (!isWebHidSupported()) {
      throw new Error('WebHID is not supported in this browser. Use Chromium (Chrome, Edge, Brave).');
    }

    const hid = (navigator as unknown as HIDNavigator).hid!;
    const filters = allowUnfiltered
      ? []
      : [
          { vendorId: NINTENDO_VENDOR_ID, productId: WIIMOTE_PID_CLASSIC },
          { vendorId: NINTENDO_VENDOR_ID, productId: WIIMOTE_PID_PLUS },
          { vendorId: NINTENDO_VENDOR_ID },
        ];

    const devices = await hid.requestDevice({ filters });
    if (!devices.length) return false;

    const device = devices[0];
    this.device = device;
    if (!device.opened) {
      await device.open();
    }

    device.addEventListener('inputreport', this.onInputReport);
    hid.addEventListener('disconnect', this.onHidDisconnect);

    const model: WiiDeviceInfo['model'] =
      device.productId === WIIMOTE_PID_PLUS
        ? 'RVL-CNT-01-TR'
        : device.productId === WIIMOTE_PID_CLASSIC
        ? 'RVL-CNT-01'
        : 'Unknown';

    this.cb.onDeviceInfo({
      name: device.productName || 'Nintendo Wii Remote',
      vendorId: device.vendorId,
      productId: device.productId,
      model,
    });

    this.cb.onPacket('SYS', 'HID', 'OPEN', `Opened ${device.productName || 'Wii Remote'}`, `${device.vendorId.toString(16)}:${device.productId.toString(16)}`);

    // Initialize Player 1 LED, reporting mode 0x31, status query, and read factory accel calibration
    await this.setLeds([true, false, false, false]);
    await this.setReportMode(this.reportMode);
    await this.requestStatus();
    await this.readCalibration();
    return true;
  }

  public async send(reportId: number, payload: Uint8Array): Promise<void> {
    if (!this.device || !this.device.opened) return;
    await this.device.sendReport(reportId, payload as unknown as BufferSource);
    this.cb.onPacket(
      'OUT',
      'HID',
      formatHexByte(reportId),
      describeReportId(reportId),
      `${reportId.toString(16).toUpperCase().padStart(2, '0')} ${formatHex(payload)}`
    );
  }

  public async setLeds(leds: boolean[]): Promise<void> {
    this.leds = [...leds];
    await this.send(HID_REPORTS.OUT_LEDS, buildLedRumblePayload(this.leds, this.rumble));
  }

  public async setRumble(active: boolean): Promise<void> {
    this.rumble = active;
    await this.send(HID_REPORTS.OUT_LEDS, buildLedRumblePayload(this.leds, this.rumble));
  }

  public async setReportMode(mode: ReportMode): Promise<void> {
    this.reportMode = mode;
    await this.send(HID_REPORTS.OUT_REPORT_MODE, buildReportModePayload(mode, true, this.rumble));
  }

  public async requestStatus(): Promise<void> {
    await this.send(HID_REPORTS.OUT_STATUS_REQ, buildStatusRequestPayload(this.rumble));
  }

  public async readCalibration(): Promise<void> {
    await this.send(HID_REPORTS.OUT_MEM_READ, buildMemoryReadPayload(0x0016, 8, false, this.rumble));
  }

  public async disconnect(): Promise<void> {
    const dev = this.device;
    this.cleanup();
    if (dev && dev.opened) {
      try {
        await dev.close();
      } catch {
        // Ignore close errors during teardown
      }
    }
    this.cb.onDisconnect('Disconnected by user');
  }

  private cleanup(): void {
    if (this.device) {
      this.device.removeEventListener('inputreport', this.onInputReport);
      this.device = null;
    }
    if (isWebHidSupported()) {
      (navigator as unknown as HIDNavigator).hid!.removeEventListener('disconnect', this.onHidDisconnect);
    }
  }
}
