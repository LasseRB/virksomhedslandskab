// Small client for Erhvervsstyrelsen's CVR system-to-system Elasticsearch service.
// This is the one module that knows how CVR is reached, so if the service moves
// (e.g. to Datafordeler) only this file has to change.
//
// Credentials come from .env (loaded by `node --env-file=.env`, see package.json).

const BASE = (process.env.CVR_ES_URL || 'http://distribution.virk.dk').replace(/\/$/, '')
const USER = process.env.CVR_USER
const PASS = process.env.CVR_PASSWORD

export function requireCredentials() {
  if (!USER || !PASS) {
    console.error('Missing CVR_USER or CVR_PASSWORD. Copy .env.example to .env and fill them in.')
    process.exit(1)
  }
}

function authHeader() {
  return 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64')
}

export async function esPost(path, body, { retries = 4 } = {}) {
  const url = `${BASE}${path}`
  for (let attempt = 0; ; attempt++) {
    let res
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
        body: JSON.stringify(body),
      })
    }
    catch (err) {
      if (attempt >= retries) throw err
      await backoff(attempt, `network error: ${err.message}`)
      continue
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`CVR rejected the login (HTTP ${res.status}). Check CVR_USER/CVR_PASSWORD, or reapply via virk.dk.`)
    }
    if ((res.status >= 500 || res.status === 429) && attempt < retries) {
      await backoff(attempt, `HTTP ${res.status}`)
      continue
    }
    const text = await res.text()
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}: ${text.slice(0, 500)}`)
    return JSON.parse(text)
  }
}

async function backoff(attempt, why) {
  const ms = 1000 * 2 ** attempt
  console.warn(`  ${why}; retrying in ${ms / 1000}s`)
  await new Promise(r => setTimeout(r, ms))
}

/**
 * Iterate over every hit matching `query` using the scroll API.
 * Yields one `_source` object at a time.
 */
export async function* scroll(index, query, { pageSize = 1000, ttl = '2m', source } = {}) {
  const body = { size: pageSize, query, sort: ['_doc'] }
  if (source) body._source = source
  let page = await esPost(`/${index}/_search?scroll=${ttl}`, body)
  let scrollId = page._scroll_id
  try {
    while (page.hits?.hits?.length) {
      for (const hit of page.hits.hits) yield hit._source
      page = await esPost('/_search/scroll', { scroll: ttl, scroll_id: scrollId })
      scrollId = page._scroll_id ?? scrollId
    }
  }
  finally {
    // Free the scroll context on the server; ignore errors here.
    fetch(`${BASE}/_search/scroll`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader() },
      body: JSON.stringify({ scroll_id: [scrollId] }),
    }).catch(() => {})
  }
}

export async function count(index, query) {
  const r = await esPost(`/${index}/_search`, { size: 0, query })
  const t = r.hits?.total
  return typeof t === 'number' ? t : t?.value
}
