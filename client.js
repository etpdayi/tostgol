import { COSMETICS, DEFAULT_NAMES, GOAL_ANTHEMS, GOAL_CELEBRATIONS } from './constants.js';
import { sound } from './audio.js';
import { GameRenderer } from './renderer.js';
import { createP2PTransport } from './net-p2p.js';

// ---- DOM Elements ----
const canvas = document.getElementById('game-canvas');
const toastNotify = document.getElementById('toast-notify');

const screenHome = document.getElementById('screen-home');
const screenLobby = document.getElementById('screen-lobby');
const screenMatchEnd = document.getElementById('screen-match-end');
const hud = document.getElementById('hud');

const inputName = document.getElementById('input-name');
const breadPicker = document.getElementById('bread-picker');
const toppingPicker = document.getElementById('topping-picker');
const goalAnthemPicker = document.getElementById('goal-anthem-picker');
const goalCelebrationPicker = document.getElementById('goal-celebration-picker');
const btnPreviewAnthem = document.getElementById('btn-preview-anthem');
const inputRoomCode = document.getElementById('input-room-code');

const lobbyCodeEl = document.getElementById('lobby-code');
const teamBlueList = document.getElementById('team-blue-list');
const teamRedList = document.getElementById('team-red-list');
const teamSpecList = document.getElementById('team-spec-list');
const selDuration = document.getElementById('sel-duration');
const selScoreLimit = document.getElementById('sel-score-limit');
const selBotFill = document.getElementById('sel-bot-fill');
const selMapSize = document.getElementById('sel-map-size');
const selGoalSize = document.getElementById('sel-goal-size');
const hostOnlyTag = document.getElementById('host-only-tag');
const lobbyChatLog = document.getElementById('lobby-chat-log');
const lobbyChatForm = document.getElementById('lobby-chat-form');
const lobbyChatInput = document.getElementById('lobby-chat-input');
const btnStartMatch = document.getElementById('btn-start-match');
const waitingHostMsg = document.getElementById('waiting-host-msg');

const hudScoreBlue = document.getElementById('hud-score-blue');
const hudScoreRed = document.getElementById('hud-score-red');
const hudClock = document.getElementById('hud-clock');
const hudOvertime = document.getElementById('hud-overtime');
const hudStaminaNum = document.getElementById('hud-stamina-num');
const hudStaminaFill = document.getElementById('hud-stamina-fill');
const hudAirDashBadge = document.getElementById('hud-airdash-badge');
const hudControls = document.getElementById('hud-controls');
const sliderPopoverSens = document.getElementById('slider-popover-sens');
const lblPopoverSens = document.getElementById('lbl-popover-sens');
const btnMutePopover = document.getElementById('btn-mute-popover');
const btnCamMode = document.getElementById('btn-cam-mode');
const hudPing = document.getElementById('hud-ping');
const ballIndicator = document.getElementById('ball-indicator');
const quickChatFeed = document.getElementById('quick-chat-feed');
const centerBanner = document.getElementById('center-banner');
const bannerTitle = document.getElementById('banner-title');
const bannerSub = document.getElementById('banner-sub');

const replayOverlay = document.getElementById('replay-overlay');
const replaySlowmoPill = document.getElementById('replay-slowmo-pill');
const replayScorerPill = document.getElementById('replay-scorer-pill');
const replaySkipBar = document.getElementById('replay-skip-bar');
const replaySkipLabel = document.getElementById('replay-skip-label');
const replaySkipCount = document.getElementById('replay-skip-count');
const replaySkipPips = document.getElementById('replay-skip-pips');

const soundWidget = document.getElementById('sound-widget');
const btnSoundToggle = document.getElementById('btn-sound-toggle');
const soundPopover = document.getElementById('sound-popover');
const sliderGoalVol = document.getElementById('slider-goal-vol');
const lblGoalVol = document.getElementById('lbl-goal-vol');
const sliderSfxVol = document.getElementById('slider-sfx-vol');
const lblSfxVol = document.getElementById('lbl-sfx-vol');

const endTrophy = document.getElementById('end-trophy');
const endTitle = document.getElementById('end-title');
const endScoreline = document.getElementById('end-scoreline');
const endStatsList = document.getElementById('end-stats-list');
const btnRematch = document.getElementById('btn-rematch');
const btnBackLobby = document.getElementById('btn-back-lobby');

// ---- App State ----
const renderer = new GameRenderer(canvas);

let myId = null;
let currentLobby = null;
let latestGameState = null;
const rosterById = new Map();
let lastInputKey = '';
let lastInputSentAt = 0;

const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight'
]);

function hydrateStatePlayers(state) {
  if (!state || !Array.isArray(state.players)) return;
  for (const p of state.players) {
    if (p.name) {
      rosterById.set(p.id, {
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
        cosmetic: p.cosmetic
      });
    } else {
      const meta = rosterById.get(p.id);
      if (meta) {
        p.name = meta.name;
        p.team = meta.team;
        p.isBot = meta.isBot;
        p.cosmetic = meta.cosmetic;
      } else {
        p.name = p.name || 'Tost';
        p.team = p.team || 'blue';
        p.isBot = Boolean(p.isBot);
        p.cosmetic = p.cosmetic || { bread: 'altin', topping: 'kasar' };
      }
    }
  }
}
let availableGoalAnthems = [...GOAL_ANTHEMS];
let isInMatch = false;
let bannerHideTimeout = null;
let toastHideTimeout = null;

// Saved player profile
const savedName = localStorage.getItem('tost_name') || DEFAULT_NAMES[Math.floor(Math.random() * DEFAULT_NAMES.length)];
const savedBread = localStorage.getItem('tost_bread') || 'altin';
const savedTopping = localStorage.getItem('tost_topping') || 'kasar';
const savedAnthem = localStorage.getItem('tost_goal_anthem') || 'askin_olayim';
const savedCelebration = localStorage.getItem('tost_goal_celebration') || 'siuu';

const profile = {
  name: savedName,
  cosmetic: { bread: savedBread, topping: savedTopping },
  goalAnthem: savedAnthem,
  goalCelebration: savedCelebration
};
inputName.value = profile.name;

// Input state
const keysDown = new Set();
let jumpSeq = 0;

// ---- Helpers ----
function showNotify(msg, durationMs = 2600) {
  toastNotify.textContent = msg;
  toastNotify.classList.remove('hidden');
  clearTimeout(toastHideTimeout);
  toastHideTimeout = setTimeout(() => toastNotify.classList.add('hidden'), durationMs);
}

function showBanner(title, sub = '', durationMs = 1500) {
  bannerTitle.textContent = title;
  bannerSub.textContent = sub;
  centerBanner.classList.remove('hidden');
  clearTimeout(bannerHideTimeout);
  if (durationMs > 0) {
    bannerHideTimeout = setTimeout(() => centerBanner.classList.add('hidden'), durationMs);
  }
}

function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function setScreen(which) {
  screenHome.classList.toggle('hidden', which !== 'home');
  screenLobby.classList.toggle('hidden', which !== 'lobby');
  hud.classList.toggle('hidden', which !== 'game');
  screenMatchEnd.classList.toggle('hidden', which !== 'end');
  isInMatch = which === 'game';
  if (which !== 'home') {
    sound.stopPreviewAnthem();
    btnPreviewAnthem.textContent = '▶ Dinle';
  }
  if (which !== 'game') {
    sound.stopGoalAnthem(0.2);
    soundWidget.classList.remove('hidden');
    renderer.exitPointerLockSafe();
  }
  if (which === 'game' && document.activeElement) {
    document.activeElement.blur();
  }
}

// ---- P2P Transport ----
const transport = createP2PTransport(handleServerMessage);

function send(payload) {
  transport.send(payload);
}

// ---- Cosmetic & Goal Anthem Pickers ----
function renderCosmeticPickers() {
  breadPicker.innerHTML = '';
  for (const b of COSMETICS.breadStyles) {
    const btn = document.createElement('button');
    btn.className = `chip ${profile.cosmetic.bread === b.id ? 'active' : ''}`;
    btn.textContent = b.label;
    btn.onclick = () => {
      profile.cosmetic.bread = b.id;
      localStorage.setItem('tost_bread', b.id);
      renderCosmeticPickers();
      send({ type: 'update_cosmetic', cosmetic: profile.cosmetic, goalAnthem: profile.goalAnthem });
    };
    breadPicker.appendChild(btn);
  }

  toppingPicker.innerHTML = '';
  for (const t of COSMETICS.toppings) {
    const btn = document.createElement('button');
    btn.className = `chip ${profile.cosmetic.topping === t.id ? 'active' : ''}`;
    btn.textContent = t.label;
    btn.onclick = () => {
      profile.cosmetic.topping = t.id;
      localStorage.setItem('tost_topping', t.id);
      renderCosmeticPickers();
      send({ type: 'update_cosmetic', cosmetic: profile.cosmetic, goalAnthem: profile.goalAnthem });
    };
    toppingPicker.appendChild(btn);
  }
}
renderCosmeticPickers();

function renderGoalAnthemPicker() {
  goalAnthemPicker.innerHTML = '';
  for (const a of availableGoalAnthems) {
    const btn = document.createElement('button');
    btn.className = `chip ${profile.goalAnthem === a.id ? 'active' : ''}`;
    btn.textContent = a.name;
    btn.onclick = () => {
      sound.unlock();
      profile.goalAnthem = a.id;
      localStorage.setItem('tost_goal_anthem', a.id);
      renderGoalAnthemPicker();
      send({ type: 'update_goal_anthem', goalAnthem: a.id });
      const playing = sound.togglePreviewAnthem(a.url, () => {
        btnPreviewAnthem.textContent = '▶ Dinle';
      });
      btnPreviewAnthem.textContent = playing ? '⏹ Durdur' : '▶ Dinle';
    };
    goalAnthemPicker.appendChild(btn);
  }
}
renderGoalAnthemPicker();

function renderGoalCelebrationPicker() {
  goalCelebrationPicker.innerHTML = '';
  for (const c of GOAL_CELEBRATIONS) {
    const btn = document.createElement('button');
    btn.className = `chip ${profile.goalCelebration === c.id ? 'active' : ''}`;
    btn.textContent = c.name;
    btn.onclick = () => {
      profile.goalCelebration = c.id;
      localStorage.setItem('tost_goal_celebration', c.id);
      renderGoalCelebrationPicker();
      send({ type: 'update_goal_celebration', goalCelebration: c.id });
    };
    goalCelebrationPicker.appendChild(btn);
  }
}
renderGoalCelebrationPicker();

btnPreviewAnthem.onclick = () => {
  const cur = availableGoalAnthems.find((a) => a.id === profile.goalAnthem);
  if (!cur) return;
  const playing = sound.togglePreviewAnthem(cur.url, () => {
    btnPreviewAnthem.textContent = '▶ Dinle';
  });
  btnPreviewAnthem.textContent = playing ? '⏹ Durdur' : '▶ Dinle';
};

inputName.addEventListener('input', () => {
  profile.name = inputName.value.trim() || 'KaşarlıTost';
  localStorage.setItem('tost_name', profile.name);
});

// ---- Lobby Screen Rendering ----
function renderLobby(lobby) {
  currentLobby = lobby;
  lobbyCodeEl.textContent = lobby.code;

  const isHost = lobby.hostId === myId;
  hostOnlyTag.textContent = isHost ? 'Lider (Sen)' : 'Sadece Lider';
  selDuration.disabled = !isHost;
  selScoreLimit.disabled = !isHost;
  selBotFill.disabled = !isHost;
  selMapSize.disabled = !isHost;
  selGoalSize.disabled = !isHost;

  selDuration.value = String(lobby.settings.durationSec);
  selScoreLimit.value = String(lobby.settings.scoreLimit);
  const unlimitedScoreOpt = selScoreLimit.querySelector('option[value="0"]');
  if (unlimitedScoreOpt) unlimitedScoreOpt.disabled = lobby.settings.durationSec === 0;
  selBotFill.value = lobby.settings.botFill;
  selMapSize.value = lobby.settings.mapSize || 'normal';
  selGoalSize.value = lobby.settings.goalSize || 'normal';

  // Live preview of selected stadium & goal size right behind the lobby!
  renderer.rebuildArena(selMapSize.value, selGoalSize.value);

  btnStartMatch.classList.toggle('hidden', !isHost);
  waitingHostMsg.classList.toggle('hidden', isHost);

  teamBlueList.innerHTML = '';
  teamRedList.innerHTML = '';
  teamSpecList.innerHTML = '';

  for (const p of lobby.players) {
    const el = document.createElement('div');
    el.className = 'player-pill';
    const tags = [];
    const anthemObj = availableGoalAnthems.find((a) => a.id === p.goalAnthem);
    if (anthemObj && anthemObj.url) tags.push(anthemObj.name);
    if (p.isHost) tags.push('👑 Lider');
    if (p.id === myId) tags.push('Sen');

    const nameSpan = document.createElement('span');
    nameSpan.textContent = `🍞 ${p.name}`;

    const rightWrap = document.createElement('span');
    rightWrap.className = 'player-pill-right';

    const tagSpan = document.createElement('span');
    tagSpan.className = 'pill-small';
    tagSpan.textContent = tags.join(' · ') || 'Oyuncu';
    rightWrap.appendChild(tagSpan);

    if (isHost && p.id !== myId) {
      const kickBtn = document.createElement('button');
      kickBtn.className = 'btn-kick';
      kickBtn.textContent = '👢 At';
      kickBtn.title = `${p.name} oyuncusunu lobiden at`;
      kickBtn.onclick = () => send({ type: 'kick_player', targetId: p.id });
      rightWrap.appendChild(kickBtn);
    }

    el.appendChild(nameSpan);
    el.appendChild(rightWrap);
    if (p.team === 'blue') teamBlueList.appendChild(el);
    else if (p.team === 'red') teamRedList.appendChild(el);
    else teamSpecList.appendChild(el);
  }

  lobbyChatLog.innerHTML = '';
  for (const msg of lobby.chatLog || []) {
    appendChatLine(msg);
  }
}

function appendChatLine(msg) {
  const div = document.createElement('div');
  if (msg.team === 'system') {
    div.className = 'chat-msg-sys';
    div.textContent = msg.text;
  } else {
    div.innerHTML = `<strong>${msg.sender}:</strong> `;
    div.appendChild(document.createTextNode(msg.text));
  }
  lobbyChatLog.appendChild(div);
  lobbyChatLog.scrollTop = lobbyChatLog.scrollHeight;
}

function pushQuickChat(sender, text, team) {
  const item = document.createElement('div');
  item.className = 'quick-chat-item';
  item.style.borderLeftColor = team === 'blue' ? '#2589ff' : team === 'red' ? '#ff3b3b' : '#ffca2c';
  item.textContent = `${sender}: ${text}`;
  quickChatFeed.appendChild(item);
  setTimeout(() => item.remove(), 4000);
}

// ---- Message Handler ----
function handleServerMessage(msg) {
  switch (msg.type) {
    case 'welcome': {
      myId = msg.id;
      if (Array.isArray(msg.goalAnthems) && msg.goalAnthems.length > 0) {
        availableGoalAnthems = msg.goalAnthems;
        sound.preloadGoalAnthems(availableGoalAnthems);
        renderGoalAnthemPicker();
      }
      // Auto-join room from invite URL ?room=CODE
      const params = new URLSearchParams(location.search);
      const inviteRoom = params.get('room');
      if (inviteRoom) {
        inputRoomCode.value = inviteRoom.toUpperCase();
        send({
          type: 'join_lobby',
          code: inviteRoom.toUpperCase(),
          name: profile.name,
          cosmetic: profile.cosmetic,
          goalAnthem: profile.goalAnthem,
          goalCelebration: profile.goalCelebration
        });
      }
      break;
    }

    case 'assign_id':
      myId = msg.id;
      break;

    case 'status':
      showNotify(msg.message, 2500);
      break;

    case 'error':
      showNotify(msg.message, 3500);
      break;

    case 'lobby_state':
      renderLobby(msg);
      if (msg.phase === 'lobby') {
        setScreen('lobby');
      }
      break;

    case 'left_lobby':
      currentLobby = null;
      latestGameState = null;
      rosterById.clear();
      lastInputKey = '';
      hudPing.classList.add('hidden');
      setScreen('home');
      break;

    case 'kicked':
      currentLobby = null;
      latestGameState = null;
      rosterById.clear();
      lastInputKey = '';
      hudPing.classList.add('hidden');
      setScreen('home');
      showNotify(msg.message || 'Lobiden atıldın!', 4200);
      break;

    case 'match_started':
      lastInputKey = '';
      lastInputSentAt = 0;
      setScreen('game');
      break;

    case 'roster':
      if (Array.isArray(msg.players)) {
        rosterById.clear();
        for (const p of msg.players) {
          rosterById.set(p.id, p);
        }
      }
      break;

    case 'net_stats':
      hudPing.classList.remove('ping-good', 'ping-warn', 'ping-bad');
      if (msg.mode === 'solo') {
        hudPing.classList.add('hidden');
      } else if (msg.mode === 'host') {
        hudPing.classList.remove('hidden');
        hudPing.textContent = '🏠 Host (0 ms)';
        hudPing.title = 'Oda lideri sensin';
        hudPing.classList.add('ping-good');
      } else {
        hudPing.classList.remove('hidden');
        hudPing.textContent = `📶 ${msg.ping} ms`;
        hudPing.title = msg.fastChannel ? 'Ağ Gecikmesi (Hızlı Kanal: Açık)' : 'Ağ Gecikmesi (Standart Kanal)';
        hudPing.classList.add(msg.ping < 60 ? 'ping-good' : msg.ping < 120 ? 'ping-warn' : 'ping-bad');
      }
      break;

    case 'chat':
      appendChatLine(msg.message);
      break;

    case 'quick_chat':
      pushQuickChat(msg.sender, msg.text, msg.team);
      break;

    case 'state_events':
      handleStateEvents(msg.events || []);
      break;

    case 'state':
      hydrateStatePlayers(msg);
      latestGameState = msg;
      handleStateEvents(msg.events || []);
      updateHud(msg);
      break;

    case 'match_end':
      sound.playWhistle();
      showMatchEnd(msg);
      break;
  }
}

function handleStateEvents(events) {
  for (const ev of events) {
    if (ev.type === 'countdown') {
      if (ev.value === 3) {
        sound.stopGoalAnthem(0.35);
      }
      if (ev.value > 0) {
        sound.playCountdown(false);
        showBanner(String(ev.value), 'Hazırlan!', 950);
      } else {
        sound.playCountdown(true);
        showBanner('BAŞLA!', 'Kaşar topu oyunda! 🧀', 900);
      }
    } else if (ev.type === 'overtime') {
      sound.playWhistle();
      showBanner('ALTIN GOL!', 'İlk golü atan kazanır!', 2000);
    } else if (ev.type === 'jump') {
      if (ev.id === myId) sound.playJump();
      renderer.spawnParticles(ev.x, 0.2, ev.z, 0xf6d899, 7, 5, 0.18);
    } else if (ev.type === 'air_dash') {
      sound.playAirDash();
      renderer.spawnShockwave(ev.x, ev.y, ev.z, ev.dx, ev.dz, 0xffe45e);
      renderer.spawnParticles(ev.x, ev.y, ev.z, 0xffd02b, 14, 11, 0.24);
    } else if (ev.type === 'ball_hit') {
      sound.playKick(ev.intensity || 0.5, false);
      renderer.spawnParticles(ev.x, ev.y, ev.z, 0xffe066, 8, 8, 0.24);
    } else if (ev.type === 'ball_bounce') {
      renderer.spawnParticles(ev.x, 0.25, ev.z, 0xfff08a, 7, 6 + (ev.intensity || 0.5) * 6, 0.22);
    } else if (ev.type === 'power_hit') {
      sound.playKick(1.0, true);
      renderer.spawnParticles(ev.x, ev.y, ev.z, 0xffb703, 22, 16, 0.34);
    } else if (ev.type === 'post_clang') {
      sound.playPostClang();
      renderer.spawnParticles(ev.x, ev.y, ev.z, 0xffffff, 10, 9, 0.2);
    } else if (ev.type === 'boost_pickup') {
      if (ev.id === myId) sound.playBoostPickup();
      renderer.spawnParticles(ev.x, 1.0, ev.z, 0xfff3a1, 12, 8, 0.25);
    } else if (ev.type === 'goal') {
      if (ev.goalAnthem && ev.goalAnthem.url) {
        sound.playGoalAnthem(ev.goalAnthem.url);
      } else {
        sound.playGoal();
      }
      renderer.triggerGoalFlash(ev.scoringTeam);
      renderer.spawnParticles(ev.x, ev.y, ev.z, 0xffd02b, 48, 22, 0.42);
      renderer.spawnParticles(
        ev.x,
        ev.y,
        ev.z,
        ev.scoringTeam === 'blue' ? 0x2589ff : 0xff3b3b,
        36,
        20,
        0.38
      );
      const teamText = ev.scoringTeam === 'blue' ? 'MAVİ TAKIM GOLÜ!' : 'KIRMIZI TAKIM GOLÜ!';
      const celebTag = ev.celebration ? ` · ${ev.celebration.name}` : '';
      const anthemTag = ev.goalAnthem ? ` · 🎵 ${ev.goalAnthem.name}` : '';
      const subText = ev.isOwnGoal
        ? `${ev.scorerName} (Kendi Kalesine!) · ${ev.speedKmh} km/h${anthemTag}`
        : `⚽ ${ev.scorerName} · ${ev.speedKmh} km/h${celebTag}${anthemTag}`;
      showBanner('GOOOOL!', `${teamText} — ${subText}`, 2400);
    } else if (ev.type === 'replay_goal_impact') {
      sound.playKick(1.0, true);
      renderer.triggerGoalFlash(ev.scoringTeam);
      renderer.spawnParticles(ev.x, ev.y, ev.z, 0xffd02b, 38, 18, 0.38);
      renderer.spawnParticles(
        ev.x,
        ev.y,
        ev.z,
        ev.scoringTeam === 'blue' ? 0x2589ff : 0xff3b3b,
        28,
        16,
        0.34
      );
    }
  }
}

function updateHud(state) {
  hudScoreBlue.textContent = String(state.scores.blue);
  hudScoreRed.textContent = String(state.scores.red);
  hudClock.textContent = formatClock(state.timer);
  if (state.unlimitedTime) {
    hudOvertime.textContent = `🎯 ${state.scoreLimit} GOLDE BİTER`;
    hudOvertime.classList.remove('hidden');
  } else {
    hudOvertime.textContent = 'ALTIN GOL!';
    hudOvertime.classList.toggle('hidden', !state.overtime);
  }

  const inReplay = state.phase === 'goal_replay' && Boolean(state.replay);
  replayOverlay.classList.toggle('hidden', !inReplay);
  soundWidget.classList.toggle('hidden', inReplay);
  if (inReplay) {
    const r = state.replay;
    replaySlowmoPill.classList.toggle('hidden', !r.slowMo);
    const info = r.goalInfo;
    if (info) {
      const anthemPart = info.goalAnthem ? ` · 🎵 ${info.goalAnthem.name}` : '';
      replayScorerPill.textContent = info.isOwnGoal
        ? `⚽ ${info.scorerName} (Kendi Kalesine) · ${info.speedKmh} km/h${anthemPart}`
        : `⚽ ${info.scorerName} · ${info.speedKmh} km/h${anthemPart}`;
    }
    const voted = Array.isArray(r.skippedIds) && r.skippedIds.includes(myId);
    replaySkipBar.classList.toggle('voted', voted);
    replaySkipLabel.innerHTML = voted
      ? '✓ OYLADIN — DİĞER OYUNCULAR BEKLENİYOR'
      : '⏭️ GEÇMEK İÇİN <kbd>SPACE</kbd> BAS';
    replaySkipCount.textContent = `${r.skipCount} / ${r.skipRequired}`;

    replaySkipPips.innerHTML = '';
    for (let i = 0; i < r.skipRequired; i++) {
      const pip = document.createElement('span');
      pip.className = `skip-pip ${i < r.skipCount ? 'filled' : ''}`;
      replaySkipPips.appendChild(pip);
    }
  }

  const me = state.players.find((p) => p.id === myId);
  if (me) {
    const stam = Math.round(me.stamina);
    hudStaminaNum.textContent = String(stam);
    hudStaminaFill.style.width = `${stam}%`;

    const ready = !me.grounded && me.canAirDash;
    hudAirDashBadge.classList.toggle('ready', ready);
    hudAirDashBadge.textContent = ready
      ? '⚡ HAVADA ATILMA HAZIR! (SPACE + YÖN)'
      : me.grounded
        ? '⚡ HAVADA ATILMA: SPACE ×2 + YÖN'
        : '⏳ İnişte yenilenir';
  }
}

function showMatchEnd(data) {
  setScreen('end');
  if (data.winner === 'blue') {
    endTrophy.textContent = '🏆🔵';
    endTitle.textContent = 'MAVİ TAKIM KAZANDI!';
  } else if (data.winner === 'red') {
    endTrophy.textContent = '🏆🔴';
    endTitle.textContent = 'KIRMIZI TAKIM KAZANDI!';
  } else {
    endTrophy.textContent = '🤝';
    endTitle.textContent = 'BERABERE!';
  }
  endScoreline.textContent = `${data.scores.blue} - ${data.scores.red}`;

  endStatsList.innerHTML = '';
  for (const s of data.stats || []) {
    const row = document.createElement('div');
    row.className = 'stat-row';
    row.style.borderLeft = `4px solid ${s.team === 'blue' ? '#2589ff' : '#ff3b3b'}`;
    row.innerHTML = `
      <span>🍞 ${s.name}</span>
      <span>⚽ ${s.goals} Gol &nbsp;·&nbsp; 🧀 ${s.touches} Dokunuş</span>
    `;
    endStatsList.appendChild(row);
  }

  const isHost = currentLobby && currentLobby.hostId === myId;
  btnRematch.classList.toggle('hidden', !isHost);
  btnBackLobby.classList.toggle('hidden', !isHost);
}

// ---- UI Button Wiring ----
document.getElementById('btn-quick-solo').onclick = () => {
  sound.unlock();
  send({ type: 'quick_solo', name: profile.name, cosmetic: profile.cosmetic, goalAnthem: profile.goalAnthem, goalCelebration: profile.goalCelebration });
};

document.getElementById('btn-create-lobby').onclick = () => {
  sound.unlock();
  send({ type: 'create_lobby', name: profile.name, cosmetic: profile.cosmetic, goalAnthem: profile.goalAnthem, goalCelebration: profile.goalCelebration });
};

document.getElementById('btn-join-code').onclick = () => {
  sound.unlock();
  const code = inputRoomCode.value.trim().toUpperCase();
  if (!code) {
    showNotify('Önce bir oda kodu gir!');
    return;
  }
  send({ type: 'join_lobby', code, name: profile.name, cosmetic: profile.cosmetic, goalAnthem: profile.goalAnthem, goalCelebration: profile.goalCelebration });
};

document.getElementById('btn-copy-invite').onclick = async () => {
  if (!currentLobby) return;
  const url = `${location.origin}${location.pathname}?room=${currentLobby.code}`;
  try {
    await navigator.clipboard.writeText(url);
    showNotify(`Davet linki kopyalandı! (${currentLobby.code})`);
  } catch {
    showNotify(`Oda kodu: ${currentLobby.code}`);
  }
};

document.getElementById('btn-leave-lobby').onclick = () => send({ type: 'leave_lobby' });

document.querySelectorAll('[data-switch-team]').forEach((btn) => {
  btn.onclick = () => send({ type: 'switch_team', team: btn.dataset.switchTeam });
});

function emitSettings() {
  if (Number(selDuration.value) === 0 && Number(selScoreLimit.value) === 0) {
    selScoreLimit.value = '5';
  }
  send({
    type: 'update_settings',
    settings: {
      durationSec: Number(selDuration.value),
      scoreLimit: Number(selScoreLimit.value),
      botFill: selBotFill.value,
      mapSize: selMapSize.value,
      goalSize: selGoalSize.value,
      isPublic: true
    }
  });
}
selDuration.onchange = emitSettings;
selScoreLimit.onchange = emitSettings;
selBotFill.onchange = emitSettings;
selMapSize.onchange = emitSettings;
selGoalSize.onchange = emitSettings;

lobbyChatForm.onsubmit = (e) => {
  e.preventDefault();
  const text = lobbyChatInput.value.trim();
  if (!text) return;
  send({ type: 'chat', text });
  lobbyChatInput.value = '';
};

btnStartMatch.onclick = () => {
  sound.unlock();
  send({ type: 'start_match' });
};

btnRematch.onclick = () => {
  sound.unlock();
  send({ type: 'start_match' });
};

btnBackLobby.onclick = () => send({ type: 'return_to_lobby' });
document.getElementById('btn-back-home').onclick = () => send({ type: 'leave_lobby' });

document.getElementById('btn-hud-lobby').onclick = () => {
  if (currentLobby && currentLobby.hostId === myId) {
    send({ type: 'return_to_lobby' });
  } else {
    send({ type: 'leave_lobby' });
  }
};

function updateCameraModeButton() {
  const labels = {
    follow: '📷 Takip',
    ball: '📷 Top',
    stadium: '📷 Saha',
    free: '🎥 Fare'
  };
  btnCamMode.textContent = labels[renderer.cameraMode] || '📷 Takip';
}

btnCamMode.onclick = () => {
  const order = ['follow', 'ball', 'stadium', 'free'];
  const next = order[(order.indexOf(renderer.cameraMode) + 1) % order.length];
  renderer.cycleCameraMode(next);
  updateCameraModeButton();
  btnCamMode.blur();
};

function updateMuteUI(muted) {
  if (btnMutePopover) {
    btnMutePopover.textContent = muted ? '🔇 Sesi Aç (M)' : '🔊 Sesi Kapat (M)';
  }
}

if (btnMutePopover) {
  btnMutePopover.onclick = () => {
    const muted = sound.toggleMute();
    updateMuteUI(muted);
    btnMutePopover.blur();
  };
}

// ---- Minimal Sound Volume Widget Wiring ----
const initGoalPct = Math.round(sound.goalAnthemVolume * 100);
const initSfxPct = Math.round(sound.sfxVolume * 100);
sliderGoalVol.value = String(initGoalPct);
lblGoalVol.textContent = `${initGoalPct}%`;
sliderSfxVol.value = String(initSfxPct);
lblSfxVol.textContent = `${initSfxPct}%`;

btnSoundToggle.onclick = (e) => {
  e.stopPropagation();
  sound.unlock();
  soundPopover.classList.toggle('hidden');
  btnSoundToggle.blur();
};

soundPopover.onclick = (e) => e.stopPropagation();
document.addEventListener('click', () => {
  soundPopover.classList.add('hidden');
});

sliderGoalVol.oninput = () => {
  sound.unlock();
  const pct = Number(sliderGoalVol.value);
  lblGoalVol.textContent = `${pct}%`;
  sound.setGoalAnthemVolume(pct / 100);
};

sliderSfxVol.oninput = () => {
  sound.unlock();
  const pct = Number(sliderSfxVol.value);
  lblSfxVol.textContent = `${pct}%`;
  sound.setSfxVolume(pct / 100);
};

// Free Cam Sensitivity slider inside Settings popover
function syncSensUI(mult) {
  const pct = String(Math.round(mult * 100));
  const txt = `${mult.toFixed(1)}x`;
  if (sliderPopoverSens) sliderPopoverSens.value = pct;
  if (lblPopoverSens) lblPopoverSens.textContent = txt;
}
syncSensUI(renderer.freeCamSensitivity);

if (sliderPopoverSens) {
  sliderPopoverSens.oninput = () => {
    const saved = renderer.setFreeCamSensitivity(Number(sliderPopoverSens.value) / 100);
    syncSensUI(saved);
  };
  sliderPopoverSens.onchange = () => sliderPopoverSens.blur();
}

window.addEventListener('pointerdown', () => sound.unlock(), { once: true });

// ---- Keyboard Input & Camera-Relative Movement ----
function isTypingInInput() {
  const tag = document.activeElement?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function buildInputPayload() {
  let screenForward = 0;
  let screenRight = 0;

  if (keysDown.has('KeyW') || keysDown.has('ArrowUp')) screenForward += 1;
  if (keysDown.has('KeyS') || keysDown.has('ArrowDown')) screenForward -= 1;
  if (keysDown.has('KeyD') || keysDown.has('ArrowRight')) screenRight += 1;
  if (keysDown.has('KeyA') || keysDown.has('ArrowLeft')) screenRight -= 1;

  const basis = renderer.getCameraBasisXZ();
  let moveX = basis.forwardX * screenForward + basis.rightX * screenRight;
  let moveZ = basis.forwardZ * screenForward + basis.rightZ * screenRight;
  const len = Math.hypot(moveX, moveZ);
  if (len > 1) {
    moveX /= len;
    moveZ /= len;
  }

  return {
    type: 'input',
    moveX: Math.round(moveX * 1000) / 1000,
    moveZ: Math.round(moveZ * 1000) / 1000,
    sprint: keysDown.has('ShiftLeft') || keysDown.has('ShiftRight'),
    jumpSeq
  };
}

function sendInputIfNeeded(force = false, urgent = false) {
  if (!isInMatch) return;
  const payload = buildInputPayload();
  const key = `${payload.moveX}|${payload.moveZ}|${payload.sprint ? 1 : 0}|${payload.jumpSeq}`;
  const now = performance.now();
  if (!force && key === lastInputKey && now - lastInputSentAt < 120) {
    return;
  }
  lastInputKey = key;
  lastInputSentAt = now;
  if (urgent) payload._urgent = true;
  send(payload);
}

window.addEventListener('keydown', (e) => {
  if (isTypingInInput()) return;
  sound.unlock();

  if (isInMatch && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    e.preventDefault();
  }

  const wasDown = keysDown.has(e.code);
  keysDown.add(e.code);

  if (isInMatch && e.code === 'Space' && !e.repeat) {
    if (latestGameState?.phase === 'goal_replay') {
      send({ type: 'skip_replay' });
    } else {
      jumpSeq++;
      sendInputIfNeeded(true, true);
    }
  } else if (isInMatch && !wasDown && MOVE_KEYS.has(e.code)) {
    sendInputIfNeeded(false, false);
  }

  if (isInMatch && !e.repeat) {
    if (e.code === 'KeyF') {
      renderer.toggleFreeCam();
      updateCameraModeButton();
    } else if (e.code === 'KeyC') {
      renderer.cycleCameraMode(renderer.cameraMode === 'ball' ? 'follow' : 'ball');
      updateCameraModeButton();
    } else if (e.code === 'KeyV') {
      renderer.cycleCameraMode(renderer.cameraMode === 'stadium' ? 'follow' : 'stadium');
      updateCameraModeButton();
    } else if (e.code === 'KeyM') {
      const muted = sound.toggleMute();
      updateMuteUI(muted);
    } else if (e.code === 'KeyH') {
      hudControls.classList.toggle('hidden');
    } else if (['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
      send({ type: 'quick_chat', slot: Number(e.code.replace('Digit', '')) });
    }
  }
});

window.addEventListener('keyup', (e) => {
  keysDown.delete(e.code);
  if (isInMatch && MOVE_KEYS.has(e.code)) {
    sendInputIfNeeded(false, false);
  }
});

window.addEventListener('blur', () => {
  keysDown.clear();
  if (isInMatch) {
    sendInputIfNeeded(true, false);
  }
});

setInterval(() => {
  if (!isInMatch) return;
  sendInputIfNeeded(false, false);
}, 1000 / 30);

// ---- Render Loop ----
let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  renderer.update(dt, latestGameState, myId, isInMatch, keysDown);

  if (isInMatch && latestGameState) {
    const ind = renderer.getBallScreenIndicator();
    if (ind.visible) {
      ballIndicator.classList.remove('hidden');
      ballIndicator.style.left = `${ind.screenX}%`;
      ballIndicator.style.top = `${ind.screenY}%`;
    } else {
      ballIndicator.classList.add('hidden');
    }
  } else {
    ballIndicator.classList.add('hidden');
  }
}

requestAnimationFrame(animate);
