/**
 * POSTs a question to an EPUB answer endpoint and calls `onEvent` for every NDJSON event
 * ({ type: 'sources' | 'token' | 'done' | 'status' | 'error', ... }, see server/utils/epubAnswer.js).
 *
 * axios buffers the whole response, so this uses fetch to show the answer while it is generated.
 * Retries once after refreshing an expired access token, like plugins/axios.js does.
 *
 * @param {{ store: object, basePath: string }} context
 * @param {string} path API path, e.g. '/api/ebook-search/answer'
 * @param {string} question
 * @param {{ signal: AbortSignal, onEvent: (event: object) => void }} options
 */
export default async function streamEpubAnswer({ store, basePath }, path, question, { signal, onEvent }) {
  const request = (token) =>
    fetch(basePath + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ q: question }),
      signal
    })

  let response = await request(store.getters['user/getToken'])
  if (response.status === 401) {
    const token = await store.dispatch('user/refreshToken').catch(() => null)
    if (!token) throw Object.assign(new Error('Unauthorized'), { status: 401 })
    response = await request(token)
  }
  if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status })

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  for (;;) {
    const { value, done } = await reader.read()
    pending += decoder.decode(value || new Uint8Array(), { stream: !done })
    const lines = pending.split('\n')
    pending = done ? '' : lines.pop()
    for (const line of lines) {
      if (line.trim()) onEvent(JSON.parse(line))
    }
    if (done) return
  }
}
