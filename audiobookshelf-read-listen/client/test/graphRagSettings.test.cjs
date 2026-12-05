const { expect } = require('chai')
const path = require('node:path')
const fs = require('node:fs')
const helpers = require(path.resolve('client/utils/epubIndexStatus'))
const strings = require(path.resolve('client/strings/es.json'))
const Vue = require('vue')
const compiler = require('vue-template-compiler')
const renderer = require('vue-server-renderer').createRenderer()
const format = (key, values) => values.reduce((text, value, index) => text.replace('{' + index + '}', String(value)), strings[key])
const graph = (extra = {}) => ({ method: 'fast', runtimeReady: true, active: false, queued: 97, failed: 0, timing: { activeSeconds: null, averageSeconds: null, totalSeconds: null, sampledBooks: 0 }, ...extra })

function view(status, baseStatus, draft) {
  const source = compiler.parseComponent(fs.readFileSync(path.resolve('client/components/app/GraphRagSettings.vue'), 'utf8'))
  // Compile the real repository component/template so regressions are tested beyond helper output.
  const script = source.script.content.replace(/^import .*\r?\n/gm, '').replace('export default', 'return')
  const component = Function(...Object.keys(helpers), script)(...Object.values(helpers))
  const template = compiler.compile(source.template.content)
  if (template.errors.length) throw new Error(template.errors.join('\n'))
  component.render = Function(template.render)
  component.staticRenderFns = template.staticRenderFns.map((code) => Function(code))
  component.components = { 'ui-btn': { render(h) { return h('button', this.$slots.default) } } }
  component.beforeCreate = function () {
    this.$store = { state: { serverSettings: { epubSearchMethod: 'vector' } } }
    this.$strings = strings
    this.$getString = format
  }
  const instance = new Vue({ ...component, propsData: { status, baseStatus } })
  if (draft) instance.method = draft
  return instance
}

describe('GraphRAG settings component rendering', () => {
  it('renders Fast as current, the waiting explanation and both ETA fields with stale vector settings', async () => {
    const html = await renderer.renderToString(view(graph(), { active: true, queued: 87 }))
    expect(html).to.match(/value="fast"[^>]*>FastGraphRAG \(actual\)<\/option>/)
    expect(html).to.include('2. Indexación con FastGraphRAG')
    expect(html).to.include('En espera: primero se preparan los embeddings')
    expect(html).to.include('Tiempo estimado por libro (promedio): Calculando…')
    expect(html).to.include('Restante de la etapa GraphRAG (EPUB activo y cola): Calculando…')
    expect(html).not.to.include('Búsqueda por pasajes (actual)')
  })

  it('does not hide current Fast status when an unsaved vector selection is previewed', async () => {
    const html = await renderer.renderToString(view(graph(), { active: true, queued: 87 }, 'vector'))
    expect(html).to.include('La nueva selección se aplicará al pulsar Guardar')
    expect(html).to.include('2. Indexación con FastGraphRAG')
    expect(html).to.include('Tiempo estimado por libro (promedio)')
  })

  it('renders measured Fast book/queue durations using the same display as Standard', async () => {
    for (const method of ['fast', 'standard']) {
      const html = await renderer.renderToString(view(graph({ method, active: true, activeTitle: 'Fixture book', timing: { activeSeconds: 1800, elapsedSeconds: 600, averageSeconds: 13080, totalSeconds: 1256400, sampledBooks: 1 } }), { active: false, queued: 0 }))
      expect(html).to.include('Tiempo estimado por libro (promedio): 3 h 38 min')
      expect(html).to.include('Restante de la etapa GraphRAG (EPUB activo y cola): 14 d 13 h')
      expect(html).to.include('Restante de este EPUB: 30 min')
      expect(html).to.include('Fixture book')
      expect(html).to.include('Tiempo dedicado a este EPUB: 10 min')
    }
  })

  it('shows elapsed and remaining time for each GPU book without an ambiguous shared elapsed timer', async () => {
    const html = await renderer.renderToString(view(graph({ active: true, workerCount: 2,
      workers: [{ id: 'gpu-0', label: 'GPU 0', title: 'Book A', remainingSeconds: 1800, elapsedSeconds: 5400 }, { id: 'gpu-1', label: 'GPU 1', title: 'Book B', remainingSeconds: 3600, elapsedSeconds: 1200 }],
      timing: { activeSeconds: 1800, elapsedSeconds: 600, averageSeconds: 3600, totalSeconds: 7200, sampledBooks: 2 } }), { active: false, queued: 0 }))
    expect(html).to.include('GPU 0').and.include('Book A').and.include('30 min')
    expect(html).to.include('GPU 1').and.include('Book B').and.include('1 h 0 min')
    expect(html).to.include('Restante de la etapa GraphRAG (EPUB activo y cola): 2 h 0 min')
    const rows = html.match(/<li\b[^>]*>[\s\S]*?<\/li>/g)
    expect(rows).to.have.length(2)
    expect(rows[0]).to.include('Book A').and.include('Tiempo dedicado a este EPUB: 1 h 30 min')
    expect(rows[1]).to.include('Book B').and.include('Tiempo dedicado a este EPUB: 20 min')
    expect(html).not.to.include('Tiempo dedicado a este EPUB: 10 min')
    expect(html.match(/Tiempo dedicado a este EPUB/g)).to.have.length(2)
  })
})
