import {randomBytes} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'

export const configDir=process.env.VOXEL_DATA_DIR||join(homedir(),'.config','voxel-local')
export function write(dir,name,data){
  mkdirSync(dir,{recursive:true,mode:0o700})
  const tmp=join(dir,randomBytes(16).toString('hex'))
  writeFileSync(tmp,data,{mode:0o600,flag:'wx'})
  renameSync(tmp,join(dir,name))
}
export function load(dir){
  try{return JSON.parse(readFileSync(join(dir,'provider.json'),'utf8'))}
  catch(e){if(e.code!=='ENOENT')throw e;return null}
}
export function summary(config){
  if(!config)return {configured:false}
  const {provider,model,base,revision}=config
  return {configured:true,provider,model,origin:new URL(base).origin,revision}
}
export function update(dir,old,{provider,model,base,key}){
  if(!['openai','compatible','gemini'].includes(provider) ||
     typeof model!=='string'||!/^[-a-zA-Z0-9_.:/@+]{1,160}$/.test(model) ||
     (provider==='gemini'&&!/^gemini-[a-z0-9.-]+$/.test(model)))throw Error('Invalid provider or model ID.')
  let url
  try{url=new URL(base)}catch{throw Error('Enter a valid base URL.')}
  const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if(url.username||url.password||url.search||url.hash||
     !(url.protocol==='https:'||(local&&url.protocol==='http:')))
    throw Error('Use HTTPS or local HTTP without credentials, query or fragment.')
  base=url.href.replace(/\/+$/,'')
  if(provider==='openai'&&base!=='https://api.openai.com/v1')throw Error('Choose OpenAI-compatible for custom URLs.')
  if(provider==='gemini'&&base!=='https://generativelanguage.googleapis.com/v1beta')throw Error('Use the Gemini API base URL.')
  if(!key&&old?.base===base&&old.provider===provider)key=old.key
  if(typeof key!=='string'||!/^[!-~]{1,2048}$/.test(key))throw Error('Enter an API key. Changing destination requires a new key.')
  const config={provider,model,base,key,revision:randomBytes(16).toString('hex')}
  write(dir,'provider.json',JSON.stringify(config))
  return config
}
