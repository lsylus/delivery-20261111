"""Persistent local COMSOL jobs; the business service never blocks on a solve."""
from __future__ import annotations
import copy, hashlib, json, os, re, shutil, subprocess, sys, threading
from pathlib import Path
from .storage import DomainError, atomic_json, file_digest, now

TERMINAL={"completed","failed","cancelled"}
class ComsolAdapter:
    solver="comsol"
    def __init__(self, root, executable=None):
        self.root=Path(root).resolve();self.root.mkdir(parents=True,exist_ok=True)
        self.executable=str(Path(executable or os.environ.get("THERMAL_COMSOL_BIN") or shutil.which("comsol") or "/usr/local/bin/comsol").resolve())
        self.url="local-comsol";self.lock=threading.RLock()
        self.health_cache={"configured":True,"connected":False,"ready":False,"solver":"comsol","message":"正在检查本机 COMSOL。"}
    def health(self):
        available=Path(self.executable).is_file() and os.access(self.executable,os.X_OK)
        self.health_cache={"configured":True,"connected":available,"ready":available,"solver":"comsol",
          "message":"本机 COMSOL 执行端可用，任务将在独立进程中计算。" if available else "未找到本机 COMSOL 可执行程序；输入和队列已保留。",
          "capabilities":{"analysis":["steady-state"],"nativeProject":".mph","temperatureField":True,"persistentJobs":True}}
        return copy.deepcopy(self.health_cache)
    def directory(self,job):
        if not isinstance(job,str) or not re.fullmatch(r"comsol-[a-f0-9]{32}",job):raise ValueError("Invalid local COMSOL job")
        path=self.root/job
        if not path.is_dir():raise ValueError("COMSOL job not found")
        return path
    def submit(self,snapshot,geometry):
        from .comsol_inputs import validate
        validate(snapshot)
        data=json.dumps(snapshot,sort_keys=True,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode()
        if file_digest(geometry)!=snapshot["geometry"]["sha256"]:raise ValueError("Frozen STEP checksum differs")
        key=snapshot["run"]["id"]
        job="comsol-"+hashlib.sha256(key.encode()).hexdigest()[:32]
        input_hash=hashlib.sha256(data+b"\0"+snapshot["geometry"]["sha256"].encode()).hexdigest()
        with self.lock:
            folder=self.root/job
            if folder.exists():
                saved=json.loads((folder/"manifest.json").read_text())
                if saved["inputHash"]!=input_hash:raise ValueError("COMSOL idempotency input conflict")
                return self.poll(job)
            folder.mkdir(mode=0o700);(folder/"input").mkdir()
            (folder/"input/snapshot.json").write_bytes(data)
            shutil.copyfile(geometry,folder/"input/geometry.step")
            atomic_json(folder/"manifest.json",{"inputHash":input_hash,"snapshotSha256":file_digest(folder/"input/snapshot.json"),
                        "geometrySha256":file_digest(folder/"input/geometry.step"),"runId":key,"sourceInputHash":snapshot.get("inputHash")})
            atomic_json(folder/"state.json",{"id":job,"solver":"comsol","status":"preparing","stage":"preparing","progress":2,"message":"COMSOL 已接收冻结输入。","createdAt":now(),"artifacts":[]})
            env=dict(os.environ);service=str(Path(__file__).resolve().parents[1])
            env["PYTHONPATH"]=service+(os.pathsep+env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
            env["TMPDIR"]=str(folder);env["PYTHONPYCACHEPREFIX"]=str(self.root/"pycache")
            with (folder/"executor.log").open("ab") as log:
                proc=subprocess.Popen([sys.executable,"-m","thermal_service.comsol_executor",str(folder),self.executable],
                     cwd=folder,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
            stat=Path("/proc")/str(proc.pid)/"stat"
            atomic_json(folder/"process.json",{"pid":proc.pid,"start":stat.read_text().rsplit(")",1)[1].split()[19] if stat.exists() else None})
            return self.poll(job)
    def poll(self,job):
        folder=self.directory(job);state=json.loads((folder/"state.json").read_text())
        process=folder/"process.json"
        if state["status"] not in TERMINAL and process.exists():
            identity=json.loads(process.read_text());stat=Path("/proc")/str(identity["pid"])/"stat"
            alive=stat.exists() and stat.read_text().rsplit(")",1)[1].split()[19]==identity["start"] and stat.read_text().rsplit(")",1)[1].split()[0] not in {"Z","X"}
            if not alive:
                state.update(status="failed",stage="interrupted",message="COMSOL 执行进程已退出，未确认完成；冻结输入和原生文件保留，可新建计算重试。")
                atomic_json(folder/"state.json",state)
        return state
    def cancel(self,job):
        folder=self.directory(job);state=self.poll(job)
        if state["status"] not in TERMINAL:
            (folder/"cancel.request").touch()
            state=dict(state,status="cancel_requested",message="已向本机 COMSOL 请求停止，等待执行进程确认。")
        return state
    def download(self,job,name,path,max_size=1024**3):
        folder=self.directory(job)
        index=json.loads((folder/"artifact-index.json").read_text())
        if name not in index or Path(name).name!=name:raise ValueError("COMSOL artifact not registered")
        source=(folder/index[name]).resolve()
        if not source.is_relative_to(folder) or source.is_symlink() or source.stat().st_size>max_size:raise ValueError("Invalid COMSOL artifact")
        partial=path.with_suffix(path.suffix+".part")
        try:shutil.copyfile(source,partial);partial.replace(path)
        finally:partial.unlink(missing_ok=True)
