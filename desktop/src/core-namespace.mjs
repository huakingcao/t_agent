/** Exact pinned-source adaptation. No broad branding replacements or shared-driver removal. */
export const desktopCorePin='71dd0c84df5ff1b85cbe07bf5bdcef1a51b48238';
export const coreNamespace='TarsAgent';
export const coreGuid='{337ddf92-12b9-46e3-8301-3d55e424bc12}';
export function patchCoreSource(relative,source){
 if(relative==='wgengine/router/osrouter/router_windows.go'){
  // Rule names are global Windows resources. Never remove a standalone VPN's rules.
  for(const [before,after,count] of [['Tailscale-In','TarsAgent-In',7],['Tailscale-Process','TarsAgent-Process',8]]){
   if(source.split(before).length!==count+1)throw new Error(`Pinned-source patch mismatch: ${relative}`);
   source=source.replaceAll(before,after);
  }
  return source;
 }
 const edits={
  'ipn/localapi/localapi.go':[
   ['outConn, err := h.b.Dialer().UserDialViaTailscale(r.Context(), network, addr)', `var outConn net.Conn
	var err error
	if r.Header.Get("Tars-Self-HTTPS") == "true" {
		// Product readiness traverses the actual Serve TLS handler in netstack mode.
		// Only authorized LocalAPI clients and this node's configured HTTPS port qualify.
		if !h.PermitWrite || network != "tcp" || portStr != "443" {
			http.Error(w, "self HTTPS denied", http.StatusForbidden)
			return
		}
		ip, parseErr := netip.ParseAddr(hostStr)
		nm := h.b.NetMapNoPeers()
		self := false
		if parseErr == nil && nm != nil {
			for _, prefix := range nm.GetAddresses().All() { if prefix.Addr() == ip { self = true } }
		}
		if !self { http.Error(w, "self HTTPS destination denied", http.StatusForbidden); return }
		endpoint := netip.AddrPortFrom(ip, 443)
		handler, _ := h.b.TCPHandlerForDst(endpoint, endpoint)
		if handler == nil { http.Error(w, "self HTTPS not configured", http.StatusServiceUnavailable); return }
		var serving net.Conn
		outConn, serving = net.Pipe()
		// Serve transfers the accepted connection to HTTP/TLS goroutines before returning.
		// The bridged peer closes it after TLS completion or cancellation.
		go func() { _ = handler(serving) }()
	} else {
		outConn, err = h.b.Dialer().UserDialViaTailscale(r.Context(), network, addr)
	}`],
  ],
  'cmd/tailscaled/tailscaled_windows.go':[
   ['\t"golang.zx2c4.com/wintun"\n',''],
   ['const serviceName = "Tailscale"','const serviceName = "TarsAgentNetwork"'],
   ['err := wintun.Uninstall()','// Wintun is shared by other VPN applications. Product uninstall removes only its adapter.\n\tvar err error'],
  ],
  'cmd/tailscaled/tailscaled.go':[
   ['case "windows":\n\t\treturn "Tailscale"','case "windows":\n\t\treturn "TarsAgent"'],
   ['strings.EqualFold(filepath.Base(dir), "tailscale")','strings.EqualFold(filepath.Base(dir), "tarsagent")'],
  ],
  'logpolicy/logpolicy.go':[
   ['\t\t\tdir := filepath.Join(os.Getenv("ProgramData"), "Tailscale")','\t\t\tdir := filepath.Join(os.Getenv("ProgramData"), "TarsAgent")'],
   ['\t\tdir := filepath.Join(os.Getenv("LocalAppData"), "Tailscale")','\t\tdir := filepath.Join(os.Getenv("LocalAppData"), "TarsAgent")'],
   ['\t\td := filepath.Join(cacheDir, "Tailscale")','\t\td := filepath.Join(cacheDir, "TarsAgent")'],
   ['\t\t\toldDir := filepath.Join(os.Getenv("LocalAppData"), "Tailscale")','\t\t\toldDir := filepath.Join(os.Getenv("LocalAppData"), "TarsAgent")'],
   ['os.MkdirTemp("", "tailscaled-log-*")','os.MkdirTemp("", "tars-agent-log-*")'],
   ['strings.EqualFold(filepath.Base(exe), "tailscaled.exe")','strings.EqualFold(filepath.Base(exe), "tars-agent-network.exe")'],
  ],
  'net/tstun/tun_windows.go':[['tun.WintunTunnelType = "Tailscale"','tun.WintunTunnelType = "TarsAgent"']],
  'tsconst/tsconst.go':[
   ['const WintunInterfaceDesc = "Tailscale Tunnel"','const WintunInterfaceDesc = "TarsAgent Tunnel"'],
   ['const WintunInterfaceGUID = "{37217669-42da-4657-a55b-0d995d328250}"',`const WintunInterfaceGUID = "${coreGuid}"`],
  ],
  'cmd/tailscaled/syspolicy.go':[['return filepath.Join(pd, "Tailscale", "syspolicy.json")','return filepath.Join(pd, "TarsAgent", "syspolicy.json")']],
  'paths/paths.go':[
   ['return `\\\\.\\pipe\\tailscale-` + u.Uid','return `\\\\.\\pipe\\tarsagent-` + u.Uid'],
   ['return WindowsProtectedPipePrefix + `Tailscale\\tailscaled`','return WindowsProtectedPipePrefix + `TarsAgent\\network`'],
   ['return filepath.Join(os.Getenv("ProgramData"), "Tailscale", "server-state.conf")','return filepath.Join(os.Getenv("ProgramData"), "TarsAgent", "server-state.conf")'],
   ['return filepath.Join(os.Getenv("LocalAppData"), "Tailscale", "server-state.conf")','return filepath.Join(os.Getenv("LocalAppData"), "TarsAgent", "server-state.conf")'],
  ],
  'paths/paths_windows.go':[
   ['strings.ToLower(filepath.Base(dirPath)) != "tailscale"','strings.ToLower(filepath.Base(dirPath)) != "tarsagent"'],
  ],
  'util/winutil/winutil_windows.go':[
   ['regBase       = `SOFTWARE\\Tailscale IPN`','regBase       = `SOFTWARE\\TarsAgent`'],
   ['regPolicyBase = `SOFTWARE\\Policies\\Tailscale`','regPolicyBase = `SOFTWARE\\Policies\\TarsAgent`'],
  ],
 }[relative];
 if(!edits)throw new Error('Unsupported source patch target');
 for(const [before,after] of edits){if(source.split(before).length!==2)throw new Error(`Pinned-source patch mismatch: ${relative}`);source=source.replace(before,after)}
 return source;
}
export const corePatchFiles=['wgengine/router/osrouter/router_windows.go','ipn/localapi/localapi.go','cmd/tailscaled/syspolicy.go','logpolicy/logpolicy.go','cmd/tailscaled/tailscaled_windows.go','cmd/tailscaled/tailscaled.go','net/tstun/tun_windows.go','tsconst/tsconst.go','paths/paths.go','paths/paths_windows.go','util/winutil/winutil_windows.go'];
