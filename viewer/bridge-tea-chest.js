import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { detailedBox } from "./bridge-look.js";

export const teaChestSize={halfX:.385*.75,halfZ:.351*.75,height:.616*.75};
export const teaChestGrip={x:.286,y:.404,z:.202};

function paperLabel(width,height,text,seal) {
  const canvas=document.createElement("canvas");
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#d5b686";
  ctx.fillRect(0,0,width,height);
  for(let i=0;i<1300;i++) {
    const x=(i*173.19)%width,y=(i*91.11)%height;
    ctx.fillStyle=i%2 ? "#543d2621" : "#fff4cc2b";
    ctx.fillRect(x,y,1+(i%7),1);
  }
  ctx.strokeStyle="#88412c";
  ctx.lineWidth=3;
  ctx.strokeRect(8,8,width-16,height-16);
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.fillStyle="#503221";
  ctx.font=`bold ${Math.floor(height*.59)}px 'Noto Serif CJK SC', 'Songti SC', serif`;
  ctx.fillText(text,width*.5,height*.51);
  if(seal) {
    const edge=height*.17;
    ctx.fillStyle="#9e3c29";
    ctx.fillRect(width*.76,height*.65,edge,edge);
    ctx.strokeStyle="#d28658";
    ctx.lineWidth=1;
    ctx.strokeRect(width*.76+3,height*.65+3,edge-6,edge-6);
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.anisotropy=8;
  return new THREE.MeshStandardMaterial({map,roughness:.95});
}

function wrappingPaper() {
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=512;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#f7efdf";
  ctx.fillRect(0,0,512,512);
  let seed=37641;
  function sample() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  }
  // Small, irregular fibres show through the soft folds under grazing light.
  for(const ink of ["#705f4825","#aa997640","#fffff490"]) {
    ctx.strokeStyle=ink;
    ctx.lineWidth=.8;
    ctx.beginPath();
    for(let i=0;i<6800;i++) {
      const x=sample()*512, y=sample()*512, angle=(sample()-.5)*2.3;
      const length=1+sample()*5;
      ctx.moveTo(x,y);
      ctx.lineTo(x+length*Math.cos(angle),y+length*Math.sin(angle));
    }
    ctx.stroke();
  }
  function xy(radius,angle) {
    return [256+radius*Math.cos(angle),256-radius*Math.sin(angle)];
  }
  // One dark tucked edge and one pale lip per pleat; draw past the rim
  // into the annulus used by the UVs of the vertical side.
  for(let i=0;i<12;i++) {
    const theta=i*Math.PI/6;
    const edge=theta+.045*Math.sin(3*theta+.8);
    const start=xy(14+sample()*18,edge+.40);
    const mid=xy(135,edge+.19);
    const rim=xy(202,edge+.07);
    const end=xy(251,edge+.01);
    ctx.beginPath();
    ctx.moveTo(...start);
    ctx.quadraticCurveTo(...mid,...rim);
    ctx.lineTo(...end);
    ctx.quadraticCurveTo(...xy(186,edge+.12),...xy(104,edge+.25));
    ctx.closePath();
    ctx.fillStyle="#75644d45";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(...start);
    ctx.quadraticCurveTo(...mid,...rim);
    ctx.lineTo(...end);
    ctx.strokeStyle="#fffde990";
    ctx.lineWidth=1.8;
    ctx.stroke();
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}

// Fold the wrapper into the top of a pressed cake. The pleats wind inward
// from the rim and flatten where the paper is gathered under the tie.
function wrappedCake(exposedTop) {
  const profile=[
    // radius, height, fold depth, circumferential offset
    [.060,-.0255,.0005,0], [.066,-.023,.0008,0],
    [.069,-.015,.0009,.025], [.070,.015,.0014,.045], [.068,.023,.0018,.075],
    [.061,.025,.0022,.13], [.043,.025,.0026,.21], [.022,.025,.0017,.32],
    [.004,.024,.0005,.42],
  ];
  // Only six parcels expose their top. Adjacent cakes cover the tucked paper
  // at the middle of each contact face on every lower layer.
  const rings=exposedTop ? profile : profile.slice(0,6);
  const sectors=exposedTop ? 48 : 24, folds=12;
  const points=[], colors=[], uv=[], indices=[];
  for (const [radius,height,depth,twist] of rings) {
    for(let i=0;i<sectors;i++) {
      const theta=2*Math.PI*i/sectors;
      const angle=theta+twist+.045*Math.sin(3*theta+.8);
      const crease=.5+.5*Math.cos(folds*theta);
      const irregular=.0007*Math.cos(5*theta)+.0005*Math.sin(7*theta);
      const r=radius+(irregular+depth*(crease-.5))*Math.min(1,radius/.04);
      const top=Math.max(0,height/.025);
      points.push(r*Math.cos(angle),height+top*depth*(crease-.5),r*Math.sin(angle));
      const shade=.92+.08*crease-.048*Math.sin(2*theta+radius*15);
      colors.push(shade,shade,shade);
      const textureRadius=height>=.023 ? r/.068*.395 : .395+(.023-height)*1.87;
      uv.push(.5+textureRadius*Math.cos(angle),.5+textureRadius*Math.sin(angle));
    }
  }
  for(let row=0;row<rings.length-1;row++) for(let i=0;i<sectors;i++) {
    const a=row*sectors+i, b=row*sectors+(i+1)%sectors;
    indices.push(a,a+sectors,b, b,a+sectors,b+sectors);
  }
  if(exposedTop) {
    const last=(rings.length-1)*sectors;
    for(let i=1;i<sectors-1;i++) indices.push(last,last+i+1,last+i);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return geometry;
}

function bundleLashing(top) {
  const bottom=.082, radius=.072, turn=.008;
  // A tight cord follows a level lid, vertical sides and rounded corners.
  // A stretched circular ring sinks into the stack between its poles.
  const profile=[
    [0,top+.003], [.049,top+.0018], [radius-turn,top+.001],
    [radius,top-turn], [radius+.0007,(top+bottom)*.5], [radius,bottom+turn],
    [radius-turn,bottom], [0,bottom-.001],
    [-radius+turn,bottom], [-radius,bottom+turn], [-radius-.0007,(top+bottom)*.5],
    [-radius,top-turn], [-radius+turn,top+.001], [-.049,top+.0018],
  ];
  const curve=new THREE.CatmullRomCurve3(profile.map(([x,y])=>new THREE.Vector3(x,y,0)),true);
  return new THREE.TubeGeometry(curve,40,.0017,5,true);
}

export function buildTeaChest(surface) {
  const {halfX,halfZ,height}=teaChestSize;
  const chest=new THREE.Group(), lid=new THREE.Group(), contents=new THREE.Group(), latch=new THREE.Group();
  chest.name="茶叶货箱";
  lid.name="Tea chest hinged lid";
  contents.name="Packed tea cakes";
  latch.name="Tea chest iron hasp";
  const board=[0xe1bc8f,0xcfa97c,0xdfb78c,0xc7a580].map(color=>surface("tea-wood",color,.91,.92));
  const edge=surface("rail-wood",0xc49b71,.85,.89);
  const inside=surface("tea-wood",0xc19f75,.84,.97);
  const iron=new THREE.MeshStandardMaterial({color:0x49443d,roughness:.73,metalness:.58});
  const pin=new THREE.MeshStandardMaterial({color:0x766149,roughness:.64,metalness:.58});
  const wrap=wrappingPaper();
  const paper=[0xd9bd8c,0xd0b487,0xd9c7a2].map(color=>new THREE.MeshStandardMaterial({
    color,map:wrap,bumpMap:wrap,bumpScale:.0006,roughness:.96,vertexColors:true,
  }));
  const cord=new THREE.MeshStandardMaterial({color:0x856740,roughness:.98});
  const label=paperLabel(192,168,"茶",true);
  const band=paperLabel(224,106,"茶餅",false);
  const sideLabel=new THREE.PlaneGeometry(.101,.0884);
  const wrapLabel=new THREE.PlaneGeometry(.092,.0435);
  const nail=new THREE.SphereGeometry(.0061,9,6);
  const barrel=new THREE.CylinderGeometry(.008,.008,.058,10);
  const handle=new THREE.TorusGeometry(.029,.0038,6,20);
  let part=0;
  function mesh(parent,geometry,material,x,y,z) {
    const piece=new THREE.Mesh(geometry,material);
    piece.position.set(x,y,z);
    piece.castShadow=piece.receiveShadow=true;
    parent.add(piece);
    return piece;
  }
  function block(parent,material,w,h,d,x,y,z,bevel=.006) {
    return mesh(parent,detailedBox(w,h,d,material,bevel,++part*.197),material,x,y,z);
  }
  const shoulder=height-.037, wall=.024, sideX=halfX-.015, endZ=halfZ-.016;
  const lidBack=-endZ-.003;
  block(chest,inside,2*sideX,.026,2*endZ,0,.045,0);
  for(const x of [-.187,.187]) block(chest,edge,.055,.039,2*endZ,x,.0195,0);
  for(let i=0;i<3;i++) {
    const low=.049+(shoulder-.049)*i/3, high=.049+(shoulder-.049)*(i+1)/3;
    const y=(low+high)*.5, wood=board[i];
    for(const sign of [-1,1]) {
      block(chest,wood,2*sideX,high-low-.002,wall,0,y,sign*(endZ-wall*.5));
      block(chest,board[i+1],wall,high-low-.002,2*(endZ-wall),sign*(sideX-wall*.5),y,0);
    }
  }
  for(const sign of [-1,1]) {
    block(chest,inside,2*(sideX-wall),.367,.008,0,.244,sign*(endZ-wall-.003));
    block(chest,inside,.008,.367,2*(endZ-wall),sign*(sideX-wall-.003),.244,0);
  }
  for(const y of [.118,.344]) for(const sign of [-1,1]) {
    block(chest,iron,2*halfX-.004,.031,.011,0,y,sign*(endZ+.004),.003);
    block(chest,iron,.012,.031,2*endZ,sign*(sideX+.006),y,0,.003);
    for(const x of [-.229,.229]) mesh(chest,nail,pin,x,y,sign*(endZ+.010)).scale.z=.48;
    for(const z of [-.208,.208]) mesh(chest,nail,pin,sign*(sideX+.013),y,z).scale.x=.48;
  }
  for(const sign of [-1,1]) {
    block(chest,iron,.011,.085,.065,sign*(sideX+.006),.259,0,.003);
    const liftRing=mesh(chest,handle,pin,sign*(sideX+.011),.249,0);
    liftRing.rotation.y=Math.PI*.5;
    mesh(chest,nail,pin,sign*(sideX+.013),.286,0).scale.x=.48;
    for(const end of [-1,1]) {
      const {x,y,z}=teaChestGrip;
      const gripRing=mesh(chest,new THREE.TorusGeometry(.023,.0032,7,20),pin,sign*x,y,end*z);
      gripRing.rotation.y=Math.PI*.5;
      gripRing.scale.y=.70;
      block(chest,iron,.010,.036,.046,sign*(sideX+.005),y-.018,end*z,.003);
    }
  }
  const stamp=mesh(chest,sideLabel,label,.104,.235,endZ+.0007);
  stamp.rotation.z=-.044;
  stamp.castShadow=false;

  // The hinge side faces down the street while the porter is carrying the box.
  // Seat its merchant's mark between the two iron bands on a pinned wood tally.
  const tallyY=.233, tallyZ=-endZ-.005;
  block(chest,edge,.190,.111,.008,0,tallyY,tallyZ,.003);
  const tally=mesh(chest,sideLabel,label,0,tallyY,tallyZ-.0045);
  tally.rotation.y=Math.PI;
  tally.scale.set(1.25,1.09,1);
  tally.castShadow=false;
  for(const x of [-.081,.081]) mesh(chest,nail,pin,x,tallyY,tallyZ-.005).scale.set(.75,.75,.28);

  lid.position.set(0,shoulder,lidBack);
  chest.add(lid);
  const lidDepth=2*endZ+.001;
  for(let i=0;i<4;i++) {
    const length=lidDepth/4;
    block(lid,board[i],2*sideX+.007,.030,length-.0016,0,.017,(i+.5)*length,.0045);
  }
  for(const x of [-.18,.18]) {
    block(lid,edge,.037,.013,lidDepth-.022,x,-.004,lidDepth*.5);
    // The longitudinal battens hold the four transverse boards together.
    // Leave their hinge leaves exposed and keep their crowns inside the closed hull.
    block(lid,edge,.031,.007,lidDepth-.126,x,.033,lidDepth*.5+.047,.003);
    for(const z of [.135,lidDepth-.046]) mesh(lid,nail,pin,x,.0355,z).scale.set(.73,.19,.73);
    block(lid,iron,.031,.004,.095,x,.033,.049,.0025);
    block(chest,iron,.031,.058,.006,x,shoulder-.029,lidBack-.006,.003);
    mesh(chest,barrel,iron,x,shoulder,lidBack-.006).rotation.z=Math.PI*.5;
    for(const z of [.027,.071]) mesh(lid,nail,pin,x,.035,z).scale.y=.40;
  }
  block(chest,iron,.044,.051,.008,0,shoulder-.058,endZ+.005,.003);
  const staple=mesh(chest,handle,pin,0,shoulder-.048,endZ+.012);
  staple.scale.set(.35,.34,1);
  latch.position.set(0,.019,lidDepth+.006);
  lid.add(latch);
  block(latch,iron,.025,.072,.006,0,-.028,0,.003);
  mesh(latch,nail,pin,0,-.056,.003).scale.z=.52;

  chest.add(contents);
  for(const x of [-.178,0,.178]) block(contents,edge,.061,.062,.407,x,.090,0);
  block(contents,inside,2*(sideX-wall)-.008,.022,2*(endZ-wall)-.015,0,.129,0);
  const topCake=wrappedCake(true), lowerCake=wrappedCake(false);
  const cakeTop=layers=>.083+layers*.052;
  const lashings={2:bundleLashing(cakeTop(2)),3:bundleLashing(cakeTop(3))};
  const tie=new THREE.TorusGeometry(.004,.0016,6,14);
  const tieEnds=new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-.021,-.001,.003), new THREE.Vector3(-.011,.002,.005),
    new THREE.Vector3(0,.002,0), new THREE.Vector3(.007,.004,-.001),
    new THREE.Vector3(.017,0,-.009),
  ]),14,.0015,5,false);
  for(let row=0;row<2;row++) for(let column=-1;column<=1;column++) {
    const order=row*3+column+1;
    const bundle=new THREE.Group();
    bundle.position.set(column*.154,.058,(row-.5)*.204);
    bundle.rotation.y=.17*Math.sin(order*6);
    contents.add(bundle);
    const layers=order===3 ? 2 : 3;
    for(let layer=0;layer<layers;layer++) {
      const cake=mesh(bundle,layer===layers-1 ? topCake : lowerCake,paper[(order+layer)%3],0,.109+layer*.052,0);
      cake.rotation.y=.52*layer;
    }
    const top=cakeTop(layers);
    for(const angle of [.22,1.86]) {
      const loop=mesh(bundle,lashings[layers],cord,0,0,0);
      loop.rotation.y=angle;
    }
    const knot=mesh(bundle,tie,cord,0,top+.004,0);
    knot.rotation.set(-1.05,.16,.38);
    mesh(bundle,tieEnds,cord,0,top+.004,0);
    const ticket=mesh(bundle,wrapLabel,band,.003,top+.0012,.006);
    ticket.rotation.x=-Math.PI*.5;
    ticket.castShadow=false;
  }

  // Keep the four moving assemblies separate and merge their fixed details by material.
  const sources=new Set();
  function mergeAssembly(assembly,children) {
    assembly.updateWorldMatrix(true,true);
    const inverse=assembly.matrixWorld.clone().invert(), matrix=new THREE.Matrix4();
    const byMaterial=new Map();
    for(const child of children) {
      child.traverse(piece=>{
        if(!piece.isMesh) return;
        const material=piece.material;
        if(!byMaterial.has(material)) byMaterial.set(material,[]);
        const local=matrix.multiplyMatrices(inverse,piece.matrixWorld);
        byMaterial.get(material).push(piece.geometry.clone().applyMatrix4(local));
        sources.add(piece.geometry);
      });
      assembly.remove(child);
    }
    for(const [material,parts] of byMaterial) {
      const combined=mesh(assembly,mergeGeometries(parts),material,0,0,0);
      combined.castShadow=material!==label && material!==band;
      for(const part of parts) part.dispose();
    }
  }
  mergeAssembly(chest,chest.children.filter(part=>part.isMesh));
  mergeAssembly(lid,lid.children.filter(part=>part.isMesh));
  mergeAssembly(latch,[...latch.children]);
  mergeAssembly(contents,[...contents.children]);
  for(const geometry of sources) geometry.dispose();

  let time=0, angle=0, unlatch=0;
  const maxAngle=1.86;
  const {smoothstep}=THREE.MathUtils;
  function animate(dt,open) {
    time=THREE.MathUtils.clamp(time+dt*(open ? 1 : -1.5),0,.88);
    unlatch=smoothstep(time,0,.22);
    angle=maxAngle*smoothstep(time,.14,.88);
    lid.rotation.x=-angle;
    latch.rotation.x=-1.52*unlatch;
    contents.visible=angle>.019;
  }
  function lidVolume(sweep=false) {
    const tilt=sweep ? maxAngle : angle;
    const tip=(lidDepth+.006)*Math.cos(tilt);
    const near=lidBack+Math.min(0,tip)-.026, far=lidBack+(sweep ? lidDepth+.020 : Math.max(0,tip)+.024);
    return {halfX:sideX+.007,halfZ:(far-near)*.5,z:(near+far)*.5,bottom:shoulder-.026,
      top:shoulder+(sweep ? lidDepth+.050 : (lidDepth+.006)*Math.sin(tilt)+.04)};
  }
  animate(0,false);
  return {mesh:chest,animate,lidVolume,get closed() { return time===0; },get raised() { return angle>.025; },
    inspect:()=>({angle,unlatch,visible:contents.visible})};
}
