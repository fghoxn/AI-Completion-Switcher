# AI Completion Switcher

> 一个 VS Code 扩展，把「Copilot / 本地模型 / 关闭」三种代码补全行为收敛到一个侧边栏开关，并顺带管理本地推理服务、模型与内存。

在本地补全（Continue + MLX）和云端补全（Copilot）之间来回切换，原本要做的事很碎：拉起服务、换模型、改 `config.yaml`、盯内存、关掉另一套补全避免打架。AI Completion Switcher 把这些动作收进一个状态机，切换一次点击完成。

- 面向 **macOS Apple Silicon** 的本地推理（依赖 [MLX](https://github.com/ml-explore/mlx) 与 `mlx-lm`）。
- 纯 JavaScript 编写，无构建步骤、无运行时依赖，打包为单个 VSIX。

## 核心功能

| 功能 | 说明 |
| --- | --- |
| **三态切换** | `Copilot` / `本地模型` / `关闭` 一键切换，同步抑制另一套补全，避免重复弹出 |
| **模型自动发现** | 扫描本机模型目录（含 Hugging Face 缓存结构），列出候选并给出推荐；补全模型与对话模型可独立选择、随时热切换 |
| **服务编排** | 在扩展内启动 / 停止 / 重启本地推理服务，做端点健康检查；可接管遗留的 launchd 自启进程，清理占端口的陈旧进程 |
| **Continue 配置同步** | 切换模型或修改上下文长度时，原位更新 `~/.continue/config.yaml`（保留注释与无关配置），自动写入 apiBase、FIM 模板与 `/v1/completions` 端点 |
| **上下文长度** | 补全 / 对话两个角色各可设置 4096–16384 tokens，改完即同步到 Continue |
| **内存可视化** | 实时查看 VS Code（含本地模型）/ 其他应用 / 可用内存的拆分、本地模型环形图与独立仪表盘；条状图与饼图两种视图可切换 |

> 完整的实现说明（含给非技术读者的白话解读）见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 工作原理

- **模式状态机**：切换模式时原子地执行「写 VS Code / Copilot 设置 → 写 Continue 设置 → 启动或停止本地服务 → 刷新侧边栏」，失败时保留旧状态并提示。
- **进程管理**：本地服务以受管子进程运行（`python -m mlx_lm server --model <dir> --port <port>`），启动幂等；检测到端口上已有健康服务时直接接管，否则清理后重启。
- **配置修改**：Continue 的 YAML 用文本级补丁原位修改目标键（保留注释与无关配置），不整文件重写，重复执行结果不变。
- **内存采样**：macOS 上用 `sysctl` / `vm_stat` 读取系统内存与 swap，本地模型进程优先用 `footprint`（回退 `ps`）测量真实占用，VS Code 进程用 `ps` 汇总，按角色拆分后推送界面。

## 安装与快速开始

**要求**：VS Code ≥ 1.90；macOS（Apple Silicon）；Python 3.9+ 并安装 `mlx-lm`：

```bash
pip install -U mlx-lm
```

1. 从 [Releases](../../releases) 下载最新的 `ai-completion-switcher-x.y.z.vsix`；
2. 安装并重载窗口：
   ```bash
   code --install-extension ai-completion-switcher-x.y.z.vsix
   ```
3. 点侧边栏 **AI Completion** 图标，或命令面板执行 `AI 补全: 打开选择面板`；
4. 第一次切到「本地模型」：扩展会扫描模型、给出推荐，确认后自动启动服务并同步 Continue 配置。

Python 解释器默认自动探测（`$VIRTUAL_ENV` → `~/.venvs/*` → PATH 里的 `python3`），也可以用 `completionSwitcher.pythonPath` 指定。

## 使用说明

### 三种模式

- **Copilot**：打开 Copilot 原生补全，关闭 Continue 的 tab 补全，停止本地服务。
- **本地模型**：启动本地 MLX 服务，把 Continue 指向本地 OpenAI 兼容端点，关闭 Copilot 原生补全。
- **关闭**：两套补全都关闭，可选停止本地服务释放内存。

### 模型管理

- 扫描目录默认包含 `~/models`、LM Studio 目录与 Hugging Face 缓存，可在 `completionSwitcher.modelRoots` 中增删。
- 只有含真实权重（`*.safetensors` / `*.bin`，或带 `*.gguf` 的标注）的目录才会列出；GGUF 会标注为需由 LM Studio / llama.cpp 启动。
- 推荐规则：补全优先 FIM 能力、小体量、Coder、4-bit；对话优先 instruct/chat、长上下文。推荐只是星标，不强制。
- 换模型 = 停旧服务 → 启动新模型 → 同步 Continue，全程在侧边栏完成。

### 本地服务

- 默认「托管模式」由扩展管理子进程；想用自己的启动脚本（llama.cpp、Ollama、远程服务等）可把 `completionSwitcher.service.mode` 设为 `external`，并配置 `service.startCommand` / `service.stopCommand`（支持 `${role}`、`${model}`、`${port}`、`${python}` 占位符）。
- 遗留的 `com.fghoxn.mlxserver` / `com.fghoxn.mlxautocomplete` launchd agent 会在此过程中被接管或清理（可用命令 `AI 补全: 接管旧的本地服务` 手动处理）。

### Continue 集成

- 默认写入 `~/.continue/config.yaml`（路径可改）：`provider: lmstudio`、`apiBase: http://127.0.0.1:<端口>/v1`。
- 补全角色写 FIM 提示词模板，并启用 `useLegacyCompletionsEndpoint: true`（`mlx_lm` 只接受 `/v1/completions` 的原始 FIM 提示词）。
- 不想让扩展改配置？把 `completionSwitcher.continue.syncOnSwitch` 设为 `false`。

### 内存监控

- 侧边栏：系统已用内存拆分（其他应用 / 系统固件 / VS Code / 其中的本地模型）+ 本地模型环形图（补全、对话两角色合计 100%，标出百分比与实际占用），条状图 / 饼图切换。
- 仪表盘（`AI 补全: 打开内存监控`）：系统内存环图、swap、各服务进程的 PID / CPU / 运行时长、最近采样走势。
- 切回云端或关闭并且没有服务在运行时，内存显示归零，不保留后台采样。

## 设置

所有设置位于 `completionSwitcher.*`，主要项：

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| `pythonPath` | 自动探测 | 运行 `mlx_lm.server` 的 Python |
| `service.mode` | `managed` | `managed` 自管进程 / `external` 自定义命令 |
| `service.startCommand` / `stopCommand` | 空 | external 模式命令，支持占位符 |
| `service.extraArgs` | `[]` | 追加给 `mlx_lm server` 的参数 |
| `autostartOnActivate` | `true` | 本地模式下激活即启动服务 |
| `stopServicesOnLeave` | `true` | 切到云端/关闭时停服务释放内存 |
| `autocomplete.port` / `chat.port` | `1235` / `1234` | 两个服务的端口 |
| `chat.autoStart` | `true` | 启动补全服务时一并启动聊天服务 |
| `autocomplete.contextLength` / `chat.contextLength` | `8192` | 上下文长度（4096–16384） |
| `autocomplete.apiBase` / `chat.apiBase` | 空 | 自定义 OpenAI 兼容端点；空 = 本机端口 |
| `modelRoots` | 见上文 | 模型扫描目录，支持 `~` 与 `${home}` |
| `continue.configPath` | `~/.continue/config.yaml` | Continue 配置路径 |
| `continue.syncOnSwitch` | `true` | 切换时同步 Continue 配置 |
| `continue.legacyCompletionsEndpoint` | `true` | 补全走 `/v1/completions` |
| `memory.sampleIntervalMs` | `2000` | 内存采样间隔 |

完整列表见 VS Code 设置页搜索 `completionSwitcher`。

## 命令

| 命令 | 作用 |
| --- | --- |
| `AI 补全: 打开选择面板` | 打开 / 聚焦侧边栏 |
| `AI 补全: 快速切换` | 三选一 |
| `AI 补全: 使用 GitHub Copilot` / `使用本地模型` / `关闭` | 直接切模式 |
| `AI 补全: 选择补全模型` / `选择聊天模型` | 从扫描结果中选模型 |
| `AI 补全: 重新扫描本地模型` | 重新扫描并刷新推荐 |
| `AI 补全: 启动本地服务` / `停止本地服务` / `重启补全服务` | 服务生命周期 |
| `AI 补全: 接管旧的本地服务` | 清理旧 launchd agent |
| `AI 补全: 打开内存监控` | 打开仪表盘 |
| `AI 补全: 打开服务日志` / `打开 Continue 配置` / `打开设置` | 排障入口 |

## 开发

```bash
# 单元测试（node >= 22 自带 node:test，无需 npm 依赖）
node --test test/*.test.js

# 离线打包 vsix（纯 python3，无需 npm）
python3 scripts/package_vsix.py

# 安装 / 更新本机
code --install-extension ../ai-completion-switcher-x.y.z.vsix --force
```

目录结构：

```
extension.js            入口：模式切换、模型选择、状态栏、命令注册
src/models.js           模型扫描、元信息推断与推荐评分
src/service.js          本地服务生命周期（启动、健康检查、接管、清理、日志）
src/continueConfig.js   Continue config.yaml 的保注释原位修改
src/memory.js           系统 / 进程内存采样与拆分
src/webview.js          侧边栏与仪表盘渲染
src/strings.js          中英文案
test/*.test.js          单元测试
scripts/package_vsix.py 无 npm 依赖的 vsix 打包器
```

## 限制

- 本地推理依赖 MLX，仅支持 **macOS Apple Silicon**；Windows / Linux 无法运行本地服务（模型发现、Continue 同步、内存监控逻辑本身与平台无关）。
- VS Code Marketplace 不区分操作系统，Windows/Linux 用户安装后本地补全不可用，README 与安装说明中已注明。
- Copilot 开关依赖已安装的 Copilot 扩展；未安装时只能修改 `github.copilot.enable` 设置。

## 许可证

[MIT](LICENSE)。变更记录见 [CHANGELOG.md](CHANGELOG.md)。
