function embeddingLane(owner, slot) {
  const lane = Object.create(owner)
  Object.assign(lane, { url: slot.url, slot, active: null, activeTitle: null, progress: 0, abort: new AbortController() })
  lane.persist = owner.persist.bind(owner)
  return lane
}

function graphLane(manager, slot) {
  const lane = Object.create(manager)
  const owner = embeddingLane(manager.owner, slot)
  // Cache accounting belongs to the parent even when graph jobs run on separate GPUs.
  owner.cachedIndex = manager.owner.cachedIndex.bind(manager.owner)
  Object.assign(lane, { owner, slot, parent: manager, active: null, activeTitle: null, controller: null })
  lane.persist = manager.persist.bind(manager)
  lane.persistTimings = manager.persistTimings.bind(manager)
  return lane
}

function activeLanes(owner) { return owner.embeddingLanes?.length ? owner.embeddingLanes.filter((lane) => lane.active) : owner.active ? [owner] : [] }

module.exports = { embeddingLane, graphLane, activeLanes }
