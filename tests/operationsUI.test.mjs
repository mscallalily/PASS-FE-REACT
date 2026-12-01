import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { JSDOM } from 'jsdom';
const require=createRequire(import.meta.url), src=fileURLToPath(new URL('../src/',import.meta.url)), cache=new Map();
let dom,root,host,user,calls,lookup,notes,barrier;
const gate={busy:false,pending:false,reviewing:false,notice:false,message:''};
const barrierApi={snapshot:()=>gate,subscribe:()=>()=>{},begin:()=>{barrier++;return {};},approved:async()=>({opened:false,disabled:true,message:'Gate control disabled in test'}),failed(){},finish(){}};
const fixturePass=()=>({qr_pass_id:1,pass_code:'45109880-5ced-457e-9982-35f4b5567635',status:'active',request_id:2,visitor_name:'Visitor Owner',plate_number:'TEST 1234',vehicle_type:'Car',valid_from:'2026-12-02T00:00:00Z',valid_until:'2026-12-02T10:00:00Z',use_count:0,max_uses:2,entry_allowed:true,entry_problem:null,inside:null,driver:{name:'Actual Driver',license_reference:'***1234',passenger_count:2}});
async function apiRequest(url,options={}) {
  calls.push({url,options});
  if(url.includes('/passes/lookup')) return lookup;
  if(url==='/api/parking/entry'||url==='/api/parking/exit') return {status:url.endsWith('entry')?'granted':'completed',message:'Parking action recorded',slot_code:'C-01'};
  if(url==='/api/notifications') return {data:notes,unread_count:notes.filter(n=>!n.is_read).length};
  if(url.includes('/notifications/')&&options.method==='PATCH'){notes=notes.map(n=>url.includes('/'+n.notification_id+'/')?{...n,is_read:true}:n);return {};}
  if(url==='/api/notifications/read-all'){notes=notes.map(n=>({...n,is_read:true}));return {};}
  if(url==='/api/admin/dashboard') return {summary:{total_users:10,total_vehicles:5,total_rfid_tags:4,available_rfid_tags:2,pending_approvals:3,pending_vehicle_authorizations:2},today_activity:{entries:5,exits:2},parking_occupancy:[]};
  if(url.startsWith('/api/admin/audit-logs'))return {data:[]};
  if(url==='/api/parking/dashboard')return {today:{entries:4,exits:2,denied:1,by_method:{rfid:2,qr:2,manual:0}},active_visitors:2,inside:{cars:2,motorcycles:1,total:3,consistent:true,distinct_slots:3,awaiting_confirmation:0},occupancy:{overall:{capacity:139,occupancy_percent:2,available:136}},recent_activity:[],campus_date:'2026-12-01'};
  throw new Error('Unexpected request '+url);
}
function load(file){
 let resolved=path.resolve(src,file);if(!path.extname(resolved))resolved+=fs.existsSync(resolved+'.tsx')?'.tsx':'.ts';
 if(cache.has(resolved))return cache.get(resolved);
 const code=ts.transpileModule(fs.readFileSync(resolved,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText;
 const module={exports:{}};
 vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name=>{
  if(name.endsWith('.css'))return {};
  if(name.endsWith('/AuthContext'))return {useAuth:()=>({user})};
  if(name.endsWith('/apiClient'))return {apiRequest,ApiError:class extends Error{}};
  if(name.endsWith('/http'))return {jsonFetch:()=>{},ApiError:class extends Error{}};
  if(name.endsWith('/liveSync'))return {useTopicVersion:()=>0,useLiveSync:()=>({offline:false,refreshNow(){}}),useLiveLoad:(load,topics,onData,onError)=>React.useEffect(()=>{load().then(onData).catch(e=>onError(e.message));},[load])};
  if(name.endsWith('/staffBarrier'))return {staffBarrier:barrierApi};
  if(name.endsWith('/QrScanner'))return {__esModule:true,default:({onScan,disabled})=>React.createElement('button',{disabled,onClick:()=>onScan(fixturePass().pass_code)},'Scan fixture QR')};
  if(name.endsWith('/VisitorDocuments'))return {__esModule:true,default:()=>React.createElement('p',{},'Private photo preview')};
  if(name.endsWith('/VisitorDocumentCheck')||name.endsWith('/QrCode'))return {__esModule:true,default:()=>null};
  if(name==='recharts')return new Proxy({},{get:(_,key)=>key==='__esModule'?false:({children})=>React.createElement('div',{},children)});
  if(name.startsWith('.'))return load(path.relative(src,path.resolve(path.dirname(resolved),name)));
  return require(name);
 },module,module.exports);cache.set(resolved,module.exports);return module.exports;
}
const render=async element=>act(async()=>root.render(React.createElement(MemoryRouter,{},element)));
const click=async text=>{const button=[...host.querySelectorAll('button')].find(n=>n.textContent.trim()===text);assert.ok(button,'Missing '+text);await act(async()=>button.click());};
beforeEach(()=>{
 dom=new JSDOM('<main></main>',{url:'https://pass.example',pretendToBeVisual:true});
 for(const key of ['window','document','navigator','HTMLElement','Node','requestAnimationFrame','cancelAnimationFrame'])Object.defineProperty(globalThis,key,{configurable:true,value:key.endsWith('AnimationFrame')?dom.window[key].bind(dom.window):dom.window[key]});
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;host=document.querySelector('main');root=createRoot(host);
 user={id:1,role:'parking_staff',name:'Test Staff'};calls=[];barrier=0;lookup=fixturePass();
 Object.assign(gate,{busy:false,pending:false,reviewing:false,notice:false,message:''});
 notes=[{notification_id:1,notification_type:'license_verified',title:'License approved',body:'Your license is verified',is_read:false,created_at:'2026-12-01T00:00:00Z'},{notification_id:2,notification_type:'parking_access_denied',title:'Gate update',body:'Review the gate record',is_read:false,created_at:'2026-12-01T00:00:00Z'}];
});
afterEach(async()=>{await act(async()=>root.unmount());dom.window.close();});
test('admin summary cards link directly to the correct review screens',async()=>{
 user.role='admin';await render(React.createElement(load('pages/app/Dashboard').default));
 assert.equal(host.querySelector('a[aria-label="View Pending Approvals"]').getAttribute('href'),'/app/users/requests');
 assert.equal(host.querySelector('a[aria-label="View Vehicles"]').getAttribute('href'),'/app/vehicles/authorization');
 assert.equal(host.querySelector('.pass-dashboard-next a').getAttribute('href'),'/app/vehicles/authorization');
});
test('staff dashboard links preserve all credential types and the intended event filter',async()=>{
 await render(React.createElement(load('pages/app/Dashboard').default));
 const href=host.querySelector('a[aria-label="View Today\'s Entries"]').getAttribute('href');
 const parsed=load('lib/dashboardFilters').accessDashboardFilters(new URL(href,'https://pass.example').search);
 assert.deepEqual(parsed,{method:'',direction:'in',result:'granted',date:'today'});
 const visitorHref=host.querySelector('a[aria-label="View Active Visitors"]').getAttribute('href');
 assert.deepEqual(load('lib/dashboardFilters').transactionDashboardFilters(new URL(visitorHref,'https://pass.example').search),{status:'active',category:'visitor'});
});
test('scanning shows the actual driver and plate without recording entry',async()=>{
 await render(React.createElement(load('pages/app/VisitorQR').Verification,{notify(){}}));
 await click('Scan fixture QR');
 assert.match(host.querySelector('.pass-large-plate').textContent,/TEST 1234/);
 assert.match(host.querySelector('.pass-driver-heading').textContent,/Actual Driver/);
 assert.ok(calls.every(call=>!call.options.method));assert.equal(barrier,0);
 await click('Record Entry');
 assert.equal(calls.filter(call=>call.url==='/api/parking/entry').length,1);
 assert.deepEqual(calls.find(call=>call.url==='/api/parking/entry').options.body,{qr_pass_code:fixturePass().pass_code});
});
test('expired passes block new entry but an existing stay still offers its exit action',async()=>{
 lookup={...fixturePass(),status:'expired',entry_allowed:false,entry_problem:'Visit window has ended',inside:{transaction_id:5,slot_code:'C-01',entry_datetime:'2026-12-01T00:00:00Z'}};
 await render(React.createElement(load('pages/app/VisitorQR').Verification,{notify(){}}));await click('Scan fixture QR');
 assert.ok(host.querySelector('.pass-access-result.is-inside'));
 const button=text=>[...host.querySelectorAll('button')].find(b=>b.textContent===text);
 assert.equal(button('Record Entry').disabled,true);assert.equal(button('Record Exit').disabled,false);
 await click('Record Exit');assert.equal(calls.filter(c=>c.url==='/api/parking/exit').length,1);
});
test('pending gate review disables another record action',async()=>{
 await render(React.createElement(load('pages/app/VisitorQR').Verification,{notify(){}}));await click('Scan fixture QR');
 gate.reviewing=true;gate.message='Review the previous access record';
 await render(React.createElement(load('pages/app/VisitorQR').Verification,{notify(){}}));
 assert.equal([...host.querySelectorAll('button')].find(b=>b.textContent==='Record Entry').disabled,true);
 assert.match(host.textContent,/Review the previous access record/);
});
test('unread notifications have explicit keyboard-accessible actions and role-safe destinations',async()=>{
 user.role='student';await render(React.createElement(load('pages/app/Notifications').default));
 const links=[...host.querySelectorAll('.pass-notification-actions a')].map(a=>a.getAttribute('href'));
 assert.deepEqual(links,['/app/drivers']);
 await click('Unread');
 const first=host.querySelector('article button');await act(async()=>first.click());
 assert.equal(host.querySelectorAll('article').length,1);
 assert.equal(calls.filter(c=>c.options.method==='PATCH').length,1);
 await click('Read');assert.equal(host.querySelectorAll('article').length,1);
 assert.match(host.querySelector('article').textContent,/License approved/);
});
test('notification routing ignores arbitrary URLs and never gives students staff access',()=>{
 const destination=load('lib/notificationDestination').notificationDestination;
 assert.equal(destination({notification_type:'parking_access_denied',payload:{url:'https://untrusted.example'}},'student'),null);
 assert.equal(destination({notification_type:'unknown',related_type:null},'admin'),null);
 assert.equal(destination({notification_type:'license_verified'},null),null);
});
test('invalid files explain the problem beside the upload field without changing the selected file',async()=>{
 const changed=[],errors=[];await render(React.createElement(load('components/FileUpload').default,{label:'License photo',file:null,required:true,onChange:value=>changed.push(value),onError:value=>errors.push(value)}));
 const field=host.querySelector('input[type="file"]');
 Object.defineProperty(field,'files',{configurable:true,value:[new dom.window.File(['bad'],'script.txt',{type:'text/plain'})]});
 await act(async()=>field.dispatchEvent(new dom.window.Event('change',{bubbles:true})));
 assert.equal(changed.length,0);assert.equal(errors.length,1);
 assert.match(host.querySelector('[role="alert"]').textContent,/JPG, PNG or PDF/);
 assert.equal(field.getAttribute('aria-invalid'),'true');
});
