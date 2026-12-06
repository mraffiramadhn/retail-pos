import { Capacitor } from '@capacitor/core'
import { BluetoothClassic } from '@nossdev/bluetooth-classic'

export type PrinterConfig = { name: string; address: string; paperWidth: 58 | 80 }
export type SaleReceipt = {
  transaction_code: string; receipt_number: string; completed_at: string; total: number
  received: number; change: number; payment_method: string
  items: { product: { name: string; selling_price: number }; variant: { name: string; extra_price: number } | null; quantity: number }[]
}

const STORAGE_KEY = 'retail-pos-bluetooth-printer'
export const getSavedPrinter = (): PrinterConfig | null => {
  try { const raw = localStorage.getItem(STORAGE_KEY); return raw ? JSON.parse(raw) as PrinterConfig : null } catch { return null }
}
export const savePrinter = (config: PrinterConfig) => localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
export const isNativePrinterAvailable = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

const ascii = (value: string) => {
  const normalized = value.normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '')
    .replace(/[×]/g, 'x').replace(/[–—]/g, '-').replace(/[•]/g, '-')
    .replace(/[^\\x20-\\x7E\\r\\n]/g, '?')
  return Array.from(new TextEncoder().encode(normalized))
}
const money = (value: number) => 'Rp' + Math.round(Number(value || 0)).toLocaleString('id-ID')
const fit = (value: string, width: number) => ascii(value).length > width ? value.slice(0, width) : value
const line = (left: string, right: string, width: number) => {
  const a = fit(left, width); const b = fit(right, width)
  return a + ' '.repeat(Math.max(1, width - ascii(a).length - ascii(b).length)) + b
}
const command = (...bytes: number[]) => bytes

function buildSaleBytes(sale: SaleReceipt, cashier: string, paperWidth: 58 | 80) {
  const width = paperWidth === 58 ? 32 : 48
  const out: number[] = [ ...command(0x1b,0x40), ...command(0x1b,0x74,0), ...command(0x1b,0x61,1), ...command(0x1b,0x45,1), ...ascii('RamaSpace Retail\\n'), ...command(0x1b,0x45,0), ...ascii('STRUK PEMBELIAN\\n'), ...ascii('='.repeat(width)+'\\n'), ...command(0x1b,0x61,0) ]
  out.push(...ascii('ID: '+sale.transaction_code+'\\n'))
  out.push(...ascii('No: '+(sale.receipt_number || sale.transaction_code)+'\\n'))
  out.push(...ascii('Waktu: '+new Date(sale.completed_at).toLocaleString('id-ID')+'\\n'))
  out.push(...ascii('Kasir: '+cashier+'\\n'))
  out.push(...ascii('-'.repeat(width)+'\\n'))
  for (const item of sale.items) {
    const name = item.product.name + (item.variant ? ' / '+item.variant.name : '')
    out.push(...ascii(name+'\\n'))
    const unit = Number(item.product.selling_price) + Number(item.variant?.extra_price || 0)
    out.push(...ascii(line(item.quantity+' x '+money(unit), money(unit*item.quantity), width)+'\\n'))
  }
  out.push(...ascii('-'.repeat(width)+'\\n'))
  out.push(...command(0x1b,0x45,1), ...ascii(line('TOTAL',money(sale.total),width)+'\\n'), ...command(0x1b,0x45,0))
  out.push(...ascii(line('Metode',sale.payment_method==='qris'?'QRIS':'Tunai',width)+'\\n'))
  out.push(...ascii(line('Dibayar',money(sale.received),width)+'\\n'))
  if (sale.payment_method === 'cash') out.push(...ascii(line('Kembalian',money(sale.change),width)+'\\n'))
  out.push(...ascii('\\n'), ...command(0x1b,0x61,1), ...ascii('Terima kasih telah berbelanja!\\n'), ...ascii('Simpan struk ini.\\n\\n\\n'), ...command(0x1d,0x56,0))
  return out
}

async function sendBytes(config: PrinterConfig, bytes: number[]) {
  if (!isNativePrinterAvailable()) throw new Error('Cetak Bluetooth hanya tersedia melalui aplikasi Android Retail POS. Buka website ini di browser tidak dapat mengakses Bluetooth Classic.')
  const permission = await BluetoothClassic.requestPermissions()
  if (permission.status !== 'granted') throw new Error('Izin Bluetooth belum diberikan. Izinkan akses Bluetooth untuk Retail POS di Android.')
  const state = await BluetoothClassic.isEnabled()
  if (!state.enabled) {
    const enabled = await BluetoothClassic.enable()
    if (!enabled.enabled) throw new Error('Bluetooth belum aktif. Aktifkan Bluetooth Android lalu coba lagi.')
  }
  await BluetoothClassic.connect({ address: config.address })
  try { await BluetoothClassic.write({ data: bytes }) }
  finally { await BluetoothClassic.disconnect().catch(() => undefined) }
}

export async function printSaleReceipt(sale: SaleReceipt, cashier: string, config: PrinterConfig) {
  await sendBytes(config, buildSaleBytes(sale, cashier, config.paperWidth))
}

export async function printTestReceipt(config: PrinterConfig) {
  const width = config.paperWidth === 58 ? 32 : 48
  const bytes = [ ...command(0x1b,0x40), ...command(0x1b,0x61,1), ...command(0x1b,0x45,1), ...ascii('RamaSpace Retail\\n'), ...command(0x1b,0x45,0), ...ascii('TES KONEKSI PRINTER\\n'), ...ascii('Bluetooth Classic / ESC-POS\\n'), ...ascii('Kertas '+config.paperWidth+' mm\\n'), ...ascii('-'.repeat(width)+'\\n'), ...ascii('Printer siap digunakan.\\n\\n\\n'), ...command(0x1d,0x56,0) ]
  await sendBytes(config, bytes)
}
