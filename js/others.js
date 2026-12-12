/* Windows PowerShell、交换机命令行、MySQL 客户端模拟引擎，以及统一入口 OT.run */
(function (G) {
  const OT = G.OT;
  const NOTE = s => `（提示：${s}）`;
  const pad = (s, n) => String(s).padEnd(n);
  const lpad = (s, n) => String(s).padStart(n);
  let S;
  const E = m => { S.err = true; return m; };

  /* ======================= Windows ======================= */
  const WIN_IP = '10.10.20.30';
  const W_SVCS = () => [
    ['MSSQLSERVER', 'SQL Server (MSSQLSERVER)', 'Running'], ['Spooler', 'Print Spooler', S.win.svc.Spooler], ['TermService', 'Remote Desktop Services', 'Running'],
    ['W3SVC', 'World Wide Web Publishing Service', S.win.svc.W3SVC], ['WAS', 'Windows Process Activation Service', 'Running'], ['WinRM', 'Windows Remote Management (WS-Management)', 'Running'],
    ['wuauserv', 'Windows Update', 'Stopped'], ['CrmSync', 'CRM Sync Agent', 'Running'], ['Dnscache', 'DNS Client', 'Running']];
  const W_PROCS = () => [
    [4, 'System', 144, 0], [912, 'svchost', 14220, 2.1], [1124, 'svchost', 22516, 15.3], [2210, 'sqlservr', 1845332, 812.4], [3388, 'CrmSync', 256104, 120.9], [4120, 'explorer', 88412, 30.2], [5012, 'powershell', 72110, 3.4]]
    .concat(S.win.svc.W3SVC === 'Running' ? [[6120, 'w3wp', 182300, 12.7]] : []).filter(p => !S.win.killed.includes(p[0]));
  function wPing(host, n = 4) {
    const ip = OT.resolve(host);
    if (!ip) return E(`Ping request could not find host ${host}. Please check the name and try again.`);
    const ok = OT.pingable(ip) || ip === WIN_IP;
    const L = ['', `Pinging ${host}${ip !== host ? ' [' + ip + ']' : ''} with 32 bytes of data:`];
    for (let i = 0; i < n; i++) L.push(ok ? `Reply from ${ip}: bytes=32 time${OT.WAN[ip] ? '=' + OT.WAN[ip] + 'ms' : '<1ms'} TTL=${OT.WAN[ip] ? 52 : ip === '10.10.20.1' ? 255 : 64}` : 'Request timed out.');
    L.push('', `Ping statistics for ${ip}:`, `    Packets: Sent = ${n}, Received = ${ok ? n : 0}, Lost = ${ok ? 0 : n} (${ok ? 0 : 100}% loss),`);
    if (ok) L.push('Approximate round trip times in milli-seconds:', `    Minimum = ${OT.WAN[ip] || 0}ms, Maximum = ${OT.WAN[ip] || 0}ms, Average = ${OT.WAN[ip] || 0}ms`);
    else S.err = true;
    return L.join('\n');
  }
  function wTnc(host, port) {
    const ip = OT.resolve(host);
    if (!ip) return E(`WARNING: Name resolution of ${host} failed\n\nComputerName   : ${host}\nRemoteAddress  :\nPingSucceeded  : False`);
    if (!port) { const ok = OT.pingable(ip); return `\nComputerName           : ${host}\nRemoteAddress          : ${ip}\nInterfaceAlias         : Ethernet0\nSourceAddress          : ${WIN_IP}\nPingSucceeded          : ${ok ? 'True' : 'False'}\nPingReplyDetails (RTT) : ${ok ? (OT.WAN[ip] || 0) + ' ms' : '0 ms'}`; }
    const st = ip === WIN_IP || ip === '127.0.0.1' ? ([80].includes(+port) ? (S.win.svc.W3SVC === 'Running' ? 'open' : 'refused') : [3389, 1433, 135, 445, 5985].includes(+port) ? 'open' : 'refused') : OT.portState(ip, +port, 'remote');
    const ok = st === 'open';
    return (ok ? '' : `WARNING: TCP connect to (${ip} : ${port}) failed\n`) + `\nComputerName     : ${host}\nRemoteAddress    : ${ip}\nRemotePort       : ${port}\nInterfaceAlias   : Ethernet0\nSourceAddress    : ${WIN_IP}\nTcpTestSucceeded : ${ok ? 'True' : 'False'}`;
  }
  function netstatAno() {
    const rows = [['TCP', '0.0.0.0:135', '0.0.0.0:0', 'LISTENING', 912], ['TCP', '0.0.0.0:445', '0.0.0.0:0', 'LISTENING', 4], ['TCP', '0.0.0.0:1433', '0.0.0.0:0', 'LISTENING', 2210], ['TCP', '0.0.0.0:3389', '0.0.0.0:0', 'LISTENING', 1124], ['TCP', '0.0.0.0:5985', '0.0.0.0:0', 'LISTENING', 4]];
    if (S.win.svc.W3SVC === 'Running') rows.unshift(['TCP', '0.0.0.0:80', '0.0.0.0:0', 'LISTENING', 4]);
    rows.push(['TCP', WIN_IP + ':3389', '10.10.20.88:53122', 'ESTABLISHED', 1124], ['TCP', WIN_IP + ':51544', '10.10.30.20:3306', 'ESTABLISHED', 3388], ['UDP', '0.0.0.0:123', '*:*', '', 1340]);
    return ['', 'Active Connections', '', '  Proto  Local Address          Foreign Address        State           PID'].concat(rows.filter(r => !S.win.killed.includes(r[4])).map(r => `  ${pad(r[0], 6)} ${pad(r[1], 22)} ${pad(r[2], 22)} ${pad(r[3], 15)} ${r[4]}`)).join('\n');
  }
  function tasklist(a) {
    const all = a.join(' ');
    let P = W_PROCS();
    const fm = all.match(/pid\s+eq\s+(\d+)/i); if (fm) P = P.filter(p => p[0] === +fm[1]);
    const im = all.match(/imagename\s+eq\s+(\S+?)"?$/i); if (im) P = P.filter(p => (p[1] + '.exe').toLowerCase() === im[1].toLowerCase().replace(/"/g, ''));
    if (!P.length) return 'INFO: No tasks are running which match the specified criteria.';
    if (/\/svc/i.test(all)) return ['', 'Image Name                     PID Services', '========================= ======== ============================================'].concat(P.map(p => `${pad(p[1] + '.exe', 25)} ${lpad(p[0], 8)} ${{ 1124: 'TermService', 912: 'RpcSs', 2210: 'MSSQLSERVER', 3388: 'CrmSync', 6120: 'W3SVC' }[p[0]] || 'N/A'}`)).join('\n');
    return ['', 'Image Name                     PID Session Name        Session#    Mem Usage', '========================= ======== ================ =========== ============'].concat(P.map(p => `${pad(p[1] === 'System' ? 'System' : p[1] + '.exe', 25)} ${lpad(p[0], 8)} ${pad(p[0] === 4120 || p[0] === 5012 ? 'RDP-Tcp#3' : 'Services', 16)} ${lpad(p[0] === 4120 || p[0] === 5012 ? 2 : 0, 11)} ${lpad(p[2].toLocaleString('en-US') + ' K', 12)}`)).join('\n');
  }
  const WFS = {
    'C:\\': [['d', 'inetpub'], ['d', 'Program Files'], ['d', 'Users'], ['d', 'Windows'], ['d', 'Logs']],
    'C:\\Users\\Administrator': [['d', 'Desktop'], ['d', 'Documents'], ['d', 'Downloads'], ['-', 'notes.txt']],
    'C:\\inetpub': [['d', 'wwwroot'], ['d', 'logs']],
    'C:\\inetpub\\wwwroot': [['-', 'index.html'], ['-', 'web.config']],
    'C:\\Logs': [['-', 'CrmSync.log']]
  };
  const WFILES = {
    'C:\\Windows\\System32\\drivers\\etc\\hosts': '# Copyright (c) 1993-2009 Microsoft Corp.\n#\n# 127.0.0.1       localhost\n10.10.30.20     db.corp.local',
    'C:\\Users\\Administrator\\notes.txt': '本机 WIN-APP01 10.10.20.30：IIS 站点 + SQL Server + CRM 同步程序',
    'C:\\Logs\\CrmSync.log': '2026-12-12 08:40:12 INFO  Sync started\n2026-12-12 08:41:03 ERROR W3SVC unavailable, retry in 60s\n2026-12-12 09:00:00 INFO  Synced 1,204 records',
    'C:\\inetpub\\wwwroot\\web.config': '<configuration>\n  <system.webServer>\n    <defaultDocument enabled="true" />\n  </system.webServer>\n</configuration>'
  };
  function wpath(p) {
    if (!p) return S.win.cwd;
    p = p.replace(/\//g, '\\').replace(/^"|"$/g, '');
    if (/^[a-z]:\\?$/i.test(p)) return p[0].toUpperCase() + ':\\';
    if (!/^[a-z]:/i.test(p)) p = S.win.cwd.replace(/\\$/, '') + '\\' + p;
    const parts = []; for (const s of p.slice(3).split('\\')) { if (!s || s === '.') continue; if (s === '..') parts.pop(); else parts.push(s); }
    const r = p.slice(0, 2).toUpperCase() + '\\' + parts.join('\\');
    const keys = Object.keys(WFS).concat(Object.keys(WFILES));
    return keys.find(k => k.toLowerCase() === r.toLowerCase()) || r;
  }
  function wEvents(n, errOnly) {
    let ev = [['12/12/2026 8:41:03 AM', 7034, 'Error', 'Service Control Manager', 'The World Wide Web Publishing Service service terminated unexpectedly.  It has done this 3 time(s).'],
      ['12/12/2026 8:40:55 AM', 2013, 'Warning', 'srv', 'The C: disk is at or near capacity.  You may need to delete some files.'],
      ['12/12/2026 8:40:51 AM', 5011, 'Warning', 'WAS', 'A process serving application pool \'CrmPool\' suffered a fatal communication error with the Windows Process Activation Service.'],
      ['12/12/2026 3:00:12 AM', 7036, 'Information', 'Service Control Manager', 'The Windows Update service entered the stopped state.'],
      ['12/11/2026 11:58:40 PM', 1014, 'Warning', 'DNS Client Events', 'Name resolution for the name pay.corp.local timed out after none of the configured DNS servers responded.'],
      ['12/11/2026 10:02:13 PM', 6013, 'Information', 'EventLog', 'The system uptime is 3542811 seconds.']];
    if (errOnly) ev = ev.filter(e => e[2] === 'Error');
    return ev.slice(0, n);
  }
  function psFilter(text, cmd) {
    const L = text.split('\n'); const c = cmd.trim(); const lc = c.toLowerCase();
    const headEnd = Math.max(L.findIndex(l => /^[-=\s]{6,}$/.test(l) && /[-=]/.test(l)), -1);
    const head = headEnd >= 0 ? L.slice(0, headEnd + 1) : [];
    const body = headEnd >= 0 ? L.slice(headEnd + 1) : L;
    let m;
    if ((m = c.match(/^(?:findstr|select-string|sls)\s+(.+)$/i))) {
      let arg = m[1].replace(/\s*-pattern\s*/i, ''); const ci = /\/i\b/i.test(arg) || /^select|^sls/i.test(c);
      arg = arg.replace(/\/[a-z]\b/ig, '').trim().replace(/^["']|["']$/g, '');
      const terms = /^findstr/i.test(c) && !/^".*"$/.test(m[1].trim()) ? arg.split(/\s+/) : [arg];
      return L.filter(l => terms.some(t => (ci ? l.toLowerCase().includes(t.toLowerCase()) : l.includes(t)))).join('\n') || (S.err = true, '');
    }
    if ((m = c.match(/^(?:where-object|where|\?)\s*(.*)$/i))) {
      const v = (m[1].match(/(?:-eq|-like|-match)\s*['"]?([\w*.:]+)['"]?/i) || m[1].match(/['"]([^'"]+)['"]/) || [])[1];
      if (!v) return text;
      const re = new RegExp(v.replace(/\*/g, '.*'), 'i');
      return head.concat(body.filter(l => re.test(l))).join('\n');
    }
    if ((m = lc.match(/^(?:select-object|select)\s+-(first|last)\s+(\d+)/))) { const n = +m[2]; return head.concat(m[1] === 'first' ? body.filter(Boolean).slice(0, n) : body.filter(Boolean).slice(-n)).join('\n'); }
    if (/^(measure-object|measure)/.test(lc)) return `\nCount    : ${body.filter(l => l.trim()).length}\nAverage  :\nSum      :`;
    if (/^(sort-object|sort|format-table|ft|format-list|fl|out-string|out-host|more)/.test(lc)) return text;
    return E(`${c.split(/\s/)[0]} : 模拟环境的管道只支持 findstr、Select-String、Where-Object、Select-Object -First、Measure-Object`);
  }
  function wcmd(c) {
    const t = c.trim(); const a = t.split(/\s+/); const cmd = a[0].toLowerCase(); const rest = a.slice(1); const all = rest.join(' ');
    const arg = (n) => { const m = all.match(new RegExp('-' + n + '\\s+["\']?([^"\'\\s]+)', 'i')); return m ? m[1] : null; };
    switch (cmd) {
      case 'cls': case 'clear': case 'clear-host': return '\x1bCLEAR';
      case 'help': case 'get-help': return 'Windows 模拟环境常用命令：\n  CMD：ipconfig ping tracert nslookup netstat tasklist taskkill systeminfo hostname whoami\n  PowerShell：Get-Service Start/Stop/Restart-Service Get-Process Stop-Process Test-NetConnection\n              Resolve-DnsName Get-NetTCPConnection Get-WinEvent Get-EventLog Get-PSDrive Get-ChildItem Get-Content\n  管道：| findstr  | Select-String  | Where-Object  | Select-Object -First N';
      case 'hostname': return 'WIN-APP01';
      case 'whoami': return 'corp\\administrator';
      case 'ipconfig':
        if (/\/flushdns/i.test(all)) return '\nWindows IP Configuration\n\nSuccessfully flushed the DNS Resolver Cache.';
        if (/\/all/i.test(all)) return '\nWindows IP Configuration\n\n   Host Name . . . . . . . . . . . . : WIN-APP01\n   Primary Dns Suffix  . . . . . . . : corp.local\n\nEthernet adapter Ethernet0:\n\n   Connection-specific DNS Suffix  . :\n   Description . . . . . . . . . . . : vmxnet3 Ethernet Adapter\n   Physical Address. . . . . . . . . : 00-50-56-8A-11-02\n   DHCP Enabled. . . . . . . . . . . : No\n   IPv4 Address. . . . . . . . . . . : 10.10.20.30(Preferred)\n   Subnet Mask . . . . . . . . . . . : 255.255.255.0\n   Default Gateway . . . . . . . . . : 10.10.20.1\n   DNS Servers . . . . . . . . . . . : 10.10.10.53';
        return '\nWindows IP Configuration\n\nEthernet adapter Ethernet0:\n\n   Connection-specific DNS Suffix  . : corp.local\n   IPv4 Address. . . . . . . . . . . : 10.10.20.30\n   Subnet Mask . . . . . . . . . . . : 255.255.255.0\n   Default Gateway . . . . . . . . . : 10.10.20.1';
      case 'ping': { const h = rest.filter(x => !/^[-/]/.test(x) && !/^\d+$/.test(x)).pop(); if (!h) return E('Usage: ping [-t] [-n count] target_name'); const nm = all.match(/[-/]n\s+(\d+)/); return wPing(h, nm ? +nm[1] : 4) + (/[-/]t\b/.test(all) ? '\n' + NOTE('-t 会一直 ping，按 Ctrl+C 停止') : ''); }
      case 'tracert': { const h = rest.filter(x => !/^[-/]/.test(x)).pop(); const ip = h && OT.resolve(h); if (!ip) return E(`Unable to resolve target system name ${h}.`); const L = ['', `Tracing route to ${h} [${ip}]`, 'over a maximum of 30 hops:', '', '  1    <1 ms    <1 ms    <1 ms  10.10.20.1']; if (ip.startsWith('10.10.40.')) L.push('  2     1 ms     1 ms     1 ms  10.10.0.2', '  3     *        *        *     Request timed out.', '  4     *        *        *     Request timed out.'); else if (!ip.startsWith('10.10.20.')) L.push(`  2     1 ms     1 ms     1 ms  ${ip.startsWith('10.') ? ip : '10.10.0.2'}`); if (!ip.startsWith('10.10.40.') && !ip.startsWith('10.')) L.push(`  3    ${OT.WAN[ip] || 9} ms    ${OT.WAN[ip] || 9} ms    ${OT.WAN[ip] || 9} ms  ${ip}`); L.push('', 'Trace complete.'); return L.join('\n'); }
      case 'nslookup': { const h = rest[0]; if (!h) return E('（模拟环境不支持交互模式，请用 nslookup 域名）'); const ip = OT.resolve(h, false); return `Server:  dns-01.corp.local\nAddress:  10.10.10.53\n\n` + (ip ? `Name:    ${h}\nAddress:  ${ip}` : E(`*** dns-01.corp.local can't find ${h}: Non-existent domain`)); }
      case 'resolve-dnsname': { const h = rest.find(x => x[0] !== '-'); const ip = h && OT.resolve(h, false); if (!ip) return E(`Resolve-DnsName : ${h} : DNS name does not exist`); return `\nName                                           Type   TTL   Section    IPAddress\n----                                           ----   ---   -------    ---------\n${pad(h, 46)} A      300   Answer     ${ip}`; }
      case 'netstat': return /-a/i.test(all) ? netstatAno() : E('（模拟：请用 netstat -ano 查看所有连接和 PID）');
      case 'tasklist': return tasklist(rest);
      case 'taskkill': { const pm = all.match(/\/pid\s+(\d+)/i); if (!pm) return E('ERROR: Invalid syntax. 用法：taskkill /PID 进程号 /F'); const pid = +pm[1]; if (pid === 4) return E('ERROR: The process with PID 4 could not be terminated.\nReason: Access is denied.'); if (!W_PROCS().some(p => p[0] === pid)) return E(`ERROR: The process "${pid}" not found.`); S.win.killed.push(pid); return `SUCCESS: The process with PID ${pid} has been terminated.`; }
      case 'systeminfo': return '\nHost Name:                 WIN-APP01\nOS Name:                   Microsoft Windows Server 2019 Standard\nOS Version:                10.0.17763 N/A Build 17763\nSystem Boot Time:          10/31/2026, 2:10:44 PM\nSystem Manufacturer:       VMware, Inc.\nProcessor(s):              2 Processor(s) Installed.\nTotal Physical Memory:     16,383 MB\nAvailable Physical Memory: 2,104 MB\nDomain:                    corp.local\nHotfix(s):                 12 Hotfix(s) Installed.';
      case 'get-service': case 'gsv': {
        const n = arg('name') || rest.find(x => x[0] !== '-');
        let L = W_SVCS(); if (n) { const re = new RegExp('^' + n.replace(/\*/g, '.*') + '$', 'i'); L = L.filter(s => re.test(s[0]) || re.test(s[1])); if (!L.length) return E(`Get-Service : Cannot find any service with service name '${n}'.`); }
        return ['', 'Status   Name               DisplayName', '------   ----               -----------'].concat(L.map(s => `${pad(s[2], 8)} ${pad(s[0], 18)} ${s[1]}`)).join('\n');
      }
      case 'start-service': case 'stop-service': case 'restart-service': case 'sasv': case 'spsv': {
        const n = (arg('name') || rest.find(x => x[0] !== '-') || '').replace(/^["']|["']$/g, '');
        const key = Object.keys(S.win.svc).concat(['MSSQLSERVER', 'TermService', 'WAS', 'WinRM', 'wuauserv', 'CrmSync', 'Dnscache']).find(k => k.toLowerCase() === n.toLowerCase());
        if (!key) return E(`${a[0]} : Cannot find any service with service name '${n}'.`);
        if (key === 'TermService' && /stop/.test(cmd)) return E('（模拟环境拒绝停止远程桌面服务，否则你会被断开连接）');
        if (key in S.win.svc) S.win.svc[key] = /stop|spsv/.test(cmd) ? 'Stopped' : 'Running';
        return /restart/.test(cmd) ? `WARNING: Waiting for service '${key}' to start...` : '';
      }
      case 'get-process': case 'ps': case 'gps': {
        const id = arg('id'); const n = arg('name') || rest.find(x => x[0] !== '-' && !/^\d+$/.test(x));
        let P = W_PROCS(); if (id) P = P.filter(p => p[0] === +id); if (n) P = P.filter(p => new RegExp('^' + n.replace(/\*/g, '.*') + '$', 'i').test(p[1]));
        if (!P.length) return E(`Get-Process : Cannot find a process with the ${id ? 'process identifier ' + id : 'name "' + n + '"'}.`);
        if (/sort.*cpu/i.test(all)) P.sort((x, y) => y[3] - x[3]);
        return ['', 'Handles  NPM(K)    PM(K)      WS(K)     CPU(s)     Id  SI ProcessName', '-------  ------    -----      -----     ------     --  -- -----------'].concat(P.map(p => `${lpad(200 + p[0] % 900, 7)} ${lpad(12 + p[0] % 30, 7)} ${lpad(Math.round(p[2] * 0.8), 8)} ${lpad(p[2], 10)} ${lpad(p[3].toFixed(2), 10)} ${lpad(p[0], 6)} ${lpad(p[0] === 4120 || p[0] === 5012 ? 2 : 0, 3)} ${p[1]}`)).join('\n');
      }
      case 'stop-process': case 'kill': { const id = +(arg('id') || rest.find(x => /^\d+$/.test(x)) || 0); if (!W_PROCS().some(p => p[0] === id)) return E(`Stop-Process : Cannot find a process with the process identifier ${id}.`); S.win.killed.push(id); return ''; }
      case 'test-netconnection': case 'tnc': { const h = arg('computername') || rest.find(x => x[0] !== '-' && !/^\d+$/.test(x)); const p = arg('port'); if (!h) return E('Test-NetConnection : 请指定主机，例如 Test-NetConnection 10.10.20.15 -Port 80'); return wTnc(h, p); }
      case 'get-nettcpconnection': {
        const lp = arg('localport'); const st = arg('state');
        let R = netstatAno().split('\n').slice(4).filter(l => l.trim().startsWith('TCP')).map(l => l.trim().split(/\s+/));
        if (lp) R = R.filter(r => r[1].endsWith(':' + lp)); if (st) R = R.filter(r => r[3].toLowerCase().startsWith(st.toLowerCase().slice(0, 5)));
        return ['', 'LocalAddress    LocalPort RemoteAddress   RemotePort State       OwningProcess', '------------    --------- -------------   ---------- -----       -------------'].concat(R.map(r => `${pad(r[1].split(':')[0], 15)} ${pad(r[1].split(':')[1], 9)} ${pad(r[2].split(':')[0], 15)} ${pad(r[2].split(':')[1], 10)} ${pad(r[3] === 'LISTENING' ? 'Listen' : 'Established', 11)} ${r[4]}`)).join('\n');
      }
      case 'get-winevent': { const n = +(arg('maxevents') || 10); return ['', '   ProviderName: System', '', 'TimeCreated                     Id LevelDisplayName Message', '-----------                     -- ---------------- -------'].concat(wEvents(n, false).map(e => `${pad(e[0], 24)} ${lpad(e[1], 7)} ${pad(e[2], 16)} ${e[4]}`)).join('\n'); }
      case 'get-eventlog': { if (!arg('logname') && !rest.length) return E('Get-EventLog : 请指定 -LogName System 或 Application'); const n = +(arg('newest') || 10); const errOnly = /entrytype\s+error/i.test(all); return ['', '   Index Time          EntryType   Source                 InstanceID Message', '   ----- ----          ---------   ------                 ---------- -------'].concat(wEvents(n, errOnly).map((e, i) => `${lpad(48211 - i, 8)} ${pad(e[0].split(' ')[0].slice(0, 5) + ' ' + e[0].split(' ')[1], 13)} ${pad(e[2], 11)} ${pad(e[3].slice(0, 22), 22)} ${lpad(e[1], 10)} ${e[4].slice(0, 60)}...`)).join('\n'); }
      case 'get-psdrive': case 'get-volume': case 'gdr':
        return cmd === 'get-volume' ? '\nDriveLetter FriendlyName FileSystemType DriveType HealthStatus SizeRemaining     Size\n----------- ------------ -------------- --------- ------------ -------------     ----\nC                        NTFS           Fixed     Healthy           1.62 GB 79.45 GB\nD           Data         NTFS           Fixed     Healthy         120.31 GB   200 GB' : '\nName           Used (GB)     Free (GB) Provider      Root\n----           ---------     --------- --------      ----\nC                  77.83          1.62 FileSystem    C:\\\nD                  79.69        120.31 FileSystem    D:\\';
      case 'get-netipaddress': return '\nIPAddress         : 10.10.20.30\nInterfaceAlias    : Ethernet0\nAddressFamily     : IPv4\nPrefixLength      : 24\nPrefixOrigin      : Manual';
      case 'get-location': case 'pwd': case 'gl': return `\nPath\n----\n${S.win.cwd}`;
      case 'set-location': case 'cd': case 'chdir': case 'sl': { if (!rest[0]) return S.win.cwd; const p = wpath(rest.join(' ')); if (!WFS[p]) return E(`Set-Location : Cannot find path '${p}' because it does not exist.`); S.win.cwd = p; return ''; }
      case 'get-childitem': case 'dir': case 'ls': case 'gci': { const p = wpath(rest.find(x => x[0] !== '-')); const L = WFS[p]; if (!L) return E(`Get-ChildItem : Cannot find path '${p}' because it does not exist.`); return ['', `    Directory: ${p}`, '', 'Mode                 LastWriteTime         Length Name', '----                 -------------         ------ ----'].concat(L.map(([t, n]) => `${t === 'd' ? 'd-----' : '-a----'}        12/12/2026   8:40 AM ${lpad(t === 'd' ? '' : 1024 + n.length * 37, 14)} ${n}`)).join('\n'); }
      case 'get-content': case 'type': case 'cat': case 'gc': { const p = wpath(rest.filter(x => x[0] !== '-')[0]); const tail = arg('tail'); const tx = WFILES[p]; if (tx == null) return E(`Get-Content : Cannot find path '${p}' because it does not exist.`); return tail ? tx.split('\n').slice(-+tail).join('\n') : tx; }
      case 'exit': return '（模拟环境不会关闭窗口）';
      case 'mstsc': return '（模拟：远程桌面客户端已打开。命令行写法 mstsc /v:10.10.20.30）';
      case 'shutdown': case 'restart-computer': return '（模拟环境拒绝重启服务器）';
      default: {
        const lin = { ifconfig: 'ipconfig', ip: 'ipconfig 或 Get-NetIPAddress', grep: 'findstr 或 Select-String', systemctl: 'Get-Service / Restart-Service', traceroute: 'tracert', dig: 'Resolve-DnsName 或 nslookup', top: 'Get-Process | Sort-Object CPU', df: 'Get-PSDrive', 'ss': 'netstat -ano', telnet: 'Test-NetConnection 主机 -Port 端口', nc: 'Test-NetConnection 主机 -Port 端口', curl: 'Invoke-WebRequest', journalctl: 'Get-WinEvent -LogName System', 'kill': 'Stop-Process -Id', sudo: '以管理员身份运行 PowerShell' }[cmd];
        if (cmd === 'invoke-webrequest' || cmd === 'iwr') { const u = rest.find(x => /^https?:|\./.test(x)) || ''; const h = u.replace(/^https?:\/\//, '').split(/[/:]/)[0]; const port = +(u.match(/:(\d+)/) || [0, /^https/.test(u) ? 443 : 80])[1]; const ip = OT.resolve(h); if (!ip) return E(`Invoke-WebRequest : The remote name could not be resolved: '${h}'`); const st = OT.portState(ip, port, 'remote'); if (st !== 'open') return E('Invoke-WebRequest : Unable to connect to the remote server'); return `\nStatusCode        : 200\nStatusDescription : OK\nContent           : <!DOCTYPE html><html><head><title>CRM Portal</title>...`; }
        return E(`${a[0]} : The term '${a[0]}' is not recognized as the name of a cmdlet, function, script file, or operable program.`) + (lin ? '\n' + NOTE(`${a[0]} 是 Linux 命令，Windows 对应 ${lin}`) : '');
      }
    }
  }
  OT.ps = function (world, line) {
    S = world; S.err = false;
    const parts = line.split(/\s*\|\s*/);
    let out = wcmd(parts[0]);
    if (out === '\x1bCLEAR') return out;
    for (const p of parts.slice(1)) out = psFilter(out, p);
    return out;
  };

  /* ======================= 交换机 ======================= */
  const NET_CMDS = [
    ['show version'], ['show ip interface brief'], ['show interfaces status'], ['show vlan brief'], ['show mac address-table'], ['show arp'], ['show running-config'], ['show logging'], ['show interfaces'], ['show clock'], ['show users'], ['show cdp neighbors'], ['show lldp neighbors'],
    ['configure terminal'], ['interface'], ['shutdown'], ['no shutdown'], ['description'], ['switchport access vlan'], ['exit'], ['end'], ['write memory'], ['copy running-config startup-config'], ['ping'], ['enable'], ['disable']
  ];
  function m(tokens, phrase) {
    const w = phrase.split(' ');
    if (tokens.length < w.length) return false;
    return w.every((x, i) => { const t = tokens[i].toLowerCase(); return x.startsWith(t) && t.length >= (i === 0 ? Math.min(2, x.length) : 1); });
  }
  function ifName(s) {
    if (!s) return null;
    const mm = s.match(/^(?:g|gi|gig|gigabit|gigabitethernet|ge)[a-z]*\s*([\d/]+)$/i);
    if (!mm) return null;
    const n = +mm[1].split('/').pop();
    return S.net.ports.find(p => p.n === n) ? n : null;
  }
  const full = n => `GigabitEthernet0/${n}`;
  const shortN = n => `Gi0/${n}`;
  function netShow(tok) {
    const P = S.net.ports;
    const rest = tok.slice(1);
    if (m(rest, 'version')) return 'Cisco IOS Software 风格模拟器, C2960X (C2960X-UNIVERSALK9-M), Version 15.2(7)E8\nSW-Core uptime is 1 year, 12 weeks, 3 days, 4 hours\nSystem image file is "flash:c2960x-universalk9-mz.152-7.E8.bin"\nModel number                    : WS-C2960X-24TS-L\nSystem serial number            : FOC2148X0YZ\nConfiguration register is 0xF';
    if (m(rest, 'ip interface brief')) {
      const L = ['Interface              IP-Address      OK? Method Status                Protocol', 'Vlan1                  unassigned      YES unset  administratively down down', 'Vlan20                 10.10.20.1      YES NVRAM  up                    up', 'Vlan30                 10.10.30.1      YES NVRAM  up                    up'];
      P.forEach(p => { const st = p.st === 'disabled' ? 'administratively down' : p.st === 'connected' ? 'up' : 'down'; L.push(`${pad(full(p.n), 22)} unassigned      YES unset  ${pad(st, 21)} ${p.st === 'connected' ? 'up' : 'down'}`); });
      return L.join('\n');
    }
    if (m(rest, 'interfaces status') || m(rest, 'interface brief')) return ['Port      Name               Status       Vlan       Duplex  Speed Type'].concat(P.map(p => `${pad(shortN(p.n), 9)} ${pad(p.name, 18)} ${pad(p.st, 12)} ${pad(p.vlan, 10)} ${pad(p.st === 'connected' ? (p.n === 24 ? '  full' : 'a-full') : '  auto', 7)} ${pad(p.st === 'connected' ? (p.n === 24 ? '1000' : 'a-1000') : 'auto', 6)} ${p.n === 24 ? '1000BaseSX SFP' : '10/100/1000BaseTX'}`)).join('\n');
    if (m(rest, 'vlan brief') || m(rest, 'vlan')) {
      const pv = v => P.filter(p => p.vlan === v && p.n !== 24).map(p => shortN(p.n)).join(', ');
      return ['VLAN Name                             Status    Ports', '---- -------------------------------- --------- -------------------------------', `1    default                          active    ${pv('1')}`, `20   APP                              active    ${pv('20')}`, `30   DB                               active    ${pv('30')}`].join('\n');
    }
    if (m(rest, 'mac address-table') || m(rest, 'mac-address')) {
      const R = P.filter(p => p.st === 'connected' && p.mac).map(p => `  ${pad(p.vlan, 6)}  ${p.mac}    DYNAMIC     ${shortN(p.n)}`);
      R.push('  20      5c83.8f21.0a41    STATIC      CPU', '  20      0050.568a.2058    DYNAMIC     Gi0/24');
      return ['          Mac Address Table', '-------------------------------------------', '', 'Vlan    Mac Address       Type        Ports', '----    -----------       --------    -----'].concat(R, [`Total Mac Addresses for this criterion: ${R.length}`]).join('\n');
    }
    if (m(rest, 'arp')) return 'Protocol  Address          Age (min)  Hardware Addr   Type   Interface\nInternet  10.10.20.1              -   5c83.8f21.0a41  ARPA   Vlan20\nInternet  10.10.20.15             3   0050.568a.3c21  ARPA   Vlan20\nInternet  10.10.20.30             1   0050.568a.1102  ARPA   Vlan20\nInternet  10.10.20.88             0   0050.568a.2058  ARPA   Vlan20\nInternet  10.10.30.1              -   5c83.8f21.0a42  ARPA   Vlan30\nInternet  10.10.30.20             2   0050.568a.7a10  ARPA   Vlan30\nInternet  10.10.30.21             5   0050.568a.7a11  ARPA   Vlan30';
    if (m(rest, 'running-config') || m(rest, 'current-configuration')) return runCfg();
    if (m(rest, 'logging') || m(rest, 'logbuffer')) return ['Syslog logging: enabled (0 messages dropped)', '    Buffer logging:  level debugging, 214 messages logged', '', 'Log Buffer (16384 bytes):', '*Dec 11 22:10:05: %SYS-5-CONFIG_I: Configured from console by admin on vty0 (10.10.20.88)', '*Dec 11 22:10:07: %LINK-5-CHANGED: Interface GigabitEthernet0/5, changed state to administratively down', '*Dec 12 06:30:41: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/24, changed state to down', '*Dec 12 06:30:44: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/24, changed state to up'].concat(S.net.logs).join('\n');
    if (m(rest, 'clock')) return '*' + new Date().toTimeString().slice(0, 8) + '.112 CST Sat Dec 12 2026';
    if (m(rest, 'users')) return '    Line       User       Host(s)              Idle       Location\n*  1 vty 0     admin      idle                 00:00:00 10.10.20.15';
    if (m(rest, 'cdp neighbors') || m(rest, 'lldp neighbors')) return 'Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID\nfw-core          Gig 0/24          142             R S     FW-2100   Eth 1/1';
    if (m(rest, 'interfaces') || m(rest, 'interface')) {
      const n = ifName(rest.slice(1).join(''));
      if (rest.length > 1 && n == null) return E('% Invalid input detected at \'^\' marker.');
      const show1 = p => {
        const up = p.st === 'connected';
        const L = [`${full(p.n)} is ${p.st === 'disabled' ? 'administratively down' : up ? 'up' : 'down'}, line protocol is ${up ? 'up (connected)' : 'down (' + (p.st === 'disabled' ? 'disabled' : 'notconnect') + ')'}`, `  Hardware is Gigabit Ethernet, address is 5c83.8f21.0a${(40 + p.n).toString(16)} (bia 5c83.8f21.0a${(40 + p.n).toString(16)})`];
        if (p.name) L.push(`  Description: ${p.name}`);
        L.push('  MTU 1500 bytes, BW 1000000 Kbit/sec, DLY 10 usec,', `  ${up ? 'Full-duplex, 1000Mb/s' : 'Auto-duplex, Auto-speed'}, media type is ${p.n === 24 ? 'SX' : '10/100/1000BaseTX'}`);
        if (p.n === 24) L.push('  5 minute input rate 182000 bits/sec, 61 packets/sec', '  5 minute output rate 204000 bits/sec, 66 packets/sec', '     48211093 packets input, 31845220112 bytes, 0 no buffer', '     1532 input errors, 1532 CRC, 0 frame, 0 overrun, 0 ignored', '     52300112 packets output, 40128730441 bytes, 0 underruns', '     0 output errors, 0 collisions, 2 interface resets');
        else L.push(`  5 minute input rate ${up ? 52000 : 0} bits/sec, ${up ? 18 : 0} packets/sec`, `     ${up ? 8211093 : 0} packets input, ${up ? 5845220112 : 0} bytes, 0 no buffer`, '     0 input errors, 0 CRC, 0 frame, 0 overrun, 0 ignored', '     0 output errors, 0 collisions, 0 interface resets');
        return L.join('\n');
      };
      return n != null ? show1(S.net.ports.find(p => p.n === n)) : S.net.ports.map(show1).join('\n');
    }
    return E('% Invalid input detected at \'^\' marker.') + '\n' + NOTE('输入 ? 查看可用命令');
  }
  function runCfg() {
    const L = ['Building configuration...', '', 'Current configuration : 4182 bytes', '!', 'version 15.2', 'hostname SW-Core', '!', 'enable secret 9 $9$xxxxxxxx', 'username admin privilege 15 secret 9 $9$xxxxxxxx', '!', 'vlan 20', ' name APP', 'vlan 30', ' name DB', '!'];
    S.net.ports.forEach(p => { L.push(`interface ${full(p.n)}`); if (p.name) L.push(` description ${p.name}`); if (p.n === 24) L.push(' switchport mode trunk'); else L.push(` switchport access vlan ${p.vlan}`, ' switchport mode access'); if (p.st === 'disabled') L.push(' shutdown'); L.push('!'); });
    L.push('interface Vlan20', ' ip address 10.10.20.1 255.255.255.0', '!', 'interface Vlan30', ' ip address 10.10.30.1 255.255.255.0', '!', 'ip route 0.0.0.0 0.0.0.0 10.10.0.2', 'ip route 10.10.40.0 255.255.255.0 10.10.0.2', '!', 'snmp-server community ******** RO', 'ntp server 10.10.10.123', '!', 'line vty 0 4', ' login local', ' transport input ssh', '!', 'end');
    return L.join('\n');
  }
  function netPrompt() { return S.net.lvl === 'exec' ? 'SW-Core#' : S.net.lvl === 'config' ? 'SW-Core(config)#' : 'SW-Core(config-if)#'; }
  OT.netPrompt = w => { S = w; return netPrompt() + ' '; };
  OT.net = function (world, line) {
    S = world; S.err = false;
    let [cmdPart, filt] = line.split(/\s*\|\s*/);
    let tok = cmdPart.trim().split(/\s+/).filter(Boolean);
    if (!tok.length) return '';
    // 华为写法映射
    const low = tok.map(t => t.toLowerCase());
    if (low[0] === 'display' || low[0] === 'dis') { tok[0] = 'show'; if (low[1] === 'interface' && low[2] === 'brief') tok = ['show', 'interfaces', 'status']; else if (low[1] === 'vlan') tok = ['show', 'vlan', 'brief']; else if (low[1] === 'mac-address') tok = ['show', 'mac', 'address-table']; else if (low[1] === 'logbuffer') tok = ['show', 'logging']; else if (low[1] === 'current-configuration' || low[1] === 'cu') tok = ['show', 'running-config']; }
    if (low[0] === 'system-view' || low[0] === 'sys') tok = ['configure', 'terminal'];
    if (low[0] === 'undo' && low[1] && 'shutdown'.startsWith(low[1])) tok = ['no', 'shutdown'];
    if (low[0] === 'quit' || low[0] === 'q') tok = ['exit'];
    if (low[0] === 'return') tok = ['end'];
    if (low[0] === 'save') return (S.net.saved = true, S.net.dirty = false, 'The current configuration will be written to the device. Are you sure to continue?[Y/N]:y\n（模拟：已自动确认）\nSave the configuration successfully.');
    if (low[0] === 'do' && S.net.lvl !== 'exec') tok = tok.slice(1);
    if (tok[0] === '?' || low[0] === 'help') return S.net.lvl === 'exec'
      ? 'Exec commands:\n  show version | ip interface brief | interfaces status | interfaces Gi0/24 | vlan brief\n       mac address-table | arp | running-config [| include 关键字] | logging\n  ping <ip>    configure terminal    write memory    exit\n华为写法：display ...   system-view   save   quit'
      : S.net.lvl === 'config' ? 'Configure commands:\n  interface GigabitEthernet0/5    end    exit    do show ...' : 'Interface configuration commands:\n  shutdown    no shutdown    description <文字>    switchport access vlan <号>    exit    end';
    let out;
    if (m(tok, 'show')) out = netShow(tok);
    else if (m(tok, 'ping')) {
      const ip = OT.resolve(tok[1] || ''); if (!ip) return E('% Unrecognized host or address, or protocol not running.');
      const ok = OT.pingable(ip) || ip === '10.10.20.1';
      out = `Type escape sequence to abort.\nSending 5, 100-byte ICMP Echos to ${ip}, timeout is 2 seconds:\n${ok ? '!!!!!' : '.....'}\nSuccess rate is ${ok ? 100 : 0} percent (${ok ? 5 : 0}/5)${ok ? ', round-trip min/avg/max = 1/1/2 ms' : ''}`;
    }
    else if (m(tok, 'enable')) out = '';
    else if (m(tok, 'configure terminal') || (tok.length === 1 && m(tok, 'configure'))) { if (S.net.lvl !== 'exec') return E('% Invalid input detected at \'^\' marker.'); S.net.lvl = 'config'; out = 'Enter configuration commands, one per line.  End with CNTL/Z.'; }
    else if (m(tok, 'interface')) {
      if (S.net.lvl === 'exec') return E('% Invalid input detected at \'^\' marker.') + '\n' + NOTE('先输入 configure terminal（华为 system-view）进入配置模式');
      const n = ifName(tok.slice(1).join('')); if (n == null) return E('% Invalid input detected at \'^\' marker.') + '\n' + NOTE('例如 interface GigabitEthernet0/5 或简写 int g0/5');
      S.net.lvl = 'if'; S.net.ifc = n; out = '';
    }
    else if (m(tok, 'no shutdown')) { if (S.net.lvl !== 'if') return E('% Invalid input detected at \'^\' marker.'); const p = S.net.ports.find(x => x.n === S.net.ifc); if (p.st === 'disabled') { p.st = p.n === 5 ? 'connected' : 'notconnect'; if (p.n === 5) p.mac = '0050.568a.5e05'; S.net.dirty = true; S.net.logs.push(`*Dec 12 ${new Date().toTimeString().slice(0, 8)}: %LINK-3-UPDOWN: Interface ${full(p.n)}, changed state to up`); out = p.n === 5 ? `%LINK-3-UPDOWN: Interface ${full(p.n)}, changed state to up\n%LINEPROTO-5-UPDOWN: Line protocol on Interface ${full(p.n)}, changed state to up` : ''; } else out = ''; }
    else if (m(tok, 'shutdown')) { if (S.net.lvl !== 'if') return E('% Invalid input detected at \'^\' marker.'); const p = S.net.ports.find(x => x.n === S.net.ifc); if (p.n === 24 || p.n === 1) return E('（模拟环境拒绝关闭上联口和服务器口，以免中断业务。生产环境关闭端口前务必确认）'); p.st = 'disabled'; S.net.dirty = true; out = `%LINK-5-CHANGED: Interface ${full(p.n)}, changed state to administratively down`; }
    else if (m(tok, 'description')) { if (S.net.lvl !== 'if') return E('% Invalid input detected at \'^\' marker.'); S.net.ports.find(x => x.n === S.net.ifc).name = tok.slice(1).join(' ').slice(0, 18); S.net.dirty = true; out = ''; }
    else if (m(tok, 'switchport access vlan')) { if (S.net.lvl !== 'if') return E('% Invalid input detected at \'^\' marker.'); const v = tok[3]; if (!['1', '20', '30'].includes(v)) return E(`% Access VLAN does not exist. Creating vlan ${v}`); S.net.ports.find(x => x.n === S.net.ifc).vlan = v; S.net.dirty = true; out = ''; }
    else if (m(tok, 'exit')) {
      if (S.net.lvl === 'if') { S.net.lvl = 'config'; out = ''; }
      else if (S.net.lvl === 'config') { S.net.lvl = 'exec'; out = ''; }
      else if (S.stack.length && S.stack[S.stack.length - 1] === 'bash') { S.stack.pop(); S.mode = 'bash'; out = 'Connection to 10.10.20.1 closed.'; }
      else out = '（这是交换机练习模块，会话保持在交换机上）';
    }
    else if (m(tok, 'end')) { S.net.lvl = 'exec'; out = ''; }
    else if (m(tok, 'write memory') || (tok.length === 1 && m(tok, 'write')) || m(tok, 'copy running-config startup-config')) { if (S.net.lvl !== 'exec' && low[0] !== 'do') return E('% Invalid input detected at \'^\' marker.') + '\n' + NOTE('先 end 回到特权模式，或用 do write'); S.net.saved = true; S.net.dirty = false; out = (tok[0].toLowerCase().startsWith('co') ? 'Destination filename [startup-config]? \n' : '') + 'Building configuration...\n[OK]'; }
    else return E('% Invalid input detected at \'^\' marker.') + (/^(ls|ip|ifconfig|ipconfig|ps|cat|grep)$/i.test(tok[0]) ? '\n' + NOTE('这里是交换机命令行，不是 Linux。输入 ? 查看可用命令') : '');
    if (filt && out) {
      const fm = filt.match(/^(i|in|inc|include|b|begin|e|ex|exclude|section)\s+(.+)$/i);
      if (fm) { const re = new RegExp(fm[2], 'i'); const L = out.split('\n'); if (/^e/i.test(fm[1])) out = L.filter(l => !re.test(l)).join('\n'); else if (/^b/i.test(fm[1])) { const i = L.findIndex(l => re.test(l)); out = i < 0 ? '' : L.slice(i).join('\n'); } else out = L.filter(l => re.test(l)).join('\n'); }
    }
    return out;
  };

  /* ======================= MySQL ======================= */
  const dispW = s => [...String(s)].reduce((w, c) => w + (/[\u2e80-\uffff]/.test(c) ? 2 : 1), 0);
  function table(cols, rows) {
    if (!rows.length) return 'Empty set (0.00 sec)';
    const w = cols.map((c, i) => Math.max(dispW(c), ...rows.map(r => dispW(r[i] == null ? 'NULL' : r[i]))));
    const line = '+' + w.map(x => '-'.repeat(x + 2)).join('+') + '+';
    const row = r => '| ' + r.map((v, i) => { const s = v == null ? 'NULL' : String(v); return typeof v === 'number' ? ' '.repeat(w[i] - dispW(s)) + s : s + ' '.repeat(w[i] - dispW(s)); }).join(' | ') + ' |';
    return [line, row(cols), line].concat(rows.map(row), [line, `${rows.length} row${rows.length > 1 ? 's' : ''} in set (0.0${1 + rows.length % 8} sec)`]).join('\n');
  }
  const fmtNum = (col, v) => (typeof v === 'number' && /amount|sum|avg/i.test(col) ? v.toFixed(2) : v);
  function sqlOne(q) {
    const raw = q.trim(); const lq = raw.toLowerCase().replace(/\s+/g, ' ');
    if (!lq) return '';
    if (/^(exit|quit|\\q)$/.test(lq)) {
      if (S.stack.length && S.stack[S.stack.length - 1] === 'bash') { S.stack.pop(); S.mode = 'bash'; return 'Bye'; }
      return 'Bye\n（这是数据库练习模块，已自动重新连接）';
    }
    if (/^(help|\\h|\?)$/.test(lq)) return '常用：show databases; use 库名; show tables; desc 表名; select ... from ... where ... order by ... limit N; select status,count(*) from orders group by status; show processlist; show variables like \'max_connections\'; exit';
    if (lq === 'show databases') return table(['Database'], Object.keys(OT.DB).map(d => [d]));
    let mm;
    if ((mm = lq.match(/^use (\w+)$/))) { if (!OT.DB[mm[1]]) return E(`ERROR 1049 (42000): Unknown database '${mm[1]}'`); S.sql.db = mm[1]; return 'Database changed'; }
    if (/^select (version|now|database|user|current_user)\(\)$/.test(lq)) { const f = lq.match(/select (\w+)/)[1]; return table([f + '()'], [[{ version: '8.0.35', now: new Date().toISOString().slice(0, 19).replace('T', ' '), database: S.sql.db || 'NULL', user: 'root@localhost', current_user: 'root@localhost' }[f]]]); }
    if (/^show processlist$|^show full processlist$/.test(lq)) return table(['Id', 'User', 'Host', 'db', 'Command', 'Time', 'State', 'Info'], [[5, 'event_scheduler', 'localhost', null, 'Daemon', 3541022, 'Waiting on empty queue', null], [1201, 'crm_app', '10.10.20.15:41022', 'crm', 'Query', 312, 'Sending data', 'SELECT o.*, c.* FROM orders o JOIN customers c ON ... (export)'], [1202, 'crm_app', '10.10.20.15:41030', 'crm', 'Sleep', 1803, '', null], [1203, 'crm_app', '10.10.20.15:41031', 'crm', 'Sleep', 1799, '', null], [1530, 'root', 'localhost', S.sql.db, 'Query', 0, 'init', 'show processlist']]) + '\n' + NOTE('真实环境这里有 148 个连接，大量 Sleep 长时间不释放，接近 max_connections 上限');
    if ((mm = lq.match(/^show (?:global )?(variables|status) like '([^']+)'$/))) {
      const V = { max_connections: '151', threads_connected: '148', wait_timeout: '28800', innodb_buffer_pool_size: '134217728', slow_query_log: 'ON', long_query_time: '2.000000', version: '8.0.35', max_used_connections: '151', uptime: '3541022' };
      const re = new RegExp('^' + mm[2].replace(/%/g, '.*') + '$', 'i');
      const rows = Object.entries(V).filter(([k]) => re.test(k)).map(([k, v]) => [k.replace(/^\w/, c => (mm[1] === 'status' ? c.toUpperCase() : c)), v]);
      return table(['Variable_name', 'Value'], rows);
    }
    const need = () => { if (!S.sql.db) return E('ERROR 1046 (3D000): No database selected') + '\n' + NOTE('先执行 use crm;'); return null; };
    if (lq === 'show tables') { const n = need(); if (n) return n; return table(['Tables_in_' + S.sql.db], Object.keys(OT.DB[S.sql.db]).map(t => [t])); }
    if ((mm = lq.match(/^(?:desc|describe|show columns from) (\w+)$/))) { const n = need(); if (n) return n; const t = OT.DB[S.sql.db][mm[1]]; if (!t) return E(`ERROR 1146 (42S02): Table '${S.sql.db}.${mm[1]}' doesn't exist`); return table(['Field', 'Type', 'Null', 'Key', 'Default', 'Extra'], t.cols.map(c => [c[0], c[1], c[2], c[3], null, ''])); }
    if (/^(insert|update|delete|drop|truncate|alter|create)\b/.test(lq)) return E('（模拟环境只读。生产数据库执行 update/delete 前一定要先 select 确认范围，并做好备份）');
    if ((mm = raw.match(/^select\s+(.+?)\s+from\s+(\w+)(?:\s+where\s+(.+?))?(?:\s+group\s+by\s+(\w+))?(?:\s+order\s+by\s+(\w+|count\(\*\))(?:\s+(asc|desc))?)?(?:\s+limit\s+(\d+))?$/i))) {
      const n = need(); if (n) return n;
      const t = OT.DB[S.sql.db][mm[2].toLowerCase()];
      if (!t) return E(`ERROR 1146 (42S02): Table '${S.sql.db}.${mm[2]}' doesn't exist`);
      const names = t.cols.map(c => c[0]);
      let rows = t.rows.slice();
      if (mm[3]) {
        for (const cond of mm[3].split(/\s+and\s+/i)) {
          const c = cond.trim().match(/^(\w+)\s*(=|!=|<>|>=|<=|>|<|like|in)\s*(.+)$/i);
          if (!c) return E(`ERROR 1064 (42000): You have an error in your SQL syntax near '${cond}'`);
          const ci = names.indexOf(c[1].toLowerCase()); if (ci < 0) return E(`ERROR 1054 (42S22): Unknown column '${c[1]}' in 'where clause'`);
          const op = c[2].toLowerCase();
          if (op === 'in') { const vals = c[3].replace(/^\(|\)$/g, '').split(',').map(v => v.trim().replace(/^['"]|['"]$/g, '')); rows = rows.filter(r => vals.includes(String(r[ci]))); continue; }
          const v = c[3].trim().replace(/^['"]|['"]$/g, ''); const num = !isNaN(parseFloat(v)) && /^[\d.]+$/.test(v);
          rows = rows.filter(r => { const x = r[ci]; const a = num ? +x : String(x), b = num ? +v : v; return { '=': a == b, '!=': a != b, '<>': a != b, '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b, like: new RegExp('^' + v.replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i').test(String(x)) }[op]; });
        }
      }
      const sel = mm[1].split(',').map(s => s.trim());
      const agg = s => s.match(/^(count|sum|avg|max|min)\((\*|\w+)\)(?:\s+as\s+(\w+))?$/i);
      let cols, out;
      if (mm[4]) {
        const gi = names.indexOf(mm[4].toLowerCase()); if (gi < 0) return E(`ERROR 1054 (42S22): Unknown column '${mm[4]}' in 'group statement'`);
        const groups = {}; rows.forEach(r => { (groups[r[gi]] = groups[r[gi]] || []).push(r); });
        cols = sel.map(s => (agg(s) ? (agg(s)[3] || s.replace(/\s+as\s+\w+/i, '')) : s));
        out = Object.entries(groups).map(([k, g]) => sel.map(s => { const a = agg(s); if (!a) return k; const ci = names.indexOf(a[2].toLowerCase()); const vals = g.map(r => r[ci]); return { count: g.length, sum: +vals.reduce((x, y) => x + y, 0).toFixed(2), avg: +(vals.reduce((x, y) => x + y, 0) / g.length).toFixed(4), max: Math.max(...vals), min: Math.min(...vals) }[a[1].toLowerCase()]; }));
      } else if (sel.every(agg)) {
        cols = sel.map(s => agg(s)[3] || s.replace(/\s+as\s+\w+/i, ''));
        out = [sel.map(s => { const a = agg(s); const ci = names.indexOf(a[2].toLowerCase()); const vals = rows.map(r => r[ci]); if (a[1].toLowerCase() === 'count') return rows.length; if (!vals.length) return null; return { sum: +vals.reduce((x, y) => x + y, 0).toFixed(2), avg: +(vals.reduce((x, y) => x + y, 0) / vals.length).toFixed(4), max: Math.max(...vals), min: Math.min(...vals) }[a[1].toLowerCase()]; })];
      } else {
        const idx = sel[0] === '*' ? names.map((_, i) => i) : sel.map(s => names.indexOf(s.toLowerCase()));
        const bad = sel.find((s, i) => sel[0] !== '*' && idx[i] < 0); if (bad) return E(`ERROR 1054 (42S22): Unknown column '${bad}' in 'field list'`);
        cols = idx.map(i => names[i]);
        if (mm[5]) { const oi = names.indexOf(mm[5].toLowerCase()); if (oi < 0) return E(`ERROR 1054 (42S22): Unknown column '${mm[5]}' in 'order clause'`); rows.sort((a, b) => (a[oi] > b[oi] ? 1 : a[oi] < b[oi] ? -1 : 0) * (/desc/i.test(mm[6] || '') ? -1 : 1)); }
        out = rows.map(r => idx.map(i => fmtNum(names[i], r[i])));
      }
      if (mm[4] && mm[5]) { const oi = cols.findIndex(c => c.toLowerCase() === mm[5].toLowerCase()); if (oi >= 0) out.sort((a, b) => (a[oi] > b[oi] ? 1 : -1) * (/desc/i.test(mm[6] || '') ? -1 : 1)); }
      if (mm[7]) out = out.slice(0, +mm[7]);
      out = out.map(r => r.map((v, i) => fmtNum(cols[i], v)));
      return table(cols, out);
    }
    if (/^select\b/.test(lq)) return E('ERROR 1064 (42000): You have an error in your SQL syntax') + '\n' + NOTE('模拟环境支持 select 列 from 表 [where 条件 [and ...]] [group by 列] [order by 列 [desc]] [limit N]，暂不支持 join');
    return E(`ERROR 1064 (42000): You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near '${raw.slice(0, 30)}'`);
  }
  OT.sql = function (world, line) {
    S = world; S.err = false;
    const hasSemi = /;\s*$|\\G\s*$/.test(line) || /^(exit|quit|\\q|help|\?|use\s)/i.test(line.trim());
    const stmts = line.split(';').map(s => s.trim()).filter(Boolean);
    const out = stmts.map(s => sqlOne(s.replace(/\\G$/, ''))).join('\n\n');
    return out + (!hasSemi && stmts.length ? '\n' + NOTE('真实 MySQL 客户端要以 ; 结尾才会执行，否则会出现 -> 等你继续输入') : '');
  };

  /* ======================= 入口 ======================= */
  OT.run = function (world, line) {
    S = world; OT.bindBash(world);
    const t = line.trim();
    if (!t) return '';
    if (S.mode === 'bash') S.hist.push(t);
    if (S.mode === 'ps') return OT.ps(S, t);
    if (S.mode === 'net') return OT.net(S, t);
    if (S.mode === 'sql') return OT.sql(S, t);
    return OT.bash(S, t);
  };
  OT.promptFor = function (world) {
    S = world;
    if (S.mode === 'ps') return `PS ${S.win.cwd}> `;
    if (S.mode === 'net') return OT.netPrompt(S);
    if (S.mode === 'sql') return 'mysql> ';
    return OT.prompt(S);
  };
})(typeof window !== 'undefined' ? window : globalThis);
