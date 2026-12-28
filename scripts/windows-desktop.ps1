param([Parameter(Mandatory=$true)][string]$RequestBase64)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$request=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($RequestBase64)) | ConvertFrom-Json
if ($request.action -notin @('desktopStatus','displayModes','setDisplayMode','geometry','screenshot','windows','click','drag','type','key','scroll','focus')) { throw 'Unsupported desktop action' }
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public class TarsNative {
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetUserObjectInformation(IntPtr handle,int index,StringBuilder value,uint length,out uint needed);
 public static bool InteractiveDesktopAvailable(){var desktop=OpenInputDesktop(0,false,1);if(desktop==IntPtr.Zero)return false;
 try{var name=new StringBuilder(256);uint needed;return GetUserObjectInformation(desktop,2,name,512,out needed)&&String.Equals(name.ToString(),"Default",StringComparison.OrdinalIgnoreCase);}finally{CloseDesktop(desktop);}}
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] public struct DEVMODE {
 [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string device;public ushort spec,driver,size,extra;public uint fields;public int x,y;public uint orientation,fixedOutput;public short color,duplex,yres,tt,collate;
 [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string form;public ushort logPixels;public uint bits,width,height,flags,frequency,icmMethod,icmIntent,media,dither,reserved1,reserved2,panningWidth,panningHeight;
 }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool EnumDisplaySettings(string device,int mode,ref DEVMODE value);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int ChangeDisplaySettingsEx(string device,ref DEVMODE value,IntPtr hwnd,uint flags,IntPtr param);
 static DEVMODE Mode(){var m=new DEVMODE();m.size=(ushort)Marshal.SizeOf(typeof(DEVMODE));return m;}
 public class DisplayMode {public string id;public uint width,height;}
 public class DisplayOutput {public string id="primary",current;public DisplayMode[] modes;}
 static string ModeId(DEVMODE m){return m.width+"x"+m.height+"@"+m.frequency;}
 public static DisplayOutput DisplayModes(){var current=Mode();if(!EnumDisplaySettings(null,-1,ref current))throw new Exception("Display modes unavailable");var result=new List<DisplayMode>();var ids=new HashSet<string>();
 for(int i=0;i<4096;i++){var m=Mode();if(!EnumDisplaySettings(null,i,ref m))break;if(m.bits!=current.bits||(long)m.width*m.height>16777216)continue;var id=ModeId(m);if(ids.Add(id))result.Add(new DisplayMode{id=id,width=m.width,height=m.height});}
 return new DisplayOutput{current=ModeId(current),modes=result.ToArray()};}
 public static void SetDisplayMode(string output,string id){if(output!="primary")throw new Exception("Unsupported display output");var current=Mode();EnumDisplaySettings(null,-1,ref current);
 for(int i=0;i<4096;i++){var m=Mode();if(!EnumDisplaySettings(null,i,ref m))break;if(m.bits==current.bits&&ModeId(m)==id){if(ChangeDisplaySettingsEx(null,ref m,IntPtr.Zero,2,IntPtr.Zero)!=0)throw new Exception("Windows rejected display test");if(ChangeDisplaySettingsEx(null,ref m,IntPtr.Zero,0,IntPtr.Zero)!=0)throw new Exception("Windows rejected display change");return;}}throw new Exception("Unsupported display mode");}
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,int data,UIntPtr extra);
 [DllImport("user32.dll")] public static extern void keybd_event(byte key,byte scan,uint flags,UIntPtr extra);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int command);
 [DllImport("user32.dll")] static extern bool EnumWindows(EnumCallback callback,IntPtr param);
 delegate bool EnumCallback(IntPtr h,IntPtr param);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder text,int count);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out RECT rect);
 [StructLayout(LayoutKind.Sequential)] struct RECT {public int left,top,right,bottom;}
 public class Window {public string id,title;public int x,y,width,height;}
 public static Window[] Windows(){var result=new List<Window>();EnumWindows((h,p)=>{var t=new StringBuilder(1024);GetWindowText(h,t,1024);RECT r;if(IsWindowVisible(h)&&t.Length>0&&GetWindowRect(h,out r))result.Add(new Window{id="0x"+h.ToInt64().ToString("x"),title=t.ToString(),x=r.left,y=r.top,width=r.right-r.left,height=r.bottom-r.top});return true;},IntPtr.Zero);return result.ToArray();}
 [StructLayout(LayoutKind.Sequential)] struct KEYBOARD {public ushort vk,scan;public uint flags,time;public UIntPtr extra;}
 [StructLayout(LayoutKind.Sequential)] struct MOUSE {public int x,y;public uint data,flags,time;public UIntPtr extra;}
 [StructLayout(LayoutKind.Explicit)] struct UNION {[FieldOffset(0)] public KEYBOARD keyboard;[FieldOffset(0)] public MOUSE mouse;}
 [StructLayout(LayoutKind.Sequential)] struct INPUT {public uint type;public UNION data;}
 [DllImport("user32.dll",SetLastError=true)] static extern uint SendInput(uint count,INPUT[] inputs,int size);
 public static void Text(string text){foreach(char c in text){var down=new INPUT{type=1,data=new UNION{keyboard=new KEYBOARD{scan=c,flags=4}}};var up=down;up.data.keyboard.flags=6;if(SendInput(2,new INPUT[]{down,up},Marshal.SizeOf(typeof(INPUT)))!=2)throw new Exception("Input blocked by Windows desktop permissions");}}
}
'@
[void][TarsNative]::SetProcessDPIAware()
$b=[Windows.Forms.SystemInformation]::VirtualScreen
if ($b.Width -lt 1 -or $b.Height -lt 1) { throw 'No interactive desktop' }
$a=$request.args
function Move-Pointer($x,$y) {
 if($null -eq $x -or $null -eq $y -or $x -lt 0 -or $y -lt 0 -or $x -ge $b.Width -or $y -ge $b.Height){throw 'Invalid desktop point'}
 [void][TarsNative]::SetCursorPos($b.X+[int]$x,$b.Y+[int]$y)
}
function Mouse-Event([uint32]$flag,[int]$data=0){[TarsNative]::mouse_event($flag,0,0,$data,[UIntPtr]::Zero)}
$result=@{ok=$true}
switch ($request.action) {
 'desktopStatus' {$result=@{available=[TarsNative]::InteractiveDesktopAvailable();width=$b.Width;height=$b.Height;originX=$b.X;originY=$b.Y}}
 'displayModes' {$o=[TarsNative]::DisplayModes();$result=@{outputs=@($o);supported=($o.modes.Length -gt 1)}}
 'setDisplayMode' {[TarsNative]::SetDisplayMode([string]$a.output,[string]$a.mode)}
 'geometry' {$result=@{width=$b.Width;height=$b.Height;originX=$b.X;originY=$b.Y}}
 'screenshot' {
  $bitmap=[Drawing.Bitmap]::new($b.Width,$b.Height);$graphics=[Drawing.Graphics]::FromImage($bitmap);$stream=[IO.MemoryStream]::new()
  try{$graphics.CopyFromScreen($b.Location,[Drawing.Point]::Empty,$b.Size);$bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png);$result=@{data=[Convert]::ToBase64String($stream.ToArray())}}
  finally{$stream.Dispose();$graphics.Dispose();$bitmap.Dispose()}
 }
 'windows' {$result=@([TarsNative]::Windows())}
 'click' {
  Move-Pointer $a.x $a.y
  $button=1;if($null -ne $a.button){$button=[int]$a.button};$count=1;if($null -ne $a.count){$count=[int]$a.count}
  if($button -notin 1,2,3 -or $count -notin 1,2){throw 'Invalid click'}
  $down=@{1=2;2=32;3=8}[$button];$up=@{1=4;2=64;3=16}[$button]
  for($i=0;$i -lt $count;$i++){try{Mouse-Event $down}finally{Mouse-Event $up};Start-Sleep -Milliseconds 100}
 }
 'drag' {Move-Pointer $a.x $a.y;try{Mouse-Event 2;Start-Sleep -Milliseconds 60;Move-Pointer $a.toX $a.toY}finally{Mouse-Event 4}}
 'type' {if($null -eq $a.text -or $a.text.Length -gt 10000){throw 'Invalid text'};[TarsNative]::Text([string]$a.text)}
 'key' {
  $map=@{ctrl=17;alt=18;shift=16;super_L=91;Escape=27;Return=13;Tab=9;BackSpace=8;Delete=46;Left=37;Right=39;Up=38;Down=40;Home=36;End=35;Page_Up=33;Page_Down=34}
  $keys=@();foreach($key in ([string]$a.key).Split('+')){if($map.ContainsKey($key)){$keys+=[byte]$map[$key]}elseif($key -match '^F([1-9]|1[0-2])$'){$keys+=[byte](111+[int]$Matches[1])}elseif($key -match '^[a-zA-Z0-9]$'){$keys+=[byte][char]$key.ToUpperInvariant()}else{throw 'Invalid key'}}
  try{foreach($vk in $keys){[TarsNative]::keybd_event($vk,0,0,[UIntPtr]::Zero)}}finally{[array]::Reverse($keys);foreach($vk in $keys){[TarsNative]::keybd_event($vk,0,2,[UIntPtr]::Zero)}}
 }
 'scroll' {
  if($null -ne $a.x -or $null -ne $a.y){Move-Pointer $a.x $a.y}
  $amount=3;if($null -ne $a.amount){$amount=[int]$a.amount};if($amount -lt 1 -or $amount -gt 20 -or $a.direction -notin 'up','down','left','right'){throw 'Invalid scroll'}
  $flag=2048;$sign=1;if($a.direction -in 'left','right'){$flag=4096};if($a.direction -in 'down','left'){$sign=-1};Mouse-Event $flag ($sign*$amount*120)
 }
 'focus' {if($a.window -notmatch '^0x[0-9a-f]{1,16}$'){throw 'Invalid window'};$h=[IntPtr]::new([Convert]::ToInt64($a.window.Substring(2),16));[void][TarsNative]::ShowWindow($h,9);if(-not [TarsNative]::SetForegroundWindow($h)){throw 'Windows refused foreground focus'}}
}
ConvertTo-Json -InputObject $result -Depth 6 -Compress
