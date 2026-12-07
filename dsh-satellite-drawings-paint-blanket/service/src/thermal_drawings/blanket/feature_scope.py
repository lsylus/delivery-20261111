"""Version-bound feature candidates from native geometry, never semantic guesses."""
import copy
from ..domain.validation import fingerprint, validate
from .selection import BlanketError


def feature_key(model, occurrence, part):
    native={k:v for k,v in part.items() if k not in ('id','instance_id','support_face_ids','scope_id')}
    return 'scope-'+fingerprint(dict(model_ref=model.model_ref,instance_id=occurrence.id,native=native))[:32]


def feature_refs(occurrence, part):
    from .feature_cover import _primitive, _supported_by
    from .checks import boolean
    from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
    primitive=_primitive(part,1.)
    refs=[]
    for face,ref in zip(occurrence.shape.Faces(),occurrence.refs):
        if not _supported_by(face,primitive):continue
        common=boolean(BRepAlgoAPI_Common,face,primitive)
        if sum(f.Area() for f in common.Faces())>=face.Area()-max(1e-6,face.Area()*1e-8):
            refs.append(copy.deepcopy(ref))
    return refs or [copy.deepcopy(occurrence.refs[i]) for i in part['support']]


def feature_row(model, occurrence, part):
    from .feature_cover import _primitive
    shape=_primitive(part,1.);box=shape.BoundingBox()
    return dict(candidate_id=feature_key(model,occurrence,part),instance_id=occurrence.id,kind=part['kind'],label=part['label'],
                parameters={k:copy.deepcopy(v) for k,v in part.items() if k not in ('id','kind','label','support','instance_id','support_face_ids','scope_id')},
                bounds_mm=dict(minimum=[box.xmin,box.ymin,box.zmin],maximum=[box.xmax,box.ymax,box.zmax]),
                source_refs=feature_refs(occurrence,part))


def analyze(model, revision, parameters):
    from .feature_cover import recognize
    validate('blanket',parameters,'CoverageScopeInput')
    known={o.id:o for o in model.occurrences}
    targets=parameters['target_instances'];excluded=parameters['excluded_instances']
    if any(i not in known for i in targets+excluded):raise BlanketError('needs_reselection: unknown occurrence')
    selected=[known[i] for i in targets if i not in excluded]
    if not selected:raise BlanketError('feature_cover_requires_target_instances')
    if sum(len(o.shape.Faces()) for o in selected)>2000:raise BlanketError('feature_geometry_budget')
    rows=[]
    for occurrence in selected:
        if not occurrence.shape.isValid() or not occurrence.shape.Solids():raise BlanketError('feature_cover_requires_valid_solids')
        rows.extend(feature_row(model,occurrence,p) for p in recognize(occurrence.shape))
    if len(rows)>256:raise BlanketError('feature_primitive_budget')
    result=dict(schema_version=1,revision_id=revision['id'],model_ref=model.model_ref,
                target_instances=targets,excluded_instances=excluded,features=rows,
                guidance='几何特征不是独立 STEP 部件，也不代表必须露出。按用户要求决定保留或露出；安装侧另选真实平面。先核对功能与装配关系，不能仅因特征小就排除。')
    validate('blanket',result,'CoverageScopeReport')
    return result
