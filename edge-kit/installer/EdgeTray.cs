using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

/// <summary>
/// Minimal tray host for the edge worker. Not a business desktop app:
/// configure URL/token, start worker.cjs without a console, show online/offline.
/// </summary>
internal static class EdgeTray
{
    private static readonly string Home = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AICEdge");
    private static readonly string Runtime = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
    private static readonly string Node = Path.Combine(Runtime, "node.exe");
    private static readonly string Worker = Path.Combine(Runtime, "worker.cjs");
    private static readonly string Enroll = Path.Combine(Runtime, "edge-enroll.mjs");
    private static readonly string EnvPath = Path.Combine(Home, ".env");
    private static readonly string LogPath = Path.Combine(Home, "logs", "tray-worker.log");
    private static Mutex Single;
    private static NotifyIcon _tray;
    private static Process _worker;
    private static System.Windows.Forms.Timer _timer;
    private static string _status = "starting";
    private static string _apiBase = "";
    private static bool _exiting;

    [STAThread]
    private static void Main(string[] args)
    {
        bool createdNew;
        Single = new Mutex(true, @"Local\AICEdgeTray", out createdNew);
        var forceConfigure = args != null && args.Length > 0
            && string.Equals(args[0], "--reconfigure", StringComparison.OrdinalIgnoreCase);
        if (!createdNew)
        {
            MessageBox.Show(
                forceConfigure
                    ? "AIC Edge is already running. Use the tray menu: Reconfigure."
                    : "AIC Edge is already running in the tray.",
                "AIC Edge",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Directory.CreateDirectory(Home);
        Directory.CreateDirectory(Path.Combine(Home, "logs"));
        Directory.CreateDirectory(Path.Combine(Home, "chrome-profile"));

        var appIcon = LoadAppIcon();
        _tray = new NotifyIcon
        {
            Icon = appIcon,
            Visible = true,
            Text = "AIC Edge",
        };
        _tray.ContextMenuStrip = BuildMenu();
        _tray.DoubleClick += (_, __) => ShowStatusBalloon();

        _timer = new System.Windows.Forms.Timer { Interval = 5000 };
        _timer.Tick += (_, __) => RefreshStatus();
        _timer.Start();

        Application.ApplicationExit += (_, __) => Shutdown(false);

        if (forceConfigure || !ConfigOk())
        {
            if (!RunConfigure(forceConfigure || ConfigOk()))
            {
                Shutdown(true);
                return;
            }
        }
        LoadApiBase();
        if (!StartWorker())
        {
            MessageBox.Show("Failed to start the edge worker. Check logs under %LOCALAPPDATA%\\AICEdge\\logs.",
                "AIC Edge", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
        RefreshStatus();
        Application.Run();
    }

    private static Icon LoadAppIcon()
    {
        var path = Path.Combine(Runtime, "aic-edge.ico");
        if (File.Exists(path))
        {
            try { return new Icon(path, 16, 16); }
            catch { /* fall through */ }
        }
        return SystemIcons.Application;
    }

    private static ContextMenuStrip BuildMenu()
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Status", null, (_, __) => ShowStatusBalloon());
        menu.Items.Add("Open admin", null, (_, __) => OpenAdmin());
        menu.Items.Add("Reconfigure", null, (_, __) =>
        {
            StopWorker();
            if (RunConfigure(true))
            {
                LoadApiBase();
                StartWorker();
                RefreshStatus();
            }
            else if (ConfigOk())
            {
                StartWorker();
            }
        });
        menu.Items.Add("Open log folder", null, (_, __) =>
        {
            Directory.CreateDirectory(Path.Combine(Home, "logs"));
            Process.Start(new ProcessStartInfo("explorer.exe", Path.Combine(Home, "logs")) { UseShellExecute = true });
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit", null, (_, __) =>
        {
            _exiting = true;
            Shutdown(true);
        });
        return menu;
    }

    private static void ShowStatusBalloon()
    {
        var tip = "Status: " + _status + "\nHome: " + Home;
        if (!string.IsNullOrEmpty(_apiBase)) tip += "\nCloud: " + _apiBase;
        _tray.BalloonTipTitle = "AIC Edge";
        _tray.BalloonTipText = tip;
        _tray.ShowBalloonTip(4000);
    }

    private static void OpenAdmin()
    {
        LoadApiBase();
        var url = string.IsNullOrEmpty(_apiBase) ? "" : _apiBase.TrimEnd('/');
        if (string.IsNullOrEmpty(url))
        {
            MessageBox.Show("Configure the admin URL first.", "AIC Edge",
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
    }

    private static bool ConfigOk()
    {
        if (!File.Exists(EnvPath)) return false;
        var text = File.ReadAllText(EnvPath, Encoding.UTF8);
        var api = EnvValue(text, "EDGE_API_BASE");
        var token = EnvValue(text, "EDGE_WORKER_TOKEN");
        if (string.IsNullOrWhiteSpace(api) || !Regex.IsMatch(api, @"^https?://", RegexOptions.IgnoreCase)) return false;
        return token.Length >= 20;
    }

    private static void LoadApiBase()
    {
        if (!File.Exists(EnvPath)) { _apiBase = ""; return; }
        _apiBase = EnvValue(File.ReadAllText(EnvPath, Encoding.UTF8), "EDGE_API_BASE").TrimEnd('/');
    }

    private static string EnvValue(string text, string key)
    {
        var match = Regex.Match(text, "^" + Regex.Escape(key) + "=(.*)$", RegexOptions.Multiline);
        return match.Success ? match.Groups[1].Value.Trim() : "";
    }

    private static bool RunConfigure(bool force)
    {
        using (var form = new ConfigureForm(_apiBase))
        {
            if (form.ShowDialog() != DialogResult.OK) return false;
            try
            {
                Directory.CreateDirectory(Home);
                if (force && File.Exists(EnvPath)) File.Delete(EnvPath);
                if (!File.Exists(Node) || !File.Exists(Enroll))
                    throw new Exception("Installer files missing (node.exe / edge-enroll.mjs). Reinstall AIC Edge.");

                var psi = new ProcessStartInfo
                {
                    FileName = Node,
                    Arguments = "\"" + Enroll + "\"",
                    WorkingDirectory = Home,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                psi.EnvironmentVariables["EDGE_HOME"] = Home;
                psi.EnvironmentVariables["EDGE_API_BASE"] = form.ApiBase;
                psi.EnvironmentVariables["EDGE_REGISTRATION_TOKEN"] = form.Token;
                psi.EnvironmentVariables["EDGE_CHROME_PROFILE"] = Path.Combine(Home, "chrome-profile");

                using (var proc = Process.Start(psi))
                {
                    var stdout = proc.StandardOutput.ReadToEnd();
                    var stderr = proc.StandardError.ReadToEnd();
                    proc.WaitForExit(120000);
                    if (proc.ExitCode != 0 || !ConfigOk())
                    {
                        var detail = (stdout + "\n" + stderr).Trim();
                        if (detail.Length > 1200) detail = detail.Substring(detail.Length - 1200);
                        throw new Exception(string.IsNullOrWhiteSpace(detail)
                            ? "Registration failed. Issue a new one-time token in Admin - Edge."
                            : detail);
                    }
                }
                _apiBase = form.ApiBase;
                MessageBox.Show("Paired successfully.\n" + EnvPath, "AIC Edge",
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
                return true;
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, "AIC Edge pairing failed",
                    MessageBoxButtons.OK, MessageBoxIcon.Error);
                return false;
            }
        }
    }

    private static bool StartWorker()
    {
        StopWorker();
        if (!File.Exists(Node) || !File.Exists(Worker)) return false;
        Directory.CreateDirectory(Path.GetDirectoryName(LogPath));
        var psi = new ProcessStartInfo
        {
            FileName = Node,
            Arguments = "\"" + Worker + "\"",
            WorkingDirectory = Home,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        psi.EnvironmentVariables["EDGE_HOME"] = Home;
        _worker = new Process { StartInfo = psi, EnableRaisingEvents = true };
        _worker.OutputDataReceived += (_, e) => AppendLog(e.Data);
        _worker.ErrorDataReceived += (_, e) => AppendLog(e.Data);
        _worker.Exited += (_, __) =>
        {
            if (_exiting) return;
            var code = _worker != null && _worker.HasExited ? _worker.ExitCode : -1;
            _status = "worker exited " + code;
            UpdateTrayText();
            if (code == 78)
            {
                _tray.BalloonTipTitle = "AIC Edge";
                _tray.BalloonTipText = "Cloud rejected the worker token. Use tray menu: Reconfigure.";
                _tray.ShowBalloonTip(8000);
            }
        };
        if (!_worker.Start()) return false;
        _worker.BeginOutputReadLine();
        _worker.BeginErrorReadLine();
        _status = "worker starting";
        UpdateTrayText();
        return true;
    }

    private static void StopWorker()
    {
        try
        {
            if (_worker == null) return;
            if (!_worker.HasExited)
            {
                _worker.Kill();
                _worker.WaitForExit(5000);
            }
        }
        catch { /* ignore */ }
        finally
        {
            try
            {
                if (_worker != null) _worker.Dispose();
            }
            catch { /* ignore */ }
            _worker = null;
        }
    }

    private static void AppendLog(string line)
    {
        if (string.IsNullOrEmpty(line)) return;
        try { File.AppendAllText(LogPath, DateTime.Now.ToString("s") + " " + line + Environment.NewLine, Encoding.UTF8); }
        catch { /* ignore */ }
    }

    private static void RefreshStatus()
    {
        try
        {
            if (_worker == null || _worker.HasExited)
            {
                _status = "offline";
                UpdateTrayText();
                return;
            }
            using (var client = new WebClient())
            {
                client.Encoding = Encoding.UTF8;
                var json = client.DownloadString("http://127.0.0.1:3920/");
                _status = json.IndexOf("rpa-worker", StringComparison.OrdinalIgnoreCase) >= 0 ? "online" : "running";
            }
        }
        catch
        {
            _status = (_worker != null && !_worker.HasExited) ? "starting" : "offline";
        }
        UpdateTrayText();
    }

    private static void UpdateTrayText()
    {
        var text = "AIC Edge - " + _status;
        if (text.Length > 63) text = text.Substring(0, 63);
        _tray.Text = text;
    }

    private static void Shutdown(bool exitApp)
    {
        try
        {
            if (_timer != null) _timer.Stop();
        }
        catch { /* ignore */ }
        StopWorker();
        if (_tray != null)
        {
            _tray.Visible = false;
            _tray.Dispose();
            _tray = null;
        }
        try { Single.ReleaseMutex(); } catch { /* ignore */ }
        if (exitApp) Application.Exit();
    }

    private sealed class ConfigureForm : Form
    {
        private readonly TextBox _api;
        private readonly TextBox _token;
        public string ApiBase { get; private set; }
        public string Token { get; private set; }

        public ConfigureForm(string currentApi)
        {
            Text = "AIC Edge setup";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(480, 200);
            Font = new Font("Segoe UI", 9F);
            var iconPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/'), "aic-edge.ico");
            if (File.Exists(iconPath))
            {
                try { Icon = new Icon(iconPath, 32, 32); }
                catch { /* keep default */ }
            }

            var tip = new Label
            {
                AutoSize = false,
                Location = new Point(16, 12),
                Size = new Size(448, 36),
                Text = "Enter admin URL and a one-time registration token from Admin - Edge.",
            };
            Controls.Add(tip);

            Controls.Add(new Label { Text = "Admin URL", Location = new Point(16, 56), AutoSize = true });
            _api = new TextBox
            {
                Location = new Point(16, 76),
                Width = 448,
                Text = string.IsNullOrEmpty(currentApi) ? "http://" : currentApi.TrimEnd('/') + "/",
            };
            Controls.Add(_api);

            Controls.Add(new Label { Text = "Registration token", Location = new Point(16, 110), AutoSize = true });
            _token = new TextBox { Location = new Point(16, 130), Width = 448 };
            Controls.Add(_token);

            var ok = new Button { Text = "Save", DialogResult = DialogResult.None, Location = new Point(280, 164), Width = 88 };
            var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Location = new Point(376, 164), Width = 88 };
            ok.Click += (_, __) =>
            {
                try
                {
                    var url = new Uri(_api.Text.Trim());
                    if (url.Scheme != "http" && url.Scheme != "https") throw new Exception("URL must be http(s).");
                    if (!string.IsNullOrEmpty(url.UserInfo) || !string.IsNullOrEmpty(url.Query) || !string.IsNullOrEmpty(url.Fragment))
                        throw new Exception("Use the admin root URL only, e.g. http://host/");
                    if (url.AbsolutePath != "/" && url.AbsolutePath != "")
                        throw new Exception("Use the admin root URL only, e.g. http://host/");
                    var token = _token.Text.Trim();
                    if (token.Length < 20) throw new Exception("Token looks too short.");
                    ApiBase = url.GetLeftPart(UriPartial.Authority);
                    Token = token;
                    DialogResult = DialogResult.OK;
                    Close();
                }
                catch (Exception ex)
                {
                    MessageBox.Show(ex.Message, "AIC Edge", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
            };
            Controls.Add(ok);
            Controls.Add(cancel);
            AcceptButton = ok;
            CancelButton = cancel;
        }
    }
}
