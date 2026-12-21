import {api} from './provider.js'

async function request(route,type,body,signal){
  const res=await fetch('/api/tasks/'+route,{method:'POST',headers:{'Content-Type':type},body,signal})
  if(res.status===401)location.reload()
  if(!res.ok)throw Error((await res.json()).error||'Unable to access task.')
  return res
}
export async function scan(id,slice=0,parts=1,signal){
  const blobs=[]
  for(let part=0;part<parts;part++){
    const res=await request('image','application/json',JSON.stringify({id,slice,part}),signal)
    blobs.push(await res.blob())
  }
  return parts===1?blobs[0]:new Blob(blobs,{type:'application/dicom'})
}
export async function upload(props,file,importing=false,route=null){
  if(file?.size>80*1024*1024)throw Error('Choose a file up to 80 MiB.')
  const mime=['image/jpeg','image/png'].includes(file?.type)?file.type:'application/dicom'
  const content=new Blob([JSON.stringify({...props,mime})+'\n',file||''])
  return (await request(route||(importing?'import':'create'),'application/octet-stream',content)).json()
}

// Read-only access to the older local workspace. New writes go to the server.
function oldFile(id){
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('voxel')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      try{
        const r=db.transaction('images').objectStore('images').get(id)
        r.onsuccess=()=>resolve(r.result)
        r.onerror=()=>reject(r.error)
      }catch(e){reject(e)}
      finally{db.close()}
    }
  })
}
export function hasLegacy(){
  return !!localStorage.voxel&&!localStorage.voxelImported
}
export async function migrate(me,users,progress){
  const old=JSON.parse(localStorage.voxel)
  const source=localStorage.voxelImportId||crypto.randomUUID()
  localStorage.voxelImportId=source
  const owners=new Map(users.filter(u=>!u.disabled).map(u=>[old.accounts?.[u.id],u.id]))
  for(const name of old.projects)await api('projects',{name})
  const missing=[]
  for(const [i,t] of old.tasks.entries()){
    progress.textContent='Importing '+(i+1)+' of '+old.tasks.length+'…'
    const file=t.sample==null?await oldFile(t.id):null
    if(t.sample==null&&!file){missing.push(t.id);continue}
    const owner=owners.get(t.person)||me.id
    await upload({...t,source:source+':'+t.id,owner,projectName:old.projects[t.project]},file,true)
  }
  if(missing.length)throw Error('Imported available tasks. Missing local files for tasks '+missing.join(', ')+'.')
  localStorage.voxelImported='yes'
}
