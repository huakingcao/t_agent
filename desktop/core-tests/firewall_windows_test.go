// Copyright (c) Tars Agent contributors
// SPDX-License-Identifier: BSD-3-Clause

package osrouter

import (
 "encoding/json"
 "os"
 "strings"
 "testing"
)

// The native test binary stands in for netsh, recording the actual subprocess
// arguments used by doSet. No host firewall or standalone VPN is modified.
func TestMain(m *testing.M) {
 if target := os.Getenv("TARS_FIREWALL_COMMAND_RECORD"); target != "" {
  file, err := os.OpenFile(target, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0600)
  if err != nil { os.Exit(2) }
  err = json.NewEncoder(file).Encode(os.Args[1:])
  file.Close()
  if err != nil { os.Exit(3) }
  os.Exit(0)
 }
 os.Exit(m.Run())
}

func TestTarsFirewallRuleIsolation(t *testing.T) {
 record := t.TempDir()+"/commands.jsonl"
 t.Setenv("TARS_FIREWALL_COMMAND_RECORD", record)
 executable, err := os.Executable()
 if err != nil { t.Fatal(err) }
 ft := &firewallTweaker{logf:t.Logf, netshPath:executable}
 ft.netshPathOnce.Do(func(){})
 if err := ft.doSet([]string{"100.81.188.39/32"}, false, true, true, nil); err != nil { t.Fatal(err) }
 // A subsequent clear must only remove product-owned address rules.
 if err := ft.doSet(nil, false, true, false, nil); err != nil { t.Fatal(err) }
 bytes, err := os.ReadFile(record)
 if err != nil { t.Fatal(err) }
 lines := strings.Split(strings.TrimSpace(string(bytes)), "\n")
 if len(lines)!=5 { t.Fatalf("expected 5 actual commands, got %d",len(lines)) }
 want:=[]string{"TarsAgent-In","TarsAgent-Process","TarsAgent-Process","TarsAgent-In","TarsAgent-In"}
 actions:=[]string{"delete","delete","add","add","delete"}
 for i,line:=range lines {
  var args []string
  if err:=json.Unmarshal([]byte(line), &args);err!=nil { t.Fatal(err) }
  if len(args)<6 || args[0]!="advfirewall" || args[1]!="firewall" || args[2]!=actions[i] || args[3]!="rule" || args[4]!="name="+want[i] {
   t.Fatalf("foreign or incorrect firewall command %v",args)
  }
 }
}
