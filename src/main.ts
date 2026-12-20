import { FixedLoop } from "./loop";
import { WebGPURenderer, type SlimeState } from "./renderer";

const canvas = document.getElementById("gpu-canvas") as HTMLCanvasElement;
const errorEl = document.getElementById("error") as HTMLDivElement;

const slime: SlimeState = {
  x: 0,
  y: -0.1,
  radius: 0.24,
  squash: 0,
};

let time = 0;

function update(fixedDt: number): void {
  time += fixedDt;
  const hop = Math.abs(Math.sin(time * 3.2));
  slime.y = -0.25 + hop * 0.45;
  slime.squash = (1 - hop) * 0.16;
}

async function bootstrap(): Promise<void> {
  try {
    const renderer = new WebGPURenderer(canvas);
    await renderer.init();

    window.addEventListener("resize", () => renderer.resize());

    const loop = new FixedLoop({
      update,
      render: () => renderer.render(slime),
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
