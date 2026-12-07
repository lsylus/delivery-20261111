"""Validate the COMSOL physics contract before any native process is started."""
from __future__ import annotations
import math
from .storage import DomainError

def fail(code, message):
    raise DomainError(message, code, 422)

def finite(value, name, lower=0, strict=False):
    if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or (value<=lower if strict else value<lower):
        fail("comsol_invalid_input","COMSOL 输入无效："+name)
    return float(value)

def validate(snapshot):
    if snapshot.get("analysisType","steady-state")!="steady-state":fail("comsol_unsupported_analysis","当前 COMSOL 适配支持稳态传热；瞬态输入尚未映射。")
    parts=snapshot.get("components",[])
    if not parts or len(parts)>150:fail("comsol_geometry_budget","COMSOL 当前每次计算支持 1～150 个实体。")
    ids=set();indices=set();faces={}
    for part in parts:
        cid=part.get("id");idx=part.get("stepIndex")
        if not isinstance(cid,str) or cid in ids or not isinstance(idx,int) or idx<1 or idx in indices:fail("comsol_geometry_identity","组件身份或 STEP 序号无效。")
        ids.add(cid);indices.add(idx)
        if part.get("kind")!="solid":fail("comsol_unsupported_shell","当前 COMSOL 原生适配尚未映射二维壳；不会把壳静默替换为实体。请保留原输入并使用实体模型。")
        for field in ("conductivity","density","specificHeat","volumeMm3"):finite(part.get(field),cid+"."+field,strict=True)
        finite(part.get("power"),cid+".power")
        for field in ("emissivity","absorptivity"):
            if finite(part.get(field),field)>1:fail("comsol_invalid_optics","光学系数必须在 0～1 之间。")
        if len(part.get("boundsMm",[]))!=6:fail("comsol_geometry_identity","缺少实体的实际包围盒。")
        faces[cid]={f["id"]:f for f in part.get("faces",[])}
    if indices!=set(range(1,len(parts)+1)):fail("comsol_geometry_identity","STEP 实体序号必须完整，不能省略实体。")
    settings=snapshot.get("settings",{})
    finite(settings.get("meshSizeMm"),"meshSizeMm",strict=True)
    finite(settings.get("initialTemperatureK"),"initialTemperatureK",strict=True)
    cases=[c for c in snapshot.get("cases",[]) if c.get("id")==snapshot.get("run",{}).get("caseId")]
    if len(cases)!=1:fail("comsol_case_required","每次 COMSOL 计算必须有一个明确工况。")
    case=cases[0]
    for value in case.get("flux",{}).values():finite(value,"case.flux")
    if any(float(x)>0 for x in case.get("flux",{}).values()):
        if case.get("opticalCoefficientsApplied") or case.get("valueKind")=="absorbed":
            fail("comsol_absorbed_directional_flux","COMSOL 六向源使用入射热流；已乘吸收率的方向工况应改为明确面热流，不能重复吸收。")
        covered={t["componentId"] for bc in snapshot.get("boundaries",[]) if bc.get("kind")=="space" for t in bc.get("targets",[]) if not t.get("faceId")}
        if covered!=ids:
            fail("comsol_directional_radiation_scope","六向入射源需要为每个实体明确整件空间辐射边界；任意局部辐射范围尚未完成方向源映射。")
        for direction,spectral in case.get("fluxComponents",{}).items():
            if not isinstance(spectral,dict):fail("comsol_invalid_spectral_flux","光谱热流分量必须是对象。")
            values=[finite(spectral.get("direct",spectral.get("solar",0)),"solar"),finite(spectral.get("albedo",0),"albedo"),finite(spectral.get("ir",spectral.get("infrared",0)),"ir")]
            total=finite(case["flux"].get(direction,0),"flux")
            if abs(sum(values)-total)>max(1e-6,total*1e-6):fail("comsol_spectral_flux_mismatch","六向总热流与太阳、反照、红外分量之和不一致。")
    for link in snapshot.get("links",[]):
        if link.get("source") not in ids or link.get("target") not in ids:fail("comsol_selection_unresolved","热连接引用了范围外的组件。")
        if link.get("kind") not in ("contact","conductance"):fail("comsol_radiation_link_pending","显式辐射连接系数尚未映射；空间辐射边界使用 COMSOL 原生表面对表面辐射与遮挡计算。")
        finite(link.get("value"),"link.value",strict=True)
        for key,face_key in [("source","sourceFace"),("target","targetFace")]:
            if link.get(face_key) and link[face_key] not in faces[link[key]]:fail("comsol_selection_unresolved","热连接引用了未知表面。")
    sink=False
    for bc in snapshot.get("boundaries",[]):
        if bc.get("kind") not in ("space","temperature","heatflux"):fail("comsol_unsupported_boundary","COMSOL 边界类型尚未映射。")
        finite(bc.get("value"),"boundary.value")
        if bc["kind"] in ("space","temperature"):sink=True
        for target in bc.get("targets",[]):
            cid=target.get("componentId")
            if cid not in ids or target.get("faceId") and target["faceId"] not in faces[cid]:fail("comsol_selection_unresolved","边界引用了未知组件或表面。")
    if not sink:fail("comsol_sink_required","稳态计算需要至少一个定温或空间辐射边界。")
    return snapshot
