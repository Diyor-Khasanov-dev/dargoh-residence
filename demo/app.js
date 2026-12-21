"use strict";
const names={director:"Direktor",accountant:"Moliyachi",supplier:"Ta’minotchi",warehouseman:"Omborchi",treasurer:"G‘aznachi"};
const pages={overview:["◈","Bosh sahifa"],finance:["▤","Moliya"],bank:["▣","Bank"],debts:["↗","Debetorlar"],plans:["▦","Rejalashtirilgan to‘lovlar"],warehouse:["▥","Ombor"],low:["↓","Kam qolgan mahsulotlar"],empty:["○","Tugagan mahsulotlar"],supply:["⇄","Ta’minot"],payroll:["♙","Oyliklar"],permissions:["✓","Ruxsatnomalar"],requests:["≡","So‘rovlar"],approvals:["☑","Ruxsatlar"],notifications:["♧","Bildirishnomalar"],workers:["♙","Xodimlar"],settings:["⚙","Sozlamalar"]};
const access={director:["finance","bank","debts","plans","warehouse","supply","payroll","requests","approvals","notifications","workers","settings"],accountant:["overview","finance","bank","debts","plans","warehouse","supply","payroll","permissions","requests","notifications","settings"],supplier:["overview","supply","permissions","requests","settings"],warehouseman:["overview","warehouse","low","empty","supply","permissions","requests","settings"],treasurer:["bank","debts","plans","payroll","permissions"]};
let role="director",page="finance",read=new Set(),sortAscending=true;
const money=n=>new Intl.NumberFormat("uz-UZ",{maximumFractionDigits:2}).format(n)+" UZS";
const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const planSeed=[["Ijara to‘lovi","Ofis xarajatlari",82000000,0,"2027-02-09"],["Material xaridi","Qurilish",32000000,12000000,"2026-12-20"],["Transport xizmati","Logistika",4500000,0,"2026-12-13"]];
const supplies=[["S-001","Namuna Qurilish","Sement",1500,"kg","Ali Namuna","Tasdiqlanmagan"],["S-002","Demo Metall","Armatura",800,"kg","Vali Namuna","Tasdiqlangan"],["S-003","Namuna Market","Bo‘yoq",120,"litr","Ali Namuna","Tasdiqlanmagan"]];
const stock=[["Sement",1500,"kg",500],["Armatura",80,"kg",100],["Bo‘yoq",0,"litr",20],["Kabel",300,"metr",50],["G‘isht",60,"dona",100]];
const employees=[["Ali Namuna","Muhandis",10000000,1000000],["Vali Demo","Usta",8000000,500000],["Malika Namuna","Hisobchi",9000000,0]];
let plans=planSeed.map(r=>[...r]);
let operations=[["2026-12-14","Boshlang‘ich tushum","income",50000000,"cash"],["2026-12-14","Material to‘lovi","expense",12000000,"transfer"],["2026-12-15","Xizmat tushumi","income",8000000,"transfer"],["2026-12-15","Transport xarajati","expense",2000000,"cash"],["2026-12-15","O‘zaro hisob","income",1500000,"other"]];
const initialOperations=operations.map(row=>[...row]);
const $=s=>document.querySelector(s);
function toast(text){$("#toast").textContent=text;$("#toast").style.display="block";setTimeout(()=>$("#toast").style.display="none",3200)}
function modal(title,html){$("#modal-title").textContent=title;$("#modal-body").innerHTML=html;$("#modal").showModal()}
function card(title,value,extra="",gold=false){return '<article class="card '+(gold?"gold":"")+'"><span class="muted">'+title+'</span><div class="amount">'+value+'</div>'+extra+'</article>'}
function table(headers,rows){return '<div class="table-wrap"><table><thead><tr>'+headers.map(x=>'<th>'+x+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>'}
function button(label,action,id="",primary=false){return '<button class="'+(primary?"primary":"")+'" data-action="'+action+'" data-id="'+escapeHtml(id)+'">'+label+'</button>'}
function form(fields,label="Saqlash"){return '<form id="demo-form">'+fields.map(([label,name,type="text",value=""])=>'<label>'+label+(type==="select"?'<select name="'+name+'">'+value.map(v=>'<option>'+v+'</option>').join("")+'</select>':'<input name="'+name+'" type="'+type+'" value="'+escapeHtml(value)+'" required>')+'</label>').join("")+'<p class="muted">Namoyish ma’lumotlari ushbu oynada vaqtincha saqlanadi.</p><button class="primary">'+label+'</button></form>'}
function submit(handler){$("#demo-form").onsubmit=e=>{e.preventDefault();handler(new FormData(e.target));$("#modal").close();render()}}
function filters(){return '<div class="filters"><input type="search" id="search" placeholder="Nomi, mahsulot yoki izoh bo‘yicha qidirish" aria-label="Qidirish"><label>Qachondan <input type="date" id="from"></label><label>Qachongacha <input type="date" id="to"></label>'+button("Saralash ↕","sort")+'</div>'}
function render(){
 if(!access[role].includes(page))page=access[role][0];
 $("#role").value=role;$("#breadcrumb").textContent=pages[page][1];
 $("nav").innerHTML=access[role].map(key=>'<a href="#'+key+'" class="'+(key===page?"active":"")+'"><span>'+pages[key][0]+'</span>'+pages[key][1]+(["permissions","requests","supply","plans","approvals","low","empty"].includes(key)?'<b>'+(key==="permissions"?3-read.size:key==="empty"?1:2)+'</b>':"")+'</a>').join("");
 const readOnly=role==="director"||role==="accountant"&&page==="bank";
 let html='<div class="heading"><div><h1>'+pages[page][1]+'</h1><p class="intro">'+names[role]+' paneli · Namoyish ma’lumotlari</p></div><div class="actions">'+button("Jadval eksporti (CSV)","export")+'</div></div>';
 if(page==="overview")html+='<div class="cards">'+card("Ko‘rib chiqilishi kerak","4")+card("Bugungi faoliyat","12")+card("Yangi ruxsatnomalar","3", "",true)+'</div><div class="card"><h2>'+names[role]+' imkoniyatlari</h2><ul class="feature-list">'+access[role].map(k=>'<li><a href="#'+k+'">'+pages[k][1]+'</a></li>').join("")+'</ul></div>';
 else if(page==="finance"||page==="bank"){
 const bank=page==="bank";const ops=operations.filter(o=>!bank||o[4]==="transfer");
 const net=method=>operations.filter(o=>o[4]===method).reduce((a,o)=>a+(o[2]==="income"?o[3]:-o[3]),0);
 html+='<div class="cards">'+(bank?card("Bank o‘tkazmasi",money(net("transfer"))):card("Naqd",money(net("cash")))+card("Bank o‘tkazmasi",money(net("transfer")))+card("Kassa",money(net("cash")+net("transfer")),"Naqd + bank",true)+card("Boshqa",money(net("other")),button("Operatsiyalarni ko‘rish","other")))+'</div>';
 if(!readOnly)html+='<div class="actions">'+button("Kirim qo‘shish","income","",true)+button("Chiqim qo‘shish","expense")+'</div>';
 html+=filters()+table(["Sana","Nomi","Kirim","Chiqim","To‘lov usuli","Amallar"],ops.map((o,i)=>[o[0],escapeHtml(o[1]),o[2]==="income"?money(o[3]):"—",o[2]==="expense"?money(o[3]):"—",{cash:"Naqd",transfer:"Bank o‘tkazmasi",other:"Boshqa"}[o[4]],readOnly?"Ko‘rish":button("Tahrirlash","permission","Operatsiya")+button("O‘chirish","permission","Operatsiya")]));
 }else if(page==="plans"){
 html+='<div class="cards">'+card("Jami to‘lanishi kerak",money(plans.reduce((a,p)=>a+p[2]-p[3],0)),"",true)+card("Muddati o‘tgan","1")+card("3 kun ichidagi to‘lovlar","2")+'</div><div class="actions">'+(role!=="treasurer"?button("Toifa qo‘shish","category")+button("To‘lov qo‘shish","plan","",true):"")+'</div>'+filters()+table(["Maqsad","Toifa","Jami","To‘langan","Qoldiq","Muddat","Amallar"],plans.map((p,i)=>[escapeHtml(p[0]),escapeHtml(p[1]),money(p[2]),money(p[3]),'<span class="balance">'+money(p[2]-p[3])+'</span>',p[4],button("Ko‘rish","planDetail",i)+(role==="accountant"||role==="treasurer"?button("To‘lov qilish","payPlan",i,true):"")]));
 }else if(page==="debts"){
 html+=(role!=="treasurer"?'<div class="cards">'+card("Umumiy qarz summasi",money(57000000),"",true)+'</div>':"")+filters()+table(["Kreditor",...(role==="treasurer"?[]:["Qarz summasi","To‘langan","Qoldiq"]),"Amallar"],["Namuna Qurilish","Demo Xizmat","Namuna Savdo"].map((n,i)=>[n,...(role==="treasurer"?[]:[money(25000000),money(6000000),'<span class="balance">'+money(19000000)+'</span>']),button(role==="director"?"Ko‘rish":"To‘lov qilish",role==="director"?"requestDetail":"debt",i)]));
 }else if(["warehouse","low","empty"].includes(page)){
 const items=stock.filter(s=>page==="low"?s[1]>0&&s[1]<=s[3]:page==="empty"?s[1]===0:true);
 html+='<div class="cards">'+card("Mahsulot turlari",stock.length)+card("Kam qolgan","2")+card("Tugagan","1")+'</div>'+(role==="warehouseman"?'<div class="actions">'+button("Mahsulot qo‘shish","product","",true)+button("Kirim","stockIn")+button("Chiqim","stockOut")+'</div>':"")+filters()+table(["Mahsulot","Mavjud miqdor","O‘lchov birligi","Minimal limit","Holat","Amallar"],items.map(s=>[s[0],s[1],s[2],s[3],'<span class="badge '+(s[1]===0?"red":s[1]>s[3]?"green":"")+'">'+(s[1]===0?"Tugagan":s[1]<=s[3]?"Kam qolgan":"Mavjud")+'</span>',button(role==="director"?"Limitni belgilash":"Harakatlar","stockDetail",s[0])]));
 }else if(page==="supply"){
 html+=(role==="supplier"?'<div class="actions">'+button("Sotuvchi qo‘shish","seller")+button("Kirim qo‘shish","supply","",true)+'</div>':"")+filters()+table(["Raqam","Sotuvchi","Mahsulot","Miqdor","Birlik","Omborchi","Holat","Amallar"],supplies.map((s,i)=>[...s.slice(0,6),'<span class="badge">'+s[6]+'</span>',role==="warehouseman"&&s[6]==="Tasdiqlanmagan"?button("Tasdiqlash","confirmSupply",i,true):button("Ko‘rish","supplyDetail",i)]));
 }else if(page==="payroll"){
 html+='<label>Oy <input type="month" value="2026-12"></label><div class="actions">'+(role==="accountant"?button("Xodim qo‘shish","worker","",true):"")+'</div>'+filters()+table(["To‘liq ism","Lavozim","Holat","Amallar"],employees.map((e,i)=>[e[0],e[1],'<span class="badge green">Faol</span>',button(role==="treasurer"?"Oylik to‘lash":"Ko‘rish","salary",i)]));
 }else if(page==="permissions"){
 html+='<div class="notice">Har bir ruxsatnomani alohida o‘qilgan deb belgilang.</div>'+["Material xaridini tahrirlash","Transport operatsiyasini o‘chirish","Xodim ma’lumotini tahrirlash"].map((n,i)=>'<article class="card"><h2>'+n+'</h2><p class="muted">Direktor tomonidan berilgan · 15-dekabr 2026</p><p>Sabab: namunaviy ma’lumotni to‘g‘rilash</p><div class="actions"><span class="badge green">Ruxsat berilgan</span>'+button("Yozuvni ochish","permissionRecord",i)+(read.has(i)?'<span class="muted">O‘qilgan</span>':button("O‘qilgan deb belgilash","read",i))+'</div></article>').join("");
 }else if(page==="requests"||page==="approvals"){
 html+=(role==="warehouseman"?button("Zayafka qo‘shish","request","",true):"")+filters()+table(["Mahsulot / operatsiya","Miqdor","Yaratgan","Holat","Amallar"],["Sement","Armatura","Bo‘yoq"].map((n,i)=>[page==="approvals"?n+" tahrirlash":n,(i+1)*100+" kg","Ali Namuna",'<span class="badge">Kutilmoqda</span>',role==="director"?button("Ruxsat berish","approve")+button("Rad etish","reject"):role==="supplier"?button("Yetkazib berish","supply"):button("Ko‘rish","requestDetail")]));
 }else if(page==="workers"){
 html+=button("Xodim qo‘shish","worker","",true)+filters()+table(["To‘liq ism","Lavozim","Holat","Amallar"],employees.map(e=>[e[0],e[1],'<span class="badge green">Faol</span>',button("Tahrirlash","worker")+button("Bloklash","block")]));
 }else if(page==="notifications")html+=["Yangi ta’minot tasdiqlanishni kutmoqda","Rejalashtirilgan to‘lov muddati yaqinlashdi","Tahrirlash uchun yangi so‘rov"].map(n=>'<article class="card"><h2>'+n+'</h2><p class="muted">Bugun · Namoyish hodisasi</p></article>').join("");
 else html+='<div class="card"><h2>Profil va sozlamalar</h2><p>'+names[role]+' · demo@example.test</p>'+button("Profilni tahrirlash","profile")+button("Parolni yangilash","password")+'</div>';
 $("#content").innerHTML=html;
 if($("#search"))$("#search").oninput=e=>document.querySelectorAll("tbody tr").forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
 document.body.classList.remove("menu-open");$("#menu").setAttribute("aria-expanded","false");
}
document.addEventListener("click",e=>{
 const target=e.target.closest("[data-action]");if(!target)return;
 const action=target.dataset.action,id=target.dataset.id;
 if(action==="read"){read.add(Number(id));render();return}
 if(action==="sort"){const body=$("tbody");if(body){[...body.rows].sort((a,b)=>(sortAscending?1:-1)*a.textContent.localeCompare(b.textContent)).forEach(r=>body.append(r));sortAscending=!sortAscending}return}
 if(action==="export"){const rows=[...document.querySelectorAll("table tr")].filter(r=>!r.hidden);if(!rows.length){toast("Eksport namunasi uchun jadval sahifasini oching");return}const content="\ufeff"+rows.map(r=>[...r.cells].slice(0,-1).map(c=>'"'+c.textContent.replace(/"/g,'""')+'"').join(",")).join("\r\n");const url=URL.createObjectURL(new Blob([content],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="demo-"+page+".csv";a.click();URL.revokeObjectURL(url);toast("Namuna jadvali CSV formatida yuklandi");return}
 if(action==="payPlan"){const p=plans[id];if(p[3]>=p[2]){toast("To‘lov yakunlangan");return}modal("To‘lov qilish",'<p>Qoldiq <strong class="balance">'+money(p[2]-p[3])+'</strong></p>'+form([["Summa (UZS)","amount","number"],["To‘lov usuli","method","select",role==="treasurer"?["Bank o‘tkazmasi"]:["Naqd","Bank o‘tkazmasi","Boshqa"]],["To‘lov sanasi","date","date","2026-12-15"],["Izoh","note"]],"To‘lov qilish"));$("#demo-form [name=note]").required=false;$("#demo-form [name=amount]").min="0.01";$("#demo-form [name=amount]").step="0.01";$("#demo-form [name=amount]").max=p[2]-p[3];submit(data=>{const n=Number(data.get("amount"));if(n<=0||n>p[2]-p[3])return;p[3]+=n;operations.push([data.get("date"),p[0],"expense",n,data.get("method")==="Naqd"?"cash":data.get("method")==="Boshqa"?"other":"transfer"]);toast("Namuna to‘lovi qo‘shildi")});return}
 if(action==="planDetail"){const p=plans[id];modal(p[0],'<dl><dt>Toifa</dt><dd>'+escapeHtml(p[1])+'</dd><dt>Jami</dt><dd>'+money(p[2])+'</dd><dt>To‘langan</dt><dd>'+money(p[3])+'</dd><dt>Qoldiq</dt><dd class="balance">'+money(p[2]-p[3])+'</dd></dl><div class="actions">'+(role==="accountant"||role==="treasurer"?button("To‘lov qilish","payPlan",id,true)+button("Tahrirlash","permission",p[0])+button("O‘chirish","permission",p[0]):"")+'</div>');return}
 if(action==="salary"){const employee=employees[id];if(role==="treasurer"){modal(employee[0],'<p>Bank orqali oylik to‘lovi</p><p>To‘lash qoldi <strong>'+money(employee[2]-employee[3])+'</strong></p>'+button("Oylik to‘lash","salaryPay",id,true));return}modal(employee[0],(role==="accountant"?form([["Oylik maosh (UZS)","salary","number",employee[2]],["Ish kunlari","days","number",26]],"Saqlash"):"")+'<p>Kunlik maosh · '+money(employee[2]/26)+'</p><div class="calendar">'+Array.from({length:31},(_,i)=>'<div class="day '+(i%8===0?"absent":i%5===0?"late":"")+'">'+(i+1)+'<br>'+(role==="accountant"?'<select aria-label="'+(i+1)+'-kun"><option>100%</option><option>75%</option><option>50%</option><option>0%</option></select>':i%8===0?"0%":i%5===0?"75%":"100%")+'</div>').join("")+'</div><p>Avans · '+money(employee[3])+'</p>'+(role==="accountant"?button("Avans berish","advance",id):""));if($("#demo-form"))submit(data=>{employee[2]=Number(data.get("salary"));toast("Namuna maoshi saqlandi")});return}
 if(action==="salaryPay"){toast("Namuna bank to‘lovi ko‘rsatildi");$("#modal").close();return}
 if(action==="confirmSupply"){supplies[id][6]="Tasdiqlangan";toast("Namuna yuk tasdiqlandi");render();return}
 if(action==="supplyDetail"){const s=supplies[id];modal(s[0],'<dl>'+["Sotuvchi","Mahsulot","Miqdor","Birlik","Omborchi","Holat"].map((label,i)=>'<dt>'+label+'</dt><dd>'+escapeHtml(s[i+1])+'</dd>').join("")+'</dl>'+(role==="supplier"?button("Tahrirlash","permission",s[0])+button("O‘chirish","permission",s[0]):""));return}
 if(action==="permission"){modal("Direktordan ruxsat so‘rash",form([["Sabab va rejalashtirilgan o‘zgarish","reason"]],"So‘rov yuborish"));submit(()=>toast("Namuna so‘rovi direktorga yuborildi"));return}
 if(action==="other"){const rows=document.querySelectorAll("tbody tr");rows.forEach(r=>r.hidden=!r.textContent.includes("Boshqa"));return}
 if(action==="approve"||action==="reject"||action==="block"){target.textContent=action==="approve"?"Ruxsat berildi":action==="reject"?"Rad etildi":"Bloklangan";target.disabled=true;toast("Namuna holati yangilandi");return}
 const forms={
 income:[["Nomi","name"],["Summa (UZS)","amount","number"],["To‘lov usuli","method","select",page==="bank"?["Bank o‘tkazmasi"]:["Naqd","Bank o‘tkazmasi","Boshqa"]]],
 expense:[["Nomi","name"],["Summa (UZS)","amount","number"],["To‘lov usuli","method","select",page==="bank"?["Bank o‘tkazmasi"]:["Naqd","Bank o‘tkazmasi","Boshqa"]]],
 plan:[["Maqsad","purpose"],["Toifa","category"],["Summa (UZS)","amount","number"],["Qachondan","start","date"],["Qachongacha","end","date"],["To‘lov usuli","method","select",["Naqd","Bank o‘tkazmasi","Boshqa"]]],
 supply:[["Sotuvchi","seller"],["Mahsulot","product"],["Haqiqiy miqdor","quantity","number"],["Birlik","unit","select",["kg","litr","metr","dona"]],["Registratsiya raqami","registration"],["Omborchi","recipient","select",["Ali Namuna","Vali Namuna"]]],
 product:[["Mahsulot","product"],["Miqdor","quantity","number"],["Birlik","unit","select",["kg","litr","metr","dona"]]],
 worker:[["To‘liq ism","name"],["Lavozim","position"],["Ish boshlanishi","start","date"]],
 request:[["Mahsulot","product"],["Miqdor","quantity","number"],["Birlik","unit","select",["kg","litr","metr","dona"]],["Izoh","note"]],
 debt:[["Summa (UZS)","amount","number"],["Sana","date","date"],["To‘lov usuli","method","select",role==="treasurer"?["Bank o‘tkazmasi"]:["Naqd","Bank o‘tkazmasi","Boshqa"]],["Izoh","note"]],
 stockIn:[["Mahsulot","product"],["Miqdor","quantity","number"],["Izoh","note"]],
 stockOut:[["Mahsulot","product"],["Miqdor","quantity","number"],["Izoh","note"]],
 category:[["Toifa nomi","name"]],seller:[["Sotuvchi nomi","name"]],advance:[["Avans summasi (UZS)","amount","number"]],
 profile:[["To‘liq ism","name"]],password:[["Yangi parol","password","password"]]
 };
 if(forms[action]){modal(target.textContent,form(forms[action]));if(action==="supply")$("#demo-form").insertAdjacentHTML("afterbegin",'<label>Nakladnoy (ixtiyoriy)<input type="file" accept="image/*"></label>');submit(data=>{if(action==="plan")plans.push([data.get("purpose"),data.get("category"),Number(data.get("amount")),0,data.get("end")]);if(action==="income"||action==="expense")operations.push(["2026-12-15",data.get("name"),action,Number(data.get("amount")),data.get("method")==="Naqd"?"cash":data.get("method")==="Boshqa"?"other":"transfer"]);toast("Namuna ma’lumotlari saqlandi")});return}
 modal("Namuna tafsilotlari",'<p>Bu sahifa '+names[role]+' uchun '+pages[page][1].toLowerCase()+' jarayonini ko‘rsatadi.</p><dl><dt>Holat</dt><dd>Namoyish yozuvi</dd><dt>Sana</dt><dd>15-dekabr 2026</dd><dt>Izoh</dt><dd>Demo ma’lumotlari</dd></dl>');
});
$("#close").onclick=()=>$("#modal").close();
$("#role").onchange=e=>{role=e.target.value;page=access[role][0];history.replaceState(null,"","#"+page);render()};
$("#menu").onclick=()=>{document.body.classList.toggle("menu-open");$("#menu").setAttribute("aria-expanded",document.body.classList.contains("menu-open"))};
$("#reset").onclick=()=>{read.clear();plans=planSeed.map(r=>[...r]);operations=initialOperations.map(row=>[...row]);toast("Namoyish qayta boshlandi");render()};
window.addEventListener("hashchange",()=>{const next=location.hash.slice(1);if(access[role].includes(next)){page=next;render()}});
if(access[role].includes(location.hash.slice(1)))page=location.hash.slice(1);
render();
