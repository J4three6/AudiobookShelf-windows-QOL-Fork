# Actualizar Libros (Read & Listen) con Git y GitHub

> Guía para el dueño del servidor (en español porque la lee una persona, no el código).
> A partir de ahora **las actualizaciones llegan solo por GitHub**: repositorio privado
> <https://github.com/UTMVH/read-listen>, rama `main`.

Comandos para **PowerShell** en Windows. Donde dice `<CARPETA>` va la carpeta donde está
`Libros.exe` (por ejemplo `E:\Libros`).

---

## 0. Una sola vez: preparar la PC

1. **Acepta la invitación** al repositorio: entra a <https://github.com/UTMVH/read-listen/invitations>
   con tu cuenta `J4three6` (también te llegó por correo).
2. **Instala Git para Windows** si no lo tienes: <https://git-scm.com/download/win>
   (opciones por defecto). Comprueba en PowerShell:
   ```powershell
   git --version
   node --version   # debe ser 24.x, el mismo que ya usa Libros
   ```
3. **Dile a Git quién eres** (aparece en tus cambios):
   ```powershell
   git config --global user.name "Tu Nombre"
   git config --global user.email "tu-correo@ejemplo.com"
   ```
   La primera vez que Git hable con GitHub se abrirá el navegador para iniciar sesión. Acepta.

---

## 1. Una sola vez: conectar tu carpeta actual con GitHub

Tu carpeta ya tiene todo instalado (del zip). Solo hay que convertirla en una copia del repositorio
**sin tocar tus datos**.

1. **Cierra Libros**: icono de la bandeja → Salir.
2. **Respaldo** (por si acaso): copia a otro disco la carpeta `Data` (y `Data-Read-Listen` si existe).
   Git **nunca** sube ni borra esas carpetas (están excluidas en `.gitignore`), pero mejor prevenir.
3. Si dentro de `audiobookshelf-read-listen` hay una carpeta oculta `.git` (era del actualizador viejo),
   renómbrala para que no choque con la nueva:
   ```powershell
   cd <CARPETA>
   if (Test-Path audiobookshelf-read-listen\.git) { Rename-Item audiobookshelf-read-listen\.git .git-upstream-viejo }
   ```
4. Conecta la carpeta con GitHub y deja los archivos igual que en `main`:
   ```powershell
   cd <CARPETA>
   git init -b main
   git remote add origin https://github.com/UTMVH/read-listen.git
   git fetch origin
   git reset --hard origin/main
   git branch --set-upstream-to=origin/main main
   ```
   `reset --hard` solo reemplaza archivos de código que están en GitHub. **No toca** `Data`,
   `node_modules`, `windows-runtime`, `Libros.exe` ni los compilados.
5. Revisa que quedó limpio:
   ```powershell
   git status   # debe decir: "nothing to commit, working tree clean"
   ```
   Si solo aparece `LEEME-ACTUALIZACION.txt` (venía en el zip), bórralo: estas instrucciones lo reemplazan.
   ```powershell
   Remove-Item LEEME-ACTUALIZACION.txt
   ```
6. Sigue con el paso **2.3 – 2.6** (compilar), porque `main` puede traer cambios más nuevos que el zip.

---

## 2. Cada vez que haya una actualización

1. **Cierra Libros** (bandeja → Salir). Hace falta porque se reinstalan librerías que el servidor tiene abiertas.
2. **Descarga los cambios**:
   ```powershell
   cd <CARPETA>
   git pull
   ```
3. **Compila el servidor**:
   ```powershell
   cd <CARPETA>\audiobookshelf-read-listen
   npm ci
   npm run build:server
   ```
4. **Compila la interfaz web** (tarda unos minutos):
   ```powershell
   cd <CARPETA>\audiobookshelf-read-listen\client
   $env:CYPRESS_INSTALL_BINARY = '0'
   $env:ABS_GENERATE_DIR = 'dist-prefixed'
   npm ci
   npm run generate
   Remove-Item Env:ABS_GENERATE_DIR
   ```
   Se genera en `client\dist-prefixed`. Al abrir Libros se instala sola y la anterior queda respaldada
   en `client\dist-root-XXXX`.
5. **Abre `Libros.exe`.**
6. En el navegador recarga con **Ctrl+F5** (en el celular cierra y abre la app).

> ¿Algo falló? Lee el error. Si `npm ci` falla, revisa que Libros esté cerrado (que no quede
> `node.exe` en el Administrador de tareas) y vuelve a intentar.

### Volver a la versión anterior

```powershell
cd <CARPETA>
git log --oneline -5           # elige el código de la versión buena, por ejemplo a1b2c3d
git reset --hard a1b2c3d
```
Después repite los pasos **2.3 – 2.5**. Cuando quieras volver a lo más nuevo: `git reset --hard origin/main`.

---

## 3. Si tú (o Codex) hacen cambios

### Publicar con doble clic

Abre **`Subir-Cambios.bat`**, junto a `Libros.exe`. Detecta los cambios locales de codigo y
documentacion, ejecuta las pruebas y ESLint, compila la interfaz en una carpeta temporal, crea una
rama, guarda un commit, lo sube y crea un Pull Request hacia `main`. Solicita la integracion respetando
las comprobaciones y aprobaciones de GitHub. No crea tags ni releases y no cambia la version de Audiobookshelf.

La primera vez instala **GitHub CLI** mediante `winget` si falta, y te pide iniciar sesion en el
navegador. Debes usar una cuenta con permisos para escribir e integrar PR en
`UTMVH/read-listen`. Los paquetes de desarrollo del servidor y del cliente deben estar instalados.

Para revisar que archivos detectaria sin subir nada: `Subir-Cambios.bat -Check`.
Para ejecutar tambien las pruebas y la compilacion sin crear commits: `Subir-Cambios.bat -Validate`.
La compilacion de comprobacion genera su service worker dentro de la carpeta temporal para no
modificar `client/static/sw.js` ni provocar una falsa alerta de ediciones durante la validacion.
No publiques mientras sigues editando. El script muestra la lista antes de validar y aborta si
detecta archivos privados, conflictos o errores. La deteccion de credenciales conocidas no reemplaza
una revision del codigo: no guardes claves en archivos fuente.

Si GitHub exige una aprobacion, o no permite auto-merge con tus permisos, el PR queda pendiente.
Tras resolverlo, vuelve a hacer doble clic: reanuda la misma subida desde `.commit-local`, sin
duplicar el commit. No borres esa carpeta durante una subida pendiente. Si no hay cambios,
no genera un commit vacio. El proceso no reinicia tu servidor local.

### Publicar manualmente

Nunca trabajes directo en `main`. Usa una rama y un Pull Request:

```powershell
cd <CARPETA>
git switch main
git pull
git switch -c feat/descripcion-corta      # rama nueva
# ... editar / pedirle a Codex los cambios ...
git status                                # revisa qué cambió
git add -A
git commit -m "feat: descripción corta del cambio"
git push -u origin feat/descripcion-corta
```

Luego abre el Pull Request en GitHub (aparece un botón amarillo "Compare & pull request").
Cuando esté aprobado y mezclado en `main`, actualiza con la sección **2**.

**Codex:** ábrelo en `<CARPETA>` (no dentro de `audiobookshelf-read-listen`) para que lea `AGENTS.md`,
que tiene las buenas prácticas y antipatrones del proyecto. Antes de subir, que corra las pruebas:
```powershell
cd <CARPETA>\audiobookshelf-read-listen
npm test
npx eslint server test
```

### Qué nunca se sube

`Data\`, `Data-Read-Listen\` (usuarios, progreso, credenciales de Alexa), `node_modules\`, compilados,
`.exe` y `.dll`. Ya están en `.gitignore`; si `git status` muestra algo de eso, **no lo agregues** y avisa.

---

## 4. Ollama (para "Preguntar")

En la PC del servidor, una sola vez:
```powershell
ollama pull qwen3:4b
```
El modelo se puede cambiar en Configuración → "Búsqueda de EPUB por significado" →
"Modelo que redacta las respuestas".

---

## 5. Actualizaciones de Audiobookshelf original

El actualizador automático viejo (`Update-ReadListen.ps1`, apagado con `"automatic": false`) ya no se usa.
Las versiones nuevas de Audiobookshelf se integran **en GitHub** (en una rama + Pull Request) y te llegan
con `git pull` como cualquier otra actualización.

## 6. Standard GraphRAG y FastGraphRAG (opcional)

Se necesita Python 3.12, Ollama y un modelo de conversación instalado. En PowerShell, desde
`<CARPETA>\audiobookshelf-read-listen`, ejecuta una vez:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\graphrag\Install-GraphRAG.ps1 -IndexDirectory 'E:\Libros\indexado'
```

Instala el paquete oficial GraphRAG 3.3.0 y los analizadores de español e inglés dentro de
`E:\Libros\indexado\graphrag-runtime`. El parámetro debe coincidir con la carpeta de indexado de
WindowsSettings.json. Los modelos de Ollama permanecen en la carpeta habitual de Ollama.

Reinicia Libros y abre Configuración → Búsqueda de EPUB por significado → **Método de búsqueda
inteligente**. Elige búsqueda por pasajes, Standard GraphRAG o FastGraphRAG y pulsa Guardar.
Standard extracts relationships with AI; Fast combines language analysis and AI. Both use the
independent `qwen3:8b` indexing model with thinking disabled. Saving the method queues existing
books; indexing runs in the background and respects the pause button. The web model selector
controls answers only and changing it does not reindex books.

Mientras un grafo no esté listo, se conserva la búsqueda por pasajes y se indica en la respuesta.
Cambiar de método conserva los índices anteriores. Fast está preparado para español e inglés;
para otros idiomas conserva el método por pasajes o usa Standard. Los resultados siguen citando
pasajes originales del EPUB. No se envían los libros a servicios externos.

Los índices se separan dentro de `indexado\graphrag\standard` y `indexado\graphrag\fast`. Si un libro
falla, revisa `worker-error.log` y la subcarpeta `logs` de su índice; pulsa Indexar para reintentar.
No se suben índices ni entornos Python con `Subir-Cambios.bat`.

Model roles (ADR 0006): embeddings use `qwen3-embedding:4b`; graph indexing uses `qwen3:8b`;
answers use the web-selected model, with `gpt-oss:20b` as the default for new settings. Existing
saved answer choices are retained: select GPT-OSS explicitly in settings when desired. All models
must already be installed in local Ollama. Optional server environment variables
`ABS_EPUB_EMBEDDING_MODEL` and `ABS_EPUB_GRAPH_MODEL` override the first two roles after restart.
Changing from the old 0.6b embedding model requires rebuilding vectors once. The pause remains
in effect after the update; resume only when ready. Changing only the answering model subsequently
reuses the indices. GPT-OSS answers request medium reasoning with a larger generation/context budget.

Pruebas del adaptador (sin Ollama real):

```powershell
& 'E:\Libros\indexado\graphrag-runtime\Scripts\python.exe' -B -m unittest discover -s graphrag -p 'test_*.py'
```

## 7. Two NVIDIA GPUs for indexing (optional)

After updating and building server/client, double-click `Activar-Dos-GPU.bat` at the repository root
on the server PC. It uses installed Ollama, `OLLAMA_MODELS`/`OLLAMA_HOST`, the index directory from
`WindowsSettings.json`, and detected GPU UUIDs. It creates `gpu-workers.json` under the index root;
restart Libros to activate. Models must already be installed. Existing config files are not replaced.
If the shell environment points to an empty store, supply `--models-directory "E:\Ollama Models\models"`
to the batch file (the actual shared store on this PC), or edit that path in the machine config.

The preset reserves local ports 13001 and 13002 for separate GPU workers and leaves primary Ollama
intact (13000 on this PC). Edit the JSON if these ports are occupied. Worker logs are under
`indexado\gpu-workers\logs`. Do not commit the machine config, logs or generated indices.

Settings show both active books. Completed indices and the saved pause state are retained. Queries
temporarily release indexing VRAM; background indexing resumes afterward. The large answer model
therefore reloads when needed. Fast NLP still uses CPU, and the last book may only use one GPU.
To return to one worker, set `"enabled": false` in the machine config and restart Libros. No files
need to be deleted and changing parallelism does not require rebuilding indices.
