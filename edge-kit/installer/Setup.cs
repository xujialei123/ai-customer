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
            var launcher = Path.Combine(runtime, "start.cmd");
            var reconfigure = Path.Combine(runtime, "reconfigure.cmd");
            var programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
            var shellType = Type.GetTypeFromProgID("WScript.Shell", true);
            dynamic shell = Activator.CreateInstance(shellType);
            dynamic shortcut = shell.CreateShortcut(Path.Combine(programs, "AIC Edge.lnk"));
            shortcut.TargetPath = launcher;
            shortcut.WorkingDirectory = runtime;
            shortcut.Save();
            dynamic setupShortcut = shell.CreateShortcut(Path.Combine(programs, "AIC Edge Reconfigure.lnk"));
            setupShortcut.TargetPath = reconfigure;
            setupShortcut.WorkingDirectory = runtime;
            setupShortcut.Save();

            var answer = MessageBox.Show(
                "Install complete. Open AIC Edge now?\nFirst launch asks for admin URL and registration token.",
                "AIC Edge",
                MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (answer == DialogResult.Yes)
                Process.Start(new ProcessStartInfo(launcher) { WorkingDirectory = runtime, UseShellExecute = true });
            return 0;
        }
        catch (Exception error)
        {
            if (args.Length == 0) MessageBox.Show(error.Message, "AIC Edge 安装失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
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
