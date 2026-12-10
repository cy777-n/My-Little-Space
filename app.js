const db=supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY),
$=x=>document.querySelector(x),$$=x=>[...document.querySelectorAll(x)],
esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
safeUrl=x=>{try{const u=new URL(String(x??""),location.href);return ["http:","https:"].includes(u.protocol)?u.href:""}catch{return""}};
function richText(value){
  const raw=String(value??""),re=/(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
  let out="",last=0,m;
  while((m=re.exec(raw))){
    let token=m[0],url=token,suffix="";
    const tail=token.match(/[.,!?;:，。！？；：、）)\]}】》」』]+$/u);
    if(tail){suffix=tail[0];url=token.slice(0,-suffix.length)}
    out+=esc(raw.slice(last,m.index)).replace(/\n/g,"<br>");
    const href=safeUrl(/^www\./i.test(url)?`https://${url}`:url);
    out+=href?`<a class="rich-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(suffix)}`:esc(token);
    last=m.index+token.length;
  }
  return out+esc(raw.slice(last)).replace(/\n/g,"<br>");
}

const cats={
  food:["日式","韓式","義式","咖啡廳","餐酒館","其他"],
  wishlist:["台灣","日本","其他"],
  watchlist:["韓劇","陸劇","電影","其他"]
};
const ATTACH_BUCKET="attachments";
let view="home",cat=null,editing=null,rows=[],register=false,attachmentsByItem={},groups=[],selectedScope="private",selectedGroupId=null,starredGroups=[],customCats={},groupOrder=[],currentUserId=null,folderViewId=null,wishlistFolders=[],saving=false,batchObjectUrls=[],batchEntries=[],pendingSave=null;
let areaOrder=[];

$("#switch").onclick=()=>{
  register=!register;
  $("#resendVerification").classList.add("hidden");
  $("#login button").textContent=register?"註冊":"登入";
  $("#switch").textContent=register?"已經有帳號？登入":"還沒有帳號？註冊";
  $("#hint").textContent=register?"建立帳號後就可以保存你的資料。":"登入後就可以保存你的資料。"
};
$("#login").onsubmit=async e=>{
  e.preventDefault();
  const email=$("#email").value.trim(),password=$("#pw").value;
  const r=register?await db.auth.signUp({email,password}):await db.auth.signInWithPassword({email,password});
  if(r.error){
    const msg=r.error.message||"操作失敗，請稍後再試。";
    $("#msg").textContent=msg.includes("Invalid login credentials")?"信箱或密碼不正確，請確認後再試。":msg.includes("Email not confirmed")?"這個信箱尚未完成驗證，請先收取驗證信，或使用下方按鈕重新寄送。":msg;
    $("#resendVerification").classList.toggle("hidden",!msg.includes("Email not confirmed"));
  }else{
    const pending=register&&!r.data.session;
    $("#msg").textContent=pending?"註冊成功！請到信箱收取驗證信，完成驗證後再登入。":"";
    $("#resendVerification").classList.toggle("hidden",!pending);
  }
};
$("#resendVerification").onclick=async()=>{
  const email=$("#email").value.trim();
  if(!email){$("#msg").textContent="請先輸入註冊時使用的 Email。";return}
  const b=$("#resendVerification");b.disabled=true;b.textContent="寄送中…";
  const {error}=await db.auth.resend({type:"signup",email});
  $("#msg").textContent=error?`重新寄送失敗：${error.message}`:"已提出重新寄送要求。請檢查收件匣、垃圾郵件及促銷郵件匣。";
  b.disabled=false;b.textContent="重新寄送驗證信";
};
$("#logout").onclick=()=>db.auth.signOut();
$$('[data-view]').forEach(b=>b.onclick=()=>openView(b.dataset.view));
$("#back").onclick=home;
$("#add").onclick=chooser;
$("#add2").onclick=()=>openForm(view);
$("#addFolder").onclick=createWishlistFolder;
$("#batchAdd").onclick=()=>{if(localStorage.getItem("myLittleSpaceImageConsent")!=="yes"){const ok=confirm("圖片附件權限\n\n是否同意在你主動選擇照片後使用這些圖片？網站不會自行讀取整個相簿。");if(!ok)return;localStorage.setItem("myLittleSpaceImageConsent","yes")}const input=$("#batchImages");input.value="";input.click()};
$("#batchImages").onchange=e=>{const files=[...e.target.files||[]].filter(f=>f.type.startsWith("image/"));if(files.length)openBatchForm(files)};
$("#scopePicker").onchange=e=>selectScope(e.target.value);
$("#close").onclick=close;
$("#closePhoto").onclick=closePhoto;
$("#photoViewer").querySelector(".photo-shade").onclick=closePhoto;
document.addEventListener("keydown",e=>{if(e.key==="Escape")closePhoto()});

function home(){$("#home").classList.remove("hidden");$("#list").classList.add("hidden");view="home";folderViewId=null;$("#addFolder")?.classList.add("hidden");$("#batchAdd")?.classList.add("hidden");renderScopePicker();wireAreaOrder()}
const areaDefs=[{id:"food",label:"🍽️ 食物"},{id:"wishlist",label:"🛍️ 購物"},{id:"watchlist",label:"🎬 影劇"},{id:"todo",label:"🧩 生活管理"},{id:"memo",label:"📝 備忘錄"},{id:"trip",label:"🧳 行程"}];
function areaOrderKey(){return `myLittleSpace:areaOrder:${currentUserId||"guest"}`}
function orderedAreas(){try{areaOrder=JSON.parse(localStorage.getItem(areaOrderKey())||"[]")}catch{areaOrder=[]}return [...areaDefs].sort((a,b)=>{const x=areaOrder.indexOf(a.id),y=areaOrder.indexOf(b.id);return (x<0?999:x)-(y<0?999:y)})}
function wireAreaOrder(){const tiles=$("#home .tiles");if(!tiles)return;const map=new Map([...tiles.querySelectorAll("[data-view]")].map(x=>[x.dataset.view,x]));const ordered=orderedAreas();tiles.innerHTML=ordered.map(x=>map.get(x.id)?.outerHTML||"").join("");let dragged=null;tiles.querySelectorAll("[data-view]").forEach(el=>{el.onclick=()=>openView(el.dataset.view);el.draggable=true;el.classList.add("area-sortable");el.ondragstart=e=>{dragged=el.dataset.view;e.dataTransfer.setData("text/plain",dragged);el.classList.add("dragging")};el.ondragend=()=>el.classList.remove("dragging");el.ondragover=e=>e.preventDefault();el.ondrop=e=>{e.preventDefault();const from=e.dataTransfer.getData("text/plain"),to=el.dataset.view;if(!from||from===to)return;const ids=[...tiles.querySelectorAll("[data-view]")].map(x=>x.dataset.view),a=ids.indexOf(from),b=ids.indexOf(to);ids.splice(a,1);ids.splice(b,0,from);localStorage.setItem(areaOrderKey(),JSON.stringify(ids));db.auth.updateUser({data:{area_order:ids}}).then(r=>{if(r.error)console.warn("Unable to sync area order",r.error)});wireAreaOrder()}})}

function lastCategoryStorageKey(area){
  const scope=selectedScope==="group"&&selectedGroupId?`group:${selectedGroupId}`:`user:${currentUserId||""}`;
  return `myLittleSpace:lastCategory:${scope}:${area}`;
}
function rememberLastCategory(area,label){
  if(!area||area==="memo"||!label)return;
  try{localStorage.setItem(lastCategoryStorageKey(area),label)}catch(err){console.warn("Unable to remember last category",err)}
}
function getLastCategory(area){
  try{return localStorage.getItem(lastCategoryStorageKey(area))||null}catch{return null}
}
function openView(v){
  view=v;folderViewId=null;
  cat=(v==="memo"||v==="trip")?null:(getLastCategory(v)|| (v==="todo"?"提醒事項":cats[v][0]));
  $("#home").classList.add("hidden");
  $("#list").classList.remove("hidden");
  $("#title").textContent=areaTitle(v);
  $("#share").classList.add("hidden");
  $("#addFolder")?.classList.remove("hidden");
  if($("#addFolder"))$("#addFolder").textContent="＋ 資料夾";
  $("#batchAdd")?.classList.remove("hidden");
  renderCats();
  load()
}
function catArea(){return view==="todo"?"todo":view==="memo"?"memo":view}
function catColumn(){return view==="todo"?"event_type":view==="wishlist"?"country":"category"}
function categoryScopeKey(){return selectedScope==="group"&&selectedGroupId?`group:${selectedGroupId}`:`user:${currentUserId||""}`}
function customCategoryList(){return customCats[categoryScopeKey()]?.[catArea()]||[]}
function allCategories(){return view==="memo"?[]:customCategoryList()}
function defaultCategoriesForArea(area){return area==="todo"?["提醒事項","行程"]:area==="memo"?[]:(cats[area]||[])}
function renderCats(){
  if(view==="memo"||view==="trip"){ $("#cats").innerHTML=""; return; }
  const list=allCategories();
  $("#cats").innerHTML=list.map(c=>`<div class="cat-wrap"><button class="${c===cat?"active":""}" data-cat="${esc(c)}">${esc(c)}</button><button type="button" class="cat-remove" data-remove-cat="${esc(c)}" title="刪除分類" aria-label="刪除分類 ${esc(c)}">×</button></div>`).join("")+`<button type="button" class="cat-add" id="addCategory">＋ 類別</button>`;
  $$('[data-cat]').forEach(b=>b.onclick=()=>{cat=b.dataset.cat;rememberLastCategory(view,cat);folderViewId=null;renderCats();load()});
  $$('[data-remove-cat]').forEach(b=>b.onclick=()=>removeCustomCategory(b.dataset.removeCat));
  $("#addCategory").onclick=addCustomCategory;
  enableCategoryDrag();
}
function filterColumn(){return catColumn()}
async function loadCategories(){
  const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u)return;
  currentUserId=u.id; const scopeKey=categoryScopeKey();
  let q=db.from("space_categories").select("id,area,label,sort_order,user_id,share_group_id");
  let iq=db.from("space_category_scopes").select("area,defaults_migrated,defaults_restored_v27");
  if(selectedScope==="group"&&selectedGroupId){q=q.eq("share_group_id",selectedGroupId);iq=iq.eq("share_group_id",selectedGroupId)}else{q=q.eq("user_id",u.id).is("share_group_id",null);iq=iq.eq("user_id",u.id).is("share_group_id",null)}
  const [r,ir]=await Promise.all([q.order("sort_order",{ascending:true}),iq]);
  if(r.error){console.error(r.error);return}
  if(ir.error){console.error(ir.error);return}
  customCats[scopeKey]={}; const existing=(r.data||[]).filter(x=>!(x.area==="memo"&&x.label==="全部")), initialized=new Set((ir.data||[]).map(x=>x.area));
  for(const area of ["food","wishlist","watchlist","todo"]){
    let areaRows=existing.filter(x=>x.area===area).sort((a,b)=>a.sort_order-b.sort_order);
    let ownerId=u.id,groupId=null;
    if(selectedScope==="group"&&selectedGroupId){const g=groups.find(x=>x.id===selectedGroupId);if(!g)continue;groupId=selectedGroupId;ownerId=g.owner_id||u.id;}
    const scopeRow=(ir.data||[]).find(x=>x.area===area);
    if(!scopeRow){
      const defaults=defaultCategoriesForArea(area);
      const present=new Set(areaRows.map(x=>x.label));
      const missing=defaults.filter(x=>!present.has(x));
      if(missing.length){const payload=missing.map((label,i)=>({user_id:selectedScope==="private"?u.id:ownerId,share_group_id:groupId,area,label,sort_order:areaRows.length+i}));const ins=await db.from("space_categories").insert(payload);if(ins.error){console.error(ins.error);continue}areaRows=areaRows.concat(payload)}
      const marker={user_id:selectedScope==="private"?u.id:ownerId,share_group_id:groupId,area,defaults_migrated:true,defaults_restored_v27:true};
      const mi=await db.from("space_category_scopes").insert(marker);if(mi.error){console.error(mi.error)}
    } else if(scopeRow.defaults_restored_v27!==true){
      // v27 one-time repair: restore any original built-in categories that
      // disappeared in v25/v26. After this repair, built-ins are ordinary
      // user-managed categories and can be deleted/reordered permanently.
      const defaults=defaultCategoriesForArea(area);
      const present=new Set(areaRows.map(x=>x.label));
      const missing=defaults.filter(x=>!present.has(x));
      if(missing.length){
        const payload=missing.map((label,i)=>({user_id:selectedScope==="private"?u.id:ownerId,share_group_id:groupId,area,label,sort_order:areaRows.length+i}));
        const ins=await db.from("space_categories").insert(payload);
        if(ins.error){console.error(ins.error);continue}
        areaRows=areaRows.concat(payload);
      }
      // Put the restored built-ins back in their original order, followed by
      // any user-created categories that already existed.
      const byLabel=new Map(areaRows.map(x=>[x.label,x]));
      const desired=[...defaults.filter(x=>byLabel.has(x)),...areaRows.filter(x=>!defaults.includes(x.label)).sort((a,b)=>a.sort_order-b.sort_order).map(x=>x.label)];
      const normalized=desired.map(x=>typeof x==="string"?byLabel.get(x):x);
      for(let i=0;i<normalized.length;i++){const row=normalized[i];let uq=db.from("space_categories").update({sort_order:i}).eq("id",row.id);const ur=await uq;if(ur.error){console.error(ur.error);break}}
      areaRows=normalized;
      let mq=db.from("space_category_scopes").update({defaults_migrated:true,defaults_restored_v27:true}).eq("area",area);
      if(selectedScope==="group"&&selectedGroupId)mq=mq.eq("share_group_id",selectedGroupId);else mq=mq.eq("user_id",u.id).is("share_group_id",null);
      const mr=await mq;if(mr.error)console.error(mr.error);
    }
    customCats[scopeKey][area]=areaRows.sort((a,b)=>a.sort_order-b.sort_order).map(x=>x.label);
  }
}
async function addCustomCategory(){
  const label=prompt("新增分類名稱");if(label===null)return;
  const clean=label.trim().slice(0,30);if(!clean)return;
  if(allCategories().includes(clean)){alert("這個分類已經存在。");return}
  const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u)return;
  let ownerId=u.id,groupId=null;
  if(selectedScope==="group"&&selectedGroupId){const g=groups.find(x=>x.id===selectedGroupId);if(!g){alert("找不到群組");return}groupId=selectedGroupId;ownerId=g.owner_id||u.id;}
  const r=await db.from("space_categories").insert({user_id:selectedScope==="private"?u.id:ownerId,share_group_id:groupId,area:catArea(),label:clean,sort_order:allCategories().length}).select().single();
  if(r.error){alert(r.error.message);return} await loadCategories();cat=clean;rememberLastCategory(view,cat);renderCats();load();
}
async function removeCustomCategory(label){
  if(!await askDeleteConfirm(`確定要刪除「${label}」嗎？\n\n這個分類會從選單移除，已存在的資料不會被刪除。`))return;
  let q=db.from("space_categories").delete().eq("area",catArea()).eq("label",label);
  if(selectedScope==="group"&&selectedGroupId)q=q.eq("share_group_id",selectedGroupId);else{const {data:uData}=await db.auth.getUser();q=q.eq("user_id",uData.user.id).is("share_group_id",null)}
  const r=await q;if(r.error){alert(r.error.message);return} await loadCategories();cat=allCategories()[0]||"";rememberLastCategory(view,cat);renderCats();load();
}
async function reorderCustomCategories(labels){
  const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u)return;
  for(let i=0;i<labels.length;i++){let q=db.from("space_categories").update({sort_order:i}).eq("area",catArea()).eq("label",labels[i]);if(selectedScope==="group"&&selectedGroupId)q=q.eq("share_group_id",selectedGroupId);else q=q.eq("user_id",u.id).is("share_group_id",null);const r=await q;if(r.error){alert(r.error.message);return}}
  await loadCategories();renderCats();
}
function enableCategoryDrag(){
  const wrap=$("#cats");if(!wrap)return;
  $$(".cat-wrap",wrap).forEach(w=>{w.draggable=true;w.ondragstart=e=>{e.dataTransfer.setData("text/plain",w.querySelector("[data-cat]").dataset.cat);w.classList.add("dragging")};w.ondragend=()=>w.classList.remove("dragging");w.ondragover=e=>e.preventDefault();w.ondrop=e=>{e.preventDefault();const from=e.dataTransfer.getData("text/plain"),to=w.querySelector("[data-cat]")?.dataset.cat;if(!from||!to||from===to)return;const arr=[...allCategories()],a=arr.indexOf(from),b=arr.indexOf(to);if(a<0||b<0)return;arr.splice(a,1);arr.splice(b,0,from);reorderCustomCategories(arr)};});
}
async function load(){
  const requestedView=view, requestedScope=selectedScope, requestedGroup=selectedGroupId, requestedCat=cat;
  const table=view==="todo"?"todos":view==="memo"?"memos":view==="trip"?"itineraries":view;
  const {data:uData}=await db.auth.getUser(),u=uData.user;
  if(!u)return;
  await loadGroups();
  if(requestedView!==view||requestedScope!==selectedScope||requestedGroup!==selectedGroupId)return;
  renderScopePicker();
  await loadCategories();
  if(requestedView!==view||requestedScope!==selectedScope||requestedGroup!==selectedGroupId)return;
  if(view==="memo")cat=null;
  else if(!allCategories().includes(cat)){const remembered=getLastCategory(view);cat=remembered&&allCategories().includes(remembered)?remembered:(allCategories()[0]||"");}
  if(view!=="memo")rememberLastCategory(view,cat);
  renderCats();
  let q=db.from(table).select("*");
  if(selectedScope==="group"&&selectedGroupId)q=q.eq("share_group_id",selectedGroupId);
  else q=q.eq("user_id",u.id).is("share_group_id",null);
  if(view!=="memo"&&view!=="trip"&&cat)q=q.eq(filterColumn(),cat);
  if(folderViewId)q=q.eq("folder_id",folderViewId);else q=q.is("folder_id",null);
  const r=await q.order("sort_order",{ascending:true}).order("created_at",{ascending:false});
  if(r.error){console.error(r.error);$("#cards").innerHTML=`<p class="meta">${esc(r.error.message)}<br>如果是購物資料夾功能第一次使用，請先執行 v31 的 Supabase SQL。</p>`;return}
  if(requestedView!==view||requestedScope!==selectedScope||requestedGroup!==selectedGroupId)return;
  rows=r.data||[];
  if(rows.length&&new Set(rows.map(x=>Number(x.sort_order)||0)).size!==rows.length){
    for(let i=0;i<rows.length;i++){let oq=db.from(table).update({sort_order:i}).eq("id",rows[i].id);if(selectedScope==="private")oq=oq.is("share_group_id",null);else oq=oq.eq("share_group_id",selectedGroupId);const or=await oq;if(or.error){console.error(or.error);break}rows[i].sort_order=i}
  }
  attachmentsByItem={};
  if(rows.length){
    const ar=await db.from("attachments").select("*").eq("item_type",view).in("item_id",rows.map(x=>String(x.id)));
    if(!ar.error)(ar.data||[]).forEach(a=>(attachmentsByItem[String(a.item_id)]??=[]).push(a));
  }
  await loadWishlistFolders();
  const currentFolder=folderViewId?wishlistFolders.find(f=>String(f.id)===String(folderViewId)):null;
  if($("#addFolder"))$("#addFolder").textContent=view==="trip"?(folderViewId?"＋ 子專案／資料夾":"＋ 新增專案"):(folderViewId?"＋ 子資料夾":"＋ 資料夾");
  const visibleFolders=wishlistFolders.filter(f=>(f.parent_folder_id||null)===(folderViewId||null));
  const folderMarkup=visibleFolders.map(renderWishlistFolder).join("");
  const backMarkup=folderViewId?`<div class="folder-backbar"><button type="button" id="folderBack" class="gray">← 返回上一層</button><span>${view==="trip"?"🧳":"📁"} ${esc(currentFolder?.name||(view==="trip"?"行程專案":"資料夾"))}</span></div>`:"";
  $("#folderToolbar").innerHTML=backMarkup;
  let rowMarkup=rows.map(renderRow).join("");
  if(view==="trip"&&folderViewId&&currentFolder?.start_date&&currentFolder?.end_date){
    const byDate=new Map();rows.forEach(r=>{const d=r.trip_date||"未設定日期";if(!byDate.has(d))byDate.set(d,[]);byDate.get(d).push(r)});
    const days=[];const a=new Date(currentFolder.start_date+"T12:00:00"),b=new Date(currentFolder.end_date+"T12:00:00");let n=0;for(let d=new Date(a);d<=b&&n<500;d.setDate(d.getDate()+1),n++){const key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;const dayNo=Math.round((d-a)/86400000)+1;const dateRows=byDate.get(key)||[];days.push(`<section class="trip-day-section"><header class="trip-day-heading"><div><strong>${formatDate(key)}</strong><span>第 ${dayNo} 天</span></div><button type="button" class="gray" data-add-trip-date="${key}">＋ 新增行程</button></header><div class="trip-day-list">${dateRows.map(r=>renderTripCard(r,attachmentsHtml(r.id))).join("")||`<div class="trip-day-empty">這天還沒有安排行程</div>`}</div></section>`);byDate.delete(key)}
    if(byDate.size)days.push(`<section class="trip-day-section"><header class="trip-day-heading"><div><strong>其他日期</strong></div><button type="button" class="gray" data-add-trip-date="">＋ 新增行程</button></header><div class="trip-day-list">${[...byDate.values()].flat().map(r=>renderTripCard(r,attachmentsHtml(r.id))).join("")}</div></section>`);
    rowMarkup=days.join("");
  }
  $("#cards").innerHTML=folderMarkup+rowMarkup;$("#cards").classList.toggle("trip-project-board",view==="trip"&&!!folderViewId);
  $("#folderBack")?.addEventListener("click",()=>{folderViewId=currentFolder?.parent_folder_id||null;load()});
  $$(".edit").forEach(b=>b.onclick=()=>openForm(view,rows.find(x=>String(x.id)===String(b.dataset.id))));
  $$(".del").forEach(b=>b.onclick=()=>remove(b.dataset.id));
  $$('[data-check]').forEach(b=>b.onchange=async()=>{const rr=await db.from("todos").update({done:b.checked}).eq("id",b.dataset.check);if(rr.error)alert(rr.error.message);await load()});
  $$('[data-attachment-delete]').forEach(b=>b.onclick=()=>removeAttachment(b.dataset.attachmentDelete,b.dataset.path));
  $$('[data-photo-url]').forEach(b=>b.onclick=()=>openPhoto(b.dataset.photoUrl,b.dataset.photoName));
  wireWishlistDnD();$$(`[data-add-trip-date]`).forEach(b=>b.onclick=()=>{openTripBatch(b.dataset.addTripDate||"")});$$("[data-move-root]").forEach(b=>b.onclick=()=>moveWishlistItem(b.dataset.moveRoot,null));
}
async function loadWishlistFolders(){
  let q=db.from("wishlist_folders").select("id,name,note,color,parent_folder_id,sort_order,user_id,share_group_id,area,start_date,end_date").eq("area",view);
  if(selectedScope==="group"&&selectedGroupId)q=q.eq("share_group_id",selectedGroupId);
  else q=q.eq("user_id",currentUserId).is("share_group_id",null);
  if(cat)q=q.eq("category",cat);
  const r=await q.order("sort_order",{ascending:true}).order("created_at",{ascending:true});
  if(r.error){wishlistFolders=[];console.error(r.error);return}
  wishlistFolders=r.data||[];
}
function renderWishlistFolder(f){
  const isProject=view==="trip";
  return `<article class="card folder-card ${isProject?"trip-project-card":""} folder-tone-${esc(f.color||"lilac")}" draggable="true" data-folder-card="${esc(f.id)}"><button type="button" class="folder-open" data-open-folder="${esc(f.id)}"><span class="folder-icon">${isProject?"🧳":"📁"}</span><span class="folder-name">${esc(f.name)}</span>${isProject&&f.start_date&&f.end_date?`<span class="folder-note">${formatRange(f.start_date,f.end_date)}</span>`:""}${f.note?`<span class="folder-note">${richText(f.note)}</span>`:""}<span class="folder-subhint">${isProject?"開啟旅行專案 ›":"開啟資料夾 ›"}</span></button><div class="actions"><button type="button" class="folder-rename" data-rename-folder="${esc(f.id)}">✎ ${isProject?"編輯專案":"編輯"}</button><button type="button" class="del folder-delete" data-delete-folder="${esc(f.id)}">🗑 刪除</button></div></article>`;
}
async function createWishlistFolder(){
  openFolderForm();
}
async function renameWishlistFolder(id){
  const f=wishlistFolders.find(x=>x.id===id);if(!f)return;openFolderForm(f);
}
function openFolderForm(folder=null){
  const form=$("#form");
  $("#modal").classList.remove("hidden");
  const isProject=view==="trip";
  $("#mtitle").textContent=folder?(isProject?"編輯行程專案":"編輯資料夾"):(isProject?"新增行程專案":"新增資料夾");
  form.innerHTML=`<label>${isProject?"專案名稱":"資料夾名稱"}<input name="folder_name" maxlength="40" required value="${esc(folder?.name||"")}"></label>${isProject?`<div class="trip-project-dates"><label>出發日期<input name="project_start_date" type="date" required value="${esc(folder?.start_date||"")}"></label><label>結束日期<input name="project_end_date" type="date" required value="${esc(folder?.end_date||"")}"></label></div>`:`<label>資料夾顏色<select name="folder_color">${[["lilac","薰衣草紫"],["pink","柔霧粉"],["blue","天空藍"],["green","薄荷綠"],["peach","奶油橘"],["gray","霧灰"]].map(([v,l])=>`<option value="${v}" ${(folder?.color||"lilac")===v?"selected":""}>${l}</option>`).join("")}</select></label>`}<label>備註／地點<textarea name="folder_note" placeholder="可填寫備註或任意網址">${esc(folder?.note||"")}</textarea></label><div class="actions2"><button type="button" class="cancel" id="folderCancel">取消</button><button type="submit" class="save">${folder?"儲存修改":(isProject?"建立專案":"建立資料夾")}</button></div>`;
  $("#fmsg").textContent="";$("#folderCancel").onclick=close;
  form.onsubmit=async e=>{e.preventDefault();if(saving)return;const saveScope=selectedScope,saveGroupId=selectedGroupId;const fd=new FormData(form),name=String(fd.get("folder_name")||"").trim().slice(0,40),note=String(fd.get("folder_note")||"").trim(),color=String(fd.get("folder_color")||"lilac"),startDate=String(fd.get("project_start_date")||""),endDate=String(fd.get("project_end_date")||"");if(isProject&&(!startDate||!endDate||endDate<startDate)){ $("#fmsg").textContent="請設定有效的出發與結束日期。";return }if(!name){$("#fmsg").textContent="請先輸入資料夾名稱。";return}if(wishlistFolders.some(f=>f.name.toLowerCase()===name.toLowerCase()&&f.id!==folder?.id)){$("#fmsg").textContent="這個資料夾名稱已經存在。";return}saving=true;const btn=form.querySelector(".save");btn.disabled=true;btn.textContent="儲存中…";
    let result;
    if(folder){let q=db.from("wishlist_folders").update({name,note,color,...(isProject?{start_date:startDate,end_date:endDate}:{})}).eq("id",folder.id);if(saveScope==="private")q=q.is("share_group_id",null);else q=q.eq("share_group_id",saveGroupId);result=await q}
    else{const {data}=await db.auth.getUser(),u=data.user;if(!u){saving=false;btn.disabled=false;$("#fmsg").textContent="登入狀態已失效，請重新登入。";return}result=await db.from("wishlist_folders").insert({user_id:u.id,share_group_id:saveScope==="group"?saveGroupId:null,name,note,color,...(isProject?{start_date:startDate,end_date:endDate}:{}),category:cat||"全部",area:view,parent_folder_id:folderViewId||null,sort_order:wishlistFolders.length})}
    saving=false;if(result.error){btn.disabled=false;btn.textContent=folder?"儲存修改":"建立資料夾";$("#fmsg").textContent=`儲存失敗：${result.error.message}`;return}close();await load();
  };
}
async function deleteWishlistFolder(id){
  const f=wishlistFolders.find(x=>String(x.id)===String(id));if(!f)return;
  const descendants=[id];for(let i=0;i<descendants.length;i++){wishlistFolders.filter(x=>String(x.parent_folder_id)===String(descendants[i])).forEach(x=>{if(!descendants.includes(x.id))descendants.push(x.id)})}
  if(!await askDeleteConfirm(`確定刪除「${f.name}」資料夾嗎？

裡面的子資料夾與項目不會被刪除，內容會移到上一層資料夾。`))return;
  const table=view==="todo"?"todos":view==="memo"?"memos":view==="trip"?"itineraries":view;
  for(const folderId of descendants){let move=db.from(table).update({folder_id:f.parent_folder_id||null}).eq("folder_id",folderId);if(selectedScope==="private")move=move.is("share_group_id",null);else move=move.eq("share_group_id",selectedGroupId);const mr=await move;if(mr.error){alert(mr.error.message);return}}
  for(const folderId of [...descendants].reverse()){const r=await db.from("wishlist_folders").delete().eq("id",folderId);if(r.error){alert(r.error.message);return}}
  if(String(folderViewId)===String(id)||descendants.some(x=>String(x)===String(folderViewId)))folderViewId=f.parent_folder_id||null;
  await load();
}
async function moveWishlistItem(id,folderId){
  const table=view==="todo"?"todos":view==="memo"?"memos":view==="trip"?"itineraries":view;
  let q=db.from(table).update({folder_id:folderId,sort_order:Date.now()}).eq("id",id);
  if(selectedScope==="private")q=q.is("share_group_id",null);else q=q.eq("share_group_id",selectedGroupId);
  const r=await q;if(r.error){alert(r.error.message);return}await load();
}
function wireWishlistDnD(){
  $$('[data-open-folder]').forEach(b=>b.onclick=()=>{folderViewId=b.dataset.openFolder;load()});
  $$('[data-rename-folder]').forEach(b=>b.onclick=()=>renameWishlistFolder(b.dataset.renameFolder));
  $$('[data-delete-folder]').forEach(b=>b.onclick=()=>deleteWishlistFolder(b.dataset.deleteFolder));

  let draggedItem=null,draggedFolder=null;
  const clearDragState=()=>{
    $$('#cards .dragging, #cards .drag-over').forEach(el=>el.classList.remove('dragging','drag-over'));
    draggedItem=null;draggedFolder=null;
  };

  // Cards: explicitly set dataTransfer data so native drag works consistently in Safari/Chrome.
  $$('#cards article.card[data-id]').forEach(el=>{
    el.draggable=true;
    el.classList.add('sortable-card');
    el.ondragstart=e=>{
      draggedItem=String(el.dataset.id);
      draggedFolder=null;
      e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData('text/plain',`item:${draggedItem}`);
      el.classList.add('dragging');
    };
    el.ondragend=clearDragState;
    el.ondragover=e=>{
      if(!draggedItem||draggedItem===String(el.dataset.id))return;
      e.preventDefault();
      e.dataTransfer.dropEffect='move';
      el.classList.add('drag-over');
    };
    el.ondragleave=e=>{
      if(!el.contains(e.relatedTarget))el.classList.remove('drag-over');
    };
    el.ondrop=async e=>{
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('drag-over');
      const target=String(el.dataset.id);
      if(!draggedItem||draggedItem===target)return;
      const arr=[...rows];
      const a=arr.findIndex(x=>String(x.id)===draggedItem);
      const b=arr.findIndex(x=>String(x.id)===target);
      if(a<0||b<0)return;
      const [item]=arr.splice(a,1);
      arr.splice(b,0,item);
      clearDragState();
      await persistWishlistOrder(arr);
    };
  });

  // Folders: accept dropped cards, or reorder folders with other folders.
  $$('[data-folder-card]').forEach(el=>{
    el.ondragover=e=>{
      if(!draggedItem&&!draggedFolder)return;
      e.preventDefault();
      e.dataTransfer.dropEffect='move';
      el.classList.add('drag-over');
    };
    el.ondragleave=e=>{
      if(!el.contains(e.relatedTarget))el.classList.remove('drag-over');
    };
    el.ondrop=async e=>{
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('drag-over');
      if(draggedItem){
        const itemId=draggedItem;
        clearDragState();
        await moveWishlistItem(itemId,el.dataset.folderCard);
        return;
      }
      if(draggedFolder&&draggedFolder!==el.dataset.folderCard){
        const source=wishlistFolders.find(x=>String(x.id)===String(draggedFolder));
        const target=wishlistFolders.find(x=>String(x.id)===String(el.dataset.folderCard));
        if(!source||!target)return;
        const parent=source.parent_folder_id||null;
        const arr=wishlistFolders.filter(x=>(x.parent_folder_id||null)===parent);
        const a=arr.findIndex(x=>String(x.id)===String(source.id)),b=arr.findIndex(x=>String(x.id)===String(target.id));if(a<0||b<0)return;
        const [folder]=arr.splice(a,1);arr.splice(b,0,folder);
        for(let i=0;i<arr.length;i++){let q=db.from('wishlist_folders').update({sort_order:i}).eq('id',arr[i].id);if(selectedScope==='private')q=q.is('share_group_id',null);else q=q.eq('share_group_id',selectedGroupId);const result=await q;if(result.error){alert(result.error.message);return}}
        clearDragState();await load();
      }
    };
    el.draggable=true;
    el.ondragstart=e=>{
      if(draggedItem){e.preventDefault();return;}
      draggedFolder=String(el.dataset.folderCard);
      draggedItem=null;
      e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData('text/plain',`folder:${draggedFolder}`);
      el.classList.add('dragging');
    };
    el.ondragend=clearDragState;
  });
}
async function persistWishlistOrder(arr){
  const table=view==="todo"?"todos":view==="memo"?"memos":view==="trip"?"itineraries":view;
  for(let i=0;i<arr.length;i++){let q=db.from(table).update({sort_order:i}).eq("id",arr[i].id);if(selectedScope==="private")q=q.is("share_group_id",null);else q=q.eq("share_group_id",selectedGroupId);const r=await q;if(r.error){alert(r.error.message);return}}
  await load();
}

function renderRow(r){
  const att=attachmentsHtml(r.id);
  if(view==="food")return card(`🍽️ ${esc(r.name)}`,`${r.mrt?`🚇 ${esc(r.mrt)} `:""}${r.exit?`🚪 ${esc(r.exit)}號出口 `:""}${r.walk_minutes!=null?`🚶🏻‍♀️ ${r.walk_minutes} 分鐘`:""}`,safeUrl(r.maps_url)?`<div class="meta">${richText(r.maps_url)}</div>`:"",r,att);
  if(view==="wishlist")return `<article class="card" data-id="${esc(r.id)}"><div class="name">🛍️ ${esc(r.name)}</div>${r.purchase_place?`<div class="meta">📍 ${richText(r.purchase_place)}</div>`:""}${r.note?`<div class="meta">${richText(r.note)}</div>`:""}${att}${folderViewId?`<div class="actions"><button type="button" class="move-root" data-move-root="${esc(r.id)}">↩ 移出資料夾</button>${actions(r.id)}</div>`:actions(r.id)}</article>`;
  if(view==="watchlist")return card(`✦ ${esc(r.name)}`,"","",r,att);
  if(view==="memo")return `<article class="card" data-id="${esc(r.id)}"><div class="name">📝 ${esc(r.title||"未命名備忘錄")}${scopeBadge(r)}</div>${r.content?`<div class="memo-content">${richText(r.content)}</div>`:""}${memoUrlsHtml(r.urls)}${tableHtml(r.table_data)}${att}${folderViewId?`<div class="actions"><button type="button" class="move-root" data-move-root="${esc(r.id)}">↩ 移出資料夾</button>${actions(r.id)}</div>`:actions(r.id)}</article>`;
  if(view==="trip")return renderTripCard(r,att);
  if(view==="trip")return renderTripCard(r,att);
  const range=formatRange(r.start_date||r.event_date,r.end_date);
  return `<article class="card" data-id="${esc(r.id)}"><div class="name"><input type="checkbox" data-check="${r.id}" ${r.done?"checked":""}> ${esc(r.title)}${scopeBadge(r)}</div>${range?`<div class="meta">📅 ${esc(range)}${r.event_time?` ⏰ ${esc(r.event_time)}`:""}</div>`:""}${r.location?`<div class="meta">📍 ${richText(r.location)}</div>`:""}${r.note?`<div class="meta">${richText(r.note)}</div>`:""}${att}${folderViewId?`<div class="actions"><button type="button" class="move-root" data-move-root="${esc(r.id)}">↩ 移出資料夾</button>${actions(r.id)}</div>`:actions(r.id)}</article>`;
}
function sanitizeTripHtml(raw){
  const parser=new DOMParser(),doc=parser.parseFromString(`<div>${String(raw||"")}</div>`,"text/html"),root=doc.body.firstElementChild;
  const allowed=new Set(["P","DIV","BR","B","STRONG","I","EM","U","SPAN","UL","OL","LI","A","FONT"]);
  const walk=node=>{[...node.childNodes].forEach(child=>{
    if(child.nodeType===1){
      if(!allowed.has(child.tagName)){child.replaceWith(...child.childNodes);return}
      const tag=child.tagName;
      if(tag==="FONT"){
        const sizeMap={1:"12px",2:"13px",3:"14px",4:"16px",5:"18px",6:"20px",7:"22px"};
        const span=doc.createElement("span");span.style.fontSize=sizeMap[child.getAttribute("size")]||"14px";span.innerHTML=child.innerHTML;child.replaceWith(span);walk(span);return;
      }
      const keep={};
      if(tag==="SPAN"){
        const color=child.style.color,fs=child.style.fontSize;
        if(/^#[0-9a-f]{3,8}$/i.test(color)||/^rgb\([\d,\s%]+\)$/i.test(color))keep.color=color;
        const sizeKeywords={"x-small":"12px","small":"13px","medium":"14px","large":"16px","x-large":"18px","xx-large":"22px"};if(/^\d{1,2}px$/.test(fs)&&Number.parseInt(fs)<=32&&Number.parseInt(fs)>=10)keep.fontSize=fs;else if(sizeKeywords[fs])keep.fontSize=sizeKeywords[fs];
      }
      const safeHref=tag==="A"?safeUrl(child.getAttribute("href")):"";
      if(tag==="A"&&!safeHref){child.replaceWith(...child.childNodes);return}
      [...child.attributes].forEach(a=>child.removeAttribute(a.name));
      if(tag==="SPAN"){if(keep.color)child.style.color=keep.color;if(keep.fontSize)child.style.fontSize=keep.fontSize}
      if(tag==="A"){child.setAttribute("href",safeHref);child.setAttribute("target","_blank");child.setAttribute("rel","noopener noreferrer")}
      walk(child);
    }else if(child.nodeType!==3)child.remove();
  })};walk(root);return root.innerHTML;
}
function renderTripCard(r,att){
  return `<article class="card trip-card trip-content-block" data-id="${esc(r.id)}"><div class="trip-card-top"><div>${r.title?`<div class="name">${esc(r.title)}</div>`:""}</div></div><div class="trip-summary">${r.event_time||r.end_time?`<span><b>◷ ${esc((r.event_time||"--:--").slice(0,5))} ～ ${esc((r.end_time||"--:--").slice(0,5))}</b></span>`:""}${r.location?`<span><b>📍 ${esc(r.location)}</b></span>`:""}</div>${r.note?`<div class="trip-note"><b>備註：</b>${richText(r.note)}</div>`:""}${safeUrl(r.url)?`<p class="trip-url"><a class="rich-link" href="${esc(safeUrl(r.url))}" target="_blank" rel="noopener">${esc(r.url)}</a></p>`:""}${att}${actions(r.id)}</article>`;
}
function safeColor(c){return /^#[0-9a-f]{6}$/i.test(String(c||""))?c:"#6d6574"}
function formatDate(d){if(!d)return"";const p=String(d).split("-");return p.length===3?`${Number(p[0])}/${Number(p[1])}/${Number(p[2])}`:String(d)}
function formatRange(start,end){if(start&&end&&start!==end)return `${formatDate(start)} ～ ${formatDate(end)}`;return formatDate(start||end)}
function scopeBadge(r){return ""}
function card(n,m,x,r,att=""){return `<article class="card" data-id="${esc(r.id)}"><div class="name">${n}${scopeBadge(r)}</div>${m?`<div class="meta">${m}</div>`:""}${x?`<div>${x}</div>`:""}${r.note?`<div class="meta">${richText(r.note)}</div>`:""}${att}${folderViewId?`<div class="actions"><button type="button" class="move-root" data-move-root="${esc(r.id)}">↩ 移出資料夾</button>${actions(r.id)}</div>`:actions(r.id)}</article>`}
function actions(id){return `<div class="actions"><button class="edit" data-id="${esc(id)}">✎ 編輯</button><button class="del" data-id="${esc(id)}">🗑 刪除</button></div>`}

function attachmentsHtml(id){
  const arr=attachmentsByItem[String(id)]||[];
  if(!arr.length)return"";
  return `<div class="attachments"><div class="attachment-title">📎 附件</div><div class="attachment-grid">${arr.map(a=>{const link=safeUrl(a.public_url);return link?`<div class="attachment-item"><button type="button" class="attachment-preview" data-photo-url="${esc(link)}" data-photo-name="${esc(a.file_name)}"><img src="${esc(link)}" alt="${esc(a.file_name)}"></button><button type="button" class="attachment-remove" data-attachment-delete="${esc(a.id)}" data-path="${esc(a.storage_path)}">×</button></div>`:""}).join("")}</div></div>`
}
function openPhoto(url,name="圖片") {
  const viewer=$("#photoViewer"),img=$("#photoViewerImg");
  if(!viewer||!img)return;
  img.src=url;
  img.alt=name;
  $("#photoViewerName").textContent=name||"圖片";
  viewer.classList.remove("hidden");
  document.body.classList.add("photo-open");
}
function closePhoto() {
  const viewer=$("#photoViewer"),img=$("#photoViewerImg");
  if(!viewer)return;
  viewer.classList.add("hidden");
  document.body.classList.remove("photo-open");
  if(img)img.src="";
}

function memoUrlsHtml(raw){
  if(!raw)return"";
  const urls=String(raw).split(/\n+/).map(x=>x.trim()).filter(Boolean);
  if(!urls.length)return"";
  return `<div class="memo-urls">${urls.map(u=>{const link=safeUrl(u);return link?`<a href="${esc(link)}" target="_blank" rel="noopener">${esc(u)}</a>`:`<span class="meta">${esc(u)}</span>`}).join("<br>")}</div>`
}
function tableHtml(raw){
  let data=raw;
  if(typeof data==="string"){try{data=JSON.parse(data)}catch{data=null}}
  if(!Array.isArray(data)||!data.length)return"";
  return `<div class="memo-table-wrap"><div class="attachment-title">▦ 表格</div><table class="memo-table"><tbody>${data.map(row=>`<tr>${(Array.isArray(row)?row:[]).map(c=>`<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`
}

async function remove(id){
  if(!await askDeleteConfirm("確定要刪除這筆內容嗎？刪除後無法復原。"))return;
  const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u){alert("請先登入");return}
  const table=view==="todo"?"todos":view==="memo"?"memos":view==="trip"?"itineraries":view;
  let r=db.from(table).delete().eq("id",id);
  if(selectedScope==="private")r=r.eq("user_id",u.id).is("share_group_id",null);
  else r=r.eq("share_group_id",selectedGroupId);
  r=await r;
  if(r.error){alert(r.error.message);return}
  const arr=attachmentsByItem[String(id)]||[];
  for(const a of arr){await db.storage.from(ATTACH_BUCKET).remove([a.storage_path]);}
  await db.from("attachments").delete().eq("item_id",String(id)).eq("item_type",view).eq("user_id",u.id);
  await load()
}

async function removeAttachment(id,path){
  if(!await askDeleteConfirm("確定要刪除這張照片嗎？刪除後無法復原。"))return;
  const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u)return;
  const a=await db.storage.from(ATTACH_BUCKET).remove([path]);
  if(a.error){alert(a.error.message);return}
  let r=db.from("attachments").delete().eq("id",id);
  r=await r;
  if(r.error){alert(r.error.message);return}
  await load()
}

const field=(l,x)=>`<label>${l}${x}</label>`;
function shareField(r={}){return ""}

function areaTitle(v){
  const base=v==="todo"?"生活管理":v==="food"?"食物":v==="wishlist"?"購物":v==="watchlist"?"影劇":v==="trip"?"行程":"備忘錄";
  if(selectedScope==="group"&&selectedGroupId){return `${base} · ${groups.find(g=>g.id===selectedGroupId)?.name||"群組"}`}
  return `${base} · 個人`;
}

function starKey(){return `my-little-space-starred-groups-${db?.auth?"user":""}`;}
async function loadStarredGroups(){
  const {data}=await db.auth.getUser();
  const id=data?.user?.id;
  if(!id){starredGroups=[];return;}
  try{starredGroups=JSON.parse(localStorage.getItem(`my-little-space-starred-groups-${id}`)||"[]").filter(Boolean)}catch{starredGroups=[]}
}
async function toggleStarGroup(id){
  const {data}=await db.auth.getUser();
  const uid=data?.user?.id;if(!uid)return;
  starredGroups=starredGroups.includes(id)?starredGroups.filter(x=>x!==id):[...starredGroups,id];
  localStorage.setItem(`my-little-space-starred-groups-${uid}`,JSON.stringify(starredGroups));
  renderScopePicker();
}
function renderScopePicker(){
  const el=$("#scopePicker");if(!el)return;
  const current=selectedScope==="group"&&selectedGroupId?groups.find(g=>g.id===selectedGroupId):null;
  const isGroupScope=selectedScope==="group"&&!!selectedGroupId;
  const sorted=sortedGroupsList();
  el.innerHTML=`<button type="button" class="scope-current"><span>${isGroupScope?"👥":"👤"} ${esc(isGroupScope?(current?.name||"群組") : "個人")}</span><span class="scope-chevron">⌄</span></button><div class="scope-menu hidden"><button type="button" class="scope-option ${!isGroupScope?"active":""}" data-scope="private"><span>👤 個人</span></button>${sorted.map(g=>`<div class="scope-option-wrap"><button type="button" class="scope-option ${current?.id===g.id?"active":""}" data-scope="group:${esc(g.id)}"><span>${starredGroups.includes(g.id)?"⭐":"👥"} ${esc(g.name)}</span></button><button type="button" class="scope-star ${starredGroups.includes(g.id)?"starred":""}" data-star-id="${esc(g.id)}" title="${starredGroups.includes(g.id)?"取消標記":"標記"}">${starredGroups.includes(g.id)?"★":"☆"}</button></div>`).join("")}</div>`;
  $(".scope-current",el).onclick=()=>$(".scope-menu",el).classList.toggle("hidden");
  $$(".scope-option",el).forEach(b=>b.onclick=()=>selectScope(b.dataset.scope));
  $$(".scope-star",el).forEach(b=>b.onclick=e=>{e.stopPropagation();toggleStarGroup(b.dataset.starId)});
  $("#groupManage").onclick=shareManager;
}
function selectScope(value){
  if(saving||!$("#modal").classList.contains("hidden"))return;
  if(value==="private"){selectedScope="private";selectedGroupId=null;}
  else{selectedScope="group";selectedGroupId=value.slice(6);}
  renderScopePicker();
  const menu=$(".scope-menu");if(menu)menu.classList.add("hidden");
  if(view!=="home"){$("#title").textContent=areaTitle(view);cat=(view==="memo"||view==="trip")?null:(getLastCategory(view)|| (view==="todo"?"提醒事項":(cats[view]||[])[0]));folderViewId=null;load();}
}

function attachmentField(){
  return `<div class="attachment-field"><label>📎 圖片附件</label><button type="button" id="allowImages" class="consent-btn">先同意使用圖片，再選擇圖片</button><input id="imageFiles" name="imageFiles" type="file" accept="image/*" multiple hidden><div id="imageSelectionStatus" class="image-selection-status" aria-live="polite">尚未選取新圖片</div><div id="imageSelectionList" class="image-selection-list"></div><small>你可以一次選擇多張圖片。網站不會自動讀取你的整個相簿，只有你在系統選擇並確認的圖片才會被上傳。</small></div>`
}

function fields(t,r={}){
  const end=`<div class="actions2"><button type="button" class="cancel" id="cancel">取消</button><button class="save">儲存</button></div>`;
  if(t==="food")return field("店家名稱",`<input name="name" required value="${esc(r.name)}">`)+field("分類",`<select name="category">${allCategories().filter(x=>x!=="全部").map(x=>`<option ${x===(r.category||cat)?"selected":""}>${x}</option>`).join("")}</select>`)+field("捷運站",`<input name="mrt" value="${esc(r.mrt)}">`)+field("幾號出口",`<input name="exit" value="${esc(r.exit)}">`)+field("走幾分鐘",`<input name="walk_minutes" type="number" min="0" value="${r.walk_minutes??""}">`)+field("Google Maps",`<input name="maps_url" type="url" value="${esc(r.maps_url)}">`)+field("備註",`<textarea name="note" placeholder="可直接貼上 Google Maps 或其他網址">${esc(r.note)}</textarea>`)+attachmentField()+end;
  if(t==="wishlist")return field("商品名稱",`<input name="name" required value="${esc(r.name)}">`)+field("地區",`<select name="country">${allCategories().filter(x=>x!=="全部").map(x=>`<option ${x===(r.country||cat)?"selected":""}>${x}</option>`).join("")}</select>`)+field("購買地點／地址",`<input name="purchase_place" placeholder="可填地址或貼上 Google Maps 網址" value="${esc(r.purchase_place)}">`)+field("備註",`<textarea name="note" placeholder="可附上任意網址以及備註文字">${esc(r.note)}</textarea>`)+attachmentField()+end;
  if(t==="watchlist")return field("劇名／電影名",`<input name="name" required value="${esc(r.name)}">`)+field("分類",`<select name="category">${allCategories().filter(x=>x!=="全部").map(x=>`<option ${x===(r.category||cat)?"selected":""}>${x}</option>`).join("")}</select>`)+attachmentField()+end;
  if(t==="trip")return field("活動／行程名稱",`<input name="title" value="${esc(r.title||"")}">`)+field("日期",`<input name="trip_date" type="date" value="${esc(r.trip_date||tripDatePrefill||"")}">`)+`<div class="trip-time-field"><div class="trip-time-label">時間</div><div class="trip-time-range"><label>開始<input aria-label="開始時間" name="event_time" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="[0-9]{2}:[0-9]{2}" value="${esc((r.event_time||"").slice(0,5))}"></label><span class="trip-time-separator">～</span><label>結束<input aria-label="結束時間" name="end_time" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="[0-9]{2}:[0-9]{2}" value="${esc((r.end_time||"").slice(0,5))}"></label></div></div>`+field("地點",`<input name="location" value="${esc(r.location||"")}">`)+field("連結",`<input name="url" type="url" value="${esc(r.url||"")}">`)+field("備註",`<textarea name="note">${esc(r.note||"")}</textarea>`)+attachmentField()+end;
  if(t==="memo"){
    return shareField(r)+field("標題",`<input name="title" value="${esc(r.title)}">`)
      +field("內容",`<textarea name="content" class="memo-editor" placeholder="想記住什麼，就寫在這裡 ♡">${esc(r.content)}</textarea>`)
      +field("其他網址",`<textarea name="urls" placeholder="一行一個網址">${esc(r.urls)}</textarea>`)
      +tableEditor(r.table_data)
      +attachmentField()+end;
  }
  const start=r.start_date||r.event_date||"",endDate=r.end_date||"";
  return shareField(r)+field("類型",`<select name="event_type" id="todoType">${allCategories().map(x=>`<option ${x===(r.event_type||cat)?"selected":""}>${x}</option>`).join("")}</select>`)
    +field("名稱",`<input name="title" required value="${esc(r.title)}">`)
    +field("開始日期",`<input name="start_date" type="date" value="${esc(start)}">`)
    +field("結束日期",`<input name="end_date" type="date" value="${esc(endDate)}">`)
    +field("時間",`<input name="event_time" type="time" value="${esc(r.event_time)}">`)
    +field("地點／地址",`<input name="location" placeholder="可填地址或貼上 Google Maps 網址" value="${esc(r.location)}">`)
    +field("備註",`<textarea name="note" placeholder="可直接貼上 Google Maps 或其他網址">${esc(r.note)}</textarea>`)
    +attachmentField()+end;
}

function tableEditor(raw){
  let data=raw;
  if(typeof data==="string"){try{data=JSON.parse(data)}catch{data=null}}
  if(!Array.isArray(data)||!data.length)data=[["",""],["",""]];
  const safe=data.map(row=>Array.isArray(row)?row.map(x=>String(x??"")):["",""]);
  return `<div class="table-editor"><div class="table-editor-head"><span>▦ 表格</span><div><button type="button" id="addCol" class="mini">＋欄</button><button type="button" id="delCol" class="mini">－欄</button><button type="button" id="addRow" class="mini">＋列</button><button type="button" id="delRow" class="mini">－列</button></div></div><div id="tableGrid" class="table-grid">${safe.map((row,i)=>row.map((c,j)=>`<input data-row="${i}" data-col="${j}" value="${esc(c)}" placeholder="內容">`).join("")).join("")}</div></div>`
}
function readTable(){
  const cells=$$('#tableGrid input');if(!cells.length)return null;
  let maxR=-1,maxC=-1;cells.forEach(x=>{maxR=Math.max(maxR,+x.dataset.row);maxC=Math.max(maxC,+x.dataset.col)});
  const data=Array.from({length:maxR+1},(_,i)=>Array.from({length:maxC+1},(_,j)=>{const x=$(`#tableGrid input[data-row="${i}"][data-col="${j}"]`);return x?x.value:""}));
  if(data.every(row=>row.every(c=>!c.trim())))return null;
  return data;
}
function wireTable(){
  const grid=$("#tableGrid");if(!grid)return;
  const readGrid=()=>{
    const cells=$$('#tableGrid input');
    if(!cells.length)return [[""]];
    const maxR=Math.max(...cells.map(x=>+x.dataset.row),0),maxC=Math.max(...cells.map(x=>+x.dataset.col),0);
    return Array.from({length:maxR+1},(_,i)=>Array.from({length:maxC+1},(_,j)=>{const x=$(`#tableGrid input[data-row="${i}"][data-col="${j}"]`);return x?x.value:""}));
  };
  const draw=data=>{
    grid.innerHTML=data.map((row,i)=>row.map((c,j)=>`<input data-row="${i}" data-col="${j}" value="${esc(c)}" placeholder="內容">`).join("")).join("");
    grid.style.gridTemplateColumns=`repeat(${Math.max(data[0]?.length||1,1)},minmax(0,1fr))`;
  };
  const refresh=()=>{const data=readGrid();draw(data)};
  $("#addCol").onclick=()=>{const d=readGrid();d.forEach(r=>r.push(""));draw(d)};
  $("#delCol").onclick=async()=>{if(!await askDeleteConfirm("確定要刪除這一欄嗎？刪除後這一欄的內容會一起移除。"))return;const d=readGrid();if(d[0].length<=1)return;d.forEach(r=>r.pop());draw(d)};
  $("#addRow").onclick=()=>{const d=readGrid();d.push(Array(d[0].length).fill(""));draw(d)};
  $("#delRow").onclick=async()=>{if(!await askDeleteConfirm("確定要刪除這一列嗎？刪除後這一列的內容會一起移除。"))return;const d=readGrid();if(d.length<=1)return;d.pop();draw(d)};
  refresh();
}


function openTripBatch(date){
  const form=$("#form");editing=null;let count=0;
  const makeRow=()=>{const i=count++;return `<section class="trip-batch-row" data-trip-row="${i}"><div class="trip-batch-row-head"><b>行程 ${i+1}</b><button type="button" class="gray" data-remove-trip-row="${i}">移除此列</button></div><div class="trip-time-field"><div class="trip-time-label">時間</div><div class="trip-time-range"><label>開始<input aria-label="開始時間" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="[0-9]{2}:[0-9]{2}" name="s${i}"></label><span class="trip-time-separator">～</span><label>結束<input aria-label="結束時間" type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="[0-9]{2}:[0-9]{2}" name="e${i}"></label></div></div><label>活動名稱<input name="t${i}"></label><label>地點<input name="l${i}"></label><label>連結<input name="u${i}" type="url"></label><label>備註<textarea name="n${i}"></textarea></label></section>`};
  $("#modal").classList.remove("hidden");$("#mtitle").textContent="新增多筆行程";
  form.innerHTML=`<label>日期<input name="batch_trip_date" type="date" value="${esc(date)}"></label><div id="tripBatchRows">${makeRow()}${makeRow()}</div><button type="button" class="gray" id="addTripBatchRow">＋ 再新增一筆</button><div class="actions2"><button type="button" class="cancel" id="cancel">取消</button><button type="submit" class="save">全部儲存</button></div>`;
  $("#cancel").onclick=close;
  $("#addTripBatchRow").onclick=()=>{$("#tripBatchRows").insertAdjacentHTML("beforeend",makeRow());wireRemove()};
  function wireRemove(){ $$('[data-remove-trip-row]').forEach(b=>b.onclick=()=>{const el=b.closest('.trip-batch-row');if(el)el.remove()}) }
  wireRemove();
  form.onsubmit=async e=>{e.preventDefault();if(saving)return;const fd=new FormData(form),d=String(fd.get("batch_trip_date")||"");const entries=[...form.querySelectorAll(".trip-batch-row")].map(el=>{const i=el.dataset.tripRow;return {event_time:String(fd.get(`s${i}`)||"").slice(0,5)||null,end_time:String(fd.get(`e${i}`)||"").slice(0,5)||null,title:String(fd.get(`t${i}`)||"").trim()||null,location:String(fd.get(`l${i}`)||"").trim()||null,url:String(fd.get(`u${i}`)||"").trim()||null,note:String(fd.get(`n${i}`)||"").trim()||null}}).filter(x=>x.event_time||x.end_time||x.title||x.location||x.url||x.note);
    if(!entries.length){$("#fmsg").textContent="請至少填寫一筆行程內容。";return}
    for(const x of entries)if(x.event_time&&x.end_time&&x.end_time<x.event_time){$("#fmsg").textContent="有一筆行程的結束時間早於開始時間，請檢查。";return}
    saving=true;const btn=form.querySelector('.save');btn.disabled=true;btn.textContent="儲存中…";
    try{const {data,error}=await db.auth.getUser();if(error||!data.user)throw new Error("登入狀態已失效，請重新登入。");for(let i=0;i<entries.length;i++){const x=entries[i];const r=await db.from("itineraries").insert({...x,user_id:data.user.id,share_group_id:selectedScope==="group"?selectedGroupId:null,folder_id:folderViewId||null,trip_date:d||null,day_number:null,details:"",sort_order:Date.now()+i});if(r.error)throw r.error}close();await load()}catch(err){$("#fmsg").textContent=err.message||String(err)}finally{saving=false;const b=form.querySelector('.save');if(b){b.disabled=false;b.textContent="全部儲存"}}
  };
}

function openForm(t,r=null){
  editing=r;
  $("#fmsg").textContent="";
  $("#modal").classList.remove("hidden");
  $("#mtitle").textContent=r?"編輯":"新增";
  $("#form").innerHTML=fields(t,r||{});
  $("#cancel").onclick=close;
  $("#form").onsubmit=e=>save(e,t);
  wireTable();
  const editor=$("#tripRichEditor");
  if(editor){
    const run=(cmd,value=null)=>{editor.focus();document.execCommand("styleWithCSS",false,true);document.execCommand(cmd,false,value);};
    $$('[data-rich-cmd]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>run(b.dataset.richCmd)});
    $$('[data-rich-color]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>run("foreColor",b.dataset.richColor)});
    $$('[data-rich-size]').forEach(b=>{b.onmousedown=e=>e.preventDefault();b.onclick=()=>run("fontSize",b.dataset.richSize)});
  }
  const allow=$("#allowImages"),input=$("#imageFiles");
  if(allow&&input){
    allow.onclick=async()=>{
      const ok=confirm("圖片附件權限\n\n是否同意讓 My Little Space 在你主動選擇圖片後使用這些圖片？\n\n網站不會自行讀取整個相簿；你仍需要在系統的照片選擇器中手動選取要附加的圖片。");
      if(!ok)return;
      localStorage.setItem("myLittleSpaceImageConsent","yes");
      input.click();
    };
    input.onchange=()=>{const files=[...input.files||[]];const status=$("#imageSelectionStatus"),list=$("#imageSelectionList");if(!files.length){status.textContent="尚未選取新圖片";status.classList.remove("selected");list.innerHTML="";return}status.textContent=`✓ 已選取 ${files.length} 張圖片，儲存時會一併上傳`;status.classList.add("selected");list.innerHTML=files.map(f=>`<span>📷 ${esc(f.name)}</span>`).join("");};
  }
}
function batchField(label,name,value="",type="text",placeholder=""){
  return `<label class="batch-label">${label}<input name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`;
}
function batchFieldsFor(t,i){
  const p=`b${i}-`;
  if(t==="food")return batchField("店家名稱＊",p+"name")+batchField("捷運站",p+"mrt")+batchField("出口",p+"exit")+batchField("步行分鐘",p+"walk_minutes","","number")+batchField("Google Maps",p+"maps_url","","url")+`<label class="batch-label">備註<textarea name="${p}note"></textarea></label>`;
  if(t==="wishlist")return batchField("商品名稱＊",p+"name")+batchField("購買地點",p+"purchase_place")+`<label class="batch-label">備註<textarea name="${p}note"></textarea></label>`;
  if(t==="watchlist")return batchField("劇名／電影名＊",p+"name");
  if(t==="todo")return batchField("名稱＊",p+"title")+batchField("開始日期",p+"start_date","","date")+batchField("結束日期",p+"end_date","","date")+batchField("時間",p+"event_time","","time")+batchField("地點",p+"location")+`<label class="batch-label">備註<textarea name="${p}note"></textarea></label>`;
  if(t==="trip")return batchField("活動名稱",p+"title")+batchField("日期",p+"trip_date","","date")+batchField("開始時間",p+"event_time","","text","HH:MM")+batchField("結束時間",p+"end_time","","text","HH:MM")+batchField("地點",p+"location")+batchField("連結",p+"url")+`<label class="batch-label">備註<textarea name="${p}note"></textarea></label>`;
  return batchField("標題＊",p+"title")+`<label class="batch-label">內容<textarea name="${p}content"></textarea></label>`+`<label class="batch-label">其他網址<textarea name="${p}urls" placeholder="一行一個網址"></textarea></label>`;
}
function clearBatchState(){batchObjectUrls.forEach(URL.revokeObjectURL);batchObjectUrls=[];batchEntries=[]}
function openBatchForm(files){
  clearBatchState();batchEntries=files.map(file=>({file,objectUrl:URL.createObjectURL(file),recordId:null,recordSaved:false,uploaded:false,status:"待儲存"}));batchObjectUrls=batchEntries.map(x=>x.objectUrl);
  const cards=batchEntries.map((entry,i)=>`<section class="batch-photo-card" data-batch-card="${i}"><div class="batch-photo-head"><img src="${entry.objectUrl}" alt=""><div><b>照片 ${i+1}</b><small>${esc(entry.file.name)}</small><span class="batch-status" data-batch-status="${i}">待儲存</span></div></div><div class="batch-fields">${batchFieldsFor(view,i)}</div></section>`).join("");
  const categoryField=view==="food"?field("分類",`<select name="batch_category">${allCategories().map(x=>`<option ${x===cat?"selected":""}>${esc(x)}</option>`).join("")}</select>`):view==="wishlist"?field("地區",`<select name="batch_country">${allCategories().map(x=>`<option ${x===cat?"selected":""}>${esc(x)}</option>`).join("")}</select>`):view==="watchlist"?field("分類",`<select name="batch_category">${allCategories().map(x=>`<option ${x===cat?"selected":""}>${esc(x)}</option>`).join("")}</select>`):view==="todo"?field("類型",`<select name="batch_event_type">${allCategories().map(x=>`<option ${x===cat?"selected":""}>${esc(x)}</option>`).join("")}</select>`):"";
  editing=null;$("#modal").classList.remove("hidden");$("#mtitle").textContent=`批次新增｜${files.length} 張照片`;
  $("#form").innerHTML=`<p class="batch-intro">每張照片各自建立一筆資料。先填寫有＊的名稱，再按全部儲存；若中途失敗，可以直接重試，已成功的項目不會重複新增。</p>${categoryField}<div class="batch-progress" id="batchProgress">尚未開始儲存</div><div class="batch-photo-list">${cards}</div><div class="actions2"><button type="button" class="cancel" id="cancel">取消</button><button type="submit" class="save">全部儲存</button></div>`;
  $("#cancel").onclick=close;$("#form").onsubmit=e=>saveBatch(e);
  $("#form").addEventListener("input",e=>e.target.closest(".batch-photo-card")?.classList.remove("batch-invalid"));
}
function setBatchStatus(i,status,kind="") {const el=$(`[data-batch-status="${i}"]`);if(el){el.textContent=status;el.className=`batch-status ${kind}`}}
async function saveBatch(e){
  e.preventDefault();if(localStorage.getItem("myLittleSpaceImageConsent")!=="yes"){$("#fmsg").textContent="請先同意使用圖片附件。";return}if(saving)return;
  const saveScope=selectedScope,saveGroupId=selectedGroupId,saveFolderId=folderViewId;
  const form=$("#form"),fd=new FormData(form),btn=form.querySelector(".save"),table=view==="todo"?"todos":view==="memo"?"memos":view==="trip"?"itineraries":view,area=view;
  // Validate every required title before writing anything, avoiding silent skips.
  const missing=[];batchEntries.forEach((entry,i)=>{const key=view==="todo"||view==="memo"||view==="trip"?"title":"name";const value=String(fd.get(`b${i}-${key}`)||"").trim();if(view!=="trip"&&!entry.recordSaved&&!value)missing.push(i+1)});
  if(missing.length){missing.forEach(n=>{const card=$(`[data-batch-card="${n-1}"]`);card?.classList.add("batch-invalid")});$("#fmsg").textContent=`請先補上第 ${missing.join("、")} 張照片的名稱（＊）。尚未開始儲存。`;return}
  saving=true;btn.disabled=true;btn.textContent="儲存中…";$("#fmsg").textContent="";const progress=$("#batchProgress");
  try{
    const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u)throw new Error("登入狀態已失效，請重新登入。");
    let completed=0;for(let i=0;i<batchEntries.length;i++){
      const entry=batchEntries[i];if(entry.uploaded){completed++;continue}
      setBatchStatus(i,"處理中…","working");progress.textContent=`正在處理 ${i+1}/${batchEntries.length} 張照片`;
      const get=k=>String(fd.get(`b${i}-${k}`)||"").trim();let v={user_id:u.id,share_group_id:saveScope==="group"?saveGroupId:null,folder_id:saveFolderId||null,sort_order:Date.now()+i};
      if(view==="food")Object.assign(v,{name:get("name"),category:fd.get("batch_category")||cat,mrt:get("mrt"),exit:get("exit"),walk_minutes:get("walk_minutes")?Number(get("walk_minutes")):null,maps_url:get("maps_url"),note:get("note")});
      if(view==="wishlist")Object.assign(v,{name:get("name"),country:fd.get("batch_country")||cat,purchase_place:get("purchase_place"),note:get("note")});
      if(view==="watchlist")Object.assign(v,{name:get("name"),category:fd.get("batch_category")||cat});
      if(view==="todo")Object.assign(v,{title:get("title"),event_type:fd.get("batch_event_type")||cat,start_date:get("start_date")||null,end_date:get("end_date")||null,event_time:get("event_time")||null,location:get("location"),note:get("note"),done:false});
      if(view==="trip")Object.assign(v,{title:get("title")||null,day_number:null,trip_date:get("trip_date")||null,event_time:get("event_time").slice(0,5)||null,end_time:get("end_time").slice(0,5)||null,location:get("location"),url:get("url"),note:get("note"),details:"",text_color:null,font_size:null,is_bold:false,is_italic:false});
      if(view==="memo")Object.assign(v,{title:get("title"),content:get("content"),urls:get("urls"),category:null,table_data:null});
      if(!entry.recordSaved){const ins=await db.from(table).insert(v).select().single();if(ins.error){setBatchStatus(i,"資料儲存失敗","failed");throw new Error(`第 ${i+1} 張資料儲存失敗：${ins.error.message}`)}entry.recordId=ins.data.id;entry.recordSaved=true;}
      try{await uploadSingleAttachment(area,entry.recordId,u.id,entry.file);entry.uploaded=true;entry.status="完成";setBatchStatus(i,"✓ 完成","done")}catch(err){setBatchStatus(i,"圖片上傳失敗，可重試","failed");throw new Error(`第 ${i+1} 張資料已建立，但圖片上傳失敗：${err.message||err}`)}
      completed++;progress.textContent=`已完成 ${completed}/${batchEntries.length} 張照片`;
    }
    progress.textContent=`✓ 全部完成，共 ${batchEntries.length} 筆資料`;close();clearBatchState();await load();
  }catch(err){$("#fmsg").textContent=err.message||String(err);progress.textContent="部分項目已完成；可直接再次按「全部儲存」繼續，不會重複建立已完成資料。"}
  finally{saving=false;const current=$("#form .save");if(current){current.disabled=false;current.textContent="重新儲存未完成項目"}}
}

function chooser(){
  $("#fmsg").textContent="";
  $("#modal").classList.remove("hidden");
  $("#mtitle").textContent="想新增什麼？";
  $("#form").innerHTML=`<div class="tiles"><button type="button" class="tile pink" data-new="food">🍽️ 食物</button><button type="button" class="tile purple" data-new="wishlist">🛍️ 購物</button><button type="button" class="tile blue" data-new="watchlist">🎬 影劇</button><button type="button" class="tile green" data-new="todo">🧩 生活管理</button><button type="button" class="tile memo-tile" data-new="memo">📝 備忘錄</button><button type="button" class="tile trip-tile" data-new="trip">🧳 行程</button></div>`;
  $$('[data-new]').forEach(b=>b.onclick=()=>openForm(b.dataset.new))
}
function close(){$("#modal").classList.add("hidden");editing=null;pendingSave=null;if(batchEntries.length)clearBatchState()}
function askConfirm(message,yesText="是",noText="否"){return new Promise(resolve=>{const m=$("#confirmModal");if(!m){resolve(false);return}$("#confirmText").textContent=message;$("#confirmYes").textContent=yesText;$("#confirmNo").textContent=noText;m.classList.remove("hidden");const done=v=>{m.classList.add("hidden");$("#confirmYes").onclick=null;$("#confirmNo").onclick=null;resolve(v)};$("#confirmYes").onclick=()=>done(true);$("#confirmNo").onclick=()=>done(false)})}
async function askDeleteConfirm(message){if(!await askConfirm(message,"繼續","取消"))return false;return await askConfirm("請再次確認：這項內容確定要刪除嗎？此操作無法復原。","確認刪除","保留內容")}

async function loadGroups(){
  const {data:uData}=await db.auth.getUser(),u=uData.user;if(!u)return;
  currentUserId=u.id;
  if(Array.isArray(u.user_metadata?.area_order)){areaOrder=u.user_metadata.area_order;try{localStorage.setItem(areaOrderKey(),JSON.stringify(areaOrder))}catch{}}
  await loadStarredGroups();
  const r=await db.from("share_group_members").select("group_id, share_groups(id,name,owner_id)").eq("user_id",u.id);
  // A temporary network/RLS error must not make the active group appear to be Personal.
  if(r.error){console.error("loadGroups failed; keeping previous group list",r.error);return;}
  groups=(r.data||[]).map(x=>x.share_groups).filter(Boolean);
  starredGroups=starredGroups.filter(id=>groups.some(g=>g.id===id));
}
function groupOrderKey(){return `my-little-space-group-order-${currentUserId||""}`}
function loadGroupOrder(){try{groupOrder=JSON.parse(localStorage.getItem(groupOrderKey())||"[]").filter(Boolean)}catch{groupOrder=[]}}
function saveGroupOrder(){localStorage.setItem(groupOrderKey(),JSON.stringify(groupOrder))}
function sortedGroupsList(){loadGroupOrder();return [...groups].sort((a,b)=>{const sa=starredGroups.includes(a.id)?0:1,sb=starredGroups.includes(b.id)?0:1;if(sa!==sb)return sa-sb;const ia=groupOrder.indexOf(a.id),ib=groupOrder.indexOf(b.id);if(ia<0&&ib<0)return a.name.localeCompare(b.name,"zh-Hant");if(ia<0)return 1;if(ib<0)return -1;return ia-ib})}
async function leaveGroup(id){if(!await askDeleteConfirm("確定要退出這個群組嗎？退出後你將無法再看到群組內容，之後可以用群組名稱與密碼重新加入。"))return;const r=await db.rpc("leave_share_group",{p_group_id:id});if(r.error){alert(r.error.message);return}groups=groups.filter(g=>g.id!==id);starredGroups=starredGroups.filter(x=>x!==id);groupOrder=groupOrder.filter(x=>x!==id);saveGroupOrder();if(selectedGroupId===id){selectedScope="private";selectedGroupId=null;}renderScopePicker();await shareManager()}
async function shareManager(){
  await loadGroups();
  loadGroupOrder();
  $("#modal").classList.remove("hidden");
  $("#mtitle").textContent="👥 群組空間管理";
  const sortedGroups=sortedGroupsList();
  const groupHtml=sortedGroups.length
    ? sortedGroups.map(g=>`<div class="group-entry ${starredGroups.includes(g.id)?"is-starred":""}" draggable="true" data-group-drag="${esc(g.id)}"><span>${starredGroups.includes(g.id)?"⭐":"👥"} ${esc(g.name)}</span><div class="group-entry-actions"><button type="button" class="mini star-group ${starredGroups.includes(g.id)?"starred":""}" data-star-id="${esc(g.id)}">${starredGroups.includes(g.id)?"★":"☆"}</button><button type="button" class="mini enter-group" data-group-id="${esc(g.id)}">進入</button><button type="button" class="mini leave-group" data-group-id="${esc(g.id)}">退出</button></div></div>`).join("")
    : `<div class="meta">目前還沒有共用群組。</div>`;
  $("#form").innerHTML=`
    <div class="share-panel">
      <div class="share-card">
        <b>建立共用群組</b>
        <p class="scope-note">建立後，這個群組可以共用食物、購物、影劇、生活管理與備忘錄。</p>
        <input id="newGroupName" placeholder="群組名稱">
        <input id="newGroupPass" type="text" placeholder="密碼" autocomplete="off">
        <div class="share-actions"><button type="button" class="primary" id="createGroup">建立群組</button></div>
      </div>
      <div class="share-card">
        <b>加入共用群組</b>
        <p class="scope-note">輸入對方提供的群組名稱與密碼即可加入。</p>
        <input id="joinGroupName" placeholder="群組名稱">
        <input id="joinGroupPass" type="text" placeholder="密碼" autocomplete="off">
        <div class="share-actions"><button type="button" class="primary" id="joinGroup">加入群組</button></div>
      </div>
      <div class="share-card"><b>我目前的群組</b><div id="groupList">${groupHtml}</div><small class="scope-note">拖曳群組可以調整順序。</small></div>
      <div class="actions2"><button type="button" class="cancel" id="cancel">關閉</button></div>
    </div>`;
  $("#cancel").onclick=close;
  $$(".star-group").forEach(b=>b.onclick=async()=>{await toggleStarGroup(b.dataset.starId);await shareManager();});
  $$(".enter-group").forEach(b=>b.onclick=()=>{selectedScope="group";selectedGroupId=b.dataset.groupId;close();renderScopePicker();if(view!=="home"){$("#title").textContent=areaTitle(view);renderCats();load();}});
  $$(".leave-group").forEach(b=>b.onclick=()=>leaveGroup(b.dataset.groupId));
  let dragId=null;
  $$('[data-group-drag]').forEach(el=>{el.ondragstart=e=>{dragId=el.dataset.groupDrag;el.classList.add("dragging")};el.ondragend=()=>el.classList.remove("dragging");el.ondragover=e=>e.preventDefault();el.ondrop=e=>{e.preventDefault();const to=el.dataset.groupDrag;if(!dragId||dragId===to)return;const arr=sortedGroupsList().map(g=>g.id),a=arr.indexOf(dragId),b=arr.indexOf(to);arr.splice(a,1);arr.splice(b,0,dragId);groupOrder=arr;saveGroupOrder();shareManager();}});
  $("#createGroup").onclick=async()=>{const name=$("#newGroupName").value.trim(),pass=$("#newGroupPass").value;if(!name||!pass){alert("請輸入群組名稱與密碼");return}const r=await db.rpc("create_share_group",{p_name:name,p_passcode:pass});if(r.error){alert(r.error.message);return}await loadGroups();renderScopePicker();alert("群組建立好了！");await shareManager();};
  $("#joinGroup").onclick=async()=>{const name=$("#joinGroupName").value.trim(),pass=$("#joinGroupPass").value;if(!name||!pass){alert("請輸入群組名稱與密碼");return}const r=await db.rpc("join_share_group",{p_name:name,p_passcode:pass});if(r.error){alert(r.error.message);return}await loadGroups();renderScopePicker();alert("已加入群組！");await shareManager();};
}
$("#share").onclick=shareManager;


async function uploadSingleAttachment(t,itemId,userId,file){
  if(!file||!file.type.startsWith("image/"))return;
  const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"").slice(0,8)||"jpg";
  const path=`${userId}/${t}/${itemId}/${crypto.randomUUID()}.${ext}`;
  const up=await db.storage.from(ATTACH_BUCKET).upload(path,file,{upsert:false,contentType:file.type});if(up.error)throw up.error;
  const pub=db.storage.from(ATTACH_BUCKET).getPublicUrl(path);
  const ins=await db.from("attachments").insert({user_id:userId,item_type:t,item_id:String(itemId),file_name:file.name,storage_path:path,public_url:pub.data.publicUrl});if(ins.error){await db.storage.from(ATTACH_BUCKET).remove([path]);throw ins.error;}
}

async function uploadAttachments(t,itemId,userId,input){
  const files=[...(input?.files||[])];
  if(!files.length)return;
  if(localStorage.getItem("myLittleSpaceImageConsent")!=="yes"){
    throw new Error("請先同意使用圖片附件。")
  }
  for(const file of files){
    if(!file.type.startsWith("image/"))continue;
    await uploadSingleAttachment(t,itemId,userId,file);
  }
}

async function save(e,t){
  e.preventDefault();if(saving)return;const saveScope=selectedScope,saveGroupId=selectedGroupId,saveFolderId=folderViewId;saving=true;const form=$("#form"),saveButton=form.querySelector(".save");if(saveButton){saveButton.disabled=true;saveButton.textContent="儲存中…"}$("#fmsg").textContent="";
  try{
    const v=Object.fromEntries(new FormData(e.target).entries());
    const {data:uData,error:authError}=await db.auth.getUser(),u=uData.user;if(authError||!u)throw new Error("登入狀態已失效，請重新登入。");
    delete v.imageFiles;delete v.share_group_id;v.share_group_id=saveScope==="group"?saveGroupId:null;
    v.folder_id=editing?.folder_id??saveFolderId??null;if(!editing&&!pendingSave)v.sort_order=Date.now();
    if(t==="food"&&v.walk_minutes==="")v.walk_minutes=null;
    if(t==="todo"){
      if(!v.start_date)v.start_date=null;if(!v.end_date)v.end_date=null;if(!v.event_time)v.event_time=null;
      if(v.start_date&&v.end_date&&v.end_date<v.start_date)throw new Error("結束日期不能早於開始日期。");v.done=editing?.done??false;
    }
    if(t==="memo"){v.category=null;v.table_data=JSON.stringify(readTable());if(v.table_data==="null")v.table_data=null;}
    if(t==="trip"){v.title=String(v.title||"").trim()||null;v.day_number=null;v.trip_date=v.trip_date||null;v.event_time=v.event_time?String(v.event_time).slice(0,5):null;v.end_time=v.end_time?String(v.end_time).slice(0,5):null;v.details="";v.text_color=null;v.font_size=null;v.is_bold=false;v.is_italic=false;if(v.event_time&&v.end_time&&v.end_time<v.event_time)throw new Error("結束時間不能早於開始時間。");}
    const table=t==="todo"?"todos":t==="memo"?"memos":t==="trip"?"itineraries":t;
    let itemId=editing?.id||pendingSave?.itemId;
    if(editing||pendingSave){let q=db.from(table).update(v).eq("id",itemId);if(saveScope==="private")q=q.eq("user_id",u.id).is("share_group_id",null);else q=q.eq("share_group_id",saveGroupId);const r=await q;if(r.error)throw r.error;if(!pendingSave)pendingSave={itemId,table,uploadedKeys:[]};}
    else{const r=await db.from(table).insert({...v,user_id:u.id}).select().single();if(r.error)throw r.error;itemId=r.data.id;pendingSave={itemId,table,uploadedKeys:[]};}
    const files=[...($("#imageFiles")?.files||[])];for(const file of files){const key=[file.name,file.size,file.lastModified,file.type].join("|");if(pendingSave.uploadedKeys.includes(key))continue;try{await uploadSingleAttachment(t,itemId,u.id,file);pendingSave.uploadedKeys.push(key)}catch(err){throw new Error("資料已儲存，但圖片附件上傳失敗："+(err.message||err)+"。可直接重試，已成功上傳的照片不會重複附加。")}}
    pendingSave=null;close();if(view===t){if(folderViewId&&v.folder_id==null)folderViewId=null;await load();}
  }catch(err){$("#fmsg").textContent=err.message||String(err);}
  finally{saving=false;const b=$("#form .save");if(b){b.disabled=false;b.textContent=pendingSave?"重試儲存／上傳":"儲存"}}
}

async function loadUserName(){
  const {data,error}=await db.auth.getUser(),u=data.user;
  if(error||!u)return;
  let name=typeof u.user_metadata?.display_name==="string"?u.user_metadata.display_name.trim():"";
  if(!name){name="user";const r=await db.auth.updateUser({data:{display_name:name}});if(r.error)console.error(r.error)}
  $("#userName").textContent=name
}
async function editUserName(){
  const {data}=await db.auth.getUser(),current=data.user?.user_metadata?.display_name||"user";
  const name=prompt("想顯示什麼名字？",current);if(name===null)return;
  const clean=name.trim().slice(0,30);if(!clean)return;
  const r=await db.auth.updateUser({data:{display_name:clean}});
  if(r.error){alert(r.error.message);return}
  $("#userName").textContent=clean
}
$("#editName").onclick=editUserName;
db.auth.getSession().then(({data})=>data.session?showApp():showAuth());
db.auth.onAuthStateChange((event,s)=>{if(s){if($("#app").classList.contains("hidden"))showApp()}else if(event==="SIGNED_OUT")showAuth()});
function showAuth(){$("#auth").classList.remove("hidden");$("#app").classList.add("hidden")}
async function showApp(){$("#auth").classList.add("hidden");$("#app").classList.remove("hidden");loadUserName();await loadGroups();home()}
