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
using System.Windows.Automation;
using System.Globalization;

partial class WindowGuard {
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
    [StructLayout(LayoutKind.Sequential)] struct Point {public int x,y;}
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("imm32.dll")] static extern IntPtr ImmGetContext(IntPtr h);
    [DllImport("imm32.dll")] static extern bool ImmReleaseContext(IntPtr h, IntPtr c);
    [DllImport("imm32.dll",CharSet=CharSet.Unicode)] static extern int ImmGetCompositionString(IntPtr c,int index,IntPtr buffer,int size);
    [StructLayout(LayoutKind.Sequential)] struct Device { public ushort page, usage; public uint flags; public IntPtr destination; }
    [DllImport("user32.dll")] static extern bool RegisterRawInputDevices(Device[] devices, uint count, uint size);
    [StructLayout(LayoutKind.Sequential)] struct Header {public uint type,size; public IntPtr device,param;}
    [DllImport("user32.dll")] static extern uint GetRawInputData(IntPtr raw,uint command,out Header header,ref uint size,uint headerSize);
    [DllImport("user32.dll",EntryPoint="GetRawInputData")] static extern uint ReadMouse(IntPtr raw,uint command,out RawMouse mouse,ref uint size,uint headerSize);
    // x64 RAWINPUTHEADER is 24 bytes. Read only mouse button/wheel flags, never keyboard data.
    [StructLayout(LayoutKind.Explicit,Size=48)] struct RawMouse { [FieldOffset(28)] public ushort buttons; }
    [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint size,time; }
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput info);
    static bool Quiet() {
        LastInput info=new LastInput {size=8};
        return GetLastInputInfo(ref info) && unchecked((uint)Environment.TickCount-info.time)>=500 && NoModifiers();
    }
    static int touched;
    static int human;
    // Count physical input only. Never request, copy or retain any keystroke data.
    sealed class InputWatcher:NativeWindow {
        public readonly bool watching;
        public InputWatcher(bool mouse=false) {
            CreateHandle(new CreateParams { Parent=new IntPtr(-3) });
            watching=RegisterRawInputDevices(new[] {
                new Device { page=1,usage=6,flags=256,destination=Handle },
                new Device { page=1,usage=2,flags=256,destination=Handle }
            },mouse?2u:1u,(uint)Marshal.SizeOf(typeof(Device)));
        }
        protected override void WndProc(ref Message m) {
            if(m.Msg==0x00ff) {
                Header header;
                uint size=(uint)Marshal.SizeOf(typeof(Header));
                if(GetRawInputData(m.LParam,0x10000005,out header,ref size,size)==UInt32.MaxValue) {
                    Interlocked.Increment(ref touched);
                    Interlocked.Increment(ref human);
                } else if(header.device!=IntPtr.Zero) {
                    if(window!=IntPtr.Zero) {
                        var target=GetForegroundWindow();
                        bool changed=target==window;
                        if(header.type==0) {
                            RawMouse mouse; Point at;
                            uint length=48;
                            if(ReadMouse(m.LParam,0x10000003,out mouse,ref length,24)!=48) changed=true;
                            else if((mouse.buttons&0x0d55)==0) {
                                base.WndProc(ref m);
                                return;
                            }
                            else changed=!GetCursorPos(out at) || GetWindowParent(WindowFromPoint(at))==window ||
                                ((mouse.buttons&0x0c00)!=0 && target==window);
                        }
                        if(changed) Interlocked.Increment(ref touched);
                    }
                    // During a physical drag even motion must interrupt the gesture.
                    Interlocked.Increment(ref human);
                }
            }
            base.WndProc(ref m);
        }
    }
    static InputWatcher watcher;
    static bool application;
    static IntPtr window;
    static uint pid, thread;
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
        // UWP can briefly expose a content window before ApplicationFrameHost adopts it.
        if(GetWindowParent(h)!=h || ClassName(h)=="Windows.UI.Core.CoreWindow")return null;
        if(Explorer(h,path))return "explorer";
        if(Regex.IsMatch(Path.GetFileName(path),@"phaneris|powershell|pwsh|terminal|cmd\.exe|conhost|wsl|chrome|firefox|brave|msedge|vivaldi|opera|browser|password|keepass|bitwarden|lastpass|dashlane|authenticat|credential|consent|logonui|taskmgr|regedit|explorer\.exe|rundll32|mstsc",RegexOptions.IgnoreCase)) return null;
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
        return "native";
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
        if((h==window && (ev==0x8001 || ev==0x8003)) || (!application && ev==0x8002 && Owned(h))) Environment.Exit(4);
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
        if(GetWindowThreadProcessId(window,out current)!=thread || current!=pid || GetWindowParent(window)!=window || !IsWindowVisible(window)
            || IsIconic(window) || !SameProcess(pid,birth,elevated)) return false;
        if(application) return polling || IsWindowEnabled(window);
        if(!IsWindowEnabled(window)) {
            if(!polling || hosted==IntPtr.Zero) return false;
            if(!disabled.IsRunning) disabled.Start();
            if(disabled.ElapsedMilliseconds>=500) return false;
        } else if(polling) disabled.Reset();
        return EnumWindows((h,d)=>!(IsWindowVisible(h) && Owned(h)),IntPtr.Zero);
    }
    [DllImport("user32.dll",EntryPoint="GetAncestor")] static extern IntPtr GetAncestor(IntPtr h,uint flag);
    static IntPtr GetWindowParent(IntPtr h) { return GetAncestor(h,2); }
    static bool Belongs(AutomationElement e) {
        for(int i=0;e!=null && i<64;i++) {
            if(e.Current.NativeWindowHandle==window.ToInt32()) return true;
            e=TreeWalker.RawViewWalker.GetParent(e);
        }
        return false;
    }
    static bool NoModifiers() {
        foreach(var key in new[]{1,2,4,5,6,16,17,18,91,92}) if(GetAsyncKeyState(key)<0) return false;
        return true;
    }
    // Verify only the input we asked the driver to pair. Never synthesize an
    // unpaired release for a user's keys or misclassify an unrelated button.
    static string Released(string[] parts) {
        if(parts.Length<2 || parts.Length>5)return "no";
        var keys=new int[parts.Length-1];
        for(int i=1;i<parts.Length;i++) {
            string name=parts[i].ToLowerInvariant();
            switch(name) {
                case "mouse": keys[i-1]=1; break;
                case "shift": keys[i-1]=16; break;
                case "ctrl": keys[i-1]=17; break;
                case "alt": keys[i-1]=18; break;
                case "backspace": keys[i-1]=8; break;
                default:
                    Keys key;
                    if(name.Length==1 && name[0]>='0' && name[0]<='9')name="D"+name;
                    if(!Enum.TryParse(name,true,out key) || (int)key<1 || (int)key>255)return "no";
                    keys[i-1]=(int)key;
                    break;
            }
        }
        for(int i=0;i<6;i++) {
            if(!Array.Exists(keys,k=>GetAsyncKeyState(k)<0))return "ok";
            Thread.Sleep(15);
        }
        return "held";
    }
    static bool Composing(IntPtr h) {
        var c=ImmGetContext(h);
        if(c==IntPtr.Zero) return false;
        try {return ImmGetCompositionString(c,8,IntPtr.Zero,0)>0;}
        finally { ImmReleaseContext(h,c); }
    }
    static bool SameBounds(AutomationElement e,string[] parts) {
        var bounds=e.Current.BoundingRectangle;
        var a=new[]{bounds.X,bounds.Y,bounds.Width,bounds.Height};
        for(int i=0;i<4;i++) if(!(Math.Abs(a[i]-double.Parse(parts[i+1],CultureInfo.InvariantCulture))<=2)) return false;
        return true;
    }
    static string ValueDigest(string[] parts) {
        if(!Valid()) return "no";
        var root=AutomationElement.FromHandle(window);
        var items=root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsValuePatternAvailableProperty,true));
        string digest=null;
        foreach(AutomationElement e in items) {
            if(!SameBounds(e,parts))continue;
            if(digest!=null || e.Current.IsPassword || !e.Current.IsEnabled)return "no";
            string value=((ValuePattern)e.GetCurrentPattern(ValuePattern.Pattern)).Current.Value;
            using(var sha=System.Security.Cryptography.SHA256.Create())
                digest=Convert.ToBase64String(sha.ComputeHash(Encoding.UTF8.GetBytes(value.Replace("\r\n","\n").Replace('\r','\n'))));
        }
        return digest??"no";
    }
    static bool WaitForForeground() {
        for(int i=0;i<20 && GetForegroundWindow()!=window;i++)Thread.Sleep(10);
        return GetForegroundWindow()==window;
    }
    static string Focus(string[] parts) {
        if(!watcher.watching || !NoModifiers() || !Valid()) return "notready";
        int tick=Thread.VolatileRead(ref human);
        if(parts[0]=="hit") {
            if(GetForegroundWindow()!=window)return "no";
            for(int i=1;i<parts.Length;i+=2) {
                var point=new Point {x=int.Parse(parts[i]),y=int.Parse(parts[i+1])};
                if(GetWindowParent(WindowFromPoint(point))!=window)return "no";
            }
            return "ok";
        }
        if(parts[0]=="activate" || parts[0]=="focus") {
            if(GetForegroundWindow()!=window) SetForegroundWindow(window);
            if(parts[0]=="activate") return WaitForForeground() ? "ok" : "background";
            var root=AutomationElement.FromHandle(window);
            var items=root.FindAll(TreeScope.Descendants, new PropertyCondition(AutomationElement.IsKeyboardFocusableProperty,true));
            AutomationElement target=null;
            foreach(AutomationElement element in items) {
                if(!SameBounds(element,parts)) continue;
                if(target!=null || element.Current.IsPassword || !element.Current.IsEnabled) return "duplicate";
                target=element;
            }
            if(target==null) return "notfound";
            if(GetForegroundWindow()!=window || !target.Current.HasKeyboardFocus) target.SetFocus();
            if(!WaitForForeground())return "background";
        }
        if(GetForegroundWindow()!=window || Composing(window)) return "composing";
        var focused=AutomationElement.FocusedElement;
        if(focused==null || !Belongs(focused) || focused.Current.IsPassword || !focused.Current.IsEnabled ||
           (parts[0]!="current" && !SameBounds(focused,parts)) || Composing(new IntPtr(focused.Current.NativeWindowHandle))) return "wrongfield";
        var stamp=String.Join(",",focused.GetRuntimeId());
        int start=-1, end=-1;
        object obj;
        if(focused.TryGetCurrentPattern(TextPattern.Pattern,out obj)) {
            var text=(TextPattern)obj;
            var selection=text.GetSelection();
            if(selection.Length==1) {
                var range=text.DocumentRange;
                range.MoveEndpointByRange(System.Windows.Automation.Text.TextPatternRangeEndpoint.End,selection[0],System.Windows.Automation.Text.TextPatternRangeEndpoint.Start);
                start=range.GetText(-1).Length;
                end=start+selection[0].GetText(-1).Length;
            }
        }
        if(tick!=Thread.VolatileRead(ref human)) return "input";
        if(!NoModifiers() || GetForegroundWindow()!=window || !focused.Current.HasKeyboardFocus) return "lost";
        var info=String.Join("|","ok",tick,stamp,start,end,GetClipboardSequenceNumber());
        if(parts[0]!="current")return info;
        var box=focused.Current.BoundingRectangle;
        return info+"|"+String.Join(",",new[]{(int)box.X,(int)box.Y,(int)box.Width,(int)box.Height});
    }
    [STAThread] static int Main(string[] args) {
        PhysicalCoordinates();
        long ownBirth; bool ownHigh;
        if(Inspect((uint)Process.GetCurrentProcess().Id,out ownBirth,out ownHigh)==null)return 1;
        if(ownHigh) {
            try {return args.Length==6 && args[0]=="--admin"?ElevatedMain(args):1;}
            catch{return 1;}
        }
        if(!Interactive())return 1;
        if(args.Length==1 && args[0]=="--transfer")return Transfer();
        if(args.Length>0 && args[0]=="--filter") {
            for(int i=1;i<args.Length;i++) {
                try {
                    var h=new IntPtr(long.Parse(args[i]));
                    uint id;
                    if(GetWindowThreadProcessId(h,out id)==0) continue;
                    long created; bool high;
                    var exe=Inspect(id,out created,out high);
                    if(exe==null)continue;
                    string category=Classify(h,ref exe,false);
                    if(category!=null && (!high || category=="native"))
                        Console.WriteLine("{0}|{1}|{2}|{3}|{4}|{5}",args[i],id,created,GetWindow(h,4).ToInt64(),category,high?"admin":"user");
                } catch { /* An inaccessible or closed window is ineligible. */ }
            }
            return 0;
        }
        if(args.Length<1 || args.Length>2) return 1;
        int workerPid;
        if(Int32.TryParse(Environment.GetEnvironmentVariable("PHANERIS_WINDOW_PARENT"),out workerPid)) {
            // Stop even if a UIA provider or the OS consent call blocks the reader.
            var worker=Process.GetProcessById(workerPid);
            var monitor=new Thread(()=>{worker.WaitForExit();Environment.Exit(0);});
            monitor.IsBackground=true;monitor.Start();
        }
        bool preview=args.Length==2 && args[1]=="--preview";
        application=preview || (args.Length==2 && args[1]=="--app");
        bool acquired;
        using(var mutex=new Mutex(true,args.Length==2 ? null : @"Local\Phaneris.WindowControl.1",out acquired)) {
            if(!acquired) return 2;
            if(args[0]=="--lock") {
                Console.WriteLine("ok");
                while(Console.ReadLine()=="gap") Console.WriteLine(Interactive() && Quiet()?"ready":"busy");
                return 0;
            }
            window=new IntPtr(long.Parse(args[0]));
            thread=GetWindowThreadProcessId(window,out pid);
            if(thread==0 || pid==0) return 3;
            var path=Inspect(pid,out birth,out elevated);
            if(path==null)return 3;
            kind=Classify(window,ref path,true);
            if(elevated && kind!="native")return 3;
            if(kind==null) return 3;
            var hook=SetWinEventHook(0x8001,0x8003,IntPtr.Zero,notify,pid,0,0);
            if(hook==IntPtr.Zero || !Valid()) return 4;
            if(preview) return elevated?4:Preview();
            var title=new StringBuilder(1024);
            GetWindowText(window,title,title.Capacity);
            Console.OutputEncoding=new UTF8Encoding(false);
            Console.WriteLine("{0}|{1}|{2}|{3}|{4}|{5}", pid,birth,Convert.ToBase64String(Encoding.UTF8.GetBytes(path)),Convert.ToBase64String(Encoding.UTF8.GetBytes(title.ToString())),kind,elevated?"admin":"user");
            watcher=new InputWatcher(true);
            var reader=new Thread(()=>{
                string command;
                while((command=Console.ReadLine())!=null) {
                    try {
                        if(command=="check") Console.WriteLine(Valid() && Interactive() ? "ok" : "no");
                        else if(command=="activity") Console.WriteLine(watcher.watching?Thread.VolatileRead(ref touched).ToString():"no");
                        else if(command.StartsWith("released|")) Console.WriteLine(Released(command.Split('|')));
                        else if(elevated)Console.WriteLine(AdminCommand(command));
                        else if(command.StartsWith("admin-"))Console.WriteLine("no");
                        else if(command=="layout")Console.WriteLine(Layout(window));
                        else if(command=="selection")Console.WriteLine(SelectedFiles());
                        else if(command=="clipboard") Console.WriteLine(GetClipboardSequenceNumber());
                        else if(command.StartsWith("digest|"))Console.WriteLine(ValueDigest(command.Split('|')));
                        else Console.WriteLine(Focus(command.Split('|')));
                    } catch (Exception ex) {Console.WriteLine(ex.GetType().Name);}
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
