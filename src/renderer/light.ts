/** The color of the light when there is no player. */
const RETROSTATION = '#54406f';

const VERTEX = `
attribute vec2 at;
void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

/**
 * Three soft shapes of color over the ground. The grain goes in before the colors are rounded to
 * the ones that a screen has, so that they show no bands.
 */
const FRAGMENT = `
precision highp float;
uniform vec2 size;
uniform vec3 ground, near, far, tint;

float shape(vec2 p, vec2 center, vec2 radius, float end) {
  float far = length((p - center * size) / (radius * size.x)) / end;
  return 1.0 - smoothstep(0.0, 1.0, far);
}

float random(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec4 light = vec4(tint, 1.0) * shape(p, vec2(0.34, 1.18), vec2(0.90, 0.44), 0.76);
  float a = shape(p, vec2(1.04, 0.62), vec2(0.74, 0.48), 0.78);
  light = vec4(far, 1.0) * a + light * (1.0 - a);
  a = shape(p, vec2(0.08, -0.12), vec2(0.70, 0.62), 0.76);
  light = vec4(near, 1.0) * a + light * (1.0 - a);
  vec3 color = ground * (1.0 - 0.42 * light.a) + 0.42 * light.rgb;
  vec3 grain = vec3(
    random(p) + random(p + 171.3),
    random(p + 311.7) + random(p + 523.1),
    random(p + 737.9) + random(p + 911.5)
  ) - 1.0;
  gl_FragColor = vec4(color + grain * 1.5 / 255.0, 1.0);
}`;

/** The red, green and blue of a color of CSS, from 0 to 1. */
function rgbOf(color: string): number[] {
  const pixel = new OffscreenCanvas(1, 1).getContext('2d')!;
  pixel.fillStyle = color;
  pixel.fillRect(0, 0, 1, 1);
  return [...pixel.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((value) => value / 255);
}

let brush: { canvas: OffscreenCanvas; gl: WebGLRenderingContext; program: WebGLProgram } | null;

/** What paints the light. Null when the graphics of the computer can't. */
function brushOf(): typeof brush {
  if (brush && !brush.gl.isContextLost()) return brush;
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, 'at'));
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);
  brush = { canvas, gl, program };
  return brush;
}

/**
 * Paints the light on a canvas, one dot for each one of the screen. Without it, the ground is seen.
 */
export function paintLight(on: HTMLCanvasElement, tint: string): void {
  const width = Math.round(on.clientWidth * devicePixelRatio);
  const height = Math.round(on.clientHeight * devicePixelRatio);
  if (width === 0 || height === 0) return;
  const light = brushOf();
  if (!light) return;
  const { canvas, gl, program } = light;
  const color = tint || RETROSTATION;
  const colors = {
    ground: getComputedStyle(document.documentElement).getPropertyValue('--ground'),
    near: `oklch(from ${color} calc(l * 1.12) c calc(h + 14))`,
    far: `oklch(from ${color} calc(l * 0.85) c calc(h - 34))`,
    tint: color,
  };
  canvas.width = width;
  canvas.height = height;
  gl.viewport(0, 0, width, height);
  gl.uniform2f(gl.getUniformLocation(program, 'size'), width, height);
  for (const [name, value] of Object.entries(colors))
    gl.uniform3fv(gl.getUniformLocation(program, name), rgbOf(value));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  on.width = width;
  on.height = height;
  on.getContext('2d', { alpha: false })!.drawImage(canvas, 0, 0);
}
