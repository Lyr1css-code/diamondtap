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
  const REQUIRED_CHANNEL = { enabled: true, username: '@MineTapChannel', url: 'https://t.me/MineTapChannel' };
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
    { id: 'regen', icon: 'anvil', title: 'Починка', baseCost: 200, growth: 1.7, max: 5 },
    { id: 'gpu', icon: 'stone_pickaxe', title: 'Каменная кирка', baseCost: 1500, growth: 1.6, max: 50 },
    { id: 'dc', icon: 'chest_minecart', title: 'Вагонетка с сундуком', baseCost: 18000, growth: 1.6, max: 30 },
    { id: 'quantum', icon: 'beacon', title: 'Маяк', baseCost: 240000, growth: 1.6, max: 20 },
  ];

  // Доход пассивных структур за уровень (алмазов/сек).
  // Цена 1-го уровня / rate ≈ 6000 сек (~1.7 ч) пассивной добычи.
  const STRUCTURE_RATE = { gpu: 0.25, dc: 3, quantum: 40 };

  // ---------- Лиги руды (прогрессия по балансу) ----------
  const LEAGUES = [
    { min: 0,      name: 'Угольная лига',   short: 'Уголь',     ore: 'assets/ores/coal_ore.png',          item: 'assets/items/coal.png',          mined: 'Добыто угля',     click: 'Уголь за клик',     sec: 'Угля в сек.',     px: ['#2b2b2b', '#4a4a4a', '#8a8a8a', '#1a1a1a', '#6e6e6e', '#c8c8c8'] },
    { min: 1000,   name: 'Медная лига',     short: 'Медь',      ore: 'assets/ores/copper_ore.png',        item: 'assets/items/copper_ingot.png',   mined: 'Добыто меди',     click: 'Медь за клик',     sec: 'Меди в сек.',     px: ['#c87533', '#e8955a', '#f0b080', '#8a4a1f', '#6e3a18', '#d08040'] },
    { min: 5000,   name: 'Железная лига',   short: 'Железо',    ore: 'assets/ores/iron_ore.png',          item: 'assets/items/iron_ingot.png',     mined: 'Добыто железа',   click: 'Железо за клик',   sec: 'Железа в сек.',   px: ['#d8d8d8', '#f0f0f0', '#a0a0a0', '#787878', '#c0c0c0', '#909090'] },
    { min: 25000,  name: 'Золотая лига',    short: 'Золото',    ore: 'assets/ores/gold_ore.png',          item: 'assets/items/gold_ingot.png',     mined: 'Добыто золота',   click: 'Золото за клик',   sec: 'Золота в сек.',   px: ['#ffd166', '#ffe9a8', '#d4a017', '#a8740f', '#b8860b', '#8a5a1f'] },
    { min: 100000, name: 'Алмазная лига',   short: 'Алмаз',     ore: 'assets/ores/diamond_ore.png',       item: 'assets/items/diamond.png',        mined: 'Добыто алмазов',  click: 'Алмазы за клик',   sec: 'Алмазов в сек.',  px: ['#00ffff', '#3ce6e6', '#bffbff', '#1899a3', '#0e666d', '#7df9ff'] },
    { min: 500000, name: 'Незеритовая лига', short: 'Незерит',  ore: 'assets/ores/ancient_debris.png',    item: 'assets/items/netherite_ingot.png', mined: 'Добыто незерита', click: 'Незерит за клик',  sec: 'Незерита в сек.',  px: ['#3a3f4a', '#585e6e', '#22262e', '#7a8296', '#1a1d24', '#4a5160'] },
  ];

  function leagueIndexAt(v) {
    v = Number(v) || 0; // NaN/строки/undefined → 0, всегда валидная лига
    let idx = 0;
    for (let i = 0; i < LEAGUES.length; i++) {
      if (v >= LEAGUES[i].min) idx = i;
    }
    return idx;
  }
  function leagueIndex() { return leagueIndexAt(state.balance); }
  function leagueFromBalance(v) { return LEAGUES[leagueIndexAt(v)]; }
  function curLeague() { return LEAGUES[leagueIndex()]; }
  function curItem() { return '<img class="inline-icon" src="' + curLeague().item + '" alt="">'; }

  const TASKS = [
    {
      id: 'channel', icon: '📜', title: 'Вступи в гильдию',
      desc: 'Подпишись на канал DiamondTap',
      reward: 200, link: 'https://t.me/MineTapApp_bot', type: 'link'
    },
    {
      id: 'daily', icon: '🎁', title: 'Ежедневная награда',
      desc: 'Серия дней — награда растёт',
      reward: 0, link: null, type: 'instant', daily: true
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
    daily: { lastClaim: 0, streak: 0 }, // lastClaim — ms epoch, источник истины: Supabase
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
  function regenPerSec() { return Math.max(1, Math.min(5, upgradeLevel('regen'))); }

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
  // ---------- Ежедневный бонус (серия дней, серверный кулдаун 24ч) ----------
  const DAILY_REWARDS = [250, 500, 1000, 2000, 3500];
  const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;
  const DAILY_STREAK_WINDOW_MS = 36 * 60 * 60 * 1000; // стрик живёт, если клеймить не реже чем раз в 36ч

  function dailyInfo() {
    const last = state.daily.lastClaim || 0;
    const now = Date.now();
    const streak = state.daily.streak || 0;
    const nextStreak = (last && now - last < DAILY_STREAK_WINDOW_MS) ? streak + 1 : 1;
    const reward = DAILY_REWARDS[Math.min(nextStreak, 5) - 1];
    const locked = !!(last && now < last + DAILY_COOLDOWN_MS);
    return { locked, nextClaimAt: last ? last + DAILY_COOLDOWN_MS : 0, streak, nextStreak, reward };
  }
  function dailyDesc() {
    const d = dailyInfo();
    return 'День ' + d.nextStreak + ' серии • +' + d.reward;
  }
  function isTaskDone(task) {
    if (task.daily) return dailyInfo().locked;
    return !!state.tasksDone[task.id];
  }

  function fmtCountdown(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    const p = (x) => (x < 10 ? '0' : '') + x;
    return p(h) + ':' + p(m) + ':' + p(ss);
  }

  function updateDailyTimer() {
    const t = $('dailyTimer');
    if (!t) return;
    const d = dailyInfo();
    if (!d.locked) { renderTasks(); return; }
    t.textContent = fmtCountdown(d.nextClaimAt - Date.now());
  }
  setInterval(updateDailyTimer, 1000);

  function showToast(msg) {
    let t = $('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._hideTimer);
    t._hideTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function notifyDaily(reward, streak) {
    const msg = '🎁 Получено +' + fmt(reward) + ' за День ' + streak + '!';
    if (tg && tg.showPopup) tg.showPopup({ message: msg });
    else showToast(msg);
  }

  let dailyBusy = false;
  let dailyRpcMissing = false;
  async function claimDaily(btn) {
    const info = dailyInfo();
    if (info.locked || dailyBusy) return;
    if (btn) btn.disabled = true;
    dailyBusy = true;
    try {
      if (sb && tgId != null && !dailyRpcMissing) {
        const { data, error } = await sb.rpc('claim_daily_reward', { p_user_id: tgId });
        // RPC ещё не развёрнута — проваливаемся в локальный кулдаун ниже
        if (error && (error.code === 'PGRST202' || /could not find/i.test(error.message || ''))) {
          dailyRpcMissing = true;
        } else if (error) {
          throw error;
        } else if (data && data.ok) {
          if (typeof data.new_balance === 'number') state.balance = data.new_balance;
          state.daily.streak = data.streak || info.nextStreak;
          state.daily.lastClaim = Date.now();
          logLocalTx('daily', 'Ежедневная награда — День ' + state.daily.streak, data.reward || info.reward);
          save();
          renderAll();
          notifyDaily(data.reward || info.reward, state.daily.streak);
          return;
        } else if (data && data.next_claim_at) {
          state.daily.lastClaim = new Date(data.next_claim_at).getTime() - DAILY_COOLDOWN_MS;
          if (typeof data.streak === 'number') state.daily.streak = data.streak;
          renderAll();
          showToast(data.error || 'Награда уже получена — подожди');
          return;
        } else {
          showToast((data && data.error) || 'Не удалось получить награду');
          if (btn) btn.disabled = false;
          return;
        }
      }
      // Офлайн-режим (нет Supabase): локальный кулдаун 24ч
      state.balance += info.reward;
      state.daily.streak = info.nextStreak;
      state.daily.lastClaim = Date.now();
      logLocalTx('daily', 'Ежедневная награда — День ' + info.nextStreak, info.reward);
      save();
      renderAll();
      notifyDaily(info.reward, info.nextStreak);
    } catch (e) {
      console.error('[daily] claim failed', e);
      showToast('Ошибка сервера — попробуй позже');
      if (btn) btn.disabled = false;
    } finally {
      dailyBusy = false;
    }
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
      photo_url: user ? (user.photo_url || null) : null,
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
      // Сервер мог начислить баланс сам (рефералка, чек, перевод, дейли) —
      // если в базе больше, чем локально, принимаем серверное значение,
      // иначе наш upsert затрёт чужое начисление
      const { data: remote } = await sb.from('players').select('balance').eq('tg_id', tgId).maybeSingle();
      if (remote && typeof remote.balance === 'number' && remote.balance > state.balance) {
        state.balance = remote.balance;
      }
      const payload = playerPayload();
      let { error } = await sb.from('players').upsert(payload, { onConflict: 'tg_id' });
      if (error && payload.photo_url !== undefined) {
        // Колонки photo_url может не быть — повторяем без неё
        delete payload.photo_url;
        ({ error } = await sb.from('players').upsert(payload, { onConflict: 'tg_id' }));
      }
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
        // Создаём строку игрока
        const payload = playerPayload();
        let { error: insErr } = await sb.from('players').insert(payload);
        if (insErr && payload.photo_url !== undefined) {
          delete payload.photo_url;
          ({ error: insErr } = await sb.from('players').insert(payload));
        }
        if (insErr) { console.warn('[supabase] insert:', insErr.message); return; }

        // Рефералка: start_param вида ref_<id>. Бот может делать то же —
        // RPC идемпотентен (referred_by is null), повторный вызов — no-op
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
      if ((state.upgrades.regen || 0) > 5) state.upgrades.regen = 5; // кап регенерации
      if (typeof data.referrals_count === 'number') state.referrals = data.referrals_count;
      if (data.last_seen) state.lastSeen = new Date(data.last_seen).getTime();
      // Серверный дейли-статус (колонки могут отсутствовать — тогда остаётся локальный)
      if (data.last_daily_claim) state.daily.lastClaim = new Date(data.last_daily_claim).getTime();
      if (typeof data.daily_streak === 'number') state.daily.streak = data.daily_streak;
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
          daily: data.daily || { lastClaim: 0, streak: 0 },
        });
        if ((state.upgrades.regen || 0) > 5) state.upgrades.regen = 5;
        // Миграция старого локального дейли-ключа: если сегодня уже забирали — блокируем на 24ч
        if (!state.daily.lastClaim) {
          try {
            const dd = JSON.parse(localStorage.getItem('dt_daily_bonus'));
            if (dd && dd.last === todayKey()) {
              state.daily = { lastClaim: Date.now(), streak: dd.streak || 1 };
            }
          } catch (e) {}
        }
      }
    } catch (e) {}
  }

  // ---------- Лига: блок руды, иконка валюты, прогресс ----------
  const lgCache = { idx: -1, fill: '', name: '', next: '', info: '' };

  function fmtRate(n) {
    const r = Math.round(n * 100) / 100;
    return r >= 1000 ? fmt(r) : String(r);
  }

  function renderLeague() {
    const idx = leagueIndex();
    const L = LEAGUES[idx];
    const next = LEAGUES[idx + 1];

    if (lgCache.idx !== idx) {
      lgCache.idx = idx;
      $('oreImg').src = L.ore;
      $('curIconTop').src = L.item;
      $('balanceLabel').textContent = L.mined;
    }

    const fill = next
      ? Math.min(100, Math.max(0, ((state.balance - L.min) / (next.min - L.min)) * 100))
      : 100;
    const fillStr = fill.toFixed(1);
    if (lgCache.fill !== fillStr) { lgCache.fill = fillStr; $('leagueFill').style.width = fillStr + '%'; }

    const nameStr = L.name;
    if (lgCache.name !== nameStr) { lgCache.name = nameStr; $('leagueName').textContent = nameStr; }

    const nextStr = next ? ('до ' + next.short + ': ' + fmt(next.min - state.balance)) : 'МАКС. ЛИГА';
    if (lgCache.next !== nextStr) { lgCache.next = nextStr; $('leagueNext').textContent = nextStr; }

    const infoStr = L.click + ': +' + tapPower() + ' • ' + L.sec + ': +' + fmtRate(passivePerSec());
    if (lgCache.info !== infoStr) {
      lgCache.info = infoStr;
      $('tapInfo').innerHTML = '<img class="inline-icon" src="' + L.item + '"> ' + infoStr;
    }
  }

  // ---------- UI: шапка и статистика ----------
  function renderHeader() {
    $('userName').textContent = playerName;
    $('avatarLetter').textContent = avatarLetter;
    const photo = user && user.photo_url;
    if (photo) {
      const img = $('avatarImg');
      if (img.getAttribute('src') !== photo) {
        img.src = photo;
        img.classList.remove('hidden');
        img.onerror = () => img.classList.add('hidden');
      }
    }
    $('balanceTop').textContent = fmt(state.balance);
    $('balanceMain').innerHTML = fmt(state.balance) + ' ' + curItem();
    $('passiveRate').innerHTML = '+' + fmt(passivePerHour()) + ' ' + curItem() + ' / час';
    $('energySub').textContent = 'Восстановление: +' + regenPerSec() + ' / сек';
    $('btnSound').textContent = soundOn ? '🔊' : '🔇';
    renderLeague();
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

    // Пиксельные частицы ресурса и камня
    spawnPixels(e.clientX, e.clientY);
    // Вылетающая цифра
    spawnFloat(e.clientX, e.clientY, '+' + fmt(power) + ' ' + curItem());

    if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');

    scheduleDbSave();
    renderHeader();
    renderEnergy();
  });

  function spawnFloat(x, y, text) {
    const el = document.createElement('div');
    el.className = 'float-num';
    el.innerHTML = text;
    el.style.left = x + 'px';
    el.style.top = (y - 36) + 'px';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 950);
  }

  function spawnPixels(x, y) {
    const colors = curLeague().px;
    for (let i = 0; i < 12; i++) {
      const p = document.createElement('div');
      p.className = 'pxp';
      const angle = Math.random() * Math.PI * 2;
      const dist = 35 + Math.random() * 70;
      p.style.left = x + 'px';
      p.style.top = y + 'px';
      p.style.width = p.style.height = (4 + Math.floor(Math.random() * 3)) + 'px';
      p.style.background = colors[Math.floor(Math.random() * colors.length)];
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
          (maxed ? 'MAX' : curItem() + ' ' + fmt(cost)) +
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
        logLocalTx('upgrade', 'Улучшение: ' + def.title + ' → ур. ' + (lvl + 1), -c);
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

      const dinfo = task.daily ? dailyInfo() : null;
      const rew = task.daily ? dinfo.reward : task.reward;
      const dsc = task.daily ? dailyDesc() : task.desc;

      let actionHtml;
      if (task.daily) {
        actionHtml = done
          ? '<button class="btn buy-btn" disabled id="dailyClaimBtn">⏳ <span id="dailyTimer">--:--:--</span></button>'
          : '<button class="btn buy-btn" id="dailyClaimBtn">ВЗЯТЬ</button>';
      } else {
        actionHtml = done
          ? '<span class="task-done">✓ ГОТОВО</span>'
          : '<button class="btn buy-btn">ВЗЯТЬ</button>';
      }

      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="card-icon" style="font-size:22px">' + task.icon + '</div>' +
        '<div class="card-info">' +
          '<div class="card-title">' + task.title + '</div>' +
          '<div class="card-desc">' + dsc + '</div>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">' +
          '<span class="task-reward">+' + curItem() + ' ' + rew + '</span>' +
          actionHtml +
        '</div>';

      if (!done) {
        const btn = card.querySelector('button');
        btn.addEventListener('click', () => doTask(task, btn));
      }
      list.appendChild(card);
    }

    const badge = $('taskBadge');
    if (pending > 0) { badge.textContent = pending; badge.classList.remove('hidden'); }
    else badge.classList.add('hidden');
  }

  function doTask(task, btn) {
    if (task.type === 'instant') {
      if (task.daily) { claimDaily(btn); return; }
      state.balance += task.reward;
      state.tasksDone[task.id] = Date.now();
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
      // ВАЖНО: .select() должен идти первым — фильтры доступны только после него
      const COLS = 'tg_id, first_name, username, balance, photo_url';
      const COLS_NO_PHOTO = 'tg_id, first_name, username, balance';
      const query = (cols) => sb.from('players').select(cols)
        .gt('balance', 0).order('balance', { ascending: false }).limit(10);

      let { data, error } = await query(COLS);
      if (error) {
        console.error('[supabase] leaderboard:', error);
        // Колонки photo_url может не быть — повторяем без неё
        ({ data, error } = await query(COLS_NO_PHOTO));
      }
      if (error) {
        console.error('[supabase] leaderboard retry:', error);
        list.innerHTML = '<div class="card"><div class="card-info"><div class="card-desc">⚠️ Не удалось загрузить топ — попробуй позже</div></div></div>';
        return;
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
        const lg = leagueFromBalance(Number(p.balance) || 0);
        const ini = (name || '?').trim().charAt(0).toUpperCase() || '?';
        const card = document.createElement('div');
        card.className = 'card lb-row' + (p.tg_id === tgId ? ' me' : '');
        card.innerHTML =
          '<div class="lb-avatar">' + escapeHtml(ini) +
            (p.photo_url
              ? '<img src="' + escapeHtml(p.photo_url) + '" referrerpolicy="no-referrer" onerror="this.remove()">'
              : '') +
          '</div>' +
          '<img class="lb-league" src="' + lg.item + '" title="' + escapeHtml(lg.name) + '">' +
          '<div class="lb-rank r' + (i < 3 ? (i + 1) : 'n') + '">' + rank + '</div>' +
          '<div class="lb-name">' + escapeHtml(name) + '</div>' +
          '<div class="lb-score">' + fmt(p.balance) + ' <img class="inline-icon" src="' + lg.item + '"></div>';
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
    $('friendsCount').textContent = '👥 Приглашено друзей: ' + (state.referrals || 0);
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
          '<span class="card-level">+' + curItem() + ' ' + fmt(tier.reward) + '</span>' +
        '</div>' +
        (claimed
          ? '<span class="task-done">✓</span>'
          : '<button class="btn buy-btn" ' + (reached ? '' : 'disabled') + '>' + (reached ? 'ЗАБРАТЬ' : tier.count + ' ШТ') + '</button>');

      const btn = card.querySelector('button');
      if (btn && reached && !claimed) {
        btn.addEventListener('click', () => {
          state.balance += tier.reward;
          state.tasksDone['invite_' + tier.count] = true;
          logLocalTx('referral', 'Награда за ' + tier.count + ' друзей', tier.reward);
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
      $('btnCopyRef').textContent = '✓ СКОПИРОВАНО';
      setTimeout(() => { $('btnCopyRef').textContent = '📋 Скопировать ссылку'; }, 1500);
    });

    $('btnInvite').addEventListener('click', () => {
      const link = $('refLink').textContent;
      const text = 'Копай ресурсы со мной в MineTap!';
      if (tg && tg.shareURL) tg.shareURL(link, text);
      else if (navigator.share) navigator.share({ title: 'MineTap', text, url: link }).catch(() => {});
      else window.open('https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(text), '_blank');
    });

    $('btnRefreshLb').addEventListener('click', () => {
      loadLeaderboard();
      if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
    });
  }

  // ---------- История операций ----------
  const LOCAL_HIST_KEY = 'mineTapLocalHistory';
  const HIST_TYPES = {
    transfer_in: '📥', transfer_out: '📤',
    check_create: '🎟️', check_claim: '🎟️', check_cancel: '🎟️',
    daily: '🎁', referral: '🎁', upgrade: '⚒️',
  };

  function logLocalTx(type, title, amount) {
    try {
      const list = JSON.parse(localStorage.getItem(LOCAL_HIST_KEY)) || [];
      list.unshift({ type, title, amount, created_at: new Date().toISOString(), local: true });
      localStorage.setItem(LOCAL_HIST_KEY, JSON.stringify(list.slice(0, 100)));
    } catch (e) {}
  }
  function localHistory() {
    try { return JSON.parse(localStorage.getItem(LOCAL_HIST_KEY)) || []; } catch (e) { return []; }
  }

  let histFilter = 'all';
  let histRows = [];

  function txIcon(type) { return HIST_TYPES[type] || '📒'; }
  function txTitle(t) { return t.title || t.description || t.type || 'Операция'; }

  function fmtTxDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const p = (x) => String(x).padStart(2, '0');
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + ', ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function histPass(t) {
    const amt = Number(t.amount) || 0;
    const type = String(t.type || '');
    if (histFilter === 'in') return amt > 0;
    if (histFilter === 'out') return amt < 0;
    if (histFilter === 'transfer') return type === 'transfer_in' || type === 'transfer_out';
    if (histFilter === 'check') return type.indexOf('check_') === 0;
    return true;
  }

  async function loadHistory() {
    const list = $('txList');
    list.innerHTML = '<div class="card-desc" style="text-align:center;padding:16px">Загрузка...</div>';
    histRows = localHistory().slice();
    if (sb && tgId != null) {
      try {
        const { data, error } = await sb.from('transactions')
          .select('*').eq('user_id', tgId)
          .order('created_at', { ascending: false }).limit(50);
        if (error) console.error('[supabase] history:', error);
        else if (data) histRows = histRows.concat(data);
      } catch (e) { console.error('[supabase] history failed', e); }
    }
    histRows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    renderHistory();
  }

  function renderHistory() {
    const list = $('txList');
    const rows = histRows.filter(histPass).slice(0, 50);
    list.innerHTML = '';
    if (!rows.length) {
      list.innerHTML = '<div class="card-desc" style="text-align:center;padding:16px">Операций пока нет</div>';
      return;
    }
    for (const t of rows) {
      const amt = Number(t.amount) || 0;
      const row = document.createElement('div');
      row.className = 'tx-row';
      row.innerHTML =
        '<span class="tx-icon">' + txIcon(t.type) + '</span>' +
        '<div class="tx-info">' +
          '<div class="tx-title">' + escapeHtml(txTitle(t)) + '</div>' +
          '<div class="tx-date">' + fmtTxDate(t.created_at) + '</div>' +
        '</div>' +
        '<span class="tx-amount ' + (amt >= 0 ? 'pos' : 'neg') + '">' + (amt >= 0 ? '+' : '') + fmt(amt) + '</span>';
      list.appendChild(row);
    }
  }

  function openHistory() {
    $('historyModal').classList.remove('hidden');
    loadHistory();
  }
  function closeHistory() { $('historyModal').classList.add('hidden'); }

  // ---------- Перевод по @username ----------
  let transferBusy = false;
  async function sendTransfer() {
    if (transferBusy) return;
    const username = ($('transferUser').value || '').trim().replace(/^@+/, '');
    const amount = Math.floor(Number($('transferAmount').value) || 0);
    if (!username) { showToast('Введи @username получателя'); return; }
    if (amount <= 0) { showToast('Сумма должна быть больше 0'); return; }
    if (!sb || tgId == null) { showToast('Облако недоступно'); return; }
    if (amount > state.balance) { showToast('Недостаточно ресурсов'); return; }

    transferBusy = true;
    const btn = $('btnTransfer');
    btn.disabled = true;
    try {
      const { data, error } = await sb.rpc('transfer_by_username', {
        p_from_id: tgId,
        p_to_username: username,
        p_amount: amount,
      });
      if (error) throw error;
      if (data && data.ok) {
        if (typeof data.new_balance === 'number') state.balance = data.new_balance;
        else state.balance -= amount;
        logLocalTx('transfer_out', 'Перевод @' + username, -amount);
        // Уведомление получателю через бота — фоном, не блокируем UI
        fetch(SUPABASE_URL + '/functions/v1/telegram-bot', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            action: 'notify_transfer',
            recipient_id: data.recipient_id || data.to_id,
            amount: amount,
            sender_name: data.sender_name || playerName,
          }),
        }).catch(() => {});
        save();
        renderAll();
        showToast('📤 Перевод отправлен: ' + fmt(amount));
        $('transferAmount').value = '';
        if (!$('historyModal').classList.contains('hidden')) loadHistory();
      } else {
        showToast((data && data.error) || 'Перевод не удался');
      }
    } catch (e) {
      console.error('[transfer] failed', e);
      showToast('Ошибка перевода — попробуй позже');
    } finally {
      transferBusy = false;
      btn.disabled = false;
    }
  }

  function setupHistory() {
    $('navHistory').addEventListener('click', () => {
      openHistory();
      if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
    });
    $('btnHistClose').addEventListener('click', closeHistory);
    $('historyModal').addEventListener('click', (e) => {
      if (e.target === $('historyModal')) closeHistory();
    });
    document.querySelectorAll('.hist-filter').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('.hist-filter').forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        histFilter = b.dataset.f;
        renderHistory();
        if (tg && tg.HapticFeedback) tg.HapticFeedback.impactOccurred('light');
      });
    });
    $('btnTransfer').addEventListener('click', sendTransfer);
  }

  // ---------- Subscription gate ----------
  function showSubGate() { $('subGate').classList.remove('hidden'); }

  async function checkSubscription() {
    if (!REQUIRED_CHANNEL.enabled || !sb || tgId == null) return true;
    try {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(SUPABASE_URL + '/functions/v1/telegram-bot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({ action: 'check_sub', user_id: tgId }),
        signal: ctrl.signal,
      });
      clearTimeout(to);
      if (!res.ok) return true; // функция не развёрнута — не блокируем
      const j = await res.json();
      if (j && j.subscribed === false) { showSubGate(); return false; }
      return true;
    } catch (e) {
      return true; // сеть/ошибка — не блокируем
    }
  }

  function setupGate() {
    $('btnSubOpen').addEventListener('click', () => {
      if (tg && tg.openTelegramLink) tg.openTelegramLink(REQUIRED_CHANNEL.url);
      else window.open(REQUIRED_CHANNEL.url, '_blank');
    });
    $('btnSubCheck').addEventListener('click', async () => {
      const btn = $('btnSubCheck');
      btn.disabled = true;
      const ok = await checkSubscription();
      btn.disabled = false;
      if (ok) {
        $('subGate').classList.add('hidden');
        initCloud(); // обновить баланс — реферальный бонус мог начислиться
        renderAll();
      }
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
    $('offlineAmount').innerHTML = '+' + fmt(gain) + ' ' + curItem();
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
        if (!btn.dataset.screen) return; // кнопки без экрана (напр. история)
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
  setupNav();
  setupFriends();
  setupSound();
  setupGate();
  setupHistory();

  // Ждём профиль из облака (макс. 8 сек), затем офлайн-доход и старт
  Promise.race([initCloud(), new Promise((r) => setTimeout(r, 8000))]).then(() => {
    checkSubscription(); // гейт: подписка на канал
    applyOfflineEarnings();
    renderAll();
    requestAnimationFrame(gameLoop);
  });
})();
