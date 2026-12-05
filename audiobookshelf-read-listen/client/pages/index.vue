<template>
  <div class="page" :class="streamLibraryItem ? 'streaming' : ''"></div>
</template>

<script>
import { Constants } from '@/plugins/constants'

export default {
  asyncData({ redirect, store }) {
    const hasAllBooks = store.state.libraries.libraries.some((library) => library.id === Constants.AllBooksLibraryId)
    const libraryId = hasAllBooks ? Constants.AllBooksLibraryId : store.state.libraries.currentLibraryId
    if (!libraryId) return redirect('/oops?message=No libraries')
    redirect(`/library/${libraryId}`)
  },
  data() {
    return {}
  },
  computed: {
    streamLibraryItem() {
      return this.$store.state.streamLibraryItem
    }
  },
  methods: {},
  mounted() {},
  beforeDestroy() {}
}
</script>
