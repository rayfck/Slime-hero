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
  metallic: f32,
  squash: f32,
  plumpness: f32,
  baseColor: vec4<f32>,
  highlightColor: vec4<f32>,
  visorColor: vec4<f32>,
  trimColor: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VertexOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) local: vec2<f32>,
  @location(1) shade: f32,
  @location(2) sheenDir: f32,
  @location(3) jiggleWeight: f32,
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

  // Vertex weighting: heavier gelatinous displacement around the belly and lower limbs
  let bellyWeight = clamp(1.0 - abs(p.y + 0.12) * 1.4, 0.0, 1.0);
  let jiggle = u.squash * (0.45 + 0.55 * bellyWeight);
  var displaced = p;
  displaced.x *= 1.0 + jiggle * 0.22;
  displaced.y -= jiggle * (1.0 - abs(p.x)) * 0.06;

  var out: VertexOut;
  out.local = p;
  out.jiggleWeight = bellyWeight;

  // Vertex-level directional shading from upper-left key light
  let keyDir = normalize(vec2<f32>(-0.55, 0.83));
  out.shade = clamp(dot(displaced, keyDir) * 0.5 + 0.5, 0.0, 1.0);
  out.sheenDir = dot(displaced, normalize(vec2<f32>(-0.7, 0.71)));

  // Slightly expand quad height to comfortably frame humanoid head, torso, and limbs
  let world = u.center + displaced * vec2<f32>(u.scale.x * 1.15, u.scale.y * 1.32);
  out.pos = vec4<f32>(world.x / u.aspect, world.y, 0.0, 1.0);
  return out;
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

fn sdCircle(p: vec2<f32>, c: vec2<f32>, r: f32) -> f32 {
  return length(p - c) - r;
}

fn sdCapsule(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  // Subtle surface displacement to keep the gelatinous silhouette plump and organic
  var p = in.local;
  let bellyBulge = 1.0 - 0.14 * u.plumpness * exp(-pow((p.y + 0.10) * 3.2, 2.0));
  p.x *= bellyBulge;
  p.y += sin(p.x * 4.0) * 0.012 * u.squash;

  // Humanoid knight-slime SDF with rounded limbs and plump belly
  let k = 0.16 * u.plumpness; // smooth blend radius for gelatinous joints

  // Helmet / head
  let head = sdCircle(p, vec2<f32>(0.0, 0.56), 0.28);
  // Plump torso & belly
  let chest = sdCircle(p, vec2<f32>(0.0, 0.12), 0.30);
  let belly = sdCircle(p, vec2<f32>(0.0, -0.14), 0.33);
  let torso = smin(chest, belly, k);

  // Rounded gelatinous arms with subtle knight pauldron shoulders
  let leftArm = sdCapsule(p, vec2<f32>(-0.30, 0.18), vec2<f32>(-0.52, -0.18), 0.145);
  let rightArm = sdCapsule(p, vec2<f32>( 0.30, 0.18), vec2<f32>( 0.52, -0.18), 0.145);
  let leftPauldron = sdCircle(p, vec2<f32>(-0.34, 0.22), 0.17);
  let rightPauldron = sdCircle(p, vec2<f32>( 0.34, 0.22), 0.17);

  // Rounded sturdy legs
  let leftLeg = sdCapsule(p, vec2<f32>(-0.18, -0.34), vec2<f32>(-0.22, -0.76), 0.155);
  let rightLeg = sdCapsule(p, vec2<f32>( 0.18, -0.34), vec2<f32>( 0.22, -0.76), 0.155);

  // Blend all parts into one plump gelatinous knight silhouette
  var d = smin(head, torso, k * 0.85);
  d = smin(d, smin(leftArm, leftPauldron, k * 0.6), k);
  d = smin(d, smin(rightArm, rightPauldron, k * 0.6), k);
  d = smin(d, leftLeg, k);
  d = smin(d, rightLeg, k);

  if (d > 0.0) {
    discard;
  }

  // Approximate dome normal from SDF distance for metallic sheen & Fresnel rim
  let distNorm = clamp(1.0 + d * 2.2, 0.0, 1.0);
  let nz = sqrt(max(0.0, 1.0 - distNorm * distNorm));
  let normal = normalize(vec3<f32>(p.x * 0.9, (p.y + 0.05) * 0.9, nz + 0.25));
  let lightDir = normalize(vec3<f32>(-0.45, 0.65, 0.61));
  let viewDir = vec3<f32>(0.0, 0.0, 1.0);
  let halfVec = normalize(lightDir + viewDir);

  let ndl = max(dot(normal, lightDir), 0.0);
  let spec = pow(max(dot(normal, halfVec), 0.0), 26.0);
  let fresnel = pow(1.0 - max(dot(normal, viewDir), 0.0), 2.8);

  // Diagonal metallic sheen band driven by vertex shading & belly weighting
  let band = smoothstep(0.30, 0.0, abs(in.sheenDir - 0.16));
  let baseMix = mix(
    u.baseColor.rgb,
    u.highlightColor.rgb,
    clamp(in.shade * 0.42 + ndl * 0.48 + in.jiggleWeight * 0.10, 0.0, 1.0)
  );
  var color = baseMix + u.highlightColor.rgb * (spec * 0.85 + band * 0.22) * u.metallic;

  // Armored rim highlight & subtle brass trim around silhouette edges
  let rim = smoothstep(-0.09, -0.005, d);
  color = mix(color, u.trimColor.rgb, rim * (0.45 + fresnel * 0.45) * u.metallic);

  // Subtle belt / chest armor band accent on the plump belly
  let belt = abs(p.y + 0.08 + 0.05 * (p.x * p.x));
  if (belt < 0.035 && abs(p.x) < 0.34) {
    color = mix(color, u.trimColor.rgb, 0.72);
  }

  // Distinctive knight visor accent on the helmet head
  let visorY = p.y - 0.56;
  let inVisorWidth = abs(p.x) < 0.22;
  let inVisorSlit = abs(visorY + 0.14 * (p.x * p.x)) < 0.058;
  let inVisorFrame = abs(p.x) < 0.255 && abs(visorY + 0.14 * (p.x * p.x)) < 0.082;

  if (inVisorFrame && !(inVisorWidth && inVisorSlit)) {
    // Brushed gold/brass visor rim
    return vec4<f32>(mix(u.trimColor.rgb, vec3<f32>(1.0, 0.96, 0.78), spec * 0.5), 1.0);
  }

  if (inVisorWidth && inVisorSlit) {
    // Dark tempered steel visor with subtle metallic glint and glowing eye slits
    let visorGlint = smoothstep(0.08, 0.0, abs(p.x + 0.08)) * 0.25 * u.metallic;
    let leftEye = smoothstep(0.042, 0.015, length(vec2<f32>(p.x + 0.095, visorY)));
    let rightEye = smoothstep(0.042, 0.015, length(vec2<f32>(p.x - 0.095, visorY)));
    let eyeGlow = max(leftEye, rightEye);
    let visorRgb = u.visorColor.rgb + vec3<f32>(visorGlint) + vec3<f32>(0.35, 0.95, 0.55) * eyeGlow * 0.8;
    return vec4<f32>(visorRgb, 1.0);
  }

  return vec4<f32>(color, 0.96);
}
`;

export class WebGPURenderer {
  private device!: GPUDevice;
  private context!: GPUCanvasContext;
  private format!: GPUTextureFormat;
  private pipeline!: GPURenderPipeline;
  private uniformBuffer!: GPUBuffer;
  private bindGroup!: GPUBindGroup;
  private readonly uniformData = new Float32Array(24);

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
      label: "Slime Hero Plump Green Knight Shader",
      code: SLIME_SHADER,
    });

    this.uniformBuffer = this.device.createBuffer({
      size: 96,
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

    // Transform, lighting, and gelatinous deformation parameters
    this.uniformData[0] = slime.x;
    this.uniformData[1] = slime.y;
    this.uniformData[2] = scaleX;
    this.uniformData[3] = scaleY;
    this.uniformData[4] = aspect;
    this.uniformData[5] = 0.85; // metallic sheen intensity
    this.uniformData[6] = slime.squash; // vertex/surface jiggle driver
    this.uniformData[7] = 1.0; // plumpness / gelatinous blend weight

    // baseColor: deep emerald knight green
    this.uniformData[8] = 0.09;
    this.uniformData[9] = 0.42;
    this.uniformData[10] = 0.24;
    this.uniformData[11] = 1.0;

    // highlightColor: bright metallic emerald-lime sheen
    this.uniformData[12] = 0.48;
    this.uniformData[13] = 0.92;
    this.uniformData[14] = 0.58;
    this.uniformData[15] = 1.0;

    // visorColor: dark tempered steel visor slit
    this.uniformData[16] = 0.06;
    this.uniformData[17] = 0.10;
    this.uniformData[18] = 0.11;
    this.uniformData[19] = 1.0;

    // trimColor: brushed gold/brass visor frame, belt & rim accent
    this.uniformData[20] = 0.85;
    this.uniformData[21] = 0.72;
    this.uniformData[22] = 0.28;
    this.uniformData[23] = 1.0;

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
    
