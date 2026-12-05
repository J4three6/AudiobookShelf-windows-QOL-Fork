<template>
  <section class="my-3 space-y-3 sm:max-w-md">
    <h3 class="font-semibold">{{ $strings.LabelAppIcon }}</h3>
    <div class="flex items-start gap-3">
      <img :src="$store.getters.getAppIconUrl" alt="" class="h-14 w-14 shrink-0 rounded-md object-contain" />
      <div class="min-w-0 space-y-3">
        <form class="flex flex-wrap items-center gap-2" @submit.prevent="applyColor">
          <label for="app-icon-color">{{ $strings.LabelAppIconColor }}</label>
          <input id="app-icon-color" v-model="color" type="color" class="h-8 w-10" :disabled="saving" />
          <ui-btn type="submit" color="bg-success" small :disabled="saving">{{ $strings.ButtonSave }}</ui-btn>
        </form>
        <label class="block">
          <span class="block pb-1">{{ $strings.LabelAppIconImage }}</span>
          <input type="file" accept="image/*" class="block max-w-full text-sm" :disabled="saving" @change="uploadImage" />
        </label>
        <ui-btn color="bg-primary" small :disabled="saving" @click="resetIcon">{{ $strings.ButtonResetAppIcon }}</ui-btn>
      </div>
    </div>
    <p v-if="message" class="text-sm" role="status">{{ message }}</p>
  </section>
</template>

<script>
export default {
  data() {
    return { color: '#a46f46', saving: false, message: '' }
  },
  methods: {
    async saveIcon(action) {
      if (this.saving) return
      this.saving = true
      this.message = ''
      try {
        const result = await action()
        this.$store.commit('setAppIconUrl', result?.url || this.$config.routerBasePath + '/app-icon.png?v=' + Date.now())
        this.message = this.$strings.MessageAppIconSaved
      } catch (error) {
        console.error('Failed to set app icon', error)
        this.message = this.$strings.MessageAppIconFailed
      } finally {
        this.saving = false
      }
    },
    async applyColor() {
      await this.saveIcon(async () => {
        const response = await fetch(this.$config.routerBasePath + '/icon.svg')
        if (!response.ok) throw new Error('Could not load the logo')
        const logo = await response.text()
        const color = this.color
        const shadow = '#' + color.slice(1).match(/../g).map((channel) => Math.round(parseInt(channel, 16) * 0.62).toString(16).padStart(2, '0')).join('')
        const svg = logo.replace('<svg ', '<svg width="256" height="256" ').replace('#A46F46', color).replace('#5C3624', shadow)
        return this.uploadPng(new Blob([svg], { type: 'image/svg+xml' }))
      })
    },
    async uploadImage(event) {
      const file = event.target.files[0]
      event.target.value = ''
      if (file) await this.saveIcon(() => this.uploadPng(file))
    },
    async uploadPng(source) {
      const url = URL.createObjectURL(source)
      try {
        const image = new Image()
        image.src = url
        await image.decode()

        const size = 256
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const context = canvas.getContext('2d')
        const side = Math.min(image.naturalWidth, image.naturalHeight)
        context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size)
        const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!png) throw new Error('Could not create the icon')
        return await this.$axios.$put('/api/app-icon', png, { headers: { 'Content-Type': 'image/png' } })
      } finally {
        URL.revokeObjectURL(url)
      }
    },
    async resetIcon() {
      await this.saveIcon(() => this.$axios.$delete('/api/app-icon'))
    }
  }
}
</script>
