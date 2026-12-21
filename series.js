import {buildVolume,project} from './volume.mjs'
import {tr} from './language.js'
import {api} from './provider.js'
import {upload} from './storage.js'
import {openSource,readFrame,orderSeries,renderPixels} from './imaging.mjs'

export async function createSeries(props,files,progress){
  if(!files.length||files.length>10000)throw Error('Select between 1 and 10,000 slices from one series.')
  const frames=[]
  for(const [index,file] of files.entries()){
    progress.textContent='Checking slice '+(index+1)+' / '+files.length
    const source=await openSource(file)
    if(frames.length+source.frames.length>10000)throw Error('Select between 1 and 10,000 slices from one series.')
    for(const info of source.frames)frames.push({...info,file})
  }
  const ordering=orderSeries(frames)
  const {modality}=frames[0]
  if(modality&&['CT','MR','DX','CR'].includes(modality)&&props.mod!==({CT:0,MR:1,DX:2,CR:2}[modality]))
    throw Error('The selected modality does not match the DICOM series ('+modality+').')
  return storeSeries(props,frames,ordering,progress)
}

export async function importGroup(group,defaults,progress){
  const {patient,study,examDate,name,mod,frames,ordering,volume}=group
  return storeSeries({...defaults,patient,study,examDate,name,mod,folderImport:true,hasVolume:!!volume},frames,ordering,progress)
}

async function storeSeries(props,frames,ordering,progress){
  const {studyUID,seriesUID}=frames[0]
  const thumb=document.createElement('canvas'),ctx=thumb.getContext('2d')
  thumb.width=thumb.height=88
  if(props.hasVolume){
    let file,source
    const volume=await buildVolume(frames,ordering,async i=>{
      const f=frames[i]
      if(file!==f.file){
        file=f.file
        source=await openSource(file)
      }
      return source.decode(f.frameNumber-1)
    },(n,total)=>{progress.textContent=tr('Building volume')+' · '+n+' / '+total})
    const pixels=project(volume,{size:88,yaw:.55,pitch:-.36,zoom:1.2,cut:0,mode:'volume',
      threshold:volume.hu ? .43 : .2,opacity:42,low:volume.low,high:volume.high,fast:false})
    ctx.putImageData(new ImageData(pixels,88,88),0,0)
  }else{
    const middleInfo=frames[Math.floor(frames.length/2)]
    const middle=await readFrame(middleInfo.file,true,(middleInfo.frameNumber||1)-1)
    const full=document.createElement('canvas')
    renderPixels(middle,full,middle.window)
    ctx.drawImage(full,0,0,88,88)
  }
  const batch=crypto.randomUUID()
  try{
    const groups=new Map()
    for(const [idx,f] of frames.entries()){
      const {file,width,height,uid,instance,position,spacing,frameNumber,step,temporal,frameOfReference,orientation,xyz}=f
      if(!groups.has(file))groups.set(file,[])
      groups.get(file).push({idx,width,height,uid,instance,position,spacing,frameNumber,step,temporal,frameOfReference,orientation,xyz})
    }
    let idx=0
    for(const [file,items] of groups){
      progress.textContent='Uploading '+(idx+1)+' / '+groups.size+' · '+tr(ordering)
      const props=groups.size===frames.length?items[0]:{frames:items}
      if(file.size>80*1024*1024){
        const chunk=16*1024*1024,parts=Math.ceil(file.size/chunk)
        for(let part=0;part<parts;part++){
          progress.textContent='Uploading '+(idx+1)+' / '+groups.size+' · '+(part+1)+' / '+parts
          await upload({...(part?{}:props),batch,idx,part,parts},file.slice(part*chunk,(part+1)*chunk),false,'slice')
        }
      }else await upload({...props,batch,idx},file,false,'slice')
      idx++
    }
    return await api('tasks/commit',{...props,batch,count:frames.length,ordering,studyUID,seriesUID,preview:thumb.toDataURL('image/jpeg')})
  }catch(error){
    await api('tasks/cancel',{batch}).catch(()=>{})
    throw error
  }
}
