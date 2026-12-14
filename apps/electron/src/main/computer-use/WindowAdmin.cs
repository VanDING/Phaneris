using System;
using System.Diagnostics;
using System.Threading;

partial class WindowGuard {
    static AdminPipe channel;
    static bool attempted;

    // The normal guard owns the pipe. Only the process returned by the OS
    // consent flow may connect. The request contains no executable or command.
    static string AdminCommand(string request) {
        if(!elevated || !Valid() || !Interactive())return "no";
        if(request=="admin-start") {
            if(attempted)return "no";
            attempted=true;
            channel=new AdminPipe();
            var self=Process.GetCurrentProcess();
            var start=new ProcessStartInfo {
                FileName=self.MainModule.FileName, UseShellExecute=true, Verb="runas",
                WindowStyle=ProcessWindowStyle.Hidden, WorkingDirectory=Environment.SystemDirectory,
                Arguments=String.Join(" ","--admin",channel.Name,self.Id,window.ToInt64(),pid,birth)
            };
            using(var helper=Process.Start(start)) {
                return channel.Accept(helper) && Valid() && Interactive()?"ok":"no";
            }
        }
        if(channel==null)return "no";
        return channel.Request(request,()=>{
            Console.WriteLine("confirm");
            return Console.ReadLine()=="live" && Valid() && Interactive();
        });
    }

    static int ElevatedMain(string[] args) {
        Guid nonce;
        if(args.Length!=6 || !Guid.TryParseExact(args[1],"N",out nonce))return 1;
        uint parent=uint.Parse(args[2]);
        window=new IntPtr(long.Parse(args[3]));
        pid=uint.Parse(args[4]);
        birth=long.Parse(args[5]);
        elevated=true;
        uint actual;
        thread=GetWindowThreadProcessId(window,out actual);
        if(thread==0 || actual!=pid || GetWindowParent(window)!=window)return 2;
        long started;bool high;
        var image=Inspect(pid,out started,out high);
        if(image==null || !high || started!=birth || Classify(window,ref image,false)!="native")return 3;
        long parentTime;
        var host=Inspect(parent,out parentTime,out high);
        if(high || !String.Equals(host,Process.GetCurrentProcess().MainModule.FileName,StringComparison.OrdinalIgnoreCase))return 4;
        for(int n=0;n<50 && !Interactive();n++)Thread.Sleep(40);
        return AdminPipe.Serve(args[1],parent,window,(int)pid,
            ()=>SameProcess(parent,parentTime,false) && Interactive() && Valid());
    }
}
