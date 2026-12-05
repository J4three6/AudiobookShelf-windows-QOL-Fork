<template>
  <div>
    <modals-modal v-model="showDevices" name="playback-devices" :width="450" :height="'unset'">
      <div class="mx-4 rounded-lg bg-bg p-5 shadow-xl">
        <h2 class="mb-3 text-lg font-semibold">{{ $strings.LabelPlaybackDevices }}</h2>
        <p class="mb-3 text-sm text-gray-300">{{ $strings.LabelPlaybackDevicesHelp }}</p>
        <button type="button" class="mb-3 text-sm underline" @click="refresh">{{ $strings.LabelRefreshPlaybackDevices }}</button>
        <ul v-if="devices.length" class="max-h-64 space-y-2 overflow-auto">
          <li v-for="(device, index) in devices" :key="device.id">
            <button type="button" class="w-full rounded bg-primary px-3 py-2 text-left hover:bg-black-200" @click="transfer(device)">
              {{ device.name }} · {{ index + 1 }}
            </button>
          </li>
        </ul>
        <p v-else class="text-sm">{{ $strings.LabelNoPlaybackDevices }}</p>
      </div>
    </modals-modal>
    <modals-modal :value="!!offer" name="playback-transfer" :width="450" :height="'unset'" @input="dismissOffer">
      <div v-if="offer" class="mx-4 rounded-lg bg-bg p-5 shadow-xl">
        <h2 class="mb-3 text-lg font-semibold">{{ $strings.LabelPlaybackTransferRequest }}</h2>
        <p class="break-words">{{ offer.title }}</p>
        <p class="mb-4 text-sm text-gray-300">{{ offer.from }}</p>
        <div class="flex justify-end gap-3">
          <button type="button" class="rounded px-3 py-2" @click="dismissOffer(false)">{{ $strings.ButtonCancel }}</button>
          <button type="button" class="rounded bg-primary px-3 py-2" @click="accept">{{ $strings.LabelPlayOnThisDevice }}</button>
        </div>
      </div>
    </modals-modal>
  </div>
</template>

<script>
export default {
  data() {
    return { showDevices: false, devices: [], offer: null }
  },
  methods: {
    register(socket) {
      if (this.socket !== socket) {
        this.socket?.off('playback_transfer_offer', this.receive)
        this.socket = socket
        socket.on('playback_transfer_offer', this.receive)
      }
      socket.emit('playback_device_register')
    },
    open(player) {
      this.player = player
      this.showDevices = true
      this.refresh()
    },
    refresh() {
      this.devices = []
      if (!this.socket?.connected) return
      this.socket.emit('playback_devices', (devices) => { this.devices = devices })
    },
    transfer(device) {
      const playback = this.player?.playbackTransferSnapshot()
      if (!playback || !this.socket?.connected) return
      const session = this.player.playerHandler.currentSessionId
      this.showDevices = false
      this.$toast.info(this.$strings.ToastPlaybackTransferWaiting)
      this.socket.emit('playback_transfer', { ...playback, targetId: device.id }, (started) => {
        if (!started) return this.$toast.error(this.$strings.ToastPlaybackTransferFailed)
        const current = this.player?.playbackTransferSnapshot()
        if (current?.libraryItemId === playback.libraryItemId && current.episodeId === playback.episodeId &&
          session === this.player.playerHandler.currentSessionId) this.player.pauseItem()
        this.$toast.success(this.$strings.ToastPlaybackTransferred)
      })
    },
    receive(payload, reply) {
      if (this.offer) return reply(false)
      this.offer = payload
      this.reply = reply
      this.offerTimer = setTimeout(() => this.dismissOffer(false), 30000)
    },
    dismissOffer(open) {
      if (open || !this.offer) return
      const reply = this.reply
      this.clearOffer()
      reply(false)
    },
    clearOffer() {
      clearTimeout(this.offerTimer)
      this.offer = null
      this.reply = null
    },
    accept() {
      const payload = this.offer
      const reply = this.reply
      this.clearOffer()
      this.$emit('accept', payload, reply)
    }
  },
  beforeDestroy() {
    this.socket?.off('playback_transfer_offer', this.receive)
    this.dismissOffer(false)
  }
}
</script>

