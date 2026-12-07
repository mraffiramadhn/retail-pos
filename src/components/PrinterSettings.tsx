import { useState } from 'react'
import { Bluetooth, Check, LoaderCircle, Printer, RefreshCw, X } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { BluetoothClassic, type BluetoothDevice } from '@nosslabs/bluetooth-classic'
import { defaultReceiptFormat, getSavedPrinter, getSavedReceiptFormat, printTestReceipt, savePrinter, saveReceiptFormat, type PrinterConfig, type ReceiptFormat } from '../lib/receiptPrinter'

type Props={onClose:()=>void;onSaved:(config:PrinterConfig)=>void;onReceiptFormatSaved:(format:ReceiptFormat)=>Promise<void>;storeName:string;storeAddress:string;storePhone:string}
const toggles:{key:keyof Pick<ReceiptFormat,'showTransactionCode'|'showReceiptNumber'|'showDateTime'|'showCashier'|'showItems'|'showPaymentMethod'|'showPaid'|'showChange'>;label:string}[]=[
 {key:'showTransactionCode',label:'ID transaksi'},{key:'showReceiptNumber',label:'Nomor struk'},
 {key:'showDateTime',label:'Tanggal dan waktu'},{key:'showCashier',label:'Nama kasir'},
 {key:'showItems',label:'Daftar produk dan harga'},{key:'showPaymentMethod',label:'Metode pembayaran'},
 {key:'showPaid',label:'Nominal dibayar'},{key:'showChange',label:'Uang kembalian'}
]
export function PrinterSettings({onClose,onSaved,onReceiptFormatSaved,storeName,storeAddress,storePhone}:Props){
 const nativeAndroid=Capacitor.isNativePlatform()&&Capacitor.getPlatform()==='android'
 const saved=getSavedPrinter()
 const [devices,setDevices]=useState<BluetoothDevice[]>([])
 const [selected,setSelected]=useState<BluetoothDevice|null>(null)
 const [paperWidth,setPaperWidth]=useState<58|80>(saved?.paperWidth||58)
 const [receipt,setReceipt]=useState<ReceiptFormat>({...defaultReceiptFormat,...getSavedReceiptFormat()})
 const [scanning,setScanning]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[showPreview,setShowPreview]=useState(false)
 function change<K extends keyof ReceiptFormat>(key:K,value:ReceiptFormat[K]){setReceipt(v=>({...v,[key]:value}))}
 async function scanDevices(){
  if(!nativeAndroid)return
  setScanning(true);setMessage('Meminta izin Bluetooth…')
  try{
   const permission=await BluetoothClassic.requestPermissions()
   if(permission.status!=='granted')throw new Error('Izin Bluetooth ditolak. Aktifkan izin Bluetooth di pengaturan Android.')
   const state=await BluetoothClassic.isEnabled()
   if(!state.enabled){const enabled=await BluetoothClassic.enable();if(!enabled.enabled)throw new Error('Bluetooth belum aktif.')}
   setMessage('Mencari perangkat Bluetooth…')
   const result=await BluetoothClassic.scan({duration:8000})
   const printers=result.devices.filter(d=>d.type==='classic'||d.type==='dual'||d.type==='unknown')
   setDevices(printers)
   const previous=printers.find(d=>d.address===saved?.address);if(previous)setSelected(previous)
   setMessage(printers.length?'Pilih printer yang ingin digunakan.':'Belum menemukan printer. Pastikan printer menyala dan sudah dipasangkan melalui pengaturan Bluetooth Android.')
  }catch(e){setMessage(e instanceof Error?e.message:'Gagal mencari perangkat Bluetooth.')}finally{setScanning(false)}
 }
 async function pairDevice(device:BluetoothDevice){
  setBusy(true);setMessage('Mengirim permintaan pairing ke Android…')
  try{await BluetoothClassic.pair({address:device.address});setMessage('Selesaikan pemasangan di pengaturan Bluetooth Android, lalu cari perangkat lagi.')}
  catch(e){setMessage(e instanceof Error?e.message:'Pairing gagal.')}finally{setBusy(false)}
 }
 async function saveFormat(){
  const format:ReceiptFormat={...receipt,storeName:storeName.trim()||'Toko Utama',storeAddress:storeAddress.trim(),storePhone:storePhone.trim()}
  setBusy(true)
  try{await onReceiptFormatSaved(format);saveReceiptFormat(format);setReceipt(format);setMessage('Format struk berhasil disimpan ke database toko dan tersinkronisasi antarperangkat.')}
  catch(e){setMessage(e instanceof Error?'Gagal menyimpan format struk: '+e.message:'Gagal menyimpan format struk.')}
  finally{setBusy(false)}
 }
 async function saveAndTest(){
  if(!selected){setMessage('Pilih printer Bluetooth terlebih dahulu.');return}
  const config:PrinterConfig={name:selected.name||'Printer Thermal',address:selected.address,paperWidth,receipt:{...receipt,storeName:storeName.trim()||'Toko Utama',storeAddress:storeAddress.trim(),storePhone:storePhone.trim()}}
  setBusy(true);setMessage('Mengirim tes cetak…')
  try{await printTestReceipt(config);await onReceiptFormatSaved(config.receipt);saveReceiptFormat(config.receipt);savePrinter(config);setMessage('Tes cetak berhasil. Pengaturan printer dan format struk disimpan.');onSaved(config)}
  catch(e){setMessage(e instanceof Error?e.message:'Tes cetak gagal. Periksa printer dan koneksi Bluetooth.')}finally{setBusy(false)}
 }
 return <div className="modal-backdrop printer-backdrop" role="presentation"><section className="modal-card printer-modal" role="dialog" aria-modal="true" aria-labelledby="printer-title">
  <div className="modal-heading"><div><h2 id="printer-title">Pengaturan Printer & Struk</h2><p>Atur perangkat, isi, elemen, dan format cetakan.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Tutup"><X size={18}/></button></div>
  {!nativeAndroid?<div className="printer-platform-note"><Bluetooth size={22}/><strong>Perlu aplikasi Android Retail POS</strong><span>Browser tidak menyediakan akses Bluetooth Classic / SPP. Buka fitur ini melalui aplikasi Android.</span></div>:<>
   <div className="printer-section"><div className="printer-section-heading"><strong>Perangkat Bluetooth</strong><button className="secondary-action printer-scan" onClick={scanDevices} disabled={scanning||busy}>{scanning?<LoaderCircle className="spin" size={15}/>:<RefreshCw size={15}/>} {scanning?'Mencari…':'Cari Perangkat'}</button></div>
    <div className="printer-device-list">{devices.map(d=><button type="button" className={'printer-device '+(selected?.address===d.address?'selected':'')} key={d.address} onClick={()=>setSelected(d)}><Printer size={18}/><span><strong>{d.name||'Printer Bluetooth'}</strong><small>{d.type.toUpperCase()} · {d.state==='bonded'?'Sudah dipasangkan':'Belum dipasangkan'}</small></span>{selected?.address===d.address&&<Check size={17}/>}</button>)}</div>
    {devices.filter(d=>d.state!=='bonded').map(d=><button key={d.address} className="printer-pair-action" disabled={busy} onClick={()=>pairDevice(d)}>Pasangkan {d.name||d.address}</button>)}
   </div>
   <div className="printer-section"><strong>Ukuran kertas</strong><div className="printer-paper-options"><button className={paperWidth===58?'active':''} onClick={()=>setPaperWidth(58)}>58 mm</button><button className={paperWidth===80?'active':''} onClick={()=>setPaperWidth(80)}>80 mm</button></div></div>
   <div className="printer-section"><strong>Identitas struk</strong>
    <p className="printer-help">Nama, alamat, dan nomor telepon diambil otomatis dari menu Pengaturan Aplikasi → Identitas Toko.</p>
    <label className="printer-field">Judul struk<input maxLength={40} value={receipt.title} onChange={e=>change('title',e.target.value)} placeholder="STRUK PEMBELIAN"/></label>
   </div>
   <div className="printer-section"><strong>Elemen yang dicetak</strong><div className="printer-check-grid">{toggles.map(t=><label className="printer-check" key={t.key}><input type="checkbox" checked={receipt[t.key]} onChange={e=>change(t.key,e.target.checked)}/><span>{t.label}</span></label>)}</div></div>
   <div className="printer-section"><strong>Format teks</strong>
    <label className="printer-field">Ukuran huruf<select value={receipt.fontSize} onChange={e=>change('fontSize',e.target.value as ReceiptFormat['fontSize'])}><option value="small">Kecil</option><option value="normal">Normal</option><option value="large">Besar</option></select></label>
    <label className="printer-field">Perataan judul<select value={receipt.alignment} onChange={e=>change('alignment',e.target.value as ReceiptFormat['alignment'])}><option value="center">Tengah</option><option value="left">Kiri</option></select></label>
    <label className="printer-field">Pesan penutup<textarea rows={3} maxLength={180} value={receipt.footer} onChange={e=>change('footer',e.target.value)} placeholder="Terima kasih telah berbelanja!"/></label>
    <p className="printer-help">Gunakan baris baru untuk memisahkan pesan penutup.</p>
   </div>
   <div className="printer-section">
    <div className="printer-section-heading"><strong>Pratinjau format struk</strong><button type="button" className="secondary-action printer-scan" onClick={()=>setShowPreview(v=>!v)}>{showPreview?'Sembunyikan':'Lihat Pratinjau'}</button></div>
    <p className="printer-help">Tampilan contoh akan mengikuti ukuran kertas, identitas, elemen, dan format teks yang sedang kamu atur. Ini hanya pratinjau, tidak mencetak ke printer.</p>
    {showPreview&&<div className="receipt-preview-stage"><div className={'receipt-preview-paper receipt-preview-'+receipt.fontSize} style={{width:paperWidth===58?'220px':'300px',textAlign:receipt.alignment}}>
      {(storeName.trim()||receipt.storeName.trim())&&<strong className="receipt-preview-store">{storeName.trim()||receipt.storeName.trim()}</strong>}
      {storeAddress.trim()&&<div className="receipt-preview-identity">{storeAddress.trim()}</div>}
      {storePhone.trim()&&<div className="receipt-preview-identity">Telp: {storePhone.trim()}</div>}
      {receipt.title.trim()&&<strong className="receipt-preview-title">{receipt.title.trim()}</strong>}
      <div className="receipt-preview-rule"/>
      <div className="receipt-preview-left">
       {receipt.showTransactionCode&&<div className="receipt-preview-pair"><span>ID:</span><b>TRX-061226-001</b></div>}
       {receipt.showReceiptNumber&&<div className="receipt-preview-pair"><span>No:</span><b>001/12/26</b></div>}
       {receipt.showDateTime&&<div className="receipt-preview-pair"><span>Waktu:</span><b>06/12/2026 10.30</b></div>}
       {receipt.showCashier&&<div className="receipt-preview-pair"><span>Kasir:</span><b>Kasir Contoh</b></div>}
      </div>
      <div className="receipt-preview-rule"/>
      {receipt.showItems&&<div className="receipt-preview-left receipt-preview-items">
       <div><b>Kopi Susu Gula Aren</b><div className="receipt-preview-pair"><span>2 x Rp15.000</span><b>Rp30.000</b></div></div>
       <div><b>Roti Cokelat</b><div className="receipt-preview-pair"><span>1 x Rp12.000</span><b>Rp12.000</b></div></div>
      </div>}
      {receipt.showItems&&<div className="receipt-preview-rule"/>}
      <div className="receipt-preview-pair receipt-preview-total"><b>TOTAL</b><b>Rp42.000</b></div>
      {receipt.showPaymentMethod&&<div className="receipt-preview-pair"><span>Metode</span><b>Tunai</b></div>}
      {receipt.showPaid&&<div className="receipt-preview-pair"><span>Dibayar</span><b>Rp50.000</b></div>}
      {receipt.showChange&&<div className="receipt-preview-pair"><span>Kembalian</span><b>Rp8.000</b></div>}
      {receipt.footer.trim()&&<div className="receipt-preview-footer">{receipt.footer.split('\\n').filter(row=>row.trim()).map((row,i)=><div key={i}>{row.trim()}</div>)}</div>}
    </div></div>}
   </div>
   {message&&<div className="printer-message" role="status">{message}</div>}
   <div className="printer-actions"><button className="secondary-action" onClick={onClose}>Tutup</button><button type="button" className="secondary-action" disabled={busy} onClick={saveFormat}>Simpan Format Struk</button><button className="primary-action" disabled={!selected||selected.state!=='bonded'||busy} onClick={saveAndTest}>{busy?<LoaderCircle className="spin" size={15}/>:<Printer size={15}/>} Tes Cetak & Simpan</button></div>
  </>}
  {!nativeAndroid&&<div className="printer-actions"><button className="secondary-action" onClick={onClose}>Tutup</button></div>}
 </section></div>
}
