// Kickoff Clash — a top-down 2D soccer game.
// Pure canvas, no network, no external assets. Deterministic with ?seed=N.
// Staging: ?shot=start | play | end  (for screenshots).

(() => {
  "use strict";

  // ---------- setup ----------
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = 1280, H = 720;

  const params = new URLSearchParams(location.search);
  const shot = params.get("shot") || "";
  const seed = parseInt(params.get("seed") || "1", 10) || 1;

  // Deterministic RNG (mulberry32).
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rng = mulberry32(seed);
  const rand = (lo, hi) => lo + rng() * (hi - lo);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const TAU = Math.PI * 2;

  // ---------- pitch ----------
  const PITCH = { left: 50, top: 86, right: 1230, bottom: 694 };
  const CX = (PITCH.left + PITCH.right) / 2;
  const CY = (PITCH.top + PITCH.bottom) / 2;
  const GOAL_HALF = 72;          // half height of the goal mouth
  const GOAL_DEPTH = 26;
  const MATCH_SECONDS = 120;     // 2:00 match
  const BALL_R = 7;
  const PLAYER_R = 13;

  // ---------- state ----------
  const state = {
    phase: "title",               // title | play | goal | fulltime
    score: { home: 0, away: 0 },
    clock: MATCH_SECONDS,         // seconds remaining
    goalTimer: 0,
    goalScorer: "",
    winner: "",
    frame: 0,
    controlled: 1,                // index into home outfield players
    kickCooldown: 0,
    mouse: { x: CX + 300, y: CY, moved: false },
    keys: {},
  };

  const ball = { x: CX, y: CY, vx: 0, vy: 0 };

  // Player: { team, role, num, x, y, vx, vy, hx, hy (home spot), speed }
  function makePlayer(team, role, num, x, y, speed) {
    return { team, role, num, x, y, vx: 0, vy: 0, hx: x, hy: y, speed };
  }

  // Formations: home attacks right (+x), away attacks left (-x).
  // Spots are fractions of the pitch, mirrored per team.
  const FORM = [
    // [role, fx, fy]  fx: 0 = own goal line, 1 = opponent goal line
    ["gk", 0.03, 0.50],
    ["df", 0.24, 0.26],
    ["df", 0.24, 0.74],
    ["mf", 0.45, 0.40],
    ["fw", 0.45, 0.62],
  ];

  function spotX(team, fx) {
    const x = PITCH.left + fx * (PITCH.right - PITCH.left);
    return team === "home" ? x : PITCH.right - (x - PITCH.left);
  }
  function spotY(fy) {
    return PITCH.top + fy * (PITCH.bottom - PITCH.top);
  }

  const players = [];
  function buildTeams() {
    players.length = 0;
    for (const team of ["home", "away"]) {
      FORM.forEach(([role, fx, fy], i) => {
        const jx = rand(-10, 10), jy = rand(-12, 12);
        players.push(makePlayer(
          team, role, i + 1,
          spotX(team, fx) + jx, spotY(fy) + jy,
          role === "gk" ? 2.6 : role === "fw" ? 3.0 : 2.8
        ));
      });
    }
  }
  buildTeams();

  const home = () => players.filter(p => p.team === "home");
  const away = () => players.filter(p => p.team === "away");
  const outfield = (team) => players.filter(p => p.team === team && p.role !== "gk");
  const gkOf = (team) => players.find(p => p.team === team && p.role === "gk");

  function resetPositions(kickoffTeam) {
    buildTeams();
    ball.x = CX; ball.y = CY; ball.vx = 0; ball.vy = 0;
    // Kickoff team gets the ball nudged toward their attack.
    const k = players.find(p => p.team === kickoffTeam && p.role === "fw");
    if (k) { k.x = CX - (kickoffTeam === "home" ? 26 : -26); k.y = CY; }
    state.controlled = 1;
    pickControlled(true);
  }

  // ---------- input ----------
  const KEYMAP = {
    ArrowUp: "up", KeyW: "up",
    ArrowDown: "down", KeyS: "down",
    ArrowLeft: "left", KeyA: "left",
    ArrowRight: "right", KeyD: "right",
  };
  addEventListener("keydown", (e) => {
    if (KEYMAP[e.code]) { state.keys[KEYMAP[e.code]] = true; e.preventDefault(); }
    if (e.code === "Space") { e.preventDefault(); tryKick(); }
    if (e.code === "KeyR" && state.phase === "fulltime") restartMatch();
    if (state.phase === "title" && !["Space", "KeyR"].includes(e.code)) startMatch();
    if (e.code === "Enter" && state.phase === "title") startMatch();
  });
  addEventListener("keyup", (e) => {
    if (KEYMAP[e.code]) state.keys[KEYMAP[e.code]] = false;
  });
  canvas.addEventListener("mousemove", (e) => {
    const r = canvas.getBoundingClientRect();
    state.mouse.x = (e.clientX - r.left) * (W / r.width);
    state.mouse.y = (e.clientY - r.top) * (H / r.height);
    state.mouse.moved = true;
  });
  canvas.addEventListener("mousedown", (e) => {
    if (state.phase === "fulltime") { restartMatch(); return; }
    if (state.phase === "title") { startMatch(); return; }
    const r = canvas.getBoundingClientRect();
    state.mouse.x = (e.clientX - r.left) * (W / r.width);
    state.mouse.y = (e.clientY - r.top) * (H / r.height);
    state.mouse.moved = true;
    tryKick();
  });

  function startMatch() {
    if (state.phase !== "title") return;
    state.phase = "play";
  }
  function restartMatch() {
    state.score.home = 0; state.score.away = 0;
    state.clock = MATCH_SECONDS;
    state.goalScorer = ""; state.winner = "";
    resetPositions("home");
    state.phase = "play";
  }

  // ---------- kicking ----------
  function kickBall(from, tx, ty, power) {
    const dx = tx - from.x, dy = ty - from.y;
    const d = Math.hypot(dx, dy) || 1;
    ball.vx = (dx / d) * power;
    ball.vy = (dy / d) * power;
    ball.x = from.x + (dx / d) * (PLAYER_R + BALL_R + 1);
    ball.y = from.y + (dy / d) * (PLAYER_R + BALL_R + 1);
  }

  function tryKick() {
    if (state.phase !== "play" || state.kickCooldown > 0) return;
    const p = home()[state.controlled];
    if (!p) return;
    if (dist(p.x, p.y, ball.x, ball.y) > PLAYER_R + BALL_R + 14) return;
    let tx, ty;
    if (state.mouse.moved) { tx = state.mouse.x; ty = state.mouse.y; }
    else { tx = PITCH.right; ty = CY; } // no aim yet: shoot at the goal
    kickBall(p, tx, ty, 13.5);
    state.kickCooldown = 18;
  }

  // ---------- control / auto-switch ----------
  function pickControlled(force) {
    const ofs = outfield("home");
    let best = ofs[0], bd = Infinity;
    for (const p of ofs) {
      const d = dist(p.x, p.y, ball.x, ball.y);
      if (d < bd) { bd = d; best = p; }
    }
    const cur = home()[state.controlled];
    if (force || !cur || bd < dist(cur.x, cur.y, ball.x, ball.y) - 24) {
      state.controlled = home().indexOf(best);
    }
  }

  // ---------- AI ----------
  function moveToward(p, tx, ty, speed, dt) {
    const dx = tx - p.x, dy = ty - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) { p.vx *= 0.8; p.vy *= 0.8; return; }
    const s = Math.min(speed, d * 0.25);
    p.vx = (dx / d) * s; p.vy = (dy / d) * s;
  }

  function aiTeammate(p, dt) {
    // Spread out and support: drift toward a spot shifted toward the ball.
    const shiftX = (ball.x - CX) * 0.28;
    const shiftY = (ball.y - CY) * 0.28;
    const tx = clamp(p.hx + shiftX, PITCH.left + 20, PITCH.right - 20);
    const ty = clamp(p.hy + shiftY, PITCH.top + 20, PITCH.bottom - 20);
    // Nearest teammate (other than the controlled one) helps chase loose balls.
    const cur = home()[state.controlled];
    if (p !== cur && dist(p.x, p.y, ball.x, ball.y) < 130 &&
        Math.hypot(ball.vx, ball.vy) < 4) {
      moveToward(p, ball.x, ball.y, p.speed, dt);
    } else {
      moveToward(p, tx, ty, p.speed * 0.75, dt);
    }
  }

  function aiOpponent(p, dt) {
    const ofs = outfield("away");
    const sorted = [...ofs].sort((a, b) =>
      dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
    const chaser = sorted[0];
    const second = sorted[1];
    if (p === chaser) {
      moveToward(p, ball.x, ball.y, p.speed, dt);
      // Shoot only when in range of the home goal with the ball at feet.
      if (dist(p.x, p.y, ball.x, ball.y) < PLAYER_R + BALL_R + 6 &&
          p.x < PITCH.left + 400) {
        kickBall(p, PITCH.left + rand(-6, 6), CY + rand(-46, 46), 12.5);
      }
    } else if (p === second) {
      // Mark: sit goal-side of the ball carrier.
      moveToward(p, ball.x - 90, clamp(ball.y, PITCH.top + 30, PITCH.bottom - 30),
        p.speed * 0.85, dt);
    } else {
      // Hold a shifted home spot.
      const tx = clamp(p.hx + (ball.x - CX) * 0.3, PITCH.left + 20, PITCH.right - 20);
      const ty = clamp(p.hy + (ball.y - CY) * 0.3, PITCH.top + 20, PITCH.bottom - 20);
      moveToward(p, tx, ty, p.speed * 0.7, dt);
    }
  }

  function aiGoalkeeper(p, dt) {
    const ownGoalX = p.team === "home" ? PITCH.left + 16 : PITCH.right - 16;
    const ballSpeed = Math.hypot(ball.vx, ball.vy);
    const towardGoal = p.team === "home" ? ball.vx < -2 : ball.vx > 2;
    const danger = ballSpeed > 5 && towardGoal &&
      dist(p.x, p.y, ball.x, ball.y) < 260;
    if (danger) {
      // Dive at the shot: burst toward the ball's line.
      moveToward(p, ball.x, ball.y, 5.2, dt);
    } else {
      // Shuffle along the line, tracking the ball's height.
      const ty = clamp(CY + (ball.y - CY) * 0.45, CY - 58, CY + 58);
      moveToward(p, ownGoalX, ty, p.speed, dt);
    }
  }

  // ---------- physics ----------
  function stepBall(dt) {
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const fr = Math.pow(0.988, dt);
    ball.vx *= fr; ball.vy *= fr;
    if (Math.hypot(ball.vx, ball.vy) < 0.08) { ball.vx = 0; ball.vy = 0; }

    // Top / bottom walls.
    if (ball.y < PITCH.top + BALL_R) { ball.y = PITCH.top + BALL_R; ball.vy = Math.abs(ball.vy) * 0.82; }
    if (ball.y > PITCH.bottom - BALL_R) { ball.y = PITCH.bottom - BALL_R; ball.vy = -Math.abs(ball.vy) * 0.82; }
    // Left / right walls, except through the goal mouths.
    const inMouth = Math.abs(ball.y - CY) < GOAL_HALF - 2;
    if (ball.x < PITCH.left + BALL_R) {
      if (inMouth) registerGoal("away"); // ball crossed home's line: away scores
      else { ball.x = PITCH.left + BALL_R; ball.vx = Math.abs(ball.vx) * 0.82; }
    }
    if (ball.x > PITCH.right - BALL_R) {
      if (inMouth) registerGoal("home");
      else { ball.x = PITCH.right - BALL_R; ball.vx = -Math.abs(ball.vx) * 0.82; }
    }
  }

  function stepPlayers(dt) {
    for (const p of players) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.86; p.vy *= 0.86;
      // Keep players on the pitch (goalkeepers may step into the mouth).
      p.x = clamp(p.x, PITCH.left - 8, PITCH.right + 8);
      p.y = clamp(p.y, PITCH.top + 6, PITCH.bottom - 6);
    }
    // Player-ball contact: dribble / nudge. A kicked ball (fast) flies
    // through untouched; a slow ball is dribbled, capped so the carrier
    // cannot accelerate it past a jogging pace.
    for (const p of players) {
      const d = dist(p.x, p.y, ball.x, ball.y);
      const min = PLAYER_R + BALL_R;
      if (d < min && d > 0.01) {
        const nx = (ball.x - p.x) / d, ny = (ball.y - p.y) / d;
        ball.x = p.x + nx * min;
        ball.y = p.y + ny * min;
        if (Math.hypot(ball.vx, ball.vy) < 6) {
          const push = 0.55;
          ball.vx += p.vx * push + nx * 0.35;
          ball.vy += p.vy * push + ny * 0.35;
          const sp = Math.hypot(ball.vx, ball.vy);
          if (sp > 4.2) { ball.vx = (ball.vx / sp) * 4.2; ball.vy = (ball.vy / sp) * 4.2; }
        }
      }
    }
    // Soft player-player separation.
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i], b = players[j];
        const d = dist(a.x, a.y, b.x, b.y);
        if (d < PLAYER_R * 2 && d > 0.01) {
          const nx = (b.x - a.x) / d, ny = (b.y - a.y) / d;
          const push = (PLAYER_R * 2 - d) / 2;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
        }
      }
    }
  }

  function registerGoal(team) {
    if (state.phase !== "play") return;
    state.score[team]++;
    state.goalScorer = team === "home" ? "RED" : "BLUE";
    state.phase = "goal";
    state.goalTimer = 150; // ~2.5 s celebration
    ball.vx = 0; ball.vy = 0;
    ball.x = clamp(ball.x, PITCH.left, PITCH.right);
    ball.y = clamp(ball.y, PITCH.top, PITCH.bottom);
  }

  // ---------- update ----------
  function update(dt) {
    state.frame++;
    if (state.kickCooldown > 0) state.kickCooldown--;

    if (state.phase === "goal") {
      state.goalTimer -= dt;
      stepBall(dt * 0.2); // ball settles in the net
      if (state.goalTimer <= 0) {
        resetPositions(state.goalScorer === "RED" ? "away" : "home");
        state.phase = "play";
      }
      return;
    }
    if (state.phase !== "play") return;

    state.clock -= dt / 60;
    if (state.clock <= 0) {
      state.clock = 0;
      state.phase = "fulltime";
      state.winner = state.score.home === state.score.away ? "DRAW"
        : state.score.home > state.score.away ? "RED WIN" : "BLUE WIN";
      return;
    }

    // Controlled player (home, red).
    const p = home()[state.controlled];
    if (p) {
      let mx = 0, my = 0;
      if (state.keys.up) my -= 1;
      if (state.keys.down) my += 1;
      if (state.keys.left) mx -= 1;
      if (state.keys.right) mx += 1;
      if (mx || my) {
        const m = Math.hypot(mx, my);
        p.vx = (mx / m) * 3.4; p.vy = (my / m) * 3.4;
      } else { p.vx *= 0.8; p.vy *= 0.8; }
    }
    pickControlled(false);

    for (const pl of players) {
      if (pl === p) continue;
      if (pl.role === "gk") aiGoalkeeper(pl, dt);
      else if (pl.team === "home") aiTeammate(pl, dt);
      else aiOpponent(pl, dt);
    }

    stepPlayers(dt);
    stepBall(dt);
  }

  // ---------- drawing ----------
  function drawPitch() {
    // Mowed stripes.
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 ? "#1c7a38" : "#228a41";
      ctx.fillRect(PITCH.left + i * (PITCH.right - PITCH.left) / 12, PITCH.top,
        (PITCH.right - PITCH.left) / 12 + 1, PITCH.bottom - PITCH.top);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 3;
    ctx.strokeRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    // Halfway line + centre circle + spot.
    ctx.beginPath();
    ctx.moveTo(CX, PITCH.top); ctx.lineTo(CX, PITCH.bottom);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(CX, CY, 62, 0, TAU); ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(CX, CY, 4, 0, TAU); ctx.fill();
    // Penalty boxes + six-yard boxes + penalty spots + arcs.
    for (const side of [1, -1]) {
      const gx = side === 1 ? PITCH.left : PITCH.right;
      const dir = side === 1 ? 1 : -1;
      ctx.strokeRect(Math.min(gx, gx + dir * 150), CY - 130, 150, 260);
      ctx.strokeRect(Math.min(gx, gx + dir * 58), CY - 72, 58, 144);
      ctx.beginPath(); ctx.arc(gx + dir * 104, CY, 4, 0, TAU); ctx.fill();
      ctx.beginPath();
      ctx.arc(gx + dir * 104, CY, 52, side === 1 ? -0.9 : Math.PI - 0.9,
        side === 1 ? 0.9 : Math.PI + 0.9);
      ctx.stroke();
      // Corner arcs.
      for (const cy of [PITCH.top, PITCH.bottom]) {
        ctx.beginPath();
        ctx.arc(gx, cy, 14, 0, TAU); ctx.stroke();
      }
    }
    // Goals: posts + net.
    for (const side of [1, -1]) {
      const gx = side === 1 ? PITCH.left : PITCH.right;
      const nx0 = side === 1 ? gx - GOAL_DEPTH : gx;
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.fillRect(nx0, CY - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 4;
      ctx.strokeRect(nx0, CY - GOAL_HALF, GOAL_DEPTH, GOAL_HALF * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const y = CY - GOAL_HALF + (GOAL_HALF * 2 * i) / 4;
        ctx.beginPath(); ctx.moveTo(nx0, y); ctx.lineTo(nx0 + GOAL_DEPTH, y); ctx.stroke();
      }
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(gx, CY - GOAL_HALF, 5, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(gx, CY + GOAL_HALF, 5, 0, TAU); ctx.fill();
    }
  }

  function drawPlayer(p) {
    const isControlled = p.team === "home" && home().indexOf(p) === state.controlled;
    // Shadow.
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 4, PLAYER_R, PLAYER_R * 0.6, 0, 0, TAU); ctx.fill();
    if (isControlled && state.phase === "play") {
      ctx.strokeStyle = "#ffe14d"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 6, 0, TAU); ctx.stroke();
      // Direction arrow above.
      ctx.fillStyle = "#ffe14d";
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - PLAYER_R - 14);
      ctx.lineTo(p.x - 6, p.y - PLAYER_R - 5);
      ctx.lineTo(p.x + 6, p.y - PLAYER_R - 5);
      ctx.closePath(); ctx.fill();
    }
    // Kit: red home, blue away; goalkeepers in yellow / green.
    let shirt = p.team === "home" ? "#e63946" : "#2a6fd6";
    if (p.role === "gk") shirt = p.team === "home" ? "#f4c20d" : "#22a06b";
    ctx.fillStyle = shirt;
    ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.85)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R, 0, TAU); ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 12px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(p.num), p.x, p.y + 0.5);
  }

  function drawBall() {
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath(); ctx.ellipse(ball.x + 2, ball.y + 3, BALL_R, BALL_R * 0.6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#222"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R, 0, TAU); ctx.stroke();
    ctx.fillStyle = "#222";
    ctx.beginPath(); ctx.arc(ball.x - 1.5, ball.y - 1, 2.2, 0, TAU); ctx.fill();
  }

  function fmtClock(s) {
    const m = Math.floor(s / 60), ss = Math.floor(s % 60);
    return String(m).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
  }

  function drawScoreboard() {
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    roundRect(440, 12, 400, 52, 10); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("RED", 500, 39);
    ctx.fillStyle = "#e63946";
    ctx.beginPath(); ctx.arc(540, 38, 8, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(state.score.home + "  –  " + state.score.away, 640, 39);
    ctx.fillStyle = "#2a6fd6";
    ctx.beginPath(); ctx.arc(740, 38, 8, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText("BLUE", 780, 39);
    // Clock pill.
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    roundRect(860, 12, 110, 52, 10); ctx.fill();
    ctx.fillStyle = "#ffe14d";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.fillText(fmtClock(state.clock), 915, 39);
    // Controls hint.
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.font = "14px system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("WASD / arrows move · Space or click to shoot", 50, 40);
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function overlay(title, lines, accent) {
    ctx.fillStyle = "rgba(0,0,0,0.62)";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = accent || "#fff";
    ctx.font = "bold 64px system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(title, CX, 300);
    ctx.fillStyle = "#fff";
    ctx.font = "26px system-ui, sans-serif";
    lines.forEach((ln, i) => ctx.fillText(ln, CX, 380 + i * 40));
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0b3d1e";
    ctx.fillRect(0, 0, W, H);
    drawPitch();
    for (const p of players) drawPlayer(p);
    drawBall();
    drawScoreboard();

    if (state.phase === "title") {
      overlay("KICKOFF CLASH", [
        "RED vs BLUE — first to the final whistle wins",
        "Move with WASD or arrow keys · Space or click to shoot",
        "Click or press any key to kick off",
      ], "#ffe14d");
    } else if (state.phase === "goal") {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, CY - 70, W, 140);
      ctx.fillStyle = state.goalScorer === "RED" ? "#ff5a66" : "#5a9bff";
      ctx.font = "bold 72px system-ui, sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("GOAL!  " + state.goalScorer, CX, CY);
      ctx.fillStyle = "#fff";
      ctx.font = "26px system-ui, sans-serif";
      ctx.fillText("RED " + state.score.home + " – " + state.score.away + " BLUE", CX, CY + 56);
    } else if (state.phase === "fulltime") {
      const line = state.winner === "DRAW" ? "It ends level."
        : state.winner + " — final score RED " + state.score.home +
          " – " + state.score.away + " BLUE";
      overlay("FULL TIME", [line, "Press R or click to play again"], "#ffe14d");
    }
  }

  // ---------- staging for screenshots ----------
  function stageShot() {
    if (shot === "start") {
      resetPositions("home");
      state.phase = "title";
    } else if (shot === "play") {
      resetPositions("home");
      state.score.home = 1; state.score.away = 0;
      state.clock = 67; // 1:07 left, mid-match
      // Ball in play near the right wing, players spread around it.
      ball.x = CX + 180; ball.y = CY - 60;
      ball.vx = 2.2; ball.vy = 0.8;
      const fw = players.find(p => p.team === "home" && p.role === "fw");
      fw.x = ball.x - 26; fw.y = ball.y + 8;
      const opp = players.find(p => p.team === "away" && p.role === "mf");
      opp.x = ball.x + 40; opp.y = ball.y - 30;
      state.phase = "play";
    } else if (shot === "end") {
      resetPositions("home");
      state.score.home = 2; state.score.away = 1;
      state.clock = 0;
      state.phase = "fulltime";
      state.winner = "RED WIN";
    }
  }
  stageShot();

  // ---------- test hooks ----------
  window.GAME = {
    state, ball, players,
    get score() { return state.score; },
    get clock() { return state.clock; },
    get phase() { return state.phase; },
    get controlled() { return state.controlled; },
    test: {
      teleportBall(x, y) { ball.x = x; ball.y = y; ball.vx = 0; ball.vy = 0; },
      kickBall(vx, vy) { ball.vx = vx; ball.vy = vy; },
      setClock(s) { state.clock = s; },
      start() { state.phase = "play"; },
      restart() { restartMatch(); },
      teleportControlled(x, y) {
        const p = home()[state.controlled];
        p.x = x; p.y = y; p.vx = 0; p.vy = 0;
      },
    },
  };

  // ---------- main loop ----------
  let last = performance.now();
  function loop(now) {
    let dt = (now - last) / 16.667; // frames at 60fps
    last = now;
    if (dt > 4) dt = 4; // tab was hidden; don't leap
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
