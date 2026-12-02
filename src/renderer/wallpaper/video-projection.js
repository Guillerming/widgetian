// Look into a monoscopic equirectangular video from the center of the sphere.
const VERTEX_SHADER = `#version 300 es
in vec2 a_position;
out vec2 v_screen;
void main() {
  v_screen = a_position;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_screen;
uniform sampler2D u_video;
uniform float u_aspect;
uniform float u_yaw;
out vec4 color;
const float PI = 3.14159265359;
void main() {
  // 75° at the shorter edge keeps the view usable in both landscape and portrait.
  vec2 scale = vec2(max(1.0, u_aspect), max(1.0, 1.0 / u_aspect)) * tan(radians(37.5));
  vec3 direction = normalize(vec3(v_screen * scale, 1.0));
  float longitude = atan(direction.x, direction.z) + u_yaw;
  float latitude = asin(clamp(direction.y, -1.0, 1.0));
  color = texture(u_video, vec2(0.5 + longitude / (2.0 * PI), 0.5 - latitude / PI));
}`;

const PIXEL_LIMIT = 1920 * 1080;
const RADIANS_PER_SECOND = Math.PI / 30; // One turn per minute.
const FULL_TURN = 2 * Math.PI;

const makeProgram = (gl) => {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
};

export const projectVideo = (video, parent) => {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = makeProgram(gl);
  if (!program) return null;

  const geometry = gl.createBuffer();
  const texture = gl.createTexture();
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const aspect = gl.getUniformLocation(program, "u_aspect");
  const heading = gl.getUniformLocation(program, "u_yaw");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

  let disposed = false;
  let rotating = true;
  let yaw = 0;
  let lastFrame;
  let textureWidth = 0;
  let textureHeight = 0;
  let frameCallback;
  let drawRequest;
  let dirty = true;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(drawRequest);
    video.cancelVideoFrameCallback(frameCallback);
    resize.disconnect();
    gl.deleteBuffer(geometry);
    gl.deleteTexture(texture);
    gl.deleteProgram(program);
    canvas.remove();
    delete video.dataset.projected;
  };

  const draw = () => {
    drawRequest = undefined;
    if (disposed || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const { clientWidth, clientHeight } = parent;
    if (!clientWidth || !clientHeight) return;
    if (dirty) {
      try {
        if (textureWidth !== video.videoWidth || textureHeight !== video.videoHeight) {
          textureWidth = video.videoWidth;
          textureHeight = video.videoHeight;
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
          if (gl.getError() !== gl.NO_ERROR) return dispose();
        } else {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, video);
        }
      } catch {
        return dispose();
      }
      dirty = false;
    }
    const scale = Math.min(devicePixelRatio, Math.sqrt(PIXEL_LIMIT / (clientWidth * clientHeight)));
    const width = Math.max(1, Math.round(clientWidth * scale));
    const height = Math.max(1, Math.round(clientHeight * scale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(aspect, clientWidth / clientHeight);
    gl.uniform1f(heading, yaw);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    video.dataset.projected = "true";
  };
  const schedule = () => {
    if (!disposed && drawRequest === undefined) drawRequest = requestAnimationFrame(draw);
  };
  const frame = (now) => {
    if (lastFrame !== undefined && rotating && !reducedMotion.matches && !video.paused) {
      yaw = (yaw + Math.min((now - lastFrame) / 1000, 0.1) * RADIANS_PER_SECOND) % FULL_TURN;
    }
    lastFrame = now;
    dirty = true;
    schedule();
    frameCallback = video.requestVideoFrameCallback(frame);
  };

  const resize = new ResizeObserver(schedule);
  canvas.addEventListener("webglcontextlost", dispose, { once: true });
  parent.append(canvas);
  resize.observe(parent);
  schedule();
  frameCallback = video.requestVideoFrameCallback(frame);
  return { dispose, rotate: (enabled) => { rotating = enabled; } };
};
