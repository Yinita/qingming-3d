import * as THREE from "three";
import { waterHeight } from "./bridge-canal-bed.js";

const gravity = 9.81;
const capacity = 6;

export function buildPebbleToss(parent, depthAt, hitWater, surface, openWater) {
  const material = new THREE.MeshPhysicalMaterial({
    color:0x8b7f60, roughness:.68, clearcoat:.20, clearcoatRoughness:.43,
  });
  const stoneGeometry = new THREE.DodecahedronGeometry(.080,1);
  stoneGeometry.scale(.89,.61,1.19);
  const held=new THREE.Mesh(stoneGeometry,material);
  held.name="Flat skipping stone in hand";
  held.scale.set(.62,.43,.66);
  held.castShadow=held.receiveShadow=true;
  held.visible=false;
  const stones = Array.from({length:capacity},() => {
    const mesh = new THREE.Mesh(stoneGeometry,material);
    mesh.name = "Tossed river pebble";
    mesh.visible = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(1);
    parent.add(mesh);
    return { mesh, began:-Infinity, flight:0,sinkTime:0, struck:false,
      sx:0,sy:0,sz:0,vx:0,vy:0,vz:0,dx:0,dz:0,drop:0 };
  });
  let next = 0, last = null, tossCount = 0;
  let throwAge = Infinity;
  let bestSkips = 0;
  let lastRelease = -Infinity;

  function nextSkip(p, impactTime, fallSpeed) {
    const speed=Math.hypot(p.vx,p.vz);
    if(!p.flat || p.contacts>=6 || speed<3.0 || fallSpeed/speed>.52) return false;
    const rebound=Math.min(1.2,fallSpeed*.45+speed*.08);
    const flight=2*rebound/gravity;
    const vx=p.vx*.76, vz=p.vz*.76;
    const tx=p.dx+vx*flight, tz=p.dz+vz*flight;
    // Reserve the whole short hop across open water, including both banks and the pier.
    const steps=Math.ceil(Math.hypot(tx-p.dx,tz-p.dz)/.22);
    for(let i=1;i<=steps;i++) {
      const f=i/steps, x=p.dx+vx*flight*f, z=p.dz+vz*flight*f;
      if(depthAt(x,z)<.20 || !openWater(x,z)) return false;
    }
    const entry=surface(tx,tz,impactTime+flight)+.035;
    Object.assign(p,{sx:p.dx,sy:p.entry,sz:p.dz,dx:tx,dz:tz,began:impactTime,flight,vx,vz,
      vy:(entry-p.entry)/flight+rebound,entry,drop:Math.max(0,depthAt(tx,tz)-.038)});
    return true;
  }

  function toss(x,y,z,tx,tz,time,power=0) {
    if (time-lastRelease<.67 || (last?.flat && !last.struck) || !openWater(tx,tz)) return false;
    const pebble=stones[next];
    next=(next+1)%capacity;
    last=pebble;
    tossCount++;
    const metres=Math.hypot(tx-x,tz-z);
    pebble.began=lastRelease=time;
    pebble.flat=power>0;
    pebble.contacts=0;
    pebble.skips=0;
    pebble.flight=power>0 ? metres/(4.4+5.9*power) : .48+.074*metres;
    pebble.sinkTime=0;
    pebble.struck=false;
    pebble.settled=false;
    pebble.sx=x;
    pebble.sy=y;
    pebble.sz=z;
    pebble.dx=tx;
    pebble.dz=tz;
    pebble.vx=(tx-x)/pebble.flight;
    pebble.vz=(tz-z)/pebble.flight;
    pebble.entry=surface(tx,tz,time+pebble.flight)+.035;
    pebble.vy=(pebble.entry-y)/pebble.flight+.5*gravity*pebble.flight;
    pebble.drop=Math.max(0,depthAt(tx,tz)-.038);
    pebble.launch={x,y,z,tx,tz,power,flight:pebble.flight};
    throwAge=0;
    if(pebble.flat) pebble.mesh.scale.copy(held.scale);
    else pebble.mesh.scale.setScalar(1);
    pebble.mesh.visible=true;
    pebble.mesh.position.set(x,y,z);
    return true;
  }

  function update(time) {
    throwAge=time-lastRelease;
    let result=null;
    for (const p of stones) {
      if (!p.mesh.visible) continue;
      let age=time-p.began;
      while (!p.struck && age>=p.flight) {
        if(!openWater(p.dx,p.dz)) {
          // A boat can enter a planned landing after release.
          p.mesh.visible=false;
          p.struck=true;
          p.settled=true;
          if(p.flat) result={skips:p.skips,best:bestSkips,blocked:true};
          break;
        }
        p.contacts++;
        const fallSpeed=gravity*p.flight-p.vy;
        const strength=p.flat ?
          THREE.MathUtils.clamp(.093*Math.hypot(p.vx,p.vz)+.12*fallSpeed,.22,1.12) :
          THREE.MathUtils.clamp(fallSpeed/4.5,.64,1.12);
        const impactTime=p.began+p.flight;
        hitWater(p.dx,p.dz,impactTime,strength,"stone",p.vx,p.vz);
        if(nextSkip(p,impactTime,fallSpeed)) {
          p.skips++;
          bestSkips=Math.max(bestSkips,p.skips);
          age=time-p.began;
        } else {
          p.struck=true;
          p.sinkTime=THREE.MathUtils.clamp(.12+p.drop*.59,.17,1.15);
          if(p.flat) result={skips:p.skips,best:bestSkips};
        }
      }
      if (!p.struck) {
        p.mesh.position.set(p.sx+p.vx*age,p.sy+p.vy*age-.5*gravity*age*age,p.sz+p.vz*age);
        if(p.flat) p.mesh.rotation.set(.20,(time-lastRelease)*22,.13);
        else p.mesh.rotation.set(age*11.7,age*7.4,age*5.1);
      } else if (!p.settled) {
        const sink=Math.min(1,(age-p.flight)/p.sinkTime);
        p.settled=sink===1;
        const drift=(1-Math.exp(-sink*4.6))*.070;
        const x=p.dx+p.vx*drift, z=p.dz+p.vz*drift;
        const bottom=waterHeight-depthAt(x,z)+.034;
        p.mesh.position.set(x,THREE.MathUtils.lerp(p.entry,bottom,1-Math.pow(1-sink,2.1)),z);
        p.mesh.rotation.set(age*8.8,age*6.4,age*4.9);
      }
    }
    return result;
  }

  function reset() {
    for(const p of stones) { p.mesh.visible=false; p.struck=false; }
    next=tossCount=bestSkips=0;
    last=null;
    lastRelease=-Infinity;
    throwAge=Infinity;
  }

  return {
    toss, update, reset, held,
    get sidearm() { return last?.flat && throwAge<.48; },
    age: () => throwAge,
    inspect: () => ({ tossCount, launch:last?.launch??null, skips:last?.skips??0, bestSkips, inFlight: stones.filter(s=>s.mesh.visible&&!s.struck).length,
      lastPosition:last?.mesh.position.toArray()??null, settled:stones.filter(s=>s.struck).length }),
  };
}
