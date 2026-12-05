// Dedicated worker guardian: an abruptly closed ABS process must not leave GPU servers behind.
const { spawn } = require('node:child_process')
const path = require('node:path')

function runHost(executable, parentPid) {
  if (!path.isAbsolute(executable || '') || !Number.isInteger(parentPid) || parentPid <= 0) throw new Error('Invalid local GPU worker host')
  const child = spawn(executable, ['serve'], { windowsHide: true, stdio: 'inherit', env: process.env })
  let stopping = false
  const stop = () => {
    if (stopping) return
    stopping = true
    clearInterval(timer)
    if (child.exitCode !== null) { process.exitCode = 0; return }
    if (process.platform === 'win32') {
      const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 })
      killer.once('error', () => child.kill())
      killer.once('exit', (code) => { if (code !== 0 && child.exitCode === null) child.kill() })
    } else child.kill()
  }
  const timer = setInterval(() => { try { process.kill(parentPid, 0) } catch { stop() } }, 1000)
  const disconnected = () => { if (process.connected) process.disconnect() }
  child.once('exit', (code) => { clearInterval(timer); disconnected(); process.exitCode = stopping ? 0 : code || 0 })
  child.once('error', () => { clearInterval(timer); disconnected(); process.exitCode = 1 })
  process.on('message', (message) => { if (message === 'shutdown') stop() })
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

if (require.main === module) runHost(process.argv[2], Number(process.env.ABS_EPUB_WORKER_PARENT_PID))
module.exports = { runHost }
