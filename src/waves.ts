export type WaveState = "idle" | "active" | "intermission" | "boss" | "victory" | "defeat";

export type EnemyArchetype = "grunt" | "jumper" | "brute" | "spitter";

export interface EnemyEntity {
  id: string;
  archetype: EnemyArchetype;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  x: number;
  y: number;
  isBoss?: boolean;
  bossName?: string;
  phase?: number;
}

export interface WaveDefinition {
  wave: number;
  enemies: Array<{ archetype: EnemyArchetype; count: number; interval: number }>;
  boss?: { name: string; hp: number; damage: number; speed: number };
}

export const DEFAULT_WAVES: WaveDefinition[] = [
  { wave: 1, enemies: [{ archetype: "grunt", count: 5, interval: 1.1 }] },
  { wave: 2, enemies: [{ archetype: "grunt", count: 6, interval: 0.9 }, { archetype: "jumper", count: 3, interval: 1.4 }] },
  {
    wave: 3,
    enemies: [{ archetype: "brute", count: 2, interval: 2.0 }, { archetype: "spitter", count: 3, interval: 1.5 }],
    boss: { name: "King Slime", hp: 280, damage: 18, speed: 120 },
  },
  {
    wave: 4,
    enemies: [{ archetype: "jumper", count: 5, interval: 0.85 }, { archetype: "spitter", count: 4, interval: 1.15 }],
    boss: { name: "Magma Core", hp: 420, damage: 24, speed: 150 },
  },
];

const ARCHETYPE_STATS: Record<EnemyArchetype, { hp: number; speed: number; damage: number }> = {
  grunt: { hp: 30, speed: 110, damage: 8 },
  jumper: { hp: 24, speed: 165, damage: 10 },
  brute: { hp: 90, speed: 75, damage: 18 },
  spitter: { hp: 40, speed: 95, damage: 12 },
};

export interface WaveEvent {
  type: "wave_start" | "enemy_spawn" | "boss_spawn" | "boss_phase" | "wave_clear" | "victory" | "defeat";
  wave: number;
  enemy?: EnemyEntity;
  bossName?: string;
  phase?: number;
}

export class WaveDefenseStateMachine {
  state: WaveState = "idle";
  currentWaveIndex = -1;
  readonly activeEnemies: EnemyEntity[] = [];
  private spawnQueue: Array<{ archetype: EnemyArchetype; delay: number }> = [];
  private spawnTimer = 0;
  private intermissionTimer = 0;
  private nextEnemyId = 1;

  constructor(private readonly waves: WaveDefinition[] = DEFAULT_WAVES) {}

  start(): WaveEvent[] {
    this.activeEnemies.length = 0;
    this.currentWaveIndex = -1;
    this.state = "idle";
    return this.beginNextWave();
  }

  private beginNextWave(): WaveEvent[] {
    this.currentWaveIndex++;
    if (this.currentWaveIndex >= this.waves.length) {
      this.state = "victory";
      return [{ type: "victory", wave: this.waves.length }];
    }

    const def = this.waves[this.currentWaveIndex];
    this.spawnQueue = [];
    for (const group of def.enemies) {
      for (let i = 0; i < group.count; i++) {
        this.spawnQueue.push({ archetype: group.archetype, delay: group.interval });
      }
    }
    this.spawnTimer = 0.25;
    this.state = "active";
    return [{ type: "wave_start", wave: def.wave }];
  }

  damageEnemy(id: string, amount: number): WaveEvent[] {
    const events: WaveEvent[] = [];
    const idx = this.activeEnemies.findIndex((e) => e.id === id);
    if (idx === -1) return events;

    const enemy = this.activeEnemies[idx];
    enemy.hp -= amount;

    if (enemy.isBoss && enemy.hp > 0 && enemy.hp <= enemy.maxHp * 0.5 && (enemy.phase ?? 1) === 1) {
      enemy.phase = 2;
      enemy.speed *= 1.3;
      enemy.damage = Math.round(enemy.damage * 1.25);
      events.push({
        type: "boss_phase",
        wave: this.currentWaveIndex + 1,
        bossName: enemy.bossName,
        phase: 2,
      });
    }

    if (enemy.hp <= 0) {
      this.activeEnemies.splice(idx, 1);
    }
    return events;
  }

  triggerDefeat(): WaveEvent[] {
    this.state = "defeat";
    return [{ type: "defeat", wave: Math.max(1, this.currentWaveIndex + 1) }];
  }

  update(dt: number): WaveEvent[] {
    const events: WaveEvent[] = [];
    if (this.state === "idle" || this.state === "victory" || this.state === "defeat") return events;

    if (this.state === "intermission") {
      this.intermissionTimer -= dt;
      if (this.intermissionTimer <= 0) {
        events.push(...this.beginNextWave());
      }
      return events;
    }

    const def = this.waves[this.currentWaveIndex];

    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const next = this.spawnQueue.shift()!;
        const stats = ARCHETYPE_STATS[next.archetype];
        const enemy: EnemyEntity = {
          id: `enemy-${this.nextEnemyId++}`,
          archetype: next.archetype,
          hp: stats.hp,
          maxHp: stats.hp,
          speed: stats.speed,
          damage: stats.damage,
          x: Math.random() > 0.5 ? 580 : -580,
          y: next.archetype === "jumper" ? 60 : 24,
        };
        this.activeEnemies.push(enemy);
        this.spawnTimer = next.delay;
        events.push({ type: "enemy_spawn", wave: def.wave, enemy });
      }
      return events;
    }

    if (this.state === "active" && this.activeEnemies.length === 0) {
      if (def.boss) {
        const boss: EnemyEntity = {
          id: `boss-${this.nextEnemyId++}`,
          archetype: "brute",
          hp: def.boss.hp,
          maxHp: def.boss.hp,
          speed: def.boss.speed,
          damage: def.boss.damage,
          x: 520,
          y: 48,
          isBoss: true,
          bossName: def.boss.name,
          phase: 1,
        };
        this.activeEnemies.push(boss);
        this.state = "boss";
        events.push({ type: "boss_spawn", wave: def.wave, enemy: boss, bossName: def.boss.name });
      } else {
        this.state = "intermission";
        this.intermissionTimer = 3.0;
        events.push({ type: "wave_clear", wave: def.wave });
      }
      return events;
    }

    if (this.state === "boss" && this.activeEnemies.length === 0) {
      if (this.currentWaveIndex + 1 >= this.waves.length) {
        this.state = "victory";
        events.push({ type: "victory", wave: def.wave });
      } else {
        this.state = "intermission";
        this.intermissionTimer = 4.0;
        events.push({ type: "wave_clear", wave: def.wave });
      }
    }

    return events;
  }
}
