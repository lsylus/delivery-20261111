import copy,json,os,signal
from pathlib import Path
import pytest
from thermal_service.comsol_adapter import ComsolAdapter
from thermal_service.comsol_inputs import validate
from thermal_service.storage import DomainError,Store,atomic_json
from thermal_service.schema import new_project,normalize
from thermal_service.runs import queue_run,Scheduler

def snapshot():
    component={"id":"c1","stepIndex":1,"kind":"solid","conductivity":10.,"density":2700.,"specificHeat":900.,
       "volumeMm3":1000.,"boundsMm":[0,0,0,10,10,10],"power":1.,"emissivity":.8,"absorptivity":.2,"faces":[{"id":"f1"}]}
    return {"analysisType":"steady-state","components":[component],"links":[],"boundaries":[{"id":"b1","kind":"temperature","value":300.,"targets":[{"componentId":"c1","faceId":"f1"}]}],
        "cases":[{"id":"case","flux":{"+X":0.}}],"run":{"id":"run-test","caseId":"case"},"settings":{"meshSizeMm":2.,"initialTemperatureK":293.15}}

def test_supported_and_unmapped_physics_are_explicit():
    value=snapshot();assert validate(value)==value
    shell=copy.deepcopy(value);shell["components"][0]["kind"]="shell"
    with pytest.raises(DomainError,match="二维壳"):validate(shell)
    radiation=copy.deepcopy(value);radiation["links"]=[{"source":value["components"][0]["id"],"target":value["components"][0]["id"],"kind":"radiation","value":1.}]
    with pytest.raises(DomainError,match="辐射连接系数"):validate(radiation)

def test_spectral_source_requires_consistent_incident_components():
    value=snapshot();cid=value["components"][0]["id"];value["boundaries"]=[{"kind":"space","value":3.,"targets":[{"componentId":cid}]}]
    value["cases"][0]["flux"]={"+X":100.};value["cases"][0]["fluxComponents"]={"+X":{"direct":80.,"albedo":10.,"ir":10.}}
    assert validate(value)==value
    wrong=copy.deepcopy(value);wrong["cases"][0]["fluxComponents"]["+X"]["ir"]=30.
    with pytest.raises(DomainError,match="不一致"):validate(wrong)
    absorbed=copy.deepcopy(value);absorbed["cases"][0]["opticalCoefficientsApplied"]=True
    with pytest.raises(DomainError,match="重复吸收"):validate(absorbed)

def test_new_solver_does_not_reuse_or_reinterpret_old_nx_runs(tmp_path):
    store=Store(tmp_path);project=normalize(new_project("legacy"));value=snapshot()
    project.update(geometry={"status":"ready","sha256":"a"*64},components=value["components"],boundaries=value["boundaries"],cases=value["cases"])
    project=normalize(project);store.save(project)
    old=queue_run(store,project,project["cases"][0]["id"]);new=queue_run(store,project,project["cases"][0]["id"],"comsol")
    assert new["id"]!=old["id"] and new["solver"]=="comsol"
    assert queue_run(store,project,project["cases"][0]["id"],"comsol")["id"]==new["id"]

def test_interrupted_job_is_failed_but_terminal_evidence_remains(tmp_path):
    adapter=ComsolAdapter(tmp_path);job="comsol-"+"a"*32;folder=tmp_path/job;folder.mkdir()
    atomic_json(folder/"state.json",{"id":job,"status":"solving","stage":"solving","artifacts":[]})
    atomic_json(folder/"process.json",{"pid":999999999,"start":"0"})
    assert adapter.poll(job)["status"]=="failed"
    assert (folder/"state.json").is_file()
    atomic_json(folder/"state.json",{"id":job,"status":"completed","stage":"completed","artifacts":[]})
    assert adapter.poll(job)["status"]=="completed"

def test_artifacts_require_registered_relative_paths_and_size(tmp_path):
    adapter=ComsolAdapter(tmp_path/"jobs");job="comsol-"+"b"*32;folder=adapter.root/job;folder.mkdir()
    (folder/"solved.mph").write_bytes(b"native-evidence")
    atomic_json(folder/"artifact-index.json",{"solved.mph":"solved.mph","escape":"../../secret"})
    target=tmp_path/"copy.mph";adapter.download(job,"solved.mph",target);assert target.read_bytes()==b"native-evidence"
    with pytest.raises(ValueError):adapter.download(job,"escape",target)
    with pytest.raises(ValueError):adapter.download(job,"solved.mph",target,max_size=1)
    with pytest.raises(ValueError):adapter.directory("../other")
