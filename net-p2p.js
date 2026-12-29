import {
  BROADCAST_RATE,
  DEFAULT_SETTINGS,
  FIXED_DT,
  GOAL_ANTHEMS,
  TICK_RATE
} from './constants.js';
import {
  GameRoom,
  sanitizeCosmetic,
  sanitizeGoalAnthem,
  sanitizeGoalCelebration,
  sanitizeName
} from './engine.js';

// PeerJS WebRTC Host-Authoritative Star-Topology Transport
// Enables 100% static GitHub Pages multiplayer with room codes & invite links!

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'tostgoal-room-';
const JOIN_TIMEOUT_MS = 10000;

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' }
    ]
  }
};

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export function createP2PTransport(onMessage) {
  const localId = `p_${Math.random().toString(36).slice(2, 9)}`;
  let mode = null; // 'solo' | 'host' | 'guest' | null
  let peer = null;
  let room = null;
  let tickTimer = null;
  let guestConns = new Map(); // clientId -> DataConnection
  let hostConn = null;
  let joinTimeout = null;

  function emitLocal(payload) {
    try {
      onMessage(payload);
    } catch (err) {
      console.error('[P2P] message handler error:', err);
    }
  }

  function stopLoop() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function startHostLoop() {
    stopLoop();
    let lastMs = performance.now();
    let accum = 0;
    let broadcastCounter = 0;
    const broadcastEvery = Math.max(1, Math.round(TICK_RATE / BROADCAST_RATE));

    tickTimer = setInterval(() => {
      if (!room) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastMs) / 1000);
      lastMs = now;
      accum += dt;

      let stepped = false;
      while (accum >= FIXED_DT) {
        room.step(FIXED_DT);
        accum -= FIXED_DT;
        broadcastCounter++;
        stepped = true;
      }

      if (stepped && broadcastCounter >= broadcastEvery) {
        broadcastCounter = 0;
        room.broadcastSnapshot();
      }
    }, 1000 / TICK_RATE);
  }

  function teardown() {
    stopLoop();
    clearTimeout(joinTimeout);
    joinTimeout = null;

    for (const conn of guestConns.values()) {
      try { conn.close(); } catch {}
    }
    guestConns.clear();

    if (hostConn) {
      try { hostConn.close(); } catch {}
      hostConn = null;
    }
    if (peer) {
      try { peer.destroy(); } catch {}
      peer = null;
    }
    room = null;
    mode = null;
  }

  window.addEventListener('beforeunload', teardown);

  function routeSendFromRoom(clientId, payload) {
    if (clientId === localId) {
      emitLocal(payload);
    } else {
      const conn = guestConns.get(clientId);
      if (conn && conn.open) {
        try {
          conn.send(payload);
        } catch {
          // Ignore dropped frame
        }
      }
    }
  }

  function createSoloMatch(msg) {
    teardown();
    mode = 'solo';
    const code = generateRoomCode();
    room = new GameRoom(code, localId, routeSendFromRoom, {
      ...DEFAULT_SETTINGS,
      botFill: '2v2',
      isPublic: false
    });
    const hostClient = {
      id: localId,
      name: sanitizeName(msg.name),
      cosmetic: sanitizeCosmetic(msg.cosmetic),
      goalAnthem: sanitizeGoalAnthem(msg.goalAnthem),
      goalCelebration: sanitizeGoalCelebration(msg.goalCelebration)
    };
    room.addClient(hostClient, 'blue');
    room.startMatch();
    startHostLoop();
  }

  function createHostedLobby(msg, attempt = 0) {
    teardown();
    if (typeof window.Peer !== 'function') {
      emitLocal({ type: 'error', message: 'PeerJS yüklenemedi. İnternet bağlantını kontrol et.' });
      return;
    }

    mode = 'host';
    const code = generateRoomCode();
    const peerId = `${PEER_PREFIX}${code}`;

    emitLocal({ type: 'status', message: 'Oda kuruluyor...' });

    const p = new window.Peer(peerId, PEER_CONFIG);
    peer = p;

    p.on('open', () => {
      if (peer !== p) return;
      room = new GameRoom(code, localId, routeSendFromRoom, msg.settings || DEFAULT_SETTINGS);
      const hostClient = {
        id: localId,
        name: sanitizeName(msg.name),
        cosmetic: sanitizeCosmetic(msg.cosmetic),
        goalAnthem: sanitizeGoalAnthem(msg.goalAnthem),
        goalCelebration: sanitizeGoalCelebration(msg.goalCelebration)
      };
      room.addClient(hostClient, 'blue');
      room.addSystemChat(`${hostClient.name} lobiyi kurdu! Kodu arkadaşlarına at: ${code}`);
      startHostLoop();
    });

    p.on('connection', (conn) => {
      if (peer !== p || !room) {
        try { conn.close(); } catch {}
        return;
      }
      const guestId = `g_${conn.peer.slice(-8)}_${Math.random().toString(36).slice(2, 5)}`;
      let joined = false;

      conn.on('open', () => {
        guestConns.set(guestId, conn);
        conn.send({ type: 'assign_id', id: guestId });
      });

      conn.on('data', (data) => {
        if (!room || !data || typeof data !== 'object') return;
        if (data.type === 'guest_hello' && !joined) {
          joined = true;
          const guestClient = {
            id: guestId,
            name: sanitizeName(data.name),
            cosmetic: sanitizeCosmetic(data.cosmetic),
            goalAnthem: sanitizeGoalAnthem(data.goalAnthem),
            goalCelebration: sanitizeGoalCelebration(data.goalCelebration)
          };
          room.addClient(guestClient);
          room.addSystemChat(`${guestClient.name} lobiye katıldı!`);
          if (room.phase !== 'lobby' && room.phase !== 'match_end') {
            conn.send({ type: 'match_started' });
          }
          return;
        }
        if (joined) {
          room.handleClientMessage(guestId, data);
        }
      });

      const handleLeave = () => {
        guestConns.delete(guestId);
        if (joined && room) {
          const leaving = room.clients.get(guestId);
          room.removeClient(guestId);
          if (leaving) room.addSystemChat(`${leaving.name} odadan ayrıldı.`);
        }
      };
      conn.on('close', handleLeave);
      conn.on('error', handleLeave);
    });

    p.on('error', (err) => {
      if (peer !== p) return;
      if (err?.type === 'unavailable-id' && attempt < 3) {
        createHostedLobby(msg, attempt + 1);
        return;
      }
      emitLocal({ type: 'error', message: `Oda kurma hatası: ${err?.type || 'bağlantı hatası'}` });
      teardown();
    });
  }

  function joinHostedLobby(msg) {
    const code = String(msg.code || '').trim().toUpperCase();
    if (!code) {
      emitLocal({ type: 'error', message: 'Önce bir oda kodu gir!' });
      return;
    }
    if (typeof window.Peer !== 'function') {
      emitLocal({ type: 'error', message: 'PeerJS yüklenemedi. İnternet bağlantını kontrol et.' });
      return;
    }

    teardown();
    mode = 'guest';
    emitLocal({ type: 'status', message: `"${code}" odasına bağlanılıyor...` });

    const p = new window.Peer(PEER_CONFIG);
    peer = p;

    joinTimeout = setTimeout(() => {
      if (mode === 'guest' && (!hostConn || !hostConn.open)) {
        emitLocal({ type: 'error', message: `"${code}" odası bulunamadı veya zaman aşımına uğradı.` });
        teardown();
      }
    }, JOIN_TIMEOUT_MS);

    p.on('open', () => {
      if (peer !== p) return;
      const conn = p.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      hostConn = conn;

      conn.on('open', () => {
        clearTimeout(joinTimeout);
        conn.send({
          type: 'guest_hello',
          name: sanitizeName(msg.name),
          cosmetic: sanitizeCosmetic(msg.cosmetic),
          goalAnthem: sanitizeGoalAnthem(msg.goalAnthem),
          goalCelebration: sanitizeGoalCelebration(msg.goalCelebration)
        });
      });

      conn.on('data', (data) => {
        if (!data || typeof data !== 'object') return;
        emitLocal(data);
      });

      conn.on('close', () => {
        if (hostConn === conn) {
          emitLocal({ type: 'error', message: 'Oda lideriyle bağlantı koptu.' });
          teardown();
          emitLocal({ type: 'left_lobby' });
        }
      });

      conn.on('error', () => {
        if (hostConn === conn) {
          emitLocal({ type: 'error', message: `"${code}" odasına bağlanılamadı.` });
          teardown();
        }
      });
    });

    p.on('error', (err) => {
      if (peer !== p) return;
      clearTimeout(joinTimeout);
      const reason =
        err?.type === 'peer-unavailable'
          ? `"${code}" kodlu oda bulunamadı!`
          : `Bağlantı hatası: ${err?.type || 'bilinmiyor'}`;
      emitLocal({ type: 'error', message: reason });
      teardown();
    });
  }

  function send(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'quick_solo') {
      createSoloMatch(msg);
      return;
    }
    if (msg.type === 'create_lobby') {
      createHostedLobby(msg);
      return;
    }
    if (msg.type === 'join_lobby') {
      joinHostedLobby(msg);
      return;
    }
    if (msg.type === 'leave_lobby') {
      teardown();
      emitLocal({ type: 'left_lobby' });
      return;
    }

    if ((mode === 'host' || mode === 'solo') && room) {
      room.handleClientMessage(localId, msg);
    } else if (mode === 'guest' && hostConn && hostConn.open) {
      try {
        hostConn.send(msg);
      } catch {
        // Ignore transient send error
      }
    }
  }

  // Emit initial welcome immediately on next microtask
  Promise.resolve().then(() => {
    emitLocal({
      type: 'welcome',
      id: localId,
      goalAnthems: GOAL_ANTHEMS
    });
  });

  return { send, teardown };
}
