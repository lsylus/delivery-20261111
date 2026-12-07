import copy
import json
import math
import cadquery as cq
import pytest
from helpers import model_for, ROOT, check
from thermal_drawings.blanket.feature_scope import analyze
from thermal_drawings.blanket.pipeline import generate
from thermal_drawings.blanket.net_pipeline import generate_net
from thermal_drawings.blanket.selection import BlanketError, shape_hash, Frame


def motor_scope(shape=None):
    shape=shape if shape is not None else cq.Shape.importBrep(str(ROOT/'fixtures/real-derived/b13/motor.brep'))
    model=model_for(shape)
    report=analyze(model,{'id':'scope-revision'},{'target_instances':['equipment'],'excluded_instances':[]})
    face,ref=shape.Faces()[30],model.occurrences[0].refs[30]
    origin=face.Center();z=face.normalAt()
    if z.dot(shape.Center()-origin)<0:z=-z
    seed=cq.Vector(1,0,0) if abs(z.x)<.9 else cq.Vector(0,1,0)
    x=(seed-z*seed.dot(z)).normalized();y=z.cross(x)
    p=json.loads((ROOT/'fixtures/contracts/blanket.json').read_text())
    p.update(model_ref=model.model_ref,target_instances=['equipment'],installation_face=ref,
             installation_frame=dict(origin=list(origin.toTuple()),x_axis=list(x.toTuple()),y_axis=list(y.toTuple()),z_axis=list(z.toTuple()),units='mm',handedness='right'),
             envelope_policy='feature_composite_v1',piece_limit=50,
             excluded_features=[f['candidate_id'] for f in report['features'] if f['label'].startswith('Axial stage')],
             coverage_reason='机身、法兰侧壁与背部、两个径向端子包覆；法兰安装侧、输出轴及同轴凸台露出。')
    return p,model,report


def test_one_solid_motor_scope_preserves_radial_terminals_and_exposes_only_axial_features(tmp_path):
    p,model,report=motor_scope();before=shape_hash(model.occurrences[0].shape)
    assert len(model.occurrences[0].shape.Solids())==1 and len(report['features'])==8
    cover=generate(p,model,'motor-scope',tmp_path)
    data=cover['feature_composite']
    assert len(data['features'])==6 and len(data['excluded_features'])==2
    assert sum(f['label'].startswith('Radial') for f in data['features'])==4
    assert {f['label'] for f in data['excluded_features']}=={'Axial stage 1','Axial stage 2'}
    exposed={r['entity_id'] for f in data['excluded_features'] for r in f['source_refs']}
    assert 'face-30' not in exposed and 'face-16' not in exposed
    assert 'face-27' in exposed and 'face-29' in exposed
    assert check(cover,'coverage')['observed']['outside_volume_mm3']<1e-5
    local=Frame(p['installation_frame']).local(cq.Shape.importBrep(str(tmp_path/'manufacturing.brep')))
    assert local.BoundingBox().zmin>=-1e-5
    net=generate_net(cover)
    assert len(net['pieces'])==15 and net['foldback']['maximum_error_mm']<1e-5
    assert shape_hash(model.occurrences[0].shape)==before


def test_feature_scope_follows_occurrence_placement_instead_of_global_up():
    shape=cq.Shape.importBrep(str(ROOT/'fixtures/real-derived/b13/motor.brep')).rotate((0,0,0),(1,2,3),43).translate((100,-60,200))
    p,model,report=motor_scope(shape)
    cover=generate(p,model,'placed-motor')
    assert len(cover['feature_composite']['excluded_features'])==2
    assert sum(f['label'].startswith('Radial') for f in cover['feature_composite']['features'])==4
    assert check(cover,'coverage')['observed']['outside_volume_mm3']<1e-5


def test_mounting_plane_cannot_silently_clip_an_undeclared_protrusion():
    p,model,report=motor_scope()
    p['excluded_features']=[next(f['candidate_id'] for f in report['features'] if f['label']=='Axial stage 2')]
    with pytest.raises(BlanketError,match='installation_direction'):
        generate(p,model,'incomplete-scope')


def test_scope_rejects_foreign_model_features_and_an_empty_target():
    p,model,report=motor_scope()
    p['excluded_features']=['scope-'+'0'*32]
    with pytest.raises(BlanketError,match='unknown or foreign feature'):
        generate(p,model,'foreign-scope')
    with pytest.raises(BlanketError):
        analyze(model,{'id':'test'},{'target_instances':['missing'],'excluded_instances':[]})


def test_default_piece_cap_is_preserved_for_scope_planning():
    p,model,report=motor_scope();p['piece_limit']=10
    cover=generate(p,model,'scope-cap')
    assert cover['status']=='failed'
    assert cover['manufacturing_summary']['piece_limit']==10
    assert cover['manufacturing_summary']['pieces_per_layer']==15
