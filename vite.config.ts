import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base relativo: o app é servido em https://<usuario>.github.io/FatecEstagio/
// e usa HashRouter, então caminhos relativos funcionam em qualquer subpasta.
export default defineConfig({
  base: './',
  plugins: [react()],
})
