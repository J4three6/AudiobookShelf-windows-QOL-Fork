<template>
  <section class="min-w-0">
    <h2 class="truncate px-1 py-2 font-semibold">{{ library.name }}</h2>
    <ul>
      <li v-if="bookResults.length" class="uppercase text-xs text-gray-400 my-1 px-1 font-semibold">{{ $strings.LabelBooks }}</li>
      <template v-for="item in bookResults">
        <li :key="item.libraryItem.id" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/item/${item.libraryItem.id}`">
            <cards-item-search-card :library-item="item.libraryItem" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="podcastResults.length" class="uppercase text-xs text-gray-400 my-1 px-1 font-semibold">{{ $strings.LabelPodcasts }}</li>
      <template v-for="item in podcastResults">
        <li :key="item.libraryItem.id" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/item/${item.libraryItem.id}`">
            <cards-item-search-card :library-item="item.libraryItem" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="episodeResults.length" class="uppercase text-xs text-gray-400 my-1 px-1 font-semibold">{{ $strings.LabelEpisodes }}</li>
      <template v-for="item in episodeResults">
        <li :key="item.libraryItem.recentEpisode.id" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/item/${item.libraryItem.id}`">
            <cards-episode-search-card :episode="item.libraryItem.recentEpisode" :library-item="item.libraryItem" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="authorResults.length" class="uppercase text-xs text-gray-400 mb-1 mt-3 px-1 font-semibold">{{ $strings.LabelAuthors }}</li>
      <template v-for="item in authorResults">
        <li :key="item.id" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/author/${item.id}`">
            <cards-author-search-card :author="item" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="seriesResults.length" class="uppercase text-xs text-gray-400 mb-1 mt-3 px-1 font-semibold">{{ $strings.LabelSeries }}</li>
      <template v-for="item in seriesResults">
        <li :key="item.series.id" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/library/${library.id}/series/${item.series.id}`">
            <cards-series-search-card :series="item.series" :book-items="item.books" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="tagResults.length" class="uppercase text-xs text-gray-400 mb-1 mt-3 px-1 font-semibold">{{ $strings.LabelTags }}</li>
      <template v-for="item in tagResults">
        <li :key="`tag.${item.name}`" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/library/${library.id}/bookshelf?filter=tags.${$encode(item.name)}`">
            <cards-tag-search-card :tag="item.name" :num-items="item.numItems" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="genreResults.length" class="uppercase text-xs text-gray-400 mb-1 mt-3 px-1 font-semibold">{{ $strings.LabelGenres }}</li>
      <template v-for="item in genreResults">
        <li :key="`genre.${item.name}`" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/library/${library.id}/bookshelf?filter=genres.${$encode(item.name)}`">
            <cards-genre-search-card :genre="item.name" :num-items="item.numItems" />
          </nuxt-link>
        </li>
      </template>

      <li v-if="narratorResults.length" class="uppercase text-xs text-gray-400 mb-1 mt-3 px-1 font-semibold">{{ $strings.LabelNarrators }}</li>
      <template v-for="narrator in narratorResults">
        <li :key="narrator.name" class="text-gray-50 select-none relative cursor-pointer hover:bg-black-400 py-1" @click="$emit('select')">
          <nuxt-link :to="`/library/${library.id}/bookshelf?filter=narrators.${$encode(narrator.name)}`">
            <cards-narrator-search-card :narrator="narrator.name" :num-books="narrator.numBooks" />
          </nuxt-link>
        </li>
      </template>
    </ul>
  </section>
</template>

<script>
export default {
  props: {
    library: { type: Object, required: true },
    matches: { type: Object, required: true }
  },
  computed: {
    bookResults() {
      return this.matches.book || []
    },
    podcastResults() {
      return this.matches.podcast || []
    },
    episodeResults() {
      return this.matches.episodes || []
    },
    authorResults() {
      return this.matches.authors || []
    },
    seriesResults() {
      return this.matches.series || []
    },
    tagResults() {
      return this.matches.tags || []
    },
    genreResults() {
      return this.matches.genres || []
    },
    narratorResults() {
      return this.matches.narrators || []
    }
  }
}
</script>
