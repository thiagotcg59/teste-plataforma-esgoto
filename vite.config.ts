import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // relative base so the app works at any URL (GitHub Pages subpath included)
  base: './',
})
