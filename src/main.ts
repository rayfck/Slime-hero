import { SlimeAudioSynth } from "./audio";
import { FixedLoop } from "./loop";
import { createBody, DEFAULT_PHYSICS_CONFIG, PhysicsSolver, type Body } from "./physics";
import { PlayroomControls, PlayroomProps } from "./playroom";
import { WebGPURenderer, type SlimeState } from "./renderer";
import { WaveDefenseStateMachine, type WaveEvent } from "./waves";

const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement;
const hudEl = document.getElementById("hud") as HTMLDivElement | null;
const errorEl = document.getElementById("error") as HTMLDivElement;

const PLAYER_MAX_HP = 100;
const PLAYER_MOVE_ACCEL = 2200;
const PLAYER_MAX_SPEED = 420;
const PLAYER_JUMP_SPEED = 640;
const PLAYER_DASH_SPEED = 780;
const PLAYER_SLAM_SPEED = -920;
const ATTACK_RANGE = 135;
const ATTACK_DAMAGE = 25;

const bounds = DEFAULT_PHYSICS_CONFIG.bounds;
const worldWidth = bounds.maxX - bounds.minX;
const worldHeight = bounds.ceilY - bounds.floorY;

// Read plumpness and knight visor settings from URL parameters or defaults
const urlParams = new URLSearchParams(window.location.search);
const plumpnessSetting = urlParams.get("plumpness") ? parseFloat(urlParams.get("plumpness")!) : 1.2;
const knightVisorSetting = urlParams.get("visor") !== "0" && urlParams.get("visor") !== "false";

function worldToSlimeState(body: Body): SlimeState {
 const normX = ((body.x - bounds.minX) / worldWidth) * 2 - 1;
 const normY = ((body.y - bounds.floorY) / worldHeight) * 2 - 1;
 const normRadius = (body.radius / worldHeight) * 2.2;
 return {
  x: normX,
  y: normY,
  radius: normRadius,
  squash: body.squash,
  plumpness: plumpnessSetting,
  knightVisor: knightVisorSetting,
 };
}

function handleWaveEvents(events: WaveEvent[], audio: SlimeAudioSynth): void {
 for (const ev of events) {
  switch (ev.type) {
   case "boss_spawn":
   case "boss_phase":
    audio.playBossRoar();
    break;
   case "wave_clear":
    audio.playWaveClear();
    break;
   case "victory":
    audio.playVictory();
    break;
   case "defeat":
    audio.playDefeat();
    break;
   default:
    break;
  }
 }
}

async function bootstrap(): Promise<void> {
 try {
  const renderer = new WebGPURenderer(canvas);
  await renderer.init();

  const solver = new PhysicsSolver();
  const controls = new PlayroomControls();
  const playroomProps = new PlayroomProps();
  const waves = new WaveDefenseStateMachine();
  const audio = new SlimeAudioSynth();

  const player = createBody({
   id: "player-slime",
   x: 0,
   y: 80,
   radius: 34,
   mass: 1.2,
   restitution: 0.45,
   isSlime: true,
  });
  solver.addBody(player);
  playroomProps.spawnDefaultLayout(solver);

  let playerHp = PLAYER_MAX_HP;
  let invulnTimer = 0;
  let dashCooldown = 0;
  let attackCooldown = 0;
  let lastBanner = "Wave 1 Started";
  let muted = false;

  const unlockAudio = (): void => {
   audio.unlock();
  };
  window.addEventListener("pointerdown", unlockAudio, { once: true });
  window.addEventListener("keydown", unlockAudio, { once: true });
  window.addEventListener("keydown", (e) => {
   if (e.code === "KeyM") {
    muted = !muted;
    audio.setMuted(muted);
   }
  });

  controls.attach(window);
  window.addEventListener("resize", () => renderer.resize());

  const startEvents = waves.start();
  handleWaveEvents(startEvents, audio);

  function updateHud(): void {
   if (!hudEl) return;
   const boss = waves.activeEnemies.find((e) => e.isBoss);
   const bossText = boss
    ? ` | BOSS: ${boss.bossName} P${boss.phase ?? 1} (${Math.max(0, Math.ceil(boss.hp))}/${boss.maxHp})`
    : "";
   const waveNum = Math.max(1, waves.currentWaveIndex + 1);
   hudEl.textContent = `Slime Hero • HP ${Math.max(0, Math.ceil(playerHp))}/${PLAYER_MAX_HP} • Wave ${waveNum} [${waves.state}] • Enemies: ${waves.activeEnemies.length}${bossText} • ${lastBanner} (M: ${muted ? "Muted" : "SFX"})`;
  }

  function update(fixedDt: number): void {
   if (invulnTimer > 0) invulnTimer = Math.max(0, invulnTimer - fixedDt);
   if (dashCooldown > 0) dashCooldown = Math.max(0, dashCooldown - fixedDt);
   if (attackCooldown > 0) attackCooldown = Math.max(0, attackCooldown - fixedDt);

   const input = controls.consume();

   if (waves.state !== "victory" && waves.state !== "defeat") {
    // Horizontal movement
    player.vx += input.moveX * PLAYER_MOVE_ACCEL * fixedDt;
    if (Math.abs(player.vx) > PLAYER_MAX_SPEED && dashCooldown <= 0.25) {
     player.vx = Math.sign(player.vx) * PLAYER_MAX_SPEED;
    }

    // Jump
    if (input.jumpPressed && player.grounded) {
     player.vy = PLAYER_JUMP_SPEED;
     player.grounded = false;
     player.squash = -0.28;
     audio.playBounce(1.0);
    }

    // Dash
    if (input.dashPressed && dashCooldown <= 0) {
     const dir = input.moveX !== 0 ? input.moveX : player.vx >= 0 ? 1 : -1;
     player.vx = dir * PLAYER_DASH_SPEED;
     player.squash = 0.24;
     dashCooldown = 0.45;
     audio.playDash();
    }

    // Slam
    if (input.slamPressed && !player.grounded) {
     player.vy = Math.min(player.vy, PLAYER_SLAM_SPEED);
     player.squash = -0.32;
    }

    // Attack nearby enemies & bosses
    if (input.shootPressed && attackCooldown <= 0) {
     attackCooldown = 0.22;
     let hitAny = false;
     for (const enemy of [...waves.activeEnemies]) {
      const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
      if (dist <= ATTACK_RANGE + (enemy.isBoss ? 40 : 0)) {
       const dmgEvents = waves.damageEnemy(enemy.id, ATTACK_DAMAGE);
       handleWaveEvents(dmgEvents, audio);
       hitAny = true;
       if (enemy.hp <= 0) {
        audio.playSplat();
       } else {
        audio.playHit();
       }
      }
     }
     if (hitAny) {
      player.squash = 0.18;
     }
    }
   }

   // Physics step & impacts
   const { impacts } = solver.step(fixedDt);
   for (const impact of impacts) {
    if (impact.a.id === player.id && impact.speed > 180) {
     audio.playBounce(impact.speed / 500);
    }
   }

   // Playroom props
   const propResult = playroomProps.update(fixedDt, player);
   if (propResult.bounced) audio.playBounce(1.35);
   if (propResult.boosted) audio.playDash();

   // Wave defense state machine
   const waveEvents = waves.update(fixedDt);
   for (const ev of waveEvents) {
    if (ev.type === "wave_start") lastBanner = `Wave ${ev.wave} Started`;
    if (ev.type === "boss_spawn") lastBanner = `Boss: ${ev.bossName}!`;
    if (ev.type === "boss_phase") lastBanner = `${ev.bossName} Phase ${ev.phase}!`;
    if (ev.type === "wave_clear") lastBanner = `Wave ${ev.wave} Cleared!`;
    if (ev.type === "victory") lastBanner = "Victory!";
    if (ev.type === "defeat") lastBanner = "Defeat!";
   }
   handleWaveEvents(waveEvents, audio);

   // Simple enemy steering & contact damage
   if (waves.state !== "victory" && waves.state !== "defeat") {
    for (const enemy of waves.activeEnemies) {
     const dir = player.x >= enemy.x ? 1 : -1;
     enemy.x += dir * enemy.speed * fixedDt;
     const dist = Math.hypot(enemy.x - player.x, enemy.y - player.y);
     const hitDist = player.radius + (enemy.isBoss ? 48 : 22);
     if (dist < hitDist && invulnTimer <= 0) {
      playerHp -= enemy.damage;
      invulnTimer = 0.75;
      player.vx = -dir * 320;
      player.vy = Math.max(player.vy, 280);
      player.squash = 0.3;
      audio.playHit();
      if (playerHp <= 0) {
       playerHp = 0;
       const defeatEvents = waves.triggerDefeat();
       handleWaveEvents(defeatEvents, audio);
       lastBanner = "Defeat!";
      }
     }
    }
   }

   updateHud();
  }

  const loop = new FixedLoop({
   update,
   render: () => renderer.render(worldToSlimeState(player)),
  });
  loop.start();
 } catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  errorEl.style.display = "flex";
  errorEl.textContent = `Slime Hero failed to start: ${message}`;
  console.error(err);
 }
}

void bootstrap();

