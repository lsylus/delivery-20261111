"""Restart only the isolated thermal preview during an actual COMSOL calculation."""
from pathlib import Path
import json,os,signal,subprocess,sys,time,urllib.error,urllib.request
ROOT=Path(__file__).resolve().parents[1]
preview=ROOT/"runtime/preview";out=ROOT/"runtime/restart-evidence";out.mkdir(exist_ok=True)
base=json.loads((preview/"ready.json").read_text())["origin"]
def api(method,path,value=None):
    body=None if value is None else json.dumps(value).encode()
    req=urllib.request.Request(base+"/api"+path,data=body,headers={"Content-Type":"application/json"},method=method)
    with urllib.request.urlopen(req,timeout=320) as response:return json.load(response)
def wait_for(check,seconds):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        result=check()
        if result:return result
        time.sleep(.2)
    raise TimeoutError("Restart acceptance check timed out")
project=api("POST","/projects/example")
for i,part in enumerate(project["components"]):
    part.update(material="aluminum",conductivity=167.,density=2700.,specificHeat=900.,emissivity=.8,absorptivity=.2,power=[0.,18.,8.][i])
project=api("PATCH","/projects/"+project["id"],{"revision":project["revision"],"name":"COMSOL · 计算中服务重启验证",
    "components":project["components"],"settings":dict(project["settings"],meshSizeMm=15.)})
run=api("POST","/projects/"+project["id"]+"/runs",{"revision":project["revision"]})
rid=run["id"];pid=project["id"]
jobroot=preview/"data/_comsol_jobs"
def find_job():
    for manifest in jobroot.glob("comsol-*/manifest.json"):
        if json.loads(manifest.read_text())["runId"]==rid:return manifest.parent
job=wait_for(find_job,60)
wait_for(lambda:(job/"solver-process.json").exists(),120)
executor=json.loads((job/"process.json").read_text());solver=json.loads((job/"solver-process.json").read_text())
assert json.loads((job/"state.json").read_text())["status"] not in {"completed","failed","cancelled"}
ready=json.loads((preview/"ready.json").read_text());launcher=ready["launcher_pid"]
proc=Path('/proc')/str(launcher)
assert str(ROOT/'scripts/preview_comsol.py').encode() in (proc/'cmdline').read_bytes()
assert (proc/'cwd').resolve()==ROOT
os.kill(launcher,signal.SIGTERM)
wait_for(lambda:not (preview/"ready.json").exists(),30)
# The native executor must remain independent of the restarted HTTP service.
stat=(Path('/proc')/str(executor["pid"])/'stat').read_text().rsplit(')',1)[1].split()
assert stat[19]==executor['start'] and stat[0] not in {'Z','X'}
env=dict(os.environ,PYTHONPATH=str(ROOT/'service'),PYTHONPYCACHEPREFIX=str(ROOT/'runtime/pycache'),TMPDIR=str(ROOT/'runtime'))
with (preview/'launcher.log').open('ab') as log:
    new=subprocess.Popen([sys.executable,str(ROOT/'scripts/preview_comsol.py')],cwd=ROOT,env=env,
        stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
wait_for(lambda:(preview/'ready.json').exists(),45)
def healthy():
    try:return api('GET','/health')['status']=='ok'
    except (OSError,urllib.error.URLError):return False
wait_for(healthy,30)
restored=api('GET','/projects/'+pid+'/runs/'+rid)
assert restored['inputHash']==run['inputHash']
assert json.loads((job/'process.json').read_text())==executor
assert json.loads((job/'solver-process.json').read_text())==solver
print('Restored the same run after isolated service restart; waiting for actual native result.',flush=True)
deadline=time.monotonic()+600
while restored['status'] not in {'completed','failed','cancelled'} and time.monotonic()<deadline:
    time.sleep(2);restored=api('GET','/projects/'+pid+'/runs/'+rid)
assert restored['status']=='completed',restored.get('message')
assert restored['result']['source']=='comsol'
assert restored['readback']['sourceInputHash']==restored['inputSnapshot']['inputHash']
assert any(a['name']=='solved.mph' for a in restored['artifacts'])
assert sum(json.loads(m.read_text())['runId']==rid for m in jobroot.glob('comsol-*/manifest.json'))==1
summary={'status':'passed','project_id':pid,'run_id':rid,'job_id':job.name,
    'same_executor_and_solver':True,'service_restarted_during_native_solve':True,'duplicate_job_count':0,
    'completed_after_restart':True,'solver':'comsol','native_mph_published':True,
    'scope':'HTTP service restart; does not claim solver process or machine checkpoint recovery'}
(out/'summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
(out/'run.json').write_text(json.dumps(restored,ensure_ascii=False,indent=2))
print(json.dumps(summary,ensure_ascii=False),flush=True)
