/* 训练内容：模块、关卡、售前场景题、概念卡、端口表 */
(function (G) {
  const OT = G.OT;
  const R = (...res) => l => res.every(r => r.test(l));
  const fwCmd = d => (d.fw === 'ufw' ? 'sudo ufw allow 80/tcp' : 'sudo firewall-cmd --permanent --add-service=http && sudo firewall-cmd --reload');

  OT.MODULES = [
    {
      id: 'linux', name: 'Linux 基础与文件', lv: 1, sh: 'bash',
      k: ['pwd', 'ls -la', 'cd', 'cat', 'find / -name', 'cp', 'mkdir -p'],
      tasks: [
        { t: '我在哪', d: '刚 SSH 登录到客户的 Web 服务器 web-01。先确认自己当前在哪个目录。', h: '“print working directory”的缩写。', a: 'pwd', e: 'pwd 显示当前所在的绝对路径。登录后默认在家目录，普通用户是 /home/用户名，root 是 /root。提示符里的 ~ 也代表家目录。', ck: R(/^pwd$/) },
        { t: '看清目录里有什么', d: '列出家目录下的所有文件，包括隐藏文件，并显示权限、属主、大小。', h: 'ls 加两个参数：-l 长格式，-a 显示隐藏文件。', a: 'ls -la', e: 'ls -l 每列依次是：权限、链接数、属主、属组、大小、修改时间、文件名。以 . 开头的是隐藏文件，比如 .bashrc。加 -h 会把大小显示成 K/M/G。', ck: (l) => /^ls\b/.test(l) && /-\w*a/.test(l) && /-\w*l/.test(l) },
        { t: '进入日志目录', d: '系统和应用日志一般放在 /var/log。切换到这个目录。', h: 'cd 后面跟目录的绝对路径。', a: 'cd /var/log', e: 'cd 绝对路径（以 / 开头）在哪都能用；cd .. 回上一级，cd ~ 或单独 cd 回家目录，cd - 回到上一次所在目录。', ck: (l, S) => S.cwd === '/var/log' },
        { t: '确认操作系统版本', d: '客户问服务器是什么系统、什么版本。查出来。', h: '系统信息写在 /etc 下一个叫 os-release 的文件里。', a: 'cat /etc/os-release', e: '/etc/os-release 是各发行版通用的版本文件。也可以用 hostnamectl 或 uname -a（看内核和 CPU 架构）。信创环境常见 aarch64，表示 ARM 架构的鲲鹏、飞腾 CPU，安装包要选 ARM 版本。', ck: l => /os-release|hostnamectl|kylin-release|redhat-release/.test(l) },
        { t: '找到配置文件', d: '客户说网站配置在 nginx 里，但不知道文件名。在 /etc 下找名为 app.conf 的文件。', h: 'find 起始目录 -name 文件名', a: 'find /etc -name app.conf', e: 'find 按条件递归查找。-name 区分大小写，-iname 不区分，可用通配符如 "*.conf"（要加引号）。全盘查找 find / -name xxx 会很慢，尽量缩小起始目录。', ck: l => /^(sudo\s+)?find\s+\S+.*-i?name/.test(l) },
        { t: '改配置前先备份', d: '要调整 nginx 主配置前，先把 /etc/nginx/nginx.conf 复制到家目录的 backup 文件夹。', h: 'cp 源文件 目标目录/', a: 'cp /etc/nginx/nginx.conf ~/backup/', e: '改任何配置前先备份是运维铁律。常见写法还有 cp nginx.conf nginx.conf.bak.$(date +%F)，带上日期方便回滚。复制目录要加 -r。', ck: (l, S) => !!S.fs['/home/ops/backup/nginx.conf'] },
        { t: '建 POC 工作目录', d: '为这次 POC 建目录 /data/poc/logs（多级目录一次建好）。', h: 'mkdir 加 -p 自动创建中间目录；/data 属于 root。', a: 'sudo mkdir -p /data/poc/logs', e: 'mkdir -p 可以一次建多级目录，目录已存在也不报错。/data 属于 root，普通用户要加 sudo。遇到 Permission denied 先用 ls -ld 目录 看属主和权限。', ck: (l, S) => !!S.fs['/data/poc/logs'] }
      ]
    },
    {
      id: 'text', name: '文本处理与日志', lv: 1, sh: 'bash',
      k: ['tail -n', 'tail -f', 'grep -i/-n/-c', 'wc -l', 'awk', 'sort | uniq -c', 'journalctl -u'],
      tasks: [
        { t: '看最新的错误日志', d: '查看 nginx 错误日志 /var/log/nginx/error.log 的最后 10 行。', h: 'tail 默认就显示最后 10 行，也可以 -n 指定行数。', a: 'tail -n 10 /var/log/nginx/error.log', e: 'tail 看文件末尾，head 看开头。日志最新内容在最后，所以排障第一步通常是 tail。大文件不要用 cat 整个打出来。', ck: R(/^(sudo\s+)?tail\b.*error\.log/) },
        { t: '实时跟踪日志', d: '让客户在浏览器操作一下，同时实时观察应用日志 /var/log/app/app.log 的新内容。', h: 'tail 有个“跟随”参数。', a: 'tail -f /var/log/app/app.log', e: 'tail -f 会一直输出新写入的内容，适合边复现边看日志，按 Ctrl+C 退出。日志会被轮转切割时用 -F 更稳。', ck: R(/^(sudo\s+)?tail\b.*-[fF]/, /app\.log/) },
        { t: '过滤出错误', d: '在 /var/log/app/app.log 里找出所有包含 ERROR 的行。', h: 'grep 关键字 文件', a: 'grep ERROR /var/log/app/app.log', e: 'grep 按关键字过滤行。常用参数：-i 忽略大小写、-n 显示行号、-v 反向排除、-c 只统计行数、-r 递归搜目录、-A3/-B3 显示前后几行上下文。', ck: R(/^(sudo\s+)?grep\b/i, /error/i, /app\.log/) },
        { t: '统计暴力破解次数', d: '安全部门问：今天 SSH 登录失败了多少次？统计系统认证日志里 “Failed password” 出现的行数。红帽系是 /var/log/secure，Ubuntu 是 /var/log/auth.log。', h: 'grep -c 统计次数；这个文件只有 root 能读。', a: d => `sudo grep -c "Failed password" ${d.auth}`, e: 'grep -c 直接给出匹配行数，等价于 grep ... | wc -l。认证日志权限是 600，普通用户读会 Permission denied，要加 sudo。日志里能看到攻击来源 IP，可以建议客户加白名单或 fail2ban。', ck: l => /failed password/i.test(l) && /(secure|auth\.log)/.test(l) && (/-\w*c\b|-c\s/.test(l) || /wc\s+-l/.test(l)) },
        { t: '带行号定位关键字', d: '在 nginx 错误日志里找出包含 bind 的行，并显示行号。', h: 'grep 的 -n 参数。', a: 'grep -n bind /var/log/nginx/error.log', e: '-n 显示行号，方便和同事说“看第几行”。“bind() to 0.0.0.0:80 failed (98: Address already in use)” 的意思是 80 端口已被别的程序占用，后面“进程与服务”模块会处理这个问题。', ck: R(/^(sudo\s+)?grep\b.*-\w*n/, /bind/, /error\.log/) },
        { t: '谁访问最多', d: '网站被频繁访问，找出 /var/log/nginx/access.log 中访问次数最多的前 5 个 IP。', h: '取第 1 列（IP）→ 排序 → 去重计数 → 按数字倒序 → 取前 5。', a: "awk '{print $1}' /var/log/nginx/access.log | sort | uniq -c | sort -rn | head -5", e: '这是最经典的管道组合：awk 取列，sort 排序，uniq -c 统计相邻重复行（所以前面必须先 sort），sort -rn 按数字倒序，head 取前几行。结果里 45.155.205.17 在扫 /wp-login.php、/.env，是外网扫描器。', ck: R(/access\.log/, /uniq\s+-c/) },
        { t: '看服务日志', d: '用 systemd 的日志工具查看 nginx 服务最近 20 条日志。', h: 'journalctl -u 服务名 -n 条数', a: 'journalctl -u nginx -n 20', e: 'systemd 管理的服务日志都在 journal 里。常用：-u 指定服务，-n 条数，-f 实时跟踪，--since "1 hour ago" 按时间，-p err 只看错误，-xe 看最近的错误详情。', ck: R(/^(sudo\s+)?journalctl\b/, /-u\s*nginx/) }
      ]
    },
    {
      id: 'perm', name: '用户与权限', lv: 1, sh: 'bash',
      k: ['whoami', 'id', 'ls -l', 'chmod +x', 'chown', 'sudo', 'useradd'],
      tasks: [
        { t: '我是谁，有什么权限', d: '确认当前登录用户，以及它属于哪些组（能不能用 sudo）。', h: '一个命令同时显示用户 ID 和所属组。', a: 'id', e: 'id 显示 uid、gid 和所属组。红帽系在 wheel 组、Ubuntu 在 sudo 组的用户可以使用 sudo。在 docker 组可以不加 sudo 直接用 docker。whoami 只显示用户名。', ck: R(/^(id|whoami|groups)\b/) },
        { t: '读懂权限', d: '查看家目录里 deploy.sh 的详细权限信息。', h: 'ls -l 文件名', a: 'ls -l ~/deploy.sh', e: '-rw-r--r-- 分四段：第 1 位是类型（- 文件，d 目录），然后每 3 位一组，分别是属主、属组、其他人的读(r)写(w)执行(x)权限。这里没有 x，所以脚本不能直接执行。数字表示法：r=4 w=2 x=1，rwxr-xr-x 就是 755。', ck: R(/^ls\b.*-\w*l/, /deploy\.sh/) },
        { t: '运行部署检查脚本', d: '执行 ./deploy.sh，如果报 Permission denied，就给它加上执行权限再运行。', h: 'chmod +x 文件名', a: 'chmod +x ~/deploy.sh && ~/deploy.sh', e: 'chmod +x 给所有人加执行权限，chmod 755 等价。也可以不改权限直接 bash deploy.sh 运行。脚本拷到服务器上执行失败，十有八九是没执行权限，或者是 Windows 换行符（用 dos2unix 转换）。', ck: (l, S) => !!S.flags.deploy },
        { t: '为 POC 建专用账号', d: '不要让客户用 root。创建一个名为 poc 的用户。', h: '创建用户需要 root 权限。', a: 'sudo useradd poc', e: 'useradd 创建用户，再用 passwd poc 设置密码。Ubuntu 上 adduser 是交互式的更友好版本。给用户 sudo 权限：红帽系加入 wheel 组（usermod -aG wheel poc），Ubuntu 加入 sudo 组。', ck: (l, S) => S.users.includes('poc') },
        { t: '修改目录属主', d: '把 /data/poc 目录（及里面的内容）的属主改成 poc 用户。如果目录还不存在，先在第 1 模块第 7 关建好。', h: 'chown -R 用户:组 目录，需要 sudo。', a: 'sudo chown -R poc:poc /data/poc', e: 'chown 改属主，-R 递归到子目录。应用跑不起来、日志写不进去，常见原因就是目录属主不对。改之前用 ls -ld 看一下当前属主。', ck: (l, S) => S.fs['/data/poc'] && S.fs['/data/poc'].o === 'poc' },
        { t: '切换到 root', d: '需要连续执行很多管理命令时，切换成 root 身份；确认后再退回普通用户。', h: 'sudo 加一个参数进入 root 的登录 shell，exit 退出。', a: 'sudo -i', e: 'sudo -i 或 sudo su - 进入 root 环境，提示符变成 #。在 root 下操作要格外小心，做完就 exit 退回。生产环境一般禁止 root 直接 SSH 登录（sshd_config 里的 PermitRootLogin no）。', ck: R(/^sudo\s+(-i|-s|su)\b/) }
      ]
    },
    {
      id: 'proc', name: '进程与服务', lv: 1, sh: 'bash',
      k: ['systemctl status', 'journalctl -u', 'ss -tlnp', 'systemctl stop/start', 'systemctl enable', 'ps aux', 'kill'],
      tasks: [
        { t: '网站打不开，先看服务', d: '客户反馈网站打不开。查看 nginx 服务的状态。', h: 'systemctl status 服务名', a: 'systemctl status nginx', e: '看三行就够：Loaded 行的 enabled/disabled 表示是否开机自启；Active 行是当前状态（active running 正常，failed 启动失败，inactive 已停止）；最下面是最近几行日志。这里显示 failed，日志说 80 端口被占用。', ck: R(/^(sudo\s+)?systemctl\s+status\s+nginx/) },
        { t: '谁占用了 80 端口', d: '日志说 80 端口已被占用。找出是哪个进程占了 80 端口。', h: 'ss -tlnp 列出监听端口和进程，看进程名需要 sudo；也可以用 lsof -i :80。', a: 'sudo ss -tlnp | grep :80', e: 'ss -tlnp：t=TCP，l=只看监听，n=数字显示端口，p=显示进程（看其他用户的进程要 sudo）。结果显示是 httpd（Apache，Ubuntu 上叫 apache2）占着 80，它是以前装的另一个 Web 服务，和 nginx 冲突了。', ck: l => /(ss|netstat|lsof)\b/.test(l) && /80/.test(l) },
        { t: '停掉冲突的服务', d: '和客户确认 Apache 已经不用了。停止它，并取消它的开机自启。', h: 'systemctl stop 和 disable；Apache 在红帽系叫 httpd，Ubuntu 叫 apache2。', a: d => `sudo systemctl stop ${d.apache} && sudo systemctl disable ${d.apache}`, e: 'stop 立即停止，disable 取消开机自启，两步都做才不会重启后又冒出来。也可以 systemctl disable --now 一步完成。停服务前先确认影响，这是变更操作。', ck: (l, S) => !S.procs.some(p => p.svc === S.d.apache) },
        { t: '启动 nginx', d: '端口腾出来了，启动 nginx，并确认状态是 active (running)。', h: 'sudo systemctl start 服务名', a: 'sudo systemctl start nginx', e: 'start 启动，restart 重启（会短暂中断），reload 重新加载配置（不中断连接，nginx 改完配置首选）。改 nginx 配置后先 nginx -t 检查语法再 reload。', ck: (l, S) => S.svc.nginx.st === 'active' },
        { t: '设置开机自启', d: 'nginx 的 Loaded 行显示 disabled，服务器重启后它不会自动起来。设置开机自启。', h: 'systemctl enable', a: 'sudo systemctl enable nginx', e: 'enable 是在启动目标里建一个软链接，下次开机自动启动。很多“重启后服务没了”的故障就是忘了 enable。', ck: (l, S) => S.svc.nginx.en },
        { t: '找出最耗 CPU 的进程', d: '客户说服务器很卡。找出 CPU 占用最高的进程。', h: 'top 看实时情况，或 ps aux 按 CPU 排序后取前几行。', a: 'ps aux --sort=-%cpu | head -5', e: 'top 实时刷新，按 P 按 CPU 排序，按 M 按内存排序。ps aux --sort=-%cpu 适合截图发给别人。这里 java（CRM 应用）占 87% CPU，下一步可以看它的日志，或用 jstack 抓线程栈交给研发。', ck: l => /^(top|htop)\b/.test(l) || /ps\b.*--sort/.test(l) || /ps\s+aux.*\|\s*sort/.test(l) },
        { t: '结束卡死的脚本', d: '同步脚本 sync.py（PID 4567）卡住了，持续占用 CPU。结束这个进程。', h: 'kill PID；不行再用 kill -9。', a: 'kill 4567', e: 'kill 默认发 15（TERM）信号，让程序正常退出；kill -9 是强制杀，程序来不及清理，作为最后手段。是谁的进程谁能杀，别人的进程要 sudo。系统服务应该用 systemctl stop，不要直接 kill。', ck: (l, S) => !S.procs.some(p => p.pid === 4567) }
      ]
    },
    {
      id: 'win', name: 'Windows 运维', lv: 1, sh: 'ps',
      k: ['ipconfig /all', 'netstat -ano | findstr', 'tasklist', 'Get-Service', 'Start-Service', 'Test-NetConnection', 'Get-WinEvent'],
      tasks: [
        { t: '查看网卡配置', d: '登录客户的 Windows 应用服务器 WIN-APP01。查看完整的 IP、网关、DNS 配置。', h: 'ipconfig 加一个显示全部的参数。', a: 'ipconfig /all', e: 'ipconfig 看 IP 和网关，/all 还会显示 MAC 地址、DNS 服务器、是否 DHCP。改了 DNS 后常用 ipconfig /flushdns 清缓存。PowerShell 里也可以用 Get-NetIPAddress。', ck: R(/^ipconfig\s+\/all/i) },
        { t: '谁在用 3389 端口', d: '查看远程桌面端口 3389 的连接情况和对应的进程号 PID。', h: 'netstat -ano 列出所有连接和 PID，再用 findstr 过滤。', a: 'netstat -ano | findstr :3389', e: 'netstat -ano：a=所有连接，n=数字显示，o=显示 PID。findstr 相当于 Linux 的 grep。LISTENING 是在监听，ESTABLISHED 是已连接，可以看到是 10.10.20.88 在远程登录。', ck: R(/netstat\s+-ano/i, /3389/) },
        { t: 'PID 对应哪个程序', d: '上一步看到 3389 的 PID 是 1124。查出它是哪个程序、跑的是什么服务。', h: 'tasklist 可以按 PID 过滤，/svc 显示服务名。', a: 'tasklist /svc | findstr 1124', e: 'svchost.exe 是服务宿主进程，一个 svchost 里可能跑多个服务，所以要用 /svc 看具体服务名。这里是 TermService（远程桌面服务）。PowerShell 写法：Get-Process -Id 1124。', ck: l => /(tasklist|get-process)/i.test(l) && /1124/.test(l) },
        { t: '找出停止的服务', d: '客户说网站打不开。列出所有已停止的服务。', h: 'Get-Service 管道给 Where-Object 过滤 Status。', a: 'Get-Service | Where-Object {$_.Status -eq "Stopped"}', e: 'Get-Service 列出所有服务，Where-Object 按条件过滤（$_ 代表每一行）。可以看到 W3SVC（IIS 网站服务）是 Stopped。CMD 写法是 sc query 或 net start。', ck: l => /get-service|gsv/i.test(l) && (/stopped|w3svc/i.test(l)) },
        { t: '从事件日志找原因', d: '查看系统事件日志里最近 10 条记录，找 W3SVC 停止的原因。', h: 'Get-WinEvent -LogName System -MaxEvents 10', a: 'Get-WinEvent -LogName System -MaxEvents 10', e: '事件日志相当于 Linux 的 journalctl。这里看到两条关键信息：W3SVC 意外终止了 3 次，以及 C 盘空间快满了。图形界面是 eventvwr.msc（事件查看器）。只看错误：Get-EventLog -LogName System -EntryType Error -Newest 10。', ck: R(/get-(winevent|eventlog)/i, /system/i) },
        { t: '启动 IIS 服务', d: '先启动 W3SVC 恢复网站，磁盘空间问题之后再处理。', h: 'Start-Service 服务名', a: 'Start-Service W3SVC', e: 'Start-Service / Stop-Service / Restart-Service 管理服务，需要以管理员身份运行 PowerShell。CMD 写法是 net start W3SVC。启动后可以用 netstat -ano | findstr :80 确认端口在监听。', ck: (l, S) => S.win.svc.W3SVC === 'Running' },
        { t: '从 Windows 测试 Linux 服务端口', d: '测试能否从这台 Windows 连通 web-01（10.10.20.15）的 80 端口。如果失败，回到 Linux 模块修好 nginx 和防火墙后再测一次。', h: 'Test-NetConnection 主机 -Port 端口（简写 tnc）', a: 'Test-NetConnection 10.10.20.15 -Port 80', e: 'Test-NetConnection 是 Windows 上测 TCP 端口的标准方法，看 TcpTestSucceeded 是 True 还是 False。ping 通不代表端口通，端口不通常见原因：服务没起、只监听在 127.0.0.1、防火墙或安全组没放行。', ck: l => /(test-netconnection|tnc)/i.test(l) && /-port/i.test(l) },
        { t: '查磁盘空间', d: '事件日志提示 C 盘快满了。查看各磁盘的使用情况。', h: 'Get-PSDrive 或 Get-Volume', a: 'Get-PSDrive', e: 'Get-PSDrive 显示各盘已用和可用空间，Get-Volume 显示更详细的卷信息。C 盘只剩 1.6 GB，IIS 日志（C:\\inetpub\\logs）和 Windows 更新缓存常常是元凶，建议把日志目录迁到 D 盘并定期清理。', ck: R(/get-(psdrive|volume)|gdr/i) }
      ]
    },
    {
      id: 'disk', name: '磁盘与系统资源', lv: 2, sh: 'bash',
      k: ['df -h', 'du -sh *', 'find -size +1G', 'free -h', 'uptime', 'lsblk', 'lscpu'],
      tasks: [
        { t: '磁盘还剩多少', d: '应用写日志报错 No space left on device。查看各分区使用率。', h: 'df 加 -h 以 G/M 显示。', a: 'df -h', e: 'df -h 看每个挂载点的大小、已用、可用、使用率。根分区 / 已经 94%，超过 90% 就要处理了。也要注意 df -i 看 inode，小文件太多时空间没满也会写不进去。', ck: R(/^(sudo\s+)?df\b/) },
        { t: '哪个目录最大', d: '找出 /var/log 下各个文件和目录分别占了多少空间。', h: 'du -sh 路径/*', a: 'du -sh /var/log/*', e: 'du -s 汇总，-h 易读。常配合排序：du -sh /var/* | sort -rh | head。也可以 du -h --max-depth=1 / 逐层往下找。', ck: R(/^(sudo\s+)?du\b/) },
        { t: '找出大文件', d: '在整个系统中找出大于 1G 的文件。', h: 'find / -size +1G，有些目录需要 sudo。', a: 'sudo find / -size +1G', e: 'find -size +1G 找大于 1G 的文件（+100M 找大于 100M）。结果里有两个旧的归档日志、一个数据库备份、一个程序崩溃产生的 core 文件，都是清理候选。', ck: R(/find\b.*-size\s+\+/) },
        { t: '安全地释放空间', d: '和客户确认 12 月 1 日的归档日志已经备份过了。删除 /var/log/app/app.log.2026-12-01，然后用 df -h 确认空间变化。', h: '删除需要对目录有写权限。', a: 'sudo rm /var/log/app/app.log.2026-12-01', e: '只删确认过的旧归档文件。正在写入的日志不要 rm（进程还占着文件，空间不会释放），要用 > 文件名 清空。长期方案是配置 logrotate 自动轮转和压缩。rm 没有回收站，删除前再看一眼路径。', ck: (l, S) => !S.fs['/var/log/app/app.log.2026-12-01'] },
        { t: '内存够不够', d: '查看内存和 swap 的使用情况。', h: 'free 加 -h。', a: 'free -h', e: '重点看 available（可用内存），不是 free。Linux 会把空闲内存用作缓存（buff/cache），需要时自动释放。swap 用得多说明物理内存真的不够了。', ck: R(/^free\b/) },
        { t: '系统负载高不高', d: '查看系统已运行多长时间和平均负载。', h: '一个很短的命令。', a: 'uptime', e: 'load average 三个数分别是 1、5、15 分钟的平均负载。经验值：超过 CPU 核数（nproc 查看，这里是 4）说明排队严重。3.86 已接近 4 核满载。', ck: R(/^(uptime|w|top)\b/) },
        { t: '看看有哪些磁盘', d: '客户说给服务器加了一块 100G 的新盘。确认系统能不能看到它。', h: 'lsblk 列出块设备。', a: 'lsblk', e: 'lsblk 以树状显示磁盘和分区。sdc 没有分区也没有挂载点，说明新盘已识别但还没用。后续步骤是分区（或直接做 LVM）、格式化 mkfs.xfs、挂载 mount、写入 /etc/fstab 实现开机自动挂载。', ck: R(/^(sudo\s+)?(lsblk|fdisk\s+-l)/) },
        { t: '确认 CPU 架构', d: '客户问你们的安装包用 x86 还是 ARM 版本。查看 CPU 架构。', h: 'lscpu 或 uname -m', a: 'lscpu', e: 'Architecture 显示 x86_64 是 Intel/AMD/海光/兆芯，aarch64 是 ARM（鲲鹏、飞腾）。信创项目第一步就要确认架构，安装包和 Docker 镜像都要对应。可以在右上角切换到麒麟环境对比一下。', ck: l => /^(lscpu|uname\s+-[am]|arch|hostnamectl)/.test(l) }
      ]
    },
    {
      id: 'net', name: '网络排障', lv: 2, sh: 'bash',
      k: ['ip a', 'ip route', 'ping -c 4', 'nc -zv', 'curl -I', 'dig', 'traceroute', 'firewall-cmd / ufw'],
      tasks: [
        { t: '本机 IP 是多少', d: '查看本机的网卡和 IP 地址。', h: 'ip 命令的 address 子命令，可以简写。', a: 'ip a', e: 'ip a（ip addr）看所有网卡和 IP。inet 后面是 IPv4 地址和掩码位数，/24 即 255.255.255.0。新系统没有 ifconfig，要装 net-tools 才有。docker0 是 Docker 建的虚拟网桥。', ck: R(/^(ip\s+(-\w+\s+)?a(ddr|ddress)?\b|ifconfig|hostname\s+-I)/) },
        { t: '网关是哪个', d: '查看路由表，确认默认网关。', h: 'ip route', a: 'ip route', e: 'default via 10.10.20.1 就是默认网关，所有非本网段的流量都发给它。网关配错或缺失，表现为本网段能通、跨网段全不通。', ck: R(/^(ip\s+r(oute)?\b|route\s+-n)/) },
        { t: '网关通不通', d: 'ping 网关 10.10.20.1，发 4 个包。', h: 'ping -c 次数 地址', a: 'ping -c 4 10.10.20.1', e: 'Linux 的 ping 默认不停，-c 指定次数（Windows 默认 4 次）。看丢包率和延迟：局域网应在 1ms 内。注意很多服务器和防火墙会禁 ping，ping 不通不一定是网络断了。', ck: R(/^ping\b/, /10\.10\.20\.1\b/) },
        { t: '测数据库端口', d: '应用连不上数据库。测试本机到 db.corp.local（10.10.30.20）的 3306 端口是否通。', h: 'nc -zv 主机 端口，或 telnet 主机 端口。', a: 'nc -zv 10.10.30.20 3306', e: 'ping 测的是 ICMP，不能说明端口通。测 TCP 端口用 nc -zv（z 只探测不发数据，v 显示详细信息）或 telnet。结果三种：Connected 通；Connection refused 主机可达但端口没服务；TIMEOUT 被防火墙丢弃或路由不通。', ck: l => /(nc|ncat|telnet|curl)\b/.test(l) && /(10\.10\.30\.20|db\.corp\.local)/.test(l) && /3306/.test(l) },
        { t: '本机测 HTTP', d: '在服务器本机用 curl 测应用的健康检查接口 http://localhost:8080/health。', h: 'curl 地址', a: 'curl http://localhost:8080/health', e: '“由内向外”排查：先在服务器本机 curl，本机都不通就是应用问题；本机通、外部不通，就查防火墙和网络。curl -I 只看响应头，-v 看完整的连接过程，-w "%{time_total}" 看耗时。', ck: R(/^curl\b/, /(localhost|127\.0\.0\.1|10\.10\.20\.15)/) },
        { t: '域名解析对不对', d: '查询域名 crm.corp.local 解析到哪个 IP。', h: 'dig 域名 或 nslookup 域名', a: 'dig crm.corp.local', e: 'dig 看 status（NOERROR 正常，NXDOMAIN 域名不存在）、ANSWER 里的 IP、SERVER 是哪台 DNS 服务器回答的。注意 dig 和 nslookup 直接查 DNS，不看 /etc/hosts；而 ping 和 curl 会先查 hosts。“IP 能访问、域名不行”优先查这里。', ck: l => /^(dig|nslookup|host)\b/.test(l) && /crm\.corp\.local/.test(l) },
        { t: '断在哪一跳', d: '备份同步一直超时。追踪到备份机 10.10.40.50 的路由，看看断在哪里。', h: 'traceroute 地址', a: 'traceroute 10.10.40.50', e: 'traceroute 显示经过的每一跳。到 fw-core（10.10.0.2）之后全是 * * *，说明包在核心防火墙之后被丢了。可以把截图发给客户网络组，请他们放行 10.10.20.15 到 10.10.40.50 的 22 端口。Windows 对应 tracert。', ck: R(/^(traceroute|tracepath|mtr)\b/, /(10\.10\.40\.50|backup)/) },
        { t: '看防火墙规则', d: '外部访问 80 端口不通。查看本机防火墙放行了哪些服务和端口。', h: d => d.fw === 'ufw' ? 'Ubuntu 用 sudo ufw status' : '红帽系/麒麟用 sudo firewall-cmd --list-all', a: d => (d.fw === 'ufw' ? 'sudo ufw status' : 'sudo firewall-cmd --list-all'), e: '红帽系和麒麟默认用 firewalld，Ubuntu 用 ufw，底层都是 iptables/nftables。这里只放行了 ssh 和 8080，没有 80，所以外部访问 nginx 会被挡。云服务器还要另外检查安全组。', ck: l => /firewall-cmd\b.*--list/.test(l) || /ufw\s+status/.test(l) || /iptables\s+-[nL]/.test(l) },
        { t: '放行 HTTP', d: '在本机防火墙放行 80 端口（HTTP），并让它永久生效。', h: d => d.fw === 'ufw' ? 'sudo ufw allow 80/tcp' : 'firewall-cmd 加 --permanent 写永久规则，再 --reload 生效。', a: fwCmd, e: 'firewalld 不加 --permanent 只是临时生效、重启丢失；加了 --permanent 要 --reload 才生效，两步缺一不可。ufw allow 立即生效且永久。放行后可以回到 Windows 模块用 Test-NetConnection 验证。', ck: (l, S) => S.fw.rt.some(x => /^(http|80\/tcp)$/.test(x)) }
      ]
    },
    {
      id: 'pkg', name: '软件包与 Shell 技巧', lv: 2, sh: 'bash',
      k: ['dnf/yum install', 'apt install', 'rpm -qa / dpkg -l', 'tar -czf', 'crontab -l', 'echo $PATH', 'history'],
      tasks: [
        { t: '软件装了没有', d: '查询本机是否安装了 nginx，以及版本。可以在右上角切换发行版，对比两种写法。', h: d => d.fam === 'deb' ? 'Debian 系：dpkg -l | grep nginx' : '红帽系：rpm -qa | grep nginx', a: d => (d.fam === 'deb' ? 'dpkg -l | grep nginx' : 'rpm -qa | grep nginx'), e: '红帽系（Rocky/CentOS/RHEL/麒麟）用 rpm 包，dnf/yum 管理；Debian 系（Ubuntu/Debian/统信桌面版）用 deb 包，apt 管理。查询：rpm -qa | grep 名称、dpkg -l | grep 名称；也可以 nginx -v 看版本。', ck: l => /(rpm\s+-q|dpkg\s+-[ls]|dnf\s+list|yum\s+list|apt\s+list)/.test(l) && /nginx/.test(l) },
        { t: '安装 telnet', d: '本机没有 telnet（试一下 telnet 10.10.30.20 3306 会提示找不到）。用包管理器安装它。', h: d => d.pm === 'apt' ? 'sudo apt install -y telnet' : 'sudo dnf install -y telnet（老系统用 yum）', a: d => `sudo ${d.pm} install -y telnet`, e: '-y 自动确认。apt 安装前通常先 apt update 刷新软件源。客户内网无法联网时，常用方案：内网镜像源、提前下载 rpm/deb 离线包（dnf download --resolve 可以连依赖一起下）、或者用 Docker 镜像 save/load 交付。', ck: (l, S) => !!S.pkgs.telnet },
        { t: '打包配置留档', d: '把 /etc/nginx 整个目录打包压缩成 /tmp/nginx-conf.tar.gz，方便发给研发分析。', h: 'tar -czf 输出文件 要打包的目录', a: 'tar -czf /tmp/nginx-conf.tar.gz /etc/nginx', e: 'tar 参数：c 创建，x 解压，t 查看内容，z 用 gzip 压缩，f 指定文件名，v 显示过程。记法：打包 czf，解包 xzf，看包 tzf。解压到指定目录加 -C 目录。', ck: (l, S) => Object.keys(S.fs).some(k => /\.tar(\.gz)?$|\.tgz$/.test(k)) },
        { t: '有哪些定时任务', d: '备份脚本每晚自动跑。查看当前用户的定时任务。', h: 'crontab -l', a: 'crontab -l', e: 'cron 格式：分 时 日 月 周 命令。*/5 * * * * 表示每 5 分钟，0 2 * * * 表示每天凌晨 2 点。系统级定时任务还在 /etc/crontab 和 /etc/cron.d/。', ck: R(/^(sudo\s+)?crontab\s+-l/) },
        { t: '命令为什么找不到', d: '查看 PATH 环境变量，理解系统去哪些目录找命令。', h: 'echo $变量名', a: 'echo $PATH', e: 'PATH 是冒号分隔的目录列表，输入命令时系统按顺序在这些目录里找。装了软件却提示 command not found，常见原因是安装目录不在 PATH 里，可以用绝对路径运行，或在 ~/.bashrc 里 export PATH=$PATH:/新目录。', ck: R(/^echo\s+\$\{?PATH/) },
        { t: '翻找之前执行过的命令', d: '想不起来之前怎么重启服务的了。从历史命令里找出所有包含 systemctl 的命令。', h: 'history 配合 grep。', a: 'history | grep systemctl', e: 'history 列出执行过的命令，配合 grep 过滤。按 Ctrl+R 可以交互式搜索历史，!编号 可以重新执行某条历史命令。排障时把关键操作记下来，方便写报告。', ck: R(/^history\b/) },
        { t: '把结果保存到文件', d: '把当前监听端口列表保存到 /tmp/ports.txt，方便发给客户。', h: '用 > 把命令输出重定向到文件。', a: 'ss -tln > /tmp/ports.txt', e: '> 覆盖写入，>> 追加写入，2>&1 把错误输出也合并进去，| tee 文件 同时显示在屏幕和写入文件。写入前确认文件名，> 会直接覆盖原内容。', ck: (l, S) => !!S.fs['/tmp/ports.txt'] }
      ]
    },
    {
      id: 'script', name: 'Shell 脚本基础', lv: 2, sh: 'bash',
      k: ['变量=值', '$?', '$(命令)', 'if [ ]; then; fi', 'for ... do ... done', '$1 ${1:-默认}', 'sed -i', 'chmod +x'],
      tasks: [
        { t: '定义并使用变量', d: '巡检脚本里经常要复用服务名。定义变量 APP，值为 nginx，再用 echo 把它打印出来。', h: '变量名=值（等号两边不能有空格），用 $变量名 取值；两条命令可以用 ; 写在一行。', a: 'APP=nginx; echo "要检查的服务是 $APP"', e: 'Shell 变量赋值时等号两边不能有空格，APP = nginx 会被当成执行一个叫 APP 的命令。取值用 $APP 或 ${APP}，后者在变量后面紧跟文字时必须用，比如 ${APP}_log。字符串里有变量要用双引号，单引号里的 $ 不会被替换。', ck: (l, S) => !!S.env.APP && /\$\{?APP\b/.test(l) },
        { t: '上一条命令成功了吗', d: '脚本要根据命令成败决定下一步。检查 nginx 是否在运行，并打印这条命令的退出码。', h: '$? 保存上一条命令的退出码，0 表示成功。', a: 'systemctl is-active nginx; echo $?', e: '每条命令结束都会返回一个退出码：0 表示成功，非 0 表示失败。$? 只保存“上一条”命令的结果，中间插一条别的命令就变了。&& 是“前面成功才执行”，|| 是“前面失败才执行”，都是靠退出码判断的。', ck: R(/\$\?/) },
        { t: '备份文件名带上日期', d: '改配置前备份，要求备份文件名带当天日期：把 /etc/nginx/nginx.conf 复制到 ~/backup/，命名为 nginx.conf.年-月-日。', h: '$(命令) 会被替换成命令的输出；date +%F 输出 2026-12-12 这种格式。', a: 'cp /etc/nginx/nginx.conf ~/backup/nginx.conf.$(date +%F)', e: '$(命令) 叫命令替换，先执行括号里的命令，再把输出放回原处。老脚本里的反引号 `命令` 作用一样。date 常用格式：+%F 是 年-月-日，+%T 是 时:分:秒，+%Y%m%d%H%M 适合拼文件名。', ck: (l, S) => Object.keys(S.fs).some(k => /^\/home\/ops\/backup\/nginx\.conf\.\d{4}-?\d\d-?\d\d/.test(k)) },
        { t: '条件判断', d: '写一个判断：如果 /etc/nginx/nginx.conf 存在就输出“配置存在”，否则输出“配置丢失”。在终端里写成一行。', h: 'if [ -f 文件 ]; then 命令; else 命令; fi —— [ ] 里面两边都要有空格。', a: 'if [ -f /etc/nginx/nginx.conf ]; then echo "配置存在"; else echo "配置丢失"; fi', e: '[ ] 其实是 test 命令，所以方括号两边必须有空格。常用判断：-f 文件存在、-d 目录存在、-z 字符串为空、= 字符串相等；数字比较用 -eq（等于）-ne -gt（大于）-ge -lt（小于）-le。在脚本文件里一般分多行写，then、else、fi 各占一行。', ck: l => /^if\s/.test(l) && /\bfi$/.test(l) && /\[|test\s/.test(l) },
        { t: '批量探测主机', d: '客户给了三台机器 10.10.30.20、10.10.30.21、10.10.40.50，用 for 循环逐个 ping 一次，通的打印“通”，不通的打印“不通”。', h: 'for 变量 in 列表; do 命令; done；ping -c 1 只发一个包，> /dev/null 丢掉输出，再用 && 和 || 判断。', a: 'for ip in 10.10.30.20 10.10.30.21 10.10.40.50; do ping -c 1 $ip > /dev/null && echo "$ip 通" || echo "$ip 不通"; done', e: 'for 循环把列表里的每一项依次赋给变量。列表可以直接写，也可以是 $(cat hosts.txt) 或 $(seq 1 10)。> /dev/null 把输出丢掉只保留退出码。结果：10.10.40.50 是备份机，ping 不通，可以接着用 traceroute 看断在哪一跳。', ck: l => /^for\s/.test(l) && /\bdone$/.test(l) },
        { t: '读懂一个巡检脚本', d: '同事留下了磁盘巡检脚本 ~/scripts/check_disk.sh。先看看它的内容。', h: 'cat 文件', a: 'cat ~/scripts/check_disk.sh', e: '逐行看：第一行 #!/bin/bash 指定用 bash 执行；# 开头是注释；THRESHOLD=${1:-90} 表示取第 1 个参数，没传就用 90；for 循环遍历挂载点，$(df ... | awk ... | tr ...) 取出使用率数字，if 比较是否超过阈值。读别人的脚本是运维日常，先看懂再执行。', ck: l => /check_disk\.sh/.test(l) && /^(sudo\s+)?(cat|less|more|head|vi|vim|nano|bat)\b/.test(l) },
        { t: '运行脚本并传参数', d: '用 80% 作为告警阈值运行这个巡检脚本。', h: 'bash 脚本路径 参数，参数在脚本里用 $1 取。', a: 'bash ~/scripts/check_disk.sh 80', e: '脚本参数依次是 $1 $2 $3……，$# 是参数个数，$@ 是全部参数，$0 是脚本名。${1:-90} 的意思是“$1 为空就用 90”，给参数设默认值很常用。根分区 94% 已经超过阈值，下一步回到“磁盘与系统资源”模块找大文件。', ck: (l, S) => !!(S.flags.lastScript && /check_disk\.sh$/.test(S.flags.lastScript.p) && S.flags.lastScript.args.length) },
        { t: '用 sed 改默认值', d: '把脚本里的默认阈值从 90 改成 85，不打开编辑器，用一条命令直接修改文件。', h: "sed -i 's/旧内容/新内容/' 文件；脚本里写的是 ${1:-90}。", a: "sed -i 's/:-90/:-85/' ~/scripts/check_disk.sh", e: "sed 's/旧/新/' 替换每行第一处匹配，末尾加 g 替换全部。不加 -i 只把结果打印出来，不改文件，适合先预览；确认无误再加 -i 写回。更稳的做法是 sed -i.bak，会先自动备份成 .bak 文件。批量改配置里的 IP、端口经常用它。", ck: (l, S) => /\{1:-85\}/.test((S.fs['/home/ops/scripts/check_disk.sh'] || {}).c || '') },
        { t: '写一个自己的脚本', d: '新建脚本 ~/check_web.sh，内容是检查 nginx 是否运行（systemctl is-active nginx），然后加上执行权限并运行它。可以用 vi ~/check_web.sh 在编辑器里写，也可以用 printf 一行写入。', h: "第一行写 #!/bin/bash；写完 chmod +x，再用 ./ 或完整路径执行。", a: "printf '#!/bin/bash\\nsystemctl is-active nginx\\n' > ~/check_web.sh && chmod +x ~/check_web.sh && ~/check_web.sh", e: '写脚本三步：写内容（首行 #!/bin/bash）、chmod +x 加执行权限、./脚本名 运行。真实环境多用 vim：i 进入编辑，Esc 退出编辑，:wq 保存退出。这个脚本可以放进 crontab 每 5 分钟跑一次，发现 nginx 挂了就告警或自动拉起。', ck: (l, S) => { const f = S.fs['/home/ops/check_web.sh']; return !!(f && /systemctl/.test(f.c) && /x/.test(f.m) && S.flags.scripts && S.flags.scripts['/home/ops/check_web.sh']); } }
      ]
    },
    {
      id: 'sql', name: '数据库基础（SQL）', lv: 2, sh: 'sql',
      k: ['show databases;', 'use 库;', 'show tables;', 'desc 表;', 'select … where', 'group by', 'show processlist;'],
      tasks: [
        { t: '有哪些数据库', d: '已经连上客户的 MySQL。列出所有数据库。', h: 'show databases; 注意分号。', a: 'show databases;', e: 'MySQL 命令要以分号结尾才执行。information_schema、mysql、performance_schema、sys 是系统库，业务库这里是 crm。连接命令：mysql -h 主机 -P 端口 -u 用户 -p。', ck: R(/^show\s+databases/i) },
        { t: '切换到业务库', d: '进入 crm 库。', h: 'use 库名;', a: 'use crm;', e: '不先 use，直接查表会报 ERROR 1046 No database selected。也可以写成 库名.表名，比如 select * from crm.orders。', ck: (l, S) => S.sql.db === 'crm' },
        { t: '看表和表结构', d: '列出 crm 库里有哪些表，再看 orders 表有哪些字段。', h: 'show tables; 然后 desc 表名;', a: 'desc orders;', e: 'desc（describe）显示字段名、类型、是否允许空、键。PRI 是主键，MUL 是普通索引。客户问“你们要建多少张表、字段怎么设计”时，可以用这个快速展示。', ck: R(/^(desc|describe|show\s+columns\s+from)\s+orders/i) },
        { t: '一共多少客户', d: '统计 customers 表有多少条记录。', h: 'select count(*) from 表名;', a: 'select count(*) from customers;', e: 'count(*) 统计行数。大表上 count(*) 可能很慢，生产环境要注意避开业务高峰。', ck: R(/^select\s+count\(\*\)\s+from\s+customers/i) },
        { t: '查出失败的订单', d: '客户说有订单支付失败。查出 orders 表里 status 为 failed 的所有订单。', h: "where 字段='值'，字符串要加引号。", a: "select * from orders where status='failed';", e: "where 条件过滤，字符串用单引号。可以用 and / or 组合多个条件，用 like 'abc%' 模糊匹配。生产库查询尽量加 limit，避免一次拉出几百万行。", ck: R(/^select\b.*from\s+orders\s+where\s+status\s*=\s*['"]failed['"]/i) },
        { t: '各状态订单数', d: '按状态统计订单数量（paid、failed 等各有多少）。', h: 'select 字段, count(*) from 表 group by 字段;', a: 'select status, count(*) from orders group by status;', e: 'group by 分组统计，常和 count、sum、avg 搭配。比如 select status, sum(amount) from orders group by status; 统计各状态的金额。做演示时用它快速说明数据情况。', ck: R(/group\s+by\s+status/i) },
        { t: '金额最大的 5 笔', d: '按金额从大到小，列出前 5 笔订单。', h: 'order by 字段 desc limit 5', a: 'select * from orders order by amount desc limit 5;', e: 'order by 排序，desc 倒序，asc 正序（默认）。limit 限制条数。order by + limit 是看 Top N 的标准写法。', ck: R(/order\s+by\s+amount\s+desc/i, /limit\s+5/i) },
        { t: '连接数是不是满了', d: '应用日志报 “Connection is not available”。查看数据库最大连接数配置，再看当前有哪些连接。', h: "show variables like 'max_connections'; 和 show processlist;", a: 'show processlist;', e: "max_connections 是 151（默认值），当前连接 148，接近上限。processlist 里大量 Sleep 状态连接长时间不释放，还有一个执行了 312 秒的导出查询。处理思路：查应用连接池配置和慢查询，必要时调大 max_connections 或 kill 掉异常连接。", ck: l => /show\s+(full\s+)?processlist/i.test(l) || /max_connections|threads_connected/i.test(l) }
      ]
    },
    {
      id: 'switch', name: '网络设备基础', lv: 2, sh: 'net',
      k: ['show ip int brief', 'show interfaces status', 'show vlan brief', 'show mac address-table', 'show interfaces', 'conf t / no shutdown', 'write'],
      tasks: [
        { t: '设备型号和版本', d: '已 SSH 登录核心交换机 SW-Core。查看设备型号、软件版本和运行时间。', h: '思科 show version，华为 display version。', a: 'show version', e: '思科用 show，华为/H3C 用 display，后面的关键字大多相同。命令可以简写，比如 sh ver。运行时间很长说明很久没重启，也意味着可能很久没升级补丁。', ck: l => /^(sh(ow?)?|dis(play)?)\s+ver/i.test(l) },
        { t: '接口和 IP 一览', d: '查看所有接口的 IP 和 up/down 状态。', h: 'show ip interface brief（可简写 sh ip int br）', a: 'show ip interface brief', e: 'Status 是物理层状态，Protocol 是链路层状态。up/up 正常；down/down 没插线或对端没开；administratively down 是被管理员手动 shutdown 了。这里 Gi0/5 是 administratively down。', ck: l => /^(sh|show|dis|display)\s+ip\s+int\w*\s+br/i.test(l) },
        { t: '端口状态和 VLAN', d: '查看每个端口的描述、状态、所属 VLAN、速率。', h: '思科 show interfaces status；华为 display interface brief。', a: 'show interfaces status', e: 'connected 正常，notconnect 没接线，disabled 被关闭，err-disabled 被安全机制自动关闭（比如环路保护）。Gi0/5 的描述是 POC-Server，就是我们 POC 服务器接的口，状态 disabled。', ck: l => /^(sh|show)\s+int\w*\s+status|^(dis|display)\s+int\w*\s+br/i.test(l) },
        { t: 'VLAN 划分', d: '查看交换机上有哪些 VLAN，每个 VLAN 包含哪些端口。', h: 'show vlan brief / display vlan', a: 'show vlan brief', e: 'VLAN 把一台交换机逻辑上分成多个隔离的网络。这里 VLAN 20 是应用网段（10.10.20.x），VLAN 30 是数据库网段（10.10.30.x），跨 VLAN 通信要经过三层网关。服务器接错 VLAN 会导致配了 IP 也不通。', ck: l => /^(sh|show)\s+vl\w*|^(dis|display)\s+vlan/i.test(l) },
        { t: 'MAC 地址表', d: '查看交换机学习到的 MAC 地址分别在哪个端口。', h: 'show mac address-table / display mac-address', a: 'show mac address-table', e: '交换机靠 MAC 表转发。知道一台服务器的 MAC（Linux 用 ip a 看 link/ether），就能在这里查到它接在哪个端口，这是机房找线的常用方法。', ck: l => /^(sh|show)\s+mac|^(dis|display)\s+mac/i.test(l) },
        { t: '上联口有没有错包', d: '客户反映跨网段访问偶尔卡顿。查看上联口 Gi0/24 的详细统计。', h: 'show interfaces gi0/24', a: 'show interfaces gi0/24', e: '重点看 input errors 和 CRC。CRC 错误持续增长，通常是网线、光模块或光纤问题，会导致丢包和重传，表现为偶发卡顿。建议客户更换光模块或跳线后观察计数是否还涨（可以先 clear counters 清零）。', ck: l => /^(sh|show|dis|display)\s+int\w*\s+g\w*\s*0\/(0\/)?24/i.test(l) },
        { t: '打开 POC 服务器端口', d: '客户已同意。进入配置模式，打开 Gi0/5 端口。', h: '思科：conf t → interface g0/5 → no shutdown。华为：system-view → interface GigabitEthernet0/0/5 → undo shutdown。', a: 'conf t → int g0/5 → no shutdown', e: '思科配置模式层级：用户模式 > → 特权模式 # → 全局配置 (config)# → 接口配置 (config-if)#。exit 退一层，end 直接回特权模式。华为对应 system-view、quit、return。改配置前先 show running-config 留档。', ck: (l, S) => S.net.ports.find(p => p.n === 5).st !== 'disabled' },
        { t: '保存配置', d: '回到特权模式，保存配置，防止交换机重启后丢失。', h: '思科 write（或 copy running-config startup-config）；华为 save。', a: 'end → write memory', e: 'running-config 是内存中正在运行的配置，startup-config 是开机加载的配置。不保存的话设备重启后改动会丢失。这是新手最常踩的坑。', ck: (l, S) => S.net.saved }
      ]
    },
    {
      id: 'virt', name: '云与虚拟化', lv: 2, sh: 'bash',
      k: ['systemd-detect-virt', 'dmidecode -s', 'curl ifconfig.me', 'virsh list --all', 'virsh dominfo', 'virsh start', 'virsh snapshot-create-as', 'virsh domblkinfo'],
      tasks: [
        { t: '这是物理机还是虚拟机', d: '客户问 web-01 是物理服务器还是虚拟机。用一条命令判断。', h: 'systemd 自带一个检测虚拟化的命令：systemd-detect-virt。', a: 'systemd-detect-virt', e: '输出 vmware、kvm、microsoft（Hyper-V）、none（物理机）等。lscpu 里的 Hypervisor vendor 行也能看出来。授权按物理 CPU 计算的软件、需要直通硬件的场景，都要先确认是不是虚拟机。', ck: l => /systemd-detect-virt|virt-what|dmidecode|lscpu/.test(l) },
        { t: '查机器型号和序列号', d: '报修或核对资产时需要机器型号。读取这台机器的产品名称（system-product-name）。', h: 'dmidecode -s 关键字，需要 root 权限。', a: 'sudo dmidecode -s system-product-name', e: 'dmidecode 读取主板 BIOS 里的硬件信息。常用关键字：system-manufacturer 厂商、system-product-name 型号、system-serial-number 序列号（物理机报修要用）。虚拟机上显示 VMware Virtual Platform、KVM 等。', ck: R(/^sudo\s+dmidecode\b/) },
        { t: '服务器的公网出口 IP', d: '对接第三方 API 需要把我们的公网 IP 加到对方白名单。但 ip a 里只有 10.10.20.15 这个内网地址。查出这台机器访问外网时用的公网 IP。', h: '访问一个会回显来源 IP 的网站，例如 curl ifconfig.me。', a: 'curl ifconfig.me', e: '服务器在内网，访问外网时经过防火墙或云上 NAT 网关做地址转换（SNAT），所以网卡上看不到公网 IP。云主机绑定的弹性公网 IP（EIP）也一样不在网卡上。加白名单时要给的是出口 IP，不是内网 IP。', ck: R(/curl\b.*(ifconfig\.me|ip\.sb|cip\.cc|ipinfo\.io|icanhazip|ipip\.net)/) },
        { t: '列出所有虚拟机', d: '客户的业务跑在 KVM 宿主机 kvm-01 上（本机已配置好连接）。列出上面所有虚拟机，包括关机的。', h: 'virsh list 只显示运行中的，要加一个参数。', a: 'virsh list --all', e: 'virsh 是 KVM/libvirt 的命令行管理工具。环境变量 LIBVIRT_DEFAULT_URI=qemu+ssh://root@kvm-01/system 让 virsh 通过 SSH 管理远端宿主机，用 echo $LIBVIRT_DEFAULT_URI 可以看到。国产虚拟化平台（如华为 FusionCompute、深信服、ZStack 等）底层大多也是 KVM。', ck: R(/^(sudo\s+)?virsh\s+list\b.*--all/) },
        { t: '查看虚拟机配置', d: '数据库虚拟机 crm-db-01 性能不够，先查它分配了几个 CPU、多少内存。', h: 'virsh dominfo 虚拟机名', a: 'virsh dominfo crm-db-01', e: 'dominfo 显示状态、vCPU 数、最大/已用内存、是否开机自启（Autostart）。扩容 CPU/内存一般要先关机再改配置（virsh setvcpus / setmaxmem），云平台上叫“变更规格”，通常需要重启。', ck: R(/^(sudo\s+)?virsh\s+dominfo\s+crm-db-01/) },
        { t: '启动关机的虚拟机', d: '测试机 test-02 处于关机状态，客户要用它做 POC。把它启动起来。', h: 'virsh start 虚拟机名', a: 'virsh start test-02', e: 'start 开机，shutdown 正常关机（向系统发关机信号），reboot 重启，destroy 是强制断电（不是删除）。如果希望宿主机重启后自动拉起，用 virsh autostart 虚拟机名。', ck: (l, S) => S.kvm.vms.find(v => v.n === 'test-02').st === 'running' },
        { t: '变更前打快照', d: '今晚要给 crm-db-01 升级数据库版本。升级前先给它打一个名为 before-upgrade 的快照。', h: 'virsh snapshot-create-as 虚拟机名 快照名', a: 'virsh snapshot-create-as crm-db-01 before-upgrade', e: '快照记录虚拟机某一时刻的磁盘（和可选的内存）状态，升级失败可以用 virsh snapshot-revert 回滚。快照不是备份：它和原磁盘在同一个存储上，存储坏了快照也没了；快照链太长还会拖慢磁盘性能，变更成功后要及时删除。', ck: (l, S) => (S.kvm.snaps['crm-db-01'] || []).length > 0 },
        { t: '磁盘实际占用多少', d: '存储快满了。看看 crm-db-01 的系统盘 vda 分配了多大、实际占用了多少。', h: 'virsh domblkinfo 虚拟机名 磁盘名；磁盘名可以先用 virsh domblklist 查。', a: 'virsh domblkinfo crm-db-01 vda', e: 'Capacity 是分配给虚拟机的容量，Allocation 是在宿主机存储上实际占用的空间。精简置备（thin）用多少占多少，所以可以“超分”：所有虚拟机加起来的容量大于实际存储。超分能省钱，但要监控实际使用率，存储写满时所有虚拟机都会出问题。', ck: R(/^(sudo\s+)?virsh\s+(domblkinfo|domblklist|vol-info)\b/) }
      ]
    },
    {
      id: 'docker', name: '容器 Docker', lv: 2, sh: 'bash',
      k: ['docker ps', 'docker ps -a', 'docker logs', 'docker start/restart', 'docker exec -it', 'docker images', 'docker stats'],
      tasks: [
        { t: '运行中的容器', d: '查看本机正在运行的容器。', h: 'docker ps', a: 'docker ps', e: '重点看 STATUS（Up 多久）、PORTS（宿主机端口 → 容器端口的映射）、NAMES。0.0.0.0:6379->6379/tcp 表示访问宿主机 6379 会转发到容器的 6379。', ck: R(/^(sudo\s+)?docker\s+(ps|container\s+ls)\b/) },
        { t: '找到退出的容器', d: '客户说门户网站（portal-web）打不开，但 docker ps 里没看到它。列出所有容器，包括已停止的。', h: 'docker ps 加一个参数。', a: 'docker ps -a', e: 'docker ps 只显示运行中的容器，-a 显示全部。Exited (1) 表示容器内程序以错误码 1 退出，Exited (0) 是正常结束，Exited (137) 通常是被 OOM 杀掉或 kill -9。', ck: R(/docker\s+(ps|container\s+ls)\b.*-a/) },
        { t: '看容器日志', d: '查看 portal-web 的日志，找出它退出的原因。', h: 'docker logs 容器名', a: 'docker logs portal-web', e: '日志显示启动时连不上 Redis（ECONNREFUSED 6379），所以退出了。可能是当时 Redis 还没起来（比如服务器重启后启动顺序问题）。常用参数：--tail 100 看最后 100 行，-f 实时跟踪。', ck: R(/docker\s+logs\b/, /portal-web|9b1e/) },
        { t: '重新启动容器', d: '现在 Redis 是正常运行的。启动 portal-web 并确认它变成 Up 状态。', h: 'docker start 容器名', a: 'docker start portal-web', e: 'start 启动已停止的容器，restart 重启运行中的容器。为了防止下次重启再出问题，建议设置重启策略 --restart=always，或者在 docker compose 里配置 depends_on 和健康检查。', ck: (l, S) => S.ctr.find(c => c.name === 'portal-web' && c.run) },
        { t: '进容器里执行命令', d: '验证 Redis 容器是否正常：在 redis 容器里执行 redis-cli ping。', h: 'docker exec -it 容器名 命令', a: 'docker exec -it redis redis-cli ping', e: 'docker exec 在运行中的容器里执行命令，-it 表示交互式终端。docker exec -it 容器名 sh（或 bash）可以进入容器内部排查，exit 退出。返回 PONG 说明 Redis 正常。', ck: R(/docker\s+exec\b/) },
        { t: '本地有哪些镜像', d: '列出本机已有的镜像。', h: 'docker images', a: 'docker images', e: '镜像是模板，容器是镜像跑起来的实例。离线环境交付常用 docker save -o 文件.tar 镜像名 导出，拷到客户内网后 docker load -i 文件.tar 导入，或推送到客户的 Harbor 私有仓库。', ck: R(/docker\s+(images|image\s+ls)\b/) },
        { t: '容器资源占用', d: '看看各个容器分别占用多少 CPU 和内存。', h: 'docker stats，加 --no-stream 只看一次。', a: 'docker stats --no-stream', e: 'docker stats 类似 top。这里 es（Elasticsearch）占了 2.1G 内存，ES 默认很吃内存，部署时要用 -e ES_JAVA_OPTS="-Xms1g -Xmx1g" 限制堆大小，否则会和宿主机上其他服务抢内存。', ck: R(/docker\s+stats\b/) }
      ]
    },
    {
      id: 'k8s', name: 'Kubernetes', lv: 3, sh: 'bash',
      k: ['kubectl get nodes', 'kubectl get pods -n', 'kubectl describe pod', 'kubectl logs', 'kubectl get svc', 'kubectl scale', 'kubectl get events'],
      tasks: [
        { t: '集群节点健康吗', d: '本机已配置好 kubectl。查看集群各节点的状态。', h: 'kubectl get nodes', a: 'kubectl get nodes', e: 'STATUS 为 Ready 才能正常调度 Pod。node-02 是 NotReady，后面会查原因。ROLES 为 control-plane 的是控制节点（master）。', ck: R(/kubectl\s+get\s+(no|nodes?)\b/) },
        { t: '看业务 Pod', d: '查看业务 Pod 的运行状态。业务部署在 prod 命名空间。', h: 'kubectl get pods -n 命名空间；-A 看所有命名空间。', a: 'kubectl get pods -n prod', e: '不加 -n 只看 default 命名空间，新手常以为“Pod 都没了”。READY 1/1 表示容器就绪；STATUS 常见：Running 正常，Pending 没调度上，CrashLoopBackOff 反复崩溃，ImagePullBackOff 拉镜像失败。', ck: l => /kubectl\s+get\s+(po|pods?)\b/.test(l) && /(-n\s*prod|--namespace[= ]prod|-A\b|--all-namespaces)/.test(l) },
        { t: 'Pod 为什么一直重启', d: 'api 这个 Pod 处于 CrashLoopBackOff。查看它的详细信息和事件。', h: 'kubectl describe pod Pod名 -n prod', a: 'kubectl describe pod api-5b7c9d8f6-zt4rw -n prod', e: 'describe 重点看底部的 Events 和容器的 State / Last State。Exit Code 1 表示程序自己报错退出，下一步看日志；如果是 OOMKilled，就是内存超过了 limits。', ck: R(/kubectl\s+describe\s+(po|pods?)\b/, /api-/) },
        { t: '看崩溃日志', d: '查看 api Pod 的日志，找到崩溃原因。', h: 'kubectl logs Pod名 -n prod；看上一次崩溃的日志加 --previous。', a: 'kubectl logs api-5b7c9d8f6-zt4rw -n prod', e: '日志最后一行 UnknownHostException: redis-svc，表示程序找不到名为 redis-svc 的主机。容器反复重启时，--previous 能看到上一次崩溃前的日志。', ck: R(/kubectl\s+logs\b/, /api-/) },
        { t: '服务名对不对', d: '查看 prod 命名空间里有哪些 Service，确认 Redis 的服务名。', h: 'kubectl get svc -n prod', a: 'kubectl get svc -n prod', e: 'Service 的名字就是集群内的域名。实际服务名是 redis，而 api 配置里写成了 redis-svc，所以解析失败。修复方法：改 api-config 这个 ConfigMap 里的地址，再 kubectl rollout restart deploy/api -n prod。', ck: R(/kubectl\s+get\s+(svc|services?)\b/) },
        { t: '扩容 web', d: '客户要做压测。把 web 扩容到 3 个副本，再确认。', h: 'kubectl scale deploy 名称 --replicas=数量 -n prod', a: 'kubectl scale deploy web --replicas=3 -n prod', e: 'scale 手动调整副本数，生产环境更推荐 HPA 按 CPU 自动扩缩容。扩容前要确认节点资源够用，否则新 Pod 会 Pending。', ck: (l, S) => S.k8s.web >= 3 },
        { t: 'Pending 的原因', d: 'report 这个 Pod 一直 Pending。找出它调度不上的原因。', h: '查看 Pod 详情或命名空间事件。', a: 'kubectl describe pod report-7f9c6b5d4-qw8er -n prod', e: 'FailedScheduling 写得很清楚：3 个节点里，1 个是不可达的 node-02，1 个是不跑业务的 master，剩下 1 个内存不够（report 申请了 6Gi）。解决办法：修好 node-02、加节点，或降低 requests。', ck: l => (/kubectl\s+describe\s+(po|pods?)\b/.test(l) && /report/.test(l)) || /kubectl\s+get\s+(ev|events?)\b/.test(l) },
        { t: '节点为什么 NotReady', d: '查看 node-02 的详细状态。', h: 'kubectl describe node 节点名', a: 'kubectl describe node node-02', e: 'Conditions 全是 Unknown，原因是 Kubelet stopped posting node status，即节点上的 kubelet 不再上报。下一步要登录 node-02 执行 systemctl status kubelet、看 journalctl -u kubelet，或者检查这台机器是否宕机、网络是否断了。', ck: R(/kubectl\s+describe\s+(no|nodes?)\b/, /node-02/) }
      ]
    }
  ];

  OT.MODULES.forEach(m => m.tasks.forEach((t, i) => { t.id = m.id + '-' + (i + 1); }));
  /* 命令因权限、语法、找不到命令或 SQL 报错而没执行成功时，即使写法对了也不算过关 */
  OT.FAILED = /Permission denied|command not found|^ERROR \d{4}|% Invalid input|is not recognized as|: The term '|syntax error|integer expression expected|模拟器内部错误/m;
  OT.passed = (t, line, out, S) => { if (OT.FAILED.test(String(out || ''))) return false; try { return !!t.ck(line.replace(/\s+/g, ' ').trim(), S); } catch (e) { return false; } };

  OT.QUIZ = [
    { q: '客户说：“你们系统访问很慢。”第一步最该做什么？', o: ['马上重启应用服务器', '先问清范围：哪些人、哪个功能、从什么时候开始、最近有没有变更', '建议客户升级带宽', '直接去数据库查慢查询'], a: 1, why: '先界定现象和范围，再按网络 → 服务器资源 → 应用 → 数据库分层排查。直接重启会丢失现场，而且问题可能马上复现。', talk: '“为了尽快定位，我先确认三点：是所有人都慢还是部分人？是整体慢还是某个功能慢？大概从什么时候开始，最近有没有做过变更？”', cmd: 'ping、curl -w "%{time_total}"、top、df -h' },
    { q: 'POC 部署完，客户浏览器打不开页面，但 systemctl status 显示 active。下一步最合理的是？', o: ['重装软件', '在服务器本机 curl localhost，再查端口监听和防火墙/安全组', '让客户换个浏览器', '先关掉 SELinux 试试'], a: 1, why: '由内向外排查：本机能访问说明应用正常，问题在网络路径上；本机都不行才是应用问题。关 SELinux 是改安全配置，不该作为第一步。', talk: '“服务进程是正常的，我在服务器本机测一下，确认问题出在应用本身还是网络路径上。”', cmd: 'curl -I localhost、ss -tlnp、firewall-cmd --list-all' },
    { q: '客户说：“能 ping 通服务器，但应用连不上。”这说明什么？', o: ['网络完全没问题', 'ICMP 可达，但目标 TCP 端口可能没监听或被防火墙拦截', '一定是应用 bug', '一定是 DNS 问题'], a: 1, why: 'ping 走 ICMP 协议，应用走 TCP 端口，两者是分开放行的。要单独测端口。', talk: '“ping 通只说明主机在线，我再测一下具体的业务端口是否放行。”', cmd: 'nc -zv IP 端口、telnet、Test-NetConnection -Port' },
    { q: '用域名访问打不开，用 IP 可以。优先怀疑什么？', o: ['应用服务挂了', 'DNS 解析或 hosts 配置', '防火墙', '浏览器缓存'], a: 1, why: 'IP 能通说明网络和应用都正常，差别只在“名字 → IP”这一步。', talk: '“IP 访问正常，说明系统本身没问题，我查一下域名解析是否指向了正确的地址。”', cmd: 'dig、nslookup、cat /etc/hosts、ipconfig /flushdns' },
    { q: '客户安全部门要你提供“需要开放的端口清单”。最好的做法是？', o: ['请他们全部放开', '按组件列出端口、协议、方向、源地址，坚持最小开放原则', '只写 80', '说部署完再看'], a: 1, why: '安全部门最关心最小暴露面。一张清晰的端口矩阵能大幅加快审批，也体现专业度。', talk: '“我们整理了一份端口矩阵，标明了每个端口的用途、协议、访问方向和建议的源地址范围，管理端口建议只对运维网段开放。”', cmd: '端口速查表、ss -tlnp' },
    { q: '客户问：“你们支持高可用吗？”最专业的回答思路是？', o: ['“支持，绝对不会宕机”', '讲清架构：应用多实例 + 负载均衡、数据库主从或集群、故障切换时间和数据丢失指标', '“这个要问研发”', '只说“我们用了 K8s”'], a: 1, why: '高可用要落到具体架构和可量化指标（RTO/RPO），不要承诺“绝不宕机”。', talk: '“应用层多实例部署在负载均衡后面，单台故障自动摘除；数据库主从同步，主库故障后约 X 分钟内切换，最多丢失 X 秒数据。具体指标可以按您的要求设计。”', cmd: 'HA、SLB、RPO/RTO' },
    { q: '客户核心系统要求 RPO=0、RTO<30 分钟，意思是？', o: ['数据零丢失，30 分钟内恢复业务', '每 30 分钟备份一次', '每天备份一次', '不需要备份'], a: 0, why: 'RPO 是能容忍丢多少数据，RTO 是多久恢复业务。RPO=0 意味着要同步复制，成本明显更高。', talk: '“RPO 为 0 需要数据库同步复制和自动切换，对网络延迟有要求，我们评估一下两地之间的链路条件。”', cmd: '灾备、同步复制' },
    { q: '客户内网隔离、不能上网，怎么部署你们的软件？', o: ['让客户临时开外网', '准备离线安装包：rpm/deb 离线包或内网软件源、docker save/load 镜像、推送到客户 Harbor', '放弃部署', '远程桌面拷源码现场编译'], a: 1, why: '政企客户内网隔离很常见，离线交付是标准能力。要提前确认 CPU 架构和操作系统版本。', talk: '“我们提供完整的离线安装包，包含所有依赖和容器镜像，请先帮忙确认服务器的 CPU 架构和操作系统版本。”', cmd: 'dnf download --resolve、docker save/load、uname -m' },
    { q: '客户问容器和虚拟机有什么区别，最准确的说法是？', o: ['容器就是轻量虚拟机，有自己的内核', '容器共享宿主机内核，启动快、资源省，隔离性弱于虚拟机；虚拟机有完整独立的操作系统', '两者完全一样', '虚拟机比容器更轻'], a: 1, why: '核心区别在内核是否共享。这决定了容器的启动速度、密度和隔离强度。', talk: '“虚拟机像独栋房子，有自己完整的系统；容器像公寓里的房间，共用地基（内核），所以更轻、启动更快，适合微服务弹性扩缩。”', cmd: 'Docker、VMware、KVM' },
    { q: '演示前发现服务器磁盘 98% 满了，最安全的处理是？', o: ['rm -rf /var/log/*', '先 du 找到大文件，确认是旧归档或备份再删除或转移；正在写的日志用 > 清空；之后配置 logrotate', '重启服务器', '什么都不做'], a: 1, why: '盲目删除日志可能误删正在使用的文件，而且 rm 正在写的文件空间不会释放。先定位、再确认、后处理。', talk: '“磁盘主要被旧日志占用了，我先清理确认过的归档文件保证演示，之后帮您配置日志自动轮转。”', cmd: 'df -h、du -sh、find -size +1G、logrotate' },
    { q: '数据库报 “Too many connections”，应该先看什么？', o: ['直接重启数据库', '看当前连接列表和最大连接数配置，查应用连接池和长时间不释放的连接', '加内存', '换数据库'], a: 1, why: '重启只能暂时缓解。根因通常是连接池配置不当、连接泄漏或慢查询占住连接。', talk: '“当前连接已经接近上限，我看一下是哪些连接占着没释放，再一起调整连接池参数。”', cmd: 'show processlist、show variables like "max_connections"' },
    { q: '客户问：“你们支持信创吗？”应该怎么回答？', o: ['直接说“全支持”', '确认具体组合：CPU 架构、操作系统、数据库、中间件，并提供对应的兼容性认证', '说不支持', '建议客户换回 x86'], a: 1, why: '信创是组合问题，不同 CPU 和系统的组合差异很大。说清楚已经适配的组合并给出认证证书，最有说服力。', talk: '“我们已完成鲲鹏、海光平台上麒麟 V10 和统信 UOS 的适配，并取得了兼容性认证。请问您这边规划的是哪个组合？数据库用的是达梦还是人大金仓？”', cmd: 'lscpu、cat /etc/os-release' }
  ];

  OT.CONCEPTS = [
    ['IaaS / PaaS / SaaS', '云服务的三层：IaaS 租用虚拟机、网络、存储；PaaS 租用数据库、中间件等平台；SaaS 直接用软件。', '“您只需关心业务，底层服务器由我们托管。”这就是 SaaS。'],
    ['VPC / 子网 / 安全组', 'VPC 是云上隔离的私有网络，子网是其中的网段，安全组是挂在云主机上的虚拟防火墙。', '“端口不通时，除了系统防火墙，还要检查云上安全组。”'],
    ['负载均衡（SLB/ELB）', '把流量分发到多台后端服务器，并自动摘除故障节点。', '“单台服务器故障，用户无感知。”'],
    ['块存储 / 文件存储 / 对象存储', '块存储像云硬盘，给数据库用；文件存储（NAS）多台机器共享目录；对象存储（OSS/S3）存图片、视频、备份，便宜、容量几乎无限。', '“附件和备份建议放对象存储，成本低、可靠性高。”'],
    ['快照与备份', '快照是磁盘某一时刻的状态，恢复快，但通常和原盘在一起；备份是独立的副本，可以异地存放。', '“快照不等于备份，重要数据要做异地备份。”'],
    ['RPO / RTO', 'RPO：故障时最多能丢多长时间的数据；RTO：多长时间能恢复业务。', '“我们的方案 RPO 小于 5 分钟，RTO 小于 30 分钟。”'],
    ['高可用与集群', '主备：一台工作、一台待命；主主：同时工作、互相备份；集群：多节点共同提供服务。', '“消除单点故障。”'],
    ['弹性伸缩', '按 CPU 或访问量自动增减服务器或容器数量。', '“大促时自动扩容，平时缩容省钱。”'],
    ['CDN', '把静态资源缓存到离用户近的节点，加速访问并减轻源站压力。', '“全国用户打开都快。”'],
    ['VMware / KVM', 'VMware vSphere（ESXi + vCenter）是企业最常见的商业虚拟化；KVM 是 Linux 内核自带的开源虚拟化，很多云和国产虚拟化平台基于它。', '“我们支持部署在 VMware 和 KVM 虚拟机上。”'],
    ['虚拟机 vs 容器', '虚拟机有完整操作系统，隔离强；容器共享宿主机内核，轻量、启动快。', '“微服务用容器，传统应用用虚拟机，可以混合部署。”'],
    ['等保 2.0', '网络安全等级保护制度，二级、三级最常见，对身份鉴别、访问控制、日志审计、数据备份都有要求。', '“我们的产品已协助多个客户通过等保三级测评。”'],
    ['信创', '核心技术国产化替代：CPU（鲲鹏、飞腾为 ARM，海光、兆芯为 x86）、操作系统（麒麟、统信）、数据库（达梦、人大金仓、OceanBase 等）、中间件（东方通、宝兰德）。', '“请问您规划的是哪种 CPU 和操作系统组合？”'],
    ['Kubernetes 核心对象', 'Pod 是最小运行单元；Deployment 管理副本数和滚动升级；Service 提供固定访问入口；Namespace 隔离环境；ConfigMap / Secret 管配置和密码。', '“应用以 Deployment 部署，可以一键扩缩和灰度升级。”']
  ];

  OT.PORTS = [[22, 'SSH 远程登录'], [80, 'HTTP'], [443, 'HTTPS'], [53, 'DNS'], [123, 'NTP 时间同步'], [161, 'SNMP 监控'], [389, 'LDAP'], [3389, 'Windows 远程桌面'], [445, 'SMB 文件共享'], [5985, 'WinRM'], [3306, 'MySQL'], [1433, 'SQL Server'], [1521, 'Oracle'], [5432, 'PostgreSQL / 人大金仓'], [5236, '达梦 DM'], [6379, 'Redis'], [27017, 'MongoDB'], [9200, 'Elasticsearch'], [9092, 'Kafka'], [2181, 'ZooKeeper'], [6443, 'K8s API Server'], [30000, 'K8s NodePort 起始'], [2375, 'Docker API（勿对外）'], [8080, '常见应用 / Tomcat']];
})(typeof window !== 'undefined' ? window : globalThis);
