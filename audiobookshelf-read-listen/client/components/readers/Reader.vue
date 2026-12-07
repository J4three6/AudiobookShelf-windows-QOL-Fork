<template>
  <div v-if="show" id="reader" :data-theme="ereaderTheme" class="group fixed inset-x-0 top-0 z-60 data-[theme=dark]:bg-primary data-[theme=dark]:text-white data-[theme=black]:bg-black data-[theme=black]:text-white data-[theme=light]:bg-white data-[theme=light]:text-black data-[theme=sepia]:bg-[rgb(244,236,216)] data-[theme=sepia]:text-[#5b4636]" :class="{ 'reader-player-open': !!streamLibraryItem }">
    <header class="absolute inset-x-0 top-0 z-20 flex h-16 items-center gap-2 px-4">
      <div class="flex shrink-0 items-center">
        <button v-if="isEpub" @click="toggleToC" type="button" aria-label="Table of contents menu" class="inline-flex h-11 w-11 items-center justify-center opacity-80 hover:opacity-100">
          <span class="material-symbols text-2xl">menu</span>
        </button>
        <button v-if="hasSettings" @click="openSettings" type="button" aria-label="Ereader settings" class="inline-flex h-11 w-11 items-center justify-center opacity-80 hover:opacity-100">
          <span class="material-symbols text-1.5xl">settings</span>
        </button>
      </div>

      <h1 :data-type="ebookType" :title="abTitle" class="min-w-0 grow line-clamp-2 break-words text-center text-lg leading-tight sm:text-xl md:text-2xl data-[type=comic]:invisible">
        <span class="font-semibold">{{ abTitle }}</span>
        <span v-if="abAuthor" class="hidden md:inline"> – {{ abAuthor }}</span>
      </h1>

      <button v-if="isEpub && ereaderSettings.flow === 'scrolled-continuous'" type="button" :aria-label="$strings.ButtonEpubChapterStart" :title="$strings.ButtonEpubChapterStart" class="inline-flex h-11 w-9 shrink-0 items-center justify-center opacity-80 hover:opacity-100" @click="$refs.readerComponent?.goToScrollChapterStart()">
        <span class="material-symbols text-xl" aria-hidden="true">vertical_align_top</span>
      </button>
      <button @click="close" type="button" aria-label="Close ereader" class="inline-flex h-11 w-11 shrink-0 items-center justify-center opacity-80 hover:opacity-100">
        <span class="material-symbols text-2xl">close</span>
      </button>
    </header>

    <component v-if="componentName" ref="readerComponent" :key="`${selectedLibraryItem.id}-${ebookFileId || ''}-${componentName}-${isEpub ? ereaderSettings.flow : ''}`" :is="componentName" :library-item="selectedLibraryItem" v-bind="isEpub ? { narrationDisabled, initialSettings: ereaderSettings, initialLocation: epubModeLocation } : { playerOpen: !!streamLibraryItem }" :keep-progress="keepProgress" :file-id="ebookFileId" @touchstart="touchstart" @touchend="touchend" @hook:mounted="readerMounted" />

    <!-- TOC side nav -->
    <div v-if="tocOpen" class="w-full h-full absolute inset-0 bg-black/20 z-20" @click.stop.prevent="toggleToC"></div>
    <div
      v-if="isEpub"
      v-show="tocOpen"
      class="w-full max-w-96 h-full max-h-full absolute top-0 left-0 shadow-xl transition-transform z-30 group-data-[theme=dark]:bg-primary group-data-[theme=dark]:text-white group-data-[theme=black]:bg-black group-data-[theme=black]:text-white group-data-[theme=light]:bg-white group-data-[theme=light]:text-black group-data-[theme=sepia]:bg-[rgb(244,236,216)] group-data-[theme=sepia]:text-[#5b4636]"
      :style="tocViewportHeight ? { maxHeight: tocViewportHeight + 'px' } : null"
      @click.stop
    >
      <div class="flex flex-col p-4 h-full">
        <div class="flex items-center mb-2">
          <button @click.stop.prevent="toggleToC" type="button" aria-label="Close table of contents" class="inline-flex opacity-80 hover:opacity-100">
            <span class="material-symbols text-2xl">arrow_back</span>
          </button>

          <p class="text-lg font-semibold ml-2">{{ $strings.HeaderTableOfContents }}</p>
        </div>
        <form class="flex shrink-0 gap-2 mb-2" role="search" @submit.prevent="searchBook">
          <ui-text-input clearable ref="input" @clear="searchBook" v-model="searchQuery" :placeholder="$strings.PlaceholderSearch" custom-input-class="!text-base !bg-inherit" class="h-11 min-w-0 grow" />
          <button type="submit" class="min-h-11 shrink-0 rounded px-3 bg-accent text-primary">{{ $strings.ButtonSearch }}</button>
        </form>

        <div v-if="semanticSearchAvailable" class="mb-3 flex gap-2" :aria-label="$strings.LabelEpubSearchMode" role="group">
          <button type="button" class="min-h-10 rounded border px-2 text-sm" :class="!semanticMode ? 'border-accent' : 'border-gray-500'" :aria-pressed="!semanticMode" @click="setSearchMode(false)">{{ $strings.LabelEpubSearchLiteral }}</button>
          <button type="button" class="min-h-10 rounded border px-2 text-sm" :class="semanticMode ? 'border-accent' : 'border-gray-500'" :aria-pressed="semanticMode" @click="setSearchMode(true)">{{ $strings.LabelEpubSearchAsk }}</button>
        </div>

        <div v-if="semanticMode && isSearching" class="min-h-0 grow overflow-y-auto overscroll-contain">
          <controls-epub-answer :endpoint="answerEndpoint" :question="askedQuestion" @open="openSemanticResult" />
        </div>
        <div v-else class="min-h-0 grow overflow-y-auto overscroll-contain">
          <div v-if="isSearching && !this.searchResults.length" class="w-full h-40 justify-center">
            <p class="text-center text-xl py-4">{{ $strings.MessageNoResults }}</p>
          </div>

          <ul>
            <li v-for="chapter in isSearching ? this.searchResults : chapters" :key="chapter.id" class="py-1">
              <a :href="chapter.href" class="opacity-80 hover:opacity-100" @click.prevent="goToChapter(chapter.href)">{{ chapter.title }}</a>
              <div v-for="searchResults in chapter.searchResults" :key="searchResults.cfi" class="text-sm py-1 pl-4">
                <a :href="searchResults.cfi" class="opacity-50 hover:opacity-100" @click.prevent="goToSearchResult(searchResults.cfi)">{{ searchResults.excerpt }}</a>
              </div>

              <ul v-if="chapter.subitems.length">
                <li v-for="subchapter in chapter.subitems" :key="subchapter.id" class="py-1 pl-4">
                  <a :href="subchapter.href" class="opacity-80 hover:opacity-100" @click.prevent="goToChapter(subchapter.href)">{{ subchapter.title }}</a>
                  <div v-for="subChapterSearchResults in subchapter.searchResults" :key="subChapterSearchResults.cfi" class="text-sm py-1 pl-4">
                    <a :href="subChapterSearchResults.cfi" class="opacity-50 hover:opacity-100" @click.prevent="goToSearchResult(subChapterSearchResults.cfi)">{{ subChapterSearchResults.excerpt }}</a>
                  </div>
                </li>
              </ul>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <!-- ereader settings modal -->
    <modals-modal v-model="showSettings" name="ereader-settings-modal" :width="500" :height="'unset'" :processing="false">
      <template #outer>
        <div class="absolute top-0 left-0 p-5 w-3/4 overflow-hidden">
          <p class="text-xl md:text-3xl text-white truncate">{{ $strings.HeaderEreaderSettings }}</p>
        </div>
      </template>
      <div class="px-2 py-4 md:p-8 w-full text-base rounded-lg bg-bg shadow-lg border border-black-300 relative overflow-x-hidden overflow-y-auto" style="max-height: 80vh">
        <div class="flex items-center mb-4">
          <div class="w-40">
            <p class="text-lg">{{ $strings.LabelTheme }}:</p>
          </div>
          <ui-toggle-btns v-model="ereaderSettings.theme" :items="themeItems.theme" @input="settingsUpdated" />
        </div>
        <div v-if="isEpub" class="flex items-center gap-4 mb-4">
          <p id="ereader-invert-svg" class="text-lg">{{ $strings.LabelInvertMonochromeSvg }}</p>
          <ui-toggle-switch v-model="ereaderSettings.invertMonochromeSvg" labeled-by="ereader-invert-svg" @input="settingsUpdated" />
        </div>
        <div v-if="isEpub" class="flex items-center gap-4 mb-4">
          <p id="ereader-tts-double-click" class="text-lg">{{ $strings.LabelTtsDoubleClick }}</p>
          <ui-toggle-switch v-model="ereaderSettings.ttsDoubleClick" labeled-by="ereader-tts-double-click" @input="settingsUpdated" />
        </div>
        <div v-if="isEpub" class="flex items-center gap-4 mb-4">
          <p id="ereader-chapter-progress" class="text-lg">{{ $strings.LabelEpubChapterProgress }}</p>
          <ui-toggle-switch v-model="ereaderSettings.showChapterProgress" labeled-by="ereader-chapter-progress" @input="settingsUpdated" />
        </div>
        <div class="flex items-center gap-2">
          <span id="ereader-bionic-reading">{{ $strings.LabelEpubBionicReading }}</span>
          <ui-toggle-switch v-model="ereaderSettings.bionicReading" labeled-by="ereader-bionic-reading" @input="settingsUpdated" />
        </div>
        <div v-if="ereaderSettings.bionicReading" class="flex items-center gap-2">
          <label for="ereader-bionic-color">{{ $strings.LabelEpubBionicColor }}</label>
          <input id="ereader-bionic-color" type="color" :value="ereaderSettings.bionicReadingColor || (ereaderTheme === 'light' ? '#000000' : ereaderTheme === 'sepia' ? '#5b4636' : '#ffffff')" @input="setBionicReadingColor($event.target.value)" />
          <button v-if="ereaderSettings.bionicReadingColor" type="button" class="underline" @click="setBionicReadingColor('')">{{ $strings.ButtonReset }}</button>
        </div>
        <div class="flex items-center gap-2">
          <span id="ereader-disable-narration">{{ $strings.LabelEpubDisableNarration }}</span>
          <ui-toggle-switch :value="narrationDisabled" labeled-by="ereader-disable-narration" @input="setNarrationDisabled" />
        </div>
        <div class="flex items-center mb-4">
          <div class="w-40">
            <label for="ereader-font-family" class="text-lg">{{ $strings.LabelFontFamily }}</label>
          </div>
          <select id="ereader-font-family" v-model="ereaderSettings.font" class="min-w-0 rounded border border-current bg-primary p-2 text-white" @change="settingsUpdated">
            <option v-for="font in themeItems.font" :key="font.value" :value="font.value">{{ font.text }}</option>
          </select>
        </div>
        <div class="flex items-center mb-4">
          <div class="w-40">
            <p class="text-lg">{{ $strings.LabelFontScale }}:</p>
          </div>
          <ui-range-input v-model="ereaderSettings.fontScale" :min="5" :max="300" :step="5" @input="settingsUpdated" />
        </div>
        <div class="flex items-center mb-4">
          <div class="w-40">
            <p class="text-lg">{{ $strings.LabelLineSpacing }}:</p>
          </div>
          <ui-range-input v-model="ereaderSettings.lineSpacing" :min="100" :max="300" :step="5" @input="settingsUpdated" />
        </div>
        <div class="flex items-center mb-4">
          <div class="w-40">
            <p class="text-lg">{{ $strings.LabelFontBoldness }}:</p>
          </div>
          <ui-range-input v-model="ereaderSettings.textStroke" :min="0" :max="300" :step="5" @input="settingsUpdated" />
        </div>
        <div v-if="isEpub" class="flex flex-wrap items-center gap-2 mb-4">
          <p class="w-40 text-lg">{{ $strings.LabelEpubReadingMode }}</p>
          <ui-toggle-btns :value="ereaderSettings.flow" :items="epubFlowItems" @input="changeEpubFlow" />
        </div>
        <div v-if="ereaderSettings.flow !== 'scrolled-continuous'" class="flex items-center">
          <div class="w-40">
            <p class="text-lg">{{ $strings.LabelLayout }}:</p>
          </div>
          <ui-toggle-btns v-model="ereaderSettings.spread" :items="spreadItems" @input="settingsUpdated" />
        </div>
        <div v-if="isEpub && ereaderSettings.flow !== 'scrolled-continuous'" class="mt-4 flex flex-wrap items-center gap-2">
          <label for="ereader-page-margin" class="w-40 text-lg">{{ $strings.LabelEpubPageMargin }}</label>
          <input id="ereader-page-margin" :value="ereaderSettings.pageMarginWidth" type="range" min="0" max="96" step="4" @input="updatePageMargin" />
          <span class="text-sm tabular-nums">{{ ereaderSettings.pageMarginWidth }} px</span>
        </div>
        <div v-if="isEpub" class="mt-4 flex flex-wrap items-center gap-2">
          <template v-if="ereaderSettings.flow === 'scrolled-continuous'">
            <label for="ereader-scroll-text-margin" class="w-40 text-lg">{{ $strings.LabelEpubTextMargin }}</label>
            <input id="ereader-scroll-text-margin" v-model.number="ereaderSettings.scrollTextMargin" type="range" min="0" max="500" step="4" @input="settingsUpdated" />
            <span class="text-sm tabular-nums">{{ ereaderSettings.scrollTextMargin }} px</span>
          </template>
          <template v-else>
            <label for="ereader-paginated-text-margin" class="w-40 text-lg">{{ $strings.LabelEpubTextMargin }}</label>
            <input id="ereader-paginated-text-margin" v-model.number="ereaderSettings.paginatedTextMargin" type="range" min="0" max="500" step="4" @input="settingsUpdated" />
            <span class="text-sm tabular-nums">{{ ereaderSettings.paginatedTextMargin }} px</span>
          </template>
        </div>
      </div>
    </modals-modal>
  </div>
</template>

<script>
import { defaultEpubTypography } from '@/plugins/constants'

export default {
  data() {
    return {
      narrationDisabled: false,
      epubModeLocation: null,
      touchstartX: 0,
      touchstartY: 0,
      touchendX: 0,
      touchendY: 0,
      touchstartTime: 0,
      touchIdentifier: null,
      chapters: [],
      isSearching: false,
      semanticMode: false,
      askedQuestion: '',
      semanticRequest: 0,
      searchResults: [],
      searchQuery: '',
      tocOpen: false,
      tocViewportHeight: null,
      showSettings: false,
      ereaderSettings: {
        theme: 'dark',
        invertMonochromeSvg: false,
        showChapterProgress: true,
        bionicReading: false,
        bionicReadingColor: '',
        ttsDoubleClick: true,
        font: 'serif',
        ...defaultEpubTypography,
        fontBoldness: 100,
        spread: 'auto',
        flow: 'paginated',
        pageMarginWidth: 36,
        paginatedTextMargin: 0,
        scrollTextMargin: 12,
        textStroke: 0
      }
    }
  },
  head() {
    if (!this.show || !this.isEpub) return {}
    const themeColors = { black: '#000000', dark: '#232323', sepia: '#f4ecd8', light: '#ffffff' }
    const color = themeColors[this.ereaderTheme] || themeColors.dark
    return {
      meta: [{ hid: 'theme-color', name: 'theme-color', content: color }],
      // iOS can paint opaque system chrome from the document background.
      style: [{ hid: 'app-shell-background', cssText: 'html, body { background-color: ' + color + ' !important; }' }]
    }
  },
  watch: {
    narrationPreferenceKey: {
      immediate: true,
      handler(key) {
        this.narrationDisabled = !!key && localStorage.getItem(key) === '1'
      }
    },
    searchQuery() {
      this.cancelSemanticSearch()
    },
    show(newVal) {
      if (newVal) {
        this.init()
      }
    }
  },
  computed: {
    narrationPreferenceKey() {
      return process.client && this.selectedLibraryItem?.id ? 'epubNarrationDisabled-' + this.selectedLibraryItem.id : ''
    },
    show: {
      get() {
        return this.$store.state.showEReader
      },
      set(val) {
        this.$store.commit('setShowEReader', val)
      }
    },
    semanticSearchAvailable() {
      return this.isEpub && !!this.selectedLibraryItem.id && !this.selectedLibraryItem.id.endsWith('-readalong')
    },
    answerEndpoint() {
      const suffix = this.ebookFileId ? '/' + encodeURIComponent(this.ebookFileId) : ''
      return '/api/items/' + encodeURIComponent(this.selectedLibraryItem.id) + '/ebook-answer' + suffix
    },
    ereaderTheme() {
      if (this.isEpub) return this.ereaderSettings.theme
      return 'dark'
    },
    epubFlowItems() {
      return [
        { value: 'paginated', text: this.$strings.LabelEpubPages },
        { value: 'scrolled-continuous', text: this.$strings.LabelEpubScroll }
      ]
    },
    spreadItems() {
      return [
        {
          text: this.$strings.LabelLayoutSinglePage,
          value: 'none'
        },
        {
          text: this.$strings.LabelLayoutSplitPage,
          value: 'auto'
        }
      ]
    },
    themeItems() {
      return {
        theme: [
          {
            text: this.$strings.LabelThemeDark,
            value: 'dark'
          },
          {
            text: this.$strings.LabelThemePureBlack,
            value: 'black'
          },
          {
            text: this.$strings.LabelThemeSepia,
            value: 'sepia'
          },
          {
            text: this.$strings.LabelThemeLight,
            value: 'light'
          }
        ],
        font: [
          { text: this.$strings.LabelEpubPublisherFont, value: 'publisher' },
          { text: 'Serif', value: 'serif' },
          { text: 'Sans serif', value: 'sans-serif' },
          { text: 'Georgia', value: 'georgia' },
          { text: 'Palatino', value: 'palatino' },
          { text: 'Times New Roman', value: 'times' },
          { text: 'Arial', value: 'arial' },
          { text: 'Verdana', value: 'verdana' },
          { text: this.$strings.LabelEpubSystemFont, value: 'system' },
          { text: this.$strings.LabelEpubMonospaceFont, value: 'monospace' }
        ]
      }
    },
    componentName() {
      if (this.ebookType === 'epub') return 'readers-epub-reader'
      else if (this.ebookType === 'mobi') return 'readers-mobi-reader'
      else if (this.ebookType === 'pdf') return 'readers-pdf-reader'
      else if (this.ebookType === 'comic') return 'readers-comic-reader'
      return null
    },
    streamLibraryItem() {
      return this.$store.state.streamLibraryItem
    },
    hasSettings() {
      return this.isEpub
    },
    abTitle() {
      return this.mediaMetadata.title
    },
    abAuthor() {
      return this.mediaMetadata.authorName
    },
    selectedLibraryItem() {
      return this.$store.state.selectedLibraryItem || {}
    },
    media() {
      return this.selectedLibraryItem.media || {}
    },
    mediaMetadata() {
      return this.media.metadata || {}
    },
    libraryId() {
      return this.selectedLibraryItem.libraryId
    },
    folderId() {
      return this.selectedLibraryItem.folderId
    },
    ebookFile() {
      // ebook file id is passed when reading a supplementary ebook
      if (this.ebookFileId) {
        return this.selectedLibraryItem.libraryFiles.find((lf) => lf.ino === this.ebookFileId)
      }
      return this.media.ebookFile
    },
    ebookFormat() {
      if (!this.ebookFile) return null
      // Use file extension for supplementary ebook
      if (!this.ebookFile.ebookFormat) {
        return this.ebookFile.metadata.ext.toLowerCase().slice(1)
      }
      return this.ebookFile.ebookFormat
    },
    ebookType() {
      if (this.isMobi) return 'mobi'
      else if (this.isEpub) return 'epub'
      else if (this.isPdf) return 'pdf'
      else if (this.isComic) return 'comic'
      return null
    },
    isEpub() {
      return this.ebookFormat == 'epub'
    },
    isMobi() {
      return this.ebookFormat == 'mobi' || this.ebookFormat == 'azw3'
    },
    isPdf() {
      return this.ebookFormat == 'pdf'
    },
    isComic() {
      return this.ebookFormat == 'cbz' || this.ebookFormat == 'cbr'
    },
    keepProgress() {
      return this.$store.state.ereaderKeepProgress
    },
    ebookFileId() {
      return this.$store.state.ereaderFileId
    },
    isDarkTheme() {
      return ['dark', 'black'].includes(this.ereaderSettings.theme)
    }
  },
  methods: {
    goToSearchResult(cfi) {
      this.tocOpen = false
      this.$refs.readerComponent.goToSearchResult(cfi)
    },
    goToChapter(uri) {
      this.toggleToC()
      this.$refs.readerComponent.goToChapter(uri)
    },
    readerMounted() {
      if (this.isEpub) {
        if (this.epubModeLocation) {
          this.epubModeLocation = null
          return
        }
        const passage = this.$store.state.ereaderSearchPassage
        if (passage) this.$refs.readerComponent.goToSemanticResult(passage)
      }
    },
    updatePageMargin(event) {
      this.ereaderSettings.pageMarginWidth = Number(event.target.value)
      this.settingsUpdated()
    },
    setNarrationDisabled(value) {
      this.narrationDisabled = value
      localStorage.setItem(this.narrationPreferenceKey, value ? '1' : '0')
    },
    setBionicReadingColor(color) {
      this.ereaderSettings.bionicReadingColor = color
      this.settingsUpdated()
    },
    changeEpubFlow(flow) {
      if (flow === this.ereaderSettings.flow) return
      this.epubModeLocation = this.$refs.readerComponent?.readingLocation?.start?.cfi || this.epubModeLocation
      this.ereaderSettings.flow = flow
      this.settingsUpdated()
    },
    settingsUpdated() {
      this.$refs.readerComponent?.updateSettings?.(this.ereaderSettings)
      localStorage.setItem('ereaderSettings', JSON.stringify(this.ereaderSettings))
    },
    toggleToC() {
      this.tocOpen = !this.tocOpen
      this.updateTocViewport()
      this.chapters = this.$refs.readerComponent.chapters
    },
    updateTocViewport() {
      this.tocViewportHeight = window.visualViewport?.height || null
    },
    openSettings() {
      this.showSettings = true
    },
    hotkey(action, event) {
      if (!this.$refs.readerComponent) return

      if (this.isEpub && event && action !== this.$hotkeys.EReader.CLOSE) {
        return this.$refs.readerComponent.keyUp(event)
      }
      if (action === this.$hotkeys.EReader.NEXT_PAGE) {
        this.next()
      } else if (action === this.$hotkeys.EReader.PREV_PAGE) {
        this.prev()
      } else if (action === this.$hotkeys.EReader.CLOSE) {
        this.close()
      }
    },
    cancelSemanticSearch() {
      this.semanticRequest++
    },
    setSearchMode(semantic) {
      if (this.semanticMode === semantic) return
      this.semanticMode = semantic
      this.isSearching = false
      this.searchBook()
    },
    async openSemanticResult(result) {
      this.cancelSemanticSearch()
      this.tocOpen = false
      await this.$refs.readerComponent?.goToSemanticResult(result)
    },
    async searchBook() {
      const query = this.searchQuery.trim()
      this.cancelSemanticSearch()
      if (query && this.semanticMode && this.semanticSearchAvailable) {
        this.askedQuestion = query
        this.isSearching = true
        return
      }
      const request = this.semanticRequest
      if (query) {
        const results = await this.$refs.readerComponent.searchBook(query)
        if (this.searchQuery.trim() !== query || request !== this.semanticRequest || this.semanticMode) return
        this.searchResults = results
        this.isSearching = true
      } else {
        this.isSearching = false
        this.searchResults = []
      }
    },
    next() {
      if (this.$refs.readerComponent?.next) this.$refs.readerComponent.next()
    },
    prev() {
      if (this.$refs.readerComponent?.prev) this.$refs.readerComponent.prev()
    },
    handleGesture() {
      // Touch must be less than 1s. Must be > 60px drag and X distance > Y distance
      const touchTimeMs = Date.now() - this.touchstartTime
      if (touchTimeMs >= 1000) {
        console.log('Touch too long', touchTimeMs)
        return
      }

      const touchDistanceX = Math.abs(this.touchendX - this.touchstartX)
      const touchDistanceY = Math.abs(this.touchendY - this.touchstartY)
      const touchDistance = Math.sqrt(Math.pow(this.touchstartX - this.touchendX, 2) + Math.pow(this.touchstartY - this.touchendY, 2))
      if (touchDistance < 60) {
        return
      }

      if (touchDistanceX < 60 || touchDistanceY > touchDistanceX) {
        return
      }

      if (this.touchendX < this.touchstartX) {
        this.next()
      }
      if (this.touchendX > this.touchstartX) {
        this.prev()
      }
    },
    touchstart(e) {
      if (e.touches.length !== 1) {
        this.touchIdentifier = null
        return
      }
      // Ignore rapid touch
      if (this.touchstartTime && Date.now() - this.touchstartTime < 250) {
        return
      }

      this.touchstartX = e.touches[0].screenX
      this.touchstartY = e.touches[0].screenY
      this.touchstartTime = Date.now()
      this.touchIdentifier = e.touches[0].identifier
    },
    touchend(e) {
      if (this.touchIdentifier === null || this.touchIdentifier !== e.changedTouches[0]?.identifier) {
        return
      }

      this.touchendX = e.changedTouches[0].screenX
      this.touchendY = e.changedTouches[0].screenY
      this.touchIdentifier = null
      this.handleGesture()
    },
    registerListeners() {
      this.$eventBus.$on('reader-hotkey', this.hotkey)
      window.visualViewport?.addEventListener('resize', this.updateTocViewport)
      if (this.isEpub) return
      document.body.addEventListener('touchstart', this.touchstart)
      document.body.addEventListener('touchend', this.touchend)
    },
    unregisterListeners() {
      this.$eventBus.$off('reader-hotkey', this.hotkey)
      window.visualViewport?.removeEventListener('resize', this.updateTocViewport)
      document.body.removeEventListener('touchstart', this.touchstart)
      document.body.removeEventListener('touchend', this.touchend)
    },
    loadEreaderSettings() {
      try {
        const settings = localStorage.getItem('ereaderSettings')
        if (settings) {
          const _ereaderSettings = JSON.parse(settings)
          for (const key in this.ereaderSettings) {
            if (_ereaderSettings[key] !== undefined) {
              this.ereaderSettings[key] = _ereaderSettings[key]
            }
          }
        }
      } catch (error) {
        console.error('Failed to load ereader settings', error)
      }
    },
    init() {
      this.loadEreaderSettings()
      this.registerListeners()
    },
    close() {
      this.cancelSemanticSearch()
      this.semanticMode = false
      this.unregisterListeners()
      this.isSearching = false
      this.searchQuery = ''
      this.show = false
    }
  },
  mounted() {
    if (this.show) this.init()
  },
  beforeDestroy() {
    this.cancelSemanticSearch()
    this.unregisterListeners()
  }
}
</script>

<style>
#reader {
  bottom: 0;
}
#reader.reader-player-open {
  bottom: var(--media-player-height, 0px);
}
</style>
