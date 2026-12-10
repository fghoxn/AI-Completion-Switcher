# Changelog

## 0.2.0 — 2026-12-10

可复用、跨机器版本。核心变化：

- **不再依赖本机绝对路径**：去掉 `fghoxn` 用户目录、launchd plist、固定 Python 路径等硬编码；一切通过设置项 + 自动探测（`$VIRTUAL_ENV`、`~/.venvs/*`、PATH）。
- **修复健康检查**：`/health` → `/v1/models`（`mlx_lm.server` 没有 `/health`，旧版永远显示「未就绪」）。
- **真正的服务生命周期管理**：托管子进程启动/停止/重启，并发串行化，日志落盘，外部已运行服务自动接管（只读复用），用户明确切换时清理旧 launchd agent。
- **本地模型自动发现**：扫描 `~/models`、LM Studio、Hugging Face 缓存等目录，识别 MLX / GGUF、参数量、量化、上下文、FIM 能力；给出补全/聊天推荐。
- **随时切换模型**：补全与聊天角色独立选择，切换时自动重启对应服务并同步 Continue。
- **Continue 上下文长度**：4096–16384 可编辑，同步 `contextLength` 与 `maxPromptTokens`。
- **Continue 配置原位修改**：保留注释/格式/CRLF/旧 JSON 配置，幂等。
- **内存监控**：侧边栏内联条 + 独立仪表盘（系统内存、swap、进程 RSS/CPU、走势图）。
- **其他**：状态栏模式指示、中英双语文案、服务日志命令、26 个单元测试、无 npm 的 vsix 打包脚本。

## 0.1.0

- 初版：侧边栏三选一（Copilot / 本地 / 关闭），本地模式调用 launchd 管理的 mlx_lm 服务。
