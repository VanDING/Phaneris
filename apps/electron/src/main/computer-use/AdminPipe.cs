using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

// One host, one helper, one target. The OS-reported PID must match at both
// ends before either process sends any control data.
sealed class AdminPipe:IDisposable {
    [DllImport("kernel32.dll")] static extern bool GetNamedPipeClientProcessId(SafePipeHandle pipe,out uint id);
    [DllImport("kernel32.dll")] static extern bool GetNamedPipeServerProcessId(SafePipeHandle pipe,out uint id);
    [DllImport("kernel32.dll")] static extern bool PeekNamedPipe(SafePipeHandle pipe,IntPtr buffer,uint size,IntPtr read,IntPtr available,IntPtr left);
    static readonly UTF8Encoding utf8=new UTF8Encoding(false,true);
    public readonly string Name=Guid.NewGuid().ToString("N");
    readonly NamedPipeServerStream server;
    readonly IAsyncResult pending;
    StreamReader incoming;
    StreamWriter outgoing;

    public AdminPipe() {
        server=new NamedPipeServerStream(Name,PipeDirection.InOut,1,PipeTransmissionMode.Byte,PipeOptions.Asynchronous);
        pending=server.BeginWaitForConnection(null,null);
    }
    public void Dispose() {
        server.Dispose();
        pending.AsyncWaitHandle.Dispose();
    }
    public bool Accept(Process helper) {
        if(helper==null || !pending.AsyncWaitHandle.WaitOne(8000))return false;
        server.EndWaitForConnection(pending);
        uint peer;
        if(!GetNamedPipeClientProcessId(server.SafePipeHandle,out peer) || peer!=helper.Id || helper.HasExited)return false;
        incoming=new StreamReader(server,utf8);
        outgoing=new StreamWriter(server,utf8){AutoFlush=true};
        return incoming.ReadLine()=="bound";
    }
    public string Request(string request,Func<bool> confirm) {
        if(outgoing==null || (request!="admin-read" && !request.StartsWith("admin-act|")))return "no";
        outgoing.WriteLine(request);
        var reply=incoming.ReadLine();
        if(reply=="confirm") {
            outgoing.WriteLine(confirm()?"live":"cancel");
            reply=incoming.ReadLine();
        }
        return reply??"unknown";
    }

    public static int Serve(string name,uint parent,IntPtr target,int pid,Func<bool> valid) {
        // Identification prevents the server from impersonating the client.
        using(var pipe=new NamedPipeClientStream(".",name,PipeDirection.InOut,PipeOptions.None,TokenImpersonationLevel.Identification)) {
            pipe.Connect(5000);
            uint peer;
            if(!GetNamedPipeServerProcessId(pipe.SafePipeHandle,out peer) || peer!=parent)return 5;
            if(!valid())return 6;
            var lifetime=Stopwatch.StartNew();
            long touched=0;
            Func<bool> live=()=>lifetime.ElapsedMilliseconds<600000 &&
                lifetime.ElapsedMilliseconds-Interlocked.Read(ref touched)<120000 &&
                PeekNamedPipe(pipe.SafePipeHandle,IntPtr.Zero,0,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero) && valid();
            var watch=new Thread(()=>{
                for(;;) {
                    Thread.Sleep(250);
                    try {if(live())continue;} catch { }
                    Environment.Exit(7);
                }
            });
            watch.IsBackground=true;watch.Start();
            var input=new StreamReader(pipe,utf8);
            var output=new StreamWriter(pipe,utf8){AutoFlush=true};
            var session=new AdminControls(target,pid,()=> {
                if(!live())return false;
                output.WriteLine("confirm");
                return input.ReadLine()=="live" && live();
            });
            output.WriteLine("bound");
            string request;
            while((request=input.ReadLine())!=null && live()) {
                if(request.Length>400000)return 8;
                Interlocked.Exchange(ref touched,lifetime.ElapsedMilliseconds);
                output.WriteLine(session.Handle(request));
            }
        }
        return 0;
    }
}
