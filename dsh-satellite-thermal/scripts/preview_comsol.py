"""Private loopback UI preview with its own persistent thermal data."""
from pathlib import Path
import argparse, json, mimetypes, os, secrets, signal, socket, subprocess, sys, time
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit,unquote
import httpx

ROOT=Path(__file__).resolve().parents[1]
def main():
    def stop(*args):raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,stop)
    parser=argparse.ArgumentParser();parser.add_argument("--port",type=int,default=18949);args=parser.parse_args()
    state=ROOT/"runtime/preview";state.mkdir(parents=True,exist_ok=True,mode=0o700)
    token_file=state/"private.json"
    if not token_file.exists():token_file.write_text(json.dumps({"token":secrets.token_urlsafe(32)}));token_file.chmod(0o600)
    token=json.loads(token_file.read_text())["token"];ready=state/"backend-ready.json";ready.unlink(missing_ok=True)
    env=dict(os.environ,PYTHONPATH=str(ROOT/"service"),THERMAL_SOLVER="comsol",THERMAL_DATA_DIR=str(state/"data"),THERMAL_SERVICE_TOKEN=token,
             PYTHONPYCACHEPREFIX=str(state/"pycache"),TMPDIR=str(state))
    code="import socket,json,uvicorn;from pathlib import Path;from thermal_service.app import app;s=socket.socket();s.bind(('127.0.0.1',0));s.listen(128);Path("+repr(str(ready))+").write_text(json.dumps({'port':s.getsockname()[1]}));uvicorn.Server(uvicorn.Config(app,log_level='warning',access_log=False,proxy_headers=False)).run(sockets=[s])"
    log=(state/"backend.log").open("ab")
    backend=subprocess.Popen([sys.executable,"-c",code],cwd=ROOT,env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
    try:
        for _ in range(300):
            if backend.poll() is not None:raise RuntimeError("Preview backend exited")
            if ready.exists():break
            time.sleep(.1)
        service="http://127.0.0.1:"+str(json.loads(ready.read_text())["port"]);web=ROOT/"web/dist"
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args):pass
            def request(self):
                path=urlsplit(self.path).path
                if path.startswith("/api/"):
                    size=int(self.headers.get("Content-Length","0"))
                    if size>256*1024*1024:self.send_error(413);return
                    headers={"Authorization":"Bearer "+token}
                    if self.headers.get("Content-Type"):headers["Content-Type"]=self.headers["Content-Type"]
                    with httpx.Client(timeout=320,trust_env=False) as client:
                        response=client.request(self.command,service+self.path,headers=headers,content=self.rfile.read(size) if size else None)
                    data=response.content;status=response.status_code;ctype=response.headers.get("Content-Type","application/octet-stream");disposition=response.headers.get("Content-Disposition")
                else:
                    relative=unquote(path).removeprefix("/satellite-thermal").lstrip("/")
                    target=(web/relative).resolve()
                    if not target.is_relative_to(web.resolve()):self.send_error(404);return
                    if not target.is_file():target=web/"index.html"
                    data=target.read_bytes();status=200;ctype=mimetypes.guess_type(target)[0] or "application/octet-stream";disposition=None
                self.send_response(status);self.send_header("Content-Type",ctype);self.send_header("Content-Length",str(len(data)));self.send_header("Cache-Control","no-store")
                if disposition:self.send_header("Content-Disposition",disposition)
                self.end_headers();self.wfile.write(data)
            do_GET=request;do_POST=request;do_PATCH=request;do_PUT=request
        server=ThreadingHTTPServer(("127.0.0.1",args.port),Handler)
        atomic={"origin":"http://127.0.0.1:"+str(args.port),"backend_port":json.loads(ready.read_text())["port"],"backend_pid":backend.pid,"launcher_pid":os.getpid()}
        (state/"ready.json").write_text(json.dumps(atomic))
        print(json.dumps(atomic),flush=True)
        server.serve_forever()
    finally:
        backend.terminate()
        try:backend.wait(timeout=15)
        except subprocess.TimeoutExpired:backend.kill();backend.wait()
        log.close();(state/"ready.json").unlink(missing_ok=True)
if __name__=="__main__":main()
