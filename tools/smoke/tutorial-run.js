const http=require("http"),fs=require("fs"),path=require("path");const {chromium,devices}=require("playwright");
const ROOT=require("path").resolve(__dirname,"../..");const T={".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".webp":"image/webp",".png":"image/png",".svg":"image/svg+xml",".woff2":"font/woff2"};
const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split("?")[0]);if(p.endsWith("/"))p+="index.html";fs.readFile(path.join(ROOT,p),(e,b)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{"Content-Type":T[path.extname(p)]||"application/octet-stream"});r.end(b)})}).listen(0);
const ONLY=(process.argv[2]||"").split(",").filter(Boolean);
const OUT=process.argv[3]||"tut";
fs.mkdirSync(OUT,{recursive:true});
(async()=>{const b=await chromium.launch();const c=await b.newContext({...devices["iPhone 14"],hasTouch:false,isMobile:false,deviceScaleFactor:1});const p=await c.newPage();
p.on("pageerror",e=>console.log("ERR",e.message));
await p.goto(`http://localhost:${srv.address().port}/index.html`);await p.waitForFunction(()=>typeof CARDS!=="undefined"&&CARDS.length>0,null,{timeout:30000});await p.waitForTimeout(1200);
await p.evaluate(()=>{try{Splash.shown=false}catch(e){};Account.status="ready";Account.code="TESTTESTTESTTEST";Account.data=Account.fix({gold:0});Account.data.loginLast=localDate();Account.data.tut="skip";Account.save=()=>{};Account.saveNow=async()=>true;Motion.reduced=true;document.documentElement.classList.add("nofx");});
const ids=await p.evaluate(()=>Tut.LESSONS.map(x=>x.id));
const ctr=async sel=>p.evaluate(s=>{const e=document.querySelector(s);if(!e)return null;const b=e.getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]},sel);
for(const id of ids){ if(ONLY.length&&!ONLY.includes(id))continue;
  await p.evaluate(i=>Tut.start(i),id);let last=-1,stuck=0;
  for(let g=0;g<(id==='battle'?400:90);g++){await p.waitForTimeout(700);
    const st=await p.evaluate(()=>{if(!S)return{none:1};const s=Tut.cur();const dr=s&&s.drag?s.drag():null;return{over:S.over,i:Tut.i,box:!document.getElementById("tutbox")?.hidden,next:!!(s&&s.next),drag:dr,tap:!!(s&&s.tap),hold:!!(s&&s.hold),hl:s&&s.hl?s.hl():null,res:!!document.querySelector("#overlay:not([hidden]) .res-panel"),phase:S.phase,turn:S.turn,busy}});
    if(st.res){await p.waitForTimeout(800);await p.screenshot({path:`${OUT}/${id}-zres.png`});break;}
    const free=await p.evaluate(()=>!!(Tut.L&&Tut.L.free));
    if(free&&!st.over&&!st.next&&st.phase==="play"&&st.turn===0&&!st.busy){ if(st.i!==last){await p.screenshot({path:`${OUT}/${id}-${String(st.i).padStart(2,"0")}.png`});last=st.i;} await p.evaluate(()=>{const P=S.players[0],O=S.players[1];for(const [sp,n] of [["st-spark",2],["bolt",4]]){const j=P.hand.indexOf(sp);const t=O.field.find(u=>u.hp<=n);if(j>=0&&t&&DEF[sp].cost<=P.e){doPlay(j,{enemy:t.uid,target:t.uid,t:t.uid});return;}}const i=P.hand.findIndex(id=>DEF[id]&&DEF[id].type==="char"&&DEF[id].cost<=P.e&&P.field.length<4);if(i>=0){doPlay(i);return;}const u=P.field.find(x=>x.ready);if(u){const g=O.field.find(x=>kw(x,"guard"));doAttack(u.uid,g?g.uid:"player");return;}doEnd();}); stuck=0; continue; }
    if(free&&!st.next&&!st.over){continue;}
    if(st.over&&!st.res){ if(++stuck>12){console.log(id,"no result");break;} await p.mouse.click(195,330); continue;}
    if(st.none||!st.box){continue;}
    if(st.i!==last){await p.waitForTimeout(400);await p.screenshot({path:`${OUT}/${id}-${String(st.i).padStart(2,"0")}.png`});last=st.i;stuck=0}else{stuck++;if(stuck>4){console.log(id,"STUCK at",st.i,JSON.stringify(st));await p.screenshot({path:`${OUT}/${id}-stuck.png`});break;}}
    if(st.next){await p.click("#tutcatch");continue;}
    if(await p.$(".pushp")){const o=await p.$(".pushp [data-act=pushT]");if(o){await o.click().catch(()=>{});await p.waitForTimeout(300);}await p.click('.pushp [data-act="pushGo"]').catch(()=>{});continue;}
    if(st.drag){const a=await ctr(st.drag[0]),z=await ctr(st.drag[1]);if(a&&z){await p.mouse.move(a[0],a[1]);await p.mouse.down();for(let k=1;k<=12;k++){await p.mouse.move(a[0]+(z[0]-a[0])*k/12,a[1]+(z[1]-a[1])*k/12);await p.waitForTimeout(25)}await p.mouse.up();}continue;}
    if(st.tap){const sel=st.hl.split(",")[0];const a=await ctr(sel);if(a){await p.mouse.click(a[0],a[1]);await p.waitForTimeout(600);const bt=await p.$('#sheet:not([hidden]) .btn.primary');if(bt){await bt.click().catch(()=>{});}}continue;}
    if(st.hold){const a=await ctr(st.hl);if(a)await p.mouse.move(a[0],a[1]);continue;}
  }
  console.log(id,"end",await p.evaluate(()=>JSON.stringify({over:S&&S.over,win:S&&S.winner,tutL:Account.data.tutL,gold:Account.gold})));
  await p.evaluate(()=>{Tut.hide();Tut.active=false;clearInterval(Tut.timer);S=null;MODE=null;document.querySelector("#overlay").hidden=true;});
}
srv.close();await b.close();})();
