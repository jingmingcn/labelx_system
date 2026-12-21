import {codecFor,decompress} from './codecs.mjs'
import dicom from 'dicom-parser'

const fail=message=>{throw Error(message)}
const finite=(v,n)=>v?.length===n&&v.every(Number.isFinite)
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export function orderSeries(frames){
  const first=frames[0]
  for(const key of ['patientID','studyUID','seriesUID','modality','width','height','dicom']){
    if(frames.some(f=>f[key]!==first[key]))fail('Choose one patient, study and series with matching dimensions and modality.')
  }
  const uids=frames.filter(f=>f.uid).map(f=>f.uid+'#'+(f.frameNumber||1))
  if(new Set(uids).size!==uids.length)fail('This selection contains duplicate DICOM instances.')
  if(frames.length===1)return 'Single image'
  if(first.dicom){
    const oneFile=first.file?frames.every(f=>f.file===first.file):first.uid&&frames.every(f=>f.uid===first.uid)
    if(oneFile&&(frames.some(f=>f.temporal!==first.temporal)||frames.every(f=>!f.xyz)))return 'Frame order'
    if(frames.some(f=>f.orientation||f.xyz)){
      if(!frames.every(f=>finite(f.orientation,6)&&finite(f.xyz,3)&&
        f.orientation.every((v,i)=>Math.abs(v-first.orientation[i])<0.001)))
        fail('Mixed or incomplete slice geometry. Separate localizers and different acquisition planes.')
      const [a,b,c,d,e,f]=first.orientation
      const normal=[b*f-c*e,c*d-a*f,a*e-b*d]
      if(Math.abs(dot(normal,normal)-1)>.01)fail('Invalid DICOM orientation.')
      for(const item of frames)item.position=dot(item.xyz,normal)
      if(oneFile&&new Set(frames.map(f=>f.position)).size!==frames.length)return 'Frame order'
      frames.sort((x,y)=>x.position-y.position)
      if(frames.some((x,i)=>i&&Math.abs(x.position-frames[i-1].position)<0.0001))
        fail('Repeated slice positions. Import each temporal phase or echo separately.')
      return 'Image position'
    }
    if(frames.every(f=>Number.isFinite(f.instance))&&new Set(frames.map(f=>f.instance)).size===frames.length){
      frames.sort((a,b)=>a.instance-b.instance)
      return 'Instance number'
    }
    fail('Cannot order DICOM slices without position or distinct instance numbers.')
  }
  frames.sort((a,b)=>a.file.name.localeCompare(b.file.name,'en',{numeric:true}))
  return 'Numeric filename'
}

function item(ds,key,i=0){return ds?.elements[key]?.items?.[i]?.dataSet}
function offsets(ds,pixel,n){
  const fragments=pixel.fragments
  if(!fragments?.length)fail('Missing compressed frame data.')
  if(pixel.basicOffsetTable?.length===n)return pixel.basicOffsetTable
  const extended=ds.elements.x7fe00001
  if(extended?.length===8*n){
    const view=new DataView(ds.byteArray.buffer,ds.byteArray.byteOffset+extended.dataOffset,extended.length)
    return Array.from({length:n},(_,i)=>Number(view.getBigUint64(i*8,true)))
  }
  if(n===1)return [0]
  if(fragments.length===n)return fragments.map(f=>f.offset)
  const table=dicom.createJPEGBasicOffsetTable(ds,pixel)
  if(table.length!==n)fail('Cannot locate all compressed frames.')
  return table
}

export function dicomSource(bytes){
  let ds
  try{ds=dicom.parseDicom(bytes)}catch{fail('Invalid or unsupported DICOM file.')}
  const str=k=>ds.string(k)?.trim()||''
  const pixel=ds.elements.x7fe00010,width=ds.uint16('x00280011'),height=ds.uint16('x00280010')
  const bits=ds.uint16('x00280100'),stored=ds.uint16('x00280101')??bits,sign=ds.uint16('x00280103')
  const photo=str('x00280004'),count=Number(str('x00280008')||1),length=width*height
  if(!pixel||ds.uint16('x00280002')!==1||![8,16].includes(bits)||stored<1||stored>bits||!length||
     length>32000000||!Number.isInteger(count)||count<1||count>10000||!['MONOCHROME1','MONOCHROME2'].includes(photo))
    fail('Use 8 or 16-bit monochrome DICOM, up to 32 megapixels per frame and 10,000 frames.')
  const codec=pixel.encapsulatedPixelData?codecFor(str('x00020010')):null
  const table=codec?offsets(ds,pixel,count):null
  if(table){
    const starts=new Set(pixel.fragments.map(f=>f.offset))
    if(table[0]!==0||table.some((off,i)=>!starts.has(off)||(i>0&&off<=table[i-1])))fail('Cannot locate all compressed frames.')
  }
  const totalBytes=length*count*bits/8
  if(!codec&&(pixel.length<totalBytes||pixel.dataOffset+totalBytes>ds.byteArray.length))fail('Incomplete DICOM pixel data.')
  const shared=item(ds,'x52009229')
  const common={width,height,dicom:true,sopClass:str('x00080016'),frameCount:count,modality:str('x00080060'),patientID:str('x00100020'),
    studyDate:str('x00080020'),seriesNumber:str('x00200011'),studyUID:str('x0020000d'),seriesUID:str('x0020000e'),uid:str('x00080018'),frameOfReference:str('x00200052'),
    instance:str('x00200013')?Number(str('x00200013')):null}
  const frames=Array.from({length:count},(_,i)=>{
    const per=item(ds,'x52009230',i)
    const value=(group,key)=>item(per,group)?.string(key)?.trim()||item(shared,group)?.string(key)?.trim()||str(key)
    const vector=(group,key)=>value(group,key)?value(group,key).split('\\').map(Number):null
    const num=(group,key)=>value(group,key)?Number(value(group,key).split('\\')[0]):null
    const spacing=vector('x00289110','x00280030')
    const slope=num('x00289145','x00281053'),intercept=num('x00289145','x00281052')
    if(!Number.isFinite(slope??1)||!Number.isFinite(intercept??0))fail('Invalid DICOM rescale parameters.')
    const temporal=item(per,'x00209111')?.uint32('x00209128')??(str('x00200100')||((str('x00181063')||str('x00181065'))?i+1:null))
    return {...common,frameNumber:i+1,temporal,orientation:vector('x00209116','x00200037'),
      xyz:vector('x00209113','x00200032'),thickness:num('x00289110','x00180050'),step:num('x00289110','x00180088'),
      spacing:finite(spacing,2)&&spacing.every(v=>v>0)?spacing:null,
      slope:slope??1,intercept:intercept??0,center:num('x00289132','x00281050'),ww:num('x00289132','x00281051'),
      hu:common.modality==='CT'&&slope!=null&&intercept!=null&&['','HU'].includes(value('x00289145','x00281054'))}
  })
  function decode(i=0){
    const info=frames[i]
    if(!info)fail('Slice outside series.')
    function rescale(samples){
      const {slope,intercept,ww,center}=info,values=new Float32Array(length)
      const start=pixel.dataOffset+i*length*bits/8
      let lo=Infinity,hi=-Infinity
      for(let j=0;j<length;j++){
        let v=(samples?samples[j]:bits===8?ds.byteArray[start+j]:ds.byteArrayParser.readUint16(ds.byteArray,start+2*j))&((1<<stored)-1)
        if(sign&&v>=2**(stored-1))v-=2**stored
        v=v*slope+intercept
        values[j]=v;lo=Math.min(lo,v);hi=Math.max(hi,v)
      }
      return {...info,values,inverse:photo==='MONOCHROME1',lo,hi,
        window:ww>=1&&Number.isFinite(center)?[ww,center]:[hi-lo+1,(hi+lo+1)/2]}
    }
    if(!codec)return rescale()
    const data=dicom.readEncapsulatedImageFrame(ds,pixel,i,table)
    return decompress(codec,data,width,height,bits).then(rescale)
  }
  return {frames,decode}
}

export function parseSlice(bytes,decode=false,index=0){
  const source=dicomSource(bytes)
  return decode?source.decode(index):source.frames[index]
}

export async function openSource(file){
  const large=file.size>80*1024*1024
  if(file.size>512*1024*1024)fail('Maximum 512 MiB per multi-frame DICOM file.')
  if(!/^image\/(png|jpeg)$/.test(file.type)){
    const source=dicomSource(new Uint8Array(await file.arrayBuffer()))
    if(large&&source.frames.length===1)fail('Maximum 80 MiB per single image.')
    return source
  }
  if(large)fail('Maximum 80 MiB per single image.')
  const bitmap=await createImageBitmap(file)
  const {width,height}=bitmap
  bitmap.close()
  if(width*height>32000000)fail('Maximum 32 megapixels per slice.')
  return {frames:[{width,height,dicom:false}],decode:async()=>fromBitmap(await createImageBitmap(file))}
}

export async function readFrame(file,pixels=false,index=0){
  const source=await openSource(file)
  return pixels?source.decode(index):source.frames[index]
}

export function fromBitmap(bitmap){
  const {width,height}=bitmap
  const canvas=document.createElement('canvas')
  canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d')
  ctx.drawImage(bitmap,0,0)
  bitmap.close()
  const {data}=ctx.getImageData(0,0,width,height)
  const values=new Uint8Array(width*height)
  for(let i=0;i<values.length;i++)values[i]=Math.round(.299*data[4*i]+.587*data[4*i+1]+.114*data[4*i+2])
  return {width,height,values,original:data,lo:0,hi:255,window:[256,128]}
}

export function renderPixels(frame,canvas,[ww,wc],invert=false){
  const {width,height,values,inverse,original}=frame
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
  const ctx=canvas.getContext('2d')
  const image=ctx.createImageData(width,height)
  const data=image.data
  const multiplier=255/Math.max(1,ww-1)
  const bias=127.5-(wc-.5)*multiplier
  const flip=!!inverse!==invert
  for(let i=0,j=0;i<values.length;i++,j+=4){
    let v=ww===1?(values[i]>wc-.5?255:0):values[i]*multiplier+bias
    if(original&&ww===256&&wc===128&&!invert){
      data[j]=original[j];data[j+1]=original[j+1];data[j+2]=original[j+2]
    }else data[j]=data[j+1]=data[j+2]=flip?255-v:v
    data[j+3]=255
  }
  ctx.putImageData(image,0,0)
}

export function measurement(mark,spacing){
  const {kind,points:p,w,h}=mark
  const [sy,sx]=spacing||[1,1],unit=spacing?'mm':'px'
  const vec=(a,b)=>[(a[0]-b[0])*sx,(a[1]-b[1])*sy]
  if(kind==='line')return Math.hypot(...vec(p[0],p[1])).toFixed(1)+' '+unit
  if(kind==='angle'){
    if(p.length<3)return ''
    const u=vec(p[0],p[1]),v=vec(p[2],p[1])
    if(!Math.hypot(...u)||!Math.hypot(...v))return ''
    return (Math.atan2(Math.abs(u[0]*v[1]-u[1]*v[0]),dot(u,v))*180/Math.PI).toFixed(1)+'°'
  }
  let area
  if(!kind||kind==='rect'||kind==='ellipse')area=w*h*(kind==='ellipse'?Math.PI/4:1)
  if(kind==='polygon'||kind==='freehand')area=Math.abs(p.reduce((s,a,i)=>{
    const b=p[(i+1)%p.length]
    return s+a[0]*b[1]-a[1]*b[0]
  },0))/2
  return area!=null?(area*sx*sy).toFixed(1)+' '+unit+'²':''
}
