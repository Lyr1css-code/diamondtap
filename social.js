/* ===== MineTap Social: приглашённые, сквады, босс-рейд =====
 * Подключается в index.html ПЕРЕД app.js. app.js вызывает
 * MineTapSocial.init(ctx), renderFriendsExtra(). ctx = window.MineTap.
 */
window.MineTapSocial = (function () {
  'use strict';

  let ctx = null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => (ctx.escapeHtml ? ctx.escapeHtml(s) : String(s));
  const toast = (m) => ctx.showToast(m);
  const haptic = (t) => { if (ctx.haptic) ctx.haptic(t); };

  const SQUAD_CREATE_COST = 100000;
  const BOSS_MAX_HP = 10000000;
  const BOSS_PRIZE = 25000000;

  let squadInfo = null;   // кэш инфо о скваде
  let bossInfo = null;    // кэш босс-рейда
  let invitedList = [];

  function sectionTitle(text) {
    const d = document.createElement('div');
    d.className = 'section-title';
    d.textContent = text;
    return d;
  }

  // ---------- Приглашённые друзья ----------
  async function loadInvited() {
    if (!ctx.sb || ctx.tgId == null) return;
    try {
      const { data, error } = await ctx.sb.from('players')
        .select('tg_id, first_name, username, balance, last_seen, created_at')
        .eq('referred_by', ctx.tgId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) { console.warn('[social] invited:', error.message); return; }
      invitedList = data || [];
    } catch (e) { /* ignore */ }
  }

  function invitedStatus(p) {
    // ✅ если друг активен (есть баланс или заходил недавно), иначе ⏳
    const active = (Number(p.balance) || 0) > 0 ||
      (p.last_seen && Date.now() - new Date(p.last_seen).getTime() < 7 * 86400000);
    return active ? '✅ +' + (ctx.pearlIcon ? ctx.pearlIcon(12) : '🟣') + ' 3' : '⏳ Ожидает подписки на канал';
  }

  function renderInvited(container) {
    container.innerHTML = '';
    if (!invitedList.length) {
      container.innerHTML = '<div class="card-desc" style="text-align:center;padding:10px">Пока никого не пригласил — скопируй ссылку выше!</div>';
      return;
    }
    for (const p of invitedList) {
      const name = p.first_name || (p.username ? '@' + p.username : 'Шахтёр #' + String(p.tg_id).slice(-4));
      const card = document.createElement('div');
      card.className = 'card lb-row';
      card.innerHTML =
        '<div class="lb-avatar">' + esc((name || '?').trim().charAt(0).toUpperCase() || '?') + '</div>' +
        '<div class="lb-name">' + esc(name) + '</div>' +
        '<div class="invited-status">' + invitedStatus(p) + '</div>';
      container.appendChild(card);
    }
  }

  // ---------- Сквады ----------
  async function loadSquad() {
    if (!ctx.sb || ctx.tgId == null) return null;
    try {
      const { data, error } = await ctx.sb.rpc('get_squad_info', { p_user_id: ctx.tgId });
      if (!error && data) { squadInfo = data; ctx.state.squadLevel = data.level || 1; return data; }
    } catch (e) { /* RPC может отсутствовать */ }
    // Фолбэк: ищем сквад по squad_id игрока
    try {
      const { data: me } = await ctx.sb.from('players').select('squad_id').eq('tg_id', ctx.tgId).maybeSingle();
      if (me && me.squad_id) {
        const { data } = await ctx.sb.from('squads').select('*').eq('id', me.squad_id).maybeSingle();
        if (data) { squadInfo = data; return data; }
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  async function createSquad(name, btn) {
    if (!ctx.sb || ctx.tgId == null) { toast('Облако недоступно'); return; }
    if (ctx.state.balance < SQUAD_CREATE_COST) { toast('Нужно ' + ctx.fmt(SQUAD_CREATE_COST) + ' руды для создания сквада'); return; }
    btn.disabled = true;
    try {
      // Сервер сам списывает 100 000 и возвращает new_balance — двойного списания нет
      const { data, error } = await ctx.sb.rpc('create_squad', { p_user_id: ctx.tgId, p_name: name });
      if (error) {
        // Фолбэк для старой схемы без списания на сервере
        const res = await ctx.spendBalance(SQUAD_CREATE_COST, 'Создание сквада: ' + name);
        if (!res.ok) { toast(res.error || 'Не удалось создать сквад'); return; }
        toast('Сквад создан (старый режим списания)');
      } else if (data && data.ok) {
        if (typeof data.new_balance === 'number' && ctx.adoptServerBalance) ctx.adoptServerBalance(data.new_balance);
        toast('🛡️ Сквад "' + name + '" создан!');
        ctx.state.squadId = data.squad_id;
      } else {
        toast(data.error || 'Не удалось создать сквад');
        return;
      }
      ctx.save();
      if (ctx.dbUpsert) ctx.dbUpsert();
      renderSquadBlock();
    } finally { btn.disabled = false; }
  }

  async function joinSquad(name, btn) {
    if (!ctx.sb || ctx.tgId == null) { toast('Облако недоступно'); return; }
    btn.disabled = true;
    try {
      const { data, error } = await ctx.sb.rpc('join_squad', { p_user_id: ctx.tgId, p_name: name });
      if (error) { toast('Серверная часть сквадов недоступна'); return; }
      if (data && data.ok) { toast('🛡️ Вы вступили в сквад!'); ctx.save(); renderSquadBlock(); }
      else toast(data.error || 'Не удалось вступить');
    } finally { btn.disabled = false; }
  }

  async function donateSquad(amount, btn) {
    if (!ctx.sb || ctx.tgId == null) { toast('Облако недоступно'); return; }
    if (ctx.state.balance < amount) { toast('Недостаточно руды'); return; }
    btn.disabled = true;
    try {
      // Сервер сам списывает баланс и пополняет казну (level растёт от treasury)
      const { data, error } = await ctx.sb.rpc('donate_squad', { p_user_id: ctx.tgId, p_amount: amount });
      if (error) {
        // Фолбэк для старой схемы: списание через spend_balance
        const res = await ctx.spendBalance(amount, 'Пожертвование в сквад');
        if (!res.ok) { toast(res.error || 'Ошибка'); return; }
        toast('Пожертвование записано локально, сервер недоступен');
      } else if (data && data.ok) {
        if (typeof data.new_balance === 'number' && ctx.adoptServerBalance) ctx.adoptServerBalance(data.new_balance);
        toast('💰 +' + ctx.fmt(amount) + ' в казну сквада!');
      } else {
        toast(data.error || 'Ошибка');
        return;
      }
      ctx.save();
      if (ctx.dbUpsert) ctx.dbUpsert();
      renderSquadBlock();
    } finally { btn.disabled = false; }
  }

  async function renderSquadBlock() {
    const box = $('squadBox');
    if (!box) return;
    box.innerHTML = '';
    box.appendChild(sectionTitle('🛡️ СКВАДЫ'));
    const info = await loadSquad();

    if (info && (info.name || info.squad_id || info.id)) {
      const lvl = info.level || 1;
      const bonus = 5 * lvl;
      const card = document.createElement('div');
      card.className = 'card';
      card.innerHTML =
        '<div class="card-icon" style="font-size:22px">🛡️</div>' +
        '<div class="card-info">' +
          '<div class="card-title">' + esc(info.name || 'Сквад #' + (info.id || '')) + '</div>' +
          '<div class="card-desc">Уровень ' + lvl + ' • бонус +' + bonus + '% ко всей добыче • казна: ' + ctx.fmt(info.treasury || 0) + '</div>' +
        '</div>';
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%';
      wrap.appendChild(card);
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:6px';
      row.innerHTML =
        '<input class="tx-input" id="squadDonateAmt" type="number" placeholder="Сумма" inputmode="numeric" style="flex:1">' +
        '<button class="btn buy-btn" id="btnSquadDonate">💰</button>';
      wrap.appendChild(row);
      box.appendChild(wrap);
      box.querySelector('#btnSquadDonate').addEventListener('click', () => {
        const amt = Math.floor(Number(box.querySelector('#squadDonateAmt').value) || 0);
        if (amt > 0) donateSquad(amt, box.querySelector('#btnSquadDonate'));
      });
      return;
    }

    // Нет сквада — создание / вступление
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML =
      '<div class="card-icon" style="font-size:22px">🛡️</div>' +
      '<div class="card-info">' +
        '<div class="card-title">Создать сквад</div>' +
        '<div class="card-desc">' + ctx.curItem() + ' ' + ctx.fmt(SQUAD_CREATE_COST) + ' — сквад шахтёров с общим бонусом +5%/ур. к добыче</div>' +
      '</div>';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;flex-direction:column;gap:6px;width:100%';
    wrap.appendChild(card);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px';
    row.innerHTML =
      '<input class="tx-input" id="squadName" type="text" placeholder="Название сквада" maxlength="20" style="flex:1">' +
      '<button class="btn buy-btn" id="btnSquadCreate">СОЗДАТЬ</button>';
    wrap.appendChild(row);
    const row2 = document.createElement('div');
    row2.style.cssText = 'display:flex;gap:6px';
    row2.innerHTML =
      '<input class="tx-input" id="squadJoinName" type="text" placeholder="Вступить в сквад (название)" maxlength="20" style="flex:1">' +
      '<button class="btn buy-btn" id="btnSquadJoin">ВСТУПИТЬ</button>';
    wrap.appendChild(row2);
    box.appendChild(wrap);
    box.querySelector('#btnSquadCreate').addEventListener('click', () => {
      const name = (box.querySelector('#squadName').value || '').trim();
      if (name) createSquad(name, box.querySelector('#btnSquadCreate'));
      else toast('Введи название сквада');
    });
    box.querySelector('#btnSquadJoin').addEventListener('click', () => {
      const name = (box.querySelector('#squadJoinName').value || '').trim();
      if (name) joinSquad(name, box.querySelector('#btnSquadJoin'));
      else toast('Введи название сквада');
    });
  }

  // ---------- Босс-рейд ----------
  async function loadBoss() {
    if (!ctx.sb) return null;
    try {
      const today = new Date().toISOString().slice(0, 10);
      const { data, error } = await ctx.sb.from('boss_raids')
        .select('*').eq('raid_date', today).maybeSingle();
      if (!error && data) { bossInfo = data; return data; }
    } catch (e) { /* таблицы может не быть */ }
    return null;
  }

  async function hitBoss(damage, btn) {
    if (!ctx.sb || ctx.tgId == null) {
      // Локальный фолбэк — босс хранится в state.boss
      const st = ctx.state.boss;
      st.myDamage = (st.myDamage || 0) + damage;
      st.hp = Math.max(0, (st.hp || BOSS_MAX_HP) - damage);
      ctx.save();
      renderBossModal();
      return;
    }
    btn.disabled = true;
    try {
      const { data, error } = await ctx.sb.rpc('deal_boss_damage', {
        p_user_id: ctx.tgId, p_damage: damage,
      });
      if (error) { toast('Босс-рейд недоступен на сервере'); return; }
      if (data && data.ok) {
        bossInfo = data;
        ctx.state.boss.myDamage = data.my_damage || ctx.state.boss.myDamage;
        ctx.logLocalTx('boss', 'Урон по Обсидиановому Монолиту', 0);
        renderBossModal();
        haptic('light');
      } else toast(data.error || 'Удар не прошёл');
    } finally { btn.disabled = false; }
  }

  function renderBossModal() {
    const modal = $('bossModal');
    if (!modal) return;
    const info = bossInfo;
    const hp = info ? (info.hp_left !== undefined ? info.hp_left : info.hp) : (ctx.state.boss.hp || BOSS_MAX_HP);
    const max = info ? (info.max_hp || BOSS_MAX_HP) : BOSS_MAX_HP;
    const pct = Math.max(0, Math.min(100, (hp / max) * 100));
    const myDmg = info ? (info.my_damage || ctx.state.boss.myDamage || 0) : (ctx.state.boss.myDamage || 0);
    const top = info && info.top3 ? info.top3 : [];
    const pickTier = ctx.state.pickaxeTier || 1;
    const baseDmg = (ctx.PICKAXE_DMG && ctx.PICKAXE_DMG[pickTier]) || ctx.curLeague().pickDmg || 1;
    const dmg = Math.max(1, Math.round(baseDmg * (1 + 0.2 * ctx.upgradeLevel('sharpness'))));

    modal.querySelector('#bossHpFill').style.width = pct.toFixed(1) + '%';
    modal.querySelector('#bossHpText').textContent = ctx.fmt(hp) + ' / ' + ctx.fmt(max) + ' HP';
    modal.querySelector('#bossMyDamage').textContent = 'Твой урон: ' + ctx.fmt(myDmg);
    modal.querySelector('#bossHitDmg').textContent = 'Урон кирки: ' + ctx.fmt(dmg);
    const topEl = modal.querySelector('#bossTop');
    if (topEl) {
      topEl.innerHTML = top.length
        ? top.map((t, i) => '<div class="boss-top-row"><span>' + ['🥇', '🥈', '🥉'][i] + ' ' + esc(t.name || 'Шахтёр') + '</span><b>' + ctx.fmt(t.damage) + '</b></div>').join('')
        : '<div class="card-desc">Топ-3 появится после первых ударов</div>';
    }
    const btn = modal.querySelector('#btnBossHit');
    if (btn) btn.onclick = () => hitBoss(dmg, btn);
  }

  function openBoss() {
    const modal = $('bossModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    loadBoss().then(() => renderBossModal());
    haptic('light');
  }

  function closeBoss() { const m = $('bossModal'); if (m) m.classList.add('hidden'); }

  // ---------- Вкладка «Босс» (v37) ----------
  const BOSS_TAB_HP_FALLBACK = 10000000;
  let bossDamageBuffer = 0;
  let bossFlushTimer = null;
  let bossBound = false;

  // 16×16 пиксельная текстура Плачущего обсидиана в стиле Minecraft
  function drawBossTexture() {
    const cv = $('bossCanvas');
    if (!cv || !cv.getContext) return;
    const g = cv.getContext('2d');
    const px = [
      '#0b0714', '#160e29', '#241642', '#382066',
      '#9333ea', '#c084fc', '#e879f9', '#1c1030',
    ];
    // детерминированный «шум» — стабильная текстура
    let seed = 1337;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || y === 0 || x === 15 || y === 15;
        const r = rnd();
        let c;
        if (border) c = '#0b0714';
        else if (r < 0.10) c = px[4 + Math.floor(rnd() * 3)];        // аметистовые вкрапления
        else if (r < 0.16) c = px[3];                               // светлые грани
        else if (r < 0.55) c = px[1 + Math.floor(rnd() * 2)];       // основной камень
        else c = px[0 + Math.floor(rnd() * 2)];                     // тёмные пустоты
        g.fillStyle = c;
        g.fillRect(x, y, 1, 1);
      }
    }
    // «слёзы» плачущего обсидиана — вертикальные пурпурные потёки
    const tears = [[3, 2], [7, 1], [11, 4], [13, 8], [5, 9], [9, 12], [2, 12], [14, 13]];
    tears.forEach((t, i) => {
      const len = 2 + (i % 3);
      for (let k = 0; k < len; k++) {
        g.fillStyle = k === 0 ? '#e879f9' : (k === 1 ? '#c084fc' : '#9333ea');
        g.fillRect(t[0], t[1] + k, 1, 1);
      }
    });
  }

  function bossPickaxeDmg() {
    const pickTier = ctx.state.pickaxeTier || 1;
    const baseDmg = (ctx.PICKAXE_DMG && ctx.PICKAXE_DMG[pickTier]) || (ctx.curLeague && ctx.curLeague().pickDmg) || 1;
    return Math.max(1, Math.round(baseDmg * (1 + 0.2 * ctx.upgradeLevel('sharpness'))));
  }

  function bossHpInfo() {
    const info = bossInfo;
    const hp = info ? (info.hp_left !== undefined ? info.hp_left : info.hp) : (ctx.state.boss && ctx.state.boss.hp) || BOSS_TAB_HP_FALLBACK;
    const max = info ? (info.max_hp || BOSS_TAB_HP_FALLBACK) : BOSS_TAB_HP_FALLBACK;
    return { hp: Math.max(0, hp), max: max || BOSS_TAB_HP_FALLBACK };
  }

  function renderBossTab() {
    const block = $('bossBlock');
    if (!block) return;
    drawBossTexture();
    const pick = $('bossPick');
    if (pick) {
      // Кирка игрока в руке
      const tier = ctx.state.pickaxeTier || 1;
      const skin = (ctx.state.ownedSkins && ctx.state.ownedSkins.equippedPick) || null;
      pick.innerHTML = pickaxeImgFor(tier, skin);
    }
    updateBossHud();
    if (!bossBound) {
      bossBound = true;
      block.addEventListener('pointerdown', onBossTap);
      if (!bossFlushTimer) bossFlushTimer = setInterval(flushBossDamage, 1500);
    }
    loadBoss().then(() => updateBossHud());
  }

  function pickaxeImgFor(tier, skin) {
    // используем тот же выбор текстуры, что и mechanics.js
    const tex = (skin && skin.slug) ? skin.slug : ['wooden', 'stone', 'iron', 'golden', 'diamond', 'netherite'][Math.min(5, (tier || 1) - 1)];
    return '<img src="assets/pickaxes/' + tex + '.png" alt="" draggable="false">';
  }

  function updateBossHud() {
    const { hp, max } = bossHpInfo();
    const pct = Math.max(0, Math.min(100, (hp / max) * 100));
    const fill = $('bossHpFill');
    const txt = $('bossHpText');
    if (fill) {
      fill.style.width = pct.toFixed(1) + '%';
      fill.className = 'block-hp-fill ' + (pct > 50 ? 'hp-high' : pct >= 20 ? 'hp-mid' : 'hp-low');
    }
    if (txt) txt.textContent = '❤️ ' + ctx.fmt(hp) + ' / ' + ctx.fmt(max) + ' HP';
    const myDmg = (bossInfo && bossInfo.my_damage) || (ctx.state.boss && ctx.state.boss.myDamage) || 0;
    const dmgEl = $('bossMyDmg');
    if (dmgEl) dmgEl.textContent = 'Твой урон: ' + ctx.fmt(myDmg);
    const pctEl = $('bossMyPct');
    if (pctEl) pctEl.textContent = (max ? ((myDmg / max) * 100).toFixed(2) : '0') + '% от HP босса';
    // трещины по оставшемуся HP
    const crack = $('bossCrack');
    if (crack) {
      const stage = Math.min(9, Math.max(0, Math.floor((1 - pct / 100) * 10)));
      crack.style.backgroundImage = 'url(assets/cracks/stage_' + stage + '.png)';
      crack.style.opacity = pct < 100 ? '0.85' : '0';
    }
    const topEl = $('bossTop3');
    if (topEl) {
      const top = (bossInfo && bossInfo.top3) || [];
      topEl.innerHTML = top.length
        ? top.map((t, i) => '<div class="boss-top-row"><span>' + ['🥇', '🥈', '🥉'][i] + ' ' + esc(t.name || 'Шахтёр') + '</span><b>' + ctx.fmt(t.damage) + '</b></div>').join('')
        : '<div class="card-desc">Топ-3 появится после первых ударов</div>';
    }
  }

  const BOSS_PIXELS = ['#9333ea', '#c084fc', '#e879f9', '#7c3aed', '#d8b4fe'];
  function spawnBossPixels(x, y) {
    const wrap = document.querySelector('#screen-boss .ore-wrap') || $('bossBlock');
    if (!wrap) return;
    for (let i = 0; i < 8; i++) {
      const p = document.createElement('div');
      p.className = 'pxp';
      const s = 4 + Math.floor(Math.random() * 5);
      p.style.cssText = 'position:absolute;left:' + x + 'px;top:' + y + 'px;width:' + s + 'px;height:' + s + 'px;' +
        'background:' + BOSS_PIXELS[i % BOSS_PIXELS.length] + ';z-index:30;pointer-events:none;';
      wrap.appendChild(p);
      const dx = (Math.random() - 0.5) * 90;
      const dy = -30 - Math.random() * 60;
      p.animate([
        { transform: 'translate(0,0)', opacity: 1 },
        { transform: 'translate(' + dx + 'px,' + (dy + 60) + 'px)', opacity: 0 },
      ], { duration: 550 + Math.random() * 250, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => p.remove();
    }
  }

  function bossFloatNum(x, y, text) {
    const wrap = document.querySelector('#screen-boss .ore-wrap') || $('bossBlock');
    if (!wrap) return;
    const f = document.createElement('div');
    f.className = 'float-num';
    f.textContent = text;
    f.style.cssText = 'position:absolute;left:' + x + 'px;top:' + y + 'px;z-index:31;pointer-events:none;color:#e879f9;';
    wrap.appendChild(f);
    f.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-46px)', opacity: 0 }],
      { duration: 800, easing: 'ease-out' }).onfinish = () => f.remove();
  }

  function swingBossPickaxe() {
    const pick = $('bossPick');
    if (!pick) return;
    pick.animate([
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(-38deg)' },
      { transform: 'rotate(14deg)' },
      { transform: 'rotate(0deg)' },
    ], { duration: 220, easing: 'ease-out' });
  }

  function onBossTap(e) {
    const block = $('bossBlock');
    if (!block) return;
    const r = block.getBoundingClientRect();
    const x = (e.clientX || r.left + r.width / 2) - r.left;
    const y = (e.clientY || r.top + r.height / 2) - r.top;
    const dmg = bossPickaxeDmg();
    bossDamageBuffer += dmg;
    swingBossPickaxe();
    spawnBossPixels(x, y);
    bossFloatNum(x, y - 8, '-' + ctx.fmt(dmg));
    // оптимистичное локальное списание HP для мгновенного отклика
    if (bossInfo && typeof bossInfo.hp_left === 'number') bossInfo.hp_left = Math.max(0, bossInfo.hp_left - dmg);
    else if (ctx.state.boss) ctx.state.boss.hp = Math.max(0, (ctx.state.boss.hp || BOSS_TAB_HP_FALLBACK) - dmg);
    if (ctx.state.boss) ctx.state.boss.myDamage = (ctx.state.boss.myDamage || 0) + dmg;
    updateBossHud();
    if (ctx.haptic) ctx.haptic('light');
    e.preventDefault();
  }

  async function flushBossDamage() {
    const dmg = bossDamageBuffer;
    if (dmg <= 0) return;
    if (!ctx.sb || ctx.tgId == null) { bossDamageBuffer = 0; return; }
    bossDamageBuffer = 0;
    try {
      const { data, error } = await ctx.sb.rpc('deal_boss_damage', {
        p_user_id: Number(ctx.tgId),
        p_damage: dmg,
      });
      if (!error && data && data.ok) {
        bossInfo = data;
        if (ctx.state.boss) ctx.state.boss.myDamage = data.my_damage || ctx.state.boss.myDamage;
        updateBossHud();
      } else {
        bossDamageBuffer += dmg; // вернём в буфер при ошибке
      }
    } catch (e) {
      bossDamageBuffer += dmg;
    }
  }

  // ---------- Рендер блока «Игроки» ----------
  let lastSocialLoad = 0;
  async function renderFriendsExtra() {
    // Не дёргаем сеть на каждый renderAll — троттлинг 15 сек
    const now = Date.now();
    if (now - lastSocialLoad > 15000) {
      lastSocialLoad = now;
      await loadInvited();
    }
    const inv = $('invitedList');
    if (inv) renderInvited(inv);
    const refBtn = $('btnRefreshRefs');
    if (refBtn && !refBtn._bound) {
      refBtn._bound = true;
      refBtn.addEventListener('click', async () => {
        haptic('light');
        await loadInvited();
        if (inv) renderInvited(inv);
        if (ctx.refreshReferrals) ctx.refreshReferrals();
        toast('🔄 Список рефералов обновлён');
      });
    }
    renderSquadBlock();
    const bossBtn = $('btnBossOpen');
    if (bossBtn && !bossBtn._bound) {
      bossBtn._bound = true;
      bossBtn.addEventListener('click', openBoss);
    }
    const bossClose = $('btnBossClose');
    if (bossClose && !bossClose._bound) {
      bossClose._bound = true;
      bossClose.addEventListener('click', closeBoss);
    }
    const bossModal = $('bossModal');
    if (bossModal && !bossModal._bound) {
      bossModal._bound = true;
      bossModal.addEventListener('click', (e) => { if (e.target === bossModal) closeBoss(); });
    }
  }

  function init(c) {
    ctx = c;
  }

  return {
    init: init,
    renderFriendsExtra: renderFriendsExtra,
    openBoss: openBoss,
    renderBossTab: renderBossTab,
  };
})();
