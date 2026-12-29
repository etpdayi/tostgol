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
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
    ]
  }
};

const HOST_MAX_BUFFERED_BYTES = 16384;
const GUEST_MAX_BUFFERED_BYTES = 8192;
const PING_INTERVAL_MS = 2000;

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
  let guestConns = new Map(); // clientId -> reliable DataConnection
  let guestFastConns = new Map(); // clientId -> unreliable DataConnection
  let guestLastPhase = new Map(); // clientId -> last sent phase string
  let guestLastInputSeq = new Map(); // clientId -> last accepted input _seq
  let hostConn = null; // reliable DataConnection to host
  let hostFastConn = null; // unreliable DataConnection to host
  let joinTimeout = null;
  let pingTimer = null;
  let initialPingTimeout = null;
  let smoothedPing = null;
  let lastStateSeq = 0;
  let clientInputSeq = 0;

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

  function stopPing() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    if (initialPingTimeout) {
      clearTimeout(initialPingTimeout);
      initialPingTimeout = null;
    }
  }

  function cleanupGuest(targetId) {
    guestConns.delete(targetId);
    const fast = guestFastConns.get(targetId);
    guestFastConns.delete(targetId);
    guestLastPhase.delete(targetId);
    guestLastInputSeq.delete(targetId);
    if (fast) {
      try { fast.close(); } catch {}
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
      const dt = Math.min(0.05, (now - lastMs) / 1000);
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
    stopPing();
    clearTimeout(joinTimeout);
    joinTimeout = null;

    for (const conn of guestFastConns.values()) {
      try { conn.close(); } catch {}
    }
    guestFastConns.clear();
    guestLastPhase.clear();
    guestLastInputSeq.clear();

    for (const conn of guestConns.values()) {
      try { conn.close(); } catch {}
    }
    guestConns.clear();

    if (hostFastConn) {
      const f = hostFastConn;
      hostFastConn = null;
      try { f.close(); } catch {}
    }
    if (hostConn) {
      const c = hostConn;
      hostConn = null;
      try { c.close(); } catch {}
    }
    if (peer) {
      try { peer.destroy(); } catch {}
      peer = null;
    }
    room = null;
    mode = null;
    smoothedPing = null;
    lastStateSeq = 0;
    clientInputSeq = 0;
  }

  window.addEventListener('beforeunload', teardown);

  function routeSendFromRoom(clientId, payload) {
    if (clientId === localId) {
      emitLocal(payload);
      return;
    }

    const relConn = guestConns.get(clientId);
    if (!relConn || !relConn.open) return;

    if (payload.type === 'state') {
      const hasEvents = Array.isArray(payload.events) && payload.events.length > 0;
      const phaseChanged = guestLastPhase.get(clientId) !== payload.phase;
      guestLastPhase.set(clientId, payload.phase);

      const isVolatile = !hasEvents && !phaseChanged;
      const fastConn = guestFastConns.get(clientId);
      const targetConn = isVolatile && fastConn && fastConn.open ? fastConn : relConn;

      if (isVolatile) {
        const dc = targetConn?.dataChannel;
        if (dc && dc.bufferedAmount > HOST_MAX_BUFFERED_BYTES) {
          return;
        }
      }

      try {
        targetConn.send(payload);
      } catch {
        // Ignore dropped frame
      }
      return;
    }

    try {
      relConn.send(payload);
    } catch {
      // Ignore transient send error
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
    emitLocal({ type: 'net_stats', ping: 0, mode: 'solo', fastChannel: false });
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
      const handleKick = (targetId) => {
        const conn = guestConns.get(targetId);
        const fast = guestFastConns.get(targetId);
        guestConns.delete(targetId);
        guestFastConns.delete(targetId);
        guestLastPhase.delete(targetId);
        guestLastInputSeq.delete(targetId);
        setTimeout(() => {
          try { if (fast) fast.close(); } catch {}
          try { if (conn) conn.close(); } catch {}
        }, 260);
      };
      room = new GameRoom(code, localId, routeSendFromRoom, msg.settings || DEFAULT_SETTINGS, handleKick);
      const hostClient = {
        id: localId,
        name: sanitizeName(msg.name),
        cosmetic: sanitizeCosmetic(msg.cosmetic),
        goalAnthem: sanitizeGoalAnthem(msg.goalAnthem),
        goalCelebration: sanitizeGoalCelebration(msg.goalCelebration)
      };
      room.addClient(hostClient, 'blue');
      room.addSystemChat(`${hostClient.name} lobiyi kurdu! Kodu arkadaşlarına at: ${code}`);
      emitLocal({ type: 'net_stats', ping: 0, mode: 'host', fastChannel: false });
      startHostLoop();
    });

    p.on('connection', (conn) => {
      if (peer !== p || !room) {
        try { conn.close(); } catch {}
        return;
      }

      // Secondary unreliable/unordered channel for low-latency state & input packets
      if (conn.label === 'unrel') {
        const gid = conn.metadata?.guestId;
        if (!gid || !guestConns.has(gid)) {
          try { conn.close(); } catch {}
          return;
        }
        conn.on('open', () => {
          if (!guestConns.has(gid)) {
            try { conn.close(); } catch {}
            return;
          }
          guestFastConns.set(gid, conn);
        });
        conn.on('data', (data) => {
          if (!room || !data || typeof data !== 'object') return;
          if (data.type === 'ping') {
            try { conn.send({ type: 'pong', t: data.t }); } catch {}
            return;
          }
          if (data.type === 'input') {
            if (typeof data._seq === 'number') {
              const prev = guestLastInputSeq.get(gid) || 0;
              if (data._seq <= prev) return;
              guestLastInputSeq.set(gid, data._seq);
            }
            room.handleClientMessage(gid, data);
          }
        });
        const dropFast = () => {
          if (guestFastConns.get(gid) === conn) {
            guestFastConns.delete(gid);
          }
        };
        conn.on('close', dropFast);
        conn.on('error', dropFast);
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
        if (data.type === 'ping') {
          try { conn.send({ type: 'pong', t: data.t }); } catch {}
          return;
        }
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
            room.broadcastRoster(guestId);
          }
          return;
        }
        if (joined) {
          if (data.type === 'input' && typeof data._seq === 'number') {
            const prev = guestLastInputSeq.get(guestId) || 0;
            if (data._seq <= prev) return;
            guestLastInputSeq.set(guestId, data._seq);
          }
          room.handleClientMessage(guestId, data);
        }
      });

      const handleLeave = () => {
        cleanupGuest(guestId);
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

    function sendPing() {
      if (mode !== 'guest') return;
      const target = hostFastConn && hostFastConn.open ? hostFastConn : hostConn;
      if (!target || !target.open) return;
      try {
        target.send({ type: 'ping', t: performance.now() });
      } catch {}
    }

    function handleIncomingData(data, fromFast) {
      if (!data || typeof data !== 'object') return;

      if (data.type === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - data.t));
        smoothedPing = smoothedPing == null ? rtt : Math.round(smoothedPing * 0.7 + rtt * 0.3);
        emitLocal({
          type: 'net_stats',
          ping: smoothedPing,
          rawPing: rtt,
          mode: 'guest',
          fastChannel: Boolean(hostFastConn && hostFastConn.open)
        });
        return;
      }

      if (data.type === 'kicked') {
        emitLocal(data);
        teardown();
        return;
      }

      if (data.type === 'assign_id') {
        emitLocal(data);
        if (peer === p && !hostFastConn) {
          try {
            const fast = p.connect(`${PEER_PREFIX}${code}`, {
              label: 'unrel',
              reliable: false,
              serialization: 'json',
              metadata: { guestId: data.id }
            });
            hostFastConn = fast;
            fast.on('data', (d) => handleIncomingData(d, true));
            fast.on('close', () => {
              if (hostFastConn === fast) hostFastConn = null;
            });
            fast.on('error', () => {
              if (hostFastConn === fast) hostFastConn = null;
            });
          } catch {}
        }
        stopPing();
        initialPingTimeout = setTimeout(sendPing, 400);
        pingTimer = setInterval(sendPing, PING_INTERVAL_MS);
        return;
      }

      if (data.type === 'match_started' || (data.type === 'lobby_state' && data.phase === 'lobby')) {
        lastStateSeq = 0;
        emitLocal(data);
        return;
      }

      if (data.type === 'state') {
        if (typeof data._seq === 'number') {
          if (data._seq <= lastStateSeq) {
            if (!fromFast && Array.isArray(data.events) && data.events.length > 0) {
              emitLocal({ type: 'state_events', events: data.events });
            }
            return;
          }
          lastStateSeq = data._seq;
        }
        emitLocal(data);
        return;
      }

      emitLocal(data);
    }

    p.on('open', () => {
      if (peer !== p) return;
      const conn = p.connect(`${PEER_PREFIX}${code}`, {
        label: 'rel',
        reliable: true,
        serialization: 'json'
      });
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

      conn.on('data', (data) => handleIncomingData(data, false));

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
    } else if (mode === 'guest') {
      if (msg.type === 'input') {
        const isUrgent = Boolean(msg._urgent);
        const payload = {
          type: 'input',
          moveX: msg.moveX,
          moveZ: msg.moveZ,
          sprint: msg.sprint,
          jumpSeq: msg.jumpSeq,
          _seq: ++clientInputSeq
        };
        const target = hostFastConn && hostFastConn.open ? hostFastConn : hostConn;
        if (!target || !target.open) return;
        if (!isUrgent) {
          const dc = target?.dataChannel;
          if (dc && dc.bufferedAmount > GUEST_MAX_BUFFERED_BYTES) return;
        }
        try {
          target.send(payload);
        } catch {
          // Ignore transient send error
        }
      } else if (hostConn && hostConn.open) {
        try {
          hostConn.send(msg);
        } catch {
          // Ignore transient send error
        }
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
