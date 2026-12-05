export default async function searchLibraries(axios, query, limit) {
  if (!query) return { groups: [], failed: false }

  try {
    const { libraries } = await axios.$get('/api/libraries')
    const orderedLibraries = [...libraries].sort((a, b) => a.displayOrder - b.displayOrder)
    const searches = await Promise.allSettled(
      orderedLibraries.map((library) => axios.$get(`/api/libraries/${library.id}/search`, { params: { q: query, limit } }))
    )

    const groups = searches.flatMap((result, index) => {
      if (result.status !== 'fulfilled' || !Object.values(result.value).some((matches) => matches.length)) return []
      return [{ library: orderedLibraries[index], matches: result.value }]
    })

    return { groups, failed: searches.some((result) => result.status === 'rejected') }
  } catch (error) {
    console.error('Failed to search libraries', error)
    return { groups: [], failed: true }
  }
}
