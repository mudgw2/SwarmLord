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
<div class="row g-4"><section class="col-xl-5"><div class="card bg-dark border-0"><div class="card-body"><h2 class="h5 mb-3"><?=$edit?'Edit Race':'Create Race'?></h2>
<form method="post"><?=swarmlord_csrf_field()?><input type="hidden" name="action" value="save"><input type="hidden" name="id" value="<?=h((string)$f['id'])?>">
<label class="form-label">Race name</label><input class="form-control mb-3" name="name" required maxlength="48" value="<?=h((string)$f['name'])?>">
<label class="form-label">Description</label><textarea class="form-control mb-3" name="description" rows="2"><?=h((string)$f['description'])?></textarea>
<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" name="enabled" value="1" id="race_enabled" <?=!empty($f['enabled'])?'checked':''?>><label class="form-check-label" for="race_enabled">Enabled for character creation</label></div>
<h3 class="h6 text-info">GLB model assignments</h3><p class="small text-secondary">Usable GLBs must be stored in public/assets/models/. Enter the path relative to that directory; blank variants use the default model.</p>
<?php foreach(['default'=>'Default model','male'=>'Male model','female'=>'Female model'] as $k=>$label):?><label class="form-label small"><?=$label?></label><input class="form-control form-control-sm mb-2" name="model_<?=$k?>" value="<?=h((string)($f['models'][$k]??''))?>" placeholder="./assets/models/Elf_Male.glb"><?php endforeach;?>
<h3 class="h6 text-info mt-3">Stat modifiers</h3><div class="row g-2">
<?php foreach(['hp'=>'Health','attack'=>'Attack','defense'=>'Defense','movement'=>'Movement','stamina'=>'Stamina'] as $k=>$label):?><div class="col-6"><label class="form-label small"><?=$label?></label><input class="form-control form-control-sm" type="number" step="0.1" name="mod_<?=$k?>" value="<?=h((string)($f['modifiers'][$k]??0))?>"></div><?php endforeach;?>
</div><button class="btn btn-info text-dark mt-3 w-100">Save Race</button></form></div></div></section>
<section class="col-xl-7"><div class="card bg-dark border-0"><div class="card-body"><h2 class="h5">Race Catalog <span class="badge bg-secondary"><?=count($rows)?></span></h2><div class="table-responsive"><table class="table table-dark table-hover align-middle"><thead><tr><th>Race</th><th>Model</th><th>Status</th><th class="text-end">Actions</th></tr></thead><tbody>
<?php foreach($rows as $r):?><tr><td><strong><?=h((string)$r['name'])?></strong><div class="small text-secondary"><?=h((string)$r['id'])?></div></td><td class="small text-secondary"><?=h((string)($r['models']['default']??$r['models']['male']??''))?></td><td><span class="badge <?=$r['enabled']?'bg-success':'bg-secondary'?>"><?=$r['enabled']?'Enabled':'Disabled'?></span></td><td class="text-end"><a class="btn btn-sm btn-outline-info" href="?edit=<?=urlencode((string)$r['id'])?>">Edit</a><form method="post" class="d-inline"><?=swarmlord_csrf_field()?><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="<?=h((string)$r['id'])?>"><button class="btn btn-sm btn-outline-danger" onclick="return confirm('Delete this race definition?')">Delete</button></form></td></tr><?php endforeach;?>
</tbody></table></div></div></div></section></div>
<?php render_footer(); ?>
