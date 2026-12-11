using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

internal static class Setup
{
    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            if (args.Length == 2 && args[0] == "--extract-only")
            {
                Extract(args[1]);
                return 0;
            }

            var home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AICEdge");
            var runtime = Path.Combine(home, "runtime-" + Guid.NewGuid().ToString("N"));
            Extract(runtime);
            var launcher = Path.Combine(runtime, "AIC-Edge.exe");
            if (!File.Exists(launcher))
                throw new Exception("AIC-Edge.exe missing from installer payload. Rebuild the Setup package.");
            var reconfigureArgs = "--reconfigure";
            var programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            var shellType = Type.GetTypeFromProgID("WScript.Shell", true);
            dynamic shell = Activator.CreateInstance(shellType);
            var iconPath = Path.Combine(runtime, "aic-edge.ico");
            dynamic shortcut = shell.CreateShortcut(Path.Combine(programs, "AIC Edge.lnk"));
            shortcut.TargetPath = launcher;
            shortcut.WorkingDirectory = runtime;
            if (File.Exists(iconPath)) shortcut.IconLocation = iconPath;
            shortcut.Save();
            dynamic setupShortcut = shell.CreateShortcut(Path.Combine(programs, "AIC Edge Reconfigure.lnk"));
            setupShortcut.TargetPath = launcher;
            setupShortcut.Arguments = reconfigureArgs;
            setupShortcut.WorkingDirectory = runtime;
            if (File.Exists(iconPath)) setupShortcut.IconLocation = iconPath;
            setupShortcut.Save();

            var answer = MessageBox.Show(
                "Install complete. Open AIC Edge now?\nFirst launch shows a small setup window for admin URL and token.\nThe edge then stays in the system tray.",
                "AIC Edge",
                MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (answer == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(launcher) { WorkingDirectory = runtime, UseShellExecute = true });
            return 0;
        }
        catch (Exception error)
        {
            if (args.Length == 0) MessageBox.Show(error.Message, "AIC Edge install failed", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void Extract(string target)
    {
        Directory.CreateDirectory(target);
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Read))
            zip.ExtractToDirectory(target);
    }
}
