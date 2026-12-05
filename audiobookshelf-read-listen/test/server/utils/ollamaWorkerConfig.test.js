const { expect } = require('chai')
const { validateConfig } = require('../../../server/utils/ollamaWorkerConfig')

describe('Local GPU worker configuration', () => {
  const config = () => ({ version: 1, executable: process.execPath, workers: [
    { id: 'gpu0', label: 'GPU 0', device: '0', url: 'http://127.0.0.1:19001' },
    { id: 'gpu1', label: 'GPU 1', device: '1', url: 'http://127.0.0.1:19002' }
  ] })

  it('accepts two independent local devices and preserves labels', () => {
    expect(validateConfig(config(), 'http://127.0.0.1:13000').workers.map((worker) => worker.id)).to.deep.equal(['gpu0', 'gpu1'])
    expect(validateConfig({ enabled: false }, 'invalid')).to.equal(null)
  })

  it('rejects remote endpoints, reused devices, IDs and ports, and the primary endpoint', () => {
    for (const change of [
      (value) => { value.workers[0].url = 'https://example.com:19001' },
      (value) => { value.workers[0].url = 'http://127.0.0.1:13000' },
      (value) => { value.workers[1].url = value.workers[0].url },
      (value) => { value.workers[1].device = value.workers[0].device },
      (value) => { value.workers[1].id = value.workers[0].id },
      (value) => { value.workers[0].device = '0; command' },
      (value) => { value.executable = 'relative.exe' },
      (value) => { value.releasePrimaryModels = ['bad model; command'] }
    ]) {
      const value = config(); change(value)
      expect(() => validateConfig(value, 'http://127.0.0.1:13000')).to.throw()
    }
  })
})
