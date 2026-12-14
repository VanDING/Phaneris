// Test entry point built separately, never shipped or elevated.
using System;
using System.Text;
using System.Diagnostics;
class AdminFixture {
    [MTAThread] static int Main(string[] args) {
        Console.OutputEncoding=new UTF8Encoding(false);
        bool live=true;
        if(args.Length==4)return AdminPipe.Serve(args[2],uint.Parse(args[3]),new IntPtr(long.Parse(args[0])),int.Parse(args[1]),()=>true);
        using(var channel=new AdminPipe()) {
            var self=Process.GetCurrentProcess();
            var info=new ProcessStartInfo {
                FileName=self.MainModule.FileName,UseShellExecute=false,CreateNoWindow=true,
                Arguments=String.Join(" ",args[0],args[1],channel.Name,self.Id)
            };
            using(var peer=Process.Start(info)) {
                if(!channel.Accept(peer))return 2;
                string line;
                while((line=Console.ReadLine())!=null) {
                    if(line=="stop"){live=false;continue;}
                    Console.WriteLine(channel.Request(line,()=>live));
                }
            }
        }
        return 0;
    }
}
