"""Start the native single-process service using the selected Python environment."""
import argparse,os,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--host',default=os.environ.get('THERMAL_BIND_ADDRESS','127.0.0.1'))
parser.add_argument('--port',type=int,default=int(os.environ.get('THERMAL_PORT','8790')))
args=parser.parse_args()
data=os.environ.get('THERMAL_DATA_DIR','')
if not data or not Path(data).is_absolute():parser.error('Set THERMAL_DATA_DIR to the absolute persistent project directory.')
os.environ.setdefault('THERMAL_SOLVER','comsol')
os.environ.setdefault('THERMAL_COMSOL_BIN','/usr/local/bin/comsol')
os.environ.setdefault('PYTHONPYCACHEPREFIX',str(Path(data)/'_pycache'))
os.environ['PYTHONPATH']=str(ROOT/'service')+(os.pathsep+os.environ['PYTHONPATH'] if os.environ.get('PYTHONPATH') else '')
Path(data).mkdir(parents=True,exist_ok=True)
os.environ.setdefault('TMPDIR',str(Path(data)/'_tmp'));Path(os.environ['TMPDIR']).mkdir(parents=True,exist_ok=True)
os.chdir(ROOT)
os.execv(sys.executable,[sys.executable,'-m','uvicorn','thermal_service.app:app','--host',args.host,'--port',str(args.port),'--workers','1'])
