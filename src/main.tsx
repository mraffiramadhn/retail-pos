import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import AuthPage from './AuthPage'
import './index.css'

const path = (window.location.pathname.replace(/^\/pos(?=\/|$)/, '').replace(/\/+$/, '') || '/')
const authMode = path === '/register' ? 'register' : path === '/login' ? 'login' : null

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {authMode ? <AuthPage mode={authMode} /> : <App />}
  </React.StrictMode>,
)
