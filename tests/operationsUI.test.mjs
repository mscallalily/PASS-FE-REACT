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
let dom,root,host,user,calls,lookup,notes,barrier,manualParked,staffContact,contactUpdateError;
const gate={busy:false,pending:false,reviewing:false,notice:false,message:''};
const barrierApi={snapshot:()=>gate,subscribe:()=>()=>{},begin:()=>{barrier++;return {};},approved:async()=>({opened:false,disabled:true,message:'Gate control disabled in test'}),failed(){},finish(){}};
const fixturePass=()=>({qr_pass_id:1,pass_code:'45109880-5ced-457e-9982-35f4b5567635',status:'active',request_id:2,visitor_name:'Visitor Owner',plate_number:'TEST 1234',vehicle_type:'Car',valid_from:'2026-12-02T00:00:00Z',valid_until:'2026-12-02T10:00:00Z',use_count:0,max_uses:2,entry_allowed:true,entry_problem:null,inside:null,driver:{name:'Actual Driver',license_reference:'***1234',passenger_count:2}});
async function apiRequest(url,options={}) {
  calls.push({url,options});
  if (url === '/api/profile') {
    if (options.method === 'PATCH') {
      if (contactUpdateError) throw new Error(contactUpdateError);
      staffContact = '09172222222';
      return {message:'Contact number saved.'};
    }
    return {data:{id_number:'PST-TEST',name:'Test Staff',email:'staff@example.test',account_status:'active',contact_number:staffContact}};
  }
  if (url === '/api/profile/password') throw new Error('The current password is incorrect.');
  if (url.startsWith('/api/visitors/operations')) return {data:[],meta:{current_page:1,last_page:1,total:0,per_page:20}};
  if(url.includes('/passes/lookup')) return lookup;
  if(url==='/api/parking/entry'||url==='/api/parking/exit') return {status:url.endsWith('entry')?'granted':'completed',message:'Parking action recorded',slot_code:'C-01'};
  if(url==='/api/notifications') return {data:notes,unread_count:notes.filter(n=>!n.is_read).length};
  if(url.includes('/notifications/')&&options.method==='PATCH'){notes=notes.map(n=>url.includes('/'+n.notification_id+'/')?{...n,is_read:true}:n);return {};}
  if(url==='/api/notifications/read-all'){notes=notes.map(n=>({...n,is_read:true}));return {};}
  if(url==='/api/admin/dashboard') return {summary:{total_users:10,total_vehicles:5,total_rfid_tags:4,available_rfid_tags:2,pending_approvals:3,pending_vehicle_authorizations:2},today_activity:{entries:5,exits:2},parking_occupancy:[]};
  if(url.startsWith('/api/admin/audit-logs'))return {data:[]};
  if(url.startsWith('/api/admin/dashboard/charts'))return {range:{period:'day',date_from:'2026-11-20',date_to:'2026-12-03'},usage:[{label:'Dec 3',date_from:'2026-12-03',date_to:'2026-12-03',cars:2,motorcycles:1,total:3}],vehicle_types:[{key:'car',label:'Car',value:2},{key:'motorcycle',label:'Motorcycle',value:1}],users:[{key:'college',label:'College students',value:4}],rfid:[{key:'available',label:'Available',value:2},{key:'issued',label:'Issued',value:2}]};
  if(url==='/api/parking/dashboard')return {today:{entries:4,exits:2,denied:1,by_method:{rfid:2,qr:2,manual:0}},active_visitors:2,inside:{cars:2,motorcycles:1,total:3,consistent:true,distinct_slots:3,awaiting_confirmation:0},occupancy:{overall:{capacity:139,occupancy_percent:2,available:136}},recent_activity:[],campus_date:'2026-12-01'};
  if (url.startsWith('/api/parking/dashboard/records?')) {
    const query = new URL(url, 'https://pass.example').searchParams;
    const kind = query.get('kind');
    const entry = {id:1,name:'Test Driver',make:'Toyota',model:'Vios',plate_number:'TEST 12',occurred_at:'2026-12-01T04:00:00Z'};
    const details = {entries:{},exits:{duration_seconds:4500},denied:{reason:'RFID inactive'},visitors:{purpose:'Enrollment inquiry'}};
    return {data:[{...entry,...details[kind]}],meta:{current_page:1,last_page:1,per_page:10,total:{entries:4,exits:2,denied:1,visitors:2}[kind]}};
  }
  if (url.startsWith('/api/parking/dashboard/charts?')) return {activity:[{label:'08:00',entries:1,exits:1}],denied_reasons:[{reason:'RFID inactive',total:1}]};
  if (url==='/api/parking/map' || url==='/api/parking/availability-map') return {
    generated_at:'2026-12-01T04:00:00Z',slots:[],areas:[
      {area_code:'MC',area_name:'Motorcycle Parking',capacity:84,available:80,occupied:4,maintenance:0},
      {area_code:'CAR',area_name:'Car Parking',capacity:55,available:51,occupied:2,maintenance:1,sensor_unavailable:1},
    ],view_box:[0,0,100,100],extra_bays:[],ambiguities:[],corrections:[],gate:null,
    overall:{capacity:139,available:131,occupied:6,maintenance:1,sensor_unavailable:1,occupancy_percent:4},
    geometry:{areas:[],road:{polygon:[],label:'Road',label_at:[0,0],label_angle:0},gate:{at:[10,10],angle:0,label:'Entrance',sublabel:'Exit',label_at:[10,10]},lanes:[],dimensions:[]},
  };
  if (url==='/api/parking/slot-stations') return {slots:[],readers:[],data:[],controllers:[],can_configure:false};
  if (url === '/api/staff/manual-passages') return {status:'prepared',passage_id:'test-hold',message:'Eligibility checked.'};
  if (url === '/api/staff/manual-passages/test-hold/confirm') { manualParked = !manualParked; return {status:manualParked?'granted':'completed',message:'Passage recorded.'}; }
  if (url.startsWith('/api/staff/access-records/vehicles?')) return {data:[{name:'Andrea Reyes',vehicles:[{name:'Andrea Reyes',vehicle:'Honda Click',plate:'ABC 1234',parked:manualParked,restriction:'Vehicle suspended.',manual_target:'selected-vehicle'}]}],meta:{current_page:1,last_page:1,per_page:10,total:1}};
  if (url.startsWith('/api/staff/access-records/history?')) return {data:[{kind:'session',date:'2026-12-04T02:00:00Z',plate:'ABC 1234',entry_at:'2026-12-04T01:00:00Z',exit_at:'2026-12-04T02:00:00Z',parked:false,entry_method:'rfid',exit_method:'manual',duration_seconds:3600}],meta:{current_page:1,last_page:1,per_page:10,total:1}};
  if(url.startsWith('/api/access-events?'))return {data:[{event_datetime:'2026-12-04T02:00:00Z',direction:'in',access_method:'rfid',auth_result:'denied',denial_reason:'RFID inactive.',plate_number:'ABC 1234',party_name:'Andrea Reyes',rfid_tag:'NOT FOR STAFF'}],meta:{current_page:1,last_page:1,per_page:20,total:1}};
  if (url.startsWith('/api/parking/transactions?')) return {data:[],meta:{current_page:1,last_page:1,per_page:20,total:0}};
  if (url==='/api/parking/overview') return {
    areas:[{parking_area_id:1,area_name:'Car Parking'},{parking_area_id:2,area_name:'Motorcycle Parking'}],
    hourly:[{hour:'08:00',areas:{1:4,2:2}}], inside:{total:2,cars:1,motorcycles:1,consistent:true}, open_incidents:1,
  };
  throw new Error('Unexpected request '+url);
}
function load(file){
 let resolved=path.resolve(src,file);if(!path.extname(resolved))resolved+=fs.existsSync(resolved+'.tsx')?'.tsx':'.ts';
 if(cache.has(resolved))return cache.get(resolved);
 const code=ts.transpileModule(fs.readFileSync(resolved,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React,esModuleInterop:true,target:ts.ScriptTarget.ES2020}}).outputText;
 const module={exports:{}};
 vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(name=>{
  if(name.endsWith('.css'))return {};
  if(name.endsWith('/AuthContext'))return {useAuth:()=>({user,logout:async()=>{}}),roleLabel:()=> 'Parking Staff'};
  if(name.endsWith('/apiClient'))return {apiRequest,getToken:()=>null,ApiError:class extends Error{}};
  if(name.endsWith('/http'))return {jsonFetch:()=>{},ApiError:class extends Error{}};
  if(name.endsWith('/liveSync'))return {POLL_MS:5000,useTopicVersion:()=>0,useLiveSync:()=>({offline:false,refreshNow(){}}),useLiveLoad:(load,topics,onData,onError)=>{const run=React.useCallback(()=>load().then(onData).catch(e=>onError(e.message)),[load]);React.useEffect(()=>{void run();},[run]);return run;}};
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
 user={id:1,role:'parking_staff',name:'Test Staff'};calls=[];barrier=0;manualParked=true;lookup=fixturePass();staffContact='09171111111';contactUpdateError='';
 Object.assign(gate,{busy:false,pending:false,reviewing:false,notice:false,message:''});
 notes=[{notification_id:1,notification_type:'license_verified',title:'License approved',body:'Your license is verified',is_read:false,created_at:'2026-12-01T00:00:00Z'},{notification_id:2,notification_type:'parking_access_denied',title:'Gate update',body:'Review the gate record',is_read:false,created_at:'2026-12-01T00:00:00Z'}];
});
afterEach(async()=>{await act(async()=>root.unmount());dom.window.close();});
test('staff profile keeps updates in modals, retains saved data on failure, and clears cancelled passwords', async () => {
  await render(React.createElement(load('pages/app/Profile').default));
  assert.equal(host.querySelector('input'), null);
  const buttons = [...host.querySelectorAll('button')].map(button => button.textContent.trim());
  assert.deepEqual(buttons.filter(text => ['Edit Contact', 'Update Password', 'Save Contact'].includes(text)), ['Edit Contact', 'Update Password']);

  const dialog = () => host.querySelector('[role="dialog"]');
  const submit = async () => act(async () => dialog().querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
  await click('Edit Contact');
  assert.equal(dialog().querySelector('input').value, '09171111111');
  contactUpdateError = 'Invalid contact number.';
  await submit();
  assert.match(dialog().querySelector('[role="alert"]').textContent, /invalid contact/i);
  await click('Cancel');
  assert.equal(dialog(), null);
  assert.match(host.textContent, /09171111111/);
  await click('Edit Contact');
  contactUpdateError = '';
  await submit();
  assert.equal(dialog(), null);
  assert.match(host.textContent, /09172222222/);

  await click('Update Password');
  assert.equal(dialog().querySelectorAll('input[type=password]').length, 3);
  dialog().querySelector('input').value = 'temporary fixture value';
  await submit();
  assert.match(dialog().querySelector('[role="alert"]').textContent, /current password is incorrect/i);
  await click('Cancel');
  await click('Update Password');
  assert.ok([...dialog().querySelectorAll('input')].every(input => !input.value));
  await click('Cancel');
  assert.equal(calls.filter(call => call.url === '/api/profile/password').length, 1);
});

test('Staff walk-in help links to existing Visitor access without opening an upload form', async () => {
  await render(React.createElement(load('pages/app/VisitorQR').default));
  await click('Walk-in Visitor');
  const dialog = host.querySelector('[role="dialog"]');
  assert.equal(dialog.querySelector('a').getAttribute('href'), '/guest');
  assert.equal(dialog.querySelector('input[type=file]'), null);
  assert.ok(calls.every(call => !call.options.method));
  await click('Close');
  assert.equal(host.querySelector('[role="dialog"]'), null);
});

test('admin dashboard shows the four charts and no registration review panels',async()=>{
 user.role='admin';await render(React.createElement(load('pages/app/Dashboard').default));
 assert.equal(host.querySelector('a[aria-label="View Registration Review"]'),null);
 assert.equal(host.querySelector('.pass-dashboard-next'),null);
 assert.equal(host.querySelector('a[aria-label="View Vehicles"]').getAttribute('href'),'/app/users');
 for(const title of ['Parking Usage Trend','Sessions by Vehicle Type','Registered Users by Category','RFID Credential Distribution'])assert.match(host.textContent,new RegExp(title));
 for(const removed of ['Entry & Exit Activity','Parking Occupancy by Area','Review registration applications','Active Alerts'])assert.doesNotMatch(host.textContent,new RegExp(removed));
 assert.ok(calls.some(call=>call.url==='/api/admin/dashboard/charts?period=day'));
 // Legend buttons toggle a series without refetching; period tabs refetch with the chosen period.
 const legend=[...host.querySelectorAll('button[aria-pressed]')].find(n=>n.textContent==='Cars');
 await act(async()=>legend.click());assert.equal(legend.getAttribute('aria-pressed'),'false');
 await click('Monthly');assert.ok(calls.some(call=>call.url==='/api/admin/dashboard/charts?period=month'));
});
test('Admin Parking Monitoring follows the selected live map area and keeps only the hourly chart beneath it', async () => {
  user.role = 'admin';
  await render(React.createElement(load('pages/app/ParkingOperations').default));
  const count = () => Object.fromEntries([...host.querySelectorAll('dl[aria-label="Selected parking statistics"] > div')]
    .map(row => [row.querySelector('dt').textContent, Number(row.querySelector('dd').textContent)]));
  const map = host.querySelector('[aria-label="Focus parking area"]');
  const hourChart = [...host.querySelectorAll('h3')].find(node => node.textContent.includes('Vehicles Parked by Hour'));
  assert.ok(map.compareDocumentPosition(hourChart) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(host.querySelectorAll('dl[aria-label="Selected parking statistics"]').length, 1);
  assert.doesNotMatch(host.textContent, /Current Occupancy|Total Capacity|Overall Parking|Show measurements|Measurement and Design Basis|Sensor uncertain/);
  assert.deepEqual(count(), {Capacity:139,Available:131,Occupied:6,Maintenance:1,'Status unknown':1});
  await click('Motorcycle Parking');
  assert.deepEqual(count(), {Capacity:84,Available:80,Occupied:4});
  await click('Car Parking');
  assert.deepEqual(count(), {Capacity:55,Available:51,Occupied:2,Maintenance:1,'Status unknown':1});
  assert.equal(map.querySelector('button[aria-pressed=true]').textContent, 'Car Parking');
  assert.match(host.textContent, /Cars inside:\s*1/);
  await click('Whole site');
  assert.equal(count().Capacity, 139);
  assert.ok(calls.some(call => call.url === '/api/parking/availability-map'));
  assert.ok(calls.some(call => call.url === '/api/parking/overview'));
});

test('staff dashboard shows live statistics for the selected area, preserves alerts and opens all record dialogs', async () => {
  await render(React.createElement(load('pages/app/Dashboard').default));
  assert.doesNotMatch(host.textContent, /Quick Actions/);
  const sections = [...host.querySelectorAll('section[aria-label]')].map(node => node.getAttribute('aria-label'));
  assert.deepEqual(sections.filter(label => ['Parking Layout','Slot sensor status','Staff parking charts'].includes(label)),
    ['Parking Layout','Staff parking charts']);
  assert.ok(calls.some(call => call.url === '/api/parking/map'));
  assert.ok(!calls.some(call => call.url === '/api/parking/slot-stations'));
  assert.doesNotMatch(host.textContent, /Show measurements|Measurement and Design Basis|Layout reference and notes|Overall Parking/);
  const layout = host.querySelector('[aria-label="Parking Layout"]');
  assert.equal(layout.querySelector('h2'), null);
  const counts = () => Object.fromEntries([...layout.querySelectorAll('dl > div')].map(row => [row.querySelector('dt').textContent, Number(row.querySelector('dd').textContent)]));
  assert.deepEqual(counts(), {Capacity:139,Available:131,Occupied:6,Maintenance:1,'Sensor uncertain':1});
  await click('Motorcycle Parking');
  assert.deepEqual(counts(), {Capacity:84,Available:80,Occupied:4});
  await click('Car Parking');
  assert.deepEqual(counts(), {Capacity:55,Available:51,Occupied:2,Maintenance:1,'Sensor uncertain':1});
  assert.equal(layout.querySelector('button[aria-pressed="true"]').textContent.trim(), 'Plan view');
  assert.equal(layout.querySelector('[aria-label="Map area"] button[aria-pressed="true"]').textContent.trim(), 'Car Parking');
  await click('Whole site');
  assert.equal(counts().Capacity,139);
  assert.match(layout.textContent, /1 unresolved wrong-slot incident/);
  assert.equal(layout.querySelector('a[href="/app/rfid/monitor?view=transactions"]').textContent, 'Parking Transactions');
  assert.equal(layout.querySelector('a[href="/app/rfid/monitor"]').textContent, 'Manual Access');
  for (const [label, detail, total] of [["Today's Entries","Toyota Vios",4],["Today's Exits","1h 15m",2],["Denied Access","RFID inactive",1],["Active Visitors","Enrollment inquiry",2]]) {
    const card = [...host.querySelectorAll('button[aria-label]')].find(button => button.getAttribute('aria-label') === 'View ' + label);
    assert.ok(card, label);
    await act(async () => card.click());
    const dialog = host.querySelector('[role="dialog"]');
    assert.equal(dialog.getAttribute('aria-label'), label);
    assert.ok(dialog.textContent.includes(detail));
    assert.ok(dialog.textContent.includes(total + ' records'));
    await act(async () => dialog.querySelector('button[aria-label="Close"]').click());
  }
  await click('Last 7 days');
  assert.ok(calls.some(call => call.url === '/api/parking/dashboard/charts?days=7&method=all'));
});
test('staff access records keep location separate from eligibility and open scoped history and activity views', async () => {
  await act(async () => root.render(React.createElement(MemoryRouter,{initialEntries:['/app/rfid/monitor']},
    React.createElement(load('pages/app/RFIDManagement').default))));
  assert.match(host.textContent, /Andrea Reyes/);
  assert.match(host.textContent, /InsideRestricted/);
  await click('View History for ABC 1234');
  const history = host.querySelector('[role="dialog"]');
  assert.match(history.textContent, /ABC 1234/);
  assert.match(history.textContent, /1h 0s/);
  assert.ok(calls.some(call => call.url.includes('/api/staff/access-records/history?plate=ABC%201234')));
  await act(async () => history.querySelector('button[aria-label="Close"]').click());
  await click('Access Activity');
  assert.match(host.textContent, /RFID inactive/);
  assert.doesNotMatch(host.textContent, /NOT FOR STAFF/);
  await click('Parking Transactions');
  assert.match(host.textContent, /All Dates/);
  assert.doesNotMatch(host.textContent, /Record Entry|Record Exit/);
  assert.ok(calls.some(call => call.url.startsWith('/api/parking/transactions?')));
});

test('direct exit requires physical verification and observed passage before refreshing the vehicle status', async () => {
  await act(async () => root.render(React.createElement(MemoryRouter,{initialEntries:['/app/rfid/monitor']},
    React.createElement(load('pages/app/RFIDManagement').default))));
  await click('Manual Exit for ABC 1234');
  const dialog = () => host.querySelector('[role="dialog"]');
  const check = text => [...dialog().querySelectorAll('button')].find(button=>button.textContent.trim()===text);
  assert.equal(check('Check access').disabled,true);
  const reason = dialog().querySelector('select');
  await act(async () => {
    reason.value='scanner_unavailable';reason.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
    dialog().querySelector('input[type=checkbox]').click();
  });
  await act(async () => check('Check access').click());
  assert.deepEqual(calls.find(call=>call.url==='/api/staff/manual-passages').options.body, {
    target:'selected-vehicle',direction:'out',identity_verified:true,reason:'scanner_unavailable',
  });
  assert.equal(check('Confirm Exit').disabled,true);
  assert.match(host.textContent,/Manual Exit for ABC 1234/);
  await act(async () => dialog().querySelector('input[type=checkbox]').click());
  await act(async () => check('Confirm Exit').click());
  assert.ok(calls.some(call=>call.url==='/api/staff/manual-passages/test-hold/confirm' && call.options.body.passage_observed));
  assert.match(host.textContent,/Manual Entry for ABC 1234/);
  assert.equal(barrier,0);
});

test('scanning shows the actual driver and plate without recording entry',async()=>{
 await render(React.createElement(load('pages/app/VisitorQR').Verification,{notify(){}}));
 await click('Scan fixture QR');
 assert.match(host.querySelector('.pass-large-plate').textContent,/TEST 1234/);
 assert.match(host.querySelector('.pass-driver-heading').textContent,/Actual Driver/);
 assert.ok(calls.every(call=>!call.url.startsWith('/api/parking/')));
 assert.deepEqual(calls.find(call=>call.url==='/api/visitors/passes/lookup').options, { method:'POST', body:{code:fixturePass().pass_code} });
 assert.ok(!document.body.innerHTML.includes(fixturePass().pass_code));assert.equal(barrier,0);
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
 assert.deepEqual(links,['/app/vehicles']);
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
