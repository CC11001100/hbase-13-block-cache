import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/hbase-13-block-cache/',
  server: {
    port: 54313,
  },
})
