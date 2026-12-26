/**
 * Renders film strips of the real game code, to check moves before showing them.
 *
 *     npx vite --port 5199 --strictPort &
 *     node scripts/film.mjs scripts/film-jobs.json <output folder>
 *
 * Needs Playwright with Chromium, which is not a project dependency.
 * Each job starts the creature `at` a place and plays `script`: inputs by frame.
 * Prints the largest one-frame jerk of each part (metres, frame, state), paw slip,
 * the deepest a paw goes into the bark, and how many paws hold on average.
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
  const cmd={x:0,y:0,yaw:0,sprint:false,jumpHeld:false,jump:false,act:false};
  const input={readMove:(yaw,pressed)=>{const y=job.camYaw??yaw;const s=Math.sin(y),c=Math.cos(y);const i={x:s*cmd.y-c*cmd.x,z:c*cmd.y+s*cmd.x,sprint:cmd.sprint,jumpHeld:cmd.jumpHeld,jumpPressed:cmd.jump,actionPressed:pressed,stickX:cmd.x,stickY:cmd.y,viewYaw:y};cmd.jump=false;return i},
   readAction:()=>{const a=cmd.act;cmd.act=false;return a},readLook:()=>({dragX:0,dragY:0,pinch:1}),offerAction(){}};
  const g=await Game.create(input,{cameraDistance:2.6,autoFollow:true,lookSensitivity:1,invertLook:false});
  const m=g.movement; const [w,h]=job.size??[300,300];
  const rend=new T.WebGLRenderer({canvas:document.getElementById('c'),antialias:true,preserveDrawingBuffer:true});
  rend.setSize(w,h); rend.shadowMap.enabled=true; rend.toneMapping=T.NeutralToneMapping??0;
  const cam=new T.PerspectiveCamera(job.fov??32,w/h,.05,200);
  m.position.set(...job.at); m.yaw=job.yaw; if(job.vel) m.velocity.set(...job.vel); g.camera.yaw=job.camYaw??job.yaw;
  const cols=job.cols??8, n=job.frames, sheet=document.createElement('canvas'); sheet.width=w*cols; sheet.height=h*Math.ceil(n/cols); const x=sheet.getContext('2d');
  const log=[]; let k=0, worst={pos:0,ang:0}, prev=null; const holdsPrev=[];
  const pawNames=['fingersL','toesL','fingersR','toesR']; const v=new T.Vector3();
  const bones=()=>g.animator.grip.paws.map(p=>p.pad.getWorldPosition(new T.Vector3()));
  const head=()=>['head','hips','tail5','foreArmL','shinL','fingersL','toesL'].map(nm=>{let b;g.animator.node.traverse(o=>{if(o.name===nm)b=o});return b.getWorldPosition(new T.Vector3())});
  let hs=0,hn=0; let ph=null,pv=null; const jerk={}; let slip=0,pen=0,nose=9; const nv=new T.Vector3(); const prevHold=[];
  const total=job.start+job.every*n;
  for(let f=0;f<total;f++){
    for(const e of job.script) if(e.f===f){const {f:_,...r}=e;Object.assign(cmd,r)}
    g.step(1/60); g.present(1,1/60);
    if(f>=job.start-2){
      const now=head(); if(ph){const vel=now.map((a,i)=>a.clone().sub(ph[i])); if(pv) ['head','hips','tail5','elbowL','kneeL','pawL','toesL'].forEach((nm,i)=>{const j=vel[i].distanceTo(pv[i]); if(j>(jerk[nm]?.[0]??0)) jerk[nm]=[+j.toFixed(3),f,m.state]}); pv=vel} ph=now;
      const limb=g.animator.grip.limb; if(limb&&m.climber.active){ let hb;g.animator.node.traverse(o=>{if(o.name==='head')hb=o}); if(m.state==='climb'){hs+=g.animator.grip.holds;hn++} nose=Math.min(nose,limb.surface(hb.localToWorld(nv.set(0,-.015,.08)),new T.Vector3(),new T.Vector3())); bones().forEach((q,i)=>{const s=limb.surface(q,new T.Vector3(),new T.Vector3()); pen=Math.min(pen,s); const P=g.animator.grip.paws[i]; if(P.holding&&P.behind.length()<.002){slip=Math.max(slip,q.distanceTo(P.hold))}})}
    }
    if(f>=job.start&&(f-job.start)%job.every===0&&k<n){
      const c=new T.Vector3().copy(m.climber.active?m.climber.centre:m.position).add(new T.Vector3(0,m.climber.active?0:.25,0));
      if(job.view==='game'){cam.copy(g.camera.camera);cam.aspect=w/h;cam.updateProjectionMatrix()}
      else {const [a,e,d]=job.view; const fix=job.fixed; const t=fix?new T.Vector3(...fix):c; cam.position.set(t.x+Math.sin(a)*Math.cos(e)*d,t.y+Math.sin(e)*d,t.z+Math.cos(a)*Math.cos(e)*d); cam.lookAt(t)}
      rend.render(g.scene,cam);
      const ox=(k%cols)*w,oy=Math.floor(k/cols)*h; x.drawImage(rend.domElement,ox,oy,w,h); x.fillStyle='#fff';x.font='13px sans-serif';x.fillText(f+' '+m.state+' h'+g.animator.grip.holds,ox+5,oy+15); k++;
    }
  }
  return {png:sheet.toDataURL('image/jpeg',.88),info:{jerk,slip:+slip.toFixed(4),pen:+pen.toFixed(4),nose:+nose.toFixed(3),holds:+(hs/hn).toFixed(2),pos:m.position.toArray().map(a=>+a.toFixed(2)),state:m.state,calls:rend.info.render.calls,tris:rend.info.render.triangles}};
 },job);
 fs.writeFileSync(`${dir}/${job.name}.jpg`,Buffer.from(res.png.split(',')[1],'base64')); console.log(job.name,JSON.stringify(res.info));
}));
await b.close();
