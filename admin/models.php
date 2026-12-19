<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/characters.php';

$admin = require_admin_login();
// Admin tools must never be served from a stale browser/proxy cache: the CSRF token is session-bound.
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');
header('Expires: 0');

// Return the current session token so long-open admin tabs can recover after session rotation.
if ($_SERVER['REQUEST_METHOD'] === 'GET' && (string)($_GET['action'] ?? '') === 'csrf_token') {
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => true, 'csrf' => swarmlord_csrf_token()], JSON_UNESCAPED_SLASHES);
    exit;
}
$dataDir = defined('SWARMLORD_DATA_DIR') ? SWARMLORD_DATA_DIR : dirname(__DIR__) . '/data';
$registryFile = $dataDir . '/model_registry.json';
$diagnosticDir = $dataDir . '/model_diagnostics';
$assetDir = dirname(__DIR__) . '/public/assets/models';
$maxBytes = 50 * 1024 * 1024;

function model_json_read(string $path): array {
    if (!is_file($path)) return [];
    $data = json_decode((string)file_get_contents($path), true);
    return is_array($data) ? $data : [];
}
function model_json_write(string $path, array $data): bool {
    return function_exists('write_json_atomic') ? write_json_atomic($path, $data) : (bool)file_put_contents($path, json_encode($data, JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES));
}
function model_reply(array $payload, int $status = 200): never {
    http_response_code($status); header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES); exit;
}
function model_log_diagnostic(string $dir, string $id, array $entry): void {
    if (!is_dir($dir)) @mkdir($dir, 0775, true);
    $entry['model_id'] = $id; $entry['logged_at'] = date('c');
    $path = $dir . '/' . preg_replace('/[^a-zA-Z0-9_-]/', '', $id) . '.json';
    $old = is_file($path) ? model_json_read($path) : [];
    $old[] = $entry; model_json_write($path, $old);
    $aggregate = $dir . '/rejection-log.json';
    $all = model_json_read($aggregate); array_unshift($all, $entry);
    model_json_write($aggregate, array_slice($all, 0, 500));
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // Keep CSRF validation independent of multipart parsing: PHP leaves $_POST empty
    // when an upload exceeds post_max_size, even though the request headers arrive.
    swarmlord_require_csrf();
    if (empty($_POST) && empty($_FILES) && (int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
        model_reply(['ok'=>false,'error'=>'The upload request exceeded the PHP post_max_size limit. Increase post_max_size and upload_max_filesize to at least 50M (and ensure memory/temp limits permit the upload).'], 413);
    }
    $registry = model_json_read($registryFile);
    $action = (string)($_POST['action'] ?? '');
    if ($action === 'upload') {
        if (!isset($_FILES['model_file']) || $_FILES['model_file']['error'] !== UPLOAD_ERR_OK) model_reply(['ok'=>false,'error'=>'Upload failed. Check the selected file and PHP upload limits.'], 400);
        $file = $_FILES['model_file'];
        if ((int)$file['size'] < 20 || (int)$file['size'] > $maxBytes) model_reply(['ok'=>false,'error'=>'GLB must be between 20 bytes and 50 MB.'], 400);
        $handle = @fopen($file['tmp_name'], 'rb'); $magic = $handle ? fread($handle, 4) : ''; if ($handle) fclose($handle);
        if ($magic !== 'glTF') model_reply(['ok'=>false,'error'=>'Invalid GLB: expected binary glTF magic header.'], 400);
        if (!is_dir($assetDir) && !@mkdir($assetDir, 0775, true) && !is_dir($assetDir)) model_reply(['ok'=>false,'error'=>'Cannot create public/assets/models. Check server permissions.'], 500);
        $original = (string)$file['name']; $base = pathinfo($original, PATHINFO_FILENAME);
        $slug = strtolower(trim((string)preg_replace('/[^a-zA-Z0-9]+/', '-', $base), '-')) ?: 'model';
        $id = 'model_' . bin2hex(random_bytes(6));
        $filename = $slug . '-' . substr($id, 6) . '.glb';
        $destination = $assetDir . '/' . $filename;
        if (!move_uploaded_file($file['tmp_name'], $destination)) model_reply(['ok'=>false,'error'=>'Could not move uploaded GLB into public/assets/models.'], 500);
        $record = ['id'=>$id,'name'=>$base,'original_filename'=>$original,'asset_url'=>'../public/assets/models/' . $filename,'storage_path'=>'public/assets/models/' . $filename,'size_bytes'=>(int)$file['size'],'sha256'=>hash_file('sha256',$destination),'status'=>'uploaded','uploaded_at'=>date('c'),'uploaded_by'=>(string)($admin['username'] ?? 'admin'),'inspection'=>null,'profile'=>null];
        $registry[$id] = $record;
        if (!model_json_write($registryFile, $registry)) { @unlink($destination); model_reply(['ok'=>false,'error'=>'Could not save model registry.'], 500); }
        model_reply(['ok'=>true,'model'=>$record]);
    }
    if ($action === 'inspection') {
        $id = (string)($_POST['model_id'] ?? ''); $report = json_decode((string)($_POST['report'] ?? ''), true);
        if (!isset($registry[$id]) || !is_array($report)) model_reply(['ok'=>false,'error'=>'Unknown model or invalid inspection report.'], 400);
        $checks = is_array($report['checks'] ?? null) ? $report['checks'] : [];
        $failures = array_values(array_filter($checks, static fn($c) => is_array($c) && ($c['passed'] ?? false) !== true));
        $record = $registry[$id]; $record['inspection'] = $report; $record['inspected_at'] = date('c');
        $record['status'] = $failures ? 'rejected' : 'ready_for_approval';
        if ($failures) {
            $entry = ['model_name'=>$record['name'],'status'=>'rejected','summary'=>'Automatic compatibility inspection failed.','failures'=>$failures,'warnings'=>$report['warnings'] ?? [],'asset_url'=>$record['asset_url'],'inspection'=>$report];
            model_log_diagnostic($diagnosticDir, $id, $entry);
            $record['rejection_log'] = 'data/model_diagnostics/' . $id . '.json';
        }
        $record['profile'] = is_array($report['profile'] ?? null) ? $report['profile'] : null;
        $registry[$id] = $record; model_json_write($registryFile, $registry);
        model_reply(['ok'=>true,'status'=>$record['status'],'failures'=>$failures]);
    }
    if ($action === 'assign') {
        $id = (string)($_POST['model_id'] ?? '');
        $characterId = (string)($_POST['character_id'] ?? '');
        if (!isset($registry[$id]) || ($registry[$id]['status'] ?? '') !== 'approved') {
            model_reply(['ok'=>false,'error'=>'Approve the model before assigning it to a character.'], 409);
        }
        if ($characterId === '') model_reply(['ok'=>false,'error'=>'Choose a character to receive this model.'], 400);
        $characters = read_json_store(SWARMLORD_CHARACTERS_FILE);
        $found = false;
        foreach ($characters as &$character) {
            if (!is_array($character) || (string)($character['id'] ?? '') !== $characterId) continue;
            $character['model_asset_url'] = (string)$registry[$id]['asset_url'];
            $character['model_profile'] = $registry[$id]['profile'] ?? null;
            $character['model_assigned_at'] = date('c');
            $found = true;
            break;
        }
        unset($character);
        if (!$found) model_reply(['ok'=>false,'error'=>'Character not found.'], 404);
        if (!write_json_atomic(SWARMLORD_CHARACTERS_FILE, $characters)) {
            model_reply(['ok'=>false,'error'=>'Could not save the character model assignment.'], 500);
        }
        model_reply(['ok'=>true,'message'=>'Model assigned. The active world will load it on its next character sync.','character_id'=>$characterId,'asset_url'=>$registry[$id]['asset_url']]);
    }
    if ($action === 'approve' || $action === 'reject') {
        $id = (string)($_POST['model_id'] ?? '');
        if (!isset($registry[$id])) model_reply(['ok'=>false,'error'=>'Model not found.'], 404);
        $record = $registry[$id];
        if ($action === 'approve') {
            if (($record['status'] ?? '') !== 'ready_for_approval' || empty($record['profile'])) model_reply(['ok'=>false,'error'=>'Only models that pass automatic inspection can be approved.'], 409);
            $record['status'] = 'approved'; $record['approved_at'] = date('c'); $record['approved_by'] = (string)($admin['username'] ?? 'admin');
        } else {
            $reason = trim((string)($_POST['reason'] ?? 'Rejected by administrator.'));
            $record['status'] = 'rejected'; $record['rejection_reason'] = $reason;
            model_log_diagnostic($diagnosticDir, $id, ['model_name'=>$record['name'],'status'=>'rejected','summary'=>'Administrator rejected this model.','failures'=>[['check'=>'administrator_review','passed'=>false,'detail'=>$reason]],'asset_url'=>$record['asset_url']]);
            $record['rejection_log'] = 'data/model_diagnostics/' . $id . '.json';
        }
        $registry[$id] = $record; model_json_write($registryFile, $registry);
        model_reply(['ok'=>true,'model'=>$record]);
    }
    model_reply(['ok'=>false,'error'=>'Unsupported model action.'], 400);
}

$registry = model_json_read($registryFile);
$characters = read_json_store(SWARMLORD_CHARACTERS_FILE);
$characters = array_values(array_filter($characters, static fn($character) => is_array($character) && !empty($character['id'])));
$csrf = swarmlord_csrf_token();
?>
<!doctype html>
<html lang="en" data-bs-theme="dark">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Model Manager | SwarmLord Admin</title>
<link href="../public/assets/vendor/bootstrap/5.3.3/css/bootstrap.min.css" rel="stylesheet">
<script type="importmap">{"imports":{"three":"../public/assets/vendor/three/0.170.0/build/three.module.js","three/addons/":"../public/assets/vendor/three/0.170.0/examples/jsm/"}}</script>
<style>
body{background:#0b1018;color:#e8edf5}.panel{background:#121b28;border:1px solid #2b3a4d;border-radius:12px}.muted{color:#9aaabd}.model-row{border-bottom:1px solid #263548;padding:14px 0}.model-row:last-child{border:0}.status-pill{font-size:11px;letter-spacing:.06em;text-transform:uppercase}.report{white-space:pre-wrap;overflow-wrap:anywhere;background:#080d14;border-radius:8px;padding:12px;max-height:360px;overflow:auto;font:12px/1.5 ui-monospace,monospace}.pass{color:#86efac}.fail{color:#fca5a5}.warn{color:#fbbf24}
</style>
</head>
<body>
<main class="container py-4">
<header class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4"><div><div class="text-warning small fw-bold">SWARMLORD / ADMIN</div><h1 class="h3 mb-1">3D Model Manager</h1><p class="muted mb-0">Upload, inspect, diagnose and approve character GLB assets.</p></div><div class="d-flex gap-2"><a class="btn btn-outline-light btn-sm" href="index.php">Admin Backend</a><a class="btn btn-outline-info btn-sm" href="../public/tools/glb-rig-inspector.html">Advanced Inspector</a></div></header>
<section class="panel p-3 mb-4"><h2 class="h5">Upload a GLB model</h2><p class="muted small">Files are stored in public/assets/models. Uploads remain unavailable to the game until inspection passes and an administrator approves them.</p><form id="upload-form" class="d-flex flex-wrap gap-2 align-items-center"><input type="hidden" name="_csrf" value="<?= htmlspecialchars($csrf,ENT_QUOTES,'UTF-8') ?>"><input class="form-control" style="max-width:520px" type="file" name="model_file" accept=".glb,model/gltf-binary" required><button class="btn btn-outline-info" id="inspect-local-btn" type="button">Inspect Selected GLB Locally</button><button class="btn btn-warning" type="submit">Upload &amp; Inspect</button><span id="upload-status" class="small muted"></span></form><div id="local-inspection-wrap" class="mt-3" hidden><div class="small fw-bold mb-1">Local GLB inspection (no upload)</div><pre id="local-inspection-report" class="report mb-0" role="status" aria-live="polite"></pre></div><div id="upload-response-wrap" class="mt-3" hidden><div class="d-flex justify-content-between align-items-center mb-1"><strong id="upload-response-title" class="small">Server response</strong><span id="upload-response-meta" class="small muted"></span></div><pre id="upload-response" class="report mb-0" role="status" aria-live="polite"></pre></div></section>
<section class="panel p-3"><div class="d-flex justify-content-between align-items-center mb-2"><h2 class="h5 mb-0">Model review queue</h2><span class="muted small"><?= count($registry) ?> registered</span></div>
<?php if (!$registry): ?><p class="muted mb-0">No models uploaded yet.</p><?php else: foreach (array_reverse($registry,true) as $model): ?>
<div class="model-row" data-model-id="<?= htmlspecialchars((string)$model['id'],ENT_QUOTES,'UTF-8') ?>"><div class="d-flex flex-wrap justify-content-between gap-2"><div><strong><?= htmlspecialchars((string)$model['name'],ENT_QUOTES,'UTF-8') ?></strong><div class="muted small"><?= htmlspecialchars((string)$model['original_filename'],ENT_QUOTES,'UTF-8') ?> · <?= number_format(((int)$model['size_bytes'])/1048576,2) ?> MB</div></div><span class="badge status-pill <?= ($model['status']??'')==='approved'?'bg-success':(($model['status']??'')==='rejected'?'bg-danger':'bg-warning text-dark') ?>"><?= htmlspecialchars(str_replace('_',' ',(string)($model['status']??'uploaded')),ENT_QUOTES,'UTF-8') ?></span></div>
<div class="d-flex flex-wrap gap-2 mt-2"><button class="btn btn-sm btn-outline-info inspect-btn" data-id="<?= htmlspecialchars((string)$model['id'],ENT_QUOTES,'UTF-8') ?>">Run inspection</button><?php if (($model['status']??'')==='ready_for_approval'): ?><button class="btn btn-sm btn-success approve-btn" data-id="<?= htmlspecialchars((string)$model['id'],ENT_QUOTES,'UTF-8') ?>">Approve model</button><?php endif; ?><?php if (($model['status']??'')==='approved'): ?><div class="d-flex flex-wrap gap-2 align-items-center"><select class="form-select form-select-sm assign-character-select" style="max-width:260px" aria-label="Choose character for model"><option value="">Assign to character…</option><?php foreach ($characters as $character): ?><option value="<?= htmlspecialchars((string)$character['id'],ENT_QUOTES,'UTF-8') ?>"><?= htmlspecialchars((string)($character['name']??$character['id']),ENT_QUOTES,'UTF-8') ?></option><?php endforeach; ?></select><button class="btn btn-sm btn-outline-success assign-model-btn" data-id="<?= htmlspecialchars((string)$model['id'],ENT_QUOTES,'UTF-8') ?>">Use for character</button></div><?php endif; ?><?php if (($model['status']??'')==='rejected'): ?><span class="small fail align-self-center">Rejected — see diagnostic report below.</span><?php endif; ?></div>
<div class="report mt-2" id="report-<?= htmlspecialchars((string)$model['id'],ENT_QUOTES,'UTF-8') ?>"><?= htmlspecialchars(json_encode($model['inspection'] ?? ['message'=>'Not inspected yet.'],JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES),ENT_QUOTES,'UTF-8') ?></div>
<?php if (!empty($model['rejection_log'])): ?><div class="small fail mt-1">Diagnostic log: <?= htmlspecialchars((string)$model['rejection_log'],ENT_QUOTES,'UTF-8') ?></div><?php endif; ?></div>
<?php endforeach; endif; ?>
</section><p class="muted small mt-3">Local inspection now attempts semantic humanoid mapping and retargets SwarmLord gameplay clips onto the selected rig. Server approval still runs its own structural checks; use the local compatibility result to review the actual translation attempt.</p>
</main>
<script>window.SW_MODEL_CSRF=<?= json_encode($csrf) ?>;window.SW_MODELS=<?= json_encode(array_map(static fn($m)=>['asset_url'=>$m['asset_url']??''], $registry), JSON_UNESCAPED_SLASHES) ?>;</script>
<script type="module">
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createHumanoidRetargetProfile} from '../public/assets/js/rig-adapter.js';
const loader=new GLTFLoader();let csrf=window.SW_MODEL_CSRF;
async function inspectSelectedFileLocally(){
 const input=document.querySelector('#upload-form input[type=file]'),file=input?.files?.[0],wrap=document.getElementById('local-inspection-wrap'),out=document.getElementById('local-inspection-report'),button=document.getElementById('inspect-local-btn');
 wrap.hidden=false;
 if(!file){out.textContent='Select a .glb file first.';return;}
 button.disabled=true;button.textContent='Inspecting locally…';out.textContent='Reading '+file.name+' ('+(file.size/1048576).toFixed(2)+' MB)…';
 try{
  const buffer=await file.arrayBuffer();
  if(buffer.byteLength<20)throw Error('File is too small to be a valid GLB container.');
  const view=new DataView(buffer),magic=view.getUint32(0,true),version=view.getUint32(4,true),declaredLength=view.getUint32(8,true);
  const header={magic:magic===0x46546c67?'glTF':'INVALID (expected glTF)',version,declaredLength,actualLength:buffer.byteLength,lengthMatches:declaredLength===buffer.byteLength};
  if(magic!==0x46546c67)throw Error('Invalid GLB magic header. Header: '+JSON.stringify(header));
  if(version!==2)throw Error('Unsupported GLB version '+version+'. Expected glTF 2.0. Header: '+JSON.stringify(header));
  if(declaredLength!==buffer.byteLength)throw Error('GLB declared length does not match file length. Header: '+JSON.stringify(header));
  const gltf=await loader.parseAsync(buffer,'');
  const bones=[],skinned=[],meshes=[],materials=new Set(),nodes=[];
  gltf.scene.traverse(o=>{if(o.name)nodes.push(o.name);if(o.isBone)bones.push({name:o.name,parent:o.parent?.name||null});if(o.isSkinnedMesh)skinned.push({name:o.name,boneCount:o.skeleton?.bones?.length||0});if(o.isMesh){meshes.push(o.name||'(unnamed mesh)');for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m)materials.add(m.name||'(unnamed material)');}});
  const clips=(gltf.animations||[]).map(c=>({name:c.name||'(unnamed)',duration:+c.duration.toFixed(3),trackCount:c.tracks.length,tracks:c.tracks.map(t=>t.name)}));
  // Run the same semantic rig analysis and animation retargeter used by the
  // gameplay avatar factory. This is a real translation attempt, not a
  // comparison against matching bone names.
  const sourceGltf=await loader.loadAsync(new URL('../public/assets/models/core-humanoid.glb',location.href).href);
  const adaptation=createHumanoidRetargetProfile(sourceGltf.scene,gltf.scene,sourceGltf.animations||[]);
  const retargetSummary={status:adaptation.status,confidence:adaptation.target.confidence,sourceBoneCount:adaptation.source.boneCount,targetBoneCount:adaptation.target.boneCount,sourceSkinnedMeshes:adaptation.source.skinnedMeshCount,targetSkinnedMeshes:adaptation.target.skinnedMeshCount,roleMap:adaptation.roleMap,missingRequiredRoles:adaptation.target.missingRequiredRoles,generatedAnimationCount:adaptation.clips.length,generatedAnimations:adaptation.clips.map(c=>({name:c.name,duration:+c.duration.toFixed(3),trackCount:c.tracks.length})),failedAnimations:adaptation.failures};

  const clean=s=>String(s||'').replace(/^.*[|.]/,'').replace(/[^a-z0-9]/gi,'').toLowerCase();
  const canonical={hips:['hips','pelvis','root'],spine:['spine','spine1','spine2','chest'],neck:['neck'],head:['head'],leftUpperArm:['leftarm','upperarml','leftupperarm'],rightUpperArm:['rightarm','upperarmr','rightupperarm'],leftLowerArm:['leftforearm','lowerarml','leftlowerarm'],rightLowerArm:['rightforearm','lowerarmr','rightlowerarm'],leftHand:['lefthand','handl'],rightHand:['righthand','handr'],leftUpperLeg:['leftupleg','thighl','leftthigh'],rightUpperLeg:['rightupleg','thighr','rightthigh'],leftLowerLeg:['leftleg','calfl','leftcalf'],rightLowerLeg:['rightleg','calfr','rightcalf'],leftFoot:['leftfoot','footl'],rightFoot:['rightfoot','footr']};
  const boneMap={};for(const [slot,aliases] of Object.entries(canonical)){const found=bones.find(b=>aliases.includes(clean(b.name)))||bones.find(b=>aliases.some(a=>clean(b.name).includes(a)));if(found)boneMap[slot]=found.name;}
  const required=['hips','head','leftUpperArm','rightUpperArm','leftUpperLeg','rightUpperLeg'],missing=required.filter(k=>!boneMap[k]);
  const checks=[
   {check:'GLB header and container length',passed:true,detail:'Valid glTF 2.0 binary header; declared length matches file.'},
   {check:'Three.js GLTFLoader parse',passed:true,detail:'File parsed and scene instantiated successfully.'},
   {check:'Mesh geometry',passed:meshes.length>0,detail:meshes.length+' mesh objects.'},
   {check:'Skinned mesh',passed:skinned.length>0,detail:skinned.length+' skinned meshes.'},
   {check:'Skeleton',passed:bones.length>0,detail:bones.length+' bones.'},
   {check:'Automatic humanoid role inference',passed:adaptation.target.usableHumanoid,detail:adaptation.target.missingRequiredRoles.length?'Missing required roles: '+adaptation.target.missingRequiredRoles.join(', '):'Required semantic roles inferred.'},
   {check:'SwarmLord animation retargeting',passed:adaptation.clips.length>0,detail:adaptation.clips.length+' gameplay clips translated; '+adaptation.failures.length+' failed.'}
  ];
  const result={file:{name:file.name,sizeBytes:file.size,sha256:'Not calculated in this browser report'},header,validGlb:true,parseSuccess:true,compatibility:adaptation.status,summary:{meshes:meshes.length,materials:materials.size,skinnedMeshes:skinned.length,bones:bones.length,embeddedAnimations:clips.length,retargetedGameplayAnimations:adaptation.clips.length},checks,warnings:[...(!skinned.length?['This may be a static prop or an unskinned character.']:[]),...(clips.length===0?['No embedded animations; SwarmLord gameplay clips will be used if retargeting succeeds.']:[]),...(adaptation.target.missingRequiredRoles.length?['Some anatomical roles could not be inferred automatically.']:[]),...(adaptation.failures.length?['Some gameplay animations could not be translated.']:[])],automaticRigAdapter:retargetSummary,boneMap,bones,skinnedMeshes:skinned,meshNames:meshes,materialNames:[...materials],nativeAnimations:clips};
  out.textContent=JSON.stringify(result,null,2);
 }catch(error){out.textContent=JSON.stringify({file:file.name,validGlb:false,inspectionError:error?.message||String(error),note:'A parser failure indicates invalid, unsupported, or externally dependent content; it does not by itself prove the model is unusable.'},null,2);}
 finally{button.disabled=false;button.textContent='Inspect Selected GLB Locally';}
}
document.getElementById('inspect-local-btn').addEventListener('click',inspectSelectedFileLocally);

async function refreshCsrf(){const r=await fetch(new URL('?action=csrf_token',location.href),{method:'GET',credentials:'same-origin',cache:'no-store',headers:{'Accept':'application/json'}});const j=await r.json();if(!r.ok||!j.ok||!j.csrf)throw Error('Could not refresh the admin security token. Reload the admin page and sign in again.');csrf=j.csrf;return csrf;}
const canonical={hips:['hips','pelvis','root'],spine:['spine','spine1','spine2','chest'],neck:['neck'],head:['head'],leftUpperArm:['leftarm','upperarml','leftupperarm'],rightUpperArm:['rightarm','upperarmr','rightupperarm'],leftLowerArm:['leftforearm','lowerarml','leftlowerarm'],rightLowerArm:['rightforearm','lowerarmr','rightlowerarm'],leftHand:['lefthand','handl'],rightHand:['righthand','handr'],leftUpperLeg:['leftupleg','thighl','leftthigh'],rightUpperLeg:['rightupleg','thighr','rightthigh'],leftLowerLeg:['leftleg','calfl','leftcalf'],rightLowerLeg:['rightleg','calfr','rightcalf'],leftFoot:['leftfoot','footl'],rightFoot:['rightfoot','footr']};
const clean=s=>String(s||'').replace(/^.*[|.]/,'').replace(/[^a-z0-9]/gi,'').toLowerCase();
async function readServerResponse(response){const raw=await response.text();let json=null;try{json=JSON.parse(raw);}catch(_){}return {raw,json,status:response.status,statusText:response.statusText,contentType:response.headers.get('content-type')||'(not provided)'};}
function responseError(result){const prefix='HTTP '+result.status+' '+result.statusText+' | Content-Type: '+result.contentType;const detail=result.json?(result.json.error||JSON.stringify(result.json,null,2)):result.raw;return prefix+'\\n\\n'+(detail||'(empty response body)');}
async function post(data){await refreshCsrf();const body=new FormData();for(const [k,v] of Object.entries(data))body.append(k,typeof v==='string'?v:JSON.stringify(v));body.append('_csrf',csrf);const r=await fetch(location.href,{method:'POST',body,credentials:'same-origin',headers:{'X-CSRF-Token':csrf}});const result=await readServerResponse(r);if(!result.json)throw Error(responseError(result));if(!r.ok||!result.json.ok)throw Error(responseError(result));return result.json;}
let canonicalGltfPromise=null;
async function getCanonicalGltf(){
 if(!canonicalGltfPromise)canonicalGltfPromise=loader.loadAsync(new URL('../public/assets/models/core-humanoid.glb',location.href).href).catch(error=>{canonicalGltfPromise=null;throw error;});
 return canonicalGltfPromise;
}
async function inspect(row){
 const id=row.dataset.modelId,button=row.querySelector('.inspect-btn');button.disabled=true;button.textContent='Inspecting…';const reportEl=row.querySelector('.report');
 try{
  const model=window.SW_MODELS?.[id],url=model?.asset_url;
  if(!url)throw Error('Model asset URL was not supplied by the manager.');
  const gltf=await loader.loadAsync(new URL(url,location.href).href);
  const bones=[],skinned=[],meshes=[],nodes=[];
  gltf.scene.traverse(o=>{if(o.name)nodes.push(o.name);if(o.isBone)bones.push({name:o.name,parent:o.parent?.name||null});if(o.isSkinnedMesh)skinned.push({name:o.name,bones:o.skeleton?.bones?.length||0});if(o.isMesh)meshes.push(o.name);});
  const clips=(gltf.animations||[]).map(c=>({name:c.name,duration:+c.duration.toFixed(3),tracks:c.tracks.length,unmatched:[...new Set(c.tracks.map(t=>t.name.split('.')[0].replace(/^.*\\//,'')))].filter(n=>!nodes.includes(n)&&!nodes.some(x=>clean(x)===clean(n)))}));
  const sourceGltf=await getCanonicalGltf();
  const adaptation=createHumanoidRetargetProfile(sourceGltf.scene,gltf.scene,sourceGltf.animations||[]);
  const required=adaptation.target.requiredRoles,missing=adaptation.target.missingRequiredRoles;
  const checks=[
   {name:'GLB parsed by Three.js GLTFLoader',passed:true,detail:'Binary glTF parsed and scene instantiated.'},
   {name:'Renderable mesh geometry',passed:meshes.length>0,detail:meshes.length+' mesh objects found.'},
   {name:'Skinned character mesh',passed:skinned.length>0,detail:skinned.length+' skinned meshes found.'},
   {name:'Humanoid anatomy inference',passed:adaptation.target.usableHumanoid,detail:adaptation.target.boneCount+' bones; inferred '+(required.length-missing.length)+'/'+required.length+' required semantic roles. Missing: '+(missing.join(', ')||'none')+'.'},
   {name:'SwarmLord animation translation',passed:adaptation.clips.length>0,detail:adaptation.clips.length+' gameplay clips translated to the imported rig; '+adaptation.failures.length+' failed.'}
  ];
  const warnings=[];
  if(!clips.length)warnings.push('No native animation clips. SwarmLord animations are supplied by the generated rig adapter when retargeting succeeds.');
  if(adaptation.failures.length)warnings.push('Some SwarmLord animation clips could not be translated. See failedAnimations.');
  if(missing.length)warnings.push('Some anatomical roles could not be inferred confidently. The model may have limited gameplay motion.');
  const result={
   checks,warnings,compatibility:adaptation.status,
   asset:{meshCount:meshes.length,skinnedMeshCount:skinned.length,boneCount:bones.length,embeddedAnimations:clips.length,retargetedAnimations:adaptation.clips.length},
   skeleton:{bones,skinned},nativeAnimations:clips,
   profile:{
    schema:'swarmlord.model-profile.v2',assetUrl:url,
    adapter:{roleMap:adaptation.roleMap,confidence:adaptation.target.confidence,missingRequiredRoles:missing,status:adaptation.status},
    animations:{retargeted:adaptation.clips.map(c=>({name:c.name,duration:+c.duration.toFixed(3),trackCount:c.tracks.length})),failed:adaptation.failures,native:clips.map(c=>c.name)}
   }
  };
  const saved=await post({action:'inspection',model_id:id,report:result});
  reportEl.textContent=JSON.stringify({...result,status:saved.status,failures:saved.failures},null,2);
  button.textContent='Inspection complete';location.reload();
 }catch(e){reportEl.textContent='INSPECTION ERROR\\n'+e.message;button.textContent='Retry inspection';button.disabled=false;}
}
document.querySelectorAll('.model-row').forEach(row=>row.querySelector('.inspect-btn').addEventListener('click',()=>inspect(row)));
document.getElementById('upload-form').addEventListener('submit',async e=>{e.preventDefault();const form=e.currentTarget;const status=document.getElementById('upload-status'),button=e.submitter,wrap=document.getElementById('upload-response-wrap'),responseBox=document.getElementById('upload-response'),responseTitle=document.getElementById('upload-response-title'),meta=document.getElementById('upload-response-meta');button.disabled=true;status.textContent='Uploading…';wrap.hidden=false;responseTitle.textContent='Upload server response';responseBox.textContent='Waiting for server response…';meta.textContent='';try{await refreshCsrf();const fd=new FormData(form);fd.set('_csrf',csrf);fd.append('action','upload');const r=await fetch(location.href,{method:'POST',body:fd,credentials:'same-origin',cache:'no-store',headers:{'X-CSRF-Token':csrf}});const result=await readServerResponse(r);meta.textContent='HTTP '+result.status+' · '+result.contentType;responseBox.textContent=result.json?JSON.stringify(result.json,null,2):result.raw||'(The server returned an empty response body.)';if(!result.json)throw Error(responseError(result));if(!r.ok||!result.json.ok)throw Error(responseError(result));const j=result.json;window.SW_MODELS=window.SW_MODELS||{};window.SW_MODELS[j.model.id]=j.model;status.textContent='Uploaded. Starting inspection…';const row=document.createElement('div');row.className='model-row';row.dataset.modelId=j.model.id;row.innerHTML='<strong></strong><div class="report mt-2">Inspection queued…</div><button class="btn btn-sm btn-outline-info inspect-btn" type="button">Inspect</button>';row.querySelector('strong').textContent=j.model.name;document.querySelector('.panel .model-row')?.before(row)||document.querySelector('.panel .muted.mb-0')?.replaceWith(row);row.querySelector('button').addEventListener('click',()=>inspect(row));await inspect(row);}catch(err){status.textContent='Upload/inspection failed. Full response is shown below.';responseTitle.textContent='Upload error — complete server response';responseBox.textContent=err.message+'\\n\\n'+responseBox.textContent;}finally{button.disabled=false;}});
document.querySelectorAll('.approve-btn').forEach(button=>button.addEventListener('click',async()=>{if(!confirm('Approve this model for future character assignment?'))return;button.disabled=true;try{await post({action:'approve',model_id:button.dataset.id});location.reload();}catch(e){alert(e.message);button.disabled=false;}}));
document.querySelectorAll('.assign-model-btn').forEach(button=>button.addEventListener('click',async()=>{
 const row=button.closest('.model-row'),characterId=row?.querySelector('.assign-character-select')?.value;
 if(!characterId){alert('Choose a character first.');return;}
 button.disabled=true;button.textContent='Assigning…';
 try{const result=await post({action:'assign',model_id:button.dataset.id,character_id:characterId});button.textContent='Assigned';alert(result.message||'Model assigned.');}
 catch(error){alert(error.message);button.disabled=false;button.textContent='Use for character';}
}));
</script>
</body></html>
