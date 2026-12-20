export interface Vec2 {
  x: number;
  y: number;
}

export interface Body {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  restitution: number;
  friction: number;
  isStatic?: boolean;
  isSlime?: boolean;
  squash: number;
  squashVel: number;
  grounded: boolean;
}

export interface WorldBounds {
  minX: number;
  maxX: number;
  floorY: number;
  ceilY: number;
}

export interface PhysicsConfig {
  gravity: number;
  airDrag: number;
  groundDrag: number;
  squashStiffness: number;
  squashDamping: number;
  bounds: WorldBounds;
}

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  gravity: 1450,
  airDrag: 0.992,
  groundDrag: 0.86,
  squashStiffness: 180,
  squashDamping: 12,
  bounds: {
    minX: -640,
    maxX: 640,
    floorY: 0,
    ceilY: 720,
  },
};

export function createBody(partial: Partial<Body> & { id: string; x: number; y: number; radius: number }): Body {
  return {
    vx: 0,
    vy: 0,
    mass: 1,
    restitution: 0.45,
    friction: 0.85,
    squash: 0,
    squashVel: 0,
    grounded: false,
    ...partial,
  };
}

export class PhysicsSolver {
  readonly bodies: Body[] = [];
  config: PhysicsConfig;

  constructor(config: Partial<PhysicsConfig> = {}) {
    this.config = {
      ...DEFAULT_PHYSICS_CONFIG,
      ...config,
      bounds: { ...DEFAULT_PHYSICS_CONFIG.bounds, ...config.bounds },
    };
  }

  addBody(body: Body): Body {
    this.bodies.push(body);
    return body;
  }

  removeBody(id: string): void {
    const idx = this.bodies.findIndex((b) => b.id === id);
    if (idx !== -1) this.bodies.splice(idx, 1);
  }

  step(dt: number): { impacts: Array<{ a: Body; b?: Body; speed: number }> } {
    const impacts: Array<{ a: Body; b?: Body; speed: number }> = [];
    const { gravity, airDrag, groundDrag, squashStiffness, squashDamping, bounds } = this.config;

    for (const b of this.bodies) {
      if (b.isStatic) continue;

      b.vy -= gravity * dt;
      b.vx *= b.grounded ? groundDrag : airDrag;
      b.vy *= airDrag;

      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.grounded = false;

      // Floor collision
      if (b.y - b.radius < bounds.floorY) {
        const impactSpeed = Math.abs(b.vy);
        b.y = bounds.floorY + b.radius;
        if (impactSpeed > 40) {
          b.vy = Math.abs(b.vy) * b.restitution;
          b.squash = Math.min(0.45, b.squash + impactSpeed * 0.00055);
          impacts.push({ a: b, speed: impactSpeed });
        } else {
          b.vy = 0;
        }
        b.grounded = true;
      }

      // Ceiling collision
      if (b.y + b.radius > bounds.ceilY) {
        b.y = bounds.ceilY - b.radius;
        b.vy = -Math.abs(b.vy) * b.restitution;
      }

      // Side walls
      if (b.x - b.radius < bounds.minX) {
        const impactSpeed = Math.abs(b.vx);
        b.x = bounds.minX + b.radius;
        b.vx = Math.abs(b.vx) * b.restitution;
        if (impactSpeed > 60) impacts.push({ a: b, speed: impactSpeed });
      } else if (b.x + b.radius > bounds.maxX) {
        const impactSpeed = Math.abs(b.vx);
        b.x = bounds.maxX - b.radius;
        b.vx = -Math.abs(b.vx) * b.restitution;
        if (impactSpeed > 60) impacts.push({ a: b, speed: impactSpeed });
      }

      // Spring-damper squash & stretch
      const springForce = -squashStiffness * b.squash - squashDamping * b.squashVel;
      b.squashVel += springForce * dt;
      b.squash += b.squashVel * dt;
    }

    // Pairwise circle-circle impulse resolution
    for (let i = 0; i < this.bodies.length; i++) {
      for (let j = i + 1; j < this.bodies.length; j++) {
        const a = this.bodies[i];
        const b = this.bodies[j];
        if (a.isStatic && b.isStatic) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minDist = a.radius + b.radius;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDist * minDist || distSq === 0) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;

        const invMassA = a.isStatic ? 0 : 1 / a.mass;
        const invMassB = b.isStatic ? 0 : 1 / b.mass;
        const invSum = invMassA + invMassB;
        if (invSum === 0) continue;

        const corr = overlap / invSum;
        if (!a.isStatic) {
          a.x -= nx * corr * invMassA;
          a.y -= ny * corr * invMassA;
        }
        if (!b.isStatic) {
          b.x += nx * corr * invMassB;
          b.y += ny * corr * invMassB;
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal > 0) continue;

        const e = Math.min(a.restitution, b.restitution);
        const impulse = (-(1 + e) * velAlongNormal) / invSum;

        if (!a.isStatic) {
          a.vx -= impulse * invMassA * nx;
          a.vy -= impulse * invMassA * ny;
          a.squash = Math.min(0.4, a.squash + Math.abs(impulse) * 0.0003);
        }
        if (!b.isStatic) {
          b.vx += impulse * invMassB * nx;
          b.vy += impulse * invMassB * ny;
          b.squash = Math.min(0.4, b.squash + Math.abs(impulse) * 0.0003);
        }

        if (Math.abs(velAlongNormal) > 80) {
          impacts.push({ a, b, speed: Math.abs(velAlongNormal) });
        }
      }
    }

    return { impacts };
  }
}
