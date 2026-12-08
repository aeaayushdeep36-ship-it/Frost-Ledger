import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ErrorBoundary } from '../components/ErrorBoundary';

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ||
        canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl'),
    );
  } catch {
    return false;
  }
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BG_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uMouse;
  uniform float uTime;
  uniform float uScroll;
  varying vec2 vUv;

  void main() {
    // True 3D depth parallax + gentle Z-axis forward glide as user scrolls down
    vec2 uv = (vUv - 0.5) * (0.93 - uScroll * 0.08) + 0.5;
    uv += vec2(-uMouse.x * 0.018, -uMouse.y * 0.012);
    uv = clamp(uv, 0.002, 0.998);

    vec4 col = texture2D(uMap, uv);

    // Subtle upper-left readability vignette for FrostLedger wordmark
    float topLeftVig = smoothstep(0.56, 0.0, length((vUv - vec2(0.08, 0.92)) * vec2(1.1, 1.5)));
    col.rgb *= (1.0 - topLeftVig * 0.28);

    // Interactive warm morning sun glow subtly following cursor in upper clearing
    float sunGlow = exp(-length((vUv - vec2(0.46 + uMouse.x * 0.07, 0.87 + uMouse.y * 0.03)) * vec2(1.3, 1.9)) * 2.4);
    col.rgb += vec3(0.18, 0.15, 0.07) * sunGlow * (0.88 + 0.12 * sin(uTime * 0.45));

    // Seamless sunlit emerald-mist transition at the bottom into the Understory (#10261C)
    float bottomFade = smoothstep(0.0, 0.18, vUv.y);
    col.rgb = mix(vec3(0.063, 0.149, 0.110), col.rgb, bottomFade);

    gl_FragColor = vec4(col.rgb, 1.0);
  }
`;

const SUNBEAM_FRAG = /* glsl */ `
  uniform vec2 uMouse;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    // Volumetric morning sunbeams pivot organically toward cursor X
    vec2 origin = vec2(0.45 + uMouse.x * 0.09, 1.14);
    vec2 delta = vUv - origin;
    float angle = atan(delta.y, delta.x);
    float dist = length(delta);

    float ray1 = noise(vec2(angle * 7.2 + uTime * 0.055, dist * 1.35));
    float ray2 = noise(vec2(angle * 14.5 - uTime * 0.035, dist * 2.1));
    float shafts = pow(clamp(ray1 * 0.65 + ray2 * 0.35, 0.0, 1.0), 2.4);

    float cone = smoothstep(0.92, 0.16, abs(vUv.x - (0.48 + (1.0 - vUv.y) * 0.12 + uMouse.x * 0.06)));
    float verticalFade = smoothstep(0.06, 0.85, vUv.y) * smoothstep(1.05, 0.68, vUv.y);

    float intensity = shafts * cone * verticalFade * 0.34;
    vec3 warmSun = vec3(1.0, 0.93, 0.72);
    gl_FragColor = vec4(warmSun * intensity, intensity);
  }
`;

// Rigid natural photographic Sitka spruce & cedar tree framing — zero rubbery distortion
const RIGID_TREE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uMouse;
  uniform float uSide;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.04) discard;

    // Warm sunlit backlit rim along inner foliage tips when cursor nears that side
    float innerEdge = uSide < 0.0 ? smoothstep(0.45, 0.95, vUv.x) : smoothstep(0.55, 0.05, vUv.x);
    float sideCursor = clamp(1.0 - abs(uMouse.x - uSide * 0.65), 0.0, 1.0);
    vec3 col = tex.rgb + vec3(0.09, 0.08, 0.03) * innerEdge * sideCursor;

    // Gentle bottom emerald mist blend
    float floorBlend = smoothstep(0.0, 0.10, vUv.y);
    col = mix(vec3(0.063, 0.149, 0.110), col, 0.45 + 0.55 * floorBlend);

    gl_FragColor = vec4(col, tex.a);
  }
`;

// Komorebi dappled canopy leaf shadows drifting across the lower forest floor
const SHADOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouse;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float bottomBand = smoothstep(0.34, 0.0, vUv.y);
    if (bottomBand <= 0.001) discard;

    vec2 p = vUv * vec2(7.0, 4.0);
    p += vec2(uTime * 0.045 + uMouse.x * 0.22, sin(uTime * 0.3) * 0.06 + uMouse.y * 0.10);

    float canopy = fbm(p + fbm(p * 0.65 - uTime * 0.025));
    float shadowMask = smoothstep(0.45, 0.68, canopy);
    float fringe = smoothstep(0.38, 0.48, canopy) * (1.0 - smoothstep(0.48, 0.60, canopy));

    vec3 shadowCol = vec3(0.03, 0.09, 0.06);
    vec3 warmFringe = vec3(0.92, 0.78, 0.46);
    vec3 finalCol = mix(shadowCol, warmFringe, fringe * 0.48);

    float alpha = (shadowMask * 0.36 + fringe * 0.16) * bottomBand;
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

// Interactive sunlit pollen / mist motes that swirl gently around cursor movement
const MOTE_VERT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouseWorld;
  attribute float aPhase;
  attribute float aSize;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    pos.x += sin(uTime * 0.28 + aPhase) * 0.32;
    pos.y += mod(uTime * 0.07 + aPhase * 0.3, 1.0) * 0.7 - 0.35;

    // Cursor gently parts floating sunlit mist motes
    vec2 diff = pos.xy - uMouseWorld;
    float d = length(diff);
    float push = exp(-(d * d) / 2.2) * 0.38;
    if (d > 0.001) {
      pos.xy += normalize(diff) * push;
    }

    vAlpha = 0.28 + 0.38 * sin(uTime * 0.95 + aPhase * 3.0);
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const MOTE_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.06, d);
    gl_FragColor = vec4(0.97, 0.92, 0.74, soft * vAlpha);
  }
`;

interface InteractiveRainforestSceneProps {
  scrollProgressRef: React.MutableRefObject<number>;
}

function InteractiveRainforestScene({ scrollProgressRef }: InteractiveRainforestSceneProps) {
  const { viewport, size } = useThree();

  const mouseTarget = useRef(new THREE.Vector2(0, 0));
  const mouseSmooth = useRef(new THREE.Vector2(0, 0));
  const mouseWorld = useRef(new THREE.Vector2(0, 0));

  const [textures, setTextures] = useState<{
    bg: THREE.Texture;
    left: THREE.Texture;
    right: THREE.Texture;
  } | null>(null);

  useEffect(() => {
    const loader = new THREE.TextureLoader();
    let cancelled = false;
    const loaded: THREE.Texture[] = [];

    Promise.all([
      loader.loadAsync('/assets/rainforest/canopy-bg.webp'),
      loader.loadAsync('/assets/rainforest/tree-left.webp'),
      loader.loadAsync('/assets/rainforest/tree-right.webp'),
    ])
      .then(([bg, left, right]) => {
        if (cancelled) {
          bg.dispose();
          left.dispose();
          right.dispose();
          return;
        }
        [bg, left, right].forEach((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.minFilter = THREE.LinearMipmapLinearFilter;
          t.magFilter = THREE.LinearFilter;
          t.needsUpdate = true;
          loaded.push(t);
        });
        setTextures({ bg, left, right });
      })
      .catch(() => {
        // PhotoParallaxFallback remains visible beneath canvas
      });

    return () => {
      cancelled = true;
      loaded.forEach((t) => t.dispose());
    };
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = -((e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1);
      mouseTarget.current.set(nx, ny);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  const quadGeo = useMemo(() => new THREE.PlaneGeometry(1, 1, 1, 1), []);

  const moteGeo = useMemo(() => {
    const count = 52;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const h1 = ((i * 0.6180339887) % 1) * 2 - 1;
      const h2 = ((i * 0.3819660113 + 0.17) % 1) * 2 - 1;
      positions[i * 3] = h1 * 5.6;
      positions[i * 3 + 1] = h2 * 3.5;
      positions[i * 3 + 2] = 0.28;
      phases[i] = i * 1.37;
      sizes[i] = 3.2 + (i % 4) * 1.4;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    return g;
  }, []);

  const bgMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: BG_FRAG,
        uniforms: {
          uMap: { value: null },
          uMouse: { value: new THREE.Vector2(0, 0) },
          uTime: { value: 0 },
          uScroll: { value: 0 },
        },
        depthWrite: false,
      }),
    [],
  );

  const sunbeamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: SUNBEAM_FRAG,
        uniforms: {
          uMouse: { value: new THREE.Vector2(0, 0) },
          uTime: { value: 0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );

  const leftTreeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: RIGID_TREE_FRAG,
        uniforms: {
          uMap: { value: null },
          uMouse: { value: new THREE.Vector2(0, 0) },
          uSide: { value: -1.0 },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const rightTreeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: RIGID_TREE_FRAG,
        uniforms: {
          uMap: { value: null },
          uMouse: { value: new THREE.Vector2(0, 0) },
          uSide: { value: 1.0 },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const shadowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: SHADOW_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uMouse: { value: new THREE.Vector2(0, 0) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const moteMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uMouseWorld: { value: new THREE.Vector2(0, 0) },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );

  useEffect(() => {
    if (!textures) return;
    bgMat.uniforms.uMap.value = textures.bg;
    leftTreeMat.uniforms.uMap.value = textures.left;
    rightTreeMat.uniforms.uMap.value = textures.right;
  }, [textures, bgMat, leftTreeMat, rightTreeMat]);

  useEffect(() => {
    return () => {
      quadGeo.dispose();
      moteGeo.dispose();
      bgMat.dispose();
      sunbeamMat.dispose();
      leftTreeMat.dispose();
      rightTreeMat.dispose();
      shadowMat.dispose();
      moteMat.dispose();
    };
  }, [quadGeo, moteGeo, bgMat, sunbeamMat, leftTreeMat, rightTreeMat, shadowMat, moteMat]);

  const leftTreeRef = useRef<THREE.Mesh>(null);
  const rightTreeRef = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;

    mouseSmooth.current.x = THREE.MathUtils.damp(mouseSmooth.current.x, mouseTarget.current.x, 4.6, dt);
    mouseSmooth.current.y = THREE.MathUtils.damp(mouseSmooth.current.y, mouseTarget.current.y, 4.6, dt);
    mouseWorld.current.set(
      mouseSmooth.current.x * (viewport.width * 0.5),
      mouseSmooth.current.y * (viewport.height * 0.5),
    );

    const scroll = scrollProgressRef.current;

    bgMat.uniforms.uTime.value = t;
    bgMat.uniforms.uMouse.value.copy(mouseSmooth.current);
    bgMat.uniforms.uScroll.value = scroll;

    sunbeamMat.uniforms.uTime.value = t;
    sunbeamMat.uniforms.uMouse.value.copy(mouseSmooth.current);

    leftTreeMat.uniforms.uMouse.value.copy(mouseSmooth.current);
    rightTreeMat.uniforms.uMouse.value.copy(mouseSmooth.current);

    shadowMat.uniforms.uTime.value = t;
    shadowMat.uniforms.uMouse.value.copy(mouseSmooth.current);

    moteMat.uniforms.uTime.value = t;
    moteMat.uniforms.uMouseWorld.value.copy(mouseWorld.current);

    // True 3D multi-plane depth parallax + gentle scroll canopy parting + subtle rigid breeze
    const isNarrow = size.width < 768;
    const treeW = viewport.width * (isNarrow ? 0.48 : 0.41);
    const baseOffset = viewport.width * 0.5 - treeW * 0.46;
    const scrollPart = scroll * 0.95;

    if (leftTreeRef.current) {
      leftTreeRef.current.position.x = -baseOffset - scrollPart - mouseSmooth.current.x * 0.24;
      leftTreeRef.current.position.y = -0.06 - mouseSmooth.current.y * 0.12;
      leftTreeRef.current.rotation.z =
        Math.sin(t * 0.55) * 0.005 - mouseSmooth.current.x * 0.006;
    }
    if (rightTreeRef.current) {
      rightTreeRef.current.position.x = baseOffset + scrollPart - mouseSmooth.current.x * 0.24;
      rightTreeRef.current.position.y = -0.06 - mouseSmooth.current.y * 0.12;
      rightTreeRef.current.rotation.z =
        Math.cos(t * 0.5 + 1.1) * 0.005 - mouseSmooth.current.x * 0.006;
    }
  });

  const vpAspect = viewport.width / Math.max(viewport.height, 0.001);
  const bgAspect = 16 / 9;
  const bgScale: [number, number, number] =
    vpAspect > bgAspect
      ? [viewport.width * 1.14, (viewport.width / bgAspect) * 1.14, 1]
      : [viewport.height * bgAspect * 1.14, viewport.height * 1.14, 1];

  const isNarrow = size.width < 768;
  const treeW = viewport.width * (isNarrow ? 0.48 : 0.41);
  const treeH = Math.max(viewport.height * 1.14, treeW * 1.5);

  if (!textures) return null;

  return (
    <>
      <mesh geometry={quadGeo} material={bgMat} scale={bgScale} position={[0, 0, -2.4]} />
      <mesh
        geometry={quadGeo}
        material={sunbeamMat}
        scale={[viewport.width * 1.05, viewport.height * 1.05, 1]}
        position={[0, 0, -1.0]}
      />
      <mesh
        ref={leftTreeRef}
        geometry={quadGeo}
        material={leftTreeMat}
        scale={[treeW, treeH, 1]}
        position={[-(viewport.width * 0.5 - treeW * 0.46), -0.06, 0.08]}
      />
      <mesh
        ref={rightTreeRef}
        geometry={quadGeo}
        material={rightTreeMat}
        scale={[treeW, treeH, 1]}
        position={[viewport.width * 0.5 - treeW * 0.46, -0.06, 0.12]}
      />
      <points geometry={moteGeo} material={moteMat} />
      <mesh
        geometry={quadGeo}
        material={shadowMat}
        scale={[viewport.width * 1.05, viewport.height * 1.05, 1]}
        position={[0, 0, 0.55]}
      />
    </>
  );
}

function PhotoParallaxFallback() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-canopy" aria-hidden="true">
      <img
        src="/assets/rainforest/canopy-bg.webp"
        alt=""
        className="h-full w-full object-cover object-center"
      />
      <img
        src="/assets/rainforest/tree-left.webp"
        alt=""
        className="absolute -left-6 -top-8 h-[112%] w-auto max-w-[43%] object-contain object-left"
      />
      <img
        src="/assets/rainforest/tree-right.webp"
        alt=""
        className="absolute -right-6 -top-8 h-[112%] w-auto max-w-[43%] object-contain object-right"
      />
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            'linear-gradient(to top, #10261C 0%, rgba(16, 38, 28, 0.42) 55%, transparent 100%)',
        }}
      />
    </div>
  );
}

export function RainforestHeroCanvas({
  scrollProgressRef,
}: {
  scrollProgressRef: React.MutableRefObject<number>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglSupported] = useState<boolean>(() => detectWebGLSupport());
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());
  const [contextLost, setContextLost] = useState(false);
  const [inView, setInView] = useState(true);
  const [tabHidden, setTabHidden] = useState(false);

  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const lostHandlerRef = useRef<((e: Event) => void) | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !containerRef.current) return;
    const obs = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.02,
    });
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (canvasElRef.current && lostHandlerRef.current) {
        canvasElRef.current.removeEventListener('webglcontextlost', lostHandlerRef.current);
      }
    };
  }, []);

  const useWebGL = webglSupported && !contextLost && !reducedMotion;

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden bg-canopy">
      <PhotoParallaxFallback />

      {useWebGL && (
        <ErrorBoundary fallback={null}>
          <div className="absolute inset-0">
            <Canvas
              dpr={[1, 1.5]}
              frameloop={!inView || tabHidden ? 'never' : 'always'}
              orthographic
              camera={{ position: [0, 0, 5], zoom: 100, near: 0.1, far: 20 }}
              gl={{
                antialias: true,
                alpha: true,
                powerPreference: 'high-performance',
              }}
              onCreated={({ gl }) => {
                const dom = gl.domElement;
                const onLost = (e: Event) => {
                  e.preventDefault();
                  setContextLost(true);
                };
                canvasElRef.current = dom;
                lostHandlerRef.current = onLost;
                dom.addEventListener('webglcontextlost', onLost, false);
              }}
            >
              <InteractiveRainforestScene scrollProgressRef={scrollProgressRef} />
            </Canvas>
          </div>
        </ErrorBoundary>
      )}
    </div>
  );
}
