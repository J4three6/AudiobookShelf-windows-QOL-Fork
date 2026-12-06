import moduleUrl from '!!file-loader?name=tts/[name].[contenthash:8].[ext]!espeak-ng/dist/espeak-ng.js'
import wasmUrl from '!!file-loader?name=tts/[name].[contenthash:8].[ext]!espeak-ng/dist/espeak-ng.wasm?epub-tts-binary'
import workerUrl from '!!file-loader?name=tts/[name].[contenthash:8].js!./epubTtsWorker.mjs'
import synthUrl from '!!file-loader?name=tts/[name].[contenthash:8].js!./epubTtsSynth.mjs'

import { ttsWordCues } from '@/utils/epubTtsText'

function scheduleWords(text, duration, onWord) {
  const timers = ttsWordCues(text, duration).map(({ offset, seconds }) => setTimeout(() => onWord(offset), seconds * 1000))
  return () => timers.forEach((timer) => clearTimeout(timer))
}

export default class LocalEpubVoice {
  constructor() {
    this.speech = window.speechSynthesis
    this.requestId = 0
    const Audio = window.AudioContext || window.webkitAudioContext
    this.audio = Audio ? new Audio() : null
    if (this.audio?.state === 'suspended') {
      const unlock = this.audio.createBufferSource()
      unlock.buffer = this.audio.createBuffer(1, 1, this.audio.sampleRate)
      unlock.connect(this.audio.destination)
      unlock.onended = () => unlock.disconnect()
      unlock.start()
      this.audio.resume().catch(() => {})
    }
  }

  say(text, language, voice, signal, onStart, onWord) {
    if (signal.aborted) return
    if (!voice) return this.sayFallback(text, language, signal, onStart, onWord)
    return this.sayNative(text, voice, signal, onStart, onWord).catch(() => {
      if (!signal.aborted) return this.sayFallback(text, language, signal, onStart, onWord)
    })
  }

  sayNative(text, voice, signal, onStart, onWord) {
    const utterance = new window.SpeechSynthesisUtterance(text)
    utterance.voice = voice
    utterance.lang = voice.lang
    return new Promise((resolve, reject) => {
      let cancelWords
      const finish = (error) => {
        cancelWords?.()
        clearTimeout(startTimeout)
        signal.removeEventListener('abort', cancel)
        if (error) reject(error)
        else resolve()
      }
      const cancel = () => {
        this.speech.cancel()
        finish()
      }
      const startTimeout = setTimeout(() => {
        finish(Error('Local speech did not start'))
        this.speech.cancel()
      }, 2500)
      utterance.onstart = () => {
        clearTimeout(startTimeout)
        onStart()
        cancelWords = scheduleWords(text, text.length / 15, onWord)
      }
      utterance.onboundary = ({ name, charIndex }) => {
        if (name && name !== 'word') return
        cancelWords?.()
        onWord(charIndex)
      }
      utterance.onend = () => finish()
      utterance.onerror = (event) => finish(signal.aborted ? null : new Error(event.error))
      signal.addEventListener('abort', cancel, { once: true })
      this.speech.speak(utterance)
    })
  }

  synthesizeInWorker(payload, signal) {
    this.worker ||= new Worker(workerUrl, { type: 'module' })
    const id = ++this.requestId
    return new Promise((resolve, reject) => {
      const done = (error, bytes) => {
        signal.removeEventListener('abort', cancel)
        if (error) reject(error)
        else resolve(bytes)
      }
      const cancel = () => done()
      this.worker.onmessage = ({ data }) => {
        if (data.id === id) done(data.error ? Error('Local speech failed') : null, data.audio)
      }
      this.worker.onerror = () => done(Error('Local speech worker failed'))
      signal.addEventListener('abort', cancel, { once: true })
      this.worker.postMessage({ ...payload, id })
    })
  }

  async sayFallback(text, language, signal, onStart, onWord) {
    if (!this.audio) throw Error('Local audio is unavailable')
    const absolute = (url) => new URL(url, window.location.href).href
    const payload = { text, language, moduleUrl: absolute(moduleUrl), wasmUrl: absolute(wasmUrl), synthUrl: absolute(synthUrl) }
    let audio
    try {
      if (this.useMainThread) throw Error('Module worker unavailable')
      audio = await this.synthesizeInWorker(payload, signal)
    } catch {
      if (signal.aborted) return
      this.useMainThread = true
      const { synthesizeLocal } = await import(/* webpackIgnore: true */ payload.synthUrl)
      audio = await synthesizeLocal(payload)
    }
    if (signal.aborted) return
    const buffer = await this.audio.decodeAudioData(audio)
    if (signal.aborted) return
    const sound = this.audio.createBufferSource()
    sound.buffer = buffer
    sound.connect(this.audio.destination)
    await new Promise((resolve) => {
      const cancelWords = scheduleWords(text, buffer.duration, onWord)
      const finish = () => {
        cancelWords()
        signal.removeEventListener('abort', finish)
        sound.disconnect()
        resolve()
      }
      sound.onended = finish
      signal.addEventListener('abort', finish, { once: true })
      onStart()
      sound.start()
    })
  }

  close() {
    this.worker?.terminate()
    this.audio?.close().catch(() => {})
  }
}
