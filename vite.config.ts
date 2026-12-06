import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: process.env.CAPACITOR_BUILD === '1' ? './' : '/pos/',
  plugins: [react(), tailwindcss()],
})
