/*
 * GLSL. One fragment shader per era, plus the shared post-processing passes.
 * Scenes work in linear light and may go brighter than 1; the bloom and the
 * tone curve in COMPOSITE deal with that.
 */
(function (root) {
  const VERTEX = `#version 300 es
  void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }`;

  const COMMON = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform vec2 uRes;
  uniform float uTime, uTravel, uFade;
  uniform float uBass, uMid, uTreble, uLevel, uKick, uFlash, uBeat, uCentroid;
  uniform vec3 uPal[4];          // shadow, body, accent, highlight
  uniform sampler2D uAudio;      // row 0: spectrum, row 1: waveform

  float band(float x) { return texture(uAudio, vec2(clamp(x, 0.01, 0.99), 0.25)).r; }
  float wave(float x) { return texture(uAudio, vec2(clamp(x, 0.01, 0.99), 0.75)).r * 2.0 - 1.0; }

  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
    return s;
  }
  mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  `;

  // uv is centred, with y from -0.5 to 0.5. A new era dissolves in through noise.
  const MAIN = `
  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    // On a tall screen, step back so that the scene still fits.
    uv *= max(1.0, 0.85 * uRes.y / uRes.x);
    float n = 0.7 * noise(uv * 5.0) + 0.3 * noise(uv * 17.0);
    float a = uFade >= 1.0 ? 1.0 : smoothstep(n - 0.12, n + 0.12, uFade * 1.24 - 0.12);
    outColor = vec4(max(scene(uv), 0.0), a);
  }`;

  /* Balloons drifting up through smoke, lit by a doorway and a camera flash. */
  const HOUSE_OF_BALLOONS = `
  vec3 scene(vec2 uv) {
    float drift = uTravel * 0.10;
    float smoke = fbm(uv * 2.2 + vec2(drift * 0.6, -drift) + fbm(uv * 3.0 - drift) * 0.9);
    vec2 lamp = vec2(-0.62, 0.34);
    float beam = exp(-2.4 * length((uv - lamp) * vec2(0.8, 1.0)));
    float shade = 0.01 + 0.62 * beam * (0.5 + 0.35 * uBass) * (0.35 + smoke)
                + 0.07 * smoke * smoke * (0.6 + uMid) + uFlash * 0.14 * smoke;
    vec3 col = mix(uPal[0], uPal[2], shade);

    const int COUNT = 22;
    for (int i = 0; i < COUNT; i++) {
      float id = float(i), h = hash(id + 1.0), h2 = hash(id + 41.0), h3 = hash(id + 87.0);
      float depth = id / float(COUNT - 1);              // 0 far, 1 near
      float energy = band(fract(id * 0.381) * 0.8);
      float r = mix(0.035, 0.17, depth * depth) * (0.9 + 0.2 * h3) * (1.0 + 0.10 * energy + 0.05 * uKick);
      float rise = fract(h2 + drift * mix(0.25, 0.7, depth) + id * 0.137);
      vec2 c = vec2((fract(h + id * 0.618) - 0.5) * 2.1, mix(-0.75, 0.85, rise));
      c.x += 0.03 * sin(uTime * (0.4 + h) + id * 2.0);
      vec2 p = (uv - c) / r;
      p = rot(0.14 * sin(uTime * 0.6 + id)) * p;

      // String
      float sway = 0.16 * sin(p.y * 1.3 + uTime * 1.2 + id) * smoothstep(-1.1, -3.5, p.y);
      float line = smoothstep(0.035, 0.0, abs(p.x - sway)) * step(p.y, -1.12) * smoothstep(-5.0, -2.0, p.y);
      col = mix(col, uPal[1] * (0.35 + beam), line * 0.55 * (0.3 + depth));

      // Body: a sphere pinched towards the knot
      vec2 q = vec2(p.x / (1.0 + 0.17 * p.y), p.y * 0.90);
      float d = length(q);
      float soft = 0.012 + 0.05 * pow(abs(depth - 0.62) * 1.7, 2.0) + 0.002 / r;
      float knot = smoothstep(0.02, 0.0, abs(p.x) - 0.09 * smoothstep(-1.02, -1.24, p.y))
                 * step(-1.24, p.y) * step(p.y, -1.0);
      float mask = max(smoothstep(1.0 + soft, 1.0 - soft, d), knot);
      if (mask > 0.001) {
        vec3 n = vec3(q, sqrt(max(0.0, 1.0 - d * d)));
        vec3 l = normalize(vec3(lamp - c, 0.35));
        float diffuse = pow(max(0.0, dot(n, l) * 0.6 + 0.4), 2.0);
        float rim = pow(1.0 - n.z, 3.0);
        float glint = smoothstep(0.32, 0.0, length((q - vec2(-0.36, 0.42)) * rot(0.7) * vec2(1.0, 2.1)));
        float bounce = smoothstep(0.5, 0.0, length((q - vec2(0.42, -0.5)) * vec2(1.0, 1.4)));
        float tone = mix(0.10, 0.85, step(0.55, h3) * 0.6 + 0.4 * h2);
        float near = exp(-1.1 * length(c - lamp));
        vec3 body = uPal[0] + tone * uPal[2] * diffuse * (0.35 + 2.0 * near) * (0.7 + 0.7 * energy);
        body += uPal[2] * rim * (0.10 + 0.5 * near);
        body += uPal[3] * glint * glint * (0.5 + 0.8 * uKick);
        body += uPal[1] * bounce * 0.12;
        // Camera flash: straight-on light, hottest in the middle of each balloon
        body += uFlash * uPal[3] * tone * pow(n.z, 1.5) * 0.9;
        body = mix(body, col, (1.0 - depth) * 0.55);     // haze over the far ones
        col = mix(col, body, mask * 0.97);
      }
    }
    return col;
  }`;

  /* A corridor of neon frames with a four-point star at the end of it. */
  const STARBOY = `
  float bolt(vec2 p, float seed) {
    float x = (fbm(vec2(p.y * 4.0 + seed * 9.0, seed)) - 0.47) * 0.55;
    x += (noise(vec2(p.y * 26.0, seed * 3.0)) - 0.5) * 0.05;
    return 0.0022 / (abs(p.x - x) + 0.0016);
  }
  vec3 tube(float id) {
    return mod(id, 3.0) < 2.0 ? uPal[2] : uPal[3];
  }
  vec3 scene(vec2 uv) {
    vec2 c = vec2(0.05 * sin(uTime * 0.23), 0.02 + 0.02 * sin(uTime * 0.31));
    vec2 p = rot(0.07 * sin(uTime * 0.17)) * (uv - c);
    vec2 size = vec2(0.62, 0.36);
    vec2 t2 = size / max(abs(p), 1e-4);
    float t = min(t2.x, t2.y);                          // depth of the wall we hit
    bool side = t2.x < t2.y;
    float along = side ? p.y * t / size.y : p.x * t / size.x;   // -1..1 across that wall
    bool isFloor = !side && p.y < 0.0;

    float z = t * 0.75 + uTravel * 0.9;
    float fog = exp(-0.16 * t);
    vec3 col = vec3(0.0);

    // Neon frames, each one tied to a band of the spectrum
    for (int k = -1; k <= 1; k++) {
      float id = floor(z) + float(k);
      float d = abs(z - (id + 0.5));
      float e = 0.25 + 1.6 * band(fract(id * 0.2371) * 0.85);
      vec3 hue = tube(id);
      col += hue * e * (smoothstep(0.035, 0.012, d) * 3.0 + 0.055 / (d * d * 14.0 + 0.09)) * fog;
      col += vec3(1.0, 0.9, 0.9) * e * smoothstep(0.016, 0.0, d) * 2.0 * fog;
    }
    // Wall panels catch that light
    float panel = smoothstep(0.0, 0.03, abs(fract(along * 2.5 + 0.5) - 0.5))
                * smoothstep(0.0, 0.05, abs(fract(z * 2.0) - 0.5));
    float grime = 0.55 + 0.6 * noise(vec2(along * 6.0, z * 5.0));
    vec3 base = mix(uPal[1], uPal[3] * 0.25, 0.5 + 0.5 * sin(z * 0.45));
    col = col * mix(0.55, 1.0, panel) * grime + base * 0.10 * fog * panel;

    // Wet floor: long smears of the star and the tubes
    if (isFloor) {
      float streak = noise(vec2(along * 26.0, z * 0.7));
      col *= 0.55 + 0.9 * streak;
      col += uPal[2] * exp(-abs(p.x) * 9.0) * (0.25 + uBass) * 0.55 * streak;
    }
    // Tubes running down the four corners
    float corner = abs(t2.x - t2.y) / t;
    col += uPal[2] * (0.012 / (corner + 0.02)) * (0.35 + 1.3 * uBass) * fog;

    // The star
    float r = length(p);
    float glow = 0.35 + 0.9 * uKick + 0.6 * uLevel;
    vec2 a = abs(p);
    float star = 0.0016 / (a.x * a.y * 9.0 + r * r * 0.30 + 0.0006);
    col = mix(col, uPal[0], smoothstep(0.10, 0.0, r) * 0.8);
    col += (uPal[2] * 0.75 + uPal[3] * 0.25) * star * glow;
    col += vec3(1.0, 0.93, 0.96) * smoothstep(0.020, 0.0, sqrt(a.x) * sqrt(a.y) + r * 0.13) * glow * 2.2;

    // Lightning with the snare
    if (uFlash > 0.01) {
      float seed = floor(uTravel * 3.0);
      vec2 q = uv - vec2((hash(seed) - 0.5) * 0.9, 0.0);
      col += (uPal[3] * 1.2 + 0.5) * bolt(q, seed) * uFlash * 2.2;
      col += uPal[3] * uFlash * 0.05;
    }
    return col;
  }`;

  /* Driving into a red city after rain. The skyline is the spectrum. */
  const AFTER_HOURS = `
  const float HORIZON = -0.10;

  vec3 city(vec2 p) {
    float y = p.y - HORIZON;
    float haze = fbm(vec2(p.x * 1.6 + uTravel * 0.03, y * 3.0 - uTime * 0.015));
    vec3 col = mix(uPal[2] * 0.62, uPal[0], smoothstep(-0.05, 0.52, y + (haze - 0.5) * 0.18));
    col += uPal[1] * haze * 0.45 * exp(-y * 2.0);

    // A low, swollen moon
    vec2 m = p - vec2(0.0, HORIZON + 0.25);
    float r = length(m), size = 0.175 + 0.012 * uKick;
    float disc = smoothstep(size + 0.003, size - 0.003, r);
    float bands = 0.75 + 0.35 * fbm(m * vec2(5.0, 16.0) + uTravel * 0.05);
    col = mix(col, mix(uPal[2], uPal[3], 0.85 * smoothstep(-0.12, 0.24, m.y)) * bands * (0.85 + 0.45 * uBass), disc);
    col += uPal[2] * 0.022 / (abs(r - size) + 0.06) * (0.5 + uBass) * (1.0 - disc);

    for (int layer = 0; layer < 3; layer++) {
      float L = float(layer);
      float w = mix(0.055, 0.105, L / 2.0);
      float x = p.x + uTravel * 0.006 * (L + 1.0) + L * 7.3;
      float id = floor(x / w), f = fract(x / w);
      float h = hash(id * 1.7 + L * 31.0);
      // Low notes in the middle of the street, high notes at the edges
      float e = band(clamp(abs(p.x - (f - 0.5) * w) * 0.95, 0.0, 0.9));
      float valley = smoothstep(0.02, 0.75, abs(p.x - (f - 0.5) * w));
      float top = (0.035 + 0.09 * h + 0.16 * e) * mix(0.75, 1.0, h) * mix(1.15, 0.85, L / 2.0)
                + valley * (0.10 + 0.15 * h);
      float step2 = step(0.6, h) * step(abs(f - 0.5), 0.28) * 0.02;
      float inside = step(y, top + step2) * step(0.03, f);
      vec3 wall = mix(uPal[1] * 0.26, uPal[0] * 0.8, L / 2.0) + uPal[2] * 0.09 * exp(-y * 9.0);

      vec2 g = vec2(f * floor(5.0 + 3.0 * h), y / 0.0135);
      vec2 cell = floor(g), in2 = fract(g);
      float lit = step(0.62 - 0.22 * e, hash(cell + id * 13.7 + L * 5.0));
      float pane = step(0.22, in2.x) * step(in2.x, 0.78) * step(0.25, in2.y) * step(in2.y, 0.75);
      float flick = 0.55 + 0.7 * step(0.5, hash(cell.yx + id + floor(uTime * 1.5))) * uTreble;
      vec3 lamp = mix(uPal[3], uPal[2], step(0.72, hash(cell + 3.1 + id)));
      wall += lamp * lit * pane * flick * (0.35 + 1.1 * e) * step(y, top - 0.012);
      // Rooftop beacon
      wall += uPal[2] * 3.0 * step(0.7, h) * smoothstep(0.05, 0.0, length(vec2(f - 0.5, (y - top - step2 + 0.004) / w)))
            * (1.0 - uBeat);
      col = mix(col, wall, inside);
    }
    return col;
  }

  vec3 scene(vec2 uv) {
    vec3 col;
    if (uv.y > HORIZON) {
      col = city(uv);
    } else {
      float depth = HORIZON - uv.y;                     // 0 at the horizon
      float z = 0.09 / (depth + 0.004);
      vec2 road = vec2(uv.x * z * 5.0, z * 5.0 + uTravel * 2.2);
      float ripple = fbm(road * vec2(1.4, 2.2)) - 0.47;
      float puddle = smoothstep(0.40, 0.62, fbm(road * vec2(0.55, 0.35) + 4.0));
      vec2 m = vec2(uv.x + ripple * (0.05 + 0.32 * depth), HORIZON + depth * mix(1.25, 0.95, puddle) + abs(ripple) * 0.10);
      vec3 mirror = city(m);
      vec3 smear = city(vec2(uv.x + ripple * 0.06, HORIZON + 0.03 + depth * 0.35));
      col = mix(uPal[0] * 1.2 + smear * 0.20, mirror * 0.75, 0.35 + 0.5 * puddle);
      col += uPal[2] * 0.10 * exp(-depth * 9.0) * (0.6 + uBass);

      // Lane markings rush past underneath
      float fade = smoothstep(0.0, 0.12, depth);
      float lane = smoothstep(0.075, 0.05, abs(road.x)) * step(0.5, fract(road.y * 0.35));
      float kerb = smoothstep(0.09, 0.05, abs(abs(road.x) - 2.6));
      col += uPal[3] * (lane * 0.85 + kerb * 0.35) * fade * (0.45 + 0.8 * uKick);

      // Tail lights ahead
      for (int i = 0; i < 4; i++) {
        float s = float(i), q = fract(hash(s + 3.0) + uTravel * 0.045 * (0.5 + hash(s)));
        float cz = mix(0.30, 0.012, q);
        float cx = (mod(s, 2.0) * 2.0 - 1.0) * cz * 2.7;
        for (int j = -1; j <= 1; j += 2) {
          vec2 d = vec2(uv.x - cx - float(j) * cz * 0.55, uv.y - (HORIZON - cz * 0.8));
          col += uPal[2] * smoothstep(0.0, 0.2, q) * (0.00005 + 0.0016 * cz * cz) / (dot(d, d) + 0.00001 + 0.003 * cz * cz) * (0.7 + uKick);
          col += uPal[2] * 0.35 * smoothstep(0.0, 0.2, q) * exp(-abs(d.x) / (cz * 0.09 + 0.002)) * step(d.y, 0.0) * exp(d.y * 9.0) * (0.5 + ripple);
        }
      }
    }

    // Out-of-focus lights on the windscreen
    for (int i = 0; i < 11; i++) {
      float s = float(i) + 11.0;
      float q = fract(hash(s) + uTravel * 0.02 * (0.5 + hash(s + 5.0)));
      float a = hash(s + 9.0) * 6.2832;
      vec2 c = vec2(cos(a) * 1.25, sin(a) * 0.55) * (0.35 + 0.85 * q);
      float r = 0.022 + 0.055 * q * (0.5 + hash(s + 2.0));
      float d = length(uv - c) / r;
      float e = band(hash(s + 7.0) * 0.8);
      vec3 hue = mix(uPal[2], uPal[3], step(0.55, hash(s + 1.0)));
      col += hue * (smoothstep(1.0, 0.88, d) * 0.10 + smoothstep(0.12, 0.0, abs(d - 0.93)) * 0.10)
           * sin(q * 3.1416) * (0.35 + 1.8 * e);
    }
    // Rain
    vec2 rp = uv * vec2(46.0, 2.6) + vec2(uv.y * 5.0, uTime * 5.5);
    float drop = step(0.965, hash(floor(rp))) * smoothstep(0.5, 0.0, abs(fract(rp.x) - 0.5)) * smoothstep(0.0, 1.0, fract(rp.y));
    col += mix(uPal[2], uPal[3], 0.6) * drop * (0.05 + 0.30 * uTreble);
    col += uPal[2] * uFlash * 0.16 * exp(-3.0 * abs(uv.y - HORIZON));
    return col;
  }`;

  /* The light at the end of the tunnel, over still water, on the radio. */
  const DAWN_FM = `
  const float WATER = -0.17;

  vec3 sky(vec2 p) {
    vec2 q = p - vec2(0.0, 0.05);
    float r = length(q), a = atan(q.y, q.x);
    float turn = abs(a) / 3.14159;                      // mirrored, so no seam
    vec3 col = mix(uPal[1] * 0.75, uPal[0], smoothstep(0.05, 0.85, r));

    // Light shafts
    float shafts = noise(vec2(a * 5.0 + 20.0, uTime * 0.12)) * noise(vec2(a * 13.0 + 50.0, -uTime * 0.2));
    shafts *= smoothstep(3.14, 2.8, abs(a));
    col += uPal[2] * shafts * 1.5 * exp(-r * 2.7) * (0.35 + 1.1 * uMid);

    // Rings of the tunnel. Each carries the waveform around its rim.
    float bend = wave(turn) * 0.035 * smoothstep(0.03, 0.3, r) * (0.3 + uLevel);
    float z = 0.42 / (r + bend + 0.03) + uTravel * 0.55;
    float id = floor(z), f = abs(fract(z) - 0.5);
    float e = band(fract(id * 0.173) * 0.8);
    float width = 0.03 + 0.05 * r;
    float ring = smoothstep(width * 2.0, 0.0, f) + 0.10 / (1.0 + 60.0 * f * f);
    float reach = smoothstep(0.03, 0.12, r) * exp(-r * 1.1);
    vec3 hue = mix(uPal[2], uPal[3], 0.55 * exp(-r * 5.0) + 0.15 * e);
    col += hue * ring * reach * (0.18 + 1.7 * e);
    // Lamps studded along the walls
    float spoke = abs(fract(a * 18.0 / 6.28318) - 0.5);
    col += uPal[3] * smoothstep(0.10, 0.0, spoke) * smoothstep(0.10, 0.0, f) * reach * (0.3 + 2.2 * uTreble);

    // The light itself
    float glow = 0.55 + 0.45 * uLevel + 0.35 * uKick;
    col += uPal[3] * (0.0058 / (r * r + 0.007)) * glow;
    col += uPal[2] * 0.055 / (r + 0.12) * glow;
    col += uPal[3] * uFlash * 0.22 * exp(-r * 3.0);
    return col;
  }

  vec3 scene(vec2 uv) {
    vec3 col;
    if (uv.y > WATER) {
      col = sky(uv);
    } else {
      float depth = WATER - uv.y;
      float z = 0.12 / (depth + 0.012);
      vec2 w = vec2(uv.x * z * 6.0, z * 7.0 + uTime * 0.35 + uTravel * 0.25);
      float s = (fbm(w) - 0.47) + 0.35 * uBass * sin(z * 9.0 - uTravel * 3.0) * smoothstep(0.0, 0.1, depth) * 0.4;
      vec2 m = vec2(uv.x + s * (0.03 + 0.35 * depth), 2.0 * WATER - uv.y + s * (0.04 + 0.5 * depth));
      col = sky(vec2(m.x, max(m.y, WATER))) * mix(0.85, 0.35, smoothstep(0.0, 0.35, depth));
      col += uPal[3] * pow(max(0.0, s + 0.30), 5.0) * exp(-abs(uv.x) * 4.5) * 5.0 * (0.4 + uLevel);
      col *= vec3(0.80, 0.96, 1.05);
    }

    // The tuning dial sits on the horizon; the needle follows the brightness
    // of the sound (its spectral centroid).
    float span = 0.62, x = uv.x / span;
    if (abs(x) < 1.0) {
      float edge = smoothstep(1.0, 0.75, abs(x));
      float k = (x * 0.5 + 0.5) * 40.0, tick = abs(fract(k + 0.5) - 0.5) / 40.0 * 2.0 * span;
      float major = step(mod(floor(k + 0.5), 5.0), 0.5);
      float tall = 0.007 + 0.009 * major + 0.035 * band(x * 0.5 + 0.5);
      float px = 0.75 / uRes.y;
      float up = uv.y - WATER;
      col += uPal[3] * smoothstep(px * 2.0, px * 0.5, tick) * step(0.0, up) * step(up, tall) * edge * (0.45 + 0.6 * major);
      col += uPal[3] * smoothstep(px * 1.6, 0.0, abs(up)) * edge * 0.55;
      float needle = (uCentroid * 2.0 - 1.0) * span * 0.8;
      col += vec3(1.0, 0.32, 0.12) * (smoothstep(px * 2.6, px, abs(uv.x - needle)) * 1.6 + 0.0007 / (abs(uv.x - needle) + 0.004))
           * smoothstep(0.062, 0.05, abs(up - 0.02));
    }
    return col;
  }`;

  const POST_HEAD = `#version 300 es
  precision highp float;
  out vec4 outColor;
  uniform sampler2D uTex;
  uniform vec2 uRes;
  `;

  const BRIGHT = POST_HEAD + `
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes, px = 1.0 / vec2(textureSize(uTex, 0));
    vec3 c = vec3(0.0);
    // The clamp stops single hot pixels from flickering in the bloom
    for (int i = 0; i < 4; i++)
      c += min(texture(uTex, uv + px * (vec2(i & 1, i >> 1) * 2.0 - 1.0)).rgb, 6.0);
    c *= 0.25;
    float l = max(c.r, max(c.g, c.b));
    outColor = vec4(c * smoothstep(0.25, 1.1, l), 1.0);
  }`;

  const BLUR = POST_HEAD + `
  uniform vec2 uDir;
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes, d = uDir / uRes;
    vec3 c = texture(uTex, uv).rgb * 0.227;
    c += (texture(uTex, uv + d * 1.385).rgb + texture(uTex, uv - d * 1.385).rgb) * 0.316;
    c += (texture(uTex, uv + d * 3.231).rgb + texture(uTex, uv - d * 3.231).rgb) * 0.0705;
    outColor = vec4(c, 1.0);
  }`;

  const COMPOSITE = POST_HEAD + `
  uniform sampler2D uBloomTex, uWideTex;
  uniform float uTime, uKick, uBloom, uGrain, uAberration, uVignette, uSaturation;
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  vec3 curve(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec2 uv = gl_FragCoord.xy / uRes, c = uv - 0.5;
    vec2 shift = c * uAberration * (1.0 + 2.2 * uKick) * (0.4 + 3.0 * dot(c, c)) * 2.0;
    vec3 col = vec3(texture(uTex, uv + shift).r, texture(uTex, uv).g, texture(uTex, uv - shift).b);
    col += (texture(uBloomTex, uv).rgb * 0.55 + texture(uWideTex, uv).rgb * 0.65) * uBloom;
    col *= mix(1.0, smoothstep(0.95, 0.22, length(c * vec2(1.0, 0.92))), clamp(uVignette, 0.0, 1.2) * 0.85);
    col = curve(col * 0.9);
    col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSaturation);
    col = pow(max(col, 0.0), vec3(1.0 / 2.2));
    // Grain, coarser than a pixel on large screens, strongest in the mid tones
    float cell = max(1.0, floor(uRes.y / 720.0 + 0.5));
    vec2 g = floor(gl_FragCoord.xy / cell) + floor(uTime * 24.0) * vec2(17.0, 59.0);
    float n = hash(mod(g, 4096.0)) + hash(mod(g + 511.0, 4096.0)) - 1.0;
    float l = dot(col, vec3(0.333));
    col += n * uGrain * (0.35 + 1.6 * l * (1.0 - l));
    outColor = vec4(col, 1.0);
  }`;

  root.SHADERS = {
    vertex: VERTEX,
    scenes: {
      'house-of-balloons': COMMON + HOUSE_OF_BALLOONS + MAIN,
      'starboy': COMMON + STARBOY + MAIN,
      'after-hours': COMMON + AFTER_HOURS + MAIN,
      'dawn-fm': COMMON + DAWN_FM + MAIN
    },
    bright: BRIGHT, blur: BLUR, composite: COMPOSITE
  };
})(window);
