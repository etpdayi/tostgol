export const TICK_RATE = 60;
export const BROADCAST_RATE = 30;
export const FIXED_DT = 1 / TICK_RATE;

export const ARENA = {
  halfWidth: 32,
  halfLength: 48,
  height: 26,
  cornerRadius: 14,
  wallCurveBottom: 5.5,
  wallCurveTop: 12.5,
  goalHalfWidth: 8.4,
  goalHeight: 8.2,
  goalDepth: 6.5
};

export const PLAYER = {
  radius: 1.35,
  height: 2.3,
  walkSpeed: 22.0,
  sprintSpeed: 35.5,
  groundAccel: 58,
  sprintAccel: 86,
  butterCoastDrag: 0.968,
  airAccel: 32,
  gravity: 34,
  jumpVelocity: 15.6,
  airDashSpeed: 40.0,
  airDashUpVelocity: 8.2,
  airDashDuration: 0.28,
  coyoteTime: 0.12,
  jumpBufferTime: 0.1,
  maxStamina: 100,
  staminaDrain: 30,
  staminaRegen: 26,
  staminaRegenDelay: 0.42,
  staminaMinToStart: 8
};

export const BALL = {
  radius: 2.25,
  gravity: 29,
  groundBounce: 0.56,
  wallBounce: 0.68,
  groundDrag: 0.984,
  rollingDecel: 3.6,
  stopSpeed: 0.25,
  bounceStopVy: 2.8,
  airDrag: 0.994,
  maxSpeed: 68
};

export const BOOST_PADS = {
  radius: 1.65,
  staminaRestore: 45,
  respawnTime: 7,
  positions: [
    { x: -22, z: -30 },
    { x: 22, z: -30 },
    { x: -25, z: -10 },
    { x: 25, z: -10 },
    { x: -25, z: 10 },
    { x: 25, z: 10 },
    { x: -22, z: 30 },
    { x: 22, z: 30 }
  ]
};

export const COSMETICS = {
  breadStyles: [
    { id: 'acik', label: 'Açık Ekmek', crust: '#c98e46', crumb: '#f6d899', grill: '#9c6327' },
    { id: 'altin', label: 'Altın Tost', crust: '#9e5d1e', crumb: '#e8b963', grill: '#6b3910' },
    { id: 'kitir', label: 'Kıtır Kıtır', crust: '#6e3710', crumb: '#c98c3e', grill: '#3d1c07' }
  ],
  toppings: [
    { id: 'kasar', label: 'Bol Kaşar' },
    { id: 'sucuk', label: 'Sucuklu' },
    { id: 'tereyagi', label: 'Tereyağı' },
    { id: 'biber', label: 'Acı Biber' },
    { id: 'gozluk', label: 'Gözlük' },
    { id: 'tac', label: 'Tost Kralı' }
  ]
};

export const QUICK_CHATS = {
  1: 'Güzel Pas!',
  2: 'Harika Gol!',
  3: 'Kaşar Eridi!',
  4: 'Pardon!'
};

export const BOT_NAMES = [
  'Bot Sucuk',
  'Bot Çift Kaşar',
  'Bot Ayvalık',
  'Bot Yengen',
  'Bot Bazlama',
  'Bot Kumru'
];

export const DEFAULT_NAMES = [
  'KaşarlıTost',
  'SucukluTost',
  'ÇiftKaşar',
  'AyvalıkTostu',
  'KıtırEkmek',
  'Tereyağlı'
];

export const DEFAULT_SETTINGS = {
  durationSec: 180,
  scoreLimit: 5,
  botFill: '2v2',
  isPublic: true
};

export const GOAL_ANTHEMS = [
  { id: 'demba_ba', name: '🦅 Demba Ba', url: './demba_ba.mp3' },
  { id: 'cehennem', name: '🔥 Cehennem', url: './cehennem.mp3' },
  { id: 'askin_olayim', name: '🦁 Aşkın Olayım', url: './askin_olayim.mp3' },
  { id: 'wimoweh', name: '🐒 A-Wimoweh', url: './wimoweh.mp3' },
  { id: 'cingenem', name: '💃 Çingenem', url: './cingenem.mp3' },
  { id: 'malibu_hyena', name: '🐺 Animal (Hyena)', url: './malibu_hyena.m4a' },
  { id: 'stadyum_bando', name: '🎺 Stadyum Bando', url: './stadyum_bando.mp3' },
  { id: 'club_bass', name: '⚡ Club Bass', url: './club_bass.mp3' },
  { id: 'trap_808', name: '💣 Trap 808', url: './trap_808.mp3' },
  { id: 'nossa_nossa', name: '🇧🇷 Nossa Nossa', url: './nossa_nossa.mp3' },
  { id: 'none', name: '📢 Sadece Gol Sesi', url: null }
];

export const GOAL_CELEBRATIONS = [
  { id: 'siuu', name: '🐐 SIUUU!' },
  { id: 'halay', name: '🇹🇷 Tost Halayı' },
  { id: 'takla', name: '🤸 Takla + Headspin' },
  { id: 'random', name: '🎲 Rastgele' }
];
