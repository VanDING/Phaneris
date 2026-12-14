// Built with the Windows .NET Framework compiler. A guard owns one window for
// its lifetime. The pipe and named mutex are both released on parent exit.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

class WindowGuard {
    delegate void EventCallback(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time);
    delegate bool EnumCallback(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint relation);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumCallback fn, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumCallback fn, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder text, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int length);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr lib, EventCallback fn, uint pid, uint thread, uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr h);
    static readonly EventCallback notify=Changed;
    static IntPtr window;
    static uint pid, thread;
    static Process owner;
    static long birth;
    static IntPtr hosted;
    static uint hostedPid;
    static Process hostedOwner;
    static readonly Stopwatch disabled=new Stopwatch();
    static string ClassName(IntPtr h) {
        var name=new StringBuilder(256);
        GetClassName(h,name,name.Capacity);
        return name.ToString();
    }
    static bool Calculator(string path) {
        return path.StartsWith(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            @"WindowsApps\Microsoft.WindowsCalculator_"),StringComparison.OrdinalIgnoreCase) &&
            path.EndsWith(@"__8wekyb3d8bbwe\CalculatorApp.exe",StringComparison.OrdinalIgnoreCase);
    }
    static string Classify(IntPtr h, ref string path, bool bind) {
        if(!IsWindowVisible(h) || !IsWindowEnabled(h) || IsIconic(h)) return null;
        if(Regex.IsMatch(Path.GetFileName(path),@"phaneris|electron|powershell|pwsh|terminal|cmd\.exe|conhost|wsl|chrome|firefox|brave|msedge|vivaldi|opera|browser|password|keepass|bitwarden|lastpass|dashlane|authenticat|credential|consent|logonui|taskmgr|regedit|explorer\.exe|code\.exe|rundll32|mstsc",RegexOptions.IgnoreCase)) return null;
        if(Calculator(path)) return "calculator";
        // UWP Calculator has a frame owned by ApplicationFrameHost. Pin both processes.
        if(String.Equals(path,Path.Combine(Environment.SystemDirectory,"ApplicationFrameHost.exe"),StringComparison.OrdinalIgnoreCase)) {
            IntPtr core=IntPtr.Zero;
            EnumChildWindows(h,(child,d)=>{
                if(ClassName(child)=="Windows.UI.Core.CoreWindow" && IsWindowVisible(child)) { core=child; return false; }
                return true;
            },IntPtr.Zero);
            uint id;
            if(core==IntPtr.Zero || GetWindowThreadProcessId(core,out id)==0) return null;
            var p=Process.GetProcessById((int)id);
            path=p.MainModule.FileName;
            if(!Calculator(path)) { p.Dispose(); return null; }
            if(bind) { hosted=core; hostedPid=id; hostedOwner=p; } else p.Dispose();
            return "calculator";
        }
        return ClassName(h).StartsWith("HwndWrapper[") ? "wpf" : "read";
    }
    static bool Owned(IntPtr h) {
        for (int i=0; h != IntPtr.Zero && i<32; i++) {
            h=GetWindow(h,4);
            if(h==window) return true;
        }
        return false;
    }
    static void Changed(IntPtr hook, uint ev, IntPtr h, int obj, int child, uint t, uint stamp) {
        if(obj!=0 || child!=0) return;
        if((h==window && (ev==0x8001 || ev==0x8003)) || (ev==0x8002 && Owned(h))) Environment.Exit(4);
    }
    static bool Valid(bool polling=false) {
        // A hosted UWP Calculator briefly disables its frame during UIA Invoke.
        // Never acknowledge a request while disabled. Keep the event hook pumping
        // throughout this interval so an owned dialog still revokes immediately.
        if(hosted!=IntPtr.Zero && !polling) {
            for(int i=0;i<25 && !IsWindowEnabled(window);i++) Thread.Sleep(20);
        }
        uint current;
        if(hosted!=IntPtr.Zero && (hostedOwner.HasExited || !IsWindowVisible(hosted) ||
            GetWindowThreadProcessId(hosted,out current)==0 || current!=hostedPid || GetWindowParent(hosted)!=window)) return false;
        if(GetWindowThreadProcessId(window,out current)!=thread || current!=pid || !IsWindowVisible(window)
            || IsIconic(window) || owner.HasExited || owner.StartTime.ToFileTimeUtc()!=birth) return false;
        if(!IsWindowEnabled(window)) {
            if(!polling || hosted==IntPtr.Zero) return false;
            if(!disabled.IsRunning) disabled.Start();
            if(disabled.ElapsedMilliseconds>=500) return false;
        } else if(polling) disabled.Reset();
        return EnumWindows((h,d)=>!(IsWindowVisible(h) && Owned(h)),IntPtr.Zero);
    }
    [DllImport("user32.dll",EntryPoint="GetAncestor")] static extern IntPtr GetAncestor(IntPtr h,uint flag);
    static IntPtr GetWindowParent(IntPtr h) { return GetAncestor(h,2); }
    [STAThread] static int Main(string[] args) {
        if(args.Length>0 && args[0]=="--filter") {
            for(int i=1;i<args.Length;i++) {
                try {
                    var h=new IntPtr(long.Parse(args[i]));
                    uint id;
                    if(GetWindowThreadProcessId(h,out id)==0) continue;
                    using(var p=Process.GetProcessById((int)id)) {
                        var exe=p.MainModule.FileName;
                        if(Classify(h,ref exe,false)!=null) Console.WriteLine("{0}|{1}|{2}",args[i],id,p.StartTime.ToFileTimeUtc());
                    }
                } catch { /* An inaccessible or closed window is ineligible. */ }
            }
            return 0;
        }
        if(args.Length!=1) return 1;
        bool acquired;
        using(var mutex=new Mutex(true,@"Local\Phaneris.WindowControl.1",out acquired)) {
            if(!acquired) return 2;
            window=new IntPtr(long.Parse(args[0]));
            thread=GetWindowThreadProcessId(window,out pid);
            if(thread==0 || pid==0) return 3;
            owner=Process.GetProcessById((int)pid);
            birth=owner.StartTime.ToFileTimeUtc();
            var path=owner.MainModule.FileName;
            var kind=Classify(window,ref path,true);
            if(kind==null) return 3;
            var hook=SetWinEventHook(0x8001,0x8003,IntPtr.Zero,notify,pid,0,0);
            if(hook==IntPtr.Zero || !Valid()) return 4;
            var title=new StringBuilder(1024);
            GetWindowText(window,title,title.Capacity);
            Console.OutputEncoding=new UTF8Encoding(false);
            Console.WriteLine("{0}|{1}|{2}|{3}|{4}", pid,birth,Convert.ToBase64String(Encoding.UTF8.GetBytes(path)),Convert.ToBase64String(Encoding.UTF8.GetBytes(title.ToString())),kind);
            var reader=new Thread(()=>{
                while(Console.ReadLine()=="check") {
                    if(!Valid()) Environment.Exit(4);
                    Console.WriteLine("ok");
                }
                Environment.Exit(0);
            });
            reader.IsBackground=true; reader.Start();
            var timer=new System.Windows.Forms.Timer { Interval=250 };
            timer.Tick+=(s,e)=>{if(!Valid(true)) Application.ExitThread();};
            timer.Start();
            Application.Run();
            UnhookWinEvent(hook);
            return 4;
        }
    }
}
