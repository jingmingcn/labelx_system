import {openSource,orderSeries} from './imaging.mjs'
import {geometry} from './volume.mjs'

const modalities=new Map([['CT',0],['MR',1],['DX',2],['CR',2]])
const validUID=s=>typeof s==='string'&&s.length<=64&&/^[0-9]+(?:\.[0-9]+)+$/.test(s)
export const seriesKey=f=>JSON.stringify([f.patientID,f.studyUID,f.seriesUID])
function studyDate(value){
  if(!/^\d{8}$/.test(value))return ''
  const date=value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6)
  return Number.isFinite(Date.parse(date))&&new Date(date).toISOString().startsWith(date)?date:''
}

// Retain File handles and frame descriptors, never the decoded pixels of an entire folder.
export async function scanFolder(files,progress=()=>{},read=openSource){
  const groups=new Map(),issues=new Map()
  function issue(reason){issues.set(reason,(issues.get(reason)||0)+1)}
  for(const [i,file] of files.entries()){
    progress(i+1,files.length)
    if(/^image\/(jpeg|png)$/.test(file.type)||file.name.toUpperCase()==='DICOMDIR'){
      issue('Not a DICOM image')
      continue
    }
    let frames
    try{({frames}=await read(file))}
    catch(error){issue(error.message||'Invalid or unsupported DICOM file.');continue}
    const f=frames[0]
    if(!f.dicom||!f.patientID||f.patientID.length>64||!validUID(f.studyUID)||!validUID(f.seriesUID)){
      issue('Missing or invalid patient ID, study UID or series UID')
      continue
    }
    const key=seriesKey(f)
    if(!groups.has(key)){
      const number=/^\d{1,12}$/.test(f.seriesNumber)?f.seriesNumber+' · ':''
      groups.set(key,{patient:f.patientID,study:f.studyUID,seriesUID:f.seriesUID,examDate:studyDate(f.studyDate),
        name:f.modality+' '+number+f.seriesUID.slice(-48),mod:modalities.get(f.modality),frames:[],key})
    }
    const group=groups.get(key)
    if(group.mod==null)group.error='Unsupported modality'
    if(group.frames.length+frames.length>10000)group.error='Series exceeds 10,000 frames'
    if(!group.error)for(const frame of frames)group.frames.push({...frame,file})
  }
  for(const group of groups.values()){
    if(group.error)continue
    try{group.ordering=orderSeries(group.frames)}
    catch(error){group.error=error.message;continue}
    if(group.mod!==2&&group.frames.length>1){
      try{group.volume=geometry(group.frames,group.ordering)}
      catch(error){group.warning=error.message}
    }
  }
  const series=[...groups.values()].sort((a,b)=>a.key.localeCompare(b.key))
  return {series,issues}
}
