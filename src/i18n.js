(function () {
  'use strict';

  const DICT = {
    appName:        { zh: 'Reaction Ember', en: 'Reaction Ember' },
    tab_watch:      { zh: '复现', en: 'Watch' },
    tab_rec:        { zh: '录制', en: 'Record' },
    tab_edit:       { zh: '剪辑', en: 'Edit' },
    tab_upload:     { zh: '上传', en: 'Upload' },
    badge_idle:     { zh: '待机', en: 'Idle' },
    badge_recording:{ zh: '录制中', en: 'Recording' },
    badge_paused:   { zh: '已暂停', en: 'Paused' },
    badge_playing:  { zh: '复现中', en: 'Playing' },
    ctx_detecting:  { zh: '检测页面中…', en: 'Detecting page…' },
    ctx_info:       { zh: '平台:{platform} · 视频:{videoId}', en: 'Platform: {platform} · Video: {videoId}' },
    unknown:        { zh: '未知', en: 'unknown' },
    langName:       { zh: '中', en: 'EN' },

    rec_start:      { zh: '● 开始录制', en: '● Start recording' },
    rec_stop:       { zh: '■ 停止录制', en: '■ Stop recording' },
    rec_pause:      { zh: '⏸ 暂停录制', en: '⏸ Pause' },
    rec_resume:     { zh: '▶ 继续录制', en: '▶ Resume' },
    rec_continue:   { zh: '↳ 接着上次录(需先粘贴/载入旧 JSON)', en: '↳ Continue last (paste/load old JSON first)' },
    msg_wasmKernel: {
      zh: '尚未连接到此页面的播放器。请等视频开始播放后再打开扩展;若刷新后仍无法连接,腾讯视频的内容也可改用 WeTV(wetv.vip)。',
      en: 'Not yet connected to this page\'s player. Wait until the video has started playing, then open the extension; if it still cannot connect after a refresh, Tencent content can also be used via WeTV (wetv.vip).'},
    msg_exportNeedsAudio: { zh: '本次录制缺少此前段的音频(仅凭 JSON 续录,或停止后刷新过页面),无法打包为完整的 .reaction。请分别导出「纯音频」和「日志 JSON」,之后在「剪辑」标签页通过「导入 音频+日志」重新打包。',
                            en: 'This recording is missing the audio of the earlier segment (continued from JSON only, or the page was refreshed after stopping), so it cannot be packaged as a complete .reaction. Export "Audio only" and "Log JSON" separately, then repackage via "Import audio+log" on the Edit tab.' },
    msg_stopRecFirst: { zh: '先停止录制,再导出', en: 'Stop recording first, then export' },
    msg_stopReplayFirst: { zh: '当前标签页正在复现中。先到「复现」标签点「■ 停止复现」,才能接着上次录。',
                           en: 'This tab is replaying. Go to the Replay tab and click "■ Stop replay" first to continue recording.' },
    msg_replayStopped:   { zh: '已停止复现。录制和日志都还在。', en: 'Replay stopped. Your recording and log are kept.' },
    edit_stopReplayFirst:{ zh: '复现进行中。请先到「复现」标签点「■ 停止复现」,再预览。', en: 'A replay is running. Go to the Replay tab and click "■ Stop replay" first, then preview.' },
    edit_impSplitStep2: { zh: '② 再选日志 JSON', en: '② Now pick the log JSON' },
    msg_pickedAudioNext: { zh: '已选择音频。再次点击上方按钮选择日志 JSON。',
                           en: 'Audio selected. Click the button above again to select the log JSON.'},
    rec_keepBoth: {
      zh: '如需在其他设备上续录,请同时保存<b>音频文件与日志 JSON</b> —— JSON 不含音频,仅凭 JSON 续录,成品将缺少这一段录音。',
      en: 'To continue recording on another device later, keep <b>both the audio file and the log JSON</b> — JSON contains no audio, and continuing from the JSON alone will leave that segment\'s sound out of the result.'},
    rec_continueWarn: { zh: '⚠ 该 JSON 不含音频,导出的成品将缺少这一段声音',
                        en: '⚠ This JSON contains no audio; the exported result will be missing that segment\'s sound'},
    rec_continueAnyway: { zh: '↳ 我知道了,仍要接着录', en: '↳ Understood, continue anyway' },
    msg_audioLost: {
      zh: '共 {n} 段录音,其中 {m} 段的音频当前不可用:页面已刷新或重新加载导致临时音频失效,或该 JSON 本身不含音频。',
      en: '{n} recorded segment(s), {m} of which have audio that is currently unavailable: the page was refreshed or reloaded and the temporary audio has expired, or this JSON contains no audio.'},
    msg_replayNoAudio: {
      zh: '该 JSON 的音频不可用,复现仅同步画面、无解说声音。如需声音,请使用 .reaction 直链。',
      en: 'The audio in this JSON is unavailable; replay will sync the video only, without commentary. For sound, use a .reaction direct link.'},
    msg_noPriorAudio: {
      zh: '该 JSON 不含此前的录音。音频仅保存在 .reaction 或 .webm 文件中,JSON 仅包含操作时间轴 —— 继续录制后导出的成品将<b>仅含本次录制的声音</b>。若保留有此前导出的音频文件,可在导出音频后自行拼接。<br>如需 .reaction 格式用于直链分享,可通过「剪辑」标签页的「导入 音频+日志」重新打包。<br>再次点击按钮即可继续。',
      en: 'This JSON contains no earlier recording. Audio is stored only in .reaction or .webm files; JSON holds the action timeline only — the result exported after continuing will <b>contain only the audio recorded in this session</b>. If the earlier exported audio file was kept, the exported audio files can be joined manually.<br>If a .reaction file is needed for direct-link sharing, repackage it via Edit → Import audio+log.<br>Click the button again to continue.'},
    rec_continueNote:{ zh: '续录说明:先在「复现」标签页的「高级:手动粘贴 JSON」框中粘贴此前的 reaction JSON(或录制完成后自动出现的 JSON),再回到此处点击「接着上次录」接续新的一段。(暂不支持直接使用 .reaction 链接续录)<br><b>注意:JSON 不含音频。</b>在其他设备上续录时,若仅携带 JSON,成品将仅含新录制的一段;如需保留此前的声音,请同时携带当时导出的音频文件。',
                       en: 'Continuing a recording: first paste the previous reaction JSON (or the JSON shown after recording) into "Advanced: paste JSON manually" on the "Watch" tab, then return here and click "Continue last" to record a further segment. (Continuing directly from a .reaction link is not yet supported.)<br><b>Note: JSON contains no audio.</b> When continuing on another device with the JSON alone, the result will contain only the newly recorded segment; to keep the earlier sound, bring the exported audio file as well.'},
    rec_exportReaction:{ zh: '⬇ 导出 .reaction 文件(含音频+日志)', en: '⬇ Export .reaction file (audio + log)' },
    rec_exportAudio:{ zh: '⬇ 纯音频', en: '⬇ Audio only' },
    rec_exportLog:  { zh: '⬇ 日志 JSON', en: '⬇ Log JSON' },
    rec_exportVideo:{ zh: '⬇ 导出视频(可直接上传 YouTube / B站)', en: '⬇ Export video (ready for YouTube / Bilibili)' },
    rec_videoCardLabel:{ zh: '视频画面', en: 'Video picture' },
    rec_cardBi:     { zh: '双语说明卡', en: 'Bilingual card' },
    rec_cardSingle: { zh: '单语说明卡', en: 'One language' },
    rec_cardCustom: { zh: '自选图片…', en: 'My image…' },
    rec_cardCustomTip:{ zh: '点击换一张图', en: 'Click to choose another image' },
    rec_cardCustomFail:{ zh: '这张图片读不出来,请换一张 PNG / JPG。', en: 'This image could not be read. Please pick a PNG or JPG.' },
    rec_exportNote: { zh: '发布 reaction 视频:用「导出视频」得到一个带画面的 webm,直接上传到 B站/YouTube 即可,不需要转格式(B站和 YouTube 不收纯音频;把纯音频拿去在线转 mp4 也不行,转出来还是没有画面)。画面默认是一张说明卡,告诉观众怎么用荧火同步看原片,也可以换成自选图片。「纯音频」留给想自己配画面的人:用剪辑软件时请把音频放在 0 秒,不要裁剪、不要变速,否则发布的视频会和日志对不上。「日志 JSON」上传到平台,或交给观看者粘贴。需要剪辑请用本扩展的「剪辑」页,它会同步改好日志。',
                       en: 'Publishing the reaction video: "Export video" gives a webm with a picture that can be uploaded to Bilibili/YouTube as is, no conversion needed (they do not accept audio-only files, and converting the audio to mp4 online does not help because there is still no picture). The picture is an info card telling viewers how to watch in sync with Reaction Ember; it can be replaced with an image. "Audio only" is for adding a picture in a video editor: put the audio at 0:00 and do not trim or change speed, or the published video will no longer match the log. Upload "Log JSON" to the platform or hand it to viewers. To cut the recording, use the Edit tab here, which fixes the log at the same time.' },
    ve_fetching:    { zh: '取回音频…', en: 'Collecting audio…' },
    ve_muxing:      { zh: '封装视频…', en: 'Building video…' },
    ve_realtime:    { zh: '正在实时合成视频:需要和录音一样长的时间,请保持本页面在前台、不要关闭…', en: 'Rendering the video in real time: this takes as long as the recording. Keep this page in front and open…' },
    ve_finish:      { zh: '完成', en: 'Done' },
    ve_done:        { zh: '已导出视频(webm)。可直接上传到 YouTube / B站 作为 reaction 视频,不需要转格式。', en: 'Video exported (webm). Upload it to YouTube / Bilibili as the reaction video; no conversion needed.' },
    ve_doneEdit:    { zh: '已导出 视频(webm,可直接上传)+ 日志(json)。', en: 'Exported video (webm, ready to upload) + log (json).' },
    ve_fail:        { zh: '导出视频失败:', en: 'Video export failed: ' },
    ve_noAudio:     { zh: '没有可导出的录音', en: 'No recording to export' },
    ve_audioGone:   { zh: '没有可用音频(临时音频可能已失效)', en: 'No audio available (the temporary audio may have expired)' },
    ve_needReload:  { zh: '导出视频的组件没有加载。请刷新本页面后重试。', en: 'The video export component is not loaded. Reload this page and try again.' },
    prepProgress:   { zh: '准备中…', en: 'Preparing…' },

    edit_title:     { zh: '剪辑工具 (本地)', en: 'Edit tools (local)' },
    edit_intro:     { zh: '导入 .reaction 或 音频+日志,标记区间删除/保留(可多段累积),日志会自动重算,再导出。拖动时间条时若当前在视频页会同步预览。',
                       en: 'Import a .reaction or audio+log, mark ranges to delete/keep (multiple cuts allowed), the log is recomputed automatically, then export. Dragging the timeline previews on the video page if open.' },
    edit_partWarn:  { zh: '⚠ 注意:带选集切换的 reaction(包含多个分P)暂不支持剪辑,导入会被拒绝。此类 reaction 请录制完成后直接使用。',
                       en: '⚠ Note: reactions with multi-part switching (covering several parts) cannot be edited yet and will be rejected on import. Use such reactions as recorded.'},
    edit_impReaction:{ zh: '导入 .reaction', en: 'Import .reaction' },
    edit_impSplit:  { zh: '导入 音频+日志', en: 'Import audio + log' },
    edit_notImported:{ zh: '未导入', en: 'Not imported' },
    edit_markA:     { zh: '标记 A', en: 'Mark A' },
    edit_markB:     { zh: '标记 B', en: 'Mark B' },
    edit_delAB:     { zh: '删除 A↔B 之间', en: 'Delete A↔B' },
    edit_keepAB:    { zh: '只留 A↔B', en: 'Keep A↔B only' },
    edit_undo:      { zh: '撤销上一刀', en: 'Undo last cut' },
    edit_resetAll:  { zh: '还原全部', en: 'Reset all' },
    edit_keepFull:  { zh: '保留:全部', en: 'Keeping: all' },
    edit_keepStat:  { zh: '保留:{newTotal} / 原 {origTotal} · 已剪 {cuts} 刀', en: 'Keeping: {newTotal} / orig {origTotal} · {cuts} cut(s)' },
    edit_exportReaction:{ zh: '导出 .reaction', en: 'Export .reaction' },
    edit_exportSplit:{ zh: '导出 音频+日志', en: 'Export audio + log' },
    edit_exportVideo:{ zh: '导出 视频+日志', en: 'Export video + log' },
    edit_exportVideoNote:{ zh: '「视频+日志」里的视频可直接上传 YouTube / B站;画面在「录制」页的「视频画面」里选。', en: 'The video in "video + log" can be uploaded to YouTube / Bilibili as is; choose its picture under "Video picture" on the Record tab.' },

    up_intro:       { zh: '把你的操作日志关联到已发布的 reaction 视频,观看者用扩展贴你的视频链接即可同步。<br>编辑密钥由扩展自动保存,更新同一视频无需手动管理。建议在<b>剪辑定稿、视频发布成功后</b>再上传。<br><span style="color:var(--muted)">如果只想在朋友之间分享、不公开,建议直接导出 .reaction 文件用直链分享复现,不必上传到这里。</span>',
                       en: 'Associate your action log with a published reaction video; viewers paste your video link in the extension to sync.<br>The edit key is saved automatically—updating the same video needs no manual steps. Best to upload <b>after editing is final and the video is published</b>.<br><span style="color:var(--muted)">If you only want to share privately among friends, export a .reaction file and share it via a direct link instead of uploading here.</span>' },
    up_keyNote1:    { zh: '编辑密钥由扩展自动保存,更新同一视频无需手动管理。建议在', en: 'The edit key is saved automatically; updating the same video needs no manual steps. Best to upload' },
    up_keyNote2:    { zh: '剪辑定稿、视频发布成功后', en: 'after editing is final and the video is published' },
    up_keyNote3:    { zh: '再上传。', en: '.' },
    up_urlLabel:    { zh: '① reaction 视频链接(B站 / YouTube)', en: '① Reaction video link (Bilibili / YouTube)'},
    up_sourceLabel: { zh: '② 日志来源', en: '② Log source' },
    up_pickJson:    { zh: '选 JSON 文件', en: 'Pick JSON file' },
    up_useCurrent:  { zh: '用当前录制', en: 'Use current recording' },
    up_noFile:      { zh: '未选择文件', en: 'No file selected' },
    up_submit:      { zh: '⬆ 上传日志到平台', en: '⬆ Upload log to platform' },
    up_title:       { zh: '上传日志到平台', en: 'Upload log to platform' },
    up_agree:       { zh: '我确认这是我自己创作的 reaction,内容合法、不侵犯他人权利,并已阅读<a href="https://reaction-ember.com/privacy" target="_blank" style="color:var(--acc-text)">隐私政策</a>。', en: 'I confirm this is my own reaction, that it is lawful and does not infringe others\' rights, and I have read the <a href="https://reaction-ember.com/privacy" target="_blank" style="color:var(--acc-text)">Privacy Policy</a>.' },
    up_agreeRequired: { zh: '请先勾选确认框再上传', en: 'Please check the confirmation box before uploading' },
    up_nameLabel:   { zh: '③ 名字(可留空,匿名)', en: '③ Name (optional, anonymous if blank)'},
    up_namePh:      { zh: '例如:某某的reaction频道', en: 'e.g. Your channel name' },
    up_langLabel:   { zh: '④ reaction 语言(可留空)', en: '④ Reaction language (optional)' },
    up_langPh:      { zh: '选择或输入语言,如「中文」', en: 'Pick or type a language, e.g. "English"' },
    up_tagLabel:    { zh: '④ 标签(便于观众搜索,最多 10 个)', en: '④ Tags (help viewers find it, up to 10)' },
    up_tagPh:       { zh: '输入标签后回车添加', en: 'Type a tag and press Enter' },

    watch_fileMode: { zh: '文件模式', en: 'File mode' },
    watch_dualMode: { zh: '双标签模式', en: 'Dual-tab mode' },
    watch_dualStep1:{ zh: '① 在和原片同一个浏览器窗口里,新开一个标签页打开 reactioner 的视频。等它加载完、确认能正常播放后,暂停。', en: '① In the same browser window as the original, open a new tab with the reactioner\'s video. Once it loads and plays fine, pause it.' },
    watch_dualStep2:{ zh: '② 就在那个 reaction 视频的标签页里,点下面的「标记当前标签为 reaction 视频」按钮。扩展会自动从平台获取对应的操作日志。', en: '② On that reaction-video tab, click the "Mark this tab as the reaction video" button below. The extension auto-fetches the matching log from the platform.' },
    watch_dualStep3:{ zh: '③ 切回原片标签页,点「开始双标签复现」。(只有平台上没有这条 reaction 的日志时,才需要展开下面的框手动粘贴 JSON。)', en: '③ Switch back to the original-video tab and click "Start dual-tab playback". (Only if the platform has no log for this reaction do you need to expand the box below and paste JSON manually.)' },
    watch_markSlave:{ zh: '标记当前标签为 reaction 视频', en: 'Mark this tab as the reaction video' },
    watch_slaveNone:{ zh: '从标签:未设置', en: 'Reaction tab: not set' },
    watch_slaveMarking:{ zh: '从标签:标记中…', en: 'Reaction tab: marking…' },
    watch_slaveSet: { zh: '从标签:', en: 'Reaction tab: ' },
    watch_jsonSummary:{ zh: 'reaction 日志(标记后通常自动获取,无需展开;平台没有时才手动粘贴)', en: 'Reaction log (usually auto-fetched after marking — no need to open; paste manually only if the platform has none)' },
    watch_jsonPh:   { zh: '(标记后会自动从平台获取;也可手动粘贴 reaction JSON)', en: '(Auto-fetched from the platform after marking; or paste the reaction JSON)' },
    watch_offsetOrig:{ zh: '原片对齐(秒)', en: 'Align original (s)' },
    watch_startDual:{ zh: '▶ 开始双标签复现', en: '▶ Start dual-tab playback' },
    watch_urlPh:    { zh: '贴 .reaction 链接,点载入', en: 'Paste a .reaction link, then Load' },
    watch_load:     { zh: '载入', en: 'Load' },
    watch_fileHint: { zh: '粘贴 .reaction 链接后点击「载入」开始复现。切换视频后复现自动结束;链接会保留,在新视频上点击「载入」即可重新复现。',
                       en: 'Paste a .reaction link and click "Load" to start replay. Switching videos ends the replay; the link is kept, so click "Load" again on the new video to replay.'},
    watch_offsetVer:{ zh: '版本对齐(秒)', en: 'Version align (s)' },
    watch_jsonPh2:  { zh: '或粘贴 reaction JSON;录制完这里也会出现可分享的 JSON', en: 'Or paste a reaction JSON; the shareable JSON also appears here after recording' },
    watch_advanced: { zh: '高级:手动粘贴 JSON', en: 'Advanced: paste JSON manually' },
    watch_startJson:{ zh: '▶ 用上面的 JSON 开始复现', en: '▶ Start playback with the JSON above' },
    ov_playing:     { zh: '复现中', en: 'Playing' },
    ov_pausedState: { zh: '已暂停', en: 'Paused' },
    ov_idle:        { zh: '待机', en: 'Idle' },
    ov_play:        { zh: '播放', en: 'Play' },
    ov_pause:       { zh: '暂停', en: 'Pause' },
    ov_fadeTitle:   { zh: '调整透明度', en: 'Adjust opacity' },
    ov_gripTitle:   { zh: '拖动调整宽度', en: 'Drag to resize' },
    ov_audioBlocked:{ zh: '🔇 点击 ▶ 启用解说声音', en: '🔇 Click ▶ to enable commentary audio' },
    watch_floatBtn: { zh: '⇱ 浮到视频页面上(时间线更长)', en: '⇱ Float on the video page (longer timeline)' },
    watch_stopBtn:  { zh: '■ 停止复现', en: '■ Stop replay' },
    watch_stopTitle:{ zh: '停止当前复现,录制和日志都保留', en: 'Stop the current replay; recording and log are kept' },
    watch_hideCtrl: { zh: '复现时隐藏视频播放器控件', en: 'Hide player controls during playback' },
    watch_volume:   { zh: 'Reaction 音量', en: 'Reaction volume' },

    resetBtn:       { zh: '↺ 重置(清空所有)', en: '↺ Reset (clear all)' },
    feedbackLink:   { zh: '反馈问题 / 联络', en: 'Feedback / Contact' },
    feedbackSubject:{ zh: 'Reaction Ember 反馈', en: 'Reaction Ember Feedback' },
    feedbackBodyHint:{ zh: '请描述你遇到的问题(操作步骤、期望结果、实际结果):', en: 'Please describe the problem (steps, expected result, actual result):' },
    stat_master:    { zh: '主时钟', en: 'Master clock' },
    stat_expected:  { zh: '源视频应在', en: 'Source expected' },
    stat_actual:    { zh: '源视频实际', en: 'Source actual' },
    stat_drift:     { zh: '漂移', en: 'Drift' },
    stat_events:    { zh: '已记录事件', en: 'Events recorded' },

    sum_title:      { zh: 'reaction 概要', en: 'Reaction summary' },
    sum_hint:       { zh: '(仅提示,实际可用任意原片)', en: '(hint only; any original video works)' },
    sum_platform:   { zh: '建议原片平台:{platform}', en: 'Suggested platform: {platform}' },
    sum_videoId:    { zh: ' · 编号 {videoId}', en: ' · ID {videoId}' },
    sum_parts:      { zh: '包含选集:第 {list} 集', en: 'Includes parts: {list}' },
    sum_part1:      { zh: '选集:第 {p} 集', en: 'Part: {p}' },
    sum_single:     { zh: '单视频(无多选集)', en: 'Single video (no multi-part)' },

    plat_bilibili:  { zh: 'B站', en: 'Bilibili' },
    plat_youtube:   { zh: 'YouTube', en: 'YouTube' },
    plat_qq:        { zh: '腾讯视频', en: 'Tencent Video' },
    plat_mgtv:      { zh: '芒果TV', en: 'MGTV' },
    plat_iqiyi:     { zh: '爱奇艺', en: 'iQIYI' },
    plat_iq:        { zh: '爱奇艺国际', en: 'iQIYI Global' },
    plat_wetv:      { zh: 'WeTV', en: 'WeTV' },

    msg_noVideoPage:{ zh: '请在受支持的视频播放页打开本扩展(YouTube / 哔哩哔哩 / 芒果TV / 爱奇艺 / 腾讯视频 / WeTV 的视频页)。',
                       en: 'Open this extension on a supported video page (YouTube / Bilibili / MGTV / iQIYI / Tencent Video / WeTV).' },
    msg_connectFail:{ zh: '连接视频页失败。请刷新该视频页面后重新打开扩展。', en: 'Failed to connect to the video page. Refresh the video page, then open the extension again.'},
    msg_jsonParseFail:{ zh: 'JSON 解析失败', en: 'JSON parse failed' },
    msg_jsonInvalid:{ zh: 'JSON 解析失败,请粘贴有效的 reaction 操作日志。', en: 'JSON parse failed. Please paste a valid reaction log.' },
    msg_restored:   { zh: '已恢复上次录制的 JSON。', en: 'Restored the last recorded JSON.' },
    msg_pasteFirst: { zh: '请先在输入框中粘贴需要接续的 reaction JSON', en: 'Paste the reaction JSON to continue from into the input box first'},
    msg_noContinue: { zh: '该 JSON 没有可接续的内容', en: 'This JSON has nothing to continue from' },
    msg_dualStarted:{ zh: '双标签复现已启动。使用上方播放器控制,原片将跟随 reaction 视频。', en: 'Dual-tab playback started. Use the player above to control it; the original will follow the reaction video.'},
    msg_markFirst:  { zh: '请先标记 reaction 视频标签(第②步)。', en: 'Mark the reaction video tab first (step ②).' },
    msg_pickJsonFirst:{ zh: '请先选择 JSON 文件', en: 'Pick a JSON file first' },
    msg_noLogToUpload:{ zh: '当前没有已录制的日志(请先在视频页录制,或改为选择文件)', en: 'No recorded log (record on a video page first, or choose a file instead)'},
    msg_noVideoPage_dyn:{ zh: '请在受支持的视频播放页打开本扩展({list} 的视频页)。', en: 'Please open this extension on a supported video page ({list}).' },
    rec_recording:{ zh: '录制中', en: 'Recording' },
    rec_micLabel:  { zh: '麦克风', en: 'Microphone' },
    rec_micDefault:{ zh: '系统默认', en: 'System default' },
    rec_micInputs: { zh: '{n} 个输入', en: '{n} inputs' },
    rec_micMenuHead:{ zh: '输入设备', en: 'Input devices' },
    rec_micMenuFoot:{ zh: '插拔设备后列表自动刷新', en: 'List refreshes when devices are plugged in or out' },
    rec_micMissing:{ zh: '上次用的「{label}」不在了,已改用系统默认', en: '"{label}" from last time is gone; using the system default' },
    rec_micTest:   { zh: '试音', en: 'Test' },
    rec_micTestHint:{ zh: '开口说两句,橙条在动就对了', en: 'Say a few words. If the orange bar moves, you are set.' },
    rec_sampleLabel:{ zh: '采样', en: 'Sample rate' },
    ad_sysDefault: { zh: '系统默认', en: 'System default' },
    ad_builtin:    { zh: '内建', en: 'Built-in' },
    ad_virtual:    { zh: '虚拟设备 · 通常不是你的声音', en: 'Virtual device · usually not your voice' },
    ad_btMic:      { zh: '蓝牙 · 当麦克风用时音质会降到 16 kHz', en: 'Bluetooth · drops to 16 kHz when used as a mic' },
    ad_bt:         { zh: '蓝牙', en: 'Bluetooth' },
    ad_display:    { zh: '显示器', en: 'Display' },
    ad_mono:       { zh: '单声道', en: 'mono' },
    ad_stereo:     { zh: '立体声', en: 'stereo' },
    rec_checkTitle:{ zh: '正在确认能听到你', en: 'Checking that we can hear you' },
    rec_checkCount:{ zh: '{n} / 3 秒', en: '{n} / 3 s' },
    rec_checkHeard:{ zh: '听得到', en: 'We can hear you' },
    alert_silentTitle:{ zh: '3 秒没听到声音', en: 'No sound for 3 seconds' },
    alert_silentBody:{ zh: '「{label}」一直是静音电平。录制没有停,但这段可能是空的。', en: '"{label}" has stayed at silence level. Recording has not stopped, but this part may be empty.' },
    alert_cause1:  { zh: '系统设置 → 声音 → 输入,音量不是 0', en: 'System Settings → Sound → Input: volume is not 0' },
    alert_cause2:  { zh: '耳机线控或麦克风上的静音键没按下', en: 'The mute switch on the headset or mic is not engaged' },
    alert_cause3:  { zh: '会议软件没有独占这支麦克风', en: 'No meeting app is holding this microphone' },
    alert_switch:  { zh: '换一个麦克风', en: 'Switch microphone' },
    alert_continue:{ zh: '继续录', en: 'Keep recording' },
    alert_resume:  { zh: '继续录', en: 'Resume' },
    alert_unplugTitle:{ zh: '麦克风断开了', en: 'Microphone disconnected' },
    alert_unplugBody:{ zh: '「{label}」已断开。录制已暂停,换一个麦克风后继续。', en: '"{label}" was disconnected. Recording is paused; pick another microphone to continue.' },
    perm_title:    { zh: '还没拿到麦克风权限', en: 'Microphone permission not granted yet' },
    perm_body:     { zh: '点一下按钮,浏览器会在原片页面弹出授权框,选「允许」就行。之后这里会列出你所有的麦克风。', en: 'Click the button and the browser will ask on the video page. Choose "Allow", and all your microphones will be listed here.' },
    perm_btn:      { zh: '授权麦克风', en: 'Allow microphone' },
    perm_deniedTitle:{ zh: '这个网站的麦克风被拒绝了', en: 'Microphone is blocked on this site' },
    perm_deniedBody:{ zh: '浏览器记住了之前的「拒绝」,现在不会再弹授权框。按下面三步改回来。', en: 'The browser remembered an earlier "Block" and will not ask again. Change it back in three steps.' },
    perm_stepsHead:{ zh: '之前点过「拒绝」?', en: 'Clicked "Block" before?' },
    perm_step1:    { zh: '打开{link}', en: 'Open {link}' },
    perm_step1Link:{ zh: '这个网站的权限设置', en: 'this site\'s permission settings' },
    perm_step2:    { zh: '把「麦克风」改成「允许」', en: 'Set "Microphone" to "Allow"' },
    perm_step3:    { zh: '回到这里,麦克风列表会自己出现(没出现就刷新原片页)', en: 'Come back here; the list appears by itself (reload the video page if it does not)' },
    out_label:     { zh: '解说声音输出到', en: 'Commentary audio output' },
    out_aside:     { zh: '原片声音不受影响', en: 'Original audio is unaffected' },
    out_menuHead:  { zh: '输出设备', en: 'Output devices' },
    out_system:    { zh: '跟随系统', en: 'Follow system' },
    out_systemNow: { zh: '现在是 {label}', en: 'Currently {label}' },
    out_test:      { zh: '试听', en: 'Test' },
    out_needPerm:  { zh: '授权麦克风后可选择其他设备', en: 'Allow the microphone to pick other devices' },
    out_testFail:  { zh: '原片页还没允许自动出声,先在原片页面点一下,再试听', en: 'The video page has not allowed sound yet. Click once on the video page, then test again.' },
    out_unsupported:{ zh: '这个浏览器不支持切换输出设备,解说仍走系统默认', en: 'This browser cannot switch output devices; commentary stays on the system default' },
    msg_micFallback:{ zh: '上次选择的麦克风不可用,已改用系统默认设备。', en: 'The previously selected microphone is unavailable; using the system default instead.' },
    msg_micSwitchFail:{ zh: '切换失败:{msg}', en: 'Switch failed: {msg}' },
    msg_micNoSwitchRec:{ zh: '这次录制没能走混音通道,录制中不能换麦克风;停止后再换。', en: 'This recording could not use the mixing path, so the microphone cannot be switched mid-recording; stop first.' },
    ct_detecting:{ zh: '检测当前页面…', en: 'Detecting page…' },
    ct_ready:{ zh: '已就绪,可以复现', en: 'Ready to replay' },
    ct_noVideo:{ zh: '未检测到视频页', en: 'No video page detected' },
    ct_noVideoSub:{ zh: '请在受支持的原片页打开', en: 'Open on a supported video page' },
    msg_uploadPaused_title:{ zh: '该平台暂时不接受上传', en: 'Uploads paused for this platform' },
    msg_uploadPaused_body:{ zh: '该平台目前暂停收录新内容。已录制的日志不受影响:可导出为 .reaction 文件自行保存,上传至网盘或图床获取直链后,通过「文件模式」粘贴直链分享复现。', en: 'This platform is temporarily not accepting new uploads. The recorded log is unaffected: export it as a .reaction file, upload it to a cloud drive or file host to obtain a direct link, and share it for replay through "File mode".'},
    msg_uploadPaused_export:{ zh: '导出 .reaction 文件保存', en: 'Export .reaction file' },
    msg_ridLabel:{ zh: 'reaction 编号', en: 'Reaction ID'},
    diag_title:{ zh: '同步诊断', en: 'Sync diagnostics' },
    msg_editNeedVideoPage:{ zh: '剪辑需要在视频播放页打开(要用播放器预览剪辑点)。请在任一受支持的视频页打开本扩展后再导入。', en: 'Editing must be done on a video page (the player is used to preview cut points). Open the extension on any supported video page, then import.' },
    rec_shieldNote:{ zh: '本扩展不抓取原片的画面和音轨,仅记录解说音频和操作时间轴。', en: 'This extension never captures the original video or audio; it records only the commentary audio and the action timeline.'},
    rec_headphoneNote:{ zh: '建议佩戴耳机录制。否则麦克风会录入外放的原片声音,既可能录入版权内容,复现时也会与原片声音重叠。', en: 'Headphones are recommended while recording. Otherwise the microphone picks up the original playing out loud, which may capture copyrighted audio and will overlap with the original during replay.'},
    up_shieldNote:{ zh: '仅上传 reaction 音轨和时间戳,不含原片的画面与音频。观众打开时,原片从其原始来源播放。', en: 'Only the reaction audio track and timestamps are uploaded, never the original video or audio. When viewers open it, the original plays from its own source.'},
    up_urlLabel_dyn:{ zh: '① reaction 视频链接({list})', en: '① Reaction video link ({list})'},
    msg_urlInvalid: { zh: '视频链接无法识别,请使用 B站 或 YouTube 的视频链接', en: 'Unrecognised video link; please use a Bilibili or YouTube video link'},
    msg_noSource:   { zh: '日志中没有原片信息(source)。请使用新版录制或剪辑导出的 JSON(旧版导出的 JSON 不含原片信息,无法上传)。', en: 'The log has no original-video information (source). Please use a JSON exported by the current recording or editing version (older exports lack it and cannot be uploaded).'},
    msg_needHostPerm: { zh: '需要授权访问该链接所在的网站才能下载此 .reaction 文件。扩展仅访问所粘贴的这一个网站。若不希望授权,可先将文件下载到本地,再通过「选文件」载入。', en: 'Downloading this .reaction file requires permission to access the site it is hosted on. The extension accesses only the one site that was pasted. If granting it is not desired, download the file first and load it with "Choose file".'},
    msg_needLink:   { zh: '请先贴 .reaction 链接', en: 'Paste a .reaction link first' },
    msg_uploading:  { zh: '上传中…', en: 'Uploading…' },
    msg_uploadOk:   { zh: '上传成功!编辑密钥已自动保存。', en: 'Uploaded! Edit key saved automatically.' },
    msg_updateOk:   { zh: '更新成功!', en: 'Updated!' },
    up_fill:        { zh: '↓ 填入已有内容', en: '↓ Fill from existing' },
    up_fillTitle:   { zh: '站上已有这条 reaction 视频时,把名字、语言、标签读回表单(需本机存有这部原片的编辑密钥)', en: 'If this reaction video is already on the site, load its name, language and tags into the form (needs this device\'s edit key for the original)' },
    msg_filling:    { zh: '正在读取…', en: 'Loading…' },
    msg_fillNoKey:  { zh: '本机没有这部原片的编辑密钥,读不回来(只有上传过这条的浏览器才有)。', en: 'This device has no edit key for this original, so nothing can be loaded (only the browser that uploaded it has the key).' },
    msg_fillNotFound:{ zh: '站上还没有这条 reaction 视频的记录。', en: 'The site has no record for this reaction video yet.' },
    msg_fillBadKey: { zh: '编辑密钥和站上的不匹配,读不回来。', en: 'The edit key does not match the one on the site.' },
    msg_fillOk:     { zh: '已填入站上的内容(编号 {rid},{n} 个标签)。改完再点上传即可更新。', en: 'Loaded from the site (ID {rid}, {n} tags). Edit and upload again to update.' },
    msg_fillPending:{ zh: '其中 {n} 个标签仍待审核,搜索页暂不显示。', en: '{n} of them are still pending review and hidden from search.' },
    msg_tagUploaded:{ zh: '(含 {n} 个标签)', en: '({n} tags)' },
    msg_uploadFail: { zh: '失败:{reason}', en: 'Failed: {reason}' },
    msg_noEditKey:  { zh: '该视频已有日志,但本机没有对应的编辑密钥(可能更换过浏览器或设备),无法覆盖。', en: 'This video already has a log, but this device has no matching edit key (possibly a different browser or device), so it cannot be overwritten.'},
    msg_queryFail:  { zh: '平台查询失败:{err}', en: 'Platform query failed: {err}' },
    msg_netErr:     { zh: '网络错误:{err}', en: 'Network error: {err}' },
    msg_downloading:{ zh: '正在下载…', en: 'Downloading…' },
    msg_loading:    { zh: '正在加载…', en: 'Loading…' },
    msg_fetchingLog:{ zh: '正在从平台查找该视频的日志…', en: 'Looking up the log for this video…' },
    msg_fetchedLog: { zh: '已自动获取日志({n} 个事件),可直接开始复现', en: 'Log fetched ({n} events); ready to start playback' },
    msg_logNotFound:{ zh: '平台上没有该视频的日志(作者可能未上传),可手动粘贴 JSON', en: 'No log on the platform for this video (the author may not have uploaded one); JSON can be pasted manually'},
    msg_logFetchFail:{ zh: '未获取到日志:{err}', en: 'Could not fetch log: {err}' },
    msg_floated:    { zh: '已浮到视频页面,可关闭此弹窗。', en: 'Floated onto the video page; you can close this popup.' },
    msg_parseReaction:{ zh: '解析 .reaction…', en: 'Parsing .reaction…' },
    msg_notReaction:{ zh: '不是有效的 .reaction 文件', en: 'Not a valid .reaction file' },
    msg_importFail: { zh: '导入失败:{err}', en: 'Import failed: {err}' },
    msg_logParseFail:{ zh: '日志解析失败:{err}', en: 'Log parse failed: {err}' },
    msg_noEvents:   { zh: 'JSON 里找不到 events', en: 'No events found in JSON' },
    msg_pickedAudio:{ zh: '已选音频,请选择日志 JSON…', en: 'Audio picked; now choose the log JSON…' },
    msg_partNoEdit: { zh: '该 reaction 带选集切换,暂不支持剪辑(剪辑会破坏选集对应关系),可直接使用。', en: 'This reaction contains part switching and cannot be edited yet (editing would break the part mapping); it can be used as recorded.'},
    msg_imported:   { zh: '已导入 · 时长 {total} · {events} 个事件 · {audio}', en: 'Imported · {total} · {events} events · {audio}' },
    msg_hasAudio:   { zh: '含音频', en: 'with audio' },
    msg_noAudio:    { zh: '无音频(仅日志)', en: 'no audio (log only)' },
    msg_editRestored:{ zh: '已恢复剪辑会话 · 原 {origTotal} · {events} 事件 · {audio}', en: 'Edit session restored · orig {origTotal} · {events} events · {audio}' },
    msg_logOnly:    { zh: '仅日志', en: 'log only' },
    msg_selectedFile:{ zh: '已选:{name}({events} 事件)', en: 'Selected: {name} ({events} events)' },
    msg_needFile:   { zh: '还没选日志文件:点「选 JSON 文件」,或改选「用当前录制」。', en: 'No log file chosen yet: click "Pick JSON file", or switch to "Use current recording".' },
    msg_needRec:    { zh: '当前页面没有录制:先在这个视频页录制,或改选「选 JSON 文件」。', en: 'Nothing recorded on this page: record here first, or switch to "Pick JSON file".' },
    msg_selectedFileSrc:{ zh: '已选:{name}({events} 事件 · 原片 {platform} {videoId})', en: 'Selected: {name} ({events} events · original {platform} {videoId})' },
    msg_fileSrcMismatch:{ zh: '这个 JSON 文件的原片是 {filePlat} {videoId},和当前页面({tabPlat})不是同一个平台 —— 是不是沿用了上次选的文件?确认要传它就再点一次「上传」;否则改选「用当前录制」或换文件。', en: 'This JSON file\'s original is {filePlat} {videoId}, not the same platform as this page ({tabPlat}). Is it the file from last time? Click Upload again to send it anyway, or switch to "Use current recording" / pick another file.' },
    msg_resetDone:  { zh: '已重置。', en: 'Reset done.' },
    msg_confirmReset:{ zh: '确定清空当前录制/复现的所有数据?此操作不可撤销。\n(已保存的编辑密钥不会被删除,之后仍能更新站上已有的记录。)', en: 'Clear all current recording/playback data? This cannot be undone.\n(Saved edit keys are kept, so you can still update your existing records on the site.)' },
    msg_previewing: { zh: '预览中 · 原音频 {oldT}s · 原片位置 {src}s', en: 'Previewing · audio {oldT}s · source {src}s' },
    msg_previewingAudio:{ zh: '预览中 · 原音频 {oldT}s(当前不在视频页,仅听音频)', en: 'Previewing · audio {oldT}s (not on a video page; audio only)' },
    msg_switchedEnd:{ zh: '已切换到其他视频,复现结束。链接已保留,点击「载入」即可在新视频上重新复现。', en: 'Switched to another video; the replay has ended. The link is kept; click "Load" to replay on the new video.'},
    msg_recDone:    { zh: '录制完成。可导出 .reaction 文件,或上传到平台。', en: 'Recording finished. Export a .reaction file, or upload to the platform.'},
    msg_importedTag:{ zh: '已导入', en: 'Imported' },
    msg_logDur:     { zh: '日志 {n}', en: 'log {n}' },
    msg_audioDur:   { zh: '音频 {n}', en: 'audio {n}' },
    msg_audioShorter: { zh: '音频时长比日志短约 {n} 秒,仅覆盖至 {a}。常见原因:续录时未包含此前的录音,导入的音频仅为最后一段。仍可继续剪辑;无音频的区间在复现时没有解说声音。',
                        en: 'The audio is about {n}s shorter than the log and covers only up to {a}. A common cause is continuing a recording without the earlier audio, so the imported file contains only the last segment. Editing can continue; the interval without audio will replay without commentary.' },
    msg_audioLonger:  { zh: '音频时长比日志长约 {n} 秒。超出日志的部分没有操作记录,复现至该处时原片将保持静止。',
                        en: 'The audio is about {n}s longer than the log. The excess has no timeline data, so the original video will remain still during that part of the replay.' },
    msg_editRestoredTag:{ zh: '已恢复剪辑会话', en: 'Edit session restored' },
    msg_eventsN:    { zh: '{n} 个事件', en: '{n} events' },
    msg_origN:      { zh: '原 {n}', en: 'orig {n}' },
    msg_set:        { zh: '已设置', en: 'set' },
    msg_playingShort:{ zh: '播放中', en: 'playing' },
    msg_noVideoInTab:{ zh: '该标签未找到视频', en: 'no video found in that tab' },
    msg_parseFail:  { zh: '解析失败:{err}', en: 'Parse failed: {err}' },

    notice_singleVideo:{ zh: '提示:这个 reaction 包含多个选集,但当前原片只有单个视频。复现会忽略选集切换,只在当前视频上进行。', en: 'Note: this reaction spans multiple parts, but the current original is a single video. Part switching is ignored; playback stays on the current video.' },
    notice_missingPart:{ zh: '提示:reaction 切到了第 {wantP} 个选集,但当前原片只有 {availParts} 个选集(可能是补档版)。这部分复现会停留在当前选集,画面可能与解说不完全对应。', en: 'Note: the reaction switched to part {wantP}, but the current original only has {availParts} part(s) (possibly a re-upload). Playback stays on the current part; visuals may not fully match the commentary.' },
    notice_pulledBack:{ zh: '复现期间原片将跟随 reaction 的选集。如需自由观看其他选集,请点击「重置」结束复现。', en: 'During replay the original follows the reaction\'s parts. To watch other parts freely, click "Reset" to end the replay.'},
    dual_bShort:      { zh: '提示:reaction 视频比日志短 {sec} 秒,日志末尾那段操作不会复现(reaction 视频播完即结束)。如果差得很多,检查是不是选错了 reaction 视频或版本。', en: 'Note: the reaction video is {sec}s shorter than the log, so the last {sec}s of logged actions will not be replayed (replay ends when the reaction video ends). If the gap is large, check that the right reaction video/version is paired.' },
    dual_bSwitched:   { zh: 'reaction 标签页换成了别的视频,复现已停在这里。回到 reaction 视频即可继续。', en: 'The reaction tab switched to a different video, so replay is paused here. Go back to the reaction video to continue.' },
    dual_bEndedShort: { zh: 'reaction 视频已播完,复现结束。日志里还有 {sec} 秒操作没有复现(reaction 视频比日志短)。', en: 'The reaction video has ended, so replay is over. {sec}s of logged actions were not replayed (the reaction video is shorter than the log).' },
    notice_tooLong: { zh: '提示:reaction 会访问到第 {maxSrc}s,但当前原片仅 {dur}s。可能原片版本不同或缺片段;如整体错位,可调「offset」对齐(正负皆可)。复现继续进行。', en: 'Note: the reaction reaches {maxSrc}s, but the current original is only {dur}s. The original may be a different version or missing parts; if it is uniformly offset, adjust "offset" (positive or negative). Playback continues.' },
    auto_preparing: { zh: '正在自动配对:已打开 reaction 视频,正在标记…请稍候。', en: 'Auto-pairing: opened the reaction video, marking… please wait.' },
    auto_failOpen:  { zh: '自动配对失败:无法打开或标记 reaction 视频。可手动使用双标签模式。', en: 'Auto-pairing failed: the reaction video could not be opened or marked. Dual-tab mode can be used manually.'},
    auto_notMarked: { zh: '尚未标记 reaction 视频标签。请切换到该标签页,点击「标记当前标签为 reaction 视频」。', en: 'The reaction-video tab is not marked yet. Switch to that tab and click "Mark this tab as the reaction video".' },
    auto_ready:     { zh: '配对完成。请按以下三步开始:① 切换到已打开的 reaction 视频标签页,点击一次播放键(浏览器策略要求,否则无法播放声音);② 打开本扩展 → 复现 → 双标签模式,确认「从标签」显示为「已设置」——若显示「未设置」,请在该标签页点击一次「标记当前标签为 reaction 视频」;③ 切回原片标签页,点击扩展里的「开始双标签复现」。',
                      en: 'Paired. Three steps to start: ① Switch to the reaction-video tab that was opened and click Play once (the browser requires this before sound is allowed); ② Open this extension → Watch → Dual-tab mode and confirm "Reaction tab" shows "set" — if it shows "not set", click "Mark this tab as the reaction video" once on that tab; ③ Switch back to the original\'s tab and click "Start dual-tab replay" in the extension.' },

    err_bad_json: { zh: '提交的数据格式无效', en: 'Invalid request data'},
    err_bad_key: { zh: '编辑密钥错误', en: 'Incorrect edit key'},
    err_bad_log: { zh: '日志格式无效,无法解析', en: 'Invalid log format' },
    err_bad_platform: { zh: '不支持该平台', en: 'Unsupported platform'},
    err_bad_reason: { zh: '举报原因无效', en: 'Invalid report reason' },
    err_bad_request: { zh: '提交的参数不完整', en: 'Missing or invalid parameters' },
    err_busy: { zh: '服务繁忙，请稍后再试', en: 'Service is busy, please try again later' },
    err_forbidden_origin: { zh: '请求来源不被接受', en: 'Request origin not accepted' },
    err_hidden_by_admin: { zh: '该内容已由管理员下架,无法自行恢复。若认为是误判,请通过页面底部的联系方式申诉。', en: 'This content was taken down by a moderator and cannot be restored by the user. If you believe this was a mistake, please use the contact link in the footer.'},
    err_need_edit_key: { zh: '该 reaction 视频已有日志,更新需要编辑密钥(首次上传时已分配)', en: 'This reaction video already has a log. Updating it requires the edit key issued on first upload.'},
    err_no_reaction_video: { zh: '缺少 reaction 视频链接。请填写已发布的 reaction 视频链接。', en: 'Missing reaction video link. Please enter the link to the published reaction video.'},
    err_not_found: { zh: '未找到该 reaction', en: 'Reaction not found'},
    err_prelaunch_locked: { zh: '站点尚未正式开放', en: 'The site is not open yet' },
    err_rate_limited: { zh: '操作过于频繁，请稍后再试', en: 'Too many requests, please try again later' },
    err_suspicious_overwrite: { zh: '不允许用空日志覆盖已有的完整日志', en: 'An empty log may not overwrite an existing complete log'},
    err_too_large: { zh: '日志过大,超出上传上限', en: 'Log is too large, over the upload limit' },
    err_too_many_attempts: { zh: '尝试次数过多，请稍后再试', en: 'Too many attempts, please try again later' },
    err_upload_paused: { zh: '该平台暂时不接受新上传，请稍后再试或联系我们。', en: 'Uploads for this platform are paused. Please try again later or contact us.' },
    err_upload_unavailable: { zh: '该内容暂时无法上传。如有疑问请通过反馈渠道联系我们。', en: 'This content cannot be uploaded right now. Please get in touch if you think that is wrong.' }
  };

  function detectDefault() {
    const langs = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || 'en'];
    for (const l of langs) { if (/^zh/i.test(l)) return 'zh'; }
    return 'en';
  }
  let curLang = detectDefault();

  function t(key, vars) {
    const entry = DICT[key];
    let s = entry ? (entry[curLang] != null ? entry[curLang] : entry.zh) : key;
    if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
    return s;
  }

  function applyI18n(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      if (el.dataset.i18nRendered !== undefined && el.dataset.i18nRendered !== el.textContent) return;
      el.textContent = t(el.getAttribute('data-i18n'));
      el.dataset.i18nRendered = el.textContent;
    });
    scope.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.setAttribute('placeholder', t(el.getAttribute('data-i18n-ph'))); });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => { el.setAttribute('title', t(el.getAttribute('data-i18n-title'))); });
    scope.querySelectorAll('[data-i18n-html]').forEach((el) => {
      if (el.dataset.i18nRenderedHtml !== undefined && el.dataset.i18nRenderedHtml !== el.innerHTML) return;
      el.innerHTML = t(el.getAttribute('data-i18n-html'));
      el.dataset.i18nRenderedHtml = el.innerHTML;
    });
    document.documentElement.setAttribute('lang', curLang === 'zh' ? 'zh-CN' : 'en');
  }

  function setLangOnly(lang) { curLang = (lang === 'en') ? 'en' : 'zh'; }

  function setLang(lang, persist) {
    curLang = (lang === 'en') ? 'en' : 'zh';
    applyI18n();
    if (persist !== false) { try { chrome.storage.local.set({ rs_lang: curLang }); } catch (e) {} }
    if (typeof window.onLangChanged === 'function') window.onLangChanged(curLang);
  }

  function initI18n(cb) {
    applyI18n();
    try {
      chrome.storage.local.get('rs_lang', (r) => {
        const saved = (r && r.rs_lang) ? r.rs_lang : null;
        if (saved && saved !== curLang) {
          curLang = saved;
          applyI18n();
          if (typeof window.onLangChanged === 'function') {
            try { window.onLangChanged(curLang); } catch (e) {}
          }
        }
        if (cb) cb(curLang);
      });
    } catch (e) {
      if (cb) cb(curLang);
    }
  }

  window.i18n = { t, applyI18n, setLang, setLangOnly, initI18n, getLang: () => curLang, toggle: () => setLang(curLang === 'zh' ? 'en' : 'zh') };
  window.t = t;
})();
