<template>
  <div id="epub-reader" :style="{ '--abs-search-accent': searchAccent }" class="flex h-full w-full flex-col pt-16" @keydown="keyUp">
    <div class="relative flex min-h-0 flex-1 items-center justify-center" :style="{ paddingInline: textSideMargin }" @wheel.passive="pauseNarrationFollow" @scroll.capture="limitChapterScroll">
      <template v-if="scrollReading">
        <button type="button" class="absolute inset-y-0 left-0 z-[2] bg-transparent focus-visible:ring-2 focus-visible:ring-inset" :style="{ width: (readerPageMarginWidth || 36) + 'px' }" :aria-label="$strings.ButtonPreviousChapter" @click.stop="turnScrollChapter(-1)" />
        <button type="button" class="absolute inset-y-0 right-0 z-[2] bg-transparent focus-visible:ring-2 focus-visible:ring-inset" :style="{ width: (readerPageMarginWidth || 36) + 'px' }" :aria-label="$strings.ButtonNextChapter" @click.stop="turnScrollChapter(1)" />
      </template>
      <div v-if="!scrollReading && readerPageMarginWidth" @touchstart.passive="beginMarginTouch" @touchmove="moveMarginTouch">
        <button type="button" class="epub-page-margin absolute inset-y-0 left-0 z-[2] bg-transparent focus-visible:ring-2 focus-visible:ring-inset" :style="{ width: readerPageMarginWidth + 'px' }" :aria-label="$strings.ButtonEpubPageLeft" @click.stop="turnPage(-1)" />
        <button type="button" class="epub-page-margin absolute inset-y-0 right-0 z-[2] bg-transparent focus-visible:ring-2 focus-visible:ring-inset" :style="{ width: readerPageMarginWidth + 'px' }" :aria-label="$strings.ButtonEpubPageRight" @click.stop="turnPage(1)" />
      </div>
      <button v-if="!scrollReading" type="button" :aria-label="$strings.ButtonEpubPageLeft" :disabled="!hasPrev" @click="prev" class="w-24 shrink-0 h-full hidden sm:flex items-center overflow-x-hidden justify-center opacity-50 hover:opacity-100">
        <span v-if="hasPrev" class="material-symbols text-6xl">chevron_left</span>
      </button>
      <div id="frame" ref="frame" class="relative z-0 h-full min-w-0 w-full" :class="scrollReading ? 'epub-scroll-frame' : 'epub-paginated-frame sm:h-4/5'">
        <div id="viewer"></div>
      </div>
      <button v-if="!scrollReading" type="button" :aria-label="$strings.ButtonEpubPageRight" :disabled="!hasNext" @click="next" class="w-24 shrink-0 h-full hidden sm:flex items-center justify-center overflow-x-hidden opacity-50 hover:opacity-100">
        <span v-if="hasNext" class="material-symbols text-6xl">chevron_right</span>
      </button>
      <button v-if="canReturnToNarration" type="button" class="absolute bottom-2 right-16 z-10 min-h-11 rounded bg-primary px-3 text-sm text-white shadow-lg" @click="resumeNarrationFollow">
        {{ $strings.ButtonEpubReturnToNarration }}
      </button>
      <readers-epub-narration-menu v-if="!narrationDisabled" ref="narrationMenu" :narrations="narrations" :voices="ttsVoiceOptions" :last-choice="lastNarration" :tts-available="ttsAvailable" :ready="!!readingLocation" :loading="narrationLoading" :can-narrate-here="hasReadListenAlignment" @narrate-here="playFromCurrentPage(true)" @audiobook="selectNarration($event, true)" @tts="chooseNarrationVoice" @opening="refreshTtsVoices" @dismiss="clearPendingNarration" />
    </div>
    <div v-if="ttsActive" class="relative shrink-0 bg-primary px-2 pt-2 pb-1 text-white" :style="{ '--abs-player-accent': readListenColors.word }">
      <div class="mb-[9px] h-2 w-full overflow-hidden bg-gray-700" role="progressbar" :aria-label="$strings.LabelProgress" :aria-valuenow="ttsSentences.length ? Math.round((ttsCursor / ttsSentences.length) * 100) : 0">
        <div class="h-full bg-[var(--abs-player-accent)]" :style="{ width: (ttsSentences.length ? (ttsCursor / ttsSentences.length) * 100 : 0) + '%' }" />
      </div>
      <player-playback-controls compact sentences :paused="ttsPaused" :seek-loading="ttsLoading" :has-next-chapter="hasTtsNextChapter" @prevChapter="seekTtsSection(-1, true)" @next="seekTtsSection(1, true)" @jumpBackward="stepTtsSentence(-1)" @jumpForward="stepTtsSentence(1)" @playPause="toggleTts" />
      <button type="button" class="material-symbols absolute right-2 bottom-1 flex h-9 w-9 items-center justify-center text-2xl" :aria-label="$strings.ButtonTtsStop" :title="$strings.ButtonTtsStop" @click="stopTts">close</button>
    </div>
    <div v-if="chapterProgress !== null" role="progressbar" :aria-label="$strings.LabelEpubChapterProgress" :aria-valuenow="chapterProgress" class="relative h-[3px] w-full shrink-0 overflow-hidden">
      <div class="absolute inset-0 bg-current opacity-15" />
      <div class="h-full bg-current opacity-50" :style="{ width: chapterProgress + '%' }" />
    </div>
  </div>
</template>

<script>
import { getEpubChapterProgress } from '@/utils/epubChapterProgress'
import { locatePassage } from '@/utils/epubPassageLocator'
import ePub from 'epubjs'
import { detectAll } from 'tinyld/light'
import ContinuousViewManager from 'epubjs/lib/managers/continuous'
import epubTts from '@/mixins/epubTts'
import { ttsWordAtPoint } from '@/utils/epubTtsText'
import { pageSwipe, pageMarginWidth, visibleTextRect } from '@/utils/epubReadingLayout'
import { defaultEpubTypography, defaultReadListenColors, epubFontFamilies } from '@/plugins/constants'
import { colorsFromCover, contrastTextColor, groupsInDocument, indexAlignment, makeRange, timeForWord, wordAtTime } from '@/players/ReadListen'

/**
 * @typedef {object} EpubReader
 * @property {ePub.Book} book
 * @property {ePub.Rendition} rendition
 */
export default {
  mixins: [epubTts],
  props: {
    initialSettings: Object,
    initialLocation: String,
    narrationDisabled: Boolean,
    libraryItem: {
      type: Object,
      default: () => {}
    },
    keepProgress: Boolean,
    fileId: String
  },
  data() {
    return {
      coverHighlightColors: null,
      hasReadListenAlignment: false,
      narrations: [],
      narrationId: '',
      lastNarration: null,
      narrationLoading: false,
      searchResultCfi: null,
      /** @type {ePub.Book} */
      book: null,
      /** @type {ePub.Rendition} */
      rendition: null,
      chapters: [],
      readingLocation: null,
      narrationFollowing: !this.initialLocation,
      locationsReady: false,
      ereaderSettings: {
        theme: 'dark',
        invertMonochromeSvg: false,
        showChapterProgress: true,
        bionicReading: false,
        ttsDoubleClick: true,
        font: 'serif',
        ...defaultEpubTypography,
        spread: 'auto',
        flow: 'paginated',
        pageMarginWidth: 36,
        paginatedTextMargin: 0,
        scrollTextMargin: 12,
        ...this.initialSettings,
        textStroke: 0
      }
    }
  },
  watch: {
    narrationDisabled(disabled) {
      if (!disabled) {
        this.followAudio()
        return
      }
      this.stopTts()
      this.clearPendingNarration()
      this.clearReadListenHighlights()
      if (this._alignment && this.readListenAudioId === this._alignment.audioItemId &&
        this.$store.state.streamLibraryItem?.id === this.readListenAudioId) this.$eventBus.$emit('close-player')
    },
    readListenTime: 'followAudio',
    chapters() {
      this._scrollChapter = null
      const cfi = this.readingLocation?.start?.cfi
      if (this.scrollReading && cfi) this.rendition.display(cfi)
    },
    readListenCoverSrc: 'loadCoverHighlightColors',
    readListenAudioId() {
      this.followAudio()
    },
    readListenColors() {
      this.rendition?.getContents().forEach(this.applyReadListenColors)
    }
  },
  computed: {
    readerPageMarginWidth() {
      return pageMarginWidth(this.ereaderSettings.pageMarginWidth)
    },
    scrollReading() {
      return this.ereaderSettings.flow === 'scrolled-continuous'
    },
    textSideMargin() {
      const margin = this.scrollReading ? this.ereaderSettings.scrollTextMargin : this.ereaderSettings.paginatedTextMargin
      return `min(${margin ?? (this.scrollReading ? 12 : 0)}px, 25%)`
    },
    canReturnToNarration() {
      return !this.narrationDisabled && !this.narrationFollowing && this.hasReadListenAlignment && !!this.readListenAudioId &&
        this.$store.state.streamLibraryItem?.id === this.readListenAudioId
    },
    chapterBoundaries() {
      const compare = new ePub.CFI().compare
      return this.flattenChapters(structuredClone(this.chapters)).map(({ cfi }) => cfi).sort(compare)
    },
    chapterProgress() {
      if (!this.ereaderSettings.showChapterProgress || !this.readingLocation) return null

      return getEpubChapterProgress(this.readingLocation, this.chapterBoundaries, this.locationsReady ? this.book.locations : null, new ePub.CFI().compare)
    },
    readListenColorFromCover() {
      return !!this.$store.getters['user/getUserSetting']('readListenColorFromCover')
    },
    readListenCoverSrc() {
      if (!this.readListenColorFromCover) return null
      const audiobook = this.$store.state.streamLibraryItem
      const coverItem = audiobook && audiobook.id === this.readListenAudioId ? audiobook : this.libraryItem
      return this.$store.getters['globals/getAutomaticCoverSrc'](coverItem)
    },
    searchAccent() {
      return (this.readListenColorFromCover && this.coverHighlightColors?.word) || defaultReadListenColors.word
    },
    readListenColors() {
      if (this.readListenColorFromCover) return this.coverHighlightColors || defaultReadListenColors
      const getSetting = this.$store.getters['user/getUserSetting']
      const sentence = getSetting('readListenSentenceColor')
      const word = getSetting('readListenWordColor')
      return {
        sentence: /^#[0-9a-f]{6}$/i.test(sentence) ? sentence : defaultReadListenColors.sentence,
        word: /^#[0-9a-f]{6}$/i.test(word) ? word : defaultReadListenColors.word
      }
    },
    readListenAudioId() {
      return this.$store.state.readListenAudioId
    },
    readListenTime() {
      return this.$store.state.readListenTime
    },
    /** @returns {string} */
    libraryItemId() {
      return this.libraryItem?.id
    },
    allowScriptedContent() {
      return this.$store.getters['libraries/getLibraryEpubsAllowScriptedContent']
    },
    hasPrev() {
      return !this.readingLocation?.atStart
    },
    hasNext() {
      return !this.readingLocation?.atEnd
    },
    userMediaProgress() {
      if (!this.libraryItemId) return
      return this.$store.getters['user/getUserMediaProgress'](this.libraryItemId)
    },
    savedEbookLocation() {
      if (!this.keepProgress) return null
      if (!this.userMediaProgress?.ebookLocation) return null
      // Validate ebookLocation is an epubcfi
      if (!String(this.userMediaProgress.ebookLocation).startsWith('epubcfi')) return null
      return this.userMediaProgress.ebookLocation
    },
    localStorageLocationsKey() {
      return `ebookLocations-${this.libraryItemId}`
    },
    ebookUrl() {
      if (this.fileId) {
        return `/api/items/${this.libraryItemId}/ebook/${this.fileId}`
      }
      return `/api/items/${this.libraryItemId}/ebook`
    },
    themeRules() {
      const theme = this.ereaderSettings.theme
      const isBlack = theme === 'black'
      const isDark = isBlack || theme === 'dark'
      const isSepia = theme === 'sepia'

      const fontColor = isDark
        ? '#fff'
        : isSepia
        ? '#5b4636'
        : '#000'

      const backgroundColor = isDark
        ? (isBlack ? '#000' : 'rgb(35 35 35)')
        : isSepia
        ? 'rgb(244, 236, 216)'
        : 'rgb(255, 255, 255)'

      const lineSpacing = this.ereaderSettings.lineSpacing / 100
      const textStroke  = this.ereaderSettings.textStroke  / 100

      return {
        '*': {
          color: `${fontColor}!important`,
          'background-color': `${backgroundColor}!important`,
          'line-height': `${lineSpacing}rem!important`,
          '-webkit-text-stroke': `${textStroke}px ${fontColor}!important`
        },
        'html[data-abs-invert-svg] [data-abs-dark-vector]': {
          filter: 'invert(1)!important',
          'background-color': 'transparent!important'
        },
        a: {
          color: `${fontColor}!important`
        }
      }
    }
  },
  methods: {
    async markDarkSvgImage(img) {
      const src = img.currentSrc || img.getAttribute('src') || ''
      const resources = this.book?.resources
      const index = src.startsWith('blob:') ? resources?.replacementUrls.indexOf(src) : -1
      if (!/^data:image\/svg\+xml[;,]|\.svg(?:[?#]|$)/i.test(src) && resources?.assets[index]?.type !== 'image/svg+xml') return
      try {
        await img.decode()
        const canvas = img.ownerDocument.createElement('canvas')
        canvas.width = canvas.height = 32
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, 32, 32)
        const { data } = ctx.getImageData(0, 0, 32, 32)
        let dark = false
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 24) continue
          const min = Math.min(data[i], data[i + 1], data[i + 2])
          const max = Math.max(data[i], data[i + 1], data[i + 2])
          if (max - min > 12) return
          if (max < 100) dark = true
        }
        if (dark) img.setAttribute('data-abs-dark-vector', '')
      } catch {
        // Keep the original colors when the SVG cannot be sampled.
      }
    },
    markDarkInlineSvg(svg) {
      if (svg.parentElement?.closest('svg') || svg.querySelector('image, foreignObject, use, filter')) return
      let dark = false
      for (const shape of svg.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text')) {
        const style = svg.ownerDocument.defaultView.getComputedStyle(shape)
        for (const paint of [style.fill, style.stroke]) {
          if (paint === 'none') continue
          const rgb = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(paint)
          if (!rgb) return
          const min = Math.min(rgb[1], rgb[2], rgb[3])
          const max = Math.max(rgb[1], rgb[2], rgb[3])
          if (max - min > 12) return
          if (max < 100) dark = true
        }
      }
      if (dark) svg.setAttribute('data-abs-dark-vector', '')
    },
    async loadCoverHighlightColors(src = this.readListenCoverSrc) {
      this.coverHighlightColors = null
      if (!src) return
      const colors = await colorsFromCover(src)
      if (!this._isDestroyed && this.readListenCoverSrc === src) this.coverHighlightColors = colors
    },
    readListenUrl(fileId = this.fileId) {
      const suffix = fileId ? '/' + encodeURIComponent(fileId) : ''
      return `/api/items/${this.libraryItemId}/read-listen${suffix}?from=epub`
    },
    narrationStorageKey() {
      return `readListenNarrator-${this.libraryItemId}-${this.fileId || ''}`
    },
    loadLastNarration() {
      try {
        const key = this.narrationStorageKey()
        const choice = JSON.parse(localStorage.getItem(key + '-last'))
        const previous = localStorage.getItem(key)
        if (typeof choice?.id === 'string' && ['audiobook', 'tts'].includes(choice.type)) {
          this.lastNarration = choice
          if (choice.type === 'tts') this.ttsChoice = choice.id
        } else if (previous) {
          this.lastNarration = { type: 'audiobook', id: previous }
        }
      } catch {}
    },
    rememberNarration(type, id) {
      this.lastNarration = { type, id }
      try {
        localStorage.setItem(this.narrationStorageKey() + '-last', JSON.stringify(this.lastNarration))
      } catch {}
    },
    async loadReadListen() {
      try {
        const result = await this.$axios.$get(this.readListenUrl() + '&narrations=1', { progress: false })
        if (this._isDestroyed) return
        // During an update the previous server can still return a single link.
        if (result.chapters) {
          this.narrations = [{ audioItemId: result.audioItemId, narrationLabel: result.narrationLabel || this.$strings.LabelNarrationAudiobook }]
          this.narrationId = result.audioItemId
          this.applyNarration(result)
          return
        }
        this.narrations = result.narrations
        const remembered = localStorage.getItem(this.narrationStorageKey())
        const ids = this.narrations.map((option) => option.audioItemId)
        const active = this.readListenAudioId || this.$store.state.streamLibraryItem?.id
        this.narrationId = ids.includes(active) ? active : ids.includes(remembered) ? remembered : ids.length === 1 ? ids[0] : ''
        const link = await this.fetchNarration(this.narrationId || ids[0])
        if (!this._isDestroyed) this.applyNarration(link)
      } catch (error) {
        if (error.response?.status !== 404) console.error('EPUB synchronization failed', error)
      }
    },
    fetchNarration(id) {
      return this.$axios.$get(this.readListenUrl() + '&audioItemId=' + encodeURIComponent(id), { progress: false })
    },
    applyNarration(link) {
      this.clearReadListenHighlights()
      this._alignment = { ...indexAlignment(link.chapters), audioItemId: link.audioItemId }
      this.hasReadListenAlignment = this._alignment.timeline.length > 0
      this._readListenViews.forEach(({ contents }) => contents.document?.documentElement.setAttribute('data-abs-synced-epub', ''))
      this.followAudio()
    },
    clearPendingNarration() {
      this._pendingNarration = null
    },
    chooseNarrationVoice(choice) {
      this.clearPendingNarration()
      this.rememberNarration('tts', choice)
      const word = this._highlightedEntry && this._highlightedRange
      const start = word && this._highlightedWindow?.frameElement?.isConnected
        ? { index: word.index, cfi: word.cfi }
        : null
      this.chooseTtsVoice(choice, start)
    },
    async selectNarration(id, fromPage = false) {
      if (this.narrationDisabled || !id || this.narrationLoading || !this._alignment) return
      const switchingFromTts = this.ttsActive
      const ttsCfi = switchingFromTts && (this._ttsWordCfi || this._ttsExcerpt?.cfi || this.ttsSentences[this.ttsCursor]?.startCfi || this._ttsStart?.start.cfi)
      const active = this.$store.state.streamLibraryItem?.id === this._alignment.audioItemId && this.readListenAudioId === this._alignment.audioItemId
      const pending = this._pendingNarration
      const clock = this._readListenClock
      const seconds = clock?.id === this._alignment.audioItemId ? clock.seconds : this.readListenTime
      const position = pending?.position || (active && wordAtTime(this._alignment.timeline, seconds * 1000))
      const autoPlay = switchingFromTts ? !this.ttsPaused : !!pending || this.$store.state.streamIsPlaying
      this._pendingNarration = null
      this.narrationLoading = true
      try {
        const link = id === this._alignment.audioItemId ? null : await this.fetchNarration(id)
        if (this._isDestroyed || this.narrationDisabled) return
        const next = link ? indexAlignment(link.chapters) : this._alignment
        const chapter = position && next.chapters.find((entry) =>
          entry.href === position.chapter.href && entry.fragment === position.chapter.fragment && entry.wordCount === position.chapter.wordCount)
        const time = switchingFromTts
          ? (ttsCfi ? this.narrationAtCfi(ttsCfi, next)?.time : null)
          : chapter && timeForWord(chapter, position.index)
        if ((switchingFromTts || active || pending) && !Number.isFinite(time)) {
          this.$toast.info(this.$strings.MessageReadListenResultNotTimed)
          return
        }
        this.narrationId = id
        try { localStorage.setItem(this.narrationStorageKey(), id) } catch {}
        this.rememberNarration('audiobook', id)
        if (link) this.applyNarration(link)
        if (Number.isFinite(time)) this.startReaderNarration(time, autoPlay)
        else if (fromPage) {
          this.narrationLoading = false
          this.playFromCurrentPage()
        }
      } catch {
        if (!this._isDestroyed) {
          this.$toast.error(this.$strings.MessageReadListenOpenFailed)
        }
      } finally {
        this.narrationLoading = false
      }
    },
    applyReadListenColors(contents) {
      const { sentence, word } = this.readListenColors
      const style = contents.document.documentElement.style
      style.setProperty('--abs-read-listen-sentence-color', sentence + '60')
      style.setProperty('--abs-read-listen-word-color', word)
      style.setProperty('--abs-read-listen-word-text', contrastTextColor(word))
    },
    readListenContents(contents, section) {
      if (!contents?.document) return
      this.applyReadListenColors(contents)
      if (this._alignment) contents.document.documentElement.setAttribute('data-abs-synced-epub', '')
      contents.addStylesheetRules({
        '::highlight(abs-tts-sentence), ::highlight(abs-read-listen-sentence)': { 'background-color': 'var(--abs-read-listen-sentence-color)' },
        '::highlight(abs-tts-word), ::highlight(abs-read-listen-word)': { 'background-color': 'var(--abs-read-listen-word-color)', color: 'var(--abs-read-listen-word-text)' }
      })
      this.listenForWordTaps(contents, section)
      const view = { contents, section }
      this._readListenViews.set(section.index, view)
    },
    scrollChapterStarts() {
      const spine = this.book.spine
      const first = spine.first()
      if (!first) return []
      const sectionStart = (section) => 'epubcfi(' + section.cfiBase + '!/4)'
      const compare = new ePub.CFI().compare
      const starts = this.chapterBoundaries.length
        ? [sectionStart(first), ...this.chapterBoundaries]
        : spine.spineItems.filter((section) => section.linear).map(sectionStart)
      return starts.filter((cfi, index) => index === 0 || compare(cfi, starts[index - 1]) > 0)
    },
    selectScrollChapter(cfi) {
      const compare = new ePub.CFI().compare
      this._scrollChapter = this.scrollChapterStarts().filter((start) => compare(start, cfi) <= 0).pop()
    },
    scrollChapterOffset(cfi) {
      if (!cfi) return null
      const { manager } = this.rendition
      const section = this.book.spine.get(cfi)
      const view = section && manager.views.find(section)
      if (!view?.contents) return null
      return Math.round(manager.container.scrollTop + view.position().top - manager.container.getBoundingClientRect().top + view.locationOf(cfi).top)
    },
    scrollChapterSections() {
      const starts = this.scrollChapterStarts()
      const index = starts.indexOf(this._scrollChapter)
      const first = this.book.spine.get(starts[index])
      const next = starts[index + 1] && this.book.spine.get(starts[index + 1])
      const nextStartsSection = next && new ePub.CFI(starts[index + 1]).path.steps.length === 1
      return [first?.index ?? 0, next ? next.index - (nextStartsSection ? 1 : 0) : Infinity]
    },
    limitChapterScroll(event, edge) {
      const manager = this.rendition?.manager
      const container = manager?.container
      if (!this.scrollReading || !container || (event && event.target !== container) || (event && this._turningScrollChapter)) return
      if (!this._scrollChapter && this.readingLocation?.start?.cfi) {
        this.selectScrollChapter(this.readingLocation.start.cfi)
      }
      const starts = this.scrollChapterStarts()
      const index = starts.indexOf(this._scrollChapter)
      if (index < 0) return
      const start = this.scrollChapterOffset(starts[index])
      const next = starts[index + 1]
      const [, last] = this.scrollChapterSections()
      const finalView = manager.views.all().find((view) => view.section.index === last)
      const finalBottom = finalView?.displayed
        ? container.scrollTop + finalView.position().bottom - container.getBoundingClientRect().top
        : container.scrollHeight
      const end = (next && this.scrollChapterOffset(next)) ?? finalBottom
      const nativeEnd = Math.max(0, container.scrollHeight - container.clientHeight)
      const top = Math.min(nativeEnd, Math.max(0, start ?? 0))
      const bottom = Math.min(nativeEnd, Math.max(top, end - container.clientHeight))
      // Safari can report offsets outside the native scroll range during rubber-banding.
      // Only write a scroll position when navigating or enforcing an in-document boundary.
      const current = Math.min(nativeEnd, Math.max(0, container.scrollTop))
      const position = edge === 'end' ? bottom : edge === 'start' ? top : Math.min(bottom, Math.max(top, current))
      if (edge || Math.abs(position - current) >= 1) container.scrollTop = position
      const crop = Math.max(0, position + container.clientHeight - end)
      container.style.clipPath = crop ? `inset(0 0 ${crop}px 0)` : ''
    },
    goToScrollChapterStart() {
      if (!this.scrollReading || this._turningScrollChapter) return
      this.pauseNarrationFollow()
      this.stopTts()
      this.clearSearchResult()
      if (this._scrollChapter) return this.rendition.display(this._scrollChapter)
      this.limitChapterScroll(null, 'start')
    },
    async turnScrollChapter(direction) {
      if (!this.rendition?.manager || this._turningScrollChapter) return
      this.limitChapterScroll()
      const starts = this.scrollChapterStarts()
      const current = starts.indexOf(this._scrollChapter)
      const target = starts[current + direction]
      if (current < 0 || !target) return
      this.pauseNarrationFollow()
      this.stopTts()
      this.clearSearchResult()
      this._turningScrollChapter = true
      try {
        this._scrollChapter = target
        const [first, last] = this.scrollChapterSections()
        const boundary = this.book.spine.get(starts[current])
        const anchor = direction > 0 ? target : last === boundary.index
          ? starts[current]
          : Math.max(first, last)
        await this.rendition.display(anchor)
        if (direction < 0) {
          const views = this.rendition.manager.views.all()
          if (views.length) {
            this._chapterEndObserver = new ResizeObserver(() => {
              this.limitChapterScroll(null, 'end')
              this.rendition.reportLocation()
            })
            for (const view of views) this._chapterEndObserver.observe(view.element)
          }
        }
        this.limitChapterScroll(null, direction < 0 ? 'end' : 'start')
        this.rendition.reportLocation()
      } finally {
        this._turningScrollChapter = false
      }
    },
    listenForWordTaps(contents, section) {
      const doc = contents.document
      let lastTouch = -Infinity
      const mouseDoubleClickMs = 500
      const mouseMoveTolerancePx = 5
      let mouseOrigin = null
      let mousePressed = false
      let lastMouseRelease = null
      const withinMouseTolerance = (event) => mouseOrigin && Math.hypot(event.screenX - mouseOrigin.x, event.screenY - mouseOrigin.y) <= mouseMoveTolerancePx
      const cancelMouseClick = () => {
        mouseOrigin = null
        mousePressed = false
        lastMouseRelease = null
      }
      doc.addEventListener('mousedown', (event) => {
        if (event.button !== 0 || (event.sourceCapabilities?.firesTouchEvents ?? (event.timeStamp - lastTouch < 700))) {
          cancelMouseClick()
          return
        }
        if (!withinMouseTolerance(event)) {
          cancelMouseClick()
          mouseOrigin = { x: event.screenX, y: event.screenY }
        }
        mousePressed = true
      }, true)
      doc.addEventListener('mousemove', (event) => {
        if (!withinMouseTolerance(event)) cancelMouseClick()
      }, true)
      doc.addEventListener('mouseout', (event) => {
        if (!event.relatedTarget) cancelMouseClick()
      }, true)
      contents.window.addEventListener('blur', cancelMouseClick)
      doc.addEventListener('mouseup', (event) => {
        if (!mousePressed || event.button !== 0 || !withinMouseTolerance(event)) {
          cancelMouseClick()
          return
        }
        mousePressed = false
        // Measure between releases so a held second press can still time out or become a drag.
        if (lastMouseRelease !== null && event.timeStamp - lastMouseRelease <= mouseDoubleClickMs) {
          cancelMouseClick()
          this.playFromWord(event, contents, section)
          return
        }
        lastMouseRelease = event.timeStamp
      }, true)
      this.listenForReadingGestures(contents, (event) => {
        lastTouch = event.timeStamp
        cancelMouseClick()
      })
    },
    listenForReadingGestures(contents, markTouch) {
      const doc = contents.document
      let start
      doc.addEventListener('wheel', () => this.pauseNarrationFollow(), { passive: true })
      doc.addEventListener('touchstart', (event) => {
        markTouch(event)
        start = null
        if (event.touches.length !== 1 || event.target.closest?.('button,input,select,textarea,[contenteditable]')) return
        const touch = event.touches[0]
        start = { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp }
      }, { passive: true })
      const swipe = (event, touch) => {
        if (!start || !touch || this.scrollReading || contents.window.getSelection()?.isCollapsed === false) return
        const direction = pageSwipe(start, touch, event.timeStamp)
        if (!direction) return
        if (event.cancelable) event.preventDefault()
        start = null
        this.turnPage(direction)
      }
      doc.addEventListener('touchmove', (event) => {
        if (event.touches.length !== 1) { start = null; return }
        const touch = event.touches[0]
        if (start && Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 12) this.pauseNarrationFollow()
        // Safari may cancel the release event after it takes over a pan.
        // Commit a horizontal swipe while the original touch is still active.
        swipe(event, touch)
      }, { capture: true, passive: false })
      doc.addEventListener('touchcancel', () => { start = null }, { passive: true })
      doc.addEventListener('touchend', (event) => {
        markTouch(event)
        const touch = Array.from(event.changedTouches).find(({ identifier }) => identifier === start?.id)
        swipe(event, touch)
        start = null
      }, { capture: true, passive: false })
    },
    beginMarginTouch(event) {
      const touch = event.touches[0]
      this._epubMarginSwipe = event.touches.length === 1
        ? { x: touch.clientX, y: touch.clientY, id: touch.identifier, time: event.timeStamp }
        : null
    },
    moveMarginTouch(event) {
      const start = this._epubMarginSwipe
      if (!start || event.touches.length !== 1) return
      const touch = event.touches[0]
      if (touch.identifier !== start.id) return
      const direction = pageSwipe(start, touch, event.timeStamp)
      if (direction && event.cancelable) {
        event.preventDefault()
        this._epubMarginSwipe = null
        this.turnPage(direction)
      }
    },
    turnPage(direction) {
      if (this.scrollReading || !this.rendition?.manager) return
      const forward = this.rendition.settings.direction === 'rtl' ? direction < 0 : direction > 0
      if (forward ? this.hasNext : this.hasPrev) return forward ? this.next() : this.prev()
    },
    readListenWords(view, alignment = this._alignment) {
      if (view.alignment !== alignment) {
        view.groups = groupsInDocument(view.contents, view.section, alignment.chapters)
        view.alignment = alignment
      }
      return view.groups
    },
    startTtsAtWord(event, contents, section) {
      if (!this.ttsAvailable || event.target.closest?.('a, button, nav, [hidden], [aria-hidden="true"]')) return
      const wordStart = ttsWordAtPoint(contents.document, event.clientX, event.clientY)
      if (!wordStart) return
      event.preventDefault?.()
      this.startTts({ index: section.index, cfi: contents.cfiFromRange(wordStart) }, true)
    },
    playFromWord(event, contents, section, requireWordHit = false) {
      if (this.narrationDisabled) return
      const audiobookSelected = this.lastNarration?.type === 'audiobook' && this.narrations.some(({ audioItemId }) => audioItemId === this.lastNarration.id)
      if (this.ereaderSettings.ttsDoubleClick && !audiobookSelected) {
        return this.startTtsAtWord(event, contents, section)
      }
      const time = this.readListenTimeAtPoint(event, contents, section, requireWordHit)
      if (!Number.isFinite(time)) return
      event.preventDefault?.()
      this.playFromReaderTime(time, contents)
    },
    readListenTimeAtPoint(event, contents, section, requireWordHit = false) {
      if (!this._alignment || event.target.closest?.('a,button')) return
      const view = this._readListenViews.get(section.index)
      if (!view || view.contents !== contents) return
      const doc = contents.document
      const point = doc.caretPositionFromPoint?.(event.clientX, event.clientY)
      const caret = point || doc.caretRangeFromPoint?.(event.clientX, event.clientY)
      if (!caret && !requireWordHit) return
      const node = point?.offsetNode || caret?.startContainer
      const offset = point?.offsetNode ? point.offset : caret?.startOffset
      const matchesPoint = (range) => Array.from(range.getClientRects()).some((rect) =>
        event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom)
      const groups = this.readListenWords(view)
      for (const [chapter, words] of groups) {
        const index = words.findIndex((word) => {
          if (!node || (word.node !== node && word.endNode !== node)) return false
          const range = makeRange(word)
          if (!range.isPointInRange(node, offset)) return false
          return !requireWordHit || matchesPoint(range)
        })
        if (index >= 0) return timeForWord(chapter, index)
      }
      if (!requireWordHit) return
      // The caret API can miss text in a paginated EPUB iframe. Hit-test the rendered word ranges instead.
      const hit = doc.elementFromPoint(event.clientX, event.clientY) || event.target
      for (const [chapter, words] of groups) {
        const index = words.findIndex((word) => (hit.contains(word.node) || hit.contains(word.endNode || word.node)) && matchesPoint(makeRange(word)))
        if (index >= 0) return timeForWord(chapter, index)
      }
    },
    narrationAtCfi(cfi, alignment = this._alignment) {
      const section = new ePub.CFI(cfi).spinePos
      const view = this._readListenViews.get(section)
      const match = view?.contents.range(cfi)
      if (!match || !alignment) return null
      for (const [chapter, words] of this.readListenWords(view, alignment)) {
        const index = words.findIndex((word, wordIndex) => {
          if (!Number.isFinite(timeForWord(chapter, wordIndex))) return false
          if (!match.collapsed && word.node === match.endContainer && word.start === match.endOffset) return false
          if (match.isPointInRange(word.node, word.start)) return true
          const range = makeRange(word)
          if (range.endContainer === match.startContainer && range.endOffset === match.startOffset) return false
          return range.isPointInRange(match.startContainer, match.startOffset)
        })
        if (index >= 0) return { time: timeForWord(chapter, index), contents: view.contents }
      }
      return null
    },
    playFromSearchResult() {
      const match = this.narrationAtCfi(this.searchResultCfi)
      if (match) this.playFromReaderTime(match.time, match.contents)
      else this.$toast.info(this.$strings.MessageReadListenResultNotTimed)
    },
    playFromCurrentPage(visibleOnly = false) {
      if (!visibleOnly && this.searchResultCfi) return this.playFromSearchResult()
      const manager = this.rendition?.manager
      if (!manager?.container || !this._alignment) return
      const viewport = manager.container.getBoundingClientRect()
      const views = manager.visible().slice().sort((a, b) => a.index - b.index)
      let partial

      for (const rendered of views) {
        const view = this._readListenViews.get(rendered.index)
        const iframe = view?.contents.window.frameElement
        if (!iframe?.isConnected) continue
        const frame = iframe.getBoundingClientRect()
        for (const [chapter, words] of this.readListenWords(view)) {
          for (const [index, word] of words.entries()) {
            const rects = Array.from(makeRange(word).getClientRects())
            if (!rects.some((rect) => visibleTextRect(rect, viewport, frame, false))) continue
            const time = timeForWord(chapter, index)
            if (!Number.isFinite(time)) continue
            if (rects.some((rect) => visibleTextRect(rect, viewport, frame, true))) {
              return this.playFromReaderTime(time, view.contents)
            }
            partial ||= { time, contents: view.contents }
          }
        }
      }
      if (partial) this.playFromReaderTime(partial.time, partial.contents)
      else this.$toast.info(this.$strings.MessageReadListenPageNotTimed)
    },
    playFromReaderTime(time, contents) {
      if (this.narrationDisabled || this.narrationLoading) return
      contents.window.getSelection()?.removeAllRanges()
      if (this.narrations.length > 1 && !this.narrationId) {
        this._pendingNarration = { position: wordAtTime(this._alignment.timeline, time) }
        this.$refs.narrationMenu?.showMenu()
        return
      }
      this.startReaderNarration(time, true)
    },
    startReaderNarration(time, autoPlay) {
      this.narrationFollowing = true
      this.stopTts()
      this.clearSearchResult()
      this.$eventBus.$emit('play-item', { libraryItemId: this._alignment.audioItemId, startTime: time / 1000, autoPlay, readListen: true, readerItemId: this.libraryItemId })
    },
    clearReadListenHighlights() {
      const highlights = this._highlightedWindow?.CSS?.highlights
      highlights?.delete('abs-read-listen-sentence')
      highlights?.delete('abs-read-listen-word')
      this._highlightedWindow = null
      this._highlightedEntry = null
      this._highlightedRange = null
      this._highlightedSentence = null
    },
    async followAudio(seconds = this.readListenTime) {
      if (this.narrationDisabled || this.ttsActive || this.searchResultCfi || !this._alignment || !this.rendition?.manager) return
      const alignment = this._alignment
      if (this.readListenAudioId !== this._alignment.audioItemId || this.$store.state.streamLibraryItem?.id !== this.readListenAudioId) {
        this.clearReadListenHighlights()
        return
      }
      const time = seconds * 1000
      if (!Number.isFinite(time)) return
      this._readListenClock = { id: alignment.audioItemId, seconds }
      if (!this.narrationFollowing || this._followingAudio) return
      const entry = wordAtTime(this._alignment.timeline, time)
      if (!entry) {
        this.clearReadListenHighlights()
        return
      }
      const spoken = time <= entry.end
      if (this._highlightedEntry === entry && this._highlightedSpoken === spoken) return
      const { chapter, index } = entry
      const spine = this.book.spine
      const section = (chapter.itemId && spine.get('#' + chapter.itemId)) || spine.get(chapter.href) ||
        spine.spineItems.find((item) => decodeURI(item.href).endsWith('/' + chapter.href))
      if (!section) return
      this._followingAudio = true
      try {
        let view = this._readListenViews.get(section.index)
        if (!view?.contents.document.defaultView?.frameElement?.isConnected) {
          await this.rendition.display(section.index)
          view = this._readListenViews.get(section.index)
        }
        if (!view || this._isDestroyed || this.narrationDisabled || !this.narrationFollowing || this.ttsActive || this._alignment !== alignment || this.searchResultCfi) return
        const words = this.readListenWords(view).get(chapter)
        const word = words?.[index]
        if (!word) return
        const range = makeRange(word)
        const iframe = view.contents.document.defaultView.frameElement
        const frame = this.$refs.frame.getBoundingClientRect()
        const iframeRect = iframe.getBoundingClientRect()
        const rect = range.getClientRects()[0]
        if (rect && (iframeRect.left + rect.right <= frame.left || iframeRect.left + rect.left >= frame.right ||
          iframeRect.top + rect.bottom <= frame.top || iframeRect.top + rect.top >= frame.bottom)) {
          const cfi = view.contents.cfiFromRange(range)
          await this.rendition.display(cfi)
        }
        if (this._isDestroyed || this.narrationDisabled || !this.narrationFollowing || this.ttsActive || this._alignment !== alignment || this.searchResultCfi) return
        const rendered = this._readListenViews.get(section.index)
        const currentWord = rendered && this.readListenWords(rendered).get(chapter)?.[index]
        const win = rendered?.contents.window
        if (!currentWord || !win?.CSS?.highlights || !win.Highlight) return
        if (win !== this._highlightedWindow) this.clearReadListenHighlights()
        const sentence = currentWord.sentence || makeRange(currentWord)
        if (sentence !== this._highlightedSentence) {
          win.CSS.highlights.set('abs-read-listen-sentence', new win.Highlight(sentence))
          this._highlightedSentence = sentence
        }
        if (spoken) {
          const active = new win.Highlight(makeRange(currentWord))
          active.priority = 1
          win.CSS.highlights.set('abs-read-listen-word', active)
        } else {
          win.CSS.highlights.delete('abs-read-listen-word')
        }
        this._highlightedWindow = win
        this._highlightedEntry = entry
        this._highlightedRange = { index: section.index, cfi: rendered.contents.cfiFromRange(makeRange(currentWord)) }
        this._highlightedSpoken = spoken
      } catch (error) {
        if (!this._isDestroyed) console.error('Could not follow audio in EPUB', error)
      } finally {
        this._followingAudio = false
      }
    },
    pauseNarrationFollow() {
      this._chapterEndObserver?.disconnect()
      if (!this.narrationFollowing || !this.readListenAudioId || this.$store.state.streamLibraryItem?.id !== this.readListenAudioId) return
      this.narrationFollowing = false
      this.clearReadListenHighlights()
    },
    resumeNarrationFollow() {
      this.narrationFollowing = true
      this.clearSearchResult()
      const clock = this._readListenClock
      this.followAudio(clock?.id === this.readListenAudioId ? clock.seconds : this.readListenTime)
    },
    updateSettings(settings) {
      const flow = settings.flow === 'scrolled-continuous' ? 'scrolled-continuous' : 'paginated'
      if (this.rendition && this.rendition.settings.flow !== flow) return
      this.ereaderSettings = { ...settings }
      if (!this.rendition) return

      const spread = this.scrollReading ? 'none' : settings.spread || 'auto'
      const spreadChanged = this.rendition.settings.spread !== spread
      const cfi = this.readingLocation?.start?.cfi
      if (spreadChanged) {
        this.rendition.spread(spread)
        if (cfi) this.rendition.display(cfi)
      }
      this.applyTheme()
    },
    prev() {
      this.pauseNarrationFollow()
      this.stopTts()
      if (!this.rendition?.manager) return
      this.clearSearchResult()
      return this.rendition.prev()
    },
    next() {
      this.pauseNarrationFollow()
      this.stopTts()
      if (!this.rendition?.manager) return
      this.clearSearchResult()
      return this.rendition.next()
    },
    goToChapter(href) {
      this.pauseNarrationFollow()
      this.stopTts()
      if (!this.rendition?.manager) return
      this.clearSearchResult()
      return this.rendition.display(href)
    },
    async goToSearchResult(cfi) {
      if (!this.rendition) return
      this.pauseNarrationFollow()
      this.clearSearchResult()
      this.clearReadListenHighlights()
      this.searchResultCfi = cfi
      try {
        // Navigate to the first character. The full range can span a column break.
        await this._initialDisplay
        if (this._isDestroyed || this.searchResultCfi !== cfi) return
        const start = new ePub.CFI(cfi)
        start.collapse(true)
        // Let the continuous manager lay out the section before navigating within it.
        await this.rendition.display(start.spinePos)
        if (this._isDestroyed || this.searchResultCfi !== cfi) return
        await this.rendition.display(start.toString())
        if (this._isDestroyed || this.searchResultCfi !== cfi) return
        this.rendition.annotations.highlight(cfi, {}, null, 'abs-epub-search-result', { fill: 'var(--abs-search-accent)', 'fill-opacity': '0.55', 'mix-blend-mode': 'normal' })
      } catch (error) {
        if (this.searchResultCfi === cfi) this.clearSearchResult()
        console.error('Unable to open EPUB search result', error)
      }
    },
    semanticChapter(result) {
      const chapter = this.flattenChapters(structuredClone(this.chapters)).find(({ href }) => this.book?.spine.get(href.split('#')[0])?.index === result.section)
      return chapter?.title.replace(/\u00ad/gu, '') || result.chapter
    },
    async goToSemanticResult(result) {
      await this.book.ready
      const section = this.book.spine.get(result.section)
      if (!section) return
      const wasLoaded = !!section.document
      let cfi
      try {
        await section.load(this.book.load.bind(this.book))
        const doc = section.document
        if (!doc?.body) {
          await this.goToChapter(section.href)
          return
        }
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        const tokens = []
        const normalize = (value) => {
          if (/&(?:#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/.test(value)) {
            const element = document.createElement('textarea')
            element.innerHTML = value.replace(/</g, '&lt;')
            value = element.value
          }
          return value.replace(/[\u00ad\u200b\ufeff]/gu, '')
        }
        while (walker.nextNode()) {
          const node = walker.currentNode
          if (node.parentElement?.closest('script, style, nav, head, template, svg, math, noscript')) continue
          for (const word of node.textContent.matchAll(/\S+/gu)) {
            const value = normalize(word[0])
            if (value) tokens.push({ value, node, offset: word.index, length: word[0].length })
          }
        }
        // Tolerant match; falls back to the indexed word position, never to the chapter start
        const located = locatePassage(tokens.map(({ value }) => value), result)
        if (located) {
          const first = tokens[located.start]
          const last = tokens[located.end]
          const range = doc.createRange()
          range.setStart(first.node, first.offset)
          range.setEnd(last.node, last.offset + last.length)
          cfi = section.cfiFromRange(range)
        }
      } catch (error) {
        console.error('Could not locate EPUB passage', error)
      } finally {
        if (!wasLoaded) section.unload()
      }
      if (cfi) await this.goToSearchResult(cfi)
      else await this.goToChapter(section.href)
    },
    clearSearchResult() {
      if (!this.searchResultCfi) return
      this.rendition?.annotations.remove(this.searchResultCfi, 'highlight')
      this.searchResultCfi = null
    },
    async searchBook(query) {
      if (!this.book) return []
      await this.book.ready
      await this._chaptersReady
      const chapters = structuredClone(this.chapters)
      const locator = new ePub.CFI()
      const orderedChapters = this.flattenChapters(chapters).sort((a, b) => locator.compare(b.cfi, a.cfi))
      const results = await Promise.all(this.book.spine.spineItems.map(async (item) => {
        const wasLoaded = !!item.document
        try {
          await item.load(this.book.load.bind(this.book))
          const body = item.document?.body
          if (!body) return []
          const bodyCfi = item.cfiFromElement(body)
          return item.find(query).filter(({ cfi }) => locator.compare(cfi, bodyCfi) >= 0)
        } finally {
          if (!wasLoaded) item.unload()
        }
      }))
      const unlisted = []
      for (const result of results.flat()) {
        const chapter = orderedChapters.find((item) => locator.compare(item.cfi, result.cfi) <= 0)
        if (chapter) chapter.searchResults.push(result)
        else unlisted.push(result)
      }
      const withResults = (items) => items.filter((chapter) => {
        chapter.subitems = withResults(chapter.subitems)
        return chapter.searchResults.length || chapter.subitems.length
      })
      const filtered = withResults(chapters)
      if (unlisted.length) {
        filtered.unshift({ id: 'unlisted', title: this.$strings.MessageSearchResultsFor + ' ' + query, href: unlisted[0].cfi, subitems: [], searchResults: unlisted })
      }
      return filtered
    },
keyUp(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey ||
    e.target?.closest?.('input,textarea,select,[contenteditable]')) return
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    const cfi = this.readingLocation?.start?.cfi
    if (!cfi || !this.rendition?.manager) return
    e.preventDefault()
    const direction = e.key === 'PageUp' ? -1 : 1
    if (this.scrollReading) return this.turnScrollChapter(direction)

    this.selectScrollChapter(cfi)
    const starts = this.scrollChapterStarts()
    const current = starts.indexOf(this._scrollChapter)
    const target = current >= 0 && starts[current + direction]
    if (target) return this.goToChapter(target)
    return
  }
  if (this.scrollReading) {
    if (['ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(e.key)) this.pauseNarrationFollow()
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const container = this.rendition?.manager?.container
      if (!container) return
      e.preventDefault()
      const step = Math.max(40, Math.round((this.$refs.frame?.clientHeight || container.clientHeight || 400) * 0.2))
      container.scrollTop += e.key === 'ArrowDown' ? step : -step
      return
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    return this.turnScrollChapter(e.key === 'ArrowLeft' ? -1 : 1)
  }
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  e.preventDefault()
  return this.turnPage(e.key === 'ArrowLeft' ? -1 : 1)
},
    /**
     * @param {object} payload
     * @param {string} payload.ebookLocation - CFI of the current location
     * @param {string} payload.ebookProgress - eBook Progress Percentage
     */
    updateProgress(payload) {
      if (!this.keepProgress) return
      this.$axios.$patch(`/api/me/progress/${this.libraryItemId}`, payload, { progress: false }).catch((error) => {
        console.error('EpubReader.updateProgress failed:', error)
      })
    },
    getAllEbookLocationData() {
      const locations = []
      let totalSize = 0 // Total in bytes

      for (const key in localStorage) {
        if (!localStorage.hasOwnProperty(key) || !key.startsWith('ebookLocations-')) {
          continue
        }

        try {
          const ebookLocations = JSON.parse(localStorage[key])
          if (!ebookLocations.locations) throw new Error('Invalid locations object')

          ebookLocations.key = key
          ebookLocations.size = (localStorage[key].length + key.length) * 2
          locations.push(ebookLocations)
          totalSize += ebookLocations.size
        } catch (error) {
          console.error('Failed to parse ebook locations', key, error)
          localStorage.removeItem(key)
        }
      }

      // Sort by oldest lastAccessed first
      locations.sort((a, b) => a.lastAccessed - b.lastAccessed)

      return {
        locations,
        totalSize
      }
    },
    /** @param {string} locationString */
    checkSaveLocations(locationString) {
      const maxSizeInBytes = 3000000 // Allow epub locations to take up to 3MB of space
      const newLocationsSize = JSON.stringify({ lastAccessed: Date.now(), locations: locationString }).length * 2

      // Too large overall
      if (newLocationsSize > maxSizeInBytes) {
        console.error('Epub locations are too large to store. Size =', newLocationsSize)
        return
      }

      const ebookLocationsData = this.getAllEbookLocationData()

      let availableSpace = maxSizeInBytes - ebookLocationsData.totalSize

      // Remove epub locations until there is room for locations
      while (availableSpace < newLocationsSize && ebookLocationsData.locations.length) {
        const oldestLocation = ebookLocationsData.locations.shift()
        console.log(`Removing cached locations for epub "${oldestLocation.key}" taking up ${oldestLocation.size} bytes`)
        availableSpace += oldestLocation.size
        localStorage.removeItem(oldestLocation.key)
      }

      console.log(`Cacheing epub locations with key "${this.localStorageLocationsKey}" taking up ${newLocationsSize} bytes`)
      this.saveLocations(locationString)
    },
    /** @param {string} locationString */
    saveLocations(locationString) {
      localStorage.setItem(
        this.localStorageLocationsKey,
        JSON.stringify({
          lastAccessed: Date.now(),
          locations: locationString
        })
      )
    },
    loadLocations() {
      const locationsObjString = localStorage.getItem(this.localStorageLocationsKey)
      if (!locationsObjString) return null

      const locationsObject = JSON.parse(locationsObjString)

      // Remove invalid location objects
      if (!locationsObject.locations) {
        console.error('Invalid epub locations stored', this.localStorageLocationsKey)
        localStorage.removeItem(this.localStorageLocationsKey)
        return null
      }

      // Update lastAccessed
      this.saveLocations(locationsObject.locations)

      return locationsObject.locations
    },
    /** @param {string} location - CFI of the new location */
    relocated(location) {
      this.readingLocation = location
      this.limitChapterScroll()
      if (this.savedEbookLocation === location.start.cfi) {
        return
      }

      if (location.end.percentage) {
        this.updateProgress({
          ebookLocation: location.start.cfi,
          ebookProgress: location.end.percentage
        })
      } else {
        this.updateProgress({
          ebookLocation: location.start.cfi
        })
      }
    },
    initEpub() {
      /** @type {EpubReader} */
      const reader = this

      // Use axios to make request because we have token refresh logic in interceptor
      const customRequest = async (url) => {
        try {
          return this.$axios.$get(url, {
            responseType: 'arraybuffer'
          })
        } catch (error) {
          console.error('EpubReader.initEpub customRequest failed:', error)
          throw error
        }
      }

      /** @type {ePub.Book} */
      reader.book = new ePub(reader.ebookUrl, {
        openAs: 'epub',
        requestMethod: customRequest
      })

      /** @type {ePub.Rendition} */
      class ChapterViewManager extends ContinuousViewManager {
        display(section, target) {
          if (reader.scrollReading && !reader._turningScrollChapter) {
            reader._chapterEndObserver?.disconnect()
            const toc = reader.flattenChapters(structuredClone(reader.chapters))
            const cfi = ePub.CFI.prototype.isCfiString(target) ? target :
              toc.find(({ href }) => href === target)?.cfi || 'epubcfi(' + section.cfiBase + '!/4)'
            const previous = reader._scrollChapter
            reader.selectScrollChapter(cfi)
            if (previous !== reader._scrollChapter) this.clear()
          } else if (reader.scrollReading) {
            this.clear()
          }
          return super.display(section, target)
        }

        check(...offsets) {
          if (!reader.scrollReading || !this.views.length) return super.check(...offsets)
          const [firstIndex, lastIndex] = reader.scrollChapterSections()
          const first = this.views.first().section
          const last = this.views.last().section
          const previous = first.prev
          const next = last.next
          // epub.js checks adjacent sections synchronously before queuing their views.
          first.prev = () => {
            const section = previous.call(first)
            return section?.index >= firstIndex ? section : null
          }
          last.next = () => {
            const section = next.call(last)
            return section?.index <= lastIndex ? section : null
          }
          try {
            return super.check(...offsets)
          } finally {
            first.prev = previous
            last.next = next
          }
        }
      }
      reader.rendition = reader.book.renderTo('viewer', {
        width: this.$refs.frame.clientWidth,
        height: this.$refs.frame.clientHeight,
        allowScriptedContent: this.allowScriptedContent,
        spread: this.scrollReading ? 'none' : this.ereaderSettings.spread || 'auto',
        snap: false,
        manager: ChapterViewManager,
        flow: this.scrollReading ? 'scrolled-continuous' : 'paginated'
      })

      reader.rendition.hooks.content.register((contents) => {
        contents.addStylesheetRules({
          'html, body': { 'touch-action': 'pan-y pinch-zoom' },
          'html[data-abs-paged], html[data-abs-paged] body': { 'touch-action': 'pinch-zoom!important' },
          // Let the reader set the type while retaining a heading hierarchy.
          'html body, html body :where(:not(svg, svg *, math, math *))': {
            'font-size': 'inherit!important'
          },
          'html[data-abs-reader-font] body, html[data-abs-reader-font] body :where(:not(svg, svg *, math, math *))': {
            'font-family': 'var(--abs-reader-font, serif)!important'
          },
          'html body h1': { 'font-size': '2rem!important' },
          'html body h2': { 'font-size': '1.5rem!important' },
          'html body h3': { 'font-size': '1.25rem!important' },
          'html body h4': { 'font-size': '1.125rem!important' },
          'html body :is(sub, sup)': { 'font-size': '0.75em!important' }
        }, 'abs-reader-typography')
        for (const img of contents.document.querySelectorAll('img')) {
          img.style.setProperty('object-fit', 'contain', 'important')
          this.markDarkSvgImage(img)
        }
        for (const svg of contents.document.querySelectorAll('svg')) this.markDarkInlineSvg(svg)
        for (const image of contents.document.querySelectorAll('svg image')) {
          for (const element of [image, image.closest('svg')]) {
            if (element.getAttribute('preserveAspectRatio')?.trim() === 'none') {
              element.setAttribute('preserveAspectRatio', 'xMidYMid meet')
            }
          }
        }
      })
      reader.rendition.on('rendered', (section, view) => this.readListenContents(view.contents, section))
      reader.rendition.on('removed', (section, view) => {
        const entry = this._readListenViews.get(section.index)
        if (entry?.contents === view.contents) {
          this._readListenViews.delete(section.index)
        }
      })

      // load saved progress
      this._initialDisplay = reader.rendition.display(this.initialLocation || this.savedEbookLocation || reader.book.locations.start)
      this._initialDisplay.then(() => {
        if (reader.rendition.location) this.readingLocation = reader.rendition.location
        this.followAudio()
      })

      reader.rendition.on('rendered', () => {
        this.applyTheme()
      })

      reader.book.ready
        .then(() => {
          // set up event listeners
          reader.rendition.on('relocated', reader.relocated)
          reader.rendition.on('keydown', reader.keyUp)

          // load ebook cfi locations
          const savedLocations = this.loadLocations()
          if (savedLocations) {
            reader.book.locations.load(savedLocations)
            this.locationsReady = true
          } else {
            reader.book.locations.generate().then(() => {
              this.locationsReady = true
              this.checkSaveLocations(reader.book.locations.save())
            })
          }
          this._chaptersReady = this.getChapters().catch((error) => {
            console.error('Unable to load EPUB table of contents', error)
          })
        })
        .catch((error) => {
          console.error('EpubReader.initEpub failed:', error)
        })
    },
    getChapters() {
      // Load the list of chapters in the book. See https://github.com/futurepress/epub.js/issues/759
      const toc = this.book?.navigation?.toc || []

      const tocTree = []

      const resolveURL = (url, relativeTo) => {
        // see https://github.com/futurepress/epub.js/issues/1084
        // HACK-ish: abuse the URL API a little to resolve the path
        // the base needs to be a valid URL, or it will throw a TypeError,
        // so we just set a random base URI and remove it later
        const base = 'https://example.invalid/'
        return new URL(url, base + relativeTo).href.replace(base, '')
      }

      const basePath = this.book.packaging.navPath || this.book.packaging.ncxPath

      const createTree = async (toc, parent) => {
        const promises = toc.map(async (tocItem, i) => {
          const href = resolveURL(tocItem.href, basePath)
          const id = href.split('#')[1]
          const item = this.book.spine.get(href)
          await item.load(this.book.load.bind(this.book))
          const el = id ? item.document.getElementById(id) : item.document.body

          const cfi = item.cfiFromElement(el)

          parent[i] = {
            title: tocItem.label.trim(),
            subitems: [],
            href,
            cfi,
            start: this.book.locations.percentageFromCfi(cfi),
            end: null, // set by flattenChapters()
            id: null, // set by flattenChapters()
            searchResults: []
          }

          if (tocItem.subitems) {
            await createTree(tocItem.subitems, parent[i].subitems)
          }
        })
        await Promise.all(promises)
      }
      return createTree(toc, tocTree).then(() => {
        this.chapters = tocTree
      })
    },
    flattenChapters(chapters) {
      // Convert the nested epub chapters into something that looks like audiobook chapters for player-ui
      const unwrap = (chapters) => {
        return chapters.reduce((acc, chapter) => {
          return chapter.subitems ? [...acc, chapter, ...unwrap(chapter.subitems)] : [...acc, chapter]
        }, [])
      }
      let flattenedChapters = unwrap(chapters)

      flattenedChapters = flattenedChapters.sort((a, b) => a.start - b.start)
      for (let i = 0; i < flattenedChapters.length; i++) {
        flattenedChapters[i].id = i
        if (i < flattenedChapters.length - 1) {
          flattenedChapters[i].end = flattenedChapters[i + 1].start
        } else {
          flattenedChapters[i].end = 1
        }
      }
      return flattenedChapters
    },
    resize() {
      if (!this.rendition?.manager?.stage || !this.$refs.frame) return
      const { clientWidth, clientHeight } = this.$refs.frame
      if (clientWidth && clientHeight) this.rendition?.resize(clientWidth, clientHeight)
    },
    applyBionicReading(contents) {
      const { document: doc, window: win } = contents
      const highlights = win.CSS?.highlights
      if (!highlights || !win.Highlight) return
      const name = 'abs-bionic-reading'
      if (!this.ereaderSettings.bionicReading) {
        highlights.delete(name)
        return
      }
      if (highlights.has(name)) return

      const supported = new Set(['es', 'fr', 'en', 'ru', 'it'])
      const languageCode = (value) => value?.trim().toLowerCase().split(/[-_]/u)[0]
      const bookLanguage = languageCode(this.book?.packaging?.metadata?.language)
      const documentLanguage = languageCode(doc.documentElement.lang || doc.documentElement.getAttribute('xml:lang'))
      const defaultLanguage = documentLanguage || bookLanguage || detectAll(doc.body.textContent.trim().slice(0, 1000))[0]?.lang
      const highlight = new win.Highlight()
      const walker = doc.createTreeWalker(doc.body, 4)
      while (walker.nextNode()) {
        const node = walker.currentNode
        const parent = node.parentElement
        if (!parent || parent.closest('script,style,svg,math,code,pre,rt,[hidden],[aria-hidden="true"]')) continue
        const localized = parent.closest('[lang],[xml\\:lang]')
        const language = languageCode(localized?.getAttribute('lang') || localized?.getAttribute('xml:lang')) || defaultLanguage
        if (!supported.has(language)) continue
        for (const match of node.data.matchAll(/(?:\p{L}\p{M}*)+/gu)) {
          const letters = match[0].match(/\p{L}\p{M}*/gu)
          const prefix = letters.slice(0, Math.ceil(letters.length / 2)).join('')
          const range = doc.createRange()
          range.setStart(node, match.index)
          range.setEnd(node, match.index + prefix.length)
          highlight.add(range)
        }
      }
      highlights.set(name, highlight)
      contents.addStylesheetRules({
        '::highlight(abs-bionic-reading)': {
          color: 'var(--abs-bionic-color, currentColor)',
          'text-shadow': '0.025em 0 currentColor, -0.025em 0 currentColor'
        }
      }, 'abs-bionic-reading')
    },
    applyTheme() {
      if (!this.rendition) return
      this.rendition.getContents().forEach((c) => {
        const root = c.document.documentElement
        const color = this.ereaderSettings.bionicReadingColor
        if (/^#[0-9a-f]{6}$/i.test(color)) root.style.setProperty('--abs-bionic-color', color)
        else root.style.removeProperty('--abs-bionic-color')
        const { font, fontScale } = this.ereaderSettings
        root.style.setProperty('font-size', `${fontScale || defaultEpubTypography.fontScale}%`, 'important')
        root.toggleAttribute('data-abs-reader-font', font !== 'publisher')
        root.style.setProperty('--abs-reader-font', Object.hasOwn(epubFontFamilies, font) ? epubFontFamilies[font] : epubFontFamilies.serif)
        root.toggleAttribute('data-abs-paged', !this.scrollReading)
        root.toggleAttribute('data-abs-invert-svg', this.ereaderSettings.invertMonochromeSvg === true)
        c.addStylesheetRules(this.themeRules)
        this.applyBionicReading(c)
      })
    }
  },
  mounted() {
    this.$eventBus.$on('read-listen-clock', this.followAudio)
    this._readListenViews = new Map()
    this.loadLastNarration()
    this.loadReadListen()
    this.loadCoverHighlightColors()
    this.initEpub()
    this._frameObserver = new ResizeObserver(this.resize)
    this._frameObserver.observe(this.$refs.frame)
  },
  beforeDestroy() {
    this._chapterEndObserver?.disconnect()
    this.$eventBus.$off('read-listen-clock', this.followAudio)
    this.clearReadListenHighlights()
    this.clearSearchResult()
    this._readListenViews.clear()
    this._frameObserver.disconnect()
    this.book?.destroy()
  }
}
</script>

<style scoped>
.epub-paginated-frame {
  touch-action: pinch-zoom;
}

.epub-scroll-frame ::v-deep .epub-container {
  overscroll-behavior-y: none;
}

.epub-page-margin {
  display: none;
}

@media (any-pointer: coarse) {
  .epub-page-margin {
    display: block;
    touch-action: manipulation;
  }
}
</style>
