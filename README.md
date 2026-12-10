# AI Completion Switcher

在 VS Code 中一键切换 **GitHub Copilot / 本地模型 / 完全关闭** 三种 AI 补全方式。
面向 macOS（Apple Silicon + MLX）设计，但模型发现、Continue 配置同步、内存监控都是平台无关的。

- 侧边栏保留原来的三选一：**云端（Copilot）、本地、关闭**。
- 第一次切到「本地」会自动扫描本机已下载的全部模型目录，列出候选并给出推荐；之后可以随时切换补全模型。
- 内置 **Continue 上下文长度编辑器**（4096–16384 tokens），随时改、随时同步到 `config.yaml`。
- 「本地模型与服务」合并板块：补全 / 对话两个服务各有独立开关，模型与运行状态一屏可见。
- 本地模式显示 **实时内存监控**：系统已用内存拆分（其他应用 / 系统固件 / VS Code / 插件本地模型）+ 本地模型环形图，条状图与饼图两种样式可切换；另有独立仪表盘页面。

---

## 快速开始

1. 安装扩展（二选一）：
   - `code --install-extension ai-completion-switcher-0.2.11.vsix`
   - 或把仓库复制到任意机器的 VS Code 扩展目录（见「开发与安装」）。
2. 打开侧边栏 **AI 补全**（活动栏最后一个图标）或命令面板执行 `AI 补全: 打开选择面板`。
3. 三种模式：
   - **云端（GitHub Copilot）**：打开内置 inline suggestion + Copilot 自动补全，关闭 Continue 的 tab 补全，停止本地服务。
   - **本地**：自动扫描模型 → 首次自动选中推荐模型 → 启动本地服务 → 把 Continue 指向本地 OpenAI 兼容端点。
   - **关闭**：关闭所有补全（Copilot、Continue），可选停止本地服务释放内存。
4. 切换到「本地」后，侧边栏最上方是「本地模型与服务」板块（补全/对话各自开关 + 模型下拉 + 运行状态），其下是内存图表与上下文长度；点 **详情** 查看完整内存仪表盘。

---

## 本地模型

### 自动扫描

切到本地模式时（以及每次点「刷新」）会扫描以下目录，全部可在设置里增删：

| 默认目录 | 说明 |
| --- | --- |
| `~/models` | 手工整理的 MLX 目录，一级子目录即模型 |
| `~/.lmstudio/models` | LM Studio 默认目录 |
| `~/.cache/lm-studio/models` | 旧版 LM Studio |
| `~/.cache/huggingface/hub` | Hugging Face 缓存（自动识别 `models--org--name/snapshots/...` 结构） |

识别规则：

- 目录里有 `config.json` + 权重（`*.safetensors` / `*.bin`）→ **MLX 模型**，可直接启动。
- 目录里有 `*.gguf` → 列出但标记为 **GGUF**（本扩展用 `mlx_lm` 启动服务，GGUF 建议交给 LM Studio / llama.cpp）。
- 只保留真实权重；空目录或残缺下载不会出现在列表里。
- 每个模型会推断参数量、量化位数（4-bit / 8-bit）、上下文长度、是否带 FIM 特殊 token。

### 推荐算法

- **补全（autocomplete）**：优先 FIM 能力、小体量（1–2B 最快）、Coder 模型、4-bit；提示词里会显示推荐理由。
- **聊天（chat）**：优先 instruct/chat 模型、中等体量、长上下文。
- 推荐只是「星标」排序，不强制；下拉框里所有模型都能手动选。

### 选中模型之后发生什么

1. 记录选择（`globalState`），下次打开沿用。
2. 如果服务在跑且加载的不是该模型 → 先停旧服务，再启动新模型。
3. 自动写入 Continue 的 `config.yaml`（见下节）。
4. 服务状态、PID、内存占用更新到侧边栏。

### 服务启动参数

默认以「托管模式」运行：

```
<python> -m mlx_lm server --model <模型目录> --host 127.0.0.1 --port <1235|1234>
```

- Python 解释器自动探测：`completionSwitcher.pythonPath` > 当前虚拟环境 `$VIRTUAL_ENV` > `~/.venvs/*/bin/python` > PATH 里的 `python3`。探测结果要求 `pip show mlx-lm` 可导入。
- 想用自己的启动脚本（llama.cpp、LM Studio、远程服务等）：把 `completionSwitcher.service.mode` 改成 `external`，并配置 `service.startCommand` / `service.stopCommand`，模板变量：`${role}`、`${model}`、`${port}`、`${python}`。

> 旧版 v0.1.0 的 launchd 集成已被移除（那是本机专用的硬编码路径）。如果机器上还残留 `com.fghoxn.mlxserver` / `com.fghoxn.mlxautocomplete`，扩展在用户明确切换/停止模型时会自动 `launchctl bootout` 一次，避免旧 agent 把旧模型拉回来。也可以在命令面板执行 `AI 补全: 接管旧的本地服务` 手动处理。

---

## 上下文长度（4096–16384）

- 侧边栏「高级」区域有两个可编辑数字框：**补全上下文** / **聊天上下文**，范围 4096–16384，越界自动收敛。
- 数值同时写入：
  - Continue `models[].contextLength`
  - Continue `models[].autocompleteOptions.maxPromptTokens`（补全角色）
- 每次修改立即生效，并同步到 Continue 配置；不需要手动改 YAML。

> 建议：补全模型 4096–8192 已足够（越大提示词越长、补全越慢）；聊天模型可以拉满 16384。

---

## Continue 集成

默认按 **LM Studio 风格** 写入 `~/.continue/config.yaml`（路径可改）：

- `provider: lmstudio`，`apiBase: http://127.0.0.1:<端口>/v1`
- 补全角色写 `promptTemplates.autocomplete`（FIM 模板：`<|fim_prefix|>...<|fim_suffix|>...<|fim_middle|>`；模型没有 FIM token 时退化为普通 `{{{prefix}}}` 模板）
- 补全角色写 `useLegacyCompletionsEndpoint: true` —— `mlx_lm` 服务只接受 `/v1/completions` 的原始 FIM 提示词，走 chat 模板会得到错误结果
- 保留你原有的注释、键顺序和其他配置块，只改需要改的键；重复执行结果不变（幂等）
- 同时设置 `continue.enableTabAutocomplete`（云端/关闭模式下会关掉）

不想让插件改你的 `config.yaml`？把 `completionSwitcher.continue.syncOnSwitch` 设为 `false`。

---

## 内存监控

本地模式下：

- 侧边栏内存板块（位于「本地模型与服务」之后、上下文长度之前）：
  - 系统已用内存拆成 **其他应用 / 系统固件 / VS Code（含插件本地模型）** 四段，并在 VS Code 段中单列插件本地模型占比；
  - 本地模型环形图只包含补全与对话两个服务，合计 100%，圆心显示两者总占用，扇区与图例标出百分比和实际字节数；
  - 右上角 **条状图 / 饼图** 分段控件切换视觉方案，选择会被记住。
- 「仪表盘」页面（侧边栏标题栏图标或命令 `AI 补全: 打开内存监控`）显示：
  - 系统内存大环图、已用 / 总量、swap 总量与已用
  - 每个服务进程的 RSS、CPU 时间、运行时长、模型名、PID
  - 最近 60 个采样点的迷你走势图
- 采样间隔 `completionSwitcher.memory.sampleIntervalMs`（默认 2000ms，最低 1000ms）。

扩展停止时会停掉采样器；切回云端/关闭时不会留下后台轮询。

---

## 设置

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| `completionSwitcher.pythonPath` | 空 | 运行 `mlx_lm.server` 的 Python；留空自动探测 |
| `completionSwitcher.service.mode` | `managed` | `managed` 自管进程 / `external` 执行自定义命令 |
| `completionSwitcher.service.startCommand` | 空 | external 模式启动命令 |
| `completionSwitcher.service.stopCommand` | 空 | external 模式停止命令 |
| `completionSwitcher.service.extraArgs` | `[]` | 追加给 `mlx_lm server` 的参数 |
| `completionSwitcher.autostartOnActivate` | `true` | 本地模式下激活即启动服务 |
| `completionSwitcher.stopServicesOnLeave` | `true` | 切到云端/关闭时停服务并释放模型内存 |
| `completionSwitcher.autocomplete.port` | `1235` | 补全端口 |
| `completionSwitcher.chat.port` | `1234` | 聊天端口 |
| `completionSwitcher.autocomplete.apiBase` | 空 | 自定义补全端点；空 = `http://127.0.0.1:1235/v1` |
| `completionSwitcher.chat.apiBase` | 空 | 自定义聊天端点 |
| `completionSwitcher.autocomplete.contextLength` | `8192` | 补全上下文（4096–16384） |
| `completionSwitcher.chat.contextLength` | `8192` | 聊天上下文（4096–16384） |
| `completionSwitcher.chat.autoStart` | `true` | 与补全服务一起启动聊天服务 |
| `completionSwitcher.modelRoots` | 见上表 | 模型扫描目录（支持 `~`、`${home}`） |
| `completionSwitcher.continue.configPath` | `~/.continue/config.yaml` | Continue 配置路径 |
| `completionSwitcher.continue.syncOnSwitch` | `true` | 切换时写 Continue 配置 |
| `completionSwitcher.continue.legacyCompletionsEndpoint` | `true` | 补全走 `/v1/completions` |
| `completionSwitcher.memory.sampleIntervalMs` | `2000` | 内存采样间隔 |

## 命令

| 命令 | 作用 |
| --- | --- |
| `AI 补全: 打开选择面板` | 打开/聚焦侧边栏 |
| `AI 补全: 快速切换` | 命令面板里三选一 |
| `AI 补全: 使用 GitHub Copilot` / `使用本地模型` / `关闭` | 直接切模式 |
| `AI 补全: 选择补全模型` / `选择聊天模型` | 从扫描结果里选模型（推荐置顶） |
| `AI 补全: 重新扫描本地模型` | 重新扫描并刷新推荐 |
| `AI 补全: 启动本地服务` / `停止本地服务` / `重启补全服务` | 服务生命周期 |
| `AI 补全: 接管旧的本地服务` | 清理旧 launchd agent 并接管端口 |
| `AI 补全: 打开内存监控` | 打开仪表盘 |
| `AI 补全: 打开服务日志` / `打开 Continue 配置` / `打开设置` | 排障入口 |

---

## 开发与安装

环境要求：VS Code ≥ 1.90（本机 1.149.1），Python 3.9+，`pip install -U mlx-lm`。

```bash
# 单元测试（无需 npm，node >= 22 自带 node:test）
node --test test/*.test.js

# 离线打包 vsix（纯 python3，无需 npm/node_modules）
python3 scripts/package_vsix.py

# 安装/更新本机
code --install-extension ../ai-completion-switcher-0.2.11.vsix --force
```

如果机器上没有全局 `node`（例如只装了 VS Code / DeepSeek Harness 自带运行时），把 `node` 换成任意 Node ≥ 22 的绝对路径即可；打包脚本不依赖 node。

目录结构：

```
extension.js        扩展入口：模式切换、模型选择、Continue 同步、状态栏、内存面板
src/models.js       模型扫描 / 元信息推断 / 推荐评分
src/service.js      本地服务生命周期（启动、健康检查、接管、launchd 清理、日志）
src/continueConfig.js  Continue config.yaml 的保注释原位修改
src/memory.js       系统内存 / 进程内存采样、VS Code RSS、已用内存拆分
src/webview.js      侧边栏与仪表盘的 HTML 渲染
src/strings.js      中英双语文案
test/*.test.js      node:test 单元测试（31 个用例，含 webview fake-DOM 渲染测试）
scripts/package_vsix.py  无 npm 依赖的 vsix 打包器
```

## 从 GitHub 复用到其他机器

```bash
git clone <你的仓库地址>
pip install -U mlx-lm            # 或 python -m venv + pip install
python3 scripts/package_vsix.py  # 生成 vsix
code --install-extension ../ai-completion-switcher-0.2.11.vsix --force
```

所有机器相关的东西（Python 路径、端口、模型目录、Continue 路径、启动命令）都在设置里，仓库本身不含任何绝对路径。

发布到 GitHub Marketplace（可选）：

```bash
git init && git add -A && git commit -m "release: v0.2.2"
git remote add origin git@github.com:<你>/ai-completion-switcher.git && git push -u origin main
# 装好 node 后：npx @vscode/vsce publish --packagePath ../ai-completion-switcher-0.2.2.vsix
```

## 升级说明（v0.1.0 → v0.2.0）

v0.1.0 的问题与修复：

- **写死本机路径**：`/Users/fghoxn/...`、launchd plist、固定 python 路径 → 全部改成设置项 + 自动探测，仓库可直接给别的机器用。
- **健康检查用 `/health`**：`mlx_lm.server` 没有这个端点，永远报「未就绪」→ 改为 `/v1/models`，并校验模型路径。
- **启停逻辑不完整**：本地模式不会真正拉起/停止进程 → 重写为基于子进程的服务管理器（含并发串行化、日志、超时、接管外部服务）。
- **Continue 配置手改易坏**：改为保留注释的原地修改（含幂等、CRLF 兼容、旧版 JSON 配置兼容）。
- **只认一个模型**：现在自动扫描全部模型，补全/聊天可分别选择并随时切换。
- **新增**：上下文长度编辑（4096–16384）、内存监控面板、中英双语、状态栏、日志命令。

## 排障

- **「Python 环境缺少 mlx-lm」**：`pip install -U mlx-lm`，或在设置里指到对应解释器（`completionSwitcher.pythonPath`）。
- **端口被占用**：`lsof -nP -iTCP:1235 -sTCP:LISTEN`，停掉旧进程或改端口。
- **模型没出现在列表**：确认目录在 `completionSwitcher.modelRoots` 里、且包含 `config.json` + `*.safetensors`。
- **Continue 没补全**：确认 `~/.continue/config.yaml` 已同步（命令 `AI 补全: 打开 Continue 配置`），并重启 Continue。
- **Copilot 开关没变化**：未安装 GitHub Copilot 扩展时只能改 `github.copilot.enable` 设置；装了 Copilot 会优先调用官方命令。
