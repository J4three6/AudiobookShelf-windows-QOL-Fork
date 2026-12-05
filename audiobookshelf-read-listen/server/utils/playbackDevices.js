const pending = new Set()

function deviceLabel(agent = '') {
  const platform = /Smart-TV|Tizen|Web0S|WebOS|Android TV/i.test(agent) ? 'TV'
    : /iPhone/i.test(agent) ? 'iPhone' : /iPad/i.test(agent) ? 'iPad' : /Android/i.test(agent) ? 'Android'
      : /Windows/i.test(agent) ? 'Windows' : /Macintosh/i.test(agent) ? 'Mac' : /Linux/i.test(agent) ? 'Linux' : 'Web'
  const browser = /Edg\//i.test(agent) ? 'Edge' : /Firefox|FxiOS/i.test(agent) ? 'Firefox'
    : /Chrome|CriOS/i.test(agent) ? 'Chrome' : /Safari/i.test(agent) ? 'Safari' : ''
  return browser ? platform + ' · ' + browser : platform
}

function attachPlaybackDevices(socket, clients) {
  const current = () => clients[socket.id]
  const available = (client, userId) => client?.user?.id === userId &&
    client.playbackDeviceUser === userId && client.socket.connected
  const label = (client) => deviceLabel(client.socket.handshake.headers['user-agent'])
  socket.on('playback_device_register', () => {
    const client = current()
    if (client?.user) client.playbackDeviceUser = client.user.id
  })
  socket.on('playback_devices', (reply) => {
    if (typeof reply !== 'function') return
    const userId = current()?.user?.id
    if (!userId) return reply([])
    reply(Object.values(clients).filter((client) => available(client, userId) && client.id !== socket.id)
      .map((client) => ({ id: client.id, name: label(client) })))
  })
  socket.on('playback_transfer', (payload, reply) => {
    if (typeof reply !== 'function') return
    const client = current()
    const userId = client?.user?.id
    const { targetId, libraryItemId, episodeId, startTime, playbackRate, title } = payload || {}
    const target = typeof targetId === 'string' && Object.hasOwn(clients, targetId) ? clients[targetId] : null
    const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id)
    if (!userId || !available(client, userId) || !available(target, userId) || target.id === socket.id ||
      !validId(libraryItemId) || (episodeId != null && !validId(episodeId)) ||
      !Number.isFinite(startTime) || startTime < 0 || !Number.isFinite(playbackRate) || playbackRate <= 0 || playbackRate > 10 ||
      pending.has(socket.id) || pending.has(target.id)) return reply(false)

    pending.add(socket.id)
    pending.add(target.id)
    target.socket.timeout(45000).emit('playback_transfer_offer', {
      libraryItemId, episodeId: episodeId || null, startTime, playbackRate, from: label(client),
      title: typeof title === 'string' ? title.slice(0, 200) : ''
    }, (error, started) => {
      pending.delete(socket.id)
      pending.delete(target.id)
      reply(!error && started === true && available(target, userId) && available(current(), userId))
    })
  })
}

module.exports = attachPlaybackDevices

