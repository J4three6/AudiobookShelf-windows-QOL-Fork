<template>
  <div id="epub-reader" :style="{ '--abs-search-accent': searchAccent }" class="flex h-full w-full flex-col pt-16">
    <div class="flex min-h-0 flex-1 items-center justify-center">
      <button type="button" aria-label="Previous page" class="w-24 shrink-0 h-full hidden sm:flex items-center overflow-x-hidden justify-center opacity-50 hover:opacity-100">
        <span v-if="hasPrev" class="material-symbols text-6xl" @mousedown.prevent @click="prev">chevron_left</span>
      </button>
      <div id="frame" ref="frame" class="h-full min-w-0 w-full sm:h-4/5">
        <div id="viewer"></div>
      </div>
      <button type="button" aria-label="Next page" class="w-24 shrink-0 h-full hidden sm:flex items-center justify-center overflow-x-hidden opacity-50 hover:opacity-100">
        <span v-if="hasNext" class="material-symbols text-6xl" @mousedown.prevent @click="next">chevron_right</span>
      </button>
    </div>
    <div class="flex shrink-0 items-center justify-between gap-1 px-2 pb-1 sm:justify-end sm:px-4" :class="{ 'sm:hidden': narrations.length <= 1 }">
      <button type="button" aria-label="Previous page" :disabled="!hasPrev" class="flex h-11 w-9 shrink-0 items-center justify-center disabled:opacity-30 sm:hidden" @click="prev">
        <span class="material-symbols text-3xl">chevron_left</span>
      </button>
      <button v-if="hasReadListenAlignment" type="button" class="min-h-11 shrink-0 rounded bg-white/10 px-2 text-sm sm:hidden" :disabled="narrationLoading" @click="playFromCurrentPage">
        {{ searchResultCfi ? $strings.LabelReadListenPlayHere : $strings.LabelReadListenPlayPage }}
      </button>
      <label v-if="narrations.length > 1" class="min-w-0 text-xs sm:flex sm:items-center sm:gap-1">
        <span>{{ $strings.LabelReadListenNarrator }}</span>
        <select ref="narrationSelect" :value="narrationId" :disabled="narrationLoading" class="block w-full max-w-56 truncate rounded bg-bg px-1 py-1 text-white sm:w-auto" @change="selectNarration($event.target.value)">
          <option value="" disabled>{{ $strings.LabelReadListenChooseNarrator }}</option>
          <option v-for="option in narrations" :key="option.audioItemId" :value="option.audioItemId">{{ option.narrationLabel }}</option>
        </select>
      </label>
      <button type="button" aria-label="Next page" :disabled="!hasNext" class="flex h-11 w-9 shrink-0 items-center justify-center disabled:opacity-30 sm:hidden" @click="next">
        <span class="material-symbols text-3xl">chevron_right</span>
      </button>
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
import { defaultEpubTypography, defaultReadListenColors } from '@/plugins/constants'
import { colorsFromCover, contrastTextColor, groupsInDocument, indexAlignment, makeRange, timeForWord, wordAtTime } from '@/players/ReadListen'

/**
 * @typedef {object} EpubReader
 * @property {ePub.Book} book
 * @property {ePub.Rendition} rendition
 */
export default {
  props: {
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
      narrationLoading: false,
      searchResultCfi: null,
      /** @type {ePub.Book} */
      book: null,
      /** @type {ePub.Rendition} */
      rendition: null,
      chapters: [],
      readingLocation: null,
      locationsReady: false,
      ereaderSettings: {
        theme: 'dark',
        invertMonochromeSvg: false,
        showChapterProgress: true,
        font: 'serif',
        ...defaultEpubTypography,
        spread: 'auto',
        textStroke: 0
      }
    }
  },
  watch: {
    readListenTime: 'followAudio',
    readListenCoverSrc: 'loadCoverHighlightColors',
    readListenAudioId() {
      this.followAudio()
    },
    readListenColors() {
      this.rendition?.getContents().forEach(this.applyReadListenColors)
    }
  },
  computed: {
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
      return !this.rendition?.location?.atStart
    },
    hasNext() {
      return !this.rendition?.location?.atEnd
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
      const isDark = theme === 'dark'
      const isSepia = theme === 'sepia'

      const fontColor = isDark
        ? '#fff'
        : isSepia
        ? '#5b4636'
        : '#000'

      const backgroundColor = isDark
        ? 'rgb(35 35 35)'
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
    async loadReadListen() {
      try {
        const result = await this.$axios.$get(this.readListenUrl() + '&narrations=1', { progress: false })
        if (this._isDestroyed) return
        // During an update the previous server can still return a single link.
        if (result.chapters) {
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
    async selectNarration(id) {
      if (!id || this.narrationLoading || !this._alignment) return
      const active = this.$store.state.streamLibraryItem?.id === this._alignment.audioItemId && this.readListenAudioId === this._alignment.audioItemId
      const pending = this._pendingNarration
      this._pendingNarration = null
      const previous = this.narrationId
      this.narrationLoading = true
      try {
        const link = id === this._alignment.audioItemId ? null : await this.fetchNarration(id)
        if (this._isDestroyed) return
        const position = pending?.position || (active && wordAtTime(this._alignment.timeline, this.readListenTime * 1000))
        const autoPlay = !!pending || this.$store.state.streamIsPlaying
        const next = link ? indexAlignment(link.chapters) : this._alignment
        const chapter = position && next.chapters.find((entry) =>
          entry.href === position.chapter.href && entry.fragment === position.chapter.fragment && entry.wordCount === position.chapter.wordCount)
        const time = chapter && timeForWord(chapter, position.index)
        if ((active || pending) && !Number.isFinite(time)) {
          this.$toast.info(this.$strings.MessageReadListenResultNotTimed)
          this.$refs.narrationSelect.value = previous
          return
        }
        this.narrationId = id
        localStorage.setItem(this.narrationStorageKey(), id)
        if (link) this.applyNarration(link)
        if (Number.isFinite(time)) this.startReaderNarration(time, autoPlay)
      } catch {
        if (!this._isDestroyed) {
          this.$refs.narrationSelect.value = previous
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
        'html[data-abs-synced-epub], html[data-abs-synced-epub] body': { 'touch-action': 'none!important' },
        '::highlight(abs-read-listen-sentence)': { 'background-color': 'var(--abs-read-listen-sentence-color)' },
        '::highlight(abs-read-listen-word)': { 'background-color': 'var(--abs-read-listen-word-color)', color: 'var(--abs-read-listen-word-text)' }
      })
      this.listenForWordTaps(contents, section)
      this._readListenViews.set(section.index, { contents, section })
    },
    listenForWordTaps(contents, section) {
      const doc = contents.document
      let press = null
      let lastTap = null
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
      doc.addEventListener('touchstart', (event) => {
        lastTouch = event.timeStamp
        cancelMouseClick()
        press = null
        if (event.touches.length !== 1) {
          lastTap = null
          return
        }
        const touch = event.touches[0]
        const { clientX, clientY, identifier } = touch
        if (!this._alignment || event.target.closest?.('a,button,img,svg')) {
          lastTap = null
          return
        }
        // Safari's native double-tap zoom can consume the second touch.
        if (event.cancelable) event.preventDefault()
        press = { identifier, x: clientX, y: clientY, target: event.target, startedAt: event.timeStamp }
      }, { passive: false })
      const cancel = () => {
        press = null
        lastTap = null
      }
      doc.addEventListener('touchmove', (event) => {
        const touch = event.touches[0]
        if (press && (!touch || Math.hypot(touch.clientX - press.x, touch.clientY - press.y) > 10)) cancel()
      }, { passive: true })
      doc.addEventListener('touchcancel', cancel)
      doc.addEventListener('touchend', (event) => {
        lastTouch = event.timeStamp
        const tap = press
        press = null
        const touch = Array.from(event.changedTouches).find((item) => item.identifier === tap?.identifier)
        if (!touch || event.timeStamp - tap.startedAt > 300 || Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > 10) {
          lastTap = null
          return
        }
        if (event.cancelable) event.preventDefault()
        const doubleTap = lastTap && event.timeStamp - lastTap.endedAt <= 450 && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) <= 26
        lastTap = doubleTap ? null : { x: tap.x, y: tap.y, endedAt: event.timeStamp }
        if (doubleTap && !this._isDestroyed && this._readListenViews.get(section.index)?.contents === contents) {
          const time = this.readListenTimeAtPoint({ target: tap.target, clientX: tap.x, clientY: tap.y }, contents, section, true)
          if (Number.isFinite(time)) this.playFromReaderTime(time, contents)
        }
      }, { passive: false })
    },
    readListenWords(view) {
      if (view.alignment !== this._alignment) {
        view.groups = groupsInDocument(view.contents, view.section, this._alignment.chapters)
        view.alignment = this._alignment
      }
      return view.groups
    },
    playFromWord(event, contents, section) {
      const time = this.readListenTimeAtPoint(event, contents, section)
      if (!Number.isFinite(time)) return
      event.preventDefault()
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
    playFromSearchResult() {
      const section = new ePub.CFI(this.searchResultCfi).spinePos
      const view = this._readListenViews.get(section)
      const match = view?.contents.range(this.searchResultCfi)
      if (match) {
        for (const [chapter, words] of this.readListenWords(view)) {
          const index = words.findIndex((word, wordIndex) => {
            if (!Number.isFinite(timeForWord(chapter, wordIndex))) return false
            if (word.node === match.endContainer && word.start === match.endOffset) return false
            if (match.isPointInRange(word.node, word.start)) return true
            const range = makeRange(word)
            if (range.endContainer === match.startContainer && range.endOffset === match.startOffset) return false
            return range.isPointInRange(match.startContainer, match.startOffset)
          })
          if (index >= 0) {
            this.playFromReaderTime(timeForWord(chapter, index), view.contents)
            return
          }
        }
      }
      this.$toast.info(this.$strings.MessageReadListenResultNotTimed)
    },
    playFromCurrentPage() {
      if (this.searchResultCfi) return this.playFromSearchResult()
      const manager = this.rendition?.manager
      if (!manager?.container || !this._alignment) return
      const viewport = manager.container.getBoundingClientRect()
      const views = manager.visible().slice().sort((a, b) => a.index - b.index)
      for (const rendered of views) {
        const view = this._readListenViews.get(rendered.index)
        const iframe = view?.contents.window.frameElement
        if (!iframe?.isConnected) continue
        const frame = iframe.getBoundingClientRect()
        for (const [chapter, words] of this.readListenWords(view)) {
          const index = words.findIndex((word, wordIndex) => {
            if (!Number.isFinite(timeForWord(chapter, wordIndex))) return false
            return Array.from(makeRange(word).getClientRects()).some((rect) => {
              const x = frame.left + rect.left + rect.width / 2
              const y = frame.top + rect.top + rect.height / 2
              return rect.width > 0 && rect.height > 0 && x >= viewport.left && x < viewport.right && y >= viewport.top && y < viewport.bottom
            })
          })
          if (index >= 0) {
            this.playFromReaderTime(timeForWord(chapter, index), view.contents)
            return
          }
        }
      }
      this.$toast.info(this.$strings.MessageReadListenPageNotTimed)
    },
    playFromReaderTime(time, contents) {
      if (this.narrationLoading) return
      contents.window.getSelection()?.removeAllRanges()
      if (this.narrations.length > 1 && !this.narrationId) {
        this._pendingNarration = { position: wordAtTime(this._alignment.timeline, time) }
        const select = this.$refs.narrationSelect
        select?.focus()
        try { select?.showPicker?.() } catch {}
        return
      }
      this.startReaderNarration(time, true)
    },
    startReaderNarration(time, autoPlay) {
      this.clearSearchResult()
      this.$eventBus.$emit('play-item', { libraryItemId: this._alignment.audioItemId, startTime: time / 1000, autoPlay, readListen: true, readerItemId: this.libraryItemId })
    },
    clearReadListenHighlights() {
      const highlights = this._highlightedWindow?.CSS?.highlights
      highlights?.delete('abs-read-listen-sentence')
      highlights?.delete('abs-read-listen-word')
      this._highlightedWindow = null
      this._highlightedEntry = null
      this._highlightedSentence = null
    },
    async followAudio(seconds = this.readListenTime) {
      if (this.searchResultCfi || !this._alignment || !this.rendition?.manager || this._followingAudio) return
      if (this.readListenAudioId !== this._alignment.audioItemId || this.$store.state.streamLibraryItem?.id !== this.readListenAudioId) {
        this.clearReadListenHighlights()
        return
      }
      const time = seconds * 1000
      if (!Number.isFinite(time)) return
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
        if (!view || this._isDestroyed || this.searchResultCfi) return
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
        if (this._isDestroyed || this.searchResultCfi) return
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
        this._highlightedSpoken = spoken
      } catch (error) {
        if (!this._isDestroyed) console.error('Could not follow audio in EPUB', error)
      } finally {
        this._followingAudio = false
      }
    },
    updateSettings(settings) {
      this.ereaderSettings = settings

      if (!this.rendition) return

      this.applyTheme()

      this.rendition.spread(settings.spread || 'auto')
    },
    prev() {
      if (!this.rendition?.manager) return
      this.clearSearchResult()
      return this.rendition.prev()
    },
    next() {
      if (!this.rendition?.manager) return
      this.clearSearchResult()
      return this.rendition.next()
    },
    goToChapter(href) {
      if (!this.rendition?.manager) return
      this.clearSearchResult()
      return this.rendition.display(href)
    },
    async goToSearchResult(cfi) {
      if (!this.rendition) return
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
      const rtl = this.book.package.metadata.direction === 'rtl'
      if ((e.keyCode || e.which) == 37) {
        return rtl ? this.next() : this.prev()
      } else if ((e.keyCode || e.which) == 39) {
        return rtl ? this.prev() : this.next()
      }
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
      reader.rendition = reader.book.renderTo('viewer', {
        width: this.$refs.frame.clientWidth,
        height: this.$refs.frame.clientHeight,
        allowScriptedContent: this.allowScriptedContent,
        spread: 'auto',
        snap: false,
        manager: 'continuous',
        flow: 'paginated'
      })

      reader.rendition.hooks.content.register((contents) => {
        contents.addStylesheetRules({
          'html, body': { 'touch-action': 'pan-y pinch-zoom' },
          // Let the reader set the type while retaining a heading hierarchy.
          'html body, html body :where(:not(svg, svg *, math, math *))': {
            'font-family': 'var(--abs-reader-font, serif)!important',
            'font-size': 'inherit!important'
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
      this._initialDisplay = reader.rendition.display(this.savedEbookLocation || reader.book.locations.start)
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

          reader.rendition.on('touchstart', (event) => {
            this.$emit('touchstart', event)
          })
          reader.rendition.on('touchend', (event) => {
            this.$emit('touchend', event)
          })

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
    applyTheme() {
      if (!this.rendition) return
      this.rendition.getContents().forEach((c) => {
        const root = c.document.documentElement
        const { font, fontScale } = this.ereaderSettings
        root.style.setProperty('font-size', `${fontScale || defaultEpubTypography.fontScale}%`, 'important')
        root.style.setProperty('--abs-reader-font', font === 'sans-serif' ? 'sans-serif' : 'serif')
        root.toggleAttribute('data-abs-invert-svg', this.ereaderSettings.invertMonochromeSvg === true)
        c.addStylesheetRules(this.themeRules)
      })
    }
  },
  mounted() {
    this.$eventBus.$on('read-listen-clock', this.followAudio)
    this._readListenViews = new Map()
    this.loadReadListen()
    this.loadCoverHighlightColors()
    this.initEpub()
    this._frameObserver = new ResizeObserver(this.resize)
    this._frameObserver.observe(this.$refs.frame)
  },
  beforeDestroy() {
    this.$eventBus.$off('read-listen-clock', this.followAudio)
    this.clearReadListenHighlights()
    this.clearSearchResult()
    this._readListenViews.clear()
    this._frameObserver.disconnect()
    this.book?.destroy()
  }
}
</script>
