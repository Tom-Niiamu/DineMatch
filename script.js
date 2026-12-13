
(()=>{
'use strict';

/* ---------- settings you can change ---------- */
const SUPPORT={phone:'0203122589',whatsapp:'0203122589',email:'management@dinematch.com',hours:'8:00 am to 10:00 pm, every day (sample hours)'};

/* ---------- data ---------- */
let CITIES={};
let FOODS=[];
const BUDGETS=[
  {n:'Under GH₵30',s:'Below GH₵30',r:[0,30]},
  {n:'GH₵30–GH₵60',s:'GH₵30 to GH₵60 inclusive',r:[30,60]},
  {n:'GH₵60–GH₵120',s:'Above GH₵60 to GH₵120',r:[60,120]},
  {n:'Above GH₵120',s:'Above GH₵120',r:[120,Infinity]}
];
const PAYS=[['momo-mtn','MTN MoMo'],['momo-telecel','Telecel Cash'],['momo-at','AirtelTigo Money'],['cash','Cash']];
const STAGE_T=[0,8,22,55];
const STAGE_NAMES={delivery:['Order received','Preparing your food','On the way','Delivered'],pickup:['Order received','Preparing your food','Ready for pickup','Collected']};
const OSM_TILES='https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const $screen=document.getElementById('screen');
let toastTimer,map=null,youMarker=null,flowEls=null,mapLayer=null,riderMarker=null,botTimer,speechRecognition=null,sessionSaveTimer=null;
let aiHoldPointerId=null,aiHoldKey=null,aiReleaseRequested=false,aiRecognitionStarted=false,aiVoiceTranscript='',aiVoiceFailed=false,aiIgnoreActivationClick=false;
const storedBudgetValue=localStorage.getItem('dinematch_monthly_budget')??localStorage.getItem('chopnear_monthly_budget');
const storedBudget=storedBudgetValue===null?NaN:Number(storedBudgetValue);
const storedTheme='light';
const LOCAL_ACCOUNTS_KEY='dinematch_local_accounts_v1';
const SESSION_STATE_KEY='dinematch_app_state_v1';
const S={
  step:17,currentUser:null,city:'accra',area:null,foods:new Set(),budget:null,search:'',homeCategory:'all',
  live:false,user:null,places:[],index:new Map(),saved:new Map(),sel:null,menuModal:false,menuFocusPending:false,menuRestorePending:false,
  productModal:false,productKey:null,productAddons:new Set(),productFocusPending:false,productFocusKey:null,productRestorePending:false,view:'list',loading:false,loadKey:'',radius:5000,
  mp:{places:[],center:null,key:'',loading:false,offline:false},form:{dest:null,address:'',phone:'',pay:'cash',note:''},
  mode:'pickup',cart:{vendor:null,items:[]},orders:[],orderSel:null,hist:[],chat:[],viewScrollTop:0,restoreScrollOnRender:false,
  locating:false,watchId:null,monthlyBudget:Number.isFinite(storedBudget)&&storedBudget>=0?storedBudget:450,theme:storedTheme,
  paymentPrompt:false,ratingOrder:null,dataError:null,dataReady:false,
  aiOpen:false,aiRequest:'',aiSearched:false,aiListening:false,aiMessage:''
};

/* ---------- helpers ---------- */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeImageUrl=url=>typeof url==='string'&&(/^https?:\/\//i.test(url)||/^(?:\.\/)?[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.(?:jpe?g|png|webp|gif)$/i.test(url))?url:'';
const foodName=k=>{const food=FOODS.find(f=>f.k===k);return food?food.n:'Restaurant'};
const city=()=>CITIES[S.city];
const money=n=>'GH₵'+(Math.round(n*100)/100).toFixed(n%1?2:0);
const formatDateTime=ts=>new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(ts));
function readLocalAccounts(){
  const saved=localStorage.getItem(LOCAL_ACCOUNTS_KEY);
  if(saved===null)return {};
  let accounts;
  try{accounts=JSON.parse(saved)}
  catch(error){throw new Error('Saved account data is unreadable in this browser.')}
  if(!accounts||typeof accounts!=='object'||Array.isArray(accounts)){
    throw new Error('Saved account data has an invalid format.');
  }
  return accounts;
}
const sessionPoint=point=>point&&Number.isFinite(point.lat)&&Number.isFinite(point.lon)&&
  Math.abs(point.lat)<=90&&Math.abs(point.lon)<=180?{lat:point.lat,lon:point.lon}:null;
function sessionOrder(order){
  if(!order||typeof order.id!=='string'||!Number.isFinite(order.created)||order.created<=0||
    !order.vendor||typeof order.vendor.id!=='string'||typeof order.vendor.name!=='string'||
    !['pickup','delivery'].includes(order.mode)||!Number.isInteger(order.stage)||order.stage<0||order.stage>3||
    !Array.isArray(order.items)||![order.sub,order.fee,order.svc,order.total,order.eta].every(value=>Number.isFinite(value)&&value>=0))return null;
  const items=order.items.filter(item=>item&&typeof item.key==='string'&&typeof item.name==='string'&&
    Number.isFinite(item.price)&&item.price>=0&&Number.isInteger(item.qty)&&item.qty>0&&item.qty<=99)
    .map(item=>({key:item.key.slice(0,200),name:item.name.slice(0,150),price:item.price,qty:item.qty,image:safeImageUrl(item.image)}));
  if(!items.length)return null;
  const pay=PAYS.some(([key])=>key===order.pay)?order.pay:'cash';
  const vendorPoint=sessionPoint({lat:order.vendor.lat,lon:order.vendor.lon});
  return {
    id:order.id,created:order.created,stage:order.stage,cancelled:!!order.cancelled,rating:Number.isFinite(order.rating)?order.rating:null,
    vendor:{id:order.vendor.id,name:order.vendor.name,lat:vendorPoint?vendorPoint.lat:null,
      lon:vendorPoint?vendorPoint.lon:null,addr:typeof order.vendor.addr==='string'?order.vendor.addr.slice(0,300):''},
    items,mode:order.mode,address:typeof order.address==='string'?order.address.slice(0,300):'',
    phone:typeof order.phone==='string'?order.phone.slice(0,30):'',pay,note:typeof order.note==='string'?order.note.slice(0,200):'',
    sub:order.sub,fee:order.fee,svc:order.svc,total:order.total,eta:order.eta,dest:sessionPoint(order.dest),route:null
  };
}
function saveSessionState(){
  if(!S.dataReady)return;
  const view=$screen.querySelector('.view');
  if(view)S.viewScrollTop=view.scrollTop;
  const state={
    version:1,step:S.step,hist:S.hist.slice(-30),city:S.city,area:S.area,foods:[...S.foods],
    budget:S.budget,search:S.search,homeCategory:S.homeCategory,sel:S.sel,view:S.view,radius:S.radius,
    form:{dest:sessionPoint(S.form.dest),address:S.form.address.slice(0,300),phone:S.form.phone.slice(0,30),
      pay:S.form.pay,note:S.form.note.slice(0,200)},
    mode:S.mode,cart:{vendorId:S.cart.vendor&&S.cart.vendor.id,items:S.cart.items.map(item=>({key:item.key,qty:item.qty}))},
    orders:S.orders.slice(0,30).map(sessionOrder).filter(Boolean),orderSel:S.orderSel,
    savedIds:[...S.saved.keys()],chat:S.chat.slice(-50).map(message=>({from:message.from,text:String(message.text).slice(0,1000)})),
    currentUser:S.currentUser?{name:S.currentUser.name,email:S.currentUser.email}:null,
    aiOpen:S.aiOpen,aiRequest:S.aiRequest.slice(0,500),aiSearched:S.aiSearched,
    menuModal:S.menuModal,productModal:S.productModal,productKey:S.productKey,
    productAddons:[...S.productAddons],paymentPrompt:S.paymentPrompt,viewScrollTop:S.viewScrollTop
  };
  try{sessionStorage.setItem(SESSION_STATE_KEY,JSON.stringify(state))}
  catch(error){console.error('DineMatch page state could not be saved for this tab:',error)}
}
function restoreSessionState(){
  let state;
  try{
    const saved=sessionStorage.getItem(SESSION_STATE_KEY);
    if(saved===null)return;
    state=JSON.parse(saved);
  }catch(error){
    console.error('DineMatch page state could not be restored for this tab:',error);
    return;
  }
  if(!state||state.version!==1||!Number.isInteger(state.step)||typeof views[state.step]!=='function'){
    console.warn('DineMatch page state has an unsupported format; opening the welcome screen.');
    return;
  }
  if(typeof state.city==='string'&&CITIES[state.city])S.city=state.city;
  S.index.clear();S.places=samplePlaces(null);
  S.loadKey=keyNow();S.offline=true;S.live=false;S.user=null;S.watchId=null;
  if(state.area==null||typeof state.area==='string'&&city().areas[state.area])S.area=state.area;
  S.foods=new Set(Array.isArray(state.foods)?state.foods.filter(food=>FOODS.some(item=>item.k===food)):[]);
  S.budget=Number.isInteger(state.budget)&&BUDGETS[state.budget]?state.budget:null;
  S.search=typeof state.search==='string'?state.search.slice(0,200):'';
  S.homeCategory=typeof state.homeCategory==='string'&&
    (state.homeCategory==='all'||state.homeCategory==='saved'||FOODS.some(food=>food.k===state.homeCategory))?state.homeCategory:'all';
  S.sel=typeof state.sel==='string'&&S.index.has(state.sel)?state.sel:null;
  S.view=state.view==='map'?'map':'list';
  S.radius=state.radius===10000?10000:5000;
  S.hist=Array.isArray(state.hist)?state.hist.filter(step=>Number.isInteger(step)&&typeof views[step]==='function').slice(-30):[];
  S.mode=state.mode==='delivery'?'delivery':'pickup';
  if(state.form&&typeof state.form==='object'){
    S.form={
      dest:sessionPoint(state.form.dest),
      address:typeof state.form.address==='string'?state.form.address.slice(0,300):'',
      phone:typeof state.form.phone==='string'?state.form.phone.slice(0,30):'',
      pay:PAYS.some(([key])=>key===state.form.pay)?state.form.pay:'cash',
      note:typeof state.form.note==='string'?state.form.note.slice(0,200):''
    };
  }
  S.cart={vendor:null,items:[]};
  if(state.cart&&typeof state.cart.vendorId==='string'){
    const vendor=S.index.get(state.cart.vendorId);
    if(vendor&&Array.isArray(state.cart.items)){
      const menu=menuFor(vendor);
      S.cart={vendor,items:state.cart.items.filter(item=>item&&typeof item.key==='string'&&
        Number.isInteger(item.qty)&&item.qty>0&&menu.some(meal=>meal.key===item.key&&typeof meal.price==='number'))
        .map(item=>{const meal=menu.find(entry=>entry.key===item.key);return {key:meal.key,name:meal.name,price:meal.price,qty:item.qty,image:meal.image}})};
      if(!S.cart.items.length)S.cart.vendor=null;
    }
  }
  S.orders=Array.isArray(state.orders)?state.orders.map(sessionOrder).filter(Boolean):[];
  S.orderSel=typeof state.orderSel==='string'&&S.orders.some(order=>order.id===state.orderSel)?state.orderSel:null;
  S.saved=new Map();
  if(Array.isArray(state.savedIds))state.savedIds.forEach(id=>{const place=S.index.get(id);if(place)S.saved.set(id,place)});
  S.chat=Array.isArray(state.chat)?state.chat.filter(message=>message&&
    ['bot','user'].includes(message.from)&&typeof message.text==='string')
    .slice(-50).map(message=>({from:message.from,text:message.text.slice(0,1000)})):[];
  S.currentUser=null;
  if(state.currentUser&&typeof state.currentUser.email==='string'&&validEmail(state.currentUser.email)){
    const email=state.currentUser.email.toLowerCase();
    try{
      const account=readLocalAccounts()[email];
      if(account&&account.email===email&&typeof account.name==='string')S.currentUser={name:account.name,email};
    }catch(error){console.error('DineMatch saved account could not be validated while restoring this tab:',error)}
  }
  S.aiOpen=!!state.aiOpen;S.aiRequest=typeof state.aiRequest==='string'?state.aiRequest.slice(0,500):'';
  S.aiSearched=!!state.aiSearched;S.aiListening=false;S.aiMessage='';
  S.menuModal=!!state.menuModal&&!!S.sel;S.productKey=typeof state.productKey==='string'?state.productKey:null;
  const selectedPlace=getPlace(S.sel),selectedMenu=selectedPlace?menuFor(selectedPlace):[];
  S.productModal=!!state.productModal&&S.menuModal&&selectedMenu.some(meal=>meal.key===S.productKey);
  S.productAddons=new Set(Array.isArray(state.productAddons)?state.productAddons.filter(key=>
    selectedMenu.some(meal=>meal.key===key)):[]);
  S.paymentPrompt=state.step===9&&!!state.paymentPrompt;
  S.viewScrollTop=Number.isFinite(state.viewScrollTop)&&state.viewScrollTop>=0?state.viewScrollTop:0;
  S.step=state.step;
  if(S.step===16&&!S.currentUser){S.step=13;S.hist=[]}
  if(S.step===11&&!curOrder())S.step=10;
  if((S.step===5||S.step===6)&&!getPlace(S.sel))S.step=4;
  if(S.step===9&&!S.cart.items.length)S.step=4;
  S.restoreScrollOnRender=true;
}
const toHex=bytes=>Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
async function hashLocalPassword(password,salt){
  const cryptoApi=globalThis.crypto;
  if(!cryptoApi||!cryptoApi.subtle)throw new Error('Secure account storage requires a browser with Web Crypto.');
  const key=await cryptoApi.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await cryptoApi.subtle.deriveBits({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},key,256);
  return toHex(bits);
}
function validEmail(email){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)}
async function createLocalAccount(){
  const name=document.getElementById('reg-name').value.trim();
  const email=document.getElementById('reg-email').value.trim().toLowerCase();
  const password=document.getElementById('reg-pass').value;
  const confirmation=document.getElementById('reg-confirm').value;
  if(!name){toast('Enter your name.');return}
  if(!validEmail(email)){toast('Enter a valid email address.');return}
  if(password.length<8){toast('Use a password with at least 8 characters.');return}
  if(password!==confirmation){toast('Passwords do not match.');return}
  const accounts=readLocalAccounts();
  if(Object.prototype.hasOwnProperty.call(accounts,email)){toast('An account with this email already exists in this browser.');return}
  if(!globalThis.crypto||!globalThis.crypto.getRandomValues)throw new Error('Secure account storage requires a browser with Web Crypto.');
  const salt=globalThis.crypto.getRandomValues(new Uint8Array(16));
  const passwordHash=await hashLocalPassword(password,salt);
  accounts[email]={name,email,salt:toHex(salt),passwordHash,createdAt:new Date().toISOString()};
  localStorage.setItem(LOCAL_ACCOUNTS_KEY,JSON.stringify(accounts));
  S.currentUser={name,email};
  S.hist=[];S.step=0;render();
  toast(`Account created. Welcome, ${name}.`);
}
async function signInLocalAccount(){
  const email=document.getElementById('login-email').value.trim().toLowerCase();
  const password=document.getElementById('login-pass').value;
  if(!validEmail(email)){toast('Enter a valid email address.');return}
  if(!password){toast('Enter your password.');return}
  const accounts=readLocalAccounts();
  const account=Object.prototype.hasOwnProperty.call(accounts,email)?accounts[email]:null;
  if(!account||typeof account.name!=='string'||account.email!==email||
    typeof account.salt!=='string'||!/^[0-9a-f]{32}$/i.test(account.salt)||
    typeof account.passwordHash!=='string'||!/^[0-9a-f]{64}$/i.test(account.passwordHash)){
    toast('Invalid email or password.');return;
  }
  const salt=Uint8Array.from(account.salt.match(/.{2}/g),byte=>parseInt(byte,16));
  const submittedHash=await hashLocalPassword(password,salt);
  if(submittedHash!==account.passwordHash){toast('Invalid email or password.');return}
  S.currentUser={name:account.name,email:account.email};
  S.hist=[];S.step=0;render();
  toast(`Welcome, ${account.name}.`);
}
function haversine(a,b){
  if(!a||!b||![a.lat,a.lon,b.lat,b.lon].every(Number.isFinite))return null;
  const R=6371,r=x=>x*Math.PI/180,dl=r(b.lat-a.lat),dn=r(b.lon-a.lon);
  const h=Math.sin(dl/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dn/2)**2;
  return 2*R*Math.asin(Math.sqrt(h));
}
const fmtKm=d=>!Number.isFinite(d)?'Requires verification':d<1?Math.round(d*100)*10+' m':d.toFixed(1)+' km';
function origin(){
  if(S.live&&S.user)return {lat:S.user.lat,lon:S.user.lon};
  const c=city()&&(S.area&&city().areas[S.area]?city().areas[S.area]:city().center);
  if(!c)return {lat:0,lon:0};
  return {lat:c[0],lon:c[1]};
}
function cityAt(lat,lon){
  for(const k in CITIES){const [s,w,n,e]=CITIES[k].bounds;if(lat>=s&&lat<=n&&lon>=w&&lon<=e)return k}
  return null;
}
function nearestArea(k,lat,lon){
  let best=null,bd=1e9;
  for(const [n,c] of Object.entries(CITIES[k].areas)){const d=haversine({lat,lon},{lat:c[0],lon:c[1]});if(d<bd){bd=d;best=n}}
  return best;
}
const hasAnswers=()=>S.foods.size>0||S.budget!==null||!!S.area||!!S.search.trim();
const getPlace=id=>S.index.get(id)||S.saved.get(id)||(S.cart.vendor&&S.cart.vendor.id===id?S.cart.vendor:null);
const displayDataStatus=p=>p.dataStatus==='synthetic'?'':(p.dataStatusLabel||'Unverified');

function samplePlaces(neighbourhood=S.area){
  if(S.dataError||!window.DineMatchDatabase)return [];
  return window.DineMatchDatabase.getRestaurantsByLocation(S.city,neighbourhood)
    .map(record=>{
    const rating=record.rating&&record.rating.value!=null?record.rating.value:null;
    const p={id:record.id,name:record.name,branch:record.branch||'',location:record.location,
      lat:record.coordinates&&record.coordinates.lat,lon:record.coordinates&&record.coordinates.lon,
      types:record.categories,amenity:'restaurant',price:null,priceRange:record.priceRange||null,addr:record.address||'',
      addressStatus:record.addressStatus,rating,ratingSource:record.rating&&record.rating.source,
      reviews:record.rating&&record.rating.reviewCount,description:record.description,
      image:record.image||null,imageStatus:record.imageStatus,menu:record.menu.map(meal=>({key:meal.id,name:meal.name,categoryId:meal.categoryId,category:meal.category,price:meal.price,
        description:meal.description,        image:meal.image,ingredients:Array.isArray(meal.ingredients)?meal.ingredients:[],priceStatus:meal.priceStatus,categoryStatus:meal.categoryStatus,
        verificationNote:meal.verificationNote})),
      area:record.location.neighbourhood,hours:record.openingHours||'',phone:record.phone||'',sample:false,
      research:record.dataStatus==='verified',directoryRecord:true,dataStatus:record.dataStatus,
      dataStatusLabel:record.dataStatusLabel,coordinatesStatus:record.coordinatesStatus};
    S.index.set(p.id,p);
    return p;
  });
}
/* ---------- menu and images ---------- */
function menuFor(p){
  if(p.menu)return p.menu.map(m=>({...m}));
  return [];
}
function venuePhoto(p){
  const image=['verified','representative'].includes(p.imageStatus)?safeImageUrl(p.image):'';
  return {src:image,representative:p.imageStatus!=='verified'};
}
function matchingMealsFor(p){
  const result=window.DineMatchFilters.filterRestaurants([p],{
    categories:[...S.foods],budget:S.budget,search:S.search
  })[0];
  return result?result.meals:[];
}
function aiFoodMatches(request){
  return window.DineMatchFoodAssistant.findMeals(request,samplePlaces(null),{
    categoryIds:FOODS.map(food=>food.k),neighbourhoods:Object.keys(city().areas),
    cityId:S.city,cityName:city().name,defaultArea:S.area,limit:6
  });
}
function aiFoodResultsHtml(){
  if(!S.aiSearched)return '';
  const matches=aiFoodMatches(S.aiRequest);
  const response=matches.length
    ?`Here are up to ${matches.length} menu match${matches.length===1?'':'es'}${S.aiRequest?' for “'+esc(S.aiRequest)+'”':''}. Review the listed price before ordering.`
    :'No menu items matched that request. Try a dish or category such as jollof, waakye, or vegetarian, and add a budget or area if you like.';
  return `<div class="ai-food-results" aria-live="polite"><p class="ai-food-response">${response}</p>
    ${matches.length?`<div class="ai-food-list">${matches.map(({place,meal})=>`<article class="ai-food-result">
      <div><b>${esc(meal.name)}</b><span>${esc(place.name)}${place.area?' · '+esc(place.area):''}</span>
        <small>${typeof meal.price==='number'?money(meal.price):'Price requires verification'}${meal.priceStatus==='verified'?' · verified menu price':' · price needs verification'}</small></div>
      <button type="button" data-a="ai-order" data-id="${esc(place.id)}" data-k="${esc(meal.key)}">Choose</button>
    </article>`).join('')}</div>`:''}
  </div>`;
}
function runAiFoodSearch(){
  S.aiOpen=true;
  S.aiRequest=document.getElementById('ai-food-request')?.value.trim()||S.aiRequest.trim();
  if(!S.aiRequest){toast('Tell me what you would like to eat first.');return}
  S.aiSearched=true;S.aiMessage='';render(true);
}
function aiFoodAssistantHtml(){
  if(![0,4,5,6,7,8,10,11,12,16,18].includes(S.step)||S.dataError)return '';
  const panel=`<section class="ai-food-panel" role="dialog" aria-labelledby="ai-food-title" ${S.aiOpen?'':'hidden'}>
    <header class="ai-food-panel-head"><div><h2 id="ai-food-title">Order with your voice</h2><p>Press and hold the microphone while speaking; release to search.</p></div>
      <button type="button" data-a="ai-close" aria-label="Close voice order assistant">×</button></header>
    <label class="ai-food-label" for="ai-food-request">Or type your order</label>
    <div class="ai-food-input-row"><input id="ai-food-request" value="${esc(S.aiRequest)}" placeholder="Jollof under 50 cedis in Madina" autocomplete="off"></div>
    <button type="button" class="ai-food-submit" data-a="ai-search">Find dishes</button>
    <p class="ai-food-note" role="status">${esc(S.aiMessage||'Press and hold the microphone to speak, then release to search.')}</p>
    ${aiFoodResultsHtml()}
  </section>`;
  const label=S.aiListening?'Release to search':'Press and hold to speak';
  const launcher=`<button type="button" class="ai-food-launcher${S.aiListening?' listening':''}" data-a="ai-voice" aria-label="${label}" aria-pressed="${S.aiListening}">
    ${svg('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0014 0v-2M12 19v3M8 22h8"/>')}
  </button>`;
  return panel+launcher;
}
function updateAiVoiceUi(){
  const launcher=$screen.querySelector('.ai-food-launcher');
  if(launcher){
    launcher.classList.toggle('listening',S.aiListening);
    launcher.setAttribute('aria-pressed',String(S.aiListening));
    launcher.setAttribute('aria-label',S.aiListening?'Release to search':'Press and hold to speak');
  }
  const panel=$screen.querySelector('.ai-food-panel');
  if(panel)panel.hidden=!S.aiOpen;
  const status=panel&&panel.querySelector('.ai-food-note');
  if(status)status.textContent=S.aiMessage||'Press and hold the microphone to speak, then release to search.';
  const input=panel&&panel.querySelector('#ai-food-request');
  if(input&&input.value!==S.aiRequest)input.value=S.aiRequest;
  saveSessionState();
}
function finishAiVoiceSearch(){
  aiReleaseRequested=false;aiRecognitionStarted=false;S.aiListening=false;
  if(aiVoiceFailed){updateAiVoiceUi();return}
  const transcript=aiVoiceTranscript.trim();
  aiVoiceTranscript='';
  if(!transcript){
    S.aiSearched=false;S.aiMessage='No speech was captured. Press and hold the microphone to try again, or type your request.';
    updateAiVoiceUi();return;
  }
  S.aiRequest=transcript;S.aiSearched=true;S.aiMessage='I heard: '+transcript+'. Finding matching dishes now.';
  render(true);
}
function stopVoiceFoodSearch(){
  aiReleaseRequested=true;
  if(aiVoiceFailed){updateAiVoiceUi();return}
  if(!speechRecognition){finishAiVoiceSearch();return}
  if(!aiRecognitionStarted)return;
  try{speechRecognition.stop()}
  catch(error){
    console.error('DineMatch voice search could not stop cleanly:',error);
    speechRecognition=null;S.aiListening=false;aiVoiceFailed=true;
    S.aiMessage='Voice input could not be completed. Try again or type your request.';
    updateAiVoiceUi();
  }
}
function cancelVoiceFoodSearch(){
  const recognition=speechRecognition;
  speechRecognition=null;aiReleaseRequested=false;aiRecognitionStarted=false;
  aiVoiceTranscript='';aiVoiceFailed=true;aiHoldPointerId=null;aiHoldKey=null;
  S.aiListening=false;
  if(recognition){
    try{recognition.abort()}
    catch(error){console.error('DineMatch voice search could not be cancelled cleanly:',error)}
  }
}
function startVoiceFoodSearch(){
  if(speechRecognition&&S.aiListening)return;
  S.aiOpen=true;S.aiSearched=false;S.aiListening=false;S.aiMessage='Starting voice input...';
  aiReleaseRequested=false;aiRecognitionStarted=false;aiVoiceTranscript='';aiVoiceFailed=false;
  updateAiVoiceUi();
  const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!Recognition){
    aiVoiceFailed=true;S.aiMessage='Voice input is not supported in this browser. Type your request instead.';
    updateAiVoiceUi();return;
  }
  const recognition=new Recognition();
  recognition.lang='en-GH';recognition.interimResults=true;recognition.maxAlternatives=1;
  recognition.onstart=()=>{
    if(speechRecognition!==recognition)return;
    aiRecognitionStarted=true;S.aiListening=true;
    S.aiMessage=aiReleaseRequested?'Finishing your request...':'Listening. Release the microphone when you are done.';
    updateAiVoiceUi();
    if(aiReleaseRequested)stopVoiceFoodSearch();
  };
  recognition.onresult=event=>{
    if(speechRecognition!==recognition)return;
    const transcript=Array.from(event.results||[]).map(result=>
      result&&result[0]&&typeof result[0].transcript==='string'?result[0].transcript:'').filter(Boolean).join(' ').trim();
    if(transcript){
      aiVoiceTranscript=transcript;
      S.aiMessage='Listening: '+transcript+' — release to search.';
      updateAiVoiceUi();
    }
  };
  recognition.onerror=event=>{
    if(speechRecognition!==recognition)return;
    if(event.error==='aborted'&&aiReleaseRequested)return;
    speechRecognition=null;aiRecognitionStarted=false;aiReleaseRequested=false;aiVoiceFailed=true;
    aiVoiceTranscript='';S.aiListening=false;
    const messages={
      'not-allowed':'Microphone access was blocked. Allow microphone access or type your request.',
      'service-not-allowed':'The browser blocked its speech-recognition service. Check browser settings or type your request.',
      'no-speech':'No speech was heard. Check that your microphone is unmuted, then try again or type your request.',
      'audio-capture':'No microphone was detected. Connect or select a microphone, then try again or type your request.',
      network:'The browser could not reach its speech-recognition service. Check your connection, retry, or type your request.',
      'language-not-supported':'The browser speech service does not support this language setting. Try another supported browser language or type your request.',
      aborted:'Voice input was stopped. Try again or type your request.'
    };
    const errorCode=typeof event.error==='string'?event.error:'';
    S.aiMessage=messages[errorCode]||`Voice input failed${errorCode?' ('+errorCode+')':''}. Try again or type your request.`;
    updateAiVoiceUi();
  };
  recognition.onend=()=>{
    if(speechRecognition!==recognition)return;
    speechRecognition=null;aiRecognitionStarted=false;S.aiListening=false;
    if(aiReleaseRequested){finishAiVoiceSearch();return}
    if(aiHoldPointerId!==null||aiHoldKey!==null){
      S.aiMessage=aiVoiceTranscript?'Speech captured. Release to search.':'Speech input ended. Release to try again.';
    }else{
      S.aiMessage='Voice input stopped. Press and hold the microphone to try again, or type your request.';
    }
    updateAiVoiceUi();
  };
  speechRecognition=recognition;
  try{recognition.start()}
  catch(error){
    speechRecognition=null;S.aiListening=false;aiVoiceFailed=true;
    S.aiMessage='Could not start voice input. Try again or type your request.';
    console.error('DineMatch voice search could not start:',error);updateAiVoiceUi();
  }
}
const dimg=(k,image)=>{const src=safeImageUrl(image);return `<div class="dimg" aria-hidden="true">${src?`<img src="${esc(src)}" alt="" loading="eager">`:'🍽️'}</div>`};

/* ---------- loading matches ---------- */
function keyNow(){const o=origin();return [S.city,S.area,S.live,o.lat.toFixed(3),o.lon.toFixed(3),S.radius].join('|')}
function loadPlaces(){
  S.loadKey=keyNow();S.loading=false;S.route=null;
  S.places=S.dataError?[]:samplePlaces(null);
  S.offline=true;S.fetchedAt=null;
  if(S.pending){
    const n=S.pending;S.pending=0;const t1=rank()[0];
    if(t1){S.sel=t1.p.id;go(n)}else go(4);
    return;
  }
  if(S.step===4)render();
}
function score(p,d,matchingMeals=matchingMealsFor(p)){
  const f=[...S.foods];
  const categories=new Set(menuFor(p).map(m=>m.categoryId||categoryKey(m.category)).filter(Boolean));
  return {total:window.DineMatchFilters.getMatchScore({
    restaurantCategories:[...categories],selectedCategories:f,matchingMeals,budget:S.budget,distance:d
  })};
}
function categoryKey(category){
  return {'Local dishes':'local','Rice and Jollof':'rice','Rice & jollof':'rice','Grills & BBQ':'grill',
    'Grills and BBQ':'grill','Fast Food':'fast','Fast food':'fast','Continental':'conti','Vegetarian':'veg'}[category]||null;
}
function matchesBudget(price,budget){
  return window.DineMatchFilters.matchesBudget(price,budget);
}
function rank(){
  const selected=[...S.foods];
  return window.DineMatchFilters.filterRestaurants(S.places,{
    locationId:S.city,neighbourhood:S.area,categories:selected,budget:S.budget,search:S.search
  }).map(({restaurant:p,meals:matches})=>{
    const d=S.live&&S.user?haversine(S.user,p):null;
    return {p,d,s:score(p,d,matches),matches};
  }).sort((a,b)=>b.s.total-a.s.total||(a.d??Infinity)-(b.d??Infinity));
}
const matchBadge=score=>score.total?`${score.total}%`:hasAnswers()?'Match':'Listed';
const typeTags=p=>p.types.length?p.types.map(foodName):[p.amenity==='fast_food'?'Fast food':'Restaurant'];

/* ---------- basket and orders ---------- */
const cartCount=()=>S.cart.items.reduce((a,i)=>a+i.qty,0);
const cartSub=()=>S.cart.items.reduce((a,i)=>a+i.qty*i.price,0);
function addToCart(p,dishKey){
  const m=menuFor(p).find(x=>x.key===dishKey);
  if(!m||typeof m.price!=='number'){toast('This dish cannot be ordered until its price is verified');return}
  if(S.cart.vendor&&S.cart.vendor.id!==p.id&&S.cart.items.length){S.cart.items=[];toast('New basket started for '+p.name)}
  S.cart.vendor=p;
  const it=S.cart.items.find(i=>i.key===dishKey);
  if(it)it.qty++;else S.cart.items.push({key:dishKey,name:m.name,price:m.price,qty:1,image:m.image});
}
function changeQty(k,d){
  const it=S.cart.items.find(i=>i.key===k);if(!it)return;
  it.qty+=d;if(it.qty<=0)S.cart.items=S.cart.items.filter(i=>i!==it);
  if(!S.cart.items.length)S.cart.vendor=null;
}
const qtyOf=k=>{const it=S.cart.items.find(i=>i.key===k);return it?it.qty:0};
function destPoint(){return S.form.dest||origin()}
function deliveryCalc(){
  const v=S.cart.vendor;if(!v)return {km:0,fee:0,eta:15,ok:true};
  const straight=haversine(v,destPoint());
  if(straight===null)return {km:null,fee:0,eta:15,ok:false};
  const km=straight*1.3;
  return {km,fee:Math.min(40,Math.max(8,Math.ceil((5+2*km)*2)/2)),eta:15+Math.round(km*3),ok:straight<=10};
}
function totals(){
  const sub=cartSub(),del=S.mode==='delivery'?deliveryCalc():null,fee=del?del.fee:0,svc=sub?2:0;
  return {sub,fee,svc,total:sub+fee+svc,del};
}
function createOrder(o){
  const id='CN-'+(1000+Math.floor(Math.random()*9000));
  const ord=Object.assign({id,created:Date.now(),stage:0,cancelled:false,route:null,rating:null},o);
  S.orders.unshift(ord);return ord;
}
const curOrder=()=>S.orders.find(o=>o.id===S.orderSel)||null;
const stageName=o=>o.cancelled?'Cancelled':STAGE_NAMES[o.mode][o.stage];
function placeOrder(){
  if(!S.cart.items.length)return;
  const phone=S.form.phone.replace(/\s+/g,'');
  if(!/^(\+233|0)\d{9}$/.test(phone)){toast('Enter a valid Ghana phone number');return}
  const t=totals();
  if(S.mode==='delivery'){
    if(S.form.address.trim().length<4&&!S.form.dest){toast('Enter your delivery address or select a map location');return}
    if(!t.del.ok){toast('Too far for delivery. Choose pickup.');return}
  }
  const v=S.cart.vendor;
  const ord=createOrder({vendor:{id:v.id,name:v.name,lat:v.lat,lon:v.lon,addr:v.addr},items:S.cart.items.map(i=>({...i})),mode:S.mode,
    address:S.mode==='delivery'?S.form.address.trim():'',phone,pay:S.form.pay,note:S.form.note.trim(),
    sub:t.sub,fee:t.fee,svc:t.svc,total:t.total,eta:S.mode==='delivery'?t.del.eta:15,dest:S.mode==='delivery'?destPoint():null});
  S.cart={vendor:null,items:[]};S.orderSel=ord.id;S.hist=[];
  go(11);toast('Order '+ord.id+' placed');
}
function validateOrder(){
  const phone=S.form.phone.replace(/\s+/g,'');
  if(!/^(\+233|0)\d{9}$/.test(phone)){toast('Enter a valid Ghana phone number');return false}
  const t=totals();
  if(S.mode==='delivery'){
    if(S.form.address.trim().length<4&&!S.form.dest){toast('Enter your delivery address or select a map location');return false}
    if(!t.del.ok){toast('Too far for delivery. Choose pickup.');return false}
  }
  return true;
}
function confirmPayment(){
  S.paymentPrompt=false;
  placeOrder();
}

/* ---------- support chat ---------- */
function botReply(t){
  const s=t.toLowerCase(),o=S.orders.find(x=>!x.cancelled&&x.stage<3)||S.orders[0];
  if(/agent|human|person|call|speak|talk/.test(s))return 'Our agents are online '+SUPPORT.hours+'. Use Call, WhatsApp or Email above and quote your order number.';
  if(/cancel/.test(s))return o?'You can cancel an order before it is on the way. Open it in Orders and tap Cancel order.':'You have no orders to cancel.';
  if(/where|track|status|eta|arriv|how long|order/.test(s))return o?`Order ${o.id} from ${o.vendor.name}: ${stageName(o)}.`:'You have no orders yet. Find a place in Matches and add food to your basket.';
  if(/pay|momo|money|charge|refund|price|fee/.test(s))return 'Check the prompt on your phone and confirm the amount. If you were charged for a cancelled or missing order, send us the order number and an agent will review it.';
  if(/address|location|change|wrong place/.test(s))return 'To change a delivery address, cancel the order before it is on the way and order again with the new address. Or call us and quote your order number.';
  if(/missing|wrong|cold|bad|late|quality|complain|vendor|rider|food/.test(s))return 'Sorry about that. Tell us the order number and what went wrong. An agent will follow up with you and the vendor.';
  return 'I did not catch that. Pick a topic below, or ask for an agent.';
}
function pushMsg(from,text){
  S.chat.push({from,text});
  const log=document.getElementById('chatlog');
  if(S.step===12&&log){log.insertAdjacentHTML('beforeend',`<div class="msg ${from}">${esc(text)}</div>`);log.scrollTop=log.scrollHeight}
}
function say(text){
  if(!text.trim())return;
  pushMsg('user',text.trim());
  clearTimeout(botTimer);
  botTimer=setTimeout(()=>pushMsg('bot',botReply(text)),500);
}
function ensureGreeting(){if(!S.chat.length)S.chat.push({from:'bot',text:"Hi, I'm the DineMatch assistant. What do you need help with?"})}

/* ---------- icons ---------- */
const svg=d=>`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ico={
  back:svg('<path d="M15 5l-7 7 7 7"/>'),
  pin:svg('<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  home:svg('<path d="M4 11l8-7 8 7v9a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z"/>'),
  list:svg('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
  map:svg('<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'),
  bag:svg('<path d="M5 8h14l-1 12H6z"/><path d="M9 8a3 3 0 016 0"/>'),
  help:svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.8.6-1.5 1-1.5 2M12 17h.01"/>')
};

/* ---------- views ---------- */
const backBtn=l=>`<button class="back" data-a="back" aria-label="${l||'Go back'}">${ico.back}</button>`;
const topbar=i=>`<div class="top">${backBtn()}<div class="bar" aria-hidden="true">${[1,2,3].map(n=>`<i class="${n<=i?'f':''}"></i>`).join('')}</div><span class="cnt">${i} of 3</span></div>`;
function card(p,right,d,matches=[]){
  const priceText=matches.length
    ? `${matches.length} matching dish${matches.length>1?'es':''}`
    : (p.priceRange?(Array.isArray(p.priceRange)?(p.priceRange[0]===p.priceRange[1]?`Restaurant range GH₵${p.priceRange[0]} (not a dish price)`:`Restaurant range GH₵${p.priceRange[0]}–${p.priceRange[1]} (not dish prices)`):`Restaurant range GH₵${p.priceRange} (not a dish price)`):'Dish prices require verification');
  const reviewCount=p.reviews!=null?`(${p.reviews} reviews)`:'(review count requires verification)';
  const rating=p.rating!=null?` · ${esc(p.ratingSource||'Google')} ${p.rating}/5 ${reviewCount}`:p.directoryRecord?' · Rating requires verification':'';
  const branch=p.branch?`Branch: ${esc(p.branch)}`:null;
  const place=[p.area,branch,p.addr?esc(p.addr):null].filter(Boolean).join(' · ')||'Address requires verification';
  const meta=[place,d!=null?fmtKm(d)+' away':null,priceText].filter(Boolean).join(' · ')+rating;
  const photo=venuePhoto(p);
  const photoLabel=photo.src
    ?(photo.representative?'Illustrative restaurant setting, not this venue':`Verified venue photo of ${esc(p.name)}`)
    :`No restaurant photo available for ${esc(p.name)}`;
  const statusClass=`status-${esc(p.dataStatus||'unverified')}`;
  return `<button class="card" data-a="open" data-id="${esc(p.id)}">
    <span class="card-art" role="img" aria-label="${photoLabel}">${photo.src?`<img src="${esc(photo.src)}" alt="" loading="lazy">`:''}</span>
    <div class="card-body"><div class="card-title-line"><b>${esc(p.name)}</b><span class="badge" title="Match score based on selected categories, menu prices, and distance when available; not a probability">${right}</span></div><div class="m">${meta}</div>
    <div class="tags">${typeTags(p).map(t=>`<span class="tag">${esc(t)}</span>`).join('')}${displayDataStatus(p)?`<span class="tag data-status ${statusClass}">${esc(displayDataStatus(p))}</span>`:''}</div>
    ${matches.length?`<div class="matched-menu"><b>Matching dishes:</b> ${matches.map(m=>`${esc(m.name)} · ${typeof m.price==='number'?money(m.price):'Price requires verification'}`).join(' · ')}</div>`:''}</div></button>`;
}
function statusLine(){
  if(S.loading)return '';
  if(S.offline)return `<p class="livebar">Showing directory records for ${esc(S.area||city().name)}. Individual dish prices, ratings, addresses, and coordinates are shown only when available; unverified fields are marked.</p>`;
  const t=S.fetchedAt?S.fetchedAt.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';
  const where=S.live&&S.user?`your live location${S.user.acc?' (±'+Math.round(S.user.acc)+' m)':''}`:(S.area||city().name);
  return `<p class="livebar">Live from OpenStreetMap at ${t}. ${S.places.length} places within ${S.radius/1000} km of ${esc(where)}.</p>`;
}
function menuHtml(p,matchingOnly=false){
  const menu=matchingOnly
    ?matchingMealsFor(p)
    :menuFor(p);
  if(!menu.length)return `<p class="empty">${matchingOnly?'No menu items match the selected filters.':'No menu items are listed for this restaurant yet.'}</p>`;
  return menu.map(m=>{
    const productAction=typeof m.price==='number'?`data-a="product" data-k="${esc(m.key)}"`:'disabled aria-disabled="true" title="Price requires verification"';
    return `<div class="mi"><button class="mi-product-image" type="button" ${productAction} aria-label="View options for ${esc(m.name)}">${dimg(m.key,m.image)}</button><div class="bd">
      <button class="mi-product-name" type="button" ${productAction}>${esc(m.name)}</button><span class="pr">${typeof m.price==='number'?money(m.price):'Price requires verification'}</span>
      <small>${m.categoryId?esc(m.category):'Food category requires verification'}</small>
      <small>${m.verificationNote?esc(m.verificationNote):m.description?esc(m.description):'Description requires verification'}</small>
      ${typeof m.price==='number'
        ?`<button class="add" data-a="product" data-k="${esc(m.key)}">Choose options</button>`
        :'<button class="add" disabled aria-disabled="true">Price needs verification</button>'}</div></div>`;
  }).join('');
}
function productDialogHtml(){
  const p=getPlace(S.sel),m=p&&menuFor(p).find(item=>item.key===S.productKey);
  if(!p||!m)return '';
  const description=m.description;
  const ingredients=Array.isArray(m.ingredients)?m.ingredients.filter(value=>typeof value==='string'&&value.trim()):[];
  const addons=menuFor(p).filter(item=>item.key!==m.key&&typeof item.price==='number');
  const selected=addons.filter(item=>S.productAddons.has(item.key));
  const total=typeof m.price==='number'?m.price+selected.reduce((sum,item)=>sum+item.price,0):null;
  const focusKey=S.productFocusKey;
  return `<div class="product-overlay">
    <button class="product-backdrop" type="button" data-a="close-product" tabindex="-1" aria-label="Close dish options"></button>
    <section class="product-dialog" role="dialog" aria-modal="true" aria-labelledby="product-dialog-title" tabindex="-1">
      <header class="menu-dialog-head"><div><h2 id="product-dialog-title">${esc(m.name)}</h2><p>${esc(p.name)}${p.area?' · '+esc(p.area):''}</p></div>
        <button class="menu-dialog-close" type="button" data-a="close-product" aria-label="Close dish options">×</button></header>
      <div class="product-dialog-content">
        <div class="product-summary">${dimg(m.key,m.image)}<div><b>${typeof m.price==='number'?money(m.price):'Price requires verification'}</b><span>${m.categoryId?esc(m.category):'Category requires verification'}</span></div></div>
        <section class="product-section"><h3>Ingredients and dish details</h3>
          ${ingredients.length?`<ul class="product-ingredients">${ingredients.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:`<p>${description?esc(description):'Ingredients are not listed for this dish.'}</p>`}
          <small>${ingredients.length?'Ingredients shown are from the available menu listing.':description?'Details shown are from the available menu listing.':'Ask the restaurant to confirm ingredients before ordering.'}</small></section>
        <section class="product-section"><h3>Optional add-ons</h3>
          <p class="credit">Choose other priced items listed on this restaurant’s menu. Ingredient changes and drink availability are not listed as priced options.</p>
          ${addons.length?`<div class="addon-list">${addons.map(item=>`<label class="addon-option${S.productAddons.has(item.key)?' selected':''}">
            <input type="checkbox" data-a="toggle-addon" data-k="${esc(item.key)}" ${S.productAddons.has(item.key)?'checked':''} ${focusKey===item.key?'data-focus-addon="true"':''}>
            <span><b>${esc(item.name)}</b></span><strong>${money(item.price)}</strong>
          </label>`).join('')}</div>`:'<p class="empty">No other priced menu items are listed.</p>'}
        </section>
        <label class="lbl" for="product-request">Ingredient or drink request (optional)</label>
        <textarea class="menu-request" id="product-request" data-f="note" maxlength="200" placeholder="Request an ingredient change or drink; availability and price need restaurant confirmation">${esc(S.form.note)}</textarea>
        <p class="credit">Your request will be sent as a note and is not guaranteed or included in the price.</p>
      </div>
      <footer class="product-dialog-footer"><div class="product-total"><span>Dish and selected add-ons</span><b>${typeof total==='number'?money(total):'Price requires verification'}</b></div>
        <button class="btn primary" type="button" data-a="confirm-product" ${typeof total==='number'?'':'disabled'}>Confirm &amp; add to basket</button></footer>
    </section>
  </div>`;
}
function menuDialogHtml(){
  const p=getPlace(S.sel);if(!p)return '';
  const photo=venuePhoto(p);
  const photoLabel=photo.src
    ?(photo.representative?'Illustrative restaurant setting, not this venue':`Verified venue photo of ${esc(p.name)}`)
    :`No restaurant photo available for ${esc(p.name)}`;
  return `<div class="menu-overlay" ${S.productModal?'aria-hidden="true" inert':''}>
    <button class="menu-backdrop" type="button" data-a="close-menu" tabindex="-1" aria-label="Close restaurant menu"></button>
    <section class="menu-dialog" role="dialog" aria-modal="true" aria-labelledby="menu-dialog-title" tabindex="-1">
      <header class="menu-dialog-head"><h2 id="menu-dialog-title">${esc(p.name)}</h2>
        <button class="menu-dialog-close" type="button" data-a="close-menu" aria-label="Close restaurant menu">×</button></header>
      <div class="menu-dialog-content">
        ${photo.src?`<div class="menu-dialog-photo" role="img" aria-label="${photoLabel}"><img src="${esc(photo.src)}" alt="" loading="eager"></div>`:''}
        <h3>Menu</h3><div class="menu menu-popup">${menuHtml(p)}</div>
      </div>
    </section>
  </div>`;
}
function homePlaceCards({limit=4,maxPrice=null,category=null,verifiedOnly=false,compact=false}={}){
  const live=S.places.length?S.places:samplePlaces(),fallback=samplePlaces(),seen=new Set(),places=[];
  [...live,...fallback].forEach(p=>{
    if(!p||seen.has(p.id))return;
    const meals=menuFor(p).filter(meal=>typeof meal.price==='number'&&
      (maxPrice===null||meal.price<=maxPrice)&&(!category||meal.categoryId===category));
    if((maxPrice!==null||category)&&!meals.length)return;
    if(verifiedOnly&&p.dataStatus!=='verified')return;
    seen.add(p.id);places.push(p);
  });
  if(!places.length&&verifiedOnly)return '<p class="home-card-empty">No restaurant listings are available here yet.</p>';
  if(!places.length&&category)return '<p class="home-card-empty">No verified local-dish listings are available yet.</p>';
  if(!places.length&&maxPrice!==null)return `<p class="home-card-empty">No meals found within GH₵${maxPrice.toFixed(2)} yet.</p>`;
  return places.slice(0,limit).map((p,i)=>{
    const meals=menuFor(p).filter(meal=>!category||meal.categoryId===category).slice(0,2).map(meal=>`${esc(meal.name)}${typeof meal.price==='number'?' · '+money(meal.price):' · price requires verification'}`).join(' · ');
    const status=displayDataStatus(p);
    const photo=venuePhoto(p);
    const photoLabel=photo.src
      ?(photo.representative?'Illustrative restaurant setting, not this venue':`Verified venue photo of ${esc(p.name)}`)
      :`No restaurant photo available for ${esc(p.name)}`;
    const meta=compact
      ?`${esc(p.area||p.branch||city().name)} · ${meals||'Explore the menu'}`
      :`${esc(p.branch||p.area||'Branch requires verification')} · ${esc(p.addr||'Address requires verification')}${status?' · '+esc(status):''} · ${meals||'Menu requires verification'}`;
    return `<button class="home-card" data-a="open" data-id="${esc(p.id)}">
      <span class="home-card-art home-art-${i%4}" role="img" aria-label="${photoLabel}">${photo.src?`<img src="${esc(photo.src)}" alt="" loading="eager">`:''}</span>
      <span class="home-card-name">${esc(p.name)}</span><span class="home-card-meta">${meta}</span>
    </button>`;
  }).join('');
}
function homeMealCards({budgetIndex=1,category=null,savedOnly=false,limit=4}={}){
  const places=savedOnly?[...S.saved.values()]:samplePlaces().filter(p=>p.dataStatus==='verified');
  const meals=[];
  places.forEach(place=>{
    if(place.dataStatus!=='verified')return;
    menuFor(place).forEach(meal=>{
      if(meal.priceStatus!=='verified'||!matchesBudget(meal.price,budgetIndex))return;
      if(category&&meal.categoryId!==category)return;
      meals.push({place,meal});
    });
  });
  meals.sort((a,b)=>a.meal.price-b.meal.price||a.place.name.localeCompare(b.place.name));
  if(!meals.length)return savedOnly
    ?'<p class="home-card-empty">Save a restaurant to see its verified meals here.</p>'
    :'<p class="home-card-empty">No verified menu prices are available in this range yet.</p>';
  return meals.slice(0,limit).map(({place,meal},i)=>{
    const image=safeImageUrl(meal.image);
    return `<button class="home-meal-card" data-a="open" data-id="${esc(place.id)}">
      <span class="home-meal-art home-art-${i%6}" aria-hidden="true">${image?`<img src="${esc(image)}" alt="" loading="lazy">`:'🍽️'}<span class="home-meal-tag">Fits budget</span></span>
      <span class="home-meal-name">${esc(meal.name)}</span><span class="home-meal-meta"><b>${money(meal.price)}</b><span>${esc(place.name)}</span></span>
    </button>`;
  }).join('');
}

const views={
  0(){
    const cityName=city().name;
    const firstName=S.currentUser?esc(S.currentUser.name.split(' ')[0]):'there';
    const categories=[{k:'all',e:'🍽️',n:'All'},{k:'saved',e:'❤️',n:'Saved'},...FOODS]
      .map(f=>`<button class="home-cat" data-a="home-category" data-k="${esc(f.k)}" aria-pressed="${S.homeCategory===f.k}">${esc(f.e)} ${esc(f.n)}</button>`).join('');
    const budgetIndex=S.budget===null?1:S.budget;
    const mealBudgets=BUDGETS.map((budget,i)=>`<button data-a="home-budget-filter" data-i="${i}" aria-pressed="${budgetIndex===i}">${esc(budget.n)}</button>`).join('');
    const category=S.homeCategory==='all'||S.homeCategory==='saved'?null:S.homeCategory;
    const fittedMeals=homeMealCards({budgetIndex,category,savedOnly:S.homeCategory==='saved'});
    const topRated=homePlaceCards({verifiedOnly:true,limit:4,compact:true});
    const localFavourites=homePlaceCards({category:'local',verifiedOnly:true});
    return `<div class="view home-page">
      <header class="home-top">
        <button class="home-location" data-a="home-location" aria-label="Choose delivery area">${ico.pin}<span><small>Delivering to</small><b>${esc(cityName)}</b></span></button>
        <button class="home-avatar" data-a="tab" data-t="account" aria-label="Open account">${esc((S.currentUser&&S.currentUser.name.charAt(0)||'U').toUpperCase())}</button>
      </header>
      <section class="home-greeting"><h1>Hi ${firstName}, let's find food that fits your budget.</h1></section>
      <section class="home-budget" aria-label="Monthly food budget">
        <div class="home-budget-copy"><small>MONTHLY FOOD BUDGET</small><div class="home-budget-amount"><span>GH₵</span>${S.monthlyBudget.toFixed(2)}</div><p>Your monthly spending limit</p></div>
        <div class="home-budget-actions"><button data-a="tab" data-t="budget">Change limit</button><button data-a="start">Find food</button></div>
      </section>
      <label class="home-search"><span aria-hidden="true">⌕</span><input id="home-search" placeholder="Search meals or restaurants" aria-label="Search meals or restaurants"><button data-a="search-home">Search</button></label>
      <div class="home-cats" role="group" aria-label="Food categories">${categories}</div>
      <section class="home-section" aria-label="Meals that fit your budget">
        <div class="home-section-head"><div><h2>Fits your budget?</h2><p>${esc(BUDGETS[budgetIndex].s)}</p></div><button data-a="home-see-budget">See all</button></div>
        <div class="home-budget-picks">${mealBudgets}</div><div class="home-rail">${fittedMeals}</div>
      </section>
      <button class="home-promo home-savings" data-a="tab" data-t="budget"><span class="home-promo-icon" aria-hidden="true">🪙</span><span class="home-promo-copy"><strong>Save GH₵120 this month</strong><small>Example savings goal only. Actual savings depend on your food choices.</small></span></button>
      <section class="home-section" aria-label="Top rated restaurants near you">
        <div class="home-section-head"><div><h2>Top rated near you</h2><p>Explore restaurants around ${esc(cityName)}</p></div><button data-a="home-see-rated">See all</button></div>
        <div class="home-rail">${topRated}</div>
      </section>
      <section class="home-delivery-section" aria-label="Lower delivery fees">
        <div class="home-delivery-card"><span class="home-delivery-icon" aria-hidden="true">🛵</span><div class="home-delivery-copy"><h2>Lower delivery fees</h2><p>Pick up to skip delivery fees.</p></div><button class="home-delivery-action" data-a="home-pickup" aria-label="Browse pickup options">Pickup <span aria-hidden="true">→</span></button></div>
      </section>
      <section class="home-section"><div class="home-section-head"><h2>Explore local favourites</h2><button data-a="home-food" data-k="local">See all</button></div><div class="home-rail">${localFavourites}</div></section>
    </div>`;
  },
  1(){return `<div class="view q">${topbar(1)}<h2>What are you craving?</h2><p class="sub">Pick one or more, then continue.</p>
    <div class="grid2">${FOODS.map(f=>`<button class="opt" data-a="food" data-k="${f.k}" aria-pressed="${S.foods.has(f.k)}"><span class="e" aria-hidden="true">${f.e}</span><b>${f.n}</b><small>${f.s}</small></button>`).join('')}</div>
    <div class="foot"><button class="btn primary" data-a="next">Next</button></div></div>`},
  2(){return `<div class="view q">${topbar(2)}<h2>How much can you spend?</h2><p class="sub">Per person, for one meal.</p>
    <div class="list">${BUDGETS.map((b,i)=>`<button class="opt row" data-a="budget" data-i="${i}" aria-pressed="${S.budget===i}"><b>${b.n}</b><small>${b.s}</small></button>`).join('')}</div>
    <div class="foot"><button class="btn primary" data-a="next">Next</button></div></div>`},
  3(){return `<div class="view q">${topbar(3)}<h2>Where are you?</h2><p class="sub">Pick an area in ${city().name}, use your live location, or skip this filter.</p>
    <div class="chips">${Object.keys(city().areas).map(a=>`<button class="chip" data-a="area" data-n="${esc(a)}" aria-pressed="${S.area===a&&!S.live}">${esc(a)}</button>`).join('')}</div>
    <button class="loc ${S.live?'on':''}" data-a="loc">${ico.pin}<span>${S.locating?'Finding you...':S.live&&S.user?'Live location on: '+esc(S.area):'Use my live location'}</span></button>
    <div class="foot"><button class="btn primary" data-a="next">Show my matches</button></div></div>`},
  4(){
    const head=`<div class="top">${backBtn()}<button class="pill" data-a="saved">Saved${S.saved.size?' ('+S.saved.size+')':''}</button><button class="pill" data-a="refresh">Refresh</button></div>
      <h2>Your matches</h2><p class="sum">${[...S.foods].map(foodName).join(', ')||'Any category'} · ${S.budget===null?'Any budget':BUDGETS[S.budget].n} · ${esc(S.live?'near you':(S.area||'Any location'))}. <button data-a="edit">Change answers</button></p>`;
    if(S.loading)return `<div class="view rh">${head}<p class="livebar">Finding places near ${esc(S.live?'you':(S.area||city().name))}...</p><div class="skel"><i></i><i></i><i></i></div></div>`;
    const list=rank();
    const pick=list[0];
    const smartPick=pick&&hasAnswers()?`<aside class="match-ai-insight" aria-label="DineMatch recommendation">
      <strong>DineMatch smart pick</strong>
      <p>${esc(pick.p.name)} is your strongest match${pick.matches[0]?' for '+esc(pick.matches[0].name):''} based on your selected filters.</p>
      <small>Ranked from menu categories and prices; distance is included only when your live location is available.</small>
    </aside>`:'';
    const controls=`<section class="match-controls" aria-label="Restaurant filters">
      <label class="match-search" for="restaurant-search">Search restaurants or dishes
        <input class="inp" id="restaurant-search" type="search" value="${esc(S.search)}" placeholder="Restaurant name, dish, or address" autocomplete="off">
      </label>
      <div class="match-filter-grid">
        <label>Location<select class="inp" data-filter="location"><option value="">Any location</option>${Object.keys(city().areas).map(a=>`<option value="${esc(a)}" ${S.area===a?'selected':''}>${esc(a)}</option>`).join('')}</select></label>
        <label>Budget<select class="inp" data-filter="budget"><option value="">Any budget</option>${BUDGETS.map((b,i)=>`<option value="${i}" ${S.budget===i?'selected':''}>${b.n}</option>`).join('')}</select></label>
      </div>
      <div class="match-categories" aria-label="Food category">
        <button class="chip" data-a="clear-categories" aria-pressed="${S.foods.size===0}">Any category</button>
        ${FOODS.map(f=>`<button class="chip" data-a="food" data-k="${esc(f.k)}" aria-pressed="${S.foods.has(f.k)}">${esc(f.e)} ${esc(f.n)}</button>`).join('')}
      </div>
      <div class="match-control-foot"><button class="pill" data-a="clear-filters">Clear all filters</button></div>
    </section>
    <p class="match-count" id="match-count" aria-live="polite">${list.length} matching restaurant${list.length===1?'':'s'}</p>`;
    if(!list.length)return `<div class="view rh">${head}${controls}${statusLine()}<div class="empty"><b>No meals match those filters</b><p>Only menu items that satisfy the selected location, category, budget, and search are included. Unknown prices are excluded when a budget is selected. Try clearing or changing a filter.</p></div></div>`;
    const seg=`<div class="seg" role="group" aria-label="Show as"><button data-a="view" data-v="list" aria-pressed="${S.view==='list'}">List</button><button data-a="view" data-v="map" aria-pressed="${S.view==='map'}">Map</button></div>`;
    const body=S.view==='map'?`<div class="mapbox-wrap"><div class="mapbox" id="map4" role="region" aria-label="Map of matches"></div><button class="map-reset" data-a="resetmap" type="button">Reset to ${esc(S.area||city().name)}</button></div><p class="maphint">${S.live?'Verified restaurant pins appear when coordinates are available.':'Enable live location to calculate distances.'} Restaurant pins are shown only for verified GPS coordinates.</p>`
      :`<div class="cards">${list.map(({p,d,s,matches})=>card(p,matchBadge(s),d,matches)).join('')}</div>`;
    return `<div class="view rh">${head}${controls}${statusLine()}${smartPick}${seg}${body}</div>`;
  },
  5(){
    const p=getPlace(S.sel);if(!p)return views[0]();
    const ans=hasAnswers(),d=S.live&&S.user?haversine(S.user,p):null;
    const matches=ans?matchingMealsFor(p):[];
    const s=ans?score(p,d,matches):null;
    const hits=ans?[...new Set(matches.map(m=>m.categoryId).filter(Boolean))].map(x=>foodName(x).toLowerCase()):[];
    const saved=S.saved.has(p.id);
    const photo=venuePhoto(p);
    const reviews=p.reviews!=null?`(${p.reviews} reviews)`:'(review count requires verification)';
    const distance=d==null?(p.lat==null?'Restaurant GPS requires verification':'Enable live location to calculate distance'):fmtKm(d)+' from you';
    const rows=[['Branch',esc(p.branch||'Requires verification')],['Location',esc(p.area||'Requires verification')],
      displayDataStatus(p)?['Data status',esc(displayDataStatus(p))]:null,['Type',esc(typeTags(p).join(', '))],['Distance',distance],
      p.addr?['Address',esc(p.addr)+(p.addressStatus==='requires-verification'?' (requires verification)':'')]:['Address','Requires verification'],
      p.rating!=null?[(p.ratingSource||'Google')+' rating',`${p.rating}/5 ${reviews}`]:p.directoryRecord?['Google rating','Requires verification']:null,
      p.directoryRecord?['Description',esc(p.description||'Requires verification')]:null,
      p.hours?['Opening hours',esc(p.hours)]:p.directoryRecord?['Opening hours','Requires verification']:null,
      p.directoryRecord?['GPS coordinates',p.lat!=null&&p.lon!=null?`${p.lat}, ${p.lon}`:'Requires verification']:null,
      p.phone?['Phone',`<a href="tel:${esc(p.phone.replace(/[^\d+]/g,''))}">${esc(p.phone)}</a>`]:null].filter(Boolean);
    return `<div class="view detail"><div class="top">${backBtn()}</div>
      <div class="hero" role="img" aria-label="${photo.src
        ?(photo.representative?'Illustrative restaurant setting, not this venue':`Verified venue photo of ${esc(p.name)}`)
        :`No restaurant photo available for ${esc(p.name)}`}">${photo.src?`<img src="${esc(photo.src)}" alt="" loading="eager">`:''}</div>
      <h2>${esc(p.name)}</h2>
      <p class="facts">${displayDataStatus(p)?esc(displayDataStatus(p))+' restaurant record':'Restaurant details'}${s?' · '+(s.total?s.total+'% match score':'Matches the selected filters'):''}</p>
      ${s?`<div class="sec"><h3>Why it matched</h3><ul class="why">
        <li>${hits.length?'Matching category: '+hits.join(' and '):'No selected category is verified for a priced dish'}</li>
        <li>${matches.length?'Matching menu items fit '+(S.budget===null?'the selected filters':BUDGETS[S.budget].n):'No menu item matches the selected filters'}</li>
        <li>${d==null?'Distance requires verified restaurant coordinates.':fmtKm(d)+' away'}</li></ul></div>`:''}
      <div class="sec"><h3>Matching menu items</h3><div class="menu">${menuHtml(p,true)}</div>
        <p class="credit">Some menu prices on this page are illustrative and are not verified real-world prices.</p></div>
      <div class="sec"><h3>Details</h3>${rows.map(r=>`<div class="row2"><span>${r[0]}</span><span>${r[1]}</span></div>`).join('')}</div>
      <div class="foot"><button class="btn primary" data-a="dir" ${p.lat==null||p.lon==null?'disabled title="Restaurant coordinates require verification"':''}>Get directions</button>
      ${p.lat==null||p.lon==null?'<p class="credit">Directions and delivery require verified restaurant coordinates.</p>':''}
      <button class="btn ghost ${saved?'done':''}" data-a="save" data-id="${esc(p.id)}">${saved?'Saved':'Save place'}</button></div></div>`},
  6(){
    const p=getPlace(S.sel);if(!p)return views[0]();
    if(p.lat==null||p.lon==null)return `<div class="view detail"><div class="top">${backBtn('Back to place details')}</div><h2>Directions unavailable</h2><p class="empty">The restaurant's GPS coordinates have not been verified yet.</p><button class="btn ghost" data-a="back">Back to details</button></div>`;
    const hasOrigin=S.live&&S.user,o=origin(),gm=`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`+(hasOrigin?`&origin=${o.lat},${o.lon}`:'');
    const r=S.route&&S.route.id===p.id?S.route:null;
    return `<div class="view detail"><div class="top">${backBtn('Back to place details')}</div>
      <h2>Directions</h2><p class="facts">${esc(p.name)}${p.addr?', '+esc(p.addr):''}</p>
      <div class="mapbox tall" id="map6" role="region" aria-label="Route map"></div>
      ${hasOrigin?`<div class="trip"><div><b id="tdist">${r?fmtKm(r.km):'...'}</b><span>${r&&r.straight?'Straight line':'By road'}</span></div>
        <div><b id="ttime">${r?(r.min!=null?r.min+' min':'n/a'):'...'}</b><span>${r&&r.min!=null?'By car, no traffic':'Time unavailable'}</span></div></div>`:'<p class="maphint">The map shows the restaurant location. Enable live location to calculate a route or distance.</p>'}
      ${hasOrigin?'<p class="maphint">Starting from your verified live location.</p>':''}
      <div class="foot"><a class="btn primary" href="${gm}" target="_blank" rel="noopener">Open in Google Maps</a>
      <button class="btn ghost" data-a="back">Back to details</button></div></div>`},
  7(){
    const list=[...S.saved.values()];
    return `<div class="view rh"><div class="top">${backBtn()}</div><h2>Saved places</h2>
      <p class="sum">${list.length?list.length+' saved. Tap one to open it.':'Places you save will show up here.'}</p>
      ${list.length?`<div class="cards">${list.map(p=>card(p,'Saved',S.live&&S.user?haversine(S.user,p):null)).join('')}</div>`:
      `<div class="empty"><b>Nothing saved yet</b><p>Open a place from your matches and tap Save place.</p><button class="btn primary" data-a="start">Find a place to eat</button></div>`}</div>`},
  8(){
    const c=S.mp.center||origin(),inCity=Object.keys(CITIES).map(k=>`<button data-a="mcity" data-c="${k}" aria-pressed="${S.city===k}">${CITIES[k].name}</button>`).join('');
    return `<div class="view mapview"><div class="mhead"><div class="seg" role="group" aria-label="City">${inCity}</div><button class="pill" data-a="mlocate">${S.locating?'Finding...':'Locate me'}</button></div>
      <div class="mapfull" id="map8" role="region" aria-label="Map of food vendors"></div>
      <div class="mfoot"><span id="mstat">${S.mp.loading?'Loading places...':S.mp.places.length?'Restaurant GPS coordinates are required to show map pins.':'Move the map, then search'}</span><button class="pill" data-a="msearch">Search this area</button></div></div>`},
  9(){
    const v=S.cart.vendor;
    if(!v||!S.cart.items.length)return `<div class="view rh"><div class="top">${backBtn()}</div><h2>Your basket</h2><div class="empty"><b>Your basket is empty</b><p>Open a place and add dishes from its menu.</p><button class="btn primary" data-a="tab" data-t="matches">Find food</button></div></div>`;
    const t=totals(),del=t.del;
    const rows=S.cart.items.map(i=>`<div class="crow">${dimg(i.key,i.image)}<div><b>${esc(i.name)}</b><small>${money(i.price)} each</small></div>
      <div class="stepper"><button data-a="qty" data-k="${i.key}" data-d="-1" aria-label="Remove one ${esc(i.name)}">−</button><span>${i.qty}</span><button data-a="qty" data-k="${i.key}" data-d="1" aria-label="Add one ${esc(i.name)}">+</button></div></div>`).join('');
    const pays=PAYS.map(([k,l])=>`<button class="chip" data-a="pay" data-v="${k}" aria-pressed="${S.form.pay===k}">${l}</button>`).join('');
    const deliv=S.mode==='delivery'?`<label class="lbl" for="f-address">Delivery address</label>
      <input class="inp" id="f-address" data-f="address" value="${esc(S.form.address)}" placeholder="House number, street, landmark" autocomplete="street-address">
      <button class="loc" data-a="pinme" style="margin-top:10px" ${del.km===null?'disabled':''}>${ico.pin}<span>${S.form.dest?'Pinned at your live location':'Pin my live location for the rider'}</span></button>
      ${del.km===null?'<p class="livebar warn">Delivery is unavailable until this restaurant’s GPS coordinates are verified. Pickup remains available.</p>':`<div class="mapbox checkout-map" id="map-checkout" role="region" aria-label="Select your delivery location"></div>
      <p class="maphint">Tap the map to place the delivery pin. The route will run from the restaurant to this location.</p>
      ${del.ok?`<p class="maphint">About ${fmtKm(del.km)} from ${esc(v.name)}. Ready and delivered in about ${del.eta} min.</p>`:`<p class="livebar warn">This address is more than 10 km away. Delivery is not available. Choose pickup.</p>`}`}`
      :`<p class="livebar">Collect at ${esc(v.name)}${v.addr?', '+esc(v.addr):''}. Ready in about 15 min.</p>`;
    return `<div class="view detail"><div class="top">${backBtn()}</div><h2>Your basket</h2><p class="facts">From ${esc(v.name)}</p>
      <div class="sec" style="margin-top:8px">${rows}</div>
      <div class="sec"><h3>Pickup or delivery</h3><div class="seg" role="group" aria-label="Order type"><button data-a="mode" data-v="pickup" aria-pressed="${S.mode==='pickup'}">Pickup</button><button data-a="mode" data-v="delivery" aria-pressed="${S.mode==='delivery'}">Delivery</button></div>${deliv}</div>
      <label class="lbl" for="f-phone">Your phone number</label>
      <input class="inp" id="f-phone" data-f="phone" type="tel" value="${esc(S.form.phone)}" placeholder="024 000 0000" autocomplete="tel">
      <label class="lbl" for="f-note">Note for the vendor (optional)</label>
      <input class="inp" id="f-note" data-f="note" value="${esc(S.form.note)}" placeholder="Less pepper, extra egg...">
      <div class="sec"><h3>Pay with</h3><div class="chips" style="margin-top:0">${pays}</div>
        <p class="maphint">${S.form.pay==='cash'?'Pay in cash when you '+(S.mode==='delivery'?'receive':'collect')+' your food.':'You get a prompt on your phone to approve.'}</p></div>
      <div class="sec"><div class="row2"><span>Food</span><span>${money(t.sub)}</span></div>
        ${S.mode==='delivery'?`<div class="row2"><span>Delivery fee</span><span>${del.km===null?'Unavailable':money(t.fee)}</span></div>`:''}
        <div class="row2"><span>Service fee</span><span>${money(t.svc)}</span></div>
        <div class="row2 big"><span>Total</span><span>${money(t.total)}</span></div></div>
      <div class="foot"><button class="btn primary" data-a="place" ${S.mode==='delivery'&&!del.ok?'disabled':''}>Place order · ${money(t.total)}</button></div>
      ${S.paymentPrompt?`<div class="payment-prompt" role="dialog" aria-modal="true" aria-labelledby="payment-title">
        <div class="payment-card"><h3 id="payment-title">Approve ${esc(PAYS.find(p=>p[0]===S.form.pay)[1])} payment</h3>
          <p>Check your phone for the payment prompt and confirm <b>${money(t.total)}</b> for ${esc(v.name)}.</p>
          <p class="maphint">This demo does not take real money.</p>
          <div class="payment-actions"><button class="btn ghost" data-a="cancel-payment">Cancel</button><button class="btn primary" data-a="confirm-payment">Confirm and pay</button></div>
        </div></div>`:''}</div>`;
  },
  10(){
    return `<div class="view rh"><h2>Your orders</h2><p class="sum">${S.orders.length?'Tap an order to track it.':'Orders you place will show up here.'}</p>
      ${S.orders.length?`<div class="cards">${S.orders.map(o=>`<button class="card" data-a="vieworder" data-id="${o.id}"><div class="av" aria-hidden="true">${o.mode==='delivery'?'🛵':'🛍'}</div>
        <div><div class="t"><b>${esc(o.vendor.name)}</b><span class="badge">${esc(stageName(o))}</span></div>
        <div class="m">${o.id} · ${o.mode==='delivery'?'Delivery':'Pickup'} · ${money(o.total)} · ${formatDateTime(o.created)}</div></div></button>`).join('')}</div>`
      :`<div class="empty"><b>No orders yet</b><p>Find a place, add dishes to your basket and place an order.</p><button class="btn primary" data-a="tab" data-t="matches">Find food</button></div>`}</div>`;
  },
  11(){
    const o=curOrder();if(!o)return views[10]();
    const names=STAGE_NAMES[o.mode],steps=o.cancelled?'':`<ol class="stp">${names.map((n,i)=>`<li class="${i<o.stage?'done':i===o.stage?(o.stage===3?'done now':'now'):''}">${n}</li>`).join('')}</ol>`;
    const done=o.stage>=3;
    const gm=`https://www.google.com/maps/dir/?api=1&destination=${o.vendor.lat},${o.vendor.lon}`;
    return `<div class="view detail"><div class="top">${backBtn()}</div>
      <h2>${o.cancelled?'Order cancelled':done?(o.mode==='delivery'?'Delivered':'Collected'):'Order '+esc(stageName(o)).toLowerCase()}</h2>
      <p class="facts">${o.id} · ${esc(o.vendor.name)} · ${o.mode==='delivery'?'Delivery':'Pickup'} · ${formatDateTime(o.created)}</p>
      ${!o.cancelled&&!done?`<p class="eta" id="eta">${etaText(o)}</p>`:''}
      ${steps}
      ${o.cancelled?`<p class="livebar warn">This order was cancelled. ${o.pay==='cash'?'Nothing was charged.':'In the live app your MoMo wallet is refunded.'}</p>`:''}
      ${o.mode==='delivery'&&!o.cancelled?`<div class="mapbox tall" id="map11" role="region" aria-label="Delivery map"></div><p class="maphint">Demo rider moves faster than real life.</p>`
        :!o.cancelled?`<p class="livebar">Collect at ${esc(o.vendor.name)}${o.vendor.addr?', '+esc(o.vendor.addr):''}.</p><a class="btn ghost small" href="${gm}" target="_blank" rel="noopener">Open vendor in Google Maps</a>`:''}
      <div class="sec"><h3>Your order</h3>${o.items.map(i=>`<div class="row2"><span>${i.qty} × ${esc(i.name)}</span><span>${money(i.qty*i.price)}</span></div>`).join('')}
        ${o.mode==='delivery'?`<div class="row2"><span>Delivery fee</span><span>${money(o.fee)}</span></div>`:''}
        <div class="row2"><span>Service fee</span><span>${money(o.svc)}</span></div><div class="row2 big"><span>Total</span><span>${money(o.total)}</span></div>
        <div class="row2"><span>Paid with</span><span>${esc(PAYS.find(p=>p[0]===o.pay)[1])}</span></div>
        ${o.address?`<div class="row2"><span>Deliver to</span><span>${esc(o.address)}</span></div>`:''}</div>
      ${done&&!o.cancelled?(o.rating?`<p class="rated">Rated ${'★'.repeat(o.rating)}${'☆'.repeat(5-o.rating)}</p>`:S.ratingOrder===o.id?`<div class="rating-box"><b>How was your order?</b><div class="rating-stars">${[1,2,3,4,5].map(n=>`<button data-a="rate" data-id="${o.id}" data-rating="${n}" aria-label="Rate ${n} out of 5">★</button>`).join('')}</div></div>`:`<button class="btn primary" data-a="rate-start" data-id="${o.id}">Rate order</button>`):''}
      <div class="foot"><button class="btn primary" data-a="ordhelp" data-id="${o.id}">Get help with this order</button>
      ${!o.cancelled&&o.stage<2?`<button class="btn ghost" data-a="cancel" data-id="${o.id}">Cancel order</button>`:''}</div></div>`;
  },
  12(){
    ensureGreeting();
    const ph=SUPPORT.phone?`<a href="tel:${esc(SUPPORT.phone.replace(/[^\d+]/g,''))}"><span>Call support</span><small>${esc(SUPPORT.phone)}</small></a>`:`<button data-a="nochan"><span>Call support</span><small>Number set at launch</small></button>`;
    const wa=SUPPORT.whatsapp?`<a href="https://wa.me/${esc(SUPPORT.whatsapp.replace(/\D/g,'').replace(/^0/,'233'))}" target="_blank" rel="noopener"><span>WhatsApp</span><small>Chat with an agent</small></a>`:`<button data-a="nochan"><span>WhatsApp</span><small>Number set at launch</small></button>`;
    const em=`<a href="mailto:${esc(SUPPORT.email)}"><span>Email</span><small>${esc(SUPPORT.email)}</small></a>`;
    const quick=['Where is my order?','Change my address','Payment problem','Cancel an order','Something is wrong with my food','Talk to an agent'];
    return `<div class="view detail"><h2>Customer support</h2><p class="facts">Agents online ${esc(SUPPORT.hours)}.</p>
      <div class="chan">${ph}${wa}${em}</div>
      <div class="sec"><h3>Chat with us</h3><div class="chatlog" id="chatlog" role="log" aria-live="polite">${S.chat.map(m=>`<div class="msg ${m.from}">${esc(m.text)}</div>`).join('')}</div>
      <div class="chips">${quick.map(q=>`<button class="chip" data-a="quick" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="chatin"><input class="inp" id="chatin" placeholder="Type your message" aria-label="Type your message" autocomplete="off"><button data-a="send">Send</button></div></div></div>`;
  },
  18(){return `<div class="view budget-editor"><div class="top">${backBtn()}</div>
    <h2>Set your food budget</h2><p class="sub">Choose how much you want to spend on food this month.</p>
    <div class="budget-choice"><div class="budget-choice-head"><span>Monthly budget</span><output id="budget-output">GH₵ ${S.monthlyBudget.toFixed(2)}</output></div>
      <input id="budget-range" type="range" min="0" max="3000" step="0.01" value="${S.monthlyBudget}" aria-label="Monthly food budget">
      <div class="budget-range-labels"><span>GH₵0.00</span><span>GH₵3,000.00</span></div>
    </div>
    <p class="budget-note">You can update this anytime. Your homepage will use this amount to track your food spending.</p>
    <div class="foot"><button class="btn primary" data-a="update-budget">Update budget</button></div>
  </div>`},
  13(){return `<div class="view auth-screen"><div class="auth-body">
    ${backBtn()}<h2 class="auth-title">Welcome back</h2><p class="auth-lead">Sign in with your email and password.</p>
    <p class="auth-notice">Accounts are stored only in this browser.</p>
    <label class="auth-field"><input id="login-email" type="email" placeholder="Email address" autocomplete="email" aria-label="Email address"></label>
    <label class="auth-field"><input id="login-pass" type="password" placeholder="Password" autocomplete="current-password" aria-label="Password"><button type="button" data-a="toggle-pass" data-target="login-pass" aria-label="Show password">${svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</button></label>
    <div class="auth-opts"><span></span><button class="auth-link" data-a="auth-screen" data-s="15">Forgot password?</button></div>
    <button class="auth-action" data-a="do-login">Sign in</button>
    <div class="auth-or">Or continue with</div>
    <button class="auth-social" data-a="social" data-provider="Google"><b>G</b> Continue with Google</button>
    <button class="auth-social" data-a="social" data-provider="Apple">Continue with Apple</button>
    <p class="auth-foot">Don't have an account? <button class="auth-link" data-a="auth-screen" data-s="14">Create account</button></p></div></div>`},
  14(){return `<div class="view auth-screen"><div class="auth-body">
    ${backBtn()}<h2 class="auth-title">Create your account</h2><p class="auth-lead">Join DineMatch to discover local favourites.</p>
    <p class="auth-notice">Your account is saved only in this browser.</p>
    <label class="auth-field"><input id="reg-name" type="text" placeholder="Full name" autocomplete="name" aria-label="Full name"></label>
    <label class="auth-field"><input id="reg-email" type="email" placeholder="Email address" autocomplete="email" aria-label="Email address"></label>
    <label class="auth-field"><input id="reg-pass" type="password" placeholder="Password" autocomplete="new-password" aria-label="Password"><button type="button" data-a="toggle-pass" data-target="reg-pass" aria-label="Show password">${svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</button></label>
    <label class="auth-field"><input id="reg-confirm" type="password" placeholder="Confirm password" autocomplete="new-password" aria-label="Confirm password"><button type="button" data-a="toggle-pass" data-target="reg-confirm" aria-label="Show password">${svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</button></label>
    <button class="auth-action" data-a="do-register">Create account</button>
    <p class="auth-foot">Already have an account? <button class="auth-link" data-a="auth-screen" data-s="13">Sign in</button></p></div></div>`},
  15(){return `<div class="view auth-screen"><div class="auth-body">
    ${backBtn()}<h2 class="auth-title">Forgot password?</h2><p class="auth-lead">Enter your email to request a password reset.</p>
    <p class="auth-notice">Password reset emails aren't available for browser-only accounts.</p>
    <label class="auth-field"><input type="email" placeholder="Email address" autocomplete="email" aria-label="Email address"></label>
    <button class="auth-action" data-a="password-reset-unavailable">Send reset link</button>
    <p class="auth-foot">Remembered your password? <button class="auth-link" data-a="auth-screen" data-s="13">Back to sign in</button></p>
  </div></div>`},
  16(){const user=S.currentUser;if(!user)return views[13]();
    const name=esc(user.name||'DineMatch user'),email=esc(user.email||'');
    const initial=esc((user.name||'D').trim().charAt(0).toUpperCase()||'D');
    return `<div class="view account-page">
      <header class="account-head"><div><small>DINEMATCH ACCOUNT</small><h2>Account</h2></div><div class="account-avatar" aria-hidden="true">${initial}</div></header>
      <section class="account-card profile-card">
        <div class="account-section-title"><div><h3>Profile</h3><p>Your personal details</p></div></div>
        <div class="account-field"><span>Name</span><b>${name}</b></div>
        <div class="account-field"><span>Email</span><b>${email}</b></div>
        <p class="account-note">Your account is stored in this browser only.</p>
      </section>
      <section class="account-card">
        <button class="account-row" data-a="saved"><span class="account-icon" aria-hidden="true">♥</span><span><b>Favourites</b><small>${S.saved.size?S.saved.size+' saved place'+(S.saved.size===1?'':'s'):'Your saved restaurants and vendors'}</small></span><i aria-hidden="true">›</i></button>
      </section>
      <section class="account-card">
        <div class="account-section-title"><div><h3>Appearance</h3><p>Light mode is always on.</p></div></div>
      </section>
      <section class="account-card">
        <button class="account-row" data-a="account-support"><span class="account-icon" aria-hidden="true">?</span><span><b>Customer support</b><small>Get help with DineMatch</small></span><i aria-hidden="true">›</i></button>
      </section>
      <button class="account-logout" data-a="logout">Log out</button>
    </div>`},
  17(){return `<div class="view auth-welcome">
    <img class="welcome-cover" src="assets/images/dinematch-welcome.jpeg" alt="DineMatch logo surrounded by Ghanaian dishes" fetchpriority="high">
    <div class="welcome-panel">
      <h2>Welcome to DineMatch</h2><p>Find fresh meals and local favourites delivered or ready for pickup in Accra.</p>
      <button class="auth-action" data-a="welcome-continue">Continue</button>
    </div></div>`}
};
function etaText(o){
  const el=(Date.now()-o.created)/1000,left=Math.max(1,Math.ceil(o.eta*Math.max(.05,1-el/STAGE_T[3])));
  return o.mode==='delivery'?`Arriving in about ${left} min`:(o.stage>=2?'Your food is ready':`Ready in about ${left} min`);
}

/* ---------- maps ---------- */
function destroyMap(){if(map){map.remove();map=null}youMarker=null;mapLayer=null;riderMarker=null}
function baseMap(id,o,zoom,showYou){
  const el=document.getElementById(id);if(!el)return null;
  if(!window.L){
    el.innerHTML='<p class="mapfail">The map library could not be loaded. Restaurant results remain available below.</p>';
    return null;
  }
  destroyMap();
  map=L.map(id,{zoomControl:true}).setView([o.lat,o.lon],zoom);
  L.tileLayer(OSM_TILES,{
    maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>'
  }).addTo(map);
  if(showYou!==false)youMarker=L.marker([o.lat,o.lon],{icon:L.divIcon({className:'',html:'<div class="you" title="You"></div>',iconSize:[18,18],iconAnchor:[9,9]}),keyboard:false,interactive:false,zIndexOffset:-1000}).addTo(map);
  return map;
}
const numIcon=(h,cls,sz)=>L.divIcon({className:'',html:`<div class="pin ${cls||''}">${h}</div>`,iconSize:[sz,sz],iconAnchor:[sz/2,sz/2]});
function popupFor(p){
  const matching=matchingMealsFor(p);
  const meals=matching.map(m=>`${esc(m.name)} · ${typeof m.price==='number'?money(m.price):'Price requires verification'}`).join('<br>');
  return `<b>${esc(p.name)}</b>${displayDataStatus(p)?'<br>'+esc(displayDataStatus(p)):''}<br>${esc(p.branch||p.area||'Branch requires verification')}<br>${esc(p.addr||'Address requires verification')}<br>${esc(typeTags(p).join(', '))}${meals?'<br>'+meals:''}<button class="pop" data-a="open" data-id="${esc(p.id)}">View details</button>`;
}
function clusterPlaces(places){
  const clusters=[];
  places.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)).forEach(p=>{
    let cluster=clusters.find(c=>haversine({lat:c.lat,lon:c.lon},p)<0.65);
    if(!cluster){cluster={lat:p.lat,lon:p.lon,places:[p]};clusters.push(cluster)}
    else{
      const count=cluster.places.length;
      cluster.lat=(cluster.lat*count+p.lat)/(count+1);
      cluster.lon=(cluster.lon*count+p.lon)/(count+1);
      cluster.places.push(p);
    }
  });
  return clusters;
}
function initResultsMap(list){
  const o=origin();if(!baseMap('map4',o,13,false))return;
  const pts=[];
  clusterPlaces(list.map(({p})=>p)).forEach(cluster=>{
    if(cluster.places.length===1){
      const p=cluster.places[0];
      L.marker([p.lat,p.lon],{icon:numIcon('','',26),title:p.name}).addTo(map).bindPopup(popupFor(p));
    }else{
      const names=cluster.places.map(p=>`<button class="pop" data-a="open" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join('');
      L.marker([cluster.lat,cluster.lon],{icon:numIcon(String(cluster.places.length),'cluster',34),title:`${cluster.places.length} restaurants`}).addTo(map).bindPopup(names);
    }
    pts.push([cluster.lat,cluster.lon]);
  });
  if(pts.length>1)map.fitBounds(pts,{padding:[24,24],maxZoom:16});
}
function drawMapMarkers(){
  if(!map||!mapLayer)return;
  mapLayer.clearLayers();
  clusterPlaces(S.mp.places.slice(0,200)).forEach(cluster=>{
    if(cluster.places.length===1){
      const p=cluster.places[0];
      L.marker([p.lat,p.lon],{icon:numIcon('','s',16),title:p.name}).addTo(mapLayer).bindPopup(popupFor(p));
    }else{
      const names=cluster.places.map(p=>`<button class="pop" data-a="open" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join('');
      L.marker([cluster.lat,cluster.lon],{icon:numIcon(String(cluster.places.length),'cluster',34),title:`${cluster.places.length} restaurants`}).addTo(mapLayer).bindPopup(names);
    }
  });
}
function setMapStat(){
  const el=document.getElementById('mstat');
  if(el){
    const pins=S.mp.places.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon)).length;
    el.textContent=S.mp.loading?'Loading places...':S.mp.places.length&&!pins?`${S.mp.places.length} directory records; GPS coordinates require verification before map pins can be shown.`:pins?`${pins} places shown`:'No places found here. Move the map and search again.';
  }
}
function loadMap(lat,lon){
  const k=cityAt(lat,lon);
  if(!k){toast('DineMatch currently covers Accra only');return}
  S.mp.center={lat,lon};const key=k+'|'+lat.toFixed(3)+'|'+lon.toFixed(3);S.mp.key=key;S.mp.loading=true;setMapStat();
  const saveCity=S.city;S.city=k;
  S.mp.places=S.dataError?[]:window.DineMatchFilters.filterRestaurants(samplePlaces(null),{
    locationId:k,neighbourhood:S.area,categories:[...S.foods],budget:S.budget,search:S.search
  }).map(result=>result.restaurant);S.mp.offline=true;S.mp.loading=false;
  S.city=saveCity===k?saveCity:k;
  drawMapMarkers();setMapStat();
}
function initMapScreen(){
  const c=S.mp.center&&S.mp.city===S.city?S.mp.center:origin();
  const o=baseMap('map8',c,14,!!(S.live&&S.user));if(!o)return;
  const [s,w,n,e]=city().bounds;
  map.setMaxBounds([[s-0.1,w-0.1],[n+0.1,e+0.1]]);map.setMinZoom(10);
  if(S.live&&S.user)youMarker.setLatLng([S.user.lat,S.user.lon]);
  mapLayer=L.layerGroup().addTo(map);
  S.mp.city=S.city;
  const key=S.city+'|'+c.lat.toFixed(3)+'|'+c.lon.toFixed(3);
  if(S.mp.key!==key||!S.mp.places.length)loadMap(c.lat,c.lon);else{drawMapMarkers();setMapStat()}
}
function initRouteMap(p){
  if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return;
  if(!S.live||!S.user){
    if(!baseMap('map6',{lat:p.lat,lon:p.lon},13,false))return;
    L.marker([p.lat,p.lon],{icon:numIcon('★','dest',30),title:p.name}).addTo(map);
    return;
  }
  const o=origin();if(!baseMap('map6',o,13))return;
  L.marker([p.lat,p.lon],{icon:numIcon('★','dest',30),title:p.name}).addTo(map);
  map.fitBounds([[o.lat,o.lon],[p.lat,p.lon]],{padding:[30,30],maxZoom:16});
  const draw=r=>{
    if(!map||S.step!==6||S.sel!==p.id)return;
    const pts=r.coords||[[o.lat,o.lon],[p.lat,p.lon]];
    L.polyline(pts,{color:'#000',weight:6,opacity:.95,dashArray:r.straight?'8 8':null}).addTo(map);
    map.fitBounds(pts,{padding:[30,30],maxZoom:16});
    const a=document.getElementById('tdist'),b=document.getElementById('ttime');
    if(a){a.textContent=fmtKm(r.km);a.nextElementSibling.textContent=r.straight?'Straight line':'By road'}
    if(b){b.textContent=r.min!=null?r.min+' min':'n/a';b.nextElementSibling.textContent=r.min!=null?'By car, no traffic':'Time unavailable'}
  };
  if(S.route&&S.route.id===p.id){draw(S.route);return}
  fetchRoute(p,o).then(r=>{S.route=r;draw(r)});
}
async function fetchRoute(p,o){
  const fb={id:p.id,coords:null,km:haversine(o,p),min:null,straight:true};
  const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),10000);
  try{
    const r=await fetch(`https://router.project-osrm.org/route/v1/driving/${o.lon},${o.lat};${p.lon},${p.lat}?overview=full&geometries=geojson`,{signal:ctl.signal});
    const j=await r.json();
    if(j.code!=='Ok'||!j.routes||!j.routes[0])throw new Error('no route');
    const rt=j.routes[0];
    return {id:p.id,coords:rt.geometry.coordinates.map(c=>[c[1],c[0]]),km:rt.distance/1000,min:Math.max(1,Math.round(rt.duration/60)),straight:false};
  }catch(error){
    console.warn('DineMatch could not load an OSRM route; using a straight-line estimate instead:',error);
    return fb;
  }finally{clearTimeout(timeout)}
}
function riderPos(o){
  const pts=o.route&&o.route.coords?o.route.coords:[[o.vendor.lat,o.vendor.lon],[o.dest.lat,o.dest.lon]];
  const el=(Date.now()-o.created)/1000;
  let t=o.stage<2?0:o.stage>=3?1:(el-STAGE_T[2])/(STAGE_T[3]-STAGE_T[2]);t=Math.min(1,Math.max(0,t));
  const f=t*(pts.length-1),i=Math.min(pts.length-2,Math.floor(f)),u=f-i;
  if(pts.length<2)return pts[0];
  return [pts[i][0]+(pts[i+1][0]-pts[i][0])*u,pts[i][1]+(pts[i+1][1]-pts[i][1])*u];
}
function initOrderMap(o){
  if(!o.dest||!Number.isFinite(o.vendor.lat)||!Number.isFinite(o.vendor.lon)||!baseMap('map11',{lat:o.vendor.lat,lon:o.vendor.lon},14,false))return;
  L.marker([o.vendor.lat,o.vendor.lon],{icon:numIcon('★','dest',30),title:o.vendor.name}).addTo(map);
  L.marker([o.dest.lat,o.dest.lon],{icon:L.divIcon({className:'',html:'<div class="you"></div>',iconSize:[18,18],iconAnchor:[9,9]}),title:'Delivery address'}).addTo(map);
  riderMarker=L.marker(riderPos(o),{icon:numIcon('🛵','rider',34),title:'Rider',zIndexOffset:500}).addTo(map);
  const draw=()=>{
    if(!map||S.step!==11||S.orderSel!==o.id)return;
    const pts=o.route&&o.route.coords?o.route.coords:[[o.vendor.lat,o.vendor.lon],[o.dest.lat,o.dest.lon]];
    L.polyline(pts,{color:'#000',weight:5,opacity:.9,dashArray:o.route&&!o.route.straight?null:'8 8'}).addTo(map);
    map.fitBounds(pts,{padding:[30,30],maxZoom:16});if(riderMarker)riderMarker.setLatLng(riderPos(o));
  };
  if(o.route){draw();return}
  fetchRoute({id:o.id,lat:o.dest.lat,lon:o.dest.lon},{lat:o.vendor.lat,lon:o.vendor.lon}).then(r=>{o.route=r;draw()});
}
function initCheckoutMap(){
  const v=S.cart.vendor;if(!v)return;
  if(!Number.isFinite(v.lat)||!Number.isFinite(v.lon))return;
  const d=destPoint();
  if(!baseMap('map-checkout',d,13,false))return;
  L.marker([v.lat,v.lon],{icon:numIcon('★','dest',30),title:v.name}).addTo(map);
  const destination=L.marker([d.lat,d.lon],{icon:L.divIcon({className:'',html:'<div class="you"></div>',iconSize:[18,18],iconAnchor:[9,9]}),title:'Your delivery location'}).addTo(map);
  const line=L.polyline([[v.lat,v.lon],[d.lat,d.lon]],{color:'#000',weight:4,dashArray:'8 8'}).addTo(map);
  map.fitBounds([[v.lat,v.lon],[d.lat,d.lon]],{padding:[25,25],maxZoom:15});
  map.on('click',e=>{
    S.form.dest={lat:e.latlng.lat,lon:e.latlng.lng};
    S.form.address=`Pinned location (${e.latlng.lat.toFixed(5)}, ${e.latlng.lng.toFixed(5)})`;
    const addressInput=document.getElementById('f-address');
    if(addressInput)addressInput.value=S.form.address;
    destination.setLatLng(e.latlng);
    line.setLatLngs([[v.lat,v.lon],[e.latlng.lat,e.latlng.lng]]);
    const distance=haversine(v,e.latlng);
    if(distance<=10)toast('Delivery location selected');
    else toast('That location is more than 10 km away');
  });
}

/* ---------- render & navigation ---------- */
const showNav=()=>![1,2,3,9,13,14,15,17,19].includes(S.step);
const TABOF={0:'home',4:'find',5:'find',6:'find',7:'find',8:'find',10:'orders',11:'orders',12:'orders',16:'account',18:'budget'};
function navbar(){
  const cur=TABOF[S.step],act=S.orders.filter(o=>!o.cancelled&&o.stage<3).length;
  const b=(t,ic,l,badge)=>`<button data-a="tab" data-t="${t}" ${cur===t?'aria-current="page"':''}>${ic}<span>${l}</span>${badge?`<i class="dot">${badge}</i>`:''}</button>`;
  return `<nav class="tabs" aria-label="Main">${b('home',ico.home,'Home')}${b('budget',ico.list,'Budget')}${b('orders',ico.bag,'Orders',act)}${b('find',ico.map,'Find a place to eat')}${b('account',ico.help,'Account')}</nav>`;
}
const showCart=()=>cartCount()>0&&[4,5,6,7,8].includes(S.step);
function render(keep){
  destroyMap();
  document.body.dataset.theme=S.theme;
  const old=$screen.querySelector('.view'),y=keep&&old?old.scrollTop:S.restoreScrollOnRender?S.viewScrollTop:0;
  const cart=showCart()?`<button class="cartbar" data-a="basket"><span>View basket · ${cartCount()} item${cartCount()>1?'s':''}</span><span>${money(cartSub())}</span></button>`:'';
  const error=S.dataError?`<p class="livebar warn" role="alert">Restaurant data could not be loaded. ${esc(S.dataError)} Check your connection or reload the page.</p>`:'';
  const content=S.dataError?`<div class="view auth-welcome"><div class="welcome-panel"><h2>Restaurant directory unavailable</h2><p>Reload the page after checking your connection to try again.</p></div></div>`:views[S.step]();
  const menuDialog=S.menuModal?menuDialogHtml():'';
  const productDialog=S.productModal?productDialogHtml():'';
  $screen.innerHTML=error+content+menuDialog+productDialog+cart+(showNav()?navbar():'')+aiFoodAssistantHtml()+'<div class="toast" id="toast" role="status"></div>';
  $screen.classList.toggle('hasnav',showNav());$screen.classList.toggle('hascart',!!cart);
  const v=$screen.querySelector('.view');
  if(v){v.scrollTop=y;S.viewScrollTop=v.scrollTop;if(keep)v.style.animation='none'}
  S.restoreScrollOnRender=false;
  if(S.productFocusPending){
    S.productFocusPending=false;
    const addon=$screen.querySelector('[data-focus-addon="true"]');
    const close=$screen.querySelector('.product-dialog .menu-dialog-close');
    (addon||close)?.focus();
    S.productFocusKey=null;
  }else if(S.productRestorePending){
    S.productRestorePending=false;
    const productButton=[...$screen.querySelectorAll('[data-a="product"]')].find(button=>button.dataset.k===S.productKey);
    if(productButton)productButton.focus();
  }else if(S.menuFocusPending){
    S.menuFocusPending=false;
    const close=$screen.querySelector('.menu-dialog-close');
    if(close)close.focus();
  }else if(S.menuRestorePending){
    S.menuRestorePending=false;
    const cardButton=[...$screen.querySelectorAll('[data-a="open"]')].find(button=>button.dataset.id===S.sel);
    if(cardButton)cardButton.focus();
  }
  if (flowEls) {
    flowEls.forEach((b,i)=>b.classList.toggle('on',i===S.step));
  }
  if(S.step===4&&S.view==='map'&&!S.loading){const l=rank();if(l.length)initResultsMap(l)}
  if(S.step===6){const p=getPlace(S.sel);if(p)initRouteMap(p)}
  if(S.step===8)initMapScreen();
  if(S.step===9&&S.mode==='delivery')initCheckoutMap();
  if(S.step===11){const o=curOrder();if(o&&o.mode==='delivery'&&!o.cancelled)initOrderMap(o)}
  if(S.step===12){const l=document.getElementById('chatlog');if(l)l.scrollTop=l.scrollHeight}
  saveSessionState();
}
function toast(msg){
  const t=document.getElementById('toast');if(!t)return;
  t.textContent=msg;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2400);
}
function seedCart(){
  const p=getPlace(S.sel);if(!p)return;
  const meals=menuFor(p).filter(m=>typeof m.price==='number').slice(0,2);
  if(!meals.length){toast('No verified menu prices are available to add to your basket');return}
  S.cart={vendor:p,items:[]};meals.forEach(m=>addToCart(p,m.key));
}
function seedOrder(){
  const p=getPlace(S.sel);if(!p)return;
  if(p.lat==null||p.lon==null)return;
  const items=menuFor(p).filter(m=>typeof m.price==='number').slice(0,2).map(m=>({key:m.key,name:m.name,price:m.price,qty:1,image:m.image}));
  if(!items.length)return;
  const sub=items.reduce((a,i)=>a+i.price,0),o=origin(),straight=haversine(p,o);
  if(straight===null)return;
  const km=straight*1.3,fee=Math.min(40,Math.max(8,Math.ceil((5+2*km)*2)/2));
  const ord=createOrder({vendor:{id:p.id,name:p.name,lat:p.lat,lon:p.lon,addr:p.addr},items,mode:'delivery',address:'Demo address',phone:'0240000000',pay:'cash',note:'',
    sub,fee,svc:2,total:sub+fee+2,eta:15+Math.round(km*3),dest:{lat:o.lat,lon:o.lon}});
  S.orderSel=ord.id;
}
function go(n){
  if(!Number.isInteger(n)||typeof views[n]!=='function')n=0;
  const needsPlace=n===5||n===6||(n===9&&!S.cart.items.length)||(n===11&&!curOrder());
  if(needsPlace&&!getPlace(S.sel)){
    const l=S.places.length&&S.loadKey===keyNow()?rank():[];
    if(l.length)S.sel=l[0].p.id;else{S.pending=n;S.step=4;loadPlaces();return}
  }
  if(n===9&&!S.cart.items.length)seedCart();
  if(n===11&&!curOrder())seedOrder();
  S.step=n;
  if(n===4&&keyNow()!==S.loadKey){loadPlaces();return}
  render();
}
const nav=n=>{S.hist.push(S.step);go(n)};
const BACK={1:0,2:1,3:2,4:3,5:4,6:5,7:4,8:0,9:4,10:0,11:10,12:0,16:0,17:0};
const back=()=>go(S.hist.length?S.hist.pop():(BACK[S.step]??0));

async function refreshDirectory(){
  try{
    await window.DineMatchDatabase.refresh();
    configureDirectory();
    S.dataError=null;S.index.clear();S.sel=null;S.loadKey='';
    loadPlaces();
    toast('Restaurant data refreshed');
  }catch(error){
    console.error('DineMatch restaurant data refresh failed:',error);
    S.dataError=error.message||'An unknown data-refresh error occurred.';
    render();
    toast('Restaurant data could not be refreshed');
  }
}

function runHomeSearch(){
  S.foods.clear();S.budget=null;S.area=null;S.live=false;S.form.dest=null;S.view='list';S.hist=[0];S.step=4;
  loadPlaces();
}

/* ---------- live location ---------- */
function onPos(pos){
  S.user={lat:pos.coords.latitude,lon:pos.coords.longitude,acc:pos.coords.accuracy};
  if(youMarker&&(S.step===6||S.step===8))youMarker.setLatLng([S.user.lat,S.user.lon]);
}
function useLiveLocation(after){
  if(!navigator.geolocation){toast('This device cannot share location. Pick an area.');return}
  S.locating=true;render(true);
  navigator.geolocation.getCurrentPosition(pos=>{
    S.locating=false;
    const lat=pos.coords.latitude,lon=pos.coords.longitude,k=cityAt(lat,lon);
    if(!k){render(true);toast('You are outside Accra. Pick an area instead.');return}
    S.city=k;S.area=nearestArea(k,lat,lon);S.live=true;S.form.dest=null;onPos(pos);
    if(S.watchId==null)S.watchId=navigator.geolocation.watchPosition(onPos,()=>{},{enableHighAccuracy:true,maximumAge:5000});
    if(after)after(lat,lon);else{render(true);toast('Found you near '+S.area+', '+CITIES[k].name)}
  },err=>{
    S.locating=false;render(true);
    toast(err&&err.code===1?'Location is blocked. Pick an area instead.':'Could not get your location. Pick an area instead.');
  },{enableHighAccuracy:true,timeout:15000,maximumAge:10000});
}

/* ---------- events ---------- */
$screen.addEventListener('pointerdown',e=>{
  const launcher=e.target.closest('[data-a="ai-voice"]');
  if(!launcher||launcher.disabled||e.button!==0||aiHoldPointerId!==null)return;
  e.preventDefault();
  aiHoldPointerId=e.pointerId;
  startVoiceFoodSearch();
});
window.addEventListener('pointerup',e=>{
  if(aiHoldPointerId!==e.pointerId)return;
  aiHoldPointerId=null;stopVoiceFoodSearch();
});
window.addEventListener('pointercancel',e=>{
  if(aiHoldPointerId!==e.pointerId)return;
  aiHoldPointerId=null;cancelVoiceFoodSearch();
  S.aiMessage='Voice input was cancelled. Press and hold the microphone to try again, or type your request.';
  updateAiVoiceUi();
});
window.addEventListener('keyup',e=>{
  if(aiHoldKey!==e.code)return;
  e.preventDefault();aiHoldKey=null;stopVoiceFoodSearch();
  setTimeout(()=>{aiIgnoreActivationClick=false},0);
});
window.addEventListener('blur',()=>{
  if(aiHoldPointerId!==null){aiHoldPointerId=null;stopVoiceFoodSearch()}
  if(aiHoldKey!==null){aiHoldKey=null;stopVoiceFoodSearch()}
  aiIgnoreActivationClick=false;
});
$screen.addEventListener('click',e=>{
  const el=e.target.closest('[data-a]');if(!el||el.disabled)return;
  const a=el.dataset.a;
  if(a==='city'){
    if(S.city!==el.dataset.c){S.city=el.dataset.c;S.places=[];S.loadKey='';S.sel=null;S.mp={places:[],center:null,key:'',loading:false,offline:false}}
    S.area=Object.keys(city().areas)[0];S.live=false;S.radius=10000;S.foods=new Set(['local','rice']);S.budget=1;S.search='';S.view='list';S.hist=[0];S.step=4;loadPlaces();
  }
  else if(a==='welcome-continue'){S.step=13;S.hist=[17];render()}
  else if(a==='do-login'){
    signInLocalAccount().catch(error=>{
      console.error('DineMatch local account sign-in failed:',error);
      toast(error.message||'Unable to sign in on this browser.');
    });
  }
  else if(a==='do-register'){
    createLocalAccount().catch(error=>{
      console.error('DineMatch local account creation failed:',error);
      toast(error.message||'Unable to create an account in this browser.');
    });
  }
  else if(a==='logout'){
    S.currentUser=null;S.hist=[];S.step=13;render();toast('You have been signed out.');
  }
  else if(a==='account-support')nav(12);
  else if(a==='password-reset-unavailable'){
    toast('Password reset email is unavailable for browser-only accounts.');
  }
  else if(a==='auth-screen'){
    const destination=Number(el.dataset.s);
    if(![13,14,15].includes(destination))return;
    if(destination===13&&[14,15].includes(S.step)&&S.hist[S.hist.length-1]===13){
      S.hist.pop();S.step=13;render();
    }else nav(destination);
  }
  else if(a==='toggle-pass'){
    const input=document.getElementById(el.dataset.target);
    if(input){input.type=input.type==='password'?'text':'password';el.setAttribute('aria-label',input.type==='password'?'Show password':'Hide password')}
  }
  else if(a==='social')toast('Currently not available');
  else if(a==='search-home')runHomeSearch();
  else if(a==='ai-voice'){
    if(e.detail===0){
      if(aiIgnoreActivationClick){aiIgnoreActivationClick=false;return}
      if(aiHoldKey==='assistive'){aiHoldKey=null;stopVoiceFoodSearch()}
      else{aiHoldKey='assistive';startVoiceFoodSearch()}
    }
  }
  else if(a==='ai-search')runAiFoodSearch();
  else if(a==='ai-close'){
    cancelVoiceFoodSearch();S.aiOpen=false;updateAiVoiceUi();
  }
  else if(a==='ai-order'){
    const place=getPlace(el.dataset.id);
    if(!place){toast('This restaurant is no longer available in the directory.');return}
    const meal=menuFor(place).find(item=>item.key===el.dataset.k);
    if(!meal||typeof meal.price!=='number'){toast('This dish cannot be ordered until its price is verified.');return}
    S.aiOpen=false;S.hist=[0];S.step=5;S.sel=place.id;S.menuModal=true;S.menuFocusPending=false;
    S.productKey=meal.key;S.productAddons.clear();S.productModal=true;S.productFocusPending=true;S.productFocusKey=null;render(true);
  }
  else if(a==='start'){S.foods.clear();S.budget=null;S.area=null;S.search='';S.live=false;nav(1)}
  else if(a==='home-food'){S.foods=new Set([el.dataset.k]);S.budget=null;S.area=null;S.search='';S.live=false;S.hist=[0];S.step=2;render()}
  else if(a==='home-category'){S.homeCategory=el.dataset.k||'all';render(true)}
  else if(a==='home-budget-filter'){S.budget=+el.dataset.i;render(true)}
  else if(a==='home-location'){S.area=null;S.live=false;nav(3)}
  else if(a==='home-see-budget'){S.foods=new Set(S.homeCategory==='all'||S.homeCategory==='saved'?[]:[S.homeCategory]);S.area=null;S.live=false;S.search='';nav(3)}
  else if(a==='home-see-rated'){S.foods.clear();S.budget=null;S.area=null;S.live=false;S.search='';nav(1)}
  else if(a==='home-pickup'){S.mode='pickup';S.foods.clear();S.budget=null;S.area=null;S.live=false;S.search='';nav(1);toast('Pickup selected.')}
  else if(a==='back')back();
  else if(a==='next')nav(S.step+1);
  else if(a==='edit')nav(1);
  else if(a==='saved')nav(7);
  else if(a==='food'){const k=el.dataset.k;S.foods.has(k)?S.foods.delete(k):S.foods.add(k);render(true)}
  else if(a==='clear-categories'){S.foods.clear();render(true)}
  else if(a==='clear-budget'){S.budget=null;render(true)}
  else if(a==='clear-location'){S.area=null;S.live=false;S.form.dest=null;render(true)}
  else if(a==='clear-filters'){S.foods.clear();S.budget=null;S.area=null;S.search='';S.live=false;S.form.dest=null;S.view='list';render(true)}
  else if(a==='budget'){S.budget=+el.dataset.i;render(true)}
  else if(a==='update-budget'){
    localStorage.setItem('dinematch_monthly_budget',S.monthlyBudget.toFixed(2));
    go(0);toast('Monthly food budget updated');
  }
  else if(a==='area'){S.area=el.dataset.n;S.live=false;S.form.dest=null;render(true)}
  else if(a==='loc')useLiveLocation();
  else if(a==='view'){S.view=el.dataset.v;render()}
  else if(a==='resetmap'){const c=origin();if(map)map.setView([c.lat,c.lon],13);toast('Map returned to the selected search area')}
  else if(a==='refresh')refreshDirectory()
  else if(a==='wider'){S.radius=10000;loadPlaces()}
  else if(a==='open'){S.sel=el.dataset.id;S.menuModal=true;S.menuFocusPending=true;render(true)}
  else if(a==='close-menu'){S.menuModal=false;S.menuRestorePending=true;render(true)}
  else if(a==='product'){
    const p=getPlace(S.sel),m=p&&menuFor(p).find(item=>item.key===el.dataset.k);
    if(!m||typeof m.price!=='number'){toast('This dish cannot be ordered until its price is verified');return}
    S.productKey=m.key;S.productAddons.clear();S.productModal=true;S.productFocusPending=true;S.productFocusKey=null;render(true);
  }
  else if(a==='close-product'){S.productModal=false;S.productFocusPending=false;S.productRestorePending=true;render(true)}
  else if(a==='toggle-addon'){
    const key=el.dataset.k;
    S.productAddons.has(key)?S.productAddons.delete(key):S.productAddons.add(key);
    S.productFocusKey=key;S.productFocusPending=true;render(true);
  }
  else if(a==='confirm-product'){
    const p=getPlace(S.sel),m=p&&menuFor(p).find(item=>item.key===S.productKey);
    if(!p||!m||typeof m.price!=='number'){toast('This dish cannot be ordered until its price is verified');return}
    const addonKeys=[...S.productAddons];
    addToCart(p,m.key);
    addonKeys.forEach(key=>addToCart(p,key));
    S.productModal=false;S.productAddons.clear();S.productFocusPending=false;S.productRestorePending=false;S.menuFocusPending=true;
    render(true);toast('Selection confirmed and added to your basket');
  }
  else if(a==='dir')nav(6);
  else if(a==='save'){
    const id=el.dataset.id,p=getPlace(id);if(!p)return;
    S.saved.has(id)?S.saved.delete(id):S.saved.set(id,p);
    if(S.menuModal)S.menuFocusPending=true;
    render(true);toast(S.saved.has(id)?'Place saved':'Place removed');
  }
  else if(a==='add'){const p=getPlace(el.dataset.id);if(p){addToCart(p,el.dataset.k);if(S.menuModal)S.menuFocusPending=true;render(true);toast('Added to basket')}}
  else if(a==='qty'){changeQty(el.dataset.k,+el.dataset.d);if(S.menuModal)S.menuFocusPending=true;render(true)}
  else if(a==='basket')nav(9)
  else if(a==='mode'){S.mode=el.dataset.v;render(true)}
  else if(a==='pay'){S.form.pay=el.dataset.v;render(true)}
  else if(a==='pinme'){
    if(S.live&&S.user){S.form.dest={lat:S.user.lat,lon:S.user.lon};render(true);toast('Pinned at your live location')}
    else useLiveLocation((la,lo)=>{S.form.dest={lat:la,lon:lo};render(true);toast('Pinned at your live location')});
  }
  else if(a==='place'){
    if(!validateOrder())return;
    if(S.form.pay==='cash')placeOrder();
    else{S.paymentPrompt=true;render(true)}
  }
  else if(a==='cancel-payment'){S.paymentPrompt=false;render(true)}
  else if(a==='confirm-payment'){confirmPayment()}
  else if(a==='rate'){
    const o=S.orders.find(x=>x.id===el.dataset.id);
    if(o&&o.stage>=3){o.rating=+el.dataset.rating;S.ratingOrder=null;render();toast('Thanks for rating your order')}
  }
  else if(a==='rate-start'){S.ratingOrder=el.dataset.id;render(true)}
  else if(a==='vieworder'){S.orderSel=el.dataset.id;nav(11)}
  else if(a==='cancel'){
    const o=curOrder();if(o&&!o.cancelled&&o.stage<2){o.cancelled=true;render();toast('Order '+o.id+' cancelled')}
  }
  else if(a==='ordhelp'){
    const o=curOrder();if(!o)return;
    ensureGreeting();nav(12);say('I need help with order '+o.id);
  }
  else if(a==='quick')say(el.dataset.q);
  else if(a==='send'){const i=document.getElementById('chatin');if(i&&i.value.trim()){say(i.value);i.value='';i.focus()}}
  else if(a==='nochan')toast('Contact details are set when the app launches');
  else if(a==='mcity'){
    if(S.city!==el.dataset.c){S.city=el.dataset.c;S.area=null;S.live=false;S.mp={places:[],center:null,key:'',loading:false,offline:false}}
    render();
  }
  else if(a==='mlocate')useLiveLocation((la,lo)=>{S.mp.key='';S.mp.center={lat:la,lon:lo};render()});
  else if(a==='msearch'){if(map){const c=map.getCenter();loadMap(c.lat,c.lng)}}
  else if(a==='tab'){
    S.hist=[];const t=el.dataset.t;
    if(t==='home')go(0);
    else if(t==='budget')go(18);
    else if(t==='find')go(hasAnswers()?4:1);
    else if(t==='orders')go(10);
    else if(t==='account'){
      if(S.currentUser)go(16);else nav(13);
    }
  }
  saveSessionState();
});
$screen.addEventListener('input',e=>{
  const f=e.target.dataset&&e.target.dataset.f;
  if(f)S.form[f]=e.target.value;
  if(e.target.id==='home-search')S.search=e.target.value;
  if(e.target.id==='ai-food-request'){
    S.aiRequest=e.target.value;S.aiSearched=false;S.aiMessage='';
    const results=$screen.querySelector('.ai-food-results');if(results)results.remove();
  }
  if(e.target.id==='restaurant-search'){
    S.search=e.target.value;
    const start=e.target.selectionStart,end=e.target.selectionEnd;
    render(true);
    const next=document.getElementById('restaurant-search');
    if(next){next.focus();next.setSelectionRange(start,end)}
  }
  if(e.target.id==='budget-range'){
    S.monthlyBudget=Number(e.target.value);
    const output=document.getElementById('budget-output');
    if(output)output.textContent='GH₵ '+S.monthlyBudget.toFixed(2);
  }
  saveSessionState();
});
$screen.addEventListener('scroll',e=>{
  if(!e.target.matches('.view'))return;
  S.viewScrollTop=e.target.scrollTop;
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer=setTimeout(saveSessionState,150);
},true);
window.addEventListener('pagehide',saveSessionState);
$screen.addEventListener('change',e=>{
  const filter=e.target.dataset&&e.target.dataset.filter;
  if(!filter)return;
  if(filter==='location'){S.area=e.target.value||null;S.live=false;S.form.dest=null}
  else if(filter==='budget')S.budget=e.target.value===''?null:Number(e.target.value);
  render(true);
});
$screen.addEventListener('keydown',e=>{
  const voiceButton=e.target.closest&&e.target.closest('[data-a="ai-voice"]');
  if(voiceButton&&(e.code==='Space'||e.code==='Enter')){
    if(e.repeat)return;
    e.preventDefault();aiIgnoreActivationClick=true;aiHoldKey=e.code;startVoiceFoodSearch();return;
  }
  if(S.aiOpen&&e.key==='Escape'){
    e.preventDefault();
    const close=$screen.querySelector('[data-a="ai-close"]');
    if(close)close.click();
    return;
  }
  if(S.productModal&&e.key==='Escape'){
    e.preventDefault();S.productModal=false;S.productFocusPending=false;S.productRestorePending=true;render(true);return;
  }
  if(S.productModal&&e.key==='Tab'){
    const dialog=$screen.querySelector('.product-dialog');if(!dialog)return;
    const focusable=[...dialog.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])')];
    if(!focusable.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
  }
  if(S.menuModal&&e.key==='Escape'){
    e.preventDefault();S.menuModal=false;S.menuRestorePending=true;render(true);return;
  }
  if(S.menuModal&&!S.productModal&&e.key==='Tab'){
    const dialog=$screen.querySelector('.menu-dialog');if(!dialog)return;
    const focusable=[...dialog.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex]:not([tabindex="-1"])')];
    if(!focusable.length)return;
    const first=focusable[0],last=focusable[focusable.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus()}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
  }
  if(e.key==='Enter'&&e.target.id==='home-search'){e.preventDefault();runHomeSearch()}
  if(e.key==='Enter'&&e.target.id==='ai-food-request'){e.preventDefault();runAiFoodSearch()}
  if(e.key==='Enter'&&e.target.id==='chatin'){e.preventDefault();if(e.target.value.trim()){say(e.target.value);e.target.value=''}}
});

/* ---------- order progress (demo clock) ---------- */
setInterval(()=>{
  let changed=false;
  for(const o of S.orders){
    if(o.cancelled||o.stage>=3)continue;
    const el=(Date.now()-o.created)/1000;let st=0;
    STAGE_T.forEach((t,i)=>{if(el>=t)st=i});
    if(st!==o.stage){o.stage=st;changed=true;toast('Order '+o.id+': '+stageName(o))}
  }
  const o=curOrder();
  if(S.step===11&&o&&!o.cancelled){
    if(changed)render();
    else{
      const e=document.getElementById('eta');if(e)e.textContent=etaText(o);
      if(riderMarker)riderMarker.setLatLng(riderPos(o));
    }
  }else if(changed&&S.step===10)render(true);
},1000);

const STEPS=[
  {n:'Welcome',d:'Choose an Accra area.'},
  {n:'Question 1: Food',d:'One or more kinds of food.'},
  {n:'Question 2: Budget',d:'Spend per person.'},
  {n:'Question 3: Location',d:'Area or live GPS.'},
  {n:'Matches',d:'Live places, list or map.'},
  {n:'Place details and menu',d:'Dish photos, add to basket.'},
  {n:'Directions',d:'Real route to the place.'},
  {n:'Saved places',d:'Everything saved.'},
  {n:'Live map',d:'All vendors around you.'},
  {n:'Basket and checkout',d:'Pickup or delivery, pay.'},
  {n:'Orders',d:'All your orders.'},
  {n:'Order tracking',d:'Status, rider on the map.'},
  {n:'Customer support',d:'Chat, call, WhatsApp, email.'}
];
const flow=document.getElementById('flow');
if (flow) {
  flow.innerHTML=STEPS.map((s,i)=>`<li><button data-i="${i}"><span class="n">${i+1}</span><span><b>${s.n}</b><span class="d">${s.d}</span></span></button></li>`).join('');
  flowEls=[...flow.querySelectorAll('button')];
  flow.addEventListener('click',e=>{const b=e.target.closest('button');if(b){S.hist=[];go(+b.dataset.i)}});
}

function configureDirectory(){
  const locations=window.DineMatchDatabase.getLocations();
  CITIES=Object.fromEntries(locations.map(location=>[location.id,{
    name:location.name,
    center:[location.center.lat,location.center.lon],
    bounds:[location.bounds.south,location.bounds.west,location.bounds.north,location.bounds.east],
    areas:Object.fromEntries(location.neighborhoods.map(neighbourhood=>[
      neighbourhood.name,[neighbourhood.center.lat,neighbourhood.center.lon]
    ]))
  }]));
  FOODS=window.DineMatchDatabase.getFoodCategories().map(category=>({
    k:category.id,n:category.name,e:category.emoji,s:category.description
  }));
  if(!CITIES[S.city])S.city=Object.keys(CITIES)[0];
  if(S.area&&!city().areas[S.area])S.area=null;
}

async function initializeApp(){
  try{
    await window.DineMatchDatabase.load();
    configureDirectory();
    S.dataError=null;
  }catch(error){
    console.error('DineMatch restaurant data initialization failed:',error);
    S.dataError=error.message||'An unknown data-loading error occurred.';
  }
  S.dataReady=true;
  if(!S.dataError)restoreSessionState();
  render();
}

initializeApp();
})();