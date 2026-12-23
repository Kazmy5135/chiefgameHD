// 只给本地预览用（src/review/viewer.py）：审形体时有个大概的颜色。真正的材质在引擎的 src/plugins/materials，调颜色去那边。
// 输入都在资产静止姿势的空间里：P 米，N 法线，ao 遮蔽，cav 凹处 0-1，edge 凸棱 0-1，thin 薄处 0-1。编号见 pipeline/surface.py。

float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float vn(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(h13(i),h13(i+vec3(1,0,0)),f.x),mix(h13(i+vec3(0,1,0)),h13(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h13(i+vec3(0,0,1)),h13(i+vec3(1,0,1)),f.x),mix(h13(i+vec3(0,1,1)),h13(i+vec3(1,1,1)),f.x),f.y),f.z); }
const mat3 RM=mat3(0.,.8,.6,-.8,.36,-.48,-.6,-.48,.64);
float fbm(vec3 p,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*vn(p); p=RM*p*2.03+7.1; a*=.5; } return s; }
// x = 到最近种子的距离，y = 次近减最近，z = 种子随机数
vec3 worley(vec3 p){ vec3 i=floor(p),f=fract(p); float a=9.,b=9.,id=0.;
  for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){ vec3 g=vec3(x,y,z),r=h33(i+g); float d=length(g+r-f); if(d<a){b=a;a=d;id=r.x;} else if(d<b) b=d; }
  return vec3(a,b-a,id); }
float ss(float a,float b,float x){ return smoothstep(a,b,x); }
// 稀疏的坑：f 频率，k 出现比例，r 半径（格子单位）
float pits(vec3 p,float f,float k,float r){ vec3 w=worley(p*f); return w.z<k ? 1.-ss(r*.35,r,w.x) : 0.; }
vec3 srgb(int c){ vec3 v=vec3((c>>16)&255,(c>>8)&255,c&255)/255.; return pow(v,vec3(2.2)); }

float matHeight(int m, vec3 p){
  if(m==1||m==28){ // 铸铁、舱门铁板：翻砂的橘皮、砂眼、几处剥落
    float o=(fbm(p*22.,3)-.45)*.0042 + (fbm(p*95.,3)-.45)*.0013;
    float flake=ss(.60,.64,fbm(p*7.+3.,4));
    return o - pits(p,26.,.30,.42)*.0022 - pits(p,70.,.4,.45)*.0008 - flake*.0011*(.6+.8*vn(p*60.));
  }
  if(m==2){ // 赤铜板：手工锤过的缓波，少量磕痕
    return (fbm(p*vec3(5.,3.,5.),2)-.45)*.0050 + (vn(p*18.)-.5)*.0011 + (fbm(p*110.,2)-.4)*.00022 - pits(p,9.,.22,.16)*.0014;
  }
  if(m==3) return (vn(p*30.)-.5)*.0004 + (fbm(p*140.,2)-.4)*.00012;
  if(m==4){ // 角质：一圈圈生长纹，加细颗粒
    vec3 q=p+.03*vec3(vn(p*9.),vn(p*9.+5.),vn(p*9.+9.));
    float g=abs(fract(q.y*19.+fbm(p*5.,3)*2.6)-.5)*2.;
    return -pow(g,9.)*.0005*ss(.35,.6,vn(p*6.)) + (fbm(p*30.,4)-.45)*.0046 + (vn(p*190.)-.5)*.0004 - pits(p,34.,.25,.4)*.0014;
  }
  if(m==30) return (fbm(p*vec3(34.,3.,34.),3)-.45)*.0010 + (fbm(p*30.,3)-.45)*.0012;      // 紫褐角质：顺着长向的纤维
  if(m==5) return (fbm(p*38.,3)-.45)*.0050 - pow(1.-worley(p*vec3(26.,60.,26.)).y,6.)*.0012;
  if(m==6){ vec3 w=worley(p*vec3(30.,55.,30.)+fbm(p*20.,2)); return w.y*.0016 + (fbm(p*24.,3)-.45)*.0045 + pits(p,18.,.2,.4)*.0016; }
  if(m==8) return (fbm(p*40.,3)-.45)*.0012 - ss(.55,.6,fbm(p*11.,4))*.0005;
  if(m==9) return (fbm(p*26.,3)-.45)*.0045 + (1.-worley(p*24.).x)*.0030;
  return 0.;
}

struct Surf{ vec3 alb; float rough; float metal; };
Surf matSurface(int m, vec3 p, vec3 N, float ao, float cav, float edge, float thin){
  Surf s; float big=fbm(p*2.3,4), mid=fbm(p*9.,4), fine=fbm(p*60.,3);
  float up=N.y; vec3 rk=vec3(p.x*17.,p.y*1.6,p.z*17.); float drip=fbm(rk+vec3(0.,big*2.,0.),4);
  if(m==1||m==28){
    vec3 iron=mix(srgb(0x302F31),srgb(0x54565C),ss(.25,.72,mid*.4+big*.35+fine*.25));       // 近黑到带蓝的灰
    iron=mix(iron,srgb(0x4A4038),.30*ss(.5,.75,fine)); if(m==28) iron=mix(iron,srgb(0x84888A),.55);      // 铁板：灰一点亮一点
    float pit=pits(p,26.,.30,.5), flake=ss(.60,.65,fbm(p*7.+3.,4));
    float streak=ss(.45,.66,drip*.6+big*.4);
    float rust=clamp(cav*1.5*ss(.22,.52,mid*.6+fine*.4) + streak*.55*ss(.3,.6,fine) + flake*.40*ss(.35,.6,big) + pit*.25*ss(.4,.7,big) + edge*.85*ss(.36,.56,mid*.6+fine*.4),0.,1.);
    vec3 rc=mix(srgb(0x35201A),srgb(0x7E4527),ss(.32,.68,fine*.5+mid*.5));
    s.alb=mix(iron,rc,rust*.85); s.metal=mix(.88,.18,rust); s.rough=mix(.38+.32*ss(.35,.65,mid),.80,rust);
    float bare=ss(.45,.95,edge)*ss(.40,.62,fine*.4+mid*.6)*(1.-cav);                // 棱上磨出的亮铁
    s.alb=mix(s.alb,srgb(0x8E867D),bare*.8); s.rough=mix(s.rough,.34,bare); s.metal=mix(s.metal,1.,bare);
  } else if(m==2){
    vec3 cu=mix(srgb(0x7E5141),srgb(0x986A56),ss(.30,.70,big*.75+mid*.25));
    float patch_=ss(.52,.57,fbm(p*vec3(1.5,1.0,1.5)+11.,5));                         // 大块的旧氧化皮，边界清楚
    cu=mix(cu,srgb(0x584740),patch_*.30);
    float stain=ss(.50,.72,drip); cu=mix(cu,srgb(0x3E231B),stain*.30);                // 竖着的水渍
    float soot=clamp(cav*1.3,0.,1.); cu=mix(cu,srgb(0x1A0F0B),soot*.70);              // 铆钉周围一圈黑
    float ver=ss(.57,.68,big*.5+drip*.5)*ss(.42,.6,mid)*(.35+.65*cav); cu=mix(cu,srgb(0x5F7468),ver*.5);      // 少量铜绿
    s.metal=mix(.95,.35,max(max(ver*.8,soot*.7),patch_*.5)); s.rough=clamp(.33+.16*stain+.12*mid+.3*soot+.25*ver+.16*patch_,.3,.85);
    float bare=ss(.40,.85,edge)*ss(.34,.56,mid); s.alb=mix(cu,srgb(0xC98A66),bare*.7); s.rough=mix(s.rough,.28,bare);
  } else if(m==3){
    vec3 br=mix(srgb(0x6A4A20),srgb(0xA67C3C),ss(.3,.7,mid)); float g=clamp(cav*1.2+ss(.55,.75,drip)*.4,0.,1.);
    s.alb=mix(br,srgb(0x1C130A),g*.8); s.metal=1.-g*.5; s.rough=.28+.22*mid+.3*g;
    float bare=ss(.4,.9,edge); s.alb=mix(s.alb,srgb(0xD8B066),bare*.6); s.rough=mix(s.rough,.24,bare);
  } else if(m==4){
    vec3 a=mix(srgb(0x1D181A),srgb(0x382E2D),ss(.3,.7,mid*.6+big*.4)); a=mix(a,srgb(0x31353E),.80*ss(.36,.60,big));   // 焦褐到紫黑
    float g=abs(fract((p.y+.03*vn(p*9.))*19.+fbm(p*5.,3)*2.6)-.5)*2.; a*=1.-.15*pow(g,6.);
    float warm=clamp(edge*1.1*ss(.30,.55,mid) + ss(.50,.70,drip)*.45*ss(.4,.6,mid) + thin*thin*.18 + cav*.35*ss(.4,.6,mid) + .45*ss(.0,-.7,up)*ss(.25,.6,mid),0.,1.);   // 边沿、凹处透出烧过的橙褐
    a=mix(a,mix(srgb(0x5A2616),srgb(0x8A4524),fine),warm*.85); a=mix(a,srgb(0x0D0908),cav*.55);
    s.alb=a; s.metal=0.; s.rough=clamp(.38+.30*(mid-.35)+.18*cav+.12*warm,.30,.78);
  } else if(m==5){
    float v=ss(.80,.95,1.-worley(p*vec3(13.,27.,13.)+fbm(p*20.,2)).y); vec3 a=mix(srgb(0x1C0C0A),srgb(0x42201A),ss(.3,.7,mid));
    a=mix(a,srgb(0x8A5A4A),v*.18); s.alb=mix(a,srgb(0x1C0706),cav*.7); s.metal=0.; s.rough=.18+.2*mid;
  } else if(m==6){
    vec3 a=mix(srgb(0x9A8474),srgb(0xC4B0A0),ss(.3,.7,mid)); a=mix(a,srgb(0xA65F54),.55*ss(.45,.7,big)+.3*cav); a=mix(a,srgb(0x5A3A30),cav*.55);
    s.alb=a; s.metal=0.; s.rough=.42+.18*mid;
  } else if(m==7||m==29){ s.alb=mix(srgb(0xB4560F),srgb(0x3A1003),ss(.35,.65,fbm(p*55.,3))); s.metal=0.; s.rough=.08;
  } else if(m==8){
    float r=ss(.36,.6,mid*.5+drip*.5); s.alb=mix(srgb(0x55514A),mix(srgb(0x43261A),srgb(0x7A4527),fine),r); s.metal=mix(.6,.15,r); s.rough=mix(.6,.88,r);
  } else if(m==9){ vec3 a=mix(srgb(0xB98A3C),srgb(0xE0C07A),ss(.3,.7,mid)); s.alb=mix(a,srgb(0x6A3A1A),cav*.6); s.metal=0.; s.rough=.26+.15*mid;
  } else if(m==10){ s.alb=mix(srgb(0xFFE2B0),srgb(0xFFB04A),ss(.3,.7,mid)); s.metal=0.; s.rough=.5;
  } else if(m==11){ s.alb=mix(srgb(0xF2D9A8),srgb(0x5A4224),.7*ss(.45,.75,drip)+.3*cav); s.metal=0.; s.rough=.10+.25*mid;     // 熏黄的灯罩玻璃
  } else if(m==12){ float g=fbm(vec3(p.x*3.,p.y*3.,p.z*3.)*vec3(9.,1.,1.)+fine,4); s.alb=mix(srgb(0x231B15),srgb(0x666259),ss(.35,.75,g*.6+mid*.4)); s.alb=mix(s.alb,srgb(0x0E0B09),cav*.7+thin*.3); s.alb=mix(s.alb,srgb(0x8A8378),edge*.4); s.metal=0.; s.rough=.55+.2*mid;   // 浸了焦油的旧木
  } else if(m==13){ s.alb=mix(srgb(0x2A2E28),srgb(0x5C6058),ss(.3,.7,mid*.6+fine*.4)); s.alb=mix(s.alb,srgb(0x12140F),cav*.7); s.metal=0.; s.rough=.7;
  } else if(m==14){ s.alb=srgb(0x0C0A09); s.metal=0.; s.rough=.22;
  } else if(m==15){ s.alb=mix(srgb(0x1C1812),srgb(0x3A3226),mid); s.metal=0.; s.rough=.6;
  } else if(m==16){ s.alb=mix(srgb(0x3A2E20),srgb(0x6E5C42),fine); s.alb*=1.-.6*cav; s.metal=0.; s.rough=.85;
  } else if(m==17){ s.alb=mix(srgb(0x121214),srgb(0x6A4A38),edge*.6*ss(.4,.6,mid)); s.metal=.1; s.rough=.25+.2*mid;
  } else if(m==18){ s.alb=mix(srgb(0xFF7A38),srgb(0x5A1A0C),.6*ss(.45,.75,drip)+.3*cav); s.metal=0.; s.rough=.10+.25*mid;
  } else if(m==20){ s.alb=mix(srgb(0xB8A27A),srgb(0x5A3A20),clamp(cav+.4*ss(.5,.8,big),0.,1.)); s.metal=0.; s.rough=.25+.2*mid;
  } else if(m==21){ s.alb=mix(mix(srgb(0x3A2624),srgb(0x6A4A44),ss(.5,.9,mid)*.5+edge*.3),srgb(0x140A10),cav*.6); s.metal=0.; s.rough=.28+.12*mid;
  } else if(m==22){ s.alb=mix(srgb(0x4E1620),srgb(0x1C060C),cav*.5); s.metal=0.; s.rough=.14+.1*mid;
  } else if(m==23){ s.alb=mix(srgb(0xC9C4B8),srgb(0x4A4034),clamp(cav*.7+.3*ss(.6,.85,mid),0.,1.)); s.metal=0.; s.rough=.34+.12*mid;
  } else if(m==24){ s.alb=mix(srgb(0x15161A),srgb(0x6E6C68),clamp(edge*.7*ss(.35,.7,mid)+.12*fine,0.,1.)); s.alb*=1.-.6*cav; s.metal=0.; s.rough=.8;
  } else if(m==25){ s.alb=mix(srgb(0x2E3216),srgb(0x7A7238),ss(.3,.75,mid)); s.metal=0.; s.rough=.55;      // 水草
  } else if(m==26){ s.alb=mix(srgb(0x1E2A18),srgb(0x36402A),mid); s.metal=0.; s.rough=.05;                  // 漏斗里的深茶绿水面
  } else if(m==27){      // 铺地铁板：thin 是每块板的随机数，灰蓝和锈褐之间换
    float r=clamp(ss(.35,.75,mid*.5+big*.5)*.35+thin*.75+cav*.3,0.,1.); s.alb=mix(srgb(0x50555A),srgb(0x74503E),r)*(.85+.3*fine); s.metal=mix(.5,.15,r); s.rough=mix(.48,.75,r);
  } else if(m==32){ s.alb=mix(srgb(0xB98268),srgb(0x6E3022),.35*cav+.18*(mid-.45)); s.alb=mix(s.alb,srgb(0x38383A),.62*thin*(.6+.4*ss(.4,.6,fine))); s.metal=0.; s.rough=.42+.12*(mid-.45);      // 人皮：thin 是胡茬多浓
  } else if(m==33){ s.alb=mix(srgb(0x1C1613),srgb(0x4A3A30),.5*ss(.45,.75,fbm(p*vec3(260.,40.,260.),2))*(.3+edge)); s.metal=0.; s.rough=.5;
  } else if(m>=34&&m<=38){      // 衣服：thin 和凸棱是磨旧褪色的地方
    vec3 a=m==34?srgb(0x2C2D31):m==35?srgb(0xB4A88C):m==36?srgb(0x33342F):m==37?srgb(0x26272B):srgb(0x4A2C1E), f=m==34?srgb(0x54545A):m==35?srgb(0xCFC6AE):m==36?srgb(0x66604E):m==37?srgb(0x5A5450):srgb(0x8A5E42);
    float w=clamp(max(edge,thin)*1.1*ss(.3,.6,mid*.6+fine*.4),0.,1.); s.alb=mix(a*(.82+.36*mid),f,.5*w)*(1.-.55*cav); s.metal=0.; s.rough=m>=37?.45+.15*(mid-.4):.84;
  } else if(m==39){ s.alb=mix(srgb(0xDAD0C4),srgb(0xA88474),.5*cav+.3*ss(.5,.8,mid)); s.metal=0.; s.rough=.14+.1*mid;
  } else if(m==40){ s.alb=mix(srgb(0x6E6C6A),srgb(0x3A2C24),clamp(cav+.4*ss(.5,.75,drip),0.,1.)); s.metal=.95-.5*cav; s.rough=.26+.25*mid+.3*cav; float bare=ss(.4,.9,edge); s.alb=mix(s.alb,srgb(0xC6C6C4),.7*bare);
  } else if(m==31){ s.alb=srgb(0xBA9287)*(1.+.10*(fbm(p*vec3(260.,20.,260.),2)-.5)); s.metal=0.; s.rough=.3;      // 指甲：接近肉色，只有很淡的细纹
  } else if(m==30){      // 蟹腿：紫褐，顺着长向一丝丝深浅，磨过的边发灰白
    float g=fbm(p*vec3(42.,3.,42.),3); vec3 a=mix(srgb(0x24171B),srgb(0x553A3E),ss(.28,.68,g*.7+big*.3));
    a=mix(a,srgb(0x927A6C),clamp(edge*1.1*ss(.3,.6,mid)+thin*thin*.12,0.,1.)*.6); a=mix(a,srgb(0x120A0A),cav*.6);
    s.alb=a; s.metal=0.; s.rough=clamp(.42+.25*(mid-.35)+.15*cav,.32,.75);
  } else if(m==19){ s.alb=mix(srgb(0x0E0D0D),srgb(0x2A2624),mid); s.metal=0.; s.rough=.65;
  } else { s.alb=vec3(.4); s.metal=0.; s.rough=.6; }
  return s;
}

// 近景细节：贴图存不下的高频部分，按静止空间坐标现算。
// 返回 x 起伏（米），y 粗糙度增减，z 底色乘数。f 是一个像素盖住多少米，频率超出就淡掉，免得闪。
float fadeHi(float f,float freq){ return 1.-ss(.25,.7,f*freq); }
vec3 matDetail(int m, vec3 p, float f){
  float a=fadeHi(f,45.), b=fadeHi(f,160.), n1=a>0.?fbm(p*45.,3)-.45:0., n2=b>0.?fbm(p*160.,3)-.45:0.;
  if(m==1||m==28) return vec3(n1*.0016*a+n2*.0007*b-(a>0.?pits(p,55.,.35,.45)*.0010*a:0.), .22*n1*a+.16*n2*b, 1.+.35*n1*a+.25*n2*b);
  if(m==2||m==3){ float s=b>0.?fbm(vec3(p.x*240.,p.y*30.,p.z*240.),2)-.4:0.;                  // 擦痕加细麻点
    return vec3(n1*.0008*a+n2*.00022*b-(a>0.?pits(p,40.,.16,.3)*.0007*a:0.), .26*n1*a+.22*s*b, 1.+.28*n1*a+.12*s*b); }
  if(m==4||m==30) return vec3(n1*.0013*a+n2*.0006*b, .20*n1*a+.14*n2*b, 1.+.25*n1*a+.2*n2*b);
  if(m==5||m==6||m==9) return vec3(n1*.0016*a, .10*n1*a, 1.+.15*n1*a);
  if(m==8) return vec3(n1*.0008*a+n2*.0004*b, .2*n2*b, 1.+.4*n1*a);
  return vec3(0.,0.,1.);
}
