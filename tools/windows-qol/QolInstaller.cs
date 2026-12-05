using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class QolInstaller
{
    private const string Title = "Audiobookshelf QOL Update";
    private const string ServerName = "audiobookshelf.exe";
    private const string BackupName = "audiobookshelf-original-2.38.0.exe";

    [STAThread]
    private static int Main()
    {
        try
        {
            string folder = GetInstallDirectory();
            string server = Path.Combine(folder, ServerName);
            string backup = Path.Combine(folder, BackupName);
            bool restore = File.Exists(backup);
            string question = restore
                ? "Restore the original Audiobookshelf v2.38.0 server?"
                : "Install the QOL update over Audiobookshelf v2.38.0? The original server executable will be backed up.";
            if (MessageBox.Show(question, Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK)
                return 0;

            EnsureClosed();
            if (restore)
                Restore(server, backup);
            else
                Install(folder, server, backup);

            MessageBox.Show(restore ? "Original server restored. You can open Audiobookshelf again."
                                    : "Update installed. Open Audiobookshelf again and reload the web app.",
                            Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string GetInstallDirectory()
    {
        if (!Environment.Is64BitOperatingSystem)
            throw new InvalidOperationException("This update requires 64-bit Windows.");
        using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Audiobookshelf"))
        {
            string version = key == null ? null : key.GetValue("AppVersion") as string;
            string folder = key == null ? null : key.GetValue("InstallDir") as string;
            if ((version != "v2.38.0" && version != "2.38.0") || String.IsNullOrWhiteSpace(folder) || !Path.IsPathRooted(folder))
                throw new InvalidOperationException("Install Audiobookshelf for Windows v2.38.0 using the official installer first.");
            folder = Path.GetFullPath(folder);
            if (!File.Exists(Path.Combine(folder, ServerName)) || !File.Exists(Path.Combine(folder, "AudiobookshelfTray.exe")))
                throw new InvalidOperationException("The standard Audiobookshelf server and tray executables were not found.");
            return folder;
        }
    }

    private static void EnsureClosed()
    {
        foreach (string name in new[] { "AudiobookshelfTray", "audiobookshelf" })
        {
            Process[] processes = Process.GetProcessesByName(name);
            try
            {
                if (processes.Length > 0)
                    throw new InvalidOperationException("Exit Audiobookshelf from the Windows notification area and run this updater again.");
            }
            finally
            {
                foreach (Process process in processes)
                    process.Dispose();
            }
        }
    }

    internal static void Install(string folder, string server, string backup)
    {
        if (File.Exists(backup))
            throw new IOException("An original-server backup already exists.");
        string incomingServer = Path.Combine(folder, ".qol-server-" + Guid.NewGuid().ToString("N"));
        try
        {
            using (Stream asset = OpenResource("QolServer"))
            using (FileStream output = new FileStream(incomingServer, FileMode.CreateNew))
                asset.CopyTo(output);
            InstallGraphWorker(folder);
            File.Replace(incomingServer, server, backup);
        }
        finally
        {
            if (File.Exists(incomingServer))
                File.Delete(incomingServer);
        }
    }

    internal static void Restore(string server, string backup)
    {
        File.Replace(backup, server, null);
    }

    private static Stream OpenResource(string name)
    {
        Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if (stream == null)
            throw new InvalidDataException("The update payload is incomplete.");
        return stream;
    }

    private static void InstallGraphWorker(string folder)
    {
        string graph = Path.Combine(folder, "graphrag");
        if (Directory.Exists(graph))
            return;

        string incomingGraph = Path.Combine(folder, ".qol-graph-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(incomingGraph);
        try
        {
            using (Stream asset = OpenResource("QolGraphWorker"))
            using (ZipArchive zip = new ZipArchive(asset, ZipArchiveMode.Read))
            {
                foreach (ZipArchiveEntry entry in zip.Entries)
                {
                    if (entry.Name.Length == 0 || entry.Name != entry.FullName || entry.Name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || entry.Name == "." || entry.Name == "..")
                        throw new InvalidDataException("Unexpected GraphRAG payload path.");
                    string destination = Path.Combine(incomingGraph, entry.Name);
                    using (Stream input = entry.Open())
                    using (FileStream output = new FileStream(destination, FileMode.CreateNew))
                        input.CopyTo(output);
                }
            }
            Directory.Move(incomingGraph, graph);
        }
        finally
        {
            if (Directory.Exists(incomingGraph))
            {
                foreach (string file in Directory.GetFiles(incomingGraph))
                    File.Delete(file);
                Directory.Delete(incomingGraph);
            }
        }
    }
}
