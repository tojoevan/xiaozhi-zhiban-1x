var S = {
    tab: 'connect',
    mode: 'wired',
    adb: { serial: null, connected: false },
    wl: { host: '', connected: false, xwebd: false, sair: false },
    currentPath: '/var/upgrade',
    sdPath: '/mnt/card',  /* SD 卡文件管理独立路径(设备页独有) */
    busy: false,
    timers: { status: null, adbInfo: null, reboot: null, panelLogPoll: null },
    rebootStart: 0,
    confirmResolve: null,
    panelSSE: null,
    deviceSSE: {},
    xwebdVersion: '',
    localVersions: {},
    usbMode: '',
    svcData: null,
    lightsCtrl: null,
    batteryDetail: null,
    hostHistory: null,  /* 连接地址历史: 服务端本地文件为准, 此为主线程缓存 */
    radio: { current: null, busy: false, q: '', cat: 'all', sort: 'cat' }  /* 电台点播: current=RADIO_STATIONS[].id */
};

/* 在线电台列表（sair play_url 受控入口, 仅 http:// 流; 换台只改这里）
 * 金陵之声改用江苏广播官方 HLS：蜻蜓 64k mp3 源上游频繁停顿/断流导致卡顿（2026-12-19 实测）
 * 儿童/故事台：蜻蜓系 HLS 分片为协议相对地址（//host/...），music_player 播不了；下列均为相对分片、设备实测可播 */
var RADIO_STATIONS = [
    { id: 'jinling', name: '金陵之声 FM99.7', region: '南京', rate: '官方直播', url: 'http://lzlive.vojs.cn/Hd2hIgM/92/live.m3u8?' },
    { id: 'geli', name: '蛤蜊讲故事', region: '儿童故事', rate: '上海广播 · HLS', url: 'http://rscdn.ajmide.com/r_2951/nglive_2951.m3u8' },
    { id: 'cctv14', name: 'CCTV-14 少儿频道伴音', region: '少儿', rate: '央视 · HLS', url: 'http://piccpndali.v.myalicdn.com/audio/cctv14_2.m3u8' },
    { id: 'jsstory', name: '江苏故事广播', region: '故事', rate: '江苏广播 · HLS', url: 'http://lzlive.vojs.cn/rWjyus9/92/live.m3u8?' },
    { id: 'gzteen', name: '广州青少年广播', region: '少儿', rate: '广州广播 · HLS', url: 'http://rscdn.ajmide.com/r_1090/nglive_1090.m3u8' },
    { id: 'masstory', name: '马鞍山生活故事广播', region: '故事', rate: '阿基米德 · HLS', url: 'http://rscdn.ajmide.com/r_139/nglive_139.m3u8' },
    { id: 'hebjj', name: '河北故事广播', region: '故事', rate: '河北广播 · HLS', url: 'https://radio.pull.hebtv.com/live/hebjj.m3u8' },
    { id: 'gzstory', name: '贵州故事广播', region: '故事', rate: '央广 · HLS', url: 'http://satellitepull.cnr.cn/live/wx32gzgsgb/playlist.m3u8' },
    { id: 'jsmusic', name: '江苏音乐广播 PlayFM 89.7', region: '音乐', rate: '江苏广播 · HLS', url: 'http://lzlive.vojs.cn/jAmO6Ng/92/live.m3u8' },
    { id: 'jsart', name: '江苏文艺广播', region: '文艺', rate: '江苏广播 · HLS', url: 'http://lzlive.vojs.cn/pL6NkZo/92/live.m3u8' },
    { id: 'tuili', name: '1分钟推理', region: '故事 · 推理', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3183/nglive_3183.m3u8' },
    { id: 'classic947', name: '947爱乐厅 · 中国现场', region: '古典音乐', rate: '上海广播 · HLS', url: 'https://rscdn.ajmide.com/r_3829/nglive_3829.m3u8' },
    { id: 'zgzs', name: '中国之声', region: '新闻', rate: '央广 · HLS', url: 'https://ngcdn002.cnr.cn/live/zgzs/index.m3u8' },
    { id: 'history', name: '历史档案', region: '历史', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3179/nglive_3179.m3u8' },
    { id: 'readclassic', name: '主播读经典', region: '文学', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3169/nglive_3169.m3u8' },
    { id: 'haoxue', name: '好学电台', region: '知识', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3844/nglive_3844.m3u8' },
    { id: 'bach', name: '巴赫电台', region: '古典音乐', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3146/nglive_3146.m3u8' },
    { id: 'xj803', name: '刑警803', region: '广播剧 · 侦探', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3827/ng3827.m3u8' },
    { id: 'wenhua', name: '上海纪实 · 文化中国', region: '文化', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3171/nglive_3171.m3u8' },
    { id: 'gxart', name: '广西文艺广播 FM950', region: '音乐 · 文艺', rate: '广西广播 · HLS', url: 'https://stream.bbrtv.com:10443/hls/rCjJ4Y1MR/rCjJ4Y1MR_live.m3u8' },
    { id: 'yyzs', name: '音乐之声', region: '音乐', rate: '央广 · HLS', url: 'https://ngcdn001.cnr.cn/live/yyzs/index.m3u8' },
    { id: 'jjzs', name: '经济之声', region: '财经', rate: '央广 · HLS', url: 'https://ngcdn001.cnr.cn/live/jjzs/index.m3u8' },
    { id: 'jtgb', name: '中国交通广播', region: '交通', rate: '央广 · HLS', url: 'https://ngcdn002.cnr.cn/live/gsgljtgb/index.m3u8' },
    { id: 'hyhq', name: '中文环球广播', region: '国际', rate: 'CRI · HLS', url: 'http://sk.cri.cn/hyhq.m3u8' },
    { id: 'nhzs', name: '南海之声', region: '资讯', rate: 'CRI · HLS', url: 'http://sk.cri.cn/nhzs.m3u8' },
    { id: 'jsnews', name: '江苏新闻广播', region: '新闻', rate: '江苏广播 · HLS', url: 'http://lzlive.vojs.cn/5Fo8mMX/92/live.m3u8' },
    { id: 'jsclassic', name: '江苏经典流行音乐广播', region: '音乐', rate: '江苏广播 · HLS', url: 'http://lzlive.vojs.cn/2wtSfrS/92/live.m3u8' },
    { id: 'jstraffic', name: '江苏交通广播', region: '交通', rate: '江苏广播 · HLS', url: 'http://lzlive.vojs.cn/4TaHTeL/92/live.m3u8' },
    { id: 'jingju', name: '听 · 京剧', region: '戏曲', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3106/nglive_3106.m3u8' },
    { id: 'kunqu', name: '听 · 昆曲', region: '戏曲', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3115/nglive_3115.m3u8' },
    { id: 'huangmei', name: '听 · 黄梅戏', region: '戏曲', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3114/nglive_3114.m3u8' },
    { id: 'classic947eu', name: '947爱乐厅 · 欧洲现场', region: '古典音乐', rate: '上海广播 · HLS', url: 'https://rscdn.ajmide.com/r_3830/nglive_3830.m3u8' },
    { id: 'milnews', name: '军事新闻', region: '军事', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3124/nglive_3124.m3u8' },
    { id: 'jlent', name: '吉林健康娱乐广播', region: '娱乐 · 经典', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm1019.m3u8' },
    { id: 'gxzh', name: '广西综合广播', region: '综合', rate: '广西广播 · HLS', url: 'https://stream.bbrtv.com:10443/hls/sIoyCf1Gg/sIoyCf1Gg_live.m3u8' },
    { id: 'fs946', name: '佛山电台 · 真爱946', region: '音乐 · 情感', rate: '佛山广播 · HLS', url: 'https://radiopull.radiofoshan.com.cn/live/1400389414_BSID_42_audio.m3u8' },
    { id: 'ycnews', name: '宜昌新闻综合广播', region: '综合', rate: '宜昌广电 · HLS', url: 'https://liveplay.ycrmt.cn/fm/xwt.m3u8' },
    { id: 'njzh', name: '内江综合广播', region: '综合', rate: '内江广播 · HLS', url: 'https://www.scnj.tv/hls_njtv/live/zhgb.m3u8' },
    { id: 'ynmusic', name: '云南音乐广播', region: '音乐 · 文艺', rate: '云南广播 · HLS', url: 'https://gbw.ynradio.cn/radio/yygb.stream/playlist.m3u8' },
    { id: 'fs_zh', name: '佛山综合广播', region: '综合', rate: '佛山广播 · HLS', url: 'https://radiopull.radiofoshan.com.cn/live/1400820947_BSID_46_audio.m3u8' },
    { id: 'fs_nanhai', name: '佛山南海广播', region: '综合', rate: '佛山广播 · HLS', url: 'https://radiopull.radiofoshan.com.cn/live/1400820947_BSID_42_audio.m3u8' },
    { id: 'fs_shunde', name: '佛山顺德广播', region: '综合', rate: '佛山广播 · HLS', url: 'https://radiopull.radiofoshan.com.cn/live/1400820947_BSID_44_audio.m3u8' },
    { id: 'yn_traffic', name: '云南交通之声', region: '交通', rate: '云南广播 · HLS', url: 'https://gbw.ynradio.cn/radio/jtgb.stream/playlist.m3u8' },
    { id: 'yn_news', name: '云南新闻广播', region: '新闻', rate: '云南广播 · HLS', url: 'https://gbw.ynradio.cn/radio/xwgb.stream/playlist.m3u8' },
    { id: 'yn_nation', name: '云南民族广播', region: '民族', rate: '云南广播 · HLS', url: 'https://gbw.ynradio.cn/radio/mzgb.stream/playlist.m3u8' },
    { id: 'yn_econ', name: '云南经济广播', region: '财经', rate: '云南广播 · HLS', url: 'https://gbw.ynradio.cn/radio/jjgb.stream/playlist.m3u8' },
    { id: 'yn_intl', name: '云南国际广播', region: '国际', rate: '云南广播 · HLS', url: 'https://gbw.ynradio.cn/radio/gjgb.stream/playlist.m3u8' },
    { id: 'klmy_cn', name: '克拉玛依汉语综合广播', region: '综合', rate: '克拉玛依广播 · HLS', url: 'https://live-news.kelamayi.com.cn/hls/k926/index.m3u8' },
    { id: 'klmy_music', name: '克拉玛依音乐广播', region: '音乐', rate: '克拉玛依广播 · HLS', url: 'https://live-news.kelamayi.com.cn/hls/k971/index.m3u8' },
    { id: 'jl_traffic', name: '吉林交通广播', region: '交通', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm1038.m3u8' },
    { id: 'jl_news', name: '吉林新闻综合广播', region: '新闻', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/am738.m3u8' },
    { id: 'jl_travel', name: '吉林旅游广播', region: '旅游', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm1033.m3u8' },
    { id: 'jl_music', name: '吉林音乐广播', region: '音乐', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm927.m3u8' },
    { id: 'jl_golden', name: '吉林经济广播 · 老年频率', region: '财经 · 老年', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm953.m3u8' },
    { id: 'jl_info', name: '吉林资讯广播', region: '资讯', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm1001.m3u8' },
    { id: 'jl_country', name: '吉林乡村广播', region: '乡村', rate: '吉林广播 · HLS', url: 'https://live-jlr.jlntv.cn/live/fm976.m3u8' },
    { id: 'huju', name: '听 · 沪剧', region: '戏曲', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3103/nglive_3103.m3u8' },
    { id: 'leyou', name: '乐游广播', region: '文旅', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3834/nglive_3834.m3u8' },
    { id: 'taihai', name: '台海新闻', region: '新闻', rate: '阿基米德 · HLS', url: 'https://rscdn.ajmide.com/r_3133/nglive_3133.m3u8' },
    { id: 'gx_traffic', name: '广西交通广播', region: '交通', rate: '广西广播 · HLS', url: 'https://stream.bbrtv.com:10443/hls/scGbVLJGR/scGbVLJGR_live.m3u8' },
    { id: 'gx_econ', name: '广西经济广播', region: '财经', rate: '广西广播 · HLS', url: 'https://stream.bbrtv.com:10443/hls/wrr24LJGR/wrr24LJGR_live.m3u8' },
    { id: 'gx_edu', name: '广西教育广播', region: '教育', rate: '广西广播 · HLS', url: 'https://stream.bbrtv.com:10443/hls/I7LJVL1Gg/I7LJVL1Gg_live.m3u8' },
    { id: 'beibuwan', name: '北部湾之声', region: '国际', rate: '广西广播 · HLS', url: 'https://stream.bbrtv.com:10443/hls/_6ax4Y1MR/_6ax4Y1MR_live.m3u8' },
    { id: 'cri905', name: '环球资讯广播', region: '国际', rate: 'CRI · HLS', url: 'https://sk.cri.cn/905.m3u8' },
    { id: 'cri_hxfh', name: '世界华声', region: '国际', rate: 'CRI · HLS', url: 'https://sk.cri.cn/hxfh.m3u8' },
    { id: 'cri_am846', name: 'China Plus', region: '英语', rate: 'CRI · HLS', url: 'https://sk.cri.cn/am846.m3u8' },
    { id: 'yc_traffic', name: '宜昌交通广播', region: '交通', rate: '宜昌广电 · HLS', url: 'https://liveplay.ycrmt.cn/fm/jtt.m3u8' },
    { id: 'yc_music', name: '宜昌音乐生活广播', region: '音乐', rate: '宜昌广电 · HLS', url: 'https://liveplay.ycrmt.cn/fm/qct.m3u8' },
    { id: 'nd_news', name: '宁德综合广播', region: '综合', rate: '宁德广电 · HLS', url: 'https://live.0593tv.cn/live/grhg5jjxnev6.m3u8' },
    { id: 'nd_traffic', name: '宁德交通旅游广播', region: '交通', rate: '宁德广电 · HLS', url: 'https://live.0593tv.cn/live/1x71vlpybkk5.m3u8' },
    { id: 'xm_news', name: '厦门综合广播', region: '综合', rate: '厦门广播 · HLS', url: 'https://rscdn.ajmide.com/r_1274/nglive_1274.m3u8' },
    { id: 'xm_music', name: '厦门音乐广播', region: '音乐', rate: '厦门广播 · HLS', url: 'https://rscdn.ajmide.com/r_1275/nglive_1275.m3u8' },
    { id: 'xm_traffic', name: '厦门交通旅游广播', region: '交通', rate: '厦门广播 · HLS', url: 'https://rscdn.ajmide.com/r_1152/nglive_1152.m3u8' },
    { id: 'nc_news', name: '南昌综合广播', region: '综合', rate: '南昌广播 · HLS', url: 'https://rscdn.ajmide.com/r_1277/nglive_1277.m3u8' },
    { id: 'ls_news', name: '丽水综合广播', region: '综合', rate: '丽水广播 · HLS', url: 'https://rscdn.ajmide.com/r_2868/nglive_2868.m3u8' },
    { id: 'ls_traffic', name: '丽水交通音乐广播', region: '交通 · 音乐', rate: '丽水广播 · HLS', url: 'https://rscdn.ajmide.com/r_2869/nglive_2869.m3u8' },
    { id: 'sz_traffic', name: '宿州交通广播', region: '交通', rate: '宿州广播 · HLS', url: 'https://rscdn.ajmide.com/r_2525/nglive_2525.m3u8' },
    { id: 'hf_travel', name: '合肥文旅广播', region: '文旅', rate: '合肥广播 · HLS', url: 'https://rscdn.ajmide.com/r_175/nglive_175.m3u8' },
    { id: 'sd_traffic', name: '山东交通广播', region: '交通', rate: '山东广播 · HLS', url: 'http://audiolive302.iqilu.com/sdradioJiaotong/sdradio05/playlist.m3u8' },
    { id: 'sd_music', name: '山东音乐广播', region: '音乐', rate: '山东广播 · HLS', url: 'http://audiolive302.iqilu.com/sdradioYinyue/sdradio07/playlist.m3u8' },
    { id: 'bj_art', name: '北京文艺广播', region: '文艺', rate: '北京广播 · HLS', url: 'https://brtv-radiolive.rbc.cn/alive/fm876.m3u8' },
    { id: 'bj_news', name: '北京新闻广播', region: '新闻', rate: '北京广播 · HLS', url: 'https://brtv-radiolive.rbc.cn/alive/fm945.m3u8' },
    { id: 'bj_music', name: '北京音乐广播', region: '音乐', rate: '北京广播 · HLS', url: 'https://brtv-radiolive.rbc.cn/alive/fm974.m3u8' },
    { id: 'bj_traffic', name: '北京交通广播', region: '交通', rate: '北京广播 · HLS', url: 'https://brtv-radiolive.rbc.cn/alive/fm1039.m3u8' },
    { id: 'hifi_radio', name: '天籁之音 · Hi-Fi Radio', region: '高保真音乐', rate: '河南网络电台 · HLS', url: 'https://play-radio-stream3.hndt.com/now/JxkyN5mR/chunklist.m3u8' },
    { id: 'hndt_guofeng', name: '天籁之音 · 国风', region: '国风', rate: '河南网络电台 · HLS', url: 'https://play-radio-stream3.hndt.com/now/UzPxbRaT/chunklist.m3u8' },
    { id: 'hndt_classic', name: '天籁之音 · 经典正流行', region: '流行经典', rate: '河南网络电台 · HLS', url: 'https://play-radio-stream3.hndt.com/now/WUBA5hW2/chunklist.m3u8' },
    { id: 'hndt_80', name: '80后音悦台', region: '怀旧音乐', rate: '河南网络电台 · HLS', url: 'https://play-radio-stream3.hndt.com/now/SFZeH2cb/chunklist.m3u8' },
    { id: 'sh_traffic', name: '上海交通广播 FM105.7', region: '交通', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/266.m3u8' },
    { id: 'sh_opera', name: '上海戏剧曲艺广播', region: '戏曲', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/269.m3u8' },
    { id: 'sh_finance', name: '上海第一财经广播 FM90.9', region: '财经', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/276.m3u8' },
    { id: 'sh_golden', name: '上海经典金曲广播 FM103.7', region: '金曲', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/273.m3u8' },
    { id: 'sh_classic', name: '上海经典音乐广播 FM94.7', region: '古典音乐', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/267.m3u8' },
    { id: 'sh_news', name: '上海新闻广播', region: '新闻', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/270.m3u8' },
    { id: 'sh_pop101', name: '上海动感101 FM101.7', region: '音乐 · 流行', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/274.m3u8' },
    { id: 'sh_yrd', name: '上海长三角之声 FM89.9', region: '综合', rate: '上海广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/275.m3u8' },
    { id: 'zj_music', name: '浙江音乐广播', region: '音乐', rate: '浙江广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4521.m3u8' },
    { id: 'zj_econ', name: '浙江经济广播', region: '财经', rate: '浙江广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4519.m3u8' },
    { id: 'zj_lady', name: '浙江女主播电台', region: '时尚', rate: '浙江广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4524.m3u8' },
    { id: 'nb_news', name: '宁波综合广播', region: '综合', rate: '宁波广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1138.m3u8' },
    { id: 'nb_music', name: '宁波音乐广播', region: '音乐', rate: '宁波广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1142.m3u8' },
    { id: 'nb_traffic', name: '宁波交通广播', region: '交通', rate: '宁波广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1140.m3u8' },
    { id: 'jx_traffic', name: '嘉兴交通经济广播 FM92.2', region: '交通 · 财经', rate: '嘉兴广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1135.m3u8' },
    { id: 'gd_traffic', name: '广东交通之声', region: '交通', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1262.m3u8' },
    { id: 'gd_city', name: '广东城市之声', region: '城市生活', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/469.m3u8' },
    { id: 'gd_news', name: '广东新闻广播', region: '新闻', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1254.m3u8' },
    { id: 'gd_music', name: '广东音乐之声', region: '音乐', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1260.m3u8' },
    { id: 'gd_stock', name: '广东股市广播', region: '财经', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4847.m3u8' },
    { id: 'gd_sports', name: '广东文体广播', region: '体育 · 文娱', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/471.m3u8' },
    { id: 'gd_pearl', name: '广东珠江经济台', region: '财经', rate: '广东广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1259.m3u8' },
    { id: 'sc_city', name: '四川城市之音', region: '城市生活', rate: '四川广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1111.m3u8' },
    { id: 'sc_music', name: '四川音乐广播', region: '音乐', rate: '四川广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1110.m3u8' },
    { id: 'sc_traffic', name: '四川交通广播', region: '交通', rate: '四川广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4886.m3u8' },
    { id: 'ah_story', name: '安徽小说评书广播', region: '评书 · 故事', rate: '安徽广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1951.m3u8' },
    { id: 'ah_opera', name: '安徽戏曲广播', region: '戏曲', rate: '安徽广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1952.m3u8' },
    { id: 'ah_music', name: '安徽音乐广播', region: '音乐', rate: '安徽广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1947.m3u8' },
    { id: 'hf_art', name: '合肥文艺广播', region: '文艺', rate: '合肥广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1975.m3u8' },
    { id: 'nj_music', name: '南京音乐广播', region: '音乐', rate: '南京广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4963.m3u8' },
    { id: 'cz_music', name: '常州音乐广播', region: '音乐', rate: '常州广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/2799.m3u8' },
    { id: 'wlmq_music', name: '乌鲁木齐旅游音乐广播', region: '音乐 · 旅游', rate: '乌鲁木齐广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1920.m3u8' },
    { id: 'wlmq_news', name: '乌鲁木齐新闻广播', region: '新闻', rate: '乌鲁木齐广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1918.m3u8' },
    { id: 'ts_news', name: '唐山综合广播', region: '综合', rate: '唐山广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1657.m3u8' },
    { id: 'ts_traffic', name: '唐山交通文艺广播', region: '交通 · 文艺', rate: '唐山广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1659.m3u8' },
    { id: 'ay_traffic', name: '安阳交通广播', region: '交通', rate: '安阳广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/2138.m3u8' },
    { id: 'ny_news', name: '南阳综合广播', region: '综合', rate: '南阳广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/1213.m3u8' },
    { id: 'cs_music', name: '长沙音乐广播', region: '音乐', rate: '长沙广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4930.m3u8' },
    { id: 'dl_traffic', name: '大连交通广播', region: '交通', rate: '大连广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/3997.m3u8' },
    { id: 'll_news', name: '吕梁综合广播', region: '综合', rate: '吕梁广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4020.m3u8' },
    { id: 'll_traffic', name: '吕梁交通广播', region: '交通', rate: '吕梁广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/4899.m3u8' },
    { id: 'xn_news', name: '咸宁综合广播', region: '综合', rate: '咸宁广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/5067.m3u8' },
    { id: 'xn_traffic', name: '咸宁交通音乐广播', region: '交通 · 音乐', rate: '咸宁广播 · HLS', url: 'https://ls-hw.qtfm.cn/live/5068.m3u8' },
    /* 游戏音乐电台（GTARadio 游戏内置电台 / Rainwave / 独立游戏电台；设备实测可解码） */
    { id: 'gta_vcfm', name: 'GTA Vice City FM', region: '游戏音乐 · GTA IV', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/4/vcfm' },
    { id: 'gta_rise', name: 'GTA Rise FM', region: '游戏音乐 · GTA III', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/3/rise' },
    { id: 'gta_game', name: 'GTA Game Radio', region: '游戏音乐 · GTA III', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/3/game' },
    { id: 'gta_msx', name: 'GTA MSX FM', region: '游戏音乐 · GTA III', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/3/msx' },
    { id: 'gta_rock', name: 'GTA Liberty Rock Radio', region: '游戏音乐 · GTA IV', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/4/liberty_rock' },
    { id: 'gta_fusion', name: 'GTA Fusion FM', region: '游戏音乐 · GTA IV', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/4/fusion_fm' },
    { id: 'gta_dance', name: 'GTA Electro Choc', region: '游戏音乐 · GTA IV', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/4/dance_mix' },
    { id: 'gta_journey', name: 'GTA The Journey', region: '游戏音乐 · GTA IV', rate: 'GTARadio · MP3', url: 'https://audio.gtaradio.net/4/classical_ambient' },
    { id: 'rw_all', name: 'Rainwave · 综合游戏音乐', region: '游戏音乐', rate: 'Rainwave · MP3', url: 'https://relay.rainwave.cc/all.mp3' },
    { id: 'rw_game', name: 'Rainwave · Game Music', region: '游戏音乐', rate: 'Rainwave · MP3', url: 'https://allrelays.rainwave.cc/game.mp3' },
    { id: 'rw_chiptune', name: 'Rainwave · Chiptunes', region: '游戏音乐 · 芯片', rate: 'Rainwave · MP3', url: 'https://allrelays.rainwave.cc/chiptune.mp3' },
    { id: 'rw_ocremix', name: 'Rainwave · OCRemix', region: '游戏音乐 · 混音', rate: 'Rainwave · MP3', url: 'https://allrelays.rainwave.cc/ocremix.mp3' },
    { id: 'rw_covers', name: 'Rainwave · Covers', region: '游戏音乐 · 翻奏', rate: 'Rainwave · MP3', url: 'https://allrelays.rainwave.cc/covers.mp3' },
    { id: 'spritelayer', name: 'SpriteLayer 游戏电台', region: '游戏音乐', rate: 'SpriteLayer · HLS', url: 'https://radio.spritelayerradio.com/hls/spritelayer_video_game_radio/live.m3u8' },
    { id: 'modfm', name: 'ModFM', region: '游戏音乐 · 模组音乐', rate: 'ModFM · MP3', url: 'http://radio.modules.pl:8500/;' },
    { id: 'cpc_scene', name: 'CPC Scene Radio', region: '复古游戏 · 芯片', rate: 'CPC Scene · MP3', url: 'https://a1.asurahosting.com/listen/cpc_scene_radio/radio.mp3' },
    { id: 'nolife', name: 'NoLife-Radio', region: '游戏音乐 · 法语', rate: 'NoLife · MP3', url: 'https://listen.nolife-radio.com/' },
    { id: 'classicfm_vgm', name: 'Classic FM 游戏音乐', region: '游戏音乐 · 管弦', rate: 'Classic FM · AAC', url: 'https://icecast.thisisdax.com/ClassicFM-M-Gaming' },
    { id: 'vocaloid', name: 'Vocaloid Radio', region: '二次元 · Vocaloid', rate: 'MP3', url: 'http://198.27.74.142:8019/stream' },
    /* 国际电台（设备实测直连/经 OECT 代理可解码） */
    { id: 'abc_ra', name: 'ABC Radio Australia', region: '国际 · 澳大利亚', rate: 'ABC · HLS', url: 'https://mediaserviceslive.akamaized.net/hls/live/2038266/ramulti/masterhq.m3u8' },
    { id: 'abc_triplej', name: 'ABC triple j', region: '国际 · 澳大利亚', rate: 'ABC · HLS', url: 'https://mediaserviceslive.akamaized.net/hls/live/2038308/triplejnsw/master.m3u8' },
    { id: 'kexp', name: 'KEXP 90.3', region: '国际 · 美国 西雅图', rate: 'KEXP · AAC', url: 'https://kexp.streamguys1.com/kexp160.aac' },
    { id: 'jazz24', name: 'Jazz24', region: '国际 · 美国 爵士', rate: 'Jazz24 · MP3', url: 'https://knkx-live-a.edge.audiocdn.com/6285_128k' },
    { id: 'radioparadise', name: 'Radio Paradise', region: '国际 · 美国 精选', rate: 'Radio Paradise · AAC', url: 'http://stream.radioparadise.com/aac-128' },
    { id: 'somafm_indie', name: 'SomaFM Indie Pop Rocks', region: '国际 · 美国 独立', rate: 'SomaFM · AAC', url: 'https://ice6.somafm.com/indiepop-128-aac' },
    { id: 'somafm_lush', name: 'SomaFM Lush', region: '国际 · 美国 人声', rate: 'SomaFM · MP3', url: 'https://ice6.somafm.com/lush-128-mp3' },
    { id: 'somafm_u80', name: 'SomaFM Underground 80s', region: '国际 · 美国 80s', rate: 'SomaFM · MP3', url: 'https://ice6.somafm.com/u80s-128-mp3' },
    { id: 'srf_jazz', name: 'Radio Swiss Jazz', region: '国际 · 瑞士 爵士', rate: 'SRF · AAC', url: 'https://stream.srg-ssr.ch/srgssr/rsj/aac/192' },
    { id: 'srf_classic', name: 'Radio Swiss Classic', region: '国际 · 瑞士 古典', rate: 'SRF · AAC', url: 'https://stream.srg-ssr.ch/srgssr/rsc_de/aac/192' },
    { id: 'srf_pop', name: 'Radio Swiss Pop', region: '国际 · 瑞士 流行', rate: 'SRF · MP3', url: 'https://stream.srg-ssr.ch/srgssr/rsp/mp3/128' },
    { id: 'wqxr', name: 'WQXR 105.9 古典', region: '国际 · 美国 纽约', rate: 'WQXR · MP3', url: 'http://stream.wqxr.org/wqxr' },
    { id: 'npr', name: 'NPR Program Stream', region: '国际 · 美国 新闻', rate: 'NPR · MP3', url: 'http://npr-ice.streamguys1.com/live.mp3' },
    { id: 'wfmt', name: 'WFMT 古典', region: '国际 · 美国 芝加哥', rate: 'WFMT · AAC', url: 'https://wfmt.streamguys1.com/main-source' },
    { id: 'caroline', name: 'Radio Caroline', region: '国际 · 英国 摇滚', rate: 'MP3', url: 'http://78.129.202.200:8040/;' },
    { id: 'linn', name: 'Linn Radio', region: '国际 · 英国 高保真', rate: 'Linn · MP3', url: 'http://radio.linn.co.uk:8003/autodj' },
    { id: 'rmc', name: 'RMC Radio Monte Carlo', region: '国际 · 意大利', rate: 'RMC · MP3', url: 'http://icecast.unitedradio.it/RMC.mp3' },
    { id: 'radio105', name: 'Radio 105', region: '国际 · 意大利', rate: 'Mediaset · MP3', url: 'http://icecast.unitedradio.it/Radio105.mp3' },
    { id: 'npo_r1', name: 'NPO Radio 1', region: '国际 · 荷兰 新闻', rate: 'NPO · MP3', url: 'http://icecast.omroep.nl/radio1-bb-mp3' },
    { id: 'capital', name: 'Capital FM 伦敦', region: '国际 · 英国 流行', rate: 'Global · MP3', url: 'http://media-ice.musicradio.com/CapitalMP3' },
    { id: 'classicfm', name: 'Classic FM', region: '国际 · 英国 古典', rate: 'Global · MP3', url: 'http://media-ice.musicradio.com/ClassicFMMP3' },
    { id: 'rne_rn', name: 'RNE Radio Nacional', region: '国际 · 西班牙', rate: 'RNE · MP3', url: 'https://dispatcher.rndfnk.com/crtve/rne1/mad/mp3/high' },
    { id: 'kcrw', name: 'KCRW Eclectic 24', region: '国际 · 美国 洛杉矶', rate: 'KCRW · MP3', url: 'https://streams.kcrw.com/e24_mp3' },
    { id: 'deyunshe', name: '德云社相声合集', region: '相声', rate: 'zeno.fm · MP3', url: 'https://stream.zeno.fm/yqawwmweq8mtv' },
    { id: 'ahstory', name: '安徽小说评书广播', region: '评书', rate: '蜻蜓FM · HLS', url: 'https://ls-hw.qtfm.cn/live/1951/64k.m3u8' },
    { id: 'zbpp277', name: '正经叭叭 · vol.277', region: '中文脱口秀 · 播客单集', rate: '蜻蜓FM · M4A', url: 'https://podcast.xmcdn.com/storages/d331-audiofreehighqps/D9/41/GKwRIRwO0PbkAkRsXQT8dd1V.m4a?channel=rss&album_id=50908022&track_id=1033282682&uid=25494227' },
    { id: 'zbpp276', name: '正经叭叭 · vol.276', region: '中文脱口秀 · 播客单集', rate: '蜻蜓FM · M4A', url: 'https://podcast.xmcdn.com/storages/bca2-audiofreehighqps/98/09/GKwRIUEOyE3LAt0_3QT44pD7.m4a?channel=rss&album_id=50908022&track_id=1031610373&uid=25494227' },
    { id: 'haochen', name: '皓辰脱口秀 · 4.1', region: '中文脱口秀 · 播客单集', rate: '蜻蜓FM · M4A', url: 'https://vohwod-client-sign.qtfm.cn/m4a/5ca2c1107cb8915df65630c1_12201852_64.m4a' },
    { id: 'comedy977', name: '.977 Comedy', region: '国际 · 美国 喜剧', rate: 'StreamTheWorld · MP3', url: 'http://26433.live.streamtheworld.com/977_COMEDY_SC' },
    { id: 'comedy104', name: 'Comedy 104 Radiostorm', region: '国际 · 美国 喜剧', rate: 'Radiostorm · MP3', url: 'https://ais-sa5.cdnstream1.com/b42761_64mp3' },
    { id: 'fm181comedy', name: '181.FM Comedy Club', region: '国际 · 美国 喜剧', rate: '181.FM · MP3', url: 'https://listen.181fm.com/181-comedy_128k.mp3' },
    { id: 'iheartcomedy', name: 'iHeart Comedy', region: '国际 · 美国 喜剧', rate: 'iHeart · HLS', url: 'https://stream.revma.ihrhls.com/zc4902/hls.m3u8' },
    { id: 'comedyuk', name: 'ComedyUK', region: '国际 · 英国 喜剧', rate: 'RCS · MP3', url: 'https://stream.rcs.revma.com/cp7w38a8hxnwv' },
    { id: 'rokit_bc', name: 'ROKit British Comedy 1', region: '国际 · 英国 喜剧', rate: 'ROKit · MP3', url: 'https://streaming04.liveboxstream.uk/proxy/roksta14/stream' },
    { id: 'britcom3', name: 'BritCom 3 Pumpkin FM', region: '国际 · 英国 经典喜剧', rate: 'Pumpkin FM · MP3', url: 'https://cast2.asurahosting.com/proxy/britcom3/stream' },
    { id: 'ffncomedy', name: 'FFN Comedy', region: '国际 · 德国 喜剧', rate: 'FFN · MP3', url: 'https://ffn.stream36.radiohost.de/ffn-comedy_mp3-192' },
    { id: 'radiohumor', name: 'Radio Humor', region: '国际 · 捷克 幽默', rate: 'Abradio · MP3', url: 'http://mp3stream4.abradio.cz:8000/humor128.mp3' },
    { id: 'radiocomedy', name: 'Rádió Comedy', region: '国际 · 匈牙利 喜剧', rate: 'Asura · MP3', url: 'https://a7.asurahosting.com/listen/radio_comedy/radio.mp3' },
    { id: 'zoo105', name: 'Radio 105 Zoo Radio', region: '国际 · 意大利 喜剧', rate: 'United Radio · MP3', url: 'http://icy.unitedradio.it/105Zoo.mp3' }
];

/* 当前电台 id 持久化到 localStorage: 页面刷新后恢复「正在播放 / 停止」状态 */
var RADIO_CURRENT_KEY = 'zb_radio_current';
function radioLoadCurrent() {
    try {
        var id = localStorage.getItem(RADIO_CURRENT_KEY);
        return (id && _radioStation(id)) ? id : null;
    } catch (e) { return null; }
}
function radioSaveCurrent(id) {
    try {
        if (id) localStorage.setItem(RADIO_CURRENT_KEY, id);
        else localStorage.removeItem(RADIO_CURRENT_KEY);
    } catch (e) {}
}

/* 固件 media_playing 同步: 设备端已停止(语音/其他端停止)时清除面板「正在播放」状态 */
function syncRadioFromDevice(playing) {
    if (playing) return;
    if (S.radio.current) {
        S.radio.current = null;
        radioSaveCurrent(null);
        renderRadio();
    }
}

/* 设备助手固件内置 MCP 工具（与 sair mcp_handler.c 同步维护，只读参考） */
var MCP_TOOLS = [
    { name: 'self.get_device_status', desc: '查设备状态：电量、音量、CPU、内存' },
    { name: 'self.audio_speaker.volume_up', desc: '音量调大一格（原生音量条）' },
    { name: 'self.audio_speaker.volume_down', desc: '音量调小一格（原生音量条）' },
    { name: 'self.get_system_info', desc: '查版本、音量、电量等系统信息' },
    { name: 'self.clean_junk', desc: '清理临时文件与缓存，释放内存' },
    { name: 'self.get_mcp_tools', desc: '列出全部可用 MCP 工具' },
    { name: 'self.reboot', desc: '重启设备（仅响应明确的"重启"指令）' },
    { name: 'self.poweroff', desc: '关机（原生关机动画，"关机/不玩了"）' },
    { name: 'self.limit_info', desc: '查今日使用时长：已用/上限/剩余' },
    { name: 'self.limit_delay', desc: '达限后延长使用 N 分钟（需家长开启）' },
    { name: 'self.screen_off_set', desc: '设置会话中自动息屏秒数（0=不息屏）' },
    { name: 'self.screen_off_now', desc: '立即息屏，语音对话继续' },
    { name: 'self.screen_on_now', desc: '亮屏（"亮屏/打开屏幕"）' }
];

/* 已知插件的中文名与用途说明（未知插件显示原名称） */
var PLUGIN_META = {
    files:     { cn: '文件管理',   desc: '文件列表/删除/批量清理（上传下载为核心功能，装插件才有列表管理）' },
    procs:     { cn: '进程管理',   desc: '进程清单查看与启停控制（不装则无进程管理）' },
    usb:       { cn: 'USB 模式',   desc: 'USB 存储模式查询与重选、存储卡开关（不装则无 USB 控制）' },
    lights:    { cn: '灯控管理',   desc: '屏幕背光/呼吸灯/按键背光三灯合一（不装则背光滑条与灯开关回落内置）' },
    battery:   { cn: '电池守护',   desc: '电池采样记录 + 低电关机守护（卸载后失去低电保护与电池详情，建议常驻）' },
    demo:      { cn: '框架演示',   desc: '插件框架演示与崩溃隔离测试，可安全卸载' }
};

var LOG = {
    xwebd: { clearLine: -1, lastCount: 0 },
    assistant: { clearLine: -1, lastCount: 0 },
    panel: { clearLine: -1, lastCount: 0 }
};

var STATE_MAP = {
    'Idle': '空闲',
    'Connecting': '连接中',
    'Listening': '监听中',
    'Speaking': '说话中',
    'Cleaning': '清理中',
    'Starting': '启动中',
    'Activating': '激活中'
};

// ==================== Utilities ====================

function $(id) { return document.getElementById(id); }

function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function stripAnsi(s) {
    return s.replace(/\x1b\[[0-9;]*m/g, '').replace(/\[[\d;]*m/g, function(m) {
        if (/^\[\d+m$/.test(m)) return '';
        return m;
    });
}

/* ---- 叹号 tooltip(2026-08-31): 长功能解释收进浮窗, 不撑乱排版 ----
 * 静态 HTML 直接写 <span class="tip-ico" data-tip="说明">!</span>;
 * JS 动态渲染处用 tip('说明') 生成。浮窗单例 fixed 定位, 不受滚动容器裁剪 */
function tip(text) {
    return '<span class="tip-ico" data-tip="' + escapeHtml(text).replace(/"/g, '&quot;') + '" tabindex="-1">!</span>';
}

(function initTipFloat() {
    var pop = null;
    function hide() { if (pop) { pop.remove(); pop = null; } }
    function show(ico) {
        var text = ico.getAttribute('data-tip') || '';
        if (!text) return;
        hide();
        pop = document.createElement('div');
        pop.className = 'tip-float';
        pop.textContent = text;
        document.body.appendChild(pop);
        var r = ico.getBoundingClientRect();
        var pw = pop.offsetWidth, ph = pop.offsetHeight;
        var x = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
        var y = r.bottom + 6;
        if (y + ph > window.innerHeight - 8) y = Math.max(8, r.top - ph - 6); /* 贴底翻上方 */
        pop.style.left = x + 'px';
        pop.style.top = y + 'px';
    }
    document.addEventListener('mouseover', function(e) {
        var ico = e.target && e.target.closest ? e.target.closest('.tip-ico') : null;
        if (ico) show(ico);
        else hide();
    });
    window.addEventListener('scroll', hide, true);
})();

function toast(msg, type) {
    type = type || 'info';
    var el = $('toast');
    el.textContent = msg;
    el.className = 'toast ' + type + ' toast-show';
    el.style.display = 'flex';
    clearTimeout(el._t);
    el._t = setTimeout(function() {
        el.className = 'toast ' + type + ' toast-hide';
        el._t2 = setTimeout(function() { el.style.display = 'none'; }, 400);
    }, 2500);
}

/* ==================== Wait Bar (倒计时等待条) ====================
 * 2026-10-18: 长操作(ADB检测/部署等)显示倒计时, 前端 api() 统一 15s 超时,
 * 倒计时从 15 递减——让用户知道系统在工作, 避免误以为按钮失效而连点 */
var _waitTimer = null;
function showWait(msg, seconds) {
    var el = $('waitbar');
    if (!el) return;
    var remain = seconds || 15;
    var label = $('waitbarMsg');
    label.textContent = msg + ' ' + remain + 's';
    el.style.display = 'flex';
    clearInterval(_waitTimer);
    _waitTimer = setInterval(function() {
        remain--;
        if (remain < 0) { clearInterval(_waitTimer); _waitTimer = null; return; }
        label.textContent = msg + ' ' + remain + 's';
    }, 1000);
}
function hideWait() {
    if (_waitTimer) { clearInterval(_waitTimer); _waitTimer = null; }
    var el = $('waitbar');
    if (el) el.style.display = 'none';
}

function flashEl(el) {
    if (!el) return;
    el.classList.add('flash');
    setTimeout(function() { el.classList.remove('flash'); }, 400);
}

/* null 防御(2026-08-31): 重构删卡后 overlay id 失配曾致 connectDevice 直接
 * TypeError 中断——连接请求都发不出, 表现为"点连接转圈无超时" */
function showOverlay(id) { var el = document.getElementById(id); if (el) el.style.display = 'flex'; }
function hideOverlay(id) { var el = document.getElementById(id); if (el) el.style.display = 'none'; }

/* 静默中断兜底(2026-10-07): 未捕获的异步异常(如元素缺失导致的 TypeError)
 * 弹错误提示而非静默吞掉, 根治"点击无反应"类故障 */
window.addEventListener('unhandledrejection', function(e) {
    if (!document.getElementById('toast')) return;
    var msg = (e.reason && e.reason.message) ? e.reason.message : String(e.reason || '');
    toast('操作异常: ' + msg, 'error');
});

async function api(path, opts) {
    opts = opts || {};
    var controller = new AbortController();
    var timer = setTimeout(function() { controller.abort(); }, opts.timeout || 15000);
    try {
        var r = await fetch(path, {
            method: opts.method || 'GET',
            headers: opts.headers || {},
            body: opts.body || undefined,
            signal: controller.signal,
        });
        clearTimeout(timer);
        var data = await r.json();
        return data;
    } catch (e) {
        clearTimeout(timer);
        if (e.name === 'AbortError') return { ok: false, error: '请求超时' };
        return { ok: false, error: e.message };
    }
}

// ==================== Confirm Dialog ====================

function copyToClipboard(text) {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
    } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    }
}

function renderActivationCode(code, activated) {
    var el = $('assistantActivation');
    if (!el) return;
    if (activated && code) {
        el.innerHTML = '<span class="activation-code-wrap"><span class="code-text">' + escapeHtml(code) + '</span>' +
            '<button class="btn-copy" data-code="' + escapeHtml(code).replace(/"/g, '&quot;') + '">复制</button></span>';
    } else if (activated) {
        el.innerHTML = '<span class="activation-code-wrap"><span style="color:var(--accent)">已激活</span></span>';
    } else if (code) {
        el.innerHTML = '<span class="activation-code-wrap"><span class="code-text">' + escapeHtml(code) + '</span>' +
            '<button class="btn-copy" data-code="' + escapeHtml(code).replace(/"/g, '&quot;') + '">复制</button></span>';
    } else {
        el.textContent = '未激活';
        el.style.color = 'var(--text-muted)';
    }
}

function copyActivationCode(btn) {
    var code = btn.getAttribute('data-code');
    if (!code) return;
    copyToClipboard(code);
    btn.textContent = '已复制';
    btn.classList.add('copied');
    setTimeout(function() { btn.textContent = '复制'; btn.classList.remove('copied'); }, 1500);
    toast('激活码已复制到剪贴板', 'success');
}

// ==================== MCP Tools Management ====================

function renderMcpTools() {
    var container = $('mcpToolsList');
    if (!container) return;
    var html = '';
    for (var i = 0; i < MCP_TOOLS.length; i++) {
        var t = MCP_TOOLS[i];
        html += '<div class="mcp-tool-item">';
        html += '<span class="mcp-tool-name">' + escapeHtml(t.name) + '</span>';
        html += '<span class="mcp-tool-desc">' + escapeHtml(t.desc) + '</span>';
        html += '</div>';
    }
    container.innerHTML = html;
}

function showConfirm(msg, opts) {
    opts = opts || {};
    var overlay = $('confirmOverlay');
    // 弹窗元素缺失时降级为原生 confirm(2026-10-07): 避免部署等关键流程
    // 因 $() 返回 null 触发 TypeError 而静默中断("点击无反应")
    if (!overlay || !$('confirmMessage') || !$('confirmIcon') || !$('confirmOk')) {
        return Promise.resolve(window.confirm(msg));
    }
    return new Promise(function(resolve) {
        S.confirmResolve = resolve;
        $('confirmMessage').textContent = msg;
        $('confirmIcon').textContent = opts.icon || '⚠️';
        var okBtn = $('confirmOk');
        okBtn.textContent = opts.okText || '确定';
        okBtn.className = opts.danger ? 'btn btn-danger' : 'btn btn-primary';
        overlay.style.display = 'flex';
    });
}

function resolveConfirm(result) {
    $('confirmOverlay').style.display = 'none';
    if (S.confirmResolve) {
        S.confirmResolve(result);
        S.confirmResolve = null;
    }
}

// ==================== Particles ====================

(function initParticles() {
    var canvas = document.getElementById('particles');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    var particles = [];
    for (var i = 0; i < 120; i++) {
        particles.push({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            r: Math.random() * 2.5 + 0.5,
            alpha: Math.random() * 0.4 + 0.05,
            speed: Math.random() * 0.3 + 0.1,
            phase: Math.random() * Math.PI * 2,
        });
    }
    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        var t = Date.now() * 0.001;
        for (var i = 0; i < particles.length; i++) {
            var p = particles[i];
            var a = p.alpha * (0.3 + 0.7 * Math.sin(t * p.speed * 5 + p.phase));
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(50, 240, 140, ' + a + ')';
            ctx.fill();
        }
        requestAnimationFrame(animate);
    }
    animate();
    window.addEventListener('resize', function() {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    });
})();

// ==================== 顶层页签 ====================
/* 顶层页签切换: 只切 section 的 hidden, 不碰原有 wired/wireless
 * 状态机、轮询和日志逻辑。切回原页时重算 viewport 高度(它原本由 applyMode 驱动) */
function switchTab(name) {
    var tabs = ['connect', 'kernel', 'assistant', 'device', 'custom', 'radio', 'saver', 'classic'];
    if (tabs.indexOf(name) < 0) name = 'connect';
    S.tab = name;
    /* 页签写入 URL hash：刷新后停留在当前页签，便于分享/收藏具体页 */
    if (location.hash !== '#' + name) {
        try { history.replaceState(null, '', '#' + name); } catch (e) { location.hash = name; }
    }
    tabs.forEach(function(t) {
        var suffix = t.charAt(0).toUpperCase() + t.slice(1);
        $('tab' + suffix).hidden = (t !== name);
        var btn = $('tabBtn' + suffix);
        btn.classList.toggle('active', t === name);
        btn.setAttribute('aria-selected', String(t === name));
    });
    /* 窄屏页签横向滚动时，把当前页签滚到可见 */
    var bar = $('topTabs');
    var curBtn = $('tabBtn' + name.charAt(0).toUpperCase() + name.slice(1));
    if (bar && curBtn && bar.scrollWidth > bar.clientWidth) {
        var base = curBtn.offsetParent === bar ? 0 : bar.offsetLeft;
        bar.scrollLeft = Math.max(0, curBtn.offsetLeft - base - (bar.clientWidth - curBtn.offsetWidth) / 2);
    }
    moveSharedCards(name === 'kernel'); /* 面板内核+插件卡在控制面板/内核页签间共享 */
    moveAssistantCards(name === 'assistant'); /* 语音助手+自检卡在控制面板/助手页签间共享 */
    moveDeviceCards(name === 'device'); /* 进程+文件卡在控制面板/设备页签间共享 */
    if (name === 'classic' || name === 'assistant' || name === 'device' || name === 'custom') requestAnimationFrame(updateViewportHeight);
    if (name === 'connect') { loadHostHistory(); syncConnectTabBtn(); }
    if (name === 'device') { refreshSdcard(); refreshMemProbe(); refreshLauncherDeploy(); }
    if (name === 'custom') { refreshBackground(); refreshTheme(); refreshStandby(); }
    if (name === 'saver') refreshSaver();
    syncLogStreams(); /* 日志卡只在 classic 页签, 离开就断流, 回来再连 */
}

/* 连接建立后补刷当前页签数据（直接带 hash 打开 #custom/#device 时，切页发生在连接之前） */
function refreshTabData() {
    if (S.tab === 'device') { refreshSdcard(); refreshMemProbe(); refreshLauncherDeploy(); }
    if (S.tab === 'custom') { refreshBackground(); refreshTheme(); refreshStandby(); }
    if (S.tab === 'saver') refreshSaver();
}

/* 共享卡归位: 必须**倒序**处理。
 * 正序时, 同父相邻卡的前一张会以"还在别处的后一张"当锚点(锚点校验失败→退化成 append),
 * 导致归位后顺序错乱(2026-12-13 由 test_device_tab 抓到: processCard/fileCard 同属第三排)。
 * 倒序时后一张先回到原位, 前一张就能以它作有效锚点。不同父节点时倒序结果与正序一致。 */
function restoreSharedCards(home) {
    for (var i = home.length - 1; i >= 0; i--) {
        var h = home[i];
        if (h.el.parentNode !== h.parent) {
            h.parent.insertBefore(h.el, h.next && h.next.parentNode === h.parent ? h.next : null);
        }
    }
}

/* 面板内核管理 + 插件管理两张卡: 同一份 DOM, 切到内核页签时移入, 切回时归位到控制面板无线页原位置.
 * 首次调用记录原父节点/兄弟节点作为"家", 之后仅做移动, ID 不变、状态不丢. */
function moveSharedCards(toKernel) {
    var xw = $('xwebdSection'), plug = $('plugCard'), grid = $('kernelSharedGrid');
    if (!xw || !plug || !grid) return;
    if (!S._sharedCardHome) {
        S._sharedCardHome = [
            { el: xw, parent: xw.parentNode, next: xw.nextSibling },
            { el: plug, parent: plug.parentNode, next: plug.nextSibling }
        ];
    }
    if (toKernel) {
        grid.appendChild(xw);
        grid.appendChild(plug);
    } else {
        restoreSharedCards(S._sharedCardHome);
    }
}

/* 语音助手管理 + 助手环境自检两张卡: 同一份 DOM, 切到助手页签时移入, 切回归位(方案同 moveSharedCards).
 * 顺序: 语音助手管理在上, 环境自检在下. ID 不变, 配置/按钮等操作仍是同一元素. */
function moveAssistantCards(toAssistant) {
    var asst = $('assistantSection'), diag = $('diagCard'), grid = $('assistantSharedGrid');
    if (!asst || !diag || !grid) return;
    if (!S._assistantCardHome) {
        S._assistantCardHome = [
            { el: asst, parent: asst.parentNode, next: asst.nextSibling },
            { el: diag, parent: diag.parentNode, next: diag.nextSibling }
        ];
    }
    if (toAssistant) {
        grid.appendChild(asst);
        grid.appendChild(diag);
    } else {
        restoreSharedCards(S._assistantCardHome);
    }
}

/* 进程管理 + 文件管理两张卡: 同一份 DOM, 切到设备页签时移入并排, 切回归位(方案同前).
 * SD 卡文件管理卡是设备页独有(静态在 tabDevice 内), 不参与移动. */
function moveDeviceCards(toDevice) {
    var proc = $('processCard'), file = $('fileCard'), grid = $('deviceSharedGrid');
    if (!proc || !file || !grid) return;
    if (!S._deviceCardHome) {
        S._deviceCardHome = [
            { el: proc, parent: proc.parentNode, next: proc.nextSibling },
            { el: file, parent: file.parentNode, next: file.nextSibling }
        ];
    }
    if (toDevice) {
        grid.appendChild(proc);
        grid.appendChild(file);
    } else {
        restoreSharedCards(S._deviceCardHome);
    }
}

// ---- 连接地址历史(2026-12-13): 只存最近 6 个成功地址, 存服务端本地文件(~/.xiaozhi-zhiban/host_history.json) ----
var HOST_HISTORY_KEY = 'zb_host_history';  /* 仅作后端不可用时的兜底 */
var THEME_KEY = 'zb_theme';
var CONN_KEY = 'zb_conn';

/* 连接态快照(2026-12-13): 后端 xwebd 是全局单例, 刷新页面不断设备连接,
 * 只丢前端 JS 状态。存下这次连接方式供刷新后静默复原, 免去每次手动重连 */
function saveConnState(state) {
    try { localStorage.setItem(CONN_KEY, JSON.stringify(state)); } catch (e) {}
}
function clearConnState() {
    try { localStorage.removeItem(CONN_KEY); } catch (e) {}
}
function getConnState() {
    try { return JSON.parse(localStorage.getItem(CONN_KEY) || 'null'); } catch (e) { return null; }
}

/* 读: 同步返回内存缓存(未加载则回落 localStorage 兜底), 保持调用方接口不变 */
function getHostHistory() {
    if (Array.isArray(S.hostHistory)) return S.hostHistory.slice(0, 6);
    try {
        var v = JSON.parse(localStorage.getItem(HOST_HISTORY_KEY) || '[]');
        return Array.isArray(v) ? v.slice(0, 6) : [];
    } catch (e) { return []; }
}

function _setHostHistory(list) {
    S.hostHistory = Array.isArray(list) ? list.slice(0, 6) : [];
    try { localStorage.setItem(HOST_HISTORY_KEY, JSON.stringify(S.hostHistory)); } catch (e) {}
    renderHostHistory();
}

/* 从服务端本地文件加载历史(换浏览器/换端口都能读到同一份) */
async function loadHostHistory() {
    try {
        var r = await api('/api/host-history');
        if (r && !r.error) { _setHostHistory(r.hosts || []); return; }
    } catch (e) {}
    renderHostHistory();  /* 后端不可用时仍渲染兜底缓存 */
}

/* 写: 服务端为准, 后端返回最新列表回写缓存 */
async function saveHostHistory(host) {
    host = (host || '').trim();
    if (!host) return;
    var optimistic = getHostHistory().filter(function(h) { return h !== host; });
    optimistic.unshift(host);
    _setHostHistory(optimistic);  /* 立即更新 UI, 不等网络 */
    try {
        var r = await api('/api/host-history', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ host: host }) });
        if (r && !r.error && Array.isArray(r.hosts)) _setHostHistory(r.hosts);
    } catch (e) {}
}

async function clearHostHistory() {
    S.hostHistory = [];
    try { localStorage.removeItem(HOST_HISTORY_KEY); } catch (e) {}
    renderHostHistory();
    try { await api('/api/host-history', { method: 'DELETE' }); } catch (e) {}
    toast('已清除连接地址历史', 'info');
}

function pickHost(host) {
    $('connectHost').value = host;
    $('deviceHost').value = host;
    toast('已填入 ' + host, 'info');
}

function renderHostHistory() {
    var box = $('hostHistory');
    var dl = $('connectHostList');
    if (!box || !dl) return;
    var list = getHostHistory();
    box.innerHTML = '';
    dl.innerHTML = '';
    if (!list.length) {
        box.innerHTML = '<span class="host-empty">暂无历史，连接成功后自动保存</span>';
        return;
    }
    list.forEach(function(h) {
        var opt = document.createElement('option');
        opt.value = h;
        dl.appendChild(opt);
        var chip = document.createElement('button');
        chip.className = 'host-chip';
        chip.textContent = h;
        chip.onclick = (function(x) { return function() { pickHost(x); }; })(h);
        box.appendChild(chip);
    });
}

function connectFromTab() {
    /* 已连接时点击 = 断开, 不必再校验 host */
    if (!S.wl.connected) {
        var host = $('connectHost').value.trim();
        if (!host) { toast('请输入设备IP地址', 'error'); return; }
        $('deviceHost').value = host;
        setMode('wireless');
    }
    connectDevice();
}

async function initConnectionPrefs() {
    await loadHostHistory();  /* 先读服务端历史, 再回填默认地址 */
    var last = getHostHistory()[0];
    if (last && !$('deviceHost').value) {
        $('deviceHost').value = last;
        $('connectHost').value = last;
    }
}

/* 刷新后静默复原连接(2026-12-13): 后端 xwebd 是全局单例, 刷新不断设备连接,
 * 这里只把前端状态/轮询接回去; 后端已断或设备已拔则清快照, 不假装在线 */
async function restoreConnection() {
    var snap = getConnState();
    if (!snap) return;
    if (snap.mode === 'wireless' && snap.host) {
        var info = await api('/api/info');
        if (info && info.xwebd_connected) {
            var host = snap.host;
            setMode('wireless');
            S.wl.host = host;
            $('deviceHost').value = host;
            if ($('connectHost')) $('connectHost').value = host;
            S.wl.connected = true;
            S.wl.xwebd = true;
            updateConnUI(true);
            $('btnConnect').textContent = '断开';
            $('btnConnect').className = 'btn btn-danger';
            $('btnConnect').disabled = false;
            syncConnectTabBtn();
            updateConnStatus('xwebdConnStatus', true);
            startPolling();
            refreshAll();
            refreshTabData();
            var ar = await api('/api/assistant/status');
            var ad = ar.data || ar;
            S.wl.sair = !ar.error && !!ad.running;
            updateConnStatus('assistantConnStatus', S.wl.sair);
            updateSairLocks();
            return;
        }
    } else if (snap.mode === 'wired' && snap.serial) {
        var r = await api('/api/adb/devices');
        var found = (r.devices || []).some(function(d) { return d.serial === snap.serial; });
        if (found) {
            await selectAdbDevice(snap.serial);
            return;
        }
    }
    clearConnState();
}

// ---- 浅色模式 ----
function applyTheme() {
    /* 默认浅色(2026-12-13): 只有用户显式选过深色才回退深色 */
    var light = true;
    try { light = localStorage.getItem(THEME_KEY) !== 'dark'; } catch (e) {}
    document.body.classList.toggle('light', light);
    var btn = $('themeBtn');
    if (btn) btn.textContent = light ? '深色模式' : '浅色模式';
}

function toggleTheme() {
    var light = !document.body.classList.contains('light');
    try { localStorage.setItem(THEME_KEY, light ? 'light' : 'dark'); } catch (e) {}
    applyTheme();
}

// ==================== Mode Switching ====================

function toggleMode() {
    S.mode = S.mode === 'wired' ? 'wireless' : 'wired';
    applyMode();
}

function setMode(mode) {
    if (S.mode !== mode) toggleMode();
}

function applyMode() {
    var track = $('modeTrack');
    var slider = $('panelsSlider');
    if (track) track.classList.toggle('wireless', S.mode === 'wireless');
    if (slider) slider.classList.toggle('show-wireless', S.mode === 'wireless');
    updateViewportHeight();
}

function updateViewportHeight() {
    var viewport = document.querySelector('.panels-viewport');
    var pageId = S.mode === 'wired' ? 'wiredPage' : 'wirelessPage';
    var page = $(pageId);
    if (viewport && page) {
        /* 浮点高度方案(2026-08-31 v3): 整数 scrollHeight 舍入在 DPI 缩放下
         * 会 RO<->写高度 震荡循环刷死主线程(页面加载后零请求、连接后转圈
         * 卡死, 2px 死区仍挡不住). 改用 getBoundingClientRect 浮点值:
         * 写浮点读浮点, 往返稳定, 循环断根; 0.5px 死区仅防噪声 */
        var h = page.getBoundingClientRect().height;
        var cur = parseFloat(viewport.style.height) || 0;
        if (Math.abs(h - cur) < 0.5) return;
        viewport.style.height = h + 'px';
    }
}

// ==================== Formatting ====================

/* 顶部页签固定(2026-12-13)
 * CSS 用 position:sticky 让页签粘住, 但偏移量必须是导航栏**实测高度**:
 * 窄屏(<=900px)时 nav 会 flex-wrap 换行、height:auto 变高, 写死 64px 会留缝或压住页签。
 * 故把实测高度写进 --nav-h; nav 用 ResizeObserver 跟踪, 视口变化也能跟上。
 * is-stuck 仅在真正滚动后加, 用于画一条细分割线(顶部时与导航栏底线重复)。 */
function initStickyTabs() {
    var nav = document.querySelector('.nav');
    var tabs = $('topTabs');
    if (!nav || !tabs) return;

    function syncNavH() {
        var h = nav.offsetHeight || 64;
        document.documentElement.style.setProperty('--nav-h', h + 'px');
        syncStuck();
    }
    function syncStuck() {
        tabs.classList.toggle('is-stuck', (window.scrollY || window.pageYOffset || 0) > 2);
    }

    syncNavH();
    window.addEventListener('scroll', syncStuck, { passive: true });
    window.addEventListener('resize', syncNavH);
    if (window.ResizeObserver) new ResizeObserver(syncNavH).observe(nav);
}

function formatUptime(seconds) {
    if (!seconds && seconds !== 0) return '--';
    var d = Math.floor(seconds / 86400);
    var h = Math.floor((seconds % 86400) / 3600);
    var m = Math.floor((seconds % 3600) / 60);
    if (d > 0) return d + '天' + h + '时';
    if (h > 0) return h + '时' + m + '分';
    return m + '分钟';
}

function formatMem(freeKb, totalKb, cachedKb) {
    if (!totalKb) return '--';
    var usedMb = Math.round((totalKb - freeKb - (cachedKb || 0)) / 1024);
    var totalMb = Math.round(totalKb / 1024);
    return usedMb + '/' + totalMb + ' MB';
}

function formatDisk(usedKb, totalKb) {
    if (!totalKb) return '--';
    return Math.round(usedKb / 1024) + '/' + Math.round(totalKb / 1024) + ' MB';
}

function formatFileTime(t) {
    if (!t) return '--';
    var d = typeof t === 'number' ? new Date(t * 1000) : new Date(t);
    if (isNaN(d.getTime())) return t;
    var pad = function(n) { return n < 10 ? '0' + n : n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function formatSize(bytes) {
    if (!bytes && bytes !== 0) return '--';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

// ==================== Log Rendering ====================

function getLogClass(l) {
    if (l.indexOf('[E]') >= 0 || l.indexOf('ERROR') >= 0 || l.indexOf('CRITICAL') >= 0) return 'log-error';
    if (l.indexOf('[W]') >= 0 || l.indexOf('WARNING') >= 0 || l.indexOf('WARN') >= 0) return 'log-warn';
    if (l.indexOf('[D]') >= 0 || l.indexOf('DEBUG') >= 0) return 'log-debug';
    if (l.indexOf('[I]') >= 0 || l.indexOf('INFO') >= 0) return 'log-info';
    return 'log-info';
}

function renderLogLine(l) {
    var clean = stripAnsi(l);
    var m = clean.match(/^(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s+(DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\s+(\S+):\s+(.*)$/);
    if (m) {
        var dateHtml = '<span style="color:#6a9955">' + escapeHtml(m[1]) + '</span>';
        var levelColors = {DEBUG:'#569cd6', INFO:'#d4d4d4', WARNING:'#e5c07b', WARN:'#e5c07b', ERROR:'#f44747', CRITICAL:'#ff4cff'};
        var lc = levelColors[m[2]] || '#d4d4d4';
        var levelHtml = '<span style="color:' + lc + ';font-weight:600">' + escapeHtml(m[2]) + '</span>';
        var sourceHtml = '<span style="color:#dcdcaa">' + escapeHtml(m[3]) + '</span>';
        var msgHtml = '<span style="color:' + lc + '">' + escapeHtml(m[4]) + '</span>';
        return dateHtml + ' ' + levelHtml + ' ' + sourceHtml + ': ' + msgHtml;
    }
    var cls = getLogClass(clean);
    var colors = {logInfo:'#d4d4d4', logError:'#f44747', logWarn:'#e5c07b', logDebug:'#569cd6', logCritical:'#ff4cff'};
    return '<span style="color:' + (colors[cls] || '#d4d4d4') + '">' + escapeHtml(clean) + '</span>';
}

// ==================== ADB (Wired Mode) ====================

async function adbDetect() {
    /* 同一份设备列表渲染到两处: 控制面板有线页 + 连接页(第一页签) */
    var btns = [$('btnAdbDetect'), $('btnAdbDetectConnect')].filter(Boolean);
    function busy(on) {
        btns.forEach(function(b) { b.disabled = on; b.textContent = on ? '扫描中...' : '扫描设备'; });
    }
    busy(true);
    showWait('正在扫描USB设备', 15);
    try {
        var r = await api('/api/adb/devices');
    } finally {
        hideWait();
        busy(false);
    }

    var lists = [$('adbDeviceList'), $('adbDeviceListConnect')].filter(Boolean);
    function setLists(html) { lists.forEach(function(el) { el.innerHTML = html; }); }

    if (r.error) {
        setLists('<div class="empty-state">ADB 不可用：' + escapeHtml(r.error) + '</div>');
        toast('ADB 不可用', 'error');
        return;
    }

    var devices = r.devices || [];
    if (!devices.length) {
        setLists('<div class="empty-state">未检测到设备<br><small>请确认：①USB线支持数据传输 ②设备已开启USB调试 ③设备已授权此电脑 ④Win7 需手动安装设备 USB 驱动并优先使用 USB2.0 端口（Win10/11 通常免驱）</small></div>');
        toast('未检测到ADB设备', 'info');
        return;
    }

    var html = '';
    for (var i = 0; i < devices.length; i++) {
        var d = devices[i];
        var selected = S.adb.serial === d.serial ? ' selected' : '';
        var stateLabel = (d.state === 'device' || !d.state || d.state === 'unknown') ? '' : (d.state === 'unauthorized' ? '（未授权，请在设备上确认）' : '（' + d.state + '）');
        var stateCls = (d.state === 'device' || !d.state || d.state === 'unknown') ? '' : ' svc-off';
        var xwebdLabel = d.xwebd_installed ? (d.xwebd_status && d.xwebd_status.running ? '内核运行中' : '内核已安装') : '未安装内核';
        var xwebdCls = d.xwebd_installed ? (d.xwebd_status && d.xwebd_status.running ? 'svc-on' : 'svc-off') : 'svc-unknown';
        var initLabel = '';
        if (d.state === 'device' || d.state === 'unknown' || !d.state) {
            if (!(d.initialized || {}).initialized) initLabel = ' · 新设备';
        }
        var model = (d.model && d.model !== 'unknown') ? d.model : ((d.device && d.device !== 'unknown') ? d.device : null);
        var deviceName = model || d.serial;
        var deviceSub = model ? d.serial : '';
        var clickable = (d.state === 'device' || d.state === 'unknown' || !d.state) ? '" data-serial="' + escapeHtml(d.serial) + '"' : ' device-unauthorized"';
        html += '<div class="adb-device-item' + selected + clickable + '">';
        html += '<div class="adb-device-info">';
        html += '<div class="adb-device-serial">' + escapeHtml(deviceName) + '</div>';
        if (deviceSub) html += '<div class="adb-device-model">' + escapeHtml(deviceSub) + stateLabel + '</div>';
        else html += '<div class="adb-device-model">' + stateLabel + '</div>';
        html += '</div>';
        html += '<div class="adb-device-status-col">';
        if (d.state === 'device' || d.state === 'unknown' || !d.state) {
            html += '<div class="adb-device-status svc-status ' + xwebdCls + '">' + xwebdLabel + initLabel + '</div>';
        } else {
            html += '<div class="adb-device-status svc-status' + stateCls + '">' + d.state + '</div>';
        }
        html += '</div></div>';
    }
    setLists(html);

    lists.forEach(function(box) {
        var items = box.querySelectorAll('.adb-device-item[data-serial]');
        for (var idx = 0; idx < items.length; idx++) {
            items[idx].addEventListener('click', (function(el) {
                return function() { selectAdbDevice(el.getAttribute('data-serial')); };
            })(items[idx]));
        }
    });

    if (!S.adb.serial && devices.length === 1) selectAdbDevice(devices[0].serial);
    toast('检测到 ' + devices.length + ' 台设备', 'success');
    updateViewportHeight();
}

function adbDisconnect() {
    if (S.timers.adbInfo) { clearInterval(S.timers.adbInfo); S.timers.adbInfo = null; }
    clearConnState();
    resetConnDevCard();
    S.adb.serial = null;
    S.adb.connected = false;
    ['btnAdbDisconnect', 'btnAdbDisconnectConnect'].forEach(function(id) {
        var el = $(id); if (el) el.style.display = 'none';
    });
    ['adbDeviceInfo', 'adbDeviceInfoConnect'].forEach(function(id) {
        var el = $(id); if (el) el.style.display = 'none';
    });
    $('adbXwebdStatus').textContent = '未检测';
    $('adbXwebdStatus').className = 'svc-status svc-unknown';
    $('adbSairStatus').textContent = '未检测';
    $('adbSairStatus').className = 'svc-status svc-unknown';
    $('btnAdbDeployXwebd').style.display = '';
    $('btnAdbStartXwebd').style.display = 'none';
    $('btnAdbRestartXwebd').style.display = 'none';
    $('btnAdbRemoveXwebd').style.display = 'none';
    $('wiredDiagContainer').innerHTML = '<div class="empty-state">部署前点击「运行自检」检测设备是否满足 xwebd 运行环境</div>';
    ['adbDeviceList', 'adbDeviceListConnect'].forEach(function(id) {
        var el = $(id); if (el) el.innerHTML = '<div class="empty-state">点击「扫描设备」检测通过USB连接的设备</div>';
    });
    toast('已断开设备连接', 'info');
}

async function selectAdbDevice(serial) {
    if (S.wl.connected) {
        stopPolling();
        clearConnState();
        S.wl.connected = false;
        S.wl.xwebd = false;
        S.wl.sair = false;
        updateConnUI(false);
        updateConnStatus('xwebdConnStatus', false);
        updateConnStatus('assistantConnStatus', false);
        $('btnConnect').textContent = '连接';
        $('btnConnect').className = 'btn btn-primary';
        $('btnConnect').disabled = false;
        resetWirelessUI();
    }
    S.adb.serial = serial;
    S.adb.connected = true;
    saveConnState({ mode: 'wired', serial: serial });
    setMode('wired');
    ['btnAdbDisconnect', 'btnAdbDisconnectConnect'].forEach(function(id) {
        var el = $(id); if (el) el.style.display = '';
    });
    var items = document.querySelectorAll('.adb-device-item');
    for (var i = 0; i < items.length; i++) {
        items[i].classList.toggle('selected', items[i].getAttribute('data-serial') === serial);
    }
    await adbRefreshStatus();
    await adbRefreshDeviceInfo();
    await adbRefreshLogs();
    if (S.timers.adbInfo) clearInterval(S.timers.adbInfo);
    S.timers.adbInfo = setInterval(adbRefreshDeviceInfo, 10000);
}

async function adbRefreshStatus() {
    if (!S.adb.serial) return;
    var r = await api('/api/adb/sair-status?serial=' + encodeURIComponent(S.adb.serial));
    if (r.error || !r.sair) {
        // 2026-10-18 修复: 设备半连接时 sair-status 后端串行4-5条adb命令每条吃满
        // 10s超时, 前端15s先超时返回error——直接return会让内核状态永远停在"未检测"
        // (即"一直显示检测中")。降级: 改用较短的check探测, 仍失败则显示"无响应"
        var fb = await api('/api/adb/check?serial=' + encodeURIComponent(S.adb.serial));
        var xel = $('adbXwebdStatus');
        if (fb && fb.adb_available) {
            xel.textContent = fb.xwebd_installed ? '已安装' : '未安装';
            xel.className = 'svc-status ' + (fb.xwebd_installed ? 'svc-off' : 'svc-unknown');
        } else {
            xel.textContent = '无响应';
            xel.className = 'svc-status svc-unknown';
            toast('设备响应异常，请重新插拔USB后重试', 'error');
        }
        return;
    }

    var sair = r.sair || {};
    var xwebd = r.xwebd || {};
    var xwebdEl = $('adbXwebdStatus');

    if (xwebd.running) {
        xwebdEl.textContent = '运行中';
        xwebdEl.className = 'svc-status svc-on';
        $('btnAdbDeployXwebd').style.display = 'none';
        $('btnAdbStartXwebd').style.display = 'none';
        $('btnAdbRestartXwebd').style.display = '';
        $('btnAdbRemoveXwebd').style.display = '';
    } else {
        // 2026-10-07 修复: 原条件(sair.installed || 状态≠未检测)会让全新设备
        // (未装自定义sair且xwebd未运行)跳过内核安装检测, 部署区永远停在"未检测"
        var installed = await api('/api/adb/check?serial=' + encodeURIComponent(S.adb.serial));
        if (installed.xwebd_installed) {
            xwebdEl.textContent = '已安装';
            xwebdEl.className = 'svc-status svc-off';
            $('btnAdbDeployXwebd').style.display = 'none';
            $('btnAdbStartXwebd').style.display = '';
            $('btnAdbRestartXwebd').style.display = '';
            $('btnAdbRemoveXwebd').style.display = '';
        } else {
            xwebdEl.textContent = '未安装';
            xwebdEl.className = 'svc-status svc-unknown';
            $('btnAdbDeployXwebd').style.display = '';
            $('btnAdbStartXwebd').style.display = 'none';
            $('btnAdbRestartXwebd').style.display = 'none';
            $('btnAdbRemoveXwebd').style.display = 'none';
        }
    }

    var sairEl = $('adbSairStatus');
    var sairVer = sair.version || '';
    if (sair.custom_running) {
        sairEl.textContent = sairVer ? '运行中 ' + sairVer : '运行中';
        sairEl.className = 'svc-status svc-on';
        $('btnAdbDeploySairCold').textContent = '部署';
        $('btnAdbRemoveSair').style.display = '';
    } else if (sair.native_running) {
        sairEl.textContent = '原生运行中';
        sairEl.className = 'svc-status svc-off';
        $('btnAdbDeploySairCold').textContent = '部署';
        $('btnAdbRemoveSair').style.display = 'none';
    } else if (sair.custom_installed) {
        sairEl.textContent = sairVer ? '已安装 ' + sairVer : '已安装';
        sairEl.className = 'svc-status svc-off';
        $('btnAdbDeploySairCold').textContent = '部署';
        $('btnAdbRemoveSair').style.display = '';
    } else {
        sairEl.textContent = '未安装';
        sairEl.className = 'svc-status svc-unknown';
        $('btnAdbDeploySairCold').textContent = '部署';
        $('btnAdbRemoveSair').style.display = 'none';
    }
}

async function adbRefreshDeviceInfo() {
    if (!S.adb.serial) return;
    var r = await api('/api/adb/device-info?serial=' + encodeURIComponent(S.adb.serial));
    if (!r || r.error) return;
    $('adbDeviceInfo').style.display = '';
    $('adbModel').textContent = r.model || '--';
    $('adbKernel').textContent = r.kernel || '--';
    $('adbCpu').textContent = r.cpu || '--';
    $('adbIp').textContent = r.wifi_ip || '--';
    $('adbWifi').textContent = r.wifi_connected ? '已连接' : '未连接';
    $('adbUptime').textContent = formatUptime(r.uptime_s);
    $('adbMem').textContent = formatMem(r.mem_free_kb, r.mem_total_kb, r.mem_cached_kb);
    $('adbDisk').textContent = formatDisk(r.disk_used_kb, r.disk_total_kb);
    /* 连接页(第一页签)同步设备简要信息 */
    if ($('adbDeviceInfoConnect')) {
        $('adbDeviceInfoConnect').style.display = '';
        $('adbModelConnect').textContent = r.model || '--';
        $('adbIpConnect').textContent = r.wifi_ip || '--';
        $('adbUptimeConnect').textContent = formatUptime(r.uptime_s);
    }
    syncConnDevCard(r); /* 连接页右侧状态卡同步 */
    updateViewportHeight();
}

async function adbDeployXwebd() {
    // 2026-10-18: 防重入覆盖全程——init-status 最坏30s + 部署耗时, 连点会堆积请求
    if (S.adb.deploying) return;
    S.adb.deploying = true;
    try {
        showWait('正在检测设备状态', 15);
        var initR;
        try {
            initR = await api('/api/adb/init-status?serial=' + encodeURIComponent(S.adb.serial || ''));
        } finally { hideWait(); }
        var isInit, skipConfirm = false;
        if (initR.error || initR.adb_available === false) {
            // 2026-10-18 保底: 检测失败(设备半连接典型)不硬性中止, 两道确认后允许强制部署
            // deploy_xwebd 后端自包含(push/chmod/看门狗/自启/启动), 不依赖检测结果
            var failReason = initR.error || 'ADB不可用';
            var force = await showConfirm(
                '⚠️ 设备状态检测失败\n\n'
                + '原因：' + failReason + '\n\n'
                + '这通常意味着设备处于半连接状态（adbd假死 / USB不稳 / 未确认授权），建议先重新插拔USB或重启设备后再试。\n\n'
                + '如仍要尝试，可强制部署（按新设备流程执行初始化并部署）。是否强制部署？',
                {danger: true, okText: '强制部署'});
            if (!force) return;
            var force2 = await showConfirm(
                '⚠️ 二次确认\n\n'
                + '设备状态未确认，即将按新设备流程强制部署面板内核。\n\n'
                + 'USB连接不稳定时部署可能耗时较长或失败。确定开始部署？',
                {danger: true, okText: '开始部署'});
            if (!force2) return;
            isInit = false;
            skipConfirm = true; // 强制部署的两道确认已含部署意图, 不再走常规确认
        } else {
            isInit = initR.initialized;
        }
        if (!skipConfirm) {
            var confirmMsg = isInit ? '确定部署面板内核？' : '检测到新设备，部署将自动完成初始化（创建启动脚本、配置ADB等）。确定继续？';
            if (!await showConfirm(confirmMsg)) return;
        }
        var progress = $('adbXwebdProgress');
        var bar = $('adbXwebdBar');
        var label = $('adbXwebdProgressLabel');
        progress.style.display = 'inline-flex';
        bar.style.width = '5%';
        label.textContent = isInit ? '部署中...' : '初始化设备...';
        $('btnAdbDeployXwebd').disabled = true;
        bar.style.width = '15%';
        if (isInit) label.textContent = '部署中...';

        showWait(isInit ? '正在部署面板内核' : '正在初始化并部署内核', 15);
        var r;
        try {
            r = await api('/api/deploy/xwebd', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ serial: S.adb.serial }),
            });
        } finally { hideWait(); }

        bar.style.width = '100%';
        $('btnAdbDeployXwebd').disabled = false;
        if (r.ok) {
            label.textContent = '完成';
            toast('面板内核部署成功', 'success');
            if (r.ip) $('deviceHost').value = r.ip;
            setTimeout(function() { progress.style.display = 'none'; adbRefreshStatus(); }, 1500);
        } else {
            label.textContent = '失败';
            toast('面板内核部署失败' + (r.error ? '：' + r.error : ''), 'error');
        }
    } finally {
        S.adb.deploying = false;
    }
}

async function adbStartXwebd() {
    showWait('正在启动面板内核', 15);
    var r;
    try {
        r = await api('/api/xwebd/restart', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serial: S.adb.serial }),
        });
    } finally { hideWait(); }
    if (r.ok) { toast('面板内核已启动', 'success'); adbRefreshStatus(); }
    else toast('启动失败', 'error');
}

async function adbRestartXwebd() {
    if (!await showConfirm('确定重启面板内核？')) return;
    showWait('正在重启面板内核', 15);
    var r;
    try {
        r = await api('/api/xwebd/restart', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serial: S.adb.serial }),
        });
    } finally { hideWait(); }
    if (r.ok) toast('面板内核已重启', 'success');
    else toast('重启失败', 'error');
    adbRefreshStatus();
}

async function adbRemoveXwebd() {
    if (!await showConfirm('确定卸载面板内核？', {danger: true})) return;
    showWait('正在卸载面板内核', 15);
    var r;
    try {
        r = await api('/api/xwebd/remove', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serial: S.adb.serial }),
        });
    } finally { hideWait(); }
    if (r.ok) { toast('面板内核已卸载', 'success'); adbRefreshStatus(); }
    else toast('卸载失败', 'error');
}

async function adbDeploySair(mode) {
    if (!await showConfirm('确定部署语音助手？\n\n部署过程中设备将重启一次')) return;
    var progress = $('adbSairProgress');
    var bar = $('adbSairBar');
    var label = $('adbSairProgressLabel');
    progress.style.display = 'inline-flex';
    bar.style.width = '10%';
    label.textContent = '部署中...';
    $('btnAdbDeploySairCold').disabled = true;
    showWait('正在部署语音助手', 15);

    var r;
    try {
        r = await api('/api/adb/deploy-sair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serial: S.adb.serial, mode: 'cold' }),
        });
    } finally { hideWait(); }

    bar.style.width = '100%';
    $('btnAdbDeploySairCold').disabled = false;

    if (r.ok) {
        label.textContent = '完成';
        if (r.rebooting) {
            toast('语音助手部署成功，设备重启中...', 'success');
            setTimeout(function() { progress.style.display = 'none'; adbWaitForReconnect(); }, 1500);
        } else {
            toast('语音助手部署成功', 'success');
            setTimeout(function() { progress.style.display = 'none'; adbRefreshStatus(); }, 1500);
        }
    } else {
        label.textContent = '失败';
        toast('语音助手部署失败: ' + (r.error || ''), 'error');
    }
}

async function adbRemoveSair() {
    if (!await showConfirm('确定卸载语音助手？', {danger: true})) return;
    showWait('正在卸载语音助手', 15);
    var r;
    try {
        r = await api('/api/adb/uninstall-sair', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serial: S.adb.serial }),
        });
    } finally { hideWait(); }
    if (r.ok) { toast('语音助手已卸载', 'success'); adbRefreshStatus(); }
    else toast('卸载失败: ' + (r.error || ''), 'error');
}

async function adbPoweroff() {
    if (!await showConfirm('确定关机？设备将完全断电', {danger: true})) return;
    toast('正在关机...', 'info');
    await api('/api/adb/poweroff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serial: S.adb.serial }),
    });
    adbDisconnect();
}

async function adbFactoryReset() {
    if (!await showConfirm('确定恢复出厂设置？\n\n⚠️ 仅清除小智·智伴项目相关文件（/var/upgrade目录下的自定义程序、脚本和日志），并非对设备本身恢复出厂设置。清除后设备将恢复为原生状态。', {danger: true})) return;
    showWait('正在恢复出厂设置', 15);
    var r;
    try {
        r = await api('/api/adb/factory-reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ serial: S.adb.serial }),
        });
    } finally { hideWait(); }
    if (r.ok) {
        stopPolling();
        S.wl.connected = false;
        S.wl.xwebd = false;
        S.wl.sair = false;
        updateConnUI(false);
        updateConnStatus('xwebdConnStatus', false);
        updateConnStatus('assistantConnStatus', false);
        $('btnConnect').textContent = '连接';
        $('btnConnect').className = 'btn btn-primary';
        $('btnConnect').disabled = false;
        resetWirelessUI();
        toast('恢复出厂设置完成，设备将重启', 'success');
        showWiredOverlays();
        waitForReconnect(_adbReconnectOpts());
    } else {
        toast('恢复出厂设置失败: ' + (r.error || '未知错误'), 'error');
    }
}

async function adbRefreshLogs() {
    await adbRefreshLogType('xwebd');
    await adbRefreshLogType('sair');
}

async function adbRefreshLogType(type) {
    if (!S.adb.serial) return;
    var r = await api('/api/adb/logs?serial=' + encodeURIComponent(S.adb.serial) + '&type=' + type + '&lines=80');
    if (!r || r.error) return;
    var lines = (r.logs || {})[type] || [];
    var containerId = type === 'xwebd' ? 'adbLogXwebd' : 'adbLogSair';
    var container = $(containerId);
    if (!container) return;
    if (!lines.length) { container.innerHTML = '<div class="empty-state">暂无日志</div>'; return; }
    var html = '';
    for (var i = 0; i < lines.length; i++) {
        if (lines[i]) html += '<div class="log-line">' + renderLogLine(lines[i]) + '</div>';
    }
    container.innerHTML = html;
    requestAnimationFrame(function() { container.scrollTop = container.scrollHeight; });
}

// ==================== Wireless Mode ====================

async function connectDevice() {
    var btn = $('btnConnect');
    if (S.wl.connected) {
        stopPolling();
        clearConnState();
        S.wl.connected = false;
        S.wl.xwebd = false;
        S.wl.sair = false;
        updateConnUI(false);
        updateConnStatus('xwebdConnStatus', false);
        updateConnStatus('assistantConnStatus', false);
        $('btnConnect').textContent = '连接';
        $('btnConnect').className = 'btn btn-primary';
        $('btnConnect').disabled = false;
        syncConnectTabBtn();
        resetWirelessUI();
        toast('已断开连接', 'info');
        return;
    }
    var host = $('deviceHost').value.trim();
    if (!host) { toast('请输入设备IP地址', 'error'); return; }
    S.wl.host = host;
    btn.disabled = true;
    btn.textContent = '连接中...';
    flashEl(btn);
    syncConnectTabBtn();
    showWirelessOverlays();

    if (S.adb.serial) {
        if (S.timers.adbInfo) { clearInterval(S.timers.adbInfo); S.timers.adbInfo = null; }
        S.adb.serial = null;
        S.adb.connected = false;
        resetWiredUI();
    }

    var r;
    try {
        r = await api('/api/connect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ host: host }),
        });
    } catch (e) {
        r = { ok: false, error: '连接请求异常: ' + (e && e.message || e) };
    }

    try {
    if (r.ok && r.xwebd_connected) {
        S.wl.connected = true;
        S.wl.xwebd = true;
        saveHostHistory(host);
        saveConnState({ mode: 'wireless', host: host });
        updateConnUI(true);
        btn.textContent = '断开';
        btn.className = 'btn btn-danger';
        btn.disabled = false;
        syncConnectTabBtn();
        toast('连接设备成功', 'success');
        startPolling();
        refreshAll();
        refreshTabData();
        updateConnStatus('xwebdConnStatus', true);

        var ar = await api('/api/assistant/status');
        var ad = ar.data || ar;
        if (!ar.error && ad.running) {
            S.wl.sair = true;
            updateConnStatus('assistantConnStatus', true);
            toast('语音助手已连接', 'success');
        } else {
            S.wl.sair = false;
            updateConnStatus('assistantConnStatus', false);
            toast('语音助手未运行', 'info');
        }
        updateSairLocks();
    } else {
        S.wl.xwebd = false;
        S.wl.sair = false;
        updateConnStatus('xwebdConnStatus', false);
        updateConnStatus('assistantConnStatus', false);
        updateSairLocks();
        toast(r.error ? '连接失败：' + r.error : '连接失败', 'error');
    }

    } catch (e) {
        toast('连接过程异常: ' + (e && e.message || e), 'error');
    } finally {
    hideWirelessOverlays();
    if (!S.wl.connected) { btn.disabled = false; btn.textContent = '连接'; btn.className = 'btn btn-primary'; }
    syncConnectTabBtn();
    }
}

function resetWirelessUI() {
    resetConnDevCard();
    $('devModel').textContent = '--';
    $('devKernel').textContent = '--';
    $('devCpu').textContent = '--';
    $('devCpuUsage').textContent = '--';
    $('devWifi').textContent = '--';
    $('devUptime').textContent = '--';
    $('devMem').textContent = '--';
    $('devDisk').textContent = '--';
    $('assistantInstalled').textContent = '--';
    $('assistantVersion').textContent = '--';
    $('assistantPid').textContent = '--';
    $('assistantActivation').textContent = '--';
    $('assistantState').textContent = '空闲';
    $('assistantState').className = 'status-pill state-idle';
    $('xwebdStatus').textContent = '--';
    $('xwebdVersion').textContent = '--';
    $('cfgMcpEndpoint').value = '';
    $('cfgSairLogLevel').value = '';
    $('cfgListeningMode').value = 'autostop';
    $('cfgAecMode').value = 'local';
    updateAecVisibility();
    $('cfgCustomWsUrl').value = '';
    $('cfgBootPushDisable').checked = false;
    $('cfgLimitEnable').checked = false;
    $('cfgLimitMinutes').value = '';
    $('cfgLimitDelayTool').checked = false;
    $('cfgLimitSched').checked = false;
    document.querySelectorAll('#schedDays input[type=checkbox]').forEach(function(cb) { cb.checked = false; });
    $('limitStat').textContent = '今日已用 -- 分钟（未启用）';
    $('cfgScreenOffSec').value = '';
    $('cfgDnsCacheTtl').value = '';
    var bls = $('blSlider'); /* 背光滑条已迁 lights 插件条目, 元素可能不存在 */
    if (bls) { bls.value = 400; }
    var blv = $('blValue');
    if (blv) blv.textContent = '--';
    var blp = $('blPersist');
    if (blp) blp.checked = false;
    $('volSlider').value = 20;
    $('volValue').textContent = '--';
    var usbReset = $('devUsbMode'); /* USB 模式已迁插件卡, 元素可能不存在 */
    if (usbReset) usbReset.textContent = '--';
    S.usbMode = '';
    $('cfgListenTimeout').value = '';
    $('cfgSessionTimeout').value = '';
    $('cfgWakeupCooldown').value = '';
    $('cfgWsPingInterval').value = '';
    $('cfgLogLevel').value = '';
    $('cfgUploadMax').value = '10';
    $('diagContainer').innerHTML = '<div class="empty-state">点击「运行自检」检测设备是否满足语音助手运行环境</div>';
    $('fileContainer').innerHTML = '<div class="empty-state">等待连接设备...</div>';
    $('logXwebd').innerHTML = '<div class="empty-state">等待连接设备...</div>';
    $('logAssistant').innerHTML = '<div class="empty-state">等待连接设备...</div>';
    $('logPanel').innerHTML = '<div class="empty-state">暂无日志</div>';
    $('xwebdSvcList').innerHTML = '<div class="empty-state">等待连接设备...</div>';
    $('cfgPrecache').checked = false;
    S.svcData = null;
    S.lightsCtrl = null;
    S.batteryDetail = null;
    S.batteryCap = null;
    $('processContainer').innerHTML = '<div class="empty-state">等待连接设备...</div>';
    $('processSummary').textContent = '';
    _procCache = [];
    _procFilterAction = '';
    $('btnXwebdRestart').style.display = '';
    $('btnXwebdRemove').style.display = '';
    $('btnXwebdUpdate').style.display = '';
    $('btnDeploy').disabled = false;
    $('btnUpdate').disabled = false;
    var btnActivate = $('btn-activate');
    if (btnActivate) btnActivate.disabled = true;
    var upgradeProgress = $('upgradeProgress');
    if (upgradeProgress) upgradeProgress.style.display = 'none';
    $('footerInfo').textContent = '--';
    S.wl.sairInstalled = false;
    S.wl.sairNativeRunning = false;
    S.mcpEditingIdx = -1;
    renderMcpTools();
    updateSairLocks();
    S.radio.current = null;
    if ($('radioConnStatus')) updateConnStatus('radioConnStatus', false);
    renderRadio();
}

function resetWiredUI() {
    S.radio.current = null;
    if ($('radioConnStatus')) updateConnStatus('radioConnStatus', false);
    renderRadio();
    ['adbDeviceList', 'adbDeviceListConnect'].forEach(function(id) {
        var el = $(id); if (el) el.innerHTML = '<div class="empty-state">点击「扫描设备」检测通过USB连接的设备</div>';
    });
    ['adbDeviceInfo', 'adbDeviceInfoConnect'].forEach(function(id) {
        var el = $(id); if (el) el.style.display = 'none';
    });
    $('adbDeviceInfo').style.display = 'none';
    $('adbModel').textContent = '--';
    $('adbKernel').textContent = '--';
    $('adbCpu').textContent = '--';
    $('adbIp').textContent = '--';
    $('adbWifi').textContent = '--';
    $('adbUptime').textContent = '--';
    $('adbMem').textContent = '--';
    $('adbDisk').textContent = '--';
    $('adbXwebdStatus').textContent = '未检测';
    $('adbXwebdStatus').className = 'svc-status svc-unknown';
    $('adbSairStatus').textContent = '未检测';
    $('adbSairStatus').className = 'svc-status svc-unknown';
    $('btnAdbDeployXwebd').style.display = '';
    $('btnAdbStartXwebd').style.display = 'none';
    $('btnAdbRestartXwebd').style.display = 'none';
    $('btnAdbRemoveXwebd').style.display = 'none';
    $('wiredDiagContainer').innerHTML = '<div class="empty-state">部署前点击「运行自检」检测设备是否满足 xwebd 运行环境</div>';
    $('logPanelWired').innerHTML = '<div class="empty-state">暂无日志</div>';
}

function updateConnUI(online) {
    var cls = online ? 'status-pill online' : 'status-pill offline';
    var html = online ? '<span class="status-dot online"></span>在线' : '<span class="status-dot offline"></span>离线';
    ['connStatus', 'connStatusConnect', 'connDevState'].forEach(function(id) {
        var pill = $(id); if (!pill) return;
        pill.className = cls;
        pill.innerHTML = html;
    });
}

/* 连接页右侧只读设备状态卡: 复用拖拽数据同步填充, 不碰控制面板原卡 */
var CONN_DEV_FIELDS = [
    'connDevModel', 'connDevKernel', 'connDevCpu', 'connDevCpuUsage',
    'connDevMem', 'connDevDisk', 'connDevDiskFree', 'connDevUptime',
    'connDevBattery', 'connDevWifi', 'connDevIp', 'connDevAssistantState',
    'connDevAssistantInstalled', 'connDevAssistantRunning', 'connDevAssistantVersion',
    'connDevActivation', 'connDevBacklight', 'connDevWsUrl'
];

/* WS地址只显示 /api/status 返回的完整地址(2026-12-13 用户确认):
 * 设备 ws_url 与 custom_ws_url 值相同, token 属独立字段, 不在连接页显示 */
function syncConnDevCard(d) {
    if (!$('connDevModel')) return;
    var set = function(id, v) { var el = $(id); if (el) el.textContent = (v === undefined || v === null || v === '') ? '--' : v; };
    var bool = function(v) { return (v === undefined || v === null) ? '--' : (v ? '是' : '否'); };
    set('connDevModel', d.model);
    set('connDevKernel', d.kernel);
    set('connDevCpu', d.cpu);
    set('connDevCpuUsage', (d.cpu_usage === undefined || d.cpu_usage < 0) ? '--' : d.cpu_usage + '%');
    set('connDevMem', d.mem_total_kb ? formatMem(d.mem_free_kb, d.mem_total_kb, d.mem_cached_kb) : '--');
    set('connDevDisk', d.disk_total_kb ? formatDisk(d.disk_used_kb, d.disk_total_kb) : '--');
    set('connDevDiskFree', d.disk_free_kb ? Math.round(d.disk_free_kb / 1024) + ' MB' : '--');
    set('connDevUptime', (d.uptime_s === undefined || d.uptime_s === null) ? '--' : formatUptime(d.uptime_s));
    set('connDevBattery', (d.battery_cap === undefined || d.battery_cap === null || d.battery_cap < 0) ? '--' : d.battery_cap + '%');
    var wifiOk = d.wifi_connected;
    if (!wifiOk && d.wifi_ip) wifiOk = true;
    set('connDevWifi', (d.wifi_connected === undefined || d.wifi_connected === null) ? '--' : (wifiOk ? '已连接' : '未连接'));
    set('connDevIp', d.wifi_ip);
    set('connDevAssistantState', STATE_MAP[d.state] || d.state);
    set('connDevAssistantInstalled', bool(d.assistant_installed));
    set('connDevAssistantRunning', bool(d.assistant_running));
    set('connDevAssistantVersion', d.assistant_version);
    set('connDevActivation', d.activation_code);
    set('connDevBacklight', (d.key_backlight === undefined || d.key_backlight === null) ? '--' : (d.key_backlight ? '开' : '关'));
    set('connDevWsUrl', d.ws_url);
}

function resetConnDevCard() {
    CONN_DEV_FIELDS.forEach(function(id) {
        var el = $(id); if (el) el.textContent = '--';
    });
}

/* 连接页(第一页签)按钮跟随控制面板的连接按钮状态, 避免两处文案不一致 */
function syncConnectTabBtn() {
    var src = $('btnConnect'), dst = $('btnConnectTab');
    if (!src || !dst) return;
    dst.textContent = src.textContent;
    dst.className = src.className;
    dst.disabled = src.disabled;
}

function updateConnStatus(id, state) {
    var el = document.getElementById(id);
    var dot = el.querySelector('.conn-dot');
    if (state === true || state === 'connected') {
        dot.className = 'conn-dot connected';
        el.lastChild.textContent = '已连接';
    } else if (state === 'not_installed') {
        dot.className = 'conn-dot not-installed';
        el.lastChild.textContent = '未安装';
    } else {
        dot.className = 'conn-dot disconnected';
        el.lastChild.textContent = '未连接';
    }
}

function updateSairLocks() {
    document.querySelectorAll('.sair-required').forEach(function(el) {
        el.classList.toggle('sair-locked', !S.wl.sair);
    });
}

function startPolling() {
    stopPolling();
    S.timers.status = setInterval(refreshStatus, 5000);
    /* 日志流只在「控制面板」页签可见时才开: 日志卡都在该页签, 不可见时拉回来也没人看 */
    if (logsActive()) {
        connectDeviceSSE('xwebd');
        connectDeviceSSE('assistant');
    }
}

/* 日志面板是否在前台可见。日志卡只存在于 classic 页签, 其他页签下所有日志流与日志轮询都应停掉
   (设备端 handle_get_logs 每次要 malloc 32KB×4, 57MB 内存的机器上这属于纯浪费)。2026-12-13 */
function logsActive() {
    return S.tab === 'classic';
}

/* 随页签切换同步日志流: 进 classic 才连, 离开立刻断. 页面在后台时(visibilitychange 已停)不重连。 */
function syncLogStreams() {
    if (!S.wl.connected) {
        disconnectDeviceSSE('xwebd');
        disconnectDeviceSSE('assistant');
        return;
    }
    if (!logsActive() || document.hidden) {
        disconnectDeviceSSE('xwebd');
        disconnectDeviceSSE('assistant');
        return;
    }
    connectDeviceSSE('xwebd');
    connectDeviceSSE('assistant');
    /* 刚切进来时补一次快照, 否则要等 SSE 下一个周期(15s)才有内容 */
    refreshLogPanel('xwebd', false);
    refreshLogPanel('assistant', false);
    refreshLogPanel('panel', false);
}

function stopPolling() {
    if (S.timers.status) { clearInterval(S.timers.status); S.timers.status = null; }
    disconnectDeviceSSE('xwebd');
    disconnectDeviceSSE('assistant');
}

/* 页面切到后台(或标签页被切走)就停轮询+断 SSE, 回到前台再恢复。
   2026-12-13: 实测同时开着 3 个面板页面, 每个都在每 5 秒打 6~7 个请求,
   设备端(57MB 内存/剩 1.6MB)要为每个请求 fork 子进程, 这是白白浪费。 */
document.addEventListener('visibilitychange', function() {
    if (!S.wl.connected) return;
    if (document.hidden) {
        stopPolling();
        stopPanelLogPoll();
    } else {
        startPolling();
        startPanelLogPoll();
        refreshStatus();
        if (logsActive()) {
            refreshLogPanel('xwebd', false);
            refreshLogPanel('assistant', false);
        }
    }
});

function refreshAll() {
    refreshStatus();
    refreshAssistantStatus();
    refreshXwebdStatus();
    refreshXwebdServices();
    refreshPlugins();
    refreshProcesses();
    refreshFiles();
    refreshBacklight();
    refreshUsbMode();
    refreshBatteryDetail();
    refreshLogPanel('panel', false);
    refreshLogPanel('xwebd', false);
    refreshLogPanel('assistant', false);
    refreshConfig();
}

// ==================== 音量 / USB 模式 / 电池详情（sair 原生 sound + battery 插件） ====================

function volOnInput() {
    var s = $('volSlider');
    $('volValue').textContent = s.value;
    var pct = (s.value - s.min) / (s.max - s.min) * 100;
    s.style.setProperty('--fill', pct + '%');
}

async function volSave() {
    if (!S.wl.connected) return;
    var v = parseInt($('volSlider').value, 10);
    var r = await api('/api/assistant/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ volume: v }),
    });
    if (r.ok || !r.error) toast('音量已设置为 ' + v + '/40', 'success');
    else toast('音量设置失败: ' + (r.error || ''), 'error');
}

/* 面板 −/+ 按钮：步进 4（原生音量 11 档 0,4,...,40），立即保存 */
async function volStep(delta) {
    if (!S.wl.connected) return;
    var s = $('volSlider');
    var cur = parseInt(s.value, 10);
    if (isNaN(cur)) cur = 20;
    var v = Math.max(0, Math.min(40, Math.round((cur + delta) / 4) * 4));
    if (v === cur) return;
    s.value = v;
    volOnInput();
    var r = await api('/api/assistant/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ volume: v }),
    });
    if (!(r.ok || !r.error)) toast('音量设置失败: ' + (r.error || ''), 'error');
}

/* 低频同步音量滑条(语音 volume_up/down 或设备物理按键改过) */
async function refreshVolumeOnly() {
    if (!S.wl.connected) return;
    var r = await api('/api/assistant/config');
    if (r.error || r.volume === undefined || r.volume < 0) return;
    if (parseInt($('volSlider').value, 10) !== r.volume) {
        $('volSlider').value = r.volume;
        volOnInput();
    }
}

var USB_MODE_MAP = {
    adb: 'ADB 调试',
    mass_adb: '存储+ADB',
    charge: '仅充电',
    disabled: '已关闭'
};

var S_USB_MODE = { mode: '' }; /* refreshUsbMode 缓存, 插件卡显示用 */

async function refreshUsbMode() {
    if (!S.wl.connected) return;
    var r = await api('/api/usb/mode');
    if (r.error) return;
    var d = r.data || r;
    if (d.mode) {
        S.usbMode = d.mode;
        var usbEl = $('devUsbMode');
        if (usbEl) usbEl.textContent = USB_MODE_MAP[d.mode] || d.mode;
    }
}

async function refreshBatteryDetail() {
    if (!S.wl.connected) return;
    /* battery 插件在线才可读; 未装/离线无详情 */
    var r = await api('/api/plugin/battery/status');
    if (r.error) {
        S.batteryDetail = null;
        return;
    }
    var d = r.data || r;
    S.batteryDetail = d;
    /* 详情数据渲染进插件管理卡 battery 条目; 设备状态卡不再显示电量
     * (2026-08-31 用户指正: 电量属电池守护插件数据, 整合进插件条目) */
    refreshPlugins();
}

// ==================== 屏幕背光（lights 插件 / 内置回落; 控件在插件卡） ====================

async function refreshBacklight() {
    if (!S.wl.connected) return;
    var r = await api('/api/backlight');
    if (r.error) return;
    var d = r.data || r;
    /* 控件已迁 lights 插件条目(由 refreshPlugins 渲染), 此处只更新状态缓存 */
    S.lightsCtrl = { brightness: d.brightness, persist: !!d.enable };
    refreshPlugins();
}

function blOnInput() {
    var s = $('blSlider');
    var v = $('blValue');
    if (!s || !v) return; /* 控件随 lights 插件条目渲染, 断连/未装时不存在 */
    v.textContent = s.value;
    var pct = (s.value - s.min) / (s.max - s.min) * 100;
    s.style.setProperty('--fill', pct + '%');
}

async function blSave() {
    if (!S.wl.connected) return;
    var s = $('blSlider');
    if (!s) return;
    var v = parseInt(s.value, 10);
    var r = await api('/api/backlight', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brightness: v }),
    });
    if (r.ok || !r.error) {
        toast('背光已设置为 ' + v, 'success');
        /* 修复(2026-08-31): 不更新缓存会被 5s 轮询的 refreshPlugins 用旧值
         * 重渲染滑条, 表现为"拉到10马上跳回500"。取设备返回值(经clamp) */
        var d = r.data || r;
        S.lightsCtrl = S.lightsCtrl || {};
        S.lightsCtrl.brightness = d.brightness || v;
        var bs = $('blSlider'), bv = $('blValue');
        if (bs) bs.value = S.lightsCtrl.brightness;
        if (bv) bv.textContent = S.lightsCtrl.brightness;
        if (bs) blOnInput();
    } else {
        toast('背光设置失败: ' + (r.error || ''), 'error');
    }
}

async function blSavePersist() {
    if (!S.wl.connected) return;
    var p = $('blPersist');
    if (!p) return;
    var en = p.checked ? 1 : 0;
    var r = await api('/api/backlight', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enable: en }),
    });
    if (r.ok || !r.error) {
        toast(en ? '已开启持久生效（亮度设置重启后保留）' : '已关闭持久生效', 'success');
        var d = r.data || r;
        if (d.brightness) {
            var bs = $('blSlider'), bv = $('blValue');
            if (bs) bs.value = d.brightness;
            if (bv) bv.textContent = d.brightness;
            if (bs) blOnInput();
        }
    } else {
        toast('设置失败: ' + (r.error || ''), 'error');
        var bp = $('blPersist');
        if (bp) bp.checked = !en;
    }
}

/* 设备状态卡片右上角「刷新」：手动拉一次 /api/status，按钮短暂反馈 */
async function manualRefreshStatus(btn) {
    if (!S.wl.connected) { toast('未连接设备', 'error'); return; }
    var old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '刷新中…'; }
    try {
        await refreshStatus();
        toast('设备状态已刷新', 'success');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = old; }
    }
}

async function refreshStatus() {
    if (!S.wl.connected) return;
    try {
        var r = await api('/api/status');
        if (r.error) {
            $('footerInfo').textContent = '状态获取失败';
            return;
        }
        var d = r.data || r;
        $('devModel').textContent = d.model || '--';
        $('devKernel').textContent = d.kernel || '--';
        $('devCpu').textContent = d.cpu || '--';
        $('devCpuUsage').textContent = (d.cpu_usage >= 0) ? d.cpu_usage + '%' : '--';
        var wifiOk = d.wifi_connected;
        if (S.wl.connected && !wifiOk && d.wifi_ip) wifiOk = true;
        $('devWifi').textContent = wifiOk ? '已连接' : '未连接';
        S.batteryCap = d.battery_cap; /* 电量百分比缓存, 电池守护插件条目展示用 */
        $('devUptime').textContent = formatUptime(d.uptime_s);
        $('devMem').textContent = formatMem(d.mem_free_kb, d.mem_total_kb, d.mem_cached_kb);
        $('devDisk').textContent = formatDisk(d.disk_used_kb, d.disk_total_kb);
        syncConnDevCard(d); /* 连接页右侧状态卡同步 */
        if (typeof d.media_playing === 'boolean') syncRadioFromDevice(d.media_playing);
        S._tick = (S._tick || 0) + 1;
        /* 2026-12-13: 电量/插件详情降到 30s。原来每次 5s 刷新都会连带 refreshPlugins(),
           设备端每个请求 fork 一个子进程 + 读 /proc, 在只剩 1~2MB 空闲内存时太贵。 */
        if (S._tick % 6 === 1) refreshBatteryDetail();
        if (S._tick % 2 === 0) refreshVolumeOnly(); /* 10s 拉一次音量(物理键/语音调音量后同步) */
        if (S._tick % 6 === 3) refreshBacklight();  /* 30s 错峰拉一次背光(外部修改后同步) */
        /* 内存探针: 只在设备管理页签可见时拉, 60s 一次(探针本身就是 60s 才写一行) */
        if (S.tab === 'device' && S._tick % 12 === 5) refreshMemProbe();
        if (d.state) {
            var stateEl = $('assistantState');
            if (stateEl) {
                stateEl.textContent = STATE_MAP[d.state] || d.state;
                stateEl.className = 'status-pill state-' + d.state.toLowerCase();
            }
        }
        $('footerInfo').textContent = (d.model || '?') + ' · ' + (d.wifi_ip || S.wl.host || '?');
    } catch(e) {
        $('footerInfo').textContent = '状态获取异常';
    }
}

async function refreshAssistantStatus() {
    if (!S.wl.connected) return;
    var r = await api('/api/assistant/status');
    if (r.error) return;
    var d = r.data || r;
    var label = '未安装';
    if (d.installed && d.running) label = '运行中';
    else if (d.native_running) label = '原生运行中';
    else if (d.installed) label = '已安装 (未运行)';
    $('assistantInstalled').textContent = label;
    $('assistantVersion').textContent = d.version || '--';
    $('assistantPid').textContent = d.pid || '--';
    $('btnDeploy').disabled = d.installed && d.running;
    $('btnUpdate').disabled = !d.installed;
    var btnActivate = $('btn-activate');
    if (btnActivate) btnActivate.disabled = !d.running;
    if (d.activated || d.activation_code) {
        renderActivationCode(d.activation_code || '', d.activated);
    } else {
        var actEl = $('assistantActivation');
        actEl.textContent = '未激活';
        actEl.style.color = 'var(--text-muted)';
    }
    if (d.log_level) $('cfgSairLogLevel').value = d.log_level;
    if (d.listen_timeout) $('cfgListenTimeout').value = Math.round(d.listen_timeout / 1000);
    if (d.session_timeout) $('cfgSessionTimeout').value = Math.round(d.session_timeout / 1000);
    if (d.wakeup_cooldown) $('cfgWakeupCooldown').value = Math.round(d.wakeup_cooldown / 1000);
    if (d.ws_ping_interval) $('cfgWsPingInterval').value = Math.round(d.ws_ping_interval / 1000);
    var wasConnected = S.wl.sair;
    S.wl.sair = d.running;
    S.wl.sairInstalled = d.installed;
    S.wl.sairNativeRunning = d.native_running || false;
    if (d.running) updateConnStatus('assistantConnStatus', true);
    else if (d.installed) updateConnStatus('assistantConnStatus', false);
    else if (d.native_running) updateConnStatus('assistantConnStatus', false);
    else updateConnStatus('assistantConnStatus', 'not_installed');
    if ($('radioConnStatus')) {
        updateConnStatus('radioConnStatus', d.running ? true : (d.installed || d.native_running ? false : 'not_installed'));
    }
    renderRadio();
    if (wasConnected !== S.wl.sair) {
        updateSairLocks();
        if (S.wl.sair) refreshConfig();
    }
    var notInstalledEl = $('assistantNotInstalledOverlay');
    if (notInstalledEl) {
        var showOverlay = !d.installed || d.native_running;
        notInstalledEl.style.display = showOverlay ? 'flex' : 'none';
        var textEl = $('notInstalledText');
        if (textEl) {
            if (d.native_running) textEl.textContent = '原生语音助手运行中';
            else textEl.textContent = '未安装语音助手';
        }
    }
}

async function refreshXwebdStatus() {
    if (!S.wl.connected) return;
    try {
        var vr = await api('/api/xwebd/version');
        if (!vr.error && vr.version) {
            S.xwebdVersion = vr.version;
            $('xwebdVersion').textContent = 'v' + vr.version;
        }
    } catch(e) {}
    try {
        var sr = await api('/api/services');
        if (!sr.error && sr.telnet) {
            $('xwebdStatus').textContent = '运行中';
            updateConnStatus('xwebdConnStatus', true);
        }
    } catch(e) {}
}

/* ==================== xwebd 服务与功能（原服务状态卡拆解并入各卡） ====================
 * 自启动/看门狗为必开安全机制(关掉=重启失联/崩溃循环无回退), 只显示状态不给开关;
 * telnet 渲染在面板内核管理卡(纯 xwebd 域, 无插件承接);
 * 呼吸灯/按键背光/usb_lun/背光滑条 渲染在插件管理卡对应插件条目(2026-08-31 用户指正:
 * 插件提供的功能应显示在插件管理栏对应插件项中, 不应散落其他位置);
 * 音频预缓存(sair 域)在语音助手管理卡。 */
async function refreshXwebdServices() {
    if (!S.wl.connected) return;
    var r = await api('/api/services');
    if (r.error) return;
    var d = r.data || r;
    S.svcData = d;

    var html = '';
    /* 必开项(自启动/看门狗)不展示: 用户指正属"废话"信息 */
    var togglable = [
        { name: 'Telnet 终端', service: 'telnet', on: d.telnet && d.telnet.running, hint: '调试用' }
    ];
    togglable.forEach(function(item) {
        html += '<div class="svc-item">';
        html += '<span class="svc-name">' + item.name + '</span>';
        html += '<label class="svc-toggle">';
        html += '<input type="checkbox"' + (item.on ? ' checked' : '') + ' onchange="toggleService(\'' + item.service + '\', this.checked)">';
        html += '<span class="svc-toggle-track"><span class="svc-toggle-thumb"></span></span>';
        html += '</label>';
        if (item.hint) html += '<span class="svc-hint">' + item.hint + '</span>';
        html += '</div>';
    });
    var container = $('xwebdSvcList');
    if (container) container.innerHTML = html;
}

async function toggleService(service, enable) {
    if (!S.wl.connected) return;
    var action = enable ? 'enable' : 'disable';
    var r = await api('/api/services/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: service, action: action }),
    });
    if (r.ok) {
        toast(service + ' 已' + (enable ? '开启' : '关闭'), 'success');
    } else {
        toast('操作失败: ' + (r.error || ''), 'error');
    }
    await new Promise(function(resolve) { setTimeout(resolve, 500); });
    await refreshXwebdServices();
    await refreshPlugins(); /* usb_lun 开关嵌在 usb 插件条目 */
    if (service === 'usb_lun') refreshUsbMode();
}

async function setCustomWsUrl(url) {
    if (!S.wl.connected) return;
    var r = await api('/api/services/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: 'custom_ws_url', action: 'enable', value: url }),
    });
    if (r.ok) {
        toast('自定义WS URL已保存', 'success');
        await new Promise(function(resolve) { setTimeout(resolve, 500); });
        await refreshConfig();
    } else {
        toast('设置失败: ' + (r.error || ''), 'error');
    }
}

// ==================== Plugins (B0 插件框架) ====================

async function refreshPlugins() {
    if (!S.wl.connected) return;
    var r = await api('/api/plugins');
    if (r.error) return;
    var d = r.data || r;
    var plugs = (d.plugins || []);
    /* usb_lun 开关状态: 优先用 refreshXwebdServices 缓存, 无则拉一次 */
    var svc = S.svcData;
    if (!svc) {
        var sr = await api('/api/services');
        if (!sr.error) svc = sr.data || sr;
        S.svcData = svc;
    }
    var usbLunOn = svc && svc.usb_lun && svc.usb_lun.enabled;
    var ledOn = svc && svc.led && svc.led.enabled;
    var keyBlOn = svc && svc.key_backlight && svc.key_backlight.enabled === true;
    var lc = S.lightsCtrl || {};
    var html = '';
    if (!plugs.length) {
        html = '<div class="empty-state">暂无插件，点击右上角「安装插件」</div>';
    } else {
        plugs.forEach(function(p) {
            var meta = PLUGIN_META[p.name] || {};
            var status = p.disabled ? '<span class="svc-status svc-off">已停用</span>'
                : (p.online ? '<span class="svc-status svc-on">运行中</span>'
                            : '<span class="svc-status svc-off">离线</span>');
            html += '<div class="plugin-item">';
            html += '<div class="plugin-head">';
            html += '<span class="plugin-name">' + escapeHtml(meta.cn || p.name) + '</span>';
            html += '<span class="plugin-id">' + escapeHtml(p.name) + '</span>';
            html += status;
            /* pid/内存放第一行(状态后, 2026-08-31 用户要求) */
            html += '<span class="svc-hint">pid ' + (p.pid || '--') + '</span>';
            if (p.mem_kb) html += '<span class="svc-hint">内存 ' + p.mem_kb + 'KB</span>';
            html += '</div>';
            html += '<div class="plugin-desc">' + escapeHtml(meta.desc || '未知插件，无描述') + '</div>';
            /* 灯控管理: 三灯控件内嵌插件条目(2026-08-31 自面板内核管理卡/设备状态卡迁入) */
            if (p.name === 'lights') {
                html += '<div class="plugin-lights">';
                html += '<div class="backlight-row">';
                html += '<span class="stat-label">屏幕背光</span>';
                html += '<input type="range" id="blSlider" class="bl-slider" min="10" max="900" step="1" value="' + (lc.brightness || 400) + '" oninput="blOnInput()" onchange="blSave()">';
                html += '<span id="blValue" class="bl-value">' + (lc.brightness || '--') + '</span>';
                html += '<label class="svc-toggle">';
                html += '<input type="checkbox" id="blPersist"' + (lc.persist ? ' checked' : '') + ' onchange="blSavePersist()">';
                html += '<span class="svc-toggle-track"><span class="svc-toggle-thumb"></span></span>';
                html += '</label>';
                html += '<span class="stat-label bl-persist-label">持久生效</span>' + tip('开启后亮度设置写入设备持久配置，重启后保留当前亮度；关闭则重启恢复默认亮度。');
                html += '</div>';
                html += '<div class="plugin-lights-toggles">';
                html += '<span class="svc-name">呼吸灯</span>' + tip('设备正面的呼吸灯。开关状态写入持久配置，重启保留。');
                html += '<label class="svc-toggle">';
                html += '<input type="checkbox"' + (ledOn ? ' checked' : '') + ' onchange="toggleService(\'led\', this.checked)">';
                html += '<span class="svc-toggle-track"><span class="svc-toggle-thumb"></span></span>';
                html += '</label>';
                html += '<span class="svc-name">按键背光</span>' + tip('机身按键的背光灯。开关状态写入持久配置，重启保留。');
                html += '<label class="svc-toggle">';
                html += '<input type="checkbox"' + (keyBlOn ? ' checked' : '') + ' onchange="toggleService(\'key_backlight\', this.checked)">';
                html += '<span class="svc-toggle-track"><span class="svc-toggle-thumb"></span></span>';
                html += '</label>';
                html += '</div>';
                html += '</div>';
            }
            /* 电池守护: 详情数据内嵌插件条目(2026-08-31 自设备状态卡迁入;
             * kv 紧凑行排版, 字号降级不再撑大) */
            if (p.name === 'battery' && S.batteryDetail && S.batteryDetail.voltage_uv > 0) {
                var bd = S.batteryDetail;
                var v = (bd.voltage_uv / 1000000).toFixed(2) + ' V';
                var i = (Math.abs(bd.current_ua || 0) / 1000).toFixed(0) + ' mA';
                var brows = [];
                if (S.batteryCap != null && S.batteryCap >= 0 && S.batteryCap <= 100)
                    brows.push(['电量', S.batteryCap + '%']);
                if (bd.charging) {
                    brows.push(['充电电压', v]);
                    brows.push(['充电电流', i]);
                    if (bd.est_charge_min > 0) brows.push(['预计充满', Math.floor(bd.est_charge_min / 60) + ' 时 ' + (bd.est_charge_min % 60) + ' 分']);
                } else {
                    brows.push(['电压', v]);
                    brows.push(['电流', i]);
                    if (bd.est_remain_min > 0) brows.push(['预计可用', Math.floor(bd.est_remain_min / 60) + ' 时 ' + (bd.est_remain_min % 60) + ' 分']);
                }
                if (bd.est_full_mah > 0) brows.push(['电池容量', bd.est_full_mah + ' mAh']);
                var bhtml = brows.map(function(x) {
                    return '<div class="batt-kv-row"><span class="batt-kv-label">' + x[0] + '</span><span class="batt-kv-value">' + x[1] + '</span></div>';
                }).join('');
                html += '<div class="battery-detail"><div class="batt-kv">' + bhtml + '</div></div>';
            }
            html += '<div class="plugin-foot">';
            if (p.restarts) html += '<span class="svc-hint">重启 ' + p.restarts + ' 次</span>';
            if (p.name === 'usb') {
                /* USB 模式显示+重选按钮随 usb 插件条目展示(2026-08-31 自设备状态卡迁入) */
                html += '<span class="svc-hint">当前 ' + escapeHtml(USB_MODE_MAP[S.usbMode] || S.usbMode || '--') + '</span>';
                html += '<button class="btn btn-ghost btn-sm" onclick="reselectUsbMode()">重选模式</button>';
                /* USB 存储卡开关随 usb 插件条目展示(服务状态卡已拆解) */
                html += '<label class="svc-toggle">';
                html += '<input type="checkbox"' + (usbLunOn ? ' checked' : '') + ' onchange="toggleService(\'usb_lun\', this.checked)">';
                html += '<span class="svc-toggle-track"><span class="svc-toggle-thumb"></span></span>';
                html += '</label>';
                html += '<span class="svc-hint">存储卡</span>' + tip('开启后，USB 选择数据传输模式时，电脑可以读写设备的存储卡。开关状态重启保留。');
            }
            if (!meta.must) {
                html += '<span class="plugin-btns">';
                html += '<button class="btn btn-ghost btn-sm" onclick="pluginRestart(\'' + p.name + '\')">重启</button>';
                html += '<button class="btn btn-danger btn-outline btn-sm" onclick="pluginRemove(\'' + p.name + '\')">卸载</button>';
                html += '</span>';
            } else {
                html += '<span class="svc-hint">核心组件</span>';
            }
            html += '</div>';
            html += '</div>';
        });
    }
    $('plugList').innerHTML = html;
    blOnInput(); /* 背光滑条重渲染后补 --fill 渐变 */
}

async function pluginRestart(name) {
    if (!S.wl.connected) return;
    var r = await api('/api/plugins/restart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name }),
    });
    if (r.ok || !r.error) { toast('插件 ' + name + ' 已重启', 'success'); }
    else toast('重启失败: ' + (r.error || ''), 'error');
    await new Promise(function(resolve) { setTimeout(resolve, 800); });
    await refreshPlugins();
}

async function pluginRemove(name) {
    if (!S.wl.connected) return;
    /* 修复(2026-08-31): 此前传 onOk 回调, 但 showConfirm 是 Promise 风格,
     * 回调被静默忽略——二次确认后无任何动作, 表现为"卸载无反应" */
    if (!await showConfirm('确定卸载插件 ' + name + '？', { danger: true })) return;
    var r = await api('/api/plugins/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name }),
    });
    if (r.ok || !r.error) { toast('插件 ' + name + ' 已卸载', 'success'); }
    else toast('卸载失败: ' + (r.error || ''), 'error');
    await refreshPlugins();
}

/* 安装插件(2026-08-31 重做): 不再弹 Windows 原生文件选择框——用户无从知道
 * 哪些是插件包。改为自动检索本项目已构建的插件包(device/xwebd/build/plugins)
 * + 源码目录自述文本(xwplug_<name>.txt), 弹窗列表勾选安装 */
async function showPluginInstall() {
    if (!S.wl.connected) { toast('请先连接设备', 'error'); return; }
    $('pluginInstallModal').style.display = 'flex';
    var listEl = $('pluginInstallList');
    listEl.innerHTML = '<div class="empty-state">检索本地插件包...</div>';
    var local = await api('/api/plugins/local');
    if (local.error) {
        listEl.innerHTML = '<div class="empty-state">' + escapeHtml(local.error) + '</div>';
        return;
    }
    var installed = {};
    var dev = await api('/api/plugins');
    if (!dev.error) {
        var dd = dev.data || dev;
        (dd.plugins || []).forEach(function(p) { installed[p.name] = true; });
    }
    var plugs = local.plugins || [];
    if (!plugs.length) {
        listEl.innerHTML = '<div class="empty-state">未找到插件包，请先运行 build_plugins.sh</div>';
        return;
    }
    var html = '';
    plugs.forEach(function(p) {
        var has = !!installed[p.name];
        html += '<label class="plugin-install-item' + (has ? ' installed' : '') + '">';
        html += '<input type="checkbox" value="' + escapeHtml(p.name) + '"' + (has ? ' disabled' : ' checked') + '>';
        html += '<div class="plugin-install-info">';
        html += '<div class="plugin-install-name">' + escapeHtml(p.cn)
              + ' <span class="plugin-install-id">' + escapeHtml(p.name) + '</span>'
              + (has ? ' <span class="svc-status svc-on">已安装</span>' : '')
              + '</div>';
        html += '<div class="plugin-install-desc">' + escapeHtml(p.desc) + (p.detail ? tip(p.detail) : '') + '</div>';
        html += '</div>';
        html += '<span class="plugin-install-size">' + p.size_kb + ' KB</span>';
        html += '</label>';
    });
    listEl.innerHTML = html;
}

function closePluginInstall() { $('pluginInstallModal').style.display = 'none'; }

async function doPluginInstallSelected() {
    var checked = document.querySelectorAll('#pluginInstallList input[type=checkbox]:checked');
    if (!checked.length) { toast('请先勾选要安装的插件', 'info'); return; }
    var btn = $('btnPluginInstallGo');
    btn.disabled = true;
    var fail = 0;
    for (var i = 0; i < checked.length; i++) {
        var name = checked[i].value;
        btn.textContent = '安装 ' + name + '（' + (i + 1) + '/' + checked.length + '）...';
        var r = await api('/api/plugins/install-local', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: name }),
        });
        if (r.ok) toast('插件 ' + name + ' 已安装', 'success');
        else { fail++; toast('安装 ' + name + ' 失败: ' + (r.error || ''), 'error'); }
    }
    btn.disabled = false;
    btn.textContent = '安装选中';
    if (!fail) closePluginInstall();
    await new Promise(function(resolve) { setTimeout(resolve, 800); });
    await refreshPlugins();
}

var _procFilterAction = '';
var _procCache = [];

function _procSortKey(p) {
    var stateOrder;
    if (!p.running && p.controllable) stateOrder = 0;
    else if (p.running && p.controllable) stateOrder = 1;
    else stateOrder = 2;
    var catOrder;
    if (p.category === '可选') catOrder = 0;
    else if (p.category === '核心') catOrder = 1;
    else catOrder = 2;
    return stateOrder * 10 + catOrder;
}

function renderProcesses() {
    var procs = _procCache.slice();
    procs.sort(function(a, b) { return _procSortKey(a) - _procSortKey(b); });

    var filtered = procs;
    if (_procFilterAction) {
        if (_procFilterAction === 'start') {
            filtered = filtered.filter(function(p) { return !p.running && p.controllable; });
        } else if (_procFilterAction === 'stop') {
            filtered = filtered.filter(function(p) { return p.running && p.controllable; });
        } else if (_procFilterAction === 'protected') {
            filtered = filtered.filter(function(p) { return !p.controllable; });
        }
    }

    var runningCount = 0;
    var totalRss = 0;
    procs.forEach(function(p) {
        if (p.running) { runningCount++; totalRss += p.rss || 0; }
    });
    var summaryEl = $('processSummary');
    if (summaryEl) summaryEl.textContent = '共 ' + procs.length + ' 个进程 · 运行中 ' + runningCount + ' · 总内存 ' + (totalRss / 1024).toFixed(1) + ' MB';

    var colgroup = '<colgroup>'
        + '<col style="width:15%">' 
        + '<col style="width:8%">'
        + '<col style="width:10%">'
        + '<col style="width:14%">'
        + '<col style="width:33%">'
        + '<col style="width:20%">'
        + '</colgroup>';

    var headHtml = '<table class="process-table process-table-head">' + colgroup + '<thead><tr>'
        + '<th>进程</th><th>PID</th><th>内存</th>'
        + '<th>类别</th>'
        + '<th>说明</th>'
        + '<th class="proc-filter-th"><span>操作</span><select class="proc-filter-select" onchange="_procFilterAction=this.value;renderProcesses()">'
        + '<option value="">全部</option><option value="start"' + (_procFilterAction === 'start' ? ' selected' : '') + '>待启动</option><option value="stop"' + (_procFilterAction === 'stop' ? ' selected' : '') + '>可停止</option><option value="protected"' + (_procFilterAction === 'protected' ? ' selected' : '') + '>受保护</option></select></th>'
        + '</tr></thead></table>';

    var bodyHtml = '<table class="process-table process-table-body">' + colgroup + '<tbody>';
    if (!filtered.length) {
        bodyHtml += '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:12px">无匹配进程</td></tr>';
    }
    filtered.forEach(function(p) {
        var rssStr = p.running ? (p.rss >= 1024 ? (p.rss / 1024).toFixed(1) + ' MB' : p.rss + ' KB') : '--';
        var catCls = 'process-cat-' + (p.category === '核心' ? 'core' : p.category === '系统' ? 'sys' : 'opt');
        var statusCls = p.running ? 'process-running' : 'process-stopped';
        bodyHtml += '<tr class="' + statusCls + '">';
        bodyHtml += '<td><span class="process-name">' + escapeHtml(p.name) + '</span></td>';
        bodyHtml += '<td>' + (p.running ? p.pid : '--') + '</td>';
        bodyHtml += '<td>' + rssStr + '</td>';
        bodyHtml += '<td><span class="process-cat ' + catCls + '">' + escapeHtml(p.category) + '</span></td>';
        bodyHtml += '<td class="process-desc">' + escapeHtml(p.desc) + '</td>';
        bodyHtml += '<td class="process-actions">';
        if (p.controllable) {
            if (p.running) {
                bodyHtml += '<button class="btn btn-danger btn-xs" onclick="processControl(\'' + escapeHtml(p.name) + '\',\'stop\')">停止</button>';
            } else {
                bodyHtml += '<button class="btn btn-accent btn-xs" onclick="processControl(\'' + escapeHtml(p.name) + '\',\'start\')">启动</button>';
            }
        } else {
            bodyHtml += '<span class="process-locked">受保护</span>';
        }
        bodyHtml += '</td></tr>';
    });
    bodyHtml += '</tbody></table>';

    $('processContainer').innerHTML = '<div class="process-table-wrap">'
        + '<div class="process-table-header">' + headHtml + '</div>'
        + '<div class="process-table-scroll">' + bodyHtml + '</div>'
        + '</div>';
}

async function refreshProcesses() {
    if (!S.wl.connected) return;
    var r = await api('/api/processes');
    if (r.error) {
        if (r.error.indexOf('not installed') >= 0) {
            $('processContainer').innerHTML = '<div class="empty-state">进程管理插件（procs）未安装<br>在「插件管理」中安装后可用</div>';
            return;
        }
        if (r._retried) {
            $('processContainer').innerHTML = '<div class="empty-state">获取进程列表失败</div>';
        } else {
            setTimeout(async function() {
                var r2 = await api('/api/processes');
                if (r2.error) {
                    $('processContainer').innerHTML = '<div class="empty-state">获取进程列表失败</div>';
                } else {
                    _procCache = r2.processes || [];
                    if (!_procCache.length) {
                        $('processContainer').innerHTML = '<div class="empty-state">暂无进程信息</div>';
                    } else {
                        renderProcesses();
                    }
                }
            }, 3000);
        }
        return;
    }
    _procCache = r.processes || [];
    if (!_procCache.length) {
        $('processContainer').innerHTML = '<div class="empty-state">暂无进程信息</div>';
        return;
    }
    renderProcesses();
}

async function processControl(name, action) {
    var actionLabel = action === 'stop' ? '停止' : '启动';
    if (action === 'stop') {
        if (!await showConfirm('确定停止进程 ' + name + '？\n\n停止后可能影响设备功能，可随时重新启动', {danger: true})) return;
    } else {
        toast('正在启动 ' + name + '...', 'info');
    }
    var r = await api('/api/processes/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, action: action }),
    });
    if (r.ok) {
        toast(name + ' 已' + actionLabel, 'success');
        await new Promise(function(resolve) { setTimeout(resolve, 800); });
        await refreshProcesses();
    } else {
        toast(actionLabel + ' ' + name + ' 失败: ' + (r.error || ''), 'error');
        await refreshProcesses();
    }
}

async function reselectUsbMode() {
    if (!S.wl.connected) return;
    if (!await showConfirm('确定重新选择USB模式？\n\n设备将重新显示USB模式选择页面')) return;
    toast('正在触发USB重选...', 'info');
    try {
        var ctl = new AbortController();
        var tid = setTimeout(function() { ctl.abort(); }, 3000);
        await fetch('/api/usb/mode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
            signal: ctl.signal,
        });
        clearTimeout(tid);
    } catch (e) {}
    toast('设备将重新显示USB模式选择页面', 'success');
}

function setSvcStatus(elId, ok, text) {
    var el = $(elId);
    if (!el) return;
    el.textContent = text;
    el.className = 'svc-status ' + (ok ? 'svc-on' : 'svc-off');
}

async function refreshConfig() {
    if (!S.wl.connected) return;
    var r = await api('/api/assistant/config');
    if (!r.error) {
        /* MCP 接入点实时显示当前生效配置: 自定义接入点优先, 未设时回落
         * 当前 WS 地址(与「当前 WS URL」行为一致), 不再显示空栏 */
        $('cfgMcpEndpoint').value = r.mcp_endpoint || r.ws_url || '';
        if (r.listening_mode) $('cfgListeningMode').value = r.listening_mode;
        if (r.aec_mode) $('cfgAecMode').value = r.aec_mode;
        if (r.log_level) $('cfgSairLogLevel').value = r.log_level;
        if (r.listen_timeout) $('cfgListenTimeout').value = Math.round(r.listen_timeout / 1000);
        if (r.session_timeout) $('cfgSessionTimeout').value = Math.round(r.session_timeout / 1000);
        if (r.wakeup_cooldown) $('cfgWakeupCooldown').value = Math.round(r.wakeup_cooldown / 1000);
        if (r.ws_ping_interval) $('cfgWsPingInterval').value = Math.round(r.ws_ping_interval / 1000);
        if (r.boot_push_disable !== undefined) $('cfgBootPushDisable').checked = false; /* 死锁缺陷禁用: 强制关, 见 bootPushModal */
        if (r.screen_off_idle_sec !== undefined) $('cfgScreenOffSec').value = r.screen_off_idle_sec;
        if (r.dns_cache_ttl_min !== undefined) $('cfgDnsCacheTtl').value = r.dns_cache_ttl_min;
        if (r.volume !== undefined && r.volume >= 0) {
            $('volSlider').value = r.volume;
            volOnInput();
        }
        updateAecVisibility();
        var ul = r.use_limit;
        if (ul) {
            $('cfgLimitEnable').checked = !!ul.enable;
            if (ul.minutes) $('cfgLimitMinutes').value = ul.minutes;
            $('cfgLimitDelayTool').checked = !!ul.delay_tool;
            var sc = ul.sched || {};
            $('cfgLimitSched').checked = !!sc.enable;
            renderSchedDays(sc.days || 0);
            renderSchedSpans(sc.spans || '');
            var spent = Math.floor((ul.spent_sec || 0) / 60);
            var statText;
            if (!ul.enable) {
                statText = '今日已用 ' + spent + ' 分钟（限制未启用）';
            } else {
                var remain = Math.max(0, Math.floor((ul.remain_sec || 0) / 60));
                statText = '今日已用 ' + spent + ' 分钟 / 上限 ' + (ul.minutes || 0) + ' 分钟，剩余 ' + remain + ' 分钟';
                if (ul.locked) statText += '（已达限锁定）';
                if (ul.delay_until) statText += '（延迟豁免至 ' + new Date(ul.delay_until * 1000).toLocaleTimeString() + '）';
            }
            $('limitStat').textContent = statText;
        }
    }
    var r2 = await api('/api/xwebd/config');
    if (!r2.error) {
        if (r2.log_level) $('cfgLogLevel').value = r2.log_level;
        $('cfgUploadMax').value = r2.upload_max_mb != null ? r2.upload_max_mb : 10;
    }
    var r3 = await api('/api/services');
    if (!r3.error) {
        var sd = r3.data || r3;
        S.svcData = sd;
        /* 合并栏: 显示实际生效地址(自定义优先, 其次官方), 清空保存即恢复官方 */
        $('cfgCustomWsUrl').value = sd.custom_ws_url || r.ws_url || '';
        if (sd.audio_precache) $('cfgPrecache').checked = !!sd.audio_precache.enabled;
    }
}

/* 音频预缓存开关(sair 域, 经 xwebd services/toggle) */
async function togglePrecache(enable) {
    if (!S.wl.connected) { $('cfgPrecache').checked = !enable; return; }
    var action = enable ? 'enable' : 'disable';
    var r = await api('/api/services/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service: 'audio_precache', action: action }),
    });
    if (r.ok || !r.error) {
        toast('音频预缓存已' + (enable ? '开启' : '关闭') + '（下次唤醒生效）', 'success');
    } else {
        toast('设置失败: ' + (r.error || ''), 'error');
        $('cfgPrecache').checked = !enable;
    }
}

/* 星期位图 <-> 勾选框（checkbox value 即位掩码 bit0=周日 .. bit6=周六） */
function renderSchedDays(days) {
    document.querySelectorAll('#schedDays input[type=checkbox]').forEach(function(cb) {
        cb.checked = (days & parseInt(cb.value, 10)) !== 0;
    });
}

function readSchedDays() {
    var days = 0;
    document.querySelectorAll('#schedDays input[type=checkbox]').forEach(function(cb) {
        if (cb.checked) days |= parseInt(cb.value, 10);
    });
    return days;
}

/* ---- 多时段行(2026-08-31): HH:mm 输入, 存取转 HHMM ----
 * spans csv: "1600-2000,2100-2200"; 行数 1..4, 可增删 */
function schedSpanRows() { return document.querySelectorAll('#schedSpans .sched-span-row'); }

function hhmmToDisplay(v) {
    /* "1600" -> "16:00"; 容错原样返回 */
    if (/^\d{4}$/.test(v)) return v.slice(0, 2) + ':' + v.slice(2);
    return v || '';
}
function displayToHhmm(v) {
    /* "16:00" -> "1600"; 非法返回 '' */
    v = (v || '').replace(/\s/g, '');
    var m = v.match(/^(\d{1,2}):(\d{2})$/);
    if (m) return ('0' + m[1]).slice(-2) + m[2];
    if (/^\d{4}$/.test(v)) return v;
    return '';
}

function renderSchedSpans(csv) {
    var box = $('schedSpans');
    if (!box) return;
    var spans = (csv || '').split(',').map(function(x) { return x.trim(); }).filter(Boolean);
    if (!spans.length) spans = [''];
    var html = '';
    spans.forEach(function(sp, i) {
        var parts = sp.split('-');
        var a = hhmmToDisplay(parts[0] || '');
        var b = hhmmToDisplay(parts[1] || '');
        html += '<div class="sched-span-row">'
            + '<span class="stat-label">时段</span>'
            + '<input type="time" class="input-text sched-span-in" value="' + a + '">'
            + '<span class="stat-label">至</span>'
            + '<input type="time" class="input-text sched-span-in" value="' + b + '">'
            + '<button type="button" class="btn btn-ghost btn-sm" onclick="removeSchedSpan(this)">删除</button>'
            + '</div>';
    });
    box.innerHTML = html;
}

function addSchedSpan() {
    if (schedSpanRows().length >= 4) { toast('最多 4 个时段', 'info'); return; }
    var box = $('schedSpans');
    var div = document.createElement('div');
    div.className = 'sched-span-row';
    div.innerHTML = '<span class="stat-label">时段</span>'
        + '<input type="time" class="input-text sched-span-in">'
        + '<span class="stat-label">至</span>'
        + '<input type="time" class="input-text sched-span-in">'
        + '<button type="button" class="btn btn-ghost btn-sm" onclick="removeSchedSpan(this)">删除</button>';
    box.appendChild(div);
}

function removeSchedSpan(btn) {
    var row = btn.closest('.sched-span-row');
    if (schedSpanRows().length <= 1) { /* 只剩一行时清空而非删除 */ 
        row.querySelectorAll('input').forEach(function(x) { x.value = ''; });
        return;
    }
    row.remove();
}

function readSchedSpans() {
    var out = [];
    schedSpanRows().forEach(function(row) {
        var ins = row.querySelectorAll('input.sched-span-in');
        var a = displayToHhmm(ins[0] ? ins[0].value : '');
        var b = displayToHhmm(ins[1] ? ins[1].value : '');
        if (a && b) out.push(a + '-' + b);
    });
    return out;
}

/* AEC 选项仅 Realtime 模式有意义（AutoStop 一问一答、播放与收音不并行） */
function updateAecVisibility() {
    var group = $('aecModeGroup');
    if (!group) return;
    var realtime = $('cfgListeningMode').value === 'realtime';
    group.style.display = realtime ? '' : 'none';
}

async function limitDelayNow(minutes) {
    if (!S.wl.connected) { toast('请先连接设备', 'error'); return; }
    var r = await api('/api/assistant/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ use_limit_delay_min: minutes }),
    });
    if (r.ok || !r.error) {
        toast('已延长 ' + minutes + ' 分钟', 'success');
        await new Promise(function(resolve) { setTimeout(resolve, 1200); });
        await refreshConfig();
    } else {
        toast('延长失败: ' + (r.error || ''), 'error');
    }
}

async function doWakeup() {
    toast('发送唤醒指令...', 'info');
    var r = await api('/api/wakeup', { method: 'POST' });
    if (r.ok) toast('唤醒指令已发送', 'success');
    else toast('唤醒失败', 'error');
}

async function doAbort() {
    var r = await api('/api/abort', { method: 'POST' });
    if (r.ok) toast('已中止对话', 'success');
    else toast('中止失败', 'error');
}

// ==================== 在线电台（电台点播页） ====================

function _radioStation(id) {
    for (var i = 0; i < RADIO_STATIONS.length; i++) {
        if (RADIO_STATIONS[i].id === id) return RADIO_STATIONS[i];
    }
    return null;
}

var RADIO_CATS = ['新闻', '音乐', '交通', '综合', '财经', '文化', '曲艺', '脱口秀', '少儿', '国际', '其他'];

function _radioCat(s) {
    var r = s.region || '';
    var p = r.split('·')[0].trim();
    var hit = _radioCatMatch(p) || _radioCatMatch(r);
    return hit || '其他';
}

function _radioCatMatch(t) {
    if (!t) return '';
    if (t.indexOf('国际') === 0) return '国际';
    if (t.indexOf('脱口秀') >= 0) return '脱口秀';
    if (/少儿|儿童/.test(t)) return '少儿';
    if (/相声|评书|故事|戏曲|广播剧/.test(t)) return '曲艺';
    if (/音乐|金曲|流行|古典|怀旧|国风|高保真|游戏/.test(t)) return '音乐';
    if (t.indexOf('交通') >= 0) return '交通';
    if (/新闻|资讯|军事/.test(t)) return '新闻';
    if (t.indexOf('财经') >= 0) return '财经';
    if (/综合|城市生活|南京|乡村/.test(t)) return '综合';
    if (/文艺|文化|文学|历史|知识|教育|英语|时尚|体育|娱乐|旅游|文旅|民族/.test(t)) return '文化';
    return '';
}

function _radioItemHtml(s, cur, locked) {
    var active = cur === s.id;
    return '<div class="radio-item' + (active ? ' active' : '') + '">'
        + '<div class="radio-info">'
        + '<span class="radio-name" title="' + escapeHtml(s.name) + '">' + escapeHtml(s.name) + '</span>'
        + '<span class="radio-meta">' + escapeHtml(s.region || '') + (s.rate ? ' · ' + escapeHtml(s.rate) : '') + '</span>'
        + '</div>'
        + (active ? '<span class="radio-tag">播放中</span>' : '')
        + '<button class="btn ' + (active ? 'btn-ghost' : 'btn-accent') + ' btn-sm" onclick="doRadioPlay(\'' + s.id + '\')"' + (locked ? ' disabled' : '') + '>' + (active ? '重播' : '播放') + '</button>'
        + '</div>';
}

function _radioGridHtml(list, cur, locked) {
    var h = '<div class="radio-grid">';
    for (var i = 0; i < list.length; i++) h += _radioItemHtml(list[i], cur, locked);
    return h + '</div>';
}

function _radioByName(a, b) {
    return a.name.localeCompare(b.name, 'zh-Hans-CN');
}

function renderRadio() {
    var box = $('radioList');
    if (!box) return;
    var cur = S.radio.current;
    var locked = !S.wl.sair || S.radio.busy;
    var q = (S.radio.q || '').trim().toLowerCase();
    var cat = S.radio.cat || 'all';
    var sort = S.radio.sort || 'cat';
    var searched = [];
    for (var i = 0; i < RADIO_STATIONS.length; i++) {
        var s = RADIO_STATIONS[i];
        if (q && [s.name, s.region, s.rate, s.url].join(' ').toLowerCase().indexOf(q) < 0) continue;
        searched.push(s);
    }
    var catsBox = $('radioCats');
    if (catsBox) {
        var counts = {};
        for (var k = 0; k < searched.length; k++) {
            var c = _radioCat(searched[k]);
            counts[c] = (counts[c] || 0) + 1;
        }
        var ch = '<button class="radio-cat' + (cat === 'all' ? ' active' : '') + '" onclick="onRadioCat(\'all\')">全部 <i>' + searched.length + '</i></button>';
        for (var ci = 0; ci < RADIO_CATS.length; ci++) {
            var cname = RADIO_CATS[ci];
            if (!counts[cname]) continue;
            ch += '<button class="radio-cat' + (cat === cname ? ' active' : '') + '" onclick="onRadioCat(\'' + cname + '\')">' + cname + ' <i>' + counts[cname] + '</i></button>';
        }
        catsBox.innerHTML = ch;
    }
    var list = [];
    for (var j = 0; j < searched.length; j++) {
        if (cat === 'all' || _radioCat(searched[j]) === cat) list.push(searched[j]);
    }
    var html = '';
    if (sort === 'name') {
        list.sort(_radioByName);
        html = _radioGridHtml(list, cur, locked);
    } else {
        var groups = {};
        for (var g = 0; g < list.length; g++) {
            var gc = _radioCat(list[g]);
            (groups[gc] = groups[gc] || []).push(list[g]);
        }
        for (var gi = 0; gi < RADIO_CATS.length; gi++) {
            var gname = RADIO_CATS[gi];
            var arr = groups[gname];
            if (!arr || !arr.length) continue;
            arr.sort(_radioByName);
            html += '<div class="radio-group-title">' + gname + '<span>' + arr.length + '</span></div>' + _radioGridHtml(arr, cur, locked);
        }
    }
    if (!html) html = '<div class="empty-state">' + (q || cat !== 'all' ? '没有匹配的电台' : '暂无电台') + '</div>';
    box.innerHTML = html;
    var bar = $('radioNow');
    if (bar) {
        var st = cur ? _radioStation(cur) : null;
        if (st) {
            $('radioNowText').textContent = '正在播放：' + st.name;
            bar.style.display = 'flex';
        } else {
            bar.style.display = 'none';
        }
    }
}

async function doRadioPlay(id) {
    var st = _radioStation(id);
    if (!st || S.radio.busy) return;
    if (!S.wl.sair) { toast('语音助手未运行', 'error'); return; }
    S.radio.busy = true;
    renderRadio();
    var r = await api('/api/assistant/media/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: st.url, name: st.name })
    });
    S.radio.busy = false;
    if (r && r.ok) {
        S.radio.current = id;
        radioSaveCurrent(id);
        toast('开始播放：' + st.name, 'success');
    } else {
        toast('播放失败: ' + ((r && (r.error || r.message)) || '未知错误'), 'error');
    }
    renderRadio();
}

async function doRadioStop() {
    if (S.radio.busy) return;
    S.radio.busy = true;
    renderRadio();
    var r = await api('/api/assistant/media/stop', { method: 'POST' });
    S.radio.busy = false;
    if (r && r.ok) {
        S.radio.current = null;
        radioSaveCurrent(null);
        toast('已停止播放', 'success');
    } else {
        toast('停止失败: ' + ((r && (r.error || r.message)) || '未知错误'), 'error');
    }
    renderRadio();
}

function onRadioSearch(v) {
    S.radio.q = v || '';
    renderRadio();
}

function onRadioCat(c) {
    S.radio.cat = c || 'all';
    renderRadio();
}

function onRadioSort(v) {
    S.radio.sort = v === 'name' ? 'name' : 'cat';
    renderRadio();
}

async function doActivate() {
    toast('发送激活指令...', 'info');
    var r = await api('/api/assistant/activate', { method: 'POST' });
    if (!r.ok && r.error) {
        toast('激活失败: ' + r.error, 'error');
        return;
    }
    toast('激活指令已发送，等待响应...', 'info');
    var maxAttempts = 10;
    var attempt = 0;
    var success = false;
    while (attempt < maxAttempts) {
        await new Promise(function(resolve) { setTimeout(resolve, 2000); });
        attempt++;
        try {
            var sr = await api('/api/assistant/status');
            var sd = sr.data || sr;
            if (sr.error) continue;
            if (sd.activated) {
                renderActivationCode(sd.activation_code || '', true);
                toast('设备已激活，WebSocket配置已获取', 'success');
                success = true;
                refreshAssistantStatus();
                break;
            }
            var code = sd.activation_code || '';
            if (code) {
                renderActivationCode(code, sd.activated || false);
                toast('激活码: ' + code, 'success');
                success = true;
                refreshAssistantStatus();
                break;
            }
        } catch(e) {}
    }
    if (!success) {
        await refreshAssistantStatus();
        toast('未获取到激活信息，请确认设备WiFi已连接且OTA服务可达', 'error');
    }
}

async function doPoweroff() {
    if (!await showConfirm('确定要关机吗？设备将完全断电', {danger: true})) return;
    toast('正在关机...', 'info');
    await api('/api/poweroff', { method: 'POST' });
    stopPolling();
    S.wl.connected = false;
    S.wl.xwebd = false;
    S.wl.sair = false;
    updateConnUI(false);
    updateConnStatus('xwebdConnStatus', false);
    updateConnStatus('assistantConnStatus', false);
    $('btnConnect').textContent = '连接';
    $('btnConnect').className = 'btn btn-primary';
    $('btnConnect').disabled = false;
    resetWirelessUI();
    toast('设备已关机', 'info');
}

async function doCleanup() {
    if (!await showConfirm('确定清理垃圾文件？\n\n将清理：日志文件(截断清空)、旧版本备份(sair_old)、临时上传文件(.upload_pid)、临时文件(.tmp)\n\n不会删除：sair、xwebd、test.sh 等受保护文件', {icon: '🧹'})) return;
    toast('清理中...', 'info');
    var r = await api('/api/files/cleanup', { method: 'POST' });
    if (r.ok) {
        var freed = r.cleaned_bytes ? (r.cleaned_bytes / 1024).toFixed(1) + ' KB' : '';
        var count = r.cleaned_files || 0;
        toast('清理完成' + (count ? '，清理 ' + count + ' 个文件' : '') + (freed ? '，释放 ' + freed : ''), 'success');
        refreshFiles();
    } else toast('清理失败: ' + (r.error || ''), 'error');
}

async function saveAssistantConfig() {
    var config = {};
    var mcpEndpoint = $('cfgMcpEndpoint').value.trim();
    if (mcpEndpoint) config.mcp_endpoint = mcpEndpoint;
    var logLevel = $('cfgSairLogLevel').value;
    if (logLevel) config.log_level = logLevel;
    config.listening_mode = $('cfgListeningMode').value;
    if (config.listening_mode === 'realtime') {
        config.aec_mode = $('cfgAecMode').value || 'local';
    }
    var listenTimeout = parseInt($('cfgListenTimeout').value);
    var sessionTimeout = parseInt($('cfgSessionTimeout').value);
    var wakeupCooldown = parseInt($('cfgWakeupCooldown').value);
    var wsPingInterval = parseInt($('cfgWsPingInterval').value);
    if (listenTimeout > 0) config.listen_timeout = listenTimeout * 1000;
    if (sessionTimeout > 0) config.session_timeout = sessionTimeout * 1000;
    if (wakeupCooldown > 0) config.wakeup_cooldown = wakeupCooldown * 1000;
    if (wsPingInterval > 0) config.ws_ping_interval = wsPingInterval * 1000;
    var screenOffSec = parseInt($('cfgScreenOffSec').value);
    if (!isNaN(screenOffSec) && screenOffSec >= 0) config.screen_off_idle_sec = screenOffSec;
    /* 每日使用时长限制 */
    config.use_limit_enable = $('cfgLimitEnable').checked ? 1 : 0;
    var limitMinutes = parseInt($('cfgLimitMinutes').value);
    if (!isNaN(limitMinutes)) config.use_limit_minutes = limitMinutes;
    config.use_limit_delay_tool = $('cfgLimitDelayTool').checked ? 1 : 0;
    /* 多时段: "enable,days,1600-2000,2100-2200"(sair use_limit_spans 解析) */
    config.use_limit_spans = [
        $('cfgLimitSched').checked ? 1 : 0,
        readSchedDays()
    ].concat(readSchedSpans()).join(',');
    /* 进阶选项 */
    var customWsUrl = $('cfgCustomWsUrl').value.trim();
    config.custom_ws_url = customWsUrl;
    config.boot_push_disable = $('cfgBootPushDisable').checked ? 1 : 0;
    /* DNS 缓存时长(分钟, 0=禁用) */
    var dnsCacheTtl = parseInt($('cfgDnsCacheTtl').value);
    if (!isNaN(dnsCacheTtl) && dnsCacheTtl >= 0) config.dns_cache_ttl_min = dnsCacheTtl;
    var r = await api('/api/assistant/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
    });
    if (r.ok || !r.error) {
        toast('助手配置已保存', 'success');
        await new Promise(function(resolve) { setTimeout(resolve, 1500); });
        await refreshConfig();
    } else {
        toast('保存失败: ' + (r.error || ''), 'error');
    }
}

async function saveXwebdConfig() {
    var r = await api('/api/xwebd/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            log_level: $('cfgLogLevel').value,
            upload_max_mb: parseInt($('cfgUploadMax').value) || 10,
        }),
    });
    if (r.ok || !r.error) toast('xwebd 配置已保存', 'success');
    else toast('保存失败', 'error');
}

async function restoreAssistantDefaults() {
    if (!await showConfirm('确定恢复助手配置为默认值？（使用时长限制一并重置）', {icon: '🔄'})) return;
    $('cfgMcpEndpoint').value = '';
    $('cfgSairLogLevel').value = 'INFO';
    $('cfgListeningMode').value = 'autostop';
    $('cfgAecMode').value = 'local';
    updateAecVisibility();
    $('cfgListenTimeout').value = '120';
    $('cfgSessionTimeout').value = '300';
    $('cfgWakeupCooldown').value = '3';
    $('cfgWsPingInterval').value = '25';
    $('cfgScreenOffSec').value = '0';
    $('cfgDnsCacheTtl').value = '30';
    $('cfgCustomWsUrl').value = '';
    $('cfgBootPushDisable').checked = false;
    $('cfgLimitEnable').checked = false;
    $('cfgLimitMinutes').value = '60';
    $('cfgLimitDelayTool').checked = false;
    $('cfgLimitSched').checked = false;
    renderSchedSpans('');
    renderSchedDays(127);
    var r = await api('/api/assistant/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            mcp_endpoint: '',
            log_level: 'INFO',
            listening_mode: 'autostop',
            aec_mode: 'local',
            listen_timeout: 120000,
            session_timeout: 300000,
            wakeup_cooldown: 3000,
            ws_ping_interval: 25000,
            screen_off_idle_sec: 0,
            custom_ws_url: '',
            boot_push_disable: 0,
            dns_cache_ttl_min: 30,
            use_limit_enable: 0,
            use_limit_minutes: 60,
            use_limit_delay_tool: 0,
            use_limit_sched: '0,127,,'
        }),
    });
    if (r.ok || !r.error) {
        toast('助手配置已恢复默认值', 'success');
        await new Promise(function(resolve) { setTimeout(resolve, 1500); });
        await refreshConfig();
    } else {
        toast('恢复默认值失败', 'error');
    }
}

async function restoreXwebdDefaults() {
    if (!await showConfirm('确定恢复面板内核配置为默认值？', {icon: '🔄'})) return;
    $('cfgLogLevel').value = 'DEBUG';
    $('cfgUploadMax').value = '10';
    await saveXwebdConfig();
}

function showAssistantOverlay(totalSec) {
    var el = $('assistantOverlay');
    var txt = $('assistantOverlayText');
    if (el) el.style.display = 'flex';
    if (txt) txt.textContent = '热更新中... ' + totalSec + 's';
}
function updateAssistantOverlayCountdown(sec) {
    var txt = $('assistantOverlayText');
    if (txt) txt.textContent = '热更新中... ' + sec + 's';
}
function updateAssistantOverlayText(msg) {
    var txt = $('assistantOverlayText');
    if (txt) txt.textContent = msg;
}
function hideAssistantOverlay() {
    var el = $('assistantOverlay');
    if (el) el.style.display = 'none';
}

async function doHotUpdate() {
    if (S.busy) return;
    S.busy = true;
    try {
    var statusR = await api('/api/assistant/status');
    var sd = statusR.data || statusR;
    if (statusR.error) {
        toast('无法获取助手状态', 'error');
        return;
    }
    if (!sd.installed) {
        toast('语音助手未安装，请先点击「部署」按钮', 'error');
        return;
    }
    if (!sd.running) {
        toast('自定义语音助手未运行，请使用「冷更新」功能', 'error');
        return;
    }
    var oldPid = sd.pid;
    var oldVersion = sd.version || '';
    var lv = await api('/api/local-versions');
    var newVer = lv.assistant || '';
    var verInfo = '';
    if (oldVersion || newVer) verInfo = '\n\n当前 v' + oldVersion + ' → v' + newVer;
    if (!await showConfirm('确定进行热更新？' + verInfo + '\n\n热更新不会重启设备，助手进程将自动替换为新版本')) return;
    toast('正在执行热更新...', 'info');
    var r = await api('/api/assistant/upgrade', { method: 'POST', body: JSON.stringify({method: 'hot'}) });
    if (!r.ok && r.error) {
        toast('热更新失败: ' + r.error, 'error');
        return;
    }
    if (r.rebooting) {
        toast('冷更新成功，设备重启中...', 'success');
        if (S.mode === 'wired') {
            showWiredOverlays();
            waitForReconnect(_adbReconnectOpts());
        } else {
            showWirelessOverlays();
            wirelessWaitForReconnect();
        }
        return;
    }
    toast('热更新指令已发送，等待助手重启...', 'info');
    showAssistantOverlay(60);
    var maxAttempts = 15;
    var attempt = 0;
    var success = false;
    var sawOffline = false;
    var sawRestart = false;
    var consecutiveErrors = 0;
    while (attempt < maxAttempts) {
        await new Promise(function(resolve) { setTimeout(resolve, 2000); });
        attempt++;
        updateAssistantOverlayCountdown(Math.max(0, 60 - attempt * 2));
        try {
            var sr = await api('/api/assistant/status');
            var sd2 = sr.data || sr;
            if (sr.error) {
                consecutiveErrors++;
                if (consecutiveErrors >= 5) {
                    hideAssistantOverlay();
                    toast('设备似乎已重启，切换到重启等待模式...', 'info');
                    showWirelessOverlays();
                    wirelessWaitForReconnect();
                    return;
                }
                continue;
            }
            consecutiveErrors = 0;
            if (!sd2.running) {
                sawOffline = true;
                continue;
            }
            if (sawOffline) {
                success = true;
                var newVer = sd2.version || '';
                if (newVer && newVer !== oldVersion) {
                    toast('热更新成功！版本 ' + oldVersion + ' → ' + newVer, 'success');
                } else {
                    toast('热更新成功！助手已重启', 'success');
                }
                refreshAssistantStatus();
                refreshConfig();
                break;
            }
            if (sd2.running && !sd2.version && oldVersion) {
                sawRestart = true;
                continue;
            }
            if (sawRestart && sd2.version) {
                success = true;
                var newVer = sd2.version || '';
                if (newVer !== oldVersion) {
                    toast('热更新成功！版本 ' + oldVersion + ' → ' + newVer, 'success');
                } else {
                    toast('热更新成功！助手已重启', 'success');
                }
                refreshAssistantStatus();
                refreshConfig();
                break;
            }
            if (sd2.version && sd2.version !== oldVersion) {
                success = true;
                toast('热更新成功！版本 ' + oldVersion + ' → ' + sd2.version, 'success');
                refreshAssistantStatus();
                refreshConfig();
                break;
            }
        } catch(e) {
            consecutiveErrors++;
            if (consecutiveErrors >= 5) {
                hideAssistantOverlay();
                toast('设备似乎已重启，切换到重启等待模式...', 'info');
                showWirelessOverlays();
                wirelessWaitForReconnect();
                return;
            }
        }
    }
    hideAssistantOverlay();
    if (!success) {
        toast('热更新超时，请检查助手状态', 'error');
        refreshAssistantStatus();
    }
    } finally { S.busy = false; }
}

async function doDeploy() {
    if (S.busy) return;
    S.busy = true;
    try {
    var statusR = await api('/api/assistant/status');
    var sd = statusR.data || statusR;
    if (statusR.error) {
        toast('无法获取助手状态', 'error');
        return;
    }
    var confirmMsg = '确定部署语音助手？\n\n部署过程中设备将重启一次';
    if (sd && sd.native_running) {
        confirmMsg = '当前运行的是原生语音助手，部署将替换为自定义版本。\n\n部署过程中设备将重启一次';
    } else if (sd && !sd.installed) {
        confirmMsg = '语音助手未安装，部署将安装自定义版本。\n\n部署过程中设备将重启一次';
    }
    if (!await showConfirm(confirmMsg)) return;
    var progress = $('upgradeProgress');
    var bar = $('upgradeBar');
    var label = $('upgradeLabel');
    progress.style.display = 'block';
    bar.style.width = '0%';
    label.textContent = '上传部署中...';
    $('btnDeploy').disabled = true;
    bar.style.width = '10%';

    var r = await api('/api/assistant/smart-deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
    });

    bar.style.width = '100%';
    $('btnDeploy').disabled = false;
    if (r.ok || r.rebooting) {
        label.textContent = '部署成功！设备重启中...';
        toast('语音助手部署成功，设备重启中...', 'success');
        setTimeout(function() { progress.style.display = 'none'; }, 1500);
        if (S.mode === 'wired') {
            showWiredOverlays();
            waitForReconnect(_adbReconnectOpts());
        } else {
            showWirelessOverlays();
            wirelessWaitForReconnect();
        }
    } else {
        label.textContent = '部署失败: ' + (r.error || '');
        toast('部署失败: ' + (r.error || ''), 'error');
    }
    } finally { S.busy = false; }
}

async function doUpdate() {
    if (S.busy) return;
    S.busy = true;
    try {
    var statusR = await api('/api/assistant/status');
    var sd = statusR.data || statusR;
    if (statusR.error) {
        toast('无法获取助手状态', 'error');
        return;
    }
    if (!sd.installed) {
        if (sd.native_running) {
            toast('当前运行的是原生语音助手，请使用「部署」功能', 'error');
        } else {
            toast('语音助手未安装，请先点击「部署」按钮', 'error');
        }
        return;
    }
    var oldVersion = sd.version || '';
    var lv = await api('/api/local-versions');
    var newVer = lv.assistant || '';
    var verInfo = '';
    if (oldVersion || newVer) verInfo = '\n\n当前 v' + oldVersion + ' → v' + newVer;
    if (!await showConfirm('确定进行冷更新？' + verInfo + '\n\n冷更新将替换助手程序并重启设备')) return;
    toast('正在执行冷更新...', 'info');
    var r = await api('/api/assistant/upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({method: 'cold'}),
    });
    if (r.ok || r.rebooting) {
        toast('冷更新成功，设备重启中...', 'success');
        if (S.mode === 'wired') {
            showWiredOverlays();
            waitForReconnect(_adbReconnectOpts());
        } else {
            showWirelessOverlays();
            wirelessWaitForReconnect();
        }
    } else if (r.error) {
        toast('冷更新失败: ' + r.error, 'error');
    } else {
        toast('冷更新指令已发送', 'success');
        refreshAssistantStatus();
    }
    } finally { S.busy = false; }
}

async function doUninstall() {
    if (S.busy) return;
    S.busy = true;
    try {
    if (!await showConfirm('确定卸载语音助手？\n\n卸载后设备将回退到原生语音助手并重启', {danger: true})) return;
    toast('卸载中...', 'info');
    var r = await api('/api/assistant/uninstall', { method: 'POST' });
    if (r.ok || r.rebooting) {
        toast('语音助手已卸载，设备重启中...', 'success');
        if (S.mode === 'wired') {
            showWiredOverlays();
            waitForReconnect(_adbReconnectOpts());
        } else {
            showWirelessOverlays();
            wirelessWaitForReconnect();
        }
    } else {
        toast('卸载失败: ' + (r.error || ''), 'error');
    }
    } finally { S.busy = false; }
}

async function doXwebdUpdate() {
    if (S.busy) return;
    S.busy = true;
    try {
    var lv = await api('/api/local-versions');
    var newVer = lv.xwebd || '';
    var curVer = S.xwebdVersion || '';
    var verInfo = '';
    if (curVer || newVer) verInfo = '\n\n当前 v' + curVer + ' → v' + newVer;
    if (!await showConfirm('确定更新xwebd？' + verInfo + '\n\n更新将替换xwebd程序并重启设备')) return;
    toast('正在更新xwebd...', 'info');
    if (S.wl.connected) {
        var r = await api('/api/xwebd/wireless-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
        });
        if (r.ok || r.rebooting) {
            toast('xwebd 更新成功，设备重启中...', 'success');
            showWirelessOverlays();
            wirelessWaitForReconnect();
        } else {
            toast('更新失败: ' + (r.error || ''), 'error');
        }
    } else {
        var r = await api('/api/xwebd/upload-update', { method: 'POST' });
        if (r.ok || r.rebooting) {
            toast('xwebd 更新成功，设备重启中...', 'success');
            showWiredOverlays();
            waitForReconnect(_adbReconnectOpts());
        } else {
            toast('更新失败: ' + (r.error || ''), 'error');
        }
    }
    } finally { S.busy = false; }
}

async function doXwebdRestart() {
    toast('重启 xwebd...', 'info');
    var r = await api('/api/xwebd/restart', { method: 'POST' });
    if (r.ok) toast('xwebd 已重启', 'success');
    else toast('重启失败', 'error');
}

async function doXwebdRemove() {
    if (!await showConfirm('确定卸载 xwebd？', {danger: true})) return;
    var r = await api('/api/xwebd/remove', { method: 'POST' });
    if (r.ok) toast('xwebd 已卸载', 'success');
    else toast('卸载失败', 'error');
}

// ==================== Reconnect ====================

function showWiredOverlays() {
    showOverlay('adbDeviceOverlay');
    showOverlay('adbAssistantOverlay');
    showOverlay('adbControlOverlay');
}
function hideWiredOverlays() {
    hideOverlay('adbDeviceOverlay');
    hideOverlay('adbAssistantOverlay');
    hideOverlay('adbControlOverlay');
}
function showWirelessOverlays() {
    showOverlay('deviceOverlay');
    showOverlay('xwebdOverlay');
    showOverlay('processOverlay');
    showOverlay('assistantOverlay');
}
function hideWirelessOverlays() {
    hideOverlay('deviceOverlay');
    hideOverlay('xwebdOverlay');
    hideOverlay('processOverlay');
    hideOverlay('assistantOverlay');
}

function waitForReconnect(opts) {
    S.rebootStart = Date.now();
    if (S.timers.reboot) clearInterval(S.timers.reboot);
    S.timers.reboot = setInterval(async function() {
        if (Date.now() - S.rebootStart > (opts.timeout || 60000)) {
            clearInterval(S.timers.reboot);
            S.timers.reboot = null;
            if (opts.onTimeout) opts.onTimeout();
            return;
        }
        try {
            var done = await opts.onCheck();
            if (done) {
                clearInterval(S.timers.reboot);
                S.timers.reboot = null;
                if (opts.onReconnect) opts.onReconnect();
            }
        } catch(e) {}
    }, opts.interval || 3000);
}

function _adbReconnectOpts() {
    return {
        onCheck: async function() {
            var r = await api('/api/adb/devices');
            if (r.error) return false;
            var devices = r.devices || [];
            for (var i = 0; i < devices.length; i++) {
                if (devices[i].serial === S.adb.serial && devices[i].state === 'device') return true;
            }
            return false;
        },
        onReconnect: async function() {
            hideWiredOverlays();
            toast('设备已重新连接', 'success');
            await selectAdbDevice(S.adb.serial);
        },
        onTimeout: function() {
            hideWiredOverlays();
            toast('重连超时，请手动扫描', 'error');
        }
    };
}

function adbWaitForReconnect() {
    toast('设备重启中，等待重新连接...', 'info');
    showWiredOverlays();
    waitForReconnect(_adbReconnectOpts());
}

async function adbRebootAndReconnect() {
    if (!await showConfirm('确定重启设备？', {danger: true})) return;
    showWiredOverlays();
    await api('/api/adb/reboot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serial: S.adb.serial }),
    });
    waitForReconnect(_adbReconnectOpts());
}

async function wirelessRebootAndReconnect() {
    if (!await showConfirm('确定重启设备？', {danger: true})) return;
    showWirelessOverlays();
    await api('/api/reboot', { method: 'POST' });
    wirelessWaitForReconnect();
}

function wirelessWaitForReconnect() {
    if (S.timers.wirelessReboot) { clearTimeout(S.timers.wirelessReboot); S.timers.wirelessReboot = null; }
    S.wl.connected = false;
    S.wl.xwebd = false;
    S.wl.sair = false;
    stopPolling();
    updateConnUI(false);
    updateConnStatus('xwebdConnStatus', false);
    updateConnStatus('assistantConnStatus', false);
    $('btnConnect').textContent = '连接';
    $('btnConnect').className = 'btn btn-primary';
    $('btnConnect').disabled = true;
    toast('设备重启中，等待重新连接...', 'info');
    S.timers.wirelessReboot = setTimeout(function() {
        S.timers.wirelessReboot = null;
        waitForReconnect({
            timeout: 90000,
            interval: 3000,
            onCheck: async function() {
                try {
                    var r = await api('/api/connect', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ host: S.wl.host }),
                    });
                    return r.ok && r.xwebd_connected;
                } catch(e) { return false; }
            },
            onReconnect: function() {
                S.wl.connected = true;
                S.wl.xwebd = true;
                S.wl.sair = false;
                updateConnUI(true);
                $('btnConnect').textContent = '断开';
                $('btnConnect').className = 'btn btn-danger';
                $('btnConnect').disabled = false;
                startPolling();
                updateConnStatus('xwebdConnStatus', true);
                updateConnStatus('assistantConnStatus', false);
                hideWirelessOverlays();
                toast('设备已重新连接', 'success');
                setTimeout(function() { refreshAll(); refreshTabData(); }, 5000);
                refreshTabData();
            },
            onTimeout: function() {
                hideWirelessOverlays();
                $('btnConnect').disabled = false;
                toast('重连超时，请手动连接', 'error');
            }
        });
    }, 15000);
}

// ==================== Logs ====================

function getLogContainerId(source) {
    if (source === 'xwebd') return 'logXwebd';
    if (source === 'assistant') return 'logAssistant';
    return S.mode === 'wired' ? 'logPanelWired' : 'logPanel';
}

async function refreshLogPanel(source, flash) {
    var containerId = getLogContainerId(source);
    if (source === 'panel') {
        var levelEl = S.mode === 'wired' ? $('logLevelPanelWired') : $('logLevelPanel');
        var level = levelEl ? levelEl.value : '';
        var url = '/api/panel/logs?lines=80';
        if (level) url += '&level=' + level;
        var r = await api(url);
        renderLogPanel(containerId, r, source);
    } else {
        if (!S.wl.connected) return;
        var levelId = source === 'xwebd' ? 'logLevelXwebd' : 'logLevelAssistant';
        var level = $(levelId) ? $(levelId).value : '';
        var sourceNum = source === 'xwebd' ? '2' : '1';
        var url = '/api/logs?lines=50&source=' + sourceNum;
        if (level) url += '&level=' + level;
        var r = await api(url);
        renderLogPanel(containerId, r, source);
    }
    if (flash) flashEl($(containerId));
}

function renderLogPanel(containerId, r, source) {
    var container = $(containerId);
    if (!container) return;
    if (r.error) {
        container.innerHTML = '<div class="empty-state">获取失败: ' + escapeHtml(r.error) + '</div>';
        return;
    }
    var d = r.data || r;
    var allLines = d.lines || d.logs || [];
    var ls = LOG[source];
    var skipCount = 0;
    if (ls.clearLine >= 0) {
        skipCount = Math.min(ls.clearLine, allLines.length);
        if (allLines.length > ls.clearLine) ls.clearLine = -1;
    }
    ls.lastCount = allLines.length;
    var lines = allLines.slice(skipCount);
    if (!lines.length) {
        container.innerHTML = '<div class="empty-state">暂无日志</div>';
        return;
    }
    var html = '';
    lines.forEach(function(l) {
        if (typeof l === 'string') {
            html += '<div class="log-line">' + renderLogLine(l) + '</div>';
        } else {
            var cls = 'log-info';
            if (l.level === 'ERROR' || l.level === 'E' || l.level === 'CRITICAL') cls = 'log-error';
            else if (l.level === 'WARN' || l.level === 'W' || l.level === 'WARNING') cls = 'log-warn';
            else if (l.level === 'DEBUG' || l.level === 'D') cls = 'log-debug';
            var src = l.source ? '<span class="log-source">[' + l.source + ']</span> ' : '';
            html += '<div class="log-line ' + cls + '">' + src + escapeHtml(stripAnsi(l.text || l.message || '')) + '</div>';
        }
    });
    container.innerHTML = html;
    requestAnimationFrame(function() { container.scrollTop = container.scrollHeight; });
}

function clearLogPanel(source) {
    var containerId = getLogContainerId(source);
    var container = $(containerId);
    if (container) {
        container.innerHTML = '<div class="empty-state">日志已清除</div>';
        flashEl(container);
    }
    LOG[source].clearLine = LOG[source].lastCount;
    if (source === 'panel') {
        disconnectPanelSSE();
        setTimeout(connectPanelSSE, 500);
    }
    toast('已清屏，仅显示新日志', 'success');
}

async function cleanLogPanel(source) {
    if (source === 'panel') {
        var r = await api('/api/panel/logs/clean', { method: 'POST' });
        if (r.ok) {
            LOG.panel.clearLine = -1;
            LOG.panel.lastCount = 0;
            var container = $('logPanel');
            if (container) container.innerHTML = '<div class="empty-state">日志已清理</div>';
            toast('面板日志已清理', 'success');
        } else toast('清理失败', 'error');
    } else {
        if (!S.wl.connected) { toast('请先连接设备', 'error'); return; }
        var sourceNum = source === 'xwebd' ? '2' : '1';
        var r = await api('/api/logs/clean?source=' + sourceNum, { method: 'POST' });
        if (r.ok) {
            LOG[source].clearLine = -1;
            LOG[source].lastCount = 0;
            var container = $(getLogContainerId(source));
            if (container) container.innerHTML = '<div class="empty-state">日志已清理</div>';
            toast((source === 'xwebd' ? '面板内核' : '语音助手') + '日志已清理', 'success');
        } else toast('清理失败', 'error');
    }
}

function connectPanelSSE() {
    if (S.panelSSE) return;
    try {
        S.panelSSE = new EventSource('/api/panel/logs/stream');
        S.panelSSE.onmessage = function(e) {
            var autoEl = S.mode === 'wired' ? $('autoRefreshPanelWired') : $('autoRefreshPanel');
            if (!autoEl || !autoEl.checked) return;
            var data = JSON.parse(e.data);
            var containerId = S.mode === 'wired' ? 'logPanelWired' : 'logPanel';
            var container = $(containerId);
            if (!container) return;
            var emptyState = container.querySelector('.empty-state');
            if (emptyState) emptyState.remove();
            var div = document.createElement('div');
            div.className = 'log-line';
            div.innerHTML = renderLogLine(data.text || '');
            container.appendChild(div);
            if (container.children.length > 500) container.removeChild(container.firstChild);
            container.scrollTop = container.scrollHeight;
        };
        S.panelSSE.onerror = function() {
            S.panelSSE.close();
            S.panelSSE = null;
            setTimeout(connectPanelSSE, 5000);
        };
    } catch(e) {}
    startPanelLogPoll();
}

function startPanelLogPoll() {
    if (S.timers.panelLogPoll) return;
    S.timers.panelLogPoll = setInterval(function() {
        if (!logsActive() || document.hidden) return; /* 日志面板不可见就没必要拉 */
        var autoEl = S.mode === 'wired' ? $('autoRefreshPanelWired') : $('autoRefreshPanel');
        if (autoEl && autoEl.checked) refreshLogPanel('panel', false);
    }, 15000); /* 2026-12-13: 3s -> 15s, 面板日志无实时需求 */
}

function stopPanelLogPoll() {
    if (S.timers.panelLogPoll) {
        clearInterval(S.timers.panelLogPoll);
        S.timers.panelLogPoll = null;
    }
}

function disconnectPanelSSE() {
    if (S.panelSSE) { S.panelSSE.close(); S.panelSSE = null; }
    stopPanelLogPoll();
}

function connectDeviceSSE(source) {
    if (S.deviceSSE[source]) return;
    var sourceNum = source === 'xwebd' ? '2' : '1';
    try {
        var es = new EventSource('/api/device/logs/stream?source=' + sourceNum);
        S.deviceSSE[source] = es;
        es.onmessage = function(e) {
            var autoEl = source === 'xwebd' ? $('autoRefreshXwebd') : $('autoRefreshAssistant');
            if (!autoEl || !autoEl.checked) return;
            try {
                var data = JSON.parse(e.data);
                var containerId = getLogContainerId(source);
                var container = $(containerId);
                if (!container) return;
                var emptyState = container.querySelector('.empty-state');
                if (emptyState) emptyState.remove();
                var cls = 'log-info';
                if (data.level === 'ERROR' || data.level === 'E') cls = 'log-error';
                else if (data.level === 'WARN' || data.level === 'W') cls = 'log-warn';
                else if (data.level === 'DEBUG' || data.level === 'D') cls = 'log-debug';
                var src = data.source ? '<span class="log-source">[' + data.source + ']</span> ' : '';
                var div = document.createElement('div');
                div.className = 'log-line ' + cls;
                div.innerHTML = src + escapeHtml(stripAnsi(data.text || ''));
                container.appendChild(div);
                if (container.children.length > 500) container.removeChild(container.firstChild);
                container.scrollTop = container.scrollHeight;
            } catch(ex) {}
        };
        es.onerror = function() {
            es.close();
            S.deviceSSE[source] = null;
            setTimeout(function() {
                if (S.wl.connected) connectDeviceSSE(source);
            }, 5000);
        };
    } catch(e) {}
}

function disconnectDeviceSSE(source) {
    if (S.deviceSSE[source]) { S.deviceSSE[source].close(); S.deviceSSE[source] = null; }
}

// ==================== File Management ====================

async function refreshFiles() {
    if (!S.wl.connected) return;
    var r = await api('/api/files?path=' + encodeURIComponent(S.currentPath));
    if (r.error) {
        if (r.error.indexOf('not installed') >= 0) {
            $('fileContainer').innerHTML = '<div class="empty-state">文件管理插件（files）未安装<br>在「插件管理」中安装后可用</div>';
        }
        return;
    }
    var d = r.data || r;
    var files = d.files || [];
    var container = $('fileContainer');

    var parts = S.currentPath.split('/').filter(Boolean);
    var navHtml = '<span class="file-nav-dim">/</span>';
    var cumPath = '';
    parts.forEach(function(p, i) {
        cumPath += '/' + p;
        navHtml += '<span class="file-nav-sep">/</span>';
        if (i === 0) navHtml += '<span class="file-nav-dim">' + escapeHtml(p) + '</span>';
        else if (i < parts.length - 1) navHtml += '<span class="file-nav-link" data-nav-path="' + escapeHtml(cumPath) + '">' + escapeHtml(p) + '</span>';
        else navHtml += '<span>' + escapeHtml(p) + '</span>';
    });

    var html = '<div class="file-nav">' + navHtml + '</div>';

    if (!files.length) {
        container.innerHTML = html + '<div class="empty-state">空目录</div>';
        container.querySelectorAll('[data-nav-path]').forEach(function(el) {
            el.addEventListener('click', function() { navigateTo(el.getAttribute('data-nav-path')); });
        });
        return;
    }
    html += '<table class="file-table"><thead><tr><th>名称</th><th>大小</th><th>修改时间</th><th>操作</th></tr></thead><tbody>';
    files.forEach(function(f) {
        var nameClass = f.is_dir ? 'file-dir-link' : (f.protected ? 'file-name-cell file-protected' : 'file-name-cell');
        var filePath = S.currentPath.endsWith('/') ? S.currentPath + f.name : S.currentPath + '/' + f.name;
        var nameAttr = f.is_dir ? ' data-nav-path="' + escapeHtml(filePath) + '"' : '';
        html += '<tr>';
        html += '<td><span class="' + nameClass + '"' + nameAttr + ' style="cursor:pointer">' + escapeHtml(f.name) + (f.is_dir ? '/' : '') + '</span></td>';
        html += '<td>' + (f.is_dir ? '--' : formatSize(f.size)) + '</td>';
        html += '<td>' + formatFileTime(f.mtime) + '</td>';
        html += '<td class="file-actions">';
        if (!f.is_dir) html += '<button class="btn btn-ghost btn-xs" data-download="' + escapeHtml(filePath) + '">下载</button>';
        if (!f.protected) html += '<button class="btn btn-danger btn-xs" data-delete="' + escapeHtml(filePath) + '">删除</button>';
        html += '</td></tr>';
    });
    html += '</tbody></table>';
    container.innerHTML = html;

    container.querySelectorAll('[data-nav-path]').forEach(function(el) {
        el.addEventListener('click', function() { navigateTo(el.getAttribute('data-nav-path')); });
    });
    container.querySelectorAll('[data-download]').forEach(function(el) {
        el.addEventListener('click', function() { downloadFile(el.getAttribute('data-download')); });
    });
    container.querySelectorAll('[data-delete]').forEach(function(el) {
        el.addEventListener('click', function() { deleteFile(el.getAttribute('data-delete')); });
    });
}

async function refreshFilesWithFlash() {
    await refreshFiles();
    var container = $('fileContainer');
    if (container) flashEl(container);
}

function navigateTo(path) {
    S.currentPath = path;
    refreshFiles();
}

async function downloadFile(path) {
    window.open('/api/files/download?path=' + encodeURIComponent(path), '_blank');
}

async function deleteFile(path) {
    if (!await showConfirm('确定删除 ' + path + '？', {danger: true})) return;
    var r = await api('/api/files/download?path=' + encodeURIComponent(path), { method: 'DELETE' });
    if (r.ok) { toast('已删除', 'success'); refreshFiles(); }
    else toast('删除失败', 'error');
}

function triggerUpload() { $('uploadFile').click(); }

async function doUpload() {
    var fileInput = $('uploadFile');
    if (!fileInput.files.length) return;
    toast('上传中...', 'info');
    var fd = new FormData();
    for (var i = 0; i < fileInput.files.length; i++) fd.append('file', fileInput.files[i]);
    try {
        var r = await fetch('/api/files/upload?path=' + encodeURIComponent(S.currentPath), { method: 'POST', body: fd });
        var data = await r.json();
        if (data.ok) { toast('上传成功', 'success'); refreshFiles(); }
        else toast('上传失败', 'error');
    } catch (e) { toast('上传失败', 'error'); }
    fileInput.value = '';
}

// ===== SD 卡文件管理(2026-12-13): 独立路径与容器, 复用 /api/files 系列接口 =====
// 设备端 xwebd 文件根目录原为 /var/upgrade, 需放开 /mnt/card 白名单后才可用;
// 未升级时会返回 "Invalid or unsafe path", 这里给出明确提示而不是空白.
var SDCARD_DEFAULT_PATH = '/mnt/card';

async function refreshSdcard() {
    var container = $('sdcardContainer');
    if (!container) return;
    if (!S.sdPath) S.sdPath = SDCARD_DEFAULT_PATH;
    if (!S.wl.connected) {
        container.innerHTML = '<div class="empty-state">请先到「连接」页签连接设备</div>';
        return;
    }
    var r = await api('/api/files?path=' + encodeURIComponent(S.sdPath) + '&_t=' + Date.now());
    if (r.error) {
        var msg = String(r.error);
        var retryBtn = '<br><button class="btn btn-ghost btn-xs" onclick="refreshSdcardWithFlash()">重试</button>';
        if (msg.indexOf('not installed') >= 0) {
            container.innerHTML = '<div class="empty-state">文件管理插件（files）未安装<br>在「插件管理」中安装后可用' + retryBtn + '</div>';
        } else if (msg.indexOf('unsafe') >= 0 || msg.indexOf('Invalid') >= 0) {
            /* 设备已升级 xwebd 1.6.1 及以上时给出准确提示, 避免"已放开却仍报需升级"的误导 */
            var vr = await api('/api/xwebd/version?_t=' + Date.now());
            var ver = (vr && !vr.error && vr.version) ? String(vr.version) : '';
            var upgraded = /^1\.(6\.[1-9]|[7-9]\.)/.test(ver);
            container.innerHTML = '<div class="empty-state">'
                + (upgraded
                    ? '设备 xwebd ' + escapeHtml(ver) + ' 已支持 SD 卡，但 /mnt/card 仍被拒绝<br>请确认 files 插件已更新（插件管理中重装）'
                    : '面板内核暂未开放 SD 卡路径<br>需升级 xwebd（放开 /mnt/card 白名单）后可用')
                + retryBtn + '</div>';
        } else {
            container.innerHTML = '<div class="empty-state">读取失败：' + escapeHtml(msg) + retryBtn + '</div>';
        }
        return;
    }
    var d = r.data || r;
    var files = d.files || [];

    var parts = S.sdPath.split('/').filter(Boolean);
    var navHtml = '<span class="file-nav-dim">/</span>';
    var cumPath = '';
    parts.forEach(function(p, i) {
        cumPath += '/' + p;
        navHtml += '<span class="file-nav-sep">/</span>';
        if (i < parts.length - 1) navHtml += '<span class="file-nav-link" data-sd-nav="' + escapeHtml(cumPath) + '">' + escapeHtml(p) + '</span>';
        else navHtml += '<span>' + escapeHtml(p) + '</span>';
    });
    var html = '<div class="file-nav">' + navHtml + '</div>';

    if (!files.length) {
        container.innerHTML = html + '<div class="empty-state">空目录</div>';
        bindSdNav(container);
        return;
    }
    html += '<table class="file-table"><thead><tr><th>名称</th><th>大小</th><th>修改时间</th><th>操作</th></tr></thead><tbody>';
    files.forEach(function(f) {
        var nameClass = f.is_dir ? 'file-dir-link' : (f.protected ? 'file-name-cell file-protected' : 'file-name-cell');
        var filePath = S.sdPath.endsWith('/') ? S.sdPath + f.name : S.sdPath + '/' + f.name;
        var nameAttr = f.is_dir ? ' data-sd-nav="' + escapeHtml(filePath) + '"' : '';
        html += '<tr>';
        html += '<td><span class="' + nameClass + '"' + nameAttr + ' style="cursor:pointer">' + escapeHtml(f.name) + (f.is_dir ? '/' : '') + '</span></td>';
        html += '<td>' + (f.is_dir ? '--' : formatSize(f.size)) + '</td>';
        html += '<td>' + formatFileTime(f.mtime) + '</td>';
        html += '<td class="file-actions">';
        if (!f.is_dir) html += '<button class="btn btn-ghost btn-xs" data-sd-download="' + escapeHtml(filePath) + '">下载</button>';
        if (!f.protected) html += '<button class="btn btn-danger btn-xs" data-sd-delete="' + escapeHtml(filePath) + '">删除</button>';
        html += '</td></tr>';
    });
    html += '</tbody></table>';
    container.innerHTML = html;

    bindSdNav(container);
    container.querySelectorAll('[data-sd-download]').forEach(function(el) {
        el.addEventListener('click', function() { downloadSdcardFile(el.getAttribute('data-sd-download')); });
    });
    container.querySelectorAll('[data-sd-delete]').forEach(function(el) {
        el.addEventListener('click', function() { deleteSdcardFile(el.getAttribute('data-sd-delete')); });
    });
}

function bindSdNav(container) {
    container.querySelectorAll('[data-sd-nav]').forEach(function(el) {
        el.addEventListener('click', function() { navigateSdcard(el.getAttribute('data-sd-nav')); });
    });
}

async function refreshSdcardWithFlash() {
    await refreshSdcard();
    var container = $('sdcardContainer');
    if (container) flashEl(container);
}

function navigateSdcard(path) { S.sdPath = path; refreshSdcard(); }

function downloadSdcardFile(path) {
    window.open('/api/files/download?path=' + encodeURIComponent(path), '_blank');
}

async function deleteSdcardFile(path) {
    if (!await showConfirm('确定删除 SD 卡文件 ' + path + '？', { danger: true })) return;
    var r = await api('/api/files/download?path=' + encodeURIComponent(path), { method: 'DELETE' });
    if (r.ok) { toast('已删除', 'success'); refreshSdcard(); }
    else toast('删除失败', 'error');
}

/* ---- 内存探针卡(设备管理页签) ----
   数据来自设备 /var/upgrade/.mem_probe.log 的最后一行, 由 sair 每 60s 写入。
   看三件事: free(系统空闲)、maxblk(最大连续块)、助手堆已用/空闲。2026-12-13 */
var MEM_PROBE_ITEMS = [
    { k: 'free_kb', label: '系统空闲', unit: 'KB', warn: 1200, watch: 2000 },
    { k: 'maxblk_kb', label: '最大连续块', unit: 'KB', warn: 32, watch: 128 },
    { k: 'sunrec_kb', label: '不可回收 slab', unit: 'KB' },
    { k: 'cached_kb', label: '页缓存', unit: 'KB' },
    { k: 'rss_kb', label: '助手 RSS', unit: 'KB' },
    { k: 'heap_rss_kb', label: '助手堆驻留', unit: 'KB' },
    { k: 'mu_kb', label: '助手堆已用', unit: 'KB' },
    { k: 'mf_kb', label: '助手堆空闲', unit: 'KB', warn: 64, watch: 128 },
    { k: 'procs', label: '进程数', unit: '' }
];

async function refreshMemProbe(flash) {
    var grid = $('memProbeGrid');
    if (!grid) return;
    if (!S.wl.connected) {
        grid.innerHTML = '<div class="empty-state">连接设备后显示</div>';
        refreshStubHealth();
        return;
    }
    refreshStubHealth();
    var r = await api('/api/memory/probe');
    if (!r || r.error || !r.m) {
        var msg = r && r.error ? r.error : '读取失败';
        /* 探针文件还没生成是正常的: sair 启动后要等第一个 60s 周期 */
        grid.innerHTML = '<div class="empty-state">' + escapeHtml(msg) + '（探针每 60 秒写一行，稍后再看）</div>';
        return;
    }
    var html = '';
    MEM_PROBE_ITEMS.forEach(function(it) {
        var v = r.m[it.k];
        if (v === null || v === undefined) return;
        var cls = 'mem-probe-item';
        if (it.warn !== undefined && v <= it.warn) cls += ' is-warn';
        else if (it.watch !== undefined && v <= it.watch) cls += ' is-watch';
        html += '<div class="' + cls + '"><span class="k">' + it.label + '</span>'
              + '<span class="v">' + v + (it.unit ? ' ' + it.unit : '') + '</span></div>';
    });
    grid.innerHTML = html;
    var t = $('memProbeTime');
    if (t) t.textContent = '采样: ' + (r.time || '--') + '（共 ' + (r.samples || 0) + ' 条）';
    if (flash) flashEl(grid);
}

/* ---- launcher 水位监控卡（设备管理页签）----
   数据来自设备 /var/upgrade/health_stub.log 最后一行，launcher 每 60 秒写一次。 */
async function refreshStubHealth() {
    var grid = $('stubHealthGrid');
    if (!grid) return;
    var tm = $('stubHealthTime');
    if (!S.wl.connected) {
        grid.innerHTML = '<div class="empty-state">连接设备后显示</div>';
        if (tm) tm.textContent = '';
        return;
    }
    try {
        var res = await fetch('/api/files/download?path=' + encodeURIComponent('/var/upgrade/health_stub.log') + '&_t=' + Date.now());
        if (!res.ok) {
            grid.innerHTML = '<div class="empty-state">暂无采样（launcher 每分钟写一行，稍后再看）</div>';
            if (tm) tm.textContent = '';
            return;
        }
        var txt = await res.text();
        var lines = txt.trim().split(/\r?\n/);
        var last = lines[lines.length - 1] || '';
        var cfg = {};
        last.replace(/(\w+)=([^\s]+)/g, function(_, k, v) { cfg[k] = v; return ''; });
        if (!cfg.free) {
            grid.innerHTML = '<div class="empty-state">尚未采样</div>';
            return;
        }
        var m = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)/.exec(last);
        var items = [
            { k: 'free', label: '系统空闲', warn: 2048 },
            { k: 'cached', label: '页缓存' },
            { k: 'sunrec', label: '不可回收 slab' },
            { k: 'sair_rss', label: '助手 RSS', high: 15360 },
            { k: 'self_rss', label: 'launcher RSS', high: 4096 }
        ];
        var html = '';
        items.forEach(function(it) {
            var v = parseInt(cfg[it.k], 10);
            if (isNaN(v)) return;
            var cls = 'mem-probe-item';
            if (it.warn && v < it.warn) cls += ' is-warn';
            if (it.high && v > it.high) cls += ' is-warn';
            html += '<div class="' + cls + '"><span class="k">' + it.label + '</span><span class="v">' + v + ' KB</span></div>';
        });
        if (cfg.alert === '1') {
            html += '<div class="mem-probe-item is-warn"><span class="k">状态</span><span class="v">告警 ' + escapeHtml(cfg.reasons || '') + '</span></div>';
        } else {
            html += '<div class="mem-probe-item"><span class="k">状态</span><span class="v">正常</span></div>';
        }
        grid.innerHTML = html;
        if (tm) tm.textContent = '水位采样: ' + (m ? m[1] : '--') + '（共 ' + lines.length + ' 行）';
    } catch (e) {
        grid.innerHTML = '<div class="empty-state">读取失败</div>';
    }
}

/* ---- 启动器（launcher）部署卡（设备管理页签）----
   后端 /api/launcher/*：远端编译、备份旧版、上传校验 md5、原地替换重启、失败自动回滚。 */
function _launcherStepsText(r) {
    var out = '';
    if (r && r.steps && r.steps.length) {
        r.steps.forEach(function(s) {
            out += (s.ok ? '✓ ' : '✗ ') + s.name + (s.detail ? '：' + s.detail : '') + '\n';
        });
    }
    if (r && r.error) out += '\n错误：' + r.error;
    return out.trim();
}
async function refreshLauncherDeploy() {
    var grid = $('launcherDeployGrid');
    if (!grid) return;
    var sm = $('launcherDeploySummary');
    if (!S.wl.connected) {
        grid.innerHTML = '<div class="empty-state">连接设备后显示</div>';
        if (sm) sm.textContent = '';
        return;
    }
    var r = await api('/api/launcher/status');
    if (!r || r.error) {
        grid.innerHTML = '<div class="empty-state">' + escapeHtml((r && r.error) || '读取失败') + '</div>';
        return;
    }
    var src = r.source || {}, dev = r.device || {}, st = r.state || {};
    var bt = $('launcherBuildTarget');
    if (bt && r.build_target) bt.textContent = r.build_target;
    var items = [
        ['运行版本', dev.version ? ('v' + dev.version) : '未知（旧版）'],
        ['设备二进制', dev.md5 ? (dev.md5.slice(0, 8) + ' · ' + (dev.size || 0) + ' B') : '--'],
        ['本地源码', 'v' + (src.version || '?') + ' · ' + (src.md5 || '').slice(0, 8)],
        ['上一版备份', dev.backup_exists ? ('有 · ' + (dev.backup_md5 || '').slice(0, 8)) : '无'],
        ['上次部署', st.time ? (st.time + ' · ' + (st.result === 'success' ? '成功' : (st.result === 'rolled_back' ? '已回滚' : st.result || ''))) : '暂无记录'],
        ['状态', r.deploying ? '部署进行中' : (r.in_sync ? '与上次部署一致' : '待校验/未同步')]
    ];
    var html = '';
    items.forEach(function(it) {
        html += '<div class="mem-probe-item"><span class="k">' + it[0] + '</span>'
              + '<span class="v" style="font-size:13px">' + escapeHtml(String(it[1])) + '</span></div>';
    });
    grid.innerHTML = html;
    if (sm) sm.textContent = r.in_sync ? '设备与上次部署一致' : '';
}
async function doDeployLauncher() {
    if (S.busy) return;
    if (!S.wl.connected) { toast('未连接设备', 'warning'); return; }
    var st = await api('/api/launcher/status');
    var src = (st && st.source) || {}, dev = (st && st.device) || {};
    var msg = '确定编译并部署启动器？\n\n本地源码 v' + (src.version || '?') + '（' + (src.md5 || '').slice(0, 8) + '）\n设备当前 ' + (dev.version ? ('v' + dev.version) : '未知版本') + '（' + (dev.md5 || '').slice(0, 8) + '）\n\n流程：远端编译 → 备份旧版 → 上传校验 md5 → 重启替换 → 校验进程/版本/md5；失败自动回滚。约需 10–30 秒。';
    if (!await showConfirm(msg, {icon: '🚀'})) return;
    S.busy = true;
    var el = $('launcherDeploySteps');
    if (el) el.textContent = '正在编译并部署，请稍候…（约 10–30 秒）';
    try {
        var r = await api('/api/launcher/deploy', { method: 'POST', timeout: 180000 });
        if (el) el.textContent = _launcherStepsText(r);
        if (r && r.ok) {
            toast('启动器部署成功：v' + ((r.state && r.state.version) || src.version || '?'), 'success');
        } else if (r && r.rolled_back) {
            toast('部署未通过校验，已自动回滚上一版', 'warning');
        } else {
            toast('部署失败：' + ((r && r.error) || '未知错误'), 'error');
        }
    } catch (e) {
        if (el) el.textContent = '部署请求异常：' + e.message;
        toast('部署请求异常', 'error');
    } finally {
        S.busy = false;
        await refreshLauncherDeploy();
    }
}
async function doRollbackLauncher() {
    if (S.busy) return;
    if (!S.wl.connected) { toast('未连接设备', 'warning'); return; }
    if (!await showConfirm('确定回滚 launcher 到上一版（/var/upgrade/launcher_new.bak）？\n\n将重启启动器数秒，并校验进程与 md5。', {icon: '↩️'})) return;
    S.busy = true;
    var el = $('launcherDeploySteps');
    if (el) el.textContent = '正在回滚，请稍候…';
    try {
        var r = await api('/api/launcher/rollback', { method: 'POST', timeout: 60000 });
        if (el) el.textContent = _launcherStepsText(r);
        if (r && r.ok) toast('启动器已回滚到上一版', 'success');
        else toast('回滚失败：' + ((r && r.error) || '未知错误'), 'error');
    } finally {
        S.busy = false;
        await refreshLauncherDeploy();
    }
}

/* ---- 一键导出诊断包：日志 + 健康水位 + 内存探针 + 主题/待机配置 ---- */
async function exportDiag() {
    if (!S.wl.connected) { toast('未连接设备', 'warning'); return; }
    toast('正在收集诊断信息...', 'info');
    var files = [
        ['launcher_stub.log', '/var/upgrade/launcher_stub.log'],
        ['health_stub.log', '/var/upgrade/health_stub.log'],
        ['.mem_probe.log', '/var/upgrade/.mem_probe.log'],
        ['theme.txt', '/mnt/card/background/theme.txt'],
        ['standby.txt', '/mnt/card/background/standby.txt']
    ];
    var out = '=== 智伴 1X 诊断包 ' + new Date().toString() + ' ===\n';
    for (var i = 0; i < files.length; i++) {
        out += '\n===== ' + files[i][0] + ' (' + files[i][1] + ') =====\n';
        try {
            var r = await fetch('/api/files/download?path=' + encodeURIComponent(files[i][1]) + '&_t=' + Date.now());
            if (r.ok) {
                var t = await r.text();
                out += t.length > 65536 ? '...（仅保留末尾 64KB）\n' + t.slice(-65536) : t;
            } else {
                out += '(未找到或读取失败)\n';
            }
        } catch (e) {
            out += '(读取异常: ' + (e.message || e) + ')\n';
        }
    }
    try {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([out], { type: 'text/plain;charset=utf-8' }));
        var d = new Date();
        function p2(x) { return x < 10 ? '0' + x : '' + x; }
        a.download = 'zhiban-diag-' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes()) + '.txt';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function() { URL.revokeObjectURL(a.href); }, 3000);
        toast('诊断包已导出', 'success');
    } catch (e) {
        toast('导出失败: ' + (e.message || e), 'error');
    }
}

function triggerSdcardUpload() { $('sdcardUploadFile').click(); }

async function doSdcardUpload() {
    var fileInput = $('sdcardUploadFile');
    if (!fileInput.files.length) return;
    toast('上传中...', 'info');
    var fd = new FormData();
    for (var i = 0; i < fileInput.files.length; i++) fd.append('file', fileInput.files[i]);
    try {
        var r = await fetch('/api/files/upload?path=' + encodeURIComponent(S.sdPath), { method: 'POST', body: fd });
        var data = await r.json();
        if (data.ok) { toast('上传成功', 'success'); refreshSdcard(); }
        else toast('上传失败: ' + (data.error || ''), 'error');
    } catch (e) { toast('上传失败', 'error'); }
    fileInput.value = '';
}

/* ---- 背景图片配置（设备管理）：裁剪为 800×480 BMP 上传到 SD 卡 /mnt/card/background/bg.bmp ---- */
var BG_DIR = '/mnt/card/background';
var BG_PATH = BG_DIR + '/bg.bmp';

async function refreshBackground() {
    var st = $('bgStatus'), img = $('bgPreview'), empty = $('bgEmpty');
    if (!st || !img) return;
    if (!S.wl.connected) {
        st.textContent = '未连接';
        img.style.display = 'none';
        if (empty) empty.style.display = '';
        return;
    }
    var r = await api('/api/files?path=' + encodeURIComponent(BG_DIR) + '&_t=' + Date.now());
    var d = r.data || r;
    var files = (d && d.files) || [];
    var exists = false, bgV = '';
    files.forEach(function(f) { if (!f.is_dir && f.name === 'bg.bmp') { exists = true; bgV = (f.mtime || 0) + '-' + (f.size || 0); } });
    if (exists) {
        st.textContent = '已启用 · SD卡 ' + BG_PATH;
        img.onerror = function() { img.style.display = 'none'; if (empty) { empty.textContent = '背景预览加载失败'; empty.style.display = ''; } };
        img.style.display = 'block';
        img.src = '/api/files/download?path=' + encodeURIComponent(BG_PATH) + '&v=' + encodeURIComponent(bgV);
        if (empty) empty.style.display = 'none';
    } else {
        st.textContent = r.error ? ('读取失败: ' + r.error) : '未设置（默认背景）';
        img.style.display = 'none';
        if (empty) { empty.textContent = '未设置背景图片（使用默认深色背景）'; empty.style.display = ''; }
    }
}

function triggerBgUpload() { $('bgUploadFile').click(); }

function onBgFilePicked() {
    var input = $('bgUploadFile');
    if (!input || !input.files.length) return;
    var file = input.files[0];
    input.value = '';
    openBgCrop(file, { dir: BG_DIR, name: 'bg.bmp', title: '裁剪背景图片', okMsg: '背景已上传，屏幕将在 1 秒内切换', onUploaded: function() { refreshBackground(); } });
}

/* ---- 背景裁剪器：拖动平移 + 双指捏合/滑块缩放，固定 5:3，导出 800×480 BMP ---- */
var BG_CROP = null;

function canvasToBmp(c) {
    var W = c.width, H = c.height;
    var data = c.getContext('2d').getImageData(0, 0, W, H).data;
    var rowSize = (W * 3 + 3) & ~3;
    var fileSize = 54 + rowSize * H;
    var buf = new ArrayBuffer(fileSize);
    var dv = new DataView(buf), u8 = new Uint8Array(buf);
    u8[0] = 0x42; u8[1] = 0x4D;
    dv.setUint32(2, fileSize, true);
    dv.setUint32(10, 54, true);
    dv.setUint32(14, 40, true);
    dv.setInt32(18, W, true);
    dv.setInt32(22, H, true);
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 24, true);
    dv.setUint32(30, 0, true);
    dv.setUint32(34, rowSize * H, true);
    dv.setUint32(38, 2835, true);
    dv.setUint32(42, 2835, true);
    var off = 0; /* 像素区偏移从 0 起算，q 再加文件头 54 字节 */
    for (var y = H - 1; y >= 0; y--) {
        var q = 54 + off;
        for (var x = 0; x < W; x++) {
            var si = (y * W + x) * 4;
            u8[q++] = data[si + 2];
            u8[q++] = data[si + 1];
            u8[q++] = data[si];
        }
        off += rowSize;
    }
    return new Blob([buf], { type: 'image/bmp' });
}

function openBgCrop(file, opts) {
    opts = opts || {};
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function() {
        var modal = $('bgCropModal'), st = $('cropStage');
        if (!modal || !st) return;
        modal.style.display = 'flex';
        var titleEl = $('bgCropTitle');
        if (titleEl) titleEl.textContent = opts.title || '裁剪背景图片';
        _bindCropGestures();
        requestAnimationFrame(function() {
            var vw = st.clientWidth, vh = st.clientHeight;
            /* minScale=完整显示(contain，不足部分黑边)；初始 scale=铺满(cover)，保持原有裁剪体验 */
            var min = Math.min(vw / img.naturalWidth, vh / img.naturalHeight);
            var cover = Math.max(vw / img.naturalWidth, vh / img.naturalHeight);
            BG_CROP = {
                img: img, url: url, target: opts,
                iw: img.naturalWidth, ih: img.naturalHeight,
                minScale: min, coverScale: cover, maxScale: cover * 8, scale: cover,
                offX: (vw - img.naturalWidth * cover) / 2,
                offY: (vh - img.naturalHeight * cover) / 2,
                pointers: {}, gesture: null
            };
            var zoomEl = $('cropZoom');
            if (zoomEl) { zoomEl.min = String(min / cover); zoomEl.max = '8'; zoomEl.value = '1'; }
            _cropClamp();
            _cropRender();
        });
    };
    img.onerror = function() { URL.revokeObjectURL(url); toast('无法读取图片（格式不支持？）', 'error'); };
    img.src = url;
}

function cancelBgCrop() {
    /* 用户取消：中断正在排队的多图裁剪任务 */
    if (typeof SAVER_QUEUE !== 'undefined') SAVER_QUEUE = [];
    closeBgCrop();
}

function closeBgCrop() {
    var modal = $('bgCropModal');
    if (modal) modal.style.display = 'none';
    if (BG_CROP && BG_CROP.url) URL.revokeObjectURL(BG_CROP.url);
    BG_CROP = null;
}

function resetBgCrop() {
    var s = BG_CROP, st = $('cropStage');
    if (!s || !st) return;
    var vw = st.clientWidth, vh = st.clientHeight;
    s.scale = s.coverScale;
    s.offX = (vw - s.iw * s.coverScale) / 2;
    s.offY = (vh - s.ih * s.coverScale) / 2;
    $('cropZoom').value = '1';
    _cropClamp();
    _cropRender();
}

function _cropClamp() {
    var s = BG_CROP, st = $('cropStage');
    if (!s || !st) return;
    var vw = st.clientWidth, vh = st.clientHeight;
    var dw = s.iw * s.scale, dh = s.ih * s.scale;
    /* 图片始终覆盖视口：dw>=vw 时 offX∈[vw-dw, 0]，反之居中 */
    if (dw >= vw) {
        if (s.offX < vw - dw) s.offX = vw - dw;
        if (s.offX > 0) s.offX = 0;
    } else {
        s.offX = (vw - dw) / 2;
    }
    if (dh >= vh) {
        if (s.offY < vh - dh) s.offY = vh - dh;
        if (s.offY > 0) s.offY = 0;
    } else {
        s.offY = (vh - dh) / 2;
    }
}

function _cropRender() {
    var s = BG_CROP, st = $('cropStage'), cv = $('cropCanvas');
    if (!s || !st || !cv) return;
    var vw = st.clientWidth, vh = st.clientHeight;
    if (!vw || !vh) return;
    var dpr = window.devicePixelRatio || 1;
    var cw = Math.round(vw * dpr), ch = Math.round(vh * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, vw, vh);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(s.img, s.offX, s.offY, s.iw * s.scale, s.ih * s.scale);
}

function _cropSetScale(newScale, ax, ay) {
    var s = BG_CROP, st = $('cropStage');
    if (!s || !st) return;
    newScale = Math.min(s.maxScale, Math.max(s.minScale, newScale));
    if (ax == null) { ax = st.clientWidth / 2; ay = st.clientHeight / 2; }
    var k = newScale / s.scale;
    s.offX = ax - (ax - s.offX) * k;
    s.offY = ay - (ay - s.offY) * k;
    s.scale = newScale;
    $('cropZoom').value = String(newScale / s.coverScale);
    _cropClamp();
    _cropRender();
}

function onCropZoom(v) {
    if (!BG_CROP) return;
    _cropSetScale(BG_CROP.coverScale * parseFloat(v));
}

function _bindCropGestures() {
    var st = $('cropStage');
    if (!st || st._cropBound) return;
    st._cropBound = true;
    function pos(e) {
        var r = st.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function startGesture() {
        var s = BG_CROP;
        if (!s) return;
        var ids = Object.keys(s.pointers);
        if (ids.length === 1) {
            var p = s.pointers[ids[0]];
            s.gesture = { type: 'pan', x: p.x, y: p.y };
        } else if (ids.length >= 2) {
            var a = s.pointers[ids[0]], b = s.pointers[ids[1]];
            s.gesture = { type: 'pinch', dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
                midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, scale: s.scale };
        } else {
            s.gesture = null;
        }
    }
    function moveGesture() {
        var s = BG_CROP, g = s && s.gesture;
        if (!s || !g) return;
        var ids = Object.keys(s.pointers);
        if (g.type === 'pan' && ids.length === 1) {
            var p = s.pointers[ids[0]];
            s.offX += p.x - g.x;
            s.offY += p.y - g.y;
            g.x = p.x; g.y = p.y;
            _cropClamp(); _cropRender();
        } else if (g.type === 'pinch' && ids.length >= 2) {
            var a = s.pointers[ids[0]], b = s.pointers[ids[1]];
            var d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            s.offX += mx - g.midX;
            s.offY += my - g.midY;
            g.midX = mx; g.midY = my;
            var ns = Math.min(s.maxScale, Math.max(s.minScale, g.scale * d / g.dist));
            var k = ns / s.scale;
            s.offX = mx - (mx - s.offX) * k;
            s.offY = my - (my - s.offY) * k;
            s.scale = ns;
            $('cropZoom').value = String(ns / s.coverScale);
            _cropClamp(); _cropRender();
        }
    }
    st.addEventListener('pointerdown', function(e) {
        if (!BG_CROP) return;
        e.preventDefault();
        try { st.setPointerCapture(e.pointerId); } catch (err) {}
        var p = pos(e);
        BG_CROP.pointers[e.pointerId] = { x: p.x, y: p.y };
        startGesture();
    });
    st.addEventListener('pointermove', function(e) {
        if (!BG_CROP || !BG_CROP.pointers[e.pointerId]) return;
        e.preventDefault();
        BG_CROP.pointers[e.pointerId] = pos(e);
        moveGesture();
    });
    function end(e) {
        if (!BG_CROP || !BG_CROP.pointers[e.pointerId]) return;
        delete BG_CROP.pointers[e.pointerId];
        startGesture();
    }
    st.addEventListener('pointerup', end);
    st.addEventListener('pointercancel', end);
}

async function confirmBgCrop() {
    var s = BG_CROP, st = $('cropStage'), btn = $('cropConfirmBtn');
    if (!s || !st) return;
    var t = s.target || {};
    if (btn) btn.disabled = true;
    try {
        var vw = st.clientWidth, vh = st.clientHeight;
        var sx = -s.offX / s.scale, sy = -s.offY / s.scale;
        var sw = vw / s.scale, sh = vh / s.scale;
        var c = document.createElement('canvas');
        c.width = 800; c.height = 480;
        var ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, 800, 480);
        /* 图片缩小后可能小于画面：只画可视区域与图片的交集，其余保持黑底 */
        var x0 = Math.max(sx, 0), y0 = Math.max(sy, 0);
        var x1 = Math.min(sx + sw, s.iw), y1 = Math.min(sy + sh, s.ih);
        if (x1 > x0 && y1 > y0) {
            ctx.drawImage(s.img, x0, y0, x1 - x0, y1 - y0,
                (x0 - sx) * 800 / sw, (y0 - sy) * 480 / sh,
                (x1 - x0) * 800 / sw, (y1 - y0) * 480 / sh);
        }
        var bmp = canvasToBmp(c);
        var fd = new FormData();
        fd.append('file', bmp, t.name || 'bg.bmp');
        var res = await fetch('/api/files/upload?path=' + encodeURIComponent(t.dir || BG_DIR), { method: 'POST', body: fd });
        var data = await res.json();
        if (data.ok) {
            toast(t.okMsg || '上传成功', 'success');
            closeBgCrop();
            if (t.onUploaded) t.onUploaded();
        } else {
            toast('上传失败: ' + (data.error || '未知错误'), 'error');
        }
    } catch (e) {
        toast('处理图片失败: ' + (e.message || e), 'error');
    }
    if (btn) btn.disabled = false;
}

async function removeBackground() {
    if (!await showConfirm('确定恢复默认背景？将删除 SD 卡 ' + BG_PATH, { danger: true })) return;
    var r = await api('/api/files/download?path=' + encodeURIComponent(BG_PATH), { method: 'DELETE' });
    if (r.ok || !r.error) {
        toast('已恢复默认背景', 'success');
        refreshBackground();
    } else {
        toast('删除失败: ' + (r.error || ''), 'error');
    }
}

/* ---- 屏保照片（独立页签）：上传到 /mnt/card/background/saver/，逐张裁剪 800×480 BMP ---- */
var SAVER_DIR = '/mnt/card/background/saver';
var SAVER_QUEUE = [];
var SAVER_TOTAL = 0;

function triggerSaverUpload() { $('saverUploadFile').click(); }

function onSaverFilesPicked() {
    var input = $('saverUploadFile');
    if (!input || !input.files.length) return;
    var files = Array.prototype.slice.call(input.files);
    input.value = '';
    var d = new Date();
    function p2(n) { return (n < 10 ? '0' : '') + n; }
    var base = '' + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    SAVER_TOTAL = files.length;
    SAVER_QUEUE = files.map(function(f, i) {
        return { file: f, name: 'saver_' + base + (files.length > 1 ? '_' + (i + 1) : '') + '.bmp' };
    });
    _saverCropNext();
}

function _saverCropNext() {
    if (!SAVER_QUEUE.length) { refreshSaver(); return; }
    var item = SAVER_QUEUE[0];
    var idx = SAVER_TOTAL - SAVER_QUEUE.length + 1;
    openBgCrop(item.file, {
        dir: SAVER_DIR,
        name: item.name,
        title: '裁剪屏保照片（' + idx + '/' + SAVER_TOTAL + '）',
        okMsg: '屏保照片已上传（' + idx + '/' + SAVER_TOTAL + '）',
        onUploaded: function() {
            SAVER_QUEUE.shift();
            if (SAVER_QUEUE.length) setTimeout(_saverCropNext, 200);
            else refreshSaver();
        }
    });
}

async function refreshSaver() {
    var st = $('saverStatus'), box = $('saverList');
    if (!box) return;
    try {
        var r0 = await fetch('/api/files/download?path=' + encodeURIComponent(STANDBY_PATH) + '&_t=' + Date.now());
        if (r0.ok) {
            var t0 = await r0.text();
            var mm = /^saver_sec\s+(\d+)/m.exec(t0);
            if (mm && $('saverSec')) $('saverSec').value = mm[1];
            var mo = /^saver_order\s+(\w+)/m.exec(t0);
            if ($('saverOrder')) $('saverOrder').value = (mo && mo[1] === 'rand') ? 'rand' : 'seq';
        }
    } catch (e) {}
    if (!S.wl.connected) { if (st) st.textContent = '未连接'; box.innerHTML = ''; return; }
    var r = await api('/api/files?path=' + encodeURIComponent(SAVER_DIR) + '&_t=' + Date.now());
    var d = r.data || r;
    var files = ((d && d.files) || []).filter(function(f) { return !f.is_dir && /\.bmp$/i.test(f.name); });
    files.sort(function(a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });
    if (st) st.textContent = files.length ? (files.length + ' 张 · ' + SAVER_DIR) : ('暂无照片 · ' + SAVER_DIR);
    if (!files.length) {
        box.innerHTML = '<div class="empty-state">' + (r.error ? ('读取失败: ' + escapeHtml(r.error)) : '还没有屏保照片，点击「上传照片」添加') + '</div>';
        return;
    }
    var html = '';
    files.forEach(function(f) {
        html += '<div class="saver-item">'
            + '<img class="saver-thumb" loading="lazy" alt="" src="/api/files/download?path=' + encodeURIComponent(SAVER_DIR + '/' + f.name) + '&v=' + encodeURIComponent((f.mtime || 0) + '-' + (f.size || 0)) + '">'
            + '<div class="saver-meta">'
            + '<span class="saver-name" title="' + escapeHtml(f.name) + '">' + escapeHtml(f.name) + '</span>'
            + '<button class="btn btn-danger btn-sm" onclick="removeSaverPhoto(\'' + f.name + '\')">删除</button>'
            + '</div></div>';
    });
    box.innerHTML = html;
}

async function removeSaverPhoto(name) {
    if (!await showConfirm('确定删除屏保照片 ' + name + '？', { danger: true })) return;
    var r = await api('/api/files/download?path=' + encodeURIComponent(SAVER_DIR + '/' + name), { method: 'DELETE' });
    if (r.ok || !r.error) {
        toast('已删除', 'success');
        refreshSaver();
    } else {
        toast('删除失败: ' + (r.error || ''), 'error');
    }
}

async function removeAllSaverPhotos() {
    if (!await showConfirm('确定清空全部屏保照片？将删除 ' + SAVER_DIR + ' 下所有 .bmp', { danger: true })) return;
    var r = await api('/api/files?path=' + encodeURIComponent(SAVER_DIR) + '&_t=' + Date.now());
    var d = r.data || r;
    var files = ((d && d.files) || []).filter(function(f) { return !f.is_dir && /\.bmp$/i.test(f.name); });
    if (!files.length) { toast('没有可清空的照片', 'info'); return; }
    var ok = 0;
    for (var i = 0; i < files.length; i++) {
        var rr = await api('/api/files/download?path=' + encodeURIComponent(SAVER_DIR + '/' + files[i].name), { method: 'DELETE' });
        if (rr.ok || !rr.error) ok++;
    }
    toast('已清空屏保照片（' + ok + ' 张）', 'success');
    refreshSaver();
}

async function saveSaverSec() {
    var v = parseInt($('saverSec').value, 10);
    if (!(v >= 5 && v <= 3600)) { toast('轮播间隔需为 5–3600 秒', 'error'); return; }
    var txt = '';
    try {
        var res = await fetch('/api/files/download?path=' + encodeURIComponent(STANDBY_PATH) + '&_t=' + Date.now());
        if (res.ok) txt = await res.text();
    } catch (e) {}
    var ord = ($('saverOrder') && $('saverOrder').value === 'rand') ? 'rand' : 'seq';
    var lines = txt.split(/\r?\n/).filter(function(l) { return l.trim() && !/^saver_(sec|order)\s/.test(l); });
    lines.push('saver_sec ' + v);
    lines.push('saver_order ' + ord);
    try {
        var fd = new FormData();
        fd.append('file', new Blob([lines.join('\n') + '\n'], { type: 'text/plain' }), 'standby.txt');
        var r = await fetch('/api/files/upload?path=' + encodeURIComponent(BG_DIR), { method: 'POST', body: fd });
        var data = await r.json();
        if (data.ok) toast('轮播设置已保存：' + v + ' 秒 · ' + (ord === 'rand' ? '随机' : '顺序'), 'success');
        else toast('保存失败: ' + (data.error || '未知错误'), 'error');
    } catch (e) {
        toast('保存失败: ' + (e.message || e), 'error');
    }
}

/* ---- 界面元素自定义（自定义控制台）：/mnt/card/background/theme.txt
 * 每行一条：shadow R G B；各区域 <key>_color R G B / <key>_scale N / <key>_shadow 0|1 */
var THEME_PATH = BG_DIR + '/theme.txt';
var THEME_SUB_SIZES = [16, 24, 32, 42];
var THEME_ZONES = [
    { k: 'clock',  name: '时钟',      ascii: true,  defScale: 6,  defColor: '#00ffff' },
    { k: 'date',   name: '日期',      ascii: true,  defScale: 2,  defColor: '#8c8e8c' },
    { k: 'status', name: '状态行',    ascii: true,  defScale: 2,  defColor: '#bdbdbd' },
    { k: 'sub',    name: '语音字幕',  ascii: false, defScale: 42, defColor: '#ffffff' },
    { k: 'label',  name: '状态文字',  ascii: true,  defScale: 1,  defColor: '#4a4d4a' },
    { k: 'wait',   name: '等待提示',  ascii: false, defScale: 32, defColor: '#bdbdbd' },
    { k: 'foot',   name: '页脚',      ascii: true,  defScale: 2,  defColor: '#424142' },
    { k: 'osd',    name: '音量弹窗',  ascii: true,  defScale: 4,  defColor: '#ffffff', defShadow: false }
];

function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    if (!m) return null;
    return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function rgbToHex(r, g, b) {
    function h(v) { v = Math.max(0, Math.min(255, v | 0)).toString(16); return v.length < 2 ? '0' + v : v; }
    return '#' + h(r) + h(g) + h(b);
}

function zoneScaleOptions(z) {
    var vals = z.ascii ? [1, 2, 3, 4, 5, 6, 7, 8] : THEME_SUB_SIZES;
    return vals.map(function(v) {
        var label = z.ascii ? (v + '（' + (v * 7) + 'px）') : (v + 'px' + (v === 42 ? '（与时钟一致）' : ''));
        return '<option value="' + v + '">' + label + '</option>';
    }).join('');
}

function ensureThemeRows() {
    var box = $('themeZones');
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    box.innerHTML = THEME_ZONES.map(function(z) {
        return '<div class="zone-row" data-key="' + z.k + '">' +
            '<span class="zone-name">' + z.name + '</span>' +
            '<label>颜色 <input type="color" id="z_' + z.k + '_color" value="' + z.defColor + '" onchange="previewTheme()"></label>' +
            '<label>字号 <select id="z_' + z.k + '_scale" onchange="previewTheme()">' + zoneScaleOptions(z) + '</select></label>' +
            '<label><input type="checkbox" id="z_' + z.k + '_shadow"' + (z.defShadow === false ? '' : ' checked') + ' onchange="previewTheme()"> 阴影</label>' +
            '<label>阴影色 <input type="color" id="z_' + z.k + '_shcol" value="#000000" onchange="previewTheme()"></label>' +
            '</div>';
    }).join('');
    THEME_ZONES.forEach(function(z) { $('z_' + z.k + '_scale').value = String(z.defScale); });
}

function themeDefaults(fgHex) {
    var box = $('themeZones');
    if (box) box.dataset.ready = '';
    ensureThemeRows();
    var sh = $('themeShadow');
    if (sh) sh.value = '#000000';
    $('lineColor').value = '#282828';
    $('lineThick').value = '2';
    $('lineWidth').value = '720';
    THEME_ZONES.forEach(function(z) {
        $('z_' + z.k + '_color').value = fgHex || z.defColor;
        $('z_' + z.k + '_scale').value = String(z.defScale);
        $('z_' + z.k + '_shadow').checked = z.defShadow !== false;
        $('z_' + z.k + '_shcol').value = '#000000';
    });
}

function previewTheme() {
    var st = $('themeStatus');
    if (st) st.textContent = '配置已修改，点击「保存配色」后生效';
}

async function refreshTheme() {
    var st = $('themeStatus');
    if (!st) return;
    ensureThemeRows();
    if (!S.wl.connected) { st.textContent = '未连接'; return; }
    try {
        var res = await fetch('/api/files/download?path=' + encodeURIComponent(THEME_PATH) + '&_t=' + Date.now());
        if (!res.ok) {
            st.textContent = '未配置（使用默认配色/字号）';
            themeDefaults(null);
            return;
        }
        var txt = await res.text();
        var cfg = {}, fgHex = null, shHex = null;
        txt.split(/\r?\n/).forEach(function(line) {
            var m = /^(\w+)\s+(\d+)\s+(\d+)\s+(\d+)/.exec(line);
            if (m) {
                if (m[1] === 'shadow') shHex = rgbToHex(+m[2], +m[3], +m[4]);
                else if (m[1] === 'fg') fgHex = rgbToHex(+m[2], +m[3], +m[4]);
                else if (/_color$/.test(m[1])) cfg[m[1]] = rgbToHex(+m[2], +m[3], +m[4]);
                return;
            }
            m = /^(\w+)\s+(\d+)\s*$/.exec(line);
            if (m) {
                if (m[1] === 'subsize') cfg['sub_scale'] = m[2];
                else if (/_scale$/.test(m[1]) || /_shadow$/.test(m[1]) || m[1] === 'line_width' || m[1] === 'line_thick') cfg[m[1]] = m[2];
            }
        });
        $('themeShadow').value = shHex || '#000000';
        $('lineColor').value = cfg['line_color'] || '#282828';
        $('lineThick').value = cfg['line_thick'] || '2';
        $('lineWidth').value = cfg['line_width'] || '720';
        THEME_ZONES.forEach(function(z) {
            var c = cfg[z.k + '_color'] || fgHex || z.defColor;
            $('z_' + z.k + '_color').value = c;
            var sc = cfg[z.k + '_scale'];
            var opts = Array.prototype.map.call($('z_' + z.k + '_scale').options, function(o) { return o.value; });
            $('z_' + z.k + '_scale').value = opts.indexOf(sc) >= 0 ? sc : String(z.defScale);
            var shv = cfg[z.k + '_shadow'];
            $('z_' + z.k + '_shadow').checked = (shv === undefined) ? (z.defShadow !== false) : (shv !== '0');
            $('z_' + z.k + '_shcol').value = cfg[z.k + '_shadow_color'] || shHex || '#000000';
        });
        st.textContent = '已配置 · SD卡 ' + THEME_PATH;
    } catch (e) {
        st.textContent = '读取失败';
    }
}

function randomTheme() {
    ensureThemeRows();
    function rc() {
        return '#' + ('000000' + Math.floor(Math.random() * 0x1000000).toString(16)).slice(-6);
    }
    $('themeShadow').value = rc();
    $('lineColor').value = rc();
    THEME_ZONES.forEach(function(z) {
        $('z_' + z.k + '_color').value = rc();
        $('z_' + z.k + '_shcol').value = rc();
        var sel = $('z_' + z.k + '_scale');
        var opts = Array.prototype.map.call(sel.options, function(o) { return o.value; });
        sel.value = opts[Math.floor(Math.random() * opts.length)];
    });
    previewTheme();
    toast('已随机生成配色与字号，点击「保存配色」生效', 'success');
}

async function saveTheme() {
    ensureThemeRows();
    var sh = hexToRgb($('themeShadow').value);
    if (!sh) { toast('阴影颜色格式不正确', 'error'); return; }
    var lines = ['shadow ' + sh.join(' ')];
    var lc = hexToRgb($('lineColor').value);
    var lt = parseInt($('lineThick').value, 10);
    var lw = parseInt($('lineWidth').value, 10);
    if (!lc) { toast('分隔线颜色格式不正确', 'error'); return; }
    if (!(lt >= 1 && lt <= 20)) { toast('分隔线高度需在 1–20 之间', 'error'); return; }
    if (!(lw >= 40 && lw <= 800)) { toast('分隔线宽度需在 40–800 之间', 'error'); return; }
    lines.push('line_color ' + lc.join(' '));
    lines.push('line_thick ' + lt);
    lines.push('line_width ' + lw);
    var shHex = $('themeShadow').value.toLowerCase();
    var bad = false;
    THEME_ZONES.forEach(function(z) {
        var c = hexToRgb($('z_' + z.k + '_color').value);
        var scHex = $('z_' + z.k + '_shcol').value.toLowerCase();
        var sc = hexToRgb(scHex);
        if (!c || !sc) { bad = true; return; }
        var scale = $('z_' + z.k + '_scale').value;
        var shOn = $('z_' + z.k + '_shadow').checked ? 1 : 0;
        lines.push(z.k + '_color ' + c.join(' '));
        lines.push(z.k + '_scale ' + scale);
        lines.push(z.k + '_shadow ' + shOn);
        if (scHex !== shHex) lines.push(z.k + '_shadow_color ' + sc.join(' '));
    });
    if (bad) { toast('存在格式不正确的颜色', 'error'); return; }
    var txt = lines.join('\n') + '\n';
    try {
        var fd = new FormData();
        fd.append('file', new Blob([txt], { type: 'text/plain' }), 'theme.txt');
        var res = await fetch('/api/files/upload?path=' + encodeURIComponent(BG_DIR), { method: 'POST', body: fd });
        var data = await res.json();
        if (data.ok) {
            toast('配置已保存，屏幕将在 1 秒内生效', 'success');
            refreshTheme();
        } else {
            toast('保存失败: ' + (data.error || '未知错误'), 'error');
        }
    } catch (e) {
        toast('保存失败: ' + (e.message || e), 'error');
    }
}

async function resetTheme() {
    if (!await showConfirm('确定恢复默认界面配置？将删除 SD 卡 ' + THEME_PATH, { danger: true })) return;
    var r = await api('/api/files/download?path=' + encodeURIComponent(THEME_PATH), { method: 'DELETE' });
    if (r.ok || !r.error) {
        toast('已恢复默认配置', 'success');
        refreshTheme();
    } else {
        toast('删除失败: ' + (r.error || ''), 'error');
    }
}

/* ---- 待机设置：/mnt/card/background/standby.txt ----
 * mode 0=关闭待机 1=仅屏保 2=先屏保再熄屏 3=仅熄屏；standby_min 进入待机分钟；screenoff_min 屏保后熄屏分钟 */
var STANDBY_PATH = BG_DIR + '/standby.txt';

function setSelectVal(id, val, def) {
    var sel = $(id);
    if (!sel) return;
    var v = String(val === undefined || val === null || val === '' ? def : val);
    if (!Array.prototype.some.call(sel.options, function(o) { return o.value === v; })) {
        var o = document.createElement('option');
        o.value = v; o.textContent = v;
        sel.appendChild(o);
    }
    sel.value = v;
}

async function refreshStandby() {
    var st = $('standbyStatus');
    if (!st) return;
    if (!S.wl.connected) { st.textContent = '未连接'; return; }
    var mode = '2', min = '1', off = '5';
    try {
        var res = await fetch('/api/files/download?path=' + encodeURIComponent(STANDBY_PATH) + '&_t=' + Date.now());
        if (res.ok) {
            var txt = await res.text();
            txt.split(/\r?\n/).forEach(function(line) {
                var m = /^(\w+)\s+(\d+)/.exec(line);
                if (!m) return;
                if (m[1] === 'mode') mode = m[2];
                else if (m[1] === 'standby_min') min = m[2];
                else if (m[1] === 'screenoff_min') off = m[2];
            });
            st.textContent = '已配置 · SD卡 ' + STANDBY_PATH;
        } else {
            st.textContent = '未配置（默认：先屏保再熄屏 · 1 分钟 · 5 分钟后熄屏）';
        }
    } catch (e) { st.textContent = '读取失败'; }
    setSelectVal('stbyMode', mode, '2');
    setSelectVal('stbyMin', min, '1');
    setSelectVal('stbyOff', off, '5');
}

async function saveStandby() {
    var txt = 'mode ' + $('stbyMode').value + '\nstandby_min ' + $('stbyMin').value + '\nscreenoff_min ' + $('stbyOff').value + '\n';
    /* 保留屏保照片轮播间隔（由「屏保照片」页签管理） */
    try {
        var res0 = await fetch('/api/files/download?path=' + encodeURIComponent(STANDBY_PATH) + '&_t=' + Date.now());
        if (res0.ok) {
            var t0 = await res0.text();
            var sm = t0.match(/^saver_sec\s+\d+/m);
            if (sm) txt += sm[0] + '\n';
            var om = t0.match(/^saver_order\s+\w+/m);
            if (om) txt += om[0] + '\n';
        }
    } catch (e) {}
    try {
        var fd = new FormData();
        fd.append('file', new Blob([txt], { type: 'text/plain' }), 'standby.txt');
        var res = await fetch('/api/files/upload?path=' + encodeURIComponent(BG_DIR), { method: 'POST', body: fd });
        var data = await res.json();
        if (data.ok) {
            toast('待机设置已保存，立即生效', 'success');
            refreshStandby();
        } else {
            toast('保存失败: ' + (data.error || '未知错误'), 'error');
        }
    } catch (e) {
        toast('保存失败: ' + (e.message || e), 'error');
    }
}

async function resetStandby() {
    if (!await showConfirm('确定恢复默认待机设置？将删除 SD 卡 ' + STANDBY_PATH, { danger: true })) return;
    var r = await api('/api/files/download?path=' + encodeURIComponent(STANDBY_PATH), { method: 'DELETE' });
    if (r.ok || !r.error) {
        toast('已恢复默认待机设置', 'success');
        refreshStandby();
    } else {
        toast('删除失败: ' + (r.error || ''), 'error');
    }
}

// ==================== Diagnostics ====================

async function runDiag() {
    var container = $('diagContainer');
    var btn = $('btnDiag');
    if (!S.wl.connected) {
        container.innerHTML = '<div class="empty-state">请先无线连接设备</div>';
        return;
    }
    btn.disabled = true;
    btn.textContent = '检测中...';

    /* 助手环境(env: 库/音频服务/WiFi) + 运行时健康(diag: 配置/看门狗/WS/电池) */
    var allItems = [];
    try {
        var aer = await api('/api/assistant/env');
        var envResult = aer.items ? aer : (aer.data ? aer.data : null);
        if (envResult) allItems = allItems.concat(envResult.items || []);
    } catch(e) {}
    try {
        var ar = await api('/api/assistant/diag');
        var diagResult = ar.items ? ar : (ar.data ? ar.data : null);
        if (diagResult) allItems = allItems.concat(diagResult.items || []);
    } catch(e) {}

    if (allItems.length) await renderDiagItemsProgressive(container, allItems);
    else container.innerHTML = '<div class="empty-state">请先无线连接设备</div>';

    btn.disabled = false;
    btn.textContent = '运行自检';
}

async function runWiredDiag() {
    var container = $('wiredDiagContainer');
    var btn = $('btnWiredDiag');
    if (!S.adb.serial) {
        container.innerHTML = '<div class="empty-state">请先连接ADB设备</div>';
        return;
    }
    btn.disabled = true;
    btn.textContent = '检测中...';

    var envResult = null;
    try {
        var er = await api('/api/adb/xwebd-env?serial=' + encodeURIComponent(S.adb.serial || ''));
        envResult = er.items ? er : (er.data ? er.data : null);
    } catch(e) {}

    if (envResult) await renderDiagItemsProgressive(container, envResult.items || []);
    else container.innerHTML = '<div class="empty-state">环境自检失败，请检查ADB连接</div>';

    btn.disabled = false;
    btn.textContent = '运行自检';
}

/* 诊断项渐进渲染(2026-08-31 自 runDiag/runWiredDiag 重复实现统一抽出):
 * 先全部渲染 spinner, 再逐项翻出结果 */
async function renderDiagItemsProgressive(container, items) {
    var html = '<div class="diag-items">';
    for (var k = 0; k < items.length; k++) {
        html += '<div class="diag-item diag-item-pending" data-diag-idx="' + k + '">';
        html += '<span class="diag-item-icon diag-icon-spinner"></span>';
        html += '<span class="diag-item-name">' + items[k].name + '</span>';
        html += '<span class="diag-item-msg">检测中...</span>';
        html += '</div>';
    }
    html += '</div>';
    container.innerHTML = html;
    for (var m = 0; m < items.length; m++) {
        await new Promise(function(resolve) { setTimeout(resolve, 80 + Math.random() * 120); });
        var el = container.querySelector('[data-diag-idx="' + m + '"]');
        if (!el) continue;
        var item = items[m];
        el.className = 'diag-item ' + (item.ok ? 'diag-item-ok' : 'diag-item-fail');
        el.querySelector('.diag-item-icon').className = 'diag-item-icon';
        el.querySelector('.diag-item-icon').innerHTML = item.ok ? '&#10003;' : '&#10007;';
        el.querySelector('.diag-item-msg').textContent = item.message;
    }
}

// ==================== Help ====================

function showHelp() { closeOssMenu(); $('helpModal').style.display = 'flex'; }
function scrollHelpTo(id) {
    var el = $(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function closeOssMenu() {
    var m = $('ossMenu'), b = $('ossBtn');
    if (m) m.hidden = true;
    if (b) b.setAttribute('aria-expanded', 'false');
}
function toggleOssMenu(e) {
    if (e) e.stopPropagation();
    var m = $('ossMenu'), b = $('ossBtn');
    if (!m) return;
    var open = m.hidden;
    m.hidden = !open;
    if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
}
document.addEventListener('click', function(e) {
    var m = $('ossMenu');
    if (m && !m.hidden && !(e.target.closest && e.target.closest('.nav-menu-wrap'))) closeOssMenu();
});
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') closeOssMenu();
});
function closeHelp() { $('helpModal').style.display = 'none'; }

/* 每日动画拦截: 已知死锁缺陷, panel 侧禁用安装(2026-08-31)
 * 详见开发文档《每日动画拦截死锁调查》; 代码保留待修复后重新开放 */
function showBootPushDisabled() { $('bootPushModal').style.display = 'flex'; }
function closeBootPushDisabled() { $('bootPushModal').style.display = 'none'; }

// ==================== Emergency Nuke ====================

var _nukeEventSource = null;

async function emergencyNuke(mode) {
    var modeLabel = mode === 'adb' ? '有线(ADB)' : '无线(HTTP)';
    var confirmMsg = '🚨 紧急修复 🚨\n\n'
        + '此功能用于设备频繁重启时紧急恢复。\n'
        + '将高频轮询设备连接状态，一旦检测到设备上线，\n'
        + '立即执行恢复出厂设置（删除所有自定义程序）。\n\n'
        + '模式：' + modeLabel + '\n\n'
        + '⚠️ 确定要执行吗？此操作不可撤销！';
    
    if (!await showConfirm(confirmMsg, {danger: true, icon: '🚨', okText: '执行紧急修复'})) return;
    
    if (!await showConfirm('⚠️ 最后确认 ⚠️\n\n即将开始高频轮询，检测到设备后立即清理。\n\n确定继续？', {danger: true, icon: '⚠️', okText: '确认执行'})) return;
    
    var body = { mode: mode };
    if (mode === 'adb') {
        if (!S.adb.serial) {
            toast('请先扫描并选择ADB设备', 'error');
            return;
        }
        body.serial = S.adb.serial;
    } else {
        if (!S.wl.host) {
            toast('请先输入设备IP地址', 'error');
            return;
        }
        body.host = S.wl.host;
    }
    
    toast('紧急修复已启动，正在轮询设备...', 'info');
    
    if (_nukeEventSource) {
        _nukeEventSource.close();
        _nukeEventSource = null;
    }
    
    try {
        var resp = await fetch('/api/emergency-nuke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        
        var reader = resp.body.getReader();
        var decoder = new TextDecoder();
        var buffer = '';
        
        while (true) {
            var result = await reader.read();
            if (result.done) break;
            buffer += decoder.decode(result.value, { stream: true });
            
            var lines = buffer.split('\n');
            buffer = lines.pop();
            
            for (var i = 0; i < lines.length; i++) {
                var line = lines[i].trim();
                if (line.startsWith('data: ')) {
                    try {
                        var event = JSON.parse(line.substring(6));
                        if (event.status === 'polling') {
                            toast('轮询中... 第 ' + event.attempt + ' 次 (' + event.elapsed + 's)', 'info');
                        } else if (event.status === 'detected') {
                            toast('🎯 检测到设备！正在执行清理...', 'success');
                        } else if (event.status === 'success') {
                            toast('✅ 紧急修复成功！设备已恢复出厂设置', 'success');
                            if (mode === 'adb') {
                                adbDisconnect();
                            } else {
                                stopPolling();
                                S.wl.connected = false;
                                S.wl.xwebd = false;
                                S.wl.sair = false;
                                updateConnUI(false);
                                updateConnStatus('xwebdConnStatus', false);
                                updateConnStatus('assistantConnStatus', false);
                                $('btnConnect').textContent = '连接';
                                $('btnConnect').className = 'btn btn-primary';
                                $('btnConnect').disabled = false;
                                resetWirelessUI();
                            }
                        } else if (event.status === 'partial') {
                            toast('⚠️ 清理命令已执行，但可能不完整', 'info');
                        } else if (event.status === 'timeout') {
                            toast('❌ 等待超时，设备未上线', 'error');
                        }
                    } catch(e) {}
                }
            }
        }
    } catch(e) {
        toast('紧急修复请求失败: ' + e.message, 'error');
    }
}

// ==================== Init ====================

document.addEventListener('DOMContentLoaded', function() {
    var flashStyle = document.createElement('style');
    flashStyle.textContent = '.flash{animation:flash-anim .35s ease}@keyframes flash-anim{0%{opacity:1}30%{opacity:.4}100%{opacity:1}}';
    document.head.appendChild(flashStyle);

    document.addEventListener('mousemove', function(e) {
        var card = e.target.closest('.card');
        if (!card) return;
        var rect = card.getBoundingClientRect();
        var y = ((e.clientY - rect.top) / rect.height) * 100;
        card.style.setProperty('--glow-y', y + '%');
        card.style.setProperty('--glow-top', Math.max(0, y - 25) + '%');
        card.style.setProperty('--glow-bottom', Math.min(100, y + 25) + '%');
    });

    applyMode();
    applyTheme();
    var initTab = (location.hash || '').replace(/^#/, '');
    switchTab(initTab || 'connect');
    initConnectionPrefs();
    updateSairLocks();
    restoreConnection();
    renderMcpTools();
    S.radio.current = radioLoadCurrent();
    renderRadio();

    /* 后台标签页暂停设备轮询(2026-08-31 性能优化):
     * EventSource 挂后台不会断, 每条SSE流驱动 panel server 每5s全量拉设备
     * /api/logs + 前端 5s 状态轮询——面板忘在后台也持续打设备。切走即停,
     * 切回即恢复, 页面可见时行为不变 */
    document.addEventListener('visibilitychange', function() {
        if (S.mode !== 'wireless' || !S.wl.connected) return;
        if (document.hidden) {
            stopPolling();
        } else {
            startPolling();
            refreshStatus();
        }
    });

    /* ---- 局部滚动传播统一规范(2026-08-31) ----
     * 规则(所有局部滚动容器一份逻辑, 全局委托, 新增容器自动纳入):
     *   有滚动条且未到边界 -> 默认行为滚动该容器
     *   有滚动条且已到边界 -> 阻断, 不向上层递进(整页不滚)
     *   无滚动条(内容全展示) -> 不拦截, 向上层递进(整页滚)
     * 替代此前两套并行实现: 逐容器绑定(选择器硬编码易漏)
     * + .process-table-scroll 专用 document 委托 */
    document.addEventListener('wheel', function(e) {
        var el = e.target;
        while (el && el !== document.documentElement) {
            var oy = window.getComputedStyle(el).overflowY;
            if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) {
                var st = el.scrollTop;
                var atTop = st <= 0;
                /* -1 容差: DPI 缩放下 scrollTop/scrollHeight 可带小数, 差 1px 内视为到边 */
                var atBottom = st + el.clientHeight >= el.scrollHeight - 1;
                if ((atTop && e.deltaY < 0) || (atBottom && e.deltaY > 0)) {
                    e.preventDefault();
                }
                return; /* 只管最近一层可滚容器 */
            }
            el = el.parentElement;
        }
    }, { passive: false });

    document.addEventListener('click', function(e) {
        if (e.target.classList.contains('btn-copy')) {
            copyActivationCode(e.target);
        }
    });

    $('cfgListeningMode').addEventListener('change', function() {
        updateAecVisibility();
        var mode = this.value;
        var label = mode === 'realtime' ? 'Realtime（实时模式）' : 'AutoStop（自动停止）';
        toast('监听模式已切换为 ' + label + '，点击「保存配置」生效', 'info');
    });

    connectPanelSSE();
    refreshLogPanel('panel', false);
    window.addEventListener('resize', updateViewportHeight);
    initStickyTabs();

    // 滚动 bug 修复: viewport 高度此前只在模式切换/个别数据回调时重算,
    // 无线页内容异步加载晚于量高时底部被 overflow:hidden 裁掉(滚不动),
    // 切换模式再切回才恢复。ResizeObserver 盯住两页, 内容变高自动跟随。
    // (page 宽度恒为 50% 与 viewport 高度无关, 不会造成回调循环)
    if (window.ResizeObserver) {
        var ro = new ResizeObserver(function () { updateViewportHeight(); });
        ro.observe($('wiredPage'));
        ro.observe($('wirelessPage'));
    }
});
