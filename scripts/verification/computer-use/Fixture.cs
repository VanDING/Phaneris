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
    static void WaitForQuietDesktop(){
        var start=System.Diagnostics.Stopwatch.StartNew();
        while(start.ElapsedMilliseconds<30000){
            var state=new LastInput {size=8};
            if(!GetLastInputInfo(ref state) || unchecked((uint)Environment.TickCount-state.tick)>=1800)return;
            Thread.Sleep(150);
        }
    }
    static TextBox[] edits = new TextBox[2];
    static int[] calls = new int[2];
    static Window[] windows = new Window[2];
    static Window modal;
    static bool sendWithCtrl;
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
                if(cmd=="focus")WaitForQuietDesktop();
                app.Dispatcher.Invoke(new Action(()=> {
                    if(cmd=="dialog") { modal = new Window { Owner=windows[0], Title="test dialog", Width=150, Height=100, ShowActivated=false }; modal.Show(); }
                    if(cmd=="password") ((StackPanel)windows[0].Content).Children.Add(new PasswordBox { Password="hidden-fixture-secret" });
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
        var limit=new DispatcherTimer { Interval=TimeSpan.FromSeconds(90) };
        limit.Tick += (s,e)=>app.Shutdown(); limit.Start();
        app.Run();
    }
}
