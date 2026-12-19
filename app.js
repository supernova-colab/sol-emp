"use strict";
const LOGO="logo.png";
const LG_SW="splash-sw.png";
const LG_DARK="splash-dk.png";
const LG_EMP="splash-em.png";

/* ================= Conexión con Supabase =================
   Pega aquí la URL y la llave "anon public" de tu proyecto (Settings → API).
   Mientras estén vacías, la app trabaja en MODO DEMOSTRACIÓN (datos en este dispositivo). */
const SB_URL="https://itxkuljjsbszxpwyxlse.supabase.co";
const SB_KEY="sb_publishable_tULMJQPr8toCuYi1Z_8m3g_eEUGq_pV";
const MODO_DEMO=!(SB_URL&&SB_KEY);

/* ================= Utilidades ================= */
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MXN=new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN"});
const money=n=>MXN.format(Math.round((n||0)*100)/100);
const sm=n=>n<0?"− "+money(-n):money(n);
const pad=n=>String(n).padStart(2,"0");
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const num=v=>{const n=parseFloat(String(v??"").replace(/,/g,""));return isFinite(n)?n:0};
const clone=o=>JSON.parse(JSON.stringify(o));
let toastT;
function toast(msg,ms=2800){const t=$("#toast");t.textContent=msg;t.classList.remove("act");t.classList.add("on");clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove("on"),ms)}
/* Deshacer: guarda la cifra anterior de cada cambio en cálculo/actualización para poder regresarla */
let HIST=[];
function guardarHist(cid,mm,reg,key,prev){if(prev===undefined)return;HIST.push({cid,mm,reg,key,prev});if(HIST.length>50)HIST.shift()}
function toastDeshacer(msg){const t=$("#toast");t.innerHTML=`<span>${esc(msg)}</span><button type="button" data-act="deshacer">↶ Deshacer</button>`;t.classList.add("on","act");clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove("on","act"),6000)}

/* ================= Tablas fiscales (el administrador las actualiza en "Tablas y tarifas") ================= */
const MINY=2026; // primer año con datos en la app
let YEAR=Math.max(MINY,new Date().getFullYear()); // año que se está viendo (cambia con las flechas del mes)
const maxY=()=>{const d=new Date();return d.getFullYear()+(d.getMonth()===11?1:0)};
const hoyISO=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const MESES=["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
const CFG_BASE={
  // Tarifa mensual ISR personas físicas (art. 96 LISR), igual que en los Excel del despacho: [límite inferior, cuota fija, % sobre excedente]
  tarifaPF:[[0,0,1.92],[844.59,16.22,6.40],[7168.51,420.95,10.88],[12598.02,1011.68,16.00],[14644.64,1339.14,17.92],[17533.64,1856.85,21.36],[35362.83,5665.16,23.52],[55736.68,10457.09,30.00],[106410.50,25659.23,32.00],[141880.67,37009.69,34.00],[425641.99,133488.54,35.00]],
  tasaPM:30,                                   // tasa de ISR personas morales
  resicoPFli:[[0,1.00],[25001,1.10],[50001,1.50],[83334,2.00],[208334,2.50]], // RESICO PF mensual, como su Excel: [límite inferior, %]
  limPM:35000000,limPF:3500000,                // límites anuales de ingresos RESICO
  retAut:4,retIvaPF:10.666667,retIsrPF:10,retIsrResico:1.25,iva:16
};
let CFG=JSON.parse(JSON.stringify(CFG_BASE));
// Regímenes: uno por empresa
const REGS={
  "601":{t:"PM",ab:"PM RGL",c:"Régimen general de ley",n:"Persona moral régimen general de ley"},
  "626":{t:"PM",ab:"PM RESICO",c:"RESICO",n:"Persona moral régimen simplificado de confianza"},
  "612":{t:"PF",ab:"PF RGL",c:"Actividades empresariales y profesionales",n:"Persona física régimen de las actividades empresariales y profesionales"},
  "606":{t:"PF",ab:"PF ARREND",c:"Arrendamiento",n:"Persona física régimen de arrendamiento"},
  "626F":{t:"PF",ab:"PF RESICO",c:"RESICO",n:"Persona física régimen simplificado de confianza"}};
const REGS_DE=t=>Object.keys(REGS).filter(k=>REGS[k].t===t);
const ACTS_601=["Empresarial","Autotransporte","Servicios"];
const ESTADOS={
  bloqueado:{l:"Captura cerrada",k:"mute",paso:0},
  abierto:{l:"Captura abierta",k:"warn",paso:1},
  precierre:{l:"Precierre",k:"",paso:2},
  declarado:{l:"Declarado",k:"favor",paso:3}};
// Tarifa del art. 96 con k meses; redondea marginal y cuota fija a pesos, como el Excel
function tarifa(base,k){
  if(base<=0)return{li:0,exc:0,pct:0,marg:0,cuota:0,isr:0};
  let r=CFG.tarifaPF[0];for(const t of CFG.tarifaPF)if(base>=t[0]*k)r=t;
  const li=r[0]*k,exc=base-li,marg=Math.round(exc*r[2]/100),cuota=Math.round(r[1]*k);
  return{li,exc,pct:r[2],marg,cuota,isr:marg+cuota};
}
function tasaResicoPF(ing){let t=CFG.resicoPFli[0][1];for(const[li,p]of CFG.resicoPFli)if(ing>=li)t=p;return t}

/* ================= Estado ================= */
const now=new Date();
let defM=now.getMonth()+1; // mes actual
if(now.getFullYear()<YEAR)defM=1;
const S={sec:"trabajo",auth:null,listo:false,clientes:{},periodos:{},movs:{},m:defM,apartado:"PM",filtroReg:"todos",
  vista:"tablero",cid:null,tabC:"hoja",confirm:null,mov:null,login:"entrar",abre:{ing:true,gas:false}};
const pkey=(cid,m)=>cid+":"+YEAR+":"+m;
const periodo=(cid,m)=>S.periodos[pkey(cid,m)]||{cliente_id:cid,anio:YEAR,mes:m,estado:"bloqueado",resumen:null};
const movsDe=(cid,m)=>Object.values(S.movs).filter(x=>x.cliente_id===cid&&(!m||x.mes===m)).sort((a,b)=>a.fecha.localeCompare(b.fecha)||(a.tipo<b.tipo?1:-1));
const clientesOrden=()=>Object.values(S.clientes).sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
const esAdmin=()=>!!(S.auth&&S.auth.admin);
// ¿Quién puede capturar en este mes?
function puedeCapturar(cid,m){
  const e=periodo(cid,m).estado;
  if(esAdmin())return e!=="declarado";
  return e==="abierto"&&!mesTerminado(m); // el cliente solo captura hasta el último día del mes
}
const puedeEditarMov=x=>esAdmin()?periodo(x.cliente_id,x.mes).estado!=="declarado":(x.capturado_por==="cliente"&&puedeCapturar(x.cliente_id,x.mes));

/* ================= Capa de datos ================= */
const LKEY="solemp.v2";
const Local={
  d:null,
  load_(){if(this.d)return this.d;try{this.d=JSON.parse(localStorage.getItem(LKEY)||"null")}catch(e){}
    if(!this.d)this.d={admins:["admin@demo.mx"],clientes:{},periodos:{},movs:{}};return this.d},
  save_(){try{localStorage.setItem(LKEY,JSON.stringify(this.d))}catch(e){toast("No se pudo guardar en este dispositivo")}},
  async session(){try{return JSON.parse(sessionStorage.getItem("solemp.demo")||"null")}catch(e){return null}},
  async signIn(email){const s={email:email.toLowerCase(),admin:this.load_().admins.includes(email.toLowerCase())};try{sessionStorage.setItem("solemp.demo",JSON.stringify(s))}catch(e){}return s},
  async signOut(){try{sessionStorage.removeItem("solemp.demo")}catch(e){}},
  async savePerfil(p){const d=this.load_();d.perfiles=d.perfiles||{};d.perfiles[p.email]=p;this.save_();return p},
  async cuentas(){const d=this.load_();return{usuarios:[],accesos:Object.values(d.accesos||{}),admins:d.admins.map(e=>({email:e})),perfiles:Object.values(d.perfiles||{})}},
  async ponerAcceso(email,rol){const d=this.load_();d.accesos=d.accesos||{};d.accesos[email]={email,rol:rol==="admin"?"admin":"cliente",activo:rol!=="ninguno"};
    d.admins=d.admins.filter(x=>x!==email);if(rol==="admin")d.admins.push(email);this.save_()},
  async renombrarGrupo(email,nombre){},
  async listRespaldos(){const d=this.load_();return[{id:1,creado:new Date().toISOString(),resumen:Object.keys(d.clientes).length+" empresas · "+Object.keys(d.movs).length+" facturas"}]},
  async getRespaldo(id){const d=this.load_();return{id,creado:new Date().toISOString(),clientes:Object.values(d.clientes),movimientos:Object.values(d.movs),periodos:Object.values(d.periodos)}},
  async eliminarCuenta(email){const d=this.load_();if(d.accesos)delete d.accesos[email];if(d.perfiles)delete d.perfiles[email];d.admins=d.admins.filter(x=>x!==email);this.save_()},
  async load(auth){
    const d=this.load_();let cl=Object.values(d.clientes);
    if(!auth.admin)cl=cl.filter(c=>(c.email_cliente||"").toLowerCase()===auth.email);
    const ids=new Set(cl.map(c=>c.id));
    return{clientes:cl,periodos:Object.values(d.periodos).filter(p=>p.anio===YEAR&&ids.has(p.cliente_id)),movs:Object.values(d.movs).filter(m=>m.anio===YEAR&&ids.has(m.cliente_id))};
  },
  async saveCliente(c){const d=this.load_();c=clone(c);if(!c.id)c.id=uid("c");d.clientes[c.id]=c;this.save_();return c},
  async deleteCliente(id){const d=this.load_();delete d.clientes[id];
    for(const k in d.movs)if(d.movs[k].cliente_id===id)delete d.movs[k];
    for(const k in d.periodos)if(d.periodos[k].cliente_id===id)delete d.periodos[k];this.save_()},
  async setPeriodo(p){const d=this.load_();d.periodos[pkey(p.cliente_id,p.mes)]=clone(p);this.save_();return p},
  _check(m,auth){ // las mismas reglas que la base de datos real
    if(auth.admin)return;
    const p=this.load_().periodos[pkey(m.cliente_id,m.mes)];
    if(!p||p.estado!=="abierto"||m.capturado_por!=="cliente"||new Date()>new Date(m.anio,m.mes,0,23,59,59))throw{code:"cerrado"};
  },
  async saveMov(m,auth){const d=this.load_();m=clone(m);if(!auth.admin)m.capturado_por="cliente";
    if(m.id&&d.movs[m.id])this._check(d.movs[m.id],auth);this._check(m,auth);
    if(!m.id)m.id=uid("m");m.creado=new Date().toISOString();d.movs[m.id]=m;this.save_();return m},
  async deleteMov(m,auth){const d=this.load_();this._check(d.movs[m.id]||m,auth);delete d.movs[m.id];this.save_()},
  async loadConfig(){return this.load_().config||null},
  async saveConfig(v){this.load_().config=clone(v);this.save_()}
};
let sb=null,sbCargando=null;
// Carga la librería de Supabase (con un segundo servidor de respaldo) y crea la conexión una sola vez.
function cargarScript(src){return new Promise((ok,no)=>{const t=document.createElement("script");t.src=src;t.onload=ok;t.onerror=no;document.head.appendChild(t)})}
async function getSb(){
  if(sb)return sb;
  if(!sbCargando)sbCargando=(async()=>{
    const tag=document.querySelector('script[src*="supabase"]');
    if(!window.supabase&&tag)await new Promise(r=>{tag.addEventListener("load",r,{once:true});tag.addEventListener("error",r,{once:true});setTimeout(r,9000)});
    if(!window.supabase){
      for(const u of["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.100.1/dist/umd/supabase.js","https://unpkg.com/@supabase/supabase-js@2.100.1/dist/umd/supabase.js"]){
        try{await cargarScript(u);if(window.supabase)break}catch(e){}
      }
    }
    if(!window.supabase||!window.supabase.createClient)throw new Error("No se pudo cargar la conexión. Revisa tu internet y vuelve a abrir la app.");
    sb=window.supabase.createClient(SB_URL,SB_KEY);
    sb.auth.onAuthStateChange(ev=>{if(ev==="PASSWORD_RECOVERY"){S.sec="trabajo";render();openSheet("Nueva contraseña",`<form id="fNuevaPw"><div class="field"><label for="npw">Escribe tu nueva contraseña</label><div class="pwbox"><input id="npw" name="pw" type="password" minlength="6" required autocomplete="new-password"><button type="button" class="pweye" data-pw aria-label="Mostrar contraseña" title="Mostrar contraseña">${ic("eye")}</button></div></div><button class="btn primary full" type="submit">Guardar</button></form>`)}});
    return sb;
  })().catch(e=>{sbCargando=null;throw e});
  return sbCargando;
}
const Remote={
  async session(){
    const{data}=await (await getSb()).auth.getSession();const u=data&&data.session&&data.session.user;if(!u)return null;
    const r=await (await getSb()).from("admins").select("*").eq("email",(u.email||"").toLowerCase()).limit(1);
    const a=!r.error&&r.data&&r.data[0];
    const email=(u.email||"").toLowerCase(),[pf,ac]=await Promise.all([this.perfil(email).catch(()=>null),this.acceso(email).catch(()=>undefined)]);
    return{email,admin:!!a,nombre:(pf&&pf.nombre)||(a&&a.nombre)||"",perfil:pf,acceso:ac};
  },
  async perfil(email){const r=await (await getSb()).from("perfiles").select("*").eq("email",email).limit(1);return !r.error&&r.data&&r.data[0]||null},
  async savePerfil(p){const{data,error}=await (await getSb()).from("perfiles").upsert(p,{onConflict:"email"}).select().single();if(error)throw error;return data},
  async acceso(email){const r=await (await getSb()).from("accesos").select("*").eq("email",email).limit(1);if(r.error)return undefined;return r.data&&r.data[0]||null},
  async cuentas(){const sb=await getSb();const[u,a,ad,pf]=await Promise.all([sb.rpc("lista_cuentas"),sb.from("accesos").select("*"),sb.from("admins").select("*"),sb.from("perfiles").select("email,nombre,foto")]);
    if(u.error)throw u.error;return{usuarios:u.data||[],accesos:a.data||[],admins:ad.data||[],perfiles:pf.data||[]}},
  async ponerAcceso(email,rol){const{error}=await (await getSb()).rpc("poner_acceso",{e:email,r:rol});if(error)throw error},
  async listRespaldos(){const{data,error}=await (await getSb()).from("respaldos").select("id,creado,resumen").order("creado",{ascending:false});if(error)throw error;return data||[]},
  async getRespaldo(id){const{data,error}=await (await getSb()).from("respaldos").select("*").eq("id",id).single();if(error)throw error;return data},
  async renombrarGrupo(email,nombre){const{error}=await (await getSb()).rpc("renombrar_grupo",{p_email:email,p_nombre:nombre});if(error)throw error},
  async eliminarCuenta(email){const{error}=await (await getSb()).rpc("eliminar_cuenta",{e:email});if(error)throw error},
  async signIn(email,pw){const{error}=await (await getSb()).auth.signInWithPassword({email,password:pw});if(error)throw error;return this.session()},
  async signUp(email,pw){const{data,error}=await (await getSb()).auth.signUp({email,password:pw,options:{emailRedirectTo:location.href.split("#")[0]}});if(error)throw error;
    if(data&&data.user&&Array.isArray(data.user.identities)&&!data.user.identities.length)throw new Error("already registered");
    return!!(data&&data.session)},
  async reset(email){const{error}=await (await getSb()).auth.resetPasswordForEmail(email,{redirectTo:location.href.split("#")[0]});if(error)throw error},
  async signOut(){await (await getSb()).auth.signOut()},
  async load(){
    const sb=await getSb();
    const todo=async(t,f)=>{const out=[];for(let i=0;;i+=1000){let q=sb.from(t).select("*");if(f)q=f(q);q=t==="periodos"?q.order("cliente_id").order("mes"):q.order("id");let r=await q.range(i,i+999);if(r.error&&i===0){let q2=sb.from(t).select("*");if(f)q2=f(q2);r=await q2;if(r.error)throw r.error;return r.data}if(r.error)throw r.error;out.push(...r.data);if(r.data.length<1000)return out}};
    const[c,p,m]=await Promise.all([todo("clientes"),todo("periodos",q=>q.eq("anio",YEAR)),todo("movimientos",q=>q.eq("anio",YEAR))]);
    return{clientes:c,periodos:p,movs:m};
  },
  async saveCliente(c){const row=clone(c);if(!row.id)delete row.id;return upsertFlex("clientes",row,["activo","actividad","fiscal","titular","grupo"])},
  async deleteCliente(id){const{error}=await (await getSb()).from("clientes").delete().eq("id",id);if(error)throw error},
  async setPeriodo(p){const{data,error}=await (await getSb()).from("periodos").upsert(p,{onConflict:"cliente_id,anio,mes"}).select().single();if(error)throw error;return data},
  async saveMov(m,auth){const row=clone(m);if(!auth.admin)row.capturado_por="cliente";if(!row.id)delete row.id;
    return upsertFlex("movimientos",row,["nota","tasa_iva","ref_id"])},
  async deleteMov(m){const{error}=await (await getSb()).from("movimientos").delete().eq("id",m.id);if(error)throw error},
  async loadConfig(){const r=await (await getSb()).from("config").select("valor").eq("clave","tarifas").limit(1);return !r.error&&r.data&&r.data[0]?r.data[0].valor:null},
  async saveConfig(v){const{error}=await (await getSb()).from("config").upsert({clave:"tarifas",valor:v},{onConflict:"clave"});if(error)throw error}
};
// Si aún no se agregan las columnas nuevas en Supabase, guarda sin ellas (y avisa una vez)
async function upsertFlex(tabla,row,nuevas){
  let r=await (await getSb()).from(tabla).upsert(row).select().single();
  if(r.error&&/column|schema cache|PGRST204/i.test(r.error.message||r.error.code||"")){
    const extra={};nuevas.forEach(k=>{if(k in row){extra[k]=row[k];delete row[k]}});
    r=await (await getSb()).from(tabla).upsert(row).select().single();
    if(!r.error){if(!upsertFlex.aviso){upsertFlex.aviso=1;toast("Falta correr el SQL nuevo en Supabase: algunos datos no se guardaron.",6000)}return Object.assign(r.data,extra)}
  }
  if(r.error)throw r.error;return r.data;
}
const API=MODO_DEMO?Local:Remote;
function errTxt(e){
  const m=String((e&&(e.message||e.code))||"");
  if(e&&e.code==="cerrado"||/row-level security|violates|permission/i.test(m))return"La captura de este mes está cerrada. Pide a tu contador que la autorice.";
  if(/Invalid login/i.test(m))return"Correo o contraseña incorrectos.";
  if(/Email not confirmed/i.test(m))return"Primero confirma tu correo: te enviamos un enlace.";
  if(/already registered/i.test(m))return"Ese correo ya tiene cuenta. Entra con tu contraseña.";
  if(/Password should be/i.test(m))return"La contraseña debe tener al menos 6 caracteres.";
  if(/duplicate key/i.test(m))return"Ese comprobante ya estaba registrado.";
  if(/No se pudo cargar/.test(m))return m;
  if(/fetch|network|Load failed/i.test(m))return"Sin conexión. Revisa tu internet e inténtalo de nuevo.";
  return"No se pudo completar: "+m;
}
// Clientes antiguos: "624" (autotransporte) pasa a régimen general con actividad Autotransporte
function normCliente(c){
  let rg=(c.regimenes||[]).slice();
  if(rg.includes("624")){rg=rg.filter(r=>r!=="624");if(!rg.includes("601"))rg.unshift("601");c.actividad="Autotransporte";if(!num(c.coef))c.coef=c.coef_aut}
  if(c.actividad==="Empresarial / servicios"&&c.tipo==="PM")c.actividad="Empresarial";
  c.regimenes=rg.filter(r=>REGS[r]);if(!c.regimenes.length)c.regimenes=[c.tipo==="PF"?"612":"601"];
  return c;
}
async function cambiarAnio(y,m){
  const yA=YEAR,mA=S.m;YEAR=y;S.m=m;S.listo=false;render();
  try{await recargar()}catch(e){YEAR=yA;S.m=mA;toast(errTxt(e),5000);try{await recargar()}catch(e2){}}
  S.listo=true;MEMO={};render();
}
// Corrige en silencio retenciones capturadas en negativo (antes de la v1.92 se podían escribir así)
async function corregirRetNegativas(){
  const L=Object.values(S.movs).filter(m=>(m.iva_ret<0||m.isr_ret<0)&&m.subtotal>=0); // si el importe también es negativo no se toca: lo revisa el despacho
  for(const m of L){try{const x=Object.assign({},m,{iva_ret:Math.abs(m.iva_ret),isr_ret:Math.abs(m.isr_ret)});const sv=await API.saveMov(x,S.auth);S.movs[m.id].iva_ret=+sv.iva_ret;S.movs[m.id].isr_ret=+sv.isr_ret}catch(e){}}
  if(L.length){MEMO={};render()}
}
async function recargar(){
  if(!S.auth)return;
  const r=await API.load(S.auth);
  S.clientes={};r.clientes.forEach(c=>S.clientes[c.id]=c);
  S.periodos={};r.periodos.forEach(p=>S.periodos[pkey(p.cliente_id,p.mes)]=p);
  S.movs={};r.movs.forEach(m=>{m.subtotal=+m.subtotal;m.iva=+m.iva;m.iva_ret=+m.iva_ret;m.isr_ret=+m.isr_ret;if(m.regimen==="624")m.regimen="601";S.movs[m.id]=m});
  Object.values(S.clientes).forEach(normCliente);
  if(esAdmin())corregirRetNegativas();
  try{const v=await API.loadConfig();if(v)CFG=Object.assign(JSON.parse(JSON.stringify(CFG_BASE)),v)}catch(e){}
  if(!esAdmin()){const cs=clientesOrden();if(!S.cid||!S.clientes[S.cid])S.cid=cs.length?cs[0].id:null}
  else refrescarPend();
}
/* Campanita: cuentas nuevas esperando activación */
function pendientesN(){const C=S.cuentas;if(!C||!C.usuarios)return 0;
  const acc=new Set(C.accesos.map(a=>(a.email||"").toLowerCase())),adm=new Set(C.admins.map(a=>(a.email||"").toLowerCase()));
  return C.usuarios.filter(u=>{const e=(u.email||"").toLowerCase();return e&&!acc.has(e)&&!adm.has(e)}).length}
let _pendT=0;
async function refrescarPend(){
  if(MODO_DEMO||!S.auth||!esAdmin()||Date.now()-_pendT<20000)return;_pendT=Date.now();
  const antes=S.pend||0;
  try{S.cuentas=await API.cuentas();S.cuentasErr=null}catch(e){return}
  S.pend=pendientesN();
  document.querySelectorAll(".bell").forEach(b=>{b.classList.toggle("has",S.pend>0);const n=b.querySelector(".bell-n");if(n)n.textContent=S.pend>9?"9+":S.pend;b.setAttribute("aria-label",S.pend?`${S.pend} cuenta${S.pend===1?"":"s"} esperando activación`:"Sin avisos")});
  const ae=document.activeElement,escribiendo=ae&&/INPUT|TEXTAREA|SELECT/.test(ae.tagName);
  if(S.pend!==antes&&!escribiendo&&document.getElementById("sheet").hidden&&(S.vista==="tablero"||S.vista==="usuarios"))render();
  if(S.pend>antes&&antes!==undefined&&S._pendVisto!==undefined)avisoSistema(S.pend-antes);
  if(S.pend>antes&&antes!==undefined&&S._pendVisto!==undefined)toast(`🔔 ${S.pend-antes===1?"Un cliente nuevo creó su cuenta":"Clientes nuevos crearon su cuenta"} y espera activación`,5000);
  S._pendVisto=true;
}
setInterval(()=>{refrescarPend()},60000);
function avisoSistema(n){try{if(!("Notification" in window)||Notification.permission!=="granted")return;const t=n===0?"✓ Avisos activados":"🔔 "+(n===1?"Un cliente quiere entrar":n+" clientes quieren entrar"),o={body:"Está esperando que lo actives en Usuarios y accesos.",icon:"icon-192.png",badge:"icon-192.png",tag:"solemp-pend"};
  navigator.serviceWorker&&navigator.serviceWorker.ready?navigator.serviceWorker.ready.then(r=>r.showNotification(t,o)).catch(()=>new Notification(t,o)):new Notification(t,o)}catch(_){}}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")refrescarPend()});

/* ================= Cálculo (igual que los Excel de precierre del despacho) =================
   Ingresos: C = contado (facturado y cobrado), I = crédito (facturado, sin cobrar),
   MA = complemento de pago (cobro de una factura de meses anteriores).
   PM régimen general: ISR con coeficiente sobre lo facturado (C + crédito).
   PM RESICO, PF y arrendamiento: ISR sobre lo cobrado (C + MA). IVA siempre sobre lo cobrado. */
const est=x=>x.estatus||"C";
const regDe=c=>(c.regimenes||[])[0]||"601";
const esAut=c=>(c.regimenes||[]).includes("601")&&c.actividad==="Autotransporte";
// Características fiscales de la empresa (el despacho puede cambiarlas en Editar empresa)
function fiscal(c){
  const r=regDe(c),f=c.fiscal||{};
  const def=r==="601"?(esAut(c)?{iva:[true,CFG.retAut],isr:[false,0]}:{iva:[false,0],isr:[false,0]})
    :r==="626"?{iva:[false,0],isr:[false,0]}
    :r==="626F"?{iva:[true,CFG.retIvaPF],isr:[true,CFG.retIsrResico]}
    :{iva:[true,CFG.retIvaPF],isr:[true,CFG.retIsrPF]};
  const g=(k,i)=>f[k]&&f[k][i]!=null?f[k][i]:def[k][i];
  return{aut:esAut(c),retIva:{aplica:!!g("iva",0),pct:num(g("iva",1))},retIsr:{aplica:!!g("isr",0),pct:num(g("isr",1))},
    devengado:r==="601",auto:esAut(c)};
}
const tieneRet=x=>(+x.iva_ret||0)>0||(+x.isr_ret||0)>0;
function retDe(c,sub,estatus,retSi){ // retenciones de una factura de ingreso
  const f=fiscal(c); // en crédito queda anotada; para impuestos solo cuenta la del cobro
  const on=f.aut||retSi;
  return{iva:on&&f.retIva.aplica?Math.round(sub*f.retIva.pct)/100:0,isr:on&&f.retIsr.aplica&&!f.aut?Math.round(sub*f.retIsr.pct)/100:0};
}
const IVA_TASAS=[["16","16 %"],["0","0 %"],["exento","Exento"],["manual","Manual"]];
const tasaDe=x=>x.tasa_iva||(num(x.subtotal)&&Math.abs(num(x.iva)-num(x.subtotal)*0.16)>0.02?(num(x.iva)?"manual":"0"):"16");
function suma(cid,reg,a,b,modo){
  const o={base:0,iva:0,ivaRet:0,isrRet:0,n:0};
  for(const x of Object.values(S.movs)){
    if(x.cliente_id!==cid||x.mes<a||x.mes>b)continue;
    if(reg&&x.regimen&&x.regimen!==reg)continue;
    if(modo==="elab"){if(x.tipo!=="ingreso"||est(x)==="MA")continue}
    else if(modo==="cobr"){if(x.tipo!=="ingreso"||est(x)==="I")continue}
    else{if(x.tipo!=="gasto")continue;if(modo==="gded"&&x.deducible===false)continue}
    o.base+=x.subtotal||0;o.iva+=x.iva||0;o.ivaRet+=x.iva_ret||0;o.isrRet+=x.isr_ret||0;o.n++;
  }
  return o;
}
const ajustes=(cid,m)=>periodo(cid,m).ajustes||{};
const aj=(cid,m,reg,k)=>num(((ajustes(cid,m)[reg])||{})[k]);
let MEMO={};
function memo(k,f){if(!(k in MEMO))MEMO[k]=f();return MEMO[k]}
function calcISR(c,reg,mes){return memo("isr|"+c.id+"|"+reg+"|"+mes,()=>{
  // Lo de meses anteriores no se arrastra solo: el despacho lo captura en las celdas amarillas
  const A=k=>aj(c.id,mes,reg,k);
  const ptu=A("ptu"),perd=A("perdidas"),comp=A("comp"),pagosAnt=A("pagos_ant"),rend=A("rendimientos"),retAnt=A("isr_ret_ant");
  const Co=suma(c.id,reg,mes,mes,"cobr"),Gd=suma(c.id,reg,mes,mes,"gded"),retMes=Co.isrRet;
  let rows=[],isr=0,pago=0,extra={};
  if(reg==="601"){
    const ingMes=suma(c.id,reg,mes,mes,"elab").base,otros=A("otros_ing"),ingAnt=A("ing_ant"),total=ingMes+otros+ingAnt;
    const coef=A("coef")||num(c.coef),util=total*coef,ret=retMes+retAnt,base=util-ptu-perd-ret-rend;
    isr=base*CFG.tasaPM/100;pago=Math.max(0,Math.round(isr-pagosAnt-comp));
    rows=[["Ingresos acumulables del mes",ingMes],["Más: otros ingresos adicionales",otros,"","otros_ing"],["Más: ingresos acumulables de meses anteriores",ingAnt,"","ing_ant"],["Igual: total de ingresos",total,"sum"],
      ["Por: coeficiente de utilidad",coef.toFixed(4),"sub"],["Igual: utilidad fiscal del periodo",util,"sum"],["Menos: PTU acumulada",-ptu,"","ptu"],
      ["Menos: pérdidas fiscales",-perd,"","perdidas"],["Menos: ISR retenido del mes",-retMes],["Menos: ISR retenido de meses anteriores",-retAnt,"","isr_ret_ant"],["Menos: rendimientos acumulados",-rend,"","rendimientos"],
      ["Igual: base del pago provisional",base,"sum"],["Por: tasa de ISR "+CFG.tasaPM+" %",isr],["Menos: pagos provisionales de meses anteriores",-pagosAnt,"","pagos_ant"],["Menos: compensación de ISR a favor",-comp,"","comp"],["ISR neto a pagar",pago,"total"]];
    extra={ingMes,coef};
  }else if(reg==="626"){
    const ingMes=Co.base+A("otros_ing"),ingAnt=A("ing_ant"),total=ingMes+ingAnt;
    const dedMes=Gd.base+A("otras_ded"),dedAnt=A("gas_ant"),dep=A("depreciacion"),totalDed=dedMes+dedAnt+dep;
    const base=total-totalDed-ptu-perd-rend;isr=base*CFG.tasaPM/100;
    pago=Math.max(0,isr-retMes-retAnt-pagosAnt-comp);
    rows=[["Ingresos cobrados del mes",Co.base],["Más: otros ingresos adicionales",A("otros_ing"),"","otros_ing"],["Más: ingresos acumulables de meses anteriores",ingAnt,"","ing_ant"],["Igual: total de ingresos acumulables",total,"sum"],
      ["Deducciones del mes (gastos pagados)",Gd.base],["Más: otras deducciones adicionales",A("otras_ded"),"","otras_ded"],["Más: deducciones de meses anteriores",dedAnt,"","gas_ant"],["Más: depreciación",dep,"","depreciacion"],["Igual: total de deducciones acumuladas",totalDed,"sum"],
      ["Menos: PTU acumulada",-ptu,"","ptu"],["Menos: pérdidas fiscales",-perd,"","perdidas"],["Menos: rendimientos acumulados",-rend,"","rendimientos"],["Igual: base del pago provisional",base,"sum"],
      ["ISR determinado ("+CFG.tasaPM+" %)",isr],["Menos: ISR retenido del mes",-retMes],["Menos: ISR retenido de meses anteriores",-retAnt,"","isr_ret_ant"],["Menos: pagos provisionales de meses anteriores",-pagosAnt,"","pagos_ant"],["Menos: compensación de ISR a favor",-comp,"","comp"],["ISR neto a pagar",pago,"total"]];
  }else if(reg==="612"){
    const k=Math.min(12,Math.max(1,Math.round(A("meses"))||mes));
    const otros=A("otros_ing"),ingMes=Co.base+otros,ingAnt=A("ing_ant"),total=ingMes+ingAnt;
    const dep=A("depreciacion"),dedMes=Gd.base+A("otras_ded")+dep,dedAnt=A("gas_ant"),totalDed=dedMes+dedAnt;
    const base=total-totalDed-ptu-perd-rend,t=tarifa(base,k);isr=t.isr;
    pago=Math.max(0,isr-retMes-retAnt-pagosAnt-comp);
    rows=[["Ingresos cobrados del mes",Co.base],["Más: otros ingresos adicionales",otros,"","otros_ing"],["Más: ingresos acumulables de meses anteriores",ingAnt,"","ing_ant"],["Igual: total de ingresos acumulables",total,"sum"],
      ["Deducciones del mes (gastos pagados)",Gd.base],["Más: otras deducciones adicionales",A("otras_ded"),"","otras_ded"],["Más: depreciación",dep,"","depreciacion"],["Más: deducciones de meses anteriores",dedAnt,"","gas_ant"],["Igual: total de deducciones acumuladas",totalDed,"sum"],
      ["Menos: PTU acumulada",-ptu,"","ptu"],["Menos: pérdidas fiscales",-perd,"","perdidas"],["Menos: rendimientos acumulados",-rend,"","rendimientos"],["Igual: base del pago provisional",base,"sum"],
      ["Tarifa art. 96 · "+k+(k>1?" meses":" mes"),"","sub"],["Límite inferior",t.li,"sub"],["Excedente",t.exc,"sub"],["% sobre excedente",t.pct.toFixed(2)+" %","sub"],["Impuesto marginal",t.marg,"sub"],["Cuota fija",t.cuota,"sub"],
      ["ISR determinado",isr],["Menos: ISR retenido del mes",-retMes],["Menos: ISR retenido de meses anteriores",-retAnt,"","isr_ret_ant"],["Menos: pagos provisionales de meses anteriores",-pagosAnt,"","pagos_ant"],["Menos: compensación de ISR a favor",-comp,"","comp"],["ISR neto a pagar",pago,"total"]];
    extra={k};
  }else if(reg==="606"){
    const dep=A("depreciacion"),ded=Gd.base+dep,base=Co.base-ded-ptu-perd,t=tarifa(base,1);isr=t.isr;
    pago=Math.max(0,isr-retMes-comp);
    rows=[["Ingresos cobrados del mes",Co.base],["Deducciones del mes (gastos pagados)",Gd.base],["Más: depreciación",dep,"","depreciacion"],["Igual: deducciones del mes",ded,"sum"],
      ["Menos: PTU",-ptu,"","ptu"],["Menos: pérdidas fiscales",-perd,"","perdidas"],["Igual: base del pago provisional",base,"sum"],
      ["Tarifa art. 96 · mensual","","sub"],["Límite inferior",t.li,"sub"],["Excedente",t.exc,"sub"],["% sobre excedente",t.pct.toFixed(2)+" %","sub"],["Impuesto marginal",t.marg,"sub"],["Cuota fija",t.cuota,"sub"],
      ["ISR determinado",isr],["Menos: ISR retenido",-retMes],["Menos: compensación de ISR a favor",-comp,"","comp"],["ISR neto a pagar",pago,"total"]];
  }else{ // 626F RESICO persona física
    const ing=Co.base,tasa=ing>0?tasaResicoPF(ing):0;isr=Math.round(ing*tasa)/100;
    pago=Math.max(0,isr-retMes-comp);
    rows=[["Ingresos cobrados del mes",ing,"sum"],["Por: tasa RESICO",tasa.toFixed(2)+" %","sub"],
      ["ISR determinado",isr],["Menos: ISR retenido",-retMes],["Menos: compensación de ISR a favor",-comp,"","comp"],["ISR neto a pagar",pago,"total"]];
  }
  return{reg,pago,isr,rows,...extra};
})}
function calcIVA(c,mes){return memo("iva|"+c.id+"|"+mes,()=>{
  const C=suma(c.id,null,mes,mes,"cobr"),G=suma(c.id,null,mes,mes,"gded");
  const ant=num(ajustes(c.id,mes).iva_favor_ant); // solo lo que captura el despacho
  // Prorrateo (hoja IVA PRECIERRE del despacho): si hay ingresos exentos, solo se acredita
  // la parte del IVA de gastos que corresponde a ingresos gravados (16 % y 0 %).
  let ing16=0,ing0=0,ingEx=0;
  for(const x of Object.values(S.movs)){if(x.cliente_id!==c.id||x.mes!==mes||x.tipo!=="ingreso"||est(x)==="I")continue;
    const t=tasaDe(x),b=+x.subtotal||0;if(t==="exento")ingEx+=b;else if(t==="0")ing0+=b;else ing16+=b}
  const totIng=ing16+ing0+ingEx,pctEx=ingEx>0&&totIng>0?Math.round(ingEx/totIng*10000)/10000:0;
  const noAcred=pctEx?Math.round(G.iva*pctEx):0;
  const o={tras:C.iva,ret:C.ivaRet,ivaGastos:G.iva,acred:G.iva-noAcred,noAcred,pctEx,ing16,ing0,ingEx,totIng,ant};o.neto=o.tras-o.ret-o.acred-o.ant;
  o.cargo=Math.max(0,o.neto);o.favor=Math.max(0,-o.neto);return o;
})}
function calc(c,mes){
  const iva=calcIVA(c,mes),regs=(c.regimenes||[]).map(r=>calcISR(c,r,mes));
  const isr=regs.reduce((t,x)=>t+x.pago,0);
  const Gm=suma(c.id,null,mes,mes,"gasto"),ret=Math.max(0,Gm.isrRet)+Math.max(0,Gm.ivaRet);
  const E=suma(c.id,null,mes,mes,"elab"),Co=suma(c.id,null,mes,mes,"cobr");
  const n=Object.values(S.movs).filter(x=>x.cliente_id===c.id&&x.mes===mes).length;
  const notes=[];
  if((c.regimenes||[]).includes("601")&&!num(c.coef)&&!aj(c.id,mes,"601","coef"))notes.push("Falta el coeficiente de utilidad: agrégalo en Editar empresa o en Actualización de precierres.");
  // Ingresos del mes para el resumen: lo que cuenta para ISR en el régimen
  const ingRes=(c.regimenes||[]).includes("601")?E.base:Co.base;
  return{iva,regs,isr,ret,total:isr+iva.cargo+ret,n,E,Co,G:Gm,ing:ingRes,notes};
}
function resumenDe(c,m){const r=calc(c,m),isrReg={};r.regs.forEach(x=>isrReg[x.reg]=x.pago);
  return{total:r.total,isr:r.isr,iva:r.iva.neto,ivaFavor:r.iva.favor,ret:r.ret,isrReg,fecha:hoyISO()}}
function vals(c,m){const p=periodo(c.id,m);if(p.estado==="declarado"&&p.resumen)return{...p.resumen,decl:true};const r=calc(c,m);return{total:r.total,isr:r.isr,iva:r.iva.neto,ivaFavor:r.iva.favor,ret:r.ret,decl:false}}
const totalMes=(c,m)=>vals(c,m).total;
// Límite anual de ingresos RESICO: lo que lleva el año y cuánto le queda
function limiteResico(c,mes){
  const reg=(c.regimenes||[]).find(r=>r==="626"||r==="626F");if(!reg)return null;
  const lim=reg==="626"?num(CFG.limPM):num(CFG.limPF);let suma12=0;
  for(let m=1;m<=mes;m++)suma12+=suma(c.id,reg,m,m,"cobr").base+aj(c.id,m,reg,"otros_ing");
  const conAnt=aj(c.id,mes,reg,"ing_ant")+suma(c.id,reg,mes,mes,"cobr").base+aj(c.id,mes,reg,"otros_ing");
  const usado=Math.max(suma12,conAnt);return{reg,lim,usado,disp:lim-usado,pct:lim?usado/lim:0};
}
const hoyTxt=()=>{const d=new Date();return d.getDate()+" de "+MESES[d.getMonth()].toLowerCase()+" de "+d.getFullYear()};
const finMes=m=>new Date(YEAR,m,0,23,59,59);
const mesTerminado=m=>new Date()>finMes(m);

/* ================= Lectura de CFDI ================= */
function parseCFDI(text){
  const doc=new DOMParser().parseFromString(text,"application/xml");
  if(doc.getElementsByTagName("parsererror").length)throw new Error("xml");
  const c=doc.documentElement;if(!c||c.localName!=="Comprobante")throw new Error("nocfdi");
  const A=(el,n)=>el?el.getAttribute(n):null;
  const kid=(el,n)=>el?[...el.children].find(e=>e.localName===n):null;
  const tfd=doc.getElementsByTagNameNS("*","TimbreFiscalDigital")[0];
  const moneda=A(c,"Moneda")||"MXN",tc=(moneda==="MXN"||moneda==="XXX")?1:(num(A(c,"TipoCambio"))||1);
  const em=kid(c,"Emisor"),re=kid(c,"Receptor"),imp=kid(c,"Impuestos");
  let iva=0,ivaRet=0,isrRet=0;
  if(imp){
    const tr=kid(imp,"Traslados");if(tr)for(const t of tr.children)if(A(t,"Impuesto")==="002")iva+=num(A(t,"Importe"));
    const rt=kid(imp,"Retenciones");if(rt)for(const r of rt.children){const v=num(A(r,"Importe"));if(A(r,"Impuesto")==="001")isrRet+=v;else if(A(r,"Impuesto")==="002")ivaRet+=v}
  }
  const o={uuid:(A(tfd,"UUID")||"").toUpperCase(),tipo:A(c,"TipoDeComprobante"),fecha:(A(c,"Fecha")||"").slice(0,10),
    folio:[A(c,"Serie"),A(c,"Folio")].filter(Boolean).join("-"),
    emRfc:(A(em,"Rfc")||"").toUpperCase(),emNom:A(em,"Nombre")||"",reRfc:(A(re,"Rfc")||"").toUpperCase(),reNom:A(re,"Nombre")||"",
    subtotal:num(A(c,"SubTotal"))*tc,descuento:num(A(c,"Descuento"))*tc,total:num(A(c,"Total"))*tc,
    iva:iva*tc,ivaRet:ivaRet*tc,isrRet:isrRet*tc,metodo:A(c,"MetodoPago")||"PUE",moneda,tc,pagos:[]};
  if(o.tipo==="P"){
    for(const p of doc.getElementsByTagNameNS("*","Pago")){
      const fp=(A(p,"FechaPago")||"").slice(0,10);
      const tcp=num(A(p,"TipoCambioP"))||1;
      for(const d of p.getElementsByTagNameNS("*","DoctoRelacionado")){
        const eq=num(A(d,"EquivalenciaDR"))||1,k=tcp/eq;let base=0,iv=0,ivr=0,isr=0,hay=false;
        for(const t of d.getElementsByTagNameNS("*","TrasladoDR")){hay=true;if(A(t,"ImpuestoDR")==="002"){base+=num(A(t,"BaseDR"));iv+=num(A(t,"ImporteDR"))}}
        for(const r of d.getElementsByTagNameNS("*","RetencionDR")){hay=true;const v=num(A(r,"ImporteDR"));if(A(r,"ImpuestoDR")==="001")isr+=v;else if(A(r,"ImpuestoDR")==="002")ivr+=v}
        o.pagos.push({rel:(A(d,"IdDocumento")||"").toUpperCase(),fecha:fp,imp:num(A(d,"ImpPagado"))*k,folio:[A(d,"Serie"),A(d,"Folio")].filter(Boolean).join("-"),
          base:base*k,iva:iv*k,ivaRet:ivr*k,isrRet:isr*k,hay});
      }
    }
  }
  if(o.tipo==="N"){
    const nom=doc.getElementsByTagNameNS("*","Nomina")[0];
    if(nom){
      const per=kid(nom,"Percepciones"),ded=kid(nom,"Deducciones"),otr=kid(nom,"OtrosPagos");
      o.fecha=(A(nom,"FechaPago")||o.fecha).slice(0,10);
      o.gravado=num(A(per,"TotalGravado"));o.exento=num(A(per,"TotalExento"));
      o.isrNom=num(A(ded,"TotalImpuestosRetenidos"));
      let sub=0;if(otr)for(const op of otr.children){const s=kid(op,"SubsidioAlEmpleo");if(s)sub+=num(A(op,"Importe"))}
      o.subsidio=sub;
    }
  }
  return o;
}
async function leerArchivos(files){
  const out=[];
  for(const f of files){
    const n=f.name.toLowerCase();
    if(n.endsWith(".zip")){
      if(!window.JSZip){try{await cargarScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js")}catch(e){}}
      if(!window.JSZip){out.push({err:"zip"});continue}
      try{const z=await JSZip.loadAsync(f);for(const e of Object.values(z.files))if(!e.dir&&e.name.toLowerCase().endsWith(".xml"))out.push({text:await e.async("string")})}catch(e){out.push({err:"zip"})}
    }else out.push({text:await f.text()});
  }
  return out;
}


/* ================= Sol-Emp: datos de la firma ================= */
const FIRMA={nombre:"Sol-Emp Integradora de Servicios S.C.",lema:"Honestidad y Profesionalismo",
  tel:"2288136386",telTxt:"(228) 813 6386",wa:"522282579452",waTxt:"(228) 257 9452",horario:"Lunes a viernes · 9:00 am a 5:00 pm",correo:"contacto@solemp.com.mx",
  dir:"Helsinki #2, esq. Ciudad del Vaticano, Fracc. Monte Magno, C.P. 91193, Xalapa, Veracruz",
  fb:"https://www.facebook.com/integradorasolemp",tw:"https://twitter.com/Solemp_SC",li:"https://www.linkedin.com/in/sol-emp-integradora-de-servicios-s-c-599046bb/"};
const ICON={
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
  camera:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  out:'<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  truck:'<path d="M3 6h11v9H3z"/><path d="M14 9h4l3 3v3h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  building:'<path d="M5 21V4h10v17"/><path d="M15 9h4v12"/><path d="M8 8h1M11 8h1M8 12h1M11 12h1M8 16h1M11 16h1"/><path d="M3 21h18"/>',
  brief:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18"/>',
  house:'<path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>',
  leaf:'<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19l7-7"/>',
  search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  bell:'<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  eye:'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  pen:'<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  down:'<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  home:'<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  brief:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  calc:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h1M12 12h1M16 12h0M8 16h1M12 16h1M16 16h0"/>',
  phone:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  pin:'<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  bell:'<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
  eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  scale:'<path d="M12 3v18M7 21h10M5 7h14M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  book:'<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7M8 11h7"/>',
  board:'<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8M7 12l3-3 2 2 4-4"/>',
  clip:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  cap:'<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5M22 9v6"/>',
  cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  heart:'<path d="M12 20s-8-4.8-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.2-8 11-8 11z"/>',
  arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
  chat:'<path d="M4 20l1.4-4A8 8 0 1 1 8 18.6z"/><path d="M9 10h6M9 13.5h4"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h0"/>'};
const ic=(n,cls)=>`<svg class="ic${cls?" "+cls:""}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const SERVICIOS=[
  {i:"scale",t:"Consultoría fiscal",d:"Te orientamos para tomar decisiones con el menor costo fiscal posible y siempre dentro de la ley."},
  {i:"shield",t:"Defensa fiscal",d:"Te acompañamos ante requerimientos, revisiones y créditos fiscales, desde la respuesta hasta la resolución."},
  {i:"eye",t:"Vigilancia fiscal",d:"Revisamos tu buzón tributario, tu opinión de cumplimiento y tus obligaciones para que no haya sorpresas."},
  {i:"users",t:"Nóminas y seguridad social",d:"Cálculo y timbrado de nómina, altas, bajas y modificaciones ante el IMSS y el Infonavit."},
  {i:"book",t:"Contabilidad",d:"Registros, conciliaciones y estados financieros al día, con tus declaraciones mensuales y anual en tiempo."},
  {i:"board",t:"Capacitación al personal",d:"Cursos prácticos para que tu equipo administrativo trabaje con orden y cumpla a tiempo."},
  {i:"clip",t:"Trámites",d:"RFC, e.firma, avisos ante el SAT, registros ante el IMSS y gestiones con dependencias locales."},
  {i:"cap",t:"Capacitación profesional",d:"Formación práctica para contadores, estudiantes y recién egresados que quieren crecer en la profesión."}];
const CATALOGO=[
  {per:"PM",ab:"PM RGL",reg:"601",act:"Empresarial / autotransporte / servicios",rf:"Persona moral régimen general de ley"},
  {per:"PM",ab:"PM RESICO",reg:"626",act:"Empresarial",rf:"Persona moral régimen simplificado de confianza"},
  {per:"PF",ab:"PF RGL",reg:"612",act:"Empresarial / servicios",rf:"Régimen de las actividades empresariales y profesionales"},
  {per:"PF",ab:"PF ARREND",reg:"606",act:"Arrendamiento",rf:"Persona física régimen de arrendamiento"},
  {per:"PF",ab:"PF RESICO",reg:"626F",act:"Empresarial / servicios",rf:"Persona física régimen simplificado de confianza"}];
const abrev=(c,r)=>r==="601"?(c.actividad==="Autotransporte"?"PM AUTOTR.":c.actividad==="Servicios"?"PM RGL SERV.":"PM RGL"):(REGS[r]?REGS[r].ab:r);
const activo=c=>c.activo!==false;
function ultimaMod(c){
  let t="";Object.values(S.movs).forEach(x=>{if(x.cliente_id===c.id){const f=(x.creado||x.fecha||"").slice(0,10);if(f>t)t=f}});
  for(let m=1;m<=12;m++){const a=(periodo(c.id,m).ajustes||{})._mod;if(a&&a>t)t=a}
  if(!t)return"—";const[y,mo,d]=t.split("-").map(Number);return`${d} de ${MESES[mo-1].toLowerCase()}${y!==new Date().getFullYear()?" de "+y:""}`;
}
/* Estatus del precierre: "no" = pendiente (rojo) · "cap" = en captura (ámbar: ya meten datos, aún no declaran) · "ok" = actualizado (verde, ya con lo declarado) */
const estAct=(c,m)=>{const a=(periodo(c.id,m).ajustes||{})._act;return a===true?"ok":a?"cap":"no"};
const actualizado=(c,m)=>estAct(c,m)==="ok";
const marcaCap=aj=>{if(aj._act!==true)aj._act="captura"};
const SEM={ok:"sem-ok",cap:"sem-cap",no:"sem-rojo"};
// Si el despacho escribe una cifra a mano, el arrastre automático ya no la toca.
const marcaManual=(aj,reg,key)=>{aj._auto=aj._auto||{};if(!reg&&key==="iva_favor_ant")aj._auto._iva="m";else if(reg)(aj._auto[reg]=aj._auto[reg]||{})[key]="m"};
const FAQ=[
  ["¿Cómo entro a la app?","Con el correo que le diste al despacho. La primera vez toca “Crear mi cuenta”, confirma el enlace que llega a tu correo y después entra con tu contraseña."],
  ["Olvidé mi contraseña","En la pantalla para entrar toca “Olvidé mi contraseña” y te llega un enlace a tu correo para poner una nueva. Revisa también la carpeta de Spam."],
  ["¿Por qué no puedo agregar ingresos o gastos?","Tu contador abre la captura de cada mes. Si está cerrada, o el mes ya pasó a precierre, ya no se pueden agregar datos. Escríbenos si necesitas que la abramos."],
  ["¿Contado, crédito o complemento de pago?","Contado: ya te pagaron (transferencia, tarjeta de crédito o débito). Crédito: todavía no te pagan. Complemento de pago: en este mes te pagaron una factura de otro mes."],
  ["¿Hasta cuándo puedo capturar?","Hasta el último día del mes. Una vez concluido el mes, ya no se puede actualizar ni agregar nada."],
  ["¿Qué es “Pasar a cobrado”?","Cuando facturaste a crédito y después te pagan, toca “Pasar a cobrado” en esa factura. Se registra el complemento de pago en el mes en que te pagaron."],
  ["¿El cálculo de impuestos es el definitivo?","Es un cálculo estimado. El monto final lo revisa y confirma tu contador antes de presentar la declaración."],
  ["¿Alguien más puede ver mi información?","No. Cada cliente solo ve lo suyo; únicamente tu contador tiene acceso a tus datos."]];
const SECS=[["trabajo","Mi panel","calc"],["contacto","Contacto","phone"]];
S.sec=(SECS.find(x=>x[0]===location.hash.slice(1))||SECS[0])[0];
function irA(sec,extra){S.sec=sec;if(extra)Object.assign(S,extra);try{if(location.hash.slice(1)!==sec)history.replaceState(null,"","#"+sec)}catch(e){}render();scrollTo(0,0)}
window.addEventListener("hashchange",()=>{const h=location.hash.slice(1);if(SECS.some(x=>x[0]===h)&&h!==S.sec){S.sec=h;render();scrollTo(0,0)}});
function renderNav(){
  $("#nav .in").innerHTML=SECS.map(([k,l,i])=>`<button data-act="ir" data-s="${k}"${S.sec===k?' aria-current="page"':""}>${ic(i)}<span>${l}</span></button>`).join("");
}
const topMini=()=>`<div class="top-mini"><img class="logo" src="${LOGO}" alt="Sol-EMP Soluciones Empresariales"><span class="chip">${esc(FIRMA.lema)}</span></div>`;
const firma=()=>`<div class="sig"><img class="logo" src="${LOGO}" alt=""><small>${esc(FIRMA.nombre)}<br>${esc(FIRMA.lema)}</small></div>`;
function proximasFechas(){
  const hoy=new Date();hoy.setHours(0,0,0,0);
  const out=[];
  let y=hoy.getFullYear(),m=hoy.getMonth();
  let d=new Date(y,m,17);if(d<hoy)d=new Date(y,m+1,17);
  const pm=new Date(d.getFullYear(),d.getMonth()-1,1);
  out.push({d,t:"Declaración mensual de "+MESES[pm.getMonth()].toLowerCase(),s:"IVA, ISR y retenciones"});
  const d2=new Date(d.getFullYear(),d.getMonth()+1,17),pm2=new Date(d2.getFullYear(),d2.getMonth()-1,1);
  out.push({d:d2,t:"Declaración mensual de "+MESES[pm2.getMonth()].toLowerCase(),s:"IVA, ISR y retenciones"});
  let a=new Date(y,2,31);if(a<hoy)a=new Date(y+1,2,31);out.push({d:a,t:"Anual de personas morales",s:"Ejercicio "+(a.getFullYear()-1)});
  let b=new Date(y,3,30);if(b<hoy)b=new Date(y+1,3,30);out.push({d:b,t:"Anual de personas físicas",s:"Ejercicio "+(b.getFullYear()-1)});
  return out.sort((p,q)=>p.d-q.d).map(x=>({...x,dias:Math.round((x.d-hoy)/864e5)}));
}
function viewInicio(){
  const fs=proximasFechas();
  return`${topMini()}
  <section class="hero-sol">
    <span class="eyebrow">Soluciones empresariales · Xalapa</span>
    <h1>Tu contabilidad e impuestos, en orden y a tiempo.</h1>
    <p>Asesoría y capacitación para que tu negocio cumpla con el SAT sin preocupaciones y crezca con bases firmes.</p>
    <div class="areas"><span>Administración</span><span>Contabilidad</span><span>Impuestos</span><span>Seguridad social</span></div>
    <div class="cta"><button class="btn on-blue" data-act="ir" data-s="contacto">Pedir asesoría</button><button class="btn on-blue-o" data-act="ir" data-s="servicios">Ver servicios</button></div>
  </section>
  <section class="card stack">
    <div class="sec-t"><span class="eyebrow">Agenda fiscal</span><h2>Próximas fechas</h2></div>
    <div class="dates">${fs.map(x=>`<div class="date-row"><div class="dbadge"><b>${x.d.getDate()}</b><span>${MESES[x.d.getMonth()].slice(0,3)}</span></div>
      <div class="info"><strong>${esc(x.t)}</strong><span class="small muted">${esc(x.s)}</span></div>
      <span class="chip ${x.dias<=5?"pay":x.dias<=15?"warn":"mute"}">${x.dias===0?"Hoy":x.dias===1?"Mañana":"En "+x.dias+" días"}</span></div>`).join("")}</div>
    <p class="small muted" style="margin:0">Si la fecha cae en día inhábil, se recorre al siguiente día hábil.</p>
  </section>
  <section class="stack">
    <div class="sec-t"><span class="eyebrow">Nosotros</span><h2>Trabajamos para superar tus expectativas</h2>
      <p>Nuestra cultura gira en torno a la satisfacción de cada cliente. Capacitamos a nuestro equipo de forma continua para darte un servicio de calidad, íntegro y eficiente.</p></div>
    <div class="mvv">
      <div class="card"><h3>${ic("target")} Misión</h3><p>Ser para las empresas una herramienta eficaz y confiable de asesoría y capacitación que impulse su crecimiento económico.</p></div>
      <div class="card"><h3>${ic("eye")} Visión</h3><p>Ser el apoyo fundamental de los negocios en contabilidad, administración e impuestos, para que cumplan sus obligaciones fiscales correctamente y a tiempo.</p></div>
      <div class="card"><h3>${ic("heart")} Valores</h3><p>Honestidad y profesionalismo, servicio de alta calidad, atención cercana al cliente y trabajo en equipo.</p></div>
    </div>
  </section>
  <section class="stack">
    <div class="sec-h"><div class="sec-t"><span class="eyebrow">Servicios</span><h2>Lo que hacemos por ti</h2></div></div>
    <div class="svc-grid">${SERVICIOS.slice(0,4).map(svcCard).join("")}</div>
    <button class="btn full" data-act="ir" data-s="servicios">Ver los ${SERVICIOS.length} servicios</button>
  </section>
  ${firma()}`;
}
const svcCard=x=>`<button class="svc" data-act="pedir" data-t="${esc(x.t)}"><span class="ib">${ic(x.i)}</span><h3>${esc(x.t)}</h3><p>${esc(x.d)}</p><span class="more">Pedir información ${ic("arrow")}</span></button>`;
function viewServicios(){
  return`${topMini()}
  <div class="sec-t"><span class="eyebrow">Servicios</span><h2 style="font-size:1.6rem">Administración, contabilidad e impuestos</h2>
    <p>Elige un servicio para pedir información; te contestamos a la brevedad.</p></div>
  <div class="svc-grid">${SERVICIOS.map(svcCard).join("")}</div>
  <section class="hero-sol" style="gap:14px">
    <h2 style="color:#fff;font-size:1.3rem">¿No sabes qué servicio necesitas?</h2>
    <p>Cuéntanos tu situación y te decimos cómo podemos ayudarte.</p>
    <button class="btn on-blue" data-act="ir" data-s="contacto">Solicitar asesoría</button>
  </section>
  ${firma()}`;
}
function viewContacto(){
  const maps="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(FIRMA.dir);
  return`<div class="mid">${topMini()}
  <div class="sec-t"><span class="eyebrow">Contacto</span><h2 style="font-size:1.6rem">Estamos para ayudarte</h2><p>Llámanos o escríbenos.</p></div>
  <section class="card ct-list">
    <a class="ct" href="tel:+52${FIRMA.tel}"><span class="ib">${ic("phone")}</span><span class="info"><span class="small muted">Teléfono</span><b>${FIRMA.telTxt}</b></span><span class="go">${ic("arrow")}</span></a>
    <a class="ct" href="https://wa.me/${FIRMA.wa}" target="_blank" rel="noopener"><span class="ib">${ic("chat")}</span><span class="info"><span class="small muted">WhatsApp</span><b>${FIRMA.waTxt}</b></span><span class="go">${ic("arrow")}</span></a>
    <a class="ct" href="mailto:${FIRMA.correo}"><span class="ib">${ic("mail")}</span><span class="info"><span class="small muted">Correo</span><b>${FIRMA.correo}</b></span><span class="go">${ic("arrow")}</span></a>
    <a class="ct" href="${maps}" target="_blank" rel="noopener"><span class="ib">${ic("pin")}</span><span class="info"><span class="small muted">Oficina · abrir en mapas</span><b>${esc(FIRMA.dir)}</b></span><span class="go">${ic("arrow")}</span></a>
    <div class="ct"><span class="ib">${ic("clock")}</span><span class="info"><span class="small muted">Horario</span><b>${FIRMA.horario}</b></span></div>
  </section>
  <section class="card stack">
    <div class="sec-t"><h2 style="font-size:1.15rem">Solicita una asesoría</h2><p class="small">Llena tus datos y se arma el mensaje listo para enviar.</p></div>
    <form id="fContacto">
      <div class="field"><label for="ctNom">Nombre</label><input id="ctNom" name="nombre" required autocomplete="name"></div>
      <div class="two"><div class="field"><label for="ctTel">Teléfono</label><input id="ctTel" name="tel" inputmode="tel" autocomplete="tel"></div>
        <div class="field"><label for="ctSvc">Servicio</label><select id="ctSvc" name="servicio">${SERVICIOS.map(x=>`<option${x.t===S.svcPedido?" selected":""}>${esc(x.t)}</option>`).join("")}<option${!S.svcPedido?" selected":""}>Otro</option></select></div></div>
      <div class="field"><label for="ctMsg">¿En qué te ayudamos?</label><textarea id="ctMsg" name="mensaje" rows="4"></textarea></div>
      <button class="btn primary full" type="submit">Preparar mensaje</button>
    </form>
  </section>
  <section class="stack">
    <div class="sec-t"><h2 style="font-size:1.1rem">Síguenos</h2></div>
    <div class="social"><a href="${FIRMA.fb}" target="_blank" rel="noopener"><span class="dot">f</span>Facebook</a><a href="${FIRMA.tw}" target="_blank" rel="noopener"><span class="dot">X</span>X (Twitter)</a><a href="${FIRMA.li}" target="_blank" rel="noopener"><span class="dot">in</span>LinkedIn</a></div>
  </section>
  ${firma()}</div>`;
}




/* ================= Leer Excel (.xlsx) o CSV desde el navegador ================= */
async function leerLibro(file){return leerHoja(file,true)}
async function leerHoja(file,todas){
  const buf=new Uint8Array(await file.arrayBuffer());
  if(/\.csv$/i.test(file.name)||buf[0]!==0x50){const t=new TextDecoder().decode(buf);const sep=t.split("\n")[0].includes(";")?";":",";
    const csv=t.split(/\r?\n/).map(l=>{const o=[];let cur="",q=false;for(let i=0;i<l.length;i++){const ch=l[i];if(q){if(ch==='"'&&l[i+1]==='"'){cur+='"';i++}else if(ch==='"')q=false;else cur+=ch}else if(ch==='"')q=true;else if(ch===sep){o.push(cur);cur=""}else cur+=ch}o.push(cur);return o});return todas?[{name:file.name,rows:csv}]:csv}
  const dv=new DataView(buf.buffer);let e=buf.length-22;while(e>=0&&dv.getUint32(e,true)!==0x06054b50)e--;if(e<0)throw new Error("El archivo no es un Excel válido");
  let p=dv.getUint32(e+16,true);const n=dv.getUint16(e+10,true),files={};const dec=new TextDecoder();
  for(let i=0;i<n;i++){const met=dv.getUint16(p+10,true),cs=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true);
    files[dec.decode(buf.subarray(p+46,p+46+nl))]={met,cs,lo};p+=46+nl+xl+cl}
  const leer=async name=>{const f=files[name];if(!f)return null;const ln=dv.getUint16(f.lo+26,true),lx=dv.getUint16(f.lo+28,true),d=buf.subarray(f.lo+30+ln+lx,f.lo+30+ln+lx+f.cs);
    if(f.met===0)return dec.decode(d);const st=new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"));return await new Response(st).text()};
  const P=t=>new DOMParser().parseFromString(t,"application/xml");
  const ssT=await leer("xl/sharedStrings.xml"),ss=ssT?[...P(ssT).getElementsByTagName("si")].map(si=>[...si.getElementsByTagName("t")].map(t=>t.textContent).join("")):[];
  let hojas=[];
  try{const wb=P(await leer("xl/workbook.xml")),rl=P(await leer("xl/_rels/workbook.xml.rels")),R={};
    for(const r of rl.getElementsByTagName("Relationship"))R[r.getAttribute("Id")]=r.getAttribute("Target");
    for(const sh of wb.getElementsByTagName("sheet")){const id=sh.getAttribute("r:id")||sh.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships","id");let t=R[id]||"";t=t.replace(/^\/?xl\//,"");if(t&&!t.startsWith("/"))hojas.push({name:sh.getAttribute("name"),path:"xl/"+t.replace(/^\//,"")})}}catch(_){}
  if(!hojas.length)hojas=Object.keys(files).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a,b)=>parseInt(a.match(/\d+/))-parseInt(b.match(/\d+/))).map((k,i)=>({name:"Hoja"+(i+1),path:k}));
  const out=[];
  for(const h of hojas){const txt=await leer(h.path);if(!txt)continue;out.push({name:h.name,rows:hojaRows(P(txt),ss)})}
  if(todas)return out;return out.length?out[0].rows:[];
}
function hojaRows(doc,ss){const rows=[];
  for(const c of doc.getElementsByTagName("c")){const ref=c.getAttribute("r")||"",m=ref.match(/^([A-Z]+)(\d+)$/);if(!m)continue;
    const col=[...m[1]].reduce((a,ch)=>a*26+ch.charCodeAt(0)-64,0)-1,row=+m[2]-1,t=c.getAttribute("t"),v=c.getElementsByTagName("v")[0];
    let val=t==="s"?ss[+(v&&v.textContent)]:t==="inlineStr"?[...c.getElementsByTagName("t")].map(x=>x.textContent).join(""):v?v.textContent:"";
    if(t!=="s"&&t!=="inlineStr"&&t!=="str"&&val!==""&&!isNaN(+val))val=+val;
    (rows[row]=rows[row]||[])[col]=val}
  return Array.from(rows,r=>r||[]);
}
function pedirArchivo(cb){const i=document.createElement("input");i.type="file";i.accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv";i.onchange=()=>{if(i.files[0])cb(i.files[0])};i.click()}
const numX=v=>typeof v==="number"?v:v==null||String(v).trim()===""||/^[—–-]$/.test(String(v).trim())?null:(x=>isNaN(x)?null:x)(+String(v).replace(/[$,\s]/g,""));


/* ================= Importar ingresos y gastos desde Excel ================= */
const IMP_COLS={tipo:["tipo","movimiento","ingreso/gasto","tipo de movimiento"],fecha:["fecha","fecha de emision","fecha emision","fecha de la factura","dia"],
  concepto:["concepto","descripcion","detalle","nombre","razon social","cliente","proveedor","emisor","receptor"],rfc:["rfc","rfc emisor","rfc receptor","rfc cliente","rfc proveedor"],
  subtotal:["importe sin iva","subtotal","sub total","importe","base","monto","valor"],iva:["iva","iva trasladado","iva 16%","iva 16","impuesto"],total:["total","importe total","monto total"],
  tasa:["tasa","tasa iva","tasa de iva","% iva"],forma:["forma","estatus","cobro","cobrado","forma de pago","metodo de pago","f"],pagada:["pagada","pagado","ya la pague","pagada (si/no)","deducible"],
  iva_ret:["iva retenido","ret iva","retencion iva","iva ret"],isr_ret:["isr retenido","ret isr","retencion isr","isr ret"],nota:["nota","notas","comentario","observaciones"]};
const normH=t=>String(t||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[.:*]/g,"").replace(/\s+/g," ").trim();
function fechaDe(v){
  if(typeof v==="number"&&v>20000&&v<80000){const d=new Date(Math.round((v-25569)*86400000));return d.toISOString().slice(0,10)}
  const t=String(v||"").trim();let m;
  if((m=t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)))return`${m[1]}-${m[2].padStart(2,"0")}-${m[3].padStart(2,"0")}`;
  if((m=t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/))){const y=m[3].length===2?"20"+m[3]:m[3];return`${y}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`}
  return null}
function leerMovs(rows,tipoDef){
  let hi=-1,map={};
  for(let i=0;i<Math.min(rows.length,25);i++){const h=(rows[i]||[]).map(normH),mm={};
    for(const[k,syn]of Object.entries(IMP_COLS)){const j=h.findIndex(x=>syn.includes(x));if(j>=0&&!Object.values(mm).includes(j))mm[k]=j}
    if(("subtotal" in mm||"total" in mm)&&Object.keys(mm).length>=2){hi=i;map=mm;break}}
  if(hi<0)return{error:"No encontré las columnas. El Excel necesita al menos una columna de IMPORTE (o SUBTOTAL o TOTAL) con su encabezado."};
  const out=[];let omit=0;
  for(const r of rows.slice(hi+1)){if(!r||!r.some(v=>v!==undefined&&v!==""))continue;
    const g=k=>k in map?r[map[k]]:undefined;
    const tt=normH(g("tipo"));const tipo=/^(g|e|c|egreso|gasto|compra)/.test(tt)&&!/cobr/.test(tt)?"gasto":/^(i|v|ingreso|venta)/.test(tt)?"ingreso":tipoDef;
    if(!tipo){omit++;continue}
    const tz=normH(g("tasa"));let tasa=/exent/.test(tz)?"exento":/^0(\.0+)?%?$|^0 ?%$/.test(tz)?"0":"16";
    let sub=numX(g("subtotal")),iva=numX(g("iva")),tot=numX(g("total"));
    if(sub===null&&tot!==null){sub=tasa==="16"?(iva!==null?tot-iva:tot/(1+CFG.iva/100)):tot}
    if(sub===null||!sub){omit++;continue}
    if(iva===null)iva=tasa==="16"?Math.round(sub*CFG.iva)/100:0;else if(!g("tasa"))tasa=Math.abs(iva-sub*CFG.iva/100)<1?"16":iva===0?"0":"manual";
    const fz=normH(g("forma"));const estatus=tipo==="ingreso"?(/credit|^1$|pendiente|no cobr|ppd/.test(fz)?"I":/^ma$|anterior|complement/.test(fz)?"MA":"C"):null;
    const pz=normH(g("pagada"));const pagada="pagada" in map?!/^(no|n|0|false|pendiente)$/.test(pz):true;
    out.push({tipo,fecha:fechaDe(g("fecha")),concepto:String(g("concepto")??"").trim()||(tipo==="ingreso"?"Ingreso":"Gasto"),rfc:String(g("rfc")??"").trim().toUpperCase(),
      subtotal:Math.round(sub*100)/100,iva:Math.round(iva*100)/100,tasa,estatus,pagada,iva_ret:numX(g("iva_ret")),isr_ret:numX(g("isr_ret")),nota:String(g("nota")??"").trim()||null})}
  return{filas:out,omit,cols:Object.keys(map)}}
/* Respaldo completo: toda la información del despacho en un solo Excel (empresas, facturas y precierres) */
function respaldoCompleto(snap){
  if(snap){ // respaldo automático: se arma el mismo Excel con los datos guardados ese día
    const g={clientes:S.clientes,movs:S.movs,periodos:S.periodos};
    S.clientes=Object.fromEntries((snap.clientes||[]).map(c=>[c.id,c]));
    S.movs=Object.fromEntries((snap.movimientos||[]).map(m=>{["subtotal","iva","iva_ret","isr_ret"].forEach(k=>m[k]=+m[k]||0);return[m.id,m]}));
    S.periodos=Object.fromEntries((snap.periodos||[]).filter(p=>+p.anio===YEAR).map(p=>[pkey(p.cliente_id,p.mes),p]));MEMO={};
    try{return respaldoCompleto()}finally{Object.assign(S,g);MEMO={}}}
  const cs=Object.values(S.clientes).sort((a,b)=>String(a.grupo||"").localeCompare(String(b.grupo||""))||a.nombre.localeCompare(b.nombre));
  const titulo=(H,t,n)=>{H.set(0,0,t,"banner");for(let k=1;k<n;k++)H.set(0,k,"","banner");H.merge(0,0,0,n-1);H.h[0]=30;H.set(1,0,"Respaldo generado el "+fechaLarga()+" · App Sol-EMP","nota");H.merge(1,0,1,n-1)};
  const E=new XL.Hoja("Empresas");const ce=["GRUPO","EMPRESA","RFC","RÉGIMEN","CORREO DEL CLIENTE","COEFICIENTE","ACTIVA"];E.w=[22,34,16,30,32,13,10];titulo(E,"EMPRESAS",ce.length);ce.forEach((t,i)=>E.set(3,i,t,"enc"));
  cs.forEach((c,i)=>[c.grupo||"",c.nombre,c.rfc||"",(c.regimenes||[]).map(r=>r+" "+(REGS[r]?REGS[r].n:"")).join(" / "),c.email_cliente||"",+c.coef||0,activo(c)?"Sí":"No"].forEach((v,j)=>E.set(4+i,j,v,j===5?"coef":"celda")));
  const F=new XL.Hoja("Facturas");const cf=["EMPRESA","AÑO","MES","FECHA","TIPO","RÉGIMEN","CONCEPTO","RFC","IMPORTE SIN IVA","IVA","IVA RETENIDO","ISR RETENIDO","ESTATUS","CAPTURÓ","NOTA"];F.w=[30,8,12,12,10,10,34,16,16,14,14,14,10,11,28];titulo(F,"FACTURAS (INGRESOS Y GASTOS)",cf.length);cf.forEach((t,i)=>F.set(3,i,t,"enc"));
  const ms=Object.values(S.movs).filter(m=>S.clientes[m.cliente_id]).sort((a,b)=>S.clientes[a.cliente_id].nombre.localeCompare(S.clientes[b.cliente_id].nombre)||a.anio-b.anio||a.mes-b.mes||String(a.fecha).localeCompare(String(b.fecha)));
  ms.forEach((m,i)=>[S.clientes[m.cliente_id].nombre,m.anio,MESES[m.mes-1],(m.fecha?String(m.fecha).split("-").reverse().join("/"):""),m.tipo==="ingreso"?"Ingreso":"Gasto",m.regimen||"",m.concepto||"",m.rfc||"",+m.subtotal||0,+m.iva||0,+m.iva_ret||0,+m.isr_ret||0,m.estatus||"",m.capturado_por==="cliente"?"Cliente":"Despacho",m.nota||""].forEach((v,j)=>F.set(4+i,j,v,j>=8&&j<=11?"dinero":"celda")));
  if(!ms.length)F.set(4,0,"Sin facturas capturadas","celda");
  const P=new XL.Hoja("Precierres");const cp=["EMPRESA","MES","ESTADO","ESTATUS","RÉGIMEN","ING. MESES ANT.","DEDUC. MESES ANT.","PAGOS PROV. ANT.","ISR RET. ANT.","PTU","PÉRDIDAS","DEPRECIACIÓN","IVA A FAVOR ANT."];P.w=[30,12,12,14,10,17,17,16,14,14,14,14,16];titulo(P,"PRECIERRES Y ACUMULADOS",cp.length);cp.forEach((t,i)=>P.set(3,i,t,"enc"));
  let R=4;for(const c of cs)for(let m=1;m<=12;m++){const p=S.periodos[pkey(c.id,m)];if(!p)continue;const a=p.ajustes||{};const st=estAct(c,m);
    for(const reg of (c.regimenes||[])){const x=a[reg]||{};[c.nombre,MESES[m-1],p.estado||"",st==="ok"?"Actualizado":st==="cap"?"En captura":"Pendiente",reg,num(x.ing_ant),num(x.gas_ant),num(x.pagos_ant),num(x.isr_ret_ant),num(x.ptu),num(x.perdidas),num(x.depreciacion),num(a.iva_favor_ant)].forEach((v,j)=>P.set(R,j,v,j>=5?"dinero":"celda"));R++}}
  descargar(("RESPALDO-SOL-EMP-"+(S._fechaResp||hoyISO())).toUpperCase()+".xlsx",XL.libro([E,F,P]));
  toast("Respaldo descargado: empresas, "+ms.length+" facturas y precierres",4000);
}
function plantillaMovs(){
  const H=new XL.Hoja("Mis facturas");H.w=[12,13,34,16,16,13,13,14,12,13,13,28];
  H.set(0,0,"MIS INGRESOS Y GASTOS · "+MESES[S.m-1].toUpperCase()+" "+YEAR,"banner");for(let k=1;k<12;k++)H.set(0,k,"","banner");H.merge(0,0,0,11);H.h[0]=30;
  H.set(1,0,"Una fila por factura. TIPO: Ingreso o Gasto · TASA IVA: 16, 0 o Exento · FORMA (ingresos): Contado, Crédito o MA (cobro de meses anteriores) · PAGADA (gastos): Sí o No. Las retenciones son opcionales.","nota");H.merge(1,0,1,11);H.h[1]=34;
  ["TIPO","FECHA","CONCEPTO","RFC","IMPORTE SIN IVA","TASA IVA","IVA","FORMA","PAGADA","IVA RETENIDO","ISR RETENIDO","NOTA"].forEach((t,i)=>H.set(3,i,t,"enc"));
  const ej=[["Ingreso",`01/${String(S.m).padStart(2,"0")}/${YEAR}`,"Ejemplo: venta o servicio","",10000,16,1600,"Contado","","","",""],["Gasto",`02/${String(S.m).padStart(2,"0")}/${YEAR}`,"Ejemplo: compra de material","",2000,16,320,"","Sí","","",""]];
  ej.forEach((r,i)=>r.forEach((v,j)=>H.set(4+i,j,v,typeof v==="number"?"amarillo":"celda")));
  descargar(("FACTURAS-"+MESES[S.m-1]+"-"+YEAR).toUpperCase()+".xlsx",XL.libro([H]));
}

/* ================= Formatos del despacho (precierres por régimen, actualización, IVA) ================= */
const MESN=["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const ACT_SYN=[["ing_ant",/ingresos acumulables|^ing\.? ?meses ant/],["otros_ing",/^otros ingresos/],["gas_ant",/deducc\.? acumulables|^ded\.? ?meses ant/],["otras_ded",/^otras deduc/],
  ["depreciacion",/^depreciacion/],["coef",/^coef/],["ptu",/^p\.?t\.?u/],["perdidas",/^perdidas/],["rendimientos",/^rendimientos/],["pagos_ant",/^pagos provis|^pp ant/],
  ["isr_ret_ant",/^isr retenido|^isr ret\.? ?mes/],["comp",/^compe?n?sacion|^comp\.? isr/],["iva_favor_ant",/saldo a favor de iva/]];
const normT=t=>String(t??"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/\s+/g," ").trim();
function mesDeTexto(rows,nombre){
  const m=String(nombre||"").match(/mes\s*\(?\s*(\d{1,2})\s*\)?/i);if(m&&+m[1]>=1&&+m[1]<=12)return{mes:+m[1]};
  for(const r of rows.slice(0,12))for(const v of r||[]){const t=normT(v);const i=MESN.findIndex(x=>new RegExp("\\b"+x+"\\b").test(t));if(i>=0){const y=t.match(/20\d\d/);return{mes:i+1,anio:y?+y[0]:null}}}
  return{};
}
function regHint(txt){const t=normT(txt);
  if(/resico/.test(t))return/p\.?\s?m|moral|pm ?resico|pmresico/.test(t)?"626":"626F";
  if(/arrend/.test(t))return"606";
  if(/p\.?\s?f\.?\s|fisica|pf ?rgl|actividades empresariales/.test(t))return"612";
  if(/p\.?\s?m\.?\s|moral|pm ?rgl|general de ley/.test(t))return"601";return null}
function nombreHoja(rows){for(const r of rows.slice(0,3))for(const v of r||[]){const t=String(v??"").trim();if(t&&isNaN(+t)&&!/precierre|nombre del contribuyente|actualizaci|^c=|fecha|:$/i.test(t)&&!/^(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i.test(t)&&t.length<60)return t}return""}
function empPorNombre(nombre,reg,lista){
  const n=normT(nombre).replace(/\b(sa|de|cv|s|a|c|v|rl|sc|y)\b/g,"").trim();const L=lista.filter(c=>!reg||(c.regimenes||[]).includes(reg));
  const pts=c=>{const t=normT(c.nombre+" "+(c.titular||"")+" "+(c.grupo||""));if(!n)return 0;if(t.includes(n))return 3;const w=n.split(" ").filter(x=>x.length>2);return w.filter(x=>t.includes(x)).length/(w.length||1)};
  let best=null,bp=0;for(const c of(L.length?L:lista)){const p=pts(c);if(p>bp){bp=p;best=c}}
  return bp>=0.5?best:(L.length===1?L[0]:null)}
function fechaCelda(v){if(typeof v==="number"&&v>36000&&v<60000){const d=new Date(Math.round((v-25569)*86400000));return d.toISOString().slice(0,10)}
  const m=String(v??"").match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);if(m){const y=m[3].length===2?"20"+m[3]:m[3];if(+m[2]>=1&&+m[2]<=12)return`${y}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`}return null}
/* Lee el bloque "Cálculo de ISR" del precierre (todos los formatos del despacho) y saca lo que pasa al mes siguiente */
function leerCierre(R){
  const hall={},ult={};const L=(re,k,ultimo)=>({re,k,ultimo});
  const REG=[L(/^(igual: )?total (de )?ingresos( acumulables)?$|^ingresos ac\.? totales$/,"ing"),L(/^ingresos acum\.?$/,"ingPF",true),
    L(/^(igual: )?total (de )?deducciones acumuladas$|^deducciones ac\.? totales$/,"ded"),L(/^deducc\.? acum\.?$/,"dedPF",true),
    L(/^(menos: )?p\.? ?t\.? ?u\.?( acumulada)?$/,"ptu"),L(/^(menos: )?perdidas fiscales$/,"perd"),L(/^isr retenido (acumulado|o rendim\.? acum\.?)$/,"ret"),
    L(/^(menos: )?pagos provisionales de p\.? ?anter\.?$|^menos pp ant\.?$|^isr a cargo meses anteriores$/,"pp"),
    L(/^isr neto a pagar$|^isr por pagar$|^isr neto$/,"neto"),L(/^isr determi?n?a?do$|^isr$/,"isr"),L(/^base( del pago provisional)?$/,"base")];
  const n=Math.min(R.length,1400);
  for(let i=0;i<n;i++){const r=R[i]||[];
    for(let j=0;j<Math.min(r.length,45);j++){const t=normT(r[j]);if(!t||t.length<3||numX(r[j])!==null)continue;
      if(t==="iva a favor"&&hall.iva===undefined){let v=null;for(let q=j+1;q<j+5&&v===null;q++)v=numX(r[q]);if(v===null)v=numX((R[i+1]||[])[j]);if(v!==null)hall.iva=Math.abs(v);continue}
      const m=REG.find(x=>x.re.test(t));if(!m)continue;
      let v=null;for(let q=j+1;q<Math.min(r.length,j+6)&&v===null;q++)v=numX(r[q]);
      if(v===null)continue;if(m.ultimo||hall[m.k]===undefined)hall[m.k]=v}}
  const ing=hall.ing??hall.ingPF,ded=hall.ded??hall.dedPF;if(ing===undefined)return null;
  let ptu=hall.ptu??0;if(hall.ptu===undefined&&ded!==undefined&&hall.base!==undefined){const d=ing-ded-hall.base;if(d>0.5)ptu=Math.round(d*100)/100}
  const pp=hall.pp??0,neto=hall.neto!==undefined?hall.neto:(hall.isr!==undefined?hall.isr-pp:0);
  const o={ing_ant:Math.round(ing*100)/100,ptu,perdidas:hall.perd??0,isr_ret_ant:hall.ret??0};if(hall.isr!==undefined&&(hall.pp!==undefined||hall.isr>0))o.pagos_ant=Math.round(Math.max(pp,hall.isr));else if(hall.pp!==undefined||hall.neto!==undefined)o.pagos_ant=Math.round(pp+Math.max(0,neto));
  if(ded!==undefined)o.gas_ant=Math.round(ded*100)/100;
  return{o,iva:hall.iva};
}
function leerPrecierreHoja(h){
  const R=h.rows;let hr=-1;
  for(let i=0;i<Math.min(R.length,40);i++)if((R[i]||[]).some(v=>normT(v)==="facturas elaboradas")){hr=i;break}
  if(hr<0)return null;
  const H=(R[hr]||[]).map(normT),Sb=(R[hr+1]||[]).map(normT),col=(arr,t,desde=0,hasta=999)=>{for(let j=desde;j<Math.min(arr.length,hasta);j++)if(arr[j]===t||(t instanceof RegExp&&t.test(arr[j]||"")))return j;return -1};
  const cElab=col(H,"facturas elaboradas"),cCob=col(H,"facturas cobradas"),cGas=col(H,/gastos pagados/);
  const cConc=Math.max(0,col(H,"concepto")),cF=col(H,"f")>=0?col(H,"f"):cConc+1,cRet=col(H,"ret");
  const iImp=col(Sb,"importe",cElab,cCob>0?cCob:999),iIva=col(Sb,/^iva$/,iImp+1,cCob>0?cCob:999),iTasa=col(Sb,/tasa/,iImp+1,cCob>0?cCob:999);
  const iCob=cCob>=0?col(Sb,"importe",cCob):-1;
  const gConc=col(Sb,"concepto",cElab+1),gImp=col(Sb,"importe",(gConc>=0?gConc:cGas)+0),gIva=col(Sb,/^iva$/,gImp+1),gRI=col(Sb,/retencion iva/,gImp+1),gRS=col(Sb,/retencion isr/,gImp+1);
  if(iImp<0&&gImp<0)return null;
  const mm=mesDeTexto(R,h.name),nom=nombreHoja(R),reg=regHint(h.name)||regHint(R.slice(0,4).flat().join(" "))||((cRet>=0)?"612":null);
  const movs=[];
  for(let i=hr+2;i<R.length;i++){const r=R[i]||[];
    const conc=String(r[cConc]??"").trim(),imp=iImp>=0?numX(r[iImp]):null;
    if(iCob>=0&&imp===null&&!conc&&numX(r[iCob])!==null)break;               // fila de totales
    if(/^(total|suma|isr probable|iva probable)/i.test(conc))break;
    if(imp){let f=normT(r[cF]);const est=f==="1"||f==="2"?"I":f==="ma"?"MA":"C";
      let iva=iIva>=0?numX(r[iIva]):null;const tasaV=iTasa>=0?numX(r[iTasa]):null;
      if(iva===null)iva=tasaV!==null?Math.round(imp*(tasaV>1?tasaV/100:tasaV)*100)/100:Math.round(imp*CFG.iva)/100;
      const ret=cRet>=0&&/^si/.test(normT(r[cRet]));
      let fe=fechaCelda(conc);if(!fe)for(let j=0;j<iImp;j++){if(j===cConc)continue;const d=fechaCelda(r[j]);if(d){fe=d;break}}
      movs.push({tipo:"ingreso",concepto:conc||"Ingreso",estatus:est,subtotal:Math.round(imp*100)/100,iva:Math.round(iva*100)/100,tasa:iva===0?"0":Math.abs(iva-imp*CFG.iva/100)<1?"16":"manual",
        iva_ret:ret?Math.round(imp*0.10666667*100)/100:null,isr_ret:ret?Math.round(imp*0.10*100)/100:null,fechaDoc:fe,rfc:"",pagada:true})}
    const gi=gImp>=0?numX(r[gImp]):null;
    if(gi){const gc=gConc>=0?String(r[gConc]??"").trim():"";let gv=gIva>=0?numX(r[gIva]):null;if(gv===null)gv=Math.round(gi*CFG.iva)/100;
      let fe=null;if(gConc>=0){const d=fechaCelda(gc);if(d)fe=d}
      movs.push({tipo:"gasto",concepto:gc||"Gasto",estatus:null,subtotal:Math.round(gi*100)/100,iva:Math.round(gv*100)/100,tasa:gv===0?"0":Math.abs(gv-gi*CFG.iva/100)<1?"16":"manual",
        iva_ret:gRI>=0?numX(r[gRI]):null,isr_ret:gRS>=0?numX(r[gRS]):null,fechaDoc:fe,rfc:"",pagada:true})}
  }
  if(!movs.length)return null;
  return{tipo:"mov",hoja:h.name,nombre:nom,reg,mes:mm.mes||null,anio:mm.anio||null,movs,cierre:leerCierre(R)};
}
function leerActHoja(h){
  const R=h.rows;let hm=-1,cols={};
  for(let i=0;i<Math.min(R.length,15);i++){const c={};(R[i]||[]).forEach((v,j)=>{const k=MESN.indexOf(normT(v));if(k>=0)c[j]=k+1});if(Object.keys(c).length>=6){hm=i;cols=c;break}}
  if(hm<0)return null;
  const porMes={};let n=0;
  for(let i=hm+1;i<R.length;i++){const r=R[i]||[];const lab=normT(r[0]);const kk=ACT_SYN.find(([,re])=>re.test(lab));if(!kk)continue;
    for(const[j,m]of Object.entries(cols)){const v=numX(r[+j])??numX(r[+j+1]);if(v){(porMes[m]=porMes[m]||{})[kk[0]]=v;n++}}}
  const top=R.slice(0,4).flat().join(" ");
  return{tipo:"act",hoja:h.name,nombre:nombreHoja(R),reg:regHint(top),porMes,n,auto:/autotransporte|atutransporte/i.test(top)?normT((R[1]||[])[10]):null};
}
function leerIvaHoja(h){
  const R=h.rows;let hm=-1,cols={};
  for(let i=0;i<Math.min(R.length,10);i++){const c={};(R[i]||[]).forEach((v,j)=>{const k=MESN.indexOf(normT(v));if(k>=0)c[j]=k+1});if(Object.keys(c).length>=6){hm=i;cols=c;break}}
  if(hm<0)return null;
  const MAP=[["ing16",/^ingresos cobrados al 16/],["ing0",/^ingresos cobrados al 0/],["ingEx",/^ingresos cobrados exent/],["gas16",/^gastos pagados al 16/],["gas8",/^gastos pagados al 8/],["gas0",/^gastos pagados al 0/],["gasEx",/^gastos exent/],["ivaRet",/^iva retenido/]];
  let descI=-1,descG=-1;const filas={};
  for(let i=hm+1;i<Math.min(R.length,40);i++){const l=normT((R[i]||[])[0]);const k=MAP.find(([,re])=>re.test(l));if(k&&!(k[0] in filas))filas[k[0]]=i;
    if(/descuentos/.test(l)){if(descI<0&&!("gas16" in filas))descI=i;else if(descG<0&&"gas16" in filas)descG=i}}
  if(!("ing16" in filas))return null;
  const porMes={};let n=0;
  for(const[j,m]of Object.entries(cols)){const o={};const g=i=>i>=0?numX((R[i]||[])[+j]):null;
    for(const[k]of MAP){const v=g(filas[k]??-1);if(v)o[k]=v}const dI=g(descI),dG=g(descG);if(dI)o.descI=dI;if(dG)o.descG=dG;
    if(Object.keys(o).length){porMes[m]=o;n++}}
  return n?{tipo:"iva",hoja:h.name,nombre:"",reg:null,porMes,n}:null;
}
function detectarDespacho(libro){
  const out=[];
  for(const h of libro){const p=leerPrecierreHoja(h);if(p){out.push(p);continue}
    const a=leerActHoja(h);if(a&&a.n){out.push(a);continue}
    const v=leerIvaHoja(h);if(v){out.push(v);continue}
    // Formatos sin facturas reconocibles (PF, RESICO…): al menos se toman los totales del cálculo
    const ci=leerCierre(h.rows);if(ci&&ci.o.ing_ant>0){const mm=mesDeTexto(h.rows,h.name),R=h.rows,t=R.slice(0,6).flat().join(" ");
      out.push({tipo:"mov",hoja:h.name,nombre:nombreHoja(R),reg:regHint(h.name)||regHint(t)||null,mes:mm.mes||null,anio:mm.anio||null,movs:[],cierre:ci,soloCierre:true})}}
  // Libros con una hoja por mes (MES(1)…MES(12)): solo se ofrece la hoja del mes que se está viendo (o la última con datos antes de ese mes)
  const porMes=out.filter(x=>x.tipo==="mov"&&/^mes\s*\(/i.test(String(x.hoja).trim()));
  if(porMes.length>1){const meta=S.m;const conDatos=porMes.filter(x=>x.mes&&x.mes<=meta&&(x.movs.length||x.cierre));
    const elegido=conDatos.find(x=>x.mes===meta)||conDatos.sort((a,b)=>b.mes-a.mes)[0];
    return out.filter(x=>!porMes.includes(x)||x===elegido)}
  return out;
}


function mostrarDespacho(bl,archivo){
  const c=S.clientes[S.cid]||clientesOrden()[0],adm=esAdmin()&&!S.preview,mail=(c.email_cliente||"").toLowerCase();
  const grupo=Object.values(S.clientes).filter(x=>mail&&(x.email_cliente||"").toLowerCase()===mail);
  const lista=adm?clientesOrden():grupo.length?grupo:[c];
  bl=bl.filter(x=>adm||x.tipo==="mov");
  bl.forEach(x=>{const pool=grupo.length?grupo:[c];x.empId=(empPorNombre(x.nombre,x.reg,pool)||(x.reg&&pool.find(e=>(e.regimenes||[]).includes(x.reg)))||(adm&&x.nombre&&empPorNombre(x.nombre,x.reg,lista))||c).id;
    if(x.tipo==="mov"){if(!x.mes||(x.anio&&x.anio!==YEAR))x.mes=x.mes||S.m;if(!adm)x.mes=S.m;x.nAnt=x.movs.filter(f=>f.fechaDoc&&f.fechaDoc<`${YEAR}-${String(x.mes).padStart(2,"0")}-01`).length}});
  if(!bl.length){toast("Ese archivo es del despacho; pídele a tu contador que lo suba.",5000);return}
  S.despBl=bl;
  const selE=(i,id)=>`<select id="dsp_emp_${i}">${lista.map(e=>`<option value="${e.id}"${e.id===id?" selected":""}>${esc(e.nombre)} · ${esc(abrev(e,regDe(e)))}</option>`).join("")}</select>`;
  const selM=(i,m)=>adm?`<select id="dsp_mes_${i}">${MESES.map((x,k)=>`<option value="${k+1}"${k+1===m?" selected":""}>${x} ${YEAR}</option>`).join("")}</select>`:`<b>${MESES[m-1]} ${YEAR}</b>`;
  const t=a=>a.reduce((x,f)=>x+f.subtotal,0);
  const card=(x,i)=>{
    if(x.tipo==="mov"){const I=x.movs.filter(f=>f.tipo==="ingreso"),G=x.movs.filter(f=>f.tipo==="gasto");
      return`<div class="dsp"><label class="dsp-h"><input type="checkbox" id="dsp_on_${i}" checked><span class="dsp-t"><b>Precierre${x.reg?" "+esc(REGS[x.reg]?abrevReg(x.reg):""):""}</b><small>Hoja “${esc(x.hoja)}”${x.nombre?" · "+esc(x.nombre):""}</small></span></label>
        <div class="dsp-f"><label class="field"><span>Empresa</span>${adm?selE(i,x.empId):`<b>${esc(S.clientes[x.empId].nombre)}</b>`}</label><label class="field"><span>Mes</span>${selM(i,x.mes)}</label></div>
        <div class="imp-res">${I.length?`<div><span>Ingresos</span><b>${I.length}</b><small>${money(t(I))} sin IVA</small></div>`:""}${G.length?`<div><span>Gastos</span><b>${G.length}</b><small>${money(t(G))} sin IVA</small></div>`:""}</div>
        ${x.nAnt?`<p class="note small" style="background:#E8EDF8;color:#2F4680;margin:0">${x.nAnt===1?"1 factura es":x.nAnt+" facturas son"} de <b>fecha anterior</b>: se ${x.nAnt===1?"marca":"marcan"} como cobro de mes anterior.</p>`:""}
        ${x.soloCierre?`<p class="small muted" style="margin:0">De este formato se toman los <b>totales del cálculo</b>; las facturas se siguen capturando en la app.</p>`:""}
        ${adm&&x.cierre?`<label class="dsp-ac"><input type="checkbox" id="dsp_ac_${i}" checked><span><b>Pasar acumulados al mes siguiente</b><small>Ingresos ${money(x.cierre.o.ing_ant)}${x.cierre.o.gas_ant!==undefined?" · Deducciones "+money(x.cierre.o.gas_ant):""}${x.cierre.o.pagos_ant!==undefined?" · Pagos provisionales "+money(x.cierre.o.pagos_ant):""}${x.cierre.o.ptu?" · PTU "+money(x.cierre.o.ptu):""}${x.cierre.iva?" · IVA a favor "+money(x.cierre.iva):""} → se carga en ${x.mes&&x.mes<12?MESES[x.mes].toLowerCase():"el mes siguiente"}</small></span></label>`:""}
        <details class="dsp-d"><summary>Ver facturas</summary><div class="imp-list">${x.movs.slice(0,60).map(f=>`<div class="imp-r"><span class="pill sm ${f.tipo==="ingreso"?"ok":"gas"}">${f.tipo==="ingreso"?"Ingreso":"Gasto"}</span><span class="imp-c"><b>${esc(f.concepto)}</b><small>${f.tipo==="ingreso"?({C:"Contado",I:"Crédito (no pagado)",MA:"Cobro de mes anterior"}[f.estatus]):"Pagado"}${f.fechaDoc?" · "+fechaCorta(f.fechaDoc):""}${f.iva_ret?" · con retención":""}</small></span><b>${money(f.subtotal+f.iva)}</b></div>`).join("")}</div></details></div>`}
    if(x.tipo==="act"){const ms=Object.keys(x.porMes).map(Number).sort((a,b)=>a-b);
      return`<div class="dsp"><label class="dsp-h"><input type="checkbox" id="dsp_on_${i}" checked><span class="dsp-t"><b>Actualización (celdas amarillas)</b><small>Hoja “${esc(x.hoja)}”${x.nombre?" · "+esc(x.nombre):""}</small></span></label>
        <div class="dsp-f"><label class="field"><span>Empresa</span>${selE(i,x.empId)}</label></div>
        <p class="small" style="margin:0"><b>${x.n}</b> dato${x.n===1?"":"s"} de ${ms.map(m=>MESES[m-1].toLowerCase()).join(", ")}: ${[...new Set(ms.flatMap(m=>Object.keys(x.porMes[m])))].map(k=>(ACT_LBL[k]||k).replace(/\.$/,"")).join(" · ")}.</p></div>`}
    const ms=Object.keys(x.porMes).map(Number).sort((a,b)=>a-b);
    return`<div class="dsp"><label class="dsp-h"><input type="checkbox" id="dsp_on_${i}" checked><span class="dsp-t"><b>Cálculo de IVA</b><small>Hoja “${esc(x.hoja)}”</small></span></label>
      <div class="dsp-f"><label class="field"><span>Empresa</span>${selE(i,x.empId)}</label></div>
      <p class="small" style="margin:0">Totales de ${ms.map(m=>MESES[m-1].toLowerCase()).join(", ")} (ingresos al 16 %, 0 %, exentos y gastos). Se guardan como un renglón por tipo en cada mes.</p></div>`};
  openSheet("Archivo del despacho detectado",`<div class="stack">
    <div class="imp-emp">${ic("check")}<span><small>${esc(archivo)}</small><b>Reconocí ${bl.length} parte${bl.length===1?"":"s"} con el formato de Sol-EMP</b><small>Revisa a qué empresa y mes va cada una</small></span></div>
    ${bl.map(card).join("")}
    <p class="small muted" style="margin:0">Las facturas que ya estaban capturadas no se repiten. Los meses declarados no se tocan.</p>
    <button class="btn primary full big" data-act="guardarDespacho">Guardar todo</button>
    <button class="btn ghost full" data-act="cerrarSheet">Cancelar</button></div>`);
}
const abrevReg=r=>({"601":"PM RGL","626":"PM RESICO","612":"PF RGL","626F":"PF RESICO","606":"PF ARREND"}[r]||r);


/* Formato "ACTUALIZACIÓN DE PRECIERRES" del despacho: una fila por empresa (nombre corto) */
function actDespacho(libro){
  const LBL=[["ing_ant",/^ing\.? ?meses ant|ingresos acumulables/],["otros_ing",/^otros ing/],["gas_ant",/^ded\.? ?meses ant|deducc/],["otras_ded",/^otras ded/],["depreciacion",/^depreciacion/],["coef",/^coef/],["ptu",/^p\.?t\.?u/],
    ["perdidas",/^perdidas/],["rendimientos",/^rendimientos/],["pagos_ant",/^pp ant|^pagos provis/],["isr_ret_ant",/^isr ret/],["comp",/^comp\.? ?isr|^compe?n?sacion/],["iva_favor_ant",/saldo a favor de iva|^iva a favor/]];
  for(const h of libro){const R=h.rows;
    for(let i=0;i<Math.min(R.length,20);i++){const r=(R[i]||[]).map(normT);const cols={};r.forEach((v,j)=>{const k=LBL.find(([,re])=>re.test(v));if(k&&!Object.values(cols).includes(k[0]))cols[j]=k[0]});
      if(Object.keys(cols).length<4)continue;
      let ce=-1;for(let q=Math.max(0,i-2);q<=i&&ce<0;q++)(R[q]||[]).forEach((v,j)=>{if(normT(v)==="empresa")ce=j});if(ce<0)ce=Math.min(...Object.keys(cols).map(Number))-1;
      let mes=null;for(const rr of R.slice(0,i))for(const v of rr||[]){const k=MESN.indexOf(normT(v));if(k>=0&&!mes)mes=k+1}
      const filas=[];for(const rr of R.slice(i+1)){const nom=String((rr||[])[ce]??"").trim();if(!nom)continue;const o={};let n=0;
        for(const[j,k]of Object.entries(cols)){const v=numX(rr[+j]);if(v!==null&&v!==0){o[k]=v;n++}}
        filas.push({nombre:nom,o,n,empId:(empPorNombre(nom,null,clientesOrden())||{}).id||""})}
      if(filas.length)return{hoja:h.name,mes:mes||S.m,filas}}}
  return null}
function mostrarActDespacho(fa,archivo){
  const L=clientesOrden(),conDatos=fa.filas.filter(f=>f.n);
  openSheet("Actualización del despacho",`<div class="stack">
    <div class="imp-emp">${ic("check")}<span><small>${esc(archivo)}</small><b>Formato ACTUALIZACIÓN DE PRECIERRES</b><small>${conDatos.length} empresa${conDatos.length===1?"":"s"} con datos · revisa a cuál corresponde cada una</small></span></div>
    <label class="field"><span>Mes</span><select id="fa_mes">${MESES.map((x,k)=>`<option value="${k+1}"${k+1===fa.mes?" selected":""}>${x} ${YEAR}</option>`).join("")}</select></label>
    ${fa.filas.map((f,i)=>!f.n?"":`<div class="fa-r"><span class="fa-n"><b>${esc(f.nombre)}</b><small>${f.n?f.n+" dato"+(f.n===1?"":"s"):"Sin datos"}</small></span>
      <select id="fa_emp_${i}"${f.n?"":" disabled"}><option value="">— No cargar —</option>${L.map(e=>`<option value="${e.id}"${e.id===f.empId?" selected":""}>${esc(e.nombre)} · ${esc(abrev(e,regDe(e)))}</option>`).join("")}</select></div>`).join("")}
    <button class="btn primary full big" data-act="guardarActDesp">Guardar actualización</button>
    <button class="btn ghost full" data-act="cerrarSheet">Cancelar</button></div>`)}

/* ================= Arrastre de acumulados: lo del mes anterior pasa al mes actual ================= */
function arrastre(c,reg,m){
  if(m<=1)return null;const pm=m-1,A=k=>aj(c.id,pm,reg,k),o={};
  if(reg==="601"){
    o.ing_ant=A("ing_ant")+suma(c.id,reg,pm,pm,"elab").base+A("otros_ing");
    o.pagos_ant=Math.max(A("pagos_ant"),Math.round(calcISR(c,reg,pm).isr));  // regla del despacho: pasa el mayor entre ISR determinado y pagos provisionales anteriores
    o.isr_ret_ant=A("isr_ret_ant")+suma(c.id,reg,pm,pm,"cobr").isrRet;
    o.ptu=A("ptu");o.perdidas=A("perdidas");
  }else if(reg==="626"||reg==="612"){
    o.ing_ant=A("ing_ant")+suma(c.id,reg,pm,pm,"cobr").base+A("otros_ing");
    o.gas_ant=A("gas_ant")+suma(c.id,reg,pm,pm,"gded").base+A("otras_ded")+A("depreciacion");
    o.pagos_ant=Math.max(A("pagos_ant"),Math.round(calcISR(c,reg,pm).isr));  // regla del despacho: pasa el mayor entre ISR determinado y pagos provisionales anteriores
    o.isr_ret_ant=A("isr_ret_ant")+suma(c.id,reg,pm,pm,"cobr").isrRet;
    o.depreciacion=A("depreciacion");o.ptu=A("ptu");o.perdidas=A("perdidas");
  }else if(reg==="606"){o.depreciacion=A("depreciacion");o.ptu=A("ptu");o.perdidas=A("perdidas")}
  for(const k in o)o[k]=Math.round(o[k]*100)/100;
  return o;
}
async function aplicarArrastre(c,m,soloVacios){
  if(m<=1)return 0;const p=clone(periodo(c.id,m));if(p.estado==="declarado")return 0;
  p.ajustes=p.ajustes||{};let n=0;
  for(const reg of c.regimenes||[]){const o=arrastre(c,reg,m);if(!o)continue;p.ajustes[reg]=p.ajustes[reg]||{};
    for(const k in o){if(soloVacios&&num(p.ajustes[reg][k]))continue;if(!o[k]&&!num(p.ajustes[reg][k]))continue;p.ajustes[reg][k]=o[k];p.ajustes._auto=p.ajustes._auto||{};(p.ajustes._auto[reg]=p.ajustes._auto[reg]||{})[k]=o[k];n++}}
  const fav=calcIVA(c,m-1).favor;if(fav>0&&!(soloVacios&&num(p.ajustes.iva_favor_ant))){p.ajustes.iva_favor_ant=Math.round(fav*100)/100;p.ajustes._auto=p.ajustes._auto||{};p.ajustes._auto._iva=p.ajustes.iva_favor_ant;n++}
  if(!n)return 0;p.ajustes._mod=hoyISO();marcaCap(p.ajustes);
  const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,m)]=s2||p;return n;
}
/* Arrastre automático: lo de un mes pasa solo al siguiente (acumulados, pagos, retenciones, PTU, pérdidas, saldo a favor de IVA).
   Llena los campos vacíos y los que siguen con el valor que puso el arrastre; si el despacho cambió una cifra a mano, esa se respeta. */
let AUTO_T=null,AUTO_FIRMA={};
function programarAutoArrastre(){if(!esAdmin()||MODO_DEMO||!S.listo)return;clearTimeout(AUTO_T);AUTO_T=setTimeout(autoArrastreTodos,900)}
async function autoArrastreTodos(){
  if(!esAdmin()||S.guardando)return;let cambios=0;
  for(const c of Object.values(S.clientes)){if(!activo(c))continue;
    for(let m=2;m<=12;m++){const k=pkey(c.id,m);if(!S.periodos[k]||!S.periodos[pkey(c.id,m-1)])continue;
      try{if(await autoArrastre(c,m))cambios++}catch(e){console.warn("arrastre",e);return}}}
  if(cambios){MEMO={};const y=scrollY;render();scrollTo(0,y)}
}
async function autoArrastre(c,m){
  const p0=periodo(c.id,m);if(!p0||p0.estado==="declarado")return false;
  const objetivos={};for(const reg of c.regimenes||[]){const o=arrastre(c,reg,m);if(o)objetivos[reg]=o}
  const fav=Math.round(Math.max(0,calcIVA(c,m-1).favor)*100)/100;
  const firma=JSON.stringify([objetivos,fav,(p0.ajustes||{})._auto||null]);if(AUTO_FIRMA[c.id+"|"+m]===firma)return false;
  const p=clone(p0);p.ajustes=p.ajustes||{};const A=p.ajustes._auto=p.ajustes._auto||{};let n=0;
  const tocar=(cur,prev)=>prev!=="m"&&((cur===0&&prev===undefined)||(typeof prev==="number"&&Math.abs(cur-prev)<0.005));
  for(const reg in objetivos){p.ajustes[reg]=p.ajustes[reg]||{};A[reg]=A[reg]||{};
    for(const k in objetivos[reg]){const val=objetivos[reg][k],cur=num(p.ajustes[reg][k]),prev=A[reg][k];
      if(!tocar(cur,prev))continue;if(Math.abs(cur-val)<0.005&&prev!==undefined)continue;if(prev===undefined&&!val)continue;
      p.ajustes[reg][k]=val;A[reg][k]=val;n++}}
  {const cur=num(p.ajustes.iva_favor_ant),prev=A._iva;
   if(tocar(cur,prev)&&!(Math.abs(cur-fav)<0.005&&prev!==undefined)&&!(prev===undefined&&!fav)){p.ajustes.iva_favor_ant=fav;A._iva=fav;n++}}
  if(!n){AUTO_FIRMA[c.id+"|"+m]=firma;return false}
  const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,m)]=s2||p;MEMO={};
  AUTO_FIRMA[c.id+"|"+m]=JSON.stringify([objetivos,fav,(S.periodos[pkey(c.id,m)].ajustes||{})._auto||null]);
  return true;
}
/* ================= Actualización de precierres (los 13 conceptos) ================= */
const TODOS=["601","626","612","606","626F"];
const COLS_ACT=[
  ["ing_ant","Ing. meses ant.",["601","626","612"]],
  ["otros_ing","Otros ing. adic.",["601","626","612"]],
  ["gas_ant","Ded. meses ant.",["626","612"]],
  ["otras_ded","Otras ded. adic.",["626","612"]],
  ["depreciacion","Depreciación",["626","612","606"]],
  ["coef","Coef. ut.",["601"]],
  ["ptu","PTU",["601","626","612","606"]],
  ["perdidas","Pérdidas fisc.",["601","626","612","606"]],
  ["rendimientos","Rendimientos",["601","626","612"]],
  ["pagos_ant","PP ant. ISR",["601","626","612"]],
  ["isr_ret_ant","ISR ret. meses ant.",["601","626","612"]],
  ["comp","Comp. ISR",TODOS],
  ["iva_favor_ant","Sdo. a f. IVA",TODOS]];
// Números en casillas: con comas y 2 decimales (el coeficiente con 4)
const fmtN=(v,d=2)=>v||v===0&&d===4?Number(v).toLocaleString("es-MX",{minimumFractionDigits:d,maximumFractionDigits:d}):"";
function viewActualizar(){
  const filas=[];
  let ze=0;for(const c of clientesOrden()){ze++;(c.regimenes||[]).forEach((r,i)=>filas.push({c,r,primero:i===0,z:ze%2}))}
  const hayPF=filas.some(f=>f.r==="612");
  const mesesPF=(()=>{const f=filas.find(f=>f.r==="612");return f?(aj(f.c.id,S.m,"612","meses")||S.m):S.m})();
  const celda=(f,k,aplica)=>{
    if(!aplica)return`<td class="na" aria-label="No aplica"></td>`;
    const decl=periodo(f.c.id,S.m).estado==="declarado";
    let v;
    if(k==="coef")v=aj(f.c.id,S.m,f.r,"coef")||num(f.c.coef);
    else if(k==="iva_favor_ant")v=num(ajustes(f.c.id,S.m).iva_favor_ant);
    else v=aj(f.c.id,S.m,f.r,k);
    if(k==="iva_favor_ant"&&!f.primero)return`<td class="na" aria-label="Se captura en la primera fila de la empresa"></td>`;
    if(decl)return`<td class="n">${k==="coef"?v.toFixed(4):v?money(v):"—"}</td>`;
    return`<td><input class="ycell money${k==="coef"?" coef":""}" type="text" inputmode="decimal" value="${k==="coef"?(v?v.toFixed(4):""):fmtN(v)}" placeholder="${k==="coef"?"0.0000":"0.00"}" data-act2="${esc(f.c.id)}|${f.r}|${k}" aria-label="${esc(f.c.nombre)} ${k}"></td>`;
  };
  return`${quien()}
  <button class="back" data-act="tablero"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Regresar a mis clientes</button>
  <button class="back back-float" data-act="tablero" aria-hidden="true" tabindex="-1"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Mis clientes</button>
  <div class="sec-t"><span class="eyebrow">Actualización de precierres</span><h2 style="font-size:1.5rem">Puntos a actualizar del mes</h2>
    <p>Captura aquí lo que viene de meses anteriores o de la declaración anual. Lo que escribes se guarda solo y la empresa queda <b>En captura</b>. Cuando termines, toca <b>Guardar y marcar como actualizados</b> y todas pasan a <b>Actualizado</b>. Las casillas grises no aplican para ese régimen.</p></div>
  <p class="note info"><b>LOS PRECIERRES SE ACTUALIZAN UNA VEZ DECLARADO EL MES ANTERIOR.</b></p>
  ${barraMes(true)}
  ${filas.length?`<section class="card stack act-tools"><h3 style="margin:0;font-size:1.05rem">Cargar más rápido</h3>
    <div class="at-g">
      <button class="at" data-act="arrastrarTodo"${S.m<=1?" disabled":""}><span class="at-i">${ic("arrow")}</span><span><b>Traer acumulados de ${S.m>1?MESES[S.m-2].toLowerCase():"mes anterior"}</b><small>Suma lo de ${S.m>1?MESES[S.m-2].toLowerCase():"el mes anterior"} a los acumulados de ${MESES[S.m-1].toLowerCase()} en todas las empresas</small></span></button>
      <button class="at" data-act="plantillaAct"><span class="at-i">${ic("down")}</span><span><b>Descargar plantilla de Excel</b><small>Con todas las empresas y lo que ya está capturado</small></span></button>
      <button class="at" data-act="subirAct"><span class="at-i up">${ic("down")}</span><span><b>Subir Excel lleno</b><small>Carga todas las empresas de una vez</small></span></button>
    </div></section>`:""}
  ${hayPF?`<section class="card row between" style="gap:14px;flex-wrap:wrap"><div class="stack" style="gap:2px"><b>Mes para los pagos provisionales de ISR de las personas físicas</b><span class="small muted">Número de meses que se usan en la tarifa (normalmente el mismo mes).</span></div>
    <select id="mesesPF" data-change="mesesPF" aria-label="Meses de la tarifa">${MESES.map((n,i)=>`<option value="${i+1}"${i+1===mesesPF?" selected":""}>${i+1} · ${n}</option>`).join("")}</select></section>`:""}
  ${filas.length?`<div class="grid-wrap act-wrap"><table class="xl act"><thead><tr><th class="emp" rowspan="2">Empresa</th><th class="pa" colspan="${COLS_ACT.length}">Puntos a actualizar</th><th rowspan="2">Estatus</th></tr><tr>${COLS_ACT.map(([,l])=>`<th class="n">${l}</th>`).join("")}</tr></thead>
    <tbody>${filas.map(f=>`<tr class="z${f.z}"><td class="emp ${SEM[estAct(f.c,S.m)]}"><b>${esc(f.c.nombre)}</b><br><span class="small muted">${abrev(f.c,f.r)}</span></td>${COLS_ACT.map(([k,,ap])=>celda(f,k,ap.includes(f.r))).join("")}<td>${f.primero?`<label class="okchk ${actualizado(f.c,S.m)?"v":"r"}"><input type="checkbox" data-act2="${esc(f.c.id)}||_act"${actualizado(f.c,S.m)?" checked":""}${periodo(f.c.id,S.m).estado==="declarado"?" disabled":""}> ${actualizado(f.c,S.m)?"Actualizado":"Pendiente"}</label>`:""}</td></tr>`).join("")}</tbody></table></div>
    <p class="small muted" style="margin:0">Desliza la tabla hacia los lados para ver todas las columnas. Los meses ya declarados no se pueden modificar.</p>
    <button class="btn primary full btn-save" data-act="guardarAct" data-todas="1">${ic("check")} Guardar y marcar como actualizados</button>`
    :`<div class="card empty"><p class="muted">Primero agrega empresas.</p></div>`}`;
}
/* ================= Vistas del Área de trabajo ================= */
function barraMes(sinFecha){
  return`<div class="period">
    <button class="btn ghost sm" data-act="mesPrev" aria-label="Mes anterior"${S.m<=1&&YEAR<=MINY?" disabled":""}>‹</button>
    <select id="mes" data-change="mes" aria-label="Mes y año">${(()=>{let o="";for(let y=MINY;y<=maxY();y++)o+=`<optgroup label="${y}">${MESES.map((n,i)=>`<option value="${y}-${i+1}"${i+1===S.m&&y===YEAR?" selected":""}>${n} ${y}</option>`).join("")}</optgroup>`;return o})()}</select>
    <button class="btn ghost sm" data-act="mesNext" aria-label="Mes siguiente"${S.m>=12&&YEAR>=maxY()?" disabled":""}>›</button>
    ${sinFecha?"":`<div class="due">${hoyTxt()}</div>`}</div>`;
}
function iniciales(n,email){const t=(n||"").trim()||String(email||"?").split("@")[0];const p=t.split(/[\s._-]+/).filter(Boolean);return((p[0]||"?")[0]+(p[1]?p[1][0]:"")).toUpperCase()}
function avatar(pf,email,size,nombre){const z=size||40,f=pf&&pf.foto,n=(pf&&pf.nombre)||nombre||"";
  return f?`<span class="av" style="width:${z}px;height:${z}px"><img src="${esc(f)}" alt=""></span>`:`<span class="av ini" style="width:${z}px;height:${z}px;font-size:${Math.round(z*.38)}px">${esc(iniciales(n,email))}</span>`}
const nombreVisible=()=>(S.auth.perfil&&S.auth.perfil.nombre)||S.auth.nombre||(!esAdmin()&&(Object.values(S.clientes).map(c=>c.titular).find(Boolean)))||S.auth.email.split("@")[0];
const quien=()=>`<div class="top-mini"><img class="logo" src="${LOGO}" alt="Sol-EMP Soluciones Empresariales">
  <div class="row" style="gap:8px;flex-wrap:nowrap">${esAdmin()&&!S.preview?`<button class="btn sm icon-q bell${S.pend?" has":""}" data-act="campana" aria-label="${S.pend?S.pend+" cuenta"+(S.pend===1?"":"s")+" esperando activación":"Sin avisos"}" title="Avisos">${ic("bell")}<span class="bell-n">${S.pend>9?"9+":S.pend||""}</span></button>`:""}<button class="btn sm icon-q" data-act="ayuda" aria-label="Ayuda">?</button>
  <button class="perfil-pill" data-act="perfil" aria-label="Mi perfil">${avatar(S.auth.perfil,S.auth.email,38,S.auth.nombre)}<span class="pp-t"><b>${esc(nombreVisible())}</b><small>${esAdmin()?"Administrador":"Cliente"}${MODO_DEMO?" · demo":""}</small></span></button></div></div>`;
const estadoChip=e=>`<span class="chip ${ESTADOS[e].k}">${ESTADOS[e].l}</span>`;
function viewLogin(){
  if(MODO_DEMO)return`<div class="narrow">${topMini()}
    <div class="sec-t"><span class="eyebrow">Área de trabajo</span><h2 style="font-size:1.6rem">Entra a tu panel</h2>
      <p>El despacho calcula y autoriza; cada cliente solo ve y captura lo suyo.</p></div>
    <section class="card stack">
      <p class="note">Modo demostración: los datos se guardan en este dispositivo. Al conectar la base de datos se activan las cuentas con correo y contraseña.</p>
      <button class="btn primary full" data-act="demoAdmin">Entrar como administrador</button>
      <button class="btn full" data-act="demoCliente">Entrar como cliente de ejemplo</button>
    </section>${firma()}</div>`;
  const reg=S.login==="registro",rec=S.login==="recuperar";
  return`<div class="narrow"><div class="sec-t" style="padding-top:12px"><span class="eyebrow">Bienvenido</span><h2 style="font-size:1.6rem">${reg?"Crea tu cuenta":rec?"Recupera tu contraseña":"Inicia sesión"}</h2>
      <p>${reg?"Escribe el correo que le diste al despacho (Gmail, Hotmail, iCloud o cualquier otro) y elige una contraseña de al menos 6 caracteres.":rec?"Te enviaremos un enlace a tu correo.":"Entra con tu correo y contraseña."}</p></div>
    <section class="card"><form id="fLogin">
      <div class="field"><label for="lgMail">Correo</label><input id="lgMail" name="email" type="email" autocomplete="email" required></div>
      ${rec?"":`<div class="field"><label for="lgPw">Contraseña</label><div class="pwbox"><input id="lgPw" name="pw" type="password" minlength="6" autocomplete="${reg?"new-password":"current-password"}" required><button type="button" class="pweye" data-pw aria-label="Mostrar contraseña" title="Mostrar contraseña">${ic("eye")}</button></div></div>`}
      <button class="btn primary full big" type="submit">${reg?"Crear mi cuenta":rec?"Enviar enlace":"Entrar"}</button>
    </form></section>
    <div class="stack" style="gap:6px;align-items:center">
      ${S.login!=="entrar"?`<button class="btn ghost" data-act="lgModo" data-m="entrar">Ya tengo cuenta</button>`:`<button class="btn ghost" data-act="lgModo" data-m="registro">Crear mi cuenta</button><button class="btn ghost" data-act="lgModo" data-m="recuperar">Olvidé mi contraseña</button>`}
    </div>
    <button class="mono" data-act="fab" aria-label="Ayuda: WhatsApp o preguntas frecuentes"><img src="monigote.png?v=2" alt="" width="175"><span class="mono-t">¿Necesitas ayuda? <b>Toca aquí</b></span></button></div>`;
}
function regIcon(c){const r=regDe(c),f=fiscal(c);const k=r==="601"&&f.aut?"truck":r==="601"||r==="626"?"building":r==="612"?"brief":r==="606"?"house":"leaf";
  return`<span class="rgi rg-${r==="601"&&f.aut?"aut":r}" aria-hidden="true">${ic(k)}</span>`}
const qDe=c=>[c.nombre,c.grupo,c.titular,c.email_cliente,(c.regimenes||[]).map(r=>abrev(c,r)).join(" ")].filter(Boolean).join(" ").toLowerCase();
function cuentaRegresiva(m){
  const hoy=new Date(),ini=new Date(YEAR,m-1,1),fin=new Date(YEAR,m,0),dias=fin.getDate();
  if(hoy<ini)return"";
  const quedan=Math.max(0,Math.floor((new Date(fin.getFullYear(),fin.getMonth(),fin.getDate())-new Date(hoy.getFullYear(),hoy.getMonth(),hoy.getDate()))/864e5)+1);
  const pct=Math.min(100,Math.round((dias-quedan+1)/dias*100)),urg=quedan<=3;
  return`<div class="dl${urg?" urg":""}"><div class="dl-bar"><i style="width:${pct}%"></i></div><span>${quedan<=1?"Hoy es el último día para capturar":"Te quedan <b>"+quedan+" días</b> para capturar"} ${MESES[m-1].toLowerCase()}</span></div>`}
function saludo(){const h=new Date().getHours();return h<12?"Buenos días":h<19?"Buenas tardes":"Buenas noches"}
function filtrarDOM(){const q=(S.q||"").trim().toLowerCase();let vis=0;
  document.querySelectorAll(".clist>[data-q]").forEach(el=>{const ok=!q||el.dataset.q.includes(q);el.hidden=!ok;if(ok)vis++});
  const nr=document.getElementById("sinRes");if(nr)nr.hidden=vis>0}
function tarjetaEmpresa(c,i){const st=estAct(c,S.m),on=activo(c);return`<div class="ccard ${on?SEM[st]:"inact"}"${i?` data-q="${esc(qDe(c))}"`:""}>
      <button class="ccard-main" data-act="abrir" data-id="${esc(c.id)}">
        <span class="ccard-top">${regIcon(c)}<b>${esc(c.nombre)}</b><span class="go">${ic("arrow")}</span></span>
        <span class="ccard-sub">${(c.regimenes||[]).map(r=>abrev(c,r)).join(" · ")}${c.email_cliente&&i?" · "+esc(c.email_cliente):""}</span>
        <span class="ccard-row"><span class="pill ${st==="ok"?"ok":st==="cap"?"cap":"rojo"} sm">${st==="ok"?"Actualizado":st==="cap"?"En captura":"Pendiente de actualizar"}</span><span class="ccard-tot"><span>Total impuestos</span><b>${money(totalMes(c,S.m))}</b></span></span>
        <span class="ccard-mod">Última modificación: ${ultimaMod(c)}</span>
      </button>
      <div class="ccard-foot"><button class="sw" role="switch" aria-checked="${on}" data-act="toggleActivo" data-id="${esc(c.id)}" aria-label="Situación de ${esc(c.nombre)}"><i></i><span>${on?"Activo":"Inactivo"}</span></button>
        <button class="btn sm primary" data-act="abrir" data-id="${esc(c.id)}">Accesar</button></div></div>`}
document.addEventListener("toggle",e=>{const d=e.target;if(d.classList&&d.classList.contains("grupo")){S.abiertos=S.abiertos||{};S.abiertos[d.dataset.k]=d.open}},true);
document.addEventListener("toggle",e=>{const d=e.target;if(d.classList&&d.classList.contains("ucard")){S.uOpen=S.uOpen||{};S.uOpen[d.dataset.mail]=d.open}},true);
function listaGrupos(cs){
  const g=new Map();cs.forEach(c=>{const k=(c.email_cliente||"").toLowerCase()||"_"+c.id;if(!g.has(k))g.set(k,[]);g.get(k).push(c)});
  let n=0;S.abiertos=S.abiertos||{};
  return`<div class="clist">${[...g.entries()].map(([k,arr])=>{n++;
    if(arr.length===1)return tarjetaEmpresa(arr[0],n);
    const gr=arr.map(x=>x.grupo).find(Boolean),tit=arr.map(x=>x.titular).find(Boolean),nom=gr||tit||k,pend=arr.filter(c=>activo(c)&&estAct(c,S.m)==="no").length,cap=arr.filter(c=>activo(c)&&estAct(c,S.m)==="cap").length;
    const tot=arr.reduce((t,c)=>t+(activo(c)?totalMes(c,S.m):0),0);
    return`<details class="grupo ${pend?"sem-rojo":cap?"sem-cap":"sem-ok"}"${S.abiertos[k]?" open":""} data-k="${esc(k)}" data-q="${esc(arr.map(qDe).join(" "))}"><summary>
      <span class="rgi grp" aria-hidden="true">${ic("users")}</span>
      <span class="g-txt"><b>${esc(nom)}</b><span>${arr.length} empresas${gr&&tit?" · "+esc(tit):""}${nom!==k?" · "+esc(k):""}</span>
        <span class="g-row"><span class="pill ${pend?"rojo":cap?"cap":"ok"} sm">${pend?pend+" pendiente"+(pend===1?"":"s"):cap?cap+" en captura":"Todas actualizadas"}</span><span class="ccard-tot"><span>Total impuestos</span><b>${money(tot)}</b></span></span></span>
      <span class="g-chev">${ic("arrow")}</span></summary>
      <div class="g-body"><button class="grp-ed big" data-act="renGrupo" data-mail="${esc(k)}">${ic("pen")} Cambiar el nombre del grupo</button>${arr.map(c=>tarjetaEmpresa(c,0)).join("")}</div></details>`}).join("")}</div>`;
}
function viewTablero(){
  const cs=clientesOrden(),nombreAdm=S.auth&&S.auth.nombre||"";
  const pend=cs.filter(c=>activo(c)&&estAct(c,S.m)==="no").length;
  return`${quien()}
  <div class="sec-t"><span class="eyebrow">Panel del administrador</span><h2 style="font-size:1.6rem">${saludo()}${(S.auth.perfil&&S.auth.perfil.nombre||nombreAdm)?", "+esc((S.auth.perfil&&S.auth.perfil.nombre||nombreAdm).split(" ")[0]):""}</h2><span class="small muted">${new Date().toLocaleDateString("es-MX",{weekday:"long",day:"numeric",month:"long"}).replace(/^./,x=>x.toUpperCase())}</span></div>
  ${S.pend?`<button class="aviso-pend" data-act="campana"><span class="ap-i">${ic("bell")}</span><span class="ap-t"><b>${S.pend===1?"1 cliente nuevo espera activación":S.pend+" clientes nuevos esperan activación"}</b><small>Toca para revisar y activarlo${S.pend===1?"":"s"}</small></span>${ic("arrow")}</button>`:""}
  <button class="btn primary full big" data-act="nuevoCliente">+ REGISTRAR UNA NUEVA EMPRESA</button>
  ${barraMes(true)}
  <section class="stack" style="gap:14px">
    <div class="sec-h"><h2>Clientes</h2><span class="small muted">${cs.length} empresa${cs.length===1?"":"s"}${pend?" · "+pend+" pendiente"+(pend===1?"":"s"):""}</span></div>
    <div class="leyendas">
      <p><b>LOS PRECIERRES SE ACTUALIZAN UNA VEZ DECLARADO EL MES ANTERIOR.</b></p>
      <p>Una vez concluido el mes, ya no se podrá actualizar o agregar nada.</p>
    </div>
    ${cs.length>=4?`<div class="buscar">${ic("search")}<input id="qCli" type="search" placeholder="Buscar cliente, empresa o correo" value="${esc(S.q||"")}" autocomplete="off" enterkeyhint="search"></div>
    <div class="fchips">${[["todos","Todos",cs.length],["pend","Pendientes",pend],["cap","En captura",cs.filter(c=>activo(c)&&estAct(c,S.m)==="cap").length],["ok","Actualizados",cs.filter(c=>activo(c)&&actualizado(c,S.m)).length],["inact","Inactivos",cs.filter(c=>!activo(c)).length]].map(([k,l,n])=>`<button class="fchip" data-act="filtroCli" data-f="${k}" aria-pressed="${(S.filtro||"todos")===k}">${k==="pend"?'<i class="fdot r"></i>':k==="cap"?'<i class="fdot a"></i>':k==="ok"?'<i class="fdot v"></i>':""}${l} <span>${n}</span></button>`).join("")}</div>`:""}
    ${cs.length?(()=>{const f=S.filtro||"todos",fs=cs.filter(c=>f==="todos"||(f==="pend"?activo(c)&&estAct(c,S.m)==="no":f==="cap"?activo(c)&&estAct(c,S.m)==="cap":f==="ok"?activo(c)&&actualizado(c,S.m):!activo(c)));
      return fs.length?listaGrupos(fs)+`<div class="card empty" id="sinRes" hidden><p class="muted">No encontré clientes con esa búsqueda.</p></div>`:`<div class="card empty"><p class="muted">No hay empresas en este filtro.</p></div>`})()
    :`<div class="card empty"><p class="muted">Todavía no hay clientes. Toca “Registrar una nueva empresa”.</p>${MODO_DEMO?`<button class="btn ghost" data-act="ejemplo">Cargar clientes de ejemplo</button>`:""}</div>`}
  </section>
  <section class="stack" style="gap:10px">
    <div class="sec-h"><h2 style="font-size:1.1rem">Herramientas</h2></div>
    <div class="tools">
      <button class="tool" data-act="actualizar"${cs.length?"":" disabled"}><span><b>Actualización de precierres</b><span>Captura lo de meses anteriores (celdas amarillas)</span></span><span class="go">${ic("arrow")}</span></button>
      <button class="tool" data-act="usuarios"><span><b>Usuarios y accesos</b><span>Activa cuentas como cliente o administrador</span></span><span class="go">${ic("arrow")}</span></button>
      <button class="tool" data-act="tarifas"><span><b>Tablas y tarifas</b><span>Tarifas de ISR de personas físicas y morales</span></span><span class="go">${ic("arrow")}</span></button>
      <button class="tool" data-act="xlsTablero"${cs.length?"":" disabled"}><span><b>Descargar Excel</b><span>Resumen de todos los clientes de ${MESES[S.m-1].toLowerCase()}</span></span><span class="go">${ic("arrow")}</span></button>
    </div>
  </section>`;
}
const precierreTag=(c,m)=>{const st=estAct(c,m);return st==="ok"?`<span class="pill ok">Precierre actualizado</span>`:st==="cap"?`<span class="pill cap">Precierre en captura</span>`:`<span class="pill rojo">Precierre pendiente por actualizar</span>`};
const LEYENDA_ACT=`<p class="small muted" style="margin:0">LOS PRECIERRES SE ACTUALIZAN UNA VEZ DECLARADO EL MES ANTERIOR.</p>`;
function limiteCard(c,m){
  const L=limiteResico(c,m);if(!L)return"";
  const pct=Math.min(1,L.pct),cls=L.pct>=1?"over":L.pct>=0.8?"near":"";
  return`<section class="card lim ${cls}"><div class="row between" style="gap:10px;flex-wrap:wrap"><b>Límite de ingresos RESICO ${YEAR}</b><span class="small muted">${money(L.lim)}</span></div>
    <div class="bar"><i style="width:${(pct*100).toFixed(1)}%"></i></div>
    <div class="row between" style="gap:10px;flex-wrap:wrap"><span class="small">Llevas <b>${money(L.usado)}</b></span><span class="small">${L.disp>=0?"Te quedan <b>"+money(L.disp)+"</b>":"Rebasaste por <b>"+money(-L.disp)+"</b>"}</span></div>
    ${L.pct>=1?`<p class="note danger" style="margin:0">Rebasaste el límite de RESICO. Habla con tu contador para el cambio de régimen.</p>`:L.pct>=0.8?`<p class="note" style="margin:0">Estás a punto de rebasar tu límite de RESICO.</p>`:""}</section>`;
}
function pasos(e){
  const n=ESTADOS[e].paso;
  return`<div class="steps">${["Captura cerrada","Captura abierta","Precierre","Declarado"].map((l,i)=>`<div class="step${i<n?" done":""}${i===n?" cur":""}"><i></i><span>${l}</span></div>`).join("")}</div>`;
}
function accionesAdmin(c,p){
  const e=p.estado,mes=MESES[p.mes-1].toLowerCase();
  const go=(a,l)=>`<button class="btn primary full" data-act="estado" data-e="${a}">${l}</button>`;
  const alt=(a,l)=>`<button class="btn ghost full" data-act="estado" data-e="${a}">${l}</button>`;
  const P={
    bloqueado:["Siguiente paso: deja que el cliente capture","Al abrir la captura, el cliente podrá agregar sus ingresos y gastos de "+mes+". Si tú capturas todo, puedes saltar directo al precierre.",go("abierto","Abrir captura para el cliente")+alt("precierre","Saltar y hacer el precierre yo")],
    abierto:["El cliente está capturando","Cuando tenga todo, haz el precierre: el cliente ya no podrá agregar ni cambiar nada y tú revisas el cálculo.",go("precierre","Cerrar captura y hacer precierre")+alt("bloqueado","Pausar la captura")],
    precierre:["Revisa y declara","Revisa la hoja y el cálculo. Cuando presentes la declaración en el SAT, márcalo aquí y los montos quedan guardados.",go("declarado","Ya lo declaré")+alt("abierto","Dejar que el cliente capture otra vez")],
    declarado:["Mes terminado","Declarado"+(p.resumen&&p.resumen.fecha?" el "+esc(p.resumen.fecha):"")+". Los montos quedan guardados tal como se declararon y nadie puede cambiar la hoja.",alt("precierre","Necesito corregir algo")]}[e];
  return`<div class="stack" style="gap:6px"><strong>${P[0]}</strong><span class="small muted">${P[1]}</span></div><div class="stack" style="gap:6px">${P[2]}</div>`;
}
function resumenHero(c,r,p){
  const v=vals(c,S.m),k=calc(c,S.m),cli=!esAdmin()||S.preview,edit=!S.preview&&puedeCapturar(c.id,S.m);
  const t=(l,val,cls)=>`<div class="rt-t${cls?" "+cls:""}"><span>${l}</span><b>${money(val)}</b></div>`;
  return`<div class="rt-head"><b>${esc(c.nombre)}</b><span>Periodo: ${MESES[S.m-1]} ${YEAR}</span></div>
    <div class="rt">
      <div class="rt-col">${t("Ingresos",k.ing)}${t("Gastos",k.G.base)}</div>
      <div class="rt-col">${t(cli?"ISR estimado":"ISR",v.isr,"imp")}${t(cli?"IVA estimado":"IVA",Math.max(0,v.iva),"imp")}</div>
      ${esPF(regDe(c))&&!(v.ret>0.005)?"":`<div class="rt-full">${t("Retenciones",v.ret,"imp")}</div>`}
    </div>
    <div class="rt-total"><div><span>Total ${cli&&!v.decl?"estimado":"de impuestos"}</span><b>${money(v.total)}</b>${v.ivaFavor>0.005?`<small>IVA a favor: ${money(v.ivaFavor)}</small>`:""}${cli&&!v.decl?`<small>Estimación sujeta a revisión de tu contador.</small>`:""}</div>
      </div>`;
}
// Abonos (complementos de pago) de una factura a crédito: puede pagarse en varias partes
const abonosDe=x=>Object.values(S.movs).filter(y=>y.ref_id===x.id).sort((a,b)=>a.fecha.localeCompare(b.fecha));
const saldoDe=x=>Math.round(((+x.subtotal||0)-abonosDe(x).reduce((s2,y)=>s2+(+y.subtotal||0),0))*100)/100;
const liquidada=x=>saldoDe(x)<=0.5;
function pendientesCobro(c){
  return Object.values(S.movs).filter(x=>x.cliente_id===c.id&&x.tipo==="ingreso"&&est(x)==="I"&&!liquidada(x)).sort((a,b)=>a.fecha.localeCompare(b.fecha));
}
// Tabla limpia de ingresos o gastos (se abre al tocar el apartado)
const TIPO_ING={C:["ok","Cobrado durante el mes"],I:["pend","Pendiente de cobro"],MA:["ant","Complemento de pago"]};
const fechaCorta=f=>{const[,mo,d]=f.split("-");return +d+" de "+MESES[+mo-1].toLowerCase()};
function tablaMovs(c,m,tipo){
  const ing=tipo==="ingreso",ms=movsDe(c.id,m).filter(x=>x.tipo===tipo),adm=esAdmin()&&!S.preview;
  const cobradaEn=x=>{const a=abonosDe(x);return a.length&&liquidada(x)?MESES[a[a.length-1].mes-1].toLowerCase():""};
  const abonada=x=>{const a=abonosDe(x);return a.length&&!liquidada(x)?saldoDe(x):0};
  const neto=x=>(+x.subtotal||0)+(+x.iva||0)-(+x.iva_ret||0)-(+x.isr_ret||0);
  if(!ms.length)return`<p class="muted" style="margin:0;padding:6px 2px">No hay ${ing?"ingresos":"gastos"} en ${MESES[m-1].toLowerCase()}.</p>`;
  let tI=0,tV=0,tR=0,tN=0,fac=0,cob=0;
  const filas=ms.map(x=>{const e=est(x),ed=!S.preview&&puedeEditarMov(x),ce=ing&&e==="I"?cobradaEn(x):"",ret=(+x.iva_ret||0)+(+x.isr_ret||0);
    tI+=+x.subtotal||0;tV+=+x.iva||0;tR+=ret;tN+=neto(x);if(ing){if(e!=="MA")fac+=+x.subtotal||0;if(e!=="I")cob+=neto(x)}
    const ab=ing&&e==="I"?abonada(x):0,chip=ing?(ce?`<span class="tchip ok">Cobrada en ${ce}</span>`:ab?`<span class="tchip pend">Abonada · falta ${money(ab)}</span>`:`<span class="tchip ${TIPO_ING[e][0]}">${TIPO_ING[e][1]}</span>`):(x.deducible===false?`<span class="tchip pend">Sin factura</span>`:`<span class="tchip ok">Con factura pagada</span>`);
    const extra=[tasaDe(x)!=="16"?"IVA "+(tasaDe(x)==="exento"?"exento":tasaDe(x)==="0"?"0 %":"manual"):"",adm?(x.capturado_por==="cliente"?"Capturó el cliente":"Capturó el despacho"):(x.capturado_por==="admin"?"Lo agregó tu contador":"")].filter(Boolean).join(" · ");
    return`<tr><td class="nw">${fechaCorta(x.fecha)}</td><td class="cc"><b>${esc(x.concepto||"Sin concepto")}</b>${extra?`<span>${extra}</span>`:""}${x.nota?`<span class="nota">Nota: ${esc(x.nota)}</span>`:""}</td>
      <td class="ch">${chip}</td><td class="n im" data-l="Importe">${money(x.subtotal)}</td><td class="n iv" data-l="IVA">${money(x.iva)}</td><td class="n rt2" data-l="Retención">${ret?money(ret):"—"}</td><td class="n ne" data-l="Neto"><b>${money(neto(x))}</b></td>
      <td class="acc">${ing&&e==="I"&&!ce&&!S.preview?`<button class="mini go" data-act="pasarCobrado" data-id="${esc(x.id)}">${ab?"Registrar otro pago":"Pasar a cobrado"}</button>`:""}<button class="mini" data-act="mov" data-id="${esc(x.id)}">${ed?"Editar":"Ver"}</button>${ed?`<button class="mini del" data-act="borrarRapido" data-id="${esc(x.id)}">Eliminar</button>`:""}</td></tr>`}).join("");
  return`<div class="grid-wrap"><table class="mv"><thead><tr><th>Fecha</th><th>Concepto</th><th>Tipo</th><th class="n">Importe</th><th class="n">IVA</th><th class="n">Retención</th><th class="n">Neto</th><th></th></tr></thead>
    <tbody>${filas}</tbody><tfoot>
    ${ing?`<tr><td colspan="6">Total facturado (contado y crédito)</td><td class="n">${money(fac)}</td><td class="e"></td></tr><tr class="big"><td colspan="6">TOTAL DE INGRESOS FISCALES DEL MES</td><td class="n">${money(cob)}</td><td class="e"></td></tr>`
      :`<tr class="big"><td colspan="3">TOTAL DE GASTOS FISCALES DEL MES</td><td class="n e">${money(tI)}</td><td class="n e">${money(tV)}</td><td class="n e">${tR?money(tR):"—"}</td><td class="n">${money(tN)}</td><td class="e"></td></tr>`}</tfoot></table></div>`;
}
function grupoMovs(c,m,k,edit){
  const ing=k==="ing",ms=movsDe(c.id,m).filter(x=>x.tipo===(ing?"ingreso":"gasto")),open=S.abre[k];
  const tot=ms.reduce((t,x)=>t+(+x.subtotal||0),0);
  return`<section class="grp${open?" open":""}">
    <div class="grp-top"><button class="grp-h" data-act="abre" data-k="${k}" aria-expanded="${!!open}"><span><b>${ing?"Ingresos":"Gastos"}</b><span class="small muted">${ms.length} ${ms.length===1?"registro":"registros"} · toca para ${open?"ocultar":"ver"} el desglose</span></span><span class="grp-t">${money(tot)}<i>${open?"▴":"▾"}</i></span></button>
      ${edit&&esAdmin()&&!S.preview?`<span class="add-g"><button class="btn add xl-up" data-act="importarMovs" title="Subir ingresos y gastos desde Excel">${ic("down")} Subir Excel</button><button class="btn add xl-up" data-act="subir" title="Subir XML o ZIP de facturas del SAT">${ic("down")} Subir XML</button><button class="btn primary add" data-act="nuevoMov" data-t="${ing?"ingreso":"gasto"}">+ Agregar ${ing?"ingreso":"gasto"}</button></span>`:""}</div>
    ${open?`<div class="grp-b">${tablaMovs(c,m,ing?"ingreso":"gasto")}</div>`:""}</section>`;
}
function listaCliente(c,m){
  const edit=!S.preview&&puedeCapturar(c.id,m);
  const pend=edit&&m===defM?pendientesCobro(c).filter(x=>x.mes<m):[];
  return`${grupoMovs(c,m,"ing",edit)}${grupoMovs(c,m,"gas",edit)}
    ${pend.length?`<section class="card stack"><b>Facturas a crédito pendientes de cobro</b><span class="small muted">Cuando te paguen (completa o una parte), toca “Pasar a cobrado” y se registra el cobro en ${MESES[m-1].toLowerCase()}.</span>
      <div class="grid-wrap"><table class="mv"><thead><tr><th>Fecha</th><th>Concepto</th><th class="n">Importe</th><th class="n">IVA</th><th></th></tr></thead><tbody>${pend.map(x=>`<tr><td class="nw">${fechaCorta(x.fecha)}</td><td class="cc"><b>${esc(x.concepto||"")}</b></td><td class="n">${saldoDe(x)<(+x.subtotal||0)-0.5?money(saldoDe(x))+`<span class="small muted" style="display:block">falta de ${money(x.subtotal)}</span>`:money(x.subtotal)}</td><td class="n">${money(Math.round((+x.iva||0)*saldoDe(x)/((+x.subtotal||0)||1)*100)/100)}</td><td class="acc"><button class="mini go" data-act="pasarCobrado" data-id="${esc(x.id)}">${abonosDe(x).length?"Registrar otro pago":"Pasar a cobrado"}</button></td></tr>`).join("")}</tbody></table></div></section>`:""}
    <p class="note info">Para bajar el IVA es necesario meter facturas de gasto con IVA <b>pagadas</b>.</p>
    <div class="bigbtns two"><button class="tile-btn" data-act="xlsCliente"><b>Descargar Excel</b><span>Precierre del mes</span></button><button class="tile-btn" data-act="pdfCliente"><b>Descargar PDF</b><span>Para imprimir o enviar</span></button></div>`;
}

function ultimaCaptura(c){
  let t="";Object.values(S.movs).forEach(x=>{if(x.cliente_id===c.id){const f=(x.creado||"").slice(0,10)||x.fecha;if(f>t)t=f}});
  if(!t)return"";const[y,mo,d]=t.split("-");return +d+" de "+MESES[+mo-1].toLowerCase()+" de "+y;
}
function hoja(c,m){
  const ms=movsDe(c.id,m),varios=(c.regimenes||[]).length>1,edit=puedeCapturar(c.id,m);
  const I=ms.filter(x=>x.tipo==="ingreso"),G=ms.filter(x=>x.tipo==="gasto");
  const regTd=x=>varios?`<td>${esc(REGS[x.regimen]?REGS[x.regimen].c:"—")}</td>`:"";
  const who=x=>`<td><span class="who">${x.capturado_por==="cliente"?"Cliente":"Despacho"}</span></td>`;
  const cnc=x=>`<td class="wrapc">${esc(x.concepto||"—")}${x.rfc?`<br><span class="small muted">${esc(x.rfc)}</span>`:""}${tasaDe(x)!=="16"?`<br><span class="small muted">IVA ${tasaDe(x)==="exento"?"exento":tasaDe(x)==="0"?"0 %":"manual"}</span>`:""}${x.nota?`<span class="nota">Nota: ${esc(x.nota)}</span>`:""}</td>`;
  const v=n=>n?money(n):"—";
  let eI=0,eV=0,cI=0,cV=0,rV=0,rI=0;
  const filasI=I.map((x,i)=>{const e=est(x),el=e!=="MA",co=e!=="I";
    if(el){eI+=x.subtotal;eV+=x.iva}if(co){cI+=x.subtotal;cV+=x.iva;rV+=x.iva_ret||0;rI+=x.isr_ret||0}
    return`<tr class="xr" data-act="mov" data-id="${esc(x.id)}"><td class="rn">${i+1}</td>${cnc(x)}<td><span class="est est-${e}">${e}</span></td><td>${tieneRet(x)?'<span class="chip">SÍ</span>':'<span class="small muted">NO</span>'}</td>${regTd(x)}
      <td class="n">${el?money(x.subtotal):"—"}</td><td class="n">${el?money(x.iva):"—"}</td><td class="n">${co?money(x.subtotal):"—"}</td><td class="n">${co?money(x.iva):"—"}</td>
      <td class="n">${co?v(x.iva_ret):"—"}</td><td class="n">${co?v(x.isr_ret):"—"}</td>${who(x)}</tr>`}).join("");
  let gI=0,gV=0,gRi=0,gRv=0;
  const filasG=G.map((x,i)=>{gI+=x.subtotal;gV+=x.iva;gRi+=x.isr_ret||0;gRv+=x.iva_ret||0;
    return`<tr class="xr" data-act="mov" data-id="${esc(x.id)}"><td class="rn">${i+1}</td>${cnc(x)}${regTd(x)}
      <td class="n">${money(x.subtotal)}</td><td class="n">${money(x.iva)}</td><td class="n">${v(x.isr_ret)}</td><td class="n">${v(x.iva_ret)}</td>
      <td>${x.deducible===false?'<span class="chip pay">No</span>':'<span class="chip favor">Sí</span>'}</td>${who(x)}</tr>`}).join("");
  const vacio=(cols,t)=>`<tr><td class="rn">1</td><td colspan="${cols}" class="muted" style="white-space:normal;padding:20px 12px">${t}</td></tr>`;
  const ci=varios?11:10,cg=varios?8:7;
  return`${edit?`<div class="actions"><button class="btn primary big" data-act="nuevoMov" data-t="ingreso">+ Ingreso</button><button class="btn primary big" data-act="nuevoMov" data-t="gasto">+ Gasto</button></div>`:""}
    <div class="sec-h"><h3 style="margin:0">Ingresos</h3><span class="small muted">C contado · I crédito · MA complemento de pago</span></div>
    <div class="grid-wrap"><table class="xl"><thead>
      <tr><th class="rn" rowspan="2">#</th><th rowspan="2">Concepto</th><th rowspan="2">Est.</th><th rowspan="2">Ret</th>${varios?'<th rowspan="2">Régimen</th>':""}<th class="n grp" colspan="2">Elaborado</th><th class="n grp" colspan="4">Cobrado</th><th rowspan="2">Capturó</th></tr>
      <tr><th class="n">Importe</th><th class="n">IVA</th><th class="n">Importe</th><th class="n">IVA</th><th class="n">Ret. IVA</th><th class="n">Ret. ISR</th></tr></thead>
      <tbody>${filasI||vacio(ci,"Sin ingresos en "+MESES[m-1].toLowerCase()+".")}
      ${I.length?`<tr class="trt"><td class="rn"></td><td colspan="${varios?4:3}">Totales</td><td class="n">${money(eI)}</td><td class="n">${money(eV)}</td><td class="n">${money(cI)}</td><td class="n">${money(cV)}</td><td class="n">${money(rV)}</td><td class="n">${money(rI)}</td><td></td></tr>`:""}</tbody></table></div>
    <div class="sec-h"><h3 style="margin:0">Gastos</h3></div>
    <div class="grid-wrap"><table class="xl"><thead><tr><th class="rn">#</th><th>Concepto</th>${varios?"<th>Régimen</th>":""}<th class="n">Importe</th><th class="n">IVA</th><th class="n">Ret. ISR</th><th class="n">Ret. IVA</th><th>Deducible</th><th>Capturó</th></tr></thead>
      <tbody>${filasG||vacio(cg,"Sin gastos en "+MESES[m-1].toLowerCase()+".")}
      ${G.length?`<tr class="trt"><td class="rn"></td><td colspan="${varios?2:1}">Totales</td><td class="n">${money(gI)}</td><td class="n">${money(gV)}</td><td class="n">${money(gRi)}</td><td class="n">${money(gRv)}</td><td></td><td></td></tr>`:""}</tbody></table></div>
    <p class="note info">Para bajar el IVA es necesario meter facturas de gasto con IVA pagadas.</p>
    <p class="small muted" style="margin:0">Desliza las tablas hacia los lados para ver todas las columnas. Toca una fila para ${edit?"editarla":"ver el detalle"}.</p>`;
}
function rowsTable(rows,ctx){ // ctx: {c,m,reg} vuelve editables las celdas amarillas
  const editable=ctx&&esAdmin()&&periodo(ctx.c.id,ctx.m).estado!=="declarado";
  return`<table class="calc"><tbody>${rows.map(([l,v,k,key])=>{
    const val=typeof v==="number"?sm(v):esc(v);if(v===""&&k==="sub")return`<tr class="sub hd"><td colspan="2">${esc(l)}</td></tr>`;
    let extra="";
    if(key){const cur=ctx?(ctx.reg?aj(ctx.c.id,ctx.m,ctx.reg,key):num(ajustes(ctx.c.id,ctx.m)[key])):0;
      extra=editable?`<label class="ycap">${"Captura"} <input class="ycell money" type="text" inputmode="decimal" value="${fmtN(cur)}" placeholder="0.00" data-aj="${ctx.reg||""}|${key}" aria-label="${esc(l)}"></label>`
        :(cur?`<span class="ycap"><span class="ytag">Capturado ${money(cur)}</span></span>`:"");}
    return`<tr class="${k||""}"><td>${esc(l)}${extra}</td><td class="v">${val}</td></tr>`}).join("")}</tbody></table>`;
}
function tabCalculo(c,r){
  const ctxI={c,m:S.m,reg:""};
  return`<div class="card"><h3>IVA</h3>${rowsTable([["Trasladado (IVA de facturas cobradas)",r.iva.tras],["Menos: IVA retenido",-r.iva.ret],...(r.iva.pctEx?[["Prorrateo de IVA (hay ingresos exentos)","","sub"],["Ingresos cobrados al 16 %",r.iva.ing16,"sub"],["Ingresos cobrados al 0 %",r.iva.ing0,"sub"],["Ingresos cobrados exentos",r.iva.ingEx,"sub"],["Total de ingresos",r.iva.totIng,"sub"],["Porcentaje exento",(r.iva.pctEx*100).toFixed(2)+" %","sub"],["IVA de gastos (no identificado)",r.iva.ivaGastos,"sub"],["IVA no acreditable (parte exenta)",-r.iva.noAcred,"sub"]]:[]),["Menos: acreditable (gastos con IVA)",-r.iva.acred],
      ["Menos: saldo a favor de meses anteriores",-num(ajustes(c.id,S.m).iva_favor_ant),"","iva_favor_ant"],
      [r.iva.neto>=0?"IVA a pagar":"IVA a favor",Math.abs(r.iva.neto),"total"]],ctxI)}</div>
    ${r.regs.map(x=>`<div class="card"><h3>Cálculo de ISR · ${esc(REGS[x.reg].n)}</h3>${rowsTable(x.rows,{c,m:S.m,reg:x.reg})}</div>`).join("")}
    ${r.ret>0.5?`<div class="card"><h3>Retenciones a enterar</h3>${rowsTable([["ISR retenido a proveedores",Math.max(0,r.G.isrRet)],["IVA retenido a proveedores",Math.max(0,r.G.ivaRet)],["Total",r.ret,"total"]])}</div>`:""}
    <p class="small muted" style="margin:0">${esAdmin()?"Las celdas amarillas se capturan a mano (meses anteriores, PTU, pérdidas, compensaciones y saldos). Lo demás se calcula solo. Las tarifas se cambian en Tablas y tarifas.":"El cálculo final lo confirma tu contador."}</p>`;
}
function tabHistorial(c){
  let ti=0,tg=0,tv=0,tr=0,tt=0;
  const rows=MESES.map((n,i)=>{const m=i+1,p=periodo(c.id,m),r=calc(c,m),v=vals(c,m);
    ti+=r.E.base;tg+=r.G.base;tv+=Math.max(0,v.iva);tr+=v.isr;tt+=v.total;
    const cuando=m===defM&&YEAR===new Date().getFullYear()?"Este mes":"";
    return`<tr class="xr${m===S.m?" sel":""}" data-act="irMes" data-m="${m}"><td>${n.slice(0,3)}${cuando?`<br><span class="small muted">${cuando}</span>`:""}</td><td>${estadoChip(p.estado)}</td>
      <td class="n">${money(r.E.base)}</td><td class="n">${money(r.G.base)}</td><td class="n">${v.iva<0?'<span class="small muted">a favor</span> '+money(-v.iva):money(v.iva)}</td><td class="n">${money(v.isr)}</td><td class="n"><b>${money(v.total)}</b></td></tr>`}).join("");
  return`<div class="grid-wrap"><table class="xl"><thead><tr><th>Mes</th><th>Estado</th><th class="n">Facturado</th><th class="n">Gastos</th><th class="n">IVA</th><th class="n">ISR</th><th class="n">Total</th></tr></thead>
    <tbody>${rows}<tr class="trt"><td>Año</td><td></td><td class="n">${money(ti)}</td><td class="n">${money(tg)}</td><td class="n">${money(tv)}</td><td class="n">${money(tr)}</td><td class="n">${money(tt)}</td></tr></tbody></table></div>
    <p class="small muted" style="margin:0">Toca un mes para abrirlo. Los meses declarados conservan lo que se declaró.</p>`;
}
// Hoja de ACTUALIZACIÓN de una empresa: conceptos de su régimen × 12 meses (igual que el Excel)
const ACT_LBL={ing_ant:"Ingresos acumulables meses ant.",otros_ing:"Otros ingresos adicionales",gas_ant:"Deducc. acumulables meses ant.",otras_ded:"Otras deducciones adicionales",
  depreciacion:"Depreciación",coef:"Coeficiente de utilidad",ptu:"P.T.U. acumulada",perdidas:"Pérdidas fiscales",rendimientos:"Rendimientos acumulados (*)",
  pagos_ant:"Pagos provis. acumulados mes. ant.",isr_ret_ant:"ISR retenido de meses anteriores (*)",comp:"Compensación ISR a favor",iva_favor_ant:"Saldo a favor de IVA meses ant."};
function actualizacionEmpresa(c){
  const reg=regDe(c),cols=COLS_ACT.filter(([,,ap])=>ap.includes(reg));
  const celda=(k,m)=>{
    const decl=periodo(c.id,m).estado==="declarado";
    const v=k==="iva_favor_ant"?num(ajustes(c.id,m).iva_favor_ant):k==="coef"?(aj(c.id,m,reg,"coef")||num(c.coef)):aj(c.id,m,reg,k);
    if(decl)return`<td class="n">${k==="coef"?v.toFixed(4):v?money(v):"—"}</td>`;
    return`<td><input class="ycell money${k==="coef"?" coef":""}${k==="iva_favor_ant"?" iva":""}" type="text" inputmode="decimal" value="${k==="coef"?(v?v.toFixed(4):""):fmtN(v)}" placeholder="${k==="coef"?"0.0000":"0.00"}" data-act2="${esc(c.id)}|${reg}|${k}|${m}" aria-label="${esc(ACT_LBL[k])} ${MESES[m-1]}"></td>`;
  };
  return`<section class="card stack">
    <div class="stack" style="gap:2px"><b style="font-family:var(--font-d);font-size:1.1rem">${esc(c.nombre.toUpperCase())}</b><span class="small muted">ACTUALIZACIÓN DEL PAGO PROVISIONAL · ${esc(REGS[reg].n.toUpperCase())}</span></div>
    ${reg==="601"?`<div class="row between" style="gap:12px;flex-wrap:wrap"><b>¿La empresa tiene actividad de autotransporte?</b><div class="seg" role="group"><button type="button" data-act="setAut" data-v="si" aria-pressed="${esAut(c)}">Sí</button><button type="button" data-act="setAut" data-v="no" aria-pressed="${!esAut(c)}">No</button></div></div>`:""}
    <p class="small muted" style="margin:0">Lo que escribes se guarda solo y se conecta con el precierre de cada mes. Desliza hacia los lados para ver todos los meses.</p>
    <div class="grid-wrap"><table class="xl act actm"><thead><tr><th class="emp">Concepto</th>${MESES.map((n,i)=>`<th class="n${i+1===S.m?" cur":""}">${n}</th>`).join("")}</tr></thead>
    <tbody>${cols.map(([k])=>`<tr${k==="iva_favor_ant"?' class="ivar"':""}><td class="emp"><b>${ACT_LBL[k].toUpperCase()}</b></td>${MESES.map((_,i)=>celda(k,i+1)).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="small" style="margin:0;color:var(--pay);font-weight:700">(*) Puede tener cantidad desde el primer mes.</p>
    <button class="btn primary full btn-save" data-act="guardarAct">${ic("check")} Guardar cambios</button></section>`;
}
// Pestaña de ingresos o gastos: botón de agregar y la tabla
function panelMovs(c,m,k){
  const ing=k==="ing",edit=!S.preview&&puedeCapturar(c.id,m);
  const ms=movsDe(c.id,m).filter(x=>x.tipo===(ing?"ingreso":"gasto"));
  const pend=ing&&edit&&m===defM?pendientesCobro(c).filter(x=>x.mes<m):[];
  return`<section class="card stack mvcard">
    <div class="mv-top"><div><h3 style="margin:0">${ing?"Ingresos":"Gastos"}</h3><span class="small muted">${ms.length} ${ms.length===1?"registro":"registros"} · ${MESES[m-1]} ${YEAR}</span></div>
      ${edit&&esAdmin()&&!S.preview?`<span class="add-g"><button class="btn add xl-up" data-act="importarMovs" title="Subir ingresos y gastos desde Excel">${ic("down")} Subir Excel</button><button class="btn add xl-up" data-act="subir" title="Subir XML o ZIP de facturas del SAT">${ic("down")} Subir XML</button><button class="btn primary add" data-act="nuevoMov" data-t="${ing?"ingreso":"gasto"}">+ Agregar ${ing?"ingreso":"gasto"}</button></span>`:""}</div>
    ${tablaMovs(c,m,ing?"ingreso":"gasto")}</section>
    ${pend.length?`<section class="card stack"><b>Facturas a crédito pendientes de cobro</b><span class="small muted">Cuando te paguen (completa o una parte), toca “Pasar a cobrado” y se registra el cobro en ${MESES[m-1].toLowerCase()}.</span>
      <div class="grid-wrap"><table class="mv"><thead><tr><th>Fecha</th><th>Concepto</th><th class="n">Importe</th><th class="n">IVA</th><th></th></tr></thead><tbody>${pend.map(x=>`<tr><td class="nw">${fechaCorta(x.fecha)}</td><td class="cc"><b>${esc(x.concepto||"")}</b></td><td class="n">${saldoDe(x)<(+x.subtotal||0)-0.5?money(saldoDe(x))+`<span class="small muted" style="display:block">falta de ${money(x.subtotal)}</span>`:money(x.subtotal)}</td><td class="n">${money(Math.round((+x.iva||0)*saldoDe(x)/((+x.subtotal||0)||1)*100)/100)}</td><td class="acc"><button class="mini go" data-act="pasarCobrado" data-id="${esc(x.id)}">${abonosDe(x).length?"Registrar otro pago":"Pasar a cobrado"}</button></td></tr>`).join("")}</tbody></table></div></section>`:""}
    ${ing?"":`<p class="note info">Para bajar el IVA es necesario meter facturas de gasto con IVA <b>pagadas</b>.</p>`}`;
}
const tabsHTML=tabs=>`<div class="tabs${tabs.length>4?" many":""}" role="tablist" style="grid-template-columns:repeat(${tabs.length},1fr)">${tabs.map(([k,l])=>`<button role="tab" data-act="tabC" data-t="${k}" aria-selected="${S.tabC===k}">${l}</button>`).join("")}</div>`;
function viewClienteAdmin(){
  const c=S.clientes[S.cid];if(!c){S.vista="tablero";return viewTablero()}
  const p=periodo(c.id,S.m),r=calc(c,S.m),f=fiscal(c);
  if(!["ing","gas","act","calculo","excel","historial"].includes(S.tabC))S.tabC="ing";
  const otras=c.email_cliente?clientesOrden().filter(x=>x.id!==c.id&&(x.email_cliente||"")===c.email_cliente):[];
  const uc=ultimaCaptura(c);
  return`${quien()}
  <button class="back" data-act="tablero"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Regresar a mis clientes</button>
  <button class="back back-float" data-act="tablero" aria-hidden="true" tabindex="-1"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Mis clientes</button>
  <div class="emp-lay"><aside class="emp-side">
  <div class="sec-t" style="gap:8px">
    <div class="row between" style="gap:10px;flex-wrap:wrap;align-items:flex-start"><h2 style="font-size:1.5rem;overflow-wrap:anywhere">${esc(c.nombre)}</h2>${estadoChip(p.estado)}</div>
    <span class="small muted">${c.grupo?esc(c.grupo)+" · ":""}${c.titular?esc(c.titular)+" · ":""}${(c.regimenes||[]).map(x=>abrev(c,x)).join(" · ")}${f.aut?" · retiene 4 % de IVA":""}${c.rfc?" · "+esc(c.rfc):""} · ${c.email_cliente?esc(c.email_cliente):"sin correo"}${activo(c)?"":" · inactivo"}</span>
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center">${precierreTag(c,S.m)}<span class="small muted">${uc?"Última captura: "+uc:"Sin capturas todavía"}</span>${HIST.some(h=>h.cid===c.id)?`<button class="btn sm ghost" data-act="deshacer" title="Ctrl + Z">↶ Deshacer último cambio</button>`:""}</div>${LEYENDA_ACT}${p.estado==="declarado"?"":estAct(c,S.m)==="ok"?`<button class="btn sm ghost" data-act="marcarAct" data-v="cap" style="align-self:flex-start">Regresar a “En captura”</button>`:`<button class="btn sm" data-act="marcarAct" data-v="ok" style="align-self:flex-start">${ic("check")} Marcar precierre como actualizado</button><span class="small muted" style="margin-top:-4px">Úsalo después de declarar, cuando ya pusiste las cifras reales.</span>`}
  </div>
  <div class="qa">
    <button data-act="verCliente"><i>${ic("eye")}</i><span>Ver como cliente</span></button>
    <button data-act="editCliente"><i>${ic("pen")}</i><span>Editar empresa</span></button>
    <button data-act="descargas"><i>${ic("down")}</i><span>Excel / PDF</span></button>
    <button data-act="subirMovs" data-t=""><i class="up">${ic("down")}</i><span>Subir precierre</span></button>
  </div>
  ${c.email_cliente?`<button class="btn full otra-emp" data-act="otraEmpresa">+ Agregar otra empresa a ${esc(c.grupo||c.titular||c.email_cliente)}</button>`:""}
  ${otras.length?`<div class="otras"><span class="eyebrow">Otras empresas de ${esc(c.grupo||c.titular||"este cliente")}</span><div class="otras-l">${otras.map(x=>`<button data-act="abrir" data-id="${esc(x.id)}"><b>${esc(x.nombre)}</b><span>${(x.regimenes||[]).map(rr=>abrev(x,rr)).join(" · ")}</span></button>`).join("")}</div></div>`:""}
  ${barraMes(true)}
  <section class="card hero">${resumenHero(c,r,p)}${r.notes.length?`<div class="notes">${r.notes.map(t=>`<p class="note">${esc(t)}</p>`).join("")}</div>`:""}</section>
  ${limiteCard(c,S.m)}
  <section class="card stack">${pasos(p.estado)}${accionesAdmin(c,p)}</section>
  </aside><div class="emp-main">
  ${tabsHTML([["ing","Ingresos"],["gas","Gastos"],["act","Actualización"],["calculo","Cálculo"],["excel","Excel"],["historial","Meses"]])}
  <section class="stack">${S.tabC==="ing"||S.tabC==="gas"?panelMovs(c,S.m,S.tabC):S.tabC==="act"?actualizacionEmpresa(c):S.tabC==="calculo"?tabCalculo(c,r):S.tabC==="excel"?`<p class="small muted" style="margin:0">Así queda el precierre, igual que su Excel. Desliza hacia los lados para verlo completo.</p><div class="xlview"><div class="pdoc">${precierreHTML(c,S.m)}</div></div>`:tabHistorial(c)}</section>
  </div></div>`;
}
function enEspera(){return !!(S.auth&&!esAdmin()&&!S.preview&&S.auth.acceso!==undefined&&!(S.auth.acceso&&S.auth.acceso.activo&&S.auth.acceso.rol==="cliente"))}
setInterval(async()=>{if(document.visibilityState!=="visible"||MODO_DEMO||!enEspera())return;try{const s2=await API.session();if(s2){S.auth=s2;if(!enEspera()){await recargar();render();toast("¡Listo! Tu cuenta ya está activa 🎉",4000)}}}catch(e){}},20000);
function viewPanelCliente(){
  const prev=S.preview&&esAdmin();
  if(!prev&&S.auth.acceso!==undefined&&!(S.auth.acceso&&S.auth.acceso.activo&&S.auth.acceso.rol==="cliente"))
    return`${quien()}<section class="card stack espera"><span class="esp-ic">${ic("lock")}</span><h2>Tu cuenta está en espera</h2>
    <p class="muted">Ya creaste tu cuenta con <b>${esc(S.auth.email)}</b>. Falta que el despacho la active; en cuanto lo haga, aquí verás tus empresas.</p>
    <button class="btn primary" data-act="recargar">Ya me avisaron, actualizar</button><a class="btn" href="https://wa.me/522282579452?text=${encodeURIComponent("Hola, ya creé mi cuenta en la app con el correo "+S.auth.email+". ¿Me la pueden activar?")}" target="_blank" rel="noopener">Pedir activación por WhatsApp</a></section>${firma()}`;
  const cs=prev?[S.clientes[S.cid]].filter(Boolean):clientesOrden();
  if(!cs.length)return`${quien()}<section class="card empty"><h2>Tu cuenta todavía no está ligada</h2>
    <p class="muted">Pide al despacho que registre tu correo <b>${esc(S.auth.email)}</b> en tu empresa. En cuanto lo haga, aquí la verás.</p>
    <button class="btn primary" data-act="recargar">Ya me avisaron, actualizar</button></section>${firma()}`;
  const c=S.clientes[S.cid]||cs[0],p=periodo(c.id,S.m),r=calc(c,S.m),f=fiscal(c),mes=MESES[S.m-1].toLowerCase();
  const fin=mesTerminado(S.m);
  const msg=p.estado==="abierto"&&fin?["lock","El mes ya terminó","El mes de "+mes+" ya concluyó: ya no se puede agregar ni cambiar nada."]
    :{bloqueado:["lock","Captura cerrada","Tu contador todavía no abre la captura de "+mes+". Cuando la autorice podrás agregar tus ingresos y gastos."],
    abierto:["warn","Captura abierta",ultimaCaptura(c)?"Fecha de la última captura: "+ultimaCaptura(c)+".":"Todavía no capturas nada en "+mes+"."],
    precierre:["lock","Mes en precierre","Tu contador está revisando y preparando la declaración. Ya no se puede agregar información."],
    declarado:["ok","Mes declarado","Tu declaración de "+mes+" ya se presentó."]}[p.estado];
  if(!["ing","gas","historial"].includes(S.tabC))S.tabC="ing";
  return`${prev?`<div class="banner warn"><div class="stack" style="gap:4px"><strong>Así lo ve el cliente</strong><span class="small">Solo para ver: desde aquí no se puede capturar.</span></div><button class="btn sm" data-act="salirVista">Salir de la vista</button></div>`:quien()}
  <div class="cli-top"><div class="cli-top-l">
  ${(()=>{const nm=(S.auth.perfil&&S.auth.perfil.nombre)||c.titular||"";return`<div class="sec-t"><span class="eyebrow">Mi panel</span><h2 style="font-size:1.6rem">${saludo()}${nm?", "+esc(/^grupo\s/i.test(nm)?nm:nm.split(" ")[0]):""}</h2><span class="small muted">${new Date().toLocaleDateString("es-MX",{weekday:"long",day:"numeric",month:"long"}).replace(/^./,x=>x.toUpperCase())}</span></div>`})()}
  ${cs.length>1?`<div class="stack" style="gap:8px"><span class="grp-lbl"><span class="eyebrow">${esc(cs.map(x=>x.grupo).find(Boolean)||"Mis empresas")} · ${cs.length} empresas</span>${prev?"":`<button class="grp-ed" data-act="renGrupo" data-mail="${esc(c.email_cliente||"")}" aria-label="Cambiar el nombre del grupo" title="Cambiar el nombre del grupo">${ic("pen")}</button>`}</span><div class="emps-x">${cs.map(x=>`<button class="emp-chip" data-act="miCliente" data-id="${esc(x.id)}" aria-pressed="${x.id===c.id}">${regIcon(x)}<span><b>${esc(x.nombre)}</b><small>${(x.regimenes||[]).map(rr=>abrev(x,rr)).join(" · ")}</small></span></button>`).join("")}</div></div>`:""}
  </div><div class="mes-big"><span>Mes que estás trabajando</span><b>${MESES[S.m-1]} ${YEAR}</b><small>${esc(c.nombre)}</small></div></div>
  <div class="emp-lay"><aside class="emp-side">
  <div class="card emp-head"><div class="eh-top">${regIcon(c)}<div class="eh-t"><h2>${esc(c.nombre)}</h2><span>${(c.regimenes||[]).map(x=>REGS[x].n).join(", ")}${(c.regimenes||[]).includes("601")?" · "+esc(c.actividad||"Empresarial"):""}</span></div></div>
    ${f.aut?'<span class="chip warn" style="align-self:flex-start">Autotransporte: se retiene 4 % de IVA</span>':""}
    <div class="stack" style="gap:6px">${precierreTag(c,S.m)}${LEYENDA_ACT}</div></div>
  <section class="card hero">${resumenHero(c,r,p)}</section>
  <div class="mes-row">${barraMes(true)}${prev?"":`<button class="btn icon-r" data-act="recargar" aria-label="Actualizar datos" title="Actualizar datos">↻</button>`}</div>
  <div class="estado-card ${msg[0]}"><span class="ec-ic">${ic(msg[0]==="warn"?"pen":msg[0]==="ok"?"check":"lock")}</span><div class="stack" style="gap:3px;flex:1;min-width:0"><strong>${msg[1]}</strong><span class="small">${msg[2]}</span>${p.estado==="abierto"&&!fin?cuentaRegresiva(S.m):""}
    <span class="ec-nota">Una vez concluido el mes, ya no se podrá actualizar ni agregar nada.</span></div></div>
  ${limiteCard(c,S.m)}
  </aside><div class="emp-main">
  ${!prev&&puedeCapturar(c.id,S.m)?`<div class="quick"><button class="qk ing" data-act="nuevoMov" data-t="ingreso"><span class="qk-ic">+</span><span><b>Agregar ingreso</b><small>Una factura que emitiste</small></span></button><button class="qk gas" data-act="nuevoMov" data-t="gasto"><span class="qk-ic">+</span><span><b>Agregar gasto</b><small>Una factura que pagaste</small></span></button></div>
  <button class="xl-cta" data-act="subir">${ic("down")}<span><b>Sube los XML de tus facturas</b><small>Los XML o el ZIP que bajas del SAT: la app acomoda ingresos, gastos y complementos de pago</small></span>${ic("arrow")}</button>
  <button class="xl-cta" data-act="importarMovs">${ic("down")}<span><b>¿Tienes tus facturas en Excel?</b><small>Súbelo y la app jala tus ingresos y gastos</small></span>${ic("arrow")}</button>`:""}
  ${tabsHTML([["ing","Ingresos"],["gas","Gastos"],["historial","Mis meses"]])}
  <section class="stack">${S.tabC==="historial"?tabHistorial(c):panelMovs(c,S.m,S.tabC)}</section>
  <div class="bigbtns two"><button class="tile-btn dl-t" data-act="xlsCliente"><span class="dl-ic xl">${ic("down")}</span><span><b>Descargar Excel</b><span>Precierre del mes</span></span></button><button class="tile-btn dl-t" data-act="pdfCliente"><span class="dl-ic pdf">${ic("down")}</span><span><b>Descargar PDF</b><span>Para imprimir o enviar</span></span></button></div>
  </div></div>`;
}
async function cargarCuentas(){
  try{S.cuentas=await API.cuentas();S.cuentasErr=null}catch(e){S.cuentasErr=errTxt(e);S.cuentas={usuarios:[],accesos:[],admins:[],perfiles:[]}}
  S.pend=pendientesN();
  if(S.vista==="usuarios")render();
}
function viewUsuarios(){
  const head=`${quien()}<button class="back" data-act="tablero"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Regresar a mis clientes</button>
  <div class="sec-t"><span class="eyebrow">Administración</span><h2 style="font-size:1.5rem">Usuarios y accesos</h2>
    <p class="small muted">Cada persona crea su cuenta en la app con su correo (“Crear mi cuenta”). Después tú la activas aquí como <b>cliente</b>. También puedes activar un correo antes de que cree su cuenta. Hacer a alguien administrador lleva una confirmación aparte.</p></div>`;
  if(!S.cuentas)return head+`<div class="skel"><i style="height:120px"></i><i style="height:84px"></i><i style="height:84px"></i></div>`;
  const C=S.cuentas,M=new Map(),get=e=>{e=(e||"").toLowerCase().trim();if(!e)return null;if(!M.has(e))M.set(e,{email:e});return M.get(e)};
  C.usuarios.forEach(u=>Object.assign(get(u.email),{cuenta:true,creada:u.creada,ultimo:u.ultimo_acceso,conf:u.confirmada}));
  C.accesos.forEach(a=>Object.assign(get(a.email),{acc:a}));
  C.admins.forEach(a=>Object.assign(get(a.email),{admin:true}));
  C.perfiles.forEach(f=>{const x=M.get((f.email||"").toLowerCase());if(x)x.pf=f});
  Object.values(S.clientes).forEach(c=>{const x=get(c.email_cliente);if(x){x.emps=(x.emps||[]);x.emps.push(c);x.tit=x.tit||c.titular;x.grupo=x.grupo||c.grupo}});
  const parecido=e=>{const[u,d]=e.split("@");return[...M.keys()].some(o=>o!==e&&M.get(o).emps&&(o.split("@")[0]===u||o.split("@")[1]===d&&o.split("@")[0].slice(0,5)===u.slice(0,5)))};
  const est=x=>x.admin?["admin","Administrador","ok"]:x.acc&&x.acc.activo&&x.acc.rol==="cliente"?["cliente","Cliente activo","ok"]:x.acc&&!x.acc.activo?["ninguno","Sin acceso","lock"]:x.cuenta?["espera","Esperando activación","pend"]:["nada","Aún no crea su cuenta","neutral"];
  const orden={espera:0,nada:1,cliente:2,admin:3,ninguno:4};
  const lista=[...M.values()].sort((a,b)=>orden[est(a)[0]]-orden[est(b)[0]]||a.email.localeCompare(b.email));
  const esp=lista.filter(x=>est(x)[0]==="espera").length;
  const fecha=d=>d?new Date(d).toLocaleDateString("es-MX",{day:"numeric",month:"short",year:"numeric"}):"";
  return head+`
  ${S.cuentasErr?`<div class="banner warn"><div class="stack" style="gap:2px"><strong>Falta un paso en Supabase</strong><span class="small">Para ver las cuentas hay que correr el SQL nuevo (24 nov). Mientras, puedes activar correos con el formulario. Detalle: ${esc(S.cuentasErr)}</span></div></div>`:""}

  ${(()=>{const card=x=>{const[k,l,cl]=est(x),yo=x.email===S.auth.email,nom=(x.pf&&x.pf.nombre)||x.tit||"";
    const abierto=S.uOpen&&S.uOpen[x.email]||k==="espera",nE=(x.emps||[]).length,sinEmp=!nE&&k!=="admin";
    const titulo=x.grupo&&nE>1?x.grupo:(nom||x.email.split("@")[0]);
    return`<details class="ucard"${abierto?" open":""} data-mail="${esc(x.email)}"><summary class="u-top">${avatar(x.pf,x.email,48,titulo)}<div class="u-txt"><b>${esc(titulo)}${yo?" <small>(tú)</small>":""}</b><span>${esc(x.email)}</span>
      <span class="u-chips"><span class="pill ${cl} sm">${l}</span>${nE?`<span class="u-n">${ic("building")} ${nE} empresa${nE===1?"":"s"}</span>`:""}${sinEmp?`<span class="u-warn">${parecido(x.email)?"¿Correo con error?":"Sin empresas con este correo"}</span>`:""}</span></div>
      <span class="u-chev">${ic("arrow")}</span></summary>
      <div class="u-body">
      ${nE?`<div class="u-emps">${x.emps.map(c=>`<div class="u-e">${regIcon(c)}<span><b>${esc(c.nombre)}</b><small>${esc(abrev(c,regDe(c)))}</small></span></div>`).join("")}</div>`:""}
      ${sinEmp?`<div class="u-nota">Ninguna empresa está registrada con <b>${esc(x.email)}</b>.${parecido(x.email)?" Parece un correo escrito con error (hay otro muy parecido). Si es así, elimina esta cuenta.":" Regístrale su empresa con este correo o revisa que esté bien escrito."}</div>`:""}
      <div class="u-meta">${x.cuenta?`Cuenta creada ${fecha(x.creada)}${x.conf===false?" · correo sin confirmar":""}${x.ultimo?" · último ingreso "+fecha(x.ultimo):" · nunca ha entrado"}`:"Todavía no crea su cuenta en la app"}</div>
      ${k==="admin"?`<div class="u-adm">${ic("lock")}<span>Tiene acceso completo a todos los clientes.</span></div>`
        :`<div class="u-acc two">${[["cliente","Cliente"],["ninguno","Sin acceso"]].map(([r,t])=>`<button class="uopt" data-act="acceso" data-e="${esc(x.email)}" data-r="${r}" aria-pressed="${k===r}"${k===r?" disabled":""}>${t}</button>`).join("")}</div>`}
      <div class="u-links"><button class="u-edit" data-act="editarPersona" data-e="${esc(x.email)}">${ic("pen")} Editar nombre</button>
      ${yo?"":k==="admin"?`<button class="u-edit muted" data-act="quitarAdmin" data-e="${esc(x.email)}">${ic("lock")} Quitar administrador</button>`:`<button class="u-edit muted" data-act="hacerAdmin" data-e="${esc(x.email)}">${ic("lock")} Hacer administrador</button>`}
      ${!yo&&(x.cuenta||x.acc||x.admin)?`<button class="u-del" data-act="eliminarCuenta" data-e="${esc(x.email)}">${ic("trash")} Eliminar cuenta</button>`:""}</div></div></details>`};
    const cli=lista.filter(x=>est(x)[0]!=="admin"),adm=lista.filter(x=>est(x)[0]==="admin"),tab=S.uTab||"cli";
    return`<div class="utabs" role="tablist"><button role="tab" data-act="uTab" data-t="cli" aria-selected="${tab==="cli"}">${ic("users")} Clientes <span>${cli.length}</span></button><button role="tab" data-act="uTab" data-t="adm" aria-selected="${tab==="adm"}">${ic("lock")} Administradores <span>${adm.length}</span></button></div>
    ${tab==="cli"?`${esp?`<div class="banner warn"><div class="stack" style="gap:2px"><strong>${esp} cuenta${esp===1?"":"s"} esperando activación</strong><span class="small">Revisa que sean tus clientes y actívalas con el botón “Cliente”.</span></div></div>`:""}
  <form id="fAcceso" class="card stack" style="gap:14px"><h3 style="font-size:1.05rem">Dar acceso de cliente a un correo</h3>
    <div class="field"><label for="acMail">Correo</label><input id="acMail" name="email" type="email" required placeholder="correo@ejemplo.com" autocomplete="off"></div>
    <input type="hidden" name="rol" value="cliente"><p class="small muted" style="margin:0">Se activa como <b>cliente</b>. Para hacer a alguien administrador, búscalo abajo y toca “Hacer administrador”.</p>
    <button class="btn primary full" type="submit">Activar acceso</button></form>
      <section class="stack" style="gap:12px">${cli.length?'<div class="ulist">'+cli.map(card).join("")+'</div>':`<div class="card empty"><p class="muted">Todavía no hay clientes con cuenta.</p></div>`}</section>`
    :`<p class="small muted" style="margin:0">Tienen acceso total: ven y editan a todos los clientes, dan accesos y cambian las tablas.</p>
      <section class="stack" style="gap:12px"><div class="ulist">${adm.map(card).join("")}</div></section>`}`})()}`;
}
function viewTarifas(){
  const inp=(name,v,d=2)=>`<input class="ycell money" type="text" inputmode="decimal" name="${name}" data-d="${d}" value="${num(v)===0?(0).toFixed(d):fmtN(v,d)}">`;
  return`${quien()}
  <button class="back" data-act="tablero"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Regresar a mis clientes</button>
  <button class="back back-float" data-act="tablero" aria-hidden="true" tabindex="-1"><span style="display:inline-flex;transform:rotate(180deg)">${ic("arrow")}</span>Mis clientes</button>
  <div class="sec-t"><span class="eyebrow">Tablas y tarifas</span><h2 style="font-size:1.5rem">Actualiza las tablas de ISR</h2>
    <p>Se actualizan una vez al año (normalmente en enero) o cuando cambie la ley. Al guardar, todos los cálculos usan los valores nuevos.</p></div>
  <form id="fTarifas" class="stack" style="gap:18px">
    <section class="card stack"><h3 style="margin:0">Personas morales</h3>
      <div class="two"><div class="field"><label>Tasa de ISR personas morales (%)</label>${inp("tasaPM",CFG.tasaPM)}</div>
        <div class="field"><label>Tasa general de IVA (%)</label>${inp("iva",CFG.iva)}</div></div>
      <div class="two"><div class="field"><label>Límite anual RESICO personas morales</label>${inp("limPM",CFG.limPM)}</div>
        <div class="field"><label>Retención de IVA a autotransporte (%)</label>${inp("retAut",CFG.retAut,4)}</div></div></section>
    <section class="card stack"><h3 style="margin:0">Personas físicas · tarifa mensual (art. 96 LISR)</h3>
      <div class="grid-wrap"><table class="xl"><thead><tr><th class="rn">#</th><th class="n">Límite inferior</th><th class="n">Cuota fija</th><th class="n">% sobre excedente</th></tr></thead>
      <tbody>${CFG.tarifaPF.map((t,i)=>`<tr><td class="rn">${i+1}</td><td>${inp("t_li_"+i,t[0])}</td><td>${inp("t_cf_"+i,t[1])}</td><td>${inp("t_pc_"+i,t[2])}</td></tr>`).join("")}</tbody></table></div>
      <div class="two"><div class="field"><label>Retención de IVA personas físicas (%)</label>${inp("retIvaPF",CFG.retIvaPF,4)}</div>
        <div class="field"><label>Retención de ISR personas físicas (%)</label>${inp("retIsrPF",CFG.retIsrPF,4)}</div></div></section>
    <section class="card stack"><h3 style="margin:0">RESICO personas físicas · tasa mensual</h3>
      <div class="grid-wrap"><table class="xl"><thead><tr><th class="rn">#</th><th class="n">Límite inferior (L.I.)</th><th class="n">Tasa (%)</th></tr></thead>
      <tbody>${CFG.resicoPFli.map((t,i)=>`<tr><td class="rn">${i+1}</td><td>${inp("r_h_"+i,t[0])}</td><td>${inp("r_p_"+i,t[1])}</td></tr>`).join("")}</tbody></table></div>
      <div class="two"><div class="field"><label>Límite anual RESICO personas físicas</label>${inp("limPF",CFG.limPF)}</div>
        <div class="field"><label>Retención de ISR RESICO (%)</label>${inp("retIsrResico",CFG.retIsrResico,4)}</div></div></section>
    <button class="btn primary full big" type="submit">Guardar tablas y tarifas</button>
    <div class="two"><button class="btn full" type="button" data-act="plantillaTar">${ic("down")} Descargar en Excel</button><button class="btn full" type="button" data-act="subirTar">${ic("down")} Subir Excel</button></div>
    <button class="btn ghost full" type="button" data-act="tarifasBase">Regresar a los valores originales</button>
  </form>`;
}
function viewTrabajo(){
  if(!S.listo)return`${topMini()}<div class="skel" aria-label="Cargando"><i style="height:28px;width:55%"></i><i style="height:56px"></i><i style="height:64px"></i><i style="height:170px"></i><i style="height:170px"></i></div>`;
  if(!S.auth)return viewLogin();
  if(esAdmin())return S.vista==="cliente"?(S.preview?viewPanelCliente():viewClienteAdmin()):S.vista==="actualizar"?viewActualizar():S.vista==="tarifas"?viewTarifas():S.vista==="usuarios"?viewUsuarios():viewTablero();
  S.cid=S.cid||null;return viewPanelCliente();
}
const APP_VER="1.96"; // súbela junto con el caché de sw.js en cada cambio
const quieto=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
function animarEntrada(){
  if(quieto())return;const app=$("#app");app.classList.remove("enter");void app.offsetWidth;app.classList.add("enter");
  const els=app.querySelectorAll(".rt-t b,.rt-total b,.ccard-tot b");
  els.forEach(el=>{const fin=num(el.textContent.replace(/[^0-9.-]/g,""));if(!(fin>0))return;const t0=performance.now(),D=750;
    const paso=t=>{const u=Math.min(1,(t-t0)/D),e=1-Math.pow(1-u,3);el.textContent=money(fin*e);if(u<1)requestAnimationFrame(paso)};requestAnimationFrame(paso)});
}
/* Medición de uso */
const PH=()=>(window.posthog&&typeof window.posthog.capture==="function")?window.posthog:null;
function rastro(ev,props){try{const p=PH();if(p)p.capture(ev,Object.assign({rol:S.auth?(esAdmin()?"admin":"cliente"):"sin sesión"},props||{}))}catch(e){}}
let PH_ID=null;
function phIdentificar(){try{const p=PH();if(!p||!S.auth||!S.auth.email)return;if(PH_ID===S.auth.email)return;PH_ID=S.auth.email;p.identify(S.auth.email,{email:S.auth.email,rol:esAdmin()?"admin":"cliente"});rastro("sesion_iniciada")}catch(e){}}
function render(){
  phIdentificar();programarAutoArrastre();
  MEMO={};
  const v=S.sec==="contacto"?viewContacto():viewTrabajo();
  $("#app").classList.remove("enter");
  $("#app").innerHTML=v+`<p class="ver">Versión ${APP_VER}</p>`;renderNav();
  $("#app").classList.toggle("wide",S.sec!=="contacto"&&!!S.auth&&(esAdmin()?(S.vista==="cliente"||S.vista==="actualizar"):!!document.querySelector("#app .emp-lay")));

  if(document.getElementById("qCli"))filtrarDOM();
  const key=[S.sec,S.vista,S.cid,S.preview,S.m,S.listo].join("|");
  if(key!==S._vk){S._vk=key;animarEntrada()}
}

/* ================= Formularios ================= */
function openSheet(title,html){$("#sheetTitle").textContent=title;$("#sheetBody").innerHTML=html;$("#sheet").hidden=false}
function closeSheet(){$("#sheet").hidden=true;S.confirm=null;S.mov=null;render()}
function formCliente(c,regIni){
  const nuevo=!c;
  c=c||Object.assign({nombre:"",rfc:"",tipo:REGS[regIni||"601"].t,regimenes:[regIni||"601"],coef:"",email_cliente:"",actividad:"Empresarial",activo:true},S.prefill||{});
  const reg=regDe(c),f=fiscal(c);
  openSheet(c.id?"Editar empresa":"Registrar una nueva empresa",`<form id="fCliente">
    <input type="hidden" name="id" value="${esc(c.id||"")}">
    <fieldset><legend>Régimen</legend><div class="regs">${Object.keys(REGS).map(k=>`<label class="regcard"><input type="radio" name="reg" value="${k}"${k===reg?" checked":""}><span><b>${REGS[k].ab}</b><span class="small muted">${REGS[k].n}</span></span></label>`).join("")}</div></fieldset>
    <fieldset id="wAct"${reg==="601"?"":" hidden"}><legend>Actividad</legend><div class="seg3">${ACTS_601.map(a=>`<label class="pillopt"><input type="radio" name="actividad" value="${a}"${(c.actividad||"Empresarial")===a?" checked":""}><span>${a}</span></label>`).join("")}</div>
      <span class="small muted" id="hAut">Si es autotransporte, a sus ingresos se les retiene el 4 % de IVA (lo ve el cliente y no lo puede cambiar).</span></fieldset>
    <div class="field"><label for="cNom">Nombre o razón social</label><input id="cNom" name="nombre" required value="${esc(c.nombre)}" autocomplete="off"></div>
    <div class="two"><div class="field"><label for="cRfc">RFC (opcional)</label><input id="cRfc" name="rfc" maxlength="13" placeholder="Opcional" value="${esc(c.rfc)}" style="text-transform:uppercase" autocomplete="off"></div>
      <div class="field" id="wCoef"${reg==="601"?"":" hidden"}><label for="cCoef">Coeficiente de utilidad</label><input id="cCoef" name="coef" class="money coef" type="text" inputmode="decimal" value="${num(c.coef)?num(c.coef).toFixed(4):""}" placeholder="0.0000"></div></div>
    <div class="field"><label for="cMail">Correo del cliente (obligatorio)</label><input id="cMail" name="email_cliente" type="email" required value="${esc(c.email_cliente||"")}" autocomplete="off" placeholder="cliente@gmail.com, hotmail, icloud…"><span class="small muted" id="mailHint"></span></div>
    <div class="field"><label for="cGrupo">Nombre del grupo (opcional)</label><input id="cGrupo" name="grupo" value="${esc(c.grupo||"")}" autocomplete="off" placeholder="Ej. Grupo Castizo"><span class="small muted">Si este cliente tiene varias empresas, en tu panel salen juntas dentro de este grupo. Usa el mismo correo en todas.</span></div>
    <div class="field"><label for="cTit">Nombre del dueño (opcional)</label><input id="cTit" name="titular" value="${esc(c.titular||"")}" autocomplete="off" placeholder="Ej. Jaime Hernández"><span class="small muted">Con este nombre lo saluda la app.</span></div>
    <div class="field"><label for="cSit">Situación</label><select id="cSit" name="activo"><option value="1"${activo(c)?" selected":""}>Activo</option><option value="0"${activo(c)?"":" selected"}>Inactivo</option></select></div>
    <fieldset><legend>Características fiscales</legend>
      <div class="fisc"><label class="check"><input type="checkbox" name="rivaOn" id="rivaOn"${f.retIva.aplica?" checked":""}> Le retienen IVA por sus ingresos</label><div class="pct"><input class="money" data-d="4" name="rivaPct" id="rivaPct" type="text" inputmode="decimal" value="${f.retIva.pct||""}" placeholder="0"><span>%</span></div></div>
      <div class="fisc"><label class="check"><input type="checkbox" name="risrOn" id="risrOn"${f.retIsr.aplica?" checked":""}> Le retienen ISR por sus ingresos</label><div class="pct"><input class="money" data-d="4" name="risrPct" id="risrPct" type="text" inputmode="decimal" value="${f.retIsr.pct||""}" placeholder="0"><span>%</span></div></div>
      <ul class="small muted fisc-info" id="fiscInfo"></ul></fieldset>
    ${nuevo?`<fieldset><legend>Antes de crear, confirma</legend><div class="checks">
      <label class="check"><input type="checkbox" required> Revisé el nombre y el correo</label>
      <label class="check"><input type="checkbox" required> El régimen y la actividad son correctos</label>
      <label class="check"><input type="checkbox" required> Capturé el coeficiente de utilidad (si aplica)</label></div></fieldset>`:""}
    <button class="btn primary full big" type="submit">${c.id?"Guardar cambios":"Crear cliente"}</button>
    ${c.id?`<button class="btn danger full" type="button" data-act="borrarCliente">${S.confirm==="cliente"?"Toca otra vez para borrar la empresa y todos sus meses":"Borrar empresa"}</button>`:""}
  </form>`);
  syncClienteForm(false);mailHint();
}
function mailHint(){
  const i=$("#cMail"),h=$("#mailHint");if(!i||!h)return;
  const v=i.value.trim().toLowerCase(),id=($("#fCliente [name=id]")||{}).value;
  const otras=v?clientesOrden().filter(x=>x.id!==id&&(x.email_cliente||"").toLowerCase()===v):[];
  h.innerHTML=otras.length?`Este correo ya tiene acceso a: <b>${otras.map(x=>esc(x.nombre)).join(", ")}</b>. Esta empresa se agregará a su cuenta.`+(()=>{const t=$("#cTit"),n=otras.map(x=>x.titular).find(Boolean);if(t&&n&&!t.value)t.value=n;const g=$("#cGrupo"),gn=otras.map(x=>x.grupo).find(Boolean);if(g&&gn&&!g.value)g.value=gn;return""})()
    :/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)?"Con este correo el cliente crea su cuenta y ve sus empresas. Sirve cualquier correo (Gmail, Hotmail, Outlook, iCloud, Yahoo…).":"";
}
function syncClienteForm(defaults){
  const reg=(document.querySelector('#fCliente input[name="reg"]:checked')||{}).value||"601";
  const act=(document.querySelector('#fCliente input[name="actividad"]:checked')||{}).value||"Empresarial";
  $("#wAct").hidden=reg!=="601";$("#wCoef").hidden=reg!=="601";
  if(defaults){const f=fiscal({regimenes:[reg],actividad:act,tipo:REGS[reg].t});
    $("#rivaOn").checked=f.retIva.aplica;$("#rivaPct").value=f.retIva.pct||"";$("#risrOn").checked=f.retIsr.aplica;$("#risrPct").value=f.retIsr.pct||""}
  const info=[reg==="601"?"ISR: se acumula el ingreso facturado (contado y crédito), con coeficiente de utilidad y tasa "+CFG.tasaPM+" %.":reg==="626"?"ISR: se acumula el ingreso cobrado menos gastos pagados, sin coeficiente, tasa "+CFG.tasaPM+" %.":reg==="626F"?"ISR: tasa RESICO sobre el ingreso cobrado del mes.":"ISR: se acumula el ingreso cobrado y se aplica la tarifa del art. 96.",
    "IVA: se considera solo cuando se cobra.","IVA de cada factura: 16 %, 0 %, exento o manual.",...(reg==="626"||reg==="626F"?["Límite anual RESICO: "+money(reg==="626"?CFG.limPM:CFG.limPF)+"."]:[])];
  $("#fiscInfo").innerHTML=info.map(t=>`<li>${esc(t)}</li>`).join("");
}
function formMov(x){
  const c=S.clientes[S.cid],m=x?x.mes:S.m,edit=!S.preview&&(x?puedeEditarMov(x):puedeCapturar(c.id,m)),f=fiscal(c);
  const tipo0=x?x.tipo:(S.mov&&S.mov.tipo)||"ingreso";
  const hoy=new Date(),dDef=hoy.getFullYear()===YEAR&&hoy.getMonth()+1===m?hoy.getDate():Math.min(15,new Date(YEAR,m,0).getDate());
  x=x||{tipo:tipo0,estatus:"C",fecha:YEAR+"-"+pad(m)+"-"+pad(dDef),concepto:"",rfc:"",regimen:regDe(c),subtotal:"",iva:"",iva_ret:"",isr_ret:"",deducible:true,tasa_iva:"16"};
  const last=new Date(YEAR,m,0).getDate(),dis=edit?"":" disabled",ing=x.tipo==="ingreso",adm=esAdmin();
  const tasa=x.id?tasaDe(x):"16";S.retOn=x.id?tieneRet(x):f.aut;S.retManual=false;S.retRatio=null;S.mvTasa=tasa;
  const puedeRet=f.aut||f.retIva.aplica||f.retIsr.aplica;
  openSheet(x.id?(edit?"Editar":"Detalle"):(ing?"Agregar un ingreso":"Agregar un gasto"),`<form id="fMov">
    <input type="hidden" name="id" value="${esc(x.id||"")}"><input type="hidden" name="tipo" id="mvTipo" value="${x.tipo}"><input type="hidden" name="ref_id" value="${esc(x.ref_id||"")}">
    <div class="seg big" role="group" aria-label="Tipo"><button type="button" data-act="mvTipo" data-t="ingreso" aria-pressed="${ing}"${dis}>Ingreso</button><button type="button" data-act="mvTipo" data-t="gasto" aria-pressed="${!ing}"${dis}>Gasto</button></div>
    <div class="field" id="wEst"${ing?"":" hidden"}><label>¿Cómo se cobró?</label>
      <div class="opts" role="group" aria-label="Estatus">${[["C","Contado","Ya me pagaron (transferencia, tarjeta de crédito o débito)"],["I","Crédito","Todavía no me pagan · luego lo pasas a cobrado"],["MA","Complemento de pago","Me pagaron una factura de otro mes"]].map(([k,l,s2])=>`<button type="button" class="opt" data-act="mvEst" data-e="${k}" aria-pressed="${est(x)===k}"${dis}><b>${l}</b><span>${s2}</span></button>`).join("")}</div>
      <input type="hidden" name="estatus" id="mvEst" value="${est(x)}"></div>
    <div class="field"><label for="mvCon">¿Qué fue? (concepto)</label><input id="mvCon" name="concepto" value="${esc(x.concepto)}" required autocomplete="off"${dis}></div>
    <div class="two"><div class="field"><label for="mvFec">Fecha</label><input id="mvFec" name="fecha" type="date" min="${YEAR}-${pad(m)}-01" max="${YEAR}-${pad(m)}-${pad(last)}" value="${esc(x.fecha)}" required${dis}></div>
      <div class="field"><label for="mvRfc">RFC (opcional)</label><input id="mvRfc" name="rfc" maxlength="13" value="${esc(x.rfc||"")}" style="text-transform:uppercase"${dis}></div></div>
    ${(c.regimenes||[]).length>1?`<div class="field"><label for="mvReg">Régimen</label><select id="mvReg" name="regimen"${dis}>${c.regimenes.map(r=>`<option value="${r}"${r===x.regimen?" selected":""}>${abrev(c,r)}</option>`).join("")}</select></div>`:`<input type="hidden" name="regimen" value="${regDe(c)}">`}
    <div class="field"><label for="mvSub">Importe sin IVA</label><div class="moneyin"><span>$</span><input id="mvSub" name="subtotal" class="money" type="text" inputmode="decimal" value="${x.subtotal===""?"":fmtN(x.subtotal)}" placeholder="0.00" required${dis}><button type="button" class="pmbtn" title="Nota de crédito: cambia a negativo" aria-label="Cambiar a negativo (nota de crédito)" onclick="const i=document.getElementById('mvSub');i.value=i.value?fmtN(-num(i.value)):'-';i.focus();syncMov(true)"${dis}>−/+</button></div><small class="small muted" style="display:block;margin-top:4px">Nota de crédito: escribe el importe en negativo o toca −/+.</small></div>
    <div class="field"><label>Tasa de IVA</label><div class="seg4" role="group" aria-label="Tasa de IVA">${IVA_TASAS.map(([k,l])=>`<button type="button" data-act="mvTasa" data-t="${k}" aria-pressed="${tasa===k}"${dis}>${l}</button>`).join("")}</div>
      <input type="hidden" name="tasa_iva" id="mvTasa" value="${tasa}"></div>
    <div class="field"><label for="mvIva">IVA</label><div class="moneyin"><span>$</span><input id="mvIva" name="iva" class="money" type="text" inputmode="decimal" value="${x.iva===""?"":fmtN(x.iva)}" placeholder="0.00"${tasa==="manual"&&edit?"":" readonly"}${dis}></div><span class="small muted" id="hIva">${tasa==="manual"?"Escribe el IVA a mano.":"Se calcula solo."}</span></div>
    <div class="field" id="wRet"${ing&&puedeRet?"":" hidden"}>
      ${f.aut?`<label>Retención</label><span class="small">Autotransporte: se retiene el ${f.retIva.pct} % de IVA de lo cobrado.</span>`
      :`<label>¿La factura lleva retención?</label><span class="small muted">Pasa cuando le facturas a una empresa: te paga un poco menos y ella entera el impuesto.</span>
      <div class="seg" role="group" aria-label="Retención"><button type="button" data-act="mvRet" data-v="no" aria-pressed="${!S.retOn}"${dis}>No</button><button type="button" data-act="mvRet" data-v="si" aria-pressed="${S.retOn}"${dis}>Sí</button></div>`}
      <span class="small muted" id="hRetT"></span></div>
    <div class="field" id="wRetG"${ing||esPF(regDe(c))?" hidden":""}><label>¿Le retuviste impuestos a tu proveedor?</label>
      <div class="seg" role="group" aria-label="Retención a proveedor"><button type="button" data-act="mvRetG" data-v="no" aria-pressed="${!(x.id&&tieneRet(x))}"${dis}>No</button><button type="button" data-act="mvRetG" data-v="si" aria-pressed="${!!(x.id&&tieneRet(x))}"${dis}>Sí</button></div></div>
    <div class="two" id="wRetIn"${(ing&&adm&&puedeRet)||(!ing&&x.id&&tieneRet(x))?"":" hidden"}>
      <div class="field"><label for="mvIvr" id="lIvr">${ing?"IVA retenido":"IVA que retuviste"} <span class="small muted">(en positivo)</span></label><input id="mvIvr" name="iva_ret" class="money" type="text" inputmode="decimal" value="${fmtN(x.iva_ret)}" placeholder="0.00"${dis}></div>
      <div class="field"><label for="mvIsr" id="lIsr">${ing?"ISR retenido":"ISR que retuviste"} <span class="small muted">(en positivo)</span></label><input id="mvIsr" name="isr_ret" class="money" type="text" inputmode="decimal" value="${fmtN(x.isr_ret)}" placeholder="0.00"${dis}></div></div>
    <input type="hidden" name="deducible" value="on">
    <div class="field"><label for="mvNota">${adm?"Nota del cliente":"¿Alguna duda o nota para tu contador? (opcional)"}</label><textarea id="mvNota" name="nota" rows="2" placeholder="${adm?"Sin nota":"Ej. Esta factura es de un pago parcial"}"${dis}>${esc(x.nota||"")}</textarea></div>
    ${x.id?`<p class="small muted" style="margin:0">Capturó: ${x.capturado_por==="cliente"?"el cliente":"el despacho"}</p>`:""}
    ${edit?(x.id?`<button class="btn primary full big" type="submit" name="next" value="cerrar">Guardar cambios</button>`
      :`<button class="btn primary full big" type="submit" name="next" value="otro">Guardar y agregar otro</button><button class="btn full" type="submit" name="next" value="cerrar">Guardar y cerrar</button>`)
      :`<p class="note">${S.preview?"Vista del cliente: solo para ver.":adm?"Este mes ya está declarado: regrésalo a precierre para modificarlo.":"Este movimiento ya no se puede modificar."}</p>`}
    ${x.id&&edit?`<button class="btn danger full" type="button" data-act="borrarMov" data-id="${esc(x.id)}">${S.confirm===x.id?"Toca otra vez para borrar":"Borrar"}</button>`:""}
  </form>`);
  syncMov(!x.id);
}
// Recalcula IVA y retenciones del formulario
function syncMov(recalcRet){
  const c=S.clientes[S.cid];if(!c||!$("#fMov"))return;
  const ing=$("#mvTipo").value==="ingreso",sub=num($("#mvSub").value),t=$("#mvTasa").value,iv=$("#mvIva");
  if(t!=="manual"&&!iv.disabled){const v=t==="16"?Math.round(sub*CFG.iva)/100:0;iv.value=sub?fmtN(v):""}
  if(!ing)return;
  const r=S.retRatio&&S.retOn?{iva:Math.round(sub*S.retRatio.iva*100)/100,isr:Math.round(sub*S.retRatio.isr*100)/100}:retDe(c,sub,$("#mvEst").value,S.retOn),f=fiscal(c),h=$("#hRetT");
  if(recalcRet&&!S.retManual&&!$("#mvIvr").disabled){$("#mvIvr").value=r.iva?fmtN(r.iva):"";$("#mvIsr").value=r.isr?fmtN(r.isr):""}
  if(h)h.textContent=(f.aut||S.retOn)?($("#mvEst").value==="I"?"Queda anotada y se descuenta cuando te paguen · ":"")+"Retención: IVA "+money(num($("#mvIvr").value))+(f.aut?"":" · ISR "+money(num($("#mvIsr").value))):"Sin retención.";
}

/* ================= Excel (.xlsx con formato, generado aquí mismo) y PDF ================= */
async function descargar(filename,data,mime){
  if(DL&&typeof data==="string"){try{await DL.save({filename,data})}catch(e){toast("No se descargó el archivo")}return}
  try{const url=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type:(mime||"text/plain")+";charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),4000)}catch(e){toast("No se pudo descargar el archivo")}
}
const r2=n=>Math.round((n||0)*100)/100;
const XL=(()=>{
  let T=null;
  const crc=u=>{if(!T){T=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;T[n]=c>>>0}}
    let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=T[(c^u[i])&255]^(c>>>8);return(c^0xFFFFFFFF)>>>0};
  const enc=new TextEncoder();
  function zip(files){ // sin compresión (store)
    const parts=[],cen=[];let off=0;
    const d=new Date(),dt=((d.getFullYear()-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate(),tm=(d.getHours()<<11)|(d.getMinutes()<<5)|(d.getSeconds()>>1);
    for(const f of files){
      const name=enc.encode(f.name),data=typeof f.data==="string"?enc.encode(f.data):f.data,c=crc(data);
      const h=new DataView(new ArrayBuffer(30));
      h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(6,0x0800,true);h.setUint16(8,0,true);h.setUint16(10,tm,true);h.setUint16(12,dt,true);
      h.setUint32(14,c,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);h.setUint16(28,0,true);
      parts.push(new Uint8Array(h.buffer),name,data);
      const z=new DataView(new ArrayBuffer(46));
      z.setUint32(0,0x02014b50,true);z.setUint16(4,20,true);z.setUint16(6,20,true);z.setUint16(8,0x0800,true);z.setUint16(10,0,true);z.setUint16(12,tm,true);z.setUint16(14,dt,true);
      z.setUint32(16,c,true);z.setUint32(20,data.length,true);z.setUint32(24,data.length,true);z.setUint16(28,name.length,true);z.setUint32(42,off,true);
      cen.push(new Uint8Array(z.buffer),name);off+=30+name.length+data.length;
    }
    const cl=cen.reduce((t,a)=>t+a.length,0),e=new DataView(new ArrayBuffer(22));
    e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,cl,true);e.setUint32(16,off,true);
    return new Blob([...parts,...cen,new Uint8Array(e.buffer)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  const x=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const col=n=>{let s="";n++;while(n){const m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=Math.floor((n-1)/26)}return s};
  // Estilos: nombre → índice de cellXfs
  const ST=["base","titulo","sub","texto","enc","celda","dinero","dineroTot","etiq","coef","grande","nota","amarillo","rojo","negrita","dineroLibre","encIzq","totalRojo","verde","naranja","banner","mesGrande","seccion","kpiEtq","kpiVal","kpiTot","kpiTotEtq","etqGris","celdaC","encIzqBlanco"];
  const S_=k=>Math.max(0,ST.indexOf(k));
  const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00;[Red]-&quot;$&quot;#,##0.00"/><numFmt numFmtId="165" formatCode="0.0000"/></numFmts>
<fonts count="16"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FF1F2A4D"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1F2A4D"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><i/><sz val="9"/><color rgb="FF6B7280"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FF3F5A9E"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FFC0392B"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FF1E7B4F"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFC62828"/><name val="Calibri"/></font><font><b/><sz val="17"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF3F5A9E"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="9"/><color rgb="FF5A6478"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FF1F2A4D"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="9"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3F5A9E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF3F5F9"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8ECF6"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3F4EA"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE3E1"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14324B"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD5DAE5"/></left><right style="thin"><color rgb="FFD5DAE5"/></right><top style="thin"><color rgb="FFD5DAE5"/></top><bottom style="thin"><color rgb="FFD5DAE5"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${ST.length}">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="4" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="164" fontId="7" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="8" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="9" fillId="7" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="10" fillId="8" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf numFmtId="0" fontId="11" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="12" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf numFmtId="0" fontId="13" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" indent="1"/></xf>
<xf numFmtId="164" fontId="14" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="164" fontId="15" fillId="8" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" indent="1"/></xf>
<xf numFmtId="0" fontId="13" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  class Hoja{
    constructor(nombre){this.nombre=nombre.replace(/[\\\/?*\[\]:]/g," ").slice(0,31);this.c={};this.m=[];this.w=[];this.h={};this.land=true}
    set(r,c,v,s){if(v==null||v==="")v=v===""?"":null;this.c[r+","+c]={v,s:S_(s||(typeof v==="number"?"dineroLibre":"texto"))};return this}
    merge(r1,c1,r2,c2){this.m.push(col(c1)+(r1+1)+":"+col(c2)+(r2+1));return this}
    xml(){
      const rows={};for(const k in this.c){const[r,c]=k.split(",").map(Number);(rows[r]=rows[r]||[]).push([c,this.c[k]])}
      const sd=Object.keys(rows).map(Number).sort((a,b)=>a-b).map(r=>`<row r="${r+1}"${this.h[r]?` ht="${this.h[r]}" customHeight="1"`:""}>${rows[r].sort((a,b)=>a[0]-b[0]).map(([c,o])=>{const ref=col(c)+(r+1);
        if(o.v==null||o.v==="")return`<c r="${ref}" s="${o.s}"/>`;
        return typeof o.v==="number"?`<c r="${ref}" s="${o.s}"><v>${isFinite(o.v)?o.v:0}</v></c>`:`<c r="${ref}" s="${o.s}" t="inlineStr"><is><t xml:space="preserve">${x(o.v)}</t></is></c>`}).join("")}</row>`).join("");
      return`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>${this.w.length?`<cols>${this.w.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols>`:""}<sheetData>${sd}</sheetData>${this.m.length?`<mergeCells count="${this.m.length}">${this.m.map(m=>`<mergeCell ref="${m}"/>`).join("")}</mergeCells>`:""}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup orientation="${this.land?"landscape":"portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
    }
  }
  function libro(hojas){
    const n=hojas.length;
    return zip([
      {name:"[Content_Types].xml",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${hojas.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`},
      {name:"_rels/.rels",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`},
      {name:"xl/workbook.xml",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${hojas.map((h,i)=>`<sheet name="${x(h.nombre)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`},
      {name:"xl/_rels/workbook.xml.rels",data:`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${hojas.map((_,i)=>`<Relationship Id="rId${i+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}<Relationship Id="rId${n+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`},
      {name:"xl/styles.xml",data:styles},
      ...hojas.map((h,i)=>({name:`xl/worksheets/sheet${i+1}.xml`,data:h.xml()}))]);
  }
  return{Hoja,libro};
})();
const fechaLarga=()=>new Date().toLocaleDateString("es-MX",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
// Datos del precierre de una empresa/régimen, iguales para Excel y PDF
const vistaCliente=()=>!esAdmin()||!!S.preview;
const esPF=reg=>reg==="612"||reg==="606"||reg==="626F";
// Columnas del precierre según el régimen, igual que cada Excel del despacho
function colsPrecierre(reg){
  const pf=esPF(reg),E=(a,e)=>e!=="MA",C=(a,e)=>e!=="I",TL={"16":"16 %","0":"0 %","exento":"EXENTO","manual":"MANUAL"};
  const ing=[["CONCEPTO","",(a)=>a.concepto||"","t"],["F","",(a,e)=>e==="I"?"1":e,"c"]];
  if(pf)ing.push(["RET","",(a)=>tieneRet(a)?"SÍ":"NO","c"]);
  ing.push(["IMPORTE","FACTURAS ELABORADAS",(a,e)=>E(a,e)?a.subtotal:"","$"]);
  if(reg==="612")ing.push(["TASA IVA","FACTURAS ELABORADAS",(a,e)=>E(a,e)?(TL[tasaDe(a)]||tasaDe(a)):"","c"]);
  ing.push(["IVA","FACTURAS ELABORADAS",(a,e)=>E(a,e)?a.iva:"","$"],["IMPORTE","FACTURAS COBRADAS",(a,e)=>C(a,e)?a.subtotal:"","$"],["IVA","FACTURAS COBRADAS",(a,e)=>C(a,e)?a.iva:"","$"],
    [pf?"RETENCIÓN IVA":"RET. IVA","FACTURAS COBRADAS",(a,e)=>C(a,e)&&a.iva_ret?a.iva_ret:"","$"]);
  if(pf)ing.push(["RETENCIÓN ISR","FACTURAS COBRADAS",(a,e)=>C(a,e)&&a.isr_ret?a.isr_ret:"","$"]);
  const gas=[["CONCEPTO","GASTOS PAGADOS FACTURADOS",(g)=>(g.concepto||"")+(g.deducible===false?" (sin factura)":""),"t"],["IMPORTE","GASTOS PAGADOS FACTURADOS",(g)=>g.subtotal,"$"],["IVA","GASTOS PAGADOS FACTURADOS",(g)=>g.iva,"$"]];
  if(!pf)gas.push(["RETENCIÓN IVA","GASTOS PAGADOS FACTURADOS",(g)=>g.iva_ret||"","$"],["RETENCIÓN ISR","GASTOS PAGADOS FACTURADOS",(g)=>g.isr_ret||"","$"]);
  return{ing,gas,pf};
}
function datosPrecierre(c,reg,m){
  const r=calc(c,m),v=vals(c,m),isr=r.regs.find(x=>x.reg===reg)||r.regs[0];
  const ms=movsDe(c.id,m).filter(x=>!x.regimen||x.regimen===reg||(c.regimenes||[]).length===1);
  return{r,v,isr,I:ms.filter(x=>x.tipo==="ingreso"),G:ms.filter(x=>x.tipo==="gasto")};
}
function hojaPrecierre(c,reg,m){
  const H=new XL.Hoja(abrev(c,reg)+" "+MESES[m-1]);const{r,v,isr,I,G}=datosPrecierre(c,reg,m),cli=vistaCliente(),ok=actualizado(c,m);
  const CP=colsPrecierre(reg),W=CP.ing.length,last=W-1;
  const fm=CP.ing.findIndex(c2=>c2[3]==="$"),money=CP.ing.map((c2,k)=>c2[3]==="$"?k:-1).filter(k=>k>=0);
  H.w=CP.ing.map(c2=>c2[3]==="t"?40:c2[3]==="c"?9:17);H.land=W>8;
  const fila=(row,from,to,st)=>{for(let k=from;k<=to;k++)if(!H.c[row+","+k])H.set(row,k,"",st)};
  const barra=(row,txt,to=last,st="seccion")=>{H.set(row,0,txt,st);fila(row,1,to,st);H.merge(row,0,row,to);H.h[row]=22};
  let R=0;
  // Encabezado
  barra(R,c.nombre.toUpperCase(),last,"banner");H.h[R]=34;R++;
  H.set(R,0,"PRECIERRE DE "+MESES[m-1].toUpperCase()+" "+YEAR,"mesGrande");H.merge(R,0,R,last);H.h[R]=26;R+=2;
  const info=(l,val,st="texto")=>{H.set(R,0,l,"etqGris");H.set(R,1,val,st);H.merge(R,1,R,last);H.h[R]=16;R++};
  info("RÉGIMEN",REGS[reg].n.toUpperCase()+(reg==="601"?" · "+(c.actividad||"Empresarial").toUpperCase():""));
  if(reg==="601")info("COEFICIENTE DE UTILIDAD",num(c.coef).toFixed(4));
  info("FECHA DEL REPORTE",fechaLarga());
  H.set(R,0,"ESTATUS","etqGris");H.set(R,1,ok?"PRECIERRE ACTUALIZADO":estAct(c,m)==="cap"?"PRECIERRE EN CAPTURA":"PRECIERRE PENDIENTE POR ACTUALIZAR",ok?"verde":"naranja");fila(R,2,Math.min(last,fm+1),ok?"verde":"naranja");H.merge(R,1,R,Math.min(last,fm+1));H.h[R]=18;R+=2;
  // Resumen
  const vEnd=Math.min(last,fm+1);
  barra(R,"RESUMEN DEL MES",vEnd);R++;
  const kpis=[["INGRESOS DEL MES",r.ing],["GASTOS DEL MES",r.G.base],["ISR ESTIMADO",isr.pago],["IVA ESTIMADO",Math.max(0,v.iva)],...(v.ret>0.005?[["RETENCIONES",v.ret]]:[]),...(v.ivaFavor>0.005?[["IVA A FAVOR",v.ivaFavor]]:[])];
  for(const[l,val]of kpis){H.set(R,0,l,"kpiEtq");fila(R,1,fm-1,"kpiEtq");if(fm>1)H.merge(R,0,R,fm-1);H.set(R,fm,r2(val),"kpiVal");fila(R,fm+1,vEnd,"kpiVal");if(vEnd>fm)H.merge(R,fm,R,vEnd);H.h[R]=20;R++}
  H.set(R,0,"TOTAL ESTIMADO","kpiTotEtq");fila(R,1,fm-1,"kpiTotEtq");if(fm>1)H.merge(R,0,R,fm-1);H.set(R,fm,r2(v.total),"kpiTot");fila(R,fm+1,vEnd,"kpiTot");if(vEnd>fm)H.merge(R,fm,R,vEnd);H.h[R]=26;R+=2;
  // Ingresos
  barra(R,"INGRESOS DEL MES · "+I.length+" REGISTRO"+(I.length===1?"":"S"));R++;
  H.set(R,0,"F = forma: C = de contado · 1 = crédito (no pagado) · MA = cobro de meses anteriores","nota");H.merge(R,0,R,last);R++;
  for(let k=0;k<W;){const c2=CP.ing[k];
    if(!c2[1]){H.set(R,k,c2[0],"enc");H.set(R+1,k,"","enc");H.merge(R,k,R+1,k);k++;continue}
    let j=k;while(j+1<W&&CP.ing[j+1][1]===c2[1])j++;
    for(let q=k;q<=j;q++){H.set(R,q,q===k?c2[1]:"","enc");H.set(R+1,q,CP.ing[q][0],"enc")}if(j>k)H.merge(R,k,R,j);k=j+1}
  H.h[R]=20;H.h[R+1]=18;R+=2;
  const ti={};
  if(!I.length){H.set(R,0,"Sin ingresos en este mes","celda");fila(R,1,last,"celda");H.merge(R,0,R,last);R++}
  for(const a of I){CP.ing.forEach((c2,k)=>{const val=c2[2](a,est(a));if(c2[3]==="$"){H.set(R,k,val!==""?r2(val):"","dinero");if(val!=="")ti[k]=(ti[k]||0)+num(val)}else H.set(R,k,val,c2[3]==="c"?"celdaC":"celda")});H.h[R]=17;R++}
  CP.ing.forEach((c2,k)=>H.set(R,k,k===0?"TOTALES":c2[3]==="$"?r2(ti[k]||0):"",c2[3]==="$"?"dineroTot":"etiq"));H.h[R]=20;R+=2;
  // Gastos (las cantidades caen bajo las columnas de importe de ingresos)
  const gm=CP.gas.slice(1),gc=gm.map((_,k)=>money[k]),gEnd=gc[gc.length-1];
  barra(R,"GASTOS DEL MES · "+G.length+" REGISTRO"+(G.length===1?"":"S"),gEnd);R++;
  const enc=(row,txt0,arr,st)=>{H.set(row,0,txt0,st);fila(row,1,fm-1,st);if(fm>1)H.merge(row,0,row,fm-1);for(let k=fm;k<=gEnd;k++){const q=gc.indexOf(k);H.set(row,k,q>=0?arr[q]:"",st)}};
  enc(R,"CONCEPTO",gm.map(c2=>c2[0]),"enc");H.h[R]=20;R++;
  const tg={};
  if(!G.length){H.set(R,0,"Sin gastos en este mes","celda");fila(R,1,gEnd,"celda");H.merge(R,0,R,gEnd);R++}
  for(const g of G){H.set(R,0,CP.gas[0][2](g),"celda");fila(R,1,fm-1,"celda");if(fm>1)H.merge(R,0,R,fm-1);
    for(let k=fm;k<=gEnd;k++){const q=gc.indexOf(k);if(q<0){H.set(R,k,"","celda");continue}const val=gm[q][2](g);H.set(R,k,val!==""?r2(val):"","dinero");if(val!=="")tg[q]=(tg[q]||0)+num(val)}H.h[R]=17;R++}
  H.set(R,0,"TOTALES","etiq");fila(R,1,fm-1,"etiq");if(fm>1)H.merge(R,0,R,fm-1);for(let k=fm;k<=gEnd;k++){const q=gc.indexOf(k);H.set(R,k,q>=0?r2(tg[q]||0):"",q>=0?"dineroTot":"etiq")}H.h[R]=20;R+=2;
  // Cálculos: solo el despacho
  if(!cli){
    const tabla=(titulo,rows)=>{barra(R,titulo,fm);R++;
      for(const[l,val,k,key]of rows){
        if(val===""&&k==="sub"){H.set(R,0,l.toUpperCase(),"negrita");R++;continue}
        const st=k==="total"?"etiq":"celda";H.set(R,0,l.toUpperCase(),st);fila(R,1,fm-1,st);if(fm>1)H.merge(R,0,R,fm-1);
        H.set(R,fm,typeof val==="number"?r2(val):val,k==="total"?"totalRojo":key?"amarillo":typeof val==="number"?"dinero":"celda");H.h[R]=17;R++}
      R++};
    tabla("CÁLCULO DE ISR · "+REGS[reg].n.toUpperCase(),isr.rows);
    const iv=r.iva;
    tabla("CÁLCULO DE IVA",[["IVA trasladado (cobrado)",iv.tras],["Menos: IVA retenido",-iv.ret],...(iv.pctEx?[["Menos: IVA acreditable (prorrateado, "+(iv.pctEx*100).toFixed(2)+" % exento)",-iv.acred]]:[["Menos: IVA acreditable (gastos pagados)",-iv.acred]]),["Menos: saldo a favor de periodos anteriores",-iv.ant,"","iva_favor_ant"],[iv.neto>=0?"IVA a pagar":"IVA a favor",Math.abs(iv.neto),"total"]]);
    if(r.ret>0.005)tabla("RETENCIONES A ENTERAR",[["ISR retenido a proveedores",Math.max(0,r.G.isrRet)],["IVA retenido a proveedores",Math.max(0,r.G.ivaRet)],["Total",r.ret,"total"]]);
  }
  H.set(R,0,cli?"Generado con la app de Sol-EMP · Impuesto estimado: el monto final lo confirma tu contador.":"Generado con la app de Sol-EMP · Las celdas amarillas son datos capturados por el despacho.","nota");H.merge(R,0,R,last);
  return H;
}
function hojaMeses(c){
  const H=new XL.Hoja("Meses "+YEAR);H.land=false;H.w=[16,26,16,16,16,16,16,18];
  H.set(0,0,c.nombre.toUpperCase(),"banner");for(let k=1;k<8;k++)H.set(0,k,"","banner");H.merge(0,0,0,7);H.h[0]=34;
  H.set(1,0,"RESUMEN DE MESES "+YEAR,"mesGrande");H.merge(1,0,1,7);H.h[1]=26;
  ["MES","ESTADO","INGRESOS","GASTOS","IVA","ISR","RETENCIONES","TOTAL"].forEach((t,i)=>H.set(3,i,t,"enc"));H.h[3]=20;
  const T=[0,0,0,0,0,0];
  MESES.forEach((n,i)=>{const mm=i+1,rr=calc(c,mm),vv=vals(c,mm),row=[r2(rr.ing),r2(rr.G.base),r2(vv.iva),r2(vv.isr),r2(vv.ret),r2(vv.total)];
    H.set(4+i,0,n.toUpperCase(),"celda");H.set(4+i,1,ESTADOS[periodo(c.id,mm).estado].l,"celda");row.forEach((val,k)=>{H.set(4+i,2+k,val,k===5?"dineroTot":"dinero");T[k]+=val})});
  H.set(16,0,"AÑO","etiq");H.set(16,1,"","etiq");T.forEach((val,k)=>H.set(16,2+k,r2(val),"dineroTot"));
  return H;
}
function xlsCliente(){
  const c=S.clientes[S.cid],m=S.m;
  const hojas=[...(c.regimenes||[]).map(reg=>hojaPrecierre(c,reg,m)),hojaMeses(c)];
  descargar(("PRECIERRE-"+(c.nombre)+"-"+MESES[m-1]+"-"+YEAR).replace(/[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ-]+/g,"-")+".xlsx",XL.libro(hojas));
}
function xlsTablero(){
  const H=new XL.Hoja("Panel "+MESES[S.m-1]);H.w=[6,36,30,12,14,14,24,15,15,15,17];
  H.set(0,0,"PANEL DEL ADMINISTRADOR","titulo").merge(0,0,0,10);H.h[0]=26;
  H.set(1,0,"NOMBRE DEL ADMINISTRADOR:","negrita");H.set(1,3,(S.auth&&S.auth.nombre||S.auth&&S.auth.email||"").toUpperCase(),"sub");
  H.set(2,0,"MES:","negrita");H.set(2,3,MESES[S.m-1].toUpperCase()+" "+YEAR,"sub");H.set(3,0,"FECHA DEL REPORTE:","negrita");H.set(3,3,fechaLarga(),"texto");
  ["NO.","NOMBRE","CORREO","SITUAC.","TIPO","ÚLTIMA MODIF.","ESTATUS","ISR","IVA","RETENCIONES","TOTAL IMPUESTOS"].forEach((t,i)=>H.set(5,i,t,"enc"));H.h[5]=22;
  const T=[0,0,0,0];
  clientesOrden().forEach((c,i)=>{const v=vals(c,S.m),ok=actualizado(c,S.m),R=6+i;
    [i+1,c.nombre,c.email_cliente||"",activo(c)?"ACTIVO":"INACTIVO",(c.regimenes||[]).map(r=>abrev(c,r)).join(" / "),ultimaMod(c)].forEach((val,k)=>H.set(R,k,k===0?String(val):val,"celda"));
    H.set(R,6,ok?"ACTUALIZADO":estAct(c,S.m)==="cap"?"EN CAPTURA":"PENDIENTE DE ACTUALIZAR",ok?"verde":"naranja");
    [v.isr,Math.max(0,v.iva),v.ret,v.total].forEach((val,k)=>{H.set(R,7+k,r2(val),k===3?"dineroTot":"dinero");if(activo(c))T[k]+=val})});
  const R=6+clientesOrden().length;H.set(R,0,"","etiq");H.set(R,1,"TOTAL (ACTIVOS)","etiq");for(let k=2;k<7;k++)H.set(R,k,"","etiq");T.forEach((val,k)=>H.set(R,7+k,r2(val),"dineroTot"));
  descargar(("PANEL-"+MESES[S.m-1]+"-"+YEAR).toUpperCase()+".xlsx",XL.libro([H]));
}
// PDF: vista de impresión con el mismo formato; el usuario elige "Guardar como PDF"
function precierreHTML(c,m){
  const cli=vistaCliente();
  return(c.regimenes||[]).map(reg=>{
    const{r,v,isr,I,G}=datosPrecierre(c,reg,m),ok=actualizado(c,m),CP=colsPrecierre(reg);
    const grp=list=>{let h="",i=0;while(i<list.length){const c2=list[i];if(!c2[1]){h+=`<th rowspan="2" class="${c2[3]==="t"?"l":""}">${c2[0]}</th>`;i++;continue}let j=i;while(j+1<list.length&&list[j+1][1]===c2[1])j++;h+=`<th colspan="${j-i+1}">${c2[1]}</th>`;i=j+1}return h};
    const ti=CP.ing.map(()=>0),tg=CP.gas.map(()=>0);
    const td=(c2,val,arr,k)=>{if(c2[3]==="$"){if(val!=="")arr[k]+=num(val);return`<td class="n">${val!==""?sm(val):""}</td>`}return`<td class="${c2[3]==="c"?"c":"l"}">${esc(String(val))}</td>`};
    const fi=I.map(a=>`<tr>${CP.ing.map((c2,k)=>td(c2,c2[2](a,est(a)),ti,k)).join("")}</tr>`).join("")||`<tr><td class="vacio" colspan="${CP.ing.length}">Sin ingresos en este mes</td></tr>`;
    const fg=G.map(g=>`<tr>${CP.gas.map((c2,k)=>td(c2,c2[2](g),tg,k)).join("")}</tr>`).join("")||`<tr><td class="vacio" colspan="${CP.gas.length}">Sin gastos en este mes</td></tr>`;
    const tot=(list,arr)=>`<tr class="psum">${list.map((c2,k)=>`<td class="${k===0?"l":c2[3]==="$"?"n":""}">${k===0?"TOTALES":c2[3]==="$"?sm(arr[k]):""}</td>`).join("")}</tr>`;
    const theadI=`<tr>${grp(CP.ing)}</tr><tr>${CP.ing.filter(c2=>c2[1]).map(c2=>`<th>${c2[0]}</th>`).join("")}</tr>`;
    const theadG=`<tr>${CP.gas.map(c2=>`<th class="${c2[3]==="t"?"l":""}">${c2[0]}</th>`).join("")}</tr>`;
    const kp=[["Ingresos del mes",r.ing],["Gastos del mes",r.G.base],["ISR estimado",isr.pago],["IVA estimado",Math.max(0,v.iva)],...(v.ret>0.005?[["Retenciones",v.ret]]:[]),...(v.ivaFavor>0.005?[["IVA a favor",v.ivaFavor]]:[])];
    const calcT=(t,rows)=>`<table class="calc"><thead><tr><th colspan="2">${t}</th></tr></thead><tbody>${rows.map(([l,val,k,key])=>val===""&&k==="sub"?`<tr class="hd"><td colspan="2">${esc(l)}</td></tr>`:`<tr class="${k==="total"?"psum":""}${key?" y":""}"><td>${esc(l)}</td><td class="n">${typeof val==="number"?sm(val):esc(val)}</td></tr>`).join("")}</tbody></table>`;
    const iv=r.iva;
    const calcs=cli?"":`<div class="pcols">${calcT("Cálculo de ISR",isr.rows)}<div>${calcT("Cálculo de IVA",[["IVA trasladado (cobrado)",iv.tras],["Menos: IVA retenido",-iv.ret],[iv.pctEx?"Menos: IVA acreditable (prorrateado "+(iv.pctEx*100).toFixed(2)+" % exento)":"Menos: IVA acreditable",-iv.acred],["Menos: saldo a favor anterior",-iv.ant,"","x"],[iv.neto>=0?"IVA a pagar":"IVA a favor",Math.abs(iv.neto),"total"]])}
      ${r.ret>0.005?calcT("Retenciones a enterar",[["ISR retenido a proveedores",Math.max(0,r.G.isrRet)],["IVA retenido a proveedores",Math.max(0,r.G.ivaRet)],["Total",r.ret,"total"]]):""}</div></div>`;
    return`<section class="pp">
      <header class="ph"><div class="ph-l"><img src="logo.png" alt="" class="plogo"><div><span class="pey">Precierre</span><h1>${esc(c.nombre)}</h1></div></div>
        <div class="pmes"><span>Mes</span><b>${MESES[m-1]} ${YEAR}</b></div></header>
      <div class="pinfo"><span><i>Régimen</i>${esc(REGS[reg].n)}${reg==="601"?" · "+esc(c.actividad||"Empresarial"):""}</span>${reg==="601"?`<span><i>Coeficiente</i>${num(c.coef).toFixed(4)}</span>`:""}<span><i>Fecha del reporte</i>${fechaLarga()}</span>
        <span class="ptag ${ok?"ok":"no"}">${ok?"Precierre actualizado":estAct(c,m)==="cap"?"Precierre en captura":"Precierre pendiente por actualizar"}</span></div>
      <div class="pkpi">${kp.map(([l,val])=>`<div><span>${l}</span><b>${money(val)}</b></div>`).join("")}<div class="tt"><span>Total estimado</span><b>${money(v.total)}</b></div></div>
      <h2>Ingresos del mes <small>${I.length} registro${I.length===1?"":"s"}</small></h2>
      <table class="mov"><thead>${theadI}</thead><tbody>${fi}${I.length?tot(CP.ing,ti):""}</tbody></table>
      <p class="ley">F = forma: C = de contado · 1 = crédito (no pagado) · MA = cobro de meses anteriores</p>
      <h2>Gastos del mes <small>${G.length} registro${G.length===1?"":"s"}</small></h2>
      <table class="mov gas"><thead>${theadG}</thead><tbody>${fg}${G.length?tot(CP.gas,tg):""}</tbody></table>
      ${calcs}
      <p class="pie">Generado con la app de Sol-EMP Soluciones Empresariales · ${cli?"Impuesto estimado: el monto final lo confirma tu contador.":"Las celdas amarillas son datos capturados por el despacho."}</p></section>`}).join("");
}
function pdfCliente(){
  const c=S.clientes[S.cid],m=S.m,hojas=precierreHTML(c,m);
  let pa=$("#printArea");if(!pa){pa=document.createElement("div");pa.id="printArea";document.body.appendChild(pa)}
  pa.innerHTML=`<div class="pbar"><button class="btn primary" data-act="imprimir">Guardar como PDF / imprimir</button><button class="btn" data-act="cerrarPdf">Cerrar</button></div><div class="pdoc">${hojas}</div>`;
  pa.hidden=false;document.body.classList.add("printing");scrollTo(0,0);
}
/* ================= XML del SAT ================= */
async function importar(files){
  const c=S.clientes[S.cid];if(!c)return;
  const anio=!!S.importAnio&&esAdmin();S.importAnio=false;
  if(!anio&&!puedeCapturar(c.id,S.m)){toast("La captura de este mes está cerrada.");return}
  toast("Leyendo archivos…",60000);
  const raw=await leerArchivos(files),docs=[];let mal=0;
  for(const r of raw){if(r.err){mal++;continue}try{docs.push(parseCFDI(r.text))}catch(e){mal++}}
  docs.sort((x,y)=>x.fecha.localeCompare(y.fecha));
  // Si la empresa no tiene RFC, se toma el que aparece en todas las facturas (como emisor o receptor)
  let rfc=(c.rfc||"").toUpperCase();
  if(!rfc&&docs.length){const cnt={};for(const d of docs)for(const r of new Set([d.emRfc,d.reRfc]))if(r)cnt[r]=(cnt[r]||0)+1;
    const tod=Object.keys(cnt).filter(r=>cnt[r]===docs.length);
    if(tod.length===1){rfc=tod[0];if(esAdmin()){try{const c2=await API.saveCliente(Object.assign(clone(c),{rfc}));S.clientes[c.id]=Object.assign(c,c2,{rfc})}catch(e){c.rfc=rfc}}}
    else{$("#toast").classList.remove("on");toast(esAdmin()?"No pude saber el RFC de la empresa. Agrégalo en Editar empresa y vuelve a subir los XML.":"No pude saber tu RFC. Pídele a tu contador que lo agregue y vuelve a subirlos.",7000);return}}
  const ya=new Set(Object.values(S.movs).filter(x=>x.cliente_id===c.id&&x.uuid_cfdi).map(x=>x.uuid_cfdi));
  const R={ok:0,rep:0,otroMes:0,otroAnio:0,cerrado:0,ajeno:0,otros:0,mal,comp:0,ppdGasto:0},porMes={};
  try{
    for(const d of docs){
      if(d.tipo!=="I"&&d.tipo!=="E"&&d.tipo!=="P"){R.otros++;continue}
      const tipo=d.emRfc===rfc?"ingreso":d.reRfc===rfc?"gasto":null;
      if(!tipo){R.ajeno++;continue}
      if(d.tipo==="P"){ // complemento de pago: un registro por cada factura que abona
        let i=0;
        for(const pg of d.pagos){
          i++;const key=d.uuid?d.uuid+"#"+i:null,mes=+pg.fecha.slice(5,7);
          if(+pg.fecha.slice(0,4)!==YEAR){R.otroAnio++;continue}
          if(!anio&&mes!==S.m){R.otroMes++;continue}
          if(!puedeCapturar(c.id,mes)){R.cerrado++;continue}
          if(key&&ya.has(key)){R.rep++;continue}
          const o=Object.values(S.movs).find(y=>y.cliente_id===c.id&&y.uuid_cfdi===pg.rel&&y.tipo===tipo);
          if(o&&tipo==="ingreso"&&liquidada(o)){R.rep++;continue} // ya se registró su cobro a mano
          let sub,iv,ivr,isr,nota=null;
          if(o){const tot=(+o.subtotal||0)+(+o.iva||0)-(+o.iva_ret||0)-(+o.isr_ret||0),k=tot?pg.imp/tot:0;
            sub=o.subtotal*k;iv=o.iva*k;ivr=o.iva_ret*k;isr=o.isr_ret*k}
          else if(pg.hay&&(pg.base||pg.iva)){sub=pg.base;iv=pg.iva;ivr=pg.ivaRet;isr=pg.isrRet}
          else{sub=pg.imp/1.16;iv=pg.imp-sub;ivr=0;isr=0;nota="Importes estimados del complemento: revisa el IVA"}
          const r2=v=>Math.round((v||0)*100)/100;
          const m={cliente_id:c.id,anio:YEAR,mes,fecha:pg.fecha,tipo,estatus:tipo==="ingreso"?"MA":null,regimen:o&&o.regimen||(c.regimenes||[])[0],
            concepto:"Complemento de pago · "+(tipo==="ingreso"?d.reNom:d.emNom)+(pg.folio?" · "+pg.folio:""),rfc:tipo==="ingreso"?d.reRfc:d.emRfc,
            subtotal:r2(sub),iva:r2(iv),iva_ret:r2(ivr),isr_ret:r2(isr),deducible:true,uuid_cfdi:key,ref_id:tipo==="ingreso"&&o?o.id:null,nota,capturado_por:esAdmin()?"admin":"cliente"};
          const saved=await API.saveMov(m,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(k2=>saved[k2]=+saved[k2]);
          S.movs[saved.id]=saved;if(key)ya.add(key);R.ok++;R.comp++;porMes[mes]=(porMes[mes]||0)+1;
        }
        continue;
      }
      if(tipo==="gasto"&&d.metodo==="PPD"){R.ppdGasto++;continue} // se deduce cuando se paga: entra con su complemento
      const mes=+d.fecha.slice(5,7);
      if(+d.fecha.slice(0,4)!==YEAR){R.otroAnio++;continue}
      if(!anio&&mes!==S.m){R.otroMes++;continue}
      if(!puedeCapturar(c.id,mes)){R.cerrado++;continue}
      if(d.uuid&&ya.has(d.uuid)){R.rep++;continue}
      const sg=d.tipo==="E"?-1:1;
      const m={cliente_id:c.id,anio:YEAR,mes,fecha:d.fecha,tipo,estatus:tipo==="ingreso"?(d.metodo==="PPD"?"I":"C"):null,regimen:(c.regimenes||[])[0],concepto:(d.tipo==="E"?"Nota de crédito · ":"")+(tipo==="ingreso"?d.reNom:d.emNom)+(d.folio?" · "+d.folio:""),
        rfc:tipo==="ingreso"?d.reRfc:d.emRfc,subtotal:sg*(d.subtotal-d.descuento),iva:sg*d.iva,iva_ret:sg*d.ivaRet,isr_ret:sg*d.isrRet,deducible:true,uuid_cfdi:d.uuid||null,capturado_por:esAdmin()?"admin":"cliente"};
      const saved=await API.saveMov(m,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(k=>saved[k]=+saved[k]);
      S.movs[saved.id]=saved;if(d.uuid)ya.add(d.uuid);R.ok++;porMes[mes]=(porMes[mes]||0)+1;
      if(R.ok%5===0)toast("Guardando "+R.ok+"…",60000);
    }
  }catch(e){toast(errTxt(e),5000)}
  $("#toast").classList.remove("on");render();
  const meses=Object.keys(porMes).map(Number).sort((x,y)=>x-y);
  const li=[[anio?"Facturas agregadas":"Agregadas a "+MESES[S.m-1].toLowerCase(),R.ok]];
  if(R.rep)li.push(["Ya estaban registradas",R.rep]);if(R.otroMes)li.push(["Son de otro mes (usa “Subir el año completo”)",R.otroMes]);
  if(R.otroAnio)li.push(["Son de otro año",R.otroAnio]);if(R.cerrado)li.push(["Su mes ya está declarado (no se tocaron)",R.cerrado]);
  if(R.comp)li.push(["De ellas, complementos de pago",R.comp]);if(R.ppdGasto)li.push(["Gastos a crédito (PPD): entran cuando subas su complemento de pago",R.ppdGasto]);
  if(R.ajeno)li.push(["No son de este RFC",R.ajeno]);if(R.otros)li.push(["Nómina u otros (no se usan)",R.otros]);if(R.mal)li.push(["Archivos no válidos",R.mal]);
  const pend=anio?MESES.map((n,i)=>i+1).filter(m=>m<S.m&&periodo(c.id,m).estado!=="declarado"&&movsDe(c.id,m).length):[];
  openSheet("Carga terminada",`<dl class="kv">${li.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>
    ${meses.length>1||anio?`<div class="stack" style="gap:6px"><b>Facturas por mes</b><div class="tags">${meses.map(m=>`<span class="chip">${MESES[m-1].slice(0,3)} · ${porMes[m]}</span>`).join("")||'<span class="small muted">Ninguna nueva</span>'}</div></div>`:""}
    ${pend.length?`<div class="card stack" style="padding:16px;gap:8px"><b>¿Esos meses ya los declaraste?</b><span class="small muted">Si ya presentaste ${pend.length===1?"ese mes":"esos meses"} en el SAT (${pend.map(m=>MESES[m-1].slice(0,3)).join(", ")}), márcalos como declarados: sus pagos se restan solos en los meses siguientes y quedan cerrados.</span>
      <button class="btn primary full" data-act="declararAnteriores">Marcar ${pend.length===1?"ese mes":"esos "+pend.length+" meses"} como declarados</button></div>`:""}
    <button class="btn ${pend.length?"":"primary "}full" data-act="close">Ver la hoja</button>`);
}
/* ================= Ejemplo ================= */
async function crearEjemplo(){
  const m=S.m,p=m>1?m-1:m,a=S.auth;
  const C=[
    {nombre:"Ludu Construcciones SA de CV",rfc:"LCO150101AB1",tipo:"PM",regimenes:["601"],coef:0.0685,coef_aut:0,email_cliente:"cliente@demo.mx"},
    {nombre:"JJMG Transportes SA de CV",rfc:"JTR120304CD2",tipo:"PM",regimenes:["624"],coef:0,coef_aut:0.0473,email_cliente:""},
    {nombre:"Reciclados Monte Magno SA de CV",rfc:"RMM190707EF3",tipo:"PM",regimenes:["601","626"],coef:0.0850,coef_aut:0,email_cliente:""},
    {nombre:"María Guadalupe Domínguez",rfc:"DOGM850101GH4",tipo:"PF",regimenes:["612"],coef:0,coef_aut:0,email_cliente:""}];
  const L={
    "601":[["ingreso","Renta de maquinaria","I",68965.52],["ingreso","Brocales","C",15615],["ingreso","Cajón de concreto 150x1x125","C",96500],["gasto","Cemento y varilla","",42000],["gasto","Renta de bodega","",12000]],
    "624":[["ingreso","Transporte de carga por carretera","C",17857.15,0.04],["ingreso","Transporte de carga por carretera","C",24000,0.04],["ingreso","Transporte de carga por carretera","C",22428.57,0.04],["gasto","Diésel","",18500],["gasto","Refacciones","",6200]],
    "626":[["ingreso","Venta de material reciclado","C",38000],["ingreso","Venta de cartón","I",12500],["gasto","Compra de material","",21000]],
    "612":[["ingreso","Honorarios","C",13415],["gasto","Papelería","",1800],["gasto","Renta de consultorio","",6000]]};
  try{
    toast("Creando ejemplo…",20000);
    for(const [i,c0] of C.entries()){
      const c=await API.saveCliente(c0);
      for(const mes of p===m?[m]:[p,m])for(const reg of c.regimenes)for(const [j,[tipo,concepto,e,imp,rv]] of L[reg].entries()){
        const k=mes===m?1:0.9;
        await API.saveMov({cliente_id:c.id,anio:YEAR,mes,fecha:YEAR+"-"+pad(mes)+"-"+pad(3+j*4),tipo,estatus:tipo==="ingreso"?e:null,regimen:reg,concepto,rfc:"",
          subtotal:Math.round(imp*k*100)/100,iva:Math.round(imp*k*16)/100,iva_ret:rv?Math.round(imp*k*rv*100)/100:0,isr_ret:0,deducible:true,uuid_cfdi:null,capturado_por:"admin"},a);
      }
      if(p!==m)await API.setPeriodo({cliente_id:c.id,anio:YEAR,mes:p,estado:"precierre",resumen:null,ajustes:{}});
      await API.setPeriodo({cliente_id:c.id,anio:YEAR,mes:m,estado:i===0?"abierto":i===1?"precierre":"bloqueado",resumen:null,ajustes:{}});
    }
    await recargar();MEMO={};
    if(p!==m)for(const c of clientesOrden()){const pp=clone(periodo(c.id,p));pp.estado="declarado";pp.resumen=resumenDe(c,p);await API.setPeriodo(pp);S.periodos[pkey(c.id,p)]=pp;MEMO={}}
    await recargar();
  }catch(e){toast(errTxt(e),5000);return}
  $("#toast").classList.remove("on");render();toast("Listo: 4 clientes de ejemplo");
}
/* ================= Eventos ================= */
async function entrar(s){S.auth=s;try{await recargar()}catch(e){toast(errTxt(e),5000)}S.vista="tablero";S.tabC="ing";render();scrollTo(0,0)}
const act={
  close:closeSheet,
  ir(d){irA(d.s)},
  fab(){openSheet("¿En qué te ayudamos?",`<div class="stack" style="gap:12px">
    <a class="fab-op" href="https://wa.me/${FIRMA.wa}?text=${encodeURIComponent("Hola, les escribo desde la app de Sol-EMP.")}" target="_blank" rel="noopener"><span class="ib">${ic("chat")}</span><span><b>Hablar con la empresa</b><span class="small muted">Por WhatsApp · ${FIRMA.waTxt}</span></span></a>
    <button class="fab-op" type="button" data-act="faq"><span class="ib">${ic("help")}</span><span><b>Preguntas frecuentes</b><span class="small muted">Respuestas rápidas sobre la app</span></span></button>
    <p class="small muted" style="margin:4px 0 0;text-align:center">${FIRMA.horario}</p></div>`)},
  faq(){openSheet("Preguntas frecuentes",`<div class="faq">${FAQ.map(([q,a])=>`<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>
    <a class="btn primary full" style="margin-top:16px" href="https://wa.me/${FIRMA.wa}" target="_blank" rel="noopener">¿No encontraste tu respuesta? Escríbenos</a>`)},
  pedir(d){irA("contacto",{svcPedido:d.t});setTimeout(()=>{const n=$("#ctNom");if(n)n.focus()},60)},
  copiarContacto(){copiarTxt(S.msgContacto||"","Mensaje copiado")},
  async demoAdmin(){entrar(await Local.signIn("admin@demo.mx"))},
  async demoCliente(){entrar(await Local.signIn("cliente@demo.mx"))},
  lgModo(d){S.login=d.m;render()},
  async salir(){rastro("sesion_cerrada");try{PH_ID=null;PH()&&PH().reset()}catch(e){}$("#sheet").hidden=true;const pa=$("#printArea");if(pa){pa.hidden=true;document.body.classList.remove("printing")}
    try{await API.signOut()}catch(e){}
    Object.assign(S,{auth:null,clientes:{},periodos:{},movs:{},cid:null,vista:"tablero",preview:false,sec:"trabajo",q:"",filtro:"todos",cuentas:null,confirm:null,mov:null,_vk:null,tabC:"ing"});render();scrollTo(0,0)},
  async recargar(d,ev){
    const t=ev&&ev.target&&ev.target.closest?ev.target.closest("button"):null;
    const esp=enEspera();if(t&&t.tagName==="BUTTON"){if(t.disabled)return;t.disabled=true;t.dataset.txt=t.textContent;t.innerHTML=`<span class="spin"></span> Revisando…`}
    try{if(!MODO_DEMO&&S.auth){const s2=await API.session();if(s2)S.auth=s2}await recargar()}catch(e){toast(errTxt(e))}
    render();
    if(esp){if(enEspera())toast("Todavía no está activa. En cuanto el despacho la active, esta pantalla se abre sola.",5000);else toast("¡Listo! Tu cuenta ya está activa 🎉",4000)}
    else if(t)toast("Actualizado",2000);
  },
  perfil(){S.fotoNueva=undefined;const pf=S.auth.perfil||{};
    openSheet("Mi perfil",`<form id="fPerfil" class="stack" style="gap:18px">
      <div class="pf-top"><div id="pfAv">${avatar(pf,S.auth.email,84,S.auth.nombre)}</div>
        <label class="btn sm" for="pfFoto">${ic("camera")} ${pf.foto?"Cambiar foto":"Poner foto"}</label><input id="pfFoto" type="file" accept="image/*" hidden>
        ${pf.foto?`<button type="button" class="link small" data-act="quitarFoto">Quitar foto</button>`:""}</div>
      <div class="field"><label for="pfNom">Nombre</label><input id="pfNom" name="nombre" value="${esc(pf.nombre||S.auth.nombre||"")}" placeholder="Tu nombre" autocomplete="name" maxlength="60"></div>
      <div class="field"><label>Correo</label><input value="${esc(S.auth.email)}" readonly disabled></div>
      <div class="row" style="gap:8px"><span class="chip">${esAdmin()?"Administrador":"Cliente"}</span></div>
      <button class="btn primary full" type="submit">Guardar</button>
      ${esAdmin()&&"Notification" in window?`<button type="button" class="btn full notif-btn" data-act="activarAvisos">${ic("bell")} ${Notification.permission==="granted"?"Avisos activados en este dispositivo ✓":"Activar avisos en este dispositivo"}</button>`:""}
      ${esAdmin()?`<button type="button" class="btn full" data-act="respaldo">${ic("down")} Descargar respaldo completo (Excel)</button>
      <button type="button" class="btn full" data-act="respaldosAuto">${ic("down")} Respaldos automáticos (cada domingo)</button>`:""}
      <div class="pf-acc"><button type="button" class="btn" data-act="ayuda">? Ayuda</button><button type="button" class="btn" data-act="salir">${ic("out")} Cerrar sesión</button></div>
    </form>`)},
  quitarFoto(){S.fotoNueva=null;$("#pfAv").innerHTML=avatar({nombre:$("#pfNom").value},S.auth.email,84)},
  editarPersona(d){
    const x=d.e,pf=(S.cuentas&&S.cuentas.perfiles||[]).find(f=>(f.email||"").toLowerCase()===x)||{},emps=Object.values(S.clientes).filter(c=>(c.email_cliente||"").toLowerCase()===x);
    const nom=pf.nombre||(emps.find(c=>c.titular)||{}).titular||"";
    openSheet("Editar persona",`<form id="fPersona" class="stack" style="gap:16px" data-e="${esc(x)}">
      <div class="pf-top">${avatar(pf,x,72,nom)}</div>
      <div class="field"><label for="psNom">Nombre</label><input id="psNom" name="nombre" value="${esc(nom)}" placeholder="Ej. María López" maxlength="60" autocomplete="off" required></div>
      <div class="field"><label>Correo</label><input value="${esc(x)}" readonly disabled><span class="small muted">El correo no se puede cambiar porque es con el que entra a la app.</span></div>
      ${emps.length?`<p class="small muted" style="margin:0">También se actualiza como dueño de: <b>${emps.map(c=>esc(c.nombre)).join(", ")}</b>.</p>`:""}
      <button class="btn primary full" type="submit">Guardar</button></form>`)},
  hacerAdmin(d){
    openSheet("Hacer administrador",`<form id="fAdmin" class="stack" style="gap:16px" data-e="${esc(d.e)}">
      <div class="banner danger"><div class="stack" style="gap:4px"><strong>Cuidado: esto da acceso total</strong><span class="small"><b>${esc(d.e)}</b> podrá ver y editar a <b>todos</b> los clientes, sus facturas y sus impuestos, dar y quitar accesos, y cambiar las tablas.</span></div></div>
      <div class="field"><label for="adConf">Para confirmar, escribe <b>ADMINISTRADOR</b></label><input id="adConf" name="conf" autocomplete="off" autocapitalize="characters" placeholder="ADMINISTRADOR"></div>
      <button class="btn danger full" type="submit" id="adBtn" disabled>Sí, hacer administrador</button>
      <button class="btn full" type="button" data-act="cerrarSheet">Cancelar</button></form>`)},
  async quitarAdmin(d){
    if(!confirm("¿Quitarle el acceso de administrador a "+d.e+"?\nQuedará como cliente."))return;
    try{await API.ponerAcceso(d.e,"cliente");toast("Ya no es administrador",3000);await cargarCuentas()}catch(e){toast(errTxt(e),5000)}},
  cerrarSheet(){closeSheet()},
  uTab(d){S.uTab=d.t;render()},
  async deshacer(){
    const h=HIST.pop();if(!h){toast("No hay nada que deshacer");return}
    const p=clone(periodo(h.cid,h.mm));p.ajustes=p.ajustes||{};p.ajustes._mod=hoyISO();marcaManual(p.ajustes,h.reg,h.key);
    if(h.reg){p.ajustes[h.reg]=p.ajustes[h.reg]||{};p.ajustes[h.reg][h.key]=h.prev}else p.ajustes[h.key]=h.prev;
    try{const s2=await API.setPeriodo(p);S.periodos[pkey(h.cid,h.mm)]=s2||p;MEMO={};
      const c=S.clientes[h.cid];toast("Se regresó a "+money(h.prev)+(c&&h.cid!==S.cid?" · "+c.nombre:""),4000)}catch(e){HIST.push(h);toast(errTxt(e),5000);return}
    const y=scrollY;render();scrollTo(0,y);
  },
  async marcarAct(d){
    const c=S.clientes[S.cid];if(!c)return;const p=clone(periodo(c.id,S.m));p.ajustes=p.ajustes||{};
    p.ajustes._act=d.v==="ok"?true:"captura";p.ajustes._mod=hoyISO();
    try{const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,S.m)]=s2||p;toast(d.v==="ok"?"Precierre marcado como actualizado":"Regresó a “En captura”")}catch(e){toast(errTxt(e),5000)}
    render();
  },
  async arrastrarTodo(){
    if(S.m<=1)return;const ant=MESES[S.m-2].toLowerCase(),act=MESES[S.m-1].toLowerCase();
    if(!confirm(`Se van a calcular los acumulados de ${act} con lo de ${ant} (ingresos, deducciones, pagos provisionales, retenciones y saldo a favor de IVA) en todas las empresas.\n\nLo que ya esté capturado en ${act} se reemplaza. Los meses declarados no se tocan.\n\n¿Continuar?`))return;
    MEMO={};let n=0,e=0;toast("Calculando…",1500);
    for(const c of clientesOrden()){try{if(await aplicarArrastre(c,S.m,false))e++}catch(er){toast(errTxt(er),5000);break}}
    MEMO={};render();toast(e?`✓ Acumulados de ${ant} cargados en ${e} empresa${e===1?"":"s"}`:"No había nada que traer",4000);
  },
  importarMovs(){
    openSheet("Subir desde Excel",`<div class="stack">
      ${esAdmin()&&!S.preview?`<div class="imp-emp">${regIcon(S.clientes[S.cid])}<span><small>Se cargan en</small><b>${esc(S.clientes[S.cid].nombre)}</b><small>${MESES[S.m-1]} ${YEAR} · ${esc(abrev(S.clientes[S.cid],regDe(S.clientes[S.cid])))}</small></span></div>
      <p class="small muted" style="margin:0">Sirve para el Excel que te manda el cliente o para tu propio control de facturas. Para otra empresa o mes, cámbialos antes de subir.</p>`
      :`<p>Si llevas tus facturas en un Excel, la app puede jalar tus <b>ingresos y gastos</b> de ${MESES[S.m-1].toLowerCase()} ${YEAR}.</p>`}
      <ol class="small" style="padding-left:18px;margin:0;line-height:1.6"><li>Tu archivo necesita una fila de encabezados con al menos <b>IMPORTE</b> (o SUBTOTAL o TOTAL). Si trae FECHA, CONCEPTO, RFC, IVA y TIPO, también los toma.</li><li>Si no estás seguro, descarga la <b>plantilla</b>, pega tus datos y súbela.</li><li>Antes de guardar te muestro lo que encontré para que lo revises.</li></ol>
      <button class="btn full" data-act="plantillaMovsBtn">${ic("down")} Descargar plantilla</button>
      <div class="two"><button class="btn primary full" data-act="subirMovs" data-t="ingreso">Subir ingresos</button><button class="btn primary full" data-act="subirMovs" data-t="gasto">Subir gastos</button></div>
      <button class="btn ghost full" data-act="subirMovs" data-t="">Mi archivo trae los dos (columna TIPO)</button></div>`)},
  plantillaMovsBtn(){plantillaMovs()},
  respaldo(){respaldoCompleto()},
  async respaldosAuto(){
    let L=[];try{L=await API.listRespaldos()}catch(e){toast("No se pudieron cargar los respaldos. Revisa tu conexión.");return}
    const f=x=>{const t=new Date(x).toLocaleDateString("es-MX",{weekday:"long",day:"numeric",month:"long",year:"numeric"});return t.charAt(0).toUpperCase()+t.slice(1)};
    openSheet("Respaldos automáticos",`<div class="stack"><p class="small muted">Cada domingo en la madrugada la app guarda sola una copia completa (empresas, facturas y precierres). Se guardan las últimas 12 semanas. Toca una para descargarla en Excel.</p>
      ${L.length?L.map(r=>`<button type="button" class="btn full" style="justify-content:space-between;text-align:left" data-act="bajarRespaldo" data-id="${esc(r.id)}"><span><b>${esc(f(r.creado))}</b><span class="small muted" style="display:block">${esc(r.resumen||"")}</span></span>${ic("down")}</button>`).join(""):`<p class="small muted">Todavía no hay respaldos guardados.</p>`}</div>`)},
  async bajarRespaldo(d){
    toast("Preparando respaldo…",20000);
    try{const r=await API.getRespaldo(+d.id);S._fechaResp=String(r.creado).slice(0,10);respaldoCompleto(r)}catch(e){toast("No se pudo descargar el respaldo.")}finally{S._fechaResp=null}},
  subirMovs(d){const c=S.clientes[S.cid];if(!c)return;
    if(!esAdmin()&&!puedeCapturar(c.id,S.m)){toast("La captura de este mes está cerrada.",4000);return}
    pedirArchivo(async file=>{
      let libro;try{libro=await leerLibro(file)}catch(er){toast("No pude leer el archivo: "+errTxt(er),6000);return}
      const bl=detectarDespacho(libro);
      if(bl.length){mostrarDespacho(bl,file.name);return}
      const hoja=libro.find(h=>h.rows.some(r=>r&&r.filter(v=>v!==undefined&&v!=="").length>=2))||libro[0];
      const R=leerMovs(hoja?hoja.rows:[],d.t||null);if(R.error){toast(R.error,7000);return}
      R.filas.forEach(f=>{if(f.fecha&&(+f.fecha.slice(0,4)<YEAR||(+f.fecha.slice(0,4)===YEAR&&+f.fecha.slice(5,7)<S.m))){f.ant=true;if(f.tipo==="ingreso")f.estatus="MA";f.nota=[f.nota,"Factura del "+fechaCorta(f.fecha)+(+f.fecha.slice(0,4)!==YEAR?" de "+f.fecha.slice(0,4):"")].filter(Boolean).join(" · ");f.fecha=null}});
      const fuera=R.filas.filter(f=>f.fecha&&(+f.fecha.slice(0,4)>YEAR||(+f.fecha.slice(0,4)===YEAR&&+f.fecha.slice(5,7)>S.m)));
      const ok=R.filas.filter(f=>!fuera.includes(f));
      if(!ok.length){toast(fuera.length?`Las ${fuera.length} facturas son de meses posteriores a ${MESES[S.m-1].toLowerCase()}. Cambia el mes en la app y vuelve a subirlo.`:"No encontré facturas con importe en el archivo.",7000);return}
      const yaEsta=f=>Object.values(S.movs).some(x=>x.cliente_id===c.id&&x.mes===S.m&&x.tipo===f.tipo&&Math.abs(+x.subtotal-f.subtotal)<0.01&&(!f.fecha||(x.fecha||"")===f.fecha)&&(x.rfc||"")===(f.rfc||""));
      const dup=ok.filter(yaEsta);
      S.impMovs=ok;S.impDup=dup;const nI=ok.filter(f=>f.tipo==="ingreso"),nG=ok.filter(f=>f.tipo==="gasto"),nA=ok.filter(f=>f.ant).length;
      const t=a=>a.reduce((x,f)=>x+f.subtotal,0);
      openSheet("Revisa antes de guardar",`<div class="stack">
        <p>Encontré <b>${ok.length}</b> factura${ok.length===1?"":"s"} para <b>${esc(c.nombre)}</b> en ${MESES[S.m-1].toLowerCase()} ${YEAR}:</p>
        ${R.cols?`<p class="small muted" style="margin:0">Columnas que reconocí: ${R.cols.map(k=>({tipo:"Tipo",fecha:"Fecha",concepto:"Concepto",rfc:"RFC",subtotal:"Importe",iva:"IVA",total:"Total",tasa:"Tasa",forma:"Forma",pagada:"Pagada",iva_ret:"IVA ret.",isr_ret:"ISR ret.",nota:"Nota"}[k])).join(" · ")}</p>`:""}
        <div class="imp-res">${nI.length?`<div><span>Ingresos</span><b>${nI.length}</b><small>${money(t(nI))} sin IVA</small></div>`:""}${nG.length?`<div><span>Gastos</span><b>${nG.length}</b><small>${money(t(nG))} sin IVA</small></div>`:""}</div>
        ${nA?`<p class="note small" style="background:#E8EDF8;color:#2F4680">${nA===1?"1 factura tiene":nA+" facturas tienen"} fecha de un <b>mes anterior</b>: ${nA===1?"se marca":"se marcan"} como <b>cobro de mes anterior</b> en ${MESES[S.m-1].toLowerCase()}.</p>`:""}
        ${fuera.length||R.omit?`<p class="note small" style="background:#FFF4E5;color:#7A3F0C">${fuera.length?(fuera.length===1?"1 fila tiene fecha posterior al mes y no se sube. ":fuera.length+" filas tienen fecha posterior al mes y no se suben. "):""}${R.omit?(R.omit===1?"1 fila sin importe se omite.":R.omit+" filas sin importe se omiten."):""}</p>`:""}
        <div class="imp-list">${ok.slice(0,40).map(f=>`<div class="imp-r"><span class="pill sm ${f.tipo==="ingreso"?"ok":"gas"}">${f.tipo==="ingreso"?"Ingreso":"Gasto"}</span><span class="imp-c"><b>${esc(f.concepto)}</b><small>${f.ant?`<span class="ant">Mes anterior</span> ${esc(f.nota||"")}`:f.fecha?fechaCorta(f.fecha):"Sin fecha"}${f.tipo==="ingreso"?(f.ant?"":" · "+({C:"Contado",I:"Crédito",MA:"Cobro de mes anterior"}[f.estatus])):f.pagada?" · Pagada":" · No pagada"}</small></span><b>${money(f.subtotal+f.iva)}</b></div>`).join("")}${ok.length>40?`<p class="small muted">…y ${ok.length-40} más</p>`:""}</div>
        ${dup.length?`<label class="check" style="background:#FFF4E5;border-radius:10px;padding:10px 12px"><input type="checkbox" id="impSinDup" checked onchange="const n=${ok.length}-(this.checked?${dup.length}:0);const b=document.getElementById('impGo');b.textContent=n?'Guardar '+n+' factura'+(n===1?'':'s'):'No hay facturas nuevas';b.disabled=!n"><span><b>${dup.length} ya ${dup.length===1?"estaba capturada":"estaban capturadas"}</b> (mismo importe, fecha y RFC). No volver a subirlas.</span></label>`:""}
        ${(()=>{const n=ok.length-dup.length;return`<button class="btn primary full big" id="impGo" data-act="confirmarImp"${n?"":" disabled"}>${n?`Guardar ${n} factura${n===1?"":"s"}`:"No hay facturas nuevas"}</button>`})()}
        <button class="btn ghost full" data-act="cerrarSheet">Cancelar</button></div>`)})},
  async guardarActDesp(d,ev){const fa=S.actImp;if(!fa)return;const mes=+$("#fa_mes").value;let n=0,e=0,sk=0;
    const b=ev&&ev.target.closest("button");if(b){b.disabled=true;b.innerHTML='<span class="spin"></span> Guardando…'}
    try{for(let i=0;i<fa.filas.length;i++){const f=fa.filas[i];const id=($("#fa_emp_"+i)||{}).value;if(!id||!f.n)continue;const c=S.clientes[id];
      if(periodo(c.id,mes).estado==="declarado"){sk++;continue}const reg=regDe(c),ap=k=>(COLS_ACT.find(x=>x[0]===k)||[,,[]])[2].includes(reg);
      const p=clone(periodo(c.id,mes));p.ajustes=p.ajustes||{};p.ajustes[reg]=p.ajustes[reg]||{};
      for(const[k,v]of Object.entries(f.o)){if(!ap(k))continue;if(k==="iva_favor_ant")p.ajustes.iva_favor_ant=v;else p.ajustes[reg][k]=v;n++}
      p.ajustes._mod=hoyISO();marcaCap(p.ajustes);const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,mes)]=s2||p;e++}}
    catch(er){toast(errTxt(er),6000)}
    S.actImp=null;$("#sheet").hidden=true;S.m=mes;MEMO={};render();toast(`✓ ${n} dato${n===1?"":"s"} cargado${n===1?"":"s"} en ${e} empresa${e===1?"":"s"}${sk?` (${sk} con mes declarado se omitieron)`:""}`,5000)},
  async guardarDespacho(d,ev){
    const B=S.despBl||[];if(!B.length)return;const b=ev&&ev.target.closest("button");if(b){if(b.disabled)return;b.disabled=true;b.innerHTML='<span class="spin"></span> Guardando…'}
    let nm=0,na=0,err=null;const dia=m=>`${YEAR}-${String(m).padStart(2,"0")}-01`;
    try{for(let i=0;i<B.length;i++){const x=B[i];const chk=$("#dsp_on_"+i);if(chk&&!chk.checked)continue;
      const c=S.clientes[($("#dsp_emp_"+i)||{}).value||x.empId];if(!c)continue;const mes=+(($("#dsp_mes_"+i)||{}).value||x.mes||S.m);
      if(x.tipo==="mov"){if(periodo(c.id,mes).estado==="declarado")continue;const reg=x.reg&&(c.regimenes||[]).includes(x.reg)?x.reg:regDe(c);
        for(const f of x.movs){const ant=f.fechaDoc&&f.fechaDoc<dia(mes);const ing=f.tipo==="ingreso";
          if(Object.values(S.movs).some(y=>y.cliente_id===c.id&&y.mes===mes&&y.tipo===f.tipo&&Math.abs(+y.subtotal-f.subtotal)<0.01&&(y.concepto||"")===f.concepto))continue;
          let ivr=f.iva_ret,isr=f.isr_ret;if(ing&&ivr===null&&isr===null&&f.estatus!=="I"){const r=retDe(c,f.subtotal,f.estatus);ivr=r.iva;isr=r.isr}
          const m={cliente_id:c.id,anio:YEAR,mes,fecha:f.fechaDoc&&!ant?f.fechaDoc:dia(mes),tipo:f.tipo,regimen:reg,concepto:f.concepto,rfc:"",estatus:ing?(ant?"MA":f.estatus):null,subtotal:f.subtotal,iva:f.iva,
            iva_ret:ivr||0,isr_ret:isr||0,tasa_iva:f.tasa,ref_id:null,deducible:ing?true:f.pagada,capturado_por:esAdmin()?"admin":"cliente",nota:ant?"Factura del "+fechaCorta(f.fechaDoc):"Subido del precierre de Excel"};
          const s2=await API.saveMov(m,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(k=>s2[k]=+s2[k]);S.movs[s2.id]=Object.assign({},m,s2);nm++}
        const ac=$("#dsp_ac_"+i);
        if(esAdmin()&&x.cierre&&ac&&ac.checked&&mes<12&&periodo(c.id,mes+1).estado!=="declarado"){
          const p=clone(periodo(c.id,mes+1));p.ajustes=p.ajustes||{};p.ajustes[reg]=p.ajustes[reg]||{};
          for(const[k,v]of Object.entries(x.cierre.o)){if(k==="gas_ant"&&!["612","626","626F"].includes(reg))continue;p.ajustes[reg][k]=v;marcaManual(p.ajustes,reg,k);na++}
          if(x.cierre.iva!=null){p.ajustes.iva_favor_ant=Math.round(x.cierre.iva*100)/100;marcaManual(p.ajustes,"","iva_favor_ant")}
          p.ajustes._mod=hoyISO();marcaCap(p.ajustes);const s3=await API.setPeriodo(p);S.periodos[pkey(c.id,mes+1)]=s3||p}}
      else if(x.tipo==="act"&&esAdmin()){const reg=x.reg&&(c.regimenes||[]).includes(x.reg)?x.reg:regDe(c);
        for(const[mm,o]of Object.entries(x.porMes)){const m=+mm;if(periodo(c.id,m).estado==="declarado")continue;const p=clone(periodo(c.id,m));p.ajustes=p.ajustes||{};p.ajustes[reg]=p.ajustes[reg]||{};
          for(const[k,v]of Object.entries(o)){if(k==="iva_favor_ant")p.ajustes.iva_favor_ant=v;else p.ajustes[reg][k]=v;na++}
          p.ajustes._mod=hoyISO();marcaCap(p.ajustes);const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,m)]=s2||p}}
      else if(x.tipo==="iva"&&esAdmin()){const reg=regDe(c);
        const L=[["ing16","ingreso","Ingresos cobrados al 16%","16",16],["ing0","ingreso","Ingresos cobrados al 0%","0",0],["ingEx","ingreso","Ingresos cobrados exentos","exento",0],["descI","ingreso","Descuentos / bonificaciones","16",16,-1],
          ["gas16","gasto","Gastos pagados al 16%","16",16],["gas8","gasto","Gastos pagados al 8%","manual",8],["gas0","gasto","Gastos pagados al 0%","0",0],["gasEx","gasto","Gastos exentos","exento",0],["descG","gasto","Descuentos / bonificaciones","16",16,-1]];
        for(const[mm,o]of Object.entries(x.porMes)){const m=+mm;if(periodo(c.id,m).estado==="declarado")continue;
          for(const[k,tipo,con,tasa,pct,sg]of L){if(!o[k])continue;const sub=Math.round(o[k]*(sg||1)*100)/100,concepto=con+" (Excel IVA)";
            if(Object.values(S.movs).some(y=>y.cliente_id===c.id&&y.mes===m&&y.concepto===concepto))continue;
            const m2={cliente_id:c.id,anio:YEAR,mes:m,fecha:dia(m),tipo,regimen:reg,concepto,rfc:"",estatus:tipo==="ingreso"?"C":null,subtotal:sub,iva:Math.round(sub*pct)/100,
              iva_ret:k==="ing16"&&o.ivaRet?o.ivaRet:0,isr_ret:0,tasa_iva:tasa,ref_id:null,deducible:true,capturado_por:"admin",nota:"Subido del Excel de IVA"};
            const s2=await API.saveMov(m2,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(q=>s2[q]=+s2[q]);S.movs[s2.id]=Object.assign({},m2,s2);nm++}}}
    }}catch(er){err=errTxt(er)}
    S.despBl=null;$("#sheet").hidden=true;MEMO={};render();
    toast(err?`Se guardó una parte (${nm} facturas, ${na} datos). Error: ${err}`:`✓ Listo: ${nm} factura${nm===1?"":"s"}${na?` y ${na} dato${na===1?"":"s"} de actualización`:""} cargados`,5000)},
  async confirmarImp(d,ev){const c=S.clientes[S.cid],sd=$("#impSinDup"),L=(S.impMovs||[]).filter(f=>!(sd&&sd.checked&&(S.impDup||[]).includes(f)));if(!c||!L.length)return;
    const b=ev&&ev.target.closest("button");if(b){if(b.disabled)return;b.disabled=true;b.innerHTML='<span class="spin"></span> Guardando…'}
    let n=0;const dia=S.m===new Date().getMonth()+1&&YEAR===new Date().getFullYear()?hoyISO():`${YEAR}-${String(S.m).padStart(2,"0")}-01`;
    try{for(const f of L){const ing=f.tipo==="ingreso";let ivr=f.iva_ret,isr=f.isr_ret;
        if(ing&&ivr===null&&isr===null&&f.estatus!=="I"){const r=retDe(c,f.subtotal,f.estatus);ivr=r.iva;isr=r.isr}
        const m={cliente_id:c.id,anio:YEAR,mes:S.m,fecha:f.fecha||dia,tipo:f.tipo,regimen:regDe(c),concepto:f.concepto,rfc:f.rfc,estatus:f.estatus,subtotal:f.subtotal,iva:f.iva,
          iva_ret:ivr||0,isr_ret:isr||0,tasa_iva:f.tasa,ref_id:null,deducible:ing?true:f.pagada,capturado_por:esAdmin()?"admin":"cliente",nota:f.nota};
        const s=await API.saveMov(m,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(k=>s[k]=+s[k]);S.movs[s.id]=Object.assign({},m,s);n++}}
    catch(er){toast(`Se guardaron ${n}. Error: ${errTxt(er)}`,6000)}
    S.impMovs=null;$("#sheet").hidden=true;MEMO={};render();if(n)toast(`✓ ${n} factura${n===1?"":"s"} cargada${n===1?"":"s"} desde Excel`,4000)},
  cerrarSheet(){$("#sheet").hidden=true},
  plantillaAct(){
    const H=new XL.Hoja("Actualizacion "+MESES[S.m-1]);const W=COLS_ACT.length;H.w=[12,34,14,...COLS_ACT.map(()=>17)];
    H.set(0,0,"ACTUALIZACIÓN DE PRECIERRES · "+MESES[S.m-1].toUpperCase()+" "+YEAR,"banner");for(let k=1;k<W+3;k++)H.set(0,k,"","banner");H.merge(0,0,0,W+2);H.h[0]=30;
    H.set(1,0,"Llena las celdas amarillas y sube este archivo en la app (Actualización de precierres → Subir Excel lleno). No cambies la columna CLAVE. Las celdas con — no aplican para ese régimen.","nota");H.merge(1,0,1,W+2);H.h[1]=30;
    ["CLAVE","EMPRESA","RÉGIMEN",...COLS_ACT.map(([k])=>ACT_LBL[k]||k)].forEach((t,i)=>H.set(3,i,t,"enc"));H.h[3]=44;
    let r=4;
    for(const c of clientesOrden())(c.regimenes||[]).forEach((reg,i)=>{
      H.set(r,0,c.id+"|"+reg,"celda");H.set(r,1,c.nombre,"celda");H.set(r,2,abrev(c,reg),"celdaC");
      COLS_ACT.forEach(([k,,ap],j)=>{const ok=ap.includes(reg)&&!(k==="iva_favor_ant"&&i>0);
        if(!ok){H.set(r,3+j,"—","celdaC");return}
        const v=k==="coef"?(aj(c.id,S.m,reg,"coef")||num(c.coef)):k==="iva_favor_ant"?num(ajustes(c.id,S.m).iva_favor_ant):aj(c.id,S.m,reg,k);
        H.set(r,3+j,v?r2(v):"","amarillo")});r++});
    descargar(("ACTUALIZACION-"+MESES[S.m-1]+"-"+YEAR).toUpperCase()+".xlsx",XL.libro([H]));
  },
  subirAct(){pedirArchivo(async file=>{
    let rows;try{rows=await leerHoja(file)}catch(er){toast("No pude leer el archivo: "+errTxt(er),6000);return}
    const hi=rows.findIndex(r=>String(r[0]||"").trim().toUpperCase()==="CLAVE");
    if(hi<0){ // formato propio del despacho
      const libro=await leerLibro(file);
      const fa=actDespacho(libro);if(fa){S.actImp=fa;mostrarActDespacho(fa,file.name);return}
      const bl=detectarDespacho(libro);if(bl.length){mostrarDespacho(bl,file.name);return}
      toast("No reconocí el formato. Usa la plantilla que descarga la app o tu Excel de ACTUALIZACIÓN DE PRECIERRES.",7000);return}
    const head=rows[hi].map(h=>String(h||"").trim().toLowerCase()),colDe={};
    COLS_ACT.forEach(([k])=>{const i=head.indexOf(String(ACT_LBL[k]||k).toLowerCase());if(i>=0)colDe[k]=i});
    const porEmp=new Map();let celdas=0,omit=0;
    for(const r of rows.slice(hi+1)){const key=String(r[0]||"").trim();if(!key.includes("|"))continue;
      const[pre,reg]=key.split("|"),c=Object.values(S.clientes).find(x=>x.id===pre&&(x.regimenes||[]).includes(reg));if(!c){omit++;continue}
      if(periodo(c.id,S.m).estado==="declarado"){omit++;continue}
      const p=porEmp.get(c.id)||clone(periodo(c.id,S.m));p.ajustes=p.ajustes||{};
      for(const[k,,ap]of COLS_ACT){if(!(k in colDe)||!ap.includes(reg))continue;const v=numX(r[colDe[k]]);if(v===null)continue;
        if(k==="iva_favor_ant")p.ajustes.iva_favor_ant=v;else{p.ajustes[reg]=p.ajustes[reg]||{};p.ajustes[reg][k]=v}celdas++}
      porEmp.set(c.id,p)}
    if(!celdas){toast("El archivo no traía cantidades para cargar.",5000);return}
    if(!confirm(`Se van a cargar ${celdas} dato${celdas===1?"":"s"} en ${porEmp.size} empresa${porEmp.size===1?"":"s"} para ${MESES[S.m-1].toLowerCase()} ${YEAR}.${omit?`\n(${omit} fila${omit===1?"":"s"} se omiten: empresa no encontrada o mes declarado)`:""}\n\n¿Continuar?`))return;
    try{for(const[cid,p]of porEmp){p.ajustes._mod=hoyISO();marcaCap(p.ajustes);const s2=await API.setPeriodo(p);S.periodos[pkey(cid,S.m)]=s2||p}
      MEMO={};render();toast(`✓ Actualización cargada: ${porEmp.size} empresa${porEmp.size===1?"":"s"}`,4000)}catch(er){toast(errTxt(er),6000)}
  })},
  plantillaTar(){
    const H=new XL.Hoja("Tarifas "+YEAR);H.w=[16,46,18,18,18];
    H.set(0,0,"TABLAS Y TARIFAS","banner");for(let k=1;k<5;k++)H.set(0,k,"","banner");H.merge(0,0,0,4);H.h[0]=30;
    H.set(1,0,"Cambia solo las celdas amarillas y sube el archivo en Tablas y tarifas → Subir Excel. No cambies la columna CLAVE.","nota");H.merge(1,0,1,4);
    ["CLAVE","CONCEPTO","VALOR 1","VALOR 2","VALOR 3"].forEach((t,i)=>H.set(3,i,t,"enc"));let r=4;
    const sim=[["tasaPM","Tasa de ISR personas morales (%)"],["iva","Tasa general de IVA (%)"],["limPM","Límite anual RESICO personas morales"],["retAut","Retención de IVA a autotransporte (%)"],["retIvaPF","Retención de IVA personas físicas (%)"],["retIsrPF","Retención de ISR personas físicas (%)"],["limPF","Límite anual RESICO personas físicas"],["retIsrResico","Retención de ISR RESICO (%)"]];
    for(const[k,l]of sim){H.set(r,0,k,"celda");H.set(r,1,l,"celda");H.set(r,2,num(CFG[k]),"amarillo");r++}
    r++;H.set(r,1,"Tarifa mensual art. 96 · VALOR 1 = límite inferior · VALOR 2 = cuota fija · VALOR 3 = % sobre excedente","negrita");r++;
    CFG.tarifaPF.forEach((t,i)=>{H.set(r,0,"pf"+(i+1),"celda");H.set(r,1,"Renglón "+(i+1),"celda");t.forEach((v,j)=>H.set(r,2+j,v,"amarillo"));r++});
    r++;H.set(r,1,"RESICO personas físicas · VALOR 1 = límite inferior · VALOR 2 = tasa (%)","negrita");r++;
    CFG.resicoPFli.forEach((t,i)=>{H.set(r,0,"resico"+(i+1),"celda");H.set(r,1,"Renglón "+(i+1),"celda");t.forEach((v,j)=>H.set(r,2+j,v,"amarillo"));r++});
    descargar("TABLAS-Y-TARIFAS-"+YEAR+".xlsx",XL.libro([H]));
  },
  subirTar(){pedirArchivo(async file=>{
    let rows;try{rows=await leerHoja(file)}catch(er){toast("No pude leer el archivo: "+errTxt(er),6000);return}
    const nuevo=clone(CFG);let n=0;
    for(const r of rows){const k=String(r[0]||"").trim();if(!k)continue;const v=[2,3,4].map(i=>numX(r[i]));
      if(k in CFG_BASE&&typeof CFG_BASE[k]==="number"&&v[0]!==null){nuevo[k]=v[0];n++}
      else if(/^pf\d+$/.test(k)){const i=+k.slice(2)-1;if(nuevo.tarifaPF[i]&&v.every(x=>x!==null)){nuevo.tarifaPF[i]=v;n++}}
      else if(/^resico\d+$/.test(k)){const i=+k.slice(6)-1;if(nuevo.resicoPFli[i]&&v[0]!==null&&v[1]!==null){nuevo.resicoPFli[i]=[v[0],v[1]];n++}}}
    if(!n){toast("No encontré datos. Usa el Excel que descarga la app.",6000);return}
    if(!(nuevo.tasaPM>0&&nuevo.tasaPM<100)){toast("Revisa la tasa de ISR de personas morales en el archivo.",6000);return}
    if(!confirm(`Se van a actualizar ${n} renglones de las tablas y tarifas. Todos los cálculos usarán los valores nuevos.\n\n¿Continuar?`))return;
    try{await API.saveConfig(nuevo);CFG=Object.assign(clone(CFG_BASE),nuevo);MEMO={};render();toast("✓ Tablas y tarifas cargadas desde Excel",4000)}catch(er){toast(errTxt(er),6000)}
  })},

  renGrupo(d){const mail=(d.mail||"").toLowerCase();const cs=Object.values(S.clientes).filter(o=>(o.email_cliente||"").toLowerCase()===mail);
    const act0=cs.map(x=>x.grupo).find(Boolean)||"";
    openSheet("Nombre del grupo",`<form id="fGrupo" class="stack"><input type="hidden" name="mail" value="${esc(mail)}">
      <p class="small muted">Es el nombre con el que se agrupan ${cs.length>1?"las "+cs.length+" empresas":"las empresas"} de este cliente.</p>
      <label class="field"><span>Nombre del grupo</span><input name="grupo" maxlength="80" value="${esc(act0)}" placeholder="Ej. Grupo Castizo" required></label>
      <button class="btn primary full big" type="submit">Guardar nombre</button></form>`);
    setTimeout(()=>{const i=$("#fGrupo [name=grupo]");if(i){i.focus();i.select()}},80)},
  async activarAvisos(){if(!("Notification" in window)){toast("Este dispositivo no permite avisos.",4000);return}
    if(Notification.permission==="denied"){toast("Los avisos están bloqueados. Actívalos en los ajustes del navegador para esta página.",6000);return}
    const r=await Notification.requestPermission();if(r==="granted"){avisoSistema(0);toast("✓ Listo: te avisaré en este dispositivo cuando un cliente quiera entrar",5000);closeSheet()}else toast("No se activaron los avisos.",4000)},
  campana(){S.uTab="cli";_pendT=0;this.usuarios()},
  async eliminarCuenta(d){
    const x=d.e,emps=Object.values(S.clientes).filter(c=>(c.email_cliente||"").toLowerCase()===x).map(c=>c.nombre);
    if(!confirm("¿Eliminar la cuenta de "+x+"?\n\nYa no podrá entrar a la app y se borra su perfil."+(emps.length?"\nSus empresas ("+emps.join(", ")+") NO se borran; siguen en tu panel.":"")+"\n\nEsto no se puede deshacer."))return;
    try{await API.eliminarCuenta(x);toast("Cuenta eliminada",3000);await cargarCuentas()}
    catch(e){toast(/eliminar_cuenta|function/i.test(errTxt(e))?"Falta un paso en Supabase para eliminar cuentas.":errTxt(e),5000)}},
  usuarios(){S.vista="usuarios";S.cuentas=null;render();cargarCuentas()},
  async acceso(d){
    if(d.r==="admin")return act.hacerAdmin(d);
    if(d.r==="ninguno"&&!confirm("¿Quitar el acceso de "+d.e+"?"))return;
    try{await API.ponerAcceso(d.e,d.r);toast(d.r==="ninguno"?"Acceso quitado":"✓ Acceso activado como "+(d.r==="admin"?"administrador":"cliente"),3000);await cargarCuentas()}catch(e){toast(errTxt(e),5000)}},
  mesPrev(){if(S.m>1){S.m--;render()}else if(YEAR>MINY)cambiarAnio(YEAR-1,12)},
  mesNext(){if(S.m<12){S.m++;render()}else if(YEAR<maxY())cambiarAnio(YEAR+1,1)},
  irMes(d){S.m=+d.m;S.tabC="ing";render();scrollTo(0,0)},
  apartado(d){S.apartado=d.a;S.filtroReg="todos";render()},
  filtroReg(d){S.filtroReg=d.r;render()},
  filtroCli(d){S.filtro=d.f;render()},
  abrir(d){S.cid=d.id;S.vista="cliente";S.tabC="ing";render();scrollTo(0,0)},
  tablero(){S.vista="tablero";S.preview=false;render();scrollTo(0,0)},
  verCliente(){S.preview=true;S.tabC="ing";render();scrollTo(0,0)},
  salirVista(){S.preview=false;S.tabC="ing";render();scrollTo(0,0)},
  miCliente(d){S.cid=d.id;render()},
  tabC(d){S.tabC=d.t;render()},
  otraEmpresa(){const c=S.clientes[S.cid];if(!c)return;S.prefill={email_cliente:c.email_cliente||"",titular:c.titular||"",grupo:c.grupo||""};act.nuevoCliente(true)},
  nuevoCliente(keep){if(keep!==true)S.prefill=null;S.confirm=null;openSheet(S.prefill&&S.prefill.email_cliente?"¿Qué tipo es la otra empresa de "+(S.prefill.grupo||S.prefill.titular||S.prefill.email_cliente)+"?":"¿Qué tipo de empresa vas a registrar?",`<div class="stack" style="gap:10px">${CATALOGO.map((k,i)=>`<button class="tipo-op" data-act="crearTipo" data-i="${i}"><span><b>${k.ab}</b><span class="small muted">${k.rf} · ${k.act}</span></span><span class="go">${ic("arrow")}</span></button>`).join("")}</div>`)},
  async toggleActivo(d){const c=S.clientes[d.id];if(!c)return;const nc=clone(c);nc.activo=!activo(c);
    try{const s2=await API.saveCliente(nc);S.clientes[d.id]=Object.assign({},nc,s2||{});toast(activo(S.clientes[d.id])?"Cliente activo":"Cliente inactivo")}catch(er){toast(errTxt(er),5000)}
    const y=scrollY;render();scrollTo(0,y)},
  crearTipo(d){const k=CATALOGO[+d.i];S.confirm=null;formCliente(null,k.reg)},
  tarifas(){S.vista="tarifas";render();scrollTo(0,0)},
  async setAut(d){const c=S.clientes[S.cid];const nc=clone(c);nc.actividad=d.v==="si"?"Autotransporte":"Empresarial";
    const f=fiscal(nc);nc.fiscal={iva:[f.aut,f.aut?CFG.retAut:0],isr:[false,0]};
    try{const s2=await API.saveCliente(nc);const cc=S.clientes[c.id]=normCliente(Object.assign({},nc,s2||{}));
      // Recalcula la retención de IVA de sus ingresos en los meses que no están declarados
      for(const x of Object.values(S.movs)){if(x.cliente_id!==c.id||x.tipo!=="ingreso"||periodo(c.id,x.mes).estado==="declarado")continue;
        const iv=est(x)==="I"?0:(d.v==="si"?Math.round(x.subtotal*CFG.retAut)/100:0);if(Math.abs(iv-(+x.iva_ret||0))<0.005)continue;
        const n=clone(x);n.iva_ret=iv;const s3=await API.saveMov(n,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(k=>s3[k]=+s3[k]);S.movs[x.id]=Object.assign({},n,s3)}
      toast(d.v==="si"?"Marcada como autotransporte: retiene 4 % de IVA":"Ya no es autotransporte")}catch(e){toast(errTxt(e),5000)}
    const y=scrollY;render();scrollTo(0,y)},
  async guardarAct(d){
    const a=document.activeElement;if(a&&a.dataset&&a.dataset.act2)a.blur();
    S.errGuardar=false;await new Promise(r=>setTimeout(r,80));
    for(let i=0;i<120&&(S.guardando||0)>0;i++)await new Promise(r=>setTimeout(r,100));
    if(S.errGuardar){toast("No se pudo guardar. Revisa tu internet e intenta otra vez.",5000);return}
    if(d&&d.todas&&esAdmin()&&S.vista==="actualizar"){ // al terminar la actualización, todas las empresas del mes quedan como actualizadas
      let n=0;toast("Marcando como actualizadas…",20000);
      for(const c of clientesOrden()){const pr=periodo(c.id,S.m);if(pr.estado==="declarado"||(pr.ajustes||{})._act===true)continue;
        const p=clone(pr);p.ajustes=p.ajustes||{};p.ajustes._act=true;p.ajustes._mod=hoyISO();
        try{const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,S.m)]=s2||p;n++}catch(e){toast(errTxt(e),5000);return}}
      MEMO={};const y=scrollY;render();scrollTo(0,y);toast(n?`✓ Guardado · ${n} empresa${n>1?"s":""} marcada${n>1?"s":""} como actualizada${n>1?"s":""}`:"✓ Cambios guardados",4000);return}
    MEMO={};const y=scrollY;render();scrollTo(0,y);toast("✓ Cambios guardados",3000)},
  async tarifasBase(){CFG=clone(CFG_BASE);try{await API.saveConfig(CFG);toast("Tablas regresadas a los valores originales")}catch(e){toast("No se guardó: falta correr el SQL nuevo en Supabase.",6000)}render()},
  abre(d){S.abre[d.k]=!S.abre[d.k];const y=scrollY;render();scrollTo(0,y)},
  descargas(){openSheet("Descargar precierre",`<div class="stack" style="gap:12px"><button class="tile-btn" data-act="xlsCliente"><b>Excel</b><span>Con el formato del despacho</span></button><button class="tile-btn" data-act="pdfCliente"><b>PDF</b><span>Para imprimir o enviar</span></button></div>`)},
  imprimir(){window.print()},
  cerrarPdf(){const pa=$("#printArea");if(pa)pa.hidden=true;document.body.classList.remove("printing")},
  mvTasa(d){$("#mvTasa").value=d.t;S.mvTasa=d.t;document.querySelectorAll('[data-act="mvTasa"]').forEach(b=>b.setAttribute("aria-pressed",b.dataset.t===d.t));
    const iv=$("#mvIva");iv.readOnly=d.t!=="manual";$("#hIva").textContent=d.t==="manual"?"Escribe el IVA a mano.":"Se calcula solo.";if(d.t==="manual"){iv.focus()}syncMov(false)},
  mvRetG(d){document.querySelectorAll('[data-act="mvRetG"]').forEach(b=>b.setAttribute("aria-pressed",b.dataset.v===d.v));$("#wRetIn").hidden=d.v!=="si";if(d.v!=="si"){$("#mvIvr").value="";$("#mvIsr").value=""}},
  async pasarCobrado(d){
    const x=S.movs[d.id],c=S.clientes[x.cliente_id];if(!x)return;
    const mes=esAdmin()?S.m:defM;
    if(!puedeCapturar(c.id,mes)){toast("La captura de "+MESES[mes-1].toLowerCase()+" está cerrada.");return}
    S.cid=c.id;S.mov={tipo:"ingreso"};S.confirm=null;
    const hoy=new Date(),dia=hoy.getMonth()+1===mes&&hoy.getFullYear()===YEAR?hoy.getDate():Math.min(15,new Date(YEAR,mes,0).getDate());
    formMov(null);
    // Prellena el complemento de pago con los datos de la factura original
    $("#mvCon").value="Cobro: "+(x.concepto||"");const sal=saldoDe(x);$("#mvSub").value=fmtN(sal);$("#mvRfc").value=x.rfc||"";$("#mvFec").value=YEAR+"-"+pad(mes)+"-"+pad(dia);
    $("#fMov [name=ref_id]").value=x.id;act.mvEst({e:"MA"});
    {const pm=document.querySelector("#fMov .pmbtn");if(pm){pm.hidden=true;const nt=pm.parentElement.nextElementSibling;if(nt)nt.hidden=true}}
    const t=tasaDe(x);act.mvTasa({t});if(t==="manual")$("#mvIva").value=fmtN(Math.round((+x.iva||0)*sal/((+x.subtotal||0)||1)*100)/100);
    S.retOn=fiscal(c).aut||!!(x.iva_ret||x.isr_ret);document.querySelectorAll('[data-act="mvRet"]').forEach(b=>b.setAttribute("aria-pressed",(b.dataset.v==="si")===S.retOn));
    syncMov(true);
    if(tieneRet(x)){const b=(+x.subtotal||0)||1;S.retRatio={iva:(+x.iva_ret||0)/b,isr:(+x.isr_ret||0)/b};syncMov(true)} // la retención va en proporción a lo que se cobra
    $("#sheetTitle").textContent=abonosDe(x).length?"Registrar otro pago":"Pasar a cobrado";
    const h0=$("#mvSub").closest(".field");if(h0){const sp=document.createElement("span");sp.className="small muted";sp.textContent=abonosDe(x).length?"Falta por cobrar "+money(sal)+" de "+money(x.subtotal)+". Si te pagaron solo una parte, cambia el importe.":"Si te pagaron solo una parte, cambia el importe (sin IVA). Lo que falte se queda pendiente.";h0.appendChild(sp)}
  },
  editCliente(){S.confirm=null;formCliente(S.clientes[S.cid])},
  async borrarCliente(){
    if(S.confirm!=="cliente"){S.confirm="cliente";formCliente(S.clientes[S.cid]);return}
    const id=S.cid;$("#sheet").hidden=true;S.confirm=null;
    try{await API.deleteCliente(id);await recargar();S.vista="tablero";toast("Cliente borrado")}catch(e){toast(errTxt(e),5000)}render();
  },
  async estado(d){
    const c=S.clientes[S.cid],p=clone(periodo(c.id,S.m));p.estado=d.e;
    MEMO={};if(d.e==="declarado")p.resumen=resumenDe(c,S.m);
    else if(p.resumen&&d.e!=="declarado")p.resumen=null;
    try{const s=await API.setPeriodo(p);S.periodos[pkey(c.id,S.m)]=s||p;
      if(d.e==="declarado"&&S.m<12){MEMO={};try{const n=await aplicarArrastre(c,S.m+1,true);if(n){toast("Mes declarado · acumulados pasados a "+MESES[S.m].toLowerCase(),4000);render();return}}catch(_){}}
      toast({abierto:"Captura autorizada para el cliente",bloqueado:"Captura cerrada",precierre:"Precierre hecho: el cliente ya no puede capturar",declarado:"Mes marcado como declarado"}[d.e])}catch(e){toast(errTxt(e),5000)}
    render();
  },
  nuevoMov(d){S.mov={tipo:d.t};S.confirm=null;formMov(null)},
  mov(d){S.confirm=null;formMov(S.movs[d.id])},
  mvTipo(d){S.mov={tipo:d.t};S.confirm=null;formMov(null)},
  actualizar(){S.vista="actualizar";render();scrollTo(0,0)},
  ayuda(){
    const pasosA=[["Registra a tus clientes","Toca “Registrar una nueva empresa”, elige el régimen y escribe el correo del cliente. Si tiene varias empresas, entra a la empresa y toca “+ Agregar otra empresa”: salen juntas dentro de su grupo."],
      ["Elige el mes","Arriba cambias de mes. Cada mes se guarda solo."],
      ["Abre la captura","Dentro de la empresa toca “Abrir captura para el cliente”. El cliente captura hasta el último día del mes."],
      ["Actualiza el precierre","En “Actualización de precierres” captura las celdas amarillas (meses anteriores, PTU, pérdidas, coeficiente…). La empresa queda en verde: Precierre actualizado."],
      ["Revisa el cálculo","En “Cálculo” ves el ISR y el IVA paso por paso, igual que en el Excel."],
      ["Precierre y declaración","Haz el precierre y, cuando la presentes en el SAT, toca “Ya lo declaré”. Descarga el Excel o el PDF cuando quieras."]];
    const pasosC=[["Revisa que la captura esté abierta","Si dice “Ya puedes capturar”, adelante. Si no, espera a que tu contador la abra."],
      ["Agrega tus ingresos","Toca el botón verde “Agregar ingreso”, escribe qué fue, el importe sin IVA y si fue de contado, a crédito o complemento de pago. Con “Guardar y agregar otro” sigues capturando sin salir."],
      ["Agrega tus gastos","Toca el botón azul “Agregar gasto”. Los gastos con factura e IVA, ya pagados, hacen que pagues menos IVA."],
      ["Cobros a crédito","Cuando te paguen una factura a crédito, toca “Pasar a cobrado”."],
      ["Antes de que termine el mes","Una vez concluido el mes ya no se puede agregar nada. Tu contador revisa y hace el precierre."]];
    const P=esAdmin()?pasosA:pasosC;
    openSheet("Cómo se usa",`<ol class="howto">${P.map(([t,d])=>`<li><b>${t}</b><span>${d}</span></li>`).join("")}</ol>
      ${esAdmin()?`<div class="card stack" style="padding:16px;gap:8px"><b>Significado de las letras</b><span class="small"><b>C</b> contado · <b>I</b> (1) crédito · <b>MA</b> complemento de pago · <b>RET</b> la factura lleva retención</span></div>`:""}
      <button class="btn primary full" data-act="close">Entendido</button>`);
  },
  mvRet(d){S.retOn=d.v==="si";S.retManual=false;document.querySelectorAll('[data-act="mvRet"]').forEach(b=>b.setAttribute("aria-pressed",b.dataset.v===d.v));syncMov(true)},
  mvEst(d){$("#mvEst").value=d.e;document.querySelectorAll('[data-act="mvEst"]').forEach(b=>b.setAttribute("aria-pressed",b.dataset.e===d.e));syncMov(true)},
  async borrarRapido(d){const x=S.movs[d.id];if(!x||!confirm("¿Eliminar “"+(x.concepto||"este registro")+"”?"))return;
    try{await API.deleteMov(x,S.auth);delete S.movs[d.id];toast("Eliminado")}catch(e){toast(errTxt(e),5000)}const y=scrollY;render();scrollTo(0,y)},
  async borrarMov(d){
    if(S.confirm!==d.id){S.confirm=d.id;formMov(S.movs[d.id]);return}
    const x=S.movs[d.id];$("#sheet").hidden=true;S.confirm=null;
    try{await API.deleteMov(x,S.auth);delete S.movs[d.id];toast("Movimiento borrado")}catch(e){toast(errTxt(e),5000)}render();
  },
  subir(){S.importAnio=false;const i=$("#fileIn");i.value="";i.click()},
  subirAnio(){S.importAnio=true;const i=$("#fileIn");i.value="";i.click()},
  async declararAnteriores(){
    const c=S.clientes[S.cid];$("#sheet").hidden=true;toast("Guardando…",20000);
    try{
      for(let m=1;m<S.m;m++){
        const p=clone(periodo(c.id,m));if(p.estado==="declarado"||!movsDe(c.id,m).length)continue;
        MEMO={};p.estado="declarado";p.resumen=resumenDe(c,m);p.resumen.fecha="Cargado desde XML";
        const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,m)]=s2||p;
      }
      toast("Meses anteriores marcados como declarados");
    }catch(e){toast(errTxt(e),5000)}
    S.tabC="historial";render();
  },
  xlsCliente,xlsTablero,pdfCliente,
  ejemplo:crearEjemplo
};
document.addEventListener("click",e=>{
  const pe=e.target.closest("[data-pw]");if(pe){const i=pe.parentElement.querySelector("input");const ver=i.type==="password";i.type=ver?"text":"password";pe.classList.toggle("on",ver);const t=ver?"Ocultar contraseña":"Mostrar contraseña";pe.setAttribute("aria-label",t);pe.title=t;i.focus({preventScroll:true});try{const n=i.value.length;i.setSelectionRange(n,n)}catch(_){}return}
  const t=e.target.closest("[data-act]");
  if(t&&!t.disabled){e.preventDefault();if(t.dataset.act!=="salir")rastro("boton",{accion:t.dataset.act,pantalla:S.vista||""});act[t.dataset.act]&&act[t.dataset.act](t.dataset,e);return}
  if(e.target.id==="sheet")closeSheet();
});
addEventListener("scroll",()=>document.body.classList.toggle("scrolled",scrollY>260),{passive:true});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("#sheet").hidden)closeSheet();
  if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&(e.key==="z"||e.key==="Z")&&esAdmin()&&HIST.length){const tg=e.target;if(tg&&(tg.tagName==="INPUT"||tg.tagName==="TEXTAREA"||tg.isContentEditable))return;e.preventDefault();act.deshacer()}});
document.addEventListener("change",async e=>{
  if(e.target.id!=="pfFoto"||!e.target.files.length)return;
  try{S.fotoNueva=await fotoChica(e.target.files[0]);$("#pfAv").innerHTML=avatar({foto:S.fotoNueva},S.auth.email,84)}catch(er){toast("No se pudo leer la foto. Prueba con otra.")}
});
async function fotoChica(file){
  const url=URL.createObjectURL(file);
  try{const img=await new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src=url});
    const Z=256,cv=document.createElement("canvas");cv.width=cv.height=Z;const x=cv.getContext("2d"),m=Math.min(img.naturalWidth,img.naturalHeight);
    x.drawImage(img,(img.naturalWidth-m)/2,(img.naturalHeight-m)/2,m,m,0,0,Z,Z);return cv.toDataURL("image/jpeg",.82)}
  finally{URL.revokeObjectURL(url)}
}
document.addEventListener("input",e=>{
  const t=e.target;
  if(t.id==="mvSub")syncMov(true);
  if(t.id==="mvIvr"||t.id==="mvIsr"){if(t.value.includes("-"))t.value=t.value.replace(/-/g,"");S.retManual=true;syncMov(false)}
  if(t.id==="cMail")mailHint();
  if(t.id==="qCli"){S.q=t.value;filtrarDOM()}
  if(t.id==="adConf"){const b=$("#adBtn");if(b)b.disabled=t.value.trim().toUpperCase()!=="ADMINISTRADOR"}
});
// Casillas de dinero: al escribir se ve el número limpio; al salir, con comas y decimales
document.addEventListener("focusin",e=>{const t=e.target;if(t.classList&&t.classList.contains("money")&&!t.readOnly&&t.value){t.value=String(num(t.value));try{t.select()}catch(_){}}});
document.addEventListener("focusout",e=>{const t=e.target;if(t.classList&&t.classList.contains("money")&&t.value!==""){const d=t.classList.contains("coef")?4:t.dataset.d?+t.dataset.d:2;t.value=d===4&&!t.classList.contains("coef")?String(+num(t.value).toFixed(4)):fmtN(num(t.value),d)}});
document.addEventListener("change",async e=>{
  const t=e.target;
  if(t.dataset.change==="mes"){const[y,m]=t.value.split("-").map(Number);if(y!==YEAR)cambiarAnio(y,m);else{S.m=m;render()}return}
  if(t.form&&t.form.getAttribute("id")==="fCliente"&&(t.name==="reg"||t.name==="actividad")){syncClienteForm(true);return}
  if(t.id==="mvReg"){syncMov(true);return}
  if(t.dataset.act2||t.dataset.change==="mesesPF"){
    if(t.dataset.act2&&t.classList.contains("ycell")&&t.value.trim()!==""){const k=t.dataset.act2.split("|")[2];t.value=k==="coef"?num(t.value).toFixed(4):fmtN(num(t.value))}
    const lista=t.dataset.change==="mesesPF"?clientesOrden().filter(c=>(c.regimenes||[]).includes("612")).map(c=>[c.id,"612","meses",+t.value]):[[...t.dataset.act2.split("|"),t.type==="checkbox"?t.checked:num(t.value)]];
    const S_m=S.m;S.guardando=(S.guardando||0)+1;
    try{
      for(const item of lista){
        let[cid,reg,key,a4,a5]=item,mm=S.m,val=a4;if(item.length===5){mm=+a4||S.m;val=a5}
        const c=S.clientes[cid];
        if(key==="coef"&&mm>=defM){const nc=clone(c);nc.coef=val;const s2=await API.saveCliente(nc);S.clientes[cid]=normCliente(Object.assign({},nc,s2||{}))}
        const p=clone(periodo(cid,mm));p.ajustes=p.ajustes||{};p.ajustes._mod=hoyISO();
        if(key==="_act"){p.ajustes._act=!!val;const s2=await API.setPeriodo(p);S.periodos[pkey(cid,mm)]=s2||p;continue}
        marcaCap(p.ajustes);marcaManual(p.ajustes,key==="iva_favor_ant"?"":reg,key);
        if(lista.length===1&&typeof val==="number"){const pv=key==="iva_favor_ant"?num(p.ajustes.iva_favor_ant):num((p.ajustes[reg]||{})[key]);if(pv!==val)guardarHist(cid,mm,key==="iva_favor_ant"?"":reg,key,pv)}
        if(key==="iva_favor_ant")p.ajustes.iva_favor_ant=val;else{p.ajustes[reg]=p.ajustes[reg]||{};p.ajustes[reg][key]=val}
        const s2=await API.setPeriodo(p);S.periodos[pkey(cid,mm)]=s2||p;
      }
      if(lista.length===1&&HIST.length&&HIST[HIST.length-1].key===lista[0][2])toastDeshacer("Guardado");else toast("Guardado");
      
    }catch(er){toast(errTxt(er),5000);S.errGuardar=true}finally{S.guardando--}
    if(t.dataset.change==="mesesPF"||t.type==="checkbox"){const y=scrollY;render();scrollTo(0,y)}
    return;
  }
  if(t.dataset.aj){
    const c=S.clientes[S.cid],[reg,key]=t.dataset.aj.split("|"),p=clone(periodo(c.id,S.m));p.ajustes=p.ajustes||{};p.ajustes._mod=hoyISO();marcaCap(p.ajustes);
    marcaManual(p.ajustes,reg,key);
    const prevV=reg?num((p.ajustes[reg]||{})[key]):num(p.ajustes[key]);
    if(reg){p.ajustes[reg]=p.ajustes[reg]||{};p.ajustes[reg][key]=num(t.value)}else p.ajustes[key]=num(t.value);
    try{const s2=await API.setPeriodo(p);S.periodos[pkey(c.id,S.m)]=s2||p;if(prevV!==num(t.value)){guardarHist(c.id,S.m,reg||"",key,prevV);toastDeshacer("Guardado")}}catch(er){toast(errTxt(er),5000)}
    const y=scrollY;render();scrollTo(0,y);return;
  }
  if(t.id==="fileIn"&&t.files.length){$("#sheet").hidden=true;await importar([...t.files])}
});
/* Evita guardar dos veces si tocan "Guardar" dos veces seguidas (o Enter + toque). */
document.addEventListener("submit",async e=>{
  e.preventDefault();const fm=e.target;
  if(fm.dataset.enviando)return;
  fm.dataset.enviando="1";const bts=[...fm.querySelectorAll("button[type=submit],button:not([type])")];bts.forEach(b=>b.disabled=true);
  try{await manejarEnvio(e)}finally{delete fm.dataset.enviando;bts.forEach(b=>{if(b.isConnected)b.disabled=false})}
});
async function manejarEnvio(e){
  const fm=e.target,fid=fm.getAttribute("id"),fd=new FormData(fm),d=Object.fromEntries(fd);
  if(fid==="fContacto"){
    const txt="Hola, Sol-Emp. Soy "+d.nombre.trim()+(d.tel?" ("+d.tel.trim()+")":"")+".\nMe interesa: "+d.servicio+"."+(d.mensaje.trim()?"\n\n"+d.mensaje.trim():"");
    const href="mailto:"+FIRMA.correo+"?subject="+encodeURIComponent("Solicitud de asesoría: "+d.servicio)+"&body="+encodeURIComponent(txt);
    S.msgContacto=txt;
    openSheet("Tu mensaje está listo",`<pre class="report">${esc(txt)}</pre><a class="btn primary full" href="${esc(href)}">Enviar por correo</a>
      <button class="btn full" data-act="copiarContacto">Copiar mensaje</button><p class="small muted" style="margin:0">También puedes llamar al ${FIRMA.telTxt} o escribir a ${FIRMA.correo}.</p>`);
    return;
  }
  if(fid==="fLogin"){
    const email=(d.email||"").trim().toLowerCase();
    try{
      if(S.login==="registro"){
        if(d.pw2!=null&&d.pw!==d.pw2){toast("Las dos contraseñas no coinciden.");return}
        const dentro=await Remote.signUp(email,d.pw);S.login="entrar";
        if(dentro){await entrar(await Remote.session());toast("¡Cuenta creada! Bienvenido.",4000);return}
        toast("Listo. Abre el correo que te enviamos y toca el enlace para activar tu cuenta (revisa también Spam).",8000);render();return}
      if(S.login==="recuperar"){await Remote.reset(email);toast("Te enviamos un enlace para cambiar tu contraseña.",6000);S.login="entrar";render();return}
      const s=await Remote.signIn(email,d.pw);await entrar(s);
    }catch(er){toast(errTxt(er),5000)}
    return;
  }
  if(fid==="fNuevaPw"){
    try{const{error}=await (await getSb()).auth.updateUser({password:d.pw});if(error)throw error;$("#sheet").hidden=true;toast("Contraseña actualizada");await entrar(await Remote.session())}catch(er){toast(errTxt(er),5000)}
    return;
  }
  if(fid==="fCliente"){S.prefill=null;
    const rfc=(d.rfc||"").trim().toUpperCase().replace(/\s/g,""),reg=d.reg||"601",tipo=REGS[reg].t;
    const mail=(d.email_cliente||"").trim().toLowerCase();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)){toast("Escribe un correo válido para el acceso del cliente.");return}
    if(rfc){
      if(!/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)){toast("Revisa el RFC: 12 caracteres para persona moral, 13 para persona física. También puedes dejarlo vacío.");return}
      if(tipo==="PM"&&rfc.length!==12){toast("Una persona moral tiene RFC de 12 caracteres.");return}
      if(tipo==="PF"&&rfc.length!==13){toast("Una persona física tiene RFC de 13 caracteres.");return}
    }
    if(reg==="601"&&!num(d.coef)&&!confirm("No capturaste el coeficiente de utilidad. ¿Guardar así y capturarlo después?"))return;
    const prev=d.id?S.clientes[d.id]:null;
    const c=Object.assign({},prev||{},{nombre:d.nombre.trim(),rfc,tipo,regimenes:[reg],coef:reg==="601"?num(d.coef):0,coef_aut:0,email_cliente:mail,titular:(d.titular||"").trim()||null,grupo:(d.grupo||"").trim()||null,
      actividad:reg==="601"?(d.actividad||"Empresarial"):reg==="606"?"Arrendamiento":"Empresarial",activo:d.activo!=="0",
      fiscal:{iva:[!!d.rivaOn,num(d.rivaPct)],isr:[!!d.risrOn,num(d.risrPct)]}});
    if(d.id)c.id=d.id;
    $("#sheet").hidden=true;S.confirm=null;
    try{const s=await API.saveCliente(c);S.clientes[s.id]=normCliente(Object.assign({},c,s));
      if(c.grupo&&mail)for(const o of Object.values(S.clientes).filter(o=>o.id!==s.id&&(o.email_cliente||"").toLowerCase()===mail&&o.grupo!==c.grupo)){const n=clone(o);n.grupo=c.grupo;try{const s2=await API.saveCliente(n);S.clientes[o.id]=normCliente(Object.assign({},n,s2||{}))}catch(e){}}if(!prev){
        /* Empresa nueva: abre la captura del mes en curso (igual que sus empresas hermanas) para que el cliente pueda capturar de inmediato */
        try{const her=Object.values(S.clientes).find(o=>o.id!==s.id&&(o.email_cliente||"").toLowerCase()===mail&&S.periodos[pkey(o.id,S.m)]);
          const est=her?periodo(her.id,S.m).estado:"abierto";
          if(est==="abierto"){const p=Object.assign(clone(periodo(s.id,S.m)),{estado:"abierto"});const sp=await API.setPeriodo(p);S.periodos[pkey(s.id,S.m)]=sp||p}}catch(e){}
        S.vista="tablero";scrollTo(0,0)}
      toast(prev?"Empresa actualizada":"✓ Empresa registrada")}catch(er){toast(errTxt(er),5000)}
    render();return;
  }
  if(fid==="fGrupo"){
    const mail=(d.mail||"").trim().toLowerCase(),nom=(d.grupo||"").trim();if(!nom){toast("Escribe un nombre");return}
    try{await API.renombrarGrupo(mail,nom);for(const o of Object.values(S.clientes))if((o.email_cliente||"").toLowerCase()===mail)o.grupo=nom;closeSheet();toast("✓ Nombre del grupo actualizado",2500);render()}
    catch(er){toast(errTxt(er),5000)}
    return;
  }
  if(fid==="fPerfil"){
    const row={email:S.auth.email,nombre:(d.nombre||"").trim()||null,foto:S.fotoNueva===undefined?((S.auth.perfil&&S.auth.perfil.foto)||null):S.fotoNueva,actualizado:new Date().toISOString()};
    try{const sv=await API.savePerfil(row);S.auth.perfil=sv||row;if(row.nombre)S.auth.nombre=row.nombre;closeSheet();toast("✓ Perfil guardado",2500)}catch(er){toast(/perfiles/.test(errTxt(er))?"Falta correr el SQL nuevo en Supabase para guardar el perfil.":errTxt(er),5000)}
    return;
  }
  if(fid==="fAdmin"){
    if((d.conf||"").trim().toUpperCase()!=="ADMINISTRADOR"){toast("Escribe ADMINISTRADOR para confirmar");return}
    try{await API.ponerAcceso(fm.dataset.e,"admin");closeSheet();toast("✓ "+fm.dataset.e+" ahora es administrador",3500);await cargarCuentas()}catch(er){toast(errTxt(er),5000)}
    return;
  }
  if(fid==="fPersona"){
    const x=fm.dataset.e,nom=(d.nombre||"").trim();if(!nom){toast("Escribe el nombre");return}
    const pf=(S.cuentas&&S.cuentas.perfiles||[]).find(f=>(f.email||"").toLowerCase()===x)||{};
    try{
      await API.savePerfil({email:x,nombre:nom,foto:pf.foto||null,actualizado:new Date().toISOString()});
      for(const c of Object.values(S.clientes).filter(c=>(c.email_cliente||"").toLowerCase()===x&&c.titular!==nom)){const n=clone(c);n.titular=nom;const sv=await API.saveCliente(n);S.clientes[c.id]=normCliente(Object.assign({},n,sv||{}))}
      if(x===S.auth.email){S.auth.perfil=Object.assign({},S.auth.perfil||{},{email:x,nombre:nom});S.auth.nombre=nom}
      closeSheet();toast("✓ Nombre guardado",2500);await cargarCuentas();
    }catch(er){toast(errTxt(er),5000)}
    return;
  }
  if(fid==="fAcceso"){
    const em=(d.email||"").trim().toLowerCase();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){toast("Escribe un correo válido");return}
    d.rol="cliente";
    try{await API.ponerAcceso(em,d.rol);toast("✓ "+em+" activado como "+(d.rol==="admin"?"administrador":"cliente"),3500);await cargarCuentas()}catch(er){toast(errTxt(er),5000)}
    return;
  }
  if(fid==="fTarifas"){
    const g=k=>num(d[k]),n=CFG.tarifaPF.length,nr=CFG.resicoPFli.length;
    const nuevo={tasaPM:g("tasaPM"),iva:g("iva"),limPM:g("limPM"),limPF:g("limPF"),retAut:g("retAut"),retIvaPF:g("retIvaPF"),retIsrPF:g("retIsrPF"),retIsrResico:g("retIsrResico"),
      tarifaPF:Array.from({length:n},(_,i)=>[g("t_li_"+i),g("t_cf_"+i),g("t_pc_"+i)]),resicoPFli:Array.from({length:nr},(_,i)=>[g("r_h_"+i),g("r_p_"+i)])};
    if(!(nuevo.tasaPM>0&&nuevo.tasaPM<100)){toast("Revisa la tasa de ISR de personas morales.");return}
    try{await API.saveConfig(nuevo);CFG=Object.assign(clone(CFG_BASE),nuevo);toast("Tablas y tarifas guardadas")}catch(er){toast("No se guardó: falta correr el SQL nuevo en Supabase.",6000);return}
    S.vista="tablero";render();scrollTo(0,0);return;
  }
  if(fid==="fMov"){
    const c=S.clientes[S.cid],sub=d.ref_id?Math.abs(num(d.subtotal)):num(d.subtotal),prev=d.id?S.movs[d.id]:null,otro=e.submitter&&e.submitter.value==="otro";
    if(!sub){toast("Escribe el importe sin IVA.");return}
    const mes=+d.fecha.slice(5,7),ing=d.tipo==="ingreso",estatus=ing?(d.estatus||"C"):null,tasa=d.tasa_iva||"16";
    const iva=tasa==="manual"?num(d.iva):tasa==="16"?Math.round(sub*CFG.iva)/100:0;
    let ivr=Math.abs(num(d.iva_ret)),isr=Math.abs(num(d.isr_ret)); // las retenciones siempre en positivo
    if(ing&&!S.retManual){const r=S.retRatio&&S.retOn?{iva:Math.round(sub*S.retRatio.iva*100)/100,isr:Math.round(sub*S.retRatio.isr*100)/100}:retDe(c,sub,estatus,S.retOn);ivr=r.iva;isr=r.isr}
    const m=Object.assign({},prev||{},{cliente_id:c.id,anio:YEAR,mes,fecha:d.fecha,tipo:d.tipo,regimen:d.regimen||regDe(c),concepto:d.concepto.trim(),rfc:(d.rfc||"").trim().toUpperCase(),
      estatus,subtotal:sub,iva,iva_ret:ivr,isr_ret:isr,tasa_iva:tasa,ref_id:d.ref_id||null,
      deducible:ing?true:!!d.deducible,capturado_por:prev?prev.capturado_por:(esAdmin()?"admin":"cliente"),nota:(d.nota||"").trim()||null});
    if(d.id)m.id=d.id;else delete m.id;
    try{const s=await API.saveMov(m,S.auth);["subtotal","iva","iva_ret","isr_ret"].forEach(k=>s[k]=+s[k]);S.movs[s.id]=Object.assign({},m,s);
      if(otro){S.mov={tipo:d.tipo};S.confirm=null;render();formMov(null);toast("Guardado. Agrega el siguiente "+(ing?"ingreso":"gasto"));return}
      toast(prev?"Actualizado":"Guardado")}catch(er){toast(errTxt(er),5000);return}
    $("#sheet").hidden=true;S.confirm=null;S.mov=null;render();
  }
}

/* ================= Arranque ================= */
async function iniciar(){
  try{if(window.claude&&typeof window.claude.use==="function")DL=await window.claude.use("downloads")}catch(e){}
  if(!MODO_DEMO){try{await getSb()}catch(e){toast(e.message,6000)}}
  const h=location.hash||"";
  if(/access_token|type=signup|type=recovery|type=magiclink/.test(h))S.sec="trabajo";
  if(/error_code=otp_expired|error=access_denied/.test(h)){S.sec="trabajo";setTimeout(()=>toast("Ese enlace ya expiró o ya se usó. Si ya confirmaste tu correo, entra con tu contraseña.",7000),3600)}
  try{const s=await API.session();if(s){S.auth=s;await recargar();if(/access_token|type=signup/.test(h))setTimeout(()=>toast("Correo confirmado. ¡Bienvenido!",4000),3600)}}
  catch(e){if(S.auth)toast(errTxt(e),6000)}
  if(S.sec==="trabajo"&&!/^#trabajo$/.test(location.hash)){try{history.replaceState(null,"",location.pathname+"#trabajo")}catch(e){}}
  S.listo=true;render();
}
let DL=null;
render();
iniciar();
setTimeout(()=>{const sp=document.getElementById("splash");if(sp)sp.remove()},3500);
setTimeout(()=>$("#app").classList.remove("intro"),4300);
document.addEventListener("gesturestart",e=>e.preventDefault());
if(!window.claude&&"serviceWorker" in navigator&&location.protocol==="https:"){navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(r=>{r.update();document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")r.update()})}).catch(()=>{});
  let recargado=false;const habia=!!navigator.serviceWorker.controller;navigator.serviceWorker.addEventListener("controllerchange",()=>{if(habia&&!recargado){recargado=true;location.reload()}})}
