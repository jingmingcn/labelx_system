const providers={
  openai:['OpenAI','https://api.openai.com/v1','gpt-4.1-mini'],
  compatible:['OpenAI-compatible','',''],
  gemini:['Google Gemini','https://generativelanguage.googleapis.com/v1beta','gemini-3.5-flash']
}
export async function api(route,body={}){
  const headers={'Content-Type':'application/json'}
  const res=await fetch('/api/'+route,{method:'POST',headers,body:JSON.stringify(body)})
  const data=await res.json()
  if(res.status===401&&!['login','password'].includes(route))location.reload()
  if(!res.ok)throw Error(data.error)
  return data
}
export function description(config){
  return config.configured?providers[config.provider][0]+' · '+config.model+' · '+config.origin:'AI labeling is off. An admin can set up a provider in Settings.'
}
export async function settings(dialog,modal){
  let config
  try{config=await api('admin')}
  catch(e){modal('LLM settings','<p>Unable to open settings. Check your admin access.</p>');return}
  modal('LLM settings',`<div id="connection">Admin · Changes apply to all local labelers</div>
    <label>Provider<select name="provider">${Object.entries(providers).map(([id,[name]])=>'<option value="'+id+'">'+name+'</option>').join('')}</select></label>
    <label>Base URL<input type="url" required name="base" placeholder="https://provider.example/v1" maxlength="512"></label>
    <p id="hint">Enter a trusted API root. Voxel appends /chat/completions. Use HTTPS or HTTP on localhost.</p>
    <label>Vision model<input name="model" required placeholder="Model ID" maxlength="160"></label>
    <label>API key<input type="password" name="key" autocomplete="off" maxlength="2048"></label>
    <p>The local server saves the key in a private file. Each approved request sends the prompt and rendered image to this provider.</p>`,
    'Save settings',async f=>{
      await api('settings',{provider:f.provider,model:f.model.trim(),key:f.key.trim(),base:f.base.trim(),revision:config.revision})
    })
  dialog.className='settings'
  const form=dialog.querySelector('form')
  const {provider,base,model,key}=form.elements
  dialog.onclose=()=>{form.reset();form.onsubmit=null;dialog.onclose=null}
  function refreshKey(){
    const same=config.provider===provider.value&&config.base===base.value.trim().replace(/\/+$/,'')
    key.required=!same
    key.placeholder=same?'Saved · Leave blank to keep':'Enter provider API key'
  }
  function change(){
    const id=provider.value
    const same=id===config.provider
    base.value=same?config.base:providers[id][1]
    base.readOnly=id!=='compatible'
    model.value=same?config.model:providers[id][2]
    form.querySelector('#hint').hidden=base.readOnly
    key.value=''
    refreshKey()
  }
  provider.value=config.provider||'openai'
  provider.onchange=change
  base.oninput=()=>{key.value='';refreshKey()}
  change()
}
