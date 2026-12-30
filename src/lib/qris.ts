/**
 * CRC16-CCITT checksum used by EMVCo/QRIS payloads.
 * The calculation follows the CRC16-CCITT algorithm supplied for this integration.
 */
export function calculateCRC16(str: string): string {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface FeeOption {
  type: 'fixed' | 'percent';
  value: number;
}

/**
 * Converts a merchant-provided static QRIS payload into an amount-specific payload.
 * This only creates the EMVCo payload; it does not contact a payment acquirer or
 * independently verify settlement.
 */
export function generateDynamicQRIS(
  staticQris: string,
  amount: number,
  fee?: FeeOption
): string {
  const cleanQris = staticQris.trim();
  if (cleanQris.length < 20) {
    throw new Error('String QRIS statis tidak valid.');
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Nominal QRIS harus lebih besar dari nol.');
  }

  let qris = cleanQris.slice(0, -4);
  qris = qris.replace('010211', '010212');

  const parts = qris.split('5802ID');
  if (parts.length !== 2) {
    throw new Error('Format QRIS tidak valid (tag 5802ID tidak ditemukan).');
  }

  const amountStr = Math.round(amount).toString();
  const amountTag = `54${amountStr.length.toString().padStart(2, '0')}${amountStr}`;

  let feeTag = '';
  if (fee && fee.value > 0) {
    const feeValStr = fee.value.toString();
    const feeLen = feeValStr.length.toString().padStart(2, '0');
    if (fee.type === 'fixed') {
      feeTag = `55020256${feeLen}${feeValStr}`;
    } else if (fee.type === 'percent') {
      feeTag = `55020357${feeLen}${feeValStr}`;
    }
  }

  const payloadWithoutCRC = `${parts[0]}${amountTag}${feeTag}5802ID${parts[1]}`;
  const newCRC = calculateCRC16(payloadWithoutCRC);
  return `${payloadWithoutCRC}${newCRC}`;
}
