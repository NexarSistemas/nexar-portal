const signature = [137, 80, 78, 71, 13, 10, 26, 10];
export const logoLimit = 1048576;
export const logoDimension = 512;

function validCrc(view, bytes, start, end) {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0 === view.getUint32(end);
}

export async function validLogo(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 57 || bytes.length > logoLimit ||
      !signature.every((value, index) => bytes[index] === value)) return false;

  const view = new DataView(buffer);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const channels = ({ 2: 3, 6: 4 })[bytes[25]];
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 ||
      width < 1 || height < 1 || width > logoDimension || height > logoDimension ||
      bytes[24] !== 8 || !channels || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0 ||
      !validCrc(view, bytes, 12, 29)) return false;

  const data = [];
  let offset = 33;
  while (offset <= bytes.length - 12) {
    const size = view.getUint32(offset);
    const type = view.getUint32(offset + 4);
    if (size > bytes.length - offset - 12) return false;
    const next = offset + size + 12;
    if (!validCrc(view, bytes, offset + 4, next - 4)) return false;
    if (type === 0x49444154) data.push(bytes.subarray(offset + 8, offset + 8 + size));
    if (type === 0x49454e44) {
      if (size !== 0 || next !== bytes.length || !data.length) return false;
      const reader = new Blob(data).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
      const rowSize = width * channels + 1;
      const expected = rowSize * height;
      let total = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return total === expected;
          if (total + value.length > expected) return false;
          for (let i = (rowSize - total % rowSize) % rowSize; i < value.length; i += rowSize) {
            if (value[i] > 4) return false;
          }
          total += value.length;
        }
      } catch {
        return false;
      } finally {
        await reader.cancel().catch(() => {});
      }
    }
    offset = next;
  }
  return false;
}
