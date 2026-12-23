"""软体审形用的预览器：直接画网格，颜色、粗糙度逐顶点给，不用烘焙。带投影、屏幕空间遮蔽、轮廓光。
颜色只是照效果图估的临时色，正式的在引擎材质库。"""
import cv2
import moderngl
import numpy as np

from pipeline.mesh import face_normals

VS = """#version 430
in vec3 P; in vec3 N; in vec4 C; in vec4 M; uniform mat4 VP,LVP; out vec3 vP,vN; out vec4 vC,vM,vL;
void main(){ vP=P; vN=N; vC=C; vM=M; vL=LVP*vec4(P,1.); gl_Position=VP*vec4(P,1.); }"""
GB = """#version 430
in vec3 vP,vN; in vec4 vC,vM,vL; layout(location=0) out vec4 oP; layout(location=1) out vec4 oN; layout(location=2) out vec4 oC; layout(location=3) out vec4 oM; uniform vec3 eye;
void main(){ vec3 n=normalize(vN); if(dot(n,eye-vP)<0.&&!gl_FrontFacing) n=-n; oP=vec4(vP,1.); oN=vec4(n,1.); oC=vC; oM=vM; }"""
FULL = "#version 430\nout vec2 q; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); q=p; gl_Position=vec4(p*2.-1.,0.,1.); }"
AO = """#version 430
in vec2 q; out float o; uniform sampler2D tP,tN; uniform mat4 VP; uniform vec3 eye; uniform float rad;
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){ vec4 P=texture(tP,q); if(P.w<.5){ o=1.; return; } vec3 N=texture(tN,q).xyz,t=normalize(abs(N.y)<.9?cross(N,vec3(0,1,0)):cross(N,vec3(1,0,0))),b=cross(N,t); float s=0.,r0=h(gl_FragCoord.xy);
  for(int k=0;k<2;k++){ float R=k==0?rad:rad*.18, a=0.; for(int i=0;i<20;i++){ float u=(float(i)+.5)/20.,ph=6.2831853*fract(float(i)*.618034+r0),rr=sqrt(u); vec3 d=t*rr*cos(ph)+b*rr*sin(ph)+N*sqrt(1.-u*.95);
    vec3 p=P.xyz+N*R*.03+d*R*mix(.15,1.,fract(float(i)*.754877+r0)); vec4 c=VP*vec4(p,1.); vec4 g=texture(tP,c.xy/c.w*.5+.5); if(g.w<.5) continue; float dz=distance(p,eye)-distance(g.xyz,eye); a+=dz>R*.02&&dz<R*1.6?1.:0.; } s=max(s,a/20.*(k==0?1.:.85)); }
  o=pow(1.-s,1.5); }"""
SHADE = """#version 430
in vec2 q; out vec4 o; uniform sampler2D tP,tN,tC,tM,tA,tS; uniform mat4 LVP; uniform vec3 eye,sunDir,sunCol,rimDir,rimCol,sky,gnd,bg0,bg1,fog; uniform float expo,wet,fogK; uniform vec3 lampP[4],lampC[4];
float shadow(vec3 P,vec3 n){ vec4 L=LVP*vec4(P+n*.012,1.); vec3 p=L.xyz*.5+.5; if(any(lessThan(p,vec3(0)))||any(greaterThan(p,vec3(1)))) return 1.; float s=0.; for(int x=-2;x<3;x++)for(int y=-2;y<3;y++) s+=texture(tS,p.xy+vec2(x,y)*1.7/3072.).r>p.z-.0009?1.:0.; return s/25.; }
vec3 lit(vec3 L,vec3 c,vec3 N,vec3 V,vec3 df,vec3 f0,float a,float w){ float nl=dot(N,L),d=max(0.,(nl+w)/(1.+w)); nl=max(nl,0.); vec3 H=normalize(L+V); float nh=max(0.,dot(N,H)),nv=max(1e-3,dot(N,V)),vh=max(0.,dot(V,H)),a2=a*a,dd=nh*nh*(a2-1.)+1.;
  return c*(df*d/3.14159+(f0+(1.-f0)*pow(1.-vh,5.))*a2/(3.14159*dd*dd)*.5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-5)*nl); }
vec3 env(vec3 d,float r){ float w=mix(.15,1.,r); return mix(gnd,sky,smoothstep(-w,w,d.y))*(.75+.5*smoothstep(.2,1.,d.y))+sunCol*.22*pow(max(0.,dot(d,sunDir)),mix(60.,2.,sqrt(r)))*(1.-.6*r)+rimCol*.25*pow(max(0.,dot(d,rimDir)),mix(40.,2.,sqrt(r)))*(1.-.6*r); }
void main(){ vec4 P=texture(tP,q); vec3 bg=mix(bg1,bg0,q.y); if(P.w<.5){ o=vec4(bg,1.); return; } vec3 N=normalize(texture(tN,q).xyz),V=normalize(eye-P.xyz); vec4 C=texture(tC,q),M=texture(tM,q); float ao=0.; for(int x=-2;x<3;x++)for(int y=-2;y<3;y++) ao+=texture(tA,q+vec2(x,y)/vec2(textureSize(tA,0))).r; ao=ao/25.*M.w;
  float w=wet*smoothstep(-.6,.5,N.y); vec3 alb=C.rgb*mix(1.,.72,w); float r=mix(M.x,.16,w*.55),m=M.y,a=max(.03,r*r); vec3 f0=mix(vec3(.04),alb,m),df=alb*(1.-m);
  vec3 c=lit(sunDir,sunCol*shadow(P.xyz,N),N,V,df,f0,a,C.a*.5)*mix(1.,ao,.35)+lit(rimDir,rimCol,N,V,df,f0,a,.1)*ao; for(int i=0;i<4;i++){ vec3 l=lampP[i]-P.xyz; c+=lit(normalize(l),lampC[i]/max(.05,dot(l,l)),N,V,df,f0,a,C.a*.5)*ao; }
  float nv=max(1e-3,dot(N,V)); vec3 R=reflect(-V,N); vec4 c0=vec4(-1,-.0275,-.572,.022)*r+vec4(1,.0425,1.04,-.04); float a4=min(c0.x*c0.x,exp2(-9.28*nv))*c0.x+c0.y; vec2 ab=vec2(-1.04,1.04)*a4+c0.zw;
  c+=env(N,1.)*df*ao*mix(vec3(1.),vec3(1.3,1.05,1.),C.a)+env(R,r)*(f0*ab.x+ab.y)*clamp(ao*1.3-.15,0.,1.); c+=alb*M.z; float f=1.-exp(-fogK*distance(eye,P.xyz));
  c*=expo; c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.); o=vec4(mix(pow(c,vec3(1./2.2)),fog,f),1.); }"""

# 材质 -> 标记 0 处的颜色、标记 1 处的颜色（sRGB）、粗糙度、金属度、发光、透光
LOOK = {"M4_chitin": ((58, 40, 43), (158, 128, 108), 0.34, 0, 0, 0.0), "M5_flesh": ((84, 20, 24), (196, 108, 98), 0.26, 0, 0, 1.0), "M6_boiled": ((198, 180, 164), (176, 84, 76), 0.42, 0, 0, 1.0),
        "M7_eye": ((255, 142, 28), (14, 5, 2), 0.05, 0, 0.9, 0), "M7_core": ((255, 138, 30), (255, 176, 70), 0.5, 0, 1.6, 0), "M7_glass": ((214, 180, 128), (110, 80, 44), 0.08, 0, 0, 0),
        "M1_iron": ((50, 50, 53), (128, 122, 116), 0.5, 1, 0, 0), "M2_copper": ((142, 78, 54), (196, 134, 102), 0.38, 1, 0, 0), "M3_brass": ((122, 92, 46), (212, 174, 102), 0.33, 1, 0, 0)}
LOOK |= {"keratin_boiled": ((58, 38, 38), (150, 116, 92), 0.36, 0, 0, 0.0), "king_hide": ((58, 38, 40), (120, 48, 52), 0.25, 0, 0, 0.6), "wet_flesh": ((96, 34, 38), (150, 66, 62), 0.24, 0, 0, 1.0), "flesh_sac": ((116, 26, 32), (46, 12, 18), 0.12, 0, 0, 1.0), "ivory_tooth": ((120, 84, 52), (214, 190, 142), 0.3, 0, 0, 0), "amber_eye": LOOK["M7_eye"], "furnace_core": ((255, 150, 40), (255, 176, 70), 0.5, 0, 1.1, 0), "boiled_skin": LOOK["M6_boiled"]}
CLAY = {k: ((168, 164, 158), (168, 164, 158), 0.55, 0, 0, 0) for k in LOOK}


def normals(V, F):
    n = np.zeros_like(V); fn = face_normals(V, F)
    for k in range(3):
        n += np.stack([np.bincount(F[:, k], fn[:, c], len(V)) for c in range(3)], 1)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20)


def look(eye, at, up=(0, 1, 0)):
    f = np.subtract(at, eye).astype(float); f /= np.linalg.norm(f); s = np.cross(f, up); s /= np.linalg.norm(s); u = np.cross(s, f); m = np.eye(4); m[0, :3], m[1, :3], m[2, :3] = s, u, -f; m[:3, 3] = -m[:3, :3] @ np.asarray(eye, float)
    return m


def persp(fov, asp, n=0.05, f=200.0):
    t = 1 / np.tan(np.radians(fov) / 2)
    return np.array([[t / asp, 0, 0, 0], [0, t, 0, 0], [0, 0, (f + n) / (n - f), 2 * f * n / (n - f)], [0, 0, -1, 0.0]])


class View:
    def __init__(self, w=1400, h=900, ss=2):
        c = self.c = moderngl.create_standalone_context(require=430); self.w, self.h, self.ss = w, h, ss; z = (w * ss, h * ss)
        self.gb = c.program(vertex_shader=VS, fragment_shader=GB); self.sp = c.program(vertex_shader=VS, fragment_shader="#version 430\nvoid main(){}"); self.ao = c.program(vertex_shader=FULL, fragment_shader=AO); self.sh = c.program(vertex_shader=FULL, fragment_shader=SHADE)
        self.g = [c.texture(z, 4, dtype=t) for t in ("f4", "f2", "f2", "f2")]; self.gf = c.framebuffer(self.g, c.depth_texture(z)); self.at = c.texture(z, 1, dtype="f2"); self.af = c.framebuffer([self.at]); self.ot = c.texture(z, 4); self.of = c.framebuffer([self.ot])
        for t in (*self.g, self.at):
            t.repeat_x = t.repeat_y = False
        self.sm = c.depth_texture((3072, 3072)); self.sm.compare_func = ""; self.sf = c.framebuffer(depth_attachment=self.sm); self.va = c.vertex_array(self.ao, []); self.vs = c.vertex_array(self.sh, []); self.items = []; self.light()

    def light(self, sun=(0.45, 0.75, 0.55), sun_col=(3.2, 3.1, 2.9), rim=(-0.6, 0.3, -0.75), rim_col=(0.8, 0.85, 0.9), sky=(0.42, 0.42, 0.42), gnd=(0.20, 0.19, 0.18), bg=((0.50, 0.50, 0.48), (0.66, 0.66, 0.63)), expo=1.0, wet=0.35, lamps=(), fog=(0.4, 0.45, 0.45), fogK=0.0, rad=0.45):
        lamps = list(lamps) + [((0, -99, 0), (0, 0, 0))] * (4 - len(lamps)); un = lambda v: np.array(v, float) / np.linalg.norm(v)
        self.k = dict(sunDir=un(sun), sunCol=sun_col, rimDir=un(rim), rimCol=rim_col, sky=sky, gnd=gnd, bg0=bg[0], bg1=bg[1], expo=expo, wet=wet, fog=fog, fogK=fogK); self.lp = np.array([l[0] for l in lamps], "f4"), np.array([l[1] for l in lamps], "f4"); self.rad = rad

    def clear(self):
        for it in self.items:
            for x in it:
                x.release()
        self.items = []

    def add(self, mat, P, F, tint=None, cav=None, N=None, look=LOOK):
        """tint、cav：(n,) 0-1。cav 是凹处，压暗。"""
        a, b, rough, metal, glow, sss = look[mat]; n = len(P); t = np.zeros((n, 1)) if tint is None else np.clip(np.asarray(tint, float).reshape(-1, 1), 0, 1); c = np.zeros((n, 1)) if cav is None else np.clip(np.asarray(cav, float).reshape(-1, 1), 0, 1)
        N = normals(P, F) if N is None else N; col = (np.array(a) / 255) ** 2.2 * (1 - t) + (np.array(b) / 255) ** 2.2 * t; col = col * (1 - 0.55 * c); k = np.concatenate([np.full((n, 1), rough) + 0.15 * c, np.full((n, 1), metal), np.full((n, 1), glow) * (1 - t if mat in ("M7_eye", "amber_eye") else 1), 1 - 0.45 * c], 1)
        vb = self.c.buffer(np.concatenate([P, N, col, np.full((n, 1), sss), k], 1).astype("f4").tobytes()); ib = self.c.buffer(F.astype("u4").tobytes()); f = [(vb, "3f 3f 4f 4f", "P", "N", "C", "M")]
        self.items.append((self.c.vertex_array(self.gb, f, ib, skip_errors=True), self.c.vertex_array(self.sp, [(vb, "3f 44x", "P")], ib), vb, ib))

    def _set(self, p, **k):
        for n, v in k.items():
            if n in p:
                v = np.asarray(v, "f4"); p[n].write(v.T.tobytes() if v.shape == (4, 4) else v.tobytes()) if v.ndim else setattr(p[n], "value", float(v))

    def render(self, eye, at, fov=35, r=6.0, center=None, up=(0, 1, 0)):
        c = self.c; VP = persp(fov, self.w / self.h) @ look(eye, at, up); ctr = np.array(at if center is None else center, float); LVP = np.diag([1 / r, 1 / r, -1 / (4 * r), 1.0]) @ look(ctr + self.k["sunDir"] * r * 2, ctr, (0, 1, 0.01)); LVP[2, 3] += 0
        c.enable(moderngl.DEPTH_TEST); c.disable(moderngl.CULL_FACE); self.sf.use(); self.sf.clear(); self._set(self.sp, VP=LVP)
        for _, s, _, _ in self.items:
            s.render()
        self.gf.use(); self.gf.clear(); self._set(self.gb, VP=VP, eye=eye)
        for g, *_ in self.items:
            g.render()
        c.disable(moderngl.DEPTH_TEST); self.af.use(); self.g[0].use(0); self.g[1].use(1); self.ao["tP"].value = 0; self.ao["tN"].value = 1; self._set(self.ao, VP=VP, eye=eye, rad=self.rad); self.va.render(vertices=3)
        self.of.use()
        for i, (t, n) in enumerate(zip((*self.g, self.at, self.sm), ("tP", "tN", "tC", "tM", "tA", "tS"))):
            t.use(i); self.sh[n].value = i
        self._set(self.sh, LVP=LVP, eye=eye, **self.k); self.sh["lampP"].write(self.lp[0].tobytes()); self.sh["lampC"].write(self.lp[1].tobytes()); self.vs.render(vertices=3)
        im = np.frombuffer(self.of.read(components=3), np.uint8).reshape(self.h * self.ss, self.w * self.ss, 3)[::-1]
        return cv2.resize(im, (self.w, self.h), interpolation=cv2.INTER_AREA)


def save(path, im, q=90):
    cv2.imwrite(str(path), cv2.cvtColor(im, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, q])
