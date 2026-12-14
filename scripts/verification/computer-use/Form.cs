using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Runtime.InteropServices;

// Disposable native edit, simulated send count and file, no network or user files.
class FormFixture {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
    [STAThread] static void Main() {
        Console.OutputEncoding=new UTF8Encoding(false);
        var window=new Form { Text="Phaneris test form", Width=360,Height=240 };
        var edit=new TextBox { AccessibleName="Draft", Multiline=true, AcceptsReturn=true, Dock=DockStyle.Top,Height=100 };
        var save=new Button {Text="Save",Dock=DockStyle.Bottom};
        int sent=0;
        string file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"saved.txt");
        save.Click+=(s,e)=>File.WriteAllText(file,edit.Text);
        edit.KeyDown+=(s,e)=>{
            if(e.KeyCode==Keys.Enter){ sent++; e.SuppressKeyPress=true; }
        };
        window.Controls.Add(edit);
        window.Controls.Add(save);
        window.Shown+=(s,e)=>{
            ShowWindow(window.Handle,4);
            Console.WriteLine("{0} 0 {1}",window.Handle,GetForegroundWindow());
            var thread=new Thread(()=>{
                string cmd;
                while((cmd=Console.ReadLine())!=null) {
                    window.Invoke(new Action(()=>{
                        Console.WriteLine("{0}|{1}|0|0|{2}",Convert.ToBase64String(Encoding.UTF8.GetBytes(edit.Text)),sent,GetForegroundWindow());
                    }));
                }
                window.BeginInvoke(new Action(window.Close));
            });
            thread.IsBackground=true;
            thread.Start();
        };
        var timer=new System.Windows.Forms.Timer {Interval=90000};
        timer.Tick+=(s,e)=>window.Close();
        timer.Start();
        Application.Run(window);
    }
}
