/**
 * 파노라마 실사 껍데기 (photo shell): 실제 그 자리에서 찍은 360° 사진(등장방형 2:1)을 촬영 지점 C 에서 지도 표면(건물 벽·바닥·길)에 그대로 비춤
 *  · 기하는 그대로 (지도 건물·길 = 껍데기), 색만 사진으로 → 텍스처 하나 + 화면 한 번 더 그리기 (폰 예산 아낌)
 *  · 그리는 법: 장면을 깊이와 함께 화면 크기 버퍼에 그림 → 화면 패스에서 픽셀마다 월드 위치 P 를 되살려
 *      방향 (P − C) 으로 사진을 읽음 (나침반 방위 → 가로, 올려본 각 → 세로)
 *  · 가림: C 에서 본 6면 깊이(256²)를 파노라마가 바뀔 때 한 번 그려, C 에서 안 보이는 면(건물 뒤 등)은 사진을 쓰지 않음
 *  · 섞는 비율: C 에서 멀수록(35→110m), 카메라가 C 에서 멀어질수록(시차가 커짐, 12→60m) 사진을 줄임. 하늘(깊이 없음)은 사진 하늘
 *  · 사진: public/panos/index.json (Mapillary CC BY-SA 4.0 · 사용자 사진) — 네이버·카카오·구글 로드뷰 사진은 쓰지 않음 (약관)
 */
import * as THREE from 'three';

export interface PanoRec { id: string; lat: number; lon: number; heading: number; height: number; date?: string; src: string; credit?: string }
export interface Pano extends PanoRec { x: number; z: number }

const NEAR_ON = 60;      // 카메라가 이 안에 오면 켬 (m)

export class PanoShell {
  list: Pano[] = [];
  active: Pano | null = null;
  enabled = true;
  private renderer: THREE.WebGLRenderer;
  private rt: THREE.WebGLRenderTarget | null = null;
  private cube: THREE.WebGLCubeRenderTarget;
  private cubeCam: THREE.CubeCamera;
  private distMat: THREE.ShaderMaterial;
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private qScene = new THREE.Scene();
  private qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private tex: THREE.Texture | null = null;
  private loadingId: string | null = null;
  private center = new THREE.Vector3();
  private needCube = false;
  private test: { pano: Pano; tex: THREE.Texture } | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.cubeCam = new THREE.CubeCamera(0.3, 1500, this.cube);
    // C 까지 거리 (인스턴싱 포함)
    this.distMat = new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Vector3() } },
      vertexShader: /* glsl */ `
        #include <common>
        varying vec3 vW;
        void main() {
          #include <begin_vertex>
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp;
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uC; varying vec3 vW;
        void main() { gl_FragColor = vec4(length(vW - uC), 0.0, 0.0, 1.0); }`,
      side: THREE.DoubleSide,
    });
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tDepth: { value: null }, tPano: { value: null }, tCube: { value: this.cube.texture },
        uInvVP: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() }, uC: { value: new THREE.Vector3() },
        uHead: { value: 0 }, uCamFade: { value: 1 }, uExposure: { value: 1 }, uOn: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        #include <common>
        #include <tonemapping_pars_fragment>
        uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tPano; uniform samplerCube tCube;
        uniform mat4 uInvVP; uniform vec3 uCamPos; uniform vec3 uC; uniform float uHead; uniform float uCamFade; uniform float uExposure; uniform float uOn;
        varying vec2 vUv;
        vec3 panoAt(vec3 d) {
          d = normalize(d);
          float bearing = atan(d.x, -d.z);                 // 0 북, +동 (three: x 동, z 남)
          float u = fract(0.5 + (bearing - uHead) / (2.0 * PI));
          float v = 0.5 + asin(clamp(d.y, -1.0, 1.0)) / PI;
          return texture2D(tPano, vec2(u, v)).rgb;         // 사진 그대로 (sRGB)
        }
        void main() {
          vec3 s = texture2D(tScene, vUv).rgb * uExposure;
          s = NeutralToneMapping(s);
          s = sRGBTransferOETF(vec4(s, 1.0)).rgb;
          float z = texture2D(tDepth, vUv).r;
          vec3 col = s;
          if (uOn > 0.5) {
            if (z >= 0.99999) {
              // 하늘·먼 곳: 카메라에서 본 방향 그대로
              vec4 far = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); far /= far.w;
              col = mix(s, panoAt(far.xyz - uCamPos), uCamFade);
            } else {
              vec4 p = uInvVP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); p /= p.w;
              vec3 d = p.xyz - uC; float dl = length(d);
              float seen = textureCube(tCube, d).r;           // C 에서 그 방향 첫 면까지 거리 (0 = 아무것도 없음 → 아주 멀리)
              if (seen < 0.01) seen = 1e4;
              float vis = 1.0 - smoothstep(0.6, 2.5, dl - seen - 0.02 * dl);   // 그 면이 C 에서 보이는 면인가
              float w = vis * (1.0 - smoothstep(35.0, 110.0, dl)) * uCamFade;
              col = mix(s, panoAt(d), w);
            }
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.quad.frustumCulled = false;
    this.qScene.add(this.quad);
  }

  /** 목록 읽기 (lat/lon → 지도 좌표) */
  async load(toLocal: (lat: number, lon: number) => { x: number; z: number }) {
    const list: PanoRec[] = await fetch('/panos/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    this.list = list.map((p) => ({ ...p, ...toLocal(p.lat, p.lon) }));
    return this.list.length;
  }
  /** 시험용: 그림을 바로 파노라마로 (파일 없이) */
  setTest(pano: Pano | null, img?: HTMLCanvasElement | HTMLImageElement) {
    this.test?.tex.dispose();
    this.test = null;
    if (pano && img) { const t = new THREE.Texture(img); t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; this.prepTex(t); this.test = { pano, tex: t }; }
    this.active = null; this.loadingId = null;
  }
  private prepTex(t: THREE.Texture) {
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
  }

  /** 매 프레임: 가까운 파노라마 고르고, 장면을 그림 (켜져 있지 않으면 보통 그리기) */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, groundAt: (x: number, z: number) => number) {
    const r = this.renderer;
    const cands = this.test ? [this.test.pano] : this.list;
    let best: Pano | null = null, bd = NEAR_ON;
    for (const p of cands) { const d = Math.hypot(p.x - camera.position.x, p.z - camera.position.z); if (d < bd) { bd = d; best = p; } }
    if (!this.enabled || !best) { r.setRenderTarget(null); r.render(scene, camera); return null; }
    // 사진 바뀜 → 읽기 + 6면 깊이 다시
    if (this.active !== best) {
      if (this.test && best === this.test.pano) { this.tex = this.test.tex; this.active = best; this.needCube = true; }
      else if (this.loadingId !== best.id) {
        this.loadingId = best.id;
        const want = best;
        new THREE.TextureLoader().load(`/panos/${encodeURIComponent(best.src)}`, (t) => {
          if (this.loadingId !== want.id) { t.dispose(); return; }
          t.colorSpace = THREE.NoColorSpace; this.prepTex(t);
          if (this.tex && this.tex !== this.test?.tex) this.tex.dispose();
          this.tex = t; this.active = want; this.needCube = true;
        });
      }
    }
    if (!this.active || !this.tex) { r.setRenderTarget(null); r.render(scene, camera); return null; }
    const a = this.active;
    this.center.set(a.x, groundAt(a.x, a.z) + a.height, a.z);
    if (this.needCube) {
      this.needCube = false;
      const prevOv = scene.overrideMaterial, prevBg = scene.background, prevFog = scene.fog;
      scene.overrideMaterial = this.distMat; scene.background = null; scene.fog = null;
      this.distMat.uniforms.uC.value.copy(this.center);
      // 잎 카드(알파 시험)·반투명은 숨김 — 사진엔 나무가 이미 있고, 카드가 뒤 벽을 가리면 안 됨
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m || !o.visible) return;
        if ((Array.isArray(m) ? m : [m]).some((x) => x.alphaTest > 0 || x.transparent)) { o.visible = false; hidden.push(o); }
      });
      const prevCC = new THREE.Color(); r.getClearColor(prevCC); const prevCA = r.getClearAlpha();
      r.setClearColor(0x000000, 1);
      this.cube.clear(r, true, true, true);
      this.cubeCam.position.copy(this.center);
      this.cubeCam.update(r, scene);
      r.setClearColor(prevCC, prevCA);
      for (const o of hidden) o.visible = true;
      scene.overrideMaterial = prevOv; scene.background = prevBg; scene.fog = prevFog;
    }
    // 장면 → 버퍼 (깊이 포함)
    const W = r.domElement.width, H = r.domElement.height;
    if (!this.rt || this.rt.width !== W || this.rt.height !== H) {
      this.rt?.dispose();
      this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
      this.rt.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    }
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    r.setRenderTarget(null);
    const u = this.quad.material.uniforms;
    u.tScene.value = this.rt.texture; u.tDepth.value = this.rt.depthTexture; u.tPano.value = this.tex;
    u.uInvVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    u.uCamPos.value.copy(camera.position); u.uC.value.copy(this.center);
    u.uHead.value = (a.heading * Math.PI) / 180;
    const camD = camera.position.distanceTo(this.center);
    u.uCamFade.value = 1 - THREE.MathUtils.smoothstep(camD, 12, 60);
    u.uExposure.value = r.toneMappingExposure;
    u.uOn.value = 1;
    const tm = r.toneMapping; r.toneMapping = THREE.NoToneMapping;
    r.render(this.qScene, this.qCam);
    r.toneMapping = tm;
    return a;
  }
  dispose() { this.rt?.dispose(); this.cube.dispose(); this.distMat.dispose(); this.quad.material.dispose(); if (this.tex && this.tex !== this.test?.tex) this.tex.dispose(); this.test?.tex.dispose(); }
}

/**
 * 시험용 파노라마 만들기: 지도 자체를 C 에서 360° 로 찍어 등장방형 그림으로 (사진 대신 — 비춤 방향·방위·가림 검사용)
 */
export function renderEquirect(renderer: THREE.WebGLRenderer, scene: THREE.Scene, C: THREE.Vector3, headingDeg = 0, W = 2048) {
  const crt = new THREE.WebGLCubeRenderTarget(1024, { generateMipmaps: false });
  const cc = new THREE.CubeCamera(0.3, 2000, crt);
  cc.position.copy(C);
  cc.update(renderer, scene);
  const H = W / 2;
  const out = new THREE.WebGLRenderTarget(W, H);
  const m = new THREE.ShaderMaterial({
    uniforms: { tCube: { value: crt.texture }, uHead: { value: (headingDeg * Math.PI) / 180 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      #include <common>
      #include <tonemapping_pars_fragment>
      uniform samplerCube tCube; uniform float uHead; varying vec2 vUv;
      void main() {
        float bearing = (vUv.x - 0.5) * 2.0 * PI + uHead;
        float el = (vUv.y - 0.5) * PI;
        vec3 d = vec3(sin(bearing) * cos(el), sin(el), -cos(bearing) * cos(el));
        vec3 c = textureCube(tCube, d).rgb;
        c = NeutralToneMapping(c);
        gl_FragColor = sRGBTransferOETF(vec4(c, 1.0));
      }`,
    toneMapped: false,
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false;
  const sc = new THREE.Scene(); sc.add(q);
  const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(out); renderer.render(sc, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)); renderer.setRenderTarget(null);
  renderer.toneMapping = tm;
  const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(out, 0, 0, W, H, px);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!; const id = g.createImageData(W, H);
  for (let y = 0; y < H; y++) id.data.set(px.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);   // 아래위 뒤집어 이미지 순서로
  g.putImageData(id, 0, 0);
  crt.dispose(); out.dispose(); m.dispose();
  return c;
}
