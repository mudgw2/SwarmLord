<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/races_classes.php';
require_once __DIR__ . '/../includes/layout.php';
require_login();
$rows = swarmlord_load_definitions('races');
$error = ''; $notice = '';
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    swarmlord_require_csrf();
    $action = (string)($_POST['action'] ?? '');
    $id = trim((string)($_POST['id'] ?? ''));
    if ($action === 'delete' && $id !== '') {
        $rows = array_values(array_filter($rows, static fn($r)=>(string)($r['id']??'') !== $id));
        $notice = swarmlord_save_definitions('races',$rows) ? 'Race removed.' : '';
    } elseif ($action === 'save') {
        try {
            $existing = null;
            foreach ($rows as $r) if ((string)($r['id']??'') === $id) $existing = $r;
            $entry = swarmlord_normalize_definition('races',[
                'id'=>$id,'name'=>$_POST['name']??'','description'=>$_POST['description']??'',
                'enabled'=>$_POST['enabled']??'0','models'=>[
                    'default'=>$_POST['model_default']??'','male'=>$_POST['model_male']??'','female'=>$_POST['model_female']??''],
                'modifiers'=>array_map(static fn($v)=>is_numeric($v)?(float)$v:0,[
                    'hp'=>$_POST['mod_hp']??0,'attack'=>$_POST['mod_attack']??0,'defense'=>$_POST['mod_defense']??0,
                    'movement'=>$_POST['mod_movement']??0,'stamina'=>$_POST['mod_stamina']??0])],$existing);
            $found=false; foreach($rows as $i=>$r) if((string)($r['id']??'')===$id && $id!==''){ $rows[$i]=$entry; $found=true; break; }
            if(!$found) $rows[]=$entry;
            if(!swarmlord_save_definitions('races',$rows)) throw new RuntimeException('Could not save data/races.json.');
            $notice = $found ? 'Race updated.' : 'Race created.';
        } catch(Throwable $e) { $error=$e->getMessage(); }
    }
}
$editId=(string)($_GET['edit']??''); $edit=null;
foreach($rows as $r) if((string)($r['id']??'')===$editId) $edit=$r;
$f=$edit??['id'=>'','name'=>'','description'=>'','enabled'=>true,'models'=>['default'=>'','male'=>'','female'=>''],'modifiers'=>[]];
render_header('Race Management','admin','../public/');
?>
<div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4"><div><h1 class="h3 text-info mb-1">Race Management</h1><p class="text-secondary mb-0">Manage playable lineages, GLB model variants and racial stat modifiers.</p></div><a class="btn btn-outline-light btn-sm" href="index.php">Admin Home</a></div>
<?php if($notice):?><div class="alert alert-success"><?=h($notice)?></div><?php endif;?><?php if($error):?><div class="alert alert-danger"><?=h($error)?></div><?php endif;?>
<div class="row g-4"><section class="col-xl-5"><div class="card bg-dark border-0"><div class="card-body">
<h2 class="h5 mb-3"><?=$edit?'Edit Race':'Create Race'?></h2>
<ul class="nav nav-tabs mb-3" id="raceEditorTabs" role="tablist">
<li class="nav-item" role="presentation"><button class="nav-link active" id="race-details-tab" data-bs-toggle="tab" data-bs-target="#race-details-pane" type="button" role="tab" aria-controls="race-details-pane" aria-selected="true">Details</button></li>
<li class="nav-item" role="presentation"><button class="nav-link" id="race-preview-tab" data-bs-toggle="tab" data-bs-target="#race-preview-pane" type="button" role="tab" aria-controls="race-preview-pane" aria-selected="false">Preview</button></li>
</ul>
<form method="post" id="race-editor-form"><?=swarmlord_csrf_field()?><input type="hidden" name="action" value="save"><input type="hidden" name="id" value="<?=h((string)$f['id'])?>">
<div class="tab-content">
<div class="tab-pane fade show active" id="race-details-pane" role="tabpanel" aria-labelledby="race-details-tab">
<label class="form-label">Race name</label><input class="form-control mb-3" name="name" required maxlength="48" value="<?=h((string)$f['name'])?>">
<label class="form-label">Description</label><textarea class="form-control mb-3" name="description" rows="2"><?=h((string)$f['description'])?></textarea>
<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" name="enabled" value="1" id="race_enabled" <?=!empty($f['enabled'])?'checked':''?>><label class="form-check-label" for="race_enabled">Enabled for character creation</label></div>
<h3 class="h6 text-info">GLB model assignments</h3><p class="small text-secondary">Usable GLBs must be stored in public/assets/models/. Enter the path relative to that directory; blank variants use the default model.</p>
<?php foreach(['default'=>'Default model','male'=>'Male model','female'=>'Female model'] as $k=>$label):?><label class="form-label small"><?=$label?></label><input class="form-control form-control-sm mb-2 race-model-path" data-model-variant="<?=$k?>" name="model_<?=$k?>" value="<?=h((string)($f['models'][$k]??''))?>" placeholder="./assets/models/Elf_Male.glb"><?php endforeach;?>
<h3 class="h6 text-info mt-3">Stat modifiers</h3><div class="row g-2">
<?php foreach(['hp'=>'Health','attack'=>'Attack','defense'=>'Defense','movement'=>'Movement','stamina'=>'Stamina'] as $k=>$label):?><div class="col-6"><label class="form-label small"><?=$label?></label><input class="form-control form-control-sm" type="number" step="0.1" name="mod_<?=$k?>" value="<?=h((string)($f['modifiers'][$k]??0))?>"></div><?php endforeach;?>
</div><button class="btn btn-info text-dark mt-3 w-100">Save Race</button>
</div>
<div class="tab-pane fade" id="race-preview-pane" role="tabpanel" aria-labelledby="race-preview-tab">
<div class="d-flex justify-content-between align-items-center mb-2"><span class="small text-secondary" id="race-preview-status">Assign a model path to preview this race.</span><span class="badge bg-secondary">3D Preview</span></div>
<div class="race-preview-stage"><canvas id="race-model-preview"></canvas></div>
<div class="small text-secondary mt-2" id="race-preview-path">No model assigned.</div>
</div>
</div>
</form></div></div></section>
<section class="col-xl-7"><div class="card bg-dark border-0"><div class="card-body"><h2 class="h5">Race Catalog <span class="badge bg-secondary"><?=count($rows)?></span></h2><div class="table-responsive"><table class="table table-dark table-hover align-middle"><thead><tr><th>Race</th><th>Model</th><th>Status</th><th class="text-end">Actions</th></tr></thead><tbody>
<?php foreach($rows as $r):?><tr><td><strong><?=h((string)$r['name'])?></strong><div class="small text-secondary"><?=h((string)$r['id'])?></div></td><td class="small text-secondary"><?=h((string)($r['models']['default']??$r['models']['male']??''))?></td><td><span class="badge <?=$r['enabled']?'bg-success':'bg-secondary'?>"><?=$r['enabled']?'Enabled':'Disabled'?></span></td><td class="text-end"><a class="btn btn-sm btn-outline-info" href="?edit=<?=urlencode((string)$r['id'])?>">Edit</a><form method="post" class="d-inline"><?=swarmlord_csrf_field()?><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="<?=h((string)$r['id'])?>"><button class="btn btn-sm btn-outline-danger" onclick="return confirm('Delete this race definition?')">Delete</button></form></td></tr><?php endforeach;?>
</tbody></table></div></div></div></section></div>
<style>
.race-preview-stage{height:360px;min-height:280px;background:radial-gradient(ellipse at center,#263449 0%,#101827 72%);border-radius:10px;overflow:hidden;position:relative}
#race-model-preview{display:block;width:100%;height:100%;touch-action:none}
#raceEditorTabs .nav-link{color:#aebdce;background:transparent;border-color:transparent}
#raceEditorTabs .nav-link.active{color:#67e8f9;background:#172334;border-color:#334155 #334155 #172334}
</style>
<script type="importmap">{"imports":{"three":"../public/assets/vendor/three/0.170.0/build/three.module.js","three/addons/":"../public/assets/vendor/three/0.170.0/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const canvas=document.getElementById('race-model-preview');
const statusEl=document.getElementById('race-preview-status');
const pathEl=document.getElementById('race-preview-path');
const loader=new GLTFLoader();
let scene,camera,renderer,controls,model,request=0;
if(canvas){
 scene=new THREE.Scene(); scene.background=new THREE.Color(0x101827);
 camera=new THREE.PerspectiveCamera(38,1,.05,100); camera.position.set(0,1.1,3.2);
 renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false}); renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
 scene.add(new THREE.HemisphereLight(0xe2e8f0,0x263449,1.7));
 const key=new THREE.DirectionalLight(0xfff1d6,2.1); key.position.set(3,5,4); scene.add(key);
 const fill=new THREE.DirectionalLight(0x7dd3fc,.7); fill.position.set(-4,2,-3); scene.add(fill);
 scene.add(new THREE.GridHelper(4,20,0x475569,0x263449));
 controls=new OrbitControls(camera,canvas); controls.enableDamping=true; controls.target.set(0,0.9,0);
 const resize=()=>{const r=canvas.getBoundingClientRect();const w=Math.max(1,r.width),h=Math.max(1,r.height);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);};
 new ResizeObserver(resize).observe(canvas); resize();
 const animate=()=>{requestAnimationFrame(animate);controls.update();renderer.render(scene,camera);}; animate();
}
function selectedModelPath(){
 const fields=[...document.querySelectorAll('.race-model-path')];
 const chosen=fields.find(x=>x.dataset.modelVariant==='default')?.value.trim()
  || fields.find(x=>x.dataset.modelVariant==='male')?.value.trim()
  || fields.find(x=>x.dataset.modelVariant==='female')?.value.trim() || '';
 return chosen;
}
async function refreshRacePreview(){
 const id=++request; const raw=selectedModelPath();
 if(model){scene.remove(model);model.traverse(n=>{if(n.isMesh){n.geometry?.dispose();const mats=Array.isArray(n.material)?n.material:[n.material];mats.forEach(m=>m?.dispose());}});model=null;}
 if(!raw){statusEl.textContent='No model assigned. Add a GLB path in Details.';pathEl.textContent='No model assigned.';return;}
 const normalized=raw.replace(/^\.\//,'').replace(/^assets\/models\//,'');
 const url='../public/assets/models/'+normalized;
 statusEl.textContent='Loading model preview…';pathEl.textContent=raw;
 try{
  const gltf=await loader.loadAsync(url);if(id!==request)return;
  model=gltf.scene;
  const box=new THREE.Box3().setFromObject(model);const size=box.getSize(new THREE.Vector3());const center=box.getCenter(new THREE.Vector3());
  model.position.sub(center);const largest=Math.max(size.x,size.y,size.z)||1;model.scale.setScalar(1.8/largest);
  model.traverse(n=>{if(n.isMesh){n.castShadow=true;n.receiveShadow=true;}});
  scene.add(model);camera.position.set(0,Math.max(.7,size.y*.45),Math.max(2.4,largest*2.4));controls.target.set(0,0,0);controls.update();
  statusEl.textContent='Model loaded. Drag to rotate · scroll to zoom.';pathEl.textContent='Loaded: '+raw;
 }catch(err){if(id!==request)return;statusEl.textContent='Could not load this GLB. Check the path and file.';pathEl.textContent=url;console.error('[Race Preview] GLB load failed:',url,err);}
}
document.querySelectorAll('.race-model-path').forEach(el=>el.addEventListener('input',()=>{clearTimeout(window.racePreviewTimer);window.racePreviewTimer=setTimeout(refreshRacePreview,350);}));
document.getElementById('race-preview-tab')?.addEventListener('shown.bs.tab',()=>{if(renderer){const r=canvas.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);}refreshRacePreview();});
if(selectedModelPath())refreshRacePreview();
</script>
<?php render_footer(); ?>
