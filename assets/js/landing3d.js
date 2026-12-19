import * as THREE from 'three';

const canvas = document.getElementById('landing-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d131f);
scene.fog = new THREE.FogExp2(0x0d131f, 0.022);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 160);
camera.position.set(0, 9, 18);

scene.add(new THREE.HemisphereLight(0x8fa8c8, 0x26211b, 1.1));
const dirLight = new THREE.DirectionalLight(0xffd28a, 1.6);
dirLight.position.set(12, 22, 10);
scene.add(dirLight);

// Simple procedural ground for the dynamic opening scenario
const groundGeo = new THREE.PlaneGeometry(90, 90, 48, 48);
groundGeo.rotateX(-Math.PI / 2);
const pos = groundGeo.attributes.position;
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i);
  const z = pos.getZ(i);
  const h = Math.sin(x * 0.12) * Math.cos(z * 0.12) * 1.4 + Math.cos(x * 0.25 + z * 0.18) * 0.45;
  pos.setY(i, h);
}
groundGeo.computeVertexNormals();
const ground = new THREE.Mesh(
  groundGeo,
  new THREE.MeshStandardMaterial({ color: 0x2f4534, flatShading: true, roughness: 0.9 })
);
scene.add(ground);

// Master figure patrolling & rallying
const masterGroup = new THREE.Group();
const robe = new THREE.Mesh(
  new THREE.ConeGeometry(0.65, 2.0, 7),
  new THREE.MeshStandardMaterial({ color: 0x3b6e4c, flatShading: true })
);
robe.position.y = 1.0;
const head = new THREE.Mesh(
  new THREE.DodecahedronGeometry(0.36, 0),
  new THREE.MeshStandardMaterial({ color: 0xe2c7a8, flatShading: true })
);
head.position.y = 2.25;
masterGroup.add(robe, head);
scene.add(masterGroup);

// Vermin swarm circling/rallying around a shifting point
const minionCount = 90;
const minionGeo = new THREE.OctahedronGeometry(0.24, 0);
const minionMat = new THREE.MeshStandardMaterial({ color: 0xd97706, flatShading: true });
const minions = new THREE.InstancedMesh(minionGeo, minionMat, minionCount);
scene.add(minions);

const dummy = new THREE.Object3D();
const clock = new THREE.Clock();

function getHeight(x, z) {
  return Math.sin(x * 0.12) * Math.cos(z * 0.12) * 1.4 + Math.cos(x * 0.25 + z * 0.18) * 0.45;
}

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  const mx = Math.cos(t * 0.35) * 6.5;
  const mz = Math.sin(t * 0.35) * 6.5;
  masterGroup.position.set(mx, getHeight(mx, mz), mz);
  masterGroup.rotation.y = -t * 0.35;

  const rallyX = mx + Math.cos(t * 0.7) * 3.5;
  const rallyZ = mz + Math.sin(t * 0.7) * 3.5;

  for (let i = 0; i < minionCount; i++) {
    const angle = (i / minionCount) * Math.PI * 2 + t * 1.4;
    const radius = 1.2 + (i % 7) * 0.48;
    const x = rallyX + Math.cos(angle) * radius;
    const z = rallyZ + Math.sin(angle) * radius;
    const y = getHeight(x, z) + 0.22;

    dummy.position.set(x, y, z);
    dummy.rotation.set(0, -angle, 0);
    dummy.updateMatrix();
    minions.setMatrixAt(i, dummy.matrix);
  }
  minions.instanceMatrix.needsUpdate = true;

  camera.position.x = Math.sin(t * 0.14) * 18;
  camera.position.z = Math.cos(t * 0.14) * 18;
  camera.lookAt(masterGroup.position.x * 0.5, 1.2, masterGroup.position.z * 0.5);

  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();