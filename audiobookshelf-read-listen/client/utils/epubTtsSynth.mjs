let espeak
let wasm

export async function synthesizeLocal({ text, language, moduleUrl, wasmUrl }) {
  espeak ||= import(moduleUrl).then((mod) => mod.default)
  wasm ||= fetch(wasmUrl).then(async (response) => {
    if (!response.ok) throw Error('Speech engine download failed')
    if (typeof WebAssembly.compileStreaming === 'function' && response.headers.get('Content-Type') === 'application/wasm') {
      return WebAssembly.compileStreaming(response)
    }
    return WebAssembly.compile(await response.arrayBuffer())
  })
  const engine = await espeak
  const module = await wasm
  const instance = await engine({
    arguments: ['-v', language, '-w', 'voice.wav', '--', text],
    instantiateWasm(imports, receive) {
      const instance = new WebAssembly.Instance(module, imports)
      receive(instance, module)
      return instance.exports
    }
  })
  return instance.FS.readFile('voice.wav').slice().buffer
}
