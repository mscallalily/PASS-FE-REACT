import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import ts from 'typescript';
import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {JSDOM} from 'jsdom';
const require=createRequire(import.meta.url);
test('inconclusive OCR allows corrected ID and license claims, then submits for Admin review',async()=>{
 const dom=new JSDOM('<main/>',{url:'https://pass.example',pretendToBeVisual:true});
 for(const key of ['window','document','navigator','HTMLElement','Node','File','FormData'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 URL.createObjectURL=()=> 'blob:synthetic'; URL.revokeObjectURL=()=>{};
 const calls=[],status={license_revision:'11111111-1111-4111-8111-111111111111',email_verified:false,completed:false,expires_at:'2030-01-01T00:00:00Z',license_processing:false,school_id_status:'pending_review',license:null};
 const fields={full_name:'MISREAD NAME',license_number:'N01-23-456789',birth_date:'2000-04-18',expiry_date:'2030-04-18'};
 async function request(url,options={}){
  calls.push({url,options});
  if(url.endsWith('/departments'))return {data:[{department_id:1,department_code:'COE',department_name:'Engineering'}]};
  if(url.endsWith('/institutional-id'))return {data:{status:'pending_review',message:'Review your details.',receipt:'signed-fixture',fields:{first_name:'MISREAD',last_name:'DELA CRUZ',middle_initial:'S.',middle_name:'',suffix:'',user_code:'2026-01234'},profile_fields:{}}};
  if(url.endsWith('/sessions'))return {session_id:'fixture',owner_key:'private-owner',data:status,message:'Code sent.'};
  if(url.endsWith('/verify'))return {data:{...status,email_verified:true},message:'Verified.'};
  if(url.endsWith('/license-details'))return {data:{...status,email_verified:true,license:{status:'pending_review',fields},confirmed_license_fields:JSON.parse(options.body)}};
  if(url.endsWith('/vehicle'))return {data:{...status,email_verified:true,license:{status:'pending_review',fields},vehicle:{plate_number:'ABC 1234',registration_valid_until:'2030-12-31'}}};
  if(url.endsWith('/license'))return {data:{...status,email_verified:true,license:{status:'pending_review',message:'Admin review required.',fields,reasons:['Low OCR confidence']}}};
  if(url.endsWith('/register'))return {user:{accountStatus:'pending'}};
  throw Error('Unexpected '+url);
 }
 const compiled=ts.transpileModule(fs.readFileSync(new URL('../src/components/RegistrationForm.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText;
 const mod={exports:{}};
 vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`)(name=>{
  if(name.endsWith('/http'))return {ApiError:class extends Error{},jsonRequest:request,uploadJson:(url,body,headers)=>request(url,{body,headers})};
  if(name.endsWith('/FileUpload'))return {validateFile:()=>null,IMAGE_ACCEPT:'image/jpeg,image/png'};
  if(name.endsWith('/registrationDepartments'))return {isCollegeDepartment:()=>true};
  if(name==='./RegistrationVehicleForm')return {__esModule:true,default:({session,onSaved})=>React.createElement('button',{onClick:async()=>onSaved((await request('/api/registration/sessions/'+session.id+'/vehicle')).data)},'Save vehicle and continue')};
  if(name==='./DocumentAssistancePanel')return {__esModule:true,default:()=>null};
  if(name==='./QrCode')return {__esModule:true,default:()=>null};
  return require(name);
 },mod,mod.exports);
 const host=document.querySelector('main'),root=createRoot(host);
 const fill=async(label,value)=>act(async()=>{const element=[...host.querySelectorAll('label')].find(n=>n.textContent.startsWith(label))?.querySelector('input,select');assert.ok(element,label);element.value=value;element[Object.keys(element).find(key=>key.startsWith('__reactProps'))].onChange({target:element});});
 const click=async(text)=>act(async()=>{const button=[...host.querySelectorAll('button')].find(n=>n.textContent.trim()===text);assert.ok(button,text);assert.equal(button.disabled,false,text);button.click();});
 const upload=async(index)=>act(async()=>{const input=host.querySelectorAll('input[type=file]')[index];assert.ok(input);Object.defineProperty(input,'files',{configurable:true,value:[new File(['fixture'],'document.jpg',{type:'image/jpeg'})]});input.dispatchEvent(new window.Event('change',{bubbles:true}));});
 try{
  await act(async()=>root.render(React.createElement(mod.exports.default,{onBackToLogin(){}})));
  await upload(0);
  await fill('First name','CORRECTED MARIA'); await fill('Institutional email','maria@dyci.edu.ph');
  await fill('College department','Engineering'); await fill('Your contact number','09123456789');
  await click('Send verification code');
  assert.equal(calls.find(c=>c.url.endsWith('/sessions')).options.body.get('identity[first_name]'),'CORRECTED MARIA');
  await fill('Verification code','123456'); await click('Verify email'); await upload(0);
  await fill('Full printed name','DELA CRUZ, CORRECTED MARIA');await fill('License number','N01-23-456780');
  await click('Continue to vehicle & OR/CR');assert.equal(host.textContent.includes('Choose password'),false);await click('Save vehicle and continue');await fill('Choose password','safe-password');await fill('Confirm password','safe-password');
  await act(async()=>host.querySelector('input[type=checkbox]').click());await click('Submit registration');
  const body=JSON.parse(calls.find(c=>c.url.endsWith('/register')).options.body);
  assert.equal(body.license_fields.full_name,'DELA CRUZ, CORRECTED MARIA');assert.equal(body.license_fields.license_number,'N01-23-456780');
  assert.equal(body.role,undefined);assert.equal(body.workflow_version,'unified-v1');assert.match(host.textContent,/pending review/i);
 }finally{await act(async()=>root.unmount());dom.window.close();}
});
