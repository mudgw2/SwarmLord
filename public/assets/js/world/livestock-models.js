import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Shared, deliberately faceted geometry keeps the livestock in the same
// stylized low-poly family as the procedural minions.
const unitGeo = new THREE.IcosahedronGeometry(1, 1);
const eyeGeo = new THREE.IcosahedronGeometry(1, 0);
const materials = {
  wool: new THREE.MeshStandardMaterial({ color: 0xe6e0d2, roughness: 1, flatShading: true }),
  woolLight: new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 1, flatShading: true }),
  sheepFace: new THREE.MeshStandardMaterial({ color: 0x56545a, roughness: 1, flatShading: true }),
  sheepEar: new THREE.MeshStandardMaterial({ color: 0x82777a, roughness: 1, flatShading: true }),
  cowWhite: new THREE.MeshStandardMaterial({ color: 0xe8e7df, roughness: 1, flatShading: true }),
  cowBlack: new THREE.MeshStandardMaterial({ color: 0x24272a, roughness: 1, flatShading: true }),
  cowMuzzle: new THREE.MeshStandardMaterial({ color: 0xc98f8b, roughness: 1, flatShading: true }),
  horn: new THREE.MeshStandardMaterial({ color: 0xd7c9a5, roughness: 1, flatShading: true }),
  hoof: new THREE.MeshStandardMaterial({ color: 0x393a3a, roughness: 1, flatShading: true }),
  chicken: new THREE.MeshStandardMaterial({ color: 0xe8e4d8, roughness: 1, flatShading: true }),
  chickenWing: new THREE.MeshStandardMaterial({ color: 0xd4d0c5, roughness: 1, flatShading: true }),
  comb: new THREE.MeshStandardMaterial({ color: 0x9e3030, roughness: 1, flatShading: true }),
  beak: new THREE.MeshStandardMaterial({ color: 0xd89a32, roughness: 1, flatShading: true }),
  chickenLeg: new THREE.MeshStandardMaterial({ color: 0xb8792e, roughness: 1, flatShading: true }),
  eye: new THREE.MeshStandardMaterial({ color: 0x171719, roughness: 0.7 }),
};

function addFaceted(parent, material, position, scale, geometry = unitGeo) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addSegment(parent, material, start, end, radiusA, radiusB, sides = 5) {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const direction = new THREE.Vector3().subVectors(b, a);
  const length = direction.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusB, radiusA, length, sides, 1), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addLegs(root, kind, xPositions, zPositions, legMaterial, hoofMaterial, legPivots) {
  for (const x of xPositions) for (const z of zPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(x, kind === 'chicken' ? 0.39 : 0.58, z);
    root.add(pivot);
    const length = kind === 'chicken' ? 0.34 : kind === 'cow' ? 0.57 : 0.48;
    const radius = kind === 'chicken' ? 0.027 : kind === 'cow' ? 0.075 : 0.06;
    addSegment(pivot, legMaterial, [0, 0, 0], [0, -length * 0.82, 0], radius, radius * 0.78, 5);
    if (kind === 'chicken') {
      addSegment(pivot, legMaterial, [0, -length * 0.82, 0], [0.13, -length, 0], radius * .75, .018, 4);
      addSegment(pivot, legMaterial, [0.13, -length, 0], [0.21, -length, .045], .018, .006, 4);
      addSegment(pivot, legMaterial, [0.13, -length, 0], [0.21, -length, -.045], .018, .006, 4);
    } else {
      addFaceted(pivot, hoofMaterial, [0, -length * .84, 0], [radius * 1.55, .09, radius * 1.5], eyeGeo);
    }
    legPivots.push(pivot);
  }
}

let sheepSourcePromise;
function loadSheepSource() {
  if (!sheepSourcePromise) {
    sheepSourcePromise = new GLTFLoader()
      .loadAsync(new URL('../../models/livestock/sheep.glb', import.meta.url).href)
      .then(gltf => {
        let mesh = null;
        gltf.scene.traverse(node => { if (!mesh && node.isMesh) mesh = node; });
        if (!mesh) throw new Error('sheep.glb contains no mesh');
        return mesh;
      })
      .catch(error => { sheepSourcePromise = null; throw error; });
  }
  return sheepSourcePromise;
}

function rigSheepMesh(source) {
  const geometry = source.geometry.clone();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const pos = geometry.getAttribute('position');
  const height = Math.max(0.001, max.y - min.y);
  const depth = Math.max(0.001, max.z - min.z);
  const rootBone = new THREE.Bone(); rootBone.name = 'SheepRoot';
  const body = new THREE.Bone(); body.name = 'Body';
  const head = new THREE.Bone(); head.name = 'Head';
  head.position.set(0, min.y + height * 0.69, min.z + depth * 0.39);
  // Place exactly four leg joints at the four lower body corners. The old
  // fixed offsets and broad lower-body weighting could pull unrelated mesh
  // sections toward multiple joints, creating the appearance of extra legs.
  const legPositions = [
    [min.x + (max.x - min.x) * 0.23, min.y + height * 0.43, min.z + depth * 0.25],
    [max.x - (max.x - min.x) * 0.23, min.y + height * 0.43, min.z + depth * 0.25],
    [min.x + (max.x - min.x) * 0.23, min.y + height * 0.43, min.z + depth * 0.75],
    [max.x - (max.x - min.x) * 0.23, min.y + height * 0.43, min.z + depth * 0.75],
  ];
  const legs = legPositions.map((position, i) => {
    const bone = new THREE.Bone();
    bone.name = ['Leg.FL', 'Leg.FR', 'Leg.BL', 'Leg.BR'][i];
    bone.position.set(...position);
    return bone;
  });
  rootBone.add(body); body.add(head, ...legs); rootBone.updateMatrixWorld(true);
  const bones = [rootBone, body, head, ...legs];
  const skinIndex = new Uint16Array(pos.count * 4);
  const skinWeight = new Float32Array(pos.count * 4);
  const bodyWidth = Math.max(0.001, max.x - min.x);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const lowerLegRegion = smooth01((min.y + height * 0.58 - y) / (height * 0.20));
    const headW = smooth01((z - (min.z + depth * 0.66)) / (depth * 0.20))
      * smooth01((y - (min.y + height * 0.48)) / (height * 0.22));
    const weights = [0, 1, headW * 0.92, 0, 0, 0, 0];
    let nearestLeg = -1;
    let nearestDistance = Infinity;
    for (let leg = 0; leg < 4; leg++) {
      const [lx, , lz] = legPositions[leg];
      const dx = (x - lx) / (bodyWidth * 0.19);
      const dz = (z - lz) / (depth * 0.16);
      const distance = Math.sqrt(dx * dx + dz * dz);
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestLeg = leg;
      }
    }
    // Each vertex can belong to only one of the four leg joints. Keep the
    // influence tightly confined to the corresponding underside corner.
    const legW = lowerLegRegion * smooth01(1 - nearestDistance);
    if (nearestLeg >= 0) weights[3 + nearestLeg] = legW * 0.88;
    weights[1] = Math.max(0.04, 1 - Math.max(legW, headW));
    const total = weights.reduce((sum, value) => sum + value, 0) || 1;
    const selected = weights.map((weight, index) => ({ weight: weight / total, index }))
      .filter(value => value.weight > 0.001).sort((a, b) => b.weight - a.weight).slice(0, 4);
    const selectedTotal = selected.reduce((sum, value) => sum + value.weight, 0) || 1;
    selected.forEach((value, slot) => {
      skinIndex[i * 4 + slot] = value.index;
      skinWeight[i * 4 + slot] = value.weight / selectedTotal;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  const skinned = new THREE.SkinnedMesh(geometry, source.material);
  skinned.name = 'SheepSkinnedMesh'; skinned.castShadow = true; skinned.receiveShadow = true;
  skinned.frustumCulled = false; skinned.add(rootBone);
  skinned.bind(new THREE.Skeleton(bones));
  return { skinned, head, legs, groundOffset: -min.y };
}

function createSheep() {
  const root = new THREE.Group();
  const visual = new THREE.Group();
  visual.rotation.y = Math.PI / 2;
  root.add(visual);
  const model = {
    root, legPivots: [], wingPivots: [], animatedBody: null, headPivot: null, ready: false,
    updateAnimation(phase, moving) {
      if (!model.ready) return;
      const stride = moving ? 0.34 : 0.035;
      for (let i = 0; i < rig.legs.length; i++) {
        const pair = (i === 0 || i === 3) ? 0 : Math.PI;
        rig.legs[i].rotation.x = Math.sin(phase + pair) * stride;
      }
      rig.head.rotation.x = Math.sin(phase * (moving ? 1.7 : 0.65)) * (moving ? 0.10 : 0.035);
      rig.head.rotation.y = Math.sin(phase * 0.55) * 0.045;
    }
  };
  let rig = null;
  model.readyPromise = loadSheepSource().then(source => {
    if (!root.parent) return model;
    rig = rigSheepMesh(source);
    visual.position.y = rig.groundOffset + 0.025;
    visual.add(rig.skinned);
    model.headPivot = rig.head;
    model.ready = true;
    return model;
  }).catch(error => {
    console.error('[SwarmLord] Unable to load sheep.glb', error);
    return model;
  });
  return model;
}

function createCow() {
  const root = new THREE.Group();
  const legs = [];
  const body = addFaceted(root, materials.cowWhite, [-.05,1.03,0], [.91,.61,.49]);
  // Large asymmetrical flank patches echo the supplied black-and-white cow.
  addFaceted(root, materials.cowBlack, [-.37,1.27,.32], [.34,.30,.075]);
  addFaceted(root, materials.cowBlack, [.12,1.18,.43], [.40,.35,.065]);
  addFaceted(root, materials.cowBlack, [-.35,1.20,-.34], [.30,.27,.075]);
  addFaceted(root, materials.cowBlack, [.25,1.26,-.40], [.29,.29,.07]);
  const head = new THREE.Group();
  head.position.set(.58,1.26,0);
  root.add(head);
  addFaceted(head, materials.cowWhite, [.10,0,0], [.32,.34,.27]);
  addFaceted(head, materials.cowWhite, [.34,-.14,0], [.28,.19,.23]);
  addFaceted(head, materials.cowMuzzle, [.52,-.16,0], [.16,.12,.19]);
  for (const side of [-1,1]) {
    addFaceted(head, materials.cowBlack, [.20,.08,side*.245], [.045,.055,.025],eyeGeo);
    addFaceted(head, materials.cowWhite, [.00,.10,side*.29], [.19,.10,.14]);
    const horn = new THREE.Mesh(new THREE.ConeGeometry(.065,.28,5),materials.horn);
    horn.position.set(-.015,.34,side*.15);
    horn.rotation.z=-.24;
    horn.rotation.x=side*.20;
    horn.castShadow=true;
    head.add(horn);
  }
  // A small udder and tapered tail give the silhouette recognizable livestock detail.
  addFaceted(root, materials.cowMuzzle, [-.10,.56,0], [.20,.13,.20]);
  addSegment(root, materials.cowWhite, [-.91,1.17,0], [-1.12,.88,.015], .065,.035,5);
  addFaceted(root, materials.cowBlack, [-1.15,.83,.015], [.10,.13,.08]);
  addLegs(root,'cow',[-.57,.50],[-.32,.32],materials.cowWhite,materials.hoof,legs);
  return { root, legPivots: legs, wingPivots: [], animatedBody: body, headPivot: head };
}

let chickenSourcePromise;
function loadChickenSource() {
  if (!chickenSourcePromise) {
    chickenSourcePromise = new GLTFLoader()
      .loadAsync(new URL('../../models/livestock/chicken.glb', import.meta.url).href)
      .then(gltf => {
        let mesh = null;
        gltf.scene.traverse(node => { if (!mesh && node.isMesh) mesh = node; });
        if (!mesh) throw new Error('chicken.glb contains no mesh');
        return mesh;
      })
      .catch(error => { chickenSourcePromise = null; throw error; });
  }
  return chickenSourcePromise;
}

const clamp01 = value => Math.max(0, Math.min(1, value));
const smooth01 = value => { const t = clamp01(value); return t*t*(3-2*t); };

function rigChickenMesh(source) {
  const geometry = source.geometry.clone();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const pos = geometry.getAttribute('position');
  const skinIndex = new Uint16Array(pos.count * 4);
  const skinWeight = new Float32Array(pos.count * 4);
  const rootBone = new THREE.Bone(); rootBone.name = 'ChickenRoot';
  const body = new THREE.Bone(); body.name = 'Body';
  const head = new THREE.Bone(); head.name = 'Head'; head.position.set(0,.28,.40);
  const wingL = new THREE.Bone(); wingL.name = 'Wing.L'; wingL.position.set(.28,.10,.02);
  const wingR = new THREE.Bone(); wingR.name = 'Wing.R'; wingR.position.set(-.28,.10,.02);
  const legL = new THREE.Bone(); legL.name = 'Leg.L'; legL.position.set(.13,-.43,0);
  const legR = new THREE.Bone(); legR.name = 'Leg.R'; legR.position.set(-.13,-.43,0);
  const tail = new THREE.Bone(); tail.name = 'Tail'; tail.position.set(0,.08,-.48);
  rootBone.add(body); body.add(head,wingL,wingR,legL,legR,tail);
  rootBone.updateMatrixWorld(true);
  const bones = [rootBone,body,head,wingL,wingR,legL,legR,tail];
  const height = Math.max(.001,max.y-min.y);
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i), side=x>=0;
    const wing=smooth01((Math.abs(x)-.16)/.30)*smooth01((y-min.y-height*.20)/(height*.38));
    const leg=smooth01((min.y+height*.43-y)/(height*.24))*smooth01((Math.abs(x)-.035)/.12);
    const headW=smooth01((z-.22)/.38)*smooth01((y-min.y-height*.38)/(height*.30));
    const tailW=smooth01((-.28-z)/.40)*smooth01((y-min.y-height*.34)/(height*.32));
    const weights=[0,Math.max(.04,1-Math.max(wing,leg,headW,tailW)),headW*.88,side?wing*.88:0,side?0:wing*.88,side?leg*.92:0,side?0:leg*.92,tailW*.82];
    const sum=weights.reduce((a,b)=>a+b,0);
    const selected=weights.map((weight,index)=>({weight:weight/sum,index})).filter(v=>v.weight>.001).sort((a,b)=>b.weight-a.weight).slice(0,4);
    const selectedSum=selected.reduce((a,v)=>a+v.weight,0);
    selected.forEach((v,k)=>{skinIndex[i*4+k]=v.index;skinWeight[i*4+k]=v.weight/selectedSum;});
  }
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(skinIndex,4));
  geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(skinWeight,4));
  const skinned=new THREE.SkinnedMesh(geometry,source.material);
  skinned.name='ChickenSkinnedMesh'; skinned.castShadow=true; skinned.receiveShadow=true; skinned.frustumCulled=false;
  skinned.add(rootBone);
  skinned.bind(new THREE.Skeleton(bones));
  return {skinned,head,wingL,wingR,legL,legR,tail,groundOffset:-min.y};
}

function createChicken() {
  const root=new THREE.Group();
  const visual=new THREE.Group();
  // The sample mesh is oriented along local +Z; game locomotion faces +X.
  visual.rotation.y=Math.PI/2;
  root.add(visual);
  const model={root,legPivots:[],wingPivots:[],animatedBody:null,headPivot:null,ready:false,
    updateAnimation(phase,moving) {
      if(!model.ready)return;
      const gait=moving?1:.2;
      const flap=Math.sin(phase*(moving?3.2:1.15))*(moving ? 0.10 : 0.025);
      rig.head.rotation.x=Math.sin(phase*1.25)*.07;
      rig.wingL.rotation.z=-flap; rig.wingR.rotation.z=flap;
      rig.legL.rotation.x=Math.sin(phase)*.24*gait;
      rig.legR.rotation.x=Math.sin(phase+Math.PI)*.24*gait;
      rig.tail.rotation.x=Math.sin(phase*.8)*.055;
    }
  };
  let rig=null;
  model.readyPromise=loadChickenSource().then(source=>{
    if(!root.parent)return model;
    rig=rigChickenMesh(source);
    visual.position.y = rig.groundOffset + 0.025;
    visual.add(rig.skinned);
    model.ready=true;
    return model;
  }).catch(error=>{console.error('[SwarmLord] Unable to load chicken.glb',error);return model;});
  return model;
}
export function createLivestockModel(kind) {
  if (kind === 'cow') return createCow();
  if (kind === 'chicken') return createChicken();
  return createSheep();
}
