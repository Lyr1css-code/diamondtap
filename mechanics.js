/* ===== MineTap Mechanics: ломание блоков, кирка, трещины, радужная руда =====
 * Модуль подключается в index.html ПЕРЕД app.js.
 * app.js вызывает MineTapMechanics.init(ctx) и передаёт общий контекст:
 *   ctx.state, ctx.league(), ctx.leagueIndex(), ctx.$, ctx.fmt,
 *   ctx.spendEnergy(n), ctx.earnOre(n), ctx.save(), ctx.renderHeader(),
 *   ctx.renderEnergy(), ctx.renderLeague(), ctx.showToast(), ctx.haptic(),
 *   ctx.getBoosts(), ctx.onBlockBroken(info), ctx.logLocalTx()
 */
window.MineTapMechanics = (function () {
  'use strict';

  let ctx = null;
  const $ = (id) => document.getElementById(id);

  // ---------- Тиры кирок (цвет бойка; урон берётся из лиги) ----------
  const PICK_COLORS = { 1: '#a0714f', 2: '#8f8f8f', 3: '#d8d8d8', 4: '#ffd166', 5: '#5ff5ff', 6: '#7b5cff' };
  const PICK_NAMES = { 1: 'Деревянная', 2: 'Каменная', 3: 'Железная', 4: 'Золотая', 5: 'Алмазная', 6: 'Незеритовая' };

  // ---------- Радужная руда ----------
  const RAINBOW_MIN_MS = 180000;   // 3 минуты
  const RAINBOW_MAX_MS = 300000;   // 5 минут
  const RAINBOW_DURATION_MS = 20000;
  const RAINBOW_BLOCKS = 3;

  const rainbow = { active: false, endsAt: 0, blocksLeft: 0, nextAt: 0 };
  const els = {};
  let hitCount = 0;
  let lastBoostRender = 0;
  let lastLeagueIdx = -1;
  let lastPickKey = '';

  function rand(a, b) { return a + Math.random() * (b - a); }

  // ---------- Пиксельная кирка (SVG) ----------
  function pickaxeSVG(tier, skin) {
    let head = PICK_COLORS[tier] || PICK_COLORS[1];
    if (skin === 'obsidian_pick') head = '#3b2a63';
    else if (skin === 'emerald_vein') head = '#2ecc71';
    const dark = 'rgba(0,0,0,.35)';
    return '<svg viewBox="0 0 16 16" class="pick-svg" shape-rendering="crispEdges" aria-hidden="true">' +
      // боёк кирки
      '<rect x="1" y="1" width="14" height="2" fill="' + head + '"/>' +
      '<rect x="0" y="3" width="2" height="2" fill="' + head + '"/>' +
      '<rect x="14" y="3" width="2" height="2" fill="' + head + '"/>' +
      '<rect x="2" y="3" width="2" height="1" fill="' + dark + '"/>' +
      '<rect x="12" y="3" width="2" height="1" fill="' + dark + '"/>' +
      '<rect x="3" y="4" width="2" height="2" fill="' + head + '"/>' +
      '<rect x="11" y="4" width="2" height="2" fill="' + head + '"/>' +
      '<rect x="7" y="4" width="2" height="2" fill="' + head + '"/>' +
      '<rect x="7" y="6" width="2" height="2" fill="#7a4a21"/>' +
      '<rect x="7" y="8" width="2" height="2" fill="#8a5a2b"/>' +
      '<rect x="6" y="10" width="2" height="2" fill="#7a4a21"/>' +
      '<rect x="6" y="12" width="2" height="2" fill="#8a5a2b"/>' +
      '<rect x="5" y="14" width="2" height="2" fill="#7a4a21"/>' +
    '</svg>';
  }

  function pickSkin() {
    const skins = (ctx.state.ownedSkins || []);
    for (const s of skins) {
      const slug = typeof s === 'string' ? s : (s && s.slug);
      if (slug === 'obsidian_pick' || slug === 'emerald_vein') return slug;
    }
    return null;
  }

  // ---------- Трещины (4 стадии, генерируем SVG-data-uri) ----------
  function crackURI(stage) {
    let parts = '';
    const lines = [0, 3, 5, 8][stage] || 0;
    for (let i = 0; i < lines; i++) {
      const x1 = 8 + ((i * 37 + stage * 13) % 84);
      const y1 = 6 + ((i * 53 + stage * 7) % 88);
      const x2 = x1 + ((i * 29 + stage * 5) % 30 - 15);
      const y2 = y1 + ((i * 31 + stage * 11) % 30 - 15);
      const x3 = x2 + ((i * 17) % 24 - 12);
      const y3 = y2 + ((i * 19) % 24 - 12);
      const pts = x1 + ',' + y1 + ' ' + x2 + ',' + y2 + ' ' + x3 + ',' + y3;
      parts += '<polyline points="' + pts + '" fill="none" stroke="rgba(0,0,0,.65)" stroke-width="3" stroke-linejoin="round"/>';
      parts += '<polyline points="' + pts + '" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.2" stroke-linejoin="round" transform="translate(1.5,1.5)"/>';
    }
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' + parts + '</svg>';
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }

  // ---------- Блок руды ----------
  function ensureBlock() {
    const st = ctx.state;
    const L = ctx.league();
    if (!st.block || st.block.maxHp !== L.blockHp || st.block.leagueIdx !== ctx.leagueIndex()) {
      st.block = { hp: L.blockHp, maxHp: L.blockHp, leagueIdx: ctx.leagueIndex() };
      updateCracks(0);
      updateHpBar();
    }
    return st.block;
  }

  function newBlock() {
    const st = ctx.state;
    const L = ctx.league();
    st.block = { hp: L.blockHp, maxHp: L.blockHp, leagueIdx: ctx.leagueIndex() };
    updateCracks(0);
    updateHpBar();
    if (els.oreBlock) {
      els.oreBlock.classList.remove('block-spawn');
      void els.oreBlock.offsetWidth;
      els.oreBlock.classList.add('block-spawn');
    }
  }

  function damagePct() {
    const b = ctx.state.block;
    if (!b || !b.maxHp) return 0;
    return 1 - Math.max(0, b.hp) / b.maxHp;
  }

  function crackStage() {
    const p = damagePct();
    if (p >= 0.95) return 4;
    if (p >= 0.75) return 3;
    if (p >= 0.5) return 2;
    if (p >= 0.25) return 1;
    return 0;
  }

  function updateCracks(forceStage) {
    if (!els.cracks) return;
    const stage = forceStage !== undefined ? forceStage : crackStage();
    if (stage <= 0) { els.cracks.style.backgroundImage = 'none'; return; }
    els.cracks.style.backgroundImage = crackURI(stage);
  }

  function updateHpBar() {
    if (!els.hpFill) return;
    const b = ctx.state.block;
    const pct = b && b.maxHp ? Math.max(0, Math.min(100, (b.hp / b.maxHp) * 100)) : 100;
    els.hpFill.style.width = pct.toFixed(1) + '%';
    if (els.hpText) els.hpText.textContent = b ? Math.max(0, Math.ceil(b.hp)) + ' / ' + b.maxHp : '';
  }

  // ---------- Урон и награда ----------
  function hitDamage(L) {
    const st = ctx.state;
    const sharp = 1 + 0.2 * ((st.upgrades && st.upgrades.sharpness) || 0);
    const beacon = 1 + 0.2 * ((st.upgrades && st.upgrades.beacon) || 0);
    const boosts = ctx.getBoosts ? ctx.getBoosts() : {};
    let dmg = L.pickDmg * sharp * beacon;
    if (boosts.power) dmg *= 2;
    if (rainbow.active) dmg *= 1.5;
    const blast = (st.enchants && st.enchants.blast) || 0;
    if (blast > 0 && hitCount > 0 && hitCount % 10 === 0) dmg *= (3 + blast);
    return Math.max(1, Math.round(dmg));
  }

  function blockReward(L) {
    const st = ctx.state;
    const up = st.upgrades || {};
    let r = L.blockReward * L.pickMult;
    r *= 1 + 0.2 * (up.beacon || 0);          // Маяк: +20% ручной добычи за уровень
    r *= 1 + 0.5 * (st.netherStars || 0);     // ⭐ Звёзды Нижнего мира: +50% ко всему доходу
    if (ctx.squadMult) r *= ctx.squadMult();  // 🛡️ Сквад: +5%/ур. к добыче
    const boosts = ctx.getBoosts ? ctx.getBoosts() : {};
    if (boosts.all) r *= 3;                   // Мега-буст x3
    if (rainbow.active) r *= 3;               // Радужная руда x3
    const luck = (st.enchants && st.enchants.luck) || 0;
    if (luck > 0 && Math.random() < 0.06 * luck) r *= 2; // Удача: x2
    return Math.max(1, Math.floor(r));
  }

  // ---------- Эффекты ----------
  function swingPickaxe() {
    if (!els.pick) return;
    els.pick.classList.remove('swing', 'deny');
    void els.pick.offsetWidth;
    els.pick.classList.add('swing');
  }

  function denyPickaxe() {
    if (!els.pick) return;
    els.pick.classList.remove('swing', 'deny');
    void els.pick.offsetWidth;
    els.pick.classList.add('deny');
  }

  function blockShake() {
    if (!els.oreBlock) return;
    els.oreBlock.classList.remove('shake');
    void els.oreBlock.offsetWidth;
    els.oreBlock.classList.add('shake');
  }

  function spawnFloat(x, y, text, cls) {
    const el = document.createElement('div');
    el.className = 'float-num' + (cls ? ' ' + cls : '');
    el.innerHTML = text;
    el.style.left = x + 'px';
    el.style.top = (y - 36) + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  function spawnPixels(x, y, rainbowMode) {
    const colors = ctx.league().px;
    for (let i = 0; i < 12; i++) {
      const p = document.createElement('div');
      p.className = 'pxp';
      const angle = Math.random() * Math.PI * 2;
      const dist = 35 + Math.random() * 70;
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      p.style.width = p.style.height = (4 + Math.floor(Math.random() * 3)) + 'px';
      p.style.background = rainbowMode
        ? 'hsl(' + Math.floor(Math.random() * 360) + ',100%,60%)'
        : colors[Math.floor(Math.random() * colors.length)];
      p.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
      p.style.setProperty('--dy', (Math.sin(angle) * dist - 40) + 'px');
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 600);
    }
  }

  // ---------- Удар по блоку (вызывается из app.js по pointerdown) ----------
  function hitBlock(e) {
    if (!ctx) return false;
    const st = ctx.state;
    const L = ctx.league();
    const block = ensureBlock();

    // Жёсткая привязка: тир кирки должен соответствовать лиге блока
    const myTier = st.pickaxeTier || 1;
    if (myTier < L.pickTier) {
      denyPickaxe();
      blockShake();
      ctx.showToast('⚠️ Нужна ' + (PICK_NAMES[L.pickTier] || 'более мощная') + ' кирка, чтобы добывать эту руду!');
      return true;
    }

    // Энергия
    if (!(ctx.spendEnergy && ctx.spendEnergy(1))) {
      denyPickaxe();
      if (els.oreBlock) {
        els.oreBlock.style.animation = 'none';
        els.oreBlock.offsetHeight;
        els.oreBlock.style.animation = '';
      }
      return true;
    }

    st.totalTaps = (st.totalTaps || 0) + 1;
    hitCount++;

    const dmg = hitDamage(L);
    const wasCrit = dmg > L.pickDmg;
    block.hp -= dmg;

    swingPickaxe();
    const cx = e && e.clientX ? e.clientX : window.innerWidth / 2;
    const cy = e && e.clientY ? e.clientY : window.innerHeight / 2;
    spawnPixels(cx, cy, rainbow.active);
    spawnFloat(cx, cy, '-' + ctx.fmt(dmg) + (wasCrit ? ' 💥' : ''), wasCrit ? 'crit' : '');
    if (ctx.haptic) ctx.haptic('light');

    if (block.hp <= 0) {
      onBreak(cx, cy);
    } else {
      updateCracks();
      updateHpBar();
    }

    ctx.save();
    ctx.renderHeader();
    ctx.renderEnergy();
    return true;
  }

  // ---------- Слом блока: награда ----------
  function onBreak(x, y) {
    const st = ctx.state;
    const L = ctx.league();
    const reward = blockReward(L);

    // Магнит пёрлов: только Алмазная/Незеритовая лига
    const mag = (st.enchants && st.enchants.magnet) || 0;
    if (mag > 0 && ctx.leagueIndex() >= 4 && Math.random() < 0.005 * mag) {
      st.pearls = (st.pearls || 0) + 1;
      ctx.showToast('🟣 Выбит Эндер-пёрл из руды!');
      if (els.pearlsTop) els.pearlsTop.textContent = '🟣 ' + st.pearls;
    }

    // Квестовые счётчики
    if (ctx.onBlockBroken) ctx.onBlockBroken({ rainbow: rainbow.active });

    ctx.earnOre(reward);
    spawnFloat(x, y - 20, '+' + ctx.fmt(reward) + ' ' + ctx.itemIcon(), 'gain');
    if (ctx.haptic) ctx.haptic('success');

    // Радужная руда: счётчик сломанных блоков
    if (rainbow.active) {
      rainbow.blocksLeft--;
      if (rainbow.blocksLeft <= 0) endRainbow();
    }

    // Анимация раскола и новый блок
    if (els.oreBlock) {
      els.oreBlock.classList.add('block-break');
      setTimeout(() => {
        els.oreBlock.classList.remove('block-break');
        newBlock();
      }, 260);
    } else {
      newBlock();
    }
    updateCracks(0);
    updateHpBar();
  }

  // ---------- Радужная руда ----------
  function startRainbow(now, durationMs, blocks) {
    rainbow.active = true;
    rainbow.endsAt = now + (durationMs || RAINBOW_DURATION_MS);
    rainbow.blocksLeft = blocks || RAINBOW_BLOCKS;
    rainbow.nextAt = 0;
    if (els.oreImg) els.oreImg.classList.add('rainbow-ore');
    if (els.rainbowTimer) els.rainbowTimer.classList.remove('hidden');
    updateRainbowTimer();
    ctx.showToast('🌈 РАДУЖНАЯ РУДА x3 — успей сломать ' + rainbow.blocksLeft + ' блока!');
    if (ctx.haptic) ctx.haptic('success');
  }

  function endRainbow() {
    rainbow.active = false;
    rainbow.blocksLeft = 0;
    rainbow.endsAt = 0;
    rainbow.nextAt = Date.now() + rand(RAINBOW_MIN_MS, RAINBOW_MAX_MS);
    if (els.oreImg) els.oreImg.classList.remove('rainbow-ore');
    if (els.rainbowTimer) els.rainbowTimer.classList.add('hidden');
  }

  function updateRainbowTimer() {
    if (!els.rainbowTimer) return;
    const left = Math.max(0, Math.ceil((rainbow.endsAt - Date.now()) / 1000));
    els.rainbowTimer.textContent = '🌈 РАДУЖНАЯ РУДА x3! Осталось: ' + left + 'с (блоков: ' + rainbow.blocksLeft + ')';
  }

  // Приз рулетки/кейса: мгновенная радужная руда на N блоков
  function requestRainbowBlocks(n) {
    const now = Date.now();
    if (rainbow.active) {
      rainbow.blocksLeft += n || RAINBOW_BLOCKS;
      rainbow.endsAt = Math.max(rainbow.endsAt, now + 60000);
    } else {
      startRainbow(now, 60000, n || RAINBOW_BLOCKS);
    }
    updateRainbowTimer();
  }

  // ---------- Бусты над блоком ----------
  function renderBoosts(now) {
    if (!els.boostsBar) return;
    const boosts = ctx.getBoosts ? ctx.getBoosts() : {};
    const chips = [];
    if (boosts.power && boosts.power > now) chips.push(['⚡', 'x2 урон', boosts.power]);
    if (boosts.speed && boosts.speed > now) chips.push(['🚀', 'x2 скорость', boosts.speed]);
    if (boosts.all && boosts.all > now) chips.push(['💎', 'x3 всё', boosts.all]);
    if (!chips.length) { els.boostsBar.innerHTML = ''; els.boostsBar.classList.add('hidden'); return; }
    els.boostsBar.classList.remove('hidden');
    els.boostsBar.innerHTML = chips.map(c =>
      '<span class="boost-chip">' + c[0] + ' ' + c[1] + ' <b>' + fmtLeft(c[2] - now) + '</b></span>'
    ).join('');
  }

  function fmtLeft(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  // ---------- Тик (вызывается из gameLoop app.js) ----------
  function tick(dt, now) {
    if (!ctx) return;
    now = now || Date.now();

    if (!rainbow.active) {
      if (!rainbow.nextAt) rainbow.nextAt = now + rand(RAINBOW_MIN_MS, RAINBOW_MAX_MS);
      // Буст «мгновенная радужная руда» из рулетки/кейсов
      const boosts = ctx.getBoosts ? ctx.getBoosts() : {};
      if (boosts.rainbowBlocks > 0) {
        const n = boosts.rainbowBlocks;
        if (ctx.state.boosts) ctx.state.boosts.rainbowBlocks = 0;
        startRainbow(now, 120000, n);
      } else if (now >= rainbow.nextAt) {
        startRainbow(now);
      }
    } else {
      if (now >= rainbow.endsAt || rainbow.blocksLeft <= 0) endRainbow();
      else if (els.rainbowTimer && now % 500 < 20) updateRainbowTimer();
    }

    if (now - lastBoostRender > 500) {
      lastBoostRender = now;
      renderBoosts(now);
    }
  }

  // ---------- Обновление кирки/HP при смене лиги или скина ----------
  function refresh() {
    if (!ctx) return;
    const st = ctx.state;
    const idx = ctx.leagueIndex();
    const L = ctx.league();
    const pickKey = (st.pickaxeTier || 1) + '|' + (pickSkin() || '');

    if (idx !== lastLeagueIdx) {
      lastLeagueIdx = idx;
      ensureBlock();
      if (ctx.renderLeague) ctx.renderLeague();
    }
    if (pickKey !== lastPickKey) {
      lastPickKey = pickKey;
      if (els.pick) els.pick.innerHTML = pickaxeSVG(st.pickaxeTier || 1, pickSkin());
    }
    updateHpBar();
  }

  // ---------- Инициализация DOM ----------
  function init(c) {
    ctx = c;
    const wrap = document.querySelector('.ore-wrap');
    const oreBlock = $('oreBlock');
    const oreImg = $('oreImg');
    if (!wrap || !oreBlock) return;

    els.oreBlock = oreBlock;
    els.oreImg = oreImg;

    // HP-бар под блоком
    const hp = document.createElement('div');
    hp.className = 'block-hp';
    hp.innerHTML = '<div class="block-hp-fill" id="blockHpFill"></div><span class="block-hp-text" id="blockHpText"></span>';
    wrap.insertBefore(hp, wrap.querySelector('.tap-hint'));
    els.hpFill = $('blockHpFill');
    els.hpText = $('blockHpText');

    // Трещины поверх блока
    const cracks = document.createElement('div');
    cracks.className = 'block-cracks';
    cracks.id = 'blockCracks';
    oreBlock.appendChild(cracks);
    els.cracks = cracks;

    // Кирка справа над блоком
    const pick = document.createElement('div');
    pick.className = 'pickaxe';
    pick.id = 'pickaxe';
    pick.innerHTML = pickaxeSVG(ctx.state.pickaxeTier || 1, pickSkin());
    wrap.appendChild(pick);
    els.pick = pick;

    // Таймер радужной руды над блоком
    const rt = document.createElement('div');
    rt.className = 'rainbow-timer hidden';
    rt.id = 'rainbowTimer';
    wrap.parentNode.insertBefore(rt, wrap);
    els.rainbowTimer = rt;

    // Полоса активных бустов
    const bb = document.createElement('div');
    bb.className = 'boosts-bar hidden';
    bb.id = 'boostsBar';
    wrap.parentNode.insertBefore(bb, wrap);
    els.boostsBar = bb;

    // Первичный блок
    ensureBlock();
    lastLeagueIdx = ctx.leagueIndex();
    lastPickKey = (ctx.state.pickaxeTier || 1) + '|' + (pickSkin() || '');
  }

  return {
    init: init,
    hitBlock: hitBlock,
    tick: tick,
    refresh: refresh,
    requestRainbowBlocks: requestRainbowBlocks,
    isRainbowActive: function () { return rainbow.active; },
    PICK_NAMES: PICK_NAMES,
  };
})();
