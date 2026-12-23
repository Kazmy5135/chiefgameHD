"""无窗口预览：读管线写出的 GLB 和旁边的法线、遮罩图，用本地的临时材质着色。只用来审形体，颜色和最终观感看引擎。"""
import io
import sys
from pathlib import Path

import cv2
import moderngl
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline import glb, surface, xf  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]

VS = """#version 430
in vec3 P; in vec3 N; in vec4 T; in vec2 uv; in vec2 uv0; in vec3 Q; in vec3 QN; in float piece; uniform mat4 VP; uniform mat4 LVP; out vec3 vP,vN; out vec4 vT; out vec2 vuv,vuv0; out vec4 vL; out vec3 vQ,vQN; out float vPiece;
void main(){ vPiece=piece; vQ=Q; vQN=QN; vuv0=uv0; vP=P; vN=N; vT=T; vuv=uv; vL=LVP*vec4(P,1.); gl_Position=VP*vec4(P,1.); }"""
SKY = """
uniform vec3 eye; uniform vec3 sunDir; uniform vec3 sunCol; uniform int lampN; uniform vec3 lampPos[8]; uniform vec3 lampCol[8]; uniform float envGain;
// 解析天空：阴天，偏黄绿，正上方偏亮的云缝；rough 越大越糊
float gs(float x,float w){ return exp(-x*x/(w*w)); }
vec3 env(vec3 d,float r){ float w=mix(.10,1.1,r); float h=smoothstep(-w,w,d.y);
  vec3 sky=mix(vec3(.34,.33,.26),vec3(.20,.21,.18),smoothstep(-.1,.9,d.y)); vec3 gnd=vec3(.045,.036,.026);
  vec3 c=mix(gnd,sky,h);
  c+=vec3(1.55,1.48,1.25)*gs(acos(clamp(dot(d,normalize(vec3(.35,.8,.45))),-1.,1.)),.34+.7*r)*(1.-.62*r);     // 主软箱
  c+=vec3(.75,.80,.84)*gs(acos(clamp(dot(d,normalize(vec3(-.9,.35,-.35))),-1.,1.)),.26+.7*r)*(1.-.6*r);        // 后侧轮廓
  c*=.86+.28*sin(d.x*7.+d.z*4.)*cos(d.z*6.)*(1.-r)*step(0.,d.y);
  return c*envGain; }
"""
FS = """#version 430
in vec3 vP,vN; in vec4 vT; in vec2 vuv,vuv0; in vec4 vL; in vec3 vQ,vQN; in float vPiece; out vec4 o; uniform int matId; uniform float detail;
uniform sampler2D tN,tO,tS; uniform int mode; uniform vec4 base; uniform vec3 emis; uniform float soft; uniform float wet; uniform float exposure; uniform vec4 flush;
""" + SKY + (ROOT / "src/pipeline/materials.glsl").read_text(encoding="utf8") + """
float D(float a,float h){ float a2=a*a,d=h*h*(a2-1.)+1.; return a2/(3.14159*d*d); }
float V(float a,float l,float v){ float a2=a*a; return .5/(l*sqrt(v*v*(1.-a2)+a2)+v*sqrt(l*l*(1.-a2)+a2)+1e-5); }
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
float shadow(vec3 n){ vec3 p=vL.xyz*.5+.5; if(any(lessThan(p,vec3(0)))||any(greaterThan(p,vec3(1)))) return 1.; float s=0.; float b=.0012+.003*(1.-max(0.,dot(n,sunDir)));
  for(int x=-2;x<3;x++)for(int y=-2;y<3;y++) s+=texture(tS,p.xy+vec2(x,y)*1.4/2048.).r>p.z-b?1.:0.; return s/25.; }
vec3 lit(vec3 L,vec3 col,vec3 N,vec3 V_,vec3 alb,vec3 f0,float a,float wrap){ float nl=dot(N,L); float d=max(0.,(nl+wrap)/(1.+wrap)); nl=max(nl,0.); vec3 H=normalize(L+V_); float nh=max(0.,dot(N,H)),nv=max(1e-3,dot(N,V_)),vh=max(0.,dot(V_,H));
  vec3 F=f0+(1.-f0)*pow(1.-vh,5.); return col*(alb*(1.-F)/3.14159*d+F*D(a,nh)*V(a,nl,nv)*nl); }
void main(){ vec3 N=normalize(vN),T=normalize(vT.xyz-N*dot(N,vT.xyz)),B=cross(N,T)*vT.w; if(!gl_FrontFacing) N=-N;
  vec3 tn=texture(tN,vuv).xyz*2.-1.; vec4 mk=texture(tO,vuv); if(mode==5){ tn=vec3(0,0,1); mk=vec4(.5,1,0,0); }
  vec3 n=normalize(T*tn.x+B*tn.y+N*tn.z); vec3 Vw=normalize(eye-vP);
  if(mode==2){ o=vec4(n*.5+.5,1); return; } if(mode==3){ o=vec4(mk.rgb,1); return; }
  if(mode==4){ vec2 k=floor(vuv0*10.); o=vec4(mix(vec3(.25,.3,.35),vec3(.8,.75,.6),mod(k.x+k.y,2.))*mix(vec3(1),vec3(1.,.55,.4),step(.8,fract(vuv0.x))),1.); return; }   // 米制 UV：一格 10 厘米，每米一道红，沿 U 走
  float cav=clamp(1.-2.*mk.r+(flush.w>0.?0.:mk.a*.8),0.,1.), edge=clamp(2.*mk.r-1.,0.,1.); Surf sf; if(matId>0&&(mode==0)) sf=matSurface(matId,vQ,normalize(vQN),mk.g,cav,edge,matId==27?vPiece:mk.b); else { sf.alb=matId>0?vec3(.15):pow(base.rgb,vec3(2.2)); sf.rough=.62; sf.metal=0.; }
  if((matId==7||matId==29)&&mode==0){ bool rv=matId==29; vec2 e=(vuv0-.5)*2.; float d=length(e); float c=smoothstep(1.,3.2,d);
    vec3 w=mix(srgb(rv?0x8C785C:0x94795A),srgb(rv?0x6E3A2C:0x7C3428),.85*c); float a=atan(e.y,e.x); float v=smoothstep(.72,.9,1.-abs(fbm(vec3(a*5.,d*1.3,2.),3)-.45)*6.)*(.25+.6*c); w=mix(w,srgb(0x5E1412),v*.7);
    vec3 ir=mix(srgb(rv?0x644A28:0xFFC85A),srgb(rv?0x40321E:0xD98A22),smoothstep(.1,.65,d)); ir=mix(ir,srgb(rv?0x241B11:0x5A2A08),.9*smoothstep(.62,1.,d)); ir*=1.-.97*(1.-smoothstep(.75,1.,length(e*(rv?vec2(7.1,1.12):vec2(5.5,1.25)))));
    sf.alb=mix(ir,w,smoothstep(.94,1.04,d)); }     // 眼白越往眼角越红、带血丝，竖瞳和虹膜照引擎的 eye.wgsl
  if(mode==0) sf.alb=mix(sf.alb,flush.rgb,mk.a*flush.w);
  vec3 alb=sf.alb; float r=sf.rough,m=sf.metal,ao=mk.g;
  if(detail>0.&&matId>0&&mode==0){ float fp=max(length(dFdx(vQ)),length(dFdy(vQ))); vec3 dt=matDetail(matId,vQ,fp); dt.x=(dt.x+matHeight(matId,vQ)*fadeHi(fp,30.))*detail; alb*=mix(1.,dt.z,detail); r=clamp(r+dt.y*detail,.05,1.);
    vec3 dx=dFdx(vP),dy=dFdy(vP),r1=cross(dy,n),r2=cross(n,dx); float de=dot(dx,r1); n=normalize(abs(de)*n-sign(de)*(dFdx(dt.x)*r1+dFdy(dt.x)*r2)); }
  float w=wet*smoothstep(-.2,.6,n.y); alb*=mix(1.,.62,w*(1.-m*.6)); r=mix(r,.14,w*.62);           // 淋湿：变暗变亮滑
  float a=max(.03,r*r); vec3 f0=mix(vec3(.04),alb,m),df=alb*(1.-m); float nv=max(1e-3,dot(n,Vw));
  float sh=shadow(N); vec3 col=lit(sunDir,sunCol*sh,n,Vw,df,f0,a,soft*.5);
  for(int i=0;i<lampN;i++){ vec3 Lp=lampPos[i]-vP; float d2=dot(Lp,Lp); col+=lit(normalize(Lp),lampCol[i]/max(d2,.05),n,Vw,df,f0,a,soft*.5); }
  vec3 R=reflect(-Vw,n); vec4 c0=vec4(-1,-.0275,-.572,.022)*r+vec4(1,.0425,1.04,-.04); float a4=min(c0.x*c0.x,exp2(-9.28*nv))*c0.x+c0.y; vec2 ab=vec2(-1.04,1.04)*a4+c0.zw;
  float so=clamp(pow(nv+ao,exp2(-16.*r-1.))-1.+ao,0.,1.); float hz=clamp(1.+1.2*dot(R,N),0.,1.); hz*=hz;
  col+=env(n,1.)*df*ao*(1.+soft*vec3(.25,.06,.03)); col+=env(R,r)*(f0*ab.x+ab.y)*so*hz; col+=emis*alb;
  o=vec4(pow(aces(col*exposure),vec3(1./2.2)),base.a); }"""
BG_VS = "#version 430\nout vec2 q; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); q=p; gl_Position=vec4(p*2.-1.,1.,1.); }"
BG_FS = """#version 430
in vec2 q; out vec4 o; uniform vec3 c0,c1; void main(){ o=vec4(mix(c1,c0,q.y),1.); }"""
LINE_FS = "#version 430\nout vec4 o; uniform vec4 lc; void main(){ o=lc; }"


def flush_of(name):
    """肉类遮罩 A 往哪个颜色混（线性）、混多少；别的材质不混。"""
    if surface.kind(name) != "flesh":
        return (0, 0, 0, 0)
    c, amount = surface.FLUSH.get(name, surface.FLUSH["wet_flesh"]); return (*[((c >> k & 255) / 255) ** 2.2 for k in (16, 8, 0)], amount)


class Model:
    """一个 GLB：节点、骨骼、动作，按级取网格。"""

    def __init__(self, path):
        self.path = Path(path); self.js, self.bin = glb.parse(path); js = self.js
        self.names = [n.get("name", "") for n in js["nodes"]]; self.parent = [-1] * len(js["nodes"])
        for i, n in enumerate(js["nodes"]):
            for c in n.get("children", []):
                self.parent[c] = i
        self.rest = [glb.node_matrix(n) for n in js["nodes"]]
        self.anims = {a["name"]: self._anim(a) for a in js.get("animations", [])}
        self.lods = {}; self.glow = {"amber_eye_lit": 0.15, "flame": 60.0, "furnace_core": 4.0, "furnace_glow": 4.0, "lamp_fat": 0.3, "flesh_sac": 0.1, "sac_skin": 0.1}      # 预览里的发光强度，看着像就行

    def map(self, m, kind):
        """材质用的法线图或遮罩图，在 GLB 旁边。没烘过就是 None。"""
        p = self.path.with_name(m["extras"]["maps"][kind] + ".png")
        return cv2.cvtColor(cv2.imread(str(p), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA if kind == "mask" else cv2.COLOR_BGR2RGB) if p.exists() else None

    def _anim(self, a):
        out = []
        for c in a["channels"]:
            s = a["samplers"][c["sampler"]]
            out.append((c["target"]["node"], c["target"]["path"], glb.accessor(self.js, self.bin, s["input"])[:, 0], glb.accessor(self.js, self.bin, s["output"]).astype(float)))
        return out

    def duration(self, clip):
        return max(float(c[2][-1]) for c in self.anims[clip])

    def world(self, clip=None, t=0.0, override=None):
        L = [m.copy() for m in self.rest]
        if clip:
            for node, path, ts, val in self.anims[clip]:
                i = int(np.clip(np.searchsorted(ts, t) - 1, 0, len(ts) - 2)); f = float(np.clip((t - ts[i]) / (ts[i + 1] - ts[i]), 0, 1)); v = val[i] * (1 - f) + val[i + 1] * f
                if path == "rotation":
                    L[node][:3, :3] = xf.quat_mat(v / np.linalg.norm(v))[:3, :3]
                elif path == "translation":
                    L[node][:3, 3] = v
        for n, m in (override or {}).items():
            i = self.names.index(n); L[i] = L[i] @ m
        W = [None] * len(L)

        def w(i):
            if W[i] is None:
                W[i] = L[i] if self.parent[i] < 0 else w(self.parent[i]) @ L[i]
            return W[i]
        return [w(i) for i in range(len(L))]

    def geometry(self, lod=0, clip=None, t=0.0, override=None):
        """返回 [(P, N, T, 图集 UV, F, 材质, (静止位置, 静止法线, 米制 UV, 顶点色))]，已蒙皮、在世界空间。lod>0 读旁边的 .lodN.glb，姿势仍用第 0 级的。"""
        if lod:
            if lod not in self.lods:
                self.lods[lod] = Model(self.path.with_suffix(f".lod{lod}.glb"))
            m = self.lods[lod]; m.anims = {c: [(m.names.index(self.names[a]), b, d, e) for a, b, d, e in ch] for c, ch in self.anims.items()}
            mine = {x["name"]: x for x in self.js["materials"]}
            return [(*g[:5], mine[g[5]["name"]], g[6]) for g in m.geometry(0, clip, t, override)]
        js, b = self.js, self.bin; W = self.world(clip, t, override); out = []
        for i, n in enumerate(js["nodes"]):
            if "mesh" not in n:
                continue
            for p in js["meshes"][n["mesh"]]["primitives"]:
                g = lambda k: glb.accessor(js, b, p["attributes"][k]).astype(np.float64)
                P, N, T, uv = g("POSITION"), g("NORMAL"), g("TANGENT"), g("TEXCOORD_1"); F = glb.accessor(js, b, p["indices"]).reshape(-1, 3).astype(np.int64)
                if "skin" in n:
                    sk = js["skins"][n["skin"]]; ibm = glb.accessor(js, b, sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
                    JM = np.stack([W[j] @ m for j, m in zip(sk["joints"], ibm)]); J = glb.accessor(js, b, p["attributes"]["JOINTS_0"]); Wt = g("WEIGHTS_0")
                    M = (JM[J] * Wt[:, :, None, None]).sum(1)
                else:
                    M = np.broadcast_to(W[i], (len(P), 4, 4))
                R3 = M[:, :3, :3]
                out.append((np.einsum("nij,nj->ni", R3, P) + M[:, :3, 3], np.einsum("nij,nj->ni", R3, N), np.concatenate([np.einsum("nij,nj->ni", R3, T[:, :3]), T[:, 3:]], 1), uv, F, js["materials"][p["material"]], (P, N, g("TEXCOORD_0"), g("COLOR_0"))))
        return out


def look(eye, at, up=(0, 1, 0)):
    f = np.subtract(at, eye).astype(float); f /= np.linalg.norm(f); s = np.cross(f, up); s /= np.linalg.norm(s); u = np.cross(s, f)
    m = np.eye(4); m[0, :3], m[1, :3], m[2, :3] = s, u, -f; m[:3, 3] = -m[:3, :3] @ np.asarray(eye, float)
    return m


def persp(fov, asp, n=0.05, f=200.0):
    t = 1 / np.tan(np.radians(fov) / 2)
    return np.array([[t / asp, 0, 0, 0], [0, t, 0, 0], [0, 0, (f + n) / (n - f), 2 * f * n / (n - f)], [0, 0, -1, 0.0]])


def ortho(r, d):
    return np.array([[1 / r, 0, 0, 0], [0, 1 / r, 0, 0], [0, 0, -1 / d, 0], [0, 0, 0, 1.0]])


class Viewer:
    def __init__(self, w=1200, h=900, ss=2):
        c = self.ctx = moderngl.create_standalone_context(require=430); self.w, self.h, self.ss = w, h, ss
        self.prog = c.program(vertex_shader=VS, fragment_shader=FS); self.line = c.program(vertex_shader=VS, fragment_shader=LINE_FS)
        self.bg = c.program(vertex_shader=BG_VS, fragment_shader=BG_FS); self.bgv = c.vertex_array(self.bg, [])
        self.fbo = c.framebuffer([c.texture((w * ss, h * ss), 4)], c.depth_texture((w * ss, h * ss)))
        self.sm = c.depth_texture((2048, 2048)); self.sm.compare_func = ""; self.sfb = c.framebuffer(depth_attachment=self.sm)
        self.sprog = c.program(vertex_shader=VS, fragment_shader="#version 430\nvoid main(){}"); self.tex = {}
        self.white = {"n": self._t(np.tile(np.array([128, 128, 255], "u1"), (2, 2, 1))), "o": self._t(np.tile(np.array([128, 255, 0, 0], "u1"), (2, 2, 1)))}
        self.set()

    def _t(self, im):
        t = self.ctx.texture(im.shape[1::-1], im.shape[2], np.ascontiguousarray(im).tobytes(), alignment=1); t.build_mipmaps(); t.anisotropy = 8; return t

    def _set(self, p, **k):
        for n, v in k.items():
            if n in p:
                if isinstance(v, np.ndarray) and v.shape == (4, 4):
                    p[n].write(v.T.astype("f4").tobytes())
                elif isinstance(v, np.ndarray) and v.ndim == 2:
                    p[n].write(v.astype("f4").tobytes())
                else:
                    p[n].value = tuple(float(x) for x in v) if hasattr(v, "__len__") else v

    def set(self, sun=(0.35, 0.8, 0.45), sun_col=(1.5, 1.42, 1.2), lamps=(), lamp=None, lamp_col=None, env=1.0, wet=0.35, exposure=1.35, detail=1.0, bg=((0.24, 0.25, 0.21), (0.36, 0.35, 0.29))):
        """lamps：[(位置, 颜色乘强度)]，最多 8 盏；只有一盏也可以写 lamp、lamp_col。"""
        lamps = ([(lamp, lamp_col)] if lamp is not None else []) + list(lamps); lamps = lamps[:8]; pad = [((0, -50, 0), (0, 0, 0))] * (8 - len(lamps)); self.lk = dict(sunDir=np.array(sun) / np.linalg.norm(sun), sunCol=sun_col, lampN=len(lamps), lampPos=np.array([l[0] for l in lamps + pad], float), lampCol=np.array([l[1] for l in lamps + pad], float), envGain=env, wet=wet, exposure=exposure, detail=detail); self.bgc = bg

    def render(self, items, eye, at, fov=35, mode=0, wire=False, ground=True, up=(0, 1, 0), shadow_r=None, shadow_at=None):
        """items: [(Model, geometry() 结果, 4x4 或 None)]"""
        c = self.ctx; VP = persp(fov, self.w / self.h) @ look(eye, at, up); r = shadow_r or 3.2; sd = self.lk["sunDir"]
        ctr = np.array(at if shadow_at is None else shadow_at, float); LVP = ortho(r, r * 4) @ look(ctr + sd * r * 2, ctr); vaos = []; keep = []
        for model, geo, X in items:
            for P, N, T, uv, F, m, Q in geo:
                if X is not None:
                    P = P @ X[:3, :3].T + X[:3, 3]; N = N @ X[:3, :3].T; T = np.concatenate([T[:, :3] @ X[:3, :3].T, T[:, 3:]], 1)
                vb = c.buffer(np.concatenate([P, N, T, uv, Q[2], Q[0], Q[1], Q[3][:, 2:3]], 1).astype("f4").tobytes()); ib = c.buffer(F.astype("u4").tobytes()); f = [(vb, "3f 3f 4f 2f 2f 3f 3f 1f", "P", "N", "T", "uv", "uv0", "Q", "QN", "piece")]
                vaos.append((model, m, c.vertex_array(self.prog, f, ib, skip_errors=True), c.vertex_array(self.sprog, [(vb, "3f 72x", "P")], ib), c.vertex_array(self.line, [(vb, "3f 72x", "P")], ib))); keep += [vb, ib]
        if ground:
            g = 60.0; q = np.array([[-g, 0, -g], [g, 0, -g], [g, 0, g], [-g, 0, g]]); vb = c.buffer(np.concatenate([q, np.tile([0, 1, 0], (4, 1)), np.tile([1, 0, 0, 1], (4, 1)), np.zeros((4, 11))], 1).astype("f4").tobytes()); ib = c.buffer(np.array([0, 2, 1, 0, 3, 2], "u4").tobytes()); keep += [vb, ib]
            vaos.append((None, None, c.vertex_array(self.prog, [(vb, "3f 3f 4f 2f 2f 3f 3f 1f", "P", "N", "T", "uv", "uv0", "Q", "QN", "piece")], ib, skip_errors=True), None, None))
        c.enable(moderngl.DEPTH_TEST); c.disable(moderngl.CULL_FACE); self.sfb.use(); self.sfb.clear(); self._set(self.sprog, VP=LVP)
        for _, _, _, s, _ in vaos:
            if s:
                s.render()
        self.fbo.use(); self.fbo.clear(); c.disable(moderngl.DEPTH_TEST); self._set(self.bg, c0=self.bgc[0], c1=self.bgc[1]); self.bgv.render(vertices=3); c.enable(moderngl.DEPTH_TEST)
        self._set(self.prog, VP=VP, LVP=LVP, eye=eye, mode=mode, tN=1, tO=2, tS=3, **self.lk); self.sm.use(3)
        cfg = lambda m: m["name"].split("/")[-1].split("#")[0]; see = lambda m: m is not None and surface.see_through(cfg(m)); glass = lambda e: see(e[1])
        for model, m, v, _, _ in sorted(vaos, key=glass):         # 玻璃最后画
            t = dict(self.white); flush = (0, 0, 0, 0); emis = (0, 0, 0); soft = 0.0; mid = 0; base = (1, 1, 1, 1)
            if m is None:
                base = (0.36, 0.33, 0.28, 1)
            else:
                for k, kind in (("n", "normal"), ("o", "mask")):
                    kk = (str(model.path), m["extras"]["maps"][kind])
                    if kk not in self.tex:
                        im = model.map(m, kind); self.tex[kk] = self.white[k] if im is None else self._t(im)
                    t[k] = self.tex[kk]
                n = cfg(m); mid = surface.preview_id(n); flush = flush_of(n); soft = 1.0 if surface.kind(n) == "flesh" else 0.0; emis = [x * model.glow.get(n, 0.0) for x in (1.0, 0.434, 0.069)]
            if see(m):
                base = (1, 1, 1, 0.35)
            t["n"].use(1); t["o"].use(2); self._set(self.prog, flush=flush, emis=emis, soft=soft, base=base, matId=mid, mode=0 if m is None and mode in (1, 5) else mode)
            if see(m) and mode == 0:
                c.enable(moderngl.BLEND); c.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA; v.render(); c.disable(moderngl.BLEND)
            else:
                v.render()
        if wire:
            c.wireframe = True; self._set(self.line, VP=VP, lc=(0.05, 0.75, 0.95, 1.0)); c.enable_direct(0x2A02); c.polygon_offset = (-1.0, -1.0)
            for _, _, _, _, l in vaos:
                if l:
                    l.render()
            c.wireframe = False; c.polygon_offset = (0, 0); c.disable_direct(0x2A02)
        im = np.frombuffer(self.fbo.read(components=3), np.uint8).reshape(self.h * self.ss, self.w * self.ss, 3)[::-1]
        for x in keep + [q for v in vaos for q in v[2:] if q]:
            x.release()
        return cv2.resize(im, (self.w, self.h), interpolation=cv2.INTER_AREA) if self.ss > 1 else im.copy()


def save(path, im):
    Path(path).parent.mkdir(parents=True, exist_ok=True); cv2.imwrite(str(path), cv2.cvtColor(im, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 90])
