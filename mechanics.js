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

  // ---------- Пиксельная кирка 16×16 (палитра Minecraft, тир -> цвет бойка) ----------
  // light = блик по верхнему краю, main = основной, dark = тёмная обводка/низ
  const PICK_HEAD = {
    1: { light: '#B28E33', main: '#896727', dark: '#684E1E' }, // Деревянная
    2: { light: '#B8B8B8', main: '#9A9A9A', dark: '#6E6E6E' }, // Каменная
    3: { light: '#FFFFFF', main: '#D8D8D8', dark: '#8E8E8E' }, // Железная
    4: { light: '#FDF55F', main: '#FCEE4B', dark: '#B28E11' }, // Золотая
    5: { light: '#7CF3E6', main: '#33EBCB', dark: '#1AA394' }, // Алмазная
    6: { light: '#655A5D', main: '#443A3B', dark: '#272122' }, // Незеритовая
  };
  const PICK_NAMES = { 1: 'Деревянная', 2: 'Каменная', 3: 'Железная', 4: 'Золотая', 5: 'Алмазная', 6: 'Незеритовая' };
  // Деревянная рукоять — всегда коричневая (как в Minecraft)
  const HANDLE_DARK = '#493615';
  const HANDLE_MID  = '#684E1E';
  const HANDLE_LIGHT= '#896727';

  function pickaxeSVG(tier, skin) {
    const c = PICK_HEAD[tier] || PICK_HEAD[1];
    const light = skin === 'obsidian_pick' ? '#5a3d8f' : skin === 'emerald_vein' ? '#7dff8a' : c.light;
    const main  = skin === 'obsidian_pick' ? '#3b2a63' : skin === 'emerald_vein' ? '#2ecc71' : c.main;
    const dark  = skin ? 'rgba(0,0,0,.45)' : c.dark;
    // Сетка 16×16: изогнутый боёк вверху справа, диагональная рукоять вниз-влево
    return '<svg viewBox="0 0 16 16" class="pick-svg" shape-rendering="crispEdges" aria-hidden="true">' +
      // --- БОЁК (светлый верх, основной, тёмные концы/низ) ---
      '<rect x="4" y="0" width="8" height="1" fill="' + light + '"/>' +
      '<rect x="3" y="1" width="10" height="2" fill="' + main + '"/>' +
      '<rect x="3" y="1" width="2" height="1" fill="' + dark + '"/>' +
      '<rect x="11" y="1" width="2" height="1" fill="' + dark + '"/>' +
      '<rect x="2" y="3" width="2" height="2" fill="' + dark + '"/>' +
      '<rect x="4" y="3" width="8" height="1" fill="' + main + '"/>' +
      '<rect x="12" y="3" width="2" height="2" fill="' + dark + '"/>' +
      '<rect x="3" y="4" width="1" height="1" fill="' + dark + '"/>' +
      '<rect x="12" y="4" width="1" height="1" fill="' + dark + '"/>' +
      // --- РУКОЯТЬ (диагональ, 3 оттенка дерева) ---
      '<rect x="6" y="4" width="2" height="2" fill="' + HANDLE_MID + '"/>' +
      '<rect x="7" y="4" width="1" height="2" fill="' + HANDLE_LIGHT + '"/>' +
      '<rect x="5" y="6" width="2" height="2" fill="' + HANDLE_DARK + '"/>' +
      '<rect x="6" y="6" width="1" height="2" fill="' + HANDLE_MID + '"/>' +
      '<rect x="4" y="8" width="2" height="2" fill="' + HANDLE_MID + '"/>' +
      '<rect x="5" y="8" width="1" height="2" fill="' + HANDLE_LIGHT + '"/>' +
      '<rect x="3" y="10" width="2" height="2" fill="' + HANDLE_DARK + '"/>' +
      '<rect x="4" y="10" width="1" height="2" fill="' + HANDLE_MID + '"/>' +
      '<rect x="2" y="12" width="2" height="2" fill="' + HANDLE_MID + '"/>' +
      '<rect x="3" y="12" width="1" height="2" fill="' + HANDLE_LIGHT + '"/>' +
      '<rect x="1" y="14" width="2" height="2" fill="' + HANDLE_DARK + '"/>' +
      // наконечник рукояти
      '<rect x="1" y="15" width="1" height="1" fill="' + HANDLE_DARK + '"/>' +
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

  // ---------- Трещины destroy_stage_0..9: радиальные пиксельные разломы от центра ----------
  const CRACK_LINES = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]; // stage 0..11 -> число разломов
  function crackURI(stage) {
    let parts = '';
    const lines = CRACK_LINES[Math.min(stage, CRACK_LINES.length - 1)] || 0;
    // Разломы из центра (50,50) к краям под разными углами — как в Minecraft
    for (let i = 0; i < lines; i++) {
      const ang = (i / Math.max(1, lines)) * Math.PI * 2 + stage * 0.7;
      const len = 42 + ((i * 13 + stage * 7) % 18); // длина до края/за край
      const ex = 50 + Math.cos(ang) * len;
      const ey = 50 + Math.sin(ang) * len;
      // изломанная трещина: центр -> середина со смещением -> конец
      const mx = 50 + Math.cos(ang + 0.35) * len * 0.55 + ((i * 7 + stage * 3) % 9 - 4);
      const my = 50 + Math.sin(ang + 0.35) * len * 0.55 + ((i * 5 + stage * 11) % 9 - 4);
      const pts = '50,50 ' + mx.toFixed(1) + ',' + my.toFixed(1) + ' ' + ex.toFixed(1) + ',' + ey.toFixed(1);
      parts += '<polyline points="' + pts + '" fill="none" stroke="rgba(0,0,0,.72)" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"/>';
      parts += '<polyline points="' + pts + '" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" transform="translate(1.4,1.4)"/>';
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

  // 10 стадий разрушения: 0 (целый) -> 9 (на грани слома), как destroy_stage в Minecraft
  function crackStage() {
    const p = damagePct();
    if (p <= 0) return 0;
    if (p >= 0.95) return 9;
    if (p >= 0.85) return 8;
    if (p >= 0.75) return 7;
    if (p >= 0.65) return 6;
    if (p >= 0.55) return 5;
    if (p >= 0.45) return 4;
    if (p >= 0.35) return 3;
    if (p >= 0.25) return 2;
    if (p >= 0.15) return 1;
    return 1;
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
  // Базовый урон кирки по её тиру (независим от руды)
  function pickDmg() {
    const tier = ctx.state.pickaxeTier || 1;
    return (ctx.PICKAXE_DMG && ctx.PICKAXE_DMG[tier]) || ctx.tapPower() || 1;
  }

  function hitDamage(L) {
    const st = ctx.state;
    const sharp = 1 + 0.2 * ((st.upgrades && st.upgrades.sharpness) || 0);
    const beacon = 1 + 0.2 * ((st.upgrades && st.upgrades.beacon) || 0);
    const boosts = ctx.getBoosts ? ctx.getBoosts() : {};
    let dmg = pickDmg() * sharp * beacon;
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

  // Пиксельные осколки с гравитацией (Web Animations API: разлёт + падение вниз)
  function spawnPixels(x, y, rainbowMode, count, burst) {
    const colors = ctx.league().px;
    const n = count || 12;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('div');
      p.className = 'pxp';
      const angle = Math.random() * Math.PI * 2;
      const speed = (burst ? 3.2 : 2.2) + Math.random() * (burst ? 3.4 : 2.2); // px/ms
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed - (burst ? 5.5 : 4); // начальный бросок вверх
      const size = burst ? 5 + Math.floor(Math.random() * 5) : 4 + Math.floor(Math.random() * 3);
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      p.style.width = p.style.height = size + 'px';
      p.style.background = rainbowMode
        ? 'hsl(' + Math.floor(Math.random() * 360) + ',100%,60%)'
        : colors[Math.floor(Math.random() * colors.length)];
      document.body.appendChild(p);
      // Траектория: горизонталь равномерно, вертикаль с гравитацией ~0.0035 px/ms^2
      const dur = burst ? 750 : 600;
      const frames = [];
      const steps = 7;
      for (let s = 0; s <= steps; s++) {
        const t = dur * s / steps;
        const gx = x + vx * t;
        const gy = y + vy * t + 0.0018 * t * t; // g ≈ 3.6 px/ms^2 в пересчёте
        frames.push({ transform: 'translate(' + (gx - x) + 'px,' + (gy - y) + 'px) scale(' + (1 - s / steps * 0.5) + ')', opacity: s === steps ? 0 : 1 });
      }
      if (p.animate) {
        p.animate(frames, { duration: dur, easing: 'linear' }).onfinish = () => p.remove();
      } else {
        p.style.animation = 'pxpFly .6s steps(6) forwards';
        setTimeout(() => p.remove(), 650);
      }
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
    const wasCrit = dmg > pickDmg();
    block.hp -= dmg;

    swingPickaxe();
    const cx = e && e.clientX ? e.clientX : window.innerWidth / 2;
    const cy = e && e.clientY ? e.clientY : window.innerHeight / 2;
    spawnPixels(cx, cy, rainbow.active, 5 + Math.floor(Math.random() * 4)); // 5–8 осколков за удар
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
      ctx.showToast('Выбит Эндер-пёрл из руды!');
      if (els.pearlsTop && ctx.pearlIcon) els.pearlsTop.innerHTML = ctx.pearlIcon(14) + ' <span>' + st.pearls + '</span>';
    }

    // Квестовые счётчики
    if (ctx.onBlockBroken) ctx.onBlockBroken({ rainbow: rainbow.active });

    ctx.earnOre(reward);
    // Финальный взрыв: 15–20 пиксельных осколков текстуры блока + всплывающая награда
    spawnPixels(x, y, rainbow.active, 15 + Math.floor(Math.random() * 6), true);
    if (els.oreBlock) {
      const r = els.oreBlock.getBoundingClientRect();
      spawnPixels(r.left + r.width / 2, r.top + r.height / 2, rainbow.active, 10, true);
    }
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
    els.pearlsTop = $('pearlsTop');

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
