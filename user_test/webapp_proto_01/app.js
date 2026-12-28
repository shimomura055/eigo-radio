/* eigo-radio WebApp UI 試作(WUT 委任_02a、Trial専用・静的・依存なし)。
   データは ../<slug>/enduser/data/{article.json,sync_*.json} と 既存mp3 を「読取専用・相対参照」で使う(複製0)。
   正式採用前の試作。仮データ(ジャンル/概要/新着順/学習記録/復習帳)は画面に「仮」と表示する。 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var A = $('aud');
  var LV = { std: 'Standard', adv: 'Advanced' };
  var CAPON = true;   // ECUI B(REF承継): 日本語字幕(dockの日本語キャプチャ)。既定ON。設定=端末保存(wut01.caption)、URL ?caption=0 はそのrouteの間だけ上書き
  var LV_HINT = { std: 'TOEIC 800点未満／英検2級程度を目安', adv: 'TOEIC 800点以上／英検準1級以上を目安' };   // 原文§4-4(ユーザー決定)
  var RATE_MIN = 0.5, RATE_MAX = 1.5, RATE_STEP = 0.05;   // PLAYBACK-SPEED-SLIDER-PRODUCTION-01: 6段階ボタン→スライダー(ユーザー承認範囲0.5〜1.2倍・0.05刻み → USER-TEST-FEEDBACK-UI-FUNCTION-IMPROVEMENT-01 ①で上限1.5倍(0.5〜1.5倍・0.05刻み。下限/初期値/刻み/保存キーは不変))
  function normRate(v) {   // 保存済み値(旧6段階値0.8/0.9等・旧0.75/1.25/1.5等を含む)を0.5〜1.5へclampし0.05刻みへ丸める。数値でなければ1.0。旧6段階値は全て0.05格子上なので不変
    v = Number(v); if (!isFinite(v) || v <= 0) return 1;
    return Math.round(Math.round(Math.min(RATE_MAX, Math.max(RATE_MIN, v)) / RATE_STEP) * RATE_STEP * 100) / 100;
  }
  var SKIP = 10;   // 既存End Userと同じ±10秒(H-4)
  var K_LEVEL = 'wut01.level', K_TUT = 'wut01.tutorial_done', K_SAVED = 'wut01.saved', K_STATS = 'wut01.stats', K_RATE = 'wut01.rate', K_CAP = 'wut01.caption', K_FAV = 'wut01.fav.v1';
  var QS = new URLSearchParams(location.search);
  /* MP_01: 開発用表示(マイページのダミー表記・試作データ消去・試作版ビルド・更新検知)はモニター向けでは非表示。開発環境は ?dev=1 または localStorage 'wut01.dev'='1' で従来どおり表示(保存データ・機能は変更しない) */
  var DEV = (function () { try { return QS.get('dev') === '1' || window.localStorage.getItem('wut01.dev') === '1'; } catch (e) { return QS.get('dev') === '1'; } })();
  /* WUR S5: 復習帳ストア(srs.js)。localStorageのみ(§7: 永続ストレージ/同期/本格SRSはユーザー判断事項)。 */
  var LSX = (function () { try { var l = window.localStorage; l.getItem('wut01.__probe'); return l; } catch (e) { return { getItem: function () { throw new Error('unavailable'); }, setItem: function () { throw new Error('unavailable'); }, removeItem: function () { throw new Error('unavailable'); } }; } })();
  var store = SRS.createStore(LSX);
  var reviewCtl = null;

  /* ---------- storage ---------- */
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode等 */ } }

  var ST = { level: lsGet(K_LEVEL, 'std') === 'adv' ? 'adv' : 'std', mode: 'listen', rate: normRate(lsGet(K_RATE, 1)), sel: null, cat: null, warn: [] };
  var cur = null;          // 再生中: {slug, level, queue[], qi, label}
  var ART = {};            // slug -> {art, sha, sync:{std,adv}, jaBy:{std,adv}}
  var JG = {};             // 承継実装3: sid -> 訳本文の群キー(idx:g)。聴く画面の「日本語訳(全文)」の群単位点灯に使う(REF承継)
  var ARTP = {};
  var audioSid = null, manual = null, activePh = null, capSid = null, hlViol = 0, sentEls = {}, lastUserScroll = 0, tutOn = false;   // WUR 02c: 状態=audioSid(音声追従の文)+manual(手動選択{sid,wordEl,at})の2変数。描画は renderActive() のみ

  /* ---------- util ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function fmt(t) { t = Math.max(0, t || 0); var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
  /* ARTICLE-LISTING-STATE-IMAGE-KARI-01: item(slug)は直URL・保存済み記事・ダウンロード済み・復習帳の「解決」用。一覧に出す記事は items のみ(unlisted_items=旧版[公開URL維持・一覧除外]は解決にだけ使い、
     一覧・新着・検索・おまかせ・連続再生の候補・ジャンル棚[byNew/listItems/genreCount]には使わない)。unlisted_items無し(旧catalog)でも従来どおり動く。 */
  function item(slug) {   // 入口用(自己完結): itemForReview と同じ解決のうち review_only===true 行だけ除く
    var c = ST.cat, a = c.items.filter(function (x) { return x && x.slug === slug; })[0];
    var r = a || (Array.isArray(c.unlisted_items) ? c.unlisted_items.filter(function (x) { return x && x.slug === slug; })[0] : undefined);
    return (r && r.review_only === true) ? undefined : r;
  }
  /* FINAL-UI W13 ②: unlisted_items の review_only 行(復習専用の縮約データだけがサーバーに残る退役記事。契約=REVIEW-RETENTION DESIGN_02 §9)は復習の解決(itemForReview)にだけ使う。
     item()=記事ページ・再生・ミニプレイヤー・キュー・ダウンロードした記事・お気に入り・共有・検索・一覧の入口用は review_only 行を返さない(=「記事が見つからない」)。 */
  function isRO(x) { return !!x && x.review_only === true; }
  /* FINAL-UI W15: 復習専用の行の置き場所は catalog の新top-level key review_only_items(DESIGN_03: 旧版アプリが旧版として開く経路を作らないため unlisted_items には置かない)。
     itemForReview の解決順 = items → unlisted_items(legacy) → review_only_items。item() は review_only_items を見ない(入口制限は W13 のまま)。keyの無いcatalogは従来どおり。 */
  function itemForReview(slug) {
    var c = ST.cat, a = c.items.filter(function (x) { return x && x.slug === slug; })[0];
    var u = a || (Array.isArray(c.unlisted_items) ? c.unlisted_items.filter(function (x) { return x && x.slug === slug; })[0] : undefined);
    return u || (Array.isArray(c.review_only_items) ? c.review_only_items.filter(function (x) { return x && x.slug === slug; })[0] : undefined);
  }
  function fetchJson(u) { return fetch(u).then(function (r) { if (!r.ok) { var e = new Error(u + ' (' + r.status + ')'); e.status = r.status; throw e; } return r.json(); }); }   // e.status=HTTPの確定応答(404=不存在)。ネットワーク失敗/タイムアウトはstatusなし

  /* ---------- 片方のlevelだけの記事(確認専用の試作=Standardのみ/Advancedのみ。APP-REVIEW-SINGLE-LEVEL-TRIAL-01 委任_03。原文 docs/pm/delegation_log/2026-12-14_APP-REVIEW-SINGLE-LEVEL-TRIAL-01_USER_01.md §3) ----------
     記事が実際に持つlevel=lvsOf(slug)(確定した記事データ → 版情報data_v → catalog行の順)。選択中レベル(ST.level=アプリ全体の希望)をその記事が持たない時だけ、その記事の表示・再生は持つ方のlevel=effLv(slug)で行う。
     std/advの両方を持つ記事では effLv(slug)===ST.level(従来と同一の挙動)。存在しないlevelのsync取得・描画・切替はしない。
     1記事のcatalog行の不備(slug/title/genres/levelsの欠落等)はその記事だけを一覧から外して記録し(itemProblem/catItems/BAD)、一覧全体は表示する(正式catalogは全件が両levelを持つ=外れる記事は無い)。 */
  var LVKEYS = ['std', 'adv'];
  function lvObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function lvsOfArt(a) { var L = a && a.levels; return lvObj(L) ? LVKEYS.filter(function (k) { return lvObj(L[k]); }) : []; }   // article.json / catalog行 / data_v のlevels(object)を持つlevelだけ
  function lvsOf(slug) {
    var d = ART[slug], a = d && d.art ? lvsOfArt(d.art) : [];
    if (a.length) return a;
    var vi = VINFO[slug], dl = vi && vi.dv && vi.dv.levels;
    if (lvObj(dl)) { var b = LVKEYS.filter(function (k) { return lvObj(dl[k]); }); if (b.length) return b; }
    var it = ST.cat && item(slug); return it ? lvsOfArt(it) : [];
  }
  function hasLv(slug, lv) { var ls = lvsOf(slug); return !ls.length || ls.indexOf(lv) >= 0; }   // levelが分からない記事は従来どおり(切替を止めない)
  function effLv(slug) { var ls = lvsOf(slug); return (!ls.length || ls.indexOf(ST.level) >= 0) ? ST.level : ls[0]; }
  function lvChipText(slug) { var ls = lvsOf(slug); return LV[effLv(slug)] + (ls.length === 1 ? 'のみ' : ''); }   // 片方だけの記事は「Standardのみ」「Advancedのみ」
  var BAD = {}, BADSEEN = {};   // BAD[key]={reason,title}: catalog行の不備でこの記事だけ一覧から外した記録(診断用。console.warnは同じ不備につき1回)
  function itemProblem(x) {
    if (!lvObj(x)) return 'item-not-object';
    if (typeof x.slug !== 'string' || !x.slug) return 'no-slug';
    if (typeof x.title_ja !== 'string') return 'no-title';
    if (!Array.isArray(x.genres)) return 'no-genres';
    if (!lvsOfArt(x).length) return 'no-levels';
    return '';
  }
  function catItems() {   // 一覧・新着・検索・おまかせ・連続再生の候補。不備のある行だけ除く(ST.cat.itemsそのものは変えない)
    var all = (ST.cat && Array.isArray(ST.cat.items)) ? ST.cat.items : [], ok = [], bad = {};
    all.forEach(function (x, i) {
      var p = itemProblem(x); if (!p) { ok.push(x); return; }
      var k = (lvObj(x) && typeof x.slug === 'string' && x.slug) || ('#' + i);
      bad[k] = { reason: p, title: (lvObj(x) && typeof x.title_ja === 'string') ? x.title_ja : '' };
      if (!BADSEEN[k + '|' + p]) { BADSEEN[k + '|' + p] = 1; try { console.warn('WUL catalog item unusable (this article only is left out of the list)', k, p); } catch (e) { } }
    });
    BAD = bad; return ok;
  }
  function badItemsHtml() {   // 一覧から外した記事の表示(正式catalogでは常に空=何も出さない)
    var ks = Object.keys(BAD); if (!ks.length) return '';
    return '<div class="empty" data-bad-items="' + ks.length + '" role="note">表示できない記事が' + ks.length + '件あります(データの不整合): ' + ks.map(function (k) { return esc(BAD[k].title || k) + '(' + esc(BAD[k].reason) + ')'; }).join('、') + '</div>';
  }
  function mkSync(lvs, js) { var o = { std: [], adv: [] }; lvs.forEach(function (lv, i) { o[lv] = normSync(js[i]); }); return o; }   // 持たないlevelは空の同期(読み出しても落ちない)
  function mkJaBy(art, lvs) { var o = { std: {}, adv: {} }; lvs.forEach(function (lv) { o[lv] = addTitleCaption(jaIndex(art.levels[lv]), art, art.levels[lv]); }); return o; }
  /* タイトル読み上げ(Topic)の日本語キャプション(APP-TITLE-JA-CAPTION-1228)。字幕にだけ使う(本文・全文訳・音声は不変)。
     優先順: ja_align → part.caption_ja(新規制作時の英題の訳) → 下の表(日本語題が英題の訳でない既存記事。キー=英題そのもの。英題が変われば自然に外れる) → 日本語題。 */
  var TITLE_JA_BY_EN = {
    "Could Fear of Legal Trouble Stop You from Using an AED on a Woman?.": "法的なトラブルが怖くて、女性へのAED使用をためらってしまう？",
    "AI's Challenge to the Locks Protecting Our Online Lives.": "ネット上の暮らしを守る鍵に、AIが挑む",
    "AI Saves Time, But Where Does It Go?": "AIで時間は節約できる。では、その時間はどこへ？",
    "When AI Helps Us Find the Words, Does Care Still Feel Real?": "AIに言葉選びを手伝ってもらっても、思いやりは本物に感じられる？",
    "If AI Can Translate, Why Learn a Language?.": "AIが翻訳できるなら、なぜ言語を学ぶの？",
    "After a Bear Was Killed, Can People and Bears Both Be Safe?": "クマが駆除された後、人もクマも安全でいられる？",
    "What Does It Feel Like to Rip Someone Off?": "人からぼったくるのは、どんな気分？",
    "When Manga Characters Text Back.": "漫画のキャラクターが返信してくるとき",
    "Is Carrying Your Backpack in Front Enough?": "リュックは前に抱えれば、それで十分？",
    "Can a Five-Minute AI Chat Change Your Mind?": "AIと5分話すだけで、考えは変わる？",
    "A Robot's Off Switch Can't Turn Off Human Feelings.": "ロボットの停止スイッチでは、人の感情は止められない",
    "An Orange in a Toy Capsule for Her Last High School Lunch.": "高校最後のお弁当に、おもちゃのカプセルに入ったミカン",
    "Give Up the Keys? What Happens Next?": "車の鍵を手放す？ その後はどうなる？",
    "Give Up Your License? What Happens Next?": "免許を手放す？ その後はどうなる？",
    "Can a Picture Help Bridge Two Home Dreams?.": "1枚の絵が、二人の思い描く家の違いを埋める助けになる？",
    "How Long Before Waiting Feels Like Being Forgotten?": "どれくらい待たされると、忘れられたように感じる？",
    "Why Ban Phone Calls at ATMs Without a Fine?": "罰金もないのに、なぜATMでの通話を禁止する？",
    "Could Two-Second Videos Make Ordinary Moments Worth Sharing?.": "2秒の動画で、何気ない瞬間も共有する価値が出てくる？",
    "Could Ten Million Yen Make Room for a Third Child?.": "1000万円あれば、3人目の子どもを持つ余裕ができる？",
    "What Makes Wedding Guests Glad They Came?.": "結婚式のゲストが「来てよかった」と思うのは、何があるから？",
    "Why Can Sleeping In on Weekends Leave You Tired on Monday?.": "週末の寝坊で、なぜ月曜日に疲れが出ることがある？",
    "Before the Last Light.": "最後の光が消える前に",
    "The Three-Day Promise.": "3日間の約束",
    "Can an Insult Stay Within the Bounds of Criticism?": "侮辱は、批評の範囲に収まることがある？",
    "What the 60 Percent Figure Really Says About Changing Jobs After 35.": "35歳からの転職について「6割」という数字が本当に示すもの",
    "What Dinner Rule Were People in Their 30s Glad to Drop?": "30代がやめてよかった、夕食の決まりごとは？",
    "Can Oracle and Micron Earnings Restore Confidence in AI Stocks?": "OracleとMicronの決算は、AI関連株への信頼を取り戻せる？",
    "Did a Camera Really Film That TV Scene?": "テレビのあの場面は、本当にカメラで撮影されたもの？"
  };
  function titleCaption(art, p) {
    if (typeof p.caption_ja === 'string' && p.caption_ja) return p.caption_ja;
    var t = (Object.prototype.hasOwnProperty.call(TITLE_JA_BY_EN, art.topic_en) && TITLE_JA_BY_EN[art.topic_en]) || art.title_ja;
    return typeof t === 'string' && t ? '今日のトピックは「' + t.replace(/「/g, '『').replace(/」/g, '』') + '」です。' : '';
  }
  function addTitleCaption(by, art, L) {
    ((L && L.parts) || []).forEach(function (p) {
      if (!p || p.kind !== 'topic') return;
      var txt = titleCaption(art, p);
      if (!txt) return;
      (p.paragraphs || []).forEach(function (para) { para.forEach(function (s) { if (!by[s.sid]) by[s.sid] = txt; }); });
    });
    return by;
  }
  /* ECUI B(承継実装1): player系の真値(音声URL・総尺・同期)は article.json / sync_*.json。catalogは一覧表示用(カード分数・検索)のみ。
     例外: カード等のクリック内で同期的に src設定+play() する必要がある(iOS)ため、記事が未取得の瞬間だけ catalog の値で暫定再生し、取得完了後に reconcileAudio() が article の値へ差し替える。 */
  function lvInfo(slug, lv) {
    var d = ART[slug], L = d && d.art && d.art.levels && d.art.levels[lv];
    if (d && d.dv) {   // 委任_23: 版別(data_v)の組=音声path・尺は data_v 側(旧来field・article側のmainより優先。聞こえている版=組の版)
      var dl = d.dv.levels[lv];
      if (dl && dl.main) return { main: dl.main, total: dl.total || (L && +L.total_sec) || 0, src: 'article' };
    }
    if (L && L.main) return { main: L.main, total: +L.total_sec || 0, src: 'article' };
    var vi = VINFO[slug];
    if (!NATIVE_ART && vi && vi.dv !== undefined) {   // (native=adapterが版・組を管理するため従来のまま) data_v のある記事の暫定(組取得前)の音声=最新に採用したcatalogのdata_v側。旧来field(levels.main)は参照しない
      var vl = vi.dv && vi.dv.levels[lv];
      return vl && vl.main ? { main: vl.main, total: vl.total || 0, src: 'catalog' } : null;
    }
    var it = item(slug), c = it && it.levels && it.levels[lv];
    return c ? { main: c.main, total: +c.total_sec || 0, src: 'catalog' } : null;
  }
  function lvTotal(slug, lv) { var i = lvInfo(slug, lv); return i ? i.total : 0; }
  function stripQ(u) { return String(u || '').split('#')[0].split('?')[0]; }
  function absBase(s) { return typeof s === 'string' && /^https?:\/\//i.test(s) ? s : ''; }   // REF(委任_33): 絶対URLのaudio_base(r2_only新記事=当該slugの本番R2)だけを「R2基準」とみなす。相対("../"等)・欠落は従来どおり=Pages相対
  function audioUrl(slug, lv) {
    var d = ART[slug], L = d && d.art && d.art.levels && d.art.levels[lv];
    if (d && d.dv && d.dv.levels[lv] && d.dv.levels[lv].main) {   // 委任_23: 版別の組=data_v.levels.<lv>.main(catalogの音声と同じ解決=記事dir基準)
      var vab = absBase(d.art && d.art.audio_base);   // REF: r2_only記事(記事jsonが絶対audio_base)の主音声は R2(audio_base基準)。既存記事(相対audio_base)は変更なし
      var vu = vab ? new URL(d.dv.levels[lv].main, vab) : new URL('../' + slug + '/' + d.dv.levels[lv].main, location.href);
      if (d.sha) vu.search = '?v=' + d.sha;
      return vu.href;
    }
    if (L && L.main) {
      var eu = new URL('../' + slug + '/enduser/', location.href), u = new URL(L.main, new URL(d.art.audio_base || '../', eu));
      if (d.sha) u.search = '?v=' + d.sha;   // 承継実装5: CDN新旧混在防止(任意)
      return u.href;
    }
    var i = lvInfo(slug, lv), iab = absBase((item(slug) || {}).audio_base);   // 暫定(記事未取得)=catalog行が絶対audio_base(r2_only)ならR2基準。無い行は従来どおり
    if (iab && i && i.main) return new URL(i.main, iab).href;
    return new URL('../' + slug + '/' + (i ? i.main : ''), location.href).href;
  }
  /* ---------- おまかせラジオの再生キュー(FINAL-UI-INTEGRATION 委任_02 ⑨ → 委任_09で新着の定義を確定。ユーザー原文2026-11-27 USER_03 ⑨ A案[APPROVED_FOR_PRODUCTION]) ----------
     「新着記事」=公開中(listed=byNew()=catalog items)の記事のうち、最新公開日に公開された記事すべて(件数・日数の上限なし。昨日が最新なら昨日、数日更新が無ければ最後の公開日)。
     再生順: (1)最新公開日の記事をランダム → (2)残りの公開中記事をランダム → (3)全記事を一巡した時点で停止。同一巡回内の重複なし。無料会員は提供しない(会員UI/native側の既存仕様。ここでは変更しない)。
     公開日=catalog既存の added_ts(UNIX秒。無ければ added[ISO8601]を解釈)をJST(UTC+9)の暦日に直したもの(同日の判定は日単位。時刻・端末のタイムゾーンは無関係)。
     日付が取れない記事は新着(最新日)に入れず(残り=第2段階)、最新日の決定にも使わない。乱数は OMK.rand、境界は OMK.newGroup で差し替え可(検証用)。 */
  function pubDay(x) {   // 公開日(JSTの暦日 'YYYY-MM-DD')。取れなければ ''
    var t = x && +x.added_ts;
    if (!(t > 0) && x && typeof x.added === 'string') { var p = Date.parse(x.added); t = p > 0 ? p / 1000 : 0; }
    if (!(t > 0) || !isFinite(t)) return '';
    return new Date(t * 1000 + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }
  function latestDaySlugs(sorted) {   // 新着順(byNew())の記事item配列 -> 最新公開日に公開された記事のslug配列
    var days = (sorted || []).map(function (x) { return { s: x && x.slug, d: pubDay(x) }; }).filter(function (r) { return r.s && r.d; }), latest = '';
    days.forEach(function (r) { if (r.d > latest) latest = r.d; });
    return days.filter(function (r) { return r.d === latest; }).map(function (r) { return r.s; });
  }
  var OMK = { rand: function () { return Math.random(); }, newGroup: latestDaySlugs };   // newGroup(新着順の記事item配列) -> 新着グループに入れる記事のslug配列
  function shuffleWith(a, rnd) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function buildOmakaseQueue(sorted, o) {   // sorted=新着順(byNew())の記事item配列。戻り値 {queue:[slug…](重複なし・全件), stage1:第1段階の件数, stage2:第2段階の件数}
    o = o || {}; var rnd = o.rand || OMK.rand, gf = o.newGroup || OMK.newGroup, seen = {}, all = [];
    sorted.forEach(function (x) { if (x && x.slug && !seen[x.slug]) { seen[x.slug] = 1; all.push(x.slug); } });
    var want = {}, ngl = [];
    (gf(sorted) || []).forEach(function (sl) { if (seen[sl] && !want[sl]) { want[sl] = 1; ngl.push(sl); } });   // 掲載中の記事だけ・重複なし
    var rest = all.filter(function (sl) { return !want[sl]; });
    return { queue: shuffleWith(ngl, rnd).concat(shuffleWith(rest, rnd)), stage1: ngl.length, stage2: rest.length };
  }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  var IC = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
    bars3: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="13" width="4" height="7" rx="1"/><rect x="10" y="9" width="4" height="11" rx="1"/><rect x="16" y="5" width="4" height="15" rx="1"/></svg>',
    bars4: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="14" width="3.5" height="6" rx="1"/><rect x="7.5" y="10" width="3.5" height="10" rx="1"/><rect x="13" y="7" width="3.5" height="13" rx="1"/><rect x="18.5" y="3" width="3.5" height="17" rx="1"/></svg>'
  };
  var LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><g fill="#1d4fd8"><rect x="3" y="12" width="3" height="8" rx="1.5"/><rect x="9" y="7" width="3" height="18" rx="1.5"/><rect x="15" y="3" width="3" height="26" rx="1.5"/><rect x="21" y="8" width="3" height="16" rx="1.5"/><rect x="27" y="13" width="3" height="6" rx="1.5"/></g></svg>';
  function toast(msg, ms) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, ms || 4200); }

  /* ---------- サムネ(画像が無い記事は代替グラデ) ---------- */
  function thumbUrl(it) {   // ECUI C-DEV2: サムネは catalog_auto の article.thumbnail(公開dir enduser/ の画像)。無ければ代替グラデ(プレースホルダ)
    var vi = it && VINFO[it.slug], t = (vi && vi.dv && vi.dv.thumb) || (it && it.thumbnail); if (!t || !t.file) return '';   /* U2 K4: data_v.thumbnail(新名file)を優先。無ければ従来 */
    return new URL('../' + it.slug + '/enduser/' + t.file + (t.sha256 ? '?v=' + String(t.sha256).slice(0, 12) : ''), location.href).href;
  }
  function cardSec(it, lv) {   // U2 K1: カード分数は data_v の total_sec(版の実長)から。無い/0は従来のtop-level値
    var vi = VINFO[it.slug], dl = vi && vi.dv && vi.dv.levels && vi.dv.levels[lv];
    var cl = it.levels && it.levels[lv];   // 持たないlevelでも落とさない(0分)
    return (dl && dl.total > 0) ? dl.total : ((cl && +cl.total_sec) || 0);
  }
  function thumbHtml(it, dur) {
    var h = 0; for (var i = 0; i < it.slug.length; i++) h = (h * 31 + it.slug.charCodeAt(i)) % 360;
    h = 205 + (h % 40);
    var u = thumbUrl(it);
    return '<div class="thumb" style="background:linear-gradient(135deg,hsl(' + h + ',72%,48%),hsl(' + (h + 14) + ',68%,20%))"><span class="fam">' + esc(it.family) + '</span>' + (it.approved === true || it.legacy === true ? '' : '<span class="k">仮</span>') +
      (u ? '<img src="' + u + '" alt="" loading="lazy" style="position:absolute;inset:0">' : '') +
      (dur ? '<span class="dur">' + Math.round(cardSec(it, effLv(it.slug)) / 60) + '分</span>' : '') + '</div>';
  }
  document.addEventListener('error', function (e) { var t = e.target; if (t && t.tagName === 'IMG' && t.closest('.thumb')) t.remove(); }, true);

  /* ---------- 学習記録(再生秒を端末内へ加算) ---------- */
  function dayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  var statAcc = 0, lastTickMs = 0;
  function statTick() {
    var n = Date.now();
    if (!A.paused && lastTickMs) { var dt = Math.min(1.2, (n - lastTickMs) / 1000); statAcc += dt; }
    lastTickMs = A.paused ? 0 : n;
    if (statAcc >= 5) statFlush();
  }
  function statFlush() {
    if (statAcc <= 0) return;
    var s = lsGet(K_STATS, { days: {} }); var k = dayKey(); s.days[k] = (s.days[k] || 0) + statAcc; statAcc = 0; lsSet(K_STATS, s);
  }
  function statsView() {
    statFlush();
    var s = lsGet(K_STATS, { days: {} }), d = s.days, now = new Date(), streak = 0, i, dt;
    for (i = 0; i < 400; i++) { dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); if ((d[dayKey(dt)] || 0) > 0) streak++; else if (i > 0) break; }
    var dow = (now.getDay() + 6) % 7, week = 0, tot = 0, k;
    for (i = 0; i <= dow; i++) { dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); week += d[dayKey(dt)] || 0; }
    for (k in d) tot += d[k];
    var tm = tot / 60;
    return { streak: streak, week: Math.round(week / 60), total: tm >= 60 ? { v: (tm / 60).toFixed(1), u: '時間' } : { v: Math.round(tm), u: '分' } };
  }

  /* ---------- 記事データ ---------- */
  function shaHex(buf) {   // 承継実装5: article.json の sha256(取得できない環境では空=?v=なし)
    if (!(window.crypto && crypto.subtle)) return Promise.resolve('');
    return crypto.subtle.digest('SHA-256', buf).then(function (h) { return Array.prototype.map.call(new Uint8Array(h), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }, function () { return ''; });
  }
  /* ---------- 記事の版(APP-ARTICLE-UPDATE-CONSISTENCY-01 委任_11。原文 docs/pm/delegation_log/2026-12-05_RELEASE-NO30-EXCLUDE-AND-ARTICLE-UPDATE-01_USER.md :26/:36/:51-59、2026-12-06 A案) ----------
     版 = article.json のsha256。「組」= article.json + sync_std/adv.json(同じ版)。iOS adapterの版層と同じ共通仕様: (1)組は検証が済んでから初めて使う(sync_sha256[H1]があれば全文照合、無ければ形検査+catalogのarticle_sha256と一致)
     (2)取得が不完全・検証NGなら旧い組を維持(旧が無い初回は読み込みエラー=混在させない) (3)再生中、または学習位置あり(>=1秒)の一時停止中は切替えず保留、離れた後(別記事を再生/再生終了)に反映
     (4)差替え済みか否かの確認は「記事を開く/一覧へ戻る/アプリ復帰/オンライン復帰」で行い、変更の無い記事は条件付き要求(304)だけで再取得しない (5)音声mp3は配信側で新path(IMPL_04 M-d)=組が指すmp3は常に同版。
     iOS/Android(native)は adapter が版を管理するためここは従来経路のまま(NATIVE_ART)。保存データ(localStorage)には触れない。更新通知UI・新しい配信機構は作らない。 */
  var NATIVE_ART = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  var ARTR = {}, ARTPEND = {}, ARTSWEEP_AT = {}, ARTCS = {}, ARTRETRY = {}, ARTCAT = null, ARTOLD = {}, ARTRELQ = {}, ARTRST = {};   // ARTOLD=slugごとの置換済み(退いた)版sha(巻き戻り拒否。委任_14 R1) / ARTRELQ=実行中の確認へ合流した「頭から」要求(R3) / ARTRST=「始めから」を選んだ記事(他レベルの保存位置で保持しない。R4)   // 確認中のpromise / 保留中の新しい組 / 一覧復帰時の確認の間引き / catalogが指すarticle_sha256(初回取得時)
  var ARTTMO = 20000;   // 版確認(差替え確認。記事を既に保持している時の再取得)の「応答ヘッダが届くまで」の上限。超えたら取得自体を中止する(中止しないとブラウザのHTTPキャッシュ上で同じURLの次の要求が待たされる。委任_17)。ヘッダ到着でtimerを止める=本文の受信中は打ち切らない。初回取得(記事を初めて開く=!ART)には掛けない(遅い回線で記事が開けなくなるため。委任_19 M1)
  /* ---------- 版の決定源(APP-ARTICLE-UPDATE-CONSISTENCY-01 委任_23。原文 docs/pm/delegation_log/2026-12-06_PM-USER-REPLY-1206C_USER.md:51-74 版別保存[APPROVED_FOR_PRODUCTION]、2026-12-07_PM-USER-REPLY-1207E_USER.md §3) ----------
     版別保存(配信側契約): <slug>/enduser/data/v/<sha16>/{article.json,sync_std.json,sync_adv.json}は不変。catalog itemのobject型`data_v`={v:1,article_sha256,levels:{<lv>:{main,total_sec?}}}。
     data_v のある記事は、版(sha)・音声pathを data_v 側から読み(旧来のarticle_sha256/levels.mainは旧クライアント用=参照しない)、取得したarticle.jsonのbytesそのもののsha256==data_v.article_sha256を必須とする
     (不一致・404は画面に出さず旧pathへも落とさない)。版の決定源は adoptCatalog(採用したcatalog)→VINFO の1箇所。catalog最上位`rev`(単調増加整数)は最後に採用したrev以上だけを採用する(古いcatalogによる版の逆行防止。
     戻しはcatalogが旧shaを指す新しいrevで成立する)。revの無いcatalogは従来どおり(rev無しは、revを採用した後は古いとして採用しない)。data_vの無い記事は従来経路(buildSet/acquireSet/ARTOLD)のまま。永続flagは持たない(メモリのみ)。 */
  var VINFO = {}, CATREV = -1;   // VINFO[slug]={sha:旧来article_sha256, dv: undefined(data_v無し)|null(data_vが不正=版を決められない)|{sha,levels:{lv:{main,total}}}}
  function revOf(c) { var r = c && c.rev; return (typeof r === 'number' && isFinite(r) && r >= 0 && Math.floor(r) === r) ? r : null; }
  function dvParse(row) {   // data_vの検査。key無し=undefined / 不正(object型でない・v!==1・sha不正)=null
    if (!row || !Object.prototype.hasOwnProperty.call(row, 'data_v')) return undefined;
    var d = row.data_v; if (d && typeof d === 'object' && !Array.isArray(d) && typeof d.v === 'number' && isFinite(d.v) && Math.floor(d.v) === d.v && d.v !== 1) return undefined;   /* 将来の版(v:2等)=この版のクライアントは解釈できない=従来pathで開く(旧版利用者が開けなくならない。全OS共通の契約。委任_25 D1) */
    if (!d || typeof d !== 'object' || Array.isArray(d) || d.v !== 1) return null;
    var s = String(d.article_sha256 || ''); if (!/^[0-9a-f]{64}$/.test(s)) return null;
    var lv = {}; if (d.levels && typeof d.levels === 'object') ['std', 'adv'].forEach(function (k) { var x = d.levels[k]; if (x && typeof x.main === 'string' && x.main) lv[k] = { main: x.main, total: +x.total_sec || 0 }; });
    var out = { sha: s, levels: lv };
    if (d.page === true) out.page = true;   /* U2 M-4: page/thumbnailは表示用の任意key。型不正はそのkeyだけ無視し、版決定(sha/levels)を巻き込まない */
    var t = d.thumbnail;
    if (t && typeof t === 'object' && !Array.isArray(t) && typeof t.file === 'string' && /^[A-Za-z0-9._-]+$/.test(t.file) && /^[0-9a-f]{64}$/.test(String(t.sha256 || ''))) out.thumb = { file: t.file, sha256: t.sha256 };
    return out;
  }
  function catRow(c, slug) {   // freshCatShaと同じ走査(一覧・一覧除外・復習専用のどの行でも。最初の一致)
    var row = null; if (c && typeof c === 'object') Object.keys(c).forEach(function (k) { if (Array.isArray(c[k])) c[k].forEach(function (x) { if (!row && x && x.slug === slug && (x.article_sha256 || x.data_v)) row = x; }); }); return row;
  }
  function catInfo(c, slug) { var r = catRow(c, slug); return r ? { sha: r.article_sha256 || '', dv: dvParse(r) } : null; }
  function adoptCatalog(c) {   // 版の決定に使ってよいcatalogか判定し、使えるならVINFOへ反映する(rev単調性)。使えない=古いcatalog
    var r = revOf(c);
    if (r === null ? CATREV >= 0 : r < CATREV) return false;
    if (r !== null) CATREV = r;
    try { var seen = {}; if (c && typeof c === 'object') Object.keys(c).forEach(function (k) { if (Array.isArray(c[k])) c[k].forEach(function (x) { if (x && typeof x.slug === 'string' && !seen[x.slug] && (x.article_sha256 || x.data_v)) { seen[x.slug] = 1; VINFO[x.slug] = { sha: x.article_sha256 || '', dv: dvParse(x) }; } }); }); } catch (e) { }
    return true;
  }
  function isVer(slug) { return !!(VINFO[slug] && VINFO[slug].dv !== undefined); }
  function fetchT(u, o, timed) {
    var ac = timed && typeof AbortController === 'function' ? new AbortController() : null, t = ac ? setTimeout(function () { ac.abort(); }, ARTTMO) : 0; o = o || {}; if (ac) o.signal = ac.signal;
    return fetch(u, o).then(function (r) { clearTimeout(t); return { r: r, t: 0 }; }, function (e) { clearTimeout(t); throw e; });
  }
  function fetchBuf(u, mode, timed) {
    return fetchT(u, mode ? { cache: mode } : {}, timed).then(function (x) {
      if (!x.r.ok) { clearTimeout(x.t); var e = new Error(u + ' (' + x.r.status + ')'); e.status = x.r.status; throw e; }
      return x.r.arrayBuffer().then(function (b) { clearTimeout(x.t); return b; }, function (er) { clearTimeout(x.t); throw er; });
    });
  }
  function syncShapeOk(L, j) {   // sync_sha256(H1)が無い記事の形検査(iOS adapterのsyncVerdict/partsVerdictと同じ観点)
    var ss = j && j.sentences, i;
    if (!Array.isArray(ss) || !ss.length) return false;
    if (L && typeof L.sentence_count === 'number' && ss.length !== L.sentence_count) return false;
    var last = 0; ss.forEach(function (x) { var e = Number(x && x.end); if (e > last) last = e; });
    if (L && typeof L.total_sec === 'number' && last > L.total_sec + 0.5) return false;
    var sids = [];
    ((L && L.parts) || []).forEach(function (p) { (p && p.paragraphs || []).forEach(function (pg) { (pg || []).forEach(function (x) { if (x && x.sid) sids.push(x.sid); }); }); });
    if (sids.length) { if (sids.length !== ss.length) return false; for (i = 0; i < ss.length; i++) if (!ss[i] || ss[i].sid !== sids[i]) return false; }
    return true;
  }
  function buildSet(slug, buf, hex, mode, strict) {   // article(取得済みbuf)+syncを取得し検証 -> {set, ok, why}。ok=falseは使わない
    var base = '../' + slug + '/enduser/data/', art;
    try { art = JSON.parse(new TextDecoder('utf-8').decode(buf)); } catch (e) { return Promise.reject(new Error('article.json is not valid JSON')); }
    var lvs = lvsOfArt(art);   // 持つlevelだけを取得・検証する(両方持つ記事は従来と同じ std→adv の2本)
    if (!lvs.length) return Promise.reject(new Error('article.json has no std/adv levels'));
    var q = hex ? '?v=' + hex : '';
    var timed = !!strict;   // strict=差替え確認(旧い組を保持中)だけヘッダ待ちの上限を掛ける。初回取得は掛けない(委任_19 M1)
    return Promise.all(lvs.map(function (lv) { return fetchBuf(base + 'sync_' + lv + '.json' + q, mode, timed); })).then(function (sb) {
      return Promise.all(sb.map(function (b, i) {
        var lv = lvs[i], L = art.levels[lv], j; try { j = JSON.parse(new TextDecoder('utf-8').decode(b)); } catch (e) { return { lv: lv, ok: false, why: 'sync-json', j: null }; }
        if (L && /^[0-9a-f]{64}$/.test(String(L.sync_sha256 || ''))) return shaHex(b).then(function (h) { return { lv: lv, j: j, full: true, ok: !h || h === L.sync_sha256, why: 'sync-sha' }; });
        return { lv: lv, j: j, full: false, ok: syncShapeOk(L, j), why: 'sync-shape' };
      }));
    }).then(function (ys) {
      var bad = ys.filter(function (y) { return !y.ok; })[0], allFull = ys.every(function (y) { return y.full; }), cs = ARTCS[slug];
      var needCat = !bad && !allFull && hex && (strict || (cs && hex !== cs));   // strict(差替え確認)=H1なしの組はcatalogの最新が同じ版を指す時だけ採用(委任_14 R1)   // H1で確認できない組は、catalogが指す版と一致する時だけ採用(旧article+新syncの合成を防ぐ)
      return (needCat ? freshCatSha(slug, timed).then(function (c2) { if (c2 && c2 === hex) { ARTCS[slug] = c2; return null; } return { why: 'article-stale-vs-catalog' }; }) : Promise.resolve(bad)).then(function (bad2) {   // 委任_12 W6: catalogが古いだけ(開きっぱなし等)なら再取得して一致を確認=恒常エラーにしない
        if (bad2) return { ok: false, why: bad2.why };
        cs = ARTCS[slug];
        var d = { art: art, sha: hex, sync: mkSync(lvs, ys.map(function (y) { return y.j; })), jaBy: mkJaBy(art, lvs) };
      if (hex && cs && hex !== cs) { ST.warn.push(slug); if (DEV) toast('元データが更新されています(' + slug + ')。同期のずれに注意'); else { try { console.warn('WUL article data differs from catalog (non-DEV: not shown to user)', slug); } catch (e) { } } }   // 既存: H1で全文確認できた組のみここへ来る(catalogが古い場合)
        return { ok: true, set: d };
      });
    });
  }
  function freshCatInfo(slug, timed) {   // catalog_auto.jsonを再取得(ブラウザcacheを迂回)し、採用できるcatalog(rev単調)ならこのslugの{sha,dv}を返す。5秒間は再取得しない。失敗・古いcatalog(rev小)は null(=確認できない)
    var n = Date.now();
    if (!ARTCAT || n - ARTCAT.at > 5000 || (timed && !ARTCAT.timed)) ARTCAT = { at: n, timed: !!timed, p: fetchT('data/catalog_auto.json?v=' + ((document.querySelector('meta[name="wut-build"]') || {}).content || 'dev'), { cache: 'no-cache' }, timed).then(function (x) { return x.r.ok ? x.r.json().then(function (j) { clearTimeout(x.t); return j; }) : (clearTimeout(x.t), null); }).catch(function () { return null; }).then(function (c) { return c && adoptCatalog(c) ? c : null; }) };
    return ARTCAT.p.then(function (c) { return c ? catInfo(c, slug) : null; });   // 一覧・一覧除外・復習専用のどの行でも(catRowsTotalと同じ走査。記事の解決関数itemとは別=一覧候補には使わない)
  }
  function freshCatSha(slug, timed) {   // 従来経路(data_vの無い記事)用: catalogが指すarticle_sha256。失敗は''(=一致を確認できない)
    return freshCatInfo(slug, timed).then(function (i) { return i ? i.sha : ''; });
  }
  /* 版別の組の取得(委任_23): 版別dirのarticle.json→sync_std/adv.json。article bytesのsha256==data_v.article_sha256(64桁)を必須とし、不一致・HTTPエラー(404含む)は{ok:false}=旧pathへ落とさない。
     404・不一致は1回だけキャッシュを迂回してやり直す。ネットワーク失敗(statusなし)は従来どおりreject(旧い組のまま/初回は読込エラー)。同じ版のdir内なのでsyncの版合わせにcatalog再確認は要らない(dirが不変=組)。 */
  function acquireVersioned(slug, dv, strict) {
    var dir = '../' + slug + '/enduser/data/v/' + dv.sha.slice(0, 16) + '/', timed = !!strict;
    function attempt(mode) {
      return fetchBuf(dir + 'article.json', mode, timed).then(function (buf) {
        return shaHex(buf).then(function (h) {
          if (!h || h !== dv.sha) return { ok: false, why: 'v-sha-mismatch' };
          var art; try { art = JSON.parse(new TextDecoder('utf-8').decode(buf)); } catch (e) { return { ok: false, why: 'v-article-json' }; }
          var lvs = lvsOfArt(art); if (!lvs.length) return { ok: false, why: 'v-article-levels' };   // 持つlevelだけを取得・検証(両方持つ記事は従来と同じ2本)
          var lvk = Object.keys(dv.levels || {}); for (var li = 0; li < lvk.length; li++) { var am = art.levels[lvk[li]]; if (!am || am.main !== dv.levels[lvk[li]].main) return { ok: false, why: 'v-main-mismatch' }; }   /* 委任_25 M1: data_vの音声path==版別article.jsonの同レベルmain。不一致=組と音声が別版の疑い=fail-closed */
          return Promise.all(lvs.map(function (lv) { return fetchBuf(dir + 'sync_' + lv + '.json', mode, timed); })).then(function (sb) {
            return Promise.all(sb.map(function (b, i) {
              var lv = lvs[i], L = art.levels[lv], j; try { j = JSON.parse(new TextDecoder('utf-8').decode(b)); } catch (e) { return { ok: false, why: 'v-sync-json' }; }
              if (L && /^[0-9a-f]{64}$/.test(String(L.sync_sha256 || ''))) return shaHex(b).then(function (hh) { return { j: j, ok: !hh || hh === L.sync_sha256, why: 'v-sync-sha' }; });
              return { j: j, ok: syncShapeOk(L, j), why: 'v-sync-shape' };
            })).then(function (ys) {
              var bad = ys.filter(function (y) { return !y.ok; })[0];
              if (bad) return { ok: false, why: bad.why };
              return { ok: true, set: { art: art, sha: dv.sha, dv: dv, sync: mkSync(lvs, ys.map(function (y) { return y.j; })), jaBy: mkJaBy(art, lvs) } };
            });
          });
        });
      }).catch(function (e) { if (e && e.status) return { ok: false, why: 'v-http-' + e.status }; throw e; });
    }
    return attempt(undefined).then(function (r1) { return r1.ok ? r1 : attempt('reload').then(function (r2) { return r2; }, function () { return r1; }); });
  }
  function decideVersioned(slug, d0, strict, bounded) {   // 版別記事の「どの版か」の決定(catalog最新→VINFO)→取得。d0=今保持している組(確認時)。-> {ok,set|same|why}。boundedは初回取得(catalog確認が遅くても記事を開けるよう4秒で打切り、既知のVINFOで進む)
    var cp = freshCatInfo(slug, strict), t = 0;
    if (bounded) cp = Promise.race([cp.catch(function () { return null; }), new Promise(function (res) { t = setTimeout(function () { res(null); }, 4000); })]).then(function (x) { clearTimeout(t); return x; });
    return cp.then(function (inf) {
      if (!inf) { if (d0) return { ok: false, why: 'catalog-unconfirmed' }; inf = VINFO[slug]; if (!inf) return { ok: false, why: 'catalog-unknown' }; }   // 確認時にcatalogが取れない/古い=旧い組のまま。初回はこれまでに採用したcatalogの版
      if (inf.dv === undefined) return d0 ? acquireSet(slug, function (hex) { return !!hex && hex === d0.sha; }, strict) : acquireSet(slug);   // catalogにdata_vが無い(版別記事でなくなった)=従来経路
      if (inf.dv === null) return { ok: false, why: 'data_v-invalid' };   // data_vが読めない=版を決められない(旧pathへ落とさない)
      if (d0 && inf.dv.sha === d0.sha) return { ok: true, same: true, hex: d0.sha };
      return acquireVersioned(slug, inf.dv, strict);
    });
  }
  function acquireSet(slug, validate, strict) {   // 取得+検証。検証NGならブラウザキャッシュを迂回して1回だけやり直す。-> {ok, set | why}。ネットワーク失敗は reject
    var base = '../' + slug + '/enduser/data/', attempt = function (mode) {
      return fetchBuf(base + 'article.json', mode, !!strict).then(function (buf) { return shaHex(buf).then(function (hex) { return validate && validate(hex) ? { ok: true, same: true, hex: hex } : buildSet(slug, buf, hex, mode, strict); }); });
    };
    return attempt('no-cache').then(function (r1) { return r1.ok ? r1 : attempt('reload').then(function (r2) { return r2; }, function () { return r1; }); });
  }
  function artHeld(slug) {   // 再生中、または学習位置ありの一時停止=この版を保持(iOS adapterのqueueHeldと同じ規則)。学習位置=今の音声の位置、または今のレベル/もう一方のレベルの保存位置(レベル切替で相手レベルが先頭待機になっても保持を落とさない。委任_12 e1)
    if (!(cur && cur.slug === slug && A.src && !A.ended)) return false;
    if (!A.paused) return true;
    return (A.currentTime || 0) >= 1 || (!ARTRST[slug] && (savedPos(slug, 'std') >= 1 || savedPos(slug, 'adv') >= 1));   // 「始めから」を選んだ記事は、今の音声が1秒に達するまで他レベルの保存位置では保持しない(R4。保存位置自体は消さない)
  }
  function swapArt(slug, set) {   // 保持中でない時だけ。画面・音声を同じ新しい組へ揃える(再生位置は音声が別pathの時のみ reconcileAudio が引継ぐ)
    var old = ART[slug]; delete ARTPEND[slug];
    if (old && old.sha && old.sha !== set.sha) (ARTOLD[slug] = ARTOLD[slug] || {})[old.sha] = 1;   // 退いた版は記録=エッジの古いcopyから戻さない(R1)
    ART[slug] = set; alignSaved(slug, old);   // 保存位置を新版の文頭へ(R6)
    reconcileAudio(slug);
    if (route.name === 'player' && route.arg === slug) { renderContent(); updatePlayerUI(); }
  }
  function sweepArt() { Object.keys(ARTPEND).forEach(function (sl) { if (!artHeld(sl)) swapArt(sl, ARTPEND[sl]); }); }   // 保留中の新しい組を、保持が解けた記事から反映
  function refreshArt(slug, rel) {   // 差替え確認: articleのsha256が変わっていれば新しい組を取得・検証し、保持中でなければ切替え。失敗・NGなら旧い組のまま
    if (NATIVE_ART || !ART[slug]) return Promise.resolve();
    if (ARTR[slug]) { if (rel) ARTRELQ[slug] = true; return ARTR[slug]; }   // 実行中の確認へ合流しても「頭から」要求は失わない(R3)
    var d0 = ART[slug];
    ARTR[slug] = ((d0.dv || isVer(slug)) ? decideVersioned(slug, d0, true, false) : acquireSet(slug, function (hex) { return !!hex && hex === d0.sha; }, true)).then(function (r) {   // 委任_23: data_vのある記事はcatalog(rev単調)が決めた版の版別dirから取得(旧pathへ落とさない)。無い記事は従来どおり   // 版確認の各取得は20秒で打切る(fetchBuf)=応答しない確認でARTRが残り続けず次の契機で再確認できる(委任_17)
      if (!r || !r.ok) return;
      if (r.same) { if (ART[slug] === d0) delete ARTPEND[slug]; return; }   // 公開側が保持中の版へ戻した=保留中の別版は破棄(保持解除後に反映されない。委任_17 N4)
      if (!r.set.dv && ARTOLD[slug] && ARTOLD[slug][r.set.sha]) return;   // 版別の組はARTOLDで拒否しない(戻し=catalogが旧版を指す新しいrevで成立。逆行防止はrev単調性が担う)   // R1: 既に置き換えた(退いた)旧版が返ってきた=エッジの古いcopy。採用しない(旧article+新syncの合成を作らない)
      var relNow = rel || ARTRELQ[slug];
      if (artHeld(slug) && !(relNow && (A.currentTime || 0) < 1)) { ARTPEND[slug] = r.set; return; }   // relNow=利用者が頭から再生し直した直後(位置<1秒=iOSの閾値と同じ。委任_14 R5)は保持しない
      swapArt(slug, r.set);
    }, function () { /* 取得失敗(通信不良等)は旧い組のまま。次の契機で再確認 */ }).then(function () { delete ARTR[slug]; delete ARTRELQ[slug]; });
    return ARTR[slug];
  }
  function refreshAllArt(why) {   // 一覧へ戻った時(20秒間引き)・アプリ復帰/オンライン復帰/bfcache復帰(3秒間引き。契機ごとに独立): 読込済みの記事を確認。保留中の新しい組の反映(sweepArt)は間引かない
    if (NATIVE_ART) return; sweepArt();
    var n = Date.now(), gap = why === 'list' ? 20000 : 3000; if (n - (ARTSWEEP_AT[why] || 0) < gap) return; ARTSWEEP_AT[why] = n;
    Object.keys(ART).forEach(function (sl) { refreshArt(sl); });
  }
  function armArtRetry(slug) {   // 初回(旧い組が無い)で版が揃わなかった時: 短い間隔で自動再確認(2秒・6秒・15秒後の最大3回=有限)。開いている記事/再生中の記事だけ。成功したら画面と音声を同じ新しい組へ揃える
    var st = ARTRETRY[slug] || (ARTRETRY[slug] = { n: 0, t: 0 }), gaps = [2000, 6000, 15000];
    if (st.t || st.n >= gaps.length || NATIVE_ART || ART[slug]) return;
    if (!((route.name === 'player' && route.arg === slug) || (cur && cur.slug === slug))) return;
    st.t = setTimeout(function () {
      st.t = 0; st.n++;
      if (ART[slug] || !((route.name === 'player' && route.arg === slug) || (cur && cur.slug === slug))) return;
      ensureArt(slug).then(function () { delete ARTRETRY[slug]; reconcileAudio(slug); if (route.name === 'player' && route.arg === slug) { renderContent(); updatePlayerUI(); } refresh(true); }, function (e) {
        if (route.name === 'player' && route.arg === slug && !(e && e.unverified) && !ART[slug]) { var c = $('pcontent'); if (c) c.innerHTML = '<div class="empty">読み込みエラー: ' + esc(e.message) + '</div>'; }
      });
    }, gaps[st.n]);
  }
  function ensureArt(slug, o) {   // 真値は article.json。sync_*.json は article の sha を ?v= に付けて取得し、組として検証する(上記)。o.use=記事を開く/再生する時の差替え確認
    if (ARTP[slug]) { if (!NATIVE_ART && o && o.use && ART[slug]) { var p0 = ARTP[slug]; return refreshArt(slug, o.rel).then(function () { return ART[slug] || p0; }); } return ARTP[slug]; }
    var base = '../' + slug + '/enduser/data/', it = itemForReview(slug);
    ARTCS[slug] = it && it.article_sha256;
    if (NATIVE_ART) {   // 従来経路(adapterが版・組を管理する)
      ARTP[slug] = fetch(base + 'article.json').then(function (r) { if (!r.ok) { var e = new Error('article.json ' + r.status); e.status = r.status; throw e; } return r.arrayBuffer(); }).then(function (buf) {
        return shaHex(buf).then(function (hex) {
          var q = hex ? '?v=' + hex : '';
          var art = JSON.parse(new TextDecoder('utf-8').decode(buf)), lvs = lvsOfArt(art);   // 持つlevelだけを取得(両方持つ記事は従来と同じ std→adv の2本)
          if (!lvs.length) throw new Error('article.json has no std/adv levels');
          return Promise.all(lvs.map(function (lv) { return fetchJson(base + 'sync_' + lv + '.json' + q); })).then(function (sy) {
            var d = { art: art, sha: hex, sync: mkSync(lvs, sy), jaBy: mkJaBy(art, lvs) };
            ART[slug] = d;
            if (hex && it && it.article_sha256 && hex !== it.article_sha256 && !(VINFO[slug] && VINFO[slug].dv)) { ST.warn.push(slug);   /* U2 K2: data_v版の記事は版別が正=旧top-level shaとの差は警告しない */ if (DEV) toast('元データが更新されています(' + slug + ')。同期のずれに注意'); else { try { console.warn('WUL article data differs from catalog (non-DEV: not shown to user)', slug); } catch (e) { } } }
            return d;
          });
        });
      }).catch(function (e) { delete ARTP[slug]; throw e; });
      return ARTP[slug];
    }
    if (o && o.use && ARTRETRY[slug] && !ARTRETRY[slug].t) delete ARTRETRY[slug];   // 利用者の新しい操作=再確認の回数を数え直す
    ARTP[slug] = (isVer(slug) ? decideVersioned(slug, null, false, true) : acquireSet(slug)).then(function (r) {
      if (!r.ok) { var e = new Error('記事データの版が揃っていません。自動で再確認します(直らない時は少し待ってからもう一度開いてください)'); e.status = 0; e.unverified = r.why; armArtRetry(slug); throw e; }   // 混在した組を表示しない(旧い組が無い初回のみ)
      ART[slug] = r.set; alignSaved(slug, null); return r.set;   // 続きの位置が別の版で保存されていれば新版の文頭へ(R6)
    }).catch(function (e) { delete ARTP[slug]; throw e; });   // WUR 02e: 失敗を恒久キャッシュしない(中断された取得の後でも再試行できる)
    return ARTP[slug];
  }
  function normSync(j) { return (j.sentences || []).map(function (s) { return { sid: s.sid, start: +s.start, end: +s.end }; }).sort(function (a, b) { return a.start - b.start; }); }
  function jaIndex(L) {   // ja_align(既存)があるパートだけ、英文sid→対応する日本語を引けるようにする。無ければ英文のみ
    var by = {};
    L.parts.forEach(function (p) {
      (p.ja_align || []).forEach(function (g) {
        if (!g.ja || !p.ja || p.ja[g.ja[0]] == null) return;
        var txt = p.ja[g.ja[0]].substring(g.ja[1], g.ja[2]);
        (g.sids || []).forEach(function (s) { by[s] = txt; });
      });
    });
    return by;
  }

  /* ---------- 再生位置(A-8: レベル別に独立して端末内保存。他レベルへ転送しない=旧P1/P3写像は廃止) ---------- */
  var K_POS = 'wul01a.pos';
  function lsObj(k) { var v = lsGet(k, {}); return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }   // 保存値が想定外の型(数値/文字列/配列等)でも例外にしない(委任_17)。想定外なら空として扱い、次の保存で正しい形へ戻る
  var lastPosSave = 0, follow = true, units = [], activeUnit = null, PWI = [];
  function posKey(slug, lv) { return slug + '|' + lv; }
  function savedPos(slug, lv) {
    var t = Number(lsObj(K_POS)[posKey(slug, lv)]) || 0, tot = lvTotal(slug, lv);
    return (t > 1 && (!tot || t < tot - 3)) ? t : 0;
  }
  function savePos(slug, lv, t) {
    var m = lsObj(K_POS); m[posKey(slug, lv)] = Math.max(0, Math.round(t * 10) / 10); lsSet(K_POS, m);   // wul01a.pos は {slug|lv: 秒} のまま(iOS adapterが同じ形式で読み書きする)
    var d = ART[slug]; if (!NATIVE_ART && d && d.sha) { var v = lsObj(K_POSV); v[posKey(slug, lv)] = d.sha; lsSet(K_POSV, v); }   // 委任_14 R6: 位置を保存した時の版は別key(版なしの既存データも読める)
  }
  var K_POSV = 'wul01a.posv', ALIGNED = {};
  function alignPos(sync, oldSync, t) {   // 新版syncでの文頭へ。旧syncを知っていれば「旧版でtを含む文(sid)の新版での文頭(文頭の時刻が変わっていない=同じ区間の更新なら位置は不変)」、知らなければ「新版でt以前の最後の文頭」。最初の文より前(導入部)は不変
    var i, j;
    if (!sync || !sync.length) return t;
    if (oldSync && oldSync.length) { for (i = 0; i < oldSync.length; i++) if (t >= oldSync[i].start && t < oldSync[i].end) { for (j = 0; j < sync.length; j++) if (sync[j].sid === oldSync[i].sid) return Math.abs(sync[j].start - oldSync[i].start) < 0.05 ? t : sync[j].start; break; } }
    var best = null; for (j = 0; j < sync.length; j++) if (sync[j].start <= t) best = sync[j];
    return best ? best.start : t;
  }
  function alignSaved(slug, old) {   // 版が替わった記事の保存位置(両レベル)を新版の文頭へ合わせる(上限=尺-3秒)。版なしの既存位置は「今まで使っていた版(old)」のものとして扱い、old不明(新しいセッション)なら変更しない。位置の値は消さない
    var d = ART[slug]; if (NATIVE_ART || !d || !d.sha) return;
    var m = lsObj(K_POS), v = lsObj(K_POSV), ch = false;
    ['std', 'adv'].forEach(function (lv) {
      var k = posKey(slug, lv), t = Number(m[k]) || 0; if (!(t > 1)) return;
      var pv = v[k] || (old && old.sha) || ''; if (!pv || pv === d.sha) return;
      var tot = lvTotal(slug, lv), a = alignPos(d.sync[lv], old && old.sha === pv ? old.sync[lv] : null, t);
      if (tot) a = Math.min(a, Math.floor((tot - 3) * 10 - 1e-6) / 10);   // 上限=尺-3秒の直下(0.1秒丸め後もsavedPosの「t < 尺-3」を満たす=上限位置が0扱いにならない。委任_17 N3)
      m[k] = Math.max(0, Math.round(a * 10) / 10); v[k] = d.sha; ch = true; ALIGNED[k] = m[k];   // ALIGNED=実際に合わせ直したkeyと値(startPlayが「合わせ直した時だけ」シークする。委任_17 N1)
    });
    if (ch) { lsSet(K_POS, m); lsSet(K_POSV, v); }
  }
  function persistPos(force) {   // 読込完了済みの現在音声だけ保存(src切替直後の0秒を誤って保存しない)
    if (!cur || !cur.loaded || A.seeking || (!NATIVE_ART && cur.seekPend)) return;   // seekPend=続き位置(>1秒)へのシークが未完了の間は保存しない(loadedmetadataのtickが開始位置を0で上書きする窓の是正。委任_18。native=adapterのmirrorPosが保存するため対象外)
    var n = Date.now(); if (!force && n - lastPosSave < 1500) return; lastPosSave = n;
    savePos(cur.slug, cur.level, A.currentTime || 0);
  }

  /* ---------- 再生 ---------- */
  function playNow() { var p = A.play(); if (p && p.catch) p.catch(function (e) { if (e.name !== 'AbortError') console.warn('play()', e.name); }); }
  function onMeta(fn) { if (A.readyState >= 1) fn(); else A.addEventListener('loadedmetadata', function h() { A.removeEventListener('loadedmetadata', h); fn(); }); }
  function setRate() { A.defaultPlaybackRate = ST.rate; A.playbackRate = ST.rate; }
  A.addEventListener('loadedmetadata', function () { if (cur) { cur.loaded = true; chkDur(); } });
  function chkDur() {   // 委任_12 W9: 組の主音声の実長と記事の total_sec が大きく違えば内部診断のみ(利用者表示・挙動変更なし)。配信側の新path規則(M-d)が破られた時の安価な検知
    if (NATIVE_ART || !cur || A.readyState < 1) return;
    try { var i = lvInfo(cur.slug, cur.level), du = A.duration, key = cur.slug + '|' + cur.level; if ((ST.durWarn || []).indexOf(key) >= 0) return; if (i && i.src === 'article' && i.total && isFinite(du) && du > 0 && Math.abs(du - i.total) > 5) { (ST.durWarn = ST.durWarn || []).push(key); console.warn('WUL audio duration differs from article total_sec (non-DEV: not shown to user)', cur.slug, cur.level, Math.round(du), i.total); } } catch (e) { }
  }
  function startPlay(slug, o) {   // クリックのイベント内で同期的に src設定+play(iOS対策)。再生レベルは常に選択中レベル
    o = o || {};
    var it = item(slug); if (!it) return;
    var lv = effLv(slug), url = audioUrl(slug, lv);   // 選択中レベルをその記事が持たない時だけ、持つ方のlevelで再生(両方持つ記事は従来どおり選択中レベル)
    if (cur && cur.loaded && (cur.slug !== slug || cur.level !== lv)) persistPos(true);   // 切替前に元の記事/レベルの位置を保存
    delete ARTRST[slug]; delete ALIGNED[posKey(slug, lv)];
    var same = stripQ(A.src) === stripQ(url) && !A.error;   // 音声エラー(metadataが来ない)の音声は「同じ」とせず読み込み直す(再生し直しで位置が保存される。委任_19)
    // 開始位置: 明示指定 > (同じ音声が読込済みならそのまま) > このレベル専用の保存位置(無ければ先頭)
    var at = o.at != null ? o.at : (same ? null : savedPos(slug, lv));
    if (same && A.readyState < 1 && o.at == null && cur && cur.slug === slug && cur.level === lv && cur.startAt != null) at = cur.startAt;   // 同じ音声の読込中(metadata前)の再入=直前のcurの開始位置(startAt/seekPend)を引き継ぐ(開始位置のシークと保存抑止を失わない。委任_19 R2)
    cur = { slug: slug, level: lv, queue: o.queue || null, qi: o.qi || 0, loaded: same && A.readyState >= 1, startAt: at, playReq: true };
    cur.seekPend = at != null && at > 1;   // 開始位置シーク完了までpersistPosは保存しない(委任_18。native anchor app-cur-notifyのcur literalは不変)
    activeUnit = null; follow = true; stopItemAudio(); clearManual('resume');
    if (!same) { pfMainYield(url); A.src = url; A.load(); }
    setRate();
    if (at != null) { var cc = cur; onMeta(function () { A.currentTime = cc.startAt != null ? cc.startAt : at; cc.seekPend = false; }); }   // metadata後の最終位置はstartAt(取得完了後に文頭へ合わせ直されていればその値。委任_17 N2)
    playNow();
    var rel = (at != null ? at : (A.currentTime || 0)) < 1, c0 = cur, at0 = at;   // 頭から(位置<1秒=iOSと同じ閾値)の再生開始は保持しない=新しい組があれば反映(委任_12 M2 e / 委任_14 R5)
    ensureArt(slug, { use: true, rel: rel }).then(function () {
      if (rel && ARTPEND[slug] && cur === c0 && (A.currentTime || 0) < 1) swapArt(slug, ARTPEND[slug]);   // 合流後に保留へ回った場合も、頭からの開始なら反映(R3)
      if (!NATIVE_ART && o.at == null && at0 != null && cur === c0 && c0.level === lv) {   // 続き再生で版が替わっていた=実際に文頭へ合わせ直された時だけ、その位置から(R6)。保存位置が進んだだけ(版は同じ)では動かさない(委任_17 N1)
        var pk = posKey(slug, lv), al = ALIGNED[pk]; delete ALIGNED[pk];
        if (al != null && c0.startAt === at0) { c0.startAt = al; if (A.readyState >= 1 && Math.abs((A.currentTime || 0) - at0) < 3) A.currentTime = al; }   // metadata前ならonMetaがstartAtを読む(N2)
      }
      reconcileAudio(slug); refresh(true);
    }, function () { /* 取得失敗(遷移で中断された等)は握りつぶさず、次回の ensureArt で再試行できる(下記 delete ARTP) */ });
    sweepArt();   // 他の記事の保留中の新しい組は、この再生開始で保持が解けたものから反映
    refresh(true);
  }
  function reconcileAudio(slug) {   // 記事取得後: 暫定(catalog)の音声が article の音声と違えば差し替える(位置・再生状態を引継ぐ)。?v=だけの差は再読込しない
    if (!cur || cur.slug !== slug || !A.src) return;
    chkDur();   // 記事の値が確定した時点でも実長を照合(暫定音声で既にmetadata済みの場合)
    var want = audioUrl(slug, cur.level);
    if (stripQ(want) === stripQ(A.src)) return;
    var wasPlaying = !A.paused || (!!A.error && cur.playReq), at = cur.loaded ? (A.currentTime || 0) : (cur.startAt != null ? cur.startAt : savedPos(slug, cur.level)), c = cur;
    c.loaded = false; pfMainYield(want); A.src = want; A.load(); setRate();
    c.seekPend = at > 1; onMeta(function () { if (cur === c) { A.currentTime = at; c.loaded = true; } c.seekPend = false; });
    if (wasPlaying) playNow();
  }
  function playFrom(slug, t) {   // 「ここから再生」: 選択位置(表示中レベルの正しい位置)から通常再生。以降も継続
    follow = true; lastUserScroll = 0; stopItemAudio(); clearManual('resume');
    if (isCur(slug) && cur.level === effLv(slug)) { cur.seekPend = false; cur.startAt = t; A.currentTime = t; playNow(); tick(); }   // startAt=利用者が選んだ位置(取得後の文頭合わせ直しが上書きしない。委任_19 R3)
    else startPlay(slug, { at: t });
  }
  function playFromStart(slug) {   // 「始めから聞く」(WEBAPP-PLAY-FROM-START-BUTTON-01・DEV): 既存のplayFrom/startPlayと同じ再生制御で現在記事・現在レベルを0:00から。保存位置より優先・速度/字幕は不変
    follow = true; lastUserScroll = 0; solo = null; stopItemAudio(); clearManual('resume');
    if (isCur(slug) && cur.level === effLv(slug)) {
      if (!NATIVE_ART) { ARTRST[slug] = true; if (ARTPEND[slug]) swapArt(slug, ARTPEND[slug]); else refreshArt(slug, true).then(function () { if (ARTPEND[slug] && isCur(slug) && (A.currentTime || 0) < 1) swapArt(slug, ARTPEND[slug]); }); }   // 「始めから聞く」は保持の解除契機(原文:36/:55・iOS adapterと同規則)。保留中の新しい組があれば先に反映し、無ければ確認して頭から再生中のうちに反映
      cur.startAt = 0; cur.seekPend = false; savePos(slug, cur.level, 0);
      if (A.readyState >= 1) A.currentTime = 0; else onMeta(function () { A.currentTime = 0; });
      playNow(); tick();
    } else { startPlay(slug, { at: 0 }); if (!NATIVE_ART) ARTRST[slug] = true; }
  }
  function isCur(slug) { return !!(cur && cur.slug === slug && A.src); }
  function togglePlay() { solo = null; if (A.paused) { stopItemAudio(); clearManual('resume'); playNow(); } else A.pause(); }
  function nextInQueue() {
    if (!cur || !cur.queue) return false;
    var n = cur.qi + 1;
    while (n < cur.queue.length && !item(cur.queue[n])) n++;   // W13 ②: 記事として解決できない(review_only・非掲載で消えた等)slugはキューから飛ばす
    if (n >= cur.queue.length) { return false; }
    var prev = cur.slug, wasHere = route.name === 'player' && route.arg === prev;
    startPlay(cur.queue[n], { queue: cur.queue, qi: n, at: 0 });
    if (wasHere) location.hash = '#/player/' + cur.queue[n];   // 視聴ページで聴いていた場合は次の記事の視聴ページへ追従
    toast('連続再生: 次は「' + ((item(cur.queue[n]) || {}).title_ja || '') + '」(' + LV[effLv(cur.queue[n])] + ')');
    return true;
  }
  A.addEventListener('ended', function () { if (cur) savePos(cur.slug, cur.level, 0); if (!nextInQueue()) { sweepArt(); refresh(); } });

  function setLevel(next) {   // A-8: StandardとAdvancedは独立した音声。位置を転送せず、切替で自動再生もしない
    if (next === ST.level) { if (ST.lvTemp) { ST.lvTemp = false; lsSet(K_LEVEL, next); } return Promise.resolve(); }   // 旧URL ?lv= の一時レベルと同じ値を利用者が明示選択した場合は、その選択を端末保存する
    ST.lvTemp = false;
    if (cur && cur.loaded) persistPos(true);   // 切替前のレベルの位置を、そのレベル用に保存
    ST.level = next; lsSet(K_LEVEL, next); clearManual('level'); if (cur) delete ARTRST[cur.slug];   // レベル切替=もう一方のレベルの続きへ戻る(保持規則を元に戻す)
    var p = Promise.resolve();
    if (cur && A.src && cur.level !== next && hasLv(cur.slug, next)) {   // 再生中の記事がnextを持たない(片方だけの記事)時は、その記事は持つlevelのまま   // 読込済みの音声がある場合: 一時停止し、相手レベルの「保存位置(無ければ先頭)」で待機
      var c = cur, at = savedPos(c.slug, next), was = !A.paused;
      A.pause(); c.level = next; c.loaded = false; c.seekPend = at > 1; activeUnit = null;
      pfMainYield(audioUrl(c.slug, next)); A.src = audioUrl(c.slug, next); A.load(); setRate();
      p = new Promise(function (resolve) {
        onMeta(function () {
          if (cur === c) { A.currentTime = at; c.loaded = true; } c.seekPend = false;
          toast(LV[next] + 'に切り替えました。' + (at > 1 ? '前回の続き(' + fmt(at) + ')から' : '先頭から') + '、再生ボタンで再生します' + (was ? '(再生を一時停止しました)' : ''));
          refresh(true); resolve();
        });
      });
    }
    rerender();
    return p;
  }

  /* ---------- 描画: 共通部品 ---------- */
  function lvSeg(id, small, slug) {   // slug指定(記事ページ)=その記事が持たないlevelのボタンは選べない(disabled)
    var have = slug ? lvsOf(slug) : null, on = slug ? effLv(slug) : ST.level;
    return '<div class="lvseg' + (small ? ' sm' : '') + '" id="' + id + '" role="group" aria-label="レベル選択">' +
      ['std', 'adv'].map(function (k) { var off = have && have.length && have.indexOf(k) < 0; return '<button type="button" data-lv="' + k + '" aria-pressed="' + (on === k) + '"' + (off ? ' disabled aria-disabled="true" title="この記事にはありません"' : '') + '>' + (k === 'std' ? IC.bars3 : IC.bars4) + LV[k] + '</button>'; }).join('') + '</div>';
  }
  function topBar(o) {
    o = o || {};
    return '<div class="top"><div class="side">' + (o.back ? '<button class="iconbtn backbtn" data-back aria-label="戻る"><span class="ba" aria-hidden="true">&#8249;</span><span class="bl">戻る</span></button>' : '') + '</div><div class="logo">' + LOGO + '<b>eigo-radio</b></div><div class="side"><button class="iconbtn q" id="helpbtn" aria-label="使い方(チュートリアル)を表示">?</button></div></div>';
  }
  function chips(it) {
    return '<div class="chips"><span class="chip">' + esc(it.genres[0]) + '</span><span class="chip lv' + (effLv(it.slug) === 'adv' ? 'adv' : '') + '" data-lvchip="' + esc(it.slug) + '">' + lvChipText(it.slug) + '</span></div>';
  }
  /* ---------- お気に入り(♡) USER-TEST-FEEDBACK ⑤基本機能(2026-11-25 ユーザー決定): 端末内保存のみ(新キー wut01.fav.v1 = {schema:1, items:[{slug, addedAt}]}、順序=追加順)。
     サーバー送信・集計・端末間同期はしない。復習帳(wut01.review.v1)・保存表現(wut01.saved)とは別キーで既存データに触れない。
     破損データ(JSON不正・schema違い・items不正・重複・slug型違い)は読取時に無害化し画面を壊さない(元データは次の登録/解除まで書き換えない)。書込不可(private mode等)は登録状態を変えずtoast。 */
  function favSanitize(raw) {
    var out = [], seen = {};
    try {
      var o = (typeof raw === 'string') ? JSON.parse(raw) : raw;
      if (o && typeof o === 'object' && o.schema === 1 && Array.isArray(o.items)) o.items.forEach(function (x) {
        if (x && typeof x === 'object' && typeof x.slug === 'string' && x.slug && !seen[x.slug]) { seen[x.slug] = 1; out.push({ slug: x.slug, addedAt: (typeof x.addedAt === 'number' && isFinite(x.addedAt)) ? x.addedAt : 0 }); }
      });
    } catch (e) { out = []; }
    return out;
  }
  function favRead() { var raw = null; try { raw = localStorage.getItem(K_FAV); } catch (e) { raw = null; } return raw == null ? [] : favSanitize(raw); }
  var FAV = favRead();
  function isFav(slug) { return FAV.some(function (x) { return x.slug === slug; }); }
  function favLabel(title, on) { return title + ' をお気に入り' + (on ? 'から外す' : 'に登録'); }
  function favSync() {   // 画面上の全♡を現在の状態へ(再描画なし)
    Array.prototype.forEach.call(document.querySelectorAll('[data-fav]'), function (b) {
      var on = isFav(b.getAttribute('data-fav')); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.setAttribute('aria-label', favLabel(b.getAttribute('data-ttl') || '', on));
    });
  }
  function favToggle(slug) {   // -> true=保存できた / false=保存できず(状態は変えない)
    var cur0 = favRead(), had = cur0.some(function (x) { return x.slug === slug; });   // 他タブの変更を取り込んでから更新(読取→更新→書込)
    var next = had ? cur0.filter(function (x) { return x.slug !== slug; }) : cur0.concat([{ slug: slug, addedAt: Date.now() }]);
    try { localStorage.setItem(K_FAV, JSON.stringify({ schema: 1, items: next })); } catch (e) { return false; }
    FAV = next; favSync(); return true;
  }
  var FAV_HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.4 5 6.6 5c1.9 0 3.5 1 5.4 3 1.9-2 3.5-3 5.4-3 3.2 0 5.1 3 3.9 6.3-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
  window.addEventListener('storage', function (e) { if (e.key === K_FAV || e.key === null) { FAV = favRead(); favSync(); } });   // 他タブでの登録/解除を反映
  function cardHtml(it, queueName) {   // A案(2026-11-25ユーザー正式採用): 上段=サムネ・題名/チップ・右列(♡が上・再生が下)、下段=概要を全幅・全文表示
    var on = isCur(it.slug) && !A.paused, fv = isFav(it.slug);
    return '<article class="card' + (isCur(it.slug) ? ' now' : '') + '" data-open="' + it.slug + '" data-q="' + (queueName || '') + '" tabindex="0">' +
      '<div class="cgrid">' + thumbHtml(it, true) + '<div class="cmain"><h4>' + esc(it.title_ja) + '</h4>' + chips(it) + '</div>' +
      '<div class="acts"><button type="button" class="cardfav" data-fav="' + it.slug + '" data-ttl="' + esc(it.title_ja) + '" aria-pressed="' + (fv ? 'true' : 'false') + '" aria-label="' + esc(favLabel(it.title_ja, fv)) + '">' + FAV_HEART + '</button>' +
      '<button type="button" class="cardplay' + (on ? ' on' : '') + '" data-play="' + it.slug + '" data-q="' + (queueName || '') + '" aria-label="' + esc(it.title_ja) + ' を' + LV[effLv(it.slug)] + 'で' + (on ? '一時停止' : '再生') + '">' + (on ? IC.pause : IC.play) + '</button></div>' +
      '<p class="sum">' + esc(it.summary_ja) + '</p></div></article>';
  }
  function safeCard(it, q) {   // 1件の描画失敗はその記事だけ「表示できません」にして、一覧全体は出す(失敗は記録)
    try { return cardHtml(it, q); } catch (e) {
      var k = (it && typeof it.slug === 'string' && it.slug) || '?'; BAD[k] = { reason: 'render-error: ' + String(e && e.message || e).slice(0, 80), title: (it && typeof it.title_ja === 'string') ? it.title_ja : '' };
      try { console.warn('WUL card render failed (this article only)', k, e); } catch (e2) { }
      return '<article class="card" data-bad-card="' + esc(k) + '"><div class="cmain"><h4>' + esc((it && it.title_ja) || k) + '</h4><p class="sum">この記事は表示できません(データの不整合)</p></div></article>';
    }
  }
  function byNew() { return catItems().sort(function (a, b) { return (b.added_ts - a.added_ts) || (a.slug < b.slug ? -1 : 1); }); }

  /* ---------- 画面: ホーム ---------- */
  function viewHome() {
    var s = statsView(), items = byNew();
    return topBar() +
      lvSeg('lvseg-home') + '<p class="lvnote">選んだレベルで、このアプリのすべての再生ボタンが再生されます(現在: <b data-lvname>' + LV[ST.level] + '</b>)</p>' +
      '<div class="stats" id="stats"><div class="stat"><small>連続学習</small><b>' + s.streak + '<i>日</i></b></div><div class="stat"><small>今週</small><b>' + s.week + '<i>分</i></b></div><div class="stat"><small>累計</small><b>' + s.total.v + '<i>' + s.total.u + '</i></b></div></div>' +
      '<section class="omakase" id="omakase"><span class="pill">おまかせラジオ</span><p>新着記事からランダムに連続再生</p>' +
      '<button type="button" class="bigbtn" id="omakase-btn" data-omakase>' + IC.play + '<span><span data-lvname2>' + LV[ST.level] + '</span>で再生</span></button></section>' +
      '<div class="sh"><h3>新着エピソード</h3><a href="#/list?g=all">すべて見る &#8250;</a></div>' +
      '<div class="cards">' + items.map(function (it) { return safeCard(it, 'home'); }).join('') + '</div>' + badItemsHtml();
  }
  /* ---------- 画面: 記事を探す ---------- */
  function genreCount(g) { return catItems().filter(function (x) { return x.genres.indexOf(g) >= 0; }).length; }
  function viewSearch() {
    return topBar() + '<h2 style="margin:4px 0 10px;color:var(--navy)">記事を探す</h2>' +
      '<label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg><input id="q" type="search" placeholder="タイトル・概要・キーワードで検索" autocomplete="off" aria-label="キーワード検索"></label>' +
      '<div id="qres"></div><div id="browse"><div class="rows"><a class="row all" href="#/list?g=all">すべての記事<small>' + catItems().length + '件 &#8250;</small></a></div>' +
      '<div class="sh"><h3>ジャンル</h3></div><div class="rows">' +
      ST.cat.genres.map(function (g, i) { var n = genreCount(g); return '<a class="row" href="#/list?g=' + i + '">' + esc(g) + '<small>' + (n ? n + '件' : '準備中') + ' &#8250;</small></a>'; }).join('') + '</div>' +
      '<p class="lvnote">記事は主ジャンルと、内容上明確な場合は副ジャンルの両方に表示されます</p></div>';
  }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFKC'); }
  function doSearch(q) {
    var terms = norm(q).split(/\s+/).filter(Boolean), res = $('qres'), br = $('browse');
    if (!terms.length) { res.innerHTML = ''; br.classList.remove('hide'); return; }
    var hit = byNew().filter(function (it) { var hay = norm([it.title_ja, it.title_en, it.summary_ja, (Array.isArray(it.keywords) ? it.keywords : []).join(' ')].join(' ')); return terms.every(function (t) { return hay.indexOf(t) >= 0; }); });
    br.classList.add('hide');
    res.innerHTML = '<div class="sh" style="margin-top:12px"><h3>検索結果 ' + hit.length + '件</h3></div>' + (hit.length ? '<div class="cards">' + hit.map(function (it) { return safeCard(it, 'search'); }).join('') + '</div>' : '<div class="empty">該当する記事がありません</div>');
  }
  /* ---------- 画面: お気に入り記事(マイページ→) USER-TEST-FEEDBACK ⑤基本機能(原文「お気に入り記事一覧・マイページからを基本」)。登録が新しい順。カタログ外(非掲載)の保存は表示せず保持(再掲載で復活)。
     一覧内で♡を外してもカードはその場に残す(誤タップで消えない・もう一度押せば戻る)。次に開いた時に反映。サーバー送信・端末間同期はない(端末内のみ)旨を明記 ---------- */
  function favItems() {
    var m = {}; catItems().forEach(function (x) { m[x.slug] = x; });
    return FAV.map(function (f, i) { return { f: f, i: i }; }).sort(function (ra, rb) { return (rb.f.addedAt - ra.f.addedAt) || (rb.i - ra.i); })
      .map(function (r) { return m[r.f.slug]; }).filter(Boolean);
  }
  function viewFav() {
    var items = favItems();
    return topBar({ back: true }) + '<h2 style="margin:4px 0 4px;color:var(--navy)">お気に入り記事<small style="font-size:13px;color:var(--muted);margin-left:8px">' + items.length + '件</small></h2>' +
      '<p class="lvnote" style="margin-top:0">この端末にだけ保存されています(別の端末へは引き継がれません)。登録が新しい順に表示します。</p>' +
      (items.length ? '<div class="cards">' + items.map(function (it) { return safeCard(it, 'fav'); }).join('') + '</div>' : '<div class="empty">お気に入りの記事はまだありません<br>記事一覧のハート(♡)を押すと、ここに登録されます</div>');
  }
  /* ---------- 画面: 一覧 ---------- */
  function listItems(g) { return byNew().filter(function (it) { return g === 'all' || it.genres.indexOf(ST.cat.genres[+g]) >= 0; }); }
  function viewList(g) {
    var items = listItems(g), title = g === 'all' ? 'すべての記事' : (ST.cat.genres[+g] || '');
    return topBar({ back: true }) + '<h2 style="margin:4px 0 4px;color:var(--navy)">' + esc(title) + '<small style="font-size:13px;color:var(--muted);margin-left:8px">' + items.length + '件' + '' + '</small></h2>' +
      '<div class="seqbtns"><button type="button" class="bigbtn" data-seq="new" data-g="' + g + '">' + IC.play + '新着順で連続再生</button><button type="button" class="bigbtn ghost" data-seq="rand" data-g="' + g + '">' + IC.play + 'ランダムで連続再生</button></div>' +
      '<p class="lvnote" style="margin-top:-6px">連続再生も選択中のレベル(<b data-lvname>' + LV[ST.level] + '</b>)で再生します</p>' +
      (items.length ? '<div class="cards">' + items.map(function (it) { return safeCard(it, 'list:' + g); }).join('') + '</div>' + badItemsHtml() : '<div class="empty">このジャンルの記事は準備中です</div>' + badItemsHtml());
  }
  /* ---------- 画面: 復習帳 / マイページ ---------- */
  function basesFor(slug) {
    var eu = new URL('../' + slug + '/enduser/', location.href), d = ART[slug];
    return { baseV: eu.href, baseK: new URL((d && d.art.audio_base) || '../', eu).href };
  }
  /* USER-TEST-FEEDBACK ⑦: 下線のみ(lk3)表現の復習帳登録。識別は既存と同じ key=slug|level|normEn(en)(新しい識別子・保存形式の変更なし)。
     lk3の候補=吹き出しで保存できる(M3照合を通ったパートの)lk3項目の glossary[].en/ja(既存の英語表現・日本語の意味を再利用。追加生成・TTSなし)。
     同じレベル内で同じ英語表現(normEn)が複数あり日本語の意味が異なる場合(曖昧)は「最初の一致」を返さず、保存も出さず・復習側もorphanとする(保存時と違う意味を出さない)。
     太字側(PWI=Phrase/Word)と見出しが重なる場合も同じ(PWI側が既存の保存対象。lk3経由の別登録は作らない)。全公開記事の走査では曖昧・重なりとも0件(REF) */
  var LK3C = (typeof WeakMap === 'function') ? new WeakMap() : null;
  function lk3Cands(L) {   // -> [{k:normEn(en), en, ja}] 吹き出しで開けるlk3(ok・en/ja有)のみ。レベルごとに1回だけ計算
    if (LK3C && LK3C.has(L)) return LK3C.get(L);
    var out = [], ck = WURBubble.checkLevel(L);
    Object.keys(ck.byKey).forEach(function (key) {
      var e = ck.byKey[key], g = e.gl;
      if (e.ok && e.lk === 'lk3' && e.vi == null && g && g.en && g.ja && PWCard.normEn(g.en)) out.push({ k: PWCard.normEn(g.en), en: g.en, ja: g.ja });
    });
    if (LK3C) LK3C.set(L, out);
    return out;
  }
  function lk3Resolve(L, en, bases) {   // -> {en, ja} | null(候補なし/曖昧/PWI見出しと重複)
    var k = PWCard.normEn(en); if (!k || !L) return null;
    var c = lk3Cands(L).filter(function (x) { return x.k === k; });
    if (!c.length || c.some(function (x) { return x.ja !== c[0].ja; })) return null;
    if (PWCard.buildPWItems(L, '', '').some(function (x) { return PWCard.normEn(x.en) === k; })) return null;
    return { en: c[0].en, ja: c[0].ja };
  }
  function reviewLookup(art, level, en, bases) {   // 保存レベルの項目のみ(別レベル代用禁止)。pwcard.js(buildPWItems)の出力→無ければ下線のみ(lk3)のglossaryから引く
    var L = art && art.levels && art.levels[level]; if (!L || !bases) return null;
    var k = PWCard.normEn(en), hit = PWCard.buildPWItems(L, bases.baseV, bases.baseK).filter(function (x) { return PWCard.normEn(x.en) === k; })[0];
    if (hit) return hit;
    var g = lk3Resolve(L, en);   // ⑦: 音声なしのlk3項目。det空・audio=null(復習の答え側は日本語の意味のみ・音声ボタンなし)
    return g ? { en: g.en, kp: false, ja: g.ja, jaHtml: false, jaPending: false, det: [], audio: null } : null;
  }
  /* FINAL-UI W15 補助pack(DESIGN_03 §2・EXTRA_PACK_PLAN_01 §3): 現在版のarticleから表現が見つからない時だけ、同じ記事dirの data/review_extra.json(review_extra_v1。縮約articleと同形)から解決する。
     取得は記事ごとに1回(結果を保持)。404/410・不正な内容=null(データなし)。ネットワークエラー/5xx=statusなし/5xxのErrorを投げる(呼び側が通信失敗として扱う。失敗は保持しない=再読込で再試行)。 */
  var EXTP = {};
  function ensureExtra(slug) {
    if (Object.prototype.hasOwnProperty.call(EXTP, slug)) return EXTP[slug];
    var url = new URL('../' + slug + '/enduser/data/review_extra.json', location.href).href;
    EXTP[slug] = fetch(url).then(function (r) {
      if (r.status === 404 || r.status === 410) return { ex: null };
      if (!r.ok) { var e = new Error('review_extra.json ' + r.status); e.status = r.status; throw e; }
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
        if (!j || j.schema !== 'review_extra_v1' || !j.levels || typeof j.levels !== 'object') return { ex: null };
        return { ex: j, url: url };
      });
    }).catch(function (e) { delete EXTP[slug]; throw e; });
    return EXTP[slug];
  }
  function reviewLookupExtra(slug, level, en) {   // -> Promise<pwi|null>
    return ensureExtra(slug).then(function (r) {
      if (!r.ex) return null;
      var eu = new URL('../' + slug + '/enduser/', location.href), dataUrl = r.url;
      return reviewLookup(r.ex, level, en, { baseV: eu.href, baseK: new URL(r.ex.audio_base || '../', dataUrl).href });
    });
  }
  function levelsOf(slug, en) {   // 旧wut01.savedの移行用: その表現があるレベル(データで決定)
    var d = ART[slug], k = PWCard.normEn(en), out = [];
    if (!d) return out;
    ['std', 'adv'].forEach(function (lv) { var L = d.art.levels[lv]; if (L && PWCard.buildPWItems(L, '', '').some(function (x) { return PWCard.normEn(x.en) === k; })) out.push(lv); });
    return out;
  }
  function migrateSaved() {   // 旧wut01.saved -> store(1回限り)。記事取得に失敗したら呼ばず次回に回す
    var sv = lsGet(K_SAVED, []); if (!Array.isArray(sv)) sv = [];
    var st = store.load(); if (st.status === 'failed' || st.status === 'unavailable') return Promise.resolve();
    if (st.status === 'ok' && st.state.migrated) return Promise.resolve();
    var slugs = {}; sv.forEach(function (x) { if (x && x.slug && itemForReview(x.slug)) slugs[x.slug] = 1; });
    return Promise.all(Object.keys(slugs).map(function (sl) { return ensureArt(sl).then(function () { return true; }, function () { return false; }); })).then(function (rs) {
      if (rs.indexOf(false) >= 0) return;
      store.migrateOnce(sv, SRS.todayJST(Date.now()), levelsOf);
    });
  }
  function viewReview() {
    return topBar() + '<div id="srsroot"></div>';
  }
  function mountReview() {
    if (reviewCtl) { reviewCtl.destroy(); reviewCtl = null; }
    var el = $('srsroot'); if (!el || route.name !== 'review') return;
    var ctl = reviewCtl = WURReview.create({
      SRS: SRS, store: store, win: window,
      hasArticle: function (slug) { return !!itemForReview(slug); },
      loadArticle: function (slug) { return ensureArt(slug).then(function (d) { return d.art; }); },
      bases: basesFor, lookup: reviewLookup, lookupExtra: reviewLookupExtra,
      render: function (x) { return PWCard.renderPWCard(x, 0, { variant: 'review', playIcon: IC.play }); },
      playAudio: playReviewAudio, stopAudio: stopItemAudio, toast: toast   // WUI4: 復習の音声は保存項目の同レベルarticle項目のaudio(url[+start/end])のみ。再タップは先頭から
    });
    migrateSaved().then(function () { if (reviewCtl === ctl && $('srsroot') === el) ctl.mount(el); });
  }
  /* サポート・規約リンク(RELEASE-LEGAL-SUPPORT-PAGES-01): 公開済みの法務・サポートページ(公開rootの /support/ /privacy/)へ。未公開ページ(利用規約・特商法)はここへ足すまで出さない。
     URLは host config(window.EIGO_HOST_CONFIG.pagesBase。アプリ側が提供)があればそれを基準に、無ければ現在のページURLを基準に相対で導く(URLの直書きはしない)。 */
  var LEGAL_LINKS = [['support', 'サポート・お問い合わせ'], ['privacy', 'プライバシーポリシー']];
  function legalHref(key) {
    var base = (window.EIGO_HOST_CONFIG && window.EIGO_HOST_CONFIG.pagesBase) || location.href;
    try { return new URL('../../' + key + '/', base).href; } catch (e) { return '../../' + key + '/'; }
  }
  function viewMeLegal() {
    return '<div class="pl">サポート・規約</div>' + LEGAL_LINKS.map(function (x) {
      return '<a class="setrow" data-legal="' + x[0] + '" href="' + esc(legalHref(x[0])) + '" target="_blank" rel="noopener">' + x[1] + '<span>&#8250;</span></a>';
    }).join('') + supportLogHtml();
  }
  function supportLogHtml() {   // 診断ログ共有(2026-11-10承認・2026-11-26再確認): 通常画面(オフライン保存の管理)から外し「サポート」欄へ。App(offline capability)のみ表示=Web版は何も出さない
    var o = offCap(); if (!o || typeof o.shareLog !== 'function') return '';
    return '<div class="dlmsg" data-support-log="1"><button type="button" class="dllink" data-dl-act="share-log">ログを共有</button> <small>(または ファイルApp &gt; eigo-radio &gt; poc_log.jsonl)</small></div>';
  }
  function viewMe() {
    return topBar() + '<h2 style="margin:4px 0 8px;color:var(--navy)">マイページ' + (DEV ? '<span class="kari">ダミー</span>' : '') + '</h2>' + (DEV ? '<div class="dummy">マイページはダミー画面です(正式仕様なし)。</div>' : '') +
      '<div class="pl">レベル設定(共通)</div>' + lvSeg('lvseg-me', true) +
      '<div class="lvnote">Standard: ' + LV_HINT.std + ' / Advanced: ' + LV_HINT.adv + '。目安であり、どちらも自由に選べます。</div>' +
      '<button class="setrow" id="tutbtn">使い方(チュートリアル)を見る<span>&#8250;</span></button>' + viewMeDl() +
      '<a class="setrow" id="favrow" href="#/fav">お気に入り記事<span>' + favItems().length + '件 &#8250;</span></a>' + (offCap() ? savedRowHtml() : '') +
      viewMeLegal() +
      (DEV ? '<button class="setrow" id="resetbtn">端末内の試作データを消す(レベル・保存・学習記録・チュートリアル)<span>&#8250;</span></button>' +
        '<div class="setrow"><span>試作版ビルド</span><small>rev12 / Trial・未承認 / 数値・ジャンル・概要の一部は仮データ</small></div>' +
        '<div class="setrow"><span>元データの更新検知</span><small>' + (ST.warn.length ? '更新あり: ' + ST.warn.length + '件' : '異常なし(再生時に検査)') + '</small></div>' : '');
  }

  /* ---------- APPUI-C ⑦ オフライン保存UI(共通UI。App(native)が window.EigoHost.offline を提供する環境だけで表示。Web版=capabilityなし=何も出さない) ----------
     契約(v1): EigoHost.offline = { v:1, state(slug)->{status:'checking|none|busy|partial|saved|failed|unknown', pct, reason, ...}(同期), touch(slug), start(slug), remove(slug), summary()(同期), shareLog(), refresh() }
     変化通知=window の 'eigo-offline-change' イベント(detail:{slug|null})。判定はmode文字列でなく機能(capability)の有無。文言・CSSはこの共通ソースが唯一の定義。 */
  function offCap() {
    var h = window.EigoHost, o = h && h.offline;
    return (o && o.v === 1 && typeof o.state === 'function' && typeof o.start === 'function' && typeof o.remove === 'function' && typeof o.summary === 'function') ? o : null;
  }
  function dlMB(b) { return (Math.round((Number(b) || 0) / 1048576 * 10) / 10) + 'MB'; }
  function dlInner(slug) {   // 同期描画(記事ページ描画と同時にボタン骨格が出る。状態は adapter が同期で返す)
    var o = offCap(); if (!o) return '';
    var s = o.state(slug) || { status: 'checking' }, a = ' data-dl-slug="' + esc(slug) + '"';
    var go = function (label) { return '<button type="button" class="dlmain dlbtn" data-dl-act="start"' + a + '>' + label + '</button>'; };
    switch (s.status) {
      case 'none':
        return s.online === false ? '<button type="button" class="dlmain dlbtn" disabled' + a + '>オフライン用にダウンロード</button><div class="dlmsg">オフラインのためダウンロードできません。</div>' : go('オフライン用にダウンロード');
      case 'busy':
        var p = (typeof s.pct === 'number') ? Math.max(0, Math.min(100, s.pct)) : null;
        return '<div class="dlmain dlbusy" data-dl-state="busy" role="status"><span>' + (s.waiting ? 'ネットワーク待ち(接続が戻ると自動で再開します)' : 'ダウンロード中' + (p == null ? '…' : ' ' + p + '%')) + '</span></div>' +
          (p == null ? '' : '<div class="dlbar" aria-hidden="true"><i style="width:' + p + '%"></i></div>') + '<button type="button" class="dllink" data-dl-act="cancel"' + a + '>中止</button>';
      case 'saved':
        return '<div class="dlmain dldone" data-dl-state="saved" role="status">ダウンロード済み（オフラインでも聴けます）</div>';
      case 'partial':
        return '<div class="dlmsg dlerr" role="alert">' + dlWhy(s) + '</div>' + go('もう一度ダウンロード');
      case 'failed':
        return '<div class="dlmsg dlerr" role="alert">' + dlWhy(s, true) + '</div>' + go('もう一度ダウンロード');
      case 'unknown':
        return '<div class="dlmain dlchk" data-dl-state="unknown" role="status">保存状態を確認できません(オンラインでもう一度開いてください)</div>';
      default:
        return '<div class="dlmain dlchk" data-dl-state="checking" role="status">確認中…</div>';
    }
  }
  var DL_GUIDE = '端末の空き容量を確保するか、<a href="#/me/saved">ダウンロードした記事</a>から不要な保存を削除してください(自動では削除しません)。';
  function dlWhy(s, lead) {   // lead=true: 失敗(何も保存できていない) / false: 一部のみ保存(途中終了)
    if (s.reason === 'storage_full') return (lead ? '端末の空き容量が足りないためダウンロードできませんでした。' : '端末の空き容量が足りないため、一部のみ保存されています。') + DL_GUIDE;   // 2026-11-27 USER_05: アプリ独自の保存容量上限は撤廃。保存が止まるのは端末の空きが足りない時だけ
    if (s.reason === 'stale') return '記事が更新されています。もう一度ダウンロードすると最新の音声を保存できます。';
    if (s.reason === 'offline') return lead ? 'ネットワークに接続できないためダウンロードできませんでした。接続を確認してもう一度お試しください。' : '一部のみ保存されています(ネットワークが切れました)。接続を確認してもう一度ダウンロードしてください。';
    return lead ? 'ダウンロードに失敗しました。もう一度お試しください。' : '一部のみ保存されています(途中で終了しました)。もう一度ダウンロードしてください。';
  }
  function dlSlotHtml(slug) { var o = offCap(); if (o && typeof o.touch === 'function') { try { o.touch(slug); } catch (e) { } } return o ? '<div class="dlslot" id="dlslot" data-dl-slug="' + esc(slug) + '" aria-live="polite">' + dlInner(slug) + '</div>' : ''; }
  function dlMgmtHtml() {   // マイページ「オフライン保存の管理」(旧・右上シートの容量/削除/診断/オフライン表示を移設)
    var o = offCap(); if (!o) return '';
    var m = o.summary() || {}, h = '';
    if (!m.loaded) return '<div class="dlmsg">確認中…</div>';
    if (m.online === false) h += '<div class="dlmsg dloff" data-dl-offline="1">現在オフラインです。保存済みの記事は「ダウンロードした記事」からそのまま聴けます。</div>';
    h += '<div class="dlmsg" data-dl-usage="1">現在の保存容量：' + dlMB(m.usedBytes) + '</div>';   // 2026-11-27 USER_05 sec 1: 現在の保存容量だけを表示(アプリ独自の上限・「あと約Y保存できます」は撤廃)
    return h;
  }
  var DL_ST_NOTE = { partial: '一部のみ保存', busy: '保存中', checking: '確認中…', failed: '保存できませんでした', unknown: '確認できません' };   // 通常の保存済み行には状態語を付けない(例外状態だけ表示=ユーザーの操作が要るため)
  function savedItems() { var o = offCap(); var m = o && o.summary() || {}; return m.loaded ? (m.items || []).filter(function (x) { return !(x && isRO(itemForReview(x.slug))); }) : null; }   // W13 ②: review_only(復習専用)はダウンロードした記事に出さない(端末に保存音声が残っていても記事・本編へ到達させない)
  function savedRowHtml() { var it = savedItems(); return '<a class="setrow" id="savedrow" href="#/me/saved">ダウンロードした記事<span>' + (it ? it.length + '件 ' : '') + '&#8250;</span></a>'; }
  function savedInner() {   // 「ダウンロードした記事」一覧画面の本体(記事を開く・削除はここで行う)
    var items = savedItems();
    if (!items) return '<div class="dlmsg">確認中…</div>';
    return items.length ? items.map(function (x) {
      var st = x.status === 'saved' ? '' : (DL_ST_NOTE[x.status] || '');
      return '<div class="dlrow" data-dl-row="' + esc(x.slug) + '"><a href="#/player/' + encodeURIComponent(x.slug) + '">' + esc(x.title) + '</a><small>' + esc((st ? st + ' ' : '') + (x.bytes ? '(' + dlMB(x.bytes) + ')' : '')) + '</small>' +
        '<button type="button" class="dllink" data-dl-act="remove" data-dl-slug="' + esc(x.slug) + '" aria-label="' + esc(x.title) + 'の保存を削除">削除</button></div>';
    }).join('') : '<div class="dlmsg">まだダウンロードした記事はありません。記事ページの「オフライン用にダウンロード」から保存できます。</div>';
  }
  function viewMeSaved() {
    var o = offCap(); if (!o) return viewMe();   // オフライン保存の機能が無い環境(Web版)にはこの画面は無い
    try { if (o.refresh) o.refresh(); } catch (e) { }
    var it = savedItems();
    return topBar({ back: true }) + '<h2 style="margin:4px 0 4px;color:var(--navy)">ダウンロードした記事' + (it ? '<small style="font-size:13px;color:var(--muted);margin-left:8px">' + it.length + '件</small>' : '') + '</h2>' +
      '<div class="dlmgmt" id="savedscr" aria-live="polite">' + savedInner() + '</div>';
  }
  function viewMeDl() { var o = offCap(); if (!o) return ''; try { if (o.refresh) o.refresh(); } catch (e) { } return '<div class="pl">オフライン保存の管理</div><div class="dlmgmt" id="medl" aria-live="polite">' + dlMgmtHtml() + '</div>'; }
  window.addEventListener('eigo-offline-change', function (ev) {   // 変化通知: 現在表示中の骨格・管理欄だけを書き換える(骨格自体は描画時に同期で出ている)
    if (!offCap()) return;
    var sl = $('dlslot'), slug = ev && ev.detail && ev.detail.slug;
    if (sl && route.name === 'player' && (!slug || slug === sl.getAttribute('data-dl-slug'))) sl.innerHTML = dlInner(sl.getAttribute('data-dl-slug'));
    var md = $('medl'); if (md && route.name === 'me') md.innerHTML = dlMgmtHtml();
    var sr = $('savedrow'); if (sr && route.name === 'me') sr.outerHTML = savedRowHtml();
    var sc = $('savedscr'); if (sc && route.name === 'me' && route.arg === 'saved') { sc.innerHTML = savedInner(); var sh = sc.previousElementSibling, it = savedItems(); if (sh && sh.tagName === 'H2') sh.innerHTML = 'ダウンロードした記事' + (it ? '<small style="font-size:13px;color:var(--muted);margin-left:8px">' + it.length + '件</small>' : ''); }
  });
  document.addEventListener('click', function (e) {   // ダウンロード操作。チュートリアル中は無視(M8)。進行中・済み・確認中の再タップは adapter 側でも二重起動しない
    var b = e.target.closest && e.target.closest('[data-dl-act]'); if (!b) return;
    if (tutOn || b.disabled) return;
    var o = offCap(); if (!o) return;
    var act = b.getAttribute('data-dl-act'), slug = b.getAttribute('data-dl-slug');
    if (act === 'start') { var s = o.state(slug); if (s && (s.status === 'busy' || s.status === 'saved' || s.status === 'checking')) return; o.start(slug); }
    else if (act === 'cancel' || act === 'remove') o.remove(slug);
    else if (act === 'share-log' && o.shareLog) o.shareLog();
  });

  /* ---------- 画面: プレイヤー ---------- */
  var KIND_HEAD ={ topic: 'Topic', jtitle: '日本語タイトル', preview: 'Preview', oneline: 'In One Line' };
  var JA_RE = /[ぁ-んァ-ヶ一-龠]/;
  function modeSegHtml(id) {   // APP-UI-USERTEST-FIX-01 ③: 聴く/学ぶ切替(上部=#modeseg、本文内3か所=class mseg-in)。同じ data-mode・同じ setMode を共用
    return '<div class="modeseg' + (id ? '' : ' mseg-in') + '"' + (id ? ' id="' + id + '"' : '') + ' role="group" aria-label="聴く/学ぶ"><button type="button" data-mode="listen" aria-pressed="' + (ST.mode === 'listen') + '">聴く</button><button type="button" data-mode="learn" aria-pressed="' + (ST.mode === 'learn') + '">学ぶ</button></div>';
  }
  function viewPlayer(slug) {
    var it = item(slug); if (!it) return topBar({ back: true }) + '<div class="empty">記事が見つかりません</div>';
    if (itemProblem(it)) return topBar({ back: true }) + '<div class="empty">この記事は表示できません(データの不整合: ' + esc(itemProblem(it)) + ')</div>';   // 委任_03: catalog行の不備はその記事の画面だけで止める(一覧・他記事は影響なし)
    return topBar({ back: true }) +
      '<div class="ptitle">' + thumbHtml(it, false) + '<div><h1>' + esc(it.title_ja) + '</h1><p class="en">' + esc(it.title_en) + '</p><div class="chips"><span class="chip">' + esc(it.genres[0]) + (it.approved === true || it.legacy === true ? '' : '<span class="kari">仮</span>') + '</span><span class="chip lv' + (effLv(slug) === 'adv' ? 'adv' : '') + '" data-lvchip="' + esc(slug) + '">' + lvChipText(slug) + '</span></div></div></div>' +
      '<div id="pnotice"></div>' + lvSeg('lvseg-player', false, slug) + '<div class="nowlv" id="nowlv"></div>' +
      modeSegHtml('modeseg') +
      '<div class="fsrow" id="fsrow"><button type="button" class="fsbtn" id="fsbtn" data-fromstart aria-label="この記事を始めから聞く">&#9654; 始めから聞く</button></div>' + dlSlotHtml(slug) +
      '<div id="pcontent"><div class="empty">読み込み中…</div></div>' +
      fullLinkHtml(slug) +
      '<div class="backbottom"><button type="button" class="iconbtn backbtn big" data-back id="backbottom" aria-label="' + esc(backInfo().label) + '"><span class="ba" aria-hidden="true">&#8249;</span><span class="bl">' + esc(backInfo().label) + '</span></button></div>';
  }
  var NATIVE_LINK_ABS_OK = false;   /* U2 M-3: native(Capacitor)の完全版リンクの開き先をシミュレータ/エミュレータで未確認=既定は隠す。確認できたらtrue(pagesBaseで絶対化) */
  function pagesBaseOf() { return (window.EIGO_HOST_CONFIG && window.EIGO_HOST_CONFIG.pagesBase) || location.href; }
  function fullLinkHtml(slug) {   // U2 K3: 旧版と新版が分かれた記事(data_v.sha!=top-level sha)は、版別ページ(page:true)が出るまで隠す
    var vi = VINFO[slug], dv = vi && vi.dv, lv = effLv(slug), rel;
    var split = !!(dv && vi.sha && dv.sha !== vi.sha);
    if (split && dv.page !== true) return '';
    rel = (dv && dv.page === true) ? '../' + slug + '/enduser/v/' + dv.sha.slice(0, 16) + '/index.html?lv=' + lv : '../' + slug + '/enduser/index.html?lv=' + lv;
    if (NATIVE_ART) {
      if (!NATIVE_LINK_ABS_OK) return '';
      try { rel = new URL(rel, pagesBaseOf()).href; } catch (e) { return ''; }
    }
    return '<a class="fullink" href="' + esc(rel) + '" target="_blank" rel="noopener">既存の完全版ページを開く &#8250;</a>';
  }
  function sentHtml(p) {
    return (p.paragraphs || []).map(function (para) {
      var ja = JA_RE.test(para.map(function (s) { return s.text; }).join(''));
      return '<p lang="' + (ja ? 'ja' : 'en') + '">' + para.map(function (s) { return '<span class="sent" data-sid="' + s.sid + '">' + s.html + '</span>'; }).join(ja ? '' : ' ') + '</p>';
    }).join('');
  }
  /* A-3 聴く: 音声順に、読み上げられる全コンテンツ(Preview/Comment/Key Phrase/本文全Part/導入ナレーション)を表示。
     効果音(sfx)は読み上げではないので表示しない。全文日本語訳は全英語Partの後ろへ(A-6)。 */
  function jaHtml(p, k, t) {   // REF承継(従来enduser/app.js jaHtml と同アルゴリズム): ja_align の範囲を <span class="jhl" data-jg> で包むだけ(訳本文は書き換えない)。無し/不正(範囲外・重なり)は素のテキスト
    var al = p.ja_align;
    if (!al || !al.length) return esc(t);
    var gs = al.filter(function (g) { return g.ja && g.ja[0] === k && g.ja[1] >= 0 && g.ja[1] < g.ja[2] && g.ja[2] <= t.length; }).sort(function (x, y) { return x.ja[1] - y.ja[1]; });
    var out = '', pos = 0;
    for (var i = 0; i < gs.length; i++) {
      var a = gs[i].ja[1], b = gs[i].ja[2];
      if (a < pos) return esc(t);
      out += esc(t.substring(pos, a)) + '<span class="jhl" data-jg="' + p.idx + ':' + gs[i].g + '">' + esc(t.substring(a, b)) + '</span>';
      pos = b;
    }
    return out + esc(t.substring(pos));
  }
  function listenHtml(L) {
    var out = '', tr = '';
    JG = {};
    L.parts.forEach(function (p, i) {
      if (p.kind === 'sfx') return;
      var head = KIND_HEAD[p.kind] || p.label;
      var go = '<button type="button" class="from" data-from="' + p.start + '" aria-label="' + esc(head) + ' をここから再生">&#9654; ここから再生</button>';
      if (p.kind === 'fixed') { out += '<div class="fx" data-unit="p' + i + '"><span>' + esc(p.label) + '</span></div>'; return; }
      if (p.kind === 'kp') {
        out += '<section class="part kpb" data-unit="p' + i + '"><div class="phd"><span class="pl">' + esc(head) + '</span>' + go + '</div>' + (p.kp || []).map(function (k) {
          return '<div class="kpl"><div class="kp-en">' + esc(k.en) + '</div><div class="kp-tx" lang="' + (JA_RE.test(k.text || '') ? 'ja' : 'en') + '">' + esc(k.text || '') + (k.text2 ? '<br>' + esc(k.text2) : '') + '</div></div>';
        }).join('') + '</section>';
        return;
      }
      if (p.paragraphs && p.paragraphs.length) {
        out += '<section class="part" data-part="' + i + '"><div class="phd"><span class="pl">' + esc(head) + '</span>' + go + '</div>' + sentHtml(p) + '</section>';
        if (p.ja && p.ja.length) {
          (p.ja_align || []).forEach(function (g) { (g.sids || []).forEach(function (sd) { JG[sd] = p.idx + ':' + g.g; }); });
          tr += '<div class="pl">' + esc(head) + '</div><div class="tr" lang="ja">' + p.ja.map(function (t, k) { return '<p>' + jaHtml(p, k, t) + '</p>'; }).join('') + '</div>';
        }
      }
    });
    out += modeSegHtml();   // ③-1 英文終了位置(日本語訳の直前。訳が無い記事では末尾)
    if (tr) out += '<section class="secbox" id="fulltr"><h3>日本語訳(全文)</h3>' + tr + '</section>' + modeSegHtml();   // ③-2 日本語訳の終了位置
    return '<div class="script">' + out + '</div>';
  }
  function buildPWI(slug, L, art) {   // 学ぶ画面と吹き出しが同じ項目生成(PWCard.buildPWItems)を使う(R2)
    var eu = new URL('../' + slug + '/enduser/', location.href);
    PWI = PWCard.buildPWItems(L, eu.href, new URL(art.audio_base || '../', eu).href);
  }
  /* A-9 学ぶ: Key Phraseとその他のPhrase/Wordを同一コーナーに統合(同じ表現は1項目に統合) */
  function learnHtml(slug, L, art) {
    var out = '';
    function isSaved(en) { return store.isSaved(slug, effLv(slug), en); }
    buildPWI(slug, L, art);
    if (PWI.length) {
      out += '<section class="secbox pw" id="pwbox"><h3>Phrase / Word<small>Key Phraseを含む</small></h3>' + PWI.map(function (x, i) {
        return PWCard.renderPWCard(x, i, { saved: isSaved(x.en), playIcon: IC.play });
      }).join('') + '</section>';
    }
    if (L.todays_expression && L.todays_expression.length) {   /* TDXP 委任_03: Today's Expression(学ぶの2番目=Phrase/Wordの次・Think & Expressの前。ユーザー判断 UDR #253。キー無し=非表示。折りたたみ・入力欄・採点・履歴・TTSなし。固定注記は見出し直下に1個) */
      out += '<section class="secbox tx-box" id="todaysbox"><h3>Today&#39;s Expression<small>本日の表現</small></h3><p class="lvnote tx-fixed">この記事に関連する、本文には登場しない英語表現を紹介します。</p>' + L.todays_expression.map(function (it) {
        var f = {}; it.fields.forEach(function (x) { f[x.label] = x.html; });
        return '<div class="tx"><p class="tx-expr">' + (f['表現'] || '') + '</p><p class="tx-mean">' + (f['意味'] || '') + '</p><dl>' +
          '<dt>どんな場面で使う？</dt><dd>' + (f['どんな場面で使う？'] || '') + '</dd>' +
          '<dt>自然な例文</dt><dd><p class="tx-en">' + (f['自然な例文'] || '') + '</p><p class="tx-ja">' + (f['例文の日本語訳'] || '') + '</p></dd>' +
          (f['似た表現との違い'] ? '<dt>似た表現との違い</dt><dd>' + f['似た表現との違い'] + '</dd>' : '') +
          '</dl></div>';   /* ECUI 委任_05(TELK): 「この記事とのつながり」(link)は描画しない(既存データに残っていても非表示) */
      }).join('') + '</section>';
    }
    if (L.think_express && L.think_express.length) {   /* TEX 委任_03: Think & Express(Today's Expressionの次=3番目。キー無し=非表示。回答例は<details>初期閉・入力欄/採点/履歴/TTSなし) */
      out += '<section class="secbox te-box" id="thinkbox"><h3>Think &amp; Express<small>自分の考えを英語で</small></h3>' + L.think_express.map(function (it) {
        var f = {}; it.fields.forEach(function (x) { f[x.label] = x.html; });
        /* TE-DISPLAY 委任_06: 賛否・二択の新形式(6項目)は同じ<details>内に区切り線+もう一つの回答例(英+訳)。キー無し(旧形式・自由回答)は''=従来とバイト同一 */
        var a2 = f['もう一つの回答例'] ? '<hr class="te-sep"><p class="te-en te-a2">' + f['もう一つの回答例'] + '</p><p class="te-ja te-a2">' + (f['もう一つの回答例の日本語訳'] || '') + '</p>' : '';
        return '<div class="te"><div class="te-q"><p class="te-en">' + (f['質問'] || '') + '</p><p class="te-ja">' + (f['質問の日本語訳'] || '') + '</p></div>' +
          '<details class="te-ans"><summary>回答例を見る</summary><div class="te-a"><p class="te-en">' + (f['回答例'] || '') + '</p><p class="te-ja">' + (f['回答例の日本語訳'] || '') + '</p>' + a2 + '</div></details></div>';
      }).join('') + '</section>';
    }
    /* FINAL-UI-INTEGRATION 委任_02 ⑦: 学ぶ画面の最下部セクション(保存の案内+復習帳リンク)は廃止。各語の保存ボタン・復習帳・下部ナビ・聴く/学ぶ切替は維持 */
    return out + modeSegHtml();   // ③-3 学習コンテンツの終了位置

  }
  function renderContent() {
    var el = $('pcontent'), slug = route.arg; if (!el) return;
    var d = ART[slug]; if (!d) return;
    var L = d.art.levels[effLv(slug)];
    if (!lvObj(L)) { el.innerHTML = '<div class="empty">この記事は表示できません(データの不整合: 表示するレベルがありません)</div>'; try { console.warn('WUL article has no usable level', slug); } catch (e) { } return; }
    var n = $('pnotice'); if (n) n.innerHTML = d.art.notice ? '<div class="notice">' + esc(d.art.notice) + '</div>' : '';
    manual = null; ST.sel = null; closeBubble(true);
    if (ST.mode === 'listen') buildPWI(slug, L, d.art);
    el.classList.toggle('listenmode', ST.mode !== 'learn');
    el.innerHTML = ST.mode === 'learn' ? learnHtml(slug, L, d.art) : listenHtml(L);
    sentEls = {}; Array.prototype.forEach.call(el.querySelectorAll('[data-sid]'), function (e) { sentEls[e.dataset.sid] = e; });
    units = ST.mode === 'listen' ? buildUnits(slug, L) : [];
    activeUnit = null; audioSid = null; activePh = null;
    if (ST.mode === 'listen') markWords(el, glossFor(slug));
    placePanel(true); updateActive(true); updateCaption();
    pfSync();
  }
  function hasJa(slug) { var d = ART[slug]; return !!(d && Object.keys(d.jaBy[effLv(slug)]).length); }
  function buildUnits(slug, L) {   // A-4: 全音声区間(文/Key Phrase/導入ナレーション)の時間帯と表示要素の対応
    var u = [], by = {}, root = $('pcontent');
    syncOf(slug, effLv(slug)).forEach(function (s) { by[s.sid] = s; });
    Object.keys(sentEls).forEach(function (sid) { var s = by[sid]; if (s) u.push({ kind: 'sent', key: sid, start: s.start, end: s.end, el: sentEls[sid] }); });
    L.parts.forEach(function (p, i) {
      if (p.kind !== 'fixed' && p.kind !== 'kp') return;
      var el = root.querySelector('[data-unit="p' + i + '"]'); if (!el) return;
      var ea = p.kind === 'kp' && p.kp && p.kp[0] && p.kp[0].en_audio;
      u.push({ kind: p.kind, key: 'p' + i, start: p.start, end: p.start + p.dur, el: el, enEnd: ea ? p.start + ea.end : null });
    });
    u.sort(function (a, b) { return a.start - b.start; });
    return u;
  }
  function syncOf(slug, lv) { return (ART[slug] && ART[slug].sync[lv]) || []; }
  function findUnit(t) {   // 現在位置の区間。隙間(~1.2秒)は直前の区間を保持してハイライトのちらつきを防ぐ
    var lo = 0, hi = units.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (units[m].start <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    return (k >= 0 && t < units[k].end + 1.2) ? units[k] : null;
  }
  function visBox(opt) {   // 本文を見られる領域: セーフエリア上端〜dock上端(視聴ページ)/ナビ・ミニの上端、visualViewport(Safariバー・ズーム)内
    var vv = window.visualViewport, t0 = vv ? vv.offsetTop : 0, h = vv ? vv.height : innerHeight;
    var top = t0 + safeInsets().t;
    var bottom = Math.min(t0 + h, $('nav').getBoundingClientRect().top);
    var dk = $('dock'); if (dk && !dk.hidden) bottom = Math.min(bottom, dk.getBoundingClientRect().top);
    var m = $('mini'); if (m && !m.hidden) bottom = Math.min(bottom, m.getBoundingClientRect().top);
    var fs = $('floatstack'); if (fs && !fs.hidden && !(opt && opt.nofloat)) Array.prototype.forEach.call(fs.children, function (c) { if (!c.hidden) bottom = Math.min(bottom, c.getBoundingClientRect().top - 8); });   // WUG2: 浮遊ボタンの上端より上を本文可視帯とする
    return { top: top, bottom: bottom };
  }
  function autoScroll(u) {   // A-5: 現在区間を画面中央付近へ滑らかに。大きなずれの時だけ動かす(過度なスクロール防止)
    if (!u || !follow || manual || ST.mode !== 'listen' || tutOn || route.name !== 'player') return;   // 手動選択中は追従スクロールしない
    var b = visBox(), H = b.bottom - b.top, r = u.el.getBoundingClientRect(), dy;
    if (H < 60) return;
    if (r.height > H * 0.8) dy = r.top - (b.top + H * 0.12);   // 入り切らない長い区間は先頭を優先
    else dy = (r.top + r.bottom) / 2 - (b.top + b.bottom) / 2;
    if (Math.abs(dy) < H * 0.1) return;
    window.scrollBy({ top: dy, behavior: Math.abs(dy) > innerHeight * 1.5 ? 'auto' : 'smooth' });   // 近い移動は滑らかに、シーク等の大きな移動は即時
  }
  function setFollow(on) { follow = on; var f = $('followbtn'); if (f) f.hidden = on || route.name !== 'player' || ST.mode !== 'listen' || !isCur(route.arg); if (on) autoScroll(activeUnit); }
  function updateActive(force) {
    if (route.name !== 'player') return;
    var slug = route.arg, u = null;
    if (ST.mode === 'listen' && isCur(slug) && cur.level === effLv(slug) && (A.currentTime > 0 || !A.paused)) u = findUnit(A.currentTime || 0);
    var ph = u && u.kind === 'kp' ? ((u.enEnd != null && A.currentTime < u.enEnd) ? 'en' : 'tx') : null;   // Key Phrase: 英語表現/日本語訳の読み上げ中を行単位で(強調クラスは単一.hl+data-ph)
    if (u !== activeUnit || force || ph !== activePh) {
      var moved = u !== activeUnit || force;
      activeUnit = u; activePh = ph; audioSid = u && u.kind === 'sent' ? u.key : null;
      renderActive(); updateCaption();
      if (moved) { placePanel(false); autoScroll(u); }
    }
  }
  /* 強調の描画は renderActive() のみ。全要素から .hl/.man/data-ph を外し、表示対象1つにだけ付ける。
     手動選択中は音声側の強調(文・Key Phrase/導入区間・Key Phrase内の行)を全て外す(M2)。 */
  function renderActive() {
    Array.prototype.forEach.call(document.querySelectorAll('.hl,.man'), function (e) { e.classList.remove('hl', 'man'); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-ph]'), function (e) { e.removeAttribute('data-ph'); });
    if (route.name === 'player' && ST.mode === 'listen') {
      if (manual && sentEls[manual.sid]) sentEls[manual.sid].classList.add('hl', 'man');
      else if (activeUnit) { activeUnit.el.classList.add('hl'); if (activeUnit.kind === 'kp' && activePh) activeUnit.el.setAttribute('data-ph', activePh); }
    }
    Array.prototype.forEach.call(document.querySelectorAll('.jhl.on'), function (e) { e.classList.remove('on'); });
    if (route.name === 'player' && ST.mode === 'listen') {   // 訳本文の群点灯: 英文の点灯文(手動選択優先)と同じ sid の群だけ。.hl とは別クラス(.hl 1個以下の不変条件に影響しない)
      var jsid = manual ? manual.sid : audioSid, jg = jsid && JG[jsid];
      if (jg) Array.prototype.forEach.call(document.querySelectorAll('.jhl[data-jg="' + jg + '"]'), function (e) { e.classList.add('on'); });
    }
    var cj = $('jacap'); if (cj) { if (manual) cj.setAttribute('data-man', ''); else cj.removeAttribute('data-man'); }
  }
  function syncView() { renderActive(); updateCaption(); }
  var CAP_PH = '文をタップすると日本語訳を表示します', CAP_NONE = 'この文の日本語補助訳はありません', CAP_NOART = 'この記事には日本語補助訳がありません';
  function sidAtTime(slug, t) { var r = null; syncOf(slug, effLv(slug)).forEach(function (s) { if (t >= s.start && t < s.end) r = s.sid; }); return r; }
  function updateCaption() {   // 原文§1-1: 日本語キャプチャは画面下部dockの最上段(高さ予約でガタつき防止)。聴く/学ぶ両方で表示
    var el = $('jacap'); if (!el || route.name !== 'player') return;
    var d = ART[route.arg], sid = null;
    if (ST.mode === 'listen') sid = manual ? manual.sid : audioSid;   // 手動選択が優先(原文§2-1)
    else if (isCur(route.arg) && cur.level === effLv(route.arg) && (A.currentTime > 0 || !A.paused)) sid = sidAtTime(route.arg, A.currentTime);   // 学ぶ: 再生位置の文
    var jp = sid && d ? d.jaBy[effLv(route.arg)][sid] : '', txt = jp || (sid ? CAP_NONE : (d && !hasJa(route.arg) ? CAP_NOART : CAP_PH));
    capSid = sid || null;
    var cap = el.querySelector('.cap'); if (!cap) { cap = document.createElement('span'); cap.className = 'cap'; el.appendChild(cap); }
    if (cap.textContent !== txt) { cap.textContent = txt; el.scrollTop = 0; }
    el.classList.toggle('none', !jp);
    updateCapCue();
  }
  function updateCapCue() {   // WUG A-1: 続きがある時だけ右端インジケーター+下端グラデーションを出し、末尾到達でグラデーションを消す(説明文は追加しない)
    var el = $('jacap'), w = $('capwrap'); if (!el || !w) return;
    var sh = el.scrollHeight, ch = el.clientHeight, can = sh > ch + 1, atEnd = el.scrollTop + ch >= sh - 2;
    if (can) w.setAttribute('data-scroll', ''); else w.removeAttribute('data-scroll');
    if (can && !atEnd) w.setAttribute('data-more', ''); else w.removeAttribute('data-more');
    var b = w.querySelector('.capbar b'); if (!b || !can) return;
    var track = Math.max(10, w.clientHeight - 10), th = Math.max(14, Math.round(track * ch / sh)), max = sh - ch;
    b.style.height = th + 'px'; b.style.top = Math.round(max > 0 ? (track - th) * (el.scrollTop / max) : 0) + 'px';
  }
  /* ECUI B 承継実装2(REF承継): 日本語字幕ON/OFF。dock内トグル#capsw、既定ON、OFF時はキャプチャ領域(#capwrap)だけ畳む(キャプチャ→操作→ナビの順序は不変)。設定は端末保存(wut01.caption) */
  function savedCap() { return lsGet(K_CAP, 1) !== 0; }
  function capSet(on, persist) {
    CAPON = !!on; if (persist) lsSet(K_CAP, CAPON ? 1 : 0);
    var dk = $('dock'), b = $('capsw'); if (!dk) return;
    dk.classList.toggle('capoff', !CAPON);
    if (b) { b.setAttribute('aria-checked', String(CAPON)); var st = b.querySelector('b'); if (st) st.textContent = CAPON ? 'ON' : 'OFF'; }
    layoutDock(); updateCapCue();
  }
  function capForce(on) { var dk = $('dock'); if (dk) dk.classList.toggle('capforce', !!on); }   // 字幕OFF中でも吹き出しの代替表示(キャプチャ枠内)が必要な時だけ一時的に枠を出す
  /* ECUI B 承継実装4: 旧URL互換 ?lv= / ?caption=0 (hash内、または location.search)。lvはそのrouteの間だけ(端末保存 wut01.level を上書きしない) */
  function applyRouteParams() {
    var q = route.qs, isP = route.name === 'player', lv = isP ? q.get('lv') : null, saved = lsGet(K_LEVEL, 'std') === 'adv' ? 'adv' : 'std';
    if (lv === 'std' || lv === 'adv') { ST.level = lv; ST.lvTemp = lv !== saved; }
    else if (ST.lvTemp) { ST.level = saved; ST.lvTemp = false; }
    capSet(isP && q.get('caption') === '0' ? false : savedCap(), false);
  }
  /* ---------- dock(画面下部固定): 上=日本語キャプチャ / 中=再生操作 / 下=既存#nav。実測値をCSS変数へ ---------- */
  function layoutDock() {
    var r = document.documentElement.style, nav = $('nav'), d = $('dock'), show = !!d && !d.hidden;
    r.setProperty('--nav-total', nav.offsetHeight + 'px');   // safe-area込みの実測(env()の二重加算を避ける)
    r.setProperty('--dock-h', (show ? d.offsetHeight : 0) + 'px');
    /* WUG2: 浮遊ボタン(#floatstack)の基準高さ。日本語訳の長さでdockが伸縮(キャプション52〜74px)しても文を選び直して2ボタンが上下に動かないよう、
       キャプションが上限まで伸びた時のdock高さで固定する。単語吹き出し表示中(.hasw=キャプションが大きく伸びる)は実高さに追従し、dockと重ならない。 */
    var j = $('jacap'), res = show ? d.offsetHeight : 0;
    if (show && j && !j.classList.contains('hasw') && j.offsetHeight > 0) {   // 字幕OFF(枠が畳まれている)時は予約しない
      var cs = getComputedStyle(j), mx = parseFloat(cs.maxHeight), ch = j.offsetHeight;
      if (isFinite(mx)) { if (cs.boxSizing !== 'border-box') mx += (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0); if (mx > ch) res += mx - ch; }
    }
    r.setProperty('--dock-res', res + 'px');
  }
  function setRatePop(open) { var p = $('ratepop'), b = $('speedbtn'); if (!p || !b) return; p.hidden = !open; b.setAttribute('aria-expanded', String(open)); }
  function pickRate(v) { ST.rate = normRate(v); lsSet(K_RATE, ST.rate); setRate(); updatePlayerUI(); tick(); }   // スライダー/1.0戻しボタン共通。ポップオーバーは開いたまま(ドラッグ継続・外タップ/Escapeで閉じる)
  /* WUG2 改善①: 文再生の2ボタンは本文へ挿入せず、固定の#floatstack内#sp(dock上端+12px基準)に常設。選択文が変わってもDOM・座標は不変(リフロー0)。 */
  function placePanel(force) {   // 選択した文の「この文だけ再生」「ここから再生」を#spに出す(文クリック自体は再生しない=REF)
    var tgt = ST.sel, sp = $('sp'); if (!sp) return;
    var show = !!tgt && !!sentEls[tgt] && ST.mode === 'listen' && route.name === 'player' && !tutOn;
    if (!show) { sp.hidden = true; sp.dataset.sid = ''; return; }
    if (!force && !sp.hidden && sp.dataset.sid === tgt) return;
    sp.dataset.sid = tgt;
    sp.innerHTML = '<button type="button" class="from" data-solosid="' + tgt + '">&#9654; この文だけ再生</button><button type="button" class="from" data-fromsid="' + tgt + '">&#9654; ここから再生</button>';
    sp.hidden = false;
    ensureSentVisible(sentEls[tgt]);
  }
  function ensureSentVisible(sentEl) {   // 選択文がフローティング操作の陰に入る場合だけ、文末が見える最小量スクロール(文が上端を超えない)。可視帯内ならスクロール0
    var b = visBox(), sr = sentEl.getBoundingClientRect(), dy = sr.bottom - (b.bottom - 4);
    if (dy <= 0) return;
    dy = Math.min(dy, sr.top - (b.top + 8));
    if (dy > 0) window.scrollBy(0, dy);
  }
  /* WUG A-2「この文だけ再生」: 選択した一文の開始位置から再生し、その文の終了位置で一時停止する(次の文へ進まない)。既存の同期データ(sync_*.json の start/end)を使用。
     未準備(読込直後でまだ開始位置へ移っていない)間は armed=false で終了判定をしない。ユーザーの停止/シーク/レベル切替/次の再生で解除。 */
  var solo = null;
  function playSolo(slug, sd) {
    solo = null; playFrom(slug, sd.start);
    solo = { slug: slug, level: effLv(slug), sid: sd.sid, start: sd.start, end: sd.end, armed: false, at: Date.now() };
  }
  function soloCheck() {
    if (!solo) return;
    if (!cur || cur.slug !== solo.slug || cur.level !== solo.level || !A.src) { solo = null; return; }
    var t = A.currentTime;
    if (!solo.armed) { if (!A.seeking && t >= solo.start - 0.3 && t < solo.end) solo.armed = true; return; }
    if (t >= solo.end - 0.02) { solo = null; A.pause(); }
  }
  /* Phrase/Word個別音声(既存音声がある項目のみ)。本編の音声とは別要素で再生し、再生中は本編を一時停止する */
  var PA = new Audio(), paNow = null;
  PA.addEventListener('timeupdate', function () { if (paNow && paNow.end != null && PA.currentTime >= paNow.end) stopItemAudio(); });
  PA.addEventListener('ended', function () { stopItemAudio(); });
  function stopItemAudio() { if (paNow == null) return; PA.pause(); paNow = null; Array.prototype.forEach.call(document.querySelectorAll('.pwplay.on'), function (b) { b.classList.remove('on'); b.innerHTML = IC.play; }); }
  /* ---------- 先読み(USER-TEST-FEEDBACK ③案3・2026-11-25 ユーザー正式決定 §3。Web版) ----------
     仕様: 記事一覧=先読みなし / 記事ページ入場=本編冒頭5秒(128kbps CBR=80,000B)をRange取得 / 「学ぶ」入場=該当レベルの単語・表現clipを丸ごと取得(fetch→Blob URL)。
     本編の全編先読みはしない(preload=autoは使わない)。再生ボタンは先読みPromiseを待たない。離脱・レベル切替で未完了はAbort。
     【本編冒頭の先読み(U2・2026-11-26)】fetchのRange先読みは<audio>に再利用されない(公開CDN=GitHub Pagesは Vary: Accept-Encoding。fetchとmedia要素でAccept-Encodingが違いHTTPキャッシュ上は別エントリ。media要素は常に Range bytes=0- を出す)ため、再生側と同じmedia取得経路=隠し<audio preload=metadata>で先読みする(PF_WEB.main)。Aが後で同じURLを取得すると冒頭分はHTTPキャッシュから供給され再取得されない(実測 docs/research/USER-TEST-FEEDBACK-UI-FUNCTION-IMPROVEMENT-01/U2_BODY_PRELOAD/RESULT_U2.md)。取得量はブラウザの判断(公開CDN実測 約50〜100KB≒冒頭3〜6秒)。WebKit系(Safari/iOS)は実測で約500KB取得するため行わない(PF_WEBKIT)。native hookのmain(url, bytes, signal)は契約として残す。
     clipの先読みは直列(同時1本)で、先読みが済んでいないclipをtapしたら進行中の先読みを中止して従来URLで再生する(回線帯域をtapした再生へ譲る)。
     実装差替hook契約(M6): アプリは同じapp.jsを同梱するため、先読みの実体は window.EigoHost.prefetch で差し替えられる。
       EigoHost.prefetch = { clip(url, signal) -> Promise<再生用URL|null>, main(url, bytes, signal) -> Promise<void>, release(playUrl) -> void }
       adapter存在時(EigoHost.mode が 'browser' 以外)で prefetch 未定義なら既定no-op(blob:URLをnative playerへ渡さない)。詳細=docs/research/USER-TEST-FEEDBACK-UI-FUNCTION-IMPROVEMENT-01/PREFETCH_HOOK_CONTRACT_11.md */
  var PF_MAIN_BYTES = 80000, PF_TTL_MS = 540000;   // 128kbps x 5s / HTTPキャッシュ(max-age=600)より短い有効期間
  /* WebKit系(Safari・iOSの全ブラウザ。UA判定)では先読みを行わない。実測(Windows版WebKit): (1)Range fetchの結果を<audio>が再利用せず先読み80KBとは別に本編を0から再取得=80KBが無駄 (2)blob:のaudio/mpegは再生できない(MEDIA_ERR_SRC_NOT_SUPPORTED=従来URLへ再試行となり先読みなしより遅い)。(3)本編を隠し<audio preload=metadata>で先読みする方式(U2)もWindows版WebKitでは約500KBを取得し冒頭5秒に収まらない(buffered不明)。実機Safari/iOSは未確認のため、効果が確認できるまでChromium系のみ有効。Blobが再生できない環境を実行時に検出したら以後のclip先読みも止める(pfBlobFail) */
  var PF_UA = String((window.navigator && navigator.userAgent) || ''), PF_WEBKIT = (/AppleWebKit/.test(PF_UA) && !/(Chrome|Chromium|Edg|OPR|SamsungBrowser)\//.test(PF_UA)) || /(CriOS|FxiOS|EdgiOS)/.test(PF_UA), pfBlobFail = false;
  var pfClip = {}, pfBlobOrig = {}, pfMain = {};   // clip: 絶対URL -> {play:blob URL|null, ctl, done, bad} / blob URL -> 元URL / main: 絶対URL -> {t, ctl, done}
  var PF_PRE = {};   // 本編先読み用の隠し<audio>: 絶対URL -> 要素(Web既定実装のみ。native hookは使わない)
  function pfPreRelease(u) { var e = PF_PRE[u]; if (!e) return; delete PF_PRE[u]; try { e.removeAttribute('src'); e.load(); } catch (x) { } }
  var PF_WEB = {
    clip: function (url, signal) {
      return fetch(url, { signal: signal, cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('clip ' + r.status); return r.arrayBuffer(); })   // no-store: HTTPキャッシュを読み書きしない(Vary:Accept-Encodingで<audio>が作った同じURLのキャッシュを壊し、tapが遅くなるのを防ぐ。データはBlobが保持)
        .then(function (buf) { return URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' })); });
    },
    main: function (url, bytes, signal) {   // 本編冒頭の先読み(U2): 再生用Aとは別の隠し<audio preload=metadata>にsrcを設定する(fetch/Blobではない)。<audio>同士は同じメディア取得経路(Range bytes=0-・Accept-Encoding identity)でHTTPキャッシュを共有するため、Aが後で同じURLを取得するとき冒頭分をキャッシュから受ける。取得量はブラウザの<audio preload=metadata>の判断(実測 約16〜90KB=冒頭1〜5秒)
      return new Promise(function (resolve, reject) {
        pfPreRelease(url);
        var e = document.createElement('audio'), fin = false, to = 0, evs = ['loadeddata', 'canplay', 'suspend'];
        function done(ok, err) {
          if (fin) return; fin = true; clearTimeout(to);
          evs.forEach(function (n) { e.removeEventListener(n, onOk); }); e.removeEventListener('error', onErr);
          if (signal) signal.removeEventListener('abort', onAbort);
          if (ok) resolve(); else reject(err || new Error('main prefetch'));
        }
        function onOk() { done(true); }
        function onErr() { if (PF_PRE[url] === e) pfPreRelease(url); done(false, new Error('main prefetch error')); }
        function onAbort() { if (PF_PRE[url] === e) pfPreRelease(url); done(false, new Error('abort')); }
        evs.forEach(function (n) { e.addEventListener(n, onOk); }); e.addEventListener('error', onErr);
        if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener('abort', onAbort); }
        to = setTimeout(function () { if (e.readyState < 1) { if (PF_PRE[url] === e) pfPreRelease(url); done(false, new Error('main prefetch timeout')); } else done(true); }, 15000);   // 15秒たってもメタデータすら取れなければ失敗扱いで解放(オフライン等。再生は従来どおり)。取得済みなら完了扱い(要素は保持して再生側のキャッシュ再利用に任せる)
        e.preload = 'metadata'; PF_PRE[url] = e; e.src = url;
      });
    },
    mainRelease: function (url) { pfPreRelease(url); },   // 離脱・レベル切替・再生開始後(playing)に要素を解放(接続・メモリを持ち続けない)
    release: function (u) { try { URL.revokeObjectURL(u); } catch (e) { } }
  };
  var PF_NOOP = { clip: function () { return Promise.resolve(null); }, main: function () { return Promise.resolve(); }, release: function () { } };
  function pfImpl() {
    var h = window.EigoHost;
    if (h && h.prefetch) return h.prefetch;
    if (h && h.mode && h.mode !== 'browser') return PF_NOOP;   // native adapter(M6): 既定no-op
    if (PF_WEBKIT) return PF_NOOP;   // Web既定実装はWebKit系では使わない(上記)。差替hook(native)はUAに関わらず使う
    return PF_WEB;
  }
  function pfReleaseClip(u) {
    var c = pfClip[u]; if (!c) return;
    if (c.ctl) { try { c.ctl.abort(); } catch (e) { } }
    if (c.play) { if (PA.src === c.play) { PA.pause(); if (paNow) stopItemAudio(); } try { pfImpl().release(c.play); } catch (e) { } delete pfBlobOrig[c.play]; }   // M7: 再生停止の後にrevoke
    delete pfClip[u];
  }
  function pfSync() {   // 画面状態(経路・モード・レベル・記事)に合わせて先読みを開始/中止。冪等
    var want = {}, wantMainUrl = null, impl = pfImpl(), onPlayer = route && route.name === 'player' && !tutOn, slug = onPlayer && item(route.arg) ? route.arg : null;   // W13 ②: item()で解決できない記事(review_only含む)は先読みしない
    if (onPlayer && ART[slug]) {
      if (ST.mode === 'learn' && !pfBlobFail && PWI && PWI.length) PWI.forEach(function (x) { if (x && x.audio && x.audio.url && x.audio.start == null) want[x.audio.url] = 1; });
      wantMainUrl = audioUrl(slug, effLv(slug));
    }
    Object.keys(pfClip).forEach(function (u) {   // 完了済みは同じ記事・レベルの範囲で保持(learn<->listen往復で再取得しない)。未完了は不要なら中止
      var c = pfClip[u], keep = false;
      if (onPlayer && ART[slug]) { var inLvl = PWI && PWI.some(function (x) { return x && x.audio && x.audio.url === u; }); keep = !!inLvl && !pfBlobFail && (c.done || !!want[u]); }
      if (!keep) pfReleaseClip(u);
    });
    Object.keys(pfMain).forEach(function (u) { var m = pfMain[u]; if (u === wantMainUrl) return; if (m.ctl) { try { m.ctl.abort(); } catch (e) { } delete pfMain[u]; } if (impl.mainRelease) { try { impl.mainRelease(u); } catch (e) { } } });   // 離脱・レベル切替: 未完了は中止して破棄(従来どおり)。完了済みの記録はTTLまで残す(再入場で再呼出ししない=契約)が、隠し<audio>は解放する(先頭分はHTTPキャッシュに残り、再生側のAが再利用する)
    pfWant = Object.keys(want); pfPump();
    if (wantMainUrl) {
      var m = pfMain[wantMainUrl], fresh = m && (m.ctl || (m.done && Date.now() - m.t < PF_TTL_MS && (!impl.mainRelease || PF_PRE[wantMainUrl])));   // Web既定は隠し<audio>が解放済み(離脱後の再入場)なら作り直す(先頭分はHTTPキャッシュから読むので通信は増えない)。native hookは従来どおり記録だけでTTL内は再呼出ししない
      if (!fresh && !(A.src && stripQ(A.src) === stripQ(wantMainUrl))) {   // 同じ音声が設定済み・再生中なら先読みしない
        var mctl = (typeof AbortController === 'function') ? new AbortController() : null, mm = pfMain[wantMainUrl] = { t: Date.now(), ctl: mctl, done: false }, u2 = wantMainUrl, mp;
        try { mp = impl.main(u2, PF_MAIN_BYTES, mctl && mctl.signal); } catch (e) { mp = Promise.reject(e); }
        Promise.resolve(mp).then(function () { mm.ctl = null; mm.done = true; mm.t = Date.now(); }, function () { if (pfMain[u2] === mm) delete pfMain[u2]; });
      }
    }
  }
  function pfMainYield(url) {   // 再生要求でAのsrcを設定する直前: 同じ本編の未完了の先読みを中止する。中止しないと<audio>の取得が先読みのcache書込の完了待ち+続きの再取得で、先読みなしより遅くなる(実測: 回線を絞った入場直後のclick)
    var m = pfMain[url]; if (m && m.ctl) { try { m.ctl.abort(); } catch (e) { } delete pfMain[url]; }
  }
  var pfWant = [], pfPaused = false;
  function pfPump() {   // clip先読みは直列(同時1本): 帯域を先読みで埋めず、tapした再生・他の通信を妨げない
    if (pfPaused) return;
    var impl = pfImpl();
    for (var i = 0; i < pfWant.length; i++) { var q = pfClip[pfWant[i]]; if (q && q.ctl) return; }   // 進行中あり
    for (var j = 0; j < pfWant.length; j++) {
      var u = pfWant[j];
      if (pfClip[u] || (pfFail[u] || 0) >= 2 || stripQ(PA.src) === stripQ(u)) continue;   // 再取得しない / 再生中・設定済みは先読みしない
      var ctl = (typeof AbortController === 'function') ? new AbortController() : null, c = pfClip[u] = { play: null, ctl: ctl, done: false }, pr;
      try { pr = impl.clip(u, ctl && ctl.signal); } catch (e) { pr = Promise.reject(e); }
      Promise.resolve(pr).then(function (pu) {
        if (pfClip[u] !== c) { if (pu && /^blob:/.test(pu)) { try { impl.release(pu); } catch (e) { } } return; }   // 中止後に届いた分は捨てる
        c.ctl = null; c.done = true; if (pu) { c.play = pu; pfBlobOrig[pu] = u; }
        pfPump();
      }, function () { if (pfClip[u] === c) { delete pfClip[u]; pfFail[u] = (pfFail[u] || 0) + 1; } pfPump(); });   // 失敗=従来動作(URL再生)へ。同じ項目は2回まで再試行
      return;
    }
  }
  var pfFail = {};
  function pfYieldClips() {   // 先読み未完了のclipをtap: 進行中の先読みを中止し(帯域をtapした再生へ譲る)、再生が始まるまで先読みを止める
    pfPaused = true; clearTimeout(pfYieldClips.t); pfYieldClips.t = setTimeout(pfResume, 5000);
    Object.keys(pfClip).forEach(function (u) { var c = pfClip[u]; if (c && c.ctl) { try { c.ctl.abort(); } catch (e) { } delete pfClip[u]; } });
  }
  function pfResume() { clearTimeout(pfYieldClips.t); if (!pfPaused) return; pfPaused = false; pfPump(); }
  function pfClipUrl(au) {   // 再生に使うURL: 先読み済みBlob URLがあれば優先、無ければ従来のURL(未完了でも待たない)
    var c = au && au.start == null ? pfClip[au.url] : null;
    return c && c.play && !c.bad ? c.play : null;
  }
  ['playing', 'pause', 'ended'].forEach(function (n) { PA.addEventListener(n, function () { if (pfPaused) pfResume(); }); });
  A.addEventListener('playing', function () { if (A.src) pfPreRelease(A.src); });   // Aが再生を始めたら、同じURLの先読み用の隠し<audio>は役目を終えるので解放(接続・メモリを持たない)
  PA.addEventListener('error', function () {   // Blob再生に失敗したら従来URLで1回だけ再試行
    var o = pfBlobOrig[PA.src]; if (!o || !paNow) return;
    var c = pfClip[o]; if (c) c.bad = true;
    pfBlobFail = true;   // この環境はBlob音声を再生できない: 以後のclip先読みを止める(次のpfSyncで保持分も解放)
    PA.src = o; var p = PA.play(); if (p && p.catch) p.catch(function () { });
    pfSync();
  });
  function playItemAudio(i) {
    var x = PWI[i]; if (!x || !x.audio) return;
    var same = paNow && paNow.i === i; stopItemAudio(); if (same) return;
    A.pause();
    var pfu = pfClipUrl(x.audio); if (!pfu) pfYieldClips(); PA.src = pfu || (x.audio.url + (x.audio.start != null ? '#t=' + x.audio.start + ',' + x.audio.end : '')); paNow = { i: i, end: x.audio.end != null ? x.audio.end : null };
    var p = PA.play(); if (p && p.catch) p.catch(function (e) { if (e.name !== 'AbortError') console.warn('item audio', e.name); });
    var b = document.querySelector('[data-pwplay="' + i + '"]'); if (b) { b.classList.add('on'); b.innerHTML = IC.pause; }
  }
  function playReviewAudio(au) {   // WUI4 改善②: 1タップで再生/再タップで先頭から。評価・スケジュール・答え表示には不干渉。本編は一時停止(既存item音声と同じ)
    if (!au || !au.url) return;
    stopItemAudio(); A.pause();
    PA.src = au.url + (au.start != null ? '#t=' + au.start + ',' + au.end : ''); paNow = { i: 'review', end: au.end != null ? au.end : null };
    var p = PA.play(); if (p && p.catch) p.catch(function (e) { if (e.name !== 'AbortError') console.warn('review audio', e.name); });
  }
  function updatePlayerUI() {
    if (route.name !== 'player') return;
    var slug = route.arg, it = item(slug); if (!it) return;
    var on = isCur(slug) && cur.level === effLv(slug), d = on ? (isFinite(A.duration) && A.duration > 0 ? A.duration : lvTotal(slug, effLv(slug))) : lvTotal(slug, effLv(slug));
    var playing = on && !A.paused;
    var sk = $('seek'); if (!sk) return;
    var sp = on ? 0 : savedPos(slug, effLv(slug));
    if (document.activeElement !== sk) sk.value = on && d ? Math.min(1000, Math.round(A.currentTime / d * 1000)) : (d ? Math.round(sp / d * 1000) : 0);
    sk.disabled = !on;
    $('tcur').textContent = fmt(on ? A.currentTime : sp); $('ttot').textContent = fmt(d);
    $('pp').innerHTML = playing ? IC.pause : IC.play; $('pp').setAttribute('aria-label', playing ? '一時停止' : '再生');
    $('back10').disabled = $('fwd10').disabled = !on;
    var rtxt = ST.rate.toFixed(2) + 'x'; $('speedbtn').textContent = rtxt; $('speedbtn').setAttribute('aria-label', '再生速度 ' + rtxt);
    var rs = $('ratespd'); if (rs) { if (document.activeElement !== rs || +rs.value !== ST.rate) rs.value = String(ST.rate); rs.setAttribute('aria-valuetext', '再生速度 ' + rtxt); }
    var rv = $('rateval'); if (rv) rv.textContent = rtxt;
    var rr = $('ratereset'); if (rr) rr.classList.toggle('on', ST.rate === 1);
    var chip = '<span class="chip lv' + (effLv(slug) === 'adv' ? 'adv' : '') + '">' + lvChipText(slug) + '</span>';
    $('nowlv').innerHTML = on ? ('再生中のレベル: ' + chip) : (chip + (sp > 1 ? ' 前回の続き(' + fmt(sp) + ')から再生します <button type="button" class="linkbtn" data-restart="1">最初から</button>' : ' 先頭から再生します'));
  }
  function enterPlayer(slug) {
    if (!item(slug)) return;   // W13 ②: 「記事が見つかりません」表示のページは記事データを取得・描画しない(review_only行の縮約データをプレイヤーに載せない)
    if (itemProblem(item(slug))) return;   // 委任_03: catalog行の不備な記事も取得・描画しない: 「記事が見つかりません」表示のページは記事データを取得・描画しない(review_only行の縮約データをプレイヤーに載せない)
    ensureArt(slug, { use: true }).then(function () { if (route.name === 'player' && route.arg === slug) { if (!NATIVE_ART) reconcileAudio(slug); renderContent(); updatePlayerUI(); } })   // 委任_11: 取得が遅れて開けた時も、暫定(catalog)の音声を組の音声へ揃える(同じ版なら何もしない)
      .catch(function (e) { if (route.name !== 'player' || route.arg !== slug) return; var c = $('pcontent'); if (c) c.innerHTML = '<div class="empty">読み込みエラー: ' + esc(e.message) + '</div>'; });   // 委任_14 R2: 遅れて失敗しても、今の画面が別記事なら書き換えない
    if (ART[slug]) { renderContent(); }
    updatePlayerUI();
  }

  /* ---------- ミニプレイヤー(A-10: 再生中の記事のプレイヤー画面では非表示=固定プレイヤーと重複させない。ホーム/検索/一覧等では継続操作) ---------- */
  function renderMini() {
    var m = $('mini'), show = cur && A.src && route.name !== 'player' && !tutOn;   // 視聴ページ内はdock(再生操作)があるためミニ非表示(WUR D1)。ホーム/検索等では継続
    document.body.classList.toggle('nomini', !show);
    if (!show) { m.hidden = true; return; }
    var it = item(cur.slug);
    if (!it) { m.hidden = true; document.body.classList.add('nomini'); return; }   // W13 ②: 記事として解決できない(review_only・消えた)再生中slugではミニプレイヤーを出さない。旧: thumbHtml(undefined)で例外
    if (!m.firstChild || m.dataset.slug !== cur.slug) {
      m.dataset.slug = cur.slug;
      m.innerHTML = '<div class="miniin">' + thumbHtml(it, false) + '<div class="mt" data-open="' + cur.slug + '"><b>' + esc(it.title_ja) + '</b><span id="minilv"></span></div><button type="button" class="mpp" id="minipp" aria-label="再生/一時停止"></button><div class="bar" id="minibar"></div></div>';
    }
    m.hidden = false;
    var playing = !A.paused;
    $('minipp').innerHTML = playing ? IC.pause : IC.play;
    $('minilv').textContent = LV[cur.level] + ' · ' + fmt(A.currentTime) + (cur.queue ? ' · 連続再生 ' + (cur.qi + 1) + '/' + cur.queue.length : '');
    var d = isFinite(A.duration) && A.duration > 0 ? A.duration : 1; $('minibar').style.width = Math.min(100, A.currentTime / d * 100) + '%';
  }
  /* ---------- ルーティング ---------- */
  var route = { name: 'home', arg: null, qs: new URLSearchParams() };
  var fromHash = null, curHash = null;   // WUG A-3: アプリ内の遷移元(画面の種類が変わった時だけ更新。連続再生で記事→記事へ進んでも遷移元は保持)
  var BACK_LAB = { home: 'ホーム', list: '一覧', search: '検索', review: '復習帳', me: 'マイページ', fav: 'お気に入り' };
  function backInfo() {
    if (route.name === 'me' && route.arg === 'saved') return { hash: '#/me', label: 'マイページに戻る' };   // ダウンロードした記事の一覧画面の戻り先は常にマイページ
    var h = fromHash;
    if (!h || h === curHash || h.indexOf('#/player') === 0) h = route.name === 'list' ? '#/search' : (route.name === 'fav' ? '#/me' : '#/home');   // 遷移元が不明(直接アクセス等)のときの既定
    var nm = h.slice(2).split(/[\/?]/)[0];
    return { hash: h, label: (BACK_LAB[nm] || 'ホーム') + 'に戻る' };
  }
  function parseHashStr(hs) { var h = hs.slice(1) || '/home', q = h.indexOf('?'), seg = (q < 0 ? h : h.slice(0, q)).split('/').filter(Boolean); return { name: seg[0] || 'home' }; }
  function parseHash() {
    var h = location.hash.slice(1) || '/home', q = h.indexOf('?'), path = q < 0 ? h : h.slice(0, q);
    var seg = path.split('/').filter(Boolean);
    var qs = new URLSearchParams(q < 0 ? '' : h.slice(q + 1));
    ['lv', 'caption'].forEach(function (k) { if (!qs.has(k) && QS.has(k)) qs.set(k, QS.get(k)); });   // 旧URL互換: location.search の ?lv= / ?caption= も受入(hash優先)
    return { name: seg[0] || 'home', arg: seg[1] ? decodeURIComponent(seg[1]) : null, qs: qs };
  }
  function syncModeClass() { document.body.classList.toggle('modelearn', route.name === 'player' && ST.mode === 'learn'); }   // WUI4 改善④: 学ぶ画面のみ淡いブルー背景(復習帳・一覧等は不変)
  function rerender(keepScroll) {
    var y = window.scrollY, v = $('view');
    var html;
    switch (route.name) {
      case 'search': html = viewSearch(); break;
      case 'list': html = viewList(route.qs.get('g') || 'all'); break;
      case 'fav': html = viewFav(); break;
      case 'player': html = viewPlayer(route.arg); break;
      case 'review': html = viewReview(); break;
      case 'me': html = route.arg === 'saved' ? viewMeSaved() : viewMe(); break;
      default: html = viewHome();
    }
    v.innerHTML = html; syncModeClass();
    if (route.name === 'review') mountReview(); else if (reviewCtl) { reviewCtl.destroy(); reviewCtl = null; }
    Array.prototype.forEach.call(document.querySelectorAll('#nav a'), function (a) {
      var t = a.dataset.tab, cur_ = route.name === t || (t === 'search' && route.name === 'list') || (t === 'me' && route.name === 'fav');
      if (cur_) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var dk = $('dock'); dk.hidden = route.name !== 'player'; document.body.classList.toggle('hasdock', route.name === 'player'); setRatePop(false);
    if (route.name === 'player') { enterPlayer(route.arg); }
    setFollow(follow);
    renderMini(); layoutDock();
    if (keepScroll !== false) window.scrollTo(0, y);
  }
  function onRoute() { var prevRoute = route, oldName = curHash ? parseHashStr(curHash).name : null, nh = location.hash || '#/home', nn = parseHashStr(nh).name; if (curHash && curHash !== nh && !(oldName === 'player' && nn === 'player') && oldName !== nn) fromHash = curHash; curHash = nh; route = parseHash(); if (route.name === 'player' && (prevRoute.name !== 'player' || prevRoute.arg !== route.arg)) ST.mode = 'listen'; applyRouteParams();   // WUI4 改善③: 一覧/ホーム/ミニ/戻る/別記事から記事を開く=聴く。同一記事内(?lv=等のhash変更)は維持
 manual = null; ST.sel = null; closeBubble(true); audioSid = null; activePh = null; activeUnit = null; units = []; sentEls = {}; follow = true; placePanel(true); stopItemAudio(); rerender(false); pfSync(); window.scrollTo(0, 0); if (route.name !== 'player') refreshAllArt('list'); }   // 委任_11: 一覧へ戻った時に読込済み記事の差替えを確認
  window.addEventListener('hashchange', onRoute);

  /* ---------- 一覧のうち「refresh」: 再生状態をDOMへ反映(再描画なし) ---------- */
  function refresh(structural) {
    if (structural && route.name !== 'player') {
      Array.prototype.forEach.call(document.querySelectorAll('.card'), function (c) { c.classList.toggle('now', !!cur && c.dataset.open === cur.slug); });
    }
    Array.prototype.forEach.call(document.querySelectorAll('.cardplay'), function (b) {
      var on = isCur(b.dataset.play) && !A.paused;
      b.classList.toggle('on', on); b.innerHTML = on ? IC.pause : IC.play;
      var al = b.getAttribute('aria-label'); if (al) b.setAttribute('aria-label', al.replace(/(一時停止|再生)$/, on ? '一時停止' : '再生'));   // APPUI-B ④ M1: aria表示を動作(再生中=一時停止/それ以外=再生して記事を開く)と一致させる
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lvchip]'), function (c) { var cs = c.getAttribute('data-lvchip'), ce = cs ? effLv(cs) : ST.level; c.textContent = cs ? lvChipText(cs) : LV[ST.level]; c.className = 'chip lv' + (ce === 'adv' ? 'adv' : ''); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-lvname],[data-lvname2]'), function (c) { c.textContent = LV[ST.level]; });
    Array.prototype.forEach.call(document.querySelectorAll('.lvseg button'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.lv === (route.name === 'player' && route.arg ? effLv(route.arg) : ST.level))); });
    updatePlayerUI(); renderMini();
  }

  /* ---------- tick ---------- */
  var raf = 0, touching = false, RESUME_MS = 8000;
  function tick() {
    statTick(); persistPos(false);
    soloCheck(); holdCheck();
    updatePlayerUI(); updateActive(false); if (ST.mode === 'learn') updateCaption(); renderMini();
    var st = snap();
    st.slug = cur && cur.slug; st.level = cur && cur.level; st.t = A.currentTime; st.active = activeUnit && activeUnit.key; st.src = A.src; st.rate = A.playbackRate;
    window.__WUL_STATE = st;
  }
  /* 手動選択の保持(D3/R1): 再生中の手動選択は RESUME_MS(8秒)保持→選択を解除(追従中=follow true の場合のみ現在位置へ復帰)。手動スクロールによる追従解除後の自動復帰は廃止(APP-UI-USERTEST-FIX-01 ⑥): 復帰は「再生位置へ」押下のみ。
     時刻比較型(setTimeoutなし)。表示中記事の再生中のみ。吹き出し表示中は停止し、閉じた時点から再計測(closeBubbleがmanual.atを更新)。一時停止中は無期限保持。 */
  function holdCheck() {
    var now = Date.now();
    if (manual && !A.paused && route.name === 'player' && isCur(route.arg) && cur.level === effLv(route.arg) && !bubbleOpen() && !touching && now - Math.max(manual.at, lastUserScroll) > RESUME_MS) { clearManual('hold'); return; }
  }
  /* 不変条件: (1)全要素で .hl は1個以下 (2)キャプチャの文=強調の文(.sent.hl が無ければキャプチャも文なし)。違反はconsole.warn+data-hl-violations */
  function checkInvariant() {
    var hs = document.querySelectorAll('.hl'), sh = document.querySelector('.sent.hl'), hsid = sh ? sh.dataset.sid : null;
    if (route.name === 'player' && ST.mode === 'listen') {
      var bad = hs.length > 1 ? 'hl>1(' + hs.length + ')' : (capSid !== hsid ? 'cap(' + capSid + ')!=hl(' + hsid + ')' : (manual && hsid !== manual.sid ? 'manual!=hl' : ''));
      if (bad) { hlViol++; document.documentElement.setAttribute('data-hl-violations', String(hlViol)); if (hlViol <= 5) console.warn('WUR invariant violation:', bad); }
    }
    return { hlSid: hsid };
  }
  function snap() {   // 検査用の現在状態(DOMから直接算出)
    var inv = checkInvariant();
    return { paused: A.paused, follow: follow, hlCount: document.querySelectorAll('.hl').length, hlSid: inv.hlSid, capSid: capSid, audioSid: audioSid, manual: manual && manual.sid, bubble: bubbleOpen(), viol: hlViol };
  }
  function loop() { tick(); raf = A.paused ? 0 : requestAnimationFrame(loop); }
  ['play', 'playing'].forEach(function (ev) { A.addEventListener(ev, function () { if (!raf) raf = requestAnimationFrame(loop); refresh(); }); });
  ['pause', 'seeked', 'timeupdate', 'loadedmetadata', 'durationchange'].forEach(function (ev) { A.addEventListener(ev, function () { if (ev === 'pause') persistPos(true); tick(); if (ev === 'pause') refresh(); }); });
  A.addEventListener('play', function () { clearManual('resume'); });      // M1: 停止→再生はどの経路(ミニ▶/ロック画面/キーボード/ボタン)でも手動選択を解除
  A.addEventListener('seeking', function () { clearManual('seek'); if (solo && solo.armed) solo = null; });   // 開始位置への自分のシーク(読込が遅い回線では数秒後に起きる)は armed 前なので無視。armed後のシークは利用者操作
  A.addEventListener('pause', function () { if (solo && solo.armed) solo = null; });
  A.addEventListener('ended', function () { solo = null; });     // 位置操作(seek/±10/ここから再生)も解除
  A.addEventListener('error', function () { console.warn('audio error', A.error && A.error.code, A.src); });
  function onUserScroll(e) {   // 手動スクロール中は追従を止めて操作を妨げない(固定プレイヤー内の操作は除く)
    if (e && e.target && e.target.closest && e.target.closest('#ctl')) return;
    lastUserScroll = Date.now();
    if (follow && route.name === 'player' && ST.mode === 'listen' && isCur(route.arg)) setFollow(false);
  }
  ['wheel', 'touchmove'].forEach(function (ev) { window.addEventListener(ev, onUserScroll, { passive: true }); });
  window.addEventListener('touchstart', function () { touching = true; }, { passive: true });
  window.addEventListener('touchend', function () { touching = false; lastUserScroll = Date.now(); }, { passive: true });
  window.addEventListener('keydown', function (e) { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].indexOf(e.key) >= 0 && !(e.target && /INPUT|BUTTON/.test(e.target.tagName)) && !(e.key === ' ' && spaceEligible(e))) onUserScroll(); });
  /* ECUI B(PC): キーボード。Space=再生/一時停止(フォーカスが button/input(range含む)/select/textarea/summary/.wk に無く、吹き出し・チュートリアル・速度popが開いていない時のみ。既存の Space=スクロール->追従解除 と競合しない)、
     ←/→=±10秒(既存ボタン相当。range/select/textarea操作中は無効)、復習帳 1〜4=4段階評価(答え表示後のボタンが出ている時のみ)。Esc は既存。新しい学習仕様なし(既存操作の入力手段追加のみ) */
  var KB_BLOCK = 'button,input,select,textarea,summary,[contenteditable="true"],.wk';
  function kbOverlayOpen() { var rp = $('ratepop'); return tutOn || bubbleOpen() || !!(rp && !rp.hidden); }
  function spaceEligible(e) {
    return e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.isComposing && route.name === 'player' && !kbOverlayOpen() && !(e.target && e.target.closest && e.target.closest(KB_BLOCK));
  }
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    var tg = e.target, ed = tg && tg.closest && tg.closest('input,select,textarea,[contenteditable="true"]');
    if (route.name === 'player') {
      if (spaceEligible(e)) {
        e.preventDefault(); if (e.repeat) return;
        var sl = route.arg; clearManual('resume'); if (isCur(sl) && cur.level === effLv(sl)) togglePlay(); else startPlay(sl, {}); setFollow(true); return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.shiftKey && !ed && !kbOverlayOpen() && isCur(route.arg) && cur.level === effLv(route.arg)) {
        e.preventDefault(); solo = null; clearManual('seek');
        A.currentTime = e.key === 'ArrowLeft' ? Math.max(0, A.currentTime - SKIP) : Math.min((A.duration || 1e9) - 0.05, A.currentTime + SKIP); tick(); return;
      }
    }
    if (route.name === 'review' && /^[1-4]$/.test(e.key) && !e.shiftKey && !e.repeat && !ed && !tutOn) {
      var gb = document.querySelectorAll('.srs-sess[data-srs-view=answer] [data-srs-grade]');
      if (gb.length === 4) { e.preventDefault(); gb[+e.key - 1].click(); }
    }
    if (e.key === 'Enter' && tg && tg.matches && tg.matches('.card[data-open]') && !tutOn) { e.preventDefault(); tg.click(); }
  });
  ['pointerover', 'focusin', 'touchstart'].forEach(function (ev) {   // 承継実装1: 再生前に article を先読みし、クリック時に真値(article)で再生できる可能性を上げる
    document.addEventListener(ev, function (e) { var b = e.target && e.target.closest && e.target.closest('[data-play]'); if (b && ST.cat && item(b.dataset.play)) ensureArt(b.dataset.play).catch(function () { }); }, { passive: true });
  });
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && bubbleOpen()) { closeBubble(); return; } if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('wk')) { e.preventDefault(); e.target.click(); } });
  document.addEventListener('input', function (e) { var t = e.target; if (t && t.id === 'ratespd') pickRate(t.value); });   // ドラッグ中も即時に再生速度へ反映(停止・再開始なし)
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var rp = $('ratepop'); if (rp && !rp.hidden) { setRatePop(false); var sb = $('speedbtn'); if (sb) sb.focus(); } } });
  window.addEventListener('pagehide', function () { persistPos(true); statFlush(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden) persistPos(true); else refreshAllArt('resume'); });
  window.addEventListener('online', function () { refreshAllArt('online'); });
  window.addEventListener('pageshow', function (e) { if (e && e.persisted) refreshAllArt('pageshow'); });   // bfcache復帰(visibilitychangeが来ない場合がある)

  function setMode(m) {
    ST.mode = m; clearManual('mode'); syncModeClass();
    Array.prototype.forEach.call(document.querySelectorAll('.modeseg button'), function (x) { x.setAttribute('aria-pressed', String(x.dataset.mode === ST.mode)); });
    renderContent(); setFollow(true);
  }
  /* ---------- 手動選択・吹き出し(WUR 委任_02c S2) ---------- */
  var GLOSS = {};
  /* WUG R2(b) 来歴ガード(実行時): 吹き出しに出す訳の出所が2つ(学習データ PWI と glossary.ja)あるとき、食い違う語は吹き出しを出さない(文クリックへ降格)。
     未検査の訳を表示しない。両者はどちらも確定gloss由来のはずなので、通常は不一致0(ビルド時検査 tools/verify_gloss_provenance_01.py と対)。 */
  function jaPlain(h) { var d = document.createElement('div'); d.innerHTML = String(h == null ? '' : h); return d.textContent.replace(/\s+/g, ' ').trim(); }
  function crossCheckGloss(gd, L, slug) {
    var items = PWCard.buildPWItems(L, '', ''), vocab = L.vocab || [];
    gd.provMismatch = [];
    Object.keys(gd.byKey).forEach(function (key) {
      var e = gd.byKey[key], g = e.gl || {};
      if (e.vi == null || !vocab[e.vi]) return;
      var nh = PWCard.normEn(vocab[e.vi].heading), x = null;
      for (var i = 0; i < items.length; i++) if (PWCard.normEn(items[i].en) === nh) { x = items[i]; break; }
      if (!x || !x.ja) return;   // PWIに訳が無い=glossary.ja単独(ビルド時検査の対象)
      var a = jaPlain(x.jaHtml ? x.ja : esc(x.ja)), b = jaPlain(esc(g.ja || ''));
      if (a !== b) { e.ok = false; e.provMismatch = true; gd.provMismatch.push({ key: key, form: e.form, pwi: a, glossary: b }); console.info('WUR gloss provenance mismatch (bubble hidden):', slug, effLv(slug), e.form, JSON.stringify(a), '!=', JSON.stringify(b)); }
    });
  }
  function glossFor(slug) {   // パート単位の内容照合(M3)。不一致パートは語クリックを文クリックへ降格(記事全体は止めない)
    var lvg = effLv(slug), k = slug + '|' + lvg, d = ART[slug];
    if (!d) return { byKey: {}, parts: [], okParts: 0, ngParts: 0 };
    if (!GLOSS[k]) {
      GLOSS[k] = WURBubble.checkLevel(d.art.levels[lvg]);
      GLOSS[k].parts.forEach(function (p) { if (!p.ok) console.info('WUR glossary mismatch (word click disabled for this part):', slug, lvg, p.key, p.reasons.join('; ')); });
      crossCheckGloss(GLOSS[k], d.art.levels[lvg], slug);
    }
    return GLOSS[k];
  }
  function markWords(root, gd) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-hl]'), function (w) {
      var e = gd.byKey[w.getAttribute('data-hl')];
      if (e && e.ok && w.closest('.sent')) { w.classList.add('wk'); w.setAttribute('role', 'button'); w.tabIndex = 0; w.setAttribute('aria-haspopup', 'dialog'); }
    });
  }
  var bubEntry = null, bubWord = null, bubAdj = 0;   // bubAdj: この吹き出しを出すために背景をずらした回数(上限2。無限ループ防止)
  function bubbleOpen() { var b = $('bubble'); return !!b && !b.hidden; }
  function markWordSel(w) {   // WUG A-5: 選択中のPhrase/Word(本文中)を淡いブルーで強調。常に1つだけ。吹き出しが閉じたら解除
    Array.prototype.forEach.call(document.querySelectorAll('.wsel'), function (e) { e.classList.remove('wsel'); });
    if (w && w.classList) w.classList.add('wsel');
  }
  function closeBubble(quiet) {
    var b = $('bubble'); if (!b) return;
    markWordSel(null);
    var was = !b.hidden;
    b.hidden = true; bubWord = null; bubEntry = null; bubAdj = 0;
    if (b.parentNode !== document.body) document.body.appendChild(b);
    b.className = ''; b.removeAttribute('style');
    capForce(false);
    var cj = $('jacap'); if (cj) { cj.classList.remove('hasw'); layoutDock(); }
    if (was && manual) manual.at = Date.now();   // R1: 吹き出しを閉じてから8秒を再計測
  }
  function setManual(sid, wordEl) {
    manual = { sid: sid, wordEl: wordEl || null, at: Date.now() }; ST.sel = sid;
    placePanel(true); syncView();
  }
  function clearManual(reason) {   // reason: resume(再生開始/再開)/seek(位置操作)/hold(8秒経過)/toggle(同一文再クリック)/level/mode
    var had = !!manual || bubbleOpen();
    manual = null; ST.sel = null; closeBubble(true);
    if (!had) return;
    placePanel(true); syncView();
    if (reason === 'resume' || (reason === 'hold' && follow)) { follow = true; lastUserScroll = 0; setFollow(true); }   // APP-UI-USERTEST-FIX-01 ⑥: hold(8秒経過)は選択解除のみ。利用者のスクロールで追従解除済み(follow=false)なら勝手に戻さない   // 現在位置の文へ強調・キャプチャ・スクロールが復帰(原文§2-3)
  }
  function bubbleModel(entry) {
    var d = ART[route.arg], L = d.art.levels[effLv(route.arg)], g = entry.gl || {}, x = null, idx = -1;
    if (entry.vi != null && L.vocab && L.vocab[entry.vi]) {   // R2: viがある項目はpwcard.js(buildPWItem)の出力から作る
      var nh = PWCard.normEn(L.vocab[entry.vi].heading);
      for (var i = 0; i < PWI.length; i++) if (PWCard.normEn(PWI[i].en) === nh) { idx = i; break; }
      if (idx >= 0) x = PWI[idx];
    }
    var ja = x && x.ja ? (x.jaHtml ? x.ja : esc(x.ja)) : esc(g.ja || '');
    /* ⑦: save=復習帳へ保存できる。従来=PWI項目に対応する時(idx>=0)のみ → 下線のみ(lk3)も、保存可能(lk3Resolve: 曖昧・太字重複でない)なら保存ボタンを出す。
       「学ぶ画面で詳しく見る」(more)は従来どおりPWI対応時のみ */
    var save = idx >= 0 || (entry.lk === 'lk3' && entry.vi == null && !!lk3Resolve(L, g.en || ''));
    return { en: x ? x.en : (g.en || entry.form), ja: ja, idx: idx, audio: !!(x && x.audio), more: idx >= 0, save: save };
  }
  function openBubble(entry, wordEl) {
    var b = $('bubble'), m = bubbleModel(entry);
    bubEntry = entry; bubWord = wordEl; markWordSel(wordEl);
    b.innerHTML = '<div class="bub-hd"><span class="bub-lab">本文中の意味</span><button type="button" class="bub-x" id="bubclose" aria-label="吹き出しを閉じる">&times;</button></div>' +
      '<div class="bub-en" lang="en">' + esc(m.en) + '</div><div class="bub-ja" lang="ja">' + m.ja + '</div>' +
      ((m.audio || m.more || m.save) ? '<div class="bub-act">' + (m.audio ? '<button type="button" class="pwplay" data-pwplay="' + m.idx + '" aria-label="' + esc(m.en) + ' の音声を再生(本編は一時停止します)">' + IC.play + '</button>' : '') +
        (m.save ? (function () { var on = store.isSaved(route.arg, effLv(route.arg), m.en); return '<button type="button" class="save bub-save' + (on ? ' on' : '') + '" data-save="' + esc(m.en) + '" aria-pressed="' + on + '">' + (on ? '保存済' : '保存') + '</button>'; })() : '') +
        (m.more ? '<button type="button" class="bub-more" data-bubmore="' + m.idx + '">学ぶ画面で詳しく見る &#8250;</button>' : '') + '</div>' : '');
    b.hidden = false; b.setAttribute('data-lk', entry.lk); bubAdj = 0;
    placeBubble();
  }
  function placeBubble() {
    var b = $('bubble'); if (!b || b.hidden || !bubWord) return;
    var bx = visBox(); if (bx.bottom - bx.top < 240) bx = visBox({ nofloat: true });   // WUG2: 浮遊ボタンを避けた帯域が狭い(横長等)時は従来の帯域(rev06と同一)で吹き出しを配置(吹き出しの出方を劣化させない)
    var band = { top: bx.top + 8, bottom: bx.bottom - 8 };
    var rects = Array.prototype.map.call(bubWord.getClientRects(), function (r) { return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }).filter(function (r) { return r.right - r.left > 1; });
    if (rects.length && (rects[rects.length - 1].bottom < band.top || rects[0].top > band.bottom)) { closeBubble(); return; }   // 語が画面外へ出たら吹き出しだけ閉じる(文選択は維持)
    var cj = $('jacap');
    if (b.parentNode !== document.body) document.body.appendChild(b);
    b.className = ''; b.style.cssText = 'left:0;top:0;visibility:hidden;max-height:none';
    var bw = b.offsetWidth, bh = b.offsetHeight, vw = document.documentElement.clientWidth;
    var r = WURBubble.layout(rects, band, vw, bw, bh);
    if (!r.fit && r.mode !== 'alt' && rects.length && bubAdj < 2) {   // 上にも下にも全体が入らない: 背景を少しずらして空きを作り再配置(⑥。短い説明の文字切れ・ボタン切れを出さない)
      var sd = WURBubble.scrollNeed(rects, band, bh, window.pageYOffset || 0, Math.max(0, document.documentElement.scrollHeight - innerHeight));
      if (sd) { bubAdj++; b.style.visibility = 'hidden'; window.scrollBy(0, sd); return placeBubble(); }
    }
    if (r.mode === 'alt') {   // 吹き出しが難しい(帯域が狭い横向き等): キャプチャ枠の先頭へ意味行を代替表示(同じ要素を移動)
      b.style.cssText = ''; b.className = 'alt'; capForce(true); cj.insertBefore(b, cj.firstChild); cj.classList.add('hasw'); layoutDock();
      return;
    }
    capForce(false);
    if (cj) { cj.classList.remove('hasw'); layoutDock(); }
    b.className = r.mode; b.style.cssText = 'left:' + Math.round(r.left) + 'px;top:' + Math.round(r.top) + 'px;width:' + Math.round(r.width) + 'px;max-height:' + (r.fit ? Math.ceil(r.maxH) + 1 : Math.floor(r.maxH)) + 'px;--ax:' + Math.round(r.arrowX) + 'px';
  }
  function onWordClick(w) {
    var gd = glossFor(route.arg), e = gd.byKey[w.getAttribute('data-hl')], se = w.closest('.sent');
    if (!e || !e.ok || !se) return false;
    if (bubbleOpen() && bubWord === w) { closeBubble(); return true; }   // 同じ語の再クリック=吹き出しのみ閉じる(文選択は維持)
    setManual(se.dataset.sid, w);
    openBubble(e, w);
    return true;
  }
  window.addEventListener('scroll', function () { if (bubbleOpen()) requestAnimationFrame(placeBubble); }, { passive: true });
  window.addEventListener('resize', function () { if (bubbleOpen()) placeBubble(); });
  if (window.visualViewport) visualViewport.addEventListener('resize', function () { if (bubbleOpen()) placeBubble(); });

  /* ---------- 操作 ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target, b;
    if (bubbleOpen() && !t.closest('#bubble') && !t.closest('.wk')) closeBubble();   // 外タップ: 吹き出しのみ閉じる(文選択は維持)
    if (t.closest('#bubclose')) { closeBubble(); return; }
    if ((b = t.closest('[data-bubmore]'))) {   // 学ぶ画面の同項目へ(詳細を開く)
      var bi = b.dataset.bubmore; clearManual('mode'); setMode('learn');
      var it = document.querySelector('[data-pw="' + bi + '"]'); if (it) { var tg = it.querySelector('.pwtog'); if (tg && tg.getAttribute('aria-expanded') === 'false') tg.click(); it.scrollIntoView({ block: 'center' }); }
      return;
    }
    var rp = $('ratepop'); if (rp && !rp.hidden && !t.closest('#ratepop,#speedbtn')) setRatePop(false);   // 外タップで閉じる
    var rb = t.closest('#ratereset'); if (rb) { pickRate(1); return; }   // 1.0xへ戻すボタン(1案)
    if (tutOn && !t.closest('#tut')) return;
    if ((b = t.closest('[data-lv]'))) { if (b.disabled) return; setLevel(b.dataset.lv); return; }   // 持たないlevelのdisabledボタン(内側のSVG等のクリックを含む)では希望levelを変えない(APP-REVIEW-SINGLE-LEVEL-TRIAL-01 R2)
    if ((b = t.closest('[data-fav]'))) {   // ♡: 登録/解除のみ(カードを開かない・再生しない)。チュートリアル中は上の tutOn 判定で操作不可
      e.stopPropagation();
      if (!favToggle(b.dataset.fav)) toast('お気に入りを保存できませんでした(この端末では保存データを使えません)');
      return;
    }
    if ((b = t.closest('[data-play]'))) {   // 記事カードの再生: ワンタップ・選択中レベル・中間画面なし
      e.stopPropagation();
      var slug = b.dataset.play;
      if (route.name !== 'player') ST.mode = 'listen';   // WUI4 改善③: 一覧(ホーム/検索/ジャンル)の再生=リスニング目的
      /* APPUI-B ④ M1/M2: 再生ボタン=記事ページへ遷移して再生。再生中の記事のボタンは従来どおり一時停止のみ(遷移しない=アイコン/aria表示と動作を一致)。
         一時停止中の現在記事=位置維持で再開(togglePlay)、別記事/未再生=startPlay。いずれもクリック内で同期実行(iOS)し、その後に遷移(route が同記事なら遷移しない) */
      var curHere = isCur(slug) && cur.level === effLv(slug);
      if (curHere && !A.paused) { togglePlay(); return; }
      if (curHere) togglePlay(); else startPlay(slug, {});
      if (route.name !== 'player' || route.arg !== slug) location.hash = '#/player/' + slug;
      return;
    }
    if ((b = t.closest('[data-omakase]'))) { if (route.name !== 'player') ST.mode = 'listen'; var q2 = buildOmakaseQueue(byNew()).queue; if (!q2.length) return; startPlay(q2[0], { queue: q2, qi: 0, at: 0 }); toast('おまかせラジオ: ' + LV[ST.level] + ' · ランダム ' + q2.length + '件'); return; }
    if ((b = t.closest('[data-seq]'))) {
      if (route.name !== 'player') ST.mode = 'listen';
      var items = listItems(b.dataset.g).map(function (x) { return x.slug; });
      if (!items.length) { toast('このジャンルは準備中です'); return; }
      var qq = b.dataset.seq === 'rand' ? shuffle(items) : items;
      startPlay(qq[0], { queue: qq, qi: 0, at: 0 }); toast((b.dataset.seq === 'rand' ? 'ランダム' : '新着順') + 'で連続再生 · ' + LV[ST.level] + ' · ' + qq.length + '件'); return;
    }
    if ((b = t.closest('[data-open]'))) { if (route.name === 'player' && route.arg === b.dataset.open) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } location.hash = '#/player/' + b.dataset.open; return; }
    if (t.closest('[data-back]')) { location.hash = backInfo().hash; return; }   // 履歴を戻るのではなくアプリ内の遷移元へ。再生中の音声には触れない
    if (t.closest('#helpbtn') || t.closest('#tutbtn')) { startTutorial(); return; }
    if (t.closest('#resetbtn')) { [K_LEVEL, K_TUT, K_SAVED, K_STATS, K_RATE, K_POS, K_POSV, K_CAP, K_FAV].forEach(function (k) { try { localStorage.removeItem(k); } catch (er) { } }); if (store.load().status === 'failed') store.resetAfterFailure(); else store.clearAll(); toast('端末内の試作データを消しました'); ST.level = 'std'; ST.lvTemp = false; capSet(true, false); rerender(); return; }
    if ((b = t.closest('[data-save]'))) {   // 学ぶ画面・吹き出し共通: 同じstore.toggle(クリック毎のAI生成なし)
      var en = b.dataset.save, r = store.toggle(route.arg, effLv(route.arg), en, (item(route.arg) || {}).title_ja);
      if (!r.ok) { toast('保存できませんでした(この端末では保存データを使えません)'); return; }
      Array.prototype.forEach.call(document.querySelectorAll('[data-save]'), function (x) { if (x.dataset.save === en) { x.classList.toggle('on', r.saved); x.textContent = r.saved ? '保存済' : '保存'; x.setAttribute('aria-pressed', String(r.saved)); } });
      return;
    }
    if ((b = t.closest('[data-mode]'))) {   // 聴く/学ぶの切替では音声に触れない
      setMode(b.dataset.mode);
      if (b.closest('#modeseg')) { var ms = $('modeseg'); if (ms) window.scrollTo(0, Math.max(0, ms.getBoundingClientRect().top + window.scrollY - 8)); }   // 上部切替は従来どおり
      else { var pc = $('pcontent'); if (pc) window.scrollTo(0, Math.max(0, pc.getBoundingClientRect().top + window.scrollY - 8)); }   // 本文内切替: 切替後コンテンツの先頭へ(上部切替位置まで戻らない)
      return;
    }
    if ((b = t.closest('[data-fromstart]'))) { playFromStart(route.arg); return; }   // 始めから聞く(聴く画面の共通ボタン)
    if ((b = t.closest('[data-from]'))) { playFrom(route.arg, +b.dataset.from); return; }   // Part先頭から
    if ((b = t.closest('[data-solosid]'))) {   // 選択した文だけ(文末で停止)
      var sd0 = syncOf(route.arg, effLv(route.arg)).filter(function (x) { return x.sid === b.dataset.solosid; })[0];
      if (sd0) { clearManual('resume'); playSolo(route.arg, sd0); }
      return;
    }
    if ((b = t.closest('[data-fromsid]'))) {   // 選択した文から
      var sd = syncOf(route.arg, effLv(route.arg)).filter(function (x) { return x.sid === b.dataset.fromsid; })[0];
      if (sd) { clearManual('resume'); playFrom(route.arg, sd.start); }
      return;
    }
    if ((b = t.closest('[data-pwtog]'))) {
      var dl = b.closest('.pwi').querySelector('.pwdet'), open = dl.hidden; dl.hidden = !open;
      b.setAttribute('aria-expanded', String(open)); b.querySelector('.t').textContent = open ? '閉じる' : '詳しい解説を見る'; return;
    }
    if ((b = t.closest('[data-pwplay]'))) { playItemAudio(+b.dataset.pwplay); return; }
    if (t.closest('[data-restart]')) { savePos(route.arg, effLv(route.arg), 0); updatePlayerUI(); return; }
    if (t.closest('#followbtn')) { clearManual('resume'); setFollow(true); return; }
    var wk = t.closest('.wk');   // R6: 語クリック判定は文クリックより前(最内側のdata-hl)でreturn
    if (wk && route.name === 'player' && ST.mode === 'listen' && !t.closest('button') && onWordClick(wk)) return;
    var se = t.closest('.sent');
    if (se && route.name === 'player' && !t.closest('button')) {   // 文タップ=選択のみ(REF不変。再生しない)。同時に選択は1文のみ
      var sid = se.dataset.sid;
      if (manual && manual.sid === sid) { if (!bubbleOpen()) clearManual('toggle'); return; }   // 同一文の再クリック=解除
      setManual(sid, null); return;
    }
    if (t.closest('#capsw')) { capSet(!CAPON, true); return; }
    if (t.closest('#pp')) { var sl = route.arg; clearManual('resume'); if (isCur(sl) && cur.level === effLv(sl)) togglePlay(); else startPlay(sl, {}); setFollow(true); return; }
    if (t.closest('#minipp')) { togglePlay(); return; }
    if (t.closest('#back10')) { solo = null; clearManual('seek'); A.currentTime = Math.max(0, A.currentTime - SKIP); tick(); return; }
    if (t.closest('#fwd10')) { solo = null; clearManual('seek'); A.currentTime = Math.min((A.duration || 1e9) - 0.05, A.currentTime + SKIP); tick(); return; }
    if (t.closest('#speedbtn')) { setRatePop($('ratepop').hidden); return; }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'q') doSearch(t.value);
    if (t.id === 'seek' && isCur(route.arg)) { solo = null; clearManual('seek'); var d = A.duration || 1; A.currentTime = Math.min(d - 0.05, t.value / 1000 * d); tick(); }
  });
  /* ---------- 初回チュートリアル: 実画面を背景にしたスポットライト(3ステップ)。A-1: 吹き出しは対象と重ならない空き領域へ自動配置 ----------
     WUG A-4(原因ベースの再設計。ROOT_CAUSE_TUTORIAL_01.md):
     (1) 座標系: 暗幕/リング/吹き出しは #tut(position:fixed)内の座標で描く。対象矩形は getBoundingClientRect() で得るため、#tut 自身の getBoundingClientRect()
         との「差」で座標を作る(innerWidth/innerHeight や layout/visual viewport の差・Safariバー変動・Safe Areaによる原点/寸法のずれが原理的に消える)。
     (2) 追従: 以前は 250ms ポーリング+resize のみ=スクロールや Safariバー伸縮の直後はずれたまま。今は requestAnimationFrame で毎フレーム実測し、
         変化(対象矩形/#tut矩形/visualViewport)があれば位置だけを更新する(DOMは作り直さない=「次へ」タップ中に消えない)。
     (3) 背景のスクロールを暗幕上で禁止(touchmove/wheel を止める)=実機で指が触れて背景だけ動き、枠が取り残される事態を防ぐ。
     (4) 枠のクランプ廃止(以前は y を2pxへ丸めて高さだけ残し枠が対象から外れた)。 */
  var TUT = null, probe = null, tutRaf = 0, tutLockBound = false;
  /* WEBAPP-TUTORIAL-REVISION-02(2026-11-12 ユーザー承認 APPROVED_FOR_PRODUCTION): 6ページ構成(旧P2=おまかせ/記事を探す を削除。P3〜P7を追加)。
     実画面+実要素へのspotlight(既存方式)。説明用に保存や復習を実行しない: 学ぶ画面の「保存」・復習帳・復習画面の見せ方は表示(DOM)のみで、store/localStorage へは書かない
     (P5=未保存が無い時は保存済ボタンの見た目だけを一時的に未保存へ/P6,P7=保存0件でも WURReview.homeHtml/answerHtml のサンプル描画。クリックは暗幕が遮り、離脱時に rerender で実データ描画へ戻る) */
  function tutSampleNote() { return '<div class="srs-note" data-tut-sample="1">※ 説明用のサンプル表示です(実際の保存データは変更されません)</div>'; }
  function tutSampleItem() { return { en: 'lean in', ja: '身を乗り出す', jaHtml: false, kp: true, det: [{ label: '解説', html: '積極的に関わる、前のめりになる、という意味です。' }], audio: null }; }   // 復習帳ページのサンプルと同じ固定データ(実記事・音声は読まない)
  /* FINAL-UI W19 ①(方式B): 記事ページ系の説明ページは、実記事を開けない場合(会員UIが記事ページへの移動を拒否=hashが戻る/#modeseg が現れない。共通webappは会員状態を知らない)だけ、
     復習帳ページと同じ「説明用のサンプル表示」で説明する。実記事を開ける場合(Web版・体験中・有料・選択記事)は従来どおり実記事(表示不変)。
     サンプルは固定データ(tutSampleItem=復習帳サンプルと同一)で、実記事データ・音声・保存・再生状態・今日の無料記事の選択に触れない(inert=操作不可、data-save等の操作属性なし、native要求なし)。
     閲覧制限の例外は作らない(hashは動かさず現在の画面の#viewを一時的に置き換えるだけ。離脱・終了時は rerender で実画面へ戻る)。 */
  function tutPlayerSample() {
    var vw = $('view'); if (!vw) return false;
    if (reviewCtl) { try { reviewCtl.destroy(); } catch (e) { } reviewCtl = null; }
    var card = PWCard.renderPWCard(tutSampleItem(), 0, { saved: false, playIcon: IC.play });
    var o = offCap();
    vw.innerHTML = '<div id="tutsample" data-tut-sample-page="1" inert>' + topBar({ back: true }) + tutSampleNote() +
      '<div class="modeseg" id="modeseg" role="group" aria-label="聴く/学ぶ"><button type="button" aria-pressed="false">聴く</button><button type="button" aria-pressed="true">学ぶ</button></div>' +
      '<div class="fsrow" id="fsrow"><button type="button" class="fsbtn" id="fsbtn" aria-label="この記事を始めから聞く">&#9654; 始めから聞く</button></div>' +
      (o ? '<div class="dlslot" id="dlslot" aria-live="polite"><button type="button" class="dlmain dlbtn">オフライン用にダウンロード</button></div>' : '') +
      '<section class="secbox pw" id="pwbox"><h3>Phrase / Word<small>Key Phraseを含む</small></h3>' + card + '</section></div>';
    var cd = vw.querySelector('#pwbox .pwi'), sv = vw.querySelector('#pwbox .save');
    if (cd) cd.setAttribute('data-tut-card', '1');
    if (sv) { sv.setAttribute('data-tut-target', '1'); sv.removeAttribute('data-save'); sv.removeAttribute('data-ja'); }   // 保存操作の属性を持たない(クリックしても保存されない)
    Array.prototype.forEach.call(vw.querySelectorAll('[data-pwtog]'), function (b) { b.removeAttribute('data-pwtog'); });
    if (TUT) TUT.dirty = true;
    window.scrollTo(0, 0);
    return true;
  }
  function tutSteps() {
    var first = byNew()[0].slug;
    function reviewReady(cb) { waitFor(['#srsroot [data-srs-view]'], function () { cb(); }); }
    function sampleNote() { return tutSampleNote(); }
    function sampleItem() { return tutSampleItem(); }
    return [
      { hash: '#/home', sel: ['#lvseg-home'], title: 'レベルを選ぶ', html: '<p>ここで切り替えます。</p><div class="lvs"><b>Standard</b>：TOEIC 800点未満／英検2級程度<br><b>Advanced</b>：TOEIC 800点以上／英検準1級以上</div><p class="fine2">あくまで目安で、利用制限ではありません。</p>' },
      { hash: '#/home', sel: ['#omakase'], soft: true, title: '聴き流しには、おまかせラジオ', html: '<p>新着記事からランダムに連続再生。通勤中や家事をしながらの聴き流しにおすすめです。</p>' },   // USER_03 ①: P1とP2の間。ホームの実際のおまかせラジオ(#omakase)をspotlight。soft=対象が非表示(無料会員はおまかせ非表示)ならハイライトなしで説明のみ。操作は暗幕が遮り再生・保存は一切変更しない
      { hash: '#/player/' + first, player: true, sel: ['#modeseg'], title: '聴く / 学ぶを切り替え', html: '<p>『聴く』で音声を楽しみ、『学ぶ』で単語やフレーズ、英語表現などを確認できます。</p>',
        prep: function (cb) {   // 委任_02: 「学ぶ」が選択された状態の画面を見せる(ST.modeは保存されない画面状態。離脱・終了で聴くへ戻る)
          waitFor(['#modeseg'], function () {
            if (ST.mode !== 'learn') setMode('learn');
            waitFor(['#pwbox .save'], function () { cb(); });
          });
        } },
      { hash: '#/search', sel: ['#view label.search', '#browse .sh + .rows', '#nav a[data-tab=search]'], title: '記事を探す', clip: { 1: 3 }, clip0: { 1: 3 }, adapt: [function () { var fr = document.querySelector('#browse > .rows:first-child'), hd = document.querySelector('#browse > .sh'); if (fr) fr.style.display = 'none'; if (hd) hd.style.display = 'none'; }, function () { TUT.steps[TUT.i].clip = { 1: 2 }; }, function () { TUT.steps[TUT.i].clip = { 1: 1 }; }], ai: 0, html: '<p>下の『記事を探す』から、キーワード検索やジャンル一覧で読みたい記事を探せます。</p>' },
      { hash: '#/player/' + first, player: true, ctx: ['#pwbox [data-tut-card]'], sel: ['#pwbox [data-tut-target]'], title: '気になる表現を保存', html: '<p>学ぶモードで気になったPhrase / Wordは『保存』をタップ。あとで復習帳にまとめて残せます。</p>',
        prep: function (cb) {
          waitFor(['#modeseg'], function () {
            if (ST.mode !== 'learn') setMode('learn');
            waitFor(['#pwbox .save'], function () {
              var b = document.querySelector('#pwbox .save:not(.on)');
              if (!b) { b = document.querySelector('#pwbox .save'); if (b) { b.classList.remove('on'); b.textContent = '保存'; b.setAttribute('aria-pressed', 'false'); } }   // 全件保存済の人向け: 見た目だけを未保存にする(storeは触らない)
              if (b) { b.setAttribute('data-tut-target', '1'); var cd = b.closest('.pwi'); if (cd) cd.setAttribute('data-tut-card', '1'); }   // 委任_02: 文脈枠=その保存ボタンを含む1カード全体
              cb();
            });
          });
        } },
      { hash: '#/review', reroute: true, ctx: ['#srsroot .srs-home', '#nav a[data-tab=review]'], sel: ['#srsroot [data-srs-start]'], title: '復習帳でまとめて確認', html: '<p>保存した表現は『復習帳』に集まります。『始める』を押すと、その日の復習を進められます。</p>',
        prep: function (cb) {
          reviewReady(function () {
            if (!document.querySelector('#srsroot [data-srs-start]') && window.WURReview) {   // 保存0件/本日分なし: 同じ部品でサンプルを描画(書込なし)
              var it = function (en, k) { return { key: 'tut|' + k, en: en, level: 'adv', state: 'new', due: '' }; };
              $('srsroot').innerHTML = sampleNote() + WURReview.homeHtml({ storeStatus: 'ok', counts: { remaining: 4, newShown: 4, newDeferred: 0 }, items: [it('lean in', 1), it('close to home', 2), it('hand something over to', 3), it('save the day', 4)], orphanKeys: {}, netfail: 0, nextDue: null });
            }
            var sec = document.querySelector('#srsroot .srs-home'), cs = sec ? Array.prototype.slice.call(sec.children) : [], rows = cs.filter(function (c) { return c.classList.contains('srs-row'); });
            var st5 = TUT.steps[TUT.i], rk = function (n) { return function () { st5.clip = { 0: cs.indexOf(rows[Math.min(rows.length, n) - 1]) + 1 }; }; };
            var sb = document.querySelector('#srsroot [data-srs-start]'), rk0 = function () { var k = 0; cs.forEach(function (c, ci) { if (sb && c.contains(sb)) k = ci + 1; }); st5.clip = { 0: k || cs.length }; };   // 最終段: 一覧の行をすべて外し「始める」まで
            if (rows.length) { rk(3)(); st5.adapt = [rk(2), rk(1), rk0]; st5.ai = 0; }   // 委任_02: 文脈枠=復習帳見出し〜保存した表現一覧(先頭の数件)〜始める。吹き出しが入らない小さい画面では一覧の件数を3→2→1へ減らす
            cb();
          });
        } },
      { hash: '#/review', reroute: true, ctx: ['#srsroot .srs-body'], sel: ['#srsroot .srs-grades'], title: '4択で復習する', html: '<p>保存した単語・フレーズをここで復習します。覚えやすさに合わせて『忘れた』『難しい』『普通』『簡単』を選ぶと、次回の学習ペースが変わります。</p>',
        prep: function (cb) {
          reviewReady(function () {   // 復習セッションは開始・記録しない。同じ部品(answerHtml)のプレビュー
            var x = sampleItem();
            $('srsroot').innerHTML = sampleNote() + WURReview.answerHtml({ remaining: 5 }, { key: 'tut|lean in', en: x.en }, PWCard.renderPWCard(x, 0, { variant: 'review', playIcon: IC.play }), true);
            var bd = document.querySelector('#srsroot .srs-body'), st6 = TUT.steps[TUT.i];
            if (bd) bd.style.marginBottom = '16px';   // 文脈枠(上部)と4択枠(下部)の間に余白(枠が重ならない)。説明用プレビューDOMのみ
            st6.adapt = [function () { var e = document.querySelector('#srsroot .srs-prog'); if (e) e.style.display = 'none'; }, function () { var e = document.querySelector('#srsroot [data-tut-sample]'); if (e) e.style.cssText = 'padding:3px 8px;margin:2px 0 12px;font-size:11px'; }, function () { var e = document.querySelector('#view .top'); if (e) e.style.display = 'none'; }, function () { st6.ctxSoft = true; }];   // 小さい画面で吹き出しが入らない時だけ: 対象外の残件ヘッダ→サンプル注記→ロゴ見出しを順に縮める/隠す
            st6.ai = 0;
            cb();
          });
        } }
    ].concat(offCap() ? [   // APPUI-C ⑦: オフライン保存の機能(capability)がある環境だけ+1頁(Web版は従来の6頁のまま)。実際の記事ページ上でDLボタンをspotlight(ダウンロードは実行しない・保存は変更しない)
      { hash: '#/player/' + first, player: true, sel: ['#dlslot .dlmain'], title: 'オフラインで聴く', html: '<p>記事をダウンロードすると、電波が届かない場所でも音声を再生できます。</p>',
        prep: function (cb) { waitFor(['#fsrow', '#dlslot .dlmain'], function () { cb(); }); } }
    ] : []);
  }
  function tgtRect(i, e) {   // 対象の矩形。step.clip[i]=n なら対象の先頭n個の子要素までに切る(長い一覧=ジャンル一覧の先頭だけを示す。吹き出しの置き場を確保)
    var r = e.getBoundingClientRect(), c = TUT && TUT.steps[TUT.i].clip, n = c && c[i];
    if (n && e.children[n - 1]) { var b = e.children[n - 1].getBoundingClientRect().bottom; return { left: r.left, top: r.top, width: r.width, height: Math.max(0, b - r.top) }; }
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  function stepSels(st) { return (st.ctx || []).concat(st.sel); }   // 文脈枠(ctx=弱)を先頭、説明対象(sel=強)を後ろ(委任_02 二段階ハイライト)
  function stepEls() { return TUT ? stepSels(TUT.steps[TUT.i]).map(function (q) { return document.querySelector(q); }).filter(Boolean) : []; }
  function startTutorial() {
    if (TUT) return;
    try {
      TUT = { i: 0, dir: 1, steps: tutSteps(), prevHash: location.hash || '#/home', els: null, sig: '', built: false, stepAt: Date.now(), hid: 0 };
      tutOn = true; $('tut').hidden = false; placePanel(true); (function () { var fs = $('floatstack'); if (fs) fs.hidden = true; })(); bindTutLock(); renderMini(); showStep();
      var loop = function () { if (!TUT) { tutRaf = 0; return; } try { tutSync(false); } catch (e) { tutAbort('sync_exception: ' + (e && e.message)); return; } tutRaf = requestAnimationFrame(loop); };
      tutRaf = requestAnimationFrame(loop);   // 毎フレーム実測(スクロール/Safariバー伸縮/回転/読込後のレイアウト変化へ追従)
      if (!tutWd) tutWd = setInterval(tutWatch, 500);
    } catch (e) { tutAbort('start_exception: ' + (e && e.message)); }
  }
  /* BUG_01(WEBAPP-UPDATE-WARNING-TUTORIAL-FREEZE-01) fail-safe: チュートリアルが例外・対象要素未検出・タイムアウト・吹き出しの非表示/画面外で「暗幕だけ残って操作不能」にならないよう、
     必ず通常操作へ戻す。独立タイマ(rAFが止まっても動く)で監視し、異常を検知したら終了(finishTutorial(false)=既存の「対象が無い→終了」と同じ扱い)。 */
  var tutWd = 0;
  function tutAbort(why) {
    try { console.warn('tutorial aborted (fail-safe):', why); } catch (e) { }
    if (document.documentElement) document.documentElement.setAttribute('data-tut-abort', String(why).slice(0, 80));
    try { finishTutorial(false); } catch (e) { tutForceClose(); }
  }
  function tutForceClose() {   // finishTutorial自体が失敗しても操作制限だけは確実に解除する
    tutOn = false; TUT = null; if (tutRaf) { try { cancelAnimationFrame(tutRaf); } catch (e) { } tutRaf = 0; }
    var t = $('tut'); if (t) { t.hidden = true; t.innerHTML = ''; }
    var fs = $('floatstack'); if (fs) fs.hidden = false;
    if (tutWd) { clearInterval(tutWd); tutWd = 0; }
  }
  function tutWatch() {
    if (!TUT) { if (tutWd) { clearInterval(tutWd); tutWd = 0; } var t0 = $('tut'); if (t0 && !t0.hidden) tutForceClose(); return; }
    try {
      var now = Date.now(), tip = $('tip');
      if (!TUT.built) { if (now - TUT.stepAt > 15000) tutAbort('step_timeout(step ' + (TUT.i + 1) + ')'); return; }   // 暗幕だけで吹き出しが作られないまま15秒
      if (!tip || getComputedStyle(tip).visibility !== 'visible' || getComputedStyle(tip).display === 'none') { TUT.hid = TUT.hid || now; if (now - TUT.hid > 3000) tutAbort('tip_not_visible(step ' + (TUT.i + 1) + ')'); return; }
      var r = tip.getBoundingClientRect(), ok = r.width > 0 && r.height > 0 && r.bottom > 40 && r.top < innerHeight - 40 && r.right > 0 && r.left < innerWidth;
      if (!ok) { TUT.hid = TUT.hid || now; if (now - TUT.hid > 3000) tutAbort('tip_off_screen(step ' + (TUT.i + 1) + ')'); return; }
      TUT.hid = 0;
    } catch (e) { tutAbort('watch_exception: ' + (e && e.message)); }
  }
  function bindTutLock() {   // 暗幕上では背景をスクロールさせない(吹き出し内の縦スクロールだけ許可)
    if (tutLockBound) return; tutLockBound = true;
    var t = $('tut');
    function stop(e) { if (!TUT) return; var tip = e.target && e.target.closest && e.target.closest('.tip'); if (tip && tip.scrollHeight > tip.clientHeight + 1) return; if (e.cancelable) e.preventDefault(); }
    t.addEventListener('touchmove', stop, { passive: false }); t.addEventListener('wheel', stop, { passive: false });
  }
  function sigOf(els) { return els.map(function (e, i) { var r = tgtRect(i, e); return [r.left, r.top, r.width, r.height].map(function (v) { return Math.round(v * 10) / 10; }).join(','); }).join('|'); }
  function viewSig() {
    var o = $('tut').getBoundingClientRect(), vv = window.visualViewport;
    return [o.left, o.top, o.width, o.height, innerWidth, innerHeight, vv ? [vv.width, vv.height, vv.offsetLeft, vv.offsetTop, vv.scale].join(',') : '', dockTop()].map(function (v) { return typeof v === 'number' ? Math.round(v * 10) / 10 : v; }).join('|');
  }
  function waitFor(sels, cb, n, ref) {   // BUG_01: チュートリアル終了/中断後の遅延callbackは捨てる(ref=開始時のTUT)。callback内の例外は握りつぶさず fail-safe 終了
    if (!n) { n = 0; ref = TUT; }
    if (!TUT || TUT !== ref) return;
    var els = sels.map(function (s) { return document.querySelector(s); });
    function run(a) { try { cb(a); } catch (e) { tutAbort('step_exception: ' + (e && e.message)); } }
    if (els.every(Boolean)) { run(els); return; }
    if (n > 60) { run(els.filter(Boolean)); return; }
    setTimeout(function () { waitFor(sels, cb, n + 1, ref); }, 100);
  }
  function safeInsets() {   // セーフエリア(env(safe-area-inset-*))
    if (!probe) { probe = document.createElement('div'); probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)'; document.body.appendChild(probe); }
    var cs = getComputedStyle(probe); return { t: parseFloat(cs.paddingTop) || 0, b: parseFloat(cs.paddingBottom) || 0 };
  }
  function dockTop() { var d = $('dock'); return d && !d.hidden ? d.getBoundingClientRect().top : 1e9; }
  function vvBox() {   // 実際に見えている領域: visualViewport(Safariの上下バー・ズームを反映)からセーフエリアを除く(gBCRと同じ座標系)
    var vv = window.visualViewport, s = safeInsets(), t0 = vv ? vv.offsetTop : 0, h = vv ? vv.height : innerHeight;
    return { top: t0 + s.t, bottom: t0 + h - s.b, w: vv ? vv.width : innerWidth };
  }
  function softHidden(els) { return els.some(function (e) { return !e || !e.getClientRects || !e.getClientRects().length; }); }
  function tutDrop(i) { TUT.steps.splice(i, 1); if (TUT.i > i) TUT.i--; }
  function tutPrune() {   // 現在の画面(hash)にあるsoftステップで対象が無い/非表示のものを除く(現在のステップは除かない)
    for (var j = TUT.steps.length - 1; j >= 0; j--) {
      var sj = TUT.steps[j]; if (j === TUT.i || !sj.soft || sj.hash !== location.hash) continue;
      var es = stepSels(sj).map(function (q) { return document.querySelector(q); });
      if (!es.every(Boolean) || softHidden(es)) tutDrop(j);
    }
  }
  function tutSkipCur() {   // 現在のsoftステップを除き、進行方向(TUT.dir: 1=次へ,-1=戻る)の隣のページを表示。残りが無ければ通常終了
    var back = TUT.dir < 0; tutDrop(TUT.i);
    if (back) TUT.i--;
    if (TUT.i < 0) TUT.i = 0;
    if (TUT.i >= TUT.steps.length) { finishTutorial(true); return; }
    showStep();
  }
  function showStep() {
    var st = TUT.steps[TUT.i], tut = $('tut');
    function go() { if (!TUT) return; try { if (st.player) probeReal(0); else if (st.prep) st.prep(go2); else go2(); } catch (e) { tutAbort('prep_exception: ' + (e && e.message)); } }
    function probeReal(n) {   // W19 ①: 記事ページ系。実記事の画面が出ていれば従来どおり。hashが戻された(拒否)/#modeseg が現れないならサンプル表示(暗幕のまま待たない)
      if (!TUT || TUT.steps[TUT.i] !== st) return;
      try {
        var real = !TUT.noReal && location.hash === st.hash;
        if (real && document.getElementById('modeseg')) { if (st.prep) st.prep(go2); else go2(); return; }
        if (real && n < 5) { setTimeout(function () { probeReal(n + 1); }, 100); return; }
        TUT.noReal = true; tutPlayerSample(); go2();
      } catch (e) { tutAbort('prep_exception: ' + (e && e.message)); }
    }
    function go2() {
      var raw = (st.ctx || []).concat(st.sel);
      waitFor(raw, function (els) {
        if (!TUT) return;
        tutPrune();   // W13 ①: 現在の画面にある soft ステップの対象が無い/非表示なら、表示する前にステップ自体を除く(総ページ数・点・進む/戻るを除いた後の数で整合)
        if (st.soft && (els.length !== raw.length || softHidden(els))) { tutSkipCur(); return; }   // 対象が無い/非表示(例: 無料会員のホームはおまかせラジオ非表示): 説明文だけの表示をせず、このページを飛ばす
        if (els.length !== stepSels(st).length) { tutAbort('target_missing(step ' + (TUT.i + 1) + ': ' + els.length + '/' + stepSels(st).length + ')'); return; }   // 一部でも対象が無い=吹き出しを置けず暗幕だけが残る→終了
        if (!els[0].closest('#nav')) {   // 対象を見える領域の上寄りへ(吹き出しを下の空き領域へ置くため)
          var r = els[0].getBoundingClientRect(); window.scrollBy(0, r.top - (vvBox().top + 72));
        }
        buildTut(); tutSync(true);   // 初回表示から実測位置で配置(同期)。以降は毎フレーム追従
      });
    }
    if (st.clip0) st.clip = { 1: st.clip0[1] }; if (st.adapt) { st.ai = 0; st.ctxSoft = false; }   // ステップへ戻った時は縮退(ハイライト範囲の絞り込み)を初期状態から
    TUT.els = null; TUT.sig = ''; TUT.built = false; TUT.up = false; TUT.stepAt = Date.now(); TUT.hid = 0;
    tut.innerHTML = '<div class="dim"></div>';
    var dirty = TUT.dirty; TUT.dirty = false;   // サンプル表示で #view を置き換えていたら、別ページへ戻る時は必ず実画面を再描画
    if (st.player && TUT.noReal) { go(); }   // 実記事を開けないと判明済み: 拒否されるhash移動を繰り返さずサンプル表示
    else if (location.hash !== st.hash) { location.hash = st.hash; setTimeout(go, 50); } else { if (st.reroute || dirty) rerender(false); go(); }
  }
  function buildTut() {   // ステップごとに1回だけDOMを作る(位置更新では作り直さない)
    var st = TUT.steps[TUT.i], tut = $('tut'), last = TUT.i === TUT.steps.length - 1;
    var nctx = (st.ctx || []).length; tut.classList.toggle('ctxstep', !!nctx);
    tut.innerHTML = '<div class="dim"></div>' + stepSels(st).map(function (q, i) { return '<div class="ring' + (i < nctx ? ' ctx' : (nctx ? ' main' : '')) + '" data-ring="' + i + '"></div>'; }).join('') +
      '<div class="tip" id="tip" role="dialog" aria-label="使い方 ' + (TUT.i + 1) + '/' + TUT.steps.length + '" style="top:0;visibility:hidden"><h3>' + esc(st.title) + '</h3><div class="tbody">' + st.html + '</div><div class="foot"><div class="dots">' + TUT.steps.map(function (s, i) { return '<i class="' + (i === TUT.i ? 'on' : '') + '"></i>'; }).join('') + '<span>' + (TUT.i + 1) + '/' + TUT.steps.length + '</span></div><div class="btns">' + '<button type="button" data-tut="skip">スキップ</button>' + (TUT.i > 0 ? '<button type="button" data-tut="prev">戻る</button>' : '') + '<button type="button" class="pri" data-tut="' + (last ? 'done' : 'next') + '">' + (last ? 'はじめる' : '次へ') + '</button></div></div></div>';
    TUT.built = true;
  }
  function tutSync(force) {   // 対象の実位置を測り、変化があれば位置だけ更新
    if (!TUT || !TUT.built) return;
    var st0 = TUT.steps[TUT.i];
    if (st0.soft && softHidden(stepEls().length === stepSels(st0).length ? stepEls() : [null])) { tutSkipCur(); return; }   // 表示中に対象が非表示になった(会員UIの装飾等): このページを除いて次(戻り操作中は前)へ
    var els = stepEls(); if (els.length !== stepSels(TUT.steps[TUT.i]).length) { if (TUT.noReal && TUT.steps[TUT.i].player && !document.getElementById('tutsample')) tutPlayerSample(); return; }   // 対象が(再描画等で)一時的に無い間は更新しない(サンプル表示が外部の再描画で消えた時は描き直す)
    var sig = sigOf(els) + '#' + viewSig();
    if (!force && sig === TUT.sig) return;
    TUT.els = els; TUT.sig = sig;
    var fit = placeTut(els), sa = TUT.steps[TUT.i];
    while (!fit && sa.adapt && sa.ai < sa.adapt.length) { sa.adapt[sa.ai++](); els = stepEls(); TUT.els = els; fit = placeTut(els); TUT.sig = sigOf(els) + '#' + viewSig(); }   // 委任_02: 入らない時だけ対象外の領域を縮めて再配置(順に1段ずつ)
  }
  function freeIntervals(rects, lo, hi, gap) {   // 対象矩形(+余白)を除いた縦方向の空き区間
    var busy = rects.map(function (r) { return [r.y - gap, r.y + r.h + gap]; }).sort(function (a, b) { return a[0] - b[0]; }), free = [], cur_ = lo;
    busy.forEach(function (b) { if (b[0] > cur_) free.push([cur_, Math.min(b[0], hi)]); cur_ = Math.max(cur_, b[1]); });
    if (hi > cur_) free.push([cur_, hi]);
    return free.filter(function (f) { return f[1] - f[0] > 0; });
  }
  function mergeOverlap(rs) {
    var out = rs.map(function (r) { return { x: r.x, y: r.y, w: r.w, h: r.h }; }), again = true;
    function hit(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
    while (again) {
      again = false;
      for (var i = 0; i < out.length && !again; i++) for (var j = i + 1; j < out.length && !again; j++) if (hit(out[i], out[j])) {
        var x0 = Math.min(out[i].x, out[j].x), y0 = Math.min(out[i].y, out[j].y), x1 = Math.max(out[i].x + out[i].w, out[j].x + out[j].w), y1 = Math.max(out[i].y + out[i].h, out[j].y + out[j].h);
        out.splice(j, 1); out[i] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; again = true;
      }
    }
    return out;
  }
  function roundRectPath(r) {
    var q = Math.max(0, Math.min(18, r.w / 2, r.h / 2)), w2 = r.w - 2 * q, h2 = r.h - 2 * q;
    return 'M' + (r.x + q) + ' ' + r.y + 'h' + w2 + 'a' + q + ' ' + q + ' 0 0 1 ' + q + ' ' + q + 'v' + h2 + 'a' + q + ' ' + q + ' 0 0 1 -' + q + ' ' + q + 'h-' + w2 + 'a' + q + ' ' + q + ' 0 0 1 -' + q + ' -' + q + 'v-' + h2 + 'a' + q + ' ' + q + ' 0 0 1 ' + q + ' -' + q + 'z';
  }
  /* FINAL-UI-INTEGRATION 委任_02 ①: 説明Windowの配置(文字・ボタンは全ページ同一サイズ=縮小しない)。順序: (1)対象と重ならない空き領域のうち最も下の区間へ、対象の直下(対象の下側)/直上(上側)に寄せて置く
     → (2)入らない時は背景のスクロール位置をずらして空きを作る(固定ナビ上の対象は動かない) → (3)それでも入らない時は呼出側(tutSync)が対象外の領域/ハイライト範囲を縮める(adapt)
     → (4)最後の手段: 横長なら対象の左右の空き列、それも無ければ最大の縦空き区間に置き、見出しと操作ボタンを残して本文(.tbody)だけをスクロールにする(ボタンは常に画面内)。 */
  function tutFixed(e) { return !!(e && e.closest && e.closest('#nav,#dock,#mini')); }
  function slotFor(rects, fixed, lo, hi, hiFull, gap, th, a0) {
    rects = rects.slice(a0 || 0); fixed = fixed.slice(a0 || 0);   // 入る空き区間の最下段を選び、アンカー(ナビ以外の対象)の下側なら直下・上側なら直上へ寄せる。無ければ null
    var anch = rects.filter(function (r, i) { return !fixed[i]; }); if (!anch.length) anch = rects;
    var aTop = Math.min.apply(null, anch.map(function (r) { return r.y; })), aBot = Math.max.apply(null, anch.map(function (r) { return r.y + r.h; })), tries = hiFull > hi ? [hi, hiFull] : [hi];
    for (var k = 0; k < tries.length; k++) {
      var ok = freeIntervals(rects, lo, tries[k], gap).filter(function (f) { return f[1] - f[0] >= th; });
      if (ok.length) {
        var f = ok[ok.length - 1], top = (f[0] >= aBot - 1 || f[1] > aTop + 1) ? f[0] : Math.max(f[0], f[1] - th);
        return { top: Math.round(top) };
      }
    }
    return null;
  }
  function shiftFor(els, rects, lo, hi, hiFull, gap, th, a0) {   // 背景を d だけスクロールすれば全対象が見えて吹き出しが入る最小の |d|(無ければ null)
    var fixed = els.map(tutFixed), sy = window.pageYOffset || 0, maxS = Math.max(0, document.documentElement.scrollHeight - innerHeight), reg = hiFull - lo;
    function vis(d) {
      for (var i = 0; i < rects.length; i++) {
        if (fixed[i]) continue;
        var y = rects[i].y - d, h = rects[i].h;
        if (y < lo - 4 || (h <= reg ? y + h > hiFull + 4 : y > lo + 4)) return false;
      }
      return true;
    }
    for (var m = 0; m <= Math.max(sy, maxS - sy); m += 4) {
      var ds = m ? [m, -m] : [0];
      for (var q = 0; q < ds.length; q++) {
        var d = ds[q]; if (sy + d < 0 || sy + d > maxS || !vis(d)) continue;
        var r2 = rects.map(function (r, i) { return fixed[i] ? r : { x: r.x, y: r.y - d, w: r.w, h: r.h }; });
        if (slotFor(r2, fixed, lo, hi, hiFull, gap, th, a0)) return d;
      }
    }
    return null;
  }
  function placeTut(els, noShift) {
    var tut = $('tut'), tip = $('tip'), dim = tut.querySelector('.dim'), pad = 6, nctx = (TUT.steps[TUT.i].ctx || []).length;
    if (!tip || !dim) return;
    var o = tut.getBoundingClientRect(), W = o.width, H = o.height;   // #tut 自身の実矩形を原点・寸法にする(座標系の差を消す)
    var rects = els.map(function (e, i) { var r = tgtRect(i, e), pd = nctx ? (i < nctx ? 8 : 4) : pad; return { x: r.left - o.left - pd, y: r.top - o.top - pd, w: r.width + pd * 2, h: r.height + pd * 2 }; });   // 二段階: 文脈枠は外へ8px・主対象は4px(重なり部は穴が統合され文脈枠内は明るい)
    var path = 'M0 0H' + W + 'V' + H + 'H0Z' + mergeOverlap(rects).map(roundRectPath).join('');   // 穴が重なる場合(固定ナビの裏に対象が来た等)は外接矩形へ統合(evenoddだと重なり部分が暗幕で塞がるため)
    dim.style.clipPath = 'path(evenodd,\'' + path + '\')';
    Array.prototype.forEach.call(tut.querySelectorAll('.ring'), function (rg, i) { var r = rects[i]; if (!r) return; rg.style.left = r.x + 'px'; rg.style.top = r.y + 'px'; rg.style.width = r.w + 'px'; rg.style.height = r.h + 'px'; });
    var box = vvBox(), gap = 12, lo = box.top - o.top + 8, hiFull = box.bottom - o.top - 8, hi = Math.min(hiFull, dockTop() - o.top - 8);
    tip.style.cssText = 'top:0;visibility:hidden';
    var tw = Math.min(W * 0.92, 420); tip.style.width = tw + 'px';
    var fixed = els.map(tutFixed), th = tip.offsetHeight, fit = true, a0 = TUT.steps[TUT.i].ctxSoft ? nctx : 0, slot = slotFor(rects, fixed, lo, hi, hiFull, gap, th, a0);
    if (!slot && !noShift) {   // (2) スクロール位置を動かして空きを作る(1回だけ動かして再配置)
      var d = shiftFor(els, rects, lo, hi, hiFull, gap, th, a0);
      if (d) { window.scrollBy(0, d); return placeTut(stepEls(), true); }
    }
    if (slot) { tip.style.top = slot.top + 'px'; tip.style.visibility = 'visible'; return true; }
    // (4) 最後の手段(呼出側のadaptで縮める余地が無くなった後もここに来る): 左右の空き列 → 最大の縦空き区間(本文だけスクロール)
    var av = rects.slice(a0), ux0 = Math.min.apply(null, av.map(function (r) { return r.x; })) - gap, ux1 = Math.max.apply(null, av.map(function (r) { return r.x + r.w; })) + gap;
    var cols = [[8, ux0 - 8], [ux1 + 8, W - 8]].map(function (c) { return { x: c[0], w: c[1] - c[0] }; }).sort(function (a, b) { return b.w - a.w; }), col = cols[0], avail = hiFull - lo;
    if (col && col.w >= 220) {
      tip.style.width = Math.min(col.w, 420) + 'px'; tip.style.left = col.x + 'px'; tip.style.transform = 'none'; th = tip.offsetHeight;
      if (th > avail) { var tb1 = tip.querySelector('.tbody'), fl1 = th - (tb1 ? tb1.scrollHeight : 0) + Math.min(tb1 ? tb1.scrollHeight : 0, 70); tip.style.maxHeight = Math.max(fl1, avail) + 'px'; th = tip.offsetHeight; }
      tip.style.top = Math.round(Math.max(lo, Math.min(hiFull - th, rects[0].y))) + 'px';
    } else {
      var f2 = freeIntervals(av, lo, hiFull, gap).sort(function (a, b) { return (b[1] - b[0]) - (a[1] - a[0]); })[0] || [lo, hiFull];
      var tb0 = tip.querySelector('.tbody'), floor = tip.offsetHeight - (tb0 ? tb0.scrollHeight : 0) + Math.min(tb0 ? tb0.scrollHeight : 0, 70); tip.style.maxHeight = Math.max(floor, f2[1] - f2[0]) + 'px'; th = tip.offsetHeight; tip.style.top = Math.round(Math.max(lo, Math.min(f2[0], hiFull - th))) + 'px'; fit = false;
    }
    tip.style.visibility = 'visible';
    return fit;
  }
  function tutCheck() {   // 検証用: 吹き出しと対象(リング/要素)の矩形交差
    if (!TUT || !TUT.els) return null;
    var tip = $('tip').getBoundingClientRect(), n = 0, list = [];
    function hit(a, b) { return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top; }
    Array.prototype.slice.call(document.querySelectorAll('#tut .ring')).map(function (x) { return x.getBoundingClientRect(); }).concat(TUT.els.map(function (e) { return e.getBoundingClientRect(); })).forEach(function (r) { if (hit(tip, r)) n++; list.push([Math.round(r.top), Math.round(r.bottom)]); });
    var box = vvBox();
    return { overlap: n, tip: [Math.round(tip.top), Math.round(tip.bottom), Math.round(tip.left), Math.round(tip.right)], targets: list, visible: [Math.round(box.top), Math.round(box.bottom)], inside: tip.top >= box.top - 1 && tip.bottom <= box.bottom + 1 && tip.left >= 0 && tip.right <= innerWidth + 1 };
  }
  function finishTutorial(completed) {
    tutForceClose();   // BUG_01: 操作制限(暗幕・tutOn・TUT・タイマ)の解除を最初に確実に行う(以降の処理が例外でも通常操作へ戻る)
    lsSet(K_TUT, true); $('tut').classList.remove('ctxstep');
    try { if (location.hash !== '#/home') location.hash = '#/home'; else rerender(); } catch (e) { try { console.warn('tutorial finish rerender', e && e.message); } catch (e2) { } }
    try { renderMini(); } catch (e) { }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-tut]'); if (!b || !TUT) return;
    var a = b.dataset.tut;
    if (a === 'skip' || a === 'done') { finishTutorial(a === 'done'); return; }
    if (a === 'prev') { if (TUT.i > 0) { TUT.dir = -1; TUT.i--; showStep(); } return; }
    TUT.dir = 1; TUT.i++; showStep();
  });
  function relayout() { if (TUT) TUT.up = false; tutSync(true); }
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', function () { setTimeout(relayout, 60); setTimeout(relayout, 400); });   // 回転直後は寸法が確定していない端末がある(再測定)
  window.addEventListener('scroll', function () { if (TUT) tutSync(false); }, { passive: true });
  if (window.visualViewport) { visualViewport.addEventListener('resize', relayout); visualViewport.addEventListener('scroll', relayout); }
  window.addEventListener('load', relayout);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);

  /* ---------- 起動 ---------- */
  if (window.ResizeObserver) { var ro = new ResizeObserver(layoutDock); ro.observe($('nav'), { box: 'border-box' }); ro.observe($('dock'), { box: 'border-box' }); }
  window.addEventListener('resize', layoutDock);
  (function () {   // キャプション手掛かりの更新契機: スクロール/本文の変化/寸法変化。resize系は寸法確定が遅れる端末(回線・WebKit)があるため、直後+遅延の2回再計算する
    var cj = $('jacap'); if (!cj) return;
    function later() { updateCapCue(); requestAnimationFrame(updateCapCue); setTimeout(updateCapCue, 250); }
    cj.addEventListener('scroll', updateCapCue, { passive: true });
    window.addEventListener('resize', later); window.addEventListener('orientationchange', later);
    if (window.visualViewport) visualViewport.addEventListener('resize', later);
    if (window.ResizeObserver) { var ro2 = new ResizeObserver(updateCapCue); ro2.observe(cj); ro2.observe($('capwrap')); }
    if (window.MutationObserver) new MutationObserver(updateCapCue).observe(cj, { childList: true, characterData: true, subtree: true });
  })();
  /*W19-SWEEP>*/
  /* FINAL-UI W19 ②(Fable決定): 再生できなくなった記事(item(slug)が解決できない=復習専用 review_only_items / 配信一覧から完全に消えた記事)のオフライン保存音声を、アプリが自動で端末から削除する。
     対象はその保存音声だけ(復習帳・お気に入り・学習記録・再生履歴には触れない)。一覧除外(旧版の公開URL維持)・掲載中は item() が解決するので消さない。新しいnative APIは作らず、既存の EigoHost.offline.remove(slug) を使う。
     実行契機=catalog読込み成功後と、保存一覧(summary)が取得できた時の変化通知。次のどれかなら絶対に削除しない: Web版(offline capabilityなし)/ catalogが正常でない(schema不一致・items空・slug欠落・
     前回正常時の記事総数[slugを持つ全キーの行数]の半分未満)/ 保存一覧が未取得 / オフライン(navigator.onLine===false または summary.online===false)/ 再生中の記事・再生キューの記事。
     失敗(例外・false)しても起動を妨げず、同じ記事は今回の起動中は再試行しない(次回起動で再試行)。利用者向けの新しい文言は出さない。削除の事実は診断ログ(EigoHost.diag)へ。 */
  var K_CATN = 'wut01.catn';
  var ORPH = { ok: null, tried: {}, busy: false };
  function catRowsTotal(c) { return Object.keys(c).reduce(function (n, key) { return n + (Array.isArray(c[key]) ? c[key].filter(function (x) { return x && typeof x.slug === 'string'; }).length : 0); }, 0); }   // slugを持つ行の総数(items・一覧除外の旧版・復習専用など全キー。記事が別キーへ移っても総数は変わらない)
  function catHealthy(c) {
    if (!c || c.schema !== 'ecui_catalog_auto_v1' || !Array.isArray(c.items) || !c.items.length) return false;
    if (!c.items.every(function (x) { return x && typeof x.slug === 'string' && x.slug; })) return false;
    var n = catRowsTotal(c), prev = +lsGet(K_CATN, 0) || 0;
    if (prev > 0 && n < Math.ceil(prev * 0.5)) return false;   // 前回正常時より極端に減っている(途中で切れたcatalog等)
    return true;
  }
  function orphanSweep(why) {
    try {
      var o = offCap(); if (!o || ORPH.busy) return;
      if (ORPH.ok === null) { ORPH.ok = catHealthy(ST.cat); if (ORPH.ok) lsSet(K_CATN, catRowsTotal(ST.cat)); }
      if (!ORPH.ok) return;
      if (window.navigator && window.navigator.onLine === false) return;
      var m = o.summary() || {}; if (!m.loaded || m.online === false || !Array.isArray(m.items)) return;
      var keep = {}; if (cur) { if (cur.slug) keep[cur.slug] = 1; (cur.queue || []).forEach(function (q) { var k = q && q.slug ? q.slug : q; if (typeof k === 'string') keep[k] = 1; }); }
      var todo = m.items.map(function (x) { return x && x.slug; }).filter(function (sl) { return typeof sl === 'string' && sl && !ORPH.tried[sl] && !keep[sl] && !item(sl); });
      if (!todo.length) return;
      ORPH.busy = true;
      var dg = function (ev, d) { try { var h = window.EigoHost; if (h && typeof h.diag === 'function') h.diag(ev, d); } catch (e) { } };
      (function next(i) {
        if (i >= todo.length) { ORPH.busy = false; return; }
        var sl = todo[i]; ORPH.tried[sl] = true;
        var rm; try { rm = Promise.resolve(o.remove(sl)); } catch (e) { rm = Promise.reject(e); }
        rm.then(function (r) { dg('js.dl.orphan.removed', { slug: sl, why: why, result: r === false ? 'false' : 'ok' }); }, function (e) { dg('js.dl.orphan.failed', { slug: sl, why: why, msg: String(e && e.message || e).slice(0, 80) }); }).then(function () { next(i + 1); });
      })(0);
    } catch (e) { ORPH.busy = false; }
  }
  window.addEventListener('eigo-offline-change', function () { if (ST.cat) orphanSweep('offline-change'); });
  /*<W19-SWEEP*/
  fetchJson('data/catalog_auto.json?v=' + ((document.querySelector('meta[name="wut-build"]') || {}).content || 'dev')).then(function (r) {   // ECUI C-DEV2: データ源は自動catalogのみ。失敗時は旧データへ黙って戻らず、明示エラーを出す
    if (!r || r.schema !== 'ecui_catalog_auto_v1' || !Array.isArray(r.items)) throw new Error('catalog_auto.json の形式が想定外です');
    adoptCatalog(r);   // 委任_23: 起動時のcatalogも版の決定源(rev単調・data_v)へ
    ST.cat = r;
    setRate(); onRoute(); migrateSaved();
    orphanSweep('catalog');   // W19 ②
    if (!lsGet(K_TUT, false) && !QS.get('notut')) setTimeout(startTutorial, 300);
    window.__WUL = { OMK: OMK, buildOmakaseQueue: buildOmakaseQueue, nextInQueue: nextInQueue, byNew: byNew, ST: ST, A: A, PA: PA, setLevel: setLevel, ensureArt: ensureArt, getCur: function () { return cur; }, ART: ART, startPlay: startPlay, playFrom: playFrom, item: item, lvsOf: lvsOf, effLv: effLv, badItems: function () { return BAD; }, itemForReview: itemForReview, tutCheck: tutCheck, visBox: visBox, normRate: normRate, RATE_MIN: RATE_MIN, RATE_MAX: RATE_MAX, RATE_STEP: RATE_STEP, layoutDock: layoutDock, getUnits: function () { return units; }, getFollow: function () { return follow; }, getManual: function () { return manual; }, snap: snap, glossFor: glossFor, resetGloss: function () { GLOSS = {}; }, getPWI: function () { return PWI; }, RESUME_MS: RESUME_MS, WUR02C: 1, WUR02E: 1, store: store, SRS: SRS, getReview: function () { return reviewCtl; }, migrateSaved: migrateSaved, savedPos: savedPos, resetForTest: function () { cur = null; A.pause(); A.removeAttribute('src'); A.load(); refresh(true); }, getPF: function () { return { clip: pfClip, main: pfMain, pre: PF_PRE, orig: pfBlobOrig, impl: (pfImpl() === PF_WEB ? 'web' : pfImpl() === PF_NOOP ? 'noop' : 'hook'), webkit: PF_WEBKIT, blobFail: pfBlobFail }; } };
  }).catch(function (e) { $('view').innerHTML = '<div class="empty" role="alert" data-load-error="1">一覧データ(catalog_auto.json)を読み込めませんでした: ' + esc(e.message) + '</div>'; });
})();
