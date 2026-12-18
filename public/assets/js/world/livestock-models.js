import * as THREE from 'three';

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

function createSheep() {
  const root = new THREE.Group();
  const legs = [];

  // The supplied reference is a tall, angular sheep: one clean white body,
  // a sharply contrasting black head and long dark legs. Avoid the layered
  // round "cotton ball" silhouette from the previous pass.
  const body = addFaceted(root, materials.wool, [-.08, 1.02, 0], [.79, .62, .48]);
  // Broad, slightly irregular planes break up the fleece without making
  // separate bead-like tufts.
  addFaceted(root, materials.woolLight, [-.18, 1.35, .02], [.48, .25, .43]);
  addFaceted(root, materials.wool, [-.48, 1.12, .015], [.30, .48, .46]);
  addFaceted(root, materials.woolLight, [.28, 1.13, 0], [.43, .47, .46]);

  const head = new THREE.Group();
  head.position.set(.52, 1.28, 0);
  root.add(head);
  addFaceted(head, materials.sheepFace, [.18, -.02, 0], [.32, .34, .27]);
  addFaceted(head, materials.sheepFace, [.40, -.19, 0], [.25, .16, .20]);
  for (const side of [-1, 1]) {
    // Small ears project sideways from the dark head.
    addFaceted(head, materials.sheepEar, [.03, .04, side * .29], [.20, .075, .13]);
    addFaceted(head, materials.eye, [.29, .08, side * .235], [.035, .045, .025], eyeGeo);
  }

  // Four long, narrow charcoal legs, visible below the rectangular fleece.
  for (const x of [-.48, .42]) {
    for (const z of [-.29, .29]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, .78, z);
      root.add(pivot);
      addSegment(pivot, materials.sheepFace, [0, 0, 0], [.015, -.67, 0], .075, .052, 5);
      addFaceted(pivot, materials.hoof, [.02, -.68, 0], [.09, .055, .085], eyeGeo);
      legs.push(pivot);
    }
  }
  return { root, legPivots: legs, wingPivots: [], animatedBody: body, headPivot: head };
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

function createChicken() {
  const root = new THREE.Group();
  const legs = [];
  const wings = [];

  // Keep the bird as one compact silhouette. The previous layered wing
  // feathers projected beyond the body on both sides and read as a second,
  // synchronized chicken at normal gameplay camera distances.
  const body = addFaceted(root, materials.chicken, [-.06,.59,0], [.48,.36,.34]);
  addFaceted(root, materials.chicken, [.25,.78,0], [.16,.27,.16]);

  const head = new THREE.Group();
  head.position.set(.39,.98,0);
  root.add(head);
  addFaceted(head, materials.chicken, [.04,.02,0], [.22,.22,.20]);
  addFaceted(head, materials.beak, [.25,-.02,0], [.13,.075,.10]);
  addFaceted(head, materials.comb, [.00,.24,0], [.09,.14,.11]);
  addFaceted(head, materials.comb, [.10,.22,0], [.075,.11,.09]);
  for (const side of [-1,1]) {
    addFaceted(head, materials.eye, [.10,.08,side*.17], [.025,.035,.022], eyeGeo);
  }

  // One shallow wing per flank, seated against the body rather than layered
  // into multiple offset ellipsoids. The far wing stays mostly occluded.
  for (const side of [-1,1]) {
    const wing = new THREE.Group();
    wing.position.set(-.08,.65,side*.255);
    root.add(wing);
    addFaceted(wing, materials.chickenWing, [-.015,0,0], [.255,.135,.052]);
    wings.push({pivot:wing,side});
  }

  // A tight tail fan: distinct feather tips, but no broad second-body shape.
  for (let i=0;i<3;i++) {
    const feather = addFaceted(
      root,
      materials.chickenWing,
      [-.455,.72,(i-1)*.055],
      [.135,.055,.038]
    );
    feather.rotation.z=.30;
  }

  addLegs(root,'chicken',[-.13,.16],[-.13,.13],materials.chickenLeg,materials.chickenLeg,legs);
  return { root, legPivots: legs, wingPivots: wings, animatedBody: body, headPivot: head };
}
export function createLivestockModel(kind) {
  if (kind === 'cow') return createCow();
  if (kind === 'chicken') return createChicken();
  return createSheep();
}
