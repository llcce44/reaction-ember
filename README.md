# 荧火 Reaction Ember

[English](#reaction-ember)

录下你的操作时间线和解说，观众在原视频页面同步重现。不搬运原片画面。

荧火是一个浏览器扩展，支持 Chrome、Edge 等 Chromium 内核浏览器。

- 网站：<https://reaction-ember.com>
- 安装说明：<https://reaction-ember.com/download>
- 隐私政策：<https://reaction-ember.com/privacy>

## 它怎么工作

创作者正常看片，扩展录下麦克风里的解说，并记录对播放器的每一次操作：播放、暂停、快进、倒回、变速。分享出去的只有这段声音和一份操作日志。

观众在视频平台上自己打开原片，扩展按日志驱动播放器：创作者暂停，原片就暂停；创作者倒回去，原片也倒回去。

荧火不传输原片。观众需要对原片有正常的观看权限，会员内容仍需自备会员。

## 安装

**应用商店**

入口见[安装说明](https://reaction-ember.com/download)。商店安装的会自动更新。

**离线包**

打不开应用商店时，下载离线包手动加载，一样能用。

1. 在 [Releases](https://github.com/llcce44/reaction-ember/releases/latest) 下载 `reaction-ember-ext.zip`，解压出一个文件夹（里面有 `manifest.json`）。记住它放在哪。
2. 在地址栏输入 `chrome://extensions` 回车。Edge 浏览器是 `edge://extensions`。
3. 页面右上角有个「开发者模式」开关，打开它。
4. 点「加载已解压的扩展程序」，选中第 1 步解压出来的那个文件夹。
5. 点浏览器右上角的拼图图标，把荧火「固定」出来，以后一点就开。

手动安装的不会自动更新，需要偶尔回来下载新的离线包，重新加载一次。

## 怎么用

**看 reaction**

1. 在 [reaction-ember.com](https://reaction-ember.com) 搜索想看的片子，在结果里找一条 reaction，点「一键观看」。扩展会打开原片和 reaction 视频两个标签页，并完成配对。
2. 切到 reaction 视频那个标签页，点一下播放键。
3. 回到原片标签页，点扩展图标，点「开始双标签复现」。

**做 reaction**

1. 打开要看的视频，让它开始播放。点扩展图标，在「录制」里点「开始录制」。
2. 看完后点「停止录制」，再点「导出视频」，把导出的视频发布到哔哩哔哩或 YouTube。
3. 视频发布成功后，在「上传」里填上这条视频的链接，点「上传日志到平台」。

## 支持的平台

| 平台 | 作为原片 | 作为 reaction 视频 |
| --- | :---: | :---: |
| 哔哩哔哩 | ✓ | ✓ |
| YouTube | ✓ | ✓ |
| 腾讯视频 | ✓ | |
| 芒果TV | ✓ | |
| 爱奇艺 国内站（iqiyi.com） | ✓ | |
| 爱奇艺 国际站（iq.com） | ✓ | |
| WeTV | ✓ | |

原片是被 react 的那个视频，也是观众复现时自己打开的那个。reaction 视频是创作者自己发布的那条视频。

爱奇艺的国内站和国际站算两个平台：两边的视频编号不通用，在国内站录的 reaction 要配国内站的原片。

## 权限

浏览器在安装时会列出扩展申请的权限。荧火不申请「读取和更改您在所有网站上的数据」，可访问的网站是一份固定的清单，写在 `manifest.json` 中，可自行核对。逐条说明见[隐私政策](https://reaction-ember.com/privacy)。

仅在点击「开始录制」后，浏览器才会请求麦克风权限。录制的音频保存在本机，不做转写、不做内容分析、不上传。

## 仓库内容

这个仓库就是扩展本身，没有构建步骤。

| 路径 | 内容 |
| --- | --- |
| `manifest.json` | 扩展清单，包含权限和可访问的网站 |
| `src/` | 扩展代码 |
| `_locales/` | 扩展的名称和简介（中文、英文） |
| `icons/` | 图标 |
| `endpoints.json` | 本站地址变更时的备用入口，由扩展读取 |
| `LICENSE` | 许可证全文 |

## 联系

- 问题反馈、合作、版权投诉：reactionember@gmail.com
- Bug 与建议：[GitHub Issues](https://github.com/llcce44/reaction-ember/issues)

## 许可证

本项目以 GNU Affero General Public License v3.0（AGPLv3）发布，完整条款见 [LICENSE](LICENSE)。

版权所有 © 2025-2026 llcce44

---

# Reaction Ember

Record your reaction's timeline and voice. Viewers replay it in sync on the original video page — no footage reuploaded.

Reaction Ember is a browser extension for Chrome, Edge and other Chromium-based browsers.

- Website: <https://reaction-ember.com>
- Install guide: <https://reaction-ember.com/download>
- Privacy policy: <https://reaction-ember.com/privacy>

## How it works

The creator watches a video as usual. The extension records the commentary from the microphone and logs every action on the player: play, pause, seek forward, seek back, speed change. Only that audio and the action log are shared.

Viewers open the original video themselves on the video platform, and the extension drives the player from the log: when the creator pauses, the video pauses; when the creator seeks back, the video seeks back.

Reaction Ember does not transmit the original video. Viewers need normal access to the original video; members-only content still requires a membership.

## Install

**Web store**

See the [install guide](https://reaction-ember.com/download). Store installs update automatically.

**Offline package**

If the store is unreachable, download the offline package and load it manually. It works just the same.

1. Download `reaction-ember-ext.zip` from [Releases](https://github.com/llcce44/reaction-ember/releases/latest) and unzip it into a folder (it contains `manifest.json`). Remember where it is.
2. Type `chrome://extensions` in the address bar and hit Enter. On Edge it's `edge://extensions`.
3. Flip on the "Developer mode" switch in the top-right corner.
4. Click "Load unpacked" and select the folder you unzipped in step 1.
5. Click the puzzle icon in the toolbar and pin Reaction Ember so it's one click away.

Manual installs do not update automatically. Come back now and then, download the new package, and load it again.

## Usage

**Watching a reaction**

1. Search for a title on [reaction-ember.com](https://reaction-ember.com), pick a reaction from the results and click "Watch now". The extension opens the original video and the reaction video in two tabs and pairs them.
2. Switch to the reaction video tab and press play once.
3. Go back to the original video tab, click the extension icon, then click "Start dual-tab playback".

**Making a reaction**

1. Open the video you want to react to and start playing it. Click the extension icon and, on the Record tab, click "Start recording".
2. When you are done, click "Stop recording", then "Export video", and publish the exported video on Bilibili or YouTube.
3. Once the video is published, paste its link on the Upload tab and click "Upload log to platform".

## Supported platforms

| Platform | As the original video | As the reaction video |
| --- | :---: | :---: |
| Bilibili | ✓ | ✓ |
| YouTube | ✓ | ✓ |
| Tencent Video | ✓ | |
| Mango TV | ✓ | |
| iQIYI (iqiyi.com) | ✓ | |
| iQIYI International (iq.com) | ✓ | |
| WeTV | ✓ | |

The original video is the one being reacted to, and the one viewers open themselves for replay. The reaction video is the one the creator publishes.

iqiyi.com and iq.com count as two platforms: their video IDs are not interchangeable, so a reaction recorded on iqiyi.com pairs with the original on iqiyi.com.

## Permissions

Your browser lists an extension's permissions at install time. Reaction Ember does not request "read and change all your data on all websites". The sites it may reach are a fixed list in `manifest.json` and can be verified there. Each entry is explained in the [privacy policy](https://reaction-ember.com/privacy).

The browser requests microphone access only after "Start recording" is pressed. The audio is written to the local machine and is never transcribed, analysed or uploaded.

## What is in this repository

This repository is the extension itself. There is no build step.

| Path | Contents |
| --- | --- |
| `manifest.json` | The extension manifest, including permissions and the sites it may reach |
| `src/` | Extension code |
| `_locales/` | The extension's name and description (Chinese, English) |
| `icons/` | Icons |
| `endpoints.json` | A fallback entry point if the site's address changes, read by the extension |
| `LICENSE` | The full license text |

## Contact

- Feedback, partnerships, copyright complaints: reactionember@gmail.com
- Bugs and suggestions: [GitHub Issues](https://github.com/llcce44/reaction-ember/issues)

## License

Reaction Ember is released under the GNU Affero General Public License v3.0 (AGPLv3). The full terms are in [LICENSE](LICENSE).

Copyright © 2025-2026 llcce44
