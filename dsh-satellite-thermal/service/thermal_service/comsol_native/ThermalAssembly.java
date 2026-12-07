import com.comsol.model.*;
import com.comsol.model.util.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;

/** Native COMSOL finite-element steady heat transfer on frozen STEP bodies. */
public class ThermalAssembly {
 static Model m; static GeomSequence g; static Properties p=new Properties();
 static List<int[]> domains=new ArrayList<>(),bodyFaces=new ArrayList<>(),faces=new ArrayList<>();
 static double[][] boxes; static double[] areas; static int[] owner; static Set<Integer> hidden=new HashSet<>();
 static String v(String key){String x=p.getProperty(key);if(x==null)throw new IllegalArgumentException("MISSING "+key);return x;}
 static int i(String key){return Integer.parseInt(v(key));}
 static double n(String key){double x=Double.parseDouble(v(key));if(!Double.isFinite(x))throw new IllegalArgumentException("NONFINITE "+key);return x;}
 static int[] nums(String value){return value.isEmpty()?new int[0]:Arrays.stream(value.split(",")).mapToInt(Integer::parseInt).toArray();}
 static double[] vec(String value){return Arrays.stream(value.split(",")).mapToDouble(Double::parseDouble).toArray();}
 static int[] array(Collection<Integer> x){return x.stream().mapToInt(Integer::intValue).sorted().toArray();}
 static String csv(int[] x){return Arrays.toString(x).replace("[","").replace("]","").replace(" ","").replace(",",";");}
 static void selection(String tag,int dim,int[] ids){m.component("c").selection().create(tag,"Explicit");m.component("c").selection(tag).geom("g",dim);m.component("c").selection(tag).set(ids);}
 static void coupling(String tag,String type,int dim,int[] ids){m.component("c").cpl().create(tag,type);m.component("c").cpl(tag).selection().geom("g",dim);m.component("c").cpl(tag).selection().set(ids);}
 static int[] unionFaces(String indices){Set<Integer> out=new HashSet<>();for(int f:nums(indices))for(int id:faces.get(f))out.add(id);return array(out);}
 static int[] withoutHidden(int[] ids){return Arrays.stream(ids).filter(x->!hidden.contains(x)).toArray();}
 static boolean sameBox(double[] a,double[] b,double tol){for(int j=0;j<6;j++)if(Math.abs(a[j]-b[j])>tol)return false;return true;}
 static boolean contained(double[] a,double[] b,double tol){for(int j=0;j<6;j+=2)if(a[j]<b[j]-tol||a[j+1]>b[j+1]+tol)return false;return true;}
 static double measure(int dim,int[] ids){g.measureFinal().selection().geom("g",dim);g.measureFinal().selection().set(ids);return dim==3?g.measureFinal().getVolume():g.measureFinal().getArea();}
 static double[] bounds(int dim,int[] ids){g.measureFinal().selection().geom("g",dim);g.measureFinal().selection().set(ids);return g.measureFinal().getBoundingBox();}
 static double eval(String expression){if(Arrays.asList(m.result().numerical().tags()).contains("ev"))m.result().numerical().remove("ev");m.result().numerical().create("ev","EvalGlobal");m.result().numerical("ev").set("expr",new String[]{expression});return m.result().numerical("ev").getReal()[0][0];}
 static String quoted(String x){return "\""+x.replace("\"","\"\"")+"\"";}
 static void metric(PrintWriter out,String name,double value){if(!Double.isFinite(value))throw new IllegalStateException("NONFINITE "+name);out.println(name+","+value);}
 static void surface(int index)throws Exception{
  String tag="surface"+index;m.result().numerical().create(tag,"Eval");m.result().numerical(tag).selection().geom("g",2);m.result().numerical(tag).selection().set(bodyFaces.get(index));m.result().numerical(tag).set("expr",new String[]{"T"});
  double[][] xyz=m.result().numerical(tag).getCoordinates();double[] temperature=m.result().numerical(tag).getData()[0][0];int[][] el=m.result().numerical(tag).getElements();
  try(PrintWriter out=new PrintWriter("surface_"+index+".json")){
   out.print("{\"coordinates_m\":[");for(int j=0;j<temperature.length;j++){if(j>0)out.print(",");out.print("["+xyz[0][j]+","+xyz[1][j]+","+xyz[2][j]+"]");}
   out.print("],\"temperature_K\":"+Arrays.toString(temperature)+",\"elements_by_node\":[");
   for(int j=0;j<el.length;j++){if(j>0)out.print(",");out.print(Arrays.toString(el[j]));}out.println("]}");
  }
 }
 public static void main(String[] args)throws Exception{
  try(InputStream in=new FileInputStream("job.properties")){p.load(in);}
  ModelUtil.showProgress(true);m=ModelUtil.create("Thermal");m.modelPath(v("workdir"));m.component().create("c",true);
  m.component("c").geom().create("g",3);g=m.component("c").geom("g");g.lengthUnit("m");
  int count=i("body.count");
  for(int b=0;b<count;b++){String tag="imp"+b;g.create(tag,"Import");g.feature(tag).set("filename",v("workdir")+"/body_"+b+".step");g.feature(tag).set("selresult",true);}
  g.feature("fin").set("action","assembly");g.feature("fin").set("createpairs",false);g.feature("fin").set("imprint",true);g.run();
  if(g.getNDomains()!=count)throw new IllegalStateException("DOMAIN_COUNT_MISMATCH "+g.getNDomains()+" expected "+count);
  double tol=n("geometry.tolerance_m");int[][] adjacency=g.getUpDown();int nb=g.getNBoundaries();boxes=new double[nb][];areas=new double[nb];owner=new int[nb];Arrays.fill(owner,-1);
  try(PrintWriter out=new PrintWriter("domain_readback.csv")){
   out.println("component_id,domains,volume_m3,xmin,xmax,ymin,ymax,zmin,zmax,conductivity_W_mK,power_W");
   for(int b=0;b<count;b++){
    int[] ids=m.component("c").selection("g_imp"+b+"_dom").entities(3);if(ids.length!=1)throw new IllegalStateException("BODY_MAPPING_NOT_UNIQUE "+b);
    domains.add(ids);selection("dom"+b,3,ids);
    double volume=measure(3,ids);double[] box=bounds(3,ids);
    if(Math.abs(volume/n("body."+b+".volume_m3")-1)>1e-3||!sameBox(box,vec(v("body."+b+".box")),tol))throw new IllegalStateException("SOURCE_GEOMETRY_MISMATCH "+b);
    List<Integer> boundary=new ArrayList<>();
    for(int f=0;f<nb;f++)if(adjacency[0][f]==ids[0]||adjacency[1][f]==ids[0]){boundary.add(f+1);if(owner[f]!=-1)throw new IllegalStateException("ASSEMBLY_BOUNDARY_SHARED");owner[f]=b;}
    bodyFaces.add(array(boundary));coupling("intV"+b,"Integration",3,ids);coupling("minT"+b,"Minimum",3,ids);coupling("maxT"+b,"Maximum",3,ids);coupling("intB"+b,"Integration",2,array(boundary));
    m.component("c").material().create("mat"+b,"Common");m.component("c").material("mat"+b).selection().set(ids);
    m.component("c").material("mat"+b).propertyGroup("def").set("thermalconductivity",new String[]{v("body."+b+".k")+"[W/(m*K)]"});
    m.component("c").material("mat"+b).propertyGroup("def").set("density",new String[]{v("body."+b+".rho")+"[kg/m^3]"});
    m.component("c").material("mat"+b).propertyGroup("def").set("heatcapacity",new String[]{v("body."+b+".cp")+"[J/(kg*K)]"});
    m.component("c").variable().create("var"+b);m.component("c").variable("var"+b).selection().geom("g",3);m.component("c").variable("var"+b).selection().set(ids);m.component("c").variable("var"+b).set("kappa",v("body."+b+".k")+"[W/(m*K)]");
    out.println(quoted(v("body."+b+".id"))+","+quoted(csv(ids))+","+volume+","+box[0]+","+box[1]+","+box[2]+","+box[3]+","+box[4]+","+box[5]+","+n("body."+b+".k")+","+n("body."+b+".power"));
   }
  }
  for(int f=0;f<nb;f++){areas[f]=measure(2,new int[]{f+1});boxes[f]=bounds(2,new int[]{f+1});}
  for(int a=0;a<nb;a++)for(int b=a+1;b<nb;b++)if(owner[a]!=owner[b]&&sameBox(boxes[a],boxes[b],tol)&&Math.abs(areas[a]-areas[b])<Math.max(1e-10,areas[a]*1e-5)){hidden.add(a+1);hidden.add(b+1);}
  try(PrintWriter out=new PrintWriter("face_readback.csv")){
   out.println("source_face,native_boundaries,area_m2");
   for(int f=0;f<i("face.count");f++){
    int b=i("face."+f+".body");double[] box=vec(v("face."+f+".box"));double expected=n("face."+f+".area_m2");List<Integer> candidate=new ArrayList<>(),exact=new ArrayList<>();
    for(int id:bodyFaces.get(b)){
     int index=id-1;
     if(sameBox(boxes[index],box,tol)&&Math.abs(areas[index]-expected)<Math.max(1e-10,expected*1e-4))exact.add(id);
     if(v("face."+f+".planar").equals("true")&&contained(boxes[index],box,tol))candidate.add(id);
    }
    if(exact.size()>1)throw new IllegalStateException("AMBIGUOUS_FACE_MAPPING "+v("face."+f+".id"));
    if(exact.size()==1)candidate=exact;
    int[] ids=array(candidate);
    if(ids.length==0||Math.abs(measure(2,ids)-expected)>Math.max(1e-9,expected*1e-3)||!sameBox(bounds(2,ids),box,tol))throw new IllegalStateException("FACE_MAPPING_UNRESOLVED "+v("face."+f+".id"));
    faces.add(ids);out.println(quoted(v("face."+f+".id"))+","+quoted(csv(ids))+","+measure(2,ids));
   }
  }
  for(int b=0;b<count;b++){int[] external=withoutHidden(bodyFaces.get(b));if(external.length>0)coupling("intExternal"+b,"Integration",2,external);}
  m.component("c").physics().create("ht","HeatTransfer","g");m.component("c").physics("ht").selection().all();m.component("c").physics("ht").feature("init1").set("Tinit",v("initial_K")+"[K]");
  for(int b=0;b<count;b++){String tag="power"+b;m.component("c").physics("ht").create(tag,"HeatSource",3);m.component("c").physics("ht").feature(tag).selection().set(domains.get(b));m.component("c").physics("ht").feature(tag).set("Q0",v("body."+b+".power")+"[W]/intV"+b+"(1)");}
  try(PrintWriter audit=new PrintWriter("conditions_readback.csv")){
   audit.println("condition_id,kind,actual_selection,value,unit,native_feature");
   for(int link=0;link<i("link.count");link++){
    String prefix="link."+link+".",tag="link"+link;int[] a=unionFaces(v(prefix+"source")),b=unionFaces(v(prefix+"target"));
    if(a.length==0||b.length==0)throw new IllegalStateException("EMPTY_LINK_SELECTION");
    if(v(prefix+"kind").equals("contact")){
     List<Integer> ca=new ArrayList<>(),cb=new ArrayList<>();
     for(int sa:a)for(int sb:b)if(sameBox(boxes[sa-1],boxes[sb-1],tol)&&Math.abs(areas[sa-1]-areas[sb-1])<Math.max(1e-10,areas[sa-1]*1e-4)){ca.add(sa);cb.add(sb);}
     a=array(ca);b=array(cb);if(a.length==0||b.length==0)throw new IllegalStateException("CONTACT_NOT_COINCIDENT "+v(prefix+"id"));
     m.component("c").pair().create("pair"+link,"Identity");m.component("c").pair("pair"+link).source().set(a);m.component("c").pair("pair"+link).destination().set(b);
     m.component("c").physics("ht").create(tag,"PairThermalContact",2);m.component("c").physics("ht").feature(tag).set("pairs",new String[]{"pair"+link});m.component("c").physics("ht").feature(tag).set("ContactModel","EquThinLayer");m.component("c").physics("ht").feature(tag).set("Req",v(prefix+"value")+"[m^2*K/W]");m.component("c").physics("ht").feature(tag).set("hrad","0[W/(m^2*K)]");
    }else{
     coupling("avgA"+link,"Average",2,a);coupling("avgB"+link,"Average",2,b);coupling("areaA"+link,"Integration",2,a);coupling("areaB"+link,"Integration",2,b);
     for(int side=0;side<2;side++){String ft=tag+"s"+side;m.component("c").physics("ht").create(ft,"HeatFluxBoundary",2);m.component("c").physics("ht").feature(ft).selection().set(side==0?a:b);
      String expr=v(prefix+"value")+"[W/K]*(avg"+(side==0?"B":"A")+link+"(T)-avg"+(side==0?"A":"B")+link+"(T))/area"+(side==0?"A":"B")+link+"(1)";m.component("c").physics("ht").feature(ft).set("q0",expr);}
    }
    audit.println(quoted(v(prefix+"id"))+","+v(prefix+"kind")+","+quoted(csv(a)+"|"+csv(b))+","+v(prefix+"value")+","+quoted(v(prefix+"kind").equals("contact")?"m2*K/W":"W/K")+","+tag);
   }
   Set<Integer> radiation=new HashSet<>();
   for(int bc=0;bc<i("boundary.count");bc++){String prefix="bc."+bc+".";if(v(prefix+"kind").equals("space"))for(int id:withoutHidden(unionFaces(v(prefix+"faces"))))radiation.add(id);}
   if(!radiation.isEmpty()){
    m.component("c").physics().create("rad","SurfaceToSurfaceRadiation","g");m.component("c").physics("rad").selection().set(array(radiation));
    m.component("c").physics("rad").prop("RadiationSettings").set("radiationMethod","rayshooting");
    m.component("c").physics("rad").prop("RadiationSettings").set("wavelengthDependenceOfSurfaceProperties","SolarAndAmbient");
    for(int source=0;source<i("source.count");source++){
     String prefix="source."+source+".",tag="external"+source;m.component("c").physics("rad").create(tag,"ExternalRadiationSource",-1);
     m.component("c").physics("rad").feature(tag).set("sourcePosition","InfiniteDistance");m.component("c").physics("rad").feature(tag).set("is",vec(v(prefix+"direction")));
     m.component("c").physics("rad").feature(tag).set("radiationIntensityInfSolAmb","userdefBand");
     m.component("c").physics("rad").feature(tag).setIndex("q0s_bandSolAmb",v(prefix+"solar")+"[W/m^2]",0,0);
     m.component("c").physics("rad").feature(tag).setIndex("q0s_bandSolAmb",v(prefix+"ir")+"[W/m^2]",1,0);
     audit.println("orbital-"+source+",directional-spectral-radiation-source,"+quoted(v(prefix+"direction"))+","+v(prefix+"solar")+";"+v(prefix+"ir")+",W/m2,"+tag);
    }

    m.component("c").physics("rad").feature("dsurf1").set("epsilon_rad_mat","userdef");m.component("c").physics("rad").feature("dsurf1").set("epsilon_rad","0.8");
    m.component("c").physics("rad").feature("init1").set("Tinit",v("initial_K")+"[K]");
    m.component("c").multiphysics().create("htrad","HeatTransferWithSurfaceToSurfaceRadiation",2);m.component("c").multiphysics("htrad").set("Heat_physics","ht");m.component("c").multiphysics("htrad").set("Rad_physics","rad");m.component("c").multiphysics("htrad").selection().set(array(radiation));
   }
   int radIndex=0;
   for(int bc=0;bc<i("boundary.count");bc++){
    String prefix="bc."+bc+".",kind=v(prefix+"kind"),tag="bc"+bc;int[] ids=unionFaces(v(prefix+"faces"));if(kind.equals("space"))ids=withoutHidden(ids);
    if(ids.length==0){audit.println(quoted(v(prefix+"id"))+","+kind+",,"+v(prefix+"value")+",K,occluded-contact-surface");continue;}
    coupling("intBC"+bc,"Integration",2,ids);
    if(kind.equals("space")){
     for(int f:nums(v(prefix+"faces"))){int[] part=Arrays.stream(faces.get(f)).filter(radiation::contains).toArray();if(part.length==0)continue;
      String rt="rad"+radIndex++;m.component("c").physics("rad").create(rt,"DiffuseSurface",2);m.component("c").physics("rad").feature(rt).selection().set(part);
      m.component("c").physics("rad").feature(rt).set("epsilon_rad_mat","userdef");m.component("c").physics("rad").feature(rt).set("epsilon_rad",v("face."+f+".emissivity"));m.component("c").physics("rad").feature(rt).set("Tamb",v(prefix+"value")+"[K]");
      m.component("c").physics("rad").feature(rt).set("epsilon_radSolAmb_mat","userdefBand");
      m.component("c").physics("rad").feature(rt).setIndex("epsilon_rad_bandSolAmb",v("face."+f+".absorptivity"),0,0);
      m.component("c").physics("rad").feature(rt).setIndex("epsilon_rad_bandSolAmb",v("face."+f+".emissivity"),1,0);

     }
    }else{
     m.component("c").physics("ht").create(tag,kind.equals("temperature")?"TemperatureBoundary":"HeatFluxBoundary",2);m.component("c").physics("ht").feature(tag).selection().set(ids);
     m.component("c").physics("ht").feature(tag).set(kind.equals("temperature")?"T0":"q0",v(prefix+"value")+(kind.equals("temperature")?"[K]":"[W/m^2]"));
    }
    audit.println(quoted(v(prefix+"id"))+","+kind+","+quoted(csv(ids))+","+v(prefix+"value")+","+(kind.equals("heatflux")?"W/m2":"K")+","+tag);
   }
  }
  m.component("c").mesh().create("mesh");MeshSequence mesh=m.component("c").mesh("mesh");mesh.feature("size").set("custom",true);mesh.feature("size").set("hmax",n("mesh_m"));mesh.feature("size").set("hmin",n("mesh_m")/10);mesh.create("tet","FreeTet");mesh.run();
  m.study().create("study");m.study("study").setGenPlots(false);m.study("study").create("steady","Stationary");m.study("study").createAutoSequences("all");
  for(String st:m.sol().tags())for(String feature:m.sol(st).feature().tags())if(m.sol(st).feature(feature).getType().equals("Stationary"))m.sol(st).feature(feature).set("stol",1e-8);
  Properties actual=new Properties();actual.setProperty("solver",ModelUtil.getComsolVersion());
  for(int b=0;b<count;b++){actual.setProperty("material."+b+".domains",csv(m.component("c").material("mat"+b).selection().entities(3)));actual.setProperty("material."+b+".conductivity",Arrays.toString(m.component("c").material("mat"+b).propertyGroup("def").getStringArray("thermalconductivity")));actual.setProperty("power."+b+".expression",m.component("c").physics("ht").feature("power"+b).getString("Q0"));}
  for(int link=0;link<i("link.count");link++)if(v("link."+link+".kind").equals("contact")){actual.setProperty("contact."+link+".Req",m.component("c").physics("ht").feature("link"+link).getString("Req"));actual.setProperty("contact."+link+".source",csv(m.component("c").pair("pair"+link).source().entities()));actual.setProperty("contact."+link+".target",csv(m.component("c").pair("pair"+link).destination().entities()));}
  try(OutputStream out=new FileOutputStream("native-readback.properties")){actual.store(out,"Actual COMSOL material/physics properties before solve");}
  m.save("configured.mph");m.study("study").runNoGen();m.save("solved.mph");
  try(PrintWriter out=new PrintWriter("metrics.csv")){
   out.println("metric,value");double totalPower=0,outward=0,positive=0,negative=0;
   for(int b=0;b<count;b++){metric(out,"body."+b+".min_K",eval("c.minT"+b+"(T)"));metric(out,"body."+b+".max_K",eval("c.maxT"+b+"(T)"));metric(out,"body."+b+".mean_K",eval("c.intV"+b+"(T)/c.intV"+b+"(1)"));totalPower+=n("body."+b+".power");outward+=eval("c.intB"+b+"(-kappa*(Tx*nx+Ty*ny+Tz*nz))");
    int[] external=withoutHidden(bodyFaces.get(b));if(external.length>0){positive+=eval("c.intExternal"+b+"(max(-kappa*(Tx*nx+Ty*ny+Tz*nz),0))");negative+=eval("c.intExternal"+b+"(max(kappa*(Tx*nx+Ty*ny+Tz*nz),0))");}surface(b);}
   metric(out,"external_boundary_outward_W",positive);metric(out,"external_boundary_inward_W",negative);metric(out,"total_power_W",totalPower);metric(out,"total_net_outward_W",outward);metric(out,"mesh_elements",mesh.getNumElem());
   double heatflux=0;for(int bc=0;bc<i("boundary.count");bc++){String prefix="bc."+bc+".";if(v(prefix+"kind").equals("heatflux"))heatflux+=n(prefix+"value")*eval("c.intBC"+bc+"(1)");}metric(out,"prescribed_flux_input_W",heatflux);
  }
  m.result().export().create("field","Data");m.result().export("field").set("expr",new String[]{"T"});m.result().export("field").set("filename","temperature.csv");m.result().export("field").run();
  m.save("solved.mph");Files.writeString(Path.of("completed.flag"),"REAL_COMSOL_NATIVE_SOLVE_AND_EXPORT_COMPLETE\n");Files.writeString(Path.of("version.txt"),ModelUtil.getComsolVersion());ModelUtil.disconnect();
 }
}
