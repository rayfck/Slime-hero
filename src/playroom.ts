import { createBody, type Body, type PhysicsSolver } from "./physics";

export type PropKind = "crate" | "bouncePad" | "barrel" | "speedRing";

export interface PlayroomProp {
  id: string;
  kind: PropKind;
  body: Body;
  cooldown: number;
  triggered: boolean;
}

export interface InputState {
  moveX: number;
  jumpPressed: boolean;
  dashPressed: boolean;
  slamPressed: boolean;
  shootPressed: boolean;
  aimX: number;
  aimY: number;
}

export class PlayroomControls {
  private readonly keys = new Set<string>();
  private jumpQueued = false;
  private dashQueued = false;
  private slamQueued = false;
  private shootQueued = false;
  private aimX = 0;
  private aimY = 0;
  private targetEl: Window | null = null;

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) {
      e.preventDefault();
    }
    if (!this.keys.has(code)) {
      if (code === "Space" || code === "KeyW" || code === "ArrowUp") this.jumpQueued = true;
      if (code === "ShiftLeft" || code === "ShiftRight" || code === "KeyE") this.dashQueued = true;
      if (code === "KeyS" || code === "ArrowDown") this.slamQueued = true;
      if (code === "KeyF" || code === "KeyJ") this.shootQueued = true;
    }
    this.keys.add(code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    this.aimX = e.clientX;
    this.aimY = e.clientY;
  };

  private readonly onPointerDown = () => {
    this.shootQueued = true;
  };

  attach(win: Window = window): void {
    if (this.targetEl) return;
    this.targetEl = win;
    win.addEventListener("keydown", this.onKeyDown, { passive: false });
    win.addEventListener("keyup", this.onKeyUp);
    win.addEventListener("pointermove", this.onPointerMove);
    win.addEventListener("pointerdown", this.onPointerDown);
  }

  detach(): void {
    if (!this.targetEl) return;
    this.targetEl.removeEventListener("keydown", this.onKeyDown);
    this.targetEl.removeEventListener("keyup", this.onKeyUp);
    this.targetEl.removeEventListener("pointermove", this.onPointerMove);
    this.targetEl.removeEventListener("pointerdown", this.onPointerDown);
    this.targetEl = null;
  }

  consume(): InputState {
    const left = this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? -1 : 0;
    const right = this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0;
    const state: InputState = {
      moveX: left + right,
      jumpPressed: this.jumpQueued,
      dashPressed: this.dashQueued,
      slamPressed: this.slamQueued,
      shootPressed: this.shootQueued,
      aimX: this.aimX,
      aimY: this.aimY,
    };
    this.jumpQueued = false;
    this.dashQueued = false;
    this.slamQueued = false;
    this.shootQueued = false;
    return state;
  }
}

export class PlayroomProps {
  readonly props: PlayroomProp[] = [];
  private nextId = 1;

  spawnDefaultLayout(solver: PhysicsSolver): void {
    this.clear(solver);
    this.spawnProp(solver, "bouncePad", -320, 18);
    this.spawnProp(solver, "bouncePad", 320, 18);
    this.spawnProp(solver, "crate", -140, 28);
    this.spawnProp(solver, "crate", -140, 84);
    this.spawnProp(solver, "barrel", 180, 26);
    this.spawnProp(solver, "speedRing", 0, 240);
  }

  spawnProp(solver: PhysicsSolver, kind: PropKind, x: number, y: number): PlayroomProp {
    const id = `prop-${kind}-${this.nextId++}`;
    const isStatic = kind === "bouncePad" || kind === "speedRing";
    const radius = kind === "bouncePad" ? 36 : kind === "speedRing" ? 42 : 26;
    const mass = kind === "barrel" ? 1.6 : 1.0;
    const restitution = kind === "bouncePad" ? 1.35 : 0.35;

    const body = createBody({ id, x, y, radius, mass, restitution, isStatic });
    solver.addBody(body);

    const prop: PlayroomProp = { id, kind, body, cooldown: 0, triggered: false };
    this.props.push(prop);
    return prop;
  }

  update(dt: number, player: Body): { bounced: boolean; boosted: boolean } {
    let bounced = false;
    let boosted = false;

    for (const prop of this.props) {
      if (prop.cooldown > 0) prop.cooldown = Math.max(0, prop.cooldown - dt);
      const dx = player.x - prop.body.x;
      const dy = player.y - prop.body.y;
      const dist = Math.hypot(dx, dy);
      const triggerRadius = player.radius + prop.body.radius;

      if (prop.kind === "bouncePad" && dist <= triggerRadius && prop.cooldown <= 0) {
        player.vy = Math.max(player.vy, 780);
        player.squash = -0.35;
        prop.cooldown = 0.25;
        bounced = true;
      } else if (prop.kind === "speedRing" && dist <= triggerRadius && prop.cooldown <= 0) {
        const dir = player.vx >= 0 ? 1 : -1;
        player.vx = dir * Math.max(Math.abs(player.vx) * 1.45, 620);
        prop.cooldown = 0.8;
        prop.triggered = true;
        boosted = true;
      }
    }

    return { bounced, boosted };
  }

  clear(solver: PhysicsSolver): void {
    for (const p of this.props) solver.removeBody(p.id);
    this.props.length = 0;
  }
}
