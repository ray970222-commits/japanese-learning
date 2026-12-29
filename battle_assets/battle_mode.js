/**
 * BattleQuizController - Modular Pokémon Battle Mode for GSAT Vocab PWA
 * Integrates:
 *   1) 27x 384x384 HD Continuous Sprite Sheets (battle_assets/v6_sheets/manifest.json)
 *   2) Claude's 14-Skill WebGL BattleVFXEngine (battle_assets/battle_vfx.js)
 *   3) Claude's 5-Arena Physics BattleStageBG v9 (battle_assets/stage_bg/battle-stage-bg.js)
 */
(function () {
  'use strict';

  const ASSET_BASE = 'battle_assets/';
  const P_MAX = 100;       // 進化前血量上限
  const P_MAX_MEGA = 120;  // 進化後血量上限
  // 角色特性：都要進化後才有，要調整只改這裡
  const TRAIT = {
    dragonPower: 1.35,                                // 超級噴火龍 X：傷害是另外兩隻進化後的幾倍
    petalHeal: { crit: 0.08, med: 0.05, light: 0.03 }, // 仙子伊布：快、中、慢答對時回復最大血量的比例
    guards: 1,                                        // 披風皮卡丘：每隻 BOSS 可以撐住幾次
    lastStand: 1.5,                                   // 披風皮卡丘：剩 1 HP 時，每次攻擊的傷害倍率
  };
  const M_MAX = 130;
  // 打倒超夢後出場的最終 BOSS。hit＝幾毫秒後打中；dash＝[開始衝, 到玩家面前, 開始退, 回到原位]
  const FINAL = {
    name: '謎擬Q', hp: 200, heal: 30,
    moves: {
      claw: { name: '暗影爪', sheet: 'claw', hits: [330], dash: [60, 240, 620, 900], len: 1000 },
      rough: { name: '嬉鬧', sheet: 'rough', hits: [470, 830, 1180], dash: [210, 420, 1420, 1900], len: 2250, reach: 0.12 },
      sneak: { name: '影子偷襲', sheet: 'sneak', hits: [1340], dash: [650, 960, 1620, 1850], len: 1900 },
      swords: { name: '劍舞・暗影爪', sheet: 'swords', then: 'claw', wait: 1120, hits: [1450], dash: [1180, 1360, 1740, 2020], len: 2150 },
      // 斬殺技：打擊點跟著第 13、14 格走，不用計時器
      finisher: { name: '巨影裂爪', sheet: 'finisher', hits: [], dash: [620, 1190, 1720, 2250], len: 2300, reach: 0.36 },
    },
  };
  // 第二位最終 BOSS：達克萊伊。跟謎擬Q 每場隨機一隻，要調整只改這裡
  const DARKRAI = {
    name: '達克萊伊', char: 'darkrai', hp: 200, heal: 30, wide: true, canvas: [624, 424, 200, 40], // 畫布寬、高、左邊和上面多留的空間
    hit: { wrong: 22, timeout: 28 }, power: 1.5,       // 答錯、時間到扣多少；半血後的倍率（33／42）
    dream: { slow: 0.8, slowRage: 0.75, bite: 0.05 },  // 噩夢：下一題剩幾成時間（半血後）、連錯追加扣最大血量的比例
    tag: ['暗黑夢魘', '噩夢領域・強化'],
    awaken: '達克萊伊展開了『噩夢領域』！攻擊大幅強化！', burst: 4, // 覺醒動畫第幾格爆發
    // 各招出現的比重：[前半段, 半血後]。hit＝第幾格打中；shot＝[圖, 第幾格射出, 第幾格飛到]
    moves: {
      void: { name: '暗黑洞', sheet: 'void', odds: [1, 3], hit: 11, shot: ['orb', 8, 9], boom: 'boom', stop: 0.07 },
      pulse: { name: '惡之波動', sheet: 'pulse', odds: [3, 2], hit: 4, stop: 0.055, dash: [40, 270, 560, 780], reach: 0.99 },
      sneak: { name: '影子偷襲', sheet: 'sneak', odds: [3, 2], hit: 4, stop: 0.055, dash: [100, 330, 580, 800], reach: 0.5 },
    },
  };
  const BOSSES = { mimikyu: FINAL, darkrai: DARKRAI };
  Object.assign(FINAL, { char: 'finalboss', veil: true, hit: { wrong: 22, timeout: 28 }, power: 1.5, awaken: '謎擬Q生氣了！攻擊力上升！' });
  // 測試用：網址加 ?boss=darkrai 或 ?boss=mimikyu 可以指定，平常各 50%
  const pickBoss = () => { const b = new URLSearchParams(location.search).get('boss'); return BOSSES[b] ? b : Math.random() < 0.5 ? 'mimikyu' : 'darkrai'; };
  // 超夢的念力屏障：整場一次，要調整只改這裡
  const BARRIER = { at: 0.5, hits: 2, weak: 0.5, backlash: 10 }; // 剩幾成血開盾、中慢速要打幾下、中慢速傷害倍率、快速破盾的額外傷害
  const GUARD_POSE = { intact: 'guard', cracked: 'crack' };
  const MEGA_COMBO = 3;

  const FIGHTERS = {
    pikachu: {
      name: '皮卡丘', sub: 'Lv.50', icon: '⚡',
      moves: {
        light: { name: '電光一閃', sheet: 'quick_attack', vfx: 'speed_dash', dmg: 12, lunge: true, pop: 'light', hint: '💨 電光一閃' },
        med:   { name: '電球', sheet: 'electro_ball', vfx: 'electric_orb', dmg: 20, lunge: false, pop: 'crit', hint: '🟡 電球！' },
        crit:  { name: '十萬伏特', sheet: 'thunderbolt', vfx: 'electric_bolt', dmg: 28, lunge: false, pop: 'crit', hint: '⚡ 十萬伏特！' },
        fin:   { name: '超載雷雲・十萬伏特', sheet: 'finisher', vfx: 'thunder_storm', dmg: 45, lunge: false, pop: 'crit fin' },
      },
    },
    charizard: {
      name: '噴火龍', sub: 'Lv.55', icon: '🔥',
      moves: {
        light: { name: '龍爪', sheet: 'dragon_claw', vfx: 'emerald_slash', dmg: 14, lunge: true, pop: 'fire', hint: '🐉 龍爪' },
        med:   { name: '噴射火焰', sheet: 'flamethrower', vfx: 'fire_torrent', dmg: 22, lunge: false, pop: 'fire', hint: '🔥 噴射火焰！' },
        crit:  { name: '大字爆炎', sheet: 'fire_blast', vfx: 'fire_spin', dmg: 30, lunge: false, pop: 'fire', hint: '🔥 大字爆炎！' },
        fin:   { name: '烈焰俯衝・爆炸烈焰', sheet: 'finisher', vfx: 'flame_dive', dmg: 48, lunge: false, pop: 'fire fin' },
      },
    },
    megax: {
      name: '超級噴火龍 X', sub: 'MEGA X', icon: '💎',
      moves: {
        light: { name: '蒼炎龍爪', sheet: 'blue_claw', vfx: 'azure_slash', dmg: 20, lunge: true, pop: 'blue', hint: '💎 蒼炎龍爪' },
        med:   { name: '龍之波動', sheet: 'dragon_pulse', vfx: 'blue_plasma_fire', dmg: 30, lunge: false, pop: 'blue', hint: '🔵 龍之波動！' },
        crit:  { name: '蒼藍閃焰衝鋒', sheet: 'flare_blitz', vfx: 'blue_plasma_fire', dmg: 40, lunge: true, pop: 'blue', hint: '💎 蒼藍閃焰衝鋒！' },
        fin:   { name: '終結技・蒼藍爆炸烈焰', sheet: 'finisher', vfx: 'blue_plasma_fire', dmg: 56, lunge: false, pop: 'blue fin' },
      },
    },
  };

  // 皮卡丘進化：噴火龍 Y 披風型態。hit＝第幾格打中（從 0 算）；cast＝[第幾格放特效, 特效毫秒]
  FIGHTERS.pikay = {
    name: '皮卡丘・噴火龍 Y', short: '皮卡丘 Y', sub: 'MEGA Y', icon: '🔥',
    moves: {
      light: { name: '強化衝撞', sheet: 'tackle', vfx: 'heat_tackle', cast: [9, 700], hit: 9, stop: 0.05, dash: [190, 560, 710, 950], len: 1255, dmg: 20, pop: 'light', hint: '💨 強化衝撞' },
      med:   { name: '日輪烈焰電球', sheet: 'orb', vfx: 'solar_orb', cast: [8, 720], hit: 11, boom: 'boom', dmg: 30, pop: 'fire', hint: '☀️ 日輪烈焰電球！' },
      crit:  { name: '噴火龍 Y 虛影・爆炸烈焰電擊', sheet: 'strong', vfx: 'fire_beam', cast: [8, 1000], hit: 12, dmg: 40, pop: 'fire', hint: '🔥 噴火龍 Y 虛影！' },
      fin:   { name: '極焰電神雷鳴', sheet: 'strong', vfx: 'flame_dive', cast: [7, 1000], hit: 12, dmg: 56, pop: 'fire fin' },
    },
  };
  // 伊布 → 仙子伊布。shot＝[圖, 第幾格射出, 第幾格飛到]；shock＝打中那一格（震動、卡幀）；hit＝扣血那一格；burn:false＝敵人身上不要有燒灼效果
  FIGHTERS.eevee = {
    name: '伊布', sub: 'Lv.50', icon: '🦊',
    moves: {
      light: { name: '撞擊', sheet: 'tackle', vfx: 'tackle_puff', cast: [6, 650], hit: 6, dash: [130, 345, 430, 760], len: 1130, reach: 0.5, burn: false, dmg: 12, pop: 'light', hint: '💨 撞擊' },
      med:   { name: '影子球', sheet: 'ball', vfx: 'shadow_pop', cast: [10, 800], hit: 11, shock: 10, stop: 0.05, shot: ['orb', 7, 10], boom: 'ball_boom', burn: 'shadow', dmg: 20, pop: 'boss', hint: '🟣 影子球！' },
      crit:  { name: '高速星星', sheet: 'swift', vfx: 'star_pop', cast: [10, 800], hit: 10, shock: 10, stop: 0.055, shot: ['stars', 7, 10], boom: 'star_boom', burn: false, dmg: 28, pop: 'crit', hint: '⭐ 高速星星！' },
      fin:   { name: '流星雨・高速星星', sheet: 'swift', vfx: 'star_pop', cast: [10, 1100], hit: 10, shock: 10, stop: 0.06, shot: ['stars', 7, 10], boom: 'star_boom', burn: false, dmg: 45, pop: 'crit fin' },
    },
  };
  FIGHTERS.sylveon = {
    name: '仙子伊布', sub: '進化', icon: '🎀',
    moves: {
      light: { name: '優雅緞帶輕拂', sheet: 'swipe', vfx: 'ribbon_pop', cast: [5, 700], hit: 6, dash: [120, 330, 505, 850], len: 1265, reach: 0.42, burn: false, dmg: 20, pop: 'fairy', hint: '🎀 優雅緞帶輕拂' },
      med:   { name: '月亮之力・月華星落', sheet: 'moon', vfx: 'moon_pop', cast: [10, 850], hit: 11, shock: 10, stop: 0.05, shot: ['orb', 7, 10], boom: 'moon_boom', burn: false, dmg: 30, pop: 'fairy', hint: '🌙 月亮之力！' },
      crit:  { name: '妖精落花風暴・華麗緞帶舞', sheet: 'petal', vfx: 'petal_pop', cast: [10, 900], hit: 11, shock: 10, stop: 0.055, shot: ['flow', 8, 10], boom: 'petal_boom', burn: false, dmg: 40, pop: 'fairy', hint: '🌸 妖精落花風暴！' },
      fin:   { name: '極光花海・妖精落花風暴', sheet: 'petal', vfx: 'petal_pop', cast: [10, 1200], hit: 11, shock: 10, stop: 0.06, shot: ['flow', 8, 10], boom: 'petal_boom', burn: false, dmg: 56, pop: 'fairy fin' },
    },
  };
  const BIG = ['pikachu', 'eevee']; // 用大畫布的角色（進化後的圖比較大）
  // 誰能進化、進化成誰
  const MEGA = {
    charizard: { to: 'megax', sheet: 'mega_evolve', tag: 'MEGA X', at: 740, line: '💎 鑰石共鳴！噴火龍 超級進化 → 超級噴火龍 X！！', bar: 'fin-blue', pop: 'blue' },
    pikachu: { to: 'pikay', pre: 'stand', sheet: 'evolve', from: 'pikay', tag: 'MEGA Y', flash: 4, at: 1500, line: '🔥 進化石共鳴！皮卡丘 進化 → 噴火龍 Y 披風型態！！', bar: 'fin', pop: 'fire' },
    eevee: { to: 'sylveon', sheet: 'evolve', from: 'sylveon', tag: '仙子伊布', stamp: 'mega sun fairy', gain: '進化！', popAt: [22, 12], brief: 1, skill: 'fairy_bloom', flash: 4, at: 1500, line: '🎀 進化石共鳴！伊布 進化 → 仙子伊布！！', bar: 'fin-fairy', pop: 'fairy' },
  };

  // 噴火龍的傷害直接用伊布／仙子伊布的現行數值換算，之後改基準就會跟著變
  for (const [me, base, k] of [['charizard', 'eevee', 1], ['megax', 'sylveon', TRAIT.dragonPower]]) for (const t of Object.keys(FIGHTERS[me].moves)) FIGHTERS[me].moves[t].dmg = Math.round(FIGHTERS[base].moves[t].dmg * k);
  const maxHp = (st) => (st.megaDone && !st.megaPending ? P_MAX_MEGA : P_MAX);
  const hasAura = (st) => st.fighter === 'pikay';
  const lastStand = (st) => hasAura(st) && st.pHp === 1;

  const ARENA_LABELS = [
    ['volcano', '🌋 火山'],
    ['stadium', '⚡ 競技場'],
    ['cosmic',  '🔮 遺跡'],
    ['forest',  '🌲 森林'],
    ['canal',   '🌊 水都'],
  ];

  let MANIFEST = null;
  const SHEET_CACHE = {};

  async function ensureManifest() {
    if (MANIFEST) return MANIFEST;
    try {
      const r = await fetch(ASSET_BASE + 'v8_webp/manifest.json');
      if (r.ok) MANIFEST = await r.json();
    } catch {}
    return MANIFEST;
  }

  function loadSheet(charId, moveId) {
    const key = charId + '_' + moveId;
    if (SHEET_CACHE[key]) return SHEET_CACHE[key];
    const meta = MANIFEST && MANIFEST[charId] && MANIFEST[charId][moveId];
    if (!meta) return null;
    // 好幾招共用同一張圖時，只載入一次
    const twin = Object.values(SHEET_CACHE).find((e) => e.meta.file === meta.file);
    if (twin) { const e = { img: twin.img, meta, get ready() { return twin.ready; } }; SHEET_CACHE[key] = e; return e; }
    const img = new Image();
    img.src = ASSET_BASE + meta.file;
    const entry = { img, meta, ready: false };
    // 先解壓縮完才算準備好，出招那一刻才不會頓一下
    img.onload = () => { (img.decode ? img.decode() : Promise.resolve()).catch(() => {}).then(() => { entry.ready = true; }); };
    img.onerror = () => { setTimeout(() => { delete SHEET_CACHE[key]; }, 5000); }; // 斷線時隔 5 秒再試
    SHEET_CACHE[key] = entry;
    return entry;
  }

  function preloadFighter(charId, boss) {
    if (!MANIFEST) return;
    // 分批載入：先抓開打就會用到的，終結技、倒地、進化等前一批好了再抓
    const chars = [charId, 'mewtwo', MEGA[charId].to, boss];
    // 換角色時放掉上一隻的圖，手機記憶體才不會一直累積
    for (const k of Object.keys(SHEET_CACHE)) if (!chars.some((c) => k.startsWith(c + '_'))) delete SHEET_CACHE[k];
    const late = (c, m) => c === MEGA[charId].to || c === boss || m === 'finisher' || m === 'ko' || m === 'mega_evolve';
    const all = chars.flatMap((c) => Object.keys(MANIFEST[c] || {}).map((m) => [c, m]));
    const wait = all.filter(([c, m]) => !late(c, m)).sort((a, b) => (b[1] === 'idle') - (a[1] === 'idle')).map(([c, m]) => {
      const e = loadSheet(c, m);
      return e.ready ? null : new Promise((ok) => { e.img.addEventListener('load', ok, { once: true }); e.img.addEventListener('error', ok, { once: true }); });
    });
    Promise.all(wait).then(() => all.filter(([c, m]) => late(c, m)).forEach(([c, m]) => loadSheet(c, m)));
  }

  // 每個場地的光：[亮邊顏色, 亮邊強度, 光從哪邊來(1 右 / -1 左), 暗面顏色]
  const LIGHT = {
    volcano: ['255,176,92', 0.75, 1, '40,8,24'],
    stadium: ['214,232,255', 0.7, 1, '14,18,48'],
    cosmic: ['206,170,255', 0.75, -1, '22,8,54'],
    forest: ['255,244,190', 0.65, -1, '10,34,30'],
    canal: ['255,250,226', 0.65, 1, '14,40,66'],
  };
  const OFF = {};
  const offs = (w, h) => OFF[w + 'x' + h] ||= [0, 1].map(() => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
  // 依角色輪廓打光：迎光面加亮邊、背光面和下半身加暗，看起來比較有厚度
  function shade(cv, ctx, arenaId) {
    const [rim, power, dir, dark] = LIGHT[arenaId] || LIGHT.stadium;
    const [offA, offB] = offs(cv.width, cv.height);
    const a = offA.getContext('2d'), b = offB.getContext('2d'), W = cv.width, S = cv.height;
    a.globalCompositeOperation = 'copy'; a.drawImage(cv, 0, 0);
    const edge = (dx, dy, color, alpha, op) => {
      b.globalCompositeOperation = 'copy'; b.globalAlpha = 1; b.drawImage(offA, 0, 0);
      b.globalCompositeOperation = 'destination-out'; b.drawImage(offA, dx, dy);
      b.globalCompositeOperation = 'source-in'; b.fillStyle = `rgb(${color})`; b.fillRect(0, 0, W, S);
      ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha; ctx.drawImage(offB, 0, 0);
    };
    ctx.save();
    for (const d of [10, 18]) edge(dir * d, -d * 0.45, dark, 0.1, 'source-atop');
    const g = ctx.createLinearGradient(0, S - 211, 0, S - 19);
    g.addColorStop(0, `rgba(${dark},0)`); g.addColorStop(1, `rgba(${dark},0.24)`);
    ctx.globalCompositeOperation = 'source-atop'; ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(0, 0, W, S);
    edge(-dir * 2, 1.6, rim, power * 0.8, 'source-atop');
    ctx.restore();
  }

  // 待機呼吸：t 一次呼吸幾秒；up 吸氣（第 2 格）、dn 吐氣（第 3 格）做到幾成；deep 每幾次來一次深呼吸
  const BREATH = {
    charizard: { t: 2.6, up: 1, dn: 1 },
    megax: { t: 2.6, up: 1, dn: 1 },
    finalboss: { t: 2.6, up: 1, dn: 1 },
    pikachu: { t: 2.2, up: 1, dn: 0.3, deep: 4 }, // 平常 1→2→4，第 4 次才瞇眼
    pikay: { t: 2, up: 1, dn: 1 },
    mewtwo: { t: 2.6, up: 0.2, dn: 0.8, deep: 4, dt: 3.4 }, // 平常手不舉起來，第 4 次才握拳深呼吸
  };
  const breathAt = {}; // 每個角色呼吸到哪裡（換題重畫畫面時接著呼吸）

  class SpritePlayer {
    constructor(canvasEl, charId) {
      this.cv = canvasEl;
      this.charId = charId;
      this.moveId = 'idle';
      this.frame = 0;
      this.loop = true;
      this.holdLast = false;
      this.onDone = null;
      this.px = canvasEl.width > 384 ? 36 : 0; this.py = canvasEl.width > 384 ? 100 : 0; // 大畫布左邊、上面多留的空間
      this.buffers();
    }
    // 換成寬畫布（光束要能伸到玩家面前）
    widen([w, h, px, py]) { this.cv.width = w; this.cv.height = h; this.px = px; this.py = py; this.cv.classList.add('wide'); this.shownId = null; this.buffers(); }
    buffers() {
      const canvasEl = this.cv;
      [this.prev, this.last, this.tmp] = [0, 1, 2].map(() => { const c = document.createElement('canvas'); c.width = canvasEl.width; c.height = canvasEl.height; return c; });
      this.mix = 0; this.mixT = 0.16;
      this.rest = 'idle'; // 沒出招時的姿勢
    }
    setChar(charId) { this.charId = charId; }
    burn(kind, wait, last) { this.heat = { kind, t: -wait, last }; }
    // 疊一段爆炸圖在自己身上（不影響動作）
    overlay(charId, moveId) { this.over = { e: loadSheet(charId, moveId), f: 0 }; }
    drawOver(ctx, dt) {
      const o = this.over, m = o?.e?.meta; if (!m || !o.e.ready) return;
      o.f += dt * 1000 / m.dur[Math.min(m.frames - 1, Math.floor(o.f))];
      const k = Math.floor(o.f); if (k >= m.frames) { this.over = null; return; }
      const put = () => ctx.drawImage(o.e.img, (k % m.cols) * m.fw, Math.floor(k / m.cols) * m.fh, m.fw, m.fh, m.ox + this.px, m.oy + this.py, m.fw, m.fh);
      if (!m.front) { ctx.globalAlpha = 0.78; put(); ctx.globalAlpha = 1; return; } // 留一點透明，看得到被打的角色
      // front：爆炸畫在角色後面，前面只留淡淡一層，被打的角色一直看得到
      ctx.save(); ctx.globalCompositeOperation = 'destination-over'; put(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = m.front; put(); ctx.restore();
    }
    scorch(ctx, dt) {
      const h = this.heat; if (!h) return;
      h.t += dt; if (h.t < 0) return; if (h.t > h.last) { this.heat = null; return; }
      const p = h.t / h.last, on = Math.min(1, p * 8) * Math.min(1, (1 - p) * 3), S = 384;
      const [glow, hot, char] = { fire: ['255,96,10', '255,214,110', '46,10,4'], blue: ['20,110,255', '170,232,255', '4,12,52'], bolt: ['255,206,40', '255,255,230', '40,34,70'], shadow: ['176,60,255', '240,190,255', '20,6,44'] }[h.kind];
      const flick = h.kind === 'bolt' ? (Math.sin(h.t * 62) > 0 ? 1 : 0.35) : 0.72 + 0.28 * Math.sin(h.t * 31) * Math.sin(h.t * 17 + 1);
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.translate(this.px, this.py);
      ctx.fillStyle = `rgba(${char},${(0.42 * on).toFixed(3)})`; ctx.fillRect(0, 0, S, S);
      // 火光從下往上、一塊一塊晃動
      const g = ctx.createLinearGradient(0, S, 0, S * 0.2);
      g.addColorStop(0, `rgba(${hot},${(0.42 * on * flick).toFixed(3)})`); g.addColorStop(0.35, `rgba(${glow},${(0.2 * on * flick).toFixed(3)})`); g.addColorStop(1, `rgba(${glow},${(0.03 * on).toFixed(3)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
      for (let i = 0; i < 5; i++) {
        const x = S * (0.3 + 0.1 * i + 0.07 * Math.sin(h.t * 9 + i * 2)), y = S * (0.95 - ((h.t * 1.5 + i * 0.23) % 1) * 0.75), q = ctx.createRadialGradient(x, y, 0, x, y, 52);
        q.addColorStop(0, `rgba(${hot},${(0.3 * on).toFixed(3)})`); q.addColorStop(1, `rgba(${glow},0)`); ctx.fillStyle = q; ctx.fillRect(x - 52, y - 52, 104, 104);
      }
      ctx.restore();
    }
    play(moveId, { loop = false, holdLast = false, onDone = null, onFrame = null } = {}) {
      this.onFrame = onFrame; // 播到某一格時通知，手機掉格也不會漏
      this.fired = -1;
      if (this.moveId !== moveId && moveId === 'idle' && this.shownId) delete breathAt[this.charId]; // 出完招從第 1 格開始呼吸
      this.moveId = moveId;
      this.frame = 0;
      this.loop = loop;
      this.holdLast = holdLast;
      this.onDone = onDone;
      const c = this.prev.getContext('2d'); c.globalCompositeOperation = 'copy'; c.drawImage(this.last, 0, 0); this.mix = 1; this.mixT = moveId === 'barrier' || moveId === 'break' ? 0.05 : this.shownId === 'break' ? 0.08 : this.charId === 'pikay' ? (moveId === 'stand' ? 0.08 : moveId === 'hurt' ? 0.01 : 0.03) : this.charId === 'eevee' || this.charId === 'sylveon' ? 0.035 : 0.16; // 披風皮卡丘的收招已經補過中間格
      loadSheet(this.charId, moveId);
    }
    step(dt) {
      const cv = this.cv;
      if (!cv) return;
      const ctx = cv.getContext('2d');
      const entry = loadSheet(this.charId, this.moveId);
      // 新招式還沒載好：保留上一格畫面，不清空，角色才不會消失
      if (!entry || !entry.ready) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.imageSmoothingQuality = 'high';
      const m = entry.meta;
      if (this.hold > 0) { this.hold -= dt; dt = 0; } // 卡幀
      this.frame += m.dur ? dt * 1000 / m.dur[Math.min(m.dur.length - 1, Math.floor(this.frame))] : dt * m.fps;
      let idx = Math.floor(this.frame);
      if (idx >= m.frames) {
        if (this.loop) {
          this.frame = this.frame % m.frames;
          idx = Math.floor(this.frame);
        } else if (this.holdLast) {
          idx = m.frames - 1;
          this.frame = idx;
        } else {
          const cb = this.onDone;
          this.onDone = null;
          this.play(this.rest, { loop: true });
          if (cb) cb();
          return this.step(0);
        }
      }
      this.clock = (this.clock || 0) + dt;
      const draw = (k) => ctx.drawImage(entry.img, (k % m.cols) * m.fw, Math.floor(k / m.cols) * m.fh, m.fw, m.fh, m.ox + this.px, m.oy + this.py, m.fw, m.fh);
      // 分格動作（最終 BOSS）：換到下一格時短短融接，不會一張一張跳
      if (m.dur && idx !== this.shown && (this.frame > 0.001 || m.cyc) && this.moveId === this.shownId) { const c = this.prev.getContext('2d'); c.globalCompositeOperation = 'copy'; c.drawImage(this.last, 0, 0); this.mix = 1; this.mixT = m.keys ? 0.02 : m.mix ? m.mix : Math.min(0.085, Math.max(0.035, m.dur[idx] * 0.00062)); }
      this.shown = idx; this.shownId = this.moveId;
      if (this.onFrame) { const f = this.onFrame; while (this.fired < idx && this.onFrame === f) { const i = ++this.fired, n = m.keys ? m.keys.indexOf(i) : i; if (n >= 0) f(n); } } // 補過中間格的圖：只在原本的關鍵格通知
      if (this.moveId === 'idle' || this.moveId === this.rest) {
        // 呼吸：吸氣 1→2，吐氣 2→3，再從第 4 格回到第 1 格。頭和手到兩端會自然變慢，腳底不動
        const c = this.charId, B = m.breath && BREATH[c], w = breathAt[c] ||= { p: 0, n: 0 };
        const deep = !B || !B.deep || w.n % B.deep === B.deep - 1;
        w.p += dt / (B ? (deep && B.dt) || B.t : 4);
        if (w.p >= 1) { w.p %= 1; w.n++; }
        // swell：1→2→3→4 只有吸氣、吐氣兩段
        const y = m.swell ? (1 - Math.cos(w.p * Math.PI * 2)) / 2 : Math.sin(w.p * Math.PI * 2), N = m.breath;
        let k = m.cyc ? idx : 0; // cyc：1→2→3→4 照順序播
        if (B) {
          const j = Math.round(Math.abs(y) * (deep ? 1 : y > 0 ? B.up : B.dn) * N);
          k = m.swell ? (w.p < 0.5 || !j || j === N ? j : 2 * N - j) : y >= 0 || !j ? j : w.p < 0.75 || j === N ? N + j : 3 * N - j;
        }
        const foot = m.oy + m.fh - 3 + this.py, mid = 192 + this.px, q = B ? 0.4 : 1;
        ctx.save(); ctx.translate(mid, foot - (m.float || 0) * (1 + y) / 2); ctx.scale(1 - y * 0.004 * q, 1 + y * 0.011 * q); ctx.translate(-mid, -foot);
        draw(k); ctx.restore();
      } else draw(idx);
      // 光罩算在這一格裡一起融接，換動作時盾才不會閃斷
      if (this.shield && !['guard', 'crack', 'barrier', 'break', 'ko'].includes(this.moveId)) {
        const e = loadSheet('mewtwo', 'shield'), o = e?.meta;
        if (e?.ready) ctx.drawImage(e.img, this.shield === 'cracked' ? o.fw : 0, 0, o.fw, o.fh, o.ox + this.px, o.oy + this.py, o.fw, o.fh);
      }
      // 換動作的瞬間，把上一個姿勢融接過來，不會硬切
      if (this.mix > 0) {
        const p = this.mix = Math.max(0, this.mix - dt / this.mixT), t = this.tmp.getContext('2d');
        t.globalCompositeOperation = 'copy'; t.globalAlpha = 1 - p; t.drawImage(cv, 0, 0);
        t.globalCompositeOperation = 'lighter'; t.globalAlpha = p; t.drawImage(this.prev, 0, 0);
        ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(this.tmp, 0, 0);
      }
      // 記住沒打光的樣子，給下一次融接用
      const k = this.last.getContext('2d'); k.globalCompositeOperation = 'copy'; k.drawImage(cv, 0, 0);
      shade(cv, ctx, window.battleQuiz?.resolveArenaId());
      this.scorch(ctx, dt);
      this.drawOver(ctx, dt);
    }
  }

  // Lightweight Web Audio SFX
  let audioCtx = null;
  function getAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
      return audioCtx;
    } catch { return null; }
  }
  function tone(type, f1, f2, dur, vol, delay = 0) {
    const c = getAudio(); if (!c) return;
    const now = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, now); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + dur);
    g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    o.connect(g).connect(c.destination); o.start(now); o.stop(now + dur);
  }
  function noise(dur, vol, f1, f2) { // 揮爪的風聲、爆裂聲
    const c = getAudio(); if (!c) return;
    const n = Math.floor(c.sampleRate * dur), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0), s = c.createBufferSource(), q = c.createBiquadFilter(), g = c.createGain();
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    s.buffer = b; q.type = 'bandpass'; q.Q.value = 0.9; q.frequency.setValueAtTime(f1, c.currentTime); q.frequency.exponentialRampToValueAtTime(f2, c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur); s.connect(q).connect(g).connect(c.destination); s.start();
  }
  const SFX = {
    swing() { noise(0.22, 0.2, 500, 2600); },
    rip() { noise(0.34, 0.34, 3200, 240); tone('sawtooth', 300, 60, 0.3, 0.13); tone('sine', 120, 34, 0.45, 0.2); },
    hit(isBlue, isBoss) {
      if (isBoss) { tone('sine', 540, 140, 0.42, 0.14); return; }
      tone('sawtooth', isBlue ? 520 : 420, isBlue ? 160 : 120, 0.34, 0.11, 0.05);
      tone('sine', 160, 42, 0.38, 0.16, 0.15);
    },
    thud() { tone('sine', 120, 45, 0.18, 0.14); noise(0.12, 0.08, 700, 160); },
    shatter() { noise(0.22, 0.14, 5200, 1800); [1900, 2500, 3100].forEach((f, i) => tone('triangle', f, f * 0.6, 0.16, 0.05, i * 0.04)); },
    charge() { tone('sine', 180, 620, 0.9, 0.09); tone('triangle', 260, 880, 0.9, 0.05, 0.1); },
    mega() { [330, 440, 554, 659, 880].forEach((f, i) => tone('triangle', f, f * 1.04, 0.24, 0.1, i * 0.1)); },
  };

  class BattleQuizController {
    constructor() {
      this.prefs = { enabled: true, fighter: 'charizard', scene: 'auto' };
      this.state = null;
      this.pSprite = null;
      this.mSprite = null;
      this.vfx = null;
      this.stageBg = null;
      this.rafId = 0;
      this.lastTs = 0;
      this.timerRaf = 0;
      this.timers = [];
      this.qStartMs = 0;
      this.qLimitSec = 10;
      this.ratio = 1;
      this.onTimeoutCb = null;
      ensureManifest();
    }

    // 各網站可以用 battleQuiz.limits 設定每種題型的秒數
    timeLimitFor(kind) { return Math.round((this.limits?.[kind] || (kind === 'mean' ? 10 : 30)) * (this.state?.dream || 1) * 10) / 10; } // 噩夢會讓時間變短

    renderSetupMarkup() {
      return `
      <fieldset style="margin-top:4px">
        <legend>寶可夢動漫對戰模式</legend>
        <div class="row" role="radiogroup">
          <button type="button" class="btn" role="radio" aria-checked="${this.prefs.enabled}" data-bm-on="1">⚔️ 開啟對戰（含倒數與特效）</button>
          <button type="button" class="btn" role="radio" aria-checked="${!this.prefs.enabled}" data-bm-on="0">📖 一般純文字測驗</button>
        </div>
        ${this.prefs.enabled ? `
        <div class="bm-fighter-grid" role="radiogroup" aria-label="選擇出戰角色">
          <button type="button" class="bm-f-card" role="radio" aria-checked="${this.prefs.fighter === 'pikachu'}" data-bm-f="pikachu">
            <div class="bm-icon">⚡</div>
            <div><div class="bm-f-title">皮卡丘 <span class="bm-f-tag">3 連擊進化 Y</span></div>
            <div class="bm-f-desc">電光一閃・電球・十萬伏特｜3 連擊變身噴火龍 Y 披風！</div>
            <div class="bm-f-desc bm-f-trait">特性（進化後）：主角光環，每隻 BOSS 可撐住 1 次致命傷，剩 1 HP 時攻擊 +50%</div></div>
          </button>
          <button type="button" class="bm-f-card" role="radio" aria-checked="${this.prefs.fighter === 'charizard'}" data-bm-f="charizard">
            <div class="bm-icon">🔥</div>
            <div><div class="bm-f-title">噴火龍 <span class="bm-f-tag">3 連擊超級進化 X</span></div>
            <div class="bm-f-desc">龍爪・噴射火焰・烈焰旋渦｜3 連擊變身蒼藍超級噴火龍 X！</div>
            <div class="bm-f-desc bm-f-trait">特性（進化後）：傷害比其他角色高 35%</div></div>
          </button>
          <button type="button" class="bm-f-card" role="radio" aria-checked="${this.prefs.fighter === 'eevee'}" data-bm-f="eevee">
            <div class="bm-icon">🦊</div>
            <div><div class="bm-f-title">伊布 <span class="bm-f-tag">3 連擊進化仙子伊布</span></div>
            <div class="bm-f-desc">撞擊・影子球・高速星星｜3 連擊進化成仙子伊布！</div>
            <div class="bm-f-desc bm-f-trait">特性（進化後）：落花回血，每次答對都會回血</div></div>
          </button>
        </div>
        <div class="bm-dl"><button type="button" class="btn" data-bm-dl>檢查對戰素材…</button><span data-bm-dlt role="status"></span></div>
` : ''}
      </fieldset>`;
    }

    // 先把對戰素材存進手機，之後用行動數據玩就不用再下載
    async _offline(btn, txt) {
      if (!btn) return;
      const box = btn.parentNode, sw = navigator.serviceWorker;
      if (!sw || !window.caches) { box.hidden = true; return; }
      if (this.dl) { this.dl.show = (t, off) => { txt.textContent = t; btn.disabled = off; btn.textContent = '下載中'; }; this.dl.show(this.dl.t, true); return; }
      btn.disabled = true;
      try {
        const H = JSON.parse((await (await fetch('sw.js', { cache: 'no-store' })).text()).match(/const H=(\{.*?\})/)[1]);
        const base = new URL('./', location.href).href, all = Object.keys(H).filter((f) => /^(battle_assets\/(?!v6_sheets)|d\/|index\.|phrases)/.test(f));
        const missing = async () => { const c = await caches.open(window.BATTLE_CACHE || 'gsat-vocab'), has = new Set((await c.keys()).map((r) => r.url)); return all.filter((f) => !has.has(base + f + '?h=' + H[f])); };
        const done = () => { btn.hidden = true; txt.textContent = '✓ 對戰素材已存在這台裝置，用行動數據玩不用再下載'; };
        let need = await missing();
        if (!need.length) return done();
        btn.disabled = false; btn.textContent = '先下載對戰素材';
        txt.textContent = need.length > all.length * 0.6 ? '約 37 MB，建議用 Wi-Fi' : `還有 ${need.length} 個檔案沒下載`;
        btn.onclick = async () => {
          const D = this.dl = { t: '', show: (t, off) => { txt.textContent = t; btn.disabled = off; } };
          const say = (t, off = true) => { D.t = t; D.show(t, off); };
          btn.textContent = '下載中'; say('準備中…');
          navigator.storage?.persist?.().catch(() => {});
          await sw.ready;
          const c = await caches.open(window.BATTLE_CACHE || 'gsat-vocab'), n = need.length; let ok = 0, bad = 0;
          const work = async () => {
            for (let f; (f = need.pop());) {
              try { const u = base + f + '?h=' + H[f], r = await fetch(u); if (r.status !== 200) throw 0; await c.put(u, r); ok++; } catch (e) { bad++; }
              say(`${Math.round((ok + bad) / n * 100)}%`);
            }
          };
          await Promise.all([work(), work(), work(), work()]);
          this.dl = null;
          const b = document.querySelector('[data-bm-dl]'), t = document.querySelector('[data-bm-dlt]');
          if (b) await this._offline(b, t);
          if (bad && t) t.textContent = `有 ${bad} 個檔案沒下載成功，再按一次會接著下載`;
        };
      } catch (e) { box.hidden = true; }
    }

    bindSetup(container, rerenderFn) {
      this._offline(container.querySelector('[data-bm-dl]'), container.querySelector('[data-bm-dlt]'));
      container.querySelectorAll('[data-bm-on]').forEach((b) => {
        b.onclick = () => { this.prefs.enabled = b.dataset.bmOn === '1'; rerenderFn(); };
      });
      container.querySelectorAll('[data-bm-f]').forEach((b) => {
        b.onclick = () => { this.prefs.fighter = b.dataset.bmF; rerenderFn(); };
      });
    }

    startSession(kind) {
      this.destroy(); this.asking = null;
      if (!this.prefs.enabled) { this.state = null; return; }
      // 每一場隨機換場地，不會連續兩場一樣
      const others = ARENA_LABELS.map(([id]) => id).filter((id) => id !== this.scene);
      this.scene = others[Math.floor(Math.random() * others.length)];
      this.height = 0;
      this.state = {
        fighter: this.prefs.fighter,
        pHp: P_MAX, mHp: M_MAX, mMax: M_MAX, combo: 0,
        stage: 1, veil: false, rage: false, lastBoss: '', boss: pickBoss(), dream: 0, fury: false,
        megaDone: false, megaPending: false,
        guard: TRAIT.guards,
        barrier: null, barrierHits: 0, barrierUsed: false, // 念力屏障：null／intact／cracked
        kind, lastMove: '',
      };
      ensureManifest().then(() => this.state && preloadFighter(this.prefs.fighter, this.final.char));
    }

    resolveArenaId() { return this.scene || 'stadium'; }

    mountInto(hostEl, kind) {
      if (!this.prefs.enabled || !this.state || !hostEl) return;
      this.state.kind = kind;
      const f = FIGHTERS[this.state.fighter];
      const pPct = Math.max(0, this.state.pHp / maxHp(this.state) * 100);
      const mPct = Math.max(0, this.state.mHp / this.state.mMax * 100);
      const limit = this.timeLimitFor(kind);

      let shell = hostEl.querySelector('#bmWrap');
      if (shell && !this.pSprite) { shell.remove(); shell = null; } // 切到別的分頁再回來：重新搭一次
      if (!shell) {
        hostEl.insertAdjacentHTML('afterbegin', `
        <div class="bm-wrap" id="bmWrap">
          <div class="bm-arena" id="bmArena">
            <div class="bm-hud">
              <div id="bmPCard"><span><b id="bmPName">${f.name}</b> <i id="bmPHpN">${this.state.pHp}</i></span><div class="bm-hp-track"><div class="bm-hp-ghost" id="bmPHpG" style="width:${pPct}%"></div><div class="bm-hp-fill" id="bmPHpF" style="width:${pPct}%"></div></div><span class="bm-gem" id="bmMegaGauge" role="img"><i></i><i></i><i></i><i></i></span></div>
              <div><span><i id="bmMHpN">${this.state.mHp}</i> <b id="bmMName">${this.bossName}</b></span><div class="bm-hp-track"><div class="bm-hp-ghost" id="bmMHpG" style="width:${mPct}%"></div><div class="bm-hp-fill" id="bmMHpF" style="width:${mPct}%"></div></div></div>
            </div>
            <div class="bm-dark" id="bmDark"></div>
            <div class="bm-trait" id="bmTrait" hidden></div>
            <div class="bm-ward" id="bmWard" hidden></div>
            <div class="bm-btag" id="bmBTag" hidden></div>
            <div class="bm-dream" id="bmDream" hidden></div>
            <div id="bmComboSlot"></div>
            <div class="bm-fighter left" id="bmLeftF"><div class="bm-shadow"></div><canvas id="bmPCanvas"${BIG.includes(this.prefs.fighter) ? ' class="big" width="532" height="496"' : ' width="384" height="384"'}></canvas></div>
            <div class="bm-fighter right" id="bmRightF"><div class="bm-shadow"></div><canvas id="bmMCanvas" width="384" height="384"></canvas></div>
          </div>
          <div class="bm-line">
            <div class="bm-timer"><div class="bm-timer-fill" id="bmTFill"></div><i style="left:33.33%"></i><i style="left:66.66%"></i><p><span id="bmTHint">${f.moves.crit.hint}</span><b id="bmTNum">${Math.ceil(limit)} 秒</b></p></div>
            <div id="bmResult" hidden></div>
          </div>
        </div>`);

        const arena = document.getElementById('bmArena');
        this.pSprite = new SpritePlayer(document.getElementById('bmPCanvas'), this.state.fighter);
        this.mSprite = new SpritePlayer(document.getElementById('bmMCanvas'), this.state.stage === 2 ? this.final.char : 'mewtwo');
        if (this.state.stage === 2 && this.final.wide) this.mSprite.widen(this.final.canvas);
        if (this.state.rage) this.mSprite.rest = 'rage';
        this._syncShield();
        this.pSprite.play(this.state.pHp <= 0 ? 'ko' : 'idle', { loop: this.state.pHp > 0, holdLast: this.state.pHp <= 0 });
        this.mSprite.play(this.state.mHp <= 0 ? 'ko' : this.state.barrier ? this.mSprite.rest : 'idle', { loop: this.state.mHp > 0, holdLast: this.state.mHp <= 0 });

        this.vfx?.destroy();
        this.vfx = window.BattleVFXEngine ? new window.BattleVFXEngine(arena) : null;
        this.initStageBgIfReady();

        this._startLoop();
        if (this.asking) this.startQuestionTimer(...this.asking);
      }
      this.applyArena();
      this._updateUI();
    }

    // 答題前呼叫：把螢幕剩下的高度給對戰畫面。同一場只縮不放，畫面才不會忽大忽小
    fit(bodyEl, typed) {
      const arena = document.getElementById('bmArena');
      if (!arena || !bodyEl) return;
      bodyEl.classList.remove('tight');
      const max = innerWidth > 700 ? 340 : 250, room = () => innerHeight - (bodyEl.getBoundingClientRect().bottom + scrollY - arena.offsetHeight) - 8;
      let h = typed ? 132 : room();
      if (!typed && h < 150) { bodyEl.classList.add('tight'); h = room(); }
      h = Math.round(Math.max(typed ? 132 : 128, Math.min(max, h, this.height || max)));
      if (Math.abs(h - (this.height || 0)) < 2) return;
      this.height = h; arena.style.height = h + 'px';
    }
    // 倒數那一列在答題後變成結果和「下一題」
    showResult(html) {
      const r = document.getElementById('bmResult'), t = document.querySelector('.bm-timer');
      if (!r || !t) return; r.hidden = !html; t.hidden = !!html; r.innerHTML = html || '';
    }

    initStageBgIfReady() {
      const arena = document.getElementById('bmArena');
      if (!arena || !window.BattleStageBG) return;
      if (this.stageBg) return;
      this.stageBg = new window.BattleStageBG(arena, { assets: ASSET_BASE + 'stage_bg/assets/' });
      this.applyArena();
    }

    // 腳底跟著背景的地面走：畫面變扁時背景會多裁掉上下，平台位置會移動
    _ground() {
      const arena = document.getElementById('bmArena'), lf = document.getElementById('bmLeftF'), rf = document.getElementById('bmRightF');
      if (!arena || !lf || !rf) return;
      const w = arena.clientWidth, h = arena.clientHeight, canal = this.stageBg?.arena === 'canal';
      if (!w || !h) return;
      const fit = Math.min(1, (h / w) * (16 / 9)), up = canal ? Math.max(3, h * (0.5 - 0.28 / fit)) : 0;
      lf.style.bottom = canal ? `${up.toFixed(1)}px` : h < 170 ? '4px' : '10px'; rf.style.bottom = canal ? `${up.toFixed(1)}px` : h < 170 ? '5px' : '14px';
      // 手機畫面扁、角色變小時，往中間靠一點才會站在平台上
      const side = h < 170 && w < 700 ? Math.max(0, w * 0.21 - lf.offsetWidth / 2) : 0;
      lf.style.left = side > 16 ? `${side.toFixed(1)}px` : ''; rf.style.right = side > 16 ? `${side.toFixed(1)}px` : '';
    }

    applyArena() {
      const id = this.resolveArenaId();
      if (this.stageBg) this.stageBg.setArena(id);
      const arena = document.getElementById('bmArena');
      this._footObs?.disconnect(); this._ground();
      if (arena && window.ResizeObserver) { this._footObs = new ResizeObserver(() => this._ground()); this._footObs.observe(arena); }
    }

    _startLoop() {
      cancelAnimationFrame(this.rafId);
      this.lastTs = performance.now();
      let slow = 1 / 60, seen = 0, raf = this.lastTs, busyAt = 0;
      const loop = (now) => {
        if (!document.getElementById('bmArena')) return;
        this.rafId = requestAnimationFrame(loop);
        const gap = Math.min(0.05, Math.max(0.001, (now - raf) / 1000)); raf = now;
        // 省電：出招時每秒畫 60 次，站著等答題時 30 次就夠順，手機比較不燙
        const act = (s) => s && (s.hold > 0 || s.over || s.heat || (s.moveId !== 'idle' && s.moveId !== s.rest && !(s.holdLast && s.moveId === s.shownId && s.frame >= (loadSheet(s.charId, s.moveId)?.meta.frames || 1) - 1)));
        if (act(this.pSprite) || act(this.mSprite) || this.vfx?.active) busyAt = now;
        const fps = now - busyAt < 250 ? 60 : 30;
        if (this.stageBg) this.stageBg.fps = fps;
        if (now - this.lastTs < 1000 / fps - 5) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
        // 手機跑不動時，自動降低背景解析度，讓動作保持順
        slow = slow * 0.97 + gap * 0.03;
        if (++seen > 150 && slow > 1 / 40 && this.stageBg && (this.stageBg.maxScale || 2.25) > 1.5) { this.stageBg.maxScale = (this.stageBg.maxScale || 2.25) > 2 ? 2 : 1.5; this.stageBg.resize?.(); seen = 0; slow = 1 / 60; }
        this.lastTs = now;
        this.pSprite?.step(dt);
        this.mSprite?.step(dt);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    startQuestionTimer(kind, onTimeout) {
      this.asking = [kind, onTimeout]; // 這一題還沒答，切走再回來要接著倒數
      this.stopTimer();
      if (!this.prefs.enabled || !this.state) return;
      if (this.between && this._evolveBusy()) { // 很快就按下一題：先把進化看完，倒數先不走
        this.state.waitFinal = true; this.ratio = 1; this._updateTimerUI(this.timeLimitFor(kind), 1);
        this._later(() => this.startQuestionTimer(kind, onTimeout), 200); return;
      }
      if (this.between) {
        this._clearTimers(); this._enterFinal(); this.ratio = 1; this._updateTimerUI(this.timeLimitFor(kind), 1);
        this._later(() => this.startQuestionTimer(kind, onTimeout), 1500); return;
      }
      this.qLimitSec = this.timeLimitFor(kind);
      this.qStartMs = performance.now();
      this.ratio = 1;
      this.onTimeoutCb = onTimeout;
      let shown = 0;
      const tick = () => {
        if (!this.state || !document.getElementById('bmTFill')) return;
        const elapsed = (performance.now() - this.qStartMs) / 1000;
        const left = Math.max(0, this.qLimitSec - elapsed);
        this.ratio = left / this.qLimitSec;
        if (left <= 0 || elapsed - shown > 0.045) { shown = elapsed; this._updateTimerUI(left, this.ratio); }
        if (left <= 0) {
          this.stopTimer();
          const cb = this.onTimeoutCb; this.onTimeoutCb = null;
          if (cb) cb();
          return;
        }
        this.timerRaf = requestAnimationFrame(tick);
      };
      this.timerRaf = requestAnimationFrame(tick);
    }

    stopTimer() { cancelAnimationFrame(this.timerRaf); this.timerRaf = 0; }

    _updateTimerUI(leftSec, r) {
      const f = FIGHTERS[this.state.fighter];
      const fill = document.getElementById('bmTFill'), num = document.getElementById('bmTNum'), hint = document.getElementById('bmTHint');
      if (fill) { fill.style.transform = `scaleX(${r.toFixed(4)})`; fill.className = 'bm-timer-fill' + (r <= 0.33 ? ' danger' : r <= 0.66 ? ' mid' : ''); }
      const sec = Math.ceil(leftSec) + ' 秒';
      if (num && num.textContent !== sec) num.textContent = sec;
      if (hint) hint.textContent = r > 0.66 ? f.moves.crit.hint : r > 0.33 ? f.moves.med.hint : this.state.stage === 2 && this.state.veil ? '⚠️ 太慢，打不破偽裝' : f.moves.light.hint;
    }

    _later(fn, ms) { const id = setTimeout(fn, ms); this.timers.push(id); return id; }
    _clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }

    // 玩家按得很快時，先把上一題收乾淨：沒打中的不再打、進化直接完成、字樣和放大效果拿掉
    _flush() {
      if (this.state?.healing) { this.state.healing = 0; this._updateUI(); }
      this._clearTimers();
      this.pending = null;
      this.flying?.cancel(); this.flying = null;
      if (this.pSprite) { this.pSprite.onFrame = null; this.pSprite.hold = 0; }
      const arena = document.getElementById('bmArena');
      arena?.querySelectorAll('.bm-ko').forEach((e) => e.remove());
      arena?.classList.remove('finisher-p', 'finisher-m', 'mega-cin');
      this.evolving?.();
      // 該進化但動畫還沒開始就換題：直接換成進化型態，不讓這次進化消失
      this._syncShield(true);
      const st = this.state, G = st?.megaDue && !st.megaDone && MEGA[st.fighter];
      if (G) {
        Object.assign(st, { megaDone: true, megaPending: false, fighter: G.to });
        st.pHp = Math.min(maxHp(st), st.pHp + 20);
        this.pSprite?.setChar(G.to); this.pSprite?.play('idle', { loop: true });
        this._banner(G.line, G.bar); this._updateUI();
      }
      if (st) st.megaDue = 0;
      this._dreamUI();
    }
    // 讓超夢的站姿和光罩跟目前的屏障狀態一致
    _syncShield(now) {
      const st = this.state, m = this.mSprite;
      if (!st || !m || st.stage !== 1 || m.charId !== 'mewtwo') return;
      m.shield = st.barrier; m.rest = GUARD_POSE[st.barrier] || 'idle';
      if (now && st.mHp > 0 && m.moveId !== m.rest && ['idle', 'guard', 'crack', 'barrier'].includes(m.moveId)) m.play(m.rest, { loop: true });
    }
    _openBarrier() {
      const st = this.state, m = this.mSprite;
      if (!st || !m || st.stage !== 1 || !st.barrier || m.rest !== 'idle') return; // 已經開好了
      if (this._evolveBusy()) { this._later(() => this._openBarrier(), 200); return; } // 我方正在進化，等播完再開盾
      m.rest = GUARD_POSE[st.barrier];
      this._banner('超夢展開了念力屏障！快速答題可直接貫穿破盾！', 'guard');
      m.play('barrier', { loop: false, onFrame: (i) => { if (i === 3) SFX.charge(); if (i === 6) { m.shield = st.barrier; this._updateUI(); } } });
      this._later(() => { m.shield = st.barrier; this._updateUI(); }, 1000);
    }
    // 破盾動畫：第 2 格爆裂，配碎盾聲、小震動和卡幀
    _crash(at) {
      this.mSprite?.play('break', { loop: false, onFrame: (i) => {
        if (this.mSprite) this.mSprite.heat = null; // 火焰的焦黑染色不要染到水晶碎片
        if (i === 1) { if (this.mSprite) this.mSprite.mix = 0; SFX.shatter(); this._thud(); for (const m of [this.pSprite, this.mSprite]) if (m) m.hold = 0.045; }
        at(i);
      } });
    }
    // 破盾圖還沒載到時：短暫閃光加六角碎片
    _shatter(big) {
      const rf = document.getElementById('bmRightF'); if (!rf) return;
      const box = document.createElement('div'); box.className = 'bm-shards' + (big ? ' big' : '');
      box.innerHTML = '<b></b>' + Array.from({ length: big ? 18 : 11 }, (_, i, n = big ? 18 : 11) => {
        const a = i / n * Math.PI * 2 + (i % 3) * 0.2, r = (big ? 78 : 56) + (i * 7 % 5) * 5, c = 9 + (i * 5 % 4) * 3;
        return `<i style="left:${50 + Math.cos(a) * 34}%;top:${50 + Math.sin(a) * 34}%;width:${c}%;--x:${(Math.cos(a) * r).toFixed(0)}px;--y:${(Math.sin(a) * r).toFixed(0)}px;--r:${(i % 2 ? 1 : -1) * (90 + i * 13)}deg"></i>`;
      }).join('');
      rf.appendChild(box); setTimeout(() => box.remove(), 900);
      SFX.shatter();
    }
    // 正要進化或進化中；超過 7 秒就不等了，避免卡住
    _evolveBusy() {
      const st = this.state, t = performance.now();
      return !!(st && ((st.megaDue && t - st.megaDue < 7000) || (st.megaPending && t - (st.evoAt || 0) < 7000)));
    }

    _pop(xPct, yPct, numText, label, cls) {
      const arena = document.getElementById('bmArena'); if (!arena) return;
      const el = document.createElement('div');
      el.className = 'bm-pop ' + cls;
      el.style.left = xPct + '%'; el.style.top = yPct + '%';
      el.innerHTML = `<span class="n">${numText}</span><span class="l">${label}</span>`;
      arena.appendChild(el);
      this._later(() => el.remove(), 1200);
    }
    _banner(text, extra = '') {
      const arena = document.getElementById('bmArena'); if (!arena) return;
      arena.querySelectorAll('.bm-banner').forEach((x) => x.remove());
      const b = document.createElement('div');
      b.className = 'bm-banner' + (extra ? ' ' + extra : '');
      b.textContent = text;
      arena.appendChild(b);
      this._later(() => b.remove(), 1500);
    }
    _koStamp(text, cls = '') {
      const arena = document.getElementById('bmArena'); if (!arena) return;
      const s = document.createElement('div');
      s.className = 'bm-ko' + (cls ? ' ' + cls : '');
      s.textContent = text;
      arena.appendChild(s);
      setTimeout(() => s.remove(), 1400);
    }

    _updateUI() {
      if (!this.state) return;
      const st = this.state, f = FIGHTERS[st.fighter];
      const pPct = Math.max(0, (st.pHp - (st.healing || 0)) / maxHp(st) * 100), mPct = Math.max(0, st.mHp / st.mMax * 100);
      const pf = document.getElementById('bmPHpF'), pg = document.getElementById('bmPHpG'), pn = document.getElementById('bmPHpN');
      const mf = document.getElementById('bmMHpF'), mg = document.getElementById('bmMHpG'), mn = document.getElementById('bmMHpN');
      if (pf) { pf.style.width = pPct + '%'; pf.className = 'bm-hp-fill' + (pPct <= 25 ? ' low' : pPct <= 55 ? ' warn' : ''); }
      if (pg) pg.style.width = pPct + '%';
      if (pn) pn.textContent = Math.max(0, st.pHp - (st.healing || 0));
      if (mf) { mf.style.width = mPct + '%'; mf.className = 'bm-hp-fill' + (mPct <= 25 ? ' low' : mPct <= 55 ? ' warn' : ''); }
      if (mg) mg.style.width = mPct + '%';
      if (mn) mn.textContent = Math.max(0, st.mHp);
      const pName = document.getElementById('bmPName');
      if (pName) pName.textContent = f.name;
      const mName = document.getElementById('bmMName'); if (mName) mName.textContent = this.bossName;
      const cs = document.getElementById('bmComboSlot');
      if (cs) cs.innerHTML = st.combo >= 2 ? `<div class="bm-combo${st.fighter === 'megax' ? ' megax' : ''}">${st.combo} 連擊${MEGA[this.prefs.fighter].brief && st.megaDone && !st.megaPending ? '' : ' COMBO'}${st.megaDone && !st.megaPending ? '・' + MEGA[this.prefs.fighter].tag : ''}！</div>` : '';
      this._gem();
      const wd = document.getElementById('bmWard'), shown = this.mSprite?.shield;
      if (wd) { wd.hidden = !shown; if (shown) { wd.className = 'bm-ward ' + shown; wd.innerHTML = `<b></b>${shown === 'intact' ? '屏障 2/2' : '裂紋 1/2'}`; } }
      const bt = document.getElementById('bmBTag'), tag = st.stage === 2 && st.mHp > 0 && this.final.tag;
      if (bt) { bt.hidden = !tag; if (tag) { bt.textContent = tag[st.rage ? 1 : 0]; bt.classList.toggle('on', st.rage); } }
      document.getElementById('bmRightF')?.classList.toggle('night', !!tag && this.mSprite?.rest === 'rage');
      document.getElementById('bmRightF')?.classList.toggle('gone', !!tag === false && st.stage === 2 && !!this.final.tag);
      this._dreamUI();
      const tr = document.getElementById('bmTrait');
      if (tr) {
        tr.hidden = !hasAura(st);
        if (!tr.hidden) {
          tr.className = 'bm-trait' + (st.guard > 0 ? ' on' : '');
          tr.setAttribute('aria-label', st.guard > 0 ? '主角光環：還能撐住 1 次' : '主角光環：已用完');
          tr.innerHTML = `<b>⚡</b>${lastStand(st) ? '<em>攻擊 +50%</em>' : ''}`;
        }
      }
    }

    // 噩夢狀態：畫面邊緣和倒數條變紫，標出時間少幾成
    _dreamUI() {
      const d = this.state?.pHp > 0 && this.state.dream, el = document.getElementById('bmDream');
      if (el) { el.hidden = !d; if (d) el.innerHTML = `<b>噩夢 -${Math.round((1 - d) * 100)}% 時間</b>`; }
      document.querySelector('.bm-timer')?.classList.toggle('dream', !!d);
    }
    // 玩家倒下。進化後用進化型態自己的倒地圖
    _faint() {
      // 披風皮卡丘：第 4 格肚皮著地，配落地聲和小震動
      const thud = this.state?.fighter === 'pikay' ? (i) => { if (i === 3) { SFX.thud(); this._thud(); } } : null;
      this.pSprite?.play('ko', { holdLast: true, onFrame: thud });
      // 超夢的念力會先把人舉起再摔下，從往前撲那格接，才不會像落地兩次
      if (thud && this.state.stage !== 2 && this.pSprite) { this.pSprite.frame = 2; this.pSprite.fired = 1; }
    }
    // 左上角的進化石：連對 0～3 題亮幾段；進化後一直滿著
    _gem() {
      const el = document.getElementById('bmMegaGauge'), st = this.state;
      if (!el || !st) return;
      const n = st.megaDone ? 3 : Math.min(MEGA_COMBO, st.combo), old = el.dataset.n;
      el.classList.toggle('mega', st.megaDone && !st.megaPending);
      if (old === String(n)) return;
      el.dataset.n = n;
      el.setAttribute('aria-label', st.megaDone ? '已進化' : `連對 ${n} 題，連對 ${MEGA_COMBO} 題進化`);
      if (old === undefined) return;
      const fx = n < old ? 'dim' : n === 3 ? 'full' : 'bump';
      el.classList.remove('dim', 'full', 'bump'); void el.offsetWidth; el.classList.add(fx);
    }
    _triggerMega() {
      const st = this.state;
      const G = MEGA[st?.fighter];
      if (!G || st.megaDone) return;
      st.megaDone = true; st.megaPending = true; st.megaDue = 0; st.evoAt = performance.now();
      document.querySelectorAll('#bmArena .bm-ko').forEach((e) => e.remove());
      const arena = document.getElementById('bmArena'), lf = document.getElementById('bmLeftF');
      if (G.flash) SFX.charge(); else SFX.mega();
      this._banner(G.line, G.bar);
      arena?.classList.add('mega-cin');
      this.stageBg?.setCameraFocus(-0.65, 0.08);
      if (!G.flash) this.vfx?.triggerSkill('transform_burst', lf, null, 1700);
      this.pSprite?.setChar(G.from || st.fighter);
      const done = () => {
        if (!st.megaPending) return;
        this.evolving = null; st.megaPending = false;
        st.fighter = G.to;
        st.pHp = Math.min(maxHp(st), st.pHp + 20);
        this.pSprite?.setChar(G.to);
        this.pSprite?.play('idle', { loop: true });
        arena?.classList.remove('mega-cin');
        this.stageBg?.setCameraFocus(0, 0);
        this._updateUI();
      };
      this.evolving = done;
      this._later(done, G.pre ? 5000 : 6500); // 圖載不到也能完成進化
      let shone = false;
      const shine = () => {
        if (shone) return; shone = true;
        if (G.flash) { SFX.mega(); this.vfx?.triggerSkill(G.skill || 'solar_flare', lf, null, 900); }
        this.stageBg?.burst();
        this._koStamp(G.stamp ? G.tag + '！' : G.tag + '!', G.stamp || (G.flash ? 'mega sun' : 'mega'));
        this._pop(...(G.popAt || [32, 15]), '+20 HP', G.gain || '超級進化！', G.pop);
      };
      // 皮卡丘：進化光芒爆發的那一格才放音效和閃光
      const evolve = () => this.pSprite?.play(G.sheet, { loop: false, onDone: done, onFrame: G.flash ? (i) => { if (i === G.flash) shine(); } : null });
      if (G.pre) this.pSprite?.play(G.pre, { loop: false, onDone: evolve }); else evolve();
      this._later(shine, G.at);
    }

    onAnswer(ok, isTimeout = false) {
      this.stopTimer(); this.asking = null;
      if (!this.prefs.enabled || !this.state) return null;
      this._flush();
      this.dash?.cancel(); this.dash = null; document.getElementById('bmDark')?.classList.remove('on');
      if (this.between) this._enterFinal();
      const st = this.state;
      if (st.rage && this.mSprite) this.mSprite.rest = 'rage';
      const arena = document.getElementById('bmArena'), lf = document.getElementById('bmLeftF'), rf = document.getElementById('bmRightF');
      if (!arena || !lf || !rf) return null;

      if (ok) {
        const woke = !!st.dream; st.dream = 0; this._dreamUI();
        st.combo++; this._gem();
        if (woke) this._later(() => this._pop(30, 34, '突破噩夢！', '作答時間恢復正常！', 'heal'), 350);
        const tier = this.ratio > 0.66 ? 'crit' : this.ratio > 0.33 ? 'med' : 'light';
        const f = FIGHTERS[st.fighter];
        const baseMv = f.moves[tier];
        // 最終 BOSS 的偽裝會擋下第一擊；答得太慢（最弱那級）打不破，也不扣血
        const veiled = st.stage === 2 && st.veil, blocked = veiled && tier === 'light', veil = veiled && !blocked;
        // 主角光環：剩 1 HP 時，每一擊都 +50%
        const boost = lastStand(st) ? TRAIT.lastStand : 1;
        // 念力屏障：快速直接貫穿並反噬，中慢速減半、打兩下才破
        const shielded = st.stage === 1 && !!st.barrier, pierce = shielded && tier === 'crit';
        const raw = Math.round(baseMv.dmg * boost), hitDmg = !shielded ? raw : pierce ? raw + BARRIER.backlash : Math.round(raw * BARRIER.weak);
        const isFinisher = !veiled && (st.mHp - hitDmg <= 0);
        const mv = isFinisher ? f.moves.fin : baseMv;
        const dmg = blocked ? 0 : isFinisher ? st.mHp : veil ? Math.round(20 * boost) : hitDmg;
        // 落花回血：只有仙子伊布，而且要還沒滿血
        const heal = st.fighter === 'sylveon' ? Math.min(maxHp(st) - st.pHp, Math.round(maxHp(st) * TRAIT.petalHeal[tier])) : 0;
        st.pHp += heal; st.healing = heal; // 畫面上的血量等花瓣綻放那格才加上去
        if (veil) st.veil = false;
        const toRage = st.stage === 2 && !st.rage && !isFinisher && st.mHp - dmg <= st.mMax / 2;
        if (toRage) st.rage = true;
        st.mHp = Math.max(0, st.mHp - dmg);
        let broke = null, opens = false;
        if (shielded) {
          if (pierce || isFinisher || --st.barrierHits <= 0) { broke = pierce ? 'pierce' : 'worn'; st.barrier = null; st.barrierHits = 0; }
          else st.barrier = 'cracked';
        } else if (st.stage === 1 && !st.barrierUsed && st.mHp > 0 && st.mHp <= st.mMax * BARRIER.at) {
          opens = true; st.barrierUsed = true; st.barrier = 'intact'; st.barrierHits = BARRIER.hits;
        }
        st.lastMove = mv.name;
        const willMega = (MEGA[st.fighter] && !st.megaDone && st.combo >= MEGA_COMBO && !(isFinisher && st.stage === 2)); // 打倒超夢那一擊剛好湊滿 3 連擊，也要進化
        if (willMega) st.megaDue = performance.now();

        this._banner(`${isFinisher ? '⚡ ' : ''}${f.short || f.name}使出「${mv.name}」！${tier === 'crit' && !isFinisher ? '會心一擊！' : ''}`, isFinisher ? (st.fighter === 'megax' ? 'fin-blue' : 'fin') : '');
        if (isFinisher) arena.classList.add('finisher-p');
        if (mv.dash) this._dash(lf, rf, mv.dash, mv.len, mv.reach || 0.5);
        if (mv.sheet === 'strong') this._makeRoom(lf, arena, 1260);
        if (mv.lunge) { lf.classList.remove('lunge'); void lf.offsetWidth; lf.classList.add('lunge'); this._later(() => lf.classList.remove('lunge'), 680); }
        this.stageBg?.setCameraFocus(isFinisher ? -0.75 : -0.5, 0.08);
        if (!mv.cast) this.vfx?.triggerSkill(mv.vfx, lf, rf, isFinisher ? 1750 : 1450);
        const T = (isFinisher ? 1750 : 1450) / 1000, kind = st.fighter === 'megax' ? 'blue' : st.fighter === 'charizard' || st.fighter === 'pikay' ? 'fire' : 'bolt';
        if (!mv.cast && !['emerald_slash', 'speed_dash'].includes(mv.vfx)) this.mSprite?.burn(kind, T * 0.3, T * 0.62);
        if (!mv.cast) SFX.hit(st.fighter === 'megax', false);
        const hitId = this.pending = {}; // 換題或換 BOSS 後，上一招就不算了
        const land = () => {
          if (this.pending !== hitId) return; this.pending = null;
          if (isFinisher || tier === 'crit') this.stageBg?.burst();
          if (shielded) this._syncShield();
          const crash = broke && loadSheet('mewtwo', 'break')?.ready;
          if (broke && !crash) this._shatter(broke === 'pierce'); // 破盾圖還沒載到時的備用碎片
          this._pop(blocked ? 76 : 80, 13, blocked ? '沒打破！' : `-${pierce && !isFinisher ? raw : dmg}`, blocked ? '答得太慢' : veil ? (boost > 1 ? '破偽裝！傷害 +50%' : '偽裝被打破了！') : isFinisher ? '終結一擊！' : shielded && !pierce ? '屏障！傷害減半' : boost > 1 ? '羈絆反擊！傷害 +50%！' : (tier === 'crit' ? '會心一擊！' : '命中！'), mv.pop);
          if (isFinisher) {
            // 破盾同時擊倒：碎裂前三格播完直接倒地，不會站回來
            const fall = () => this.mSprite?.play('ko', { holdLast: true, onFrame: st.stage === 2 && this.final.dream ? (i) => { if (i === 2 && this.mSprite) this.mSprite.heat = null; } : null }); // 達克萊伊化成黑煙時，不要被火焰染成橘色
            if (crash) this._crash((i) => { if (i === 3) fall(); }); else fall();
            this._koStamp(st.stage === 2 ? 'VICTORY!' : 'K.O.!!');
            if (st.stage === 1) {
              // 要進化的話，等進化播完最終 BOSS 才登場
              const go = () => { if (st.waitFinal) return; if (this._evolveBusy()) this._later(go, 200); else this._enterFinal(); };
              this._later(go, 2500);
            }
          } else if (blocked) {
            // 偽裝還在，謎擬Q 沒事
          } else if (veil) {
            this.mSprite?.play('disguise');
          } else {
            const backlash = () => { this._banner(`念力屏障擊碎！反噬傷害 -${BARRIER.backlash} HP！`, 'guard'); this._pop(66, 30, `-${BARRIER.backlash}`, '反噬', 'boss'); };
            const crumble = () => this._banner('念力屏障碎裂了！', 'guard');
            if (crash) this._crash((i) => { if (i === 2 && pierce) backlash(); if (i === 1 && !pierce) crumble(); });
            else {
              this.mSprite?.play(st.stage === 2 && tier === 'crit' ? 'hurt_big' : 'hurt', { loop: false, onDone: toRage ? () => this._awaken() : opens ? () => this._openBarrier() : null });
              if (pierce) this._later(backlash, 320); else if (broke) crumble();
            }
            if (opens) this._later(() => this._openBarrier(), 2600); // 受擊圖沒載到也會開盾
            if (shielded && !broke) this._banner('念力屏障出現裂痕！再 1 擊破盾，快速答題可直接貫穿！', 'guard');
          }
          this._updateUI();
        };
        let bloomed = false;
        const bloom = () => {
          if (bloomed) return; bloomed = true;
          const show = () => { if (!st.healing) return; st.healing = 0; this._healText(heal); this._updateUI(); };
          if (loadSheet('sylveon', 'heal')?.ready) { this.pSprite?.play('heal', { loop: false, onFrame: (i) => { if (i === 9) show(); } }); this._later(show, 1200); }
          else { this._petals(); show(); }
        };
        if (heal > 0) this._later(bloom, 2600); // 招式圖沒載到也照樣回血
        this.pSprite?.play(mv.sheet, {
          loop: false, onDone: willMega ? () => this._later(() => this._triggerMega(), 160) : heal > 0 ? bloom : null,
          // 特效和扣血跟著圖走，火球飛到、撞上去的那一格才算打中
          onFrame: mv.cast ? (i) => {
            if (mv.shot && i === mv.shot[1]) this._shoot(st.fighter, mv, lf, rf);
            if (i === mv.shock) { for (const s of [this.pSprite, this.mSprite]) if (s) s.hold = mv.stop; this.mSprite?.overlay(st.fighter, mv.boom); }
            if (i === mv.cast[0]) { this.vfx?.triggerSkill(mv.vfx, lf, rf, mv.cast[1]); SFX.hit(false, false); }
            if (i === mv.hit && mv.stop && mv.shock === undefined) { for (const s of [this.pSprite, this.mSprite]) if (s) s.hold = mv.stop; if (this.pSprite) this.pSprite.mix = 0; } // 卡幀時直接停在撞擊那格，不要停在兩格淡接中間
            if (i === mv.hit) { if (mv.burn !== false && (tier !== 'light' || isFinisher)) this.mSprite?.burn(mv.burn || 'fire', 0, 0.8); land(); if (mv.boom && mv.shock === undefined) this.mSprite?.overlay(st.fighter, mv.boom); }
          } : null,
        });
        this._later(land, mv.cast ? 1500 : isFinisher ? (mv.vfx === 'flame_dive' ? 660 : 520) : 420); // 圖沒載到也能正常結算
        this._later(() => { arena.classList.remove('finisher-p'); this.stageBg?.setCameraFocus(0, 0); }, isFinisher ? 1500 : 1100);
        return { moveName: mv.name, ended: this.isBattleEnded() };
      } else {
        st.combo = 0; this._gem();
        if (st.stage === 2) return this._finalStrike(isTimeout, arena, lf, rf);
        const { dmg, isFinisher, saved } = this._takeHit(isTimeout ? 26 : 22);
        const skillId = isFinisher ? 'mind_crush' : (isTimeout ? 'psychic_telekinesis' : 'shadow_orb');
        const mvName = isFinisher ? '精神擊破' : (isTimeout ? '精神強念' : '波導彈');
        st.lastMove = mvName;

        this._banner(`${isFinisher ? '🔮 終結技！' : (isTimeout ? '⏰ 時間到！' : '')}超夢使出「${mvName}」！`, isFinisher ? 'fin-boss' : '');
        if (isFinisher) arena.classList.add('finisher-m');
        this.stageBg?.setCameraFocus(isFinisher ? 0.75 : 0.5, 0.08);
        this.vfx?.triggerSkill(skillId, rf, lf, isFinisher ? 1850 : 1450);
        SFX.hit(false, true);
        this.mSprite?.play(isFinisher ? 'finisher' : 'psychic', { loop: false });

        this._later(() => {
          this.stageBg?.burst();
          this._pop(28, 10, `-${dmg}`, isFinisher ? '精神擊破！' : (isTimeout ? '時間到！' : '受到反擊！'), 'boss' + (isFinisher ? ' fin' : ''));
          if (isFinisher) {
            this._faint();
            this._koStamp('K.O.!!', 'lose');
          } else {
            this.pSprite?.play('hurt', { loop: false });
          }
          if (saved) this._aura();
          this._updateUI();
        }, isFinisher ? 1220 : 440);
        this._later(() => { arena.classList.remove('finisher-m'); this.stageBg?.setCameraFocus(0, 0); }, isFinisher ? 1750 : 1150);
        return { moveName: mvName, ended: st.pHp <= 0 };
      }
    }

    // 扣血。皮卡丘每隻 BOSS 有一次機會，致命傷會撐在 1 滴
    _takeHit(raw) {
      const st = this.state, was = st.pHp; let dmg = raw, saved = false;
      if (hasAura(st) && st.guard > 0 && was > 1 && was - raw <= 0) { saved = true; st.guard--; dmg = was - 1; }
      st.pHp = Math.max(0, was - dmg);
      return { dmg, saved, isFinisher: st.pHp <= 0 };
    }
    // 落地：只有小震動，不用攻擊特效，才不會像又被打一次
    _thud() {
      document.getElementById('bmArena')?.animate?.([{ translate: '0 0' }, { translate: '0 3px' }, { translate: '0 -2px' }, { translate: '0 1px' }, { translate: '0 0' }], { duration: 180 });
    }
    _aura() {
      const say = () => this._banner('主角光環發動！皮卡丘撐住了，剩下 1 HP！', 'aura');
      // 倒地 → 睜眼發光 → 爬起來爆發
      if (loadSheet('pikay', 'aura')?.ready) {
        if (this.pSprite) this.pSprite.heat = null; // 謎擬Q 的暗影染色不要蓋到金光
        this.pSprite?.play('aura', { loop: false, onFrame: (i) => {
          if (i === 2) { SFX.thud(); this._thud(); }
          if (i === 5) SFX.charge();
          if (i === 7) say();
        } });
        return;
      }
      const lf = document.getElementById('bmLeftF');
      say();
      lf?.classList.remove('aura'); void lf?.offsetWidth; lf?.classList.add('aura');
      this._later(() => lf?.classList.remove('aura'), 1300);
      SFX.charge();
    }
    _healText(heal) {
      const lf = document.getElementById('bmLeftF'), arena = document.getElementById('bmArena'); if (!lf || !arena) return;
      const w = arena.clientWidth || 1;
      this._pop(Math.max(27, (lf.offsetLeft + lf.offsetWidth / 2) / w * 100), 13, `+${heal} HP`, '落花回血！', 'heal');
      this._banner(`落花回血！回復 ${heal} HP`, 'heal');
    }
    // 回血圖還沒載到時的備用花瓣
    _petals() {
      const lf = document.getElementById('bmLeftF'); if (!lf) return;
      const box = document.createElement('div'); box.className = 'bm-petals';
      box.innerHTML = Array.from({ length: 9 }, (_, i) => `<i style="left:${8 + i * 10}%;animation-delay:${(i * 5 % 9) * 0.07}s;--x:${(i % 2 ? 1 : -1) * (8 + i * 2)}px"></i>`).join('');
      lf.appendChild(box); this._later(() => box.remove(), 1900);
    }

    isBattleEnded() {
      const st = this.state;
      return !!(this.prefs.enabled && st && (st.pHp <= 0 || (st.mHp <= 0 && st.stage === 2)));
    }
    // 超夢倒了、最終 BOSS 還沒出場
    get between() { return !!(this.state && this.state.stage === 1 && this.state.mHp <= 0 && this.state.pHp > 0); }
    get bossName() { return this.state?.stage === 2 ? this.final.name : '超夢'; }
    get final() { return BOSSES[this.state?.boss] || FINAL; }

    // 最終 BOSS 從黑霧裡現身
    _enterFinal() {
      const st = this.state, F = this.final;
      if (!this.between) return false;
      this._flush();
      Object.assign(st, { stage: 2, mHp: F.hp, mMax: F.hp, veil: !!F.veil, rage: false, dream: 0, fury: false, guard: TRAIT.guards, barrier: null, barrierHits: 0, pHp: Math.min(maxHp(st), st.pHp + F.heal) });
      const m = this.mSprite;
      if (m) { if (F.wide) m.widen(F.canvas); m.setChar(F.char); m.rest = 'idle'; m.heat = null; m.shield = null; m.play('enter'); }
      this.stageBg?.setCameraFocus(0.7, 0.1); this.stageBg?.burst();
      SFX.hit(false, true);
      this._banner(`最終 BOSS「${F.name}」現身！`, 'fin-boss');
      this._pop(26, 14, `+${F.heal} HP`, '回復體力', 'blue');
      this._later(() => this.stageBg?.setCameraFocus(0, 0), 1300);
      this._updateUI();
      return true;
    }
    // 血量剩一半：扯破偽裝，之後的攻擊更痛
    _awaken() {
      const m = this.mSprite; if (!m || this.state?.stage !== 2) return;
      const F = this.final, burst = () => { this.stageBg?.burst(); SFX.hit(false, true); };
      m.rest = 'rage'; m.heat = null; m.play('awaken', F.burst ? { onFrame: (i) => { if (i === F.burst) { burst(); SFX.charge(); this._thud(); m.mix = 0; m.hold = 0.05; this._updateUI(); } } } : {});
      this._banner(this.final.awaken, 'fin-boss');
      this.stageBg?.setCameraFocus(0.7, 0.1);
      if (!F.burst) this._later(burst, 860);
      this._later(() => this.stageBg?.setCameraFocus(0, 0), 1700);
    }
    // 衝到玩家面前再退回來；位移跟原本的 transform 分開，不會打架
    _dash(el, lf, [go, near, back, home], len, reach = 0.62) {
      this.dash?.cancel();
      if (!el.animate || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
      const a = el.getBoundingClientRect(), b = lf.getBoundingClientRect(), x = a.left > b.left ? -Math.max(0, a.left - b.left - b.width * reach) : Math.max(0, b.left - a.left - b.width * reach);
      this.dash = el.animate([
        { translate: '0px 0px', offset: 0 }, { translate: '0px 0px', offset: go / len, easing: 'cubic-bezier(.5,0,.2,1)' },
        { translate: `${x}px 0px`, offset: near / len }, { translate: `${x}px 0px`, offset: back / len, easing: 'cubic-bezier(.4,0,.3,1)' },
        { translate: '0px 0px', offset: Math.min(1, home / len) }, { translate: '0px 0px', offset: 1 },
      ], { duration: len });
    }
    // 把畫好的星星、影子球、月亮、花瓣從玩家面前送到敵人身上
    _shoot(charId, mv, lf, rf, to = [218, 226]) {
      const [sheet, go, hit] = mv.shot, e = loadSheet(charId, sheet), m = e?.meta, dur = MANIFEST?.[charId]?.[mv.sheet]?.dur, own = lf.querySelector('canvas');
      this.flying?.cancel(); this.flying = null;
      if (!m || !e.ready || !dur || !own || !own.animate) return;
      const T = dur.slice(go, hit).reduce((a, b) => a + b, 0), cv = document.createElement('canvas'), z = lf.offsetWidth / 384, c = cv.getContext('2d');
      cv.width = m.fw; cv.height = m.fh; cv.className = 'bm-shot';
      cv.style.cssText = `position:absolute;z-index:3;max-width:none;filter:none;left:${m.ox * z}px;top:${m.oy * z}px;width:${m.fw * z}px;height:${m.fh * z}px`;
      const draw = (k) => { c.clearRect(0, 0, m.fw, m.fh); c.drawImage(e.img, (k % m.cols) * m.fw, Math.floor(k / m.cols) * m.fh, m.fw, m.fh, 0, 0, m.fw, m.fh); };
      draw(0); lf.appendChild(cv);
      const a = lf.getBoundingClientRect(), b = rf.getBoundingClientRect(), s = a.width / lf.offsetWidth || 1;
      const x = (b.left - a.left) / s + (to[0] - m.at[0]) * z, y = (b.top - a.top) / s + (to[1] - m.at[1]) * z;
      const fly = this.flying = cv.animate([{ translate: '0px 0px', scale: '1', opacity: 1 }, { opacity: 1, offset: 0.8 }, { translate: `${x}px ${y}px`, scale: '0.86', opacity: 0.5 }], { duration: T, easing: 'cubic-bezier(.45,.05,.8,.75)' });
      let t = 0; for (let k = 1; k < m.frames; k++) { t += m.dur[k - 1]; if (t < T) this._later(() => draw(k), t); }
      fly.onfinish = fly.oncancel = () => cv.remove();
    }
    // 噴火龍虛影很高：場景地面偏高時，出招期間往下站一點，頭才不會超出畫面
    _makeRoom(el, arena, len) {
      const cv = el.querySelector('canvas'); if (!cv || !el.animate) return;
      const need = arena.getBoundingClientRect().top + 14 - cv.getBoundingClientRect().top;
      if (need <= 0) return;
      const y = Math.min(need, el.offsetHeight * 0.2), z = Math.max(0.84, 1 - Math.max(0, need - y) / (el.offsetHeight * 1.27)), on = { translate: `0px ${y}px`, scale: String(z) }, off = { translate: '0px 0px', scale: '1' };
      this.dash?.cancel();
      this.dash = el.animate([{ ...off, offset: 0, easing: 'ease-out' }, { ...on, offset: 0.12 }, { ...on, offset: 0.6, easing: 'ease-in-out' }, { ...off, offset: 0.8 }, { ...off, offset: 1 }], { duration: len });
    }
    // 巨影裂爪 18 格的事件（i 從 0 算起，所以第 13 格是 12）
    _ripEvents(arena, lf, rf, dmg) {
      const dark = document.getElementById('bmDark'); dark?.classList.add('on');
      let settled = false;
      const settle = () => {
        if (settled) return; settled = true;
        this.pSprite?.burn('shadow', 0, 0.9); this._faint();
        this._pop(28, 10, `-${dmg}`, '終結一擊！', 'boss fin'); this._koStamp('K.O.!!', 'lose'); this._updateUI();
      };
      this._later(() => { settle(); dark?.classList.remove('on'); }, 3600); // 圖沒載到也能正常結算
      return (i) => {
        if (i === 8) this.stageBg?.setCameraFocus(0.75, 0.12);
        else if (i === 9) { SFX.swing(); this.stageBg?.setCameraFocus(-0.4, 0.06); }
        else if (i === 12) { // 裂爪出現：音效、震動、卡幀
          SFX.rip(); this.vfx?.triggerSkill('heavy_hit', rf, lf, 900);
          for (const s of [this.pSprite, this.mSprite]) if (s) s.hold = 0.075;
        } else if (i === 13) { this.stageBg?.burst(); settle(); }
        else if (i === 14) dark?.classList.remove('on');
      };
    }
    // 達克萊伊的反擊：留下噩夢；噩夢中又答錯，再多扣一段
    _dreamStrike(isTimeout, arena, lf, rf) {
      const st = this.state, F = this.final, D = F.dream, raw = Math.round(F.hit[isTimeout ? 'timeout' : 'wrong'] * (st.rage ? F.power : 1));
      const bite = st.dream ? Math.round(maxHp(st) * D.bite) : 0;
      // 兩段一起算，主角光環才不會被追加的傷害繞過去
      const { dmg, isFinisher, saved } = this._takeHit(raw + bite), main = Math.min(dmg, raw), extra = dmg - main;
      const first = st.rage && !st.fury; if (st.rage) st.fury = true;
      // 時間到、或半血後第一次反擊，用大招；其他照比重抽，不連續兩次同一招
      let id = 'void';
      if (!isTimeout && !first && !isFinisher) {
        const pool = Object.keys(F.moves).filter((k) => k !== st.lastBoss), w = (k) => F.moves[k].odds[st.rage ? 1 : 0];
        let r = Math.random() * pool.reduce((a, k) => a + w(k), 0); id = pool.find((k) => (r -= w(k)) < 0) || pool[0];
      }
      const mv = F.moves[id], sheet = mv.sheet, len = (MANIFEST?.[F.char]?.[sheet]?.dur || [1300]).reduce((a, b) => a + b, 0);
      st.lastBoss = id; st.lastMove = mv.name; st.dream = isFinisher ? 0 : st.rage ? D.slowRage : D.slow;
      this._banner(`${isFinisher ? '終結技！' : isTimeout ? '時間到！' : ''}${F.name}使出「${mv.name}」！`, isFinisher ? 'fin-boss' : '');
      if (isFinisher) arena.classList.add('finisher-m');
      this.stageBg?.setCameraFocus(isFinisher ? 0.7 : 0.4, 0.08);
      const hitId = this.pending = {};
      const land = () => {
        if (this.pending !== hitId) return; this.pending = null;
        for (const s of [this.pSprite, this.mSprite]) if (s) s.hold = mv.stop;
        this.stageBg?.setCameraFocus(-0.35, 0.06); this.stageBg?.burst(); this._thud();
        if (id === 'sneak') { SFX.swing(); this.vfx?.triggerSkill('soft_impact', rf, lf, 700); } else SFX.thud();
        SFX.hit(false, true);
        this._pop(28, 10, `-${main}`, isFinisher ? '終結一擊！' : isTimeout ? '時間到！' : '受到反擊！', 'boss' + (isFinisher ? ' fin' : ''));
        if (isFinisher) { this._faint(); this._koStamp('K.O.!!', 'lose'); } else if (!saved) this.pSprite?.play('hurt');
        if (saved) this._aura();
        if (extra > 0) this._later(() => { this._pop(36, 32, `-${extra}`, '夢魘侵蝕', 'boss dream'); this._banner(`暗黑夢魘發動！額外扣除 ${extra} HP！`, 'dream'); }, 380);
        this._updateUI();
      };
      this.mSprite?.play(sheet, { onFrame: (i) => {
        if (mv.shot && i === mv.shot[1]) this._shoot(F.char, { sheet, shot: mv.shot }, rf, lf, [192, 220]);
        if (mv.shot && i === mv.shot[2]) this.pSprite?.overlay(F.char, mv.boom);
        if (i === mv.hit) land();
      } });
      if (mv.dash) this._dash(rf, lf, mv.dash, len, mv.reach);
      this._later(land, len + 250); // 圖沒載到也能正常結算
      this._later(() => { arena.classList.remove('finisher-m'); this.stageBg?.setCameraFocus(0, 0); }, len + 150);
      return { moveName: mv.name, ended: st.pHp <= 0 };
    }
    _finalStrike(isTimeout, arena, lf, rf) {
      if (this.final.dream) return this._dreamStrike(isTimeout, arena, lf, rf);
      const st = this.state, { dmg, isFinisher, saved } = this._takeHit(Math.round(FINAL.hit[isTimeout ? 'timeout' : 'wrong'] * (st.rage ? FINAL.power : 1)));
      const pool = ['claw', 'rough', 'sneak'].filter((k) => k !== st.lastBoss);
      const id = isFinisher ? 'finisher' : isTimeout ? 'swords' : pool[Math.floor(Math.random() * pool.length)], mv = FINAL.moves[id];
      st.lastBoss = id; st.lastMove = mv.name;
      this._banner(`${isFinisher ? '終結技！' : isTimeout ? '時間到！' : ''}${FINAL.name}使出「${mv.name}」！`, isFinisher ? 'fin-boss' : '');
      if (isFinisher) arena.classList.add('finisher-m');
      this.stageBg?.setCameraFocus(isFinisher ? 0.7 : 0.4, 0.08);
      this.mSprite?.play(mv.sheet, { onDone: mv.then ? () => this.mSprite?.play(mv.then) : null, onFrame: isFinisher ? this._ripEvents(arena, lf, rf, dmg) : null });
      this._dash(rf, lf, mv.dash, mv.len, mv.reach);
      mv.hits.forEach((t, i) => this._later(() => {
        const last = i === mv.hits.length - 1;
        this.stageBg?.setCameraFocus(-0.35, 0.06);
        this.vfx?.triggerSkill(id === 'rough' ? 'soft_impact' : 'shadow_slash', rf, lf, isFinisher ? 1300 : 900);
        SFX.hit(false, true);
        if (id !== 'rough') this.pSprite?.burn('shadow', 0, 0.75);
        if (!last) { this.pSprite?.play('hurt'); return; }
        this.stageBg?.burst();
        this._pop(28, 10, `-${dmg}`, isFinisher ? '終結一擊！' : isTimeout ? '時間到！' : '受到反擊！', 'boss' + (isFinisher ? ' fin' : ''));
        if (isFinisher) { this._faint(); this._koStamp('K.O.!!', 'lose'); } else this.pSprite?.play('hurt');
        if (saved) this._aura();
        this._updateUI();
      }, t));
      this._later(() => { arena.classList.remove('finisher-m'); this.stageBg?.setCameraFocus(0, 0); }, mv.len);
      return { moveName: mv.name, ended: st.pHp <= 0 };
    }

    getResultHeadline() {
      if (!this.prefs.enabled || !this.state) return '';
      if (this.state.pHp <= 0) return this.state.stage === 2 ? `打倒了超夢，但輸給最終 BOSS ${this.final.name}，再挑戰一次！` : '惜敗！再挑戰一次擊倒超夢！';
      if (this.state.mHp <= 0) return this.state.stage === 2 ? `勝利！你打倒了超夢和最終 BOSS ${this.final.name}！` : '勝利！你擊敗了超夢！';
      return `⚔️ 對戰結束（我方 HP ${this.state.pHp} vs ${this.bossName} HP ${this.state.mHp}）`;
    }

    destroy() {
      this.stopTimer();
      this._flush();
      this.dash?.cancel(); this.dash = null;
      cancelAnimationFrame(this.rafId);
      this.vfx?.destroy(); this.vfx = null;
      this.stageBg?.destroy(); this.stageBg = null;
      this.pSprite = null; this.mSprite = null;
    }
  }

  window.battleQuiz = new BattleQuizController();
})();
