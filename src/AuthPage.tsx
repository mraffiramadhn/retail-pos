import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Sun, Moon } from 'lucide-react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'

type AuthMode = 'login' | 'register'

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string
      reset: (widgetId?: string) => void
      remove: (widgetId?: string) => void
    }
  }
}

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
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaReady, setCaptchaReady] = useState(false)
  const captchaContainer = useRef<HTMLDivElement>(null)
  const captchaWidgetId = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const renderWidget = () => {
      if (cancelled || !window.turnstile || !captchaContainer.current || captchaWidgetId.current) return
      try {
        captchaWidgetId.current = window.turnstile.render(captchaContainer.current, {
          sitekey: '0x4AAAAAAGi07q70VpvkcDTf',
          theme,
          callback: (token: string) => { setCaptchaToken(token); setCaptchaReady(true); setError('') },
          'expired-callback': () => { setCaptchaToken(''); setCaptchaReady(false) },
          'error-callback': () => {
            setCaptchaToken('')
            setCaptchaReady(false)
            setError('Verifikasi keamanan gagal. Periksa koneksi internet lalu coba lagi.')
          },
        })
      } catch {
        setError('Widget verifikasi gagal ditampilkan. Muat ulang halaman dan coba lagi.')
      }
    }

    if (window.turnstile) {
      renderWidget()
    } else {
      let script = document.querySelector<HTMLScriptElement>('script[data-turnstile-script]')
      if (!script) {
        script = document.createElement('script')
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        script.async = true
        script.defer = true
        script.dataset.turnstileScript = 'true'
        document.head.appendChild(script)
      }
      const onLoad = () => renderWidget()
      const onError = () => setError('Widget verifikasi gagal dimuat. Periksa koneksi lalu muat ulang halaman.')
      script.addEventListener('load', onLoad)
      script.addEventListener('error', onError)
      // A shared script may have completed loading before this screen attached its listener.
      if (script.dataset.loaded === 'true' || script.readyState === 'complete') renderWidget()
      const markLoaded = () => { script!.dataset.loaded = 'true'; renderWidget() }
      script.addEventListener('load', markLoaded)
      return () => {
        cancelled = true
        script?.removeEventListener('load', onLoad)
        script?.removeEventListener('load', markLoaded)
        script?.removeEventListener('error', onError)
      }
    }

    return () => {
      cancelled = true
      if (captchaWidgetId.current && window.turnstile) window.turnstile.remove(captchaWidgetId.current)
      captchaWidgetId.current = null
    }
  }, [theme]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!supabase) {
      setError('Konfigurasi Supabase belum tersedia. Atur VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY pada environment deployment.')
      return
    }
    if (!captchaToken) {
      setError('Selesaikan verifikasi manusia terlebih dahulu.')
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
            captchaToken,
          },
        })
        if (signUpError) throw signUpError
        if (data.session) { window.location.assign(`${POS_BASE_PATH}/`); return }
        setMessage('Pendaftaran berhasil dimulai. Periksa email untuk verifikasi sebelum masuk.')
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password, options: { captchaToken } })
        if (signInError) throw signInError
        window.location.assign(`${POS_BASE_PATH}/`)
        return
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Terjadi kesalahan. Silakan coba lagi.')
    } finally {
      setLoading(false)
      setCaptchaToken('')
      setCaptchaReady(false)
      if (captchaWidgetId.current && window.turnstile) window.turnstile.reset(captchaWidgetId.current)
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
          <div className="auth-captcha"><div ref={captchaContainer} /><small>Verifikasi keamanan Cloudflare Turnstile</small></div>
          <button type="submit" disabled={loading || !captchaReady}>{loading ? 'Memproses...' : isRegister ? 'Daftar akun' : 'Masuk'}</button>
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
