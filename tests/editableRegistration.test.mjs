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
const compile=(file,m)=>{vm.runInThisContext(`(function(require,module,exports){${ts.transpileModule(fs.readFileSync(new URL(file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true}}).outputText}\n})`)(m.require,m,m.exports);return m.exports;};

/*
 * Replaces the earlier "inconclusive OCR allows corrected ID and license claims" test. That test drove the retired
 * institutional-ID OCR flow (ID photo upload, editable OCR suggestions, workflow "unified-v1"), which commit c4da0d0
 * replaced with the school-directory flow. The OCR safeguard now is stricter, not weaker: an inconclusive license
 * read cannot be typed over or submitted; the applicant retakes the photo (or gets office assistance) until every
 * check passes. The server rule is covered by SchoolDirectoryRegistrationTest::test_license_passes_only_when_every_check_passes_and_cannot_be_edited.
 */
test('inconclusive license OCR blocks the registration (no editable claims) until a clear retake passes',async()=>{
 const dom=new JSDOM('<main/>',{url:'https://pass.example',pretendToBeVisual:true});
 for(const key of ['window','document','navigator','HTMLElement','Node','File','FormData'])Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 URL.createObjectURL=()=> 'blob:synthetic'; URL.revokeObjectURL=()=>{};
 const record={institution_id:'2026-01234',user_type:'college_student',full_name:'DELA CRUZ, MARIA S.',student_number:'2026-01234',department:'Engineering',program:'BSCE',year_level:2};
 const base={email:'reyes.andrea.college@dyci.edu.ph',email_verified:false,completed:false,expires_at:'2030-01-01T00:00:00Z',license_processing:false,identity:null,license:null,vehicle:null};
 const inconclusive={status:'retake',message:'The license could not be read clearly.',fields:{license_number:null,expiry_date:null},checks:{},reasons:['Low OCR confidence']};
 const passed={status:'passed',message:'',fields:{license_number:'N01-23-456789',expiry_date:'2030-04-18'},checks:{name_match:{label:'Name',result:'pass',detail:''}},reasons:[]};
 let licenseUploads=0,state={...base};
 const calls=[];
 async function request(url,options={}){
  calls.push({url,options});
  if(url==='/api/registration/sessions')return {session_id:'fixture',owner_key:'k'.repeat(64),data:state,message:'Code sent.'};
  if(url.endsWith('/verify'))return {data:state={...state,email_verified:true,identity:{status:'ready',message:'',record}},message:'Verified.'};
  if(url.endsWith('/license'))return {data:state={...state,license:++licenseUploads===1?inconclusive:passed}};
  if(url.endsWith('/vehicle-documents')){const kind=options.body.get('document_type');const documents={...(state.vehicle?.documents??{}),[kind]:{status:'read',message:null}};
   return {data:state={...state,vehicle:{documents,summary:{plate_number:'ABC 1234',vehicle_type:'car',make:'Toyota',model:'Vios',registration_valid_until:'2030-12-31'},checks:{},problems:[],ready:!!(documents.or&&documents.cr)}},message:null};}
  if(url==='/api/register')return {message:'Registered.',registration:{status:'active',rfid_status:'not_assigned',rfid_message:'Your RFID sticker has not yet been assigned.'}};
  if(/\/api\/registration\/sessions\/fixture$/.test(url))return {data:state};
  throw Error('Unexpected '+url);
 }
 const mod={exports:{},require:name=>{
  if(name.endsWith('/http'))return {ApiError:class extends Error{},jsonRequest:request,uploadJson:(url,body,headers)=>request(url,{body,headers})};
  if(name.endsWith('/FileUpload'))return {validateFile:()=>null,IMAGE_ACCEPT:'image/jpeg,image/png'};
  if(name==='./QrCode')return {__esModule:true,default:()=>null};
  if(name.endsWith('/registrationEmail'))return compile('../src/lib/registrationEmail.ts',{exports:{},require});
  return require(name);
 }};
 const RegistrationForm=compile('../src/components/RegistrationForm.tsx',mod).default;
 const host=document.querySelector('main'),root=createRoot(host);
 const fill=async(label,value)=>act(async()=>{const element=[...host.querySelectorAll('label')].find(n=>n.textContent.startsWith(label))?.querySelector('input:not([type=checkbox])');assert.ok(element,label);element.value=value;element[Object.keys(element).find(key=>key.startsWith('__reactProps'))].onChange({target:element});});
 const button=text=>[...host.querySelectorAll('button')].find(n=>n.textContent.trim()===text);
 const click=async(text)=>act(async()=>{const b=button(text);assert.ok(b,text);assert.equal(b.disabled,false,text);b.click();});
 const upload=async(selector)=>act(async()=>{const input=host.querySelector(selector);assert.ok(input,selector);Object.defineProperty(input,'files',{configurable:true,value:[new File(['fixture'],'document.jpg',{type:'image/jpeg'})]});input.dispatchEvent(new window.Event('change',{bubbles:true}));});
 const settle=()=>act(async()=>{await new Promise(r=>setTimeout(r,20));});
 try{
  await act(async()=>root.render(React.createElement(RegistrationForm,{onBackToLogin(){}})));
  await settle();
  // Username only: the institutional domain is appended once.
  await fill('Email Address','Reyes.Andrea.College@dyci.edu.ph');
  await click('Send OTP');
  assert.equal(JSON.parse(calls.find(c=>c.url==='/api/registration/sessions').options.body).email,'reyes.andrea.college@dyci.edu.ph');
  await fill('Verification code','123456'); await click('Next'); await settle();
  assert.match(host.textContent,/Document upload/);

  // Inconclusive OCR: a retake message, no editable license fields, and no way forward.
  await upload('input[aria-label="Driver’s license upload"]'); await settle();
  assert.equal(licenseUploads,1);
  assert.match(host.textContent,/could not be read clearly/);
  assert.match(host.textContent,/visit the PASS parking office/);
  const licenseSection=host.querySelector('section[aria-label="Driver’s license"]');
  assert.equal(licenseSection.querySelectorAll('input:not([type=file]),select,textarea').length,0,'OCR results are never typed over');
  await upload('input[aria-label="Official Receipt (OR) upload"]'); await settle();
  await upload('input[aria-label="Certificate of Registration (CR) upload"]'); await settle();
  assert.equal(button('Next').disabled,true,'An inconclusive license cannot continue to submission');

  // A clear retake passes every check; only then can the applicant review and submit.
  await upload('input[aria-label="Driver’s license upload"]'); await settle();
  assert.equal(licenseUploads,2);
  await click('Next');
  assert.match(host.textContent,/N01-23-456789/);
  await fill('Choose password','safe-password');await fill('Confirm password','safe-password');
  await act(async()=>{for(const box of host.querySelectorAll('form input[type=checkbox]'))box.click();});
  await click('Submit Registration'); await settle();
  const body=JSON.parse(calls.find(c=>c.url==='/api/register').options.body);
  assert.equal(body.workflow_version,'school-directory-v1');
  assert.equal(body.license_fields,undefined,'No client-supplied license values are sent');
  assert.equal(body.role,undefined);
  assert.match(host.textContent,/Registration Successful/);
 }finally{await act(async()=>root.unmount());dom.window.close();}
});
