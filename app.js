const SUPABASE_URL='https://cgyqciymycnvgiaqnukd.supabase.co';
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_vwAnzCxBPKS8B5Q8CbSgmw_WiWF_17n';
const tayariClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY);
const KEY='tayari-v1';
let eateryId=null;
let cloudTimer=null;
let state={d:{},staff:[],actions:{},iss:{},x:{}};

const $=id=>document.getElementById(id);
const readLocal=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return {}}};
function writeLocal(){localStorage.setItem(KEY,JSON.stringify(state))}
function hydrateLocal(){
  const saved=readLocal();
  state={d:saved.d||{},staff:saved.staff||saved.x?.staff||[],actions:saved.actions||saved.x?.act||{},iss:saved.iss||saved.x?.iss||{},x:saved.x||{}};
  const eatery=saved.eatery||{};
  ['name','area','floor','phone','staff','type','seats'].forEach(id=>{if($(id)&&eatery[id]!=null)$(id).value=eatery[id]});
  if($('alc'))$('alc').checked=!!eatery.alc;if($('mus'))$('mus').checked=!!eatery.mus;if($('tra'))$('tra').checked=!!eatery.tra;
}
function rememberEatery(){
  const eatery={name:$('name')?.value||'',area:$('area')?.value||'',floor:$('floor')?.value||'',phone:$('phone')?.value||'',staff:$('staff')?.value||'4',type:$('type')?.value||'Restaurant',seats:$('seats')?.value||'1',alc:$('alc')?.checked||false,mus:$('mus')?.checked||false,tra:$('tra')?.checked||false};
  state.eatery=eatery;writeLocal();return eatery;
}
function catalog(){
  const a=[
    ['permit','Trade licence','Nairobi County','Confirm fee'],['fire','County fire charge','Nairobi County','Confirm fee'],
    ['hyg','Food hygiene approval','County Public Health','Confirm fee'],['med','Food handler certificates','County Public Health','Fee depends on staff'],
    ['pest','Pest control record','Licensed provider','Provider quote'],['ext','Fire extinguisher service','Fire provider','Provider quote'],
    ['reg','DOSHS workplace registration','DOSHS','About KSh 2,000'],['osh','Safety and health audit','DOSHS adviser','Adviser quote'],
    ['fsa','Fire safety audit','DOSHS auditor','Auditor quote'],['odpc','Data protection registration','ODPC','From KSh 4,000'],
    ['kra','KRA PIN and eTIMS invoicing','KRA','Tick when set up'],['liq','Liquor licence','Nairobi County','Confirm fee'],
    ['music','Music copyright licence','Licensing body','Confirm fee'],['tour','TRA licence','TRA','Confirm fee']
  ];
  const eatery=rememberEatery();
  return a.filter(([id])=>id!=='liq'||eatery.alc).filter(([id])=>id!=='music'||eatery.mus).filter(([id])=>id!=='tour'||eatery.tra).map(([id,name,office,fee])=>({id,name,office,fee}));
}
function requirementStatus(item){
  const tick=item.id==='kra';
  const value=state.d[item.id];
  if(value&&tick)return {status:'ok',label:'Ready',days:null};
  if(!value)return {status:'gap',label:'Missing',days:null};
  if(tick)return {status:'ok',label:'Ready',days:null};
  const days=Math.round((new Date(value+'T00:00')-new Date(new Date().toDateString()))/86400000);
  if(days<0)return {status:'gap',label:'Expired',days};
  if(days<=30)return {status:'soon',label:days===0?'Expires today':days===1?'1 day left':`${days} days left`,days};
  return {status:'ok',label:'Ready',days};
}

async function saveEatery(showStatus=true){
  const eatery=rememberEatery();
  const {data:{session}}=await tayariClient.auth.getSession();
  if(!session){if(showStatus&&$('syncMessage'))$('syncMessage').textContent='Sign in to sync this eatery to Supabase.';return false;}
  const profileResult=await tayariClient.from('vendor_profiles').upsert({user_id:session.user.id,display_name:eatery.name||session.user.email,phone:eatery.phone||''},{onConflict:'user_id'});
  if(profileResult.error){if($('syncMessage'))$('syncMessage').textContent=profileResult.error.message;return false;}
  const result=await tayariClient.from('eateries').upsert({owner_id:session.user.id,name:eatery.name||'',subcounty:eatery.area||'',seat_band:+eatery.seats,business_type:eatery.type,floor_area:eatery.floor?+eatery.floor:null,owner_phone:eatery.phone||'',food_handlers:+eatery.staff||4,serves_alcohol:eatery.alc,plays_music:eatery.mus,needs_tourism_licence:eatery.tra},{onConflict:'owner_id'}).select('id').single();
  if(result.error){if($('syncMessage'))$('syncMessage').textContent=result.error.message;return false;}
  eateryId=result.data.id;
  const reqRows=catalog().map(item=>{const status=requirementStatus(item);return{eatery_id:eateryId,requirement_code:item.id,expiry_date:item.id==='kra'||state.d[item.id]==='true'?null:(state.d[item.id]||null),issued_date:state.iss[item.id]||null,is_done:status.status==='ok'}});
  const requirementsDelete=await tayariClient.from('eatery_requirements').delete().eq('eatery_id',eateryId);
  if(requirementsDelete.error){if($('syncMessage'))$('syncMessage').textContent=requirementsDelete.error.message;return false;}
  const requirementsInsert=await tayariClient.from('eatery_requirements').insert(reqRows);
  if(requirementsInsert.error){if($('syncMessage'))$('syncMessage').textContent=requirementsInsert.error.message;return false;}
  const staffDelete=await tayariClient.from('staff_members').delete().eq('eatery_id',eateryId);
  if(staffDelete.error){if($('syncMessage'))$('syncMessage').textContent=staffDelete.error.message;return false;}
  if(state.staff.length){
    const staffInsert=await tayariClient.from('staff_members').insert(state.staff.map(p=>({eatery_id:eateryId,name:p.name,role:p.role,certificate_expiry:p.expiry||null})));
    if(staffInsert.error){if($('syncMessage'))$('syncMessage').textContent=staffInsert.error.message;return false;}
  }
  if(showStatus&&$('syncMessage'))$('syncMessage').textContent='Eatery saved and synced.';
  return true;
}
function queueSave(){clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>saveEatery(false),500)}
async function loadCloud(){
  const {data:{session}}=await tayariClient.auth.getSession();
  updateAccountNav(session);
  if(!session)return;
  const eateryResult=await tayariClient.from('eateries').select('*').eq('owner_id',session.user.id).maybeSingle();
  if(eateryResult.error||!eateryResult.data)return;
  const eatery=eateryResult.data;eateryId=eatery.id;
  const savedEatery={name:eatery.name||'',area:eatery.subcounty||'',floor:eatery.floor_area??'',phone:eatery.owner_phone||'',staff:String(eatery.food_handlers||4),type:eatery.business_type||'Restaurant',seats:String(eatery.seat_band),alc:!!eatery.serves_alcohol,mus:!!eatery.plays_music,tra:!!eatery.needs_tourism_licence};
  state.eatery=savedEatery;writeLocal();
  if($('name'))hydrateLocal();
  const [requirements,staff]=await Promise.all([tayariClient.from('eatery_requirements').select('*').eq('eatery_id',eateryId),tayariClient.from('staff_members').select('*').eq('eatery_id',eateryId).order('created_at')]);
  state.d={};(requirements.data||[]).forEach(r=>{state.d[r.requirement_code]=r.is_done?'true':(r.expiry_date||'');state.iss[r.requirement_code]=r.issued_date||''});
  state.staff=(staff.data||[]).map(p=>({name:p.name,role:p.role,expiry:p.certificate_expiry||''}));
  writeLocal();hydrateLocal();renderPage();
}
function updateAccountNav(session){
  document.querySelectorAll('.account-link').forEach(link=>{if(session){link.textContent='My account'}else if(link.textContent==='My account'||link.textContent==='Account')link.textContent='Sign in'});
  if($('authSignedOut')&&$('authSignedIn')){
    $('authSignedOut').hidden=!!session;$('authSignedIn').hidden=!session;
    if(session)$('authUser').textContent=session.user.email||'Vendor account';
  }
}

function renderDashboard(){
  if(!$('dashboardScore'))return;
  const items=catalog().map(item=>({...item,...requirementStatus(item)}));
  const good=items.filter(i=>i.status==='ok').length;
  const score=items.length?Math.round(good/items.length*100):0;
  $('dashboardScore').textContent=score+'%';
  const ring=document.querySelector('.score-ring.large');if(ring)ring.style.background=`conic-gradient(var(--lime) 0 ${score}%,rgba(255,255,255,.12) ${score}% 100%)`;
  $('readinessLabel').textContent=score>=90?'Inspection ready':score>=60?'Nearly ready':'Getting started';
  $('readinessCounts').textContent=`${good} ready · ${items.filter(i=>i.status==='soon').length} due soon · ${items.filter(i=>i.status==='gap').length} missing`;
  const eatery=rememberEatery();if(eatery.name)$('dashboardTitle').textContent=`${eatery.name} readiness.`;
  const dated=items.filter(i=>i.status==='soon'||i.status==='gap'&&i.days!==null).sort((a,b)=>(a.days??999)-(b.days??999)).slice(0,4);
  $('deadlineList').innerHTML=dated.length?dated.map(i=>`<div class="item-small"><span>${i.name}</span><strong>${i.label}</strong></div>`).join(''):'<p class="muted">No dates added yet.</p>';
  const priority=items.filter(i=>i.status!=='ok').slice(0,5);
  $('priorityList').innerHTML=priority.length?priority.map(i=>`<article class="priority-item"><div><strong>${i.name}</strong><small>${i.office} · ${i.status==='soon'?i.label:'Action needed'}</small></div><span class="status-text ${i.status}">${i.label}</span></article>`).join(''):'<article class="priority-item"><div><strong>Nothing urgent</strong><small>Your current requirements are ready.</small></div><span class="status-text ok">Ready</span></article>';
}
function renderChecklist(filter='all'){
  if(!$('checklistList'))return;
  let items=catalog().map(item=>({...item,...requirementStatus(item)}));
  if(filter!=='all')items=items.filter(i=>i.status===filter);
  $('checklistList').innerHTML=items.length?items.map(i=>`
    <article class="requirement-card left-${i.status}" data-item="${i.id}">
      <div><strong>${i.name}</strong><small class="muted">${i.office}</small></div>
      <span class="status-text ${i.status}">${i.label}</span>
      <div class="requirement-meta">${i.id==='kra'
        ?'<label class="check-row"><input type="checkbox" data-tick="'+i.id+'" '+(state.d[i.id]==='true'?'checked':'')+'> Mark as set up</label>'
        :'<label>Expiry date <input type="date" data-date="'+i.id+'" value="'+(state.d[i.id]&&state.d[i.id]!=='true'?state.d[i.id]:'')+'"></label>'}
      </div>
    </article>`).join(''):'<p class="muted">No requirements in this view.</p>';
}
function renderStaff(){
  if(!$('staffList'))return;
  $('staffList').innerHTML=state.staff.length?state.staff.map((p,index)=>{
    const today=new Date().toISOString().slice(0,10);const expired=p.expiry&&p.expiry<today;
    return `<article class="priority-item"><div><strong>${escapeHtml(p.name)}</strong><small>${escapeHtml(p.role)} · ${p.expiry||'No expiry date'} ${expired?'· Expired':''}</small></div><button class="button button-secondary" type="button" data-remove="${index}">Remove</button></article>`;
  }).join(''):'<p class="muted">No staff members recorded yet.</p>';
}
function escapeHtml(value){const div=document.createElement('div');div.textContent=value||'';return div.innerHTML}
function renderPage(){
  rememberEatery();
  renderDashboard();renderChecklist();renderStaff();
}

hydrateLocal();
document.querySelectorAll('[id^="eateryForm"],#saveEatery').forEach(el=>{});
if($('eateryForm'))$('eateryForm').addEventListener('input',()=>{rememberEatery();queueSave()});
if($('saveEatery'))$('saveEatery').addEventListener('click',()=>saveEatery(true));
if($('checklistList')){
  $('checklistList').addEventListener('change',e=>{
    if(e.target.dataset.date)state.d[e.target.dataset.date]=e.target.value||'';
    if(e.target.dataset.tick)state.d[e.target.dataset.tick]=e.target.checked?'true':'';
    writeLocal();queueSave();renderChecklist(document.querySelector('.filter.active')?.dataset.filter||'all');renderDashboard();
  });
  document.querySelectorAll('.filter').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.filter').forEach(b=>b.classList.remove('active'));button.classList.add('active');renderChecklist(button.dataset.filter)}));
}
if($('staffForm')){
  $('staffForm').addEventListener('submit',e=>{e.preventDefault();state.staff.push({name:$('staffName').value,role:$('staffRole').value,expiry:$('staffExpiry').value});writeLocal();queueSave();e.target.reset();renderStaff();renderDashboard();});
  $('staffList').addEventListener('click',e=>{if(e.target.dataset.remove!==undefined){state.staff.splice(+e.target.dataset.remove,1);writeLocal();queueSave();renderStaff()}});
}

let authMode='signin';
function setAuthMode(mode){
  authMode=mode;
  $('showSignIn')?.classList.toggle('active',mode==='signin');$('showSignUp')?.classList.toggle('active',mode==='signup');
  if($('nameField'))$('nameField').hidden=mode==='signin';if($('confirmField'))$('confirmField').hidden=mode==='signin';
  if($('authName'))$('authName').required=mode==='signup';
  if($('authPasswordConfirm'))$('authPasswordConfirm').required=mode==='signup';
  if($('authPassword'))$('authPassword').autocomplete=mode==='signup'?'new-password':'current-password';
  if($('authSubmit'))$('authSubmit').firstChild.textContent=mode==='signup'?'Create account ':'Sign in ';
  if($('authMessage'))$('authMessage').textContent='';
}
$('showSignIn')?.addEventListener('click',()=>setAuthMode('signin'));
$('showSignUp')?.addEventListener('click',()=>setAuthMode('signup'));
$('authForm')?.addEventListener('submit',async e=>{
  e.preventDefault();
  const email=$('authEmail').value.trim();const password=$('authPassword').value;
  const submit=$('authSubmit');
  submit.disabled=true;
  $('authMessage').textContent=authMode==='signup'?'Creating your account…':'Signing in…';
  try{
  if(authMode==='signup'){
    if(password!==$('authPasswordConfirm').value){$('authMessage').textContent='Passwords do not match.';return;}
    const accountUrl=new URL('account.html',location.href).href;
    const {data,error}=await tayariClient.auth.signUp({email,password,options:{emailRedirectTo:accountUrl,data:{full_name:$('authName').value.trim(),role:'vendor'}}});
    if(error){
      $('authMessage').textContent=error.message.toLowerCase().includes('rate limit')
        ?'Too many confirmation emails have been requested. Please wait a while before trying again.'
        :error.message;
      return;
    }
    if(data.session){$('authMessage').textContent='Account created. Your workspace is ready.';loadCloud();}
    else $('authMessage').textContent='Account created. Check your email and confirm the verification link before signing in.';
  }else{
    const {error}=await tayariClient.auth.signInWithPassword({email,password});
    if(error){$('authMessage').textContent=error.message==='Email not confirmed'?'Please confirm the verification email before signing in.':error.message;}
    else{$('authMessage').textContent='Signed in.';loadCloud();}
  }
  }catch(error){
    $('authMessage').textContent=error instanceof Error?error.message:'Unable to complete account request. Please try again.';
  }finally{
    submit.disabled=false;
  }
});
$('authSignOut')?.addEventListener('click',async()=>{await tayariClient.auth.signOut();updateAccountNav(null);location.reload()});
tayariClient.auth.onAuthStateChange((_event,session)=>{updateAccountNav(session);if(session)loadCloud()});

renderPage();
loadCloud();
