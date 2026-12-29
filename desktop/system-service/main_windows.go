package main

import (
 "fmt"
 "os"
 "os/exec"
 "path/filepath"
 "time"
 "golang.org/x/sys/windows/svc"
)

type gateway struct{ root, entry, name string }
func (g gateway) Execute(_ []string, requests <-chan svc.ChangeRequest, status chan<- svc.Status) (bool,uint32) {
 status <- svc.Status{State:svc.StartPending}
 status <- svc.Status{State:svc.Running,Accepts:svc.AcceptStop|svc.AcceptShutdown}
 retries:=0
 for {
  args:=[]string{filepath.Join(g.root,"resources","tars-service",g.entry)}
  if g.name=="TarsAgentDesktopGateway" {args=append(args,"gateway")}
  args=append(args,filepath.Join(g.root,"resources","tars-runtime"),filepath.Join(os.Getenv("ProgramData"),"TarsAgent","desktop"))
  command:=exec.Command(filepath.Join(g.root,"tars-agent-desktop.exe"),args...)
  command.Env=append(os.Environ(),"ELECTRON_RUN_AS_NODE=1")
  logDirectory:=filepath.Join(os.Getenv("ProgramData"),"TarsAgent","desktop")
  if info,err:=os.Stat(filepath.Join(logDirectory,g.name+".log"));err==nil&&info.Size()>2*1024*1024{os.Remove(filepath.Join(logDirectory,g.name+".previous.log"));os.Rename(filepath.Join(logDirectory,g.name+".log"),filepath.Join(logDirectory,g.name+".previous.log"))}
  log,err:=os.OpenFile(filepath.Join(logDirectory,g.name+".log"),os.O_APPEND|os.O_CREATE|os.O_WRONLY,0600)
  if err!=nil{return true,1}
  command.Stdout=log;command.Stderr=log
  if err=command.Start();err!=nil{log.Close();return true,2}
  done:=make(chan error,1);go func(){done<-command.Wait()}()
  running:=true
  for running {
   select {
   case request:=<-requests:
    switch request.Cmd {
    case svc.Interrogate:status<-request.CurrentStatus
    case svc.Stop,svc.Shutdown:
     status<-svc.Status{State:svc.StopPending}
     exec.Command("taskkill.exe","/PID",fmt.Sprint(command.Process.Pid),"/T","/F").Run()
     select{case <-done:case <-time.After(15*time.Second):}
     log.Close();return false,0
    }
   case <-done:log.Close();running=false
   }
  }
  retries++;if retries>=5{return true,3}
  select{
  case request:=<-requests:
   if request.Cmd==svc.Stop||request.Cmd==svc.Shutdown {status<-svc.Status{State:svc.StopPending};return false,0}
  case <-time.After(time.Duration(retries)*3*time.Second):
  }
 }
}
func main(){
 executable,err:=os.Executable();if err!=nil{os.Exit(1)}
 // This executable is fixed inside resources/tars-service; no user-controlled command arguments.
 root:=filepath.Dir(filepath.Dir(filepath.Dir(executable)))
 name,entry:="TarsAgentDesktopGateway","system-desktop.mjs"
 switch filepath.Base(executable){
 case "tars-system-desktop.exe":
 case "tars-power-control.exe":name,entry="TarsAgentPower","power-service.mjs"
 default:os.Exit(1)
 }
 if err=svc.Run(name,gateway{root:root,entry:entry,name:name});err!=nil{os.Exit(1)}
}
