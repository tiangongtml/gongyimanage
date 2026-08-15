# 制造管理系统 MES

## 内网部署参数

- 服务器物理网卡 IPv4：`172.21.106.89`
- 子网：`172.21.106.0/24`
- 系统访问地址：`http://172.21.106.89:8888`
- 健康检查：`http://172.21.106.89:8888/health`
- 对外只需开放 TCP `8888`
- `172.25.160.1` 是 Hyper-V/Docker 的虚拟网卡地址，不应作为其他电脑的访问地址

数据库、Node.js 和 Nginx 均运行在容器内，服务器不需要另外安装它们。

## 服务器还需要确认

1. Docker Desktop 已启动，并使用 Linux 容器。
2. 服务器磁盘至少预留 10 GB；后续上传文件和数据库会继续占用空间。
3. 首次在线构建时，服务器能够访问 Docker Hub 和 npm；如果公司内网不能联网，请按“完全离线部署”准备镜像包。
4. 建议由网管给 `172.21.106.89` 做 DHCP 地址保留或设置固定 IP，防止重启后地址变化。
5. Windows 防火墙允许公司内网访问 TCP `8888`。

## 在线部署

将完整项目目录复制到服务器，例如 `D:\MES`，然后双击 `start.bat`。脚本会：

- 检查 Docker 是否正在运行；
- 首次运行时自动生成 `.env` 及随机数据库/JWT 密钥；
- 构建并启动三个容器；
- 输出容器状态和访问地址。

也可以在 PowerShell 中执行：

```powershell
cd D:\MES
powershell -ExecutionPolicy Bypass -File .\deploy.ps1
```

首次构建需要下载基础镜像和 npm 依赖，耗时取决于网络。

## Windows 防火墙

在服务器上以管理员身份打开 PowerShell，执行：

```powershell
New-NetFirewallRule -DisplayName "MES TCP 8888" -Direction Inbound -Protocol TCP -LocalPort 8888 -Action Allow -Profile Domain,Private
```

先用以下命令查看公司网卡所属配置文件：

```powershell
Get-NetConnectionProfile
```

如果公司网卡被识别为 `Public`，请让网管调整网络配置文件或按公司的安全策略创建规则，不建议擅自对所有公共网络放行。

## 其他内网电脑访问

同一内网中的电脑直接打开：

```text
http://172.21.106.89:8888
```

连通性测试：

```powershell
Test-NetConnection 172.21.106.89 -Port 8888
```

若 `TcpTestSucceeded` 为 `False`，依次检查：

1. 服务器上 `docker compose ps` 是否显示三个服务为 `healthy`；
2. 服务器自己能否打开 `http://localhost:8888/health`；
3. Windows 防火墙规则是否生效；
4. 访问电脑是否也在 `172.21.106.0/24`，以及公司交换机/VLAN 是否禁止终端互访。

## 完全离线部署

在一台能联网、已安装 Docker 的电脑上进入项目目录：

```powershell
docker compose --env-file .env.example build
docker pull postgres:15-alpine
docker save -o mes-images.tar mes-backend:1.0 mes-frontend:1.0 postgres:15-alpine
```

将完整项目目录和 `mes-images.tar` 一并复制到内网服务器，然后执行：

```powershell
cd D:\MES
docker load -i .\mes-images.tar
powershell -ExecutionPolicy Bypass -File .\deploy.ps1 -Offline
```

离线部署时不要执行带 `--build` 的启动命令，否则 Docker 会尝试访问外网。

## 日常维护

```powershell
# 查看状态
docker compose ps

# 查看日志
docker compose logs -f

# 重启
docker compose restart

# 停止（保留数据库和上传文件）
docker compose down

# 更新代码后在线重建
docker compose up -d --build
```

不要执行 `docker compose down -v`，它会删除数据库和上传文件所在的数据卷。

## 默认账号

| 账号 | 初始密码 | 角色 |
|---|---|---|
| admin | admin123 | 管理员 |
| user1 | admin123 | 普通用户 |

当前版本使用固定初始密码，正式投入使用前应补充修改密码功能，并至少限制端口 `8888` 只能从公司内网访问。

## 数据持久化

- PostgreSQL 数据：Docker 卷 `mes_postgres_data`
- 上传文件：Docker 卷 `mes_uploads_data`

普通的容器重启、重建和 `docker compose down` 不会删除这两个卷。服务器迁移、磁盘故障或 Docker Desktop 重置仍可能造成数据丢失，应定期备份。

## 功能模块

1. 工艺管理
2. 文件管理（单文件最大 500 MB，支持 Visio 自动转 PDF 预览）
3. 生产计划
4. 生产模块
5. 生产作业（扫码枪录入、质检项目联动、手机照片确认）
6. 质量检验
7. 设备管理
8. 返修模块
