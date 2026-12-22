/* The simulated camera: lens -> motion -> exposure -> colour -> sensor. Every strength comes from CFG in game.js. */
window.POST={
vs:`varying vec2 vU;void main(){vU=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`,
// 1. LENS + DETAIL OVER TIME: the 3D picture is drawn a fraction of a pixel differently every frame; this pass bends it through the lens and collects those
// frames in a sharper, smoother picture. Old samples are moved along with the scene and thrown away where they no longer fit (that is what stops ghosting).
taa:`uniform sampler2D tS;uniform sampler2D tH;uniform vec2 uIn,uJ,uOut,uAsp,uTan;uniform vec4 uLens;uniform mat4 mInv,mPrev,mCar;uniform vec4 uK;varying vec2 vU;
// uK: kernel sharpness, longest memory in frames, 1 = forget everything, clip width when still
vec2 fwd(vec2 q){float t=length(q);return q*(t>1e-5?atan(t*uLens.y)/uLens.x/t:uLens.y/uLens.x);}
vec2 src(vec2 p){float r=length(p);return p*(r>1e-4?tan(r*uLens.x)/uLens.y/r:uLens.x/uLens.y);}
vec3 yc(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),(c.r-c.b)*.5,dot(c,vec3(-.25,.5,-.25)));}
vec3 rg(vec3 c){float t=c.x-c.z;return vec3(t+c.y,c.x+c.z,t-c.y);}
vec4 H(vec2 u){return texture2D(tH,u);}
vec4 hist(vec2 u){vec2 s=u*uOut,c=floor(s-.5)+.5,f=s-c;vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;vec2 a=(c-1.)/uOut,b=(c+w2/w12)/uOut,d=(c+2.)/uOut;
 vec4 r=H(vec2(b.x,a.y))*(w12.x*w0.y)+H(vec2(a.x,b.y))*(w0.x*w12.y)+H(b)*(w12.x*w12.y)+H(vec2(d.x,b.y))*(w3.x*w12.y)+H(vec2(b.x,d.y))*(w12.x*w3.y);float w=w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y;return max(r/w,0.);}
void main(){vec2 p=(vU*2.-1.)*uAsp,n=src(p)/uAsp,x=(n*.5+.5)*uIn+uJ;ivec2 b=ivec2(floor(x)),mx=ivec2(uIn)-1;
 vec3 s=vec3(0.),m1=s,m2=s;float W=0.,A=0.,cv=0.,k0=0.,c0=1.,c1=0.;
 for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){ivec2 q=b+ivec2(i,j);vec4 t=texelFetch(tS,clamp(q,ivec2(0),mx),0);vec2 d=vec2(q)+.5-x;float g=dot(d,d),w=exp(-g*uK.x);vec3 y=yc(min(t.rgb,vec3(4.)));s+=y*w;W+=w;float v=exp(-g*.55);m1+=y*v;m2+=y*y*v;k0+=v;A=max(A,t.a);float ct=clamp(t.a*.125,0.,1.);cv+=ct*w;c0=min(c0,ct);c1=max(c1,ct);}
 s/=max(W,1e-5);cv/=max(W,1e-5);m1/=k0;vec3 sd=sqrt(max(m2/k0-m1*m1,0.));
 // where was this point one frame ago?
 bool isCar=A>=4.;float iz=isCar?(A>=8.05?A-8.:.4):A;float z=1./max(iz,.0005);vec4 wp=mInv*vec4(n*uTan*z,-z,1.);vec4 c=isCar?mCar*wp:mPrev*wp;
 vec2 hu=vec2(-1.);if(c.w>.02)hu=fwd(c.xy/c.w*uAsp)/uAsp*.5+.5;
 float sp=length((hu-vU)*uOut),mv=smoothstep(.15,3.,sp);float hw=0.,hc=cv;vec3 h=s;
 if(uK.z<.5&&hu.x>0.&&hu.y>0.&&hu.x<1.&&hu.y<1.){vec4 q=hist(hu);h=yc(q.rgb);hc=min(q.a,1.);hw=mix(uK.y,uK.y*.45,mv);
  vec3 e=sd*mix(uK.w,1.15,mv)+.004;vec3 dl=h-m1,r=abs(dl)/e;float o=max(r.x,max(r.y,r.z));if(o>1.){h=m1+dl/o;hw*=mix(1.,.3,smoothstep(1.2,4.,o));}
  // the car has just uncovered this spot (or just arrived on it): the old picture here is of something else
  hw*=1.-smoothstep(.04,.30,max(hc-c1,c0-hc));hc=clamp(hc,c0,c1);}
 float w=clamp(W,.02,1.);vec3 o=max(rg((h*hw+s*w)/(hw+w)),0.);if(any(isnan(o)))o=max(rg(m1),0.);if(any(isnan(o)))o=vec3(0.);
 gl_FragColor=vec4(o,clamp((hc*hw+cv*w)/(hw+w),0.,1.));}`,
// 2. MOTION + LENS EDGE: blur along the true path of each pixel during the shutter time with row-by-row readout; soft, smeared, fringed outer zone; water beads
motion:`uniform sampler2D tS;uniform sampler2D tM;uniform sampler2D tDirt;uniform vec2 uAsp;uniform vec4 uLens;uniform vec4 uEdge;uniform float uDrops;uniform mat4 mInv;uniform mat4 mPrev;uniform vec2 uTan;uniform float uShut;uniform float uRoll;uniform vec2 uPx;uniform vec2 uIn;uniform float uN;uniform float uFr;varying vec2 vU;
// uEdge: zone start, smear, fringe
vec2 fwd(vec2 q){float t=length(q);return q*(t>1e-5?atan(t*uLens.y)/uLens.x/t:uLens.y/uLens.x);}
vec2 src(vec2 p){float r=length(p);return p*(r>1e-4?tan(r*uLens.x)/uLens.y/r:uLens.x/uLens.y);}
vec4 I(vec2 u){vec4 c=texture2D(tS,clamp(u,vec2(.0015),vec2(.9985)));float m=max(c.r,max(c.g,c.b));c.rgb=min(c.rgb/max(1.-m*.25,.012),vec3(80.));return c;}
void main(){vec4 dr=texture2D(tDirt,vU);vec2 p=(vU*2.-1.)*uAsp+(dr.xy-.5)*uDrops*.16;vec2 u0=p/uAsp*.5+.5;vec2 n0=src(p)/uAsp;
 ivec2 q0=ivec2((n0*.5+.5)*uIn),mx=ivec2(uIn)-1;float iz=texelFetch(tM,clamp(q0,ivec2(0),mx),0).a;vec2 vel=vec2(0.);
 if(iz>=1.5)for(int i=0;i<8;i++){ivec2 o=(i<4?1:3)*ivec2((i&1)*2-1,(i&2)-1);float a=texelFetch(tM,clamp(q0+o,ivec2(0),mx),0).a;if(a<1.5){iz=a;break;}} // at the car's outline: the road behind it
 bool cr=iz>=1.5;
 if(!cr){float z=1./max(iz,.0005);vec4 w=mPrev*(mInv*vec4(n0*uTan*z,-z,1.));if(w.w>.05)vel=u0-(fwd(w.xy/w.w*uAsp)/uAsp*.5+.5);}
 vel=clamp(vel,vec2(-.2),vec2(.2));vec2 b=vel*uShut,sh=cr?vec2(0.):vel*(vU.y-.5)*uRoll;float L=length(b/uPx);
 float r=length(p),e=smoothstep(uEdge.x,1.02,r);vec2 d=p/max(r,1e-4),tn=vec2(-d.y,d.x);float bl=dr.z*uDrops*.02,ez=max(smoothstep(0.,.12,e),smoothstep(.02,.3,dr.z*uDrops));
 float n=fract(52.9829189*fract(dot(gl_FragCoord.xy+uFr*5.588,vec2(.06711056,.00583715))));
 vec4 c0=I(u0+sh*(1.-texture2D(tS,u0).a));float car=smoothstep(.08,.92,c0.a);
 if((L<.6||car>.99)&&ez<.004){gl_FragColor=vec4(c0.rgb,1.);return;}
 float sm=e*uEdge.y,fr=e*uEdge.z;vec3 s=vec3(0.),W=vec3(0.);
 for(int i=0;i<TAPS;i++){if(float(i)>=uN)break;float f=(float(i)+n)/uN,a=f*2.-1.,f2=fract(f*3.618+n*.37);float tw=(float(i&1)*2.-1.)*sm*.42*(1.-abs(a)*.4);
  vec3 k=mix(vec3(1.),max(vec3(1.-smoothstep(.45,1.,f),1.-abs(a)*.8,smoothstep(.0,.55,f)),0.),ez);
  vec4 t=I(u0+sh+b*((ez>.004?f2:f)-.5)+(d*(a*(sm+fr))+tn*(tw+a*bl))/uAsp*.5);float g=1.-min(t.a*1.15,1.);k*=mix(g*g+1e-4,1.,ez);s+=t.rgb*k;W+=k;}
 vec3 o=W.g>.01?s/max(W,vec3(1e-4)):c0.rgb;gl_FragColor=vec4(mix(o,c0.rgb,car*(1.-ez)),1.);}`,
down:`uniform sampler2D tS;uniform vec2 uPx;uniform float uTh;varying vec2 vU;void main(){vec3 s=vec3(0.);
 vec3 a=texture2D(tS,vU+uPx*vec2(-1.,-1.)).rgb,b=texture2D(tS,vU+uPx*vec2(1.,-1.)).rgb,c=texture2D(tS,vU+uPx*vec2(-1.,1.)).rgb,d=texture2D(tS,vU+uPx*vec2(1.,1.)).rgb,e=texture2D(tS,vU).rgb;
 if(uTh>0.){a=min(a,vec3(uTh));b=min(b,vec3(uTh));c=min(c,vec3(uTh));d=min(d,vec3(uTh));e=min(e,vec3(uTh));}
 s=(a+b+c+d)*.19+e*.24;gl_FragColor=vec4(s,1.);}`,
up:`uniform sampler2D tS;uniform sampler2D tB;uniform vec2 uPx;uniform float uW;varying vec2 vU;void main(){vec3 s=vec3(0.);
 s+=texture2D(tB,vU+uPx*vec2(-1.,0.)).rgb*2.+texture2D(tB,vU+uPx*vec2(1.,0.)).rgb*2.+texture2D(tB,vU+uPx*vec2(0.,1.)).rgb*2.+texture2D(tB,vU+uPx*vec2(0.,-1.)).rgb*2.;
 s+=texture2D(tB,vU+uPx).rgb+texture2D(tB,vU-uPx).rgb+texture2D(tB,vU+uPx*vec2(1.,-1.)).rgb+texture2D(tB,vU+uPx*vec2(-1.,1.)).rgb+texture2D(tB,vU).rgb*4.;
 gl_FragColor=vec4(mix(texture2D(tS,vU).rgb,s/16.,uW),1.);}`,
// 3. EXPOSURE: centre-weighted meter, adapts over 1-2 s
meter:`uniform sampler2D tS;varying vec2 vU;void main(){float s=0.,w=0.;vec3 col=vec3(0.);for(int y=0;y<12;y++)for(int x=0;x<16;x++){vec2 u=(vec2(float(x),float(y))+.5)/vec2(16.,12.);vec3 c=texture2D(tS,u).rgb;float l=dot(c,vec3(.2126,.7152,.0722));vec2 d=(u-vec2(.5,.46))*vec2(1.5,1.9);float k=exp(-dot(d,d)*1.6)+.12;s+=log2(max(l,1e-4))*k;col+=c/(l+.02)*k;w+=k;}
 gl_FragColor=vec4(s/w,col/w);}`,
adapt:`uniform sampler2D tM;uniform sampler2D tP;uniform vec4 uK;varying vec2 vU;void main(){vec4 m=texture2D(tM,vec2(.5)),p=texture2D(tP,vec2(.5));float k=m.x>p.x?uK.x:uK.y;if(uK.z>.5)gl_FragColor=m;else gl_FragColor=vec4(mix(p.x,m.x,k),mix(p.yzw,m.yzw,uK.w));}`,
// 4 + 5. COLOUR and SENSOR
// 6. OPTIONAL FILTER: the finished picture as a police body camera or dashcam would have recorded it (key C, off by default)
cam:`uniform sampler2D tS;uniform vec2 uTS,uOut;uniform float uT;uniform vec4 uA,uB,uC;uniform vec3 uLo,uHi,uSky;varying vec2 vU;
// uA: smear, edge halo, colour bleed, scan lines   uB: saturation, contrast, gamma, noise   uC: line jitter, edge softness, corner shade, highlight clip
float L(vec3 c){return dot(c,vec3(.299,.587,.114));}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 T(vec2 u){return texture2D(tS,u).rgb;}
void main(){vec2 e=1./uTS,u=vU;float row=floor(vU.y*uTS.y),t=floor(uT*30.);u.x+=(h2(vec2(row,t))-.5)*uC.x*e.x;
 vec2 p=vU*2.-1.;float r=length(p*vec2(.82,.72)),far=smoothstep(.55,1.1,r)*uC.y;
 // noise reduction of a cheap camera chip: flat areas melt together, strong edges stay
 vec3 m=T(u),s=m,b=vec3(0.);float w=1.,lm=L(m),R=uA.x*(1.+far*1.6);
 for(int i=0;i<8;i++){float a=float(i)*.7854+.39;vec2 o=vec2(cos(a),sin(a))*(i%2==0?R:R*1.9)*e;vec3 c=T(u+o);b+=c;float k=exp(-abs(L(c)-lm)*mix(16.,3.,far));s+=c*k;w+=k;}
 s/=w;b*=.125;float y=L(s)+clamp(L(s)-L(b),-.09,.09)*uA.y;
 // colour is recorded far more coarsely than brightness and trails to the side
 vec3 c=vec3(0.);for(int i=-2;i<3;i++)c+=T(vU+vec2(float(i)*1.5+.8,float(i&1)*1.2)*uA.z*e);c*=.2;vec3 ch=(c-L(c))*uB.x;
 y=pow(clamp(y,0.,1.),uB.z);y=(y-.5)*uB.y+.5;y=min(y*uC.w,1.);
 vec3 o=y+ch*(1.-smoothstep(.86,1.,y)*.7);o=mix(uLo,uHi,clamp(o,0.,1.));o+=uSky*smoothstep(.42,.80,y)*(1.-smoothstep(.95,1.,y));
 o*=1.-uA.w*(.5+.5*cos(vU.y*uTS.y*6.2832));o*=1.-uC.z*smoothstep(.55,1.25,r);
 vec2 np=floor(vU*uTS*.85);o+=(h2(np+t*13.7)-.5)*uB.w*(1.3-y);
 gl_FragColor=vec4(clamp(o,0.,1.),1.);}`,
final:`uniform sampler2D tS;uniform sampler2D tB;uniform sampler2D tH;uniform sampler2D tE;uniform sampler2D tDirt;uniform sampler2D tNoise;uniform vec2 uAsp,uPx,uOut,uTS;uniform float uT;
uniform vec4 uExp;   // key, min EV, max EV, white point
uniform vec4 uTone;  // glow, halation, crush, saturation
uniform vec4 uCol;   // warm highlights, cool shadows, white-balance correction, tint
uniform vec4 uSens;  // noise, dark-noise growth, sharpen, compression
uniform vec4 uVig;   // start, strength, unevenness, corner floor
uniform vec4 uDirt;varying vec2 vU;
vec3 lin(vec2 u){return texture2D(tS,u).rgb;}
// smooth enlargement to the real screen pixels (Catmull-Rom instead of the browser's plain stretch), kept inside the neighbouring values so it cannot ring
vec3 big(vec2 u){vec2 s=u*uTS,c=floor(s-.5)+.5,f=s-c;vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f),w12=w1+w2;vec2 a=(c-1.)/uTS,b=(c+w2/w12)/uTS,d=(c+2.)/uTS;
 #define K(q) (q/(1.+max(q.r,max(q.g,q.b))))
 vec3 q0=lin(vec2(b.x,a.y)),q1=lin(vec2(a.x,b.y)),q2=lin(b),q3=lin(vec2(d.x,b.y)),q4=lin(vec2(b.x,d.y));q0=K(q0);q1=K(q1);q2=K(q2);q3=K(q3);q4=K(q4);
 vec4 w=vec4(w12.x*w0.y,w0.x*w12.y,w3.x*w12.y,w12.x*w3.y);float wc=w12.x*w12.y;vec3 r=(q0*w.x+q1*w.y+q2*wc+q3*w.z+q4*w.w)/(wc+w.x+w.y+w.z+w.w);
 vec3 lo=min(q2,min(min(q0,q1),min(q3,q4))),hi=max(q2,max(max(q0,q1),max(q3,q4)));r=clamp(r,lo,hi);
 // gentle sharpening: a fraction of the local contrast, never past the neighbours
 vec3 nb=(q0+q1+q3+q4)*.25;r=clamp(r+(r-nb)*uSens.z,lo,hi);r=min(r,vec3(.99));return r/(1.-max(r.r,max(r.g,r.b)));}
float h2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec3 curve(vec3 x){x=max(x*uExp.w-uTone.z*.010,0.);vec3 y=clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);vec3 g=pow(y,vec3(1./2.2));vec3 s=g*g*(3.-2.*g);return mix(g,s,uTone.z*.55);}
vec3 grade(vec3 c,vec2 u,vec3 ex,vec3 wb){vec3 b=texture2D(tB,u).rgb;c=mix(c,b,uTone.x);c+=b*vec3(1.,.42,.22)*uTone.y;c*=ex*wb;
 vec4 dr=texture2D(tDirt,u);c+=b*ex*wb*dr.a*uDirt.x;c*=1.-dr.z*uDirt.y;
 float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,uTone.w);c*=mix(vec3(1.),mix(vec3(1.-uCol.y*.55,1.-uCol.y*.12,1.+uCol.y),vec3(1.+uCol.x*.9,1.+uCol.x*.2,1.-uCol.x),smoothstep(.02,.55,l)),1.);return curve(c);}
void main(){vec2 p=(vU*2.-1.)*uAsp;float r=length(p*vec2(1.,1.04)+vec2(.012,-.018));float an=atan(p.y,p.x);
 vec4 m=texture2D(tE,vec2(.5));float ev=clamp(log2(uExp.x)-m.x,uExp.y,uExp.z);vec3 ex=vec3(exp2(ev));vec3 wb=mix(vec3(1.),1./max(m.yzw,vec3(.2)),uCol.z);wb/=dot(wb,vec3(.2126,.7152,.0722));
 vec3 o=grade(big(vU),vU,ex,wb);
 // colour is stored at a quarter of the resolution, like 4:2:0 video
 vec3 cc=grade(texture2D(tH,vU).rgb,vU,ex,wb);float l1=dot(o,vec3(.299,.587,.114)),l2=dot(cc,vec3(.299,.587,.114));o=mix(o,cc+(l1-l2),.45*uSens.w);
 // vignette: rounded, uneven, corners almost black
 float un=1.+uVig.z*(.55*sin(an*2.+.7)+.35*sin(an*3.-1.1)+.25*sin(an+2.));float vr=r*un;float v=1.-uVig.y*smoothstep(uVig.x,1.0,vr);v*=1.-smoothstep(.84,1.05,vr)*uVig.w;v=max(v,0.);o*=pow(v,.75);
 // noise: photon noise plus read noise, coarser and stronger in the dark
 vec2 np=vU*uOut;float t=floor(uT*30.);vec3 n1=vec3(h2(np+t*17.3),h2(np+t*31.7+9.),h2(np+t*11.1+77.))-.5;vec2 np2=floor(np/2.);vec3 n2=vec3(h2(np2+t*5.3),h2(np2+t*3.7+5.),h2(np2+t*9.1+3.))-.5;float dk=1.-smoothstep(0.,.55,dot(o,vec3(.33)));
 float g=uSens.x*(1.+uSens.y*dk)*(1.+clamp(ev-1.,0.,3.)*.35);o+=(mix(vec3(n1.x),n1,.45)*.62+mix(vec3(n2.x),n2,.6)*.5)*g*mix(.35,1.,smoothstep(0.,.05,v));
 gl_FragColor=vec4(clamp(o,0.,1.),1.);}`
};
