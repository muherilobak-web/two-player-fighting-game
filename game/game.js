'use strict';
/* Duel Elemen — Bara vs Ombak.
   Game duel dua pemain di satu layar: Bara (api) melawan Ombak (air).
   Semua gambar digambar dengan canvas 2D, semua suara dibuat dengan
   WebAudio, semua keacakan memakai benih tetap (seed 1) supaya dua kali
   jalan menghasilkan adegan yang sama. Tidak ada permintaan jaringan. */

var CANVAS_WIDTH = 1280;
var CANVAS_HEIGHT = 720;
var GROUND_Y = 600;
var ARENA_LEFT = 70;
var ARENA_RIGHT = 1210;
var GRAVITY = 0.7;
var WALK_SPEED = 4.2;
var JUMP_SPEED = -14.5;
var ROUND_TIME_SECONDS = 60;
var ROUNDS_TO_WIN = 2;
var PROJECTILE_COOLDOWN_FRAMES = 72; /* sekitar 1,2 detik pada 60 fps */
var PUNCH_DAMAGE = 6;
var KICK_DAMAGE = 10;
var PROJECTILE_DAMAGE = 8;
var BLOCKED_DAMAGE = 1;

var canvas = document.getElementById('game');
var ctx = canvas.getContext('2d');

/* ---------- benih tetap: semua keacakan deterministik ---------- */
function parseSeed() {
  var params = new URLSearchParams(window.location.search);
  var raw = parseInt(params.get('seed') || '1', 10);
  if (isNaN(raw) || raw <= 0) { raw = 1; }
  return raw;
}
var SEED = parseSeed();
var SHOT = new URLSearchParams(window.location.search).get('shot') || '';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
var rng = mulberry32(SEED);
function randRange(min, max) { return min + rng() * (max - min); }
function pick(list) { return list[Math.floor(rng() * list.length)]; }

/* ---------- suara sederhana dari WebAudio, tanpa file luar ---------- */
var audioCtx = null;
var muted = false;
var muteBtn = document.getElementById('muteBtn');

function ensureAudio() {
  if (!audioCtx) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    } catch (e) { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') { audioCtx.resume(); }
  return audioCtx;
}

function playTone(freqStart, freqEnd, duration, type, volume) {
  if (muted) { return; }
  var ac = ensureAudio();
  if (!ac) { return; }
  var osc = ac.createOscillator();
  var gain = ac.createGain();
  var now = ac.currentTime;
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), now + duration);
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(ac.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playPunchSound() { playTone(180, 55, 0.12, 'square', 0.22); }
function playKickSound() { playTone(120, 40, 0.18, 'sawtooth', 0.26); }
function playJumpSound() { playTone(280, 620, 0.16, 'sine', 0.14); }
function playShootSound() { playTone(900, 220, 0.22, 'sawtooth', 0.16); }
function playBlockSound() { playTone(520, 520, 0.07, 'triangle', 0.14); }
function playKoSound() { playTone(90, 30, 0.7, 'sawtooth', 0.3); }
function playCheerSound() {
  if (muted) { return; }
  var notes = [523, 659, 784, 1047, 784, 1047];
  var ac = ensureAudio();
  if (!ac) { return; }
  for (var i = 0; i < notes.length; i++) {
    (function (freq, delay) {
      setTimeout(function () { playTone(freq, freq, 0.22, 'triangle', 0.16); }, delay);
    })(notes[i], i * 130);
  }
}

function setMuted(value) {
  muted = value;
  if (muteBtn) { muteBtn.textContent = muted ? 'Suara: Bisu' : 'Suara: Nyala'; }
}
if (muteBtn) {
  muteBtn.addEventListener('click', function () { setMuted(!muted); });
}

/* ---------- masukan keyboard ---------- */
var keysDown = {};
var keysPressed = {}; /* ditekan pada frame ini saja */

var PREVENT_DEFAULT_KEYS = [
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Comma', 'Period', 'Slash'
];

window.addEventListener('keydown', function (e) {
  if (PREVENT_DEFAULT_KEYS.indexOf(e.code) !== -1) { e.preventDefault(); }
  if (!keysDown[e.code]) { keysPressed[e.code] = true; }
  keysDown[e.code] = true;
  ensureAudio();
});
window.addEventListener('keyup', function (e) {
  keysDown[e.code] = false;
});
window.addEventListener('blur', function () { keysDown = {}; });

function consumePressed(code) {
  if (keysPressed[code]) { keysPressed[code] = false; return true; }
  return false;
}
function clearPressed() { keysPressed = {}; }

/* Kontrol pemain 1 (Bara, sisi kiri keyboard) dan pemain 2 (Ombak). */
var CONTROLS_P1 = {
  left: 'KeyA', right: 'KeyD', jump: 'KeyW', block: 'KeyS',
  punch: 'KeyF', kick: 'KeyG', projectile: 'KeyH'
};
var CONTROLS_P2 = {
  left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp', block: 'ArrowDown',
  punch: 'Comma', kick: 'Period', projectile: 'Slash'
};

/* ---------- petarung ---------- */
function Fighter(config) {
  this.name = config.name;
  this.title = config.title;
  this.colorMain = config.colorMain;
  this.colorDark = config.colorDark;
  this.colorLight = config.colorLight;
  this.colorGlow = config.colorGlow;
  this.element = config.element; /* 'api' atau 'air' */
  this.startX = config.startX;
  this.controls = config.controls;
  this.resetForRound();
  this.wins = 0;
}

Fighter.prototype.resetForRound = function () {
  this.x = this.startX;
  this.y = GROUND_Y;
  this.vx = 0;
  this.vy = 0;
  this.width = 84;
  this.height = 205;
  this.facing = this.startX < CANVAS_WIDTH / 2 ? 1 : -1;
  this.hp = 100;
  this.state = 'idle';
  this.stateTimer = 0;
  this.attackHasHit = false;
  this.projectileCooldown = 0;
  this.blockMeter = 100;
  this.guardBreakTimer = 0;
  this.onGround = true;
  this.walkPhase = 0;
  this.hitFlash = 0;
};

Fighter.prototype.centerX = function () { return this.x; };
Fighter.prototype.topY = function () { return this.y - this.height; };
Fighter.prototype.isBusy = function () {
  return this.state === 'punch' || this.state === 'kick' ||
    this.state === 'projectile' || this.state === 'hit' ||
    this.state === 'guardbreak' || this.state === 'ko' || this.state === 'win';
};
Fighter.prototype.isBlocking = function () {
  return this.state === 'block' && this.guardBreakTimer <= 0 && this.blockMeter > 0;
};

/* Serangan jarak dekat: cepat, jangkauan pendek. */
Fighter.prototype.punch = function () {
  if (this.isBusy()) { return; }
  this.state = 'punch';
  this.stateTimer = 0;
  this.attackHasHit = false;
  playPunchSound();
};

/* Tendangan jarak menengah: lebih lambat, jangkauan lebih jauh, dorongan. */
Fighter.prototype.kick = function () {
  if (this.isBusy()) { return; }
  this.state = 'kick';
  this.stateTimer = 0;
  this.attackHasHit = false;
  playKickSound();
};

/* Proyektil jarak jauh: terbang lurus, ada jeda antar tembakan. */
Fighter.prototype.fireProjectile = function (projectiles) {
  if (this.isBusy() || this.projectileCooldown > 0) { return; }
  this.state = 'projectile';
  this.stateTimer = 0;
  this.attackHasHit = false;
  this.projectileCooldown = PROJECTILE_COOLDOWN_FRAMES;
  var px = this.x + this.facing * 62;
  var py = this.y - 132;
  projectiles.push({
    x: px, y: py, vx: this.facing * 9.5, owner: this,
    damage: PROJECTILE_DAMAGE, element: this.element,
    color: this.colorLight, radius: 15, alive: true
  });
  playShootSound();
};

/* Bertahan: mengurangi kerusakan menjadi 1 dan menahan dorongan. */
Fighter.prototype.block = function () {
  if (this.isBusy() || this.guardBreakTimer > 0 || this.blockMeter <= 0) { return; }
  this.state = 'block';
  this.stateTimer = 0;
};

Fighter.prototype.takeHit = function (damage, knockback, attackerFacing, game) {
  if (this.state === 'ko') { return; }
  var blocked = this.isBlocking() &&
    ((attackerFacing > 0 && this.facing < 0) || (attackerFacing < 0 && this.facing > 0));
  if (blocked) {
    this.hp = Math.max(0, this.hp - BLOCKED_DAMAGE);
    this.blockMeter -= 22;
    game.spawnBlockSpark(this.x + attackerFacing * -40, this.y - 120, this.colorLight);
    playBlockSound();
    if (this.blockMeter <= 0) {
      this.blockMeter = 0;
      this.guardBreakTimer = 60;
      this.state = 'guardbreak';
      this.stateTimer = 0;
      game.addShake(7);
    }
    return;
  }
  this.hp = Math.max(0, this.hp - damage);
  this.state = 'hit';
  this.stateTimer = 0;
  this.hitFlash = 8;
  this.vx = attackerFacing * knockback;
  if (this.hp <= 0) {
    this.state = 'ko';
    this.stateTimer = 0;
    this.vy = -6;
  }
};

Fighter.prototype.update = function (opponent, projectiles, game) {
  var c = this.controls;
  if (this.projectileCooldown > 0) { this.projectileCooldown--; }
  if (this.guardBreakTimer > 0) { this.guardBreakTimer--; }
  if (this.hitFlash > 0) { this.hitFlash--; }
  if (this.stateTimer < 10000) { this.stateTimer++; }

  /* Pulih meter blok saat tidak sedang memblokir. */
  if (this.state !== 'block' && this.guardBreakTimer <= 0) {
    this.blockMeter = Math.min(100, this.blockMeter + 0.25);
  }

  var busy = this.isBusy();
  var wantBlock = !!keysDown[c.block];

  if (this.state === 'ko' || this.state === 'win') {
    /* Terjatuh atau berpose: tidak bisa bergerak. */
    if (this.state === 'ko') {
      this.vy += GRAVITY;
      this.y += this.vy;
      if (this.y >= GROUND_Y) { this.y = GROUND_Y; this.vy = 0; }
    }
    this.vx *= 0.8;
    this.x += this.vx;
    return;
  }

  if (this.state === 'hit' && this.stateTimer > 14) {
    this.state = 'idle'; this.stateTimer = 0;
  }
  if (this.state === 'guardbreak' && this.guardBreakTimer <= 0) {
    this.state = 'idle'; this.stateTimer = 0;
  }
  if (this.state === 'punch' && this.stateTimer > 16) {
    this.state = 'idle'; this.stateTimer = 0;
  }
  if (this.state === 'kick' && this.stateTimer > 26) {
    this.state = 'idle'; this.stateTimer = 0;
  }
  if (this.state === 'projectile' && this.stateTimer > 20) {
    this.state = 'idle'; this.stateTimer = 0;
  }

  /* Arah hadap selalu mengarah ke lawan. */
  if (opponent.x > this.x) { this.facing = 1; } else { this.facing = -1; }

  /* Gerakan hanya saat tidak sibuk menyerang atau terpukul. */
  if (!this.isBusy()) {
    var move = 0;
    if (keysDown[c.left]) { move -= 1; }
    if (keysDown[c.right]) { move += 1; }
    this.vx = move * WALK_SPEED;
    if (move !== 0) {
      this.state = 'walk';
      this.walkPhase += 0.25;
    } else if (this.state === 'walk') {
      this.state = 'idle';
    }

    if (wantBlock && this.onGround) {
      this.block();
      this.vx = 0;
    } else if (this.state === 'block' && !wantBlock) {
      this.state = 'idle';
    }

    if (consumePressed(c.jump) && this.onGround) {
      this.vy = JUMP_SPEED;
      this.onGround = false;
      this.state = 'jump';
      playJumpSound();
    }
    if (consumePressed(c.punch)) { this.punch(); }
    if (consumePressed(c.kick)) { this.kick(); }
    if (consumePressed(c.projectile)) { this.fireProjectile(projectiles); }
  } else if (this.state === 'block' && !wantBlock) {
    this.state = 'idle';
  }

  /* Fisika lompat dan gravitasi. */
  if (this.state === 'hit') { this.vx *= 0.88; }
  this.vy += GRAVITY;
  this.x += this.vx;
  this.y += this.vy;
  if (this.y >= GROUND_Y) {
    this.y = GROUND_Y;
    this.vy = 0;
    if (!this.onGround && this.state === 'jump') { this.state = 'idle'; }
    this.onGround = true;
  } else {
    this.onGround = false;
  }

  /* Tetap di dalam arena. */
  if (this.x < ARENA_LEFT + this.width / 2) { this.x = ARENA_LEFT + this.width / 2; }
  if (this.x > ARENA_RIGHT - this.width / 2) { this.x = ARENA_RIGHT - this.width / 2; }

  /* Serangan jarak dekat mengenai lawan sekali per ayunan. */
  if (!this.attackHasHit && (this.state === 'punch' || this.state === 'kick')) {
    var reach = this.state === 'punch' ? 108 : 152;
    var damage = this.state === 'punch' ? PUNCH_DAMAGE : KICK_DAMAGE;
    var activeFrom = this.state === 'punch' ? 5 : 8;
    var activeTo = this.state === 'punch' ? 12 : 18;
    if (this.stateTimer >= activeFrom && this.stateTimer <= activeTo) {
      var dx = opponent.x - this.x;
      var inFront = (this.facing > 0 && dx > 0) || (this.facing < 0 && dx < 0);
      var verticalOverlap = Math.abs(opponent.y - this.y) < 190;
      if (inFront && Math.abs(dx) < reach + opponent.width / 2 && verticalOverlap) {
        this.attackHasHit = true;
        var knock = this.state === 'kick' ? 7 : 3.5;
        opponent.takeHit(damage, knock, this.facing, game);
        var hx = opponent.x - this.facing * 34;
        var hy = opponent.y - 125;
        game.spawnHitSparks(hx, hy, this.colorLight, this.state === 'kick' ? 26 : 16);
        if (this.state === 'kick') { game.addShake(9); } else { game.addShake(4); }
      }
    }
  }
};

/* ---------- partikel dan guncangan layar ---------- */
function makeGameState() {
  return {
    particles: [],
    projectiles: [],
    shake: 0,
    shakeX: 0,
    shakeY: 0
  };
}

function spawnHitSparks(game, x, y, color, count) {
  for (var i = 0; i < count; i++) {
    var angle = rng() * Math.PI * 2;
    var speed = randRange(2, 8);
    game.particles.push({
      x: x, y: y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.5,
      life: randRange(18, 34), maxLife: 34,
      size: randRange(3, 8), color: pick([color, '#ffffff', '#ffd23f']),
      gravity: 0.25
    });
  }
}

function spawnBlockSpark(game, x, y, color) {
  for (var i = 0; i < 10; i++) {
    var angle = rng() * Math.PI * 2;
    game.particles.push({
      x: x, y: y,
      vx: Math.cos(angle) * 4, vy: Math.sin(angle) * 4,
      life: 14, maxLife: 14, size: 3, color: color, gravity: 0
    });
  }
}

function spawnRingBurst(game, x, y, color) {
  for (var i = 0; i < 30; i++) {
    var angle = (i / 30) * Math.PI * 2;
    game.particles.push({
      x: x, y: y,
      vx: Math.cos(angle) * 6, vy: Math.sin(angle) * 6,
      life: 26, maxLife: 26, size: 5, color: color, gravity: 0
    });
  }
}

/* ---------- permainan ---------- */
function Game() {
  this.fighters = [
    new Fighter({
      name: 'BARA', title: 'Bara — Penguasa Api', element: 'api',
      colorMain: '#e8491d', colorDark: '#8f1d05', colorLight: '#ffb347',
      colorGlow: '#ff7a18', startX: 420, controls: CONTROLS_P1
    }),
    new Fighter({
      name: 'OMBAK', title: 'Ombak — Penguasa Air', element: 'air',
      colorMain: '#1d7fe8', colorDark: '#0a3d7a', colorLight: '#7fe3f5',
      colorGlow: '#37c8e8', startX: 860, controls: CONTROLS_P2
    })
  ];
  this.particles = [];
  this.projectiles = [];
  this.shake = 0;
  this.phase = 'versus'; /* versus | fight | koPause | roundOver | matchEnd | paused */
  this.phaseTimer = 0;
  this.roundNumber = 1;
  this.roundTimerFrames = ROUND_TIME_SECONDS * 60;
  this.roundWinner = null;
  this.matchWinner = null;
  this.announceText = '';
  this.announceTimer = 0;
  this.buttons = [];
  this.shotMode = SHOT;
  this.cheerPlayed = false;
}

Game.prototype.bara = function () { return this.fighters[0]; };
Game.prototype.ombak = function () { return this.fighters[1]; };

Game.prototype.spawnHitSparks = function (x, y, color, count) {
  spawnHitSparks(this, x, y, color, count);
};
Game.prototype.spawnBlockSpark = function (x, y, color) {
  spawnBlockSpark(this, x, y, color);
};
Game.prototype.addShake = function (amount) {
  this.shake = Math.max(this.shake, amount);
};

Game.prototype.resetMatch = function () {
  this.fighters[0].wins = 0;
  this.fighters[1].wins = 0;
  this.roundNumber = 1;
  this.matchWinner = null;
  this.roundWinner = null;
  this.startRound();
};

Game.prototype.startRound = function () {
  this.fighters[0].resetForRound();
  this.fighters[1].resetForRound();
  this.projectiles = [];
  this.particles = [];
  this.roundTimerFrames = ROUND_TIME_SECONDS * 60;
  this.phase = 'versus';
  this.phaseTimer = 0;
  this.announceText = 'RONDE ' + this.roundNumber;
  this.announceTimer = 110;
  this.cheerPlayed = false;
};

/* Pewaktu ronde: berkurang satu detik tiap 60 frame selama bertarung. */
Game.prototype.updateRoundTimer = function () {
  if (this.phase !== 'fight') { return; }
  this.roundTimerFrames--;
  if (this.roundTimerFrames <= 0) {
    this.roundTimerFrames = 0;
    this.endRoundByTime();
  }
};

Game.prototype.remainingSeconds = function () {
  return Math.ceil(this.roundTimerFrames / 60);
};

Game.prototype.endRoundByTime = function () {
  var a = this.fighters[0];
  var b = this.fighters[1];
  if (a.hp === b.hp) {
    this.roundWinner = null;
    this.announceText = 'SERI!';
  } else if (a.hp > b.hp) {
    this.roundWinner = a;
    a.wins++;
  } else {
    this.roundWinner = b;
    b.wins++;
  }
  this.beginRoundOver();
};

Game.prototype.checkKnockout = function () {
  if (this.phase !== 'fight') { return; }
  var a = this.fighters[0];
  var b = this.fighters[1];
  if (a.hp <= 0 || b.hp <= 0) {
    this.roundWinner = a.hp <= 0 ? b : a;
    this.roundWinner.wins++;
    this.phase = 'koPause';
    this.phaseTimer = 0;
    this.announceText = 'K.O.!';
    this.announceTimer = 95;
    this.addShake(14);
    spawnRingBurst(this, this.roundWinner.x, this.roundWinner.y - 130, this.roundWinner.colorLight);
    playKoSound();
  }
};

Game.prototype.beginRoundOver = function () {
  this.phase = 'roundOver';
  this.phaseTimer = 0;
  if (this.roundWinner) {
    this.announceText = this.roundWinner.name + ' MENANG RONDE ' + this.roundNumber;
    if (this.roundWinner.wins >= ROUNDS_TO_WIN) {
      this.matchWinner = this.roundWinner;
    }
  }
  this.announceTimer = 160;
};

/* Kedua petarung saling bertabrakan, tidak bisa menembus satu sama lain. */
Game.prototype.separateFighters = function () {
  var a = this.fighters[0];
  var b = this.fighters[1];
  var minGap = 72;
  var dx = b.x - a.x;
  var verticalOverlap = Math.abs(a.y - b.y) < 180;
  if (verticalOverlap && Math.abs(dx) < minGap) {
    var push = (minGap - Math.abs(dx)) / 2;
    var dir = dx >= 0 ? 1 : -1;
    a.x -= dir * push;
    b.x += dir * push;
    if (a.x < ARENA_LEFT + a.width / 2) { a.x = ARENA_LEFT + a.width / 2; }
    if (b.x > ARENA_RIGHT - b.width / 2) { b.x = ARENA_RIGHT - b.width / 2; }
  }
};

Game.prototype.updateProjectiles = function () {
  for (var i = 0; i < this.projectiles.length; i++) {
    var p = this.projectiles[i];
    if (!p.alive) { continue; }
    p.x += p.vx;
    if (p.x < ARENA_LEFT - 40 || p.x > ARENA_RIGHT + 40) { p.alive = false; continue; }
    for (var j = 0; j < this.fighters.length; j++) {
      var f = this.fighters[j];
      if (f === p.owner || f.state === 'ko') { continue; }
      var dx = Math.abs(p.x - f.x);
      var dy = Math.abs(p.y - (f.y - 110));
      if (dx < f.width / 2 + p.radius && dy < 110) {
        p.alive = false;
        var wasBlocking = f.isBlocking();
        f.takeHit(p.damage, 5, p.vx > 0 ? 1 : -1, this);
        this.spawnHitSparks(p.x, p.y, p.color, wasBlocking ? 8 : 20);
        if (!wasBlocking) { this.addShake(8); }
        break;
      }
    }
  }
  this.projectiles = this.projectiles.filter(function (p) { return p.alive; });
};

Game.prototype.updateParticles = function () {
  for (var i = 0; i < this.particles.length; i++) {
    var p = this.particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vy += p.gravity;
    p.life--;
  }
  this.particles = this.particles.filter(function (p) { return p.life > 0; });
};

Game.prototype.updateShake = function () {
  if (this.shake > 0) {
    this.shakeX = randRange(-this.shake, this.shake);
    this.shakeY = randRange(-this.shake, this.shake);
    this.shake *= 0.86;
    if (this.shake < 0.4) { this.shake = 0; this.shakeX = 0; this.shakeY = 0; }
  } else {
    this.shakeX = 0; this.shakeY = 0;
  }
};

Game.prototype.update = function () {
  /* Tombol global — harus tetap jalan saat jeda. */
  if (consumePressed('KeyM')) { setMuted(!muted); }
  if (consumePressed('Escape') || consumePressed('KeyP')) {
    if (this.phase === 'paused') { this.phase = this.pausedFrom || 'fight'; }
    else if (this.phase === 'fight' || this.phase === 'versus') {
      this.pausedFrom = this.phase;
      this.phase = 'paused';
    }
  }
  if (this.phase === 'paused') { clearPressed(); return; }
  this.phaseTimer++;

  if (this.announceTimer > 0) { this.announceTimer--; }

  if (this.phase === 'versus') {
    if (this.phaseTimer > 130) {
      this.phase = 'fight';
      this.phaseTimer = 0;
      this.announceText = 'BERTARUNG!';
      this.announceTimer = 60;
    }
  } else if (this.phase === 'fight') {
    this.updateRoundTimer();
    this.fighters[0].update(this.fighters[1], this.projectiles, this);
    this.fighters[1].update(this.fighters[0], this.projectiles, this);
    this.separateFighters();
    this.updateProjectiles();
    this.checkKnockout();
  } else if (this.phase === 'koPause') {
    /* Jeda dramatis saat KO: dunia membeku sejenak. */
    if (this.phaseTimer > 95) { this.beginRoundOver(); }
  } else if (this.phase === 'roundOver') {
    if (this.matchWinner) {
      this.phase = 'matchEnd';
      this.phaseTimer = 0;
      if (this.matchWinner.state !== 'win') {
        this.matchWinner.state = 'win';
        this.matchWinner.stateTimer = 0;
      }
      if (!this.cheerPlayed) { playCheerSound(); this.cheerPlayed = true; }
    }
  } else if (this.phase === 'matchEnd') {
    var loser = this.matchWinner === this.fighters[0] ? this.fighters[1] : this.fighters[0];
    if (loser.state !== 'ko') { loser.state = 'ko'; loser.stateTimer = 0; }
    if (this.matchWinner.state !== 'win') { this.matchWinner.state = 'win'; }
  }

  this.updateParticles();
  this.updateShake();

  if (this.phase === 'roundOver' || this.phase === 'matchEnd') {
    if (consumePressed('Enter')) { this.advanceAfterRound(); }
    if (consumePressed('KeyR')) { this.resetMatch(); }
  }
  clearPressed();
};

Game.prototype.advanceAfterRound = function () {
  if (this.matchWinner) { this.resetMatch(); return; }
  this.roundNumber++;
  this.startRound();
};

/* ---------- menggambar ---------- */
Game.prototype.drawBackground = function () {
  /* Langit senja jingga. */
  var sky = ctx.createLinearGradient(0, 0, 0, 470);
  sky.addColorStop(0, '#2b1055');
  sky.addColorStop(0.35, '#7b2d5e');
  sky.addColorStop(0.62, '#e85d3d');
  sky.addColorStop(0.85, '#ff9a3d');
  sky.addColorStop(1, '#ffc46b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CANVAS_WIDTH, 470);

  /* Matahari senja. */
  var sun = ctx.createRadialGradient(640, 330, 10, 640, 330, 130);
  sun.addColorStop(0, 'rgba(255, 236, 170, 0.95)');
  sun.addColorStop(0.5, 'rgba(255, 170, 80, 0.55)');
  sun.addColorStop(1, 'rgba(255, 140, 60, 0)');
  ctx.fillStyle = sun;
  ctx.beginPath(); ctx.arc(640, 330, 130, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(640, 330, 52, 0, Math.PI * 2); ctx.fill();

  /* Awan tipis. */
  ctx.fillStyle = 'rgba(255, 200, 160, 0.35)';
  var clouds = [[180, 120, 150], [480, 80, 110], [900, 150, 170], [1120, 90, 120]];
  for (var i = 0; i < clouds.length; i++) {
    var c = clouds[i];
    ctx.beginPath();
    ctx.ellipse(c[0], c[1], c[2], 18, 0, 0, Math.PI * 2);
    ctx.ellipse(c[0] + 40, c[1] + 8, c[2] * 0.6, 13, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /* Laut di latar belakang. */
  var sea = ctx.createLinearGradient(0, 430, 0, 520);
  sea.addColorStop(0, '#ff8a4d');
  sea.addColorStop(0.45, '#c65a6e');
  sea.addColorStop(1, '#2f6f9e');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 430, CANVAS_WIDTH, 90);
  ctx.strokeStyle = 'rgba(255, 220, 180, 0.5)';
  ctx.lineWidth = 2;
  for (var w = 0; w < 7; w++) {
    var wy = 445 + w * 10;
    ctx.beginPath();
    for (var wx = 0; wx <= CANVAS_WIDTH; wx += 32) {
      var waveY = wy + Math.sin(wx * 0.02 + w * 1.7) * 3;
      if (wx === 0) { ctx.moveTo(wx, waveY); } else { ctx.lineTo(wx, waveY); }
    }
    ctx.stroke();
  }

  /* Tebing jauh di kiri dan kanan. */
  ctx.fillStyle = '#3a2438';
  ctx.beginPath();
  ctx.moveTo(0, 520); ctx.lineTo(0, 380); ctx.lineTo(90, 420); ctx.lineTo(150, 470); ctx.lineTo(120, 520);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(1280, 520); ctx.lineTo(1280, 400); ctx.lineTo(1190, 430); ctx.lineTo(1140, 480); ctx.lineTo(1170, 520);
  ctx.closePath(); ctx.fill();

  /* Panggung batu. */
  var stone = ctx.createLinearGradient(0, 520, 0, 720);
  stone.addColorStop(0, '#6b5a52');
  stone.addColorStop(0.25, '#54463f');
  stone.addColorStop(1, '#2e2622');
  ctx.fillStyle = stone;
  ctx.fillRect(0, 520, CANVAS_WIDTH, 200);
  ctx.fillStyle = '#7d6c62';
  ctx.fillRect(0, 520, CANVAS_WIDTH, 10);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  for (var s = 0; s < 9; s++) {
    var sx = 60 + s * 150;
    ctx.beginPath(); ctx.moveTo(sx, 530); ctx.lineTo(sx - 18, 600); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sx + 70, 600); ctx.lineTo(sx + 90, 660); ctx.stroke();
  }
  /* Lumut dan retak di panggung. */
  ctx.fillStyle = 'rgba(90, 130, 70, 0.35)';
  ctx.beginPath(); ctx.ellipse(240, 640, 60, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(1020, 665, 80, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.moveTo(560, 530); ctx.lineTo(600, 570); ctx.lineTo(585, 610); ctx.stroke();

  /* Garis tengah arena. */
  ctx.strokeStyle = 'rgba(255, 210, 63, 0.5)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.beginPath(); ctx.moveTo(640, 528); ctx.lineTo(640, 596); ctx.stroke();
  ctx.setLineDash([]);
};

Game.prototype.drawFighter = function (f) {
  var x = f.x;
  var ground = f.y;
  var dir = f.facing;
  var bob = 0;
  if (f.state === 'idle') { bob = Math.sin((this.phaseTimer + (f === this.fighters[0] ? 0 : 40)) * 0.07) * 3; }
  if (f.state === 'walk') { bob = Math.abs(Math.sin(f.walkPhase)) * -4; }

  ctx.save();
  ctx.translate(x, ground + bob);

  if (f.state === 'ko') {
    /* Pecundang terjatuh telentang di panggung. */
    ctx.rotate(dir * 0.06);
    ctx.translate(0, -18);
    this.drawBodyLying(f, dir);
    ctx.restore();
    return;
  }

  var flash = f.hitFlash > 0;
  var lean = 0;
  if (f.state === 'hit') { lean = -dir * 0.18; }
  if (f.state === 'kick') { lean = dir * 0.12; }
  if (f.state === 'punch') { lean = dir * 0.1; }
  ctx.rotate(lean);

  var legSwing = f.state === 'walk' ? Math.sin(f.walkPhase) * 14 : 0;
  var legColor = f.colorDark;
  var skin = f.element === 'api' ? '#f2c184' : '#c9e8ef';

  /* Kaki. */
  ctx.strokeStyle = legColor;
  ctx.lineWidth = 15;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-8, -78); ctx.lineTo(-14 + legSwing, -4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(10, -78); ctx.lineTo(16 - legSwing, -4); ctx.stroke();

  /* Tendangan: satu kaki terentang ke depan. */
  if (f.state === 'kick') {
    ctx.strokeStyle = f.colorMain;
    ctx.lineWidth = 17;
    ctx.beginPath(); ctx.moveTo(0, -80); ctx.lineTo(dir * 95, -118); ctx.stroke();
    ctx.fillStyle = f.colorLight;
    ctx.beginPath(); ctx.arc(dir * 100, -118, 13, 0, Math.PI * 2); ctx.fill();
  }

  /* Badan. */
  var bodyGrad = ctx.createLinearGradient(0, -160, 0, -70);
  bodyGrad.addColorStop(0, f.colorLight);
  bodyGrad.addColorStop(0.45, f.colorMain);
  bodyGrad.addColorStop(1, f.colorDark);
  ctx.fillStyle = flash ? '#ffffff' : bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-26, -78);
  ctx.quadraticCurveTo(-32, -140, -20, -158);
  ctx.lineTo(20, -158);
  ctx.quadraticCurveTo(32, -140, 26, -78);
  ctx.closePath(); ctx.fill();

  /* Sabuk elemen. */
  ctx.fillStyle = f.colorGlow;
  ctx.fillRect(-27, -92, 54, 9);
  ctx.fillStyle = '#fff8e0';
  ctx.fillRect(-6, -93, 12, 11);

  /* Lengan belakang. */
  ctx.strokeStyle = f.colorDark;
  ctx.lineWidth = 13;
  ctx.beginPath(); ctx.moveTo(-dir * 6, -148); ctx.lineTo(-dir * 34, -108); ctx.stroke();

  /* Lengan depan: pukulan, proyektil, blok, atau siaga. */
  ctx.strokeStyle = flash ? '#ffffff' : f.colorMain;
  ctx.lineWidth = 14;
  if (f.state === 'punch') {
    ctx.beginPath(); ctx.moveTo(dir * 8, -146); ctx.lineTo(dir * 88, -138); ctx.stroke();
    ctx.fillStyle = f.colorLight;
    ctx.beginPath(); ctx.arc(dir * 92, -138, 13, 0, Math.PI * 2); ctx.fill();
  } else if (f.state === 'projectile') {
    ctx.beginPath(); ctx.moveTo(dir * 8, -146); ctx.lineTo(dir * 52, -128); ctx.stroke();
    ctx.fillStyle = f.colorLight;
    ctx.beginPath(); ctx.arc(dir * 58, -128, 12, 0, Math.PI * 2); ctx.fill();
  } else if (f.state === 'block') {
    ctx.strokeStyle = f.colorLight;
    ctx.beginPath(); ctx.moveTo(dir * 6, -150); ctx.lineTo(dir * 34, -116); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-dir * 4, -150); ctx.lineTo(dir * 30, -126); ctx.stroke();
    /* Perisai blok tembus pandang. */
    ctx.fillStyle = f.element === 'api' ? 'rgba(255, 122, 24, 0.25)' : 'rgba(55, 200, 232, 0.28)';
    ctx.strokeStyle = f.colorLight;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(dir * 46, -128, 42, -Math.PI / 2, Math.PI / 2); ctx.stroke();
    ctx.fill();
  } else if (f.state === 'win') {
    ctx.beginPath(); ctx.moveTo(dir * 8, -148); ctx.lineTo(dir * 30, -196); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-dir * 8, -148); ctx.lineTo(-dir * 30, -196); ctx.stroke();
  } else {
    ctx.beginPath(); ctx.moveTo(dir * 8, -146); ctx.lineTo(dir * 38, -112); ctx.stroke();
  }

  /* Kepala. */
  ctx.fillStyle = flash ? '#ffffff' : skin;
  ctx.beginPath(); ctx.arc(0, -178, 24, 0, Math.PI * 2); ctx.fill();
  /* Ikat kepala elemen. */
  ctx.fillStyle = f.colorMain;
  ctx.fillRect(-24, -196, 48, 9);
  ctx.fillRect(dir * 18, -196, 16, 9);
  /* Mata menatap lawan. */
  ctx.fillStyle = '#1c1210';
  ctx.beginPath(); ctx.arc(dir * 9, -180, 3.5, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(dir * 9 + 10, -180, 3.5, 0, Math.PI * 2); ctx.fill();

  /* Rambut: api menjilat untuk Bara, ombak untuk Ombak. */
  if (f.element === 'api') {
    ctx.fillStyle = f.colorGlow;
    ctx.beginPath();
    ctx.moveTo(-22, -190);
    ctx.quadraticCurveTo(-30, -224, -8, -206);
    ctx.quadraticCurveTo(-2, -232, 8, -208);
    ctx.quadraticCurveTo(20, -226, 22, -192);
    ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = f.colorGlow;
    ctx.beginPath();
    ctx.moveTo(-24, -188);
    ctx.quadraticCurveTo(-34, -212, -10, -204);
    ctx.quadraticCurveTo(2, -220, 16, -206);
    ctx.quadraticCurveTo(30, -200, 22, -188);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8fbff';
    ctx.beginPath(); ctx.arc(-6, -206, 5, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
};

Game.prototype.drawBodyLying = function (f, dir) {
  var flash = f.hitFlash > 0;
  var bodyGrad = ctx.createLinearGradient(-90, 0, 90, 0);
  bodyGrad.addColorStop(0, f.colorDark);
  bodyGrad.addColorStop(0.5, f.colorMain);
  bodyGrad.addColorStop(1, f.colorLight);
  ctx.fillStyle = flash ? '#ffffff' : bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 88, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f2c184';
  ctx.beginPath(); ctx.arc(dir * 98, -6, 22, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = f.colorMain;
  ctx.fillRect(dir * 84, -26, 30, 8);
  /* Mata tertutup: garis X. */
  ctx.strokeStyle = '#1c1210';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(dir * 92, -12); ctx.lineTo(dir * 102, -2);
  ctx.moveTo(dir * 102, -12); ctx.lineTo(dir * 92, -2);
  ctx.stroke();
  /* Bintang pusing di atas kepala. */
  ctx.fillStyle = '#ffd23f';
  for (var i = 0; i < 3; i++) {
    var sx = dir * (86 + i * 16);
    var sy = -34 - (i % 2) * 8;
    ctx.beginPath(); ctx.arc(sx, sy, 4, 0, Math.PI * 2); ctx.fill();
  }
};

Game.prototype.drawProjectile = function (p) {
  ctx.save();
  ctx.translate(p.x, p.y);
  var glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)');
  glow.addColorStop(0.4, p.color);
  glow.addColorStop(1, 'rgba(255,122,24,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = p.element === 'api' ? '#ff5a1f' : '#2fa8e0';
  ctx.beginPath(); ctx.arc(0, 0, p.radius, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(-4, -4, 5, 0, Math.PI * 2); ctx.fill();
  /* Ekor api / air. */
  ctx.fillStyle = p.color;
  for (var i = 1; i <= 3; i++) {
    ctx.globalAlpha = 0.5 - i * 0.12;
    ctx.beginPath(); ctx.arc(-p.vx * i * 1.6, (i % 2 ? 4 : -4), 9 - i * 2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
};

Game.prototype.drawParticles = function () {
  for (var i = 0; i < this.particles.length; i++) {
    var p = this.particles[i];
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
};

/* ---------- bilah nyawa dan pewaktu ---------- */
Game.prototype.drawHealthBars = function () {
  var a = this.fighters[0];
  var b = this.fighters[1];
  var barW = 480;
  var barH = 26;
  var y = 26;

  /* Bingkai bilah. */
  ctx.fillStyle = 'rgba(10, 6, 10, 0.75)';
  ctx.fillRect(40, y - 6, barW + 12, barH + 12);
  ctx.fillRect(1280 - 40 - barW - 12, y - 6, barW + 12, barH + 12);

  /* Latar bilah (nyawa yang hilang). */
  ctx.fillStyle = '#3a0d12';
  ctx.fillRect(46, y, barW, barH);
  ctx.fillRect(1280 - 46 - barW, y, barW, barH);

  /* Isi bilah: Bara dari kiri, Ombak dari kanan. */
  var gradA = ctx.createLinearGradient(46, 0, 46 + barW, 0);
  gradA.addColorStop(0, '#ff7a18'); gradA.addColorStop(1, '#ffd23f');
  ctx.fillStyle = gradA;
  ctx.fillRect(46, y, barW * (a.hp / 100), barH);

  var gradB = ctx.createLinearGradient(1280 - 46 - barW, 0, 1280 - 46, 0);
  gradB.addColorStop(0, '#37c8e8'); gradB.addColorStop(1, '#1d7fe8');
  ctx.fillStyle = gradB;
  var bw = barW * (b.hp / 100);
  ctx.fillRect(1280 - 46 - bw, y, bw, barH);

  /* Garis kerusakan kritis. */
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(46, y); ctx.lineTo(46, y + barH); ctx.stroke();

  /* Nama dan angka nyawa. */
  ctx.font = 'bold 20px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffb347';
  ctx.fillText('BARA', 46, y + barH + 26);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(Math.round(a.hp), 130, y + barH + 26);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#7fe3f5';
  ctx.fillText('OMBAK', 1280 - 46, y + barH + 26);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(Math.round(b.hp), 1280 - 130, y + barH + 26);

  /* Meter blok di bawah nama. */
  this.drawBlockMeter(a, 46, y + barH + 36);
  this.drawBlockMeter(b, 1280 - 46 - 120, y + barH + 36);

  /* Hitungan kemenangan ronde di bawah bilah nyawa. */
  this.drawRoundPips(a, 46, y + barH + 80, '#ff7a18');
  this.drawRoundPips(b, 1280 - 46, y + barH + 80, '#37c8e8');

  /* Pewaktu ronde 60 detik di tengah atas. */
  ctx.fillStyle = 'rgba(10, 6, 10, 0.75)';
  ctx.beginPath(); ctx.arc(640, 44, 34, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(640, 44, 34, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = this.remainingSeconds() <= 10 ? '#ff5a4d' : '#ffffff';
  ctx.font = 'bold 30px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(this.remainingSeconds()), 640, 55);

  /* Label ronde (disembunyikan di layar akhir ronde agar tidak tertutup judul). */
  if (this.phase !== 'roundOver' && this.phase !== 'matchEnd') {
    ctx.fillStyle = '#ffe9c4';
    ctx.font = 'bold 16px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillText('RONDE ' + this.roundNumber, 640, 102);
  }
};

Game.prototype.drawBlockMeter = function (f, x, y) {
  ctx.fillStyle = 'rgba(10, 6, 10, 0.7)';
  ctx.fillRect(x, y, 120, 8);
  ctx.fillStyle = f.blockMeter > 25 ? f.colorGlow : '#ff5a4d';
  ctx.fillRect(x, y, 120 * (f.blockMeter / 100), 8);
  ctx.fillStyle = '#d8c9b4';
  ctx.font = '12px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  if (f === this.fighters[1]) { ctx.textAlign = 'right'; }
  ctx.fillText(f.guardBreakTimer > 0 ? 'BLOK PECAH!' : 'BLOK', f === this.fighters[0] ? x : x + 120, y + 20);
  ctx.textAlign = 'left';
};

Game.prototype.drawRoundPips = function (f, x, y, color) {
  for (var i = 0; i < ROUNDS_TO_WIN; i++) {
    ctx.beginPath();
    ctx.arc(x + i * 26 + (f === this.fighters[1] ? -26 : 10), y, 9, 0, Math.PI * 2);
    if (i < f.wins) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(10,6,10,0.7)';
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
};

/* ---------- teks pengumuman besar ---------- */
Game.prototype.drawAnnounce = function () {
  if (this.announceTimer <= 0 || !this.announceText) { return; }
  var scale = 1;
  if (this.announceTimer > 140) { scale = 1 + (this.announceTimer - 140) * 0.01; }
  ctx.save();
  ctx.translate(640, 300);
  ctx.scale(scale, scale);
  ctx.font = 'bold 72px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(20, 8, 8, 0.85)';
  ctx.strokeText(this.announceText, 0, 0);
  var grad = ctx.createLinearGradient(0, -50, 0, 20);
  grad.addColorStop(0, '#ffe9a8');
  grad.addColorStop(1, '#ff7a18');
  ctx.fillStyle = grad;
  ctx.fillText(this.announceText, 0, 0);
  ctx.restore();
};

/* ---------- tombol di kanvas ---------- */
Game.prototype.drawButton = function (label, x, y, w, h, accent) {
  ctx.fillStyle = 'rgba(10, 6, 10, 0.8)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = '#fff3e0';
  ctx.font = 'bold 22px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 8);
  this.buttons.push({ label: label, x: x, y: y, w: w, h: h });
};

Game.prototype.handleClick = function (mx, my) {
  for (var i = 0; i < this.buttons.length; i++) {
    var b = this.buttons[i];
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
      if (b.label === 'Ronde Berikutnya' || b.label === 'Main Lagi') {
        this.advanceAfterRound();
      } else if (b.label === 'Ulangi Pertandingan') {
        this.resetMatch();
      } else if (b.label === 'Mulai Duel') {
        this.phase = 'fight';
        this.phaseTimer = 0;
        this.announceText = 'BERTARUNG!';
        this.announceTimer = 60;
      }
      return;
    }
  }
};

/* ---------- layar-layar ---------- */
Game.prototype.drawVersusScreen = function () {
  ctx.fillStyle = 'rgba(12, 6, 14, 0.55)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.textAlign = 'center';
  ctx.font = 'bold 84px "Trebuchet MS", Verdana, sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(20, 8, 8, 0.9)';
  ctx.strokeText('DUEL ELEMEN', 640, 172);
  var grad = ctx.createLinearGradient(300, 0, 980, 0);
  grad.addColorStop(0, '#ff7a18');
  grad.addColorStop(0.5, '#ffd23f');
  grad.addColorStop(1, '#37c8e8');
  ctx.fillStyle = grad;
  ctx.fillText('DUEL ELEMEN', 640, 172);

  ctx.font = 'bold 34px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffb347';
  ctx.fillText('BARA', 330, 248);
  ctx.fillStyle = '#7fe3f5';
  ctx.fillText('OMBAK', 950, 248);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillText('VS', 640, 252);

  ctx.font = '20px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText('Api melawan Air — terbaik dari 3 ronde, 60 detik per ronde', 640, 296);

  ctx.font = '17px "Trebuchet MS", Verdana, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffb347';
  ctx.fillText('BARA  —  A/D jalan · W lompat · S blok', 120, 660);
  ctx.fillText('F pukul · G tendang · H proyektil api', 120, 686);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7fe3f5';
  ctx.fillText('OMBAK  —  ←/→ jalan · ↑ lompat · ↓ blok', 1160, 660);
  ctx.fillText(', pukul · . tendang · / proyektil air', 1160, 686);
  ctx.textAlign = 'center';

  ctx.font = '18px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#d8c9b4';
  ctx.fillText('Tekan Enter untuk mulai — atau klik "Mulai Duel"', 640, 336);
  this.drawButton('Mulai Duel', 520, 356, 240, 56, '#ffd23f');
};

Game.prototype.drawPauseScreen = function () {
  ctx.fillStyle = 'rgba(12, 6, 14, 0.72)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.textAlign = 'center';
  ctx.font = 'bold 64px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffd23f';
  ctx.fillText('JEDA', 640, 180);
  ctx.font = '22px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText('BARA (Pemain 1):  A / D jalan · W lompat · S blok · F pukul · G tendang · H proyektil', 640, 260);
  ctx.fillText('OMBAK (Pemain 2):  ← / → jalan · ↑ lompat · ↓ blok · , pukul · . tendang · / proyektil', 640, 300);
  ctx.fillText('Esc / P lanjutkan · M bisu · R ulangi pertandingan', 640, 350);
  ctx.fillText('Blok mengurangi kerusakan menjadi 1, tapi meter blok bisa pecah.', 640, 400);
  ctx.fillText('Proyektil punya jeda 1,2 detik — pakai dengan bijak.', 640, 435);
  this.drawButton('Lanjutkan', 520, 480, 240, 56, '#ffd23f');
};

Game.prototype.drawRoundOverScreen = function () {
  ctx.fillStyle = 'rgba(12, 6, 14, 0.45)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.textAlign = 'center';
  if (this.roundWinner) {
    ctx.font = 'bold 56px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = this.roundWinner.colorLight;
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(20,8,8,0.9)';
    var text = this.roundWinner.name + ' MENANG RONDE ' + this.roundNumber;
    ctx.strokeText(text, 640, 150);
    ctx.fillText(text, 640, 150);
    ctx.font = '24px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#ffe9c4';
    ctx.fillText('Skor ronde — Bara ' + this.fighters[0].wins + ' : ' + this.fighters[1].wins + ' Ombak', 640, 200);
  } else {
    ctx.font = 'bold 56px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('RONDE SERI!', 640, 150);
  }
  if (this.matchWinner) {
    this.drawButton('Main Lagi', 520, 250, 240, 56, '#ffd23f');
  } else {
    this.drawButton('Ronde Berikutnya', 440, 250, 400, 56, '#ffd23f');
  }
  ctx.font = '18px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#d8c9b4';
  ctx.fillText('Enter: lanjut · R: ulangi pertandingan', 640, 340);
};

Game.prototype.drawMatchEndScreen = function () {
  ctx.fillStyle = 'rgba(12, 6, 14, 0.5)';
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  var w = this.matchWinner;
  ctx.textAlign = 'center';
  ctx.font = 'bold 88px "Trebuchet MS", Verdana, sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = 'rgba(20, 8, 8, 0.9)';
  var text = w.name + ' MENANG!';
  ctx.strokeText(text, 640, 160);
  var grad = ctx.createLinearGradient(300, 0, 980, 0);
  grad.addColorStop(0, w.colorMain);
  grad.addColorStop(1, w.colorLight);
  ctx.fillStyle = grad;
  ctx.fillText(text, 640, 160);
  ctx.font = '26px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#ffe9c4';
  ctx.fillText(w.title + ' menguasai panggung senja.', 640, 215);
  ctx.fillText('Skor akhir — Bara ' + this.fighters[0].wins + ' : ' + this.fighters[1].wins + ' Ombak', 640, 255);
  this.drawButton('Main Lagi', 420, 300, 200, 56, '#ffd23f');
  this.drawButton('Ulangi Pertandingan', 660, 300, 260, 56, '#37c8e8');
  ctx.font = '18px "Trebuchet MS", Verdana, sans-serif';
  ctx.fillStyle = '#d8c9b4';
  ctx.fillText('Enter: main lagi · R: ulangi pertandingan', 640, 400);
};

/* ---------- render ---------- */
Game.prototype.render = function () {
  ctx.save();
  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  ctx.translate(this.shakeX, this.shakeY);
  this.buttons = [];

  this.drawBackground();

  /* Bayangan petarung di panggung. */
  for (var i = 0; i < this.fighters.length; i++) {
    var f = this.fighters[i];
    var shadowW = 70 - Math.max(0, (GROUND_Y - f.y)) * 0.18;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(f.x, GROUND_Y + 8, Math.max(20, shadowW), 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  for (var p = 0; p < this.projectiles.length; p++) {
    this.drawProjectile(this.projectiles[p]);
  }
  this.drawFighter(this.fighters[0]);
  this.drawFighter(this.fighters[1]);
  this.drawParticles();
  this.drawHealthBars();
  this.drawAnnounce();

  if (this.phase === 'versus') { this.drawVersusScreen(); }
  if (this.phase === 'paused') { this.drawPauseScreen(); }
  if (this.phase === 'roundOver') { this.drawRoundOverScreen(); }
  if (this.phase === 'matchEnd') { this.drawMatchEndScreen(); }

  ctx.restore();
};

/* ---------- adegan tangkapan layar (deterministik, benih 1) ---------- */
Game.prototype.setupShotScene = function (shot) {
  var a = this.fighters[0];
  var b = this.fighters[1];
  a.resetForRound();
  b.resetForRound();
  this.projectiles = [];
  this.particles = [];
  this.roundNumber = 1;

  if (shot === 'start') {
    a.x = 430; b.x = 850;
    a.facing = 1; b.facing = -1;
    this.phase = 'versus';
    this.phaseTimer = 20;
    this.announceText = '';
    this.announceTimer = 0;
  } else if (shot === 'play') {
    a.x = 380; b.x = 900;
    a.facing = 1; b.facing = -1;
    b.state = 'jump';
    b.y = GROUND_Y - 150;
    b.vy = -6;
    this.projectiles.push({
      x: 640, y: 470, vx: 9.5, owner: a, damage: PROJECTILE_DAMAGE,
      element: 'api', color: a.colorLight, radius: 15, alive: true
    });
    a.state = 'projectile';
    a.stateTimer = 8;
    a.hp = 100; b.hp = 64;
    this.spawnHitSparks(880, 420, b.colorLight, 18);
    this.phase = 'fight';
    this.phaseTimer = 400;
    this.roundTimerFrames = 42 * 60;
    this.announceText = '';
    this.announceTimer = 0;
  } else if (shot === 'end') {
    a.x = 520; b.x = 820;
    a.facing = 1; b.facing = -1;
    a.state = 'win';
    b.state = 'ko';
    b.hp = 0;
    a.wins = 1;
    this.roundWinner = a;
    this.matchWinner = a;
    this.phase = 'matchEnd';
    this.phaseTimer = 10;
    this.announceText = '';
    this.announceTimer = 0;
    spawnRingBurst(this, a.x, a.y - 160, a.colorLight);
  } else if (shot === 'kick') {
    a.x = 560; b.x = 700;
    a.facing = 1; b.facing = -1;
    a.state = 'kick';
    a.stateTimer = 12;
    b.state = 'hit';
    b.stateTimer = 4;
    b.hitFlash = 8;
    b.hp = 74;
    this.spawnHitSparks(690, 470, a.colorLight, 26);
    this.addShake(9);
    this.phase = 'fight';
    this.phaseTimer = 500;
    this.roundTimerFrames = 38 * 60;
    this.announceText = '';
    this.announceTimer = 0;
  }
};

/* ---------- boot ---------- */
var game = new Game();

canvas.addEventListener('click', function (e) {
  ensureAudio();
  var rect = canvas.getBoundingClientRect();
  var mx = (e.clientX - rect.left) * (CANVAS_WIDTH / rect.width);
  var my = (e.clientY - rect.top) * (CANVAS_HEIGHT / rect.height);
  game.handleClick(mx, my);
  if (game.phase === 'paused') {
    for (var i = 0; i < game.buttons.length; i++) {
      if (game.buttons[i].label === 'Lanjutkan') {
        game.phase = game.pausedFrom || 'fight';
      }
    }
  }
});

window.addEventListener('keydown', function (e) {
  if (game.phase === 'versus' && (e.code === 'Enter' || e.code === 'Space')) {
    game.phase = 'fight';
    game.phaseTimer = 0;
    game.announceText = 'BERTARUNG!';
    game.announceTimer = 60;
  }
});

function frameLoop() {
  if (game.shotMode) {
    /* Adegan tangkapan layar: beku pada satu frame deterministik. */
    game.render();
  } else {
    game.update();
    game.render();
  }
  requestAnimationFrame(frameLoop);
}

if (game.shotMode) {
  game.setupShotScene(game.shotMode);
  /* Satu langkah partikel/guncangan supaya percikan sudah terbentuk. */
  game.updateParticles();
  game.updateShake();
  game.render();
} else {
  game.startRound();
}
requestAnimationFrame(frameLoop);
