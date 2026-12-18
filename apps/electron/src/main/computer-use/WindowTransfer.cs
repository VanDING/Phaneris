using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

[ComVisible(true),Guid("00000121-0000-0000-C000-000000000046"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDropSource {
    [PreserveSig] int QueryContinueDrag([MarshalAs(UnmanagedType.Bool)]bool escape,uint keys);
    [PreserveSig] int GiveFeedback(uint effect);
}
[ComVisible(true),ClassInterface(ClassInterfaceType.None)]
public sealed class FileDropSource:IDropSource {
    public Func<bool,bool> approve;
    public bool committed,feedback;
    public uint accepted,wanted;
    public int QueryContinueDrag(bool escape,uint keys) {
        if(escape || committed || (feedback && (accepted&wanted)==0))return 0x40101;
        if(!approve(feedback))return 0x40101;
        if(!feedback)return 0;
        committed=true;
        return 0x40100;
    }
    public int GiveFeedback(uint effect) {
        accepted=effect;
        feedback=true;
        return 0x40102;
    }
}
partial class WindowGuard {
    [DllImport("ole32.dll")] static extern int DoDragDrop(System.Runtime.InteropServices.ComTypes.IDataObject data, IDropSource source, uint allowed,out uint effect);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] static extern bool PostThreadMessage(uint tid,uint msg,IntPtr w,IntPtr l);
    // The transfer helper has no driver or persistent session. Its stdin is
    // also its cancellation channel, including while OLE runs a modal loop.
    #pragma warning disable 0649 // fields populated by JavaScriptSerializer
    public class EndPoint {
        public string hwnd, birth, layout;
        public uint pid;
        public int x,y;
        public IntPtr Handle {get{return new IntPtr(long.Parse(hwnd));}}
        public bool Matches(bool hit) {
            var h=Handle;
            uint actual;
            long time; bool high;
            if(GetWindowThreadProcessId(h,out actual)==0 || actual!=pid || GetWindowParent(h)!=h)return false;
            string exe=Inspect(pid,out time,out high);
            if(exe==null || high || time!=long.Parse(birth) || Classify(h,ref exe,false)==null || Layout(h)!=layout)return false;
            if(!hit)return true;
            return GetWindowParent(WindowFromPoint(new Point{x=x,y=y}))==h;
        }
        public bool UnderCursor() {
            Point p;
            return GetCursorPos(out p) && p.x==x && p.y==y && Matches(true);
        }
    }
    public class PinnedFile { public string path,size,inode,modified; }
    public class Gesture {
        public EndPoint from,to;
        public PinnedFile[] files;
        public string intent;
    }
    #pragma warning restore 0649
    [StructLayout(LayoutKind.Sequential)] struct FileData {
        public uint flags, createdLow,createdHigh,accessLow,accessHigh,modifiedLow,modifiedHigh,volume,sizeHigh,sizeLow,links,idHigh,idLow;
    }
    [DllImport("kernel32.dll")] static extern bool GetFileInformationByHandle(SafeFileHandle file,out FileData data);
    [DllImport("user32.dll")] static extern bool SetCursorPos(int x,int y);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point p);
    [StructLayout(LayoutKind.Explicit, Size=40)] struct Input {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public ushort key;
        [FieldOffset(12)] public uint keyFlags;
        [FieldOffset(20)] public uint mouseFlags;
    }
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] inputs,int size);
    static bool Mouse(uint flags) {
        return SendInput(1,new[]{new Input{mouseFlags=flags}},40)==1;
    }
    static void EscapeDrag(IntPtr source) {
        if(GetForegroundWindow()==source && Interactive())
            SendInput(2,new[]{new Input{type=1,key=27},new Input{type=1,key=27,keyFlags=2}},40);
    }
    static ulong Combine(uint high,uint low) { return ((ulong)high<<32) | low; }
    static bool Hold(PinnedFile f,List<FileStream> handles,bool moving) {
        var root=Path.GetPathRoot(f.path);
        if(root.Length!=3 || new DriveInfo(root).DriveType!=DriveType.Fixed || f.path.IndexOf(':',2)>=0)return false;
        var file=new FileStream(f.path,FileMode.Open,FileAccess.Read,FileShare.Read|(moving?FileShare.Delete:0));
        handles.Add(file);
        FileData info;
        return GetFileInformationByHandle(file.SafeFileHandle,out info) && (info.flags&0x410)==0 && info.links==1 &&
            Combine(info.idHigh,info.idLow)==ulong.Parse(f.inode) && Combine(info.sizeHigh,info.sizeLow)==ulong.Parse(f.size) &&
            Combine(info.modifiedHigh,info.modifiedLow)==ulong.Parse(f.modified);
    }

    static readonly AutoResetEvent permission=new AutoResetEvent(false);
    static volatile bool canceled;
    static int initialInput;
    static bool Live() {return !canceled && initialInput==Thread.VolatileRead(ref human) && Interactive();}
    static bool Fence(string stage) {
        Console.WriteLine(stage);
        return permission.WaitOne(1500) && Live();
    }
    static string Drag(EndPoint from,EndPoint to) {
        if(from.Handle==to.Handle || !from.Matches(true) || !to.Matches(true) || !Fence("ready"))return "stale";
        if(GetForegroundWindow()!=from.Handle)SetForegroundWindow(from.Handle);
        for(int i=0;i<20 && GetForegroundWindow()!=from.Handle;i++)Thread.Sleep(10);
        if(!NoModifiers() || !Live() || !to.Matches(true) ||
            !SetCursorPos(from.x,from.y) || !from.UnderCursor())return "stale";
        if(!Mouse(2))return "refused";
        bool finished=false;
        try {
            Thread.Sleep(70);
            if(GetForegroundWindow()!=from.Handle || !from.UnderCursor())return "unknown";
            for(int i=1;i<=32;i++) {
                if(!Live() || GetAsyncKeyState(1)>=0 || (i%8==0 && (!from.Matches(false)|| !to.Matches(true))))return "unknown";
                if(!SetCursorPos(from.x+(to.x-from.x)*i/32,from.y+(to.y-from.y)*i/32))return "unknown";
                Thread.Sleep(12);
            }
            Thread.Sleep(90);
            if(!Fence("commit") || !from.Matches(false) || !to.UnderCursor() || GetAsyncKeyState(1)>=0)return "unknown";
            finished=Mouse(4) || Mouse(4);
            return finished?"delivered":"unknown";
        } finally {
            if(!finished) {
                EscapeDrag(from.Handle);
                if(!Mouse(4)) Mouse(4);
            }
        }
    }
    static string Drop(Gesture g) {
        if(g.files==null || g.files.Length<1 || g.files.Length>32 || !g.to.Matches(true))return "stale";
        bool move=g.intent=="move";
        if(!move && g.intent!="copy" && g.intent!="import" && g.intent!="upload")return "refused";
        var held=new List<FileStream>();
        try {
            var names=new StringCollection();
            foreach(var file in g.files) {
                if(!Hold(file,held,move))return "stale";
                names.Add(file.path);
            }
            Application.OleRequired();
            var data=new DataObject();
            data.SetFileDropList(names);
            var wanted=move?DragDropEffects.Move:DragDropEffects.Copy;
            data.SetData("Preferred DropEffect",new MemoryStream(BitConverter.GetBytes((int)wanted)));
            if(!Fence("ready") || !NoModifiers() || !g.to.Matches(true) || !SetCursorPos(g.to.x,g.to.y) || !g.to.UnderCursor())return "stale";
            // Pump only the OLE source thread. No mouse click in the target or clipboard write.
            var limit=Stopwatch.StartNew();
            var source=new FileDropSource { wanted=(uint)wanted,approve=commit=>{
                return Live() && NoModifiers() && limit.ElapsedMilliseconds<2500 && g.to.UnderCursor() &&
                    (!commit || (Fence("commit") && g.to.UnderCursor()));
            }};
            uint tid=GetCurrentThreadId();
            using(var pulse=new System.Threading.Timer(_=>PostThreadMessage(tid,0x202,IntPtr.Zero,new IntPtr((g.to.y<<16) | (g.to.x&65535))),null,180,100)) {
                uint effect;
                int result=DoDragDrop(data,source,(uint)wanted,out effect);
                if(!source.committed)return "refused";
                return result==0x40100 && effect==(uint)wanted?"delivered":"unknown";
            }
        } finally {foreach(var handle in held)handle.Dispose();}
    }
    static int Transfer() {
        var raw=Console.ReadLine();
        if(raw==null || raw.Length>1048576)return 2;
        var g=json.Deserialize<Gesture>(System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(raw)));
        var reader=new Thread(()=>{
            while(Console.ReadLine()=="ok")permission.Set();
            canceled=true;
            permission.Set();
        });
        reader.IsBackground=true; reader.Start();
        var ready=new ManualResetEvent(false);
        var watch=new Thread(()=>{
            watcher=new InputWatcher(true);
            ready.Set();
            Application.Run();
        });
        watch.IsBackground=true; watch.Start();
        if(!ready.WaitOne(1000) || !watcher.watching || !NoModifiers())return 3;
        initialInput=Thread.VolatileRead(ref human);
        try {
            Console.WriteLine(g.intent=="drag"?Drag(g.from,g.to):Drop(g));
        } catch { Console.WriteLine("unknown"); }
        return 0;
    }
}
