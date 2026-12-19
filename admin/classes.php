<?php
declare(strict_types=1);
require_once __DIR__ . '/../includes/races_classes.php';
require_once __DIR__ . '/../includes/layout.php';
require_login();
$rows = swarmlord_load_definitions('classes');
$error = ''; $notice = '';
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    swarmlord_require_csrf();
    $action=(string)($_POST['action']??''); $id=trim((string)($_POST['id']??''));
    if($action==='delete' && $id!=='') {
        $rows=array_values(array_filter($rows,static fn($r)=>(string)($r['id']??'')!==$id));
        $notice=swarmlord_save_definitions('classes',$rows)?'Class removed.':'';
    } elseif($action==='save') {
        try {
            $existing=null; foreach($rows as $r) if((string)($r['id']??'')===$id)$existing=$r;
            $list=static fn(string $key):array=>array_values(array_filter(array_map('trim',preg_split('/[,\r\n]+/',(string)($_POST[$key]??''))?:[])));
            $entry=swarmlord_normalize_definition('classes',[
                'id'=>$id,'name'=>$_POST['name']??'','description'=>$_POST['description']??'','enabled'=>$_POST['enabled']??'0',
                'legacy_archetype'=>$_POST['legacy_archetype']??'',
                'character_modifiers'=>array_combine(['hp','attack','defense','movement','stamina'],array_map('floatval',[$_POST['mod_hp']??0,$_POST['mod_attack']??0,$_POST['mod_defense']??0,$_POST['mod_movement']??0,$_POST['mod_stamina']??0])),
                'minion_modifiers'=>['hp'=>(float)($_POST['minion_hp']??0),'damage'=>(float)($_POST['minion_damage']??0)],
                'swarm_capacity'=>$_POST['swarm_capacity']??24,'starting_equipment'=>$list('starting_equipment'),'abilities'=>$list('abilities')],$existing);
            $found=false; foreach($rows as $i=>$r) if((string)($r['id']??'')===$id && $id!==''){$rows[$i]=$entry;$found=true;break;}
            if(!$found)$rows[]=$entry;
            if(!swarmlord_save_definitions('classes',$rows))throw new RuntimeException('Could not save data/classes.json.');
            $notice=$found?'Class updated.':'Class created.';
        }catch(Throwable $e){$error=$e->getMessage();}
    }
}
$editId=(string)($_GET['edit']??'');$edit=null;foreach($rows as $r)if((string)($r['id']??'')===$editId)$edit=$r;
$f=$edit??['id'=>'','name'=>'','description'=>'','enabled'=>true,'legacy_archetype'=>'','character_modifiers'=>[],'minion_modifiers'=>[],'swarm_capacity'=>24,'starting_equipment'=>[],'abilities'=>[]];
render_header('Class Management','admin','../public/');
?>
<div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4"><div><h1 class="h3 text-warning mb-1">Class Management</h1><p class="text-secondary mb-0">Configure commander roles, minion bonuses, swarm capacity, equipment and abilities.</p></div><a class="btn btn-outline-light btn-sm" href="index.php">Admin Home</a></div>
<?php if($notice):?><div class="alert alert-success"><?=h($notice)?></div><?php endif;?><?php if($error):?><div class="alert alert-danger"><?=h($error)?></div><?php endif;?>
<div class="row g-4"><section class="col-xl-5"><div class="card bg-dark border-0"><div class="card-body"><h2 class="h5 mb-3"><?=$edit?'Edit Class':'Create Class'?></h2>
<form method="post"><?=swarmlord_csrf_field()?><input type="hidden" name="action" value="save"><input type="hidden" name="id" value="<?=h((string)$f['id'])?>">
<label class="form-label">Class name</label><input class="form-control mb-3" name="name" required maxlength="48" value="<?=h((string)$f['name'])?>">
<label class="form-label">Description</label><textarea class="form-control mb-3" name="description" rows="2"><?=h((string)$f['description'])?></textarea>
<label class="form-label">Legacy archetype mapping</label><input class="form-control mb-3" name="legacy_archetype" value="<?=h((string)$f['legacy_archetype'])?>" placeholder="Broodbinder">
<div class="form-check form-switch mb-3"><input class="form-check-input" type="checkbox" name="enabled" value="1" id="class_enabled" <?=!empty($f['enabled'])?'checked':''?>><label class="form-check-label" for="class_enabled">Enabled for character creation</label></div>
<h3 class="h6 text-info">Commander modifiers</h3><div class="row g-2">
<?php foreach(['hp'=>'Health','attack'=>'Attack','defense'=>'Defense','movement'=>'Movement','stamina'=>'Stamina'] as $k=>$label):?><div class="col-6"><label class="form-label small"><?=$label?></label><input class="form-control form-control-sm" type="number" step="0.1" name="mod_<?=$k?>" value="<?=h((string)($f['character_modifiers'][$k]??0))?>"></div><?php endforeach;?>
</div><h3 class="h6 text-info mt-3">Minion modifiers</h3><div class="row g-2"><div class="col-6"><label class="form-label small">Minion HP</label><input class="form-control form-control-sm" type="number" step="0.1" name="minion_hp" value="<?=h((string)($f['minion_modifiers']['hp']??0))?>"></div><div class="col-6"><label class="form-label small">Minion damage</label><input class="form-control form-control-sm" type="number" step="0.1" name="minion_damage" value="<?=h((string)($f['minion_modifiers']['damage']??0))?>"></div></div>
<label class="form-label mt-3">Swarm capacity</label><input class="form-control mb-3" type="number" min="0" max="999" name="swarm_capacity" value="<?=h((string)$f['swarm_capacity'])?>">
<label class="form-label">Starting equipment <span class="text-secondary small">(comma or newline separated IDs)</span></label><textarea class="form-control mb-3" name="starting_equipment" rows="2"><?=h(implode(', ',$f['starting_equipment']))?></textarea>
<label class="form-label">Abilities <span class="text-secondary small">(comma or newline separated IDs)</span></label><textarea class="form-control mb-3" name="abilities" rows="2"><?=h(implode(', ',$f['abilities']))?></textarea>
<button class="btn btn-warning w-100">Save Class</button></form></div></div></section>
<section class="col-xl-7"><div class="card bg-dark border-0"><div class="card-body"><h2 class="h5">Class Catalog <span class="badge bg-secondary"><?=count($rows)?></span></h2><div class="table-responsive"><table class="table table-dark table-hover align-middle"><thead><tr><th>Class</th><th>Capacity</th><th>Status</th><th class="text-end">Actions</th></tr></thead><tbody>
<?php foreach($rows as $r):?><tr><td><strong><?=h((string)$r['name'])?></strong><div class="small text-secondary"><?=h((string)$r['id'])?></div></td><td><?= (int)$r['swarm_capacity'] ?></td><td><span class="badge <?=$r['enabled']?'bg-success':'bg-secondary'?>"><?=$r['enabled']?'Enabled':'Disabled'?></span></td><td class="text-end"><a class="btn btn-sm btn-outline-info" href="?edit=<?=urlencode((string)$r['id'])?>">Edit</a><form method="post" class="d-inline"><?=swarmlord_csrf_field()?><input type="hidden" name="action" value="delete"><input type="hidden" name="id" value="<?=h((string)$r['id'])?>"><button class="btn btn-sm btn-outline-danger" onclick="return confirm('Delete this class definition?')">Delete</button></form></td></tr><?php endforeach;?>
</tbody></table></div></div></div></section></div>
<?php render_footer(); ?>
