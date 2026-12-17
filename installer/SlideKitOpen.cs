// SlideKit 打开器 —— 一个文件同时是安装程序和 .html 的打开程序。
//   直接双击：安装 / 卸载对话框。
//   SlideKitOpen.exe <文件>：SlideKit 工程直接进入编辑器；其他网页交给原来的浏览器。
// 只写当前用户的注册表（HKCU），不需要管理员权限。
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

static class SlideKitOpen
{
    const string Marker = "id=\"slidekit-project-v1\"";
    const string AppKey = @"Software\SlideKit";
    const string ProgId = "SlideKit.HTML";
    const string AppName = "SlideKit 打开器";
    static readonly string InstallDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SlideKit");
    static readonly string InstalledExe = Path.Combine(InstallDir, "SlideKitOpen.exe");

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length > 0 && args[0] == "/uninstall") return Uninstall(true);
        if (args.Length > 0 && args[0] == "/install") return Install(true);
        if (args.Length > 0) return Open(args[0]);
        return Menu();
    }

    /* ---------------- 打开文件 ---------------- */
    static int Open(string path)
    {
        try
        {
            string file = Path.GetFullPath(path);
            bool project = IsProject(file);
            // file:///…#sk-edit 让页面直接打开内置编辑器。
            string target = project ? new Uri(file).AbsoluteUri + "#sk-edit" : file;
            Launch(SavedBrowser(), target);
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show("无法打开文件：" + e.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    // 工程数据在内联的样式和脚本之后，最多读前 8 MB 查找标记。
    static bool IsProject(string file)
    {
        const int limit = 8 * 1024 * 1024;
        using (var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        {
            var buffer = new byte[(int)Math.Min(limit, stream.Length)];
            int read = 0, n;
            while (read < buffer.Length && (n = stream.Read(buffer, read, buffer.Length - read)) > 0) read += n;
            return Encoding.UTF8.GetString(buffer, 0, read).Contains(Marker);
        }
    }

    static string SavedBrowser()
    {
        using (var key = Registry.CurrentUser.OpenSubKey(AppKey))
            return key == null ? null : key.GetValue("Browser") as string;
    }

    static void Launch(string browser, string target)
    {
        if (!string.IsNullOrEmpty(browser) && File.Exists(browser))
            Process.Start(new ProcessStartInfo(browser, "\"" + target + "\"") { UseShellExecute = false });
        else
            Process.Start(new ProcessStartInfo("msedge.exe", "\"" + target + "\"") { UseShellExecute = true });
    }

    /* ---------------- 安装 / 卸载 ---------------- */
    static int Menu()
    {
        bool installed = File.Exists(InstalledExe);
        var answer = MessageBox.Show(installed
            ? "SlideKit 打开器已安装。\n\n是：重新安装（更新）\n否：卸载\n取消：退出"
            : "安装 SlideKit 打开器？\n\n安装后，双击 SlideKit 导出的 HTML 会直接进入编辑器；其他网页仍用你现在的浏览器打开。\n\n不需要管理员权限，可随时卸载。",
            AppName, installed ? MessageBoxButtons.YesNoCancel : MessageBoxButtons.OKCancel, MessageBoxIcon.Question);
        if (answer == DialogResult.Yes || answer == DialogResult.OK) return Install(false);
        if (answer == DialogResult.No) return Uninstall(false);
        return 0;
    }

    // 现在给 .html 用的浏览器 .exe（例如 Chrome），以后普通网页仍交给它。
    static string CurrentBrowser()
    {
        string progId = null;
        using (var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.html\UserChoice"))
            if (key != null) progId = key.GetValue("ProgId") as string;
        if (progId == ProgId) return SavedBrowser();
        foreach (var id in new[] { progId, "ChromeHTML", "MSEdgeHTM", "FirefoxHTML" })
        {
            if (string.IsNullOrEmpty(id)) continue;
            using (var key = Registry.ClassesRoot.OpenSubKey(id + @"\shell\open\command"))
            {
                var command = key == null ? null : key.GetValue("") as string;
                if (string.IsNullOrEmpty(command)) continue;
                var m = Regex.Match(command, "^\\s*\"([^\"]+)\"|^\\s*(\\S+\\.exe)", RegexOptions.IgnoreCase);
                var exe = m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Value;
                if (File.Exists(exe)) return exe;
            }
        }
        return null;
    }

    static int Install(bool quiet)
    {
        try
        {
            string browser = CurrentBrowser();
            Directory.CreateDirectory(InstallDir);
            string self = Process.GetCurrentProcess().MainModule.FileName;
            if (!string.Equals(Path.GetFullPath(self), InstalledExe, StringComparison.OrdinalIgnoreCase))
                File.Copy(self, InstalledExe, true);
            string open = "\"" + InstalledExe + "\" \"%1\"";
            using (var app = Registry.CurrentUser.CreateSubKey(AppKey))
            {
                if (!string.IsNullOrEmpty(browser)) app.SetValue("Browser", browser);
                app.SetValue("InstallDir", InstallDir);
            }
            using (var prog = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + ProgId))
            {
                prog.SetValue("", "HTML 文档（SlideKit）");
                using (var icon = prog.CreateSubKey("DefaultIcon")) icon.SetValue("", (browser ?? InstalledExe) + ",0");
                using (var cmd = prog.CreateSubKey(@"shell\open\command")) cmd.SetValue("", open);
            }
            foreach (var ext in new[] { ".html", ".htm" })
                using (var list = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + ext + @"\OpenWithProgids"))
                    list.SetValue(ProgId, new byte[0], RegistryValueKind.None);
            // 让它出现在「设置 → 默认应用」里。
            using (var caps = Registry.CurrentUser.CreateSubKey(AppKey + @"\Capabilities"))
            {
                caps.SetValue("ApplicationName", AppName);
                caps.SetValue("ApplicationDescription", "SlideKit 工程用编辑器打开，其他网页用原来的浏览器打开");
                using (var assoc = caps.CreateSubKey("FileAssociations"))
                {
                    assoc.SetValue(".html", ProgId);
                    assoc.SetValue(".htm", ProgId);
                }
            }
            using (var reg = Registry.CurrentUser.CreateSubKey(@"Software\RegisteredApplications"))
                reg.SetValue(AppName, AppKey + @"\Capabilities");
            // 卸载入口（「设置 → 应用」）。
            using (var un = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\SlideKitOpen"))
            {
                un.SetValue("DisplayName", AppName);
                un.SetValue("Publisher", "SlideKit");
                un.SetValue("DisplayIcon", InstalledExe);
                un.SetValue("UninstallString", "\"" + InstalledExe + "\" /uninstall");
                un.SetValue("NoModify", 1, RegistryValueKind.DWord);
                un.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
            NotifyShell();
            if (!quiet)
            {
                MessageBox.Show("安装完成。\n\n最后一步需要你确认：Windows 不允许程序自己改默认打开方式。\n接下来会打开「默认应用」设置，请把 .html（以及 .htm）的默认应用改为「" + AppName + "」。\n\n普通网页仍会用：" + (browser ?? "Microsoft Edge"),
                    AppName, MessageBoxButtons.OK, MessageBoxIcon.Information);
                Process.Start(new ProcessStartInfo("ms-settings:defaultapps?registeredAppUser=" + Uri.EscapeDataString(AppName)) { UseShellExecute = true });
            }
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show("安装失败：" + e.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static int Uninstall(bool quiet)
    {
        try
        {
            Registry.CurrentUser.DeleteSubKeyTree(@"Software\Classes\" + ProgId, false);
            foreach (var ext in new[] { ".html", ".htm" })
                using (var list = Registry.CurrentUser.OpenSubKey(@"Software\Classes\" + ext + @"\OpenWithProgids", true))
                    if (list != null) list.DeleteValue(ProgId, false);
            using (var reg = Registry.CurrentUser.OpenSubKey(@"Software\RegisteredApplications", true))
                if (reg != null) reg.DeleteValue(AppName, false);
            Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\SlideKitOpen", false);
            Registry.CurrentUser.DeleteSubKeyTree(AppKey, false);
            NotifyShell();
            // 正在运行的 exe 不能删除自身：交给一个稍后执行的命令。
            if (File.Exists(InstalledExe))
                Process.Start(new ProcessStartInfo("cmd.exe", "/c timeout /t 2 /nobreak >nul & rmdir /s /q \"" + InstallDir + "\"") { CreateNoWindow = true, UseShellExecute = false });
            if (!quiet) MessageBox.Show("已卸载。HTML 文件会改回由 Windows 选择的浏览器打开（如需要，可在「默认应用」里再确认一次）。", AppName);
            return 0;
        }
        catch (Exception e)
        {
            MessageBox.Show("卸载失败：" + e.Message, AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    [System.Runtime.InteropServices.DllImport("shell32.dll")]
    static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
    static void NotifyShell() { SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero); }
}
