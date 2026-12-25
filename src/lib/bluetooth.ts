export const FTMS_SVC = 0x1826;
export const FTMS_DATA = 0x2ad2;
export const FTMS_CTRL = 0x2ad9;

export const HR_SVC = 0x180d;
export const HR_MEAS = 0x2a37;

export const CSC_SVC = 0x1816;
export const CSC_MEAS = 0x2a5b;

export interface ParsedFtmsPacket {
  cadence?: number;
  power?: number;
}

export function parseFtmsData(dv: DataView): ParsedFtmsPacket {
  if (!dv || dv.byteLength < 2) return {};
  const flags = dv.getUint16(0, true);
  let offset = 2;
  const out: ParsedFtmsPacket = {};

  // Bit 0 inverted: 0 means Instantaneous Speed IS present
  if (!(flags & 0x0001)) offset += 2;
  if (flags & 0x0002) offset += 2; // Avg Speed
  if (flags & 0x0004) {
    if (offset + 2 <= dv.byteLength) {
      out.cadence = Math.round(dv.getUint16(offset, true) * 0.5);
    }
    offset += 2;
  }
  if (flags & 0x0008) offset += 2; // Avg Cadence
  if (flags & 0x0010) offset += 3; // Total Distance (uint24)
  if (flags & 0x0020) offset += 2; // Resistance Level
  if (flags & 0x0040) {
    if (offset + 2 <= dv.byteLength) {
      out.power = Math.max(0, dv.getInt16(offset, true));
    }
  }
  return out;
}

export function parseHrData(dv: DataView): number | null {
  if (!dv || dv.byteLength < 2) return null;
  const flags = dv.getUint8(0);
  return flags & 0x01 ? dv.getUint16(1, true) : dv.getUint8(1);
}

export interface CscPrevState {
  prevRevs: number | null;
  prevTime: number | null;
}

export function parseCscData(
  dv: DataView,
  prev: CscPrevState
): { rpm: number | null; next: CscPrevState } {
  if (!dv || dv.byteLength < 1) return { rpm: null, next: prev };
  const flags = dv.getUint8(0);
  let offset = 1;
  if (flags & 0x01) offset += 6; // Wheel rev data present
  if (!(flags & 0x02) || offset + 4 > dv.byteLength) {
    return { rpm: null, next: prev };
  }

  const cumRevs = dv.getUint16(offset, true);
  const lastTime = dv.getUint16(offset + 2, true); // 1/1024 s
  let rpm: number | null = null;

  if (prev.prevRevs !== null && prev.prevTime !== null) {
    const deltaRevs = (cumRevs - prev.prevRevs + 65536) % 65536;
    const deltaTime = (lastTime - prev.prevTime + 65536) % 65536;
    if (deltaRevs > 0 && deltaTime > 0) {
      const calc = Math.round((deltaRevs / (deltaTime / 1024)) * 60);
      rpm = Math.max(0, Math.min(220, calc));
    }
  }

  return {
    rpm,
    next: { prevRevs: cumRevs, prevTime: lastTime },
  };
}

export function buildTargetPowerCommand(watts: number): Uint8Array<ArrayBuffer> {
  const w = Math.max(30, Math.min(600, Math.round(watts)));
  const buf = new ArrayBuffer(3);
  const view = new Uint8Array(buf);
  view[0] = 0x05;
  view[1] = w & 0xff;
  view[2] = (w >> 8) & 0xff;
  return view;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
