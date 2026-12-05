/* ===== DiamondTap — пиксельный майнер ===== */
(function () {
  'use strict';

  // ---------- Telegram WebApp ----------
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) tg.setHeaderColor('#0b0d13');
    if (tg.setBackgroundColor) tg.setBackgroundColor('#0b0d13');
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    if (tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
  }

  // ---------- Данные игрока ----------
  const user = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user) || null;
  const playerId = user ? user.id : ('guest_' + Math.random().toString(36).slice(2, 10));
  const playerName = user ? (user.first_name || user.username || 'Шахтёр') : 'Шахтёр #1';
  const avatarLetter = (playerName || '?').trim().charAt(0).toUpperCase() || '?';

  const SAVE_KEY = 'minetap_save_v2';
  const SOUND_KEY = 'bytetap_sound';

  // ---------- Supabase ----------
  const SUPABASE_URL = 'https://tsmxqszekjcdfqmvhnhn.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_V4V6EEd5WSR6NA8XIJ4gjA_BPRp-ZnL';
  const BOT_USERNAME = 'MineTapApp_bot';
  const GUEST_ID_KEY = 'dt_guest_id';

  let sb = null;
  try {
    if (window.supabase && window.supabase.createClient) {
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
  } catch (e) { sb = null; }

  // Числовой Telegram ID; в браузере — тестовый ID из localStorage
  let tgId = null;
  if (user) {
    tgId = user.id;
  } else {
    try {
      tgId = parseInt(localStorage.getItem(GUEST_ID_KEY), 10);
      if (!tgId) {
        tgId = 999000000 + Math.floor(Math.random() * 999999);
        localStorage.setItem(GUEST_ID_KEY, String(tgId));
      }
    } catch (e) {
      tgId = 999999999;
    }
  }

  // ---------- Конфиг игры ----------
  const TAP_BASE = 1;

  // Иконки «Верстака» — официальные текстуры предметов Minecraft (assets/*.png)
  const UPGRADES = [
    { id: 'multitap', icon: 'diamond_pickaxe', title: 'Эффективность', baseCost: 50, growth: 1.6, max: 100 },
    { id: 'maxEnergy', icon: 'iron_chestplate', title: 'Прочность', baseCost: 120, growth: 1.6, max: 40 },
    { id: 'regen', icon: 'anvil', title: 'Починка', baseCost: 200, growth: 1.7, max: 20 },
    { id: 'gpu', icon: 'stone_pickaxe', title: 'Каменная кирка', baseCost: 1500, growth: 1.6, max: 50 },
    { id: 'dc', icon: 'chest_minecart', title: 'Вагонетка с сундуком', baseCost: 18000, growth: 1.6, max: 30 },
    { id: 'quantum', icon: 'beacon', title: 'Маяк', baseCost: 240000, growth: 1.6, max: 20 },
  ];

  // Доход пассивных структур за уровень (алмазов/сек).
  // Цена 1-го уровня / rate ≈ 6000 сек (~1.7 ч) пассивной добычи.
  const STRUCTURE_RATE = { gpu: 0.25, dc: 3, quantum: 40 };

  const TASKS = [
    {
      id: 'channel', icon: '📜', title: 'Вступи в гильдию',
      desc: 'Подпишись на канал DiamondTap',
      reward: 200, link: 'https://t.me/MineTapApp_bot', type: 'link'
    },
    {
      id: 'daily', icon: '📅', title: 'Ежедневная награда',
      desc: 'Заходи в шахту каждый день',
      reward: 100, link: null, type: 'instant', daily: true
    },
    {
      id: 'repost', icon: '🔁', title: 'Расскажи друзьям',
      desc: 'Поделись игрой в своём голосовом чате',
      reward: 350, link: 'https://t.me/share/url?url=' + encodeURIComponent('https://t.me/MineTapApp_bot'),
      type: 'share'
    },
  ];

  const INVITE_TIERS = [
    { count: 1, reward: 250 },
    { count: 5, reward: 1000 },
    { count: 10, reward: 2500 },
    { count: 25, reward: 8000 },
  ];

  const OFFLINE_CAP_SEC = 3 * 3600; // до 3 часов

  // ---------- Состояние ----------
  const state = {
    balance: 0,
    energy: 500,
    upgrades: {},
    tasksDone: {},
    referrals: 0,
    lastSeen: Date.now(),
    totalTaps: 0,
  };

  let soundOn = true;
  try { soundOn = localStorage.getItem(SOUND_KEY) !== '0'; } catch (e) {}

  // ---------- Web Audio: пиксельный звук удара ----------
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }
  function playPick() {
    if (!soundOn || !audioCtx) return;
    const t = audioCtx.currentTime;
    const sr = audioCtx.sampleRate;

    function noiseBurst(time, dur, filterType, freq, q, gain, decayPow) {
      const len = Math.floor(sr * dur);
      const buf = audioCtx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decayPow);
      }
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      const f = audioCtx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = audioCtx.createGain();
      g.gain.setValueAtTime(gain, time);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
      src.connect(f); f.connect(g); g.connect(audioCtx.destination);
      src.start(time);
    }

    // 1) Удар кирки по камню: среднечастотный «треск»
    noiseBurst(t, 0.11, 'bandpass', 1400 + Math.random() * 900, 1.2, 0.5, 2.2);
    // 2) Хруст осколков: короткий высокочастотный слой
    noiseBurst(t + 0.005, 0.07, 'highpass', 3200, 0.8, 0.28, 3);
    // 3) Низкий «тупой» удар (масса кирки)
    noiseBurst(t, 0.09, 'lowpass', 300, 0.7, 0.4, 2.5);

    // 4) Синусоидальный «туп» тела инструмента
    const o = audioCtx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(140 + Math.random() * 50, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.08);
    const g2 = audioCtx.createGain();
    g2.gain.setValueAtTime(0.22, t);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g2); g2.connect(audioCtx.destination);
    o.start(t); o.stop(t + 0.11);

    // 5) Бриллиантовый «дзинь» — только иногда, как находка алмаза
    if (Math.random() < 0.35) {
      const dt = 0.02 + Math.random() * 0.03;
      const d = audioCtx.createOscillator();
      d.type = 'sine';
      d.frequency.setValueAtTime(1900 + Math.random() * 700, t + dt);
      const dg = audioCtx.createGain();
      dg.gain.setValueAtTime(0.0001, t + dt);
      dg.gain.exponentialRampToValueAtTime(0.07, t + dt + 0.008);
      dg.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.22);
      d.connect(dg); dg.connect(audioCtx.destination);
      d.start(t + dt); d.stop(t + dt + 0.25);
    }
  }

  // ---------- Утилиты ----------
  const $ = (id) => document.getElementById(id);

  function fmt(n) {
    n = Number(n) || 0;
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(1) + 'K';
    return Math.floor(n).toLocaleString('ru-RU');
  }

  function upgradeLevel(id) { return state.upgrades[id] || 0; }
  function upgradeCost(def) {
    return Math.floor(def.baseCost * Math.pow(def.growth, upgradeLevel(def.id)));
  }

  function tapPower() { return TAP_BASE + upgradeLevel('multitap'); }
  function maxEnergy() { return 500 + upgradeLevel('maxEnergy') * 100; }
  function regenPerSec() { return 1 + upgradeLevel('regen'); }

  function passivePerSec() {
    let sum = 0;
    for (const id in STRUCTURE_RATE) sum += STRUCTURE_RATE[id] * upgradeLevel(id);
    return sum;
  }
  function passivePerHour() { return passivePerSec() * 3600; }

  function todayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function isTaskDone(task) {
    if (task.daily) return state.tasksDone['daily_' + todayKey()] === true;
    return !!state.tasksDone[task.id];
  }

  function save() {
    state.lastSeen = Date.now();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
      localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0');
    } catch (e) {}
    scheduleDbSave();
  }

  // ---------- Облачная синхронизация ----------
  let dbTimer = null;

  function playerPayload() {
    return {
      tg_id: tgId,
      username: user ? (user.username || null) : null,
      first_name: user ? (user.first_name || null) : null,
      balance: Math.floor(state.balance),
      energy: Math.floor(state.energy),
      max_energy: maxEnergy(),
      tap_power: tapPower(),
      regen_rate: regenPerSec(),
      passive_income: Math.round(passivePerSec()),
      upgrades: state.upgrades,
      completed_tasks: state.tasksDone,
      last_seen: new Date().toISOString(),
    };
  }

  async function dbUpsert() {
    if (!sb || tgId == null) return;
    try {
      const { error } = await sb.from('players').upsert(playerPayload(), { onConflict: 'tg_id' });
      if (error) console.warn('[supabase] upsert:', error.message);
    } catch (e) { console.warn('[supabase] upsert failed', e); }
  }

  function scheduleDbSave() {
    if (!sb || tgId == null) return;
    if (dbTimer) clearTimeout(dbTimer);
    dbTimer = setTimeout(() => { dbTimer = null; dbUpsert(); }, 2500);
  }

  // Загрузка/создание профиля в облаке + рефералка + офлайн-доход по last_seen
  async function initCloud() {
    if (!sb || tgId == null) return;
    try {
      const { data, error } = await sb.from('players').select('*').eq('tg_id', tgId).maybeSingle();
      if (error) { console.warn('[supabase] load:', error.message); return; }

      if (!data) {
        // Сначала создаём строку игрока — register_referral требует её существования
        const { error: insErr } = await sb.from('players').insert(playerPayload());
        if (insErr) { console.warn('[supabase] insert:', insErr.message); return; }

        // Новый игрок: регистрируем реферала (начисляет бонусы на сервере)
        try {
          const sp = tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param;
          if (sp && sp.indexOf('ref_') === 0) {
            const refId = parseInt(sp.slice(4), 10);
            if (refId && refId !== tgId) {
              const { error: rpcErr } = await sb.rpc('register_referral', { new_user_id: tgId, referrer_id: refId });
              if (rpcErr) console.warn('[supabase] register_referral:', rpcErr.message);
            }
          }
        } catch (e) {}
        return;
      }

      // Облако — источник истины
      if (typeof data.balance === 'number') state.balance = data.balance;
      if (typeof data.energy === 'number') state.energy = data.energy;
      if (data.upgrades && typeof data.upgrades === 'object') state.upgrades = data.upgrades;
      if (data.completed_tasks && typeof data.completed_tasks === 'object' && !Array.isArray(data.completed_tasks)) state.tasksDone = data.completed_tasks;
      if (typeof data.referrals_count === 'number') state.referrals = data.referrals_count;
      if (data.last_seen) state.lastSeen = new Date(data.last_seen).getTime();
    } catch (e) { console.warn('[supabase] init failed', e); }
  }

  async function refreshReferrals() {
    if (!sb || tgId == null) return;
    try {
      const { data } = await sb.from('players').select('referrals_count').eq('tg_id', tgId).maybeSingle();
      if (data && typeof data.referrals_count === 'number' && data.referrals_count !== state.referrals) {
        state.referrals = data.referrals_count;
        renderFriends();
      }
    } catch (e) {}
  }

  function load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const data = JSON.parse(raw);
        Object.assign(state, {
          balance: data.balance || 0,
          energy: data.energy !== undefined ? data.energy : 500,
          upgrades: data.upgrades || {},
          tasksDone: data.tasksDone || {},
          referrals: data.referrals || 0,
          lastSeen: data.lastSeen || Date.now(),
          totalTaps: data.totalTaps || 0,
        });
      }
    } catch (e) {}
  }

  // ---------- Пиксельная руда алмазов (16x16) ----------
  function buildOre() {
    const S = 16;
    const basePalette = ['#23272e', '#1c2027', '#2b3038', '#20242c', '#2e3440', '#262b33'];
    const fleckPalette = ['#3a414c', '#454c58', '#323845'];
    let rects = '';

    const hash = (x, y) => (x * 31 + y * 17 + x * y * 7) % 13;

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const h = hash(x, y);
        let c = basePalette[h % basePalette.length];
        if (h % 9 === 0) c = fleckPalette[h % fleckPalette.length];
        rects += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + c + '"/>';
      }
    }

    // Кластеры алмазной руды
    const clusters = [
      { cx: 4.5, cy: 5, r: 2.6 },
      { cx: 11, cy: 10.5, r: 2.9 },
      { cx: 9.5, cy: 3, r: 1.6 },
    ];
    const seen = new Set();
    for (const cl of clusters) {
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const dx = x + 0.5 - cl.cx, dy = y + 0.5 - cl.cy;
          if (dx * dx + dy * dy <= cl.r * cl.r && !seen.has(x + ',' + y)) {
            seen.add(x + ',' + y);
            const facet = dx + dy; // верх-лево светлее
            let c;
            if (facet < -1) c = '#c8fbff';
            else if (facet < 1) c = '#00ffff';
            else if (facet < 2.2) c = '#3ce6e6';
            else c = '#1899a3';
            rects += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + c + '"/>';
          }
        }
      }
    }
    $('oreSvg').innerHTML = rects;
  }

  // ---------- UI: шапка и статистика ----------
  function renderHeader() {
    $('userName').textContent = playerName;
    $('avatar').textContent = avatarLetter;
    $('balanceTop').textContent = fmt(state.balance);
    $('balanceMain').textContent = fmt(state.balance) + ' 💎';
    $('passiveRate').textContent = '+' + fmt(passivePerHour()) + ' 💎';
    $('energySub').textContent = 'Восстановление: +' + regenPerSec() + ' / сек';
    $('btnSound').textContent = soundOn ? '🔊' : '🔇';
  }

  function renderEnergy() {
    const max = maxEnergy();
    if (state.energy > max) state.energy = max;
    $('energyText').textContent = fmt(state.energy) + ' / ' + fmt(max);
    $('energyFill').style.width = Math.max(0, Math.min(100, (state.energy / max) * 100)) + '%';
  }

  // ---------- Добыча: клик по руде ----------
  const oreBlock = $('oreBlock');
  let tiltRAF = null;

  oreBlock.addEventListener('pointerdown', (e) => {
    ensureAudio();
    playPick();

    if (state.energy < 1) {
      oreBlock.style.animation = 'none';
      oreBlock.offsetHeight;
      oreBlock.style.animation = '';
      return;
    }

    const power = tapPower();
    state.balance += power;
    state.energy = Math.max(0, state.energy - 1);
    state.totalTaps++;

    // Наклон блока к точке касания + сжатие
    const rect = oreBlock.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = (e.clientX - cx) / (rect.width / 2);
    const dy = (e.clientY - cy) / (rect.height / 2);
    oreBlock.style.transform = 'perspective(900px) rotateX(' + (-dy * 14) + 'deg) rotateY(' + (dx * 16) + 'deg) scale(0.88)';

    if (tiltRAF) cancelAnimationFrame(tiltRAF);
    tiltRAF = requestAnimationFrame(() => { oreBlock.style.transform = ''; });

    // Пиксельные частицы алмаза и камня
    spawnPixels(e.clientX, e.clientY);
    // Вылетающая цифра
    spawnFloat(e.clientX, e.clientY, '+' + fmt(power) + ' 💎');

    if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');

    scheduleDbSave();
    renderHeader();
    renderEnergy();
  });

  function spawnFloat(x, y, text) {
    const el = document.createElement('div');
    el.className = 'float-num';
    el.textContent = text;
    el.style.left = x + 'px';
    el.style.top = (y - 36) + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  const PX_COLORS = ['#00ffff', '#3ce6e6', '#bffbff', '#3a414c', '#5a6270', '#ffd166'];
  function spawnPixels(x, y) {
    for (let i = 0; i < 12; i++) {
      const p = document.createElement('div');
      p.className = 'pxp';
      const angle = Math.random() * Math.PI * 2;
      const dist = 35 + Math.random() * 70;
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      p.style.width = p.style.height = (4 + Math.floor(Math.random() * 3)) + 'px';
      p.style.background = PX_COLORS[Math.floor(Math.random() * PX_COLORS.length)];
      p.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
      p.style.setProperty('--dy', (Math.sin(angle) * dist - 40) + 'px');
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 600);
    }
  }

  // ---------- Верстак: улучшения ----------
  function renderUpgrades() {
    const list = $('upgradesList');
    list.innerHTML = '';
    for (const def of UPGRADES) {
      const lvl = upgradeLevel(def.id);
      const cost = upgradeCost(def);
      const maxed = lvl >= def.max;
      const canBuy = !maxed && state.balance >= cost;

      let desc;
      if (def.id === 'multitap') desc = 'Алмазов за удар: ' + tapPower();
      else if (def.id === 'maxEnergy') desc = 'Макс. прочность: ' + fmt(maxEnergy());
      else if (def.id === 'regen') desc = 'Регенерация: +' + regenPerSec() + ' / сек';
      else desc = '+' + (STRUCTURE_RATE[def.id] * (lvl + 1)).toFixed(1).replace(/\.0$/, '') + ' алмазов/сек';

      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="card-icon"><img class="mc-item" src="assets/' + def.icon + '.png" alt=""></div>' +
        '<div class="card-info">' +
          '<div class="card-title">' + def.title + '</div>' +
          '<div class="card-desc">' + desc + '</div>' +
          '<span class="card-level">УР. ' + lvl + (maxed ? ' • MAX' : '') + '</span>' +
        '</div>' +
        '<button class="btn buy-btn" ' + (maxed ? 'disabled' : '') + '>' +
          (maxed ? 'MAX' : '💎 ' + fmt(cost)) +
        '</button>';

      const btn = card.querySelector('.buy-btn');
      btn.addEventListener('click', () => {
        if (maxed) return;
        const c = upgradeCost(def);
        if (state.balance < c) {
          btn.style.animation = 'shake 0.3s';
          setTimeout(() => { btn.style.animation = ''; }, 320);
          return;
        }
        state.balance -= c;
        state.upgrades[def.id] = lvl + 1;
        if (state.energy > maxEnergy()) state.energy = maxEnergy();
        if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
        save();
        renderAll();
      });
      list.appendChild(card);
    }
  }

  // ---------- Квесты ----------
  function renderTasks() {
    const list = $('tasksList');
    list.innerHTML = '';
    let pending = 0;

    for (const task of TASKS) {
      const done = isTaskDone(task);
      if (!done) pending++;

      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="card-icon" style="font-size:22px">' + task.icon + '</div>' +
        '<div class="card-info">' +
          '<div class="card-title">' + task.title + '</div>' +
          '<div class="card-desc">' + task.desc + '</div>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">' +
          '<span class="task-reward">+💎' + task.reward + '</span>' +
          (done
            ? '<span class="task-done">✓ ГОТОВО</span>'
            : '<button class="btn buy-btn">ВЗЯТЬ</button>') +
        '</div>';

      if (!done) {
        card.querySelector('button').addEventListener('click', () => doTask(task));
      }
      list.appendChild(card);
    }

    const badge = $('taskBadge');
    if (pending > 0) { badge.textContent = pending; badge.classList.remove('hidden'); }
    else badge.classList.add('hidden');
  }

  function doTask(task) {
    if (task.type === 'instant') {
      state.balance += task.reward;
      if (task.daily) state.tasksDone['daily_' + todayKey()] = true;
      else state.tasksDone[task.id] = Date.now();
      if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
      save();
      renderAll();
      return;
    }

    if (tg && tg.openTelegramLink) tg.openTelegramLink(task.link);
    else window.open(task.link, '_blank');

    setTimeout(() => {
      if (isTaskDone(task)) return;
      state.balance += task.reward;
      state.tasksDone[task.id] = Date.now();
      if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
      save();
      renderAll();
    }, 4000);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- Топ-10 шахтёров ----------
  const LB_MEDALS = ['🥇', '🥈', '🥉'];

  async function loadLeaderboard() {
    const list = $('leaderboardList');
    if (!list) return;
    if (!sb) {
      list.innerHTML = '<div class="card"><div class="card-info"><div class="card-desc">Облако недоступно</div></div></div>';
      return;
    }
    list.innerHTML = '<div class="card"><div class="card-info"><div class="card-desc">Загрузка...</div></div></div>';
    try {
      const { data, error } = await sb.from('players')
        .select('tg_id, first_name, username, balance')
        .gt('balance', 0)
        .order('balance', { ascending: false })
        .limit(10);
      if (error) {
        console.error('[supabase] leaderboard:', error);
        throw error;
      }

      list.innerHTML = '';
      if (!data || !data.length) {
        list.innerHTML = '<div class="card"><div class="card-info"><div class="card-desc">Пока нет шахтёров — стань первым!</div></div></div>';
        return;
      }

      data.forEach((p, i) => {
        const name = p.first_name
          || (p.username ? '@' + p.username : 'Шахтёр #' + String(p.tg_id).slice(-4));
        const rank = i < 3 ? LB_MEDALS[i] : '#' + (i + 1);
        const card = document.createElement('div');
        card.className = 'card lb-row' + (p.tg_id === tgId ? ' me' : '');
        card.innerHTML =
          '<div class="lb-rank r' + (i < 3 ? (i + 1) : 'n') + '">' + rank + '</div>' +
          '<div class="lb-name">' + escapeHtml(name) + '</div>' +
          '<div class="lb-score">' + fmt(p.balance) + ' 💎</div>';
        list.appendChild(card);
      });
    } catch (e) {
      console.error('[supabase] leaderboard failed', e);
      list.innerHTML = '<div class="card"><div class="card-info"><div class="card-desc">Не удалось загрузить топ</div></div></div>';
    }
  }

  // ---------- Игроки (рефералка) ----------
  function renderFriends() {
    $('refLink').textContent = 'https://t.me/' + BOT_USERNAME + '?startapp=ref_' + tgId;
    refreshReferrals();
    loadLeaderboard();

    const list = $('inviteList');
    list.innerHTML = '';
    for (const tier of INVITE_TIERS) {
      const claimed = state.tasksDone['invite_' + tier.count] === true;
      const reached = state.referrals >= tier.count;
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="card-icon" style="font-size:22px">🎁</div>' +
        '<div class="card-info">' +
          '<div class="card-title">' + tier.count + ' ДРУЗЕЙ</div>' +
          '<div class="card-desc">Награда за ' + tier.count + ' приглашённых шахтёров</div>' +
          '<span class="card-level">+💎' + fmt(tier.reward) + '</span>' +
        '</div>' +
        (claimed
          ? '<span class="task-done">✓</span>'
          : '<button class="btn buy-btn" ' + (reached ? '' : 'disabled') + '>' + (reached ? 'ЗАБРАТЬ' : tier.count + ' ШТ') + '</button>');

      const btn = card.querySelector('button');
      if (btn && reached && !claimed) {
        btn.addEventListener('click', () => {
          state.balance += tier.reward;
          state.tasksDone['invite_' + tier.count] = true;
          if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
          save();
          renderAll();
        });
      }
      list.appendChild(card);
    }
  }

  function setupFriends() {
    $('btnCopyRef').addEventListener('click', async () => {
      const link = $('refLink').textContent;
      try {
        await navigator.clipboard.writeText(link);
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = link;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred('success');
      $('btnCopyRef').textContent = '✓ КОПИЯ';
      setTimeout(() => { $('btnCopyRef').textContent = '📋 Копировать'; }, 1500);
    });

    $('btnInvite').addEventListener('click', () => {
      const link = $('refLink').textContent;
      const text = 'Копай алмазы со мной в DiamondTap!';
      if (tg && tg.shareURL) tg.shareURL(link, text);
      else if (navigator.share) navigator.share({ title: 'DiamondTap', text, url: link }).catch(() => {});
      else window.open('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text), '_blank');
    });

    $('btnRefreshLb').addEventListener('click', () => {
      loadLeaderboard();
      if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
    });
  }

  // ---------- Офлайн-доход ----------
  function applyOfflineEarnings() {
    const elapsed = Math.min((Date.now() - state.lastSeen) / 1000, OFFLINE_CAP_SEC);
    const rate = passivePerSec();
    if (elapsed < 60 || rate <= 0) { state.lastSeen = Date.now(); return; }

    const gain = Math.floor(rate * elapsed);
    if (gain < 1) { state.lastSeen = Date.now(); return; }

    state.balance += gain;
    const mins = Math.floor(elapsed / 60);
    $('offlineAmount').textContent = '+' + fmt(gain) + ' 💎';
    $('offlineTime').textContent = 'За ' + (mins >= 60 ? Math.floor(mins / 60) + ' ч ' + (mins % 60) + ' мин' : mins + ' мин');
    $('offlineModal').classList.remove('hidden');

    $('btnOfflineOk').onclick = () => {
      $('offlineModal').classList.add('hidden');
      save();
      renderAll();
    };
  }

  // ---------- Навигация ----------
  function setupNav() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
        $('screen-' + btn.dataset.screen).classList.add('active');
        if (btn.dataset.screen === 'upgrades') renderUpgrades();
        if (btn.dataset.screen === 'tasks') renderTasks();
        if (btn.dataset.screen === 'friends') renderFriends();
        if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
      });
    });
  }

  // ---------- Звук ----------
  function setupSound() {
    $('btnSound').addEventListener('click', () => {
      soundOn = !soundOn;
      if (soundOn) { ensureAudio(); playPick(); }
      renderHeader();
      save();
    });
  }

  // ---------- Игровой цикл ----------
  let lastTick = Date.now();
  let lastSave = Date.now();

  function gameLoop() {
    const now = Date.now();
    const dt = (now - lastTick) / 1000;
    lastTick = now;

    const rate = passivePerSec();
    if (rate > 0) state.balance += rate * dt;

    const regen = regenPerSec();
    const max = maxEnergy();
    if (state.energy < max) state.energy = Math.min(max, state.energy + regen * dt);

    renderHeader();
    renderEnergy();

    if (now - lastSave > 5000) {
      lastSave = now;
      save();
    }
    requestAnimationFrame(gameLoop);
  }

  window.addEventListener('beforeunload', () => { save(); dbUpsert(); });
  window.addEventListener('pagehide', () => { save(); dbUpsert(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { save(); dbUpsert(); }
    else state.lastSeen = Date.now();
  });

  // ---------- Старт ----------
  function renderAll() {
    renderHeader();
    renderEnergy();
    renderUpgrades();
    renderTasks();
    renderFriends();
  }

  load();
  buildOre();
  setupNav();
  setupFriends();
  setupSound();

  // Ждём профиль из облака (макс. 8 сек), затем офлайн-доход и старт
  Promise.race([initCloud(), new Promise((r) => setTimeout(r, 8000))]).then(() => {
    applyOfflineEarnings();
    renderAll();
    requestAnimationFrame(gameLoop);
  });
})();
