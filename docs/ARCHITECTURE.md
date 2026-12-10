# AI Completion Switcher 架构说明

> 对应版本 **v0.2.13**（2026-12）。本文面向想理解实现机制的工程师；文末「第二部分：白话解读」用非技术语言逐章重讲一遍，可以直接跳过技术部分先看白话版，再回来看细节。

---

## 0. 摘要（TL;DR）

AI Completion Switcher 是一个**零第三方运行时依赖**的 VS Code 扩展。它在三种 AI 补全形态之间切换——GitHub Copilot / 本地 MLX 模型 / 关闭——并负责本地推理服务的完整生命周期（发现模型、启动服务、健康检查、清理遗留进程、可视化内存占用），同时把结果同步进 Continue 的配置文件。

核心设计可以概括为四句话：

1. **一个状态机**：`copilot | local | off`，所有副作用（Copilot 开关、Continue 开关、本地服务启停、内存采样器）都由模式切换派生，而不是散落在各个命令里。
2. **两类观测**：`/v1/models` 健康检查回答「服务是否可用」，`footprint`/`vm_stat` 回答「内存花在哪」。
3. **一种文本级配置编辑**：直接对 `~/.continue/config.yaml` 做保留格式的原地补丁，不解析、不重写整份文件。
4. **可移植性优先**：没有任何写死的用户路径；Python、模型目录、Continue 配置、端口、服务启动命令全部可配置或自动探测。

---

## 1. 设计目标与约束

| 目标 | 具体约束 | 落地手段 |
|---|---|---|
| 换机器即可用 | 不能依赖 `/Users/xxx/...` 之类的本机路径 | `~` / `$HOME` 展开、VS Code `globalStorageUri`、可配置路径 + 自动探测 |
| 零依赖 | 不引入 npm 包，不依赖 VS Code 之外的工具链 | 原生 `fs`/`http`/`child_process`；打包脚本用 Python 标准库 |
| 不引入常驻后台 | 不新增 launchd 代理 | 由扩展以「独立进程」`spawn` 推理服务；只对**遗留** launchd 代理做接管和清理 |
| 可测试 | 扫描、推荐、YAML 补丁、内存分解都必须是纯函数 | 模块化拆分 + `node:test` 单元测试 + 无 VS Code 的 smoke harness |
| 失败可恢复 | 启动失败要能回滚，不能留下孤儿进程 | 启动前清场、健康等待超时即 kill、状态文件落盘 |

---

## 2. 总体架构

```
┌────────────────────────────── VS Code ──────────────────────────────┐
│  Activity Bar 侧边栏 Webview      Dashboard Webview        Status Bar │
│  模式 / 模型 / 内存 / 上下文        服务开关 / 历史曲线 / 日志入口     三态指示 │
└───────────────▲──────────────────────▲──────────────────────────▲────┘
                │        postMessage JSON 协议（双向）              │
┌───────────────┴──────────────────────┴──────────────────────────┴────┐
│ Extension Host（Node.js，无第三方依赖）                                │
│                                                                      │
│  Controller（extension.js）—— 单一状态机 + 串行任务队列（runBusy）      │
│   ├─ src/models.js         本地模型发现 / 元数据抽取 / 推荐打分          │
│   ├─ src/service.js        推理服务生命周期：spawn、健康检查、清理       │
│   ├─ src/memory.js         内存遥测：sysctl / vm_stat / footprint / ps  │
│   ├─ src/continueConfig.js Continue config.yaml 无损同步（文本级补丁）    │
│   ├─ src/util.js           进程、HTTP、路径、Python 探测等基础设施        │
│   ├─ src/webview.js        两个 Webview 的单文件 HTML/CSS/JS 生成器      │
│   └─ src/strings.js        中英文文案表                                 │
└──────────────────────────────────────────────────────────────────────┘
        │ spawn (detached)                      │ 读/写（带备份）
        ▼                                       ▼
python -m mlx_lm.server（本地进程）       ~/.continue/config.yaml
```

三条主数据流：

1. **模式切换流**：UI 动作 → `handleAction` → `applyMode` → 设置 Copilot/Continue 开关 → 启停本地服务 → 采样器启停 → `pushState` 回推 UI。
2. **模型发现流**：`scanModels` → 文件系统 DFS → 模型条目/推荐 → 缓存 → UI 下拉框。
3. **内存采样流**：`setInterval(2s)` → 服务状态 → 进程 footprint + 系统内存 → 分解 → `memoryOverride`/实时推送 → UI 图表。

---

## 3. Extension Host 与控制器

### 3.1 激活（`activate` → `Controller.activate`）

1. 创建日志目录 `globalStorage/logs` 与服务状态文件 `globalStorage/services.json`；
2. 实例化 `ServiceManager`（服务生命周期）与 `MemorySampler`（内存采样，`statusProvider` 指向 `ServiceManager.statusAll`）；
3. 注册侧边栏 `WebviewViewProvider`（`retainContextWhenHidden: true`，切换标签页不丢前端状态）与命令、状态栏；
4. 监听 `onDidChangeConfiguration`（`doingConfigChange` 标记防止自己写设置又触发自己的回调）；
5. `cleanupOnActivate`：清掉上次遗留的孤儿推理进程；
6. 恢复 `mode`/`selected` 默认值，若处于本地模式且开启自动启动则 `activateLocalServices()`；
7. 命令面板注册 17 个命令（打开面板、快速切换、选模型、启停服务、内存面板、打开日志、打开 Continue 配置等）。

### 3.2 状态模型

| 状态 | 存储位置 | 说明 |
|---|---|---|
| `mode` | `globalState["completionSwitcher.mode"]` | `copilot`/`local`/`off`，默认 `copilot` |
| `selected` | `globalState["completionSwitcher.selected"]` | `{ autocomplete: modelId, chat: modelId }` |
| `modelsCache` | `globalState["completionSwitcher.modelsCache"]` | 最近一次扫描结果，冷启动首屏直接可渲染 |
| 服务运行态 | `globalStorage/services.json` | 每个角色的 `pid / port / model / startedAt` |
| `memoryOverride` | 内存（Controller 字段） | 模式切换/停止服务后的「一次性快照」，覆盖实时采样用于展示 |

### 3.3 `applyMode` 状态机

所有模式切换都走同一个入口，并且通过 `runBusy` 串行化（UI 显示「正在切换…」）：

| 进入模式 | Copilot | Continue tab 补全 | 本地服务 | 内存采样器 |
|---|---|---|---|---|
| `copilot` | 打开 | 关闭（避免双重补全） | 按 `stopServicesOnLeave` 决定是否停止 | 停止 |
| `local` | 关闭（避免抢补全） | 打开 | 启动并等待健康 | 启动 |
| `off` | 关闭 | 关闭 | 按 `stopServicesOnLeave` 决定是否停止 | 停止 |

细节：

- Copilot 的开关通过 **`github.copilot.*` 命令 + 设置双通道**实现（不同 Copilot 版本命令名不一致，两者都尝试，失败静默降级）；
- Continue 的 tab 补全开关写入 `continue.enableTabAutocomplete`（及 Next Edit 对应设置）；
- 切换到 `local` 时，先 `ensureModelSelection`（没有选择就自动推荐一个）→ `ensureLocalServices`（`startRole` 两个角色）→ 启动 `MemorySampler`；
- 切换到其他模式时，`sampler.stop()` 并立即抓一次快照写入 `memoryOverride`，保证停服务后 UI 不会显示过期内存数据；
- `stopServicesOnLeave` 默认 `false`：切走时**保留**本地服务（下次切回本地更快），但会停止采样；用户可在设置里改为 `true` 彻底释放内存。

### 3.4 状态构建与推送

`buildState()` 聚合：`mode`、`busy`、`message`（一次性 toast）、`services`（每个角色的 pid/port/healthy/model）、`models`、`selected`、`recommended`、`scan`（根目录/错误/耗时）、`memory`（采样快照或 override）、`config`（端口、上下文长度、Continue 路径等）、`copilotDetected`。

`pushState` 会同时刷新侧边栏和 Dashboard；侧边栏前端对频繁推送做了 250ms 防抖 + 焦点保护（见 §8）。

---

## 4. 模型发现（`src/models.js`）

### 4.1 扫描算法

```
roots = 设置项 modelRoots（默认 ~/models, ~/.lmstudio/models,
        ~/.cache/lm-studio/models, ~/.cache/huggingface/hub）
for root in roots: DFS(root, depth ≤ 4, entries ≤ 4000)
    ├─ 目录含 config.json 且含 *.safetensors / *.bin → 视为 MLX 模型目录
    │    → buildModelEntry()，并不再深入
    ├─ 目录含 *.gguf 文件 → buildGgufEntry()（仅展示，不可被 mlx 启动）
    ├─ Hugging Face 缓存：models--org--name/snapshots/<rev>
    │    → displayName 归一化为 "org/name"，walk 进 snapshot 目录
    └─ 其他子目录 → 继续深入
最后 dedupe()：按 (体积, 归一化名) 去重，优先保留非 snapshot 副本
```

要点：

- 模型目录判定是**结构判定**而不是名字猜测：`config.json + 权重文件` 同时存在才算；
- HF 缓存里 snapshot 目录内的权重通常是**指向 blobs 的符号链接**，所以体积统计用 `lstat` 解析链接，避免把链接本身当文件；
- 扫描错误（权限、损坏目录）被收集进 `errors[]`，在 UI 里折叠展示，不阻断整次扫描。

### 4.2 元数据抽取

| 字段 | 来源 |
|---|---|
| `sizeBytes` | 所有权重文件的真实大小之和（分片 shard 自动累加） |
| `quant` | `config.json` 的量化配置，缺失时从目录名推断（`4bit`/`8bit`/`fp16`…） |
| `contextLength` | `max_position_embeddings` / `model_max_length`，缺省视为未知 |
| `hasFim` | `tokenizer_config.json` / `added_tokens.json` 中是否存在 `fim_prefix`/`fim_middle` 等特殊 token |
| `family` | 名称/配置里的家族特征：qwen、llama、gemma、deepseek、mistral、phi… |
| `startable` | 仅有 MLX 权重（safetensors/bin）时可被 `mlx_lm` 启动；GGUF 不可 |

### 4.3 推荐打分（`scoreFor` / `recommendedFor`）

推荐是**规则加权**，不是大模型推断：

- FIM 支持 +「coder」家族 → 补全角色加分；
- 参数量分档：补全偏小（≤2B 响应快），对话偏大（上下文与质量）；
- 显存预算：`max(权重×1.2, 权重+1GB)`，若超过系统内存的合理比例则标记 `tooLarge` 并降权；
- 每个角色（autocomplete/chat）各取最高分；UI 下拉框里用 ★ 标出「推荐」。

> 为什么用估算而不是试跑？启动一次真实模型要几秒到几十秒，而扫描必须秒级完成，所以推荐只做静态估算；真实可用性由「启动 + 健康检查」兜底。

---

## 5. 本地服务编排（`src/service.js`）

### 5.1 角色、端口与状态

| 角色 | 默认端口 | 用途 | 默认模型档位 |
|---|---|---|---|
| `autocomplete` | 1235 | Continue tab 补全（FIM） | 小模型（1.5B–3B） |
| `chat` | 1234 | Continue 对话 | 大模型（3B+，可关闭） |

状态以 `globalStorage/services.json` 落盘（`{ role: { pid, port, model, startedAt } }`），扩展重启后可用它判断「上次的进程是否还活着」。

### 5.2 `startRole` 启动流水线

```
startRole(role, modelPath)
 ├─ serialize(role)           同一角色串行，避免并发启动
 ├─ 若该端口已有健康服务且模型一致 → 直接 adopt（复用，不重复 spawn）
 ├─ 否则清场：
 │    ├─ _stopRole()          按状态文件 kill 旧 pid
 │    ├─ unloadLegacy()       匹配端口的 launchd 代理：launchctl bootout gui/<uid>/<label>
 │    ├─ killStrayServers()   杀掉监听该端口 / 命令行疑似 mlx server 的残余进程
 │    └─ waitPortFree(8s)     确认端口真正空出来
 ├─ spawnDetached:
 │    python -m mlx_lm server --model <path> --port <port>
 │            --host 127.0.0.1 --max-tokens <n> <extraArgs...>
 │    detached + stdio ignore，输出重定向到 globalStorage/logs/<role>.log
 ├─ waitForHealth: GET http://127.0.0.1:<port>/v1/models
 │    240s 上限，500ms 间隔，单次 1.2s 超时
 ├─ 成功 → 写状态文件
 └─ 超时/失败 → kill 刚启动的进程 → 抛错（UI toast）
```

### 5.3 停止与接管

- `stopRole`：kill（SIGTERM，超时 5s 后 SIGKILL）→ `unloadLegacy` → `waitPortFree`；
- `stopAll`：两个角色都停，并让采样器抓一次快照（UI 立即显示真实回落）；
- `detectAdoptable`：发现「端口上已有健康但不由自己管理」的服务时，UI 提示可直接接管；
- **遗留 launchd 接管**（历史遗留问题的兼容机制）：扫描 `launchctl list` 与 `~/Library/LaunchAgents/*.plist`，按「服务命令行里的端口」匹配代理并 `bootout`。v0.2.2 修过一个真实 bug：旧逻辑把 plist 里的 `StartInterval 600` 误当端口号去做正则匹配，导致代理永远 bootout 不掉，端口冲突时反复拉起新进程。

### 5.4 两种服务管理模式

| 模式 | 行为 |
|---|---|
| `managed`（默认） | 扩展自己 spawn / kill `python -m mlx_lm server` |
| `external` | 服务由用户自行运行；UI 的启停按钮执行 `service.startCommand` / `stopCommand` 模板（占位符 `${role}` `${model}` `${port}` `${python}`），健康检查逻辑不变 |

### 5.5 Python 探测

`resolvePython(explicit)` 顺序：设置项 `pythonPath` → `$VIRTUAL_ENV/bin/python` → `~/.venvs/*/bin/python` → `which python3`。候选必须通过 `canImportMlx`（`python -c "import mlx_lm"`）校验；失败时 UI 明确提示 `pip install mlx-lm`，而不是让用户面对一个超时。

---

## 6. 内存遥测（`src/memory.js`）

### 6.1 采样模型

`MemorySampler` 每 2s（可配 1–30s）采样一次，`timer.unref()` 不阻塞扩展退出，环形历史保留 120 个点：

```
sample()
 ├─ statusProvider()            → 两个角色的运行状态
 ├─ readSystemMemory()          → 总量 / 已用 / 可用 / swap（缓存 2s）
 ├─ 每个存活角色: readProcessFootprint(pid) → 本地模型占用
 ├─ readVSCodeRss()             → VS Code 全部进程的 RSS 之和（缓存 2s）
 ├─ computeBreakdown(system, modelsBytes, vscodeBytes)
 └─ sample = { timestamp, system, processes, totalFootprintBytes,
              percentOfSystem, breakdown, modelSlices }
```

### 6.2 三个数据源与真实含义

1. **系统内存**（macOS）：`sysctl hw.memsize` 取总量；`vm_stat` 取页大小并累加 `active + wired + compressor` 作为已用，`free` 作为可用；`sysctl vm.swapusage` 取 swap。Linux 读 `/proc/meminfo`，Windows 用 PowerShell/CIM。
2. **单进程占用**（关键）：macOS 优先 `/usr/bin/footprint -p <pid>` 解析 `phys_footprint:`（Metal 统一内存核算更贴近真实），失败回退 `ps -o rss=`；Linux 读 `/proc/<pid>/status` 的 `VmRSS`；Windows 读 `WorkingSet64`。**RSS 会低估 MLX 的 Metal 分配**，这就是为什么优先用 `footprint`。
3. **VS Code 自身**：`ps -axo pid,comm,rss` 匹配 `Visual Studio Code` / `Code Helper` 等 Electron 进程求和；**故意排除**本地模型服务进程（它们是 extension host 的子进程，单独归到模型账上）。

### 6.3 分解公式（`computeBreakdown`）

```
firmware = max(0, wired − models)          # 内核/驱动等 wired 内存中扣掉模型
accounted = firmware + vscode + models
other     = max(0, used − accounted)       # 其他应用
vscodeTotal = vscode + models              # VS Code 整体（含挂在它下面的模型服务）
percentOfSystem = models / total           # 本地模型占整机内存比例
```

### 6.4 前端归一化

图表以**整机总量 100%** 为基准（而不是「系统已用 = 100%」）：

- 总图三块：**VS Code（含模型）** → **其他应用** → **可用内存**；
- VS Code 块内部再切成 `vscode` 与 `models` 两段，本地模型用深色叠加，一眼能看出「VS Code 里有多少是模型吃掉的」；
- 支持「条状图 / 饼图」两种方案，选择保存在 webview 的 `vscode.setState`，跨重载保留；
- 停服务后（模式非 local 且无健康服务）模型块归零，并用 `memoryOverride` 的一次性快照保证图表不显示旧数据。

---

## 7. Continue 集成（`src/continueConfig.js`）

### 7.1 目标与保证

Continue（tab 补全 + 对话）通过它的 `config.yaml` 指向本地 OpenAI 兼容服务。插件负责把这几个值写进去：`apiBase`、`model`、`contextLength`、FIM 模板、角色声明、`legacyCompletionsEndpoint`。

保证：

- **无损**：文本级补丁，保留注释、缩进、顺序和无关配置；文本没变化就不写；
- **可回滚**：已有文件先备份为 `config.yaml.bak`；
- **可创建**：文件不存在时自动生成带 `models:` 块的最小配置；
- **双格式**：`config.yaml` 与 `config.json` 都支持。

### 7.2 文本级 YAML 编辑算法

```
splitText(text)                 保留 EOL 与行结构
findModelsBlock(lines)          找顶层 `models:` 块
findEntries(lines, block)       收集 `- name:` 条目及其缩进范围
matchEntry(entries, role)       按 provider=lmstudio + roles 匹配补全/对话条目
patchEntry(...)                 setEntryScalar(model/apiBase/contextLength)
                                setNestedScalar(defaultCompletionOptions.*)
                                ensurePromptTemplate / ensureRoles
appendNewEntry(...)             没有匹配条目时追加新条目
ensureModelsBlock(...)          整份文件没有 models 时插到正确位置
```

### 7.3 为什么是「raw FIM + /v1/completions」

Continue 的 tab 补全会把 `{prefix, suffix}` 交给补全模板。本地 `mlx_lm` 服务不提供 chat 风格的补全接口，因此：

- 模板写成原始 FIM 标记：`{{{prefix}}}<|fim_suffix|>{{{suffix}}}<|fim_middle|>`（模型 tokenizer 含 FIM 特殊 token 时）；否则退化为 `{{prefix}}`；
- 同时设置 `legacyCompletionsEndpoint: true`，让 Continue 走 `/v1/completions`（raw prompt），而不是 chat endpoint；
- 这套组合与「Continue 官方对 Ollama/llama.cpp 本地补全」的思路一致，是把 FIM 模型直接对接到 Continue 的标准做法。

---

## 8. Webview 与消息协议

### 8.1 单文件生成

`src/webview.js` 的 `buildHtml({ kind })` 生成完整 HTML（内联 CSS + 内联 JS + `__STATE__` 注入），并设置 CSP：

```
default-src 'none'; style-src 'unsafe-inline';
script-src 'nonce-<随机值>'; img-src data:;
```

没有打包器、没有前端框架、没有外部资源——这既是安全边界，也是「零依赖」的一部分。

### 8.2 消息协议

| 方向 | 消息 | 语义 |
|---|---|---|
| webview → host | `{ type: "ready" }` | 页面就绪，请求首屏 state |
| webview → host | `{ type: "action", action, payload }` | 用户动作（setMode / startService / stopService / applyContext / selectModel / rescan / takeover / openMemory / installContinue / retry…） |
| host → webview | `postState({ state })` | 完整状态快照，前端整体重渲染 |

### 8.3 重渲染稳定性（踩坑后的设计）

后台每 2s 的内存采样会持续推送 state；如果前端在每次推送时重建 DOM，用户正在输入的上下文长度会被重置、展开的模型下拉框会被关掉。所以：

- host 侧推送有 `busy`/`skipStatus` 标记，采样推送走「轻量」路径；
- 前端用 **250ms 防抖**合并连续推送；
- 重渲染前检查「是否有指针按下 / 输入框是否聚焦（`isFormFocused`）」；有则**跳过**本次重建；
- `drafts` 表按 key 保存未提交的用户输入（`model:role`、`ctx:role`），重建时回填；
- 下拉框等原生控件在 `change` 后主动 `blur()` 并清理草稿，避免「选择后弹回旧值」。

---

## 9. 持久化矩阵

| 内容 | 位置 | 生命周期 |
|---|---|---|
| 模式、已选模型、模型缓存 | VS Code `globalState` | 跨窗口保留 |
| 端口、上下文长度、Continue 路径等 | `settings.json`（machine/window scope） | 用户级/工作区级 |
| 服务 pid 状态 | `globalStorage/services.json` | 跟随扩展数据目录 |
| 服务日志 | `globalStorage/logs/<role>.log` | 滚动覆盖，供「打开日志」查看 |
| Continue 的补全/对话配置 | `~/.continue/config.yaml`（可配置） | 插件覆写 + `.bak` 备份 |

---

## 10. 可靠性、安全与测试

- **零依赖**：没有 npm 供应链攻击面；CSP 限制脚本来源；webview 不加载任何远程内容。
- **进程安全**：所有外部命令走 `execFile`/`spawnDetached` 数组参数（不经 shell）；只有 `external` 模式的用户自定义命令模板会经过 shell，且模板由用户自己提供。
- **端口仲裁**：启动前 adopt → 清场 → 等端口空闲 → 健康等待 → 失败回滚；避免「端口冲突 → 反复拉起 → 进程堆积」的经典事故。
- **测试**：`test/*.test.js` 共 31 个用例覆盖扫描/推荐/分解/YAML 补丁/契约；`scripts/smoke_mock.js` 用假 `vscode` 模块渲染两个 webview 的 HTML，断言关键选择器并解析内联脚本语法。
- **CI**：GitHub Actions 在 Ubuntu + Node 22 上跑全部测试，并用纯 Python 打包脚本产出 vsix artifact。

---

## 11. 构建与发布链路

```
源码（extension.js + src/*）
  ├─ node --test test/            # 31 个单元测试
  ├─ scripts/smoke_mock.js        # webview HTML 冒烟
  ├─ scripts/package_vsix.py      # 纯标准库 zip 打包（无需 npm/vsce）
  └─ git tag v* + GitHub Release  # 附件上传 .vsix
```

`package_vsix.py` 的要点：读 `package.json` 生成 `extension.vsixmanifest`、`[Content_Types].xml` 等 VSIX 元数据；把 `\` 归一化成 `/`；可选跳过 source map 与分析文件。因此**打包不需要 npm、vsce 或联网**。

---

## 12. 已知限制与演进方向

1. **推理仅 macOS Apple Silicon**：`mlx_lm` 只支持 Metal；Windows/Linux 不可用（但扫描/内存/配置代码已有跨平台分支，移植到 llama.cpp/Ollama 是增量工作）。
2. **内存估算有偏差**：`footprint` 比 RSS 准，但 unified memory 的分布仍难完全归因；「其他应用」是减法余量。
3. **launchd 接管是启发式**：按端口/程序参数匹配 plist；极端自定义代理可能识别不到。
4. **状态文件可能滞后**：扩展崩溃后 `services.json` 里的 pid 可能已死，靠 `isProcessAlive` 校正，不做守护进程。
5. **Continue 版本漂移**：YAML 结构若大改，文本级补丁需要适配（已有测试兜底）。

---

## 附录 A：文件地图

| 文件 | 职责 | 规模 |
|---|---|---|
| `extension.js` | 激活、Controller 状态机、命令、状态栏、消息路由 | ~1300 行 |
| `src/service.js` | `ServiceManager`：启动/停止/健康检查/接管/日志 | ~490 行 |
| `src/memory.js` | `MemorySampler` + 各平台内存读取与分解 | ~360 行 |
| `src/models.js` | 模型扫描、元数据、推荐打分、去重 | ~490 行 |
| `src/continueConfig.js` | 文本级 YAML/JSON 补丁 | ~650 行 |
| `src/webview.js` | 两个 webview 的 HTML/CSS/JS | ~1200 行 |
| `src/util.js` | 进程/HTTP/Python/路径/格式化工具 | ~530 行 |
| `src/strings.js` | 中英文文案 | ~250 行 |

## 附录 B：关键数据结构

```jsonc
// MemorySampler 的一次采样
{
  "timestamp": 1765370000000,
  "system": { "totalBytes": 17179869184, "usedBytes": 9860000000,
              "wiredBytes": 3000000000, "swapUsedBytes": 800000000 },
  "processes": [
    { "role": "autocomplete", "pid": 5205, "alive": true, "healthy": true,
      "footprintBytes": 1230000000, "model": "Qwen2.5-Coder-3B-Instruct" },
    { "role": "chat", "pid": 40993, "alive": true, "healthy": false,
      "footprintBytes": null }
  ],
  "totalFootprintBytes": 1230000000,
  "percentOfSystem": 7.16,
  "breakdown": {
    "modelsBytes": 1230000000, "vscodeBytes": 1400000000,
    "firmwareBytes": 1770000000, "otherBytes": 5460000000,
    "vscodeTotalBytes": 2630000000, "accountedBytes": 4400000000
  },
  "modelSlices": [
    { "role": "autocomplete", "bytes": 1230000000, "model": "Qwen2.5-Coder-3B-Instruct" }
  ]
}
```

```json
// globalStorage/services.json
{
  "autocomplete": { "pid": 5205, "port": 1235, "model": "Qwen2.5-Coder-3B-Instruct", "startedAt": 1765370000000 },
  "chat": { "pid": 40993, "port": 1234, "model": "gemma-4-E4B-it-MLX-8bit", "startedAt": 1765360000000 }
}
```

## 附录 C：设置项速查

| 设置 | 默认 | 作用 |
|---|---|---|
| `completionSwitcher.pythonPath` | 空（自动探测） | 运行 `mlx_lm` 的 Python |
| `completionSwitcher.service.mode` | `managed` | managed / external |
| `completionSwitcher.service.startCommand` | 空 | external 模式启动命令模板 |
| `completionSwitcher.service.stopCommand` | 空 | external 模式停止命令模板 |
| `completionSwitcher.autocomplete.port` | `1235` | 补全服务端口 |
| `completionSwitcher.chat.port` | `1234` | 对话服务端口 |
| `completionSwitcher.autocomplete.contextLength` | `8192` | 补全上下文（4096–16384） |
| `completionSwitcher.chat.contextLength` | `8192` | 对话上下文（4096–16384） |
| `completionSwitcher.chat.autoStart` | `true` | 是否同时启动对话服务 |
| `completionSwitcher.autostartOnActivate` | `true` | 激活时自动启动本地服务 |
| `completionSwitcher.stopServicesOnLeave` | `false` | 离开本地模式时停止服务以释放内存 |
| `completionSwitcher.modelRoots` | 4 个默认目录 | 模型扫描根目录 |
| `completionSwitcher.continue.configPath` | `~/.continue/config.yaml` | Continue 配置文件 |
| `completionSwitcher.continue.syncOnSwitch` | `true` | 切换时同步 Continue 配置 |
| `completionSwitcher.continue.legacyCompletionsEndpoint` | `true` | 走 `/v1/completions` raw FIM |
| `completionSwitcher.memory.sampleIntervalMs` | `2000` | 内存采样间隔（1000–30000） |

---

# 第二部分：白话解读（给非技术读者）

> 这一部分是给「不想看代码但要弄懂原理」的人准备的。每一节对应上面一章，用日常比喻重讲一遍。

## 13. 这个插件到底是干什么的

你可以把它理解成**电脑上「AI 补全」的总开关 + 调度员**：

- 电脑里其实住着两位「写代码的助手」：一位是云端的 GitHub Copilot，一位是你自己下载到本地的模型（比如 Qwen）；
- 两个助手脾气不同：Copilot 要联网、按量计费；本地模型不联网、不花钱，但吃内存、启动慢；
- 这个插件给你一个开关，让你随时选「用云端 / 用本地 / 都不用」，并且自动把电脑里的一堆杂活（找模型、开服务、看内存、改配置）全部代劳。

## 14. 三种模式

- **云端**：打开 Copilot，同时把本地那套关掉，防止两个助手同时插嘴（会出现两段重复的补全）。
- **本地**：把云端关掉，打开 Continue（一个开源补全插件）的自动补全，让它连到你电脑里跑的本地模型。
- **关闭**：两个都关。

为什么要「防同时插嘴」？因为补全是在你打字的瞬间弹出来的，两个助手抢着弹，就等于弹两次，体验会很乱。

## 15. 模型扫描：像图书管理员盘点书架

第一次点开「本地」时，插件会去几个常见的「书架」里翻：`~/models`、LM Studio 的模型目录、Hugging Face 的缓存目录。

它认模型的方式不是看名字，而是**看结构**：一个文件夹里同时有「说明书」（config.json）和「书页」（权重文件），才算一本完整的书。Hugging Face 缓存里那些带 `models--org--name` 的目录，它也能认出里面的「书页」其实是指向别处的快捷方式，不会把快捷方式当成一本书重复计算。

找到书之后，它会根据书的大小、是否支持「补全专用写法」、适不适合补全/对话，打一个分，把分数最高的标上「推荐」。

## 16. 服务编排：像叫醒厨师、关火、收拾厨房

本地模型不是「打开就能用」的，它需要先启动一个后台程序（推理服务）。插件干的事相当于：

1. **先看厨房里有没有人**：端口上如果已经站着一位状态良好、做同一道菜的厨师，就直接用，不重复叫；
2. **厨房不干净就先清场**：把之前遗留的旧进程、系统里遗留的「开机自动启动项」（launchd）请走，确认灶台（端口）空出来；
3. **叫厨师开工**：启动服务，最多等 240 秒，不断问「你好了吗」；
4. **等不到就关火**：超时或报错就把刚启动的进程杀掉，而不是留一堆半死的进程占内存；
5. **收工**：切换模式时按设置决定是「让厨师待命」还是「关火走人」。

之前那台电脑上「内存居高不下」，主要就是第 2 步没做干净：旧的自动启动项被系统反复拉起，又因为端口被占不断失败，留下了一堆没有用处的进程。插件现在的启动前清场，就是针对这个问题。

## 17. 内存监控：像一份「体检报告」

内存图回答两个问题：**一共多少、被谁吃了**。

- 医生（插件）每 2 秒量一次血：整机内存有多少、已用多少、还有多少空着；
- 同时它会专门去量「两位厨师」（本地模型进程）的「真实饭量」——这里有个门道：普通测量（RSS）只算「吃到嘴里的」，而本地模型用显卡内存（Metal）时，很多是「在厨房里临时摆开的食材」，普通测量看不见，会低估。所以插件优先用 macOS 自带的 `footprint` 工具，量得更准；
- 最后它把总量切成四块：**VS Code 自己（含它调用的模型）**、**其他程序**、**系统固件/驱动**、**可用内存**。VS Code 那块里，还会把「其中模型吃掉多少」单独高亮出来，这样你一眼就能判断：到底是编辑器占内存，还是模型占内存。

## 18. Continue 配置同步：改菜单，但不弄脏排版

Continue 靠一个「配置文件」决定「去哪找补全服务、用什么模型、上下文多长」。插件会帮你去改这份文件，但有三个讲究：

- **只在原文上打补丁**：就像在一份菜单上用便利贴写明「今天 A 号菜换成 B 号」，而不是把整本菜单重印一遍——你原来的注释、排版、其他菜都不动；
- **改之前先备份**：留一份 `config.yaml.bak`，改坏了能回去；
- **没变化就不写**：避免文件时间戳跳来跳去，也避免误改。

另外，本地补全有个「暗号」：Continue 把「光标前文」和「光标后文」（前缀/后缀）交给模型，模型要先看到「这是前缀，这是后缀」的标记，才能接得准。插件会按模型是否认识这些标记，自动选对的写法，并且走老式补全接口（`/v1/completions`）——这是本地模型补全的标准接法。

## 19. 界面为什么不闪、不丢输入

后台每 2 秒就要刷新一次内存数据。如果每次刷新都把整个界面擦掉重画，就会出现：你正在输入「上下文长度」，刚输一半，界面刷新把输入框清空了；或者模型下拉框刚点开，刷新一推，框又合上了。

所以插件做了三件事：**合并刷新**（250 毫秒内的多次刷新只画一次）、**正在操作时暂停重绘**（检测到鼠标按着或输入框有焦点就跳过）、**记住草稿**（没提交的输入先存着，画完再放回去）。

## 20. 为什么换台电脑也能用

所有「地址」都不写死：

- 找 Python 用「问环境变量、问常见安装位置、问系统」的顺序自动试；
- 找模型用可配置的目录列表；
- 找 Continue 配置有默认位置，也能自己改；
- 连服务用「端口」而不是写死完整路径；
- 打包脚本连 npm 都不需要，纯 Python 就能做出安装包。

所以把仓库 clone 到另一台 Mac 上，装好 Python 和 mlx-lm，基本就能直接跑——这也是 v0.2.0 那轮升级最核心的目标。

## 21. 三句话记住这个插件

1. **它管三件事**：切换补全来源、托管本地模型服务的生死、把内存和配置这两件「看不见的事」变成看得见。
2. **它靠两种证据做决定**：服务能不能用要看健康检查，内存花在哪要看真实占用（footprint），不靠猜。
3. **它刻意保持简单**：零依赖、单文件界面、文本级改配置——简单才能在所有机器上稳定工作，也才能让别人一眼看懂。

## 22. 术语表

| 术语 | 一句话解释 |
|---|---|
| 补全（autocomplete） | 你打字时自动出现的「接下来的代码建议」 |
| FIM（Fill-In-the-Middle） | 一种模型训练方式：给出「前文+后文」，让模型填中间；补全专用 |
| 推理服务 | 一个常驻后台程序，把模型加载进内存并提供 HTTP 接口 |
| 端口 | 电脑上服务对外开的「门牌号」，比如 1235、1234 |
| Continue | 一个开源 VS Code 插件，可接各种模型做补全和对话 |
| 上下文长度 | 模型一次能「看到」多少 token（字），越长越聪明但越占内存 |
| launchd | macOS 的「开机自启/守护进程」机制，插件只用来清理遗留项 |
| footprint / RSS | 两种测量进程内存的方式；footprint 更贴近「真实饭量」 |
| VSIX | VS Code 插件的安装包格式 |
