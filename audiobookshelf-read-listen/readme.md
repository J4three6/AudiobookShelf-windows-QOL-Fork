<br />
<div align="center">
   <img alt="Banner de Audiobookshelf" src="https://github.com/advplyr/audiobookshelf/raw/master/images/banner.svg" width="600">

  <p align="center">
    <br />
    <a href="https://audiobookshelf.org/docs">Documentación</a>
    ·
    <a href="https://audiobookshelf.org/support">Soporte</a>
    ·
    <a href="https://audiobooks.dev/">Demo</a>
  </p>
</div>

## ⚠️ Nota del proyecto original sobre v2.38.0. El equipo estaba migrando la interfaz de Vue a React y había pausado la revisión de contribuciones a la interfaz de Vue.

# Acerca de Audiobookshelf

Audiobookshelf es un servidor de audiolibros y pódcasts que puedes alojar por tu cuenta.

### Funciones

- Software **de código abierto**, incluida la [aplicación para Android e iOS](https://github.com/advplyr/audiobookshelf-app) _(en beta)_
- Reproduce en streaming todos los formatos de audio compatibles
- Busca y añade pódcasts con descarga automática de episodios
- Admite varios usuarios con permisos personalizados
- Guarda el avance de cada usuario y lo sincroniza entre dispositivos
- Detecta cambios en la biblioteca de forma automática
- Carga libros y pódcasts en lote arrastrando carpetas
- Respalda los metadatos y permite copias automáticas diarias
- Aplicación web progresiva (PWA)
- Admite Chromecast en la aplicación web y en Android
- Obtiene metadatos y portadas de varias fuentes
- Editor y búsqueda de capítulos mediante [la API de Audnexus](https://audnex.us/)
- Une varios archivos de audio en un solo M4B
- Incorpora metadatos y portadas en los archivos de audio
- Lector de libros electrónicos y compatibilidad básica
  - Epub, pdf, cbr, cbz
  - Envía libros electrónicos a un dispositivo como Kindle
- Ofrece canales RSS para pódcasts y audiolibros

¿Buscas una función? [Sugiérela](https://github.com/advplyr/audiobookshelf/issues/new/choose)

Únete a [Discord](https://discord.gg/HQgCbd6E75)

### Demo

Prueba la [demostración del cliente web](https://audiobooks.dev/). Gracias por alojarla, [@Vito0912](https://github.com/Vito0912).

Usuario y contraseña `demo`/`demo` (cuenta de usuario)

### Aplicación para Android (beta)

Pruébala en [Google Play](https://play.google.com/store/apps/details?id=com.audiobookshelf.app)

### Aplicación para iOS (beta)

En la documentación de v2.38.0, el equipo original indicaba que la beta había alcanzado el límite de 10 000 participantes. Las novedades se publican en Discord.

[Enlace a TestFlight](https://testflight.apple.com/join/wiic7QIW)

<br />

<img alt="Captura de la biblioteca" src="https://github.com/advplyr/audiobookshelf/raw/master/images/DemoLibrary.png" />

<br />

# Organizar tu contenido

#### Audiobookshelf utiliza la estructura y los nombres de tus carpetas.

La [documentación de bibliotecas](https://audiobookshelf.org/docs/category/libraries) explica qué estructuras se admiten, cómo nombrar las carpetas y cómo se usan los metadatos de audio.

<br />

# Instalación

Consulta la [documentación de instalación](https://audiobookshelf.org/docs/category/installation)

<br />

# Configurar un proxy inverso

#### Audiobookshelf requiere una conexión WebSocket.

#### La documentación original de esta versión describe el uso de la subruta `/audiobookshelf`. Consulta la [discusión](https://github.com/advplyr/audiobookshelf/discussions/3535)

Consulta la [documentación del proxy inverso](https://audiobookshelf.org/docs/category/reverse-proxy)

<br />

# Contribuir

Consulta la [guía de contribución](https://audiobookshelf.org/docs/contributing/general/)

### Traducciones

Gracias a [Weblate](https://hosted.weblate.org/engage/audiobookshelf/) por alojar de forma gratuita la plataforma de traducción. Si quieres contribuir, consulta la [guía de traducciones](https://www.audiobookshelf.org/faq#how-do-i-help-with-translations). <a href="https://hosted.weblate.org/engage/audiobookshelf/"> <img src="https://hosted.weblate.org/widget/audiobookshelf/abs-web-client/multi-auto.svg" alt="Estado de las traducciones" /> </a>

<br />

# Ejecutar desde el código fuente

La aplicación está desarrollada con [Node.js](https://nodejs.org/).

### Configurar un contenedor de desarrollo

Puedes usar un contenedor para empezar a desarrollar. Consulta la [introducción a los contenedores de desarrollo en VS Code](https://code.visualstudio.com/docs/devcontainers/containers).

Software necesario

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [VSCode](https://code.visualstudio.com/download)

_También puedes usar otro entorno de contenedores u otro editor. Estas instrucciones cubren Docker y VS Code._

<div>
<details>
<summary>Instalar el software necesario en Windows con <a href=(https://docs.microsoft.com/en-us/windows/package-manager/winget/#production-recommended)>winget</a></summary>

<p>
Necesitas una sesión de PowerShell con winget. Puedes copiar y pegar el bloque siguiente. Si la consola ya está elevada, el control de cuentas de usuario no volverá a pedir permiso durante la instalación.

```PowerShell
winget install -e --id Docker.DockerDesktop; `
winget install -e --id Microsoft.VisualStudioCode
```

</p>
</details>
</div>

<div>
<details>
<summary>Instalar el software necesario en MacOS con <a href=(https://snapcraft.io/)>homebrew</a></summary>

<p>

```sh
brew install --cask docker visual-studio-code
```

</p>
</details>
</div>

<div style="padding-bottom: 1em">
<details>
<summary>Instalar el software necesario en Linux con <a href=(https://brew.sh/)>snap</a></summary>

<p>

```sh
sudo snap install docker; \
sudo snap install code --classic
```

</p>
</details>
</div>

Instala la extensión [Remote Development](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.vscode-remote-extensionpack) en VS Code. Abre la paleta de comandos (`ctrl+shift+p` o `cmd+shift+p`) y selecciona `>Dev Containers: Rebuild and Reopen in Container` para compilar e iniciar el contenedor.

Con el contenedor abierto ya puedes empezar a desarrollar.

### Configurar el entorno manualmente

Para trabajar sin contenedor, instala [Node.js](https://nodejs.org/) (versión 24) y [FFmpeg](https://ffmpeg.org/).

Crea un archivo `dev.js` en la raíz del proyecto para guardar la configuración y las rutas de tu entorno. Hay un ejemplo en `.devcontainer/dev.js`.

Ejecuta estos comandos para compilar el cliente

```sh
npm ci
cd client
npm ci
npm run generate
cd ..
```

### Comandos de desarrollo

Estos comandos funcionan tanto en el contenedor como en un entorno configurado manualmente.

Ejecuta `npm run dev` para compilar e iniciar el servidor con el cliente generado. Los cambios en el servidor lo recompilan y reinician automáticamente. Si cambias el cliente, ejecuta `npm run generate` en `client` y reinicia el servidor. La interfaz usa `localhost:3333` por defecto. Puedes cambiar el puerto en `dev.js`.

Para recargar el cliente automáticamente al editarlo, inicia el servidor y ejecuta `npm run dev` en `client`. Se abrirá una instancia de desarrollo en `localhost:3000`.

En VS Code, puedes generar el cliente con `ctrl+shift+b` o `cmd+shift+b`. Abre el panel de depuración con `ctrl+shift+d` o `cmd+shift+d` para elegir una de estas opciones.

- `Debug server` ejecuta el servidor.
- `Debug client (nuxt)` ejecuta el cliente con recarga automática.
- `Debug server and client (nuxt)` ejecuta ambas opciones.
