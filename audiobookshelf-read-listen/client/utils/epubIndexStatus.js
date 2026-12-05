const METHODS = ['vector', 'standard', 'fast']

function currentMethod(graph, saved) {
  return METHODS.includes(graph?.method) ? graph.method : METHODS.includes(saved) ? saved : 'vector'
}

function methodName(method, strings) {
  return method === 'standard' ? 'Standard GraphRAG' : method === 'fast' ? 'FastGraphRAG' : strings.LabelGraphRagVector
}

function methodOptions(current, strings, format) {
  return METHODS.map((value) => {
    const name = methodName(value, strings)
    return { value, label: value === current ? format('LabelGraphRagCurrentMethod', [name]) : name }
  })
}

function graphIndexState(graph, base, saved) {
  const method = currentMethod(graph, saved)
  const hasWork = !!graph && (graph.active || graph.queued > 0)
  return {
    method,
    visible: method !== 'vector',
    waitingForEmbeddings: !!hasWork && !graph.active && !!base && (base.active || base.queued > 0),
    paused: !!base?.paused || !!graph?.paused,
    showTiming: !!hasWork && !!graph.timing
  }
}

module.exports = { currentMethod, methodName, methodOptions, graphIndexState }
