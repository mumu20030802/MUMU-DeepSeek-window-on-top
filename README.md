# MUMU-DeepSeek-window on top

<p align="center">
  <img src="icon.svg" width="96" height="96" alt="MUMU-DeepSeek-window on top 插件图标">
</p>

**给 DeepSeek Harness 的 Windows 标题栏加一枚图钉。** 按钮就在最小化按钮左边：点一下，让主窗口保持在其他普通窗口之上；再点一下，取消置顶。

## 功能

- 启用插件后，标题栏右侧、最小化按钮左边会出现一个图钉按钮。
- 鼠标悬停会显示“固定到顶层 · 让 Harness 始终显示在其他窗口之上”。
- 点击后按钮变为品牌色高亮并显示实心图钉，提示变为“已固定到顶层 · 点击取消”。
- 再次点击取消置顶，窗口恢复普通层级。
- 支持用键盘聚焦后按 `Enter` 或 `Space` 切换；读屏会通过 `aria-pressed` 和状态播报获知结果。
- 请求进行中不会丢失键盘焦点；失败时保留上次确认的置顶状态，再次点击即可重试。
- 置顶只改变窗口的 `WS_EX_TOPMOST` 样式，不移动、不缩放窗口，也不抢占焦点。
- 可随亮色 / 暗色主题自适应，并尊重系统的“减少动态效果”设置。

## 安装

1. 在仓库页面点击 **Code → Download ZIP** 并解压，或直接克隆仓库：

   ```bash
   git clone https://github.com/mumu20030802/MUMU-DeepSeek-window-on-top.git
   ```

2. 打开 DeepSeek Harness 的 **插件 → 添加插件 / Add plugin**，选择解压后的仓库目录（包含 `package.json` 的那一层）。
3. 确认插件已启用。此时标题栏右侧、最小化按钮左边就会出现图钉按钮。安装通常无需重启；如果界面尚未刷新，退出并重新打开 DeepSeek Harness 即可。

插件为纯 JavaScript，无额外 npm 依赖，不需要构建；原生窗口调用复用 DeepSeek Harness 安装包自带的运行时，无需运行外部脚本。

## 使用

| 操作 | 效果 |
| --- | --- |
| 点击图钉 | 将 DeepSeek Harness 主窗口固定到顶层 |
| 再次点击 | 取消置顶，恢复普通窗口层级 |
| 键盘聚焦后按 `Enter` 或 `Space` | 切换置顶状态 |
| 关闭或卸载插件 | 移除按钮，并自动释放由本插件设置的置顶状态 |

## 适用范围

- 目标环境：DeepSeek Harness `0.3.0-rc.3` 桌面版，Windows。
- 仅在 Windows 桌面标题栏环境显示按钮；普通浏览器 Web 界面、macOS 和 Linux 不显示或无法启用。
- 在操作系统全屏时隐藏按钮。
- 使用 Windows 标准的置顶层级，不会覆盖锁屏等系统安全界面；其他同样置顶的窗口仍可能位于其上层。

## 实现说明

- `client.js`：在 `shell.overlay` 槽位注册固定按钮。按钮用 DSH 主题令牌适配亮 / 暗主题，带悬停提示、键盘焦点、`aria-pressed` 和请求期间的状态反馈。
- `index.js`：在 DSH Host 注册需要登录会话的 `/deepseek-pin` 接口。`GET /deepseek-pin/state` 读取真实窗口状态，`POST /deepseek-pin/set` 接收 `{ "pinned": true | false }`。
- `win32.js`：通过 DeepSeek Harness 安装包自带的 koffi 调用 Win32 `SetWindowPos` 和 `GetWindowLongW`，按当前 DSH 进程定位主窗口并读取 / 修改 `WS_EX_TOPMOST`。无需额外安装依赖或运行外部脚本。
- 不收集、不上传任何数据，不申请额外系统权限，也不修改 DSH 安装目录。
- `locale/zh.json`、`locale/en.json` 提供中文与英文的插件名称和描述；`icon.svg` 为插件图标。

## 项目结构

```text
MUMU-DeepSeek-window-on-top/
├── index.js             # Host 端：会话鉴权的置顶状态接口
├── win32.js             # 原生 Windows 窗口定位与置顶
├── client.js            # Client 端：标题栏图钉按钮
├── icon.svg             # 插件图标
├── locale/              # 中英文插件信息
├── tests/               # Node 测试
├── cordis.patch.yml     # DSH 插件补丁
├── package.json
├── LICENSE
└── README.md
```

## 开发验证

在仓库根目录使用 Node.js 运行测试；若在 DeepSeek Harness 启动的终端里，可以直接使用其自带的 Node：

```powershell
$env:ELECTRON_RUN_AS_NODE = '1'
& "$env:DSH_NODE_EXECUTABLE" --test
```

常规测试覆盖接口校验、置顶状态同步、窗口选择与客户端注册逻辑。要在运行中的 Windows 桌面上做原生置顶实测，可设置 `$env:DSH_WINDOW_PIN_LIVE = '1'` 后再运行测试；该测试会临时切换当前 DSH 主窗口的置顶状态并恢复原状。

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
