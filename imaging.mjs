import dicom from 'dicom-parser'

const fail=message=>{throw Error(message)}
const finite=(v,n)=>v?.length===n&&v.every(Number.isFinite)
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0)
export function orderSeries(frames){
  const first=frames[0]
  for(const key of ['patientID','studyUID','seriesUID','modality','width','height','dicom']){
    if(frames.some(f=>f[key]!==first[key]))fail('Choose one patient, study and series with matching dimensions and modality.')
  }
  const uids=frames.map(f=>f.uid).filter(Boolean)
  if(new Set(uids).size!==uids.length)fail('This selection contains duplicate DICOM instances.')
  if(frames.length===1)return 'Single image'
  if(first.dicom){
    if(frames.some(f=>f.orientation||f.xyz)){
      if(!frames.every(f=>finite(f.orientation,6)&&finite(f.xyz,3)&&
        f.orientation.every((v,i)=>Math.abs(v-first.orientation[i])<0.001)))
        fail('Mixed or incomplete slice geometry. Separate localizers and different acquisition planes.')
      const [a,b,c,d,e,f]=first.orientation
      const normal=[b*f-c*e,c*d-a*f,a*e-b*d]
      if(Math.abs(dot(normal,normal)-1)>.01)fail('Invalid DICOM orientation.')
      for(const item of frames)item.position=dot(item.xyz,normal)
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

export function parseSlice(bytes,decode=false){
  let ds
  try{ds=dicom.parseDicom(bytes)}catch{fail('Not a supported DICOM dataset. Select single-frame, uncompressed grayscale DICOM files.')}
  const str=k=>ds.string(k)?.trim()||''
  const num=k=>str(k)?Number(str(k).split('\\')[0]):null
  const vector=k=>str(k)?str(k).split('\\').map(Number):null
  const u=k=>ds.uint16(k)
  const pixel=ds.elements.x7fe00010,width=u('x00280011'),height=u('x00280010'),bits=u('x00280100'),stored=u('x00280101')||bits
  const photo=str('x00280004')
  if(!pixel||pixel.encapsulatedPixelData||u('x00280002')!==1||Number(str('x00280008')||1)!==1||
    ![8,16].includes(bits)||stored>bits||!width||!height||width*height>32000000||
    pixel.length<width*height*bits/8||!['MONOCHROME1','MONOCHROME2'].includes(photo))
    fail('Use single-frame uncompressed grayscale DICOM, 8 or 16 bits, up to 32 megapixels.')
  const spacing=vector('x00280030')
  const info={width,height,dicom:true,modality:str('x00080060'),patientID:str('x00100020'),
    studyUID:str('x0020000d'),seriesUID:str('x0020000e'),uid:str('x00080018'),instance:num('x00200013'),
    orientation:vector('x00200037'),xyz:vector('x00200032'),
    spacing:finite(spacing,2)&&spacing.every(v=>v>0)?spacing:null}
  if(!decode)return info
  const values=new Float32Array(width*height)
  const sign=u('x00280103'),slope=num('x00281053')??1,intercept=num('x00281052')??0
  let lo=Infinity,hi=-Infinity
  for(let i=0;i<values.length;i++){
    let v=(bits===8?ds.byteArray[pixel.dataOffset+i]:ds.byteArrayParser.readUint16(ds.byteArray,pixel.dataOffset+2*i))&((1<<stored)-1)
    if(sign&&v>=2**(stored-1))v-=2**stored
    v=v*slope+intercept
    values[i]=v;lo=Math.min(lo,v);hi=Math.max(hi,v)
  }
  const center=num('x00281050'),ww=num('x00281051')
  return {...info,values,inverse:photo==='MONOCHROME1',lo,hi,
    hu:info.modality==='CT'&&!!str('x00281052')&&!!str('x00281053')&&['','HU'].includes(str('x00281054')),
    window:ww>=1&&Number.isFinite(center)?[ww,center]:[hi-lo+1,(hi+lo+1)/2]}
}

export async function readFrame(file,pixels=false){
  if(file.size>80*1024*1024)fail('Each slice must be at most 80 MiB.')
  if(!/^image\/(png|jpeg)$/.test(file.type))return parseSlice(new Uint8Array(await file.arrayBuffer()),pixels)
  const bitmap=await createImageBitmap(file)
  const {width,height}=bitmap
  if(width*height>32000000){bitmap.close();fail('Maximum 32 megapixels per slice.')}
  if(!pixels){bitmap.close();return {width,height,dicom:false}}
  return fromBitmap(bitmap)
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
