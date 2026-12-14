using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Web.Script.Serialization;

partial class WindowGuard {
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint rights,bool inherit,uint id);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h,uint flags,StringBuilder path,ref int size);
    [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr h,out long create,out long exit,out long kernel,out long user);
    [DllImport("advapi32.dll")] static extern bool OpenProcessToken(IntPtr h,uint access,out IntPtr token);
    [DllImport("advapi32.dll")] static extern bool GetTokenInformation(IntPtr token,int kind,out int data,int length,out int size);
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h,int index,StringBuilder info,int size,out int needed);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [StructLayout(LayoutKind.Sequential)] public struct Rect {
        public int left,top,right,bottom;
        public int[] XYWH() { return new[]{left,top,right-left,bottom-top}; }
    }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect rect);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,uint field,out Rect rect,int size);
    delegate bool MonitorCallback(IntPtr monitor, IntPtr dc, ref Rect r, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,MonitorCallback callback,IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor,int kind,out uint x,out uint y);
    static readonly JavaScriptSerializer json=new JavaScriptSerializer { MaxJsonLength=1048576, RecursionLimit=16 };
    static bool elevated;
    static string kind;
    static void PhysicalCoordinates() {
        if(!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware();
    }
    static bool Interactive() {
        var h=OpenInputDesktop(0,false,1);
        if(h==IntPtr.Zero)return false;
        try {
            int needed;
            var name=new StringBuilder(256);
            return GetUserObjectInformation(h,2,name,512,out needed) && String.Equals(name.ToString(),"Default",StringComparison.OrdinalIgnoreCase);
        } finally { CloseDesktop(h); }
    }
    // PROCESS_QUERY_LIMITED_INFORMATION works across integrity levels. Inspect only
    // the same account and session. Do not open a VM read or process-control handle.
    static string Inspect(uint id,out long created,out bool high) {
        created=0; high=false;
        using(var p=Process.GetProcessById((int)id))
        using(var me=Process.GetCurrentProcess()) if(p.SessionId!=me.SessionId)return null;
        var h=OpenProcess(0x1000,false,id);
        if(h==IntPtr.Zero)return null;
        try {
            long exit,k,u;
            IntPtr token;
            int sz=32768;
            var path=new StringBuilder(sz);
            if(!GetProcessTimes(h,out created,out exit,out k,out u) || exit!=0 ||
               !QueryFullProcessImageName(h,0,path,ref sz) || !OpenProcessToken(h,8,out token))return null;
            try {
                using(var identity=new WindowsIdentity(token))
                using(var current=WindowsIdentity.GetCurrent())
                    if(identity.User!=current.User)return null;
                int flag,len;
                if(!GetTokenInformation(token,20,out flag,4,out len))return null;
                high=flag!=0;
                return path.ToString();
            } finally { CloseHandle(token); }
        } finally { CloseHandle(h); }
    }
    static bool SameProcess(uint id,long started,bool high) {
        long created; bool actual;
        return Inspect(id,out created,out actual)!=null && started==created && high==actual;
    }
    static string Layout(IntPtr h) {
        Rect area,frame;
        if(!GetWindowRect(h,out area))throw new InvalidOperationException();
        if(DwmGetWindowAttribute(h,9,out frame,16)!=0)frame=area;
        var displays=new List<object>();
        var current=MonitorFromWindow(h,0);
        string active=null;
        MonitorCallback callback=delegate(IntPtr monitor, IntPtr dc, ref Rect rect, IntPtr data) {
            uint x,y;
            string id="d"+(displays.Count+1);
            if(monitor==current)active=id;
            displays.Add(new {id=id, xywh=rect.XYWH(), dpi=GetDpiForMonitor(monitor,0,out x,out y)==0?x:0});
            return true;
        };
        if(!EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,callback,IntPtr.Zero) || active==null)throw new InvalidOperationException();
        return json.Serialize(new { display=active, displays=displays, dpi=GetDpiForWindow(h), outer=area.XYWH(), frame=frame.XYWH() });
    }
    static bool Explorer(IntPtr h,string path) {
        var name=ClassName(h);
        return (name=="CabinetWClass" || name=="ExploreWClass") &&
            String.Equals(path,Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows),"explorer.exe"),StringComparison.OrdinalIgnoreCase);
    }
    // Resolve the current shell selection locally. Multiple tabs with the same
    // HWND are ambiguous, so don't choose one arbitrarily.
    static string SelectedFiles() {
        if(kind!="explorer" || !Valid() || !Interactive())return "no";
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
        string result=null;
        foreach(dynamic item in shell.Windows()) {
            if((long)item.HWND!=window.ToInt64()) continue;
            if(result!=null)return "no";
            var files=new List<string>();
            foreach(dynamic entry in item.Document.SelectedItems()) {
                if(!entry.IsFileSystem || entry.IsFolder || files.Count>=32)return "no";
                files.Add((string)entry.Path);
            }
            result=Convert.ToBase64String(Encoding.UTF8.GetBytes(json.Serialize(files)));
        }
        return result??"no";
    }
}
