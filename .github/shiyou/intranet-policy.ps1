#Requires -RunAsAdministrator
# For an administrator managing a DEDICATED Windows account. This rule applies
# to every program that runs under that account, including third-party tools.
# Setup never executes this script. Use -WhatIf to inspect, -Remove to undo.
[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory)] [string] $DedicatedAccount,
    [switch] $Remove
)
$ErrorActionPreference = 'Stop'
$account = [System.Security.Principal.NTAccount]::new($DedicatedAccount)
$sid = $account.Translate([System.Security.Principal.SecurityIdentifier]).Value
if ($sid -notmatch '^S-1-5-21-\d+-\d+-\d+-\d+$') { throw 'Specify a dedicated local or domain user.' }
if (!(Get-CimInstance -ClassName Win32_UserAccount -Filter "SID='$sid'")) { throw 'The target must be a user account.' }
$name = "Shiyou-Intranet-$sid"

if ($Remove) {
    if ($PSCmdlet.ShouldProcess($DedicatedAccount, 'Remove the shiyou outbound restriction')) {
        Remove-NetFirewallRule -Name $name -PolicyStore PersistentStore
    }
    return
}

# Complement of IPv4 loopback, RFC 1918, IPv6 loopback and unique-local space.
# Windows evaluates IPv4-mapped traffic at the IPv4 layer.
$blocked = @(
    '0.0.0.0-9.255.255.255', '11.0.0.0-126.255.255.255',
    '128.0.0.0-172.15.255.255', '172.32.0.0-192.167.255.255',
    '192.169.0.0-255.255.255.255', '::2-fbff:ffff:ffff:ffff:ffff:ffff:ffff:ffff',
    'fe00::/7'
)
if (Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object { !$_.Enabled }) {
    throw 'Enable the Windows firewall on all profiles using your managed policy first.'
}
if (!$PSCmdlet.ShouldProcess($DedicatedAccount, 'Block non-intranet destinations for ALL programs on this account')) { return }
New-NetFirewallRule -PolicyStore PersistentStore -Name $name -DisplayName "shiyou intranet ($DedicatedAccount)" -Enabled True -Profile Any -Direction Outbound -Action Block -LocalUser "D:(A;;CC;;;$sid)" -RemoteAddress $blocked | Out-Null
$active = Get-NetFirewallRule -Name $name -PolicyStore ActiveStore
if ($active.Enabled -ne 'True' -or $active.Action -ne 'Block') { throw 'Check managed firewall policy and rule merging.' }
Write-Host "Registered $name. Verify actual egress and your internal model and MCP endpoints."
