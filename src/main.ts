import { SlimeAudioSynth } from "./audio";
import { FixedLoop } from "./loop";
import { createBody, DEFAULT_PHYSICS_CONFIG, PhysicsSolver, type Body } from "./physics";
import { PlayroomControls, PlayroomProps } from "./playroom";
import { WebGPURenderer, type SlimeState } from "./renderer";
import { WaveDefenseStateMachine, type WaveEvent } from "./waves";

const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement;
const hudEl = document.getElementById("hud") as HTMLDivElement | null;
const errorEl = document.getElementById("error") as HTMLDivElement | null;

// Initialize state
const solver = new PhysicsSolver(DEFAULT_PHYSICS_CONFIG);
const audio = new SlimeAudioSynth();
const controls = new PlayroomControls(canvas);
const renderer = new WebGPURenderer(canvas);
const waveSM = new WaveDefenseStateMachine();

let initialized = false;
let isMuted = false;

// Create player slime body
const playerBody = createBody("slime", { x: 0, y: 0, radius: 0.35, vx: 0, vy: 0 });
playerBody.isPlayer = true;
solver.addBody(playerBody);

// Default playroom props setup
const playroomProps: PlayroomProps = {
  bouncePads: [
    { id: "bp-1", x: -3.5, y: -2.5, radius: 0.8, strength: 18, active: true },
    { id: "bp-2", x: 3.5, y: -2.5, radius: 0.8, strength: 18, active: true }
  ],
  crates: [
    { id: "c-1", x: -2.0, y: -1.0, width: 1.0, height: 1.0, health: 3 },
    { id: "c-2", x: 2.0, y: -1.0, width: 1.0, height: 1.0, health: 3 }
  ],
  barrels: [
    { id: "b-1", x: 0, y: -3.5, radius: 0.5, damage: 40, active: true }
  ],
  speedRings: [
    { id: "sr-1", x: -4.0, y: 0, angle: Math.PI / 4, multiplier: 2.5, active: true }
  ]
};

playroomProps.bouncePads.forEach(bp => playroomProps.spawnBouncePad(bp));
playroomProps.crates.forEach(c => playroomProps.spawnCrate(c));
playroomProps.barrels.forEach(b => playroomProps.spawnBarrel(b));

function bootstrapSlime() {
  const slimeState: SlimeState = {
    x: playerBody.x,
    y: playerBody.y,
    radius: playerBody.radius,
    vx: playerBody.vx,
    vy: playerBody.vy,
    squash: 1.0
  };

  const loop = new FixedLoop({
    update: (fixedDt) => {
      // 1. Get user controls
      const dir = controls.getInput(playerBody);
      const action = controls.getAction();

      playerBody.vx += dir.x * playerBody.speed * 15 * fixedDt;
      playerBody.vy -= 9.81 * fixedDt;

      // Apply impulse on dash
      if (action.dash && playerBody.canDash) {
        playerBody.vx += action.dashX * playerBody.dashSpeed;
        playerBody.canDash = false;
        playerBody.dashCooldown = 0.5;
        audio.playDash();
      }

      // 2. Step physics
      solver.step(fixedDt);

      // 3. Update wave defense SM
      const events: WaveEvent[] = [];
      const scoreGain = waveSM.update(playerBody, {
        bodies: solver.bodies.filter(b => !b.isPlayer),
        dt: fixedDt,
        events
      });

      events.forEach(evt => {
        if (evt.type === "enemySlain") audio.playEnemySlain(evt.enemyType);
      });

      // 4. Update renderer state
      slimeState.x = playerBody.x;
      slimeState.y = playerBody.y;
      slimeState.vx = playerBody.vx;
      slimeState.vy = playerBody.vy;

      // Update UI HUD
      if (hudEl) {
        hudEl.textContent = `Wave: ${waveSM.state.wave} | Score: ${waveSM.state.score} | Health: ${Math.max(0, Math.floor(waveSM.state.playerHealth))}%`;
      }
    },
    render: () => {
      renderer.renderSlime(slimeState, playerBody.radius);
    }
  });

  loop.start();
}

async function init() {
  try {
    await renderer.init();
    bootstrapSlime();
  } catch (err) {
    if (errorEl) {
      errorEl.style.display = "flex";
      errorEl.textContent = `Slime Hero failed: ${err instanceof Error ? err.message : String(err)}`;
    }
  }
}

// Set up UI listeners
window.addEventListener("pointerdown", () => {
  if (!initialized) {
    audio.unlockAll();
    initialized = true;
  }
});

window.addEventListener("keydown", (e) => {
  if (!initialized) {
    audio.unlockAll();
    initialized = true;
  }
  if (e.key.toLowerCase() === "m") {
    isMuted = !isMuted;
    audio.setMuted(isMuted);
  }
});

init();
