import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

// El .env raíz define PORT; el proxy de desarrollo sigue ese valor para que
// la SPA y la API no se desalineen cuando el puerto cambia.
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const rootEnv = loadEnv(process.env.NODE_ENV ?? 'development', rootDir, '');
const apiTarget = rootEnv.VITE_API_TARGET || `http://localhost:${rootEnv.PORT || '3000'}`;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/health': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    // Ant Design es el grueso del bundle y se sirve como chunk propio con caché
    // de larga duración; su tamaño minificado supera el umbral por defecto.
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
            },
            {
              name: 'antd-vendor',
              test: /node_modules[\\/]antd[\\/]/,
            },
            {
              name: 'antd-icons',
              test: /node_modules[\\/]@ant-design[\\/]icons[\\/]/,
            },
            {
              name: 'rc-vendor',
              test: /node_modules[\\/](@rc-component|rc-[^\\/]+)[\\/]/,
            },
            {
              name: 'query-vendor',
              test: /node_modules[\\/]@tanstack[\\/]/,
            },
            {
              name: 'vendor',
              test: /node_modules[\\/]/,
            },
          ],
        },
      },
    },
  },
});
