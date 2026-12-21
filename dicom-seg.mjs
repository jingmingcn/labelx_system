import dicom from 'dicom-parser'
import {check,dot,same,subtract,tooMany} from './mask-space.mjs'

const segClass='1.2.840.10008.5.1.4.1.1.66.4'
const explicit='1.2.840.10008.1.2.1'
const invalid='Use an uncompressed binary DICOM SEG.'
const refs='DICOM SEG requires matching study, series, frame of reference and source image identifiers.'
const uid=()=>'2.25.'+BigInt('0x'+crypto.randomUUID().replaceAll('-',''))
const validUID=s=>typeof s==='string'&&s.length<=64&&/^[0-9]+(?:\.[0-9]+)+$/.test(s)
const encoder=new TextEncoder()
function concat(parts){
  const out=new Uint8Array(parts.reduce((sum,v)=>sum+v.length,0))
  let i=0
  for(const v of parts){out.set(v,i);i+=v.length}
  return out
}
const short=n=>Uint8Array.of(n,n>>>8)
const long=n=>Uint8Array.of(n,n>>>8,n>>>16,n>>>24)
const tag=n=>concat([short(n>>>16),short(n)])
const item=data=>concat([tag(0xfffee000),long(data.length),data])
function field(id,vr,value){
  let bytes
  if(vr==='SQ')bytes=concat(value.map(item))
  else if(vr==='US')bytes=short(value)
  else if(vr==='UL')bytes=concat([value].flat().map(long))
  else if(vr==='AT')bytes=tag(value)
  else if(vr==='OB')bytes=value
  else{
    const text=Array.isArray(value)?value.map(n=>String(+n.toPrecision(12))).join('\\'):String(value)
    bytes=encoder.encode(text)
  }
  if(bytes.length%2)bytes=concat([bytes,Uint8Array.of(vr==='UI'||vr==='OB'?0:32)])
  const length=['OB','SQ'].includes(vr)?concat([short(0),long(bytes.length)]):short(bytes.length)
  return concat([tag(id),encoder.encode(vr),length,bytes])
}
const ds=(...elements)=>concat(elements.filter(Boolean).sort((a,b)=>a[0]-b[0]).map(args=>field(...args)))
const seq=(id,...items)=>[id,'SQ',items]
const code=(id,value,scheme,meaning)=>seq(id,ds([0x00080100,'SH',value],[0x00080102,'SH',scheme],[0x00080104,'LO',meaning]))
const source=f=>[[0x00081150,'UI',f.sopClass],[0x00081155,'UI',f.uid]]
function identifiers(frames){
  const first=frames[0]
  check(frames.every(f=>[f.uid,f.sopClass,f.studyUID,f.seriesUID,f.frameOfReference].every(validUID)&&
    f.studyUID===first.studyUID&&f.seriesUID===first.seriesUID&&f.frameOfReference===first.frameOfReference),refs)
}

export function writeSeg(space,mask,labels){
  const {frames,dims:[w,h,d],spacing}=space,first=frames[0],stride=w*h
  identifiers(frames)
  check(labels.length>0&&labels.length<=8&&mask.length===space.length,tooMany)
  check(labels.every(s=>s.trim()&&s.length<=48&&!/[\\\x00-\x1f]/.test(s)),'Use labels without backslashes or control characters.')
  const instance=uid(),dimension=uid(),now=new Date().toISOString()
  const date=now.slice(0,10).replaceAll('-',''),time=now.slice(11,19).replaceAll(':','')
  const meta=ds([0x00020001,'OB',Uint8Array.of(0,1)],[0x00020002,'UI',segClass],[0x00020003,'UI',instance],
    [0x00020010,'UI',explicit],[0x00020012,'UI','2.25.313704912963982074616975247151687225824'])
  const segments=labels.map((label,i)=>ds([0x00620004,'US',i+1],[0x00620005,'LO',label],
    [0x00620008,'CS','MANUAL'],code(0x00620003,'REGION','99VOXEL','User-defined region'),
    code(0x0062000f,'LABEL'+(i+1),'99VOXEL',label)))
  const indices=(pointer,group)=>ds([0x00209164,'UI',dimension],[0x00209165,'AT',pointer],[0x00209167,'AT',group])
  const shared=ds(seq(0x00209116,ds([0x00200037,'DS',first.orientation])),
    seq(0x00289110,ds([0x00280030,'DS',first.spacing],[0x00180050,'DS',[first.thickness>0?first.thickness:spacing[2]]],[0x00180088,'DS',[spacing[2]]])))
  const sources=new Map(frames.map(f=>[f.uid,f]))
  const groups=[],planes=labels.map(()=>[])
  for(let z=0;z<d;z++){
    let present=0
    for(let i=z*stride;i<(z+1)*stride;i++)present|=1<<mask[i]
    planes.forEach((list,j)=>{if(present&(2<<j))list.push(z)})
  }
  for(const list of planes)if(!list.length)list.push(0)
  const positions=[...new Set(planes.flat())].sort((a,b)=>a-b)
  const ranks=new Map(positions.map((z,i)=>[z,i+1]))
  const pixels=new Uint8Array(Math.ceil(planes.flat().length*stride/8))
  for(const [index,list] of planes.entries())for(const z of list){
    const f=frames[z],id=index+1,bitStart=groups.length*stride
    groups.push(ds(
      seq(0x00089124,ds(code(0x00089215,'113076','DCM','Segmentation'),
        seq(0x00082112,ds(...source(f),f.frameCount>1&&[0x00081160,'IS',f.frameNumber],
          [0x0028135a,'CS','YES'],code(0x0040a170,'121322','DCM','Source image for image processing operation'))))),
      seq(0x00209111,ds([0x00209157,'UL',[id,ranks.get(z)]])),
      seq(0x00209113,ds([0x00200032,'DS',f.xyz])),
      seq(0x0062000a,ds([0x0062000b,'US',id]))))
    // Binary SEG frames are contiguous bits, with no inter-frame byte padding.
    for(let i=0;i<stride;i++)if(mask[z*stride+i]===id)pixels[(bitStart+i)>>>3]|=1<<((bitStart+i)&7)
  }
  const dataset=ds(
    [0x00080005,'CS','ISO_IR 192'],[0x00080008,'CS','DERIVED\\PRIMARY'],[0x00080016,'UI',segClass],[0x00080018,'UI',instance],
    [0x00080020,'DA',''],[0x00080023,'DA',date],[0x00080030,'TM',''],[0x00080033,'TM',time],
    [0x00080050,'SH',''],[0x00080060,'CS','SEG'],[0x00080070,'LO','Voxel'],[0x00080090,'PN',''],
    [0x00080201,'SH','+0000'],[0x0008103e,'LO','Voxel segmentation'],[0x00081090,'LO','Voxel'],
    seq(0x00081115,ds([0x0020000e,'UI',first.seriesUID],[0x0008114a,'SQ',[...sources.values()].map(f=>ds(...source(f)))])),
    [0x00100010,'PN',''],[0x00100020,'LO',''],[0x00100030,'DA',''],[0x00100040,'CS',''],
    [0x00181000,'LO','Voxel'],[0x00181020,'LO','1.0'],
    [0x0020000d,'UI',first.studyUID],[0x0020000e,'UI',uid()],[0x00200010,'SH',''],[0x00200011,'IS',900],[0x00200013,'IS',1],
    [0x00200052,'UI',first.frameOfReference],[0x00201040,'LO',''],
    seq(0x00209221,ds([0x00209164,'UI',dimension])),seq(0x00209222,indices(0x0062000b,0x0062000a),indices(0x00200032,0x00209113)),
    [0x00280002,'US',1],[0x00280004,'CS','MONOCHROME2'],[0x00280008,'IS',groups.length],
    [0x00280010,'US',h],[0x00280011,'US',w],[0x00280100,'US',1],[0x00280101,'US',1],[0x00280102,'US',0],[0x00280103,'US',0],
    [0x00280301,'CS','NO'],[0x00282110,'CS','00'],[0x00620001,'CS','BINARY'],[0x00620002,'SQ',segments],[0x00620013,'CS','NO'],
    [0x00700080,'CS','VOXEL_SEG'],[0x00700081,'LO',''],[0x00700084,'PN',''],
    seq(0x52009229,shared),[0x52009230,'SQ',groups])
  return concat([new Uint8Array(128),encoder.encode('DICM'),field(0x00020000,'UL',meta.length),meta,dataset,field(0x7fe00010,'OB',pixels)])
}

const items=(d,k)=>d?.elements[k]?.items?.map(i=>i.dataSet)||[]
const first=(d,k)=>items(d,k)[0]
const vector=(d,k)=>d?.string(k)?.split('\\').map(Number)
export function readSeg(space,bytes){
  const {frames,dims:[w,h,d],spacing,axes,origin}=space,stride=w*h,ref=frames[0]
  identifiers(frames)
  let data
  try{data=dicom.parseDicom(bytes,{inflater:()=>{throw Error(invalid)}})}catch{throw Error(invalid)}
  const n=Number(data.string('x00280008')),pixel=data.elements.x7fe00010
  check([explicit,'1.2.840.10008.1.2'].includes(data.string('x00020010'))&&data.string('x00080016')===segClass&&
    data.string('x00620001')==='BINARY'&&data.uint16('x00280100')===1&&data.uint16('x00280002')===1&&
    pixel&&!pixel.encapsulatedPixelData&&Number.isInteger(n)&&n>0&&n<=d*8&&
    pixel.length>=Math.ceil(n*stride/8)&&pixel.dataOffset+pixel.length<=bytes.length,invalid)
  check(data.uint16('x00280010')===h&&data.uint16('x00280011')===w)
  check(data.string('x00200052')===ref.frameOfReference&&data.string('x0020000d')===ref.studyUID&&
    items(data,'x00081115').some(s=>s.string('x0020000e')===ref.seriesUID),refs)
  const segments=items(data,'x00620002'),groups=items(data,'x52009230'),shared=first(data,'x52009229')
  check(segments.length>0&&segments.length<=8,tooMany)
  check(groups.length===n,invalid)
  const ids=new Map(),seen=new Set()
  const labels=segments.map((s,i)=>{
    const id=s.uint16('x00620004'),el=s.elements.x00620005
    check(id&&!ids.has(id)&&el,invalid)
    ids.set(id,i+1)
    const label=new TextDecoder(data.string('x00080005')==='ISO_IR 100'?'latin1':'utf-8',{fatal:true})
      .decode(bytes.subarray(el.dataOffset,el.dataOffset+el.length)).trim()
    check(label&&label.length<=48,'Segment names must contain 1 to 48 characters.')
    return label
  })
  const mask=new Uint8Array(space.length)
  for(const [i,g] of groups.entries()){
    const group=key=>first(g,key)||first(shared,key)
    const id=ids.get(group('x0062000a')?.uint16('x0062000b'))
    check(id,invalid)
    const pos=vector(group('x00209113'),'x00200032'),measures=group('x00289110')
    check(pos?.length===3&&same(vector(measures,'x00280030'),ref.spacing,.00001)&&
      same(vector(group('x00209116'),'x00200037'),ref.orientation,.00001))
    const z=Math.round(dot(subtract(pos,origin),axes[2])/spacing[2])
    check(z>=0&&z<d&&same(pos,frames[z].xyz,Math.min(.01,spacing[2]/10)))
    const frame=frames[z],key=id+':'+z
    check(!seen.has(key),invalid);seen.add(key)
    const references=items(group('x00089124'),'x00082112')
    if(references.length)check(references.some(r=>r.string('x00081155')===frame.uid&&r.string('x00081150')===frame.sopClass&&
      (!r.string('x00081160')||Number(r.string('x00081160'))===frame.frameNumber)),refs)
    for(let j=0;j<stride;j++){
      const bit=i*stride+j
      if(bytes[pixel.dataOffset+(bit>>>3)]&(1<<(bit&7))){
        const p=z*stride+j
        check(mask[p]===0,tooMany)
        mask[p]=id
      }
    }
  }
  return {labels,mask}
}
