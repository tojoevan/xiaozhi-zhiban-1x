# 在线电台播放验证（智伴 1X）

**结论：可行。** 原生 `music_player` 能播网络电台流（`live://http://…`），已做成 sair 内的受控入口并实测持续 106 秒无重启、内存不涨。

## 流来源

- Radio Garden 的 `listen/fm-99-7/WjoOU0Ht` 只是 302 入口，最终流是蜻蜓 FM：
  `http://lhttp.qingting.fm/live/5056/64k.mp3`（南京「金陵之声」FM 99.7）
- 格式：MP3 64kbps / 48kHz / joint stereo，HTTP chunked 长连接
- 设备侧连通性：DNS 正常（`123.60.16.94`），**明文 HTTP 可达**；busybox 无 openssl，`wget` 不能跑 HTTPS，所以用 `http://`

## 实现（sair 4.2.0，仅 device/assistant）

- `platform_power.c`
  - `platform_media_play_url(url)`：白名单只放 `live://http://` / `live://https://`（长度 <1024），复用 `mp_open → mp_set_file → mp_play`；**不创建 30 秒停滞轮询线程**（直播流无限长），handle 存 `g_stream_mp`。
  - `platform_media_stop_stream()`：显式 `mp_stop + mp_close`，清 `g_stream_mp` 与 `g_media_playing`。
  - 播放期 `g_media_playing=1` 与提示音共用标志 → 限时锁（use_limit）播放期间仍会拦截唤醒，避免提示音死循环同类问题。
- `api_server.c` 新命令（`/tmp/sair_cmd.json` + `kill -USR1 $(pidof sair)`，或主循环每 2 秒轮询）：
  - `{"cmd":"play_url","url":"live://http://lhttp.qingting.fm/live/5056/64k.mp3"}`
  - `{"cmd":"stop_media"}`

## 为什么不再用独立测试进程

- 12-15 21:46 那次重启：临时 `mp_test4` 独立进程调 `applib_register_app` + `applib_init` + `mp_close`（内含 `stop_service("music_player")`）后，sair 优雅退出（无 crash、`boot_crash_count=0`）→ 系统重启。形态与 12-13 22:37 那次一致。
- 本轮把同一路径放进 sair 内部（sair 已注册过 applib，复用其 `music_player` 通道）复测：**106 秒播放 + 停止，全程 uptime 连续、无重启**。

## 实测数据（2026-12-15 21:55–21:59，sair pid 305）

| 项 | 起播前 | 播放中 | 停止后 |
|---|---|---|---|
| 日志 | — | `[PW] 电台流起播` / `[IPC] 电台播放命令: url=… -> 0` | `[PW] 电台流已停止` |
| music_player RSS | ~1.4MB（常驻） | 1.6–1.9MB（VSZ 20M→32M） | 回到 1.38MB（VSZ 20M） |
| wlan0 rx | — | 4 秒 +53.6KB（≈107kbps，与 64k 码率吻合） | 3 秒 +0.5KB（流已断） |
| sair `mu`（探针） | 6599K | 6603K（不涨，播放进程在外） | 6603K |
| `maxblk` | 256K | 256K | 256K |
| 系统消息 0x1CC | 无 | 每秒 1 条 | 停止后不再出现 |

- 起播后 music_player CPU 显著上升（utime 131→274 ticks / 数十秒），确认在解码。
- `mp_close` 后 music_player 进程仍常驻（本来就常驻），只是 VSZ/RSS 回落。

## 未验证 / 待办

1. **已听觉确认出声**（2026-12-15 22:06，joevan 在设备旁）：能听到电台人声，**偶有卡顿**，大部分正常。停播后 music_player RSS 回落；ping 源 14ms/0 丢包、top 空闲 66%（CPU 不是瓶颈），卡顿疑为流端 chunked 抖动或播放器缓冲偏小，待定位。
2. 电台外放时 ASR 无 AEC，可能被电台人声触发唤醒（正常空闲态未做抑制）。
3. **面板入口已加（xwebd 1.6.3 + 面板「助手管理」页「电台 / 点播」卡）**：`POST /api/assistant/media/play`（body `{"url":"http://..."}`，xwebd 校验 http(s) 前缀并补 `live://`）、`POST /api/assistant/media/stop`；面板经 `/api/assistant/media/play|stop` 代理，电台列表在 `panel/static/app.js` 的 `RADIO_STATIONS`（换台只改这里）。实测播放/停止/非法 URL 400 与面板代理均通过。
4. 流地址由蜻蜓 FM 托管、频道 5056 不可控，建议做成可配置 URL 列表，换台只改列表。
5. 版本号：build.sh 会自动 patch+1（写入 `.version`），本轮 4.1.10 构建进位成 **4.2.0**。

## 2026-12-19 卡顿定位与换源（官方 HLS）

- **现象**：用户反馈电台播放"好卡顿"；面板 12:20 日志见连续 播放→重播→停止→播放（12:20:07/18/21/22）。
- **定位**：蜻蜓 `lhttp.qingting.fm/live/5056/64k.mp3` 上游抖动严重——设备侧逐秒采样 wlan0 收包：正常时 12KB/s 突发，但每 1–2 分钟出现 2–4 秒零收包；连接约 7 分钟后完全停流但连接未断、music_player 空转（`/proc/net/tcp` 仍 ESTABLISHED、0x1CC 心跳消失）。同源在本机、47.110.153.9、67.215.237.94 三地实测均有 5–25 秒超时/断连（非设备 WiFi 问题：信号 -32dBm、retry 0）。
- **换源**：改用江苏广播官方 HLS `http://lzlive.vojs.cn/Hd2hIgM/92/live.m3u8?`（金陵之声 FM99.7，HLS TS 分片约 73KB/6–7.5s ≈ 80kbps）。原生 `music_player` **直接支持 HLS**，无需改 sair/xwebd。
- **实测**：设备播放后逐秒采样 30s：每 6 秒到达 1 个 ~78KB 分片，music_player 解码 CPU 稳定 4–8 ticks/s 无断档，audio_service CPU 连续，0x1CC 每秒持续；HLS 清单与分片在电脑侧 0.1–0.3s 返回（对比蜻蜓频繁 3s 超时）。
- **改动**：`panel/static/app.js` `RADIO_STATIONS` 金陵之声 URL 换为官方 HLS（`app.js v92`）；文档同步。

## 2026-12-19 儿童电台选源

- 候选实测（设备 xwebd 播放 + 逐秒采样 music_player 解码 ticks / wlan0）：
  - ✅ **蛤蜊讲故事**（阿基米德 FM `http://rscdn.ajmide.com/r_2951/nglive_2951.m3u8`，上海图书馆+上海广播儿童故事 24h 台）：解码 ticks 稳定 12–14/s，连续播放 65s+ 稳定。
  - ✅ **CCTV-14 少儿频道伴音**（`http://piccpndali.v.myalicdn.com/audio/cctv14_2.m3u8`）：解码 ticks 5–8/s 连续，TS 分片 ~200KB/10s。
  - ✅ **江苏故事广播**（`http://lzlive.vojs.cn/rWjyus9/92/live.m3u8?`，与金陵之声同官方 HLS 基座）：解码 ticks 5–7/s 连续。
  - ❌ 苏州儿童广播 / 大连少儿广播 / 河南少儿 / 黑龙江少儿（qtfm HLS）：清单分片是协议相对地址 `//ls-hw-ot.qtfm.cn/...`，`music_player` 不解析→ rx 0、ticks 0；其 mp3 源（`lhttp.qtfm.cn`/`lhttp.qingting.fm`）同为蜻蜓抖动源。
  - ❌ 青岛故事广播 `http://video10.qtv.com.cn/zhibogsgb/manifest.m3u8`：设备可拉清单但不解码（ticks 0）。
- 面板 `RADIO_STATIONS` 新增 `geli/cctv14/jsstory` 三台（`app.js v93`）；测试后已停播。

## 2026-12-19 补充儿童/故事 HLS 选源（本机验证，未上设备试播）

本机 25–26s 轮询验证（清单刷新+分片下载，全部 0 失败）：
- ✅ **广州青少年广播**（广州广播电视台，阿基米德 HLS）`http://rscdn.ajmide.com/r_1090/nglive_1090.m3u8`：TS 分片 ~36KB/5s，均速 67kbps，与「蛤蜊讲故事」同一 CDN 同一格式 → 已加入面板 `gzteen`（app.js v95）。
- 备用（本机稳定，设备兼容性待验）：
  - 广州青少年广播 喜马拉雅源 `http://live.xmcdn.com/live/259/64.m3u8`：ADTS AAC 分片 ~57KB/7s，绝对地址。
  - 江西故事广播 `http://live.ximalaya.com/radio-first-page-app/live/613/64.m3u8`：ADTS AAC 分片 ~57KB/7s。
  - 河北经济（故事）广播 `https://radio.pull.hebtv.com/live/hebjj.m3u8`：TS ~77KB/3s，均速 218kbps。
  - 马鞍山生活故事广播 `https://rscdn.ajmide.com/r_139/nglive_139.m3u8`：TS ~36KB/5s，均速 66kbps。
  - 贵州故事广播 `http://satellitepull.cnr.cn/live/wx32gzgsgb/playlist.m3u8`：master→IP 变体（带 wsSession 参数），TS ~80KB，均速 272kbps；依赖跳转与 token，较脆弱。
- 仍不可用：南宁故事广播 `hls.nntv.cn`（分片超时）；qtfm 系（苏州儿童/大连少儿/河南少儿/黑龙江少儿/阿基米德故事会）分片为协议相对地址 `//ls-hw-ot.qtfm.cn`；湛江/汉川少儿、优优宝贝（zeno.fm）为 mp3 直连非 HLS；青岛故事广播清单可拉不解码。

## 2026-12-19 13:19 补充加入列表（app.js v96）

- 优选 TS 封装（设备已验证可播的封装）的 3 台加入 `RADIO_STATIONS`：
  - `masstory` 马鞍山生活故事广播 `http://rscdn.ajmide.com/r_139/nglive_139.m3u8`（阿基米德，同蛤蜊 CDN）
  - `hebjj` 河北故事广播 `https://radio.pull.hebtv.com/live/hebjj.m3u8`（TS 3s 分片，绝对地址）
  - `gzstory` 贵州故事广播 `http://satellitepull.cnr.cn/live/wx32gzgsgb/playlist.m3u8`（TS，master→IP 变体带 wsSession，较脆弱）
- 暂未加入：喜马拉雅 xmcdn 的 广州青少年备用 / 江西故事广播（ADTS AAC 分片，设备解码兼容性未知）。

## 2026-12-19 13:35 扩充电台（音乐/文艺/推理/古典/新闻，本机验证）

本机 28s 连续稳定测试（每 1.5s 拉清单并下载新分片，全部 0 失败、全为 TS 绝对地址分片）后加入 `RADIO_STATIONS`（`app.js v100`，共 13 台）：
- ✅ **江苏音乐广播 PlayFM 89.7** `http://lzlive.vojs.cn/jAmO6Ng/92/live.m3u8`：TS 66KB/7.5s（同金陵之声/江苏故事基座）。
- ✅ **江苏文艺广播** `http://lzlive.vojs.cn/pL6NkZo/92/live.m3u8`：TS 67KB/7.5s。
- ✅ **1分钟推理**（阿基米德）`https://rscdn.ajmide.com/r_3183/nglive_3183.m3u8`：TS 35KB/5s（同蛤蜊讲故事 CDN）。
- ✅ **947爱乐厅·中国现场**（上海广播）`https://rscdn.ajmide.com/r_3829/nglive_3829.m3u8`：TS 35KB/5s。
- ✅ **中国之声**（央广）`https://ngcdn002.cnr.cn/live/zgzs/index.m3u8`：TS 64KB/10s（直连 ngcdn，非 wssession 变体）。
- 未加入（同批测通但优先级低/同质）：江苏新闻广播 `5Fo8mMX`、江苏经典流行音乐 `2wtSfrS`、江苏交通广播 `4TaHTeL`（均 lzlive TS 7.5s）；阿基米德 947爱乐厅·欧洲现场 `r_3830`（TS 35KB/5s）；中国交通广播 `gsgljtgb`、音乐之声 `yyzs`、经济之声 `jjzs`（ngcdn TS 64KB/10s）；CRI 中文环球 `sk.cri.cn/hyhq.m3u8`、南海之声 `nhzs.m3u8`、环球资讯 `905.m3u8`（TS 64KB/3s）。
- 排除：BRTV rbc.cn 系（TS 但分片 1s、11–16KB，请求过密）；山东生活广播 iqilu master 后继分片 0KB；qtfm/ls-hw 系（协议相对地址不解析）。

## 2026-12-19 13:40 继续搜索（文化/历史/知识/广播剧，本机验证）

扩大 radio-browser 抓取（countrycode=CN 共 1200 条，剔除 qtfm/qingting 协议相对源）后，对本批 10 个候选做 20s 稳定测试（TS 分片、绝对地址、0 失败）并加入 `RADIO_STATIONS`（`app.js v101`，共 20 台）：
- ✅ **历史档案** `https://rscdn.ajmide.com/r_3179/nglive_3179.m3u8`（阿基米德 TS 35KB/5s）
- ✅ **主播读经典** `https://rscdn.ajmide.com/r_3169/nglive_3169.m3u8`（同上）
- ✅ **好学电台** `https://rscdn.ajmide.com/r_3844/nglive_3844.m3u8`（同上）
- ✅ **巴赫电台** `https://rscdn.ajmide.com/r_3146/nglive_3146.m3u8`（同上）
- ✅ **刑警803** `https://rscdn.ajmide.com/r_3827/ng3827.m3u8`（同上，注意路径无 `live`）
- ✅ **上海纪实 · 文化中国** `https://rscdn.ajmide.com/r_3171/nglive_3171.m3u8`（同上）
- ✅ **广西文艺广播 FM950** `https://stream.bbrtv.com:10443/hls/rCjJ4Y1MR/rCjJ4Y1MR_live.m3u8`（广西广播 TS 35KB/4s）
- 测通留作备选：听·昆曲 `r_3115`、听·京剧 `r_3106`、听·沪剧 `r_3103`、听·黄梅戏 `r_3114`、乐游广播 `r_3834`、军事新闻 `r_3124`、台海新闻 `r_3133`（均阿基米德 TS 35KB/5s）；哈尔滨音乐广播 `stream.hrbtv.net/yypl/playlist.m3u8`（TS 25KB/4s，有 1 次超时，不稳）。
- 排除：云南音乐广播 `gbw.ynradio.cn`（HLS 分片 ID3 头含 MP3/AAC 帧，非 TS/非 ADTS，设备不经验证不用）；qtfm/qingting 系仍为协议相对地址；央视/卫视伴音类为视频 HLS 选音轨同格式但与本设备定位偏离，未测。

## 2026-12-19 13:45 大规模补充（央广/CRI/江苏/戏曲/地方官方，共 38 台）

对 27 个新候选做 20s 稳定测试（TS 分片、绝对地址），0 失败则加入 `RADIO_STATIONS`（`app.js v102`，共 38 台）：
- **央广**：音乐之声 `https://ngcdn001.cnr.cn/live/yyzs/index.m3u8`、经济之声 `.../jjzs/index.m3u8`、中国交通广播 `https://ngcdn002.cnr.cn/live/gsgljtgb/index.m3u8`（TS 64KB/10s，0 失败）
- **CRI**：中文环球 `http://sk.cri.cn/hyhq.m3u8`、南海之声 `http://sk.cri.cn/nhzs.m3u8`（TS 64KB/3s，0 失败）
- **江苏广播**：新闻 `5Fo8mMX`、经典流行音乐 `2wtSfrS`、交通 `4TaHTeL`（lzlive，TS 64–65KB/7.5s）
- **戏曲**：听·京剧 `r_3106`、听·昆曲 `r_3115`、听·黄梅戏 `r_3114`（阿基米德，TS 35KB/5s）
- **其他内容台**：947爱乐厅·欧洲现场 `r_3830`、军事新闻 `r_3124`
- **地方官方**：吉林健康娱乐广播 `live-jlr.jlntv.cn/live/fm1019.m3u8`（TS 64KB/12.7s）、广西综合广播 `bbrtv sIoyCf1Gg`（TS 35KB/4s）、佛山真爱946（`1400389414_BSID_42_audio.m3u8`，TS 27KB/3s）、宜昌新闻综合 `ycrmt.cn/fm/xwt.m3u8`（TS 64KB/5s）、内江综合广播 `scnj.tv/hls_njtv/live/zhgb.m3u8`（TS 107KB/10.3s）
- **测通留备选未加**：听·沪剧 `r_3103`、乐游广播 `r_3834`、台海新闻 `r_3133`、CRI 环球资讯 `sk.cri.cn/905.m3u8`、宜昌交通 `ycrmt.cn/fm/jtt.m3u8`、宁德综合广播 `0593tv.cn`（TS 195KB/6s 分片偏大）
- **排除**：哈尔滨音乐/综合广播 `stream.hrbtv.net`（20s 内多次超时不稳）；兰州交通音乐 `liveplus.lzr.com.cn`（分片 ID3+MP3，非 TS）；云南 `gbw.ynradio.cn` 同前。

## 2026-12-19 14:30 云南音乐广播回收 + 源类型能力复核（app.js v106，共 39 台）

- **云南音乐广播** `https://gbw.ynradio.cn/radio/yygb.stream/playlist.m3u8` 重新设备实测：master playlist → chunklist → `.aac` 分片（ID3 头 + ADTS 帧）。设备播放后 music_player 3s 解码 25 ticks、RSS 3.2MB，正常解码，加入 `RADIO_STATIONS`（id `ynmusic`）。此前"ID3+MP3/AAC 非 TS 不支持"的判断是仅本机探测的误判。
- 能力复核（二进制 + 设备实测）：支持 http/https m3u8（含 master + TS/ID3-AAC 分片）、直连 MP3 流（libstream_source 含 ShoutcastLive/ICY）；不支持协议相对 `//host` 地址（qtfm 系）；上游停流不会自愈（蜻蜓 7 分钟停滞实例）。
- 直连 MP3 测试源 `http://icecast.radiofrance.fr/fip-midfi.mp3` 设备侧未能验证（网络不可达），MP3 直连能力以历史蜻蜓 64k.mp3 实测为准。


## 2026-12-19 14:55 借助 OECT 代理大扩充（39 → 131 台，app.js v107）

OECT 代理会改写协议相对 `//host/...` 地址，故 qtfm 系大量可用。本机批量 16 台并发测试（每台 16s，解析到最终分片校验 TS/ADTS/ID3 封装、0 失败才加），新增 92 台：

### 官方直连源（49 台，TS/ID3-AAC）
- **吉林广播**（live-jlr.jlntv.cn，TS 57–78KB）：交通 fm1038、新闻综合 am738、旅游 fm1033、音乐 fm927、经济/老年 fm953、资讯 fm1001、乡村 fm976
- **云南广播**（gbw.ynradio.cn，ID3+ADTS 78KB）：交通 jtgb、新闻 xwgb、民族 mzgb、经济 jjgb、国际 gjgb
- **佛山广播**（radiopull.radiofoshan.com.cn，TS 27KB）：综合 BSID_46、南海 BSID_42、顺德 BSID_44
- **克拉玛依广播**（kelamayi.com.cn，TS 51KB）：汉语综合 k926、音乐 k971
- **广西广播**（bbrtv，TS 35KB）：交通 scGbVLJGR、经济 wrr24LJGR、教育 I7LJVL1Gg、北部湾之声 _6ax4Y1MR
- **阿基米德**（rscdn，TS 35–36KB）：听·沪剧 r_3103、乐游广播 r_3834、台海新闻 r_3133、厦门综合 r_1274 / 音乐 r_1275 / 交通旅游 r_1152、南昌综合 r_1277、丽水综合 r_2868 / 交通音乐 r_2869、宿州交通 r_2525、合肥文旅 r_175
- **CRI**（sk.cri.cn，TS 78KB）：环球资讯 905、世界华声 hxfh、China Plus am846
- **宜昌广电**（ycrmt.cn，TS 78KB）：交通 jtt、音乐生活 qct
- **宁德广电**（0593tv.cn，TS 260KB，分片偏大）：综合 grhg5jjxnev6、交通旅游 1x71vlpybkk5
- **山东广播**（audiolive302.iqilu.com，TS 34–37KB）：交通 sdradioJiaotong/05、音乐 sdradioYinyue/07
- **北京广播**（brtv rbc.cn，TS 13–14KB）：文艺 fm876、新闻 fm945、音乐 fm974、交通 fm1039
- **河南网络电台**（play-radio-stream3.hndt.com，ID3 78KB）：天籁之音 Hi-Fi Radio JxkyN5mR、国风 UzPxbRaT、经典正流行 WUBA5hW2、80后音悦台 SFZeH2cb

### qtfm 系（43 台，ADTS 55–56KB，经 OECT 代理改写协议相对分片地址）
- 上海 8：交通266、戏剧曲艺269、第一财经276、经典金曲273、经典音乐267、新闻270、动感101 274、长三角之声275
- 浙江/宁波/嘉兴 7：浙江音乐4521、浙江经济4519、浙江女主播4524、宁波综合1138/音乐1142/交通1140、嘉兴交通经济1135
- 广东 7：交通之声1262、城市之声469、新闻1254、音乐之声1260、股市4847、文体471、珠江经济1259
- 四川 3：城市之音1111、音乐1110、交通4886；安徽 4：小说评书1951、戏曲1952、音乐1947、合肥文艺1975
- 江苏 2：南京音乐4963、常州音乐2799；新疆 2：乌鲁木齐旅游音乐1920、新闻1918
- 唐山 2：综合1657、交通文艺1659；吕梁 2：综合4020、交通4899；咸宁 2：综合5067、交通音乐5068
- 安阳交通2138、南阳综合1213、长沙音乐4930、大连交通3997

### 排除/跳过
- `hls.nntv.cn/.../895_24.m3u8`（南宁故事广播）16s 测试持续 TimeoutError，排除。
- qtfm 山东 3 台（20234/20236/20238）、南通 21277、大庆 3 台、三明 5022100、大连少儿 5022506 返回 HTTP 错误（ID 需换 `64k` 变体，未测）。
- 与已入列表重复的 qtfm 台（北京音乐332/新闻339/文艺333、厦门音乐1739、浙江音乐4866）未重复加入。

### 设备端实测
- 面板点播 上海交通广播（qtfm 266，ADTS 分片）经 OECT 代理 → `media_playing:true`，3s 解码 +30 ticks、RSS 3.1MB
- 切台 吉林交通广播（jlntv TS 分片）→ 正常解码（3s +15 ticks）；停止正常

## 2026-12-19 15:25 游戏电台 + 国际电台（131 → 173 台，app.js v108）

> 实测方法：**本机 macOS 带 HTTP_PROXY，不可信**；先 OECT（无代理）探测可达/封装，再经面板 `/api/assistant/media/play` 在设备上实播，用 `/proc/<music_player_pid>/stat` 的 utime+stime 在 5–6s 窗口内判是否真解码（`media_playing:true` 只代表 mp_open 成功）。

### 游戏电台（19 台，全部设备实测解码）
- **GTARadio**（`audio.gtaradio.net`，直连 MP3，设备 HTTPS mbedTLS 可播）：Vice City FM `/4/vcfm`、Liberty Rock Radio `/4/liberty_rock`、Fusion FM `/4/fusion_fm`、Electro Choc `/4/dance_mix`、The Journey `/4/classical_ambient`、Rise FM `/3/rise`、Game Radio `/3/game`、MSX FM `/3/msx`
- **Rainwave**（直连 MP3）：综合 `relay.rainwave.cc/all.mp3`、Game `allrelays.rainwave.cc/game.mp3`、Chiptunes `.../chiptune.mp3`、OCRemix `.../ocremix.mp3`、Covers `.../covers.mp3`
- **独立/复古**：SpriteLayer Video Game Radio（HLS，经 OECT 代理，TS 46KB，+108 ticks/5s）、NoLife-Radio、ModFM、CPC Scene Radio、Classic FM 游戏音乐（AAC 48）、Vocaloid Radio
- **排除**：24/7 Chiptune Radio（`radio.zelerk.com` HTTP/HTTPS 均 `media_playing:true` 但 5s 0 ticks，停滞）、Radio Gameplay（OECT 不可达）、Gamesboro/BleepLove（OECT 超时）、Radio Caprice Video Game（返回 HTML）、Vagalume Games（分片失败）。

### 国际电台（23 台，全部设备实测解码）
- **HLS（经 OECT 代理）**：ABC Radio Australia、ABC triple j
- **直连 MP3/AAC**：KEXP、Jazz24、Radio Paradise、SomaFM Indie Pop Rocks / Lush / Underground 80s、Radio Swiss Jazz / Classic / Pop、WQXR、NPR、WFMT、Radio Caroline、Linn Radio、RMC、Radio 105、NPO Radio 1、Capital FM、Classic FM、RNE Radio Nacional、KCRW Eclectic 24
- **排除（OECT 无代理不可达）**：BBC 全系、France Inter/FIP/France Musique/France Info、RFI、RAI、Radio Prague、Radio Poland（TLS 握手超时）、FluxFM；**假阳（media_playing:true 但 0–2 ticks 不解码）**：NHK World Radio Japan（HLS 分片格式非 TS/ADTS/ID3）、VOA Macau（HLS ID3 但不解码）、Venice Classic Radio（AAC+ 低占用存疑）。SomaFM Groove Salad 单次超时未复测。
