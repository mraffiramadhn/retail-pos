import { useState } from 'react'
import { Bluetooth, Check, LoaderCircle, Printer, RefreshCw, X } from 'lucide-react'
import { Capacitor } from '@capacitor/core'
import { BluetoothClassic, type BluetoothDevice } from '@nosslabs/bluetooth-classic'
import { printTestReceipt, savePrinter, type PrinterConfig } from '../lib/receiptPrinter'

type Props = { onClose: () => void; onSaved: (config: PrinterConfig) => void }

export function PrinterSettings({ onClose, onSaved }: Props) {
  const nativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
  const [devices,setDevices] = useState<BluetoothDevice[]>([])
  const [selected,setSelected] = useState<BluetoothDevice | null>(null)
  const [paperWidth,setPaperWidth] = useState<58|80>(58)
  const [scanning,setScanning] = useState(false)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')

  async function scanDevices() {
    if (!nativeAndroid) return
    setScanning(true); setMessage('Meminta izin Bluetooth…')
    try {
      const permission = await BluetoothClassic.requestPermissions()
      if (permission.status !== 'granted') throw new Error('Izin Bluetooth ditolak. Aktifkan izin Bluetooth di pengaturan Android.')
      const state = await BluetoothClassic.isEnabled()
      if (!state.enabled) {
        const enabled = await BluetoothClassic.enable()
        if (!enabled.enabled) throw new Error('Bluetooth belum aktif.')
      }
      setMessage('Mencari perangkat Bluetooth di sekitar…')
      const result = await BluetoothClassic.scan({duration:8000})
      const printers = result.devices.filter(device => device.type === 'classic' || device.type === 'dual' || device.type === 'unknown')
      setDevices(printers)
      setMessage(printers.length ? 'Pilih printer yang ingin digunakan. Perangkat harus sudah dipasangkan di Android.' : 'Belum menemukan printer. Pastikan printer menyala dan sudah dipasangkan melalui pengaturan Bluetooth Android.')
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Gagal mencari perangkat Bluetooth.') }
    finally { setScanning(false) }
  }

  async function pairDevice(device: BluetoothDevice) {
    setBusy(true); setMessage('Mengirim permintaan pairing ke Android…')
    try {
      await BluetoothClassic.pair({address:device.address})
      setMessage('Permintaan pairing dikirim. Selesaikan pemasangan di pengaturan Bluetooth Android, lalu tekan Cari Perangkat lagi.')
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Pairing gagal.') }
    finally { setBusy(false) }
  }

  async function saveAndTest() {
    if (!selected) return
    const config: PrinterConfig = {name:selected.name || 'Printer Thermal',address:selected.address,paperWidth}
    setBusy(true); setMessage('Mengirim tes cetak…')
    try {
      await printTestReceipt(config)
      savePrinter(config)
      setMessage('Tes cetak berhasil. Printer disimpan sebagai printer default.')
      onSaved(config)
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Tes cetak gagal. Periksa printer dan koneksi Bluetooth.') }
    finally { setBusy(false) }
  }

  return <div className="modal-backdrop printer-backdrop" role="presentation"><section className="modal-card printer-modal" role="dialog" aria-modal="true" aria-labelledby="printer-title">
    <div className="modal-heading"><div><h2 id="printer-title">Pengaturan Printer</h2><p>Sambungkan printer thermal Bluetooth untuk mencetak struk.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Tutup"><X size={18}/></button></div>
    {!nativeAndroid ? <div className="printer-platform-note"><Bluetooth size={22}/><strong>Perlu aplikasi Android Retail POS</strong><span>Browser website tidak menyediakan akses Bluetooth Classic / SPP. Fitur ini aktif setelah POS dipasang sebagai aplikasi Android.</span></div> : <>
      <div className="printer-section"><div className="printer-section-heading"><strong>Perangkat Bluetooth</strong><button className="secondary-action printer-scan" onClick={scanDevices} disabled={scanning||busy}>{scanning?<LoaderCircle className="spin" size={15}/>:<RefreshCw size={15}/>} {scanning?'Mencari…':'Cari Perangkat'}</button></div>
      <p className="printer-help">Pasangkan printer terlebih dahulu melalui Pengaturan Bluetooth Android. Setelah itu cari perangkat di sini.</p>
      <div className="printer-device-list">{devices.map(device=><button type="button" className={'printer-device '+(selected?.address===device.address?'selected':'')} key={device.address} onClick={()=>setSelected(device)}><Printer size={18}/><span><strong>{device.name || 'Printer Bluetooth'}</strong><small>{device.type.toUpperCase()} · {device.state==='bonded'?'Sudah dipasangkan':'Belum dipasangkan'}</small></span>{selected?.address===device.address&&<Check size={17}/>}</button>)}</div>
      {devices.filter(d=>d.state!=='bonded').map(device=><button key={'pair-'+device.address} className="printer-pair-action" disabled={busy} onClick={()=>pairDevice(device)}>Pasangkan {device.name || device.address}</button>)}
      </div>
      <div className="printer-section"><strong>Ukuran kertas</strong><div className="printer-paper-options"><button className={paperWidth===58?'active':''} onClick={()=>setPaperWidth(58)}>58 mm</button><button className={paperWidth===80?'active':''} onClick={()=>setPaperWidth(80)}>80 mm</button></div></div>
      {message&&<div className="printer-message" role="status">{message}</div>}
      <div className="printer-actions"><button className="secondary-action" onClick={onClose}>Tutup</button><button className="primary-action" disabled={!selected||selected.state!=='bonded'||busy} onClick={saveAndTest}>{busy?<LoaderCircle className="spin" size={15}/>:<Printer size={15}/>} Tes Cetak & Simpan</button></div>
    </>}
    {!nativeAndroid&&<div className="printer-actions"><button className="secondary-action" onClick={onClose}>Tutup</button></div>}
  </section></div>
}
