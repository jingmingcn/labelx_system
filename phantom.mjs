// Deterministic monochrome test object. Generates DICOM tags used by the importer.
import charls from '@cornerstonejs/codec-charls'
import openjpeg from '@cornerstonejs/codec-openjpeg'
const word=n=>Buffer.from([n&255,n>>8])
const long=n=>Buffer.concat([word(n),word(n>>>16)])
const even=b=>b.length%2?Buffer.concat([b,Buffer.alloc(1)]):b
const concat=Buffer.concat
function tag(group,key,vr,value){
  const b=typeof value==='string'?even(Buffer.from(value)):value
  const length=['OW','OB','SQ'].includes(vr)?concat([word(0),long(b.length)]):word(b.length)
  return concat([word(group),word(key),Buffer.from(vr),length,b])
}
const item=b=>concat([word(0xfffe),word(0xe000),long(b.length),b])
const seq=(g,k,...items)=>tag(g,k,'SQ',concat(items.map(item)))
export async function phantom(codec='native',count=4,size=64,{patient='',study='2.25.12',series='2.25.13',uid='2.25.4321',date='',modality='MR',offset=0}={}){
  const syntax={native:'1',jls:'4.80',j2k:'4.90'}[codec]
  const header=[Buffer.alloc(128),Buffer.from('DICM'),tag(2,16,'UI','1.2.840.10008.1.2.'+syntax),
    tag(8,22,'UI','1.2.840.10008.5.1.4.1.1.4.1'),tag(8,24,'UI',uid),tag(8,32,'DA',date),tag(8,96,'CS',modality),tag(16,32,'LO',patient),tag(32,13,'UI',study),tag(32,14,'UI',series),tag(32,82,'UI','2.25.34'),
    tag(40,2,'US',word(1)),tag(40,4,'CS','MONOCHROME2'),tag(40,8,'IS',String(count)),
    tag(40,16,'US',word(size)),tag(40,17,'US',word(size)),tag(40,256,'US',word(16)),
    tag(40,257,'US',word(16)),tag(40,258,'US',word(15)),tag(40,259,'US',word(0)),
    seq(0x5200,0x9229,concat([seq(32,0x9116,tag(32,55,'DS','1\\0\\0\\0\\1\\0')),seq(40,0x9110,tag(40,48,'DS','1\\1'))]))]
  const pixels=[],planes=[]
  const lib=codec==='jls'?await charls():codec==='j2k'?await openjpeg():null
  for(let i=0;i<count;i++){
    const z=count-1-i
    planes.push(seq(32,0x9113,tag(32,50,'DS','0\\0\\'+(2*z+offset))))
    const data=Buffer.alloc(size*size*2)
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const u=x/size-.5,v=y/size-.5,w=count===1?0:z/count-.5
      const r=Math.hypot(u,v*1.1,w)
      const value=Math.hypot(u-.17,v+.04,w)<.12?2800:r<.27?700:r<.38?1450:0
      data.writeUInt16LE(value+i,2*(y*size+x))
    }
    if(!lib){pixels.push(data);continue}
    const enc=codec==='jls'?new lib.JpegLSEncoder():new lib.J2KEncoder()
    try{
      enc.getDecodedBuffer({width:size,height:size,bitsPerSample:16,componentCount:1,isSigned:false}).set(data)
      enc.encode()
      pixels.push(item(even(Buffer.from(enc.getEncodedBuffer()))))
    }finally{enc.delete()}
  }
  header.push(seq(0x5200,0x9230,...planes))
  return new Uint8Array(concat([...header,...(lib?
    [word(0x7fe0),word(16),Buffer.from('OB'),word(0),long(0xffffffff),item(Buffer.alloc(0)),...pixels,word(0xfffe),word(0xe0dd),long(0)]:
    [tag(0x7fe0,16,'OW',concat(pixels))])]))
}
