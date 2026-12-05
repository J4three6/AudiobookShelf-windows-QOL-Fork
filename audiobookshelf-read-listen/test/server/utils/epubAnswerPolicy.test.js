const { expect } = require('chai')
const sinon = require('sinon')
const { thinkingControl, answerPolicy } = require('../../../server/utils/epubAnswerPolicy')
const { generateAnswer } = require('../../../server/utils/epubAnswer')

describe('Answer-only model reasoning', () => {
  afterEach(() => sinon.restore())

  it('honors native controls for GPT-OSS, Qwen, custom and non-thinking models', () => {
    expect(thinkingControl('gpt-oss:20b', null)).to.equal('medium')
    expect(thinkingControl('qwen3:8b', null)).to.equal(true)
    expect(thinkingControl('custom', { thinking: { values: [false] } })).to.equal(false)
    expect(thinkingControl('custom', { thinking: { values: ['low', 'high'], default: 'high' } })).to.equal('high')
    expect(thinkingControl('custom', { capabilities: ['completion', 'thinking'] })).to.equal(true)
    expect(thinkingControl('plain', { capabilities: ['completion'] })).to.equal(false)
    expect(thinkingControl('unknown', null)).to.equal(undefined)
  })

  it('reads model metadata without text, caches it per endpoint/model and reserves reasoning space', async () => {
    const request = sinon.stub(global, 'fetch').callsFake(async () => new global.Response(JSON.stringify({ thinking: { values: ['low', 'medium', 'high'], default: 'low' } })))
    const signal = new AbortController().signal
    const policy = await answerPolicy('http://localhost:19101', 'custom-reasoner', true, signal)
    expect(policy).to.deep.equal({ think: 'medium', options: { temperature: 0.2, num_predict: 4096, num_ctx: 16384 } })
    expect(JSON.parse(request.firstCall.args[1].body)).to.deep.equal({ model: 'custom-reasoner' })
    await answerPolicy('http://localhost:19101', 'custom-reasoner', true, signal)
    expect(request.calledOnce).to.equal(true)
    await answerPolicy('http://localhost:19102', 'custom-reasoner', true, signal)
    expect(request.callCount).to.equal(2)
  })

  it('falls back to the native model default when older Ollama metadata is unavailable', async () => {
    sinon.stub(global, 'fetch').resolves(new global.Response('{}', { status: 404 }))
    const policy = await answerPolicy('http://localhost:19103', 'legacy-custom', true, new AbortController().signal)
    expect(policy.think).to.equal(undefined)
    expect(policy.options.num_predict).to.equal(4096)
  })

  it('keeps the smaller generation policy for models explicitly lacking reasoning', async () => {
    sinon.stub(global, 'fetch').resolves(new global.Response(JSON.stringify({ thinking: { values: [false] } })))
    const policy = await answerPolicy('http://localhost:19104', 'plain', true, new AbortController().signal)
    expect(policy).to.deep.equal({ think: false, options: { temperature: 0.2, num_predict: 700, num_ctx: 8192 } })
  })

  it('expires cached metadata after five minutes', async () => {
    let now = Date.now()
    sinon.stub(Date, 'now').callsFake(() => now)
    const request = sinon.stub(global, 'fetch').callsFake(async () => new global.Response(JSON.stringify({ capabilities: ['completion'] })))
    await answerPolicy('http://localhost:19105', 'plain', false, new AbortController().signal)
    now += 5 * 60 * 1000
    await answerPolicy('http://localhost:19105', 'plain', false, new AbortController().signal)
    expect(request.callCount).to.equal(2)
  })

  it('sends GPT-OSS medium reasoning while streaming only the answer and citations', async () => {
    const request = sinon.stub(global, 'fetch')
    request.onFirstCall().resolves(new global.Response(JSON.stringify({ thinking: { values: ['low', 'medium', 'high'] } })))
    request.onSecondCall().resolves(new global.Response([
      JSON.stringify({ message: { thinking: 'Private reasoning' }, done: false }),
      JSON.stringify({ message: { content: 'Bilbo pregunta [1].' }, done: true })
    ].join('\n') + '\n'))
    const chunks = []
    const answer = await generateAnswer({ url: 'http://localhost:19106', model: 'gpt-oss:20b', question: 'Who speaks?', sources: [], signal: new AbortController().signal, onToken: (chunk) => chunks.push(chunk) })
    const body = JSON.parse(request.secondCall.args[1].body)
    expect(body.model).to.equal('gpt-oss:20b')
    expect(body.think).to.equal('medium')
    expect(body.options.num_predict).to.equal(4096)
    expect(answer).to.equal('Bilbo pregunta [1].')
    expect(chunks.join('')).not.to.include('Private reasoning')
  })

  it('reports an exhausted reasoning-only response instead of silently returning an empty answer', async () => {
    const request = sinon.stub(global, 'fetch')
    request.onFirstCall().resolves(new global.Response('{}', { status: 404 }))
    request.onSecondCall().resolves(new global.Response(JSON.stringify({ message: { thinking: 'Still reasoning' }, done: true }) + '\n'))
    let failure
    try { await generateAnswer({ url: 'http://localhost:19107', model: 'gpt-oss:20b', question: 'Who speaks?', sources: [], signal: new AbortController().signal, onToken: () => {} }) }
    catch (error) { failure = error }
    expect(failure?.code).to.equal('unavailable')
  })
})
