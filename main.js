import {scan,upload,migrate,hasLegacy} from './storage.js'
import {login,displayName,username,password,confirmPassword} from './login.js'
import {api,settings} from './provider.js'
import {setupAI} from './suggestions.js'
import '@fontsource-variable/inter/index.css'
import './style.css'
import {createIcons,Settings,Sparkles,Layers,ClipboardList,FolderClosed,Users,Bell,ChevronDown,Plus,ScanLine,Brain,Activity,Search,SlidersHorizontal,Ellipsis,ChevronLeft,ChevronRight,X,Download,Trash2,SquareDashed,Undo2,ZoomIn,ZoomOut,Check,ArrowUpRight,CalendarDays,Columns2,LayoutGrid,List} from 'lucide'
import dicom from 'dicom-parser'
const icons={Settings,Sparkles,Layers,ClipboardList,FolderClosed,Users,Bell,ChevronDown,Plus,ScanLine,Brain,Activity,Search,SlidersHorizontal,Ellipsis,ChevronLeft,ChevronRight,X,Download,Trash2,SquareDashed,Undo2,ZoomIn,ZoomOut,Check,ArrowUpRight,CalendarDays,Columns2,LayoutGrid,List}
const $=s=>document.querySelector(s), icon=n=>`<i data-lucide="${n}"></i>`, refresh=()=>createIcons({icons}),esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const mods=['CT','MRI','X-Ray'],states=['To do','In progress','In review','Completed'],priorities=['High','Medium','Low'],tabs=['All tasks','My tasks','In review','Completed']
function date(offset){let d=new Date();d.setDate(d.getDate()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const fmt=d=>new Date(d+'T12:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})
let data={tasks:[],projects:[]}
let section=0,tab=0,query='',page=0,filter={},dlg=$('dialog')
const avatar=p=>`<span class="avatar color${p%5}">${esc(data.team[p].trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase())}</span>`
const btn=(a,t,c='')=>`<button type="button" class="${c}" data-action="${a}">${t}</button>`
const thumb=a=>`background-position:${a%3*50}% ${Math.floor(a/3)*50}%`
let me,users=[],person,admin=false
function syncAccounts(session){
  me=session.user
  users=session.users
  admin=me.role==='admin'
  data.accounts=Object.fromEntries(users.map((u,i)=>[u.id,i]))
  data.team=users.map(u=>u.name+' (@'+u.username+')')
  person=data.accounts[me.id]
}
let sequence=0
async function refreshWorkspace(background=false){
  const ticket=++sequence
  const latest=await api('workspace')
  if(ticket!==sequence||(background&&dlg.open))return false
  if(latest.tasks.some(t=>data.accounts[t.owner]==null)){
    const session=await api('session')
    if(session.user?.id!==me.id)return location.reload()
    syncAccounts(session)
  }
  latest.tasks.forEach(t=>t.person=data.accounts[t.owner])
  const changed=JSON.stringify(latest.tasks)!==JSON.stringify(data.tasks)||JSON.stringify(latest.projects)!==JSON.stringify(data.projects)
  Object.assign(data,latest)
  return changed
}
async function ready(session){
  document.body.classList.remove('signed-out')
  syncAccounts(session)
  reset()
  try{await refreshWorkspace();render()}
  catch{$('main').innerHTML='<p>Unable to load the shared workspace. Reload to retry.</p>'}
}
async function start(){
  try{
    const session=await api('session')
    if(session.user)return ready(session)
    login(session.setup,ready,icon('layers'),session.waiting)
    refresh()
  }catch{
    $('main').innerHTML='<p>Unable to reach the account service. Reload to retry.</p>'
  }
}
async function checkSession(){
  if(!me)return
  try{
    const session=await api('session')
    if(me.id!==session.user?.id||me.role!==session.user?.role)return location.reload()
    if(dlg.open)return
    const changed=JSON.stringify(users)!==JSON.stringify(session.users)
    if(changed)syncAccounts(session)
    if((await refreshWorkspace(true)||changed)&&!dlg.open)render()
  }catch{}
}
setInterval(checkSession,15000)
window.addEventListener('focus',checkSession)
function teamView(){
  return '<section class="members">'+users.map((u,i)=>{
    const index=data.accounts[u.id]
    const count=data.tasks.filter(t=>t.person===index).length
    return `<div>${avatar(index)}<div class="identity"><b>${esc(u.name)}${u.id===me.id?' (you)':''}</b><small>@${esc(u.username)}</small></div>
      <span class="status ${u.disabled?'s0':u.role==='admin'?'s1':'s3'}">${u.disabled?'Disabled':u.role==='admin'?'Admin':'Labeler'}</span>
      ${btn('group:'+index,count+' tasks')}${admin&&me.id!==u.id?btn('manage:'+i,'Manage','border'):''}</div>`
  }).join('')+'</section>'
}
function userForm(user){
  const roles='<label>Role<select name="role"><option value="labeler">Labeler</option><option value="admin" '+(user?.role==='admin'?'selected':'')+'>Admin</option></select></label>'
  const access='<label>Access<select name="access"><option>Active</option><option '+(user?.disabled?'selected':'')+'>Disabled</option></select></label>'
  const resetField='<label>Reset password<input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="256" placeholder="Leave blank to keep current password"></label>'
  modal(user?'Manage @'+user.username:'Create user',user?roles+access+resetField+'<p>Saving will sign this user out.</p>':displayName+username+password+roles+'<p>Admins can manage accounts and AI provider settings.</p>',user?'Save changes':'Create user',async f=>{
    const session=user?await api('users/edit',{id:user.id,role:f.role,disabled:f.access==='Disabled',password:f.password}):await api('users/create',f)
    syncAccounts(session)
  })
}
function render(){
if(!me)return

$('header').innerHTML=`<nav><strong><span>${icon('layers')}</span>Voxel</strong>${['Tasks','Projects','Team'].map((n,i)=>btn('nav:'+i,icon(['clipboard-list','folder-closed','users'][i])+n,i===section?'active':'')).join('')}<aside>${admin?`<button type="button" title="LLM settings" aria-label="LLM settings" data-action="settings">${icon('settings')}</button>`:''}${btn('notifications' ,icon('bell')+'<b></b>','bell')}${btn('profile',avatar(person)+icon('chevron-down'))}</aside></nav>`
$('main').innerHTML=`<div class="heading"><div><h1>${['Task dashboard','Projects','Team'][section]}</h1><p>${['Manage and track your medical image labeling tasks.','Organize labeling tasks by project.','View users, roles and assigned tasks.'][section]}</p></div>${section===2&&!admin?'':btn(['new','project','member'][section],icon('plus')+['New task','New project','Create user'][section],'primary')}</div>`
if(!section&&admin&&hasLegacy())$('main').innerHTML+='<section class="migration">Previous browser workspace found.'+btn('import','Import local tasks','border')+'</section>'
if(section===2){$('main').innerHTML+=teamView();refresh();return}
if(section){$('main').innerHTML+='<div class="collection">'+(section===1?data.projects:data.team).map((n,i)=>btn('group:'+i,(section===1?icon('folder-closed'):avatar(i))+esc(n)+`<small>${data.tasks.filter(t=>t[section===1?'project':'person']===i).length} tasks</small>`)).join('')+'</div>';refresh();return}
$('main').innerHTML+=`<div class="cards">${mods.map((m,i)=>{let list=data.tasks.filter(t=>t.mod===i);return btn('mod:'+i,`<span class="scan" style="${thumb(i)}"></span><span class="modtitle">${icon(['scan-line','brain','activity'][i])}${m}</span><span class="total">${list.length} <small>tasks</small></span><span class="summary">${list.filter(t=>t.state===1).length} in progress <em>·</em> ${list.filter(t=>t.state===2).length} in review</span>`,'card m'+i+(filter.mod===i?' selected':''))}).join('')}</div>
<section><div class="bar"><div id="tabs"></div><label class="search">${icon('search')}<input type="search" placeholder="Search tasks..." value="${esc(query)}"></label>${btn('filters',icon('sliders-horizontal')+'Filters'+(Object.keys(filter).length?' ('+Object.keys(filter).length+')':''),'border')}</div><div id="results"></div></section>`
$('.search input').oninput=e=>{query=e.target.value;page=0;rows()};rows()
}
function rows(){
let matches=(t,i)=>!i||[false,t.person===person,t.state===2,t.state===3][i]
let list=data.tasks.filter(t=>Object.entries(filter).every(([k,v])=>t[k]===v)&&[t.name,'TSK-'+t.id,mods[t.mod],data.team[t.person],data.projects[t.project]].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
$('#tabs').innerHTML=tabs.map((n,i)=>btn('tab:'+i,n+'<small>'+list.filter(t=>matches(t,i)).length+'</small>',tab===i?'active':'')).join('')
list=list.filter(t=>matches(t,tab));page=Math.min(page,Math.max(0,Math.ceil(list.length/8)-1))
$('#results').innerHTML=`<div class="scroll"><table><thead><tr>${['Task name','Modality','Status','Priority','Assignee','Due date',''].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${list.slice(page*8,page*8+8).map(t=>`<tr data-action="open:${t.id}"><td><button class="name">${t.sample!=null?`<span class="thumb" style="${thumb(t.sample)}"></span>`:t.preview?`<img class="thumb" src="${esc(t.preview)}">`:icon('scan-line')}<span>${esc(t.name)}<small>TSK-${t.id}</small></span></button></td><td><span class="badge m${t.mod}">${mods[t.mod]}</span></td><td><span class="status s${t.state}">${states[t.state]}</span></td><td><span class="priority p${t.priority}"><i></i><i></i><i></i></span>${priorities[t.priority]}</td><td><div class="person">${avatar(t.person)}${esc(data.team[t.person])}</div></td><td>${fmt(t.due)}</td><td>${btn('edit:'+t.id,icon('ellipsis'),'edit')}</td></tr>`).join('')}</tbody></table></div>${list.length?'':'<p class="empty">No matching tasks. '+btn('reset','Clear filters')+'</p>'}<footer>Showing ${list.length?page*8+1:0}–${Math.min(page*8+8,list.length)} of ${list.length} tasks <aside><button data-action="prev" ${page?'':'disabled'}>${icon('chevron-left')}</button>${page+1}<button data-action="next" ${list.length>(page+1)*8?'':'disabled'}>${icon('chevron-right')}</button></aside></footer>`
refresh()
}
function modal(title,body,submit,callback,extra=''){
dlg.className='';dlg.innerHTML=`<form><div class="title"><h2>${esc(title)}</h2>${btn('close',icon('x'))}</div>${body}${submit?`<div class="actions">${extra}${btn('close','Cancel','border')}<button class="primary">${submit}</button></div>`:''}<p id="error"></p></form>`
dlg.onclose=()=>{dlg.querySelector('form')?.reset();dlg.onclose=null}
dlg.showModal();refresh()
dlg.querySelector('form').onsubmit=async e=>{
  e.preventDefault()
  const form=e.target,submit=form.querySelector('.primary')
  if(!submit||submit.disabled)return
  submit.disabled=true
  try{
    await callback(Object.fromEntries(new FormData(form)))
    if(form.isConnected&&dlg.open)dlg.close()
    render()
  }catch(err){
    form.querySelector('#error').textContent=err.message
  }finally{submit.disabled=false}
}
}
const disabledPerson=i=>users[i].disabled||(!admin&&i!==person)
const select=(label,key,values,v)=>`<label>${label}<select name="${key}">${v==null?'<option value="">All</option>':''}${values.map((n,i)=>`<option value="${i}" ${key==='person'&&v!=null&&i!==v&&disabledPerson(i)?'disabled':''} ${v===i?'selected':''}>${esc(n)}</option>`).join('')}</select></label>`
const fields=t=>select('Modality','mod',mods,t.mod)+select('Project','project',data.projects,t.project)+select('Status','state',states,t.state)+select('Priority','priority',priorities,t.priority)+select('Assignee','person',data.team,t.person)
const numbers=f=>Object.fromEntries(Object.entries(f).filter(([k,v])=>v!==''&&['mod','project','state','priority','person'].includes(k)).map(([k,v])=>[k,+v]))
const input=(name='')=>`<label>Name<input name="name" required maxlength="75" pattern=".*\\S.*" value="${esc(name)}"></label>`
function reset(){tab=page=section=0;filter={};query=''}
const task=id=>data.tasks.find(t=>t.id===id)
document.onclick=async e=>{
let el=e.target.closest('[data-action]');if(!el)return
let [a,b]=el.dataset.action.split(':'),i=+b,t=task(i)
switch(a){
case 'close':dlg.close();checkSession();return
case 'import':return admin&&modal('Import browser workspace','<p>Copy this browser’s previous projects, tasks, original images and annotations to the server. Tasks without a matching active account will be assigned to you. Existing browser data will remain here as a backup.</p><p id="progress"></p>','Import tasks',async()=>{
  try{await migrate(me,users,$('#progress'))}finally{await refreshWorkspace()}
})
case 'nav':reset();section=i;break
case 'group':filter[section===1?'project':'person']=i;section=0;break
case 'reset':reset();break
case 'mod':if(filter.mod===i)delete filter.mod;else filter.mod=i;page=0;break
case 'tab':tab=i;page=0;break
case 'next':page++;break
case 'prev':page--;break
case 'filters':return modal('Filter tasks','<div class="grid">'+fields(filter)+'</div>','Apply filters',f=>{filter=numbers(f);page=0},btn('clear','Reset'))
case 'clear':dlg.close();filter={};page=0;break
case 'settings':return admin&&settings(dlg,modal)
case 'profile':return modal(me.name,`<p>@${esc(me.username)} · ${admin?'Admin':'Labeler'}</p><div class="actions">${btn('password','Change password','border')}${btn('logout','Sign out','primary')}</div>`)
case 'logout':await api('logout');location.reload();return
case 'password':return modal('Change password','<label>Current password<input type="password" name="current" autocomplete="current-password" required></label>'+password.replace('>Password','>New password')+confirmPassword,'Update password',async f=>{
  if(f.password!==f.confirm)throw Error('Passwords do not match.')
  await api('password',{current:f.current,password:f.password})
})
case 'member':return admin&&userForm()
case 'manage':return admin&&userForm(users[i])
case 'notifications':return modal('Tasks in review',data.tasks.filter(t=>t.state===2).map(t=>btn('open:'+t.id,esc(t.name)+' · TSK-'+t.id,'notice')).join('')||'No tasks in review.')
case 'project':return modal('New project',input(),'Add',async f=>{await api('projects',{name:f.name.trim()});await refreshWorkspace()})
case 'delete':return modal('Delete task?',esc(t.name)+' and its labels will be removed.','Delete',async()=>{await api('tasks/delete',{id:i,revision:t.revision});await refreshWorkspace()})
case 'new':case 'edit':{
let d=t||{mod:filter.mod??0,state:0,priority:1,person:admin&&filter.person!=null&&!disabledPerson(filter.person)?filter.person:person,project:filter.project??0,due:date(7)}
return modal(t?'Edit task':'New task',input(d.name)+'<div class="grid">'+fields(d)+`<label>Due date<input type="date" name="due" required value="${d.due}"></label></div>`+(t?'':`<label>Image · PNG, JPEG or uncompressed DICOM<input required type="file" name="image" accept=".dcm,.dicom,image/png,image/jpeg"></label><p>Use de-identified images only. The server stores the original file, including embedded metadata. Maximum 80 MiB.</p>`),'Save task',async f=>{
let props={...numbers(f),name:f.name.trim(),due:f.due}
props.owner=users[props.person].id
if(t){await api('tasks/edit',{...props,id:t.id,revision:t.revision});return refreshWorkspace()}
if(f.image.size>80*1024*1024)throw Error('Choose a file up to 80 MiB.')
let img=await decode(f.image),c=document.createElement('canvas');c.width=c.height=88;c.getContext('2d').drawImage(img,0,0,88,88)
await upload({...props,preview:c.toDataURL('image/jpeg')},f.image);reset();await refreshWorkspace()
},t&&(admin||t.creator===me.id)?btn('delete:'+i,'Delete','danger'):'')}
case 'open':return viewer(t)
default:return
}render()
}
start()
async function decode(file){
if(/image\/(png|jpeg)/.test(file.type))return createImageBitmap(file)
let ds=dicom.parseDicom(new Uint8Array(await file.arrayBuffer())),u=k=>ds.uint16(k),pixel=ds.elements.x7fe00010,w=u('x00280011'),h=u('x00280010'),bits=u('x00280100'),stored=u('x00280101')||bits
if(!pixel||pixel.encapsulatedPixelData||u('x00280002')!==1||Number(ds.string('x00280008')||1)!==1||![8,16].includes(bits)||!w||!h||w*h>32000000||pixel.length<w*h*bits/8)throw Error('Choose a single-frame, uncompressed 8 or 16-bit grayscale image.')
let c=document.createElement('canvas');c.width=w;c.height=h
let ctx=c.getContext('2d'),im=ctx.createImageData(w,h),values=new Float32Array(w*h),lo=Infinity,hi=-Infinity,sign=u('x00280103'),inverse=ds.string('x00280004')==='MONOCHROME1'
for(let i=0;i<values.length;i++){
let v=(bits===8?ds.byteArray[pixel.dataOffset+i]:ds.byteArrayParser.readUint16(ds.byteArray,pixel.dataOffset+2*i))&((1<<stored)-1)
if(sign&&v>=2**(stored-1))v-=2**stored
values[i]=v;lo=Math.min(lo,v);hi=Math.max(hi,v)
}
for(let i=0;i<values.length;i++){let v=(values[i]-lo)*255/(hi-lo||1);im.data.fill(inverse?255-v:v,i*4,i*4+3);im.data[4*i+3]=255}
ctx.putImageData(im,0,0);return c
}
async function viewer(t){
modal(t.name,'<p>Loading image…</p>')
let img
const loading=dlg.querySelector("form")
try{
t=await api("tasks/read",{id:t.id})

if(t.sample!=null){let sheet=new Image();sheet.src='/scans.png';await sheet.decode();let s=Math.floor(sheet.width/3);img=await createImageBitmap(sheet,s*(t.sample%3),s*Math.floor(t.sample/3),s,s)}
else img=await decode(await scan(t.id))
}catch(e){if(loading.isConnected)$('#error').textContent=e.message||'Unable to open the image.';return}
if(!dlg.open||!loading.isConnected)return
let marks=structuredClone(t.marks),zoom=1,start,box
modal(t.name,`<div class="workspace"><div class="stage"><canvas width="${img.width}" height="${img.height}"></canvas></div><div class="tools"><small>TSK-${t.id} · ${mods[t.mod]} ${t.sample!=null?'· Synthetic demo':''}</small><details id="ai"><summary>${icon('sparkles')} AI labeling</summary>
<p id="destination">Checking provider…</p>
<label>What should AI label?<textarea id="target" maxlength="300" rows="2"></textarea></label>
<p>Use de-identified images only. Check for identifying text in pixels and prompts. Provider fees may apply. Review suggestions for errors. For research only.</p>
<label class="consent"><input type="checkbox" id="consent">I authorize sending this rendered image and prompt to the provider shown above.</label>
<button type="button" id="generate" class="primary">Generate suggestions</button><output aria-live="polite"></output><div id="suggestions"></div></details><label>Rectangle label<input id="label" maxlength="48" value="Region"></label><p>Drag on the scan to draw a box.</p><div class="controls">${btn('minus',icon('zoom-out'))}${btn('plus',icon('zoom-in'))}${btn('undo',icon('undo-2'))}</div><div id="marks"></div>${select('Status','state',states,t.state)}${btn('export',icon('download')+'Export JSON','border')}</div></div>`,'Save changes',async f=>{await api('tasks/annotate',{id:t.id,revision:t.revision,state:+f.state,marks});await refreshWorkspace()})
dlg.className='viewer'
let c=$('canvas'),ctx=c.getContext('2d')
let suggestions=[]
function draw(next=suggestions){
suggestions=next
ctx.drawImage(img,0,0)
let scale=c.width/c.getBoundingClientRect().width
ctx.lineWidth=2*scale;ctx.strokeStyle=ctx.fillStyle='#36f2d6';ctx.font='bold '+14*scale+'px sans-serif'
;[...marks,box].filter(Boolean).forEach(({x,y,w,h,label},i)=>{ctx.strokeRect(x,y,w,h);ctx.fillText(i+1+' '+label,x,Math.max(16*scale,y-4*scale))})
ctx.save()
ctx.strokeStyle=ctx.fillStyle='#ffbd36'
ctx.setLineDash([6*scale,3*scale])
suggestions.forEach(({x,y,w,h},i)=>{ctx.strokeRect(x,y,w,h);ctx.fillText('AI '+(i+1),x,Math.max(16*scale,y-4*scale))})
ctx.restore()
$('#marks').innerHTML=marks.map((m,i)=>btn('remove:'+i,(i+1)+'. '+esc(m.label)+' ×')).join('')
}
function point(e){let r=c.getBoundingClientRect();return [Math.round(Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))*c.width),Math.round(Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))*c.height)]}
c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);start=point(e)}
c.onpointermove=e=>{if(!start)return;let [x,y]=point(e),[a,b]=start;box={x:Math.min(x,a),y:Math.min(y,b),w:Math.abs(x-a),h:Math.abs(y-b),label:$('#label').value.trim()||'Region'};draw()}
c.onpointerup=e=>{c.onpointermove(e);if(box?.w&&box.h)marks.push(box);box=start=null;draw()}
c.onpointercancel=()=>{box=start=null;draw()}
$('.tools').onclick=e=>{let a=e.target.closest('button')?.dataset.action;if(!a)return
if(a==='undo')marks.pop()
if(a.startsWith('remove'))marks.splice(+a.split(':')[1],1)
if(a==='plus'||a==='minus'){zoom=Math.min(5,Math.max(1,zoom+(a==='plus'?.5:-.5)));c.style.maxWidth=c.style.maxHeight=zoom*100+'%';c.style.width=zoom*100+'%';c.style.height='auto';c.style.width='auto';c.style.minWidth=Math.min($('.stage').clientWidth,$('.stage').clientHeight*c.width/c.height)*zoom+'px'}
if(a==='export'){let link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify({task:t.name,id:t.id,modality:mods[t.mod],width:c.width,height:c.height,marks},null,2)],{type:'application/json'}));link.download='TSK-'+t.id+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000)}
draw()}
draw()
setupAI(dlg,img,t,marks,draw)
}
