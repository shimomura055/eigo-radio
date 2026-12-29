/* English Your Way 記事視聴ページ(End User向け。静的・外部ライブラリなし)。
   データ: data/article.json と data/sync_<level>.json(er135_enduser_page_01.pyが公開dirの最終dev index.htmlから生成)。
   音声: 既存mp3を相対パス(../)で参照(コピー・再生成なし)。
   文単位ハイライト: 各文は <span class="sent" data-sid="...">、同期データ(sentences:[{sid,start,end}], 全編内の秒)で点灯する。 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var A = $('aud'), Q = new URLSearchParams(location.search);
  var art = null, lv = null, L = null, parts = [];
  var mode = 'full', curIdx = null, kpEnd = null, vocabI = null, resumeAt = null;   // 'full'(全体音声) / 'kp'(Key Phrase英語区間のみ) / 'vocab'(Vocabulary項目の単体音声)
  var sync = [], syncKind = 'none', sentEls = {}, activeSid = null;
  var raf = 0, lastUserScroll = 0;
  var LEVEL_NAME = { std: 'Standard', adv: 'Advanced' };
  var selectedSid = null, selTime = 0;   // rev01-h: 英文クリックの選択(停止中・一時停止中のみ保持。再生が始まる/位置操作[seek・±10秒等]で解除)
  var jgEls = {}, sidToG = {}, activeG = null, jaHold = null;   // rev01-f: 英語文と日本語訳の連動(ja_align)
  var JA = /[ぁ-んァ-ヶ一-龠]/;
  /* ===== r2_audio_map: 音声URL写像(Web版と共通部品 pages_r2_audio_map_01 のBEGIN〜END本文。公開同期の参照抽出に拾われないようpath・拡張子を書かない) ===== */
var R2AM = (function () {
  var HOST = 'shimomura055.github.io', PREFIX = '/eigo-radio/', R2 = 'https://content.eigo-radio.com/', LIST = 'data/r2_audio_ok.json';
  var keys = null;   // null=無効(Pagesのまま)。load成功時だけ {key:1} になり、以後不変
  var fb = {};       // 逆fallback(W-N2): 一覧に無く(=Pagesのまま)再生失敗したkeyを、以後このセッションはR2から読む。1keyにつき1回だけ(fb[key]があれば二度目はnull)
  var back = {};     // 双方向化(委任_27): 一覧に載った(=R2へ写像される)keyがR2で再生失敗したら、以後このセッションはPagesから読む。1keyにつき1回だけ
  function enabled(w) {
    try { var l = w.location; if (!l || l.hostname !== HOST || l.protocol !== 'https:') return false; var h = w.EigoHost; return !h || h.mode === 'browser'; } catch (e) { return false; }
  }
  function load(w, baseHref, timeoutMs) {   // -> Promise。失敗・timeout・形式不正はkeys=nullのまま(=全部Pages)。例外を投げない
    if (!enabled(w) || keys) return Promise.resolve(false);
    return new Promise(function (resolve) {
      var done = false, fin = function (v) { if (!done) { done = true; resolve(v); } };
      var t = setTimeout(function () { fin(false); }, timeoutMs || 2500);
      try {
        w.fetch(new URL(LIST, baseHref).href, { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
          clearTimeout(t);
          if (!d || d.schema !== 'eigo_radio_r2_audio_ok_v1' || d.r2_base !== R2 || !d.keys || typeof d.keys !== 'object' || !d.verified_with || d.verified_with.sha256 !== true) return fin(false);
          if (!done) { var k = {}; Object.keys(d.keys).forEach(function (x) { if (/^user_test\/[A-Za-z0-9_\-.\/%~@+]+\.mp3$/.test(x) && x.split('/').indexOf('..') < 0) k[x] = 1; }); keys = k; }
          fin(true);
        }, function () { clearTimeout(t); fin(false); });
      } catch (e) { clearTimeout(t); fin(false); }
    });
  }
  function keyOf(u, w) {   // 同一originの /eigo-radio/user_test/**.mp3 だけがkey(それ以外=null)
    if (u.origin !== w.location.origin || u.pathname.indexOf(PREFIX) !== 0) return null;
    var key = u.pathname.slice(PREFIX.length);
    return /^user_test\/[A-Za-z0-9_\-.\/%~@+]+\.mp3$/.test(key) && key.split('/').indexOf('..') < 0 ? key : null;
  }
  function map(url, w) {
    try {
      if (!enabled(w)) return url;
      var u = new URL(url, w.location.href), key = keyOf(u, w);
      if (!key || back[key] || !((keys && keys[key]) || fb[key])) return url;   // 一覧にも逆fallbackにも無い・R2失敗でPagesへ戻したkey=Pages
      return R2 + key + u.search + u.hash;
    } catch (e) { return url; }
  }
  function pagesUrlOf(key, u, w) { return w.location.origin + PREFIX + key + u.search + u.hash; }
  function fallback(url, w) {   // 再生エラー時に呼ぶ。(a)Pagesのままだったmp3 URL(一覧に無い)ならR2のURLを返し以後そのkeyはR2へ写像(1keyにつき1回。R2側が失敗しても再試行しない)。
    //   (b)委任_27: R2のURLで、そのkeyが一覧に載っている(=R2へ写像していた)ならPagesのURLを返し以後そのkeyはPages(back[key]。1keyにつき1回)。対象外・2回目・アプリ内=null
    try {
      if (!enabled(w)) return null;
      var u = new URL(url, w.location.href);
      if (u.origin + '/' === R2) {
        var rk = u.pathname.slice(1);
        if (!(/^user_test\/[A-Za-z0-9_\-.\/%~@+]+\.mp3$/.test(rk) && rk.split('/').indexOf('..') < 0)) return null;
        if (!(keys && keys[rk]) || back[rk]) return null;     // 一覧のkeyだけ。2回目は無い
        back[rk] = 1; return pagesUrlOf(rk, u, w);
      }
      var key = keyOf(u, w);
      if (!key || fb[key] || (keys && keys[key])) return null;
      fb[key] = 1; return R2 + key + u.search + u.hash;
    } catch (e) { return null; }
  }
    function release(url, w) {   // M6(委任_20): 逆fallbackでR2へ向けたkeyが、R2側でも失敗したら向き先をPagesへ戻す(以後このkeyは次のmapでPages。自動の再試行はしない=ループしない。一覧のkeyは触らない)
    try {
      if (!enabled(w)) return false;
      var u = new URL(url, w.location.href);
      if (u.origin + '/' !== R2) return false;
      var key = u.pathname.slice(1);
      if (!(/^user_test\/[A-Za-z0-9_\-.\/%~@+]+\.mp3$/.test(key) && key.split('/').indexOf('..') < 0)) return false;
      if (fb[key] && !(keys && keys[key])) { delete fb[key]; return true; }
      return false;
    } catch (e) { return false; }
  }
return { load: load, map: map, fallback: fallback, release: release, enabled: enabled };
})();

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]; }); }
  function fmt(t) { t = Math.max(0, t || 0); var m = Math.floor(t / 60), s = Math.floor(t % 60); return m + ':' + (s < 10 ? '0' : '') + s; }
  function audioUrl(p) { return R2AM.map(new URL(art.audio_base + p, location.href).href, window); }
  var BUILD = (document.querySelector('meta[name=build-id]') || {}).content || '';
  function fetchJson(u) { return fetch(u + (u.indexOf('?') < 0 ? '?v=' + BUILD : '')).then(function (r) { if (!r.ok) throw new Error(u + ' (' + r.status + ')'); return r.json(); }); }

  /* ---------- 描画 ---------- */
  function sentHtml(p) {
    return (p.paragraphs || []).map(function (para) {
      var ja = JA.test(para.map(function (s) { return s.text; }).join(''));
      var inner = para.map(function (s) { return '<span class="sent" data-sid="' + s.sid + '">' + s.html + '</span>'; }).join(ja ? '' : ' ');
      return '<p class="script' + (ja ? '' : '') + '" lang="' + (ja ? 'ja' : 'en') + '">' + inner + '</p>';
    }).join('');
  }
  function btns(p) {
    return '<span class="btns"><button type="button" class="seek from" data-act="full" data-i="' + p.idx + '" aria-label="' + esc(p.label) + ' から再生">▶ ここから再生</button><button type="button" class="seek stop" data-act="stop" data-i="' + p.idx + '" aria-label="再生を停止">■ 停止</button></span>';
  }
  function trHtml(p) {   // 英語本文の直後に日本語訳(承認済み日本語原稿の対応段落のみ。無いブロックは出さない)
    if (!p.ja || !p.ja.length) return '';
    return '<div class="tr" lang="ja" data-src="' + esc(p.ja_source) + '"><span class="trtag">日本語訳</span>' +
      p.ja.map(function (t, k) { return '<p>' + jaHtml(p, k, t) + '</p>'; }).join('') + '</div>';
  }
  /* rev01-f: 英語文と日本語訳の連動。ja_align=[{g,sids,ja:[段落,開始,終了]|null}]。オフセットはJSのsubstringと同じUTF-16 code unit(正規化しない)。
     訳本文は書き換えず、群の範囲を<span class="jhl" data-jg>で包むだけ。ja_align無し/不正(範囲外・重なり)は従来どおりの素のテキスト。 */
  function jaHtml(p, k, t) {
    var al = p.ja_align;
    if (!al || !al.length) return esc(t);
    var gs = al.filter(function (g) { return g.ja && g.ja[0] === k && g.ja[1] >= 0 && g.ja[1] < g.ja[2] && g.ja[2] <= t.length; })
      .sort(function (x, y) { return x.ja[1] - y.ja[1]; });
    var out = '', pos = 0;
    for (var i = 0; i < gs.length; i++) {
      var a = gs[i].ja[1], b = gs[i].ja[2];
      if (a < pos) return esc(t);
      out += esc(t.substring(pos, a)) + '<span class="jhl" data-jg="' + p.idx + ':' + gs[i].g + '">' + esc(t.substring(a, b)) + '</span>';
      pos = b;
    }
    return out + esc(t.substring(pos));
  }
  function glossHtml(p) {   // 本文直下の意味一覧(下線対象 + Key Phrase/Word + Vocabulary。簡潔な日本語の意味のみ)
    if (!p.glossary || !p.glossary.length) return '';
    return '<div class="gloss" data-gloss="' + p.idx + '"><div class="gh">覚えておきたい表現</div><ul>' + p.glossary.map(function (g) {
      return '<li><span class="ge">' + esc(g.en) + '</span><span class="gj">' + esc(g.ja) + '</span>' +
        (g.vi != null ? '<a class="glink" href="#vi-' + lv + '-' + g.vi + '" data-vi="' + g.vi + '">解説</a>' : '') + '</li>';
    }).join('') + '</ul></div>';
  }
  /* rev01-x(③): KPカードの「解説」リンクの移動先。kp_rankが一致するVocabulary項目がちょうど1件のときだけそのindex、それ以外は-1(リンクを出さない) */
  function kpVi(k) {
    if (k.kp_rank == null || !L || !L.vocab) return -1;
    var m = [];
    L.vocab.forEach(function (v, i) { if (v.kp_rank === k.kp_rank) m.push(i); });
    return m.length === 1 ? m[0] : -1;
  }
  function card(title, body, opts) {
    opts = opts || {};
    return '<section class="card' + (opts.cls ? ' ' + opts.cls : '') + '"' + (opts.part != null ? ' data-part="' + opts.part + '"' : '') + (opts.id ? ' id="' + opts.id + '"' : '') + '>' +
      (opts.label ? '<span class="label">' + esc(opts.label) + '</span>' : '') +
      '<div class="sectionhead"><h2>' + esc(title) + '</h2>' + (opts.btn || '') + '</div>' + body + '</section>';
  }
  function render() {
    var by = function (k) { return parts.filter(function (p) { return p.kind === k; }); };
    var out = '';
    var intro = by('topic').concat(by('jtitle'));
    if (intro.length) {
      out += card('Intro', intro.map(function (p) {
        var ja = p.kind === 'jtitle';
        return '<div class="subblk" data-part="' + p.idx + '"><div class="sectionhead"><span class="note">' + (ja ? '日本語タイトル' : 'Topic') + '</span>' + btns(p) + '</div>' +
               (ja ? '<div class="jp">' + sentHtml(p) + '</div>' : sentHtml(p) + glossHtml(p)) + '</div>';
      }).join(''), { label: 'INTRO' });
    }
    by('preview').forEach(function (p) {
      var ja = JA.test(p.paragraphs.map(function (x) { return x.map(function (s) { return s.text; }).join(''); }).join(''));
      out += card('Preview', (ja ? '<div class="jp">' + sentHtml(p) + '</div>' : sentHtml(p)) + trHtml(p), { part: p.idx, btn: btns(p) });
    });
    var kps = by('kp');
    if (kps.length) {
      var hdr = kps[0].kp_header || ['英語', '意味'];
      var body = '<div class="kp">' + kps.map(function (p) {
        return p.kp.map(function (k) {
          return '<div class="kpitem" data-part="' + p.idx + '"><div><span class="th">' + esc(hdr[0]) + '</span><b>' + esc(k.en) + '</b></div>' +
                 '<div class="kpmain">' + (k.japanese_gloss ? '<div class="def"><span class="th">日本語訳</span>' + esc(k.japanese_gloss) + '</div><details class="kpdet"><summary>詳しい解説を見る</summary><div class="def"><span class="th">' + esc((k.text2 ? hdr[2] : hdr[1]) || '') + '</span>' + esc(k.text2 ? k.text2 : k.text) + '</div></details>' : '<div class="def"><span class="th">' + esc(hdr[1] || '') + '</span>' + esc(k.text) + (k.text2 ? '<span class="th th2">' + esc(hdr[2] || '') + '</span>' + esc(k.text2) : '') + '</div>') +
                 (k.title_only ? '<div class="note kptitle">※この表現は英語タイトルに登場します</div>' : '') + '</div>' +
                 '<div class="kpact"><button type="button" class="seek part" data-act="kp" data-i="' + p.idx + '" aria-label="' + esc(k.en) + ' の英語音声を再生">▶ 英語音声</button>' +
                 (kpVi(k) >= 0 ? '<a class="glink kpglink" href="#vi-' + lv + '-' + kpVi(k) + '" data-vi="' + kpVi(k) + '" aria-label="' + esc(k.en) + ' の解説へ移動">解説</a>' : '') + '</div></div>';
        }).join('');
      }).join('') + '</div><p class="note" style="margin-top:10px">Full Storyの本文中では、二重下線付きで表示されます。</p>';
      out += card('Key Phrases', body, { label: 'KEY PHRASES' });
    }
    var full = parts.filter(function (p) { return p.kind === 'comment' || p.kind === 'story'; });
    if (full.length) {
      // Full Story と In One Line は1つの連続したまとまり(同一カード内。Comment 4 の直後に In One Line)
      var b = full.map(function (p) {
        if (p.kind === 'comment') {
          return '<div class="comment" data-part="' + p.idx + '"><div class="ch"><strong>' + esc(p.label) + '</strong>' + btns(p) + '</div>' + sentHtml(p) + trHtml(p) + '</div>';
        }
        return '<div class="partblock" data-part="' + p.idx + '"><div class="ph"><b>' + esc(p.label) + '</b>' + btns(p) + '</div>' + sentHtml(p) + glossHtml(p) + trHtml(p) + '</div>';
      }).join('');
      by('oneline').forEach(function (p) {
        b += '<div class="partblock oneline" data-part="' + p.idx + '"><div class="ph"><h3>In One Line</h3>' + btns(p) + '</div>' + sentHtml(p) + glossHtml(p) + trHtml(p) + '</div>';
      });
      out += card('Full Story', b, { label: 'FULL STORY', id: 'fullstory' });
    }
    if (L.vocab && L.vocab.length) {
      var wide = window.matchMedia('(min-width: 700px)').matches;
      out += card('Vocabulary & Expressions', L.vocab.map(function (it, vi) {
        var mean = (it.fields.filter(function (f) { return f.label === '本文中の意味'; })[0] || {}).html || '';
        return '<details class="vi" id="vi-' + lv + '-' + vi + '"' + (wide ? ' open' : '') + (it.do_doing && it.do_doing.generic_word && it.do_doing.span_word ? ' data-dd="' + esc(it.do_doing.generic_word) + '" data-dds="' + esc(it.do_doing.span_word) + '"' : '') + (typeof it.quote_span === 'string' && it.quote_span ? ' data-qs="' + esc(it.quote_span) + '"' : '') + '><summary><b class="vh">' + esc(it.heading) + '</b><span class="vm">' + mean + '</span>' + (it.audio ? '<button type="button" class="seek part vplay" data-act="vocab" data-i="' + vi + '" aria-label="' + esc(it.heading) + ' の英語音声を再生">▶ 英語音声</button>' : '') + '</summary><dl>' +
          it.fields.map(function (f) { return '<dt>' + esc(f.label) + '</dt><dd>' + f.html + '</dd>'; }).join('') + '</dl></details>';
      }).join(''), { label: 'WORDS', id: 'vocab', cls: 'blk-vocab' });
    }
    if (L.todays_expression && L.todays_expression.length) {   // rev01-m: Today's Expression(キー無し=非表示。折りたたみなし・JS追加イベントなし。固定注記は見出し直下に1個)
      out += card("Today's Expression｜本日の表現", '<p class="note tx-fixed">この記事に関連する、本文には登場しない英語表現を紹介します。</p>' + L.todays_expression.map(function (it) {
        var f = {}; it.fields.forEach(function (x) { f[x.label] = x.html; });
        return '<div class="gr tx"><p class="tx-expr">' + (f['表現'] || '') + '</p><p class="tx-mean">' + (f['意味'] || '') + '</p><dl>' +
          '<dt>どんな場面で使う？</dt><dd>' + (f['どんな場面で使う？'] || '') + '</dd>' +
          '<dt>自然な例文</dt><dd><p class="tx-en">' + (f['自然な例文'] || '') + '</p><p class="tx-ja">' + (f['例文の日本語訳'] || '') + '</p></dd>' +
          (f['似た表現との違い'] ? '<dt>似た表現との違い</dt><dd>' + f['似た表現との違い'] + '</dd>' : '') + '</dl></div>';   // rev01-q TE1: 記事関連の説明欄は廃止(描画しない)
      }).join(''), { label: 'TODAY', id: 'todays', cls: 'blk-todays' });
    }
    if (L.grammar && L.grammar.length) {   // 採用0件ならコーナーごと非表示
      out += card('Grammar & Sentence Structure', L.grammar.map(function (it) {
        return '<div class="gr"><dl>' + it.fields.map(function (f) { return '<dt>' + esc(f.label) + '</dt><dd>' + f.html + '</dd>'; }).join('') + '</dl></div>';
      }).join(''), { label: 'GRAMMAR', id: 'grammar', cls: 'blk-grammar' });
    }
    if (L.think_express && L.think_express.length) {   // rev01-l: Think & Express(キー無し=非表示。回答例は<details>初期閉・JS追加イベントなし)
      out += card('Think & Express', L.think_express.map(function (it) {
        var f = {}; it.fields.forEach(function (x) { f[x.label] = x.html; });
        // rev01-zc TE2: 賛否・二択の新形式(6項目)は同じ<details>内に区切り線+もう一つの回答例(英+訳)。キー無し=''=rev01-zbとバイト同一
        var a2 = f['もう一つの回答例'] ? '<hr class="te-sep"><p class="te-en te-a2">' + f['もう一つの回答例'] + '</p><p class="te-ja te-a2">' + (f['もう一つの回答例の日本語訳'] || '') + '</p>' : '';
        return '<div class="te"><div class="te-q"><p class="te-en">' + (f['質問'] || '') + '</p><p class="te-ja">' + (f['質問の日本語訳'] || '') + '</p></div>' +
          '<details class="te-ans"><summary>回答例を見る</summary><div class="te-a"><p class="te-en">' + (f['回答例'] || '') + '</p><p class="te-ja">' + (f['回答例の日本語訳'] || '') + '</p>' + a2 + '</div></details></div>';
      }).join(''), { label: 'THINK', id: 'think', cls: 'blk-think' });
    }
    if (L.nuance && L.nuance.length) {   // ニュアンス解説(採用0件ならコーナーごと非表示)
      out += card('ニュアンス解説', L.nuance.map(function (it) {
        return '<div class="gr"><h4 class="nh">' + esc(it.heading) + '</h4><dl>' + it.fields.map(function (f) { return '<dt>' + esc(f.label) + '</dt><dd>' + f.html + '</dd>'; }).join('') + '</dl></div>';
      }).join(''), { label: 'NUANCE', id: 'nuance', cls: 'blk-nuance' });
    }
    $('content').innerHTML = out;
    emphasize();
    sentEls = {};
    Array.prototype.forEach.call(document.querySelectorAll('[data-sid]'), function (e) { sentEls[e.dataset.sid] = e; });
    jgEls = {}; sidToG = {}; activeG = null; jaHold = null; selectedSid = null;
    Array.prototype.forEach.call(document.querySelectorAll('.jhl'), function (e) { (jgEls[e.dataset.jg] = jgEls[e.dataset.jg] || []).push(e); });
    parts.forEach(function (p) { (p.ja_align || []).forEach(function (g) { if (g.ja && jgEls[p.idx + ':' + g.g]) g.sids.forEach(function (s) { sidToG[s] = p.idx + ':' + g.g; }); }); });
    capText = null; capUpdate();
  }

  /* ---------- rev01-e: 学習ブロック引用英文内の解説対象語句を太字化(表示時のみ。データの英文は不変・記事非依存) ---------- */
  var IRR = (function () {
    var g = 'get got gotten|give gave given|hold held|go went gone|take took taken|make made|come came|do did done|have has had|be is are was were been am|say said|see saw seen|know knew known|think thought|feel felt|leave left|keep kept|find found|tell told|bring brought|buy bought|run ran|write wrote written|speak spoke spoken|break broke broken|choose chose chosen|fall fell fallen|grow grew grown|let|put|cut|set|read|lose lost|mean meant|meet met|pay paid|sell sold|send sent|sit sat|stand stood|win won|begin began begun|catch caught|teach taught|forget forgot forgotten|arise arose arisen|awake awoke awoken|bear bore borne|beat beat beaten|bend bent|bet|bind bound|bite bit bitten|bleed bled|blow blew blown|breed bred|build built|burn burnt burned|burst|cast|cling clung|creep crept|deal dealt|dig dug|draw drew drawn|dream dreamt dreamed|drink drank drunk|drive drove driven|eat ate eaten|feed fed|fight fought|flee fled|fling flung|fly flew flown|forbid forbade forbidden|forgive forgave forgiven|freeze froze frozen|hang hung|hear heard|hide hid hidden|hit|hurt|kneel knelt kneeled|lay laid|lead led|lean leant leaned|leap leapt leaped|lend lent|lie lay lain|light lit|ride rode ridden|ring rang rung|rise rose risen|seek sought|shake shook shaken|shine shone|shoot shot|show showed shown|shrink shrank shrunk|shut|sing sang sung|sink sank sunk sunken|sleep slept|slide slid|speed sped|spend spent|spin spun|spit spat|split|spread|spring sprang sprung|steal stole stolen|stick stuck|sting stung|strike struck stricken|swear swore sworn|sweep swept|swim swam swum|swing swung|tear tore torn|throw threw thrown|understand understood|wake woke woken|wear wore worn|weave wove woven|weep wept|wind wound|withdraw withdrew withdrawn|undergo underwent undergone|overcome overcame|become became|forecast|rebuild rebuilt|retell retold|rewrite rewrote rewritten|upset|bid|broadcast|shed|sew sewed sewn|swell swelled swollen|thrust|tread trod trodden|stride strode stridden|mistake mistook mistaken|overtake overtook overtaken|undertake undertook undertaken|outgrow outgrew outgrown|withhold withheld|uphold upheld|lead led'.split('|'), m = {};
    g.forEach(function (x) { var w = x.split(' '); w.forEach(function (a) { m[a] = m[a] ? m[a].concat(w) : w; }); });
    return m;
  })();
  var PH = { "one's": 1, "someone's": 1, "sb's": 1, "somebody's": 1, someone: 1, somebody: 1, something: 1, sth: 1, sb: 1, oneself: 1, etc: 1 };
  function toks(s) { var r = [], re = /[A-Za-z0-9]+(?:['’][A-Za-z]+)?/g, m; while ((m = re.exec(s))) r.push({ w: m[0].toLowerCase().replace(/’/g, "'"), s: m.index, e: m.index + m[0].length }); return r; }
  /* rev01-ze QS2: 3単現(-s/-es)の語尾を外した原形が不規則動詞表のキーならその原形(語形群で照合)。表のキー自体・該当なしはそのまま。記録位置の印があり通常照合がn=0のときだけ使う */
  function stem3sg(w) {
    if (IRR[w] || w.length < 3) return w;
    if (/es$/.test(w) && IRR[w.slice(0, -2)]) return w.slice(0, -2);
    if (/s$/.test(w) && IRR[w.slice(0, -1)]) return w.slice(0, -1);
    return w;
  }
  /* rev01-ze QS1: 記録位置の印qs(制作側のsource_span)の範囲。有効=qsが本文の英文の中にちょうど1回現れる文字列(前後に空白なし)。位置はここで再計算する(Pythonの文字位置は使わない)。無効=null */
  function qsRange(text, qs) {
    if (typeof qs !== 'string' || !qs || qs !== qs.trim()) return null;
    var a = text.indexOf(qs); if (a < 0 || text.indexOf(qs, a + 1) >= 0) return null;
    return [a, a + qs.length];
  }
  function mergeAcc(text, acc) { var out = [], cur = null, prevEnd = -1; acc.forEach(function (r) { if (cur && /^\s*$/.test(text.slice(prevEnd, r[0]))) cur[1] = r[1]; else { cur = [r[0], r[1]]; out.push(cur); } prevEnd = r[1]; }); return out; }
  function forms(w) {
    if (w === 'a' || w === 'an') return ['a', 'an'];   // rev01-zf AN1: 冠詞a/anは互いに一致(次の語の音で変わる。give someone an opening <-> gives scammers a useful opening)
    if (IRR[w]) {   // 不規則動詞: 原形・過去形・過去分詞に加え、3単現(-s/-es)・-ing形(語尾e脱落・子音重ね)も候補にする
      var ex = IRR[w].slice();
      IRR[w].forEach(function (x) {
        ex.push(x + 's', x + 'es', x + 'ing');
        if (/e$/.test(x)) ex.push(x.slice(0, -1) + 'ing');
        if (!/[aeiou]$/.test(x) && x.length < 6) ex.push(x + x.slice(-1) + 'ing');
      });
      return ex;
    }
    var f = [w]; if (w.length < 3) return f;
    var last = w.charAt(w.length - 1), pre = w.slice(0, -1), cons = !/[aeiou]/.test(last);
    f.push(w + 's', w + 'es', w + 'ed', w + 'd', w + 'ing', w + 'er', w + 'est');
    if (last === 'e') f.push(pre + 'ing');
    if (last === 'e' && w.length >= 4 && !/[aeiou]/.test(w.charAt(w.length - 2))) f.push(w + 'r', w + 'st');   // rev01-u EM12: 語末-eの形容詞の比較級・最上級(close->closer/closest)
    if (last === 'y' && !/[aeiou]/.test(w.charAt(w.length - 2))) f.push(pre + 'ies', pre + 'ied', pre + 'ier', pre + 'iest');
    if (cons && /[aeiou]/.test(w.charAt(w.length - 2)) && w.length < 7) f.push(w + last + 'ed', w + last + 'ing', w + last + 'er');
    return f;
  }
  /* heading → 本文tokens上の一意な一致範囲(wildcard=プレースホルダ。空配列=特定不可)。{ranges:[[s,e]..], n:一致数} */
  /* rev01-zb EM28: do/doing一般化の印gen={w:'do'|'doing', s:本文側の1語}。見出しにwがちょうど1語・先頭でない・sが英字1語(doing=ing形で5字以上・w自身でない)のときだけ有効。不正=null(従来の照合) */
  function genOk(gen, hw) {
    if (!gen || (gen.w !== 'do' && gen.w !== 'doing') || typeof gen.s !== 'string' || !/^[a-z]+$/.test(gen.s) || gen.s === gen.w || gen.s.length < 2) return -1;
    if (gen.w === 'doing' && !(gen.s.length >= 5 && /ing$/.test(gen.s))) return -1;
    var at = -1, n = 0; hw.forEach(function (t, i) { if (t.w === gen.w) { n++; at = i; } });
    return (n === 1 && at > 0) ? at : -1;
  }
  function matchPhraseCore(heading, text, allowWild, gap, gen, sg) {
    var ht = toks(heading).map(function (t) { return { w: t.w, ph: allowWild && !!PH[t.w], f: null }; });
    if (!ht.length || ht.every(function (t) { return t.ph; })) return { n: 0, ranges: [] };
    ht.forEach(function (t, i) { if (!t.ph) t.f = forms(sg && i > 0 ? stem3sg(t.w) : t.w); });   // rev01-ze QS2: sg=3単現を原形へ戻して引く再試行(n=0かつ記録位置の印が有効なときだけmatchPhraseが指定)
    var gi = genOk(gen, ht); if (gi >= 0 && !ht[gi].ph) ht[gi].f = ht[gi].f.concat([gen.s]);   // rev01-zb EM28: 一般化した見出しのdo/doing=本文の1語(完全一致)にも一致
    var qt = toks(text), hits = [];
    var BAD2 = /^(i|he|she|we|they|its|and|or|but|if|when|because|so|then|who|which|what)$/, BND = /[.!?;:\u2026\u2014\u2013\u2015]|--|\s-\s/;   // rev01-zg G2: gap2段(挿入2語)だけの追加条件=主語代名詞/its/接続詞/関係詞の挿入と、挿入語の前後の文・節の境界記号(. ! ? ; : 三点リーダ ダッシュ類)を不可
    function ok2(qi) { if (gap < 2) return true; if (BAD2.test(qt[qi].w)) return false; return !BND.test(text.slice(qi > 0 ? qt[qi - 1].e : 0, qt[qi].s)) && !BND.test(text.slice(qt[qi].e, qt[qi + 1].s)); }
    function ph2(qi, n) { return gap < 2 || n < 1 || !BND.test(text.slice(qi > 0 ? qt[qi - 1].e : 0, qi + n < qt.length ? qt[qi + n].s : text.length)); }   // rev01-zg G2: gap2段ではプレースホルダが埋める語(1語以上)の範囲にも文節境界記号を含めない
    function rec(hi, qi, acc, g) {
      if (hi === ht.length) { hits.push(acc); return; }
      var h = ht[hi];
      if (h.ph) { for (var n = (hi > 0 && hi < ht.length - 1 ? 0 : 1); n <= 3; n++) if (qi + n <= qt.length && ph2(qi, n)) rec(hi + 1, qi + n, acc, g); return; }
      if (qi < qt.length && (h.f.indexOf(qt[qi].w.replace(/'s$/, '')) >= 0 || h.f.indexOf(qt[qi].w) >= 0)) rec(hi + 1, qi + 1, acc.concat([[qt[qi].s, qt[qi].e]]), g);   // rev01-p EM4: 見出しの所有格トークン(moment's)=引用の同トークン
      else if (hi === 0 && h.w === 'be' && qi < qt.length && /^[a-z]+'(re|m|s)$/.test(qt[qi].w)) rec(hi + 1, qi + 1, acc.concat([[qt[qi].s + qt[qi].w.indexOf("'"), qt[qi].e]]), g);   // rev01-o EM2: 短縮形('re/'m/'s)=be
      if (g < gap && hi > 0 && qi < qt.length - 1 && !/^(it|them|him|her|me|us|you|this|that|these|those|one|someone|something|anything|everything|himself|herself|themselves|myself|yourself|itself|not)$/.test(qt[qi].w) && ok2(qi)) rec(hi, qi + 1, acc.concat([[qt[qi].s, qt[qi].e]]), g + 1);   // rev01-r EM6: 見出し内部に引用側の挿入語を1語まで許す(一致0件のときだけ使う2段目)
    }
    for (var i = 0; i < qt.length; i++) rec(0, i, [], 0);
    var seen = {}, uniq = hits.filter(function (h) { var k = h.map(function (r) { return r[0]; }).join(','); if (seen[k]) return false; seen[k] = 1; return true; });
    if (uniq.length > 1 && heading.indexOf('-') < 0) {   // rev01-v EM14: 見出しにハイフンが無いとき、ハイフン連結の複合語(behind-the-scenes)の候補を除外して絞り込む(残りが1件のときだけ採用。0件・2件以上は従来どおり曖昧)
      var sp = uniq.filter(function (h) { return h.every(function (r, i) { return i === 0 || text.slice(h[i - 1][1], r[0]).indexOf('-') < 0; }); });
      if (sp.length === 1) uniq = sp;
    }
    if (uniq.length !== 1) return { n: uniq.length, ranges: [], c: uniq };   // rev01-ze QS2: c=候補(救済の判定に使う内部値。matchPhraseの戻り値には出さない)
    var out = [], cur = null, prevEnd = -1;   // 隣接トークン(間が空白のみ)は1つの太字にまとめる
    uniq[0].forEach(function (r) { if (cur && /^\s*$/.test(text.slice(prevEnd, r[0]))) cur[1] = r[1]; else { cur = [r[0], r[1]]; out.push(cur); } prevEnd = r[1]; });
    return { n: 1, ranges: out, c: uniq };
  }
  /* rev01-r EM6(gap0→gap1) + rev01-ze QS3: 通常の照合(zcと同一)がn=1ならそのまま採用。n!=1で記録位置の印qsが有効なときだけ、候補のうち太字の各範囲が印の範囲に「完全に含まれる」ものが1件だけなら採用(Vocabulary見出し=allowWildのみ) */
  function matchPhrase(heading, text, allowWild, gen, qs, mg) {   // rev01-zg: mg=許す挿入語の上限(省略=2。文法語句の第1パスだけ1)
    var r = matchPhraseCore(heading, text, allowWild, 0, gen); if (r.n === 0) r = matchPhraseCore(heading, text, allowWild, 1, gen);
    var zeroAll = (r.n === 0);   // rev01-zg G1: gap2段は「通常照合も3単現の再試行もgap1まで0件」のときだけ(zfで一致/曖昧だった項目は一切変えない)
    var sgHead = allowWild && toks(heading).some(function (t, i) { return i > 0 && !PH[t.w] && stem3sg(t.w) !== t.w; });
    if (r.n === 1 && allowWild) {   // R3 S3(observation only, no change to bold): n=1 but the bold lies outside the recorded mark range -> notify via __EMPH.qs_outside
      var q1 = qsRange(text, qs);
      if (q1 && !r.ranges.every(function (x) { return x[0] >= q1[0] && x[1] <= q1[1]; })) return { n: 1, ranges: r.ranges, qs_outside: true };
    }
    if (r.n !== 1 && allowWild) {
      var q = qsRange(text, qs);
      if (q) {
        var cs = r.c || [];
        if (r.n === 0 && sgHead) {
          var r2 = matchPhraseCore(heading, text, allowWild, 0, gen, true); if (r2.n === 0) r2 = matchPhraseCore(heading, text, allowWild, 1, gen, true); cs = r2.c || [];
          if (r2.n !== 0) zeroAll = false;
        }
        var inn = cs.filter(function (h) { return h.every(function (x) { return x[0] >= q[0] && x[1] <= q[1]; }); });
        if (inn.length === 1) return { n: 1, ranges: mergeAcc(text, inn[0]), rescue: 'qs' };   // rev01-zg G1: 記録位置の救済(gap0/gap1/3単現)はgap2より先
      }
    }
    if (zeroAll && (mg === undefined || mg >= 2)) {   // rev01-zg G1: gap2段(最後)。挿入語2語まで・追加条件はmatchPhraseCoreのok2
      var r3 = matchPhraseCore(heading, text, allowWild, 2, gen), q3 = allowWild ? qsRange(text, qs) : null, usedSg = false;
      if (r3.n === 0 && q3 && sgHead) { r3 = matchPhraseCore(heading, text, allowWild, 2, gen, true); usedSg = true; }
      if (q3) {   // 記録位置の印が有効なVocabulary: gap2の一致が印の範囲内にあるときだけ採用。範囲外は0件扱い
        var in3 = (r3.c || []).filter(function (h) { return h.every(function (x) { return x[0] >= q3[0] && x[1] <= q3[1]; }); });
        if (in3.length === 1) return (r3.n === 1 && !usedSg) ? { n: 1, ranges: r3.ranges } : { n: 1, ranges: mergeAcc(text, in3[0]), rescue: 'qs' };
        return { n: 0, ranges: [] };
      }
      return { n: r3.n, ranges: r3.ranges };
    }
    return { n: r.n, ranges: r.ranges };
  }
  function wrapRanges(dd, ranges) {
    var nodes = [], w = document.createTreeWalker(dd, NodeFilter.SHOW_TEXT, null), n, off = 0;
    while ((n = w.nextNode())) { nodes.push({ n: n, s: off, e: off + n.nodeValue.length }); off += n.nodeValue.length; }
    ranges.slice().reverse().forEach(function (r) {
      nodes.slice().reverse().forEach(function (x) {
        var a = Math.max(r[0], x.s), b = Math.min(r[1], x.e); if (a >= b) return;
        var t = x.n, mid = (a > x.s) ? t.splitText(a - x.s) : t; if (b < x.e) mid.splitText(b - a);
        var st = document.createElement('strong'); st.className = 'target-term'; mid.parentNode.insertBefore(st, mid); st.appendChild(mid);
      });
    });
  }
  function ddOf(box, label) { var dts = box.querySelectorAll('dt'); for (var i = 0; i < dts.length; i++) if (dts[i].textContent === label) return dts[i].nextElementSibling; return null; }
  function emphasize() {
    var stats = { vocab: [], nuance: [], grammar: [] };
    function item(kind, box, heading, qLabel) {
      var gw = box.getAttribute('data-dd'), gs = box.getAttribute('data-dds'), gen = (kind === 'vocab' && gw && gs) ? { w: gw, s: gs } : null;   // rev01-zb EM29
      var dd = ddOf(box, qLabel), text = dd ? dd.textContent : '', r = matchPhrase(heading, text, true, gen, kind === 'vocab' ? box.getAttribute('data-qs') : null);   // rev01-ze QS1: 記録位置の印(Vocabularyのみ)
      if (dd && r.ranges.length) wrapRanges(dd, r.ranges);
      stats[kind].push({ heading: heading, bold: r.ranges.length ? dd.querySelectorAll('strong.target-term').length : 0, matches: r.n, reason: r.ranges.length ? null : (r.n ? 'multiple_candidates' : 'no_match') }); if (r.rescue || r.qs_outside) { var st0 = stats[kind][stats[kind].length - 1]; if (r.rescue) st0.rescue = r.rescue; else st0.qs_outside = true; st0.qs = box.getAttribute('data-qs'); st0.bold_text = dd ? Array.prototype.map.call(dd.querySelectorAll('strong.target-term'), function (e) { return e.textContent; }) : []; }   /* R3 S2/S3 observation */    // rev01-ze QS3: 救済で採用した項目だけ印を残す(観測用)
    }
    Array.prototype.forEach.call(document.querySelectorAll('#vocab details.vi'), function (b) { item('vocab', b, b.querySelector('.vh').textContent, '本文の英文'); });
    Array.prototype.forEach.call(document.querySelectorAll('#nuance .gr'), function (b) { item('nuance', b, b.querySelector('.nh').textContent, '本文の英文'); });
    Array.prototype.forEach.call(document.querySelectorAll('#grammar .gr'), function (b) {   // 文法: 解説本文の「…」内の英語2語以上の語句のうち、引用英文に一意に一致する最初のもの
      var dd = ddOf(b, '対象となる本文英文'), ex = ddOf(b, '文法・構文の仕組み'), text = dd ? dd.textContent : '', res = null, reason = 'no_english_phrase_in_explanation', heads = [], re = /「([^」]+)」/g, m;
      while (ex && (m = re.exec(ex.textContent))) { var c = m[1].trim(); if (/^[A-Za-z][A-Za-z0-9'’,\- ]*$/.test(c) && toks(c).length >= 2) heads.push(c); }
      if (heads.length) reason = 'no_unique_match';
      var anyHit = false;   // rev01-zg G3: 文法語句は「全語句がgap1まで0件」のときだけgap2(第1パス=gap1まで・第2パス=gap2)
      for (var i = 0; i < heads.length && !res; i++) { var r = matchPhrase(heads[i], text, false, undefined, undefined, 1); if (r.ranges.length) res = { h: heads[i], r: r }; else if (r.n > 1) reason = 'multiple_candidates'; if (r.n > 0) anyHit = true; }
      for (var j = 0; heads.length && !res && !anyHit && j < heads.length; j++) { var r3 = matchPhrase(heads[j], text, false, undefined, undefined, 2); if (r3.ranges.length) res = { h: heads[j], r: r3 }; else if (r3.n > 1) reason = 'multiple_candidates'; }
      if (res) wrapRanges(dd, res.r.ranges);
      stats.grammar.push({ heading: res ? res.h : null, bold: res ? 1 : 0, reason: res ? null : reason });
    });
    window.__EMPH = stats; window.__matchPhrase = matchPhrase;   // 検証用の読取専用フック
  }

  /* ---------- 再生 ---------- */
  function ensureSrc(url) { if (A.src !== url) { A.src = url; A.load(); } }
  function withMeta(fn) { if (A.readyState >= 1) fn(); else A.addEventListener('loadedmetadata', function h() { A.removeEventListener('loadedmetadata', h); fn(); }); }
  function playNow() { var pr = A.play(); if (pr && pr.catch) pr.catch(function (e) { if (e.name !== 'AbortError') console.warn('play()', e.name); }); }
  function playFull(at) { selectedSid = null; mode = 'full'; curIdx = null; kpEnd = null; ensureSrc(audioUrl(L.main)); withMeta(function () { if (at != null) A.currentTime = at; playNow(); }); labels(); }
  /* Key Phrase の発音: 既存KP区間mp3(番号→英語→日本語の意味(Advは英語解説)→英語再掲)のうち、最初の英語発話の区間だけを再生し、終端で停止(音声ファイルは不変) */
  function playKp(i, k) {
    var kk = parts[i].kp[k || 0], ea = kk && kk.en_audio; if (!ea) return;
    selectedSid = null; mode = 'kp'; curIdx = i; kpEnd = ea.end; ensureSrc(audioUrl(parts[i].seg));
    withMeta(function () { A.currentTime = ea.start; playNow(); }); labels();
  }
  function playVocab(vi) {   // rev01-g: Vocabulary項目の英語音声(KPと同じ契約の単体mp3。区間指定なし)
    var it = L.vocab && L.vocab[vi], au = it && it.audio; if (!au) return;
    if (mode !== 'vocab') resumeAt = mode === 'full' ? (A.currentTime || 0) : (mode === 'kp' && curIdx != null ? parts[curIdx].start : null);
    selectedSid = null; mode = 'vocab'; vocabI = vi; curIdx = null; kpEnd = null;
    ensureSrc(R2AM.map(new URL(au.file, location.href).href, window));
    withMeta(function () { A.currentTime = 0; playNow(); }); labels();
  }
  function endVocab() {   // 単体音声の終端: 停止して通し再生の状態へ戻す(自動再生しない)
    var at = resumeAt; A.pause(); mode = 'full'; vocabI = null; resumeAt = null;
    ensureSrc(audioUrl(L.main)); withMeta(function () { A.currentTime = at || 0; tick(); });
  }
  function endKp() {   // 英語区間の終端: 停止して通し再生の状態へ戻す(意味・再掲は再生されない)
    var i = curIdx; A.pause(); mode = 'full'; kpEnd = null; curIdx = null;
    ensureSrc(audioUrl(L.main)); withMeta(function () { A.currentTime = parts[i].start; tick(); });
  }
  function dur() {
    var d = mode === 'vocab' && vocabI != null ? L.vocab[vocabI].audio.dur : (mode === 'kp' && curIdx != null ? parts[curIdx].dur : L.total_sec);
    return (isFinite(A.duration) && A.duration > 0 && A.readyState >= 1) ? A.duration : d;
  }
  function gt() { return (mode === 'kp' && curIdx != null ? parts[curIdx].start : 0) + (A.currentTime || 0); }
  function labels() {
    var pi = currentPartIdx();
    $('nowLabel').textContent = (mode === 'vocab' && vocabI != null) ? ('英語音声: ' + L.vocab[vocabI].heading) : (mode === 'kp' && curIdx != null) ? ('英語音声: ' + parts[curIdx].label) : ('全体' + (pi != null && A.currentTime > 0 && parts[pi].kind !== 'sfx' && parts[pi].kind !== 'fixed' ? ' · ' + parts[pi].label : ''));
  }
  function currentPartIdx() {
    if (mode === 'vocab') return null;
    if (mode === 'kp') return curIdx;
    var g = gt(), r = null;
    for (var i = 0; i < parts.length; i++) { if (g >= parts[i].start - 0.001) r = i; else break; }
    return r;
  }
  function jaLight(sid) {   // rev01-f: 英語文のon/offに連動して、対応する日本語群だけを点灯する
    var g = sid ? (sidToG[sid] || null) : jaHold;   // 文と文の間: 同一群の前後の文に挟まれている間(jaHold)は消さない
    if (g === activeG) return;
    if (activeG && jgEls[activeG]) jgEls[activeG].forEach(function (e) { e.classList.remove('on'); });
    activeG = g;
    if (g && jgEls[g]) jgEls[g].forEach(function (e) { e.classList.add('on'); });
    capUpdate();
  }

  /* ===== rev01-i: 点灯中の日本語1文を固定再生バー内に表示(補助表示のみ。再生・点灯ロジックは無変更)。ON/OFF切替・既定ON ===== */
  /* APP-TITLE-JA-CAPTION-1228: タイトル読み上げ(Topic)の日本語キャプション。字幕欄だけに出す(本文・全文訳・音声は不変)。優先順: ja_align → caption_ja → 訳の表 → 日本語題 */
  var TITLE_JA_BY_EN = {"Could Fear of Legal Trouble Stop You from Using an AED on a Woman?.": "法的なトラブルが怖くて、女性へのAED使用をためらってしまう？", "AI's Challenge to the Locks Protecting Our Online Lives.": "ネット上の暮らしを守る鍵に、AIが挑む", "AI Saves Time, But Where Does It Go?": "AIで時間は節約できる。では、その時間はどこへ？", "When AI Helps Us Find the Words, Does Care Still Feel Real?": "AIに言葉選びを手伝ってもらっても、思いやりは本物に感じられる？", "If AI Can Translate, Why Learn a Language?.": "AIが翻訳できるなら、なぜ言語を学ぶの？", "After a Bear Was Killed, Can People and Bears Both Be Safe?": "クマが駆除された後、人もクマも安全でいられる？", "What Does It Feel Like to Rip Someone Off?": "人からぼったくるのは、どんな気分？", "When Manga Characters Text Back.": "漫画のキャラクターが返信してくるとき", "Is Carrying Your Backpack in Front Enough?": "リュックは前に抱えれば、それで十分？", "Can a Five-Minute AI Chat Change Your Mind?": "AIと5分話すだけで、考えは変わる？", "A Robot's Off Switch Can't Turn Off Human Feelings.": "ロボットの停止スイッチでは、人の感情は止められない", "An Orange in a Toy Capsule for Her Last High School Lunch.": "高校最後のお弁当に、おもちゃのカプセルに入ったミカン", "Give Up the Keys? What Happens Next?": "車の鍵を手放す？ その後はどうなる？", "Give Up Your License? What Happens Next?": "免許を手放す？ その後はどうなる？", "Can a Picture Help Bridge Two Home Dreams?.": "1枚の絵が、二人の思い描く家の違いを埋める助けになる？", "How Long Before Waiting Feels Like Being Forgotten?": "どれくらい待たされると、忘れられたように感じる？", "Why Ban Phone Calls at ATMs Without a Fine?": "罰金もないのに、なぜATMでの通話を禁止する？", "Could Two-Second Videos Make Ordinary Moments Worth Sharing?.": "2秒の動画で、何気ない瞬間も共有する価値が出てくる？", "Could Ten Million Yen Make Room for a Third Child?.": "1000万円あれば、3人目の子どもを持つ余裕ができる？", "What Makes Wedding Guests Glad They Came?.": "結婚式のゲストが「来てよかった」と思うのは、何があるから？", "Why Can Sleeping In on Weekends Leave You Tired on Monday?.": "週末の寝坊で、なぜ月曜日に疲れが出ることがある？", "Before the Last Light.": "最後の光が消える前に", "The Three-Day Promise.": "3日間の約束", "Can an Insult Stay Within the Bounds of Criticism?": "侮辱は、批評の範囲に収まることがある？", "What the 60 Percent Figure Really Says About Changing Jobs After 35.": "35歳からの転職について「6割」という数字が本当に示すもの", "What Dinner Rule Were People in Their 30s Glad to Drop?": "30代がやめてよかった、夕食の決まりごとは？", "Can Oracle and Micron Earnings Restore Confidence in AI Stocks?": "OracleとMicronの決算は、AI関連株への信頼を取り戻せる？", "Did a Camera Really Film That TV Scene?": "テレビのあの場面は、本当にカメラで撮影されたもの？"};
  document.body.setAttribute('data-title-caption', '1');
  function titleCap(sid) {
    if (!sid) return '';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.kind !== 'topic' || !(p.paragraphs || []).some(function (a) { return a.some(function (s) { return s.sid === sid; }); })) continue;
      if (typeof p.caption_ja === 'string' && p.caption_ja) return p.caption_ja;
      var t = (Object.prototype.hasOwnProperty.call(TITLE_JA_BY_EN, art.topic_en) && TITLE_JA_BY_EN[art.topic_en]) || art.title_ja;
      return typeof t === 'string' && t ? '今日のトピックは「' + t.replace(/「/g, '『').replace(/」/g, '』') + '」です。' : '';
    }
    return '';
  }
  var capText = null;
  function capUpdate() {   // activeG(点灯中の日本語群)の本文だけを表示。群なし/null/日本語なしは空(誤表示しない)。OFF中も更新する(ONへ戻した時に現在の訳を即表示)
    var el = $('jcapT'); if (!el) return;
    var t = (activeG && jgEls[activeG]) ? jgEls[activeG].map(function (e) { return e.textContent; }).join('') : titleCap(activeSid);
    if (t === capText) return;
    capText = t; el.textContent = t; $('jcap').classList.toggle('empty', !t); $('jcap').scrollTop = 0;
  }
  function capSetOn(on, keepUrl) {   // 再生・位置・点灯には触れない。設定保持=URLの?caption=(レベル切替の?lv=と同方式。history.replaceState)
    document.body.classList.toggle('capon', on); document.body.classList.toggle('capoff', !on);
    var b = $('capToggle'); if (b) { b.textContent = '字幕 ' + (on ? 'ON' : 'OFF'); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    if (!keepUrl) { try { var u = new URL(location.href); if (on) u.searchParams.delete('caption'); else u.searchParams.set('caption', '0'); history.replaceState(null, '', u); } catch (e) { } }
  }
  (function capInit() {
    var b = $('capToggle'); if (b) b.addEventListener('click', function () { capSetOn(!document.body.classList.contains('capon')); });
    capSetOn(Q.get('caption') !== '0', true);
  })();
  function gapGroup(g) {   // 文と文の間(2秒未満)で前後の文が同じ群なら、その群を返す
    var lo = 0, hi = sync.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (sync[m].start <= g) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 0 || k + 1 >= sync.length) return null;
    var a = sidToG[sync[k].sid], b = sidToG[sync[k + 1].sid];
    return (a && a === b && sync[k + 1].start - sync[k].end < 2.0) ? a : null;
  }
  function highlight(sid) {
    jaLight(sid);
    if (sid === activeSid) return;
    if (activeSid && sentEls[activeSid]) sentEls[activeSid].classList.remove('on');
    activeSid = sid;
    capUpdate();
    if (sid && sentEls[sid]) {
      var el = sentEls[sid]; el.classList.add('on');
      if (!A.paused && Date.now() - lastUserScroll > 3500) {
        var r = el.getBoundingClientRect(), barTop = $('bar').getBoundingClientRect().top;
        if (r.top < 70 || r.bottom > barTop - 16) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }
  function findActive(g) {
    var lo = 0, hi = sync.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (sync[m].start <= g) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k >= 0 && g < sync[k].end) return sync[k].sid;
    return null;                                  // 文と文の間・長い無音・終了後は強調なし
  }
  function tick() {
    if (mode === 'kp' && kpEnd != null && !A.paused && (A.currentTime || 0) >= kpEnd) { endKp(); return; }
    var d = dur(), c = A.currentTime || 0;
    $('seek').value = d ? Math.min(1000, Math.round(c / d * 1000)) : 0; $('tCur').textContent = fmt(c);
    $('tTot').textContent = fmt(d);
    $('pp').textContent = A.paused ? '▶' : '⏸'; $('pp').setAttribute('aria-label', A.paused ? '再生' : '一時停止');
    labels();
    var pi = currentPartIdx();
    Array.prototype.forEach.call(document.querySelectorAll('[data-part].now'), function (e) { if (Number(e.dataset.part) !== pi || (A.paused && A.currentTime === 0)) e.classList.remove('now'); });
    if (pi != null && !(A.paused && A.currentTime === 0)) Array.prototype.forEach.call(document.querySelectorAll('[data-part="' + pi + '"]'), function (e) { e.classList.add('now'); });
    if (!A.paused || (selectedSid && Math.abs((A.currentTime || 0) - selTime) > 0.3)) selectedSid = null;   // rev01-h: 再生中は自動ハイライト優先(クリック選択は次のtickで自動ハイライトへ戻る)。選択後に再生位置が動いた場合(シーク等)も解除
    if (selectedSid) { jaHold = null; highlight(selectedSid); }   // rev01-h: 停止中・一時停止中は選択を維持(日本語はsidToGのみ=未確定は点灯しない)
    else if (sync.length) { var ga = mode === 'vocab' ? null : findActive(gt()); jaHold = (ga || mode === 'vocab') ? null : gapGroup(gt()); highlight(ga); }
    window.__EUP = { mode: mode, curIdx: curIdx, gt: gt(), active: activeSid, paused: A.paused, level: lv, article: art && art.id, syncKind: syncKind, src: A.src, jg: activeG, vi: vocabI, sel: selectedSid };
  }
  function selectSentence(sid) {   // rev01-h: 文クリック=その文と対応する日本語を点灯するのみ。再生開始・シーク・一時停止は一切しない
    if (!sid || !sentEls[sid]) return;
    if (A.paused) { selectedSid = sid; selTime = A.currentTime || 0; tick(); return; }   // 停止中・一時停止中=選択を維持 / 再生中=一瞬描くだけで次のtickが自動ハイライトへ戻す(保存しない)
    highlight(sid);
  }
  function loop() { tick(); raf = A.paused ? 0 : requestAnimationFrame(loop); }
  function kick() { if (!raf) raf = requestAnimationFrame(loop); }

  /* ---------- 同期データ(文単位ハイライトのフック) ---------- */
  function norm(j) {
    var a = Array.isArray(j) ? j : (j.sentences || []);
    return a.map(function (s) { return { sid: s.sid, start: Number(s.start != null ? s.start : s.start_sec), end: Number(s.end != null ? s.end : s.end_sec) }; })
            .filter(function (s) { return s.sid && isFinite(s.start) && isFinite(s.end); }).sort(function (x, y) { return x.start - y.start; });
  }
  function loadSync() {
    sync = []; syncKind = 'none'; highlight(null);
    var done = function () { tick(); };
    return fetchJson('data/sync_' + lv + '.json').then(function (j) { sync = norm(j); syncKind = 'real'; done(); }).catch(function (e) { console.warn(e); done(); });
  }

  /* ---------- レベル切替・初期化 ---------- */
  function setLevel(next) {
    lv = next; L = art.levels[lv]; parts = L.parts;
    A.pause(); selectedSid = null; mode = 'full'; curIdx = null; kpEnd = null; activeSid = null;
    ensureSrc(audioUrl(L.main));
    $('eyebrow').textContent = 'English Your Way · ' + LEVEL_NAME[lv];
    $('playAll').textContent = '▶ 全体を再生(' + fmt(L.total_sec) + ')';
    Array.prototype.forEach.call($('tabs').children, function (b) { b.setAttribute('aria-selected', b.dataset.lv === lv ? 'true' : 'false'); });
    document.title = art.title_ja + '｜' + LEVEL_NAME[lv];
    var u = new URL(location.href); u.searchParams.set('lv', lv); history.replaceState(null, '', u);
    render(); labels(); loadSync();
  }
  function init() {
    Promise.all([fetchJson('data/article.json'), R2AM.load(window, new URL('../../webapp_proto_01/', location.href).href)]).then(function (rs) {
      var j = rs[0]; art = j;
      $('jaTitle').textContent = art.title_ja; $('enTitle').textContent = art.topic_en;
      /* ===== rev01-k: 題の横の小サムネイル(article.thumbnailがあるときだけ。読込失敗は削除して従来表示) ===== */
      (function () {
        var th = art.thumbnail, hero = $('jaTitle').parentNode, old = hero.querySelector('.hero-thumb');
        if (old) old.parentNode.removeChild(old);
        if (!th || th.file !== 'thumb.png') return;
        var im = new Image(); im.className = 'hero-thumb'; im.alt = ''; im.width = 88; im.height = 88;
        im.onerror = function () { if (im.parentNode) im.parentNode.removeChild(im); };
        im.src = th.file + '?v=' + String(th.sha256).slice(0, 8);
        hero.insertBefore(im, hero.firstChild);
      })();
      if (art.notice) { $('notice').textContent = art.notice; $('notice').hidden = false; }
      $('tabs').innerHTML = Object.keys(art.levels).map(function (k) { return '<button type="button" role="tab" data-lv="' + k + '">' + LEVEL_NAME[k] + '</button>'; }).join('');
      var want = Q.get('lv'); setLevel(art.levels[want] ? want : Object.keys(art.levels)[0]);
    }).catch(function (e) { $('content').innerHTML = '<div class="error"><strong>表示エラー</strong><br>' + esc(e.message) + '</div>'; });
  }

  /* ---------- イベント ---------- */
  $('content').addEventListener('click', function (e) {
    var se = e.target.closest('.sent');
    if (se && !e.target.closest('button')) { selectSentence(se.dataset.sid); return; }
    var gl = e.target.closest('a.glink');
    if (gl) {   // 意味一覧の「解説」: 該当表現の解説(Vocabulary項目)へ直接移動し、開く
      e.preventDefault();
      var t = $('vi-' + lv + '-' + gl.dataset.vi);
      if (t) { t.open = true; t.scrollIntoView({ block: 'start', behavior: 'smooth' }); t.classList.add('flash'); setTimeout(function () { t.classList.remove('flash'); }, 2200); }
      return;
    }
    var b = e.target.closest('button[data-act]'); if (!b) return;
    if (b.dataset.act === 'vocab') { e.preventDefault(); playVocab(Number(b.dataset.i)); return; }
    if (b.dataset.act === 'stop') { A.pause(); tick(); return; }   // rev01-c: 停止(連続再生中も)。位置は保持し、固定バー/ここから再生で再開
    var i = Number(b.dataset.i);
    if (b.dataset.act === 'kp') playKp(i, 0); else playFull(parts[i].start);
  });
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('button[data-lv]'); if (b && b.dataset.lv !== lv) setLevel(b.dataset.lv); });
  $('playAll').addEventListener('click', function () { playFull(0); window.scrollTo({ top: 0, behavior: 'smooth' }); });
  $('pp').addEventListener('click', function () { if (A.paused) { if (!A.src) playFull(0); else playNow(); } else A.pause(); });
  $('back10').addEventListener('click', function () { selectedSid = null; A.currentTime = Math.max(0, A.currentTime - 10); tick(); });
  $('fwd10').addEventListener('click', function () { selectedSid = null; A.currentTime = Math.min(dur() - 0.05, A.currentTime + 10); tick(); });
  $('seek').addEventListener('input', function () { selectedSid = null; A.currentTime = Math.min(dur() - 0.05, this.value / 1000 * dur()); tick(); });
  ['play', 'playing'].forEach(function (ev) { A.addEventListener(ev, kick); });
  ['pause', 'seeked', 'timeupdate', 'loadedmetadata', 'durationchange'].forEach(function (ev) { A.addEventListener(ev, tick); });
  A.addEventListener('ended', function () { if (mode === 'vocab') endVocab(); else tick(); });
  A.addEventListener('error', function () {
    console.warn('audio error', A.error && A.error.code, A.src);
    var at = A.currentTime || 0, was = !A.paused, fr = R2AM.fallback(A.src, window);
    if (fr) { A.src = fr; A.load(); if (at > 0) withMeta(function () { A.currentTime = at; if (was) playNow(); }); } else R2AM.release(A.src, window);
  });
  ['wheel', 'touchmove'].forEach(function (ev) { window.addEventListener(ev, function () { lastUserScroll = Date.now(); }, { passive: true }); });

  init();
})();
