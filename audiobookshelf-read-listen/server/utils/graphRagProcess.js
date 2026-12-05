const { spawn } = require('node:child_process')
const path = require('node:path')

function runGraphWorker(python, directory, args, signal) {
  return new Promise((resolve, reject) => {
    const runtime = path.join(directory, 'graphrag-runtime')
    const cache = path.join(directory, 'runtime-cache')
    const worker = path.join(global.appRoot || path.resolve(__dirname, '../..'), 'graphrag', 'worker.py')
    const child = spawn(python, [worker, ...args], {
      cwd: directory, windowsHide: true, signal, timeout: args.includes('--probe') ? 30000 : 6 * 60 * 60 * 1000,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', LITELLM_LOCAL_MODEL_COST_MAP: 'true', LITELLM_TELEMETRY: 'False',
        TIKTOKEN_CACHE_DIR: path.join(cache, 'tiktoken'), NLTK_DATA: path.join(runtime, 'nltk_data'), PIP_CACHE_DIR: path.join(cache, 'pip'),
        OMP_NUM_THREADS: '2', MKL_NUM_THREADS: '2', TOKENIZERS_PARALLELISM: 'false' }
    })
    let output = ''
    child.stdout.on('data', (data) => {
      if (output.length < 1024 * 1024) output += data.toString()
      else child.kill()
    })
    // GraphRAG logs can contain book text; never forward stderr to browser/server logs.
    child.stderr.on('data', () => {})
    child.on('error', reject)
    child.on('close', (code) => {
      if (signal?.aborted) return reject(Object.assign(new Error('Graph indexing interrupted'), { name: 'AbortError' }))
      if (code !== 0) return reject(new Error('GraphRAG worker failed; inspect its local runtime status'))
      try {
        const result = JSON.parse(output.trim().split('\n').at(-1))
        if (result.error) return reject(new Error(result.error))
        resolve(result)
      } catch { reject(new Error('Invalid GraphRAG worker response')) }
    })
  })
}

module.exports = { runGraphWorker }
