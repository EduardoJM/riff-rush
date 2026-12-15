import { defineConfig } from 'vite';

// Endereço completo do site, sem barra no fim. As redes sociais só aceitam URL
// absoluta na imagem de preview; o workflow de deploy passa em SITE_URL.
const siteUrl = (process.env.SITE_URL || 'http://localhost:5173')
  .replace(/\/+$/, '')
  .replace(/^http:(?!\/\/localhost)/, 'https:'); // o Pages pode informar http mesmo servindo em https

// No GitHub Pages o site fica em /<repositório>/; o workflow de deploy passa
// esse caminho em BASE_PATH. Localmente (dev/preview) continua na raiz.
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [{
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', siteUrl),
  }],
});
