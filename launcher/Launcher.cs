// 可露希尔桌宠 · 启动器
// 职责：启动前把待安装的补丁铺上去，然后拉起主程序。
// 编译：csc /target:winexe /win32icon:app.ico /out:可露希尔启动器.exe Launcher.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

class Program
{
    static string AppDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    static string DataDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "ClosurePetWeb");
    static string UpdDir { get { return Path.Combine(DataDir, "update"); } }
    const string MainExe = "可露希尔桌宠.exe";

    static void Main(string[] args)
    {
        // --data <目录>：给测试和特殊部署用，正常启动不带参数
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == "--data") { DataDir = args[i + 1]; break; }
        }

        string self = "";
        try { self = Process.GetCurrentProcess().MainModule.FileName; } catch { }

        try
        {
            string pending = Path.Combine(UpdDir, "pending.txt");
            if (File.Exists(pending))
            {
                WaitMainExit(30);
                Apply(pending, self);
            }
        }
        catch (Exception ex)
        {
            Log("应用更新失败：" + ex.Message);
        }

        try
        {
            string exe = Path.Combine(AppDir, MainExe);
            if (File.Exists(exe))
            {
                ProcessStartInfo psi = new ProcessStartInfo(exe);
                psi.WorkingDirectory = AppDir;
                psi.UseShellExecute = true;
                Process.Start(psi);
            }
            else
            {
                Log("找不到主程序：" + exe);
            }
        }
        catch (Exception ex)
        {
            Log("启动主程序失败：" + ex.Message);
        }
    }

    // 等主程序彻底退出，文件才不会被占用
    static void WaitMainExit(int maxSec)
    {
        string name = Path.GetFileNameWithoutExtension(MainExe);
        for (int i = 0; i < maxSec * 5; i++)
        {
            Process[] ps = Process.GetProcessesByName(name);
            bool alive = false;
            foreach (Process p in ps)
            {
                try { if (!p.HasExited) { alive = true; break; } }
                catch { }
            }
            if (!alive) return;
            Thread.Sleep(200);
        }
    }

    static void Apply(string pendingPath, string selfPath)
    {
        string[] lines;
        try { lines = File.ReadAllLines(pendingPath, Encoding.UTF8); }
        catch { return; }

        string root = "";
        string version = "";
        List<string> del = new List<string>();

        foreach (string raw in lines)
        {
            string line = raw.Trim();
            int eq = line.IndexOf('=');
            if (eq <= 0) continue;
            string k = line.Substring(0, eq);
            string v = line.Substring(eq + 1);
            if (k == "root") root = v.Trim().Replace('/', '\\');
            else if (k == "version") version = v.Trim();
            else if (k == "delete") del.Add(v.Trim().Replace('/', '\\'));
        }

        string staging = Path.Combine(UpdDir, "staging");
        string src = string.IsNullOrEmpty(root) ? staging : Path.Combine(staging, root);
        if (!Directory.Exists(src)) { Log("暂存目录不存在：" + src); return; }

        int copied = 0, failed = 0;
        string[] files = Directory.GetFiles(src, "*", SearchOption.AllDirectories);
        foreach (string f in files)
        {
            string rel = f.Substring(src.Length).TrimStart('\\');
            string dst = Path.Combine(AppDir, rel);

            // 不覆盖正在运行的自己
            if (!string.IsNullOrEmpty(selfPath) &&
                string.Equals(Path.GetFullPath(dst), Path.GetFullPath(selfPath), StringComparison.OrdinalIgnoreCase))
                continue;

            try
            {
                string dir = Path.GetDirectoryName(dst);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);
                CopyRetry(f, dst);
                copied++;
            }
            catch (Exception ex)
            {
                failed++;
                Log("复制失败 " + rel + "：" + ex.Message);
            }
        }

        foreach (string d in del)
        {
            try
            {
                string p = Path.Combine(AppDir, d);
                if (File.Exists(p)) File.Delete(p);
            }
            catch { }
        }

        // 记一笔，主程序启动后可以报"已更新到 x"
        try
        {
            File.WriteAllText(Path.Combine(DataDir, "last-update.txt"),
                version + "\r\n" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "\r\n", Encoding.UTF8);
        }
        catch { }

        try { Directory.Delete(UpdDir, true); } catch { }
        Log("更新完成 v" + version + "：写入 " + copied + "，失败 " + failed);
    }

    static void CopyRetry(string src, string dst)
    {
        for (int i = 0; i < 15; i++)
        {
            try
            {
                File.Copy(src, dst, true);
                return;
            }
            catch (IOException) { Thread.Sleep(200); }
            catch (UnauthorizedAccessException) { Thread.Sleep(200); }
        }
        throw new IOException("重试 15 次仍被占用");
    }

    static void Log(string msg)
    {
        try
        {
            Directory.CreateDirectory(DataDir);
            File.AppendAllText(Path.Combine(DataDir, "launcher.log"),
                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + msg + "\r\n", Encoding.UTF8);
        }
        catch { }
    }
}