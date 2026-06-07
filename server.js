const http = require("http");
const WebSocket = require("ws");
const fs = require("fs");
const path = require("path");

const server = http.createServer((req, res) => {
  const filePath = path.join(__dirname, "index.html");
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });

// Game state
let gameState = {
  ball: { x: 400, y: 250, vx: 0, vy: 0, radius: 15 },
  players: {},
  scores: { red: 0, blue: 0 },
  gameStarted: false,
  countdown: 0,
};

const FIELD = { width: 800, height: 500 };
const GOAL = { width: 15, height: 150 };
const PLAYER_RADIUS = 20;
const BALL_RADIUS = 15;
const PLAYER_SPEED = 5;
const FRICTION = 0.985;
const BALL_FRICTION = 0.99;
const BOUNCE = 0.7;

let playerIdCounter = 0;

function resetBall() {
  gameState.ball = {
    x: FIELD.width / 2,
    y: FIELD.height / 2,
    vx: 0,
    vy: 0,
    radius: BALL_RADIUS,
  };
}

function resetPositions() {
  const players = Object.values(gameState.players);
  players.forEach((p) => {
    if (p.team === "red") {
      p.x = FIELD.width * 0.25;
      p.y = FIELD.height / 2;
    } else {
      p.x = FIELD.width * 0.75;
      p.y = FIELD.height / 2;
    }
    p.vx = 0;
    p.vy = 0;
  });
  resetBall();
}

function checkGoal() {
  const ball = gameState.ball;
  const goalTop = FIELD.height / 2 - GOAL.height / 2;
  const goalBottom = FIELD.height / 2 + GOAL.height / 2;

  // Blue goal (left side)
  if (ball.x - ball.radius <= GOAL.width && ball.y > goalTop && ball.y < goalBottom) {
    gameState.scores.red++;
    return "red";
  }
  // Red goal (right side)
  if (ball.x + ball.radius >= FIELD.width - GOAL.width && ball.y > goalTop && ball.y < goalBottom) {
    gameState.scores.blue++;
    return "blue";
  }
  return null;
}

function updatePhysics() {
  if (!gameState.gameStarted) return;

  const ball = gameState.ball;
  const players = Object.values(gameState.players);

  // Move players
  players.forEach((p) => {
    if (p.input) {
      if (p.input.up) p.vy -= 0.8;
      if (p.input.down) p.vy += 0.8;
      if (p.input.left) p.vx -= 0.8;
      if (p.input.right) p.vx += 0.8;
    }

    p.vx *= FRICTION;
    p.vy *= FRICTION;

    // Clamp speed
    const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (speed > PLAYER_SPEED) {
      p.vx = (p.vx / speed) * PLAYER_SPEED;
      p.vy = (p.vy / speed) * PLAYER_SPEED;
    }

    p.x += p.vx;
    p.y += p.vy;

    // Wall collision for players
    if (p.x - PLAYER_RADIUS < 0) { p.x = PLAYER_RADIUS; p.vx = 0; }
    if (p.x + PLAYER_RADIUS > FIELD.width) { p.x = FIELD.width - PLAYER_RADIUS; p.vx = 0; }
    if (p.y - PLAYER_RADIUS < 0) { p.y = PLAYER_RADIUS; p.vy = 0; }
    if (p.y + PLAYER_RADIUS > FIELD.height) { p.y = FIELD.height - PLAYER_RADIUS; p.vy = 0; }
  });

  // Ball physics
  ball.vx *= BALL_FRICTION;
  ball.vy *= BALL_FRICTION;
  ball.x += ball.vx;
  ball.y += ball.vy;

  // Ball wall collisions
  const goalTop = FIELD.height / 2 - GOAL.height / 2;
  const goalBottom = FIELD.height / 2 + GOAL.height / 2;

  if (ball.x - ball.radius < 0) {
    if (ball.y > goalTop && ball.y < goalBottom) {
      // Goal area - let it through
    } else {
      ball.x = ball.radius;
      ball.vx *= -BOUNCE;
    }
  }
  if (ball.x + ball.radius > FIELD.width) {
    if (ball.y > goalTop && ball.y < goalBottom) {
      // Goal area - let it through
    } else {
      ball.x = FIELD.width - ball.radius;
      ball.vx *= -BOUNCE;
    }
  }
  if (ball.y - ball.radius < 0) { ball.y = ball.radius; ball.vy *= -BOUNCE; }
  if (ball.y + ball.radius > FIELD.height) { ball.y = FIELD.height - ball.radius; ball.vy *= -BOUNCE; }

  // Player-ball collision
  players.forEach((p) => {
    const dx = ball.x - p.x;
    const dy = ball.y - p.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const minDist = PLAYER_RADIUS + BALL_RADIUS;

    if (dist < minDist && dist > 0) {
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = minDist - dist;
      ball.x += nx * overlap;
      ball.y += ny * overlap;

      const relVx = ball.vx - p.vx;
      const relVy = ball.vy - p.vy;
      const dot = relVx * nx + relVy * ny;

      if (dot < 0) {
        ball.vx -= dot * nx * 1.5;
        ball.vy -= dot * ny * 1.5;
      }

      // Add player velocity to ball
      ball.vx += p.vx * 0.5;
      ball.vy += p.vy * 0.5;
    }
  });

  // Player-player collision
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const minDist = PLAYER_RADIUS * 2;
      if (dist < minDist && dist > 0) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) / 2;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
      }
    }
  }

  // Check goal
  const scorer = checkGoal();
  if (scorer) {
    gameState.gameStarted = false;
    broadcast({ type: "goal", scorer, scores: gameState.scores });
    setTimeout(() => {
      resetPositions();
      gameState.gameStarted = true;
      broadcast({ type: "reset", gameState: sanitizeState() });
    }, 2000);
  }
}

function sanitizeState() {
  return {
    ball: gameState.ball,
    players: gameState.players,
    scores: gameState.scores,
    gameStarted: gameState.gameStarted,
  };
}

function broadcast(msg) {
  const data = JSON.stringify(msg);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  });
}

// Game loop - 60fps
setInterval(() => {
  updatePhysics();
  broadcast({ type: "state", gameState: sanitizeState() });
}, 1000 / 60);

wss.on("connection", (ws) => {
  const id = ++playerIdCounter;
  const players = Object.values(gameState.players);
  const team = players.filter((p) => p.team === "red").length <=
    players.filter((p) => p.team === "blue").length ? "red" : "blue";

  gameState.players[id] = {
    id,
    team,
    x: team === "red" ? FIELD.width * 0.25 : FIELD.width * 0.75,
    y: FIELD.height / 2,
    vx: 0,
    vy: 0,
    input: {},
    name: `Oyuncu ${id}`,
  };

  ws.send(JSON.stringify({ type: "init", id, team, gameState: sanitizeState() }));
  broadcast({ type: "playerJoined", id, team, playerCount: Object.keys(gameState.players).length });

  // Start game when 2+ players
  if (Object.keys(gameState.players).length >= 2 && !gameState.gameStarted) {
    resetPositions();
    gameState.gameStarted = true;
    broadcast({ type: "gameStart" });
  }

  ws.on("message", (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg.type === "input" && gameState.players[id]) {
        gameState.players[id].input = msg.input;
      }
      if (msg.type === "name" && gameState.players[id]) {
        gameState.players[id].name = msg.name.slice(0, 20);
      }
    } catch (e) {}
  });

  ws.on("close", () => {
    delete gameState.players[id];
    broadcast({ type: "playerLeft", id, playerCount: Object.keys(gameState.players).length });
    if (Object.keys(gameState.players).length < 2) {
      gameState.gameStarted = false;
      resetBall();
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Sunucu çalışıyor: http://localhost:${PORT}`);
});
