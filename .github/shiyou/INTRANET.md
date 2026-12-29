# 识油 Windows 内网部署

## 网络边界

桌面应用和随附 CLI 的内网策略允许本机、IPv4 私有地址和 IPv6 唯一本地地址。支持的范围为
`127.0.0.0/8`、`::1`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`fc00::/7`。
请在设置中填入内网模型地址和 MCP 服务地址。使用域名时，所有解析结果都必须在上述范围内。
内嵌浏览器只放行本机及指定内网 IP 字面量。工作区里引用的公网图片和网站图标不自动加载。

识油为模型、远程 MCP、WebFetch 和遵循代理设置的工具配置仅监听本机的转发服务。它逐次检查目的地址，
并直接连接已验证的地址。公网搜索、远程插件安装和自动更新均已关闭。不要把内网代理、隧道或能代访公网的
服务配置为模型或 MCP。禁止转发到公网也需要在内网服务端执行。

**要求所有子进程都不能访问公网时，部署前必须配置网络出口策略。** 任意外部可执行程序、本地 MCP、
用户脚本、操作系统 DNS 服务和单独打开的程序可能使用独立网络栈。首选在终端所在网段禁止公网出口，
使用内网 DNS，并禁止通过内网中转公网。客户端不会自动改写机器的防火墙。

## 专用 Windows 账户的出站限制

已有网络隔离的单位可直接使用既有策略。管理员可为专用的非管理员 Windows 账户部署同目录的
`intranet-policy.ps1`。它基于 [Windows 防火墙出站规则](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)
的 LocalUser 和 RemoteAddress，仅影响目标账户，但对该账户下运行的**全部程序**生效。请勿选择日常办公账户、
服务账户或用户组。先核对已发布安装包的 SHA-256，再从受信任的管理目录运行脚本。

在管理员 PowerShell 中执行，替换为真实专用账号。第一行预览，第二行在确认后写入规则。

```powershell
.\intranet-policy.ps1 -DedicatedAccount 'DOMAIN\ShiyouWorker' -WhatIf
.\intranet-policy.ps1 -DedicatedAccount 'DOMAIN\ShiyouWorker'
```

确认域策略允许合并本地防火墙规则。如需撤销，由管理员执行以下命令。

```powershell
.\intranet-policy.ps1 -DedicatedAccount 'DOMAIN\ShiyouWorker' -Remove
```

## 离线工具

- Word、Excel、PowerPoint 使用安装目录中的 Office 引擎和中日韩字体。PDF 和本地 HTML 预览使用随附的 Chromium。
- 在识油的 Shell 中直接使用 `python` 和 `node`。已提供 python-docx、python-pptx、openpyxl、pandas、markitdown、PDF 处理库、docx、pptxgenjs、sharp 等。运行时不修改全局 PATH。
- Pandoc、Poppler、qpdf、Tesseract 和简体中文、英文识别数据已随包提供。可用 `tesseract --list-langs` 核对。
- 识油自动部署私有 LibreOffice 到 `runtime\LibreOffice`，无需单独安装。可在识油 Shell 中使用 `soffice` 转换格式。处理旧版 Word 时先将 `.doc` 转为 `.docx`，保留原文件。
- 默认技能清单已去除 MinerU。升级会保留用户自行导入的技能和既有 MCP 配置。请单独复核这些自定义项。

## 上线验收

1. 使用全新账户或无引擎缓存的测试机，确认断开公网仍可打开中文 DOCX、XLSX、PPTX 和 PDF。
2. 发送一条内网模型测试消息，确认能收到流式结果。读取内网 MCP 工具列表并调用一个只读工具。
3. 在管理端观察出站日志，检查识油、CLI、浏览器、文档工具以及第三方子进程。用单位自有的验收目标验证公网连接和公网重定向均被拒绝。
4. 检查内网 DNS、代理、已有转发服务及终端策略。需要严格隔离时，在出站验证通过后再投入使用。
