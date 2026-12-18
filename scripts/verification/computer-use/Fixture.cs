// A pair of same-title, same-process windows with an independent read-back channel.
using System;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Threading;

class Fixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [StructLayout(LayoutKind.Sequential)] struct LastInput {public uint size,tick;}
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput input);
    static void WaitForQuietDesktop(uint interval=1800){
        var start=System.Diagnostics.Stopwatch.StartNew();
        while(start.ElapsedMilliseconds<65000){
            var state=new LastInput {size=8};
            if(GetLastInputInfo(ref state) && unchecked((uint)Environment.TickCount-state.tick)>=interval)return;
            Thread.Sleep(150);
        }
        throw new TimeoutException("Desktop is busy. No foreground test dispatched.");
    }
    static TextBox[] edits = new TextBox[2];
    static int[] calls = new int[2];
    static Window[] windows = new Window[2];
    static Window modal;
    static bool sendWithCtrl,dragging;

    static void Create(int i) {
        var window = new Window { Title="Phaneris test form", Width=320, Height=260, Top=80, Left=40+i*340, ShowActivated=false, ShowInTaskbar=true };
        var panel = new StackPanel();
        var input = new TextBox { AcceptsReturn=true, Height=56 };
        AutomationProperties.SetName(input, "Draft title");
        input.PreviewKeyDown+=(s,e)=>{
            if(e.Key==System.Windows.Input.Key.Enter &&
                System.Windows.Input.Keyboard.Modifiers.HasFlag(System.Windows.Input.ModifierKeys.Control)==sendWithCtrl) {
                calls[i]++;
                e.Handled=true;
            }
        };
        var button = new Button { Content="Preview" };
        var status = new TextBlock { Text="Waiting" };
        button.Click += (s,e)=> { calls[i]++; status.Text="Ready"; };
        panel.Children.Add(input);
        panel.Children.Add(button);
        panel.Children.Add(status);
        panel.Children.Add(new Button { Content="Submit" });
        var zone=new Border { Height=64, Background=System.Windows.Media.Brushes.LightGray, AllowDrop=true, Child=new TextBlock{Text="Drop here"} };
        zone.MouseMove+=(s,e)=>{
            if(i==0 && e.LeftButton==System.Windows.Input.MouseButtonState.Pressed && !dragging) {
                dragging=true;
                try { DragDrop.DoDragDrop(zone,"fixture",DragDropEffects.Copy); }
                finally {dragging=false;}
            }
        };
        window.AllowDrop=true;
        window.DragOver+=(s,e)=>{e.Effects=e.AllowedEffects & (DragDropEffects.Copy|DragDropEffects.Move); e.Handled=true;};
        window.Drop+=(s,e)=>{
            if(e.Data.GetDataPresent(DataFormats.FileDrop)) {
                var files=(string[])e.Data.GetData(DataFormats.FileDrop);
                if(files.Length==1 && System.IO.Path.GetFileName(files[0])=="file-test.txt")edits[i].Text="fixture file";
            } else if(e.Data.GetDataPresent(DataFormats.StringFormat))edits[i].Text=(string)e.Data.GetData(DataFormats.StringFormat);
            e.Effects=e.AllowedEffects & (DragDropEffects.Copy|DragDropEffects.Move);
            e.Handled=true;
        };
        panel.Children.Add(zone);
        window.Content=panel;
        windows[i]=window;
        edits[i]=input;
        window.Show();
    }
    [STAThread] static void Main() {
        Console.OutputEncoding = new UTF8Encoding(false);
        var app = new Application();
        Create(0); Create(1);
        Console.WriteLine("{0} {1} {2}", new WindowInteropHelper(windows[0]).Handle, new WindowInteropHelper(windows[1]).Handle, GetForegroundWindow());
        var reader = new Thread(()=> {
            string cmd;
            while ((cmd=Console.ReadLine()) != null) {
                if(cmd=="focus"||cmd=="pair"||cmd=="quiet")WaitForQuietDesktop();
                if(cmd=="gap")WaitForQuietDesktop(500);
                app.Dispatcher.Invoke(new Action(()=> {
                    if(cmd=="dialog") { modal = new Window { Owner=windows[0], Title="test dialog", Width=150, Height=100, ShowActivated=false }; modal.Show(); }
                    if(cmd=="password") ((StackPanel)windows[0].Content).Children.Add(new PasswordBox { Password="hidden-fixture-secret" });
                    if(cmd=="pair"){
                        var screens=System.Windows.Forms.Screen.AllScreens;
                        var first=System.Windows.Forms.Screen.FromHandle(new WindowInteropHelper(windows[0]).Handle);
                        foreach(var other in screens)if(!first.Equals(other)) {
                            var pos=PresentationSource.FromVisual(windows[1]).CompositionTarget.TransformFromDevice.Transform(new Point(other.WorkingArea.Left+48,other.WorkingArea.Top+80));
                            windows[1].Left=pos.X;windows[1].Top=pos.Y;break;
                        }
                        windows[1].Topmost=true;windows[0].Topmost=true;windows[0].Activate();edits[0].Focus();
                    }
                    if(cmd=="focus") { windows[0].ShowActivated=true; windows[0].Activate(); edits[0].Focus(); }
                    if(cmd=="ctrl")sendWithCtrl=true;
                    if(cmd=="move")edits[0].Select(0,0);
                    if(cmd=="change") edits[0].Text="user-edit";
                    Console.WriteLine("{0}|{1}|{2}|{3}|{4}", Convert.ToBase64String(Encoding.UTF8.GetBytes(edits[0].Text)),calls[0],edits[1].Text.Length,calls[1],cmd=="modal" ? new WindowInteropHelper(modal).Handle : GetForegroundWindow());
                }));
            }
            app.Dispatcher.BeginInvoke(new Action(()=>app.Shutdown()));
        });
        reader.IsBackground=true; reader.Start();
        var limit=new DispatcherTimer { Interval=TimeSpan.FromSeconds(175) };
        limit.Tick += (s,e)=>app.Shutdown(); limit.Start();
        app.Run();
    }
}
