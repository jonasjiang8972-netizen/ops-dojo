# ops-dojo · 运维命令训练场

在浏览器里的模拟服务器上练习常用运维命令。纯前端静态页面，不需要后端，也不会连接任何真实服务器。

## 有什么

- **14 个闯关模块，共 107 关**，按入门 / 进阶 / 高级分级
  - 入门：Linux 基础与文件、文本处理与日志、用户与权限、进程与服务、Windows 运维
  - 进阶：磁盘与系统资源、网络排障、软件包与 Shell 技巧、Shell 脚本基础、数据库基础（SQL）、网络设备基础、云与虚拟化、容器 Docker
  - 高级：Kubernetes
- **4 种模拟终端**：Linux Bash（支持变量、`$(命令)`、if / for / while、函数、脚本传参，`vi`/`nano` 会打开页面内编辑器）、Windows PowerShell/CMD、交换机命令行（思科 IOS 风格，兼容华为 display / system-view / undo / save 写法）、MySQL 客户端
- **3 种 Linux 环境可切换**：红帽系 Rocky Linux 9、信创银河麒麟 V10（鲲鹏 ARM）、Ubuntu 22.04。dnf/yum/rpm 与 apt/dpkg、firewalld 与 ufw 的差异都会体现出来
- **一条贯穿的故障故事线**：nginx 因 80 端口被 Apache 占用而起不来 → 查日志 → 找到占用进程 → 停掉冲突服务 → 启动 nginx → 放行防火墙 → 从 Windows 用 Test-NetConnection 验证
- 每关都有场景、提示、参考答案和解析；可一键把答案填入终端
- **云与虚拟化**：识别物理机/虚拟机、查硬件序列号、查公网出口 IP，用 virsh 管理 KVM 宿主机上的虚拟机（开机、快照、看精简置备）
- **售前场景题 12 道**（含推荐话术）、**云与虚拟化概念卡 14 张**、**常用端口速查**
- 进度保存在浏览器 localStorage 中，只给自己用，不需要账号

所有主机、IP、日志和业务数据都是虚构的练习样例。

## 本地打开

直接双击 `index.html` 即可使用，或者：

```bash
python3 -m http.server 8080
# 浏览器打开 http://localhost:8080
```

## 部署到 VPS

页面只有静态文件（`index.html`、`css/`、`js/`），任选一种方式。

### 方式一：Docker（推荐，最省事）

VPS 上已装好 Docker 和 Docker Compose：

```bash
git clone https://github.com/jonasjiang8972-netizen/ops-dojo.git
cd ops-dojo
docker compose up -d --build
```

浏览器访问 `http://VPS的IP:8080`。改端口就改 `docker-compose.yml` 里的 `"8080:80"`。

更新版本：

```bash
git pull && docker compose up -d --build
```

### 方式二：直接用 Nginx

**Ubuntu / Debian：**

```bash
sudo apt update && sudo apt install -y nginx git
sudo git clone https://github.com/jonasjiang8972-netizen/ops-dojo.git /var/www/ops-dojo
sudo cp /var/www/ops-dojo/deploy/nginx.conf /etc/nginx/sites-available/ops-dojo
sudo sed -i 's#/usr/share/nginx/html#/var/www/ops-dojo#' /etc/nginx/sites-available/ops-dojo
sudo ln -s /etc/nginx/sites-available/ops-dojo /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo ufw allow 80/tcp        # 如果启用了 ufw
```

**Rocky / CentOS / RHEL / 麒麟：**

```bash
sudo dnf install -y nginx git
sudo git clone https://github.com/jonasjiang8972-netizen/ops-dojo.git /var/www/ops-dojo
sudo cp /var/www/ops-dojo/deploy/nginx.conf /etc/nginx/conf.d/ops-dojo.conf
sudo sed -i 's#/usr/share/nginx/html#/var/www/ops-dojo#' /etc/nginx/conf.d/ops-dojo.conf
sudo nginx -t && sudo systemctl enable --now nginx
sudo firewall-cmd --permanent --add-service=http && sudo firewall-cmd --reload
# 开启了 SELinux 时，让 nginx 能读取该目录：
sudo chcon -R -t httpd_sys_content_t /var/www/ops-dojo
```

> 红帽系的 `/etc/nginx/nginx.conf` 自带一个监听 80 的默认 server，可能和上面的配置冲突。如果打开后看到的是 Nginx 欢迎页，把默认 server 块注释掉，或者把 `ops-dojo.conf` 里的 `server_name` 改成你的域名。

更新版本：`cd /var/www/ops-dojo && sudo git pull`。

### 别忘了云厂商的安全组

阿里云、腾讯云、华为云等需要在控制台的**安全组**里放行对应端口（80、443 或 8080），否则外网访问不到。

### 可选：加密码（只给自己看）

```bash
# Ubuntu: sudo apt install -y apache2-utils    红帽系: sudo dnf install -y httpd-tools
sudo htpasswd -c /etc/nginx/.htpasswd 你的用户名
```

然后把 `deploy/nginx.conf` 中 `auth_basic` 两行前面的 `#` 去掉，执行 `sudo nginx -t && sudo systemctl reload nginx`。Docker 方式需要把 `.htpasswd` 挂载进容器。

### 可选：HTTPS

有域名并解析到 VPS 后：

```bash
sudo apt install -y certbot python3-certbot-nginx     # 红帽系用 dnf
sudo certbot --nginx -d 你的域名
```

> 在中国大陆的 VPS 上用域名对外提供网站需要先完成 ICP 备案。

## 开发与自检

```bash
node tests/check-tasks.js
```

在三种发行版上逐关执行参考答案，确认每一关都能判定通过。

目录结构：

| 文件 | 作用 |
| --- | --- |
| `js/world.js` | 模拟世界：主机、文件、进程、服务、容器、集群、数据库数据 |
| `js/bash.js` | Linux Bash 模拟（含脚本解释、管道、重定向、sudo、docker、kubectl、virsh、包管理、防火墙） |
| `js/others.js` | PowerShell、交换机、MySQL 模拟与统一入口 |
| `js/content.js` | 模块、关卡、场景题、概念卡、端口表 |
| `js/app.js` | 页面交互与进度保存 |

新增关卡：在 `js/content.js` 对应模块的 `tasks` 里加一项，`ck` 是判定函数（参数为输入的命令和当前模拟环境），然后运行 `node tests/check-tasks.js` 确认通过。
