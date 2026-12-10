# 可露希尔桌宠

《明日方舟》可露希尔的 Q 版桌面宠物，Windows 免安装版。Electron 实现，全部动画逐帧解码。

## 特性

- **逐帧满帧播放** — 17 段动画共 4400 余帧，走 `ImageDecoder` 硬解，144Hz 屏上稳定 120fps
- **窗沿站立** — 检测其他窗口上边缘，爬上去站着，窗口挪动跟随，关掉掉回桌面
- **硬件挂牌** — 像素挂牌实时显示 CPU / 内存 / 独显占用，按负载变色
- **音乐摆动** — 抓系统回环音算能量，跟着节奏晃
- **天气 / 闹钟** — 语音播报天气，到点开口提醒，气泡用独立透明窗口不裁字
- **控制面板** — 形态 / 外观 / 互动 / 声音 / 提醒 / 天气 六栏可调

## 运行

```bash
npm install
npm start
```

## 打包

```powershell
.\build-portable.ps1
```

产物在 `dist\可露希尔桌宠Web\可露希尔桌宠.exe`，免安装、不写注册表。

## 目录

| 路径 | 说明 |
| --- | --- |
| `main.js` | 主进程：窗口、配置、探针、挂牌、更新检测、全部 IPC |
| `preload.js` | contextBridge 暴露的 pet API |
| `src/player.js` | ClipPlayer：逐帧解码 + ImageBitmap 缓存 + 补帧 |
| `src/pet.js` | 形态、漫游、交互、视线与音乐摆动 |
| `index.html` | 桌宠本体渲染层 |
| `panel.html` | 控制面板 |
| `bubble.html` / `menu.html` / `plate.html` / `update.html` | 气泡、右键菜单、硬件挂牌、更新弹窗 |
| `assets/anim/` | 17 段动画 webp |
| `assets/voice/` | 70 条语音 ogg |
| `docs/` | 发布页（可直接托管到 GitHub Pages） |
| `winprobe.ps1` | 窗口探针，取其他窗口的上边缘坐标 |

## 素材说明

非官方同人作品，角色与素材版权归《明日方舟》及鹰角网络所有，请勿用于商业用途。

## 免责

仅供学习与个人使用。因使用本程序产生的任何问题由使用者自行承担。