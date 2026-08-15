# 制造管理系统 MES

## 内网部署参数

数据库、Node.js 和 Nginx 均运行在容器内，服务器不需要另外安装它们。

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



## 默认账号

| 账号 | 初始密码 | 角色 |
|---|---|---|
| admin | admin123 | 管理员 |
| user1 | admin123 | 普通用户 |

当前版本使用固定初始密码，正式投入使用前应补充修改密码功能，并至少限制端口 `8888` 只能从公司内网访问。


## 功能模块

1. 工艺管理
2. 文件管理（单文件最大 500 MB，支持 Visio 自动转 PDF 预览）
3. 生产计划
4. 生产模块
5. 生产作业（扫码枪录入、质检项目联动、手机照片确认）
6. 质量检验
7. 设备管理
8. 返修模块
