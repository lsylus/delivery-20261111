"""Actual native-process cancellation, replay and adapter reconstruction checks."""
from pathlib import Path
import copy,json,sys,time
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/"service"))
from thermal_service.comsol_adapter import ComsolAdapter
snapshot=json.loads((ROOT/"runtime/native-checks/conduction/snapshot.json").read_text())
snapshot["run"]["id"]="lifecycle-"+str(time.time_ns())
source=ROOT/"runtime/native-checks/conduction/geometry/geometry.step"
root=ROOT/"runtime/lifecycle/jobs"
first=ComsolAdapter(root);job=first.submit(snapshot,source)
assert first.submit(snapshot,source)["id"]==job["id"]
folder=first.directory(job["id"]);deadline=time.monotonic()+120
while not (folder/"solver-process.json").exists() and time.monotonic()<deadline:
    state=first.poll(job["id"])
    if state["status"]=="failed":raise AssertionError(state)
    time.sleep(.2)
assert (folder/"solver-process.json").exists()
# A new adapter instance has no in-memory job table or Popen handle.
second=ComsolAdapter(root)
assert second.poll(job["id"])["id"]==job["id"]
assert second.submit(snapshot,source)["id"]==job["id"]
pid=json.loads((folder/"solver-process.json").read_text())["pid"]
second.cancel(job["id"])
deadline=time.monotonic()+30
while time.monotonic()<deadline:
    state=second.poll(job["id"])
    if state["status"] in {"cancelled","failed","completed"}:break
    time.sleep(.2)
assert state["status"]=="cancelled",state
stat=Path("/proc")/str(pid)/"stat"
assert not stat.exists() or stat.read_text().rsplit(")",1)[1].split()[0] in {"Z","X"}
report={"status":"passed","job_id":job["id"],"idempotent_replay":True,"adapter_reconstruction":True,"cancelled":True,"solver_process_stopped":True}
(ROOT/"runtime/lifecycle/summary.json").write_text(json.dumps(report,indent=2))
print(json.dumps(report))
