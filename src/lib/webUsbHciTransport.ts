/**
 * Native WebUSB Bluetooth HCI + L2CAP Passthrough driver for Zadig / WinUSB dongles.
 *
 * When Windows Bluetooth adapters have their driver replaced with WinUSB via Zadig
 * (the exact setup used by Dolphin Emulator's Bluetooth Passthrough), WebHID can no
 * longer see the Wii Remote. This transport opens the raw USB Bluetooth radio directly
 * via WebUSB, executes HCI Reset / Inquiry / Create Connection, handles Wii Remote
 * PIN pairing, opens L2CAP HID Control (PSM 0x0011) and Interrupt (PSM 0x0013) channels,
 * and decodes real-time 0xA1 HID input reports identically to WebHID.
 */

import {
  AccelerometerCalibration,
  HciDiscoveredDevice,
  ReportMode,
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
  parseCalibrationBlock,
  parseCoreButtons,
  parseIrExtended12,
  parseRawAccel,
  parseStatusReport,
} from './wiiProtocol';
import type { WiiTransportCallbacks } from './webHidTransport';

// Standard Bluetooth HCI Opcodes (OGF << 10 | OCF)
const HCI = {
  INQUIRY: 0x0401,
  INQUIRY_CANCEL: 0x0402,
  CREATE_CONNECTION: 0x0405,
  DISCONNECT: 0x0406,
  LINK_KEY_NEG_REPLY: 0x040c,
  PIN_CODE_REPLY: 0x040d,
  REMOTE_NAME_REQ: 0x0419,
  SET_EVENT_MASK: 0x0c01,
  RESET: 0x0c03,
  WRITE_SCAN_ENABLE: 0x0c1a,
  WRITE_CLASS_OF_DEVICE: 0x0c24,
  WRITE_INQUIRY_MODE: 0x0c45,
  READ_LOCAL_VERSION: 0x1001,
  READ_BD_ADDR: 0x1009,
} as const;

const EVT = {
  INQUIRY_COMPLETE: 0x01,
  INQUIRY_RESULT: 0x02,
  CONNECTION_COMPLETE: 0x03,
  DISCONNECTION_COMPLETE: 0x05,
  REMOTE_NAME_COMPLETE: 0x07,
  COMMAND_COMPLETE: 0x0e,
  COMMAND_STATUS: 0x0f,
  PIN_CODE_REQ: 0x16,
  LINK_KEY_REQ: 0x17,
  INQUIRY_RESULT_RSSI: 0x22,
  EXTENDED_INQUIRY_RESULT: 0x2f,
} as const;

const L2CAP_SIG_CID = 0x0001;
const L2CAP_CONN_REQ = 0x02;
const L2CAP_CONN_RSP = 0x03;
const L2CAP_CFG_REQ = 0x04;
const L2CAP_CFG_RSP = 0x05;
const L2CAP_DISCONN_REQ = 0x06;
const L2CAP_DISCONN_RSP = 0x07;

const PSM_HID_CTRL = 0x0011;
const PSM_HID_INTR = 0x0013;

// Known Nintendo Bluetooth OUIs (big-endian display strings)
const NINTENDO_OUIS = [
  '00:17:AB', '00:19:1D', '00:19:FD', '00:1A:E9', '00:1B:7A',
  '00:1B:EA', '00:1C:BE', '00:1D:BC', '00:1E:35', '00:1E:A9',
  '00:1F:32', '00:1F:C5', '00:21:47', '00:21:BD', '00:22:4C',
  '00:22:AA', '00:22:D7', '00:23:31', '00:23:CC', '00:24:1E',
  '00:24:44', '00:24:F3', '00:25:A0', '00:26:59', '00:27:09',
  '18:2A:7B', '2C:10:C1', '34:AF:2C', '40:D2:8A', '40:F4:07',
  '58:2F:40', '58:BD:A3', '78:A2:A0', '8C:56:C5', '8C:CD:E8',
  '9C:E6:35', 'A4:5C:27', 'A4:C0:E1', 'B8:AE:6E', 'CC:FB:65',
  'D8:6B:F7', 'E0:0C:7F', 'E0:E7:51',
];

interface USBEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

interface USBAlternateLike {
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
  endpoints: USBEndpointLike[];
}

interface USBInterfaceLike {
  interfaceNumber: number;
  alternates: USBAlternateLike[];
}

interface USBDeviceLike {
  productName?: string;
  manufacturerName?: string;
  vendorId: number;
  productId: number;
  opened: boolean;
  configuration?: { interfaces: USBInterfaceLike[] };
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(configValue: number): Promise<void>;
  claimInterface(interfaceNumber: number): Promise<void>;
  controlTransferOut(
    setup: {
      requestType: 'class' | 'standard' | 'vendor';
      recipient: 'device' | 'interface' | 'endpoint' | 'other';
      request: number;
      value: number;
      index: number;
    },
    data?: BufferSource
  ): Promise<{ status: string }>;
  transferIn(endpointNumber: number, length: number): Promise<{ status: string; data?: DataView }>;
  transferOut(endpointNumber: number, data: BufferSource): Promise<{ status: string }>;
}

interface USBNavigator {
  usb?: {
    requestDevice(options: {
      filters: Array<{ classCode?: number; subclassCode?: number; protocolCode?: number }>;
    }): Promise<USBDeviceLike>;
  };
}

export function isWebUsbSupported(): boolean {
  return typeof navigator !== 'undefined' && 'usb' in navigator && !!(navigator as unknown as USBNavigator).usb;
}

function formatBdAddr(bytes: Uint8Array, offset = 0): string {
  // HCI stores BD_ADDR little-endian
  const parts: string[] = [];
  for (let i = 5; i >= 0; i--) {
    parts.push((bytes[offset + i] ?? 0).toString(16).toUpperCase().padStart(2, '0'));
  }
  return parts.join(':');
}

function parseBdAddrLE(str: string): Uint8Array {
  const octets = str.split(':').map((p) => parseInt(p, 16) & 0xff);
  return new Uint8Array(octets.reverse());
}

function isNintendoDevice(bdAddr: string, name: string): boolean {
  if (/nintendo|rvl-cnt/i.test(name)) return true;
  const oui = bdAddr.slice(0, 8).toUpperCase();
  return NINTENDO_OUIS.includes(oui);
}

export interface HciCallbacks extends WiiTransportCallbacks {
  onDiscoveredDevices: (devices: HciDiscoveredDevice[]) => void;
  onScanState: (scanning: boolean) => void;
}

export class WebUsbHciWiiTransport {
  private device: USBDeviceLike | null = null;
  private epEvtIn = 1;
  private epAclIn = 2;
  private epAclOut = 2;
  private running = false;
  private hostBdAddr = new Uint8Array(6);
  private hciVersion = 'Unknown';
  private connHandle = 0;
  private activeBdAddr = '';
  private nextSigId = 1;
  private localCtrlCid = 0x0040;
  private localIntrCid = 0x0041;
  private remoteCtrlCid = 0;
  private remoteIntrCid = 0;
  private ctrlConnected = false;
  private intrConnected = false;
  private leds = [true, false, false, false];
  private rumble = false;
  private reportMode: ReportMode = '0x31';
  private discovered = new Map<string, HciDiscoveredDevice>();
  private evtBuffer = new Uint8Array(0);
  private aclBuffer = new Uint8Array(0);
  private cb: HciCallbacks;

  constructor(callbacks: HciCallbacks) {
    this.cb = callbacks;
  }

  public async openDongle(allowAnyUsb = false): Promise<boolean> {
    if (!isWebUsbSupported()) {
      throw new Error('WebUSB is not supported in this browser. Use Chromium (Chrome, Edge, Brave).');
    }

    const usb = (navigator as unknown as USBNavigator).usb!;
    const filters = allowAnyUsb
      ? []
      : [{ classCode: 0xe0, subclassCode: 0x01, protocolCode: 0x01 }];

    const dev = await usb.requestDevice({ filters });
    this.device = dev;

    try {
      await dev.open();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Could not claim USB Bluetooth dongle (${msg}). Ensure its Windows driver is set to WinUSB via Zadig and no emulator is holding it.`
      );
    }

    if (!dev.configuration) {
      await dev.selectConfiguration(1);
    }

    // Locate HCI interface (Class 0xE0, Subclass 0x01, Protocol 0x01) or fallback to interface 0
    const ifaces = dev.configuration?.interfaces ?? [];
    let targetIface = ifaces.find((iface) =>
      iface.alternates.some(
        (alt) => alt.interfaceClass === 0xe0 && alt.interfaceSubclass === 0x01 && alt.interfaceProtocol === 0x01
      )
    );
    if (!targetIface) {
      targetIface = ifaces[0];
    }
    if (!targetIface) {
      throw new Error('No USB interface found on selected adapter.');
    }

    await dev.claimInterface(targetIface.interfaceNumber);

    const alt = targetIface.alternates[0];
    for (const ep of alt.endpoints) {
      if (ep.type === 'interrupt' && ep.direction === 'in') this.epEvtIn = ep.endpointNumber;
      if (ep.type === 'bulk' && ep.direction === 'in') this.epAclIn = ep.endpointNumber;
      if (ep.type === 'bulk' && ep.direction === 'out') this.epAclOut = ep.endpointNumber;
    }

    const dongleName = [dev.manufacturerName, dev.productName].filter(Boolean).join(' ') || `USB ${dev.vendorId.toString(16)}:${dev.productId.toString(16)}`;

    this.cb.onPacket(
      'SYS',
      'HCI',
      'USB',
      `Opened ${dongleName} (EVT IN ${this.epEvtIn}, ACL IN ${this.epAclIn}, OUT ${this.epAclOut})`,
      `${dev.vendorId.toString(16).toUpperCase().padStart(4, '0')}:${dev.productId.toString(16).toUpperCase().padStart(4, '0')}`
    );

    this.running = true;
    this.startEventLoop();
    this.startAclLoop();

    // Initialize Bluetooth radio via standard HCI init sequence
    await this.sendHciCmd(HCI.RESET, new Uint8Array(0), 'HCI Reset');
    await this.sleep(160);
    await this.sendHciCmd(HCI.READ_LOCAL_VERSION, new Uint8Array(0), 'Read Local Version');
    await this.sendHciCmd(HCI.READ_BD_ADDR, new Uint8Array(0), 'Read BD_ADDR');
    // Enable all essential Bluetooth events
    await this.sendHciCmd(
      HCI.SET_EVENT_MASK,
      new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xbf, 0x3d]),
      'Set Event Mask'
    );
    // Write Inquiry Mode: RSSI + Extended Inquiry Result (0x02)
    await this.sendHciCmd(HCI.WRITE_INQUIRY_MODE, new Uint8Array([0x02]), 'Write Inquiry Mode (EIR)');
    // Enable Page + Inquiry Scan off (host role)
    await this.sendHciCmd(HCI.WRITE_SCAN_ENABLE, new Uint8Array([0x00]), 'Write Scan Enable');

    this.cb.onDeviceInfo({
      name: 'Bluetooth Adapter Ready',
      vendorId: dev.vendorId,
      productId: dev.productId,
      model: 'Unknown',
      dongleName,
      hciVersion: this.hciVersion,
    });

    await this.startInquiry();
    return true;
  }

  public async startInquiry(durationUnits = 10): Promise<void> {
    if (!this.device || !this.running) return;
    this.discovered.clear();
    this.cb.onDiscoveredDevices([]);
    this.cb.onScanState(true);
    // GIAC LAP = 0x9E8B33 (little endian: 0x33, 0x8B, 0x9E), duration = n * 1.28s, numResponses = 0 (unlimited)
    await this.sendHciCmd(
      HCI.INQUIRY,
      new Uint8Array([0x33, 0x8b, 0x9e, Math.max(4, Math.min(48, durationUnits)), 0x00]),
      'HCI Inquiry (GIAC)'
    );
  }

  public async stopInquiry(): Promise<void> {
    if (!this.device || !this.running) return;
    await this.sendHciCmd(HCI.INQUIRY_CANCEL, new Uint8Array(0), 'Inquiry Cancel');
    this.cb.onScanState(false);
  }

  public async connectToBdAddr(bdAddr: string): Promise<void> {
    if (!this.device || !this.running) return;
    await this.stopInquiry().catch(() => {});
    this.activeBdAddr = bdAddr;
    this.ctrlConnected = false;
    this.intrConnected = false;
    this.remoteCtrlCid = 0;
    this.remoteIntrCid = 0;

    const addrLE = parseBdAddrLE(bdAddr);
    const params = new Uint8Array(13);
    params.set(addrLE, 0);
    // Packet types: DM1/DH1/DM3/DH3/DM5/DH5 = 0xCC18
    params[6] = 0x18;
    params[7] = 0xcc;
    params[8] = 0x01; // Page scan repetition mode R1
    params[9] = 0x00; // Reserved
    params[10] = 0x00; // Clock offset L
    params[11] = 0x00; // Clock offset H
    params[12] = 0x01; // Allow role switch

    await this.sendHciCmd(HCI.CREATE_CONNECTION, params, `Create Connection ${bdAddr}`);
  }

  private async sendHciCmd(opcode: number, params: Uint8Array, label: string): Promise<void> {
    if (!this.device) return;
    const pkt = new Uint8Array(3 + params.length);
    pkt[0] = opcode & 0xff;
    pkt[1] = (opcode >> 8) & 0xff;
    pkt[2] = params.length;
    pkt.set(params, 3);

    this.cb.onPacket('OUT', 'HCI', `0x${opcode.toString(16).toUpperCase().padStart(4, '0')}`, label, formatHex(pkt));

    await this.device.controlTransferOut(
      {
        requestType: 'class',
        recipient: 'device',
        request: 0x00,
        value: 0x0000,
        index: 0x0000,
      },
      pkt as unknown as BufferSource
    );
  }

  private async sendAcl(cid: number, payload: Uint8Array, label: string): Promise<void> {
    if (!this.device || !this.connHandle) return;
    const l2capLen = payload.length;
    const aclLen = l2capLen + 4;
    const pkt = new Uint8Array(4 + aclLen);
    // Handle (12 bits) + PB=0x2 (first non-auto flushable) + BC=0x0
    const handleFlags = (this.connHandle & 0x0fff) | (0x02 << 12);
    pkt[0] = handleFlags & 0xff;
    pkt[1] = (handleFlags >> 8) & 0xff;
    pkt[2] = aclLen & 0xff;
    pkt[3] = (aclLen >> 8) & 0xff;
    pkt[4] = l2capLen & 0xff;
    pkt[5] = (l2capLen >> 8) & 0xff;
    pkt[6] = cid & 0xff;
    pkt[7] = (cid >> 8) & 0xff;
    pkt.set(payload, 8);

    this.cb.onPacket('OUT', 'L2CAP', `CID:${formatHexByte(cid)}`, label, formatHex(payload));
    await this.device.transferOut(this.epAclOut, pkt as unknown as BufferSource);
  }

  private async sendL2capSig(code: number, id: number, data: Uint8Array, label: string): Promise<void> {
    const pkt = new Uint8Array(4 + data.length);
    pkt[0] = code;
    pkt[1] = id;
    pkt[2] = data.length & 0xff;
    pkt[3] = (data.length >> 8) & 0xff;
    pkt.set(data, 4);
    await this.sendAcl(L2CAP_SIG_CID, pkt, label);
  }

  private async startEventLoop(): Promise<void> {
    while (this.running && this.device) {
      try {
        const res = await this.device.transferIn(this.epEvtIn, 260);
        if (res.data && res.data.byteLength > 0) {
          const chunk = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
          this.appendAndParseEvents(chunk);
        }
      } catch {
        if (!this.running) break;
        await this.sleep(25);
      }
    }
  }

  private async startAclLoop(): Promise<void> {
    while (this.running && this.device) {
      try {
        const res = await this.device.transferIn(this.epAclIn, 1024);
        if (res.data && res.data.byteLength > 0) {
          const chunk = new Uint8Array(res.data.buffer, res.data.byteOffset, res.data.byteLength);
          this.appendAndParseAcl(chunk);
        }
      } catch {
        if (!this.running) break;
        await this.sleep(25);
      }
    }
  }

  private appendAndParseEvents(chunk: Uint8Array): void {
    const merged = new Uint8Array(this.evtBuffer.length + chunk.length);
    merged.set(this.evtBuffer, 0);
    merged.set(chunk, this.evtBuffer.length);
    this.evtBuffer = merged;

    while (this.evtBuffer.length >= 2) {
      const evtCode = this.evtBuffer[0];
      const paramLen = this.evtBuffer[1];
      if (this.evtBuffer.length < 2 + paramLen) break;
      const params = this.evtBuffer.slice(2, 2 + paramLen);
      this.evtBuffer = this.evtBuffer.slice(2 + paramLen);
      this.handleHciEvent(evtCode, params);
    }
  }

  private handleHciEvent(code: number, p: Uint8Array): void {
    if (code === EVT.COMMAND_COMPLETE && p.length >= 4) {
      const opcode = p[1] | (p[2] << 8);
      const status = p[3];
      if (opcode === HCI.READ_BD_ADDR && status === 0 && p.length >= 10) {
        this.hostBdAddr = p.slice(4, 10);
        this.cb.onPacket('IN', 'HCI', '0x1009', `Host BD_ADDR: ${formatBdAddr(this.hostBdAddr)}`, formatHex(p.slice(4, 10)));
      } else if (opcode === HCI.READ_LOCAL_VERSION && status === 0 && p.length >= 5) {
        this.hciVersion = `HCI v${p[4]}`;
      }
      return;
    }

    if (code === EVT.INQUIRY_COMPLETE) {
      this.cb.onScanState(false);
      this.cb.onPacket('IN', 'HCI', 'EVT:01', 'Inquiry complete', formatHex(p));
      return;
    }

    if (code === EVT.INQUIRY_RESULT || code === EVT.INQUIRY_RESULT_RSSI || code === EVT.EXTENDED_INQUIRY_RESULT) {
      const count = p[0] ?? 0;
      for (let i = 0; i < count; i++) {
        if (code === EVT.EXTENDED_INQUIRY_RESULT && p.length >= 15) {
          const bdAddr = formatBdAddr(p, 1);
          const cod = formatHex(p.slice(9, 12));
          const rssi = p[14] > 127 ? p[14] - 256 : p[14];
          let name = '';
          // Parse EIR LTV structures starting at index 15
          let idx = 15;
          while (idx < p.length) {
            const len = p[idx];
            if (len === 0 || idx + len >= p.length) break;
            const eirType = p[idx + 1];
            if (eirType === 0x08 || eirType === 0x09) {
              name = new TextDecoder().decode(p.slice(idx + 2, idx + 1 + len));
            }
            idx += len + 1;
          }
          const prev = this.discovered.get(bdAddr);
          const finalName = name || prev?.name || 'Bluetooth Device';
          this.discovered.set(bdAddr, {
            bdAddr,
            name: finalName,
            rssi,
            classOfDevice: cod,
            isNintendo: isNintendoDevice(bdAddr, finalName),
            lastSeen: Date.now(),
          });
        } else if (p.length >= 7) {
          const bdAddr = formatBdAddr(p, 1 + i * 6);
          const prev = this.discovered.get(bdAddr);
          this.discovered.set(bdAddr, {
            bdAddr,
            name: prev?.name || 'Bluetooth Device',
            rssi: prev?.rssi ?? -65,
            classOfDevice: prev?.classOfDevice || '00 25 04',
            isNintendo: isNintendoDevice(bdAddr, prev?.name || ''),
            lastSeen: Date.now(),
          });
          if (!prev) {
            // Request friendly remote name
            const req = new Uint8Array(10);
            req.set(parseBdAddrLE(bdAddr), 0);
            req[6] = 0x01;
            this.sendHciCmd(HCI.REMOTE_NAME_REQ, req, `Remote Name ${bdAddr}`).catch(() => {});
          }
        }
      }
      this.cb.onDiscoveredDevices(Array.from(this.discovered.values()).sort((a, b) => Number(b.isNintendo) - Number(a.isNintendo) || b.rssi - a.rssi));
      return;
    }

    if (code === EVT.REMOTE_NAME_COMPLETE && p.length >= 7 && p[0] === 0) {
      const bdAddr = formatBdAddr(p, 1);
      const rawName = p.slice(7);
      const nul = rawName.indexOf(0);
      const name = new TextDecoder().decode(nul >= 0 ? rawName.slice(0, nul) : rawName);
      const prev = this.discovered.get(bdAddr);
      if (prev) {
        prev.name = name || prev.name;
        prev.isNintendo = isNintendoDevice(bdAddr, prev.name);
        this.cb.onDiscoveredDevices(Array.from(this.discovered.values()).sort((a, b) => Number(b.isNintendo) - Number(a.isNintendo) || b.rssi - a.rssi));
      }
      return;
    }

    if (code === EVT.PIN_CODE_REQ && p.length >= 6) {
      // Standard Wii Remote PIN for host-initiated pairing (1+2 mode) is host BD_ADDR in reverse byte order (already LE in hostBdAddr)
      const peer = p.slice(0, 6);
      const reply = new Uint8Array(23);
      reply.set(peer, 0);
      reply[6] = 6;
      reply.set(this.hostBdAddr, 7);
      this.sendHciCmd(HCI.PIN_CODE_REPLY, reply, `PIN Code Reply (${formatBdAddr(peer)})`).catch(() => {});
      return;
    }

    if (code === EVT.LINK_KEY_REQ && p.length >= 6) {
      const peer = p.slice(0, 6);
      this.sendHciCmd(HCI.LINK_KEY_NEG_REPLY, peer, 'Link Key Negative Reply (Force Fresh PIN)').catch(() => {});
      return;
    }

    if (code === EVT.CONNECTION_COMPLETE && p.length >= 11) {
      const status = p[0];
      if (status !== 0) {
        this.cb.onPacket('SYS', 'HCI', 'ERR', `HCI Connection failed (status 0x${status.toString(16)})`, formatHex(p));
        return;
      }
      this.connHandle = p[1] | ((p[2] & 0x0f) << 8);
      this.activeBdAddr = formatBdAddr(p, 3);
      this.cb.onPacket('IN', 'HCI', 'EVT:03', `ACL Connected (${this.activeBdAddr}, handle 0x${this.connHandle.toString(16)})`, formatHex(p));
      // Open L2CAP HID Control channel (PSM 0x0011)
      this.requestL2capChannel(PSM_HID_CTRL, this.localCtrlCid, 'L2CAP Connect HID Control (PSM 0x11)');
      return;
    }

    if (code === EVT.DISCONNECTION_COMPLETE) {
      this.connHandle = 0;
      this.ctrlConnected = false;
      this.intrConnected = false;
      this.cb.onDisconnect('Wii Remote disconnected (HCI link lost)');
    }
  }

  private requestL2capChannel(psm: number, scid: number, label: string): void {
    const data = new Uint8Array([psm & 0xff, (psm >> 8) & 0xff, scid & 0xff, (scid >> 8) & 0xff]);
    this.sendL2capSig(L2CAP_CONN_REQ, this.nextSigId++, data, label).catch(() => {});
  }

  private appendAndParseAcl(chunk: Uint8Array): void {
    const merged = new Uint8Array(this.aclBuffer.length + chunk.length);
    merged.set(this.aclBuffer, 0);
    merged.set(chunk, this.aclBuffer.length);
    this.aclBuffer = merged;

    while (this.aclBuffer.length >= 8) {
      const aclLen = this.aclBuffer[2] | (this.aclBuffer[3] << 8);
      if (this.aclBuffer.length < 4 + aclLen) break;
      const l2capLen = this.aclBuffer[4] | (this.aclBuffer[5] << 8);
      const cid = this.aclBuffer[6] | (this.aclBuffer[7] << 8);
      const payload = this.aclBuffer.slice(8, 8 + l2capLen);
      this.aclBuffer = this.aclBuffer.slice(4 + aclLen);
      this.handleL2cap(cid, payload);
    }
  }

  private handleL2cap(cid: number, payload: Uint8Array): void {
    if (cid === L2CAP_SIG_CID && payload.length >= 4) {
      const code = payload[0];
      const id = payload[1];
      const data = payload.slice(4);

      if (code === L2CAP_CONN_RSP && data.length >= 8) {
        const dcid = data[0] | (data[1] << 8);
        const scid = data[2] | (data[3] << 8);
        const result = data[4] | (data[5] << 8);
        if (result === 0) {
          if (scid === this.localCtrlCid) {
            this.remoteCtrlCid = dcid;
            this.sendL2capSig(L2CAP_CFG_REQ, this.nextSigId++, new Uint8Array([dcid & 0xff, (dcid >> 8) & 0xff, 0, 0]), 'L2CAP Config HID Ctrl').catch(() => {});
          } else if (scid === this.localIntrCid) {
            this.remoteIntrCid = dcid;
            this.sendL2capSig(L2CAP_CFG_REQ, this.nextSigId++, new Uint8Array([dcid & 0xff, (dcid >> 8) & 0xff, 0, 0]), 'L2CAP Config HID Intr').catch(() => {});
          }
        }
      } else if (code === L2CAP_CFG_REQ && data.length >= 4) {
        const dcid = data[0] | (data[1] << 8);
        const peerCid = dcid === this.localCtrlCid ? this.remoteCtrlCid : this.remoteIntrCid;
        if (peerCid) {
          this.sendL2capSig(L2CAP_CFG_RSP, id, new Uint8Array([peerCid & 0xff, (peerCid >> 8) & 0xff, 0, 0, 0, 0]), 'L2CAP Config OK').catch(() => {});
        }
      } else if (code === L2CAP_CFG_RSP && data.length >= 6) {
        const scid = data[0] | (data[1] << 8);
        if (scid === this.localCtrlCid && !this.ctrlConnected) {
          this.ctrlConnected = true;
          // Open HID Interrupt channel (PSM 0x0013)
          this.requestL2capChannel(PSM_HID_INTR, this.localIntrCid, 'L2CAP Connect HID Interrupt (PSM 0x13)');
        } else if (scid === this.localIntrCid && !this.intrConnected) {
          this.intrConnected = true;
          this.onHidChannelReady();
        }
      } else if (code === L2CAP_DISCONN_REQ && data.length >= 4) {
        this.sendL2capSig(L2CAP_DISCONN_RSP, id, data.slice(0, 4), 'L2CAP Disconnect Rsp').catch(() => {});
        this.cb.onDisconnect('Remote closed L2CAP HID channel');
      }
      return;
    }

    // Incoming HID Interrupt report: 0xA1 (DATA | INPUT) followed by report ID & payload
    if (cid === this.localIntrCid && payload.length >= 2 && payload[0] === 0xa1) {
      const reportId = payload[1];
      const bytes = payload.slice(2);
      this.cb.onPacket(
        'IN',
        'HID',
        formatHexByte(reportId),
        describeReportId(reportId),
        `${reportId.toString(16).toUpperCase().padStart(2, '0')} ${formatHex(bytes.slice(0, 12))}`
      );

      if (reportId === HID_REPORTS.IN_STATUS && bytes.length >= 6) {
        this.cb.onInputState({ buttons: parseCoreButtons(bytes[0], bytes[1]) });
        this.cb.onStatus(parseStatusReport(bytes));
      } else if (reportId === HID_REPORTS.IN_MEM_READ && bytes.length >= 12) {
        const addr = (bytes[3] << 8) | bytes[4];
        if (addr === 0x0016) {
          const cal = parseCalibrationBlock(bytes.slice(5, 13));
          if (cal) this.cb.onCalibration(cal);
        }
      } else if (reportId === HID_REPORTS.IN_BTN && bytes.length >= 2) {
        this.cb.onInputState({ buttons: parseCoreButtons(bytes[0], bytes[1]) });
      } else if (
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
    }
  }

  private async onHidChannelReady(): Promise<void> {
    const devMeta = this.discovered.get(this.activeBdAddr);
    this.cb.onDeviceInfo({
      name: devMeta?.name || 'Nintendo Wii Remote',
      vendorId: 0x057e,
      productId: /TR/i.test(devMeta?.name || '') ? 0x0330 : 0x0306,
      model: /TR/i.test(devMeta?.name || '') ? 'RVL-CNT-01-TR' : 'RVL-CNT-01',
      bdAddr: this.activeBdAddr,
      dongleName: this.device?.productName || 'WinUSB BT Adapter',
      hciVersion: this.hciVersion,
    });

    await this.setLeds([true, false, false, false]);
    await this.setReportMode(this.reportMode);
    await this.requestStatus();
    await this.readCalibration();
  }

  public async sendHidOutput(reportId: number, payload: Uint8Array): Promise<void> {
    if (!this.intrConnected || !this.remoteIntrCid) return;
    const frame = new Uint8Array(2 + payload.length);
    frame[0] = 0xa2; // HID DATA | OUTPUT
    frame[1] = reportId;
    frame.set(payload, 2);
    await this.sendAcl(this.remoteIntrCid, frame, describeReportId(reportId));
  }

  public async setLeds(leds: boolean[]): Promise<void> {
    this.leds = [...leds];
    await this.sendHidOutput(HID_REPORTS.OUT_LEDS, buildLedRumblePayload(this.leds, this.rumble));
  }

  public async setRumble(active: boolean): Promise<void> {
    this.rumble = active;
    await this.sendHidOutput(HID_REPORTS.OUT_LEDS, buildLedRumblePayload(this.leds, this.rumble));
  }

  public async setReportMode(mode: ReportMode): Promise<void> {
    this.reportMode = mode;
    await this.sendHidOutput(HID_REPORTS.OUT_REPORT_MODE, buildReportModePayload(mode, true, this.rumble));
  }

  public async requestStatus(): Promise<void> {
    await this.sendHidOutput(HID_REPORTS.OUT_STATUS_REQ, buildStatusRequestPayload(this.rumble));
  }

  public async readCalibration(): Promise<void> {
    await this.sendHidOutput(HID_REPORTS.OUT_MEM_READ, buildMemoryReadPayload(0x0016, 8, false, this.rumble));
  }

  public async disconnect(): Promise<void> {
    this.running = false;
    if (this.device && this.connHandle) {
      try {
        const params = new Uint8Array([this.connHandle & 0xff, (this.connHandle >> 8) & 0xff, 0x13]);
        await this.sendHciCmd(HCI.DISCONNECT, params, 'HCI Disconnect');
      } catch {
        // Ignore teardown errors
      }
    }
    if (this.device && this.device.opened) {
      try {
        await this.device.close();
      } catch {
        // Ignore close errors
      }
    }
    this.device = null;
    this.connHandle = 0;
    this.ctrlConnected = false;
    this.intrConnected = false;
    this.cb.onScanState(false);
    this.cb.onDisconnect('WebUSB Bluetooth dongle closed');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }
}
