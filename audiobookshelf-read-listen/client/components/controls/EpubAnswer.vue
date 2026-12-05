<template>
  <div class="min-w-0" :aria-busy="busy">
    <p v-if="statusMessage" class="py-2 text-sm" role="status">{{ statusMessage }}</p>
    <p v-if="graphMessage" class="py-1 text-xs text-gray-300" role="status">{{ graphMessage }}</p>

    <div v-if="paragraphs.length" class="space-y-2 leading-relaxed" aria-live="polite">
      <p v-for="(segments, p) in paragraphs" :key="p">
        <template v-for="(segment, s) in segments">
          <button v-if="segment.source" :key="s" type="button" class="mx-0.5 rounded bg-accent/20 px-1 text-sm font-semibold text-accent hover:bg-accent/40" :aria-label="$getString('LabelEpubAnswerCitation', [segment.source.n])" @click="$emit('open', segment.source)">{{ segment.source.n }}</button>
          <span v-else :key="s">{{ segment.text }}</span>
        </template>
      </p>
    </div>

    <section v-if="titles.length" class="mt-4">
      <h3 class="mb-2 font-semibold">{{ $strings.LabelSemanticBookMatches }}</h3>
      <ul class="grid gap-2 md:grid-cols-2">
        <li v-for="book in titles" :key="book.id" class="rounded border border-black-300 p-2">
          <nuxt-link :to="'/item/' + book.id" class="font-semibold underline">{{ book.title }}</nuxt-link>
          <p v-if="book.description" class="mt-1 text-sm text-gray-300">{{ book.description }}</p>
        </li>
      </ul>
    </section>

    <section v-if="orderedSources.length" class="mt-4">
      <h3 class="mb-2 font-semibold">{{ $strings.LabelEpubAnswerSources }}</h3>
      <ol class="space-y-2">
        <li v-for="source in orderedSources" :key="source.n" class="rounded border p-2" :class="isCited(source) ? 'border-accent/70' : 'border-black-300 opacity-70'">
          <p class="text-sm font-semibold">
            <span class="text-accent">[{{ source.n }}]</span>
            <span v-if="showBook && source.book">{{ source.book.title }}</span>
            <span v-if="source.chapter" class="text-gray-300"> · {{ source.chapter }}</span>
          </p>
          <p class="my-1 text-sm">{{ source.text }}</p>
          <button type="button" class="min-h-8 rounded border border-gray-500 px-2 text-sm" @click="$emit('open', source)">{{ $strings.ButtonEpubSearchOpen }}</button>
        </li>
      </ol>
    </section>
  </div>
</template>

<script>
import streamEpubAnswer from '@/utils/epubAnswerStream'

const RETRY_WHILE_INDEXING_MS = 2500

export default {
  props: {
    /** API path that answers the question, e.g. '/api/ebook-search/answer' */
    endpoint: { type: String, required: true },
    question: { type: String, default: '' },
    /** Show the book title on each source (library-wide answers) */
    showBook: { type: Boolean, default: false }
  },
  data() {
    return { phase: 'idle', answer: '', sources: [], titles: [], citations: null, retrievalStatus: '', progress: 0, errorCode: '', model: '' }
  },
  computed: {
    graphMessage() {
      if (!this.sources.length || this.sources.every((source) => source.chapterCoverage)) return ''
      const used = this.sources.find((source) => source.graphMethod)
      if (used) return this.$getString('MessageGraphRagUsed', [used.graphMethod === 'fast' ? 'FastGraphRAG' : 'Standard GraphRAG'])
      const method = this.$store.state.serverSettings?.epubSearchMethod || 'vector'
      if (method === 'vector') return ''
      return this.$strings.MessageGraphRagFallback
    },
    busy() {
      return this.phase === 'retrieving' || this.phase === 'writing'
    },
    statusMessage() {
      if (this.phase === 'retrieving') return this.$strings.MessageEpubAnswerSearching
      if (this.phase === 'writing' && !this.answer) return this.$strings.MessageEpubAnswerWriting
      if (this.phase === 'error') {
        if (this.errorCode === 'model-missing') return this.$getString('MessageEpubAnswerModelMissing', [this.model])
        if (this.errorCode === 'unavailable') return this.$strings.MessageEpubSearchUnavailable
        return this.$strings.MessageEpubAnswerFailed
      }
      if (this.phase === 'status') {
        if (this.retrievalStatus === 'indexing') return this.$getString('MessageEpubSearchIndexing', [Math.round(100 * this.progress)])
        if (this.retrievalStatus === 'paused') return this.$strings.MessageEpubSearchPaused
        if (this.retrievalStatus === 'protected') return this.$strings.MessageEpubSearchProtected
        if (this.retrievalStatus === 'failed') return this.$strings.MessageEpubSearchFailed
        return this.$strings.MessageEpubSearchUnavailable
      }
      if (this.phase === 'done' && !this.sources.length) return this.$strings.MessageEpubAnswerNoSources
      return ''
    },
    sourcesByNumber() {
      return new Map(this.sources.map((source) => [source.n, source]))
    },
    /** Answer split into paragraphs of text and citation segments ([n] → clickable source) */
    paragraphs() {
      return this.answer
        .trim()
        .split(/\n\s*\n/)
        .filter((paragraph) => paragraph.trim())
        .map((paragraph) =>
          paragraph
            .split(/(\[\d{1,2}\])/)
            .filter(Boolean)
            .map((text) => ({ text, citation: /^\[\d{1,2}\]$/.test(text) }))
            .map(({ text, citation }) => ({ text, source: citation ? this.sourcesByNumber.get(Number(text.slice(1, -1))) : null, citation }))
            // A citation to a source that does not exist is a model mistake: hide it instead of showing "[7]"
            .filter((segment) => !segment.citation || segment.source)
        )
    },
    /** Cited sources first once the answer is complete */
    orderedSources() {
      if (!this.citations) return this.sources
      return [...this.sources].sort((a, b) => Number(this.isCited(b)) - Number(this.isCited(a)) || a.n - b.n)
    }
  },
  watch: {
    endpoint: 'ask',
    question: 'ask'
  },
  methods: {
    isCited(source) {
      return !this.citations || this.citations.includes(source.n)
    },
    reset() {
      Object.assign(this, { answer: '', sources: [], titles: [], citations: null, retrievalStatus: '', progress: 0, errorCode: '', model: '' })
    },
    stop() {
      this._controller?.abort()
      clearTimeout(this._retryTimer)
    },
    handleEvent(event) {
      if (event.type === 'sources') {
        this.sources = event.sources
        this.titles = event.titles || []
        this.phase = event.sources.length ? 'writing' : 'done'
      } else if (event.type === 'token') {
        this.answer += event.text
      } else if (event.type === 'done') {
        this.citations = event.citations
        this.phase = 'done'
      } else if (event.type === 'status') {
        this.retrievalStatus = event.status
        this.progress = event.progress || 0
        this.phase = 'status'
        if (event.status === 'indexing') this._retryTimer = setTimeout(this.ask, RETRY_WHILE_INDEXING_MS)
      } else if (event.type === 'error') {
        this.errorCode = event.code
        this.model = event.model || ''
        this.phase = 'error'
      }
    },
    async ask() {
      this.stop()
      this.reset()
      const question = this.question.trim()
      if (!question) {
        this.phase = 'idle'
        return
      }
      const controller = new AbortController()
      this._controller = controller
      this.phase = 'retrieving'
      try {
        await streamEpubAnswer({ store: this.$store, basePath: this.$config.routerBasePath || '' }, this.endpoint, question, {
          signal: controller.signal,
          onEvent: (event) => controller === this._controller && this.handleEvent(event)
        })
        if (controller === this._controller && this.busy) this.phase = 'done'
      } catch (error) {
        if (controller.signal.aborted) return
        this.errorCode = error.status === 503 ? 'unavailable' : 'failed'
        this.phase = 'error'
      }
    }
  },
  mounted() {
    this.ask()
  },
  beforeDestroy() {
    this.stop()
  }
}
</script>
