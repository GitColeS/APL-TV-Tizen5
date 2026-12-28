/* ============================================================
   make-hant.js: Traditional Chinese (Hong Kong, Taiwan) out of the Simplified one.

   js/lang-zh.js stays the one Chinese text to write. This makes js/hant.js, a small table js/i18n.js converts it with
   on the screen: the characters, the words a character alone gets wrong (头发, 发送), and the words Hong Kong uses
   (播放清單, not 播放列表). Run it again when js/lang-zh.js changes (tools/check.py says so):

       npm install --prefix <a folder outside this one> opencc-js
       node tools/make-hant.js <that folder>/node_modules/opencc-js

   opencc-js: MIT and Apache-2.0, used here only, never shipped.
   ============================================================ */
"use strict";
const fs = require("fs"), path = require("path"), ROOT = path.join(__dirname, "..");
const table = (() => { const w = {}; new Function("window", fs.readFileSync(path.join(ROOT, "app/js/lang-zh.js"), "utf8"))(w); return w.TV_LANG_ZH; })();
const world = (() => { const w = {}; new Function("window", fs.readFileSync(path.join(ROOT, "app/js/worldmap.js"), "utf8"))(w); return w.TV_WORLD.n.zh || ""; })();
const texts = Object.keys(table).map(k => table[k]).concat(world.split(","));

// the words of the interface, as Hong Kong says them (and Taiwan reads them)
const WORDS = `
播放列表|播放清單
电视频道|電視頻道
视频点播|隨選影片
音视频|影音
视频|影片
音画同步|影音同步
音画不同步|影音不同步
码流画质|串流畫質
播放流|串流
直播流格式|直播串流格式
流媒体|串流
质量|品質
芯片|晶片
界面|介面
用户|用戶
门户|門戶
周榜|週榜
欧联杯|歐聯盃
世俱杯|世俱盃
法国杯|法國盃
意大利杯|意大利盃
德国杯|德國盃
葡萄牙杯|葡萄牙盃
荷兰杯|荷蘭盃
社区盾杯|社區盾盃
国王杯|國王盃
辅助程序|輔助程式
应用程序|應用程式
程序|程式
设置|設定
默认|預設
屏幕|螢幕
全屏|全螢幕
锁屏|鎖定螢幕
屏保|螢幕保護程式
服务器|伺服器
退出登录|登出
登录|登入
用户名|用戶名稱
账户|帳戶
账号|帳號
添加到|加入到
添加|新增
打开|開啟
搜索|搜尋
查找|尋找
发送|傳送
文件夹|資料夾
文件|檔案
保存|儲存
设备|裝置
链接|連結
粘贴|貼上
加载|載入
创建|建立
菜单|選單
导出|匯出
导入|匯入
图像|影像
缓存|快取
内存|記憶體
硬盘|硬碟
U 盘|USB 儲存裝置
二维码|QR 碼
鼠标|滑鼠
光标|游標
摄像头|鏡頭
短信|短訊
分辨率|解像度
码率|位元率
标签页|分頁
重命名|重新命名
自定义|自訂
激活|啟用
日志|日誌
信息|資訊
网络连接|網絡連線
天后|天後
一家俱乐部|一家俱樂部
俱乐部|俱樂部
个中|個中
限制|限制
复制链接|複製連結
重复添加|重複新增
并带|並帶
后再|後再
以后|以後
稍后|稍後
回看|回看
回音|迴音
回复|回覆
修复|修復
回归|回歸
有回|有回
用回|用回
洲杯|洲盃
离线|離線
“|「
”|」
‘|『
’|』
`.trim().split("\n").map(l => l.split("|"));
// characters written the way screens and papers in Hong Kong do (OpenCC follows the government's list)
const LOOKS = { "啓": "啟", "説": "說", "閲": "閱", "脱": "脫", "悦": "悅", "税": "稅", "鋭": "銳", "賬": "帳", "麪": "麵", "鈎": "鉤", "鷄": "雞", "羣": "群", "牀": "床", "峯": "峰", "綫": "線" };

const O = require(path.resolve(process.argv[2] || "opencc-js"));
const cc = O.Converter({ from: "cn", to: "hk" });
const hk = s => cc(s).replace(/[^\x00-\x7f]/g, c => LOOKS[c] || c);

// every simplified character of the common sets, and the ones in our texts
const chars = {};
for (let c = 0x3400; c < 0xa000; c++) { const s = String.fromCharCode(c), t = hk(s); if (t !== s && t.length === 1) chars[s] = t; }
const words = {};
WORDS.forEach(w => { words[w[0]] = w[1]; });

function regex() { return new RegExp(Object.keys(words).sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + "|[\\u3400-\\u9fff]", "g"); }
function convert(s, re) { return s.replace(re, m => words[m] !== undefined ? words[m] : chars[m] || m); }
// what a text should read: our words, and OpenCC for everything between them
const ours = new RegExp(WORDS.map(w => w[0]).sort((a, b) => b.length - a.length).join("|"), "g");
function wanted(s) {
    const whole = hk(s); let out = "", at = 0, m; ours.lastIndex = 0;
    if (whole.length !== s.length) throw new Error("not one for one: " + s);
    const W = {}; WORDS.forEach(w => { W[w[0]] = w[1]; });
    while ((m = ours.exec(s))) { out += whole.slice(at, m.index) + W[m[0]]; at = m.index + m[0].length; }
    return out + whole.slice(at);
}
// the words a character alone gets wrong in our texts: the shortest one around it that is always right
let left = texts.length;
for (let round = 0; round < 8 && left; round++) {
    const re = regex(); left = 0;
    texts.forEach(s => {
        if (convert(s, re) === wanted(s)) return;
        left++;
        const whole = hk(s), used = [];
        s.replace(re, (m, at) => { used.push([at, at + m.length, m]); return m; });
        for (let i = 0; i < s.length; i++) {
            if ((chars[s[i]] || s[i]) === whole[i]) continue;
            // inside a word already chosen: right there
            if (used.some(u => u[0] <= i && u[1] > i && words[u[2]] !== undefined)) continue;
            // a word that ends just before it and takes its neighbour: this one starts where that one does
            const over = used.filter(u => u[1] === i && words[u[2]] !== undefined && ours.exec(u[2]) === null)[0]; ours.lastIndex = 0;
            const tries = over && words[s[i - 1] + s[i]] !== undefined ? [[over[0] - i, 1]] : [[0, 2], [-1, 1], [-1, 2], [0, 3], [-2, 1]];
            for (const [p, q] of tries) {
                const w = s.slice(Math.max(0, i + p), i + q);
                if (w.length !== q - p || !/^[\u3400-\u9fff]+$/.test(w) || words[w] !== undefined) continue;
                words[w] = whole.slice(i + p, i + q);
                break;
            }
        }
    });
}
const re = regex(), bad = texts.filter(s => convert(s, re) !== wanted(s));
if (bad.length) { console.error(bad.length + " texts not right:\n" + bad.slice(0, 6).map(b => b + "\n  " + convert(b, re) + "\n  " + wanted(b)).join("\n")); process.exit(1); }

const js = `/* ============================================================
   hant.js: Simplified Chinese to Traditional (Hong Kong), for js/i18n.js.
   Made by tools/make-hant.js: do not edit by hand. c: the characters, two by two; w: the words that come first.
   ============================================================ */
window.TV_HANT = {
    c: "${Object.keys(chars).map(k => k + chars[k]).join("")}",
    w: "${Object.keys(words).map(k => k + "|" + words[k]).join("|")}"
};
`;
fs.writeFileSync(path.join(ROOT, "app/js/hant.js"), js);
console.log(Object.keys(chars).length + " characters, " + Object.keys(words).length + " words, " + Buffer.byteLength(js) + " bytes, " + texts.length + " texts checked");
