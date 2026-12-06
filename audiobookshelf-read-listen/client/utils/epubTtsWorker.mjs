self.onmessage = async ({ data }) => {
  try {
    const { synthesizeLocal } = await import(data.synthUrl)
    const audio = await synthesizeLocal(data)
    self.postMessage({ id: data.id, audio }, [audio])
  } catch {
    self.postMessage({ id: data.id, error: true })
  }
}
