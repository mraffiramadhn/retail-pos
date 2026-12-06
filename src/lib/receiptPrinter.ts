import { Capacitor } from '@capacitor/core'
import { BluetoothClassic } from '@nosslabs/bluetooth-classic'

export type ReceiptFormat={storeName:string;storeAddress:string;storePhone:string;title:string;footer:string;showTransactionCode:boolean;showReceiptNumber:boolean;showDateTime:boolean;showCashier:boolean;showItems:boolean;showPaymentMethod:boolean;showPaid:boolean;showChange:boolean;fontSize:'small'|'normal'|'large';alignment:'left'|'center'}
export const defaultReceiptFormat:ReceiptFormat={storeName:'RamaSpace Retail',storeAddress:'',storePhone:'',title:'STRUK PEMBELIAN',footer:'Terima kasih telah berbelanja!\nSimpan struk ini.',showTransactionCode:true,showReceiptNumber:true,showDateTime:true,showCashier:true,showItems:true,showPaymentMethod:true,showPaid:true,showChange:true,fontSize:'normal',alignment:'center'}
export type PrinterConfig={name:string;address:string;paperWidth:58|80;receipt:ReceiptFormat}
export type SaleReceipt = {
  transaction_code: string; receipt_number: string; completed_at: string; total: number
  received: number; change: number; payment_method: string
  items: { product: { name: string; selling_price: number }; variant: { name: string; extra_price: number } | null; quantity: number }[]
}

const STORAGE_KEY = 'retail-pos-bluetooth-printer'
const RECEIPT_FORMAT_KEY = 'retail-pos-receipt-format'
const normalizeConfig=(v:any):PrinterConfig=>({...v,paperWidth:v?.paperWidth===80?80:58,receipt:{...defaultReceiptFormat,...(v?.receipt||{})}})
export const getSavedPrinter=():PrinterConfig|null=>{try{const raw=localStorage.getItem(STORAGE_KEY);if(!raw)return null;const config=normalizeConfig(JSON.parse(raw));const format=localStorage.getItem(RECEIPT_FORMAT_KEY);return format?{...config,receipt:{...config.receipt,...JSON.parse(format)}}:config}catch{return null}}
export const savePrinter=(config:PrinterConfig)=>localStorage.setItem(STORAGE_KEY,JSON.stringify(normalizeConfig(config)))
export const getSavedReceiptFormat=():ReceiptFormat=>{try{const raw=localStorage.getItem(RECEIPT_FORMAT_KEY);return raw?{...defaultReceiptFormat,...JSON.parse(raw)}:({...defaultReceiptFormat,...getSavedPrinter()?.receipt})}catch{return {...defaultReceiptFormat}}}
export const saveReceiptFormat=(format:ReceiptFormat)=>localStorage.setItem(RECEIPT_FORMAT_KEY,JSON.stringify({...defaultReceiptFormat,...format}))
export const isNativePrinterAvailable = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'

const ascii = (value: string) => {
  const normalized = value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[×]/g, 'x').replace(/[–—]/g, '-').replace(/[•]/g, '-')
    .replace(/[^\x20-\x7E\r\n]/g, '?')
  return Array.from(new TextEncoder().encode(normalized))
}
const money = (value: number) => 'Rp' + Math.round(Number(value || 0)).toLocaleString('id-ID')
const fit = (value: string, width: number) => ascii(value).length > width ? value.slice(0, width) : value
const line = (left: string, right: string, width: number) => {
  const a = fit(left, width); const b = fit(right, width)
  return a + ' '.repeat(Math.max(1, width - ascii(a).length - ascii(b).length)) + b
}
const command = (...bytes: number[]) => bytes

function buildSaleBytes(sale:SaleReceipt,cashier:string,config:PrinterConfig){
 const width=config.paperWidth===58?32:48,f={...defaultReceiptFormat,...(config.receipt||{})}
 const out:number[]=[...command(0x1b,0x40),...command(0x1b,0x74,0),...command(0x1d,0x21,f.fontSize==='large'?0x11:f.fontSize==='small'?0:0),...command(0x1b,0x61,f.alignment==='center'?1:0)]
 if(f.storeName.trim())out.push(...command(0x1b,0x45,1),...ascii(f.storeName.trim()+'\n'),...command(0x1b,0x45,0))
 if(f.storeAddress.trim())out.push(...ascii(f.storeAddress.trim()+'\n'))
 if(f.storePhone.trim())out.push(...ascii('Telp: '+f.storePhone.trim()+'\n'))
 if(f.title.trim())out.push(...ascii(f.title.trim()+'\n'))
 out.push(...ascii('='.repeat(width)+'\n'),...command(0x1b,0x61,0))
 if(f.showTransactionCode)out.push(...ascii('ID: '+sale.transaction_code+'\n'))
 if(f.showReceiptNumber)out.push(...ascii('No: '+(sale.receipt_number||sale.transaction_code)+'\n'))
 if(f.showDateTime)out.push(...ascii('Waktu: '+new Date(sale.completed_at).toLocaleString('id-ID')+'\n'))
 if(f.showCashier)out.push(...ascii('Kasir: '+cashier+'\n'))
 out.push(...ascii('-'.repeat(width)+'\n'))
 if(f.showItems)for(const item of sale.items){const name=item.product.name+(item.variant?' / '+item.variant.name:'');out.push(...ascii(name+'\n'));const unit=Number(item.product.selling_price)+Number(item.variant?.extra_price||0);out.push(...ascii(line(item.quantity+' x '+money(unit),money(unit*item.quantity),width)+'\n'))}
 if(f.showItems)out.push(...ascii('-'.repeat(width)+'\n'))
 out.push(...command(0x1b,0x45,1),...ascii(line('TOTAL',money(sale.total),width)+'\n'),...command(0x1b,0x45,0))
 if(f.showPaymentMethod)out.push(...ascii(line('Metode',sale.payment_method==='qris'?'QRIS':'Tunai',width)+'\n'))
 if(f.showPaid)out.push(...ascii(line('Dibayar',money(sale.received),width)+'\n'))
 if(f.showChange&&sale.payment_method==='cash')out.push(...ascii(line('Kembalian',money(sale.change),width)+'\n'))
 if(f.footer.trim()){out.push(...ascii('\n'),...command(0x1b,0x61,1));for(const row of f.footer.split('\n'))if(row.trim())out.push(...ascii(row.trim()+'\n'))}
 out.push(...ascii('\n\n\n'),...command(0x1d,0x56,0));return out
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
  await sendBytes(config, buildSaleBytes(sale, cashier, config))
}

export async function printTestReceipt(config:PrinterConfig){
 const width=config.paperWidth===58?32:48,f={...defaultReceiptFormat,...(config.receipt||{})}
 const bytes=[...command(0x1b,0x40),...command(0x1d,0x21,f.fontSize==='large'?0x11:f.fontSize==='small'?0:0),...command(0x1b,0x61,f.alignment==='center'?1:0),...command(0x1b,0x45,1),...ascii((f.storeName.trim()||'RamaSpace Retail')+'\n'),...command(0x1b,0x45,0),...(f.storeAddress.trim()?ascii(f.storeAddress.trim()+'\n'):[]),...(f.storePhone.trim()?ascii('Telp: '+f.storePhone.trim()+'\n'):[]),...ascii((f.title.trim()||'TES KONEKSI PRINTER')+'\n'),...command(0x1b,0x61,0),...ascii('-'.repeat(width)+'\n'),...ascii('Bluetooth Classic / ESC-POS\n'),...ascii('Kertas '+config.paperWidth+' mm\n'),...command(0x1b,0x61,1),...ascii('Printer siap digunakan.\n\n\n'),...command(0x1d,0x56,0)]
 await sendBytes(config,bytes)
}
