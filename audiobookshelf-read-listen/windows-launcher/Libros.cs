using System;
using System.IO;
using System.Management.Automation;
using System.Management.Automation.Runspaces;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Libros")]
[assembly: AssemblyDescription("Libros")]
[assembly: AssemblyProduct("Libros")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string script = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "audiobookshelf-read-listen", "Start-ReadListen.ps1");
            if (!File.Exists(script))
            {
                throw new FileNotFoundException("No se encontró el lanzador del servidor.", script);
            }

            Environment.SetEnvironmentVariable("ABS_LIBROS_HOST", "1", EnvironmentVariableTarget.Process);
            Environment.SetEnvironmentVariable("PSExecutionPolicyPreference", "Bypass", EnvironmentVariableTarget.Process);
            using (Runspace runspace = RunspaceFactory.CreateRunspace())
            {
                runspace.ApartmentState = ApartmentState.STA;
                runspace.ThreadOptions = PSThreadOptions.UseCurrentThread;
                runspace.Open();
                Runspace.DefaultRunspace = runspace;

                using (PowerShell shell = PowerShell.Create())
                {
                    shell.Runspace = runspace;
                    shell.AddCommand(script).AddParameter("Tray");
                    if (Array.IndexOf(args, "--open") >= 0)
                    {
                        shell.AddParameter("Open");
                    }

                    shell.Invoke();
                    if (shell.HadErrors && shell.Streams.Error.Count > 0)
                    {
                        throw new InvalidOperationException(shell.Streams.Error[0].ToString());
                    }
                }
            }

            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "Libros", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
