import {languageSwitch,locale,tr} from './language.js'
import {migrate,hasLegacy} from './storage.js'
import {login,displayName,username,password,confirmPassword} from './login.js'
import {api,settings} from './provider.js'
import {folderDialog} from './folder.js'
import {createSeries} from './series.js'
import {openViewer} from './viewer.js'
import '@fontsource-variable/inter/index.css'
import './style.css'
import {createIcons,Contact,Settings,Sparkles,Layers,ClipboardList,FolderClosed,Users,Bell,ChevronDown,Plus,ScanLine,Brain,Activity,Search,SlidersHorizontal,Ellipsis,ChevronLeft,ChevronRight,X,Download,Trash2,SquareDashed,Undo2,ZoomIn,ZoomOut,Check,ArrowUpRight,CalendarDays,Columns2,LayoutGrid,List} from 'lucide'

const icons={Contact,Settings,Sparkles,Layers,ClipboardList,FolderClosed,Users,Bell,ChevronDown,Plus,ScanLine,Brain,Activity,Search,SlidersHorizontal,Ellipsis,ChevronLeft,ChevronRight,X,Download,Trash2,SquareDashed,Undo2,ZoomIn,ZoomOut,Check,ArrowUpRight,CalendarDays,Columns2,LayoutGrid,List}
const $=s=>document.querySelector(s), icon=n=>`<i data-lucide="${n}"></i>`, refresh=()=>createIcons({icons}),esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const mods=['CT','MRI','X-Ray'],states=['To do','In progress','In review','Completed'],priorities=['High','Medium','Low'],tabs=['All tasks','My tasks','In review','Completed']
function date(offset){let d=new Date();d.setDate(d.getDate()+offset);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
const fmt=d=>new Date(d+'T12:00').toLocaleDateString(locale,{month:'short',day:'numeric',year:'numeric'})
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
  reset();section=3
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
    return `<div>${avatar(index)}<div class="identity"><b translate="no">${esc(u.name)}${u.id===me.id?(locale==='zh-CN'?'（我）':' (you)'):''}</b><small>@${esc(u.username)}</small></div>
      <span class="status ${u.disabled?'s0':u.role==='admin'?'s1':'s3'}">${u.disabled?'Disabled':u.role==='admin'?'Admin':'Labeler'}</span>
      ${btn('group:'+index,count+' tasks')}${admin&&me.id!==u.id?btn('manage:'+i,'Manage','border'):''}</div>`
  }).join('')+'</section>'
}
function userForm(user){
  const roles='<label>Role<select name="role"><option value="labeler">Labeler</option><option value="admin" '+(user?.role==='admin'?'selected':'')+'>Admin</option></select></label>'
  const access='<label>Access<select name="access"><option value="Active">Active</option><option value="Disabled" '+(user?.disabled?'selected':'')+'>Disabled</option></select></label>'
  const resetField='<label>Reset password<input type="password" name="password" autocomplete="new-password" minlength="12" maxlength="256" placeholder="Leave blank to keep current password"></label>'
  modal(user?'Manage @'+user.username:'Create user',user?roles+access+resetField+'<p>Saving will sign this user out.</p>':displayName+username+password+roles+'<p>Admins can manage accounts and AI provider settings.</p>',user?'Save changes':'Create user',async f=>{
    const session=user?await api('users/edit',{id:user.id,role:f.role,disabled:f.access==='Disabled',password:f.password}):await api('users/create',f)
    syncAccounts(session)
  })
}
let patientKey='',patientQuery=''
const patientCode=t=>t.patient||(t.sample!=null?'DEMO-'+String(t.sample+1).padStart(3,'0'):'Unlinked · TSK-'+t.id)
const caseKey=t=>JSON.stringify([t.project,patientCode(t)])
const studyName=t=>(t.sample!=null&&t.study?tr(t.study):t.study)||(t.sample!=null?tr('Synthetic study '+(1+Math.floor((1048-t.id)/9))):tr('Original image'))
const examKey=t=>t.examId??(t.studyUID||studyName(t))
const examCount=n=>locale==='zh-CN'?n+' 次检查':n+(n===1?' exam':' exams')
function patients(){
  const groups=new Map()
  for(const t of data.tasks){
    const k=caseKey(t)
    if(!groups.has(k))groups.set(k,[])
    groups.get(k).push(t)
  }
  const active=groups.get(patientKey)
  const badge=t=>`<span class="badge m${t.mod}">${mods[t.mod]}</span>`
  const thumbImage=t=>t.sample!=null?`<span class="thumb" style="${thumb(t.sample)}"></span>`:`<img class="thumb" src="${esc(t.preview)}">`
  const progress=t=>`${t.reviewed?.length||0}/${t.count||1} reviewed · ${t.labeled||0} labeled`
  if(active){
    const first=active[0]
    const studies=new Map()
    for(const t of active){
      const uid=examKey(t)
      if(!studies.has(uid))studies.set(uid,[])
      studies.get(uid).push(t)
    }
    $('main').innerHTML=btn('patients',icon('chevron-left')+'All patients','back')+
      `<div class="heading"><div><h1 translate="no">${esc(patientCode(first))}</h1><p>${esc(data.projects[first.project])} · ${examCount(studies.size)} · ${active.length} ${locale==='zh-CN'?'个序列':'series'}</p></div>${first.patient?btn('newexam:'+first.id,icon('plus')+'New exam','primary'):btn('edit:'+first.id,'Edit series','primary')}</div>`
    const byDate=(a,b)=>(b[0].examDate||'').localeCompare(a[0].examDate||'')||b[0].id-a[0].id
    for(const study of [...studies.values()].sort(byDate)){
      const ref=study[0]
      $('main').innerHTML+=`<section class="study"><div class="studytitle">
        <div class="exam-summary"><b translate="no">${esc(studyName(ref))}</b>
        <small>${ref.examDate?fmt(ref.examDate)+' · ':''}<span>${study.length} series</span></small>
        <div>${ref.diagnosis?'<span>Diagnosis</span> · <span translate="no">'+esc(ref.diagnosis)+'</span>':'No diagnosis recorded'}</div></div>
        ${ref.canEditExam?btn('editexam:'+ref.id,'Edit exam','border'):''}
        ${ref.examId?btn('addseries:'+ref.id,icon('plus')+'Add series','border'):''}</div>${study.map(t=>`<div class="seriesrow">${thumbImage(t)}<div class="identity"><b translate="no">${esc(t.name)}</b><small>TSK-${t.id} · ${t.count||1} ${locale==='zh-CN'?'张切片':'slices'} · ${esc(data.team[t.person])}</small></div>${badge(t)}<small>${progress(t)}</small><span class="status s${t.state}">${states[t.state]}</span>${t.count>1&&t.mod!==2&&t.hasVolume!==false?btn('volume:'+t.id,'3D volume','border'):''}${btn('open:'+t.id,'Label '+icon('arrow-up-right'),'border')}${btn('edit:'+t.id,icon('ellipsis'))}</div>`).join('')}</section>`
    }
  }else{
    patientKey=''
    $('main').innerHTML+=`<section class="cases"><div class="casebar"><strong>Patient list</strong><label class="search">${icon('search')}<input placeholder="Patient, exam, diagnosis or series" type="search" value="${esc(patientQuery)}"></label></div><div id="caseRows"></div></section>`
    const update=()=>{
      const results=[...groups.values()].filter(series=>series.some(t=>[patientCode(t),studyName(t),t.diagnosis,t.examDate,t.name,mods[t.mod],data.projects[t.project],data.team[t.person]].join(' ').toLowerCase().includes(patientQuery.toLowerCase().trim())))
      $('#caseRows').innerHTML=results.map(series=>{
        const first=series[0],count=series.reduce((n,t)=>n+(t.count||1),0),done=series.reduce((n,t)=>n+(t.reviewed?.length||0),0)
        return btn('patient:'+first.id,`${thumbImage(first)}<span class="identity"><b translate="no">${esc(patientCode(first))}</b><small translate="no">${esc(data.projects[first.project])}</small></span><span class="casebadges">${[...new Set(series.map(badge))].join('')}</span><span class="identity">${examCount(new Set(series.map(examKey)).size)} · <span>${series.length} series · ${count} slices</span><small>${series.filter(t=>t.state===3).length} series complete</small></span><span class="identity"><progress max="${count}" value="${done}"></progress><small>${done} / ${count} slices reviewed</small></span>${icon('chevron-right')}`,'caseitem')
      }).join('')||'<p class="empty">No matching patients. Import a series or check your assignments.</p>'
      refresh()
    }
    $('.search input').oninput=e=>{patientQuery=e.target.value;update()}
    update()
  }
}
function examFields(t={}){
  return `<div class="grid"><label>Exam reference<input name="study" maxlength="100" placeholder="e.g. Baseline" value="${esc(t.study||'')}" required></label>
    <label>Exam date<input name="examDate" type="date" value="${esc(t.examDate||'')}"></label></div>
    <label>Diagnosis (optional)<input name="diagnosis" maxlength="500" value="${esc(t.diagnosis||'')}"></label>`
}
function seriesForm(t,existing,newExam=false){
  const d=t||{mod:filter.mod??0,state:0,priority:1,person:admin&&filter.person!=null&&!disabledPerson(filter.person)?filter.person:person,project:existing?.project??filter.project??0,due:date(7)}
  const patient=t?.patient||existing?.patient||''
  const exam=t?.examId?t:newExam?null:existing
  const reference=exam?`<label>Exam reference<input name="study" readonly value="${esc(exam.study)}"></label>`:t?'<label>Exam reference<input name="study" maxlength="100" required></label>':''
  const body=`<div class="grid"><label>Coded patient ID<input name="patient" maxlength="64" placeholder="e.g. P-001" value="${esc(patient)}" ${existing?'readonly':''} required></label>${reference}</div>`+
    (t&&exam?'<p>Changing the patient or project moves this series to a new exam without the previous diagnosis or date. The old exam is removed if empty.</p>':'')+
    (!exam&&!t?examFields():'')+input(d.name).replace('>Name','>Series / task name')+
    '<div class="grid">'+fields(d)+`<label>Due date<input type="date" name="due" required value="${d.due}"></label></div>`+
    (t?'':`<label>Series files · select one or more slices<input required type="file" name="image" multiple></label>
    <p>Choose one series of single-frame or multi-frame monochrome DICOM (native, JPEG, JPEG-LS, JPEG 2000 or RLE), or numbered PNG/JPEG images. Use de-identified files only. Original metadata is stored. Limit 512 MiB per multi-frame file or 80 MiB per single image.</p><p id="progress" role="status"></p>`)
  modal(t?'Edit series':newExam?'New exam':existing?'Add series':'Import series',body,t?'Save changes':'Upload series',async f=>{
    const props={...numbers(f),name:f.name.trim(),due:f.due,patient:f.patient.trim(),study:f.study.trim()}
    if(existing)props.project=existing.project
    if(!t)Object.assign(props,exam?{parentTask:exam.id,examId:exam.examId}:{newExam:true,examDate:f.examDate,diagnosis:f.diagnosis})
    if(!props.patient||!props.study||!props.name)throw Error('Enter a patient ID, study and series name.')
    props.owner=users[props.person].id
    if(t)await api('tasks/edit',{...props,mod:t.count?t.mod:props.mod,id:t.id,revision:t.revision})
    else{
      const form=dlg.querySelector('form')
      const files=[...form.elements.image.files]
      const block=e=>e.preventDefault()
      dlg.addEventListener('cancel',block)
      for(const el of form.elements)el.disabled=true
      try{await createSeries(props,files,$('#progress'))}
      finally{
        dlg.removeEventListener('cancel',block)
        for(const el of form.elements)el.disabled=false
        if(existing)form.elements.project.disabled=true
        $('#progress').textContent=''
      }
    }
    await refreshWorkspace()
    if(section===3)patientKey=caseKey(props)
    else reset()
  },t&&(admin||t.creator===me.id)?btn('delete:'+t.id,'Delete','danger'):'')
  dlg.className='series-form'
  if(existing)dlg.querySelector('[name=project]').disabled=true
  if(t?.count)dlg.querySelector('[name=mod]').disabled=true
}
function render(){
if(!me)return

$('header').innerHTML=`<nav><strong><span>${icon('layers')}</span>Voxel</strong>${btn('nav:3',icon('contact')+'Patients',section===3?'active':'')}${['Tasks','Projects','Team'].map((n,i)=>btn('nav:'+i,icon(['clipboard-list','folder-closed','users'][i])+n,i===section?'active':'')).join('')}<aside>${languageSwitch}${admin?`<button type="button" title="LLM settings" aria-label="LLM settings" data-action="settings">${icon('settings')}</button>`:''}${btn('notifications' ,icon('bell')+'<b></b>','bell')}${btn('profile',avatar(person)+icon('chevron-down'))}</aside></nav>`
$('main').innerHTML=`<div class="heading"><div><h1>${['Task dashboard','Projects','Team','Patients'][section]}</h1><p>${['Manage and track your medical image labeling tasks.','Organize labeling tasks by project.','View users, roles and assigned tasks.','Select a patient to review studies and label image series.'][section]}</p></div>${section===3?'<div class="import-actions">'+btn('folder',icon('folder-closed')+'Import DICOM folder','border'):''}${section===2&&!admin?'':btn(['new','project','member','new'][section],icon('plus')+['New task','New project','Create user','Import series'][section],'primary')}${section===3?'</div>':''}</div>`
if((!section||section===3)&&admin&&hasLegacy())$('main').innerHTML+='<section class="migration">Previous browser workspace found.'+btn('import','Import local tasks','border')+'</section>'
if(section===3){patients();refresh();return}
if(section===2){$('main').innerHTML+=teamView();refresh();return}
if(section){$('main').innerHTML+='<div class="collection">'+(section===1?data.projects:data.team).map((n,i)=>btn('group:'+i,(section===1?icon('folder-closed'):avatar(i))+'<span translate="no">'+esc(n)+'</span>'+`<small>${data.tasks.filter(t=>t[section===1?'project':'person']===i).length} tasks</small>`)).join('')+'</div>';refresh();return}
$('main').innerHTML+=`<div class="cards">${mods.map((m,i)=>{let list=data.tasks.filter(t=>t.mod===i);return btn('mod:'+i,`<span class="scan" style="${thumb(i)}"></span><span class="modtitle">${icon(['scan-line','brain','activity'][i])}${m}</span><span class="total">${list.length} <small>tasks</small></span><span class="summary">${list.filter(t=>t.state===1).length} in progress <em>·</em> ${list.filter(t=>t.state===2).length} in review</span>`,'card m'+i+(filter.mod===i?' selected':''))}).join('')}</div>
<section><div class="bar"><div id="tabs"></div><label class="search">${icon('search')}<input type="search" placeholder="Search tasks..." value="${esc(query)}"></label>${btn('filters',icon('sliders-horizontal')+'Filters'+(Object.keys(filter).length?' ('+Object.keys(filter).length+')':''),'border')}</div><div id="results"></div></section>`
$('.search input').oninput=e=>{query=e.target.value;page=0;rows()};rows()
}
function rows(){
let matches=(t,i)=>!i||[false,t.person===person,t.state===2,t.state===3][i]
let list=data.tasks.filter(t=>Object.entries(filter).every(([k,v])=>t[k]===v)&&[t.name,patientCode(t),studyName(t),'TSK-'+t.id,mods[t.mod],data.team[t.person],data.projects[t.project]].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
$('#tabs').innerHTML=tabs.map((n,i)=>btn('tab:'+i,n+'<small>'+list.filter(t=>matches(t,i)).length+'</small>',tab===i?'active':'')).join('')
list=list.filter(t=>matches(t,tab));page=Math.min(page,Math.max(0,Math.ceil(list.length/8)-1))
$('#results').innerHTML=`<div class="scroll"><table><thead><tr>${['Task name','Modality','Status','Priority','Assignee','Due date',''].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${list.slice(page*8,page*8+8).map(t=>`<tr data-action="open:${t.id}"><td><button class="name">${t.sample!=null?`<span class="thumb" style="${thumb(t.sample)}"></span>`:t.preview?`<img class="thumb" src="${esc(t.preview)}">`:icon('scan-line')}<span><span translate="no">${esc(t.name)}</span><small>${esc(patientCode(t))} · ${t.count||1} ${locale==='zh-CN'?'张切片':'slices'} · TSK-${t.id}</small></span></button></td><td><span class="badge m${t.mod}">${mods[t.mod]}</span></td><td><span class="status s${t.state}">${states[t.state]}</span></td><td><span class="priority p${t.priority}"><i></i><i></i><i></i></span>${priorities[t.priority]}</td><td><div class="person" translate="no">${avatar(t.person)}${esc(data.team[t.person])}</div></td><td>${fmt(t.due)}</td><td>${btn('edit:'+t.id,icon('ellipsis'),'edit')}</td></tr>`).join('')}</tbody></table></div>${list.length?'':'<p class="empty">No matching tasks. '+btn('reset','Clear filters')+'</p>'}<footer>Showing ${list.length?page*8+1:0}–${Math.min(page*8+8,list.length)} of ${list.length} tasks <aside><button data-action="prev" ${page?'':'disabled'}>${icon('chevron-left')}</button>${page+1}<button data-action="next" ${list.length>(page+1)*8?'':'disabled'}>${icon('chevron-right')}</button></aside></footer>`
refresh()
}
function modal(title,body,submit,callback,extra=''){
dlg.className='';dlg.innerHTML=`<form><div class="title"><h2>${esc(title)}</h2>${btn('close',icon('x'))}</div>${body}${submit?`<div class="actions">${extra}${btn('close','Cancel','border')}<button class="primary">${submit}</button></div>`:''}<p id="error"></p></form>`
dlg.onclose=()=>{dlg.querySelector('form')?.reset();dlg.onclose=null}
dlg.showModal();refresh()
dlg.querySelector('form').onsubmit=async e=>{
  e.preventDefault()
  const form=e.target,submit=form.querySelector('.actions .primary')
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
const select=(label,key,values,v)=>`<label>${label}<select name="${key}">${v==null?'<option value="">All</option>':''}${values.map((n,i)=>`<option value="${i}" ${key==='person'&&v!=null&&i!==v&&disabledPerson(i)?'disabled':''} ${v===i?'selected':''}${["person","project"].includes(key)?' translate="no"':''}>${esc(n)}</option>`).join('')}</select></label>`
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
case 'nav':reset();section=i;patientKey=patientQuery='';break
case 'patients':patientKey='';break
case 'patient':patientKey=caseKey(t);break
case 'folder':return folderDialog({dlg,modal,esc,tasks:data.tasks,users,
  fields:select('Project','project',data.projects,filter.project??0)+select('Assignee','person',data.team,person)+
    `<label>Due date<input type="date" name="due" required value="${date(7)}"></label>`,
  refresh:async()=>{patientKey=patientQuery='';await refreshWorkspace();render()}})
case 'newexam':return seriesForm(null,t,true)
case 'editexam':return modal('Edit exam',examFields(t),'Save changes',async f=>{
  await api('tasks/exam',{...f,id:t.id,revision:t.revision,examId:t.examId,examRevision:t.examRevision})
  await refreshWorkspace()
})
case 'addseries':return seriesForm(null,t)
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
case 'delete':return modal('Delete task?',esc(t.name)+tr(' and its labels will be removed.'),'Delete',async()=>{await api('tasks/delete',{id:i,revision:t.revision});await refreshWorkspace()})
case 'new':case 'edit':return seriesForm(t)
case 'volume':case 'open':return openViewer(t,{startVolume:a==='volume',dlg,esc,modal,mods,states,patientCode,studyName,icon,refresh,refreshWorkspace,render})
default:return
}render()
}
start()
