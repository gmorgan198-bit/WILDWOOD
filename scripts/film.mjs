/**
 * Renders film strips of the real game code, to check moves before showing them.
 *
 *     npx vite --port 5199 --strictPort &
 *     node scripts/film.mjs scripts/film-jobs.json <output folder>
 *
 * Needs Playwright with Chromium, which is not a project dependency.
 * Each job starts the creature `at` a place and plays `script`: inputs by frame.
 * Prints the largest one-frame jerk of each part (metres, frame, state), paw slip,
 * the deepest a paw goes into the bark, how many paws hold on average, the nearest the tail
 * comes to any bark, and `poses`: a number that only matches if every bone was in the same
 * place on every frame, for proving that a move has not changed.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');
const [jobsFile, dir] = process.argv.slice(2);
if (!jobsFile || !dir) throw new Error('Usage: node scripts/film.mjs jobs.json output-folder');
const jobs = JSON.parse(fs.readFileSync(jobsFile, 'utf8'));
const url = 'http://localhost:5199';
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
await Promise.all(jobs.map(async(job)=>{
 const p=await b.newPage(); p.on('pageerror',e=>console.log('ERR',e.message)); p.on('console',m=>{if(m.type()=='error')console.log('C',m.text())});
 await p.route('**/film.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body><canvas id=c></canvas>'}));
 await p.goto(url+'/film.html');
 const res=await p.evaluate(async(job)=>{
  const {Game}=await import('/src/game.ts'); const T=await import('/@id/three');
  let seed=5; Math.random=()=>((seed=(seed*16807)%2147483647)/2147483647);
  const cmd={x:0,y:0,yaw:0,sprint:false,jumpHeld:false,jump:false,act:false,crouch:false,actionHeld:false,crouchHeld:false};
  const input={readMove:(yaw,pressed)=>{const y=cmd.look??job.camYaw??yaw;const s=Math.sin(y),c=Math.cos(y);const i={x:s*cmd.y-c*cmd.x,z:c*cmd.y+s*cmd.x,sprint:cmd.sprint,jumpHeld:cmd.jumpHeld,jumpPressed:cmd.jump,actionPressed:pressed,crouchPressed:cmd.crouch,actionHeld:cmd.actionHeld,crouchHeld:cmd.crouchHeld,stickX:cmd.x,stickY:cmd.y,viewYaw:y};cmd.jump=cmd.crouch=false;return i},
   readAction:()=>{const a=cmd.act;cmd.act=false;return a},readLook:()=>({dragX:0,dragY:0,pinch:1}),show(){}};
  const g=await Game.create(input,{cameraDistance:2.6,autoFollow:true,lookSensitivity:1,invertLook:false,quality:job.quality??'medium',timeOfDay:'morning'});
  const m=g.movement; const [w,h]=job.size??[300,300];
  const rend=new T.WebGLRenderer({canvas:document.getElementById('c'),antialias:true,preserveDrawingBuffer:true});
  rend.setSize(w,h); rend.shadowMap.enabled=true; (await import('/src/render/forest/atmosphere.ts')).installAtmosphere(); rend.toneMapping=T.CustomToneMapping; g.prepare(rend); g.resize(w/h,h);
  const cam=new T.PerspectiveCamera(job.fov??32,w/h,.05,200);
  m.position.set(...job.at); m.yaw=job.yaw; if(job.vel) m.velocity.set(...job.vel); g.camera.yaw=job.camYaw??job.yaw;
  const cols=job.cols??8, n=job.frames, sheet=document.createElement('canvas'); sheet.width=w*cols; sheet.height=h*Math.ceil(n/cols); const x=sheet.getContext('2d');
  const log=[]; let k=0, worst={pos:0,ang:0}, prev=null; const holdsPrev=[];
  const pawNames=['fingersL','toesL','fingersR','toesR']; const v=new T.Vector3();
  const bones=()=>g.animator.grip.paws.map(p=>p.pad.getWorldPosition(new T.Vector3()));
  const head=()=>['head','hips','tail5','foreArmL','shinL','fingersL','toesL'].map(nm=>{let b;g.animator.node.traverse(o=>{if(o.name===nm)b=o});return b.getWorldPosition(new T.Vector3())});
  let tail=[9]; let hs=0,hn=0; let ph=null,pv=null; const jerk={}; let slip=0,pen=0,nose=9; const nv=new T.Vector3(); const prevHold=[];
  // `on` starts a job already standing on a branch: its name, how far along, and which way it faces.
  if(job.on){const [name,along,facing]=job.on; const b=m.branch; b.enter(m.limbs.junctions.find(j=>j.branch.data.name===name).branch); b.phase='hold'; b.along=along; b.facing=facing; b.poseAt(along,facing,b)}
  // `beside` starts it clinging to the trunk next to a branch: its name, radians round, metres below its top.
  if(job.beside){const [name,side,below]=job.beside; const {trunk,out,top}=m.limbs.junctions.find(j=>j.branch.data.name===name);
    const a=Math.atan2(out.x,out.z)+side; const {centre,radius}=trunk.at(trunk.nearest(top.clone().setY(top.y-below)),{centre:new T.Vector3(),axis:new T.Vector3(),radius:0});
    centre.x+=Math.sin(a)*(radius+0.35); centre.z+=Math.cos(a)*(radius+0.35); job.camYaw=a+Math.PI;
    m.climber.climbFrom(trunk,centre,new T.Vector3(),new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),a+Math.PI),0); m.state='grab'}
  let grip=0; let poses=0; const all=[]; const total=job.start+job.every*n;
  for(let f=0;f<total;f++){ seed=1000+f; // glances and blinks don't depend on how much was loaded
    for(const e of job.script) if(e.f===f){const {f:_,...r}=e;Object.assign(cmd,r)}
    // `flow` plays the vines by eye: lets go on the way up, `swings` forward swings later.
    if(job.flow){const w=m.swinger;
      if(w.active){const up=w.velocity.y>1&&w.forwardSpeed>0; if(up&&!job.up) job.count=(job.count??0)+1; job.up=up; if(up&&job.count>=(job.swings??1)&&w.velocity.y>=(job.rise??2.5)){cmd.jump=true;job.count=0}}}
    g.step(1/60); g.present(1,1/60);
    if(f>=job.start-2){
      const now=head(); if(ph){const vel=now.map((a,i)=>a.clone().sub(ph[i])); if(pv) ['head','hips','tail5','elbowL','kneeL','pawL','toesL'].forEach((nm,i)=>{const j=vel[i].distanceTo(pv[i]); if(j>(jerk[nm]?.[0]??0)) jerk[nm]=[+j.toFixed(3),f,m.state]}); pv=vel} ph=now;
      const limb=g.animator.grip.limb; if(limb&&(m.onTree??m.climber.active)){ let hb;g.animator.node.traverse(o=>{if(o.name==='head')hb=o}); if(m.state==='climb'){hs+=g.animator.grip.holds;hn++} nose=Math.min(nose,limb.surface(hb.localToWorld(nv.set(0,-.015,.08)),new T.Vector3(),new T.Vector3())); bones().forEach((q,i)=>{const s=limb.surface(q,new T.Vector3(),new T.Vector3()); pen=Math.min(pen,s); const P=g.animator.grip.paws[i]; if(P.holding&&P.behind.length()<.002){slip=Math.max(slip,q.distanceTo(P.hold))}})}
    }
    grip=Math.max(grip,...(g.animator.vineGrip?.slip??[0]));
    g.animator.node.traverse(o=>{if(o.isBone){o.getWorldPosition(v);for(const q of [v.x,v.y,v.z]) {poses=(Math.imul(poses,31)+Math.round(q*2e4))|0;all.push(q)}}});
    if(f>=job.start&&m.limbs) for(const nm of ['tail3','tail4','tail5','tail6','tail7']) {let tb;g.animator.node.traverse(o=>{if(o.name===nm)tb=o});tb.getWorldPosition(v);for(const l of m.limbs.near(v)){const {centre,radius}=l.at(l.nearest(v),{centre:new T.Vector3(),axis:new T.Vector3(),radius:0});const q=v.distanceTo(centre)-radius;if(q<tail[0]) tail=[+q.toFixed(3),f,l.data.name]}}
    if(f>=job.start&&(f-job.start)%job.every===0&&k<n){
      const c=new T.Vector3().copy(m.climber.active?m.climber.centre:m.position).add(new T.Vector3(0,m.climber.active?0:.25,0));
      if(job.view==='game'){cam.copy(g.camera.camera);cam.aspect=w/h;cam.updateProjectionMatrix()}
      else {const [a,e,d]=job.view; const fix=job.fixed; const t=fix?new T.Vector3(...fix):c; cam.position.set(t.x+Math.sin(a)*Math.cos(e)*d,t.y+Math.sin(e)*d,t.z+Math.cos(a)*Math.cos(e)*d); cam.lookAt(t)}
      if(job.view!=='game') g.forest.update(cam,g.character.view.position,0,false);
      if(g.water&&job.view!=='game') g.water.update(g.character.view,cam,1,0,h);
      rend.render(g.scene,cam);
      const ox=(k%cols)*w,oy=Math.floor(k/cols)*h; x.drawImage(rend.domElement,ox,oy,w,h); x.fillStyle='#fff';x.font='13px sans-serif';x.fillText(f+' '+m.state+' h'+g.animator.grip.holds,ox+5,oy+15); k++;
    }
  }
  return {all,png:sheet.toDataURL('image/jpeg',.88),info:{poses,vineSlip:+grip.toFixed(4),tail,jerk,slip:+slip.toFixed(4),pen:+pen.toFixed(4),nose:+nose.toFixed(3),holds:+(hs/hn).toFixed(2),pos:m.position.toArray().map(a=>+a.toFixed(2)),state:m.state,calls:rend.info.render.calls,tris:rend.info.render.triangles}};
 },job);
 fs.writeFileSync(`${dir}/${job.name}.jpg`,Buffer.from(res.png.split(',')[1],'base64')); if(process.env.BONES) fs.writeFileSync(`${dir}/${job.name}.bones`,Float32Array.from(res.all)); console.log(job.name,JSON.stringify(res.info));
}));
await b.close();
