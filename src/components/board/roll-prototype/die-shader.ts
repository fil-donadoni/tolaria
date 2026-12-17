// PROTOTYPE (throwaway, issue #11680) — variants B and C: the die traced in one
// small WebGL2 fragment shader. No library, no model file: twenty planes, a
// numeral sheet drawn on a 2D canvas, and a made-up studio to reflect.
import { FACES, INRADIUS, type M3 } from "./die-solid";

const VERT = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const FRAG = `#version 300 es
precision highp float;
uniform vec3 N[20],X[20],Y[20];
uniform mat3 turn;        // die -> world
uniform vec3 hue;
uniform float px,glow;
uniform int glass,top;
uniform sampler2D sheet;
out vec4 frag;
const float R=${INRADIUS};
const float CAM=9.;

float box(vec2 p,vec2 b,float s){vec2 d=smoothstep(b+s,b-s,abs(p));return d.x*d.y;}
// the studio, in world axes (y down, z to the viewer)
vec3 room(vec3 d){
  vec3 c=mix(vec3(.060,.066,.080),vec3(.006,.007,.009),smoothstep(-.7,.6,d.y));
  // key: a tall window, up and to the left, split by a bar
  vec3 k=normalize(vec3(-.55,-.72,.42));
  vec3 kx=normalize(cross(vec3(0,1,0),k)),ky=cross(k,kx);
  float f=dot(d,k);
  if(f>0.){vec2 q=vec2(dot(d,kx),dot(d,ky))/f;
    c+=vec3(1.,.94,.82)*3.4*box(q,vec2(.46,.62),.09)*(1.-.75*box(q,vec2(.035,2.),.02));}
  // fill: soft, above the viewer
  c+=vec3(.75,.82,1.)*.30*pow(max(dot(d,normalize(vec3(.35,-.5,.8))),0.),5.);
  // rim: the seat's colour, low and to the right
  c+=hue*2.3*pow(max(dot(d,normalize(vec3(.86,.42,-.1))),0.),5.);
  c+=hue*.5*pow(max(dot(d,normalize(vec3(-.8,.6,-.1))),0.),6.);
  return c;
}
// numeral sheet: r = the glyph, g = the same, blurred (for the sunken edge)
vec2 ink(int f,vec3 p){
  vec2 q=vec2(dot(p,X[f]),dot(p,Y[f]))/.62+.5;
  if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return vec2(0);
  return textureLod(sheet,(q+vec2(f%5,f/5))/vec2(5.,4.),0.).rg;
}
vec3 soften(int f,vec3 p,float w){
  vec3 n=N[f];
  for(int i=0;i<20;i++){if(i==f)continue;
    float e=1.-smoothstep(0.,w,R-dot(p,N[i]));n+=N[i]*e*e;}
  return normalize(n);
}
bool enter(vec3 o,vec3 d,out float t,out int f){
  float a=-1e9,b=1e9;f=0;
  for(int i=0;i<20;i++){float v=dot(d,N[i]),g=R-dot(o,N[i]);
    if(v<0.){float s=g/v;if(s>a){a=s;f=i;}}
    else if(v>0.)b=min(b,g/v);
    else if(g<0.)return false;}
  t=a;return a<b;
}
int leave(vec3 o,vec3 d,out float t){
  t=1e9;int f=0;
  for(int i=0;i<20;i++){float v=dot(d,N[i]);if(v<=1e-4)continue;
    float s=(R-dot(o,N[i]))/v;if(s<t){t=s;f=i;}}
  return f;
}
float schlick(float c,float f0){return f0+(1.-f0)*pow(1.-clamp(c,0.,1.),5.);}

vec4 shade(vec2 uv){
  vec3 o=vec3(0,0,CAM)*turn,d=normalize(vec3(uv,-CAM))*turn;
  float t;int f;
  if(!enter(o,d,t,f))return vec4(0);
  vec3 p=o+d*t;
  vec2 m=ink(f,p);
  float e=.006;
  vec2 g=vec2(ink(f,p+X[f]*e).g-m.g,ink(f,p+Y[f]*e).g-m.g);
  vec3 n=soften(f,p,glass==1?.030:.042);
  vec3 cut=normalize(n+(X[f]*g.x+Y[f]*g.y)*(glass==1?.8:.9));
  vec3 nw=turn*cut,dw=turn*d;
  vec3 refl=room(reflect(dw,nw));
  float F=schlick(-dot(dw,nw),glass==1?.045:.07);
  vec3 lamp=normalize(vec3(-.55,-.72,.42));
  float lam=max(dot(nw,lamp),0.);
  vec3 c;
  if(glass==1){
    vec3 thr=vec3(1),rd=refract(d,n,1./1.48),ro=p;c=vec3(0);
    vec3 soak=(1.-hue)*1.15+.06;
    for(int i=0;i<5;i++){
      float s;int b=leave(ro,rd,s);
      ro+=rd*s;thr*=exp(-soak*s);
      float back=ink(b,ro).r;
      c+=thr*back*vec3(.95,.9,.8)*.07;thr*=1.-back*.3;
      vec3 bn=-soften(b,ro,.05);
      vec3 outd=refract(rd,bn,1.48);
      if(dot(outd,outd)>0.){
        float Fo=schlick(dot(outd,-bn),.045);
        c+=thr*(1.-Fo)*room(turn*outd)*1.7;thr*=max(Fo,.22);}
      rd=reflect(rd,bn);
    }
    c+=hue*.07;
    c=c*(1.-F)+refl*F*1.6;
  }else{
    // black stone: almost no body colour, all of it is reflection
    float vein=.5+.5*sin(dot(p,vec3(7.,11.,5.))+3.*sin(dot(p,vec3(9.,-4.,6.))));
    c=vec3(.0045,.005,.0065)*(.5+vein)+vec3(.007,.0075,.009)*lam;
    c+=refl*F*2.3+refl*.02;
  }
  // numerals: ivory set into the face; the winner's takes the seat's colour
  vec3 ivory=vec3(.90,.83,.69)*(.34+.85*lam)+refl*.05;
  float won=f==top?glow:0.;
  ivory=mix(ivory,hue*1.25+.18,won);
  c=mix(c,ivory,m.r);
  c+=hue*won*m.g*(1.-m.r)*.75;
  return vec4(c,1);
}
void main(){
  vec4 s=vec4(0);
  for(int i=0;i<9;i++){
    vec2 j=(vec2(i%3,i/3)-1.)/3.;
    vec2 uv=(gl_FragCoord.xy+j)/px*2.-1.;uv.y=-uv.y;
    vec4 k=shade(uv*1.05);
    k.rgb=k.rgb*(1.+k.rgb*.08)/(1.+k.rgb*.75);
    s+=vec4(pow(max(k.rgb,0.),vec3(1./2.2))*k.a,k.a);
  }
  frag=s/9.;
}`;

function numeralSheet(): HTMLCanvasElement {
    const cell = 256;
    const draw = (blur: number) => {
        const c = document.createElement("canvas");
        c.width = cell * 5;
        c.height = cell * 4;
        const g = c.getContext("2d")!;
        g.fillStyle = "#fff";
        g.textAlign = "center";
        g.textBaseline = "alphabetic";
        g.filter = blur ? `blur(${blur}px)` : "none";
        g.font = `700 ${cell * 0.56}px Geist, "Geist Variable", system-ui, sans-serif`;
        for (let i = 0; i < 20; i++) {
            const x = ((i % 5) + 0.5) * cell;
            const y = (Math.floor(i / 5) + 0.5) * cell;
            g.fillText(String(i + 1), x, y + cell * 0.2);
            if (i === 5 || i === 8)
                g.fillRect(
                    x - cell * 0.15,
                    y + cell * 0.255,
                    cell * 0.3,
                    cell * 0.04
                );
        }
        return c;
    };
    const out = draw(0);
    const g = out.getContext("2d")!;
    const tint = (src: HTMLCanvasElement, colour: string) => {
        const t = src.getContext("2d")!;
        t.filter = "none";
        t.globalCompositeOperation = "source-in";
        t.fillStyle = colour;
        t.fillRect(0, 0, src.width, src.height);
        return src;
    };
    const soft = tint(draw(4), "#0f0");
    tint(out, "#f00");
    g.globalCompositeOperation = "destination-over";
    g.fillStyle = "#000";
    g.fillRect(0, 0, out.width, out.height);
    g.globalCompositeOperation = "lighter";
    g.drawImage(soft, 0, 0);
    return out;
}

const linear = (hex: string) =>
    [1, 3, 5].map((i) =>
        Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)
    );

export interface DieGl {
    draw: (turn: M3, glow: number, value: number) => void;
    free: () => void;
}
/** null when the browser gives no WebGL2 context */
export function dieGl(
    canvas: HTMLCanvasElement,
    glass: boolean,
    hue: string
): DieGl | null {
    const gl = canvas.getContext("webgl2", {
        premultipliedAlpha: true,
        antialias: false,
    });
    if (!gl) return null;
    const prog = gl.createProgram()!;
    for (const [kind, src] of [
        [gl.VERTEX_SHADER, VERT],
        [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
            throw new Error(gl.getShaderInfoLog(s) ?? "die shader");
        gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    const at = (name: string) => gl.getUniformLocation(prog, name);
    gl.uniform3fv(
        at("N"),
        FACES.flatMap((f) => f.n)
    );
    gl.uniform3fv(
        at("X"),
        FACES.flatMap((f) => f.x)
    );
    gl.uniform3fv(
        at("Y"),
        FACES.flatMap((f) => f.y)
    );
    gl.uniform3fv(at("hue"), linear(hue));
    gl.uniform1i(at("glass"), glass ? 1 : 0);
    gl.uniform1f(at("px"), canvas.width);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        numeralSheet()
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const uTurn = at("turn");
    const uGlow = at("glow");
    const uTop = at("top");
    return {
        draw(m, glow, value) {
            // GLSL reads columns; `m` is row-major
            gl.uniformMatrix3fv(uTurn, true, m.flat());
            gl.uniform1f(uGlow, glow);
            gl.uniform1i(uTop, value - 1);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
        },
        free: () => gl.deleteProgram(prog),
    };
}
