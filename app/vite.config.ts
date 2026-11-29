import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Anna host serves the SDK at this absolute path; it must stay an external import.
const SDK = '/static/anna-apps/_sdk/latest/index.js';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    outDir: '../bundle',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: { external: [SDK] },
  },
});
