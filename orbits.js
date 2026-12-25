// Objects on the tool selector. Local coordinates run from -1 to 1 on each axis.
const {sin,cos,PI,sqrt,abs,min,max,pow}=Math
const tau=PI*2
const limit=x=>max(0,min(1,x))
const ease=x=>1-(1-limit(x))**3
function disk(c,x=0,y=0,r=1){
  c.beginPath();c.arc(x,y,r,0,tau)
}
function gradient(g,stops){
  for(const [at,color] of stops)g.addColorStop(at,color)
  return g
}
function paint(c,fill){
  c.fillStyle=fill;c.fillRect(-1,-1,2,2)
}
function shade(c,x,y,r,stops){
  paint(c,gradient(c.createRadialGradient(x,y,0,x,y,r),stops))
}
function material(size){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=size
  const c=canvas.getContext('2d')
  c.setTransform(size/2,0,0,size/2,size/2,size/2)
  return c
}
function glass(c,violet=false){
  shade(c,.03,-.07,1.12,[[0,'#0000'],[.64,'#0001'],[.84,'#0007'],[1,'#000c']])
  shade(c,-.72,.79,.95,[[0,violet?'#e8c5ff':'#eee'],[.15,violet?'#b579ff94':'#fff6'],[.32,'#ffffff17'],[1,'#0000']])
  shade(c,.98,-.08,.48,[[0,'#fff'],[.06,violet?'#bc8aff':'#fffe'],[.23,'#ffffff27'],[1,'#fff0']])
  shade(c,-.63,-.89,.92,[[0,'#ffffff3d'],[.55,'#ffffff08'],[1,'#fff0']])
  shade(c,0,0,1,[[0,'#ffffff00'],[.77,'#fff0'],[.93,violet?'#8546fe35':'#ffffff0a'],[.98,violet?'#b36aff88':'#ffffff3d'],[1,'#fffb']])
  disk(c,0,0,.995);c.lineWidth=.006;c.strokeStyle='#ffffff78';c.stroke()
}
function lattice(c,t,kind){
  // A moving graticule, a triangulated network and a rippling point surface.
  const wave=kind==='wave',net=kind==='net'
  const layers=wave?27:net?12:15,cols=wave?46:net?15:24
  const a=.56+.19*sin(t*.4),b=(wave?1.1:.37)+t*.2
  const strokes=Array.from({length:6},()=>new Path2D())
  const dots=Array.from({length:6},()=>new Path2D())
  let last=[]
  for(let j=0;j<=layers;j++){
    const row=[],v=(j/layers-.5)*PI
    let prev
    for(let i=0;i<=cols;i++){
      const u=i/cols*tau+b
      const r=wave ? .81+.09*sin(5*u+v+t)+.084*cos(6*v-u+t) : .972
      const lat=net?v+.13*sin(441*j+29*(i%cols))*cos(v):v
      const lng=net?u+.2*cos(27*j+67*(i%cols)):u
      const x=r*cos(lat)*cos(lng),y=r*sin(lat),z=r*cos(lat)*sin(lng)
      const h=y*cos(a)+z*sin(a),depth=z*cos(a)-y*sin(a)
      const px=x*.918-h*.396,py=h*.918+x*.396
      const p=[px,py]
      const group=min(5,Math.floor((depth+1)*3))
      if(!wave){
        const path=strokes[group]
        for(const q of [prev,last[i],net&&last[i-1]]){
          if(q){path.moveTo(...p);path.lineTo(...q)}
        }
      }
      if(abs(v)<1.54&&(!net||i%3)){
        const s=wave ? .019 : .017
        dots[group].rect(px-s/2,py-s/2,s,s)
      }
      prev=p;row.push(p)
    }
    last=row
  }
  for(let i=0;i<6;i++){
    if(!wave){
      c.strokeStyle='rgba(211,213,225,'+((net ? .07 : .18)+i*.045)+')'
      c.lineWidth=net ? .006 : .005
      c.stroke(strokes[i])
    }
    c.fillStyle='rgba(255,255,255,'+((net ? .17 : .5)+i*.09)+')'
    c.fill(dots[i])
  }
}
function burst(c,t){
  // Uniform directions on a sphere, with individual telescoping metal rods.
  c.lineCap='round'
  for(let i=0;i<229;i++){
    const y=(i/229)*2-1,r=sqrt(1-y*y),u=i*2.39996+t*.38
    const x=cos(u)*r,z=sin(u)*r
    const d=.77+.13*sin(t+i*2)+.08*sin(i*43)
    const a=x*d,b=(y*.924+z*.382)*d
    const g=c.createLinearGradient(0,0,a,b)
    const v=120+110*cos(u*y*9+i*3)
    g.addColorStop(0,'#252525');g.addColorStop(.74,'rgb('+v+','+v+','+v+')');g.addColorStop(1,'#eee')
    c.strokeStyle=g;c.lineWidth=.006+.007*(1+sin(13*i))*.5
    c.beginPath();c.moveTo(0,0);c.lineTo(a,b);c.stroke()
  }
}
function database(c,t,silver){
  c.save()
  c.rotate((silver?-.25:.23)+.11*sin(.84*t))
  c.translate(0,-.055)
  const sides=silver?['#bcbcbc','#eee','#686868','#171718','#363639','#b5b5b8']:['#087579','#56f9fb','#06abb9','#013d47','#026b74','#4be4ee']
  for(let i=2;i>=0;i--){
    const y=(i-1)*(.354+.055*sin(t*1.33))-.105
    const g=c.createLinearGradient(-.485,0,.485,0)
    sides.forEach((s,i)=>g.addColorStop(i/(sides.length-1),s))
    c.fillStyle=g
    c.beginPath();c.ellipse(0,y+.235,.485,.164,0,0,PI)
    c.lineTo(-.485,y);c.ellipse(0,y,.485,.164,0,PI,tau);c.fill()
    c.beginPath();c.ellipse(0,y,.485,.164,0,0,tau)
    c.fillStyle=gradient(c.createLinearGradient(-.36,y-.14,.2,y+.12),[[0,silver?'#333':'#004455'],[.7,silver?'#bbc0c5':'#1cabb9'],[1,silver?'white':'#5fefff']])
    c.fill();c.lineWidth=.009;c.strokeStyle='#fff9';c.stroke()
    disk(c,.3,y+.24,.028);c.fillStyle='#fff';c.fill()
  }
  c.restore()
}
function records(c,t){
  c.save();c.rotate(-.21+.08*sin(t))
  for(let i=2;i>=0;i--){
    c.save();c.translate(0,(i-1)*(.3+.056*sin(1.7*t)))
    c.scale(1,.52);c.rotate(PI*.25)
    c.beginPath();c.roundRect(-.47,-.47,.94,.94,.085)
    c.fillStyle=gradient(c.createLinearGradient(-.5,-.45,.5,.45),[[0,'#fff'],[.31,'#bdbdc2'],[.6,'#454549'],[.95,'#18181b']])
    c.fill();c.strokeStyle='#eee';c.lineWidth=.015;c.stroke()
    if(i===0){
      c.rotate(-PI*.25);c.lineWidth=.073;c.lineCap='round'
      c.beginPath();c.moveTo(-.21,0);c.lineTo(-.063,.15);c.lineTo(.21,-.15);c.stroke()
    }
    c.restore()
  }
  c.restore()
}
function jewel(c,t){
  paint(c,'#160933')
  shade(c,.08,-.18,1.18,[[0,'#673d8c33'],[.8,'#030012ea'],[1,'#804bc6']])
  for(const [x,y,r,d] of [[-.3,-.17,.32,0],[.21,-.42,.21,2],[.14,.27,.36,3]]){
    c.save();c.translate(x,y+.05*sin(t+d));c.rotate(.11*sin(t*.7+d))
    c.scale(.63+.25*cos(t*1.7+d),1)
    for(let i=0;i<4;i++){
      c.rotate(PI/2)
      c.beginPath();c.moveTo(0,0);c.lineTo(0,-r);c.quadraticCurveTo(r*.28,-r*.28,r,0);c.closePath()
      const l=69+24*sin(i*1.5+t*2+d)
      c.fillStyle='hsl(266 98% '+l+'%)';c.fill()
    }
    c.restore()
  }
  glass(c,true)
}
// A circular lens over the terminal and plot. Non-linear sampling bends
// the texture near the silhouette and compresses distant rows.
function lens(size,plot){
  const texture=material(size)
  if(plot){
    paint(texture,'#fbfbff')
    texture.font='.075px Plex,monospace';texture.fillStyle='#646673'
    for(let i=0;i<6;i++){
      const x=-.94+.35*i
      texture.fillText('0'+(i+1),x,.57)
      texture.fillStyle='#13133815';texture.fillRect(x,-.55,.004,1.03)
      texture.fillStyle='#646673'
    }
    texture.fillText('BATCH  /  LATENCY',-.45,.78)
    for(const j of [1,0]){
      texture.beginPath()
      for(let i=0;i<=size;i++){
        const x=i*2/size-1
        const y=(.22*sin(7*x+.6)+.175*cos(12*x+1.3)+.08*sin(21*x))*(j?.57:1)-.018
        texture.lineTo(x,y)
      }
      texture.setLineDash(j?[.016,.023]:[]);texture.strokeStyle=j?'#8990b3':'#0879b7'
      texture.lineWidth=j?.009:.018;texture.stroke()
    }
  }else{
    paint(texture,'#08090b')
    texture.font='.094px Plex,monospace'
    const lines=['await agent.run({','  batch: 06,','  source: records','})','','if (!match) {','  await rollback()','  await retry(plan)','}','','verify(checkpoint)','commit(batch)']
    lines.forEach((s,i)=>{
      texture.fillStyle=['#d6d5d6','#787886','#a6a6ac'][i%3]
      texture.fillText(s,-.73,-.89+i*.164)
    })
  }
  const pixels=texture.getImageData(0,0,size,size)
  const src=new Uint32Array(pixels.data.buffer),dst=new Uint32Array(src.length)
  for(let i=0;i<src.length;i++){
    const x=2*(i%size+.5)/size-1,y=2*(Math.floor(i/size)+.5)/size-1
    const k=.68+.32*(1-sqrt(max(0,1-x*x-y*y)))
    const u=(1+x*k)*size/2,v=(1+y*k)*size/2
    dst[i]=src[Math.floor(v)*size+Math.floor(u)]
  }
  src.set(dst);texture.putImageData(pixels,0,0)
  return texture.canvas
}


// Precompute the studio lights in camera space. Reproject the printed belt
// onto the rotating sphere from the front normal of each visible pixel.
function chrome(c,size){
  const belt=material(480)
  belt.setTransform(1,0,0,1,0,0)
  belt.fillStyle='#4d38ec';belt.fillRect(0,0,480,84)
  belt.font='550 54px InterTight, Arial';belt.fillStyle='#fff'
  belt.fillText('AgentGuard',15,61,294)
  belt.beginPath();belt.roundRect(333,11,121,62,13)
  belt.fill();belt.fillStyle='#5032cd';belt.font='bold 45px InterTight,Arial'
  belt.fillText('AG',361,59)
  const ink=belt.getImageData(0,0,480,84).data
  const pic=c.createImageData(size,size)
  const raw=pic.data
  const normals=new Float32Array(size*size*3)
  for(let k=0;k<size*size;k++){
    const x=(k%size+.5)*2/size-1,y=(Math.floor(k/size)+.5)*2/size-1
    const square=1-x*x-y*y
    if(square<0)continue
    const z=sqrt(square),fr=pow(1-z,4)
    normals[3*k]=x;normals[3*k+1]=y;normals[3*k+2]=z
    const left=limit((.009-x+.08*y*y)*46)*limit((.092-y-.16*x*x)*34)*limit((z-.22)*9)
    const right=limit((x+.24*y-.665)*80)*limit((.47-z)*32)*limit((z-.19)*29)*limit((.55-y)*28)
    const arc=limit(1-abs((x+.03)**2+(y+.07)**2-.56)*22)*limit((y-.26)*30)*limit((-x-.19)*24)
    const fill=limit(1-((x+.32)*6)**2-((y-.035)*3)**2)
    const cyan=limit(1-((x+.69)*3.5)**2-((y+.06)*1.9)**2)*left
    const blue=pow(1-z,1.65)*limit(1-y*y*1.4)
    const v=4+219*left+247*(right+arc)+86*fill+145*fr+(Math.random()-.5)*(4+14*left)
    raw[k*4]=v-190*cyan+38*blue
    raw[k*4+1]=v-52*cyan+55*blue
    raw[k*4+2]=v+22*cyan+223*blue+9*fr
    raw[k*4+3]=255*limit(square*size*.25)
  }
  const base=raw.slice()
  return t=>{
    const a=.45+.7*sin(t*.47),b=.53*cos(.62*t)
    const sa=sin(a),ca=cos(a),sb=sin(b),cb=cos(b)
    raw.set(base)
    for(let k=0;k<size*size;k++){
      const z=normals[3*k+2]
      if(!z)continue
      const x=normals[3*k],y=normals[3*k+1]
      const yy=y*ca-x*sa,v=yy*cb+z*sb
      if(abs(v)>.125)continue
      const u=Math.atan2(x*ca+y*sa,z*cb-yy*sb)/tau
      const idx=(Math.floor((u*5+200-t*.32%1)%1*480)+480*Math.floor((v+.125)*336))*4
      const light=.28+.75*z, spec=95*pow(1-z,3)
      for(let j=0;j<3;j++)raw[4*k+j]=light*ink[idx+j]+spec+.15*base[4*k+j]
    }
    c.putImageData(pic,0,0)
  }
}
function createObject(canvas,kind,radius){
  const size=canvas.width=canvas.height=Math.ceil(radius*2.85)
  const c=canvas.getContext('2d')
  c.setTransform(size/2,0,0,size/2,size/2,size/2)
  if(kind==='chrome')return chrome(c,size)
  const plot=kind==='chart',texture=plot||kind==='code'?lens(size,plot):null
  const free=['net','grid','wave','burst'].includes(kind)
  if(!free){disk(c);c.clip()}
  return t=>{
    c.clearRect(-1,-1,2,2)
    if(kind==='burst')return burst(c,t)
    if(free)return lattice(c,t,kind)
    if(kind==='violet')return jewel(c,t)
    if(texture){
      c.save()
      c.rotate(plot?.025*sin(t):.18*sin(t*.51))
      const x=plot?.13*sin(t*.72):.07*cos(t*.55)
      c.drawImage(texture,-1.14+x,-1.14+.11*sin(t*.68),2.28,2.28)
      c.restore()
      if(plot){
        shade(c,.04,.1,1.11,[[0,'#fff0'],[.49,'#e4e1ff17'],[.73,'#61596827'],[.96,'#181623a8'],[1,'#201f22cc']])
        shade(c,0,0,1,[[0,'#fff0'],[.91,'#fff0'],[1,'#fff9']])
        return
      }
    }else{
      paint(c,'#050507')
      if(kind==='server')database(c,t,false)
      if(kind==='layers')records(c,t)
      if(kind==='token'){
        c.save();c.rotate(.37+.16*sin(t))
        for(let i=-2;i<=2;i++){
          c.fillStyle='#aeb8bb';c.font='.135px Plex'
          c.fillText(' 0101  1101  0010  0111',-1,i*.31)
        }
        c.beginPath();c.roundRect(-.41,-.41,.82,.82,.17)
        c.fillStyle=gradient(c.createLinearGradient(-.4,-.4,.29,.4),[[0,'#17ffe5'],[1,'#007a91']]);c.fill()
        c.lineWidth=.107;c.strokeStyle='white';c.lineCap='round'
        c.beginPath();c.moveTo(-.19,0);c.lineTo(-.056,.14);c.lineTo(.21,-.14);c.stroke()
        c.restore()
      }
    }
    glass(c)
  }
}


// Desktop and narrow art direction in a 1200-unit frame. The last column
// determines whether the object crosses in front of the type.
export const bodies=[
 ['net',884,121,71,   915,382,119,0],
 ['layers',545,156,87, 530,321,124,0],
 ['server',363,247,93, 209,571,138,0],
 ['grid',365,480,105, 332,1045,146,0],
 ['wave',258,373,64,   159,867,100,0],
 ['chart',735,128,94,  760,212,135,1],
 ['code',549,476,105,  587,1144,153,1],
 ['token',255,462,49,  159,1000,68,1],
 ['violet',960,192,51, 1015,499,82,1],
 ['burst',921,303,79,  991,814,110,1],
 ['chrome',760,443,103,830,985,158,1]
]
export function animateTools(root){
  const frame=root.querySelector('.orbit-frame')
  const actors=[...frame.querySelectorAll('canvas')].map((el,i)=>({
    el,shape:bodies[i],mesh:['grid','net','wave'].includes(bodies[i][0])
  }))
  let active=false,paused=matchMedia('(prefers-reduced-motion: reduce)').matches
  let raf,last=0,t=0,start=0,hoverX=0,hoverY=0,x=0,y=0
  let tick=0
  let width=0,height=0,mobile=false,dirty=true
  function request(){
    if(active&&!document.hidden&&!raf)raf=requestAnimationFrame(render)
  }
  function measure(){
    width=frame.clientWidth;height=frame.clientHeight
    mobile=height>width
    for(const obj of actors){
      const [cx,cy,r]=obj.shape.slice(mobile?4:1)
      obj.x=cx;obj.y=cy;obj.r=r
      const diameter=r*width/600
      obj.el.style.width=obj.el.style.height=diameter+'px'
    }
    dirty=true
    request()
  }
  function render(now){
    raf=0
    if(!active||document.hidden||!width)return
    if(!paused)request()
    if(!dirty&&now-last<15)return
    tick++
    const dt=min(.08,(now-last)*.001)
    last=now
    if(!paused)t+=dt
    x+= (hoverX-x)*(1-Math.exp(-4*dt))
    y+= (hoverY-y)*(1-Math.exp(-4*dt))
    const top=root.getBoundingClientRect().top
    const travel=paused?0:max(-1,min(1,(top-root.previousElementSibling.offsetHeight)/innerHeight))
    const w=width/1200,center=mobile?700:300
    for(let i=0;i<actors.length;i++){
      const obj=actors[i],{shape,el}=obj
      if(!obj.draw)obj.draw=createObject(el,shape[0],max(shape[3],shape[6]*.75))
      const seed=i*2.407
      const intro=paused?1:ease((now-start-(i%4)*42)/1060)
      const angle=(1-intro)*1.35+travel*.55+.059*sin(t*.54)+.088*x
      const a=obj.x-600,b=obj.y-center
      const dx=a*cos(angle)-b*sin(angle),dy=a*sin(angle)+b*cos(angle)
      const depth=shape[7]?1:-.52
      const stretch=1+(1-intro)*.4+.055*travel
      const posX=600+dx*stretch+9*cos(seed+t*.85)+x*21*depth
      const posY=center+dy*stretch+10*sin(seed+t*.78)+y*24*depth+travel*55*depth
      const scale=(.42+.58*intro)*(1+.02*sin(t*.6+seed))
      const spin=shape[0]==='burst'?t*.22:shape[0]==='chrome'?0:.14*sin(t*.77+seed)
      el.style.transform='translate3d('+((posX-obj.r)*w)+'px,'+((posY-obj.r)*w)+'px,0) scale('+scale+') rotate('+spin+'rad)'
      el.style.opacity=String(intro)
      // Composite the floating objects every frame. Only the changing meshes
      // and reflections need to be redrawn, on staggered frames.
      if(!obj.ready||(obj.mesh&&tick%3===i%3)||(shape[0]==='chrome'&&tick%2===0)){
        obj.draw(t+seed)
        obj.ready=true
      }
    }
    dirty=false
  }
  function point(e){
    if(paused||e.pointerType==='touch')return
    const rect=root.getBoundingClientRect()
    hoverX=(e.clientX-rect.left)/rect.width*2-1
    hoverY=(e.clientY-rect.top)/rect.height*2-1
  }
  function reset(){hoverX=hoverY=0}
  function enter(){
    start=performance.now()
    root.classList.remove('arrive')
    void root.clientWidth
    root.classList.add('arrive')
    dirty=true
    request()
  }
  const resize=new ResizeObserver(measure)
  resize.observe(frame)
  const visible=new IntersectionObserver(entries=>{
    const show=entries.at(-1).intersectionRatio>=.13
    if(show===active)return
    active=show
    if(active)enter()
    else{cancelAnimationFrame(raf);raf=0;reset()}
  },{threshold:.13})
  visible.observe(root)
  root.addEventListener('pointermove',point)
  root.addEventListener('pointerleave',reset)
  document.addEventListener('visibilitychange',request)
  measure()
  return {
    enter,
    pause(value){
      paused=value;start=-2000
      if(value){reset();x=y=0}
      dirty=true;request()
    },
    destroy(){
      active=false;cancelAnimationFrame(raf)
      resize.disconnect();visible.disconnect()
      root.removeEventListener('pointermove',point)
      root.removeEventListener('pointerleave',reset)
      document.removeEventListener('visibilitychange',request)
    }
  }
}
