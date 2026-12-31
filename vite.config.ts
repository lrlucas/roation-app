import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Credenciales privadas: solo las usa este proxy de desarrollo, nunca el código
  // de src/. Así no pueden acabar en el JavaScript que se publica.
  const env = loadEnv(mode, process.cwd(), '')
  const credentials = Buffer.from(
    `${env.VITE_WCL_CLIENT_ID ?? ''}:${env.VITE_WCL_CLIENT_SECRET ?? ''}`,
  ).toString('base64')

  return {
    plugins: [react()],
    server: {
      proxy: {
        // Proxy OAuth token endpoint
        '/wcl-oauth': {
          target:      'https://www.warcraftlogs.com',
          changeOrigin: true,
          headers:     { Authorization: `Basic ${credentials}` },
          rewrite:     (path) => path.replace(/^\/wcl-oauth/, '/oauth'),
        },
        // Proxy GraphQL API endpoint
        '/wcl-api': {
          target:      'https://www.warcraftlogs.com',
          changeOrigin: true,
          rewrite:     (path) => path.replace(/^\/wcl-api/, '/api'),
        },
      },
    },
  }
})
