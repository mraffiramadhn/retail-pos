import { useCallback, useEffect, useMemo, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import type { FormEvent } from 'react'
import {
  Archive, BarChart3, Check, CheckCircle2, ChevronDown, CircleHelp, ClipboardList,
  LayoutDashboard, LoaderCircle, LogOut, Minus, Plus, Search,
  ShoppingBag, ShoppingCart, Trash2, X, RefreshCw, Sun, Moon, Printer, Settings, Store, FileDown, Save,
} from 'lucide-react'
import { jsPDF } from 'jspdf'
import * as QRCode from 'qrcode'
import { generateDynamicQRIS } from './lib/qris'
import { registerPlugin } from '@capacitor/core'
import { supabase } from './lib/supabase'
import { PrinterSettings } from './components/PrinterSettings'
import { getSavedPrinter, getSavedReceiptFormat, saveReceiptFormat, printSaleReceipt, type PrinterConfig, type ReceiptFormat } from './lib/receiptPrinter'

type Profile = { id: string; full_name: string; role: 'admin' | 'cashier'; is_active: boolean }
type ProductVariant = { id: string; product_id: string; name: string; extra_price: number; description: string | null; is_active: boolean }
type VariantDraft = { name: string; extra_price: string; description: string }
type Product = {
  id: string; name: string; sku: string | null; barcode: string | null; category_id: string | null
  selling_price: number; cost_price: number; min_stock: number; is_active: boolean
  categories?: { name: string } | null; inventory?: { quantity_on_hand: number }[] | { quantity_on_hand: number } | null
  product_variants?: ProductVariant[]
}
type Category = { id: string; name: string }
type Sale = { id: string; receipt_number: string | null; transaction_code?: string | null; status: string; total_amount: number | null; payment_method: string | null; payment_status?: 'pending' | 'paid' | 'failed'; qris_payload?: string | null; paid_at?: string | null; created_at: string; profiles?: { full_name: string } | null }
type DailyProductSale = { name: string; variant: string; quantity: number; unitPrice: number; subtotal: number }
type DownloadSaverPlugin = { saveFile(options:{filename:string;base64Data:string}):Promise<{uri:string}> }
const DownloadSaver = registerPlugin<DownloadSaverPlugin>('DownloadSaver')
type CompletedSale = { transaction_code: string; receipt_number: string; completed_at: string; total: number; received: number; change: number; payment_method: string; customer_name: string; items: CartLine[] }
type CartLine = { product: Product; variant: ProductVariant | null; quantity: number }
const cartLineKey = (line: CartLine) => line.product.id + ':' + (line.variant?.id || 'base')

const money = (n: number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(n || 0))
const stockOf = (p: Product) => {
  const inv = Array.isArray(p.inventory) ? p.inventory[0] : p.inventory
  return Number(inv?.quantity_on_hand || 0)
}
const base = Capacitor.isNativePlatform() ? '' : '/pos'
const todayStart = () => { const d = new Date(); d.setHours(0,0,0,0); return d.toISOString() }
const APP_VERSION = import.meta.env.VITE_APP_VERSION || '0.2.0'
type AvailableAppUpdate = { tag: string; notes: string; apkUrl: string }
const compareVersions = (left: string, right: string) => {
  const a = left.replace(/^v/i, '').split('.').map(part => Number(part) || 0)
  const b = right.replace(/^v/i, '').split('.').map(part => Number(part) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] || 0) - (b[i] || 0)
    if (difference !== 0) return difference
  }
  return 0
}


export default function App() {
  const [theme, setTheme] = useState<'dark'|'light'>(() => (localStorage.getItem('retail-pos-theme') as 'dark'|'light') || 'dark')
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('retail-pos-theme', theme) }, [theme])
  const [availableUpdate, setAvailableUpdate] = useState<AvailableAppUpdate | null>(null)
  useEffect(() => {
    let active = true
    const cacheKey = 'retail-pos-github-release-cache'
    const checkForUpdate = async () => {
      try {
        const cached = localStorage.getItem(cacheKey)
        if (cached) {
          const parsed = JSON.parse(cached) as { checkedAt:number; release:any }
          if (Date.now() - parsed.checkedAt < 6 * 60 * 60 * 1000) {
            const release = parsed.release
            const apk = release.assets?.find((asset:any) => String(asset.name).toLowerCase().endsWith('.apk'))
            if (apk && compareVersions(release.tag_name, APP_VERSION) > 0 && active) {
              setAvailableUpdate({tag:release.tag_name,notes:release.body || 'Versi terbaru Retail POS tersedia.',apkUrl:apk.browser_download_url})
            }
            return
          }
        }
        const response = await fetch('https://api.github.com/repos/mraffiramadhn/retail-pos/releases/latest', {
          headers: { Accept: 'application/vnd.github+json' },
          cache: 'no-store',
        })
        if (!response.ok) return
        const release = await response.json()
        localStorage.setItem(cacheKey, JSON.stringify({checkedAt:Date.now(),release}))
        const apk = release.assets?.find((asset:any) => String(asset.name).toLowerCase().endsWith('.apk'))
        if (active && apk && compareVersions(release.tag_name, APP_VERSION) > 0) {
          setAvailableUpdate({tag:release.tag_name,notes:release.body || 'Versi terbaru Retail POS tersedia.',apkUrl:apk.browser_download_url})
        }
      } catch {
        // Update checks are best-effort; they must never block POS operations.
      }
    }
    void checkForUpdate()
    return () => { active = false }
  }, [])

  const [user, setUser] = useState<Profile | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [page, setPage] = useState<'dashboard'|'kasir'|'produk'|'transaksi'|'laporan'|'pengaturan'>('kasir')
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [cart, setCart] = useState<CartLine[]>([])
  const [customerName, setCustomerName] = useState('')
  const [variantProduct, setVariantProduct] = useState<Product | null>(null)
  const [selectedVariantId, setSelectedVariantId] = useState('')
  const [hasVariants, setHasVariants] = useState(false)
  const [variantDrafts, setVariantDrafts] = useState<VariantDraft[]>([{name:'',extra_price:'0',description:''}])
  const [payOpen, setPayOpen] = useState(false)
  const [payMethod, setPayMethod] = useState('cash')
  const [received, setReceived] = useState('')
  const [qrisPendingSale, setQrisPendingSale] = useState<{id:string;items:CartLine[];total:number;customerName:string} | null>(null)
  const [qrisDataUrl, setQrisDataUrl] = useState('')
  const [completedSale, setCompletedSale] = useState<CompletedSale | null>(null)
  const [busy, setBusy] = useState(false)
  const [productSuccess, setProductSuccess] = useState(false)
  const [showProductForm, setShowProductForm] = useState(false)
  const [productForm, setProductForm] = useState({ name:'', sku:'', barcode:'', category_id:'', cost_price:'0', selling_price:'', min_stock:'0', opening_stock:'0' })
  const [stockTarget, setStockTarget] = useState<Product | null>(null)
  const [stockDelta, setStockDelta] = useState('')
  const [categoryName, setCategoryName] = useState('')
  const [showCategoryForm, setShowCategoryForm] = useState(false)
  const [printerSettingsOpen, setPrinterSettingsOpen] = useState(false)
  const [printerConfig, setPrinterConfig] = useState<PrinterConfig | null>(() => getSavedPrinter())
  const [storeId, setStoreId] = useState<string | null>(null)
  const [storeName, setStoreName] = useState(() => localStorage.getItem('retail-pos-store-name') || 'Toko Utama')
  const [storeAddress, setStoreAddress] = useState(() => localStorage.getItem('retail-pos-store-address') || '')
  const [storePhone, setStorePhone] = useState(() => localStorage.getItem('retail-pos-store-phone') || '')
  const [reportStart, setReportStart] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [reportEnd, setReportEnd] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [exportingPdf, setExportingPdf] = useState(false)
  const [dailyProductSales, setDailyProductSales] = useState<DailyProductSale[]>([])
  const [dailySalesLoading, setDailySalesLoading] = useState(false)
  const [exportingDailyPdf, setExportingDailyPdf] = useState(false)

  async function saveStoreSettings() {
    if (!supabase || !storeId) { setNotice('Identitas toko belum berhasil dimuat dari database.'); return }
    if (user?.role !== 'admin') { setNotice('Hanya admin toko yang dapat mengubah identitas toko.'); return }
    const name = storeName.trim() || 'Toko Utama'
    const address = storeAddress.trim(), phone = storePhone.trim()
    const {error:saveError} = await supabase.from('store_profiles').update({store_name:name,store_address:address,store_phone:phone}).eq('id',storeId)
    if (saveError) { setNotice('Gagal menyimpan identitas toko: '+saveError.message); return }
    const nextFormat:ReceiptFormat = {...getSavedReceiptFormat(),storeName:name,storeAddress:address,storePhone:phone}
    saveReceiptFormat(nextFormat)
    const savedPrinter = getSavedPrinter()
    if (savedPrinter) { const next = {...savedPrinter,receipt:{...savedPrinter.receipt,storeName:name,storeAddress:address,storePhone:phone}}; localStorage.setItem('retail-pos-bluetooth-printer',JSON.stringify(next)); setPrinterConfig(next) }
    setStoreName(name)
    setNotice('Identitas toko berhasil disimpan ke database dan tersinkronisasi antarperangkat.')
  }

  async function savePdfToDownloads(doc: jsPDF, filename: string) {
    const dataUrl = String(doc.output('datauristring'))
    const base64Data = dataUrl.split(',')[1]
    if (!base64Data) throw new Error('PDF tidak dapat dikonversi untuk disimpan.')
    if (Capacitor.isNativePlatform()) {
      await DownloadSaver.saveFile({filename,base64Data})
      return 'PDF berhasil disimpan ke folder Download/' + filename
    }
    doc.save(filename)
    return 'PDF berhasil diunduh melalui browser.'
  }

  async function exportReportPdf() {
    if (!supabase || !reportStart || !reportEnd || reportStart > reportEnd) {
      setNotice('Pilih rentang tanggal laporan yang valid.')
      return
    }
    setExportingPdf(true); setNotice('')
    try {
      const from = new Date(reportStart + 'T00:00:00').toISOString()
      const to = new Date(reportEnd + 'T23:59:59.999').toISOString()
      const {data,error:reportError} = await supabase.from('sales')
        .select('id,transaction_code,receipt_number,status,total_amount,payment_method,created_at,profiles(full_name)')
        .eq('status','completed').gte('created_at',from).lte('created_at',to)
        .order('created_at',{ascending:true})
      if (reportError) throw reportError
      const rows = (data || []) as unknown as Sale[]
      const doc = new jsPDF({orientation:'landscape',unit:'mm',format:'a4'})
      const pageWidth = doc.internal.pageSize.getWidth()
      const pageHeight = doc.internal.pageSize.getHeight()
      const formatDate = (value:string) => new Date(value).toLocaleString('id-ID')
      const total = rows.reduce((sum,row)=>sum+Number(row.total_amount||0),0)
      doc.setFont('helvetica','bold'); doc.setFontSize(17); doc.text(storeName || 'Toko Utama',14,17)
      doc.setFont('helvetica','normal'); doc.setFontSize(9)
      if (storeAddress.trim()) doc.text(storeAddress.trim(),14,23)
      if (storePhone.trim()) doc.text('Telp: '+storePhone.trim(),14,28)
      doc.setFont('helvetica','bold'); doc.setFontSize(13); doc.text('LAPORAN PENJUALAN',14,37)
      doc.setFont('helvetica','normal'); doc.setFontSize(9)
      doc.text('Periode: '+new Date(reportStart+'T00:00:00').toLocaleDateString('id-ID')+' - '+new Date(reportEnd+'T00:00:00').toLocaleDateString('id-ID'),14,43)
      doc.text('Jumlah transaksi: '+rows.length+'     Total omzet: '+money(total),14,49)
      let y=59
      const columns=[14,25,100,151,207,235]
      const headers=['No.','ID Transaksi','Tanggal & waktu','Kasir','Metode','Total']
      doc.setFont('helvetica','bold'); doc.setFontSize(8)
      doc.setFillColor(232,238,242);doc.rect(12,y-5,pageWidth-24,8,'F')
      headers.forEach((h,i)=>doc.text(h,columns[i],y))
      y+=8;doc.setFont('helvetica','normal')
      rows.forEach((row,index)=>{
        if(y>pageHeight-15){doc.addPage();y=18;doc.setFont('helvetica','bold');headers.forEach((h,i)=>doc.text(h,columns[i],y));y+=8;doc.setFont('helvetica','normal')}
        const values=[String(index+1),row.transaction_code||row.receipt_number||'-',formatDate(row.created_at),row.profiles?.full_name||'-',row.payment_method==='qris'?'QRIS':'Tunai',money(Number(row.total_amount||0))]
        values.forEach((value,i)=>doc.text(doc.splitTextToSize(value,i===2?46:i===3?42:i===1?70:30)[0],columns[i],y))
        doc.setDrawColor(220,225,230);doc.line(12,y+2,pageWidth-12,y+2);y+=7
      })
      const pageCount=doc.getNumberOfPages()
      for(let p=1;p<=pageCount;p++){doc.setPage(p);doc.setFontSize(8);doc.text('Diekspor: '+new Date().toLocaleString('id-ID')+'  |  Halaman '+p+'/'+pageCount,pageWidth-14,pageHeight-7,{align:'right'})}
      const savedMessage = await savePdfToDownloads(doc,'Laporan-Penjualan-'+reportStart+'-sd-'+reportEnd+'.pdf')
      setNotice(savedMessage+' ('+rows.length+' transaksi).')
    } catch(e) { setNotice(e instanceof Error?e.message:'Gagal membuat PDF laporan.') }
    finally { setExportingPdf(false) }
  }

  async function loadTodayProductSales() {
    if (!supabase) return
    setDailySalesLoading(true)
    try {
      const start = new Date(); start.setHours(0,0,0,0)
      const end = new Date(start); end.setDate(end.getDate()+1)
      const {data:saleRows,error:salesError} = await supabase.from('sales').select('id')
        .eq('status','completed').gte('created_at',start.toISOString()).lt('created_at',end.toISOString())
      if (salesError) throw salesError
      const saleIds = (saleRows || []).map(row => row.id)
      if (!saleIds.length) { setDailyProductSales([]); return }
      const {data:itemRows,error:itemError} = await supabase.from('sale_items')
        .select('product_name_snapshot,variant_name_snapshot,quantity,unit_price')
        .in('sale_id',saleIds)
      if (itemError) throw itemError
      const grouped = new Map<string,DailyProductSale>()
      for (const item of itemRows || []) {
        const name = String(item.product_name_snapshot || 'Produk')
        const variant = String(item.variant_name_snapshot || '')
        const unitPrice = Number(item.unit_price || 0)
        const key = name+'|'+variant+'|'+unitPrice
        const quantity = Number(item.quantity || 0)
        const current = grouped.get(key) || {name,variant,quantity:0,unitPrice,subtotal:0}
        current.quantity += quantity
        current.subtotal += quantity*unitPrice
        grouped.set(key,current)
      }
      setDailyProductSales(Array.from(grouped.values()).sort((a,b)=>a.name.localeCompare(b.name,'id')))
    } catch (e) {
      setNotice(e instanceof Error ? 'Gagal memuat penjualan barang hari ini: '+e.message : 'Gagal memuat penjualan barang hari ini.')
    } finally { setDailySalesLoading(false) }
  }

  async function exportDailySalesPdf() {
    if (!dailyProductSales.length) { setNotice('Belum ada barang terjual hari ini untuk diekspor.'); return }
    setExportingDailyPdf(true)
    try {
      const doc = new jsPDF({orientation:'portrait',unit:'mm',format:'a4'})
      const pageWidth=doc.internal.pageSize.getWidth(), pageHeight=doc.internal.pageSize.getHeight()
      const totalQty=dailyProductSales.reduce((n,row)=>n+row.quantity,0)
      const totalSales=dailyProductSales.reduce((n,row)=>n+row.subtotal,0)
      doc.setFont('helvetica','bold');doc.setFontSize(17);doc.text(storeName||'Toko Utama',14,17)
      doc.setFont('helvetica','normal');doc.setFontSize(9)
      if(storeAddress.trim())doc.text(storeAddress.trim(),14,23)
      if(storePhone.trim())doc.text('Telp: '+storePhone.trim(),14,28)
      doc.setFont('helvetica','bold');doc.setFontSize(13);doc.text('PENJUALAN BARANG HARI INI',14,39)
      doc.setFont('helvetica','normal');doc.setFontSize(9);doc.text('Tanggal: '+new Date().toLocaleDateString('id-ID'),14,45)
      doc.text('Total kuantitas: '+totalQty+' pcs     Total penjualan: '+money(totalSales),14,51)
      const cols=[14,100,133,174];let y=63
      const headers=['Produk','Qty','Harga / pcs','Subtotal']
      doc.setFont('helvetica','bold');doc.setFontSize(8);doc.setFillColor(232,238,242);doc.rect(12,y-5,pageWidth-24,8,'F')
      headers.forEach((h,i)=>doc.text(h,cols[i],y));y+=9;doc.setFont('helvetica','normal')
      dailyProductSales.forEach(row=>{
        if(y>pageHeight-18){doc.addPage();y=18;doc.setFont('helvetica','bold');headers.forEach((h,i)=>doc.text(h,cols[i],y));y+=9;doc.setFont('helvetica','normal')}
        const label=row.name+(row.variant?' / '+row.variant:'')
        doc.text(doc.splitTextToSize(label,82)[0],cols[0],y)
        doc.text(String(row.quantity)+' pcs',cols[1],y)
        doc.text(money(row.unitPrice),cols[2],y)
        doc.text(money(row.subtotal),cols[3],y)
        doc.setDrawColor(220,225,230);doc.line(12,y+2,pageWidth-12,y+2);y+=8
      })
      y+=5;doc.setFont('helvetica','bold');doc.text('TOTAL',cols[0],y);doc.text(String(totalQty)+' pcs',cols[1],y);doc.text(money(totalSales),cols[3],y)
      const pages=doc.getNumberOfPages();for(let p=1;p<=pages;p++){doc.setPage(p);doc.setFont('helvetica','normal');doc.setFontSize(8);doc.text('Diekspor: '+new Date().toLocaleString('id-ID')+' | Halaman '+p+'/'+pages,pageWidth-14,pageHeight-7,{align:'right'})}
      const date=new Date().toLocaleDateString('en-CA')
      const savedMessage=await savePdfToDownloads(doc,'Penjualan-Barang-Harian-'+date+'.pdf')
      setNotice(savedMessage+' ('+totalQty+' pcs, '+money(totalSales)+').')
    } catch(e) { setNotice(e instanceof Error?e.message:'Gagal mengekspor PDF penjualan harian.') }
    finally { setExportingDailyPdf(false) }
  }

  const isAdmin = user?.role === 'admin'
  const cartTotal = cart.reduce((s, l) => s + (Number(l.product.selling_price) + Number(l.variant?.extra_price || 0)) * l.quantity, 0)
  const cartCount = cart.reduce((s, l) => s + l.quantity, 0)
  const filteredProducts = useMemo(() => products.filter(p => {
    const q = search.trim().toLowerCase()
    return p.is_active && (categoryFilter === 'all' || p.category_id === categoryFilter) &&
      (!q || [p.name,p.sku || '',p.barcode || ''].some(v => v.toLowerCase().includes(q)))
  }), [products, search, categoryFilter])

  const loadData = useCallback(async () => {
    if (!supabase) return
    setLoading(true); setError('')
    const [p,c,s] = await Promise.all([
      supabase.from('products').select('id,name,sku,barcode,category_id,selling_price,cost_price,min_stock,is_active,categories(name),inventory(quantity_on_hand),product_variants(id,product_id,name,extra_price,description,is_active)').order('name'),
      supabase.from('categories').select('id,name').order('name'),
      supabase.from('sales').select('id,receipt_number,transaction_code,status,total_amount,payment_method,created_at,profiles(full_name)').order('created_at',{ascending:false}).limit(100),
    ])
    if (p.error) setError(p.error.message)
    else setProducts((p.data || []) as unknown as Product[])
    if (c.error) setError(c.error.message)
    else setCategories((c.data || []) as Category[])
    if (s.error) setError(s.error.message)
    else setSales((s.data || []) as unknown as Sale[])
    setLoading(false)
  }, [])

  useEffect(() => {
    let alive = true
    let redirecting = false
    const withTimeout = <T,>(promise: PromiseLike<T>, label: string) => Promise.race([
      promise,
      new Promise<T>((_, reject) => window.setTimeout(() => reject(new Error(label + ' timed out. Periksa koneksi internet lalu coba muat ulang.')), 15000)),
    ])
    async function init() {
      try {
        if (window.location.pathname.startsWith(base + '/trx/')) return
        if (!supabase) {
          setError('Konfigurasi Supabase belum tersedia.')
          return
        }
        const { data: { session } } = await withTimeout(supabase.auth.getSession(), 'Koneksi sesi')
        if (!alive) return
        if (!session) {
          redirecting = true
          window.location.replace(base + '/login')
          return
        }
        const { data, error: profileError } = await withTimeout(
          supabase.from('profiles').select('id,full_name,role,is_active').eq('id',session.user.id).single(),
          'Pemeriksaan profil',
        )
        if (!alive) return
        if (profileError || !data || !data.is_active) {
          void supabase.auth.signOut()
          setError('Akun belum aktif atau profil belum tersedia. Pastikan email sudah diverifikasi.')
          return
        }
        const {data:membership,error:membershipError} = await withTimeout(
          supabase.from('store_members').select('store_id,store_profiles(id,store_name,store_address,store_phone,receipt_footer,receipt_settings)').eq('user_id',session.user.id).limit(1).maybeSingle(),
          'Memuat identitas toko',
        )
        if (!alive) return
        if (membershipError || !membership) { setError('Akun belum terhubung ke toko. Hubungi admin toko.'); return }
        const joined:any = membership.store_profiles
        const storeProfile = Array.isArray(joined) ? joined[0] : joined
        if (!storeProfile) { setError('Profil toko tidak ditemukan. Hubungi admin toko.'); return }
        setStoreId(membership.store_id)
        const loadedName = storeProfile.store_name || 'Toko Utama'
        const loadedAddress = storeProfile.store_address || ''
        const loadedPhone = storeProfile.store_phone || ''
        setStoreName(loadedName); setStoreAddress(loadedAddress); setStorePhone(loadedPhone)
        const localFormat = getSavedReceiptFormat()
        saveReceiptFormat({...localFormat,...(storeProfile.receipt_settings || {}),storeName:loadedName,storeAddress:loadedAddress,storePhone:loadedPhone,footer:storeProfile.receipt_settings?.footer || storeProfile.receipt_footer || localFormat.footer})
        setUser(data as Profile)
      } catch (error) {
        if (alive) setError(error instanceof Error ? error.message : 'Gagal menghubungkan sesi. Muat ulang halaman.')
      } finally {
        if (alive && !redirecting) setAuthLoading(false)
      }
    }
    void init()
    const { data: listener } = supabase?.auth.onAuthStateChange((_event, session) => {
      if (!session && !window.location.pathname.startsWith(base + '/trx/')) window.location.replace(base + '/login')
    }) || { data: { subscription: { unsubscribe(){} } } }
    return () => { alive = false; listener.subscription.unsubscribe() }
  }, [])

  useEffect(() => { if (user) { loadData(); loadTodayProductSales() } }, [user, loadData])

  async function logout() {
    await supabase?.auth.signOut()
    window.location.replace(base + '/login')
  }

  async function handlePrintReceipt() {
    if (!completedSale) return
    const config = printerConfig || getSavedPrinter()
    if (!config) { setNotice('Printer belum diatur. Buka Pengaturan Printer & Struk melalui ikon printer di bagian atas, lalu simpan pengaturannya.'); return }
    try {
      await printSaleReceipt(completedSale, user?.full_name || 'Kasir', config)
      setNotice('Struk berhasil dikirim ke printer ' + config.name + '.')
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Gagal mencetak struk. Periksa koneksi printer.')
    }
  }

  function addToCart(product: Product) {
    const stock = stockOf(product)
    if (stock < 1) { setNotice('Stok produk habis.'); return }
    const availableVariants = (product.product_variants || []).filter(v => v.is_active)
    if (availableVariants.length) {
      setVariantProduct(product)
      setSelectedVariantId(availableVariants[0].id)
      return
    }
    putInCart(product, null)
  }

  function putInCart(product: Product, variant: ProductVariant | null) {
    const stock = stockOf(product)
    setCart(current => {
      const key = product.id + ':' + (variant?.id || 'base')
      const used = current.filter(x => x.product.id === product.id).reduce((n,x) => n+x.quantity,0)
      const found = current.find(x => cartLineKey(x) === key)
      if (used >= stock) { setNotice('Jumlah melebihi stok tersedia.'); return current }
      if (found) return current.map(x => cartLineKey(x) === key ? {...x,quantity:x.quantity+1} : x)
      return [...current,{product,variant,quantity:1}]
    })
    setNotice('')
  }

  function confirmVariant() {
    if (!variantProduct) return
    const variant = (variantProduct.product_variants || []).find(v => v.id === selectedVariantId && v.is_active)
    if (!variant) { setNotice('Pilih variasi yang tersedia.'); return }
    putInCart(variantProduct, variant)
    setVariantProduct(null)
    setSelectedVariantId('')
  }

  function removeCartLine(key:string) {
    setCart(current => current.filter(item => cartLineKey(item) !== key))
  }

  function changeQty(key:string, delta:number) {
    setCart(current => current.flatMap(x => {
      if (cartLineKey(x) !== key) return [x]
      const next = x.quantity + delta
      if (next < 1) return []
      const usedByOtherLines = current.filter(y => y.product.id === x.product.id && cartLineKey(y) !== key).reduce((n,y)=>n+y.quantity,0)
      if (usedByOtherLines + next > stockOf(x.product)) { setNotice('Jumlah melebihi stok tersedia.'); return [x] }
      return [{...x,quantity:next}]
    }))
  }

  async function completePayment() {
    if (!supabase || !user || !cart.length || busy) return
    const operationStartedAt = Date.now()
    const amount = payMethod === 'cash' ? Number(received) : cartTotal
    if (!Number.isFinite(amount) || amount < cartTotal) {
      setNotice('Nominal uang yang diterima belum mencukupi total pembayaran.')
      return
    }

    let dynamicQrisPayload: string | null = null
    let dynamicQrisImage = ''
    if (payMethod === 'qris') {
      const staticQris = import.meta.env.VITE_QRIS_STATIC_PAYLOAD
      if (!staticQris?.trim()) {
        setNotice('QRIS belum dikonfigurasi. Admin perlu mengisi VITE_QRIS_STATIC_PAYLOAD pada environment deployment.')
        return
      }
      try {
        dynamicQrisPayload = generateDynamicQRIS(staticQris, cartTotal)
        dynamicQrisImage = await QRCode.toDataURL(dynamicQrisPayload, { errorCorrectionLevel:'M', margin:2, width:320 })
      } catch (qrisError) {
        setNotice(qrisError instanceof Error ? qrisError.message : 'Gagal membuat QRIS dinamis.')
        return
      }
    }

    setBusy(true); setNotice('')
    const purchasedItems = cart.map(item => ({...item}))
    try {
      const { data: sale, error: saleError } = await supabase.from('sales').insert({
        cashier_id:user.id, status:'draft', subtotal:cartTotal, discount_amount:0,
        amount_received:0, customer_name:customerName.trim() || null,
        payment_method:payMethod, payment_status:'pending', qris_payload:dynamicQrisPayload,
      }).select('id').single()
      if (saleError) throw saleError
      const items = cart.map(x => {
        const unitPrice = Number(x.product.selling_price) + Number(x.variant?.extra_price || 0)
        return {
          sale_id:sale.id, product_id:x.product.id, product_name_snapshot:x.product.name,
          sku_snapshot:x.product.sku || '', quantity:x.quantity, unit_price:unitPrice,
          variant_id:x.variant?.id || null, variant_name_snapshot:x.variant?.name || null,
          variant_description_snapshot:x.variant?.description || null, variant_extra_price:Number(x.variant?.extra_price || 0),
          discount_amount:0,
        }
      })
      const { error: itemError } = await supabase.from('sale_items').insert(items)
      if (itemError) {
        await supabase.from('sales').delete().eq('id',sale.id)
        throw itemError
      }

      if (payMethod === 'qris') {
        setQrisPendingSale({id:sale.id,items:purchasedItems,total:cartTotal,customerName:customerName.trim()})
        setQrisDataUrl(dynamicQrisImage)
        setReceived('')
        return
      }

      const { data: result, error: checkoutError } = await supabase.rpc('checkout_sale', {
        p_sale_id:sale.id, p_payment_method:payMethod, p_amount_received:amount,
      })
      if (checkoutError) throw checkoutError
      const completed = Array.isArray(result) ? result[0] : result as any
      if (!completed?.transaction_code) throw new Error('Pembayaran tercatat, tetapi ID transaksi tidak diterima. Hubungi administrator sebelum mengulang transaksi.')
      setCompletedSale({
        transaction_code:completed.transaction_code, receipt_number:completed.receipt_number, completed_at:new Date().toISOString(),
        total:Number(completed.total_amount), received:amount, change:Number(completed.change_due || 0),
        payment_method:payMethod, customer_name:customerName.trim(), items:purchasedItems,
      })
      setCart([]); setCustomerName(''); setPayOpen(false); setReceived('')
      await loadData()
      await loadTodayProductSales()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Checkout gagal. Silakan coba lagi.')
    } finally {
      const remaining = 520 - (Date.now() - operationStartedAt)
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
      setBusy(false)
    }
  }

  async function confirmQrisPayment() {
    if (!supabase || !qrisPendingSale || busy) return
    setBusy(true); setNotice('')
    try {
      const {data,error:confirmError} = await supabase.rpc('confirm_qris_payment',{p_sale_id:qrisPendingSale.id})
      if (confirmError) throw confirmError
      const completed = Array.isArray(data) ? data[0] : data as any
      if (!completed?.transaction_code) throw new Error('Konfirmasi tidak menghasilkan ID transaksi. Periksa riwayat transaksi sebelum mencoba lagi.')
      setCompletedSale({
        transaction_code:completed.transaction_code, receipt_number:completed.receipt_number,
        completed_at:new Date().toISOString(), total:Number(completed.total_amount),
        received:Number(completed.total_amount), change:0, payment_method:'qris',
        customer_name:qrisPendingSale.customerName, items:qrisPendingSale.items,
      })
      setCart([]); setCustomerName(''); setPayOpen(false); setReceived('')
      setQrisPendingSale(null); setQrisDataUrl('')
      await loadData()
      await loadTodayProductSales()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Konfirmasi QRIS gagal.')
    } finally {
      setBusy(false)
    }
  }

  async function createProduct(e:FormEvent) {
    e.preventDefault()
    if (!supabase || !isAdmin || busy) return
    const operationStartedAt = Date.now()
    setBusy(true); setNotice(''); setProductSuccess(false)
    try {
      const validVariants = hasVariants ? variantDrafts.map(v => ({name:v.name.trim(),extra_price:Number(v.extra_price),description:v.description.trim() || null})).filter(v => v.name) : []
      if (hasVariants && (!validVariants.length || validVariants.length !== variantDrafts.length || validVariants.some(v => !Number.isFinite(v.extra_price) || v.extra_price < 0))) {
        throw new Error('Lengkapi nama variasi dan pastikan tambahan harga tidak negatif.')
      }
      const { data, error: insertError } = await supabase.from('products').insert({
        name:productForm.name.trim(), sku:productForm.sku.trim() || null, barcode:productForm.barcode.trim() || null,
        category_id:productForm.category_id || null, unit:'piece', cost_price:Number(productForm.cost_price),
        selling_price:Number(productForm.selling_price), min_stock:Number(productForm.min_stock), is_active:true,
      }).select('id').single()
      if (insertError) throw insertError
      if (validVariants.length) {
        const { error: variantError } = await supabase.from('product_variants').insert(validVariants.map(v => ({...v,product_id:data.id,is_active:true})))
        if (variantError) {
          await supabase.from('products').delete().eq('id',data.id)
          throw variantError
        }
      }
      const opening = Number(productForm.opening_stock)
      if (opening > 0) {
        const { error: stockError } = await supabase.from('stock_movements').insert({ product_id:data.id, movement_type:'opening', quantity_delta:opening, note:'Stok awal produk' })
        if (stockError) throw stockError
      }
      setShowProductForm(false); setProductForm({name:'',sku:'',barcode:'',category_id:'',cost_price:'0',selling_price:'',min_stock:'0',opening_stock:'0'})
      setHasVariants(false); setVariantDrafts([{name:'',extra_price:'0',description:''}])
      setNotice(''); setProductSuccess(true); window.setTimeout(() => setProductSuccess(false), 2800); await loadData()
    } catch(e) { const err = e as { message?: string; details?: string; hint?: string; code?: string }; setNotice([err.message || 'Gagal menyimpan produk.', err.code ? `Kode: ${err.code}` : '', err.details || '', err.hint || ''].filter(Boolean).join(' — ')) }
    finally {
      const remaining = 650 - (Date.now() - operationStartedAt)
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining))
      setBusy(false)
    }
  }

  async function adjustStock(e:FormEvent) {
    e.preventDefault()
    if (!supabase || !stockTarget || !isAdmin) return
    const delta = Number(stockDelta)
    if (!Number.isInteger(delta) || delta === 0) { setNotice('Masukkan perubahan stok berupa bilangan bulat selain nol.'); return }
    if (stockOf(stockTarget) + delta < 0) { setNotice('Stok tidak boleh menjadi negatif.'); return }
    setBusy(true)
    const { error: stockError } = await supabase.from('stock_movements').insert({ product_id:stockTarget.id, movement_type:'adjustment', quantity_delta:delta, note:'Penyesuaian stok manual' })
    setBusy(false)
    if (stockError) setNotice(stockError.message)
    else { setNotice('Stok berhasil diperbarui.'); setStockTarget(null); setStockDelta(''); await loadData() }
  }

  async function createCategory(e:FormEvent) {
    e.preventDefault()
    if (!supabase || !isAdmin || !categoryName.trim()) return
    setBusy(true)
    const { error: categoryError } = await supabase.from('categories').insert({name:categoryName.trim()})
    setBusy(false)
    if (categoryError) setNotice(categoryError.message)
    else { setCategoryName(''); setShowCategoryForm(false); setNotice('Kategori berhasil dibuat.'); await loadData() }
  }

  const currentPath = window.location.pathname.endsWith('/') ? window.location.pathname.slice(0,-1) : window.location.pathname
  if (currentPath.startsWith(base + '/trx/')) return <PublicTransactionPage code={decodeURIComponent(currentPath.slice((base + '/trx/').length))} />
  if (currentPath === base + '/trx') return <TransactionHistoryPage />
  if (authLoading) return <div className="auth-shell"><div className="auth-card session-loading-card"><div className="session-spinner-wrap"><LoaderCircle className="session-spinner" size={34}/></div><h1>Mencari sesi</h1><p className="auth-intro">Menghubungkan akun dan memeriksa akses Retail POS…</p><div className="session-loading-track"><span/></div></div></div>
  if (!user) return <div className="auth-shell"><div className="auth-card"><h1>Akses belum tersedia</h1><p className="auth-intro">{error || 'Silakan masuk menggunakan akun aktif.'}</p><a className="auth-home" href={base+'/login'}>Ke halaman login</a></div></div>

  const todaySales = sales.filter(s => s.status === 'completed' && new Date(s.created_at) >= new Date(todayStart()))
  const todayRevenue = todaySales.reduce((n,s) => n + Number(s.total_amount || 0),0)
  const lowStock = products.filter(p => p.is_active && stockOf(p) <= Number(p.min_stock))
  const pageTitle = ({dashboard:'Dashboard',kasir:'Cashier',produk:'Product',transaksi:'Trx',laporan:'Report',pengaturan:'Settings'} as const)[page]

  return <main className={'app-shell ' + (theme === 'light' ? 'theme-light' : 'theme-dark')}>
    <aside className="sidebar">
      <div className="brand-lockup"><div className="brand-mark">R</div><div><strong>RamaSpace</strong><span>RETAIL SYSTEM</span></div></div>
      <div className="store-switcher"><div className="store-icon"><ShoppingBag size={17}/></div><div className="store-copy"><strong>{storeName}</strong><span>Single outlet</span></div><ChevronDown size={16} className="muted-icon"/></div>
      <div className="nav-label">WORKSPACE</div>
      <nav className="side-nav">
        <button className={'nav-item '+(page==='dashboard'?'active':'')} onClick={()=>setPage('dashboard')}><LayoutDashboard size={18}/>Dashboard</button>
        <button className={'nav-item '+(page==='kasir'?'active':'')} onClick={()=>setPage('kasir')}><ShoppingCart size={18}/>Cashier</button>
        <button className={'nav-item '+(page==='produk'?'active':'')} onClick={()=>setPage('produk')}><Archive size={18}/>Product</button>
        <button className={'nav-item '+(page==='transaksi'?'active':'')} onClick={()=>setPage('transaksi')}><ClipboardList size={18}/>Trx</button>
      </nav>
      <div className="nav-label management-label">PENGELOLAAN</div>
      <nav className="side-nav">
        <button className={'nav-item '+(page==='laporan'?'active':'')} onClick={()=>setPage('laporan')}><BarChart3 size={18}/>Report</button>
        <button className={'nav-item '+(page==='pengaturan'?'active':'')} onClick={()=>setPage('pengaturan')}><Settings size={18}/>Settings</button>
      </nav>
      <div className="sidebar-bottom">
        <div className="profile-card"><div className="avatar">{user.full_name.slice(0,1).toUpperCase()}</div><div className="profile-copy"><strong>{user.full_name}</strong><span>{isAdmin?'Administrator':'Kasir'}</span></div><button className="icon-button" onClick={logout} title="Keluar"><LogOut size={16}/></button></div>
        <div className="sidebar-version">RAMASPACE POS <span>v0.2.0</span></div>
      </div>
    </aside>
    <section className="main-area">
      <header className="topbar"><div className="breadcrumbs"><span>Workspace</span><b>/</b><strong>{pageTitle}</strong></div><div className="topbar-actions"><button className="icon-button theme-toggle" onClick={()=>setTheme(t=>t==='dark'?'light':'dark')} title={theme==='dark'?'Aktifkan mode terang':'Aktifkan mode gelap'} aria-label={theme==='dark'?'Aktifkan mode terang':'Aktifkan mode gelap'}>{theme==='dark'?<Sun size={18}/>:<Moon size={18}/>}</button><span className="demo-chip"><span/> LIVE DATABASE</span><button className="icon-button" onClick={()=>{loadData();loadTodayProductSales()}} title="Muat ulang"><RefreshCw size={17}/></button><button className="icon-button" aria-label="Bantuan"><CircleHelp size={19}/></button><div className="topbar-divider"/><div className="top-user"><div className="avatar small">{user.full_name.slice(0,1).toUpperCase()}</div><span>{user.full_name}</span></div></div></header>
      <div className="page-content page-transition" key={page}>
        {productSuccess && <div className="product-success-toast" role="status"><span><CheckCircle2 size={20}/></span><div><strong>Produk berhasil ditambahkan</strong><small>Data produk sudah tersimpan di database.</small></div></div>}
        <div className="page-heading"><div><div className="eyebrow">RETAIL POINT OF SALE</div><h1>{pageTitle}</h1><p>{page==='kasir'?'Pilih produk, atur jumlah, lalu selesaikan pembayaran.':page==='produk'?'Kelola katalog, kategori, dan ketersediaan stok.':page==='transaksi'?'Riwayat transaksi yang tercatat di database.':page==='laporan'?'Ringkasan penjualan berdasarkan transaksi tersimpan.':'Pantau aktivitas dan kondisi operasional toko.'}</p></div><div className="date-pill"><span className="live-dot"/> {isAdmin?'Administrator':'Kasir'} aktif <b>•</b> {storeName}</div></div>
        {error && <div className="inline-notice" style={{marginBottom:14}}>{error}</div>}
        {notice && <div className="app-notice"><span>{notice}</span><button onClick={()=>setNotice('')}><X size={15}/></button></div>}
        {availableUpdate && <div className="app-update-banner">
          <div className="app-update-copy"><strong>Update tersedia: {availableUpdate.tag}</strong><span>Versi saat ini v{APP_VERSION}. Versi baru siap dipasang melalui GitHub Releases.</span></div>
          <button className="app-update-button" type="button" onClick={async()=>{if(Capacitor.isNativePlatform()){await Browser.open({url:availableUpdate.apkUrl})}else{window.open(availableUpdate.apkUrl,"_blank","noopener,noreferrer")}}}>Unduh update <FileDown size={15}/></button>
        </div>}
        {loading && <div className="loading-line">Memuat data dari Supabase…</div>}

        {page==='dashboard' && <div className="dashboard-grid">
          <div className="stat-card"><span>Penjualan hari ini</span><strong>{money(todayRevenue)}</strong><small>{todaySales.length} transaksi selesai</small></div>
          <div className="stat-card"><span>Produk aktif</span><strong>{products.filter(p=>p.is_active).length}</strong><small>Item di katalog</small></div>
          <div className="stat-card"><span>Perlu restock</span><strong>{lowStock.length}</strong><small>Stok di bawah batas minimum</small></div>
          <div className="stat-card"><span>Transaksi tersimpan</span><strong>{sales.filter(s=>s.status==='completed').length}</strong><small>100 transaksi terbaru</small></div>
          <section className="wide-panel"><div className="panel-title"><h2>Transaksi terbaru</h2><button onClick={()=>setPage('transaksi')}>Lihat semua</button></div><SalesTable rows={sales.slice(0,6)}/></section>
          <section className="wide-panel daily-sales-panel"><div className="panel-title"><div><h2>Sales of Goods — Hari Ini</h2><p className="muted-text">Daftar produk yang terjual hari ini.</p></div><button className="primary-action" onClick={exportDailySalesPdf} disabled={exportingDailyPdf||!dailyProductSales.length}>{exportingDailyPdf?<RefreshCw className="spin" size={14}/>:<FileDown size={14}/>} {exportingDailyPdf?'Membuat PDF…':'Ekspor PDF'}</button></div>
            <div className="daily-sales-summary"><div><span>Total kuantitas terjual</span><strong>{dailyProductSales.reduce((n,row)=>n+row.quantity,0)} pcs</strong></div><div><span>Total penjualan harian</span><strong>{money(dailyProductSales.reduce((n,row)=>n+row.subtotal,0))}</strong></div></div>
            {dailySalesLoading?<p className="muted-text">Memuat barang terjual hari ini…</p>:!dailyProductSales.length?<p className="muted-text">Belum ada produk terjual hari ini.</p>:<div className="table-wrap"><table className="data-table daily-sales-table"><thead><tr><th>Produk</th><th>Qty</th><th>Harga / pcs</th><th>Subtotal</th></tr></thead><tbody>{dailyProductSales.map((row,i)=><tr key={row.name+'-'+row.variant+'-'+i}><td><strong>{row.name}</strong>{row.variant&&<small>{row.variant}</small>}</td><td>{row.quantity} pcs</td><td>{money(row.unitPrice)}</td><td><strong>{money(row.subtotal)}</strong></td></tr>)}</tbody></table></div>}
          </section>
          <section className="wide-panel"><div className="panel-title"><h2>Stok perlu diperhatikan</h2><button onClick={()=>setPage('produk')}>Kelola stok</button></div>{lowStock.length===0?<p className="muted-text">Tidak ada stok kritis.</p>:lowStock.slice(0,6).map(p=><div className="stock-row" key={p.id}><span>{p.name}</span><b>{stockOf(p)} / min. {p.min_stock}</b></div>)}</section>
        </div>}

        {page==='kasir' && <div className="pos-layout">
          <section className="catalog-panel"><div className="catalog-toolbar"><div className="search-box"><Search size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama, SKU, atau scan barcode…"/>{search&&<button onClick={()=>setSearch('')}>×</button>}</div></div>
            <div className="category-row"><button className={categoryFilter==='all'?'category-chip selected':'category-chip'} onClick={()=>setCategoryFilter('all')}>Semua</button>{categories.map(c=><button key={c.id} className={categoryFilter===c.id?'category-chip selected':'category-chip'} onClick={()=>setCategoryFilter(c.id)}>{c.name}</button>)}</div>
            <div className="catalog-meta"><strong>Daftar Produk</strong><span>{filteredProducts.length} produk ditemukan</span></div>
            <div className="product-grid">{filteredProducts.map(p=><button key={p.id} className="product-card" onClick={()=>addToCart(p)} disabled={stockOf(p)===0}><div className="product-art blue"><span>{p.name.slice(0,2).toUpperCase()}</span><small>{p.categories?.name||'Umum'}</small></div><div className="product-info"><strong>{p.name}</strong><span>{p.sku || 'Tanpa SKU'}{p.barcode?' • '+p.barcode:''}{(p.product_variants||[]).some(v=>v.is_active)?' • Ada variasi':''}</span><div className="product-footer"><b>{money(Number(p.selling_price))}</b><small className={stockOf(p)<=Number(p.min_stock)?'stock-low':''}>{stockOf(p)===0?'Stok habis':'Stok '+stockOf(p)}</small></div></div><span className="quick-add"><Plus size={16}/></span></button>)}{!filteredProducts.length&&<div className="empty-catalog">Tidak ada produk yang cocok atau katalog masih kosong.</div>}</div>
            <div className="catalog-footnote"><span className="info-dot">i</span> Harga dan stok dibaca langsung dari database. Stok diperbarui setelah checkout berhasil.</div>
          </section>
          <aside className="cart-panel"><div className="cart-header"><div><h2>Keranjang</h2><p>{cartCount} item dipilih</p></div><button className="clear-button" onClick={()=>setCart([])} disabled={!cart.length}><Trash2 size={15}/>Kosongkan</button></div>
            <div className="customer-select"><div className="customer-avatar">{user.full_name.slice(0,1).toUpperCase()}</div><div><strong>{user.full_name}</strong><span>Kasir transaksi</span></div></div>
            <div className="customer-name-card"><label className="customer-name-label" htmlFor="customer-name-input">Nama Pelanggan <span>Opsional</span></label><input id="customer-name-input" type="text" maxLength={100} value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder="Masukkan nama pelanggan (jika ada)" autoComplete="off"/></div>
            <div className="cart-lines">
              {cart.length === 0 ? (
                <div className="empty-cart">
                  <div className="empty-cart-icon"><ShoppingCart size={23}/></div>
                  <strong>Keranjang masih kosong</strong>
                  <span>Pilih produk dari katalog untuk memulai transaksi.</span>
                </div>
              ) : cart.map((line) => {
                const unitPrice = Number(line.product.selling_price) + Number(line.variant?.extra_price || 0)
                return (
                  <div className="cart-line" key={cartLineKey(line)}>
                    <div className="line-thumb blue">{line.product.name.slice(0,2).toUpperCase()}</div>
                    <div className="line-detail">
                      <strong>{line.product.name}</strong>
                      {line.variant ? <small>{line.variant.name}{line.variant.description ? ' • ' + line.variant.description : ''}</small> : null}
                      <span>{money(unitPrice)}</span>
                      <div className="quantity-control">
                        <button type="button" onClick={() => changeQty(cartLineKey(line),-1)}><Minus size={12}/></button>
                        <b>{line.quantity}</b>
                        <button type="button" onClick={() => changeQty(cartLineKey(line),1)}><Plus size={12}/></button>
                      </div>
                    </div>
                    <div className="line-total">
                      <strong>{money(unitPrice * line.quantity)}</strong>
                      <button type="button" onClick={() => removeCartLine(cartLineKey(line))}><Trash2 size={14}/></button>
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="cart-summary"><div><span>Subtotal</span><strong>{money(cartTotal)}</strong></div><div><span>Diskon</span><strong>{money(0)}</strong></div><div className="grand-total"><span>Total pembayaran</span><strong>{money(cartTotal)}</strong></div><button className="checkout-button" disabled={!cart.length} onClick={()=>{setPayMethod('cash');setPayOpen(true);setReceived('')}}>Proses Pembayaran <span>{money(cartTotal)} <ChevronDown size={15}/></span></button><p className="checkout-hint"><Check size={13}/> Stok tidak dapat menjadi negatif</p></div>
          </aside>
        </div>}

        {page==='produk' && <section className="wide-panel"><div className="panel-title"><div><h2>Produk & stok</h2><p className="muted-text">{products.length} produk dalam katalog</p></div>{isAdmin&&<div className="panel-actions"><button className="secondary-action" onClick={()=>setShowCategoryForm(true)}>Tambah kategori</button><button className="primary-action product-add-trigger" onClick={()=>{setHasVariants(false);setVariantDrafts([{name:'',extra_price:'0',description:''}]);setShowProductForm(true)}}><Plus size={15}/> Produk baru</button></div>}</div><div className="table-wrap"><table className="data-table"><thead><tr><th>Produk</th><th>SKU / Barcode</th><th>Kategori</th><th>Harga jual</th><th>Stok</th><th>Status</th>{isAdmin&&<th>Aksi</th>}</tr></thead><tbody>{products.map(p=><tr key={p.id}><td><strong>{p.name}</strong></td><td>{p.sku || '—'}<small>{p.barcode||'—'}</small></td><td>{p.categories?.name||'Umum'}</td><td>{money(Number(p.selling_price))}</td><td><b className={stockOf(p)<=Number(p.min_stock)?'stock-low':''}>{stockOf(p)}</b><small>Min. {p.min_stock}</small></td><td><span className="status-pill">{p.is_active?'Aktif':'Nonaktif'}</span></td>{isAdmin&&<td><button className="text-action" onClick={()=>setStockTarget(p)}>Atur stok</button></td>}</tr>)}</tbody></table></div></section>}

        {page==='transaksi' && <section className="wide-panel"><div className="panel-title"><div><h2>Riwayat transaksi</h2><p className="muted-text">Menampilkan hingga 100 transaksi terbaru.</p></div><div className="panel-actions"><a className="secondary-action" href={base+'/trx'}>Buka /pos/trx</a><button className="secondary-action" onClick={loadData}><RefreshCw size={14}/> Muat ulang</button></div></div><SalesTable rows={sales}/></section>}

        {page==='laporan' && <div className="dashboard-grid">
          <section className="wide-panel report-filter-panel">
            <div className="panel-title"><div><h2>Ekspor laporan penjualan</h2><p className="muted-text">Pilih periode laporan. PDF mengambil seluruh transaksi selesai dari database.</p></div><button className="primary-action" onClick={exportReportPdf} disabled={exportingPdf}>{exportingPdf?<RefreshCw className="spin" size={15}/>:<FileDown size={15}/>} {exportingPdf?'Membuat PDF…':'Ekspor PDF'}</button></div>
            <div className="report-date-fields"><label className="field-label">Dari tanggal<input type="date" value={reportStart} max={reportEnd} onChange={e=>setReportStart(e.target.value)}/></label><label className="field-label">Sampai tanggal<input type="date" value={reportEnd} min={reportStart} onChange={e=>setReportEnd(e.target.value)}/></label></div>
          </section>
          <div className="stat-card"><span>Omzet hari ini</span><strong>{money(todayRevenue)}</strong><small>Transaksi selesai</small></div><div className="stat-card"><span>Jumlah transaksi</span><strong>{todaySales.length}</strong><small>Hari ini</small></div><div className="stat-card"><span>Rata-rata transaksi</span><strong>{money(todaySales.length?todayRevenue/todaySales.length:0)}</strong><small>Nilai rata-rata</small></div>
          <section className="wide-panel"><div className="panel-title"><h2>Rekap transaksi hari ini</h2></div><SalesTable rows={todaySales}/></section>
        </div>}

        {page==='pengaturan' && <div className="settings-layout">
          <section className="wide-panel settings-card">
            <div className="settings-card-heading"><div className="settings-card-icon"><Store size={19}/></div><div><h2>Identitas Toko</h2><p className="muted-text">Informasi dasar toko untuk laporan dan struk.</p></div></div>
            <div className="settings-form-grid">
              <label className="field-label">Nama toko<input value={storeName} maxLength={60} onChange={e=>setStoreName(e.target.value)} placeholder="Nama toko"/></label>
              <label className="field-label">Nomor telepon<input value={storePhone} maxLength={30} onChange={e=>setStorePhone(e.target.value)} placeholder="Nomor telepon toko"/></label>
              <label className="field-label settings-full">Alamat toko<input value={storeAddress} maxLength={140} onChange={e=>setStoreAddress(e.target.value)} placeholder="Alamat toko"/></label>
            </div>
            <div className="settings-card-footer"><span className="muted-text">Disimpan di database toko dan disinkronkan antarperangkat.</span><button className="primary-action" onClick={saveStoreSettings}><Save size={15}/> Simpan Identitas Toko</button></div>
          </section>
          <section className="wide-panel settings-card">
            <div className="settings-card-heading"><div className="settings-card-icon"><Printer size={19}/></div><div><h2>Printer & Struk</h2><p className="muted-text">Atur koneksi Bluetooth, ukuran kertas, elemen, dan format cetak secara terpisah dari kasir.</p></div></div>
            <div className="settings-card-footer"><span className="muted-text">{printerConfig?'Printer tersimpan: '+printerConfig.name:'Printer belum dikonfigurasi.'}</span><button className="secondary-action" onClick={()=>setPrinterSettingsOpen(true)}><Settings size={15}/> Buka Pengaturan Printer</button></div>
          </section>
          <section className="wide-panel settings-card">
            <div className="settings-card-heading"><div className="settings-card-icon">{theme==='dark'?<Moon size={19}/>:<Sun size={19}/>}</div><div><h2>Preferensi Aplikasi</h2><p className="muted-text">Atur tampilan aplikasi sesuai kenyamanan penggunaan.</p></div></div>
            <div className="settings-card-footer"><span className="muted-text">Tema saat ini: {theme==='dark'?'Gelap':'Terang'}</span><button className="secondary-action" onClick={()=>setTheme(t=>t==='dark'?'light':'dark')}>{theme==='dark'?'Aktifkan Mode Terang':'Aktifkan Mode Gelap'}</button></div>
          </section>
        </div>}
      </div>
    </section>

    {payOpen&&<div className="modal-backdrop"><form className="modal-card payment-modal" onSubmit={e=>{e.preventDefault();if(qrisPendingSale){void confirmQrisPayment()}else{void completePayment()}}}><div className="modal-heading"><div><h2>{payMethod==='qris'?'Pembayaran QRIS Dinamis':'Pembayaran tunai'}</h2><p>Total yang harus dibayar</p></div><button type="button" className="icon-button" onClick={()=>{if(!qrisPendingSale)setPayOpen(false)}} disabled={!!qrisPendingSale}><X size={18}/></button></div>{notice&&<div className="app-notice" role="alert"><span>{notice}</span><button type="button" onClick={()=>setNotice('')} aria-label="Tutup pesan"><X size={15}/></button></div>}<div className="payment-total">{money(cartTotal)}</div><label className="field-label">Metode pembayaran<select value={payMethod} disabled={!!qrisPendingSale} onChange={e=>{setPayMethod(e.target.value);setReceived('')}}><option value="cash">Tunai</option><option value="qris">QRIS</option></select></label>{payMethod==='cash'?<><label className="field-label">Uang dari pelanggan<input type="number" min={cartTotal} step="1" required autoFocus value={received} onChange={e=>setReceived(e.target.value)} placeholder="Masukkan nominal uang"/></label><div className="change-preview"><span>Kembalian</span><strong>{money(Math.max(0,Number(received||0)-cartTotal))}</strong></div><button type="submit" className="primary-action full-action" disabled={busy||!received||Number(received)<cartTotal}>{busy?<><LoaderCircle className="button-spinner" size={16}/> Memproses pembayaran…</>:'Diterima'}</button></>:qrisPendingSale&&qrisDataUrl?<><div className="qris-instructions"><img className="qris-code" src={qrisDataUrl} alt="QRIS dinamis dengan nominal transaksi"/><strong>Scan QRIS untuk membayar {money(qrisPendingSale.total)}</strong><span>Setelah pelanggan membayar, periksa notifikasi atau riwayat transaksi pada aplikasi merchant QRIS. Jangan konfirmasi hanya berdasarkan tampilan berhasil di perangkat pelanggan.</span></div><button type="button" className="primary-action full-action" disabled={busy} onClick={()=>void confirmQrisPayment()}>{busy?<><LoaderCircle className="button-spinner" size={16}/> Memverifikasi…</>:'Saya sudah memverifikasi pembayaran di aplikasi merchant'}</button></>:<><div className="qris-instructions"><strong>QRIS dinamis siap dibuat</strong><span>Nominal akan dikunci pada payload transaksi ini. Kode QR akan ditampilkan setelah dibuat.</span></div><button type="submit" className="primary-action full-action" disabled={busy}>{busy?<><LoaderCircle className="button-spinner" size={16}/> Membuat QRIS…</>:'Buat QRIS Dinamis'}</button></>}</form></div>}

    {completedSale&&<div className="modal-backdrop success-backdrop"><section className="modal-card success-card"><div className="success-icon"><Check size={28}/></div><div className="success-heading"><span>PAYMENT CONFIRMED</span><h2>Transaction Successful</h2><p>Pembayaran berhasil diterima dan transaksi sudah tersimpan.</p></div><div className="success-code"><span>ID Transaksi</span><strong>{completedSale.transaction_code}</strong><a href={base+'/trx/'+completedSale.transaction_code}>Lihat detail transaksi ↗</a></div><div className="success-items">{completedSale.items.map((item,i)=><div className="success-item" key={i}><span>{item.product.name}{item.variant?' · '+item.variant.name:''} × {item.quantity}</span><strong>{money((Number(item.product.selling_price)+Number(item.variant?.extra_price||0))*item.quantity)}</strong></div>)}</div><div className="success-totals">{completedSale.customer_name&&<div><span>Nama pelanggan</span><strong>{completedSale.customer_name}</strong></div>}<div><span>Total belanja</span><strong>{money(completedSale.total)}</strong></div><div><span>Metode pembayaran</span><strong>{completedSale.payment_method==='qris'?'QRIS':'Tunai'}</strong></div><div><span>Nominal pembayaran</span><strong>{money(completedSale.received)}</strong></div>{completedSale.payment_method==='cash'&&<div><span>Kembalian</span><strong>{money(completedSale.change)}</strong></div>}</div><div className="success-actions"><button className="secondary-action" onClick={handlePrintReceipt}><Printer size={15}/> Cetak Struk</button><button className="secondary-action" onClick={()=>{setCompletedSale(null);setPage('kasir')}}>Transaksi Baru</button><a className="primary-action" href={base+'/trx/'+completedSale.transaction_code}>Cek Detail Pesanan</a></div><section className="print-receipt" aria-label="Struk transaksi"><header><h1>{storeName||'Toko Utama'}</h1>{storeAddress&&<p>{storeAddress}</p>}{storePhone&&<p>Telp: {storePhone}</p>}<p>STRUK PEMBELIAN</p></header><div className="receipt-meta">{completedSale.customer_name&&<div><span>Pelanggan</span><strong>{completedSale.customer_name}</strong></div>}<div><span>ID Transaksi</span><strong>{completedSale.transaction_code}</strong></div><div><span>No. Struk</span><strong>{completedSale.receipt_number||completedSale.transaction_code}</strong></div><div><span>Tanggal</span><strong>{new Date(completedSale.completed_at).toLocaleString('id-ID')}</strong></div><div><span>Kasir</span><strong>{user?.full_name||'Kasir'}</strong></div></div><div className="receipt-items">{completedSale.items.map((item,i)=><div className="receipt-item" key={i}><strong>{item.product.name}{item.variant?' · '+item.variant.name:''}</strong><div><span>{item.quantity} × {money(Number(item.product.selling_price)+Number(item.variant?.extra_price||0))}</span><b>{money((Number(item.product.selling_price)+Number(item.variant?.extra_price||0))*item.quantity)}</b></div></div>)}</div><div className="receipt-total"><div><span>Total</span><strong>{money(completedSale.total)}</strong></div><div><span>Metode</span><strong>{completedSale.payment_method==='qris'?'QRIS':'Tunai'}</strong></div><div><span>Dibayar</span><strong>{money(completedSale.received)}</strong></div>{completedSale.payment_method==='cash'&&<div><span>Kembalian</span><strong>{money(completedSale.change)}</strong></div>}</div><footer><strong>Terima kasih telah berbelanja!</strong><span>Simpan struk ini sebagai bukti transaksi.</span></footer></section></section></div>}

    {showProductForm&&<div className="modal-backdrop product-form-backdrop"><form className="modal-card modal-large product-form-modal" onSubmit={createProduct}><div className="modal-heading"><div><h2>Tambah produk</h2><p>Produk baru akan otomatis dibuatkan catatan stok.</p></div><button type="button" className="icon-button" onClick={()=>setShowProductForm(false)}><X size={18}/></button></div><div className="form-grid"><label className="field-label">Nama produk<input required value={productForm.name} onChange={e=>setProductForm({...productForm,name:e.target.value})}/></label><label className="field-label">SKU (opsional)<input value={productForm.sku} onChange={e=>setProductForm({...productForm,sku:e.target.value})}/></label><label className="field-label">Input manual / Barcode (opsional)<input value={productForm.barcode} onChange={e=>setProductForm({...productForm,barcode:e.target.value})}/></label><label className="field-label">Kategori<select value={productForm.category_id} onChange={e=>setProductForm({...productForm,category_id:e.target.value})}><option value="">Tanpa kategori</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className="field-label">Harga modal<input type="number" min="0" required value={productForm.cost_price} onChange={e=>setProductForm({...productForm,cost_price:e.target.value})}/></label><label className="field-label">Harga jual<input type="number" min="0" required value={productForm.selling_price} onChange={e=>setProductForm({...productForm,selling_price:e.target.value})}/></label><label className="field-label">Stok minimum<input type="number" min="0" required value={productForm.min_stock} onChange={e=>setProductForm({...productForm,min_stock:e.target.value})}/></label><label className="field-label">Stok awal<input type="number" min="0" required value={productForm.opening_stock} onChange={e=>setProductForm({...productForm,opening_stock:e.target.value})}/></label></div><div className="field-label"><span>Apakah produk memiliki variasi atau topping?</span><div className="variant-toggle"><button type="button" className={!hasVariants?'selected':''} onClick={()=>setHasVariants(false)}>Tidak</button><button type="button" className={hasVariants?'selected':''} onClick={()=>setHasVariants(true)}>Ya, ada</button></div></div>{hasVariants&&<div className="variant-editor"><div className="variant-editor-heading"><strong>Variasi / topping</strong><small>Tambahkan nama, harga tambahan, dan keterangan.</small></div>{variantDrafts.map((v,i)=><div className="variant-draft" key={i}><label className="field-label">Nama variasi / topping<input required value={v.name} onChange={e=>setVariantDrafts(rows=>rows.map((r,j)=>j===i?{...r,name:e.target.value}:r))} placeholder="Contoh: Keju ekstra"/></label><label className="field-label">Tambahan harga<input type="number" min="0" required value={v.extra_price} onChange={e=>setVariantDrafts(rows=>rows.map((r,j)=>j===i?{...r,extra_price:e.target.value}:r))}/></label><label className="field-label variant-description">Keterangan<input value={v.description} onChange={e=>setVariantDrafts(rows=>rows.map((r,j)=>j===i?{...r,description:e.target.value}:r))} placeholder="Contoh: Tambahan keju cheddar"/></label>{variantDrafts.length>1&&<button type="button" className="text-action" onClick={()=>setVariantDrafts(rows=>rows.filter((_,j)=>j!==i))}>Hapus variasi</button>}</div>)}<button type="button" className="secondary-action" onClick={()=>setVariantDrafts(rows=>[...rows,{name:'',extra_price:'0',description:''}])}><Plus size={14}/> Tambah variasi</button></div>}<button className="primary-action full-action product-submit-button" disabled={busy}>{busy?<><LoaderCircle className="button-spinner" size={16}/> Menyimpan produk…</>:<><CheckCircle2 size={16}/>{hasVariants?'Simpan Produk & Variasi':'Simpan produk'}</>}</button></form></div>}

    {variantProduct&&<div className="modal-backdrop"><div className="modal-card"><div className="modal-heading"><div><h2>Pilih variasi / topping</h2><p>{variantProduct.name} • harga dasar {money(Number(variantProduct.selling_price))}</p></div><button type="button" className="icon-button" onClick={()=>setVariantProduct(null)}><X size={18}/></button></div><div className="variant-options">{(variantProduct.product_variants||[]).filter(v=>v.is_active).map(v=><button type="button" key={v.id} className={selectedVariantId===v.id?'variant-option selected':'variant-option'} onClick={()=>setSelectedVariantId(v.id)}><span><strong>{v.name}</strong>{v.description&&<small>{v.description}</small>}</span><b>{v.extra_price>0?'+'+money(Number(v.extra_price)):'Tanpa tambahan'}</b></button>)}</div><div className="change-preview"><span>Harga akhir</span><strong>{money(Number(variantProduct.selling_price)+Number((variantProduct.product_variants||[]).find(v=>v.id===selectedVariantId)?.extra_price||0))}</strong></div><button type="button" className="primary-action full-action" onClick={confirmVariant}>Tambahkan ke keranjang</button></div></div>}

    {stockTarget&&<div className="modal-backdrop"><form className="modal-card" onSubmit={adjustStock}><div className="modal-heading"><div><h2>Penyesuaian stok</h2><p>{stockTarget.name} • stok saat ini {stockOf(stockTarget)}</p></div><button type="button" className="icon-button" onClick={()=>setStockTarget(null)}><X size={18}/></button></div><label className="field-label">Perubahan stok (+ tambah, − kurangi)<input type="number" step="1" required value={stockDelta} onChange={e=>setStockDelta(e.target.value)} placeholder="Contoh: 10 atau -2"/></label><button className="primary-action full-action" disabled={busy}>Simpan penyesuaian</button></form></div>}

    {showCategoryForm&&<div className="modal-backdrop"><form className="modal-card" onSubmit={createCategory}><div className="modal-heading"><div><h2>Kategori baru</h2><p>Kelompokkan produk agar mudah dicari.</p></div><button type="button" className="icon-button" onClick={()=>setShowCategoryForm(false)}><X size={18}/></button></div><label className="field-label">Nama kategori<input required value={categoryName} onChange={e=>setCategoryName(e.target.value)} placeholder="Contoh: Minuman"/></label><button className="primary-action full-action" disabled={busy}>Simpan kategori</button></form></div>}
  {printerSettingsOpen&&<PrinterSettings storeName={storeName} storeAddress={storeAddress} storePhone={storePhone} onClose={()=>setPrinterSettingsOpen(false)} onReceiptFormatSaved={async format=>{if(!supabase||!storeId)throw new Error('Profil toko belum dimuat.');const {error:formatError}=await supabase.from('store_profiles').update({receipt_settings:format,receipt_footer:format.footer}).eq('id',storeId);if(formatError)throw formatError;saveReceiptFormat(format)}} onSaved={config=>{const synced={...config,receipt:{...config.receipt,storeName:storeName.trim()||'Toko Utama',storeAddress:storeAddress.trim(),storePhone:storePhone.trim()}};localStorage.setItem('retail-pos-bluetooth-printer',JSON.stringify(synced));setPrinterConfig(synced);setPrinterSettingsOpen(false);setNotice('Printer '+config.name+' berhasil disimpan.')}} />}</main>
}

function SalesTable({rows}:{rows:Sale[]}) {
  if (!rows.length) return <p className="muted-text table-empty">Belum ada transaksi tersimpan.</p>
  return <div className="table-wrap"><table className="data-table"><thead><tr><th>No. struk</th><th>Waktu</th><th>Kasir</th><th>Metode</th><th>Total</th><th>Status</th></tr></thead><tbody>{rows.map(s=><tr key={s.id}><td>{s.transaction_code?<a className="transaction-table-link" href={base+'/trx/'+s.transaction_code}>{s.transaction_code}</a>:<strong>{s.receipt_number||'Draft'}</strong>}</td><td>{new Date(s.created_at).toLocaleString('id-ID')}</td><td>{s.profiles?.full_name||'—'}</td><td>{s.payment_method||'—'}</td><td><strong>{money(Number(s.total_amount||0))}</strong></td><td><span className={'status-pill '+(s.status==='completed'?'status-good':'')}>{s.status==='completed'?'Selesai':s.status}</span></td></tr>)}</tbody></table></div>
}



function PublicTransactionPage({code}:{code:string}) {
  const [data,setData]=useState<any>(null)
  const [loading,setLoading]=useState(true)
  useEffect(()=>{let alive=true; (async()=>{if(!supabase){setLoading(false);return} const {data,error}=await supabase.rpc('get_public_transaction',{p_code:code}); if(alive){setData(error?null:data);setLoading(false)}})();return()=>{alive=false}},[code])
  return <main className="transaction-page"><div className="transaction-container"><div className="transaction-brand"><div className="transaction-brand-mark">R</div><div><strong>RamaSpace Retail</strong><span>DETAIL PESANAN</span></div></div>{loading?<section className="transaction-panel">Memuat detail transaksi…</section>:!data?<section className="transaction-panel"><h1>Transaksi tidak ditemukan</h1><p className="transaction-muted">ID transaksi tidak valid atau data transaksi belum tersedia.</p><a className="transaction-button" href={base+'/trx'}>Kembali ke riwayat transaksi</a></section>:<><section className="transaction-panel"><h1>Transaction Successful</h1><p className="transaction-muted">Transaksi telah berhasil diselesaikan.</p><div className="transaction-id">{data.transaction_code}</div><p className="transaction-muted">{new Date(data.created_at).toLocaleString('id-ID')}</p></section><section className="transaction-panel"><h2>Ringkasan pembelian</h2><div className="transaction-list">{(data.items||[]).map((item:any,i:number)=><div className="transaction-row" key={i}><span>{item.product_name}{item.variant_name?' · '+item.variant_name:''}<small>{item.quantity} × {money(Number(item.unit_price))}{item.variant_description?' · '+item.variant_description:''}</small></span><strong>{money(Number(item.line_total||0))}</strong></div>)}</div><div className="transaction-row"><span>Total belanja</span><strong>{money(Number(data.total_amount||0))}</strong></div><div className="transaction-row"><span>Metode pembayaran</span><strong>{data.payment_method==='qris'?'QRIS':data.payment_method==='cash'?'Tunai':data.payment_method}</strong></div><div className="transaction-row"><span>Nominal pembayaran</span><strong>{money(Number(data.amount_received||0))}</strong></div>{data.payment_method==='cash'&&<div className="transaction-row"><span>Kembalian</span><strong>{money(Number(data.change_due||0))}</strong></div>}</section><a className="transaction-button" href={base+'/trx'}>Riwayat transaksi</a></>}</div></main>
}

function TransactionHistoryPage() {
  const [rows,setRows]=useState<any[]>([])
  const [loading,setLoading]=useState(true)
  const [authorized,setAuthorized]=useState(false)
  useEffect(()=>{let alive=true;(async()=>{if(!supabase){setLoading(false);return}const {data:{session}}=await supabase.auth.getSession();if(!session){window.location.replace(base+'/login');return}const {data:profile}=await supabase.from('profiles').select('is_active').eq('id',session.user.id).single();if(!profile?.is_active){window.location.replace(base+'/login');return}const {data}=await supabase.from('sales').select('id,transaction_code,receipt_number,status,total_amount,payment_method,created_at').eq('status','completed').not('transaction_code','is',null).order('created_at',{ascending:false}).limit(500);if(alive){setRows(data||[]);setAuthorized(true);setLoading(false)}})();return()=>{alive=false}},[])
  return <main className="transaction-page"><div className="transaction-container"><div className="transaction-brand"><div className="transaction-brand-mark">R</div><div><strong>RamaSpace Retail</strong><span>RIWAYAT TRANSAKSI</span></div></div><section className="transaction-panel"><h1>Riwayat Pesanan</h1><p className="transaction-muted">Daftar transaksi berhasil. Halaman ini hanya dapat diakses oleh staf yang sudah masuk.</p>{loading?<p className="transaction-muted">Memuat riwayat…</p>:!authorized?null:rows.length===0?<p className="transaction-muted">Belum ada transaksi berhasil.</p>:<div className="transaction-list">{rows.map(row=><div className="transaction-row" key={row.id}><span><strong>{row.transaction_code}</strong><small>{new Date(row.created_at).toLocaleString('id-ID')} · {row.payment_method==='qris'?'QRIS':row.payment_method==='cash'?'Tunai':row.payment_method}</small></span><span><strong>{money(Number(row.total_amount||0))}</strong><small><a className="transaction-table-link" href={base+'/trx/'+row.transaction_code}>Lihat detail →</a></small></span></div>)}</div>}</section><a className="transaction-button" href={base}>Kembali ke kasir</a></div></main>
}
