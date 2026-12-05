<template>
  <div class="page overflow-y-auto px-3 py-4 sm:px-6" :class="{ streaming: streamLibraryItem }">
    <h1 class="text-xl font-semibold">{{ $strings.LabelSearchAllLibraries }}</h1>
    <p v-if="query" class="mt-1 break-words text-gray-300">{{ $strings.MessageSearchResultsFor }} «{{ query }}»</p>
    <nav v-if="query" class="my-3 flex flex-wrap gap-2" :aria-label="$strings.LabelEpubSearchMode">
      <nuxt-link :to="{ path: '/search', query: { q: query } }" class="rounded border px-3 py-2" :class="semantic ? 'border-gray-500' : 'border-accent'">{{ $strings.LabelEpubSearchLiteral }}</nuxt-link>
      <nuxt-link :to="{ path: '/search', query: { q: query, mode: 'semantic' } }" class="rounded border px-3 py-2" :class="semantic ? 'border-accent' : 'border-gray-500'">{{ $strings.LabelEpubSearchAsk }}</nuxt-link>
    </nav>
    <template v-if="semantic">
      <controls-epub-answer endpoint="/api/ebook-search/answer" :question="query" show-book class="mt-3" @open="openPassage" />
      <p v-if="semanticError" class="my-3" role="status">{{ semanticError }}</p>
    </template>
    <template v-else>
      <p v-if="failed" class="my-4" role="status">{{ $strings.MessageSearchLibrariesFailed }}</p>
      <p v-else-if="query && !groups.length" class="my-4">{{ $getString('MessageNoSearchResultsFor', [query]) }}</p>
      <div v-if="groups.length" class="mt-4 grid items-start gap-4" :class="{ 'lg:grid-cols-2': groups.length > 1 }">
        <controls-library-search-results v-for="{ library, matches } in groups" :key="library.id" :library="library" :matches="matches" class="rounded border border-black-300 bg-primary p-3" />
      </div>
    </template>
  </div>
</template>

<script>
import searchLibraries from '@/utils/searchLibraries'

export default {
  watchQuery: ['q', 'mode'],
  async asyncData({ app, query }) {
    const term = typeof query.q === 'string' ? query.q.trim() : ''
    // mode=semantic: the question is answered by controls-epub-answer (RAG over the EPUBs)
    const semantic = query.mode === 'semantic' && !!term
    const results = semantic ? { groups: [], failed: false } : await searchLibraries(app.$axios, term)
    return { query: term, semantic, ...results, semanticError: '' }
  },
  data() {
    return { opening: false }
  },
  computed: {
    streamLibraryItem() {
      return this.$store.state.streamLibraryItem
    }
  },
  methods: {
    async openPassage(source) {
      if (this.opening) return
      this.opening = true
      this.semanticError = ''
      try {
        const libraryItem = await this.$axios.$get('/api/items/' + encodeURIComponent(source.book.id))
        if (this._isDestroyed) return
        const original = String(libraryItem.media?.ebookFile?.ino) === source.fileId
        this.$store.commit('showEReader', { libraryItem, keepProgress: false, fileId: original ? null : source.fileId, passage: source })
      } catch {
        this.semanticError = this.$strings.MessageSemanticOpenFailed
      } finally {
        this.opening = false
      }
    }
  }
}
</script>
