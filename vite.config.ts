import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const mapsApiKey = env.VITE_GOOGLE_MAPS_API_KEY || env.GOOGLE_MAPS_API_KEY || '';
  return {
    cacheDir: '/tmp/.vite-cache',
    define: {
      __GOOGLE_MAPS_API_KEY__: JSON.stringify(mapsApiKey),
    },
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
        'lucide-react': path.resolve(import.meta.dirname, 'src/lib/lucide-icons.tsx'),
        'firebase/app': '@firebase/app',
        'firebase/auth': '@firebase/auth',
        'firebase/firestore': '@firebase/firestore',
        'firebase/storage': '@firebase/storage',
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'jsqr',
        'qrcode',
        'motion/react',
        '@vis.gl/react-google-maps',
        '@firebase/app',
        '@firebase/auth',
        '@firebase/firestore',
        '@firebase/storage',
        '@capacitor/core',
        '@capacitor/app',
        '@capacitor/status-bar',
        '@capacitor/splash-screen',
      ],
    },
    build: {
      target: 'es2020',
      sourcemap: false,
      reportCompressedSize: false,
      // Prevent duplicating public/ assets into dist/ for web deploys (server.ts serves public/ directly),
      // while bundling public/ assets when building for native Capacitor Android/iOS packages.
      copyPublicDir: process.env.CAPACITOR_BUILD === 'true',
      chunkSizeWarningLimit: 850,
      rolldownOptions: {
        external: ['onnxruntime-web', 'onnxruntime-web/webgpu', /^onnxruntime-web\//],
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](firebase|@firebase)[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-motion',
                test: /node_modules[\\/](motion|framer-motion)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-icons',
                test: /src[\\/]lib[\\/]lucide-icons/,
                priority: 19,
              },
              {
                name: 'sanad-meta',
                test: /src[\\/]types\.ts$/,
                priority: 18,
              },
              {
                name: 'sanad-notifs-i18n',
                test: /src[\\/](utils[\\/]mobileNotifications|i18n[\\/])/,
                priority: 18,
              },
              {
                name: 'catalog-kenzz-supermarket',
                test: /src[\\/]data[\\/]kenzzSupermarketProducts/,
                priority: 17,
              },
              {
                name: 'catalog-kenzz-care',
                test: /src[\\/]data[\\/]kenzzCareProducts/,
                priority: 17,
              },
              {
                name: 'catalog-amwaj-mall',
                test: /src[\\/]data[\\/]amwajMallProducts/,
                priority: 17,
              },
              {
                name: 'catalog-pharmacy-base',
                test: /src[\\/]data[\\/]pharmacyMedicinesProducts\.ts$/,
                priority: 17,
              },
              {
                name: 'catalog-data',
                test: /src[\\/]data[\\/](catalogData|brandingData|baseSeedProducts|seedCatalogLoader)/,
                priority: 15,
              },
            ],
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
