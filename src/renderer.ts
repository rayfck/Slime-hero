export interface SlimeState {
  x: number;
  y: number;
  radius: number;
  squash: number;
}

const SLIME_SHADER = /* wgsl */ `
struct Uniforms {
  center: vec2<f32>,
  scale: vec2<f32>,
  aspect: f32,
  _pad: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VertexOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) local: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) idx: u32) -> VertexOut {
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0)
  );
  let p = corners[idx];
  var out: VertexOut;
  out.local = p;
  let world = u.center + p * u.scale;
  out.pos = vec4<f32>(world.x / u.aspect, world.y, 0.0, 1.0);
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  // Simple rounded dome silhouette for Slime Hero
  let p = in.local;
  let dist = length(vec2<f32>(p.x, p.y * 1.15 + 0.08));
  if (dist > 1.0) {
    discard;
  }

  let highlight = smoothstep(0.65, 0.0, length(p - vec2<f32>(-0.28, 0.3)));
  let body = mix(vec3<f32>(0.12, 0.72, 0.50), vec3<f32>(0.42, 0.96, 0.72), highlight);

  // Eyes
  let leftEye = length(p - vec2<f32>(-0.26, 0.12));
  let rightEye = length(p - vec2<f32>( 0.26, 0.12));
  if (leftEye < 0.11 || rightEye < 0.11) {
    return vec4<f32>(0.05, 0.10, 0.12, 1.0);
  }

  return vec4<f32>(body, 0.95);
}
`;

export class WebGPURenderer {
  private device!: GPUDevice;
  private context!: GPUCanvasContext;
  private format!: GPUTextureFormat;
  private pipeline!: GPURenderPipeline;
  private uniformBuffer!: GPUBuffer;
  private bindGroup!: GPUBindGroup;
  private readonly uniformData = new Float32Array(6);

  constructor(private readonly canvas: HTMLCanvasElement) {}

  async init(): Promise<void> {
    if (!navigator.gpu) {
      throw new Error("WebGPU is not supported in this browser.");
    }

    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error("No WebGPU adapter found.");
    }

    this.device = await adapter.requestDevice();
    const context = this.canvas.getContext("webgpu");
    if (!context) {
      throw new Error("Failed to acquire WebGPU canvas context.");
    }
    this.context = context;
    this.format = navigator.gpu.getPreferredCanvasFormat();

    this.resize();

    const shaderModule = this.device.createShaderModule({
      label: "Slime Hero Shader",
      code: SLIME_SHADER,
    });

    this.uniformBuffer = this.device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.pipeline = this.device.createRenderPipeline({
      label: "Slime Hero Pipeline",
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vs_main",
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fs_main",
        targets: [
          {
            format: this.format,
            blend: {
              color: {
                srcFactor: "src-alpha",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
              },
              alpha: {
                srcFactor: "one",
                dstFactor: "one-minus-src-alpha",
                operation: "add",
              },
            },
          },
        ],
      },
      primitive: {
        topology: "triangle-list",
      },
    });

    this.bindGroup = this.device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        {
          binding: 0,
          resource: { buffer: this.uniformBuffer },
        },
      ],
    });
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.floor(window.innerWidth * dpr));
    const height = Math.max(1, Math.floor(window.innerHeight * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.context.configure({
      device: this.device,
      format: this.format,
      alphaMode: "opaque",
    });
  }

  render(slime: SlimeState): void {
    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const scaleX = slime.radius * (1 + slime.squash);
    const scaleY = slime.radius * (1 - slime.squash * 0.65);

    this.uniformData[0] = slime.x;
    this.uniformData[1] = slime.y;
    this.uniformData[2] = scaleX;
    this.uniformData[3] = scaleY;
    this.uniformData[4] = aspect;
    this.uniformData[5] = 0;

    this.device.queue.writeBuffer(this.uniformBuffer, 0, this.uniformData);

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: 0.05, g: 0.07, b: 0.11, a: 1.0 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });

    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.draw(6);
    pass.end();

    this.device.queue.submit([encoder.finish()]);
  }
}
