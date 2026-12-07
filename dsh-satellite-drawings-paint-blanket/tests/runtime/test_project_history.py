import json
import sqlite3
from pathlib import Path
from types import SimpleNamespace
import pytest
from thermal_drawings.api.host_auth import authorize_resource
from thermal_drawings.domain.errors import ServiceError
from thermal_drawings.storage.repository import Repository
from thermal_drawings.storage.project_history import create_plan, project_list

ROOT = Path(__file__).resolve().parents[2]


def imported_blanket(service):
    project = service.project('blanket')
    asset = service.call('POST', '/projects/'+project+'/assets', (ROOT/'fixtures/synthetic/simple-v1/cube.step').read_bytes(), who='blanket', expected=201, headers={'Content-Type':'application/step','X-Filename':'cube.step'})[1]
    run = service.wait(service.submit_import(project, asset, who='blanket'), 'blanket')
    assert run['state'] == 'succeeded', run
    return project, current(service, project)


def current(service, project):
    head = service.call('GET', '/projects/'+project, who='blanket')[1]['module_states']['blanket']
    return service.call('GET', '/projects/'+project+'/revisions/'+head, who='blanket')[1]


def test_history_is_account_scoped_readable_and_persistent(service):
    project, asset, revision, _ = service.imported()
    other = service.project('bob')
    history = service.call('GET', '/projects')[1]
    assert [p['id'] for p in history['projects']] == [project]
    saved = history['projects'][0]
    assert saved['filename'] == asset['filename'] and saved['revision'] == revision['id']
    assert saved['instance_count'] > 0 and 'owner_id' not in saved and 'storage' not in saved
    assert service.call('GET', '/projects', who='other_session')[1]['projects'] == history['projects']
    assert service.call('GET', '/projects', who='bob')[1]['projects'][0]['id'] == other
    service.stop(); service.start()
    assert service.call('GET', '/projects')[1]['projects'] == history['projects']
    with sqlite3.connect(service.data/'engineering.sqlite3') as c:
        c.execute('INSERT INTO host_project_access VALUES(?,?,0,0)', (project, 'alice'))
    assert service.call('GET', '/projects')[1]['projects'] == []


def test_component_plans_share_model_and_keep_independent_edits_after_restart(service):
    project, revision = imported_blanket(service)
    original = service.edit(project, revision, {'component':'motor'}, who='blanket')
    second = service.call('POST', '/projects/'+project+'/plans',
                          {'name':'设备二', 'expected_revision':original['id']}, who='blanket', expected=201)[1]
    fresh = current(service, project)
    assert fresh['parameters'] == {} and fresh['model_ref'] == original['model_ref']
    edited = service.edit(project, fresh, {'component':'device-two'}, who='blanket')
    plans = service.call('GET', '/projects/'+project+'/plans', who='blanket')[1]['plans']
    first = next(p for p in plans if not p['active'])
    assert first['revision'] == original['id']
    assert next(p for p in plans if p['active'])['revision'] == edited['id']
    service.call('POST', '/projects/'+project+'/plans/'+first['id']+'/activate',
                 {'expected_revision':edited['id']}, who='blanket')
    assert current(service, project)['parameters'] == {'component':'motor'}
    service.stop(); service.start()
    service.call('POST', '/projects/'+project+'/plans/'+second['id']+'/activate',
                 {'expected_revision':original['id']}, who='blanket')
    assert current(service, project)['parameters'] == {'component':'device-two'}
    with sqlite3.connect(service.data/'engineering.sqlite3') as c:
        assert c.execute('SELECT COUNT(*) FROM models WHERE project=?', (project,)).fetchone()[0] == 1
        assert c.execute('SELECT COUNT(*) FROM assets WHERE project=?', (project,)).fetchone()[0] == 1
        assert c.execute("SELECT COUNT(*) FROM runs WHERE project=? AND json_extract(body,'$.operation')='model.import'", (project,)).fetchone()[0] == 1


def test_plan_switch_restores_real_cover_and_unfolded_artifacts(service):
    project, revision = imported_blanket(service)
    model = service.call('GET', '/projects/'+project+'/models/'+revision['model_ref']['model_id'], who='blanket')[1]
    artifact = next(a for a in model['artifacts'] if a['relative_storage_path'].endswith('/mesh-map.json'))
    mapping = service.call('GET', '/artifacts/'+artifact['id'], who='blanket')[1]
    planes = [r['face_ref'] for r in mapping['faces'] if r['face_ref']['signature']['type']=='PLANE']
    bottom = min(planes, key=lambda r:r['signature']['centroid_mm'][2])
    params = json.loads((ROOT/'fixtures/contracts/blanket.json').read_text())
    params.update(model_ref=revision['model_ref'], target_instances=[bottom['instance_id']], installation_face=bottom,
                  installation_frame=dict(origin=bottom['signature']['centroid_mm'],x_axis=[1,0,0],y_axis=[0,1,0],z_axis=[0,0,1],units='mm',handedness='right'),
                  envelope_policy='feature_composite_v1', piece_limit=50)
    generated = service.operation(project, revision, 'blanket.generate', params, who='blanket')
    assert service.wait(generated['run_id'], 'blanket')['state'] == 'succeeded'
    revision = current(service, project)
    cover = service.call('GET', '/projects/'+project+'/blanket-result', who='blanket')[1]
    unfolded = service.operation(project, revision, 'blanket.unfold', {'result_id':cover['result_id'],'settings':{}}, who='blanket')
    assert service.wait(unfolded['run_id'], 'blanket')['state'] == 'succeeded'
    original = current(service, project)
    net = service.call('GET', '/projects/'+project+'/blanket-net', who='blanket')[1]
    service.call('POST', '/projects/'+project+'/plans', {'name':'另一部件','expected_revision':original['id']}, who='blanket', expected=201)
    fresh = current(service, project)
    assert service.call('GET', '/projects/'+project+'/blanket-result', who='blanket')[1] is None
    first = next(p for p in service.call('GET', '/projects/'+project+'/plans', who='blanket')[1]['plans'] if not p['active'])
    service.call('POST', '/projects/'+project+'/plans/'+first['id']+'/activate', {'expected_revision':fresh['id']}, who='blanket')
    restored = service.call('GET', '/projects/'+project+'/blanket-net', who='blanket')[1]
    assert restored['artifact']['id'] == net['artifact']['id']
    assert restored['net']['pieces'] == net['net']['pieces']


def test_plan_scope_revision_and_names_fail_without_changing_state(service):
    project, revision = imported_blanket(service)
    service.call('POST', '/projects/'+project+'/plans', {'name':'  ','expected_revision':revision['id']}, who='blanket', expected=422)
    second = service.call('POST', '/projects/'+project+'/plans', {'name':'方案二','expected_revision':revision['id']}, who='blanket', expected=201)[1]
    fresh = current(service, project)
    service.call('POST', '/projects/'+project+'/plans', {'name':'过期','expected_revision':revision['id']}, who='blanket', expected=409)
    service.call('POST', '/projects/'+project+'/plans/unknown/activate', {'expected_revision':fresh['id']}, who='blanket', expected=404)
    other = service.project('blanket')
    service.call('POST', '/projects/'+other+'/plans/'+second['id']+'/activate', {'expected_revision':'empty'}, who='blanket', expected=404)
    service.call('GET', '/projects/'+project+'/plans', who='bob', expected=404)


def test_busy_project_and_host_catalog_authorization(tmp_path):
    repo = Repository(tmp_path)
    alice = SimpleNamespace(owner='alice',session='session',module='blanket')
    p = repo.create(alice, '任务中的工程')
    repo.binding(alice, alice.session, dict(session_id=alice.session,module='blanket',project_id=p['id'],expected_revision='empty'))
    with repo.tx() as c:
        c.execute("INSERT INTO runs VALUES(?,?,?,?,?,?,NULL,NULL,NULL,?,?)",
                  ('run',p['id'],'blanket','key','digest','running','{}','{}'))
    with pytest.raises(ServiceError) as error:
        create_plan(repo,alice,p['id'],'方案二','empty')
    assert error.value.status == 409
    assert project_list(repo,alice)['projects'][0]['plan_count'] == 0
    authorize_resource(repo,alice,'GET','/api/v1/projects')


def test_paint_plans_restore_faces_parameters_and_real_artifacts_without_reimport(service):
    project = service.project()
    asset = service.call('POST', '/projects/'+project+'/assets',
                         (ROOT/'fixtures/synthetic/simple-v1/cube.step').read_bytes(),
                         expected=201, headers={'Content-Type':'application/step','X-Filename':'paint-cube.step'})[1]
    assert service.wait(service.submit_import(project, asset))['state'] == 'succeeded'

    def paint_revision():
        head = service.call('GET', '/projects/'+project)[1]['module_states']['paint']
        return service.call('GET', '/projects/'+project+'/revisions/'+head)[1]

    revision = paint_revision()
    model = service.call('GET', '/projects/'+project+'/models/'+revision['model_ref']['model_id'])[1]
    mapping_asset = next(a for a in model['artifacts'] if a['relative_storage_path'].endswith('/mesh-map.json'))
    mapping = service.call('GET', '/artifacts/'+mapping_asset['id'])[1]
    planes = [row['face_ref'] for row in mapping['faces'] if row['face_ref']['signature']['type']=='PLANE']
    top = max(planes, key=lambda r:r['signature']['centroid_mm'][2])
    side = max(planes, key=lambda r:r['signature']['centroid_mm'][0])

    def generate(ref, offset):
        previous = paint_revision()
        parameters = dict(schema_version=1, model_ref=previous['model_ref'], target_face_refs=[ref],
                          scope_boundary=None, contact_threshold_mm=.1, contact_comparison='lt',
                          contact_offset_mm=offset, hole_offset_mm=offset, boss_rule='protect',
                          boss_additional_offset_mm=offset, rib_rule='retain_paint', overrides=[], rule_version='paint-v1')
        edited = service.call('POST', '/projects/'+project+'/revisions',
                              dict(expected_revision=previous['id'], model_ref=previous['model_ref'],
                                   parameters=parameters, selection=[ref], overrides=[]), expected=201)[1]
        run = service.wait(service.operation(project, edited, 'paint.generate', parameters)['run_id'])
        assert run['state']=='succeeded', run
        result = service.call('GET', '/projects/'+project+'/paint-result')[1]
        assert result['paint']['drawing_document'] and result['paint']['status']=='passed'
        return paint_revision(), result

    original, first_result = generate(top, 3)
    second = service.call('POST', '/projects/'+project+'/plans',
                          {'name':'侧板喷涂','expected_revision':original['id']}, expected=201)[1]
    fresh = paint_revision()
    assert fresh['model_ref']==original['model_ref'] and fresh['selection']==[] and fresh['parameters']=={}
    assert service.call('GET', '/projects/'+project+'/paint-result')[1] is None
    edited, second_result = generate(side, 5)
    first = next(plan for plan in service.call('GET', '/projects/'+project+'/plans')[1]['plans'] if not plan['active'])

    service.stop(); service.start()
    service.call('POST', '/projects/'+project+'/plans/'+first['id']+'/activate', {'expected_revision':edited['id']})
    restored = paint_revision()
    result = service.call('GET', '/projects/'+project+'/paint-result')[1]
    assert restored['id']==original['id'] and restored['selection']==[top]
    assert restored['parameters']['contact_offset_mm']==3
    assert result==first_result

    service.call('POST', '/projects/'+project+'/plans/'+second['id']+'/activate', {'expected_revision':original['id']})
    assert paint_revision()['selection']==[side]
    assert paint_revision()['parameters']['contact_offset_mm']==5
    assert service.call('GET', '/projects/'+project+'/paint-result')[1]==second_result
    assert any(row['id']==project and row['filename']=='paint-cube.step' for row in service.call('GET', '/projects', who='other_session')[1]['projects'])
    service.bind(project, who='blanket')
    service.call('POST', '/projects/'+project+'/plans/'+second['id']+'/activate', {'expected_revision':'empty'}, who='blanket', expected=404)
    with sqlite3.connect(service.data/'engineering.sqlite3') as c:
        assert c.execute('SELECT COUNT(*) FROM models WHERE project=?',(project,)).fetchone()[0]==1
        assert c.execute('SELECT COUNT(*) FROM assets WHERE project=?',(project,)).fetchone()[0]==1
        assert c.execute("SELECT COUNT(*) FROM runs WHERE project=? AND json_extract(body,'$.operation')='model.import'",(project,)).fetchone()[0]==1
