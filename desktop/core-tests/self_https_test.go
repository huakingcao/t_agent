package localapi

import (
 "net/http/httptest"
 "testing"
 "net/netip"
 "tailscale.com/types/netmap"
 "tailscale.com/tailcfg"
)
func TestTarsSelfHTTPSRejectsUntrustedDestination(t *testing.T) {
 for _, tc := range []struct{name, host, port, network string; write bool}{
  {"no-write", "100.81.188.39", "443", "tcp", false},
  {"wrong-port", "100.81.188.39", "80", "tcp", true},
  {"wrong-network", "100.81.188.39", "443", "udp", true},
  {"foreign-host", "100.81.188.39", "443", "tcp", true},
  {"loopback", "127.0.0.1", "443", "tcp", true},
  {"hostname", "foreign.example", "443", "tcp", true},
 } {
  t.Run(tc.name,func(t *testing.T){
   h := handlerForTest(t,&Handler{PermitRead:true,PermitWrite:tc.write,b:newTestLocalBackend(t)})
   req:=httptest.NewRequest("POST","http://local-tailscaled.sock/localapi/v0/dial",nil)
   req.Header.Set("Connection","upgrade");req.Header.Set("Upgrade","ts-dial")
   req.Header.Set("Dial-Host",tc.host);req.Header.Set("Dial-Port",tc.port);req.Header.Set("Dial-Network",tc.network);req.Header.Set("Tars-Self-HTTPS","true")
   response:=httptest.NewRecorder();h.serveDial(response,req)
   if response.Code!=403{t.Fatalf("rejected request status=%d",response.Code)}
  })
 }
}

func TestTarsSelfHTTPSRequiresConfiguredServe(t *testing.T) {
 ip:=netip.MustParseAddr("100.81.188.39")
 b:=newTestLocalBackend(t)
 b.ForTest().SetNetMap(&netmap.NetworkMap{SelfNode:(&tailcfg.Node{Addresses:[]netip.Prefix{netip.PrefixFrom(ip,32)}}).View()})
 h:=handlerForTest(t,&Handler{PermitRead:true,PermitWrite:true,b:b})
 req:=httptest.NewRequest("POST","http://local-tailscaled.sock/localapi/v0/dial",nil)
 req.Header.Set("Connection","upgrade");req.Header.Set("Upgrade","ts-dial");req.Header.Set("Dial-Host",ip.String());req.Header.Set("Dial-Port","443");req.Header.Set("Tars-Self-HTTPS","true")
 response:=httptest.NewRecorder();h.serveDial(response,req)
 if response.Code!=503{t.Fatalf("unconfigured HTTPS status=%d",response.Code)}
}
