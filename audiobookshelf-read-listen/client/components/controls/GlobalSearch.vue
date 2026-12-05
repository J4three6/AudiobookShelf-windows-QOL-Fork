<template>
  <div class="">
    <div class="w-full relative sm:w-80">
      <form role="search" :aria-label="$strings.LabelSearchAllLibraries" @submit.prevent="submitSearch()">
        <ui-text-input ref="input" v-model="search" :placeholder="$strings.PlaceholderSearch" @input="inputUpdate" @focus="focussed" @blur="blurred" class="w-full h-8 text-sm" />
      </form>
      <button :aria-hidden="!search" class="absolute top-0 right-0 bottom-0 h-full flex items-center px-2 text-gray-400 cursor-pointer" @click="clickClear">
        <span v-if="!search" class="material-symbols" style="font-size: 1.2rem">&#xe8b6;</span>
        <span v-else class="material-symbols" style="font-size: 1.2rem">close</span>
      </button>
    </div>
    <div v-show="showMenu && (isTyping || isFetching || lastSearch)" class="absolute z-40 -mt-px w-full max-w-64 sm:max-w-80 sm:w-80 bg-bg border border-black-200 shadow-lg rounded-md py-1 px-2 text-base ring-1 ring-black/5 overflow-auto focus:outline-hidden sm:text-sm globalSearchMenu" @mousedown.stop.prevent>
      <button v-if="search.trim()" type="button" class="w-full border-b border-black-300 px-2 py-2 text-left hover:bg-black-400" @click="submitSearch(true)">{{ $strings.ButtonSearchLibraryByMeaning }}</button>
      <p v-if="isTyping || isFetching" class="p-2" role="status">{{ isTyping ? $strings.MessageThinking : $strings.MessageFetching }}</p>
      <template v-else>
        <p v-if="failed" class="p-2" role="status">{{ $strings.MessageSearchLibrariesFailed }}</p>
        <p v-else-if="!groups.length" class="p-2" role="status">{{ $strings.MessageNoResults }}</p>
        <controls-library-search-results v-for="{ library, matches } in groups" :key="library.id" :library="library" :matches="matches" class="border-b border-black-300 pb-2" @select="clearResults" />
        <button v-if="groups.length" type="button" class="w-full px-2 py-2 text-left hover:bg-black-400" @click="submitSearch()">{{ $strings.ButtonViewAllSearchResults }}</button>
      </template>
    </div>
  </div>
</template>

<script>
import searchLibraries from '@/utils/searchLibraries'

export default {
  data() {
    return {
      showMenu: false,
      focusTimeout: null,
      isTyping: false,
      isFetching: false,
      search: '',
      groups: [],
      failed: false,
      searchTimeout: null,
      searchRequest: 0,
      lastSearch: ''
    }
  },
  methods: {
    submitSearch(semantic = false) {
      const q = this.search.trim()
      if (!q) return
      this.clearResults()
      const query = semantic ? { q, mode: 'semantic' } : { q }
      if (this.$route.name !== 'search' || this.$route.query.q !== q || this.$route.query.mode !== query.mode) {
        this.$router.push({ path: '/search', query })
      }
    },
    clearResults() {
      this.search = ''
      this.inputUpdate('')
      this.showMenu = false
      this.$nextTick(() => this.$refs.input?.blur())
    },
    focussed() {
      clearTimeout(this.focusTimeout)
      this.showMenu = true
    },
    blurred() {
      clearTimeout(this.focusTimeout)
      this.focusTimeout = setTimeout(() => {
        this.showMenu = false
      }, 100)
    },
    async runSearch(query, request) {
      this.lastSearch = query
      this.isTyping = false
      this.isFetching = true
      const { groups, failed } = await searchLibraries(this.$axios, query, 3)
      if (request !== this.searchRequest) return

      this.groups = groups
      this.failed = failed
      this.isFetching = false
    },
    inputUpdate(value) {
      clearTimeout(this.searchTimeout)
      const request = ++this.searchRequest
      const query = (value || '').trim()
      this.lastSearch = ''
      this.groups = []
      this.failed = false
      this.isFetching = false
      this.isTyping = !!query
      if (query) {
        this.searchTimeout = setTimeout(() => this.runSearch(query, request), 750)
      }
    },
    clickClear() {
      this.clearResults()
    }
  },
  beforeDestroy() {
    clearTimeout(this.searchTimeout)
    clearTimeout(this.focusTimeout)
    this.searchRequest++
  }
}
</script>

<style scoped>
.globalSearchMenu {
  max-height: calc(100dvh - 75px);
}
</style>
