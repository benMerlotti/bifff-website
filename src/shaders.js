export const vertexShader = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Everything on the page is drawn by this one pass: the fisheye lens, the
// title, and the film treatment over the whole frame, so they share grain,
// dither and halation instead of looking pasted together.
export const fragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uPano;
  uniform sampler2D uText;
  uniform vec2  uRes;        // framebuffer size, device px
  uniform float uDpr;
  uniform vec2  uCenter;     // lens centre, device px (y up)
  uniform float uRadius;     // lens radius, device px
  uniform float uHalfFov;    // radians from centre to rim
  uniform vec3  uRight;
  uniform vec3  uUp;
  uniform vec3  uForward;
  uniform vec2  uSunPx;      // sun position on screen, device px
  uniform float uSunVis;     // 0..1
  uniform float uTime;
  uniform float uFrame;      // film frame counter (steps at ~12 fps)
  uniform vec2  uWeave;      // gate weave, device px
  uniform float uFade;       // intro fade

  const float PI = 3.14159265359;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  vec2 dirToUv(vec3 d) {
    float lon = atan(d.x, -d.z);
    float lat = asin(clamp(d.y, -1.0, 1.0));
    return vec2(0.5 + lon / (2.0 * PI), 0.5 + lat / PI);
  }

  // Equidistant fisheye: distance from the centre maps linearly to angle.
  vec3 fishDir(vec2 local, float scale) {
    // local: offset from lens centre in units of radius (x right, y up)
    float r = length(local) * scale;
    float theta = r * uHalfFov;
    float phi = atan(local.y, local.x);
    float s = sin(theta);
    return normalize(s * cos(phi) * uRight + s * sin(phi) * uUp + cos(theta) * uForward);
  }

  // Equirect lookups wrap at u = 0/1; wrapping the derivatives keeps mip
  // selection from drawing a seam there.
  vec2 wrapDelta(vec2 d) {
    d.x -= floor(d.x + 0.5);
    return d;
  }

  float bayer4(vec2 p) {
    p = mod(floor(p), 4.0);
    int i = int(p.x + p.y * 4.0);
    float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0,
                            3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
    return m[i] / 16.0 - 0.46875;
  }

  vec3 grade(vec3 c) {
    // Old slide film: saturated cobalt skies, warm golden greens, soft shoulder.
    c *= 1.1;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(l), c, 1.42);
    float sky = smoothstep(0.0, 0.25, c.b - max(c.r, c.g));
    c = mix(c, c * vec3(0.72, 0.86, 1.12), sky);
    float leaf = smoothstep(0.0, 0.12, c.g - max(c.r, c.b));
    c = mix(c, c * vec3(1.08, 0.9, 0.5), leaf * 0.8);
    c = clamp(c, 0.0, 1.4);
    c = c * c * (3.0 - 2.0 * c) * 0.55 + c * 0.45;
    c += vec3(-0.012, 0.0, 0.03) * (1.0 - l);
    c += vec3(0.05, 0.025, -0.03) * smoothstep(0.5, 1.0, l);
    return c;
  }

  void main() {
    vec2 px = gl_FragCoord.xy + uWeave;
    float unit = uDpr;
    vec3 ink = vec3(0.028, 0.024, 0.022);
    vec3 col = ink;

    // ---------------------------------------------------------------- lens
    vec2 local = (px - uCenter) / uRadius;
    float r = length(local);
    float edge = 1.5 / uRadius;
    float lensMask = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, r);

    // derivatives must be taken outside the branch
    vec3 d = fishDir(local, 1.0);
    vec2 uv = dirToUv(d);
    vec2 dx = wrapDelta(dFdx(uv));
    vec2 dy = wrapDelta(dFdy(uv));

    if (r < 1.0 + edge * 2.0) {
      // radial chromatic aberration, stronger toward the rim
      float ca = 0.006 * r * r;
      vec3 scene;
      scene.r = textureGrad(uPano, dirToUv(fishDir(local, 1.0 + ca)), dx, dy).r;
      scene.g = textureGrad(uPano, uv, dx, dy).g;
      scene.b = textureGrad(uPano, dirToUv(fishDir(local, 1.0 - ca)), dx, dy).b;

      // halation: blurred bright areas bleed a red-orange glow
      vec3 blur = textureLod(uPano, uv, 6.5).rgb;
      float bl = dot(blur, vec3(0.333));
      scene += vec3(1.0, 0.42, 0.18) * smoothstep(0.55, 1.0, bl) * 0.35;

      scene = grade(scene);

      // sun star and lens ghosts
      vec2 sq = (px - uSunPx) / uRadius;
      float sd = length(sq);
      float ang = atan(sq.y, sq.x);
      float rays = pow(abs(cos(ang * 2.0 + 0.35)), 90.0)
                 + pow(abs(cos(ang * 2.0 + 0.35 + PI * 0.25)), 140.0) * 0.55;
      float star = rays * exp(-sd * 5.5) * 1.4 + exp(-sd * 28.0) * 1.3 + exp(-sd * 7.0) * 0.25;
      vec2 axis = uCenter - uSunPx;
      float ghosts = 0.0;
      for (int i = 0; i < 3; i++) {
        float t = 0.55 + float(i) * 0.22;
        vec2 gp = uSunPx + axis * t;
        float gr = (0.012 + 0.008 * float(i)) * uRadius;
        ghosts += (1.0 - smoothstep(gr * 0.6, gr, length(px - gp))) * (0.25 - 0.06 * float(i));
      }
      scene += (vec3(1.0, 0.97, 0.9) * star + vec3(0.85, 0.9, 1.0) * ghosts) * uSunVis;

      // optical vignette and a burnt rim like an old print
      float vig = pow(cos(min(r, 1.0) * 1.05), 1.5);
      scene *= mix(0.3, 1.0, vig);
      scene *= 1.0 - 0.25 * smoothstep(0.95, 1.0, r);

      col = mix(ink, scene, lensMask);
    }

    // soft glow spilling out of the lens onto the black
    float spill = exp(-max(r - 1.0, 0.0) * 9.0) * (1.0 - lensMask);
    col += vec3(0.11, 0.12, 0.16) * spill * 0.35;

    // --------------------------------------------------------------- title
    vec2 tuv = px / uRes;
    float a = texture(uText, tuv).a;
    float aWarm = texture(uText, tuv + vec2(1.4, -1.0) * unit / uRes).a;
    float aBleed = textureLod(uText, tuv, 3.0).a;
    vec3 blueInk = vec3(0.44, 0.6, 0.86);
    vec3 titleCol = mix(blueInk * 0.62, blueInk * 1.08, smoothstep(0.0, 1.0, a));
    col = mix(col, titleCol, a);
    col += vec3(0.32, 0.12, 0.05) * max(aWarm - a, 0.0) * 0.6;   // misregistration
    col += blueInk * aBleed * 0.12;                               // ink halation

    // ---------------------------------------------------------------- film
    float frame = uFrame;
    col *= 1.0 + (hash11(frame * 1.37) - 0.5) * 0.045;            // flicker

    // dust: a few specks per frame
    vec2 cell = floor(px / (34.0 * unit));
    float h = hash12(cell + frame * 17.13);
    if (h > 0.9965) {
      vec2 sp = (cell + vec2(hash12(cell + frame), hash12(cell - frame))) * 34.0 * unit;
      float sz = (0.6 + 2.2 * hash12(cell * 3.1 + frame)) * unit;
      float speck = 1.0 - smoothstep(sz * 0.5, sz, length(px - sp));
      col = mix(col, (h > 0.9985) ? vec3(0.82, 0.78, 0.7) : vec3(0.0), speck * 0.75);
    }

    // a hairline scratch that drifts for a few frames now and then
    float scratchSeed = floor(frame / 9.0);
    if (hash11(scratchSeed * 3.7) > 0.55) {
      float sx = hash11(scratchSeed * 9.1) * uRes.x + sin(px.y * 0.01 + frame) * 2.0 * unit;
      float s = 1.0 - smoothstep(0.0, 0.9 * unit, abs(px.x - sx));
      col = mix(col, vec3(0.75, 0.72, 0.65), s * 0.22 * hash11(frame + 0.3));
    }

    // grain, heavier in the mids
    vec2 gp = floor(px / max(1.0, unit * 0.9));
    float g = hash12(gp + fract(uTime * 7.31) * 913.0) + hash12(gp * 1.7 - uTime * 3.1) - 1.0;
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col += g * (0.035 + 0.07 * lum * (1.0 - lum));

    col *= uFade;

    // ordered dither down to a limited palette
    float levels = 28.0;
    vec2 dp = floor(gl_FragCoord.xy / max(1.0, floor(unit + 0.5)));
    col = floor(col * levels + 0.5 + bayer4(dp)) / levels;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;
