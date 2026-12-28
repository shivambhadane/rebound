// The real book: paper that bends, on a desk, in one of five lights. Drawn with WebGL2.
// It started as docs/design/rebound-real-book.html. app.js gives it sentences and hears about turns and taps.
//
// Pages come in two kinds. A book with a file shows the file's own pages, one for one, exactly as they are
// ("exact"). A book without one, or in large text, has its story set in type here.
//
// Openings are counted from the cover: 0 is the closed book, 1 shows page 0 on the right,
// 2 shows pages 1 and 2, and so on. Pages are counted from 0.
import { findWords } from "./letters.js";

const LIGHTS = {
  morning: {
    name: "Morning window",
    paper: "#f7f0e1",
    white: "#fdfaf3",
    ink: "#2b2520",
    mark: "#f2d98a",
    sun: [-0.62, 0.42, 0.82],
    sunCol: [1.0, 0.95, 0.84],
    sky: [0.8, 0.88, 1.0],
    wood: 1.25,
    pool: 0,
    kind: 1,
  },
  shade: {
    name: "Afternoon shade",
    paper: "#f1e6d2",
    white: "#faf6ec",
    ink: "#2b2520",
    mark: "#eacb7c",
    sun: [-0.35, 0.5, 0.95],
    sunCol: [1.0, 0.97, 0.86],
    sky: [0.84, 0.95, 0.88],
    wood: 1.0,
    pool: 0,
    kind: 2,
  },
  lamp: {
    name: "Evening lamp",
    paper: "#ebd7b4",
    white: "#fbf3e2",
    ink: "#2e2218",
    mark: "#ddb45f",
    sun: [0.52, 0.62, 0.9],
    sunCol: [1.0, 0.94, 0.82],
    sky: [1.0, 0.93, 0.84],
    wood: 0.95,
    pool: 1,
    kind: 0,
  },
  candle: {
    name: "Candle",
    paper: "#cfa873",
    white: "#f8ead0",
    ink: "#120904",
    mark: "#e3be7a",
    sun: [0.78, 0.58, 0.72],
    sunCol: [1.0, 0.84, 0.6],
    sky: [0.95, 0.74, 0.56],
    wood: 0.62,
    pool: 1.7,
    kind: 3,
  },
  moon: {
    name: "Moonlight",
    paper: "#23262b",
    white: "#c2bfb4",
    ink: "#d8cbb4",
    mark: "#5a4a2a",
    sun: [-0.6, 0.5, 0.8],
    sunCol: [0.72, 0.82, 1.0],
    sky: [0.55, 0.64, 0.95],
    wood: 0.3,
    pool: 0.5,
    kind: 4,
  },
};

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)),
  mix = (a, b, k) => a + (b - a) * k,
  ease = (v) => {
    v = clamp(v);
    return v * v * (3 - 2 * v);
  };
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const W = 100,
  BOARD = 1.1,
  RIM = 1.5; // sizes in "book units": one page is 100 wide
let H = 128, // the height of a page, which follows the shape of the PDF
  THICK = 14; // all the pages together, which follows how many there are
const TIME = 1150; // one page turn, in milliseconds
const SILK = 8; // pieces along a ribbon
const COLS = 40,
  ROWS = 14; // how finely the paper bends
const LEFT = 11.5,
  RIGHT = W - 11.5,
  TOP = 17,
  TYPED = 128, // the height of a page we set in type ourselves
  BOTTOM = TYPED - 14; // where the text may go
const FACE = "Tiro, Georgia, serif";
/** The reader's highlighters. id tells the shader which one it is; print is how it looks on a white page. */
const PENS = {
  yellow: { id: 0, print: "#ffe680" },
  green: { id: 1, print: "#c3eb8f" },
  blue: { id: 2, print: "#b3daff" },
  pink: { id: 3, print: "#ffbfd3" },
};
const RIBBONS = { red: "#b3161c", blue: "#1d56b8", green: "#1f7a3d", gold: "#c98a12" };
/** Each highlighter has its own sign in the margin, and a note has a small page, so colour is never the only clue. */
const SIGNS = {
  yellow: "M4.1 0h1.8l-.4 6.4h-1zM4.1 8h1.8v1.8H4.1z",
  green: "M5 9.6C-1.6 5.2.2.6 3 .6c1 0 1.7.6 2 1.4C5.3 1.2 6 .6 7 .6c2.8 0 4.6 4.6-2 9z",
  blue: "M2 3C2 1 3.3 0 5 0s3 1.1 3 2.800c0 2.2-2.2 2.3-2.2 3.800H4.200c0-2.4 2.1-2.5 2.1-3.7 0-.8-.5-1.3-1.3-1.300S3.7 2.2 3.7 3zM4.1 8h1.800v1.800H4.100z",
  pink: "M5 0l1.5 3.3 3.5.4L7.4 6.1 8.1 9.7 5 7.9 1.9 9.700l.7-3.600L0 3.700l3.5-.4z",
  note: "M1 0h8v7L6.5 9.800H1zM2.6 2.300v.9h4.800v-.9zM2.6 4.500v.9h4.800v-.9z",
};
const NO_PICK = new Float32Array(4);

/* ===== Small maths ===== */
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const norm = (v) => {
    const m = Math.hypot(...v);
    return v.map((x) => x / m);
  },
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const look = (e, t, up) => {
  const z = norm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]),
    x = norm(cross(up, z)),
    y = cross(z, x);
  return new Float32Array([
    x[0],
    y[0],
    z[0],
    0,
    x[1],
    y[1],
    z[1],
    0,
    x[2],
    y[2],
    z[2],
    0,
    -dot(x, e),
    -dot(y, e),
    -dot(z, e),
    1,
  ]);
};
const persp = (f, a, n, r) => {
  const t = 1 / Math.tan(f / 2);
  return new Float32Array([t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (r + n) / (n - r), -1, 0, 0, (2 * r * n) / (n - r), 0]);
};
const ortho = (w, h, n, f) =>
  new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
const lin = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));

/* ===== Shaders ===== */
const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}`;
/* The desk is drawn once into a picture when the page opens. */
const WOOD = `in vec2 q; out vec4 o; ${NOISE}
void main(){ vec2 p=q*vec2(640.,320.)+vec2(0.,23.); float row=floor(p.y/118.), id=h21(vec2(row,3.7)), off=id*400.;
  vec2 at=vec2(p.x+off,p.y+id*90.); float bend=fbm(vec2(at.x*.0055,at.y*.021)+id*9.);
  float v=at.y*.075+bend*5.2, ring=fract(v); ring=smoothstep(0.,.86,ring)*(1.-smoothstep(.90,1.,ring)); ring=mix(.35,ring,.35+.65*vn(vec2(floor(v)*3.1,at.x*.004)));
  float fibre=vn(vec2(at.x*.11,at.y*6.5))*.6+vn(vec2(at.x*.3,at.y*13.))*.4, pore=smoothstep(.74,.92,vn(vec2(at.x*.17,at.y*8.5)+31.))*(.35+.65*ring), cloud=fbm(at*vec2(.006,.016)+5.);
  vec3 a=vec3(.335,.196,.108), b=vec3(.170,.088,.044); vec3 c=mix(a,b,ring*.62+cloud*.30); c*=.86+.26*fibre; c*=1.-.38*pore; c*=.92+.16*id;
  float e=min(mod(p.y,118.),118.-mod(p.y,118.)); c*=mix(.55,1.,smoothstep(.0,.35,e));
  o=vec4(pow(c,vec3(1./2.2)), clamp(.35+.4*fibre-.2*pore,0.,1.)); }`;
const VS = `in vec3 P; in vec3 N; in vec2 T; uniform mat4 VP, SP; uniform mat4 M; out vec3 w, n; out vec2 t; out vec4 s;
void main(){ vec4 q=M*vec4(P,1.); w=q.xyz; n=mat3(M)*N; t=T; s=SP*(q+vec4(normalize(mat3(M)*N)*.0,0.)); gl_Position=VP*q; }`;
const FS = `in vec3 w, n; in vec2 t; in vec4 s; out vec4 o;
uniform int mat; uniform vec3 eye, sun, sunCol, sky, paper, white, ink, mark, cloth; uniform vec4 foot; uniform float exact, tall, thick; uniform float wood, pool, time, taps, kind, flatness, lift; uniform vec2 poolAt;
uniform sampler2D A, B, desk, shade; uniform vec4 lines[48]; uniform int nLines; uniform vec3 dye; uniform vec4 pick; uniform float sweep;
${NOISE}
float occl(vec3 nn){
  vec3 c=s.xyz/s.w*.5+.5; if(c.x<0.||c.x>1.||c.y<0.||c.y>1.) return 1.;
  float slope=clamp(1.-dot(nn,sun),0.,1.), bias=.0011+.0045*slope, r0=6.283*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float near=0., k=0.; for(int i=0;i<6;i++){ float a=r0+float(i)*2.4, r=.017*sqrt((float(i)+.5)/6.); float d=texture(shade,c.xy+r*vec2(cos(a),sin(a))).r; if(d<c.z-bias){near+=d;k+=1.;} }
  if(k<.5) return 1.; float gap=c.z-near/k, wide=clamp(gap*.11,.0011,.02); float v=0.; 
  for(float i=0.;i<taps;i++){ float a=r0+i*2.4, r=wide*sqrt((i+.5)/taps); v+=step(c.z-bias-r*.12,texture(shade,c.xy+r*vec2(cos(a),sin(a))).r); }
  return v/taps; }
float mask(vec3 p){                                  // the shape of the light: a window, leaves, or a lamp's pool
  vec2 q=p.xy-sun.xy/sun.z*p.z; float m=1.;
  if(kind==1.||kind==4.){ vec2 g=mat2(.94,-.34,.34,.94)*(q+vec2(28.+2.*sin(time*.12),6.)); vec2 b=smoothstep(vec2(-9.),vec2(9.),vec2(102.,120.)-abs(g)); float bars=smoothstep(-1.,9.,abs(g.x))*smoothstep(-1.,9.,abs(abs(g.y)-40.)); m=mix(kind==1.?.60:.56,1.,b.x*b.y*bars); }
  if(kind==2.){ vec2 g=q*.026+vec2(.22*sin(time*.5),.12*sin(time*.37)); float l=fbm(g+.35*vec2(sin(time*.3+g.y*2.),0.)); m=mix(.66,1.,smoothstep(.38,.60,l)); }
  float d=length((q-poolAt)*vec2(1.,1.12)); m*=mix(1.,.14+.86*exp(-d*d/(pool>1.2?21000.:pool>.8?34000.:52000.)),clamp(pool,0.,1.));
  return m; }
void main(){
  vec3 nn=normalize(n); bool front=gl_FrontFacing; if(mat==1&&!front) nn=-nn; vec3 V=normalize(eye-w); vec3 c; float gloss=0., power=30., ao=1., thru=0.; 
  if(mat==0){ vec4 k=texture(desk,w.xy/vec2(640.,320.)+.5); c=pow(k.rgb,vec3(2.2))*wood; gloss=.34*k.a; power=38.; vec2 e=vec2(.5,0.); nn=normalize(vec3((k.a-.5)*.05,(k.a-.5)*.09,1.)); 
    vec2 b=max(max(foot.xy-w.xy,w.xy-foot.zw),0.); float near=length(b); ao=1.-.50*exp(-near/2.6)-.26*exp(-near/13.); }
  else if(mat==1){
    vec2 uv=front?t:vec2(1.-t.x,t.y); vec2 f=vec2(uv.x*100.,uv.y*tall); float fib=fbm(f*vec2(1.1,1.5))-.5, tooth=vn(f*7.)-.5, back, m=0.;
    vec3 seen=front?texture(A,uv,-.8).rgb:texture(B,uv,-.8).rgb, other=front?textureLod(B,vec2(1.-t.x,t.y),3.5).rgb:textureLod(A,t,3.5).rgb;
    float hl=0., un=0., run=0., tot=0.; for(int i=0;i<nLines;i++) tot+=lines[i].z-lines[i].x;
    for(int i=0;i<nLines;i++){ vec4 r=lines[i]; float len=r.z-r.x; if(uv.y>r.y&&uv.y<r.w){ float to=r.x+clamp(sweep*tot-run,0.,len); float in_=smoothstep(r.x-.004,r.x,uv.x)*(1.-smoothstep(to-.012,to+.001,uv.x)); hl=max(hl,in_); un=max(un,in_*step(r.w-.0055,uv.y)*step(uv.y,r.w-.0022)); } run+=len; }
    bool here=flatness>2.5?!front:flatness>1.5?front:flatness>.5; if(!here){ hl=0.; un=0.; }
    if(exact>.5){                                     // the PDF's own page: its colours, printed on our paper
      vec3 print=pow(seen,vec3(2.2)); c=white*(1.+fib*.035+tooth*.02)*print; back=1.-dot(other,vec3(.3,.59,.11));
      c*=mix(vec3(1.),vec3(1.,.80,.30),hl*.85); c=mix(c,vec3(.10,.05,.02),un*.85); }
    else {
      m=seen.r; back=other.r; c=paper*(1.+fib*.06+tooth*.03);
      c=mix(c,mark*(1.+fib*.13),hl*.92); m=max(m,un); 
      if(seen.g>.02){ float k=seen.b/seen.g; vec3 d=k<.17?vec3(1.,.83,.16):k<.5?vec3(.50,.83,.16):k<.83?vec3(.34,.68,1.):vec3(1.,.46,.63);  // yellow, green, blue, pink
        c=mix(c,dot(paper,vec3(.33))<.1?d*d*.075+.012:c*mix(vec3(1.),d,.82),clamp(seen.g*1.1,0.,1.)); }
      c=mix(c,ink,pow(m,.6)); }
    if(here&&uv.x>pick.x&&uv.x<pick.z&&uv.y>pick.y&&uv.y<pick.w) c=vec3(.0103,.1714,.8070);
    float sp=t.x*100.; ao=1.-.40*exp(-sp/2.2)*(1.-.6*lift)-.20*exp(-sp/9.)*(1.-lift);
    vec2 ed=min(uv,1.-uv)*vec2(100.,tall); ao*=1.-.08*exp(-min(ed.x,ed.y)/.5); nn=normalize(nn+vec3(fib*.06,tooth*.04,0.)); gloss=.014; power=9.; thru=1.; c*=mix(1.,1.-back*.10,lift); }
  else if(mat==2){ float m=t.x>=0.?texture(A,t).r:0.; vec2 f=w.xy*3.6; float wv=sin(f.x*3.14159)*sin(f.y*3.14159), sl=fbm(w.xy*.5); vec3 cl=cloth*(1.+.42*wv+.7*(sl-.5)); c=mix(cl,vec3(.80,.50,.14),m); nn=normalize(nn+vec3(.10*cos(f.x*3.14159),.10*cos(f.y*3.14159),0.)*(1.-m)); gloss=mix(.022,.7,m); power=mix(14.,22.,m); }
  else if(mat==5){                                    // a printed cover: the book's own first page, on card
    c=t.x>=0.?pow(texture(A,t,-.6).rgb,vec3(2.2)):cloth; float gr=t.x>=0.?exp(-pow((t.x-.052)/.011,2.)):0.; c*=.90*(1.-.42*gr); nn=normalize(nn+vec3((t.x-.052)*gr*14.,0.,0.)); gloss=.09; power=26.; }
  else if(mat==6){ if(dot(nn,V)<0.) nn=-nn; float warp=sin(t.x*150.)*.5+.5, weft=sin(t.y*190.)*.5+.5; c=dye*(.86+.10*warp+.08*weft)*(1.-.34*smoothstep(.36,.5,abs(t.x-.5))); gloss=.16; power=18.; }  // a silk ribbon
  else if(mat==3){ float y=t.y*thick; float ln=vn(vec2(t.x*.25,y*13.)), thin=vn(vec2(t.x*.6+9.,y*31.)); c=mix(paper,white,exact)*(.66+.22*ln+.14*thin); ao=.50+.50*smoothstep(0.,1.6,y); }
  float d=dot(nn,sun), sh=d>-.05?occl(nn):0., m=mask(w), wrap=mat==1?clamp((d+.12)/1.12,0.,1.):max(d,0.);
  float flick=kind==3.?1.+.05*sin(time*11.)*sin(time*4.3)+.03*sin(time*23.):1.;
  float amb=kind==4.?.34:.36; vec3 L=sky*amb*ao*(.62+.38*nn.z)*mix(1.,.55+.45*m,clamp(pool,0.,1.))+sunCol*(1.-amb)/sun.z*wrap*sh*m*flick*mix(ao,1.,.35);
  if(thru>0.&&lift>0.) L+=sunCol*vec3(.95,.62,.34)*.34*max(-d,0.)*m*lift;
  vec3 hv=normalize(sun+V); float spec=pow(max(dot(nn,hv),0.),power)*gloss*sh*m; float fr=pow(1.-max(dot(nn,V),0.),5.);
  vec3 col=c*L*(kind==4.&&mat==1&&exact<.5?1.55:1.16)+spec*sunCol*(mat==0?.55:1.)+fr*sky*gloss*.10*m;
  vec2 v=gl_FragCoord.xy; col=max(col,0.); col=col/(1.+max(max(col.r,max(col.g,col.b))-.92,0.)*.9);
  o=vec4(pow(col,vec3(1./2.2))+(h21(gl_FragCoord.xy*.7)-.5)/255.,1.); }`;
function program(gl, vs, fs) {
  const p = gl.createProgram();
  [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ].forEach(([t, s]) => {
    const o = gl.createShader(t);
    gl.shaderSource(o, "#version 300 es\nprecision highp float;precision highp sampler2D;\n" + s);
    gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o));
    gl.attachShader(p, o);
  });
  ["P", "N", "T"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const u = {},
    n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const a = gl.getActiveUniform(p, i).name;
    u[a.replace("[0]", "")] = gl.getUniformLocation(p, a);
  }
  return { p, u };
}

/** Start the book on a canvas, or return null when this browser cannot draw it. */
export function createBook(view, on) {
  const gl = view.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  let main,
    dark,
    tex = {},
    soft = false;

  /* ===== Shapes ===== */
  const grids = {}; // index lists, shared
  function shape(v, i) {
    const o = { vao: gl.createVertexArray(), vb: gl.createBuffer(), n: i.length };
    gl.bindVertexArray(o.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, o.vb);
    gl.bufferData(gl.ARRAY_BUFFER, v, gl.DYNAMIC_DRAW);
    [
      [0, 3, 0],
      [1, 3, 12],
      [2, 2, 24],
    ].forEach(([a, n, f]) => {
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, n, gl.FLOAT, false, 32, f);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(i), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return o;
  }
  function put(o, v) {
    gl.bindBuffer(gl.ARRAY_BUFFER, o.vb);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
  }
  const gridIndex = (c, r) => {
    const i = [];
    for (let y = 0; y < r; y++)
      for (let x = 0; x < c; x++) {
        const a = y * (c + 1) + x,
          d = a + c + 1;
        i.push(a, d, a + 1, a + 1, d, d + 1);
      }
    return i;
  };
  /** A slab with its two outer corners rounded, as covers have. art puts the cover picture on top. */
  function slab(x0, x1, y0, y1, z0, z1, round, art) {
    const v = [],
      i = [],
      rim = [
        [x0, y0],
        ...[0, 1, 2, 3, 4, 5, 6].map((k) => [x1 - round + round * Math.sin((k * Math.PI) / 12), y0 + round - round * Math.cos((k * Math.PI) / 12)]),
        ...[6, 5, 4, 3, 2, 1, 0].map((k) => [x1 - round + round * Math.sin((k * Math.PI) / 12), y1 - round + round * Math.cos((k * Math.PI) / 12)]),
        [x0, y1],
      ];
    for (const [z, up] of [
      [z1, 1],
      [z0, -1],
    ]) {
      const b = v.length / 8;
      for (const [x, y] of rim) v.push(x, y, z, 0, 0, up, ...(art && up > 0 ? [(x - x0) / (x1 - x0), (y1 - y) / (y1 - y0)] : [-1, -1]));
      for (let k = 1; k < rim.length - 1; k++) i.push(b, b + (up > 0 ? k : k + 1), b + (up > 0 ? k + 1 : k));
    }
    rim.forEach(([ax, ay], k) => {
      const [bx, by] = rim[(k + 1) % rim.length],
        far = Math.hypot(bx - ax, by - ay) || 1,
        n = [(by - ay) / far, (ax - bx) / far, 0],
        b = v.length / 8;
      v.push(ax, ay, z0, ...n, -1, -1, bx, by, z0, ...n, -1, -1, bx, by, z1, ...n, -1, -1, ax, ay, z1, ...n, -1, -1);
      i.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    return shape(new Float32Array(v), i);
  }
  /** The covers, cut to the shape of this book. */
  function bind() {
    for (const old of [S.boardR, S.lid, S.spine])
      if (old) {
        gl.deleteVertexArray(old.vao);
        gl.deleteBuffer(old.vb);
      }
    const y0 = -H / 2 - RIM,
      y1 = H / 2 + RIM;
    S.boardR = slab(0, W + RIM, y0, y1, 0, BOARD, 1.6);
    S.lid = slab(0, W + RIM, y0, y1, 0, BOARD, 1.6, true);
    S.spine = slab(-1.4, 0, y0, y1, 0, 1, 0.01);
  }
  let S = {};
  function build() {
    main = program(gl, VS, FS);
    dark = program(gl, "in vec3 P; uniform mat4 SP, M; void main(){ gl_Position=SP*M*vec4(P,1.); }", "void main(){}");
    const wd = program(gl, "in vec3 P; out vec2 q; void main(){ q=P.xy*.5+.5; gl_Position=vec4(P.xy,0.,1.); }", WOOD);
    S.quad = shape(
      new Float32Array([
        -1, -1, 0, 0, 0, 1, 0, 0, 1, -1, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, -1, 1, 0, 0, 0, 1, 0, 1,
      ]),
      [0, 1, 2, 0, 2, 3],
    );
    S.desk = shape(
      new Float32Array([
        -640, -480, 0, 0, 0, 1, 0, 0, 640, -480, 0, 0, 0, 1, 1, 0, 640, 480, 0, 0, 0, 1, 1, 1, -640, 480, 0, 0, 0, 1, 0,
        1,
      ]),
      [0, 1, 2, 0, 2, 3],
    );
    bind();
    const g = gridIndex(COLS, ROWS),
      blank = new Float32Array((COLS + 1) * (ROWS + 1) * 8);
    S.L = shape(blank, g);
    S.R = shape(blank, g);
    S.air = [0, 1, 2, 3].map(() => shape(blank, g));
    S.ribbons = Array.from({ length: 10 }, () => shape(new Float32Array(3 * (SILK + 1) * 8), gridIndex(2, SILK)));
    const e = [],
      n = COLS + 1;
    [0, n * 2].forEach((o) => {
      for (let c = 0; c < COLS; c++) {
        const a = o + c;
        e.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
    });
    const q = n * 4;
    e.push(q, q + 1, q + 2, q, q + 2, q + 3);
    const eb = new Float32Array((n * 4 + 4) * 8);
    S.edgeL = shape(eb, e);
    S.edgeR = shape(eb, e);
    const target = (w, h, depth) => {
      const t = gl.createTexture(),
        f = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      if (depth) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
        [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST));
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      }
      return { t, f, w, h };
    };
    const fineness = soft ? 2048 : 4096,
      wt = target(fineness, fineness / 2);
    gl.viewport(0, 0, fineness, fineness / 2);
    gl.useProgram(wd.p);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(S.quad.vao);
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, wt.t);
    gl.generateMipmap(gl.TEXTURE_2D);
    smoothTex(true);
    tex.wood = wt.t;
    tex.shadow = target(1024, 1024, true);
    tex.none = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex.none);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    tex.blank = gl.createTexture(); // paper with nothing on it, or not drawn yet
    gl.bindTexture(gl.TEXTURE_2D, tex.blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  }
  const sharp = gl && gl.getExtension("EXT_texture_filter_anisotropic");
  function smoothTex(rep) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) =>
      gl.texParameteri(gl.TEXTURE_2D, k, rep ? gl.REPEAT : gl.CLAMP_TO_EDGE),
    );
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  /* ===== Splitting the story into pages. Only sums, so a long book is split at once. ===== */
  let story = null; // { title, language, blocks } from app.js
  let pages = []; // { words, source }, one for each page
  let where = []; // for each sentence: { leaf, end, parts }
  let size = 5.4; // type size, in book units
  let file = null; // for exact pages: { count, front, sheet, letters }, or null for pages set in type
  let first = 0; // the first page inside the covers: 1 when page 1 of the file is the front cover
  let shift = 0; // the page on the right of the first opening, so that odd printed numbers fall on the right
  const ruler = document.createElement("canvas").getContext("2d"),
    widths = new Map();
  function widthOf(text) {
    // at size 1; type grows evenly, so measure once
    let w = widths.get(text);
    if (w === undefined) {
      ruler.font = "100px " + FACE;
      w = ruler.measureText(text).width / 100;
      widths.set(text, w);
    }
    return w;
  }
  /** Cut one endless word into pieces that fit a line, never inside a letter. */
  function chop(text, room) {
    const out = [];
    let piece = "";
    for (const { segment } of new Intl.Segmenter(story.language).segment(text)) {
      if (piece && widthOf(piece + segment) > room) {
        out.push(piece);
        piece = "";
      }
      piece += segment;
    }
    return out.concat(piece);
  }
  function split() {
    pages = [];
    where = [];
    let page,
      x,
      y = TOP,
      afterTitle = true;
    const fresh = (source) => {
      page = { words: [], source };
      pages.push(page);
      y = TOP;
    };
    for (const block of story.blocks) {
      const title = block.kind === "title",
        fs = size * (title ? 1.45 : 1),
        lh = fs * (title ? 1.4 : 1.66),
        gap = widthOf(" ") * fs;
      if (!page) fresh(block.source);
      else if (page.words.length) {
        y += title ? lh * 1.6 : size * 1.66 * (afterTitle ? 1.25 : 1);
        if (y + (title ? size * 5 : 0) > BOTTOM) fresh(block.source);
      }
      x = title || afterTitle ? LEFT : LEFT + size * 1.3;
      let row = page.words.length,
        from = block.source;
      const centre = () => {
        if (title && page.words.length > row) {
          const w = page.words.at(-1),
            by = (RIGHT - w.x - w.w) / 2;
          for (const word of page.words.slice(row)) word.x += by;
        }
        row = page.words.length;
      };
      const line = () => {
        centre();
        x = LEFT;
        y += lh;
        if (y > BOTTOM) {
          fresh(from);
          row = 0;
        }
      };
      for (const { position, text, source = block.source } of block.sentences) {
        from = source;
        const words = [...text.matchAll(/\S+/g)].flatMap((found) => {
          let start = found.index;
          return (widthOf(found[0]) * fs > RIGHT - LEFT ? chop(found[0], (RIGHT - LEFT) / fs) : [found[0]]).map(
            (piece) => {
              const word = { i: position, text: piece, start, w: widthOf(piece) * fs, fs };
              start += piece.length;
              return word;
            },
          );
        });
        // Keep a sentence on one page when that leaves only a small gap, so it is seen and heard whole.
        let rows = 0,
          end = x;
        for (const word of words) {
          if (end + word.w > RIGHT && end > LEFT) {
            rows++;
            end = LEFT;
          }
          end += word.w + gap;
        }
        const left = Math.floor((BOTTOM - y) / lh + 0.001);
        if (rows > left && left < 3 && rows * lh <= BOTTOM - TOP && page.words.length) {
          centre();
          fresh(from);
          row = 0;
          x = LEFT;
        }
        for (const word of words) {
          if (x + word.w > RIGHT && x > LEFT) line();
          word.x = x;
          word.y = y;
          page.words.push(word);
          x += word.w + gap;
          const leaf = pages.length - 1;
          if (position === null) {
            (page.notes ??= new Set()).add(block.index);
            continue;
          }
          if (!where[position]) where[position] = { leaf, end: leaf, parts: [] };
          else if (where[position].end !== leaf) {
            where[position].end = leaf;
            where[position].parts.push({ leaf, share: word.start / text.length });
          }
        }
      }
      centre();
      afterTitle = title;
    }
  }

  /** The file's own pages, one for one. Their words are found later, near the reader. */
  function followFile() {
    const before = pages;
    pages = Array.from({ length: file.count }, (_, source) => ({ words: [], source, parts: [] }));
    where = [];
    for (const { index, source, last: end = source, sentences } of story.blocks)
      for (const { position, text, source: own = source, pieces = [{ source: own, from: 0 }] } of sentences) {
        if (position === null) {
          for (let n = source; n <= end; n++) (pages[n].notes ??= new Set()).add(index);
          continue;
        }
        pieces.forEach(({ source: n, from }, at) => pages[n].parts.push({ i: position, text, from, to: pieces[at + 1]?.from }));
        where[position] = {
          leaf: pieces[0].source,
          end: pieces.at(-1).source,
          parts: pieces.slice(1).map((part) => ({ leaf: part.source, share: part.from / text.length })),
        };
      }
    // The letters of a page never move, but a scan has none until it is read.
    pages.forEach((page, n) => (page.runs = before[n]?.runs?.length ? before[n].runs : undefined));
    pages.forEach(findOn);
  }
  const FINE = 1000; // letters are placed on paper this wide, then scaled to book units
  function findOn(page) {
    if (!page.runs || !page.parts) return;
    page.words = findWords(page.runs, page.parts, widthOf).map((word) => ({
      ...word,
      x: (word.x * W) / FINE,
      y: (word.y * W) / FINE,
      w: (word.w * W) / FINE,
      fs: (word.fs * W) / FINE,
    }));
  }

  /* ===== Setting the type. Pages near the reader are set ahead of time, so turning never has to wait. ===== */
  const set = new Map(); // page number, 'cover' or 'end' -> { t: picture, ... }
  let marks = new Map(), // the colour of each highlighted sentence
    spans = new Map(), // the parts that are highlighted, as [from, to] letters, where it is not the whole sentence
    range = null, // the words under the reader's finger while they select: { from, to }, each { i, at }
    marker = false, // the highlighter is in the reader's hand: every drag over words paints them
    noted = new Set(), // sentences with a note
    ribbons = new Map(), // the colour of the ribbon on each bookmarked page
    stamp = 0; // counts changes to the first two, which are printed on the page
  function rowsOf(n, i, [from, to] = [0, Infinity]) {
    // the lines a sentence takes on a page, or a part of it by its letters
    const rows = new Map();
    for (const w of pages[n].words)
      if (w.i === i && w.start < to && w.start + w.text.length > from) {
        const r = rows.get(w.y);
        if (r) r.to = w.x + w.w;
        else rows.set(w.y, { from: w.x, to: w.x + w.w, y: w.y, fs: w.fs });
      }
    return [...rows.values()];
  }
  /** The highlighter behind a page's words, and the signs in its margin. k is pixels for each book unit. */
  function pen(g, n, k, colour) {
    for (const [i, name] of marks) {
      const rows = (spans.get(i) || [undefined]).flatMap((part) => rowsOf(n, i, part));
      if (!rows.length) continue;
      g.fillStyle = colour(PENS[name]);
      for (const r of rows) g.fillRect((r.from - 0.6) * k, (r.y - r.fs * 0.84) * k, (r.to - r.from + 1.2) * k, r.fs * 1.14 * k);
    }
  }
  function signs(g, n, k, ink) {
    const draw = (name, x, y, fs) => {
      const size = clamp(fs * 0.62, 2, 3.6);
      g.save();
      g.translate(x * k, (y - fs * 0.32 - size / 2) * k);
      g.scale((size * k) / 10, (size * k) / 10);
      g.fillStyle = ink;
      g.fill(new Path2D(SIGNS[name]), "evenodd");
      g.restore();
    };
    for (const i of new Set([...marks.keys(), ...noted])) {
      const r = rowsOf(n, i, marks.has(i) ? spans.get(i)?.[0] : undefined)[0] || rowsOf(n, i)[0];
      if (!r) continue;
      const line = pages[n].words.filter((word) => Math.abs(word.y - r.y) < r.fs * 0.3);
      if (marks.has(i)) draw(marks.get(i), Math.max(0.6, Math.min(...line.map(({ x }) => x)) - 4.6), r.y, r.fs);
      if (noted.has(i)) draw("note", Math.min(W - 4.2, Math.max(...line.map(({ x, w }) => x + w)) + 1.4), r.y, r.fs);
    }
  }
  const pixels = () =>
    Math.min(
      file ? 2816 : 2048,
      Math.max(1024, Math.round((cam.scale * H * (file ? 1.7 : 1.5) * Math.min(2, devicePixelRatio || 1)) / 128) * 128),
    );
  function keep(n, canvas, px, made = {}) {
    const t = set.get(n)?.t || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, file ? 4 : 1);
    if (file) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    smoothTex();
    const kept = { t, px, stamp, ...made };
    set.set(n, kept);
    return kept;
  }
  const fresh = (n) => set.get(n)?.px === pixels() && set.get(n).stamp === stamp;
  /** Put a page of the file on the paper, with the reader's highlighter over it. */
  async function printPage(n) {
    const mine = story,
      px = pixels(),
      mark = stamp,
      wide = Math.round((px * W) / H),
      page = pages[n];
    if (!page.runs) {
      page.runs = await mine.file.letters(n + 1, FINE, (FINE * H) / W).catch(() => []);
      if (story !== mine) return pages[n] && (pages[n].runs ??= page.runs);
      if (pages[n] !== page) pages[n].runs = page.runs;
      findOn(pages[n]);
    }
    const canvas = await mine.file.sheet(n + 1, wide, px);
    if (story !== mine || !shown) return;
    const g = canvas.getContext("2d"),
      k = px / H;
    g.globalCompositeOperation = "multiply";
    pen(g, n, k, ({ print }) => print);
    signs(g, n, k, "#4a3524");
    keep(n, canvas, px, { stamp: mark });
  }
  function setPage(n) {
    const px = pixels(),
      old = set.get(n);
    if (old && old.px === px && old.stamp === stamp) return old;
    if (n === "cover" && file?.front) {
      // The first page of the file, filling the board.
      const c = document.createElement("canvas"),
        { front } = file,
        tall = (px * (H + RIM * 2)) / H;
      c.height = Math.round(tall);
      c.width = Math.round((px * (W + RIM)) / H);
      const k = Math.max(c.width / front.width, c.height / front.height);
      c.getContext("2d").drawImage(front, (c.width - front.width * k) / 2, (c.height - front.height * k) / 2, front.width * k, front.height * k);
      return keep(n, c, px);
    }
    const full = n === "cover",
      w = full ? W + RIM : W,
      h = full ? H + RIM * 2 : H,
      k = px / h;
    const c = document.createElement("canvas"),
      g = c.getContext("2d");
    c.height = px;
    c.width = Math.round(w * k);
    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, px);
    if (story.language) g.lang = story.language;
    const type = (text, x, y, fs) => {
      g.font = fs * k + "px " + FACE;
      g.fillText(text, x * k, y * k);
    };
    // Red holds the ink, green holds the highlighter, and blue beside green says which highlighter.
    g.globalCompositeOperation = "lighter";
    if (typeof n === "number") {
      pen(g, n, k, ({ id }) => `rgb(0 255 ${id * 85})`);
      signs(g, n, k, "#f00");
    }
    g.fillStyle = g.strokeStyle = "#f00";
    if (full) cover(g, k, w, h, type);
    else if (n === "end") {
      g.textAlign = "center";
      type("This copy belongs to", W / 2, 60, 4.6);
      type("whoever is reading it.", W / 2, 68, 4.6);
    } else {
      for (const word of pages[n].words) type(word.text, word.x, word.y, word.fs);
      g.textAlign = "center";
      type(String(n + 1), W / 2, H - 6.5, 3.7);
    }
    return keep(n, c, px);
  }
  /** The book's own title, as large as fits. */
  function cover(g, k, w, h, type) {
    g.lineWidth = 0.5 * k;
    g.strokeRect(13 * k, 8 * k, (w - 21) * k, (h - 16) * k);
    g.lineWidth = 0.22 * k;
    g.strokeRect(14.6 * k, 9.6 * k, (w - 24.2) * k, (h - 19.2) * k);
    const words = story.title.split(/\s+/).filter(Boolean),
      m = (w + 5) / 2;
    let fs = 10,
      lines;
    for (; ; fs -= 0.5) {
      lines = [];
      for (const word of words) {
        const more = lines.length ? lines.at(-1) + " " + word : word;
        if (lines.length && widthOf(more) * fs <= 62) lines[lines.length - 1] = more;
        else lines.push(word);
      }
      if (fs <= 3.5 || (lines.length * fs * 1.35 <= 62 && lines.every((line) => widthOf(line) * fs <= 62))) break;
    }
    g.textAlign = "center";
    lines.slice(0, 14).forEach((line, i) => type(line, m, 40 + i * fs * 1.35, fs));
    const y = 40 + Math.min(14, lines.length) * fs * 1.35;
    g.beginPath();
    g.moveTo((m - 9) * k, y * k);
    g.lineTo((m + 9) * k, y * k);
    g.stroke();
    type("A Rebound edition", m, h - 19, 4.4);
  }
  const pic = (n) => {
    if (n === "cover") return setPage(n).t;
    if (file) return set.get(n)?.t || tex.blank;
    return n === null || n === undefined || (typeof n === "number" && !pages[n]) ? tex.none : setPage(n).t;
  };

  let queue = 0,
    turnOf = 0; // counts calls, so an older one stops
  /** Set the pages one turn away, a few at a time, and forget the ones far behind. */
  function prepare() {
    clearTimeout(queue);
    const k = goalNow(),
      mine = ++turnOf,
      near = [k, k + 1, k - 1]
        .flatMap((o) => (o < 0 || o > last ? [] : [leftOf(o), rightOf(o)]))
        .filter((n) => (n === "end" && !file) || n === "cover" || pages[n]);
    if (!k && !file) near.push(leftOf(1), rightOf(1));
    for (const [n, made] of set)
      if (typeof n === "number" && (!pages[n] || Math.abs(n - 2 * k - shift) > (file ? 7 : 10))) {
        gl.deleteTexture(made.t);
        set.delete(n);
      }
    if (file) {
      queue = setTimeout(async () => {
        const first = near.filter((n) => n === leftOf(k) || n === rightOf(k));
        for (const n of near) {
          // The pages being turned to come first. The rest wait until the paper is still, so it moves smoothly.
          while (mine === turnOf && air.length && !first.includes(n)) await new Promise((done) => setTimeout(done, 80));
          if (mine !== turnOf || !shown) return;
          if (n === "cover") setPage(n);
          else if (!fresh(n)) await printPage(n).catch(() => {}); // A page that cannot be drawn stays blank.
          wake();
        }
      }, 0);
      return;
    }
    const more = () => {
      const n = near.shift();
      if (n === undefined || !shown) return;
      setPage(n);
      queue = setTimeout(more, 30);
    };
    queue = setTimeout(more, 60);
  }

  /* ===== The state of the book ===== */
  const rightOf = (k) => (k === 0 ? "cover" : 2 * k - 2 + shift),
    leftOf = (k) => (k === 0 ? null : 2 * k - 3 + shift < first ? "end" : 2 * k - 3 + shift),
    openingOf = (leaf) => (leaf < first ? 0 : Math.floor((leaf - shift + 1) / 2) + 1),
    sideOf = (leaf) => (leaf < first || (leaf - shift) % 2 === 0 ? 1 : -1);
  let last = 1; // the last opening
  let at = 0,
    side = 1,
    now = -1,
    sweep = 1,
    air = [],
    narrow = false; // opening on show, side on show (phones), sentence lit, sheets in the air
  let shown = false,
    reading = false,
    picked = null; // on screen, voice running, chosen word
  const goalNow = () => {
    let k = at;
    if (air.length) {
      k = air[0].k;
      air.forEach((l) => {
        if (l.goal === 1) k = l.k + 1;
      });
    }
    return k;
  };
  const progress = () => (air.length ? air[0].k : at) + air.reduce((s, l) => s + ease(l.p), 0);
  /** The pages the reader is on, or is turning to. None while the book is closed. */
  const visible = () => {
    const k = goalNow();
    return k === 0
      ? []
      : (narrow ? [side > 0 ? rightOf(k) : leftOf(k)] : [leftOf(k), rightOf(k)]).filter((n) => pages[n]);
  };
  /** The spoken sentence and the chosen word on one page. */
  function lit(n) {
    if (!pages[n]) return {};
    const chosen = [];
    if (range)
      for (let i = range.from.i; i <= range.to.i; i++)
        chosen.push(...rowsOf(n, i, [i === range.from.i ? range.from.at : 0, i === range.to.i ? range.to.at : Infinity]));
    const out = {
      lines:
        now < 0 && !range
          ? []
          : (range ? chosen.slice(0, 48) : rowsOf(n, now)).map((r) => [
              (r.from - 0.7) / W,
              (r.y - r.fs * (file ? 0.86 : 0.98)) / H,
              (r.to + 0.7) / W,
              (r.y + r.fs * (file ? 0.34 : 0.42)) / H,
            ]),
    };
    const w =
      picked && !range &&
      pages[n].words.find(
        (word) =>
          word.i === picked.position && picked.start >= word.start && picked.start < word.start + word.text.length,
      );
    if (w) {
      const each = w.w / (widthOf(w.text) || 1),
        a = widthOf(w.text.slice(0, picked.start - w.start)) * each,
        b = Math.min(w.w, a + widthOf(picked.word) * each);
      out.pick = new Float32Array([
        (w.x + a) / W,
        (w.y + w.fs * 0.2) / H,
        (w.x + b) / W,
        (w.y + w.fs * 0.2 + 0.75) / H,
      ]);
    }
    return out;
  }
  const litSheet = (k) => {
    const f = lit(rightOf(k)),
      b = lit(leftOf(k + 1));
    return f.pick || (f.lines && f.lines.length) ? { ...f, flat: 2 } : { lines: [], ...b, flat: 3 };
  };

  /* ===== The lie of the pages: steep at the spine, easing over to the edge, as in any thick open book ===== */
  let restL = new Float32Array(COLS),
    restR = new Float32Array(COLS),
    lay = {};
  function settleShape() {
    const P = progress(),
      open = air.length && air[0].k === 0 ? ease(air[0].p) : at > 0 || air.length ? 1 : 0,
      f = clamp((P - 1) / Math.max(1, last - 1)),
      few = 1.2 * clamp(P - 1), // even early in the book, a few pages lie on the left
      TL = few + f * (THICK - 3 - few),
      TR = THICK - TL,
      G = mix(TR, Math.min(TR, 0.7 + Math.min(TL, TR) * 0.16), open),
      ds = W / COLS;
    // The lowest page lies just above the cover, never level with it, or the cloth would show through.
    const solve = (out, T) => {
      let lo = -1.35,
        hi = 1.35;
      for (let i = 0; i < 22; i++) {
        const A = (lo + hi) / 2;
        let z = 0;
        for (let c = 0; c < COLS; c++) {
          const s = (c + 0.5) / COLS;
          z += Math.sin(A * Math.exp(-s / 0.1) - 0.05 * open * clamp(T / 3) * s) * ds;
        }
        if (z < Math.max(T, 0.35) - G) lo = A;
        else hi = A;
      }
      const A = (lo + hi) / 2;
      for (let c = 0; c < COLS; c++) {
        const s = (c + 0.5) / COLS;
        out[c] = A * Math.exp(-s / 0.1) - 0.05 * open * clamp(T / 3) * s;
      }
    };
    solve(restR, TR);
    solve(restL, TL);
    lay = { TL, TR, G, open };
  }
  const VB = new Float32Array((COLS + 1) * (ROWS + 1) * 8),
    EB = new Float32Array(((COLS + 1) * 4 + 4) * 8);
  function sheet(o, ang, z0, sx) {
    // lay out one sheet from the angle of each of its pieces
    const n = COLS + 1,
      ds = W / COLS;
    for (let r = 0; r <= ROWS; r++) {
      let x = 0,
        z = z0;
      for (let c = 0; c <= COLS; c++) {
        if (c) {
          const a = ang(c - 1, r);
          x += Math.cos(a) * ds * sx;
          z += Math.sin(a) * ds;
        }
        const i = (r * n + c) * 8;
        VB[i] = x;
        VB[i + 1] = H / 2 - (H * r) / ROWS;
        VB[i + 2] = z;
        VB[i + 6] = c / COLS;
        VB[i + 7] = r / ROWS;
      }
    }
    for (let r = 0; r <= ROWS; r++)
      for (let c = 0; c <= COLS; c++) {
        const a = (r * n + Math.max(0, c - 1)) * 8,
          b = (r * n + Math.min(COLS, c + 1)) * 8,
          d = (Math.min(ROWS, r + 1) * n + c) * 8,
          e = (Math.max(0, r - 1) * n + c) * 8,
          i = (r * n + c) * 8,
          ux = VB[b] - VB[a],
          uy = VB[b + 1] - VB[a + 1],
          uz = VB[b + 2] - VB[a + 2],
          vx = VB[e] - VB[d],
          vy = VB[e + 1] - VB[d + 1],
          vz = VB[e + 2] - VB[d + 2];
        let nx = uy * vz - uz * vy,
          ny = uz * vx - ux * vz,
          nz = ux * vy - uy * vx;
        const m = Math.hypot(nx, ny, nz) || 1;
        VB[i + 3] = nx / m;
        VB[i + 4] = ny / m;
        VB[i + 5] = nz / m;
      }
    put(o, VB);
  }
  /** A ribbon over the top of a page, near its outer corner. face is -1 for the back of a turning page. */
  function ribbon(o, ang, z0, sx, face) {
    const v = new Float32Array(3 * (SILK + 1) * 8),
      ds = W / COLS;
    for (let r = 0; r <= SILK; r++) {
      const along = (r / SILK) * 14 - 7.5; // from above the page, down into its empty margin
      const row = Math.min(ROWS, Math.round((clamp(along, 0, H) / H) * ROWS));
      let x = 0,
        z = z0,
        c = 0;
      for (; c * ds < 83; c++) {
        x += Math.cos(ang(c, row)) * ds;
        z += Math.sin(ang(c, row)) * ds;
      }
      const a = ang(c, row);
      for (let side = 0; side < 3; side++) {
        const out = side * 2.6,
          i = (r * 3 + side) * 8,
          notch = r === SILK && side !== 1 ? 2.2 : 0,
          up = face * (0.22 + (side === 1 ? 0.08 : 0));
        v.set(
          [
            (x + Math.cos(a) * out - Math.sin(a) * up) * sx,
            H / 2 - along - notch,
            z + Math.sin(a) * out + Math.cos(a) * up - Math.max(0, -along) * 0.3 * face,
            -Math.sin(a) * face * sx, 0, Math.cos(a) * face,
            side / 2, r / SILK,
          ],
          i,
        );
      }
    }
    put(o, v);
  }
  function stack(o, rest, sx, T) {
    // the cut edges of all the pages underneath
    const n = COLS + 1,
      ds = W / COLS;
    let x = 0,
      z = BOARD + lay.G;
    const w = (i, X, Y, Z, nx, ny, u, v, nz = 0) => EB.set([X, Y, Z, nx, ny, nz, u, v], i * 8);
    for (let c = 0; c <= COLS; c++) {
      if (c) {
        x += Math.cos(rest[c - 1]) * ds;
        z += Math.sin(rest[c - 1]) * ds;
      }
      const X = x * sx,
        h = Math.max(0, z - BOARD),
        v = h / THICK;
      w(c, X, -H / 2, BOARD, 0, -1, x, 0);
      w(c + n, X, -H / 2, BOARD + h - 0.02, 0, -1, x, v);
      w(c + n * 2, X, H / 2, BOARD, 0, 1, x, 0);
      w(c + n * 3, X, H / 2, BOARD + h - 0.02, 0, 1, x, v);
      if (c === COLS) {
        // Pages lower down reach further out, so the cut edge slopes and its layers show.
        const q = n * 4,
          low = Math.max(x, Math.min(W + 0.5, x + h * 0.45)),
          out = Math.hypot(h, low - x) || 1,
          nx = (sx * h) / out,
          nz = (low - x) / out;
        w(q, low * sx, -H / 2, BOARD, nx, 0, 0, 0, nz);
        w(q + 1, low * sx, H / 2, BOARD, nx, 0, H, 0, nz);
        w(q + 2, X, H / 2, BOARD + h - 0.02, nx, 0, H, v, nz);
        w(q + 3, X, -H / 2, BOARD + h - 0.02, nx, 0, 0, v, nz);
      }
    }
    put(o, EB);
  }

  /* ===== How a page moves =====
   "guide" is where the hand would put the paper. The paper itself is a grid of springs that chases the guide,
   so it bends when pulled fast, trails behind, and flutters a little as it lands. */
  function guide(l, p, c, v) {
    const s = (c + 0.5) / COLS,
      q = clamp(p - l.twist * (Math.hypot(v - l.corner, 0.18) - 0.18) * Math.sin(Math.PI * clamp(p)) * (0.3 + 0.7 * s)),
      a = Math.sin(Math.PI * q),
      b = Math.cos(Math.PI * q);
    return clamp(
      mix(restR[c], Math.PI - restL[c], ease(q)) +
        1.0 * a * (b * 1.6 * (Math.pow(s, 1.3) - 0.28) + 0.2 * Math.sin(6.283 * s)),
      restR[c],
      Math.PI - restL[c],
    );
  }
  function swing(l, dt) {
    const n = COLS,
      m = ROWS + 1,
      A = l.a,
      V = l.v,
      sub = 4,
      h = dt / sub,
      held = hold && hold.l === l;
    if (!l.g) l.g = new Float32Array(n * m);
    for (let r = 0; r < m; r++) for (let c = 0; c < n; c++) l.g[r * n + c] = guide(l, l.p, c, r / ROWS);
    let worst = 0;
    for (let t = 0; t < sub; t++)
      for (let r = 0; r < m; r++)
        for (let c = 0; c < n; c++) {
          const i = r * n + c,
            s = c / n,
            K = held ? mix(900, 520, s) : mix(520, 150, s),
            lap = (c ? A[i - 1] : A[i]) + (c < n - 1 ? A[i + 1] : A[i]) - 2 * A[i],
            row = (r ? A[i - n] : A[i]) + (r < m - 1 ? A[i + n] : A[i]) - 2 * A[i],
            gl_ = (c ? l.g[i - 1] : l.g[i]) + (c < n - 1 ? l.g[i + 1] : l.g[i]) - 2 * l.g[i];
          V[i] += ((l.g[i] - A[i]) * K + (lap - gl_) * 2600 + row * 900 - V[i] * mix(38, 17, s)) * h;
          A[i] += V[i] * h;
          const lo = restR[c],
            hi = Math.PI - restL[c];
          if (A[i] < lo) {
            A[i] = lo;
            V[i] *= -0.15;
          }
          if (A[i] > hi) {
            A[i] = hi;
            V[i] *= -0.15;
          }
          if (t === sub - 1) worst = Math.max(worst, Math.abs(l.g[i] - A[i]) + Math.abs(V[i]) * 0.03);
        }
    return worst;
  }

  /* ===== Camera ===== */
  const cam = { x: 0, y: 0, scale: 5, dist: 400, vp: null, eye: [0, 0, 0] },
    TILT = 0.2,
    FOV = 0.3; // a long lens a little above the book, so pages keep their shape
  function aim() {
    const w = view.clientWidth || 1,
      h = view.clientHeight || 1;
    narrow = w < 820;
    const wide = narrow ? W * 0.5 + 4 : W + 9,
      tall = H / 2 + (narrow ? 8 : 9),
      t = Math.tan(FOV / 2);
    cam.dist = (Math.max(wide / ((t * w) / h), tall / t) + 8) / zoom;
    cam.scale = h / (2 * t * cam.dist);
    place();
  }
  let zoom = 1, // how close the reader is. Only for the file's own pages: large text has its own size.
    pan = { x: 0, y: 0 }; // where they look while close
  const room = () => {
    const tall = Math.tan(FOV / 2) * cam.dist,
      wide = (tall * (view.clientWidth || 1)) / (view.clientHeight || 1);
    return { x: Math.max(0, W + 5 - wide), y: Math.max(0, H / 2 + 7 - tall) };
  };
  const camGoal = () => {
    const k = goalNow();
    return k === 0 ? W / 2 : zoom > 1 ? pan.x : narrow ? (side * W) / 2 : 0;
  };
  const tallGoal = () => (zoom > 1 && goalNow() ? pan.y : 0);
  function lookAt(x, y) {
    const most = room();
    pan = { x: clamp(x, -most.x, most.x), y: clamp(y, -most.y, most.y) };
    wake();
  }
  /** While close, start at the top of a page, or keep the spoken line in sight. */
  function follow(leaf, position = -1) {
    if (zoom === 1) return;
    const n = leaf ?? visible()[0],
      row = position >= 0 && pages[n] ? rowsOf(n, position)[0] : null,
      left = typeof n === "number" ? (sideOf(n) - 1) / 2 * W : 0;
    lookAt(left + (row ? (row.from + Math.min(W, row.to)) / 2 : W / 2), row ? H / 2 - row.y : H / 2);
  }
  function place() {
    const w = view.clientWidth || 1,
      h = view.clientHeight || 1;
    cam.eye = [cam.x, cam.y - Math.sin(TILT) * cam.dist, Math.cos(TILT) * cam.dist];
    cam.vp = mul(persp(FOV, w / h, 80, 4000), look(cam.eye, [cam.x, cam.y, 0], [0, 1, 0]));
  }
  const toScreen = (x, y, z) => {
    const m = cam.vp,
      w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w];
  };
  function onDesk(e) {
    // where the pointer touches the book
    const b = view.getBoundingClientRect(),
      nx = ((e.clientX - b.left) / b.width) * 2 - 1,
      ny = 1 - ((e.clientY - b.top) / b.height) * 2,
      t = Math.tan(FOV / 2),
      f = [0, Math.sin(TILT), -Math.cos(TILT)],
      u = [0, Math.cos(TILT), Math.sin(TILT)];
    const d = [(nx * t * b.width) / b.height, f[1] + u[1] * ny * t, f[2] + u[2] * ny * t],
      k = (BOARD + THICK * 0.6 - cam.eye[2]) / d[2];
    return {
      x: cam.eye[0] + d[0] * k,
      v: clamp(0.5 - (cam.eye[1] + d[1] * k) / H),
      nx,
      raw: 0.5 - (cam.eye[1] + d[1] * k) / H,
    };
  }
  function edgeAt(l, p) {
    let x = 0,
      z = BOARD + lay.G;
    const ds = W / COLS,
      v = l.corner;
    if (l.k === 0) {
      const a = Math.PI * ease(p);
      return toScreen(
        (W + RIM) * Math.cos(a),
        H / 2 - H * v,
        BOARD + THICK * (1 - ease(p)) + (W + RIM) * Math.sin(a),
      )[0];
    }
    for (let c = 0; c < COLS; c += 2) {
      const a = guide(l, p, c, v);
      x += Math.cos(a) * ds * 2;
      z += Math.sin(a) * ds * 2;
    }
    return toScreen(x, H / 2 - H * v, z)[0];
  }
  /** The word under a finger, following the curve of the paper. */
  function wordAt(e, near = false) {
    settleShape();
    const b = view.getBoundingClientRect(),
      t = Math.tan(FOV / 2),
      ny = 1 - ((e.clientY - b.top) / b.height) * 2,
      nx = ((e.clientX - b.left) / b.width) * 2 - 1;
    const d = [
      (nx * t * b.width) / b.height,
      Math.sin(TILT) + Math.cos(TILT) * ny * t,
      -Math.cos(TILT) + Math.sin(TILT) * ny * t,
    ];
    let z = BOARD + THICK * 0.6,
      x = 0,
      y = 0,
      along = 0;
    for (let i = 0; i < 4; i++) {
      const k = (z - cam.eye[2]) / d[2];
      x = cam.eye[0] + d[0] * k;
      y = cam.eye[1] + d[1] * k;
      const rest = x > 0 ? restR : restL;
      let far = 0;
      z = BOARD + lay.G;
      along = 0;
      for (let c = 0; c < COLS && far < Math.abs(x); c++) {
        far += (Math.cos(rest[c]) * W) / COLS;
        z += (Math.sin(rest[c]) * W) / COLS;
        along += W / COLS;
        if (far > Math.abs(x)) along -= (far - Math.abs(x)) / Math.cos(rest[c]);
      }
    }
    const n = x > 0 ? rightOf(at) : leftOf(at);
    if (!pages[n] || Math.abs(x) > W) return null;
    const px = x > 0 ? along : W - along,
      py = H / 2 - y;
    const under = pages[n].words.find((w) => px > w.x - 1 && px < w.x + w.w + 1 && py > w.y - w.fs && py < w.y + w.fs * 0.5);
    if (under || !near) return { px, word: under };
    // A finger wanders between lines and into the margin while it selects, so take the closest word.
    let best = null,
      least = Infinity;
    for (const w of pages[n].words) {
      if (w.i === null) continue;
      const far = Math.abs(py - (w.y - w.fs * 0.3)) * 3 + Math.max(0, w.x - px, px - w.x - w.w);
      if (far < least) [best, least] = [w, far];
    }
    const beside = best && Math.abs(py - (best.y - best.fs * 0.3)) < best.fs * 1.1 && px > best.x - 2.5 && px < best.x + best.w + 2.5;
    return { px, word: best, beside };
  }
  /* Selecting: from the word where the finger went down to the word where it is now. */
  let resting = 0; // the wait for a finger that rests on a word
  function beginRange(e) {
    clearTimeout(resting);
    if (!hold?.word) return;
    on.hand();
    drop();
    hold.range = true;
    sweep = 1;
    extend(e);
    view.classList.add("selecting");
    try { view.setPointerCapture(e.pointerId); } catch { /* It has already gone. */ }
  }
  function extend(e) {
    const word = wordAt(e, true)?.word;
    if (!word || word.i === null) return;
    const ends = [hold.word, word].sort((a, b) => a.i - b.i || a.start - b.start);
    range = { from: { i: ends[0].i, at: ends[0].start }, to: { i: ends[1].i, at: ends[1].start + ends[1].text.length } };
    wake();
  }
  function tapped(e) {
    const { px, word } = wordAt(e) || {};
    if (!word || word.i === null) return false;
    drop();
    on.tap(word.i, word.start + Math.floor(clamp((px - word.x) / word.w, 0, 0.999) * word.text.length), e.clientX, e.clientY);
    return true;
  }

  /* ===== Drawing ===== */
  const I = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    hinge = (a, z) => {
      const c = Math.cos(a),
        s = Math.sin(a);
      return new Float32Array([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, z, 1]);
    };
  let cur = null,
    quality = 1,
    moving = false,
    clock = 0; // cur = the light on show, blended while it changes
  const asNumbers = (L) => ({
    paper: lin(L.paper),
    white: lin(L.white),
    ink: lin(L.ink),
    mark: lin(L.mark),
    sun: norm(L.sun),
    sunCol: L.sunCol.slice(),
    sky: L.sky.slice(),
    wood: [L.wood],
    pool: [L.pool],
    kind: L.kind,
  });
  function draw() {
    if (!cur) return;
    settleShape();
    const dpr = Math.min(2, devicePixelRatio || 1),
      q = moving ? quality : 1,
      w = Math.round(view.clientWidth * dpr * q),
      h = Math.round(view.clientHeight * dpr * q);
    if (view.width !== w || view.height !== h) {
      view.width = w;
      view.height = h;
    }
    const lo = air.length ? air[0].k : at,
      hi = air.length ? air[air.length - 1].k + 1 : at,
      z0 = BOARD + lay.G,
      list = [],
      cov = air.find((l) => l.k === 0),
      cp = cov ? cov.swing : at > 0 || lo > 0 ? 1 : 0;
    const none = file ? tex.blank : tex.none,
      skin = file?.front ? 5 : 2; // a printed cover, or cloth
    const add = (s, m, mt, a, b, x) =>
      list.push(Object.assign({ s, m, mat: mt, a: a || none, b: b || none, flat: 0, lift: 0, lines: [] }, x));
    add(S.boardR, I, skin);
    sheet(S.R, (c) => restR[c], z0, 1);
    stack(S.edgeR, restR, 1, lay.TR);
    add(S.edgeR, I, 3);
    const R = rightOf(hi);
    add(S.R, I, 1, pic(R === "cover" ? rightOf(1) : R), null, { flat: 1, ...lit(R) });
    const ca = Math.PI * cp,
      cz = mix(BOARD + THICK + 0.05, BOARD, ease(cp));
    add(S.lid, hinge(ca, cz), skin, pic("cover"));
    add(S.spine, new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, mix(THICK + BOARD * 2, 0.7, cp), 0, 0, 0, 0, 1]), skin);
    if (cp > 0.5) {
      const l = Math.PI - ca;
      sheet(S.L, (c) => restL[c] * (cp === 1 ? 1 : 0), cp === 1 ? z0 : 0.06, -1);
      add(S.L, cp === 1 ? I : hinge(-l, cz), 1, null, null, {
        left: pic(leftOf(Math.max(1, lo))),
        flat: 1,
        ...lit(leftOf(Math.max(1, lo))),
      });
      if (lay.TL > 0.05) {
        stack(S.edgeL, restL, -1, lay.TL);
        add(S.edgeL, I, 3);
      }
    }
    let j = 0;
    const flying = air.filter((l) => l.k > 0);
    flying.forEach((l, i) => {
      const o = S.air[j++];
      sheet(o, (c, r) => l.a[r * COLS + c], z0 + 0.05 + 0.1 * mix(flying.length - 1 - i, i, l.p), 1);
      add(o, I, 1, pic(rightOf(l.k)), pic(leftOf(l.k + 1)), {
        lift: ease(Math.sin(Math.PI * clamp(l.p)) * 1.6),
        ...litSheet(l.k),
      });
    });

    let silk = 0;
    const hang = (n, ang, z, sx, face) => {
      const o = ribbons.has(n) && S.ribbons[silk++];
      if (!o) return;
      ribbon(o, ang, z, sx, face);
      add(o, I, 6, null, null, { dye: lin(RIBBONS[ribbons.get(n)] || RIBBONS.red) });
    };
    if (at > 0 || lo > 0) {
      hang(R, (c) => restR[c], z0, 1, 1);
      if (cp === 1) hang(leftOf(Math.max(1, lo)), (c) => restL[c], z0, -1, 1);
      flying.forEach((l, i) => {
        const z = z0 + 0.05 + 0.1 * mix(flying.length - 1 - i, i, l.p);
        hang(rightOf(l.k), (c, r) => l.a[r * COLS + c], z, 1, 1);
        hang(leftOf(l.k + 1), (c, r) => l.a[r * COLS + c], z, 1, -1);
      });
    }

    const sun = cur.sun,
      sw = 178,
      SP = mul(ortho(sw, sw, 10, 620), look([sun[0] * 300, sun[1] * 300, sun[2] * 300], [0, 0, 0], [0, 1, 0]));
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tex.shadow.f);
    gl.viewport(0, 0, tex.shadow.w, tex.shadow.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(dark.p);
    gl.uniformMatrix4fv(dark.u.SP, false, SP);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.2, 2);
    list.forEach((o) => {
      gl.uniformMatrix4fv(dark.u.M, false, o.m);
      gl.bindVertexArray(o.s.vao);
      gl.drawElements(gl.TRIANGLES, o.s.n, gl.UNSIGNED_SHORT, 0);
    });
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.03, 0.015, 0.01, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const u = main.u;
    gl.useProgram(main.p);
    gl.uniformMatrix4fv(u.VP, false, cam.vp);
    gl.uniformMatrix4fv(u.SP, false, SP);
    gl.uniform3fv(u.eye, cam.eye);
    ["sun", "sunCol", "sky", "paper", "white", "ink", "mark"].forEach((k) => gl.uniform3fv(u[k], cur[k]));
    gl.uniform3fv(u.cloth, cloth);
    gl.uniform4f(u.foot, -(W + RIM) * ease(cp), -H / 2 - RIM, W + RIM, H / 2 + RIM);
    gl.uniform1f(u.exact, file ? 1 : 0);
    gl.uniform1f(u.tall, H);
    gl.uniform1f(u.thick, THICK);
    gl.uniform1f(u.wood, cur.wood[0]);
    gl.uniform1f(u.pool, cur.pool[0]);
    gl.uniform1f(u.kind, cur.kind);
    gl.uniform1f(u.time, clock);
    gl.uniform1f(u.taps, soft || (moving && quality < 0.75) ? 6 : 14);
    gl.uniform2f(u.poolAt, 34, 26);
    gl.uniform1f(u.sweep, sweep);
    [
      ["A", 0],
      ["B", 1],
      ["desk", 2],
      ["shade", 3],
    ].forEach(([k, i]) => gl.uniform1i(u[k], i));
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tex.wood);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tex.shadow.t);
    add(S.desk, I, 0);
    list.forEach((o) => {
      gl.uniformMatrix4fv(u.M, false, o.m);
      gl.uniform1i(u.mat, o.mat);
      if (o.dye) gl.uniform3fv(u.dye, o.dye);
      gl.uniform1f(u.flatness, o.flat);
      gl.uniform1f(u.lift, o.lift);
      gl.uniform4fv(u.pick, o.pick || NO_PICK);
      gl.uniform1i(u.nLines, Math.min(48, o.lines.length));
      if (o.lines.length) gl.uniform4fv(u.lines, new Float32Array(o.lines.slice(0, 48).flat()));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, o.a);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, o.left || o.b);
      gl.bindVertexArray(o.s.vao);
      gl.drawElements(gl.TRIANGLES, o.s.n, gl.UNSIGNED_SHORT, 0);
    });
  }

  /* ===== The clock. Nothing is drawn while nothing moves. If your computer struggles, moving frames get simpler and the still book stays sharp. ===== */
  let running = false,
    prev = 0,
    slow = 16,
    good = 0,
    fade = null,
    waited = 0;
  function wake() {
    if (!running && shown) {
      running = true;
      prev = 0;
      requestAnimationFrame(frame);
    }
  }
  function frame(t) {
    if (!shown) {
      running = false;
      return;
    }
    const real = prev ? t - prev : 16,
      dt = Math.min(0.034, real / 1000);
    prev = t;
    let busy = false;
    clock += Math.min(0.1, real / 1000);
    for (const l of air.slice()) {
      if (l.move) {
        const m = l.move,
          k = clamp((t - (m.t0 = m.t0 || t)) / m.ms);
        l.p = clamp(m.from + (l.goal - m.from) * (m.far ? ease(k) * 0.55 + k * 0.45 : 1 - Math.pow(1 - k, 2.2)));
        if (k >= 1) {
          l.move = null;
          l.p = l.goal;
        }
      }
      if (l.k === 0) {
        l.sv += ((ease(l.p) - l.swing) * 260 - l.sv * 26) * dt;
        l.swing += l.sv * dt;
        if (l.swing > 1) {
          l.swing = 1;
          l.sv *= -0.18;
        }
        if (l.swing < 0) {
          l.swing = 0;
          l.sv *= -0.18;
        }
        if (!l.move && !(hold && hold.l === l) && Math.abs(l.swing - l.goal) < 0.0008 && Math.abs(l.sv) < 0.02)
          l.still = true;
      } else {
        settleShape();
        const off = swing(l, dt);
        if (!l.move && !(hold && hold.l === l) && !l.peek && off < 0.02) l.still = true;
      }
      busy = busy || !l.peek || !!l.move || !l.still;
    }
    if (air.length && air.every((l) => l.still)) land();
    const cx = camGoal();
    if (Math.abs(cx - cam.x) > 0.02) {
      cam.x += (cx - cam.x) * (calm.matches ? 1 : 1 - Math.exp(-dt * 4.6));
      busy = true;
    } else cam.x = cx;
    const cy = tallGoal();
    if (Math.abs(cy - cam.y) > 0.02) {
      cam.y += (cy - cam.y) * (calm.matches || (hold && hold.look) ? 1 : 1 - Math.exp(-dt * 4.6));
      busy = true;
    } else cam.y = cy;
    place();
    if (sweep < 1) {
      sweep = calm.matches ? 1 : Math.min(1, sweep + dt * 2.2);
      busy = true;
    }
    if (fade) {
      const k = clamp((t - (fade.t0 = fade.t0 || t)) / 700),
        e = ease(k);
      ["paper", "white", "ink", "mark", "sun", "sunCol", "sky", "wood", "pool"].forEach((n) => {
        cur[n] = fade.a[n].map((v, i) => mix(v, fade.b[n][i], e));
      });
      cur.sun = norm(cur.sun);
      if (k >= 0.5) cur.kind = fade.b.kind;
      if (k >= 1) {
        cur = fade.b;
        fade = null;
      }
      busy = true;
    }
    if (busy || air.length) {
      slow = mix(slow, Math.min(real, 120), 0.12);
      if (slow > 24 && quality > (file ? 0.7 : 0.5)) {
        quality = Math.max(file ? 0.7 : 0.5, quality - 0.16);
        slow = 16;
        good = 0;
      }
    }
    const alive = !calm.matches && !soft && cur.kind > 0 && !document.hidden && quality > 0.7; // drifting light, only if there is power to spare
    moving = busy;
    waited++;
    if (busy || waited % 2 === 0) draw();
    if (busy || air.some((l) => !l.still || l.peek) || alive) requestAnimationFrame(frame);
    else {
      running = false;
      moving = false;
      draw();
    }
  }

  /* ===== Turning ===== */
  function lift(k, p) {
    settleShape();
    const n = COLS * (ROWS + 1),
      l = {
        k,
        p,
        goal: p,
        from: p,
        swing: p,
        sv: 0,
        corner: 0.8,
        twist: 0.2,
        a: new Float32Array(n),
        v: new Float32Array(n),
        still: false,
      };
    for (let i = 0; i < n; i++) l.a[i] = p ? Math.PI - restL[i % COLS] : restR[i % COLS];
    air.push(l);
    air.sort((a, b) => a.k - b.k);
    return l;
  }
  let waiting = []; // told when the page has landed
  const settled = () => {
    const all = waiting;
    waiting = [];
    all.forEach((done) => done());
  };
  function land() {
    at = goalNow();
    air = [];
    if (!soft && quality < 1 && slow < 18 && ++good > 3) {
      quality = Math.min(1, quality + 0.16);
      good = 0;
    }
    after();
    settled();
  }
  function finishAll() {
    if (!air.length) return;
    air.forEach((l) => {
      l.p = l.goal;
    });
    land();
  }
  let told = "";
  function after() {
    const key = goalNow() + ":" + visible();
    if (key !== told) {
      told = key;
      on.change();
      prepare();
    }
    wake();
  }
  function glide(l, goal, ms) {
    l.goal = goal;
    l.still = false;
    l.peek = false;
    l.move = { from: l.p, ms, far: Math.abs(goal - l.p) > 0.8 };
    after();
  }

  /** Go to a page (-1 is the cover). The promise ends when the page lands, or soon after if the tab is hidden. */
  function show(leaf) {
    drop();
    if (zoom > 1) setTimeout(() => shown && follow(leaf, now));
    const from = goalNow(),
      to = openingOf(leaf),
      dir = to - from,
      wanted = sideOf(leaf);
    if (calm.matches || document.hidden || Math.abs(dir) > 1) {
      finishAll();
      at = to;
      side = wanted;
      if (calm.matches) cam.x = camGoal();
      after();
      return Promise.resolve();
    }
    if (!dir) {
      side = wanted;
      after();
      return new Promise((done) => setTimeout(done, 400));
    }
    const k = dir > 0 ? from : to;
    let l = air.find((x) => x.k === k);
    if ((!l && air.some((x) => x.goal !== (dir > 0 ? 1 : 0))) || (!l && air.length > 3)) {
      finishAll();
      l = null;
    }
    if (!l) {
      l = lift(k, dir > 0 ? 0 : 1);
      l.corner = 0.68 + Math.random() * 0.27;
      l.twist = 0.16 + Math.random() * 0.12;
    }
    side = wanted;
    rustle(k === 0);
    glide(l, dir > 0 ? 1 : 0, k === 0 ? TIME * 1.1 : TIME);
    return new Promise((done) => {
      waiting.push(done);
      setTimeout(done, 2000);
    });
  }
  /** The page one turn away, or null at either end. */
  function beyond(dir) {
    const k = goalNow();
    if (narrow) {
      const leaf = (k === 0 ? first - 1 : side > 0 ? rightOf(k) : leftOf(k)) + dir;
      return leaf < first - 1 || leaf >= pages.length ? null : leaf;
    }
    if (k + dir < 0 || k + dir > last) return null;
    if (k + dir === 0) return -1;
    return typeof leftOf(k + dir) === "number" ? leftOf(k + dir) : rightOf(k + dir);
  }
  function turn(dir) {
    const leaf = beyond(dir);
    if (leaf === null) return false;
    on.hand();
    show(leaf);
    return true;
  }

  /* ===== Hands ===== */
  let hold = null;
  const peeking = () => air.find((l) => l.peek);
  const drop = () => {
    const l = peeking();
    if (l) glide(l, l.from, 260);
  };
  view.addEventListener("pointerdown", (e) => {
    if (e.button || air.some((l) => !l.peek)) return;
    const s = onDesk(e);
    if (hold && e.pointerType === "touch" && !hold.l) {
      // A second finger: bring the page closer, or further away.
      hold.pinch = { id: e.pointerId, x: e.clientX, y: e.clientY, far: Math.hypot(e.clientX - hold.x, e.clientY - hold.y) };
      return;
    }
    // Between two lines or two words, the closest word is meant. The margins belong to the page.
    const touched = at > 0 ? wordAt(e, true) : null;
    const word = touched && touched.beside !== false ? touched.word : null;
    hold = { id: e.pointerId, x: e.clientX, y: e.clientY, s, side: s.x > 0 || at === 0 ? 1 : -1, speed: 0, word: word && word.i !== null ? word : null };
    // A finger that rests on a word selects. One that moves at once turns the page, unless the highlighter is out.
    clearTimeout(resting);
    if (hold.word && e.pointerType !== "mouse" && !marker) resting = setTimeout(() => {
      beginRange(e);
      navigator.vibrate?.(12);
    }, 380);
  });
  // While a finger selects, the page under it must not scroll.
  view.addEventListener("touchmove", (e) => { if (hold?.range || (marker && hold?.word)) e.preventDefault(); }, { passive: false });
  view.addEventListener("contextmenu", (e) => { if (hold?.range) e.preventDefault(); });
  view.addEventListener("pointermove", (e) => {
    const s = onDesk(e);
    if (hold?.pinch) {
      const p = hold.pinch;
      if (e.pointerId === p.id) Object.assign(p, { x: e.clientX, y: e.clientY });
      else Object.assign(hold, { x: e.clientX, y: e.clientY });
      const by = Math.hypot(p.x - hold.x, p.y - hold.y) / (p.far || 1);
      if (by > 1.3 || by < 0.77) {
        p.far *= by;
        on.zoom(by > 1 ? 1 : -1);
      }
      return;
    }
    if (hold && hold.id === e.pointerId) {
      if (hold.range) return extend(e);
      if (Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 6) {
        clearTimeout(resting);
        // A mouse on a word selects, as it does everywhere else. The margins still turn the page.
        if (hold.word && !hold.l && !hold.look && (marker || e.pointerType === "mouse")) return beginRange(e);
      }
      if (zoom > 1 && at > 0) {
        const [dx, dy] = [e.clientX - hold.x, e.clientY - hold.y];
        if (!hold.look && Math.hypot(dx, dy) < 7) return;
        if (!hold.look) hold.look = { ...pan };
        lookAt(hold.look.x - dx / cam.scale, hold.look.y + dy / cam.scale);
        cam.x = pan.x;
        view.classList.add("held");
        return;
      }
      if (!hold.l) {
        const dx = e.clientX - hold.x;
        if (Math.abs(dx) < 7 || calm.matches) return;
        const dir = narrow && at > 0 ? (dx < 0 ? 1 : -1) : hold.side;
        if (dx * dir > 0) return;
        on.hand();
        if (narrow && at > 0 && ((dir > 0 && side < 0) || (dir < 0 && side > 0 && at > 1))) {
          hold.pan = dir;
          return;
        }
        const k = dir > 0 ? at : at - 1;
        if (k < 0 || k >= last) {
          hold = null;
          return;
        }
        let l = peeking();
        if (!l || l.k !== k) {
          finishAll();
          l = lift(k, dir > 0 ? 0 : 1);
        }
        l.peek = false;
        l.move = null;
        l.still = false;
        l.corner = hold.s.v;
        hold.l = l;
        hold.dir = dir;
        hold.off = edgeAt(l, l.p) - hold.s.nx;
        if (view.setPointerCapture)
          try {
            view.setPointerCapture(e.pointerId);
          } catch (_) {}
        view.classList.add("held");
        rustle(k === 0, 0.55);
      }
      const l = hold.l,
        keep = clamp(1 - Math.abs(s.nx - hold.s.nx) / 0.7),
        want = narrow ? hold.s.nx + hold.off + (s.nx - hold.s.nx) * 1.7 : s.nx + hold.off * keep;
      let a = 0,
        b = 1;
      for (let i = 0; i < 14; i++) {
        const m = (a + b) / 2;
        if (edgeAt(l, m) > want) a = m;
        else b = m;
      }
      const p = (a + b) / 2;
      hold.speed = mix(hold.speed, p - l.p, 0.5);
      hold.t = e.timeStamp;
      l.p = p;
      l.goal = p > 0.5 ? 1 : 0;
      l.corner = mix(l.corner, s.v, 0.06);
      l.twist = clamp(0.2 + (s.v - hold.s.v) * 0.6, 0.08, 0.42);
      wake();
      return;
    }
    if (e.pointerType !== "mouse" || reading || calm.matches || narrow || at === 0) return;
    const near = Math.abs(s.x) > W * 0.86 && Math.abs(s.x) < W * 1.05 && s.raw > 0 && s.raw < 1,
      sd = s.x > 0 ? 1 : -1,
      k = sd > 0 ? at : at - 1;
    let l = peeking();
    if (l && (!near || l.k !== k)) drop();
    else if (l) {
      l.corner = mix(l.corner, s.v, 0.2);
      wake();
    } else if (near && !air.length && k >= 1 && k < last) {
      l = lift(k, sd > 0 ? 0 : 1);
      l.corner = s.v;
      l.twist = 0.3;
      glide(l, sd > 0 ? 0 : 1, 300);
      l.peek = true;
      l.move = null;
      l.p = sd > 0 ? 0.15 : 0.85;
      l.goal = l.from;
      wake();
    }
  });
  function release(e) {
    if (!hold || (hold.id !== e.pointerId && hold.pinch?.id !== e.pointerId)) return;
    const h = hold;
    hold = null;
    clearTimeout(resting);
    view.classList.remove("held", "selecting");
    if (h.range) {
      if (e.type === "pointercancel" || !range) choose(null);
      else on.range({ ...range }, e.clientX, e.clientY);
      return;
    }
    if (h.look || h.pinch) return;
    if (h.l) {
      const l = h.l,
        quick = Math.abs(h.speed) > 0.01 && e.timeStamp - (h.t || 0) < 90,
        goal =
          e.type === "pointercancel"
            ? h.dir > 0
              ? 0
              : 1
            : quick
              ? h.speed > 0
                ? 1
                : 0
              : h.dir > 0
                ? l.p > 0.34
                  ? 1
                  : 0
                : l.p < 0.66
                  ? 0
                  : 1;
      if (goal === (h.dir > 0 ? 1 : 0)) side = h.dir > 0 ? (l.k === 0 ? 1 : -1) : 1;
      glide(l, goal, 260 + 620 * Math.abs(goal - l.p));
    } else if (h.pan) turn(h.pan);
    else if (Math.abs(e.clientX - h.x) <= 7 && at > 0 && h.s.raw > -0.07 && h.s.raw < 0.1 && Math.abs(h.s.x) > W * 0.76
      && Math.abs(h.s.x) < W + 4 && !wordAt(e)?.word) {
      // The top corner of a page is where its ribbon goes.
      const n = h.s.x > 0 ? rightOf(at) : leftOf(at);
      drop();
      if (pages[n]) on.corner(n, e.clientX, e.clientY);
    } else if (Math.abs(e.clientX - h.x) > 7 || h.s.raw < 0 || h.s.raw > 1 || Math.abs(h.s.x) > W + 4) return;
    else if (at === 0) {
      if (h.s.x > 0) turn(1);
    } else if (tapped(e)) return;
    else if (!narrow && Math.abs(h.s.x) > W * 0.86) {
      on.hand();
      const l = peeking();
      if (l) {
        side = l.from ? 1 : -1;
        rustle(false);
        glide(l, l.from ? 0 : 1, TIME * 0.85);
      } else turn(h.side);
    } else {
      drop();
      on.miss();
    }
  }
  function choose(next) {
    range = next;
    if (next) sweep = 1;
    wake();
  }
  view.addEventListener("pointerup", release);
  view.addEventListener("pointercancel", release);
  view.addEventListener("wheel", (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      if (Math.abs((wheel += e.deltaY)) < 60) return;
      on.zoom(wheel < 0 ? 1 : -1);
      wheel = 0;
    } else if (zoom > 1) {
      e.preventDefault();
      lookAt(pan.x + e.deltaX / cam.scale, pan.y - e.deltaY / cam.scale);
    }
  }, { passive: false });
  let wheel = 0;
  view.addEventListener("pointerleave", () => {
    if (!hold) drop();
  });

  /* ===== The sound of paper, made from filtered noise ===== */
  let audio = null,
    loud = true;
  function rustle(hard, amount = 1) {
    if (!loud) return;
    try {
      audio = audio || new AudioContext();
      audio.resume();
      const n = (audio.sampleRate * 0.7) | 0,
        b = audio.createBuffer(1, n, audio.sampleRate),
        d = b.getChannelData(0);
      let crisp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        if (Math.random() < 0.004) crisp = Math.random();
        crisp *= 0.994;
        d[i] =
          (Math.random() * 2 - 1) *
          (Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 2) * 0.35 + crisp * 0.65 * (1 - t));
      }
      const s = audio.createBufferSource(),
        f = audio.createBiquadFilter(),
        g = audio.createGain(),
        T = audio.currentTime;
      s.buffer = b;
      f.type = "bandpass";
      f.Q.value = 0.7;
      f.frequency.setValueAtTime(hard ? 500 : 1900, T);
      f.frequency.linearRampToValueAtTime(hard ? 260 : 4200, T + 0.35);
      f.frequency.linearRampToValueAtTime(hard ? 160 : 1300, T + 0.7);
      g.gain.value = (hard ? 0.3 : 0.13) * amount;
      s.connect(f).connect(g).connect(audio.destination);
      s.start();
    } catch (_) {}
  }

  /* ===== What app.js can ask for ===== */
  let scale = 0;
  let cloth = [0.013, 0.015, 0.052];
  function goTo(leaf) {
    at = openingOf(leaf);
    side = sideOf(leaf);
    told = "";
  }
  /** Fit the canvas and split again if the type size on the page has changed. */
  function layOut(textSize, position) {
    if (!story || !view.clientWidth) return;
    const wasNarrow = narrow;
    aim();
    if (file) {
      if (scale !== cam.scale || narrow !== wasNarrow) finishAll();
      scale = cam.scale;
      cam.x = camGoal();
      cam.y = tallGoal();
      place();
      prepare();
      return after();
    }
    const next = clamp(textSize / cam.scale, 3.4, 11);
    if (Math.abs(next - size) > 0.01 || !pages.length || narrow !== wasNarrow || scale !== cam.scale) {
      const closed = goalNow() === 0;
      finishAll();
      scale = cam.scale;
      if (Math.abs(next - size) > 0.01 || !pages.length) {
        size = next;
        split();
        last = Math.floor(pages.length / 2) + 1;
        stamp++;
      }
      const leaf = closed ? -1 : where[position] ? where[position].leaf : 0;
      goTo(leaf);
    }
    cam.x = camGoal();
    place();
    after();
  }
  function forget() {
    clearTimeout(queue);
    turnOf++;
    for (const made of set.values()) gl.deleteTexture(made.t);
    set.clear();
  }
  /** The colour along the spine side of a cover picture, for the parts of the cover it does not reach. */
  function colourOf(front) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(front, 0, 0, front.width * 0.06, front.height, 0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => Math.pow(v / 255, 2.2) * 0.9);
  }
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  soft = /swiftshader|llvmpipe|software/i.test(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "");
  build();
  cur = asNumbers(LIGHTS.lamp);
  if (soft) quality = 0.6;
  document.addEventListener("visibilitychange", wake);
  view.addEventListener("webglcontextlost", () => {
    shown = false;
    on.lost();
  });

  return {
    /** story: { title, language, blocks: [{ kind, source, sentences: [{ position, text }] }] } */
    async open(next, textSize, position, closed) {
      await document.fonts.load("20px Tiro", next.title + "aअ");
      const same = story && file && next.file === file; // the same pages, with more of them read
      if (story && next.file !== file) forget();
      story = next;
      file = next.file || null;
      if (!same) zoom = 1;
      view.style.touchAction = zoom > 1 ? "none" : "";
      pages = same ? pages : [];
      first = file?.front ? 1 : 0;
      shift = file ? file.shift : 0;
      const tall = file ? clamp(file.shape, 0.5, 1.7) * W : TYPED;
      if (tall !== H) {
        H = tall;
        bind();
      }
      cloth = file?.front ? colourOf(file.front) : [0.013, 0.015, 0.052];
      air = [];
      if (file) {
        THICK = clamp(file.count * 0.036, 2.5, 15);
        followFile();
        last = Math.max(1, openingOf(pages.length - 1));
        if (!same) goTo(closed ? -1 : where[position]?.leaf ?? 0);
        now = -1;
        shown = true;
        told = "";
        stamp++;
        return layOut(textSize, position);
      }
      THICK = 14;
      scale = 0;
      now = -1;
      picked = range = null;
      shown = true;
      at = closed ? 0 : 1;
      stamp++;
      layOut(textSize, position);
    },
    close() {
      shown = false;
      story = file = null;
      forget();
    },
    layOut,
    show,
    turn,
    visible,
    canTurn: (dir) => beyond(dir) !== null,
    closed: () => goalNow() === 0,
    /** Is a page moving, or in the reader's hand? */
    busy: () => air.length > 0 || Boolean(hold),
    total: () => pages.length,
    where: (position) => where[position],
    /** The blocks on show that are notes, not story. */
    /** Can the words on show be tapped? Not on a scan: only the PDF's own text says where its letters are. */
    tappable: () => visible().some((n) => !file || !pages[n].runs || pages[n].words.length),
    notes: () => visible().flatMap((n) => [...(pages[n].notes || [])]),
    source: () => (pages[visible()[0] ?? 0] || {}).source,
    light(name) {
      const to = asNumbers(LIGHTS[name]);
      if (calm.matches || !shown) {
        cur = to;
        fade = null;
      } else fade = { a: Object.assign({}, cur), b: to };
      wake();
    },
    spoken(position) {
      if (position !== now) {
        now = position;
        sweep = 0;
        if (position >= 0 && visible().includes(where[position]?.leaf)) follow(where[position].leaf, position);
        wake();
      }
    },
    pick(next) {
      picked = next;
      wake();
    },
    /** Is this sentence in the lower half of its page? */
    low(position) {
      const rows = where[position] && pages[where[position].leaf] ? rowsOf(where[position].leaf, position) : [];
      return rows.length > 0 && rows.at(-1).y > H * 0.45;
    },
    /** Show words as selected: { from: { i, at }, to: { i, at } }, or null. */
    choose,
    /** Take the highlighter in hand, or put it down. */
    marker(next) {
      marker = next;
      view.classList.toggle("marker", next);
    },
    /** marks: the colour of each highlighted sentence. spans: its letters, when it is only a part.
     * notes: sentences with a note. pages: the ribbon on each page. */
    keepsakes({ marks: nextMarks, spans: nextSpans, notes, pages: nextRibbons }) {
      ribbons = new Map(nextRibbons);
      const same = nextMarks.size === marks.size && notes.size === noted.size
        && [...nextMarks].every(([i, name]) => marks.get(i) === name && String(spans.get(i)) === String(nextSpans.get(i)))
        && [...notes].every((i) => noted.has(i));
      if (!same) {
        marks = new Map(nextMarks);
        spans = new Map(nextSpans);
        noted = new Set(notes);
        stamp++;
        if (shown) prepare();
      }
      wake();
    },
    /** Come closer to the file's own pages: 1 shows the whole book. */
    zoom(next) {
      if (next === zoom || !file) return;
      const from = zoom;
      zoom = next;
      aim();
      if (zoom === 1) pan = { x: 0, y: 0 };
      else if (from === 1) follow(where[now]?.leaf, now);
      else lookAt(pan.x, pan.y);
      view.style.touchAction = zoom > 1 ? "none" : "";
      layOut(size, 0);
      wake();
    },
    /** Look around while close, in screens. */
    pan: (x, y) => lookAt(pan.x + (x * view.clientWidth) / cam.scale, pan.y - (y * view.clientHeight) / cam.scale),
    reading(next) {
      reading = next;
    },
    sound(next) {
      loud = next;
    },
  };
}
