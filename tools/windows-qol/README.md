# Windows x64 update for Audiobookshelf v2.38.0

Install the official Windows v2.38.0 release first. Back up your Audiobookshelf data from the web interface. Exit Audiobookshelf using the notification area, run the updater, then open Audiobookshelf again and reload the browser. The updater uses the current Windows user's Audiobookshelf registry entry. It saves the original server executable beside the replacement and leaves the tray application and library data in place.

Run the same updater again with Audiobookshelf closed to restore the original server executable. Optional GraphRAG support files can remain on disk. The update does not install Alexa, the alternative Libros tray application, Ollama, Python, or NVIDIA runtimes.

## Building

Use a disposable copy of the application source. Run `node tools/windows-qol/prepare-server.cjs <copy>` from the repository root. This removes the Alexa routes from the installer variant and sets the original Windows URL base. The tool also configures the packaged build to locate the GraphRAG worker and to launch the GPU worker host.

1. Install the server and client dependencies with `npm ci` in their respective directories. Set `CYPRESS_INSTALL_BINARY=0` for the client.
2. Set `ROUTER_BASE_PATH=/` and run `npm run generate` from the copied client folder. Run `npm run build:server` from the server folder.
3. From the copied server folder, build the replacement with `npm exec --package=@yao-pkg/pkg@6.26.3 -- pkg --config package.json -t node24-win-x64 -o audiobookshelf.exe dist-server/index.js`.
4. Zip the files `worker.py`, `export_graph.py`, `graph_config.py`, `requirements.txt`, `Install-GraphRAG.ps1` and `README.md` from the `graphrag` directory without their parent directory.
5. Compile `QolInstaller.cs` with the Windows .NET Framework 4.x compiler. Use `/target:winexe /platform:x64`, reference `System.Windows.Forms.dll` and `System.IO.Compression.dll`, and embed the server and worker ZIP with `/resource:audiobookshelf.exe,QolServer /resource:GraphWorker.zip,QolGraphWorker`.

Ollama and GraphRAG are optional. If using GraphRAG, supply the actual EPUB index directory to `Install-GraphRAG.ps1 -IndexDirectory`; the copied installer script's default path reflects the original development setup.
