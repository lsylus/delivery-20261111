"""Actual HTTP to local persistent COMSOL execution and artifact publication."""
from pathlib import Path
import json,sys,time,urllib.request
ROOT=Path(__file__).resolve().parents[1]
base=json.loads((ROOT/"runtime/preview/ready.json").read_text())["origin"]
out=ROOT/"runtime/http-evidence";out.mkdir(exist_ok=True)
def api(method,path,value=None):
    data=None if value is None else json.dumps(value).encode()
    request=urllib.request.Request(base+"/api"+path,data=data,headers={"Content-Type":"application/json"},method=method)
    with urllib.request.urlopen(request,timeout=320) as response:return json.load(response)
project=api("POST","/projects/example")
parts=project["components"]
for i,part in enumerate(parts):
    part.update(material="aluminum",conductivity=167.,density=2700.,specificHeat=900.,emissivity=.8,absorptivity=.2,power=[0.,18.,8.][i])
project=api("PATCH","/projects/"+project["id"],{"revision":project["revision"],"name":"COMSOL · 舱板与双设备验证","components":parts,"settings":dict(project["settings"],meshSizeMm=15.)})
api("PUT","/sessions/thermal-preview/binding",{"projectId":project["id"],"selection":{}})
run=api("POST","/projects/"+project["id"]+"/runs",{"revision":project["revision"]})
assert run["solver"]=="comsol"
(out/"submitted.json").write_text(json.dumps({"project_id":project["id"],"run_id":run["id"]}))

deadline=time.monotonic()+600
while run["status"] not in {"completed","failed","cancelled"} and time.monotonic()<deadline:
    time.sleep(2);run=api("GET","/projects/"+project["id"]+"/runs/"+run["id"])
(out/"run.json").write_text(json.dumps(run,ensure_ascii=False,indent=2))
assert run["status"]=="completed",run.get("message")
assert run["result"]["source"]=="comsol" and len(run["result"]["components"])==3
assert any(x["name"]=="solved.mph" for x in run["artifacts"])
assert any(x["name"]=="temperature.glb" for x in run["artifacts"])
assert run["readback"]["sourceInputHash"]==run["inputSnapshot"]["inputHash"]
assert run["result"]["energyBalance"]["relativeResidual"]<.01
summary={"status":"passed","project_id":project["id"],"run_id":run["id"],"solver":run["solver"],
         "result":run["result"],"artifacts":[x["name"] for x in run["artifacts"]],"http_origin":base}
(out/"summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=2))
print(json.dumps(summary,ensure_ascii=False))
