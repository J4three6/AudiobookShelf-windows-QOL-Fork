<template>
  <div class="absolute bottom-2 right-2 z-10" @pointerenter="showIcon" @pointerleave="scheduleHide">
    <div v-if="open" :id="menuId" class="absolute bottom-full right-0 mb-1 max-h-[min(55dvh,24rem)] w-64 max-w-[85vw] overflow-y-auto rounded border border-white/20 bg-primary p-2 text-white shadow-lg" @keydown.esc.stop.prevent="dismiss(true)">
      <p class="px-2 pb-1 font-semibold">{{ $strings.LabelReadListenChooseNarrator }}</p>
      <button v-if="lastOption" type="button" class="mb-2 block w-full rounded bg-white/10 px-2 py-2 text-left hover:bg-white/20 focus:bg-white/20" :disabled="lastOption.type === 'tts' ? !ready : loading" @click="choose(lastOption.type, lastOption.id)">
        <span class="block text-xs text-gray-300">{{ $strings.LabelLastNarration }}</span>
        <span class="block">{{ lastOption.label }}</span>
      </button>
      <button v-if="canNarrateHere" type="button" class="mb-2 block w-full rounded px-2 py-2 text-left hover:bg-white/10 focus:bg-white/10" :disabled="loading || !ready" @click="narrateHere">
        {{ $strings.ButtonEpubNarrateHere }}
      </button>
      <template v-if="narrations.length">
        <p class="px-2 pb-1 text-xs text-gray-400">{{ $strings.LabelNarrationAudiobook }}</p>
        <button v-for="narration in narrations" :key="narration.audioItemId" type="button" class="block w-full rounded px-2 py-2 text-left hover:bg-white/10 focus:bg-white/10" :disabled="loading" @click="choose('audiobook', narration.audioItemId)">
          {{ narration.narrationLabel }}
        </button>
      </template>
      <template v-if="ttsAvailable">
        <p class="px-2 pt-2 pb-1 text-xs text-gray-400">{{ $strings.LabelNarrationTts }}</p>
        <button v-for="voice in options" :key="voice.id" type="button" class="block w-full rounded px-2 py-2 text-left hover:bg-white/10 focus:bg-white/10" :disabled="!ready" @click="choose('tts', voice.id)">
          {{ voice.label }}
        </button>
      </template>
    </div>
    <button v-if="ttsAvailable || narrations.length" ref="trigger" type="button" class="inline-flex h-12 w-12 items-center justify-center rounded-full bg-primary text-white transition-opacity focus-visible:opacity-100" :class="{ 'opacity-0': !visible && !open }" :aria-label="$strings.LabelReadListenChooseNarrator" :aria-expanded="String(open)" :aria-controls="open ? menuId : null" @focus="showIcon" @blur="scheduleHide" @click.stop="activate" @keydown.esc.stop.prevent="dismiss(true)">
      <span class="material-symbols text-2xl" aria-hidden="true">record_voice_over</span>
    </button>
  </div>
</template>

<script>
export default {
  props: {
    narrations: { type: Array, default: () => [] },
    voices: { type: Array, default: () => [] },
    lastChoice: { type: Object, default: null },
    ttsAvailable: Boolean,
    canNarrateHere: Boolean,
    ready: Boolean,
    loading: Boolean
  },
  data() {
    return { visible: true, open: false }
  },
  computed: {
    menuId() {
      return 'epub-narration-options'
    },
    lastOption() {
      const choice = this.lastChoice
      if (!choice) return null
      const { type, id } = choice
      const label = type === 'audiobook'
        ? this.narrations.find(({ audioItemId }) => audioItemId === id)?.narrationLabel
        : this.ttsAvailable && this.options.find((option) => option.id === id)?.label
      return label ? { type, id, label } : null
    },
    options() {
      return [
        { id: 'auto', label: this.$strings.LabelNarrationAuto },
        { id: 'classic-m3', label: this.$strings.LabelNarrationClassicMale },
        { id: 'classic-f3', label: this.$strings.LabelNarrationClassicFemale },
        ...this.voices.map(({ voiceURI, name, lang }) => ({ id: voiceURI, label: name + ' · ' + lang }))
      ]
    }
  },
  methods: {
    showIcon() {
      this.visible = true
      this.scheduleHide()
    },
    scheduleHide() {
      clearTimeout(this._hideTimer)
      this._hideTimer = setTimeout(() => { this.visible = false }, 3000)
    },
    activate(event) {
      if (!this.visible && !this.open && event.detail !== 0) {
        this.showIcon()
        return
      }
      if (this.open) this.dismiss()
      else this.showMenu()
    },
    showMenu() {
      this.$emit('opening')
      this.open = true
      this.showIcon()
      this.$nextTick(() => this.$el.querySelector('button:not([disabled])')?.focus())
    },
    close(restoreFocus = false) {
      this.open = false
      if (restoreFocus) this.$refs.trigger?.focus()
      this.scheduleHide()
    },
    dismiss(restoreFocus = false) {
      this.close(restoreFocus)
      this.$emit('dismiss')
    },
    narrateHere() {
      this.close(true)
      this.$emit('narrate-here')
    },
    choose(type, id) {
      this.close(true)
      this.$emit(type, id)
    }
  },
  mounted() {
    this.scheduleHide()
  },
  beforeDestroy() {
    clearTimeout(this._hideTimer)
  }
}
</script>
