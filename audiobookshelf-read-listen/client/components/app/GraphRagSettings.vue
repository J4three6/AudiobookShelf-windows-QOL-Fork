<template>
  <form class="pt-2 space-y-2" @submit.prevent="save">
    <label for="epub-search-method" class="block">{{ $strings.LabelGraphRagMethod }}</label>
    <div class="flex gap-2">
      <select id="epub-search-method" v-model="method" class="min-w-0 grow rounded border border-white/20 bg-bg px-3 py-2" :disabled="saving">
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <ui-btn type="submit" small color="bg-success" :disabled="saving || method === savedMethod">{{ $strings.ButtonSave }}</ui-btn>
    </div>
    <p v-if="method !== savedMethod" class="text-xs text-gray-300">{{ $strings.MessageGraphRagUnsavedMethod }}</p>
    <p class="text-xs text-gray-300">{{ $strings.MessageGraphRagMethods }}</p>
    <template v-if="indexState.visible">
      <h4 class="pt-2 font-semibold">{{ $getString('LabelGraphRagStage', [activeMethodName]) }}</h4>
      <p class="text-xs text-gray-300">{{ $strings.MessageGraphRagFallback }}</p>
      <p class="text-xs text-gray-300">{{ $strings.MessageGraphRagChatModel }}</p>
      <p v-if="status && !status.runtimeReady" class="text-sm" role="status">{{ $strings.MessageGraphRagRuntimeMissing }}</p>
      <p v-else-if="status" class="text-sm" role="status">
        {{ status.active ? $strings.MessageGraphRagIndexing : $strings.MessageGraphRagRuntimeReady }}
        {{ $getString('MessageGraphRagQueue', [status.queued, status.failed]) }}
      </p>
      <p v-if="status && status.workerCount > 1" class="text-sm">{{ $getString('MessageEpubParallelWorkers', [status.workerCount]) }}</p>
      <ul v-if="parallelWorkers" class="text-sm space-y-1">
        <li v-for="worker in status.workers" :key="worker.id">
          <p>{{ $getString('MessageGraphRagWorkerProgress', [worker.label || worker.id, worker.title || '…', duration(worker.remainingSeconds)]) }}</p>
          <p>{{ $getString('MessageGraphRagBookElapsed', [duration(worker.elapsedSeconds)]) }}</p>
        </li>
      </ul>
      <p v-if="indexState.paused" class="text-sm">{{ $strings.MessageEpubSearchPaused }}</p>
      <p v-else-if="indexState.waitingForEmbeddings" class="text-sm">{{ $strings.MessageGraphRagWaitingEmbeddings }}</p>
      <div v-if="indexState.showTiming" class="text-sm space-y-1">
        <p v-if="status.activeTitle && !parallelWorkers" class="break-words">{{ status.activeTitle }}</p>
        <p v-if="status.active && !parallelWorkers">{{ $getString('MessageGraphRagBookRemaining', [duration(status.timing.activeSeconds)]) }}</p>
        <p v-if="status.active && !parallelWorkers">{{ $getString('MessageGraphRagBookElapsed', [duration(status.timing.elapsedSeconds)]) }}</p>
        <p>{{ $getString('MessageGraphRagBookAverage', [duration(status.timing.averageSeconds)]) }}</p>
        <p>{{ $getString('MessageGraphRagTotalRemaining', [duration(status.timing.totalSeconds)]) }}</p>
        <p class="text-xs text-gray-300">{{ status.timing.sampledBooks ? $strings.MessageGraphRagTimingApproximate : $strings.MessageGraphRagTimingLearning }}</p>
      </div>
      <p v-if="status && status.failed" class="text-sm" role="alert">{{ $strings.MessageGraphRagIndexFailed }}</p>
    </template>
  </form>
</template>

<script>
import { currentMethod, methodName, methodOptions, graphIndexState } from '~/utils/epubIndexStatus'

export default {
  props: { status: { type: Object, default: null }, baseStatus: { type: Object, default: null } },
  data() { return { method: 'vector', saving: false } },
  computed: {
    savedMethod() { return currentMethod(this.status, this.$store.state.serverSettings?.epubSearchMethod) },
    activeMethodName() { return methodName(this.savedMethod, this.$strings) },
    options() { return methodOptions(this.savedMethod, this.$strings, (key, values) => this.$getString(key, values)) },
    parallelWorkers() { return this.status?.workerCount > 1 && this.status?.workers?.length > 0 },
    indexState() { return graphIndexState(this.status, this.baseStatus, this.savedMethod) }
  },
  watch: {
    savedMethod: { immediate: true, handler(value) { this.method = value } }
  },
  methods: {
    duration(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) return this.$strings.MessageGraphRagTimingCalculating
      if (seconds < 60) return this.$strings.MessageGraphRagTimingUnderMinute
      const minutes = Math.ceil(seconds / 60)
      if (minutes < 60) return this.$getString('MessageGraphRagTimingMinutes', [minutes])
      if (minutes < 1440) return this.$getString('MessageGraphRagTimingHours', [Math.floor(minutes / 60), minutes % 60])
      const hours = Math.ceil(minutes / 60)
      return this.$getString('MessageGraphRagTimingDays', [Math.floor(hours / 24), hours % 24])
    },
    async save() {
      if (this.saving || this.method === this.savedMethod) return
      this.saving = true
      try {
        const result = await this.$store.dispatch('updateServerSettings', { epubSearchMethod: this.method })
        if (result?.error) throw new Error(result.error)
        this.$emit('saved')
        this.$toast.success(this.$strings.ToastServerSettingsUpdateSuccess)
      } catch {
        this.$toast.error(this.$strings.ToastFailedToUpdate)
        this.method = this.savedMethod
      } finally { this.saving = false }
    }
  }
}
</script>
