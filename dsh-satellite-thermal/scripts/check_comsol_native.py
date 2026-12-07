"""Native COMSOL checks; never uses synthetic temperatures."""
from pathlib import Path
import json,os,sys,time,copy
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"service"))
os.environ.setdefault("THERMAL_DATA_DIR",str(ROOT/"runtime/check-global-data"))
from thermal_service import geometry
from thermal_service.schema import new_project,normalize,standard
from thermal_service.comsol_adapter import ComsolAdapter
import cadquery as cq

output=ROOT/"runtime/native-checks";output.mkdir(parents=True,exist_ok=True)
kind=sys.argv[1] if len(sys.argv)>1 else "conduction"
folder=output/kind;folder.mkdir(exist_ok=True);(folder/"geometry").mkdir(exist_ok=True)
if kind in ("conduction","orbital"):
    source=folder/"conduction.step";cq.exporters.export(cq.Workplane("XY").box(100,20 if kind=="conduction" else 100,20 if kind=="conduction" else 100).translate((50,0,0)).val(),str(source))
    generated=geometry.import_geometry(source,folder/"geometry")
elif kind in ("contact","conductance"):
    source=folder/"two-blocks.step"
    cold=cq.Workplane("XY").box(50,20,20).translate((25,0,0)).val()
    hot=cq.Workplane("XY").box(50,20,20).translate((75,0,0)).val()
    cq.exporters.export(cq.Compound.makeCompound([cold,hot]),str(source))
    generated=geometry.import_geometry(source,folder/"geometry")
else:
    source,names=geometry.create_example(folder/"source");generated=geometry.import_geometry(source,folder/"geometry",names)
project=new_project("COMSOL native "+kind);project["geometry"]={"status":"ready","source":"step","sha256":generated["sha256"]}
project["components"]=generated["components"];project["links"]=generated["links"]
for component in project["components"]:
    component.update(material="explicit-test-material",conductivity=10. if kind in ("conduction","contact","conductance") else 167.,density=2700.,specificHeat=900.,emissivity=.8,absorptivity=.2,power=1. if kind=="conduction" else 0.)
if kind in ("conduction","contact","conductance"):
    component=project["components"][0];face=min(component["faces"],key=lambda f:f["center"][0])
    project["boundaries"]=[{"id":"fixed","name":"300 K sink","kind":"temperature","targets":[{"componentId":component["id"],"faceId":face["id"]}],"value":300.,"unit":"K"}]
    project["settings"]["meshSizeMm"]=5.
elif kind=="assembly":
    project["components"][1]["power"]=18.;project["components"][2]["power"]=8.
    project["boundaries"]=[{"id":"space","name":"space","kind":"space","targets":[{"componentId":c["id"]} for c in project["components"]],"value":3.,"unit":"K"}]
    project["settings"]["meshSizeMm"]=15.
if kind in ("contact","conductance"):
    project["components"][0]["power"]=0.;project["components"][1]["power"]=1.
    assert len(project["links"])==1
    if kind=="conductance":project["links"][0].update(kind="conductance",value=1.,unit="W/K")
if kind=="orbital":
    project["components"][0]["power"]=1.
    project["boundaries"]=[{"id":"space","name":"space","kind":"space","targets":[{"componentId":c["id"]} for c in project["components"]],"value":3.,"unit":"K"}]
    project["settings"]["meshSizeMm"]=12.
    project=normalize(project)
    project["cases"][0]["flux"]["+X"]=1100.
    project["cases"][0]["fluxComponents"]={"+X":{"direct":1000.,"albedo":0.,"ir":100.}}
project=normalize(project);snapshot=standard(project);snapshot["run"]={"id":"native-"+kind+"-"+str(time.time_ns()),"caseId":project["cases"][0]["id"],"revision":project["revision"]}
(folder/"snapshot.json").write_text(json.dumps(snapshot,ensure_ascii=False,indent=2))
adapter=ComsolAdapter(output/"jobs");state=adapter.submit(snapshot,generated["stepPath"])
print(json.dumps({"kind":kind,"job":state["id"],"state":state["status"]}),flush=True)
deadline=time.monotonic()+600
while state["status"] not in {"completed","failed","cancelled"} and time.monotonic()<deadline:
    time.sleep(1);state=adapter.poll(state["id"])
(folder/"state.json").write_text(json.dumps(state,ensure_ascii=False,indent=2))
if state["status"]!="completed":
    print(json.dumps({"kind":kind,"status":state["status"],"message":state.get("message"),"job":state["id"]},ensure_ascii=False),flush=True);raise SystemExit(1)
if kind=="conduction":
    stats=state["result"]["components"][0]
    assert abs(stats["minK"]-300)<.05,stats
    assert abs(stats["maxK"]-312.5)<.5,stats
    assert abs(stats["meanK"]-(300+25./3))<.5,stats
if kind in ("contact","conductance"):
    cold,hot=state["result"]["components"]
    jump=2.5 if kind=="contact" else 1.
    assert abs(cold["minK"]-300)<.05,cold
    assert abs(cold["maxK"]-312.5)<.1,cold
    assert abs(hot["minK"]-(312.5+jump))<.1,hot
    assert abs(hot["maxK"]-(318.75+jump))<.1,hot
if kind=="orbital":
    expected=(3.8/(.8*5.670374419e-8*.06)+3.**4)**.25
    actual=state["result"]["components"][0]["meanK"]
    assert abs(actual-expected)<2.,{"expected_K":expected,"actual_K":actual}
    surface=json.loads((adapter.directory(state["id"])/"surface_0.json").read_text())
    pts=surface["coordinates_m"];ts=surface["temperature_K"]
    hot=[t for point,t in zip(pts,ts) if abs(point[0]-.1)<1e-7]
    cold=[t for point,t in zip(pts,ts) if abs(point[0])<1e-7]
    assert sum(hot)/len(hot)>sum(cold)/len(cold), "Directional source heated the wrong X face"
assert any(a["name"]=="solved.mph" for a in state["artifacts"])
assert state["result"]["source"]=="comsol"
assert state["readback"]["sourceInputHash"]==snapshot["inputHash"]
assert len(state["result"]["components"])==len(project["components"])
print(json.dumps({"status":"passed","kind":kind,"result":state["result"],"job":state["id"]},ensure_ascii=False),flush=True)
