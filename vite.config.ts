import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import type { Plugin } from 'vite'
import { defineConfig, loadEnv } from 'vite'

// Serves /api/* from server/api.ts during `npm run dev`, the same code Netlify runs in production.
function devApi(): Plugin {
  return {
    name: 'dev-api',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res) => {
        const { handleApi } = await server.ssrLoadModule('/server/api.ts') as typeof import('./server/api.ts')
        const chunks: Buffer[] = []
        for await (const c of req) chunks.push(c as Buffer)
        const request = new Request(`http://localhost/api${req.url}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
        })
        const response = await handleApi(request)
        res.statusCode = response.status
        response.headers.forEach((v: string, k: string) => res.setHeader(k, v))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  // Make server-side variables from .env available to the dev API. Without a Turso URL the dev API
  // reads the local file that `npm run db:import` writes.
  const env = loadEnv(mode, process.cwd(), '')
  for (const k of ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN']) if (env[k] && !process.env[k]) process.env[k] = env[k]
  process.env.TURSO_DATABASE_URL ||= 'file:data/companies.db'

  return {
    plugins: [vue(), tailwindcss(), devApi()],
    // MapLibre v6 loads its worker relative to its own module URL; pre-bundling breaks that.
    optimizeDeps: { exclude: ['maplibre-gl'] },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
  }
})
