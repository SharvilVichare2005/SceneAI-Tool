"use client";
import { useEffect, useRef } from "react";

// A vertex per image sample. The original photograph stays underneath as fallback.
export default function PhotonField({ src }: { src: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return;
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false });
    if (!gl) return;
    const program = gl.createProgram(),
      texture = gl.createTexture();
    if (!program || !texture) return;
    function compile(type: number, source: string) {
      const shader = gl!.createShader(type);
      if (!shader) return;
      gl!.shaderSource(shader, source);
      gl!.compileShader(shader);
      gl!.attachShader(program!, shader);
      gl!.deleteShader(shader);
    }
    compile(
      gl.VERTEX_SHADER,
      `#version 300 es
    uniform sampler2D photo;
    uniform float t;
    uniform vec2 grid;
    out vec3 tint;
    void main(){
      float id=float(gl_VertexID);
      vec2 uv=(vec2(mod(id,grid.x),floor(id/grid.x))+.5)/grid;
      vec2 p=uv*2.-1.;
      float seed=fract(sin(id*.187)*891.72);
      float a=seed*6.283+3.*t+length(p)*1.2;
      float open=1.-smoothstep(0.,.8,t-seed*.19);
      vec2 orbit=vec2(cos(a),sin(a))*(.16+seed*.97);
      vec2 pos=mix(p,orbit,open);
      gl_Position=vec4(pos.x,-pos.y,0.,1.);
      gl_PointSize=3.+open*seed*3.;
      tint=mix(texture(photo,uv).rgb,vec3(.18,1.,.79),open*.76);
    }`,
    );
    compile(
      gl.FRAGMENT_SHADER,
      `#version 300 es
    precision mediump float;
    in vec3 tint;
    out vec4 color;
    void main(){
      if(distance(gl_PointCoord,vec2(.5))>.5)discard;
      color=vec4(tint,1.);
    }`,
    );
    gl.linkProgram(program);
    let frame = 0;
    const img = new Image();
    img.onload = () => {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
      const scale = Math.min(1, 960 / Math.max(img.width, img.height));
      const w = (canvas.width = Math.max(1, Math.round(img.width * scale))),
        h = (canvas.height = Math.max(1, Math.round(img.height * scale)));
      gl.viewport(0, 0, w, h);
      gl.useProgram(program);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      const nx = Math.ceil(w / 4),
        ny = Math.ceil(h / 4);
      gl.uniform2f(gl.getUniformLocation(program, "grid"), nx, ny);
      const time = gl.getUniformLocation(program, "t"),
        start = performance.now();
      gl.clearColor(0.012, 0.052, 0.08, 1);
      function draw(now: number) {
        const t = Math.max(0, (now - start) / 1450);
        if (motion.matches || t >= 1.22) {
          canvas.style.opacity = "0";
          return;
        }
        canvas.style.opacity = String(Math.min(1, (1.22 - t) * 4));
        gl!.uniform1f(time, t);
        gl!.clear(gl!.COLOR_BUFFER_BIT);
        gl!.drawArrays(gl!.POINTS, 0, nx * ny);
        frame = requestAnimationFrame(draw);
      }
      frame = requestAnimationFrame(draw);
    };
    img.src = src;
    return () => {
      img.onload = null;
      cancelAnimationFrame(frame);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    };
  }, [src]);
  return <canvas ref={ref} aria-hidden className="photons" />;
}
