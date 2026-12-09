import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Techta Plan je nativní aplikace pro iPad (Capacitor, složka ios/). Vite staví webový obsah do dist/,
// který `npx cap sync ios` zkopíruje do aplikace. Žádný service worker ani PWA manifest –
// offline běh zajišťuje sama aplikace (vše je zabalené uvnitř).
export default defineConfig({
  plugins: [react()],
  build: {
    target: 'safari16',
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
