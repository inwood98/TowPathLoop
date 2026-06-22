import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev-server proxy. Browser requests to brouter.de / Nominatim can be blocked
// by CORS, so we route them through Vite's own origin during development.
//   /brouter/*   -> https://brouter.de/*
//   /nominatim/* -> https://nominatim.openstreetmap.org/*
//   /overpass/*  -> https://overpass-api.de/*
// The app code uses these relative paths, so everything stays same-origin.
export default defineConfig({
  plugins: [react()],
  base: '/TowPathLoop/',
  server: {
    proxy: {
      '/brouter': {
        target: 'https://brouter.de',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/brouter/, ''),
      },
      '/nominatim': {
        target: 'https://nominatim.openstreetmap.org',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/nominatim/, ''),
        headers: {
          // Nominatim usage policy: identify the app.
          'User-Agent': 'TowpathLoop/0.1 (local running route generator; contact: gary@twose.net)',
          Referer: 'http://localhost:5173/',
        },
      },
      '/overpass': {
        target: 'https://overpass-api.de',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/overpass/, ''),
        headers: {
          'User-Agent': 'TowpathLoop/0.1 (local running route generator; contact: gary@twose.net)',
        },
      },
    },
  },
});
