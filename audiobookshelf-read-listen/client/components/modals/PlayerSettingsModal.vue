<template>
  <modals-modal v-model="show" name="player-settings" :width="500" :height="'unset'">
    <div ref="container" class="w-full rounded-lg bg-bg box-shadow-md overflow-y-auto overflow-x-hidden p-4" style="max-height: 80vh; min-height: 40vh">
      <h3 class="text-xl font-semibold mb-8">{{ $strings.HeaderPlayerSettings }}</h3>
      <div class="flex items-center mb-4">
        <ui-toggle-switch v-model="useChapterTrack" @input="setUseChapterTrack" />
        <div class="pl-4">
          <span>{{ $strings.LabelUseChapterTrack }}</span>
        </div>
      </div>
      <div class="flex items-center mb-4">
        <ui-select-input v-model="jumpForwardAmount" :label="$strings.LabelJumpForwardAmount" menuMaxHeight="250px" :items="jumpValues" @input="setJumpForwardAmount" />
      </div>
      <div class="flex items-center mb-4">
        <ui-select-input v-model="jumpBackwardAmount" :label="$strings.LabelJumpBackwardAmount" menuMaxHeight="250px" :items="jumpValues" @input="setJumpBackwardAmount" />
      </div>
      <div class="flex items-center mb-4">
        <ui-select-input v-model="playbackRateIncrementDecrement" :label="$strings.LabelPlaybackRateIncrementDecrement" menuMaxHeight="250px" :items="playbackRateIncrementDecrementValues" @input="setPlaybackRateIncrementDecrementAmount" />
      </div>
      <div v-if="showAutomaticColors" class="flex min-h-10 items-center justify-between gap-4">
        <span id="player-automatic-color-label">{{ $strings.LabelReadListenColorFromCover }}</span>
        <ui-toggle-switch :value="colorFromCover" labeled-by="player-automatic-color-label" @input="setColorFromCover" />
      </div>
      <fieldset v-if="readListenAvailable" class="mt-6 border-t border-white/20 pt-3">
        <legend class="pr-2 font-semibold">{{ $strings.LabelReadListen }}</legend>
        <label class="flex min-h-10 cursor-pointer items-center justify-between gap-4">
          <span>{{ $strings.LabelReadListenSentenceColor }}</span>
          <input type="color" class="h-8 w-12 cursor-pointer" :value="sentenceColor" :disabled="colorFromCover" @input="setHighlightColor('readListenSentenceColor', $event.target.value)" />
        </label>
        <label class="flex min-h-10 cursor-pointer items-center justify-between gap-4">
          <span>{{ $strings.LabelReadListenWordColor }}</span>
          <input type="color" class="h-8 w-12 cursor-pointer" :value="wordColor" :disabled="colorFromCover" @input="setHighlightColor('readListenWordColor', $event.target.value)" />
        </label>
      </fieldset>
    </div>
  </modals-modal>
</template>

<script>
import { defaultReadListenColors } from '@/plugins/constants'

export default {
  props: {
    value: Boolean,
    readListenAvailable: Boolean,
    showAutomaticColors: Boolean
  },
  data() {
    return {
      useChapterTrack: false,
      jumpValues: [
        { text: this.$getString('LabelTimeDurationXSeconds', ['10']), value: 10 },
        { text: this.$getString('LabelTimeDurationXSeconds', ['15']), value: 15 },
        { text: this.$getString('LabelTimeDurationXSeconds', ['30']), value: 30 },
        { text: this.$getString('LabelTimeDurationXSeconds', ['60']), value: 60 },
        { text: this.$getString('LabelTimeDurationXMinutes', ['2']), value: 120 },
        { text: this.$getString('LabelTimeDurationXMinutes', ['5']), value: 300 }
      ],
      jumpForwardAmount: 10,
      jumpBackwardAmount: 10,
      playbackRateIncrementDecrementValues: [0.1, 0.05],
      playbackRateIncrementDecrement: 0.1
    }
  },
  computed: {
    colorFromCover() {
      return !!this.$store.getters['user/getUserSetting']('readListenColorFromCover')
    },
    sentenceColor() {
      return this.$store.getters['user/getUserSetting']('readListenSentenceColor')
    },
    wordColor() {
      return this.$store.getters['user/getUserSetting']('readListenWordColor')
    },
    show: {
      get() {
        return this.value
      },
      set(val) {
        this.$emit('input', val)
      }
    }
  },
  methods: {
    setColorFromCover(enabled) {
      const settings = { readListenColorFromCover: enabled }
      if (!enabled) {
        settings.readListenSentenceColor = defaultReadListenColors.sentence
        settings.readListenWordColor = defaultReadListenColors.word
      }
      this.$store.dispatch('user/updateUserSettings', settings)
    },
    setHighlightColor(key, value) {
      this.$store.dispatch('user/updateUserSettings', { [key]: value })
    },
    setUseChapterTrack() {
      this.$store.dispatch('user/updateUserSettings', { useChapterTrack: this.useChapterTrack })
    },
    setJumpForwardAmount(val) {
      this.jumpForwardAmount = val
      this.$store.dispatch('user/updateUserSettings', { jumpForwardAmount: val })
    },
    setJumpBackwardAmount(val) {
      this.jumpBackwardAmount = val
      this.$store.dispatch('user/updateUserSettings', { jumpBackwardAmount: val })
    },
    setPlaybackRateIncrementDecrementAmount(val) {
      this.playbackRateIncrementDecrement = val
      this.$store.dispatch('user/updateUserSettings', { playbackRateIncrementDecrement: val })
    },
    settingsUpdated() {
      this.useChapterTrack = this.$store.getters['user/getUserSetting']('useChapterTrack')
      this.jumpForwardAmount = this.$store.getters['user/getUserSetting']('jumpForwardAmount')
      this.jumpBackwardAmount = this.$store.getters['user/getUserSetting']('jumpBackwardAmount')
      this.playbackRateIncrementDecrement = this.$store.getters['user/getUserSetting']('playbackRateIncrementDecrement')
    }
  },
  mounted() {
    this.settingsUpdated()
    this.$eventBus.$on('user-settings', this.settingsUpdated)
  },
  beforeDestroy() {
    this.$eventBus.$off('user-settings', this.settingsUpdated)
  }
}
</script>
