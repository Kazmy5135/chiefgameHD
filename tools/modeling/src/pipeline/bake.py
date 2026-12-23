"""GPU 烘焙：低模在 UV 空间光栅化，向高模投射线取位置和法线，再算曲率、遮蔽、薄厚。只烘形体，颜色和粗糙度归引擎的材质库。"""
import cv2
import moderngl
import numpy as np

from . import bvh

REACH = 0.5          # 遮蔽看多远，米；材质库的约定
THICK = 0.03         # 厚过这个就不算薄

RASTER_VS = """#version 430
in vec3 P; in vec3 S; in vec3 N; in vec4 T; in vec2 uv; in float id; uniform vec4 tile;
out vec3 vP,vS,vN; out vec4 vT; flat out float vid;
void main(){ vP=P; vS=S; vN=N; vT=T; vid=id; gl_Position=vec4((uv*tile.z-tile.xy)*2.-1.,0.,1.); }"""
RASTER_FS = """#version 430
in vec3 vP,vS,vN; in vec4 vT; flat in float vid;
layout(location=0) out vec4 oP; layout(location=1) out vec4 oS; layout(location=2) out vec4 oN; layout(location=3) out vec4 oT;
void main(){ oP=vec4(vP,vid+1.); oS=vec4(normalize(vS),0.); oN=vec4(vN,1.); oT=vT; }"""

COMMON = """#version 430
layout(local_size_x=8,local_size_y=8) in;
struct Node{ vec4 a; vec4 b; };
layout(std430,binding=0) readonly buffer B0{ Node nodes[]; };
layout(std430,binding=1) readonly buffer B1{ vec4 tp[]; };   // 每三角 3 个：位置，w = 部件号 / 遮蔽组位 / 空
layout(std430,binding=2) readonly buffer B2{ vec4 tn[]; };   // 法线，w = 自定义遮罩
layout(rgba32f,binding=0) uniform image2D iP; layout(rgba16f,binding=1) uniform image2D iS;
layout(rgba16f,binding=2) uniform image2D iN; layout(rgba16f,binding=3) uniform image2D iT;
layout(rgba32f,binding=4) uniform image2D iHP; layout(rgba16f,binding=5) uniform image2D iHN;
layout(rgba16f,binding=6) uniform image2D iAO;
bool tri(vec3 o,vec3 d,int t,out float h,out vec2 bc){ vec3 a=tp[t*3].xyz,e1=tp[t*3+1].xyz-a,e2=tp[t*3+2].xyz-a,p=cross(d,e2); float det=dot(e1,p);
  if(abs(det)<1e-14) return false; float inv=1./det; vec3 s=o-a; float u=dot(s,p)*inv; if(u<-1e-5||u>1.00001) return false;
  vec3 q=cross(s,e1); float v=dot(d,q)*inv; if(v<-1e-5||u+v>1.00001) return false; h=dot(e2,q)*inv; bc=vec2(u,v); return true; }
bool box(vec3 o,vec3 inv,int n,float tm){ vec3 a=(nodes[n].a.xyz-o)*inv,b=(nodes[n].b.xyz-o)*inv; vec3 l=min(a,b),h=max(a,b);
  return max(max(l.x,l.y),max(l.z,0.))<=min(min(h.x,h.y),min(h.z,tm)); }
"""
PROJECT = COMMON + """
uniform float cage; uniform int rows;
void main(){ ivec2 q=ivec2(gl_GlobalInvocationID.xy); vec4 P=imageLoad(iP,q); if(P.w<.5){ imageStore(iHP,q,vec4(0)); return; }
  vec4 S=imageLoad(iS,q); vec3 d=-S.xyz; float best=1e9; int bt=-1; vec2 bb; float unit=P.w-1.;
  vec3 o=P.xyz-d*cage, inv=1./(d+vec3(1e-9)); int st[48]; int sp=0; st[sp++]=0;
  while(sp>0){ int n=st[--sp]; if(!box(o,inv,n,2.*cage)) continue; int c=int(nodes[n].b.w), a=int(nodes[n].a.w);
    if(c==0){ st[sp++]=a; st[sp++]=a+1; } else for(int t=a;t<a+c;t++){ if(tp[t*3].w!=unit) continue; float h; vec2 bc;
      if(tri(o,d,t,h,bc)&&h>0.&&h<2.*cage){ float k=abs(h-cage); if(k<best){ vec3 n0=mat3(tn[t*3].xyz,tn[t*3+1].xyz,tn[t*3+2].xyz)*vec3(1.-bc.x-bc.y,bc.x,bc.y); if(dot(n0,d)<.1){ best=k; bt=t; bb=bc; } } } } }
  vec3 HP=P.xyz,HN=normalize(imageLoad(iN,q).xyz); float own=0.;
  if(bt>=0){ vec3 w=vec3(1.-bb.x-bb.y,bb); HP=tp[bt*3].xyz*w.x+tp[bt*3+1].xyz*w.y+tp[bt*3+2].xyz*w.z; HN=normalize(tn[bt*3].xyz*w.x+tn[bt*3+1].xyz*w.y+tn[bt*3+2].xyz*w.z); own=dot(w,vec3(tn[bt*3].w,tn[bt*3+1].w,tn[bt*3+2].w)); }
  imageStore(iHP,q,vec4(HP,own)); imageStore(iHN,q,vec4(HN,bt>=0?1.:-1.)); }"""
AO = COMMON + """
uniform int y0; uniform float reach; uniform float micro; uniform float deep; uniform int spp;
layout(std430,binding=3) readonly buffer B3{ int gmask[]; };
float trace(vec3 o,vec3 d,float tm,int g){ vec3 inv=1./(d+vec3(1e-9)); int st[48]; int sp=0; st[sp++]=0; float r=tm;
  while(sp>0){ int n=st[--sp]; if(!box(o,inv,n,r)) continue; int c=int(nodes[n].b.w), a=int(nodes[n].a.w);
    if(c==0){ st[sp++]=a; st[sp++]=a+1; } else for(int t=a;t<a+c;t++){ if((int(tp[t*3+1].w)&g)==0) continue; float h; vec2 bc; if(tri(o,d,t,h,bc)&&h>1e-5&&h<r) r=h; } }
  return r; }
bool blocked(vec3 o,vec3 d,float tm,int g){ vec3 inv=1./(d+vec3(1e-9)); int st[48]; int sp=0; st[sp++]=0;      // 只问有没有挡住，打中就停
  while(sp>0){ int n=st[--sp]; if(!box(o,inv,n,tm)) continue; int c=int(nodes[n].b.w), a=int(nodes[n].a.w);
    if(c==0){ st[sp++]=a; st[sp++]=a+1; } else for(int t=a;t<a+c;t++){ if((int(tp[t*3+1].w)&g)==0) continue; float h; vec2 bc; if(tri(o,d,t,h,bc)&&h>1e-5&&h<tm) return true; } }
  return false; }
// 沿这个方向先碰到的是不是别的料的里侧：是就说明这一点埋在那块料里
bool inside(vec3 o,vec3 d,float tm,int g){ vec3 inv=1./(d+vec3(1e-9)); int st[48]; int sp=0; st[sp++]=0; float r=tm; int hit=-1;
  while(sp>0){ int n=st[--sp]; if(!box(o,inv,n,r)) continue; int c=int(nodes[n].b.w), a=int(nodes[n].a.w);
    if(c==0){ st[sp++]=a; st[sp++]=a+1; } else for(int t=a;t<a+c;t++){ if((int(tp[t*3+1].w)&g)==0) continue; float h; vec2 bc; if(tri(o,d,t,h,bc)&&h>1e-5&&h<r){ r=h; hit=t; } } }
  return hit>=0&&dot(tn[hit*3].xyz+tn[hit*3+1].xyz+tn[hit*3+2].xyz,d)>0.; }
float vdc(uint b){ return float(bitfieldReverse(b))*2.3283064365386963e-10; }
// 遮罩只要半幅，所以 2x2 格算一次，写给四个点
void main(){ ivec2 o=ivec2(gl_GlobalInvocationID.xy)*2+ivec2(0,y0), q=o; if(q.y>=imageSize(iHP).y) return;
  for(int i=0;i<4;i++){ q=o+ivec2(i&1,i>>1); if(imageLoad(iP,q).w>.5) break; } vec4 H=imageLoad(iHP,q); vec4 P=imageLoad(iP,q); if(P.w<.5) return;
  vec3 N=imageLoad(iHN,q).xyz; int g=gmask[int(P.w-1.)];
  vec3 t=normalize(abs(N.y)<.9?cross(N,vec3(0,1,0)):cross(N,vec3(1,0,0))),b=cross(N,t);
  float rot=fract(52.9829189*fract(.06711056*float((o.x>>1)&63)+.00583715*float((o.y>>1)&63)));
  float ao=0.,cav=0.,thick=0.;
  for(int i=0;i<spp;i++){ float u=(float(i)+.5)/float(spp),v=fract(vdc(uint(i))+rot); float r=sqrt(u),ph=6.2831853*v; vec3 l=vec3(r*cos(ph),r*sin(ph),sqrt(1.-u)); vec3 d=t*l.x+b*l.y+N*l.z;
    float h=trace(H.xyz+N*4e-4,d,micro,g); if(h>=micro) h=blocked(H.xyz+N*4e-4,d,reach,g)?micro:reach; ao+=h<reach?0.:1.; cav+=1.-min(1.,h/micro); thick+=trace(H.xyz-N*4e-4,t*l.x+b*l.y-N*l.z,deep,g)/deep; }
  float n=1./float(spp), bury=0.;
  if(ao*n<.04) for(int i=0;i<16;i++){ float u=(float(i)+.5)/16.,r=sqrt(u),ph=6.2831853*fract(vdc(uint(i))+rot); if(inside(H.xyz+N*4e-4,normalize(t*r*cos(ph)+b*r*sin(ph)+N*sqrt(1.-u)),reach,g)) bury+=1./16.; }
  for(int i=0;i<4;i++) imageStore(iAO,o+ivec2(i&1,i>>1),vec4(ao*n,clamp(cav*n*1.6,0.,1.),clamp(1.4*(1.-thick*n),0.,1.),bury)); }"""
PACK = COMMON + """
layout(std430,binding=5) writeonly buffer B5{ uint outv[]; };
uint pk(vec4 c){ return packUnorm4x8(clamp(c,0.,1.)); }
// 平均曲率（1/米，外凸为正）：法线沿表面转得多快。邻点要在同一个部件上、离得不远
float bendAlong(ivec2 q,ivec2 d,vec3 p,vec3 n,float unit,inout float w){ float s=0.,k=0.; for(int g=-1;g<2;g+=2){ ivec2 r=q+d*g; if(any(lessThan(r,ivec2(0)))||any(greaterThanEqual(r,imageSize(iP)))) continue;
    if(imageLoad(iP,r).w!=unit) continue; vec3 dp=imageLoad(iHP,r).xyz-p; float l=dot(dp,dp); if(l<1e-10||l>4e-3) continue; s+=dot(normalize(imageLoad(iHN,r).xyz)-n,dp)/l; k+=1.; }
  if(k>0.) w+=1.; return k>0.?s/k:0.; }
void main(){ ivec2 q=ivec2(gl_GlobalInvocationID.xy); int i=(q.y*imageSize(iP).x+q.x)*2; vec4 P=imageLoad(iP,q); if(P.w<.5){ outv[i]=0u; outv[i+1]=0u; return; }
  vec4 A=imageLoad(iAO,q); vec3 p=imageLoad(iHP,q).xyz, hn=normalize(imageLoad(iHN,q).xyz); float w=0.;
  float k=bendAlong(q,ivec2(2,0),p,hn,P.w,w)+bendAlong(q,ivec2(0,2),p,hn,P.w,w); k=w>0.?k/w:0.;
  vec3 N=normalize(imageLoad(iN,q).xyz); vec4 T4=imageLoad(iT,q); vec3 T=normalize(T4.xyz-N*dot(N,T4.xyz)),B=cross(N,T)*T4.w;
  outv[i]=pk(vec4(normalize(vec3(dot(hn,T),dot(hn,B),max(.05,dot(hn,N))))*.5+.5,1.));
  outv[i+1]=pk(vec4(min(.5+.5*clamp(k*.02,-1.,1.),.5-.5*A.y+step(A.y,.02)),A.x,A.z,A.w>.6?.5:1.)); }"""      # 两块料相接的缝，曲率看不出来，用射线补


class Baker:
    def __init__(self):
        self.ctx = moderngl.create_standalone_context(require=430)
        self.raster = self.ctx.program(vertex_shader=RASTER_VS, fragment_shader=RASTER_FS)
        self.project = self.ctx.compute_shader(PROJECT)
        self.ao = self.ctx.compute_shader(AO)
        self.pack = self.ctx.compute_shader(PACK)

    def bake(self, los, hi, groups, res=2048, ss=2, tile=2048, spp=64, cage=0.03, micro=0.018):
        """los: 贴图套名 -> dict(P,S,N,T,uv,unit) 逐角展开；hi: dict(tri (n,3,3), nrm, unit, group 位)；groups: 每个部件接收哪些遮蔽组。
        返回 套名 -> (法线图, 半幅遮罩底图, 半幅位置和部件号, 半幅自定义遮罩, 半幅覆盖)；先按 ss 倍烘，再缩回 res。
        遮罩底图：R 曲率，G 遮蔽，B 薄度，A 有没有内容（一半表示埋在别的料里）。"""
        ctx = self.ctx
        nodes, order = bvh.build(hi["tri"])
        tp = np.zeros((len(order), 3, 4), "f4"); tn = np.zeros_like(tp)
        tp[:, :, :3] = hi["tri"][order]; tn[:, :, :3] = hi["nrm"][order]; tn[:, :, 3] = hi["own"][order]
        tp[:, 0, 3] = hi["unit"][order]; tp[:, 1, 3] = hi["group"][order];
        bufs = [ctx.buffer(nodes.astype("f4").tobytes()), ctx.buffer(tp.tobytes()), ctx.buffer(tn.tobytes()), ctx.buffer(np.array(groups, "i4").tobytes())]
        for i, b in enumerate(bufs):
            b.bind_to_storage_buffer(i)
        R = res * ss; tile = min(tile, R); n = R // tile; g = tile // 8
        tex = [ctx.texture((tile, tile), 4, dtype=d) for d in ("f4", "f2", "f2", "f2", "f4", "f2", "f2")]
        fbo = ctx.framebuffer(tex[:4]); out = ctx.buffer(reserve=tile * tile * 8); maps = {}; miss = tot = 0
        self.project["cage"].value = cage; self.ao["reach"].value = REACH; self.ao["deep"].value = THICK; self.ao["micro"].value = micro; self.ao["spp"].value = spp
        for name, lo in los.items():
            vdat = np.concatenate([lo["P"], lo["S"], lo["N"], lo["T"], lo["uv"], lo["unit"][:, None]], 1).astype("f4")
            vbo = ctx.buffer(vdat.tobytes()); vao = ctx.vertex_array(self.raster, [(vbo, "3f 3f 3f 4f 2f 1f", "P", "S", "N", "T", "uv", "id")])
            full = [np.zeros((R, R, 4), np.uint8) for _ in range(2)]; k = 2 * ss; h = R // k; t2 = tile // k; pos = np.zeros((h, h, 4), "f4"); own = np.zeros((h, h), "f4");
            for ty in range(n):
                for tx in range(n):
                    fbo.use(); ctx.disable(moderngl.CULL_FACE | moderngl.DEPTH_TEST); fbo.clear(); self.raster["tile"].value = (tx, ty, n, 0); vao.render()
                    for i, t in enumerate(tex):
                        t.bind_to_image(i, True, True)
                    self.project.run(g, g); ctx.finish()
                    for y in range(0, tile, 128):          # 分条提交，不把显卡占死
                        self.ao["y0"].value = y; self.ao.run(g // 2, 8); ctx.finish()
                    out.bind_to_storage_buffer(5); self.pack.run(g, g); ctx.finish()
                    a = np.frombuffer(out.read(), np.uint8).reshape(tile, tile, 2, 4)
                    for j in range(2):
                        full[j][ty * tile:(ty + 1) * tile, tx * tile:(tx + 1) * tile] = a[:, :, j]
                    hn = np.frombuffer(tex[5].read(), "f2").reshape(-1, 4)[:, 3]; P = np.frombuffer(tex[0].read(), "f4").reshape(tile, tile, 4); cov = P[:, :, 3].reshape(-1) > 0.5
                    HP = np.frombuffer(tex[4].read(), "f4").reshape(tile, tile, 4); at = np.s_[ty * t2:(ty + 1) * t2, tx * t2:(tx + 1) * t2]
                    # 每格挑一个有内容的点代表位置
                    B = lambda x: x[:t2 * k, :t2 * k].reshape(t2, k, t2, k, -1).swapaxes(1, 2).reshape(t2, t2, k * k, -1)
                    w = B(P[:, :, 3:])[..., 0]; pick = w.argmax(2)[..., None, None]; hp = np.take_along_axis(B(HP), pick, 2)[:, :, 0]; pos[at] = np.concatenate([hp[..., :3], np.take_along_axis(w, pick[..., 0], 2)], 2); own[at] = hp[..., 3]
                    miss += int((hn[cov] < 0).sum()); tot += int(cov.sum())
            vao.release(); vbo.release(); cover = full[1][:, :, 3] > 0; full = [dilate(full[0], cover), fill_buried(full[1], cover)]; fit = lambda im, n: im if im.shape[0] == n else cv2.resize(im, (n, n), interpolation=cv2.INTER_AREA)
            maps[name] = (fit(full[0], res), fit(full[1], h), pos, own, pos[:, :, 3] > 0.5)
        for o in bufs + tex + [fbo, out]:
            o.release()
        return maps, {"miss": miss / max(1, tot)}


def fill_buried(base, cover, rim=12):
    """埋在铆钉、压条里的板面本来是全黑的，减面和 mip 会把它露出来或渗出一圈黑。曲率和遮蔽改取最近的露在外面的点；真正的深缝、内腔不动。
    紧贴铆钉根的一圈也是黑的，不拿它当来源：再走 rim 个像素以内有不黑的点，就取那个。"""
    out = dilate(base, cover); seen = base[:, :, 3] > 200; lit = seen & (base[:, :, 1] >= 8); bury = cover & ~seen
    if not (bury.any() and lit.any()):
        return out
    far = lambda m: cv2.distanceTransform(np.where(m, 0, 255).astype(np.uint8), cv2.DIST_L2, 3)
    foot = seen & ~lit & (far(bury) <= rim / 2); fill = bury | foot | ~cover; near = far(lit) - far(seen) <= rim
    a, b = dilate(base[:, :, :2], seen), dilate(base[:, :, :2], lit)
    out[:, :, :2] = np.where((fill & near)[..., None], b, np.where((bury | ~cover)[..., None], a, base[:, :, :2]))
    return out


def dilate(img, cover):
    """岛外填成最近的岛内颜色，免得 mip 里渗黑边。"""
    if not cover.any():
        return img
    src = np.where(cover, 0, 255).astype(np.uint8)
    _, lab = cv2.distanceTransformWithLabels(src, cv2.DIST_L2, 3, labelType=cv2.DIST_LABEL_PIXEL)
    ys, xs = np.nonzero(cover); lut = np.zeros((lab.max() + 1, img.shape[2]), img.dtype)
    lut[lab[ys, xs]] = img[ys, xs]
    return lut[lab]
