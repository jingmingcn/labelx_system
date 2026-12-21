import {check,dot,same,subtract,tooMany} from './mask-space.mjs'
const invalid='Use a 3D NIfTI-1 label map with a valid sform or qform.'
const ras=v=>[-v[0],-v[1],v[2]]
const encoder=new TextEncoder()
const decoder=new TextDecoder()

// Store both scanner transforms. The source stack is ordered along row × column.
function quaternion([[a,d,g],[b,e,h],[c,f,i]]){
  let q
  if(a+e+i>0)q=[1+a+e+i,h-f,c-g,d-b]
  else if(a>=e&&a>=i)q=[h-f,1+a-e-i,b+d,c+g]
  else if(e>=i)q=[c-g,b+d,1+e-a-i,h+f]
  else q=[d-b,c+g,h+f,1+i-a-e]
  const scale=(q[0]<0?-1:1)/Math.hypot(...q)
  return q.slice(1).map(v=>v*scale)
}
export function writeNifti(space,mask,labels){
  check(space.dims.every(n=>n<=32767)&&mask.length===space.length,invalid)
  // Standard comment extension. Readers that ignore it still get integer labels.
  const comment=encoder.encode(JSON.stringify({voxelLabels:labels}))
  const extension=Math.ceil((comment.length+9)/16)*16,offset=352+extension
  const bytes=new Uint8Array(offset+mask.length),v=new DataView(bytes.buffer)
  const i=(o,n)=>v.setInt16(o,n,true),f=(o,n)=>v.setFloat32(o,n,true)
  v.setInt32(0,348,true)
  ;[3,...space.dims,1,1,1,1].forEach((n,k)=>i(40+k*2,n))
  i(68,1002);i(70,2);i(72,8)
  ;[1,...space.spacing,1,1,1,1].forEach((n,k)=>f(76+4*k,n))
  f(108,offset);f(112,1);bytes[123]=2
  i(252,1);i(254,1)
  const axes=space.axes.map(ras),origin=ras(space.origin)
  quaternion(axes).forEach((n,j)=>f(256+4*j,n))
  for(let j=0;j<3;j++){
    f(268+4*j,origin[j])
    for(let k=0;k<3;k++)f(280+16*j+4*k,axes[k][j]*space.spacing[k])
    f(292+16*j,origin[j])
  }
  bytes.set(encoder.encode('n+1'),344)
  bytes[348]=1;v.setInt32(352,extension,true);v.setInt32(356,6,true)
  bytes.set(comment,360);bytes.set(mask,offset)
  return bytes
}

function qform(f){
  let b=f(256),c=f(260),d=f(264)
  const norm=Math.hypot(b,c,d)
  check(norm<=1.00001,invalid)
  let a=Math.sqrt(Math.max(0,1-norm*norm))
  if(a<.00035){b/=norm;c/=norm;d/=norm;a=0}
  const axes=[[a*a+b*b-c*c-d*d,2*(b*c+a*d),2*(b*d-a*c)],
    [2*(b*c-a*d),a*a+c*c-b*b-d*d,2*(c*d+a*b)],
    [2*(b*d+a*c),2*(c*d-a*b),a*a+d*d-b*b-c*c]]
  return axes.map((axis,k)=>axis.map(v=>v*f(80+4*k)*(k===2&&f(76)<0?-1:1)))
}

// Map exact axis permutations and flips. No nearest-neighbour resampling.
function mapping(space,dims,columns,origin){
  const {axes,spacing}=space
  const strides=[1,space.dims[0],space.dims[0]*space.dims[1]]
  const used=new Set(),corner=space.origin.slice()
  let base=0
  const increments=columns.map((col,i)=>{
    const j=axes.findIndex((axis,k)=>Math.abs(Math.abs(dot(col,axis))-spacing[k])<.0001&&
      same(col,axis.map(n=>n*Math.sign(dot(col,axis))*spacing[k]),.0001))
    check(j>=0&&!used.has(j)&&dims[i]===space.dims[j])
    used.add(j)
    const flip=dot(col,axes[j])<0
    if(flip){
      base+=(dims[i]-1)*strides[j]
      for(let k=0;k<3;k++)corner[k]+=(dims[i]-1)*spacing[j]*axes[j][k]
    }
    return (flip?-1:1)*strides[j]
  })
  check(same(subtract(origin,corner),[0,0,0],.01))
  return [base,...increments]
}
export function readNifti(space,bytes){
  check(bytes.length>=352,invalid)
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const le=v.getInt32(0,true)===348
  const i=o=>v.getInt16(o,le),f=o=>v.getFloat32(o,le)
  check(v.getInt32(0,le)===348&&v.getUint32(344)===0x6e2b3100&&i(40)>=3&&i(40)<=7,invalid)
  for(let k=4;k<=i(40);k++)check(i(40+2*k)===1,invalid)
  const dims=[i(42),i(44),i(46)],offset=f(108)
  const type=({2:'Uint8',4:'Int16',8:'Int32',16:'Float32',64:'Float64',256:'Int8',512:'Uint16',768:'Uint32'})[i(70)]
  const size=i(72)/8
  check(type&&Number(type.match(/\d+/)[0])===size*8&&Number.isInteger(offset)&&offset>=352&&
    offset+space.length*size<=bytes.length,invalid)
  const unit=({1:1000,2:1,3:.001})[bytes[123]&7]
  check(unit&&(i(254)>0||i(252)>0),invalid)
  const columns=i(254)>0?[0,1,2].map(k=>[0,1,2].map(j=>f(280+16*j+4*k))):qform(f)
  const origin=[0,1,2].map(j=>i(254)>0?f(292+16*j):f(268+4*j))
  const lps=vector=>ras(vector).map(n=>n*unit)
  const [base,dx,dy,dz]=mapping(space,dims,columns.map(lps),lps(origin))
  let labels=[]
  if(bytes[348]===1&&offset>=368&&v.getInt32(356,le)===6){
    const n=v.getInt32(352,le)
    if(n>=16&&n<=16384&&352+n<=offset){
      try{
        const names=JSON.parse(decoder.decode(bytes.subarray(360,352+n)).replace(/\0+$/,'')).voxelLabels
        if(Array.isArray(names)&&names.length<=8&&names.every(s=>typeof s==='string'&&s.trim()&&s.length<=48))labels=names
      }catch{/* Ordinary free-text comment. */}
    }
  }
  const mask=new Uint8Array(space.length),get=v['get'+type].bind(v)
  const slope=Number.isFinite(f(112))&&f(112)!==0?f(112):1,bias=f(112)&&Number.isFinite(f(112))?f(116):0
  const ids=new Map()
  let pos=offset
  for(let z=0;z<dims[2];z++)for(let y=0;y<dims[1];y++){
    let dest=base+dz*z+dy*y
    for(let x=0;x<dims[0];x++,dest+=dx,pos+=size){
      const id=get(pos,le)*slope+bias
      if(!id) {check(id===0,invalid);continue}
      check(Number.isSafeInteger(id)&&id>0,invalid)
      if(!ids.has(id)){check(ids.size<8,tooMany);ids.set(id,ids.size+1)}
      mask[dest]=ids.get(id)
    }
  }
  const sorted=[...ids.keys()].sort((a,b)=>a-b)
  if(sorted.at(-1)>labels.length||!labels.length){
    if((sorted.at(-1)||0)<=8)labels=Array.from({length:sorted.at(-1)||1},(_,k)=>labels[k]||'Label '+(k+1))
    else labels=sorted.map(id=>'Label '+id)
  }
  const lookup=[0,...[...ids.keys()].map(id=>sorted.at(-1)>8?sorted.indexOf(id)+1:id)]
  for(let j=0;j<mask.length;j++)mask[j]=lookup[mask[j]]
  return {labels,mask}
}

export async function gzip(bytes){
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
}
export async function maskBytes(file,space){
  const max=Math.min(536870912,space.length*8+32*1024*1024)
  check(file.size<=max,'Mask file exceeds the size limit.')
  const header=new Uint8Array(await file.slice(0,2).arrayBuffer())
  if(header[0]!==31||header[1]!==139)return new Uint8Array(await file.arrayBuffer())
  const reader=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let length=0
  const chunks=[]
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    length+=value.length
    if(length>max){await reader.cancel();throw Error('Mask file exceeds the size limit.')}
    chunks.push(value)
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer())
}
