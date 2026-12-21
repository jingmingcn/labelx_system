import {languageSwitch} from './language.js'
import {api} from './provider.js'
export const displayName='<label>Display name<input name="name" autocomplete="name" maxlength="60" required placeholder="Full name"></label>'
export const username='<label>Username<input name="username" autocomplete="username" minlength="3" maxlength="48" required autocapitalize="none" placeholder="Username"></label>'
export const password='<label>Password<input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required placeholder="At least 12 characters"></label>'
export const confirmPassword='<label>Confirm password<input name="confirm" type="password" autocomplete="new-password" required placeholder="Repeat password"></label>'

const loginTitle=title=>`<div class="login-title"><h1>${title}</h1>${languageSwitch}</div>`

export function login(setup,ready,logo,waiting){
  document.body.classList.add('signed-out')
  document.querySelector('header').innerHTML=''
  document.querySelector('main').innerHTML=`<section class="login">
    <div class="cover"><strong><span>${logo}</span>Voxel</strong><div>Medical image labeling</div></div>
    <form>${loginTitle(setup?'Create admin account':'Sign in')}
    <p>${setup?'Set up your local workspace. This account will manage users and AI providers.':'Sign in to your imaging workspace.'}</p>
    ${setup?displayName:''}${username}
    ${setup?password+confirmPassword:'<label>Password<input type="password" name="password" autocomplete="current-password" required placeholder="Password"></label>'}
    <button class="primary">${setup?'Create admin account':'Sign in'}</button>
    <p id="error" role="alert"></p></form></section>`
  const form=document.querySelector('.login form')
  if(waiting){
    form.innerHTML=loginTitle('Workspace setup pending')+'<p>The administrator needs to create the first account on the host Mac. Reload this page once setup is complete.</p><button type="button" class="primary">Check again</button>'
    form.querySelector('.primary').onclick=()=>location.reload()
    return
  }
  form.onsubmit=async e=>{
    e.preventDefault()
    const button=form.querySelector('.primary')
    button.disabled=true
    try{
      const f=Object.fromEntries(new FormData(form))
      if(setup&&f.password!==f.confirm)throw Error('Passwords do not match.')
      delete f.confirm
      const session=await api(setup?'setup':'login',f)
      form.reset()
      ready(session)
    }catch(err){form.querySelector('#error').textContent=err.message}
    finally{button.disabled=false}
  }
}
