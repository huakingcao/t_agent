// Product LocalAPI bridge. Uses upstream Windows identification-level pipe access
// and verifies the pipe owner/DACL before transmitting credentials or account state.
package main

import (
 "bytes"
 "context"
 "encoding/json"
 "errors"
 "io"
 "net"
 "net/http"
 "os"
 "strings"
 "time"
 "tailscale.com/safesocket"
)

type request struct {Socket string; Method string; Endpoint string; Body json.RawMessage; IfMatch string}
type response struct {Status int `json:"status"`; Body json.RawMessage `json:"body,omitempty"`; Error string `json:"error,omitempty"`; ETag string `json:"etag,omitempty"`}
func execute() response {
 var args request
 decoder:=json.NewDecoder(io.LimitReader(os.Stdin,65537));decoder.DisallowUnknownFields()
 if decoder.Decode(&args)!=nil{return response{Error:"Invalid bridge request"}}
 if decoder.Decode(new(any))!=io.EOF{return response{Error:"Invalid trailing request"}}
 systemPipe:=args.Socket==`\\.\pipe\ProtectedPrefix\Administrators\TarsAgent\network`
 if !systemPipe&&!strings.HasPrefix(args.Socket,`\\.\pipe\TarsAgentNetwork-`){return response{Error:"Invalid private pipe"}}
 methods:=map[string]bool{"GET":true,"POST":true,"PATCH":true}
 endpoints:=map[string]bool{"status":true,"start":true,"login-interactive":true,"prefs":true,"logout":true,"serve-config":true}
 if !methods[args.Method]||!endpoints[args.Endpoint]{return response{Error:"Unsupported bridge operation"}}
 ctx,cancel:=context.WithTimeout(context.Background(),15*time.Second);defer cancel()
 transport:=&http.Transport{DialContext:func(ctx context.Context,_,_ string)(net.Conn,error){
  // The exact protected-prefix name can only be created by an administrator.
  // Per-user prototype pipes continue to require owner and exclusive-DACL checks.
  if systemPipe{return safesocket.ConnectContext(ctx,args.Socket)}
  return safesocket.ConnectCurrentUserContext(ctx,args.Socket)
 }}
 defer transport.CloseIdleConnections()
 client:=&http.Client{Transport:transport,CheckRedirect:func(*http.Request,[]*http.Request)error{return errors.New("Redirect rejected")}}
 req,err:=http.NewRequestWithContext(ctx,args.Method,"http://local-tailscaled.sock/localapi/v0/"+args.Endpoint,bytes.NewReader(args.Body))
 if err!=nil{return response{Error:"Invalid local API request"}}
 req.Header.Set("Content-Type","application/json")
 if len(args.IfMatch)>200||strings.ContainsAny(args.IfMatch,"\r\n"){return response{Error:"Invalid configuration version"}}
 if args.Endpoint=="serve-config"&&args.Method=="POST"{req.Header.Set("If-Match",args.IfMatch)}
 reply,err:=client.Do(req)
 if err!=nil{return response{Error:"Private core pipe unavailable or identity check failed"}}
 defer reply.Body.Close()
 body,err:=io.ReadAll(io.LimitReader(reply.Body,2*1024*1024+1))
 if err!=nil||len(body)>2*1024*1024{return response{Error:"Private core response exceeded bounds"}}
 if len(body)==0{body=[]byte(`{}`)}
 if !json.Valid(body){return response{Status:reply.StatusCode,Error:"Private core returned invalid JSON"}}
 return response{Status:reply.StatusCode,Body:body,ETag:reply.Header.Get("ETag")}
}
func main(){json.NewEncoder(os.Stdout).Encode(execute())}
