import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import packageJson from './package.json';

function stampPushSwCachePlugin(): Plugin {
  return {
    name: 'tripbox-stamp-push-sw-cache',
    apply: 'build',
    closeBundle() {
      const swPath = fileURLToPath(new URL('./dist/push-sw.js', import.meta.url));
      if (!fs.existsSync(swPath)) {
        return;
      }

      const stampedCacheName = `tripbox-community-shell-${packageJson.version}-${Date.now().toString(36)}`;
      const content = fs.readFileSync(swPath, 'utf8');
      const updated = content.replace("'tripbox-community-shell-v9'", `'${stampedCacheName}'`);
      if (updated !== content) {
        fs.writeFileSync(swPath, updated, 'utf8');
      }
    },
  };
}

export default defineConfig({
  define: {
    __ANDROID_FCM_CONFIGURED__: JSON.stringify(fs.existsSync(new URL('./android/app/google-services.json', import.meta.url))),
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  plugins: [react(), stampPushSwCachePlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          if (!normalizedId.includes('node_modules')) {
            return undefined;
          }

          if (normalizedId.includes('echarts') || normalizedId.includes('echarts-for-react') || normalizedId.includes('zrender')) {
            return 'vendor-echarts';
          }

          if (normalizedId.includes('@ionic') || normalizedId.includes('ionicons')) {
            return 'vendor-ionic';
          }

          if (normalizedId.includes('react-virtuoso')) {
            return 'vendor-virtuoso';
          }

          if (
            normalizedId.includes('/react/')
            || normalizedId.includes('/react-dom/')
            || normalizedId.includes('/scheduler/')
            || normalizedId.includes('/react-router/')
            || normalizedId.includes('/react-router-dom/')
          ) {
            return 'vendor-react-core';
          }

          if (normalizedId.includes('/dexie/') || normalizedId.includes('/dexie-react-hooks/')) {
            return 'vendor-data';
          }

          if (normalizedId.includes('/lucide-react/')) {
            return 'vendor-icons';
          }

          return undefined;
        },
      },
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://localhost:3100',
        changeOrigin: true,
      },
      '/ctrip-api': {
        target: 'https://m.ctrip.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ctrip-api/, '/restapi'),
      },
    },
  },
});
