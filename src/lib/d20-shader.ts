import { D20_FACES, D20_INRADIUS, type Mat3 } from "./d20-solid";

/** The cut-glass d20 (issue #11681; the owner's choice, issue #11680), painted
 *  by one fragment shader: the die is twenty planes, the numerals a sheet
 *  drawn on a 2D canvas, the light a made-up studio. No library, no model. */

const VERTEX = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec3 N[20],X[20],Y[20]; // each face: outward, right, down
uniform mat3 turn;              // die to world
uniform vec3 hue;
uniform float side,glow;        // canvas side in px; the winner's light
uniform int top,grid;           // the rolled face; samples per pixel side
uniform sampler2D sheet;
out vec4 frag;
const float R=${D20_INRADIUS};
const float CAMERA=9.;

float window(vec2 p,vec2 b,float s){vec2 d=smoothstep(b+s,b-s,abs(p));return d.x*d.y;}
// The studio in world axes: a tall window up left, a fill above the viewer,
// the seat's colour low on both sides.
vec3 room(vec3 d){
  vec3 c=mix(vec3(.060,.066,.080),vec3(.006,.007,.009),smoothstep(-.7,.6,d.y));
  vec3 k=normalize(vec3(-.55,-.72,.42));
  vec3 kx=normalize(cross(vec3(0,1,0),k)),ky=cross(k,kx);
  float f=dot(d,k);
  if(f>0.){vec2 q=vec2(dot(d,kx),dot(d,ky))/f;
    c+=vec3(1.,.94,.82)*3.4*window(q,vec2(.46,.62),.09)*(1.-.75*window(q,vec2(.035,2.),.02));}
  c+=vec3(.75,.82,1.)*.30*pow(max(dot(d,normalize(vec3(.35,-.5,.8))),0.),5.);
  c+=hue*2.3*pow(max(dot(d,normalize(vec3(.86,.42,-.1))),0.),5.);
  c+=hue*.5*pow(max(dot(d,normalize(vec3(-.8,.6,-.1))),0.),6.);
  return c;
}
// r = the numeral, g = the same blurred (its sunken edge)
vec2 ink(int f,vec3 p){
  vec2 q=vec2(dot(p,X[f]),dot(p,Y[f]))/.62+.5;
  if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return vec2(0);
  return textureLod(sheet,(q+vec2(f%5,f/5))/vec2(5.,4.),0.).rg;
}
// The face's normal, rounded towards its neighbours near an edge.
vec3 bevel(int f,vec3 p,float width){
  vec3 n=N[f];
  for(int i=0;i<20;i++){if(i==f)continue;
    float e=1.-smoothstep(0.,width,R-dot(p,N[i]));n+=N[i]*e*e;}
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
float schlick(float c){return .045+.955*pow(1.-clamp(c,0.,1.),5.);}

vec4 shade(vec2 uv){
  if(dot(uv,uv)>1.)return vec4(0);
  vec3 o=vec3(0,0,CAMERA)*turn,d=normalize(vec3(uv,-CAMERA))*turn;
  float t;int f;
  if(!enter(o,d,t,f))return vec4(0);
  vec3 p=o+d*t;
  vec2 mark=ink(f,p);
  const float e=.006;
  vec2 slope=vec2(ink(f,p+X[f]*e).g,ink(f,p+Y[f]*e).g)-mark.g;
  vec3 n=bevel(f,p,.030);
  vec3 nw=turn*normalize(n+(X[f]*slope.x+Y[f]*slope.y)*.8),dw=turn*d;
  vec3 mirror=room(reflect(dw,nw));
  float F=schlick(-dot(dw,nw));
  // Through the glass: up to five walls, losing light to the colour.
  vec3 c=vec3(0),through=vec3(1),ray=refract(d,n,1./1.48),at=p;
  vec3 soak=(1.-hue)*1.15+.06;
  for(int i=0;i<5;i++){
    float s;int b=leave(at,ray,s);
    at+=ray*s;through*=exp(-soak*s);
    float back=ink(b,at).r;
    c+=through*back*vec3(.95,.9,.8)*.07;through*=1.-back*.3;
    vec3 wall=-bevel(b,at,.05);
    vec3 beyond=refract(ray,wall,1.48);
    if(dot(beyond,beyond)>0.){
      float Fo=schlick(dot(beyond,-wall));
      c+=through*(1.-Fo)*room(turn*beyond)*1.7;through*=max(Fo,.22);}
    ray=reflect(ray,wall);
  }
  c=(c+hue*.07)*(1.-F)+mirror*F*1.6;
  // Numerals are ivory set into the face; the winner's takes the seat's hue.
  float lamp=max(dot(nw,normalize(vec3(-.55,-.72,.42))),0.);
  float won=f==top?glow:0.;
  vec3 ivory=mix(vec3(.90,.83,.69)*(.34+.85*lamp)+mirror*.05,hue*1.25+.18,won);
  c=mix(c,ivory,mark.r)+hue*won*mark.g*(1.-mark.r)*.75;
  return vec4(c,1);
}
void main(){
  vec4 sum=vec4(0);
  for(int i=0;i<grid*grid;i++){
    vec2 jitter=(vec2(i%grid,i/grid)+.5)/float(grid)-.5;
    vec2 uv=(gl_FragCoord.xy+jitter)/side*2.-1.;uv.y=-uv.y;
    vec4 k=shade(uv*1.05);
    k.rgb=max(k.rgb*(1.+k.rgb*.08)/(1.+k.rgb*.75),0.);
    sum+=vec4(pow(k.rgb,vec3(1./2.2))*k.a,k.a);
  }
  frag=sum/float(grid*grid);
}`;

const CELL = 256;
const NUMERAL_FONT = `700 ${CELL * 0.56}px "Geist Variable", sans-serif`;

/** The twenty numerals, five by four, in one colour. 6 and 9 are underlined. */
function drawNumerals(blur: number, colour: string): HTMLCanvasElement | null {
    const canvas = document.createElement("canvas");
    canvas.width = CELL * 5;
    canvas.height = CELL * 4;
    const pen = canvas.getContext("2d");
    if (!pen) return null;
    pen.fillStyle = colour;
    pen.textAlign = "center";
    pen.font = NUMERAL_FONT;
    if (blur > 0) pen.filter = `blur(${blur}px)`;
    for (let i = 0; i < 20; i++) {
        const x = ((i % 5) + 0.5) * CELL;
        const y = (Math.floor(i / 5) + 0.5) * CELL;
        const number = i + 1;
        pen.fillText(String(number), x, y + CELL * 0.2);
        if (number === 6 || number === 9) {
            pen.fillRect(
                x - CELL * 0.15,
                y + CELL * 0.255,
                CELL * 0.3,
                CELL * 0.04
            );
        }
    }
    return canvas;
}

/** Red = the numerals, green = the same blurred, on opaque black. */
function numeralSheet(): HTMLCanvasElement | null {
    const sharp = drawNumerals(0, "#f00");
    const soft = drawNumerals(4, "#0f0");
    const pen = sharp?.getContext("2d");
    if (!sharp || !soft || !pen) return null;
    pen.globalCompositeOperation = "destination-over";
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, sharp.width, sharp.height);
    pen.globalCompositeOperation = "lighter";
    pen.drawImage(soft, 0, 0);
    return sharp;
}

/** Any CSS colour as linear RGB, by asking a canvas to paint it. */
function linearRgb(colour: string): [number, number, number] {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const pen = canvas.getContext("2d");
    if (!pen) return [1, 1, 1];
    pen.fillStyle = colour;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
    const linear = (v: number) => Math.pow(v / 255, 2.2);
    return [linear(r), linear(g), linear(b)];
}

function buildProgram(gl: WebGL2RenderingContext): WebGLProgram | null {
    const program = gl.createProgram();
    for (const [kind, source] of [
        [gl.VERTEX_SHADER, VERTEX],
        [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
        const shader = gl.createShader(kind);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export type D20Frame = {
    turn: Mat3;
    /** The rolled number, the one `glow` lights. */
    value: number;
    /** 0 = ivory like the others, 1 = fully lit in the seat's colour. */
    glow: number;
    /** Samples per pixel side: 1 while it spins, 3 for the still die. */
    samples: 1 | 2 | 3;
};

export type D20Painter = {
    paint: (frame: D20Frame) => void;
    dispose: () => void;
};

/** A painter for `canvas`, or `null` where the browser cannot draw the die: no
 *  WebGL2, a driver the browser itself reports as too slow, a shader it
 *  refuses. The caller then shows the flat die. `colour` is any CSS colour. */
export function createD20Painter(
    canvas: HTMLCanvasElement,
    colour: string
): D20Painter | null {
    const gl = canvas.getContext("webgl2", {
        antialias: false,
        failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return null;
    const program = buildProgram(gl);
    const sheet = numeralSheet();
    if (!program || !sheet) return null;

    gl.useProgram(program);
    gl.bindVertexArray(gl.createVertexArray());
    gl.viewport(0, 0, canvas.width, canvas.height);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    for (const [name, axis] of [
        ["N", "n"],
        ["X", "x"],
        ["Y", "y"],
    ] as const) {
        gl.uniform3fv(
            uniform(name),
            D20_FACES.flatMap((face) => [...face[axis]])
        );
    }
    gl.uniform3fv(uniform("hue"), linearRgb(colour));
    gl.uniform1f(uniform("side"), canvas.width);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const upload = (source: HTMLCanvasElement) =>
        gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            source
        );
    upload(sheet);

    const turn = uniform("turn");
    const glow = uniform("glow");
    const top = uniform("top");
    const grid = uniform("grid");
    let last: D20Frame | null = null;
    let disposed = false;
    const paint = (frame: D20Frame) => {
        last = frame;
        // `true`: our matrices are rows, GLSL's are columns.
        gl.uniformMatrix3fv(turn, true, frame.turn.flat());
        gl.uniform1f(glow, frame.glow);
        gl.uniform1i(top, frame.value - 1);
        gl.uniform1i(grid, frame.samples);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // A game opened cold may draw the numerals before the face has loaded.
    if (document.fonts && !document.fonts.check(NUMERAL_FONT)) {
        void document.fonts.load(NUMERAL_FONT).then(() => {
            const redrawn = disposed ? null : numeralSheet();
            if (!redrawn) return;
            upload(redrawn);
            if (last) paint(last);
        });
    }
    return {
        paint,
        dispose: () => {
            disposed = true;
            gl.deleteTexture(texture);
            gl.deleteProgram(program);
        },
    };
}
