/**
 * CRC16-CCITT-FALSE checksum used by EMVCo/QRIS payloads.
 */
export function calculateCRC16(str: string): string {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0
        ? ((crc << 1) ^ 0x1021) & 0xFFFF
        : (crc << 1) & 0xFFFF;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface FeeOption {
  type: 'fixed' | 'percent';
  value: number;
}

/**
 * Converts a merchant-provided static QRIS payload into an amount-specific
 * EMVCo payload. This does not contact an acquirer or verify settlement.
 */
export function generateDynamicQRIS(
  staticQris: string,
  amount: number,
  fee?: FeeOption
): string {
  const cleanQris = staticQris.trim();
  if (cleanQris.length < 24 || !cleanQris.endsWith(cleanQris.slice(-8))) {
    throw new Error('String QRIS statis tidak valid.');
  }
  if (!/^6304[0-9A-Fa-f]{4}$/.test(cleanQris.slice(-8))) {
    throw new Error('Format QRIS tidak valid: tag CRC 6304 tidak ditemukan.');
  }
  if (calculateCRC16(cleanQris.slice(0, -4)) !== cleanQris.slice(-4).toUpperCase()) {
    throw new Error('CRC QRIS statis tidak valid. Periksa kembali payload merchant.');
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal QRIS harus lebih besar dari nol.');
  }

  let qris = cleanQris.slice(0, -8);
  if (!qris.includes('010211')) {
    throw new Error('QRIS sumber bukan QRIS statis (010211 tidak ditemukan).');
  }
  qris = qris.replace('010211', '010212');

  const parts = qris.split('5802ID');
  if (parts.length !== 2) {
    throw new Error('Format QRIS tidak valid (tag 5802ID tidak ditemukan).');
  }

  const amountStr = Math.round(amount).toString();
  if (amountStr.length > 13) {
    throw new Error('Nominal QRIS melebihi batas panjang field EMV.');
  }
  const amountTag = `54${amountStr.length.toString().padStart(2, '0')}${amountStr}`;

  let feeTag = '';
  if (fee && Number.isFinite(fee.value) && fee.value > 0) {
    const feeValStr = fee.value.toString();
    const feeLen = feeValStr.length.toString().padStart(2, '0');
    if (fee.type === 'fixed') {
      feeTag = `55020256${feeLen}${feeValStr}`;
    } else if (fee.type === 'percent') {
      feeTag = `55020357${feeLen}${feeValStr}`;
    }
  }

  // CRC tag 63 with length 04 must be the final field before its checksum.
  const payloadWithoutCRC = `${parts[0]}${amountTag}${feeTag}5802ID${parts[1]}6304`;
  return `${payloadWithoutCRC}${calculateCRC16(payloadWithoutCRC)}`;
}
