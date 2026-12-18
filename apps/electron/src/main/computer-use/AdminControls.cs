using System;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Automation;
using System.Web.Script.Serialization;

// The elevated process has no generic command, keyboard, coordinate, file or
// clipboard endpoint. Every write is bound to a fresh non-secret UIA control.
sealed class AdminControls {
    readonly IntPtr window;
    readonly int pid;
    readonly Func<bool> confirm;
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly Regex sensitive=new Regex(@"password|passcode|one.time|verification code|security code|\b(pin|otp|cvv|token|secret|2fa)\b|密码|口令|验证码|密钥|令牌|助记词|支付",RegexOptions.IgnoreCase);
    readonly List<AutomationElement> controls=new List<AutomationElement>();
    readonly List<string[]> actions=new List<string[]>();
    readonly List<object> rows=new List<object>();
    readonly List<object> identity=new List<object>();
    string last,stamp;
    bool truncated;
    int visited;

    public AdminControls(IntPtr window,int pid,Func<bool> confirm) {
        this.window=window;
        this.pid=pid;
        this.confirm=confirm;
    }
    static string Clip(string text,int n) {
        return text==null || text.Length<=n ? text : text.Substring(0,n);
    }
    void Walk(AutomationElement parent,int depth) {
        var walker=TreeWalker.ControlViewWalker;
        var e=walker.GetFirstChild(parent);
        while(e!=null) {
            if(++visited>400 || depth>20 || rows.Count>=100) {truncated=true;return;}
            var c=e.Current;
            if(c.ProcessId!=pid || c.IsPassword || sensitive.IsMatch(c.Name??"") ||
                c.ControlType==ControlType.Document || c.FrameworkId=="Chrome")throw new InvalidOperationException();
            if(!c.IsOffscreen && c.IsControlElement) {
                var available=new List<string>();
                string value=null;
                object obj;
                if(c.IsEnabled) {
                    if(c.ControlType==ControlType.Edit && e.TryGetCurrentPattern(ValuePattern.Pattern,out obj)) {
                        var field=((ValuePattern)obj).Current;
                        value=field.Value;
                        if(!field.IsReadOnly)available.AddRange(new[]{"fill","append","clear"});
                    }
                    if(e.TryGetCurrentPattern(InvokePattern.Pattern,out obj) ||
                       e.TryGetCurrentPattern(TogglePattern.Pattern,out obj) ||
                       e.TryGetCurrentPattern(SelectionItemPattern.Pattern,out obj))available.Add("click");
                    if(e.TryGetCurrentPattern(ScrollPattern.Pattern,out obj) && ((ScrollPattern)obj).Current.VerticallyScrollable)available.Add("scroll");
                    if(c.IsKeyboardFocusable)available.Add("activate");
                }
                var role=c.ControlType.ProgrammaticName.Replace("ControlType.","");
                controls.Add(e);actions.Add(available.ToArray());
                rows.Add(new { @ref="e"+controls.Count,role=role,label=Clip(c.Name,120),value=Clip(value,240),actions=available });
                identity.Add(new object[]{e.GetRuntimeId(),c.Name,role,value,c.BoundingRectangle.ToString(),available});
            }
            Walk(e,depth+1);
            if(truncated)return;
            e=walker.GetNextSibling(e);
        }
    }
    string Read() {
        var root=AutomationElement.FromHandle(window);
        if(root.Current.ProcessId!=pid || root.Current.IsPassword || sensitive.IsMatch(root.Current.Name??""))throw new InvalidOperationException();
        controls.Clear();actions.Clear();identity.Clear();rows.Clear();visited=0;truncated=false;
        Walk(root,0);
        return json.Serialize(new object[]{root.Current.Name,root.GetRuntimeId(),identity});
    }
    bool Bound(AutomationElement element) {
        if(!element.Current.IsEnabled || element.Current.IsPassword || element.Current.IsOffscreen)return false;
        for(int i=0;element!=null && i<32;i++) {
            if(element.Current.ProcessId!=pid)return false;
            if(element.Current.NativeWindowHandle==window.ToInt32())return true;
            element=TreeWalker.RawViewWalker.GetParent(element);
        }
        return false;
    }
    public string Handle(string request) {
        var token=last;
        last=null;
        bool started=false;
        try {
            if(request=="admin-read") {
                stamp=Read();
                last=Guid.NewGuid().ToString();
                if(truncated)rows.Clear();
                return json.Serialize(new {observationId=last,rows=rows,truncated=truncated});
            }
            var parts=request.Split('|');
            if(parts.Length!=5 || parts[0]!="admin-act" || token!=parts[1] || !Regex.IsMatch(parts[2],@"^e[1-9]\d{0,2}$") ||
               truncated || stamp!=Read() || truncated)return "stale";
            int index=int.Parse(parts[2].Substring(1))-1;
            string action=parts[3];
            if(index>=controls.Count || Array.IndexOf(actions[index],action)<0)return "refused";
            string value=new UTF8Encoding(false,true).GetString(Convert.FromBase64String(parts[4]));
            var e=controls[index];
            if(!Bound(e) || !confirm() || !Bound(e))return "stale";
            if(action=="fill" || action=="append" || action=="clear") {
                var field=(ValuePattern)e.GetCurrentPattern(ValuePattern.Pattern);
                if(action=="clear")value="";
                if(action=="append")value=field.Current.Value+value;
                if(value.Length>65536 || field.Current.IsReadOnly)return "refused";
                started=true;
                field.SetValue(value);
                // UIA providers may acknowledge SetValue before publishing the new
                // value. Poll only the original field. Never repeat the write.
                for(int check=0;check<8 && Bound(e);check++) {
                    if(field.Current.Value==value)return "verified";
                    System.Threading.Thread.Sleep(20);
                }
            } else if(action=="activate") {
                started=true;e.SetFocus();
            } else if(action=="scroll") {
                if(value!="up" && value!="down")return "refused";
                var scroll=(ScrollPattern)e.GetCurrentPattern(ScrollPattern.Pattern);
                started=true;
                scroll.Scroll(ScrollAmount.NoAmount,value=="up"?ScrollAmount.LargeDecrement:ScrollAmount.LargeIncrement);
            } else if(action=="click") {
                object obj;
                started=true;
                if(e.TryGetCurrentPattern(InvokePattern.Pattern,out obj))((InvokePattern)obj).Invoke();
                else if(e.TryGetCurrentPattern(TogglePattern.Pattern,out obj))((TogglePattern)obj).Toggle();
                else if(e.TryGetCurrentPattern(SelectionItemPattern.Pattern,out obj))((SelectionItemPattern)obj).Select();
                else return "stale";
            } else return "refused";
            return "delivered";
        } catch { return started?"unknown":"refused"; }
    }
}
