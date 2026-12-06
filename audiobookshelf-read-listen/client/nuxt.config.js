const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { readdir, readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { promisify } = require('node:util')
const { brotliCompress, gzip, constants } = require('node:zlib')
const pkg = require('./package.json')

const brotliAsync = promisify(brotliCompress)
const gzipAsync = promisify(gzip)

const routerBasePath = (process.env.ROUTER_BASE_PATH ?? '/audiobookshelf').replace(/\/$/, '')
const iconBytes = readFileSync(process.env.ABS_BUILD_APP_ICON || join(__dirname, 'static/app-icon.png'))
const iconVersion = createHash('sha256').update(iconBytes).digest('hex').slice(0, 16)
const versionedIcon = '/app-icon-' + iconVersion + '.png'
const serverHostUrl = process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3333'
const serverPaths = ['api/', 'public/', 'hls/', 'auth/', 'feed/', 'app-icon.png', 'status', 'login', 'logout', 'init']
const proxy = Object.fromEntries(serverPaths.map((path) => [`${routerBasePath}/${path}`, { target: process.env.NODE_ENV !== 'production' ? serverHostUrl : '/' }]))

module.exports = {
  // Disable server-side rendering: https://go.nuxtjs.dev/ssr-mode
  ssr: false,
  target: 'static',
  generate: { dir: process.env.ABS_GENERATE_DIR || 'dist' },
  hooks: {
    async 'generate:done'(generator) {
      if (process.env.ABS_BUILD_SW_DEST) {
        await writeFile(join(generator.distPath, 'sw.js'), await readFile(process.env.ABS_BUILD_SW_DEST))
      }
      const icoHeader = Buffer.alloc(22)
      icoHeader.writeUInt16LE(1, 2)
      icoHeader.writeUInt16LE(1, 4)
      icoHeader.writeUInt16LE(1, 10)
      icoHeader.writeUInt16LE(32, 12)
      icoHeader.writeUInt32LE(iconBytes.length, 14)
      icoHeader.writeUInt32LE(22, 18)
      await Promise.all([
        writeFile(join(generator.distPath, versionedIcon.slice(1)), iconBytes),
        writeFile(join(generator.distPath, 'apple-touch-icon.png'), iconBytes),
        writeFile(join(generator.distPath, 'favicon.ico'), Buffer.concat([icoHeader, iconBytes]))
      ])
      const directory = join(generator.distPath, '_nuxt')
      for (const name of await readdir(directory)) {
        if (!/\.(js|css)$/.test(name)) continue
        const file = join(directory, name)
        const source = await readFile(file)
        if (source.length < 1024) continue
        const [br, gz] = await Promise.all([
          brotliAsync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
          gzipAsync(source)
        ])
        await Promise.all([writeFile(file + '.br', br), writeFile(file + '.gz', gz)])
      }
    }
  },
  dev: process.env.NODE_ENV !== 'production',
  env: {
    serverUrl: serverHostUrl + routerBasePath,
    chromecastReceiver: 'FD1F76C5'
  },
  telemetry: false,

  publicRuntimeConfig: {
    version: pkg.version,
    routerBasePath
  },

  // Global page headers: https://go.nuxtjs.dev/config-head
  head: {
    title: 'Libros',
    htmlAttrs: {
      lang: 'en'
    },
    meta: [{ charset: 'utf-8' }, { name: 'viewport', content: 'width=device-width, initial-scale=1' }, { hid: 'description', name: 'description', content: '' }, { hid: 'robots', name: 'robots', content: 'noindex' }],
    style: [{ hid: 'app-shell-background', cssText: 'html { background-color: var(--color-primary, #232323); }' }],
    script: [],
    link: [
      { hid: 'shortcut-icon', rel: 'icon', type: 'image/png', href: routerBasePath + (process.env.NODE_ENV === 'production' ? versionedIcon : '/app-icon.png') },
      { hid: 'apple-touch-icon', rel: 'apple-touch-icon', sizes: '256x256', href: routerBasePath + (process.env.NODE_ENV === 'production' ? versionedIcon : '/app-icon.png') }
    ]
  },

  router: {
    base: routerBasePath || '/'
  },

  // Global CSS: https://go.nuxtjs.dev/config-css
  css: ['@/assets/tailwind.css', '@/assets/app.css'],

  // Plugins to run before rendering page: https://go.nuxtjs.dev/config-plugins
  plugins: ['@/plugins/constants.js', '@/plugins/init.client.js', '@/plugins/axios.js', '@/plugins/toast.js', '@/plugins/utils.js', '@/plugins/i18n.js'],

  // Auto import components: https://go.nuxtjs.dev/config-components
  components: true,

  // Modules for dev and build (recommended): https://go.nuxtjs.dev/config-modules
  buildModules: [
    // https://go.nuxtjs.dev/tailwindcss
    '@nuxtjs/pwa'
  ],

  // Modules: https://go.nuxtjs.dev/config-modules
  modules: ['nuxt-socket-io', '@nuxtjs/axios', '@nuxtjs/proxy'],

  proxy,

  io: {
    server: false,
    sockets: [
      {
        name: 'dev',
        url: serverHostUrl
      },
      {
        name: 'prod'
      }
    ]
  },

  // Axios module configuration: https://go.nuxtjs.dev/config-axios
  axios: {
    baseURL: routerBasePath,
    progress: false
  },

  // nuxt/pwa https://pwa.nuxtjs.org
  pwa: {
    icon: false,
    meta: {
      appleStatusBarStyle: 'black',
      name: 'Libros',
      theme_color: '#232323',
      mobileAppIOS: true,
      nativeUI: true
    },
    manifest: {
      name: 'Libros',
      short_name: 'Libros',
      display: 'standalone',
      background_color: '#232323',
      icons: [{ src: routerBasePath + (process.env.NODE_ENV === 'production' ? versionedIcon : '/app-icon.png'), sizes: '256x256', type: 'image/png' }]
    },
    workbox: {
      // Validation builds must not rewrite the tracked static/sw.js source.
      ...(process.env.ABS_BUILD_SW_DEST ? { swDest: process.env.ABS_BUILD_SW_DEST } : {}),
      offline: false,
      cacheAssets: false,
      preCaching: [],
      runtimeCaching: []
    }
  },

  // Build Configuration: https://go.nuxtjs.dev/config-build
  build: {
    transpile: ['tinyld'],
    extend(config) {
      // Webpack 4 does not resolve package export subpaths and otherwise parses WASM as a module.
      config.resolve.alias['tinyld/light$'] = join(__dirname, 'node_modules/tinyld/dist/tinyld.light.browser.js')
      config.module.rules.push({ resourceQuery: /epub-tts-binary/, type: 'javascript/auto' })
    }
  },
  watchers: {
    webpack: {
      aggregateTimeout: 300,
      poll: 1000
    }
  },
  server: {
    port: process.env.NODE_ENV === 'production' ? 80 : 3000,
    host: '0.0.0.0'
  },

  /**
   * Temporary workaround for @nuxt-community/tailwindcss-module.
   *
   * Reported: 2022-05-23
   * See: [Issue tracker](https://github.com/nuxt-community/tailwindcss-module/issues/480)
   */
  devServerHandlers: [],

  ignore: ['**/*.test.*', '**/*.cy.*']
}
