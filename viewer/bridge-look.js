import * as THREE from "three";
import { mooredSkiff } from "./bridge-boat.js";
import { buildCanal } from "./bridge-water.js";
import { buildCanalBed, canalOrigin } from "./bridge-canal-bed.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const materialRoot = "../data/bridge-finish/";
const finishLoader=new THREE.TextureLoader();
let loadSurfaceTexture=url=>finishLoader.loadAsync(url);
export function setSurfaceTextureLoader(load) {
  loadSurfaceTexture=load;
}
const finishSets=new Map();
export const bridgeRailOffset=1.23;
const bridgeSections=[-10.606,-2.62,3.62,10.606];
const bridgePosts=[-10.52,-8.48,-6.51,-4.55,-2.62,-.58,1.55,3.62,5.55,7.42,9.35,10.52];
const postCapHalfX=.0945, postCrownHalfX=.063, postCapDrop=.018;

export function bridgeDeckHeight(anchor,x) {
  const u=x-anchor.x;
  return Math.max(0,Math.min(2.593,.3247*(u+10.607),.3711*(10.606-u)));
}
// Centerline height of the top bearing surface, with the post caps included.
export function bridgeRailTop(anchor,x) {
  const u=x-anchor.x;
  if(!Number.isFinite(u) || u<bridgePosts[0]-postCapHalfX || u>bridgePosts.at(-1)+postCapHalfX)
    return -Infinity;
  for(const post of bridgePosts) {
    const offset=Math.abs(u-post);
    if(offset<=postCapHalfX) {
      const bevel=Math.max(0,(offset-postCrownHalfX)/(postCapHalfX-postCrownHalfX));
      return bridgeDeckHeight(anchor,anchor.x+post)+1.125-bevel*postCapDrop;
    }
  }
  const slope=u<bridgeSections[1] ? .3247 : u>bridgeSections[2] ? -.3711 : 0;
  return bridgeDeckHeight(anchor,x)+1+.065*Math.hypot(1,slope);
}

// True only when the whole contact footprint fits on one flat crown bay.
export function bridgeRailClearSpan(anchor,x,halfWidth) {
  const u=x-anchor.x;
  if(!Number.isFinite(u) || !Number.isFinite(halfWidth) || halfWidth<0) return false;
  const left=u-halfWidth,right=u+halfWidth;
  return left>bridgeSections[1]+postCapHalfX && right<bridgeSections[2]-postCapHalfX &&
    bridgePosts.every(post=>right<post-postCapHalfX || left>post+postCapHalfX);
}
const materialScale = {
  "tea-wood": 1.4, "rail-wood": 2.0, "stone-paving": 3.8,
  "gray-roof-tile": 2.4, "lime-plaster": 2.5, "indigo-linen": 1.0,
  "worn-stone": 1.25, "willow-bark": 1.7, "packed-earth": 2.4,
  "sandstone-approach": 2.0, "sandstone-flagstone-4k": 2.0,
  "rough-linen": .30,
};

export function createSurfaceLibrary() {
  function load(id, file, srgb = false) {
    return loadSurfaceTexture(materialRoot + id + "/" + file,{priority:id==="rough-linen"}).then(map => {
      if (srgb) map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      if (id === "rough-linen") map.repeat.setScalar(1 / materialScale[id]);
      map.anisotropy = 8;
      return map;
    });
  }

  function maps(id) {
    if (!finishSets.has(id)) {
      const format=id.startsWith("sandstone-") || id==="rough-linen" ? "webp" : "png";
      finishSets.set(id, Promise.all([load(id, "basecolor.webp", true), load(id, "normal."+format), load(id, "orm."+format)]));
    }
    return finishSets.get(id);
  }

  function surface(id, color = 0xffffff, normalStrength = 1, roughnessFactor = 1, detail = null) {
    const mat = id.endsWith("linen") ? new THREE.MeshPhysicalMaterial({
      color, roughness:.85, sheen:.27, sheenColor:0xcabc9e, sheenRoughness:.81,
    }) : new THREE.MeshStandardMaterial({ color, roughness: .78, metalness: 0 });
    mat.userData.tileMetres = materialScale[id];
    mat.userData.grain = id.endsWith("wood");
    function install([colorMap, normal, orm]) {
      mat.map = colorMap;
      mat.normalMap = normal;
      mat.normalScale.setScalar(normalStrength);
      mat.roughnessMap = orm;
      mat.roughness = roughnessFactor;
      mat.aoMap = orm;
      mat.aoMapIntensity = .65;
      mat.needsUpdate = true;
      mat.userData.surfaceReady = true;
    }
    const baseReady=maps(id).then(install,err=>console.warn("Bridge material could not be loaded",id,err.message));
    if(detail) Promise.all([baseReady,maps(detail)]).then(([,textures])=>install(textures),
      err=>console.warn("Bridge detail could not be loaded",detail,err.message));
    return mat;
  }

  surface.project = (id, options) => {
    const material = new THREE.MeshStandardMaterial(options);
    const detail={
      finishColor:{value:null}, finishNormal:{value:null}, finishOrm:{value:null},
      finishMetres:{value:materialScale[id]}, finishReady:{value:0},
    };
    maps(id).then(([color,normal,orm])=>{
      detail.finishColor.value=color;
      detail.finishNormal.value=normal;
      detail.finishOrm.value=orm;
      detail.finishReady.value=1;
      material.userData.surfaceReady=true;
    },err=>console.warn("Projected material could not be loaded",id,err.message));
    material.customProgramCacheKey=()=>"projected-building-finish";
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,detail);
      shader.vertexShader=shader.vertexShader.replace("#include <common>","#include <common>\nvarying vec3 finishPoint;")
        .replace("#include <begin_vertex>","#include <begin_vertex>\nfinishPoint=(modelMatrix*vec4(position,1.)).xyz;");
      shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`#include <common>
        varying vec3 finishPoint;
        uniform sampler2D finishColor,finishNormal,finishOrm;
        uniform float finishMetres,finishReady;
        vec3 finishSample(sampler2D source,vec3 p,vec3 w) {
          return texture2D(source,p.zy).rgb*w.x + texture2D(source,p.xz).rgb*w.y
              + texture2D(source,p.xy).rgb*w.z;
        }
      `)
      .replace("#include <color_fragment>",`#include <color_fragment>
        vec3 finishUV=finishPoint/finishMetres;
        vec3 finishWeight=pow(abs(normalize(cross(dFdx(finishPoint),dFdy(finishPoint)))),vec3(7.));
        finishWeight/=max(dot(finishWeight,vec3(1.)),.001);
        vec3 pigment=finishSample(finishColor,finishUV,finishWeight);
        vec3 relief=finishSample(finishOrm,finishUV,finishWeight);
        vec3 litSurface=diffuseColor.rgb*(.70+.62*smoothstep(.035,.46,dot(pigment,vec3(.2126,.7152,.0722))));
        litSurface*=mix(.78,1.,relief.r);
        diffuseColor.rgb=mix(diffuseColor.rgb,litSurface,finishReady*.81);
      `)
      .replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,max(.48,relief.g),finishReady*.91);
      `)
      .replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
        vec2 sx=texture2D(finishNormal,finishUV.zy).xy*2.-1.;
        vec2 sy=texture2D(finishNormal,finishUV.xz).xy*2.-1.;
        vec2 sz=texture2D(finishNormal,finishUV.xy).xy*2.-1.;
        vec3 reliefVector=vec3(0.,sx.y,sx.x)*(finishWeight.x*.73)
          +vec3(sy.x,0.,sy.y)*(finishWeight.y*.64)
          +vec3(sz.x,sz.y,0.)*(finishWeight.z*.73);
        normal=normalize(normal+mat3(viewMatrix)*reliefVector*finishReady);
      `);
    };
    return material;
  };
  return surface;
}

const faceAxes = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]];

export function detailedBox(w, h, d, material, radius = .013, phase = 0) {
  const size = [w, h, d];
  const bevel = Math.min(radius, Math.min(...size) * .26);
  const geometry = new THREE.BoxGeometry(1, 1, 1, 4, 4, 4);
  const positions = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const uv = geometry.attributes.uv;
  const half = size.map(v => v / 2);
  const inner = half.map(v => v - bevel);
  const point = new THREE.Vector3();
  const core = new THREE.Vector3();
  const faceOffset = 25;
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i);
    for (let axis = 0; axis < 3; axis++) {
      const unit = point.getComponent(axis);
      const amplitude = Math.abs(unit) > .49 ? half[axis] : inner[axis] * 4 * Math.abs(unit);
      point.setComponent(axis, Math.sign(unit) * amplitude);
      core.setComponent(axis, THREE.MathUtils.clamp(point.getComponent(axis), -inner[axis], inner[axis]));
    }
    point.sub(core).normalize();
    normals.setXYZ(i, point.x, point.y, point.z);
    point.multiplyScalar(bevel).add(core);
    positions.setXYZ(i, point.x, point.y, point.z);

    const metres = material.userData.tileMetres;
    if (metres) {
      const face = Math.floor(i / faceOffset);
      const [a, b] = faceAxes[face];
      const baseU = half[a] + Math.sign(uv.getX(i) - .5) * Math.abs(point.getComponent(a));
      const baseV = half[b] + Math.sign(uv.getY(i) - .5) * Math.abs(point.getComponent(b));
      const turn = material.userData.grain && size[b] > size[a] * 1.18;
      // Rotations preserve the handedness of each face's UV axes.
      uv.setXY(i, (turn ? baseV : baseU) / metres + phase,
               (turn ? -baseU : baseV) / metres + phase * .37);
    }
  }
  geometry.computeBoundingSphere();
  return geometry;
}

// Cross-sections in metres (across the bridge, vertical). The rounded top of the
// handrail catches the light at hand height. The lower rail has planed corners.
const handrailSection=[
  [-.047,-.065],[.047,-.065],[.060,-.053],[.060,.034],[.056,.051],[.045,.061],
  [.028,.065],[-.028,.065],[-.045,.061],[-.056,.051],[-.060,.034],[-.060,-.053],
];
const midrailSection=[
  [-.049,-.0525],[.049,-.0525],[.060,-.042],[.060,.042],[.049,.0525],
  [-.049,.0525],[-.060,.042],[-.060,-.042],
];

function joinedRail(section,length,metres,phase,handrail) {
  const positions=[],uv=[],colours=[],indices=[];
  const stations=[0,.10,.54,.91,1];
  let perimeter=0;
  for(let i=0;i<section.length;i++) {
    const a=section[i], b=section[(i+1)%section.length];
    const arc=Math.hypot(b[0]-a[0],b[1]-a[1]);
    const start=positions.length/3;
    for(const t of stations) {
      const x=length*(t-.5);
      for(const [edge,offset] of [[a,0],[b,arc]]) {
        const [across,y]=edge;
        positions.push(x,y,across);
        uv.push(phase+x/metres,(perimeter+offset)/metres+phase*.37);
        // Rubbed upper arrises stay lighter than the end seated in the post.
        const shoulder=THREE.MathUtils.smoothstep(y,.025,.060);
        const exposed=Math.sin(Math.PI*t);
        const wear=handrail ? shoulder*(.075+.105*exposed) : .025*exposed;
        const tone=.82+.042*Math.sin(phase*19)+.028*exposed;
        colours.push(tone+wear*.87,tone+wear,tone+wear*1.06);
      }
    }
    for(let j=0;j<stations.length-1;j++) {
      const n=start+j*2;
      indices.push(n,n+2,n+3,n,n+3,n+1);
    }
    perimeter+=arc;
  }
  // Both end faces are buried in the posts.
  const geometry=new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute("color",new THREE.Float32BufferAttribute(colours,3));
  geometry.computeVertexNormals();
  return geometry;
}

// Shed rain from the cap in four planes. Each cap sits directly on its post,
// with one narrow, sheltered undercut below the lip.
function postCap(x,y,z,phase,metres) {
  const rim=[
    [.079,.076,1.035], [postCapHalfX,.092,1.049],
    [postCapHalfX,.092,1.125-postCapDrop], [postCrownHalfX,.060,1.125],
  ];
  const positions=[],uv=[],indices=[],colour=[];
  const corners=[[-1,-1],[-1,1],[1,1],[1,-1]];
  function vertex(ring,corner) {
    const [a,b,h]=rim[ring], [sx,sz]=corners[corner];
    positions.push(x+sx*a,y+h,z+sz*b);
    uv.push(phase+sx*a/metres,phase*.37+sz*b/metres+(h-1.125)/metres);
    const shade=[.78,.88,.95,1.03][ring];
    colour.push(shade,shade,shade*.98);
  }
  for(let k=0;k<3;k++) for(let face=0;face<4;face++) {
    const i=positions.length/3,next=(face+1)%4;
    vertex(k,face);vertex(k,next);vertex(k+1,next);vertex(k+1,face);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  for(const [ring,order] of [[0,[3,2,1,0]],[3,[0,1,2,3]]]) {
    const i=positions.length/3;
    for(const corner of order) vertex(ring,corner);
    indices.push(i,i+1,i+2,i,i+2,i+3);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute("color",new THREE.Float32BufferAttribute(colour,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// A flush hardwood pin locks the tenons through each post. Its outer face
// stays inside the existing bridge-rail collision band.
function railPin(x,y,z,side,phase) {
  const positions=[x,y,z+side*.0004],uv=[phase,.5],indices=[];
  const colours=[.65,.64,.60],radius=.014;
  for(let i=0;i<10;i++) {
    const angle=i*Math.PI/5,dx=radius*Math.cos(angle),dy=radius*Math.sin(angle);
    positions.push(x+dx,y+dy,z);
    uv.push(phase+dx*.9,.5+dy*.9);
    colours.push(.75,.72,.66);
  }
  for(let i=0;i<10;i++) {
    const a=i+1,b=1+(i+1)%10;
    indices.push(0,side>0 ? a : b,side>0 ? b : a);
  }
  const g=new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute("color",new THREE.Float32BufferAttribute(colours,3));
  g.computeVertexNormals();
  return g;
}

export function buildWoodenBridge(group,center,surface) {
  const timber=surface("rail-wood",0xf7e7cf,.91);
  const fascia=surface("rail-wood",0xe4ceb1,.76);
  const boards = [], trim = [], piers = [];
  const q = local => bridgeDeckHeight(center,center.x+local);
  const add = (list, mat, widths, x, y, z, angle, shade) => {
    const part = detailedBox(...widths, mat, .014, Math.sin(x * 1.73 + z * .91) * 5);
    part.rotateZ(angle);
    part.translate(x + center.x, y, z + center.z);
    const color = new Float32Array(part.attributes.position.count * 3);
    color.fill(shade);
    part.setAttribute("color", new THREE.BufferAttribute(color, 3));
    list.push(part);
  };
  const sections = bridgeSections;
  const intervals = [29, 23, 26];
  for (let k = 0; k < intervals.length; k++) {
    const a = sections[k], b = sections[k + 1];
    const gap = (b - a) / intervals[k];
    const angle = Math.atan2(q(b) - q(a), b - a);
    for (let i = 0; i < intervals[k]; i++) {
      const x = a + (i + .5) * gap;
      add(boards, timber, [gap / Math.cos(angle) - .009, .123, bridgeRailOffset*2-.02], x, q(x) - .06, 0,
          angle, .70 + .25 * (.5 + .5 * Math.sin((i + k * 29) * 26.57)));
    }
    for (const side of [-1, 1]) {
      add(trim,fascia,[Math.hypot(b-a,q(b)-q(a)),.19,.12],(a+b)/2,
        (q(a)+q(b))/2-.09,side*bridgeRailOffset,angle,.86);
    }
  }
  const postXs = bridgePosts;
  // Seat one beam per bay. Keep the original center lines for grasping and collision.
  for(let i=1;i<postXs.length;i++) {
    const left=postXs[i-1]+.048,right=postXs[i]-.048;
    const span=right-left,rise=q(right)-q(left),angle=Math.atan2(rise,span);
    for(const side of [-1,1]) for(const handrail of [false,true]) {
      const height=handrail ? 1 : .49;
      const phase=i*.537+side*.891+height;
      const rail=joinedRail(handrail ? handrailSection : midrailSection,Math.hypot(span,rise),
        fascia.userData.tileMetres,phase,handrail);
      rail.rotateZ(angle).translate(center.x+(left+right)*.5,(q(left)+q(right))*.5+height,
        center.z+side*bridgeRailOffset);
      trim.push(rail);
    }
  }
  for (const x of postXs) {
    const y = q(x);
    for (const z of [-bridgeRailOffset,bridgeRailOffset]) {
      add(trim, fascia, [.143, 1.15, .145], x, y + .51, z, 0, .86 + .09 * Math.sin(x * 4.6));
      trim.push(postCap(center.x+x,y,center.z+z,x*.413+z,fascia.userData.tileMetres));
      for(const height of [.49,1]) for(const face of [-1,1]) {
        trim.push(railPin(center.x+x,y+height,center.z+z+face*.0726,face,x*.38+height));
      }
      if (y > .6 && Math.abs(x) > 3) {
        const footZ = z - Math.sign(z) * .17;
        add(trim, fascia, [.20, y, .215], x, y / 2 - .12, footZ, 0, .75);
        piers.push(new THREE.Vector2(center.x + x, center.z + footZ));
      }
    }
  }
  for (const [parts, material] of [[boards, timber], [trim, fascia]]) {
    material.vertexColors = true;
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    const model = new THREE.Mesh(geometry, material);
    model.name=parts===boards ? "Wooden bridge deck" : "Wooden bridge rails and supports";
    model.castShadow = model.receiveShadow = true;
    model.layers.enable(1);
    group.add(model);
  }
  return piers;
}

export function buildBridgeLook(parent, center, surface, ground, apron, oarContact) {
  const model = new THREE.Group();
  model.name = "Close-range bridge and canal";
  parent.add(model);
  const piers = buildWoodenBridge(model,center,surface);
  const skiffBoards = surface("tea-wood",0xbfb29a,.87,.75);
  const skiffRail = surface("rail-wood",0xe6cfab,.70,.82);
  const skiff = mooredSkiff(model, center, skiffBoards, skiffRail, detailedBox);
  const origin = canalOrigin(center);
  const bed = buildCanalBed(model,origin,ground,apron);
  const canal = buildCanal(model,origin,piers,skiff.wake,skiff.motion);
  const oarHit=(x,z,time,strength,kind,vx,vz)=>{
    canal.hit(x,z,time,strength,kind,vx,vz);
    oarContact?.(x,z,strength);
  };
  return {
    setVisible(visible,showFerry=false) {
      model.visible=visible;
      bed.setVisible(visible);
      skiff.placeHull(showFerry ? parent : model);
    },
    frame(time,dt) {
      skiff.update(time,dt,canal.field);
      skiff.ferry.splash(canal.field,time,oarHit);
      bed.frame(time);
      canal.frame(time,dt);
    },
    field:canal.field,
    probe:canal.probe,
    mooring:skiff.anchor,
    hull:skiff.wake,
    tug:skiff.tug,
    ferry:skiff.ferry,
    hit: canal.hit,
    leafSource:canal.leafSource,
    prepare: canal.prepare,
    inspect(time) { return { ...canal.inspect(), skiff:skiff.inspect(time) }; },
  };
}

export function createPlayLighting(scene, renderer, center, ambient, sun) {
  const sky = new THREE.HemisphereLight(0xf2f1d9, 0x838068, 1.15);
  const key = new THREE.DirectionalLight(0xffedd2, 2.15);
  scene.add(sky, key, key.target);
  sky.layers.enable(1);
  key.layers.enable(1);
  key.position.set(center.x - 9, 17, center.z - 7);
  key.target.position.set(center.x + .7, 0, center.z);
  key.castShadow = true;
  key.shadow.camera.left = -26;
  key.shadow.camera.right = 26;
  key.shadow.camera.top = 13;
  key.shadow.camera.bottom = -13;
  key.shadow.camera.near = .5;
  key.shadow.camera.far = 52;
  key.shadow.mapSize.set(1536, 1536);
  key.shadow.normalBias = .047;
  key.shadow.bias = -.0003;
  key.shadow.radius = 2;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  function activate(active) {
    renderer.shadowMap.enabled = active;
    sky.visible = key.visible = active;
    ambient.visible = sun.visible = !active;
  }
  activate.follow=(x,z)=>{
    const weight=THREE.MathUtils.smoothstep(-x,82.6,89.9);
    const aimX=weight ? Math.round((center.x+.7+(x-center.x-.7)*weight)*32)/32 : center.x+.7;
    const aimZ=weight ? Math.round((center.z+(z-center.z)*weight)*32)/32 : center.z;
    key.target.position.set(aimX,0,aimZ);
    key.position.set(aimX-9.7,17,aimZ-7);
  };
  const dryBackground=scene.background.clone(),rainBackground=new THREE.Color(0xb4c0b8);
  const drySky=sky.color.clone(),rainSky=new THREE.Color(0xd1e0df);
  const dryKey=key.color.clone(),rainKey=new THREE.Color(0xe5eeeb);
  const fogSettings=new WeakMap();
  let lastAmount,lastFog;
  activate.storm=amount=>{
    if(lastAmount===amount && lastFog===scene.fog) return;
    lastAmount=amount;
    lastFog=scene.fog;
    sky.color.copy(drySky).lerp(rainSky,amount);
    key.color.copy(dryKey).lerp(rainKey,amount);
    sky.intensity=1.15+amount*.16;
    key.intensity=2.15-amount*1.47;
    scene.background.copy(dryBackground).lerp(rainBackground,amount);
    if(!scene.fog?.isFog) return;
    const fog=scene.fog;
    if(!fogSettings.has(fog)) fogSettings.set(fog,{near:fog.near,far:fog.far,color:fog.color.clone()});
    const baseline=fogSettings.get(fog);
    fog.color.copy(baseline.color).lerp(rainBackground,amount);
    fog.near=THREE.MathUtils.lerp(baseline.near,9,amount);
    fog.far=THREE.MathUtils.lerp(baseline.far,86,amount);
  };
  return activate;
}
