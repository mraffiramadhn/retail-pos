import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Sun, Moon } from 'lucide-react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'

type AuthMode = 'login' | 'register'

const POS_BASE_PATH = Capacitor.isNativePlatform() ? '' : '/pos'
const PRODUCTION_ORIGIN = 'https://murrdhn.web.id'

export default function AuthPage({ mode }: { mode: AuthMode }) {
  const isRegister = mode === 'register'
  const [theme, setTheme] = useState<'dark'|'light'>(() => (localStorage.getItem('retail-pos-theme') as 'dark'|'light') || 'dark')
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('retail-pos-theme', theme) }, [theme])
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!supabase) {
      setError('Konfigurasi Supabase belum tersedia. Atur VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY pada environment deployment.')
      return
    }
    setLoading(true)
    try {
      if (isRegister) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: `${PRODUCTION_ORIGIN}${POS_BASE_PATH}/login`,
          },
        })
        if (signUpError) throw signUpError
        if (data.session) { window.location.assign(`${POS_BASE_PATH}/`); return }
        setMessage('Pendaftaran berhasil dimulai. Periksa email untuk verifikasi sebelum masuk.')
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (signInError) throw signInError
        window.location.assign(`${POS_BASE_PATH}/`)
        return
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Terjadi kesalahan. Silakan coba lagi.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="auth-shell">
      <button className="auth-theme-toggle" onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} title={theme === 'dark' ? 'Mode terang' : 'Mode gelap'}>{theme === 'dark' ? <Sun size={19}/> : <Moon size={19}/>}</button>
      <section className="auth-card">
        <a className="auth-brand" href={`${POS_BASE_PATH}/`}>
          <span className="brand-mark">R</span>
          <span><strong>RamaSpace</strong><small>RETAIL SYSTEM</small></span>
        </a>
        <div className="auth-eyebrow">RETAIL POINT OF SALE</div>
        <h1>{isRegister ? 'Buat akun' : 'Selamat datang kembali'}</h1>
        <p className="auth-intro">{isRegister ? 'Daftarkan akun untuk mengakses workspace Retail POS.' : 'Masuk ke workspace Retail POS RamaSpace.'}</p>
        <form className="auth-form" onSubmit={handleSubmit}>
          {isRegister && <label>Nama lengkap<input value={fullName} onChange={(event) => setFullName(event.target.value)} autoComplete="name" required placeholder="Nama lengkap" /></label>}
          <label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="nama@email.com" /></label>
          <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={isRegister ? 'new-password' : 'current-password'} minLength={8} required placeholder="Minimal 8 karakter" /></label>
          <button type="submit" disabled={loading}>{loading ? 'Memproses...' : isRegister ? 'Daftar akun' : 'Masuk'}</button>
        </form>
        {error && <div className="auth-alert error" role="alert">{error}</div>}
        {message && <div className="auth-alert success" role="status">{message}</div>}
        <p className="auth-switch">{isRegister ? 'Sudah punya akun?' : 'Belum punya akun?'} <a href={isRegister ? `${POS_BASE_PATH}/login` : `${POS_BASE_PATH}/register`}>{isRegister ? 'Masuk' : 'Daftar sekarang'}</a></p>
        <a className="auth-home" href={`${POS_BASE_PATH}/`}>← Kembali ke halaman POS</a>
        <p className="auth-footnote">Akun baru mendapat peran sesuai kebijakan akses toko.</p>
      </section>
    </main>
  )
}
