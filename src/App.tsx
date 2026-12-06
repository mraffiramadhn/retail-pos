import { useMemo, useState } from 'react'
import {
  Archive, ArrowDownToLine, Bell, Check, ChevronDown, CircleHelp,
  ClipboardList, CreditCard, LayoutDashboard, Minus, Plus, Search,
  Settings2, ShoppingBag, ShoppingCart, Trash2, Wallet,
} from 'lucide-react'

type Product = {
  id: string
  name: string
  sku: string
  category: string
  price: number
  stock: number
  color: string
  initials: string
}

type CartLine = { product: Product; quantity: number }

const products: Product[] = [
  { id: 'P-001', name: 'Air Mineral 600 ml', sku: 'SKU-0001', category: 'Minuman', price: 4000, stock: 42, color: 'blue', initials: 'AM' },
  { id: 'P-002', name: 'Kopi Susu 250 ml', sku: 'SKU-0002', category: 'Minuman', price: 8500, stock: 18, color: 'coffee', initials: 'KS' },
  { id: 'P-003', name: 'Roti Cokelat', sku: 'SKU-0003', category: 'Makanan', price: 6500, stock: 7, color: 'orange', initials: 'RC' },
  { id: 'P-004', name: 'Mi Instan Goreng', sku: 'SKU-0004', category: 'Makanan', price: 3500, stock: 56, color: 'yellow', initials: 'MI' },
  { id: 'P-005', name: 'Tisu Wajah', sku: 'SKU-0005', category: 'Kebutuhan', price: 12000, stock: 12, color: 'green', initials: 'TW' },
  { id: 'P-006', name: 'Sabun Mandi', sku: 'SKU-0006', category: 'Kebutuhan', price: 5500, stock: 3, color: 'pink', initials: 'SM' },
  { id: 'P-007', name: 'Susu UHT 1 L', sku: 'SKU-0007', category: 'Minuman', price: 18500, stock: 24, color: 'purple', initials: 'SU' },
  { id: 'P-008', name: 'Biskuit Gandum', sku: 'SKU-0008', category: 'Makanan', price: 9000, stock: 0, color: 'slate', initials: 'BG' },
]

const categories = ['Semua', 'Makanan', 'Minuman', 'Kebutuhan']
const rupiah = (value: number) => new Intl.NumberFormat('id-ID', {
  style: 'currency', currency: 'IDR', maximumFractionDigits: 0,
}).format(value)

export default function App() {
  const [activeCategory, setActiveCategory] = useState('Semua')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [notice, setNotice] = useState('')

  const filteredProducts = useMemo(() => products.filter((product) => {
    const matchesCategory = activeCategory === 'Semua' || product.category === activeCategory
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || [product.name, product.sku].some((value) => value.toLowerCase().includes(query))
    return matchesCategory && matchesSearch
  }), [activeCategory, search])

  const totalItems = cart.reduce((sum, line) => sum + line.quantity, 0)
  const subtotal = cart.reduce((sum, line) => sum + line.product.price * line.quantity, 0)

  function addToCart(product: Product) {
    if (product.stock < 1) return
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id)
      if (existing) {
        if (existing.quantity >= product.stock) {
          setNotice('Jumlah melebihi stok yang tersedia.')
          return current
        }
        return current.map((line) => line.product.id === product.id
          ? { ...line, quantity: line.quantity + 1 } : line)
      }
      return [...current, { product, quantity: 1 }]
    })
    setNotice('')
  }

  function changeQuantity(productId: string, delta: number) {
    setCart((current) => current.flatMap((line) => {
      if (line.product.id !== productId) return [line]
      const next = line.quantity + delta
      if (next < 1) return []
      if (next > line.product.stock) {
        setNotice('Jumlah melebihi stok yang tersedia.')
        return [line]
      }
      return [{ ...line, quantity: next }]
    }))
  }

  function removeLine(productId: string) {
    setCart((current) => current.filter((line) => line.product.id !== productId))
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">R</div>
          <div><strong>RamaSpace</strong><span>RETAIL SYSTEM</span></div>
        </div>
        <div className="store-switcher">
          <div className="store-icon"><ShoppingBag size={17} /></div>
          <div className="store-copy"><strong>Toko Utama</strong><span>Single outlet</span></div>
          <ChevronDown size={16} className="muted-icon" />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="side-nav">
          <a className="nav-item" href="#dashboard"><LayoutDashboard size={18} />Dashboard</a>
          <a className="nav-item active" href="#kasir"><ShoppingCart size={18} />Kasir <span className="nav-indicator" /></a>
          <a className="nav-item" href="#produk"><Archive size={18} />Produk & Stok</a>
          <a className="nav-item" href="#transaksi"><ClipboardList size={18} />Transaksi</a>
        </nav>
        <div className="nav-label management-label">PENGELOLAAN</div>
        <nav className="side-nav">
          <a className="nav-item" href="#pembelian"><ArrowDownToLine size={18} />Pembelian</a>
          <a className="nav-item" href="#kas"><Wallet size={18} />Kas & Shift</a>
          <a className="nav-item" href="#laporan"><CreditCard size={18} />Laporan</a>
        </nav>
        <div className="sidebar-bottom">
          <a className="nav-item" href="#pengaturan"><Settings2 size={18} />Pengaturan</a>
          <div className="profile-card">
            <div className="avatar">O</div>
            <div className="profile-copy"><strong>Owner</strong><span>Administrator</span></div>
            <ChevronDown size={15} className="muted-icon" />
          </div>
          <div className="sidebar-version">RAMASPACE POS <span>v0.1.0</span></div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><b>/</b><strong>Kasir</strong></div>
          <div className="topbar-actions">
            <div className="auth-nav"><a href="/pos/login">Masuk</a><a href="/pos/register">Daftar</a></div>
            <span className="demo-chip"><span /> MODE DEMO</span>
            <button className="icon-button" aria-label="Bantuan"><CircleHelp size={19} /></button>
            <button className="icon-button notification-button" aria-label="Notifikasi"><Bell size={19} /><i /></button>
            <div className="topbar-divider" />
            <div className="top-user"><div className="avatar small">O</div><span>Owner</span><ChevronDown size={15} /></div>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div><div className="eyebrow">POINT OF SALE</div><h1>Kasir</h1><p>Temukan produk, masukkan ke keranjang, lalu proses transaksi.</p></div>
            <div className="date-pill"><span className="live-dot" /> Outlet aktif <b>•</b> Toko Utama</div>
          </div>

          <div className="pos-layout">
            <section className="catalog-panel">
              <div className="catalog-toolbar">
                <div className="search-box"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama produk atau SKU..." aria-label="Cari produk" />{search && <button onClick={() => setSearch('')} aria-label="Hapus pencarian">×</button>}<kbd>⌘ K</kbd></div>
                <button className="filter-button"><Settings2 size={17} /><span>Filter</span></button>
              </div>
              <div className="category-row">
                {categories.map((category) => <button key={category} onClick={() => setActiveCategory(category)} className={activeCategory === category ? 'category-chip selected' : 'category-chip'}>{category}</button>)}
              </div>
              <div className="catalog-meta"><strong>Daftar Produk</strong><span>{filteredProducts.length} produk ditemukan</span></div>
              <div className="product-grid">
                {filteredProducts.map((product) => (
                  <button key={product.id} className="product-card" onClick={() => addToCart(product)} disabled={product.stock === 0}>
                    <div className={`product-art ${product.color}`}><span>{product.initials}</span><small>{product.category}</small></div>
                    <div className="product-info"><strong>{product.name}</strong><span>{product.sku}</span><div className="product-footer"><b>{rupiah(product.price)}</b><small className={product.stock < 6 ? 'stock-low' : ''}>{product.stock === 0 ? 'Stok habis' : `Stok ${product.stock}`}</small></div></div>
                    <span className="quick-add"><Plus size={16} /></span>
                  </button>
                ))}
                {filteredProducts.length === 0 && <div className="empty-catalog">Produk tidak ditemukan. Coba kata kunci lain.</div>}
              </div>
              <div className="catalog-footnote"><span className="info-dot">i</span> Data produk saat ini adalah data contoh untuk pratinjau antarmuka.</div>
            </section>

            <aside className="cart-panel">
              <div className="cart-header"><div><h2>Keranjang</h2><p>{totalItems} item dipilih</p></div><button className="clear-button" onClick={() => setCart([])} disabled={cart.length === 0}><Trash2 size={15} /> Kosongkan</button></div>
              <div className="customer-select"><div className="customer-avatar">U</div><div><strong>Pelanggan Umum</strong><span>Tanpa data pelanggan</span></div><ChevronDown size={16} /></div>
              <div className="cart-lines">
                {cart.length === 0 ? <div className="empty-cart"><div className="empty-cart-icon"><ShoppingCart size={23} /></div><strong>Keranjang masih kosong</strong><span>Pilih produk dari katalog untuk memulai transaksi.</span></div> : cart.map((line) => (
                  <div className="cart-line" key={line.product.id}>
                    <div className={`line-thumb ${line.product.color}`}>{line.product.initials}</div>
                    <div className="line-detail"><strong>{line.product.name}</strong><span>{rupiah(line.product.price)}</span><div className="quantity-control"><button onClick={() => changeQuantity(line.product.id, -1)} aria-label="Kurangi"><Minus size={12} /></button><b>{line.quantity}</b><button onClick={() => changeQuantity(line.product.id, 1)} aria-label="Tambah"><Plus size={12} /></button></div></div>
                    <div className="line-total"><strong>{rupiah(line.product.price * line.quantity)}</strong><button onClick={() => removeLine(line.product.id)} aria-label={`Hapus ${line.product.name}`}><Trash2 size={14} /></button></div>
                  </div>
                ))}
              </div>
              <div className="cart-summary">
                <div><span>Subtotal</span><strong>{rupiah(subtotal)}</strong></div>
                <div><span>Diskon</span><strong>{rupiah(0)}</strong></div>
                <div className="grand-total"><span>Total pembayaran</span><strong>{rupiah(subtotal)}</strong></div>
                {notice && <div className="inline-notice">{notice}</div>}
                <button className="checkout-button" disabled={cart.length === 0}><span>Proses Pembayaran</span><span>{rupiah(subtotal)} <ChevronDown size={15} /></span></button>
                <p className="checkout-hint"><Check size={13} /> Stok tidak dapat menjadi negatif</p>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </main>
  )
}
