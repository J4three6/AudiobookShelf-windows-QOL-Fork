const timingVersion = 1
const maxSamples = 100

function profile(job) {
  return JSON.stringify([timingVersion, job.method, job.model, job.embeddingModel])
}

function wordCount(fragments) {
  const ends = new Map()
  for (const fragment of fragments) {
    if (Number.isFinite(fragment.end) && fragment.end > 0) ends.set(fragment.section, Math.max(ends.get(fragment.section) || 0, fragment.end))
  }
  return [...ends.values()].reduce((sum, end) => sum + end, 0)
}

class GraphRagTiming {
  constructor(now = Date.now) {
    this.now = now
    this.samples = []
    this.current = new Map()
  }

  restore(data) {
    this.samples = Array.isArray(data) ? data.filter((sample) => sample && typeof sample.profile === 'string' && typeof sample.libraryId === 'string' && Number.isFinite(sample.words) && sample.words > 0 && Number.isFinite(sample.seconds) && sample.seconds >= 1).slice(-maxSamples) : []
  }

  start(job) {
    this.current.set(job, this.now())
  }

  elapsed(job) {
    const saved = Number.isFinite(job.elapsedSeconds) && job.elapsedSeconds > 0 ? job.elapsedSeconds : 0
    return saved + (this.current.has(job) ? Math.max(0, this.now() - this.current.get(job)) / 1000 : 0)
  }

  finish(job, completed) {
    job.elapsedSeconds = this.elapsed(job)
    this.current.delete(job)
    if (!completed || !(job.words > 0) || job.elapsedSeconds < 1) return false
    this.samples.push({ profile: profile(job), libraryId: job.libraryId, words: job.words, seconds: job.elapsedSeconds })
    this.samples = this.samples.slice(-maxSamples)
    return true
  }

  estimate(jobs, active, canAccess = () => true, { parallelism = 1, activeJobs = active ? [active] : [] } = {}) {
    const samples = this.samples.filter((sample) => canAccess(sample.libraryId))
    const estimates = jobs.map((job) => {
      // Recent measurements adapt to changes in hardware/load without mixing methods or models.
      const matching = samples.filter((sample) => sample.profile === profile(job)).slice(-20)
      if (!matching.length) return { seconds: null, budget: null }
      const seconds = matching.reduce((sum, sample) => sum + sample.seconds, 0)
      const words = matching.reduce((sum, sample) => sum + sample.words, 0)
      const budget = job.words > 0 ? seconds * job.words / words : seconds / matching.length
      const remaining = budget - this.elapsed(job)
      // An overrun means the previous rate is no longer a useful estimate; never count down to a false zero.
      return { seconds: remaining > 0 ? Math.ceil(remaining) : null, budget }
    })
    const activeIndex = jobs.indexOf(active)
    const known = estimates.every((estimate) => estimate.seconds !== null)
    const average = estimates.length && estimates.every((estimate) => estimate.budget !== null) ? estimates.reduce((sum, estimate) => sum + estimate.budget, 0) / estimates.length : null
    const loads = activeJobs.filter((job) => jobs.includes(job)).map((job) => estimates[jobs.indexOf(job)].seconds)
    while (loads.length < Math.max(1, parallelism)) loads.push(0)
    for (const [index, job] of jobs.entries()) {
      if (activeJobs.includes(job)) continue
      const slot = loads.indexOf(Math.min(...loads))
      loads[slot] += estimates[index].seconds
    }
    return {
      activeSeconds: activeIndex >= 0 ? estimates[activeIndex].seconds : null,
      elapsedSeconds: activeIndex >= 0 ? Math.floor(this.elapsed(active)) : null,
      totalSeconds: known ? Math.max(0, ...loads) : null,
      averageSeconds: average === null ? null : Math.ceil(average),
      sampledBooks: jobs.length ? samples.filter((sample) => sample.profile === profile(jobs[0])).slice(-20).length : 0
    }
  }
}

module.exports = { GraphRagTiming, wordCount }
