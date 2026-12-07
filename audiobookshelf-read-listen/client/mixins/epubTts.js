import ePub from 'epubjs'
import { splitTtsParagraph, ttsSentences, ttsWordRange } from '@/utils/epubTtsText'
import { detectTtsLanguage, localTtsVoice } from '@/utils/epubTtsLanguage'
import LocalEpubVoice from '@/utils/LocalEpubVoice'

const languages = ['es', 'fr', 'en', 'ru', 'it']

export default {
  data() {
    return {
      ttsActive: false,
      ttsPaused: false,
      ttsLoading: false,
      ttsSentences: [],
      ttsCursor: 0,
      ttsChoice: 'auto',
      ttsVoices: []
    }
  },
  computed: {
    ttsAvailable() {
      return !this.narrationDisabled && !!this.libraryItemId
    },
    hasTtsNextChapter() {
      if (!this.ttsSentences.length) return false
      return !!(this.ttsChapterTarget(1) || this._ttsSection?.next())
    },
    ttsVoiceOptions() {
      return this.ttsVoices.filter(({ localService, lang }) => localService && languages.includes(lang.toLowerCase().split('-')[0]))
    }
  },
  watch: {
    '$store.state.streamIsPlaying'(playing) {
      if (playing && this.ttsActive) this.stopTts()
    }
  },
  methods: {
    refreshTtsVoices() {
      this.ttsVoices = window.speechSynthesis?.getVoices() || []
    },
    chooseTtsVoice(choice, start) {
      this.ttsChoice = choice
      if (this.ttsActive) this.runTts()
      else this.startTts(start || this.readingLocation?.start, !!start)
    },
    toggleTts() {
      if (this.ttsPaused) return this.runTts()
      this.cancelTtsRun()
      this.ttsPaused = true
    },
    async startTts(start, fromWord = false) {
      if (!this.ttsAvailable || !start) return
      this.stopTts()
      this.ttsActive = true
      this.clearReadListenHighlights()
      this.$store.commit('setReadListenAudioId', null)
      this.$eventBus.$emit('close-player')
      this._ttsVoice = new LocalEpubVoice()
      this._ttsStart = { start, fromWord }
      this.runTts()
    },
    cancelTtsRun() {
      this._ttsAbort?.abort()
      this._ttsAbort = null
      this.ttsLoading = false
      this.clearTtsHighlight()
    },
    stopTts() {
      this.cancelTtsRun()
      this._ttsVoice?.close()
      this._ttsVoice = null
      this._ttsSection = null
      this._ttsWordCfi = null
      this._ttsStart = null
      this._ttsExcerpt = null
      this.ttsSentences = []
      this.ttsActive = false
      this.ttsPaused = false
    },
    async runTts() {
      this.cancelTtsRun()
      this.ttsPaused = false
      const abort = new AbortController()
      this._ttsAbort = abort
      const { signal } = abort
      try {
        if (this._ttsStart) {
          const { start, fromWord } = this._ttsStart
          const loading = this.loadTtsSection(this.book.spine.get(start.index), start.cfi, fromWord, signal)
          if (loading) await loading
          if (signal.aborted) return
          this._ttsStart = null
        }
        while (!signal.aborted && this._ttsSection) {
          const sentence = this.ttsSentences[this.ttsCursor]
          if (sentence) {
            await this.sayTtsSentence(sentence, signal)
            if (signal.aborted) return
            this.ttsCursor++
            this._ttsWordCfi = null
            this._ttsExcerpt = null
          } else {
            const next = this._ttsSection.next()
            if (!next) break
            await this.loadTtsSection(next, null, false, signal)
          }
        }
      } catch {
        if (!signal.aborted) this.$toast.error(this.$strings.MessageTtsUnavailable)
      } finally {
        if (this._ttsAbort === abort) this.stopTts()
      }
    },
    loadTtsSection(section, cfi, fromWord, signal) {
      if (!section || signal.aborted) return
      if (this._readListenViews.has(section.index)) return this.setTtsSection(section, cfi, fromWord)
      return this.rendition.display(cfi || section.index).then(() => {
        if (!signal.aborted) this.setTtsSection(section, cfi, fromWord)
      })
    },
    setTtsSection(section, cfi, fromWord) {
      const view = this._readListenViews.get(section.index)
      const sentences = view ? ttsSentences(view.contents) : []
      const compare = new ePub.CFI().compare
      const start = cfi ? sentences.findIndex(({ endCfi }) => compare(endCfi, cfi) > 0) : 0
      this._ttsSection = section
      this._ttsWordCfi = null
      this.ttsSentences = sentences
      this.ttsCursor = start < 0 ? sentences.length : start
      this._ttsExcerpt = null

      const sentence = sentences[start]
      if (sentence && fromWord && compare(sentence.startCfi, cfi) < 0) {
        const word = view.contents.range(cfi)
        const range = view.contents.range(sentence.cfi)
        range.setStart(word.startContainer, word.startOffset)
        this._ttsExcerpt = { text: range.toString(), cfi }
      }
    },
    async sayTtsSentence(sentence, signal) {
      const { startCfi, spoken, text, lang, cfi } = sentence
      const excerpt = this._ttsExcerpt
      const displayed = this.rendition.display(excerpt?.cfi || startCfi).catch(() => {})
      if (signal.aborted) return

      const language = detectTtsLanguage(text, lang || this.book.packaging?.metadata?.language)
      const variant = this.ttsChoice.startsWith('classic-') ? this.ttsChoice.slice(8) : ''
      const voices = this._ttsVoice.speech?.getVoices() || []
      const preferred = voices.find(({ voiceURI, localService, lang }) => localService && voiceURI === this.ttsChoice && lang.toLowerCase().split('-')[0] === language)
      const voice = variant ? null : preferred || localTtsVoice(voices, language)
      const player = this._ttsVoice
      for (const { text: chunk, offset } of splitTtsParagraph(excerpt?.text || spoken, 220)) {
        if (signal.aborted) return
        this.ttsLoading = true
        await player.say(chunk, variant ? language + '+' + variant : language, voice, signal, () => {
          if (signal.aborted) return
          this.ttsLoading = false
          displayed.then(() => {
            if (!signal.aborted) this.showTtsHighlight(cfi)
          })
        }, (index) => {
          displayed.then(() => {
            if (!signal.aborted) this.showTtsWord(cfi, excerpt?.cfi, offset + index)
          })
        })
      }
    },
    showTtsHighlight(cfi) {
      const view = this._readListenViews.get(this._ttsSection?.index)
      const iframe = view?.contents.window
      if (!iframe?.CSS?.highlights || !iframe.Highlight) return
      this.clearTtsHighlight()
      iframe.CSS.highlights.set('abs-tts-sentence', new iframe.Highlight(view.contents.range(cfi)))
      this._ttsHighlightWindow = iframe
    },
    showTtsWord(cfi, startCfi, offset) {
      const contents = this._readListenViews.get(this._ttsSection?.index)?.contents
      if (!contents) return
      const sentence = contents.range(cfi)
      if (startCfi) {
        const start = contents.range(startCfi)
        sentence.setStart(start.startContainer, start.startOffset)
      }
      const range = ttsWordRange(contents, sentence, offset)
      if (!range) return
      this._ttsWordCfi = contents.cfiFromRange(range)
      const win = contents.window
      if (!win?.CSS?.highlights || !win.Highlight) return
      const highlight = new win.Highlight(range)
      highlight.priority = 1
      win.CSS.highlights.set('abs-tts-word', highlight)
    },
    clearTtsHighlight() {
      const highlights = this._ttsHighlightWindow?.CSS?.highlights
      highlights?.delete('abs-tts-sentence')
      highlights?.delete('abs-tts-word')
      this._ttsHighlightWindow = null
    },
    stepTtsSentence(delta) {
      const index = this.ttsCursor + delta
      if (index < 0) return this.seekTtsSection(-1)
      if (index >= this.ttsSentences.length) return this.seekTtsSection(1)
      this.ttsCursor = index
      this._ttsWordCfi = null
      this._ttsExcerpt = null
      if (this.ttsPaused) this.rendition.display(this.ttsSentences[index].startCfi)
      else this.runTts()
    },
    async seekTtsSection(delta, chapter = false) {
      const section = this._ttsSection
      if (!section) return
      const cfi = chapter && this.ttsChapterTarget(delta)
      const target = cfi ? this.book.spine.get(cfi) : delta < 0 ? section.prev() : section.next()
      if (!target) return
      this.cancelTtsRun()
      const abort = new AbortController()
      this._ttsAbort = abort
      try {
        await this.loadTtsSection(target, cfi || null, false, abort.signal)
        if (abort.signal.aborted) return
        if (delta < 0 && !chapter) this.ttsCursor = Math.max(0, this.ttsSentences.length - 1)
        const sentence = this.ttsSentences[this.ttsCursor]
        if (this.ttsPaused && sentence) await this.rendition.display(sentence.startCfi)
        if (!this.ttsPaused) this.runTts()
      } catch {
        if (!abort.signal.aborted) this.stopTts()
      }
    },
    ttsChapterTarget(delta) {
      const current = this.ttsSentences[this.ttsCursor]?.startCfi
      if (!current) return null
      const compare = new ePub.CFI().compare
      if (delta > 0) return this.chapterBoundaries.find((boundary) => compare(boundary, current) > 0)
      const before = this.chapterBoundaries.filter((boundary) => compare(boundary, current) <= 0)
      return before[before.length - 2]
    }
  },
  mounted() {
    this.refreshTtsVoices()
    window.speechSynthesis?.addEventListener('voiceschanged', this.refreshTtsVoices)
  },
  beforeDestroy() {
    window.speechSynthesis?.removeEventListener('voiceschanged', this.refreshTtsVoices)
    this.stopTts()
  }
}
