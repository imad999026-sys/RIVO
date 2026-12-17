import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

let cachedGroundedShadowTex: THREE.CanvasTexture | null = null;

/**
 * Probes whether the WebGL context is backed by a software rasterizer (SwiftShader, llvmpipe, etc.).
 */
export function detectSoftwareWebGLContext(renderer?: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer ? renderer.getContext() : document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '').toLowerCase();
    if (!renderer) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    return (
      gpu.includes('swiftshader') ||
      gpu.includes('llvmpipe') ||
      gpu.includes('softpipe') ||
      gpu.includes('software') ||
      gpu.includes('basic render') ||
      gpu.includes('subzero')
    );
  } catch {
    return false;
  }
}

/**
 * Generates a studio PMREM RoomEnvironment texture and cleans up the generator & temp scene.
 */
export function createStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  blur = 0.04
): { texture: THREE.Texture; dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const envRT = pmrem.fromScene(envScene, blur);
  envScene.dispose();
  pmrem.dispose();
  return {
    texture: envRT.texture,
    dispose: () => {
      envRT.dispose();
    },
  };
}

/**
 * Shared soft radial contact-shadow disc texture for grounded characters & props.
 */
export function getGroundedShadowTexture(): THREE.CanvasTexture {
  if (cachedGroundedShadowTex) return cachedGroundedShadowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(4, 7, 14, 0.72)');
    grad.addColorStop(0.55, 'rgba(4, 7, 14, 0.36)');
    grad.addColorStop(1, 'rgba(4, 7, 14, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  cachedGroundedShadowTex = tex;
  return tex;
}

/**
 * FenceSync frame pacer for software WebGL contexts so CPU queues never back up or crash.
 */
export function scheduleSoftwareAfterDraw(
  renderer: THREE.WebGLRenderer,
  isStopped: () => boolean,
  setTimer: (id: number) => void,
  onReady: () => void,
  delayMs = 80
): void {
  if (isStopped()) return;
  try {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isStopped()) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          setTimer(window.setTimeout(poll, 5));
        } else {
          if (sync) gl.deleteSync(sync);
          setTimer(window.setTimeout(onReady, delayMs));
        }
      };
      setTimer(window.setTimeout(poll, 5));
      return;
    }
  } catch {
    // Fallback to plain timeout
  }
  setTimer(window.setTimeout(onReady, delayMs));
}
