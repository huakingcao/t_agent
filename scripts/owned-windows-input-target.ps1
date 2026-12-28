# Test-only interactive window on the disposable Windows VM.
if ($env:COMPUTERNAME -ne 'TARS-ACCEPTANCE') { throw 'Owned Windows VM required' }
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;using System.Text;public class HkOwnedFocus{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder b,int n);}'
$form = New-Object Windows.Forms.Form
$form.Text = 'HkAagent Owned Generic Input'
$form.Location = New-Object Drawing.Point(30,30)
$form.Size = New-Object Drawing.Size(700,450)
$form.StartPosition = 'Manual'
$form.TopMost = $true
$text = New-Object Windows.Forms.RichTextBox
$text.Multiline = $true
$text.Dock = 'Fill'
$form.Controls.Add($text)
$script:lastKey = ''
$text.Add_KeyDown({$script:lastKey=$_.KeyData.ToString()})
$timer = New-Object Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
    $title = New-Object Text.StringBuilder(512)
    [HkOwnedFocus]::GetWindowText([HkOwnedFocus]::GetForegroundWindow(),$title,512) | Out-Null
    [IO.File]::WriteAllText('C:\TarsAcceptance\owned-current-focus-state.json',(@{text=$text.Text;foreground=$title.ToString();lastKey=$script:lastKey;selection=$text.SelectionLength} | ConvertTo-Json -Compress),(New-Object Text.UTF8Encoding($false)))
})
$form.Add_Shown({$text.Focus();$timer.Start()})
[Windows.Forms.Application]::Run($form)
