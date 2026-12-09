// Netlify Function serving /api/*. The logic lives in server/api.ts so the Vite dev server can share it.
// Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in the Netlify site's environment variables.
import { handleApi } from '../../server/api.ts'

export default (req: Request) => handleApi(req)

export const config = { path: '/api/*' }
