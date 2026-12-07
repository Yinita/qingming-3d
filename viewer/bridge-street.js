import { buildStreetTrees } from "./bridge-street-trees.js";
import { buildLivingMarket } from "./bridge-market.js";
import { buildStreetHouses,revisedHouseIds } from "./bridge-houses.js";
import { buildLivestock } from "./bridge-livestock.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { riverWorker } from "./bridge-people.js";
import { createFreightCart } from "./bridge-freight.js";
import { buildStreetGround } from "./bridge-street-ground.js";
import { buildStreetWell } from "./bridge-well.js";
import { buildKitchenGarden } from "./bridge-garden.js";
import { buildWestFields } from "./bridge-fields.js";
import { westBankTrees } from "./bridge-west-bank.js";
import { bridgeDeckHeight, bridgeRailOffset, buildWoodenBridge, createSurfaceLibrary, detailedBox } from "./bridge-look.js";
import { canalDepth, canalOrigin } from "./bridge-canal-bed.js";
import { createStreetCollision, workerHeight, workerRadius } from "./bridge-collision.js";
import { willowSites } from "./bridge-foreground.js";
import { tileRoof } from "./bridge-architecture.js";

const robes=[0x728778,0x9c795b,0x687e91,0x9f7058,0xbeb194,0x718064,0x766475,0x9a9485];
const houseIds=new Set(["o0260","o0315","o0430","o0291","o0551"]);
const standingY=1.68;

function digits(object) {
  return Number(object.id.slice(1))||1;
}

function batch(root,parts,name,receive=true) {
  for(const [material,geometries] of parts) {
    const geometry=mergeGeometries(geometries);
    for(const mesh of geometries) mesh.dispose();
    if(!geometry) throw new Error("Could not assemble "+name);
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;
    mesh.castShadow=true;
    mesh.receiveShadow=receive;
    root.add(mesh);
  }
}

// At less than 85 pixels of projected height a 3 cm cell spans about
// 1.5 pixels. Cluster each posed body or garment part separately so a nearby
// sleeve cannot fuse with the torso and a hair colour cannot spread onto skin.
function smallResidentGeometry(parts) {
  const positions=[], normals=[], colors=[], dyes=[], indices=[];
  for(const geometry of parts) {
    const {position,normal,color,residentDye}=geometry.attributes;
    const cells=new Map(), remap=new Uint32Array(position.count);
    const counts=[];
    const start=positions.length/3;
    for(let i=0;i<position.count;i++) {
      const x=position.getX(i), y=position.getY(i), z=position.getZ(i);
      // All three axes of a posed resident fit in 256 three-centimetre cells.
      const key=(Math.floor(x/.03)+128)*65536+(Math.floor(y/.03)+128)*256+Math.floor(z/.03)+128;
      let v=cells.get(key);
      if(v===undefined) {
        v=positions.length/3;
        cells.set(key,v);
        positions.push(0,0,0); normals.push(0,0,0); colors.push(0,0,0);
        dyes.push(residentDye.getX(i));
        counts.push(0);
      }
      const k=v*3;
      positions[k]+=x; positions[k+1]+=y; positions[k+2]+=z;
      normals[k]+=normal.getX(i); normals[k+1]+=normal.getY(i); normals[k+2]+=normal.getZ(i);
      colors[k]+=color.getX(i); colors[k+1]+=color.getY(i); colors[k+2]+=color.getZ(i);
      counts[v-start]++;
      remap[i]=v;
    }
    for(let j=0;j<counts.length;j++) {
      const k=3*(start+j), weight=1/counts[j];
      const scale=1/(Math.hypot(normals[k],normals[k+1],normals[k+2])||1);
      for(let axis=0;axis<3;axis++) {
        positions[k+axis]*=weight;
        colors[k+axis]*=weight;
        normals[k+axis]*=scale;
      }
    }
    const index=geometry.index?.array;
    for(let j=0,n=index?.length??position.count;j<n;j+=3) {
      const a=remap[index ? index[j] : j];
      const b=remap[index ? index[j+1] : j+1];
      const c=remap[index ? index[j+2] : j+2];
      if(a!==b && b!==c && a!==c) indices.push(a,b,c);
    }
  }
  const mesh=new THREE.BufferGeometry();
  mesh.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  mesh.setAttribute("normal",new THREE.Float32BufferAttribute(normals,3));
  mesh.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  mesh.setAttribute("residentDye",new THREE.Float32BufferAttribute(dyes,1));
  mesh.setIndex(indices);
  return mesh;
}

function characterParts(surface,hatted,variant,slope,yaw,railPose,distantMaterial=null) {
  const temp=new THREE.Group();
  const worker=riverWorker(temp,surface,"resident",hatted,variant,!!distantMaterial);
  const height=slope===0 ? .009 : 0;
  worker.figure.position.y=height;
  const feet=worker.stand(x=>x*slope,0,height,0,yaw);
  worker.torsoPivot.position.x=[.018,-.023,.012,-.019][variant];
  worker.torsoPivot.rotation.set([-.039,.061,-.021,.034][variant],
    [.115,-.117,.077,-.103][variant],[.041,-.031,.021,-.039][variant]);
  worker.head.rotation.set([.021,-.065,.145,-.048][variant],
    [.38,-.39,.20,-.26][variant],[-.05,.059,-.035,.063][variant]);
  const [left,right]=worker.limbs.arms;
  const [leftElbow,rightElbow]=worker.limbs.elbows;
  left.rotation.set([.03,-.15,-.31,.07][variant],[.11,-.27,.21,.14][variant],[.14,.10,.14,.18][variant]);
  right.rotation.set([-.34,.08,.05,-.54][variant],[.19,.18,.10,-.23][variant],[-.10,-.09,-.12,-.20][variant]);
  leftElbow.rotation.set([-.17,-.30,-.95,-.21][variant],0,[-.08,-.20,-.30,-.13][variant]);
  rightElbow.rotation.set([-.72,-.13,-.17,-.81][variant],0,[.23,.07,.12,.31][variant]);
  const grips=[[.18,.34],[.37,.23],[.53,.18],[.24,.47]][variant];
  worker.limbs.hands.forEach((hand,i)=>hand.setGrip(grips[i]));
  if(railPose==="indicate") {
    worker.torsoPivot.rotation.set(-.12,-.10,.035);
    worker.head.rotation.set(-.13,-.18,-.055);
    right.rotation.set(1.36,-.15,.27,"YXZ");
    rightElbow.rotation.set(.27,0,-.04);
    worker.limbs.hands[1].group.rotation.set(.06,-.20,.16);
    worker.limbs.hands[1].setGrip(.04);
    left.rotation.set(.23,-.12,-.20);
    leftElbow.rotation.set(.67,0,.10);
  } else if(railPose==="watch") {
    worker.torsoPivot.rotation.set(-.17,.11,-.047);
    worker.head.rotation.set(-.22,.19,.04);
    left.rotation.set(-.20,.12,-.11);
    leftElbow.rotation.set(-.51,0,.10);
    right.rotation.set(.12,-.09,.15);
    rightElbow.rotation.set(.30,0,-.09);
  }
  worker.figure.updateMatrixWorld(true);
  const headMeshes=new Set();
  if(!distantMaterial && slope===0) worker.head.traverse(node=>{if(node.isMesh) headMeshes.add(node);});
  const headPivot=worker.head.getWorldPosition(new THREE.Vector3());
  const headParts=new Map();
  const parts=new Map(), point=new THREE.Vector3(),combined=[];
  worker.figure.traverse(node=>{
    if(!node.isMesh || node.parent===worker.straps) return;
    const material=node.material;
    const bucket=headMeshes.has(node) ? headParts : parts;
    if(!bucket.has(material)) bucket.set(material,[]);
    const geometry=node.geometry.clone();
    if(node.isSkinnedMesh) {
      const positions=geometry.attributes.position;
      for(let i=0;i<positions.count;i++) {
        point.fromBufferAttribute(positions,i);
        node.applyBoneTransform(i,point);
        positions.setXYZ(i,point.x,point.y,point.z);
      }
      geometry.deleteAttribute("skinIndex");
      geometry.deleteAttribute("skinWeight");
      geometry.computeVertexNormals();
    }
    geometry.applyMatrix4(node.matrixWorld);
    if(distantMaterial) {
      const count=geometry.attributes.position.count, vertexColor=geometry.attributes.color;
      const colors=new Float32Array(count*3), dye=new Float32Array(count);
      const tint=material.color.clone();
      if(material.userData.tileMetres===1) {
        // Average linear pigment of the linen's close-up weave shading.
        tint.r*=.495;
        tint.g*=.483;
        tint.b*=.450;
      }
      dye.fill(Number(material.userData.streetCloth===true));
      for(let i=0;i<count;i++) {
        colors[3*i]=tint.r*(vertexColor?.getX(i)??1);
        colors[3*i+1]=tint.g*(vertexColor?.getY(i)??1);
        colors[3*i+2]=tint.b*(vertexColor?.getZ(i)??1);
      }
      geometry.setAttribute("color",new THREE.BufferAttribute(colors,3));
      geometry.setAttribute("residentDye",new THREE.BufferAttribute(dye,1));
      combined.push(geometry);
    } else bucket.get(material).push(geometry);
    node.geometry.dispose();
  });
  if(distantMaterial) {
    const geometry=mergeGeometries(combined);
    const smallGeometry=smallResidentGeometry(combined);
    geometry.computeBoundingSphere();
    smallGeometry.boundingSphere=geometry.boundingSphere.clone();
    combined.forEach(part=>part.dispose());
    return {parts:[{material:distantMaterial,geometry,colored:true}],smallGeometry,feet};
  }
  const result=[];
  for(const [material,geometries] of [...parts,...headParts]) {
    result.push({material,geometry:mergeGeometries(geometries),
      colored:material.userData.streetCloth===true,
      pivot:headParts.get(material)===geometries ? headPivot : null});
    geometries.forEach(g=>g.dispose());
  }
  return {parts:result,feet};
}

function distantResidentMaterial() {
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.86,
    side:THREE.DoubleSide,shadowSide:THREE.FrontSide});
  material.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace("#include <common>",
      "#include <common>\nattribute float residentDye;");
    shader.vertexShader=shader.vertexShader.replace("#include <color_vertex>",`
      vColor=color;
      #ifdef USE_INSTANCING_COLOR
        vColor*=mix(vec3(1.),instanceColor,residentDye);
      #endif`);
  };
  material.customProgramCacheKey=()=>"distant-resident-garment-dye";
  return material;
}

const eye=new THREE.Vector3();
class ResidentDetail extends THREE.LOD {
  constructor(entries,near,far,smallGeometry) {
    super();
    const envelope=new THREE.Box3();
    for(const {source} of entries) envelope.expandByPoint(eye.set(source.x,.87,source.z));
    envelope.getCenter(this.position);
    this.radius=envelope.getSize(eye).length()*.5+1.42;
    this.detailByCamera=new WeakMap();
    // Distant parts share one instanced draw. Both meshes use the same
    // instance transforms, batch bounds and per-resident garment colours.
    this.distantMesh=far.children[0];
    this.distantGeometry=this.distantMesh.geometry;
    this.smallGeometry=smallGeometry;
    this.name="Street resident detail by projected size";
    this.addLevel(near,0);
    this.addLevel(far,1);
    near.position.copy(this.position).negate();
    far.position.copy(near.position);
    far.visible=false;
  }

  update(camera) {
    const range=eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(this.position)-this.radius;
    const raster=camera.userData.residentRasterHeight ?? Math.min(2,devicePixelRatio)*innerHeight;
    const projectedHeight=.86*raster*Math.abs(camera.projectionMatrix.elements[5])/Math.max(1,range);
    const near=this.levels[0].object, far=this.levels[1].object;
    const previous=this.detailByCamera.get(camera)??0;
    const detailed=range<9 || projectedHeight>(previous===0 ? 148 : 168);
    const small=!detailed && projectedHeight<(previous===2 ? 85 : 76);
    this.detailByCamera.set(camera,detailed ? 0 : small ? 2 : 1);
    near.visible=detailed;
    far.visible=!detailed;
    this.distantMesh.geometry=small ? this.smallGeometry : this.distantGeometry;
  }
}

function residents(root,entries,surface,floor) {
  const pose=new THREE.Object3D();
  const chunks=new Map(), templates=new Map();
  const headRotation=new THREE.Matrix4(), headAngles=new THREE.Euler(0,0,0,"YXZ");
  const anchorOffset=new THREE.Vector3();
  const nearby=new Set(), changedHeads=new Set();
  const turningHeads=entries.filter(o=>!o.bridge || o.railPose);
  const distantMaterial=distantResidentMaterial();
  for(const o of entries) {
    const template=o.bridge ? [o.hatted,o.variant,o.slope*o.width/o.scale,o.yaw,o.railPose] : [o.hatted,o.variant,0,0,null];
    const shape=template.join(":");
    const key=[shape,Math.floor(o.x/15),Math.floor(o.z/12)].join(":");
    if(!templates.has(shape)) templates.set(shape,{near:characterParts(surface,...template),
      far:characterParts(surface,...template,distantMaterial)});
    o.feet=templates.get(shape).near.feet;
    if(!chunks.has(key)) chunks.set(key,{shape,entries:[]});
    chunks.get(key).entries.push(o);
  }
  const update=new Set();
  function batchResidents(parts,people,name) {
    const group=new THREE.Group();
    for(const {material,geometry,colored,pivot} of parts) {
      const mesh=new THREE.InstancedMesh(geometry,material,people.length);
      mesh.name=name;
      mesh.castShadow=true;
      mesh.receiveShadow=true;
      if(pivot) mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      people.forEach((o,i)=>{
        const writeMatrix=()=>{
          pose.position.set(o.x,o.y,o.z);
          pose.rotation.y=o.yaw;
          pose.scale.set(o.hidden ? 0 : o.width,o.hidden ? 0 : o.scale,o.hidden ? 0 : o.width);
          pose.updateMatrix();
          if(pivot && (o.look || o.nod)) {
            headRotation.makeRotationFromEuler(headAngles.set(o.nod,o.look,0));
            anchorOffset.copy(pivot).applyMatrix4(headRotation).negate().add(pivot);
            headRotation.setPosition(anchorOffset);
            pose.matrix.multiply(headRotation);
          }
          mesh.setMatrixAt(i,pose.matrix);
        };
        const place=()=>{
          writeMatrix();
          update.add(mesh);
        };
        o.instances.push(place);
        if(pivot && (!o.bridge || o.railPose)) {
          (o.headInstances??=[]).push(()=>{
            writeMatrix();
            changedHeads.add(mesh);
          });
        }
        place();
        if(colored) mesh.setColorAt(i,new THREE.Color(o.robe));
      });
      group.add(mesh);
    }
    return group;
  }
  for(const {shape,entries:people} of chunks.values()) {
    const {near,far}=templates.get(shape);
    root.add(new ResidentDetail(people,batchResidents(near.parts,people,"Volumetric street residents"),
      batchResidents(far.parts,people,"Batched distant street residents"),far.smallGeometry));
  }
  // Follow the paved surface at each sole instead of projecting one flat oval
  // through both shoes and the neighbouring slabs.
  const groundResidents=entries.filter(person=>!person.bridge);
  const image=document.createElement("canvas");
  image.width=image.height=32;
  const ink=image.getContext("2d");
  const shade=ink.createRadialGradient(16,16,1,16,16,16);
  shade.addColorStop(0,"rgba(48,34,24,.68)");
  shade.addColorStop(.45,"rgba(48,34,24,.42)");
  shade.addColorStop(1,"rgba(48,34,24,0)");
  ink.fillStyle=shade;
  ink.fillRect(0,0,32,32);
  const shadowMap=new THREE.CanvasTexture(image);
  shadowMap.colorSpace=THREE.SRGBColorSpace;
  const shadowMaterial=new THREE.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1});
  const grid=4, stride=(grid+1)**2;
  const positions=new THREE.BufferAttribute(new Float32Array(groundResidents.length*2*stride*3),3);
  const uv=[],indices=[];
  const shadowGeometry=new THREE.BufferGeometry();
  shadowGeometry.setAttribute("position",positions.setUsage(THREE.DynamicDrawUsage));
  let movedShadows=false;
  groundResidents.forEach((person,i)=>{
    for(let foot=0;foot<2;foot++) {
      const start=(i*2+foot)*stride;
      for(let v=0;v<=grid;v++) for(let u=0;u<=grid;u++) {
        uv.push(u/grid,v/grid);
        if(v===grid || u===grid) continue;
        const a=start+v*(grid+1)+u, b=a+grid+1;
        indices.push(a,b,a+1,b,b+1,a+1);
      }
    }
    const place=()=>{
      const {x,y,z,yaw,width,feet,hidden}=person;
      const c=Math.cos(yaw), s=Math.sin(yaw);
      for(const [foot,at] of feet.entries()) {
        const a=at.yaw+yaw, ca=Math.cos(a),sa=Math.sin(a);
        const cx=x+width*(c*at.x+s*at.z), cz=z+width*(-s*at.x+c*at.z);
        let index=(i*2+foot)*stride;
        for(let v=0;v<=grid;v++) for(let u=0;u<=grid;u++,index++) {
          const dx=(u/grid-.5)*.32*width, dz=(v/grid-.60)*.43*width;
          const wx=cx+ca*dx+sa*dz, wz=cz-sa*dx+ca*dz;
          positions.setXYZ(index,hidden ? x : wx,hidden ? y : floor(wx,wz)+.004,hidden ? z : wz);
        }
      }
      movedShadows=true;
    };
    person.instances.push(place);
    place();
  });
  shadowGeometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  shadowGeometry.setIndex(indices);
  const shadows=new THREE.Mesh(shadowGeometry,shadowMaterial);
  shadows.name="Resident foot contact shadows";
  root.add(shadows);

  function sync() {
    for(const mesh of update) {
      mesh.instanceMatrix.needsUpdate=true;
      mesh.computeBoundingSphere();
      if(mesh.instanceMatrix.usage===THREE.DynamicDrawUsage) mesh.boundingSphere.radius+=.18;
    }
    update.clear();
    if(movedShadows) {
      positions.needsUpdate=true;
      shadowGeometry.computeBoundingSphere();
      movedShadows=false;
    }
  }
  sync();
  function updateHeads(dt,seconds,observer) {
    if(!observer) return;
    for(const o of turningHeads) {
      if(!o.headInstances || o.hidden) continue;
      const dx=observer.x-o.x, dz=observer.z-o.z;
      const range=Math.hypot(dx,dz);
      if(range>6.2 && !nearby.has(o)) continue;
      const bearing=Math.atan2(-dx,-dz)-o.yaw;
      const angle=Math.atan2(Math.sin(bearing),Math.cos(bearing));
      const interest=(1-THREE.MathUtils.smoothstep(range,2.8,6.2))*
        (1-THREE.MathUtils.smoothstep(Math.abs(angle),1.02,1.92));
      const idle=range<6.2 ? .046*Math.sin(seconds*.97+o.x*.85+o.z*.59) : 0;
      // On the crown a slow glance follows the river past the outstretched
      // hand; the opposite onlooker looks down, then out over the water.
      const watch=o.railPose && range<6.2;
      const target=watch ? .135*Math.sin(seconds*.47+o.x) : THREE.MathUtils.clamp(angle,-.41,.41)*interest+idle;
      const pitch=watch ? .071*Math.sin(seconds*.59+o.z) : .052*interest+idle*.63;
      o.look=THREE.MathUtils.damp(o.look??0,target,4.3,dt);
      o.nod=THREE.MathUtils.damp(o.nod??0,pitch,3.8,dt);
      if(range<6.2 || Math.abs(o.look)+Math.abs(o.nod)>.001) nearby.add(o);
      else {
        o.look=0;
        o.nod=0;
        nearby.delete(o);
      }
      for(const move of o.headInstances) move();
    }
    for(const mesh of changedHeads) mesh.instanceMatrix.needsUpdate=true;
    changedHeads.clear();
  }
  return {sync,updateHeads};
}

function placeResidents(entries,collisions,anchor,origin,streetHeight) {
  const landmarks=willowSites(anchor);
  function place(resident) {
    const radius=resident.solid.radius, height=workerHeight*resident.scale;
    for(let attempt=0;attempt<25;attempt++) {
      if(resident.bridge && attempt>0) break;
      const step=attempt ? .44*Math.ceil(attempt/8) : 0;
      const angle=(attempt%8)*Math.PI*.25+resident.yaw;
      const x=resident.source.x+step*Math.cos(angle), z=resident.source.z+step*Math.sin(angle);
      const y=resident.bridge ? resident.source.y : Math.max(resident.source.y,streetHeight(x,z));
      if(!resident.bridge) {
        const along=x-anchor.x, across=Math.abs(z-anchor.z);
        if(along>-15.6 && along<20.1 && across<1.38+radius) continue;
        if(x>-46 && x<-40.2 && z>anchor.z-3.4-radius && z<anchor.z+.7+radius) continue;
        if(canalDepth(origin,x,z)>.056 ||
           landmarks.some(t=>Math.hypot(x-t.x,z-t.z)<radius+.42*t.scale)) continue;
      }
      if(collisions.blocking(x,z,y,radius+.022,height,resident.solid)) continue;
      Object.assign(resident.solid,{x,z,bottom:y,top:y+height,enabled:true});
      Object.assign(resident,{x,y,z,shift:step,hidden:false});
      return;
    }
    resident.solid.enabled=false;
    resident.hidden=true;
  }
  const placed=entries.map(o=>{
    const solid=collisions.cylinder("resident",o.x,o.z,o.y,o.y,workerRadius*o.width);
    const resident={...o,solid,source:o,instances:[]};
    place(resident);
    return resident;
  }).filter(o=>!o.hidden);
  return {placed,place};
}

function timberHouse(root,collisions,surface,x,z,w,d,story,shade) {
  const shell=new THREE.Group();
  shell.name="Brick and timber riverside house";
  shell.position.set(x,0,z);
  root.add(shell);
  const plaster=surface("lime-plaster",shade,.67,.96);
  const timber=surface("tea-wood",0xa88c6e,.82,.85);
  const masonry=surface("worn-stone",0xc6b99c,.75,.91);
  const roof=surface("gray-roof-tile",0xb4ada0,.90,.82);
  const opening=surface("rail-wood",0x6d5941,.56,.92);
  const parts=new Map();
  function put(mat,width,height,depth,x,y,z,tilt=0) {
    const part=detailedBox(width,height,depth,mat,.018,0);
    part.rotateX(tilt);
    part.translate(x,y,z);
    if(!parts.has(mat)) parts.set(mat,[]);
    parts.get(mat).push(part);
  }
  const plinth=.29, eave=story+plinth, slope=.36, run=d*.5+.53;
  const clear=.42, bays=[-w/3,0,w/3], bayWidth=w/3;
  put(masonry,w+.19,.21,d+.16,0,.12,0);
  put(masonry,w+.31,.088,d+.27,0,.242,0);
  for(const side of [-1,1]) {
    const wallZ=side*(d*.5-.09), faceZ=side*d*.5;
    put(timber,w+.25,.22,.23,0,eave-.08,faceZ);
    put(plaster,w,story*.27,.18,0,eave-story*.135,wallZ);
    for(let i=0;i<=3;i++) {
      const x=(i/3-.5)*w;
      put(timber,.15,story,.225,x,plinth+story*.5,faceZ);
      put(masonry,.21,.20,.26,x,plinth+.053,faceZ);
      put(timber,.115,.136,.54,x,eave-.22,side*(d*.5+.112));
    }
    for(const [i,x] of bays.entries()) {
      const door=i===1&&side===1;
      const sill=door ? plinth : plinth+story*.31;
      const lintel=plinth+story*.73;
      const insetWidth=door ? Math.min(1.24,bayWidth*.78) : Math.min(1.12,bayWidth*.74);
      const pierWidth=(bayWidth-insetWidth)*.5;
      if(!door) put(plaster,bayWidth,sill-plinth,.18,x,(sill+plinth)*.5,wallZ);
      for(const edge of [-1,1]) {
        put(plaster,pierWidth,lintel-sill,.18,x+edge*(bayWidth-pierWidth)*.5,(sill+lintel)*.5,wallZ);
        put(timber,.071,lintel-sill,.105,x+edge*insetWidth*.5,(sill+lintel)*.5,faceZ);
      }
      put(opening,insetWidth+.06,lintel-sill+.04,.09,x,(sill+lintel)*.5,faceZ-side*clear);
      for(const h of [sill,lintel]) put(timber,insetWidth+.073,.081,.231,x,h,faceZ);
      if(door) {
        for(const edge of [-1,1]) {
          put(timber,.37,lintel-sill-.09,.067,x+edge*.33,(sill+lintel)*.5,faceZ-side*.17);
          put(masonry,.045,.07,.044,x+edge*.18,sill+.78,faceZ-side*.124);
        }
        put(masonry,insetWidth+.19,.15,.37,x,.095,faceZ+side*.08);
      } else {
        for(let bar=-2;bar<=2;bar++)
          put(timber,.036,lintel-sill,.065,x+insetWidth*bar/6,(sill+lintel)*.5,faceZ-side*.057);
        put(timber,insetWidth,.04,.065,x,(sill+lintel)*.5,faceZ-side*.047);
      }
    }
    const ends=Math.ceil(w/.28);
    for(let i=0;i<ends;i++) {
      const x=(i/(ends-1)-.5)*(w+.31);
      put(timber,.067,.091,.54,x,eave-.016,side*(run-.27),side*.12);
    }
  }
  for(const side of [-1,1]) {
    const wallX=side*(w*.5-.067);
    put(plaster,.14,story,d,wallX,story*.5+plinth,0);
    put(masonry,.17,.48,d-.12,wallX+side*.015,plinth+.24,0);
    for(const z of [-d*.48,0,d*.48]) put(timber,.17,story,.124,wallX+side*.058,story*.5+plinth,z);
    const gabled=new THREE.Shape();
    gabled.moveTo(-run,0);
    gabled.lineTo(run,0);
    gabled.lineTo(0,run*slope+.02);
    gabled.closePath();
    const g=new THREE.ExtrudeGeometry(gabled,{depth:.138,bevelEnabled:false});
    g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i));
    g.rotateY(Math.PI/2);
    g.translate(wallX-.069,eave-.032,0);
    parts.get(plaster).push(g);
    const angle=Math.atan(slope);
    for(const z of [-1,1]) {
      put(timber,.17,.13,Math.hypot(run,run*slope),wallX+side*.027,
        eave+run*slope*.5,z*run*.5,z*angle);
    }
  }
  put(opening,w+.81,.16,.18,0,eave+run*slope+.057,0);
  for(const x of [-1,1]) put(timber,.18,.25,.21,x*(w+.80)*.5,eave+run*slope+.106,0);
  tileRoof(shell,roof,w+.78,run,eave,0,slope);
  batch(shell,parts,"Textured masonry and glazed tile");
  collisions.box("house",x-w*.5,x+w*.5,z-d*.5,z+d*.5,0,eave+.65);
}

function marketProps(root,entries,surface,solids,anchor,origin,streetHeight) {
  const wood=surface("tea-wood",0xb4a082,.68,.84);
  const shade=surface("indigo-linen",0xc0af83,.31,.95);
  const iron=new THREE.MeshStandardMaterial({color:0x5e574c,roughness:.76,metalness:.32});
  const buckets=new Map();
  const placement=new THREE.Object3D(), local=new THREE.Object3D();
  const closedNames=new Set(["cart","sedan chair","umbrella"]);
  let count=0;
  for(const o of entries) {
    if(!closedNames.has(o.label)) continue;
    const x=o.x;
    const yaw=digits(o)*1.38, size=THREE.MathUtils.clamp(o.h/1.57,.65,1.31);
    const parts=[], envelope=new THREE.Box3();
    function set(g,mat,lx,ly,lz,sx=1,sy=1,sz=1,angle=0) {
      local.position.set(lx,ly,lz);
      local.scale.set(sx,sy,sz);
      local.rotation.set(angle,0,0);
      local.updateMatrix();
      g.applyMatrix4(local.matrix);
      g.computeBoundingBox();
      envelope.union(g.boundingBox);
      parts.push([mat,g]);
    }
    function plank(w,h,d,x,y,z,mat=wood) { set(detailedBox(w,h,d,mat),mat,x,y,z); }
    if(o.label==="cart") {
      plank(1.12,.16,1.55,0,.57,0);
      for(const side of [-1,1]) {
        plank(.11,.30,1.51,side*.51,.73,0);
        plank(.055,.064,1.85,side*.28,.62,-1.04);
        set(new THREE.TorusGeometry(.435,.046,7,30).rotateY(Math.PI/2),iron,side*.62,.46,0);
        for(let i=0;i<7;i++){
          const theta=i/7*Math.PI*2;
          set(new THREE.BoxGeometry(.055,.42,.045),wood,side*.620,
            .46+Math.cos(theta)*.20,Math.sin(theta)*.20,1,1,1,theta);
        }
      }
    } else if(o.label==="umbrella") {
      const points=[[0,1.23],[.22,1.18],[.63,1.02],[.96,.83],[1,.79],[.99,.765]]
        .map(([r,h])=>new THREE.Vector2(r,h+.6));
      set(new THREE.LatheGeometry(points,18),shade,0,0,0,.76,1,.76);
      plank(.04,1.91,.04,0,.96,0);
      plank(.30,.09,.30,0,.052,0,iron);
    } else if(o.label==="sedan chair") {
      plank(1.12,1.07,.73,0,.83,0,shade);
      plank(1.22,.13,.88,0,1.43,0);
      for(const x of [-.62,.62]) for(const z of [-.42,.42])
        plank(.06,1.29,.06,x,.77,z);
      for(const z of [-.42,.42]) plank(3.1,.09,.068,0,.69,z);
    }
    const extents=envelope.getSize(new THREE.Vector3()).multiplyScalar(size*.5);
    const offset=envelope.getCenter(new THREE.Vector3()).multiplyScalar(size)
      .applyAxisAngle(THREE.Object3D.DEFAULT_UP,yaw);
    const across=Math.abs(Math.sin(yaw))*extents.x+Math.abs(Math.cos(yaw))*extents.z;
    const z=x>-77 && x<-39 && Math.abs(o.z+offset.z-anchor.z)<1.26+across ?
      anchor.z+Math.sign(o.z-anchor.z||1)*(1.26+across)-offset.z : o.z;
    if(Math.abs(z-origin.y)<15 && canalDepth(origin,x,z)>.082) {
      for(const [,geometry] of parts) geometry.dispose();
      continue;
    }
    const y=Math.max(o.y||0,streetHeight(x,z));
    placement.position.set(x,y,z);
    placement.rotation.y=yaw;
    placement.scale.setScalar(size);
    placement.updateMatrix();
    const cell=Math.floor(x/18)+":"+Math.floor(z/14);
    if(!buckets.has(cell)) buckets.set(cell,new Map());
    const batchParts=buckets.get(cell);
    for(const [material,geometry] of parts) {
      if(!batchParts.has(material)) batchParts.set(material,[]);
      batchParts.get(material).push(geometry.applyMatrix4(placement.matrix));
    }
    if(o.label==="umbrella"){
      solids.cylinder("umbrella pole",x,z,y,y+1.91*size,.10*size);
      solids.cylinder("umbrella canopy",x,z,y+1.36*size,y+1.85*size,.76*size);
    } else {
      const collider=solids.orientedBox(o.label,extents.x,extents.z,extents.y*2);
      Object.assign(collider,{x:x+offset.x,z:z+offset.z,yaw,bottom:y+envelope.min.y*size,top:y+envelope.max.y*size});
    }
    count++;
  }
  for(const parts of buckets.values()) batch(root,parts,"Volumetric market props");
  return count;
}

export function createStreetScene(scene,objects,anchor,terrain) {
  const surface=createSurfaceLibrary();
  const root=new THREE.Group(), collisions=createStreetCollision();
  root.name="Volumetric perspective streets";
  root.visible=false;
  scene.add(root);
  const bridge=new THREE.Group();
  bridge.name="Timber bridge for perspective exploration";
  root.add(bridge);
  buildWoodenBridge(bridge,anchor,surface);
  const origin=canalOrigin(anchor);
  const streetHeight=buildStreetGround(root,origin,surface,anchor,terrain);
  const replacements=new Set();
  const people=[], treeObjects=[];
  const curb=bridgeRailOffset-.365;
  const rail=[[-66.3,curb,-2.47],[-63.7,-curb,1.32],[-60.1,curb,-2.36,"indicate"],
    [-57.8,-curb,.24,"watch"],[-54.3,curb,-2.19],[-50.7,-curb,Math.PI+.15]];
  const closeBridge=(x,z)=>Math.abs(x-anchor.x)<10.7 && Math.abs(z-anchor.z)<1.75;
  objects.forEach(o=>{
    if(o.label==="person"){
      replacements.add(o.id);
      if(closeBridge(o.x,o.z)) return;
      if(o.x>-76 && o.x<-65 && o.z<anchor.z-.2 && o.z>anchor.z-8.5) return;
      if(o.x>-49.0 && o.x<-39.8 && Math.abs(o.z-anchor.z)<2.3) return;
      if(Math.abs(o.z-origin.y)<15 && canalDepth(origin,o.x,o.z)>.056) return;
      const n=digits(o), scale=THREE.MathUtils.clamp(o.h/standingY,.61,1.16);
      // Assign clothing, occupation silhouette and headwear independently of annotation order.
      let appearance=Math.imul(n,0x9e3779b1);
      appearance=Math.imul(appearance^(appearance>>>16),0x85ebca6b)>>>0;
      people.push({x:o.x,z:o.z,y:o.y||0,yaw:Math.PI+Math.sin(n*1.9)*1.85,scale,
        width:scale*(.78+.28*(.5+.5*Math.sin(n))),robe:robes[appearance%robes.length],
        hatted:(appearance>>>8)%5===0,variant:(appearance>>>20)%4});
    } else if(o.label==="tree"){
      replacements.add(o.id);
      if(o.id==="o0288" || o.id==="o0400") return;
      if(Math.abs(o.z-origin.y)<15 && canalDepth(origin,o.x,o.z)>.08) return;
      treeObjects.push(o);
    } else if(houseIds.has(o.id) || revisedHouseIds.has(o.id) || ["cart","horse","donkey","ox","sedan chair","umbrella"].includes(o.label)) {
      replacements.add(o.id);
    }
  });
  for(const [i,[x,z,yaw,railPose]] of rail.entries()){
    const slope=(bridgeDeckHeight(anchor,x+.05)-bridgeDeckHeight(anchor,x-.05))/.1;
    people.push({x,z:z+anchor.z,y:bridgeDeckHeight(anchor,x),yaw,railPose,scale:.98,slope,
      width:.82,robe:robes[i],hatted:i%3===0,variant:i%4,bridge:true});
  }
  const bank=[[-74.28,1.52],[-69.75,2.18],[-47.35,2.0],[-44.95,2.56],[-40.20,2.05]];
  for(const [i,[x,z]] of bank.entries())
    people.push({x,z:z+anchor.z,y:0,yaw:1.26+i*.44,scale:.99,width:.88,robe:robes[(i+3)%robes.length],hatted:i%2===0,variant:(i+1)%4});
  const buildings=[
    [-71.73,-51.41,5.81,3.42,2.86,0xe4cfaa],[-69.32,-62.85,5.24,3.08,2.62,0xdac5a4],
    [-47.15,-55.44,5.75,3.79,2.97,0xead6b8],[-41.74,-56.44,5.15,3.62,2.82,0xe3caaa],
    [-50.54,-28.78,5.12,3.86,2.70,0xd9c5a0],[-44.16,-29.86,6.06,4.10,3.01,0xd5bb9d],
    [-37.08,-28.31,5.44,3.30,2.75,0xe0cfad],
    [71.79,-57.14,5.87,3.21,2.49,0xe1cbaa],
  ];
  for(const [i,spec] of buildings.entries()) {
    if(i===0) continue;
    timberHouse(root,collisions,surface,...spec);
    const [x,z,width,depth]=spec;
    streetHeight.addThreshold(x,z+depth*.5+.57,width*.79,.94,4379+i*37);
  }
  const housing=buildStreetHouses(root,collisions,surface,objects);
  const crowns=buildStreetTrees(root,[...treeObjects,...westBankTrees],surface,collisions,anchor,{
    groundAt:streetHeight,
    registerRoot:streetHeight.addRootSurface,
  });
  const props=marketProps(root,objects,surface,collisions,anchor,origin,streetHeight);
  const livestock=buildLivestock(root,collisions,objects,anchor,origin,streetHeight);
  const market=buildLivingMarket(root,collisions,surface,streetHeight,origin);
  const freight=createFreightCart(root,collisions,surface,streetHeight);
  const well=buildStreetWell(root,collisions,surface,streetHeight);
  const garden=buildKitchenGarden(root,collisions,surface,streetHeight);
  const fields=buildWestFields(root,collisions,surface,streetHeight);
  const {placed,place}=placeResidents(people,collisions,anchor,origin,streetHeight);
  const {sync:syncResidents,updateHeads}=residents(root,placed,surface,streetHeight);
  function registerHouse(object) {
    const house=collisions.meshBox("existing house",object);
    for(const p of placed) {
      if(p.hidden || p.y+.045>=house.top || p.solid.top<=house.bottom) continue;
      const dx=Math.max(house.minX-p.x,0,p.x-house.maxX), dz=Math.max(house.minZ-p.z,0,p.z-house.maxZ);
      if(dx*dx+dz*dz>=p.solid.radius**2) continue;
      place(p);
      for(const placeInstance of p.instances) placeInstance();
    }
    syncResidents();
  }
  return {root,bridge,replacements,collisions,registerHouse,streetHeight,updateHeads,market,freight,livestock,housing,well,garden,fields,
    updateTrees:crowns.update,foliage:crowns.inspect,inspect:()=>({people:placed.filter(p=>!p.hidden).length,
    relocated:placed.filter(p=>!p.hidden&&p.shift>0).length,bridgePeople:placed.filter(p=>!p.hidden&&p.bridge).length,
    trees:treeObjects.length+westBankTrees.length,houses:buildings.length,props:props+livestock.count,
    livestock:livestock.count,colliders:collisions.inspect()})};
}
