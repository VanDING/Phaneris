using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

partial class WindowGuard {
    [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h,IntPtr dc,uint flags);

    // Dedicated, pull-only helper. Never capture the screen or composite occluding
    // windows. A hung PrintWindow cannot block the action worker or its watchdog.
    static string CapturePreview() {
        Rect area;
        if(!Interactive() || !Valid() || !GetWindowRect(window,out area))return "no";
        int w=area.right-area.left, h=area.bottom-area.top;
        if(w<2 || h<2 || w>8192 || h>8192 || (long)w*h>16777216)return "no";
        var root=AutomationElement.FromHandle(window);
        var password=new PropertyCondition(AutomationElement.IsPasswordProperty,true);
        if(root.Current.IsPassword || root.FindFirst(TreeScope.Descendants,password)!=null)return "no";
        var dpi=GetDpiForWindow(window);
        using(var bitmap=new Bitmap(w,h,PixelFormat.Format24bppRgb)) {
            using(var g=Graphics.FromImage(bitmap)) {
                var dc=g.GetHdc();
                try { if(!PrintWindow(window,dc,2))return "no"; }
                finally { g.ReleaseHdc(dc); }
            }
            Rect after;
            if(!Valid() || !Interactive() || !GetWindowRect(window,out after) || !area.Equals(after) ||
               dpi!=GetDpiForWindow(window) || root.FindFirst(TreeScope.Descendants,password)!=null)return "no";
            // DWM adds invisible resize margins to GetWindowRect. Keep in sync with previewBox().
            Rect visible;
            var crop=new Rectangle(0,0,w,h);
            if(DwmGetWindowAttribute(window,9,out visible,16)==0)
                crop=Rectangle.Intersect(crop,Rectangle.FromLTRB(visible.left-area.left,visible.top-area.top,
                    visible.right-area.left,visible.bottom-area.top));
            if(crop.Width<2 || crop.Height<2)return "no";
            double ratio=Math.Min(1,1280.0/Math.Max(crop.Width,crop.Height));
            using(var frame=new Bitmap((int)Math.Round(crop.Width*ratio),(int)Math.Round(crop.Height*ratio)))
            using(var stream=new MemoryStream()) {
                using(var g=Graphics.FromImage(frame)) {
                    g.InterpolationMode=InterpolationMode.HighQualityBilinear;
                    g.DrawImage(bitmap,new Rectangle(0,0,frame.Width,frame.Height),crop,GraphicsUnit.Pixel);
                }
                frame.Save(stream,ImageFormat.Jpeg);
                if(stream.Length>1500000)return "no";
                return Convert.ToBase64String(stream.GetBuffer(),0,(int)stream.Length);
            }
        }
    }

    // Use a hollow, non-activating, disabled tool window. It never receives input,
    // never covers another application and is not included in the captured image.
    sealed class Outline:Form {
        protected override bool ShowWithoutActivation {get{return true;}}
        protected override CreateParams CreateParams {
            get {
                var p=base.CreateParams;
                p.ExStyle|=0x08000000|0x80|0x20;
                return p;
            }
        }
        public Outline() {
            ShowInTaskbar=false; FormBorderStyle=FormBorderStyle.None; StartPosition=FormStartPosition.Manual;
            Enabled=false; BackColor=SystemColors.Highlight; Opacity=0.85;
        }
        public void Track(bool active) {
            Rect r;
            if(!active || GetForegroundWindow()!=window || !Interactive() ||
               DwmGetWindowAttribute(window,9,out r,16)!=0 || r.right-r.left<48 || r.bottom-r.top<48) {
                if(Visible)Hide();
                return;
            }
            var box=Rectangle.FromLTRB(r.left,r.top,r.right,r.bottom);
            if(!Visible || Bounds!=box) {
                Bounds=box;
                int inset=Math.Max(2,(int)Math.Round(GetDpiForWindow(window)/48.0));
                var ring=new Region(ClientRectangle);
                ring.Exclude(Rectangle.Inflate(ClientRectangle,-inset,-inset));
                Region=ring;
                if(!Visible)Show();
            }
        }
    }
    static int Preview() {
        int last=0;
        Console.WriteLine("{0}|{1}",pid,birth);
        var reader=new Thread(()=>{
            while(Console.ReadLine()=="frame") {
                try {
                    string data=CapturePreview();
                    Interlocked.Exchange(ref last,data=="no"?0:Environment.TickCount);
                    Console.WriteLine(data);
                } catch { Interlocked.Exchange(ref last,0); Console.WriteLine("no"); }
            }
            Environment.Exit(0);
        });
        reader.IsBackground=true; reader.Start();
        using(var outline=new Outline())
        using(var timer=new System.Windows.Forms.Timer {Interval=75}) {
            timer.Tick+=(s,e)=>{
                if(!Valid(true)) { Application.ExitThread(); return; }
                int at=Thread.VolatileRead(ref last);
                outline.Track(at!=0 && unchecked((uint)(Environment.TickCount-at))<650);
            };
            timer.Start();
            Application.Run();
        }
        return 0;
    }
}
