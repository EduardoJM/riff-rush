import { defineConfig } from 'vite';

// No GitHub Pages o site fica em /<repositório>/; o workflow de deploy passa
// esse caminho em BASE_PATH. Localmente (dev/preview) continua na raiz.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
});
