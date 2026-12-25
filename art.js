// A shared 3D point set drives both the GPU and the Canvas 2D renderer.
// Coordinates are in shield half-heights. The front surface faces positive z.
const TAU=Math.PI*2
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
const {sin,cos,abs,pow}=Math

function sculpture() {
  let seed=572906
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const noise=()=> (rand()+rand()+rand()+rand()-2)*1.75
  const data=[]
  const point=(x,y,z,light,kind=0,scale=1)=>{
    const spark=rand()
    const size=(.64+rand()*.96+pow(spark,14)*2.6)*scale
    const intensity=light*(.44+.82*rand()+pow(spark,14)*.52)
    data.push(x,y,z,intensity,size,rand(),kind)
  }
  // Sample the curved top, flanks and taper of a heraldic shield at equal intervals.
  const profile=[[0,-1],[.82,-.66],[.79,.055],[0,1]]
  const control=[[[.31,-.787],[.57,-.71]],[[.825,-.44],[.82,-.12]],[[.71,.495],[.435,.78]]]
  const samples=[]
  let length=0,prev=[0,-1]
  for(let i=0;i<3;i++)for(let n=0;n<=160;n++){
    const t=n/160,s=1-t
    const xy=[0,1].map(d=>s**3*profile[i][d]+3*s*s*t*control[i][0][d]+3*s*t*t*control[i][1][d]+t**3*profile[i+1][d])
    length+=Math.hypot(xy[0]-prev[0],xy[1]-prev[1])
    samples.push([...xy,length])
    prev=xy
  }
  const border=[]
  let idx=1
  for(let k=0;k<2200;k++){
    const d=length*k/2200
    while(samples[idx][2]<d)idx++
    const a=samples[idx-1],b=samples[idx],t=(d-a[2])/(b[2]-a[2]||1)
    border.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])])
  }
  const dome=(x,y)=>.29-.32*x*x-.20*y*y+.043*Math.exp(-abs(x)*10)
  function rim(r,offset,spread,l) {
    const k=rand()
    let [x,y]=border[Math.floor(k*border.length)]
    x*=rand()>.5?r:-r
    y=y*r-.065*(1-r)
    const shine=.57+.34*cos(6*x-4*y)+.21*cos(9*x+3*y)
    point(x+spread*noise(),y+spread*noise(),dome(x,y)+offset+spread*noise(),l*(.56+shine))
  }
  for(let i=0;i<7600;i++)rim(1,-.045,.003,.5)
  for(let i=0;i<11000;i++)rim(1,-.045-rand()*.16,.006,.23)
  for(let i=0;i<5000;i++)rim(1,-.208,.002,.34)
  for(let i=0;i<6800;i++)rim(.983,.012,.004,.54)
  for(let i=0;i<21000;i++){
    const t=rand()
    rim(.982-t*.125,.012+.074*sin(t*2.16),.008,.23+.11*cos(t*6))
  }
  for(let i=0;i<9700;i++)rim(.852,.078,.005,.42)
  for(let i=0;i<6300;i++)rim(.845,.074-rand()*.096,.004,.25)
  for(let i=0;i<3500;i++)rim(.815,-.003,.003,.4)
  // The grain on the convex face is brightest along the edge and the central fold.
  for(let i=0;i<36500;i++){
    const r=Math.sqrt(rand())*.84
    let [x,y]=border[Math.floor(rand()*border.length)]
    x*=rand()>.5?r:-r
    y=y*r-.065*(1-r)
    const bands=pow(.5+.5*sin(y*10+x*9+2*sin(4*x)),3)
    const l=.071+bands*.13+.16*r**5+.115*Math.exp(-abs(x)*30)
    point(x,y,dome(x,y)-.015+noise()*.019,l)
  }
  // Recessed check and alert glyphs. Each has depth and its own reflective edges.
  function stroke(ax,ay,bx,by,width,count,kind){
    const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy)
    for(let i=0;i<count;i++){
      const edge=rand()<.25
      const d=edge ? (rand()>.5 ? .5 : -.5) : rand()-.5
      const t=rand()
      const x=ax+t*dx-d*width*dy/len+noise()*.005
      const y=ay+t*dy+d*width*dx/len+noise()*.005
      const z=.426-abs(d)*.07-(edge?rand()*.056:0)+noise()*.008
      point(x,y,z,edge?.48:.33+.26*t,kind,.94)
    }
  }
  stroke(-.403,-.065,-.114,.212,.129,5400,1)
  stroke(-.196,.212,.346,-.355,.128,9700,1)
  stroke(0,-.445,0,.055,.136,7200,2)
  stroke(0,.165,0,.301,.136,2000,2)
  // The field around the shield is made up of curved filaments and scattered dust.
  for(let i=0;i<23000;i++){
    const side=rand()>.47?1:-1
    const v=rand(),u=pow(v,1.6),w=.037+.47*u
    const x=side*(.64+u*1.6+noise()*w*.73)
    const y=-.35-u*.8+.36*sin(u*4+side*1.4)+noise()*w+.22*(1-v)
    point(x,y,-.19+noise()*.38,.22+rand()*.16,3,.95)
  }
  for(let i=0;i<15800;i++){
    const a=rand()*TAU
    const r=1+abs(noise())*.18
    point(cos(a)*r*.83+noise()*.17,sin(a)*r*.94+noise()*.16,noise()*.3,.28,3,.99)
  }
  for(let i=0;i<8300;i++){
    // A tilted, partially occluded orbit through the field.
    const a=rand()*TAU
    if(sin(a)<0 && abs(cos(a))<.62)continue
    const x=1.58*cos(a)+noise()*.035
    point(x,-.32*x+.38*sin(a)+noise()*.047,sin(a)*.54,.27,3,.94)
  }
  // The two windswept edges shed brighter grains in tapered, curved streams.
  for(let strand=0;strand<16;strand++){
    const side=strand%2?1:-1
    const offset=rand()*.48,rise=.45+rand()*.94
    for(let j=0;j<470;j++){
      const u=rand(),w=.012+.11*u
      const x=side*(.61+1.37*u-.37*u*u+noise()*w)
      const y=.32-offset-rise*u*u-.24*u-.29*side+noise()*w*.71
      point(x,y,-.1+noise()*.27,(.24+rand()*.44)*(1.05-u*.67),3,1.04)
    }
  }
  for(let i=0;i<7800;i++){
    let x=noise()*1.75,y=noise()*.99
    point(x,y,rand()-.5,.14+rand()*.36,4,.8)
  }
  // A shuffled buffer preserves the entire silhouette at lower detail levels.
  for(let n=data.length/7-1;n>0;n--){
    const j=Math.floor((n+1)*rand())
    for(let i=0;i<7;i++){
      const tmp=data[7*n+i]
      data[7*n+i]=data[7*j+i]
      data[7*j+i]=tmp
    }
  }
  return new Float32Array(data)
}

const vertex=`
attribute vec3 pos;
attribute vec4 props;
uniform vec2 viewport;
uniform vec2 origin;
uniform vec2 pointer;
uniform vec4 turn;
uniform float scale;
uniform float pixel;
uniform float time;
uniform float fault;
uniform float breakUp;
uniform float scan;
uniform float boost;
varying vec3 color;
void main(){
  vec3 p=pos;
  float mag=props.x;
  float radius=props.y;
  float seed=props.z;
  float kind=props.w;
  float sparkle=sin(seed*271.0+time*(1.5+seed*1.2));
  float side=sign(p.x);
  if(kind>2.5) {
    p.xy+=vec2(cos(time*.38+seed*125.),sin(seed*62.+time*.31))*.044;
    mag*=.75+.35*sparkle;
  } else {
    if(kind==1.)mag*=1.-fault;
    if(kind==2.)mag*=fault;
    float strength=breakUp*(.15+seed*seed*1.08);
    p+=strength*vec3(side*(.19+sin(112.*seed)*.39),sin(356.*seed)*.45,cos(631.*seed)*.57);
    float glow=exp(-30.*abs(p.y-scan));
    mag+=mag*glow*4.;
  }
  vec3 dir=vec3(turn.y*p.x+turn.x*p.z,p.y,turn.y*p.z-turn.x*p.x);
  dir.yz=mat2(turn.w,-turn.z,turn.z,turn.w)*dir.yz;
  dir.xy=mat2(.997,-.077,.077,.997)*dir.xy;
  if(kind==4.)dir=mix(p,dir,.13);
  if(kind==3.)dir=mix(p,dir,.38);
  float lens=1./max(.6,1.-dir.z*.17);
  vec2 xy=dir.xy*lens;
  vec2 delta=xy-pointer;
  float repulsion=exp(-dot(delta,delta)*17.);
  if(kind>2.5)xy+=delta*repulsion*1.22;
  mag*=1.+.16*sparkle+repulsion*.76;
  vec2 uv=(origin+scale*xy)/viewport;
  gl_Position=vec4(uv.x*2.-1.,1.-uv.y*2.,0.,1.);
  float diameter=radius*lens*pixel;
  gl_PointSize=max(1.,diameter);
  vec3 silver=mix(vec3(.75,.78,.84),vec3(1.,.99,.96),seed);
  if (kind==2.) silver=vec3(1.,.31,.13);
  color=mag*silver*min(1.,diameter*diameter)*boost;
}`
const fragment=`
precision mediump float;
varying vec3 color;
void main(){
  vec2 v=gl_PointCoord-.5;
  float d=dot(v,v);
  float a=1.-smoothstep(.001,.247,d);
  gl_FragColor=vec4(color*a,1.);
}`

function gpu(canvas,points){
  const gl=canvas.getContext('webgl',{alpha:false,antialias:false,preserveDrawingBuffer:false,powerPreference:'low-power'})
  if(!gl)return
  const program=gl.createProgram()
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type)
    gl.shaderSource(shader,src)
    gl.compileShader(shader)
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const buffer=gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
  gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
  for(const [key,size,offset] of [['pos',3,0],['props',4,12]]){
    const loc=gl.getAttribLocation(program,key)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc,size,gl.FLOAT,false,28,offset)
  }
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE,gl.ONE)
  const u={}
  for(const k of ['viewport','origin','pointer','turn','scale','pixel','time','fault','breakUp','scan','boost'])u[k]=gl.getUniformLocation(program,k)
  return {
    draw(s){
      gl.viewport(0,0,canvas.width,canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(u.viewport,canvas.width,canvas.height)
      gl.uniform2f(u.origin,s.ox,s.oy)
      gl.uniform2f(u.pointer,s.mx,s.my)
      gl.uniform4f(u.turn,s.sx,s.cx,s.sy,s.cy)
      for(const k of ['scale','pixel','time','fault','breakUp','scan','boost'])gl.uniform1f(u[k],s[k])
      gl.drawArrays(gl.POINTS,0,s.count)
    },
    dispose(){gl.deleteBuffer(buffer);gl.deleteProgram(program)}
  }
}

function software(canvas,points){
  const ctx=canvas.getContext('2d',{alpha:false})
  return {
    draw(s){
      ctx.globalCompositeOperation='source-over'
      ctx.fillStyle='#000'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      ctx.globalCompositeOperation='lighter'
      const n=s.count*7
      for(let i=0;i<n;i+=7){
        let x=points[i],y=points[i+1],z=points[i+2],mag=points[i+3],a=points[i+5],k=points[i+6]
        if(k===1)mag*=1-s.fault
        if(k===2)mag*=s.fault
        if(mag<.01)continue
        if(k>2){
          x+=.044*cos(s.time*.38+a*125)
          y+=.044*sin(a*62+s.time*.31)
        }else if(s.breakUp>.01){
          const d=s.breakUp*(.15+a*a*1.08)
          x+=d*Math.sign(x)*(.19+sin(112*a)*.39)
          y+=d*sin(356*a)*.45
          z+=d*cos(631*a)*.57
        }
        const x1=s.cx*x+s.sx*z,z1=s.cx*z-s.sx*x
        const y1=s.cy*y+s.sy*z1,z2=s.cy*z1-s.sy*y
        const f=1/Math.max(.6,1-z2*.17)
        let xx=(.997*x1+.077*y1)*f,yy=(.997*y1-.077*x1)*f
        if(k>2){
          xx=.35*xx+.65*x;yy=.35*yy+.65*y
        }
        const size=points[i+4]*s.pixel*.74*f
        if(k<3 && Math.abs(y-s.scan)<.065)mag*=3
        ctx.fillStyle=k===2?'#ff683a':'#edf2ff'
        ctx.globalAlpha=Math.min(1,mag*s.boost*(.91+.22*sin(a*271+s.time*1.8)))
        ctx.fillRect(s.ox+xx*s.scale,s.oy+yy*s.scale,size,size)
      }
      ctx.globalAlpha=1
    },
    dispose(){}
  }
}

export function makeShield(canvas,layer,onPause){
  const points=sculpture()
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  let renderer,hardware=false
  function init(){
    try{renderer=gpu(canvas,points)}catch(e){console.warn(e)}
    hardware=!!renderer
    if(!renderer){
      // A canvas that has already attempted a GL context may need a fresh backing store.
      const fallback=document.createElement('canvas')
      canvas.after(fallback)
      canvas.hidden=true
      canvas=fallback
      renderer=software(canvas,points)
    }
    canvas.setAttribute('aria-hidden','true')
  }
  init()
  let enabled=true,visible=true,paused=motion.matches,drag=null
  let raf=0,last=0,angle=.44,pitch=-.07,target=angle,tilt=pitch,phase=0,burst=5,initial=0
  let mx=9,my=9,slow=0,quality=1
  const s={time:0,breakUp:0,fault:0,scan:3}
  function size(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    const dpr=clamp(devicePixelRatio,1,1.8)
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
    const narrow=matchMedia('(max-width:779px),(max-aspect-ratio:4/5)').matches
    s.ox=canvas.width*.49;s.oy=canvas.height*(narrow ? .53 : .49)
    s.scale=Math.min(canvas.height*.38,canvas.width*(narrow ? .424 : .31))
    s.pixel=clamp(s.scale/265,dpr*.72,dpr*1.27)
    initial=Math.min(1,s.scale/(255*dpr))
    invalidate()
  }
  function invalidate(){
    if(enabled&&!raf&&visible&&!document.hidden)raf=requestAnimationFrame(t=>frame(t,true))
  }
  function frame(now,force=false){
    raf=0
    if(!visible||document.hidden||!enabled)return
    let elapsed=now-last
    const moving=!paused||drag||burst<2.25
    if(moving)raf=requestAnimationFrame(frame)
    if(!force&&moving&&elapsed<(hardware?30:49))return
    if(elapsed>82&&elapsed<500&&!paused&&quality>.48&&++slow>12){
      quality*=.8;slow=0
    }
    const dt=Math.min(.06,elapsed/1000)
    last=now
    if(!paused&&!drag)s.time+=dt
    burst+=dt
    const factor=drag||paused?1:1-Math.exp(-dt*7)
    const dx=target+(drag||paused?0:.115*sin(.53*s.time)+clamp(mx,-1,1)*(mx===9?0:.065))
    const dy=tilt+(drag||paused?0:.05*sin(.74*s.time)+clamp(my,-1,1)*(my===9?0:.047))
    angle+=(dx-angle)*factor
    pitch+=(dy-pitch)*factor
    Object.assign(s,{sx:sin(angle),cx:cos(angle),sy:sin(pitch),cy:cos(pitch),mx,my})
    s.fault+=((phase===1?1:0)-s.fault)*(paused?1:Math.min(1,dt*5))
    s.breakUp=paused?0:Math.max(0,sin(Math.min(1,burst/1.7)*Math.PI))**2
    s.scan=phase===2&&!paused?-1.32+2.64*((s.time*.44)%1):3
    const ratio=clamp(initial**1.65,.4,1)*(hardware?1:.47)*quality
    s.boost=1/pow(ratio,.82)
    s.count=Math.floor(points.length*ratio/7)
    renderer.draw(s)
  }
  function position(e){
    const r=canvas.getBoundingClientRect()
    mx=((e.clientX-r.x)/r.width*canvas.width-s.ox)/s.scale
    my=((e.clientY-r.y)/r.height*canvas.height-s.oy)/s.scale
    if(drag){
      target=drag.a+(e.clientX-drag.x)*.009
      tilt=clamp(drag.p+(e.clientY-drag.y)*.005,-.6,.6)
      drag.moved ||= Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4
    }
    if(drag||!paused)invalidate()
  }
  function down(e){
    if(e.button!==0||drag)return
    layer.setPointerCapture(e.pointerId)
    drag={x:e.clientX,y:e.clientY,a:angle,p:pitch,id:e.pointerId}
    invalidate()
  }
  function up(e){
    if(!drag || drag.id!==e.pointerId)return
    if(!drag.moved&&e.type==='pointerup'&&!paused)burst=0
    target=.44+Math.round((target-.44)/TAU)*TAU
    tilt=-.07
    drag=null
    mx=my=9
    invalidate()
  }
  function leave(){mx=my=9}
  function pause(value){
    paused=value
    burst=5
    onPause(value)
    invalidate()
  }
  const events={pointermove:position,pointerdown:down,pointercancel:up,pointerup:up,pointerleave:leave}
  for(const [k,fn] of Object.entries(events))layer.addEventListener(k,fn)
  const resize=new ResizeObserver(size)
  resize.observe(layer)
  const observe=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;invalidate()})
  observe.observe(layer)
  document.addEventListener('visibilitychange',invalidate)
  const prefer=()=>pause(motion.matches)
  motion.addEventListener('change',prefer)
  const lost=e=>{e.preventDefault();enabled=false;cancelAnimationFrame(raf);raf=0}
  const restored=()=>{enabled=true;init();size()}
  canvas.addEventListener('webglcontextlost',lost)
  canvas.addEventListener('webglcontextrestored',restored)
  size()
  return {
    pause,
    stage(value){phase=value;burst=paused?5:0;invalidate()},
    destroy(){
      enabled=false
      cancelAnimationFrame(raf)
      resize.disconnect();observe.disconnect();renderer.dispose()
      for(const [k,fn] of Object.entries(events))layer.removeEventListener(k,fn)
      document.removeEventListener('visibilitychange',invalidate)
      motion.removeEventListener('change',prefer)
      canvas.removeEventListener('webglcontextlost',lost)
      canvas.removeEventListener('webglcontextrestored',restored)
      if(!hardware)canvas.remove()
    }
  }
}
