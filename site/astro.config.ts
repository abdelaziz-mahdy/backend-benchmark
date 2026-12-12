import { defineConfig } from 'astro/config';
import { BASE } from './src/lib/href';

// The site is published next to the Flutter dashboard under /next/ until
// the user has reviewed it; BASE in src/lib/href.ts is the one place to
// change at cutover.
export default defineConfig({
  site: 'https://abdelaziz-mahdy.github.io',
  base: BASE,
  trailingSlash: 'always',
  output: 'static',
  build: { format: 'directory', inlineStylesheets: 'always' },
  // Astro 7 drops whitespace between inline elements by default (JSX
  // rules); the pages are prose, so keep HTML's own rules.
  compressHTML: true,
  devToolbar: { enabled: false },
});
