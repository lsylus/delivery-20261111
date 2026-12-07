"""Package source and the matching built plugin from a standalone or parent Git repository."""
from pathlib import Path
import argparse,hashlib,json,shutil,subprocess,tarfile,zipfile
ROOT=Path(__file__).resolve().parents[1]
VERSION=json.loads((ROOT/'plugin/package.json').read_text())['version']
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output',type=Path,required=True)
parser.add_argument('--plugin',type=Path,required=True,help='The already built npm tgz, with matching version')
args=parser.parse_args();out=args.output.resolve();plugin=args.plugin.resolve()
if out==ROOT or not plugin.is_file():parser.error('Use a separate output directory and an existing plugin tgz.')
with tarfile.open(plugin) as package:
    record=json.load(package.extractfile('package/package.json'))
    if record['version']!=VERSION:parser.error('Plugin version does not match the source manifest.')
    names=package.getnames()
    if 'package/public/index.html' not in names:parser.error('Plugin does not contain the built workbench.')
    for dependency in ['@modelcontextprotocol/sdk','@deepseek-ai/schemastery']:
        if 'package/node_modules/'+dependency+'/package.json' not in names:parser.error('Offline runtime dependency missing: '+dependency)
paths=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z','--','.'],cwd=ROOT).decode().split('\0')
sources=[]
for name in sorted(set(paths)):
    if not name:continue
    file=ROOT/name;parts=Path(name).parts
    if not file.is_file() or file.is_symlink():continue
    if any(p in parts for p in ['node_modules','__pycache__','.git','.pytest_cache']):continue
    if parts[0] in ['runtime','dist','release'] or name.startswith('service/data/'):continue
    if file.suffix in ['.class','.mph','.pyc'] or file.name=='.env':continue
    sources.append(name)
if not sources:parser.error('No Git source files were found beneath the thermal project root.')
# Check source scope before creating any output. This also supports this monorepo.
assert 'service/thermal_service/comsol_native/ThermalAssembly.java' in sources
out.mkdir(parents=True,exist_ok=True)
def digest(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()
def archive(name,files,prefix):
    target=out/name
    with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
        for source in files:z.write(ROOT/source,prefix+source)
    with zipfile.ZipFile(target) as z:assert z.testzip() is None
    return target
archive(f'dsh-satellite-thermal-{VERSION}-source.zip',sources,'dsh-satellite-thermal/')
backend=sorted(set([p for p in sources if p.startswith('service/')]+['scripts/start-comsol-service.py','docs/COMSOL-5090.md','README.md','.env.example']))
archive(f'thermal-comsol-service-{VERSION}.zip',backend,'thermal-comsol-service/')
if plugin!=out/plugin.name:shutil.copy2(plugin,out/plugin.name)
manifest={'version':VERSION,'commit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),
          'files':[{'path':p,'sha256':digest(ROOT/p)} for p in sources]}
(out/'source-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
shutil.copy2(ROOT/'docs/COMSOL-5090.md',out/'COMSOL-5090.md')
(out/'INSTALL.md').write_text(f"# COMSOL thermal delivery {VERSION}\n\nUpdate the DSH plugin and the Python service together. Install COMSOL and the required license separately on the same Linux host. Preserve the persistent data directory when upgrading. Follow COMSOL-5090.md. This package does not change a running deployment automatically.\n")
files=sorted(p for p in out.iterdir() if p.is_file() and p.name!='SHA256SUMS')
(out/'SHA256SUMS').write_text(''.join(digest(p)+'  '+p.name+'\n' for p in files))
for line in (out/'SHA256SUMS').read_text().splitlines():
    expected,name=line.split('  ',1);assert digest(out/name)==expected
bundle=out.parent/(out.name+'.zip')
with zipfile.ZipFile(bundle,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for p in sorted(out.iterdir()):
        if p.is_file():z.write(p,out.name+'/'+p.name)
with zipfile.ZipFile(bundle) as z:assert z.testzip() is None
bundle.with_suffix('.zip.sha256').write_text(digest(bundle)+'  '+bundle.name+'\n')
print(json.dumps({'version':VERSION,'sourceFiles':len(sources),'bundle':str(bundle),'sha256':digest(bundle)},indent=2))
