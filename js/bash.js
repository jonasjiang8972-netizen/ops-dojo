/* Linux Bash 模拟引擎（含 docker / kubectl / 包管理 / 防火墙） */
(function (G) {
  const OT = G.OT;
  const NOTE = s => `（提示：${s}）`;
  let S; // 当前世界，由 run 设置

  /* ---------- 基础工具 ---------- */
  const isRoot = () => S.user === 'root' || S.sudo;
  const E = m => { S.err = true; return m; };
  const home = () => (S.user === 'root' ? '/root' : '/home/' + S.user);
  const par = p => (p === '/' ? '/' : p.slice(0, p.lastIndexOf('/')) || '/');
  const base = p => p.slice(p.lastIndexOf('/') + 1) || '/';
  function rp(p) {
    if (p === undefined || p === '') return S.cwd;
    p = p.replace(/^~(?=\/|$)/, home());
    if (p[0] !== '/') p = S.cwd + '/' + p;
    const out = [];
    for (const s of p.split('/')) { if (!s || s === '.') continue; if (s === '..') out.pop(); else out.push(s); }
    return '/' + out.join('/');
  }
  const F = p => S.fs[p];
  const kids = d => Object.keys(S.fs).filter(p => p !== d && p !== '/' && par(p) === d).sort();
  const fsize = p => { const f = F(p); return f.d ? 4096 : (f.s != null ? f.s : f.c.length); };
  function dsize(p) {
    const f = F(p); if (!f) return 0; if (!f.d) return fsize(p);
    let t = 4096 + (f.x || 0);
    const pre = p === '/' ? '/' : p + '/';
    for (const k in S.fs) if (k !== p && k.startsWith(pre)) { const g = S.fs[k]; t += g.d ? 4096 + (g.x || 0) : fsize(k); }
    return t;
  }
  function canRead(p) {
    const f = F(p); if (!f || isRoot()) return true;
    if (f.o === S.user) return f.m[1] === 'r';
    return f.m[7] === 'r';
  }
  function canWriteDir(d) {
    const f = F(d); if (!f) return false; if (isRoot()) return true;
    if (f.o === S.user) return true;
    return f.m[8] === 'w';
  }
  function ensureDirs(p) { const parts = p.split('/').filter(Boolean); let c = ''; for (const s of parts) { c += '/' + s; if (!F(c)) S.fs[c] = { d: 1, o: S.user, m: 'drwxr-xr-x', x: 0 }; } }
  function readFile(p, cmd) {
    const a = rp(p), f = F(a);
    if (!f) return { e: E(`${cmd}: ${p}: No such file or directory`) };
    if (f.d) return { e: E(`${cmd}: ${p}: Is a directory`) };
    if (!canRead(a)) return { e: E(`${cmd}: ${p}: Permission denied`) + '\n' + NOTE('这个文件只有 root 能读，在命令前加 sudo') };
    return { t: f.c };
  }
  function writeFile(p, text, append) {
    const a = rp(p), f = F(a);
    if (f && f.d) return E(`bash: ${p}: Is a directory`);
    if (!F(par(a))) return E(`bash: ${p}: No such file or directory`);
    if (f ? !(isRoot() || f.o === S.user || f.m[8] === 'w') : !canWriteDir(par(a))) return E(`bash: ${p}: Permission denied`);
    if (f) { if (f.s != null && !append) { S.freed += f.s; f.s = null; } f.c = append ? f.c + text : text; }
    else S.fs[a] = { c: text, o: S.user, m: '-rw-r--r--' };
    return '';
  }
  const pad = (s, n) => String(s).padEnd(n);
  const lpad = (s, n) => String(s).padStart(n);
  const clock = () => { const d = new Date(); return [d.getHours(), d.getMinutes(), d.getSeconds()].map(x => String(x).padStart(2, '0')).join(':'); };

  /* ---------- 词法：引号、变量、通配 ---------- */
  function splitQ(s, seps) {
    const out = []; let cur = '', q = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { if (ch === q) q = null; cur += ch; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      const sep = seps.find(x => s.startsWith(x, i) && !(x === '|' && (s[i + 1] === '|' || s[i - 1] === '|')) && !(x === '&' && s[i + 1] === '&'));
      if (sep) { out.push({ t: cur, sep }); cur = ''; i += sep.length - 1; continue; }
      cur += ch;
    }
    out.push({ t: cur, sep: null });
    return out;
  }
  function envv(n) {
    if (n === '?') return String(S.prevErr == null ? 0 : S.prevErr);
    if (n === '$') return '4821';
    if (n === '#') return S.env['#'] != null ? S.env['#'] : '0';
    if (n === '*') n = '@';
    return S.env[n] != null ? S.env[n] : '';
  }
  /* 解析 $名字、${名字}、${名字:-默认}、${#名字}、$? $# $@ 等，返回 [值, 长度] */
  function dollar(s, i) {
    const t = s.slice(i);
    let m = t.match(/^\$\{(\w+):?-([^}]*)\}/);
    if (m) { const v = envv(m[1]); return [v !== '' ? v : m[2], m[0].length]; }
    m = t.match(/^\$\{#(\w+)\}/); if (m) return [String(envv(m[1]).length), m[0].length];
    m = t.match(/^\$(?:\{(\w+)\}|(\d|\w+|[?#@*$]))/);
    if (m) return [envv(m[1] || m[2]), m[0].length];
    return null;
  }
  function tok(s) {
    const out = []; let cur = '', q = null, has = false, quoted = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) {
        if (ch === q) { q = null; continue; }
        if (q === '"' && ch === '$') { const m = dollar(s, i); if (m) { cur += m[0]; i += m[1] - 1; continue; } }
        cur += ch; continue;
      }
      if (ch === "'" || ch === '"') { q = ch; has = true; quoted = true; continue; }
      if (/\s/.test(ch)) { if (has) { out.push({ v: cur, q: quoted }); cur = ''; has = false; quoted = false; } continue; }
      if (ch === '$') { const m = dollar(s, i); if (m) { cur += m[0]; i += m[1] - 1; if (m[0] !== '') has = true; continue; } }
      if (ch === '\\' && i + 1 < s.length) { cur += s[++i]; has = true; continue; }
      cur += ch; has = true;
    }
    if (has) out.push({ v: cur, q: quoted });
    return out;
  }
  function glob(t) {
    if (t.q || !/[*?]/.test(t.v) || t.v[0] === '-') return [t.v];
    const a = rp(t.v.replace(/\/+$/, '')), dir = par(a), pat = base(a);
    if (/[*?]/.test(dir)) return [t.v];
    const re = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');
    const hits = kids(dir).filter(k => re.test(base(k)) && (pat[0] === '.' || base(k)[0] !== '.'));
    if (!hits.length) return [t.v];
    const rel = !t.v.startsWith('/') && !t.v.startsWith('~');
    return hits.map(h => rel ? (t.v.includes('/') ? t.v.slice(0, t.v.lastIndexOf('/') + 1) + base(h) : base(h)) : h);
  }
  function flagsOf(args) { const f = {}; const rest = []; for (const a of args) { if (/^-[a-zA-Z]+$/.test(a)) for (const c of a.slice(1)) f[c] = 1; else rest.push(a); } return { f, rest }; }
  const lines = t => (t === '' ? [] : t.replace(/\n$/, '').split('\n'));
  const joinL = a => (a.length ? a.join('\n') : '');

  /* ---------- 网络通用 ---------- */
  function hostsFile() {
    const m = {}; const f = F('/etc/hosts'); if (!f) return m;
    for (const l of f.c.split('\n')) { const p = l.trim().split(/\s+/); if (p.length > 1 && !p[0].startsWith('#')) p.slice(1).forEach(n => { m[n] = p[0]; }); }
    return m;
  }
  function resolve(h, useHosts = true) {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return h;
    if (h === 'localhost') return '127.0.0.1';
    if (useHosts) { const m = hostsFile(); if (m[h]) return m[h]; }
    if (OT.DNS[h]) return OT.DNS[h];
    if (!h.includes('.') && OT.DNS[h + '.corp.local']) return OT.DNS[h + '.corp.local'];
    return null;
  }
  OT.resolve = resolve;
  const apRun = () => S.procs.some(p => p.svc === S.d.apache);
  function listen() {
    const L = [{ port: 22, p: 'sshd', pid: 812 }];
    if (apRun()) L.push({ port: 80, p: S.d.apache, pid: 2381 });
    else if (S.svc.nginx.st === 'active') L.push({ port: 80, p: 'nginx', pid: 5101 });
    L.push({ port: 3306, p: 'mysqld', pid: 1450, a: '127.0.0.1' });
    if (S.procs.some(p => p.pid === 3120)) L.push({ port: 8080, p: 'java', pid: 3120 });
    S.ctr.filter(c => c.run).forEach(c => { const m = c.ports.match(/:(\d+)->/); if (m) L.push({ port: +m[1], p: 'docker-proxy', pid: 6000 + +m[1] % 1000 }); });
    return L.sort((a, b) => a.port - b.port);
  }
  OT.listen = () => listen();
  function fwAllows(port) {
    const r = S.fw.rt;
    if (r.includes(port + '/tcp')) return true;
    const svcmap = { ssh: 22, http: 80, https: 443, mysql: 3306, cockpit: 9090 };
    return r.some(x => svcmap[x] === port || x.toLowerCase() === ({ 80: 'http', 443: 'https', 22: 'ssh' }[port]));
  }
  /* 端口状态：open / refused / timeout。from: 'local' 本机, 'remote' 其他机器 */
  function portState(ip, port, from) {
    const self = ip === '127.0.0.1' || ip === '10.10.20.15';
    if (self) {
      const l = listen().find(x => x.port === port);
      if (!l) return 'refused';
      if (from === 'remote') { if (l.a === '127.0.0.1') return 'refused'; if (S.svc[S.d.fw === 'ufw' ? 'ufw' : 'firewalld'].st === 'active' && !fwAllows(port)) return S.d.fw === 'ufw' ? 'timeout' : 'filtered'; }
      return 'open';
    }
    const open = { '10.10.30.20': [22, 3306], '10.10.30.21': [22, 6379], '10.10.20.1': [22], '10.10.20.30': [3389, 1433, 5985, 135, 445].concat(S.win.svc.W3SVC === 'Running' ? [80] : []), '10.10.10.53': [53], '110.242.68.66': [80, 443], '183.131.227.249': [80, 443], '8.8.8.8': [53, 443], '183.3.226.35': [80, 443] };
    if (ip.startsWith('10.10.40.')) return 'timeout';
    if (open[ip]) return open[ip].includes(port) ? 'open' : 'refused';
    if (OT.LAN[ip]) return 'refused';
    return 'timeout';
  }
  OT.portState = (ip, port, from) => portState(ip, port, from);
  function pingable(ip) { if (ip.startsWith('10.10.40.')) return false; return !!(OT.LAN[ip] || OT.WAN[ip] || ip === '10.10.20.15'); }
  OT.pingable = ip => pingable(ip);
  function rtt(ip) { return OT.WAN[ip] || (ip === '127.0.0.1' || ip === '10.10.20.15' ? 0.04 : 0.4); }

  /* ---------- 命令表 ---------- */
  const C = {};
  const FILTERS = new Set(['grep', 'wc', 'sort', 'uniq', 'head', 'tail', 'awk', 'cut', 'less', 'more', 'cat', 'column', 'tr', 'xargs', 'tee', 'egrep']);

  C.help = () => ['模拟环境支持常见命令，例如：', '  文件  pwd ls cd cat less head tail find cp mv rm mkdir touch tar', '  文本  grep wc sort uniq awk cut  （支持 | 管道和 > >> 重定向）', '  用户  whoami id sudo su useradd passwd chmod chown', '  进程  ps top kill pkill systemctl journalctl', '  资源  df du free uptime lsblk lscpu nproc uname', '  网络  ip ss lsof ping traceroute curl dig nslookup nc telnet ssh ' + (S.d.fw === 'ufw' ? 'ufw' : 'firewall-cmd'), '  软件  ' + (S.d.pm === 'apt' ? 'apt dpkg' : 'dnf yum rpm') + ' crontab history echo export env which', '  脚本  变量 $(命令) if [ ] for while 函数 seq sed printf  vi/nano 编辑文件', '  容器  docker kubectl     数据库  mysql     虚拟化  systemd-detect-virt dmidecode virsh', '按 ↑↓ 翻历史命令，Tab 补全，Ctrl+L 清屏。'].join('\n');
  C.man = a => a[0] ? `${a[0]} 的手册（模拟）：真实环境输入 man ${a[0]} 查看完整说明，按 q 退出。\n常用替代：${a[0]} --help` : E('What manual page do you want?');
  C.clear = () => '\x1bCLEAR';
  C.pwd = () => S.cwd;
  C.cd = a => {
    const t = a[0] === undefined ? home() : a[0] === '-' ? (S.oldpwd || S.cwd) : rp(a[0]);
    const f = F(t);
    if (!f) return E(`bash: cd: ${a[0]}: No such file or directory`);
    if (!f.d) return E(`bash: cd: ${a[0]}: Not a directory`);
    if (!isRoot() && f.o !== S.user && f.m[9] !== 'x' && f.m[9] !== 't') return E(`bash: cd: ${a[0]}: Permission denied`);
    S.oldpwd = S.cwd; S.cwd = t; return '';
  };
  function lsLine(p, h, name) {
    const f = F(p), sz = f.d ? 4096 : fsize(p);
    const grp = f.o === 'ops' ? 'ops' : f.o;
    return `${f.m}. ${f.d ? 2 : 1} ${pad(f.o, 6)} ${pad(grp, 6)} ${lpad(h ? OT.human(sz) : sz, h ? 5 : 11)} Dec 12 09:${String(10 + (p.length % 40)).padStart(2, '0')} ${name}`;
  }
  C.ls = a => {
    const { f, rest } = flagsOf(a.filter(x => x !== '--color=auto'));
    if (a.includes('-lh') || a.includes('-hl')) { f.l = 1; f.h = 1; }
    const targets = rest.length ? rest : ['.'];
    const out = [];
    targets.forEach((t, i) => {
      const p = rp(t), e = F(p);
      if (!e) { out.push(E(`ls: cannot access '${t}': No such file or directory`)); return; }
      if (!e.d || f.d) { out.push(f.l ? lsLine(p, f.h, t) : t); return; }
      if (!isRoot() && !canRead(p)) { out.push(E(`ls: cannot open directory '${t}': Permission denied`)); return; }
      let ks = kids(p).filter(k => f.a || f.A || base(k)[0] !== '.');
      if (f.t || f.S) ks = ks.sort((x, y) => fsize(y) - fsize(x));
      if (f.r) ks.reverse();
      if (targets.length > 1) out.push((i ? '\n' : '') + t + ':');
      if (f.l) {
        out.push('total ' + Math.ceil(ks.reduce((s, k) => s + fsize(k), 0) / 1024));
        if (f.a) { out.push(lsLine(p, f.h, '.')); out.push(lsLine(par(p), f.h, '..')); }
        ks.forEach(k => out.push(lsLine(k, f.h, base(k) + (F(k).d && f.F ? '/' : ''))));
      } else out.push(ks.map(k => base(k)).join('  '));
    });
    return out.filter(x => x !== '').join('\n');
  };
  C.ll = a => C.ls(['-l'].concat(a));
  C.cat = (a, inp) => {
    const { f, rest } = flagsOf(a);
    if (!rest.length) return inp == null ? '' : inp;
    const out = [];
    for (const p of rest) { const r = readFile(p, 'cat'); out.push(r.e != null ? r.e : r.t.replace(/\n$/, '')); }
    let t = out.join('\n');
    if (f.n) t = lines(t).map((l, i) => lpad(i + 1, 6) + '  ' + l).join('\n');
    return t;
  };
  C.less = C.more = (a, inp) => { const t = C.cat(a, inp); return t + (inp == null ? '\n' + NOTE('真实环境中 less 可翻页，按 q 退出') : ''); };
  function headTail(isHead, a, inp) {
    let n = 10, follow = false; const files = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-n') n = parseInt(a[++i], 10);
      else if (/^-n\d+$/.test(x)) n = parseInt(x.slice(2), 10);
      else if (/^-\d+$/.test(x)) n = parseInt(x.slice(1), 10);
      else if (x === '-f' || x === '-F' || x === '--follow') follow = true;
      else if (/^-[fn]+\d*$/.test(x)) { follow = x.includes('f'); }
      else files.push(x);
    }
    const take = t => { const L = lines(t); return joinL(isHead ? L.slice(0, n) : L.slice(Math.max(0, L.length - n))); };
    if (!files.length) return take(inp || '');
    const out = files.map(p => { const r = readFile(p, isHead ? 'head' : 'tail'); return r.e != null ? r.e : (files.length > 1 ? `==> ${p} <==\n` : '') + take(r.t); });
    let t = out.join('\n');
    if (follow) t += '\n' + '（模拟：正在实时跟踪新内容……真实环境中会一直刷新，按 Ctrl+C 退出）\n^C';
    return t;
  }
  C.head = (a, i) => headTail(true, a, i);
  C.tail = (a, i) => headTail(false, a, i);
  C.grep = C.egrep = (a, inp) => {
    const f = {}; let pat = null; const files = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-e') { pat = a[++i]; continue; }
      if (/^-[ABC]$/.test(x)) { i++; continue; }
      if (x.startsWith('--')) continue;
      if (x[0] === '-' && x.length > 1 && pat === null || (x[0] === '-' && x.length > 1 && /^-[a-zA-Z]+$/.test(x))) { for (const c of x.slice(1)) f[c] = 1; continue; }
      if (pat === null) pat = x; else files.push(x);
    }
    if (pat === null) return E('Usage: grep [OPTION]... PATTERNS [FILE]...');
    let re;
    const src = f.F ? pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : pat.replace(/\\\|/g, '|').replace(/\\([(){}])/g, '$1');
    try { re = new RegExp(f.w ? `(?<![\\w])(?:${src})(?![\\w])` : src, f.i ? 'i' : ''); } catch (e) { re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), f.i ? 'i' : ''); }
    const srcs = [];
    if (files.length) {
      for (const p of files) {
        const ap = rp(p), e = F(ap);
        if (e && e.d) {
          if (f.r || f.R) { for (const k in S.fs) if (k.startsWith(ap + '/') && !S.fs[k].d) srcs.push({ n: k, t: canRead(k) ? S.fs[k].c : null }); }
          else srcs.push({ n: p, e: `grep: ${p}: Is a directory` });
        } else { const r = readFile(p, 'grep'); srcs.push(r.e != null ? { n: p, e: r.e } : { n: p, t: r.t }); }
      }
    } else srcs.push({ n: '', t: inp || '' });
    const multi = srcs.length > 1 || f.r || f.R;
    const out = []; let hit = 0;
    for (const s of srcs) {
      if (s.e) { out.push(s.e); continue; }
      if (s.t == null) { out.push(`grep: ${s.n}: Permission denied`); continue; }
      const L = lines(s.t); let c = 0;
      L.forEach((l, i) => {
        if (re.test(l) === !f.v) {
          c++; hit++;
          if (!f.c && !f.l && !f.q) out.push((multi ? s.n + ':' : '') + (f.n ? (i + 1) + ':' : '') + (f.o ? (l.match(re) || [''])[0] : l));
        }
      });
      if (f.c) out.push((multi ? s.n + ':' : '') + c);
      if (f.l && c) out.push(s.n);
    }
    if (!hit && !f.c) S.err = true;
    return joinL(out);
  };
  C.wc = (a, inp) => {
    const { f, rest } = flagsOf(a);
    const one = (t, n) => {
      const L = t === '' ? 0 : t.replace(/\n?$/, '\n').split('\n').length - 1, W = t.split(/\s+/).filter(Boolean).length, B = new TextEncoder().encode(t.endsWith('\n') ? t : t + (t ? '\n' : '')).length;
      const parts = [];
      if (f.l) parts.push(L); if (f.w) parts.push(W); if (f.c || f.m) parts.push(B);
      if (!parts.length) parts.push(lpad(L, 3), lpad(W, 4), lpad(B, 5));
      return parts.join(' ') + (n ? ' ' + n : '');
    };
    if (!rest.length) return one(inp || '');
    return rest.map(p => { const r = readFile(p, 'wc'); return r.e != null ? r.e : one(r.t, p); }).join('\n');
  };
  const hnum = s => { const m = String(s).trim().match(/^([\d.]+)([KMGT]?)/i); if (!m) return 0; return parseFloat(m[1]) * Math.pow(1024, ' KMGT'.indexOf((m[2] || ' ').toUpperCase())); };
  C.sort = (a, inp) => {
    let k = 0, t = null; const f = {}; const files = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-k') { k = parseInt(a[++i], 10); continue; }
      if (/^-k\d+/.test(x)) { k = parseInt(x.slice(2), 10); continue; }
      if (x === '-t') { t = a[++i]; continue; }
      if (/^--/.test(x)) { if (x.includes('reverse')) f.r = 1; if (x.includes('numeric')) f.n = 1; if (x.includes('human')) f.h = 1; continue; }
      if (x[0] === '-') { for (const c of x.slice(1)) f[c] = 1; continue; }
      files.push(x);
    }
    let src = inp || '';
    if (files.length) { const r = readFile(files[0], 'sort'); if (r.e != null) return r.e; src = r.t; }
    const key = l => { if (!k) return l; const p = t ? l.split(t) : l.trim().split(/\s+/); return p[k - 1] || ''; };
    let L = lines(src);
    L.sort((x, y) => {
      const a1 = key(x), b1 = key(y);
      if (f.h) return hnum(a1) - hnum(b1);
      if (f.n || f.g) return (parseFloat(a1) || 0) - (parseFloat(b1) || 0);
      return a1 < b1 ? -1 : a1 > b1 ? 1 : 0;
    });
    if (f.r) L.reverse();
    if (f.u) L = L.filter((l, i) => i === 0 || l !== L[i - 1]);
    return joinL(L);
  };
  C.uniq = (a, inp) => {
    const { f } = flagsOf(a); const L = lines(inp || ''); const out = [];
    for (const l of L) { const last = out[out.length - 1]; if (last && last.l === l) last.n++; else out.push({ l, n: 1 }); }
    return joinL(out.filter(o => !f.d || o.n > 1).map(o => (f.c ? lpad(o.n, 7) + ' ' : '') + o.l));
  };
  C.awk = (a, inp) => {
    let sep = null; let prog = null; const files = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-F') { sep = a[++i]; continue; }
      if (x.startsWith('-F')) { sep = x.slice(2); continue; }
      if (prog === null) prog = x; else files.push(x);
    }
    if (!prog) return E('usage: awk [-F fs] \'prog\' [file ...]');
    let src = inp || '';
    if (files.length) { const r = readFile(files[0], 'awk'); if (r.e != null) return r.e; src = r.t; }
    const m = prog.match(/^\s*(?:\/(.+?)\/|(\$\w+|NR)\s*(==|!=|>|<|>=|<=|~)\s*("?[^"{]*"?))?\s*(?:\{\s*print\s*(.*?)\s*;?\s*\})?\s*$/);
    if (!m || (!m[5] && !m[1] && !m[2])) return E('awk: 模拟环境支持 \'{print $1}\'、\'/关键字/ {print $1,$3}\'、\'$9==404 {print $7}\' 这类写法');
    const re = m[1] ? new RegExp(m[1]) : null;
    return joinL(lines(src).map((l, idx) => {
      const fld = sep ? l.split(sep === '\\t' ? '\t' : sep) : l.trim().split(/\s+/);
      const val = v => { if (v === '$0') return l; if (v === 'NR') return idx + 1; if (v === '$NF') return fld[fld.length - 1]; const n = v.match(/^\$(\d+)$/); return n ? (fld[+n[1] - 1] || '') : v.replace(/^"|"$/g, ''); };
      if (re && !re.test(l)) return null;
      if (m[2]) {
        const L = val(m[2]), R = m[4].replace(/^"|"$/g, '');
        const nl = parseFloat(L), nr = parseFloat(R), num = !isNaN(nl) && !isNaN(nr);
        const ok = { '==': num ? nl === nr : String(L) === R, '!=': num ? nl !== nr : String(L) !== R, '>': nl > nr, '<': nl < nr, '>=': nl >= nr, '<=': nl <= nr, '~': new RegExp(R.replace(/^\/|\/$/g, '')).test(L) }[m[3]];
        if (!ok) return null;
      }
      if (!m[5]) return l;
      return m[5].split(/\s*,\s*/).map(e => e.split(/\s+/).map(val).join('')).join(' ');
    }).filter(x => x !== null));
  };
  C.cut = (a, inp) => {
    let d = '\t', fl = null; const files = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '-d') d = a[++i]; else if (x.startsWith('-d')) d = x.slice(2);
      else if (x === '-f') fl = a[++i]; else if (x.startsWith('-f')) fl = x.slice(2);
      else files.push(x);
    }
    if (!fl) return E('cut: you must specify a list of bytes, characters, or fields');
    let src = inp || ''; if (files.length) { const r = readFile(files[0], 'cut'); if (r.e != null) return r.e; src = r.t; }
    const want = n => fl.split(',').some(r => { const [s, e] = r.split('-'); if (e === undefined) return +s === n; return n >= (+s || 1) && n <= (e === '' ? 1e9 : +e); });
    return joinL(lines(src).map(l => l.split(d).filter((_, i) => want(i + 1)).join(d)));
  };
  C.column = (a, inp) => inp || '';
  C.tee = (a, inp) => { a.filter(x => x[0] !== '-').forEach(p => writeFile(p, (inp || '') + '\n', a.includes('-a'))); return inp || ''; };
  C.tr = (a, inp) => { if (a[0] === '-d') return (inp || '').split(a[1]).join(''); if (a[0] === 'a-z' && a[1] === 'A-Z') return (inp || '').toUpperCase(); return inp || ''; };
  C.xargs = () => E('xargs: 模拟环境暂不支持 xargs，请分步执行');
  const unesc = t => t.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  C.echo = a => { let i = 0, e = false; while (/^-[neE]+$/.test(a[i] || '')) { if (a[i].includes('e')) e = true; i++; } const t = a.slice(i).join(' '); return e ? unesc(t) : t; };
  C.printf = a => {
    if (!a.length) return E('printf: usage: printf format [arguments]');
    const fmt = unesc(a[0]), args = a.slice(1);
    const n = (fmt.match(/%-?\d*[sd]/g) || []).length;
    let r = '', k = 0;
    do {
      r += fmt.replace(/%(-?)(\d*)([sd%])/g, (m, l, w, c) => { if (c === '%') return '%'; let v = args[k++] != null ? args[k - 1] : ''; if (c === 'd') v = String(parseInt(v, 10) || 0); return w ? (l ? String(v).padEnd(+w) : String(v).padStart(+w)) : v; });
    } while (n && k < args.length);
    return r.replace(/\n$/, '');
  };
  function testExpr(a) {
    if (a[0] === '!') { const r = testExpr(a.slice(1)); return r === null ? null : !r; }
    if (a.length === 0) return false;
    if (a.length === 1) return a[0] !== '';
    if (a.length === 2) {
      const [op, v] = a, p = rp(v), f = F(p);
      const T = { '-z': v === '', '-n': v !== '', '-e': !!f, '-f': !!f && !f.d, '-d': !!f && !!f.d, '-s': !!f && !f.d && fsize(p) > 0, '-r': !!f && canRead(p), '-w': !!f && (isRoot() || f.o === S.user), '-x': !!f && /x/.test(f.m), '-L': false };
      return op in T ? T[op] : null;
    }
    if (a.length === 3) {
      const [x, op, y] = a;
      if (/^-(eq|ne|gt|ge|lt|le)$/.test(op)) {
        if (!/^-?\d+$/.test(x) || !/^-?\d+$/.test(y)) throw new Error(`bash: [: ${/^-?\d+$/.test(x) ? y : x}: integer expression expected`);
        const nx = +x, ny = +y;
        return { '-eq': nx === ny, '-ne': nx !== ny, '-gt': nx > ny, '-ge': nx >= ny, '-lt': nx < ny, '-le': nx <= ny }[op];
      }
      if (op === '=' || op === '==') return /[*?]/.test(y) ? new RegExp('^' + y.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$').test(x) : x === y;
      if (op === '!=') return x !== y;
      if (op === '=~') { try { return new RegExp(y).test(x); } catch (err) { return null; } }
      if (op === '<') return x < y; if (op === '>') return x > y;
    }
    return null;
  }
  C.test = C['['] = C['[['] = (a, inp, name) => {
    const args = a.slice();
    const close = { '[': ']', '[[': ']]' }[name];
    if (close) { if (args[args.length - 1] !== close) return E(`bash: ${name}: missing \`${close}'`) + '\n' + NOTE(`${name} 和 ${close} 两边都要留空格，例如 [ -f 文件 ]`); args.pop(); }
    let r;
    try { r = testExpr(args); } catch (x) { return E(x.message); }
    if (r === null) return E(`bash: ${name}: 模拟环境不支持这种判断写法`) + '\n' + NOTE('常用判断：-f 文件存在、-d 目录存在、-z 字符串为空、= 字符串相等、-eq/-gt/-lt 数字比较');
    if (!r) S.err = true;
    return '';
  };
  C.seq = a => {
    const n = a.filter(x => /^-?\d+$/.test(x)).map(Number);
    const [s0, st, e0] = n.length === 1 ? [1, 1, n[0]] : n.length === 2 ? [n[0], 1, n[1]] : n.length === 3 ? n : [null];
    if (s0 === null) return E('seq: missing operand');
    const r = []; for (let i = s0; st > 0 ? i <= e0 : i >= e0; i += st) { r.push(i); if (r.length > 1000) break; }
    return r.join('\n');
  };
  C.basename = a => (a[0] ? base(a[0].replace(/\/+$/, '')).replace(a[1] ? new RegExp(a[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') : /$^/, '') : E('basename: missing operand'));
  C.dirname = a => (a[0] ? par(a[0].replace(/\/+$/, '')) || '.' : E('dirname: missing operand'));
  C.read = () => { S.err = true; return NOTE('模拟终端不支持 read 交互输入，可以改用脚本参数 $1 传值'); };
  C.sed = (a, inp) => {
    let inplace = false, quiet = false, ext = false; const scripts = [], files = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (/^-i/.test(x)) { inplace = true; continue; }
      if (x === '-n') { quiet = true; continue; }
      if (x === '-E' || x === '-r') { ext = true; continue; }
      if (x === '-e') { scripts.push(a[++i]); continue; }
      if (/^-[a-zA-Z]+$/.test(x)) { if (x.includes('n')) quiet = true; if (x.includes('i')) inplace = true; if (/[Er]/.test(x)) ext = true; continue; }
      if (!scripts.length) scripts.push(x); else files.push(x);
    }
    if (!scripts.length) return E('Usage: sed [OPTION]... {script} [input-file]...');
    const toRe = (r, fl) => { if (!ext) r = r.replace(/\\([(){}+?|])|([(){}+?|])/g, (m, esc1, raw) => (esc1 ? esc1 : '\\' + raw)); return new RegExp(r, fl); };
    const cmds = [];
    for (const sc of scripts.join(';').split(/;(?=\s*(?:\d|\$|\/|s\W|[pd]\b))/)) {
      let t = sc.trim(); if (!t) continue;
      const am = t.match(/^(\d+|\$|\/(?:[^/\\]|\\.)*\/)(?:,(\d+|\$|\/(?:[^/\\]|\\.)*\/))?\s*/);
      const addr = am ? [am[1], am[2]] : null; if (am) t = t.slice(am[0].length);
      if (t[0] === 's') {
        const d = t[1], parts = []; let cur = '';
        for (let i = 2; i < t.length; i++) { if (t[i] === '\\' && t[i + 1] === d) { cur += d; i++; continue; } if (t[i] === d) { parts.push(cur); cur = ''; continue; } cur += t[i]; }
        parts.push(cur);
        if (parts.length < 3) return E(`sed: -e expression #1, char ${t.length}: unterminated \`s' command`);
        let re; try { re = toRe(parts[0], parts[2].includes('g') ? 'g' + (parts[2].includes('I') ? 'i' : '') : (parts[2].includes('I') ? 'i' : '')); } catch (x) { return E('sed: -e expression #1: 正则写法有误'); }
        cmds.push({ addr, k: 's', re, to: parts[1].replace(/\$/g, '$$$$').replace(/\\(\d)/g, '$$$1').replace(/(^|[^\\])&/g, '$1$$&').replace(/\\&/g, '&'), p: parts[2].includes('p') });
      } else if (t === 'p' || t === 'd') cmds.push({ addr, k: t });
      else return E(`sed: -e expression #1, char 1: unknown command: \`${t[0] || ''}'`) + '\n' + NOTE('模拟环境支持 s/旧/新/g 替换、Np 打印、Nd 删除、/关键字/d');
    }
    const one = (text) => {
      const ls = text.split('\n'); const tail = ls[ls.length - 1] === '' ? ls.pop() : null; const res = [];
      const hit = (addr, i, l) => {
        if (!addr) return true;
        const m1 = x => (x === '$' ? i === ls.length - 1 : x[0] === '/' ? toRe(x.slice(1, -1)).test(l) : i + 1 === +x);
        if (!addr[1]) return m1(addr[0]);
        const lo = addr[0] === '$' ? ls.length : +addr[0], hi = addr[1] === '$' ? ls.length : +addr[1];
        return i + 1 >= lo && i + 1 <= hi;
      };
      ls.forEach((l, i) => {
        let del = false;
        for (const c of cmds) {
          if (!hit(c.addr, i, l)) continue;
          if (c.k === 'd') { del = true; break; }
          if (c.k === 'p') res.push(l);
          if (c.k === 's') { const nl = l.replace(c.re, c.to); if (c.p && nl !== l) res.push(nl); l = nl; }
        }
        if (!del && !quiet) res.push(l);
      });
      return res.join('\n') + (tail !== null && res.length ? '\n' : '');
    };
    if (!files.length) { if (inp == null) return E('sed: no input files'); return one(inp + '\n').replace(/\n$/, ''); }
    const out = [];
    for (const f of files) {
      const r = readFile(f, 'sed'); if (r.e) { out.push(r.e.replace(/^sed: /, 'sed: can\'t read ').replace(': No such', ': No such')); continue; }
      const res = one(r.t);
      if (inplace) { const w = writeFile(f, res); if (w) out.push(E(`sed: couldn't open temporary file ${f.replace(/[^/]*$/, '')}sedXXXX: Permission denied`)); }
      else out.push(res.replace(/\n$/, ''));
    }
    return out.filter(Boolean).join('\n');
  };
  C.touch = a => { const out = []; a.filter(x => x[0] !== '-').forEach(p => { const ap = rp(p); if (F(ap)) return; const r = writeFile(p, ''); if (r) out.push(r.replace('bash:', 'touch: cannot touch').replace(': Permission', ': Permission')); }); return out.join('\n'); };
  C.mkdir = a => {
    const { f, rest } = flagsOf(a); const out = [];
    for (const p of rest) {
      const ap = rp(p);
      if (F(ap)) { if (!f.p) out.push(E(`mkdir: cannot create directory '${p}': File exists`)); continue; }
      if (!F(par(ap)) && !f.p) { out.push(E(`mkdir: cannot create directory '${p}': No such file or directory`)); continue; }
      let anc = par(ap); while (!F(anc)) anc = par(anc);
      if (!canWriteDir(anc)) { out.push(E(`mkdir: cannot create directory '${p}': Permission denied`) + '\n' + NOTE(`${anc} 属于 ${F(anc).o}，需要 sudo`)); continue; }
      ensureDirs(ap);
    }
    return out.join('\n');
  };
  C.rm = a => {
    const { f, rest } = flagsOf(a); const out = [];
    for (const p of rest) {
      const ap = rp(p), e = F(ap);
      if (['/', '/etc', '/usr', '/var', '/home', '/boot'].includes(ap)) { out.push(E(`rm: 模拟环境拒绝删除关键目录 ${ap}`) + '\n' + NOTE('rm -rf 删除不可恢复，生产环境务必确认路径')); continue; }
      if (!e) { if (!f.f) out.push(E(`rm: cannot remove '${p}': No such file or directory`)); continue; }
      if (e.d && !f.r && !f.R) { out.push(E(`rm: cannot remove '${p}': Is a directory`)); continue; }
      if (!canWriteDir(par(ap))) { out.push(E(`rm: cannot remove '${p}': Permission denied`) + '\n' + NOTE('需要 sudo')); continue; }
      const pre = ap + '/';
      for (const k of Object.keys(S.fs)) if (k === ap || k.startsWith(pre)) { const g = S.fs[k]; if (!k.startsWith('/data/')) S.freed += g.d ? (g.x || 0) : fsize(k); delete S.fs[k]; }
      if (S.cwd === ap || S.cwd.startsWith(pre)) S.cwd = par(ap);
    }
    return out.join('\n');
  };
  function copy(a, move) {
    const { f, rest } = flagsOf(a);
    if (rest.length < 2) return E(`${move ? 'mv' : 'cp'}: missing destination file operand`);
    const dst = rest.pop(); const ad = rp(dst); const out = [];
    for (const s of rest) {
      const as = rp(s), e = F(as);
      if (!e) { out.push(E(`${move ? 'mv' : 'cp'}: cannot stat '${s}': No such file or directory`)); continue; }
      if (!canRead(as)) { out.push(E(`cp: cannot open '${s}' for reading: Permission denied`)); continue; }
      if (e.d && !move && !f.r && !f.R && !f.a) { out.push(E(`cp: -r not specified; omitting directory '${s}'`)); continue; }
      const target = F(ad) && F(ad).d ? (ad === '/' ? '' : ad) + '/' + base(as) : ad;
      if (!F(par(target))) { out.push(E(`${move ? 'mv' : 'cp'}: cannot create '${dst}': No such file or directory`)); continue; }
      if (!canWriteDir(par(target))) { out.push(E(`${move ? 'mv' : 'cp'}: cannot create regular file '${dst}': Permission denied`)); continue; }
      const pre = as + '/';
      for (const k of Object.keys(S.fs)) if (k === as || k.startsWith(pre)) {
        const nk = target + k.slice(as.length); S.fs[nk] = Object.assign({}, S.fs[k], move ? {} : { o: S.user });
        if (move) delete S.fs[k];
      }
    }
    return out.join('\n');
  }
  C.cp = a => copy(a, false);
  C.mv = a => copy(a, true);
  C.find = a => {
    let root = '.'; let i = 0;
    if (a[0] && a[0][0] !== '-') { root = a[0]; i = 1; }
    let name = null, iname = false, type = null, size = null, mm = null;
    for (; i < a.length; i++) {
      if (a[i] === '-name' || a[i] === '-iname') { iname = a[i] === '-iname'; name = a[++i]; }
      else if (a[i] === '-type') type = a[++i];
      else if (a[i] === '-size') size = a[++i];
      else if (a[i] === '-mtime' || a[i] === '-maxdepth' || a[i] === '-exec') { mm = a[++i]; if (a[i - 1] === '-exec') return E('find: 模拟环境不支持 -exec，可先 find 列出再处理'); }
    }
    const ar = rp(root);
    if (!F(ar)) return E(`find: '${root}': No such file or directory`);
    const re = name ? new RegExp('^' + name.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', iname ? 'i' : '') : null;
    let sz = null;
    if (size) { const m = size.match(/^([+-]?)(\d+)([kMG]?)$/); if (m) sz = { s: m[1], n: +m[2] * ({ k: 1024, M: 1024 ** 2, G: 1024 ** 3, '': 512 }[m[3]]) }; }
    const out = []; const denied = [];
    const all = Object.keys(S.fs).filter(k => k === ar || k.startsWith(ar === '/' ? '/' : ar + '/')).sort();
    for (const k of all) {
      const e = S.fs[k];
      const lockedBy = all.find(d => S.fs[d].d && k.startsWith(d + '/') && !isRoot() && S.fs[d].o !== S.user && S.fs[d].m[7] !== 'r');
      if (lockedBy) { if (!denied.includes(lockedBy)) denied.push(lockedBy); continue; }
      if (re && !re.test(base(k))) continue;
      if (type && (type === 'f') === !!e.d) continue;
      if (sz) { const v = e.d ? 4096 : fsize(k); if (sz.s === '+' ? v <= sz.n : sz.s === '-' ? v >= sz.n : v !== sz.n) continue; }
      const disp = root === '.' ? (k === ar ? '.' : './' + k.slice(ar === '/' ? 1 : ar.length + 1)) : ar === '/' ? k : (root.replace(/\/$/, '') + k.slice(ar.length)) || '/';
      out.push(disp);
    }
    denied.forEach(d => out.push(`find: '${d}': Permission denied`));
    if (denied.length) out.push(NOTE('部分目录无权限，可加 sudo；也可在命令末尾加 2>/dev/null 隐藏报错'));
    return joinL(out);
  };
  C.which = a => {
    const bin = { systemctl: '/usr/bin/systemctl', java: '/usr/bin/java', python3: '/usr/bin/python3', nginx: '/usr/sbin/nginx', docker: '/usr/bin/docker', kubectl: '/usr/local/bin/kubectl', mysql: '/usr/bin/mysql', ip: '/usr/sbin/ip', ss: '/usr/sbin/ss', firewall: '' };
    return a.map(x => C[x] || bin[x] ? (bin[x] || '/usr/bin/' + x) : E(`/usr/bin/which: no ${x} in (${S.env.PATH})`)).join('\n');
  };
  C.type = a => a.map(x => C[x] ? `${x} is ${C.which([x])}` : E(`bash: type: ${x}: not found`)).join('\n');
  C.file = a => a.map(p => { const e = F(rp(p)); if (!e) return E(`${p}: cannot open`); if (e.d) return `${p}: directory`; return `${p}: ${/\.sh$|\.py$/.test(p) ? 'script, ASCII text executable' : /\.gz$/.test(p) ? 'gzip compressed data' : /\.jar$/.test(p) ? 'Java archive data (JAR)' : 'ASCII text'}`; }).join('\n');
  C.stat = a => a.map(p => { const ap = rp(p), e = F(ap); if (!e) return E(`stat: cannot statx '${p}': No such file or directory`); return `  File: ${p}\n  Size: ${fsize(ap)}\tBlocks: ${Math.ceil(fsize(ap) / 512)}\t${e.d ? 'directory' : 'regular file'}\nAccess: (${e.m})  Uid: ( ${e.o})\nModify: 2026-12-12 09:10:00.000000000 +0800`; }).join('\n');

  /* 用户与权限 */
  C.whoami = () => S.sudo ? 'root' : S.user;
  C.id = a => {
    const u = a[0] || (S.sudo ? 'root' : S.user);
    if (u === 'root') return 'uid=0(root) gid=0(root) groups=0(root)';
    if (u === 'ops') return `uid=1000(ops) gid=1000(ops) groups=1000(ops),${S.d.grp === 'wheel' ? '10(wheel)' : '27(sudo)'},982(docker)`;
    if (S.users.includes(u)) { const n = 1001 + S.users.indexOf(u); return `uid=${n}(${u}) gid=${n}(${u}) groups=${n}(${u})`; }
    return E(`id: '${u}': no such user`);
  };
  C.groups = () => S.user === 'root' ? 'root' : `ops ${S.d.grp} docker`;
  C.who = C.w = () => `ops      pts/0        2026-12-12 08:55 (10.10.20.88)\nzhangwei pts/1        2026-12-12 09:02 (10.10.20.91)`;
  C.last = () => 'ops      pts/0        10.10.20.88      Sat Dec 12 08:55   still logged in\nzhangwei pts/1        10.10.20.91      Sat Dec 12 09:02   still logged in\nreboot   system boot  ' + S.d.kernel.slice(0, 16) + ' Sat Oct 31 14:12   still running';
  C.useradd = C.adduser = a => {
    const n = a.filter(x => x[0] !== '-').pop();
    if (!isRoot()) return E('useradd: Permission denied.\nuseradd: cannot lock /etc/passwd; try again later.') + '\n' + NOTE('创建用户需要 root 权限，用 sudo useradd ' + (n || '用户名'));
    if (!n) return E('Usage: useradd [options] LOGIN');
    if (S.users.includes(n)) return E(`useradd: user '${n}' already exists`);
    S.users.push(n); S.fs['/home/' + n] = { d: 1, o: n, m: 'drwx------', x: 0 };
    S.fs['/etc/passwd'].c += `${n}:x:${1000 + S.users.length}:${1000 + S.users.length}::/home/${n}:/bin/bash\n`;
    return '';
  };
  C.userdel = a => { const n = a.filter(x => x[0] !== '-').pop(); if (!isRoot()) return E('userdel: Permission denied.'); if (!S.users.includes(n)) return E(`userdel: user '${n}' does not exist`); S.users = S.users.filter(x => x !== n); return ''; };
  C.passwd = a => {
    const n = a[0] || S.user;
    if (n !== S.user && !isRoot()) return E('passwd: Only root can specify a user name.');
    return `Changing password for user ${n}.\n（模拟：已跳过交互输入新密码）\npasswd: all authentication tokens updated successfully.`;
  };
  function modeFrom(cur, spec) {
    const isD = cur[0] === 'd';
    if (/^[0-7]{3,4}$/.test(spec)) { const o = spec.slice(-3); return (isD ? 'd' : '-') + [...o].map(dg => { const v = +dg; return (v & 4 ? 'r' : '-') + (v & 2 ? 'w' : '-') + (v & 1 ? 'x' : '-'); }).join(''); }
    const m = spec.match(/^([ugoa]*)([+\-=])([rwxX]+)$/); if (!m) return null;
    const who = m[1] ? m[1].replace('a', 'ugo') : 'ugo'; const arr = cur.split('');
    const idx = { u: 1, g: 4, o: 7 }; const bit = { r: 0, w: 1, x: 2, X: 2 };
    for (const w of 'ugo') {
      if (!who.includes(w)) continue;
      if (m[2] === '=') for (let k = 0; k < 3; k++) arr[idx[w] + k] = '-';
      for (const p of m[3]) arr[idx[w] + bit[p]] = m[2] === '-' ? '-' : (p === 'X' ? 'x' : p);
    }
    return arr.join('');
  }
  C.chmod = a => {
    const { f, rest } = flagsOf(a.filter(x => !/^[+-][rwxX]+$/.test(x) || false));
    const raw = a.filter(x => !/^-R$/.test(x));
    const spec = raw[0]; const files = raw.slice(1);
    if (!spec || !files.length) return E('chmod: missing operand');
    const out = [];
    for (const p of files) {
      const ap = rp(p), e = F(ap);
      if (!e) { out.push(E(`chmod: cannot access '${p}': No such file or directory`)); continue; }
      if (!isRoot() && e.o !== S.user) { out.push(E(`chmod: changing permissions of '${p}': Operation not permitted`)); continue; }
      const nm = modeFrom(e.m, spec); if (!nm) { out.push(E(`chmod: invalid mode: '${spec}'`)); continue; }
      e.m = nm;
    }
    void f; void rest;
    return out.join('\n');
  };
  C.chown = a => {
    const raw = a.filter(x => x !== '-R'); const spec = raw[0]; const files = raw.slice(1);
    if (!spec || !files.length) return E('chown: missing operand');
    if (!isRoot()) return E(`chown: changing ownership of '${files[0]}': Operation not permitted`) + '\n' + NOTE('修改属主需要 sudo');
    const u = spec.split(/[:.]/)[0];
    if (u && !S.users.includes(u)) return E(`chown: invalid user: '${spec}'`);
    const out = [];
    for (const p of files) {
      const ap = rp(p); if (!F(ap)) { out.push(E(`chown: cannot access '${p}': No such file or directory`)); continue; }
      for (const k in S.fs) if (k === ap || (a.includes('-R') && k.startsWith(ap + '/'))) S.fs[k].o = u;
    }
    return out.join('\n');
  };
  C.umask = () => '0022';

  /* 进程与服务 */
  function psRows(sortKey) {
    let P = S.procs.slice();
    if (sortKey) { const desc = sortKey[0] === '-'; const k = sortKey.replace(/^[-+]/, '').replace('%', ''); P.sort((x, y) => (desc ? -1 : 1) * ((x[k === 'mem' ? 'mem' : 'cpu']) - (y[k === 'mem' ? 'mem' : 'cpu']))); }
    return P;
  }
  C.ps = a => {
    const all = a.join(' ');
    let sk = (all.match(/--sort[= ]([-+]?%?\w+)/) || [])[1];
    if (/aux|-ef|-e\b|ax/.test(all) || sk) {
      const P = psRows(sk);
      if (/-ef/.test(all)) return ['UID          PID    PPID  C STIME TTY          TIME CMD'].concat(P.map(p => `${pad(p.u, 8)} ${lpad(p.pid, 7)} ${lpad(p.pid === 1 ? 0 : (p.pid === 2382 || p.pid === 2383 ? 2381 : 1), 7)}  ${Math.round(p.cpu)} 08:02 ${p.pid === 5871 ? 'pts/0   ' : '?       '} 00:${String(Math.floor(p.cpu / 2)).padStart(2, '0')}:00 ${p.c}`)).join('\n');
      return ['USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND'].concat(P.map(p => `${pad(p.u, 8)} ${lpad(p.pid, 7)} ${lpad(p.cpu.toFixed(1), 4)} ${lpad(p.mem.toFixed(1), 4)} ${lpad(Math.round(p.mem * 160000 + 12000), 7)} ${lpad(Math.round(p.mem * 158000 + 3000), 6)} ${p.pid === 5871 ? 'pts/0   ' : '?       '} ${p.cpu > 50 ? 'Rl  ' : 'Ss  '} 08:02 ${lpad(Math.floor(p.cpu / 2) + ':' + String(Math.round(p.cpu) % 60).padStart(2, '0'), 6)} ${p.c}`)).join('\n');
    }
    const pm = all.match(/-p\s*(\d+)/);
    if (pm) { const p = S.procs.find(x => x.pid === +pm[1]); return '    PID TTY          TIME CMD' + (p ? `\n${lpad(p.pid, 7)} ?        00:00:12 ${p.c.split(' ')[0].split('/').pop()}` : ''); }
    return '    PID TTY          TIME CMD\n   5871 pts/0    00:00:00 bash\n   6120 pts/0    00:00:00 ps';
  };
  C.pgrep = a => { const n = a.filter(x => x[0] !== '-').pop() || ''; const r = S.procs.filter(p => p.c.includes(n)).map(p => a.includes('-a') || a.includes('-l') ? `${p.pid} ${p.c}` : String(p.pid)); if (!r.length) S.err = true; return joinL(r); };
  C.top = C.htop = () => {
    const P = psRows('-cpu');
    return [`top - ${clock()} up 41 days,  3:12,  2 users,  load average: 3.86, 3.41, 2.97`,
      `Tasks: 213 total,   2 running, 211 sleeping,   0 stopped,   0 zombie`,
      `%Cpu(s): ${(P[0].cpu * 0.55 + 4).toFixed(1)} us,  3.1 sy,  0.0 ni, ${(96 - P[0].cpu * 0.55 - 3.1).toFixed(1)} id,  0.4 wa,  0.0 hi,  0.2 si,  0.0 st`,
      'MiB Mem :  15731.2 total,    812.4 free,  11206.8 used,   3712.0 buff/cache',
      'MiB Swap:   4096.0 total,   3610.2 free,    485.8 used.   4023.1 avail Mem', '',
      '    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND']
      .concat(P.slice(0, 10).map(p => `${lpad(p.pid, 7)} ${pad(p.u, 8)}  20   0 ${lpad(Math.round(p.mem * 160) + 'm', 7)} ${lpad(Math.round(p.mem * 150) + 'm', 6)}  12.1m ${p.cpu > 10 ? 'R' : 'S'} ${lpad(p.cpu.toFixed(1), 5)} ${lpad(p.mem.toFixed(1), 5)} ${lpad(Math.floor(p.cpu * 3) + ':12.40', 9)} ${p.c.split(' ')[0].split('/').pop()}`))
      .concat(['', '（模拟快照：真实 top 会持续刷新，按 P 按 CPU 排序、M 按内存排序、q 退出）']).join('\n');
  };
  function killPids(pids, sig) {
    const out = [];
    for (const pid of pids) {
      const p = S.procs.find(x => x.pid === pid);
      if (!p) { out.push(E(`bash: kill: (${pid}) - No such process`)); continue; }
      if (!isRoot() && p.u !== S.user) { out.push(E(`bash: kill: (${pid}) - Operation not permitted`) + '\n' + NOTE(`该进程属于 ${p.u}，需要 sudo kill ${pid}`)); continue; }
      if (pid === 1) { out.push(E('模拟环境拒绝结束 PID 1（systemd）')); continue; }
      const group = p.svc && S.procs.filter(x => x.svc === p.svc).length > 1 && (pid === 2381 || pid === 5101) ? S.procs.filter(x => x.svc === p.svc) : [p];
      S.procs = S.procs.filter(x => !group.includes(x));
      if (p.svc && S.svc[p.svc] && !S.procs.some(x => x.svc === p.svc)) {
        S.svc[p.svc].st = sig === '9' ? 'failed' : 'inactive';
        (S.jl[p.svc] = S.jl[p.svc] || []).push(`Dec 12 ${clock()} web-01 systemd[1]: ${p.svc}.service: ${sig === '9' ? 'Main process exited, code=killed, status=9/KILL' : 'Deactivated successfully.'}`);
      }
    }
    return out.join('\n');
  }
  C.kill = a => {
    if (a[0] === '-l') return ' 1) SIGHUP   2) SIGINT   9) SIGKILL  15) SIGTERM  18) SIGCONT  19) SIGSTOP';
    let sig = '15'; const pids = [];
    for (const x of a) { if (/^-(\d+|KILL|TERM|9|15)$/.test(x)) sig = x.slice(1).replace('KILL', '9').replace('TERM', '15'); else if (/^-s$/.test(x)) continue; else if (/^\d+$/.test(x)) pids.push(+x); }
    if (!pids.length) return E('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid ...');
    return killPids(pids, sig);
  };
  C.pkill = C.killall = a => {
    const n = a.filter(x => x[0] !== '-').pop(); if (!n) return E('pkill: no matching criteria specified');
    const pids = S.procs.filter(p => p.c.includes(n)).map(p => p.pid);
    if (!pids.length) return E(a === 'killall' ? `${n}: no process found` : '');
    const sig = a.includes('-9') ? '9' : '15';
    return killPids([pids[0]].concat(pids.slice(1).filter(x => S.procs.some(p => p.pid === x))), sig);
  };
  function svcName(n) { n = (n || '').replace(/\.service$/, ''); if (n === 'mysql') n = 'mysqld'; if (n === 'ssh') n = 'sshd'; if (n === 'cron') n = 'crond'; if ((n === 'httpd' || n === 'apache2') && !S.svc[n]) n = S.d.apache; return n; }
  function svcStatus(n) {
    const s = S.svc[n];
    if (!s) return E(`Unit ${n}.service could not be found.`);
    const main = S.procs.find(p => p.svc === n);
    const dot = s.st === 'active' ? '●' : s.st === 'failed' ? '×' : '○';
    const act = s.st === 'active' ? 'active (running) since Sat 2026-12-12 08:02:20 CST; 1h 22min ago' : s.st === 'failed' ? "failed (Result: exit-code) since Sat 2026-12-12 08:02:13 CST; 1h 22min ago" : 'inactive (dead)';
    const L = [`${dot} ${n}.service - ${s.desc}`, `     Loaded: loaded (/usr/lib/systemd/system/${n}.service; ${s.en ? 'enabled' : 'disabled'}; preset: disabled)`, `     Active: ${act}`];
    if (main && s.st === 'active') { L.push(`   Main PID: ${main.pid} (${main.c.split(' ')[0].split('/').pop().replace(':', '')})`); L.push(`     Memory: ${Math.round(main.mem * 157)}.4M`); L.push(`        CPU: ${Math.floor(main.cpu)}min 12.402s`); }
    if (s.st === 'failed' && n === 'nginx') L.push('    Process: 2912 ExecStart=/usr/sbin/nginx (code=exited, status=1/FAILURE)');
    const j = (S.jl[n] || []).slice(-5); if (j.length) L.push('', ...j);
    return L.join('\n');
  }
  C.systemctl = a => {
    const args = a.filter(x => !/^--(no-pager|now|quiet|full|type=service|all)$/.test(x) && x !== '-l');
    const act = args[0]; const names = args.slice(1).map(svcName);
    const now = a.includes('--now');
    if (!act || act === 'list-units' || act === '--failed' || (act === 'list-units' && a.includes('--failed'))) {
      const onlyFailed = a.join(' ').includes('failed');
      const rows = Object.keys(S.svc).filter(k => !onlyFailed || S.svc[k].st === 'failed').map(k => `${S.svc[k].st === 'failed' ? '●' : ' '} ${pad(k + '.service', 22)} loaded ${pad(S.svc[k].st, 8)} ${pad(S.svc[k].st === 'active' ? 'running' : S.svc[k].st === 'failed' ? 'failed' : 'dead', 7)} ${S.svc[k].desc}`);
      return ['  UNIT                   LOAD   ACTIVE   SUB     DESCRIPTION'].concat(rows, ['', `${rows.length} loaded units listed.`]).join('\n');
    }
    if (act === 'list-unit-files') return ['UNIT FILE              STATE'].concat(Object.keys(S.svc).map(k => `${pad(k + '.service', 22)} ${S.svc[k].en ? 'enabled' : 'disabled'}`)).join('\n');
    if (act === 'daemon-reload') return isRoot() ? '' : E('Failed to reload daemon: Access denied');
    if (!names.length) return E(`Too few arguments.`);
    const out = [];
    for (const n of names) {
      const s = S.svc[n];
      if (act === 'status') { out.push(svcStatus(n)); continue; }
      if (!s) { out.push(E(`Failed to ${act} ${n}.service: Unit ${n}.service not found.`)); continue; }
      if (act === 'is-active') { out.push(s.st); if (s.st !== 'active') S.err = true; continue; }
      if (act === 'is-enabled') { out.push(s.en ? 'enabled' : 'disabled'); continue; }
      if (!isRoot()) { out.push(E(`Failed to ${act} ${n}.service: Access denied`) + '\n' + NOTE(`管理服务需要 root，用 sudo systemctl ${act} ${n}`)); continue; }
      if (act === 'enable' || act === 'disable') {
        s.en = act === 'enable';
        out.push(act === 'enable' ? `Created symlink /etc/systemd/system/multi-user.target.wants/${n}.service → /usr/lib/systemd/system/${n}.service.` : `Removed "/etc/systemd/system/multi-user.target.wants/${n}.service".`);
        if (now) out.push(C.systemctl([act === 'enable' ? 'start' : 'stop', n]));
        continue;
      }
      if (act === 'stop' || act === 'restart' || act === 'reload') {
        if (act === 'reload' && s.st !== 'active') { out.push(E(`Job for ${n}.service invalid.`)); continue; }
        if (act !== 'reload') { S.procs = S.procs.filter(p => p.svc !== n); s.st = 'inactive'; (S.jl[n] = S.jl[n] || []).push(`Dec 12 ${clock()} web-01 systemd[1]: Stopped ${s.desc}.`); }
        if (act === 'stop') continue;
      }
      if (act === 'start' || act === 'restart' || act === 'reload') {
        if (act === 'reload') continue;
        if (n === 'nginx' && apRun()) {
          s.st = 'failed';
          (S.jl.nginx).push(`Dec 12 ${clock()} web-01 nginx[6201]: nginx: [emerg] bind() to 0.0.0.0:80 failed (98: Address already in use)`, `Dec 12 ${clock()} web-01 systemd[1]: Failed to start The nginx HTTP and reverse proxy server.`);
          out.push(E(`Job for nginx.service failed because the control process exited with error code.\nSee "systemctl status nginx.service" and "journalctl -xeu nginx.service" for details.`)); continue;
        }
        s.st = 'active';
        if (!S.procs.some(p => p.svc === n)) {
          const add = { nginx: [[5101, 'root', 'nginx: master process /usr/sbin/nginx'], [5102, 'nginx', 'nginx: worker process'], [5103, 'nginx', 'nginx: worker process']], app: [[3120, 'app', 'java -Xms2g -Xmx4g -jar /opt/app/app.jar --spring.profiles.active=prod']], mysqld: [[1450, 'mysql', '/usr/sbin/mysqld']], [S.d.apache]: [[2381, 'root', S.d.apBin], [2382, S.d.apUser, S.d.apBin]], sshd: [[812, 'root', 'sshd: /usr/sbin/sshd -D [listener]']], docker: [[990, 'root', '/usr/bin/dockerd -H fd://']], crond: [[1022, 'root', '/usr/sbin/crond -n']] }[n] || [];
          add.forEach(([pid, u, c]) => S.procs.push({ pid, u, cpu: n === 'app' ? 35 : 0.1, mem: n === 'app' ? 20 : 0.2, c, svc: n }));
        }
        (S.jl[n] = S.jl[n] || []).push(`Dec 12 ${clock()} web-01 systemd[1]: Started ${s.desc}.`);
      }
      if (!['start', 'stop', 'restart', 'reload', 'enable', 'disable'].includes(act)) out.push(E(`Unknown command verb ${act}.`));
    }
    return out.filter(Boolean).join('\n');
  };
  C.service = a => C.systemctl([a[1] || 'status', a[0]]);
  C.journalctl = a => {
    const all = a.join(' ');
    const um = all.match(/(?:-u|--unit[= ])\s*(\S+)/);
    let n = 10; const nm = all.match(/-n\s*(\d+)|--lines[= ](\d+)/); if (nm) n = +(nm[1] || nm[2]);
    let L;
    if (um) { const u = svcName(um[1]); L = (S.jl[u] || []).slice(); if (!L.length) L = ['-- No entries --']; }
    else L = [].concat(...Object.values(S.jl)).sort();
    if (/-p\s*err|--priority[= ]err/.test(all)) L = L.filter(l => /fail|error|emerg/i.test(l));
    if (!nm && !um && !/-e|-x/.test(all)) n = 30;
    L = L.slice(-n);
    let t = L.join('\n');
    if (/-f\b/.test(all)) t += '\n（模拟：正在跟踪新日志，按 Ctrl+C 退出）\n^C';
    return t;
  };
  C.dmesg = () => '[3541022.118374] XFS (dm-0): space usage is high on / (94%)\n[3542811.502119] ens192: Link is Up - 10Gbps/Full';

  /* 资源 */
  const ROOT_SIZE = 50 * 1024 ** 3, ROOT_USED = 46.9 * 1024 ** 3;
  C.df = a => {
    const h = a.some(x => /h/.test(x) && x[0] === '-');
    const used = Math.max(ROOT_USED - S.freed, 20 * 1024 ** 3);
    const rows = [['devtmpfs', 7.7 * 1024 ** 3, 0, '/dev'], ['tmpfs', 7.7 * 1024 ** 3, 1.2 * 1024 ** 2, '/run'], [S.d.fam === 'deb' ? '/dev/mapper/ubuntu--vg-root' : '/dev/mapper/vg-root', ROOT_SIZE, used, '/'], ['/dev/sda1', 1014 * 1024 ** 2, 312 * 1024 ** 2, '/boot'], ['/dev/sdb1', 200 * 1024 ** 3, 121 * 1024 ** 3, '/data']];
    const fmt = v => (h ? OT.human(v) : String(Math.round(v / 1024)));
    const want = a.filter(x => x[0] !== '-');
    if (want.length) {
      const pick = [];
      for (const w of want) {
        const ap = rp(w); if (!F(ap)) return E(`df: ${w}: No such file or directory`);
        const r = rows.filter(x => ap === x[3] || ap.startsWith(x[3] === '/' ? '/' : x[3] + '/')).sort((x, y) => y[3].length - x[3].length)[0];
        if (r && !pick.includes(r)) pick.push(r);
      }
      rows.length = 0; rows.push(...pick);
    }
    return [(h ? 'Filesystem                    Size  Used Avail Use% Mounted on' : 'Filesystem                 1K-blocks      Used Available Use% Mounted on')]
      .concat(rows.map(r => `${pad(r[0], 28)} ${lpad(fmt(r[1]), h ? 5 : 10)} ${lpad(fmt(r[2]), h ? 5 : 10)} ${lpad(fmt(r[1] - r[2]), h ? 5 : 10)} ${lpad(Math.round(r[2] / r[1] * 100) + '%', 4)} ${r[3]}`)).join('\n');
  };
  C.du = a => {
    let s = false, h = false, depth = null; const paths = [];
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (/^--max-depth=(\d+)$/.test(x)) depth = +x.split('=')[1];
      else if (x === '-d') depth = +a[++i];
      else if (x[0] === '-') { if (x.includes('s')) s = true; if (x.includes('h')) h = true; if (x.includes('c')) void 0; }
      else paths.push(x);
    }
    if (!paths.length) paths.push('.');
    const fmt = v => { v = Math.max(4096, Math.ceil(v / 4096) * 4096); return h ? OT.human(v) : String(Math.ceil(v / 1024)); };
    const out = [];
    for (const p of paths) {
      const ap = rp(p); if (!F(ap)) { out.push(E(`du: cannot access '${p}': No such file or directory`)); continue; }
      if (s || !F(ap).d) { out.push(`${fmt(dsize(ap))}\t${p}`); continue; }
      const dirs = Object.keys(S.fs).filter(k => S.fs[k].d && (k === ap || k.startsWith(ap === '/' ? '/' : ap + '/'))).filter(k => depth == null || (k === ap ? 0 : k.slice(ap.length).split('/').filter(Boolean).length) <= depth);
      dirs.sort((x, y) => y.length - x.length).forEach(k => out.push(`${fmt(dsize(k))}\t${p === '.' ? (k === ap ? '.' : './' + k.slice(ap.length + 1)) : (p.replace(/\/$/, '') + k.slice(ap.length)) || '/'}`));
    }
    return out.join('\n');
  };
  C.free = a => {
    const h = a.some(x => /h/.test(x));
    return h ? '               total        used        free      shared  buff/cache   available\nMem:            15Gi        10Gi       812Mi       180Mi       3.6Gi       4.0Gi\nSwap:          4.0Gi       485Mi       3.5Gi'
      : '               total        used        free      shared  buff/cache   available\nMem:        16108748    11475763      831897      184320     3801088     4119654\nSwap:        4194300      497459     3696841';
  };
  C.uptime = () => ` ${clock()} up 41 days,  3:12,  2 users,  load average: 3.86, 3.41, 2.97`;
  C.uname = a => (a.includes('-a') ? `Linux web-01 ${S.d.kernel} #1 SMP ${S.d.arch} GNU/Linux` : a.includes('-r') ? S.d.kernel : a.includes('-m') ? S.d.arch : 'Linux');
  C.hostname = a => (a.includes('-I') || a.includes('-i') ? '10.10.20.15 172.17.0.1' : 'web-01');
  C.hostnamectl = () => [' Static hostname: web-01', '       Icon name: computer-vm', '         Chassis: vm', 'Operating System: ' + (S.d.osr.match(/PRETTY_NAME="([^"]+)"/) || [])[1], '          Kernel: Linux ' + S.d.kernel, '    Architecture: ' + (S.d.arch === 'aarch64' ? 'arm64' : 'x86-64'), ' Hardware Vendor: ' + (S.d.arch === 'aarch64' ? 'Huawei' : 'VMware, Inc.')].join('\n');
  C.nproc = () => '4';
  C.lscpu = () => S.d.arch === 'aarch64'
    ? 'Architecture:           aarch64\nCPU(s):                 4\nVendor ID:              HiSilicon\nModel name:             Kunpeng-920\nThread(s) per core:     1\nNUMA node(s):           1'
    : 'Architecture:            x86_64\nCPU(s):                  4\nVendor ID:               GenuineIntel\nModel name:              Intel(R) Xeon(R) Gold 6248R CPU @ 3.00GHz\nThread(s) per core:      1\nHypervisor vendor:       VMware\nVirtualization type:     full';
  C.lsblk = () => ['NAME          MAJ:MIN RM  SIZE RO TYPE MOUNTPOINTS', 'sda             8:0    0   60G  0 disk ', '├─sda1          8:1    0    1G  0 part /boot', '└─sda2          8:2    0   59G  0 part ', '  ├─vg-root   253:0    0   50G  0 lvm  /', '  └─vg-swap   253:1    0    4G  0 lvm  [SWAP]', 'sdb             8:16   0  200G  0 disk ', '└─sdb1          8:17   0  200G  0 part /data', 'sdc             8:32   0  100G  0 disk '].join('\n');
  C.mount = a => a.length ? (isRoot() ? '' : E('mount: only root can do that')) : '/dev/mapper/vg-root on / type xfs (rw,relatime)\n/dev/sda1 on /boot type xfs (rw,relatime)\n/dev/sdb1 on /data type xfs (rw,relatime)\ntmpfs on /run type tmpfs (rw,nosuid,nodev)';
  C.date = (a = []) => {
    const d = new Date(), f = (a.find(x => x[0] === '+') || '').slice(1);
    if (!f) return d.toString().replace(/ GMT.*/, '') + ' CST';
    const p = n => String(n).padStart(2, '0'), Y = d.getFullYear();
    const M = { F: `${Y}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, T: `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`, Y, y: String(Y).slice(2), m: p(d.getMonth() + 1), d: p(d.getDate()), H: p(d.getHours()), M: p(d.getMinutes()), S: p(d.getSeconds()), s: Math.floor(d / 1000), '%': '%' };
    return f.replace(/%([FTYymdHMSs%])/g, (m, c) => M[c]);
  };
  C.env = C.printenv = () => Object.entries(S.env).map(([k, v]) => `${k}=${v}`).join('\n');
  C.export = a => { a.forEach(x => { const m = x.match(/^(\w+)=(.*)$/); if (m) S.env[m[1]] = m[2]; }); return ''; };
  C.history = () => S.hist.map((h, i) => `${lpad(i + 1, 5)}  ${h}`).join('\n');
  C.alias = a => a && a.length ? '' :  "alias ll='ls -l'\nalias grep='grep --color=auto'";
  C.sleep = () => '';
  C.true = () => '';
  C.false = () => { S.err = true; return ''; };
  C.crontab = a => {
    if (a.includes('-l')) return S.user === 'root' && !S.sudo ? E('no crontab for root') : S.cron.join('\n');
    if (a.includes('-e')) return '（模拟环境不支持交互编辑。真实环境 crontab -e 会打开编辑器，格式：分 时 日 月 周 命令）';
    return E('crontab: usage error: file name or (-e|-l|-r) must be specified');
  };
  C.nginx = a => (a.includes('-t') ? `nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful` : a.includes('-v') || a.includes('-V') ? `nginx version: nginx/${S.d.ngv}` : E('nginx: 请用 systemctl 管理 nginx 服务'));
  C.java = a => (a.includes('-version') ? 'openjdk version "17.0.9" 2023-10-17 LTS\nOpenJDK Runtime Environment (Red_Hat-17.0.9.0.9-2) (build 17.0.9+9-LTS)' : E('java: 模拟环境仅支持 java -version'));
  C.python3 = C.python = a => (a.includes('--version') || a.includes('-V') ? 'Python 3.9.18' : '（模拟环境不支持交互式 Python）');
  C.vi = C.vim = C.nano = C.vim = (a, inp, name) => {
    const f = a.filter(x => x[0] !== '-' && x[0] !== '+')[0];
    if (!f) return E(`${name}: 请指定要编辑的文件，例如 ${name} ~/check.sh`);
    const ap = rp(f), e = F(ap);
    if (e && e.d) return E(`${name}: ${f} is a directory`);
    if (!F(par(ap))) return E(`${name}: ${f}: 所在目录不存在`);
    if (e && !canRead(ap)) return E(`${name}: ${f}: Permission denied`) + '\n' + NOTE('用 sudo ' + name + ' ' + f + ' 以 root 身份编辑');
    return `\x1bEDIT:${isRoot() ? 1 : 0}:${name}:${ap}`;
  };

  /* 网络 */
  C.ip = a => {
    const sub = (a[0] || '').toLowerCase();
    if (/^(a|ad|addr|address)$/.test(sub) || sub === '-br' && /a/.test(a[1] || '')) {
      if (a.includes('-br') || sub === '-br') return 'lo               UNKNOWN        127.0.0.1/8\nens192           UP             10.10.20.15/24\ndocker0          UP             172.17.0.1/16';
      return ['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000', '    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00', '    inet 127.0.0.1/8 scope host lo', '2: ens192: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc mq state UP group default qlen 1000', '    link/ether 00:50:56:8a:3c:21 brd ff:ff:ff:ff:ff:ff', '    inet 10.10.20.15/24 brd 10.10.20.255 scope global noprefixroute ens192', '       valid_lft forever preferred_lft forever', '3: docker0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP group default', '    link/ether 02:42:5e:1a:7b:09 brd ff:ff:ff:ff:ff:ff', '    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0'].join('\n');
    }
    if (/^(r|ro|route)$/.test(sub)) return 'default via 10.10.20.1 dev ens192 proto static metric 100\n10.10.20.0/24 dev ens192 proto kernel scope link src 10.10.20.15 metric 100\n172.17.0.0/16 dev docker0 proto kernel scope link src 172.17.0.1';
    if (/^(l|link)$/.test(sub)) return '1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN\n2: ens192: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP\n    link/ether 00:50:56:8a:3c:21 brd ff:ff:ff:ff:ff:ff\n3: docker0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP';
    if (/^(n|neigh)$/.test(sub)) return '10.10.20.1 dev ens192 lladdr 5c:83:8f:21:0a:41 REACHABLE\n10.10.20.88 dev ens192 lladdr 00:50:56:8a:20:58 STALE';
    return E('Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }\n       OBJECT := { link | address | route | neigh | ... }') + '\n' + NOTE('常用：ip a 看地址，ip route 看路由');
  };
  C.ifconfig = () => notInstalled('ifconfig', 'net-tools', 'ip a');
  C.netstat = C.route = C.arp = (a, i, name) => notInstalled(name, 'net-tools', name === 'netstat' ? 'ss -tlnp' : name === 'route' ? 'ip route' : 'ip neigh');
  function notInstalled(cmd, pkg, alt) {
    if (S.pkgs[pkg]) return null;
    return E(`bash: ${cmd}: command not found`) + '\n' + NOTE(`新版系统默认不装 ${pkg}，推荐用 ${alt}；或执行 sudo ${S.d.pm} install -y ${pkg} 安装`);
  }
  function ssOut(a, style) {
    const all = a.join(' ');
    const showP = /p/.test(all.replace(/--?\w*[^p\s]*\b/g, m => m)) && /-\w*p/.test(all);
    const L = listen();
    if (style === 'netstat') {
      return ['Active Internet connections (only servers)', 'Proto Recv-Q Send-Q Local Address           Foreign Address         State       PID/Program name']
        .concat(L.map(l => `tcp        0      0 ${pad((l.a || '0.0.0.0') + ':' + l.port, 23)} 0.0.0.0:*               LISTEN      ${showP ? (isRoot() || l.p === 'java' && false ? l.pid + '/' + l.p : (isRoot() ? l.pid + '/' + l.p : '-')) : ''}`)).join('\n');
    }
    const head = 'State   Recv-Q  Send-Q   Local Address:Port    Peer Address:Port  Process';
    const rows = L.map(l => `LISTEN  0       ${pad(l.port === 80 ? 511 : 128, 8)} ${lpad((l.a || '0.0.0.0') + ':' + l.port, 18)}         0.0.0.0:*      ${showP && isRoot() ? `users:(("${l.p}",pid=${l.pid},fd=${l.port === 80 ? 6 : 3}))` : ''}`);
    let t = [head].concat(rows).join('\n');
    if (showP && !isRoot()) t += '\n' + NOTE('普通用户看不到其他用户进程的名称，加 sudo 才会显示 Process 列');
    return t;
  }
  C.ss = a => {
    const all = a.join(' ');
    if (/-\w*s\b/.test(all) && !/-\w*[tl]/.test(all)) return 'Total: 412\nTCP:   86 (estab 41, closed 12, orphaned 0, timewait 9)';
    if (!/l/.test(all.replace(/[^-\w]/g, ''))) return 'Netid State  Recv-Q Send-Q   Local Address:Port    Peer Address:Port\ntcp   ESTAB  0      0         10.10.20.15:22       10.10.20.88:52011\ntcp   ESTAB  0      0         10.10.20.15:41022    10.10.30.20:3306\ntcp   ESTAB  0      0           127.0.0.1:8080       127.0.0.1:50122';
    return ssOut(a, 'ss');
  };
  const _netstat = C.netstat;
  C.netstat = (a) => { const n = notInstalled('netstat', 'net-tools', 'ss -tlnp'); return n !== null ? n : ssOut(a, 'netstat'); };
  C.ifconfig = () => { const n = notInstalled('ifconfig', 'net-tools', 'ip a'); return n !== null ? n : 'ens192: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500\n        inet 10.10.20.15  netmask 255.255.255.0  broadcast 10.10.20.255\n        ether 00:50:56:8a:3c:21  txqueuelen 1000  (Ethernet)\n\nlo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0'; };
  C.route = () => { const n = notInstalled('route', 'net-tools', 'ip route'); return n !== null ? n : 'Kernel IP routing table\nDestination     Gateway         Genmask         Flags Metric Ref    Use Iface\n0.0.0.0         10.10.20.1      0.0.0.0         UG    100    0        0 ens192\n10.10.20.0      0.0.0.0         255.255.255.0   U     100    0        0 ens192'; };
  void _netstat;
  C.lsof = a => {
    const all = a.join(' ');
    const m = all.match(/-i\s*(?:tcp)?:?(\d+)/i);
    if (m) {
      const l = listen().find(x => x.port === +m[1]);
      if (!l) { S.err = true; return ''; }
      if (!isRoot()) { S.err = true; return NOTE('lsof 查看其他用户的进程需要 sudo，没有输出不代表端口空闲'); }
      return `COMMAND    PID   USER   FD   TYPE DEVICE SIZE/OFF NODE NAME\n${pad(l.p, 10)} ${lpad(l.pid, 5)} ${pad(l.p === 'java' ? 'app' : l.p === 'mysqld' ? 'mysql' : 'root', 6)}    4u  IPv4  41022      0t0  TCP *:${l.port === 80 ? 'http' : l.port} (LISTEN)`;
    }
    if (/\+L1|deleted/.test(all)) return 'COMMAND  PID USER   FD   TYPE DEVICE   SIZE/OFF NLINK NODE NAME\n（模拟：当前没有“已删除但仍被占用”的文件）';
    return E('lsof: 模拟环境支持 lsof -i :端口');
  };
  C.ping = a => {
    let n = null; let host = null;
    for (let i = 0; i < a.length; i++) { if (a[i] === '-c') n = +a[++i]; else if (/^-c\d+$/.test(a[i])) n = +a[i].slice(2); else if (a[i][0] === '-') { if (/^-[iWws]$/.test(a[i])) i++; } else host = a[i]; }
    if (!host) return E('ping: usage error: Destination address required');
    const ip = resolve(host);
    if (!ip) return E(`ping: ${host}: Name or service not known`);
    const cnt = n || 4; const ok = pingable(ip);
    const L = [`PING ${host} (${ip}) 56(84) bytes of data.`];
    if (ok) {
      const base0 = rtt(ip), ttl = OT.WAN[ip] ? 52 : ip === '10.10.20.1' ? 255 : 64;
      for (let i = 1; i <= cnt; i++) L.push(`64 bytes from ${ip}: icmp_seq=${i} ttl=${ttl} time=${(base0 * (1 + ((i * 7) % 5) / 20)).toFixed(base0 < 1 ? 3 : 1)} ms`);
      L.push('', `--- ${host} ping statistics ---`, `${cnt} packets transmitted, ${cnt} received, 0% packet loss, time ${cnt * 1001 - 1000}ms`, `rtt min/avg/max/mdev = ${base0.toFixed(3)}/${(base0 * 1.08).toFixed(3)}/${(base0 * 1.2).toFixed(3)}/${(base0 * 0.05).toFixed(3)} ms`);
    } else {
      if (ip.startsWith('10.10.20.') && !OT.LAN[ip]) for (let i = 1; i <= cnt; i++) L.push(`From 10.10.20.15 icmp_seq=${i} Destination Host Unreachable`);
      L.push('', `--- ${host} ping statistics ---`, `${cnt} packets transmitted, 0 received, 100% packet loss, time ${cnt * 1001 - 1000}ms`);
      S.err = true;
    }
    if (!n) L.push(NOTE('真实 Linux 的 ping 会一直执行，按 Ctrl+C 停止；用 -c 4 指定次数'));
    return L.join('\n');
  };
  C.traceroute = C.tracepath = C.mtr = a => {
    const host = a.filter(x => x[0] !== '-').pop(); if (!host) return E('Usage: traceroute host');
    const ip = resolve(host); if (!ip) return E(`${host}: Name or service not known\nCannot handle "host" cmdline arg \`${host}' on position 1 (argc 1)`);
    const L = [`traceroute to ${host} (${ip}), 30 hops max, 60 byte packets`];
    const hop = (i, h, t) => L.push(`${lpad(i, 2)}  ${h}  ${t.toFixed(3)} ms  ${(t * 1.1).toFixed(3)} ms  ${(t * 1.05).toFixed(3)} ms`);
    if (ip === '127.0.0.1' || ip === '10.10.20.15') hop(1, `localhost (${ip})`, 0.03);
    else if (ip.startsWith('10.10.20.')) hop(1, `${ip} (${ip})`, 0.4);
    else if (ip.startsWith('10.10.') && !ip.startsWith('10.10.40.')) { hop(1, 'gateway (10.10.20.1)', 0.5); hop(2, `${ip} (${ip})`, 0.8); }
    else if (ip.startsWith('10.10.40.')) { hop(1, 'gateway (10.10.20.1)', 0.5); hop(2, 'fw-core (10.10.0.2)', 1.1); for (let i = 3; i <= 6; i++) L.push(`${lpad(i, 2)}  * * *`); L.push('（模拟：后续均为 * * *，已截断。说明数据包在 fw-core 之后被丢弃，通常是防火墙策略或路由问题）'); }
    else { hop(1, 'gateway (10.10.20.1)', 0.5); hop(2, 'fw-core (10.10.0.2)', 1.1); hop(3, '100.64.12.1 (100.64.12.1)', 3.2); L.push(' 4  * * *'); hop(5, '202.97.33.18 (202.97.33.18)', 9.8); hop(6, `${ip} (${ip})`, rtt(ip)); }
    return L.join('\n');
  };
  function digOut(name, short, server) {
    const ip = resolve(name, false);
    const srv = server || '10.10.10.53';
    if (short) return ip || '';
    const L = [`; <<>> DiG 9.16.23 <<>> ${name}`, ';; global options: +cmd', ';; Got answer:', `;; ->>HEADER<<- opcode: QUERY, status: ${ip ? 'NOERROR' : 'NXDOMAIN'}, id: 41203`, `;; flags: qr rd ra; QUERY: 1, ANSWER: ${ip ? 1 : 0}, AUTHORITY: 0, ADDITIONAL: 1`, '', ';; QUESTION SECTION:', `;${name}.\t\t\tIN\tA`];
    if (ip) L.push('', ';; ANSWER SECTION:', `${name}.\t\t300\tIN\tA\t${ip}`);
    L.push('', ';; Query time: 1 msec', `;; SERVER: ${srv}#53(${srv})`, `;; WHEN: ${C.date()}`);
    if (!ip) S.err = true;
    return L.join('\n');
  }
  C.dig = a => { const srv = (a.find(x => x[0] === '@') || '').slice(1); const n = a.filter(x => x[0] !== '@' && x[0] !== '+' && x[0] !== '-' && !/^(A|AAAA|MX|CNAME|NS|TXT)$/i.test(x))[0]; if (!n) return E('dig: 请指定域名，例如 dig crm.corp.local'); return digOut(n, a.includes('+short'), srv); };
  C.nslookup = a => {
    const n = a.find(x => x[0] !== '-'); if (!n) return E('（模拟环境不支持交互模式，请用 nslookup 域名）');
    const ip = resolve(n, false);
    const head = 'Server:\t\t10.10.10.53\nAddress:\t10.10.10.53#53\n';
    if (!ip) { S.err = true; return head + `\n** server can't find ${n}: NXDOMAIN`; }
    return head + `\nName:\t${n}\nAddress: ${ip}`;
  };
  C.host = a => { const n = a.find(x => x[0] !== '-'); const ip = n && resolve(n, false); if (!ip) { S.err = true; return `Host ${n} not found: 3(NXDOMAIN)`; } return `${n} has address ${ip}`; };
  C.getent = a => { if (a[0] === 'hosts' && a[1]) { const ip = resolve(a[1]); if (!ip) { S.err = true; return ''; } return `${ip}       ${a[1]}`; } if (a[0] === 'passwd') return S.fs['/etc/passwd'].c.trim(); return E('Usage: getent database [key ...]'); };
  function tcpTry(host, port, tool) {
    const ip = resolve(host);
    if (!ip) return { st: 'dns', ip };
    return { st: portState(ip, +port, 'local'), ip };
  }
  C.nc = C.ncat = a => {
    const pos = a.filter(x => x[0] !== '-');
    if (pos.length < 2) return E('Ncat: You must specify a host and port. QUITTING.');
    const r = tcpTry(pos[0], pos[1]);
    if (r.st === 'dns') return E(`Ncat: Could not resolve hostname "${pos[0]}": Name or service not known. QUITTING.`);
    if (S.d.fam === 'deb') {
      if (r.st === 'open') return `Connection to ${pos[0]} ${pos[1]} port [tcp/*] succeeded!`;
      S.err = true;
      return r.st === 'refused' ? `nc: connect to ${pos[0]} port ${pos[1]} (tcp) failed: Connection refused` : `nc: connect to ${pos[0]} port ${pos[1]} (tcp) timed out: Operation now in progress`;
    }
    const head = 'Ncat: Version 7.92 ( https://nmap.org/ncat )';
    if (r.st === 'open') return `${head}\nNcat: Connected to ${r.ip}:${pos[1]}.\nNcat: 0 bytes sent, 0 bytes received in 0.02 seconds.`;
    S.err = true;
    return r.st === 'refused' ? `${head}\nNcat: Connection refused.` : `${head}\nNcat: TIMEOUT.`;
  };
  C.telnet = a => {
    if (!S.pkgs.telnet) return E('bash: telnet: command not found') + '\n' + NOTE(`可先 sudo ${S.d.pm} install -y telnet 安装，或直接用 nc -zv 主机 端口 测试端口`);
    if (a.length < 2) return E('usage: telnet host port');
    const r = tcpTry(a[0], a[1]);
    if (r.st === 'dns') return E(`telnet: ${a[0]}: Name or service not known\n${a[0]}: Unknown host`);
    if (r.st === 'open') return `Trying ${r.ip}...\nConnected to ${a[0]}.\nEscape character is '^]'.\n（模拟：端口已连通，已自动断开。真实环境按 Ctrl+] 再输入 quit 退出）\nConnection closed by foreign host.`;
    S.err = true;
    return r.st === 'refused' ? `Trying ${r.ip}...\ntelnet: connect to address ${r.ip}: Connection refused` : `Trying ${r.ip}...\ntelnet: connect to address ${r.ip}: Connection timed out`;
  };
  C.curl = a => {
    const f = {}; let url = null, wfmt = null;
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (/^-(o|X|H|d|m|u|A|e|-connect-timeout|-max-time|-data|-header|-request|-output)$/.test(x)) { if (x === '-o' || x === '--output') f.o = a[i + 1]; i++; continue; }
      if (x === '-w' || x === '--write-out') { wfmt = a[++i]; continue; }
      if (x[0] === '-') { if (x.startsWith('--')) { f[x.slice(2)] = 1; continue; } for (const c of x.slice(1)) f[c] = 1; continue; }
      url = x;
    }
    if (!url) return E("curl: try 'curl --help' or 'curl --manual' for more information");
    if (/^(https?:\/\/)?(ifconfig\.me|ip\.sb|cip\.cc|ipinfo\.io\/ip|icanhazip\.com|myip\.ipip\.net)\/?$/.test(url)) return /cip\.cc|ipip/.test(url) ? `IP\t: ${OT.PUBIP}\n地址\t: （模拟）本地运营商出口` : OT.PUBIP;
    const m = url.match(/^(?:(https?):\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/);
    if (!m) return E(`curl: (3) URL using bad/illegal format or missing URL`);
    const scheme = m[1] || 'http', host = m[2], port = +(m[3] || (scheme === 'https' ? 443 : 80)), path = m[4] || '/';
    const ip = resolve(host);
    const V = [];
    if (!ip) return E(`curl: (6) Could not resolve host: ${host}`);
    if (f.v) V.push(`*   Trying ${ip}:${port}...`);
    const st = portState(ip, port, 'local');
    if (st === 'refused') return (f.v ? V.join('\n') + '\n' : '') + E(`curl: (7) Failed to connect to ${host} port ${port} after 0 ms: Couldn't connect to server`);
    if (st !== 'open') return (f.v ? V.join('\n') + '\n' : '') + E(`curl: (28) Failed to connect to ${host} port ${port} after 10002 ms: Timeout was reached`);
    let code = 200, server = 'nginx/' + S.d.ngv, ctype = 'text/html', body = '<!DOCTYPE html><html><head><title>CRM Portal</title></head><body>...</body></html>';
    const self = ip === '127.0.0.1' || ip === '10.10.20.15';
    if (self && port === 80) {
      if (apRun()) { code = 403; server = 'Apache/2.4.57 (' + (S.d.fam === 'deb' ? 'Ubuntu' : 'Rocky Linux') + ')'; body = '<html><head><title>Test Page for the HTTP Server</title></head><body><h1>It works!</h1>（这是 Apache 的默认测试页，不是你的业务系统）</body></html>'; }
      else if (path.startsWith('/api/orders/export')) { code = 504; body = '<html><head><title>504 Gateway Time-out</title></head></html>'; }
    } else if (self && port === 8080) {
      server = null; ctype = 'application/json';
      if (/^\/(health|actuator\/health)/.test(path)) body = '{"status":"UP","components":{"db":{"status":"UP"},"redis":{"status":"UP"}}}';
      else if (path === '/') { code = 404; body = '{"timestamp":"2026-12-12T09:20:01.112+08:00","status":404,"error":"Not Found","path":"/"}'; }
      else body = '{"code":0,"data":[]}';
    } else if (self && port === 8081) { server = 'nginx/1.25.3'; }
    else if (self && (port === 6379 || port === 3306)) return E('curl: (52) Empty reply from server') + '\n' + NOTE(`${port} 不是 HTTP 服务，测端口连通性请用 nc -zv 或 telnet`);
    else if (self && port === 9200) { server = null; ctype = 'application/json'; body = '{"name":"es01","cluster_name":"docker-cluster","version":{"number":"8.11.3"},"tagline":"You Know, for Search"}'; }
    else if (port === 3389 || port === 1433 || port === 22 || port === 53) return E('curl: (52) Empty reply from server');
    else if (/baidu/.test(host)) { server = 'BWS/1.1'; }
    const reason = { 200: 'OK', 403: 'Forbidden', 404: 'Not Found', 504: 'Gateway Time-out' }[code];
    const hdr = [`HTTP/1.1 ${code} ${reason}`].concat(server ? [`Server: ${server}`] : []).concat([`Date: ${new Date().toUTCString()}`, `Content-Type: ${ctype}`, `Content-Length: ${body.length}`, 'Connection: keep-alive']);
    if (f.v) V.push(`* Connected to ${host} (${ip}) port ${port}`, `> ${f.I || f.head ? 'HEAD' : 'GET'} ${path} HTTP/1.1`, `> Host: ${host}${m[3] ? ':' + port : ''}`, '> User-Agent: curl/7.76.1', '> Accept: */*', '>', ...hdr.map(h => '< ' + h), '<');
    let out = '';
    if (f.I || f.head) out = hdr.join('\n');
    else { out = (f.i ? hdr.join('\n') + '\n\n' : '') + (f.o ? '' : body); }
    if (f.o && !f.I) { writeFile(f.o, body); }
    if (wfmt) out += wfmt.replace(/%\{http_code\}/g, code).replace(/%\{time_total\}/g, path.includes('export') ? '60.003' : '0.087').replace(/%\{time_connect\}/g, '0.001').replace(/\\n/g, '\n');
    if (f.v) out = V.join('\n') + (out ? '\n' + out : '');
    if (code >= 400 && f.f) { S.err = true; return E(`curl: (22) The requested URL returned error: ${code}`); }
    return out;
  };
  C.wget = a => { const url = a.filter(x => x[0] !== '-').pop(); if (!url) return E('wget: missing URL'); const r = C.curl(['-I', url]); if (S.err) return r.replace(/^curl/, 'wget'); return `--${new Date().toISOString().slice(0, 19).replace('T', ' ')}--  ${url}\n${r.split('\n')[0]}\n（模拟：文件已下载到当前目录）`; };
  C.ssh = a => {
    const t = a.filter(x => x[0] !== '-').pop();
    if (!t) return E('usage: ssh [-p port] [user@]hostname');
    const [u, h] = t.includes('@') ? t.split('@') : [S.user, t];
    const ip = resolve(h);
    if (!ip) return E(`ssh: Could not resolve hostname ${h}: Name or service not known`);
    if (ip === '10.10.20.1') { S.stack.push('bash'); S.mode = 'net'; S.net.lvl = 'exec'; return `（模拟：已用账号 ${u} 登录核心交换机）\n\n******************************************\n*  SW-Core  Authorized access only       *\n******************************************\n` + NOTE('这是思科 IOS 风格命令行，也支持华为 display 写法；输入 exit 返回 Linux'); }
    const st = portState(ip, 22, 'local');
    if (st === 'timeout') return E(`ssh: connect to host ${h} port 22: Connection timed out`);
    if (st === 'refused') return E(`ssh: connect to host ${h} port 22: Connection refused`);
    return E(`${u}@${h}: Permission denied (publickey,gssapi-keyex,gssapi-with-mic).`) + '\n' + NOTE('模拟环境只开放了交换机 10.10.20.1 的 SSH 登录');
  };
  C.scp = C.rsync = () => '（模拟：传输完成）\n' + NOTE('scp 本地文件 用户@主机:/目标路径；rsync -avz 适合大量文件和断点续传');

  /* 防火墙 */
  C['firewall-cmd'] = a => {
    if (S.d.fw !== 'firewalld') return E('bash: firewall-cmd: command not found') + '\n' + NOTE('Ubuntu 默认用 ufw，例如 sudo ufw status、sudo ufw allow 80/tcp');
    const all = a.join(' ');
    if (all.includes('--state')) return S.svc.firewalld.st === 'active' ? 'running' : 'not running';
    if (!isRoot()) return E('Authorization failed.\n    Make sure polkit agent is running or run the application as superuser.') + '\n' + NOTE('用 sudo firewall-cmd ...');
    const perm = all.includes('--permanent');
    const tgt = perm ? S.fw.perm : S.fw.rt;
    if (all.includes('--reload')) { S.fw.rt = S.fw.perm.slice(); return 'success'; }
    let changed = false;
    for (const x of a) {
      let m;
      if ((m = x.match(/^--add-(service|port)=(.+)$/))) { if (!tgt.includes(m[2])) tgt.push(m[2]); changed = true; }
      if ((m = x.match(/^--remove-(service|port)=(.+)$/))) { const i = tgt.indexOf(m[2]); if (i >= 0) tgt.splice(i, 1); changed = true; }
    }
    if (changed) return 'success' + (perm ? '\n' + NOTE('--permanent 写入永久配置，执行 sudo firewall-cmd --reload 后才生效') : '\n' + NOTE('不加 --permanent 只是临时生效，重启后丢失'));
    const svcs = S.fw.rt.filter(x => !x.includes('/')), ports = S.fw.rt.filter(x => x.includes('/'));
    if (all.includes('--list-ports')) return ports.join(' ');
    if (all.includes('--list-services')) return svcs.join(' ');
    if (all.includes('--list-all') || all.includes('--list')) return ['public (active)', '  target: default', '  icmp-block-inversion: no', '  interfaces: ens192', '  sources: ', `  services: ${svcs.join(' ')}`, `  ports: ${ports.join(' ')}`, '  protocols: ', '  forward: yes', '  masquerade: no', '  rich rules: '].join('\n');
    if (all.includes('--get-active-zones')) return 'public\n  interfaces: ens192';
    return E('usage: see firewall-cmd man page');
  };
  C.ufw = a => {
    if (S.d.fw !== 'ufw') return E('bash: ufw: command not found') + '\n' + NOTE('红帽系/麒麟默认用 firewalld，例如 sudo firewall-cmd --list-all');
    if (!isRoot()) return E('ERROR: You need to be root to run this script') + '\n' + NOTE('用 sudo ufw ...');
    const sub = a[0];
    if (sub === 'status') return ['Status: active', '', 'To                         Action      From', '--                         ------      ----'].concat(S.fw.rt.map(r => `${pad(r, 26)} ALLOW       Anywhere`)).join('\n');
    if (sub === 'allow' || sub === 'deny') {
      let r = a[1]; if (!r) return E('ERROR: Invalid syntax');
      r = { http: '80/tcp', https: '443/tcp', ssh: '22/tcp', 'Nginx Full': '80,443/tcp' }[r] || (/^\d+$/.test(r) ? r + '/tcp' : r);
      if (sub === 'allow' && !S.fw.rt.includes(r)) { S.fw.rt.push(r); S.fw.perm.push(r); }
      if (sub === 'deny') S.fw.rt = S.fw.rt.filter(x => x !== r);
      return 'Rule added\nRule added (v6)';
    }
    if (sub === 'enable') return 'Firewall is active and enabled on system startup';
    if (sub === 'reload') return 'Firewall reloaded';
    return E('ERROR: Invalid syntax');
  };
  C.iptables = a => isRoot() ? 'Chain INPUT (policy ACCEPT)\ntarget     prot opt source               destination\n（模拟：本机规则由 ' + S.d.fw + ' 管理，建议用 ' + (S.d.fw === 'ufw' ? 'ufw status' : 'firewall-cmd --list-all') + ' 查看）' : E('iptables v1.8.7 (nf_tables): Permission denied (you must be root)');
  C.getenforce = () => (S.d.fam === 'rpm' ? 'Enforcing' : E('bash: getenforce: command not found') + '\n' + NOTE('Ubuntu 默认不使用 SELinux，而是 AppArmor'));
  C.sestatus = () => (S.d.fam === 'rpm' ? 'SELinux status:                 enabled\nCurrent mode:                   enforcing\nLoaded policy name:             targeted' : E('bash: sestatus: command not found'));

  /* 软件包 */
  const REPO = { telnet: '0.17-85', 'net-tools': '2.0-0.62', htop: '3.2.1', wget: '1.21.1', tcpdump: '4.99.0', 'vim-enhanced': '8.2.2637', vim: '8.2', unzip: '6.0', 'nmap-ncat': '7.92', nc: '7.92', iotop: '0.6', sysstat: '12.5.4', 'bash-completion': '2.11', lrzsz: '0.12.20', chrony: '4.3', git: '2.39.3', 'mysql-client': '8.0.35', 'bind-utils': '9.16.23', dnsutils: '9.18.18', 'netcat-openbsd': '1.218', traceroute: '2.1.0', nginx: S && S.d ? S.d.ngv : '1.20.1', 'python3-pip': '21.2.3', 'docker-ce': '24.0.7', redis: '6.2.7', 'openjdk-17-jdk': '17.0.9', 'java-17-openjdk': '17.0.9' };
  function pkgInstall(pm, names, yes) {
    if (!isRoot()) return E(pm === 'apt' ? 'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock, are you root?' : 'Error: This command has to be run with superuser privileges (under the root user on most systems).') + '\n' + NOTE(`安装软件需要 sudo ${pm} install ...`);
    if (!names.length) return E(pm === 'apt' ? 'E: 未指定软件包' : 'Error: Need to pass a list of pkgs to install');
    const out = [];
    for (const n0 of names) {
      const n = n0 === 'nc' ? (S.d.fam === 'deb' ? 'netcat-openbsd' : 'nmap-ncat') : n0;
      const wrong = (S.d.fam === 'deb' && /-enhanced$|^bind-utils$|openjdk$/.test(n)) || (S.d.fam === 'rpm' && /^dnsutils$|-jdk$/.test(n));
      if (!REPO[n] || wrong) { out.push(E(pm === 'apt' ? `E: Unable to locate package ${n}` : `Error: Unable to find a match: ${n}`) + (wrong ? '\n' + NOTE('红帽系和 Debian 系的包名有时不同，例如 bind-utils ↔ dnsutils、vim-enhanced ↔ vim') : '')); continue; }
      if (S.pkgs[n]) { out.push(pm === 'apt' ? `${n} is already the newest version (${S.pkgs[n]}).\n0 upgraded, 0 newly installed, 0 to remove and 12 not upgraded.` : `Package ${n}-${S.pkgs[n]}.${S.d.arch} is already installed.\nDependencies resolved.\nNothing to do.\nComplete!`); continue; }
      S.pkgs[n] = REPO[n];
      if (pm === 'apt') out.push(`Reading package lists... Done\nBuilding dependency tree... Done\nThe following NEW packages will be installed:\n  ${n}\n0 upgraded, 1 newly installed, 0 to remove and 12 not upgraded.\nGet:1 http://mirrors.aliyun.com/ubuntu jammy/main amd64 ${n} ${REPO[n]} [88.4 kB]\nSetting up ${n} (${REPO[n]}) ...`);
      else out.push(`Last metadata expiration check: 0:41:12 ago.\nDependencies resolved.\n================================================================\n Package        Arch       Version          Repository     Size\n================================================================\nInstalling:\n ${pad(n, 14)} ${pad(S.d.arch, 10)} ${pad(REPO[n], 16)} appstream      64 k\n\nTransaction Summary\n================================================================\nInstall  1 Package\n${yes ? '' : 'Is this ok [y/N]: y   （模拟：自动确认，真实环境可加 -y 跳过询问）\n'}Downloading Packages...\nRunning transaction\n  Installing       : ${n}-${REPO[n]}.${S.d.arch}\n\nInstalled:\n  ${n}-${REPO[n]}.${S.d.arch}\n\nComplete!`);
    }
    return out.join('\n');
  }
  function rpmFam(pm, a) {
    if (S.d.fam !== 'rpm') return E(`bash: ${pm}: command not found`) + '\n' + NOTE('这台是 Ubuntu（Debian 系），用 apt / dpkg。可在页面右上角切换到红帽系或麒麟');
    const sub = a.filter(x => x[0] !== '-')[0]; const rest = a.filter(x => x[0] !== '-').slice(1);
    if (sub === 'install' || sub === 'localinstall') return pkgInstall(pm, rest, a.includes('-y'));
    if (sub === 'remove' || sub === 'erase') { if (!isRoot()) return E('Error: This command has to be run with superuser privileges'); rest.forEach(n => delete S.pkgs[n]); return 'Removed:\n  ' + rest.join('\n  ') + '\n\nComplete!'; }
    if (sub === 'list') {
      const inst = Object.entries(S.pkgs).filter(([n]) => !rest.length || rest.some(r => n.includes(r.replace('*', ''))));
      if (a.includes('installed') || rest[0] === 'installed') { const q = rest.filter(x => x !== 'installed'); return 'Installed Packages\n' + Object.entries(S.pkgs).filter(([n]) => !q.length || q.some(r => n.includes(r))).map(([n, v]) => `${pad(n + '.' + S.d.arch, 32)} ${pad(v, 18)} @appstream`).join('\n'); }
      return 'Installed Packages\n' + inst.map(([n, v]) => `${pad(n + '.' + S.d.arch, 32)} ${pad(v, 18)} @appstream`).join('\n');
    }
    if (sub === 'search') return Object.keys(REPO).filter(n => n.includes(rest[0] || '')).map(n => `${n}.${S.d.arch} : ${n} package`).join('\n') || 'No matches found.';
    if (sub === 'info') { const n = rest[0]; return REPO[n] || S.pkgs[n] ? `Name         : ${n}\nVersion      : ${S.pkgs[n] || REPO[n]}\nArchitecture : ${S.d.arch}\nRepository   : ${S.pkgs[n] ? '@System' : 'appstream'}` : E(`Error: No matching Packages to list`); }
    if (sub === 'repolist') return S.d.id === 'kylin' ? 'repo id            repo name\nks10-adv-os        Kylin Linux Advanced Server 10 - Os\nks10-adv-updates   Kylin Linux Advanced Server 10 - Updates' : 'repo id        repo name\nappstream      Rocky Linux 9 - AppStream\nbaseos         Rocky Linux 9 - BaseOS\nextras         Rocky Linux 9 - Extras';
    if (sub === 'update' || sub === 'upgrade') return isRoot() ? 'Dependencies resolved.\n（模拟：生产环境升级前请先评估和备份）\nComplete!' : E('Error: This command has to be run with superuser privileges');
    if (sub === 'makecache' || sub === 'clean') return 'Metadata cache created.';
    return E(`No such command: ${sub}. Please use /usr/bin/${pm} --help`);
  }
  C.dnf = a => rpmFam('dnf', a);
  C.yum = a => rpmFam('yum', a);
  C.rpm = a => {
    if (S.d.fam !== 'rpm') return E('bash: rpm: command not found') + '\n' + NOTE('Debian 系查询已安装软件用 dpkg -l | grep 名称');
    const all = a.join(' ');
    if (/-qa/.test(all)) return Object.entries(S.pkgs).map(([n, v]) => `${n}-${v}-1.${S.d.id === 'kylin' ? 'ky10' : 'el9'}.${S.d.arch}`).join('\n');
    if (/-q[il]?\b/.test(all)) { const n = a.filter(x => x[0] !== '-')[0]; if (S.pkgs[n]) return /-qi/.test(all) ? `Name        : ${n}\nVersion     : ${S.pkgs[n]}\nArchitecture: ${S.d.arch}\nInstall Date: Sat 31 Oct 2026` : `${n}-${S.pkgs[n]}-1.${S.d.id === 'kylin' ? 'ky10' : 'el9'}.${S.d.arch}`; S.err = true; return `package ${n} is not installed`; }
    if (/-i|-U/.test(all)) { const f = a.filter(x => x[0] !== '-')[0] || ''; if (!isRoot()) return E('error: can\'t create transaction lock on /var/lib/rpm/.rpm.lock (Permission denied)'); return F(rp(f)) ? `Verifying...                          ################################# [100%]\nPreparing...                          ################################# [100%]\nUpdating / installing...\n   1:${base(f).replace(/\.rpm$/, '')} ################################# [100%]` : E(`error: open of ${f} failed: No such file or directory`); }
    return E('rpm: 常用 rpm -qa、rpm -q 包名、rpm -ivh 包.rpm');
  };
  function aptFam(pm, a) {
    if (S.d.fam !== 'deb') return E(`bash: ${pm}: command not found`) + '\n' + NOTE(`这台是 ${S.d.label.split('·').pop().trim()}（红帽系），用 dnf 或 yum；Ubuntu/Debian 才用 apt`);
    const sub = a.filter(x => x[0] !== '-')[0]; const rest = a.filter(x => x[0] !== '-').slice(1);
    if (sub === 'install') return pkgInstall('apt', rest, a.includes('-y'));
    if (sub === 'update') return isRoot() ? 'Hit:1 http://mirrors.aliyun.com/ubuntu jammy InRelease\nGet:2 http://mirrors.aliyun.com/ubuntu jammy-updates InRelease [119 kB]\nReading package lists... Done\nBuilding dependency tree... Done\n12 packages can be upgraded. Run \'apt list --upgradable\' to see them.' : E('E: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)') + '\n' + NOTE('用 sudo apt update');
    if (sub === 'remove' || sub === 'purge') { if (!isRoot()) return E('E: Could not open lock file - are you root?'); rest.forEach(n => delete S.pkgs[n]); return `Removing ${rest.join(' ')} ...`; }
    if (sub === 'list') return 'Listing... Done\n' + Object.entries(S.pkgs).filter(([n]) => !rest.length || rest.some(r => n.includes(r.replace('*', '')))).map(([n, v]) => `${n}/jammy-updates,now ${v} amd64 [installed]`).join('\n');
    if (sub === 'search') return Object.keys(REPO).filter(n => n.includes(rest[0] || '')).map(n => `${n}/jammy ${REPO[n]} amd64`).join('\n');
    if (sub === 'show') { const n = rest[0]; return REPO[n] || S.pkgs[n] ? `Package: ${n}\nVersion: ${S.pkgs[n] || REPO[n]}\nSection: net` : E(`E: No packages found`); }
    if (sub === 'upgrade') return isRoot() ? '（模拟：生产环境升级前请先评估和备份）\n0 upgraded.' : E('E: are you root?');
    return E(`E: Invalid operation ${sub}`);
  }
  C.apt = a => aptFam('apt', a);
  C['apt-get'] = a => aptFam('apt-get', a);
  C.dpkg = a => {
    if (S.d.fam !== 'deb') return E('bash: dpkg: command not found') + '\n' + NOTE('红帽系查询已安装软件用 rpm -qa | grep 名称');
    if (a.includes('-l')) return 'Desired=Unknown/Install/Remove/Purge/Hold\n||/ Name           Version      Architecture Description\n+++-==============-============-============-==================\n' + Object.entries(S.pkgs).map(([n, v]) => `ii  ${pad(n, 14)} ${pad(v, 12)} amd64        ${n}`).join('\n');
    if (a.includes('-i')) return isRoot() ? 'Selecting previously unselected package.\nUnpacking ...\nSetting up ...' : E('dpkg: error: requested operation requires superuser privilege');
    if (a.includes('-s')) { const n = a[a.length - 1]; return S.pkgs[n] ? `Package: ${n}\nStatus: install ok installed\nVersion: ${S.pkgs[n]}` : E(`dpkg-query: package '${n}' is not installed`); }
    return E('dpkg: 常用 dpkg -l、dpkg -i 包.deb');
  };
  C.tar = a => {
    const flags = (a[0] || '').replace(/^-/, ''); const rest = a.slice(1);
    let fi = rest.findIndex(x => x === '-f'); let file;
    if (flags.includes('f')) { file = rest[0]; } else if (fi >= 0) file = rest[fi + 1];
    const items = rest.filter(x => x !== file && x[0] !== '-');
    if (/c/.test(flags)) {
      if (!file) return E('tar: Refusing to write archive contents to terminal (missing -f option?)');
      const list = []; let total = 0;
      for (const it of items) { const ap = rp(it); if (!F(ap)) return E(`tar: ${it}: Cannot stat: No such file or directory\ntar: Exiting with failure status due to previous errors`); for (const k in S.fs) if (k === ap || k.startsWith(ap + '/')) { list.push(k.replace(/^\//, '')); if (!S.fs[k].d) total += canRead(k) ? fsize(k) : 0; } }
      const r = writeFile(file, list.join('\n') + '\n'); if (r) return r;
      S.fs[rp(file)].s = Math.max(200, Math.round(total * (/z/.test(flags) ? 0.25 : 1)));
      return (items.some(x => x.startsWith('/')) ? 'tar: Removing leading `/\' from member names\n' : '') + (/v/.test(flags) ? list.join('\n') : '');
    }
    if (/t/.test(flags)) { const r = readFile(file, 'tar'); return r.e != null ? r.e : r.t.replace(/\n$/, ''); }
    if (/x/.test(flags)) { const r = readFile(file, 'tar'); return r.e != null ? r.e : (/v/.test(flags) ? r.t.replace(/\n$/, '') + '\n' : '') + '（模拟：已解压到当前目录）'; }
    return E('tar: You must specify one of the \'-Acdtrux\' options');
  };
  C.gzip = C.zip = C.unzip = C.gunzip = () => '（模拟：压缩/解压完成）';
  C.md5sum = C.sha256sum = a => a.map(p => F(rp(p)) ? `${'5d41402abc4b2a76b9719d911017c592'.slice(0, 32)}  ${p}` : E(`${p}: No such file or directory`)).join('\n');

  /* 提权 */
  C.su = a => {
    const u = a.filter(x => x !== '-' && x !== '-l')[0] || 'root';
    if (!S.sudo) return E('Password: \nsu: Authentication failure') + '\n' + NOTE('普通用户切换 root 一般用 sudo -i 或 sudo su -，需要该用户有 sudo 权限');
    S.stack.push('bash:' + S.user + ':' + S.cwd); S.user = u; S.cwd = u === 'root' ? '/root' : '/home/' + u; return '';
  };
  C.exit = C.logout = () => {
    const top = S.stack[S.stack.length - 1];
    if (top && top.startsWith('bash:')) { S.stack.pop(); const p = top.split(':'); S.user = p[1]; S.cwd = p.slice(2).join(':'); return 'logout'; }
    return '（模拟环境不会真的断开连接）';
  };
  C.reboot = C.shutdown = C.poweroff = C.init = () => isRoot() ? '（模拟环境拒绝重启。真实生产环境重启前务必确认业务影响并报备）' : E('Failed to set wall message, ignoring: Interactive authentication required.\nCall to Reboot failed: Interactive authentication required.');
  C.sudo = () => '';

  /* 脚本执行 */
  function runScript(p, args = []) {
    const ap = rp(p), e = F(ap);
    if (!e) return E(`bash: ${p}: No such file or directory`);
    if (e.d) return E(`bash: ${p}: Is a directory`);
    if (!canRead(ap)) return E(`bash: ${p}: Permission denied`);
    if (base(ap) === 'deploy.sh') { S.flags.deploy = true; return ['[1/3] 检查磁盘', C.df(['-h', '/']), '[2/3] 检查端口', C.ss(['-tln']).split('\n').filter(l => /:(80|8080)\s/.test(l)).join('\n'), '[3/3] 检查应用', '{"status":"UP"}'].join('\n'); }
    if (base(ap) === 'sync.py') return '（模拟：脚本启动后一直循环运行，按 Ctrl+C 结束）';
    if (/\.py$/.test(ap)) return '（模拟环境只能运行 Shell 脚本）';
    if (CUR.depth > 4) return E('bash: 脚本嵌套太深，模拟器已停止');
    const out = [], keep = setArgs(p, args), prev = CUR;
    CUR = { script: 1, loop: 0, fn: 0, depth: prev.depth + 1 };
    try { runSrc(e.c, out); }
    catch (x) { if (x && x.exit != null) { S.err = x.exit !== 0; S.exitCode = x.exit; } else if (!(x && x.ret != null)) throw x; }
    finally { CUR = prev; restoreArgs(keep); }
    S.flags.scripts = S.flags.scripts || {};
    S.flags.scripts[ap] = (S.flags.scripts[ap] || 0) + 1;
    S.flags.lastScript = { p: ap, args: args.slice() };
    return out.filter(x => x !== '').join('\n');
  }
  C.bash = C.sh = a => {
    const rest = a.filter(x => !/^-[xenv]+$/.test(x));
    if (a[0] === '-c') { const out = []; runSrc(a[1] || '', out); return out.filter(Boolean).join('\n'); }
    if (a.includes('-n')) { const f = F(rp(rest[0] || '')); if (!f) return E(`bash: ${rest[0]}: No such file or directory`); try { parse(splitStmts(f.c), { i: 0 }, []); return ''; } catch (x) { return E(x.message); } }
    return rest[0] ? runScript(rest[0], rest.slice(1)) : '（模拟：已在 bash 中）';
  };
  C.source = C['.'] = a => {
    if (!a[0]) return E('bash: source: filename argument required');
    const r = readFile(a[0], 'bash'); if (r.e) return r.e;
    const out = []; runSrc(r.t, out); return out.filter(Boolean).join('\n');
  };

  /* Docker */
  function ctrFind(n) { return S.ctr.find(c => c.name === n || c.id.startsWith(n)); }
  C.docker = a => {
    const sub = a[0]; const rest = a.slice(1);
    if (!sub) return 'Usage:  docker [OPTIONS] COMMAND\n常用：ps images logs exec start stop restart stats inspect rm run save load';
    if (sub === 'compose') return rest[0] === 'ps' ? 'NAME         IMAGE                                   SERVICE      STATUS\n' + S.ctr.map(c => `${pad(c.name, 12)} ${pad(c.img, 39)} ${pad(c.name, 12)} ${c.up}`).join('\n') : '（模拟：在 docker-compose.yml 所在目录执行 docker compose up -d / ps / logs / down）';
    if (sub === 'ps' || (sub === 'container' && rest[0] === 'ls')) {
      const all = rest.includes('-a') || rest.includes('--all');
      if (rest.includes('-q')) return S.ctr.filter(c => all || c.run).map(c => c.id).join('\n');
      return ['CONTAINER ID   IMAGE                                    COMMAND                  CREATED       STATUS                   PORTS                              NAMES'].concat(S.ctr.filter(c => all || c.run).map(c => `${c.id}   ${pad(c.img, 40)} ${pad(c.cmd, 24)} ${pad(c.created, 13)} ${pad(c.up, 24)} ${pad(c.run ? c.ports : '', 34)} ${c.name}`)).join('\n') + (!all && S.ctr.some(c => !c.run) ? '' : '');
    }
    if (sub === 'images' || (sub === 'image' && rest[0] === 'ls')) return 'REPOSITORY                          TAG       IMAGE ID       CREATED        SIZE\nharbor.corp.local/crm/portal-web    2.4.1     5e7c0b2d9a11   3 days ago     187MB\nelasticsearch                       8.11.3    ac1eef415132   12 months ago  1.41GB\nredis                               7.2       76506809a39f   13 months ago  138MB\nnginx                               1.25      a8758716bb6a   14 months ago  187MB';
    if (sub === 'logs') {
      const n = rest.filter(x => x[0] !== '-' && !/^\d+$/.test(x)).pop(); const c = n && ctrFind(n);
      if (!c) return E(`Error response from daemon: No such container: ${n || ''}`);
      const tm = rest.join(' ').match(/--tail[= ](\d+)/);
      let L = c.name === 'portal-web'
        ? ['> portal-web@2.4.1 start', '> node server.js', '[2026-12-12T06:11:40.215Z] INFO  Loading config from /app/config/prod.json', '[2026-12-12T06:11:40.902Z] ERROR Redis connection failed: connect ECONNREFUSED 10.10.20.15:6379', '[2026-12-12T06:11:40.903Z] FATAL Startup aborted, exiting with code 1'].concat(c.run ? ['[2026-12-12T' + clock() + '.100Z] INFO  Redis connected', '[2026-12-12T' + clock() + '.300Z] INFO  Listening on :80'] : [])
        : c.name === 'redis' ? ['1:C 21 Nov 2026 02:00:01.112 * oO0OoO0OoO0Oo Redis is starting oO0OoO0OoO0Oo', '1:M 12 Dec 2026 06:12:30.004 * Ready to accept connections tcp', '1:M 12 Dec 2026 09:00:02.118 * 10 changes in 300 seconds. Saving...', '1:M 12 Dec 2026 09:00:02.140 * Background saving terminated with success']
          : ['{"@timestamp":"2026-12-12T08:00:01.020Z","log.level":"INFO","message":"started"}', '{"@timestamp":"2026-12-12T09:12:40.551Z","log.level":"WARN","message":"high disk watermark [90%] exceeded on [es01]"}'];
      if (tm) L = L.slice(-+tm[1]);
      return L.join('\n') + (rest.includes('-f') ? '\n（模拟：-f 会持续输出新日志，按 Ctrl+C 退出）\n^C' : '');
    }
    if (['start', 'stop', 'restart', 'rm', 'kill'].includes(sub)) {
      const out = [];
      for (const n of rest.filter(x => x[0] !== '-')) {
        const c = ctrFind(n); if (!c) { out.push(E(`Error response from daemon: No such container: ${n}`)); continue; }
        if (sub === 'rm') { if (c.run && !rest.includes('-f')) { out.push(E(`Error response from daemon: You cannot remove a running container ${c.id}. Stop the container before attempting removal or force remove`)); continue; } S.ctr = S.ctr.filter(x => x !== c); out.push(n); continue; }
        c.run = sub !== 'stop' && sub !== 'kill'; c.up = c.run ? 'Up 2 seconds' : 'Exited (0) 1 second ago'; out.push(n);
      }
      return out.join('\n');
    }
    if (sub === 'exec') {
      const pos = rest.filter(x => x[0] !== '-'); const c = pos[0] && ctrFind(pos[0]);
      if (!c) return E(`Error response from daemon: No such container: ${pos[0] || ''}`);
      if (!c.run) return E(`Error response from daemon: Container ${c.id} is not running`);
      const cmd = pos.slice(1).join(' ');
      if (/redis-cli/.test(cmd)) return /ping/i.test(cmd) ? 'PONG' : /info/.test(cmd) ? '# Server\nredis_version:7.2.3\nconnected_clients:12\nused_memory_human:10.21M' : '（模拟：已进入 redis-cli，真实环境输入 exit 退出）';
      if (/^(sh|bash|\/bin\/sh|\/bin\/bash)$/.test(cmd)) return `（模拟：已进入容器 ${c.name} 的 shell，提示符会变成 root@${c.id}:/#，输入 exit 返回宿主机）`;
      if (/^(env|printenv)/.test(cmd)) return 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin\nHOSTNAME=' + c.id;
      if (/cat \/etc\/os-release/.test(cmd)) return 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"';
      return `（模拟：已在容器 ${c.name} 内执行 ${cmd}）`;
    }
    if (sub === 'stats') return 'CONTAINER ID   NAME         CPU %     MEM USAGE / LIMIT     MEM %     NET I/O           BLOCK I/O\n' + S.ctr.filter(c => c.run).map(c => `${c.id}   ${pad(c.name, 12)} ${pad(c.cpu, 9)} ${pad(c.mem, 21)} ${pad(c.name === 'es' ? '13.6%' : '0.31%', 9)} 1.2MB / 860kB     0B / 12.3MB`).join('\n') + (rest.includes('--no-stream') ? '' : '\n（模拟快照：真实 docker stats 会持续刷新，加 --no-stream 只看一次）');
    if (sub === 'inspect') { const c = ctrFind(rest.filter(x => x[0] !== '-')[0] || ''); if (!c) return E('Error: No such object'); return JSON.stringify([{ Id: c.id + '9f2c…', Name: '/' + c.name, State: { Status: c.run ? 'running' : 'exited', ExitCode: c.run ? 0 : 1, RestartCount: 0 }, Config: { Image: c.img }, HostConfig: { RestartPolicy: { Name: c.name === 'portal-web' ? 'no' : 'always' } }, NetworkSettings: { IPAddress: '172.17.0.' + (2 + S.ctr.indexOf(c)) } }], null, 2); }
    if (sub === 'run') { const img = rest.filter(x => x[0] !== '-' && !/=/.test(x)).pop() || ''; return `Unable to find image '${img}' locally\n${img.split(':')[1] || 'latest'}: Pulling from library/${img.split(':')[0]}\nStatus: Downloaded newer image for ${img}\n7a1c2e9b3f40d1e2…` + '\n' + NOTE('模拟环境不会真的新建容器'); }
    if (sub === 'pull') return `${rest[0] || 'latest'}: Pulling from library\nDigest: sha256:4c1e…\nStatus: Downloaded newer image`;
    if (sub === 'save') return '（模拟：镜像已保存为 tar 文件，可拷贝到内网服务器用 docker load -i 导入）';
    if (sub === 'load') return 'Loaded image: harbor.corp.local/crm/portal-web:2.4.1';
    if (sub === 'version' || sub === '-v' || sub === '--version') return 'Docker version 24.0.7, build afdd53b';
    if (sub === 'info') return `Server Version: 24.0.7\nStorage Driver: overlay2\nContainers: ${S.ctr.length}\n Running: ${S.ctr.filter(c => c.run).length}\n Stopped: ${S.ctr.filter(c => !c.run).length}\nDocker Root Dir: /var/lib/docker`;
    return E(`docker: '${sub}' is not a docker command.\nSee 'docker --help'`);
  };

  /* Kubernetes */
  function k8sPods(ns) {
    const P = [];
    if (ns === 'prod' || ns === '*') {
      const webs = ['web-6d8f7b9c4-2xk9p', 'web-6d8f7b9c4-7hq2m'].concat(S.k8s.extraWeb.slice(0, Math.max(0, S.k8s.web - 2)));
      webs.forEach((n, i) => P.push(['prod', n, '1/1', 'Running', '0', i < 2 ? '5d' : '12s', i % 2 ? 'node-01' : 'node-01', '10.244.1.' + (11 + i)]));
      P.push(['prod', 'api-5b7c9d8f6-zt4rw', '0/1', 'CrashLoopBackOff', '14 (2m ago)', '47m', 'node-01', '10.244.1.20']);
      P.push(['prod', 'mysql-0', '1/1', 'Running', '0', '21d', 'node-01', '10.244.1.5']);
      P.push(['prod', 'report-7f9c6b5d4-qw8er', '0/1', 'Pending', '0', '30m', '<none>', '<none>']);
    }
    if (ns === 'kube-system' || ns === '*') {
      P.push(['kube-system', 'coredns-5dd5756b68-4xkzj', '1/1', 'Running', '0', '120d', 'master-01', '10.244.0.2']);
      P.push(['kube-system', 'etcd-master-01', '1/1', 'Running', '0', '120d', 'master-01', '10.10.20.40']);
      P.push(['kube-system', 'kube-apiserver-master-01', '1/1', 'Running', '0', '120d', 'master-01', '10.10.20.40']);
      P.push(['kube-system', 'calico-node-8kq2m', '1/1', 'Running', '0', '120d', 'node-01', '10.10.20.41']);
      P.push(['kube-system', 'calico-node-w7c4d', '0/1', 'Running', '3', '120d', 'node-02', '10.10.20.42']);
    }
    return P;
  }
  C.kubectl = C.k = a => {
    const all = a.join(' ');
    const nsm = all.match(/(?:-n|--namespace)[= ](\S+)/);
    const A = /(\s|^)(-A|--all-namespaces)(\s|$)/.test(all);
    const ns = A ? '*' : nsm ? nsm[1] : 'default';
    const wide = /-o\s*wide/.test(all);
    const pos = a.filter((x, i) => x[0] !== '-' && !/^(-n|--namespace|-o)$/.test(a[i - 1] || ''));
    const verb = pos[0], kind = (pos[1] || '').toLowerCase(), name = pos[2];
    const nf = () => `No resources found in ${ns} namespace.` + (ns === 'default' ? '\n' + NOTE('业务都部署在 prod 命名空间，加 -n prod，或用 -A 查看所有命名空间') : '');
    if (!verb) return 'kubectl controls the Kubernetes cluster manager.\n常用：get describe logs scale rollout top';
    if (verb === 'version') return 'Client Version: v1.28.4\nServer Version: v1.28.4';
    if (verb === 'cluster-info') return 'Kubernetes control plane is running at https://10.10.20.40:6443\nCoreDNS is running at https://10.10.20.40:6443/api/v1/namespaces/kube-system/services/kube-dns:dns/proxy';
    if (verb === 'get') {
      if (/^(nodes?|no)$/.test(kind)) return ['NAME        STATUS     ROLES           AGE    VERSION' + (wide ? '   INTERNAL-IP    OS-IMAGE' : ''), 'master-01   Ready      control-plane   120d   v1.28.4' + (wide ? '   10.10.20.40    ' + (S.d.id === 'kylin' ? 'Kylin V10' : 'Rocky Linux 9.3') : ''), 'node-01     Ready      <none>          120d   v1.28.4' + (wide ? '   10.10.20.41    Rocky Linux 9.3' : ''), 'node-02     NotReady   <none>          120d   v1.28.4' + (wide ? '   10.10.20.42    Rocky Linux 9.3' : '')].join('\n');
      if (/^(pods?|po)$/.test(kind)) {
        const P = k8sPods(ns).filter(p => !name || p[1] === name);
        if (!P.length) return nf();
        return [(A ? 'NAMESPACE     ' : '') + 'NAME                       READY   STATUS             RESTARTS      AGE' + (wide ? '    IP            NODE' : '')].concat(P.map(p => (A ? pad(p[0], 13) + ' ' : '') + `${pad(p[1], 26)} ${pad(p[2], 7)} ${pad(p[3], 18)} ${pad(p[4], 13)} ${pad(p[5], 6)}` + (wide ? ` ${pad(p[7], 13)} ${p[6]}` : ''))).join('\n');
      }
      if (/^(svc|services?)$/.test(kind)) { if (ns !== 'prod' && !A) return nf(); return 'NAME    TYPE        CLUSTER-IP     EXTERNAL-IP   PORT(S)        AGE\napi     ClusterIP   10.96.44.10    <none>        8080/TCP       60d\nmysql   ClusterIP   None           <none>        3306/TCP       60d\nredis   ClusterIP   10.96.88.5     <none>        6379/TCP       60d\nweb     NodePort    10.96.12.30    <none>        80:30080/TCP   60d'; }
      if (/^(deploy|deployments?)$/.test(kind)) { if (ns !== 'prod' && !A) return nf(); return `NAME     READY   UP-TO-DATE   AVAILABLE   AGE\napi      0/1     1            0           60d\nreport   0/1     1            0           30m\nweb      ${S.k8s.web}/${S.k8s.web}     ${S.k8s.web}            ${S.k8s.web}           60d`; }
      if (/^(ns|namespaces?)$/.test(kind)) return 'NAME              STATUS   AGE\ndefault           Active   120d\nkube-system       Active   120d\nprod              Active   60d';
      if (/^(events?|ev)$/.test(kind)) { if (ns !== 'prod' && !A) return nf(); return 'LAST SEEN   TYPE      REASON             OBJECT                        MESSAGE\n2m          Warning   BackOff            pod/api-5b7c9d8f6-zt4rw       Back-off restarting failed container api in pod api-5b7c9d8f6-zt4rw\n5m          Warning   FailedScheduling   pod/report-7f9c6b5d4-qw8er    0/3 nodes are available: 1 node(s) had untolerated taint {node.kubernetes.io/unreachable: }, 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 1 Insufficient memory.\n31m         Warning   NodeNotReady       node/node-02                  Node node-02 status is now: NodeNotReady'; }
      if (/^(cm|configmaps?)$/.test(kind)) { if (ns !== 'prod' && !A) return nf(); return 'NAME         DATA   AGE\napi-config   3      60d'; }
      return E(`error: the server doesn't have a resource type "${kind}"`);
    }
    if (verb === 'describe') {
      if (/^(nodes?|no)$/.test(kind)) {
        if (name === 'node-02') return 'Name:               node-02\nRoles:              <none>\nTaints:             node.kubernetes.io/unreachable:NoSchedule\nConditions:\n  Type             Status    Reason              Message\n  ----             ------    ------              -------\n  MemoryPressure   Unknown   NodeStatusUnknown   Kubelet stopped posting node status.\n  DiskPressure     Unknown   NodeStatusUnknown   Kubelet stopped posting node status.\n  Ready            Unknown   NodeStatusUnknown   Kubelet stopped posting node status.\nAddresses:\n  InternalIP:  10.10.20.42\n' + NOTE('Kubelet 停止上报，常见原因：节点宕机、网络不通、kubelet 服务挂了。下一步登录 node-02 执行 systemctl status kubelet');
        if (!name) return E('error: 请指定节点名，例如 kubectl describe node node-02');
        return `Name:               ${name}\nConditions:\n  Ready            True    KubeletReady        kubelet is posting ready status\nAllocated resources:\n  cpu     3600m (90%)\n  memory  13.1Gi (87%)`;
      }
      if (/^(pods?|po)$/.test(kind)) {
        const p = k8sPods(ns === 'default' ? 'none' : ns).find(x => x[1] === name);
        if (!p) return E(`Error from server (NotFound): pods "${name || ''}" not found`) + (ns === 'default' ? '\n' + NOTE('别忘了 -n prod') : '');
        if (name.startsWith('api')) return `Name:             ${name}\nNamespace:        prod\nNode:             node-01/10.10.20.41\nStatus:           Running\nContainers:\n  api:\n    Image:          harbor.corp.local/crm/api:3.1.0\n    State:          Waiting\n      Reason:       CrashLoopBackOff\n    Last State:     Terminated\n      Reason:       Error\n      Exit Code:    1\n    Ready:          False\n    Restart Count:  14\n    Limits:         cpu: 1, memory: 2Gi\n    Environment Variables from:\n      api-config  ConfigMap\nEvents:\n  Type     Reason   Age                  From     Message\n  ----     ------   ----                 ----     -------\n  Normal   Pulled   12m (x14 over 47m)   kubelet  Container image "harbor.corp.local/crm/api:3.1.0" already present on machine\n  Warning  BackOff  2m (x201 over 46m)   kubelet  Back-off restarting failed container api in pod ${name}`;
        if (name.startsWith('report')) return `Name:           ${name}\nNamespace:      prod\nNode:           <none>\nStatus:         Pending\nContainers:\n  report:\n    Requests:     cpu: 2, memory: 6Gi\nEvents:\n  Type     Reason            Age   From               Message\n  ----     ------            ----  ----               -------\n  Warning  FailedScheduling  5m    default-scheduler  0/3 nodes are available: 1 node(s) had untolerated taint {node.kubernetes.io/unreachable: }, 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: }, 1 Insufficient memory.`;
        return `Name:         ${name}\nNamespace:    ${p[0]}\nStatus:       Running\nEvents:       <none>`;
      }
      return E('error: 请指定资源类型和名称，例如 kubectl describe pod <名称> -n prod');
    }
    if (verb === 'logs') {
      const n = pos[1];
      const p = k8sPods(ns === 'default' ? 'none' : ns).find(x => x[1] === n);
      if (!p) return E(`Error from server (NotFound): pods "${n || ''}" not found`) + (ns === 'default' ? '\n' + NOTE('别忘了 -n prod') : '');
      if (n.startsWith('api')) return ['  .   ____          _            __ _ _', ' :: Spring Boot ::                (v3.1.5)', '2026-12-12 09:18:02.114  INFO 1 --- [main] c.c.crm.ApiApplication : Starting ApiApplication', '2026-12-12 09:18:09.802 ERROR 1 --- [main] o.s.boot.SpringApplication : Application run failed', 'org.springframework.beans.factory.BeanCreationException: Error creating bean with name \'redisConnectionFactory\'', 'Caused by: java.net.UnknownHostException: redis-svc: Name or service not known'].join('\n');
      if (n.startsWith('report')) return E(`Error from server (BadRequest): container "report" in pod "${n}" is waiting to start: ContainerCreating`) ;
      return '2026/12/12 09:10:02 [notice] 1#1: start worker processes';
    }
    if (verb === 'scale') {
      const rm = all.match(/--replicas[= ](\d+)/); const target = (pos[1] || '').replace(/^deploy(ment)?\//, '') || pos[2];
      if (!rm) return E('error: --replicas=COUNT is required');
      if (ns !== 'prod') return E(`Error from server (NotFound): deployments.apps "${target}" not found`) + '\n' + NOTE('加 -n prod');
      if (target !== 'web' && pos[2] !== 'web') return E(`模拟环境只支持扩缩 web，例如 kubectl scale deploy web --replicas=3 -n prod`);
      S.k8s.web = Math.min(5, Math.max(0, +rm[1])); return 'deployment.apps/web scaled';
    }
    if (verb === 'rollout') { if (pos[1] === 'restart') return `deployment.apps/${(pos[2] || '').replace(/^deploy(ment)?\//, '') || pos[3]} restarted`; if (pos[1] === 'status') return 'deployment "web" successfully rolled out'; if (pos[1] === 'undo') return 'deployment.apps/api rolled back'; return E('error: 用法 kubectl rollout restart|status|undo deploy/名称 -n prod'); }
    if (verb === 'top') { if (/^(nodes?|no)$/.test(kind)) return 'NAME        CPU(cores)   CPU%   MEMORY(bytes)   MEMORY%\nmaster-01   412m         10%    3120Mi          40%\nnode-01     3480m        87%    13420Mi         86%\nnode-02     <unknown>    <unknown>   <unknown>   <unknown>'; return 'NAME                       CPU(cores)   MEMORY(bytes)\nweb-6d8f7b9c4-2xk9p        12m          156Mi\nmysql-0                    340m         2210Mi'; }
    if (verb === 'apply' || verb === 'delete' || verb === 'edit' || verb === 'exec') return `（模拟：kubectl ${verb} 已执行。生产环境修改资源前请先确认影响范围）`;
    return E(`error: unknown command "${verb}" for "kubectl"`);
  };

  /* 虚拟化：本机识别 + virsh 管理 KVM 宿主机 kvm-01 */
  const kvmArm = () => S.d.arch === 'aarch64';
  C['systemd-detect-virt'] = a => (a.includes('-c') || a.includes('--container') ? 'none' : kvmArm() ? 'kvm' : 'vmware');
  C['virt-what'] = () => (isRoot() ? (kvmArm() ? 'kvm' : 'vmware') : E('virt-what: this script must be run as root'));
  C.dmidecode = a => {
    if (!isRoot()) return E('# dmidecode 3.3\n/sys/firmware/dmi/tables/smbios_entry_point: Permission denied\n/dev/mem: Permission denied') + '\n' + NOTE('dmidecode 读取硬件信息需要 root，前面加 sudo');
    const I = kvmArm()
      ? { 'system-manufacturer': 'Huawei', 'system-product-name': 'KVM Virtual Machine', 'system-serial-number': 'Not Specified', 'system-uuid': '6f1c2a8e-3b7d-4c55-9a1e-2d4b8f0c7e31' }
      : { 'system-manufacturer': 'VMware, Inc.', 'system-product-name': 'VMware Virtual Platform', 'system-serial-number': 'VMware-56 4d 8a 1c 9e 2b 7f 30-5a 61 c4 0e 72 9d b3 18', 'system-uuid': '1c8a4d56-2b9e-307f-5a61-c40e729db318' };
    const k = a[a.indexOf('-s') + 1];
    if (a.includes('-s')) return I[k] || E(`Invalid string keyword: ${k || ''}\nValid string keywords are:\n  system-manufacturer\n  system-product-name\n  system-serial-number\n  system-uuid`);
    return ['# dmidecode 3.3', 'Handle 0x0001, DMI type 1, 27 bytes', 'System Information', `\tManufacturer: ${I['system-manufacturer']}`, `\tProduct Name: ${I['system-product-name']}`, `\tSerial Number: ${I['system-serial-number']}`, `\tUUID: ${I['system-uuid']}`].join('\n');
  };
  C.virsh = a => {
    const K = S.kvm, verb = a.filter(x => x[0] !== '-')[0], pos = a.filter(x => x[0] !== '-').slice(1);
    const uri = S.env.LIBVIRT_DEFAULT_URI;
    if (!uri) return E('error: failed to connect to the hypervisor\nerror: Failed to connect socket to \'/var/run/libvirt/libvirt-sock\': No such file or directory') + '\n' + NOTE('web-01 本身不是宿主机。执行 export LIBVIRT_DEFAULT_URI=qemu+ssh://root@kvm-01/system 连接到宿主机 kvm-01');
    const vm = n => K.vms.find(v => v.n === n);
    const need = () => { const v = vm(pos[0]); return v ? null : E(`error: failed to get domain '${pos[0] || ''}'`) + (pos[0] ? '' : '\n' + NOTE('后面要跟虚拟机名称，先用 virsh list --all 看名称')); };
    if (!verb || verb === 'help') return '常用：list --all | start | shutdown | destroy | reboot | dominfo | domblklist | domblkinfo | snapshot-create-as | snapshot-list | snapshot-revert | autostart | nodeinfo | uri';
    if (verb === 'uri') return uri;
    if (verb === 'list') {
      const all = a.includes('--all');
      let id = 0;
      const rows = K.vms.map(v => ({ v, id: v.st === 'running' ? ++id : '-' })).filter(r => all || r.v.st === 'running');
      return [' Id   Name         State', '-----------------------------'].concat(rows.map(r => ` ${pad(r.id, 4)} ${pad(r.v.n, 12)} ${r.v.st}`)).join('\n') + (all ? '' : '\n' + NOTE('只显示运行中的虚拟机；加 --all 才能看到关机的'));
    }
    if (verb === 'nodeinfo') return kvmArm()
      ? 'CPU model:           aarch64\nCPU(s):              96\nCPU frequency:       2600 MHz\nCPU socket(s):       2\nCore(s) per socket:  48\nThread(s) per core:  1\nNUMA cell(s):        4\nMemory size:         527841556 KiB'
      : 'CPU model:           x86_64\nCPU(s):              64\nCPU frequency:       2900 MHz\nCPU socket(s):       2\nCore(s) per socket:  16\nThread(s) per core:  2\nNUMA cell(s):        2\nMemory size:         395865432 KiB';
    const miss = need(); if (miss) return miss;
    const v = vm(pos[0]);
    if (verb === 'dominfo') return [`Id:             ${v.st === 'running' ? K.vms.filter(x => x.st === 'running').indexOf(v) + 1 : '-'}`, `Name:           ${v.n}`, `UUID:           ${v.uuid}`, 'OS Type:        hvm', `State:          ${v.st}`, `CPU(s):         ${v.cpu}`, `Max memory:     ${v.mem * 1048576} KiB`, `Used memory:    ${v.mem * 1048576} KiB`, 'Persistent:     yes', `Autostart:      ${v.auto ? 'enable' : 'disable'}`].join('\n');
    if (verb === 'start') { if (v.st === 'running') return E(`error: Failed to start domain '${v.n}'\nerror: Requested operation is not valid: domain is already running`); v.st = 'running'; return `Domain '${v.n}' started`; }
    if (verb === 'shutdown') { if (v.st !== 'running') return E(`error: Failed to shutdown domain '${v.n}'\nerror: Requested operation is not valid: domain is not running`); v.st = 'shut off'; return `Domain '${v.n}' is being shutdown`; }
    if (verb === 'destroy') { if (v.st !== 'running') return E(`error: Failed to destroy domain '${v.n}'\nerror: Requested operation is not valid: domain is not running`); v.st = 'shut off'; return `Domain '${v.n}' destroyed\n` + NOTE('destroy 相当于直接拔电源，不是删除虚拟机。正常关机优先用 shutdown'); }
    if (verb === 'reboot') return v.st === 'running' ? `Domain '${v.n}' is being rebooted` : E(`error: Requested operation is not valid: domain is not running`);
    if (verb === 'autostart') { v.auto = !a.includes('--disable'); return `Domain '${v.n}' ${v.auto ? 'marked as autostarted' : 'unmarked as autostarted'}`; }
    if (verb === 'domblklist') return ' Target   Source\n------------------------------------------------\n' + ` vda      /var/lib/libvirt/images/${v.n}.qcow2`;
    if (verb === 'domblkinfo') {
      if (pos[1] && pos[1] !== 'vda') return E(`error: invalid argument: invalid path ${pos[1]} not assigned to domain`);
      if (!pos[1]) return E('error: command \'domblkinfo\' requires <device> option') + '\n' + NOTE('磁盘名先用 virsh domblklist ' + v.n + ' 查，一般是 vda');
      const G = 1024 ** 3;
      return `Capacity:       ${v.cap * G}\nAllocation:     ${Math.round(v.alloc * G)}\nPhysical:       ${Math.round(v.alloc * G)}` + '\n' + NOTE(`Capacity 是给虚拟机的容量（${v.cap}G），Allocation 是宿主机上实际占用（约 ${v.alloc}G）。qcow2 默认精简置备，用多少占多少`);
    }
    if (verb === 'snapshot-create-as') {
      const name = pos[1] || ('snap-' + Date.now() % 100000);
      (K.snaps[v.n] = K.snaps[v.n] || []).push({ name, t: C.date(['+%F %T']), st: v.st });
      return `Domain snapshot ${name} created`;
    }
    if (verb === 'snapshot-list') {
      const L = K.snaps[v.n] || [];
      return [' Name             Creation Time               State', '-----------------------------------------------------------'].concat(L.map(x => ` ${pad(x.name, 16)} ${pad(x.t + ' +0800', 27)} ${x.st}`)).join('\n');
    }
    if (verb === 'snapshot-revert') { const L = K.snaps[v.n] || []; if (!L.find(x => x.name === pos[1])) return E(`error: Domain snapshot not found: no domain snapshot with matching name '${pos[1] || ''}'`); return ''; }
    if (verb === 'console') return '（模拟：真实环境会连到虚拟机串口控制台，按 Ctrl+] 退出）';
    return E(`error: unknown command: '${verb}'`);
  };

  /* 数据库客户端 */
  C.mysql = a => {
    const all = a.join(' ');
    const em = all.match(/-e\s*(.+)$/);
    if (/-p\S/.test(all)) void 0;
    if (em) { const prev = S.mode; S.mode = 'sql'; const r = OT.sql(S, em[1].replace(/^['"]|['"]$/g, '')); S.mode = prev; return r; }
    S.stack.push('bash'); S.mode = 'sql';
    return 'Enter password: （模拟：已输入）\nWelcome to the MySQL monitor.  Commands end with ; or \\g.\nServer version: 8.0.35 MySQL Community Server - GPL\n\nType \'help;\' or \'\\h\' for help. Type \'\\c\' to clear the current input statement.' + (/-p\s+\S/.test(all) ? '\n' + NOTE('-p 和密码之间不能有空格；更安全的做法是只写 -p，回车后再输入密码') : '');
  };

  /* ---------- 执行器 ---------- */
  function exec(toks, input) {
    let args = [].concat(...toks.map(glob));
    S.sudo = false;
    while (args[0] === 'sudo') {
      args = args.slice(1);
      if (args[0] === '-i' || args[0] === '-s' || (args[0] === 'su' && (args.length === 1 || args[1] === '-' || args[1] === 'root'))) {
        S.stack.push('bash:' + S.user + ':' + S.cwd); S.user = 'root'; S.cwd = '/root'; return '';
      }
      if (args[0] === '-u') args = args.slice(2);
      S.sudo = true;
    }
    if (!args.length) return '';
    const m = args[0].match(/^(\w+)=(.*)$/); if (m && args.length === 1) { S.env[m[1]] = m[2]; return ''; }
    const name = args[0];
    if (/^(\.\/|\/|~\/).+/.test(name) && !C[name]) {
      const ap = rp(name), e = F(ap);
      if (!e) return E(`bash: ${name}: No such file or directory`);
      if (e.d) return E(`bash: ${name}: Is a directory`);
      const can = isRoot() ? e.m.includes('x') : (e.o === S.user ? e.m[3] === 'x' : e.m[9] === 'x');
      if (!can) return E(`bash: ${name}: Permission denied`) + '\n' + NOTE('脚本没有执行权限，用 chmod +x 文件名 加上，或用 bash 文件名 运行');
      return runScript(name, args.slice(1));
    }
    if (S.fns && S.fns[name]) return callFn(name, args.slice(1));
    const fn = C[name];
    if (!fn) {
      const win = { ipconfig: 'ip a', tasklist: 'ps aux', taskkill: 'kill PID', cls: 'clear', dir: 'ls -l', type: 'cat', findstr: 'grep', tracert: 'traceroute', 'get-process': 'ps aux', 'get-service': 'systemctl status 服务名', 'test-netconnection': 'nc -zv 主机 端口', netsh: 'ip / firewall-cmd' }[name.toLowerCase()];
      return E(`bash: ${name}: command not found`) + (win ? '\n' + NOTE(`${name} 是 Windows 命令，Linux 对应 ${win}`) : '');
    }
    if (input != null && !FILTERS.has(name)) void 0;
    return fn(args.slice(1), input, name);
  }

  function pipeline(stmt) {
    let red = null;
    stmt = stmt.replace(/\s2>\s*&1/g, '').replace(/\s2>\s*\/dev\/null/g, '');
    const rm = stmt.match(/\s(>>?)\s*([^\s|>'"]+)\s*$/) || stmt.match(/^([^'"]*?)(>>?)\s*([^\s|>'"]+)\s*$/) && null;
    if (rm) { red = { app: rm[1] === '>>', f: rm[2] }; stmt = stmt.slice(0, rm.index); }
    const parts = splitQ(stmt, ['|']).map(p => p.t.trim());
    let data = null;
    for (const p of parts) {
      if (!p) return E('bash: syntax error near unexpected token `|\'');
      const t = tok(p);
      data = exec(t, data);
      if (data === '\x1bCLEAR') return data;
    }
    if (red) {
      if (red.f === '/dev/null') return '';
      const ok = !S.err;
      const r = writeFile(red.f, (data || '') + (data ? '\n' : ''), red.app);
      if (r) return r;
      if (!ok) return data;
      return '';
    }
    return data;
  }

  /* ---------- 脚本解释：; 与换行、if / for / while / 函数、$( ) 与 $(( )) ---------- */
  let CUR = { script: 0, loop: 0, fn: 0, depth: 0 };
  function splitStmts(src) {
    const out = []; let cur = '', q = null, depth = 0;
    const push = () => { const t = cur.trim(); if (t) out.push(t); cur = ''; };
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (q) { cur += ch; if (ch === '\\' && q !== "'" && i + 1 < src.length) { cur += src[++i]; continue; } if (ch === q) q = null; continue; }
      if (ch === '\\' && i + 1 < src.length) { if (src[i + 1] === '\n') { i++; continue; } cur += ch + src[++i]; continue; }
      if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
      if (ch === '$' && src[i + 1] === '(') { depth++; cur += '$('; i++; continue; }
      if (depth) { if (ch === '(') depth++; else if (ch === ')') depth--; cur += ch; continue; }
      if (ch === '#' && (cur === '' || /\s$/.test(cur))) { while (i < src.length && src[i] !== '\n') i++; push(); continue; }
      if (ch === '\n' || ch === ';') { push(); if (src[i + 1] === ';') i++; continue; }
      cur += ch;
    }
    push();
    // then / do / else / 函数的 { 后面可以直接跟命令，拆成两条
    const r = [];
    for (const st of out) {
      let m = st.match(/^(then|do|else|\{)\s+([\s\S]+)$/);
      if (!m) { const f = st.match(/^((?:function\s+)?\w+\s*\(\)\s*\{|function\s+\w+\s*\{)\s+([\s\S]+)$/); if (f) m = [st, f[1], f[2]]; }
      if (m) { r.push(m[1]); r.push(...(m[2].match(/^(then|do|else|\{)\s/) ? splitStmts(m[2]) : [m[2]])); } else r.push(st);
    }
    return r;
  }
  const first = st => st.split(/\s+/)[0];
  const SYN = w => new Error(`bash: syntax error: 缺少 ${w}\n` + NOTE('在终端里写多行结构要放在一行，用 ; 分隔，例如：for i in 1 2 3; do echo $i; done'));
  function expect(list, pos, w) { const st = list[pos.i]; if (st === undefined || first(st) !== w) throw SYN(w); pos.i++; }
  function parse(list, pos, stops) {
    const body = [];
    while (pos.i < list.length) {
      const st = list[pos.i], w = first(st);
      if (stops.includes(w)) return body;
      pos.i++;
      if (w === 'if') {
        const node = { k: 'if', br: [], els: null };
        let cond = st.slice(2).trim();
        for (;;) {
          const c = cond ? [{ k: 'cmd', s: cond }] : parse(list, pos, ['then']);
          expect(list, pos, 'then');
          const b = parse(list, pos, ['elif', 'else', 'fi']);
          node.br.push([c, b]);
          const t = list[pos.i]; if (t === undefined) throw SYN('fi');
          pos.i++;
          if (first(t) === 'elif') { cond = t.slice(4).trim(); continue; }
          if (first(t) === 'else') { node.els = parse(list, pos, ['fi']); expect(list, pos, 'fi'); }
          break;
        }
        body.push(node); continue;
      }
      if (w === 'for') {
        const m = st.match(/^for\s+(\w+)(?:\s+in\b\s*([\s\S]*))?$/);
        if (!m) throw new Error('bash: 模拟环境只支持 for 变量 in 列表; do 命令; done 这种写法');
        expect(list, pos, 'do'); const b = parse(list, pos, ['done']); expect(list, pos, 'done');
        body.push({ k: 'for', v: m[1], words: m[2] == null ? '"$@"' : m[2], b }); continue;
      }
      if (w === 'while' || w === 'until') {
        const cond = st.slice(w.length).trim();
        const c = cond ? [{ k: 'cmd', s: cond }] : parse(list, pos, ['do']);
        expect(list, pos, 'do'); const b = parse(list, pos, ['done']); expect(list, pos, 'done');
        body.push({ k: 'while', neg: w === 'until', c, b }); continue;
      }
      const fm = st.match(/^(?:function\s+)?(\w+)\s*\(\)\s*(\{)?$/) || st.match(/^function\s+(\w+)\s*(\{)?$/);
      if (fm) {
        if (!fm[2]) expect(list, pos, '{');
        const b = parse(list, pos, ['}']); expect(list, pos, '}');
        body.push({ k: 'fn', name: fm[1], b }); continue;
      }
      if (['then', 'do', 'done', 'fi', 'else', 'elif', '}'].includes(w)) throw new Error(`bash: syntax error near unexpected token \`${w}'`);
      body.push({ k: 'cmd', s: st });
    }
    return body;
  }
  function loopBody(b, out) {
    CUR.loop++;
    try { run(b, out); return null; }
    catch (x) { if (x && x.brk) return 'break'; if (x && x.cont) return null; throw x; }
    finally { CUR.loop--; }
  }
  function run(nodes, out) {
    for (const n of nodes) {
      if (n.k === 'cmd') { simple(n.s, out); continue; }
      if (n.k === 'fn') { S.fns = S.fns || {}; S.fns[n.name] = n.b; S.err = false; continue; }
      if (n.k === 'if') {
        let hit = false;
        for (const [c, b] of n.br) { run(c, out); if (!S.err) { run(b, out); hit = true; break; } }
        if (!hit) { if (n.els) run(n.els, out); else S.err = false; }
        continue;
      }
      if (n.k === 'for') {
        const w = n.words.trim();
        const items = /^"?\$[@*]"?$/.test(w) ? (S.args || []).slice() : [].concat(...tok(subst(w)).map(glob));
        S.err = false;
        for (const it of items) { S.env[n.v] = it; if (loopBody(n.b, out) === 'break') break; }
        continue;
      }
      if (n.k === 'while') {
        let k = 0;
        for (;;) {
          run(n.c, out);
          if (!S.err === n.neg) break;
          if (++k > 200) { out.push(NOTE('循环超过 200 次，模拟器已自动停止。真实环境里死循环要按 Ctrl+C 结束')); break; }
          if (loopBody(n.b, out) === 'break') break;
        }
        S.err = false;
      }
    }
  }
  function hasBareSpace(v) {
    let q = null, d = 0;
    for (let i = 0; i < v.length; i++) {
      const c = v[i];
      if (q) { if (c === q) q = null; continue; }
      if (c === "'" || c === '"' || c === '`') { q = c; continue; }
      if (c === '$' && v[i + 1] === '(') { d++; i++; continue; }
      if (d) { if (c === '(') d++; else if (c === ')') d--; continue; }
      if (/\s/.test(c)) return true;
    }
    return false;
  }
  function simple(stmt, out) {
    const segs = splitQ(stmt, ['&&', '||']);
    let prevSep = null;
    for (const sg of segs) {
      let st = sg.t.trim();
      if (st && !((prevSep === '&&' && S.err) || (prevSep === '||' && !S.err))) {
        if (S.mode !== 'bash') { S.err = false; out.push(OT.run(S, st)); prevSep = sg.sep; continue; }
        let neg = false; if (/^!\s/.test(st)) { neg = true; st = st.slice(1).trim(); }
        const w = first(st), arg1 = st.split(/\s+/)[1];
        if ((w === 'break' || w === 'continue') && CUR.loop) throw w === 'break' ? { brk: 1 } : { cont: 1 };
        if (w === 'return' && CUR.fn) throw { ret: +(arg1 || 0) };
        if (w === 'exit' && CUR.script) throw { exit: arg1 != null ? +arg1 : (S.err ? 1 : 0) };
        S.prevErr = S.exitCode != null ? S.exitCode : (S.err ? 1 : 0); S.exitCode = null;
        S.err = false;
        const am = st.match(/^(?:local\s+|readonly\s+)?(\w+)=([\s\S]*)$/);
        if (am && !hasBareSpace(am[2])) {
          S.env[am[1]] = tok(subst(am[2])).map(t => t.v).join(' ');
        } else {
          const r = pipeline(subst(st));
          if (r) out.push(r);
        }
        if (neg) S.err = !S.err;
      }
      prevSep = sg.sep;
    }
  }
  function capture(src) {
    const out = [];
    runSrc(src, out);
    const r = out.join('\n').split('\n').filter(l => !/^（提示/.test(l)).join('\n').replace(/\n+$/, '');
    return r;
  }
  function arithm(e) {
    const x = e.replace(/\$?\{?([A-Za-z_]\w*|\d+)\}?/g, (m, n) => (/^\d+$/.test(m) ? m : String(parseInt(envv(n), 10) || 0)));
    if (!/^[\d\s+\-*/%()<>=!&|]*$/.test(x)) return '0';
    try { const v = Function('return (' + x + ')')(); return String(typeof v === 'boolean' ? +v : Math.trunc(v)); } catch (err) { return '0'; }
  }
  function subst(s) {
    if (!/\$\(|`/.test(s)) return s;
    let r = '', q = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q === "'") { r += ch; if (ch === "'") q = null; continue; }
      if (ch === "'" && !q) { q = "'"; r += ch; continue; }
      if (ch === '"') { q = q ? null : '"'; r += ch; continue; }
      if (ch === '\\' && i + 1 < s.length) { r += ch + s[++i]; continue; }
      if (ch === '$' && s[i + 1] === '(') {
        const arith = s[i + 2] === '(';
        let d = 0, j = i + 1, qq = null;
        for (; j < s.length; j++) { const c = s[j]; if (qq) { if (c === qq) qq = null; continue; } if (c === "'" || c === '"') { qq = c; continue; } if (c === '(') d++; else if (c === ')') { d--; if (d === 0) break; } }
        const inner = s.slice(i + 2, j);
        let v = arith ? arithm(inner.slice(1, -1)) : capture(inner);
        if (q === '"') v = v.replace(/"/g, '');
        r += v; i = j; continue;
      }
      if (ch === '`') { const j = s.indexOf('`', i + 1); if (j > 0) { let v = capture(s.slice(i + 1, j)); if (q === '"') v = v.replace(/"/g, ''); r += v; i = j; continue; } }
      r += ch;
    }
    return r;
  }
  function runSrc(src, out) {
    let nodes;
    try { nodes = parse(splitStmts(src), { i: 0 }, []); }
    catch (x) { out.push(E(x.message)); return; }
    try { run(nodes, out); }
    catch (x) {
      if (x && (x.brk || x.cont)) return;
      throw x;
    }
  }
  function setArgs(name, args) {
    const keep = { args: S.args, env: {} };
    ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '#', '@'].forEach(k => { keep.env[k] = S.env[k]; delete S.env[k]; });
    S.args = args.slice(); S.env['0'] = name; args.slice(0, 9).forEach((a, i) => { S.env[String(i + 1)] = a; });
    S.env['#'] = String(args.length); S.env['@'] = args.join(' ');
    return keep;
  }
  function restoreArgs(keep) { S.args = keep.args; Object.entries(keep.env).forEach(([k, v]) => { if (v == null) delete S.env[k]; else S.env[k] = v; }); }
  function callFn(name, args) {
    const out = [], keep = setArgs(name, args), prev = CUR;
    CUR = Object.assign({}, prev, { fn: prev.fn + 1, loop: 0 });
    try { run(S.fns[name], out); }
    catch (x) { if (x && x.ret != null) { S.err = x.ret !== 0; S.exitCode = x.ret; } else throw x; }
    finally { CUR = prev; restoreArgs(keep); }
    return out.join('\n');
  }

  OT.bash = function (world, line) {
    S = world; CUR = { script: 0, loop: 0, fn: 0, depth: 0 };
    const out = [];
    try { runSrc(line, out); }
    catch (x) { if (!(x && (x.ret != null || x.exit != null))) throw x; }
    S.sudo = false;
    if (out.includes('\x1bCLEAR')) return '\x1bCLEAR';
    const ed = out.find(x => /^\x1bEDIT:/.test(x)); if (ed) return ed;
    return out.filter(x => x !== '').join('\n');
  };
  OT.bindBash = w => { S = w; };
  /* 页面编辑器（vi / nano）读写文件 */
  OT.editLoad = (world, path) => { S = world; const f = F(path); return f && !f.d ? f.c : ''; };
  OT.editSave = (world, path, text, asRoot) => {
    S = world; S.sudo = !!asRoot; S.err = false;
    const r = writeFile(path, text.endsWith('\n') || !text ? text : text + '\n');
    S.sudo = false;
    if (r) return { err: r.replace(/^bash: /, '') + (asRoot ? '' : '\n' + NOTE('没有写权限。改系统文件要用 sudo vi 文件名')) };
    return { msg: `"${path}" ${text.split('\n').filter((l, i, a) => i < a.length - 1 || l).length}L, ${new TextEncoder().encode(text).length}B written` };
  };
  OT.bashCommands = () => Object.keys(C);
  OT.bashComplete = function (world, word, first) {
    S = world;
    if (first) return Object.keys(C).filter(c => c.startsWith(word) && c.length > 1).sort();
    const dirPart = word.includes('/') ? word.slice(0, word.lastIndexOf('/') + 1) : '';
    const ap = rp(dirPart || '.');
    if (!F(ap) || !F(ap).d) return [];
    const pre = word.slice(dirPart.length);
    return kids(ap).filter(k => base(k).startsWith(pre) && (pre[0] === '.' || base(k)[0] !== '.')).map(k => dirPart + base(k) + (F(k).d ? '/' : ''));
  };
  OT.prompt = function (world) {
    S = world;
    const u = S.user, h = 'web-01';
    const short = S.cwd === home() ? '~' : S.cwd.startsWith(home() + '/') ? '~' + S.cwd.slice(home().length) : S.cwd;
    const sign = u === 'root' ? '#' : '$';
    return S.d.fam === 'deb' ? `${u}@${h}:${short}${sign} ` : `[${u}@${h} ${short === '~' ? '~' : base(S.cwd)}]${sign} `;
  };
})(typeof window !== 'undefined' ? window : globalThis);
