<template>
  <section class="my-3 space-y-2 sm:max-w-md">
    <h3 class="font-semibold">{{ $strings.LabelEpubSearchSettings }}</h3>
    <h4 class="pt-2 font-semibold">{{ $strings.LabelEpubEmbeddingStage }}</h4>
    <p v-if="status" class="text-sm" role="status">
      {{ status.ollamaReady ? $strings.MessageEpubSearchReady : $strings.MessageEpubSearchUnavailable }}
      {{ $getString('MessageEpubSearchQueue', [status.queued, status.failed, status.protected || 0]) }}.
      <span v-if="status.active">{{ $getString('MessageEpubSearchIndexing', [Math.round(100 * status.progress)]) }}</span>
      <span v-else-if="status.paused">{{ $strings.MessageEpubSearchPaused }}</span>
    </p>
    <p v-if="status && status.activeTitle" class="text-sm break-words">{{ status.activeTitle }}</p>
    <p v-if="status && status.workerCount > 1" class="text-sm">{{ $getString('MessageEpubParallelWorkers', [status.workerCount]) }}</p>
    <ul v-if="status && status.workerCount > 1 && status.workers && status.workers.length" class="text-sm space-y-1">
      <li v-for="worker in status.workers" :key="worker.id">{{ $getString('MessageEpubWorkerProgress', [worker.label || worker.id, worker.title || '…', Math.round(worker.progress * 100)]) }}</li>
    </ul>
    <p v-if="gpuWorkerError" class="text-sm" role="alert">{{ $strings.MessageEpubGpuWorkerError }}</p>
    <div class="flex flex-wrap gap-2">
      <ui-btn type="button" small color="bg-primary" :disabled="busy || !status?.enabled" @click="indexLibraries">{{ $strings.ButtonEpubSearchIndex }}</ui-btn>
      <ui-btn v-if="status?.enabled" type="button" small color="bg-primary" :disabled="busy" @click="togglePaused">
        {{ status.paused ? $strings.ButtonEpubSearchResume : $strings.ButtonEpubSearchPause }}
      </ui-btn>
    </div>
    <p v-if="message" class="text-sm" role="status">{{ message }}</p>
    <p v-if="status && status.embeddingModel && status.graph && status.graph.indexingModel" class="text-xs text-gray-300">{{ $getString('MessageEpubIndexModelRoles', [status.embeddingModel, status.graph.indexingModel]) }}</p>
    <app-graph-rag-settings :status="status && status.graph" :base-status="status" @saved="refresh" />

    <form class="pt-2" @submit.prevent="saveAnswerModel">
      <label for="epub-answer-model" class="block pb-1">{{ $strings.LabelEpubAnswerModel }}</label>
      <div class="flex flex-wrap items-center gap-2">
        <select id="epub-answer-model" v-model="answerModel" class="min-w-0 grow rounded border border-white/20 bg-bg px-3 py-2" required :disabled="savingModel || modelsLoading || !models.length">
          <option value="" disabled>{{ $strings.LabelOllamaSelectModel }}</option>
          <option v-if="savedModelMissing" :value="savedAnswerModel" disabled>{{ savedAnswerModel }}{{ modelsLoaded ? ' — ' + $strings.LabelOllamaModelNotInstalled : '' }}</option>
          <option v-for="model in models" :key="model" :value="model">{{ model }}</option>
        </select>
        <ui-btn type="button" color="bg-primary" small :disabled="modelsLoading || savingModel" @click="loadModels">{{ $strings.ButtonRefresh }}</ui-btn>
        <ui-btn type="submit" color="bg-success" small :disabled="savingModel || modelsLoading || !models.includes(answerModel) || answerModel === savedAnswerModel">{{ $strings.ButtonSave }}</ui-btn>
      </div>
      <p v-if="modelsLoading" class="pt-1 text-sm" role="status">{{ $strings.MessageOllamaModelsLoading }}</p>
      <p v-else-if="modelsError" class="pt-1 text-sm" role="alert">{{ $strings.MessageOllamaModelsUnavailable }}</p>
      <p v-else-if="modelsLoaded && !models.length" class="pt-1 text-sm" role="status">{{ $strings.MessageOllamaModelsEmpty }}</p>
      <p class="pt-1 text-xs text-gray-300">{{ $getString('MessageEpubAnswerModelHelp', [answerModel.trim() || savedAnswerModel]) }}</p>
    </form>
  </section>
</template>

<script>
export default {
  data() {
    return { status: null, message: '', busy: false, answerModel: '', savingModel: false, models: [], modelsLoading: false, modelsLoaded: false, modelsError: false }
  },
  computed: {
    savedAnswerModel() {
      return this.$store.state.serverSettings?.epubAnswerModel || ''
    },
    savedModelMissing() {
      return this.savedAnswerModel && !this.models.includes(this.savedAnswerModel)
    },
    gpuWorkerError() { return this.status?.gpuWorkers?.some((worker) => !worker.ready) }
  },
  watch: {
    savedAnswerModel: {
      immediate: true,
      handler(value) {
        this.answerModel = value
      }
    }
  },
  methods: {
    async loadModels() {
      if (this.modelsLoading) return
      this.modelsLoading = true
      this.modelsError = false
      try {
        const result = await this.$axios.$get('/api/ebook-search/models')
        if (!Array.isArray(result.models)) throw new Error('Invalid model list')
        this.models = result.models
        this.modelsLoaded = true
      } catch {
        this.models = []
        this.modelsLoaded = false
        this.modelsError = true
      } finally {
        this.modelsLoading = false
      }
    },
    async saveAnswerModel() {
      const epubAnswerModel = this.answerModel.trim()
      if (this.modelsLoading || !this.models.includes(epubAnswerModel) || epubAnswerModel === this.savedAnswerModel) return
      this.savingModel = true
      try {
        const result = await this.$store.dispatch('updateServerSettings', { epubAnswerModel })
        if (result?.error) throw new Error(result.error)
        this.$toast.success(this.$strings.ToastServerSettingsUpdateSuccess)
      } catch {
        this.$toast.error(this.$strings.ToastFailedToUpdate)
        this.answerModel = this.savedAnswerModel
      } finally {
        this.savingModel = false
      }
    },
    async refresh() {
      if (this.busy) return
      try {
        this.status = await this.$axios.$get('/api/ebook-search/status')
      } catch {
        this.status = null
      }
    },
    async indexLibraries() {
      this.busy = true
      this.message = ''
      try {
        const { queued } = await this.$axios.$post('/api/ebook-search/index')
        this.message = this.$getString('MessageEpubSearchAdded', [queued])
      } catch {
        this.message = this.$strings.MessageEpubSearchUnavailable
      } finally {
        this.busy = false
        this.refresh()
      }
    },
    async togglePaused() {
      this.busy = true
      try {
        this.status = await this.$axios.$post('/api/ebook-search/pause', { paused: !this.status.paused })
        this.message = ''
      } catch {
        this.message = this.$strings.MessageEpubSearchUnavailable
      } finally {
        this.busy = false
      }
    }
  },
  mounted() {
    this.refresh()
    this.loadModels()
    this._timer = setInterval(this.refresh, 3000)
  },
  beforeDestroy() {
    clearInterval(this._timer)
  }
}
</script>
