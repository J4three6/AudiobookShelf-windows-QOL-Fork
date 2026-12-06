import { detectAll } from 'tinyld/light'

const languages = new Set(['es', 'fr', 'en', 'ru', 'it'])

export function detectTtsLanguage(text, hint) {
  const base = hint?.toLowerCase().split(/[-_]/u)[0]
  if (/\p{Script=Cyrillic}/u.test(text)) return 'ru'
  if (text.trim().length < 12 && languages.has(base)) return base
  return detectAll(text).find(({ lang }) => languages.has(lang))?.lang || (languages.has(base) ? base : 'en')
}

export function localTtsVoice(voices, language) {
  return voices.find((voice) => voice.localService && voice.default && voice.lang.toLowerCase().split('-')[0] === language) ||
    voices.find((voice) => voice.localService && voice.lang.toLowerCase().split('-')[0] === language)
}
