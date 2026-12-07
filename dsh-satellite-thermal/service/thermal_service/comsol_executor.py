"""One frozen native COMSOL job per independent process."""
from __future__ import annotations
import csv, hashlib, json, math, os, shutil, signal, struct, subprocess, sys, time, traceback
from pathlib import Path
from .storage import atomic_json, file_digest, now
from .comsol_inputs import validate

def update(folder, **values):
    path=folder/"state.json";state=json.loads(path.read_text());state.update(values,updatedAt=now());atomic_json(path,state)

def property_text(values):
    def escape(value):
        text=str(value).replace("\\","\\\\").replace("\n","\\n").replace("\r","\\r")
        return text.encode("ascii","backslashreplace").decode().replace("\\U0000","\\u")
    return "".join(str(k)+"="+escape(v)+"\n" for k,v in values.items())

def prepare(folder, snapshot):
    import cadquery as cq
    validate(snapshot)
    shape=cq.importers.importStep(str(folder/"input/geometry.step")).val()
    solids=shape.Solids()
    parts=sorted(snapshot["components"],key=lambda x:x["stepIndex"])
    if len(solids)!=len(parts):raise ValueError("Imported STEP solid count differs from frozen snapshot")
    properties={"workdir":str(folder),"body.count":len(parts),"initial_K":snapshot["settings"]["initialTemperatureK"],
                "mesh_m":snapshot["settings"]["meshSizeMm"]*1e-3,"geometry.tolerance_m":5e-6}
    source_faces=[];face_indices={};component_indices={};total_volume=0
    for b,part in enumerate(parts):
        solid=solids[part["stepIndex"]-1];box=solid.BoundingBox()
        actual=[box.xmin,box.ymin,box.zmin,box.xmax,box.ymax,box.zmax]
        if not solid.isValid() or max(abs(a-c) for a,c in zip(actual,part["boundsMm"]))>1e-4 or abs(solid.Volume()/part["volumeMm3"]-1)>1e-6:
            raise ValueError("STEP body identity differs from frozen metadata: "+part["id"])
        cq.exporters.export(solid,str(folder/("body_"+str(b)+".step")))
        prefix="body."+str(b)+"."
        properties.update({prefix+"id":part["id"],prefix+"box":",".join(str(actual[i]*1e-3) for i in [0,3,1,4,2,5]),
         prefix+"volume_m3":solid.Volume()*1e-9,prefix+"k":part["conductivity"],prefix+"rho":part["density"],
         prefix+"cp":part["specificHeat"],prefix+"power":part["power"]})
        total_volume+=solid.Volume()*1e-9;indices=[]
        for face in part["faces"]:
            index=len(source_faces);key=(part["id"],face["id"]);face_indices[key]=index;indices.append(index);source_faces.append(face)
            prefix="face."+str(index)+"."
            properties.update({prefix+"id":part["id"]+"|"+face["id"],prefix+"body":b,
                prefix+"box":",".join(str(face["boundsMm"][i]*1e-3) for i in [0,3,1,4,2,5]),prefix+"area_m2":face["areaMm2"]*1e-6,
                prefix+"planar":str(face["geometryType"]=="PLANE").lower(),prefix+"emissivity":face.get("emissivity",part["emissivity"]),prefix+"absorptivity":face.get("absorptivity",part["absorptivity"])})
        component_indices[part["id"]]=indices
    if total_volume/properties["mesh_m"]**3>2_000_000:raise ValueError("Requested COMSOL mesh exceeds the current execution budget")
    selected_case=next(c for c in snapshot["cases"] if c["id"]==snapshot["run"]["caseId"])
    directions=[]
    for axis in ["+X","-X","+Y","-Y","+Z","-Z"]:
        total=selected_case["flux"].get(axis,0)
        if total<=0:continue
        bands=selected_case.get("fluxComponents",{}).get(axis,{})
        solar=bands.get("direct",bands.get("solar",total))+bands.get("albedo",0) if bands else total
        infrared=bands.get("ir",bands.get("infrared",0)) if bands else 0
        vector=[0,0,0];vector["XYZ".index(axis[1])]=-1 if axis[0]=="+" else 1
        index=len(directions);directions.append(axis)
        properties.update({"source."+str(index)+".direction":",".join(map(str,vector)),"source."+str(index)+".solar":solar,
                           "source."+str(index)+".ir":infrared,"source."+str(index)+".axis":axis})
    properties["source.count"]=len(directions)
    properties["face.count"]=len(source_faces)
    def targets(cid,fid=None):
        return [face_indices[(cid,fid)]] if fid else component_indices[cid]
    properties["boundary.count"]=len(snapshot.get("boundaries",[]))
    for i,bc in enumerate(snapshot.get("boundaries",[])):
        indices=sorted({f for t in bc["targets"] for f in targets(t["componentId"],t.get("faceId"))})
        properties.update({"bc."+str(i)+"."+key:value for key,value in {
            "id":bc["id"],"kind":bc["kind"],"value":bc["value"],"faces":",".join(map(str,indices))}.items()})
    properties["link.count"]=len(snapshot.get("links",[]))
    for i,link in enumerate(snapshot.get("links",[])):
        properties.update({"link."+str(i)+"."+key:value for key,value in {
            "id":link["id"],"kind":link["kind"],"value":link["value"],
            "source":",".join(map(str,targets(link["source"],link.get("sourceFace")))),
            "target":",".join(map(str,targets(link["target"],link.get("targetFace"))))}.items()})
    (folder/"job.properties").write_text(property_text(properties),encoding="ascii")
    atomic_json(folder/"source-mapping.json",{"components":[{"id":x["id"],"stepIndex":x["stepIndex"]} for x in parts],
                  "sourceSha256":snapshot["geometry"]["sha256"],"exportedBodySha256":[file_digest(folder/("body_"+str(i)+".step")) for i in range(len(parts))]})
    return parts

def glb(folder,parts):
    surfaces=[];all_temperatures=[]
    for i,part in enumerate(parts):
        surface=json.loads((folder/("surface_"+str(i)+".json")).read_text())
        points=surface["coordinates_m"];temperatures=surface["temperature_K"];rows=surface["elements_by_node"]
        if not points or len(points)!=len(temperatures) or len(rows)!=3 or not all(len(row)==len(rows[0]) for row in rows):
            raise ValueError("Incomplete native COMSOL boundary field")
        if not all(len(point)==3 and all(math.isfinite(x) for x in point) for point in points) or not all(math.isfinite(x) and x>0 for x in temperatures):
            raise ValueError("Invalid native COMSOL temperature field")
        indices=[rows[j][i] for i in range(len(rows[0])) for j in range(3)]
        if not indices or min(indices)<0 or max(indices)>=len(points):raise ValueError("Invalid native COMSOL triangle connectivity")
        surfaces.append((part,points,temperatures,indices));all_temperatures.extend(temperatures)
    low,high=min(all_temperatures),max(all_temperatures)
    if high-low<1e-7:low=high=(low+high)/2
    blob=bytearray();views=[];accessors=[];meshes=[];nodes=[]
    def add(data,fmt,count,type_,target,min_=None,max_=None):
        while len(blob)%4:blob.append(0)
        raw=struct.pack("<"+str(len(data))+fmt,*data);view=len(views);views.append({"buffer":0,"byteOffset":len(blob),"byteLength":len(raw),"target":target});blob.extend(raw)
        accessor={"bufferView":view,"componentType":5126 if fmt=="f" else 5125,"count":count,"type":type_}
        if min_ is not None:accessor.update(min=min_,max=max_)
        accessors.append(accessor);return len(accessors)-1
    for index,(part,points,temperatures,indices) in enumerate(surfaces):
        coordinates=[[v*1000 for v in point] for point in points]
        position=add([v for point in coordinates for v in point],"f",len(coordinates),"VEC3",34962,
                     [min(v[j] for v in coordinates) for j in range(3)],[max(v[j] for v in coordinates) for j in range(3)])
        colors=[]
        for temperature in temperatures:
            ratio=(temperature-low)/(high-low) if high>low else 0.
            colors.extend([ratio,.15,1-ratio])
        color=add(colors,"f",len(coordinates),"VEC3",34962);triangles=add(indices,"I",len(indices),"SCALAR",34963)
        meshes.append({"name":part["name"],"primitives":[{"attributes":{"POSITION":position,"COLOR_0":color},"indices":triangles,"mode":4,"material":0}],"extras":{"componentId":part["id"],"source":"comsol"}})
        nodes.append({"name":part["name"],"mesh":index,"extras":{"componentId":part["id"],"source":"comsol","units":"mm"}})
    document={"asset":{"version":"2.0","generator":"thermal-comsol-native"},"scene":0,"scenes":[{"nodes":list(range(len(nodes)))}],
      "nodes":nodes,"meshes":meshes,"materials":[{"extensions":{"KHR_materials_unlit":{}},"doubleSided":True}],"extensionsUsed":["KHR_materials_unlit"],
      "buffers":[{"byteLength":len(blob)}],"bufferViews":views,"accessors":accessors}
    text=json.dumps(document,separators=(",",":")).encode();text+=b" "*((-len(text))%4);blob.extend(b"\0"*((-len(blob))%4))
    (folder/"temperature.glb").write_bytes(struct.pack("<4sII",b"glTF",2,12+8+len(text)+8+len(blob))+struct.pack("<I4s",len(text),b"JSON")+text+struct.pack("<I4s",len(blob),b"BIN\0")+blob)
    return [low,high]

def finish(folder,snapshot,parts):
    metrics={r["metric"]:float(r["value"]) for r in csv.DictReader((folder/"metrics.csv").open())}
    if not all(math.isfinite(x) for x in metrics.values()):raise ValueError("Non-finite COMSOL metrics")
    temperature_range=glb(folder,parts);stats=[]
    for index,part in enumerate(parts):
        row={"id":part["id"],**{key:metrics["body."+str(index)+"."+metric] for key,metric in [("minK","min_K"),("maxK","max_K"),("meanK","mean_K")]}}
        if not 0<row["minK"]<=row["meanK"]+1e-8 or row["meanK"]>row["maxK"]+1e-8:raise ValueError("Invalid COMSOL component statistics")
        stats.append(row)
    power=metrics["total_power_W"];incoming=power;outgoing=metrics["total_net_outward_W"]
    balance={"status":"available","sourceArtifact":"metrics.csv","method":"native_COMSOL_sum_of_domain_boundary_temperature_gradients",
             "boundaryConvention":"Net outward gradient flux summed over all original domains; includes signed radiative/source flux and paired-contact cancellation; a mesh-dependent numerical balance estimate.",
             "inputComponentPowerW":power,"heatLoadIntoElementsW":incoming,"heatFlowIntoSinksW":outgoing,
             "residualW":incoming-outgoing,"absoluteResidualW":abs(incoming-outgoing),
             "relativeResidual":abs(incoming-outgoing)/max(abs(incoming),abs(outgoing)) if max(abs(incoming),abs(outgoing))>1e-12 else None,
             "normalizationPowerW":max(abs(incoming),abs(outgoing)),
             "input_power_W":power,"solver_heat_load_W":incoming,"net_boundary_heat_loss_W":outgoing,
             "residual_W":incoming-outgoing,"relative_residual":abs(incoming-outgoing)/max(abs(incoming),abs(outgoing)) if max(abs(incoming),abs(outgoing))>1e-12 else None}
    version=(folder/"version.txt").read_text()
    result={"source":"comsol","solver":"comsol","solverVersion":version,"components":stats,"energyBalance":balance,
            "meshArtifact":"temperature.glb","temperatureRangeK":temperature_range,
            "temperatureColorMap":{"interpolation":"linear-rgb","stops":[[0,[0,.15,1]],[1,[1,.15,0]]]}}
    domains=list(csv.DictReader((folder/"domain_readback.csv").open()))
    by_id={part["id"]:part for part in parts}
    domains=[dict(row,componentId=row["component_id"],name=by_id[row["component_id"]]["name"]) for row in domains]
    faces=list(csv.DictReader((folder/"face_readback.csv").open()))
    conditions=list(csv.DictReader((folder/"conditions_readback.csv").open()))
    readback={"source":"comsol","solverVersion":version,"sourceInputHash":snapshot["inputHash"],"kernelSourceSha256":file_digest(folder/"ThermalAssembly.java"),
              "geometrySha256":snapshot["geometry"]["sha256"],"components":domains,"conditions":conditions,
              "sourceFaceMappings":faces,"meshArtifact":"temperature.glb","meshElements":metrics["mesh_elements"],
              "nativeProject":"solved.mph","actualPhysicsPropertiesArtifact":"native-readback.properties","radiationMethod":"COMSOL surface-to-surface view factors; coincident contact surfaces excluded"}
    atomic_json(folder/"result.json",result);atomic_json(folder/"readback.json",readback)
    names=["solved.mph","configured.mph","temperature.glb","temperature.csv","result.json","readback.json","metrics.csv",
           "domain_readback.csv","face_readback.csv","conditions_readback.csv","native-readback.properties","source-mapping.json","batch.log","console.log","version.txt","command.json","exit.json"]
    artifacts=[];index={}
    for name in names:
        path=folder/name
        if path.is_file():
            artifacts.append({"name":name,"size":path.stat().st_size,"sha256":file_digest(path)});index[name]=name
    atomic_json(folder/"artifact-index.json",index)
    update(folder,status="completed",stage="completed",progress=100,message="COMSOL 原生稳态求解及温度场导出完成，工程结果待复核。",
           result=result,readback=readback,artifacts=artifacts)

def execute(folder,executable):
    snapshot=json.loads((folder/"input/snapshot.json").read_text());manifest=json.loads((folder/"manifest.json").read_text())
    if file_digest(folder/"input/snapshot.json")!=manifest["snapshotSha256"] or file_digest(folder/"input/geometry.step")!=manifest["geometrySha256"]:
        raise ValueError("Frozen COMSOL job inputs changed")
    update(folder,stage="modeling",status="modeling",progress=10,message="正在核对真实 STEP 实体与材料、功耗和边界范围。")
    parts=prepare(folder,snapshot)
    source=Path(__file__).with_name("comsol_native")/"ThermalAssembly.java"
    shutil.copyfile(source,folder/source.name)
    compile=subprocess.run([executable,"compile",str(folder/source.name)],cwd=folder,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=90)
    (folder/"compile.log").write_text(compile.stdout)
    if compile.returncode or not (folder/"ThermalAssembly.class").is_file():raise ValueError("COMSOL native Java compilation failed")
    for name in ["prefs","tmp","recovery","configuration","data"]:(folder/name).mkdir()
    (folder/"prefs/comsol.prefs").write_text("security.external.filepermission=full\nsecurity.external.netpermission=off\nsecurity.external.runtimepermission=off\n")
    timeout=int(os.environ.get("THERMAL_COMSOL_TIMEOUT_S","900"));threads=int(os.environ.get("THERMAL_COMSOL_THREADS","2"))
    command=[executable,"-np",str(threads),"-prefsdir",str(folder/"prefs"),"-tmpdir",str(folder/"tmp"),"-recoverydir",str(folder/"recovery"),
             "-configuration",str(folder/"configuration"),"-data",str(folder/"data"),"batch","-inputfile",str(folder/"ThermalAssembly.class"),
             "-outputfile",str(folder/"driver.mph"),"-batchlog",str(folder/"batch.log")]
    atomic_json(folder/"command.json",command)
    started=time.monotonic();reason=None
    with (folder/"console.log").open("w") as log:
        proc=subprocess.Popen(command,cwd=folder,stdout=log,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL,start_new_session=True,
                              env=dict(os.environ,OMP_NUM_THREADS=str(threads),OPENBLAS_NUM_THREADS=str(threads)))
        atomic_json(folder/"solver-process.json",{"pid":proc.pid})
        stage=None
        while proc.poll() is None:
            if (folder/"cancel.request").exists():reason="cancelled"
            elif time.monotonic()-started>timeout:reason="timeout"
            if reason:
                try:os.killpg(proc.pid,signal.SIGTERM)
                except ProcessLookupError:pass
                try:proc.wait(timeout=5)
                except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait()
                break
            next_stage="solving" if (folder/"configured.mph").exists() else "modeling"
            if stage!=next_stage:
                stage=next_stage;update(folder,status=stage,stage=stage,progress=65 if stage=="solving" else 25,message="COMSOL 正在求解原生有限元模型。" if stage=="solving" else "COMSOL 正在导入装配、建立实际热边界并划分网格。")
            time.sleep(.3)
    atomic_json(folder/"exit.json",{"code":proc.returncode,"reason":reason,"elapsedS":time.monotonic()-started,"completionFlag":(folder/"completed.flag").exists()})
    if reason=="cancelled":update(folder,status="cancelled",stage="cancelled",message="本次 COMSOL 进程已确认停止。");return
    if reason:raise ValueError("COMSOL solve exceeded execution timeout; frozen inputs retained")
    if proc.returncode or not (folder/"completed.flag").exists():
        text=(folder/"batch.log").read_text(errors="replace") if (folder/"batch.log").exists() else ""
        raise ValueError("COMSOL 原生求解未完成："+text[-1800:])
    update(folder,status="extracting",stage="extracting",progress=90,message="正在回读 COMSOL 原生温度、网格与工程文件。")
    finish(folder,snapshot,parts)

if __name__=="__main__":
    directory=Path(sys.argv[1]).resolve()
    try:execute(directory,sys.argv[2])
    except Exception as error:
        traceback.print_exc()
        index={};artifacts=[]
        for name in ["compile.log","batch.log","console.log","executor.log","exit.json","configured.mph","native-readback.properties","source-mapping.json"]:
            path=directory/name
            if path.is_file():
                index[name]=name;artifacts.append({"name":name,"size":path.stat().st_size,"sha256":file_digest(path)})
        atomic_json(directory/"artifact-index.json",index)
        update(directory,status="failed",stage="failed",message=str(error)[:2500],error={"code":"comsol_execution_failed","detail":str(error)[:2500]},artifacts=artifacts)
